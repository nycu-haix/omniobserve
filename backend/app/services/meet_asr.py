"""Ephemeral PCM streams to the same realtime worker as the research gateway."""
import asyncio
import io
import json
import os
import re
import time
import wave
from collections import deque
from contextlib import nullcontext

import httpx
import numpy as np
from opencc import OpenCC
from fastapi import WebSocketDisconnect
from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

WORKER = os.getenv("MEET_ASR_URL", "")
FINAL_WORKER = os.getenv("MEET_ASR_FINAL_URL", "")
PUNCTUATION_URL = os.getenv("MEET_PUNCTUATION_URL", "")
PUNCTUATION_MODEL = "qwen3:8b"
PUNCTUATION = asyncio.Semaphore(1)
# The batch GPU also handles uploads. Skip refinement if it is already in use here.
REFINEMENT = asyncio.Semaphore(1)
CAPACITY = asyncio.Semaphore(12)
# A single meeting socket can now have several simultaneous speakers.
# Bound active GPU streams independently of WebSocket admission.
DECODERS = asyncio.Semaphore(12)
SILENCE = bytes(2048)
TRACK_BYTES = 2050
MAX_TRACKS = 100
TRADITIONAL = OpenCC("s2tw")
BYTES_PER_SECOND = 16000 * 2  # mono signed 16-bit PCM


def speech(frame):
    # Lower the floor for soft voices, but only when the signal varies within
    # the frame. A steady fan or low hum should not keep the decoder running.
    samples = np.frombuffer(frame, dtype="<i2").astype(np.float32) / 32768
    peak = np.max(np.abs(samples))
    energy = (samples * samples).reshape(8, 128).mean(axis=1)
    if peak >= 0.012 and energy.mean() >= 0.0012 ** 2:
        return True
    return peak >= 0.003 and energy.mean() >= 0.0005 ** 2 and energy.max() >= 2.4 * energy.min()


def clean(text):
    text = re.sub(r"<\|[^>]*(?:>|$)", "", text).strip()
    text = re.sub(r"(?<=[一-鿿]) *[.] *(?=[一-鿿]|$)", "。", text)
    return TRADITIONAL.convert(text)


async def transcribe_batch(pcm):
    # The browser gets live previews from the streaming worker. Use a bounded
    # in-memory second pass only for the host, never for private dictation.
    if not FINAL_WORKER or REFINEMENT.locked():
        return ""
    data = io.BytesIO()
    with wave.open(data, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", ""))
        wav.writeframes(pcm)
    try:
        async with REFINEMENT, asyncio.timeout(4), httpx.AsyncClient(trust_env=False) as client:
            response = await client.post(
                FINAL_WORKER, data={"language": "zh"},
                files={"file": ("utterance.wav", data.getvalue(), "audio/wav")},
            )
            response.raise_for_status()
            payload = response.json()
            text = payload.get("text") if isinstance(payload, dict) else None
            if isinstance(text, str):
                return clean(text)
    except (httpx.HTTPError, TimeoutError, ValueError):
        pass
    return ""


def choose_transcript(draft, revised, prefix):
    # A brief answer in isolation can be mistaken for a different language.
    # Only take text following a verbatim match of *all* previous turns.
    if not revised.startswith(prefix):
        return draft
    candidate = revised[len(prefix):].strip()
    if not any(c.isalnum() for c in candidate):
        return draft
    minimum = 1 if prefix else len(draft) / 2
    return candidate if minimum <= len(candidate) <= max(12, len(draft) * 2) else draft


async def preload_punctuation():
    # A cold Ollama load takes longer than the per-utterance deadline. Load
    # without any meeting content while the first speech is being recognized.
    if PUNCTUATION.locked():
        return
    try:
        async with PUNCTUATION, asyncio.timeout(10), httpx.AsyncClient(trust_env=False, timeout=10) as client:
            await client.post(PUNCTUATION_URL, json={
                "model": PUNCTUATION_MODEL, "messages": [], "stream": False,
            })
    except (httpx.HTTPError, TimeoutError):
        pass


async def punctuate(text):
    # This endpoint is on the internal GPU network. Never fall back to the
    # research pipeline or an external chat provider. Only allow punctuation.
    if not PUNCTUATION_URL or PUNCTUATION.locked() or not 8 <= len(text) <= 240:
        return text
    prompt = "為會議逐字稿加上繁體中文標點（，。？！、）。禁止改寫、增刪或翻譯文字、空格或數字，保留所有原文，直接輸出加上標點的原文。"
    try:
        async with PUNCTUATION, asyncio.timeout(1.2), httpx.AsyncClient(trust_env=False) as client:
            response = await client.post(PUNCTUATION_URL, json={
                "model": PUNCTUATION_MODEL, "think": False, "stream": False,
                "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": text}],
                "options": {"temperature": 0, "num_predict": len(text) * 2},
            })
            response.raise_for_status()
            candidate = response.json()["message"]["content"]
            marks = re.compile("[，。？！、]")
            if isinstance(candidate, str) and marks.sub("", candidate) == marks.sub("", text):
                return candidate
    except (httpx.HTTPError, TimeoutError, ValueError, TypeError, KeyError):
        pass
    return text


def split_tracks(packet):
    # One tick contains zero or more complete (slot, PCM) records. No names
    # or room identifiers are ever needed by a speech worker.
    if packet == b"\x00\x00":
        return {}
    if not packet or len(packet) % TRACK_BYTES or len(packet) > MAX_TRACKS * TRACK_BYTES:
        raise ValueError()
    tracks = {}
    for offset in range(0, len(packet), TRACK_BYTES):
        slot = int.from_bytes(packet[offset:offset + 2], "little")
        if not 1 <= slot <= MAX_TRACKS or slot in tracks:
            raise ValueError()
        tracks[slot] = packet[offset + 2:offset + TRACK_BYTES]
    return tracks


async def receive_audio(socket, queue, check, separate):
    # Bound backlog during a final decode and reject faster-than-live uploads.
    allowance = 3 * BYTES_PER_SECOND
    last = time.monotonic()
    while True:
        message = await asyncio.wait_for(socket.receive(), timeout=15)
        if message["type"] == "websocket.disconnect":
            raise WebSocketDisconnect()
        check()
        frame = message.get("bytes")
        if frame is None:
            if json.loads(message.get("text") or "") != {"type": "stop"}:
                raise ValueError()
            queue.put_nowait(None)
            # Releasing the mic is EOF, but leaving the page during decode is cancellation.
            if (await socket.receive())["type"] == "websocket.disconnect":
                raise WebSocketDisconnect()
            raise ValueError()
        # All sources in one tick advance the same 64 ms clock.
        now = time.monotonic()
        allowance = min(3 * BYTES_PER_SECOND, allowance + (now - last) * BYTES_PER_SECOND) - 2048
        last = now
        if allowance < 0:
            raise ValueError()
        if separate:
            queue.put_nowait(split_tracks(frame))
            continue
        # Legacy mixed clients append a single anonymous source number.
        slot = 0
        if len(frame) == 2050:
            slot = int.from_bytes(frame[2048:], "little")
            if not 1 <= slot <= 31:
                raise ValueError()
            frame = frame[:2048]
        if len(frame) != 2048:
            raise ValueError()
        queue.put_nowait((frame, slot, speech(frame), frozenset()))


async def results(worker, emit):
    # Full mode sends revised snapshots, including a possible last revision after EOF.
    last = ""
    while True:
        message = json.loads(await worker.recv())
        if message.get("type") == "ready_to_stop":
            return last
        if message.get("status") == "error":
            raise OSError()
        committed = "".join(line.get("text", "") for line in message.get("lines", []) if line.get("speaker") != -2)
        text = (committed + (message.get("buffer_transcription") or "")).strip()
        text = clean(text)
        if text and text != last:
            last = text
            await emit("partial", text)


async def recognize(queue, emit, check, transcribing, session, *, track=None, offset=0, limit=None):
    # Preserve PCM frame numbers across utterances so the client can attribute
    # delayed text to the original speaker. A turn boundary never drops a frame.
    lead = deque([SILENCE] * min(offset, 7), maxlen=7)
    context = b""
    prefix = ""
    index = offset - 1
    preload = None
    next_preload = 0
    item = await queue.get()
    while item is not None:
        frame, speaker, voiced, before_pause = item
        index += 1
        if not voiced:
            lead.append(frame)
            item = await queue.get()
            continue
        start = end = index
        if transcribing and PUNCTUATION_URL and time.monotonic() >= next_preload:
            # Ollama's default idle expiry is five minutes. Recheck on speech
            # only, never on silence, captions or private dictation.
            preload = session.create_task(preload_punctuation())
            next_preload = time.monotonic() + 240
        if lead:
            context, prefix = b"", ""

        async def annotate(kind, text):
            await emit(kind, text, startFrame=start, endFrame=end, **({"slot": track} if track else {}))

        async with limit or nullcontext(), DECODERS, connect(WORKER, proxy=None, open_timeout=6, close_timeout=1) as worker:
            config = json.loads(await asyncio.wait_for(worker.recv(), timeout=5))
            if not config.get("useAudioWorklet") or config.get("mode") != "full":
                raise OSError()
            async with asyncio.TaskGroup() as group:
                reader = group.create_task(results(worker, annotate))
                check()
                chunks = [b"".join(lead) + frame]
                lead.clear()
                await worker.send(chunks[0])
                quiet = 0
                during_pause = set()
                while (item := await queue.get()) is not None:
                    check()
                    frame, slot, voiced, active = item
                    # Prefer pauses to a hard cut through a word. Bound a
                    # continuous utterance to 20 s even on a noisy microphone.
                    length = index - start + 1
                    if length >= 313 or (length >= 157 and quiet >= 3) or quiet >= 11:
                        break
                    if voiced:
                        # Split A-B-A even if B started before A paused. A
                        # speaker active on both sides of the pause is just
                        # ongoing overlap, not a new turn at every breath.
                        if quiet >= 2 and during_pause - (before_pause & active):
                            break
                        if speaker and slot and speaker != slot:
                            break
                        speaker = speaker or slot
                        end = index + 1
                        quiet = 0
                        before_pause = active
                        during_pause.clear()
                    else:
                        quiet += 1
                        during_pause.update(active)
                    index += 1
                    if quiet <= 10:
                        chunks.append(frame)
                        await asyncio.wait_for(worker.send(frame), timeout=3)
                # Short interjections need a little trailing silence on a new
                # streaming connection. It must not affect the source clock.
                if transcribing and end - start < 15 and quiet < 4:
                    await worker.send(bytes((4 - quiet) * 2048))
                await worker.send(b"")
                check()
                # Overlap the two independent decoders. Once the queue falls
                # behind, prioritize catching up with live speech.
                batch = None
                pcm = b"".join(chunks)
                if len(context) + len(pcm) > 4 * BYTES_PER_SECOND:
                    context, prefix = b"", ""
                if transcribing and queue.qsize() < 40:
                    batch = group.create_task(transcribe_batch(context + pcm))
                draft = await asyncio.wait_for(reader, timeout=15)
        if not draft:
            context, prefix = b"", ""
            continue
        check()
        if batch:
            draft = choose_transcript(draft, batch.result(), prefix)
        if transcribing and quiet < 4 and len(pcm) < 4 * BYTES_PER_SECOND:
            context += pcm
            prefix += draft
        else:
            context, prefix = b"", ""
        if transcribing and queue.qsize() < 32:
            draft = await punctuate(draft)
        await annotate("final", draft)
    if preload:
        preload.cancel()


async def recognize_tracks(queue, emit, check, transcribing):
    # Start a decoder loop lazily for each microphone. Missing inputs are
    # silent on this tick, never filled with a different participant's audio.
    channels = {}
    limit = asyncio.Semaphore(4)
    index = 0
    async with asyncio.TaskGroup() as group:
        while (tick := await queue.get()) is not None:
            check()
            for slot in tick:
                if slot not in channels:
                    channel = channels[slot] = asyncio.Queue(maxsize=240)
                    group.create_task(recognize(channel, emit, check, transcribing, group,
                                                track=slot, offset=index, limit=limit))
            active = {slot for slot, frame in tick.items() if speech(frame)}
            for slot, channel in channels.items():
                channel.put_nowait((tick.get(slot, SILENCE), slot, slot in active, active))
            index += 1
        for channel in channels.values():
            channel.put_nowait(None)


async def watch_revocation(revoked):
    # Terminate even if the client is idle or the worker is still decoding.
    await revoked.wait()
    raise ValueError()


async def stream(socket, check, mode, capture=None, *, separate=False):
    async def emit(kind, text="", **span):
        if kind == "partial" and mode == "dictation":
            return
        check()
        payload = dict(type=kind, text=text)
        if mode != "dictation":
            payload.update(span)
        await asyncio.wait_for(socket.send_json(payload), timeout=3)

    if not WORKER or CAPACITY.locked():
        return 1013
    status = 1000
    async with CAPACITY:
        try:
            async with capture or nullcontext() as revoked:
                await emit("ready", **({"separate": True} if separate else {}))
                queue = asyncio.Queue(maxsize=240)
                async with asyncio.TaskGroup() as group:
                    guard = group.create_task(watch_revocation(revoked)) if revoked is not None else None
                    receiver = group.create_task(receive_audio(socket, queue, check, separate))
                    if separate:
                        await recognize_tracks(queue, emit, check, mode == "transcription")
                    else:
                        await recognize(queue, emit, check, mode == "transcription", group)
                    receiver.cancel()
                    if guard:
                        guard.cancel()
            await emit("done")
        except* (ValueError, asyncio.QueueFull):
            status = 1008
        except* (OSError, WebSocketException, RuntimeError):
            status = 1011
        except* WebSocketDisconnect:
            status = None
    return status

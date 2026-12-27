"""Ephemeral PCM streams to the same realtime worker as the research gateway."""
import asyncio
import json
import os
import re
import time
from collections import deque

import numpy as np
from fastapi import WebSocketDisconnect
from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

WORKER = os.getenv("MEET_ASR_URL", "")
CAPACITY = asyncio.Semaphore(12)
BYTES_PER_SECOND = 16000 * 2  # mono signed 16-bit PCM


def speech(frame):
    # Match the realtime gateway's RMS and peak thresholds.
    samples = np.frombuffer(frame, dtype="<i2").astype(np.float32) / 32768
    return np.max(np.abs(samples)) >= 0.012 and np.mean(samples * samples) >= 0.0012 ** 2


async def receive_audio(socket, queue, check):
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
        now = time.monotonic()
        allowance = min(3 * BYTES_PER_SECOND, allowance + (now - last) * BYTES_PER_SECOND) - len(frame)
        last = now
        if allowance < 0 or len(frame) != 2048:
            raise ValueError()
        queue.put_nowait(frame)


async def results(worker, emit):
    # Full mode sends revised snapshots, including a possible last revision after EOF.
    last = ""
    while True:
        message = json.loads(await worker.recv())
        if message.get("type") == "ready_to_stop":
            if last:
                await emit("final", last)
            return
        if message.get("status") == "error":
            raise OSError()
        committed = "".join(line.get("text", "") for line in message.get("lines", []) if line.get("speaker") != -2)
        text = (committed + (message.get("buffer_transcription") or "")).strip()
        text = re.sub(r"<\|[^>]*(?:>|$)", "", text).strip()
        if text and text != last:
            last = text
            await emit("partial", text)


async def recognize(queue, emit, check):
    # A fresh decoder per utterance prevents unbounded full snapshots and repeated history.
    lead = deque(maxlen=7)
    while True:
        frame = await queue.get()
        if frame is None:
            return
        if not speech(frame):
            lead.append(frame)
            continue
        async with connect(WORKER, proxy=None, open_timeout=6, close_timeout=1) as worker:
            config = json.loads(await asyncio.wait_for(worker.recv(), timeout=5))
            if not config.get("useAudioWorklet") or config.get("mode") != "full":
                raise OSError()
            async with asyncio.TaskGroup() as group:
                reader = group.create_task(results(worker, emit))
                check()
                await worker.send(b"".join(lead) + frame)
                lead.clear()
                size, quiet = len(frame), 0
                while size < 20 * BYTES_PER_SECOND and quiet < 1.2 * BYTES_PER_SECOND:
                    frame = await queue.get()
                    if frame is None:
                        break
                    check()
                    quiet = 0 if speech(frame) else quiet + len(frame)
                    size += len(frame)
                    if quiet < 0.8 * BYTES_PER_SECOND:
                        await asyncio.wait_for(worker.send(frame), timeout=3)
                await worker.send(b"")
                await asyncio.wait_for(reader, timeout=15)
        if frame is None:
            return


async def stream(socket, check, mode):
    async def emit(kind, text=""):
        if kind == "partial" and mode == "dictation":
            return
        check()
        await asyncio.wait_for(socket.send_json(dict(type=kind, text=text)), timeout=3)

    if not WORKER or CAPACITY.locked():
        return 1013
    status = 1000
    async with CAPACITY:
        try:
            await emit("ready")
            queue = asyncio.Queue(maxsize=240)
            async with asyncio.TaskGroup() as group:
                receiver = group.create_task(receive_audio(socket, queue, check))
                await recognize(queue, emit, check)
                receiver.cancel()
            await emit("done")
        except* (ValueError, asyncio.QueueFull):
            status = 1008
        except* (OSError, WebSocketException, RuntimeError):
            status = 1011
        except* WebSocketDisconnect:
            status = None
    return status

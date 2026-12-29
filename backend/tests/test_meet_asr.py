"""The meeting-only ASR channel never broadcasts or persists results."""
import asyncio
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
from starlette.websockets import WebSocket, WebSocketState

from app.routes.meet import Peer, Room, meeting_asr, rooms
from app.services import meet_asr


class Worker:
    def __init__(self):
        self.eof = asyncio.Event()
        self.pcm = bytearray()
        self.messages = iter([
            dict(type="config", useAudioWorklet=True, mode="full"),
            dict(lines=[dict(speaker=1, text="今天")], buffer_transcription="早上"),
            dict(lines=[dict(speaker=1, text="今天"), dict(speaker=-2, text="..."),
                        dict(speaker=1, text="下午<|2.38|>")]),
            dict(type="ready_to_stop"),
        ])

    async def recv(self):
        msg = next(self.messages)
        if msg.get("lines") and len(msg["lines"]) > 1:
            await self.eof.wait()
        return json.dumps(msg)

    async def send(self, frame):
        self.pcm.extend(frame)
        if not frame:
            self.eof.set()


class MeetingSpeech(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.room = Room("owner")
        self.peer = Peer(AsyncMock(), "secret", status="in")
        self.room.peers[self.peer.id] = self.peer
        self.enterContext(patch.dict(rooms, {"test": self.room}))
        self.enterContext(patch.object(meet_asr, "WORKER", "ws://worker/asr"))
        self.enterContext(patch.object(meet_asr, "FINAL_WORKER", "http://batch/transcriptions"))
        self.enterContext(patch.object(meet_asr, "PUNCTUATION_URL", ""))
        self.post = self.enterContext(patch.object(httpx.AsyncClient, "post"))
        self.post.return_value = httpx.Response(503, request=httpx.Request("POST", meet_asr.FINAL_WORKER))
        self.connect = self.enterContext(patch.object(meet_asr, "connect"))
        self.worker = Worker()
        self.connect.return_value.__aenter__.return_value = self.worker

    def channel(self, **overrides):
        socket = AsyncMock()
        hello = {"key": self.peer.key, "id": self.peer.id, "mode": "captions", **overrides}
        socket.receive_text.return_value = json.dumps(hello)
        pending = asyncio.Queue()
        socket.receive.side_effect = pending.get
        return socket, pending

    async def run_stream(self, frames=(), **overrides):
        socket, pending = self.channel(**overrides)
        for message in [
            *[dict(type="websocket.receive", bytes=frame) for frame in frames],
            dict(type="websocket.receive", text='{"type":"stop"}'),
        ]:
            pending.put_nowait(message)
        await asyncio.wait_for(meeting_asr(socket, "test"), 2)
        self.assertFalse(self.peer.streams)
        self.peer.socket.send_json.assert_not_called()
        return socket.close.call_args.kwargs["code"], [call.args[0] for call in socket.send_json.call_args_list]

    async def test_scope(self):
        for fields in (dict(id="fake"), dict(key="other"), dict(mode="unknown"),
                       dict(mode="dictation"), dict(mode="transcription")):
            self.assertEqual(await self.run_stream(**fields), (1008, []))
        self.room.lab = SimpleNamespace(epoch="now")
        self.assertEqual(await self.run_stream(mode="dictation", epoch="old"), (1008, []))
        self.peer.mic = True
        self.assertEqual(await self.run_stream(mode="dictation", epoch="now"), (1008, []))
        self.peer.status = "waiting"
        self.assertEqual(await self.run_stream(), (1008, []))
        self.connect.assert_not_called()

    async def test_private_release_waits_for_revised_final(self):
        self.room.lab = SimpleNamespace(epoch="now")
        code, events = await self.run_stream([b"\x00\x20" * 1024], mode="dictation", epoch="now")
        self.assertEqual(code, 1000)
        self.assertTrue(self.worker.eof.is_set())
        self.assertEqual([event["type"] for event in events], ["ready", "final", "done"])
        self.assertEqual(events[-2], {"type": "final", "text": "今天下午"})
        self.post.assert_not_awaited()

    async def test_silence_flushes_caption_once(self):
        code, events = await self.run_stream([b"\x00\x20" * 1024] + [bytes(2048)] * 22)
        self.assertEqual(code, 1000)
        self.assertEqual([e["type"] for e in events], ["ready", "partial", "partial", "final", "done"])
        self.assertEqual(events[-2]["text"], "今天下午")
        self.connect.assert_called_once()
        self.post.assert_not_awaited()

    def test_soft_speech_opens_gate_but_steady_background_does_not(self):
        quiet = b"\x80\x00" * 1024
        self.assertFalse(meet_asr.speech(quiet))
        self.assertTrue(meet_asr.speech(quiet[:1024] + bytes(1024)))

    async def test_immediate_handoff_splits_turns_without_losing_pcm_or_sending_slot_ids(self):
        first, second = Worker(), Worker()
        self.connect.return_value.__aenter__.side_effect = [first, second]
        a, b = b"\x00\x20" * 1024, b"\x00\x10" * 1024
        code, events = await self.run_stream([a + b"\x01\x00"] * 10 + [b + b"\x1f\x00"] * 8)
        self.assertEqual(code, 1000)
        spans = [(e["startFrame"], e["endFrame"]) for e in events if e["type"] == "final"]
        self.assertEqual(spans, [(0, 9), (10, 17)])
        self.assertEqual((first.pcm, second.pcm), (a * 10, b * 8))

    async def test_short_reply_does_not_steal_first_frames_of_following_speaker(self):
        self.connect.return_value.__aenter__.side_effect = [Worker(), Worker()]
        frame = b"\x00\x20" * 1024
        code, events = await self.run_stream([frame + b"\x01\x00"] * 2 + [frame + b"\x02\x00"] * 8)
        self.assertEqual(code, 1000)
        self.assertEqual([(e["startFrame"], e["endFrame"]) for e in events if e["type"] == "final"], [(0, 1), (2, 9)])

    async def test_utterances_use_original_inclusive_voice_frame_numbers(self):
        self.connect.return_value.__aenter__.side_effect = [Worker(), Worker()]
        voice, quiet = b"\x00\x20" * 1024, bytes(2048)
        code, events = await self.run_stream([quiet] * 8 + [voice, quiet, quiet, voice] + [quiet] * 20 + [voice])
        self.assertEqual(code, 1000)
        spans = [(e["startFrame"], e["endFrame"]) for e in events if e["type"] == "final"]
        self.assertEqual(spans, [(8, 11), (32, 32)])
        for e in events:
            if e["type"] == "partial":
                self.assertIn(e["startFrame"], (8, 32))
                self.assertLessEqual(e["startFrame"], e["endFrame"])

    async def test_simultaneous_sources_keep_raw_samples_and_original_clock(self):
        left, right = Worker(), Worker()
        self.connect.return_value.__aenter__.side_effect = [left, right]
        one, two = b"\x00\x20" * 1024, b"\x00\xe0" * 1024
        a, b = b"\x01\x00" + one, b"\x64\x00" + two
        silence = bytes(2)
        code, events = await self.run_stream([silence, a, a + b, b + a, b, silence], separate=True)
        self.assertEqual(code, 1000)
        self.assertTrue(events[0]["separate"])
        self.assertEqual(events[-1]["type"], "done")
        finals = {e["slot"]: (e["startFrame"], e["endFrame"]) for e in events if e["type"] == "final"}
        self.assertEqual(finals, {1: (1, 3), 100: (2, 4)})
        self.assertEqual({e["slot"] for e in events if e["type"] == "partial"}, {1, 100})
        self.assertEqual(left.pcm, bytes(2048) + one * 3 + bytes(4096))
        self.assertEqual(right.pcm, bytes(4096) + two * 3 + bytes(2048))
        self.post.assert_not_awaited()

    async def test_invalid_source_packets_fail_closed_and_dictation_cannot_multiplex(self):
        record = b"\x01\x00" + bytes(2048)
        for payload in (b"", bytes(2048), bytes(2050), b"\x65\0" + bytes(2048), record * 2, record * 101):
            self.assertEqual((await self.run_stream([payload], separate=True))[0], 1008)
        self.assertEqual((await self.run_stream(separate="true"))[0], 1008)
        self.room.lab = SimpleNamespace(epoch="now")
        self.assertEqual(await self.run_stream(mode="dictation", epoch="now", separate=True), (1008, []))
        self.assertEqual((await self.run_stream([bytes(2), record], separate=True))[0], 1000)
        self.connect.assert_not_called()

    async def test_interjection_splits_turns_even_when_it_starts_before_pause(self):
        a = b"\x01\0" + b"\0\x20" * 1024
        b = b"\x02\0" + b"\0\x10" * 1024
        c = b"\x03\0" + b"\0\x08" * 1024
        for overlap in (0, 1, 2, 5):
            for background, gap in ((b"", 0), (c, 0), (c, 1)):
                with self.subTest(overlap=overlap, third=bool(background), gap=gap):
                    self.connect.return_value.__aenter__.side_effect = [Worker() for _ in range(4)]
                    frames = [a] * 6 + [a + b] * overlap + [b] * 4 + [b""] * gap + [a] * 6
                    code, events = await self.run_stream([f + background for f in frames], separate=True)
                    self.assertEqual(code, 1000)
                    spans = sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                                   if e["type"] == "final")
                    expected = [(1, 0, 5 + overlap), (1, len(frames) - 6, len(frames) - 1), (2, 6, 9 + overlap)]
                    if background:
                        expected.append((3, 0, len(frames) - 1))
                    self.assertEqual(spans, expected)

    async def test_returning_interjection_is_new_after_an_endpoint(self):
        self.connect.return_value.__aenter__.side_effect = [Worker() for _ in range(5)]
        a = b"\x01\0" + b"\0\x20" * 1024
        b = b"\x02\0" + b"\0\x10" * 1024
        c = b"\x03\0" + b"\0\x08" * 1024
        frames = [a + b + c] * 6 + [a + c] * 12 + [a + b + c] + [b + c] * 4 + [a + c] * 6
        code, events = await self.run_stream(frames, separate=True)
        self.assertEqual(code, 1000)
        self.assertEqual(sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                                if e["type"] == "final"), [(1, 0, 18), (1, 23, 28), (2, 0, 5), (2, 18, 22), (3, 0, 28)])

    async def test_repeated_handoffs_with_a_continuous_third_speaker(self):
        a = b"\x01\0" + b"\0\x20" * 1024
        b = b"\x02\0" + b"\0\x10" * 1024
        c = b"\x03\0" + b"\0\x08" * 1024
        for early in (0, 1):
            with self.subTest(early=early):
                self.connect.return_value.__aenter__.side_effect = [Worker() for _ in range(6)]
                frames = ([a + c] * 6 + [a + b + c] * early + [b + c] * 4) * 2 + [a + c] * 6
                code, events = await self.run_stream(frames, separate=True)
                self.assertEqual(code, 1000)
                spans = sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                               if e["type"] == "final")
                n = 10 + early
                self.assertEqual(spans, [(1, 0, n - 5), (1, n, 2 * n - 5), (1, 2 * n, 2 * n + 5),
                                         (2, 6, n - 1), (2, n + 6, 2 * n - 1), (3, 0, 2 * n + 5)])

    async def test_long_overlap_does_not_split_at_a_breath(self):
        self.connect.return_value.__aenter__.side_effect = [Worker(), Worker()]
        a = b"\x01\0" + b"\0\x20" * 1024
        b = b"\x02\0" + b"\0\x10" * 1024
        code, events = await self.run_stream([a + b] * 6 + [b] * 4 + [a + b] * 6, separate=True)
        self.assertEqual(code, 1000)
        self.assertEqual(sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                                if e["type"] == "final"), [(1, 0, 15), (2, 0, 15)])

    async def test_intermittent_third_voice_does_not_fragment_sustained_overlap(self):
        self.connect.return_value.__aenter__.side_effect = [Worker() for _ in range(6)]
        a = b"\x01\0" + b"\0\x20" * 1024
        b = b"\x02\0" + b"\0\x10" * 1024
        c = b"\x03\0" + b"\0\x08" * 1024
        # B is speaking throughout. A takes a breath while C's level
        # flickers across the voice threshold in the middle of a phrase.
        frames = [a + b + c] * 5 + [a + b, b + c, b, b + c, b] + [a + b + c] * 5
        code, events = await self.run_stream(frames, separate=True)
        self.assertEqual(code, 1000)
        self.assertEqual(sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                                if e["type"] == "final"), [(1, 0, 14), (2, 0, 14), (3, 0, 14)])

    async def test_brief_dropout_just_before_a_breath_is_still_sustained_overlap(self):
        a, b, c, d = [bytes([n, 0]) + b"\0\x20" * 1024 for n in range(1, 5)]
        for gap, breath in ((1, 0), (2, 0), (2, 1)):
            with self.subTest(gap=gap, breath=breath):
                self.connect.return_value.__aenter__.side_effect = [Worker() for _ in range(6)]
                frames = [a + b + c + d] * 20 + [b + c + d] * breath + [a + b + d] * gap
                frames += [b + c + d] * 4 + [a + b + c + d] * 6
                code, events = await self.run_stream(frames, separate=True)
                self.assertEqual(code, 1000)
                spans = sorted((e["slot"], e["startFrame"], e["endFrame"]) for e in events
                               if e["type"] == "final")
                self.assertEqual(spans, [(slot, 0, len(frames) - 1) for slot in range(1, 5)])

    async def test_unavailable_transcription_never_announced(self):
        self.room.host = self.peer.id
        with patch.object(meet_asr, "CAPACITY", asyncio.Semaphore(0)):
            self.assertEqual(await self.run_stream(mode="transcription"), (1013, []))
        self.assertFalse(self.room.snapshot(self.peer)["transcribing"])

    async def test_failed_announcement_aborts_before_ready(self):
        self.room.host = self.peer.id
        guest = Peer(AsyncMock(), "guest", status="in")
        self.room.peers[guest.id] = guest
        guest.socket.send_json.side_effect = BrokenPipeError()
        socket, _ = self.channel(mode="transcription")
        await asyncio.wait_for(meeting_asr(socket, "test"), 1)
        socket.close.assert_awaited_once_with(code=1011)
        socket.send_json.assert_not_awaited()
        self.assertFalse(self.room.snapshot(self.peer)["transcribing"])
        self.assertFalse(self.peer.socket.send_json.call_args.args[0]["transcribing"])
        self.connect.assert_not_called()

    async def start_capture(self, **options):
        self.room.host = self.peer.id
        guest = Peer(AsyncMock(), "guest", status="in")
        self.room.peers[guest.id] = guest
        socket, pending = self.channel(mode="transcription", **options)
        ready = asyncio.Event()

        def received(event):
            if event["type"] == "ready":
                self.assertTrue(guest.socket.send_json.call_args.args[0]["transcribing"])
                ready.set()
            if event["type"] == "done":
                self.assertFalse(guest.socket.send_json.call_args.args[0]["transcribing"])

        socket.send_json.side_effect = received
        task = asyncio.create_task(meeting_asr(socket, "test"))
        await asyncio.wait_for(ready.wait(), 1)
        return task, socket, pending, guest

    async def test_host_capture_announces_only_status_and_allows_independent_captions(self):
        self.post.return_value = httpx.Response(
            200, json={"text": "今日会议<|2.53|>"}, request=httpx.Request("POST", meet_asr.FINAL_WORKER))
        late = Peer(AsyncMock(), "late", status="waiting")
        self.room.peers[late.id] = late
        task, socket, pending, guest = await self.start_capture()
        self.assertFalse(any(self.room.features.values()))
        self.assertNotIn("transcribing", self.room.snapshot(late))
        late.socket.send_json.assert_not_awaited()
        await self.room.action(self.peer, dict(type="admit", id=late.id))
        self.assertTrue(late.socket.send_json.call_args.args[0]["transcribing"])
        for mode, expected in (("transcription", 1008), ("captions", 1000)):
            other, inbox = self.channel(mode=mode)
            inbox.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
            await asyncio.wait_for(meeting_asr(other, "test"), 1)
            other.close.assert_awaited_once_with(code=expected)
        self.assertTrue(self.room.snapshot(guest)["transcribing"])
        for frame in [bytes(2048), b"\x00\x20" * 1024, bytes(2048)]:
            pending.put_nowait(dict(type="websocket.receive", bytes=frame))
        pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
        await asyncio.wait_for(task, 1)
        events = [call.args[0] for call in socket.send_json.call_args_list]
        self.post.assert_awaited_once()
        self.assertEqual(events[-3]["text"], "今天下午")
        self.assertEqual(events[-2], dict(type="final", text="今日會議", startFrame=1, endFrame=1))
        self.assertEqual(events[-1]["type"], "done")
        for person in (self.peer, guest, late):
            self.assertFalse(person.socket.send_json.call_args.args[0]["transcribing"])
            self.assertNotIn("今天", str(person.socket.send_json.call_args_list))
            self.assertNotIn("今日", str(person.socket.send_json.call_args_list))
        self.assertFalse(self.peer.streams)

    async def test_batch_timeout_or_busy_keeps_streaming_result(self):
        self.post.side_effect = httpx.ReadTimeout("deadline")
        pcm = b"\x00\x20" * 1024
        self.assertEqual(await meet_asr.transcribe_batch(pcm), "")
        async with meet_asr.REFINEMENT:
            self.assertEqual(await meet_asr.transcribe_batch(pcm), "")
        self.post.assert_awaited_once()

    async def test_overlapping_host_tracks_can_both_finish_the_second_pass(self):
        entered, release = asyncio.Event(), asyncio.Event()
        self.enterContext(patch.object(meet_asr, "REFINEMENT", asyncio.Semaphore(1)))

        async def post(url, **kwargs):
            entered.set()
            await release.wait()
            return httpx.Response(200, json={"text": "完整發言"}, request=httpx.Request("POST", url))

        self.post.side_effect = post
        self.connect.return_value.__aenter__.side_effect = [Worker(), Worker()]
        task, socket, pending, _ = await self.start_capture(separate=True)
        voice = b"\x00\x20" * 1024
        pending.put_nowait(dict(type="websocket.receive", bytes=b"\1\0" + voice + b"\2\0" + voice))
        pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
        await asyncio.wait_for(entered.wait(), 1)
        self.post.assert_awaited_once()
        release.set()
        await asyncio.wait_for(task, 1)
        finals = [call.args[0] for call in socket.send_json.call_args_list if call.args[0]["type"] == "final"]
        self.assertEqual({e["slot"]: e["text"] for e in finals}, {1: "完整發言", 2: "完整發言"})

    def test_context_must_match_before_replacing_a_short_reply(self):
        prefix = "你有聽到聲音嗎"
        self.assertEqual(meet_asr.choose_transcript("可以", "。", ""), "可以")
        self.assertEqual(meet_asr.choose_transcript("可以", prefix + "？", prefix), "可以")
        for output in ("", prefix, "聽到聲音嗎還沒", prefix + "重" * 40):
            self.assertEqual(meet_asr.choose_transcript("目前還沒有", output, prefix), "目前還沒有")
        self.assertEqual(meet_asr.choose_transcript("how", prefix + " 還沒", prefix), "還沒")

    async def test_punctuation_cannot_rewrite_words_numbers_or_switch_language(self):
        text = "會議下午兩點開始大家記得出席"
        with patch.object(meet_asr, "PUNCTUATION_URL", "http://internal/api/chat"):
            for candidate in ("會議下午三點開始，大家記得出席。", "meeting", {"error": True}, None, "會議下午兩點開始，大家記得出席。"):
                self.post.return_value = httpx.Response(
                    200, json={"message": {"content": candidate}}, request=httpx.Request("POST", meet_asr.PUNCTUATION_URL))
                expected = candidate if isinstance(candidate, str) and "兩點" in candidate else text
                self.assertEqual(await meet_asr.punctuate(text), expected)
            self.post.side_effect = httpx.ReadTimeout("deadline")
            self.assertEqual(await meet_asr.punctuate(text), text)

    async def test_cold_model_load_uses_no_text_and_never_holds_up_final_or_stop(self):
        loading, cancelled = asyncio.Event(), asyncio.Event()
        text = "會議下午兩點開始"

        async def post(url, **kwargs):
            if url == meet_asr.FINAL_WORKER:
                return httpx.Response(200, json={"text": text}, request=httpx.Request("POST", url))
            if kwargs["json"]["messages"]:
                raise httpx.ReadTimeout("cold start")
            loading.set()
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        self.post.side_effect = post
        with patch.object(meet_asr, "PUNCTUATION_URL", "http://internal/api/chat"):
            frame = b"\x00\x20" * 1024
            task, socket, pending, _ = await self.start_capture()
            pending.put_nowait(dict(type="websocket.receive", bytes=frame))
            pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
            await asyncio.wait_for(task, 1)
            self.assertTrue(loading.is_set() and cancelled.is_set())
            socket.close.assert_awaited_once_with(code=1000)
            self.assertEqual(socket.send_json.call_args_list[-2].args[0]["text"], text)
            self.assertFalse(meet_asr.PUNCTUATION.locked())

    async def test_only_active_host_speech_preloads_punctuation(self):
        with patch.object(meet_asr, "PUNCTUATION_URL", "http://internal/api/chat"):
            await self.run_stream([b"\x00\x20" * 1024], mode="captions")
            task, _, pending, _ = await self.start_capture()
            pending.put_nowait(dict(type="websocket.receive", bytes=bytes(2048)))
            pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
            await asyncio.wait_for(task, 1)
            self.post.assert_not_awaited()

    async def test_transfer_cancels_pending_batch_without_publishing_a_final(self):
        started = asyncio.Event()

        async def slow_batch(*args, **kwargs):
            started.set()
            await asyncio.Event().wait()

        self.post.side_effect = slow_batch
        task, socket, pending, guest = await self.start_capture()
        pending.put_nowait(dict(type="websocket.receive", bytes=b"\x00\x20" * 1024))
        pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
        await asyncio.wait_for(started.wait(), 1)
        await self.room.action(self.peer, dict(type="transfer", id=guest.id))
        await asyncio.wait_for(task, 1)
        socket.close.assert_awaited_once_with(code=1008)
        self.assertFalse(meet_asr.REFINEMENT.locked())
        self.assertFalse(any(c.args[0]["type"] in ("final", "done") for c in socket.send_json.call_args_list))

    async def test_transfer_revokes_even_an_idle_transcription(self):
        task, socket, pending, guest = await self.start_capture()
        await self.room.action(self.peer, dict(type="transfer", id=guest.id))
        self.assertFalse(guest.socket.send_json.call_args.args[0]["transcribing"])
        await self.room.action(guest, dict(type="transfer", id=self.peer.id))
        await asyncio.wait_for(task, 1)
        socket.close.assert_awaited_once_with(code=1008)
        self.assertFalse(self.peer.streams)

    async def test_transfer_cancels_parallel_workers_and_releases_all_decode_slots(self):
        workers = [Worker(), Worker()]
        self.connect.return_value.__aenter__.side_effect = workers
        limit = asyncio.Semaphore(2)
        with patch.object(meet_asr, "DECODERS", limit):
            task, socket, pending, guest = await self.start_capture(separate=True)
            voice = b"\x00\x20" * 1024
            pending.put_nowait(dict(type="websocket.receive", bytes=b"\1\0" + voice + b"\2\0" + voice))
            async with asyncio.timeout(1):
                while not all(w.pcm for w in workers):
                    await asyncio.sleep(0)
            self.assertTrue(limit.locked())
            await self.room.action(self.peer, dict(type="transfer", id=guest.id))
            await asyncio.wait_for(task, 1)
            socket.close.assert_awaited_once_with(code=1008)
            self.assertFalse(any(c.args[0]["type"] in ("final", "done") for c in socket.send_json.call_args_list))
            async with asyncio.timeout(1), limit, limit:
                self.assertTrue(limit.locked())

    async def test_host_leaves_during_decode(self):
        task, socket, pending, guest = await self.start_capture()
        draining = asyncio.Event()

        async def delay(frame):
            if not frame:
                draining.set()

        self.worker.send = delay
        pending.put_nowait(dict(type="websocket.receive", bytes=b"\x00\x20" * 1024))
        pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
        await asyncio.wait_for(draining.wait(), 1)
        self.room.drop(self.peer)
        self.assertFalse(self.room.snapshot(guest)["transcribing"])
        await asyncio.wait_for(task, 1)
        socket.close.assert_awaited_once_with(code=1008)
        self.assertFalse(any(c.args[0]["type"] == "final" for c in socket.send_json.call_args_list))

    async def test_end_and_socket_disconnect_clear_the_indicator(self):
        task, socket, pending, guest = await self.start_capture()
        pending.put_nowait(dict(type="websocket.disconnect"))
        await asyncio.wait_for(task, 1)
        socket.close.assert_not_awaited()
        self.assertFalse(guest.socket.send_json.call_args.args[0]["transcribing"])
        task, socket, pending, guest = await self.start_capture()
        await self.room.action(self.peer, dict(type="end"))
        await asyncio.wait_for(task, 1)
        self.assertIsNone(self.room.transcription)
        socket.close.assert_awaited_once_with(code=1008)

    async def test_room_revoked_during_decode(self):
        async def revoke(frame):
            if not frame:
                self.room.drop(self.peer)
                self.worker.eof.set()
        self.worker.send = revoke
        code, events = await self.run_stream([b"\x00\x20" * 1024])
        self.assertEqual(code, 1008)
        self.assertFalse(any(e["type"] in ("final", "done") for e in events))

    async def test_silent_or_invalid_audio_never_reaches_worker(self):
        self.assertEqual((await self.run_stream([bytes(2048)]))[0], 1000)
        self.assertEqual((await self.run_stream([bytes(2049)]))[0], 1008)
        for slot in (0, 32, 256):
            self.assertEqual((await self.run_stream([bytes(2048) + slot.to_bytes(2, "little")]))[0], 1008)
        self.connect.assert_not_called()

    async def test_cancel_during_finalization_releases_private_slot_for_retry(self):
        self.room.lab = SimpleNamespace(epoch="now")
        socket = AsyncMock()
        socket.receive_text.return_value = json.dumps(dict(
            key=self.peer.key, id=self.peer.id, mode="dictation", epoch="now"))
        pending = asyncio.Queue()
        socket.receive.side_effect = pending.get
        pending.put_nowait(dict(type="websocket.receive", bytes=b"\x00\x20" * 1024))
        pending.put_nowait(dict(type="websocket.receive", text='{"type":"stop"}'))
        draining = asyncio.Event()

        async def delayed(frame):
            if not frame:
                draining.set()
        closing, closed = asyncio.Event(), asyncio.Event()

        async def close(*args):
            closing.set()
            await closed.wait()

        self.connect.return_value.__aexit__.side_effect = close
        self.worker.send = delayed
        task = asyncio.create_task(meeting_asr(socket, "test"))
        await asyncio.wait_for(draining.wait(), 1)
        socket.client_state = WebSocketState.DISCONNECTED
        pending.put_nowait(dict(type="websocket.disconnect"))
        await asyncio.wait_for(closing.wait(), 1)
        try:
            self.assertEqual((await self.run_stream(mode="dictation", epoch="now"))[0], 1000)
        finally:
            closed.set()
            await asyncio.wait_for(task, 1)
        self.connect.return_value.__aexit__.assert_awaited_once()
        socket.close.assert_not_awaited()

    async def test_caption_disconnect_skips_second_close(self):
        socket = AsyncMock()
        socket.receive_text.return_value = json.dumps(dict(key=self.peer.key, id=self.peer.id, mode="captions"))
        socket.receive.return_value = dict(type="websocket.disconnect")
        await asyncio.wait_for(meeting_asr(socket, "test"), 1)
        socket.close.assert_not_awaited()
        self.assertFalse(self.peer.streams)

    async def test_client_closes_after_done_before_server_close(self):
        pending = asyncio.Queue()
        hello = dict(key=self.peer.key, id=self.peer.id, mode="captions")
        pending.put_nowait(dict(type="websocket.connect"))
        for data in (hello, {"type": "stop"}):
            pending.put_nowait(dict(type="websocket.receive", text=json.dumps(data)))
        events = []

        async def send(message):
            if message["type"] == "websocket.close":
                raise BrokenPipeError()
            if message["type"] == "websocket.send":
                events.append(json.loads(message["text"])["type"])

        socket = WebSocket({"type": "websocket"}, pending.get, send)
        await asyncio.wait_for(meeting_asr(socket, "test"), 1)
        self.assertEqual(events, ["ready", "done"])
        self.assertFalse(self.peer.streams)

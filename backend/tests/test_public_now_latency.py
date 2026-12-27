import asyncio
import unittest
from contextlib import nullcontext
from unittest.mock import AsyncMock, Mock, patch

from app.services import realtime
from app.services.realtime import _public_context_component_state_message, session_public_context_state


class PublicNowLatencyMessageTests(unittest.TestCase):
    def tearDown(self) -> None:
        session_public_context_state.pop("latency-room", None)

    def test_public_context_state_message_exposes_latency_diagnostics(self) -> None:
        session_public_context_state["latency-room"] = {
            "component_ids": ["qr_code"],
            "task_item_ids": [2],
            "source": "auto",
            "match_count": 3,
            "delivered_count": 2,
            "timestamp_ms": 3000,
            "event_timestamp_ms": 1000,
            "matching_started_at_ms": 1800,
            "matching_completed_at_ms": 2900,
            "debounce_ms": 750,
            "queue_delay_ms": 800,
            "matching_duration_ms": 1100,
            "event_to_state_ms": 1900,
            "text_chars": 42,
            "context_chars": 120,
            "target_participant_count": 2,
            "board_connection_count": 4,
            "admin_connection_count": 1,
            "transcript_segment_id": "77",
        }

        message = _public_context_component_state_message("latency-room")

        self.assertEqual(message["eventTimestampMs"], 1000)
        self.assertEqual(message["event_timestamp_ms"], 1000)
        self.assertEqual(message["eventToStateMs"], 1900)
        self.assertEqual(message["matchingDurationMs"], 1100)
        self.assertEqual(message["queueDelayMs"], 800)
        self.assertEqual(message["targetParticipantCount"], 2)
        self.assertEqual(message["textChars"], 42)
        self.assertEqual(message["contextChars"], 120)
        self.assertEqual(message["transcriptSegmentId"], "77")
        self.assertIsInstance(message["adminBroadcastAtMs"], int)

    def test_replay_uses_state_time_for_missing_duration_and_preserves_zero(self) -> None:
        state = session_public_context_state["latency-room"] = {
            "event_timestamp_ms": 1000,
            "matching_completed_at_ms": 1800,
            "timestamp_ms": 2100,
        }
        self.assertEqual(_public_context_component_state_message("latency-room")["eventToStateMs"], 1100)
        state["event_to_state_ms"] = 0
        self.assertEqual(_public_context_component_state_message("latency-room")["eventToStateMs"], 0)


class PublicNowPublicationTests(unittest.IsolatedAsyncioTestCase):
    async def test_independent_board_sends_overlap_and_keep_matches_private(self) -> None:
        room = "latency-room"
        self.addCleanup(session_public_context_state.pop, room, None)
        received = {}
        started_at_completion = []

        async def send(session_id, participant_id, message):
            received[participant_id] = message["payload"]["matches"]
            await asyncio.sleep(0)
            started_at_completion.append(len(received))
            return participant_id == "1"

        with (
            patch.object(realtime.board_manager, "get_participants", return_value=["1", "2"]),
            patch.object(realtime.board_manager, "send_to", send),
            patch.object(realtime.admin_manager, "broadcast") as broadcast,
        ):
            state = await realtime._publish_public_context_matches(
                room,
                matches=[realtime.PublicContextMatch(idea_block_id=3, user_id=1, reason="synthetic")],
                source="auto",
            )

        self.assertEqual(started_at_completion, [2, 2])
        self.assertEqual(received["1"][0]["ideaBlockId"], "3")
        self.assertEqual(received["2"], [])
        self.assertEqual(state["delivered_count"], 1)
        self.assertEqual(state["target_participant_count"], 2)
        broadcast.assert_awaited_once()

    async def test_admin_and_latency_events_include_board_send_time(self) -> None:
        room = "latency-room"
        for cache in (session_public_context_state, realtime._public_context_windows, realtime.session_phases):
            self.addCleanup(cache.pop, room, None)
        now = 1000

        async def match(*args, **kwargs):
            nonlocal now
            now += 50
            return [realtime.PublicContextMatch(idea_block_id=1, user_id=1, reason="synthetic")]

        async def send(*args):
            nonlocal now
            now += 150
            return True

        db = Mock(commit=AsyncMock())
        with (
            patch.object(realtime, "PUBLIC_CONTEXT_MATCH_DEBOUNCE_SECONDS", 0),
            patch.object(realtime, "_now_ms", lambda: now),
            patch.object(realtime, "SessionLocal", return_value=nullcontext(db)),
            patch.object(realtime, "find_public_context_matches", match),
            patch.object(realtime.board_manager, "get_participants", return_value=["1", "2"]),
            patch.object(realtime.board_manager, "send_to", send),
            patch.object(realtime.admin_manager, "broadcast") as broadcast,
        ):
            await realtime.broadcast_public_transcript_line(room, participant_id="1", text="synthetic")
            await realtime._public_context_matching_tasks[room]

        message = broadcast.await_args.args[1]
        self.assertEqual(message["stateUpdatedAtMs"] - message["eventTimestampMs"], 350)
        self.assertEqual(message["eventToStateMs"], 350)
        self.assertEqual(message["matchingDurationMs"], 50)
        events = {call.args[0].stage: call.args[0] for call in db.add.call_args_list}
        total = events["public_now_event_to_state"]
        self.assertEqual(total.duration_ms, message["eventToStateMs"])
        self.assertEqual(total.event_metadata["post_match_to_state_ms"], 300)
        db.commit.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()

"""Meeting control traffic stays in memory, including during admission."""
import unittest

from app.routes.meet import Peer, Room


class Inbox:
    def __init__(self):
        self.events = []

    async def send_json(self, payload):
        self.events.append(payload)


class MeetTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.room = Room("owner", admitted={"owner"})
        self.host, self.guest, self.lobby = [Peer(Inbox(), name) for name in ("owner", "guest", "lobby")]
        for p in (self.host, self.guest, self.lobby):
            self.room.peers[p.id] = p
            await self.room.action(p, dict(type="join", name=p.key))

    async def act(self, peer, op, **data):
        await self.room.action(peer, dict(type=op, **data))

    async def test_waiting_and_host(self):
        for field in ("media", "permissions", "waiting", "people"):
            self.assertNotIn(field, self.room.snapshot(self.guest))
        await self.act(self.guest, "admit", id=self.guest.id)
        await self.act(self.guest, "end")
        self.assertFalse(self.room.ended)
        self.assertEqual(self.guest.status, "waiting")
        await self.act(self.host, "admit", id=self.guest.id)
        await self.act(self.guest, "hand")
        self.assertGreater(self.guest.hand, 0)
        await self.act(self.host, "lower", id=self.guest.id)
        self.assertFalse(self.guest.hand)
        await self.act(self.host, "transfer", id=self.guest.id)
        await self.act(self.host, "end")
        self.assertFalse(self.room.ended)
        await self.act(self.guest, "end")
        self.assertEqual(self.host.status, "ended")

    async def test_chat_and_removal(self):
        await self.act(self.host, "admit", id=self.guest.id)
        await self.act(self.guest, "chat", id=self.host.id, name="fake", text="hello")
        self.assertEqual(self.host.socket.events[-1]["id"], self.guest.id)
        self.assertNotIn("text", self.lobby.socket.events[-1])
        await self.act(self.host, "permission", flag="chat")
        await self.act(self.guest, "chat", text="blocked")
        self.assertNotIn("text", self.host.socket.events[-1])
        before = self.room.media
        await self.act(self.host, "remove", id=self.guest.id)
        self.assertNotEqual(before, self.room.media)
        self.assertNotIn("media", self.room.snapshot(self.guest))
        self.assertNotIn(self.guest.key, self.room.admitted)

    async def test_leave_and_return(self):
        await self.act(self.host, "admit", id=self.guest.id)
        self.room.drop(self.host)
        self.assertEqual(self.room.host, self.guest.id)
        previous = self.room.media
        self.room.drop(self.guest)
        self.assertNotEqual(previous, self.room.media)
        self.assertTrue(self.room.snapshot(self.host)["canJoin"])
        self.assertFalse(self.room.snapshot(self.lobby)["canJoin"])

    async def test_separate_control_plane(self):
        await self.act(self.host, "admit", id=self.guest.id)
        await self.act(self.host, "transfer", id=self.guest.id)
        await self.act(self.guest, "configure", flag="notes")
        self.assertFalse(any(self.room.features.values()))
        await self.act(self.host, "configure", flag="notes")
        self.assertTrue(self.room.snapshot(self.guest)["features"]["notes"])
        self.assertFalse(any(Room("").features.values()))
        await self.act(self.host, "configure", flag="reset")
        self.assertFalse(any(self.room.features.values()))

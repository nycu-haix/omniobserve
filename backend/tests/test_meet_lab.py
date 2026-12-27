"""Exercise the private, shared and public projections of the meet laboratory."""
import asyncio
import unittest
from uuid import uuid4

from app.routes.meet import Peer, Room


CONFIG = dict(options=["海邊", "美術館", "球場"], cue="auto", delivery="now", decision="choose",
              poke=True, seconds=5, poll=True, anonymous=True)


class Inbox:
    def __init__(self):
        self.events = []

    async def send_json(self, payload):
        self.events.append(payload)


class MeetLabTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.room = Room("owner", admitted={"host", "b", "c"})
        self.owner, self.a, self.b, self.c, self.guest = [
            Peer(Inbox(), key) for key in ("owner", "host", "b", "c", "waiting")
        ]
        for peer in (self.owner, self.a, self.b, self.c, self.guest):
            self.room.peers[peer.id] = peer
            if peer != self.owner:
                await self.room.action(peer, dict(type="join", name=peer.key))
        await self.configure()
        self.addCleanup(self.room.clear_lab)

    async def configure(self, **config):
        await self.room.action(self.owner, dict(type="labConfig", config={**CONFIG, **config}))

    def view(self, peer):
        return self.room.snapshot(peer)["lab"]

    async def act(self, peer, action, **data):
        await self.room.action(peer, {"type": "lab", "epoch": self.room.lab.epoch, "action": action, **data})

    async def signal(self, peer, basis="time", direction="up"):
        key = str(uuid4())
        await self.act(peer, "signal", id=key, basis=basis, direction=direction, option=0, text="private draft")
        return key

    def card(self, peer, key):
        return next(s for s in self.view(peer)["signals"] if s["id"] == key)

    async def release(self, peer, key, allow):
        await self.act(peer, "release", id=key, token=self.card(peer, key)["pending"], allow=allow)

    async def poke(self, peer, route="relay", **data):
        await self.act(peer, "poke", route=route, id=str(uuid4()), option=0,
                       direction="up", text="想聽另一個選擇嗎？", **data)

    async def test_neutral_note_can_ask_but_cannot_match(self):
        await self.signal(self.a, direction="")
        self.assertEqual(self.view(self.a)["signals"], [])
        await self.signal(self.a)
        await self.signal(self.c)
        await self.act(self.a, "poke", route="relay", id=str(uuid4()), option=0,
                       direction="", text="想聽其他想法嗎？")
        self.assertTrue(self.view(self.b)["inbox"])
        self.assertFalse(self.view(self.c)["inbox"])

    async def test_scope_reset_and_stale_actions(self):
        epoch = self.room.lab.epoch
        for p in (self.guest, self.a):
            await self.room.action(p, dict(type="labConfig", config=None))
        for options in (["same", "same "], [" "], [None, "bad"]):
            await self.configure(options=options)
        self.assertEqual(self.room.lab.epoch, epoch)
        self.assertNotIn("lab", self.room.snapshot(self.guest))
        await self.signal(self.guest)
        await self.signal(self.owner)
        await self.signal(self.a)
        self.assertFalse(self.view(self.a)["signals"][0]["matched"])
        self.assertEqual(self.view(self.owner)["signals"], [])
        await self.poke(self.a)
        timer = self.room.lab_timer
        await self.configure(cue="off", poll=False, poke=False)
        self.assertTrue(timer.cancelled())
        await self.act(self.a, "board", epoch=epoch, focus=1)
        await self.signal(self.a)
        await self.poke(self.a)
        await self.act(self.a, "vote", value=5)
        self.assertEqual(self.view(self.a)["focus"], 0)
        self.assertIsNone(self.view(self.a)["poll"])
        self.assertFalse(self.view(self.a)["signals"] or self.view(self.a)["sent"])
        await self.room.action(self.owner, dict(type="configure", flag="reset"))
        self.assertNotIn("lab", self.room.snapshot(self.a))

    async def test_per_pair_release_decline_and_withdrawal(self):
        await self.configure(cue="ask")
        a, b = await self.signal(self.a), await self.signal(self.b)
        self.assertTrue(self.view(self.a)["signals"][0]["pending"])
        await self.release(self.a, a, True)
        self.assertFalse(self.view(self.b)["signals"][0]["matched"])
        await self.release(self.b, b, True)
        await self.act(self.a, "reason", id=a, audience=self.card(self.a, a)["audience"], text="出發較早")
        self.assertEqual(self.view(self.b)["signals"][0]["reasons"], ["出發較早"])
        c = await self.signal(self.c)
        await self.release(self.c, c, True)
        self.assertTrue(self.view(self.a)["signals"][0]["pending"])
        self.assertFalse(self.view(self.c)["signals"][0]["matched"])
        await self.release(self.a, a, False)
        await self.release(self.b, b, False)
        self.assertFalse(self.view(self.a)["signals"][0]["pending"])
        self.assertFalse(self.view(self.c)["signals"][0]["matched"])
        await self.act(self.a, "withdraw", id=a)
        self.assertEqual(self.view(self.b)["signals"][0]["reasons"], [])
        self.assertFalse(self.view(self.b)["signals"][0]["matched"])

    async def test_revoke_only_the_granted_pair(self):
        await self.configure(cue="ask")
        a, b, c = await self.signal(self.a), await self.signal(self.b), await self.signal(self.c)
        first = self.card(self.a, a)["pending"]
        await self.release(self.a, a, True)
        self.assertEqual(self.card(self.a, a)["grants"], [first])
        second = self.card(self.a, a)["pending"]
        await self.release(self.a, a, True)
        self.assertEqual(self.card(self.a, a)["grants"], [first, second])
        await self.release(self.b, b, True)
        self.assertTrue(self.card(self.a, a)["matched"])
        self.assertEqual(self.card(self.a, a)["grants"], [second])
        await self.release(self.c, c, True)
        self.assertFalse(self.card(self.a, a)["grants"])
        await self.act(self.a, "reason", id=a, audience=self.card(self.a, a)["audience"], text="給配對者")
        await self.act(self.b, "revoke", id=b, token=first)
        self.assertTrue(self.card(self.b, b)["matched"])
        await self.act(self.a, "revoke", id=a, token=first)
        self.assertFalse(self.card(self.b, b)["matched"])
        self.assertEqual(self.card(self.b, b)["reasons"], [])
        self.assertEqual(self.card(self.c, c)["reasons"], ["給配對者"])
        self.assertTrue(self.card(self.c, c)["matched"])
        await self.act(self.a, "revoke", id=a, token=second)
        self.assertFalse(self.card(self.c, c)["matched"])

    async def test_approval_is_one_pair_only_and_not_replayable(self):
        await self.configure(cue="ask")
        a, b = await self.signal(self.a), await self.signal(self.b)
        first = self.card(self.a, a)["pending"]
        self.assertNotEqual(first, self.card(self.b, b)["pending"])
        c = await self.signal(self.c)
        await self.release(self.b, b, True)
        await self.release(self.c, c, True)
        await self.act(self.a, "release", id=a, token=first, allow=True)
        self.assertTrue(self.card(self.b, b)["matched"])
        self.assertFalse(self.card(self.c, c)["matched"])
        second = self.card(self.a, a)["pending"]
        self.assertTrue(second and first != second)
        await self.act(self.a, "release", id=a, token=first, allow=True)
        self.assertEqual(self.card(self.a, a)["pending"], second)
        await self.act(self.c, "withdraw", id=c)
        await self.act(self.c, "withdraw", id=c)
        self.assertEqual(self.c.socket.events[-1]["type"], "state")
        self.assertIsNone(self.card(self.a, a)["pending"])
        await self.act(self.c, "signal", id=c, option=0, direction="up", basis="time")
        await self.act(self.a, "release", id=a, token=second, allow=True)
        self.assertNotEqual(self.card(self.a, a)["pending"], second)
        self.assertTrue(self.card(self.a, a)["pending"])

    async def test_reasons_require_current_card_and_audience(self):
        a, b = await self.signal(self.a), await self.signal(self.b)
        first = self.card(self.a, a)["audience"]
        self.assertTrue(first and first != self.card(self.b, b)["audience"])
        second_card = await self.signal(self.a)
        c = await self.signal(self.c)
        for token in (first, None, self.card(self.a, second_card)["audience"]):
            await self.act(self.a, "reason", id=a, audience=token, text="do not share")
        self.assertFalse(self.card(self.b, b)["reasons"] or self.card(self.c, c)["reasons"])
        current = self.card(self.a, a)["audience"]
        await self.act(self.a, "reason", id=a, audience=current, text="ready")
        self.assertEqual(self.card(self.c, c)["reasons"], ["ready"])
        await self.act(self.a, "withdraw", id=a)
        await self.act(self.a, "signal", id=a, option=0, direction="up", basis="time")
        await self.act(self.a, "reason", id=a, audience=current, text="stale")
        self.assertFalse(self.card(self.b, b)["reasons"] or self.card(self.c, c)["reasons"])

    async def test_match_basis_and_reason_recipient_boundaries(self):
        a = await self.signal(self.a)
        await self.signal(self.a)
        await self.signal(self.b, direction="down")
        self.assertFalse(self.view(self.a)["signals"][0]["matched"])
        await self.signal(self.b, "cost")
        self.assertEqual(self.view(self.a)["signals"][0]["kind"], "different")
        await self.act(self.a, "reason", id=a, audience=self.card(self.a, a)["audience"], text="optional reason")
        await self.signal(self.c)
        self.assertEqual(self.view(self.a)["signals"][0]["kind"], "mixed")
        self.assertNotIn("optional reason", str(self.view(self.c)))
        self.assertNotIn("private draft", str(self.view(self.b)))
        self.assertNotIn(a, str(self.view(self.b)))
        await self.room.action(self.a, dict(type="remove", id=self.b.id))
        self.assertNotIn("lab", self.room.snapshot(self.b))
        self.assertEqual(self.view(self.a)["signals"][0]["kind"], "same")
        self.room.drop(self.c)
        self.assertFalse(self.view(self.a)["signals"][0]["matched"])

    async def test_relay_priority_and_expiry(self):
        await self.signal(self.a)
        await self.signal(self.c)
        await self.poke(self.a)
        first = self.view(self.c)["inbox"][0]["id"]
        self.assertEqual(self.view(self.a)["sent"][-1]["expires"], self.view(self.c)["inbox"][0]["expires"])
        self.assertFalse(self.view(self.b)["inbox"])
        await self.act(self.b, "reply", id=first, answer="agree")
        self.assertTrue(self.view(self.c)["inbox"])
        next(self.room.lab.active()).expires = 0
        await self.room.expire_lab(self.room.lab)
        self.assertFalse(self.view(self.c)["inbox"])
        await self.act(self.c, "reply", id=first, answer="agree")
        second = self.view(self.b)["inbox"][0]["id"]
        self.assertNotEqual(first, second)
        await self.act(self.b, "reply", id=second, answer="hear")
        await self.act(self.b, "reply", id=second, answer="offer")
        sent = self.view(self.a)["sent"][0]
        self.assertEqual((sent["hear"], sent["agree"], sent["offer"]), (1, 0, 0))
        self.assertFalse(sent["active"])
        self.assertFalse(sent["direct"])
        self.assertIsNone(self.room.lab_timer)

    async def test_routes_pass_removal_and_timeout(self):
        for route, args, recipient in [
            ("quiet", dict(speaker=self.b.id), self.c),
            ("speaker", dict(speaker=self.b.id), self.b),
            ("pick", dict(target=self.c.id), self.c),
        ]:
            await self.poke(self.a, route, **args)
            self.assertTrue(self.view(self.a)["sent"][-1]["direct"])
            self.assertTrue(self.view(recipient)["inbox"][0]["direct"])
            other = self.b if recipient is self.c else self.c
            self.assertFalse(self.view(other)["inbox"] or self.view(self.owner)["inbox"])
            request = self.view(recipient)["inbox"][0]
            self.assertEqual(set(request), {"id", "expires", "text", "direct"})
            await self.act(recipient, "reply", id=request["id"], answer="pass")
            self.assertFalse(self.view(self.a)["sent"][-1]["active"])
        await self.poke(self.a)
        self.room.drop(self.b)
        self.assertTrue(self.view(self.c)["inbox"])
        next(self.room.lab.active()).expires = 0
        self.room.schedule_lab()
        async with asyncio.timeout(1):
            while self.room.lab_timer:
                await asyncio.sleep(0.01)
        self.assertFalse(self.view(self.c)["inbox"])
        await self.poke(self.a)
        await self.room.action(self.a, dict(type="end"))
        self.assertIsNone(self.room.lab)
        self.assertIsNone(self.room.lab_timer)

    async def test_board_vote_focus_and_finalize(self):
        await self.act(self.b, "board", focus=1)
        await self.act(self.a, "board", order=[1, 1, 2], focus=1)
        await self.act(self.a, "board", budget=[1, 2, 3], focus=1)
        self.assertEqual(self.view(self.b)["focus"], 0)
        await self.act(self.b, "vote", value=2)
        await self.act(self.b, "vote", value=3, note="middle")
        await self.act(self.a, "vote", value=1, note="low")
        await self.act(self.c, "vote", value=7)
        await self.act(self.c, "vote", value=8)
        self.assertEqual(self.view(self.owner)["poll"], dict(count=3, low=1, high=7, notes=["low"]))
        self.assertEqual(self.view(self.b)["poll"]["mineNote"], "middle")
        await self.act(self.a, "board", order=[1, 2, 0], budget=[10, 20, 70], final=True)
        await self.act(self.c, "vote", value=4)
        await self.act(self.a, "board", focus=1, final=False)
        self.assertTrue(self.view(self.b)["final"])
        self.assertEqual(self.view(self.c)["poll"]["mine"], 7)
        await self.act(self.a, "board", final=False)
        await self.act(self.a, "board", focus=1)
        await self.act(self.b, "vote", focus=0, value=2)
        self.assertEqual(self.view(self.a)["poll"]["count"], 0)

    async def test_anonymous_requires_permission(self):
        await self.act(self.b, "anonymous", text="公開訊息")
        self.assertEqual(self.a.socket.events[-1], dict(type="chat", id="anonymous", name="匿名", text="公開訊息"))
        self.assertNotIn("公開訊息", str(self.guest.socket.events))
        await self.room.action(self.a, dict(type="permission", flag="chat"))
        await self.act(self.b, "anonymous", text="blocked")
        self.assertNotIn("blocked", str(self.a.socket.events))

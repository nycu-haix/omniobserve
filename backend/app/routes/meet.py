"""Short-lived meeting state for the single-worker API. No study or DB dependencies."""
import asyncio
import json
import secrets
import string
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from starlette.websockets import WebSocketState

from app.services import meet_asr
from app.services.meet_lab import Lab, LabError, now_ms, text as lab_text

router = APIRouter()
ROOM_TTL = 3600
rooms = {}


def code():
    return "-".join("".join(secrets.choice(string.ascii_lowercase) for _ in range(n)) for n in (3, 4, 3))


@dataclass
class Peer:
    socket: WebSocket
    key: str
    id: str = field(default_factory=lambda: secrets.token_hex(8))
    name: str = ""
    status: str = "lobby"
    endpoint: str = ""
    mic: bool = False
    camera: bool = False
    sharing: bool = False
    presentation: str = ""
    hand: float = 0
    streams: dict[str, WebSocket] = field(default_factory=dict)

    def public(self):
        return {k: getattr(self, k) for k in ("id", "name", "endpoint", "mic", "camera", "sharing", "presentation", "hand")}


@dataclass
class Room:
    owner: str
    features: dict = field(default_factory=lambda: dict(notes=False, shareIdeas=False, transcript=False))
    media: str = field(default_factory=lambda: secrets.token_hex(20))
    host: str = ""
    peers: dict = field(default_factory=dict)
    admitted: set = field(default_factory=set)
    permissions: dict = field(default_factory=lambda: dict(chat=True, reactions=True, share=True, open=False, mic=True, camera=True))
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    ended: bool = False
    expiry: asyncio.TimerHandle | None = None
    lab: Lab | None = None
    lab_timer: asyncio.TimerHandle | None = None
    transcription: asyncio.Event | None = None

    def members(self):
        return [p for p in self.peers.values() if p.status == "in"]

    def snapshot(self, peer):
        members = self.members()
        state = dict(type="state", status=peer.status, id=peer.id, count=len(members),
                     canJoin=peer.key in self.admitted or self.permissions["open"])
        if peer.status == "in" or peer.key == self.owner:
            state["features"] = self.features
            if self.lab:
                state["lab"] = self.lab.snapshot(None if peer.key == self.owner else peer.id)
        if peer.status == "in":
            state.update(host=self.host, people=[p.public() for p in members],
                         media=self.media, permissions=self.permissions,
                         transcribing=self.transcription is not None)
            if peer.id == self.host:
                state["waiting"] = [p.public() for p in self.peers.values() if p.status == "waiting"]
        return state

    async def publish(self, event=None, *, members_only=False):
        recipients = self.members() if event or members_only else list(self.peers.values())
        return all(await asyncio.gather(*(send(p.socket, event or self.snapshot(p)) for p in recipients)))

    @asynccontextmanager
    async def transcribe(self, revoked, check):
        # Publish the indicator before accepting audio. Only the host ASR socket gets text.
        try:
            async with self.lock:
                check()
                if self.transcription is not None:
                    raise ValueError()
                self.transcription = revoked
                if not await self.publish(members_only=True):
                    raise OSError("Unable to announce transcription")
            yield revoked
        finally:
            async with self.lock:
                if self.transcription is revoked:
                    self.transcription = None
                    await self.publish(members_only=True)

    def revoke_transcription(self):
        if self.transcription is not None:
            self.transcription.set()
            self.transcription = None

    def schedule_lab(self):
        if self.lab_timer:
            self.lab_timer.cancel()
            self.lab_timer = None
        lab = self.lab
        if lab and (deadline := lab.deadline()) is not None:
            self.lab_timer = asyncio.get_running_loop().call_later(
                max(0, (deadline - now_ms()) / 1000), lambda: asyncio.create_task(self.expire_lab(lab))
            )

    async def expire_lab(self, lab):
        async with self.lock:
            if lab is self.lab:
                lab.expire()
                self.schedule_lab()
                await self.publish()

    def clear_lab(self):
        self.lab = None
        self.schedule_lab()

    async def prototype(self, p, data):
        try:
            if data["type"] == "labConfig":
                if p.key != self.owner or "config" not in data:
                    return
                self.lab = Lab(data["config"]) if data["config"] is not None else None
            elif p.status != "in" or p.key == self.owner or not self.lab or data.get("epoch") != self.lab.epoch:
                return
            elif data.get("action") == "anonymous":
                if not self.permissions["chat"] or not self.lab.config.anonymous:
                    raise LabError("目前不允許匿名留言。")
                await self.publish(dict(type="chat", name="匿名", id="anonymous", text=lab_text(data.get("text"), 300)))
                return
            else:
                self.lab.action(p.id, data, [m.id for m in self.members()], self.host == p.id)
            self.schedule_lab()
            await self.publish()
        except LabError as error:
            await send(p.socket, dict(type="labError", text=str(error)))

    def drop(self, p):
        self.peers.pop(p.id, None)
        if self.lab:
            self.lab.drop(p.id)
            self.schedule_lab()
        if self.host == p.id:
            self.revoke_transcription()
            self.host = next((m.id for m in self.members()), "")
        if not self.members():
            self.media = secrets.token_hex(20)

    async def action(self, p, data):
        op = data.get("type")
        if op in ("labConfig", "lab"):
            await self.prototype(p, data)
            return
        if op == "configure" and p.key == self.owner:
            flag = data.get("flag")
            if flag == "reset":
                self.features = dict.fromkeys(self.features, False)
                self.clear_lab()
            elif isinstance(flag, str) and flag in self.features:
                if flag == "shareIdeas" and not self.features["notes"]:
                    return
                self.features[flag] = not self.features[flag]
                if not self.features["notes"]:
                    self.features["shareIdeas"] = False
            else:
                return
        elif op == "join" and p.status == "lobby":
            name = data.get("name")
            if not isinstance(name, str) or not name.strip():
                return
            p.name = name.strip()[:60]
            if p.key in self.admitted or self.permissions["open"]:
                p.status = "in"
                self.host = self.host or p.id
                self.admitted.add(p.key)
            else:
                p.status = "waiting"
        elif p.status != "in":
            return
        elif op == "media":
            endpoint = data.get("endpoint")
            if not isinstance(endpoint, str) or len(endpoint) > 64:
                return
            presentation = data.get("presentation", "")
            if not isinstance(presentation, str) or len(presentation) > 64 or presentation == endpoint:
                return
            taken = {value for m in self.members() if m is not p for value in (m.endpoint, m.presentation) if value}
            if not endpoint or endpoint in taken or presentation in taken:
                return
            p.endpoint = endpoint
            p.mic = data.get("mic") is True and (self.permissions["mic"] or self.host == p.id)
            p.camera = data.get("camera") is True and (self.permissions["camera"] or self.host == p.id)
            p.presentation = presentation if self.permissions["share"] or self.host == p.id else ""
            p.sharing = bool(p.presentation)
        elif op == "hand":
            p.hand = 0 if p.hand else time.time()
        elif op in ("chat", "reactions") and self.permissions[op]:
            text = data.get("text")
            if isinstance(text, str) and text.strip() and len(text) <= (2000 if op == "chat" else 16):
                await self.publish(dict(type=op, text=text.strip(), name=p.name, id=p.id))
            return
        elif p.id == self.host:
            target = data.get("id")
            other = self.peers.get(target) if isinstance(target, str) else None
            flag = data.get("flag")
            if op == "end":
                self.ended = True
                self.revoke_transcription()
                self.clear_lab()
                for member in self.peers.values():
                    member.status = "ended"
            elif op == "permission" and isinstance(flag, str) and flag in self.permissions:
                self.permissions[flag] = not self.permissions[flag]
                if self.permissions["open"]:
                    for member in self.peers.values():
                        if member.status == "waiting":
                            member.status = "in"
                            self.admitted.add(member.key)
            elif not other or other is p:
                return
            elif other.status == "waiting" and op in ("admit", "deny"):
                other.status = "in" if op == "admit" else "denied"
                if op == "admit":
                    self.admitted.add(other.key)
            elif other.status != "in":
                return
            elif op == "remove":
                self.admitted.discard(other.key)
                other.status = "removed"
                if self.lab:
                    self.lab.drop(other.id)
                    self.schedule_lab()
                self.media = secrets.token_hex(20)
            elif op == "mute":
                await send(other.socket, dict(type="mute"))
                return
            elif op == "lower":
                other.hand = 0
            elif op == "transfer":
                self.revoke_transcription()
                self.host = other.id
            else:
                return
            if not self.permissions["share"]:
                for member in self.members():
                    if member.id != self.host:
                        member.presentation = ""
                        member.sharing = False
        else:
            return
        await self.publish()


async def send(socket, payload):
    try:
        await asyncio.wait_for(socket.send_json(payload), timeout=2)
        return True
    except (TimeoutError, WebSocketDisconnect, RuntimeError, OSError):
        return False


async def receive(socket):
    raw = await socket.receive_text()
    if len(raw) > 16384:
        raise ValueError()
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError()
    return data


@router.websocket("/ws/meet/{room_id}")
async def meeting(socket: WebSocket, room_id: str):
    await socket.accept()
    peer = None
    room = None
    try:
        hello = await asyncio.wait_for(receive(socket), timeout=10)
        key = hello.get("key")
        if not isinstance(key, str) or not 32 <= len(key) <= 80:
            raise ValueError()
        if room_id == "new" and len(rooms) < 2000:
            room_id = code()
            while room_id in rooms:
                room_id = code()
            owner = key if hello.get("setup") is True else ""
            host_key = hello.get("hostKey") if owner else key
            if not isinstance(host_key, str) or not 32 <= len(host_key) <= 80:
                raise ValueError()
            rooms[room_id] = Room(owner, admitted={host_key})
        room = rooms.get(room_id)
        if not room or room.ended or len(room.peers) >= 100 or bool(hello.get("setup")) != (key == room.owner):
            await send(socket, dict(type="state", status="ended" if room and room.ended else "invalid"))
            await socket.close()
            return
        async with room.lock:
            if room.ended or rooms.get(room_id) is not room:
                await send(socket, dict(type="state", status="ended"))
                await socket.close()
                return
            if room.expiry:
                room.expiry.cancel()
            peer = Peer(socket, key)
            room.peers[peer.id] = peer
            await send(socket, dict(room=room_id, **room.snapshot(peer)))
        while True:
            data = await receive(socket)
            if data.get("type") == "leave":
                await socket.close()
                break
            async with room.lock:
                if not room.ended:
                    await room.action(peer, data)
    except WebSocketDisconnect:
        pass
    except (ValueError, KeyError, TimeoutError):
        await socket.close(code=1008)
    finally:
        if peer:
            async with room.lock:
                room.drop(peer)
                if not room.peers:
                    room.expiry = asyncio.get_running_loop().call_later(ROOM_TTL, rooms.pop, room_id, None)
                else:
                    await room.publish()


@router.websocket("/ws/meet/{room_id}/asr")
async def meeting_asr(socket: WebSocket, room_id: str):
    """Bind the result channel to a live participant. Never publish it to the room."""
    await socket.accept()
    try:
        hello = await asyncio.wait_for(receive(socket), timeout=10)
        room = rooms.get(room_id)
        pid, mode = hello.get("id"), hello.get("mode")
        separate = hello.get("separate", False)
        if not isinstance(separate, bool) or (separate and mode == "dictation"):
            raise ValueError()
        if not room or not isinstance(pid, str) or mode not in ("captions", "dictation", "transcription"):
            raise ValueError()
        peer = room.peers.get(pid)
        if not peer or hello.get("key") != peer.key:
            raise ValueError()

        revoked = asyncio.Event() if mode == "transcription" else None

        def check():
            if room.ended or room.peers.get(pid) is not peer or peer.status != "in" or peer.key == room.owner:
                raise ValueError()
            if revoked is not None and (room.host != pid or revoked.is_set()):
                raise ValueError()
            if mode == "dictation" and (peer.mic or not room.lab or hello.get("epoch") != room.lab.epoch):
                raise ValueError()

        check()
        previous = peer.streams.get(mode)
        if previous and previous.client_state != WebSocketState.DISCONNECTED:
            raise ValueError()
        peer.streams[mode] = socket
        try:
            capture = room.transcribe(revoked, check) if revoked is not None else None
            status = await meet_asr.stream(socket, check, mode, capture, separate=separate)
        finally:
            # The worker close handshake may finish after a new hold has started.
            if peer.streams.get(mode) is socket:
                del peer.streams[mode]
    except WebSocketDisconnect:
        return
    except (ValueError, KeyError, TimeoutError):
        status = 1008
    if status is not None:
        try:
            await socket.close(code=status)
        except WebSocketDisconnect:
            pass

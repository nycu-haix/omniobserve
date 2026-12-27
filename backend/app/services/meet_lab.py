"""Opt-in, room-local decision prototypes. Draft text never enters matching."""
import re
import secrets
import time
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, ConfigDict, ValidationError


class LabError(Exception):
    pass


def check(ok, message="請確認輸入的內容，再試一次。"):
    if not ok:
        raise LabError(message)


def text(value, limit):
    check(isinstance(value, str) and 0 < len(value.strip()) <= limit)
    return value.strip()


def now_ms():
    return time.time_ns() // 1_000_000


class Config(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    options: list[str]
    cue: Literal["off", "auto", "ask"]
    delivery: Literal["now", "idle", "topic", "manual"]
    decision: Literal["choose", "rank", "budget"]
    poke: bool
    seconds: Literal[5, 10]
    poll: bool
    anonymous: bool


@dataclass
class Preview:
    """Expose only a per-card token, stable until the exact target signals change."""
    targets: tuple = ()
    token: str | None = None

    def bind(self, targets):
        targets = tuple(targets)
        if self.targets != targets:
            self.targets = targets
            self.token = secrets.token_hex(16) if targets else None
        return self.token


@dataclass(eq=False)
class Signal:
    peer: str
    id: str
    option: int
    direction: str
    basis: str
    # Key by the actual partner signal, never just a reusable client ID.
    # An approved pair keeps the granting peer's original token for scoped undo.
    decisions: dict = field(default_factory=dict)
    reasons: dict = field(default_factory=dict)
    pending: Preview = field(default_factory=Preview)
    audience: Preview = field(default_factory=Preview)

    def kind(self, matches):
        known = {s.basis for s in matches} - {"other"}
        if not known or self.basis == "other":
            return "unknown"
        if self.basis not in known:
            return "different"
        return "same" if len(known) == 1 else "mixed"


@dataclass
class Poke:
    id: str
    text: str
    queue: list
    direct: bool
    waiting: dict = field(default_factory=dict)
    expires: int = 0
    answers: dict = field(default_factory=lambda: dict(hear=0, agree=0, offer=0))

    def deliver(self, targets, seconds):
        self.waiting = {peer: secrets.token_hex(16) for peer in targets}
        self.expires = now_ms() + seconds * 1000

    def advance(self, seconds):
        if not self.waiting and self.queue:
            self.deliver([self.queue.pop(0)], seconds)

    def reply(self, peer, answer, seconds):
        del self.waiting[peer]
        if answer != "pass":
            self.answers[answer] += 1
            self.queue.clear()
        self.advance(seconds)


class Lab:
    def __init__(self, config):
        try:
            self.config = Config.model_validate(config)
        except ValidationError:
            raise LabError("無法套用原型設定，請重新確認。") from None
        options = self.config.options
        n = len(options)
        check(2 <= n <= 8 and len(set(options)) == n and all(0 < len(s) <= 24 for s in options),
              "請填寫 2 到 8 個不同選項，每項最多 24 字。")
        self.epoch = secrets.token_hex(12)
        self.focus = 0
        self.order = list(range(n))
        self.budget = [100 // n + (i < 100 % n) for i in self.order]
        self.final = False
        self.votes = {}
        self.signals: dict[tuple[str, str], Signal] = {}
        self.pokes: dict[str, list[Poke]] = {}

    def poll(self, peer):
        if not self.config.poll:
            return None
        values = [vote for vote, _ in self.votes.values()]
        low, high = min(values, default=0), max(values, default=0)
        result = dict(count=len(values), low=low, high=high,
                      notes=[note for vote, note in self.votes.values() if note and vote in (low, high)])
        if peer in self.votes:
            result["mine"], result["mineNote"] = self.votes[peer]
        return result

    def candidates(self, source):
        return [s for s in self.signals.values() if s.peer != source.peer and
                s.option == source.option and s.direction == source.direction]

    def pending(self, source):
        if self.config.cue != "ask":
            return []
        for s in self.candidates(source):
            if s not in source.decisions and s.decisions.get(source) is not False:
                return [s]
        return []

    def matches(self, source):
        if self.config.cue == "auto":
            return self.candidates(source)
        return [s for s, allow in source.decisions.items() if allow and s.decisions.get(source)]

    def signal_view(self, source):
        matches = self.matches(source)
        result = dict(id=source.id, option=source.option, direction=source.direction, basis=source.basis,
                      pending=source.pending.bind(self.pending(source)), matched=bool(matches),
                      audience=source.audience.bind(matches),
                      reasons=list(source.reasons.values()))
        if self.config.cue == "ask":
            result["grants"] = [token for other, token in source.decisions.items()
                                if token and source not in other.decisions]
        if matches:
            result["kind"] = source.kind(matches)
        return result

    def snapshot(self, peer=None):
        # Setup sees only the public board, even if the owner also happens to be host.
        return dict(config=self.config.model_dump(), epoch=self.epoch, focus=self.focus,
                    order=self.order, budget=self.budget, final=self.final, poll=self.poll(peer),
                    signals=[self.signal_view(s) for s in self.signals.values() if s.peer == peer],
                    inbox=[dict(id=p.waiting[peer], text=p.text, expires=p.expires, direct=p.direct)
                           for p in self.active() if peer in p.waiting],
                    sent=[dict(id=p.id, text=p.text, active=bool(p.waiting), direct=p.direct,
                               expires=p.expires if p.waiting else None, **p.answers)
                          for p in self.pokes.get(peer, [])])

    def board(self, data):
        focus, final = data.get("focus", self.focus), data.get("final", self.final)
        order, budget = data.get("order", self.order), data.get("budget", self.budget)
        n = len(self.order)
        check(type(final) is bool and type(focus) is int and 0 <= focus < n)
        check(isinstance(order, list) and len(order) == n and all(type(i) is int for i in order)
              and sorted(order) == list(range(n)))
        check(isinstance(budget, list) and len(budget) == n and
              all(type(v) is int and v >= 0 for v in budget) and sum(budget) == 100)
        check(not self.final or (not final and (focus, order, budget) == (self.focus, self.order, self.budget)),
              "請先重新開放討論，再調整決策。")
        if focus != self.focus:
            self.votes.clear()
        self.focus, self.order, self.budget, self.final = focus, order, budget, final

    def vote(self, peer, data):
        check(self.config.poll and not self.final and data.get("focus", self.focus) == self.focus,
              "本輪投票已結束。")
        value, note = data.get("value"), data.get("note", "")
        check(type(value) is int and 1 <= value <= 7 and isinstance(note, str) and len(note) <= 100)
        self.votes[peer] = value, note.strip()

    def withdraw(self, source):
        self.signals.pop((source.peer, source.id))
        for s in self.signals.values():
            s.decisions.pop(source, None)
            s.reasons.pop(source, None)

    def signal_action(self, peer, action, key, data):
        source = self.signals.get((peer, key))
        if action == "withdraw":
            if source:
                self.withdraw(source)
            return
        check(self.config.cue != "off")
        if action == "signal":
            check(not source and sum(s.peer == peer for s in self.signals.values()) < 30,
                  "這張卡已送出或已達 30 張比對上限，請先撤回。")
            check(data.get("basis") in ("cost", "time", "access", "risk", "other"))
            self.signals[peer, key] = Signal(peer, key, data["option"], data["direction"], data["basis"])
        elif source and action == "release":
            check(type(data.get("allow")) is bool)
            pair = self.pending(source)
            check(pair and source.pending.bind(pair) == data.get("token"), "這次比對已變更，請重新確認。")
            source.decisions[pair[0]] = data["token"] if data["allow"] else False
        elif source and action == "revoke":
            token = data.get("token")
            other = next((s for s, grant in source.decisions.items() if grant and grant == token), None)
            check(other is not None, "這次允許已失效。")
            source.decisions[other] = False
            source.reasons.pop(other, None)
            other.reasons.pop(source, None)
        elif source and action == "reason":
            reason = text(data.get("text"), 160)
            matches = self.matches(source)
            check(matches and source.audience.bind(matches) == data.get("audience"),
                  "分享對象已變更，請重新確認。")
            for other in matches:
                other.reasons[source] = reason
        else:
            raise LabError("這張卡已撤回，請重新確認。")

    def active(self):
        # At most one active request per sender.
        return (requests[-1] for requests in self.pokes.values() if requests[-1].waiting)

    def deadline(self):
        return min((p.expires for p in self.active()), default=None)

    def expire(self):
        now = now_ms()
        for p in self.active():
            if p.expires <= now:
                p.waiting.clear()
                p.advance(self.config.seconds)

    def poke(self, peer, key, data, members):
        route, speaker = data.get("route"), data.get("speaker")
        check(self.config.poke and route in ("pick", "speaker", "quiet", "relay"))
        targets = [m for m in members if m != peer]
        if route in ("pick", "speaker"):
            target = data.get("target") if route == "pick" else speaker
            targets = [m for m in targets if m == target]
        elif route == "quiet":
            check(not speaker or speaker in members, "發言者已離開，請重新選擇。")
            targets = [m for m in targets if m != speaker]
        else:
            # An unapproved private signal must never influence recipient selection.
            preferred = {other.peer for s in self.signals.values()
                         if s.peer == peer and s.option == data["option"] and s.direction == data["direction"]
                         for other in self.matches(s)}
            targets.sort(key=lambda m: m not in preferred)
        check(targets, "目前沒有符合條件的收件人。")
        previous = self.pokes.get(peer, [])
        check(not previous or not previous[-1].waiting, "請等上一則詢問結束。")
        check(all(p.id != key for p in previous))
        request = Poke(key, text(data.get("text"), 80), targets[1:] if route == "relay" else [],
                       direct=len(targets) == 1)
        request.deliver(targets[:1] if route == "relay" else targets, self.config.seconds)
        self.pokes[peer] = [*previous[-19:], request]

    def action(self, peer, data, members, host):
        action, key = data.get("action"), data.get("id")
        if action == "board":
            check(host, "只有主辦人可以更新決策。")
            self.board(data)
        elif action == "vote":
            self.vote(peer, data)
        elif action == "reply":
            answer = data.get("answer")
            check(self.config.poke and isinstance(key, str) and answer in ("pass", "hear", "agree", "offer"))
            for p in self.active():
                if p.waiting.get(peer) == key and p.expires > now_ms():
                    p.reply(peer, answer, self.config.seconds)
                    return
            raise LabError("回覆時間已結束。")
        else:
            check(isinstance(key, str) and re.fullmatch(r"[a-fA-F0-9-]{36}", key))
            if action in ("signal", "poke"):
                check(type(data.get("option")) is int and data["option"] in self.order)
                check(data.get("direction") in ("up", "down") or (action == "poke" and data.get("direction") == ""))
            if action == "poke":
                self.poke(peer, key, data, members)
            else:
                self.signal_action(peer, action, key, data)

    def drop(self, peer):
        self.votes.pop(peer, None)
        for s in list(self.signals.values()):
            if s.peer == peer:
                self.withdraw(s)
        self.pokes.pop(peer, None)
        for p in self.active():
            if peer in p.queue:
                p.queue.remove(peer)
            if p.waiting.pop(peer, None):
                p.advance(self.config.seconds)

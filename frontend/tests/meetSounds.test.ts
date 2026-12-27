import assert from "node:assert/strict";
import test from "node:test";
import { renderCue, roomCue, type Cue } from "../src/meeting/cues.ts";
import type { Person, State } from "../src/meeting/session.ts";

const self: Person = { id: "a", name: "A", endpoint: "", hand: 0, mic: false, camera: false, sharing: false };
const other = { ...self, id: "b", name: "B" };
const call: State = {
	status: "in",
	id: self.id,
	host: self.id,
	count: 1,
	canJoin: true,
	people: [self],
	permissions: { chat: true, share: true, reactions: true, open: false, mic: true, camera: true }
};
const lobby: State = { ...call, status: "lobby", people: [] };
const waiting: State = { ...lobby, status: "waiting" };

test("admission plays once without announcing existing hands and participants", () => {
	const full = { ...call, people: [self, { ...other, hand: 42 }] };
	assert.equal(roomCue(lobby, waiting), undefined);
	assert.equal(roomCue(waiting, full), "join");
	assert.equal(roomCue(full, { ...full, people: full.people.toReversed() }), undefined);
	assert.equal(roomCue(call, full), "join");
	assert.equal(roomCue(full, call), "leave");
});
test("only the host hears new requests, with no replay when a request is withdrawn", () => {
	const request = { ...call, waiting: [other] };
	assert.equal(roomCue(call, request), "knock");
	assert.equal(roomCue(request, request), undefined);
	assert.equal(roomCue(request, call), undefined);
	assert.equal(roomCue(call, { ...request, host: other.id }), undefined);
	assert.equal(roomCue(waiting, { ...lobby, status: "left" }), undefined);
});
test("raising another participant's hand is distinct from self, release and device updates", () => {
	const pair = { ...call, people: [self, other] };
	const hand = { ...call, people: [self, { ...other, hand: 3 }] };
	assert.equal(roomCue(pair, hand), "hand");
	assert.equal(roomCue(hand, pair), undefined);
	assert.equal(
		roomCue(hand, {
			...hand,
			people: [
				{ ...self, hand: 4 },
				{ ...other, hand: 3, mic: true }
			]
		}),
		undefined
	);
});
test("unexpected disconnect and terminal transitions require an active call or request", () => {
	const offline: State = { ...lobby, status: "offline" };
	assert.equal(roomCue(waiting, offline), "offline");
	assert.equal(roomCue(call, offline), "offline");
	assert.equal(roomCue(offline, offline), undefined);
	assert.equal(roomCue(lobby, offline), undefined);
	assert.equal(roomCue(offline, call), "join");
	assert.equal(roomCue(waiting, { ...lobby, status: "denied" }), "denied");
	assert.equal(roomCue(call, { ...lobby, status: "removed" }), "denied");
	assert.equal(roomCue(call, { ...lobby, status: "ended" }), "leave");
	assert.equal(roomCue(lobby, { ...lobby, status: "ended" }), undefined);
});
test("each effect is short, finite and fades in and out without clipping", () => {
	const cues: Cue[] = ["join", "leave", "knock", "hand", "chat", "reaction", "mute", "denied", "offline", "test"];
	for (const rate of [44100, 48000]) {
		for (const cue of cues) {
			const samples = renderCue(cue, rate);
			assert(samples.length > 0 && samples.length < rate);
			assert(Math.abs(samples[0]) < 0.00001 && Math.abs(samples.at(-1)!) < 0.00001);
			assert(samples.every(v => Number.isFinite(v) && Math.abs(v) < 0.3));
			assert(samples.some(v => Math.abs(v) > 0.05));
		}
	}
});

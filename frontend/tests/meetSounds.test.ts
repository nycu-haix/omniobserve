import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createReactionGroup, cueFiles, roomCue } from "../src/meeting/cues.ts";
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
	assert.equal(roomCue(full, call), undefined);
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
	assert.equal(roomCue(waiting, offline), "error");
	assert.equal(roomCue(call, offline), "error");
	assert.equal(roomCue(offline, offline), undefined);
	assert.equal(roomCue(lobby, offline), undefined);
	assert.equal(roomCue(offline, call), "join");
	assert.equal(roomCue(waiting, { ...lobby, status: "denied" }), "error");
	assert.equal(roomCue(call, { ...lobby, status: "removed" }), "error");
	assert.equal(roomCue(call, { ...lobby, status: "ended" }), "leave");
	assert.equal(roomCue(lobby, { ...lobby, status: "ended" }), undefined);
});

test("joins stop sounding at six participants, but entering the call still has a cue", () => {
	const people = Array.from({ length: 6 }, (_, i) => ({ ...self, id: String(i) }));
	const full = { ...call, id: "0", people };
	assert.equal(roomCue({ ...full, people: people.slice(0, 5) }, full), undefined);
	assert.equal(roomCue(lobby, full), "join");
});
test("later hands use a different sound until the queue empties", () => {
	const pair = { ...call, people: [{ ...self, hand: 4 }, other] };
	const both = { ...pair, people: [pair.people[0], { ...other, hand: 5 }] };
	assert.equal(roomCue(pair, both), "nextHand");
	assert.equal(roomCue(both, pair), undefined);
});
test("only distinct participants sending the same reaction in a five second window trigger a burst", () => {
	const group = createReactionGroup();
	assert.equal(group("👍", "a", 3, 0), false);
	assert.equal(group("👍", "a", 3, 100), false);
	assert.equal(group("👏", "b", 3, 120), false);
	assert.equal(group("👍", "b", 3, 5100), false);
	assert.equal(group("👍", "a", 3, 5200), true);
	assert.equal(group("👏", "a", 11, 5500), false);
	assert.equal(group("👏", "b", 11, 5600), false);
	assert.equal(group("👏", "c", 11, 5700), true);
});
test("bundled cues match the reference files byte for byte", () => {
	const digests = {
		error: "9500930c224382367f62691e6fb0fd8bfb725caefe79df14b29f611c1387a2fe",
		in_call_notify: "4d6f91c83ddc3a1cf22d3059304aecb4af0e4af953fcc01ddb4b9a28dc343738",
		join_call: "44aef6df973e2ccb9d8bfe7716f36634d02a5745143b7557746ce0a8bd185d03",
		knock: "feb06c6a2e3f9633765fa114e903bdf0c252facc69b90e659d3e274afa398a5a",
		leave_call: "24a60dcc354621d8f8d2637842c1ca45ca748a0948aab9213305595e6514c02b",
		reaction_confetti: "902e81c6eeba647b8beab052aa1f79fe85e82024efa9ff6b19e187cc137abbab",
		group_chat_received: "3835f90953f09eb71f4703dc2a824479b18a3fc630011231a70cd02f89ab87f0",
		handraise_initial: "a29602584440ee16e4726a1523b590b338facf41e230f09564948ea082840d8b",
		handraise_subsequent: "1a5c16800655394efeb71c2909b118be4ed6ad06c1b88bd3a918c965841aa26e",
		reaction_burst: "1f89c4713ac2bd011f6b4a28eaaad6993c3369661e3bd54a7ef10e532accedce",
		volume_click: "a656f2263206d287593765c881ae6e662b819c6452fe227974d5760b36fdd69f"
	};
	for (const file of Object.values(cueFiles)) {
		const data = readFileSync(new URL("../public/meet-sounds/" + file, import.meta.url));
		const name = file.replace(/_[a-f0-9]{32}\.(ogg|mp3)$/, "");
		assert.equal(createHash("sha256").update(data).digest("hex"), digests[name as keyof typeof digests], file);
	}
});

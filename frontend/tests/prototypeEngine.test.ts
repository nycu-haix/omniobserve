import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState, currentStage, fastForward, nextBeat, noticesFor, promptsFor, reduce, visibleProposals, type DemoState } from "../src/prototype/engine.ts";
import { PEOPLE, PERSON_ORDER, PROPOSAL_IDS, type Condition, type PersonId } from "../src/prototype/scenario.ts";

const nameOf = (personId: PersonId) => PEOPLE[personId].name;

function playToEnd(state: DemoState): DemoState {
	let current = state;
	for (let guard = 0; guard < 200; guard += 1) {
		const beat = nextBeat(current);
		if (!beat) {
			return current;
		}
		current = reduce(current, beat.action);
	}
	throw new Error("scenario did not terminate");
}

function atPoke(condition: Condition) {
	return fastForward(createInitialState(condition), "poke");
}

test("private proposals stay invisible to everyone but their owner", () => {
	const state = fastForward(createInitialState("A"), "similar-cue");
	assert.equal(currentStage(state), "similar-cue");

	const titlesFor = (viewer: PersonId) => visibleProposals(state, viewer, nameOf).map(proposal => proposal.id);
	assert.deepEqual(titlesFor("bohan"), [PROPOSAL_IDS.basketball]);
	assert.deepEqual(titlesFor("yijun"), [PROPOSAL_IDS.basketball]);
	assert.deepEqual(titlesFor("ziqing"), [PROPOSAL_IDS.basketball, PROPOSAL_IDS.beach]);
	assert.deepEqual(titlesFor("yuxiang"), [PROPOSAL_IDS.basketball, PROPOSAL_IDS.museum]);
});

test("one proposal can carry different supporting reasons from different people", () => {
	const state = fastForward(createInitialState("A"), "private-input");
	const basketball = visibleProposals(state, "yijun", nameOf).find(proposal => proposal.id === PROPOSAL_IDS.basketball);
	assert.ok(basketball);
	assert.deepEqual(
		basketball.reasons.map(reason => [reason.authorId, reason.stance]),
		[
			["bohan", "support"],
			["yijun", "support"]
		]
	);
});

test("similar cue goes to both people who disagree, and only the sender can start a poke", () => {
	const state = fastForward(createInitialState("A"), "similar-cue");
	assert.deepEqual(state.cues.map(cue => [cue.to, cue.canPoke]).sort(), [
		["yuxiang", true],
		["ziqing", false]
	]);

	const afterZiqing = reduce(state, { type: "cueResponse", personId: "ziqing", choice: "poke" });
	assert.equal(afterZiqing.cues.find(cue => cue.to === "ziqing")?.status, "dismissed");
	assert.equal(afterZiqing.poke, null);
});

test("condition A tells the speaker nothing about who, how many or what", () => {
	const state = atPoke("A");
	assert.equal(state.poke?.kind, "A");
	assert.deepEqual(noticesFor(state, "bohan"), []);
	assert.deepEqual(
		visibleProposals(state, "bohan", nameOf).map(proposal => proposal.id),
		[PROPOSAL_IDS.basketball]
	);

	const invited = reduce(state, { type: "speakerInvite", choice: "invite" });
	assert.equal(invited.speakerId, "bohan");
	const shared = reduce(invited, { type: "shareProposal", personId: "yuxiang", choice: "share" });
	assert.ok(visibleProposals(shared, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum));
	assert.ok(!visibleProposals(shared, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.beach));
});

test("condition A: speaker can postpone and the sender is told privately", () => {
	const state = reduce(atPoke("A"), { type: "speakerInvite", choice: "later" });
	assert.equal(state.poke?.kind === "A" && state.poke.stage, "declined");
	assert.equal(noticesFor(state, "yuxiang").length, 2);
	assert.equal(noticesFor(state, "yijun").length, 0);
	assert.equal(nextBeat(state)?.id, "checkin-open");
});

test("condition B polls only the people who are neither sender nor speaker", () => {
	const state = atPoke("B");
	assert.ok(state.poke?.kind === "B");
	assert.deepEqual(state.poke.recipients, ["yijun", "ziqing"]);

	const ignored = reduce(state, { type: "pollVote", personId: "bohan", vote: "curious" });
	assert.equal(ignored, state);

	// The person at the keyboard is not scripted: the window can close without their vote.
	assert.equal(nextBeat(state, "yijun")?.id, "b-vote-ziqing");
	const oneVote = reduce(state, { type: "pollVote", personId: "ziqing", vote: "other-idea" });
	assert.equal(nextBeat(oneVote, "yijun")?.id, "b-close");

	const closed = reduce(oneVote, { type: "closePoll" });
	assert.equal(closed.poke?.kind === "B" && closed.poke.outcome, "no-interest");
});

test("condition B tells the sender a quality, never a number, and tells nobody else anything", () => {
	let state = atPoke("B");
	const noticesBefore = PERSON_ORDER.map(personId => noticesFor(state, personId).length);
	state = reduce(state, { type: "pollVote", personId: "yijun", vote: "curious" });
	state = reduce(state, { type: "pollVote", personId: "ziqing", vote: "other-idea" });
	state = reduce(state, { type: "closePoll" });
	assert.equal(state.poke?.kind === "B" && state.poke.outcome, "interest");

	// The poll alone publishes nothing and notifies nobody: the speaker cannot tell it happened.
	assert.deepEqual(
		PERSON_ORDER.map(personId => noticesFor(state, personId).length),
		noticesBefore
	);
	for (const personId of ["bohan", "yijun", "ziqing"] as const) {
		assert.ok(!visibleProposals(state, personId, nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum), personId);
	}

	// Only the sender may act on the outcome.
	assert.equal(reduce(state, { type: "shareProposal", personId: "ziqing", choice: "share" }), state);
	assert.equal(nextBeat(state)?.id, "b-share");
	const shared = reduce(state, { type: "shareProposal", personId: "yuxiang", choice: "share" });
	assert.equal(visibleProposals(shared, "bohan", nameOf).find(proposal => proposal.id === PROPOSAL_IDS.museum)?.attribution, "宇翔 提出");
	assert.equal(nextBeat(shared)?.id, "checkin-open");

	const kept = reduce(state, { type: "shareProposal", personId: "yuxiang", choice: "wait" });
	assert.ok(!visibleProposals(kept, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum));
	assert.equal(nextBeat(kept)?.id, "checkin-open");
});

test("condition B outcome wording carries no counts in any case", () => {
	const cases: [("curious" | "other-idea" | "keep-current")[], RegExp | null][] = [
		[[], /沒有收到回應/],
		[["keep-current", "other-idea"], /沒有人表示想聽/],
		[["curious", "curious"], null]
	];
	for (const [votes, expected] of cases) {
		let state = atPoke("B");
		const before = noticesFor(state, "yuxiang").length;
		votes.forEach((vote, index) => {
			state = reduce(state, { type: "pollVote", personId: (["yijun", "ziqing"] as const)[index], vote });
		});
		state = reduce(state, { type: "closePoll" });
		const added = noticesFor(state, "yuxiang").slice(before);
		assert.equal(added.length, expected ? 1 : 0);
		for (const notice of added) {
			assert.match(notice.text, expected as RegExp);
			assert.doesNotMatch(notice.text, /\d|比例|票/);
		}
		assert.ok(!visibleProposals(state, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum));
		assert.equal(noticesFor(state, "bohan").length, 0);
	}
});

test("condition B poll window length follows the setting", () => {
	const state = fastForward(createInitialState("B", { pollWindowSec: 10 }), "poke");
	const voted = reduce(reduce(state, { type: "pollVote", personId: "yijun", vote: "curious" }), { type: "pollVote", personId: "ziqing", vote: "curious" });
	const close = nextBeat(voted);
	assert.equal(close?.id, "b-close");
	assert.equal(close?.timed, true);
	assert.equal(close?.delayMs, 10000 - 2 * 1300);
});

test("condition C asks one person at a time and moves on after keep-in-note", () => {
	const state = atPoke("C");
	assert.equal(nextBeat(state)?.actor, "ziqing");

	const outOfTurn = reduce(state, { type: "askResponse", personId: "yijun", supports: true, action: "bring" });
	assert.equal(outOfTurn, state);

	const kept = reduce(state, { type: "askResponse", personId: "ziqing", supports: false, action: "keep" });
	assert.equal(nextBeat(kept)?.actor, "yijun");
	assert.ok(!visibleProposals(kept, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum));
});

test("condition C separates supporting the idea from being willing to voice it", () => {
	const kept = reduce(atPoke("C"), { type: "askResponse", personId: "ziqing", supports: false, action: "keep" });

	const onBehalf = reduce(kept, { type: "askResponse", personId: "yijun", supports: false, action: "bring" });
	const museumOnBehalf = visibleProposals(onBehalf, "bohan", nameOf).find(proposal => proposal.id === PROPOSAL_IDS.museum);
	assert.equal(museumOnBehalf?.voicedBy, "yijun");
	assert.equal(museumOnBehalf?.voicedWithSupport, false);
	assert.match(museumOnBehalf?.attribution ?? "", /代為提出/);
	assert.doesNotMatch(museumOnBehalf?.attribution ?? "", /宇翔/);

	const withSupport = reduce(kept, { type: "askResponse", personId: "yijun", supports: true, action: "bring" });
	const museumWithSupport = visibleProposals(withSupport, "bohan", nameOf).find(proposal => proposal.id === PROPOSAL_IDS.museum);
	assert.match(museumWithSupport?.attribution ?? "", /本人也支持/);

	// Supporting without voicing is recorded but changes nothing publicly.
	const supportOnly = reduce(atPoke("C"), { type: "askResponse", personId: "ziqing", supports: true, action: "keep" });
	assert.ok(supportOnly.poke?.kind === "C");
	assert.deepEqual(supportOnly.poke.responses.ziqing, { supports: true, action: "keep" });
});

test("condition C tells the sender when nobody takes the idea up", () => {
	let state = atPoke("C");
	state = reduce(state, { type: "askResponse", personId: "ziqing", supports: false, action: "keep" });
	state = reduce(state, { type: "askResponse", personId: "yijun", supports: true, action: "keep" });
	assert.equal(state.poke?.kind === "C" && state.poke.stage, "exhausted");
	assert.match(noticesFor(state, "yuxiang").at(-1)?.text ?? "", /沒有人選擇現在提出/);
});

test("check-in collects one answer per person and reports no counts or names", () => {
	const state = fastForward(createInitialState("C"), "check-in");
	assert.equal(state.checkIn?.stage, "open");
	assert.match(state.checkIn?.summary ?? "", /打籃球/);

	const once = reduce(state, { type: "checkInResponse", personId: "bohan", choice: "agree" });
	const twice = reduce(once, { type: "checkInResponse", personId: "bohan", choice: "other" });
	assert.equal(twice, once);

	const done = playToEnd(state);
	const result = noticesFor(done, "bohan").at(-1)?.text ?? "";
	assert.match(result, /還有人有其他想法/);
	assert.doesNotMatch(result, /\d/);
	for (const personId of PERSON_ORDER) {
		assert.ok(!result.includes(PEOPLE[personId].name));
	}
});

test("every condition plays through to the end on scripted defaults", () => {
	for (const condition of ["A", "B", "C"] as const) {
		const done = playToEnd(createInitialState(condition));
		assert.equal(done.checkIn?.stage, "closed", condition);
		assert.ok(
			visibleProposals(done, "bohan", nameOf).some(proposal => proposal.id === PROPOSAL_IDS.museum),
			condition
		);
	}
});

test("switching condition after the poke started replays to the start of the new poke", () => {
	const afterA = reduce(atPoke("A"), { type: "speakerInvite", choice: "invite" });
	const switched = reduce(afterA, { type: "setCondition", condition: "C" });
	assert.equal(switched.poke?.kind, "C");
	assert.equal(switched.poke?.kind === "C" && switched.poke.index, 0);

	const early = reduce(createInitialState("A"), { type: "setCondition", condition: "B" });
	assert.equal(early.condition, "B");
	assert.equal(early.transcript.length, 0);
});

test("keep-it-in-the-note files the idea in the asked person's own notes only", () => {
	const kept = reduce(atPoke("C"), { type: "askResponse", personId: "ziqing", supports: true, action: "keep" });
	const note = kept.notes.find(candidate => candidate.personId === "ziqing" && candidate.origin === "kept");
	assert.match(note?.text ?? "", /去美術館看新展/);
	assert.match(note?.filedAs ?? "", /支持這個點子/);
	assert.doesNotMatch(`${note?.text}${note?.filedAs}`, /宇翔/);
	assert.equal(kept.notes.filter(candidate => candidate.origin === "kept").length, 1);
});

test("prompt history keeps every prompt a person received, with what they did", () => {
	const states = (viewer: PersonId, state: DemoState) => promptsFor(state, viewer).map(entry => `${entry.kind}:${entry.state}`);

	const cue = fastForward(createInitialState("C"), "similar-cue");
	assert.deepEqual(states("yuxiang", cue), ["similar-cue:pending"]);
	assert.deepEqual(states("ziqing", cue), ["similar-cue:pending"]);
	assert.deepEqual(states("bohan", cue), []);

	const asking = atPoke("C");
	assert.deepEqual(states("yuxiang", asking), ["similar-cue:done", "ask-progress:live"]);
	assert.deepEqual(states("ziqing", asking), ["similar-cue:pending", "ask:pending"]);
	assert.deepEqual(states("yijun", asking), []);
	const kept = reduce(asking, { type: "askResponse", personId: "ziqing", supports: false, action: "keep" });
	assert.equal(promptsFor(kept, "ziqing").find(entry => entry.kind === "ask")?.resolution, "不一定支持 · 先留在筆記");
	assert.deepEqual(states("yijun", kept), ["ask:pending"]);

	let poll = atPoke("B");
	assert.deepEqual(states("yijun", poll), ["quick-poll:pending"]);
	poll = reduce(poll, { type: "pollVote", personId: "yijun", vote: "curious" });
	assert.deepEqual(states("yijun", poll), ["quick-poll:live"]);
	poll = reduce(poll, { type: "closePoll" });
	assert.deepEqual(states("yijun", poll), ["quick-poll:done"]);
	assert.deepEqual(states("ziqing", poll).at(-1), "quick-poll:expired");
	assert.deepEqual(states("yuxiang", poll), ["similar-cue:done", "poll-outcome:pending"]);
	assert.deepEqual(states("bohan", poll), []);

	const invited = reduce(atPoke("A"), { type: "speakerInvite", choice: "invite" });
	assert.deepEqual(states("bohan", invited), ["speaker-poke:done"]);
	assert.deepEqual(states("yuxiang", invited), ["similar-cue:done", "share-prompt:pending"]);
	const shared = reduce(invited, { type: "shareProposal", personId: "yuxiang", choice: "share" });
	assert.equal(promptsFor(shared, "yuxiang").at(-1)?.resolution, "你說出來了");

	const checkIn = fastForward(createInitialState("A"), "check-in");
	assert.equal(promptsFor(checkIn, "yijun").at(-1)?.kind, "check-in");
	assert.equal(promptsFor(checkIn, "yijun").at(-1)?.state, "pending");
});

import assert from "node:assert/strict";
import test from "node:test";
import { defaults, optionsFrom } from "../src/meeting/lab/config.ts";
import { canShow, feedback, makeSignal, noteHint, recap, statement } from "../src/meeting/lab/logic.ts";
import type { Idea, Lab, Signal } from "../src/meeting/lab/types";

const idea: Idea = { id: "a", option: 1, basis: "risk", direction: "up", spoken: true, worth: true, pin: false, text: "private" };
const signal: Signal = { ...makeSignal(idea)!, matched: true, pending: null, audience: "v1", reasons: [] };
const lab: Lab = { config: defaults, epoch: "demo", order: [2, 0, 1, 3], focus: 0, final: false, budget: [15, 20, 40, 25], poll: null, signals: [signal], sent: [], inbox: [] };

test("Match payload contains only tags and the local card handle", () => {
	assert.deepEqual(makeSignal(idea), { id: "a", option: 1, basis: "risk", direction: "up" });
	assert.deepEqual(optionsFrom("  A \nB\n"), ["A", "B"]);
	for (const s of ["A\n A", "A", "A\n" + "b".repeat(25), "0\n1\n2\n3\n4\n5\n6\n7\n8"]) assert.equal(optionsFrom(s), null);
});

test("Cue delivery respects opt-out, topic, idle and manual triggers", () => {
	const ready = (delivery: Lab["config"]["delivery"], idle = false, focus = 0) => canShow({ ...lab, focus, config: { ...defaults, delivery } }, signal, idle);
	assert(ready("now"));
	assert(!ready("topic", true));
	assert(ready("topic", false, 1));
	assert(!ready("idle", false));
	assert(ready("idle", true));
	assert(!ready("manual", true));
	assert(!canShow({ ...lab, config: { ...defaults, cue: "off" } }, signal, true));
	assert(!canShow(lab, { ...signal, matched: false }, true));
});

test("Interest and offers are not agreement, and no response is not disagreement", () => {
	const q = { id: "q", text: "", active: false, agree: 0, hear: 0, offer: 0 };
	assert.equal(feedback({ ...q, direct: true, offer: 1 }), "對方願意代提");
	assert.equal(feedback(q), "尚未收到回覆");
	assert.equal(feedback({ ...q, hear: 1, offer: 1 }), "1 人想聽 · 1 人願意代提");
});

test("Two-minute recap distinguishes the topic from the decision and bounds the public excerpts", () => {
	const messages = [0, 1000, 90000, 100000, 120000, 130000].map(at => ({ at, text: String(at), name: "name", time: "time" }));
	assert.deepEqual(recap(lab, messages, 120000), { focus: 0, name: "戶外健行", board: "暫定 · 首選是「海邊野餐」", quotes: ["90000", "100000", "120000"] });
	assert.equal(recap({ ...lab, config: { ...defaults, decision: "rank" } }, [], 0).board, "暫定 · 「戶外健行」排在第 2 順位");
	assert.equal(recap({ ...lab, final: true, config: { ...defaults, decision: "budget" } }, [], 0).board, "定案 · 「戶外健行」分得 15 點");
	assert.deepEqual(recap(lab, messages, 250000).quotes, []);
});

test("Unclassified notes do not imply a preference or enter matching", () => {
	const neutral: Idea = { ...idea, direction: "" };
	assert.equal(statement(neutral, defaults.options), "討論「美術館」");
	assert.equal(makeSignal(neutral), null);
});

test("A note shows pending consent before a released match and never infers a hidden match", () => {
	const waiting = { ...signal, grants: ["a"] };
	assert.equal(noteHint(undefined, undefined), "");
	assert.equal(noteHint(signal, undefined), "");
	assert.equal(noteHint(waiting, undefined), "等待對方允許");
	assert.equal(noteHint({ ...waiting, pending: "b" }, signal), "要互看比對結果嗎？");
	assert.equal(noteHint(waiting, { ...signal, kind: "different" }), "方向相同，考量不同");
});

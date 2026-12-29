import assert from "node:assert/strict";
import test from "node:test";
import { addPhrases, livePhrases, transcriptText, type Phrase } from "../src/meeting/transcript.ts";
import { findPhrases } from "../src/meeting/transcriptSearch.ts";

const a = { id: "a", name: "主持人" };
const b = { id: "b", name: "參與者" };

function open() {
	let drafts: Phrase[] = [];
	let lines: Phrase[] = [];
	const events = livePhrases(
		list => (drafts = list),
		line => (lines = addPhrases(lines, line))
	);
	return {
		...events,
		rows: () => addPhrases(lines, ...drafts),
		saved: () => lines,
		exportText: () => transcriptText({ started: 1000, interrupted: false, lines })
	};
}

test("interleaved speaker drafts survive another speaker finishing first", () => {
	const capture = open();
	const first = { at: 1000, speaker: a };
	const second = { at: 1100, speaker: b };
	capture.partial("開始", first);
	capture.partial("好", second);
	const [idA, idB] = capture.rows().map(row => row.id);
	assert.notEqual(idA, idB);
	capture.partial("開始討論", first);
	capture.final("好，討論吧。", second);
	assert.deepEqual(
		capture.rows().map(row => row.id),
		[idA, idB]
	);
	assert.equal(capture.rows()[0].text, "開始討論");
	assert.deepEqual(
		capture.saved().map(row => row.id),
		[idB]
	);
	assert.doesNotMatch(capture.exportText(), /開始/);
	capture.final("開始討論。", first);
	assert.deepEqual(
		capture.saved().map(row => row.id),
		[idA, idB]
	);
	assert.deepEqual(capture.rows(), capture.saved());
	assert.match(capture.exportText(), /主持人\u3000開始討論。\n.*參與者\u3000好，討論吧。/);
	assert.deepEqual([...findPhrases(capture.saved(), "討論")!.hits.keys()], [idA, idB]);
	capture.partial("下一題", { at: 3000, speaker: a });
	assert.notEqual(capture.rows()[2].id, idA);
	assert.doesNotMatch(capture.exportText(), /下一題/);
});

test("simultaneous voices with identical names keep a stable order and independent phrase IDs across sessions", () => {
	const first = { at: 1000, speaker: a };
	const second = { at: 1000, speaker: { ...b, name: a.name } };
	const old = open();
	old.partial("舊暫稿", first);
	const capture = open();
	capture.partial("開始", first);
	capture.partial("確認", second);
	const order = capture.rows().map(row => row.id);
	assert.equal(order.length, 2);
	assert(!order.includes(old.rows()[0].id));
	capture.final("確認。", second);
	assert.deepEqual(
		capture.rows().map(row => row.id),
		order
	);
	capture.final("開始。", first);
	assert.deepEqual(
		capture.saved().map(row => row.id),
		order
	);
	assert.doesNotMatch(capture.exportText(), /舊暫稿/);
	assert.doesNotMatch(old.exportText(), /舊暫稿/);
});

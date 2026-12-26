import assert from "node:assert/strict";
import test from "node:test";
import { defaults } from "../src/meeting/lab/config.ts";
import { reviewData, spokenSummary } from "../src/meeting/lab/reviewLogic.ts";

test("Only current ideas marked both worth raising and personally spoken count toward the rate", () => {
	const excluded = { worth: false, spoken: true };
	assert.equal(spokenSummary([]).ratio, null);
	assert.equal(spokenSummary([excluded]).ratio, null);
	assert.deepEqual(spokenSummary([excluded, { worth: true, spoken: true }, { worth: true, spoken: false }]), { total: 3, worth: 2, spoken: 1, ratio: 0.5 });
});

test("Review exports omit personal content and action-only events do not imply speech", () => {
	const at = 1900000000000;
	const events = ["舉手", "匿名文字", "具名文字", "允許釋出", "看到相似提示", "PRIVATE"].map((type, i) => ({ type, at: at + i * 1500, detail: "PRIVATE", idea: "PRIVATE" }));
	const data = reviewData(
		[{ id: "PRIVATE", text: "PRIVATE", option: 0, basis: "time", direction: "up", worth: true, spoken: false, pin: false }],
		events,
		{ ...defaults, options: ["PRIVATE", "PRIVATE"] },
		{ before: "2", now: "PRIVATE" }
	);
	assert.equal(data.selfReport.ratio, 0);
	assert.deepEqual(data.answers, { before: "2" });
	assert.deepEqual(
		data.timeline.map(e => e.seconds),
		[0, 1, 3, 4, 6, 7]
	);
	assert.deepEqual(
		data.timeline.map(e => e.event),
		["hand", "anonymousChat", "namedChat", "release", "cue", "other"]
	);
	assert.doesNotMatch(JSON.stringify(data), /PRIVATE|1900000000000/);
});

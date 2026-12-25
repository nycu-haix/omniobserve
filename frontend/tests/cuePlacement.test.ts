import assert from "node:assert/strict";
import { test } from "node:test";
import { placeFloatingCues } from "../src/lib/cuePlacement.ts";

test("cues stay over the list while an idea and two cues fit", () => {
	const placement = placeFloatingCues({ windowHeight: 900, listTop: 411, noticesHeight: 0, cardHeights: [94, 118] });
	assert.equal(placement.isBeside, false);
	assert.equal(placement.maxCuesHeight, 321);
});

test("more cues scroll instead of covering the list", () => {
	const placement = placeFloatingCues({ windowHeight: 720, listTop: 320, noticesHeight: 0, cardHeights: [118, 118, 118, 94, 94] });
	assert.equal(placement.isBeside, false);
	assert.equal(720 - 112 - placement.maxCuesHeight - 320, 56);
});

test("the two newest cues decide whether the column is high enough", () => {
	const at = (listTop: number) => placeFloatingCues({ windowHeight: 720, listTop, noticesHeight: 0, cardHeights: [94, 118, 118] }).isBeside;
	assert.equal(at(720 - 112 - 56 - 244), false);
	assert.equal(at(720 - 112 - 56 - 243), true);
});

test("a notice takes its room from the cues, not from the list", () => {
	const placement = placeFloatingCues({ windowHeight: 900, listTop: 411, noticesHeight: 80, cardHeights: [118, 118, 118, 118] });
	assert.equal(placement.isBeside, true);
	assert.equal(placeFloatingCues({ windowHeight: 900, listTop: 411, noticesHeight: 60, cardHeights: [118, 118, 118] }).maxCuesHeight, 253);
});

test("many notices leave room for the newest cue in a very short window", () => {
	const placement = placeFloatingCues({ windowHeight: 500, listTop: 300, noticesHeight: 400, cardHeights: [118] });
	assert.equal(placement.maxNoticesHeight, 246);
	assert.ok(placement.maxCuesHeight >= 118);
});

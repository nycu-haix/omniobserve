import assert from "node:assert/strict";
import { test } from "node:test";
import { placeFloatingCues } from "../src/lib/cuePlacement.ts";

test("cues stay over the list while an idea and two cues fit", () => {
	assert.deepEqual(placeFloatingCues({ windowHeight: 900, listTop: 411, noticesHeight: 0, cuesHeight: 220 }), { isBeside: false, maxCuesHeight: 321 });
});

test("more cues scroll instead of covering the list", () => {
	const placement = placeFloatingCues({ windowHeight: 720, listTop: 320, noticesHeight: 0, cuesHeight: 700 });
	assert.equal(placement.isBeside, false);
	assert.equal(720 - 112 - placement.maxCuesHeight - 320, 56);
});

test("cues move beside the list when two cues and one idea cannot both fit", () => {
	const placement = placeFloatingCues({ windowHeight: 600, listTop: 300, noticesHeight: 0, cuesHeight: 220 });
	assert.equal(placement.isBeside, true);
	assert.ok(placement.maxCuesHeight >= 220);
});

test("a notice takes its room from the cues, not from the list", () => {
	const placement = placeFloatingCues({ windowHeight: 900, listTop: 411, noticesHeight: 80, cuesHeight: 500 });
	assert.deepEqual(placement, { isBeside: false, maxCuesHeight: 233 });
});

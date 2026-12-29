import assert from "node:assert/strict";
import test from "node:test";
import { receiverConstraints } from "../src/meeting/receive.ts";

test("auto requests full HD for one camera and prioritizes the presentation and pinned camera over thumbnails", () => {
	assert.equal(receiverConstraints("auto").defaultConstraints.maxHeight, 1080);
	assert.equal(receiverConstraints("auto", "", [], 4).defaultConstraints.maxHeight, 720);
	assert.equal(receiverConstraints("auto", "", [], 5).defaultConstraints.maxHeight, 360);
	const active = receiverConstraints("auto", "mine", ["mine", "slides"], 2, "camera");
	assert.equal(active.defaultConstraints.maxHeight, 360);
	assert.deepEqual(active.constraints, { "mine-v0": { maxHeight: 0 }, "slides-v0": { maxHeight: 2160 }, "camera-v0": { maxHeight: 1080 } });
	assert.deepEqual(active.onStageSources, ["camera-v0", "slides-v0"]);
	assert.deepEqual(active.selectedSources, active.onStageSources);
});

test("manual receive limits apply even to pinned cameras and slides, including audio only", () => {
	for (const maxHeight of [1080, 720, 360, 0] as const) {
		const active = receiverConstraints(maxHeight, "mine", ["mine", "slides"], 1, "camera");
		assert.equal(active.lastN, maxHeight ? -1 : 0);
		assert.deepEqual(active.defaultConstraints, { maxHeight });
		assert.deepEqual(active.constraints, { "mine-v0": { maxHeight: 0 }, "slides-v0": { maxHeight }, "camera-v0": { maxHeight } });
	}
});

test("a second pinned presentation gets first priority without duplicating it or changing the receive ceiling", () => {
	const sources = ["one", "mine", "two"];
	const manual = receiverConstraints(720, "mine", sources, 3, "", "two");
	assert.deepEqual(manual.onStageSources, ["two-v0", "one-v0"]);
	assert.deepEqual(manual.constraints["two-v0"], { maxHeight: 720 });
	assert.deepEqual(receiverConstraints("auto", "mine", sources, 3, "", "mine").onStageSources, ["one-v0", "two-v0"]);
});

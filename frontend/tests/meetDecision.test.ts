import assert from "node:assert/strict";
import test from "node:test";
import { compareBoard, validBudget } from "../src/meeting/lab/decisionModel.ts";

const shared = { order: [0, 1, 2, 3], budget: [40, 30, 20, 10] };
test("a single choice ignores lower ranks, a ranking counts each reversed pair once", () => {
	const mine = { ...shared, order: [0, 3, 2, 1] };
	assert.equal(compareBoard("choose", mine, shared), null);
	assert.deepEqual(compareBoard("rank", mine, shared), { up: 3, down: 2, count: 3 });
	assert.deepEqual(compareBoard("choose", { ...shared, order: [1, 2, 0, 3] }, shared), { up: 1, down: 0 });
	assert.equal(compareBoard("rank", shared, shared), null);
});

test("budget drafts only compare full integer allocations, indexed by option independent of order", () => {
	assert.equal(validBudget([110, -10]), false);
	assert.equal(validBudget([0.5, 99.5]), false);
	assert.equal(validBudget([100, 0]), true);
	assert.equal(compareBoard("budget", { ...shared, budget: [20, 30, 20, 25] }, shared), null);
	assert.deepEqual(compareBoard("budget", { order: [3, 2, 0, 1], budget: [20, 20, 50, 10] }, shared), { up: 2, down: 0 });
	assert.equal(compareBoard("budget", shared, shared), null);
});

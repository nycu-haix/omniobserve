import assert from "node:assert/strict";
import test from "node:test";
import { finalized } from "../src/meeting/results.ts";

test("meeting transcripts retain each new final phrase even before an interim result", () => {
	const phrase = (transcript: string, isFinal = true) => ({ 0: { transcript }, isFinal });
	const results = [phrase("old"), phrase("one"), phrase("two"), phrase("draft", false)];
	assert.deepEqual(finalized({ results, resultIndex: 1 }), ["one", "two"]);
	assert.deepEqual(finalized({ results, resultIndex: 3 }), []);
	results[3] = phrase("three");
	assert.deepEqual(finalized({ results, resultIndex: 3 }), ["three"]);
});

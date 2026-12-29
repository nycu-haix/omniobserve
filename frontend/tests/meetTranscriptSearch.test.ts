import assert from "node:assert/strict";
import test from "node:test";
import { findPhrases, stepMatch } from "../src/meeting/transcriptSearch.ts";

test("a search covers the full transcript and can navigate repeated words in one turn", () => {
	const lines = Array.from({ length: 130 }, (_, i) => ({ id: String(i), at: i, text: i === 0 ? "逐字稿、逐字稿" : i === 129 ? "討論逐字稿" : "其他發言" }));
	const results = findPhrases(lines, " 逐字稿 ")!;
	assert.equal(results.count, 3);
	assert.deepEqual(results.hits.get("0"), { first: 0, parts: ["", "逐字稿", "、", "逐字稿", ""] });
	assert.deepEqual(results.hits.get("129"), { first: 2, parts: ["討論", "逐字稿", ""] });
	assert.equal(results.hits.size, 2);
	assert.equal(stepMatch(2, results.count, 1), 0);
	assert.equal(stepMatch(0, results.count, -1), 2);
});

test("queries are literal and case-insensitive without changing the original text", () => {
	const lines = [{ id: "a", at: 0, text: "C++、c++ (A)[B] \\.*" }];
	assert.equal(findPhrases(lines, "   "), undefined);
	assert.equal(findPhrases(lines, "c++")?.count, 2);
	assert.equal(findPhrases(lines, "(a)[b] \\.*")?.count, 1);
	assert.equal(findPhrases(lines, "C++")?.hits.get("a")?.parts.join(""), lines[0].text);
	assert.equal(findPhrases(lines, "找不到")?.count, 0);
	assert.equal(stepMatch(0, 0, -1), 0);
});

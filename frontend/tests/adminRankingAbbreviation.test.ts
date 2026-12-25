import assert from "node:assert/strict";
import test from "node:test";
import { rankingAbbreviation } from "../src/components/admin/rankingAbbreviation.ts";

test("compact ranking headings keep participant letters when some IDs are absent", () => {
	assert.deepEqual(["1", "2", "4", "26"].map(rankingAbbreviation), ["A", "B", "D", "Z"]);
});

test("nonstandard and larger IDs remain distinguishable", () => {
	for (const id of ["0", "01", "27", "2.5", "guest"]) assert.equal(rankingAbbreviation(id), id);
});

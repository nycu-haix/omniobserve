import assert from "node:assert/strict";
import test from "node:test";
import { refreshAdminData, upsertById } from "../src/lib/adminData.ts";

interface Row {
	id: string | number;
	text?: string;
}

test("applies successful lists in a partial refresh and merges the retry with live data", async () => {
	let transcripts: Row[] = [{ id: "42", text: "Live" }];
	let ideaBlocks: Row[] = [{ id: 1 }];
	let similarities: Row[] = [{ id: 2 }];
	const onLoad = {
		transcripts: (rows: Row[]) => {
			transcripts = upsertById(transcripts, rows);
		},
		ideaBlocks: (rows: Row[]) => {
			ideaBlocks = upsertById(ideaBlocks, rows);
		},
		similarities: (rows: Row[]) => {
			similarities = rows;
		}
	};
	const signal = new AbortController().signal;

	const errors = await refreshAdminData(
		path => path,
		onLoad,
		signal,
		async path => {
			if (path === "/idea-blocks") return new Response(null, { status: 503 });
			if (path === "/similarities") return Response.json([]);
			return Response.json([{ id: 42, text: "Saved" }]);
		}
	);
	assert.deepEqual(errors, ["Failed to load idea blocks (503)"]);
	assert.deepEqual(transcripts, [{ id: 42, text: "Saved" }]);
	assert.deepEqual(ideaBlocks, [{ id: 1 }]);
	assert.deepEqual(similarities, []);

	const retryErrors = await refreshAdminData(
		path => path,
		onLoad,
		signal,
		async path => {
			return Response.json(path === "/idea-blocks" ? [{ id: 1 }, { id: 3 }] : []);
		}
	);
	assert.deepEqual(retryErrors, []);
	assert.deepEqual(ideaBlocks, [{ id: 1 }, { id: 3 }]);
	assert.deepEqual(transcripts, [{ id: 42, text: "Saved" }]);
});

test("reports network and invalid payload errors without discarding a successful list", async () => {
	const applied: string[] = [];
	const errors = await refreshAdminData(
		path => path,
		{
			transcripts: () => applied.push("transcripts"),
			ideaBlocks: () => applied.push("idea blocks"),
			similarities: () => applied.push("similarities")
		},
		new AbortController().signal,
		async path => {
			if (path === "/transcripts") throw new Error("offline");
			if (path === "/idea-blocks") return Response.json({ rows: [] });
			return Response.json([]);
		}
	);
	assert.deepEqual(errors, ["Failed to load transcripts (offline)", "Failed to load idea blocks (expected a list)"]);
	assert.deepEqual(applied, ["similarities"]);
});

test("ignores late responses after a refresh is superseded", async () => {
	const controller = new AbortController();
	const applied: string[] = [];
	const refresh = refreshAdminData(
		path => path,
		{
			transcripts: () => applied.push("transcripts"),
			ideaBlocks: () => applied.push("idea blocks"),
			similarities: () => applied.push("similarities")
		},
		controller.signal,
		async () => Response.json([{ id: 1 }])
	);
	controller.abort();
	await refresh;
	assert.deepEqual(applied, []);
});

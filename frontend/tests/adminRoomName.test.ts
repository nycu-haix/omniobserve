import assert from "node:assert/strict";
import test from "node:test";
import { splitRoomName } from "../src/components/admin/roomName.ts";

test("the nine-character room suffix keeps joined emoji and combining marks intact", () => {
	const suffix = "👨‍👨‍👧‍👦e\u0301abcdefg";
	assert.deepEqual(splitRoomName("session-" + suffix), ["session-", suffix]);
});

test("without Intl.Segmenter the entire room name goes in the truncating span", () => {
	const name = "session-👨‍👨‍👧‍👦abcdefg";
	assert.deepEqual(splitRoomName(name, null), [name, ""]);
});

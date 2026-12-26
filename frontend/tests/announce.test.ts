import assert from "node:assert/strict";
import test from "node:test";
import { createAnnouncer } from "../src/lib/announce.ts";
import { createRankingAnnouncements, describePlace, findMovedItem, findServerMove } from "../src/lib/rankingAnnouncements.ts";

test("messages of one moment are read together and old text goes away", t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const written: string[] = [];
	const { announce } = createAnnouncer(text => written.push(text));
	announce("一。");
	announce("二。");
	assert.deepEqual(written, []);
	t.mock.timers.tick(120);
	assert.deepEqual(written, ["一。二。"]);
	t.mock.timers.tick(10_000);
	assert.deepEqual(written, ["一。二。", ""]);
});

test("repeating the same words still changes the region", t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const written: string[] = [];
	const { announce } = createAnnouncer(text => written.push(text));
	for (let time = 0; time < 3; time++) {
		announce("已刪除。");
		t.mock.timers.tick(200);
	}
	assert.equal(new Set(written.slice(0, 2)).size, 2);
	assert.notEqual(written[1], written[2]);
});

test("a burst with one key ends in the last message, others are kept", t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const written: string[] = [];
	const { announce } = createAnnouncer(text => written.push(text));
	announce("甲第 1 名。", { key: "ranking", delayMs: 1000 });
	t.mock.timers.tick(600);
	announce("乙第 2 名。", { key: "ranking", delayMs: 1000 });
	announce("新訊息。", { key: "chat" });
	t.mock.timers.tick(1);
	t.mock.timers.tick(200);
	assert.deepEqual(written, ["新訊息。"]);
	t.mock.timers.tick(1000);
	t.mock.timers.tick(200);
	assert.deepEqual(written, ["新訊息。", "乙第 2 名。"]);
});

test("stopping drops what has not been read", t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const written: string[] = [];
	const announcer = createAnnouncer(text => written.push(text));
	announcer.announce("一。");
	announcer.announce("二。", { key: "later", delayMs: 500 });
	announcer.stop();
	t.mock.timers.tick(20_000);
	assert.deepEqual(written, []);
});

test("the moved item is found in both directions", () => {
	assert.deepEqual(findMovedItem(["a", "b", "c", "d"], ["d", "a", "b", "c"]), { id: "d", rank: 1 });
	assert.deepEqual(findMovedItem(["a", "b", "c", "d"], ["b", "c", "d", "a"]), { id: "a", rank: 4 });
	assert.equal(findMovedItem(["a", "b", "c"], ["b", "a", "c"])?.rank, 1);
	assert.equal(findMovedItem(["a", "b"], ["a", "b"]), null);
	assert.equal(findMovedItem(["a", "b", "c", "d"], ["d", "c", "b", "a"]), null);
	assert.equal(findMovedItem(["a", "b"], ["a", "b", "c"]), null);
});

test("the place for unchanged items is named while dragging, and the end is left to the list", () => {
	const items = [
		{ id: 1, label: "放大「主標題」" },
		{ id: 2, label: "移動「QR 碼」" }
	];
	const announcements = createRankingAnnouncements(items);
	const event = (overId: string | number) => ({ active: { id: 1 }, over: { id: overId } }) as unknown as Parameters<typeof announcements.onDragOver>[0];
	announcements.onDragStart(event(1));
	assert.equal(announcements.onDragOver(event(1)), undefined);
	assert.equal(announcements.onDragOver(event("ranking-cutoff:private")), "「放大「主標題」」移到不改動。");
	assert.equal(announcements.onDragOver(event(1)), "「放大「主標題」」移到第 1 名。");
	assert.equal(announcements.onDragEnd(event(2)), undefined);
});

test("a place is described the way the row shows it", () => {
	assert.equal(describePlace("甲", 6, 6), "「甲」放在第 6 名。");
	assert.equal(describePlace("甲", 7, 5), "「甲」改為不改動。");
	assert.equal(describePlace("甲", 15), "「甲」放在第 15 名。");
});

const order = (items: string, change_count?: number) => ({ items: [...items], change_count });

test("only what the server changed counts as a move, also when moves cross", () => {
	// Someone else puts b first while the own move of a to the end is still on its way.
	assert.equal(findServerMove(order("abcdefg"), order("bacdefg")), "b");
	assert.equal(findServerMove(order("bacdefg"), order("bcdefga")), "a");
	assert.equal(findServerMove(order("abcdefg"), order("abcdefg")), null);
	assert.equal(findServerMove(order("abcdefg"), order("gfedcba")), null);
	assert.equal(findServerMove(order("abc"), order("abcd")), null);
});

test("moves across the line for unchanged items are found, moves behind it are not shown", () => {
	assert.equal(findServerMove(order("abcdefg", 5), order("abcdfeg", 4)), "e");
	assert.equal(findServerMove(order("abcdefg", 7), order("abcdefg", 6)), "g");
	assert.equal(findServerMove(order("abcdefg", 5), order("abcdefg", 6)), "f");
	assert.equal(findServerMove(order("abcdefg", 5), order("afbcdeg", 5)), "f");
	assert.equal(findServerMove(order("abcdefg", 5), order("abcdegf", 5)), null);
	assert.equal(findServerMove(order("abcdefg", 5), order("bacdefg", 5)), "b");
});

test("the words are chosen at the end of the wait", t => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const written: string[] = [];
	const { announce } = createAnnouncer(text => written.push(text));
	let rank: number | null = 1;
	const place = () => (rank === null ? null : `甲第 ${rank} 名。`);
	announce(place, { key: "ranking", delayMs: 1500 });
	rank = 2;
	t.mock.timers.tick(1500);
	t.mock.timers.tick(200);
	assert.deepEqual(written, ["甲第 2 名。"]);
	announce(place, { key: "ranking", delayMs: 1500 });
	rank = null;
	t.mock.timers.tick(1500);
	t.mock.timers.tick(200);
	assert.deepEqual(written, ["甲第 2 名。"]);
});

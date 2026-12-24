import assert from "node:assert/strict";
import test from "node:test";
import { createAnnouncer } from "../src/lib/announce.ts";
import { createRankingAnnouncements, describeRankingDrop, findMovedItem } from "../src/lib/rankingAnnouncements.ts";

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

test("a drop on the place for unchanged items is never described as a rank", () => {
	const items = [
		{ id: 1, label: "放大「主標題」" },
		{ id: 2, label: "移動「QR 碼」" }
	];
	assert.equal(describeRankingDrop(items, 1, "ranking-cutoff:private"), "「放大「主標題」」改為不改動。");
	assert.equal(describeRankingDrop(items, 1, 2), "「放大「主標題」」放在第 2 名。");
	const announcements = createRankingAnnouncements(items);
	const event = (overId: string | number) => ({ active: { id: 1 }, over: { id: overId } }) as unknown as Parameters<typeof announcements.onDragOver>[0];
	announcements.onDragStart(event(1));
	assert.equal(announcements.onDragOver(event(1)), undefined);
	assert.equal(announcements.onDragOver(event("ranking-cutoff:private")), "「放大「主標題」」移到不改動。");
	assert.equal(announcements.onDragOver(event(1)), "「放大「主標題」」移到第 1 名。");
	assert.equal(announcements.onDragEnd(event(2)), undefined);
});

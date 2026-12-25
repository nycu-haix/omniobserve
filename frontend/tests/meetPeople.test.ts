import assert from "node:assert/strict";
import test from "node:test";
import { getPersonColor, getPersonInitial, sortPeople } from "../src/lib/meetPeople.ts";

test("a name keeps its colour and different names get different ones", () => {
	const first = getPersonColor("參與者 A");
	const second = getPersonColor("參與者 B");
	assert.notEqual(first, second);
	assert.equal(getPersonColor(" 參與者 A "), first);
	assert.equal(new Set(["Otter", "Fox", "Rabbit", "Penguin"].map(getPersonColor)).size, 4);
});

test("initials tell apart names that only differ in their ending", () => {
	assert.equal(getPersonInitial("參與者 B"), "B");
	assert.equal(getPersonInitial("Guest 12"), "12");
	assert.equal(getPersonInitial("otter"), "O");
	assert.equal(getPersonInitial("王小明"), "王");
	assert.equal(getPersonInitial("Mary Jane"), "M");
	assert.equal(getPersonInitial("  "), "?");
});

test("the order of the tiles does not depend on who speaks", () => {
	const people = [
		{ displayName: "Guest 10", isLocal: false, isDominant: true },
		{ displayName: "Guest 9", isLocal: false, isDominant: false },
		{ displayName: "Zoe", isLocal: true, isDominant: false }
	];
	assert.deepEqual(
		sortPeople(people).map(person => person.displayName),
		["Zoe", "Guest 9", "Guest 10"]
	);
});

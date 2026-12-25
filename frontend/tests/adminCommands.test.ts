import assert from "node:assert/strict";
import test from "node:test";
import { commandResult, countdownSeconds } from "../src/components/admin/commands.ts";

test("only a matching phase response confirms a change", () => {
	const command = { type: "switch_phase", phase: "group" } as const;
	assert.equal(commandResult(command, { type: "phase_changed", phase: "private" }), null);
	assert.equal(commandResult(command, { type: "phase_transition_error", to_phase: "group" }), "failed");
	assert.equal(commandResult(command, { type: "phase_changed", phase: "group" }), "confirmed");
});
test("ignore incidental condition or timer fields from other broadcasts", () => {
	const condition = { type: "set_cue_condition", condition: "control" } as const;
	const timer = { type: "set_countdown", duration_s: 0 } as const;
	const phase = { type: "phase_changed", cue_condition: "control", duration_s: 0 };
	assert.equal(commandResult(condition, phase), null);
	assert.equal(commandResult(timer, phase), null);
	assert.equal(commandResult(condition, { type: "cue_condition_changed", condition: "control" }), "confirmed");
	assert.equal(commandResult(timer, { type: "countdown_changed", duration_s: 60 }), null);
	assert.equal(commandResult(timer, { type: "countdown_changed", duration_s: 0 }), "confirmed");
});

test("a cleared timer is distinct from expiry, including the last fractional second", () => {
	assert.equal(countdownSeconds(0, 3000), null);
	assert.equal(countdownSeconds(4001, 3000), 2);
	assert.equal(countdownSeconds(4001, 4000), 1);
	assert.equal(countdownSeconds(4001, 4001), 0);
	assert.equal(countdownSeconds(4001, 5000), 0);
});

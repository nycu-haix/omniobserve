import type { SessionPhase } from "../../lib/sessionPhase";

export type AdminCommand = { type: "switch_phase"; phase: SessionPhase } | { type: "set_countdown"; duration_s: number } | { type: "set_cue_condition"; condition: "experimental" | "control" };

export function commandResult(command: AdminCommand, message: Record<string, unknown>) {
	switch (command.type) {
		case "switch_phase":
			if (message.type === "phase_transition_error" && (!message.to_phase || message.to_phase === command.phase)) return "failed";
			return message.type === "phase_changed" && message.phase === command.phase ? "confirmed" : null;
		case "set_countdown":
			return message.type === "countdown_changed" && message.duration_s === command.duration_s ? "confirmed" : null;
		case "set_cue_condition":
			return message.type === "cue_condition_changed" && (message.cue_condition ?? message.condition) === command.condition ? "confirmed" : null;
	}
}

// Zero means the deadline passed. A missing deadline means the host cleared the timer.
export function countdownSeconds(endTimeMs: number, nowMs: number) {
	return endTimeMs > 0 ? Math.max(0, Math.ceil((endTimeMs - nowMs) / 1000)) : null;
}

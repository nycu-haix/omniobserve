import type { State } from "./session";

export type RoomSnapshot = Pick<State, "status" | "id" | "host" | "people" | "waiting">;

// Compare snapshots by participant identity. A first snapshot is never a history of events.
export function roomCue(before: RoomSnapshot, after: RoomSnapshot): Cue | undefined {
	if (after.status !== "in") {
		if (before.status !== "in" && before.status !== "waiting") return;
		if (after.status === "offline") return "offline";
		if (after.status === "denied" || after.status === "removed") return "denied";
		if (after.status === "ended" || (after.status === "left" && before.status === "in")) return "leave";
		return;
	}
	if (before.status !== "in") return "join";
	if (after.host === after.id && after.waiting?.some(p => !before.waiting?.some(w => w.id === p.id))) return "knock";
	const previous = new Map(before.people.map(p => [p.id, p]));
	if (after.people.some(p => !previous.has(p.id))) return "join";
	if (after.people.length < previous.size) return "leave";
	if (after.people.some(p => p.id !== after.id && p.hand && !previous.get(p.id)?.hand)) return "hand";
}

// Original one-shot sound effects. Each pulse has an onset, length (ms), pitch,
// gain, and optional pitch sweep and overtone level.
type Pulse = [start: number, length: number, hz: number, gain: number, sweep?: number, overtone?: number];
const pulses = {
	join: [
		[0, 178, 532, 0.15],
		[108, 292, 798, 0.14]
	],
	leave: [
		[0, 152, 710, 0.13],
		[104, 246, 473, 0.15]
	],
	knock: [
		[0, 108, 396, 0.21, -115, 0.52],
		[155, 132, 428, 0.19, -130, 0.45]
	],
	hand: [
		[0, 285, 944, 0.125, 18, 0.2],
		[72, 253, 1415, 0.054]
	],
	chat: [[0, 195, 630, 0.13, 412]],
	reaction: [[0, 145, 775, 0.096, -295, 0.14]],
	mute: [
		[0, 125, 506, 0.14, -56],
		[145, 115, 506, 0.13, -56]
	],
	denied: [
		[0, 160, 462, 0.15],
		[152, 303, 346, 0.16, -34]
	],
	offline: [
		[0, 192, 384, 0.155, 0, 0.23],
		[252, 238, 384, 0.13, 0, 0.23]
	],
	test: [
		[0, 330, 440, 0.16],
		[285, 435, 880, 0.13]
	]
} satisfies Record<string, Pulse[]>;
export type Cue = keyof typeof pulses;

export function renderCue(cue: Cue, rate: number) {
	const parts: Pulse[] = pulses[cue];
	const duration = Math.max(...parts.map(([start, length]) => start + length));
	const samples = new Float32Array(Math.round((duration * rate) / 1000));
	for (const [start, length, hz, gain, sweep = 0, overtone = 0.08] of parts) {
		const offset = Math.round((start * rate) / 1000);
		const frames = Math.round(((start + length) * rate) / 1000) - offset;
		for (let i = 0; i < frames; i++) {
			const t = i / rate;
			const u = i / (frames - 1);
			const phase = 2 * Math.PI * t * (hz + (sweep * u) / 2);
			const attack = Math.min(1, t / 0.008);
			const envelope = attack * (1 - u) ** 2;
			samples[offset + i] += gain * envelope * (Math.sin(phase) + overtone * Math.sin(phase * 2.01));
		}
	}
	return samples;
}

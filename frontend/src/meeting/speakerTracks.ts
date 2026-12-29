import type { Speaker } from "./transcript";

// Captions, retained notes and recordings in this call share display names.
// Only the numeric slots and timestamps restart on each connection.
export class SpeakerLabels {
	private people: Speaker[] = [];

	resolve(person: Speaker) {
		const previous = this.people.find(p => p.id === person.id);
		if (previous) return previous;
		let name = person.name;
		for (let n = 2; this.people.some(p => p.name === name); n++) name = person.name + "（" + n + "）";
		const label = { id: person.id, name };
		this.people.push(label);
		return label;
	}
}

// Room limit, including the local participant. A slot never changes hands:
// a final may arrive after the participant has left or replaced a microphone.
export const maxTracks = 100;
export class SpeakerTracks {
	private labels: SpeakerLabels;
	private speakers: Speaker[] = [];
	private times: number[] = [];
	private next = 0;

	constructor(labels = new SpeakerLabels()) {
		this.labels = labels;
	}

	input(person: Speaker) {
		const previous = this.speakers.findIndex(p => p.id === person.id);
		if (previous !== -1) return previous;
		if (this.speakers.length >= maxTracks) throw new Error("Too many speakers");
		return this.speakers.push(this.labels.resolve(person)) - 1;
	}

	tick(at: number) {
		this.times[this.next++ % 1024] = at;
	}

	segment(slot: number, start: number) {
		const speaker = this.speakers[slot - 1];
		if (!speaker || !Number.isInteger(start) || start < 0 || start >= this.next) throw new Error("Unknown speech source");
		const at = this.next - start <= 1024 ? this.times[start % 1024] : this.times[(this.next - 1) % 1024] - 64 * (this.next - 1 - start);
		return { at, speaker, frame: start };
	}
}

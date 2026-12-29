export type Speaker = { id: string; name: string };
export type Phrase = { id: string; at: number; text: string; speaker?: Speaker };
export type Transcript = { started: number; lines: Phrase[]; interrupted: boolean };

// One mixed decoder per stream. Match its utterance range against local input
// activity, never against the active tile at the time the server replies.
export class SpeakerHistory {
	private frames: { index: number; at: number; speakers: (Speaker | undefined)[] }[] = [];
	private next = 0;
	add(at: number, speakers: (Speaker | undefined)[]) {
		const index = this.next++;
		// 64 ms per frame. Cover the decoder window, backlog and final decode.
		this.frames[index % 1024] = { index, at, speakers };
	}
	lookup(start: number, end: number) {
		const first = this.frames[start % 1024];
		if (!first || first.index !== start || end < start || end >= this.next) return { at: Date.now() };
		let speaker: Speaker | undefined;
		let clear = 0;
		const edges: Speaker[][] = [];
		for (let i = start; i <= end; i++) {
			const sources = this.frames[i % 1024].speakers;
			if (!sources.length) continue;
			const [source, other] = sources;
			if (!source) return { at: first.at };
			if (sources.length > 1) {
				// Opus playout jitter can overlap the local mic at a turn boundary.
				// Allow at most 128 ms, never unknown voices or mid-turn overlap.
				if (sources.length !== 2 || !other || edges.length === 2 || (i - start >= 2 && end - i >= 2)) return { at: first.at };
				edges.push([source, other]);
				continue;
			}
			if (speaker && speaker.id !== source.id) return { at: first.at };
			speaker = source;
			clear++;
		}
		if (clear < 4 * edges.length || edges.some(pair => !pair.some(p => p.id === speaker?.id))) return { at: first.at };
		return { at: first.at, speaker };
	}
}

const time = new Intl.DateTimeFormat("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
export function clock(at: number) {
	return time.format(at);
}

export function transcriptText(file: Transcript) {
	return [
		"Omni Meet · 會議逐字稿",
		new Date(file.started).toLocaleString("zh-TW"),
		...(file.interrupted ? ["轉錄中斷，僅包含已完成的段落。"] : []),
		"",
		...file.lines.map(l => "[" + clock(l.at) + "] " + (l.speaker?.name.replace(/[\r\n]/g, " ") || "會議音訊") + "　" + l.text)
	].join("\n");
}

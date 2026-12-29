export type Speaker = { id: string; name: string };
export type Phrase = { id: string; at: number; frame?: number; text: string; speaker?: Speaker };
export type Transcript = { started: number; lines: Phrase[]; interrupted: boolean };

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

// Different audio tracks may finish decoding in reverse order. Use the same
// order for on-screen drafts, finalized text, search, downloads and notes.
export function addPhrases(lines: Phrase[], ...next: Phrase[]) {
	if (!next.length) return lines;
	return [...lines, ...next].sort((a, b) => a.at - b.at || (a.frame ?? 0) - (b.frame ?? 0) || (a.speaker?.id ?? "").localeCompare(b.speaker?.id ?? ""));
}

export type Segment = Pick<Phrase, "at" | "frame" | "speaker">;

export function livePhrases(show: (drafts: Phrase[]) => void, commit: (line: Phrase) => void) {
	const drafts = new Map<string | undefined, Phrase>();
	function phrase(text: string, segment: Segment) {
		const id = drafts.get(segment.speaker?.id)?.id ?? crypto.randomUUID();
		return { id, text, ...segment };
	}
	return {
		partial(text: string, segment: Segment) {
			drafts.set(segment.speaker?.id, phrase(text, segment));
			show([...drafts.values()]);
		},
		final(text: string, segment: Segment) {
			const line = phrase(text, segment);
			drafts.delete(segment.speaker?.id);
			show([...drafts.values()]);
			commit(line);
		}
	};
}

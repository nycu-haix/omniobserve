import type { Phrase } from "./transcript";

export type Highlights = { parts: string[]; first: number };

export function findPhrases(lines: Phrase[], query: string) {
	const term = query.trim();
	if (!term) return;
	// Keep the original spelling for display. Each occurrence has its own position,
	// including multiple occurrences in the same utterance.
	const expression = new RegExp("(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "iu");
	const hits = new Map<string, Highlights>();
	let count = 0;
	for (const line of lines) {
		const parts = line.text.split(expression);
		if (parts.length === 1) continue;
		hits.set(line.id, { parts, first: count });
		count += (parts.length - 1) / 2;
	}
	return { term, hits, count };
}

export function stepMatch(index: number, count: number, direction: -1 | 1) {
	return count ? (index + direction + count) % count : 0;
}

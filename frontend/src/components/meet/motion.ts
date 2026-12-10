import { useEffect, useState } from "react";

export interface Present<T> {
	item: T;
	/** Still rendered only so its exit animation can play. */
	leaving: boolean;
}

/**
 * Keeps items that just disappeared from `items` around for `exitMs`, flagged as leaving,
 * so they can animate out instead of vanishing.
 */
export function usePresence<T extends { id: string }>(items: T[], exitMs = 220): Present<T>[] {
	const key = items.map(item => item.id).join("|");
	const [known, setKnown] = useState({ key, items });
	const [leaving, setLeaving] = useState<T[]>([]);

	if (known.key !== key) {
		const gone = known.items.filter(old => !items.some(item => item.id === old.id));
		setKnown({ key, items });
		setLeaving(current => [...current.filter(old => !items.some(item => item.id === old.id) && !gone.some(item => item.id === old.id)), ...gone]);
	}

	useEffect(() => {
		if (leaving.length === 0) {
			return;
		}
		const timer = window.setTimeout(() => setLeaving([]), exitMs);
		return () => window.clearTimeout(timer);
	}, [leaving, exitMs]);

	const stillLeaving = leaving.filter(old => !items.some(item => item.id === old.id));
	return [...stillLeaving.map(item => ({ item, leaving: true })), ...items.map(item => ({ item, leaving: false }))];
}

/** Runs `update` inside a view transition when the browser supports one and motion is allowed. */
export function withViewTransition(update: () => void) {
	const start = (document as Document & { startViewTransition?: (callback: () => void) => unknown }).startViewTransition;
	if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		update();
		return;
	}
	start.call(document, update);
}

/** Tinted dark backdrop of a camera-off tile, derived from the participant's colour. */
export function tileBackground(color: string) {
	return `linear-gradient(135deg, color-mix(in srgb, ${color} 46%, #0c0c0d) 0%, color-mix(in srgb, ${color} 26%, #0c0c0d) 100%)`;
}

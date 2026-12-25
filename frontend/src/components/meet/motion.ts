import { flushSync } from "react-dom";

/** Runs `update` inside a view transition when the browser supports one and motion is allowed. */
export function withViewTransition(update: () => void) {
	const start = (document as Document & { startViewTransition?: (callback: () => void) => unknown }).startViewTransition;
	if (!start || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
		update();
		return;
	}
	start.call(document, () => flushSync(update));
}

/** Tinted dark backdrop of a camera-off tile, derived from the participant's colour. */
export function tileBackground(color: string) {
	return `linear-gradient(135deg, color-mix(in srgb, ${color} 46%, #0c0c0d) 0%, color-mix(in srgb, ${color} 26%, #0c0c0d) 100%)`;
}

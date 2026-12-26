/**
 * Messages for screen readers go through one live region that is in the page from the start. Many screen readers stay
 * silent when a region is added together with its text, which is what a notice that appears and disappears does.
 */
export interface AnnounceOptions {
	/** A newer message with the same key replaces one that has not been read out yet. */
	key?: string;
	/** Wait this long, so that a burst of changes ends in one message. */
	delayMs?: number;
}

/** A function is asked for the words when the wait is over, so that they fit what is on the screen then; null says nothing. */
export type AnnounceMessage = string | (() => string | null);

/** Messages of the same moment are read together; a second write would cut off the first. */
const JOIN_MS = 120;
/** Afterwards the text goes away, so that nobody comes across an old message while reading through the page. */
const CLEAR_MS = 10_000;

export function createAnnouncer(write: (text: string) => void) {
	const waiting = new Map<string, ReturnType<typeof setTimeout>>();
	let messages: string[] = [];
	let joinTimer: ReturnType<typeof setTimeout> | undefined;
	let clearTimer: ReturnType<typeof setTimeout> | undefined;
	let lastText = "";

	const flush = () => {
		joinTimer = undefined;
		const text = messages.join("");
		messages = [];
		// The same words twice in a row would be no change for the region.
		lastText = text === lastText ? `${text}\u00a0` : text;
		write(lastText);
		clearTimeout(clearTimer);
		clearTimer = setTimeout(() => write((lastText = "")), CLEAR_MS);
	};
	const add = (message: AnnounceMessage) => {
		const text = typeof message === "string" ? message : message();
		if (text === null) return;
		messages.push(text);
		joinTimer ??= setTimeout(flush, JOIN_MS);
	};

	return {
		announce(message: AnnounceMessage, { key, delayMs = 0 }: AnnounceOptions = {}) {
			if (!key) {
				add(message);
				return;
			}
			clearTimeout(waiting.get(key));
			waiting.set(
				key,
				setTimeout(() => {
					waiting.delete(key);
					add(message);
				}, delayMs)
			);
		},
		stop() {
			waiting.forEach(timer => clearTimeout(timer));
			waiting.clear();
			clearTimeout(joinTimer);
			clearTimeout(clearTimer);
			joinTimer = undefined;
			messages = [];
		}
	};
}

let writeToRegion: ((text: string) => void) | null = null;
const announcer = createAnnouncer(text => writeToRegion?.(text));

export const announce = announcer.announce;

export function connectLiveRegion(write: (text: string) => void) {
	writeToRegion = write;
	return () => {
		announcer.stop();
		writeToRegion = null;
	};
}

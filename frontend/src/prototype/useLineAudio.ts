import { useEffect, useRef, useState } from "react";
import { LINE_AUDIO } from "./audioManifest";

export interface SpokenLine {
	/** Changes for every utterance, even when the same text is spoken twice. */
	key: string;
	speakerId: string;
	text: string;
}

export function lineAudio(line: { speakerId: string; text: string }) {
	return LINE_AUDIO[`${line.speakerId}:${line.text}`];
}

interface Clip {
	audio: HTMLAudioElement;
	/** A media element can be wired into Web Audio only once, so the node is kept with it. */
	analyser?: AnalyserNode | null;
}

const clips = new Map<string, Clip>();
let sharedContext: AudioContext | null = null;

/**
 * Call from a click: creates and resumes the audio pipeline while the browser still
 * counts it as a user gesture, so the first line is not delayed by start-up.
 */
export function unlockLineAudio() {
	try {
		sharedContext ??= new AudioContext();
		void sharedContext.resume();
	} catch {
		sharedContext = null;
	}
}

function clipFor(file: string): Clip {
	let clip = clips.get(file);
	if (!clip) {
		const audio = new Audio(`/prototype-audio/${file}`);
		audio.preload = "auto";
		clip = { audio };
		clips.set(file, clip);
	}
	return clip;
}

/** Fetches every scripted line ahead of time so the first one does not start late. */
export function preloadLineAudio() {
	for (const entry of Object.values(LINE_AUDIO)) {
		clipFor(entry.file).audio.load();
	}
}

/**
 * Plays the pre-rendered audio for `line` when `enabled`, and reports its loudness (0..1)
 * while it plays so the speaking indicator can follow the real sound. Returns `null`
 * when nothing is audible. `onBlocked` fires if the browser refuses to play.
 */
export function useLineAudio(line: SpokenLine | null, enabled: boolean, onBlocked: () => void) {
	const [level, setLevel] = useState<number | null>(null);
	const onBlockedRef = useRef(onBlocked);

	useEffect(() => {
		onBlockedRef.current = onBlocked;
	}, [onBlocked]);

	useEffect(() => {
		const entry = line ? lineAudio(line) : undefined;
		if (!line || !entry || !enabled) {
			return;
		}
		const clip = clipFor(entry.file);
		const audio = clip.audio;
		audio.currentTime = 0;
		let frame = 0;
		let stopped = false;
		if (clip.analyser === undefined) {
			try {
				sharedContext ??= new AudioContext();
				const context = sharedContext;
				const source = context.createMediaElementSource(audio);
				clip.analyser = context.createAnalyser();
				clip.analyser.fftSize = 256;
				source.connect(clip.analyser);
				clip.analyser.connect(context.destination);
			} catch {
				// No Web Audio: the clip still plays, the indicator just idles.
				clip.analyser = null;
			}
		}
		void sharedContext?.resume();
		const analyser = clip.analyser;
		const samples = new Uint8Array(analyser?.fftSize ?? 0);
		const tick = () => {
			if (stopped || !analyser) {
				return;
			}
			analyser.getByteTimeDomainData(samples);
			let sum = 0;
			for (const sample of samples) {
				sum += ((sample - 128) / 128) ** 2;
			}
			setLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4.5));
			frame = window.requestAnimationFrame(tick);
		};
		const finish = () => {
			stopped = true;
			window.cancelAnimationFrame(frame);
			setLevel(null);
		};
		audio.addEventListener("ended", finish);
		audio.play().then(
			() => {
				window.dispatchEvent(new CustomEvent("prototype:line-audio", { detail: { file: entry.file } }));
				tick();
			},
			() => {
				finish();
				onBlockedRef.current();
			}
		);
		return () => {
			audio.removeEventListener("ended", finish);
			audio.pause();
			finish();
		};
	}, [line, enabled]);

	return level;
}

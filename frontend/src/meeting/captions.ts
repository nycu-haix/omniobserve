import { useEffect, useEffectEvent, useRef, useState } from "react";
import { finalized, type RecognitionEvent } from "./results";
type Options = { langs: string[]; processLocally: true };
interface Recognition {
	new (): Speech;
	available?: (options: Options) => Promise<string>;
	install?: (options: Options) => Promise<boolean>;
}
const browser = window as unknown as { SpeechRecognition?: Recognition; webkitSpeechRecognition?: Recognition };
const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
type Speech = {
	processLocally: boolean;
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	onresult: (e: RecognitionEvent) => void;
	onerror: () => void;
	onend: () => void;
	start: (track: MediaStreamTrack) => void;
	abort: () => void;
};
export function useCaptions(tracks: MediaStreamTrack[], notify: (text: string) => void, record: boolean) {
	const [enabled, setEnabled] = useState(false);
	const [pack, setPack] = useState<"checking" | "download" | "installing" | null>(null);
	const generation = useRef(0);
	const [lines, commit] = useState<{ id: string; text: string }[]>([]);
	if (!record && lines.length) commit([]);
	const [line, show] = useState("");
	const onResult = useEffectEvent((event: RecognitionEvent) => {
		const latest = event.results[event.results.length - 1];
		if (latest) show(latest[0].transcript);
		if (record) {
			const batch = finalized(event).map(text => ({ text, id: crypto.randomUUID() }));
			if (batch.length) commit(list => list.concat(batch).slice(-200));
		}
	});
	const [lang, setLanguage] = useState("zh-TW");
	useEffect(
		() => () => {
			generation.current++;
		},
		[]
	);
	async function toggle(on: boolean, install = false, locale = lang) {
		const seq = ++generation.current;
		setEnabled(false);
		if (!on) {
			setPack(null);
			return;
		}
		const options: Options = { langs: [locale], processLocally: true };
		setPack(install ? "installing" : "checking");
		try {
			if (!Constructor) throw new Error();
			if (install && !(await Constructor.install?.(options))) throw new Error();
			if (seq !== generation.current) return;
			const status = await Constructor.available?.(options);
			if (seq !== generation.current) return;
			if ((status === "downloadable" || status === "downloading") && Constructor.install) {
				setPack("download");
				return;
			}
			if (status && status !== "available") throw new Error();
			setPack(null);
			setEnabled(true);
		} catch {
			if (seq !== generation.current) return;
			setPack(null);
			notify(install ? "語言包安裝失敗，請確認網路及瀏覽器權限，再試一次。" : "無法使用這個語言的裝置端字幕，請選擇其他語言或確認瀏覽器支援。");
		}
	}
	function language(value: string) {
		setLanguage(value);
		void toggle(enabled || !!pack, false, value);
	}
	const [mix] = useState(() => new MediaStream());
	useEffect(() => {
		if (!enabled) return;

		let disposed = false,
			timer = 0;
		function fail() {
			if (!disposed) {
				notify("無法使用裝置端字幕，請確認 Chrome 支援且已安裝所選語言。");
				setEnabled(false);
			}
		}
		if (!Constructor) {
			queueMicrotask(fail);
			return;
		}
		const speech = new Constructor();
		if (!("processLocally" in speech)) {
			queueMicrotask(fail);
			return;
		}
		const ctx = new AudioContext();
		const output = ctx.createMediaStreamDestination();
		const sources = new Map<string, MediaStreamAudioSourceNode>();
		function sync() {
			for (const [id, node] of sources)
				if (!mix.getTrackById(id)) {
					node.disconnect();
					sources.delete(id);
				}
			for (const track of mix.getAudioTracks())
				if (!sources.has(track.id)) {
					const node = ctx.createMediaStreamSource(new MediaStream([track]));
					node.connect(output);
					sources.set(track.id, node);
				}
		}
		sync();
		mix.addEventListener("addtrack", sync);
		speech.lang = lang;
		speech.processLocally = true;
		speech.continuous = true;
		speech.interimResults = true;
		speech.onresult = e => {
			if (!disposed) {
				onResult(e);
				clearTimeout(timer);
				timer = window.setTimeout(() => show(""), 5500);
			}
		};
		speech.onerror = fail;
		speech.onend = () => {
			if (!disposed) setEnabled(false);
		};
		try {
			speech.start(output.stream.getAudioTracks()[0]);
		} catch {
			queueMicrotask(fail);
		}
		return () => {
			disposed = true;
			mix.removeEventListener("addtrack", sync);
			clearTimeout(timer);
			speech.abort();
			output.stream.getTracks().forEach(t => t.stop());
			void ctx.close();
			show("");
		};
	}, [enabled, lang, notify, mix]);
	useEffect(() => {
		if (!enabled) return;
		for (const t of mix.getTracks()) if (!tracks.includes(t)) mix.removeTrack(t);
		for (const t of tracks) if (!mix.getTrackById(t.id)) mix.addTrack(t);
		mix.dispatchEvent(new Event("addtrack"));
	}, [mix, tracks, enabled]);
	return { enabled, toggle, lang, language, line, lines, pack };
}

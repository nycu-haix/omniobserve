import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { finalized, type RecognitionEvent } from "../results";

const options = { langs: ["zh-TW"], processLocally: true };
type LocalSpeech = {
	processLocally: boolean;
	lang: string;
	continuous: boolean;
	onstart: () => void;
	onresult: (event: RecognitionEvent) => void;
	onerror: () => void;
	onend: () => void;
	start: (track: MediaStreamTrack) => void;
	stop: () => void;
	abort: () => void;
};
type Engine = {
	new (): LocalSpeech;
	available?: (request: typeof options) => Promise<string>;
	install?: (request: typeof options) => Promise<boolean>;
};
const browser = window as unknown as { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
type Hold = { source: string; track?: MediaStreamTrack; speech?: LocalSpeech; timeout?: number };

export default function Dictation({ onText }: { onText: (text: string) => void }) {
	const [pack, setPack] = useState("checking");
	const [status, show] = useState("");
	const current = useRef<Hold | null>(null);
	const append = useRef(onText);
	useLayoutEffect(() => {
		append.current = onText;
	}, [onText]);

	const clear = useCallback(() => {
		const hold = current.current;
		current.current = null;
		clearTimeout(hold?.timeout);
		hold?.track?.stop();
		hold?.speech?.abort();
	}, []);
	const cancel = useCallback(() => {
		if (!current.current) return;
		clear();
		show("已停止口述");
	}, [clear]);
	useLayoutEffect(() => {
		let closed = false;
		async function check() {
			try {
				const status = await Recognition?.available?.(options);
				if (!closed) setPack(status === "available" ? "ready" : Recognition?.install && (status === "downloadable" || status === "downloading") ? "download" : "unsupported");
			} catch {
				if (!closed) setPack("unsupported");
			}
		}
		void check();
		window.addEventListener("blur", cancel);
		window.addEventListener("pagehide", cancel);
		document.addEventListener("visibilitychange", cancel);
		return () => {
			closed = true;
			clear();
			window.removeEventListener("blur", cancel);
			window.removeEventListener("pagehide", cancel);
			document.removeEventListener("visibilitychange", cancel);
		};
	}, [clear, cancel]);
	async function install() {
		setPack("installing");
		try {
			if ((await Recognition?.install?.(options)) && (await Recognition?.available?.(options)) === "available") {
				setPack("ready");
				return;
			}
		} catch {
			// Leave consent and retries to the user.
		}
		setPack("failed");
	}
	async function begin(source: string) {
		if (!Recognition || current.current || pack !== "ready") return;
		const hold: Hold = { source };
		current.current = hold;
		show("準備麥克風…");
		let received = false;
		function finish(message: string) {
			if (current.current !== hold) return;
			clear();
			show(message);
		}
		try {
			const speech = new Recognition();
			if (!("processLocally" in speech)) return finish("不支援裝置端辨識，請改用打字。");
			speech.processLocally = true;
			if (!speech.processLocally) return finish("無法啟用裝置端辨識，請改用打字。");
			speech.lang = "zh-TW";
			speech.continuous = true;
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			// Permission may resolve after release, a tab switch, or a new hold.
			if (current.current !== hold) {
				stream.getTracks().forEach(track => track.stop());
				return;
			}
			const [track] = stream.getAudioTracks();
			hold.track = track;
			hold.speech = speech;
			track.onended = () => finish("麥克風已中斷");
			speech.onstart = () => {
				if (current.current === hold && hold.source) show("正在聆聽，放開即停止");
			};
			speech.onresult = event => {
				if (current.current !== hold) return;
				const text = finalized(event).join("");
				if (text) {
					received = true;
					append.current(text);
				}
			};
			speech.onerror = () => finish("無法辨識，請重試或改用打字。");
			speech.onend = () => finish(received ? "文字已加入草稿" : "未辨識到文字，請再試一次。");
			speech.start(track);
		} catch {
			finish("無法口述，請確認裝置端辨識與麥克風權限。");
		}
	}
	function release(source: string) {
		const hold = current.current;
		if (hold?.source !== source) return;
		if (!hold.speech) return cancel();
		hold.source = "";
		show("正在完成辨識…");
		hold.timeout = window.setTimeout(cancel, 2500);
		hold.track?.stop();
		hold.speech.stop();
	}
	if (pack === "unsupported") return <p role="status">瀏覽器不支援裝置端中文辨識，請改用打字。</p>;
	if (pack === "checking" || pack === "installing") return <p role="status">{pack === "checking" ? "確認裝置端辨識…" : "正在安裝繁中語言包…"}</p>;
	if (pack !== "ready")
		return (
			<button type="button" className="obtn" onClick={install}>
				{pack === "failed" ? "安裝失敗，點此重試" : "安裝繁中語言包以口述"}
			</button>
		);
	return (
		<div>
			<button
				type="button"
				className="obtn solid"
				style={{ touchAction: "none", userSelect: "none" }}
				onContextMenu={e => e.preventDefault()}
				onPointerDown={e => {
					if (e.button !== 0 || !e.isPrimary) return;
					e.currentTarget.setPointerCapture(e.pointerId);
					void begin(String(e.pointerId));
				}}
				onPointerUp={e => release(String(e.pointerId))}
				onPointerCancel={cancel}
				onLostPointerCapture={e => release(String(e.pointerId))}
				onKeyDown={e => {
					if (e.key !== " ") return;
					e.preventDefault();
					e.stopPropagation();
					if (!e.repeat) void begin("space");
				}}
				onKeyUp={e => {
					if (e.key === " ") release("space");
				}}
				onBlur={cancel}
			>
				按住口述
			</button>
			<span role="status"> {status || "可按住空白鍵，僅在本機辨識"}</span>
		</div>
	);
}

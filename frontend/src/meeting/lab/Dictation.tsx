import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { startAsr, type AsrIdentity } from "../asr";

type Hold = { source: string; track?: MediaStreamTrack; speech?: ReturnType<typeof startAsr> };

export default function Dictation({ identity, epoch, onText }: { identity: AsrIdentity; epoch: string; onText: (text: string) => void }) {
	const [status, show] = useState("");
	const current = useRef<Hold | null>(null);
	const append = useRef(onText);
	useLayoutEffect(() => {
		append.current = onText;
	}, [onText]);

	const clear = useCallback(() => {
		const hold = current.current;
		current.current = null;
		hold?.track?.stop();
		hold?.speech?.abort();
	}, []);
	const cancel = useCallback(() => {
		if (!current.current) return;
		clear();
		show("已停止口述");
	}, [clear]);
	useLayoutEffect(() => {
		window.addEventListener("blur", cancel);
		window.addEventListener("pagehide", cancel);
		document.addEventListener("visibilitychange", cancel);
		return () => {
			clear();
			window.removeEventListener("blur", cancel);
			window.removeEventListener("pagehide", cancel);
			document.removeEventListener("visibilitychange", cancel);
		};
	}, [clear, cancel]);
	async function begin(source: string) {
		if (current.current) return;
		const hold: Hold = { source };
		current.current = hold;
		show("準備麥克風…");
		function finish(message: string) {
			if (current.current !== hold) return;
			clear();
			show(message);
		}
		const fail = () => finish("伺服器無法辨識，請重試或改用打字。");
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			// Permission may resolve after release, a tab switch, or a new hold.
			if (current.current !== hold) {
				stream.getTracks().forEach(track => track.stop());
				return;
			}
			const [track] = stream.getAudioTracks();
			hold.track = track;
			track.onended = () => finish("麥克風已中斷");
			show("正在連線至辨識伺服器…");
			// Keep the whole utterance private and discard it on cancellation, even after a final segment.
			let text = "";
			hold.speech = startAsr(
				identity,
				{ mode: "dictation", epoch },
				{
					ready() {
						if (current.current === hold && hold.source) show("正在聆聽，放開即停止");
					},
					final(segment) {
						if (current.current === hold) text += segment;
					},
					done() {
						if (current.current !== hold) return;
						if (text) append.current(text);
						finish(text ? "文字已加入草稿" : "未辨識到文字，請再試一次。");
					},
					error: fail
				}
			);
			hold.speech.tracks([track]);
		} catch {
			if (hold.track) fail();
			else finish("無法口述，請確認麥克風權限。");
		}
	}
	function release(source: string) {
		const hold = current.current;
		if (hold?.source !== source) return;
		if (!hold.speech) return cancel();
		hold.source = "";
		show("正在完成辨識…");
		hold.track?.stop();
		hold.speech.finish();
	}
	return (
		<div>
			<p className="o-caption">會議已靜音，其他人聽不到。按住按鈕或空白鍵才會把語音送到 OmniObserve 伺服器，文字只加入私人草稿。</p>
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
				onBlur={() => {
					if (current.current?.source) cancel();
				}}
			>
				按住口述
			</button>
			<span role="status"> {status}</span>
		</div>
	);
}

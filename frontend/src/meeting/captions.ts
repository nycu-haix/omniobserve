import { useEffect, useEffectEvent, useRef, useState } from "react";
import { startAsr, type AsrIdentity } from "./asr";

export function useCaptions({ room, id }: AsrIdentity, tracks: MediaStreamTrack[], notify: (text: string) => void, record: boolean) {
	const [enabled, toggle] = useState(false);
	const [lines, commit] = useState<{ id: string; text: string }[]>([]);
	if (!record && lines.length) commit([]);
	const [line, show] = useState("");
	const stream = useRef<ReturnType<typeof startAsr> | null>(null);
	const save = useEffectEvent((text: string) => {
		if (!record) return;
		const phrase = { id: crypto.randomUUID(), text };
		commit(list => [...list.slice(-199), phrase]);
	});
	useEffect(() => {
		if (!enabled) return;
		let disposed = false,
			timer = 0;
		function display(text: string) {
			if (disposed) return;
			show(text);
			clearTimeout(timer);
			timer = window.setTimeout(() => show(""), 5500);
		}
		function fail() {
			if (disposed) return;
			notify("無法連線至字幕服務，請稍後再開啟字幕。");
			toggle(false);
		}
		try {
			stream.current = startAsr(
				{ room, id },
				{ mode: "captions" },
				{
					ready() {
						if (!disposed) show("");
					},
					partial: display,
					final(text) {
						if (disposed) return;
						display(text);
						save(text);
					},
					done: fail,
					error: fail
				}
			);
		} catch {
			queueMicrotask(fail);
		}
		return () => {
			disposed = true;
			clearTimeout(timer);
			stream.current?.abort();
			stream.current = null;
			show("");
		};
	}, [enabled, room, id, notify]);
	useEffect(() => {
		stream.current?.tracks(tracks);
	}, [tracks, enabled]);
	return { enabled, toggle, line, lines };
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { startAsr, type AsrIdentity, type MeetingInput } from "./asr";
import type { Phrase, Transcript } from "./transcript";

export function useCaptions({ room, id }: AsrIdentity, tracks: MeetingInput[], notify: (text: string) => void, enabled: boolean, disable: () => void, record: boolean) {
	const [lines, commit] = useState<Phrase[]>([]);
	const [partial, show] = useState<Phrase>();
	const [notes, append] = useState<Phrase[]>([]);
	if (!record && notes.length) append([]);
	const stream = useRef<ReturnType<typeof startAsr> | null>(null);
	const recording = useRef(false);
	useLayoutEffect(() => {
		recording.current = record;
	}, [record]);
	useEffect(() => {
		if (!enabled) return;
		let disposed = false;
		function fail() {
			if (disposed) return;
			notify("無法連線至字幕服務，請稍後再開啟字幕。");
			disable();
		}
		try {
			stream.current = startAsr(
				{ room, id },
				{ mode: "captions" },
				{
					ready() {},
					partial(text, segment) {
						show({ id: "partial", text, ...segment });
					},
					final(text, segment) {
						const phrase = { id: crypto.randomUUID(), text, ...segment };
						show(undefined);
						commit(list => [...list, phrase]);
						if (recording.current) append(list => [...list.slice(-199), phrase]);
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
			stream.current?.abort();
			stream.current = null;
			show(undefined);
			commit([]);
		};
	}, [enabled, room, id, notify, disable]);
	useEffect(() => {
		stream.current?.tracks(tracks);
	}, [tracks, enabled]);
	return { lines, partial, notes };
}

type Capture = {
	stream: ReturnType<typeof startAsr>;
	file: Transcript;
	after?: () => void;
};
export function useTranscription(identity: AsrIdentity, tracks: MeetingInput[], save: (file: Transcript) => void, notify: (text: string) => void) {
	const current = useRef<Capture | null>(null);
	const [status, change] = useState<"idle" | "starting" | "active" | "stopping">("idle");
	const [recent, update] = useState<Phrase[]>([]);
	useLayoutEffect(() => {
		if (status === "active") current.current?.stream.tracks(tracks);
	}, [tracks, status]);
	useLayoutEffect(
		() => () => {
			const capture = current.current;
			current.current = null;
			capture?.stream.abort();
			if (capture?.file.lines.length) save({ ...capture.file, interrupted: true });
		},
		[save]
	);
	function start() {
		if (current.current) return;
		const file: Transcript = { started: Date.now(), lines: [], interrupted: false };
		function complete(interrupted: boolean) {
			const capture = current.current;
			if (capture?.file !== file) return;
			current.current = null;
			change("idle");
			update([]);
			if (file.lines.length) save({ ...file, interrupted });
			if (interrupted) notify(file.lines.length ? "轉錄中斷，已保留完成的段落。" : "無法轉錄，請稍後再試。");
			else notify(file.lines.length ? "已停止轉錄，逐字稿已可下載。" : "已停止轉錄，未辨識到發言。");
			capture.after?.();
		}
		try {
			change("starting");
			const stream = startAsr(
				identity,
				{ mode: "transcription" },
				{
					ready() {
						change("active");
					},
					final(text, segment) {
						file.lines.push({ id: crypto.randomUUID(), text, ...segment });
						update(file.lines.slice(-50));
					},
					done: () => complete(false),
					error: () => complete(true)
				}
			);
			current.current = { stream, file };
		} catch {
			change("idle");
			notify("無法啟動轉錄，請確認連線後再試。");
		}
	}
	function stop(after?: () => void) {
		const capture = current.current;
		if (!capture) {
			after?.();
			return;
		}
		if (after) capture.after = after;
		change("stopping");
		capture.stream.finish();
	}
	return { status, recent, start, stop };
}

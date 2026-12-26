import { useCallback, useEffect, useRef, useState } from "react";
import { blurCamera } from "./blur";
export type Kind = "audio" | "video";
export const deviceName = { audio: "麥克風", video: "攝影機", speaker: "喇叭" };
export function useDevices(notify: (msg: string) => void) {
	const live = useRef<Partial<Record<Kind | "screen", MediaStreamTrack>>>({});
	const request = useRef({ audio: 0, video: 0, screen: 0 });
	const [tracks, setTracks] = useState<typeof live.current>({});
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const [selected, setSelected] = useState({ audio: "", video: "", speaker: "" });
	const [errors, setErrors] = useState({ audio: "", video: "" });
	const [warning, warn] = useState<Kind>();
	const [blur, setBlur] = useState(false);
	const [filtered, filter] = useState<MediaStreamTrack>();
	const refresh = useCallback(async () => {
		try {
			const devices = await navigator.mediaDevices.enumerateDevices();
			setDevices(devices);
			const ids = new Set(devices.map(d => d.deviceId));
			setSelected(previous => ({
				audio: ids.has(previous.audio) ? previous.audio : "",
				video: ids.has(previous.video) ? previous.video : "",
				speaker: ids.has(previous.speaker) ? previous.speaker : ""
			}));
		} catch {
			notify("無法列出媒體裝置");
		}
	}, [notify]);
	const stop = useCallback((kind: Kind | "screen") => {
		request.current[kind]++;
		live.current[kind]?.stop();
		delete live.current[kind];
		setTracks({ ...live.current });
		if (kind === "video") {
			setBlur(false);
			filter(undefined);
		}
	}, []);
	const start = useCallback(
		async (kind: Kind, id?: string) => {
			const seq = ++request.current[kind];
			try {
				const selection = id ? { deviceId: { exact: id } } : true;
				const stream = await navigator.mediaDevices.getUserMedia({ [kind]: selection });
				const track = stream.getTracks()[0];
				if (seq !== request.current[kind]) {
					track.stop();
					return;
				}
				live.current[kind]?.stop();
				live.current[kind] = track;
				track.onended = () => {
					if (live.current[kind] === track) {
						stop(kind);
						notify(deviceName[kind] + "已中斷");
					}
				};
				setSelected(s => ({ ...s, [kind]: track.getSettings().deviceId || "" }));
				setTracks({ ...live.current });
				setErrors(e => ({ ...e, [kind]: "" }));
				warn(w => (w === kind ? undefined : w));
				queueMicrotask(refresh);
			} catch (e) {
				if (seq !== request.current[kind]) return;
				const name = deviceName[kind];
				const error = e instanceof DOMException ? e.name : "";
				const message = error === "NotFoundError" ? "找不到" + name : error === "NotAllowedError" ? "未取得" + name + "使用權限" : "無法使用" + name;
				if (live.current[kind]) notify(message);
				else {
					setErrors(v => ({ ...v, [kind]: message }));
					warn(old => (old === "audio" ? old : kind));
				}
			}
		},
		[refresh, stop, notify]
	);
	async function share() {
		if (tracks.screen) {
			stop("screen");
			return;
		}
		const seq = ++request.current.screen;
		try {
			const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
			const [track] = stream.getVideoTracks();
			if (request.current.screen !== seq) {
				track.stop();
				return;
			}
			live.current.screen = track;
			setTracks({ ...live.current });
			track.onended = () => {
				if (live.current.screen === track) stop("screen");
			};
		} catch {
			notify("未分享畫面，請選取要分享的分頁或視窗並允許存取。");
		}
	}
	useEffect(() => {
		const media = navigator.mediaDevices;
		queueMicrotask(refresh);
		media?.addEventListener("devicechange", refresh);
		const counters = request.current,
			active = live.current;
		function release() {
			for (const kind of ["audio", "video", "screen"] as const) {
				counters[kind]++;
				active[kind]?.stop();
				delete active[kind];
			}
		}
		window.addEventListener("pagehide", release);
		return () => {
			media?.removeEventListener("devicechange", refresh);
			window.removeEventListener("pagehide", release);
			release();
		};
	}, [refresh]);
	useEffect(() => {
		if (!tracks.video || !blur) return;
		return blurCamera(tracks.video, filter, () => {
			setBlur(false);
			notify("這部裝置無法套用背景模糊效果");
		});
	}, [tracks.video, blur, notify]);
	function select(kind: Kind | "speaker", id: string) {
		if (kind !== "speaker" && tracks[kind]) void start(kind, id);
		else setSelected(s => ({ ...s, [kind]: id }));
	}
	function toggle(kind: Kind) {
		if (tracks[kind]) stop(kind);
		else void start(kind, selected[kind]);
	}
	return { tracks, camera: blur ? filtered : tracks.video, devices, selected, select, errors, warning, warn, blur, setBlur, start, stop, toggle, share };
}
export type Devices = ReturnType<typeof useDevices>;

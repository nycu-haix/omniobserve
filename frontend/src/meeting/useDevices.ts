import { useCallback, useEffect, useRef, useState } from "react";
import { blurCamera } from "./blur";
import { deviceConstraints, pickPresentation, readQuality, saveQuality, type Quality, type SurfaceControl } from "./quality";
export type Kind = "audio" | "video";
type Source = Kind | "screen" | "screenAudio";
export const deviceName = { audio: "麥克風", video: "攝影機", speaker: "喇叭" };
export function useDevices(notify: (msg: string) => void) {
	const live = useRef<Partial<Record<Source, MediaStreamTrack>>>({});
	const request = useRef({ audio: 0, video: 0, screen: 0 });
	const opening = useRef<Partial<Record<Kind, string>>>({});
	const [quality, change] = useState(readQuality);
	const wanted = useRef(quality);
	const applied = useRef({ send: quality.send, noise: quality.noise });
	const [controller, setController] = useState<SurfaceControl>();
	const reopen = useRef<string | undefined>(undefined);
	const [tabMuted, muteTab] = useState(false);
	const [picking, setPicking] = useState(false);
	const [tracks, setTracks] = useState<typeof live.current>({});
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const [selected, setSelected] = useState({ audio: "", video: "", speaker: "" });
	const [errors, setErrors] = useState({ audio: "", video: "" });
	const [warning, warn] = useState<Kind>();
	const [blur, setBlur] = useState(false);
	const [filtered, filter] = useState<MediaStreamTrack>();
	const update = useCallback((patch: Partial<Quality>) => {
		wanted.current = { ...wanted.current, ...patch };
		change(wanted.current);
		saveQuality(wanted.current);
	}, []);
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
	const stop = useCallback((kind: Source) => {
		if (kind !== "screenAudio") request.current[kind]++;
		if (kind === "audio") reopen.current = undefined;
		if (kind === "screen") {
			setPicking(false);
			setController(undefined);
			live.current.screenAudio?.stop();
			delete live.current.screenAudio;
		} else if (kind !== "screenAudio") delete opening.current[kind];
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
			opening.current[kind] = id || "";
			const target = wanted.current;
			try {
				const stream = await navigator.mediaDevices.getUserMedia(deviceConstraints(kind, id, target));
				const track = stream.getTracks()[0];
				if (seq !== request.current[kind]) {
					track?.stop();
					return;
				}
				if (!track || track.readyState === "ended") throw new Error();
				const settings = track.getSettings();
				if (kind === "audio") {
					applied.current.noise = settings.noiseSuppression ?? target.noise;
					if (applied.current.noise !== target.noise) {
						update({ noise: applied.current.noise });
						notify("這部裝置無法調整降噪功能。");
					}
				} else {
					applied.current.send = target.send;
					if (target.send !== "auto" && settings.height && settings.height < target.send) notify("攝影機目前可提供 " + settings.height + "p 畫質。");
				}
				live.current[kind]?.stop();
				live.current[kind] = track;
				track.onended = () => {
					if (live.current[kind] === track) {
						stop(kind);
						notify(deviceName[kind] + "已中斷");
					}
				};
				setSelected(s => ({ ...s, [kind]: settings.deviceId || "" }));
				setTracks({ ...live.current });
				setErrors(e => ({ ...e, [kind]: "" }));
				warn(w => (w === kind ? undefined : w));
				queueMicrotask(refresh);
			} catch (e) {
				if (seq !== request.current[kind]) return;
				const name = deviceName[kind];
				const error = e instanceof DOMException ? e.name : "";
				const message = error === "NotFoundError" ? "找不到" + name : error === "NotAllowedError" ? "未取得" + name + "使用權限" : "無法使用" + name;
				if (live.current[kind]) {
					update(kind === "video" ? { send: applied.current.send } : { noise: applied.current.noise });
					notify(message + "，已保留原本的設定。");
				} else {
					setErrors(v => ({ ...v, [kind]: message }));
					warn(old => (old === "audio" ? old : kind));
				}
			} finally {
				if (seq === request.current[kind]) delete opening.current[kind];
			}
		},
		[refresh, stop, notify, update]
	);
	// Chrome reuses the live input processing chain even when a second
	// getUserMedia request changes noise suppression. Release both the original
	// and the sender clone first. Any intervening mute or revocation cancels it.
	useEffect(() => {
		const id = reopen.current;
		if (tracks.audio || id === undefined) return;
		reopen.current = undefined;
		void start("audio", id);
	}, [tracks.audio, start]);
	function setQuality(patch: Partial<Quality>) {
		const before = wanted.current;
		update(patch);
		// WebRTC sends clones. Reopen the same device so the new source and
		// sender share constraints, but never turn a muted input back on.
		for (const kind of ["video", "audio"] as const) {
			const key = kind === "video" ? "send" : "noise";
			if (wanted.current[key] === before[key] || (!live.current[kind] && !(kind in opening.current))) continue;
			const id = opening.current[kind] ?? live.current[kind]?.getSettings().deviceId;
			if (kind === "audio" && live.current.audio) {
				stop("audio");
				reopen.current = id ?? "";
			} else void start(kind, id);
		}
		if (live.current.screen) live.current.screen.contentHint = wanted.current.presentation;
	}
	async function present() {
		if (picking) return;
		if (!navigator.mediaDevices?.getDisplayMedia) return notify("這個瀏覽器不支援分享螢幕畫面，請使用電腦版 Chrome。");
		const seq = ++request.current.screen;
		setPicking(true);
		try {
			const { screen, screenAudio, controller } = await pickPresentation();
			if (request.current.screen !== seq) {
				screen.stop();
				screenAudio?.stop();
				return;
			}
			screen.contentHint = wanted.current.presentation;
			setController(controller);
			muteTab(false);
			live.current.screen?.stop();
			live.current.screenAudio?.stop();
			live.current.screen = screen;
			live.current.screenAudio = screenAudio;
			screen.onended = () => {
				if (live.current.screen === screen) stop("screen");
			};
			if (screenAudio)
				screenAudio.onended = () => {
					if (live.current.screenAudio === screenAudio) stop("screenAudio");
				};
			setTracks({ ...live.current });
		} catch (error) {
			if (request.current.screen !== seq) return;
			const message = error instanceof DOMException && error.name === "NotReadableError" ? "無法擷取畫面，請確認系統的螢幕錄製權限。" : "未選取畫面或未獲授權。";
			notify(message + (live.current.screen ? "仍在分享原畫面。" : ""));
		} finally {
			if (request.current.screen === seq) setPicking(false);
		}
	}
	async function share() {
		if (live.current.screen) stop("screen");
		else await present();
	}
	useEffect(() => {
		const media = navigator.mediaDevices;
		queueMicrotask(refresh);
		media?.addEventListener("devicechange", refresh);
		const counters = request.current,
			active = live.current;
		function release() {
			active.screenAudio?.stop();
			delete active.screenAudio;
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
	const capture = { video: tracks.video?.getSettings(), screen: tracks.screen?.getSettings(), audio: tracks.audio?.getSettings() };
	return {
		tracks,
		camera: blur ? filtered : tracks.video,
		devices,
		selected,
		select,
		errors,
		warning,
		warn,
		blur,
		setBlur,
		start,
		stop,
		toggle,
		share,
		present,
		picking,
		controller,
		tabMuted,
		toggleTabAudio: () => muteTab(value => !value),
		quality,
		setQuality,
		capture
	};
}
export type Devices = ReturnType<typeof useDevices>;

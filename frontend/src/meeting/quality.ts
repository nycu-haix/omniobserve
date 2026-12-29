export type SendQuality = "auto" | 1080 | 720 | 360;
export type ReceiveQuality = SendQuality | 0;
export type Quality = {
	send: SendQuality;
	receive: ReceiveQuality;
	noise: boolean;
	presentation: "detail" | "motion";
};

const storageKey = "om-meet-quality";
const defaults: Quality = { send: "auto", receive: "auto", noise: true, presentation: "detail" };

export function readQuality(): Quality {
	try {
		const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
		return {
			send: [1080, 720, 360].includes(saved?.send) ? saved.send : "auto",
			receive: [1080, 720, 360, 0].includes(saved?.receive) ? saved.receive : "auto",
			noise: typeof saved?.noise === "boolean" ? saved.noise : defaults.noise,
			presentation: saved?.presentation === "motion" ? "motion" : defaults.presentation
		};
	} catch {
		return defaults;
	}
}

export function saveQuality(quality: Quality) {
	try {
		localStorage.setItem(storageKey, JSON.stringify(quality));
	} catch {
		// Preferences still apply to this meeting when storage is blocked.
	}
}

export function deviceConstraints(kind: "audio" | "video", id: string | undefined, { send, noise }: Quality): MediaStreamConstraints {
	const deviceId = id ? { exact: id } : undefined;
	if (kind === "audio") return { audio: { deviceId, echoCancellation: true, autoGainControl: true, noiseSuppression: noise } };
	const height = send === "auto" ? 1080 : send;
	const dimension = (ideal: number) => (send === "auto" ? { ideal } : { ideal, max: ideal });
	return { video: { deviceId, width: dimension((height * 16) / 9), height: dimension(height), frameRate: { ideal: 30, max: 30 } } };
}

// Captured Surface Control is available on recent desktop Chromium.
export type SurfaceControl = EventTarget & {
	zoomLevel: number;
	getSupportedZoomLevels(): number[];
	increaseZoomLevel(): Promise<void>;
	decreaseZoomLevel(): Promise<void>;
	resetZoomLevel(): Promise<void>;
};
// The native picker owns consent. Exclude system and window audio even if the browser ignores the hints.
export async function pickPresentation() {
	const Controller = (globalThis as typeof globalThis & { CaptureController?: new () => SurfaceControl }).CaptureController;
	const controller = Controller && new Controller();
	const options = {
		controller,
		video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } },
		audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
		selfBrowserSurface: "exclude",
		systemAudio: "exclude",
		windowAudio: "exclude",
		surfaceSwitching: "include"
	};
	const stream = await navigator.mediaDevices.getDisplayMedia(options);
	const [screen] = stream.getVideoTracks();
	const screenAudio = screen?.getSettings().displaySurface === "browser" ? stream.getAudioTracks().find(track => track.readyState === "live") : undefined;
	for (const track of stream.getTracks()) if (track !== screen && track !== screenAudio) track.stop();
	if (!screen || screen.readyState === "ended") {
		screenAudio?.stop();
		throw new DOMException("Missing screen", "NotReadableError");
	}
	return { screen, screenAudio, controller: screen.getSettings().displaySurface === "browser" && controller?.getSupportedZoomLevels ? controller : undefined };
}

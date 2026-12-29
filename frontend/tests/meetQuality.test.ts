import assert from "node:assert/strict";
import test from "node:test";
import { deviceConstraints, pickPresentation, readQuality, saveQuality, type Quality } from "../src/meeting/quality.ts";

const auto: Quality = { send: "auto", receive: "auto", noise: true, presentation: "detail" };

function restoreGlobal(name: string) {
	const prior = Object.getOwnPropertyDescriptor(globalThis, name);
	return () => {
		if (prior) Object.defineProperty(globalThis, name, prior);
		else Reflect.deleteProperty(globalThis, name);
	};
}

test("request 1080p at 30 fps by default and cap manual camera resolutions without requiring an HD device", () => {
	assert.deepEqual(deviceConstraints("video", undefined, auto), {
		video: { deviceId: undefined, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } }
	});
	for (const send of [1080, 720, 360] as const) {
		const width = (send * 16) / 9;
		assert.deepEqual(deviceConstraints("video", "camera-2", { ...auto, send }), {
			video: { deviceId: { exact: "camera-2" }, width: { ideal: width, max: width }, height: { ideal: send, max: send }, frameRate: { ideal: 30, max: 30 } }
		});
	}
});

test("switching noise suppression does not disable echo cancellation or change the selected input", () => {
	for (const noise of [true, false]) {
		assert.deepEqual(deviceConstraints("audio", "mic-1", { ...auto, noise }), {
			audio: { deviceId: { exact: "mic-1" }, echoCancellation: true, autoGainControl: true, noiseSuppression: noise }
		});
	}
});

test("quality preferences preserve audio-only receive and ignore invalid values and blocked storage", t => {
	t.after(restoreGlobal("localStorage"));
	let saved = "";
	let blocked = false;
	Object.defineProperty(globalThis, "localStorage", {
		configurable: true,
		get() {
			if (blocked) throw new Error("disabled");
			return { getItem: () => saved, setItem: (_: string, value: string) => (saved = value) };
		}
	});
	const preferred: Quality = { send: 720, receive: 0, noise: false, presentation: "motion" };
	saveQuality(preferred);
	assert.deepEqual(readQuality(), preferred);
	saved = '{"send":0,"receive":-1,"noise":"false","presentation":"none"}';
	assert.deepEqual(readQuality(), auto);
	blocked = true;
	assert.deepEqual(readQuality(), auto);
	assert.doesNotThrow(() => saveQuality(preferred));
});

test("only retain audio when the browser confirms a shared tab", async t => {
	t.after(restoreGlobal("navigator"));
	for (const displaySurface of ["browser", "monitor", "window", undefined]) {
		const screen = { readyState: "live", getSettings: () => ({ displaySurface }) };
		const audio = { readyState: "live", stop: () => (audio.readyState = "ended") };
		Object.defineProperty(globalThis, "navigator", {
			configurable: true,
			value: {
				mediaDevices: {
					async getDisplayMedia(options: Record<string, unknown>) {
						assert.deepEqual(options.audio, { echoCancellation: false, noiseSuppression: false, autoGainControl: false });
						assert.equal(options.systemAudio, "exclude");
						assert.equal(options.windowAudio, "exclude");
						assert.equal(options.selfBrowserSurface, "exclude");
						return { getVideoTracks: () => [screen], getAudioTracks: () => [audio], getTracks: () => [screen, audio] };
					}
				}
			}
		});
		const result = await pickPresentation();
		assert.equal(result.screen, screen);
		assert.equal(result.screenAudio, displaySurface === "browser" ? audio : undefined);
		assert.equal(audio.readyState, displaySurface === "browser" ? "live" : "ended");
	}
});

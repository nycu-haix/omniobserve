import { useEffect, useLayoutEffect, useState } from "react";
import { renderCue, type Cue } from "./cues";

type Output = AudioContext & { setSinkId?: (id: string) => Promise<void> };

// Keep playback separate from capture, Jitsi and transcription. No stream destination.
function createPlayer(failure: (message: string) => void) {
	let context: Output | undefined, routed: Promise<void> | undefined;
	let speaker = "",
		enabled = true,
		reactions = true,
		chatOpen = false,
		dictating = false;
	let cleanup = 0;
	const last = new Map<Cue, number>();
	function close() {
		clearTimeout(cleanup);
		last.clear();
		void context?.close().catch(() => {});
		context = undefined;
		routed = undefined;
	}
	async function play(cue?: Cue) {
		if (dictating && cue === "test") return failure("請先結束私人口述，再測試喇叭。");
		if (dictating || (cue !== "test" && !enabled) || (cue === "reaction" && !reactions) || (cue === "chat" && chatOpen && !document.hidden)) return;
		const now = performance.now();
		if (cue) {
			if (now - (last.get(cue) ?? -Infinity) < 800) return;
			last.set(cue, now);
		}
		clearTimeout(cleanup);
		let output: Output | undefined;
		let deadline = 0;
		try {
			output = context ??= new AudioContext();
			if (speaker && !routed) {
				if (!output.setSinkId) throw Error();
				routed = output.setSinkId(speaker);
			}
			await Promise.race([
				Promise.all([routed, output.resume()]),
				new Promise((_, reject) => {
					deadline = window.setTimeout(reject, 1500);
				})
			]);
			if (!cue || output !== context || (cue === "reaction" && !reactions)) return;
			const data = renderCue(cue, output.sampleRate);
			const source = output.createBufferSource();
			source.buffer = output.createBuffer(1, data.length, output.sampleRate);
			source.buffer.copyToChannel(data, 0);
			source.connect(output.destination);
			source.start();
			if (cue === "test" && !enabled) cleanup = window.setTimeout(close, 1000);
		} catch {
			if (output !== context) return;
			close();
			failure("無法播放音效，請確認喇叭和瀏覽器的音訊權限，再按「測試喇叭」。");
		} finally {
			clearTimeout(deadline);
		}
	}
	return {
		close,
		play,
		configure(id: string, on: boolean, emoji: boolean) {
			if (id !== speaker || enabled !== on) close();
			speaker = id;
			enabled = on;
			reactions = emoji;
		},
		panel(chat: boolean, recording: boolean) {
			chatOpen = chat;
			if (recording && !dictating) close();
			dictating = recording;
		},
		begin() {
			// Unlock playback during the join gesture, before the server admits us.
			if (!enabled) return close();
			last.clear();
			void play();
		},
		finish(cue?: Cue) {
			if (!cue || dictating || !enabled) return close();
			last.clear();
			void play(cue);
			cleanup = window.setTimeout(close, 2100);
		}
	};
}
export type Player = ReturnType<typeof createPlayer>;

export function useSounds(speaker: string, notify: (message: string) => void) {
	const [player] = useState(() => createPlayer(notify));
	const [enabled, setEnabled] = useState(() => localStorage.getItem("om-meet-sounds") !== "off");
	const [reactions, setReactions] = useState(() => localStorage.getItem("om-meet-reaction-sound") !== "off");
	useLayoutEffect(() => {
		player.configure(speaker, enabled, reactions);
	}, [player, speaker, enabled, reactions]);
	useEffect(() => {
		window.addEventListener("pagehide", player.close);
		return () => {
			window.removeEventListener("pagehide", player.close);
			player.close();
		};
	}, [player]);
	return {
		player,
		enabled,
		reactions,
		test() {
			notify("");
			void player.play("test");
		},
		toggle(on: boolean) {
			setEnabled(on);
			localStorage.setItem("om-meet-sounds", on ? "on" : "off");
			if (on) {
				player.configure(speaker, on, reactions);
				player.begin();
			}
		},
		toggleReactions(on: boolean) {
			setReactions(on);
			localStorage.setItem("om-meet-reaction-sound", on ? "on" : "off");
		}
	};
}

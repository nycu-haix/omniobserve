import { useEffect, useLayoutEffect, useState } from "react";
import { createReactionGroup, cueFiles, type Cue } from "./cues";

type Output = AudioContext & { setSinkId?: (id: string) => Promise<void> };

// Keep playback separate from capture, Jitsi and transcription. No stream destination.
function createPlayer(failure: (message: string) => void) {
	let context: Output | undefined, routed: Promise<void> | undefined;
	let speaker = "",
		enabled = true,
		reactions = false,
		chatOpen = false,
		dictating = false;
	// A batch belongs to the conversation and survives audio output changes.
	let unread: symbol | undefined;
	let round = 0,
		burst = 0;
	let group = createReactionGroup();
	const decoded = new Map<Cue, Promise<AudioBuffer>>();
	const last = new Map<Cue, number>();
	function buffer(output: AudioContext, cue: Cue) {
		const cached = decoded.get(cue);
		if (cached) return cached;
		const data = fetch("/meet-sounds/" + cueFiles[cue], { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(4000) })
			.then(response => {
				if (!response.ok) throw Error();
				return response.arrayBuffer();
			})
			.then(bytes => output.decodeAudioData(bytes));
		decoded.set(cue, data);
		void data.catch(() => {
			if (decoded.get(cue) === data) decoded.delete(cue);
		});
		return data;
	}
	function cancelBurst() {
		clearTimeout(burst);
		burst = 0;
		group = createReactionGroup();
	}
	function readChat() {
		if (chatOpen && !document.hidden) unread = undefined;
	}

	function resetEvents() {
		round++;
		cancelBurst();
		last.clear();
	}
	function close() {
		resetEvents();
		void context?.close().catch(() => {});
		context = undefined;
		routed = undefined;
	}
	async function play(cue?: Cue, final = false) {
		if (cue === "chat") {
			if (unread || (chatOpen && !document.hidden)) return;
			unread = Symbol();
		}
		const batch = unread;
		if (dictating && cue === "test") return failure("請先結束私人口述，再測試喇叭。");
		const emoji = cue === "reaction" || cue === "burst";
		if (dictating || (cue !== "test" && !enabled) || (emoji && !reactions)) return;
		if (!final && cue === "error") resetEvents();
		const now = performance.now();
		if (cue) {
			const gap = cue === "chat" || cue === "knock" ? 0 : 800;
			if (now - (last.get(cue) ?? -Infinity) < gap) return;
			last.set(cue, now);
		}
		const active = round;
		let output: Output | undefined;
		let deadline = 0;
		try {
			output = context ??= new AudioContext();
			if (speaker && !routed) {
				if (!output.setSinkId) throw Error();
				routed = output.setSinkId(speaker);
			}
			// Error and exit sounds must be ready even if the network disappears.
			if (!cue) for (const key of ["join", "leave", "error"] as const) void buffer(output, key);
			const [audio] = await Promise.race([
				Promise.all([cue && buffer(output, cue), routed, output.resume()]),
				new Promise<never>((_, reject) => {
					deadline = window.setTimeout(reject, 4000);
				})
			]);
			if (!audio || active !== round || output !== context || (emoji && !reactions) || (cue === "chat" && batch !== unread)) return;
			const source = output.createBufferSource();
			source.buffer = audio;
			source.connect(output.destination);
			if (final || (cue === "test" && !enabled))
				source.onended = () => {
					if (active === round && output === context) close();
				};
			source.start();
		} catch {
			if (active !== round || output !== context) return;
			close();
			failure("無法播放音效，請確認喇叭和瀏覽器的音訊權限，再按「測試喇叭」。");
		} finally {
			clearTimeout(deadline);
		}
	}
	return {
		close,
		play,
		readChat,
		reaction(emoji: string, id: string, people: number) {
			if (!enabled || !reactions || dictating) return;
			if (emoji === "🎉") void play("reaction");
			if (group(emoji, id, people, performance.now()) && !burst) {
				burst = window.setTimeout(() => {
					burst = 0;
					void play("burst");
				}, 2200);
			}
		},
		configure(id: string, on: boolean, emoji: boolean) {
			if (id !== speaker || enabled !== on) close();
			if (!emoji) cancelBurst();
			speaker = id;
			enabled = on;
			reactions = emoji;
		},
		panel(chat: boolean, recording: boolean) {
			chatOpen = chat;
			readChat();
			if (recording && !dictating) close();
			dictating = recording;
		},
		begin() {
			// Unlock playback during the join gesture, before the server admits us.
			unread = undefined;
			if (!enabled) return close();
			resetEvents();
			void play();
		},
		finish(cue?: Cue) {
			unread = undefined;
			if (!cue || dictating || !enabled) return close();
			resetEvents();
			void play(cue, true);
		}
	};
}
export type Player = ReturnType<typeof createPlayer>;

export function useSounds(speaker: string, notify: (message: string) => void) {
	const [player] = useState(() => createPlayer(notify));
	const [enabled, setEnabled] = useState(() => localStorage.getItem("om-meet-sounds") !== "off");
	const [reactions, setReactions] = useState(() => localStorage.getItem("om-meet-reaction-sound") === "on");
	useLayoutEffect(() => {
		player.configure(speaker, enabled, reactions);
	}, [player, speaker, enabled, reactions]);
	useEffect(() => {
		window.addEventListener("pagehide", player.close);
		document.addEventListener("visibilitychange", player.readChat);
		return () => {
			window.removeEventListener("pagehide", player.close);
			document.removeEventListener("visibilitychange", player.readChat);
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
				void player.play();
			}
		},
		toggleReactions(on: boolean) {
			setReactions(on);
			localStorage.setItem("om-meet-reaction-sound", on ? "on" : "off");
		}
	};
}

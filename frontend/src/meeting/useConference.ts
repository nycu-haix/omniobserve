import { useEffect, useRef, useState } from "react";
import { connect, type Remote } from "./jitsi";
import { receiverConstraints } from "./receive";
import type { Session } from "./session";
import type { Devices } from "./useDevices";

export function useConference({ state, send }: Session, { tracks, camera, quality, tabMuted, stop }: Devices, notify: (text: string) => void, pin: string) {
	const [attempt, retry] = useState(0);
	const [endpoint, ready] = useState("");
	const [remote, update] = useState<Remote[]>([]);
	const [error, failed] = useState(false);
	const ref = useRef<ReturnType<typeof connect> | null>(null);
	const media = state.media;
	useEffect(() => {
		if (!media) return;
		const call = connect(media, ready, update, () => {
			stop("screen");
			failed(true);
		});
		ref.current = call;
		return () => {
			call.close();
			ref.current = null;
			ready("");
			update([]);
			failed(false);
		};
	}, [media, attempt, stop]);
	const { audio, screen, screenAudio } = tracks;
	const sharing = !!screen;
	// Publishing a tab as a send-only endpoint keeps its audio independent of
	// microphone mute/private dictation and leaves the camera live throughout.
	const slides = useRef<ReturnType<typeof connect> | null>(null);
	const [publisher, publishing] = useState("");
	const [presentation, presenting] = useState("");
	useEffect(() => {
		if (!media || !sharing || !endpoint) return;
		const call = connect(
			media,
			publishing,
			() => {},
			() => {
				stop("screen");
				notify("無法連上分享服務，已停止分享。請再試一次。");
			},
			true
		);
		slides.current = call;
		return () => {
			call.close();
			slides.current = null;
			publishing("");
			presenting("");
		};
	}, [media, sharing, endpoint, stop, notify]);
	useEffect(() => {
		const call = slides.current;
		if (!publisher || !sharing || !call) return;
		let active = true;
		void call.set("video", screen).then(() => {
			if (active && screen.readyState === "live") presenting(publisher);
		});
		call.set("audio", tabMuted ? undefined : screenAudio);
		return () => {
			active = false;
		};
	}, [publisher, sharing, screen, screenAudio, tabMuted, quality.presentation]);
	useEffect(() => {
		if (!endpoint || !media) return;
		ref.current?.set("audio", audio);
		ref.current?.set("video", camera);
		send("media", { endpoint, mic: !!audio, camera: !!camera, presentation: sharing ? presentation : "" });
	}, [endpoint, audio, sharing, presentation, media, camera, send]);
	useEffect(() => {
		if (!endpoint) return;
		const shares = state.people.flatMap(p => (p.presentation ? [p.presentation] : []));
		const cameras = state.people.filter(p => p.camera && p.id !== state.id).length;
		const pinned = state.people.find(p => p.id !== state.id && p.id === pin && p.camera);
		const pinnedScreen = state.people.find(p => "screen:" + p.id === pin);
		ref.current?.receive(receiverConstraints(quality.receive, presentation, shares, cameras, pinned?.endpoint, pinnedScreen?.presentation));
	}, [endpoint, quality.receive, state.people, state.id, presentation, pin]);
	const [speaker, speaking] = useState("");
	const voices = state.people
		.filter(p => p.mic && p.id !== state.id)
		.map(p => p.endpoint)
		.join(",");
	useEffect(() => {
		const microphones = new Set<string>(voices.split(","));
		const sources = remote.filter(t => t.track.kind === "audio" && microphones.has(t.id));
		if (audio) sources.push({ id: endpoint, track: audio });
		if (!sources.length) return;
		const ctx = new AudioContext();
		const inputs = sources.map(({ id, track }) => {
			const analyser = ctx.createAnalyser();
			analyser.fftSize = 512;
			ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
			return { id, analyser };
		});
		const buffer = new Uint8Array(512);
		const interval = setInterval(() => {
			let voice = "",
				level = 8;
			for (const { id, analyser } of inputs) {
				analyser.getByteTimeDomainData(buffer);
				const peak = Math.max(...buffer) - 128;
				if (peak > level) {
					level = peak;
					voice = id;
				}
			}
			speaking(voice);
		}, 240);
		return () => {
			clearInterval(interval);
			void ctx.close();
			speaking("");
		};
	}, [remote, endpoint, audio, voices]);
	async function stats() {
		return Promise.all([ref.current?.stats(), slides.current?.stats()]);
	}
	return { remote, error, speaker, endpoint, presentation, stats, retry: () => retry(n => n + 1) };
}
export type Conference = ReturnType<typeof useConference>;

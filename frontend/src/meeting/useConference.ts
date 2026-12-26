import { useEffect, useRef, useState } from "react";
import { connect, type Remote } from "./jitsi";
import type { Session } from "./session";
import type { Devices } from "./useDevices";

export function useConference({ state, send }: Session, { tracks, camera }: Devices) {
	const [attempt, retry] = useState(0);
	const [endpoint, ready] = useState("");
	const [remote, update] = useState<Remote[]>([]);
	const [error, failed] = useState(false);
	const ref = useRef<ReturnType<typeof connect> | null>(null);
	const media = state.media;
	useEffect(() => {
		if (!media) return;
		const call = connect(media, ready, update, () => failed(true));
		ref.current = call;
		return () => {
			call.close();
			ref.current = null;
			ready("");
			update([]);
			failed(false);
		};
	}, [media, attempt]);
	const audio = tracks.audio,
		video = tracks.screen || camera,
		sharing = !!tracks.screen;
	useEffect(() => {
		if (!endpoint || !media) return;
		ref.current?.set("audio", audio);
		ref.current?.set("video", video, sharing);
		send("media", { endpoint, mic: !!audio, camera: !!camera, sharing });
	}, [endpoint, audio, video, sharing, media, camera, send]);
	const [speaker, speaking] = useState("");
	useEffect(() => {
		const sources = remote.filter(t => t.track.kind === "audio");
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
	}, [remote, endpoint, audio]);
	return { remote, error, speaker, endpoint, retry: () => retry(n => n + 1) };
}
export type Conference = ReturnType<typeof useConference>;

import pcmUrl from "./pcm.worklet.js?url";

import { maxTracks, type SpeakerLabels, SpeakerTracks } from "./speakerTracks";
import type { Segment, Speaker } from "./transcript";
export type MeetingInput = { track: MediaStreamTrack; speaker: Speaker };
export type AsrIdentity = { room: string; id: string; labels?: SpeakerLabels };
type Request = { mode: "captions" | "transcription" } | { mode: "dictation"; epoch: string };
type Events = {
	ready: () => void;
	partial?: (text: string, segment: Segment) => void;
	final: (text: string, segment: Segment) => void;
	done: () => void;
	error: () => void;
};

export function startAsr({ room, id, labels }: AsrIdentity, request: Request, events: Events) {
	const key = sessionStorage.getItem("meet-key:" + room);
	if (!key) throw new Error("Missing meeting access");
	const base = import.meta.env.VITE_WS_BASE_URL || location.origin.replace(/^http/, "ws");
	const ctx = new AudioContext({ sampleRate: 16000 });
	const inputs = new Map<MediaStreamTrack, { node: MediaStreamAudioSourceNode; slot: number; id?: string }>();
	const speakers = new SpeakerTracks(labels);
	const separate = request.mode !== "dictation";
	const slots = separate ? maxTracks : 1;
	let socket: WebSocket, pcm: AudioWorkletNode | undefined;
	let closed = false,
		finishing = false,
		ready = false,
		drained = false;
	const pending: ArrayBuffer[] = [];
	let timeout = window.setTimeout(fail, 12000);

	function disconnect() {
		for (const source of inputs.values()) source.node.disconnect();
		inputs.clear();
		pcm?.disconnect();
		if (pcm) pcm.port.onmessage = null;
		if (ctx.state !== "closed") void ctx.close();
	}
	function abort() {
		if (closed) return;
		closed = true;
		clearTimeout(timeout);
		window.removeEventListener("pagehide", abort);
		disconnect();
		socket?.close();
	}
	function fail() {
		if (closed) return;
		abort();
		events.error();
	}
	function flush() {
		if (!ready || closed) return;
		if (socket.readyState !== WebSocket.OPEN || (!drained && socket.bufferedAmount > 96000 * Math.max(inputs.size, 1))) return fail();
		for (const frame of pending) socket.send(frame);
		pending.length = 0;
		if (drained) socket.send(JSON.stringify({ type: "stop" }));
	}
	function tracks(next: (MeetingInput | MediaStreamTrack)[]) {
		if (closed || finishing) return;
		try {
			for (const [track, source] of inputs)
				if (!next.some(t => ("track" in t ? t.track === track && t.speaker.id === source.id : t === track))) {
					source.node.disconnect();
					inputs.delete(track);
				}
			for (const input of next) {
				const { track, speaker } = "track" in input ? input : { track: input, speaker: undefined };
				if (!inputs.has(track) && track.readyState === "live") {
					const source = ctx.createMediaStreamSource(new MediaStream([track]));
					if (separate !== !!speaker) throw new Error("Missing speech source");
					const slot = speaker ? speakers.input(speaker) : 0;
					inputs.set(track, { node: source, slot, id: speaker?.id });
					if (pcm) source.connect(pcm, 0, slot);
				}
			}
		} catch {
			fail();
		}
	}
	function finish() {
		if (closed || finishing) return;
		finishing = true;
		clearTimeout(timeout);
		timeout = window.setTimeout(fail, 25000);
		if (pcm) pcm.port.postMessage("flush");
		else {
			drained = true;
			disconnect();
			flush();
		}
	}
	async function open() {
		socket = new WebSocket(base.replace(/\/$/, "") + "/ws/meet/" + encodeURIComponent(room) + "/asr");
		socket.onopen = () => {
			if (!closed) socket.send(JSON.stringify({ key, id, ...request, separate }));
		};
		socket.onclose = socket.onerror = fail;
		socket.onmessage = e => {
			if (closed) return;
			try {
				const msg = JSON.parse(e.data);
				if (msg.type === "ready") {
					if (separate && msg.separate !== true) return fail();
					ready = true;
					flush();
					if (pcm && !finishing && !closed) {
						clearTimeout(timeout);
						events.ready();
					}
				} else if (msg.type === "partial") events.partial?.(msg.text, separate ? speakers.segment(msg.slot, msg.startFrame) : { at: Date.now() });
				else if (msg.type === "final") events.final(msg.text, separate ? speakers.segment(msg.slot, msg.startFrame) : { at: Date.now() });
				else if (msg.type === "done" && finishing) {
					abort();
					events.done();
				} else fail();
			} catch {
				fail();
			}
		};
		await Promise.all([ctx.resume(), ctx.audioWorklet.addModule(pcmUrl)]);
		if (closed || finishing) return;
		pcm = new AudioWorkletNode(ctx, "meet-pcm", { processorOptions: { separate }, numberOfInputs: slots, channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] });
		pcm.onprocessorerror = fail;
		pcm.port.onmessage = ({ data }) => {
			if (closed || drained) return;
			if (data === null) {
				drained = true;
				disconnect();
			} else if (pending.length >= 46) return fail();
			else {
				if (separate) speakers.tick(Date.now());
				pending.push(data);
			}
			flush();
		};
		for (const { node, slot } of inputs.values()) node.connect(pcm, 0, slot);
		pcm.connect(ctx.destination);
		if (ready) {
			clearTimeout(timeout);
			events.ready();
		}
	}
	window.addEventListener("pagehide", abort);
	void open().catch(fail);
	return { tracks, finish, abort };
}

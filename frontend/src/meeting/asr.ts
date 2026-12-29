import pcmUrl from "./pcm.worklet.js?url";

import { SpeakerHistory, type Phrase, type Speaker } from "./transcript";
export type MeetingInput = { track: MediaStreamTrack; speaker: Speaker };
type Segment = Pick<Phrase, "at" | "speaker">;
export type AsrIdentity = { room: string; id: string };
type Request = { mode: "captions" | "transcription" } | { mode: "dictation"; epoch: string };
type Events = {
	ready: () => void;
	partial?: (text: string, segment: Segment) => void;
	final: (text: string, segment: Segment) => void;
	done: () => void;
	error: () => void;
};

export function startAsr({ room, id }: AsrIdentity, request: Request, events: Events) {
	const key = sessionStorage.getItem("meet-key:" + room);
	if (!key) throw new Error("Missing meeting access");
	const base = import.meta.env.VITE_WS_BASE_URL || location.origin.replace(/^http/, "ws");
	const ctx = new AudioContext({ sampleRate: 16000 });
	const inputs = new Map<MediaStreamTrack, { node: MediaStreamAudioSourceNode; slot: number }>();
	const history = new SpeakerHistory();
	// Never reassign a slot to another participant while PCM is in flight.
	// Beyond the named inputs, mix into a final, unlabelled input.
	const speakers: Speaker[] = [];
	const slots = request.mode === "dictation" ? 1 : 32;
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
		if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 96000) return fail();
		for (const frame of pending) socket.send(frame);
		pending.length = 0;
		if (drained) socket.send(JSON.stringify({ type: "stop" }));
	}
	function tracks(next: (MeetingInput | MediaStreamTrack)[]) {
		if (closed || finishing) return;
		try {
			for (const [track, source] of inputs)
				if (!next.some(t => ("track" in t ? t.track : t) === track)) {
					source.node.disconnect();
					inputs.delete(track);
				}
			for (const input of next) {
				const { track, speaker } = "track" in input ? input : { track: input, speaker: undefined };
				if (!inputs.has(track) && track.readyState === "live") {
					const source = ctx.createMediaStreamSource(new MediaStream([track]));
					let slot = slots - 1;
					if (speaker) {
						const existing = speakers.findIndex(p => p.id === speaker.id);
						if (existing >= 0) slot = existing;
						else if (speakers.length < slots - 1) slot = speakers.push(speaker) - 1;
					}
					inputs.set(track, { node: source, slot });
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
			if (!closed) socket.send(JSON.stringify({ key, id, ...request }));
		};
		socket.onclose = socket.onerror = fail;
		socket.onmessage = e => {
			if (closed) return;
			try {
				const msg = JSON.parse(e.data);
				if (msg.type === "ready") {
					ready = true;
					flush();
					if (pcm && !finishing && !closed) {
						clearTimeout(timeout);
						events.ready();
					}
				} else if (msg.type === "partial") events.partial?.(msg.text, history.lookup(msg.startFrame, msg.endFrame));
				else if (msg.type === "final") events.final(msg.text, history.lookup(msg.startFrame, msg.endFrame));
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
		pcm = new AudioWorkletNode(ctx, "meet-pcm", { numberOfInputs: slots, channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] });
		pcm.onprocessorerror = fail;
		pcm.port.onmessage = ({ data }) => {
			if (closed || drained) return;
			if (data === null) {
				drained = true;
				disconnect();
			} else if (pending.length >= 46) return fail();
			else {
				history.add(
					Date.now(),
					data.active.map((i: number) => speakers[i])
				);
				// Anonymous source numbers let the decoder end a sentence when the
				// speaker changes. Silence, overlap and dictation stay plain PCM.
				if (data.active.length === 1 && speakers[data.active[0]]) {
					const packet = new Uint8Array(data.frame.byteLength + 2);
					packet.set(new Uint8Array(data.frame));
					packet[data.frame.byteLength] = data.active[0] + 1;
					pending.push(packet.buffer);
				} else pending.push(data.frame);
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

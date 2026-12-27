import pcmUrl from "./pcm.worklet.js?url";

export type AsrIdentity = { room: string; id: string };
type Request = { mode: "captions" } | { mode: "dictation"; epoch: string };
type Events = {
	ready: () => void;
	partial?: (text: string) => void;
	final: (text: string) => void;
	done: () => void;
	error: () => void;
};

export function startAsr({ room, id }: AsrIdentity, request: Request, events: Events) {
	const key = sessionStorage.getItem("meet-key:" + room);
	if (!key) throw new Error("Missing meeting access");
	const base = import.meta.env.VITE_WS_BASE_URL || location.origin.replace(/^http/, "ws");
	const ctx = new AudioContext({ sampleRate: 16000 });
	const inputs = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
	let socket: WebSocket, pcm: AudioWorkletNode | undefined;
	let closed = false,
		finishing = false,
		ready = false,
		drained = false;
	const pending: ArrayBuffer[] = [];
	let timeout = window.setTimeout(fail, 12000);

	function disconnect() {
		for (const source of inputs.values()) source.disconnect();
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
	function tracks(next: MediaStreamTrack[]) {
		if (closed || finishing) return;
		try {
			for (const [track, source] of inputs)
				if (!next.includes(track)) {
					source.disconnect();
					inputs.delete(track);
				}
			for (const track of next)
				if (!inputs.has(track) && track.readyState === "live") {
					const source = ctx.createMediaStreamSource(new MediaStream([track]));
					inputs.set(track, source);
					if (pcm) source.connect(pcm);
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
				} else if (msg.type === "partial") events.partial?.(msg.text);
				else if (msg.type === "final") events.final(msg.text);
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
		pcm = new AudioWorkletNode(ctx, "meet-pcm", { channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] });
		pcm.onprocessorerror = fail;
		pcm.port.onmessage = ({ data }) => {
			if (closed || drained) return;
			if (data === null) {
				drained = true;
				disconnect();
			} else if (pending.length >= 46) return fail();
			else pending.push(data);
			flush();
		};
		for (const source of inputs.values()) source.connect(pcm);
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

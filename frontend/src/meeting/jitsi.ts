import { leaveConference, type MeetingTransport } from "./leave";
import { receiverConstraints } from "./receive";
// The deployed Jitsi server supplies its matching lib-jitsi-meet build.
type Kind = "audio" | "video";
interface Track {
	isLocal(): boolean;
	getType(): Kind;
	getParticipantId(): string;
	getTrack(): MediaStreamTrack;
	dispose(): Promise<void>;
}
interface Conference extends MeetingTransport {
	on(event: string, callback: (track: Track) => void): void;
	setReceiverConstraints(settings: ReturnType<typeof receiverConstraints>): void;
	setDesktopSharingFrameRate(fps: number): boolean;
	setAudioSubscriptionMode(settings: { mode: "None" }): void;
	join(): void;
	myUserId(): string;
	addTrack(t: Track): Promise<void>;
	removeTrack(t: Track): Promise<void>;
	replaceTrack(a: Track, b: Track): Promise<void>;
}
interface Connection {
	addEventListener(name: string, callback: () => void): void;
	initJitsiConference(room: string, options: object): Conference;
	connect(): void;
	disconnect(): void;
}
interface SDK {
	init(options: object): void;
	logLevels: { ERROR: string };
	setLogLevel(level: string): void;
	events: { conference: Record<string, string>; connection: Record<string, string> };
	JitsiConnection: new (app: null, token: null, options: object) => Connection;
	createLocalTracksFromMediaStreams(sources: object[]): Track[];
}
const base = new URL(import.meta.env.VITE_JITSI_BASE_URL || "https://meet.omni.observe.tw");
let loading: Promise<SDK> | undefined;
export function script(url: string) {
	return new Promise<void>((resolve, reject) => {
		const el = document.createElement("script");
		el.src = url;
		el.onload = () => resolve();
		el.onerror = () => reject(new Error("無法載入會議元件"));
		document.head.append(el);
	});
}
async function load() {
	await script(new URL("/libs/lib-jitsi-meet.min.js", base).href);
	const sdk = (window as unknown as { JitsiMeetJS: SDK }).JitsiMeetJS;
	sdk.init({ disableAudioLevels: true });
	sdk.setLogLevel(sdk.logLevels.ERROR);
	return sdk;
}

export type Remote = { id: string; track: MediaStreamTrack };
export function connect(media: string, joined: (id: string) => void, changed: (tracks: Remote[]) => void, failed: () => void, desktop = false) {
	let conn: Connection | undefined,
		room: Conference | undefined,
		sdk: SDK | undefined,
		closed = false,
		ready = false;
	const local = new Map<Kind, { source: MediaStreamTrack; track: Track; clone: MediaStreamTrack }>();
	const remote = new Map<Track, Remote>();
	const wanted: Partial<Record<Kind, MediaStreamTrack>> = {};
	let chain = Promise.resolve();
	const fail = (error?: unknown) => {
		if (error instanceof Error) console.error("Meeting media", error.message);
		if (!closed) failed();
	};
	const timeout = setTimeout(fail, 20000);
	async function start() {
		loading ??= load().catch(error => {
			loading = undefined;
			throw error;
		});
		const lib = await loading;
		if (closed) return;
		sdk = lib;
		const connection = new lib.JitsiConnection(null, null, {
			hosts: { domain: "meet.jitsi", muc: "muc.meet.jitsi" },
			serviceUrl: base.href.replace(/^http/, "ws").replace(/\/$/, "") + "/xmpp-websocket",
			clientNode: "http://jitsi.org/jitsimeet"
		});
		conn = connection;
		const { conference: c, connection: events } = lib.events;
		connection.addEventListener(events.CONNECTION_FAILED, fail);
		connection.addEventListener(events.CONNECTION_DISCONNECTED, fail);
		connection.addEventListener(events.CONNECTION_ESTABLISHED, () => {
			if (closed) return;
			const call = connection.initJitsiConference("control" + media, {
				p2p: { enabled: false },
				openBridgeChannel: "websocket",
				disableSimulcast: false,
				videoQuality: {
					av1: { maxBitratesVideo: { fullHd: 3000000, ssHigh: 4500000 } },
					vp9: { maxBitratesVideo: { fullHd: 3500000, ssHigh: 4500000 } },
					vp8: { maxBitratesVideo: { ssHigh: 5000000 } }
				}
			});
			call.setReceiverConstraints(receiverConstraints(desktop ? 0 : "auto"));
			if (desktop) {
				call.setDesktopSharingFrameRate(30);
				call.on(c.DATA_CHANNEL_OPENED, () => {
					if (!closed) call.setAudioSubscriptionMode({ mode: "None" });
				});
			}
			room = call;
			call.on(c.CONFERENCE_FAILED, fail);
			call.on(c.CONFERENCE_JOINED, () => {
				if (closed) {
					void leaveConference(call).catch(() => {});
					return;
				}
				clearTimeout(timeout);
				ready = true;
				joined(call.myUserId());
			});
			call.on(c.TRACK_ADDED, t => {
				if (desktop || t.isLocal() || closed) return;
				remote.set(t, { id: t.getParticipantId(), track: t.getTrack() });
				changed([...remote.values()]);
			});
			call.on(c.TRACK_REMOVED, t => {
				if (!closed && remote.delete(t)) changed([...remote.values()]);
			});
			call.join();
		});
		connection.connect();
	}
	void start().catch(fail);
	function set(kind: Kind, source?: MediaStreamTrack) {
		// Jitsi owns clones. Stop them synchronously even while its signalling queue drains.
		wanted[kind] = source;
		const current = local.get(kind);
		if (current && current.source !== source) current.clone.stop();
		chain = chain
			.then(async () => {
				if (!ready || closed || !room || !sdk || wanted[kind] !== source) return;
				const old = local.get(kind);
				if (old?.source === source && old?.clone.readyState === "live") {
					if (desktop && source) old.clone.contentHint = source.contentHint;
					return;
				}
				if (source?.readyState === "live") {
					const clone = source.clone();
					const type = desktop ? "desktop" : "camera";
					try {
						if (desktop) clone.contentHint = source.contentHint;
						const { width, height } = clone.getSettings();
						const [track] = sdk.createLocalTracksFromMediaStreams([
							{
								constraints: { width: { ideal: width }, height: { ideal: height } },
								stream: new MediaStream([clone]),
								mediaType: kind,
								sourceType: kind === "audio" ? "mic" : type,
								videoType: kind === "video" ? type : undefined
							}
						]);
						if (!track) throw new Error("Missing media track");
						local.set(kind, { source, clone, track });
						if (old) await room.replaceTrack(old.track, track);
						else await room.addTrack(track);
					} catch (error) {
						clone.stop();
						throw error;
					}
				} else if (old) {
					local.delete(kind);
					await room.removeTrack(old.track);
				}
				if (old) await old.track.dispose();
			})
			.catch(fail);
		return chain;
	}
	function close() {
		if (closed) return;
		window.removeEventListener("pagehide", close);
		closed = true;
		clearTimeout(timeout);
		for (const item of local.values()) item.clone.stop();
		void (async () => {
			try {
				await chain;
				if (room) await leaveConference(room);
			} finally {
				conn?.disconnect();
				for (const item of local.values()) await item.track.dispose();
			}
		})().catch(() => {});
	}
	window.addEventListener("pagehide", close);
	return {
		set,
		close,
		receive: (constraints: ReturnType<typeof receiverConstraints>) => room?.setReceiverConstraints(constraints),
		stats: () => (room?.getActivePeerConnection?.()?.peerconnection as RTCPeerConnection | undefined)?.getStats()
	};
}

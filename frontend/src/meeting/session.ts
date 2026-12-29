import { useCallback, useEffect, useRef, useState } from "react";
import { roomCue, type RoomSnapshot } from "./cues";
import type { Lab } from "./lab/types";
import type { Player } from "./useSounds";
export interface Person {
	id: string;
	name: string;
	endpoint: string;
	mic: boolean;
	camera: boolean;
	sharing: boolean;
	presentation: string;
	hand: number;
}
export type Flags = "chat" | "share" | "reactions" | "open" | "mic" | "camera";
export type Features = { notes: boolean; shareIdeas: boolean; transcript: boolean };
export interface State {
	features?: Features;
	lab?: Lab;
	status: "loading" | "lobby" | "waiting" | "in" | "ended" | "left" | "removed" | "denied" | "invalid" | "offline";
	id: string;
	host?: string;
	transcribing?: boolean;
	room?: string;
	count: number;
	canJoin: boolean;
	people: Person[];
	waiting?: Person[];
	media?: string;
	permissions: Record<Flags, boolean>;
}
export interface Message {
	at: number;
	type: string;
	id: string;
	name: string;
	text: string;
	time: string;
	key: number;
}
export type Send = (type: string, data?: object) => boolean;
const initial: State = { status: "loading", id: "", count: 0, canJoin: false, people: [], permissions: { chat: true, share: true, reactions: true, open: false, mic: true, camera: true } };
export const setup = location.pathname.split("/")[2] === "setup";
const roomCode = () => location.pathname.split("/")[setup ? 3 : 2] || "new";
const path = roomCode();
// A host tab has no opener. Consume its room-only capability before loading any third-party script.
if (!setup && path !== "new" && location.hash.startsWith("#host=")) {
	const key = location.hash.slice(6);
	history.replaceState(null, "", location.pathname);
	if (/^[0-9a-f-]{36}$/.test(key)) sessionStorage.setItem("meet-key:" + path, key);
}
const url = (code: string) => location.origin + "/meet/" + code;
export function useSession(notify: (text: string) => void, stop: (kind: "screen" | "audio" | "video") => void, player: Player) {
	const socket = useRef<WebSocket | null>(null);
	const [state, setState] = useState(initial);
	const [code, setCode] = useState(path);
	const [name, setName] = useState(() => sessionStorage.getItem("meet-name:" + path) || "");
	const [messages, chat] = useState<Message[]>([]);
	const [reactions, react] = useState<Message[]>([]);
	const [round, again] = useState(0);

	const send: Send = useCallback(
		(type, data = {}) => {
			if (socket.current?.readyState !== WebSocket.OPEN) {
				notify("連線中斷，請稍後再試");
				return false;
			}
			socket.current.send(JSON.stringify({ type, ...data }));
			return true;
		},
		[notify]
	);
	useEffect(() => {
		let room = roomCode();
		let previous: RoomSnapshot = initial;
		function update(next: State) {
			const cue = roomCue(previous, next);
			if (!["in", "lobby", "waiting", "offline"].includes(next.status)) player.finish(cue);
			else if (cue) void player.play(cue);
			const { status, id, host, people, waiting } = next;
			previous = { status, id, host, people, waiting };
			setState(next);
		}
		const key = sessionStorage.getItem((setup ? "meet-owner:" : "meet-key:") + room) || crypto.randomUUID();
		const hostKey = setup ? sessionStorage.getItem("meet-key:" + room) || crypto.randomUUID() : undefined;
		let closed = false,
			retry = 0,
			timer = 0,
			joined = "",
			serial = 0;
		function open() {
			const base = import.meta.env.VITE_WS_BASE_URL || location.origin.replace(/^http/, "ws");
			const ws = new WebSocket(base.replace(/\/$/, "") + "/ws/meet/" + encodeURIComponent(room));
			socket.current = ws;
			ws.onopen = () => ws.send(JSON.stringify({ key, setup, hostKey }));
			ws.onmessage = event => {
				if (closed) return;
				const msg = JSON.parse(event.data);
				if (msg.type === "state") {
					if (msg.room) {
						room = msg.room;
						setCode(room);
						history.replaceState(null, "", setup ? "/meet/setup/" + room : url(room));
						if (setup) sessionStorage.setItem("meet-owner:" + room, key);
						sessionStorage.setItem("meet-key:" + room, hostKey || key);
						if (joined && msg.status === "lobby") send("join", { name: joined });
					}
					if (msg.status === "waiting") joined = sessionStorage.getItem("meet-name:" + room) || "";
					if (msg.status === "in") {
						joined = msg.people.find((p: Person) => p.id === msg.id).name;
						if (msg.host !== msg.id) {
							if (!msg.permissions.share) stop("screen");
							if (!msg.permissions.mic) stop("audio");
							if (!msg.permissions.camera) stop("video");
						}
					}
					if (["removed", "denied", "ended", "invalid"].includes(msg.status)) {
						closed = true;
						chat([]);
						react([]);
						ws.close();
					}
					retry = 0;

					update({ ...initial, ...msg });
				} else if (msg.type === "labError") {
					notify(msg.text);
				} else if (msg.type === "mute") {
					stop("audio");
					notify("主辦人已將你的麥克風靜音");
					void player.play("mute");
				} else {
					const m = { ...msg, at: Date.now(), time: new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" }), key: ++serial };
					if (msg.type === "chat") {
						if (previous.status === "in" && msg.id !== previous.id && msg.id !== "anonymous") void player.play("chat");
						chat(list => [...list.slice(-499), m]);
					}
					if (msg.type === "reactions") {
						player.reaction(msg.text, msg.id, previous.people.length);
						react(list => [...list.slice(-12), m]);
						window.setTimeout(() => react(list => list.filter(x => x !== m)), 4000);
					}
				}
			};
			ws.onclose = () => {
				if (closed) return;

				update({ ...initial, status: "offline" });
				if (retry++ < 6) timer = window.setTimeout(open, Math.min(6000, 800 * retry));
				else player.close();
			};
		}
		function dispose() {
			closed = true;
			clearTimeout(timer);
			socket.current?.close();
		}
		const start = setTimeout(open, 0);
		function restore(event: PageTransitionEvent) {
			if (event.persisted) location.reload();
		}
		window.addEventListener("pageshow", restore);
		window.addEventListener("pagehide", dispose);
		return () => {
			clearTimeout(start);
			window.removeEventListener("pageshow", restore);
			dispose();
			window.removeEventListener("pagehide", dispose);
		};
	}, [round, notify, send, stop, player]);
	function leave() {
		if (socket.current) {
			socket.current.onclose = null;
			socket.current.onmessage = null;
		}
		send("leave");
		socket.current?.close();
		chat([]);
		react([]);
		const next: State = { ...initial, status: "left" };
		player.finish(roomCue(state, next));
		setState(next);
	}
	function join() {
		const clean = name.trim();
		if (!clean) return;
		sessionStorage.setItem("meet-name:" + code, clean);
		if (send("join", { name: clean })) player.begin();
	}
	function rejoin() {
		setState(initial);
		chat([]);
		react([]);
		again(r => r + 1);
	}
	return { state, player, code, link: url(code), name, setName, messages, reactions, send, leave, join, rejoin };
}
export type Session = ReturnType<typeof useSession>;

import { useEffect, useRef, useState } from "react";
import type { State } from "../session";
import { defaults, example } from "./config";
import { makeSignal } from "./logic";
import type { Entry, Idea, LabConfig } from "./types";

export const roles = ["以安", "小夏", "阿哲", "小森"];
function seedCards(options: string[]): Idea[] {
	if (JSON.stringify(options) !== JSON.stringify(example)) return [];
	return ["下雨也能成行，大家不用臨時改計畫。", "離捷運很近，不開車的同學也方便。", "走步道不用門票，可以把預算留給午餐。", "最近天氣不穩，海邊可能風太大。"].map((text, i) => ({
		text,
		id: crypto.randomUUID(),
		option: [1, 1, 0, 2][i],
		direction: i === 3 ? "down" : "up",
		basis: i === 1 ? "access" : i === 2 ? "cost" : "risk",
		worth: true,
		spoken: false,
		pin: false
	}));
}
type Scene = { cards: Idea[]; states: State[] };
const base = (import.meta.env.VITE_WS_BASE_URL || location.origin.replace(/^http/, "ws")).replace(/\/$/, "");
export function useDemo() {
	const [scene, set] = useState<Scene>();
	const [messages, receive] = useState<Entry[]>([]);
	const [error, fail] = useState("");
	const [notice, warn] = useState("");
	const sockets = useRef<WebSocket[]>([]);
	useEffect(() => {
		let done = false,
			epoch = "",
			joined = false;
		const members: State[] = [];
		const guests = new Set<string>();
		let cards: Idea[] = [];
		const hostKey = crypto.randomUUID();
		const socketsHere: WebSocket[] = [];
		sockets.current = socketsHere;
		const cleanup = () => {
			done = true;
			if (socketsHere[0]?.readyState === WebSocket.OPEN) socketsHere[0].send(JSON.stringify({ type: "end" }));
			socketsHere.forEach(ws => ws.close());
		};
		function stop() {
			if (done) return;
			cleanup();
			fail("試玩連線已中斷，請重新開始。");
		}
		function connect(code: string, i: number) {
			const ws = new WebSocket(base + "/ws/meet/" + code);
			socketsHere[i] = ws;
			const owner = i === roles.length;
			const send = (type: string, data = {}) => ws.send(JSON.stringify({ type, ...data }));
			ws.onclose = stop;
			ws.onopen = () => send("hello", { key: i === 0 ? hostKey : crypto.randomUUID(), setup: owner, hostKey: owner ? hostKey : undefined });
			ws.onmessage = e => {
				if (done) return;
				const m = JSON.parse(e.data);
				if (m.type === "labError") {
					warn(m.text);
					return;
				}
				if (m.type === "chat" && i === 0) {
					const time = new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit" });
					receive(entries => [...entries.slice(-49), { name: m.name, text: m.text, time, at: Date.now() }]);
					return;
				}
				if (m.type !== "state") return;
				if (["invalid", "denied", "ended", "removed"].includes(m.status)) {
					stop();
					return;
				}
				if (owner) {
					if (m.room) {
						send("labConfig", { config: defaults });
						connect(m.room, 0);
					}
					return;
				}
				if (m.room) {
					guests.add(m.id);
					send("join", { name: roles[i] });
				}
				if (m.status !== "in") return;
				if (i === 0 && !joined) {
					joined = true;
					for (let j = 1; j < roles.length; j++) connect(code, j);
				}
				if (i === 0) for (const p of m.waiting ?? []) if (guests.has(p.id)) send("admit", { id: p.id });
				members[i] = m;
				if (!m.lab || roles.some((_, j) => members[j]?.lab?.epoch !== m.lab.epoch)) return;
				if (epoch !== m.lab.epoch) {
					epoch = m.lab.epoch;
					cards = seedCards(m.lab.config.options);
					cards.forEach((card, j) => {
						const sendLab = (action: string, data: object) => socketsHere[j].send(JSON.stringify({ type: "lab", epoch, action, ...data }));
						const tags = makeSignal(card);
						if (tags && m.lab.config.cue !== "off") sendLab("signal", tags);
					});
				}
				set({ cards, states: [...members] });
			};
		}
		const start = window.setTimeout(() => connect("new", roles.length), 0);
		const timeout = window.setTimeout(() => {
			if (!epoch) stop();
		}, 15000);
		const restore = (e: PageTransitionEvent) => {
			if (e.persisted) location.reload();
		};
		window.addEventListener("pagehide", cleanup);
		window.addEventListener("pageshow", restore);
		return () => {
			clearTimeout(start);
			clearTimeout(timeout);
			window.removeEventListener("pagehide", cleanup);
			window.removeEventListener("pageshow", restore);
			cleanup();
		};
	}, []);
	function send(i: number, type: string, data: object = {}) {
		const ws = sockets.current[i];
		if (ws?.readyState !== WebSocket.OPEN) {
			warn("尚未連線");
			return false;
		}
		ws.send(JSON.stringify({ type, ...data }));
		return true;
	}
	function apply(config: LabConfig | null) {
		if (config) send(roles.length, "labConfig", { config });
	}
	return { scene, messages, send, apply, error, notice, warn };
}

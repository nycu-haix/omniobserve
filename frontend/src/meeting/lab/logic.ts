import { basisLabels, directionLabels } from "./config.ts";
import type { Entry, Idea, Lab, Sent, Signal } from "./types";

export function statement(idea: Pick<Idea, "direction" | "option">, options: string[]) {
	return `${idea.direction ? directionLabels[idea.direction] : "討論"}「${options[idea.option]}」`;
}
export function rehearsal(idea: Idea, options: string[]) {
	const reason = idea.text.trim().replace(/[。！？]+$/, "");
	return `我想${statement(idea, options)}。${reason ? reason + "。" : ""}大家怎麼看${idea.basis === "other" ? "這個方向" : basisLabels[idea.basis] + "這一點"}？`;
}
export function matchLabel(s: Signal) {
	return ({ same: "方向相同，理由類別也相同", different: "方向相同，考量不同", mixed: "方向相同，有多種考量", unknown: "方向相同，理由尚未分類" } as const)[s.kind ?? "unknown"];
}
// New consent requests take precedence over existing matches on the same note.
export function noteHint(signal: Signal | undefined, visibleMatch: Signal | undefined) {
	if (signal?.pending) return "要互看比對結果嗎？";
	if (visibleMatch) return matchLabel(visibleMatch);
	return signal?.grants?.length ? "等待對方允許" : "";
}
export function canShow(lab: Lab, s: Signal, idle: boolean) {
	if (lab.config.cue === "off" || !s.matched) return false;
	switch (lab.config.delivery) {
		case "manual":
			return false;
		case "topic":
			return s.option === lab.focus;
		case "idle":
			return idle;
		default:
			return true;
	}
}
export function feedback(s: Sent) {
	const who = (n: number) => (s.direct ? "對方" : n + " 人");
	const labels = [s.hear && who(s.hear) + "想聽", s.agree && who(s.agree) + "同意", s.offer && who(s.offer) + "願意代提"].filter(Boolean);
	return labels.join(" · ") || (s.active ? "等待回覆…" : "尚未收到回覆");
}
export function makeSignal({ id, option, direction, basis }: Idea) {
	return direction ? { id, option, direction, basis } : null;
}

export function recap(lab: Lab, messages: Entry[], now: number) {
	const { options, decision } = lab.config;
	const name = options[lab.focus];
	const board =
		decision === "budget" ? `「${name}」分得 ${lab.budget[lab.focus]} 點` : decision === "rank" ? `「${name}」排在第 ${lab.order.indexOf(lab.focus) + 1} 順位` : `首選是「${options[lab.order[0]]}」`;
	return {
		focus: lab.focus,
		name,
		board: (lab.final ? "定案" : "暫定") + " · " + board,
		quotes: messages
			.filter(m => m.at > now - 120000 && m.at <= now)
			.slice(-3)
			.map(m => (m.text.length > 65 ? m.text.slice(0, 65) + "…" : m.text))
	};
}

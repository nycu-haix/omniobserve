import type { Basis, Direction, LabConfig } from "./types";

export const example = ["戶外健行", "美術館", "海邊野餐", "室內球場"];
export const defaults: LabConfig = { options: example, cue: "auto", delivery: "now", decision: "choose", poke: true, seconds: 10, poll: true, anonymous: true };
export const basisLabels: Record<Basis, string> = { access: "參與便利", time: "時間", cost: "費用", risk: "風險", other: "未分類" };
export const directionLabels: Record<Direction, string> = { up: "優先考慮", down: "降低順位" };
export const variants = [
	["私人整理", "不比對，也不詢問其他人。", { cue: "off", poke: false, poll: false, anonymous: false }],
	["相似提示", "比對相同選項與方向，顯示理由類別是否相近。", { cue: "auto", poke: false, poll: false, anonymous: false }],
	["逐次授權", "發現可能相近時，雙方允許才送出線索。", { cue: "ask", poke: false, poll: false, anonymous: false }],
	["主動詢問", "只送出確認過的問題。兩人通話可辨識身分。", { cue: "off", poke: true, poll: false, anonymous: false }],
	["完整體驗", "同時開啟比對、試探、投票與匿名文字。", { cue: "auto", poke: true, poll: true, anonymous: true }]
] as const;
export function optionsFrom(text: string) {
	const lines = text
		.split("\n")
		.map(x => x.trim())
		.filter(Boolean);
	return lines.length >= 2 && lines.length <= 8 && new Set(lines).size === lines.length && lines.every(x => x.length <= 24) ? lines : null;
}

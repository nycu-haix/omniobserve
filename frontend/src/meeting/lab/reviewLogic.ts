import type { Idea, LabConfig, LabEvent } from "./types";

export function spokenSummary(ideas: Pick<Idea, "worth" | "spoken">[]) {
	const worth = ideas.filter(i => i.worth);
	const spoken = worth.filter(i => i.spoken).length;
	return { total: ideas.length, worth: worth.length, spoken, ratio: worth.length ? spoken / worth.length : null };
}

const confidence = { 1: "1　很沒把握", 2: "2", 3: "3", 4: "4", 5: "5　很有把握" };
export const prompts = {
	before: ["回想剛有想法時，你有多大把握開口？", confidence],
	now: ["現在有多大把握開口？", confidence],
	factor: [
		"什麼最影響你說出或保留想法？",
		{ timing: "發言時機", readiness: "想法還在整理", power: "角色或地位差異", pressure: "他人可能的反應", overlap: "別人已經說了", littleNeed: "沒有發言需要", other: "其他或不確定" }
	],
	channel: ["當時你最希望如何處理？", { self: "自己開口", named: "具名留言", anonymous: "匿名留言", proxy: "請人轉述", private: "先保留", unsure: "看情況" }],
	value: [
		"你最在意表達方式的哪一面？",
		{ impact: "對決策的影響", ownership: "自己掌握怎麼說", credit: "讓別人知道我的貢獻", belonging: "參與感與歸屬感", pressure: "發言的壓力", other: "其他或沒有偏好" }
	],
	help: [
		"如果重來，什麼可能有幫助？",
		{ none: "不用額外協助", pause: "多一點時間", notes: "私下整理", invitation: "有人邀我說", similarity: "知道有人想法相近", interest: "知道有人想聽", other: "其他或不確定" }
	]
} as const;

export type Reflection = Partial<Record<keyof typeof prompts, string>>;

const codes = new Map([
	["儲存想法", "save"],
	["編輯想法", "edit"],
	["刪除想法", "delete"],
	["加入比對", "match"],
	["撤回比對", "withdraw"],
	["允許釋出", "release"],
	["保留", "hold"],
	["撤回這次允許", "revoke"],
	["看到相似提示", "cue"],
	["延後", "defer"],
	["略過", "skip"],
	["分享理由", "reason"],
	["匿名試探", "poke"],
	["收到試探", "receive"],
	["回應試探", "respond"],
	["舉手", "hand"],
	["本人已說出", "spoken"],
	["撤銷說出", "undoSpoken"],
	["具名文字", "namedChat"],
	["匿名文字", "anonymousChat"],
	["準備發言", "prepare"],
	["調整意願", "willingness"],
	["送出投票", "vote"]
]);

export function elapsed(events: LabEvent[], event: LabEvent) {
	return Math.max(0, Math.floor((event.at - events[0].at) / 1000));
}

export function reviewData(ideas: Idea[], events: LabEvent[], config: LabConfig, reflection: Reflection) {
	const { cue, delivery, decision, poll, anonymous, poke, seconds } = config;
	// Only experiment settings and fixed codes can leave this view. No note or event payloads.
	const answers = Object.keys(prompts).flatMap(key => {
		const field = key as keyof typeof prompts;
		const value = reflection[field];
		return value && Object.hasOwn(prompts[field][1], value) ? [[field, value]] : [];
	});
	return {
		condition: { cue, delivery, decision, poll, anonymous, poke, seconds },
		selfReport: spokenSummary(ideas),
		answers: Object.fromEntries(answers),
		timeline: events.map(e => ({ seconds: elapsed(events, e), event: codes.get(e.type) ?? "other" }))
	};
}

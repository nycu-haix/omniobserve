// Scripted scenario for the /prototype demo mode. Nothing here talks to the backend:
// every line, private note and "AI" interpretation is written in advance.

export type PersonId = "bohan" | "yijun" | "ziqing" | "yuxiang";
export type Condition = "A" | "B" | "C";

export interface Person {
	id: PersonId;
	name: string;
	initial: string;
	/** Role this person plays in the walkthrough, shown in the viewpoint switcher. */
	role: string;
	color: string;
}

export const PEOPLE: Record<PersonId, Person> = {
	bohan: { id: "bohan", name: "柏翰", initial: "柏", role: "當前發言者", color: "#3b6fd4" },
	yijun: { id: "yijun", name: "怡君", initial: "怡", role: "被詢問的人 ②", color: "#b0568f" },
	ziqing: { id: "ziqing", name: "子晴", initial: "子", role: "被詢問的人 ①", color: "#2f8f7a" },
	yuxiang: { id: "yuxiang", name: "宇翔", initial: "宇", role: "意見發送者", color: "#b9772e" }
};

export const PERSON_ORDER: PersonId[] = ["bohan", "yijun", "ziqing", "yuxiang"];

export const SENDER: PersonId = "yuxiang";
export const SPEAKER: PersonId = "bohan";

export const PROPOSAL_IDS = {
	basketball: "p-basketball",
	museum: "p-museum",
	beach: "p-beach"
} as const;

export const MEETING_TITLE = "社團活動討論";

export type IntroItem =
	| {
			kind: "say";
			speakerId: PersonId;
			text: string;
			proposal?: { id: string; title: string };
			reason?: { proposalId: string; stance: "support" | "oppose"; text: string };
	  }
	| {
			kind: "note";
			personId: PersonId;
			text: string;
			proposal: { id: string; title: string };
			reason: { stance: "support" | "oppose"; text: string };
	  };

export const INTRO: IntroItem[] = [
	{
		kind: "say",
		speakerId: "bohan",
		text: "這學期的社團活動，我提議大家一起去打籃球，場地我可以借。",
		proposal: { id: PROPOSAL_IDS.basketball, title: "週六下午打籃球" },
		reason: { proposalId: PROPOSAL_IDS.basketball, stance: "support", text: "場地好借，大家都能上場" }
	},
	{
		kind: "say",
		speakerId: "yijun",
		text: "好啊，而且體育館週六免費，不用另外花錢。",
		reason: { proposalId: PROPOSAL_IDS.basketball, stance: "support", text: "體育館週六免費，不用花錢" }
	},
	{
		kind: "note",
		personId: "ziqing",
		text: "其實我不太想打球，比較想去海邊走走。",
		proposal: { id: PROPOSAL_IDS.beach, title: "去海邊走走" },
		reason: { stance: "support", text: "想到戶外放鬆，不想流汗比賽" }
	},
	{ kind: "say", speakerId: "ziqing", text: "嗯…我都可以。" },
	{ kind: "say", speakerId: "bohan", text: "那就這樣，週六下午打籃球，我等等去借場地？" }
];

export const SENDER_NOTE = {
	text: "我其實比較想去美術館，下週有新展，可是看起來好像已經決定了。",
	proposal: { id: PROPOSAL_IDS.museum, title: "去美術館看新展" },
	reason: { stance: "support" as const, text: "下週有新展，想安排靜態一點的活動" }
};

export const LINES = {
	speakerInvite: "等一下，定案之前，有沒有人有其他想法？都可以提。",
	senderShare: "我想提另一個：下週美術館有新展，要不要去看展？",
	beachShare: "既然這樣…我其實比較想去海邊走走。",
	voicedWithSupport: "我想提一個：要不要考慮去美術館？下週有新展，我自己也滿想去的。",
	voicedOnBehalf: "我幫忙提一個想法：有人想去美術館看展，下週有新展。大家覺得呢？"
};

export type PollVote = "curious" | "other-idea" | "keep-current";

export const POLL_VOTE_LABEL: Record<PollVote, string> = {
	curious: "想聽聽看",
	"other-idea": "我也有別的想法",
	"keep-current": "維持目前方向"
};

/** What each simulated participant does when the presenter is not playing them. */
export const DEFAULTS = {
	pollVotes: { yijun: "curious", ziqing: "other-idea" } as Partial<Record<PersonId, PollVote>>,
	askOrder: ["ziqing", "yijun"] as PersonId[],
	askResponses: {
		ziqing: { supports: false, action: "keep" },
		yijun: { supports: true, action: "bring" }
	} as Partial<Record<PersonId, { supports: boolean; action: "bring" | "keep" }>>,
	checkIn: { bohan: "agree", yijun: "agree", ziqing: "other", yuxiang: "other" } as Record<PersonId, "agree" | "other">
};

// Pure state machine behind the scripted /prototype demo. It has no timers, no DOM and
// no network: the page feeds it actions (from clicks or from the scripted defaults) and
// renders whatever a given participant is allowed to see.

import { DEFAULTS, INTRO, LINES, PERSON_ORDER, PROPOSAL_IDS, SENDER, SENDER_NOTE, SPEAKER, type Condition, type PersonId, type PollVote } from "./scenario.ts";

export type Stance = "support" | "oppose";

export interface Proposal {
	id: string;
	title: string;
	ownerId: PersonId;
	visibility: "public" | "private";
	/** How the proposal reached the group: by its owner, anonymously, or voiced by someone else. */
	surfacedAs: "owner" | "anonymous" | "voiced";
	voicedBy?: PersonId;
	voicedWithSupport?: boolean;
}

export interface Reason {
	id: string;
	proposalId: string;
	stance: Stance;
	text: string;
	authorId: PersonId;
	visibility: "public" | "private";
}

export interface TranscriptLine {
	id: string;
	speakerId: PersonId;
	text: string;
}

export interface PrivateNote {
	id: string;
	personId: PersonId;
	text: string;
	/** Short description of how the note was filed, e.g. 新提案「去美術館看新展」. */
	filedAs: string;
	/** `kept` = someone else's idea the AI asked about and this person parked for later. */
	origin?: "own" | "kept";
}

export interface SimilarCue {
	id: string;
	to: PersonId;
	kind: "different-proposal";
	/** Only the sender's cue offers to start a poke. */
	canPoke: boolean;
	status: "pending" | "poke" | "keep" | "dismissed";
}

export interface Notice {
	id: string;
	to: PersonId | "all";
	tone: "private" | "group";
	text: string;
}

export type ShareChoice = "share" | "wait";

/** What the sender is told after a quick poll: a quality, never a number. */
export type PollOutcome = "interest" | "no-interest" | "no-response";

export type Poke =
	| { kind: "A"; stage: "speaker-notified" | "invited" | "declined" | "done"; shareDecisions: Partial<Record<PersonId, ShareChoice>> }
	| {
			kind: "B";
			stage: "collecting" | "closed";
			recipients: PersonId[];
			/** Kept only to derive `outcome`; never shown to anyone, not even as a count. */
			votes: Partial<Record<PersonId, PollVote>>;
			outcome?: PollOutcome;
			senderDecision?: ShareChoice;
	  }
	| {
			kind: "C";
			stage: "asking" | "voiced" | "exhausted";
			order: PersonId[];
			index: number;
			responses: Partial<Record<PersonId, { supports: boolean; action: "bring" | "keep" }>>;
	  };

export interface CheckIn {
	round: number;
	stage: "open" | "closed";
	summary: string;
	responses: Partial<Record<PersonId, "agree" | "other">>;
}

export interface DemoState {
	condition: Condition;
	pollWindowSec: number;
	checkInIntervalSec: number;
	introIndex: number;
	speakerId: PersonId | null;
	transcript: TranscriptLine[];
	proposals: Proposal[];
	reasons: Reason[];
	notes: PrivateNote[];
	cues: SimilarCue[];
	poke: Poke | null;
	checkIn: CheckIn | null;
	notices: Notice[];
	seq: number;
}

export type NoteRelation = { kind: "new"; proposalId: string; title: string } | { kind: Stance; proposalId: string };

export type Action =
	| { type: "introStep" }
	| { type: "privateNote"; personId: PersonId; text: string; relation: NoteRelation; reasonText: string }
	| { type: "sendSimilarCues" }
	| { type: "cueResponse"; personId: PersonId; choice: "poke" | "keep" | "dismissed" }
	| { type: "startPoke" }
	| { type: "speakerInvite"; choice: "invite" | "later" }
	| { type: "shareProposal"; personId: PersonId; choice: ShareChoice }
	| { type: "pollVote"; personId: PersonId; vote: PollVote }
	| { type: "closePoll" }
	| { type: "askResponse"; personId: PersonId; supports: boolean; action: "bring" | "keep" }
	| { type: "openCheckIn" }
	| { type: "checkInResponse"; personId: PersonId; choice: "agree" | "other" }
	| { type: "closeCheckIn" }
	| { type: "setCondition"; condition: Condition }
	| { type: "setPollWindow"; seconds: number }
	| { type: "setCheckInInterval"; seconds: number };

export interface Beat {
	id: string;
	actor: PersonId | "ai";
	/** Presenter-facing description of what happens next. */
	label: string;
	action: Action;
	delayMs: number;
	/** The viewer makes this decision themselves when they are the actor. */
	interactive: boolean;
	/** Runs on its own clock even when autoplay is paused (the poll window). */
	timed?: boolean;
}

export type StageId = "intro" | "private-input" | "similar-cue" | "poke" | "check-in";

export const STAGES: { id: StageId; label: string }[] = [
	{ id: "intro", label: "開場" },
	{ id: "private-input", label: "私下想法" },
	{ id: "similar-cue", label: "Similar cue" },
	{ id: "poke", label: "Poking" },
	{ id: "check-in", label: "定期小結" }
];

export function createInitialState(condition: Condition = "A", settings?: { pollWindowSec?: number; checkInIntervalSec?: number }): DemoState {
	return {
		condition,
		pollWindowSec: settings?.pollWindowSec ?? 5,
		checkInIntervalSec: settings?.checkInIntervalSec ?? 20,
		introIndex: 0,
		speakerId: null,
		transcript: [],
		proposals: [],
		reasons: [],
		notes: [],
		cues: [],
		poke: null,
		checkIn: null,
		notices: [],
		seq: 0
	};
}

function nextId(state: DemoState, prefix: string): [string, number] {
	const seq = state.seq + 1;
	return [`${prefix}-${seq}`, seq];
}

function say(state: DemoState, speakerId: PersonId, text: string): DemoState {
	const [id, seq] = nextId(state, "line");
	return { ...state, seq, speakerId, transcript: [...state.transcript, { id, speakerId, text }] };
}

function notify(state: DemoState, to: Notice["to"], tone: Notice["tone"], text: string): DemoState {
	const [id, seq] = nextId(state, "notice");
	return { ...state, seq, notices: [...state.notices, { id, to, tone, text }] };
}

function addReason(state: DemoState, reason: Omit<Reason, "id">): DemoState {
	const [id, seq] = nextId(state, "reason");
	return { ...state, seq, reasons: [...state.reasons, { ...reason, id }] };
}

function findProposal(state: DemoState, id: string) {
	return state.proposals.find(proposal => proposal.id === id);
}

function publish(state: DemoState, proposalId: string, patch: Pick<Proposal, "surfacedAs"> & Partial<Pick<Proposal, "voicedBy" | "voicedWithSupport">>): DemoState {
	return {
		...state,
		proposals: state.proposals.map(proposal => (proposal.id === proposalId ? { ...proposal, ...patch, visibility: "public" } : proposal)),
		// The owner's reasons travel with the proposal once it is out in the open.
		reasons: state.reasons.map(reason => (reason.proposalId === proposalId ? { ...reason, visibility: "public" } : reason))
	};
}

/** People who still hold a proposal the group has not seen. */
export function holdersOfPrivateProposals(state: DemoState): PersonId[] {
	return PERSON_ORDER.filter(personId => state.proposals.some(proposal => proposal.ownerId === personId && proposal.visibility === "private"));
}

function privateProposalOf(state: DemoState, personId: PersonId) {
	return state.proposals.find(proposal => proposal.ownerId === personId && proposal.visibility === "private");
}

function buildCheckInSummary(state: DemoState): string {
	const current = findProposal(state, PROPOSAL_IDS.basketball);
	const others = state.proposals.filter(proposal => proposal.visibility === "public" && proposal.id !== PROPOSAL_IDS.basketball);
	const direction = current ? `目前討論的方向是「${current.title}」。` : "目前還沒有明確的方向。";
	if (others.length === 0) {
		return direction;
	}
	return `${direction}另外也有人提出${others.map(proposal => `「${proposal.title}」`).join("、")}，還沒有充分討論。`;
}

export function reduce(state: DemoState, action: Action): DemoState {
	switch (action.type) {
		case "introStep": {
			const item = INTRO[state.introIndex];
			if (!item) {
				return state;
			}
			let next: DemoState = { ...state, introIndex: state.introIndex + 1 };
			if (item.kind === "say") {
				next = say(next, item.speakerId, item.text);
				if (item.proposal) {
					next = { ...next, proposals: [...next.proposals, { ...item.proposal, ownerId: item.speakerId, visibility: "public", surfacedAs: "owner" }] };
				}
				if (item.reason) {
					next = addReason(next, { ...item.reason, authorId: item.speakerId, visibility: "public" });
				}
				return next;
			}
			return reduce(next, {
				type: "privateNote",
				personId: item.personId,
				text: item.text,
				relation: { kind: "new", proposalId: item.proposal.id, title: item.proposal.title },
				reasonText: item.reason.text
			});
		}
		case "privateNote": {
			const { personId, relation } = action;
			const text = action.text.trim();
			if (!text) {
				return state;
			}
			let next = state;
			let filedAs: string;
			if (relation.kind === "new") {
				if (findProposal(next, relation.proposalId)) {
					return state;
				}
				next = { ...next, proposals: [...next.proposals, { id: relation.proposalId, title: relation.title, ownerId: personId, visibility: "private", surfacedAs: "owner" }] };
				next = addReason(next, { proposalId: relation.proposalId, stance: "support", text: action.reasonText, authorId: personId, visibility: "private" });
				filedAs = `新提案「${relation.title}」`;
			} else {
				const target = findProposal(next, relation.proposalId);
				if (!target) {
					return state;
				}
				next = addReason(next, { proposalId: relation.proposalId, stance: relation.kind, text: action.reasonText, authorId: personId, visibility: "private" });
				filedAs = `${relation.kind === "support" ? "支持" : "反對"}「${target.title}」的理由`;
			}
			const [id, seq] = nextId(next, "note");
			return { ...next, seq, notes: [...next.notes, { id, personId, text, filedAs }] };
		}
		case "sendSimilarCues": {
			if (state.cues.length > 0) {
				return state;
			}
			const holders = holdersOfPrivateProposals(state);
			if (holders.length < 2) {
				return state;
			}
			let next = state;
			const cues: SimilarCue[] = [];
			for (const personId of holders) {
				const [id, seq] = nextId(next, "cue");
				next = { ...next, seq };
				cues.push({ id, to: personId, kind: "different-proposal", canPoke: personId === SENDER, status: "pending" });
			}
			return { ...next, cues };
		}
		case "cueResponse": {
			const cue = state.cues.find(candidate => candidate.to === action.personId && candidate.status === "pending");
			if (!cue) {
				return state;
			}
			const choice = cue.canPoke ? action.choice : action.choice === "poke" ? "dismissed" : action.choice;
			let next: DemoState = { ...state, cues: state.cues.map(candidate => (candidate.id === cue.id ? { ...candidate, status: choice } : candidate)) };
			if (choice === "keep") {
				next = notify(next, action.personId, "private", "已先留在你的筆記裡。下次小結時 AI 會再問一次。");
			}
			return next;
		}
		case "startPoke": {
			if (state.poke) {
				return state;
			}
			if (state.condition === "A") {
				const next: DemoState = { ...state, poke: { kind: "A", stage: "speaker-notified", shareDecisions: {} } };
				return notify(next, SENDER, "private", "已匿名提醒目前的發言者「有人有不同想法」。不會顯示你是誰，也不會顯示人數。");
			}
			if (state.condition === "B") {
				const recipients = PERSON_ORDER.filter(personId => personId !== SENDER && personId !== SPEAKER);
				const next: DemoState = { ...state, poke: { kind: "B", stage: "collecting", recipients, votes: {} } };
				return notify(next, SENDER, "private", `已把你的提案匿名發給還沒發言的人，${state.pollWindowSec} 秒內收回反應。結果只會告訴你有沒有人有興趣。`);
			}
			const next: DemoState = { ...state, poke: { kind: "C", stage: "asking", order: DEFAULTS.askOrder, index: 0, responses: {} } };
			return notify(next, SENDER, "private", "AI 正在私下逐一詢問可能有興趣的人。對方不會知道是你提的。");
		}
		case "speakerInvite": {
			if (state.poke?.kind !== "A" || state.poke.stage !== "speaker-notified") {
				return state;
			}
			if (action.choice === "later") {
				const next: DemoState = { ...state, poke: { ...state.poke, stage: "declined" } };
				return notify(next, SENDER, "private", "發言者選擇稍後再問。你的想法還在筆記裡，下次小結會再確認一次。");
			}
			return say({ ...state, poke: { ...state.poke, stage: "invited" } }, SPEAKER, LINES.speakerInvite);
		}
		case "shareProposal": {
			if (state.poke?.kind === "B") {
				// After the poll the sender alone decides, knowing only that someone was interested.
				if (state.poke.stage !== "closed" || state.poke.outcome !== "interest" || state.poke.senderDecision || action.personId !== SENDER) {
					return state;
				}
				let next: DemoState = { ...state, poke: { ...state.poke, senderDecision: action.choice } };
				if (action.choice === "share") {
					next = publish(next, PROPOSAL_IDS.museum, { surfacedAs: "owner" });
					return say(next, SENDER, LINES.senderShare);
				}
				return notify(next, SENDER, "private", "已先留在你的筆記裡。下次小結時 AI 會再問一次。");
			}
			if (state.poke?.kind !== "A" || state.poke.stage !== "invited" || state.poke.shareDecisions[action.personId]) {
				return state;
			}
			const proposal = privateProposalOf(state, action.personId);
			if (!proposal) {
				return state;
			}
			const shareDecisions = { ...state.poke.shareDecisions, [action.personId]: action.choice };
			let next: DemoState = { ...state, poke: { ...state.poke, shareDecisions } };
			if (action.choice === "share") {
				next = publish(next, proposal.id, { surfacedAs: "owner" });
				next = say(next, action.personId, action.personId === SENDER ? LINES.senderShare : LINES.beachShare);
			}
			const waiting = holdersOfPrivateProposals(next).filter(personId => !shareDecisions[personId]);
			if (waiting.length === 0 && next.poke?.kind === "A") {
				next = { ...next, poke: { ...next.poke, stage: "done" } };
			}
			return next;
		}
		case "pollVote": {
			if (state.poke?.kind !== "B" || state.poke.stage !== "collecting" || !state.poke.recipients.includes(action.personId)) {
				return state;
			}
			return { ...state, poke: { ...state.poke, votes: { ...state.poke.votes, [action.personId]: action.vote } } };
		}
		case "closePoll": {
			if (state.poke?.kind !== "B" || state.poke.stage !== "collecting") {
				return state;
			}
			// Only a qualitative outcome leaves the poll. Nobody, the sender included, learns how
			// many people answered or what each of them chose, and the speaker learns nothing.
			const votes = Object.values(state.poke.votes);
			const outcome: PollOutcome = votes.includes("curious") ? "interest" : votes.length > 0 ? "no-interest" : "no-response";
			const next: DemoState = { ...state, poke: { ...state.poke, stage: "closed", outcome } };
			if (outcome === "interest") {
				return next;
			}
			return notify(
				next,
				SENDER,
				"private",
				outcome === "no-interest" ? "這次沒有人表示想聽，想法先留在你的筆記。下次小結會再確認一次。" : "這次沒有收到回應，想法先留在你的筆記。下次小結會再確認一次。"
			);
		}
		case "askResponse": {
			if (state.poke?.kind !== "C" || state.poke.stage !== "asking" || state.poke.order[state.poke.index] !== action.personId) {
				return state;
			}
			const responses = { ...state.poke.responses, [action.personId]: { supports: action.supports, action: action.action } };
			if (action.action === "bring") {
				let next: DemoState = { ...state, poke: { ...state.poke, responses, stage: "voiced" } };
				next = publish(next, PROPOSAL_IDS.museum, { surfacedAs: "voiced", voicedBy: action.personId, voicedWithSupport: action.supports });
				next = say(next, action.personId, action.supports ? LINES.voicedWithSupport : LINES.voicedOnBehalf);
				return notify(next, SENDER, "private", action.supports ? "有人支持你的點子，而且正在幫你說出來。" : "有人願意幫你把點子說出來（對方沒有表示自己支持與否）。");
			}
			// "Keep it in the note" is literal: the idea is filed in this person's own private notes.
			const [noteId, noteSeq] = nextId(state, "note");
			const museumTitle = findProposal(state, PROPOSAL_IDS.museum)?.title ?? "";
			const keptNote: PrivateNote = {
				id: noteId,
				personId: action.personId,
				text: `AI 問過你的想法：「${museumTitle}」`,
				filedAs: `先留在筆記 · 你${action.supports ? "支持這個點子" : "不一定支持"}`,
				origin: "kept"
			};
			const kept = { seq: noteSeq, notes: [...state.notes, keptNote] };
			const index = state.poke.index + 1;
			if (index >= state.poke.order.length) {
				const next: DemoState = { ...state, ...kept, poke: { ...state.poke, responses, index, stage: "exhausted" } };
				return notify(next, SENDER, "private", "目前沒有人選擇現在提出。你的想法還在筆記裡，下次小結會再確認一次。");
			}
			return { ...state, ...kept, poke: { ...state.poke, responses, index } };
		}
		case "openCheckIn": {
			if (state.checkIn?.stage === "open") {
				return state;
			}
			return { ...state, checkIn: { round: (state.checkIn?.round ?? 0) + 1, stage: "open", summary: buildCheckInSummary(state), responses: {} } };
		}
		case "checkInResponse": {
			if (state.checkIn?.stage !== "open" || state.checkIn.responses[action.personId]) {
				return state;
			}
			return { ...state, checkIn: { ...state.checkIn, responses: { ...state.checkIn.responses, [action.personId]: action.choice } } };
		}
		case "closeCheckIn": {
			if (state.checkIn?.stage !== "open") {
				return state;
			}
			const next: DemoState = { ...state, checkIn: { ...state.checkIn, stage: "closed" } };
			const hasOther = Object.values(state.checkIn.responses).includes("other");
			return notify(next, "all", "group", hasOther ? "小結結果：還有人有其他想法，建議先別定案，邀請其他提案。" : "小結結果：大家都同意目前的方向。");
		}
		case "setCondition": {
			if (state.condition === action.condition) {
				return state;
			}
			const settings = { pollWindowSec: state.pollWindowSec, checkInIntervalSec: state.checkInIntervalSec };
			if (!state.poke) {
				return { ...state, condition: action.condition };
			}
			// The poke already ran under another condition: replay up to the start of the poke.
			return fastForward(createInitialState(action.condition, settings), "poke");
		}
		case "setPollWindow":
			return { ...state, pollWindowSec: action.seconds };
		case "setCheckInInterval":
			return { ...state, checkInIntervalSec: action.seconds };
	}
}

function isPokeSettled(poke: Poke): boolean {
	switch (poke.kind) {
		case "A":
			return poke.stage === "declined" || poke.stage === "done";
		case "B":
			return poke.stage === "closed" && (poke.outcome !== "interest" || !!poke.senderDecision);
		case "C":
			return poke.stage === "voiced" || poke.stage === "exhausted";
	}
}

const SPEECH_MS = 2800;
const DECISION_MS = 2400;
const AI_MS = 1400;
const POLL_VOTE_MS = 1300;

/**
 * The next scripted thing to happen. `viewer` only matters for the quick poll, where the
 * person at the keyboard answers (or not) inside the window instead of being scripted.
 */
export function nextBeat(state: DemoState, viewer: PersonId | null = null): Beat | null {
	if (state.introIndex < INTRO.length) {
		const item = INTRO[state.introIndex];
		const actor = item.kind === "say" ? item.speakerId : item.personId;
		const label = item.kind === "say" ? "發言" : "私下把想法告訴 AI（其他人看不到）";
		return { id: `intro-${state.introIndex}`, actor, label, action: { type: "introStep" }, delayMs: state.introIndex === 0 ? 1200 : SPEECH_MS, interactive: false };
	}

	if (!findProposal(state, PROPOSAL_IDS.museum)) {
		return {
			id: "sender-note",
			actor: SENDER,
			label: "私下把想法告訴 AI",
			action: {
				type: "privateNote",
				personId: SENDER,
				text: SENDER_NOTE.text,
				relation: { kind: "new", proposalId: SENDER_NOTE.proposal.id, title: SENDER_NOTE.proposal.title },
				reasonText: SENDER_NOTE.reason.text
			},
			delayMs: SPEECH_MS,
			interactive: true
		};
	}

	if (state.cues.length === 0) {
		return { id: "send-cues", actor: "ai", label: "AI 發現有人想法相近，送出匿名 similar cue", action: { type: "sendSimilarCues" }, delayMs: AI_MS, interactive: false };
	}

	if (!state.poke) {
		const senderCue = state.cues.find(cue => cue.to === SENDER);
		if (senderCue?.status === "pending") {
			return {
				id: "cue-response",
				actor: SENDER,
				label: "決定要不要讓 AI 幫忙試探",
				action: { type: "cueResponse", personId: SENDER, choice: "poke" },
				delayMs: DECISION_MS + 800,
				interactive: true
			};
		}
		if (senderCue?.status === "poke") {
			return { id: "start-poke", actor: "ai", label: `AI 開始 poking（條件 ${state.condition}）`, action: { type: "startPoke" }, delayMs: AI_MS, interactive: false };
		}
	}

	if (state.poke && !isPokeSettled(state.poke)) {
		const poke = state.poke;
		if (poke.kind === "A") {
			if (poke.stage === "speaker-notified") {
				return {
					id: "a-invite",
					actor: SPEAKER,
					label: "看到「有人有不同想法」，決定是否邀請其他提案",
					action: { type: "speakerInvite", choice: "invite" },
					delayMs: DECISION_MS + 600,
					interactive: true
				};
			}
			const waiting = holdersOfPrivateProposals(state).filter(personId => !poke.shareDecisions[personId]);
			const personId = waiting.includes(SENDER) ? SENDER : waiting[0];
			if (personId) {
				return {
					id: `a-share-${personId}`,
					actor: personId,
					label: "發言者開口邀請了，決定要不要說出自己的提案",
					action: { type: "shareProposal", personId, choice: "share" },
					delayMs: DECISION_MS,
					interactive: true
				};
			}
		}
		if (poke.kind === "B") {
			const pending = poke.stage === "collecting" ? poke.recipients.filter(personId => !poke.votes[personId] && personId !== viewer) : [];
			const personId = pending[0];
			if (personId) {
				return {
					id: `b-vote-${personId}`,
					actor: personId,
					label: "在收票視窗內回應匿名提案",
					action: { type: "pollVote", personId, vote: DEFAULTS.pollVotes[personId] ?? "curious" },
					delayMs: POLL_VOTE_MS,
					interactive: false,
					timed: true
				};
			}
			if (poke.stage === "closed") {
				return {
					id: "b-share",
					actor: SENDER,
					label: "得知「有人有興趣」，決定要不要現在說出來",
					action: { type: "shareProposal", personId: SENDER, choice: "share" },
					delayMs: DECISION_MS + 600,
					interactive: true
				};
			}
			const scripted = poke.recipients.filter(recipient => recipient !== viewer).length;
			return {
				id: "b-close",
				actor: "ai",
				label: `收票視窗（${state.pollWindowSec} 秒）結束，AI 整理反應`,
				action: { type: "closePoll" },
				delayMs: Math.max(600, state.pollWindowSec * 1000 - scripted * POLL_VOTE_MS),
				interactive: false,
				timed: true
			};
		}
		if (poke.kind === "C") {
			const personId = poke.order[poke.index];
			const fallback = DEFAULTS.askResponses[personId] ?? { supports: false, action: "keep" as const };
			return {
				id: `c-ask-${poke.index}`,
				actor: personId,
				label: `被 AI 私下詢問（第 ${poke.index + 1} 位）：現在提出，還是先留在筆記`,
				action: { type: "askResponse", personId, ...fallback },
				delayMs: DECISION_MS + 800,
				interactive: true
			};
		}
	}

	if (!state.checkIn) {
		return {
			id: "checkin-open",
			actor: "ai",
			label: "到了定期小結的時間，AI 摘要目前方向",
			action: { type: "openCheckIn" },
			delayMs: state.checkInIntervalSec * 1000,
			interactive: false
		};
	}

	if (state.checkIn.stage === "open") {
		const responses = state.checkIn.responses;
		const personId = PERSON_ORDER.find(candidate => !responses[candidate]);
		if (personId) {
			return {
				id: `checkin-${personId}`,
				actor: personId,
				label: "回應小結：同意目前方向，或有其他想法",
				action: { type: "checkInResponse", personId, choice: DEFAULTS.checkIn[personId] },
				delayMs: 1500,
				interactive: true
			};
		}
		return { id: "checkin-close", actor: "ai", label: "AI 整理小結結果", action: { type: "closeCheckIn" }, delayMs: AI_MS, interactive: false };
	}

	return null;
}

export function currentStage(state: DemoState): StageId {
	if (state.checkIn) {
		return "check-in";
	}
	if (state.poke) {
		return "poke";
	}
	if (state.cues.length > 0) {
		return "similar-cue";
	}
	if (state.introIndex >= INTRO.length) {
		return "private-input";
	}
	return "intro";
}

/** Plays the scripted defaults until the scenario reaches the start of `target`. */
export function fastForward(state: DemoState, target: StageId): DemoState {
	const order = STAGES.map(stage => stage.id);
	let current = state;
	for (let guard = 0; guard < 200; guard += 1) {
		if (order.indexOf(currentStage(current)) >= order.indexOf(target)) {
			return current;
		}
		const beat = nextBeat(current);
		if (!beat) {
			return current;
		}
		current = reduce(current, beat.action);
	}
	return current;
}

export interface VisibleProposal extends Proposal {
	isMine: boolean;
	reasons: (Reason & { isMine: boolean })[];
	/** Who the viewer is told this came from. Never names a private owner. */
	attribution: string;
}

/** Everything about proposals that `viewer` may see: public items plus their own private ones. */
export function visibleProposals(state: DemoState, viewer: PersonId, nameOf: (personId: PersonId) => string): VisibleProposal[] {
	return state.proposals
		.filter(proposal => proposal.visibility === "public" || proposal.ownerId === viewer)
		.map(proposal => {
			const isMine = proposal.ownerId === viewer;
			let attribution: string;
			if (proposal.visibility === "private") {
				attribution = "只有你和 AI 看得到";
			} else if (proposal.surfacedAs === "owner") {
				attribution = isMine ? "你提出的" : `${nameOf(proposal.ownerId)} 提出`;
			} else if (proposal.surfacedAs === "anonymous") {
				attribution = isMine ? "你的提案 · 以匿名方式公開" : "匿名提案";
			} else {
				const voice = proposal.voicedBy ? nameOf(proposal.voicedBy) : "有人";
				const stance = proposal.voicedWithSupport ? "本人也支持" : "代為提出，未表態";
				attribution = isMine ? `你的提案 · 由${voice}說出來（${stance}）` : proposal.voicedBy === viewer ? `你幫忙說出來的（${stance}）` : `${voice} 說出來（${stance}）`;
			}
			const reasons = state.reasons
				.filter(reason => reason.proposalId === proposal.id && (reason.visibility === "public" || reason.authorId === viewer))
				.map(reason => ({ ...reason, isMine: reason.authorId === viewer }));
			return { ...proposal, isMine, reasons, attribution };
		});
}

export function noticesFor(state: DemoState, viewer: PersonId): Notice[] {
	return state.notices.filter(notice => notice.to === "all" || notice.to === viewer);
}

export type PromptState = "pending" | "live" | "done" | "expired";

interface PromptBase {
	id: string;
	/** pending = waiting for this person; live = in progress, nothing to answer; done / expired = history. */
	state: PromptState;
	title: string;
	/** What happened, for the history row. */
	resolution?: string;
}

export type PromptEntry = PromptBase &
	(
		| { kind: "similar-cue"; canPoke: boolean }
		| { kind: "speaker-poke" }
		| { kind: "share-prompt"; proposalTitle: string }
		| { kind: "quick-poll"; vote?: PollVote }
		| { kind: "poll-status" }
		| { kind: "poll-outcome" }
		| { kind: "ask"; position: number }
		| { kind: "ask-progress"; position: number; total: number }
		| { kind: "check-in"; round: number; summary: string; response?: "agree" | "other" }
	);

/**
 * Every AI prompt `viewer` has received so far, oldest first. Corner cards and the
 * prompt history are both drawn from this list, so a card that was closed or timed out
 * can always be found again.
 */
export function promptsFor(state: DemoState, viewer: PersonId): PromptEntry[] {
	const entries: PromptEntry[] = [];
	const cue = state.cues.find(candidate => candidate.to === viewer);
	if (cue) {
		const resolution = { pending: undefined, poke: "你請 AI 幫忙試探", keep: "先留在筆記", dismissed: "已讀" }[cue.status];
		entries.push({ id: cue.id, kind: "similar-cue", canPoke: cue.canPoke, state: cue.status === "pending" ? "pending" : "done", title: "有人和你一樣，還沒認同目前的方向", resolution });
	}

	const poke = state.poke;
	if (poke?.kind === "A") {
		if (viewer === SPEAKER) {
			const isPending = poke.stage === "speaker-notified";
			entries.push({
				id: "a-speaker",
				kind: "speaker-poke",
				state: isPending ? "pending" : "done",
				title: "有人有不同的想法",
				resolution: isPending ? undefined : poke.stage === "declined" ? "稍後再說" : "你邀請了其他提案"
			});
		}
		const decision = poke.shareDecisions[viewer];
		const proposal = state.proposals.find(candidate => candidate.ownerId === viewer && candidate.id !== PROPOSAL_IDS.basketball);
		if (proposal && (decision || (poke.stage === "invited" && proposal.visibility === "private"))) {
			entries.push({
				id: "a-share",
				kind: "share-prompt",
				proposalTitle: proposal.title,
				state: decision ? "done" : "pending",
				title: "發言者正在邀請其他提案",
				resolution: decision === "share" ? "你說出來了" : decision === "wait" ? "再等等" : undefined
			});
		}
	}
	if (poke?.kind === "B") {
		const museumTitle = findProposal(state, PROPOSAL_IDS.museum)?.title ?? "";
		if (poke.recipients.includes(viewer)) {
			const vote = poke.votes[viewer];
			const isOpen = poke.stage === "collecting";
			entries.push({
				id: "b-poll",
				kind: "quick-poll",
				vote,
				state: isOpen ? (vote ? "live" : "pending") : vote ? "done" : "expired",
				title: `有人提出：${museumTitle}`,
				resolution: vote ? "已收到你的回應" : isOpen ? undefined : "時間到，沒有回應"
			});
		}
		if (viewer === SENDER) {
			if (poke.stage === "collecting") {
				entries.push({ id: "b-status", kind: "poll-status", state: "live", title: "正在收集大家對你提案的反應" });
			} else if (poke.outcome === "interest") {
				entries.push({
					id: "b-outcome",
					kind: "poll-outcome",
					state: poke.senderDecision ? "done" : "pending",
					title: "有人對這個想法有興趣",
					resolution: poke.senderDecision === "share" ? "你說出來了" : poke.senderDecision === "wait" ? "先留在筆記" : undefined
				});
			}
		}
	}
	if (poke?.kind === "C") {
		const position = poke.order.indexOf(viewer) + 1;
		const response = poke.responses[viewer];
		const isAsking = poke.stage === "asking" && poke.order[poke.index] === viewer;
		if (position > 0 && (response || isAsking)) {
			entries.push({
				id: "c-ask",
				kind: "ask",
				position,
				state: response ? "done" : "pending",
				title: "AI 私下問你：有個還沒被討論的想法",
				resolution: response ? `${response.supports ? "支持" : "不一定支持"} · ${response.action === "bring" ? "現在提出" : "先留在筆記"}` : undefined
			});
		}
		if (viewer === SENDER && poke.stage === "asking") {
			entries.push({ id: "c-progress", kind: "ask-progress", position: poke.index + 1, total: poke.order.length, state: "live", title: `AI 正在私下詢問第 ${poke.index + 1} 位` });
		}
	}

	if (state.checkIn) {
		const response = state.checkIn.responses[viewer];
		const isOpen = state.checkIn.stage === "open";
		entries.push({
			id: `checkin-${state.checkIn.round}`,
			kind: "check-in",
			round: state.checkIn.round,
			summary: state.checkIn.summary,
			response,
			state: response ? "done" : isOpen ? "pending" : "expired",
			title: `定期小結 · 第 ${state.checkIn.round} 次`,
			resolution: response ? (response === "agree" ? "同意目前方向" : "有其他想法") : isOpen ? undefined : "沒有回覆"
		});
	}
	return entries;
}

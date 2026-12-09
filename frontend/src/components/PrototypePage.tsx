import {
	Captions,
	CaptionsOff,
	EllipsisVertical,
	Hand,
	Info,
	MessageSquare,
	MessageSquareLock,
	Mic,
	MicOff,
	MonitorUp,
	Pause,
	Phone,
	Play,
	RotateCcw,
	Shapes,
	SkipForward,
	SlidersHorizontal,
	Smile,
	Users,
	Video,
	VideoOff,
	X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/utils";
import {
	createInitialState,
	currentStage,
	fastForward,
	nextBeat,
	noticesFor,
	pollTally,
	reduce,
	STAGES,
	visibleProposals,
	type Action,
	type DemoState,
	type NoteRelation,
	type StageId
} from "../prototype/engine";
import { MEETING_TITLE, PEOPLE, PERSON_ORDER, POLL_VOTE_LABEL, PROPOSAL_IDS, SENDER, SENDER_NOTE, type Condition, type PersonId, type PollVote } from "../prototype/scenario";
import { AskCard, AskProgressCard, CheckInCard, NoticeToast, PollResultCard, PollStatusCard, QuickPollCard, SharePromptCard, SimilarCueCard, SpeakerPokeCard } from "./meet/MeetCards";
import { PanelPlaceholder, PeoplePanel, PrivateNotePanel, ProposalsPanel, type NoteTarget, type PanelProposal } from "./meet/MeetPanels";
import { MeetShell, type MeetControl, type MeetSideButton } from "./meet/MeetShell";
import { SimulatedStage } from "./meet/SimulatedStage";

// Scripted walkthrough of the cue / poke / check-in interactions. One browser plays all
// four participants: pick whose screen you are looking at, and the others follow the script.

const CONDITIONS: { id: Condition; name: string; hint: string }[] = [
	{ id: "A", name: "只提醒發言者", hint: "AI 會匿名提醒目前的發言者「有人有不同想法」，請對方邀請其他提案。" },
	{ id: "B", name: "群發即時反應", hint: "AI 會把你的提案匿名發給還沒發言的人，在短時間內收回反應。" },
	{ id: "C", name: "逐一詢問", hint: "AI 會私下逐一詢問最可能有興趣的人，看誰願意現在提出。" }
];

const POLL_WINDOWS = [5, 10];
const CHECK_IN_INTERVALS = [
	{ seconds: 20, label: "20 秒（示範）" },
	{ seconds: 120, label: "2 分鐘（預設）" }
];
const POLL_VOTES: PollVote[] = ["curious", "other-idea", "keep-current"];
const PANEL_IDS = ["info", "people", "chat", "proposals", "private"] as const;
type PanelId = (typeof PANEL_IDS)[number];
const PANEL_TITLE: Record<PanelId, string> = { info: "會議詳細資料", people: "參與者", chat: "通話中的訊息", proposals: "提案與理由", private: "私下告訴 AI" };

interface PageState {
	demo: DemoState;
	/** Wall-clock time of the last thing that happened; scripted delays count from here. */
	lastActionAt: number;
	pollOpenedAt: number | null;
}

type PageAction = { kind: "demo"; action: Action; at: number } | { kind: "replace"; demo: DemoState; at: number } | { kind: "touch"; at: number };

function isPollOpen(demo: DemoState) {
	return demo.poke?.kind === "B" && demo.poke.stage === "collecting";
}

function pageReducer(state: PageState, action: PageAction): PageState {
	if (action.kind === "touch") {
		return { ...state, lastActionAt: action.at };
	}
	const demo = action.kind === "replace" ? action.demo : reduce(state.demo, action.action);
	if (demo === state.demo) {
		return state;
	}
	const pollOpenedAt = isPollOpen(demo) ? (isPollOpen(state.demo) && action.kind === "demo" ? state.pollOpenedAt : action.at) : null;
	return { demo, lastActionAt: action.at, pollOpenedAt };
}

function readParams() {
	const params = new URLSearchParams(window.location.search);
	const condition = (["A", "B", "C"] as const).find(candidate => candidate === params.get("condition")?.toUpperCase()) ?? "A";
	const viewer = PERSON_ORDER.find(candidate => candidate === params.get("as")) ?? SENDER;
	const stage = STAGES.find(candidate => candidate.id === params.get("stage"))?.id ?? "intro";
	const pollWindowSec = POLL_WINDOWS.find(candidate => String(candidate) === params.get("poll")) ?? 5;
	const checkInIntervalSec = CHECK_IN_INTERVALS.find(candidate => String(candidate.seconds) === params.get("checkin"))?.seconds ?? 20;
	const panel = PANEL_IDS.find(candidate => candidate === params.get("panel")) ?? null;
	// console=0 removes the presenter console entirely, console=open starts with it expanded.
	return { condition, viewer, stage, pollWindowSec, checkInIntervalSec, panel, autoplay: params.get("autoplay") !== "0", console: params.get("console") ?? "closed" };
}

function writeParams(patch: Record<string, string>) {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(patch)) {
		url.searchParams.set(key, value);
	}
	window.history.replaceState(null, "", url);
}

function useNow(intervalMs: number) {
	const [now, setNow] = useState(0);
	useEffect(() => {
		const update = () => setNow(Date.now());
		const first = window.setTimeout(update, 0);
		const timer = window.setInterval(update, intervalMs);
		return () => {
			window.clearTimeout(first);
			window.clearInterval(timer);
		};
	}, [intervalMs]);
	return now;
}

function formatClock(now: number) {
	return now ? new Intl.DateTimeFormat("zh-TW", { hour: "numeric", minute: "2-digit", hour12: true }).format(now) : "";
}

const nameOf = (personId: PersonId) => PEOPLE[personId].name;

/** Event-time clock for handlers; never called while rendering. */
function timestamp() {
	return Date.now();
}

export function PrototypePage() {
	const [initial] = useState(readParams);
	const [page, dispatchPage] = useReducer(pageReducer, initial, start => ({
		demo: fastForward(createInitialState(start.condition, { pollWindowSec: start.pollWindowSec, checkInIntervalSec: start.checkInIntervalSec }), start.stage),
		lastActionAt: 0,
		pollOpenedAt: null
	}));
	const [viewer, setViewer] = useState<PersonId>(initial.viewer);
	const [autoplay, setAutoplay] = useState(initial.autoplay);
	const [panelId, setPanelId] = useState<PanelId | null>(initial.panel);
	const [isConsoleOpen, setIsConsoleOpen] = useState(initial.console === "open");
	const [captionsOn, setCaptionsOn] = useState(true);
	const [isHandRaised, setIsHandRaised] = useState(false);
	const [noteTarget, setNoteTarget] = useState<NoteTarget>({ kind: "new" });
	const [isMuted, setIsMuted] = useState(true);
	const [isCameraOff, setIsCameraOff] = useState(false);
	const [dismissed, setDismissed] = useState<string[]>([]);
	const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
	const now = useNow(200);

	const { demo, lastActionAt, pollOpenedAt } = page;
	const act = useCallback((action: Action) => dispatchPage({ kind: "demo", action, at: Date.now() }), []);
	const beat = useMemo(() => nextBeat(demo, viewer), [demo, viewer]);
	const isViewerTurn = !!beat && beat.interactive && beat.actor === viewer;

	useEffect(() => {
		document.title = "OmniObserve 原型 · 示範模式";
	}, []);

	// Scripted participants act on a timer; the person at the keyboard is never rushed.
	useEffect(() => {
		if (!beat || isViewerTurn || (!autoplay && !beat.timed)) {
			return;
		}
		const startedAt = lastActionAt || Date.now();
		const deadline = beat.id === "b-close" && pollOpenedAt ? pollOpenedAt + demo.pollWindowSec * 1000 : startedAt + beat.delayMs;
		const timer = window.setTimeout(() => act(beat.action), Math.max(0, deadline - Date.now()));
		return () => window.clearTimeout(timer);
	}, [act, autoplay, beat, demo.pollWindowSec, isViewerTurn, lastActionAt, pollOpenedAt]);

	const restart = (condition: Condition = demo.condition, stage: StageId = "intro") => {
		const fresh = createInitialState(condition, { pollWindowSec: demo.pollWindowSec, checkInIntervalSec: demo.checkInIntervalSec });
		dispatchPage({ kind: "replace", demo: fastForward(fresh, stage), at: timestamp() });
		setDismissed([]);
		writeParams({ condition, stage });
	};

	const changeViewer = (personId: PersonId) => {
		setViewer(personId);
		setNoteTarget({ kind: "new" });
		writeParams({ as: personId });
	};

	const toggleAutoplay = () => {
		dispatchPage({ kind: "touch", at: Date.now() });
		setAutoplay(value => !value);
	};

	const openPrivateNote = (target: NoteTarget) => {
		setNoteTarget(target);
		setPanelId("private");
		window.setTimeout(() => noteInputRef.current?.focus(), 0);
	};

	const submitNote = (text: string, target: NoteTarget) => {
		let relation: NoteRelation;
		let reasonText = text;
		if (target.kind === "new") {
			const isScripted = viewer === SENDER && !demo.proposals.some(proposal => proposal.id === PROPOSAL_IDS.museum);
			const usesScriptedLine = isScripted && text === SENDER_NOTE.text;
			relation = {
				kind: "new",
				proposalId: isScripted ? PROPOSAL_IDS.museum : `p-custom-${demo.seq + 1}`,
				title: usesScriptedLine ? SENDER_NOTE.proposal.title : text.length > 16 ? `${text.slice(0, 16)}…` : text
			};
			reasonText = usesScriptedLine ? SENDER_NOTE.reason.text : text;
		} else {
			relation = target;
		}
		act({ type: "privateNote", personId: viewer, text, relation, reasonText });
	};

	// --- What this viewer sees -----------------------------------------------------

	const proposals = useMemo(() => visibleProposals(demo, viewer, nameOf), [demo, viewer]);
	const museum = demo.proposals.find(proposal => proposal.id === PROPOSAL_IDS.museum);
	const museumReason = demo.reasons.find(reason => reason.proposalId === PROPOSAL_IDS.museum)?.text;
	const poke = demo.poke;
	const closedPoll = poke?.kind === "B" && poke.stage === "closed" && Object.keys(poke.votes).length > 0 ? poke : null;
	const pollRows = closedPoll ? POLL_VOTES.map(vote => ({ label: POLL_VOTE_LABEL[vote], count: pollTally(closedPoll)[vote] })) : [];

	const panelProposals: PanelProposal[] = proposals.map(proposal => ({
		id: proposal.id,
		title: proposal.title,
		attribution: proposal.attribution,
		isPrivate: proposal.visibility === "private",
		reasons: proposal.reasons.map(reason => ({
			id: reason.id,
			stance: reason.stance,
			text: reason.text,
			author: reason.visibility === "private" ? "只有你看得到" : reason.isMine ? "你" : proposal.surfacedAs === "owner" || reason.authorId !== proposal.ownerId ? nameOf(reason.authorId) : "匿名",
			isPrivate: reason.visibility === "private"
		})),
		reactions: closedPoll && proposal.id === PROPOSAL_IDS.museum ? pollRows : undefined
	}));

	const myNotes = demo.notes.filter(note => note.personId === viewer);
	const myCue = demo.cues.find(cue => cue.to === viewer && cue.status === "pending");
	const myPrivateProposal = demo.proposals.find(proposal => proposal.ownerId === viewer && proposal.visibility === "private");
	const pollTotalMs = demo.pollWindowSec * 1000;
	const pollRemainingMs = pollOpenedAt && now ? Math.max(0, pollOpenedAt + pollTotalMs - now) : pollTotalMs;
	const lastLine = demo.transcript.at(-1);
	const notices = noticesFor(demo, viewer).slice(-2);
	const condition = CONDITIONS.find(candidate => candidate.id === demo.condition) ?? CONDITIONS[0];

	// Presenter shortcuts, so the walkthrough can be driven with the console closed.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const target = event.target as HTMLElement | null;
			if (event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, [contenteditable]")) {
				return;
			}
			if (event.key === "d" || event.key === "D") {
				if (initial.console !== "0") {
					setIsConsoleOpen(value => !value);
				}
			} else if (event.key === "ArrowRight" && beat) {
				act(beat.action);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [act, beat, initial.console]);

	const cards: ReactNode[] = [];
	if (demo.checkIn?.stage === "open") {
		cards.push(
			<CheckInCard
				key={`checkin-${demo.checkIn.round}`}
				round={demo.checkIn.round}
				summary={demo.checkIn.summary}
				response={demo.checkIn.responses[viewer]}
				onRespond={choice => act({ type: "checkInResponse", personId: viewer, choice })}
			/>
		);
	} else if (!demo.checkIn) {
		if (myCue && !poke) {
			cards.push(
				<SimilarCueCard
					key={myCue.id}
					pokeHint={myCue.canPoke ? `目前是條件 ${condition.id}：${condition.hint}` : undefined}
					onPoke={myCue.canPoke ? () => act({ type: "cueResponse", personId: viewer, choice: "poke" }) : undefined}
					onKeep={() => act({ type: "cueResponse", personId: viewer, choice: "keep" })}
					onDismiss={() => act({ type: "cueResponse", personId: viewer, choice: "dismissed" })}
				/>
			);
		}
		if (poke?.kind === "A") {
			if (poke.stage === "speaker-notified" && viewer === "bohan") {
				cards.push(<SpeakerPokeCard key="a-speaker" onInvite={() => act({ type: "speakerInvite", choice: "invite" })} onLater={() => act({ type: "speakerInvite", choice: "later" })} />);
			}
			if (poke.stage === "invited" && myPrivateProposal && !poke.shareDecisions[viewer]) {
				cards.push(
					<SharePromptCard
						key="a-share"
						proposalTitle={myPrivateProposal.title}
						onShare={() => act({ type: "shareProposal", personId: viewer, choice: "share" })}
						onWait={() => act({ type: "shareProposal", personId: viewer, choice: "wait" })}
					/>
				);
			}
		}
		if (poke?.kind === "B" && museum) {
			if (poke.stage === "collecting" && poke.recipients.includes(viewer)) {
				cards.push(
					<QuickPollCard
						key="b-poll"
						proposalTitle={museum.title}
						proposalReason={museumReason}
						options={POLL_VOTES.map(vote => ({ id: vote, label: POLL_VOTE_LABEL[vote] }))}
						selectedId={poke.votes[viewer]}
						remainingMs={pollRemainingMs}
						totalMs={pollTotalMs}
						onVote={vote => act({ type: "pollVote", personId: viewer, vote: vote as PollVote })}
					/>
				);
			}
			if (poke.stage === "collecting" && viewer === SENDER) {
				cards.push(<PollStatusCard key="b-status" remainingMs={pollRemainingMs} totalMs={pollTotalMs} />);
			}
			if (closedPoll && !dismissed.includes("b-result")) {
				cards.push(
					<PollResultCard
						key="b-result"
						proposalTitle={museum.title}
						rows={pollRows}
						noResponse={closedPoll.recipients.length - Object.keys(closedPoll.votes).length}
						isOwner={viewer === SENDER}
						onClose={() => setDismissed(items => [...items, "b-result"])}
					/>
				);
			}
		}
		if (poke?.kind === "C" && poke.stage === "asking" && museum) {
			if (poke.order[poke.index] === viewer) {
				cards.push(
					<AskCard
						key={`c-ask-${poke.index}`}
						proposalTitle={museum.title}
						proposalReason={museumReason}
						position={poke.index + 1}
						onRespond={response => act({ type: "askResponse", personId: viewer, ...response })}
					/>
				);
			}
			if (viewer === SENDER) {
				cards.push(<AskProgressCard key="c-progress" position={poke.index + 1} total={poke.order.length} />);
			}
		}
	}

	const togglePanel = (id: PanelId) => setPanelId(current => (current === id ? null : id));

	const controls: MeetControl[] = [
		{ id: "mic", label: isMuted ? "開啟麥克風" : "關閉麥克風", icon: isMuted ? MicOff : Mic, tone: isMuted ? "off" : "default", pressed: !isMuted, onClick: () => setIsMuted(value => !value) },
		{
			id: "camera",
			label: isCameraOff ? "開啟攝影機" : "關閉攝影機",
			icon: isCameraOff ? VideoOff : Video,
			tone: isCameraOff ? "off" : "default",
			pressed: !isCameraOff,
			onClick: () => setIsCameraOff(value => !value)
		},
		{ id: "share", label: "分享螢幕畫面（示範模式沒有作用）", icon: MonitorUp, onClick: () => undefined },
		{ id: "reactions", label: "傳送回應（示範模式沒有作用）", icon: Smile, onClick: () => undefined },
		{
			id: "captions",
			label: captionsOn ? "關閉字幕" : "開啟字幕",
			icon: captionsOn ? Captions : CaptionsOff,
			tone: captionsOn ? "on" : "default",
			pressed: captionsOn,
			onClick: () => setCaptionsOn(value => !value)
		},
		{ id: "hand", label: isHandRaised ? "放下手" : "舉手", icon: Hand, tone: isHandRaised ? "on" : "default", pressed: isHandRaised, onClick: () => setIsHandRaised(value => !value) },
		{
			id: "private",
			label: "私下告訴 AI（其他人看不到）",
			icon: MessageSquareLock,
			tone: panelId === "private" ? "on" : "default",
			pressed: panelId === "private",
			accentDot: panelId !== "private",
			onClick: () => (panelId === "private" ? setPanelId(null) : openPrivateNote(noteTarget))
		},
		{ id: "more", label: "更多選項（示範模式沒有作用）", icon: EllipsisVertical, onClick: () => undefined },
		{ id: "leave", label: "退出通話（重新播放示範）", icon: Phone, tone: "danger", onClick: () => restart() }
	];

	const sideButtons: MeetSideButton[] = [
		{ id: "info", label: "會議詳細資料", icon: Info, active: panelId === "info", onClick: () => togglePanel("info") },
		{ id: "people", label: "參與者", icon: Users, badge: PERSON_ORDER.length, active: panelId === "people", onClick: () => togglePanel("people") },
		{ id: "chat", label: "與所有人進行即時通訊", icon: MessageSquare, active: panelId === "chat", onClick: () => togglePanel("chat") },
		{ id: "proposals", label: "提案與理由", icon: Shapes, badge: proposals.length || undefined, active: panelId === "proposals", onClick: () => togglePanel("proposals") }
	];

	const isSpeakerMuted = (personId: PersonId) => (personId === viewer ? isMuted && demo.speakerId !== personId : demo.speakerId !== personId);
	const stage = currentStage(demo);
	const checkInRemaining = beat?.id === "checkin-open" && autoplay && lastActionAt && now ? Math.max(0, Math.ceil((lastActionAt + beat.delayMs - now) / 1000)) : null;

	let panel: ReactNode = null;
	if (panelId === "private") {
		panel = (
			<PrivateNotePanel
				key={viewer}
				targets={proposals.filter(proposal => proposal.visibility === "public").map(proposal => ({ id: proposal.id, title: proposal.title }))}
				target={noteTarget}
				onTargetChange={setNoteTarget}
				notes={myNotes}
				suggestion={beat?.id === "sender-note" && viewer === SENDER ? SENDER_NOTE.text : undefined}
				onSubmit={submitNote}
				inputRef={noteInputRef}
				voiceUnavailableReason="示範模式不收音；正式會議會沿用現有的私下麥克風。"
			/>
		);
	} else if (panelId === "proposals") {
		panel = <ProposalsPanel proposals={panelProposals} onAddReason={openPrivateNote} />;
	} else if (panelId === "people") {
		panel = <PeoplePanel people={PERSON_ORDER.map(personId => ({ ...PEOPLE[personId], isSelf: personId === viewer, isMuted: isSpeakerMuted(personId) }))} />;
	} else if (panelId === "chat") {
		panel = <PanelPlaceholder>示範模式沒有聊天訊息。想法請用控制列的「私下告訴 AI」。</PanelPlaceholder>;
	} else if (panelId === "info") {
		panel = (
			<div className="space-y-3 text-[13px] leading-5 text-[#444746]">
				<p className="text-sm font-medium text-[#1f1f1f]">{MEETING_TITLE}</p>
				<p>OmniObserve 互動原型的示範模式。四位參與者、台詞與 AI 的判斷都是預先寫好的腳本，沒有連到後端。</p>
				<p>按 D 開關示範控制台，按 → 推進下一步。</p>
			</div>
		);
	}

	return (
		<MeetShell
			title={MEETING_TITLE}
			clock={formatClock(now)}
			controls={controls}
			sideButtons={sideButtons}
			panelTitle={panelId ? PANEL_TITLE[panelId] : undefined}
			panel={panel}
			onPanelClose={() => setPanelId(null)}
			stage={
				<SimulatedStage
					tiles={PERSON_ORDER.map(personId => ({
						id: personId,
						name: PEOPLE[personId].name,
						initial: PEOPLE[personId].initial,
						color: PEOPLE[personId].color,
						isSelf: personId === viewer,
						isSpeaking: demo.speakerId === personId,
						isMuted: isSpeakerMuted(personId),
						hasRaisedHand: personId === viewer && isHandRaised
					}))}
					caption={
						captionsOn
							? lastLine
								? { speaker: nameOf(lastLine.speakerId), initial: PEOPLE[lastLine.speakerId].initial, color: PEOPLE[lastLine.speakerId].color, text: lastLine.text }
								: null
							: undefined
					}
				/>
			}
			stageOverlay={
				<>
					{notices.length > 0 && (
						<div className={cn("absolute left-3 z-10 flex flex-col gap-2", captionsOn ? "bottom-[104px]" : "bottom-3")} data-testid="notices">
							{notices.map(notice => (
								<NoticeToast key={notice.id} text={notice.text} isPrivate={notice.tone === "private"} />
							))}
						</div>
					)}
					{cards.length > 0 && <div className="absolute bottom-3 right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col items-end gap-2">{cards}</div>}
				</>
			}
			floating={
				initial.console !== "0" && (
					<>
						<button
							type="button"
							onClick={() => setIsConsoleOpen(value => !value)}
							aria-label="示範控制台（D）"
							aria-expanded={isConsoleOpen}
							title="示範控制台（D）"
							data-testid="console-toggle"
							className={cn(
								"absolute left-6 top-6 z-40 grid h-8 w-8 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa]",
								isConsoleOpen ? "bg-[#a8c7fa] text-[#062e6f]" : "bg-black/30 text-white/60 hover:bg-black/50 hover:text-white"
							)}
						>
							{isConsoleOpen ? <X className="h-4 w-4" /> : <SlidersHorizontal className="h-4 w-4" />}
						</button>
						{isConsoleOpen && (
							<div
								className="absolute left-6 top-16 z-40 w-[340px] space-y-3 rounded-2xl bg-[#1e1f20]/[0.97] p-4 text-xs text-[#c4c7c5] shadow-[0_8px_30px_rgba(0,0,0,0.6)] ring-1 ring-white/10"
								data-testid="demo-console"
							>
								<p className="text-[13px] font-medium text-white">
									示範控制台 <span className="font-normal text-[#8e918f]">腳本模擬，不連後端</span>
								</p>
								<ConsoleGroup label="我是誰">
									{PERSON_ORDER.map(personId => (
										<ConsoleButton key={personId} active={viewer === personId} onClick={() => changeViewer(personId)} testId={`viewer-${personId}`}>
											{PEOPLE[personId].name}
											<span className={cn("ml-1 font-normal", viewer === personId ? "text-[#062e6f]/70" : "text-[#8e918f]")}>{PEOPLE[personId].role}</span>
										</ConsoleButton>
									))}
								</ConsoleGroup>
								<ConsoleGroup label="Poking 條件">
									{CONDITIONS.map(candidate => (
										<ConsoleButton
											key={candidate.id}
											active={demo.condition === candidate.id}
											testId={`condition-${candidate.id}`}
											onClick={() => {
												act({ type: "setCondition", condition: candidate.id });
												setDismissed([]);
												writeParams({ condition: candidate.id });
											}}
										>
											{candidate.id} {candidate.name}
										</ConsoleButton>
									))}
								</ConsoleGroup>
								<ConsoleGroup label="跳到">
									{STAGES.map(candidate => (
										<ConsoleButton key={candidate.id} active={stage === candidate.id} onClick={() => restart(demo.condition, candidate.id)} testId={`stage-${candidate.id}`}>
											{candidate.label}
										</ConsoleButton>
									))}
								</ConsoleGroup>
								<div className="grid grid-cols-2 gap-3">
									<ConsoleGroup label="收票視窗">
										{POLL_WINDOWS.map(seconds => (
											<ConsoleButton
												key={seconds}
												active={demo.pollWindowSec === seconds}
												onClick={() => {
													act({ type: "setPollWindow", seconds });
													writeParams({ poll: String(seconds) });
												}}
											>
												{seconds} 秒
											</ConsoleButton>
										))}
									</ConsoleGroup>
									<ConsoleGroup label="小結間隔">
										{CHECK_IN_INTERVALS.map(option => (
											<ConsoleButton
												key={option.seconds}
												active={demo.checkInIntervalSec === option.seconds}
												onClick={() => {
													act({ type: "setCheckInInterval", seconds: option.seconds });
													writeParams({ checkin: String(option.seconds) });
												}}
											>
												{option.label}
											</ConsoleButton>
										))}
									</ConsoleGroup>
								</div>
								<div className="flex gap-1.5 border-t border-white/10 pt-3">
									<ConsoleButton onClick={toggleAutoplay} testId="autoplay">
										{autoplay ? <Pause className="mr-1 inline h-3 w-3" /> : <Play className="mr-1 inline h-3 w-3" />}
										{autoplay ? "暫停" : "自動播放"}
									</ConsoleButton>
									<ConsoleButton onClick={() => beat && act(beat.action)} disabled={!beat} testId="next-step">
										<SkipForward className="mr-1 inline h-3 w-3" />
										下一步 →
									</ConsoleButton>
									<ConsoleButton onClick={() => restart()} testId="restart">
										<RotateCcw className="mr-1 inline h-3 w-3" />
										重播
									</ConsoleButton>
								</div>
								<p className="leading-[18px]" data-testid="next-beat">
									{beat ? (
										<>
											接下來：<span className="text-white">{beat.actor === "ai" ? "AI" : nameOf(beat.actor)}</span> {beat.label}
											{checkInRemaining !== null && <span className="ml-1 tabular-nums text-[#a8c7fa]">（{checkInRemaining} 秒後）</span>}
											{isViewerTurn && <span className="ml-1.5 rounded-full bg-[#fdd663] px-1.5 py-0.5 font-medium text-[#1f1f1f]">等你操作</span>}
										</>
									) : (
										"情境結束，可以按「重播」或切換條件。"
									)}
								</p>
							</div>
						)}
					</>
				)
			}
		/>
	);
}

function ConsoleGroup({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<p className="mb-1 text-[11px] text-[#8e918f]">{label}</p>
			<div className="flex flex-wrap gap-1.5">{children}</div>
		</div>
	);
}

function ConsoleButton({ children, onClick, active, disabled, testId }: { children: ReactNode; onClick: () => void; active?: boolean; disabled?: boolean; testId?: string }) {
	return (
		<button
			type="button"
			aria-pressed={active}
			disabled={disabled}
			onClick={onClick}
			data-testid={testId}
			className={cn(
				"rounded-md px-2 py-1 font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa] disabled:opacity-40",
				active ? "bg-[#a8c7fa] text-[#062e6f]" : "bg-white/[0.08] text-[#e3e3e3] hover:bg-white/15"
			)}
		>
			{children}
		</button>
	);
}

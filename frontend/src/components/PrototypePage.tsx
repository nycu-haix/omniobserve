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
	Volume2,
	VolumeX,
	X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "../lib/utils";
import {
	createInitialState,
	currentStage,
	fastForward,
	nextBeat,
	noticesFor,
	promptsFor,
	reduce,
	STAGES,
	visibleProposals,
	type Action,
	type DemoState,
	type NoteRelation,
	type PromptEntry,
	type StageId
} from "../prototype/engine";
import { MEETING_TITLE, PEOPLE, PERSON_ORDER, POLL_VOTE_LABEL, PROPOSAL_IDS, SENDER, SENDER_NOTE, type Condition, type PersonId, type PollVote } from "../prototype/scenario";
import { lineAudio, preloadLineAudio, unlockLineAudio, useLineAudio, type SpokenLine } from "../prototype/useLineAudio";
import {
	AskCard,
	AskProgressCard,
	CardSurface,
	CheckInCard,
	NoticeToast,
	PollOutcomeCard,
	PollStatusCard,
	PromptHistoryRow,
	QuickPollCard,
	SharePromptCard,
	SimilarCueCard,
	SpeakerPokeCard
} from "./meet/MeetCards";
import { MeetLeft, MeetLobby } from "./meet/MeetLobby";
import { PanelBody, PanelPlaceholder, PanelTabs, PeoplePanel, PrivateNotePanel, PromptLogPanel, ProposalsPanel, type NoteTarget, type PanelProposal } from "./meet/MeetPanels";
import { MeetShell, type MeetControl, type MeetSideButton } from "./meet/MeetShell";
import { usePresence, withViewTransition } from "./meet/motion";
import { SimulatedStage, type FloatingReaction } from "./meet/SimulatedStage";

// Scripted walkthrough of the cue / poke / check-in interactions, from the pre-join lobby
// to leaving. One browser plays all four participants: pick whose screen you are looking
// at, and the others follow the script.

const PRODUCT_NAME = "OmniObserve";

const CONDITIONS: { id: Condition; name: string; hint: string }[] = [
	{ id: "A", name: "只提醒發言者", hint: "AI 會匿名提醒目前的發言者「有人有不同想法」，請對方邀請其他提案。" },
	{ id: "B", name: "群發即時反應", hint: "AI 會把你的提案匿名發給還沒發言的人，短時間內收回反應，只告訴你有沒有人有興趣。" },
	{ id: "C", name: "逐一詢問", hint: "AI 會私下逐一詢問最可能有興趣的人，看誰願意現在提出。" }
];

const POLL_WINDOWS = [5, 10];
const CHECK_IN_INTERVALS = [
	{ seconds: 20, label: "20 秒（示範）" },
	{ seconds: 120, label: "2 分鐘（預設）" }
];
const POLL_VOTES: PollVote[] = ["curious", "other-idea", "keep-current"];
const REACTIONS = ["💖", "👍", "🎉", "👏", "😂", "😮", "🤔"];

type Phase = "lobby" | "meeting" | "left";
type PanelId = "info" | "people" | "chat" | "omni";
type OmniTab = "proposals" | "notes" | "prompts";
const PANEL_TITLE: Record<PanelId, string> = { info: "會議詳細資料", people: "參與者", chat: "通話中的訊息", omni: PRODUCT_NAME };

/** Cards waiting for an answer tuck themselves into the history after this long (autoplay only). */
const CARD_LINGER_MS = 30000;
const NOTICE_LINGER_MS = 8000;
const MAX_CARDS = 2;
const DEFAULT_LINE_MS = 2800;

interface PageState {
	demo: DemoState;
	/** Wall-clock time of the last thing that happened; scripted delays count from here. */
	lastActionAt: number;
	pollOpenedAt: number | null;
	/** When the newest transcript line started, and the line itself if it was spoken live. */
	lineAt: number;
	spoken: SpokenLine | null;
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
	// Jumping to a stage replays the script silently: only lines added one at a time are spoken.
	const line = demo.transcript.at(-1);
	const isNewLine = action.kind === "demo" && !!line && demo.transcript.length > state.demo.transcript.length;
	return {
		demo,
		lastActionAt: action.at,
		pollOpenedAt,
		lineAt: isNewLine || action.kind === "replace" ? action.at : state.lineAt,
		spoken: isNewLine ? { key: `${line.id}@${action.at}`, speakerId: line.speakerId, text: line.text } : action.kind === "replace" ? null : state.spoken
	};
}

function readParams() {
	const params = new URLSearchParams(window.location.search);
	const condition = (["A", "B", "C"] as const).find(candidate => candidate === params.get("condition")?.toUpperCase()) ?? "A";
	const viewer = PERSON_ORDER.find(candidate => candidate === params.get("as")) ?? SENDER;
	const stage = STAGES.find(candidate => candidate.id === params.get("stage"))?.id ?? "intro";
	const pollWindowSec = POLL_WINDOWS.find(candidate => String(candidate) === params.get("poll")) ?? 5;
	const checkInIntervalSec = CHECK_IN_INTERVALS.find(candidate => String(candidate.seconds) === params.get("checkin"))?.seconds ?? 20;
	const panelParam = params.get("panel");
	const omniTab: OmniTab | null = panelParam === "proposals" ? "proposals" : panelParam === "notes" || panelParam === "private" ? "notes" : panelParam === "prompts" ? "prompts" : null;
	const panel: PanelId | null = omniTab ? "omni" : panelParam === "info" || panelParam === "people" || panelParam === "chat" ? panelParam : null;
	// A stage in the URL is a deep link for demos and screenshots: skip the lobby.
	const phaseParam = params.get("phase");
	const phase: Phase = phaseParam === "lobby" || phaseParam === "left" || phaseParam === "meeting" ? phaseParam : params.has("stage") ? "meeting" : "lobby";
	return {
		condition,
		viewer,
		stage,
		pollWindowSec,
		checkInIntervalSec,
		panel,
		omniTab: omniTab ?? "proposals",
		phase,
		autoplay: params.get("autoplay") !== "0",
		// console=0 removes the presenter console entirely, console=open starts with it expanded.
		console: params.get("console") ?? "closed",
		// audio=0 keeps the scripted voices off and hides the prompt to turn them on.
		audioAllowed: params.get("audio") !== "0"
	};
}

function writeParams(patch: Record<string, string | null>) {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(patch)) {
		if (value === null) {
			url.searchParams.delete(key);
		} else {
			url.searchParams.set(key, value);
		}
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

/** The viewer's own camera, used only for their local preview. Nothing is recorded or sent. */
function useCamera(enabled: boolean, onUnavailable: () => void) {
	const [stream, setStream] = useState<MediaStream | null>(null);
	const onUnavailableRef = useRef(onUnavailable);
	useEffect(() => {
		onUnavailableRef.current = onUnavailable;
	}, [onUnavailable]);
	useEffect(() => {
		if (!enabled) {
			return;
		}
		let cancelled = false;
		let current: MediaStream | null = null;
		const request = navigator.mediaDevices?.getUserMedia({ video: { width: 1280, height: 720 } }) ?? Promise.reject(new Error("no camera API"));
		request.then(
			media => {
				if (cancelled) {
					media.getTracks().forEach(track => track.stop());
					return;
				}
				current = media;
				setStream(media);
			},
			() => {
				if (!cancelled) {
					onUnavailableRef.current();
				}
			}
		);
		return () => {
			cancelled = true;
			current?.getTracks().forEach(track => track.stop());
			setStream(null);
		};
	}, [enabled]);
	return stream;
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
		pollOpenedAt: null,
		lineAt: 0,
		spoken: null
	}));
	const [phase, setPhase] = useState<Phase>(initial.phase);
	const [joinedFromLobby, setJoinedFromLobby] = useState(false);
	const [viewer, setViewer] = useState<PersonId>(initial.viewer);
	const [autoplay, setAutoplay] = useState(initial.autoplay);
	const [panelId, setPanelId] = useState<PanelId | null>(initial.panel);
	// The last panel stays mounted while the slot slides shut.
	const [shownPanelId, setShownPanelId] = useState<PanelId>(initial.panel ?? "omni");
	const [omniTab, setOmniTab] = useState<OmniTab>(initial.omniTab);
	const [isConsoleOpen, setIsConsoleOpen] = useState(initial.console === "open");
	const [captionsOn, setCaptionsOn] = useState(true);
	const [isHandRaised, setIsHandRaised] = useState(false);
	const [isReactionBarOpen, setIsReactionBarOpen] = useState(false);
	const [reactions, setReactions] = useState<FloatingReaction[]>([]);
	const [noteTarget, setNoteTarget] = useState<NoteTarget>({ kind: "new" });
	const [isMuted, setIsMuted] = useState(true);
	const [isCameraOff, setIsCameraOff] = useState(true);
	const [cameraError, setCameraError] = useState<string | null>(null);
	// Scripted voices need a user gesture first; a deep link starts silent with a prompt.
	const [audioOn, setAudioOn] = useState(false);
	/** Cards and notices the viewer closed or that timed out; still listed in the history. */
	const [hidden, setHidden] = useState<string[]>([]);
	/** History entries the viewer has already looked at, for the unread badge. */
	const [seen, setSeen] = useState<string[]>([]);
	const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
	const now = useNow(200);

	const { demo, lastActionAt, pollOpenedAt, lineAt, spoken } = page;
	const act = useCallback((action: Action) => dispatchPage({ kind: "demo", action, at: Date.now() }), []);
	const isMeeting = phase === "meeting";
	const beat = useMemo(() => nextBeat(demo, viewer), [demo, viewer]);
	const isViewerTurn = !!beat && beat.interactive && beat.actor === viewer;
	const lastLine = demo.transcript.at(-1);
	const lineMs = lastLine ? (lineAudio(lastLine)?.ms ?? DEFAULT_LINE_MS) : 0;

	const stream = useCamera(
		!isCameraOff && phase !== "left",
		useCallback(() => {
			setIsCameraOff(true);
			setCameraError("無法使用攝影機。請確認瀏覽器的攝影機權限。");
		}, [])
	);
	const level = useLineAudio(
		isMeeting ? spoken : null,
		audioOn,
		useCallback(() => setAudioOn(false), [])
	);

	useEffect(() => {
		document.title = `${PRODUCT_NAME} 原型 · 示範模式`;
		if (initial.audioAllowed) {
			preloadLineAudio();
		}
	}, [initial.audioAllowed]);

	// Scripted participants act on a timer; the person at the keyboard is never rushed.
	useEffect(() => {
		if (!isMeeting || !beat || isViewerTurn || (!autoplay && !beat.timed)) {
			return;
		}
		const startedAt = lastActionAt || Date.now();
		let deadline = beat.id === "b-close" && pollOpenedAt ? pollOpenedAt + demo.pollWindowSec * 1000 : startedAt + beat.delayMs;
		if (lineAt === lastActionAt && lineAt > 0 && !beat.timed) {
			// Let whoever is talking finish before the next thing happens.
			deadline = Math.max(deadline, lineAt + lineMs + 450);
		}
		const timer = window.setTimeout(() => act(beat.action), Math.max(0, deadline - Date.now()));
		return () => window.clearTimeout(timer);
	}, [act, autoplay, beat, demo.pollWindowSec, isMeeting, isViewerTurn, lastActionAt, lineAt, lineMs, pollOpenedAt]);

	// --- What this viewer sees -----------------------------------------------------

	const proposals = useMemo(() => visibleProposals(demo, viewer, nameOf), [demo, viewer]);
	const prompts = useMemo(() => promptsFor(demo, viewer), [demo, viewer]);
	const notices = useMemo(() => noticesFor(demo, viewer), [demo, viewer]);
	const museum = demo.proposals.find(proposal => proposal.id === PROPOSAL_IDS.museum);
	const museumReason = demo.reasons.find(reason => reason.proposalId === PROPOSAL_IDS.museum)?.text;
	const myNotes = demo.notes.filter(note => note.personId === viewer);
	const pollTotalMs = demo.pollWindowSec * 1000;
	const pollRemainingMs = pollOpenedAt && now ? Math.max(0, pollOpenedAt + pollTotalMs - now) : pollTotalMs;
	const condition = CONDITIONS.find(candidate => candidate.id === demo.condition) ?? CONDITIONS[0];
	const isSpeakingNow = lineAt === 0 || !now || now < lineAt + lineMs;
	const speakingId = lastLine && isSpeakingNow ? demo.speakerId : null;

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
		}))
	}));

	const renderPrompt = (entry: PromptEntry): ReactNode => {
		switch (entry.kind) {
			case "similar-cue":
				return (
					<SimilarCueCard
						pokeHint={entry.canPoke ? `目前是條件 ${condition.id}：${condition.hint}` : undefined}
						onPoke={entry.canPoke ? () => act({ type: "cueResponse", personId: viewer, choice: "poke" }) : undefined}
						onKeep={() => act({ type: "cueResponse", personId: viewer, choice: "keep" })}
						onDismiss={() => act({ type: "cueResponse", personId: viewer, choice: "dismissed" })}
					/>
				);
			case "speaker-poke":
				return <SpeakerPokeCard onInvite={() => act({ type: "speakerInvite", choice: "invite" })} onLater={() => act({ type: "speakerInvite", choice: "later" })} />;
			case "share-prompt":
				return (
					<SharePromptCard
						proposalTitle={entry.proposalTitle}
						onShare={() => act({ type: "shareProposal", personId: viewer, choice: "share" })}
						onWait={() => act({ type: "shareProposal", personId: viewer, choice: "wait" })}
					/>
				);
			case "quick-poll":
				return (
					<QuickPollCard
						proposalTitle={museum?.title ?? ""}
						proposalReason={museumReason}
						options={POLL_VOTES.map(vote => ({ id: vote, label: POLL_VOTE_LABEL[vote] }))}
						selectedId={entry.vote}
						remainingMs={pollRemainingMs}
						totalMs={pollTotalMs}
						onVote={vote => act({ type: "pollVote", personId: viewer, vote: vote as PollVote })}
					/>
				);
			case "poll-status":
				return <PollStatusCard remainingMs={pollRemainingMs} totalMs={pollTotalMs} />;
			case "poll-outcome":
				return (
					<PollOutcomeCard
						proposalTitle={museum?.title ?? ""}
						onShare={() => act({ type: "shareProposal", personId: viewer, choice: "share" })}
						onWait={() => act({ type: "shareProposal", personId: viewer, choice: "wait" })}
					/>
				);
			case "ask":
				return (
					<AskCard proposalTitle={museum?.title ?? ""} proposalReason={museumReason} position={entry.position} onRespond={response => act({ type: "askResponse", personId: viewer, ...response })} />
				);
			case "ask-progress":
				return <AskProgressCard position={entry.position} total={entry.total} />;
			case "check-in":
				return <CheckInCard round={entry.round} summary={entry.summary} response={entry.response} onRespond={choice => act({ type: "checkInResponse", personId: viewer, choice })} />;
		}
	};

	const isPromptTabOpen = panelId === "omni" && omniTab === "prompts";
	const openPrompts = prompts.filter(entry => entry.state === "pending" || entry.state === "live");
	// Stacking rule: newest card nearest the corner, at most two at once; the rest wait in the
	// history. While the history tab is open the same cards are answerable there, so no
	// duplicates pop up over someone who is reading or typing in the panel.
	const cardEntries = isPromptTabOpen ? [] : openPrompts.filter(entry => !hidden.includes(entry.id)).slice(-MAX_CARDS);
	const hide = useCallback((id: string) => setHidden(items => (items.includes(id) ? items : [...items, id])), []);
	const cardItems = cardEntries.map(entry => ({
		id: entry.id,
		node: (
			<CardSurface variant="toast" onClose={() => hide(entry.id)}>
				{renderPrompt(entry)}
			</CardSurface>
		)
	}));
	const shownNotices = notices.filter(notice => !hidden.includes(notice.id)).slice(-2);
	const noticeItems = shownNotices.map(notice => ({ id: notice.id, node: <NoticeToast text={notice.text} isPrivate={notice.tone === "private"} /> }));
	const presentCards = usePresence(isMeeting ? cardItems : []);
	const presentNotices = usePresence(isMeeting ? noticeItems : [], 150);

	// Unanswered cards and notices do not stay on screen forever when the script is running
	// on its own. When stepping manually nothing times out.
	const lingerKey = [...cardEntries.filter(entry => entry.state === "pending").map(entry => `c:${entry.id}`), ...shownNotices.map(notice => `n:${notice.id}`)].join("|");
	useEffect(() => {
		if (!isMeeting || !autoplay || !lingerKey) {
			return;
		}
		const timers = lingerKey.split("|").map(item => window.setTimeout(() => hide(item.slice(2)), item.startsWith("c:") ? CARD_LINGER_MS : NOTICE_LINGER_MS));
		return () => timers.forEach(timer => window.clearTimeout(timer));
	}, [autoplay, hide, isMeeting, lingerKey]);

	// Anything that left the screen unanswered, or was never shown, counts as unread until
	// the history is opened.
	const onScreen = new Set([...cardEntries.map(entry => entry.id), ...shownNotices.map(notice => notice.id)]);
	const unreadIds = [...prompts.filter(entry => entry.state === "pending" || entry.state === "expired").map(entry => entry.id), ...notices.map(notice => notice.id)].filter(
		id => !onScreen.has(id) && !seen.includes(id)
	);
	const unread = isPromptTabOpen ? 0 : unreadIds.length;
	const markAllSeen = () => setSeen([...prompts.map(entry => entry.id), ...notices.map(notice => notice.id)]);

	// --- Actions ---------------------------------------------------------------------

	const showPanel = (id: PanelId | null, tab: OmniTab = omniTab) => {
		if (isPromptTabOpen || (id === "omni" && tab === "prompts")) {
			markAllSeen();
		}
		setPanelId(id);
		if (id) {
			setShownPanelId(id);
		}
		if (id === "omni") {
			setOmniTab(tab);
		}
	};
	const togglePanel = (id: PanelId) => showPanel(panelId === id ? null : id);

	const openPrivateNote = (target: NoteTarget) => {
		setNoteTarget(target);
		showPanel("omni", "notes");
		// Wait for the panel to be interactive before moving focus into it.
		window.setTimeout(() => noteInputRef.current?.focus({ preventScroll: true }), 60);
	};

	const restart = (nextCondition: Condition = demo.condition, stage: StageId = "intro") => {
		const fresh = createInitialState(nextCondition, { pollWindowSec: demo.pollWindowSec, checkInIntervalSec: demo.checkInIntervalSec });
		dispatchPage({ kind: "replace", demo: fastForward(fresh, stage), at: timestamp() });
		setHidden([]);
		setSeen([]);
		writeParams({ condition: nextCondition, stage });
	};

	const changeViewer = (personId: PersonId) => {
		setViewer(personId);
		setNoteTarget({ kind: "new" });
		setHidden([]);
		setSeen([]);
		writeParams({ as: personId });
	};

	const toggleAutoplay = () => {
		dispatchPage({ kind: "touch", at: Date.now() });
		setAutoplay(value => !value);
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

	const sendReaction = (emoji: string) => {
		const id = `reaction-${timestamp()}`;
		setReactions(items => [...items, { id, emoji, name: PEOPLE[viewer].name, offset: (items.length % 4) * 52 }]);
		window.setTimeout(() => setReactions(items => items.filter(item => item.id !== id)), 2700);
	};

	const join = () => {
		dispatchPage({ kind: "touch", at: Date.now() });
		// The click on "join" is the gesture that lets the browser play the scripted voices.
		setAudioOn(initial.audioAllowed);
		if (initial.audioAllowed) {
			unlockLineAudio();
		}
		withViewTransition(() =>
			flushSync(() => {
				setJoinedFromLobby(true);
				setPhase("meeting");
			})
		);
	};

	const leave = () => {
		setIsReactionBarOpen(false);
		withViewTransition(() => flushSync(() => setPhase("left")));
	};

	const backToLobby = () => {
		dispatchPage({ kind: "replace", demo: createInitialState(demo.condition, { pollWindowSec: demo.pollWindowSec, checkInIntervalSec: demo.checkInIntervalSec }), at: timestamp() });
		setHidden([]);
		setSeen([]);
		setPanelId(null);
		setIsHandRaised(false);
		writeParams({ stage: null, phase: null });
		withViewTransition(() => flushSync(() => setPhase("lobby")));
	};

	// Keyboard: Esc backs out of the topmost thing; D and → are presenter shortcuts.
	const newestCardId = cardEntries.at(-1)?.id;
	useEffect(() => {
		if (!isMeeting) {
			return;
		}
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) {
				return;
			}
			if (event.key === "Escape") {
				if (isReactionBarOpen) {
					setIsReactionBarOpen(false);
				} else if (isConsoleOpen) {
					setIsConsoleOpen(false);
				} else if (panelId) {
					(document.activeElement as HTMLElement | null)?.blur();
					setPanelId(null);
				} else if (newestCardId) {
					hide(newestCardId);
				}
				return;
			}
			if ((event.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]")) {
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
	}, [act, beat, hide, initial.console, isConsoleOpen, isMeeting, isReactionBarOpen, newestCardId, panelId]);

	// --- Screens around the meeting ----------------------------------------------------

	if (phase === "lobby") {
		return (
			<MeetLobby
				productName={PRODUCT_NAME}
				meetingTitle={MEETING_TITLE}
				people={PERSON_ORDER.map(personId => PEOPLE[personId])}
				selfId={viewer}
				onSelfChange={personId => changeViewer(personId as PersonId)}
				isMuted={isMuted}
				isCameraOff={isCameraOff}
				onToggleMic={() => setIsMuted(value => !value)}
				onToggleCamera={() => {
					setCameraError(null);
					setIsCameraOff(value => !value);
				}}
				stream={stream}
				cameraError={cameraError}
				onJoin={join}
				footnote="示範模式 · 其他三位是腳本模擬"
			/>
		);
	}

	if (phase === "left") {
		return (
			<MeetLeft
				productName={PRODUCT_NAME}
				onRejoin={() => {
					dispatchPage({ kind: "touch", at: Date.now() });
					withViewTransition(() => flushSync(() => setPhase("meeting")));
				}}
				onHome={backToLobby}
			/>
		);
	}

	// --- The meeting ---------------------------------------------------------------------

	const controls: MeetControl[] = [
		{ id: "mic", label: isMuted ? "開啟麥克風" : "關閉麥克風", icon: isMuted ? MicOff : Mic, tone: isMuted ? "off" : "default", pressed: !isMuted, onClick: () => setIsMuted(value => !value) },
		{
			id: "camera",
			label: isCameraOff ? "開啟攝影機" : "關閉攝影機",
			icon: isCameraOff ? VideoOff : Video,
			tone: isCameraOff ? "off" : "default",
			pressed: !isCameraOff,
			onClick: () => {
				setCameraError(null);
				setIsCameraOff(value => !value);
			}
		},
		{ id: "share", label: "分享螢幕畫面（示範模式沒有作用）", icon: MonitorUp, onClick: () => undefined },
		{
			id: "reactions",
			label: "傳送回應",
			icon: Smile,
			tone: isReactionBarOpen ? "on" : "default",
			pressed: isReactionBarOpen,
			onClick: () => setIsReactionBarOpen(value => !value)
		},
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
			tone: panelId === "omni" && omniTab === "notes" ? "on" : "default",
			pressed: panelId === "omni" && omniTab === "notes",
			accentDot: !(panelId === "omni" && omniTab === "notes"),
			onClick: () => (panelId === "omni" && omniTab === "notes" ? showPanel(null) : openPrivateNote(noteTarget))
		},
		{ id: "more", label: "更多選項（示範模式沒有作用）", icon: EllipsisVertical, onClick: () => undefined },
		{ id: "leave", label: "退出通話", icon: Phone, tone: "danger", onClick: leave }
	];

	const sideButtons: MeetSideButton[] = [
		{ id: "info", label: "會議詳細資料", icon: Info, active: panelId === "info", onClick: () => togglePanel("info") },
		{ id: "people", label: "參與者", icon: Users, badge: PERSON_ORDER.length, active: panelId === "people", onClick: () => togglePanel("people") },
		{ id: "chat", label: "與所有人進行即時通訊", icon: MessageSquare, active: panelId === "chat", onClick: () => togglePanel("chat") },
		{ id: "omni", label: `${PRODUCT_NAME}：提案、筆記與 AI 提示`, icon: Shapes, badge: unread || undefined, badgeTone: "unread", active: panelId === "omni", onClick: () => togglePanel("omni") }
	];

	const isTileMuted = (personId: PersonId) => (personId === viewer ? isMuted && speakingId !== personId : speakingId !== personId);
	const stage = currentStage(demo);
	const checkInRemaining = beat?.id === "checkin-open" && autoplay && lastActionAt && now ? Math.max(0, Math.ceil((lastActionAt + beat.delayMs - now) / 1000)) : null;

	let panel: ReactNode;
	if (shownPanelId === "omni") {
		const historyRows = [
			...prompts
				.filter(entry => entry.state === "done" || entry.state === "expired")
				.map(entry => <PromptHistoryRow key={entry.id} title={entry.title} resolution={entry.resolution} tone={entry.state === "done" ? "answered" : "missed"} />),
			...notices.map(notice => <PromptHistoryRow key={notice.id} title={notice.text} resolution={notice.tone === "private" ? "只有你看得到" : "所有人都看得到"} tone="note" />)
		];
		panel = (
			<>
				<PanelTabs
					tabs={[
						{ id: "proposals", label: "提案與理由" },
						{ id: "notes", label: "我的筆記" },
						{ id: "prompts", label: "AI 提示", badge: openPrompts.filter(entry => entry.state === "pending").length || undefined }
					]}
					activeId={omniTab}
					onChange={tabId => showPanel("omni", tabId as OmniTab)}
				/>
				<PanelBody tabKey={omniTab}>
					{omniTab === "proposals" && <ProposalsPanel proposals={panelProposals} onAddReason={openPrivateNote} />}
					{omniTab === "notes" && (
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
					)}
					{omniTab === "prompts" && (
						<PromptLogPanel
							waiting={openPrompts.map(entry => (
								<CardSurface variant="log" key={entry.id}>
									{renderPrompt(entry)}
								</CardSurface>
							))}
							history={historyRows}
						/>
					)}
				</PanelBody>
			</>
		);
	} else if (shownPanelId === "people") {
		panel = (
			<PanelBody>
				<PeoplePanel people={PERSON_ORDER.map(personId => ({ ...PEOPLE[personId], isSelf: personId === viewer, isMuted: isTileMuted(personId) }))} />
			</PanelBody>
		);
	} else if (shownPanelId === "chat") {
		panel = (
			<PanelBody>
				<PanelPlaceholder>示範模式沒有聊天訊息。想法請用控制列的「私下告訴 AI」。</PanelPlaceholder>
			</PanelBody>
		);
	} else {
		panel = (
			<PanelBody>
				<div className="space-y-3 text-[13px] leading-5 text-[#444746]">
					<p className="text-sm font-medium text-[#1f1f1f]">{MEETING_TITLE}</p>
					<p>{PRODUCT_NAME} 互動原型的示範模式。四位參與者、台詞與 AI 的判斷都是預先寫好的腳本，沒有連到後端。</p>
					<p>按 D 開關示範控制台，按 → 推進下一步，按 Esc 關閉面板或收起提示。</p>
				</div>
			</PanelBody>
		);
	}

	const showSoundPrompt = initial.audioAllowed && !audioOn;

	return (
		<MeetShell
			title={MEETING_TITLE}
			clock={formatClock(now)}
			controls={controls}
			sideButtons={sideButtons}
			isPanelOpen={panelId !== null}
			panelTitle={PANEL_TITLE[shownPanelId]}
			panelKey={shownPanelId}
			panel={panel}
			onPanelClose={() => showPanel(null)}
			isEntering={joinedFromLobby}
			aboveControls={
				isReactionBarOpen && (
					<div
						className="meet-pop-in absolute bottom-full left-[calc(50%-175px)] z-30 mb-3 flex w-[350px] justify-center gap-1 rounded-full bg-[#333537] p-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.5)]"
						role="toolbar"
						aria-label="傳送回應"
						data-testid="reaction-bar"
					>
						{REACTIONS.map(emoji => (
							<button
								key={emoji}
								type="button"
								onClick={() => sendReaction(emoji)}
								aria-label={`傳送 ${emoji}`}
								className="grid h-10 w-10 place-items-center rounded-full text-2xl transition-transform duration-150 ease-[cubic-bezier(0.2,0,0,1)] hover:scale-125 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa] active:scale-95"
							>
								{emoji}
							</button>
						))}
					</div>
				)
			}
			stage={
				<SimulatedStage
					tiles={PERSON_ORDER.map(personId => ({
						id: personId,
						name: PEOPLE[personId].name,
						initial: PEOPLE[personId].initial,
						color: PEOPLE[personId].color,
						isSelf: personId === viewer,
						isSpeaking: speakingId === personId,
						isMuted: isTileMuted(personId),
						hasRaisedHand: personId === viewer && isHandRaised,
						stream: personId === viewer ? stream : null
					}))}
					captions={
						captionsOn
							? demo.transcript.slice(-2).map(line => ({ id: line.id, speaker: nameOf(line.speakerId), initial: PEOPLE[line.speakerId].initial, color: PEOPLE[line.speakerId].color, text: line.text }))
							: undefined
					}
					reactions={reactions}
					level={level}
				/>
			}
			stageOverlay={
				<>
					{showSoundPrompt && (
						<div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center">
							<button
								type="button"
								onClick={() => {
									unlockLineAudio();
									setAudioOn(true);
								}}
								data-testid="sound-prompt"
								className="meet-pop-in pointer-events-auto flex h-10 items-center gap-2 rounded-full bg-[#e3e3e3] pl-3 pr-4 text-[13px] font-medium text-[#1f1f1f] shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-colors duration-200 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a8c7fa]"
							>
								<VolumeX className="h-[18px] w-[18px]" />
								聲音已關閉，按這裡開啟參與者的聲音
							</button>
						</div>
					)}
					{(cameraError || presentNotices.length > 0) && (
						<div className={cn("absolute left-3 z-10 flex flex-col gap-2", captionsOn ? "bottom-[116px]" : "bottom-3")} data-testid="notices">
							{cameraError && (
								<div className="meet-snack">
									<NoticeToast text={cameraError} isPrivate />
								</div>
							)}
							{presentNotices.map(({ item, leaving }) => (
								<div key={item.id} className="meet-snack" data-leaving={leaving ? "" : undefined}>
									{item.node}
								</div>
							))}
						</div>
					)}
					{/* Not a live region: cards never take focus or interrupt typing; the badge announces them. */}
					<div className="absolute bottom-3 right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col items-end" data-testid="cards">
						{presentCards.map(({ item, leaving }) => (
							<div key={item.id} className="meet-toast" data-leaving={leaving ? "" : undefined} inert={leaving}>
								{item.node}
							</div>
						))}
					</div>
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
								"meet-press absolute left-6 top-6 z-40 grid h-8 w-8 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa]",
								isConsoleOpen ? "bg-[#a8c7fa] text-[#062e6f]" : "bg-black/30 text-white/60 hover:bg-black/50 hover:text-white"
							)}
						>
							{isConsoleOpen ? <X className="h-4 w-4" /> : <SlidersHorizontal className="h-4 w-4" />}
						</button>
						{isConsoleOpen && (
							<div
								className="meet-pop-in absolute left-6 top-16 z-40 w-[340px] space-y-3 rounded-2xl bg-[#1e1f20]/[0.97] p-4 text-xs text-[#c4c7c5] shadow-[0_8px_30px_rgba(0,0,0,0.6)] ring-1 ring-white/10"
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
												setHidden([]);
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
								<div className="flex flex-wrap gap-1.5 border-t border-white/10 pt-3">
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
									<ConsoleButton
										onClick={() => {
											unlockLineAudio();
											setAudioOn(value => !value);
										}}
										active={audioOn}
										testId="audio-toggle"
									>
										{audioOn ? <Volume2 className="mr-1 inline h-3 w-3" /> : <VolumeX className="mr-1 inline h-3 w-3" />}
										{audioOn ? "聲音開" : "靜音"}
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
				"meet-press rounded-md px-2 py-1 font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa] disabled:opacity-40",
				active ? "bg-[#a8c7fa] text-[#062e6f]" : "bg-white/[0.08] text-[#e3e3e3] hover:bg-white/15"
			)}
		>
			{children}
		</button>
	);
}

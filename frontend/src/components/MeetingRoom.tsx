import type { DragEndEvent, UniqueIdentifier } from "@dnd-kit/core";
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor, useDroppable, useSensor, useSensors, type CollisionDetection } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
	AlertCircle,
	Bell,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	GripVertical,
	Info,
	Keyboard,
	Loader2,
	Lock,
	Maximize,
	Maximize2,
	MessageSquare,
	Mic,
	MicOff,
	Minimize,
	Minimize2,
	PanelRightOpen,
	PanelTopClose,
	Radio,
	Upload,
	UserRound,
	Users,
	Video,
	Volume2,
	ZoomIn
} from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useAudioStream } from "../hooks/useAudioStream";
import { useDialogFocus } from "../hooks/useDialogFocus";
import { isPressableTarget, useKeyboardNavigationRef } from "../hooks/useKeyboardNavigationRef";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useParticipantIdentity } from "../hooks/useParticipantIdentity";
import { usePresenceWebSocket } from "../hooks/usePresenceWebSocket";
import { useWebSocket } from "../hooks/useWebSocket";
import { announce } from "../lib/announce";
import { AUDIO_TRANSCRIPTION_DISABLED_MESSAGE, describeAudioError, describeOwnMicStatus } from "../lib/audioErrorMessage";
import { getKeyboardShortcutTarget, isEditableShortcutTarget, shouldHandleExperimentSpaceShortcut } from "../lib/keyboardShortcuts";
import { getNextMicModeAfterPublicActivation } from "../lib/micMode";
import { isValidParticipantId } from "../lib/participantDefaults";
import { getParticipantTranscriptionEnabled } from "../lib/presenceParticipants";
import { createRankingAnnouncements, describePlace, findServerMove, RANKING_CUTOFF_DROP_PREFIX, RANKING_INSTRUCTIONS, type ServerRanking } from "../lib/rankingAnnouncements";
import { getRankingComponentGroups } from "../lib/rankingComponentGroups";
import { getRankingOwnerLabel, isOwnedRankingItem } from "../lib/rankingOwnership";
import { getRankingInteractionState, type RankingScope } from "../lib/rankingPhasePermissions";
import {
	DEFAULT_SESSION_PHASE,
	getSessionPhaseHint,
	getSessionPhaseLabel,
	isGroupPhase,
	isPrivatePhase1,
	isPrivatePhase2,
	normalizeSessionPhase,
	normalizeSessionPhaseOptions,
	type SessionPhase
} from "../lib/sessionPhase";
import {
	getActionDetailHint,
	getActionReferenceDescription,
	getComponentReferenceDescription,
	getComponentReferenceMeta,
	getTaskReferenceLabel,
	type TaskReferenceOption
} from "../lib/taskItemReference";
import {
	clampVisibleTaskPaneSplitRatio,
	getTaskPaneSplitRatioFromKeyboard,
	getTaskPaneSplitRatioFromPointerDelta,
	getTaskPaneSplitTracks,
	TASK_PANE_SEPARATOR_TRACK,
	type TaskPaneCollapsedSide
} from "../lib/taskPaneSplit";
import { buildTaskReferenceImageSrc } from "../lib/taskReferenceImage";
import { cn } from "../lib/utils";
import { fetchTaskConfig, parseSpreadsheetTaskItems, type Phase1BuilderConfig, type TaskConfigItem, type TaskPaneLayoutConfig } from "../services/api";
import type { BoardTab, MicMode } from "../types";
import { JitsiRoom, type JitsiAudioSnapshot, type JitsiConnectionStatus } from "./JitsiRoom";
import { ItemsBelowHint } from "./meeting/ItemsBelowHint";
import { MeetingViewNav, type MeetingView } from "./meeting/MeetingViewNav";
import { StatusBanner } from "./meeting/StatusBanner";
import { PrivateBoard, type PrivateBoardHandle } from "./private-board/PrivateBoard";
import { formatUnreadCount, type IdeaBlockUnreadState } from "./private-board/unreadIdeaBlocks";
import { PrivatePhaseTaskItemsPanel } from "./PrivatePhaseTaskItemsPanel";
import { Button } from "./ui/Button";
import { ShortcutKey } from "./ui/ShortcutKey";

interface LostAtSeaItem {
	id: string;
	label: string;
	description: string;
	rank: number;
	imageTitle: string;
	componentId: string;
	componentLabel: string;
	actionId: string;
	actionLabel: string;
	sourceUserIds: number[];
}

type TaskPaneContent = "task-instructions" | "phase-task-items" | "private-ranking" | "public-ranking";
type TaskLoadStatus = "loading" | "ready" | "error";
type TaskSplitDirection = "horizontal" | "vertical";

interface TaskPaneLeaf {
	type: "leaf";
	id: string;
	content: TaskPaneContent;
}

interface TaskPaneSplit {
	type: "split";
	id: string;
	direction: TaskSplitDirection;
	ratio: number;
	first: TaskPaneNode;
	second: TaskPaneNode;
}

type TaskPaneNode = TaskPaneLeaf | TaskPaneSplit;

const EMPTY_JITSI_AUDIO_SNAPSHOT: JitsiAudioSnapshot = {
	participants: [],
	dominantSpeakerId: null,
	connected: false
};

interface RankingSnapshot {
	revision: number;
	items: string[];
	change_count?: number;
}

interface RankingCompletionState {
	type: "ranking_completion_state";
	current_phase: string;
	completed_participant_ids?: string[];
	completed_count: number;
	total_count: number;
	is_completed: boolean;
	has_next_phase: boolean;
	timestamp_ms?: number;
}

function isTaskConfigItemList(value: unknown): value is TaskConfigItem[] {
	return Array.isArray(value) && value.every(item => typeof item === "object" && item !== null && "id" in item && typeof item.id === "string" && "label" in item && typeof item.label === "string");
}

const jitsiBaseUrl = import.meta.env.VITE_JITSI_BASE_URL || "https://meet.omni.observe.tw";
const DEFAULT_PRIVATE_BOARD_WIDTH = 500;
const MIN_PRIVATE_BOARD_WIDTH = 420;
const MIN_MEETING_COLUMN_WIDTH = 640;
const PRIVATE_BOARD_WIDTH_STORAGE_KEY = "omni.meeting.privateBoardWidth";
const MIN_JITSI_HEIGHT = 150;
const MIN_NOTES_HEIGHT = 340;
// By default the notes keep enough room for two floating cues and the newest idea above them.
const PREFERRED_NOTES_HEIGHT = 520;
// Two rows of tiles above the notes; taller only adds empty space around the faces.
const PREFERRED_JITSI_VIEWPORT_RATIO = 0.33;
const PREFERRED_JITSI_MAX_HEIGHT = 284;
const MEETING_VERTICAL_PADDING = 32;
const JITSI_RESIZE_HANDLE_HEIGHT = 16;
const PHASE_NOTICE_MS = 8000;
const PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD = 3;
const MAX_TASK_PANES = 3;
const RANK_OPTION_UNCHANGED = "unchanged";
const CAPSTONE_TASK_ID = "multimedia-hci-capstone";
const CAPSTONE_TASK_TITLE = "Multimedia and Human Computer Interaction Capstone";
const CAPSTONE_TASK_DETAIL = "Upload an XLSX/CSV/TSV item list with topic and discription columns, then rank the uploaded topics by importance. Two-row topic/discription sheets are also supported.";
const TASK_PANE_CONTENT_LABELS: Record<TaskPaneContent, string> = {
	"task-instructions": "任務說明",
	"phase-task-items": "改善項目",
	"private-ranking": "Private 排序",
	"public-ranking": "Public 排序"
};
const TASK_PANE_OWNERSHIP: Partial<Record<TaskPaneContent, string>> = {
	"private-ranking": "你的排序",
	"public-ranking": "全組共用"
};
const ITEM_DESCRIPTIONS: Record<string, string> = {
	sextant: "航海上用來測量天體或地平線角度的儀器。",
	shaving_mirror: "小型鏡子，通常用來刮鬍子或整理儀容。",
	water_container: "一桶可飲用的淡水，容量約 20L。",
	mosquito_net: "掛在睡覺區域外的細網布，通常用來防蚊蟲。",
	emergency_rations: "可長時間保存的軍用罐裝或包裝食品。",
	sea_chart: "紙本海圖，標示太平洋海域與島嶼位置。",
	floating_cushion: "可漂浮的方形坐墊，通常作為船上安全裝備。",
	petrol: "汽油與機油混合的燃料，通常供小型引擎使用。",
	receive_only_radio: "小型收音機，通常用來接收廣播。",
	shark_repellent: "標示為可驅避鯊魚的罐裝或包裝用品。",
	waterproof_sheet: "不透明、防水的塑膠布，面積約 2m²。",
	rum: "酒精濃度約 80% 的蘭姆酒，容量約 1L。",
	rope: "尼龍材質的繩子，長度約 5m。",
	chocolate_bars: "兩盒一般巧克力棒。",
	fishing_rod: "包含魚線、魚鉤等用品的釣魚工具組。"
};

function createInitialItems(items: TaskConfigItem[]): LostAtSeaItem[] {
	return items.map((item, index) => createLostAtSeaItem(item, index));
}

function slugifyTaskItemId(value: string, fallback: string) {
	const slug = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, "_")
		.replace(/^_+|_+$/g, "");
	return slug || fallback;
}

function splitDelimitedLine(line: string, delimiter: string) {
	const cells: string[] = [];
	let current = "";
	let quoted = false;
	for (let index = 0; index < line.length; index += 1) {
		const character = line[index];
		const nextCharacter = line[index + 1];
		if (character === '"' && quoted && nextCharacter === '"') {
			current += '"';
			index += 1;
			continue;
		}
		if (character === '"') {
			quoted = !quoted;
			continue;
		}
		if (character === delimiter && !quoted) {
			cells.push(current.trim());
			current = "";
			continue;
		}
		current += character;
	}
	cells.push(current.trim());
	return cells;
}

function parseDelimitedTaskItems(text: string): TaskConfigItem[] {
	const lines = text
		.replace(/^\uFEFF/, "")
		.split(/\r?\n/)
		.map(line => line.trim())
		.filter(Boolean);
	if (lines.length === 0) {
		return [];
	}
	const delimiter = lines.some(line => line.includes("\t")) ? "\t" : ",";
	const rows = lines.map(line => splitDelimitedLine(line, delimiter));
	const transposedItems = parseTransposedTopicItems(rows);
	if (transposedItems.length > 0) {
		return transposedItems;
	}
	const firstRow = rows[0].map(cell => cell.trim().toLowerCase());
	const headerKeys = new Set(["id", "topic", "item", "title", "name", "label", "label_zh", "label_en", "discription", "description", "description_zh"]);
	const headers = firstRow.some(cell => headerKeys.has(cell)) ? firstRow : [];
	const dataRows = rows.slice(1);
	const findColumn = (...keys: string[]) => headers.findIndex(header => keys.includes(header));
	const idColumn = findColumn("id");
	const labelColumn = findColumn("topic", "item", "title", "name", "label", "label_zh", "label_en");
	const descriptionColumn = findColumn("discription", "description", "description_zh");
	const seenIds = new Set<string>();

	return dataRows.flatMap((row, index) => {
		const rawLabel = (labelColumn >= 0 ? row[labelColumn] : row[0])?.trim() || "";
		if (!rawLabel) {
			return [];
		}
		const rawId = (idColumn >= 0 ? row[idColumn] : "")?.trim() || rawLabel;
		const baseId = slugifyTaskItemId(rawId, `capstone_item_${index + 1}`);
		let id = baseId;
		let suffix = 2;
		while (seenIds.has(id)) {
			id = `${baseId}_${suffix}`;
			suffix += 1;
		}
		seenIds.add(id);
		const description = (descriptionColumn >= 0 ? row[descriptionColumn] : row[1])?.trim() || "";
		return [
			{
				id,
				label: rawLabel,
				label_zh: rawLabel,
				label_en: rawLabel,
				description_zh: description,
				aliases: [],
				image_title: rawLabel,
				image_bg: "#f8fafc",
				image_fg: "#334155",
				image_mark: String(index + 1)
			}
		];
	});
}

function parseTransposedTopicItems(rows: string[][]): TaskConfigItem[] {
	if (rows.length < 2 || rows[0][0]?.trim().toLowerCase() !== "topic") {
		return [];
	}
	const descriptionHeader = rows[1][0]?.trim().toLowerCase();
	if (!["discription", "description", "description_zh"].includes(descriptionHeader || "")) {
		return [];
	}
	const seenIds = new Set<string>();
	const items: TaskConfigItem[] = [];
	const columnCount = Math.max(rows[0].length, rows[1].length);
	for (let columnIndex = 1; columnIndex < columnCount; columnIndex += 1) {
		const label = rows[0][columnIndex]?.trim() || "";
		if (!label) {
			continue;
		}
		const baseId = slugifyTaskItemId(label, `capstone_item_${columnIndex}`);
		let id = baseId;
		let suffix = 2;
		while (seenIds.has(id)) {
			id = `${baseId}_${suffix}`;
			suffix += 1;
		}
		seenIds.add(id);
		items.push({
			id,
			label,
			label_zh: label,
			label_en: label,
			description_zh: rows[1][columnIndex]?.trim() || "",
			aliases: [],
			image_title: label,
			image_bg: "#f8fafc",
			image_fg: "#334155",
			image_mark: String(items.length + 1)
		});
	}
	return items;
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
	let binary = "";
	const bytes = new Uint8Array(buffer);
	bytes.forEach(byte => {
		binary += String.fromCharCode(byte);
	});
	return window.btoa(binary);
}

function isCapstoneSessionName(sessionName: string) {
	const normalizedSessionName = sessionName.trim().toLowerCase();
	return normalizedSessionName === CAPSTONE_TASK_ID || normalizedSessionName.startsWith(`${CAPSTONE_TASK_ID}-`);
}

function createLostAtSeaItem(item: TaskConfigItem, index: number): LostAtSeaItem {
	return {
		id: item.id,
		label: item.label,
		description: item.description_zh || ITEM_DESCRIPTIONS[item.id] || "",
		rank: index + 1,
		imageTitle: item.image_title || item.label_en || item.label,
		componentId: item.component_id || "",
		componentLabel: item.component_label || "",
		actionId: item.action_id || "",
		actionLabel: item.action_label || "",
		sourceUserIds: Array.isArray(item.source_user_ids) ? item.source_user_ids : []
	};
}

function isCallDownStatus(status: JitsiConnectionStatus) {
	return status === "unavailable" || status === "closed";
}

function MicStatusIndicator({
	snapshot,
	ownStatus,
	ownTone,
	isCallDown,
	isSessionDown,
	isPublic
}: {
	snapshot: JitsiAudioSnapshot;
	ownStatus: string;
	isCallDown: boolean;
	isSessionDown: boolean;
	isPublic: boolean;
	ownTone: "active" | "idle" | "warning" | "error";
}) {
	const activeSpeaker = snapshot.participants.find(participant => participant.isDominant && !participant.isMuted) ?? snapshot.participants.find(participant => participant.isDominant);
	const openMics = snapshot.participants.filter(participant => !participant.isMuted);
	// The same shapes as on the two speech buttons, so the current mode does not rest on wording alone.
	const OwnModeIcon = isPublic ? Mic : Radio;
	const statusLabel = isCallDown
		? "視訊未連線，其他人聽不到你"
		: !snapshot.connected
			? "視訊連線中"
			: activeSpeaker
				? `${isSessionDown ? "視訊仍連線，" : ""}發言中：${activeSpeaker.displayName}`
				: "目前無人發言";

	return (
		<div
			className="grid min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground md:text-sm md:leading-5"
			title={openMics.length > 0 ? `你：${ownStatus}。${statusLabel}。已開麥：${openMics.map(participant => participant.displayName).join("、")}` : `你：${ownStatus}。${statusLabel}`}
		>
			<p className="flex min-w-0 items-center gap-1.5" role="status">
				{ownTone === "active" ? (
					<OwnModeIcon className={cn("h-3.5 w-3.5 shrink-0", isPublic ? "text-destructive" : "text-emerald-700")} aria-hidden="true" />
				) : (
					<span className={cn("mx-[3px] h-2 w-2 shrink-0 rounded-full", ownTone === "idle" ? "bg-muted-foreground" : ownTone === "warning" ? "bg-amber-500" : "bg-destructive")} aria-hidden="true" />
				)}
				{/* The note after the status wraps out of sight as a whole where it does not fit, so it never moves the buttons. */}
				<span
					className={cn(
						"flex h-5 min-w-0 flex-1 flex-wrap overflow-hidden text-sm font-semibold rail:h-auto rail:text-[13px]",
						ownTone === "error" ? "text-destructive" : ownTone === "warning" ? "text-amber-800" : "text-foreground"
					)}
				>
					<span className="max-w-full truncate rail:whitespace-normal">你：{ownStatus}</span>
					{isPublic && ownTone === "active" && !isCallDown && <span className="whitespace-nowrap rail:hidden">，結束後回到悄悄話</span>}
				</span>
			</p>
			<p className={cn("flex min-w-0 items-center gap-1.5", isSessionDown && "rail:hidden")}>
				<Volume2 className={cn("mx-px h-3 w-3 shrink-0", activeSpeaker && "text-emerald-700")} aria-hidden="true" />
				<span className="min-w-0 truncate rail:whitespace-normal">
					{statusLabel}
					{snapshot.connected && !isCallDown && (
						<>
							{" "}
							· <span className="whitespace-nowrap">開麥 {openMics.length} 人</span>
						</>
					)}
				</span>
			</p>
		</div>
	);
}

function CompactPhaseStatus({ phase, endTimeMs, isInline = false }: { phase: SessionPhase; endTimeMs: number; isInline?: boolean }) {
	const [timeLeft, setTimeLeft] = useState(() => Math.max(0, Math.floor((endTimeMs - Date.now()) / 1000)));

	useEffect(() => {
		const updateTimer = () => {
			setTimeLeft(Math.max(0, Math.floor((endTimeMs - Date.now()) / 1000)));
		};
		updateTimer();
		const interval = window.setInterval(updateTimer, 1000);
		return () => window.clearInterval(interval);
	}, [endTimeMs]);

	const minutes = Math.floor(timeLeft / 60);
	const seconds = timeLeft % 60;
	const phaseLabel = getSessionPhaseLabel(phase);
	const isTimeUp = endTimeMs > 0 && timeLeft === 0;
	const formattedTime = isTimeUp ? "時間到" : `${minutes}:${seconds.toString().padStart(2, "0")}`;

	return (
		<div
			className={cn(
				"shrink-0 rounded-md bg-muted px-2.5 py-1 text-[13px] leading-4",
				isInline ? "flex h-8 items-center gap-2" : "grid justify-items-end rail:justify-items-center rail:px-1 rail:text-center rail:text-xs",
				isGroupPhase(phase) ? "bg-primary/10 text-primary" : "text-foreground/80"
			)}
			aria-label={isTimeUp ? `${phaseLabel} 時間到` : endTimeMs > 0 ? `${phaseLabel} 剩餘時間 ${formattedTime}` : phaseLabel}
			role="group"
		>
			<span className="sr-only" role="status">
				{isTimeUp && `${phaseLabel} 時間到`}
			</span>
			<span className="whitespace-nowrap font-medium rail:whitespace-normal">{phaseLabel}</span>
			{endTimeMs > 0 && <span className={cn("text-sm font-semibold leading-5 tabular-nums text-foreground", !isTimeUp && "font-mono")}>{formattedTime}</span>}
		</div>
	);
}

function withLocalSpeakingParticipant(snapshot: JitsiAudioSnapshot, displayName: string, isLocalSpeaking: boolean): JitsiAudioSnapshot {
	if (!isLocalSpeaking) {
		return snapshot;
	}

	let localParticipantId = "local-speaking";
	let hasLocalParticipant = false;
	const participants = snapshot.participants.map(participant => {
		const isLocalParticipant = participant.isLocal || participant.displayName === displayName;
		if (!isLocalParticipant) {
			return {
				...participant,
				isDominant: false
			};
		}

		hasLocalParticipant = true;
		localParticipantId = participant.id;
		return {
			...participant,
			displayName,
			isMuted: false,
			isLocal: true,
			isDominant: true
		};
	});

	if (!hasLocalParticipant) {
		participants.push({
			id: localParticipantId,
			displayName,
			isMuted: false,
			isLocal: true,
			isDominant: true
		});
	}

	participants.sort((first, second) => {
		if (first.isDominant !== second.isDominant) return first.isDominant ? -1 : 1;
		if (first.isMuted !== second.isMuted) return first.isMuted ? 1 : -1;
		if (first.isLocal !== second.isLocal) return first.isLocal ? -1 : 1;
		return first.displayName.localeCompare(second.displayName);
	});

	return {
		participants,
		dominantSpeakerId: localParticipantId,
		connected: true
	};
}

const TASK_ITEM_IMAGE_CACHE_KEYS: Record<string, string> = {
	floating_cushion: "20260608-realistic",
	receive_only_radio: "20260608-rca"
};

function taskItemImageSrc(itemId: string): string {
	const cacheKey = TASK_ITEM_IMAGE_CACHE_KEYS[itemId];
	const cacheQuery = cacheKey ? `?v=${cacheKey}` : "";
	return `/task-item-images/${itemId}.jpg${cacheQuery}`;
}

function TaskItemImage({ item, className, zoomHint }: { item: LostAtSeaItem; className: string; zoomHint?: boolean }) {
	const [failedItemId, setFailedItemId] = useState<string | null>(null);
	if (failedItemId === item.id) {
		return (
			<span className={cn("grid place-items-center bg-muted text-muted-foreground", className)}>
				<Info className="h-4 w-4" aria-hidden="true" />
			</span>
		);
	}
	return (
		<>
			<img className={className} src={taskItemImageSrc(item.id)} alt={item.imageTitle} draggable={false} onError={() => setFailedItemId(item.id)} />
			{zoomHint && (
				<span className="absolute bottom-0 right-0 grid h-3.5 w-3.5 place-items-center rounded-tl bg-background/90 text-foreground" aria-hidden="true">
					<ZoomIn className="h-3 w-3" />
				</span>
			)}
		</>
	);
}

function getViewportWidth() {
	return Math.floor(window.visualViewport?.width ?? window.innerWidth);
}

function getViewportHeight() {
	return Math.floor(window.visualViewport?.height ?? window.innerHeight);
}

function clampPrivateBoardWidth(width: number) {
	const availableWidth = getViewportWidth() - 32 - 16;
	const responsiveMinWidth = Math.min(MIN_PRIVATE_BOARD_WIDTH, Math.max(360, Math.floor(availableWidth * 0.38)));
	const maxWidth = Math.max(responsiveMinWidth, availableWidth - MIN_MEETING_COLUMN_WIDTH);
	return Math.min(Math.max(width, responsiveMinWidth), maxWidth);
}

function clampJitsiHeight(height: number) {
	const maxHeight = Math.max(MIN_JITSI_HEIGHT, getViewportHeight() - MEETING_VERTICAL_PADDING - JITSI_RESIZE_HANDLE_HEIGHT - MIN_NOTES_HEIGHT);
	return Math.min(Math.max(height, MIN_JITSI_HEIGHT), maxHeight);
}

function getPreferredJitsiHeight() {
	const heightBesideNotes = getViewportHeight() - MEETING_VERTICAL_PADDING - JITSI_RESIZE_HANDLE_HEIGHT - PREFERRED_NOTES_HEIGHT;
	return clampJitsiHeight(Math.min(PREFERRED_JITSI_MAX_HEIGHT, heightBesideNotes, Math.round(getViewportHeight() * PREFERRED_JITSI_VIEWPORT_RATIO)));
}

function normalizeRankingItemIds(itemIds: string[], defaultItemIds: string[]): string[] {
	const validIds = new Set(defaultItemIds);
	const rankedValidIds = itemIds.filter((id, index) => validIds.has(id) && itemIds.indexOf(id) === index);
	const missingIds = defaultItemIds.filter(id => !rankedValidIds.includes(id));

	return [...rankedValidIds, ...missingIds];
}

function normalizeRankingLimit(value: unknown): number | undefined {
	const rankingLimit = Number(value);
	return Number.isFinite(rankingLimit) && rankingLimit > 0 ? Math.floor(rankingLimit) : undefined;
}

function shouldDefaultCollapseJitsi() {
	const roomName = new URLSearchParams(window.location.search)
		.get("room_name")
		?.trim()
		.replace(/^["']|["']$/g, "");
	return roomName?.startsWith("enhance-the-poster") ?? false;
}

function getActiveRankingLimit(taskId: string, phase: SessionPhase, configuredLimit: number | undefined, itemCount: number): number | undefined {
	if (taskId !== "enhance-the-poster" || isPrivatePhase1(phase) || configuredLimit === undefined || itemCount <= 0) {
		return undefined;
	}
	return configuredLimit;
}

function normalizeRankingChangeCount(value: unknown, rankingLimit: number | undefined, itemCount: number): number | undefined {
	if (rankingLimit === undefined || itemCount <= 0) {
		return undefined;
	}
	const maxChangeCount = Math.min(rankingLimit, itemCount);
	const changeCount = Number(value);
	return Number.isFinite(changeCount) ? Math.max(0, Math.min(Math.floor(changeCount), maxChangeCount)) : maxChangeCount;
}

function getRankingCutoffDropId(scope: RankingScope) {
	return `${RANKING_CUTOFF_DROP_PREFIX}${scope}`;
}

function isRankingCutoffDropId(value: UniqueIdentifier, scope: RankingScope) {
	return String(value) === getRankingCutoffDropId(scope);
}

function getNextRankingChangeCount({
	currentChangeCount,
	rankingLimit,
	itemCount,
	oldIndex,
	targetIndex
}: {
	currentChangeCount: number | undefined;
	rankingLimit: number | undefined;
	itemCount: number;
	oldIndex: number;
	targetIndex: number;
}) {
	if (currentChangeCount === undefined || rankingLimit === undefined) {
		return currentChangeCount;
	}
	const boundedTargetIndex = Math.max(0, Math.min(targetIndex, itemCount));
	if (oldIndex < currentChangeCount && boundedTargetIndex >= currentChangeCount) {
		return Math.max(0, currentChangeCount - 1);
	}
	if (oldIndex >= currentChangeCount && boundedTargetIndex <= currentChangeCount) {
		return normalizeRankingChangeCount(currentChangeCount + 1, rankingLimit, itemCount);
	}
	return currentChangeCount;
}

function moveRankingItem(items: LostAtSeaItem[], itemId: UniqueIdentifier, targetIndex: number): LostAtSeaItem[] {
	const currentOldIndex = items.findIndex(item => item.id === itemId);
	if (currentOldIndex < 0) {
		return items;
	}
	const nextItems = [...items];
	const [movedItem] = nextItems.splice(currentOldIndex, 1);
	nextItems.splice(Math.max(0, Math.min(targetIndex, nextItems.length)), 0, movedItem);
	return nextItems.map((item, index) => ({
		...item,
		rank: index + 1
	}));
}

function createRankedItems(itemIds: string[], taskItemsById: Record<string, TaskConfigItem>, defaultItemIds: string[]): LostAtSeaItem[] {
	return normalizeRankingItemIds(itemIds, defaultItemIds).map((id, index) =>
		createLostAtSeaItem(
			taskItemsById[id] ?? {
				id,
				label: id,
				label_zh: id,
				label_en: id,
				description_zh: "",
				aliases: [],
				image_title: id,
				image_bg: "#f8fafc",
				image_fg: "#334155",
				image_mark: "ITEM"
			},
			index
		)
	);
}

function createRankIndexById(items: LostAtSeaItem[]): Map<string, number> {
	return new Map(items.map((item, index) => [item.id, index + 1]));
}

function createPhaseLayoutConfigById(phases: Array<{ id?: unknown; default_layout?: TaskPaneLayoutConfig }> | undefined): Partial<Record<SessionPhase, TaskPaneLayoutConfig>> {
	const layoutsByPhase: Partial<Record<SessionPhase, TaskPaneLayoutConfig>> = {};
	phases?.forEach(phase => {
		const phaseId = normalizeSessionPhase(phase.id);
		if (phaseId && phase.default_layout) {
			layoutsByPhase[phaseId] = phase.default_layout;
		}
	});
	return layoutsByPhase;
}

function createTaskPaneLeaf(content: TaskPaneContent): TaskPaneLeaf {
	return {
		type: "leaf",
		id: `task-pane-${Date.now()}-${Math.random().toString(36).slice(2)}`,
		content
	};
}

function isTaskPaneContent(value: unknown): value is TaskPaneContent {
	return typeof value === "string" && value in TASK_PANE_CONTENT_LABELS;
}

function createTaskPaneLayoutFromConfig(config: TaskPaneLayoutConfig | undefined, phase: SessionPhase, phase1BuilderEnabled = false): TaskPaneNode | null {
	if (!config) {
		return null;
	}

	if (config.type === "leaf") {
		if (!isTaskPaneContent(config.content) || !getTaskPaneContentAvailability(config.content, phase, phase1BuilderEnabled)) {
			return null;
		}
		return createTaskPaneLeaf(config.content);
	}

	if (config.type !== "split") {
		return null;
	}

	const first = createTaskPaneLayoutFromConfig(config.first, phase, phase1BuilderEnabled);
	const second = createTaskPaneLayoutFromConfig(config.second, phase, phase1BuilderEnabled);
	if (!first || !second) {
		return null;
	}

	const configuredLayout: TaskPaneSplit = {
		type: "split",
		id: `task-split-${Date.now()}-${Math.random().toString(36).slice(2)}`,
		direction: config.direction === "vertical" ? "vertical" : "horizontal",
		ratio: clampVisibleTaskPaneSplitRatio(Number(config.ratio) || 50),
		first,
		second
	};

	return countTaskPaneLeaves(configuredLayout) <= MAX_TASK_PANES ? configuredLayout : null;
}

function createDefaultTaskPaneLayout(phase: SessionPhase, phase1BuilderEnabled = false, layoutConfig?: TaskPaneLayoutConfig): TaskPaneNode {
	const configuredLayout = createTaskPaneLayoutFromConfig(layoutConfig, phase, phase1BuilderEnabled);
	if (configuredLayout) {
		return configuredLayout;
	}

	if (isGroupPhase(phase)) {
		return {
			type: "split",
			id: `task-split-${Date.now()}-${Math.random().toString(36).slice(2)}`,
			direction: "horizontal",
			ratio: 50,
			first: createTaskPaneLeaf("public-ranking"),
			second: createTaskPaneLeaf("private-ranking")
		};
	}

	if (isPrivatePhase1(phase) && phase1BuilderEnabled) {
		return createTaskPaneLeaf("phase-task-items");
	}

	if (isPrivatePhase2(phase)) {
		return createTaskPaneLeaf("private-ranking");
	}

	if (phase === "reflect") {
		return {
			type: "split",
			id: `task-split-${Date.now()}-${Math.random().toString(36).slice(2)}`,
			direction: "horizontal",
			ratio: 58,
			first: createTaskPaneLeaf("private-ranking"),
			second: createTaskPaneLeaf("public-ranking")
		};
	}

	return createTaskPaneLeaf("private-ranking");
}

function countTaskPaneLeaves(node: TaskPaneNode): number {
	return node.type === "leaf" ? 1 : countTaskPaneLeaves(node.first) + countTaskPaneLeaves(node.second);
}

function getTaskPaneContentAvailability(content: TaskPaneContent, phase: SessionPhase, phase1BuilderEnabled = false): boolean {
	if (content === "phase-task-items") {
		return isPrivatePhase1(phase) && phase1BuilderEnabled;
	}
	if (content === "private-ranking") {
		return getRankingInteractionState("private", phase, phase1BuilderEnabled) !== "hidden";
	}
	if (content === "public-ranking") {
		return getRankingInteractionState("public", phase, phase1BuilderEnabled) !== "hidden";
	}
	return true;
}

function isRankingStateMessage(message: object | null): message is { type: "ranking_state"; scope?: RankingScope; updatedBy?: string; revision: number; items: string[]; change_count?: number } {
	return !!message && "type" in message && message.type === "ranking_state" && "items" in message && Array.isArray(message.items);
}

function isRankingErrorMessage(message: object | null): message is { type: "ranking_error"; scope?: RankingScope; current?: unknown } {
	return !!message && "type" in message && message.type === "ranking_error";
}

function isRankingSnapshot(value: unknown): value is RankingSnapshot {
	return (
		typeof value === "object" &&
		value !== null &&
		"revision" in value &&
		typeof value.revision === "number" &&
		"items" in value &&
		Array.isArray(value.items) &&
		(!("change_count" in value) || typeof value.change_count === "number")
	);
}

function isRankingCompletionState(value: unknown): value is RankingCompletionState {
	return (
		typeof value === "object" &&
		value !== null &&
		"type" in value &&
		value.type === "ranking_completion_state" &&
		"current_phase" in value &&
		typeof value.current_phase === "string" &&
		"completed_count" in value &&
		typeof value.completed_count === "number" &&
		"total_count" in value &&
		typeof value.total_count === "number" &&
		"is_completed" in value &&
		typeof value.is_completed === "boolean" &&
		"has_next_phase" in value &&
		typeof value.has_next_phase === "boolean"
	);
}

function isRankingCompletionStateMessage(message: object | null): message is RankingCompletionState {
	return isRankingCompletionState(message);
}

function isRankingItemsChangedMessage(message: object | null): message is {
	type: "ranking_items_changed";
	ranking_items: TaskConfigItem[];
	public_ranking?: RankingSnapshot;
} {
	return !!message && "type" in message && message.type === "ranking_items_changed" && "ranking_items" in message && isTaskConfigItemList(message.ranking_items);
}

function isBoardStateMessage(message: object | null): message is {
	type: "board_state";
	revision: number;
	ranking?: { items: string[] };
	public_ranking?: RankingSnapshot;
	private_ranking?: RankingSnapshot;
	ranking_items?: TaskConfigItem[] | null;
	ranking_completion?: RankingCompletionState | null;
	current_phase?: unknown;
	timer_end_time_ms?: number;
} {
	return (
		!!message &&
		"type" in message &&
		message.type === "board_state" &&
		(("public_ranking" in message && isRankingSnapshot(message.public_ranking)) ||
			("private_ranking" in message && isRankingSnapshot(message.private_ranking)) ||
			("ranking" in message && typeof message.ranking === "object" && message.ranking !== null && "items" in message.ranking && Array.isArray(message.ranking.items)))
	);
}

function isPhaseChangedMessage(message: object | null): message is {
	type: "phase_changed";
	phase: unknown;
	end_time_ms?: number;
} {
	return !!message && "type" in message && message.type === "phase_changed" && "phase" in message && normalizeSessionPhase(message.phase) !== null;
}

function isCountdownChangedMessage(message: object | null): message is {
	type: "countdown_changed";
	current_phase?: unknown;
	timer_end_time_ms?: number;
	end_time_ms?: number;
} {
	return !!message && "type" in message && message.type === "countdown_changed";
}

function isJoinRejectedMessage(message: object | null): message is {
	type: "join_rejected";
	message?: string;
} {
	return !!message && "type" in message && message.type === "join_rejected";
}

/**
 * The place for unchanged items covers rows that are scrolled out of sight. Those still have a position and may be
 * closer than the place itself, so a pointer over it always means the place, never a hidden row.
 */
const closestVisibleTarget: CollisionDetection = args => {
	const cutoff = pointerWithin(args).filter(({ id }) => id === getRankingCutoffDropId("public") || id === getRankingCutoffDropId("private"));
	return cutoff.length > 0 ? cutoff : closestCenter(args);
};

function RankingCutoffSeparator({ scope, limit, changeCount, itemCount }: { scope: RankingScope; limit: number; changeCount: number; itemCount: number }) {
	const { setNodeRef, isOver } = useDroppable({
		id: getRankingCutoffDropId(scope)
	});
	if (changeCount >= itemCount) {
		return (
			<div
				ref={setNodeRef}
				data-unchanged-place
				className={cn(
					"unchanged-place mr-1 mt-2 grid shrink-0 content-center rounded-lg border border-dashed border-muted-foreground/50 bg-card px-3 py-1.5 text-[13px] leading-5 text-muted-foreground transition-colors short:py-0 short:text-xs short:leading-5 xl:py-0",
					isOver && "border-primary text-primary"
				)}
			>
				<p className="xl:truncate short:truncate" title="拖到這裡，或在名次選單選「不改動」，就不列入改善排序">
					<span className="font-medium text-foreground">不改動（0 項）：</span>拖到這裡，或在名次選單選「不改動」。最多列入 {limit} 項。
				</p>
			</div>
		);
	}
	const label =
		changeCount >= limit
			? `以上 ${limit} 項列入改善排序；以下 ${itemCount - changeCount} 項不改動`
			: `以上 ${changeCount} 項列入改善排序（最多 ${limit} 項）；以下 ${itemCount - changeCount} 項不改動`;
	return (
		<div
			ref={setNodeRef}
			className={cn(
				"grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 rounded-md py-1 text-xs font-medium text-muted-foreground transition-colors",
				isOver && "bg-primary/5 text-primary"
			)}
			aria-label="拖到這條線下方代表不改動"
		>
			<span className="h-px bg-border" />
			<span className="max-w-[min(34rem,78vw)] rounded-full border bg-background px-3 py-1 text-center leading-5">{label}</span>
			<span className="h-px bg-border" />
		</div>
	);
}

function SortableLostAtSeaItem({
	item,
	rankDelta,
	showImage,
	rankingLimit,
	changeCount,
	onPreview,
	isOwnItem = false,
	ownerLabel,
	readOnly = false,
	pausedReason,
	itemCount,
	onSelectRank
}: {
	item: LostAtSeaItem;
	rankDelta?: number;
	showImage: boolean;
	rankingLimit?: number;
	changeCount?: number;
	onPreview: (item: LostAtSeaItem) => void;
	isOwnItem?: boolean;
	ownerLabel: string;
	readOnly?: boolean;
	pausedReason?: string;
	itemCount: number;
	onSelectRank: (itemId: string, value: string) => void;
}) {
	const isLocked = readOnly || !!pausedReason;
	const { attributes, listeners, setActivatorNodeRef, setNodeRef, transform, transition, isDragging } = useSortable({
		id: item.id,
		disabled: isLocked
	});
	const verticalTransform = transform ? { ...transform, x: 0 } : transform;
	const rankDeltaAmount = typeof rankDelta === "number" ? Math.abs(rankDelta) : 0;
	const hasRankDelta = rankDeltaAmount > 0;
	const isRankConflict = rankDeltaAmount > PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD;
	const rankDeltaDirection = typeof rankDelta === "number" && rankDelta < 0 ? "up" : "down";
	const isBeyondRankingLimit = changeCount !== undefined && item.rank > changeCount;
	// Generated labels such as 放大「主標題」 already name the action; repeat it only when they do not.
	// `item.rank` past the cutoff means "leave unchanged", so only included ranks can be chosen.
	const includedCount = changeCount ?? itemCount;
	const canJoinRanking = isBeyondRankingLimit && rankingLimit !== undefined && includedCount < rankingLimit;
	const selectableRankCount = canJoinRanking ? includedCount + 1 : includedCount;
	const labelWithoutTarget = item.label.replace(/「.*?」/g, "");
	const showActionLabel = !!item.actionLabel && ![...item.actionLabel].every(character => labelWithoutTarget.includes(character));
	const itemTitle = pausedReason
		? pausedReason
		: readOnly
			? "Public 排序僅供參考，Reflect Phase 只能調整 Private 排序"
			: isBeyondRankingLimit && rankingLimit !== undefined
				? `這個項目目前不會改動；拖到分隔線上方可納入排序，最多 ${rankingLimit} 個`
				: hasRankDelta
					? `比 Public 排序${rankDeltaDirection === "up" ? "較前" : "較後"}，差 ${rankDeltaAmount} 位`
					: undefined;
	const itemAriaLabel = `${isBeyondRankingLimit ? "不改" : item.rank}. ${item.label}${item.componentLabel ? `，元件 ${item.componentLabel}` : ""}${item.actionLabel ? `，動作 ${item.actionLabel}` : ""}${isOwnItem ? `，此項目由 ${ownerLabel} 提出` : ""}`;

	return (
		<div
			ref={setNodeRef}
			className={cn(
				"grid min-h-10 w-full shrink-0 cursor-grab xl:min-h-9 select-none items-center gap-2 max-sm:gap-1.5 rounded-lg border bg-background py-1 max-sm:py-px pl-3 max-sm:pl-1.5 pr-1.5 max-sm:pr-0.5 transition-colors short:min-h-9 xl:py-px short:py-0 [-webkit-touch-callout:none]",
				showImage ? "grid-cols-[auto_auto_minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]",
				typeof rankDelta === "number" && (showImage ? "grid-cols-[auto_auto_minmax(0,1fr)_auto_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto_auto]"),
				!showImage && "ranking-row xl:min-h-8",
				showImage && "[@media(min-width:1280px)_and_(min-height:880px)]:min-h-10",
				isLocked && "cursor-default bg-muted/20",
				isRankConflict && "border-muted-foreground/30",
				isBeyondRankingLimit && "bg-muted/35 text-muted-foreground",
				isDragging && !isLocked && "relative z-10 border-primary shadow-md"
			)}
			style={{
				transform: CSS.Transform.toString(verticalTransform),
				transition
			}}
			data-ranking-row
			data-local-space-shortcut="true"
			title={itemTitle}
			{...(isLocked ? {} : listeners)}
		>
			{showImage && (
				<button
					type="button"
					className="relative h-8 w-11 shrink-0 overflow-hidden rounded-md border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:w-14 short:touch:h-9 short:touch:w-12"
					aria-label={`放大查看 ${item.label}`}
					title="查看說明"
					onClick={event => {
						event.stopPropagation();
						onPreview(item);
					}}
					onKeyDown={event => {
						if (event.code === "Space" || event.key === "Enter") {
							event.stopPropagation();
						}
					}}
					onMouseDown={event => event.stopPropagation()}
				>
					<TaskItemImage item={item} className="h-full w-full object-cover" zoomHint />
				</button>
			)}
			{isLocked ? (
				<span className={cn("grid h-6 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold tabular-nums text-primary", isBeyondRankingLimit ? "w-10" : "w-6")}>
					{isBeyondRankingLimit ? "不改" : item.rank}
				</span>
			) : (
				<span
					className={cn(
						"relative grid h-8 shrink-0 grid-cols-[auto_auto] items-center gap-0.5 rounded-md bg-muted pl-2 pr-1 text-sm font-semibold tabular-nums text-primary focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 hover:bg-secondary touch:h-11 touch:min-w-11 touch:justify-center short:touch:h-9",
						!showImage && "xl:h-7"
					)}
				>
					<span className={cn("text-center", !isBeyondRankingLimit && "min-w-4")}>{isBeyondRankingLimit ? "不改" : item.rank}</span>
					<ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
					<select
						className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0 outline-none"
						aria-label={`${item.label} 的名次`}
						title="選擇名次"
						value={isBeyondRankingLimit ? RANK_OPTION_UNCHANGED : String(item.rank)}
						onMouseDown={event => event.stopPropagation()}
						onTouchStart={event => event.stopPropagation()}
						onChange={event => onSelectRank(item.id, event.target.value)}
					>
						{Array.from({ length: selectableRankCount }, (_, index) => (
							<option key={index} value={index + 1}>
								第 {index + 1} 名
							</option>
						))}
						{changeCount !== undefined && <option value={RANK_OPTION_UNCHANGED}>不改動（不列入排序）</option>}
					</select>
				</span>
			)}
			<span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-0.5 leading-5">
				{item.componentLabel && !item.label.includes(item.componentLabel) && (
					<span className="inline-flex shrink-0 rounded-full border border-muted-foreground/20 bg-muted/60 px-2 py-0.5 text-xs font-semibold leading-4 text-muted-foreground">
						{item.componentLabel}
					</span>
				)}
				<span className={cn("min-w-0 whitespace-normal break-words [text-wrap:balance] [word-break:keep-all] max-sm:order-first max-sm:basis-full", item.componentLabel && "max-sm:text-sm")}>
					{item.label}
				</span>
				{showActionLabel && <span className="shrink-0 text-xs font-medium leading-4 text-muted-foreground">{item.actionLabel}</span>}
				{isOwnItem && (
					<span className="shrink-0 text-xs leading-4 text-muted-foreground md:text-[13px]" aria-label={`此項目由 ${ownerLabel} 提出`}>
						{ownerLabel}
					</span>
				)}
			</span>
			{!hasRankDelta && typeof rankDelta === "number" && <span aria-hidden="true" />}
			{hasRankDelta && (
				<span
					className={cn(
						"inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-semibold",
						isRankConflict && rankDeltaDirection === "up" && "text-emerald-700",
						isRankConflict && rankDeltaDirection === "down" && "text-rose-700",
						!isRankConflict && "text-muted-foreground",
						rankDeltaAmount === 1 && "font-normal"
					)}
					aria-label={`與 Public 排序差 ${rankDeltaAmount} 位，Private 排序${rankDeltaDirection === "up" ? "較前" : "較後"}`}
				>
					<span
						className={cn(
							"h-0 w-0 border-x-[5px] border-x-transparent",
							rankDeltaDirection === "up" && isRankConflict && "border-b-[8px] border-b-emerald-600",
							rankDeltaDirection === "down" && isRankConflict && "border-t-[8px] border-t-rose-600",
							rankDeltaDirection === "up" && !isRankConflict && "border-b-[8px] border-b-muted-foreground",
							rankDeltaDirection === "down" && !isRankConflict && "border-t-[8px] border-t-muted-foreground"
						)}
						aria-hidden="true"
					/>
					{rankDeltaAmount}
				</span>
			)}
			{isLocked ? (
				<span className="grid h-8 w-8 shrink-0 place-items-center" role="img" aria-label={`${itemAriaLabel}，目前不能調整`}>
					<Lock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
				</span>
			) : (
				<button
					ref={setActivatorNodeRef}
					type="button"
					className={cn(
						"grid h-8 w-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:w-11 short:touch:h-9",
						!showImage && "xl:h-7"
					)}
					{...attributes}
					aria-label={`調整順序：${itemAriaLabel}`}
				>
					<GripVertical className="h-4 w-4" aria-hidden="true" />
				</button>
			)}
		</div>
	);
}

function LostAtSeaRankingPanel({
	scope,
	title,
	status,
	items,
	sensors,
	onDragStart,
	onDragCancel,
	onDragEnd,
	showImages,
	onPreviewItem,
	getRankDelta,
	rankingLimit,
	changeCount,
	scrollContainerRef,
	participantId,
	participantDisplayName,
	emptyMessage,
	pausedReason,
	onSelectRank,
	readOnly = false
}: {
	scope: RankingScope;
	title: string;
	status: string;
	items: LostAtSeaItem[];
	sensors: ReturnType<typeof useSensors>;
	onDragStart: () => void;
	onDragCancel: () => void;
	onDragEnd: (event: DragEndEvent) => void;
	showImages: boolean;
	onPreviewItem: (item: LostAtSeaItem) => void;
	getRankDelta?: (item: LostAtSeaItem) => number | undefined;
	rankingLimit?: number;
	changeCount?: number;
	scrollContainerRef?: RefObject<HTMLDivElement | null>;
	participantId: string;
	participantDisplayName: string;
	emptyMessage: string;
	pausedReason?: string;
	onSelectRank: (itemId: string, value: string) => void;
	readOnly?: boolean;
}) {
	const ownContainerRef = useRef<HTMLDivElement | null>(null);
	const listRef = scrollContainerRef ?? ownContainerRef;
	const panelRef = useRef<HTMLElement | null>(null);
	// A dragged row lengthens a list that fits exactly; scrolling along with it would push the other rows away.
	const [isScrollable, setIsScrollable] = useState(false);
	const releasePointRef = useRef<{ x: number; y: number } | null>(null);
	// A list that leaves the screen puts a held item back, and nothing may be saved for it afterwards. The library keeps
	// listening on the document, where a later key press or mouse release would still count as the drop; it only lets go
	// when the window is resized.
	const isHoldingRef = useRef(false);
	const cancelDragRef = useRef(onDragCancel);
	useEffect(() => {
		cancelDragRef.current = onDragCancel;
	});
	useEffect(
		() => () => {
			if (!isHoldingRef.current) return;
			isHoldingRef.current = false;
			window.dispatchEvent(new Event("resize"));
			cancelDragRef.current();
		},
		[]
	);
	useEffect(() => {
		const rememberRelease = (event: MouseEvent | TouchEvent) => {
			const point = "changedTouches" in event ? event.changedTouches[0] : event;
			releasePointRef.current = point ? { x: point.clientX, y: point.clientY } : null;
		};
		window.addEventListener("mouseup", rememberRelease, true);
		window.addEventListener("touchend", rememberRelease, true);
		return () => {
			window.removeEventListener("mouseup", rememberRelease, true);
			window.removeEventListener("touchend", rememberRelease, true);
		};
	}, []);
	// After a quick drag the library still reports what was below the pointer one step earlier.
	const handleDragEnd = (event: DragEndEvent) => {
		const place = panelRef.current?.querySelector("[data-unchanged-place]")?.getBoundingClientRect();
		const point = event.activatorEvent instanceof KeyboardEvent ? null : releasePointRef.current;
		const isOnPlace = !!place && !!point && point.x >= place.left && point.x <= place.right && point.y >= place.top && point.y <= place.bottom;
		onDragEnd(isOnPlace ? { ...event, over: { id: getRankingCutoffDropId(scope), rect: place, disabled: false, data: { current: undefined } } } : event);
	};
	const ownerLabel = getRankingOwnerLabel(participantDisplayName, participantId);
	const hasRankDeltas = items.some(item => (getRankDelta?.(item) ?? 0) !== 0);
	const componentGroups = getRankingComponentGroups(
		items.map(item => ({
			id: item.id,
			componentId: item.componentId,
			componentLabel: item.componentLabel
		}))
	);
	const itemList = (
		<div
			ref={listRef}
			className={cn(
				showImages ? "scroll-fade" : "max-xl:scroll-fade pb-1",
				"flex min-h-0 flex-col gap-2 max-sm:gap-1 overflow-y-auto pr-1 xl:gap-1 [@media(max-height:759px)]:gap-1",
				// Without photos the list is only as high as its items, so the place for unchanged ones follows directly.
				showImages ? "flex-1" : "xl:gap-0.5"
			)}
		>
			{readOnly && (
				<p className={cn("flex shrink-0 items-center gap-1.5 px-1 text-[13px] leading-5 text-muted-foreground md:text-sm md:leading-5", showImages && "xl:mb-1")}>
					<Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
					僅供參考，不能調整
				</p>
			)}
			{componentGroups.length > 1 && componentGroups.some(group => group.count > 1) && (
				<div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-2 text-xs" aria-label={`${title} 元件分布`}>
					<span className="shrink-0 font-semibold text-muted-foreground">元件</span>
					{componentGroups.map(group => (
						<span key={group.id} className="inline-flex min-h-6 items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-muted-foreground" title={`${group.label}：${group.count} 個`}>
							<span className="font-medium text-foreground">{group.label}</span>
							<span className="tabular-nums">{group.count}</span>
						</span>
					))}
				</div>
			)}
			{/* From tablets up this is one line, so that lists side by side start level. The instruction starts at the same place in
			    every list, the key stands above the marks it explains, and whole phrases that do not fit are left out. */}
			{items.length > 0 && !readOnly && (
				<p
					className={cn(
						showImages && "xl:mb-1",
						"flex shrink-0 flex-wrap gap-x-3 px-1 [container-type:inline-size] text-[13px] leading-5 text-muted-foreground md:text-sm md:leading-5 [@media(min-width:768px)_and_(min-height:501px)]:flex-nowrap",
						!pausedReason && "short:text-xs short:leading-4"
					)}
				>
					{pausedReason ? (
						<span className="font-medium text-foreground md:min-w-0 md:truncate" title={pausedReason}>
							<Lock className="mr-1.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
							<span className="short:hidden">共 {items.length} 項，</span>
							{pausedReason}
						</span>
					) : (
						<span className="flex min-w-0 flex-[1_0_100%] flex-wrap gap-x-3 short:hidden [@media(min-width:768px)_and_(min-height:501px)]:h-5 [@media(min-width:768px)_and_(min-height:501px)]:flex-1 [@media(min-width:768px)_and_(min-height:501px)]:overflow-hidden [@media(min-width:768px)_and_(min-height:501px)]:before:-mr-3 [@media(min-width:768px)_and_(min-height:501px)]:before:h-5 [@media(min-width:768px)_and_(min-height:501px)]:before:w-0 [@media(min-width:768px)_and_(min-height:501px)]:before:content-[''] [&>*]:whitespace-nowrap">
							{/* The empty first box lets even the first phrase wrap out of sight as a whole. */}
							{scope === "public" && <span className="md:hidden">全組共用</span>}
							<span>拖曳或點名次調整</span>
							<span>第 1 名最優先</span>
							<span>共 {items.length} 項</span>
						</span>
					)}
					{hasRankDeltas && (
						<span className={cn("ml-auto md:shrink-0", pausedReason && "md:hidden")} title="數字是與 Public 排序的名次差，差 4 名以上會上色">
							與 Public 比：▲ 較前 ▼ 較後<span className="md:[@container_(max-width:439px)]:hidden">，差 4 名以上會上色</span>
						</span>
					)}
				</p>
			)}
			{items.length === 0 && <div className="grid min-h-32 place-items-center rounded-md border border-dashed bg-muted/30 p-4 text-center text-sm leading-6 text-muted-foreground">{emptyMessage}</div>}
			{items.map((item, index) => (
				<Fragment key={item.id}>
					{!readOnly && rankingLimit !== undefined && changeCount !== undefined && index === changeCount && (
						<RankingCutoffSeparator scope={scope} limit={rankingLimit} changeCount={changeCount} itemCount={items.length} />
					)}
					<SortableLostAtSeaItem
						item={item}
						rankDelta={getRankDelta?.(item)}
						showImage={showImages}
						rankingLimit={rankingLimit}
						changeCount={changeCount}
						onPreview={onPreviewItem}
						isOwnItem={isOwnedRankingItem(item.sourceUserIds, participantId)}
						ownerLabel={ownerLabel}
						readOnly={readOnly}
						pausedReason={pausedReason}
						itemCount={items.length}
						onSelectRank={onSelectRank}
					/>
				</Fragment>
			))}
		</div>
	);

	return (
		<section ref={panelRef} className={cn("flex h-full min-h-0 min-w-0 flex-col overflow-hidden", !showImages && "ranking-panel")} aria-label={title}>
			<div className="sr-only">{status}</div>
			<DndContext
				sensors={sensors}
				accessibility={{ announcements: createRankingAnnouncements(items), screenReaderInstructions: RANKING_INSTRUCTIONS }}
				collisionDetection={changeCount !== undefined && changeCount >= items.length ? closestVisibleTarget : closestCenter}
				autoScroll={isScrollable}
				onDragStart={() => {
					isHoldingRef.current = true;
					setIsScrollable(!!listRef.current && listRef.current.scrollHeight > listRef.current.clientHeight);
					onDragStart();
				}}
				onDragCancel={() => {
					isHoldingRef.current = false;
					onDragCancel();
				}}
				onDragEnd={event => {
					isHoldingRef.current = false;
					handleDragEnd(event);
				}}
			>
				<SortableContext items={items.map(item => item.id)} strategy={verticalListSortingStrategy}>
					{itemList}
				</SortableContext>
				<ItemsBelowHint containerRef={listRef} itemCount={items.length} canReorder={!readOnly && !pausedReason} />
				{/* Outside the scrolling part, so that this place to drop an item is always in view. */}
				{!readOnly && rankingLimit !== undefined && changeCount !== undefined && changeCount >= items.length && (
					<RankingCutoffSeparator scope={scope} limit={rankingLimit} changeCount={changeCount} itemCount={items.length} />
				)}
			</DndContext>
		</section>
	);
}

function TaskReferenceList({
	title,
	items,
	getDescription,
	getMeta
}: {
	title: string;
	items: TaskReferenceOption[];
	getDescription: (item: TaskReferenceOption) => string;
	getMeta?: (item: TaskReferenceOption) => string;
}) {
	return (
		<div className="grid content-start gap-2">
			<h2 className="text-sm font-semibold">{title}</h2>
			<div className="grid gap-1.5">
				{items.map(item => {
					const label = getTaskReferenceLabel(item);
					const description = getDescription(item);
					const meta = getMeta?.(item) ?? "";
					return (
						<div key={item.id} className="grid min-w-0 gap-0.5 rounded-md bg-background/70 px-2.5 py-2">
							<div className="min-w-0 truncate text-sm font-semibold text-foreground">{label}</div>
							<div className="text-sm leading-5 text-muted-foreground">{description}</div>
							{meta && <div className="text-sm leading-5 text-muted-foreground">{meta}</div>}
						</div>
					);
				})}
			</div>
		</div>
	);
}

function TaskReferencePanel({ id, builder, isEmbedded = false }: { id: string; builder: Phase1BuilderConfig; isEmbedded?: boolean }) {
	return (
		<section
			id={id}
			className={cn("grid shrink-0 content-start gap-3 rounded-md border bg-background p-3", !isEmbedded && "max-h-[min(13rem,35dvh)] overflow-y-auto sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]")}
			aria-label="海報元件與改善動作說明"
		>
			<TaskReferenceList title="海報元件" items={builder.components} getDescription={getComponentReferenceDescription} getMeta={getComponentReferenceMeta} />
			<TaskReferenceList title="改善動作" items={builder.actions} getDescription={getActionReferenceDescription} getMeta={getActionDetailHint} />
		</section>
	);
}

function SpreadsheetExample({ title, rows }: { title: string; rows: string[][] }) {
	return (
		<table className="w-full border-collapse bg-background text-left text-xs">
			<caption className="pb-1 text-left text-xs text-muted-foreground">{title}</caption>
			<tbody>
				{rows.map(row => (
					<tr key={row[0]}>
						{row.map(cell => (
							<td key={cell} className={cn("border px-2 py-1", /^[a-z]/.test(cell) && "bg-muted font-mono")}>
								{cell}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

function CapstoneUploadButton({ onUpload, isPrimary = false, isReplacing = false }: { onUpload: (file: File) => void; isPrimary?: boolean; isReplacing?: boolean }) {
	return (
		<label
			title={isReplacing ? "會換掉所有人的題目，並重設排序" : undefined}
			className={cn(
				"inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-sm font-medium shadow-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 touch:min-h-11",
				isPrimary
					? "h-9 border-primary bg-primary px-4 text-primary-foreground hover:bg-primary/90"
					: isReplacing
						? "border-transparent text-muted-foreground shadow-none hover:bg-accent hover:text-accent-foreground"
						: "bg-background hover:bg-accent hover:text-accent-foreground"
			)}
		>
			<Upload className="h-3.5 w-3.5" aria-hidden="true" />
			<span>{isReplacing ? "更換清單" : "上傳清單"}</span>
			<input
				type="file"
				accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/tab-separated-values"
				className="sr-only"
				onChange={event => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) {
						onUpload(file);
					}
				}}
			/>
		</label>
	);
}

function CapstoneTaskItemUploadPanel({ itemCount, uploadError, onUpload }: { itemCount: number; uploadError: string; onUpload: (file: File) => void }) {
	return (
		<section className="grid gap-2 rounded-md border bg-muted/35 p-3" aria-label="上傳題目清單">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<CapstoneUploadButton onUpload={onUpload} isPrimary />
				<p className="min-w-0 flex-1 text-sm leading-5">{itemCount > 0 ? `已載入 ${itemCount} 個題目` : "先上傳 XLSX、CSV 或 TSV，再開始排序。"}</p>
			</div>
			{uploadError && (
				<p className="flex items-start gap-2 text-sm leading-5 text-destructive" role="alert">
					<AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
					{uploadError}
				</p>
			)}
			<details open={!!uploadError || undefined}>
				<summary className="w-fit cursor-pointer rounded-sm py-1 text-[13px] leading-5 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					查看表格格式
				</summary>
				<p className="py-1 text-xs leading-5 text-muted-foreground">兩種格式都可以，說明可以留空：</p>
				<div className="grid gap-2 sm:grid-cols-2">
					<SpreadsheetExample
						title="每個題目一列"
						rows={[
							["topic", "discription"],
							["題目一", "說明一"]
						]}
					/>
					<SpreadsheetExample
						title="每個題目一欄"
						rows={[
							["topic", "題目一", "題目二"],
							["discription", "說明一", "說明二"]
						]}
					/>
				</div>
			</details>
		</section>
	);
}

function TaskWorkspace({
	currentPhase,
	taskTitle,
	taskDetail,
	referenceImageSrc,
	referenceImageAlt,
	sessionId,
	participantId,
	taskId,
	phase1Builder,
	phaseLayoutConfig,
	capstoneItemCount,
	capstoneUploadError,
	loadStatus,
	onRetryLoad,
	headerStatus,
	completionVote,
	notice,
	onCapstoneItemUpload,
	renderPrivateRanking,
	renderPublicRanking
}: {
	currentPhase: SessionPhase;
	taskTitle: string;
	taskDetail: string;
	referenceImageSrc?: string;
	referenceImageAlt?: string;
	sessionId: string;
	participantId: string;
	taskId: string;
	phase1Builder?: Phase1BuilderConfig;
	phaseLayoutConfig?: TaskPaneLayoutConfig;
	capstoneItemCount: number;
	capstoneUploadError: string;
	loadStatus: TaskLoadStatus;
	onRetryLoad: () => void;
	headerStatus?: React.ReactNode;
	completionVote?: React.ReactNode;
	notice?: React.ReactNode;
	onCapstoneItemUpload: (file: File) => void;
	renderPrivateRanking: () => React.ReactNode;
	renderPublicRanking: () => React.ReactNode;
}) {
	const phase1BuilderEnabled = !!phase1Builder?.enabled && phase1Builder.components.length > 0 && phase1Builder.actions.length > 0;
	const isCapstoneTask = taskId === CAPSTONE_TASK_ID;
	const isCapstoneItemListLoaded = isCapstoneTask && capstoneItemCount > 0;
	const isCapstoneUploadAvailable = isCapstoneTask && (currentPhase === "private" || isPrivatePhase1(currentPhase) || isPrivatePhase2(currentPhase));
	const taskReferencePanelId = "task-reference-panel";
	const isNarrowLayout = useMediaQuery("(max-width: 767px), (max-height: 500px)");
	const [isTaskReferenceOpen, setIsTaskReferenceOpen] = useState(false);
	const [isPosterZoomed, setIsPosterZoomed] = useState(false);
	const closePosterZoom = useCallback(() => setIsPosterZoomed(false), []);
	const posterZoomRef = useDialogFocus<HTMLDivElement>(isPosterZoomed, closePosterZoom);
	const closeTaskReference = useCallback(() => setIsTaskReferenceOpen(false), []);
	const referenceSheetRef = useDialogFocus<HTMLDivElement>(isTaskReferenceOpen && isNarrowLayout && !isPosterZoomed, closeTaskReference);
	const sheetPosterRef = useRef<HTMLButtonElement | null>(null);
	const wasPosterZoomedRef = useRef(false);
	useEffect(() => {
		// The sheet focuses its first control when it takes over again, so this has to run after it.
		if (wasPosterZoomedRef.current && !isPosterZoomed) sheetPosterRef.current?.focus();
		wasPosterZoomedRef.current = isPosterZoomed;
	}, [isPosterZoomed]);
	const [narrowPaneContent, setNarrowPaneContent] = useState<TaskPaneContent | null>(null);
	const [referenceImageStatus, setReferenceImageStatus] = useState({ src: "", retryToken: 0, failed: false });
	const normalizedReferenceImageSrc = referenceImageSrc || "";
	const referenceImageRetryToken = referenceImageStatus.src === normalizedReferenceImageSrc ? referenceImageStatus.retryToken : 0;
	const isReferenceImageFailed = referenceImageStatus.src === normalizedReferenceImageSrc ? referenceImageStatus.failed : false;
	const visibleLayout = useMemo(() => createDefaultTaskPaneLayout(currentPhase, phase1BuilderEnabled, phaseLayoutConfig), [currentPhase, phase1BuilderEnabled, phaseLayoutConfig]);
	const referenceImageDisplaySrc = useMemo(() => buildTaskReferenceImageSrc(normalizedReferenceImageSrc, referenceImageRetryToken), [normalizedReferenceImageSrc, referenceImageRetryToken]);

	const paneContents = getTaskPaneContents(visibleLayout);
	const activeNarrowPane = narrowPaneContent && paneContents.includes(narrowPaneContent) ? narrowPaneContent : paneContents[0];

	const retryReferenceImage = () =>
		setReferenceImageStatus(current => ({
			src: normalizedReferenceImageSrc,
			retryToken: current.src === normalizedReferenceImageSrc ? current.retryToken + 1 : 1,
			failed: false
		}));
	const isReferenceInInstructions = isTaskReferenceOpen && phase1BuilderEnabled && !isNarrowLayout && paneContents.includes("task-instructions");

	const renderPaneContent = (content: TaskPaneContent) => {
		if (!getTaskPaneContentAvailability(content, currentPhase, phase1BuilderEnabled)) {
			return (
				<div className="grid h-full min-h-0 place-items-center bg-muted/30 p-4 text-center">
					<div className="grid max-w-xs gap-2 text-muted-foreground">
						<Lock className="mx-auto h-5 w-5" aria-hidden="true" />
						<div className="text-sm font-medium text-foreground">{TASK_PANE_CONTENT_LABELS[content]}</div>
						<p className="text-sm leading-6">此區塊目前階段尚未開放</p>
					</div>
				</div>
			);
		}

		if (content === "private-ranking") {
			return renderPrivateRanking();
		}

		if (content === "public-ranking") {
			return renderPublicRanking();
		}

		if (content === "phase-task-items" && phase1Builder) {
			return <PrivatePhaseTaskItemsPanel sessionId={sessionId} participantId={participantId} taskId={taskId} builder={phase1Builder} />;
		}

		return (
			<section className="flex h-full min-h-0 flex-col overflow-hidden" aria-label="任務說明">
				<div className="scroll-fade grid min-h-0 content-start gap-3 overflow-auto rounded-md bg-muted/40 p-3 text-sm leading-6 text-foreground/90">
					{referenceImageDisplaySrc && !isReferenceImageFailed && (
						<button
							type="button"
							className={cn(
								"group grid gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								isReferenceInInstructions && "sticky -top-3 z-10 -mx-3 -mt-3 border-b bg-muted p-3"
							)}
							aria-label="放大海報"
							data-local-space-shortcut="true"
							onClick={() => setIsPosterZoomed(true)}
						>
							<img
								className={cn("w-full rounded-md border bg-white object-contain", isReferenceInInstructions ? "max-h-[32vh]" : "max-h-[80vh]")}
								src={referenceImageDisplaySrc}
								alt={referenceImageAlt || taskTitle}
								onLoad={() => setReferenceImageStatus({ src: normalizedReferenceImageSrc, retryToken: referenceImageRetryToken, failed: false })}
								onError={() => setReferenceImageStatus({ src: normalizedReferenceImageSrc, retryToken: referenceImageRetryToken, failed: true })}
							/>
							<span className="inline-flex w-fit items-center gap-1 text-[13px] font-medium leading-5 text-muted-foreground underline-offset-4 group-hover:text-foreground group-hover:underline">
								<Maximize className="h-3.5 w-3.5" aria-hidden="true" />
								點圖放大
							</span>
						</button>
					)}
					{isReferenceInInstructions && phase1Builder && <TaskReferencePanel id={taskReferencePanelId} builder={phase1Builder} isEmbedded />}
					{referenceImageSrc && isReferenceImageFailed && (
						<StatusBanner tone="error" title="海報圖片沒有載入" detail="下方文字說明仍可閱讀。">
							<Button type="button" variant="outline" size="sm" onClick={retryReferenceImage}>
								重新載入
							</Button>
						</StatusBanner>
					)}
					{taskDetail ? <p className="whitespace-pre-wrap">{taskDetail}</p> : <p className="text-muted-foreground">尚無任務說明</p>}
				</div>
			</section>
		);
	};

	// The notice comes and goes by itself, so it should move the lists as little as possible:
	// beside the task name where there is room, and as one line under the tabs on phones.
	const isNoticeUnderTabs = isNarrowLayout && paneContents.length > 1 && !!activeNarrowPane && loadStatus === "ready";
	const headerNotice = isNoticeUnderTabs ? null : notice;
	const isNoticeBesideTitle = !!headerNotice && !!headerStatus;

	// On phones the task name shares the line with the tabs, which leaves more of the list visible.
	const isTitleInTabs = isNarrowLayout && paneContents.length > 1 && loadStatus === "ready" && !phase1BuilderEnabled && !isCapstoneTask && !headerNotice && !headerStatus;

	return (
		<section
			className={cn(
				"grid h-full min-h-0 grid-cols-[minmax(0,1fr)] gap-3 overflow-hidden rounded-lg border p-3 max-sm:border-0 max-sm:p-[3px] xl:border-0 xl:!p-[3px] [@media(max-height:759px)]:gap-2 sm:[@media(max-height:759px)]:p-2 short:gap-1 short:p-1.5",
				(isTaskReferenceOpen && phase1BuilderEnabled && !isNarrowLayout && !isReferenceInInstructions) || (isCapstoneTask && !isCapstoneItemListLoaded)
					? "grid-rows-[auto_auto_minmax(0,1fr)]"
					: "grid-rows-[auto_minmax(0,1fr)]"
			)}
			aria-label="任務"
		>
			<header className={cn("flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2", !isCapstoneTask && !headerNotice && !headerStatus && "short:sr-only", isTitleInTabs && "sr-only")}>
				<div className={cn("min-w-[min(12rem,50%)] flex-1", headerStatus && "flex h-6 items-center gap-3")}>
					<h1 className={cn("text-base font-semibold leading-6 max-sm:leading-5", headerStatus && "min-w-[5.5rem] flex-1 truncate")} title={taskTitle}>
						{taskTitle}
					</h1>
					{/* One line of fixed height: the notice takes room only from the task name, never from the lists below. */}
					{isNoticeBesideTitle && <div className="min-w-0">{headerNotice}</div>}
				</div>
				{headerNotice && !isNoticeBesideTitle && <div className="order-last basis-full">{headerNotice}</div>}
				<div className={cn("flex shrink-0 flex-wrap items-center justify-end gap-2", !isCapstoneTask && !headerNotice && !headerStatus && "short:hidden")}>
					{phase1BuilderEnabled && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							className="h-8 gap-1.5 px-2"
							aria-expanded={isTaskReferenceOpen}
							aria-controls={taskReferencePanelId}
							data-local-space-shortcut="true"
							title={isTaskReferenceOpen ? "收合元件說明" : "展開元件說明"}
							onClick={() => setIsTaskReferenceOpen(current => !current)}
						>
							<Info className="h-3.5 w-3.5" aria-hidden="true" />
							<span>{isNarrowLayout ? "看海報與元件" : "元件說明"}</span>
							{isNarrowLayout ? null : isTaskReferenceOpen ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
						</Button>
					)}
					{isCapstoneItemListLoaded && isCapstoneUploadAvailable && <CapstoneUploadButton onUpload={onCapstoneItemUpload} isReplacing />}
					{completionVote}
					{headerStatus}
				</div>
			</header>
			{phase1BuilderEnabled && phase1Builder && isTaskReferenceOpen && !isNarrowLayout && !isReferenceInInstructions && <TaskReferencePanel id={taskReferencePanelId} builder={phase1Builder} />}
			{isPosterZoomed && (
				<div
					ref={posterZoomRef}
					role="dialog"
					aria-modal="true"
					aria-label={referenceImageAlt || taskTitle}
					tabIndex={-1}
					className="fixed inset-0 z-[65] grid grid-rows-[auto_minmax(0,1fr)] bg-background"
				>
					<div className="flex items-center justify-between gap-3 border-b px-4 py-2">
						<p className="text-sm text-muted-foreground">捲動查看細節</p>
						<Button type="button" variant="outline" size="sm" onClick={closePosterZoom}>
							關閉
						</Button>
					</div>
					<div className="overflow-auto p-2" tabIndex={0} aria-label="海報原尺寸">
						<img className="mx-auto w-[max(100%,1000px)] max-w-none sm:w-[1100px]" src={referenceImageDisplaySrc} alt={referenceImageAlt || taskTitle} />
					</div>
				</div>
			)}
			{phase1BuilderEnabled && phase1Builder && isTaskReferenceOpen && isNarrowLayout && (
				<div className="fixed inset-0 z-[60] flex items-end bg-foreground/40" onClick={closeTaskReference}>
					<div
						ref={referenceSheetRef}
						id={taskReferencePanelId}
						role="dialog"
						aria-modal="true"
						aria-label="海報與元件說明"
						tabIndex={-1}
						className="grid max-h-[88dvh] w-full grid-rows-[auto_minmax(0,1fr)] rounded-t-lg border bg-card"
						onClick={event => event.stopPropagation()}
					>
						<div className="flex items-center justify-between gap-2 border-b px-4 py-2">
							<h2 className="text-base font-semibold">海報與元件說明</h2>
							<Button type="button" variant="outline" size="sm" onClick={closeTaskReference}>
								回到編輯
							</Button>
						</div>
						<div className="grid content-start gap-4 overflow-y-auto p-4">
							{referenceImageDisplaySrc && !isReferenceImageFailed && (
								<button
									type="button"
									ref={sheetPosterRef}
									className="grid justify-items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									aria-label="放大海報"
									onClick={() => setIsPosterZoomed(true)}
								>
									<img className="max-h-[30dvh] w-full rounded-md border bg-white object-contain" src={referenceImageDisplaySrc} alt={referenceImageAlt || taskTitle} />
									<span className="inline-flex items-center gap-1 text-[13px] font-medium leading-5 text-muted-foreground">
										<Maximize className="h-3.5 w-3.5" aria-hidden="true" />
										點圖放大
									</span>
								</button>
							)}
							<TaskReferenceList title="海報元件" items={phase1Builder.components} getDescription={getComponentReferenceDescription} getMeta={getComponentReferenceMeta} />
							<TaskReferenceList title="改善動作" items={phase1Builder.actions} getDescription={getActionReferenceDescription} getMeta={getActionDetailHint} />
						</div>
					</div>
				</div>
			)}
			{isCapstoneUploadAvailable && !isCapstoneItemListLoaded && <CapstoneTaskItemUploadPanel itemCount={capstoneItemCount} uploadError={capstoneUploadError} onUpload={onCapstoneItemUpload} />}
			<div className="min-h-0 overflow-hidden">
				{loadStatus !== "ready" ? (
					<TaskLoadState status={loadStatus} onRetry={onRetryLoad} />
				) : isNarrowLayout && paneContents.length > 1 && activeNarrowPane ? (
					<div className="flex h-full min-h-0 flex-col gap-2 short:gap-1">
						<div className="flex min-w-0 shrink-0 border-b" role="group" aria-label="切換任務區塊">
							{isTitleInTabs && (
								<span className="mr-1 self-center whitespace-nowrap border-r pr-2.5 text-xs leading-5 text-muted-foreground short:hidden" aria-hidden="true">
									{taskTitle}
								</span>
							)}
							{paneContents.map(content => (
								<button
									key={content}
									type="button"
									aria-pressed={content === activeNarrowPane}
									className={cn(
										"-mb-px min-h-11 min-w-0 flex-1 border-b-2 px-2 text-sm short:min-h-8 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
										content === activeNarrowPane ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
									)}
									onClick={() => setNarrowPaneContent(content)}
								>
									{TASK_PANE_CONTENT_LABELS[content]}
									{content === "public-ranking" && getRankingInteractionState("public", currentPhase, phase1BuilderEnabled) === "readonly" && (
										<>
											<Lock className="ml-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />
											<span className="sr-only">（參考）</span>
										</>
									)}
									{TASK_PANE_OWNERSHIP[content] && capstoneItemCount > 0 && paneContents.length < 3 && (
										<span className="hidden whitespace-nowrap text-xs font-normal short:inline">
											{" "}
											· {TASK_PANE_OWNERSHIP[content]}，{capstoneItemCount} 項
										</span>
									)}
								</button>
							))}
							{phase1BuilderEnabled && !headerNotice && !headerStatus && (
								<Button type="button" variant="outline" size="sm" className="hidden h-8 shrink-0 gap-1.5 self-center px-2 short:inline-flex" onClick={() => setIsTaskReferenceOpen(true)}>
									<Info className="h-3.5 w-3.5" aria-hidden="true" />
									看海報與元件
								</Button>
							)}
						</div>
						{isNoticeUnderTabs && notice && <div className="max-sm:[&>div]:px-2 max-sm:[&>div]:py-1 max-sm:[&>div]:text-[13px]">{notice}</div>}
						{isReferenceImageFailed && activeNarrowPane !== "task-instructions" && (
							<StatusBanner tone="error" title="海報圖片沒有載入" detail="已選的內容不受影響。">
								<Button type="button" variant="outline" size="sm" onClick={retryReferenceImage}>
									重新載入
								</Button>
							</StatusBanner>
						)}
						{paneContents.map(content => (
							<div key={content} className={cn("min-h-0 flex-1 overflow-hidden px-[3px] pb-[3px]", content !== activeNarrowPane && "hidden")}>
								{renderPaneContent(content)}
							</div>
						))}
					</div>
				) : (
					<TaskPaneRenderer node={visibleLayout} isNarrowLayout={isNarrowLayout} renderPaneContent={renderPaneContent} />
				)}
			</div>
		</section>
	);
}

function TaskLoadState({ status, onRetry }: { status: Exclude<TaskLoadStatus, "ready">; onRetry: () => void }) {
	if (status === "loading") {
		return (
			<div className="grid h-full min-h-32 place-content-center justify-items-center gap-2 text-sm text-muted-foreground" role="status">
				<Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
				正在載入任務
			</div>
		);
	}
	return (
		<div className="grid h-full min-h-32 place-content-center justify-items-center gap-3 rounded-lg border border-dashed p-4 text-center" role="alert">
			<AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
			<div className="grid gap-1">
				<p className="text-sm font-semibold">任務內容載入失敗</p>
				<p className="text-sm leading-6 text-muted-foreground">請確認網路連線後重新載入。如果還是失敗，請告訴主持人。</p>
			</div>
			<Button type="button" variant="outline" onClick={onRetry}>
				重新載入任務
			</Button>
		</div>
	);
}

function getTaskPaneContents(node: TaskPaneNode): TaskPaneContent[] {
	return node.type === "leaf" ? [node.content] : [...getTaskPaneContents(node.first), ...getTaskPaneContents(node.second)];
}

function getTaskPaneNodeLabel(node: TaskPaneNode): string {
	if (node.type === "leaf") {
		return TASK_PANE_CONTENT_LABELS[node.content];
	}

	return `${getTaskPaneNodeLabel(node.first)} / ${getTaskPaneNodeLabel(node.second)}`;
}

function TaskPaneRenderer({
	node,
	isNarrowLayout,
	renderPaneContent,
	isCollapsed = false,
	collapsedDirection = "horizontal"
}: {
	node: TaskPaneNode;
	isNarrowLayout: boolean;
	renderPaneContent: (content: TaskPaneContent) => React.ReactNode;
	isCollapsed?: boolean;
	collapsedDirection?: TaskSplitDirection;
}) {
	if (node.type === "leaf") {
		return (
			<TaskPane pane={node} isCollapsed={isCollapsed} collapsedDirection={collapsedDirection}>
				{renderPaneContent(node.content)}
			</TaskPane>
		);
	}

	return <TaskPaneSplitRenderer node={node} isNarrowLayout={isNarrowLayout} renderPaneContent={renderPaneContent} isCollapsed={isCollapsed} collapsedDirection={collapsedDirection} />;
}

function TaskPaneSplitRenderer({
	node,
	isNarrowLayout,
	renderPaneContent,
	isCollapsed = false,
	collapsedDirection = "horizontal"
}: {
	node: TaskPaneSplit;
	isNarrowLayout: boolean;
	renderPaneContent: (content: TaskPaneContent) => React.ReactNode;
	isCollapsed?: boolean;
	collapsedDirection?: TaskSplitDirection;
}) {
	const [ratioState, setRatioState] = useState(() => ({ nodeId: node.id, ratio: node.ratio }));
	const containerRef = useRef<HTMLDivElement | null>(null);
	const effectiveDirection = isNarrowLayout ? "vertical" : node.direction;
	const ratio = ratioState.nodeId === node.id ? ratioState.ratio : node.ratio;
	const tracks = getTaskPaneSplitTracks(effectiveDirection, ratio);
	const firstLabel = getTaskPaneNodeLabel(node.first);
	const secondLabel = getTaskPaneNodeLabel(node.second);
	const separatorLabel = `調整 ${firstLabel} 與 ${secondLabel} 大小`;
	const splitLabel = `${firstLabel} / ${secondLabel}`;

	const setSplitRatio = (value: number | ((currentRatio: number) => number)) => {
		setRatioState(current => {
			const currentRatio = current.nodeId === node.id ? current.ratio : node.ratio;
			const nextRatio = typeof value === "function" ? value(currentRatio) : value;
			return { nodeId: node.id, ratio: nextRatio };
		});
	};

	const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
		event.preventDefault();
		const resizeHandle = event.currentTarget;
		const containerRect = containerRef.current?.getBoundingClientRect();
		const containerPixels = effectiveDirection === "horizontal" ? (containerRect?.width ?? 0) : (containerRect?.height ?? 0);
		const startPointer = effectiveDirection === "horizontal" ? event.clientX : event.clientY;
		const startRatio = ratio;

		resizeHandle.setPointerCapture(event.pointerId);

		const handlePointerMove = (moveEvent: PointerEvent) => {
			const currentPointer = effectiveDirection === "horizontal" ? moveEvent.clientX : moveEvent.clientY;
			setSplitRatio(getTaskPaneSplitRatioFromPointerDelta(startRatio, currentPointer - startPointer, containerPixels));
		};

		const handlePointerUp = () => {
			if (resizeHandle.hasPointerCapture(event.pointerId)) {
				resizeHandle.releasePointerCapture(event.pointerId);
			}
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerUp);
		};

		document.body.style.cursor = effectiveDirection === "horizontal" ? "col-resize" : "row-resize";
		document.body.style.userSelect = "none";
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerUp);
	};

	const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
			return;
		}

		event.preventDefault();
		setSplitRatio(current => getTaskPaneSplitRatioFromKeyboard(current, event.key, effectiveDirection));
	};

	const gridStyle =
		effectiveDirection === "horizontal"
			? ({ gridTemplateColumns: `${tracks.firstTrack} ${TASK_PANE_SEPARATOR_TRACK} ${tracks.secondTrack}` } as CSSProperties)
			: ({ gridTemplateRows: `${tracks.firstTrack} ${TASK_PANE_SEPARATOR_TRACK} ${tracks.secondTrack}` } as CSSProperties);

	const splitChildren = (
		<>
			<TaskPaneRenderer
				node={node.first}
				isNarrowLayout={isNarrowLayout}
				renderPaneContent={renderPaneContent}
				isCollapsed={tracks.collapsedSide === "first"}
				collapsedDirection={effectiveDirection}
			/>
			<TaskPaneSeparator direction={effectiveDirection} label={separatorLabel} ratio={ratio} collapsedSide={tracks.collapsedSide} onPointerDown={handlePointerDown} onKeyDown={handleKeyDown} />
			<TaskPaneRenderer
				node={node.second}
				isNarrowLayout={isNarrowLayout}
				renderPaneContent={renderPaneContent}
				isCollapsed={tracks.collapsedSide === "second"}
				collapsedDirection={effectiveDirection}
			/>
		</>
	);

	if (isCollapsed) {
		return (
			<CollapsedTaskPaneSummary label={splitLabel} collapsedDirection={collapsedDirection}>
				<div className="hidden">{splitChildren}</div>
			</CollapsedTaskPaneSummary>
		);
	}

	return (
		<div ref={containerRef} className="grid h-full min-h-0 min-w-0" style={gridStyle}>
			{splitChildren}
		</div>
	);
}

function TaskPaneSeparator({
	direction,
	label,
	ratio,
	collapsedSide,
	onPointerDown,
	onKeyDown
}: {
	direction: TaskSplitDirection;
	label: string;
	ratio: number;
	collapsedSide: TaskPaneCollapsedSide;
	onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
	onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
}) {
	const isHorizontalSplit = direction === "horizontal";
	const firstCollapsedLabel = isHorizontalSplit ? "左側" : "上方";
	const secondCollapsedLabel = isHorizontalSplit ? "右側" : "下方";
	const collapsedHint = collapsedSide === "first" ? `，${firstCollapsedLabel}區塊已收合` : collapsedSide === "second" ? `，${secondCollapsedLabel}區塊已收合` : "";

	return (
		<button
			type="button"
			className={cn(
				"group relative grid shrink-0 place-items-center rounded-sm before:absolute before:-inset-1 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				isHorizontalSplit ? "h-full min-h-20 w-4 cursor-col-resize" : "h-4 min-w-20 cursor-row-resize"
			)}
			aria-label={`${label}${collapsedHint}`}
			aria-orientation={isHorizontalSplit ? "vertical" : "horizontal"}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(ratio)}
			data-local-space-shortcut="true"
			role="separator"
			onPointerDown={onPointerDown}
			onKeyDown={onKeyDown}
		>
			<span className={cn("rounded-full bg-muted-foreground/40 transition-colors group-hover:bg-primary/60", isHorizontalSplit ? "h-20 w-0.5" : "h-0.5 w-20")} aria-hidden="true" />
		</button>
	);
}

function CollapsedTaskPaneSummary({ label, collapsedDirection, children }: { label: string; collapsedDirection: TaskSplitDirection; children: React.ReactNode }) {
	return (
		<section className="relative grid h-full min-h-0 min-w-0 place-items-center overflow-hidden rounded-lg border bg-card text-card-foreground" aria-label={`${label} 已收合`}>
			<div className={cn("max-w-full truncate px-1 text-xs font-medium text-muted-foreground", collapsedDirection === "horizontal" && "max-h-full [writing-mode:vertical-rl]")}>{label}</div>
			{children}
		</section>
	);
}

function TaskPane({
	pane,
	children,
	isCollapsed = false,
	collapsedDirection = "horizontal"
}: {
	pane: TaskPaneLeaf;
	children: React.ReactNode;
	isCollapsed?: boolean;
	collapsedDirection?: TaskSplitDirection;
}) {
	return (
		<div
			className={cn("grid h-full min-h-0 min-w-0 overflow-hidden rounded-lg border bg-card", isCollapsed ? "grid-rows-[minmax(0,1fr)]" : "grid-rows-[auto_minmax(0,1fr)]")}
			role={isCollapsed ? "region" : undefined}
			aria-label={isCollapsed ? `${TASK_PANE_CONTENT_LABELS[pane.content]} 已收合` : undefined}
		>
			<header
				className={cn(
					"flex min-h-9 shrink-0 items-center justify-between gap-2 border-b bg-muted/35 px-3 py-1 short:min-h-7 short:py-0.5",
					pane.content === "public-ranking" && "bg-primary/10",
					isCollapsed && "min-h-0 justify-center border-b-0 p-1"
				)}
			>
				<div className="flex min-w-0 items-center gap-2">
					<h2
						className={cn(
							"truncate text-sm font-medium",
							isCollapsed && "text-xs text-muted-foreground",
							isCollapsed && collapsedDirection === "horizontal" && "max-h-full [writing-mode:vertical-rl]"
						)}
					>
						{TASK_PANE_CONTENT_LABELS[pane.content]}
					</h2>
				</div>
				{!isCollapsed && TASK_PANE_OWNERSHIP[pane.content] && (
					<span className={cn("inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium leading-5", pane.content === "public-ranking" ? "text-primary" : "text-muted-foreground")}>
						{pane.content === "public-ranking" ? <Users className="h-4 w-4" aria-hidden="true" /> : <UserRound className="h-4 w-4" aria-hidden="true" />}
						{TASK_PANE_OWNERSHIP[pane.content]}
					</span>
				)}
			</header>
			<div className={cn("min-h-0 overflow-hidden p-2", isCollapsed && "hidden")}>{children}</div>
		</div>
	);
}

export default function MeetingRoom() {
	const [micMode, setMicMode] = useState<MicMode>("private");
	const [taskId, setTaskId] = useState("lost-at-sea");
	const [taskTitle, setTaskTitle] = useState("Lost at Sea");
	const [taskDetail, setTaskDetail] = useState("");
	const [taskReferenceImageSrc, setTaskReferenceImageSrc] = useState("");
	const [taskReferenceImageAlt, setTaskReferenceImageAlt] = useState("");
	const [phase1BuilderConfig, setPhase1BuilderConfig] = useState<Phase1BuilderConfig | undefined>();
	const [taskRankingLimit, setTaskRankingLimit] = useState<number | undefined>();
	const [taskItems, setTaskItems] = useState<TaskConfigItem[]>([]);
	const [capstoneUploadError, setCapstoneUploadError] = useState("");
	const [rankingCompletionState, setRankingCompletionState] = useState<RankingCompletionState | null>(null);
	const [publicItems, setPublicItems] = useState<LostAtSeaItem[]>([]);
	const [privateItems, setPrivateItems] = useState<LostAtSeaItem[]>([]);
	const [publicRankingRevision, setPublicRankingRevision] = useState(0);
	const [privateRankingRevision, setPrivateRankingRevision] = useState(0);
	const [publicRankingChangeCount, setPublicRankingChangeCount] = useState<number | undefined>();
	const [privateRankingChangeCount, setPrivateRankingChangeCount] = useState<number | undefined>();
	const [currentPhase, setCurrentPhase] = useState<SessionPhase>(DEFAULT_SESSION_PHASE);
	const [phaseLayoutConfigById, setPhaseLayoutConfigById] = useState<Partial<Record<SessionPhase, TaskPaneLayoutConfig>>>({});
	const [timerEndTime, setTimerEndTime] = useState(0);
	const [previewItem, setPreviewItem] = useState<LostAtSeaItem | null>(null);
	const [jitsiStatus, setJitsiStatus] = useState<JitsiConnectionStatus>("loading");
	const [jitsiAudioSnapshot, setJitsiAudioSnapshot] = useState<JitsiAudioSnapshot>(EMPTY_JITSI_AUDIO_SNAPSHOT);
	const [isShortcutHelpOpen, setIsShortcutHelpOpen] = useState(false);
	const [isPrivateBoardCollapsed, setIsPrivateBoardCollapsed] = useState(false);
	const [privateBoardIdeaBlockUnreadState, setPrivateBoardIdeaBlockUnreadState] = useState<IdeaBlockUnreadState>({ count: 0, latestBlockId: null });
	const [privateBoardPublicChatUnreadCount, setPrivateBoardPublicChatUnreadCount] = useState(0);
	const [isJitsiCollapsed, setIsJitsiCollapsed] = useState(shouldDefaultCollapseJitsi);
	const [isJitsiFocused, setIsJitsiFocused] = useState(false);
	const [privateBoardWidth, setPrivateBoardWidth] = useState(() => {
		const storedWidth = Number(window.localStorage.getItem(PRIVATE_BOARD_WIDTH_STORAGE_KEY));
		return clampPrivateBoardWidth(Number.isFinite(storedWidth) ? storedWidth : DEFAULT_PRIVATE_BOARD_WIDTH);
	});
	const [jitsiHeight, setJitsiHeight] = useState(() => {
		return getPreferredJitsiHeight();
	});
	const [boardTab, setBoardTab] = useState<BoardTab>("ideablock");
	const [cueSlot, setCueSlot] = useState<HTMLDivElement | null>(null);
	const [captionSlot, setCaptionSlot] = useState<HTMLDivElement | null>(null);
	const [activeView, setActiveView] = useState<MeetingView>("task");
	const [taskLoadStatus, setTaskLoadStatus] = useState<TaskLoadStatus>("loading");
	const [taskLoadAttempt, setTaskLoadAttempt] = useState(0);
	const isKeyboardNavigationRef = useKeyboardNavigationRef();
	const [phaseNotice, setPhaseNotice] = useState<SessionPhase | null>(null);
	const [rankingError, setRankingError] = useState<string | null>(null);
	const [isConnectionLost, setIsConnectionLost] = useState(false);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [resizeCursor, setResizeCursor] = useState<"col-resize" | "row-resize" | null>(null);
	const isDraggingRef = useRef<Record<RankingScope, boolean>>({ public: false, private: false });
	const privateBoardRef = useRef<PrivateBoardHandle | null>(null);
	const pendingRankingRef = useRef<Record<RankingScope, RankingSnapshot | null>>({ public: null, private: null });
	const publicRankingScrollRef = useRef<HTMLDivElement | null>(null);
	const privateRankingScrollRef = useRef<HTMLDivElement | null>(null);
	const autoStartedMicKeyRef = useRef<string | null>(null);
	const { participantId, displayName, roomName } = useParticipantIdentity();
	const isParticipantIdValid = isValidParticipantId(participantId);
	const connectionParticipantId = isParticipantIdValid ? participantId : undefined;
	const sessionId = roomName;
	const { sendMessage, lastMessage, isConnected, hasGivenUp, reconnect, reconnectKey } = useWebSocket(sessionId, connectionParticipantId, displayName);
	const { participants: presenceParticipants } = usePresenceWebSocket(sessionId, connectionParticipantId, displayName, reconnectKey);
	const participantTranscriptionEnabled = useMemo(() => getParticipantTranscriptionEnabled(presenceParticipants, connectionParticipantId), [presenceParticipants, connectionParticipantId]);
	const isJoinRejected = isJoinRejectedMessage(lastMessage);
	const { startAudioStream, stopAudioStream, isAudioStreaming, isLocalSpeaking, lastAudioMessage, audioError } = useAudioStream(
		sessionId,
		connectionParticipantId,
		displayName,
		participantTranscriptionEnabled
	);
	const sensors = useSensors(
		useSensor(MouseSensor),
		useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
	);
	const hasAudioConnectionError = !!audioError;
	const audioErrorDescription = audioError ? describeAudioError(audioError, isAudioStreaming) : null;
	const micCapture = audioErrorDescription?.capture ?? "ok";
	const isMicDisabledForRole = audioError === AUDIO_TRANSCRIPTION_DISABLED_MESSAGE;
	const isMicBlocked = micCapture === "blocked";
	const isWhisperRecording = micMode === "private" && micCapture === "ok" && isAudioStreaming;
	const ownMicStatus = describeOwnMicStatus({
		micMode,
		capture: micCapture,
		isStreaming: isAudioStreaming,
		isConnected,
		isDisabledForRole: isMicDisabledForRole,
		isCallConnected: !isCallDownStatus(jitsiStatus)
	});
	// Public speech stays usable without the call because it still produces captions, but nobody hears it.
	const isCallDown = isCallDownStatus(jitsiStatus);
	const canStartPublicSpeech = !isMicBlocked && participantTranscriptionEnabled === true;
	const publicSpeechLockReason = isMicBlocked ? "麥克風無法使用" : isMicDisabledForRole ? "這個連線不使用麥克風" : "連線恢復後才能公開發言";
	const isPublicSpeechLocked = micMode !== "public" && !canStartPublicSpeech;
	const isCompactLayout = useMediaQuery("(max-width: 1279px)");
	// Same condition as the `rail:` variant in tailwind.config.js.
	const isRailLayout = useMediaQuery("(max-height: 500px) and (min-width: 640px) and (max-width: 1279px)");
	const isBoardHidden = isCompactLayout ? activeView !== "board" : isPrivateBoardCollapsed;
	const isVideoCollapsed = isJitsiCollapsed && !isCompactLayout;
	const isConnectionStopped = hasGivenUp && !isConnected;
	// Moves made while the socket is down never reach the server, so the lists stay locked until it is back.
	const rankingPausedReason = isConnected ? undefined : "連線恢復後才能調整排序";
	const closePreview = useCallback(() => setPreviewItem(null), []);
	const isPreviewOpen = !!previewItem && taskId !== "enhance-the-poster";
	const previewDialogRef = useDialogFocus<HTMLDivElement>(isPreviewOpen, closePreview);
	const handleJitsiAudioParticipantsChange = useCallback((snapshot: JitsiAudioSnapshot) => {
		setJitsiAudioSnapshot(snapshot);
	}, []);

	const taskItemsById = useMemo(() => Object.fromEntries(taskItems.map(item => [item.id, item])), [taskItems]);
	const defaultItemIds = useMemo(() => taskItems.map(item => item.id), [taskItems]);
	const publicRankIndexById = useMemo(() => createRankIndexById(publicItems), [publicItems]);
	const wasConnectionLostRef = useRef(false);
	useEffect(() => {
		// The banner about the lost connection just disappears, which nobody hears.
		if (wasConnectionLostRef.current && !isConnectionLost && isConnected) announce("已恢復連線。");
		wasConnectionLostRef.current = isConnectionLost;
	}, [isConnected, isConnectionLost]);
	// The drop can come from a render before the phase changed.
	const currentPhaseRef = useRef(currentPhase);
	useEffect(() => {
		currentPhaseRef.current = currentPhase;
	}, [currentPhase]);
	const publicServerRankingRef = useRef<ServerRanking | null>(null);
	const movedByOthersRef = useRef<string | null>(null);
	const publicListRef = useRef<{ items: LostAtSeaItem[]; changeCount?: number }>({ items: [] });
	const announceMoveByOthers = useCallback(() => {
		announce(
			() => {
				// While an item is held the list does not show the change yet; the end of the drag asks again.
				if (isDraggingRef.current.public) return null;
				const { items, changeCount } = publicListRef.current;
				const index = items.findIndex(item => item.id === movedByOthersRef.current);
				movedByOthersRef.current = null;
				// Nothing is said about who made the move, or about a list that is not on the screen.
				if (index < 0 || !publicRankingScrollRef.current?.getClientRects().length) return null;
				return `Public 排序更新：${describePlace(items[index].label, index + 1, changeCount)}`;
			},
			{ key: "public-ranking", delayMs: 1500 }
		);
	}, []);
	const publicRankingInteractionState = getRankingInteractionState("public", currentPhase);
	const shouldHighlightRankConflict = publicRankingInteractionState !== "hidden";
	const publicRankingLimit = getActiveRankingLimit(taskId, currentPhase, taskRankingLimit, publicItems.length);
	const privateRankingLimit = getActiveRankingLimit(taskId, currentPhase, taskRankingLimit, privateItems.length);
	const publicChangeCount = normalizeRankingChangeCount(publicRankingChangeCount, publicRankingLimit, publicItems.length);
	useEffect(() => {
		publicListRef.current = { items: publicItems, changeCount: publicChangeCount };
	}, [publicChangeCount, publicItems]);
	const privateChangeCount = normalizeRankingChangeCount(privateRankingChangeCount, privateRankingLimit, privateItems.length);
	const meetingLayoutStyle = {
		// The video and the notes share the right column; it closes only when both are hidden.
		"--private-board-width": `${isJitsiFocused ? 0 : isPrivateBoardCollapsed && isVideoCollapsed ? 18 : privateBoardWidth}px`,
		"--jitsi-height": isVideoCollapsed ? "0px" : isPrivateBoardCollapsed ? "minmax(0,1fr)" : `${jitsiHeight}px`,
		"--notes-height": isPrivateBoardCollapsed && !isVideoCollapsed ? "0px" : "minmax(0,1fr)"
	} as CSSProperties;
	const displayedJitsiAudioSnapshot = useMemo(
		() => withLocalSpeakingParticipant(jitsiAudioSnapshot, displayName, micMode === "public" && isLocalSpeaking),
		[displayName, isLocalSpeaking, jitsiAudioSnapshot, micMode]
	);
	const showRankingCompleteButton = taskId === CAPSTONE_TASK_ID && taskItems.length > 0 && currentPhase !== "reflect" && rankingCompletionState?.has_next_phase === true;
	const rankingCompletionCount = rankingCompletionState?.completed_count ?? 0;
	const rankingCompletionTotal = rankingCompletionState?.total_count ?? 0;
	const isRankingCompleteVoted = rankingCompletionState?.is_completed ?? false;
	const publicMicToggleLabel = micMode === "public" ? "切回悄悄話" : "切到公開發言";

	useEffect(() => {
		const handleFullscreenChange = () => {
			setIsFullscreen(!!document.fullscreenElement);
		};
		document.addEventListener("fullscreenchange", handleFullscreenChange);
		return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
	}, []);

	useEffect(() => {
		// A short grace period keeps the first connect and quick reconnects from flashing a warning.
		const timer = window.setTimeout(() => setIsConnectionLost(!isConnected), isConnected ? 0 : 2000);
		return () => window.clearTimeout(timer);
	}, [isConnected]);

	useEffect(() => {
		if (!phaseNotice) {
			return;
		}
		const timer = window.setTimeout(() => setPhaseNotice(null), PHASE_NOTICE_MS);
		return () => window.clearTimeout(timer);
	}, [phaseNotice]);

	useEffect(() => {
		if (!isShortcutHelpOpen) {
			return;
		}
		const closeShortcutHelp = (event: Event) => {
			if (event instanceof KeyboardEvent ? event.key === "Escape" : !(event.target instanceof Element && event.target.closest("[data-shortcut-help]"))) {
				setIsShortcutHelpOpen(false);
			}
		};
		window.addEventListener("pointerdown", closeShortcutHelp);
		window.addEventListener("keydown", closeShortcutHelp);
		return () => {
			window.removeEventListener("pointerdown", closeShortcutHelp);
			window.removeEventListener("keydown", closeShortcutHelp);
		};
	}, [isShortcutHelpOpen]);

	const toggleFullscreen = async () => {
		if (!document.fullscreenElement) {
			await document.documentElement.requestFullscreen();
		} else {
			await document.exitFullscreen();
		}
	};

	useEffect(() => {
		const abortController = new AbortController();

		const loadTaskConfig = async () => {
			try {
				if (isCapstoneSessionName(roomName)) {
					setTaskId(CAPSTONE_TASK_ID);
					setTaskTitle(CAPSTONE_TASK_TITLE);
					setTaskDetail(CAPSTONE_TASK_DETAIL);
					setTaskReferenceImageSrc("");
					setTaskReferenceImageAlt(CAPSTONE_TASK_TITLE);
					setPhase1BuilderConfig(undefined);
					setTaskRankingLimit(undefined);
				}
				const taskConfig = await fetchTaskConfig({ sessionName: roomName, signal: abortController.signal });
				const nextTaskItemsById = Object.fromEntries(taskConfig.items.map(item => [item.id, item]));
				const nextDefaultItemIds = taskConfig.items.map(item => item.id);
				const nextItems = createInitialItems(taskConfig.items);

				setTaskId(taskConfig.task_id);
				setPreviewItem(null);
				setTaskTitle(taskConfig.title);
				setTaskDetail(taskConfig.task_detail);
				setTaskReferenceImageSrc(taskConfig.reference_image_src || "");
				setTaskReferenceImageAlt(taskConfig.reference_image_alt || taskConfig.title);
				setPhase1BuilderConfig(taskConfig.phase1_builder);
				setTaskRankingLimit(normalizeRankingLimit(taskConfig.ranking_limit));
				const nextTaskPhases = normalizeSessionPhaseOptions(taskConfig.phases);
				setPhaseLayoutConfigById(createPhaseLayoutConfigById(taskConfig.phases));
				setCurrentPhase(current => (nextTaskPhases.some(phase => phase.id === current) ? current : (nextTaskPhases[0]?.id ?? DEFAULT_SESSION_PHASE)));
				setTaskItems(taskConfig.items);
				setPublicItems(current =>
					current.length > 0
						? createRankedItems(
								current.map(item => item.id),
								nextTaskItemsById,
								nextDefaultItemIds
							)
						: nextItems
				);
				setPrivateItems(current =>
					current.length > 0
						? createRankedItems(
								current.map(item => item.id),
								nextTaskItemsById,
								nextDefaultItemIds
							)
						: nextItems
				);
				setTaskLoadStatus("ready");
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") {
					return;
				}
				if (isCapstoneSessionName(roomName)) {
					setTaskId(CAPSTONE_TASK_ID);
					setTaskTitle(CAPSTONE_TASK_TITLE);
					setTaskDetail(CAPSTONE_TASK_DETAIL);
					setTaskReferenceImageSrc("");
					setTaskReferenceImageAlt(CAPSTONE_TASK_TITLE);
					setPhase1BuilderConfig(undefined);
					setTaskRankingLimit(undefined);
				}
				setTaskLoadStatus("error");
				console.error("Failed to load task config", error);
			}
		};

		void loadTaskConfig();

		return () => abortController.abort();
	}, [roomName, taskLoadAttempt]);

	const handleMic = useCallback(
		async (mode: MicMode) => {
			const shouldRetryCurrentMode = micMode === mode && hasAudioConnectionError;
			const nextMode = shouldRetryCurrentMode ? mode : mode;

			if (participantTranscriptionEnabled !== true) {
				// Leaving public speech must always work: this mutes the call even while the session is disconnected.
				if (nextMode === "private" && micMode === "public") {
					setMicMode("private");
					// Close the public recording too, or later speech would still reach the shared captions.
					// Private recording starts again once the role is confirmed.
					void stopAudioStream();
					autoStartedMicKeyRef.current = null;
				}
				await startAudioStream(nextMode);
				return;
			}

			setMicMode(nextMode);
			await startAudioStream(nextMode);
		},
		[hasAudioConnectionError, micMode, participantTranscriptionEnabled, startAudioStream, stopAudioStream]
	);

	const handleAudioReconnect = useCallback(() => {
		void handleMic(micMode);
	}, [handleMic, micMode]);

	const handlePublicMicActivation = useCallback(() => {
		if (isPublicSpeechLocked) {
			return;
		}
		void handleMic(getNextMicModeAfterPublicActivation(micMode));
	}, [handleMic, isPublicSpeechLocked, micMode]);

	const applyUploadedTaskItems = useCallback((nextTaskItems: TaskConfigItem[]) => {
		const nextTaskItemsById = Object.fromEntries(nextTaskItems.map(item => [item.id, item]));
		const nextDefaultItemIds = nextTaskItems.map(item => item.id);
		setTaskItems(nextTaskItems);
		setPublicItems(createRankedItems(nextDefaultItemIds, nextTaskItemsById, nextDefaultItemIds));
		setPrivateItems(createRankedItems(nextDefaultItemIds, nextTaskItemsById, nextDefaultItemIds));
		setPublicRankingRevision(current => current + 1);
		setPrivateRankingRevision(current => current + 1);
		setPublicRankingChangeCount(undefined);
		setPrivateRankingChangeCount(undefined);
		pendingRankingRef.current.public = null;
		pendingRankingRef.current.private = null;
	}, []);

	const handleCapstoneItemUpload = useCallback(
		(file: File) => {
			setCapstoneUploadError("");
			const load = async () => {
				try {
					const buffer = await file.arrayBuffer();
					const parsed = await parseSpreadsheetTaskItems(file.name, arrayBufferToBase64(buffer));
					applyUploadedTaskItems(parsed.items);
					sendMessage({
						type: "set_ranking_items",
						items: parsed.items
					});
				} catch (error) {
					try {
						const text = await file.text();
						const nextTaskItems = parseDelimitedTaskItems(text);
						if (nextTaskItems.length === 0) {
							throw error;
						}
						applyUploadedTaskItems(nextTaskItems);
						sendMessage({
							type: "set_ranking_items",
							items: nextTaskItems
						});
					} catch {
						console.error("Failed to parse capstone task items", error);
						setCapstoneUploadError(`「${file.name}」裡找不到題目。請對照下面的格式，確認 topic 旁邊或下方有題目，再重新上傳。`);
					}
				}
			};
			void load();
		},
		[applyUploadedTaskItems, sendMessage]
	);

	const handleRankingComplete = useCallback(() => {
		if (!isConnected || isRankingCompleteVoted || rankingCompletionTotal <= 0) {
			return;
		}
		sendMessage({
			type: "ranking_complete"
		});
	}, [isConnected, isRankingCompleteVoted, rankingCompletionTotal, sendMessage]);

	useEffect(() => {
		if (!connectionParticipantId || isJoinRejected || participantTranscriptionEnabled !== true) {
			return;
		}

		const autoStartKey = `${sessionId}:${connectionParticipantId}`;
		if (autoStartedMicKeyRef.current === autoStartKey) {
			return;
		}

		autoStartedMicKeyRef.current = autoStartKey;
		setMicMode("private");
		void startAudioStream("private");
	}, [connectionParticipantId, isJoinRejected, participantTranscriptionEnabled, sessionId, startAudioStream]);

	useEffect(() => {
		if (participantTranscriptionEnabled !== false) {
			return;
		}
		const timer = window.setTimeout(() => {
			setMicMode("private");
			void stopAudioStream();
			// Whispering starts again by itself if the host switches the role back.
			autoStartedMicKeyRef.current = null;
		}, 0);
		return () => window.clearTimeout(timer);
	}, [participantTranscriptionEnabled, stopAudioStream]);

	useEffect(() => {
		const handleMicShortcutKeyDown = (event: KeyboardEvent) => {
			// With Tab navigation, Space presses the focused control instead of opening the microphone to the room.
			if (event.key === " " && isKeyboardNavigationRef.current && isPressableTarget(event.target)) {
				return;
			}
			const shortcutTarget = getKeyboardShortcutTarget(event.target);
			if (
				shouldHandleExperimentSpaceShortcut({
					code: event.code,
					key: event.key,
					repeat: event.repeat,
					metaKey: event.metaKey,
					ctrlKey: event.ctrlKey,
					altKey: event.altKey,
					target: shortcutTarget
				})
			) {
				event.preventDefault();
				event.stopPropagation();
				handlePublicMicActivation();
				return;
			}

			if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || isEditableShortcutTarget(shortcutTarget)) {
				return;
			}

			if (isJitsiFocused && event.key === "Escape") {
				event.preventDefault();
				setIsJitsiFocused(false);
				setJitsiHeight(getPreferredJitsiHeight());
			}
		};

		window.addEventListener("keydown", handleMicShortcutKeyDown, true);
		return () => window.removeEventListener("keydown", handleMicShortcutKeyDown, true);
	}, [handlePublicMicActivation, isJitsiFocused, isKeyboardNavigationRef]);

	useEffect(() => {
		if (!isJitsiFocused) {
			return;
		}

		const previousOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			document.body.style.overflow = previousOverflow;
		};
	}, [isJitsiFocused]);

	const applyRankingSnapshot = useCallback(
		(scope: RankingScope, snapshot: RankingSnapshot) => {
			if (defaultItemIds.length === 0) {
				pendingRankingRef.current[scope] = snapshot;
				return;
			}
			if (scope === "private") {
				setPrivateRankingRevision(snapshot.revision);
				setPrivateItems(createRankedItems(snapshot.items, taskItemsById, defaultItemIds));
				setPrivateRankingChangeCount(snapshot.change_count);
				return;
			}

			setPublicRankingRevision(snapshot.revision);
			setPublicItems(createRankedItems(snapshot.items, taskItemsById, defaultItemIds));
			setPublicRankingChangeCount(snapshot.change_count);
		},
		[defaultItemIds, taskItemsById]
	);

	useEffect(() => {
		if (defaultItemIds.length === 0) {
			return;
		}

		(["public", "private"] as RankingScope[]).forEach(scope => {
			const pendingRanking = pendingRankingRef.current[scope];
			if (!pendingRanking || isDraggingRef.current[scope]) {
				return;
			}
			applyRankingSnapshot(scope, pendingRanking);
			pendingRankingRef.current[scope] = null;
		});
	}, [applyRankingSnapshot, defaultItemIds.length]);

	const handleRankingDragCancel = (scope: RankingScope) => {
		isDraggingRef.current[scope] = false;
		if (scope === "public" && movedByOthersRef.current) announceMoveByOthers();
		const pendingRanking = pendingRankingRef.current[scope];
		if (pendingRanking) {
			applyRankingSnapshot(scope, pendingRanking);
			pendingRankingRef.current[scope] = null;
		}
	};

	const handleRankingDragEnd = (scope: RankingScope, event: DragEndEvent) => {
		const { active, over } = event;
		// The host may have moved on while the item was held; a list that is locked by now must not change.
		if (getRankingInteractionState(scope, currentPhaseRef.current) !== "editable") {
			handleRankingDragCancel(scope);
			return;
		}
		const isMoved = !!over && active.id !== over.id && moveRankedItem(scope, active.id, over.id);
		if (!isMoved) {
			// A move that was refused shows an error, which is read out by itself.
			if (!over || active.id === over.id) {
				// An update that arrived meanwhile is shown as soon as the item is let go.
				const pending = pendingRankingRef.current[scope];
				const scopedItems = scope === "private" ? privateItems : publicItems;
				const rank = (pending ? pending.items.indexOf(String(active.id)) : scopedItems.findIndex(item => item.id === active.id)) + 1;
				const label = scopedItems.find(item => item.id === active.id)?.label;
				const limit = scope === "private" ? privateRankingLimit : publicRankingLimit;
				const changeCount = pending ? normalizeRankingChangeCount(pending.change_count, limit, pending.items.length) : scope === "private" ? privateChangeCount : publicChangeCount;
				if (rank > 0 && label) announce(describePlace(label, rank, changeCount));
			}
			handleRankingDragCancel(scope);
			return;
		}
		isDraggingRef.current[scope] = false;
		pendingRankingRef.current[scope] = null;
		if (scope === "public" && movedByOthersRef.current) announceMoveByOthers();
	};

	const handleRankSelect = (scope: RankingScope, itemId: string, value: string) => {
		if (value === RANK_OPTION_UNCHANGED) {
			moveRankedItem(scope, itemId, getRankingCutoffDropId(scope));
			return;
		}
		const scopedItems = scope === "private" ? privateItems : publicItems;
		const changeCount = scope === "private" ? privateChangeCount : publicChangeCount;
		const target = scopedItems[Number(value) - 1];
		// The first unchanged item already sits at the next rank; choosing that rank still has to include it.
		const joinsRanking = changeCount !== undefined && scopedItems.findIndex(item => item.id === itemId) >= changeCount;
		if (target && (target.id !== itemId || joinsRanking)) {
			moveRankedItem(scope, itemId, target.id);
		}
	};

	const moveRankedItem = (scope: RankingScope, activeId: UniqueIdentifier, overId: UniqueIdentifier): boolean => {
		setRankingError(null);

		const currentItems = scope === "private" ? privateItems : publicItems;
		const currentRevision = scope === "private" ? privateRankingRevision : publicRankingRevision;
		const currentChangeCount = scope === "private" ? privateChangeCount : publicChangeCount;
		const oldIndex = currentItems.findIndex(item => item.id === activeId);
		const isCutoffDrop = isRankingCutoffDropId(overId, scope);
		const newIndex = isCutoffDrop ? currentChangeCount : currentItems.findIndex(item => item.id === overId);
		if (oldIndex < 0 || newIndex === undefined || newIndex < 0) {
			return false;
		}
		const rankingLimit = getActiveRankingLimit(taskId, currentPhase, taskRankingLimit, currentItems.length);
		const nextChangeCount = getNextRankingChangeCount({
			currentChangeCount,
			rankingLimit,
			itemCount: currentItems.length,
			oldIndex,
			targetIndex: newIndex
		});

		const isSent = sendMessage({
			type: "ranking_move",
			scope,
			itemId: String(activeId),
			toIndex: newIndex,
			baseRevision: currentRevision
		});
		if (!isSent) {
			setRankingError("連線中斷，這次移動沒有生效。恢復連線後請再試一次。");
			return false;
		}

		// The server applies this move to its own latest order, so an update that arrived during the drag comes first here as well.
		const pending = pendingRankingRef.current[scope];
		const latestItems = pending ? createRankedItems(pending.items, taskItemsById, defaultItemIds) : currentItems;
		const shownChangeCount = pending
			? getNextRankingChangeCount({
					currentChangeCount: normalizeRankingChangeCount(pending.change_count, rankingLimit, latestItems.length),
					rankingLimit,
					itemCount: latestItems.length,
					oldIndex: latestItems.findIndex(item => item.id === activeId),
					targetIndex: newIndex
				})
			: nextChangeCount;
		const updateItems = (current: LostAtSeaItem[]) => moveRankingItem(pending ? latestItems : current, activeId, newIndex);

		if (scope === "private") {
			setPrivateItems(updateItems);
			setPrivateRankingChangeCount(shownChangeCount);
		} else {
			setPublicItems(updateItems);
			setPublicRankingChangeCount(shownChangeCount);
			// The own message says where the item is; repeating it as an update would sound like someone else.
			if (movedByOthersRef.current === activeId) movedByOthersRef.current = null;
		}
		announce(describePlace(currentItems[oldIndex].label, Math.min(newIndex, latestItems.length - 1) + 1, shownChangeCount));
		return true;
	};

	useEffect(() => {
		const handleResize = () => {
			setPrivateBoardWidth(current => clampPrivateBoardWidth(current));
			setJitsiHeight(current => clampJitsiHeight(current));
		};
		const visualViewport = window.visualViewport;

		window.addEventListener("resize", handleResize);
		visualViewport?.addEventListener("resize", handleResize);
		return () => {
			window.removeEventListener("resize", handleResize);
			visualViewport?.removeEventListener("resize", handleResize);
		};
	}, []);

	useEffect(() => {
		window.localStorage.setItem(PRIVATE_BOARD_WIDTH_STORAGE_KEY, String(privateBoardWidth));
	}, [privateBoardWidth]);

	const handlePrivateBoardResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		event.preventDefault();
		const resizeHandle = event.currentTarget;
		resizeHandle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = privateBoardWidth;

		const handlePointerMove = (moveEvent: PointerEvent) => {
			setPrivateBoardWidth(clampPrivateBoardWidth(startWidth - (moveEvent.clientX - startX)));
		};

		const handlePointerUp = () => {
			if (resizeHandle.hasPointerCapture(event.pointerId)) {
				resizeHandle.releasePointerCapture(event.pointerId);
			}
			setResizeCursor(null);
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerUp);
		};

		setResizeCursor("col-resize");
		document.body.style.cursor = "col-resize";
		document.body.style.userSelect = "none";
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerUp);
	};

	const handlePrivateBoardResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
			return;
		}

		event.preventDefault();
		const direction = event.key === "ArrowLeft" ? 1 : -1;
		setPrivateBoardWidth(current => clampPrivateBoardWidth(current + direction * 24));
	};

	const openPrivateBoard = useCallback(() => {
		setActiveView("board");
		setIsPrivateBoardCollapsed(false);
		window.setTimeout(() => privateBoardRef.current?.markVisiblePublicChatRead(), 0);
	}, []);

	const openUnreadIdeaBlocks = useCallback(() => {
		setActiveView("board");
		setIsPrivateBoardCollapsed(false);
		window.setTimeout(() => privateBoardRef.current?.openLatestUnreadIdeaBlock(), 0);
	}, []);

	const openIdeaComposer = useCallback(() => {
		setIsJitsiFocused(false);
		setActiveView("board");
		setIsPrivateBoardCollapsed(false);
		window.setTimeout(() => privateBoardRef.current?.focusIdeaComposer(), 0);
	}, []);

	const openUnreadPublicChat = useCallback(() => {
		setActiveView("board");
		setIsPrivateBoardCollapsed(false);
		window.setTimeout(() => privateBoardRef.current?.openPublicChat(), 0);
	}, []);

	const handleJitsiResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		event.preventDefault();
		setIsJitsiFocused(false);
		const resizeHandle = event.currentTarget;
		resizeHandle.setPointerCapture(event.pointerId);
		const startY = event.clientY;
		const startHeight = jitsiHeight;

		const handlePointerMove = (moveEvent: PointerEvent) => {
			setJitsiHeight(clampJitsiHeight(startHeight + (moveEvent.clientY - startY)));
		};

		const handlePointerUp = () => {
			if (resizeHandle.hasPointerCapture(event.pointerId)) {
				resizeHandle.releasePointerCapture(event.pointerId);
			}
			setResizeCursor(null);
			document.body.style.cursor = "";
			document.body.style.userSelect = "";
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerUp);
		};

		setResizeCursor("row-resize");
		document.body.style.cursor = "row-resize";
		document.body.style.userSelect = "none";
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerUp);
	};

	const handleJitsiResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
			return;
		}

		event.preventDefault();
		setIsJitsiFocused(false);
		const direction = event.key === "ArrowDown" ? 1 : -1;
		setJitsiHeight(current => clampJitsiHeight(current + direction * 24));
	};

	const handleJitsiFocusToggle = () => {
		const shouldFocusJitsi = !isJitsiFocused;
		setIsJitsiCollapsed(false);
		setIsJitsiFocused(shouldFocusJitsi);
		if (!shouldFocusJitsi) {
			setJitsiHeight(getPreferredJitsiHeight());
		}
	};

	useEffect(() => {
		if (!lastMessage) {
			return;
		}

		if (isPhaseChangedMessage(lastMessage)) {
			queueMicrotask(() => {
				const nextPhase = normalizeSessionPhase(lastMessage.phase);
				if (nextPhase) {
					setCurrentPhase(nextPhase);
					setPhaseNotice(nextPhase);
					announce(`已進入 ${getSessionPhaseLabel(nextPhase)}。${getSessionPhaseHint(nextPhase)}`);
					setRankingCompletionState(current =>
						current
							? {
									...current,
									current_phase: nextPhase,
									completed_participant_ids: [],
									completed_count: 0,
									is_completed: false
								}
							: current
					);
				}
				setTimerEndTime(lastMessage.end_time_ms || 0);
			});
			return;
		}

		if (isCountdownChangedMessage(lastMessage)) {
			queueMicrotask(() => {
				const nextPhase = normalizeSessionPhase(lastMessage.current_phase);
				if (nextPhase) setCurrentPhase(nextPhase);
				setTimerEndTime(lastMessage.timer_end_time_ms ?? lastMessage.end_time_ms ?? 0);
			});
			return;
		}

		if (isBoardStateMessage(lastMessage)) {
			if ("ranking_completion" in lastMessage) {
				// eslint-disable-next-line react-hooks/set-state-in-effect -- same as the ranking updates below
				setRankingCompletionState(isRankingCompletionState(lastMessage.ranking_completion) ? lastMessage.ranking_completion : null);
			}
			const timerEndTimeMs = lastMessage.timer_end_time_ms;
			if (lastMessage.current_phase || typeof timerEndTimeMs === "number") {
				queueMicrotask(() => {
					const nextPhase = normalizeSessionPhase(lastMessage.current_phase);
					if (nextPhase) setCurrentPhase(nextPhase);
					if (typeof timerEndTimeMs === "number") setTimerEndTime(timerEndTimeMs);
				});
			}

			const publicRanking = lastMessage.public_ranking ?? (lastMessage.ranking ? { revision: lastMessage.revision, items: lastMessage.ranking.items } : null);
			const privateRanking = lastMessage.private_ranking;
			// Before the branch for sessions with their own items, which leaves early.
			if (publicRanking) publicServerRankingRef.current = publicRanking;
			if (isTaskConfigItemList(lastMessage.ranking_items)) {
				const nextTaskItems = lastMessage.ranking_items;
				// These rankings are newer than any that wait for the end of a drag.
				if (publicRanking) pendingRankingRef.current.public = null;
				if (privateRanking) pendingRankingRef.current.private = null;
				const nextTaskItemsById = Object.fromEntries(nextTaskItems.map(item => [item.id, item]));
				const nextDefaultItemIds = nextTaskItems.map(item => item.id);
				queueMicrotask(() => {
					setTaskItems(nextTaskItems);
					if (publicRanking) {
						setPublicRankingRevision(publicRanking.revision);
						setPublicItems(createRankedItems(publicRanking.items, nextTaskItemsById, nextDefaultItemIds));
						setPublicRankingChangeCount(publicRanking.change_count);
					}
					if (privateRanking) {
						setPrivateRankingRevision(privateRanking.revision);
						setPrivateItems(createRankedItems(privateRanking.items, nextTaskItemsById, nextDefaultItemIds));
						setPrivateRankingChangeCount(privateRanking.change_count);
					}
				});
				return;
			}
			const rankings: Array<[RankingScope, RankingSnapshot]> = [];
			if (publicRanking) {
				rankings.push(["public", publicRanking]);
			}
			if (privateRanking) {
				rankings.push(["private", privateRanking]);
			}

			rankings.forEach(([scope, nextRanking]) => {
				if (isDraggingRef.current[scope]) {
					pendingRankingRef.current[scope] = nextRanking;
					return;
				}
				applyRankingSnapshot(scope, nextRanking);
			});
			return;
		}

		if (isRankingCompletionStateMessage(lastMessage)) {
			setRankingCompletionState(lastMessage);
			return;
		}

		if (isRankingItemsChangedMessage(lastMessage)) {
			applyUploadedTaskItems(lastMessage.ranking_items);
			if (isRankingSnapshot(lastMessage.public_ranking)) {
				publicServerRankingRef.current = lastMessage.public_ranking;
				applyRankingSnapshot("public", lastMessage.public_ranking);
			}
			return;
		}

		if (isRankingErrorMessage(lastMessage)) {
			const { current: savedRanking } = lastMessage;
			const scope = lastMessage.scope === "private" ? "private" : "public";
			if (isRankingSnapshot(savedRanking)) {
				if (scope === "public") publicServerRankingRef.current = savedRanking;
				applyRankingSnapshot(scope, savedRanking);
			}
			setRankingError(isRankingSnapshot(savedRanking) ? "已還原到上次儲存的順序，請再試一次。" : "請確認題目清單後再試一次。");
			return;
		}

		if (isRankingStateMessage(lastMessage)) {
			const scope = lastMessage.scope === "private" ? "private" : "public";
			const nextRanking = {
				revision: lastMessage.revision,
				items: lastMessage.items,
				change_count: lastMessage.change_count
			};
			if (scope === "public") {
				const previous = publicServerRankingRef.current;
				publicServerRankingRef.current = nextRanking;
				// Own moves were announced when they were made.
				const movedId = previous && lastMessage.updatedBy !== participantId ? findServerMove(previous, nextRanking) : null;
				if (movedId) {
					movedByOthersRef.current = movedId;
					announceMoveByOthers();
				}
			}
			if (isDraggingRef.current[scope]) {
				pendingRankingRef.current[scope] = nextRanking;
				return;
			}
			applyRankingSnapshot(scope, nextRanking);
		}
	}, [announceMoveByOthers, applyRankingSnapshot, applyUploadedTaskItems, lastMessage, participantId]);

	const privateBoardUnreadCount = privateBoardIdeaBlockUnreadState.count;
	const privateBoardUnreadCountLabel = formatUnreadCount(privateBoardUnreadCount);
	const privateBoardPublicChatUnreadCountLabel = formatUnreadCount(privateBoardPublicChatUnreadCount);

	const rankingEmptyMessage = taskId === CAPSTONE_TASK_ID ? "上傳題目清單後就能開始排序。" : "目前沒有可排序的項目。";
	const selectView = (view: MeetingView) => {
		if (view === "chat") {
			openUnreadPublicChat();
			return;
		}
		setActiveView(view);
		if (view === "board" && boardTab === "public-chat") {
			privateBoardRef.current?.openIdeaBlocks();
		}
	};

	if (!isParticipantIdValid) {
		return (
			<main className="grid min-h-screen place-items-center bg-background p-4 text-foreground">
				<section className="grid max-w-md gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
					<div className="flex items-center gap-3">
						<AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
						<h1 className="text-lg font-semibold">這個會議連結不正確</h1>
					</div>
					<p className="text-sm leading-6">請向主持人索取新的會議連結。</p>
					<p className="text-sm leading-6 text-muted-foreground">
						這個連結裡的參與者編號是「<span className="break-all font-medium text-foreground">{participantId}</span>」，但編號必須是整數。
					</p>
					<Button type="button" variant="outline" onClick={() => window.location.assign(window.location.pathname)}>
						我是主持人，重新產生連結
					</Button>
				</section>
			</main>
		);
	}

	if (isJoinRejected) {
		return (
			<main className="grid min-h-screen place-items-center bg-background p-4 text-foreground">
				<section className="grid max-w-md gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
					<div className="flex items-center gap-3">
						<AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
						<h1 className="text-lg font-semibold">目前無法進入會議</h1>
					</div>
					<div className="grid gap-1 text-sm leading-6 text-muted-foreground">
						<p>參與者編號 {participantId} 正在這場會議中使用，同一個編號不能重複進入。</p>
						<p>如果你剛重新整理頁面，請稍等幾秒再試一次；若已在其他分頁開啟，請回到那個分頁。</p>
						<p>如果你沒有開啟其他分頁，請向主持人索取新的會議連結。</p>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button type="button" className="flex-1" onClick={() => window.location.reload()}>
							再試一次
						</Button>
						<Button type="button" variant="outline" className="flex-1" onClick={() => window.location.assign(window.location.pathname)}>
							我是主持人，重新產生連結
						</Button>
					</div>
				</section>
			</main>
		);
	}

	return (
		<main
			className={cn(
				"grid h-[100dvh] grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-y-2 overflow-hidden bg-background p-2 text-foreground sm:p-3 xl:grid-cols-[minmax(0,1fr)_var(--private-board-width)] xl:grid-rows-[var(--jitsi-height)_auto_var(--notes-height)_auto] xl:gap-x-4 xl:gap-y-0 xl:p-4 short:gap-1.5 short:p-1.5 rail:grid-cols-[4.25rem_minmax(0,1fr)_11rem] rail:grid-rows-[auto_minmax(0,1fr)]",
				// At high zoom the page scrolls instead of leaving no room for the task. Enlarged video always fits the window.
				isJitsiFocused ? "xl:gap-x-0" : "max-sm:min-h-[30rem] rail:min-h-[20rem]"
			)}
			style={meetingLayoutStyle}
		>
			{/* The task name is only shown with the task itself; the other phone views need a main heading as well. */}
			{isCompactLayout && activeView !== "task" && <h1 className="sr-only">{taskTitle}</h1>}
			{resizeCursor && <div className="fixed inset-0 z-50 touch-none select-none" style={{ cursor: resizeCursor }} />}
			<nav
				className="sr-only focus-within:not-sr-only focus-within:fixed focus-within:left-2 focus-within:top-2 focus-within:z-[80] focus-within:flex focus-within:gap-2 focus-within:rounded-md focus-within:border focus-within:bg-background focus-within:p-2 focus-within:shadow-md"
				aria-label="快速跳轉"
			>
				{!isMicDisabledForRole && (
					<Button type="button" size="sm" variant="outline" onClick={() => document.getElementById("speech-controls")?.querySelector("button")?.focus()}>
						跳到發言控制
					</Button>
				)}
				<Button type="button" size="sm" variant="outline" onClick={openIdeaComposer}>
					跳到想法輸入
				</Button>
			</nav>
			{(!isJitsiFocused || !isCompactLayout) && (
				<MeetingViewNav
					activeView={activeView === "board" && boardTab === "public-chat" ? "chat" : activeView}
					unreadCounts={{ board: privateBoardUnreadCount, chat: privateBoardPublicChatUnreadCount }}
					onSelect={selectView}
					status={<CompactPhaseStatus phase={currentPhase} endTimeMs={timerEndTime} />}
				/>
			)}
			{isCompactLayout && <div ref={setCueSlot} className={cn("col-start-1 row-start-2 -mb-2 min-w-0 rail:col-start-2 rail:row-start-1 rail:-mb-1.5", isJitsiFocused && "hidden")} />}
			<div className="contents text-card-foreground">
				<div
					className={cn("col-start-1 row-start-3 min-h-0 min-w-0 rail:col-start-2 rail:row-start-2 xl:row-span-3 xl:row-start-1", activeView !== "task" && "max-xl:hidden", isJitsiFocused && "hidden")}
				>
					<TaskWorkspace
						currentPhase={currentPhase}
						taskTitle={taskTitle}
						taskDetail={taskDetail}
						referenceImageSrc={taskReferenceImageSrc}
						referenceImageAlt={taskReferenceImageAlt}
						sessionId={sessionId}
						participantId={participantId}
						taskId={taskId}
						phase1Builder={phase1BuilderConfig}
						phaseLayoutConfig={phaseLayoutConfigById[currentPhase]}
						capstoneItemCount={taskItems.length}
						capstoneUploadError={capstoneUploadError}
						notice={phaseNotice && <StatusBanner tone="info" isSingleLine title={`已進入 ${getSessionPhaseLabel(phaseNotice)}`} detail={getSessionPhaseHint(phaseNotice)} />}
						loadStatus={taskLoadStatus}
						headerStatus={isCompactLayout ? null : <CompactPhaseStatus phase={currentPhase} endTimeMs={timerEndTime} isInline />}
						completionVote={
							showRankingCompleteButton ? (
								<div className="flex items-center gap-2">
									<Button
										type="button"
										variant={isRankingCompleteVoted ? "outline" : "default"}
										size="sm"
										className="gap-1.5 text-sm"
										aria-pressed={isRankingCompleteVoted}
										disabled={!isConnected || isRankingCompleteVoted || rankingCompletionTotal <= 0}
										onClick={handleRankingComplete}
									>
										<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
										{isRankingCompleteVoted ? "已送出完成" : "我排好了"}
									</Button>
									<span className="whitespace-nowrap text-sm font-medium tabular-nums">
										{rankingCompletionCount}/{rankingCompletionTotal} 人完成
									</span>
								</div>
							) : null
						}
						onRetryLoad={() => {
							setTaskLoadStatus("loading");
							setTaskLoadAttempt(current => current + 1);
						}}
						onCapstoneItemUpload={handleCapstoneItemUpload}
						renderPublicRanking={() => (
							// The lists change places between phases. Without a key React would hand a held item from one list to the other.
							<LostAtSeaRankingPanel
								key="public"
								scope="public"
								title="Public 排序"
								status="協作中"
								items={publicItems}
								sensors={sensors}
								onDragStart={() => {
									isDraggingRef.current.public = true;
								}}
								onDragCancel={() => handleRankingDragCancel("public")}
								onDragEnd={event => handleRankingDragEnd("public", event)}
								onSelectRank={(itemId, value) => handleRankSelect("public", itemId, value)}
								showImages={taskId !== "enhance-the-poster"}
								onPreviewItem={setPreviewItem}
								rankingLimit={publicRankingLimit}
								changeCount={publicChangeCount}
								scrollContainerRef={publicRankingScrollRef}
								participantId={participantId}
								participantDisplayName={displayName}
								emptyMessage={rankingEmptyMessage}
								pausedReason={rankingPausedReason}
								readOnly={publicRankingInteractionState === "readonly"}
							/>
						)}
						renderPrivateRanking={() => (
							<LostAtSeaRankingPanel
								key="private"
								scope="private"
								title="Private 排序"
								status={`${displayName} (${participantId})`}
								items={privateItems}
								sensors={sensors}
								onDragStart={() => {
									isDraggingRef.current.private = true;
								}}
								onDragCancel={() => handleRankingDragCancel("private")}
								onDragEnd={event => handleRankingDragEnd("private", event)}
								onSelectRank={(itemId, value) => handleRankSelect("private", itemId, value)}
								showImages={taskId !== "enhance-the-poster"}
								onPreviewItem={setPreviewItem}
								rankingLimit={privateRankingLimit}
								changeCount={privateChangeCount}
								scrollContainerRef={privateRankingScrollRef}
								participantId={participantId}
								participantDisplayName={displayName}
								emptyMessage={rankingEmptyMessage}
								pausedReason={rankingPausedReason}
								getRankDelta={item => {
									if (!shouldHighlightRankConflict) {
										return undefined;
									}
									const publicRank = publicRankIndexById.get(item.id);
									return publicRank == null ? undefined : item.rank - publicRank;
								}}
							/>
						)}
					/>
				</div>

				<div className={cn("hidden h-4 grid-cols-[1fr_auto_1fr] items-center gap-2 xl:col-start-2 xl:row-start-2", !isVideoCollapsed && !isJitsiFocused && !isPrivateBoardCollapsed && "xl:grid")}>
					<div />
					{!isVideoCollapsed && (
						<button
							type="button"
							className="group relative grid h-4 w-20 cursor-row-resize before:absolute before:-inset-1 place-items-center rounded-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-label="調整視訊區塊高度"
							aria-orientation="horizontal"
							aria-valuemin={MIN_JITSI_HEIGHT}
							aria-valuenow={jitsiHeight}
							role="separator"
							onPointerDown={handleJitsiResizeStart}
							onKeyDown={handleJitsiResizeKeyDown}
						>
							<span className="h-0.5 w-20 rounded-full bg-muted-foreground/40 transition-colors group-hover:bg-primary/60" aria-hidden="true" />
						</button>
					)}
					<div />
				</div>

				<div
					className={cn(
						"relative col-start-1 row-start-3 min-h-0 overflow-hidden bg-muted rail:col-start-2 rail:row-start-2 xl:col-start-2 xl:row-start-1",
						// Kept mounted (not display:none) so the call keeps running while another view is open.
						activeView !== "video" && !isJitsiFocused && "max-xl:pointer-events-none max-xl:invisible",
						!isJitsiFocused && "rounded-lg border",
						isJitsiFocused && "bg-black max-xl:row-span-2 max-xl:row-start-2 rail:col-span-2 rail:col-start-1 rail:row-span-2 rail:row-start-1 xl:col-span-2 xl:col-start-1 xl:row-span-3",
						isVideoCollapsed && !isJitsiFocused && "border-transparent bg-transparent"
					)}
					role="region"
					aria-label={isJitsiFocused ? "視訊放大模式" : "視訊"}
				>
					<div className={cn("absolute inset-0", isVideoCollapsed && "invisible")}>
						<JitsiRoom
							meetingDomain={jitsiBaseUrl}
							roomName={roomName}
							displayName={displayName}
							micMode={micMode}
							isLocalSpeaking={isLocalSpeaking}
							allowInteraction={isJitsiFocused}
							onStatusChange={setJitsiStatus}
							onAudioParticipantsChange={handleJitsiAudioParticipantsChange}
						/>
					</div>
					{!isVideoCollapsed && (
						<>
							{!isJitsiFocused && !isCompactLayout && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="absolute left-2 top-2 z-40 h-8 gap-1.5 bg-background/90 shadow-sm backdrop-blur"
									aria-label="收合視訊"
									title="收合視訊"
									aria-expanded="true"
									onClick={() => {
										setIsJitsiFocused(false);
										setIsJitsiCollapsed(true);
									}}
								>
									<PanelTopClose className="h-4 w-4" aria-hidden="true" />
									<span className="xl:[@media(max-height:799px)]:sr-only">收合</span>
								</Button>
							)}
							{isJitsiFocused && (
								<div className="absolute left-2 top-2 z-40">
									<CompactPhaseStatus phase={currentPhase} endTimeMs={timerEndTime} isInline />
								</div>
							)}
							{(isJitsiFocused || jitsiStatus !== "unavailable") && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="absolute right-2 top-2 z-40 h-8 gap-1.5 bg-background/90 shadow-sm backdrop-blur"
									aria-label={isJitsiFocused ? "退出視訊放大模式" : "放大視訊"}
									title={isJitsiFocused ? "退出視訊放大模式" : "放大視訊"}
									aria-pressed={isJitsiFocused}
									onClick={handleJitsiFocusToggle}
								>
									{isJitsiFocused ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
									<span className={cn(!isJitsiFocused && "xl:[@media(max-height:799px)]:sr-only")}>{isJitsiFocused ? "退出放大" : "放大"}</span>
								</Button>
							)}
						</>
					)}
				</div>

				<div className="col-start-1 row-start-4 grid gap-1.5 rail:col-start-3 rail:row-span-2 rail:row-start-1 rail:content-between rail:overflow-y-auto rail:pl-1 xl:row-start-4 xl:pt-1.5">
					{(isConnectionStopped || isConnectionLost) && (
						<StatusBanner
							tone="error"
							shortDetail={`排序、聊天${isPublicSpeechLocked ? "、公開發言" : ""}暫停。想法仍可輸入，文字會保留`}
							title={isConnectionStopped ? "無法連上會議" : "連線中斷，正在重新連線"}
							detail={`排序、聊天${isPublicSpeechLocked ? "與公開發言" : ""}已暫停。想法仍可輸入，沒存成功時文字會保留。`}
						>
							<Button type="button" variant="outline" size="sm" className="shrink-0" onClick={reconnect}>
								{isConnectionStopped ? "重新連線" : "立即重試"}
							</Button>
						</StatusBanner>
					)}
					{rankingError && (
						<StatusBanner tone="error" title="排序沒有儲存" detail={rankingError}>
							<Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setRankingError(null)}>
								知道了
							</Button>
						</StatusBanner>
					)}
					{audioErrorDescription && !isMicDisabledForRole && !isConnectionStopped && (
						<StatusBanner
							tone={audioErrorDescription.tone}
							title={audioErrorDescription.title}
							detail={audioErrorDescription.detail}
							shortDetail={micCapture === "unrecorded" && audioErrorDescription.tone === "error" ? "不會產生逐字稿" : undefined}
						>
							{audioErrorDescription.canRetry && (
								<>
									<Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={openIdeaComposer}>
										改用文字
									</Button>
									<Button type="button" variant="outline" size="sm" className="shrink-0" onClick={handleAudioReconnect}>
										重新連線音訊
									</Button>
								</>
							)}
						</StatusBanner>
					)}
					<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] rail:grid-cols-1">
						<div className="flex min-w-0 items-center gap-2">
							{isVideoCollapsed && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="shrink-0 gap-1.5"
									aria-label="展開視訊"
									aria-expanded="false"
									onClick={() => {
										setIsJitsiFocused(false);
										setIsJitsiCollapsed(false);
										setJitsiHeight(getPreferredJitsiHeight());
									}}
								>
									<Video className="h-4 w-4" aria-hidden="true" />
									視訊
									<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
								</Button>
							)}
							<MicStatusIndicator
								snapshot={displayedJitsiAudioSnapshot}
								isCallDown={isCallDown}
								isSessionDown={isConnectionLost || isConnectionStopped}
								isPublic={micMode === "public"}
								ownStatus={ownMicStatus}
								ownTone={isMicDisabledForRole ? "idle" : micCapture === "stalled" ? "warning" : micCapture !== "ok" ? "error" : isAudioStreaming ? "active" : "idle"}
							/>
						</div>
						{isMicDisabledForRole ? (
							<p className="order-last col-span-2 rounded-lg bg-muted px-3 py-2 text-center text-sm sm:order-none sm:col-span-1 rail:text-left">不會收音，也不會產生逐字稿</p>
						) : (
							<div
								className="order-last col-span-2 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 sm:order-none sm:col-span-1 sm:flex sm:justify-center rail:grid rail:grid-cols-1 rail:touch:[&_button]:min-h-11"
								id="speech-controls"
								role="group"
								aria-label="發言方式"
							>
								<Button
									type="button"
									variant={micMode === "public" ? "destructive" : "outline"}
									className={cn(
										"h-9 gap-2 px-4 text-sm",
										isPublicSpeechLocked
											? "border-dashed text-muted-foreground disabled:opacity-70"
											: micMode !== "public" && (isCallDown ? "border-dashed text-muted-foreground" : "border-primary/60")
									)}
									aria-pressed={micMode === "public"}
									aria-label={micMode === "public" ? "結束公開發言，切回悄悄話" : isPublicSpeechLocked ? `公開發言，${publicSpeechLockReason}` : "公開發言"}
									title={isPublicSpeechLocked ? publicSpeechLockReason : publicMicToggleLabel}
									disabled={isPublicSpeechLocked}
									onClick={handlePublicMicActivation}
								>
									{isPublicSpeechLocked || isCallDown ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
									{micMode === "public" ? "結束公開發言" : "公開發言"}
									{!isPublicSpeechLocked && (
										<span className="touch:hidden">
											<ShortcutKey label="Space" />
										</span>
									)}
								</Button>
								<Button
									type="button"
									className={cn("h-9 gap-2 px-4 text-sm", !isWhisperRecording && micMode === "private" && "border-dashed text-muted-foreground disabled:opacity-70")}
									variant={isWhisperRecording ? "current" : "outline"}
									aria-pressed={micMode === "private" && !isMicBlocked}
									disabled={isMicBlocked || (micMode === "private" && participantTranscriptionEnabled !== true)}
									onClick={() => void handleMic("private")}
								>
									{micMode === "private" && !isWhisperRecording && micCapture !== "stalled" ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Radio className="h-4 w-4" aria-hidden="true" />}
									悄悄話
									{isWhisperRecording && (
										<span className="rounded bg-primary px-1.5 text-primary-foreground text-xs font-medium leading-4" aria-hidden="true">
											目前
										</span>
									)}
								</Button>
							</div>
						)}
						<div className="flex min-w-0 items-center justify-end gap-1">
							<div className="relative hidden xl:block" data-shortcut-help="true">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="gap-1.5 px-2 text-muted-foreground"
									aria-expanded={isShortcutHelpOpen}
									onClick={() => setIsShortcutHelpOpen(current => !current)}
								>
									<Keyboard className="h-4 w-4" aria-hidden="true" />
									快捷鍵
								</Button>
								{isShortcutHelpOpen && (
									<dl className="absolute bottom-full right-0 z-30 mb-1 grid w-72 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-md border bg-popover p-3 text-[13px] text-popover-foreground shadow-md">
										<dt>切換發言狀態</dt>
										<dd>
											<ShortcutKey label="Space" />
										</dd>
										<dt>逐字稿、Idea Blocks、聊天室</dt>
										<dd>
											<ShortcutKey label="1/2/3" />
										</dd>
										<dt>開始輸入</dt>
										<dd>
											<ShortcutKey label="Enter" />
										</dd>
									</dl>
								)}
							</div>
							{document.fullscreenEnabled && (
								<Button
									type="button"
									variant="ghost"
									size="icon"
									className="h-8 w-8 text-muted-foreground"
									aria-label={isFullscreen ? "退出全螢幕" : "全螢幕"}
									title={isFullscreen ? "退出全螢幕" : "全螢幕"}
									onClick={() => void toggleFullscreen()}
								>
									{isFullscreen ? <Minimize className="h-4 w-4" aria-hidden="true" /> : <Maximize className="h-4 w-4" aria-hidden="true" />}
								</Button>
							)}
						</div>
					</div>
					{isRailLayout && <div ref={setCaptionSlot} className={cn("min-w-0", (isConnectionLost || isConnectionStopped) && "hidden")} />}
				</div>
			</div>

			{previewItem && isPreviewOpen && (
				<div className="fixed inset-0 z-[60] grid place-items-center overflow-y-auto bg-foreground/40 p-4" onClick={closePreview}>
					<div
						ref={previewDialogRef}
						role="dialog"
						aria-modal="true"
						aria-labelledby="item-preview-title"
						tabIndex={-1}
						className="grid w-full max-w-md gap-3 rounded-lg border bg-card p-4 shadow-lg"
						onClick={event => event.stopPropagation()}
					>
						<TaskItemImage item={previewItem} className="max-h-[55dvh] min-h-20 w-full rounded-md border bg-white object-contain" />
						<div className="grid gap-1">
							<h2 id="item-preview-title" className="text-base font-semibold leading-6">
								{previewItem.label}
							</h2>
							{previewItem.imageTitle !== previewItem.label && <p className="text-xs text-muted-foreground">{previewItem.imageTitle}</p>}
							{previewItem.description && <p className="mt-1 text-sm leading-6 text-foreground/90">{previewItem.description}</p>}
						</div>
						<Button type="button" variant="outline" onClick={closePreview}>
							關閉
						</Button>
					</div>
				</div>
			)}

			<aside
				className={cn(
					"relative col-start-1 row-start-3 min-h-0 min-w-0 rail:col-start-2 rail:row-start-2 xl:col-start-2 xl:row-span-2 xl:row-start-3 xl:min-w-[var(--private-board-width)]",
					activeView !== "board" && "max-xl:hidden",
					isJitsiFocused && "hidden"
				)}
				aria-label="個人筆記與聊天"
			>
				{!isPrivateBoardCollapsed && (
					<button
						type="button"
						className="group absolute -left-4 top-1/2 hidden h-20 w-4 -translate-y-1/2 cursor-col-resize place-items-center rounded-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:grid"
						aria-label="調整右側欄寬度"
						aria-orientation="vertical"
						aria-valuemin={MIN_PRIVATE_BOARD_WIDTH}
						aria-valuenow={privateBoardWidth}
						role="separator"
						onPointerDown={handlePrivateBoardResizeStart}
						onKeyDown={handlePrivateBoardResizeKeyDown}
					>
						<span className="h-20 w-0.5 rounded-full bg-muted-foreground/40 transition-colors group-hover:bg-primary/60" aria-hidden="true" />
					</button>
				)}
				{isPrivateBoardCollapsed && !isCompactLayout && (
					<div className={cn("z-20 gap-2", isVideoCollapsed ? "absolute -right-2 top-3 grid justify-items-end" : "flex h-full items-end justify-end pb-1.5")}>
						<Button
							type="button"
							variant="outline"
							size={isVideoCollapsed ? "icon" : "sm"}
							className={cn("h-8 shadow-sm", isVideoCollapsed ? "w-8" : "order-last gap-1.5")}
							aria-label="展開筆記"
							title="展開筆記"
							aria-expanded="false"
							onClick={openPrivateBoard}
						>
							{!isVideoCollapsed && "筆記與聊天室"}
							<PanelRightOpen className="h-4 w-4" aria-hidden="true" />
						</Button>
						{privateBoardUnreadCount > 0 && (
							<Button
								type="button"
								size="sm"
								className="h-8 min-w-8 gap-1 rounded-full px-2 text-xs font-semibold shadow-sm"
								aria-label={`${privateBoardUnreadCount} 個新的 Idea Blocks，開啟最新項目`}
								title="開啟新的 Idea Blocks"
								onClick={openUnreadIdeaBlocks}
							>
								<Bell className="h-3.5 w-3.5" />
								{privateBoardUnreadCountLabel}
							</Button>
						)}
						{privateBoardPublicChatUnreadCount > 0 && (
							<Button
								type="button"
								size="sm"
								className="h-8 min-w-8 gap-1 rounded-full px-2 text-xs font-semibold shadow-sm"
								aria-label={`${privateBoardPublicChatUnreadCount} 則未讀聊天室訊息，開啟聊天室`}
								title="開啟聊天室"
								onClick={openUnreadPublicChat}
							>
								<MessageSquare className="h-3.5 w-3.5" />
								{privateBoardPublicChatUnreadCountLabel}
							</Button>
						)}
					</div>
				)}
				<div className={cn("h-full", isPrivateBoardCollapsed && !isCompactLayout && "hidden")}>
					<PrivateBoard
						ref={privateBoardRef}
						sessionId={sessionId}
						participantId={participantId}
						lastMessage={lastMessage}
						lastAudioMessage={lastAudioMessage}
						isConnected={isConnected}
						micMode={micMode}
						onMicModeChange={handleMic}
						onSendBoardMessage={sendMessage}
						displayName={displayName}
						currentPhase={currentPhase}
						onCollapse={isCompactLayout ? undefined : () => setIsPrivateBoardCollapsed(true)}
						isCollapsed={isBoardHidden}
						isCompactLayout={isCompactLayout}
						cueSlot={cueSlot}
						captionSlot={isJitsiFocused ? null : captionSlot}
						isCueSlotVisible={!isJitsiFocused}
						isVoiceAvailable={!isMicDisabledForRole && micCapture === "ok"}
						showCaptionStrip={isCompactLayout && activeView === "task"}
						onActiveTabChange={setBoardTab}
						onRequestOpen={openPrivateBoard}
						onIdeaBlockUnreadStateChange={setPrivateBoardIdeaBlockUnreadState}
						onPublicChatUnreadCountChange={setPrivateBoardPublicChatUnreadCount}
					/>
				</div>
			</aside>
		</main>
	);
}

import {
	AlertCircle,
	ArrowRight,
	Check,
	CircleHelp,
	ClipboardList,
	Clock,
	Copy,
	Crosshair,
	Download,
	FileText,
	Lightbulb,
	Link2,
	MessageSquare,
	Mic,
	MicOff,
	Milestone,
	RefreshCw,
	Search,
	SlidersHorizontal,
	Undo2,
	Users,
	X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import {
	getInitialLatestTranscriptIdeaBlockStatus,
	getLatestTranscriptIdeaBlockStatusAfterUpdate,
	latestTranscriptMatchesSegmentIds,
	type LatestTranscriptIdeaBlockStatus
} from "../lib/adminLatestTranscriptStatus";
import { PUBLIC_NOW_STALE_BUDGET_MS, buildPublicNowLabel, computePublicNowAgeMs, formatPublicNowLatency, isPublicNowStale } from "../lib/adminPublicNow";
import { getAdminRankingDisplayItemIds, getAdminRankingPrivateOnlyItemId, getAdminRankingRowCount } from "../lib/adminRankings";
import { announce } from "../lib/announce";
import { getDefaultRoomName } from "../lib/defaultRoomName";
import { getValidIdeaBlockJumpTargetIds, isValidIdeaBlockJumpTarget } from "../lib/ideaBlockJumpTargets";
import { formatParticipantDisplayName } from "../lib/participantDefaults";
import { isAdminParticipantId, isAdminRankingRole, isAudioTranscriptionRole, isParticipantAnalysisRole, normalizeParticipantRole, type ParticipantRole } from "../lib/participantRoles";
import {
	DEFAULT_SESSION_PHASE_OPTIONS,
	getSessionPhaseLabel,
	isGroupPhase,
	normalizeSessionPhase,
	normalizeSessionPhaseOptions,
	type SessionPhase,
	type SessionPhaseOption
} from "../lib/sessionPhase";
import { isSimilarityCueDisplayPhase } from "../lib/similarityCueLifecycle";
import { cn } from "../lib/utils";
import { apiUrl, fetchTaskConfig, type Phase1BuilderOption, type TaskConfigItem } from "../services/api";
import { normalizePresenceParticipantsPayload, type ParticipantPresence } from "../services/presence";
import type { PublicChatMessage } from "../types";
import { commandResult, countdownSeconds, type AdminCommand } from "./admin/commands";
import { rankingAbbreviation } from "./admin/rankingAbbreviation";
import { RankingViewport } from "./admin/RankingViewport";
import { splitRoomName } from "./admin/roomName";
import { PublicChatComposer, PublicChatMessages } from "./private-board/PublicChatPanel";
import { SectionsBelowHint } from "./SectionsBelowHint";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

interface RealtimeMessage {
	type?: string;
	[key: string]: unknown;
}

interface BoardStateMessage extends RealtimeMessage {
	type: "board_state";
	revision: number;
	ranking?: { items?: string[] };
	public_ranking?: RankingSnapshot;
	private_ranking?: RankingSnapshot;
	private_rankings?: Record<string, RankingSnapshot>;
	ranking_items?: TaskConfigItem[] | null;
}

interface RankingSnapshot {
	revision: number;
	items: string[];
	change_count?: number;
}

interface AdminRankingStateMessage extends RealtimeMessage {
	type: "admin_ranking_state";
	revision: number;
	public_ranking: RankingSnapshot;
	private_rankings: Record<string, RankingSnapshot>;
	ranking_items?: TaskConfigItem[] | null;
}

interface TranscriptRecord {
	id: number | string;
	user_id: number;
	session_name: string;
	time_stamp: string;
	transcript: string;
}

interface IdeaBlockRecord {
	id: number;
	user_id: number;
	session_name: string;
	title?: string;
	summary?: string;
	transcript?: string | null;
	similarity_id?: number | null;
	content?: string;
}

interface SimilarityIdeaSummary {
	id: number;
	summary: string;
}

interface SimilarityRecord {
	id: number;
	idea_block_id_1: number;
	idea_block_id_2: number;
	reason: string;
	is_same_reason: boolean;
	idea_block_1: SimilarityIdeaSummary;
	idea_block_2: SimilarityIdeaSummary;
}

interface ParticipantTranscriptMessage extends RealtimeMessage {
	type: "participant_transcript";
	participant_id: string;
	scope?: string;
	text?: string;
	is_final?: boolean;
	persisted?: boolean;
	transcript_segment_id?: string | number | null;
	timestamp_ms?: number;
}

interface PresenceStateMessage extends RealtimeMessage {
	type: "presence_state";
	participants?: unknown;
	participant_ids?: unknown;
}

interface IdeaBlocksUpdateMessage extends RealtimeMessage {
	type: "idea_blocks_update";
	participant_id?: unknown;
	idea_blocks?: unknown;
	duplicate_idea_blocks?: unknown;
	generation_complete?: unknown;
	transcript_segment_id?: unknown;
	transcript_segment_ids?: unknown;
}

interface AudioTerminalErrorMessage extends RealtimeMessage {
	type: "transcript_error" | "pipeline_error" | "asr_error";
	participant_id?: unknown;
	user_id?: unknown;
	userId?: unknown;
	transcript_segment_id?: unknown;
	transcript_segment_ids?: unknown;
}

interface PublicContextComponentStateMessage extends RealtimeMessage {
	type: "public_context_component_state";
	componentIds?: unknown;
	component_ids?: unknown;
	taskItemIds?: unknown;
	task_item_ids?: unknown;
	source?: unknown;
	matchCount?: unknown;
	match_count?: unknown;
	deliveredCount?: unknown;
	delivered_count?: unknown;
	timestamp_ms?: unknown;
	stateUpdatedAtMs?: unknown;
	state_updated_at_ms?: unknown;
	adminBroadcastAtMs?: unknown;
	admin_broadcast_at_ms?: unknown;
	eventTimestampMs?: unknown;
	event_timestamp_ms?: unknown;
	eventToAdminBroadcastMs?: unknown;
	event_to_admin_broadcast_ms?: unknown;
	eventToStateMs?: unknown;
	event_to_state_ms?: unknown;
	matchingDurationMs?: unknown;
	matching_duration_ms?: unknown;
	queueDelayMs?: unknown;
	queue_delay_ms?: unknown;
	debounceMs?: unknown;
	debounce_ms?: unknown;
	textChars?: unknown;
	text_chars?: unknown;
	contextChars?: unknown;
	context_chars?: unknown;
	targetParticipantCount?: unknown;
	target_participant_count?: unknown;
	boardConnectionCount?: unknown;
	board_connection_count?: unknown;
	adminConnectionCount?: unknown;
	admin_connection_count?: unknown;
	transcriptSegmentId?: unknown;
	transcript_segment_id?: unknown;
}

type PublicNowTarget =
	| {
			kind: "component";
			id: string;
			label: string;
			title: string;
	  }
	| {
			kind: "task_item";
			id: string;
			taskItemId: number;
			label: string;
			title: string;
	  };

interface LatestParticipantTranscript {
	scope: string;
	text: string;
	isFinal: boolean;
	persisted: boolean;
	receivedAt: string;
	transcriptSegmentId: string | null;
	ideaBlockStatus: LatestTranscriptIdeaBlockStatus;
}

interface PublicNowDiagnostics {
	stateUpdatedAtMs: number | null;
	adminBroadcastAtMs: number | null;
	receivedAtMs: number | null;
	eventTimestampMs: number | null;
	eventToAdminBroadcastMs: number | null;
	eventToStateMs: number | null;
	displayLatencyMs: number | null;
	matchingDurationMs: number | null;
	queueDelayMs: number | null;
	debounceMs: number | null;
	textChars: number | null;
	contextChars: number | null;
	targetParticipantCount: number | null;
	boardConnectionCount: number | null;
	adminConnectionCount: number | null;
	transcriptSegmentId: string | null;
}

interface ChatMessageResponse {
	id: number;
	session_name: string;
	user_id: number;
	display_name?: string | null;
	message: string;
	time_stamp: string;
	is_deleted?: boolean;
}

interface PublicChatMessagePayload {
	id: string;
	sessionName?: string;
	userId?: string;
	displayName?: string | null;
	message: string;
	timestampMs?: number;
	isDeleted?: boolean;
	clientMessageId?: string;
}

type CueCondition = "experimental" | "control";
type AdminTab = "ranking" | "transcript" | "chat";
type ManualCueReasonType = "same" | "different";
type SimilarityReasonKind = "same" | "different";
type PublicNowSource = "auto" | "manual" | "manual_clear" | string;

interface SimilarityLink {
	id: number;
	relatedBlockId: number;
	relatedSummary: string;
	isSameReason: boolean;
	reason: string;
}

const API_REFRESH_INTERVAL_MS = 5000;
const ADMIN_PARTICIPANT_ID = "admin";
const ADMIN_PARTICIPANT_ID_PREFIX = `${ADMIN_PARTICIPANT_ID}-`;
const PUBLIC_CHAT_SEND_ACK_TIMEOUT_MS = 5000;
const COLLAPSED_NOW_TARGET_COUNT = 3;
const DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH = 360;
const DEFAULT_ADMIN_RIGHT_SIDEBAR_WIDTH = 448;
const MIN_ADMIN_LEFT_SIDEBAR_WIDTH = 360;
const MIN_ADMIN_RIGHT_SIDEBAR_WIDTH = 320;
const MIN_ADMIN_CENTER_COLUMN_WIDTH = 380;
const ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY = "omni.admin.leftSidebarWidth";
const ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY = "omni.admin.rightSidebarWidth";
const PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD = 3;
const PHASE_NAMES: Record<SessionPhase, string> = {
	private: "個人",
	private_phase_1: "個人 1",
	private_phase_2: "個人 2",
	group: "公開",
	reflect: "反思"
};
const MANUAL_CUE_REASON_PREFIX = "Manual cue from admin:";
const MANUAL_CUE_REASON_LABELS: Record<ManualCueReasonType, string> = {
	same: "Same reason",
	different: "Different reason"
};
const SIMILARITY_REASON_LABELS: Record<SimilarityReasonKind, string> = {
	same: "same reason",
	different: "different reason"
};
const SIMILARITY_REASON_TAG_CLASSES: Record<SimilarityReasonKind, string> = {
	same: "border-green-700/30 bg-green-100 text-green-900",
	different: "border-yellow-700/30 bg-yellow-100 text-yellow-900"
};
const LATEST_TRANSCRIPT_STATUS_LABELS: Record<LatestParticipantTranscript["ideaBlockStatus"], string> = {
	captured: "已收到語音",
	pending: "正在整理想法",
	generated: "已產生想法",
	no_idea: "沒有新想法",
	failed: "整理想法失敗"
};
const LATEST_TRANSCRIPT_STATUS_CLASSES: Record<LatestParticipantTranscript["ideaBlockStatus"], string> = {
	captured: "border-sky-200 bg-sky-50 text-sky-900",
	pending: "border-slate-200 bg-slate-50 text-slate-800",
	generated: "border-emerald-200 bg-emerald-50 text-emerald-900",
	no_idea: "border-amber-200 bg-amber-50 text-amber-900",
	failed: "border-destructive/30 bg-destructive/10 text-destructive"
};
const PARTICIPANT_ROLE_LABELS: Record<ParticipantRole, string> = {
	participant: "Participant",
	confederate: "Confederate",
	observer: "Observer",
	facilitator: "Facilitator",
	test: "Test"
};
const PARTICIPANT_ROLE_SEGMENT_CLASSES: Record<ParticipantRole, string> = {
	// The usual role stays plain, so that the other roles stand out.
	participant: "bg-background text-foreground",
	confederate: "bg-sky-50 text-sky-900 shadow-sm ring-1 ring-sky-700/25",
	observer: "bg-amber-50 text-amber-900 shadow-sm ring-1 ring-amber-700/25",
	facilitator: "bg-violet-50 text-violet-900 shadow-sm ring-1 ring-violet-700/25",
	test: "bg-neutral-100 text-neutral-900 shadow-sm ring-1 ring-neutral-700/20"
};
/** Phones held sideways: two columns of cards. A card never starts above one that comes before it in the page, so a short column can leave a gap. */
const RAIL_LEFT = "rail:float-left rail:clear-left rail:w-[calc(50%-4px)]";
const RAIL_RIGHT = "rail:float-right rail:clear-right rail:w-[calc(50%-4px)]";
const PARTICIPANT_ROLE_OPTIONS: ParticipantRole[] = ["participant", "confederate", "observer", "facilitator", "test"];
const EMPTY_PUBLIC_NOW_DIAGNOSTICS: PublicNowDiagnostics = {
	stateUpdatedAtMs: null,
	adminBroadcastAtMs: null,
	receivedAtMs: null,
	eventTimestampMs: null,
	eventToAdminBroadcastMs: null,
	eventToStateMs: null,
	displayLatencyMs: null,
	matchingDurationMs: null,
	queueDelayMs: null,
	debounceMs: null,
	textChars: null,
	contextChars: null,
	targetParticipantCount: null,
	boardConnectionCount: null,
	adminConnectionCount: null,
	transcriptSegmentId: null
};

function getAdminAvailableLayoutWidth(viewportWidth = window.innerWidth) {
	return viewportWidth - 32 - 48;
}

function clampAdminLeftSidebarWidth(width: number, rightSidebarWidth: number) {
	const maxWidth = Math.max(MIN_ADMIN_LEFT_SIDEBAR_WIDTH, getAdminAvailableLayoutWidth() - rightSidebarWidth - MIN_ADMIN_CENTER_COLUMN_WIDTH);
	return Math.min(Math.max(width, MIN_ADMIN_LEFT_SIDEBAR_WIDTH), maxWidth);
}

function clampAdminRightSidebarWidth(width: number, leftSidebarWidth: number, viewportWidth = window.innerWidth) {
	const maxWidth = Math.max(MIN_ADMIN_RIGHT_SIDEBAR_WIDTH, getAdminAvailableLayoutWidth(viewportWidth) - leftSidebarWidth - MIN_ADMIN_CENTER_COLUMN_WIDTH);
	return Math.min(Math.max(width, MIN_ADMIN_RIGHT_SIDEBAR_WIDTH), maxWidth);
}

function normalizeCueCondition(value: unknown): CueCondition | null {
	return value === "experimental" || value === "control" ? value : null;
}

function durationSecondsFromMinutes(value: string) {
	const minutes = Number.parseFloat(value);
	if (!Number.isFinite(minutes) || minutes <= 0) {
		return 0;
	}
	return Math.round(minutes * 60);
}

function formatDurationLabel(value: string) {
	const seconds = durationSecondsFromMinutes(value);
	if (seconds <= 0) {
		return "（不計時）";
	}
	const minutes = Math.floor(seconds / 60);
	const remainder = seconds % 60;
	return remainder === 0 ? `${minutes} 分` : `${minutes}:${remainder.toString().padStart(2, "0")}`;
}

function getRoomName() {
	const params = new URLSearchParams(window.location.search);
	const fallbackRoomName = getDefaultRoomName();
	return (
		params
			.get("room_name")
			?.trim()
			.replace(/^["']|["']$/g, "") || fallbackRoomName
	);
}

function getWsBaseUrl() {
	const protocol = window.location.protocol === "https:" ? "wss" : "ws";
	return (import.meta.env.VITE_WS_BASE_URL as string | undefined) || `${protocol}://${window.location.host}`;
}

function createAdminClientId() {
	const randomId = typeof window.crypto?.randomUUID === "function" ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
	return `${ADMIN_PARTICIPANT_ID_PREFIX}${randomId}`;
}

function createClientMessageId(prefix: string) {
	const randomId = typeof window.crypto?.randomUUID === "function" ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
	return `${prefix}-${randomId}`;
}

function buildSessionApiUrl(roomName: string, path: string) {
	return apiUrl(`/api/sessions/${encodeURIComponent(roomName)}${path}`);
}

async function readFailureDetail(response: Response) {
	const text = await response.text();
	try {
		const payload = JSON.parse(text);
		return typeof payload?.detail === "string" ? payload.detail : `HTTP ${response.status}`;
	} catch {
		return text;
	}
}

function getDownloadFilename(response: Response, fallback: string) {
	const contentDisposition = response.headers.get("content-disposition") || "";
	const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
	if (utf8Match?.[1]) {
		return decodeURIComponent(utf8Match[1].replace(/^"|"$/g, ""));
	}
	const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
	return filenameMatch?.[1] || fallback;
}

function formatApiTime(value: string | number | null | undefined) {
	if (!value) {
		return "-";
	}

	const date = new Date(typeof value === "number" ? value : value);
	if (Number.isNaN(date.getTime())) {
		return String(value);
	}

	return new Intl.DateTimeFormat("zh-TW", {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false
	}).format(date);
}

function matchesQuery(value: string | null | undefined, query: string) {
	return !query || (value || "").toLowerCase().includes(query);
}

function getSimilarityPeerSummary(similarity: SimilarityRecord, currentBlockId: number) {
	if (similarity.idea_block_id_1 === currentBlockId) {
		return similarity.idea_block_2.summary || "Idea block";
	}
	return similarity.idea_block_1.summary || "Idea block";
}

function getManualCuePairCount(selectedBlockCount: number) {
	return Math.max(0, selectedBlockCount - 1);
}

function isBoardStateMessage(message: RealtimeMessage | null): message is BoardStateMessage {
	return message?.type === "board_state";
}

function isJoinRejectedMessage(message: RealtimeMessage | null): message is RealtimeMessage & { type: "join_rejected"; message?: string } {
	return message?.type === "join_rejected";
}

function isRankingSnapshot(value: unknown): value is RankingSnapshot {
	return (
		typeof value === "object" &&
		value !== null &&
		"revision" in value &&
		typeof value.revision === "number" &&
		"items" in value &&
		Array.isArray(value.items) &&
		value.items.every(item => typeof item === "string") &&
		(!("change_count" in value) || typeof value.change_count === "number")
	);
}

function isTaskConfigItemList(value: unknown): value is TaskConfigItem[] {
	return Array.isArray(value) && value.every(item => typeof item === "object" && item !== null && "id" in item && typeof item.id === "string" && "label" in item && typeof item.label === "string");
}

function normalizeStringList(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const seen = new Set<string>();
	const normalized: string[] = [];
	value.forEach(item => {
		const id = String(item ?? "").trim();
		if (!id || seen.has(id)) {
			return;
		}
		seen.add(id);
		normalized.push(id);
	});
	return normalized;
}

function normalizeNumberList(value: unknown): number[] {
	if (!Array.isArray(value)) {
		return [];
	}
	const seen = new Set<number>();
	const normalized: number[] = [];
	value.forEach(item => {
		const id = Number(item);
		if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
			return;
		}
		seen.add(id);
		normalized.push(id);
	});
	return normalized;
}

function normalizeNumberValue(value: unknown, fallback: number) {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeOptionalNumberValue(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeOptionalStringValue(value: unknown): string | null {
	const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
	return text || null;
}

function normalizeOptionalStringValues(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}

	const seen = new Set<string>();
	const normalized: string[] = [];
	value.forEach(item => {
		const text = normalizeOptionalStringValue(item);
		if (!text || seen.has(text)) {
			return;
		}
		seen.add(text);
		normalized.push(text);
	});
	return normalized;
}

function isAdminRankingStateMessage(message: RealtimeMessage | null): message is AdminRankingStateMessage {
	if (message?.type !== "admin_ranking_state" || !isRankingSnapshot(message.public_ranking)) {
		return false;
	}
	const privateRankings = message.private_rankings;
	return typeof privateRankings === "object" && privateRankings !== null && Object.values(privateRankings).every(isRankingSnapshot);
}

function readNestedAdminRankingState(message: RealtimeMessage): AdminRankingStateMessage | null {
	const rankingState = message.ranking_state;
	return isAdminRankingStateMessage(rankingState as RealtimeMessage | null) ? (rankingState as AdminRankingStateMessage) : null;
}

function isParticipantTranscriptMessage(message: RealtimeMessage | null): message is ParticipantTranscriptMessage {
	return message?.type === "participant_transcript" && typeof message.participant_id === "string" && typeof message.text === "string";
}

function isPresenceStateMessage(message: RealtimeMessage | null): message is PresenceStateMessage {
	return message?.type === "presence_state";
}

function isIdeaBlocksUpdateMessage(message: RealtimeMessage | null): message is IdeaBlocksUpdateMessage {
	return message?.type === "idea_blocks_update";
}

function isAudioTerminalErrorMessage(message: RealtimeMessage | null): message is AudioTerminalErrorMessage {
	return message?.type === "transcript_error" || message?.type === "pipeline_error" || message?.type === "asr_error";
}

function isPublicContextComponentStateMessage(message: RealtimeMessage | null): message is PublicContextComponentStateMessage {
	return message?.type === "public_context_component_state";
}

function normalizePresenceParticipants(message: PresenceStateMessage) {
	return normalizePresenceParticipantsPayload(message, { includeAdmin: false });
}

function participantIdToNumber(value: string | number | null | undefined) {
	const numericId = Number(value);
	return Number.isInteger(numericId) ? numericId : 0;
}

function normalizeWsIdeaBlock(item: unknown, fallbackParticipantId: string | number | undefined): IdeaBlockRecord | null {
	if (!item || typeof item !== "object" || !("id" in item)) {
		return null;
	}

	const block = item as Record<string, unknown>;
	const id = Number(block.id);
	if (!Number.isInteger(id)) {
		return null;
	}

	return {
		id,
		user_id: participantIdToNumber(block.user_id as string | number | null | undefined) || participantIdToNumber(fallbackParticipantId),
		session_name: typeof block.session_name === "string" ? block.session_name : "",
		title: typeof block.title === "string" ? block.title : undefined,
		summary: typeof block.summary === "string" ? block.summary : undefined,
		transcript: typeof block.transcript === "string" ? block.transcript : null,
		similarity_id: typeof block.similarity_id === "number" ? block.similarity_id : null,
		content: typeof block.content === "string" ? block.content : undefined
	};
}

function upsertById<T extends { id: string | number }>(current: T[], nextItems: T[]) {
	const byId = new Map(current.map(item => [item.id, item]));
	nextItems.forEach(item => {
		byId.set(item.id, { ...byId.get(item.id), ...item });
	});
	return Array.from(byId.values());
}

function isOwnTranscriptUser(userId: string | number | null | undefined, participantId: string): boolean {
	if (userId == null) {
		return false;
	}

	const userIdText = String(userId);
	return userIdText === participantId || Number(userIdText) === participantIdToNumber(participantId);
}

function chatMessageResponseToMessage(item: ChatMessageResponse, participantId: string): PublicChatMessage {
	const timestampMs = Date.parse(item.time_stamp);
	return {
		id: String(item.id),
		sessionName: item.session_name,
		userId: String(item.user_id),
		displayName: item.display_name ?? undefined,
		message: item.message,
		time: formatApiTime(timestampMs),
		timestampMs: Number.isNaN(timestampMs) ? undefined : timestampMs,
		isOwn: isOwnTranscriptUser(item.user_id, participantId),
		isDeleted: item.is_deleted ?? false
	};
}

function publicChatPayloadToMessage(payload: PublicChatMessagePayload, participantId: string): PublicChatMessage {
	const timestampMs = payload.timestampMs ?? Date.now();
	return {
		id: payload.id,
		sessionName: payload.sessionName,
		userId: payload.userId,
		displayName: payload.displayName ?? undefined,
		message: payload.message,
		time: formatApiTime(timestampMs),
		timestampMs,
		isOwn: isOwnTranscriptUser(payload.userId, participantId),
		isDeleted: payload.isDeleted ?? false,
		clientMessageId: payload.clientMessageId
	};
}

function sortPublicChatMessages(messages: PublicChatMessage[]) {
	return [...messages].sort((left, right) => {
		const leftTime = left.timestampMs ?? Number(left.id);
		const rightTime = right.timestampMs ?? Number(right.id);

		if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
			return leftTime - rightTime;
		}

		return left.id.localeCompare(right.id, undefined, { numeric: true });
	});
}

function isMatchingPendingPublicChatMessage(pendingMessage: PublicChatMessage, confirmedMessage: PublicChatMessage): boolean {
	if (!pendingMessage.isPending || confirmedMessage.isPending) {
		return false;
	}

	if (pendingMessage.clientMessageId && confirmedMessage.clientMessageId) {
		return pendingMessage.clientMessageId === confirmedMessage.clientMessageId;
	}

	if (!pendingMessage.isOwn || !confirmedMessage.isOwn || pendingMessage.message.trim() !== confirmedMessage.message.trim()) {
		return false;
	}

	if (pendingMessage.userId && confirmedMessage.userId && pendingMessage.userId !== confirmedMessage.userId) {
		return false;
	}

	if (pendingMessage.timestampMs && confirmedMessage.timestampMs) {
		return Math.abs(confirmedMessage.timestampMs - pendingMessage.timestampMs) <= PUBLIC_CHAT_SEND_ACK_TIMEOUT_MS * 3;
	}

	return true;
}

function removePendingPublicChatMessage(messages: PublicChatMessage[], clientMessageId: string): PublicChatMessage[] {
	return messages.filter(message => message.clientMessageId !== clientMessageId || !message.isPending);
}

function mergePublicChatMessages(baseMessages: PublicChatMessage[], nextMessages: PublicChatMessage[]) {
	const byId = new Map(baseMessages.map(message => [message.id, message]));
	nextMessages.forEach(message => {
		const normalizedMessage = message.message.trim();
		if (!normalizedMessage) {
			return;
		}
		const pendingMessage = !byId.has(message.id) ? baseMessages.find(item => isMatchingPendingPublicChatMessage(item, { ...message, message: normalizedMessage })) : undefined;
		if (pendingMessage) {
			byId.delete(pendingMessage.id);
		}
		byId.set(message.id, {
			...pendingMessage,
			...byId.get(message.id),
			...message,
			clientMessageId: message.clientMessageId ?? pendingMessage?.clientMessageId,
			isPending: message.isPending ?? false,
			message: normalizedMessage,
			timestampMs: message.timestampMs ?? byId.get(message.id)?.timestampMs ?? pendingMessage?.timestampMs
		});
	});
	return sortPublicChatMessages([...byId.values()]);
}

function getRankConflict(itemId: string | undefined, publicRank: number, privateRankIndexById: Map<string, number>) {
	if (!itemId) {
		return null;
	}
	const privateRank = privateRankIndexById.get(itemId);
	if (privateRank == null) {
		return null;
	}
	const delta = privateRank - publicRank;
	return {
		amount: Math.abs(delta),
		direction: delta < 0 ? "up" : "down",
		isConflict: Math.abs(delta) > PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD
	} as const;
}

type SocketSource = "admin" | "board" | "presence";
type SocketStatus = "connecting" | "live" | "retrying" | "stopped";

function useAdminRealtimeSocket(source: SocketSource, sessionId: string, adminClientId: string, onEvent: (source: SocketSource, message: RealtimeMessage) => void) {
	const [status, setStatus] = useState<SocketStatus>("connecting");
	const [rejected, setRejected] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [connectedAt, setConnectedAt] = useState(0);
	const [disconnectedAt, setDisconnectedAt] = useState(0);
	const onEventRef = useRef(onEvent);
	const socketRef = useRef<WebSocket | null>(null);
	useEffect(() => {
		onEventRef.current = onEvent;
	}, [onEvent]);

	useEffect(() => {
		let disposed = false;
		let retries = 0;
		let retryTimer: number | undefined;
		const connect = () => {
			const key = source === "admin" ? "admin_id" : "participant_id";
			const socket = new WebSocket(`${getWsBaseUrl()}/ws/sessions/${encodeURIComponent(sessionId)}/${source}?${key}=${encodeURIComponent(adminClientId)}`);
			socketRef.current = socket;
			socket.onopen = () => {
				if (disposed) return;
				setConnectedAt(Date.now());
				socket.send(JSON.stringify({ type: "join", participant_id: adminClientId }));
			};
			socket.onmessage = event => {
				if (disposed) return;
				let message: RealtimeMessage;
				try {
					message = JSON.parse(event.data);
				} catch {
					return;
				}
				if (isJoinRejectedMessage(message)) {
					setRejected(true);
					return;
				}
				// An open socket alone says nothing about the contents of this session.
				const synced =
					source === "admin" ? message.type === "joined" && !!normalizeSessionPhase(message.current_phase) : source === "board" ? isBoardStateMessage(message) : isPresenceStateMessage(message);
				if (synced) {
					retries = 0;
					setDisconnectedAt(0);
					setStatus("live");
				}
				onEventRef.current(source, message);
			};
			socket.onclose = event => {
				if (disposed) return;
				const closedAt = Date.now();
				setDisconnectedAt(previous => previous || closedAt);
				if (event.code === 1008 || retries >= 5) {
					setStatus("stopped");
					return;
				}
				retries++;
				setStatus("retrying");
				retryTimer = window.setTimeout(connect, 3000);
			};
			socket.onerror = () => socket.close();
		};
		connect();
		return () => {
			disposed = true;
			window.clearTimeout(retryTimer);
			socketRef.current?.close();
		};
	}, [adminClientId, sessionId, source, attempt]);
	const sendMessage = useCallback((msg: object) => {
		if (socketRef.current?.readyState !== WebSocket.OPEN) return false;
		socketRef.current.send(JSON.stringify(msg));
		return true;
	}, []);
	const retry = () => {
		if (status !== "live") {
			setStatus("connecting");
			setAttempt(n => n + 1);
		}
	};
	return { status, connectedAt, disconnectedAt, rejected, sendMessage, retry };
}

// The deployed speech gateway does not report microphone state to the backend, so "not connected" may only mean
// "not reported", and a connected socket has not necessarily carried sound yet. Say what is known and never present a missing report as a missing recording.
const UNREPORTED_MIC_LABEL = "麥克風狀態未回報";
function isMicrophoneUnreported(person: ParticipantPresence) {
	return person.transcription_enabled && (!person.audio_connected || person.mic_mode === "off");
}

function describeMicrophone(participant: ParticipantPresence) {
	if (!participant.transcription_enabled) return { Icon: MicOff, text: "此角色不收音", className: "text-slate-600" };
	if (isMicrophoneUnreported(participant)) return { Icon: CircleHelp, text: UNREPORTED_MIC_LABEL, className: "text-amber-800" };
	return { Icon: Mic, text: participant.mic_mode === "public" ? "已連線：公開發言" : participant.mic_mode === "private" ? "已連線：悄悄話" : "音訊已連線", className: "text-emerald-800" };
}

function SyncNote({ updatedAt, live }: { updatedAt: number | null; live: boolean }) {
	if (live || updatedAt === null) return null;
	return <span className="text-sm font-medium text-amber-900">{`最後更新 ${new Date(updatedAt).toLocaleTimeString("zh-TW", { hour12: false })}`}</span>;
}

function ConnectionBadge({ connected }: { connected: boolean }) {
	return (
		<Badge variant={connected ? "secondary" : "outline"} className={cn("gap-2", connected ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "text-muted-foreground")}>
			<span className={cn("h-2 w-2 rounded-full", connected ? "bg-emerald-500" : "bg-muted-foreground")} />
			{connected ? "已連線" : "未連線"}
		</Badge>
	);
}

function ErrorNotice({ children, detail }: { children: React.ReactNode; detail?: string | null }) {
	return (
		<div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm leading-5 text-red-900">
			{children}
			{detail && (
				<details className="mt-1 text-sm text-red-800">
					<summary className="cursor-pointer py-1 font-medium">技術資訊</summary>
					<p className="whitespace-pre-wrap break-all">{detail}</p>
				</details>
			)}
		</div>
	);
}
function EmptyState({ title, detail }: { title: string; detail: string }) {
	return (
		<div className="grid min-h-32 place-items-center rounded-lg border border-dashed bg-background p-4 text-center">
			<div>
				<p className="text-sm font-medium text-slate-600">{title}</p>
				<p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">{detail}</p>
			</div>
		</div>
	);
}

/** `null` seconds: no countdown is running, or its state has not arrived yet. Every state has the same height, so starting one moves nothing. */
function Countdown({ seconds, isKnown }: { seconds: number | null; isKnown: boolean }) {
	if (seconds === null) return <span className="h-6 text-sm font-normal leading-6 text-slate-600 xl:h-8 xl:leading-8">{isKnown ? "未計時" : "—"}</span>;
	return (
		<span className="h-6 font-mono text-base font-semibold tabular-nums xl:h-8 xl:text-2xl xl:leading-8 short:!text-base">
			<span role="status" className="font-sans text-amber-900">
				{seconds === 0 ? "時間到" : ""}
			</span>
			{seconds === 0 ? null : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
		</span>
	);
}

type HistorySource = "transcripts" | "idea-blocks" | "similarities" | "chat-messages";
type HistoryStatus = { updatedAt: number | null; failed: boolean };

export function AdminPage() {
	const roomName = useMemo(() => getRoomName(), []);
	const [roomNameStart, roomNameEnd] = splitRoomName(roomName);
	const adminClientId = useMemo(() => createAdminClientId(), []);
	const [view, setView] = useState<"controls" | "ideas" | "records">("controls");
	// Same condition as the `split:` variant in tailwind.config.js.
	const isSplit = useMediaQuery("(min-width: 1000px) and (max-width: 1279px) and (min-height: 501px)");
	const isPhone = useMediaQuery("(max-width: 639px), (max-width: 767px) and (min-height: 501px)");
	const shownView = isSplit && view === "controls" ? "ideas" : view;
	const [commandStatus, setCommandStatus] = useState("");
	const [commandError, setCommandError] = useState("");
	const pendingCommand = useRef<{ command: AdminCommand; success: string } | null>(null);
	const statusTimer = useRef<number | undefined>(undefined);
	const nowTimer = useRef<number | undefined>(undefined);
	const [rankingsCopyFailed, setRankingsCopyFailed] = useState(false);
	const [historyStatus, setHistoryStatus] = useState<Partial<Record<HistorySource, HistoryStatus>>>({});
	// Kept here, because the card with this list is built anew when it changes places on phones.
	const [isLatestOpen, setIsLatestOpen] = useState(false);
	const controlsScrollRef = useRef<HTMLDivElement | null>(null);
	const [phaseUpdatedAt, setPhaseUpdatedAt] = useState<number | null>(null);
	const [presenceUpdatedAt, setPresenceUpdatedAt] = useState<number | null>(null);
	const [boardRankingAt, setBoardRankingAt] = useState<number | null>(null);
	const [rankingUpdatedAt, setRankingUpdatedAt] = useState<number | null>(null);
	const [showAllNow, setShowAllNow] = useState(false);
	const nowPanel = useRef<HTMLElement>(null);
	const [configRetry, setConfigRetry] = useState(0);

	const [taskConfigStatus, setTaskConfigStatus] = useState<"loading" | "failed" | "ready">("loading");
	const taskConfigFailed = taskConfigStatus === "failed";
	useEffect(
		() => () => {
			window.clearTimeout(statusTimer.current);
			window.clearTimeout(nowTimer.current);
		},
		[]
	);
	const chatPanel = useRef<HTMLDivElement>(null);
	const [unreadChat, setUnreadChat] = useState(false);
	const [activeTab, setActiveTab] = useState<AdminTab>("ranking");
	const [boardState, setBoardState] = useState<BoardStateMessage | null>(null);
	const [adminRankingState, setAdminRankingState] = useState<AdminRankingStateMessage | null>(null);
	const [participants, setParticipants] = useState<ParticipantPresence[]>([]);
	const [transcripts, setTranscripts] = useState<TranscriptRecord[]>([]);
	const [ideaBlocks, setIdeaBlocks] = useState<IdeaBlockRecord[]>([]);
	const [similarities, setSimilarities] = useState<SimilarityRecord[]>([]);
	const [publicChatMessages, setPublicChatMessages] = useState<PublicChatMessage[]>([]);
	const [publicChatText, setPublicChatText] = useState("");
	const [publicChatError, setPublicChatError] = useState<string | null>(null);
	const [isSendingPublicChat, setIsSendingPublicChat] = useState(false);
	const [isApiLoading, setIsApiLoading] = useState(false);
	const [isExportingTaskPackage, setIsExportingTaskPackage] = useState(false);
	const [taskPackageError, setTaskPackageError] = useState<string | null>(null);
	const [lastTaskPackageDownloadedAt, setLastTaskPackageDownloadedAt] = useState<string | null>(null);
	const [roleUpdatingParticipantId, setRoleUpdatingParticipantId] = useState<string | null>(null);
	const [participantRoleError, setParticipantRoleError] = useState<string | null>(null);
	const [latestTranscripts, setLatestTranscripts] = useState<Record<string, LatestParticipantTranscript>>({});
	const [taskItems, setTaskItems] = useState<TaskConfigItem[]>([]);
	const [phase1Components, setPhase1Components] = useState<Phase1BuilderOption[]>([]);
	const [query, setQuery] = useState("");
	const [selectedUserId, setSelectedUserId] = useState<number | "all">("all");
	const [selectedCueBlockIds, setSelectedCueBlockIds] = useState<number[]>([]);
	const [manualCueReasonType, setManualCueReasonType] = useState<ManualCueReasonType>("same");
	const [isCreatingManualCue, setIsCreatingManualCue] = useState(false);
	const [undoingManualCueId, setUndoingManualCueId] = useState<number | null>(null);
	const [manualCueError, setManualCueError] = useState<string | null>(null);
	const [publicNowComponentIds, setPublicNowComponentIds] = useState<string[]>([]);
	const [publicNowTaskItemIds, setPublicNowTaskItemIds] = useState<number[]>([]);
	const [publicNowSource, setPublicNowSource] = useState<PublicNowSource | null>(null);
	const [publicNowMatchCount, setPublicNowMatchCount] = useState(0);
	const [publicNowDeliveredCount, setPublicNowDeliveredCount] = useState(0);
	const [publicNowDiagnostics, setPublicNowDiagnostics] = useState<PublicNowDiagnostics>(EMPTY_PUBLIC_NOW_DIAGNOSTICS);
	const [isSettingPublicNow, setIsSettingPublicNow] = useState(false);
	const [publicNowError, setPublicNowError] = useState<string | null>(null);
	const [clockNowMs, setClockNowMs] = useState(() => Date.now());
	const confirmation = useRef<HTMLDialogElement>(null);
	const [pendingSwitch, setPendingSwitch] = useState<
		{ participant: ParticipantPresence; role: ParticipantRole } | { phase: SessionPhase } | { condition: CueCondition } | { countdown: string } | null
	>(null);
	const [currentPhase, setCurrentPhase] = useState<SessionPhase | null>(null);
	const [taskPhases, setTaskPhases] = useState<SessionPhaseOption[]>(DEFAULT_SESSION_PHASE_OPTIONS);
	const [cueCondition, setCueCondition] = useState<CueCondition | null>(null);
	const [timerEndTime, setTimerEndTime] = useState(0);
	const [countdownDurationMinutes, setCountdownDurationMinutes] = useState("15");
	const [leftSidebarWidth, setLeftSidebarWidth] = useState(() => {
		const storedWidth = Number(window.localStorage.getItem(ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY) ?? DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH);
		return clampAdminLeftSidebarWidth(Number.isFinite(storedWidth) ? storedWidth : DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH, MIN_ADMIN_RIGHT_SIDEBAR_WIDTH);
	});
	// A task with a phase-one builder has longer, composite ranking labels.
	const compositeRanking = phase1Components.length > 0;
	const [preferredRightWidth, setRightSidebarWidth] = useState(() => {
		const stored = Number(window.localStorage.getItem(ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY));
		return Number.isFinite(stored) && stored >= MIN_ADMIN_RIGHT_SIDEBAR_WIDTH ? stored : null;
	});
	const [layoutWidth, setLayoutWidth] = useState(() => window.innerWidth);
	const rightSidebarWidth = clampAdminRightSidebarWidth(preferredRightWidth ?? (compositeRanking ? 548 : DEFAULT_ADMIN_RIGHT_SIDEBAR_WIDTH), leftSidebarWidth, layoutWidth);
	const [resizeCursor, setResizeCursor] = useState<"col-resize" | null>(null);
	const [rankingsCopied, setRankingsCopied] = useState(false);
	const [highlightedIdeaBlockIds, setHighlightedIdeaBlockIds] = useState<number[]>([]);
	const [pendingJumpBlockIds, setPendingJumpBlockIds] = useState<number[]>([]);
	const publicChatMessagesRef = useRef<PublicChatMessage[]>([]);
	const ideaBlockRefs = useRef(new Map<number, HTMLElement>());
	const jumpHighlightTimerRef = useRef<number | null>(null);
	const rankingLabels = useMemo(() => Object.fromEntries(taskItems.map(item => [item.id, item.label])), [taskItems]);
	const defaultRankingItemIds = useMemo(() => taskItems.map(item => item.id), [taskItems]);
	const phase1ComponentById = useMemo(() => new Map(phase1Components.map(component => [component.id, component])), [phase1Components]);
	const publicNowTaskItemTargets = useMemo<PublicNowTarget[]>(
		() =>
			taskItems.map((item, index) => {
				const label = item.label_zh || item.label || item.label_en || item.id;
				return {
					kind: "task_item",
					id: item.id,
					taskItemId: index + 1,
					label,
					title: item.label_en ? `${label} / ${item.label_en}` : label
				};
			}),
		[taskItems]
	);
	const publicNowTaskItemTargetById = useMemo(
		() => new Map(publicNowTaskItemTargets.filter((target): target is Extract<PublicNowTarget, { kind: "task_item" }> => target.kind === "task_item").map(target => [target.taskItemId, target])),
		[publicNowTaskItemTargets]
	);
	const publicNowTargets = useMemo<PublicNowTarget[]>(
		() =>
			phase1Components.length > 0
				? phase1Components.map(component => {
						const label = component.label_zh || component.label_en || component.id;
						return {
							kind: "component",
							id: component.id,
							label,
							title: component.label_en ? `${label} / ${component.label_en}` : label
						};
					})
				: publicNowTaskItemTargets,
		[phase1Components, publicNowTaskItemTargets]
	);
	const participantNameById = useMemo(() => {
		const nextParticipantNameById = new Map<string, string>();
		participants.forEach(participant => {
			nextParticipantNameById.set(participant.id, formatParticipantDisplayName(participant.id, participant.display_name) ?? participant.id);
		});
		return nextParticipantNameById;
	}, [participants]);
	const participantRoleById = useMemo(() => {
		const nextParticipantRoleById = new Map<string, ParticipantRole>();
		participants.forEach(participant => {
			nextParticipantRoleById.set(participant.id, normalizeParticipantRole(participant.participant_role));
		});
		return nextParticipantRoleById;
	}, [participants]);
	const analysisParticipantCount = useMemo(() => participants.filter(participant => isParticipantAnalysisRole(participant.participant_role)).length, [participants]);
	const adminRankingParticipantCount = useMemo(() => participants.filter(participant => isAdminRankingRole(participant.participant_role)).length, [participants]);
	const [conditionChoice, setConditionChoice] = useState<boolean | null>(null);
	const allMicsUnreported = participants.length > 0 && participants.every(isMicrophoneUnreported);
	const transcriptionEnabledCount = useMemo(() => participants.filter(participant => participant.transcription_enabled).length, [participants]);
	const nonRankingParticipantCount = participants.length - adminRankingParticipantCount;
	const isAdminRankingParticipantId = useCallback(
		(participantId: string | number | null | undefined) => isAdminRankingRole(participantRoleById.get(String(participantId ?? ""))),
		[participantRoleById]
	);
	const getParticipantLabel = useCallback(
		(participantId: string | number | null | undefined) => {
			const normalizedParticipantId = participantId == null ? "" : String(participantId);
			return participantNameById.get(normalizedParticipantId) ?? formatParticipantDisplayName(normalizedParticipantId) ?? normalizedParticipantId;
		},
		[participantNameById]
	);
	const adminLayoutStyle = {
		"--admin-left-sidebar-width": `${leftSidebarWidth}px`,
		"--admin-right-sidebar-width": `${rightSidebarWidth}px`
	} as CSSProperties;

	const requests = useRef(new Map<HistorySource, AbortController>());
	const loadHistory = useCallback(
		async (source: HistorySource) => {
			const controller = new AbortController();
			requests.current.get(source)?.abort();
			requests.current.set(source, controller);
			try {
				const response = await fetch(buildSessionApiUrl(roomName, "/" + source), { signal: controller.signal });
				if (!response.ok) throw new Error(String(response.status));
				const data = await response.json();
				if (controller.signal.aborted) return;
				switch (source) {
					case "transcripts":
						setTranscripts(current => upsertById(current, data));
						break;
					case "idea-blocks":
						setIdeaBlocks(current => upsertById(current, data));
						break;
					case "similarities":
						setSimilarities(data);
						break;
					case "chat-messages": {
						const messages = (data as ChatMessageResponse[]).map(item => chatMessageResponseToMessage(item, adminClientId));
						setPublicChatMessages(prev => mergePublicChatMessages(messages, prev));
						break;
					}
				}
				const updatedAt = Date.now();
				setHistoryStatus(prev => ({ ...prev, [source]: { updatedAt, failed: false } }));
			} catch (error) {
				if (controller.signal.aborted) return;
				console.warn("[admin] unable to load", source, error);
				setHistoryStatus(prev => ({ ...prev, [source]: { updatedAt: prev[source]?.updatedAt ?? null, failed: true } }));
			} finally {
				if (!controller.signal.aborted) requests.current.delete(source);
			}
		},
		[roomName, adminClientId]
	);
	const loadAdminApiData = useCallback(async () => {
		setIsApiLoading(true);
		await Promise.all([loadHistory("transcripts"), loadHistory("idea-blocks"), loadHistory("similarities")]);
		setIsApiLoading(false);
	}, [loadHistory]);

	useEffect(() => {
		publicChatMessagesRef.current = publicChatMessages;
	}, [publicChatMessages]);

	useEffect(() => {
		const timer = window.setInterval(() => setClockNowMs(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	const recordEvent = (source: SocketSource, message: RealtimeMessage) => {
		const pending = pendingCommand.current;
		if (pending) {
			const result = commandResult(pending.command, message);
			if (result) {
				window.clearTimeout(statusTimer.current);
				pendingCommand.current = null;
				if (result === "confirmed") {
					setCommandStatus(pending.success);
					statusTimer.current = window.setTimeout(() => setCommandStatus(""), 3000);
				} else {
					setCommandStatus("");
					setCommandError("無法儲存排序，階段未切換。請重試。");
				}
			}
		}
		const receivedAtMs = Date.now();
		const receivedAt = new Intl.DateTimeFormat("zh-TW", {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hour12: false
		}).format(new Date(receivedAtMs));

		if (source === "admin") {
			const nextPhase = normalizeSessionPhase(message.phase) ?? normalizeSessionPhase(message.current_phase);
			if (nextPhase) {
				setCurrentPhase(nextPhase);
			}
			if (nextPhase || message.type === "countdown_changed" || message.type === "cue_condition_changed") setPhaseUpdatedAt(receivedAtMs);
			if (typeof message.end_time_ms === "number" || typeof message.timer_end_time_ms === "number") setClockNowMs(receivedAtMs);
			if (typeof message.end_time_ms === "number") {
				setTimerEndTime(message.end_time_ms);
			} else if (typeof message.timer_end_time_ms === "number") {
				setTimerEndTime(message.timer_end_time_ms);
			}
			const nextCueCondition = normalizeCueCondition(message.cue_condition) ?? normalizeCueCondition(message.condition);
			if (nextCueCondition) {
				setCueCondition(nextCueCondition);
			}
		}
		if (isPublicContextComponentStateMessage(message)) {
			const stateUpdatedAtMs = normalizeOptionalNumberValue(message.stateUpdatedAtMs ?? message.state_updated_at_ms ?? message.timestamp_ms);
			const eventTimestampMs = normalizeOptionalNumberValue(message.eventTimestampMs ?? message.event_timestamp_ms);
			const adminBroadcastAtMs = normalizeOptionalNumberValue(message.adminBroadcastAtMs ?? message.admin_broadcast_at_ms);
			const eventToAdminBroadcastMs = normalizeOptionalNumberValue(message.eventToAdminBroadcastMs ?? message.event_to_admin_broadcast_ms);
			setPublicNowComponentIds(normalizeStringList(message.componentIds ?? message.component_ids));
			setPublicNowTaskItemIds(normalizeNumberList(message.taskItemIds ?? message.task_item_ids));
			setPublicNowSource(typeof message.source === "string" ? message.source : null);
			setPublicNowMatchCount(normalizeNumberValue(message.matchCount ?? message.match_count, 0));
			setPublicNowDeliveredCount(normalizeNumberValue(message.deliveredCount ?? message.delivered_count, 0));
			setPublicNowDiagnostics({
				stateUpdatedAtMs,
				adminBroadcastAtMs,
				receivedAtMs,
				eventTimestampMs,
				eventToAdminBroadcastMs,
				eventToStateMs: normalizeOptionalNumberValue(message.eventToStateMs ?? message.event_to_state_ms),
				displayLatencyMs: eventToAdminBroadcastMs ?? (eventTimestampMs === null ? null : Math.max(0, receivedAtMs - eventTimestampMs)),
				matchingDurationMs: normalizeOptionalNumberValue(message.matchingDurationMs ?? message.matching_duration_ms),
				queueDelayMs: normalizeOptionalNumberValue(message.queueDelayMs ?? message.queue_delay_ms),
				debounceMs: normalizeOptionalNumberValue(message.debounceMs ?? message.debounce_ms),
				textChars: normalizeOptionalNumberValue(message.textChars ?? message.text_chars),
				contextChars: normalizeOptionalNumberValue(message.contextChars ?? message.context_chars),
				targetParticipantCount: normalizeOptionalNumberValue(message.targetParticipantCount ?? message.target_participant_count),
				boardConnectionCount: normalizeOptionalNumberValue(message.boardConnectionCount ?? message.board_connection_count),
				adminConnectionCount: normalizeOptionalNumberValue(message.adminConnectionCount ?? message.admin_connection_count),
				transcriptSegmentId: normalizeOptionalStringValue(message.transcriptSegmentId ?? message.transcript_segment_id)
			});
			window.clearTimeout(nowTimer.current);
			setIsSettingPublicNow(false);
			setPublicNowError(null);
		}
		if (message.type === "public_context_component_error") {
			window.clearTimeout(nowTimer.current);
			setIsSettingPublicNow(false);
			setPublicNowError(typeof message.reason === "string" ? message.reason : "NOW component update failed");
		}

		if (isBoardStateMessage(message)) {
			setBoardRankingAt(receivedAtMs);
			setBoardState(message);
			if (isTaskConfigItemList(message.ranking_items)) {
				setTaskItems(message.ranking_items);
			}
		}

		const nestedAdminRankingState = readNestedAdminRankingState(message);
		if (nestedAdminRankingState) {
			setRankingUpdatedAt(receivedAtMs);
			setAdminRankingState(nestedAdminRankingState);
			if (isTaskConfigItemList(nestedAdminRankingState.ranking_items)) {
				setTaskItems(nestedAdminRankingState.ranking_items);
			}
		}

		if (isAdminRankingStateMessage(message)) {
			setRankingUpdatedAt(receivedAtMs);
			setAdminRankingState(message);
			if (isTaskConfigItemList(message.ranking_items)) {
				setTaskItems(message.ranking_items);
			}
		}

		if (message.type === "ranking_state") {
			const scope = message.scope === "private" ? "private" : "public";
			const updatedBy = typeof message.updatedBy === "string" && !isAdminParticipantId(message.updatedBy) ? message.updatedBy : null;
			const nextSnapshot = {
				revision: typeof message.revision === "number" ? message.revision : 0,
				items: Array.isArray(message.items) ? (message.items as string[]) : []
			};

			setBoardRankingAt(receivedAtMs);
			setBoardState(current => ({
				type: "board_state",
				revision: typeof message.revision === "number" ? message.revision : current?.revision || 0,
				ranking: { items: scope === "public" ? nextSnapshot.items : current?.ranking?.items || [] },
				public_ranking: scope === "public" ? nextSnapshot : current?.public_ranking,
				private_rankings:
					scope === "private" && updatedBy
						? {
								...(current?.private_rankings ?? {}),
								[updatedBy]: nextSnapshot
							}
						: current?.private_rankings,
				session_name: roomName
			}));
		}

		if (isParticipantTranscriptMessage(message)) {
			const transcriptText = message.text ?? "";
			const transcriptId = message.transcript_segment_id ?? message.timestamp_ms ?? `${message.participant_id}-${receivedAt}`;
			const timeStamp = typeof message.timestamp_ms === "number" ? new Date(message.timestamp_ms).toISOString() : new Date().toISOString();
			const scope = typeof message.scope === "string" ? message.scope : "unknown";
			const transcriptRecord: TranscriptRecord = {
				id: transcriptId,
				user_id: participantIdToNumber(message.participant_id),
				session_name: typeof message.session_name === "string" ? message.session_name : roomName,
				time_stamp: timeStamp,
				transcript: transcriptText.trim()
			};
			setTranscripts(current => upsertById(current, [transcriptRecord]));
			setLatestTranscripts(current => ({
				...current,
				[message.participant_id]: {
					scope,
					text: transcriptText.trim(),
					isFinal: message.is_final === true,
					persisted: message.persisted === true,
					receivedAt,
					transcriptSegmentId: normalizeOptionalStringValue(message.transcript_segment_id ?? transcriptId),
					ideaBlockStatus: getInitialLatestTranscriptIdeaBlockStatus({
						scope,
						persisted: message.persisted === true
					})
				}
			}));
		}

		if (source === "presence" && isPresenceStateMessage(message)) {
			setPresenceUpdatedAt(receivedAtMs);
			setParticipants(normalizePresenceParticipants(message));
		}

		if (isIdeaBlocksUpdateMessage(message)) {
			const ideaBlockItems = Array.isArray(message.idea_blocks) ? message.idea_blocks : [];
			const participantId = normalizeOptionalStringValue(message.participant_id);
			const nextBlocks = ideaBlockItems.map(item => normalizeWsIdeaBlock(item, participantId ?? undefined)).filter((item): item is IdeaBlockRecord => item !== null);
			setIdeaBlocks(current => upsertById(current, nextBlocks));
			if (participantId && message.generation_complete === true) {
				const completionTranscriptSegmentIds = [normalizeOptionalStringValue(message.transcript_segment_id), ...normalizeOptionalStringValues(message.transcript_segment_ids)].filter(
					(id): id is string => !!id
				);
				setLatestTranscripts(current => {
					const latestTranscript = current[participantId];
					if (!latestTranscript) {
						return current;
					}
					const ideaBlockStatus = getLatestTranscriptIdeaBlockStatusAfterUpdate(latestTranscript, {
						generationComplete: message.generation_complete === true,
						ideaBlockCount: ideaBlockItems.length,
						transcriptSegmentIds: completionTranscriptSegmentIds
					});
					if (ideaBlockStatus === latestTranscript.ideaBlockStatus) {
						return current;
					}
					return {
						...current,
						[participantId]: {
							...latestTranscript,
							ideaBlockStatus
						}
					};
				});
			}
		}

		if (isAudioTerminalErrorMessage(message)) {
			const participantId = normalizeOptionalStringValue(message.participant_id ?? message.user_id ?? message.userId);
			if (participantId) {
				const errorTranscriptSegmentIds = [normalizeOptionalStringValue(message.transcript_segment_id), ...normalizeOptionalStringValues(message.transcript_segment_ids)].filter(
					(id): id is string => !!id
				);
				setLatestTranscripts(current => {
					const latestTranscript = current[participantId];
					if (!latestTranscript) {
						return current;
					}
					if (!latestTranscriptMatchesSegmentIds(latestTranscript, errorTranscriptSegmentIds)) {
						return current;
					}
					if (latestTranscript.ideaBlockStatus === "failed") {
						return current;
					}
					return {
						...current,
						[participantId]: {
							...latestTranscript,
							ideaBlockStatus: "failed"
						}
					};
				});
			}
		}

		if (message.type === "public_chat_message") {
			const chatPayload = message.payload as PublicChatMessagePayload;
			const incoming = publicChatPayloadToMessage(chatPayload, adminClientId);
			if (!incoming.isOwn && !chatPanel.current?.getClientRects().length && !publicChatMessagesRef.current.some(item => item.id === incoming.id)) {
				setUnreadChat(true);
				announce("聊天室有新訊息。", { key: "chat", delayMs: 500 });
			}
			if (chatPayload.clientMessageId && publicChatMessagesRef.current.some(item => item.isOwn && item.isPending && item.clientMessageId === chatPayload.clientMessageId)) setPublicChatError(null);
			setPublicChatMessages(prev => {
				const nextMessages = mergePublicChatMessages(prev, [incoming]);
				setIsSendingPublicChat(nextMessages.some(item => item.isOwn && item.isPending));
				return nextMessages;
			});
		}

		if (message.type === "public_chat_error") {
			const failedClientMessageId = typeof message.clientMessageId === "string" ? message.clientMessageId : null;
			const failedPendingMessage = failedClientMessageId
				? publicChatMessagesRef.current.find(item => item.clientMessageId === failedClientMessageId && item.isPending)
				: publicChatMessagesRef.current.find(item => item.isOwn && item.isPending);
			if (failedPendingMessage?.clientMessageId) {
				setPublicChatMessages(prev => {
					const nextMessages = removePendingPublicChatMessage(prev, failedPendingMessage.clientMessageId || "");
					setIsSendingPublicChat(nextMessages.some(item => item.isOwn && item.isPending));
					return nextMessages;
				});
				setPublicChatText(current => current || failedPendingMessage.message);
			} else {
				setIsSendingPublicChat(publicChatMessagesRef.current.some(item => item.isOwn && item.isPending));
			}
			setPublicChatError("公開訊息傳送失敗，請確認連線後再試。");
		}
	};

	useEffect(() => {
		let disposed = false;
		const activeRequests = requests.current;
		let timer: number;
		const poll = async () => {
			await loadAdminApiData();
			if (!disposed) timer = window.setTimeout(poll, API_REFRESH_INTERVAL_MS);
		};
		timer = window.setTimeout(() => {
			void poll();
			void loadHistory("chat-messages");
		}, 0);
		return () => {
			disposed = true;
			window.clearTimeout(timer);
			activeRequests.forEach(controller => controller.abort());
		};
	}, [loadAdminApiData, loadHistory]);

	useEffect(() => {
		const abortController = new AbortController();

		const loadTaskConfig = async () => {
			try {
				const taskConfig = await fetchTaskConfig({ sessionName: roomName, signal: abortController.signal });
				setTaskItems(taskConfig.items);
				setPhase1Components(taskConfig.phase1_builder?.components ?? []);
				const nextTaskPhases = normalizeSessionPhaseOptions(taskConfig.phases);
				setTaskPhases(nextTaskPhases);
				setTaskConfigStatus("ready");
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") {
					return;
				}
				console.error("Failed to load task config", error);
				setTaskConfigStatus("failed");
			}
		};

		void loadTaskConfig();

		return () => abortController.abort();
	}, [roomName, configRetry]);

	useEffect(() => {
		const handleResize = () => {
			if (window.innerWidth < 1280) return;
			setLeftSidebarWidth(current => clampAdminLeftSidebarWidth(current, MIN_ADMIN_RIGHT_SIDEBAR_WIDTH));
			setLayoutWidth(window.innerWidth);
		};
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, []);

	useEffect(() => {
		if (window.innerWidth >= 1280) window.localStorage.setItem(ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY, String(leftSidebarWidth));
	}, [leftSidebarWidth]);

	useEffect(() => {
		if (preferredRightWidth !== null) window.localStorage.setItem(ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY, String(preferredRightWidth));
	}, [preferredRightWidth]);

	const admin = useAdminRealtimeSocket("admin", roomName, adminClientId, recordEvent);
	const board = useAdminRealtimeSocket("board", roomName, adminClientId, recordEvent);
	const presence = useAdminRealtimeSocket("presence", roomName, adminClientId, recordEvent);
	const adminConnected = admin.status === "live";
	const boardConnected = board.status === "live";
	const nowLive = adminConnected && publicNowDiagnostics.receivedAtMs !== null && publicNowDiagnostics.receivedAtMs >= admin.connectedAt;
	const rankingLive = adminConnected && rankingUpdatedAt !== null && rankingUpdatedAt >= admin.connectedAt;

	const presenceConnected = presence.status === "live";
	const sendAdminMessage = admin.sendMessage;
	const joinRejected = admin.rejected || board.rejected;
	const lastAdminConnection = useRef(0);
	useEffect(() => {
		if (!adminConnected || admin.connectedAt === lastAdminConnection.current) return;
		const reconnect = lastAdminConnection.current !== 0;
		lastAdminConnection.current = admin.connectedAt;
		if (!reconnect) return;
		const timer = window.setTimeout(() => {
			void loadHistory("chat-messages");
			void loadAdminApiData();
		}, 0);
		return () => window.clearTimeout(timer);
	}, [admin.connectedAt, adminConnected, loadAdminApiData, loadHistory]);
	const timerSeconds = countdownSeconds(timerEndTime, adminConnected ? clockNowMs : admin.disconnectedAt || clockNowMs);
	const running = timerSeconds !== null && timerSeconds > 0;
	// The condition is set before a session; afterwards one line is enough and guards against slips.
	const hasSessionStarted = timerSeconds !== null || (!!currentPhase && taskPhases.length > 0 && currentPhase !== taskPhases[0].id);
	const isConditionOpen = !hasSessionStarted || conditionChoice === true;
	const changeTimer = (countdown: string) => {
		if (running) requestSwitch({ countdown });
		else startCountdown(countdown);
	};
	useEffect(() => {
		if (!resizeCursor) return;
		const { style } = document.body;
		const { cursor, userSelect } = style;
		style.cursor = resizeCursor;
		style.userSelect = "none";
		return () => {
			style.cursor = cursor;
			style.userSelect = userSelect;
		};
	}, [resizeCursor]);

	const handleLeftSidebarResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		event.preventDefault();
		const resizeHandle = event.currentTarget;
		resizeHandle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = leftSidebarWidth;

		const handlePointerMove = (moveEvent: PointerEvent) => {
			setLeftSidebarWidth(clampAdminLeftSidebarWidth(startWidth + (moveEvent.clientX - startX), rightSidebarWidth));
		};

		const handlePointerUp = () => {
			if (resizeHandle.hasPointerCapture(event.pointerId)) {
				resizeHandle.releasePointerCapture(event.pointerId);
			}
			setResizeCursor(null);
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerUp);
		};

		setResizeCursor("col-resize");
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerUp);
	};
	const handleRightSidebarResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		event.preventDefault();
		const resizeHandle = event.currentTarget;
		resizeHandle.setPointerCapture(event.pointerId);
		const startX = event.clientX;
		const startWidth = rightSidebarWidth;

		const handlePointerMove = (moveEvent: PointerEvent) => {
			setRightSidebarWidth(clampAdminRightSidebarWidth(startWidth - (moveEvent.clientX - startX), leftSidebarWidth));
		};

		const handlePointerUp = () => {
			if (resizeHandle.hasPointerCapture(event.pointerId)) {
				resizeHandle.releasePointerCapture(event.pointerId);
			}
			setResizeCursor(null);
			window.removeEventListener("pointermove", handlePointerMove);
			window.removeEventListener("pointerup", handlePointerUp);
			window.removeEventListener("pointercancel", handlePointerUp);
		};

		setResizeCursor("col-resize");
		window.addEventListener("pointermove", handlePointerMove);
		window.addEventListener("pointerup", handlePointerUp);
		window.addEventListener("pointercancel", handlePointerUp);
	};
	const handleLeftSidebarResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
			return;
		}

		event.preventDefault();
		const direction = event.key === "ArrowRight" ? 1 : -1;
		setLeftSidebarWidth(current => clampAdminLeftSidebarWidth(current + direction * 24, rightSidebarWidth));
	};
	const handleRightSidebarResizeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
			return;
		}

		event.preventDefault();
		const direction = event.key === "ArrowLeft" ? 1 : -1;
		setRightSidebarWidth(clampAdminRightSidebarWidth(rightSidebarWidth + direction * 24, leftSidebarWidth));
	};
	const runCommand = (command: AdminCommand, success: string) => {
		window.clearTimeout(statusTimer.current);
		pendingCommand.current = null;
		if (!sendAdminMessage(command)) {
			setCommandStatus("");
			setCommandError("管理連線中斷，請在重新連線後再試。");
			return;
		}
		pendingCommand.current = { command, success };
		setCommandStatus("正在確認變更…");
		statusTimer.current = window.setTimeout(() => {
			pendingCommand.current = null;
			setCommandStatus("");
			setCommandError("尚未收到確認，請核對目前狀態後再試。");
		}, 5000);
	};
	const requestSwitch = (target: NonNullable<typeof pendingSwitch>) => {
		if (("phase" in target && target.phase === currentPhase) || ("condition" in target && target.condition === cueCondition)) return;
		setPendingSwitch(target);
		confirmation.current?.showModal();
	};
	// Roles are changed over HTTP and need a live participant list; everything else needs the admin socket.
	const canConfirmSwitch = pendingSwitch && "role" in pendingSwitch ? presenceConnected : adminConnected;
	const confirmSwitch = () => {
		confirmation.current?.close();
		if (!pendingSwitch || !canConfirmSwitch) return;
		if ("role" in pendingSwitch) {
			const participant = participants.find(item => item.id === pendingSwitch.participant.id);
			if (participant) void setParticipantRole(participant, pendingSwitch.role);
			else setParticipantRoleError("這位參與者已離開，角色沒有變更。");
			return;
		}
		if ("phase" in pendingSwitch) {
			const { phase } = pendingSwitch;
			if (phase !== currentPhase) runCommand({ type: "switch_phase", phase }, `已切換至 ${getSessionPhaseLabel(phase, taskPhases)}`);
		} else if ("countdown" in pendingSwitch) startCountdown(pendingSwitch.countdown);
		else if (pendingSwitch.condition !== cueCondition) setSessionCueCondition(pendingSwitch.condition);
	};
	const startCountdown = (value: string) => runCommand({ type: "set_countdown", duration_s: durationSecondsFromMinutes(value) }, durationSecondsFromMinutes(value) ? "已啟動倒數" : "已清除倒數");
	const setSessionCueCondition = (condition: CueCondition) => runCommand({ type: "set_cue_condition", condition }, condition === "experimental" ? "已切換至實驗組" : "已切換至對照組");
	const setPublicNowTargets = ({ componentIds = [], taskItemIds = [] }: { componentIds?: string[]; taskItemIds?: number[] }) => {
		if (isSettingPublicNow) {
			return;
		}
		setIsSettingPublicNow(true);
		setPublicNowError(null);
		sendAdminMessage({
			type: "set_public_context_components",
			componentIds,
			taskItemIds,
			clear: componentIds.length === 0 && taskItemIds.length === 0
		});
		nowTimer.current = window.setTimeout(() => {
			setPublicNowError("未收到伺服器確認");
			setIsSettingPublicNow(false);
		}, 5000);
	};
	const selectPublicNowTarget = (target: PublicNowTarget) => {
		if (target.kind === "component") {
			setPublicNowTargets({ componentIds: [target.id] });
			return;
		}
		setPublicNowTargets({ taskItemIds: [target.taskItemId] });
	};
	const clearPublicNowTargets = () => {
		if (publicNowComponentIds.length === 0 && publicNowTaskItemIds.length === 0) {
			return;
		}
		setPublicNowTargets({});
	};
	const toggleCueBlockSelection = (blockId: number) => {
		setManualCueError(null);
		setSelectedCueBlockIds(current => {
			if (current.includes(blockId)) {
				return current.filter(id => id !== blockId);
			}
			return [...current, blockId];
		});
	};
	const publicRankingSnapshot =
		adminRankingState?.public_ranking ?? boardState?.public_ranking ?? (boardState?.ranking?.items ? { revision: boardState.revision, items: boardState.ranking.items } : null);
	const publicRankingItems = publicRankingSnapshot ? getAdminRankingDisplayItemIds(publicRankingSnapshot, defaultRankingItemIds) : [];
	const privateRankingMap: Record<string, RankingSnapshot> = adminRankingState?.private_rankings ?? boardState?.private_rankings ?? {};
	const privateRankingEntries = Object.entries(privateRankingMap)
		.filter(([participantId]) => !isAdminParticipantId(participantId) && isAdminRankingParticipantId(participantId))
		.sort(([a], [b]) => Number(a) - Number(b));
	const privateRankingItemsByParticipant = privateRankingEntries.map(([participantId, ranking]) => ({
		participantId,
		ranking,
		items: getAdminRankingDisplayItemIds(ranking, defaultRankingItemIds)
	}));
	const privateRankingColumns = privateRankingItemsByParticipant.map(({ participantId, ranking, items }) => ({
		key: `private-${participantId}`,
		label: getParticipantLabel(participantId),
		abbreviation: rankingAbbreviation(participantId),
		items,
		revision: ranking.revision,
		rankIndexById: new Map(items.map((item, index) => [item, index + 1]))
	}));

	const generateRankingsExport = () => {
		const privateOrderedItemsByUser = privateRankingItemsByParticipant.map(({ items }) => items);
		const maxLength = getAdminRankingRowCount(publicRankingItems, privateOrderedItemsByUser);
		if (maxLength === 0) return null;

		const headers = ["排名", "公共排序", ...privateRankingEntries.map(([participantId]) => getParticipantLabel(participantId))];

		const rows = Array.from({ length: maxLength }, (_, index) => {
			const rank = String(index + 1);
			const publicItemId = publicRankingItems[index];
			const publicLabel = publicItemId ? (rankingLabels[publicItemId] ?? publicItemId) : "-";
			const privateLabels = privateOrderedItemsByUser.map(items => {
				const itemId = items[index];
				return itemId ? (rankingLabels[itemId] ?? itemId) : "-";
			});
			return [rank, publicLabel, ...privateLabels];
		});

		return [headers, ...rows].map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
	};

	const copyRankings = async () => {
		const text = generateRankingsExport();
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			setRankingsCopyFailed(false);
		} catch {
			setRankingsCopyFailed(true);
			return;
		}
		setRankingsCopied(true);
		window.setTimeout(() => setRankingsCopied(false), 2000);
	};

	const downloadRankings = () => {
		const text = generateRankingsExport();
		if (!text) return;
		const blob = new Blob(["\uFEFF", text], { type: "text/csv;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = `${roomName}-rankings-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.csv`;
		document.body.appendChild(anchor);
		anchor.click();
		document.body.removeChild(anchor);
		URL.revokeObjectURL(url);
	};

	const downloadTaskPackage = async () => {
		if (isExportingTaskPackage || !cueCondition) {
			return;
		}

		setIsExportingTaskPackage(true);
		setTaskPackageError(null);
		try {
			const params = new URLSearchParams({ cue_condition: cueCondition });
			const response = await fetch(buildSessionApiUrl(roomName, `/task-package.zip?${params.toString()}`));
			if (!response.ok) {
				const detail = await readFailureDetail(response);
				throw new Error(detail || `Task package export failed (${response.status})`);
			}
			const blob = await response.blob();
			const url = URL.createObjectURL(blob);
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = getDownloadFilename(response, `${roomName}-task-package.zip`);
			document.body.appendChild(anchor);
			anchor.click();
			document.body.removeChild(anchor);
			URL.revokeObjectURL(url);
			setLastTaskPackageDownloadedAt(formatApiTime(Date.now()));
		} catch (error) {
			setTaskPackageError(error instanceof Error ? error.message : String(error));
		} finally {
			setIsExportingTaskPackage(false);
		}
	};

	const setParticipantRole = async (participant: ParticipantPresence, nextRole: ParticipantRole) => {
		if (roleUpdatingParticipantId !== null || normalizeParticipantRole(participant.participant_role) === nextRole) {
			return;
		}

		setRoleUpdatingParticipantId(participant.id);
		setParticipantRoleError(null);
		try {
			const response = await fetch(buildSessionApiUrl(roomName, `/participants/${encodeURIComponent(participant.id)}/role`), {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ role: nextRole })
			});
			if (!response.ok) {
				const detail = await readFailureDetail(response);
				throw new Error(detail || `Failed to update participant role (${response.status})`);
			}
			const payload = (await response.json()) as { participant_role?: unknown };
			const confirmedRole = normalizeParticipantRole(payload.participant_role ?? nextRole);
			setParticipants(current =>
				current.map(item => (item.id === participant.id ? { ...item, participant_role: confirmedRole, transcription_enabled: isAudioTranscriptionRole(confirmedRole) } : item))
			);
		} catch (error) {
			setParticipantRoleError(error instanceof Error ? error.message : String(error));
		} finally {
			setRoleUpdatingParticipantId(null);
		}
	};

	const isExperimentalCondition = cueCondition === "experimental";
	const conditionName = cueCondition === null ? "" : isExperimentalCondition ? "實驗組" : "對照組";
	const isSimilarityCueActive = isExperimentalCondition && isSimilarityCueDisplayPhase(currentPhase);
	const activePublicNowComponents = publicNowComponentIds.map(componentId => phase1ComponentById.get(componentId)).filter((component): component is Phase1BuilderOption => !!component);
	const activePublicNowTaskItems = publicNowTaskItemIds
		.map(taskItemId => publicNowTaskItemTargetById.get(taskItemId))
		.filter((target): target is Extract<PublicNowTarget, { kind: "task_item" }> => !!target);
	const activePublicNowLabels = [...activePublicNowComponents.map(component => component.label_zh || component.label_en || component.id), ...activePublicNowTaskItems.map(target => target.label)];
	const publicNowTargetCount = publicNowComponentIds.length + publicNowTaskItemIds.length;
	const publicNowLabel = buildPublicNowLabel({
		activeLabels: activePublicNowLabels,
		componentIds: publicNowComponentIds,
		taskItemIds: publicNowTaskItemIds,
		targetCount: publicNowTargetCount
	});
	const wasSettingNowRef = useRef(false);
	useEffect(() => {
		if (wasSettingNowRef.current && !isSettingPublicNow && !publicNowError) announce(`Public NOW：${publicNowLabel}。`);
		wasSettingNowRef.current = isSettingPublicNow;
	}, [isSettingPublicNow, publicNowError, publicNowLabel]);
	const publicNowSourceLabel = publicNowSource === "manual" ? "手動選擇" : publicNowSource === "auto" ? "自動選擇" : publicNowSource === "manual_clear" ? "已清除" : "等待討論項目";
	const publicNowAgeMs = computePublicNowAgeMs({
		stateUpdatedAtMs: publicNowDiagnostics.stateUpdatedAtMs,
		adminBroadcastAtMs: publicNowDiagnostics.adminBroadcastAtMs,
		receivedAtMs: publicNowDiagnostics.receivedAtMs,
		nowMs: clockNowMs
	});
	const isPublicNowStateStale = isPublicNowStale({
		targetCount: publicNowTargetCount,
		ageMs: publicNowAgeMs,
		staleBudgetMs: PUBLIC_NOW_STALE_BUDGET_MS
	});
	const publicNowStatusLabel = !nowLive || isPublicNowStateStale ? "已過期" : "";
	const publicNowLatencyParts = [
		publicNowAgeMs !== null ? (publicNowAgeMs < 1000 ? "剛剛更新" : `${Math.floor(publicNowAgeMs / 1000)} 秒前更新`) : null,
		publicNowDiagnostics.displayLatencyMs !== null ? `顯示 ${formatPublicNowLatency(publicNowDiagnostics.displayLatencyMs)}` : null,
		publicNowDiagnostics.eventToStateMs !== null ? `後端 ${formatPublicNowLatency(publicNowDiagnostics.eventToStateMs)}` : null,
		publicNowDiagnostics.matchingDurationMs !== null ? `比對 ${formatPublicNowLatency(publicNowDiagnostics.matchingDurationMs)}` : null
	].filter(Boolean);
	const publicNowScaleParts =
		publicNowDiagnostics.eventTimestampMs === null
			? []
			: [
					publicNowDiagnostics.targetParticipantCount !== null ? `${publicNowDiagnostics.targetParticipantCount} 位接收對象` : null,
					publicNowDiagnostics.textChars !== null ? `${publicNowDiagnostics.textChars} 個字元` : null,
					publicNowDiagnostics.contextChars !== null ? `${publicNowDiagnostics.contextChars} 個上下文字元` : null
				].filter(Boolean);
	const rankingRowIndexes = Array.from(
		{
			length: getAdminRankingRowCount(
				publicRankingItems,
				privateRankingItemsByParticipant.map(({ items }) => items)
			)
		},
		(_, index) => index
	);
	const normalizedQuery = query.trim().toLowerCase();
	const participantFilterOptions = useMemo(() => {
		const ids = new Set<number>();
		participants.forEach(participant => {
			const userId = Number(participant.id);
			if (Number.isInteger(userId)) {
				ids.add(userId);
			}
		});
		transcripts.forEach(item => ids.add(item.user_id));
		ideaBlocks.forEach(item => ids.add(item.user_id));
		return [...ids].sort((a, b) => a - b);
	}, [ideaBlocks, participants, transcripts]);
	const ideaBlockById = useMemo(() => new Map(ideaBlocks.map(block => [block.id, block])), [ideaBlocks]);
	const similarityLinksByBlockId = useMemo(() => {
		const linksByBlockId = new Map<number, SimilarityLink[]>();
		const addLink = (blockId: number, link: SimilarityLink) => {
			const nextLinks = linksByBlockId.get(blockId) ?? [];
			nextLinks.push(link);
			linksByBlockId.set(blockId, nextLinks);
		};

		similarities.forEach(similarity => {
			const firstBlock = ideaBlockById.get(similarity.idea_block_id_1);
			const secondBlock = ideaBlockById.get(similarity.idea_block_id_2);
			if (!firstBlock || !secondBlock) {
				return;
			}

			addLink(similarity.idea_block_id_1, {
				id: similarity.id,
				relatedBlockId: similarity.idea_block_id_2,
				relatedSummary: getSimilarityPeerSummary(similarity, similarity.idea_block_id_1),
				isSameReason: similarity.is_same_reason,
				reason: similarity.reason
			});
			addLink(similarity.idea_block_id_2, {
				id: similarity.id,
				relatedBlockId: similarity.idea_block_id_1,
				relatedSummary: getSimilarityPeerSummary(similarity, similarity.idea_block_id_2),
				isSameReason: similarity.is_same_reason,
				reason: similarity.reason
			});
		});

		linksByBlockId.forEach(links => {
			links.sort((a, b) => b.id - a.id || b.relatedBlockId - a.relatedBlockId);
		});
		return linksByBlockId;
	}, [ideaBlockById, similarities]);
	const filteredTranscripts = transcripts
		.filter(item => selectedUserId === "all" || item.user_id === selectedUserId)
		.filter(item => matchesQuery(item.transcript, normalizedQuery))
		.sort((a, b) => new Date(b.time_stamp).getTime() - new Date(a.time_stamp).getTime());
	const filteredIdeaBlocks = ideaBlocks
		.filter(item => selectedUserId === "all" || item.user_id === selectedUserId)
		.filter(item => matchesQuery(`${item.title || ""}\n${item.summary || ""}\n${item.transcript || ""}`, normalizedQuery))
		.sort((a, b) => b.id - a.id);
	const selectedCueBlocks = selectedCueBlockIds.map(blockId => ideaBlocks.find(block => block.id === blockId)).filter((block): block is IdeaBlockRecord => !!block);
	const selectedCueSourceBlock = selectedCueBlocks[0] ?? null;
	const selectedCueTargetBlocks = selectedCueBlocks.slice(1);
	const manualCuePairCount = getManualCuePairCount(selectedCueBlocks.length);
	const manualCueHistory = similarities
		.filter(similarity => similarity.reason.includes(MANUAL_CUE_REASON_PREFIX))
		.sort((a, b) => b.id - a.id)
		.slice(0, 6);
	const registerIdeaBlockRef = useCallback((blockId: number, node: HTMLElement | null) => {
		if (node) {
			ideaBlockRefs.current.set(blockId, node);
		} else {
			ideaBlockRefs.current.delete(blockId);
		}
	}, []);
	const jumpToIdeaBlocks = useCallback(
		(blockIds: number[]) => {
			const uniqueBlockIds = getValidIdeaBlockJumpTargetIds(ideaBlocks, blockIds);
			if (uniqueBlockIds.length === 0) {
				return;
			}

			setSelectedUserId("all");
			setQuery("");
			setHighlightedIdeaBlockIds(uniqueBlockIds);
			setPendingJumpBlockIds(uniqueBlockIds);
			if (jumpHighlightTimerRef.current !== null) {
				window.clearTimeout(jumpHighlightTimerRef.current);
			}
			jumpHighlightTimerRef.current = window.setTimeout(() => {
				setHighlightedIdeaBlockIds([]);
				jumpHighlightTimerRef.current = null;
			}, 4500);
		},
		[ideaBlocks]
	);

	useEffect(() => {
		return () => {
			if (jumpHighlightTimerRef.current !== null) {
				window.clearTimeout(jumpHighlightTimerRef.current);
			}
		};
	}, []);

	useEffect(() => {
		if (pendingJumpBlockIds.length === 0) {
			return;
		}

		const frame = window.requestAnimationFrame(() => {
			const target = pendingJumpBlockIds.map(blockId => ideaBlockRefs.current.get(blockId)).find((node): node is HTMLElement => !!node);
			target?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
			setPendingJumpBlockIds([]);
		});

		return () => window.cancelAnimationFrame(frame);
	}, [filteredIdeaBlocks, pendingJumpBlockIds]);
	const createManualCue = async () => {
		if (!selectedCueSourceBlock || selectedCueTargetBlocks.length === 0 || isCreatingManualCue || !adminConnected || !isExperimentalCondition) {
			return;
		}

		setIsCreatingManualCue(true);
		setManualCueError(null);
		try {
			const isSameReason = manualCueReasonType === "same";
			const batchBlockIds = selectedCueBlocks.map(block => block.id);
			const cueRequests = selectedCueTargetBlocks.map(async targetBlock => {
				const response = await fetch(buildSessionApiUrl(roomName, "/similarities"), {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						idea_block_id_1: selectedCueSourceBlock.id,
						idea_block_id_2: targetBlock.id,
						reason: [
							`${MANUAL_CUE_REASON_PREFIX} ${MANUAL_CUE_REASON_LABELS[manualCueReasonType].toLowerCase()} source idea block #${selectedCueSourceBlock.id} and related idea block #${targetBlock.id}`,
							batchBlockIds.length > 2 ? `batch ${batchBlockIds.map(id => `#${id}`).join(", ")}` : null
						]
							.filter(Boolean)
							.join("; "),
						is_same_reason: isSameReason
					})
				});

				if (!response.ok) {
					throw new Error(`Failed to create manual cue #${selectedCueSourceBlock.id} ↔ #${targetBlock.id} (${response.status})`);
				}

				return (await response.json()) as SimilarityRecord;
			});
			const results = await Promise.allSettled(cueRequests);
			const createdSimilarities = results.flatMap(result => (result.status === "fulfilled" ? [result.value] : []));
			const failedResults = results.filter(result => result.status === "rejected");
			if (createdSimilarities.length > 0) {
				setSimilarities(current => upsertById(current, createdSimilarities));
			}
			if (failedResults.length > 0) {
				const firstFailure = failedResults[0];
				const detail = firstFailure.status === "rejected" && firstFailure.reason instanceof Error ? firstFailure.reason.message : "Unknown error";
				setManualCueError(`Created ${createdSimilarities.length}/${cueRequests.length} cues. ${detail}`);
			} else {
				setSelectedCueBlockIds([]);
				announce(createdSimilarities.length > 1 ? `已送出 ${createdSimilarities.length} 則提示。` : "已送出提示。");
			}
			void loadAdminApiData();
		} catch (error) {
			setManualCueError(error instanceof Error ? error.message : String(error));
		} finally {
			setIsCreatingManualCue(false);
		}
	};
	const sendPublicChatMessage = () => {
		const normalizedMessage = publicChatText.trim();
		if (!normalizedMessage) {
			return;
		}

		const clientMessageId = createClientMessageId("admin-public-chat");
		const timestampMs = Date.now();
		setIsSendingPublicChat(true);
		setPublicChatError(null);
		setPublicChatMessages(prev =>
			mergePublicChatMessages(prev, [
				{
					id: clientMessageId,
					sessionName: roomName,
					userId: "0",
					displayName: "Admin",
					message: normalizedMessage,
					time: formatApiTime(timestampMs),
					timestampMs,
					isOwn: true,
					isPending: true,
					clientMessageId
				}
			])
		);
		sendAdminMessage({
			type: "public_chat_send",
			message: normalizedMessage,
			displayName: "Admin",
			clientMessageId
		});
		setPublicChatText("");
		window.setTimeout(() => {
			const stillPending = publicChatMessagesRef.current.some(message => message.clientMessageId === clientMessageId && message.isPending);
			if (!stillPending) {
				return;
			}
			setIsSendingPublicChat(publicChatMessagesRef.current.some(message => message.isOwn && message.isPending && message.clientMessageId !== clientMessageId));
		}, PUBLIC_CHAT_SEND_ACK_TIMEOUT_MS);
	};

	const undoManualCue = async (similarity: SimilarityRecord) => {
		if (undoingManualCueId !== null) {
			return;
		}

		setUndoingManualCueId(similarity.id);
		setManualCueError(null);
		try {
			const response = await fetch(buildSessionApiUrl(roomName, `/similarities/${encodeURIComponent(String(similarity.id))}`), {
				method: "DELETE"
			});
			if (!response.ok) {
				throw new Error(`Failed to undo manual cue (${response.status})`);
			}

			setSimilarities(current => current.filter(item => item.id !== similarity.id));
			announce("已撤銷提示。");
			setIdeaBlocks(current =>
				current.map(block =>
					block.id === similarity.idea_block_id_1 || block.id === similarity.idea_block_id_2
						? {
								...block,
								similarity_id: null
							}
						: block
				)
			);
			// Removed recordEvent call for local state since events are not tracked anymore
			void loadAdminApiData();
		} catch (error) {
			setManualCueError(error instanceof Error ? error.message : String(error));
		} finally {
			setUndoingManualCueId(null);
		}
	};

	useEffect(() => {
		const panel = chatPanel.current;
		if (!panel || !unreadChat) return;
		const observer = new ResizeObserver(() => {
			if (panel.getClientRects().length) setUnreadChat(false);
		});
		observer.observe(panel);
		return () => observer.disconnect();
	}, [activeTab, unreadChat]);
	const unreadIndicator = unreadChat && (
		<span className="size-2 shrink-0 rounded-full bg-orange-600 ring-1 ring-white">
			<span className="sr-only">有未讀聊天訊息</span>
		</span>
	);
	const connected = adminConnected && boardConnected && presenceConnected;
	const ideas = historyStatus["idea-blocks"],
		transcriptHistory = historyStatus.transcripts,
		chat = historyStatus["chat-messages"];
	const chatLoadFailed = chat?.failed;
	const chatLoading = !chat;
	const historyFailed = Object.values(historyStatus).some(s => s.failed);
	const sockets = [admin, board, presence];
	const retrying = sockets.some(socket => socket.status === "retrying");
	const interrupted = sockets.some(socket => socket.status === "stopped") || retrying;
	const outage = interrupted || historyFailed || taskConfigFailed;
	const paused = [!adminConnected && "會議控制與聊天傳送", !boardConnected && "想法更新", !presenceConnected && "在場名單更新", historyFailed && "部分紀錄同步", taskConfigFailed && "任務設定同步"]
		.filter(Boolean)
		.join("、");
	const retry = () => {
		sockets.forEach(socket => socket.retry());
		if (taskConfigFailed) setConfigRetry(n => n + 1);
		if (chatLoadFailed) void loadHistory("chat-messages");
		if (historyFailed) void loadAdminApiData();
	};
	const timerChange = pendingSwitch && "countdown" in pendingSwitch ? pendingSwitch.countdown : null;
	const timerAction = timerChange !== null && durationSecondsFromMinutes(timerChange) > 0 ? "重設" : "清除";
	const switchTitle =
		pendingSwitch === null
			? ""
			: "role" in pendingSwitch
				? `將 ${getParticipantLabel(pendingSwitch.participant.id)} 改為 ${PARTICIPANT_ROLE_LABELS[pendingSwitch.role]}`
				: "phase" in pendingSwitch
					? `切換至 ${getSessionPhaseLabel(pendingSwitch.phase, taskPhases)}`
					: "condition" in pendingSwitch
						? `切換至 ${pendingSwitch.condition === "experimental" ? "實驗組" : "對照組"}`
						: timerAction === "清除"
							? "清除倒數"
							: `重設倒數為 ${formatDurationLabel(pendingSwitch.countdown)}`;
	const filtered = selectedUserId !== "all" || !!normalizedQuery;
	const resetFilters = () => {
		setQuery("");
		setSelectedUserId("all");
	};
	if (joinRejected) {
		return (
			<main className="grid min-h-screen place-items-center bg-muted/40 p-4 text-foreground [--muted-foreground:215_20%_37%]">
				<section className="grid max-w-md gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
					<div className="flex items-center gap-3">
						<AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
						<h1 className="text-lg font-semibold">無法進入管理頁面</h1>
					</div>
					<p className="text-sm leading-6 text-muted-foreground">這場會議已經有另一個管理頁面在使用，不能同時開啟兩個。</p>
					<p className="text-sm text-slate-600">請使用原來的管理分頁，或先關閉該分頁，再在此重試。</p>
					<Button type="button" className="h-11" onClick={() => window.location.reload()}>
						重試
					</Button>
				</section>
			</main>
		);
	}

	// Phones cannot show both at once. Measured with the same tasks on 360 px and 320 px wide screens: while the group
	// talks, the host changes NOW again and again and had to scroll 190 to 340 px for it; before that, who is there matters more.
	const isNowFirst = isPhone && currentPhase !== null && isGroupPhase(currentPhase);
	const presenceCard = (
		<section data-section-label="在場人員" className={cn(RAIL_RIGHT, isNowFirst ? "rounded-b-lg" : "rounded-t-lg border-b", "bg-card px-3 py-2.5 md:max-xl:rounded-b-lg rail:!rounded-b-none")}>
			<header className="flex flex-wrap items-center gap-2">
				<Users className="size-4 text-slate-600" />
				<h2 className="text-sm font-semibold">
					在場人員 <span className="text-sm font-normal text-slate-600 rail:hidden">Presence</span>
				</h2>
				<Badge variant="secondary">{presenceUpdatedAt ? participants.length : "—"}</Badge>
				{allMicsUnreported && (
					<span className="order-last flex basis-full items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 text-sm font-medium text-amber-900 xl:py-0.5 rail:ml-auto rail:basis-auto">
						<CircleHelp className="size-4" aria-hidden="true" />
						{UNREPORTED_MIC_LABEL}
						<span className="-ml-1">，請口頭確認</span>
					</span>
				)}
				{presenceUpdatedAt && <SyncNote updatedAt={presenceUpdatedAt} live={presenceConnected} />}
			</header>
			{participantRoleError && <ErrorNotice detail={participantRoleError}>角色更新失敗，請重試。</ErrorNotice>}
			{participants.length ? (
				<div className="mt-1 grid grid-cols-1 divide-y">
					{participants.map(participant => {
						const participantRole = normalizeParticipantRole(participant.participant_role);
						const name = getParticipantLabel(participant.id);
						const { Icon: MicIcon, text: microphone, className: microphoneClassName } = describeMicrophone(participant);
						return (
							<div
								key={participant.id}
								className={cn(
									"flex items-center gap-1.5 py-0.5 text-sm",
									!allMicsUnreported && "grid grid-cols-[minmax(0,1fr)_auto] gap-y-0 py-1 [&_select]:col-start-2 [&_select]:row-span-2 [&_select]:row-start-1"
								)}
							>
								<p className="flex min-w-0 flex-1 items-center gap-1 font-semibold" title={name}>
									<span className="truncate">{name}</span>
									<span className="shrink-0 font-normal text-slate-600">#{participant.id}</span>
								</p>
								{!allMicsUnreported && (
									<span className={cn("flex items-center gap-1", microphoneClassName)}>
										<MicIcon className="size-4" aria-hidden="true" />
										{microphone}
									</span>
								)}
								<select
									aria-label={`${name} 的角色`}
									className={cn("h-9 rounded-md border border-input px-1.5 text-sm font-medium", PARTICIPANT_ROLE_SEGMENT_CLASSES[participantRole])}
									value={participantRole}
									onChange={e => {
										const role = e.target.value as ParticipantRole;
										// Only ask when the change cuts off someone who is being recorded.
										if (isAudioTranscriptionRole(participantRole) && !isAudioTranscriptionRole(role)) requestSwitch({ participant, role });
										else void setParticipantRole(participant, role);
									}}
									disabled={roleUpdatingParticipantId !== null || !presenceConnected}
								>
									{PARTICIPANT_ROLE_OPTIONS.map(role => (
										<option key={role} value={role}>
											{PARTICIPANT_ROLE_LABELS[role]}
										</option>
									))}
								</select>
							</div>
						);
					})}
				</div>
			) : (
				<p className="mt-2 text-sm text-slate-600">{presenceUpdatedAt ? "目前沒有人在線上" : "—"}</p>
			)}
			{participants.some(person => ["test", "facilitator"].includes(person.participant_role)) && <p className="text-sm text-amber-900">Test、Facilitator 為非實驗角色。</p>}
			{participants.some(person => latestTranscripts[person.id]) && (
				<details className="mt-1 text-sm" open={isLatestOpen} onToggle={event => setIsLatestOpen(event.currentTarget.open)}>
					<summary className="cursor-pointer font-medium">每人最新逐字稿</summary>
					{participants.map(participant => {
						const latestTranscript = latestTranscripts[participant.id];
						return (
							latestTranscript && (
								<div key={participant.id} className="mt-1 rounded-md bg-muted px-2 py-1.5 text-sm leading-5">
									<div className="mb-1 flex items-center justify-between gap-2 text-muted-foreground">
										<div className="flex min-w-0 items-center gap-1.5">
											<strong className="truncate">{getParticipantLabel(participant.id)}</strong>
											<span className="shrink-0">{latestTranscript.scope === "private" ? "悄悄話" : latestTranscript.scope === "public" ? "公開發言" : latestTranscript.scope}</span>
											<Badge variant="outline" className={cn("px-1.5 py-0 text-sm", LATEST_TRANSCRIPT_STATUS_CLASSES[latestTranscript.ideaBlockStatus])}>
												{LATEST_TRANSCRIPT_STATUS_LABELS[latestTranscript.ideaBlockStatus]}
											</Badge>
										</div>
										<span className="shrink-0">{latestTranscript.receivedAt}</span>
									</div>
									<p className="line-clamp-3 whitespace-pre-wrap break-words text-foreground">{latestTranscript.text}</p>
								</div>
							)
						);
					})}
				</details>
			)}
		</section>
	);
	const nowCard = (
		<section
			ref={nowPanel}
			tabIndex={-1}
			aria-label="Public NOW"
			data-section-label="目前討論"
			className={cn(RAIL_LEFT, isNowFirst ? "rounded-t-lg border-b" : "rounded-b-lg", "md:max-xl:rounded-t-lg rail:!rounded-t-none bg-card px-3 py-2.5 text-card-foreground short:py-1")}
		>
			<header className="mb-1 flex flex-wrap items-center gap-2 short:mb-0">
				<Crosshair className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
				<h2 className="text-sm font-semibold">
					目前討論 <span className="text-sm font-normal text-slate-600">Public NOW</span>
				</h2>
				{publicNowDiagnostics.receivedAtMs !== null && <SyncNote updatedAt={publicNowDiagnostics.receivedAtMs} live={nowLive} />}
				<Button type="button" size="sm" className="ml-auto text-sm" variant="outline" onClick={clearPublicNowTargets} disabled={isSettingPublicNow || !nowLive || publicNowTargetCount === 0}>
					清除 NOW
				</Button>
			</header>
			<div className="grid gap-1">
				{publicNowDiagnostics.receivedAtMs !== null && (
					<p className="text-sm leading-5 text-slate-600">
						{publicNowTargetCount === 0 && (
							<>
								<strong>{publicNowLabel}</strong> ·{" "}
							</>
						)}
						選擇項目，在參與者筆記標示相關想法。
					</p>
				)}
				{publicNowDiagnostics.receivedAtMs === null ? (
					<p className="text-sm text-slate-600">—</p>
				) : publicNowTargetCount === 0 ? null : (
					<div className="flex items-start justify-between gap-2 rounded-md bg-muted/60 px-2.5 py-1 text-sm short:py-0.5">
						<div className="min-w-0">
							<div className="flex flex-wrap items-baseline gap-x-2">
								<div className="whitespace-normal break-words font-medium leading-5">{publicNowLabel}</div>
								<div className={cn("text-sm leading-5", isPublicNowStateStale ? "text-amber-800" : "text-muted-foreground")}>
									{publicNowDeliveredCount ? `已傳送至 ${publicNowDeliveredCount} 份筆記` : "尚未傳送"}
									{publicNowLatencyParts.length > 0 && <> · {publicNowLatencyParts[0]}</>}
								</div>
							</div>
							<div className="text-sm leading-5 text-muted-foreground">
								{[publicNowMatchCount ? `標示 ${publicNowMatchCount} 則相關想法` : "目前沒有相關想法", publicNowSourceLabel, ...publicNowLatencyParts.slice(1), ...publicNowScaleParts].join(" · ")}
							</div>
						</div>
						{(!nowLive || isPublicNowStateStale) && (
							<Badge
								variant="outline"
								className={cn("shrink-0 font-normal", "border-amber-300 bg-amber-50 text-amber-900")}
								title={`超過 ${formatPublicNowLatency(PUBLIC_NOW_STALE_BUDGET_MS)} 未更新即標示過期`}
							>
								{publicNowStatusLabel}
							</Badge>
						)}
					</div>
				)}
				{publicNowDiagnostics.receivedAtMs === null ? null : publicNowTargets.length > 0 ? (
					<div className="flex flex-wrap gap-1">
						{publicNowTargets.slice(0, showAllNow ? undefined : COLLAPSED_NOW_TARGET_COUNT).map(target => {
							const isSelected = target.kind === "component" ? publicNowComponentIds.includes(target.id) : publicNowTaskItemIds.includes(target.taskItemId);
							return (
								<Button
									key={`${target.kind}-${target.id}`}
									type="button"
									size="sm"
									variant={isSelected ? "current" : "outline"}
									className="relative h-auto min-h-8 max-w-full whitespace-normal break-words px-1.5 py-1 text-center text-sm font-medium leading-5"
									aria-pressed={isSelected}
									onClick={() => selectPublicNowTarget(target)}
									disabled={isSettingPublicNow || !nowLive}
									title={target.title}
								>
									{/* In the corner, so that selecting an item never makes the row wrap. */}
									{isSelected && <Check className="absolute -right-1 -top-1 size-3.5 rounded-full bg-primary p-0.5 text-primary-foreground" strokeWidth={4} aria-hidden="true" />}
									<span className="whitespace-normal break-words text-left">{target.label}</span>
								</Button>
							);
						})}
						{publicNowTargets.length > COLLAPSED_NOW_TARGET_COUNT && (
							<Button
								size="sm"
								className="ml-auto px-1.5 text-sm"
								variant="outline"
								disabled={isSettingPublicNow || !nowLive}
								title={`共 ${publicNowTargets.length} 個項目`}
								aria-expanded={showAllNow}
								onClick={() => setShowAllNow(value => !value)}
							>
								{showAllNow ? (
									"收合"
								) : (
									<>
										顯示全部<span className="sr-only">（{publicNowTargets.length}）</span>
									</>
								)}
							</Button>
						)}
					</div>
				) : (
					<p className="rounded-md border border-dashed bg-background p-3 text-sm leading-5 text-muted-foreground">
						{taskConfigStatus !== "ready" ? "連線後顯示" : "這項任務沒有可手動指定的討論項目。"}
					</p>
				)}
				{isSettingPublicNow && (
					<p role="status" className="text-sm">
						正在更新…
					</p>
				)}
				{publicNowError && <ErrorNotice detail={publicNowError}>無法確認 NOW 項目，請重試。</ErrorNotice>}
			</div>
		</section>
	);

	return (
		<main
			className="flex h-dvh min-h-0 flex-col bg-slate-100 max-sm:min-h-[30rem] max-md:pb-[calc(49px+max(0.25rem,env(safe-area-inset-bottom)))] text-foreground [overflow-wrap:anywhere] [--muted-foreground:215_20%_37%] [--destructive:0_72%_39%] touch:[&_button]:min-h-11 [&_.text-xs]:text-sm [&_button]:min-h-8 [&_select:disabled]:opacity-50 max-xl:[&_button]:min-h-11 max-xl:[&_input]:min-h-11 max-xl:[&_input]:text-base max-xl:[&_textarea]:text-base max-xl:[&_select]:min-h-11 max-xl:[&_summary]:min-h-11 max-xl:[&_summary]:leading-[44px] motion-reduce:[&_*]:transition-none [&_:focus-visible]:outline [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-[-2px] [&_:focus-visible]:outline-sky-700"
			style={adminLayoutStyle}
		>
			<dialog
				ref={confirmation}
				onClose={event => {
					// A previous dialog's close event can arrive after a quick reopen.
					if (!event.currentTarget.open) setPendingSwitch(null);
				}}
				aria-labelledby="switch-title"
				aria-describedby="switch-effect"
				className="m-auto w-[min(24rem,92vw)] rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-slate-950/40"
			>
				<h2 id="switch-title" className="text-lg font-semibold">
					{switchTitle}？
				</h2>
				<p id="switch-effect" className="mt-2 text-sm leading-6 text-slate-700">
					{pendingSwitch &&
						("role" in pendingSwitch
							? `${getParticipantLabel(pendingSwitch.participant.id)} 的麥克風會停止收音，也不再產生逐字稿。`
							: "countdown" in pendingSwitch
								? "目前的倒數將停止，所有參與者的計時器會一起更新。"
								: "phase" in pendingSwitch
									? "所有參與者會同時切換階段。"
									: pendingSwitch.condition === "experimental"
										? "所有參與者將改用實驗組條件，在適用階段顯示相似提示。"
										: "所有參與者將改用對照組條件，停用相似提示。")}
				</p>
				<div className="mt-5 flex justify-end gap-2">
					<Button variant="outline" onClick={() => confirmation.current?.close()}>
						取消
					</Button>
					<Button disabled={!canConfirmSwitch} onClick={confirmSwitch}>
						確認{pendingSwitch && "role" in pendingSwitch ? "變更" : timerChange === null ? "切換" : timerAction}
					</Button>
				</div>
			</dialog>
			{resizeCursor && <div className="fixed inset-0 z-50 touch-none select-none" style={{ cursor: resizeCursor }} />}

			<header className="flex max-md:px-2 max-md:py-0 max-md:gap-x-1 max-md:gap-y-0 md:max-xl:grid md:max-xl:grid-cols-[minmax(0,1fr)_20rem] shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b bg-card px-3 py-2 sm:px-4 xl:gap-6 xl:py-3 short:gap-x-2 short:gap-y-0 short:px-2 short:py-0 rail:grid-cols-[minmax(0,1fr)_auto_minmax(0,8.5rem)_12rem]">
				<div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:flex-1 max-md:gap-1.5">
					<h1 className="flex min-w-0 items-baseline text-sm font-semibold max-md:tracking-tight md:text-base xl:text-lg short:!text-[13px]" title={roomName}>
						<span className="mr-2 shrink-0 text-sm font-medium text-slate-600 max-md:hidden short:hidden">Admin</span>
						<button
							type="button"
							popoverTarget="admin-room"
							className="flex min-w-0 items-center text-left underline decoration-dotted decoration-slate-400 underline-offset-4"
							aria-label={`顯示完整會議名稱 ${roomName}`}
						>
							{/* Sessions share their beginning, so the end must stay readable. */}
							<span className="truncate">{roomNameStart}</span>
							{roomNameEnd && <span className="shrink-0">{roomNameEnd}</span>}
						</button>
					</h1>
					<div id="admin-room" popover="auto" className="m-auto w-[min(90vw,32rem)] rounded-lg border bg-card p-4 shadow-lg backdrop:bg-black/20">
						<div className="mb-2 flex items-center justify-between text-sm font-semibold">
							會議名稱
							<Button variant="ghost" size="icon" popoverTarget="admin-room" popoverTargetAction="hide" aria-label="關閉">
								<X className="size-4" />
							</Button>
						</div>
						<p className="select-all break-all rounded border bg-muted p-3" tabIndex={0}>
							{roomName}
						</p>
					</div>
					<span className="rail:sr-only flex shrink-0 items-center gap-1 text-sm font-medium max-md:ml-auto max-md:text-[13px]" role="status" aria-label="在場人員摘要">
						<Users className="size-4 max-md:hidden rail:hidden" />
						{presenceUpdatedAt ? `${presenceConnected ? "" : "上次 "}${participants.length} 人` : "— 人"}
					</span>

					<span
						role="status"
						className={cn(
							"inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-sm font-medium max-md:py-0.5 max-md:px-1.5 short:p-0",
							connected ? "bg-emerald-50 text-emerald-900" : "bg-amber-100 text-amber-950"
						)}
					>
						<span className={cn("size-2 rounded-full", connected ? "bg-emerald-600" : "bg-amber-700")} />
						<span>{connected ? "已連線" : !interrupted ? "同步中" : !adminConnected && !boardConnected && !presenceConnected ? "未連線" : "部分中斷"}</span>
					</span>
				</div>
				<div className="flex items-center justify-between gap-2 text-sm max-md:gap-1 max-md:text-[13px] max-md:[&_svg]:hidden md:w-auto md:gap-4 xl:text-xl short:!gap-1 short:!text-[13px] rail:[&_svg]:hidden">
					<span className="flex min-w-0 items-center gap-2 font-semibold">
						<Milestone className="size-4 shrink-0 text-slate-600" />
						{currentPhase ? getSessionPhaseLabel(currentPhase, taskPhases) : <span className="text-slate-600 font-normal">會議階段 —</span>}
					</span>
					<span className="flex items-center gap-2 rounded-md bg-muted px-2 py-1 xl:px-3 xl:text-2xl xl:leading-8">
						<Clock className="size-4" />
						<Countdown seconds={timerSeconds} isKnown={phaseUpdatedAt !== null} />
					</span>
					<span className={cn("hidden md:inline shrink-0 text-sm font-medium rail:text-[13px]", shownView === "controls" && "rail:md:hidden")}>{conditionName}</span>
				</div>
				<Button
					variant="outline"
					aria-label="跳至 Public NOW"
					aria-describedby="now-summary"
					className="min-w-0 max-md:flex-1 gap-2 px-2 max-md:gap-1 max-md:border-0 max-[360px]:[&_svg]:hidden max-md:bg-slate-100 max-md:shadow-none max-md:px-1.5 md:w-auto xl:max-w-[28rem] text-sm"
					onClick={() => {
						if (!isSplit) setView("controls");
						requestAnimationFrame(() => {
							nowPanel.current?.focus({ preventScroll: true });
							nowPanel.current?.scrollIntoView({ block: "start" });
						});
					}}
				>
					<span className="shrink-0">
						<span className="max-[375px]:sr-only rail:sr-only">Public </span>NOW
					</span>
					<span id="now-summary" className="flex min-w-0 flex-1 items-center gap-2 max-md:gap-1">
						{publicNowDiagnostics.receivedAtMs === null ? (
							<span className="text-slate-600">—</span>
						) : (
							<>
								<span className="min-w-0 truncate font-semibold" title={publicNowLabel}>
									{publicNowLabel}
								</span>
								<span className={cn("md:ml-auto shrink-0 max-md:order-first", !nowLive || isPublicNowStateStale ? "text-amber-900" : "text-slate-600")}>
									{(!nowLive || isPublicNowStateStale) && (
										<>
											{nowLive ? "過期" : "上次"}
											<span className={cn("rail:md:hidden", !publicNowDeliveredCount && publicNowTargetCount === 0 && "md:hidden")}>{" · "}</span>
										</>
									)}
									{!!publicNowDeliveredCount && nowLive && <Check className="size-3.5 !inline md:!hidden" aria-hidden="true" />}
									<span className="max-md:sr-only rail:sr-only">{publicNowDeliveredCount ? `已傳送 ${publicNowDeliveredCount} 份` : publicNowTargetCount > 0 ? "尚未傳送" : ""}</span>
								</span>
							</>
						)}
					</span>
					<ArrowRight className="size-4 shrink-0 rail:hidden" />
				</Button>
				<nav
					className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted p-1 max-md:grid-cols-[auto_1fr_1fr_1fr] max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:rounded-none max-md:border-t max-md:bg-muted max-md:px-1.5 max-md:pt-1 max-md:pb-[max(0.25rem,env(safe-area-inset-bottom))] md:w-80 xl:hidden short:p-0 short:text-[13px] split:grid-cols-2 rail:w-auto rail:md:!grid-cols-[auto_auto_auto] rail:md:[&_button]:px-2"
					aria-label="管理頁面"
					data-fixed-nav
				>
					<span className="self-center border-r px-2 text-[13px] font-medium text-slate-600 md:hidden">{conditionName || "—"}</span>
					{(
						[
							["controls", "控制"],
							["ideas", "想法"],
							["records", "會議紀錄"]
						] as const
					).map(([id, label]) => (
						<Button
							key={id}
							data-admin-view={id}
							aria-pressed={shownView === id}
							className={cn("gap-1 px-1 text-sm max-[360px]:[&_svg]:hidden rail:[&_svg]:hidden", id === "controls" && "split:hidden")}
							variant={shownView === id ? "tab" : "ghost"}
							onClick={() => setView(id)}
						>
							{id === "controls" ? <SlidersHorizontal className="size-4" /> : id === "ideas" ? <Lightbulb className="size-4" /> : <ClipboardList className="size-4" />}
							{label}

							{id === "records" && unreadIndicator}
						</Button>
					))}
				</nav>
			</header>
			{/* Floats over the header so that a result never moves the controls being used. */}
			<div className="pointer-events-none fixed left-1/2 top-1 z-50 flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-col items-center gap-1">
				{commandError && (
					<div role="alert" className="pointer-events-auto flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 pl-3 text-sm font-medium text-red-900 shadow-md">
						<AlertCircle className="size-4 shrink-0" aria-hidden="true" />
						{commandError}
						<Button variant="ghost" size="icon" aria-label="關閉操作錯誤" onClick={() => setCommandError("")}>
							<X className="size-4" />
						</Button>
					</div>
				)}
				<p role="status" className="whitespace-nowrap rounded-full border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-medium text-emerald-900 shadow-md empty:opacity-0">
					{commandStatus}
				</p>
			</div>
			{outage && (
				<div role="alert" className="mx-2 mt-1 flex shrink-0 items-center gap-2 rounded-md border border-destructive/40 bg-red-50 px-2 py-1 text-sm text-destructive">
					<AlertCircle className="size-4 shrink-0" aria-hidden="true" />
					<div className="min-w-0 flex-1">
						<p className="font-medium leading-6 [word-break:keep-all]">
							{interrupted ? (
								<>
									<span className="inline-block">連線中斷，{!adminConnected ? "控制已暫停" : "部分同步已暫停"}，</span>
									<span className="inline-block">{retrying ? "正在自動重新連線" : "請手動重試"}</span>
								</>
							) : (
								"部分資料載入失敗，請重試"
							)}
						</p>
						<details>
							<summary className="w-fit cursor-pointer list-none text-sm underline underline-offset-4 !leading-6 !min-h-6 [&::-webkit-details-marker]:hidden">技術細節</summary>
							<p className="text-sm text-slate-700">
								已暫停{paused}。{!adminConnected && <SyncNote updatedAt={phaseUpdatedAt} live={false} />}
								{Object.entries(historyStatus).some(([k, v]) => k !== "chat-messages" && v.failed) && "紀錄每 5 秒重試。"}
							</p>
						</details>
					</div>
					<Button size="sm" variant="outline" className="shrink-0 text-sm text-foreground" onClick={retry}>
						重試
					</Button>
				</div>
			)}
			<div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-6 p-2 md:p-4 short:!p-1 split:grid-cols-[22.5rem_minmax(0,1fr)] split:gap-3 split:p-3 xl:grid-cols-[var(--admin-left-sidebar-width)_minmax(0,1fr)_var(--admin-right-sidebar-width)]">
				<aside aria-label="會議控制" className={cn("relative flex min-h-0 min-w-0 flex-col", view !== "controls" && !isSplit && "max-xl:hidden")}>
					<button
						type="button"
						className="absolute -right-6 top-1/2 z-10 hidden h-24 w-6 -translate-y-1/2 cursor-col-resize touch-none rounded-md after:mx-auto after:block after:h-16 after:w-1.5 after:rounded-full after:bg-slate-300 hover:after:bg-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:block"
						aria-label="調整左側 Admin 欄寬"
						aria-orientation="vertical"
						aria-valuemax={clampAdminLeftSidebarWidth(Infinity, rightSidebarWidth)}
						aria-valuemin={MIN_ADMIN_LEFT_SIDEBAR_WIDTH}
						aria-valuenow={leftSidebarWidth}
						role="separator"
						onPointerDown={handleLeftSidebarResizeStart}
						onKeyDown={handleLeftSidebarResizeKeyDown}
					/>

					<div
						ref={controlsScrollRef}
						className="relative scroll-fade grid min-h-0 flex-1 grid-cols-1 content-start items-start overflow-y-auto split:grid-cols-1 md:max-xl:grid-cols-2 md:max-xl:gap-x-2 rail:!block xl:scroll-pt-64"
					>
						{/* Phones held sideways: what the host does stands on the left, who is there on the right. */}
						<div className="contents md:max-xl:grid split:contents rail:!contents">
							<section
								className={cn(
									RAIL_LEFT,
									"mb-1 grid gap-1.5 rounded-lg border border-slate-300 bg-card px-3 py-2 shadow-sm xl:mb-2 xl:py-2.5 rail:mb-0 rail:rounded-b-none rail:border-0 rail:border-b rail:shadow-none xl:sticky xl:top-0 xl:z-10 short:!static"
								)}
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<h2 className="flex items-center gap-2 text-sm font-semibold">
										<Milestone className="size-4 text-slate-600" />
										會議階段
									</h2>
									<SyncNote updatedAt={phaseUpdatedAt} live={adminConnected} />
								</div>
								<div className={cn("grid gap-1.5", taskPhases.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
									{taskPhases.map(phase => (
										<Button
											key={phase.id}
											type="button"
											variant={currentPhase === phase.id ? "current" : "outline"}
											className={cn("h-auto min-h-9 touch:min-h-11 min-w-0 whitespace-normal px-1 py-1 text-center leading-5", taskPhases.length === 4 && "xl:py-2")}
											title={phase.label}
											aria-label={phase.label}
											aria-pressed={currentPhase === phase.id}
											disabled={!adminConnected}
											onClick={() => requestSwitch({ phase: phase.id })}
										>
											<span>
												{currentPhase === phase.id && <Check className="mr-1 inline size-4 align-[-3px]" aria-hidden="true" />}
												{PHASE_NAMES[phase.id]}
												<span className={cn("block text-sm font-normal max-[360px]:text-[13px] max-[360px]:text-balance", taskPhases.length === 4 && "xl:ml-1 xl:inline")}>{phase.label}</span>
											</span>
										</Button>
									))}
								</div>
								<div className="grid gap-1 border-t pt-1">
									<div className="flex min-h-7 flex-wrap items-center justify-between gap-1 text-sm">
										<label htmlFor="countdown-duration" className="font-semibold">
											新的倒數（分鐘）
										</label>
									</div>
									{adminConnected && timerSeconds === 0 && <p className="text-sm text-slate-700">可依討論進度切換階段。</p>}
									<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-2">
										<input
											id="countdown-duration"
											className="min-w-0 rounded-md border border-input bg-background px-3 text-sm"
											inputMode="decimal"
											type="text"
											value={countdownDurationMinutes}
											onChange={e => setCountdownDurationMinutes(e.target.value)}
										/>
										<Button
											variant={running ? "outline" : "default"}
											className="h-auto min-h-9 whitespace-normal px-2"
											disabled={!adminConnected}
											onClick={() => changeTimer(countdownDurationMinutes)}
										>
											{running ? "重設為" : "開始"} {formatDurationLabel(countdownDurationMinutes)}
										</Button>
										<Button disabled={!adminConnected || timerSeconds === null} variant="outline" onClick={() => changeTimer("")}>
											清除
										</Button>
									</div>
								</div>
							</section>
							{isNowFirst ? nowCard : presenceCard}
						</div>
						<div className="contents md:max-xl:grid split:contents rail:!contents">
							{isNowFirst ? presenceCard : nowCard}
							<section data-section-label="提示條件" className={cn(RAIL_RIGHT, "rail:mt-0 mt-2 grid gap-2 rounded-t-lg rail:rounded-t-none bg-slate-50 px-3 py-2.5")}>
								<div className="grid gap-1.5">
									<div className="flex flex-wrap items-center gap-x-2 gap-y-1 [&>*]:whitespace-nowrap">
										<h2 className="flex items-center gap-2 text-sm font-semibold">
											<Lightbulb className="size-4 text-slate-600" />
											提示條件
											{!isConditionOpen && cueCondition && <span className="font-normal">{conditionName}</span>}
										</h2>
										<span
											className={cn(
												"text-sm text-slate-600",
												hasSessionStarted && isExperimentalCondition && !isSimilarityCueActive ? "order-last basis-full" : "ml-auto max-[350px]:order-last max-[350px]:basis-full"
											)}
										>
											{!phaseUpdatedAt ? (
												"—"
											) : !adminConnected ? (
												<SyncNote updatedAt={phaseUpdatedAt} live={false} />
											) : !cueCondition ? (
												"—"
											) : !isExperimentalCondition ? (
												"此組不顯示提示"
											) : isSimilarityCueActive ? (
												"正在顯示提示"
											) : (
												"Public Phase 起才會顯示提示"
											)}
										</span>
										{hasSessionStarted && (
											<Button
												size="sm"
												variant="outline"
												className={cn("text-sm", isExperimentalCondition && !isSimilarityCueActive ? "ml-auto" : "max-[350px]:ml-auto")}
												aria-expanded={isConditionOpen}
												aria-label={isConditionOpen ? "收合提示條件" : "變更提示條件"}
												onClick={() => setConditionChoice(!isConditionOpen)}
											>
												{isConditionOpen ? "收合" : "變更"}
											</Button>
										)}
									</div>
									{isConditionOpen && (
										<div className="grid grid-cols-2 gap-2">
											{(["experimental", "control"] as const).map(condition => (
												<Button
													key={condition}
													disabled={!adminConnected}
													aria-pressed={cueCondition === condition}
													variant={cueCondition === condition ? "current" : "outline"}
													onClick={() => requestSwitch({ condition })}
												>
													{cueCondition === condition && <Check className="mr-1 size-4" aria-hidden="true" />}
													{condition === "experimental" ? "實驗組" : "對照組"}
												</Button>
											))}
										</div>
									)}
								</div>
							</section>
							<section data-section-label="匯出" className={cn(RAIL_RIGHT, "grid gap-2 border-t bg-slate-50 px-3 py-2.5")}>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<span className="text-sm text-slate-600">任務資料包 · ZIP</span>
									<Button
										variant="outline"
										className="gap-2 font-normal"
										title={conditionName ? `${conditionName}的任務資料包` : undefined}
										onClick={() => void downloadTaskPackage()}
										disabled={isExportingTaskPackage || !cueCondition}
									>
										<Download className="size-4" />
										{isExportingTaskPackage ? (
											"匯出中…"
										) : (
											<>
												匯出 <span className="text-sm font-normal text-slate-600">Export</span>
											</>
										)}
									</Button>
								</div>
								{lastTaskPackageDownloadedAt && (
									<p role="status" className="text-sm text-slate-600">
										上次匯出 {lastTaskPackageDownloadedAt}
									</p>
								)}
								{taskPackageError && <ErrorNotice detail={taskPackageError}>匯出失敗。</ErrorNotice>}
							</section>
							<details className={cn(RAIL_RIGHT, "rounded-b-lg border-t bg-slate-50 px-3 py-2 text-sm xl:py-1.5")}>
								<summary className="cursor-pointer text-slate-600">連線與同步</summary>
								<div className="mt-2 grid gap-2">
									<p className="text-sm text-slate-600">
										{roomName} · <span title={adminClientId}>{ADMIN_PARTICIPANT_ID}</span>
									</p>
									<div className="flex flex-wrap justify-between gap-2">
										{(
											[
												["想法", boardConnected],
												["管理", adminConnected],
												["Presence", presenceConnected]
											] as const
										).map(([name, online]) => (
											<div className="grid justify-items-start gap-1 text-sm" key={name}>
												{name}
												<ConnectionBadge connected={online} />
											</div>
										))}
									</div>
									<dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3">
										{(
											[
												["參與分析", presenceUpdatedAt ? analysisParticipantCount : "—"],
												["參與排序", presenceUpdatedAt ? adminRankingParticipantCount : "—"],
												["語音辨識開啟", presenceUpdatedAt ? transcriptionEnabledCount : "—"],
												["不參與排序", presenceUpdatedAt ? nonRankingParticipantCount : "—"],
												["逐字稿", transcriptHistory?.updatedAt ? transcripts.length : "—"],
												["Idea Blocks", ideas?.updatedAt ? ideaBlocks.length : "—"]
											] as const
										).map(([label, count]) => (
											<div className="flex justify-between gap-1" key={label}>
												<dt className="text-slate-600">{label}</dt>
												<dd>{count}</dd>
											</div>
										))}
									</dl>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<span className="text-sm text-slate-600">上次同步 {ideas?.updatedAt ? new Date(ideas.updatedAt).toLocaleTimeString("zh-TW") : "—"}</span>
										<Button variant="outline" size="sm" className="gap-2 text-sm" onClick={() => void loadAdminApiData()} disabled={isApiLoading}>
											<RefreshCw className={cn("size-3.5", isApiLoading && "motion-safe:animate-spin")} />
											重新同步
										</Button>
									</div>
								</div>
							</details>
						</div>
					</div>
					<SectionsBelowHint key={String(isNowFirst)} containerRef={controlsScrollRef} className="short:h-5 short:text-xs short:leading-5" />
				</aside>

				<section
					className={cn(
						"max-md:scroll-fade max-md:scroll-pt-28 flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-lg border bg-card md:max-xl:grid-cols-[22rem_minmax(0,1fr)] md:max-xl:grid-rows-1",
						shownView === "ideas" ? "md:max-xl:grid split:flex" : "max-xl:hidden"
					)}
				>
					<div className="max-md:contents grid grid-cols-1 auto-rows-max content-start shrink-0 gap-3 border-b p-3 md:max-xl:pb-5 md:max-xl:scroll-fade md:max-xl:overflow-y-auto md:max-xl:border-b-0 md:max-xl:border-r split:overflow-visible split:border-b split:border-r-0 split:pb-3 split:[mask-image:none]">
						<header className="flex items-center gap-2 max-md:px-2 max-md:pt-1">
							<Lightbulb className="size-4 text-slate-600" />
							<h2 className="text-base font-semibold">
								想法 <span className="text-sm font-normal text-slate-600">Idea Blocks</span>
							</h2>
							<Badge variant="secondary">{ideas?.updatedAt ? filteredIdeaBlocks.length : "—"}</Badge>
							<SyncNote updatedAt={ideas?.updatedAt ?? null} live={!ideas?.failed && adminConnected} />
							{filtered && (
								<Button className="ml-auto text-sm" variant="ghost" size="sm" onClick={resetFilters}>
									清除篩選
								</Button>
							)}
						</header>
						{ideas?.updatedAt && historyStatus.similarities?.failed && <p className="text-sm text-slate-600">提示紀錄未同步</p>}
						<div className="grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] max-md:p-2 gap-2">
							<div className="relative">
								<Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
								<input
									value={query}
									onChange={event => setQuery(event.target.value)}
									type="search"
									aria-label="搜尋逐字稿與想法"
									placeholder="想法或逐字稿"
									className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus:border-ring"
								/>
							</div>
							<select
								aria-label="依參與者篩選"
								className="min-w-0 rounded-md border border-input bg-background px-2 text-sm"
								value={selectedUserId}
								onChange={e => setSelectedUserId(e.target.value === "all" ? "all" : Number(e.target.value))}
							>
								<option value="all">所有人</option>
								{participantFilterOptions.map(userId => (
									<option key={userId} value={userId}>
										{getParticipantLabel(userId)}
									</option>
								))}
							</select>
						</div>
						<div className="grid min-w-0 gap-2 border-y bg-slate-50 p-2 xl:-mx-3 xl:px-3 xl:-mb-3 max-md:sticky max-md:top-0 max-md:z-10 max-md:rounded-none max-md:border-x-0 max-md:bg-slate-50 max-md:px-2 max-md:py-1 max-md:gap-0">
							<div className="min-w-0 text-sm max-md:flex max-md:items-center max-md:gap-2 max-md:text-[13px]">
								<div className={cn("flex items-center gap-2 font-medium", selectedCueBlocks.length ? "max-md:order-last" : "max-md:shrink-0")}>
									<div className={cn("flex items-center gap-2", selectedCueBlocks.length && "max-md:sr-only")}>
										<Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
										<h3 className="font-semibold">手動提示</h3>
									</div>
									{selectedCueBlocks.length > 0 && (
										<Button size="sm" className="ml-auto gap-1 text-sm" variant="outline" onClick={() => setSelectedCueBlockIds([])} disabled={isCreatingManualCue}>
											<X className="size-3.5" />
											<span className="max-md:sr-only">清除選取</span>
										</Button>
									)}
								</div>
								<p className="mt-1 text-sm text-muted-foreground max-md:mt-0 max-md:flex-1 max-md:text-[13px] max-md:max-h-16 max-md:overflow-y-auto xl:max-h-24 xl:overflow-y-auto" aria-live="polite">
									{!adminConnected || !cueCondition ? null : !isExperimentalCondition ? (
										"對照組已停用相似提示。"
									) : selectedCueBlocks.length > 0 ? (
										<>
											{selectedCueBlocks.map((block, i) => (
												<span key={block.id} className="block">
													<strong className="text-foreground">
														{i ? "→ 對象" : "來源"} · {block.title || block.summary || "-"}
													</strong>{" "}
													{getParticipantLabel(block.user_id)} #{block.id}
												</span>
											))}
											{!selectedCueTargetBlocks.length && "→ 請選取相關想法"}
										</>
									) : (
										"先選來源，再選一則以上相關想法。"
									)}
								</p>
							</div>
							<div className={cn("flex min-w-0 flex-wrap items-center justify-between gap-2 max-md:gap-1", !selectedCueBlocks.length && "max-md:hidden")}>
								<div role="group" aria-label="手動提示的理由類型" className="inline-flex min-w-0 flex-wrap rounded-md border bg-muted p-0.5">
									{(["same", "different"] as const).map(reasonType => {
										const isSelected = !isCreatingManualCue && adminConnected && isExperimentalCondition && manualCueReasonType === reasonType;
										return (
											<button
												key={reasonType}
												type="button"
												aria-pressed={isSelected}
												className={cn(
													"min-h-11 whitespace-nowrap rounded px-2 max-xl:px-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
													isSelected ? "border border-primary bg-primary/10 font-semibold text-primary" : "text-muted-foreground hover:text-foreground"
												)}
												onClick={() => setManualCueReasonType(reasonType)}
												disabled={isCreatingManualCue || !adminConnected || !isExperimentalCondition}
											>
												{reasonType === "same" ? "相同理由" : "不同理由"} <span className="block text-sm font-normal">{MANUAL_CUE_REASON_LABELS[reasonType]}</span>
											</button>
										);
									})}
								</div>
								<Button
									type="button"
									size="sm"
									className="flex-1 gap-1 px-2 text-sm max-[360px]:[&_svg]:hidden short:[&_svg]:hidden sm:flex-none"
									onClick={() => void createManualCue()}
									disabled={manualCuePairCount === 0 || isCreatingManualCue || !adminConnected || !isExperimentalCondition}
								>
									<Link2 className="h-3.5 w-3.5" aria-hidden="true" />
									{isCreatingManualCue ? "傳送中…" : manualCuePairCount > 1 ? `送出 ${manualCuePairCount} 則提示` : "送出提示"}
								</Button>
							</div>
							{manualCueError && <ErrorNotice detail={manualCueError}>部分操作未完成，請核對歷程後再試。</ErrorNotice>}
						</div>
						{manualCueHistory.length > 0 && (
							<div className="grid min-w-0 gap-2 overflow-hidden rounded-md border bg-background px-3 py-2">
								<div className="flex items-center justify-between gap-2">
									<div className="flex items-center gap-2 text-sm font-medium">
										<Undo2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
										<span>手動提示歷程</span>
									</div>
									<Badge variant="outline">{manualCueHistory.length}</Badge>
								</div>
								<div className="scroll-fade grid max-h-44 min-w-0 gap-1.5 overflow-y-auto">
									{manualCueHistory.map(similarity => (
										<div key={similarity.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 overflow-hidden rounded-md bg-muted/70 px-2 py-1.5 text-sm">
											<div className="min-w-0 overflow-hidden">
												<div className="flex flex-wrap min-w-0 max-w-full items-center gap-2 font-medium">
													<span className="min-w-0">
														#{similarity.idea_block_id_1} ↔ #{similarity.idea_block_id_2}
													</span>
													<Badge variant="outline" className={cn("shrink-0 px-1.5 py-0 text-sm", SIMILARITY_REASON_TAG_CLASSES[similarity.is_same_reason ? "same" : "different"])}>
														{SIMILARITY_REASON_LABELS[similarity.is_same_reason ? "same" : "different"]}
													</Badge>
												</div>
												<div
													className="block max-w-full truncate text-muted-foreground"
													title={`${similarity.idea_block_1.summary || "Idea block"} / ${similarity.idea_block_2.summary || "Idea block"}`}
												>
													{similarity.idea_block_1.summary || "Idea block"} / {similarity.idea_block_2.summary || "Idea block"}
												</div>
											</div>
											<Button type="button" size="sm" variant="ghost" className="h-8 shrink-0 gap-1 px-2 text-sm" onClick={() => void undoManualCue(similarity)} disabled={undoingManualCueId !== null}>
												<Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
												{undoingManualCueId === similarity.id ? "撤銷中…" : "撤銷"}
											</Button>
										</div>
									))}
								</div>
							</div>
						)}
					</div>
					<div
						// Without cues to send there is nothing to focus inside, so the list itself has to be reachable to scroll it with the keyboard.
						tabIndex={isExperimentalCondition && adminConnected ? undefined : 0}
						role="group"
						aria-label="想法清單"
						className="min-w-0 shrink-0 p-3 max-md:p-2 max-md:[&_article]:p-2 md:scroll-fade md:pb-5 md:overflow-y-auto split:min-h-48 split:flex-1 xl:min-h-48 xl:flex-1"
					>
						{filteredIdeaBlocks.length > 0 ? (
							<div className="grid grid-cols-1 gap-3">
								{filteredIdeaBlocks.map(block => {
									const isSelectedForCue = selectedCueBlockIds.includes(block.id);
									const cueSelectionIndex = selectedCueBlockIds.indexOf(block.id);
									const isCueSourceBlock = cueSelectionIndex === 0;
									const similarityLinks = similarityLinksByBlockId.get(block.id) ?? [];
									const relatedBlockIds = similarityLinks.map(link => link.relatedBlockId);
									const validRelatedBlockIds = getValidIdeaBlockJumpTargetIds(ideaBlocks, relatedBlockIds);
									const isHighlightedAsJumpTarget = highlightedIdeaBlockIds.includes(block.id);
									return (
										<article
											key={block.id}
											ref={node => registerIdeaBlockRef(block.id, node)}
											className={cn(
												"scroll-mt-4 rounded-lg border bg-background p-3 max-md:[&_p]:leading-5 transition-colors transition-shadow",
												isSelectedForCue && "border-primary bg-primary/5",
												isHighlightedAsJumpTarget && "ring-2 ring-lime-500 ring-offset-2 ring-offset-background"
											)}
										>
											<div className="mb-2 max-md:mb-0 flex items-center justify-between gap-2">
												<div className="flex min-w-0 items-center gap-2">
													<Badge variant="outline" title={`Participant ID ${block.user_id}`}>
														{getParticipantLabel(block.user_id)}
													</Badge>
													<span className="truncate text-sm font-medium">想法 #{block.id}</span>
												</div>
												<div className="flex items-center gap-2">
													{!similarityLinks.length && !!block.similarity_id && <Badge variant="secondary">相關想法</Badge>}
													<Button
														type="button"
														size="sm"
														variant={isSelectedForCue ? "current" : "outline"}
														aria-pressed={isSelectedForCue}
														className="gap-1 text-sm"
														onClick={() => toggleCueBlockSelection(block.id)}
														disabled={isCreatingManualCue || !adminConnected || !isExperimentalCondition}
													>
														{isSelectedForCue && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
														{isCueSourceBlock ? "來源" : isSelectedForCue ? "對象" : "選取"}
													</Button>
												</div>
											</div>
											<p className="text-sm font-semibold leading-6">{block.title || block.summary || "-"}</p>
											{block.summary && block.summary !== block.title && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{block.summary}</p>}
											{similarityLinks.length > 0 && (
												<div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-1" aria-label={`想法 #${block.id} 的相關想法`}>
													{validRelatedBlockIds.length > 1 && (
														<Button variant="link" size="sm" className="gap-1 px-1 text-sm" onClick={() => jumpToIdeaBlocks(validRelatedBlockIds)}>
															<Link2 className="size-4" />
															查看全部（{validRelatedBlockIds.length}）
														</Button>
													)}
													{similarityLinks.map(link => {
														const linkKind: SimilarityReasonKind = link.isSameReason ? "same" : "different";
														const relatedBlock = ideaBlockById.get(link.relatedBlockId);
														const canJumpToRelatedBlock = isValidIdeaBlockJumpTarget(relatedBlock, link.relatedBlockId);
														const relatedParticipantLabel = relatedBlock ? getParticipantLabel(relatedBlock.user_id) : "參與者不明";
														return (
															<button
																key={link.id}
																type="button"
																className="inline-flex max-w-full items-center disabled:cursor-not-allowed disabled:opacity-50"
																title={canJumpToRelatedBlock ? `跳至想法 #${link.relatedBlockId} · ${link.relatedSummary}` : `目前無法查看想法 #${link.relatedBlockId}`}
																onClick={() => canJumpToRelatedBlock && jumpToIdeaBlocks([link.relatedBlockId])}
																disabled={!canJumpToRelatedBlock}
															>
																<span className={cn("inline-flex h-7 max-w-full items-center gap-1 rounded-md border px-2 text-sm font-semibold", SIMILARITY_REASON_TAG_CLASSES[linkKind])}>
																	<span className="shrink-0">
																		{link.isSameReason ? "相同理由" : "不同理由"} <span className="font-normal">{SIMILARITY_REASON_LABELS[linkKind]}</span>
																	</span>
																	<ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
																	<span className="shrink-0 font-mono">#{link.relatedBlockId}</span>
																	<span className="min-w-0 max-w-36 truncate font-medium">{relatedParticipantLabel}</span>
																</span>
															</button>
														);
													})}
												</div>
											)}
											{block.transcript && <p className="mt-3 whitespace-pre-wrap border-t pt-3 text-sm leading-5 text-muted-foreground">{block.transcript}</p>}
										</article>
									);
								})}
							</div>
						) : (
							<EmptyState
								title={!ideas?.updatedAt ? "連線後顯示" : filtered ? "找不到符合的想法" : "尚無想法"}
								detail={!ideas?.updatedAt ? "" : filtered ? "請更換關鍵字或清除篩選。" : "參與者發言並產生想法後，會自動顯示在這裡。"}
							/>
						)}
					</div>
				</section>

				<aside aria-label="排序與紀錄" className={cn("relative min-h-0 min-w-0", shownView !== "records" && "max-xl:hidden")}>
					<button
						type="button"
						className="absolute -left-6 top-1/2 z-10 hidden h-24 w-6 -translate-y-1/2 cursor-col-resize touch-none rounded-md after:mx-auto after:block after:h-16 after:w-1.5 after:rounded-full after:bg-slate-300 hover:after:bg-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:block"
						aria-label="調整右側 Admin 欄寬"
						aria-orientation="vertical"
						aria-valuemax={clampAdminRightSidebarWidth(Infinity, leftSidebarWidth)}
						aria-valuemin={MIN_ADMIN_RIGHT_SIDEBAR_WIDTH}
						aria-valuenow={rightSidebarWidth}
						role="separator"
						onPointerDown={handleRightSidebarResizeStart}
						onKeyDown={handleRightSidebarResizeKeyDown}
					/>
					<div className="flex h-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground">
						<header className="flex items-center justify-between gap-3 border-b p-3 max-md:p-1 short:p-0">
							<div className="grid w-full grid-cols-3 rounded-lg bg-muted p-1">
								<Button aria-pressed={activeTab === "ranking"} className="px-1" variant={activeTab === "ranking" ? "tab" : "ghost"} onClick={() => setActiveTab("ranking")}>
									排序
								</Button>
								<Button aria-pressed={activeTab === "transcript"} className="px-1" variant={activeTab === "transcript" ? "tab" : "ghost"} onClick={() => setActiveTab("transcript")}>
									逐字稿
								</Button>
								<Button aria-pressed={activeTab === "chat"} className="gap-1 px-1" variant={activeTab === "chat" ? "tab" : "ghost"} onClick={() => setActiveTab("chat")}>
									聊天室{unreadIndicator}
								</Button>
							</div>
						</header>

						<div key={activeTab} className="scroll-fade min-h-0 flex-1 overflow-y-auto p-3 max-md:p-2 max-[350px]:px-0.5 short:p-1 !pb-5">
							{activeTab === "ranking" && (
								<div className="grid min-w-0 grid-cols-1 gap-2 max-md:gap-1">
									<header className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<ClipboardList className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
											<h2 className="text-sm font-semibold">排序比較</h2>
										</div>
										{publicRankingSnapshot && (
											<div className="flex shrink-0 items-center gap-1.5">
												<Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-sm" onClick={() => void copyRankings()} aria-label="複製排序到剪貼簿">
													{rankingsCopied ? <Check className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
													<span role="status">{rankingsCopied ? "已複製" : "複製"}</span>
												</Button>
												<Button type="button" size="sm" variant="outline" className="h-8 gap-1 px-2 text-sm" onClick={downloadRankings} aria-label="下載排序 CSV 檔">
													<Download className="h-3.5 w-3.5" aria-hidden="true" />
													下載
												</Button>
											</div>
										)}
									</header>
									{publicRankingSnapshot ? (
										<>
											{rankingsCopyFailed && <ErrorNotice>無法存取剪貼簿，請改用下載按鈕儲存 CSV。</ErrorNotice>}
											<SyncNote updatedAt={rankingUpdatedAt ?? boardRankingAt} live={adminRankingState ? rankingLive : boardConnected} />
											<RankingViewport composite={compositeRanking} count={privateRankingColumns.length} colorFrom={PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD + 1}>
												<thead className="sticky top-0 z-20 bg-muted">
													<tr className="border-b bg-muted/60">
														<th className="sticky left-0 z-10 bg-muted px-1 py-2 font-semibold text-muted-foreground">#</th>
														<th className="sticky left-7 z-10 bg-muted px-2 py-2 font-semibold">
															<div className="flex min-w-0 items-center justify-between gap-2">
																<span className="truncate">Public</span>
																<span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-sm font-medium text-muted-foreground">r{publicRankingSnapshot.revision}</span>
															</div>
														</th>
														{privateRankingColumns.map(column => (
															<th key={column.key} title={column.label} aria-label={`${column.label} r${column.revision}`} className="px-1 py-1 text-center font-semibold">
																<div className="grid justify-items-center gap-0.5">
																	<span>{column.abbreviation}</span>
																	<span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-sm font-medium text-muted-foreground">r{column.revision}</span>
																</div>
															</th>
														))}
													</tr>
												</thead>
												<tbody>
													{rankingRowIndexes.map(rowIndex => (
														<tr key={rowIndex} className="border-b last:border-b-0">
															<td className="sticky left-0 z-10 whitespace-nowrap bg-background px-1 py-1 font-semibold text-muted-foreground">{rowIndex + 1}</td>
															<td className="sticky left-7 z-10 bg-background px-1 py-0.5 align-middle">
																<span className="block whitespace-normal px-1 py-0.5 font-medium leading-5 md:text-balance">
																	{rankingLabels[publicRankingItems[rowIndex]] || publicRankingItems[rowIndex] || "無資料"}
																</span>
															</td>
															{privateRankingColumns.map(column => {
																const publicItemId = publicRankingItems[rowIndex];
																const privateOnlyItemId = getAdminRankingPrivateOnlyItemId({ publicItemId, privateItems: column.items, rowIndex });
																const conflict = getRankConflict(publicItemId, rowIndex + 1, column.rankIndexById);
																const privateOnlyLabel = privateOnlyItemId ? (rankingLabels[privateOnlyItemId] ?? privateOnlyItemId) : null;
																return (
																	<td key={column.key} className="px-0.5 py-0.5 text-center align-middle">
																		{privateOnlyLabel ? (
																			<span className="block whitespace-normal rounded-md bg-muted px-2 py-1 text-left font-medium" title={privateOnlyLabel}>
																				{privateOnlyLabel}
																			</span>
																		) : (
																			<span
																				className={cn(
																					"inline-flex min-h-6 min-w-8 items-center justify-center rounded-md px-1 py-0 font-medium text-muted-foreground",
																					conflict?.isConflict && "ring-1 ring-muted-foreground/30"
																				)}
																				title={conflict ? `與 Public 排序差 ${conflict.amount} 位` : undefined}
																			>
																				{conflict && conflict.amount > 0 ? (
																					<span
																						className={cn(
																							"inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold",
																							conflict.isConflict && conflict.direction === "up" && "text-emerald-800",
																							conflict.isConflict && conflict.direction === "down" && "text-rose-700",
																							!conflict.isConflict && "text-muted-foreground"
																						)}
																						aria-label={`與 Public 排序差 ${conflict.amount} 位，Private 排序${conflict.direction === "up" ? "較前" : "較後"}`}
																					>
																						<span
																							className={cn(
																								"h-0 w-0 border-x-[4px] border-x-transparent",
																								conflict.direction === "up" && conflict.isConflict && "border-b-[7px] border-b-emerald-600",
																								conflict.direction === "down" && conflict.isConflict && "border-t-[7px] border-t-rose-600",
																								conflict.direction === "up" && !conflict.isConflict && "border-b-[7px] border-b-muted-foreground",
																								conflict.direction === "down" && !conflict.isConflict && "border-t-[7px] border-t-muted-foreground"
																							)}
																							aria-hidden="true"
																						/>
																						{conflict.amount}
																					</span>
																				) : (
																					<span className="text-muted-foreground whitespace-nowrap" aria-label={conflict ? "與 Public 相同" : undefined}>
																						{conflict ? "—" : "無資料"}
																					</span>
																				)}
																			</span>
																		)}
																	</td>
																);
															})}
														</tr>
													))}
												</tbody>
											</RankingViewport>
										</>
									) : (
										<EmptyState title="連線後顯示" detail="" />
									)}
								</div>
							)}

							{activeTab === "transcript" && (
								<div className="grid min-w-0 grid-cols-1 gap-3">
									<header className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
											<h2 className="text-sm font-semibold">逐字稿</h2>
										</div>
										<Badge variant="outline">{transcriptHistory?.updatedAt ? filteredTranscripts.length : "—"}</Badge>
										<SyncNote updatedAt={transcriptHistory?.updatedAt ?? null} live={!transcriptHistory?.failed && adminConnected} />
									</header>

									{filtered && (
										<div className="flex items-center justify-between gap-2 text-sm text-slate-600">
											<span>
												篩選中 · {selectedUserId === "all" ? "所有人" : getParticipantLabel(selectedUserId)} {query}
											</span>
											<Button className="shrink-0" size="sm" variant="outline" onClick={resetFilters}>
												清除篩選
											</Button>
										</div>
									)}
									{filteredTranscripts.length > 0 ? (
										<div className="grid gap-3">
											{filteredTranscripts.map(item => (
												<article key={item.id} className="rounded-lg border bg-background p-3 text-sm">
													<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
														<div className="flex items-center gap-2">
															<Badge variant="outline" title={`Participant ID ${item.user_id}`}>
																{getParticipantLabel(item.user_id)}
															</Badge>
															<span className="font-medium">#{item.id}</span>
														</div>
														<span className="text-sm text-muted-foreground">{formatApiTime(item.time_stamp)}</span>
													</div>
													<p className="whitespace-pre-wrap break-words leading-5">{item.transcript}</p>
												</article>
											))}
										</div>
									) : (
										<EmptyState
											title={!transcriptHistory?.updatedAt ? "連線後顯示" : filtered ? "找不到符合的逐字稿" : "尚無逐字稿"}
											detail={!transcriptHistory?.updatedAt ? "" : filtered ? "請更換關鍵字或清除篩選。" : "參與者發言後會自動顯示逐字稿。"}
										/>
									)}
								</div>
							)}

							{activeTab === "chat" && (
								<div ref={chatPanel} className="grid min-w-0 grid-cols-1 gap-3 [&_.text-xs_span]:text-sm">
									<header className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<MessageSquare className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
											<h2 className="text-sm font-semibold">聊天室</h2>
										</div>
										<Badge variant="outline">{chat?.updatedAt ? publicChatMessages.length : "—"}</Badge>
										<SyncNote updatedAt={chat?.updatedAt ?? null} live={!chatLoadFailed && adminConnected} />
									</header>
									{chatLoadFailed && !publicChatMessages.length ? (
										<EmptyState title="連線後顯示" detail="" />
									) : chatLoading && !publicChatMessages.length ? (
										<p role="status" className="text-sm text-slate-600">
											正在載入聊天紀錄…
										</p>
									) : !publicChatMessages.length && !chatLoadFailed ? (
										<EmptyState title="尚無公開訊息" detail={adminConnected ? "在下方輸入訊息即可開始討論。" : ""} />
									) : (
										publicChatMessages.length > 0 && <PublicChatMessages messages={publicChatMessages} />
									)}
								</div>
							)}
						</div>

						{activeTab === "chat" && (
							<footer aria-live="polite" className="shrink-0 border-t bg-card p-3 [&_textarea]:max-h-[25dvh] [&_textarea]:overflow-y-auto [&_textarea]:border-input">
								<PublicChatComposer
									messageText={publicChatText}
									error={publicChatError}
									isConnected={adminConnected}
									isSending={isSendingPublicChat}
									onMessageTextChange={value => {
										setPublicChatText(value);
										setPublicChatError(null);
									}}
									onSend={sendPublicChatMessage}
								/>
							</footer>
						)}
					</div>
				</aside>
			</div>
		</main>
	);
}

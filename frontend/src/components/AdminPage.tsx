import { AlertCircle, ArrowRight, Check, ClipboardList, Clock, Copy, Download, FileText, Lightbulb, Link2, MessageSquare, Radio, RefreshCw, Search, Undo2, Users, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
	getInitialLatestTranscriptIdeaBlockStatus,
	getLatestTranscriptIdeaBlockStatusAfterUpdate,
	latestTranscriptMatchesSegmentIds,
	type LatestTranscriptIdeaBlockStatus
} from "../lib/adminLatestTranscriptStatus";
import { PUBLIC_NOW_STALE_BUDGET_MS, buildPublicNowLabel, computePublicNowAgeMs, formatPublicNowLatency, isPublicNowStale } from "../lib/adminPublicNow";
import { getAdminRankingDisplayItemIds, getAdminRankingPrivateOnlyItemId, getAdminRankingRowCount } from "../lib/adminRankings";
import { getDefaultRoomName } from "../lib/defaultRoomName";
import { getValidIdeaBlockJumpTargetIds, isValidIdeaBlockJumpTarget } from "../lib/ideaBlockJumpTargets";
import { formatParticipantDisplayName } from "../lib/participantDefaults";
import { isAdminParticipantId, isAdminRankingRole, isAudioTranscriptionRole, isParticipantAnalysisRole, normalizeParticipantRole, type ParticipantRole } from "../lib/participantRoles";
import {
	DEFAULT_SESSION_PHASE,
	DEFAULT_SESSION_PHASE_OPTIONS,
	getSessionPhaseLabel,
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
import { RankingViewport } from "./admin/RankingViewport";
import { commandResult, type AdminCommand } from "./admin/commands";
import { PublicChatComposer, PublicChatMessages } from "./private-board/PublicChatPanel";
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
type SimilarityReasonKind = "same" | "different" | "mixed";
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
const DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH = 360;
const DEFAULT_ADMIN_RIGHT_SIDEBAR_WIDTH = 448;
const MIN_ADMIN_LEFT_SIDEBAR_WIDTH = 360;
const MIN_ADMIN_RIGHT_SIDEBAR_WIDTH = 320;
const MIN_ADMIN_CENTER_COLUMN_WIDTH = 520;
const ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY = "omni.admin.leftSidebarWidth";
const ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY = "omni.admin.rightSidebarWidth";
const PRIVATE_PUBLIC_RANK_CONFLICT_THRESHOLD = 3;
const MANUAL_CUE_REASON_PREFIX = "Manual cue from admin:";
const MANUAL_CUE_REASON_LABELS: Record<ManualCueReasonType, string> = {
	same: "Same reason",
	different: "Different reason"
};
const SIMILARITY_REASON_LABELS: Record<SimilarityReasonKind, string> = {
	same: "same reason",
	different: "different reason",
	mixed: "same + different"
};
const SIMILARITY_REASON_TAG_CLASSES: Record<SimilarityReasonKind, string> = {
	same: "border-green-700/30 bg-green-100 text-green-900",
	different: "border-yellow-700/30 bg-yellow-100 text-yellow-900",
	mixed: "border-neutral-900/30 bg-[#ffeace] text-neutral-900"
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
	participant: "bg-emerald-50 text-emerald-900 shadow-sm ring-1 ring-emerald-700/20",
	confederate: "bg-sky-50 text-sky-900 shadow-sm ring-1 ring-sky-700/25",
	observer: "bg-amber-50 text-amber-900 shadow-sm ring-1 ring-amber-700/25",
	facilitator: "bg-violet-50 text-violet-900 shadow-sm ring-1 ring-violet-700/25",
	test: "bg-neutral-100 text-neutral-900 shadow-sm ring-1 ring-neutral-700/20"
};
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

function getAdminAvailableLayoutWidth() {
	return window.innerWidth - 32 - 48;
}

function clampAdminLeftSidebarWidth(width: number, rightSidebarWidth: number) {
	const maxWidth = Math.max(MIN_ADMIN_LEFT_SIDEBAR_WIDTH, getAdminAvailableLayoutWidth() - rightSidebarWidth - MIN_ADMIN_CENTER_COLUMN_WIDTH);
	return Math.min(Math.max(width, MIN_ADMIN_LEFT_SIDEBAR_WIDTH), maxWidth);
}

function clampAdminRightSidebarWidth(width: number, leftSidebarWidth: number) {
	const maxWidth = Math.max(MIN_ADMIN_RIGHT_SIDEBAR_WIDTH, getAdminAvailableLayoutWidth() - leftSidebarWidth - MIN_ADMIN_CENTER_COLUMN_WIDTH);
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

function getSimilarityReasonKind(hasSameReason: boolean, hasDifferentReason: boolean): SimilarityReasonKind | null {
	if (hasSameReason && hasDifferentReason) {
		return "mixed";
	}
	if (hasSameReason) {
		return "same";
	}
	if (hasDifferentReason) {
		return "different";
	}
	return null;
}

function getSimilarityReasonTagLabel(kind: SimilarityReasonKind, count?: number) {
	const countText = count && count > 1 ? ` ${count}` : "";
	return `${SIMILARITY_REASON_LABELS[kind]}${countText}`;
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

function useAdminRealtimeSocket(source: "admin" | "board", sessionId: string, adminClientId: string, onEvent: (source: "admin" | "board", message: RealtimeMessage) => void) {
	const [isConnected, setIsConnected] = useState(false);
	const [lastMessage, setLastMessage] = useState<RealtimeMessage | null>(null);
	const retryCountRef = useRef(0);
	const retryTimerRef = useRef<number | null>(null);
	const onEventRef = useRef(onEvent);
	const socketRef = useRef<WebSocket | null>(null);

	useEffect(() => {
		onEventRef.current = onEvent;
	}, [onEvent]);

	useEffect(() => {
		let disposed = false;
		let socket: WebSocket | null = null;

		const connect = () => {
			if (!sessionId || disposed) {
				return;
			}

			const queryParam = source === "admin" ? `admin_id=${encodeURIComponent(adminClientId)}` : `participant_id=${encodeURIComponent(adminClientId)}`;
			const wsUrl = `${getWsBaseUrl()}/ws/sessions/${encodeURIComponent(sessionId)}/${source}?${queryParam}`;
			socket = new WebSocket(wsUrl);
			socketRef.current = socket;

			socket.onopen = () => {
				retryCountRef.current = 0;
				setIsConnected(true);
				socket?.send(
					JSON.stringify({
						type: "join",
						participant_id: adminClientId
					})
				);
			};

			socket.onmessage = event => {
				let parsedMessage: RealtimeMessage;
				try {
					parsedMessage = JSON.parse(event.data) as RealtimeMessage;
				} catch {
					parsedMessage = { type: "raw_message", payload: event.data };
				}
				setLastMessage(parsedMessage);
				onEventRef.current(source, parsedMessage);
			};

			socket.onclose = event => {
				setIsConnected(false);
				if (event.code === 1008) {
					return;
				}
				if (!disposed && retryCountRef.current < 5) {
					retryCountRef.current += 1;
					retryTimerRef.current = window.setTimeout(connect, 3000);
				}
			};

			socket.onerror = () => {
				socket?.close();
			};
		};

		connect();

		return () => {
			disposed = true;
			if (retryTimerRef.current !== null) {
				window.clearTimeout(retryTimerRef.current);
			}
			socket?.close();
		};
	}, [adminClientId, sessionId, source]);

	const sendMessage = useCallback((msg: object) => {
		if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
			socketRef.current.send(JSON.stringify(msg));
			return true;
		}
		return false;
	}, []);

	return { isConnected, lastMessage, sendMessage };
}

function useAdminPresenceSocket(sessionId: string, adminClientId: string, onEvent: (source: "presence", message: RealtimeMessage) => void) {
	const [isConnected, setIsConnected] = useState(false);
	const retryCountRef = useRef(0);
	const retryTimerRef = useRef<number | null>(null);
	const onEventRef = useRef(onEvent);

	useEffect(() => {
		onEventRef.current = onEvent;
	}, [onEvent]);

	useEffect(() => {
		let disposed = false;
		let socket: WebSocket | null = null;

		const connect = () => {
			if (!sessionId || disposed) {
				return;
			}

			const wsUrl = `${getWsBaseUrl()}/ws/sessions/${encodeURIComponent(sessionId)}/presence?participant_id=${encodeURIComponent(adminClientId)}`;
			socket = new WebSocket(wsUrl);

			socket.onopen = () => {
				retryCountRef.current = 0;
				setIsConnected(true);
				socket?.send(JSON.stringify({ type: "join", participant_id: adminClientId }));
			};

			socket.onmessage = event => {
				let parsedMessage: RealtimeMessage;
				try {
					parsedMessage = JSON.parse(event.data) as RealtimeMessage;
				} catch {
					parsedMessage = { type: "raw_message", payload: event.data };
				}
				onEventRef.current("presence", parsedMessage);
			};

			socket.onclose = event => {
				setIsConnected(false);
				if (event.code === 1008) {
					return;
				}
				if (!disposed && retryCountRef.current < 5) {
					retryCountRef.current += 1;
					retryTimerRef.current = window.setTimeout(connect, 3000);
				}
			};

			socket.onerror = () => {
				socket?.close();
			};
		};

		connect();

		return () => {
			disposed = true;
			if (retryTimerRef.current !== null) {
				window.clearTimeout(retryTimerRef.current);
			}
			socket?.close();
		};
	}, [adminClientId, sessionId]);

	return { isConnected };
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
				<details className="mt-1 text-xs text-red-800">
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
				<p className="text-sm font-medium">{title}</p>
				<p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">{detail}</p>
			</div>
		</div>
	);
}

function AdminPhaseTimer({ endTimeMs }: { endTimeMs: number }) {
	const [timeLeft, setTimeLeft] = useState(() => Math.max(0, Math.floor((endTimeMs - Date.now()) / 1000)));

	useEffect(() => {
		const updateTimer = () => {
			setTimeLeft(Math.max(0, Math.floor((endTimeMs - Date.now()) / 1000)));
		};
		updateTimer();
		const timer = window.setInterval(updateTimer, 1000);
		return () => window.clearInterval(timer);
	}, [endTimeMs]);

	const minutes = Math.floor(timeLeft / 60);
	const seconds = timeLeft % 60;
	return (
		<span className="font-mono text-base font-semibold tabular-nums">
			{minutes}:{seconds.toString().padStart(2, "0")}
		</span>
	);
}

export function AdminPage() {
	const roomName = useMemo(() => getRoomName(), []);
	const adminClientId = useMemo(() => createAdminClientId(), []);
	const [view, setView] = useState<"controls" | "ideas" | "records">("controls");
	const [commandStatus, setCommandStatus] = useState<{ text: string; error?: boolean } | null>(null);
	const pendingCommand = useRef<{ command: AdminCommand; success: string } | null>(null);
	const statusTimer = useRef<number | undefined>(undefined);
	const nowTimer = useRef<number | undefined>(undefined);
	const [rankingsCopyFailed, setRankingsCopyFailed] = useState(false);
	const [chatLoading, setChatLoading] = useState(true);
	const [chatLoadFailed, setChatLoadFailed] = useState(false);
	const [taskConfigFailed, setTaskConfigFailed] = useState(false);
	useEffect(
		() => () => {
			window.clearTimeout(statusTimer.current);
			window.clearTimeout(nowTimer.current);
		},
		[]
	);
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
	const [apiError, setApiError] = useState<string | null>(null);
	const [lastApiLoadedAt, setLastApiLoadedAt] = useState<string | null>(null);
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
	const [pendingSwitch, setPendingSwitch] = useState<{ phase: SessionPhase } | { condition: CueCondition } | null>(null);
	const [currentPhase, setCurrentPhase] = useState<SessionPhase>(DEFAULT_SESSION_PHASE);
	const [taskPhases, setTaskPhases] = useState<SessionPhaseOption[]>(DEFAULT_SESSION_PHASE_OPTIONS);
	const [cueCondition, setCueCondition] = useState<CueCondition>("experimental");
	const [timerEndTime, setTimerEndTime] = useState(0);
	const [countdownDurationMinutes, setCountdownDurationMinutes] = useState("15");
	const [leftSidebarWidth, setLeftSidebarWidth] = useState(() => {
		const storedWidth = Number(window.localStorage.getItem(ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY) ?? DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH);
		return clampAdminLeftSidebarWidth(Number.isFinite(storedWidth) ? storedWidth : DEFAULT_ADMIN_LEFT_SIDEBAR_WIDTH, MIN_ADMIN_RIGHT_SIDEBAR_WIDTH);
	});
	const [rightSidebarWidth, setRightSidebarWidth] = useState(() => {
		const storedWidth = Number(window.localStorage.getItem(ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY) ?? DEFAULT_ADMIN_RIGHT_SIDEBAR_WIDTH);
		return clampAdminRightSidebarWidth(Number.isFinite(storedWidth) ? storedWidth : DEFAULT_ADMIN_RIGHT_SIDEBAR_WIDTH, leftSidebarWidth);
	});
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

	const loadAdminApiData = useCallback(async () => {
		setIsApiLoading(true);

		try {
			const [transcriptsResponse, ideaBlocksResponse, similaritiesResponse] = await Promise.all([
				fetch(buildSessionApiUrl(roomName, "/transcripts")),
				fetch(buildSessionApiUrl(roomName, "/idea-blocks")),
				fetch(buildSessionApiUrl(roomName, "/similarities"))
			]);

			if (!transcriptsResponse.ok) {
				throw new Error(`Failed to load transcripts (${transcriptsResponse.status})`);
			}
			if (!ideaBlocksResponse.ok) {
				throw new Error(`Failed to load idea blocks (${ideaBlocksResponse.status})`);
			}
			if (!similaritiesResponse.ok) {
				throw new Error(`Failed to load similarities (${similaritiesResponse.status})`);
			}

			const [nextTranscripts, nextIdeaBlocks, nextSimilarities] = (await Promise.all([transcriptsResponse.json(), ideaBlocksResponse.json(), similaritiesResponse.json()])) as [
				TranscriptRecord[],
				IdeaBlockRecord[],
				SimilarityRecord[]
			];
			setTranscripts(current => upsertById(current, nextTranscripts));
			setIdeaBlocks(current => upsertById(current, nextIdeaBlocks));
			setSimilarities(nextSimilarities);
			setApiError(null);
			setLastApiLoadedAt(
				new Intl.DateTimeFormat("zh-TW", {
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
					hour12: false
				}).format(new Date())
			);
		} catch (error) {
			setApiError(error instanceof Error ? error.message : String(error));
		} finally {
			setIsApiLoading(false);
		}
	}, [roomName]);

	const loadChatHistory = useCallback(async () => {
		try {
			const response = await fetch(buildSessionApiUrl(roomName, "/chat-messages"));
			if (!response.ok) throw new Error(String(response.status));
			const chatMessagesFromDb = ((await response.json()) as ChatMessageResponse[]).map(item => chatMessageResponseToMessage(item, adminClientId));
			setPublicChatMessages(prev => mergePublicChatMessages(chatMessagesFromDb, prev));
			setChatLoadFailed(false);
		} catch (error) {
			console.warn("[admin] failed to load chat history", error);
			setChatLoadFailed(true);
		} finally {
			setChatLoading(false);
		}
	}, [adminClientId, roomName]);

	useEffect(() => {
		publicChatMessagesRef.current = publicChatMessages;
	}, [publicChatMessages]);

	useEffect(() => {
		const timer = window.setInterval(() => setClockNowMs(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);

	const recordEvent = (message: RealtimeMessage) => {
		const pending = pendingCommand.current;
		if (pending) {
			const result = commandResult(pending.command, message);
			if (result) {
				window.clearTimeout(statusTimer.current);
				pendingCommand.current = null;
				if (result === "confirmed") {
					setCommandStatus({ text: pending.success });
					statusTimer.current = window.setTimeout(() => setCommandStatus(null), 3000);
				} else setCommandStatus({ text: "無法儲存排序，階段未切換。請重試。", error: true });
			}
		}
		const receivedAtMs = Date.now();
		const receivedAt = new Intl.DateTimeFormat("zh-TW", {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hour12: false
		}).format(new Date(receivedAtMs));

		const nextPhase = normalizeSessionPhase(message.phase) ?? normalizeSessionPhase(message.current_phase);
		if (nextPhase) {
			setCurrentPhase(nextPhase);
		}
		if (typeof message.end_time_ms === "number") {
			setTimerEndTime(message.end_time_ms);
		} else if (typeof message.timer_end_time_ms === "number") {
			setTimerEndTime(message.timer_end_time_ms);
		}
		const nextCueCondition = normalizeCueCondition(message.cue_condition) ?? normalizeCueCondition(message.condition);
		if (nextCueCondition) {
			setCueCondition(nextCueCondition);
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
			setBoardState(message);
			if (isTaskConfigItemList(message.ranking_items)) {
				setTaskItems(message.ranking_items);
			}
		}

		const nestedAdminRankingState = readNestedAdminRankingState(message);
		if (nestedAdminRankingState) {
			setAdminRankingState(nestedAdminRankingState);
			if (isTaskConfigItemList(nestedAdminRankingState.ranking_items)) {
				setTaskItems(nestedAdminRankingState.ranking_items);
			}
		}

		if (isAdminRankingStateMessage(message)) {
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

		if (isPresenceStateMessage(message)) {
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
			if (chatPayload.clientMessageId && publicChatMessagesRef.current.some(item => item.isOwn && item.isPending && item.clientMessageId === chatPayload.clientMessageId)) setPublicChatError(null);
			setPublicChatMessages(prev => {
				const nextMessages = mergePublicChatMessages(prev, [publicChatPayloadToMessage(chatPayload, adminClientId)]);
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
		const initialTimer = window.setTimeout(() => {
			void loadAdminApiData();
			void loadChatHistory();
		}, 0);
		const timer = window.setInterval(() => {
			void loadAdminApiData();
		}, API_REFRESH_INTERVAL_MS);

		return () => {
			window.clearTimeout(initialTimer);
			window.clearInterval(timer);
		};
	}, [loadAdminApiData, loadChatHistory]);

	useEffect(() => {
		const abortController = new AbortController();

		const loadTaskConfig = async () => {
			try {
				const taskConfig = await fetchTaskConfig({ sessionName: roomName, signal: abortController.signal });
				setTaskItems(taskConfig.items);
				setPhase1Components(taskConfig.phase1_builder?.components ?? []);
				const nextTaskPhases = normalizeSessionPhaseOptions(taskConfig.phases);
				setTaskPhases(nextTaskPhases);
				setCurrentPhase(current => (nextTaskPhases.some(phase => phase.id === current) ? current : (nextTaskPhases[0]?.id ?? DEFAULT_SESSION_PHASE)));
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") {
					return;
				}
				console.error("Failed to load task config", error);
				setTaskConfigFailed(true);
			}
		};

		void loadTaskConfig();

		return () => abortController.abort();
	}, [roomName]);

	useEffect(() => {
		const handleResize = () => {
			if (window.innerWidth < 1280) return;
			setLeftSidebarWidth(currentLeft => {
				const nextLeft = clampAdminLeftSidebarWidth(currentLeft, rightSidebarWidth);
				setRightSidebarWidth(currentRight => clampAdminRightSidebarWidth(currentRight, nextLeft));
				return nextLeft;
			});
		};

		handleResize();
		window.addEventListener("resize", handleResize);
		return () => window.removeEventListener("resize", handleResize);
	}, [rightSidebarWidth]);

	useEffect(() => {
		if (window.innerWidth >= 1280) window.localStorage.setItem(ADMIN_LEFT_SIDEBAR_WIDTH_STORAGE_KEY, String(leftSidebarWidth));
	}, [leftSidebarWidth]);

	useEffect(() => {
		if (window.innerWidth >= 1280) window.localStorage.setItem(ADMIN_RIGHT_SIDEBAR_WIDTH_STORAGE_KEY, String(rightSidebarWidth));
	}, [rightSidebarWidth]);

	const { isConnected: adminConnected, lastMessage: adminLastMessage, sendMessage: sendAdminMessage } = useAdminRealtimeSocket("admin", roomName, adminClientId, (_, msg) => recordEvent(msg));
	const { isConnected: boardConnected, lastMessage: boardLastMessage } = useAdminRealtimeSocket("board", roomName, adminClientId, (_, msg) => recordEvent(msg));
	const { isConnected: presenceConnected } = useAdminPresenceSocket(roomName, adminClientId, (_, msg) => recordEvent(msg));

	const joinRejectedMessage = (isJoinRejectedMessage(adminLastMessage) ? adminLastMessage.message : null) || (isJoinRejectedMessage(boardLastMessage) ? boardLastMessage.message : null);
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
		setRightSidebarWidth(current => clampAdminRightSidebarWidth(current + direction * 24, leftSidebarWidth));
	};
	const runCommand = (command: AdminCommand, success: string) => {
		window.clearTimeout(statusTimer.current);
		pendingCommand.current = null;
		if (!sendAdminMessage(command)) {
			setCommandStatus({ text: "管理連線中斷，請在重新連線後再試。", error: true });
			return;
		}
		pendingCommand.current = { command, success };
		setCommandStatus({ text: "正在確認變更…" });
		statusTimer.current = window.setTimeout(() => {
			pendingCommand.current = null;
			setCommandStatus({ text: "尚未收到確認，請核對目前狀態後再試。", error: true });
		}, 5000);
	};
	const requestSwitch = (target: NonNullable<typeof pendingSwitch>) => {
		if ("phase" in target ? target.phase === currentPhase : target.condition === cueCondition) return;
		setPendingSwitch(target);
		confirmation.current?.showModal();
	};
	const confirmSwitch = () => {
		confirmation.current?.close();
		if (!pendingSwitch || !adminConnected) return;
		if ("phase" in pendingSwitch) {
			const { phase } = pendingSwitch;
			if (phase !== currentPhase) runCommand({ type: "switch_phase", phase }, `已切換至 ${getSessionPhaseLabel(phase, taskPhases)}`);
		} else if (pendingSwitch.condition !== cueCondition) setSessionCueCondition(pendingSwitch.condition);
	};
	const startCountdown = (value: string) => runCommand({ type: "set_countdown", duration_s: durationSecondsFromMinutes(value) }, durationSecondsFromMinutes(value) ? "已啟動倒數" : "已清除倒數");
	const clearCountdown = () => runCommand({ type: "set_countdown", duration_s: 0 }, "已清除倒數");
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
		if (isExportingTaskPackage) {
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
	const publicNowSourceLabel = publicNowSource === "manual" ? "手動" : publicNowSource === "auto" ? "自動" : publicNowSource === "manual_clear" ? "已清除" : "等待討論項目";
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
	const publicNowStatusLabel = isPublicNowStateStale ? "已過期" : "最新";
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
		if (!selectedCueSourceBlock || selectedCueTargetBlocks.length === 0 || isCreatingManualCue || !isExperimentalCondition) {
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

	const connected = adminConnected && boardConnected && presenceConnected;
	const disconnected = [!adminConnected && "管理", !boardConnected && "白板", !presenceConnected && "Presence"].filter(Boolean).join("、");
	const filtered = selectedUserId !== "all" || !!normalizedQuery;
	const resetFilters = () => {
		setQuery("");
		setSelectedUserId("all");
	};
	if (joinRejectedMessage) {
		return (
			<main className="grid min-h-screen place-items-center bg-muted/40 p-4 text-foreground [--muted-foreground:215_20%_37%]">
				<section className="grid max-w-md gap-4 rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
					<div className="flex items-center gap-3">
						<AlertCircle className="h-5 w-5 text-destructive" aria-hidden="true" />
						<h1 className="text-lg font-semibold">無法進入管理頁面</h1>
					</div>
					<p className="text-sm leading-6 text-muted-foreground">這場會議已經有另一個管理頁面在使用，不能同時開啟兩個。</p>
					<p className="text-sm text-slate-600">請關閉重複的管理分頁後重新整理，或回首頁選擇其他會議。</p>
					<Button type="button" className="h-11" onClick={() => window.location.assign("/")}>
						回到首頁
					</Button>
				</section>
			</main>
		);
	}

	return (
		<main
			className="flex h-dvh min-h-0 flex-col bg-muted/40 text-foreground [overflow-wrap:anywhere] [--muted-foreground:215_20%_37%] [--destructive:0_72%_39%] touch:[&_button]:min-h-11 [&_button:disabled]:opacity-100 [&_button:disabled]:bg-slate-100 [&_button:disabled]:text-slate-600 [&_button:disabled]:shadow-none [&_button[aria-pressed=true]:disabled]:bg-slate-600 [&_button[aria-pressed=true]:disabled]:text-white max-xl:[&_button]:min-h-11 max-xl:[&_input]:min-h-11 max-xl:[&_input]:text-base max-xl:[&_textarea]:text-base max-xl:[&_select]:min-h-11 max-xl:[&_summary]:min-h-11 max-xl:[&_summary]:leading-[44px] motion-reduce:[&_*]:transition-none [&_:focus-visible]:outline [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-[-2px] [&_:focus-visible]:outline-sky-700"
			style={adminLayoutStyle}
		>
			<dialog
				ref={confirmation}
				onClose={() => setPendingSwitch(null)}
				aria-labelledby="switch-title"
				aria-describedby="switch-effect"
				className="m-auto w-[min(24rem,92vw)] rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-slate-950/40"
			>
				<h2 id="switch-title" className="text-lg font-semibold">
					切換至 {pendingSwitch && ("phase" in pendingSwitch ? getSessionPhaseLabel(pendingSwitch.phase, taskPhases) : pendingSwitch.condition === "experimental" ? "實驗組" : "對照組")}？
				</h2>
				<p id="switch-effect" className="mt-2 text-sm leading-6 text-slate-700">
					{pendingSwitch &&
						("phase" in pendingSwitch
							? "所有參與者會同時切換階段。"
							: pendingSwitch.condition === "experimental"
								? "所有參與者將改用實驗組條件，在適用階段顯示相似提示。"
								: "所有參與者將改用對照組條件，停用相似提示。")}
				</p>
				<div className="mt-5 flex justify-end gap-2">
					<Button variant="outline" onClick={() => confirmation.current?.close()}>
						取消
					</Button>
					<Button disabled={!adminConnected} onClick={confirmSwitch}>
						確認切換
					</Button>
				</div>
			</dialog>
			{resizeCursor && <div className="fixed inset-0 z-50 touch-none select-none" style={{ cursor: resizeCursor }} />}

			<header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b bg-card px-3 py-2 sm:px-4 xl:gap-6 xl:py-3 short:gap-x-2 short:gap-y-0 short:px-2 short:py-0">
				<div className="flex w-full min-w-0 items-center gap-2 md:w-auto md:flex-1 max-md:justify-between short:sm:w-auto short:sm:flex-1">
					<h1 className="flex min-w-0 items-baseline text-sm font-semibold md:text-base xl:text-lg short:!text-xs" title={roomName}>
						<span className="mr-2 shrink-0 text-xs font-medium text-slate-600 short:hidden">Admin</span>
						<span className="truncate">{roomName.slice(0, -10)}</span>
						<span className="shrink-0">{roomName.slice(-10)}</span>
					</h1>
					<span
						role="status"
						className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium", connected ? "bg-emerald-50 text-emerald-900" : "bg-amber-100 text-amber-950")}
					>
						<span className={cn("size-2 rounded-full", connected ? "bg-emerald-600" : "bg-amber-700")} />
						{connected ? "已連線" : !adminConnected && !boardConnected && !presenceConnected ? "未連線" : "部分中斷"}
					</span>
				</div>
				<div className="flex w-full items-center justify-between gap-2 text-sm md:w-auto md:gap-4 xl:text-base short:sm:w-auto short:!gap-1 short:!text-xs">
					<span className="flex min-w-0 items-center gap-2 font-semibold">
						<Radio className="size-4 shrink-0 text-slate-600" />
						{getSessionPhaseLabel(currentPhase, taskPhases)}
					</span>
					<span className="flex items-center gap-2 rounded-md bg-muted px-2 py-1">
						<Clock className="size-4" />
						{timerEndTime > 0 ? <AdminPhaseTimer endTimeMs={timerEndTime} /> : <span className="font-mono text-sm">--:--</span>}
					</span>
					<span className="shrink-0 text-sm font-medium">{isExperimentalCondition ? "實驗組" : "對照組"}</span>
				</div>
				<nav className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted p-1 md:max-lg:w-64 lg:w-80 xl:hidden short:p-0 short:text-xs" aria-label="管理頁面">
					{(
						[
							["controls", "控制"],
							["ideas", "想法"],
							["records", "排序與紀錄"]
						] as const
					).map(([id, label]) => (
						<Button key={id} data-admin-view={id} aria-pressed={view === id} className="gap-1.5 px-1" variant={view === id ? "default" : "ghost"} onClick={() => setView(id)}>
							{id === "controls" ? <Radio className="size-4" /> : id === "ideas" ? <Lightbulb className="size-4" /> : <ClipboardList className="size-4 max-[370px]:hidden md:max-lg:hidden" />}
							{label}
						</Button>
					))}
				</nav>
			</header>
			{!connected && (
				<div role="status" className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1 text-sm text-amber-950">
					<span>
						{disconnected} 未連線，資料可能已過期。{!adminConnected && "暫停會議控制與聊天傳送。"}
					</span>
					<Button size="sm" variant="outline" className="shrink-0" onClick={() => window.location.reload()}>
						重新連線
					</Button>
				</div>
			)}
			<div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 gap-6 p-2 md:p-4 short:!p-1 xl:grid-cols-[var(--admin-left-sidebar-width)_minmax(0,1fr)_var(--admin-right-sidebar-width)]">
				<aside aria-label="會議控制" className={cn("relative min-h-0 min-w-0", view !== "controls" && "max-xl:hidden")}>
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

					<div className="scroll-fade grid h-full grid-cols-1 content-start items-start gap-3 overflow-y-auto md:max-xl:grid-cols-2">
						<section className="grid gap-3 rounded-lg border bg-card p-3">
							<div className="flex items-center justify-between gap-2">
								<h2 className="flex items-center gap-2 text-sm font-semibold">
									<Radio className="size-4 text-slate-600" />
									會議階段
								</h2>
							</div>
							{taskConfigFailed && <ErrorNotice>無法取得任務設定，請重新整理以確認階段與項目。</ErrorNotice>}
							<div className={cn("grid gap-1.5", taskPhases.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
								{taskPhases.map(phase => (
									<Button
										key={phase.id}
										type="button"
										variant={currentPhase === phase.id ? "default" : "outline"}
										className="h-auto min-h-9 touch:min-h-11 min-w-0 whitespace-normal px-1 py-1 text-center leading-5"
										title={phase.label}
										aria-pressed={currentPhase === phase.id}
										disabled={!adminConnected}
										onClick={() => requestSwitch({ phase: phase.id })}
									>
										{phase.label}
									</Button>
								))}
							</div>
							<div className="grid gap-2 border-t pt-3">
								<label htmlFor="countdown-duration" className="flex items-center gap-2 text-sm font-semibold">
									<Clock className="size-4 text-slate-600" />
									倒數時間（分鐘）
								</label>
								<div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-2">
									<input
										id="countdown-duration"
										className="min-w-0 rounded-md border bg-background px-3 text-sm"
										inputMode="decimal"
										type="text"
										value={countdownDurationMinutes}
										onChange={e => setCountdownDurationMinutes(e.target.value)}
									/>
									<Button className="h-auto min-h-9 whitespace-normal px-2" disabled={!adminConnected} onClick={() => startCountdown(countdownDurationMinutes)}>
										{timerEndTime > clockNowMs ? "重設為" : "開始"} {formatDurationLabel(countdownDurationMinutes)}
									</Button>
									<Button disabled={!adminConnected} variant="secondary" onClick={clearCountdown}>
										清除
									</Button>
								</div>
							</div>
							<div className="grid gap-2 border-t pt-3">
								<div className="flex items-center justify-between gap-2">
									<h2 className="flex items-center gap-2 text-sm font-semibold">
										<Lightbulb className="size-4 text-slate-600" />
										提示條件
									</h2>
									<span className="text-xs text-slate-600">{isSimilarityCueActive ? "目前顯示相似提示" : "目前不顯示相似提示"}</span>
								</div>
								<div className="grid grid-cols-2 gap-2">
									{(["experimental", "control"] as const).map(condition => (
										<Button
											key={condition}
											disabled={!adminConnected}
											aria-pressed={cueCondition === condition}
											variant={cueCondition === condition ? "default" : "outline"}
											onClick={() => requestSwitch({ condition })}
										>
											{condition === "experimental" ? "實驗組" : "對照組"}
										</Button>
									))}
								</div>
							</div>
							{commandStatus && (
								<p role="status" className={cn("rounded-md p-2 text-sm", commandStatus.error ? "bg-red-50 text-red-900" : "bg-emerald-50 text-emerald-900")}>
									{commandStatus.text}
								</p>
							)}
							<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
								<div className="grid gap-0.5 text-xs text-slate-600">
									<span className="font-medium text-foreground">任務資料包 · ZIP</span>
									<span>{isExperimentalCondition ? "實驗組" : "對照組"}</span>
								</div>
								<Button variant="outline" className="gap-2" onClick={() => void downloadTaskPackage()} disabled={isExportingTaskPackage}>
									<Download className="size-4" />
									{isExportingTaskPackage ? "匯出中…" : "Export 匯出"}
								</Button>
							</div>
							{lastTaskPackageDownloadedAt && (
								<p role="status" className="text-xs text-slate-600">
									上次匯出 {lastTaskPackageDownloadedAt}
								</p>
							)}
							{taskPackageError && <ErrorNotice detail={taskPackageError}>匯出失敗，請確認連線後重試。</ErrorNotice>}
						</section>
						<section className="rounded-lg border bg-card p-3">
							<header className="mb-3 flex items-center gap-2">
								<Users className="size-4 text-slate-600" />
								<h2 className="text-sm font-semibold">Presence · 在場人員</h2>
								<Badge variant="secondary">{participants.length}</Badge>
							</header>
							{participantRoleError && <ErrorNotice detail={participantRoleError}>角色更新失敗，請重試。</ErrorNotice>}
							{participants.length ? (
								<div className="grid gap-2">
									{participants.map(participant => {
										const latestTranscript = latestTranscripts[participant.id];
										const participantRole = normalizeParticipantRole(participant.participant_role);
										const name = getParticipantLabel(participant.id);
										return (
											<div key={participant.id} className="grid gap-1 rounded-md border px-2 py-1.5">
												<div className="flex items-center justify-between gap-2 text-sm">
													<div className="min-w-0">
														<p className="font-semibold">
															{name} <span className="text-xs font-normal text-slate-600">ID {participant.id}</span>
														</p>
														<p className="mt-1 text-xs text-slate-600">
															{participant.transcription_enabled ? "語音辨識開啟" : "語音辨識關閉"} ·{" "}
															{!participant.audio_connected || participant.mic_mode === "off"
																? "麥克風關閉"
																: participant.mic_mode === "public"
																	? "公開發言"
																	: participant.mic_mode === "private"
																		? "私人發言"
																		: "麥克風開啟"}
														</p>
														{(participantRole === "test" || participantRole === "facilitator") && <p className="text-xs text-amber-900">非實驗角色</p>}
													</div>
													<select
														aria-label={`${name} 的角色`}
														className={cn("h-9 rounded-md border px-1.5 text-sm font-medium", PARTICIPANT_ROLE_SEGMENT_CLASSES[participantRole])}
														value={participantRole}
														onChange={e => void setParticipantRole(participant, e.target.value as ParticipantRole)}
														disabled={roleUpdatingParticipantId !== null || !presenceConnected}
													>
														{PARTICIPANT_ROLE_OPTIONS.map(role => (
															<option key={role} value={role}>
																{PARTICIPANT_ROLE_LABELS[role]}
															</option>
														))}
													</select>
												</div>
												{latestTranscript && (
													<div className="mt-1 rounded-md bg-muted px-2 py-1.5 text-xs leading-5">
														<div className="mb-1 flex items-center justify-between gap-2 text-muted-foreground">
															<div className="flex min-w-0 items-center gap-1.5">
																<span className="shrink-0">{latestTranscript.scope}</span>
																<Badge variant="outline" className={cn("px-1.5 py-0 text-xs", LATEST_TRANSCRIPT_STATUS_CLASSES[latestTranscript.ideaBlockStatus])}>
																	{LATEST_TRANSCRIPT_STATUS_LABELS[latestTranscript.ideaBlockStatus]}
																</Badge>
															</div>
															<span className="shrink-0">{latestTranscript.receivedAt}</span>
														</div>
														<p className="line-clamp-3 whitespace-pre-wrap break-words text-foreground">{latestTranscript.text}</p>
													</div>
												)}
											</div>
										);
									})}
								</div>
							) : (
								<EmptyState
									title={presenceConnected ? "目前沒有人在線上" : "無法取得在場名單"}
									detail={presenceConnected ? "參與者加入此會議後，即可查看麥克風狀態與調整角色。" : "請確認網路後重新連線。"}
								/>
							)}
						</section>
						<section className="rounded-lg border bg-card p-3 text-card-foreground">
							<header className="mb-3 flex items-center gap-2">
								<Radio className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
								<h2 className="text-sm font-semibold">Public NOW</h2>
								<Button type="button" size="sm" className="ml-auto" variant="secondary" onClick={clearPublicNowTargets} disabled={isSettingPublicNow || !adminConnected || publicNowTargetCount === 0}>
									清除 NOW
								</Button>
							</header>
							<div className="grid gap-2">
								<p className="text-xs leading-5 text-slate-600">指定目前討論的項目，在參與者白板上標示相關想法。</p>
								<div className="flex items-start justify-between gap-2 rounded-md bg-muted/60 px-2.5 py-2 text-sm">
									<div className="min-w-0">
										<div className="whitespace-normal break-words font-medium leading-5">{publicNowLabel}</div>
										<div className="text-xs leading-5 text-muted-foreground">
											{publicNowSourceLabel} · {publicNowMatchCount} 則想法 · {publicNowDeliveredCount ? `已傳送至 ${publicNowDeliveredCount} 個白板` : "尚未傳送至白板"}
										</div>
										<div className={cn("text-xs leading-5", isPublicNowStateStale ? "text-amber-800" : "text-muted-foreground")}>
											{publicNowLatencyParts.join(" · ")}
											{publicNowScaleParts.length > 0 && <> · {publicNowScaleParts.join(" · ")}</>}
										</div>
									</div>
									{publicNowTargetCount > 0 && (
										<Badge
											variant="secondary"
											className={cn("shrink-0", isPublicNowStateStale ? "border-amber-300 bg-amber-50 text-amber-900" : undefined)}
											title={`超過 ${formatPublicNowLatency(PUBLIC_NOW_STALE_BUDGET_MS)} 未更新即標示過期`}
										>
											{publicNowStatusLabel}
										</Badge>
									)}
								</div>
								{publicNowTargets.length > 0 ? (
									<div className="scroll-fade flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
										{publicNowTargets.map(target => {
											const isSelected = target.kind === "component" ? publicNowComponentIds.includes(target.id) : publicNowTaskItemIds.includes(target.taskItemId);
											return (
												<Button
													key={`${target.kind}-${target.id}`}
													type="button"
													size="sm"
													variant={isSelected ? "default" : "outline"}
													className="h-auto min-h-8 max-w-full flex-auto whitespace-normal break-words px-2 py-1 text-center text-xs leading-5"
													aria-pressed={isSelected}
													onClick={() => selectPublicNowTarget(target)}
													disabled={isSettingPublicNow || !adminConnected}
													title={target.title}
												>
													<span className="whitespace-normal break-words text-left">{target.label}</span>
												</Button>
											);
										})}
									</div>
								) : (
									<p className="rounded-md border border-dashed bg-background p-3 text-xs leading-5 text-muted-foreground">這項任務沒有可手動指定的討論項目。</p>
								)}
								{isSettingPublicNow && (
									<p role="status" className="text-xs">
										正在更新…
									</p>
								)}
								{publicNowError && <ErrorNotice detail={publicNowError}>無法確認 NOW 項目，請重試。</ErrorNotice>}
							</div>
						</section>
						<section className="grid gap-3 rounded-lg border bg-card p-3 text-sm">
							<h2 className="font-semibold">連線與同步</h2>
							<p className="text-xs text-slate-600">
								{roomName} · <span title={adminClientId}>{ADMIN_PARTICIPANT_ID}</span>
							</p>
							<div className="flex flex-wrap justify-between gap-2">
								{(
									[
										["白板", boardConnected],
										["管理", adminConnected],
										["Presence", presenceConnected]
									] as const
								).map(([name, online]) => (
									<div className="grid justify-items-start gap-1 text-xs" key={name}>
										{name}
										<ConnectionBadge connected={online} />
									</div>
								))}
							</div>
							<dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3">
								{(
									[
										["參與分析", analysisParticipantCount],
										["參與排序", adminRankingParticipantCount],
										["語音辨識開啟", transcriptionEnabledCount],
										["不參與排序", nonRankingParticipantCount],
										["逐字稿", transcripts.length],
										["想法", ideaBlocks.length]
									] as const
								).map(([label, count]) => (
									<div className="flex justify-between gap-1" key={label}>
										<dt className="text-slate-600">{label}</dt>
										<dd>{count}</dd>
									</div>
								))}
							</dl>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-xs text-slate-600">上次同步 {lastApiLoadedAt || "—"}</span>
								<Button variant="outline" size="sm" className="gap-2" onClick={() => void loadAdminApiData()} disabled={isApiLoading}>
									<RefreshCw className={cn("size-3.5", isApiLoading && "motion-safe:animate-spin")} />
									重新同步
								</Button>
							</div>
							{apiError && <ErrorNotice detail={apiError}>逐字稿、想法與相似度同步失敗，系統每 5 秒會重試。</ErrorNotice>}
						</section>
					</div>
				</aside>

				<section
					className={cn(
						"max-md:scroll-fade flex min-h-0 min-w-0 flex-col overflow-y-auto rounded-lg border bg-card md:max-xl:grid-cols-[22rem_minmax(0,1fr)] md:max-xl:grid-rows-1",
						view === "ideas" ? "md:max-xl:grid" : "max-xl:hidden"
					)}
				>
					<div className="grid grid-cols-1 auto-rows-max content-start shrink-0 gap-3 border-b p-3 md:max-xl:pb-5 md:max-xl:scroll-fade md:max-xl:overflow-y-auto md:max-xl:border-b-0 md:max-xl:border-r">
						<header className="flex items-center gap-2">
							<Lightbulb className="size-4 text-slate-600" />
							<h2 className="text-base font-semibold">想法區塊</h2>
							<Badge variant="secondary">{filteredIdeaBlocks.length}</Badge>
							{filtered && (
								<Button className="ml-auto" variant="ghost" size="sm" onClick={resetFilters}>
									清除篩選
								</Button>
							)}
						</header>
						{apiError && <ErrorNotice>同步失敗，想法可能不完整。系統每 5 秒會重試。</ErrorNotice>}
						<div className="grid min-w-0 grid-cols-[minmax(0,1fr)_7rem] gap-2 xl:grid-cols-1">
							<div className="relative">
								<Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
								<input
									value={query}
									onChange={event => setQuery(event.target.value)}
									type="search"
									aria-label="搜尋逐字稿與想法"
									placeholder="搜尋逐字稿與想法"
									className="h-9 w-full rounded-md border bg-background pl-9 pr-3 text-sm outline-none placeholder:text-slate-600 focus:border-ring"
								/>
							</div>
							<select
								aria-label="依參與者篩選"
								className="min-w-0 rounded-md border bg-background px-2 text-sm xl:hidden"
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
						<div className="hidden flex-wrap gap-2 xl:flex">
							<Button type="button" size="sm" aria-pressed={selectedUserId === "all"} variant={selectedUserId === "all" ? "default" : "outline"} onClick={() => setSelectedUserId("all")}>
								所有人
							</Button>
							{participantFilterOptions.map(userId => (
								<Button
									key={userId}
									type="button"
									size="sm"
									className="h-auto min-h-8 max-w-full whitespace-normal"
									aria-pressed={selectedUserId === userId}
									variant={selectedUserId === userId ? "default" : "outline"}
									onClick={() => setSelectedUserId(userId)}
								>
									{getParticipantLabel(userId)}
								</Button>
							))}
						</div>
						<div className="grid min-w-0 gap-2 rounded-md border bg-muted/40 p-2">
							<div className="min-w-0 text-sm">
								<div className="flex items-center gap-2 font-medium">
									<Link2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
									<h3 className="font-semibold">手動提示 · Manual cue</h3>
									{selectedCueBlocks.length > 0 && (
										<Button size="sm" className="ml-auto gap-1" variant="outline" onClick={() => setSelectedCueBlockIds([])} disabled={isCreatingManualCue}>
											<X className="size-3.5" />
											清除選取
										</Button>
									)}
								</div>
								<p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
									{!isExperimentalCondition
										? "對照組已停用相似提示。"
										: selectedCueBlocks.length > 0
											? `${selectedCueSourceBlock ? `來源 #${selectedCueSourceBlock.id} ${getParticipantLabel(selectedCueSourceBlock.user_id)}` : ""}${selectedCueTargetBlocks.length > 0 ? ` → ${selectedCueTargetBlocks.map(block => `#${block.id} ${getParticipantLabel(block.user_id)}`).join(" + ")}` : " → 請選取相關想法"}`
											: "先選取一則來源，再選取一則以上的相關想法。"}
								</p>
							</div>
							<div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
								<div role="group" aria-label="手動提示的理由類型" className="inline-flex min-w-0 flex-wrap rounded-md border bg-muted p-0.5">
									{(["same", "different"] as const).map(reasonType => {
										const isSelected = manualCueReasonType === reasonType;
										return (
											<button
												key={reasonType}
												type="button"
												aria-pressed={isSelected}
												className={cn(
													"h-7 whitespace-nowrap rounded px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
													isSelected ? "bg-background text-foreground shadow-sm ring-1 ring-slate-400" : "text-muted-foreground hover:text-foreground"
												)}
												onClick={() => setManualCueReasonType(reasonType)}
												disabled={isCreatingManualCue || !isExperimentalCondition}
											>
												{MANUAL_CUE_REASON_LABELS[reasonType]}
											</button>
										);
									})}
								</div>
								<Button
									type="button"
									size="sm"
									className="flex-1 gap-1 px-2 sm:flex-none"
									onClick={() => void createManualCue()}
									disabled={manualCuePairCount === 0 || isCreatingManualCue || !isExperimentalCondition}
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
										<div key={similarity.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 overflow-hidden rounded-md bg-muted/70 px-2 py-1.5 text-xs">
											<div className="min-w-0 overflow-hidden">
												<div className="flex flex-wrap min-w-0 max-w-full items-center gap-2 font-medium">
													<span className="min-w-0">
														#{similarity.idea_block_id_1} ↔ #{similarity.idea_block_id_2}
													</span>
													<Badge variant="outline" className={cn("shrink-0 px-1.5 py-0 text-xs", SIMILARITY_REASON_TAG_CLASSES[similarity.is_same_reason ? "same" : "different"])}>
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
											<Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={() => void undoManualCue(similarity)} disabled={undoingManualCueId !== null}>
												<Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
												{undoingManualCueId === similarity.id ? "撤銷中…" : "撤銷"}
											</Button>
										</div>
									))}
								</div>
							</div>
						)}
					</div>
					<div className="min-w-0 shrink-0 p-3 md:scroll-fade md:pb-5 md:overflow-y-auto xl:min-h-48 xl:flex-1">
						{filteredIdeaBlocks.length > 0 ? (
							<div className="grid grid-cols-1 gap-3">
								{filteredIdeaBlocks.map(block => {
									const isSelectedForCue = selectedCueBlockIds.includes(block.id);
									const cueSelectionIndex = selectedCueBlockIds.indexOf(block.id);
									const isCueSourceBlock = cueSelectionIndex === 0;
									const similarityLinks = similarityLinksByBlockId.get(block.id) ?? [];
									const sameReasonLinks = similarityLinks.filter(link => link.isSameReason);
									const differentReasonLinks = similarityLinks.filter(link => !link.isSameReason);
									const similarityReasonKind = getSimilarityReasonKind(sameReasonLinks.length > 0, differentReasonLinks.length > 0);
									const relatedBlockIds = similarityLinks.map(link => link.relatedBlockId);
									const validRelatedBlockIds = getValidIdeaBlockJumpTargetIds(ideaBlocks, relatedBlockIds);
									const isHighlightedAsJumpTarget = highlightedIdeaBlockIds.includes(block.id);
									return (
										<article
											key={block.id}
											ref={node => registerIdeaBlockRef(block.id, node)}
											className={cn(
												"scroll-mt-4 rounded-lg border bg-background p-3 transition-colors transition-shadow",
												isSelectedForCue && "border-primary bg-primary/5",
												isHighlightedAsJumpTarget && "ring-2 ring-lime-500 ring-offset-2 ring-offset-background"
											)}
										>
											<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
												<div className="flex min-w-0 items-center gap-2">
													<Badge variant="outline" title={`Participant ID ${block.user_id}`}>
														{getParticipantLabel(block.user_id)}
													</Badge>
													<span className="truncate text-sm font-medium">想法 #{block.id}</span>
												</div>
												<div className="flex items-center gap-2">
													{similarityReasonKind ? (
														<button
															type="button"
															className={cn(
																"inline-flex h-7 max-w-full shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
																SIMILARITY_REASON_TAG_CLASSES[similarityReasonKind]
															)}
															title={
																validRelatedBlockIds.length > 0
																	? `Jump to ${validRelatedBlockIds.length} related idea block${validRelatedBlockIds.length > 1 ? "s" : ""}`
																	: "No available related idea block to jump to"
															}
															onClick={() => jumpToIdeaBlocks(validRelatedBlockIds)}
															disabled={validRelatedBlockIds.length === 0}
														>
															<Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
															<span className="truncate">{getSimilarityReasonTagLabel(similarityReasonKind, similarityLinks.length)}</span>
														</button>
													) : (
														block.similarity_id && <Badge variant="secondary">similarity</Badge>
													)}
													<Button
														type="button"
														size="sm"
														variant={isCueSourceBlock ? "default" : isSelectedForCue ? "secondary" : "outline"}
														aria-pressed={isSelectedForCue}
														className="gap-1"
														onClick={() => toggleCueBlockSelection(block.id)}
														disabled={isCreatingManualCue || !isExperimentalCondition}
													>
														{isSelectedForCue && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
														{isCueSourceBlock ? "來源" : isSelectedForCue ? "已選取" : "選取"}
													</Button>
												</div>
											</div>
											<p className="text-sm font-semibold leading-6">{block.title || block.summary || "-"}</p>
											{block.summary && block.summary !== block.title && <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{block.summary}</p>}
											{similarityLinks.length > 0 && (
												<div className="mt-3 flex flex-wrap gap-1.5" aria-label={`Similarity cue links for idea block ${block.id}`}>
													{similarityLinks.map(link => {
														const linkKind: SimilarityReasonKind = link.isSameReason ? "same" : "different";
														const relatedBlock = ideaBlockById.get(link.relatedBlockId);
														const canJumpToRelatedBlock = isValidIdeaBlockJumpTarget(relatedBlock, link.relatedBlockId);
														const relatedParticipantLabel = relatedBlock ? getParticipantLabel(relatedBlock.user_id) : "Unknown participant";
														return (
															<button
																key={link.id}
																type="button"
																className={cn(
																	"inline-flex min-h-6 max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
																	SIMILARITY_REASON_TAG_CLASSES[linkKind]
																)}
																title={
																	canJumpToRelatedBlock
																		? `${SIMILARITY_REASON_LABELS[linkKind]} cue to idea block #${link.relatedBlockId}: ${link.relatedSummary}`
																		: `${SIMILARITY_REASON_LABELS[linkKind]} cue target #${link.relatedBlockId} is not available`
																}
																onClick={() => canJumpToRelatedBlock && jumpToIdeaBlocks([link.relatedBlockId])}
																disabled={!canJumpToRelatedBlock}
															>
																<span className="shrink-0">{SIMILARITY_REASON_LABELS[linkKind]}</span>
																<ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
																<span className="shrink-0 font-mono">#{link.relatedBlockId}</span>
																<span className="min-w-0 max-w-36 truncate font-medium">{relatedParticipantLabel}</span>
															</button>
														);
													})}
												</div>
											)}
											{block.transcript && <p className="mt-3 whitespace-pre-wrap border-t pt-3 text-xs leading-5 text-muted-foreground">{block.transcript}</p>}
										</article>
									);
								})}
							</div>
						) : (
							<EmptyState
								title={filtered ? "找不到符合的想法" : apiError ? "目前無法載入想法" : !lastApiLoadedAt ? "正在載入想法…" : "尚無想法區塊"}
								detail={filtered ? "請更換關鍵字或清除篩選。" : apiError ? "請確認連線，系統將自動重試。" : "參與者發言並產生想法後，會自動顯示在這裡。"}
							/>
						)}
					</div>
				</section>

				<aside aria-label="排序與紀錄" className={cn("relative min-h-0 min-w-0", view !== "records" && "max-xl:hidden")}>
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
						<header className="flex items-center justify-between gap-3 border-b p-3 short:p-0">
							<div className="grid w-full grid-cols-3 rounded-lg bg-muted p-1">
								<Button
									aria-pressed={activeTab === "ranking"}
									className={cn("px-1", activeTab === "ranking" && "bg-primary text-primary-foreground shadow-inner")}
									variant={activeTab === "ranking" ? "default" : "ghost"}
									onClick={() => setActiveTab("ranking")}
								>
									排序
								</Button>
								<Button
									aria-pressed={activeTab === "transcript"}
									className={cn("px-1", activeTab === "transcript" && "bg-primary text-primary-foreground shadow-inner")}
									variant={activeTab === "transcript" ? "default" : "ghost"}
									onClick={() => setActiveTab("transcript")}
								>
									逐字稿
								</Button>
								<Button
									aria-pressed={activeTab === "chat"}
									className={cn("px-1", activeTab === "chat" && "bg-primary text-primary-foreground shadow-inner")}
									variant={activeTab === "chat" ? "default" : "ghost"}
									onClick={() => setActiveTab("chat")}
								>
									聊天室
								</Button>
							</div>
						</header>

						<div key={activeTab} className="scroll-fade min-h-0 flex-1 overflow-y-auto p-3 short:p-1 !pb-5">
							{activeTab === "ranking" && (
								<div className="grid min-w-0 grid-cols-1 gap-3">
									<header className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<ClipboardList className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
											<h2 className="text-sm font-semibold">排序比較</h2>
										</div>
										{publicRankingSnapshot && (
											<div className="flex shrink-0 items-center gap-1.5">
												<Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={() => void copyRankings()} aria-label="複製排序到剪貼簿">
													{rankingsCopied ? <Check className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
													<span role="status">{rankingsCopied ? "已複製" : "複製"}</span>
												</Button>
												<Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" onClick={downloadRankings} aria-label="下載排序 CSV 檔">
													<Download className="h-3.5 w-3.5" aria-hidden="true" />
													下載
												</Button>
											</div>
										)}
									</header>
									{publicRankingSnapshot ? (
										<>
											{rankingsCopyFailed && <ErrorNotice>無法存取剪貼簿，請改用下載按鈕儲存 CSV。</ErrorNotice>}
											<RankingViewport count={privateRankingColumns.length}>
												<thead className="sticky top-0 z-20 bg-muted">
													<tr className="border-b bg-muted/60">
														<th className="sticky left-0 z-10 bg-muted px-1 py-2 font-semibold text-muted-foreground">#</th>
														<th className="sticky left-7 z-10 bg-muted px-2 py-2 font-semibold">
															<div className="flex min-w-0 items-center justify-between gap-2">
																<span className="truncate">Public</span>
																<span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-muted-foreground">r{publicRankingSnapshot.revision}</span>
															</div>
														</th>
														{privateRankingColumns.map(column => (
															<th key={column.key} className="px-1 py-1 text-center font-semibold">
																<div className="grid justify-items-center gap-0.5">
																	<span>{column.label}</span>
																	<span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-muted-foreground">r{column.revision}</span>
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
																<span className="block whitespace-normal rounded-md bg-muted px-1 py-1 font-medium">
																	{rankingLabels[publicRankingItems[rowIndex]] || publicRankingItems[rowIndex] || "-"}
																</span>
															</td>
															{privateRankingColumns.map(column => {
																const publicItemId = publicRankingItems[rowIndex];
																const privateOnlyItemId = getAdminRankingPrivateOnlyItemId({ publicItemId, privateItems: column.items, rowIndex });
																const conflict = getRankConflict(publicItemId, rowIndex + 1, column.rankIndexById);
																const privateOnlyLabel = privateOnlyItemId ? (rankingLabels[privateOnlyItemId] ?? privateOnlyItemId) : null;
																return (
																	<td key={column.key} className="px-1 py-1 text-center align-middle">
																		{privateOnlyLabel ? (
																			<span className="block whitespace-normal rounded-md bg-muted px-2 py-1 text-left font-medium" title={privateOnlyLabel}>
																				{privateOnlyLabel}
																			</span>
																		) : (
																			<span
																				className={cn(
																					"inline-flex min-h-6 min-w-8 items-center justify-center rounded-md px-1.5 py-1 font-medium text-muted-foreground",
																					!conflict?.isConflict && "bg-muted/60",
																					conflict?.isConflict && "ring-1 ring-muted-foreground/30"
																				)}
																				title={conflict ? `與 Public 排序差 ${conflict.amount} 位` : undefined}
																			>
																				{conflict && conflict.amount > 0 ? (
																					<span
																						className={cn(
																							"inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold",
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
																					<span className="text-muted-foreground" aria-hidden="true">
																						-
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
										<EmptyState title={adminConnected ? "等待排序資料" : "無法同步排序"} detail={adminConnected ? "會議開始排序後，會自動顯示公開與個人排序。" : "請確認網路後重新連線。"} />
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
										<Badge variant="outline">{filteredTranscripts.length}</Badge>
									</header>
									{apiError && <ErrorNotice>逐字稿同步失敗，系統會自動重試。</ErrorNotice>}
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
														<span className="text-xs text-muted-foreground">{formatApiTime(item.time_stamp)}</span>
													</div>
													<p className="whitespace-pre-wrap break-words leading-5">{item.transcript}</p>
												</article>
											))}
										</div>
									) : (
										<EmptyState
											title={filtered ? "找不到符合的逐字稿" : apiError ? "無法載入逐字稿" : "尚無逐字稿"}
											detail={filtered ? "請更換關鍵字或清除篩選。" : apiError ? "請確認網路連線。" : "請確認參與者已開啟麥克風，發言後會自動顯示逐字稿。"}
										/>
									)}
								</div>
							)}

							{activeTab === "chat" && (
								<div className="grid min-w-0 grid-cols-1 gap-3">
									<header className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<MessageSquare className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
											<h2 className="text-sm font-semibold">聊天室</h2>
										</div>
										<Badge variant="outline">{publicChatMessages.length}</Badge>
									</header>
									{chatLoadFailed && (
										<ErrorNotice>
											無法取得聊天紀錄。
											<Button size="sm" variant="outline" onClick={() => void loadChatHistory()}>
												重新載入
											</Button>
										</ErrorNotice>
									)}
									{chatLoading && !publicChatMessages.length ? (
										<p role="status" className="text-sm text-slate-600">
											正在載入聊天紀錄…
										</p>
									) : !publicChatMessages.length && !chatLoadFailed ? (
										<EmptyState title="尚無公開訊息" detail={adminConnected ? "在下方輸入訊息即可開始討論。" : "請重新連線後再傳送訊息。"} />
									) : (
										publicChatMessages.length > 0 && <PublicChatMessages messages={publicChatMessages} />
									)}
								</div>
							)}
						</div>

						{activeTab === "chat" && (
							<footer aria-live="polite" className="shrink-0 border-t bg-card p-3 [&_textarea]:max-h-[25dvh] [&_textarea]:overflow-y-auto [&_textarea]:placeholder:text-slate-600">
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

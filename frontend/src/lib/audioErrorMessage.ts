import { AUDIO_TRANSCRIPT_STALL_MESSAGE } from "./audioTranscriptWatchdog.ts";

export const AUDIO_TRANSCRIPTION_DISABLED_MESSAGE = "Audio transcription is disabled for this role.";
export const AUDIO_TRANSCRIPTION_PENDING_MESSAGE = "Waiting for participant role before starting audio.";

/**
 * What still works while the error lasts.
 * - `blocked`: the browser has no usable microphone, so neither whispering nor speaking publicly works.
 * - `unrecorded`: the recording service is down. Whispers are lost, but public speech may still reach the call.
 * - `stalled`: sound arrives, but no transcript has come back for it, so nobody can say that it is recorded.
 */
export type AudioCaptureState = "ok" | "blocked" | "unrecorded" | "stalled";

export interface AudioErrorDescription {
	tone: "info" | "error";
	title: string;
	detail: string;
	canRetry: boolean;
	capture: AudioCaptureState;
}

/** Turns a raw browser or gateway error into a cause and a next step the person in the meeting can act on. */
export function describeAudioError(message: string, isStreaming = true): AudioErrorDescription {
	if (message === AUDIO_TRANSCRIPTION_DISABLED_MESSAGE) {
		return { tone: "info", title: "這個連線不使用麥克風", detail: "不會收音，也不會產生逐字稿。", canRetry: false, capture: "blocked" };
	}
	if (message === AUDIO_TRANSCRIPTION_PENDING_MESSAGE) {
		return { tone: "info", title: "正在準備麥克風", detail: "連線完成後會自動開始。", canRetry: true, capture: "unrecorded" };
	}
	// Once the stream has closed after a stall, no sound arrives either, so it is a plain interruption.
	if (message === AUDIO_TRANSCRIPT_STALL_MESSAGE && isStreaming) {
		return { tone: "error", title: "逐字稿暫時沒有更新", detail: "麥克風有收到聲音，請重新連線音訊。", canRetry: true, capture: "stalled" };
	}
	if (/permission|notallowed|denied/i.test(message)) {
		return { tone: "error", title: "麥克風權限未開啟", detail: "請在瀏覽器網址列允許麥克風，再重新連線音訊。", canRetry: true, capture: "blocked" };
	}
	if (/device not found|notfound|no.*microphone/i.test(message)) {
		return { tone: "error", title: "找不到麥克風", detail: "請接上或選擇麥克風，再重新連線音訊。", canRetry: true, capture: "blocked" };
	}
	if (/notreadable|could not start|in use/i.test(message)) {
		return { tone: "error", title: "麥克風正被其他程式使用", detail: "請關閉其他使用麥克風的程式，再重新連線音訊。", canRetry: true, capture: "blocked" };
	}
	return { tone: "error", title: "語音紀錄中斷", detail: "說的話暫時不會產生逐字稿，可以先改用文字輸入。", canRetry: true, capture: "unrecorded" };
}

interface OwnMicStatusInput {
	micMode: "public" | "private";
	capture: AudioCaptureState;
	isStreaming: boolean;
	isConnected: boolean;
	isDisabledForRole: boolean;
	isCallConnected: boolean;
}

/** One plain sentence about the participant's own microphone, separate from who else is speaking. */
export function describeOwnMicStatus({ micMode, capture, isStreaming, isConnected, isDisabledForRole, isCallConnected }: OwnMicStatusInput): string {
	if (isDisabledForRole) {
		return "不使用麥克風";
	}
	if (capture === "blocked") {
		return "麥克風無法使用";
	}
	if (micMode === "public" && !isCallConnected) {
		return "視訊未連線，其他人聽不到你";
	}
	if (capture === "unrecorded") {
		return micMode === "public" ? "公開發言中，沒有逐字稿" : "悄悄話沒有被記錄";
	}
	if (!isStreaming) {
		return isConnected ? "麥克風準備中" : "尚未收音，等待連線";
	}
	if (capture === "stalled") {
		return micMode === "public" ? "逐字稿未更新，公開發言中" : "逐字稿未更新，有收音";
	}
	return micMode === "public" ? "正在公開發言，結束後回到悄悄話" : "正在記錄悄悄話";
}

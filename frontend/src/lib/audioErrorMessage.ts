import { AUDIO_TRANSCRIPT_STALL_MESSAGE } from "./audioTranscriptWatchdog.ts";

export const AUDIO_TRANSCRIPTION_DISABLED_MESSAGE = "Audio transcription is disabled for this role.";
export const AUDIO_TRANSCRIPTION_PENDING_MESSAGE = "Waiting for participant role before starting audio.";

export interface AudioErrorDescription {
	tone: "info" | "error";
	title: string;
	detail: string;
	canRetry: boolean;
	/** False when nothing the participant says is being recorded. */
	isCapturing: boolean;
}

const WORKSPACE_STILL_AVAILABLE = "排序、文字輸入與聊天室仍可使用。";

/** Turns a raw browser or gateway error into a cause and a next step the person in the meeting can act on. */
export function describeAudioError(message: string): AudioErrorDescription {
	if (message === AUDIO_TRANSCRIPTION_DISABLED_MESSAGE) {
		return { tone: "info", title: "這個連線不使用麥克風", detail: "不會收音，也不會產生逐字稿。", canRetry: false, isCapturing: false };
	}
	if (message === AUDIO_TRANSCRIPTION_PENDING_MESSAGE) {
		return { tone: "info", title: "正在準備麥克風", detail: "連線完成後會自動開始。", canRetry: true, isCapturing: false };
	}
	if (message === AUDIO_TRANSCRIPT_STALL_MESSAGE) {
		return { tone: "error", title: "逐字稿暫時沒有更新", detail: "麥克風有收到聲音，請重新連線音訊。", canRetry: true, isCapturing: true };
	}
	if (/permission|notallowed|denied/i.test(message)) {
		return { tone: "error", title: "麥克風權限未開啟", detail: "請在瀏覽器網址列允許麥克風，再重新連線音訊。", canRetry: true, isCapturing: false };
	}
	if (/device not found|notfound|no.*microphone/i.test(message)) {
		return { tone: "error", title: "找不到麥克風", detail: "請接上或選擇麥克風，再重新連線音訊。", canRetry: true, isCapturing: false };
	}
	if (/notreadable|could not start|in use/i.test(message)) {
		return { tone: "error", title: "麥克風正被其他程式使用", detail: "請關閉其他使用麥克風的程式，再重新連線音訊。", canRetry: true, isCapturing: false };
	}
	return { tone: "error", title: "音訊連線中斷", detail: `目前沒有收音。${WORKSPACE_STILL_AVAILABLE}`, canRetry: true, isCapturing: false };
}

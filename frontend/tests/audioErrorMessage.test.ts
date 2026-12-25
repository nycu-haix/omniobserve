import assert from "node:assert/strict";
import test from "node:test";
import { AUDIO_TRANSCRIPTION_DISABLED_MESSAGE, describeAudioError, describeOwnMicStatus } from "../src/lib/audioErrorMessage.ts";
import { AUDIO_TRANSCRIPT_STALL_MESSAGE } from "../src/lib/audioTranscriptWatchdog.ts";

test("a role without transcription gets neutral information and no retry", () => {
	const description = describeAudioError(AUDIO_TRANSCRIPTION_DISABLED_MESSAGE);
	assert.equal(description.tone, "info");
	assert.equal(description.canRetry, false);
});

test("browser microphone failures name the cause", () => {
	assert.equal(describeAudioError("Permission denied").title, "麥克風權限未開啟");
	assert.equal(describeAudioError("Requested device not found").title, "找不到麥克風");
	assert.equal(describeAudioError("Could not start audio source").title, "麥克風正被其他程式使用");
	assert.equal(describeAudioError(AUDIO_TRANSCRIPT_STALL_MESSAGE).title, "逐字稿暫時沒有更新");
});

test("unknown gateway errors do not leak technical text", () => {
	const description = describeAudioError("Audio WebSocket error. Check backend or nginx proxy.");
	assert.equal(description.title, "語音紀錄中斷");
	assert.doesNotMatch(description.detail, /nginx|WebSocket/);
});

test("own mic status never claims to record when nothing is captured", () => {
	const base = { isStreaming: true, isConnected: true, isDisabledForRole: false, isCallConnected: true } as const;
	assert.equal(describeOwnMicStatus({ ...base, micMode: "private", capture: "ok" }), "正在記錄悄悄話");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "private", capture: "unrecorded" }), "悄悄話沒有被記錄");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "public", capture: "blocked" }), "麥克風無法使用");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "private", capture: "ok", isStreaming: false }), "麥克風準備中");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "private", capture: "ok", isStreaming: false, isConnected: false }), "尚未收音，等待連線");
});

test("public speech is still described as public when only the transcript is missing", () => {
	assert.match(describeOwnMicStatus({ micMode: "public", capture: "unrecorded", isStreaming: false, isConnected: true, isDisabledForRole: false, isCallConnected: true }), /公開發言中/);
});

test("public speech without a call says that nobody can hear it", () => {
	assert.equal(describeOwnMicStatus({ micMode: "public", capture: "ok", isStreaming: true, isConnected: true, isDisabledForRole: false, isCallConnected: false }), "視訊未連線，其他人聽不到你");
});

test("the status does not claim to record while transcripts have stalled", () => {
	const { capture } = describeAudioError(AUDIO_TRANSCRIPT_STALL_MESSAGE);
	const base = { capture, isStreaming: true, isConnected: true, isDisabledForRole: false, isCallConnected: true } as const;
	assert.equal(describeOwnMicStatus({ ...base, micMode: "private" }), "逐字稿未更新，有收音");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "public" }), "逐字稿未更新，公開發言中");
	assert.equal(describeOwnMicStatus({ ...base, micMode: "public", isCallConnected: false }), "視訊未連線，其他人聽不到你");
});

test("a stream that closes after a stall counts as an interruption", () => {
	const { capture, title } = describeAudioError(AUDIO_TRANSCRIPT_STALL_MESSAGE, false);
	assert.equal(title, "語音紀錄中斷");
	assert.equal(describeOwnMicStatus({ capture, micMode: "private", isStreaming: false, isConnected: true, isDisabledForRole: false, isCallConnected: true }), "悄悄話沒有被記錄");
});

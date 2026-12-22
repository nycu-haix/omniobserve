import assert from "node:assert/strict";
import test from "node:test";
import { AUDIO_TRANSCRIPTION_DISABLED_MESSAGE, describeAudioError } from "../src/lib/audioErrorMessage.ts";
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
	assert.equal(description.title, "音訊連線中斷");
	assert.doesNotMatch(description.detail, /nginx|WebSocket/);
});

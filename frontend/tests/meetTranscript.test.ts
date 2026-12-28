import assert from "node:assert/strict";
import test from "node:test";
import { SpeakerHistory, transcriptText } from "../src/meeting/transcript.ts";

const a = { id: "a", name: "主持人" },
	b = { id: "b", name: "與會者" };
test("match delayed recognition to the voice at capture time, not the current speaker", () => {
	const history = new SpeakerHistory();
	history.add(1000, [a]);
	history.add(1064, []);
	history.add(1128, [a]);
	history.add(1192, [b]);
	assert.deepEqual(history.lookup(0, 2), { at: 1000, speaker: a });
	assert.deepEqual(history.lookup(3, 3), { at: 1192, speaker: b });
	assert.deepEqual(history.lookup(0, 3), { at: 1000 });
});
test("overlapping speech, anonymous inputs and evicted frames stay unattributed", () => {
	const history = new SpeakerHistory();
	history.add(1000, [a, b]);
	history.add(1064, [undefined]);
	assert.deepEqual(history.lookup(0, 0), { at: 1000 });
	assert.deepEqual(history.lookup(1, 1), { at: 1064 });
	for (let i = 0; i < 1024; i++) history.add(1400 + i * 64, [b]);
	assert(!("speaker" in history.lookup(0, 0)));
	assert.deepEqual(history.lookup(1025, 1025), { at: 1400 + 1023 * 64, speaker: b });
});
test("each transcript exports only its own speech and explicitly marks interrupted files", () => {
	const text = transcriptText({
		interrupted: true,
		started: 1000,
		lines: [
			{ at: 1000, id: "1", text: "早安", speaker: a },
			{ at: 2000, id: "2", text: "大家好" }
		]
	});
	assert.match(text, /轉錄中斷/);
	assert.match(text, /\[\d\d:\d\d:\d\d\] 主持人\u3000早安/);
	assert.match(text, /會議音訊\u3000大家好/);
	assert.doesNotMatch(transcriptText({ interrupted: false, started: 3000, lines: [] }), /轉錄中斷|早安|大家好/);
});

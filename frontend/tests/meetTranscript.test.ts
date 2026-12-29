import assert from "node:assert/strict";
import test from "node:test";
import { SpeakerLabels, SpeakerTracks } from "../src/meeting/speakerTracks.ts";
import { addPhrases, transcriptText } from "../src/meeting/transcript.ts";

const a = { id: "a", name: "主持人" },
	b = { id: "b", name: "與會者" };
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

test("results are bound to the original participant across track replacement and delayed responses", () => {
	const tracks = new SpeakerTracks();
	assert.equal(tracks.input(a), 0);
	tracks.tick(1024);
	assert.equal(tracks.input(b), 1);
	assert.equal(tracks.input({ ...a }), 0);
	assert.deepEqual(tracks.segment(2, 0), { at: 1024, frame: 0, speaker: b });
	assert.deepEqual(tracks.segment(1, 0), { at: 1024, frame: 0, speaker: a });
	for (let i = 1; i <= 1024; i++) tracks.tick(1024 + 64 * i);
	assert.deepEqual(tracks.segment(1, 0), { at: 1024, frame: 0, speaker: a });
	assert.throws(() => tracks.segment(3, 0));
	assert.throws(() => tracks.segment(1, 2048));
});

test("different participants with identical display names remain distinct on exports", () => {
	const tracks = new SpeakerTracks();
	tracks.input(a);
	tracks.input({ ...b, name: a.name });
	tracks.tick(1000);
	const lines = [1, 2].map(i => ({ ...tracks.segment(i, 0), id: String(i), text: "同時發言" }));
	assert.notEqual(lines[0].speaker.name, lines[1].speaker.name);
	assert.match(transcriptText({ started: 1000, lines, interrupted: false }), /主持人（2）/);
});

test("caption restarts retain duplicate names even when the original participant has left", () => {
	const labels = new SpeakerLabels();
	const first = new SpeakerTracks(labels);
	first.input(a);
	const other = { ...b, name: a.name };
	first.input(other);
	first.tick(1000);
	const restarted = new SpeakerTracks(labels);
	assert.equal(restarted.input(other), 0);
	restarted.tick(2000);
	assert.equal(restarted.segment(1, 0).speaker.name, first.segment(2, 0).speaker.name);
	assert.notEqual(restarted.segment(1, 0).speaker.name, first.segment(1, 0).speaker.name);
});

test("successive speech frames delivered within the same millisecond keep capture order", () => {
	const tracks = new SpeakerTracks();
	tracks.input(a);
	tracks.input(b);
	tracks.tick(1000);
	tracks.tick(1000);
	const earlier = { ...tracks.segment(2, 0), id: "1", text: "可以嗎" };
	const later = { ...tracks.segment(1, 1), id: "2", text: "好" };
	assert.deepEqual(addPhrases([later], earlier), [earlier, later]);
});

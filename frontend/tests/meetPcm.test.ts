import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

function createProcessor(separate = true) {
	const frames: (Int16Array | null)[] = [];
	const port = {
		onmessage: () => {},
		postMessage: (chunk: ArrayBuffer | null) => frames.push(chunk && new Int16Array(chunk))
	};
	class Processor {
		port = port;
	}
	type Worklet = { process(inputs: number[][][], outputs: Float32Array[][]): boolean };
	let worklet: Worklet;
	runInNewContext(readFileSync(new URL("../src/meeting/pcm.worklet.js", import.meta.url), "utf8"), {
		AudioWorkletProcessor: Processor,
		registerProcessor: (_: string, Node: new (options: object) => Worklet) => {
			worklet = new Node({ processorOptions: { separate } });
		}
	});
	const speaker = new Float32Array(128);
	return { frames, speaker, render: (inputs: number[][][]) => worklet.process(inputs, [[speaker]]), stop: port.onmessage };
}

test("opposite signals survive simultaneous speech, skip silent sources and flush the tail without playback", () => {
	const { frames, speaker, render, stop } = createProcessor();
	for (let i = 0; i < 8; i++) render([]);
	const first = new Array(128).fill(0);
	first.splice(0, 3, 1.5, -1, 0.25);
	render([[first], [], [first.map(x => -x)]]);
	stop();
	const tail = new Int16Array(2050);
	tail.set([1, 32767, -32767, 8191]);
	tail.set([3, -32767, 32767, -8191], 1025);
	assert.deepEqual(frames, [new Int16Array([0]), tail, null]);
	assert.equal(render([[first]]), false);
	assert.deepEqual(speaker, new Float32Array(128));
});

test("sparse tracks use the same frame clock, with quiet samples preserved beyond the old 31-speaker limit", () => {
	const { frames, render, stop } = createProcessor();
	const samples = new Array(128).fill(0.006);
	for (let i = 0; i < 8; i++) {
		const channels: number[][][] = Array.from({ length: 100 }, () => []);
		channels[99] = [samples];
		if (i === 2) channels[0] = [samples];
		render(channels);
	}
	for (let i = 0; i < 8; i++) render([[samples.map(() => 0)]]);
	stop();
	const first = new Int16Array(2050);
	first[0] = 1;
	first.fill(Math.trunc(0.006 * 32767), 257, 385);
	first[1025] = 100;
	first.fill(Math.trunc(0.006 * 32767), 1026);
	assert.deepEqual(frames, [first, new Int16Array([0]), null]);
});

test("private dictation remains plain mono and has no speaker number", () => {
	const { frames, render, stop } = createProcessor(false);
	for (let i = 0; i < 8; i++) render([]);
	render([[new Array(128).fill(0.5)]]);
	stop();
	assert.deepEqual(frames, [new Int16Array(1024), new Int16Array(1024).fill(16383, 0, 128), null]);
});

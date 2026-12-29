import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

function createProcessor() {
	const frames: (Int16Array | null)[] = [];
	const activity: number[][] = [];
	const port = {
		onmessage: () => {},
		postMessage: (chunk: { frame: ArrayBuffer; active: number[] } | null) => {
			frames.push(chunk && new Int16Array(chunk.frame));
			if (chunk) activity.push([...chunk.active]);
		}
	};
	class Processor {
		port = port;
	}
	type Worklet = { process(inputs: number[][][], outputs: Float32Array[][]): boolean };
	let worklet: Worklet;
	runInNewContext(readFileSync(new URL("../src/meeting/pcm.worklet.js", import.meta.url), "utf8"), {
		AudioWorkletProcessor: Processor,
		registerProcessor: (_: string, Node: new () => Worklet) => {
			worklet = new Node();
		}
	});
	const speaker = new Float32Array(128);
	return { frames, activity, speaker, render: (inputs: number[][][]) => worklet.process(inputs, [[speaker]]), stop: port.onmessage };
}

test("meeting PCM clips a mono mix, outputs silence and flushes the last partial frame before stop", () => {
	const { frames, activity, speaker, render, stop } = createProcessor();
	for (let i = 0; i < 8; i++) render([]);
	const first = new Array(128).fill(0),
		second = new Array(128).fill(0);
	first.splice(0, 3, 0.9, -1, 0.25);
	second.splice(0, 3, 0.5, -1, 0.25);
	render([[first], [], [second]]);
	stop();
	const tail = new Int16Array(1024);
	tail.set([32767, -32767, 16383]);
	assert.deepEqual(frames, [new Int16Array(1024), tail, null]);
	assert.deepEqual(speaker, new Float32Array(128));
	assert.deepEqual(activity, [[], [0, 2]]);
});

test("a quiet voice changing level activates its own channel, steady low noise and silent frames do not", () => {
	const { frames, activity, speaker, render, stop } = createProcessor();
	const silent = new Array(128).fill(0);
	const weak = Array.from({ length: 128 }, (_, i) => 0.006 * Math.sin((2 * Math.PI * i) / 32));
	for (let i = 0; i < 8; i++) render([[silent], [silent]]);
	for (let i = 0; i < 8; i++) render([[weak], [i < 4 ? weak : silent]]);
	for (let i = 0; i < 8; i++) render([[i < 4 ? weak : silent], [weak]]);
	for (let i = 0; i < 8; i++) render([[weak], [weak]]);
	stop();
	assert.deepEqual(activity, [[], [1], [0], []]);
	assert.deepEqual(frames[0], new Int16Array(1024));
	assert.equal(frames[1]![8], Math.trunc(0.012 * 32767));
	assert.equal(frames.length, 5);
	assert.equal(frames.at(-1), null);
	assert.deepEqual(speaker, new Float32Array(128));
});

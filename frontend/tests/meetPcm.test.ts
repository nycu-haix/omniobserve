import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

test("meeting PCM clips a mono mix, outputs silence and flushes the last partial frame before stop", () => {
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
	for (let i = 0; i < 8; i++) worklet!.process([], [[speaker]]);
	const first = new Array(128).fill(0),
		second = new Array(128).fill(0);
	first.splice(0, 3, 0.9, -1, 0.25);
	second.splice(0, 3, 0.5, -1, 0.25);
	worklet!.process([[first], [], [second]], [[speaker]]);
	port.onmessage();
	const tail = new Int16Array(1024);
	tail.set([32767, -32767, 16383]);
	assert.deepEqual(frames, [new Int16Array(1024), tail, null]);
	assert.deepEqual(speaker, new Float32Array(128));
	assert.deepEqual(activity, [[], [0, 2]]);
});

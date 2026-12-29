import assert from "node:assert/strict";
import test from "node:test";
import { measureNetwork } from "../src/meeting/network.ts";

function stats(timestamp: number, ...rows: Array<Record<string, unknown> & { id: string }>) {
	return new Map(rows.map(row => [row.id, { timestamp, ...row }]));
}
const camera = { id: "out", type: "outbound-rtp", kind: "video", frameWidth: 1280, frameHeight: 720 };
const incoming = { id: "in", type: "inbound-rtp", kind: "video", frameWidth: 640, frameHeight: 360 };
test("measure actual camera and presentation frame deltas separately, even when stream IDs overlap", () => {
	const prior = stats(1000, { ...camera, framesEncoded: 19, bytesSent: 10000 });
	const result = measureNetwork(
		[prior, prior],
		[
			stats(1500, { ...camera, framesEncoded: 34, bytesSent: 110000, qualityLimitationReason: "cpu" }),
			stats(3000, { ...camera, frameHeight: 1080, frameWidth: 1920, framesEncoded: 49, bytesSent: 210000, qualityLimitationReason: "bandwidth" })
		]
	);
	assert.deepEqual(result.camera, { width: 1280, height: 720, fps: 30, limit: "cpu" });
	assert.deepEqual(result.screen, { width: 1920, height: 1080, fps: 15, limit: "bandwidth" });
	assert.equal(result.up, 2400);
	assert.equal(result.sharing, true);
});
test("use the largest actively decoded video and aggregate packet loss and throughput over all received streams", () => {
	const small = { ...incoming, id: "thumbnail", frameWidth: 320, frameHeight: 180 };
	const stale = { ...incoming, id: "stale", frameWidth: 1920, frameHeight: 1080, framesDecoded: 45 };
	const audio = { ...incoming, id: "voice", kind: "audio" };
	const old = [small, incoming, audio].map(track => ({ ...track, framesDecoded: 25, packetsLost: 2, packetsReceived: 50, bytesReceived: 5000 }));
	const next = [small, incoming, audio].map((track, i) => ({ ...track, framesDecoded: 35 + i, packetsLost: i === 0 ? 5 : 2, packetsReceived: 149, bytesReceived: 15000 }));
	const result = measureNetwork([stats(1000, stale, ...old)], [stats(2000, stale, ...next)]);
	assert.deepEqual(result.received, { width: 640, height: 360, fps: 11 });
	assert.equal(result.loss, 1);
	assert.equal(result.down, 240);
});
test("ignore obsolete ICE pairs and keep candidate details private", () => {
	const transport = { type: "transport", id: "network", selectedCandidatePairId: "selected" };
	const pair = { type: "candidate-pair", state: "succeeded", address: "example.invalid", id: "selected", currentRoundTripTime: 0.011 };
	const old = stats(1000);
	const result = measureNetwork([old, old], [stats(2000, transport, pair, { ...pair, id: "inactive", currentRoundTripTime: 0.555 }), stats(2000, transport, { ...pair, currentRoundTripTime: 0.035 })]);
	assert.equal(result.rtt, 35);
	assert.doesNotMatch(JSON.stringify(result), /selected|network|example\.invalid/);
});
test("a stopped layer, new connection, stalled sample or reset counter cannot reuse an old resolution", () => {
	const prior = stats(1000, { ...camera, framesEncoded: 120, framesSent: 120, bytesSent: 4000 });
	for (const current of [
		stats(1000, { ...camera, framesEncoded: 180 }),
		stats(2000, { ...camera, framesEncoded: 155, framesSent: 120 }),
		stats(2000, { ...camera, framesEncoded: 5 }),
		stats(2000, { ...camera, framesEncoded: 130, active: false }),
		stats(9000, { ...camera, framesEncoded: 180 }),
		undefined
	]) {
		const result = measureNetwork([prior], [current]);
		assert.equal(result.camera, undefined);
		assert.equal(result.sharing, false);
		assert.equal(result.loss, undefined);
		assert.equal(result.up, undefined);
	}
	assert.equal(measureNetwork([], [prior]).camera, undefined);
});

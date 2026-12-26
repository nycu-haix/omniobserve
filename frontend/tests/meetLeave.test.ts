import assert from "node:assert/strict";
import test from "node:test";
import { leaveConference } from "../src/meeting/leave.ts";

test("Leaving during ICE setup closes the original transport after Jitsi drops its reference", async () => {
	const steps: string[] = [];
	const peer = { signalingState: "stable" as const, close: () => steps.push("close") };
	let session: { peerconnection: typeof peer } | null = { peerconnection: peer };
	await leaveConference({
		getActivePeerConnection: () => session,
		async leave() {
			session = null;
			steps.push("leave");
		}
	});
	assert.deepEqual(steps, ["leave", "close"]);
});

test("Normal leave does not close a transport twice and failed leave still releases it", async () => {
	let closed = 0;
	const peer = { signalingState: "closed" as RTCSignalingState, close: () => closed++ };
	const getActivePeerConnection = () => ({ peerconnection: peer });
	await leaveConference({ getActivePeerConnection, leave: async () => {} });
	assert.equal(closed, 0);
	peer.signalingState = "stable";
	await assert.rejects(
		leaveConference({
			getActivePeerConnection,
			leave: async () => {
				throw new Error("disconnected");
			}
		}),
		/disconnected/
	);
	assert.equal(closed, 1);
});

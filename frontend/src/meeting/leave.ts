export interface MeetingTransport {
	getActivePeerConnection?(): { peerconnection?: Pick<RTCPeerConnection, "signalingState" | "close"> } | null;
	leave(): Promise<void>;
}

export async function leaveConference(room: MeetingTransport) {
	// Jitsi drops its session reference on leave. During ICE setup its queued close can stall.
	const peer = room.getActivePeerConnection?.()?.peerconnection;
	try {
		await room.leave();
	} finally {
		if (peer && peer.signalingState !== "closed") peer.close();
	}
}

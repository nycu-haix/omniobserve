type Reports = readonly (RTCStatsReport | undefined)[];
type Video = {
	width: number;
	height: number;
	fps: number;
	limit?: "cpu" | "bandwidth";
};

function delta(before?: number, after?: number) {
	if (before === undefined || after === undefined || after < before) return;
	return after - before;
}

// Keep snapshots separate. The camera and the presentation can have matching
// report IDs on different peer connections. Never expose either set of IDs.
export function measureNetwork(before: Reports, after: Reports) {
	let camera: Video | undefined, screen: Video | undefined, received: Video | undefined;
	let up: number | undefined, down: number | undefined, rtt: number | undefined;
	let lost = 0,
		delivered = 0;
	for (const [index, report] of after.entries()) {
		const prior = before[index];
		if (!report || !prior) continue;
		for (const row of report.values()) {
			if (row.type === "transport") {
				const pair = report.get(row.selectedCandidatePairId);
				if (pair?.state === "succeeded" && pair.currentRoundTripTime !== undefined) rtt = Math.max(rtt ?? 0, Math.round(pair.currentRoundTripTime * 1000));
				continue;
			}
			const outbound = row.type === "outbound-rtp";
			if ((!outbound && row.type !== "inbound-rtp") || row.active === false) continue;
			const old = prior.get(row.id);
			if (!old || old.ssrc !== row.ssrc || old.type !== row.type) continue;
			const ms = row.timestamp - old.timestamp;
			if (!(ms > 0) || ms > 4000) continue;
			const bytes = outbound ? delta(old.bytesSent, row.bytesSent) : delta(old.bytesReceived, row.bytesReceived);
			if (bytes !== undefined) {
				const kbps = (bytes * 8) / ms;
				if (outbound) up = (up ?? 0) + kbps;
				else down = (down ?? 0) + kbps;
			}
			if (!outbound) {
				const packets = delta(old.packetsReceived, row.packetsReceived);
				if (packets !== undefined && old.packetsLost !== undefined && row.packetsLost !== undefined) {
					delivered += packets;
					// Late arrivals can reduce the cumulative loss counter.
					lost += Math.max(0, row.packetsLost - old.packetsLost);
				}
			}
			if (row.kind !== "video") continue;
			const frames = outbound ? delta(old.framesSent ?? old.framesEncoded, row.framesSent ?? row.framesEncoded) : delta(old.framesDecoded, row.framesDecoded);
			// A stopped sender can continue reporting its last resolution indefinitely.
			if (!frames || !row.frameWidth || !row.frameHeight) continue;
			const best = !outbound ? received : index === 0 ? camera : screen;
			if (best && best.width * best.height >= row.frameWidth * row.frameHeight) continue;
			const video: Video = { width: row.frameWidth, height: row.frameHeight, fps: Math.round(row.framesPerSecond || (frames * 1000) / ms) };
			if (row.qualityLimitationReason === "cpu" || row.qualityLimitationReason === "bandwidth") video.limit = row.qualityLimitationReason;
			if (!outbound) received = video;
			else if (index === 0) camera = video;
			else screen = video;
		}
	}
	return { camera, screen, received, sharing: !!after[1], up, down, rtt, loss: lost + delivered ? (100 * lost) / (lost + delivered) : undefined };
}

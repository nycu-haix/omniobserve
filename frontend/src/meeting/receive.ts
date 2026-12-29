import type { ReceiveQuality } from "./quality";

// A JVB endpoint in Omni Meet publishes one video source. Giving the bridge
// no constraints leaves even a pinned HD camera at its 180p thumbnail layer.
export function receiverConstraints(quality: ReceiveQuality, ownShare = "", presentations: string[] = [], cameras = 1, pin = "", pinnedPresentation = "") {
	const maxHeight = quality === "auto" ? (presentations.length || cameras > 4 ? 360 : cameras > 1 ? 720 : 1080) : quality;
	const constraints: Record<string, { maxHeight: number }> = {};
	const ordered = presentations.filter(id => id !== ownShare);
	const selected = ordered.indexOf(pinnedPresentation);
	if (selected > 0) ordered.unshift(...ordered.splice(selected, 1));
	const onStageSources = ordered.map(id => id + "-v0");
	for (const source of onStageSources) constraints[source] = { maxHeight: quality === "auto" ? 2160 : quality };
	if (pin) {
		const source = pin + "-v0";
		constraints[source] = { maxHeight: quality === "auto" ? 1080 : quality };
		onStageSources.unshift(source);
	}
	if (ownShare) constraints[ownShare + "-v0"] = { maxHeight: 0 };
	return { lastN: maxHeight ? -1 : 0, defaultConstraints: { maxHeight }, constraints, onStageSources, selectedSources: onStageSources };
}

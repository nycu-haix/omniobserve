const ROOM_NAME_TAIL_LENGTH = 9;
// Firefox has this only from version 125 on.
const graphemeSegmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter() : null;

/** Splits off the end of a room name without cutting an emoji or combined character in half. */
export function splitRoomName(roomName: string, segmenter = graphemeSegmenter) {
	if (!segmenter) return [roomName, ""];
	const characters = Array.from(segmenter.segment(roomName), part => part.segment);
	return [characters.slice(0, -ROOM_NAME_TAIL_LENGTH).join(""), characters.slice(-ROOM_NAME_TAIL_LENGTH).join("")];
}

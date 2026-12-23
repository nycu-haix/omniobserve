/** Distance between the bottom of the window and the floating cues (`bottom-28`). */
const CUE_BOTTOM_OFFSET = 112;
export const CUE_GAP = 8;
const WINDOW_MARGIN = 16;
/** At least one idea stays visible above the cues. */
export const MIN_VISIBLE_IDEA_LIST_HEIGHT = 56;
export interface FloatingCuePlacement {
	/** True when list and cues cannot share the column; the cues then stand next to it. */
	isBeside: boolean;
	/** Above this height the similarity cues scroll. */
	maxCuesHeight: number;
	/** Above this height the notices scroll, so that the newest cue always has room. */
	maxNoticesHeight: number;
}

/** `cardHeights` are the similarity cues from oldest to newest. The newest two are always shown in full. */
export function placeFloatingCues({
	windowHeight,
	listTop,
	noticesHeight,
	cardHeights
}: {
	windowHeight: number;
	listTop: number;
	noticesHeight: number;
	cardHeights: number[];
}): FloatingCuePlacement {
	const bottom = windowHeight - CUE_BOTTOM_OFFSET;
	const newestTwo = cardHeights.slice(-2);
	const newestTwoHeight = newestTwo.reduce((sum, height) => sum + height, 0) + Math.max(0, newestTwo.length - 1) * CUE_GAP;
	const newestHeight = cardHeights.at(-1) ?? 0;
	const maxNoticesHeight = Math.max(0, bottom - WINDOW_MARGIN - (newestHeight > 0 ? newestHeight + CUE_GAP : 0));
	const reserved = noticesHeight > 0 ? Math.min(noticesHeight, maxNoticesHeight) + CUE_GAP : 0;
	const roomOverList = bottom - listTop - MIN_VISIBLE_IDEA_LIST_HEIGHT - reserved;
	const isBeside = roomOverList < newestTwoHeight;
	return { isBeside, maxNoticesHeight, maxCuesHeight: Math.max(0, isBeside ? bottom - WINDOW_MARGIN - reserved : roomOverList) };
}

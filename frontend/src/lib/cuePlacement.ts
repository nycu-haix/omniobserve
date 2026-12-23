/** Distance between the bottom of the window and the floating cues (`bottom-28`). */
const CUE_BOTTOM_OFFSET = 112;
const CUE_GAP = 8;
const WINDOW_MARGIN = 16;
/** At least one idea stays visible above the cues. */
export const MIN_VISIBLE_IDEA_LIST_HEIGHT = 56;
/** Two similarity cues are always shown in full, as they were before the list shared its column with the video. */
export const TWO_CUES_HEIGHT = 224;

export interface FloatingCuePlacement {
	/** True when list and cues cannot share the column; the cues then stand next to it. */
	isBeside: boolean;
	/** Above this height the similarity cues scroll. Notices never do. */
	maxCuesHeight: number;
}

export function placeFloatingCues({ windowHeight, listTop, noticesHeight, cuesHeight }: { windowHeight: number; listTop: number; noticesHeight: number; cuesHeight: number }): FloatingCuePlacement {
	const bottom = windowHeight - CUE_BOTTOM_OFFSET;
	const reserved = noticesHeight > 0 ? noticesHeight + CUE_GAP : 0;
	const roomOverList = bottom - listTop - MIN_VISIBLE_IDEA_LIST_HEIGHT - reserved;
	const isBeside = roomOverList < Math.min(cuesHeight, TWO_CUES_HEIGHT);
	return { isBeside, maxCuesHeight: Math.max(0, isBeside ? bottom - WINDOW_MARGIN - reserved : roomOverList) };
}

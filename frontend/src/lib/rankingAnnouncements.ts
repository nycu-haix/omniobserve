import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";

export const RANKING_INSTRUCTIONS = { draggable: "按空白鍵拿起項目，用上下方向鍵移動，再按空白鍵放下；按 Escape 取消。" };
export const RANKING_CUTOFF_DROP_PREFIX = "ranking-cutoff:";

type LabelledItem = { id: UniqueIdentifier; label: string };

const describe = (items: LabelledItem[], id: UniqueIdentifier) => `「${items.find(item => item.id === id)?.label ?? "項目"}」`;
const positionOf = (items: LabelledItem[], id: UniqueIdentifier) => items.findIndex(item => item.id === id) + 1;
const isCutoff = (id: UniqueIdentifier) => String(id).startsWith(RANKING_CUTOFF_DROP_PREFIX);

/** Where an item is after a move. Places from `changeCount` on belong to the unchanged items, whatever was aimed at. */
export function describePlace(label: string, rank: number, changeCount?: number): string {
	return changeCount !== undefined && rank > changeCount ? `「${label}」改為不改動。` : `「${label}」放在第 ${rank} 名。`;
}

/** The single item whose move turns one order into the other, with its new rank. */
export function findMovedItem(before: UniqueIdentifier[], after: UniqueIdentifier[]): { id: UniqueIdentifier; rank: number } | null {
	if (before.length !== after.length) return null;
	const first = before.findIndex((id, index) => id !== after[index]);
	if (first < 0) return null;
	const isSameWithout = (id: UniqueIdentifier) => {
		const rest = after.filter(other => other !== id);
		return before.filter(other => other !== id).every((other, index) => other === rest[index]);
	};
	// Either the item that was here has gone further down, or the one that is here now came up.
	const moved = [after[first], before[first]].find(isSameWithout);
	return moved === undefined ? null : { id: moved, rank: after.indexOf(moved) + 1 };
}

export interface ServerRanking {
	items: string[];
	change_count?: number;
}

/**
 * What changed between two orders that the server sent one after the other, or null when no single move explains it.
 * Never compare with the list on the screen: that one already shows own moves which the server has not confirmed yet.
 */
export function describeServerMove(before: ServerRanking, after: ServerRanking, labelOf: (id: string) => string | undefined): string | null {
	const ranked = ({ items, change_count }: ServerRanking) => items.slice(0, change_count ?? items.length);
	const joined = ranked(after).filter(id => !ranked(before).includes(id));
	const left = ranked(before).filter(id => !ranked(after).includes(id));
	if (before.items.length !== after.items.length || joined.length > 1 || left.length > 1) return null;
	// An item that joins a full ranking pushes another one out; the one that joined is the one that was moved.
	const movedId = joined[0] ?? left[0] ?? findMovedItem(before.items, after.items)?.id;
	const label = movedId === undefined ? undefined : labelOf(String(movedId));
	if (!label) return null;
	const rank = after.items.indexOf(String(movedId)) + 1;
	const isAmongUnchanged = after.change_count !== undefined && rank > after.change_count;
	if (isAmongUnchanged && left.length === 0) return null;
	return `Public 排序更新：${describePlace(label, rank, after.change_count)}`;
}

let lastOverId: UniqueIdentifier | null = null;

/**
 * What a screen reader hears while an item is moved in any ranked list. The final place is announced by the list itself:
 * after a quick drag the library still reports what was below the pointer one step earlier.
 */
export function createRankingAnnouncements(items: LabelledItem[]): Announcements {
	return {
		onDragStart: ({ active }) => {
			lastOverId = active.id;
			return `已拿起${describe(items, active.id)}，目前第 ${positionOf(items, active.id)} 名。`;
		},
		onDragOver: ({ active, over }) => {
			if (!over || over.id === lastOverId) return undefined;
			lastOverId = over.id;
			if (isCutoff(over.id)) return `${describe(items, active.id)}移到不改動。`;
			const position = positionOf(items, over.id);
			return position > 0 ? `${describe(items, active.id)}移到第 ${position} 名。` : undefined;
		},
		onDragEnd: () => undefined,
		onDragCancel: ({ active }) => `已取消移動${describe(items, active.id)}。`
	};
}

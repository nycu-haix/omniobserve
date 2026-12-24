import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";

export const RANKING_INSTRUCTIONS = { draggable: "按空白鍵拿起項目，用上下方向鍵移動，再按空白鍵放下；按 Escape 取消。" };
export const RANKING_CUTOFF_DROP_PREFIX = "ranking-cutoff:";

type LabelledItem = { id: UniqueIdentifier; label: string };

const describe = (items: LabelledItem[], id: UniqueIdentifier) => `「${items.find(item => item.id === id)?.label ?? "項目"}」`;
const positionOf = (items: LabelledItem[], id: UniqueIdentifier) => items.findIndex(item => item.id === id) + 1;
const isCutoff = (id: UniqueIdentifier) => String(id).startsWith(RANKING_CUTOFF_DROP_PREFIX);

/** Where an item ended up. `overId` is the item whose place it takes, or the place for unchanged items. */
export function describeRankingDrop(items: LabelledItem[], activeId: UniqueIdentifier, overId: UniqueIdentifier): string {
	return isCutoff(overId) ? `${describe(items, activeId)}改為不改動。` : `${describe(items, activeId)}放在第 ${positionOf(items, overId)} 名。`;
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

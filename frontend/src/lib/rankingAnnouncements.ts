import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";

export const RANKING_INSTRUCTIONS = { draggable: "按空白鍵拿起項目，用上下方向鍵移動，再按空白鍵放下；按 Escape 取消。" };

/** What a screen reader hears while an item is moved in any ranked list. */
export function createRankingAnnouncements(items: Array<{ id: UniqueIdentifier; label: string }>): Announcements {
	const describe = (id: UniqueIdentifier) => items.find(item => item.id === id)?.label ?? "項目";
	const position = (id: UniqueIdentifier) => items.findIndex(item => item.id === id) + 1;
	return {
		onDragStart: ({ active }) => `已拿起「${describe(active.id)}」，目前第 ${position(active.id)} 名。`,
		onDragOver: ({ active, over }) => (over && position(over.id) > 0 ? `「${describe(active.id)}」移到第 ${position(over.id)} 名。` : undefined),
		onDragEnd: ({ active, over }) => (over && position(over.id) > 0 ? `「${describe(active.id)}」放在第 ${position(over.id)} 名。` : `「${describe(active.id)}」已放下。`),
		onDragCancel: ({ active }) => `已取消移動「${describe(active.id)}」。`
	};
}

import { useEffect, useRef, useState, type RefObject } from "react";
import { cn } from "../../lib/utils";

/** On phones: how many items are still below the visible part of a list. */
export function ItemsBelowHint({
	containerRef,
	itemCount,
	rowSelector = "[data-ranking-row]",
	canReorder = false,
	isCompact = false
}: {
	containerRef: RefObject<HTMLDivElement | null>;
	itemCount: number;
	rowSelector?: string;
	canReorder?: boolean;
	isCompact?: boolean;
}) {
	const [countBelow, setCountBelow] = useState(0);
	const hintRef = useRef<HTMLParagraphElement | null>(null);
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		const update = () => {
			// The padding at the end is where the list fades out, so a row there cannot be read.
			const bottom = container.getBoundingClientRect().bottom - parseFloat(getComputedStyle(container).paddingBottom);
			const rows = container.querySelectorAll(rowSelector);
			// A row counts as seen once half of it is in view.
			// A long opened note counts from its first lines.
			const countFrom = (edge: number) =>
				[...rows].filter(row => {
					const { top, height } = row.getBoundingClientRect();
					return top + Math.min(height * 0.5, 40) > edge;
				}).length;
			// On desktop the hint takes room only while it is shown. If everything fits without it, it must go,
			// or it would keep hiding the very item it counts.
			const ownHeight = isCompact || window.matchMedia("(min-width: 1280px)").matches ? (hintRef.current?.offsetHeight ?? 0) : 0;
			setCountBelow(countFrom(bottom + ownHeight) === 0 ? 0 : countFrom(bottom));
		};
		update();
		container.addEventListener("scroll", update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(container);
		// An opened item makes the content longer without resizing the container.
		if (container.firstElementChild) observer.observe(container.firstElementChild);
		return () => {
			container.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [containerRef, isCompact, itemCount, rowSelector]);

	// On phones the strip keeps its height, so the list does not jump when the last item comes into view.
	return (
		<p
			ref={hintRef}
			className={cn(
				"h-6 shrink-0 border-t text-center text-xs leading-6 text-muted-foreground",
				countBelow === 0 && "border-transparent xl:hidden",
				isCompact && (countBelow === 0 ? "hidden" : "h-5 border-0 leading-5")
			)}
		>
			{!isCompact && (
				<span className="hidden short:inline">
					{canReorder ? "拖曳或點名次調整" : `共 ${itemCount} 項`} · 第 1 名最優先{countBelow > 0 && " · "}
				</span>
			)}
			{countBelow > 0 && <span aria-hidden="true">↓ 還有 {countBelow} 項</span>}
		</p>
	);
}

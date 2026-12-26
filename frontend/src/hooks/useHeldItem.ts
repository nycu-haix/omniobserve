import { useCallback, useEffect, useRef, type RefObject } from "react";

/**
 * A list that leaves the screen puts a held item back, and nothing may be saved for it afterwards. The drag library keeps
 * listening on the document, where a later key press or mouse release would still count as the drop, and it measures a
 * hidden list as empty, so the item would land in the first place. It only lets go when the window is resized.
 *
 * @param onRemoved called when the list is removed while an item is held, because the library reports nothing then.
 */
export function useHeldItem(listRef: RefObject<HTMLElement | null>, onRemoved?: () => void) {
	const isHoldingRef = useRef(false);
	const onRemovedRef = useRef(onRemoved);
	useEffect(() => {
		onRemovedRef.current = onRemoved;
	});

	useEffect(() => {
		const list = listRef.current;
		if (!list) return;
		const observer = new ResizeObserver(() => {
			if (isHoldingRef.current && list.getClientRects().length === 0) window.dispatchEvent(new Event("resize"));
		});
		observer.observe(list);
		return () => observer.disconnect();
	}, [listRef]);

	useEffect(
		() => () => {
			if (!isHoldingRef.current) return;
			isHoldingRef.current = false;
			window.dispatchEvent(new Event("resize"));
			onRemovedRef.current?.();
		},
		[]
	);

	return useCallback((isHolding: boolean) => {
		isHoldingRef.current = isHolding;
	}, []);
}

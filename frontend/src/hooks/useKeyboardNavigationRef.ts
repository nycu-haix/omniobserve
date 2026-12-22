import { useEffect, useRef } from "react";

const PRESSABLE_SELECTOR = "button, a, select, summary, input[type='file']";

/** True after Tab until the next pointer press: someone is moving through the controls with the keyboard. */
export function useKeyboardNavigationRef() {
	const isKeyboardNavigationRef = useRef(false);

	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Tab") {
				isKeyboardNavigationRef.current = true;
			}
		};
		const handlePointerDown = () => {
			isKeyboardNavigationRef.current = false;
		};
		window.addEventListener("keydown", handleKeyDown, true);
		window.addEventListener("pointerdown", handlePointerDown, true);
		return () => {
			window.removeEventListener("keydown", handleKeyDown, true);
			window.removeEventListener("pointerdown", handlePointerDown, true);
		};
	}, []);

	return isKeyboardNavigationRef;
}

export function isPressableTarget(target: EventTarget | null): boolean {
	return target instanceof Element && target.closest(PRESSABLE_SELECTOR) !== null;
}

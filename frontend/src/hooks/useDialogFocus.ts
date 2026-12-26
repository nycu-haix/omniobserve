import { useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR = "button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** Moves focus into an open dialog, keeps Tab inside it, closes on Escape and restores focus afterwards. */
export function useDialogFocus<T extends HTMLElement>(isOpen: boolean, onClose: () => void) {
	const dialogRef = useRef<T | null>(null);
	const onCloseRef = useRef(onClose);

	useEffect(() => {
		onCloseRef.current = onClose;
	}, [onClose]);

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const getFocusable = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []);
		(getFocusable()[0] ?? dialogRef.current)?.focus();

		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				onCloseRef.current();
				return;
			}
			if (event.key !== "Tab") {
				return;
			}
			const focusable = getFocusable();
			const first = focusable[0];
			const last = focusable[focusable.length - 1];
			if (!first || !last) {
				event.preventDefault();
				return;
			}
			const isInside = dialogRef.current?.contains(document.activeElement);
			if (event.shiftKey ? document.activeElement === first || !isInside : document.activeElement === last || !isInside) {
				event.preventDefault();
				(event.shiftKey ? last : first).focus();
			}
		};

		window.addEventListener("keydown", handleKeyDown, true);
		return () => {
			window.removeEventListener("keydown", handleKeyDown, true);
			previouslyFocused?.focus();
		};
	}, [isOpen]);

	return dialogRef;
}

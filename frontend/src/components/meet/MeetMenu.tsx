import { MoreVertical, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ShortcutKey } from "../ui/ShortcutKey";
import { MeetControlButton } from "./MeetShell";

export interface MeetMenuItem {
	id: string;
	label: string;
	icon: LucideIcon;
	onSelect: () => void;
	/** For things that can be on or off; left out for plain actions. */
	isOn?: boolean;
}

const WINDOW_MARGIN = 8;

/** The "more" button and what opens above it. */
export function MeetMenu({ items, shortcuts }: { items: MeetMenuItem[]; shortcuts: { label: string; keys: string }[] }) {
	const [position, setPosition] = useState<CSSProperties | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const isOpen = position !== null;

	useEffect(() => {
		if (!isOpen) return;
		const close = () => setPosition(null);
		const handlePointerDown = (event: PointerEvent) => {
			if (!(event.target instanceof Node && rootRef.current?.contains(event.target))) close();
		};
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			close();
			rootRef.current?.querySelector("button")?.focus();
		};
		window.addEventListener("pointerdown", handlePointerDown);
		window.addEventListener("keydown", handleKeyDown, true);
		window.addEventListener("resize", close);
		return () => {
			window.removeEventListener("pointerdown", handlePointerDown);
			window.removeEventListener("keydown", handleKeyDown, true);
			window.removeEventListener("resize", close);
		};
	}, [isOpen]);

	const toggle = () => {
		const button = rootRef.current?.getBoundingClientRect();
		if (isOpen || !button) {
			setPosition(null);
			return;
		}
		// Fixed to the window: the column of controls on sideways phones scrolls and would cut it off.
		setPosition({
			right: Math.max(WINDOW_MARGIN, Math.min(document.documentElement.clientWidth - button.right, document.documentElement.clientWidth - 288 - WINDOW_MARGIN)),
			bottom: window.innerHeight - button.top + WINDOW_MARGIN,
			maxHeight: button.top - 2 * WINDOW_MARGIN
		});
	};

	return (
		<div
			ref={rootRef}
			onBlur={event => {
				// Tabbing on closes the menu, or it would cover what gets the focus next.
				if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPosition(null);
			}}
		>
			<MeetControlButton id="more" label="更多選項" icon={MoreVertical} aria-expanded={isOpen} onClick={toggle} />
			{position && (
				<div className="meet-light meet-snack fixed z-[60] w-72 overflow-y-auto rounded-xl py-2 text-sm shadow-lg forced-colors:[border:1px_solid]" style={position} role="group" aria-label="更多選項">
					{items.map(({ id, label, icon: Icon, onSelect, isOn }) => (
						<button
							key={id}
							type="button"
							data-menu={id}
							aria-pressed={isOn}
							className="flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-black/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0b57d0]"
							onClick={() => {
								setPosition(null);
								rootRef.current?.querySelector("button")?.focus();
								onSelect();
							}}
						>
							<Icon className="h-5 w-5 shrink-0 text-[#444746]" aria-hidden="true" />
							<span className="flex-1">{label}</span>
						</button>
					))}
					{shortcuts.length > 0 && (
						<section className="mt-1 border-t px-4 pb-1 pt-3 touch:hidden">
							<h2 className="text-[13px] font-medium text-muted-foreground">鍵盤快捷鍵</h2>
							<dl className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-[13px]">
								{shortcuts.map(shortcut => (
									<div key={shortcut.keys} className="contents">
										<dt>{shortcut.label}</dt>
										<dd>
											<ShortcutKey label={shortcut.keys} />
										</dd>
									</div>
								))}
							</dl>
						</section>
					)}
				</div>
			)}
		</div>
	);
}

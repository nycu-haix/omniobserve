import { X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

// Conventional video-meeting chrome: near-black canvas, a stage for video tiles, a centred
// row of pill buttons and a light side panel that opens from the right. The stage is a
// slot, so the scripted demo can pass simulated tiles and the real meeting can pass the
// Jitsi iframe.

export interface MeetControl {
	id: string;
	label: string;
	icon: LucideIcon;
	onClick: () => void;
	/** `off` = muted/stopped, `on` = a toggle that is active, `danger` = leave. */
	tone?: "default" | "off" | "on" | "danger";
	pressed?: boolean;
	/** Small coloured dot that marks the private AI channel without changing the button. */
	accentDot?: boolean;
}

export interface MeetSideButton {
	id: string;
	label: string;
	icon: LucideIcon;
	onClick: () => void;
	active?: boolean;
	badge?: number;
}

interface MeetShellProps {
	title: string;
	clock: string;
	stage: ReactNode;
	/** Notification cards and toasts drawn over the stage. */
	stageOverlay?: ReactNode;
	controls: MeetControl[];
	sideButtons: MeetSideButton[];
	/** Side panel; shown when `panelTitle` is set. */
	panelTitle?: string;
	panel?: ReactNode;
	onPanelClose: () => void;
	/** Anything that floats above the meeting without taking layout space (the demo console). */
	floating?: ReactNode;
}

const controlTone: Record<NonNullable<MeetControl["tone"]>, string> = {
	default: "w-14 bg-[#333537] text-[#e3e3e3] hover:bg-[#444746]",
	off: "w-14 bg-[#f9dedc] text-[#601410] hover:bg-[#f5c9c5]",
	on: "w-14 bg-[#a8c7fa] text-[#062e6f] hover:bg-[#bcd4fb]",
	danger: "w-[72px] bg-[#dc362e] text-white hover:bg-[#e5574f]"
};

function Tooltip({ children }: { children: ReactNode }) {
	return (
		<span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded bg-[#444746] px-2 py-1 text-xs text-white opacity-0 transition-opacity delay-150 group-hover:opacity-100 group-focus-visible:opacity-100">
			{children}
		</span>
	);
}

export function MeetShell({ title, clock, stage, stageOverlay, controls, sideButtons, panelTitle, panel, onPanelClose, floating }: MeetShellProps) {
	return (
		<div className="meet-root relative flex h-dvh min-h-[560px] flex-col bg-[#131314] text-[#e3e3e3]">
			<div className="flex min-h-0 flex-1 gap-4 px-4 pt-4">
				<main className="relative min-w-0 flex-1">
					{stage}
					{stageOverlay}
				</main>
				{panelTitle && (
					<aside className="flex w-[360px] shrink-0 flex-col overflow-hidden rounded-2xl bg-white text-[#1f1f1f]" aria-label={panelTitle}>
						<header className="flex h-16 shrink-0 items-center justify-between pl-6 pr-3">
							<h2 className="text-lg font-normal">{panelTitle}</h2>
							<button
								type="button"
								className="grid h-10 w-10 place-items-center rounded-full text-[#444746] hover:bg-black/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
								aria-label="關閉側邊面板"
								onClick={onPanelClose}
							>
								<X className="h-5 w-5" />
							</button>
						</header>
						<div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">{panel}</div>
					</aside>
				)}
			</div>
			<footer className="grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6">
				<div className="flex min-w-0 items-center gap-3 text-base font-medium text-white">
					<span className="tabular-nums">{clock}</span>
					<span className="h-4 w-px bg-white/40" aria-hidden="true" />
					<span className="truncate">{title}</span>
				</div>
				<div className="flex items-center gap-2">
					{controls.map(control => {
						const Icon = control.icon;
						return (
							<button
								key={control.id}
								type="button"
								aria-label={control.label}
								aria-pressed={control.pressed}
								onClick={control.onClick}
								data-testid={`control-${control.id}`}
								className={cn(
									"group relative grid h-12 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a8c7fa]",
									controlTone[control.tone ?? "default"]
								)}
							>
								<Icon className={cn("h-[22px] w-[22px]", control.tone === "danger" && "h-6 w-6 rotate-[135deg]")} strokeWidth={1.9} fill={control.tone === "danger" ? "currentColor" : "none"} />
								{control.accentDot && <span className="absolute right-3 top-2.5 h-2 w-2 rounded-full bg-[#c58af9]" aria-hidden="true" />}
								<Tooltip>{control.label}</Tooltip>
							</button>
						);
					})}
				</div>
				<div className="flex items-center justify-end gap-1">
					{sideButtons.map(button => {
						const Icon = button.icon;
						return (
							<button
								key={button.id}
								type="button"
								aria-label={button.label}
								aria-pressed={button.active}
								onClick={button.onClick}
								data-testid={`side-${button.id}`}
								className={cn(
									"group relative grid h-12 w-12 place-items-center rounded-full transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa]",
									button.active ? "text-[#a8c7fa]" : "text-[#e3e3e3]"
								)}
							>
								<Icon className="h-[22px] w-[22px]" strokeWidth={1.9} fill={button.active ? "currentColor" : "none"} fillOpacity={0.25} />
								{!!button.badge && (
									<span className="absolute right-0.5 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#444746] px-1 text-[11px] font-medium text-[#e3e3e3]">{button.badge}</span>
								)}
								<Tooltip>{button.label}</Tooltip>
							</button>
						);
					})}
				</div>
			</footer>
			{floating}
		</div>
	);
}

import { X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

// Conventional video-meeting chrome: dark canvas, a stage for video tiles, a centred
// control bar and a side panel that opens from the right. The stage is a slot, so the
// scripted demo can pass simulated tiles and the real meeting can pass the Jitsi iframe.

export interface MeetControl {
	id: string;
	label: string;
	icon: LucideIcon;
	onClick: () => void;
	/** `off` = muted/disabled look, `accent` = the private AI channel, `danger` = leave. */
	tone?: "default" | "off" | "accent" | "danger";
	/** Text shown next to the icon; without it the control is a round icon button. */
	text?: string;
	pressed?: boolean;
}

export interface MeetPanelTab {
	id: string;
	label: string;
	icon: LucideIcon;
	badge?: number;
}

interface MeetShellProps {
	title: string;
	clock: string;
	stage: ReactNode;
	/** Cards and captions drawn over the stage. */
	stageOverlay?: ReactNode;
	controls: MeetControl[];
	panelTabs: MeetPanelTab[];
	activePanelId: string | null;
	onPanelChange: (panelId: string | null) => void;
	panel?: ReactNode;
	/** Rendered above the meeting, outside the product chrome (the demo console). */
	topBar?: ReactNode;
}

const controlTone: Record<NonNullable<MeetControl["tone"]>, string> = {
	default: "bg-[#2b2d34] text-zinc-100 hover:bg-[#383b44]",
	off: "bg-[#5c2b2b] text-rose-100 hover:bg-[#6d3333]",
	accent: "bg-violet-400 text-zinc-950 hover:bg-violet-300",
	danger: "bg-rose-600 text-white hover:bg-rose-500"
};

export function MeetShell({ title, clock, stage, stageOverlay, controls, panelTabs, activePanelId, onPanelChange, panel, topBar }: MeetShellProps) {
	const activeTab = panelTabs.find(tab => tab.id === activePanelId);

	return (
		<div className="flex h-dvh min-h-[560px] flex-col bg-[#0f1013] text-zinc-100">
			{topBar}
			<div className="flex min-h-0 flex-1 gap-3 px-3 pt-3">
				<main className="relative min-w-0 flex-1">
					{stage}
					{stageOverlay}
				</main>
				{activeTab && (
					<aside className="flex w-[380px] shrink-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1b1c21]" aria-label={activeTab.label}>
						<header className="flex items-center justify-between px-5 pb-2 pt-4">
							<h2 className="text-base font-medium">{activeTab.label}</h2>
							<button
								type="button"
								className="grid h-9 w-9 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"
								aria-label="關閉側邊面板"
								onClick={() => onPanelChange(null)}
							>
								<X className="h-5 w-5" />
							</button>
						</header>
						<div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{panel}</div>
					</aside>
				)}
			</div>
			<footer className="grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-6">
				<div className="flex min-w-0 items-center gap-3 text-sm text-zinc-300">
					<span className="tabular-nums">{clock}</span>
					<span className="h-4 w-px bg-white/20" aria-hidden="true" />
					<span className="truncate">{title}</span>
				</div>
				<div className="flex items-center gap-3">
					{controls.map(control => {
						const Icon = control.icon;
						return (
							<button
								key={control.id}
								type="button"
								title={control.label}
								aria-label={control.label}
								aria-pressed={control.pressed}
								onClick={control.onClick}
								className={cn(
									"flex h-12 items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300",
									control.text ? "px-5" : "w-12",
									control.tone === "danger" && !control.text && "w-16",
									controlTone[control.tone ?? "default"]
								)}
							>
								<Icon className="h-5 w-5" />
								{control.text && <span>{control.text}</span>}
							</button>
						);
					})}
				</div>
				<div className="flex items-center justify-end gap-1">
					{panelTabs.map(tab => {
						const Icon = tab.icon;
						const isActive = tab.id === activePanelId;
						return (
							<button
								key={tab.id}
								type="button"
								title={tab.label}
								aria-label={tab.label}
								aria-pressed={isActive}
								onClick={() => onPanelChange(isActive ? null : tab.id)}
								className={cn(
									"relative grid h-12 w-12 place-items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300",
									isActive ? "bg-violet-400/20 text-violet-200" : "text-zinc-200 hover:bg-white/10"
								)}
							>
								<Icon className="h-5 w-5" />
								{!!tab.badge && (
									<span className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-violet-400 px-1 text-[11px] font-semibold text-zinc-950">{tab.badge}</span>
								)}
							</button>
						);
					})}
				</div>
			</footer>
		</div>
	);
}

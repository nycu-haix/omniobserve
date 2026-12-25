import { X, type LucideIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../lib/utils";
import { formatUnreadCount } from "../private-board/unreadIdeaBlocks";

// Conventional video-meeting chrome: near-black canvas, a stage, a centred row of pill
// buttons and a light side panel that opens from the right. Below the desktop breakpoint the
// same parts become one column, with the panel taking turns with the stage.

interface MeetShellProps {
	/** Navigation between the regions, only on small screens. */
	compactNav: ReactNode;
	/** Row above the regions on small screens (cues and captions). */
	compactNotices: ReactNode;
	stage: ReactNode;
	/** The side panel stays mounted while closed, so that nothing typed in it is lost. */
	panel: ReactNode;
	isPanelOpen: boolean;
	panelWidth: number;
	panelResizer?: ReactNode;
	/** Notices about the connection, above the controls. */
	banners: ReactNode;
	status: ReactNode;
	controls: ReactNode;
	sideButtons: ReactNode;
	/** Anything that floats above the meeting without taking layout space (dialogs, skip links). */
	floating?: ReactNode;
}

export function MeetShell({ compactNav, compactNotices, stage, panel, isPanelOpen, panelWidth, panelResizer, banners, status, controls, sideButtons, floating }: MeetShellProps) {
	return (
		<main
			className="meet-root meet-dark grid h-[100dvh] grid-cols-1 grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-y-2 overflow-hidden p-2 max-sm:min-h-[30rem] sm:p-3 short:gap-1.5 short:p-1.5 rail:min-h-[20rem] rail:grid-cols-[4.25rem_minmax(0,1fr)_11.5rem] rail:grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_auto] xl:grid-rows-[minmax(0,1fr)_auto] xl:!gap-0 xl:!px-4 xl:!pb-0 xl:!pt-3"
			style={{ "--panel-width": `${isPanelOpen ? panelWidth : 0}px` } as CSSProperties}
		>
			{floating}
			{compactNav}
			{compactNotices}
			<div className="relative col-start-1 row-start-3 min-h-0 min-w-0 rail:col-start-2 rail:row-start-2 xl:row-start-1">{stage}</div>
			<div
				className={cn(
					"relative col-start-1 row-start-3 min-h-0 min-w-0 rail:col-start-2 rail:row-start-2 xl:col-start-2 xl:row-start-1 xl:w-[var(--panel-width)]",
					isPanelOpen && "xl:ml-4",
					"pointer-events-none [&>*]:pointer-events-auto"
				)}
			>
				{isPanelOpen && panelResizer}
				{panel}
			</div>
			<footer className="col-start-1 row-start-4 grid min-w-0 gap-1.5 rail:col-start-3 rail:row-span-2 rail:row-start-1 rail:content-between rail:overflow-y-auto rail:pl-1 xl:col-span-2 xl:row-start-2">
				{banners}
				<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 max-sm:gap-x-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] rail:grid-cols-1 xl:h-16 xl:px-1">
					<div className="min-w-0 max-sm:col-span-2">{status}</div>
					<div className="flex min-w-0 items-center justify-center gap-2 max-sm:col-span-2 max-sm:gap-1.5 rail:grid rail:gap-1.5">{controls}</div>
					<div className="flex min-w-0 items-center justify-end gap-1 empty:hidden sm:empty:flex rail:empty:hidden">{sideButtons}</div>
				</div>
			</footer>
		</main>
	);
}

/** Name of a round button, for mouse and keyboard. Screen readers get it from the button itself. */
function Tooltip({ children, isAtEdge }: { children: ReactNode; isAtEdge?: boolean }) {
	return (
		<span
			className={cn(
				"pointer-events-none absolute bottom-full z-50 mb-2 whitespace-nowrap rounded bg-[#444746] px-2 py-1 text-xs text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-hover:delay-500 group-focus-visible:opacity-100 touch:hidden",
				isAtEdge ? "right-0" : "left-1/2 -translate-x-1/2"
			)}
			aria-hidden="true"
		>
			{children}
		</span>
	);
}

const controlTone = {
	default: "bg-[#333537] text-[#e3e3e3] hover:bg-[#444746]",
	on: "bg-[#a8c7fa] text-[#062e6f] hover:bg-[#bcd4fb]",
	danger: "bg-[#dc362e] text-white hover:bg-[#c5221f]"
};

interface MeetControlButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	id: string;
	label: string;
	icon: LucideIcon;
	/** `on` = a toggle that is active, `danger` = leave. */
	tone?: keyof typeof controlTone;
}

export function MeetControlButton({ id, label, icon: Icon, tone = "default", className, ...props }: MeetControlButtonProps) {
	return (
		<button
			type="button"
			aria-label={label}
			data-control={id}
			className={cn(
				"meet-press group relative grid h-12 w-14 shrink-0 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a8c7fa] forced-colors:[border:1px_solid] max-xl:h-11 max-xl:w-12 rail:h-10",
				controlTone[tone],
				tone === "danger" && "w-[72px] max-sm:w-12",
				className
			)}
			{...props}
		>
			<Icon className={cn("h-[22px] w-[22px]", tone === "danger" && "h-6 w-6 rotate-[135deg]")} strokeWidth={1.9} fill={tone === "danger" ? "currentColor" : "none"} aria-hidden="true" />
			<Tooltip>{label}</Tooltip>
		</button>
	);
}

interface MeetSideButtonProps {
	id: string;
	label: string;
	icon: LucideIcon;
	onClick: () => void;
	isActive: boolean;
	/** `unread` badges are highlighted and pop when the number changes. */
	badge?: { count: number; tone: "count" | "unread"; label: string };
}

export function MeetSideButton({ id, label, icon: Icon, onClick, isActive, badge }: MeetSideButtonProps) {
	const isBadgeShown = !!badge && badge.count > 0;
	return (
		<button
			type="button"
			aria-label={isBadgeShown ? `${label}，${badge.label}` : label}
			aria-expanded={isActive}
			onClick={onClick}
			data-side={id}
			className={cn(
				"meet-press group relative grid h-12 w-12 place-items-center rounded-full hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa]",
				isActive ? "bg-[#a8c7fa]/15 text-[#a8c7fa] forced-colors:[border:2px_solid_Highlight]" : "text-[#e3e3e3]"
			)}
		>
			<Icon className="h-[22px] w-[22px]" strokeWidth={1.9} fill={isActive ? "currentColor" : "none"} fillOpacity={0.25} aria-hidden="true" />
			{isBadgeShown && (
				<span
					key={badge.tone === "unread" ? badge.count : "count"}
					className={cn(
						"absolute right-0 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-xs font-medium leading-none",
						badge.tone === "unread" ? "meet-badge-pop bg-[#a8c7fa] text-[#062e6f]" : "bg-[#444746] text-[#e3e3e3]"
					)}
					aria-hidden="true"
				>
					{formatUnreadCount(badge.count)}
				</span>
			)}
			<Tooltip isAtEdge>{label}</Tooltip>
		</button>
	);
}

export function MeetPanelHeader({ title, onClose }: { title: string; onClose: () => void }) {
	return (
		<header className="flex h-14 shrink-0 items-center justify-between pl-5 pr-2 [@media(max-height:799px)]:h-11">
			<h2 className="text-lg font-normal">{title}</h2>
			<button
				type="button"
				className="meet-press grid h-10 w-10 place-items-center rounded-full text-[#444746] hover:bg-black/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
				aria-label={`關閉${title}`}
				onClick={onClose}
			>
				<X className="h-5 w-5" aria-hidden="true" />
			</button>
		</header>
	);
}

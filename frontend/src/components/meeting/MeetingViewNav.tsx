import { ClipboardList, Lightbulb, MessageSquare, Video, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export type MeetingView = "task" | "video" | "board" | "chat";

const VIEWS: Array<{ id: MeetingView; label: string; Icon: LucideIcon }> = [
	{ id: "task", label: "任務", Icon: ClipboardList },
	{ id: "video", label: "視訊", Icon: Video },
	{ id: "board", label: "想法", Icon: Lightbulb },
	{ id: "chat", label: "聊天室", Icon: MessageSquare }
];

interface MeetingViewNavProps {
	activeView: MeetingView;
	unreadCounts: Partial<Record<MeetingView, number>>;
	onSelect: (view: MeetingView) => void;
	status: ReactNode;
}

/** Below the desktop breakpoint the meeting regions take turns filling the screen. */
export function MeetingViewNav({ activeView, unreadCounts, onSelect, status }: MeetingViewNavProps) {
	return (
		<div className="flex min-w-0 items-center gap-2 rail:row-span-full rail:flex-col rail:items-stretch rail:gap-1.5 xl:hidden">
			<nav className="grid min-w-0 flex-1 grid-cols-4 rounded-2xl bg-muted p-1 short:p-0.5 rail:grid-cols-1" aria-label="會議區塊">
				{VIEWS.map(({ id, label, Icon }) => {
					const isActive = activeView === id;
					const unread = isActive ? 0 : (unreadCounts[id] ?? 0);
					return (
						<button
							key={id}
							type="button"
							data-mobile-view={id}
							aria-current={isActive ? "true" : undefined}
							aria-label={unread > 0 ? `${label}，${unread} 則未讀` : label}
							className={cn(
								"relative inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-xl text-sm font-medium max-sm:flex-col max-sm:gap-0 max-sm:text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 short:touch:min-h-8 rail:flex-col rail:gap-0.5 rail:text-xs rail:touch:min-h-11",
								isActive ? "bg-primary text-primary-foreground forced-colors:[border:2px_solid_Highlight]" : "text-muted-foreground hover:text-foreground"
							)}
							onClick={() => onSelect(id)}
						>
							<Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
							<span className="whitespace-nowrap">{label}</span>
							{unread > 0 && (
								<span
									className="grid min-h-5 min-w-5 place-items-center rounded-full bg-primary px-1 max-sm:absolute max-sm:left-1/2 max-sm:top-0 max-sm:ml-1.5 rail:absolute rail:left-1/2 rail:top-0.5 rail:ml-1.5 text-xs font-semibold leading-none text-primary-foreground"
									aria-hidden="true"
								>
									{unread > 99 ? "99+" : unread}
								</span>
							)}
						</button>
					);
				})}
			</nav>
			{status}
		</div>
	);
}

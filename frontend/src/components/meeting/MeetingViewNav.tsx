import { ClipboardList, Lightbulb, Video, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export type MeetingView = "task" | "video" | "board";

const VIEWS: Array<{ id: MeetingView; label: string; Icon: LucideIcon }> = [
	{ id: "task", label: "任務", Icon: ClipboardList },
	{ id: "video", label: "視訊", Icon: Video },
	{ id: "board", label: "想法", Icon: Lightbulb }
];

interface MeetingViewNavProps {
	activeView: MeetingView;
	unreadCount: number;
	onSelect: (view: MeetingView) => void;
	status: ReactNode;
}

/** Below the desktop breakpoint the three meeting regions take turns filling the screen. */
export function MeetingViewNav({ activeView, unreadCount, onSelect, status }: MeetingViewNavProps) {
	return (
		<div className="flex min-w-0 items-center gap-2 xl:hidden">
			<nav className="grid min-w-0 flex-1 grid-cols-3 rounded-lg bg-muted p-1" aria-label="會議區塊">
				{VIEWS.map(({ id, label, Icon }) => {
					const isActive = activeView === id;
					const unread = id === "board" && !isActive ? unreadCount : 0;
					return (
						<button
							key={id}
							type="button"
							data-mobile-view={id}
							aria-current={isActive ? "true" : undefined}
							aria-label={unread > 0 ? `${label}，${unread} 則未讀` : label}
							className={cn(
								"relative inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 short:touch:min-h-9",
								isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
							)}
							onClick={() => onSelect(id)}
						>
							<Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
							{label}
							{unread > 0 && (
								<span className="grid min-h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-none text-destructive-foreground" aria-hidden="true">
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

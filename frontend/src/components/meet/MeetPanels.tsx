import { Mic, MicOff, Radio } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { formatUnreadCount } from "../private-board/unreadIdeaBlocks";
import type { OwnVoiceState } from "./MeetStage";

// Side-panel contents on the light panel surface.

export interface PanelPerson {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isMuted: boolean;
}

export function PeoplePanel({ people, ownVoice, emptyText }: { people: PanelPerson[]; ownVoice: OwnVoiceState; emptyText: string }) {
	if (people.length === 0) {
		return <p className="rounded-lg bg-[#f0f4f9] px-3 py-2.5 text-center text-sm leading-6 text-[#444746]">{emptyText}</p>;
	}
	return (
		<>
			<p className="pb-1 text-[13px] font-medium text-[#444746]">通話中 · {people.length}</p>
			<ul>
				{people.map(person => {
					const voice = person.isSelf ? ownVoice : person.isMuted ? "off" : "public";
					const MicIcon = voice === "whisper" ? Radio : voice === "public" ? Mic : MicOff;
					return (
						<li key={person.id} className="flex h-14 items-center gap-3">
							<span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm text-white" style={{ backgroundColor: person.color }} aria-hidden="true">
								{person.initial}
							</span>
							<span className="min-w-0 flex-1 truncate text-sm text-[#1f1f1f]">
								{person.name}
								{person.isSelf && <span className="text-[#444746]">（你）</span>}
							</span>
							<MicIcon className={cn("h-[18px] w-[18px] shrink-0", voice === "off" ? "text-[#444746]" : "text-[#0b57d0]")} aria-hidden="true" />
							<span className="sr-only">{voice === "whisper" ? "悄悄話" : voice === "public" ? "公開發言中" : "沒有公開發言"}</span>
						</li>
					);
				})}
			</ul>
		</>
	);
}

export interface PanelTab {
	id: string;
	label: ReactNode;
	/** Number of things waiting in this tab, and how to say it. */
	badge?: { count: number; label: string };
}

/** Underlined tabs at the top of a panel; arrow keys move between them. */
export function PanelTabs({ tabs, activeId, onChange, label }: { tabs: PanelTab[]; activeId: string; onChange: (tabId: string) => void; label: string }) {
	const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
	return (
		<div
			role="tablist"
			aria-label={label}
			className="flex shrink-0 border-b px-3 rail:px-1"
			onKeyDown={event => {
				const index = tabs.findIndex(tab => tab.id === activeId);
				const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
				if (step !== 0) {
					event.preventDefault();
					event.stopPropagation();
					const next = tabs[(index + step + tabs.length) % tabs.length].id;
					onChange(next);
					tabRefs.current[next]?.focus();
				}
			}}
		>
			{tabs.map(tab => {
				const isActive = tab.id === activeId;
				return (
					<button
						key={tab.id}
						ref={node => {
							tabRefs.current[tab.id] = node;
						}}
						type="button"
						role="tab"
						aria-selected={isActive}
						tabIndex={isActive ? 0 : -1}
						onClick={() => onChange(tab.id)}
						className={cn(
							"relative flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-t-md text-sm font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0b57d0] rail:h-9",
							isActive ? "text-[#0b57d0]" : "text-[#444746] hover:bg-black/[0.04]"
						)}
					>
						<span className="truncate">{tab.label}</span>
						{!!tab.badge?.count && (
							<span
								className="meet-badge-pop grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#0b57d0] px-1 text-xs leading-none text-white"
								key={tab.badge.count}
								aria-label={tab.badge.label}
							>
								{formatUnreadCount(tab.badge.count)}
							</span>
						)}
						<span
							className={cn("absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-[#0b57d0] transition-transform duration-200 forced-colors:bg-[Highlight]", isActive ? "scale-x-100" : "scale-x-0")}
							aria-hidden="true"
						/>
					</button>
				);
			})}
		</div>
	);
}

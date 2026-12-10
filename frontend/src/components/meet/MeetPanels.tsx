import { Lock, Mic, MicOff, Plus, Send, Sparkles } from "lucide-react";
import { useState, type ReactNode, type RefObject } from "react";
import { cn } from "../../lib/utils";

// Side-panel contents on the light panel surface: the shared proposal/reason structure,
// the private channel to the AI, and the participant list.

export interface PanelReason {
	id: string;
	stance: "support" | "oppose";
	text: string;
	author: string;
	isPrivate: boolean;
}

export interface PanelProposal {
	id: string;
	title: string;
	attribution: string;
	isPrivate: boolean;
	reasons: PanelReason[];
}

export type NoteTarget = { kind: "new" } | { kind: "support" | "oppose"; proposalId: string };

interface ProposalsPanelProps {
	proposals: PanelProposal[];
	onAddReason: (target: NoteTarget) => void;
}

function PanelInfo({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
	return (
		<p className="flex items-start justify-center gap-1.5 rounded-lg bg-[#f0f4f9] px-3 py-2.5 text-center text-xs leading-[18px] text-[#444746]">
			{icon}
			<span>{children}</span>
		</p>
	);
}

function ReasonList({ reasons, stance }: { reasons: PanelReason[]; stance: "support" | "oppose" }) {
	const items = reasons.filter(reason => reason.stance === stance);
	if (items.length === 0) {
		return null;
	}
	return (
		<div>
			<p className={cn("text-[11px] font-medium", stance === "support" ? "text-[#146c2e]" : "text-[#b3261e]")}>{stance === "support" ? "支持的理由" : "反對的理由"}</p>
			<ul className="mt-0.5 space-y-1">
				{items.map(reason => (
					<li key={reason.id} className="flex items-start gap-2 text-[13px] leading-5 text-[#1f1f1f]">
						<span className={cn("mt-2 h-1 w-1 shrink-0 rounded-full", stance === "support" ? "bg-[#146c2e]" : "bg-[#b3261e]")} />
						<span>
							{reason.text}
							<span className="ml-1.5 whitespace-nowrap text-[11px] text-[#5f6368]">
								{reason.isPrivate && <Lock className="mr-0.5 inline h-3 w-3 -translate-y-px" />}
								{reason.author}
							</span>
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}

export function ProposalsPanel({ proposals, onAddReason }: ProposalsPanelProps) {
	return (
		<div className="space-y-4">
			<PanelInfo>AI 把討論整理成提案，以及支持或反對它的理由。</PanelInfo>
			{proposals.length === 0 && <p className="py-8 text-center text-[13px] text-[#5f6368]">還沒有人提出提案。</p>}
			{proposals.map(proposal => (
				<article key={proposal.id} className={cn("rounded-xl px-4 py-3", proposal.isPrivate ? "bg-[#f6edff]" : "border border-[#e1e3e1]")} data-testid={`proposal-${proposal.id}`}>
					<p className={cn("flex items-center gap-1 text-[11px]", proposal.isPrivate ? "text-[#6b2fa0]" : "text-[#5f6368]")}>
						{proposal.isPrivate && <Lock className="h-3 w-3" />}
						{proposal.attribution}
					</p>
					<h3 className="mt-0.5 text-[15px] font-medium leading-5 text-[#1f1f1f]">{proposal.title}</h3>
					<div className="mt-2 space-y-2">
						<ReasonList reasons={proposal.reasons} stance="support" />
						<ReasonList reasons={proposal.reasons} stance="oppose" />
					</div>
					{!proposal.isPrivate && (
						<div className="-ml-2 mt-1.5 flex flex-wrap">
							<TextAction onClick={() => onAddReason({ kind: "support", proposalId: proposal.id })}>同意，補充理由</TextAction>
							<TextAction onClick={() => onAddReason({ kind: "oppose", proposalId: proposal.id })}>不同意</TextAction>
						</div>
					)}
				</article>
			))}
			<button
				type="button"
				onClick={() => onAddReason({ kind: "new" })}
				className="flex h-9 items-center gap-1.5 rounded-full pl-2 pr-3 text-[13px] font-medium text-[#0b57d0] hover:bg-[#0b57d0]/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
			>
				<Plus className="h-4 w-4" />
				我有別的提案
			</button>
		</div>
	);
}

function TextAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className="h-8 rounded-full px-2 text-xs font-medium text-[#0b57d0] hover:bg-[#0b57d0]/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
		>
			{children}
		</button>
	);
}

function TargetChip({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={onClick}
			className={cn(
				"h-7 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]",
				active ? "border-transparent bg-[#d3e3fd] text-[#041e49]" : "border-[#c4c7c5] text-[#444746] hover:bg-black/[0.04]"
			)}
		>
			{children}
		</button>
	);
}

export interface PanelNote {
	id: string;
	text: string;
	filedAs: string;
	/** `kept` = an idea the AI asked about that this person chose to keep in their notes. */
	origin?: "own" | "kept";
}

interface PrivateNotePanelProps {
	/** Public proposals the note can be about. */
	targets: { id: string; title: string }[];
	target: NoteTarget;
	onTargetChange: (target: NoteTarget) => void;
	notes: PanelNote[];
	/** Pre-written line the presenter can drop in. */
	suggestion?: string;
	onSubmit: (text: string, target: NoteTarget) => void;
	inputRef?: RefObject<HTMLTextAreaElement | null>;
	/** Why voice input is unavailable here; omit when the microphone works. */
	voiceUnavailableReason?: string;
}

function sameTarget(a: NoteTarget, b: NoteTarget) {
	if (a.kind === "new" || b.kind === "new") {
		return a.kind === b.kind;
	}
	return a.kind === b.kind && a.proposalId === b.proposalId;
}

export function PrivateNotePanel({ targets, target, onTargetChange, notes, suggestion, onSubmit, inputRef, voiceUnavailableReason }: PrivateNotePanelProps) {
	const [text, setText] = useState("");
	const submit = () => {
		const trimmed = text.trim();
		if (!trimmed) {
			return;
		}
		onSubmit(trimmed, target);
		setText("");
	};

	return (
		<div className="flex min-h-full flex-col gap-4">
			<PanelInfo icon={<Lock className="mt-0.5 h-3 w-3 shrink-0" />}>這裡的內容只有你和 AI 看得到，不會顯示給其他人。</PanelInfo>

			<div className="flex-1 space-y-4">
				{notes.length === 0 && <p className="pt-6 text-center text-[13px] text-[#5f6368]">還沒有筆記。把心裡想的直接告訴 AI。</p>}
				{notes.map(note => (
					<div key={note.id} data-testid="private-note">
						<p className="text-[13px] font-medium text-[#1f1f1f]">{note.origin === "kept" ? "AI 的詢問" : "你"}</p>
						<p className="text-[13px] leading-5 text-[#1f1f1f]">{note.text}</p>
						<p className="mt-1 flex items-center gap-1 text-[11px] text-[#6b2fa0]">
							<Sparkles className="h-3 w-3" />
							{note.origin === "kept" ? note.filedAs : `AI 整理成：${note.filedAs}`}
						</p>
					</div>
				))}
			</div>

			{suggestion && !text && (
				<button
					type="button"
					onClick={() => {
						setText(suggestion);
						inputRef?.current?.focus();
					}}
					className="rounded-xl border border-dashed border-[#c4c7c5] px-3 py-2 text-left text-xs leading-[18px] text-[#444746] hover:bg-black/[0.03]"
					data-testid="private-note-suggestion"
				>
					<span className="block text-[11px] font-medium text-[#6b2fa0]">帶入情境台詞</span>
					{suggestion}
				</button>
			)}

			<div className="sticky bottom-0 space-y-2 bg-white pt-1">
				<div className="flex flex-wrap gap-1.5" aria-label="這個想法是關於">
					<TargetChip active={sameTarget(target, { kind: "new" })} onClick={() => onTargetChange({ kind: "new" })}>
						新提案
					</TargetChip>
					{targets.flatMap(proposal => [
						<TargetChip
							key={`${proposal.id}-support`}
							active={sameTarget(target, { kind: "support", proposalId: proposal.id })}
							onClick={() => onTargetChange({ kind: "support", proposalId: proposal.id })}
						>
							支持「{proposal.title}」
						</TargetChip>,
						<TargetChip
							key={`${proposal.id}-oppose`}
							active={sameTarget(target, { kind: "oppose", proposalId: proposal.id })}
							onClick={() => onTargetChange({ kind: "oppose", proposalId: proposal.id })}
						>
							反對「{proposal.title}」
						</TargetChip>
					])}
				</div>
				<div className="flex items-end gap-1 rounded-3xl bg-[#f0f4f9] py-1 pl-4 pr-1">
					<textarea
						ref={inputRef}
						value={text}
						onChange={event => setText(event.target.value)}
						onKeyDown={event => {
							if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
								event.preventDefault();
								submit();
							}
						}}
						rows={text.length > 20 ? 3 : 1}
						placeholder="私下告訴 AI"
						aria-label="私下告訴 AI 的想法"
						className="min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[13px] leading-5 text-[#1f1f1f] placeholder:text-[#5f6368] focus:outline-none"
						data-testid="private-note-input"
					/>
					<button
						type="button"
						disabled={!!voiceUnavailableReason}
						title={voiceUnavailableReason ?? "用說的"}
						aria-label="用說的"
						className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#444746] hover:bg-black/[0.06] disabled:opacity-40 disabled:hover:bg-transparent"
					>
						<Mic className="h-[18px] w-[18px]" />
					</button>
					<button
						type="button"
						disabled={!text.trim()}
						onClick={submit}
						aria-label="告訴 AI"
						data-testid="private-note-send"
						className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#0b57d0] hover:bg-[#0b57d0]/[0.08] disabled:text-[#8e918f] disabled:hover:bg-transparent"
					>
						<Send className="h-[18px] w-[18px]" />
					</button>
				</div>
			</div>
		</div>
	);
}

export interface PanelPerson {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isMuted: boolean;
}

export function PeoplePanel({ people }: { people: PanelPerson[] }) {
	return (
		<div>
			<p className="pb-2 text-[11px] font-medium uppercase tracking-wide text-[#5f6368]">通話中 · {people.length}</p>
			<ul>
				{people.map(person => (
					<li key={person.id} className="flex h-14 items-center gap-3">
						<span className="grid h-8 w-8 place-items-center rounded-full text-sm text-white" style={{ backgroundColor: person.color }} aria-hidden="true">
							{person.initial}
						</span>
						<span className="flex-1 text-sm text-[#1f1f1f]">
							{person.name}
							{person.isSelf && <span className="text-[#5f6368]">（你）</span>}
						</span>
						{person.isMuted ? <MicOff className="h-[18px] w-[18px] text-[#5f6368]" /> : <Mic className="h-[18px] w-[18px] text-[#0b57d0]" />}
					</li>
				))}
			</ul>
		</div>
	);
}

export function PanelPlaceholder({ children }: { children: ReactNode }) {
	return <PanelInfo>{children}</PanelInfo>;
}

export interface PanelTab {
	id: string;
	label: string;
	/** Number of things waiting in this tab. */
	badge?: number;
}

/** Underlined tabs at the top of a panel; arrow keys move between them. */
export function PanelTabs({ tabs, activeId, onChange }: { tabs: PanelTab[]; activeId: string; onChange: (tabId: string) => void }) {
	return (
		<div
			role="tablist"
			className="flex shrink-0 border-b border-[#e1e3e1] px-3"
			onKeyDown={event => {
				const index = tabs.findIndex(tab => tab.id === activeId);
				const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
				if (step !== 0) {
					event.preventDefault();
					event.stopPropagation();
					onChange(tabs[(index + step + tabs.length) % tabs.length].id);
				}
			}}
		>
			{tabs.map(tab => {
				const isActive = tab.id === activeId;
				return (
					<button
						key={tab.id}
						type="button"
						role="tab"
						aria-selected={isActive}
						tabIndex={isActive ? 0 : -1}
						onClick={() => onChange(tab.id)}
						data-testid={`tab-${tab.id}`}
						className={cn(
							"relative flex h-11 flex-1 items-center justify-center gap-1.5 text-[13px] font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0b57d0]",
							isActive ? "text-[#0b57d0]" : "text-[#444746] hover:bg-black/[0.04]"
						)}
					>
						{tab.label}
						{!!tab.badge && (
							<span className="meet-badge-pop grid h-4 min-w-4 place-items-center rounded-full bg-[#0b57d0] px-1 text-[10px] text-white" key={tab.badge}>
								{tab.badge}
							</span>
						)}
						<span
							className={cn("absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-[#0b57d0] transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]", isActive ? "scale-x-100" : "scale-x-0")}
							aria-hidden="true"
						/>
					</button>
				);
			})}
		</div>
	);
}

/** Scrolling body of a panel, with the standard side padding. */
export function PanelBody({ children, tabKey }: { children: ReactNode; tabKey?: string }) {
	return (
		<div className="meet-fade-in min-h-0 flex-1 overflow-y-auto px-6 pb-4 pt-4" key={tabKey} role={tabKey ? "tabpanel" : undefined}>
			{children}
		</div>
	);
}

interface PromptLogPanelProps {
	/** Cards still waiting for an answer, drawn inline so they can be answered here. */
	waiting: ReactNode[];
	history: ReactNode[];
}

export function PromptLogPanel({ waiting, history }: PromptLogPanelProps) {
	return (
		<div className="space-y-5">
			<PanelInfo>AI 給過你的提示都留在這裡，關掉的卡片也可以在這裡回應。</PanelInfo>
			<section>
				<h3 className="pb-2 text-[11px] font-medium uppercase tracking-wide text-[#5f6368]">等你回應 · {waiting.length}</h3>
				{waiting.length === 0 ? <p className="text-[13px] text-[#5f6368]">目前沒有需要回應的提示。</p> : <div className="space-y-2">{waiting}</div>}
			</section>
			<section>
				<h3 className="pb-1 text-[11px] font-medium uppercase tracking-wide text-[#5f6368]">紀錄</h3>
				{history.length === 0 ? <p className="text-[13px] text-[#5f6368]">還沒有紀錄。</p> : <ul className="divide-y divide-[#eef0f1]">{history}</ul>}
			</section>
		</div>
	);
}

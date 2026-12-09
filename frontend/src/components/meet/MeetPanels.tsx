import { Lock, Mic, Plus, Send, Sparkles } from "lucide-react";
import { useState, type ReactNode, type RefObject } from "react";
import { cn } from "../../lib/utils";

// Side-panel contents: the shared proposal/reason structure and the private channel to the AI.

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
	/** Aggregated quick-poll reactions, when there are any. */
	reactions?: { label: string; count: number }[];
}

export type NoteTarget = { kind: "new" } | { kind: "support" | "oppose"; proposalId: string };

interface ProposalsPanelProps {
	proposals: PanelProposal[];
	onAddReason: (target: NoteTarget) => void;
}

function ReasonList({ reasons, stance }: { reasons: PanelReason[]; stance: "support" | "oppose" }) {
	const items = reasons.filter(reason => reason.stance === stance);
	if (items.length === 0) {
		return null;
	}
	return (
		<div>
			<p className={cn("text-xs font-medium", stance === "support" ? "text-emerald-300" : "text-rose-300")}>{stance === "support" ? "支持的理由" : "反對的理由"}</p>
			<ul className="mt-1 space-y-1.5">
				{items.map(reason => (
					<li key={reason.id} className="flex items-start gap-2 text-sm leading-snug text-zinc-200">
						<span className={cn("mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full", stance === "support" ? "bg-emerald-400" : "bg-rose-400")} />
						<span>
							{reason.text}
							<span className="ml-1.5 whitespace-nowrap text-xs text-zinc-500">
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
		<div className="space-y-3">
			<p className="text-sm leading-relaxed text-zinc-400">AI 把討論整理成「提案」和「支持或反對它的理由」。同一個提案可以有不同理由；不同意時也可以另外提案。</p>
			{proposals.length === 0 && <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-zinc-500">還沒有人提出提案。</p>}
			{proposals.map(proposal => (
				<article
					key={proposal.id}
					className={cn("rounded-xl border p-4", proposal.isPrivate ? "border-violet-300/40 bg-violet-400/[0.07]" : "border-white/10 bg-white/[0.04]")}
					data-testid={`proposal-${proposal.id}`}
				>
					<p className="flex items-center gap-1.5 text-xs text-zinc-400">
						{proposal.isPrivate && <Lock className="h-3 w-3 text-violet-300" />}
						<span className={proposal.isPrivate ? "text-violet-200" : undefined}>{proposal.attribution}</span>
					</p>
					<h3 className="mt-1 text-base font-medium text-zinc-50">{proposal.title}</h3>
					<div className="mt-3 space-y-3">
						<ReasonList reasons={proposal.reasons} stance="support" />
						<ReasonList reasons={proposal.reasons} stance="oppose" />
					</div>
					{proposal.reactions && (
						<p className="mt-3 rounded-lg bg-amber-300/10 px-3 py-2 text-xs leading-relaxed text-amber-100">
							即時反應：{proposal.reactions.map(reaction => `${reaction.label} ${reaction.count}`).join(" · ")}
						</p>
					)}
					{!proposal.isPrivate && (
						<div className="mt-3 flex flex-wrap gap-2">
							<PanelChip onClick={() => onAddReason({ kind: "support", proposalId: proposal.id })}>同意，補充我的理由</PanelChip>
							<PanelChip onClick={() => onAddReason({ kind: "oppose", proposalId: proposal.id })}>不同意，說說理由</PanelChip>
						</div>
					)}
				</article>
			))}
			<button
				type="button"
				onClick={() => onAddReason({ kind: "new" })}
				className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 px-4 py-3 text-sm text-zinc-200 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"
			>
				<Plus className="h-4 w-4" />
				我有別的提案（先私下告訴 AI）
			</button>
		</div>
	);
}

function PanelChip({ children, onClick, active }: { children: ReactNode; onClick: () => void; active?: boolean }) {
	return (
		<button
			type="button"
			aria-pressed={active}
			onClick={onClick}
			className={cn(
				"rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300",
				active ? "border-violet-300 bg-violet-400/20 text-violet-100" : "border-white/15 text-zinc-300 hover:bg-white/10"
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
			<p className="flex items-start gap-2 rounded-xl bg-violet-400/10 px-3.5 py-3 text-sm leading-relaxed text-violet-100">
				<Lock className="mt-0.5 h-4 w-4 shrink-0" />
				這裡寫的東西只有你和 AI 看得到，不會顯示給其他人。
			</p>

			<div>
				<p className="mb-2 text-xs font-medium text-zinc-400">這個想法是關於…</p>
				<div className="flex flex-wrap gap-2">
					<PanelChip active={sameTarget(target, { kind: "new" })} onClick={() => onTargetChange({ kind: "new" })}>
						一個新的提案
					</PanelChip>
					{targets.flatMap(proposal => [
						<PanelChip
							key={`${proposal.id}-support`}
							active={sameTarget(target, { kind: "support", proposalId: proposal.id })}
							onClick={() => onTargetChange({ kind: "support", proposalId: proposal.id })}
						>
							支持「{proposal.title}」
						</PanelChip>,
						<PanelChip
							key={`${proposal.id}-oppose`}
							active={sameTarget(target, { kind: "oppose", proposalId: proposal.id })}
							onClick={() => onTargetChange({ kind: "oppose", proposalId: proposal.id })}
						>
							反對「{proposal.title}」
						</PanelChip>
					])}
				</div>
			</div>

			<div className="rounded-2xl border border-white/15 bg-black/20 focus-within:border-violet-300">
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
					rows={3}
					placeholder="把心裡想的直接打出來…"
					aria-label="私下告訴 AI 的想法"
					className="block w-full resize-none bg-transparent px-4 pt-3 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
					data-testid="private-note-input"
				/>
				<div className="flex items-center justify-between px-2 pb-2">
					<button
						type="button"
						disabled={!!voiceUnavailableReason}
						title={voiceUnavailableReason ?? "用說的"}
						aria-label="用說的"
						className="grid h-9 w-9 place-items-center rounded-full text-zinc-400 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
					>
						<Mic className="h-4 w-4" />
					</button>
					<button
						type="button"
						disabled={!text.trim()}
						onClick={submit}
						data-testid="private-note-send"
						className="flex h-9 items-center gap-1.5 rounded-full bg-violet-400 px-4 text-sm font-medium text-zinc-950 hover:bg-violet-300 disabled:cursor-not-allowed disabled:opacity-40"
					>
						<Send className="h-3.5 w-3.5" />
						告訴 AI
					</button>
				</div>
			</div>
			{voiceUnavailableReason && <p className="-mt-2 text-xs text-zinc-500">{voiceUnavailableReason}</p>}

			{suggestion && !text && (
				<button
					type="button"
					onClick={() => {
						setText(suggestion);
						inputRef?.current?.focus();
					}}
					className="rounded-xl border border-dashed border-violet-300/40 px-3.5 py-2.5 text-left text-sm leading-relaxed text-zinc-300 hover:bg-violet-400/10"
					data-testid="private-note-suggestion"
				>
					<span className="mb-0.5 block text-xs text-violet-300">帶入情境台詞</span>
					{suggestion}
				</button>
			)}

			<div className="space-y-2">
				<p className="text-xs font-medium text-zinc-400">你的私下筆記</p>
				{notes.length === 0 && <p className="text-sm text-zinc-500">還沒有筆記。</p>}
				{notes.map(note => (
					<div key={note.id} className="rounded-xl bg-white/[0.05] px-3.5 py-3" data-testid="private-note">
						<p className="text-sm leading-relaxed text-zinc-100">{note.text}</p>
						<p className="mt-1.5 flex items-center gap-1.5 text-xs text-violet-200">
							<Sparkles className="h-3 w-3" />
							AI 整理成：{note.filedAs}
						</p>
					</div>
				))}
			</div>
		</div>
	);
}

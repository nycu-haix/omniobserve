import { Check, Lightbulb, Lock, Megaphone, MessageCircleQuestion, NotebookPen, Sparkles, Timer, Users, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";

// Prompt cards the AI shows one participant at a time. They are presentational: the
// scripted demo and the real meeting decide when to show them and what the buttons do.

type Tone = "similar" | "poke" | "summary" | "neutral";

const toneStyle: Record<Tone, { ring: string; chip: string }> = {
	similar: { ring: "border-violet-300/50", chip: "bg-violet-400/20 text-violet-200" },
	poke: { ring: "border-amber-300/60", chip: "bg-amber-300/20 text-amber-200" },
	summary: { ring: "border-sky-300/50", chip: "bg-sky-400/20 text-sky-200" },
	neutral: { ring: "border-white/15", chip: "bg-white/10 text-zinc-200" }
};

interface CardFrameProps {
	tone: Tone;
	icon: LucideIcon;
	eyebrow: string;
	title: string;
	children?: ReactNode;
	actions?: ReactNode;
	onClose?: () => void;
	testId?: string;
	/** Who else receives this card. Defaults to nobody. */
	audience?: string;
}

function CardFrame({ tone, icon: Icon, eyebrow, title, children, actions, onClose, testId, audience }: CardFrameProps) {
	const style = toneStyle[tone];
	return (
		<section className={cn("meet-card-in w-[460px] max-w-full rounded-2xl border bg-[#1f2026]/[0.97] p-5 shadow-2xl shadow-black/50 backdrop-blur", style.ring)} data-testid={testId}>
			<div className="flex items-center gap-2">
				<span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", style.chip)}>
					<Icon className="h-3.5 w-3.5" />
					{eyebrow}
				</span>
				<span className="inline-flex items-center gap-1 text-xs text-zinc-400">
					{!audience && <Lock className="h-3 w-3" />}
					{audience ?? "只有你看得到"}
				</span>
				{onClose && (
					<button type="button" className="ml-auto grid h-7 w-7 place-items-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-zinc-100" aria-label="關閉" onClick={onClose}>
						<X className="h-4 w-4" />
					</button>
				)}
			</div>
			<h3 className="mt-3 text-lg font-medium leading-snug">{title}</h3>
			{children && <div className="mt-2 space-y-3 text-sm leading-relaxed text-zinc-300">{children}</div>}
			{actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
		</section>
	);
}

interface CardButtonProps {
	children: ReactNode;
	onClick: () => void;
	variant?: "primary" | "secondary";
	disabled?: boolean;
	testId?: string;
}

function CardButton({ children, onClick, variant = "secondary", disabled, testId }: CardButtonProps) {
	return (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			data-testid={testId}
			className={cn(
				"rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:cursor-not-allowed disabled:opacity-40",
				variant === "primary" ? "bg-zinc-100 text-zinc-950 hover:bg-white" : "border border-white/20 text-zinc-100 hover:bg-white/10"
			)}
		>
			{children}
		</button>
	);
}

function ProposalQuote({ title, reason }: { title: string; reason?: string }) {
	return (
		<blockquote className="rounded-xl bg-white/[0.06] px-4 py-3">
			<p className="text-base text-zinc-100">{title}</p>
			{reason && <p className="mt-1 text-sm text-zinc-400">理由：{reason}</p>}
		</blockquote>
	);
}

function CountdownBar({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
	const seconds = Math.ceil(remainingMs / 1000);
	return (
		<div className="flex items-center gap-3" role="timer" aria-label={`剩下 ${seconds} 秒`}>
			<Timer className="h-4 w-4 shrink-0 text-amber-200" />
			<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
				<div className="h-full rounded-full bg-amber-300 transition-[width] duration-200 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (remainingMs / totalMs) * 100))}%` }} />
			</div>
			<span className="w-10 text-right text-sm tabular-nums text-amber-100">{seconds} 秒</span>
		</div>
	);
}

// --- Similar cue -------------------------------------------------------------------

interface SimilarCueCardProps {
	/** What starting a poke will do under the active condition; omit to hide the poke action. */
	pokeHint?: string;
	onPoke?: () => void;
	onKeep: () => void;
	onDismiss: () => void;
}

export function SimilarCueCard({ pokeHint, onPoke, onKeep, onDismiss }: SimilarCueCardProps) {
	return (
		<CardFrame
			tone="similar"
			icon={Lightbulb}
			eyebrow="Similar cue"
			title="有人和你一樣，還沒認同目前的方向"
			onClose={onDismiss}
			testId="similar-cue"
			actions={
				onPoke ? (
					<>
						<CardButton variant="primary" onClick={onPoke} testId="cue-poke">
							請 AI 幫我試探
						</CardButton>
						<CardButton onClick={onKeep}>先留在筆記</CardButton>
					</>
				) : (
					<CardButton variant="primary" onClick={onDismiss}>
						知道了
					</CardButton>
				)
			}
		>
			<p>不過對方想的是另一個提案，不是你的那一個。AI 不會透露對方是誰，也不會透露有幾個人。</p>
			{pokeHint && <p className="text-zinc-400">{pokeHint}</p>}
		</CardFrame>
	);
}

// --- Condition A: nudge the current speaker ------------------------------------------

export function SpeakerPokeCard({ onInvite, onLater }: { onInvite: () => void; onLater: () => void }) {
	return (
		<CardFrame
			tone="poke"
			icon={Megaphone}
			eyebrow="給發言者的提醒"
			title="有人有不同的想法"
			testId="poke-speaker"
			actions={
				<>
					<CardButton variant="primary" onClick={onInvite} testId="speaker-invite">
						邀請其他提案
					</CardButton>
					<CardButton onClick={onLater}>稍後再說</CardButton>
				</>
			}
		>
			<p>在定案之前，要不要問問大家還有沒有其他提案？</p>
			<p className="text-zinc-400">AI 不會告訴你是誰，也不會告訴你有幾個人。</p>
		</CardFrame>
	);
}

export function SharePromptCard({ proposalTitle, onShare, onWait }: { proposalTitle: string; onShare: () => void; onWait: () => void }) {
	return (
		<CardFrame
			tone="poke"
			icon={Megaphone}
			eyebrow="現在可以說了"
			title="發言者正在邀請其他提案"
			testId="share-prompt"
			actions={
				<>
					<CardButton variant="primary" onClick={onShare} testId="share-now">
						現在說出來
					</CardButton>
					<CardButton onClick={onWait}>再等等</CardButton>
				</>
			}
		>
			<p>這是提出你筆記裡這個想法的好時機：</p>
			<ProposalQuote title={proposalTitle} />
		</CardFrame>
	);
}

// --- Condition B: quick poll ---------------------------------------------------------

export interface PollOption {
	id: string;
	label: string;
}

interface QuickPollCardProps {
	proposalTitle: string;
	proposalReason?: string;
	options: PollOption[];
	selectedId?: string;
	remainingMs: number;
	totalMs: number;
	onVote: (optionId: string) => void;
}

export function QuickPollCard({ proposalTitle, proposalReason, options, selectedId, remainingMs, totalMs, onVote }: QuickPollCardProps) {
	return (
		<CardFrame tone="poke" icon={Users} eyebrow="即時反應" title="有人提出另一個提案，你的反應是？" testId="quick-poll" audience="匿名發給還沒發言的人">
			<ProposalQuote title={proposalTitle} reason={proposalReason} />
			<div className="grid gap-2">
				{options.map(option => {
					const isSelected = option.id === selectedId;
					return (
						<button
							key={option.id}
							type="button"
							disabled={!!selectedId}
							onClick={() => onVote(option.id)}
							data-testid={`poll-${option.id}`}
							className={cn(
								"flex items-center justify-between rounded-xl border px-4 py-2.5 text-left text-sm font-medium text-zinc-100 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300",
								isSelected ? "border-amber-300 bg-amber-300/15" : "border-white/15 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent"
							)}
						>
							{option.label}
							{isSelected && <Check className="h-4 w-4 text-amber-200" />}
						</button>
					);
				})}
			</div>
			<CountdownBar remainingMs={remainingMs} totalMs={totalMs} />
			<p className="text-xs text-zinc-400">匿名回應；時間到沒有選，就當作沒有反應。</p>
		</CardFrame>
	);
}

export function PollStatusCard({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
	return (
		<CardFrame tone="poke" icon={Users} eyebrow="即時反應" title="正在收集大家對你提案的反應" testId="poll-status">
			<p>你的提案已匿名發給還沒發言的人，發言者不會收到。</p>
			<CountdownBar remainingMs={remainingMs} totalMs={totalMs} />
		</CardFrame>
	);
}

interface PollResultCardProps {
	proposalTitle: string;
	rows: { label: string; count: number }[];
	noResponse: number;
	isOwner: boolean;
	onClose: () => void;
}

export function PollResultCard({ proposalTitle, rows, noResponse, isOwner, onClose }: PollResultCardProps) {
	const total = rows.reduce((sum, row) => sum + row.count, 0) + noResponse;
	return (
		<CardFrame tone="poke" icon={Users} eyebrow="即時反應結果" title={isOwner ? "你的提案收到這些反應" : "匿名提案收到這些反應"} onClose={onClose} testId="poll-result" audience="所有人都看得到">
			<ProposalQuote title={proposalTitle} />
			<ul className="grid gap-1.5">
				{[...rows, { label: "沒有回應", count: noResponse }].map(row => (
					<li key={row.label} className="grid grid-cols-[9rem_1fr_1.5rem] items-center gap-3">
						<span className={row.count === 0 ? "text-zinc-500" : "text-zinc-200"}>{row.label}</span>
						<span className="h-1.5 overflow-hidden rounded-full bg-white/10">
							<span className="block h-full rounded-full bg-amber-300" style={{ width: total === 0 ? 0 : `${(row.count / total) * 100}%` }} />
						</span>
						<span className="text-right tabular-nums text-zinc-200">{row.count}</span>
					</li>
				))}
			</ul>
			<p className="text-xs text-zinc-400">只顯示人數，不顯示是誰選的。提案已放進提案面板。</p>
		</CardFrame>
	);
}

// --- Condition C: ask one person at a time -------------------------------------------

interface AskCardProps {
	proposalTitle: string;
	proposalReason?: string;
	position: number;
	onRespond: (response: { supports: boolean; action: "bring" | "keep" }) => void;
}

export function AskCard({ proposalTitle, proposalReason, position, onRespond }: AskCardProps) {
	const [supports, setSupports] = useState<boolean | null>(null);
	const stanceButton = (value: boolean, label: string) => (
		<button
			type="button"
			aria-pressed={supports === value}
			onClick={() => setSupports(value)}
			data-testid={value ? "ask-support" : "ask-unsure"}
			className={cn(
				"flex-1 rounded-xl border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300",
				supports === value ? "border-amber-300 bg-amber-300/15 text-zinc-50" : "border-white/15 text-zinc-200 hover:bg-white/10"
			)}
		>
			{label}
		</button>
	);

	return (
		<CardFrame tone="poke" icon={MessageCircleQuestion} eyebrow={`AI 私下問你 · 第 ${position} 位`} title="有個還沒被討論的想法，想聽聽你的看法" testId="ask-card">
			<ProposalQuote title={proposalTitle} reason={proposalReason} />
			<div>
				<p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">1 · 你自己支持這個點子嗎？</p>
				<div className="flex gap-2">
					{stanceButton(true, "我支持這個點子")}
					{stanceButton(false, "我不一定支持")}
				</div>
			</div>
			<div>
				<p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-zinc-400">2 · 你願意幫這個人把點子說出來嗎？</p>
				<div className="flex flex-wrap gap-2">
					<CardButton variant="primary" disabled={supports === null} onClick={() => supports !== null && onRespond({ supports, action: "bring" })} testId="ask-bring">
						現在提出（Bring it on）
					</CardButton>
					<CardButton disabled={supports === null} onClick={() => supports !== null && onRespond({ supports, action: "keep" })} testId="ask-keep">
						先留在筆記（Keep it in the note）
					</CardButton>
				</div>
			</div>
			<p className="text-xs text-zinc-400">這兩題是分開的：不支持也可以幫忙說，支持也可以先不提。選「先留在筆記」，AI 會改問下一位。</p>
		</CardFrame>
	);
}

export function AskProgressCard({ position, total }: { position: number; total: number }) {
	return (
		<CardFrame tone="poke" icon={MessageCircleQuestion} eyebrow="逐一詢問" title={`AI 正在私下詢問第 ${position} 位`} testId="ask-progress">
			<p>AI 會先問最可能有興趣的人；對方選「先留在筆記」就換下一位。對方不會知道是你提的。</p>
			<ol className="flex items-center gap-2" aria-label={`第 ${position} 位，共 ${total} 位`}>
				{Array.from({ length: total }, (_, index) => (
					<li key={index} className={cn("h-1.5 flex-1 rounded-full", index + 1 < position ? "bg-zinc-500" : index + 1 === position ? "bg-amber-300" : "bg-white/10")} />
				))}
			</ol>
		</CardFrame>
	);
}

// --- Periodic check-in ---------------------------------------------------------------

interface CheckInCardProps {
	round: number;
	summary: string;
	response?: "agree" | "other";
	onRespond: (choice: "agree" | "other") => void;
}

export function CheckInCard({ round, summary, response, onRespond }: CheckInCardProps) {
	return (
		<CardFrame
			tone="summary"
			icon={Sparkles}
			eyebrow={`定期小結 · 第 ${round} 次`}
			title="目前的討論方向"
			testId="check-in"
			audience="每個人各自回答"
			actions={
				response ? undefined : (
					<>
						<CardButton variant="primary" onClick={() => onRespond("agree")} testId="checkin-agree">
							同意目前方向
						</CardButton>
						<CardButton onClick={() => onRespond("other")} testId="checkin-other">
							有其他想法
						</CardButton>
					</>
				)
			}
		>
			<p className="text-base text-zinc-100">{summary}</p>
			{response ? (
				<p className="flex items-center gap-2 text-zinc-300">
					<Check className="h-4 w-4 text-sky-300" />
					已回覆「{response === "agree" ? "同意目前方向" : "有其他想法"}」，等其他人回覆。
				</p>
			) : (
				<p className="text-zinc-400">每個人都會被問一次。結果只會說「是否還有人有其他想法」，不會顯示是誰。</p>
			)}
		</CardFrame>
	);
}

// --- Notices -------------------------------------------------------------------------

export function NoticeToast({ text, isPrivate }: { text: string; isPrivate: boolean }) {
	const Icon = isPrivate ? NotebookPen : Sparkles;
	return (
		<div
			className="meet-card-in flex max-w-[420px] items-start gap-2.5 rounded-xl border border-white/10 bg-[#1f2026]/95 px-4 py-3 text-sm leading-relaxed text-zinc-200 shadow-xl shadow-black/40"
			role="status"
		>
			<Icon className={cn("mt-0.5 h-4 w-4 shrink-0", isPrivate ? "text-violet-300" : "text-sky-300")} />
			<div>
				<p>{text}</p>
				<p className="mt-0.5 text-xs text-zinc-500">{isPrivate ? "只有你看得到" : "所有人都看得到"}</p>
			</div>
		</div>
	);
}

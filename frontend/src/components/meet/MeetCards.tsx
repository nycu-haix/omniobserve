import { Check, Lightbulb, Lock, Megaphone, MessageCircleQuestion, Sparkles, Timer, Users, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { cn } from "../../lib/utils";

// Small notification cards the AI slides in from the corner for one participant at a time.
// They are presentational: the scripted demo and the real meeting decide when to show
// them and what the buttons do.

type Tone = "similar" | "poke" | "summary";

/**
 * Where a card is drawn: as a floating corner notification, or inline in the prompt
 * history of the side panel. Only corner cards can be closed; closing never answers.
 */
interface CardSurfaceValue {
	variant: "toast" | "log";
	onClose?: () => void;
}

const CardSurfaceContext = createContext<CardSurfaceValue>({ variant: "toast" });

export function CardSurface({ variant, onClose, children }: CardSurfaceValue & { children: ReactNode }) {
	return <CardSurfaceContext.Provider value={{ variant, onClose }}>{children}</CardSurfaceContext.Provider>;
}

const toneColor: Record<Tone, string> = {
	similar: "text-[#8430ce]",
	poke: "text-[#b06000]",
	summary: "text-[#0b57d0]"
};

interface CardFrameProps {
	tone: Tone;
	icon: LucideIcon;
	eyebrow: string;
	title: string;
	children?: ReactNode;
	actions?: ReactNode;
	testId?: string;
	/** Who else receives this card. Defaults to nobody. */
	audience?: string;
}

function CardFrame({ tone, icon: Icon, eyebrow, title, children, actions, testId, audience }: CardFrameProps) {
	const { variant, onClose } = useContext(CardSurfaceContext);
	return (
		<section
			className={cn("max-w-full rounded-xl bg-white p-4 text-[#1f1f1f]", variant === "toast" ? "w-[360px] shadow-[0_4px_20px_rgba(0,0,0,0.45)]" : "w-full border border-[#c4c7c5]")}
			data-testid={testId}
			data-surface={variant}
		>
			<div className="flex items-center gap-1.5 text-[11px] leading-4 text-[#5f6368]">
				<Icon className={cn("h-3.5 w-3.5", toneColor[tone])} />
				<span className={cn("font-medium", toneColor[tone])}>{eyebrow}</span>
				<span aria-hidden="true">·</span>
				{!audience && <Lock className="h-3 w-3" />}
				<span>{audience ?? "只有你看得到"}</span>
				{onClose && (
					<button
						type="button"
						className="-my-1 -mr-1 ml-auto grid h-6 w-6 place-items-center rounded-full text-[#5f6368] hover:bg-black/[0.06]"
						aria-label="收起（之後可以在 AI 提示紀錄找到）"
						title="收起（之後可以在 AI 提示紀錄找到）"
						data-testid="card-close"
						onClick={onClose}
					>
						<X className="h-3.5 w-3.5" />
					</button>
				)}
			</div>
			<h3 className="mt-1.5 text-[15px] font-medium leading-5">{title}</h3>
			{children && <div className="mt-1 space-y-2.5 text-[13px] leading-5 text-[#444746]">{children}</div>}
			{actions && <div className="mt-3 flex flex-wrap justify-end gap-2">{actions}</div>}
		</section>
	);
}

interface CardButtonProps {
	children: ReactNode;
	onClick: () => void;
	/** `filled` for the one obvious next step, `outlined` for choices of equal weight, `text` for the quiet way out. */
	variant?: "filled" | "outlined" | "text";
	title?: string;
	testId?: string;
}

function CardButton({ children, onClick, variant = "text", title, testId }: CardButtonProps) {
	return (
		<button
			type="button"
			onClick={onClick}
			title={title}
			data-testid={testId}
			className={cn(
				"h-9 rounded-full px-4 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0b57d0]",
				variant === "filled" && "bg-[#0b57d0] text-white hover:bg-[#0a4fc0]",
				variant === "outlined" && "border border-[#747775] text-[#0b57d0] hover:bg-[#0b57d0]/[0.08]",
				variant === "text" && "text-[#0b57d0] hover:bg-[#0b57d0]/[0.08]"
			)}
		>
			{children}
		</button>
	);
}

function ProposalQuote({ title, reason }: { title: string; reason?: string }) {
	return (
		<blockquote className="rounded-lg bg-[#f0f4f9] px-3 py-2">
			<p className="text-[13px] font-medium text-[#1f1f1f]">{title}</p>
			{reason && <p className="text-xs leading-[18px] text-[#5f6368]">{reason}</p>}
		</blockquote>
	);
}

function CountdownBar({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
	const seconds = Math.ceil(remainingMs / 1000);
	return (
		<div className="flex items-center gap-2" role="timer" aria-label={`剩下 ${seconds} 秒`}>
			<Timer className="h-3.5 w-3.5 shrink-0 text-[#b06000]" />
			<div className="h-1 flex-1 overflow-hidden rounded-full bg-[#e9eef6]">
				<div className="h-full rounded-full bg-[#e37400] transition-[width] duration-200 ease-linear" style={{ width: `${Math.max(0, Math.min(100, (remainingMs / totalMs) * 100))}%` }} />
			</div>
			<span className="w-9 text-right text-xs tabular-nums text-[#5f6368]">{seconds} 秒</span>
		</div>
	);
}

// --- Similar cue -------------------------------------------------------------------

interface SimilarCueCardProps {
	/** What starting a poke will do under the active condition, shown as the button's tooltip. */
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
			testId="similar-cue"
			actions={
				onPoke ? (
					<>
						<CardButton onClick={onKeep}>先留在筆記</CardButton>
						<CardButton variant="filled" onClick={onPoke} title={pokeHint} testId="cue-poke">
							請 AI 幫我試探
						</CardButton>
					</>
				) : (
					<CardButton onClick={onDismiss}>知道了</CardButton>
				)
			}
		>
			<p>對方想的是另一個提案。不會透露是誰，也不會透露有幾個人。</p>
		</CardFrame>
	);
}

// --- Condition A: nudge the current speaker ------------------------------------------

export function SpeakerPokeCard({ onInvite, onLater }: { onInvite: () => void; onLater: () => void }) {
	return (
		<CardFrame
			tone="poke"
			icon={Megaphone}
			eyebrow="給發言者"
			title="有人有不同的想法"
			testId="poke-speaker"
			actions={
				<>
					<CardButton onClick={onLater}>稍後再說</CardButton>
					<CardButton variant="filled" onClick={onInvite} testId="speaker-invite">
						邀請其他提案
					</CardButton>
				</>
			}
		>
			<p>定案之前，要不要問問大家還有沒有其他提案？不會顯示是誰，也不會顯示有幾個人。</p>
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
					<CardButton onClick={onWait}>再等等</CardButton>
					<CardButton variant="filled" onClick={onShare} testId="share-now">
						現在說出來
					</CardButton>
				</>
			}
		>
			<p>這是說出你筆記裡「{proposalTitle}」的好時機。</p>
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
		<CardFrame tone="poke" icon={Users} eyebrow="即時反應" title={`有人提出：${proposalTitle}`} testId="quick-poll" audience="匿名發給還沒發言的人">
			{proposalReason && <p>{proposalReason}</p>}
			{selectedId ? (
				<p className="flex items-center gap-1.5 text-[#1f1f1f]" data-testid="poll-received">
					<Check className="h-4 w-4 text-[#0b57d0]" />
					已收到你的回應
				</p>
			) : (
				<div className="flex flex-nowrap gap-1.5">
					{options.map(option => (
						<button
							key={option.id}
							type="button"
							onClick={() => onVote(option.id)}
							data-testid={`poll-${option.id}`}
							className="h-8 whitespace-nowrap rounded-full border border-[#c4c7c5] px-3 text-[13px] font-medium text-[#1f1f1f] transition-colors hover:bg-black/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
						>
							{option.label}
						</button>
					))}
				</div>
			)}
			<CountdownBar remainingMs={remainingMs} totalMs={totalMs} />
		</CardFrame>
	);
}

export function PollStatusCard({ remainingMs, totalMs }: { remainingMs: number; totalMs: number }) {
	return (
		<CardFrame tone="poke" icon={Users} eyebrow="即時反應" title="正在收集大家對你提案的反應" testId="poll-status">
			<p>已匿名發給還沒發言的人，發言者不會收到。結果只會告訴你有沒有人有興趣。</p>
			<CountdownBar remainingMs={remainingMs} totalMs={totalMs} />
		</CardFrame>
	);
}

/** Shown to the sender only, and only when someone was interested. Carries no numbers. */
export function PollOutcomeCard({ proposalTitle, onShare, onWait }: { proposalTitle: string; onShare: () => void; onWait: () => void }) {
	return (
		<CardFrame
			tone="poke"
			icon={Users}
			eyebrow="即時反應結果"
			title="有人對這個想法有興趣"
			testId="poll-outcome"
			actions={
				<>
					<CardButton variant="outlined" onClick={onWait} testId="outcome-wait">
						先留在筆記
					</CardButton>
					<CardButton variant="outlined" onClick={onShare} testId="outcome-share">
						現在說出來
					</CardButton>
				</>
			}
		>
			<p>要不要現在說出「{proposalTitle}」？AI 不會告訴你是誰，也不會告訴你有幾個人。發言者沒有收到任何通知。</p>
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
	// Two separate questions on two steps: supporting the idea, then being willing to voice it.
	const [supports, setSupports] = useState<boolean | null>(null);

	if (supports === null) {
		return (
			<CardFrame
				tone="poke"
				icon={MessageCircleQuestion}
				eyebrow={`AI 私下問你 · 第 ${position} 位 · 1/2`}
				title="有個還沒被討論的想法，你自己支持嗎？"
				testId="ask-card"
				actions={
					<>
						<CardButton variant="outlined" onClick={() => setSupports(false)} testId="ask-unsure">
							我不一定支持
						</CardButton>
						<CardButton variant="outlined" onClick={() => setSupports(true)} testId="ask-support">
							我支持這個點子
						</CardButton>
					</>
				}
			>
				<ProposalQuote title={proposalTitle} reason={proposalReason} />
			</CardFrame>
		);
	}

	return (
		<CardFrame
			tone="poke"
			icon={MessageCircleQuestion}
			eyebrow={`AI 私下問你 · 第 ${position} 位 · 2/2`}
			title="你願意幫這個人把點子說出來嗎？"
			testId="ask-card"
			actions={
				<>
					<CardButton variant="outlined" onClick={() => onRespond({ supports, action: "keep" })} testId="ask-keep">
						先留在筆記
					</CardButton>
					<CardButton variant="outlined" onClick={() => onRespond({ supports, action: "bring" })} testId="ask-bring">
						現在提出
					</CardButton>
				</>
			}
		>
			<p>
				「{proposalTitle}」· 你剛才選了
				<button type="button" className="mx-1 font-medium text-[#0b57d0] underline-offset-2 hover:underline" onClick={() => setSupports(null)} data-testid="ask-stance">
					{supports ? "支持" : "不一定支持"}
				</button>
			</p>
			<p className="text-xs text-[#5f6368]">和上一題無關：不支持也可以幫忙說。Keep it in the note = AI 改問下一位；Bring it on = 由你現在提出。</p>
		</CardFrame>
	);
}

export function AskProgressCard({ position, total }: { position: number; total: number }) {
	return (
		<CardFrame tone="poke" icon={MessageCircleQuestion} eyebrow="逐一詢問" title={`AI 正在私下詢問第 ${position} 位`} testId="ask-progress">
			<p>先問最可能有興趣的人；對方選「先留在筆記」就換下一位。對方不會知道是你提的。</p>
			<ol className="flex items-center gap-1.5" aria-label={`第 ${position} 位，共 ${total} 位`}>
				{Array.from({ length: total }, (_, index) => (
					<li key={index} className={cn("h-1 flex-1 rounded-full", index + 1 < position ? "bg-[#8e918f]" : index + 1 === position ? "bg-[#e37400]" : "bg-[#e9eef6]")} />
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
			title="目前的方向，你同意嗎？"
			testId="check-in"
			audience="每個人各自回答"
			actions={
				response ? undefined : (
					<>
						<CardButton variant="outlined" onClick={() => onRespond("other")} testId="checkin-other">
							有其他想法
						</CardButton>
						<CardButton variant="outlined" onClick={() => onRespond("agree")} testId="checkin-agree">
							同意目前方向
						</CardButton>
					</>
				)
			}
		>
			<p className="text-[#1f1f1f]">{summary}</p>
			{response && (
				<p className="flex items-center gap-1.5 text-xs text-[#5f6368]">
					<Check className="h-3.5 w-3.5 text-[#0b57d0]" />
					已回覆「{response === "agree" ? "同意目前方向" : "有其他想法"}」，等其他人回覆。
				</p>
			)}
		</CardFrame>
	);
}

// --- Notices and history ------------------------------------------------------------

export function NoticeToast({ text, isPrivate }: { text: string; isPrivate: boolean }) {
	return (
		<div className="max-w-[360px] rounded-lg bg-[#e3e3e3] px-4 py-2.5 text-[13px] leading-5 text-[#1f1f1f] shadow-[0_2px_10px_rgba(0,0,0,0.4)]" role="status">
			<p>{text}</p>
			<p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#5f6368]">
				{isPrivate && <Lock className="h-3 w-3" />}
				{isPrivate ? "只有你看得到" : "所有人都看得到"}
			</p>
		</div>
	);
}

/** One line of prompt history: what the AI showed, and what happened to it. */
export function PromptHistoryRow({ title, resolution, tone }: { title: string; resolution?: string; tone: "answered" | "missed" | "note" }) {
	return (
		<li className="flex items-start gap-2.5 py-2" data-testid="prompt-row" data-tone={tone}>
			<span className={cn("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", tone === "answered" ? "bg-[#146c2e]" : tone === "missed" ? "bg-[#b06000]" : "bg-[#c4c7c5]")} aria-hidden="true" />
			<div className="min-w-0">
				<p className="text-[13px] leading-5 text-[#1f1f1f]">{title}</p>
				{resolution && <p className={cn("text-[11px] leading-4", tone === "missed" ? "text-[#b06000]" : "text-[#5f6368]")}>{resolution}</p>}
			</div>
		</li>
	);
}

import { Eye, Lightbulb, UserRound, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { NOTIFICATION_AUTO_DISMISS_MS } from "../../lib/notificationTiming";
import { shouldAutoDismissSimilarityCue } from "../../lib/similarityCueLifecycle";
import { cn } from "../../lib/utils";
import type { SimilarityCueData, SimilarityPairCueData } from "../../types";
import { Button } from "../ui/Button";

interface SimilarityCueProps {
	cues: SimilarityCueData[];
	onJump: (cue: SimilarityPairCueData) => void;
	onDismiss: (cue: SimilarityCueData, status: "dismissed" | "ignored") => void;
	onShareReason: (cue: SimilarityCueData) => void;
	canJumpToBlock?: (blockId: string) => boolean;
	topContent?: ReactNode;
	isCompactLayout?: boolean;
	cueSlot?: HTMLElement | null;
}

export function SimilarityCue({ cues, onJump, onDismiss, onShareReason, canJumpToBlock, topContent, isCompactLayout = false, cueSlot = null }: SimilarityCueProps) {
	const onDismissRef = useRef(onDismiss);

	useEffect(() => {
		onDismissRef.current = onDismiss;
	}, [onDismiss]);

	useEffect(() => {
		if (cues.length === 0) {
			return;
		}

		const autoDismissCues = cues.filter(shouldAutoDismissSimilarityCue);
		if (autoDismissCues.length === 0) {
			return;
		}

		const timers = autoDismissCues.map(cue => window.setTimeout(() => onDismissRef.current(cue, "ignored"), NOTIFICATION_AUTO_DISMISS_MS));
		return () => timers.forEach(timer => window.clearTimeout(timer));
	}, [cues]);

	if (cues.length === 0 && !topContent) {
		return null;
	}

	const cueStack = (
		<div
			className={cn(
				"flex flex-col gap-2",
				isCompactLayout
					? "max-h-[40dvh] overflow-y-auto pb-2 short:max-h-[50dvh] short:flex-row short:[&>*]:min-w-0 short:[&>*]:flex-1 short:touch:[&_button]:min-h-9"
					: "fixed bottom-28 right-4 z-50 w-[min(360px,calc(100vw-2rem))]"
			)}
		>
			{topContent}
			{cues.map(cue => {
				if (cue.kind === "phase-transition-summary") {
					return (
						<div className="flex animate-in items-start gap-2 slide-in-from-right-4 fade-in-0 rounded-lg border bg-background p-3 shadow-lg max-xl:p-2.5 max-xl:shadow-sm" key={cue.id} role="status">
							<div className="flex min-w-0 flex-1 items-start gap-2 text-sm">
								<Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
								<div className="grid gap-1.5">
									<span>相似想法摘要</span>
									<div className="grid gap-1 text-muted-foreground">
										<span>Same reason：{cue.sameReasonCount} 個</span>
										<span>Different reason：{cue.differentReasonCount} 個</span>
									</div>
								</div>
							</div>
							<Button aria-label="關閉相似想法摘要" className="-mr-1.5 -mt-1.5 h-8 w-8 shrink-0" size="icon" variant="ghost" onClick={() => onDismiss(cue, "dismissed")}>
								<X className="h-4 w-4" />
							</Button>
						</div>
					);
				}

				const isDifferentReason = cue.isSameReason === false;
				const canJump = canJumpToBlock ? canJumpToBlock(cue.blockId) : true;
				const message = isDifferentReason ? "有人和你有相似的想法但原因略有不同。" : "有人和你想法一樣，要不要試著發表？";
				return (
					<div className="animate-in slide-in-from-right-4 fade-in-0 rounded-lg border bg-background p-3 shadow-lg max-xl:p-2.5 max-xl:shadow-sm" key={cue.id} role="status">
						<div className="mb-3 flex items-start gap-2 text-sm max-xl:mb-1.5">
							<Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
							<div className="grid gap-1">
								<span>{message}</span>
								{isDifferentReason && <span className="text-muted-foreground">AI：你想不想讓別人知道你的理由？</span>}
							</div>
						</div>
						<div className="flex flex-wrap justify-end gap-2">
							<Button className="gap-1.5" size="sm" title="分享給相似想法對象" onClick={() => onShareReason(cue)}>
								<UserRound className="h-3.5 w-3.5" />
								分享我的理由
							</Button>
							<Button
								className="gap-1.5"
								size="sm"
								variant={isDifferentReason ? "outline" : "default"}
								onClick={() => canJump && onJump(cue)}
								disabled={!canJump}
								title={canJump ? "查看相關想法" : "找不到可跳轉的 idea block"}
							>
								<Eye className="h-3.5 w-3.5" />
								查看想法
							</Button>
							<Button aria-label="關閉相似想法提示" size="icon" variant="ghost" onClick={() => onDismiss(cue, "dismissed")}>
								<X className="h-4 w-4" />
							</Button>
						</div>
					</div>
				);
			})}
		</div>
	);

	// On small screens the board is one of several views. Cues get their own row above all of them,
	// so they show wherever the participant is and never cover the ranking.
	if (isCompactLayout) {
		return cueSlot ? createPortal(cueStack, cueSlot) : null;
	}
	return cueStack;
}

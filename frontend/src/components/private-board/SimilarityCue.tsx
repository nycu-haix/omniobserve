import { ChevronRight, Eye, Lightbulb, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { NOTIFICATION_AUTO_DISMISS_MS } from "../../lib/notificationTiming";
import { shouldAutoDismissSimilarityCue } from "../../lib/similarityCueLifecycle";
import { cn } from "../../lib/utils";
import type { SimilarityCueData, SimilarityPairCueData } from "../../types";
import { Button } from "../ui/Button";

/** Cues keep the text size they were studied with, while other small buttons grow on larger screens. */
const CUE_BUTTON_TEXT = "[@media(min-width:768px)_and_(min-height:501px)]:text-xs";
/** Other solid buttons are outlined in high contrast mode; these keep the look they were studied with there as well. */
const CUE_SOLID_BUTTON = "forced-colors:[border:0]";

interface SimilarityCueProps {
	cues: SimilarityCueData[];
	onJump: (cue: SimilarityPairCueData) => void;
	onDismiss: (cue: SimilarityCueData, status: "dismissed" | "ignored") => void;
	onShareReason: (cue: SimilarityCueData) => void;
	canJumpToBlock?: (blockId: string) => boolean;
	topContent?: ReactNode;
	isCompactLayout?: boolean;
	cueSlot?: HTMLElement | null;
	isCueSlotVisible?: boolean;
	/** Receives the element that holds the cues, so that the list behind it can keep clear of it. */
	onStackChange?: (element: HTMLDivElement | null) => void;
	/** Desktop only: above this height the similarity cues scroll, so that they never cover the whole list. */
	maxCuesHeight?: number;
	/** Desktop only: above this height the notices scroll. */
	maxNoticesHeight?: number;
	/** Desktop only: distance from the right edge when the cues stand beside the notes instead of over them. */
	besideOffset?: number;
}

export function SimilarityCue({
	cues,
	onJump,
	onDismiss,
	onShareReason,
	canJumpToBlock,
	topContent,
	isCompactLayout = false,
	cueSlot = null,
	isCueSlotVisible = true,
	onStackChange,
	maxCuesHeight,
	maxNoticesHeight,
	besideOffset
}: SimilarityCueProps) {
	const onDismissRef = useRef(onDismiss);
	const [selection, setSelection] = useState<{ cueId: string; summaryId: string | null } | null>(null);

	// Small screens show one cue at a time so the ranking stays usable. A new summary always goes first because it
	// is the only cue that closes by itself; the others wait until the participant answers them.
	const orderedCues = isCompactLayout ? [...cues].sort((first, second) => Number(second.kind === "phase-transition-summary") - Number(first.kind === "phase-transition-summary")) : cues;
	const summaryId = orderedCues.find(cue => cue.kind === "phase-transition-summary")?.id ?? null;
	const isSelectionCurrent = selection !== null && (summaryId === null || selection.summaryId === summaryId);
	const selectedIndex = isSelectionCurrent
		? Math.max(
				0,
				orderedCues.findIndex(cue => cue.id === selection.cueId)
			)
		: 0;
	// On small screens the closing countdown runs only while the summary can actually be seen.
	const isSummaryShown = !isCompactLayout || (isCueSlotVisible && cueSlot !== null && orderedCues[selectedIndex]?.id === summaryId);

	const stackRef = useRef<HTMLDivElement | null>(null);
	const setStackRef = useCallback(
		(node: HTMLDivElement | null) => {
			stackRef.current = node;
			onStackChange?.(node);
		},
		[onStackChange]
	);

	useEffect(() => {
		// Scroll anchoring may otherwise keep a new summary above the visible part of an already scrolled list.
		stackRef.current?.scrollTo({ top: 0 });
	}, [summaryId]);

	const cueListRef = useRef<HTMLDivElement | null>(null);
	const newestCueId = cues[cues.length - 1]?.id;
	useEffect(() => {
		// The newest cue is the last one and must be seen as soon as it arrives.
		if (!isCompactLayout) cueListRef.current?.scrollTo({ top: cueListRef.current.scrollHeight });
	}, [isCompactLayout, maxCuesHeight, newestCueId]);

	useEffect(() => {
		onDismissRef.current = onDismiss;
	}, [onDismiss]);

	useEffect(() => {
		if (cues.length === 0 || !isSummaryShown) {
			return;
		}

		const autoDismissCues = cues.filter(shouldAutoDismissSimilarityCue);
		if (autoDismissCues.length === 0) {
			return;
		}

		const timers = autoDismissCues.map(cue => window.setTimeout(() => onDismissRef.current(cue, "ignored"), NOTIFICATION_AUTO_DISMISS_MS));
		return () => timers.forEach(timer => window.clearTimeout(timer));
	}, [cues, isSummaryShown]);

	if (cues.length === 0 && !topContent) {
		return null;
	}

	const visibleCues = isCompactLayout ? orderedCues.slice(selectedIndex, selectedIndex + 1) : orderedCues;
	const cuePager =
		isCompactLayout && orderedCues.length > 1 ? (
			<Button
				type="button"
				variant="ghost"
				size="sm"
				className="mr-auto gap-1 px-2 tabular-nums"
				aria-label={`第 ${selectedIndex + 1} 則提示，共 ${orderedCues.length} 則，看下一則`}
				onClick={() => setSelection({ cueId: orderedCues[(selectedIndex + 1) % orderedCues.length].id, summaryId })}
			>
				{selectedIndex + 1}/{orderedCues.length} 下一則
				<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
			</Button>
		) : null;

	const cueStack = (
		<div
			ref={setStackRef}
			style={isCompactLayout ? undefined : { right: besideOffset }}
			className={cn(
				// Shown wherever the notes would show them, also while the panel lists the participants instead.
				"cue-original visible flex flex-col gap-2",
				isCompactLayout ? "max-h-[40dvh] overflow-y-auto pb-2 short:max-h-[50dvh] short:touch:[&_button]:min-h-9" : "fixed bottom-28 right-4 z-50 w-[min(360px,calc(100vw-2rem))]"
			)}
		>
			{!isCompactLayout && topContent && (
				<div className={cn("grid shrink-0 gap-2", maxNoticesHeight !== undefined && "overflow-y-auto")} style={{ maxHeight: maxNoticesHeight }} data-cue-notices>
					{topContent}
				</div>
			)}
			<div
				ref={cueListRef}
				data-cue-list
				style={isCompactLayout ? undefined : { maxHeight: maxCuesHeight }}
				className={cn("flex flex-col gap-2 empty:hidden [&>*]:shrink-0", !isCompactLayout && maxCuesHeight !== undefined && "overflow-y-auto")}
			>
				{visibleCues.map(cue => {
					if (cue.kind === "phase-transition-summary") {
						return (
							<div
								className="flex animate-in items-start gap-2 slide-in-from-right-4 fade-in-0 rounded-lg border bg-background p-3 shadow-lg max-xl:p-2.5 max-xl:shadow-sm rail:items-center rail:py-1"
								key={cue.id}
								role="status"
							>
								<div className="flex min-w-0 flex-1 items-start gap-2 text-sm">
									<Lightbulb className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
									<div className="grid gap-1.5 max-xl:flex max-xl:flex-wrap max-xl:items-center max-xl:gap-x-3 max-xl:gap-y-0.5">
										<span>相似想法摘要</span>
										<div className="grid gap-1 text-muted-foreground max-xl:flex max-xl:flex-wrap max-xl:gap-x-3 max-xl:gap-y-0">
											<span>Same reason：{cue.sameReasonCount} 個</span>
											<span>Different reason：{cue.differentReasonCount} 個</span>
										</div>
										{cuePager}
									</div>
								</div>
								<Button aria-label="關閉相似想法摘要" className="-mr-1.5 -mt-1.5 h-8 w-8 shrink-0 rail:mt-0" size="icon" variant="ghost" onClick={() => onDismiss(cue, "dismissed")}>
									<X className="h-4 w-4" />
								</Button>
							</div>
						);
					}

					const isDifferentReason = cue.isSameReason === false;
					const canJump = canJumpToBlock ? canJumpToBlock(cue.blockId) : true;
					const message = isDifferentReason ? "有人和你有相似的想法但原因略有不同。" : "有人和你想法一樣，要不要試著發表？";
					return (
						<div
							className="animate-in slide-in-from-right-4 fade-in-0 rounded-lg border bg-background p-3 shadow-lg max-xl:p-2.5 short:p-1.5 max-xl:shadow-sm max-sm:relative max-sm:pr-11 max-sm:[&>div:last-child]:-mr-8 sm:max-xl:flex sm:max-xl:items-center sm:max-xl:gap-3"
							key={cue.id}
							role="status"
						>
							<div className="mb-3 flex items-start gap-2 text-sm max-xl:mb-1.5 sm:max-xl:mb-0 sm:max-xl:flex-1">
								<Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
								<div className="grid gap-1">
									<span>{message}</span>
									{isDifferentReason && <span className="text-muted-foreground">AI：你想不想讓別人知道你的理由？</span>}
								</div>
							</div>
							<div className="flex flex-wrap items-center justify-end gap-2 max-sm:gap-1">
								{cuePager}
								<Button className={cn("gap-1.5", CUE_BUTTON_TEXT, CUE_SOLID_BUTTON)} size="sm" title="分享給相似想法對象" onClick={() => onShareReason(cue)}>
									<UserRound className="h-3.5 w-3.5" />
									分享我的理由
								</Button>
								<Button
									// Cues keep the look they were studied with, also when unavailable.
									className={cn("gap-1.5", CUE_BUTTON_TEXT, !isDifferentReason && CUE_SOLID_BUTTON, !isDifferentReason && "disabled:bg-primary disabled:text-primary-foreground disabled:shadow")}
									size="sm"
									variant={isDifferentReason ? "outline" : "default"}
									onClick={() => canJump && onJump(cue)}
									disabled={!canJump}
									title={canJump ? "查看相關想法" : "找不到可跳轉的 idea block"}
								>
									<Eye className="h-3.5 w-3.5" />
									查看想法
								</Button>
								<Button aria-label="關閉相似想法提示" className="max-sm:absolute max-sm:-top-0.5 max-sm:right-0.5" size="icon" variant="ghost" onClick={() => onDismiss(cue, "dismissed")}>
									<X className="h-4 w-4" />
								</Button>
							</div>
						</div>
					);
				})}
			</div>
			{isCompactLayout && topContent}
		</div>
	);

	// On small screens the board is one of several views. Cues get their own row above all of them,
	// so they show wherever the participant is and never cover the ranking.
	if (isCompactLayout) {
		return cueSlot ? createPortal(cueStack, cueSlot) : null;
	}
	return cueStack;
}

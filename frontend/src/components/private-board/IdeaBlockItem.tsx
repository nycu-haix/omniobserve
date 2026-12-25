import { ChevronDown, ChevronRight, CircleDashed, FileText, MessageSquareShare, Pencil, RotateCcw, Trash2, UserRound } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { DEFAULT_SESSION_PHASE, isGroupPhase, type SessionPhase } from "../../lib/sessionPhase";
import { isSimilarityCueDisplayPhase } from "../../lib/similarityCueLifecycle";
import { cn } from "../../lib/utils";
import type { IdeaBlock } from "../../types";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../ui/Tooltip";

interface IdeaBlockItemProps {
	block: IdeaBlock;
	isHighlighted?: boolean;
	onToggle: (id: string) => void;
	onSave: (id: string, values: { summary: string; aiSummary: string; transcript: string; updateTitle?: boolean }) => Promise<void> | void;
	onDelete?: (id: string) => Promise<void> | void;
	onRestore?: (id: string) => Promise<void> | void;
	onJumpToTranscript?: (block: IdeaBlock) => void;
	onShareToChat?: (block: IdeaBlock) => void;
	onShareSimilarityReason?: (block: IdeaBlock) => void;
	canJumpToTranscript?: boolean;
	canShareToChat?: boolean;
	currentPhase?: SessionPhase;
	showSimilarityCue?: boolean;
}

export function IdeaBlockItem({
	block,
	isHighlighted = false,
	onToggle,
	onSave,
	onDelete,
	onRestore,
	onJumpToTranscript,
	onShareToChat,
	onShareSimilarityReason,
	canJumpToTranscript = false,
	canShareToChat = false,
	currentPhase = DEFAULT_SESSION_PHASE,
	showSimilarityCue = true
}: IdeaBlockItemProps) {
	const titleHintId = useId();
	const [draftTitle, setDraftTitle] = useState(block.summary);
	const [savedTitle, setSavedTitle] = useState(block.summary);
	const [draftAiSummary, setDraftAiSummary] = useState(block.aiSummary || "");
	const [draftTranscript, setDraftTranscript] = useState(block.transcript || "");
	const [savedAiSummary, setSavedAiSummary] = useState(block.aiSummary || "");
	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);
	const [isRestoring, setIsRestoring] = useState(false);
	const [isEditingTitle, setIsEditingTitle] = useState(false);
	const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
	const shouldRefocusDeleteRef = useRef(false);
	const itemRootRef = useRef<HTMLDivElement | null>(null);
	const aiSummaryTextareaRef = useRef<HTMLTextAreaElement | null>(null);

	const isGenerating = block.status === "generating";
	const isDeleted = !!block.isDeleted;
	const canToggle = !isGenerating && !isEditingTitle && !isDeleted;
	const Chevron = block.expanded ? ChevronDown : ChevronRight;
	const aiSummaryChanged = draftAiSummary.trim() !== savedAiSummary.trim();
	const canSaveAiSummary = draftAiSummary.trim().length > 0 && aiSummaryChanged && !isSaving && !isDeleted;
	const titleChanged = draftTitle.trim() !== savedTitle.trim();
	const titleTooLong = draftTitle.trim().length > 20;
	const canSaveTitle = draftTitle.trim().length > 0 && titleChanged && !titleTooLong && !isSaving && !isDeleted;
	const rowLabel = block.isDraft ? draftAiSummary.trim() || block.summary : savedTitle;
	const generatingLabel = rowLabel.trim() || "正在生成...";
	const hasLinkedTranscript = canJumpToTranscript && (!!block.transcriptLineId || (block.sourceTranscriptIds?.length ?? 0) > 0);
	const canShareCurrentBlock = !!onShareToChat && canShareToChat && isGroupPhase(currentPhase) && !isGenerating && !isDeleted && !!(block.aiSummary?.trim() || block.summary.trim());
	const shareButtonTitle = isGroupPhase(currentPhase) ? "公開分享到聊天室" : "Public Phase 才能送到聊天室";
	const shareSimilarityReasonTitle = "分享給相似想法對象";
	const shouldShowCue = showSimilarityCue && block.hasCue && isSimilarityCueDisplayPhase(currentPhase);
	const shouldShowPublicContext = !!block.publicContextRelevant && !isDeleted && !isGenerating;
	const hasSameSimilarityReason = block.similarityHasSameReason ?? block.similarityIsSameReason === true;
	const hasDifferentSimilarityReason = block.similarityHasDifferentReason ?? block.similarityIsSameReason === false;
	const shouldShowSimilarityReasonShareAction = shouldShowCue && !isGenerating && !isDeleted;
	const canShareSimilarityReason = shouldShowSimilarityReasonShareAction && !!onShareSimilarityReason && !!(block.aiSummary?.trim() || block.summary.trim());
	const hasMixedSimilarityReasons = hasSameSimilarityReason && hasDifferentSimilarityReason;
	// The tags keep the typeface they were studied with.
	const similarityReasonTag =
		!hasSameSimilarityReason && !hasDifferentSimilarityReason
			? null
			: {
					label: hasMixedSimilarityReasons ? "same + different" : hasSameSimilarityReason ? "same reason" : "different reason",
					className: hasMixedSimilarityReasons
						? "font-sans border-neutral-900/30 bg-[#ffeace] text-neutral-900"
						: hasSameSimilarityReason
							? "font-sans border-green-700/30 bg-green-100 text-green-900"
							: "font-sans border-yellow-700/30 bg-yellow-100 text-yellow-900"
				};
	const similarityReasonTitleColor =
		shouldShowCue && (hasSameSimilarityReason || hasDifferentSimilarityReason)
			? hasMixedSimilarityReasons
				? "bg-[#ffeace]"
				: hasSameSimilarityReason
					? "bg-[rgb(205,255,186)]"
					: "bg-[rgb(255,249,184)]"
			: null;
	const sharedReasons = block.sharedReasons ?? [];

	useEffect(() => {
		const timer = window.setTimeout(() => {
			setDraftTitle(block.summary);
			setSavedTitle(block.summary);
			setDraftAiSummary(block.aiSummary || "");
			setSavedAiSummary(block.aiSummary || "");
			setDraftTranscript(block.transcript || "");
			setSaveError(null);
			setIsEditingTitle(false);
			setShowDeleteConfirm(false);
		}, 0);

		return () => window.clearTimeout(timer);
	}, [block.aiSummary, block.summary, block.transcript, block.id]);

	useLayoutEffect(() => {
		const textarea = aiSummaryTextareaRef.current;
		if (!textarea || !block.expanded || isGenerating) {
			return;
		}

		textarea.style.height = "auto";
		textarea.style.height = `${textarea.scrollHeight}px`;
	}, [block.expanded, draftAiSummary, isGenerating]);

	useEffect(() => {
		if (!showDeleteConfirm) {
			return;
		}

		const closeDeleteConfirmOnOutsidePointer = (event: PointerEvent) => {
			const target = event.target;
			if (target instanceof Node && itemRootRef.current?.contains(target)) {
				return;
			}
			setShowDeleteConfirm(false);
		};

		const closeDeleteConfirmOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				shouldRefocusDeleteRef.current = true;
				setShowDeleteConfirm(false);
			}
		};

		document.addEventListener("pointerdown", closeDeleteConfirmOnOutsidePointer);
		document.addEventListener("keydown", closeDeleteConfirmOnEscape);
		return () => {
			document.removeEventListener("pointerdown", closeDeleteConfirmOnOutsidePointer);
			document.removeEventListener("keydown", closeDeleteConfirmOnEscape);
		};
	}, [showDeleteConfirm]);

	const toggle = () => {
		// A confirmation nobody can see must not still be waiting when the card opens again.
		setShowDeleteConfirm(false);
		onToggle(block.id);
	};

	const cancelAiSummaryEditing = () => {
		setDraftAiSummary(savedAiSummary);
		setSaveError(null);
	};

	const startTitleEditing = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (isDeleted) {
			return;
		}
		setDraftTitle(savedTitle);
		setSaveError(null);
		setShowDeleteConfirm(false);
		setIsEditingTitle(true);
	};

	const cancelTitleEditing = () => {
		setDraftTitle(savedTitle);
		setSaveError(null);
		setIsEditingTitle(false);
	};

	const deleteBlock = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (isDeleted) {
			return;
		}
		setShowDeleteConfirm(true);
	};

	const shareBlockToChat = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (!canShareCurrentBlock) {
			return;
		}
		setShowDeleteConfirm(false);
		onShareToChat?.(block);
	};

	const shareSimilarityReason = (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (!canShareSimilarityReason) {
			return;
		}
		setShowDeleteConfirm(false);
		onShareSimilarityReason?.(block);
	};

	const confirmDelete = async () => {
		if (!onDelete || isDeleting || isDeleted) {
			return;
		}

		setIsDeleting(true);
		setShowDeleteConfirm(false);
		setSaveError(null);
		try {
			await onDelete(block.id);
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "刪除失敗，請稍後再試一次。");
		} finally {
			setIsDeleting(false);
		}
	};

	const restoreBlock = async (event: MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation();
		if (!onRestore || isRestoring || !isDeleted) {
			return;
		}

		setIsRestoring(true);
		setSaveError(null);
		try {
			await onRestore(block.id);
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "復原失敗，請稍後再試一次。");
		} finally {
			setIsRestoring(false);
		}
	};

	const saveDraft = async () => {
		const nextAiSummary = draftAiSummary.trim();
		const nextSummary = nextAiSummary.slice(0, 20) || "Idea";
		if (!nextAiSummary || isSaving || isDeleted) {
			return;
		}

		setIsSaving(true);
		setSaveError(null);
		try {
			await onSave(block.id, {
				summary: block.isDraft ? nextSummary : savedTitle,
				aiSummary: nextAiSummary,
				transcript: draftTranscript.trim()
			});
			setDraftAiSummary(nextAiSummary);
			setSavedAiSummary(nextAiSummary);
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "儲存失敗，請稍後再試一次。");
		} finally {
			setIsSaving(false);
		}
	};

	const saveTitle = async () => {
		const nextTitle = draftTitle.trim();
		if (!nextTitle || nextTitle.length > 20 || isSaving || isDeleted) {
			return;
		}

		setIsSaving(true);
		setSaveError(null);
		try {
			await onSave(block.id, {
				summary: nextTitle,
				aiSummary: draftAiSummary.trim() || savedAiSummary,
				transcript: draftTranscript.trim(),
				updateTitle: true
			});
			setDraftTitle(nextTitle);
			setSavedTitle(nextTitle);
			setIsEditingTitle(false);
		} catch (error) {
			setSaveError(error instanceof Error ? error.message : "儲存失敗，請稍後再試一次。");
		} finally {
			setIsSaving(false);
		}
	};

	const icon = isGenerating ? (
		<CircleDashed className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	) : isDeleted ? null : (
		<Chevron className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
	);

	const row = (
		<div
			className={cn(
				"relative flex min-h-8 w-full flex-wrap items-center gap-x-2 rounded-lg border bg-background px-2.5 py-1.5 touch:py-0.5 text-left transition-colors",
				shouldShowCue && "border-[#0f172a] bg-accent",
				shouldShowPublicContext && "border-neutral-900/70 pt-5",
				similarityReasonTitleColor,
				isDeleted && "border-muted bg-muted/35 text-muted-foreground",
				isHighlighted && !block.expanded && "ring-2 ring-primary",
				block.expanded && !isGenerating && !isDeleted && "rounded-b-none border-x-0 border-t-0 border-b-border",
				isGenerating && "animate-pulse text-muted-foreground"
			)}
			onClick={() => {
				if (canToggle) {
					toggle();
				}
			}}
		>
			{block.isUnread && !isDeleted && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-background" role="img" aria-label="未讀想法" />}
			{shouldShowPublicContext && (
				<span
					className="pointer-events-none absolute left-3 top-1.5 z-10 rounded-sm border border-neutral-900/70 bg-background px-1.5 py-0.5 text-[11px] font-semibold leading-none text-neutral-900 shadow-sm"
					aria-label="現在公開討論相關"
					title="現在公開討論相關"
				>
					NOW
				</span>
			)}
			{isEditingTitle ? (
				<textarea
					rows={2}
					className={cn(
						"w-full basis-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm leading-6 outline-none transition-colors focus:border-ring focus:ring-1 focus:ring-ring touch:text-base",
						titleTooLong && "border-destructive focus:border-destructive focus:ring-destructive"
					)}
					aria-label="想法標題"
					aria-invalid={titleTooLong}
					aria-describedby={titleHintId}
					value={draftTitle}
					onClick={event => event.stopPropagation()}
					onChange={event => setDraftTitle(event.target.value.replace(/\n/g, ""))}
					onKeyDown={event => {
						event.stopPropagation();
						if (event.key === "Enter" && !event.nativeEvent.isComposing) {
							event.preventDefault();
							void saveTitle();
						}
						if (event.key === "Escape") {
							event.preventDefault();
							cancelTitleEditing();
						}
					}}
					autoFocus
				/>
			) : (
				<button
					type="button"
					className="flex min-w-20 flex-1 items-center gap-2 max-sm:min-w-[min(9.5rem,100%)] rounded-sm py-0.5 text-left text-sm leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default touch:min-h-11"
					aria-expanded={canToggle ? !!block.expanded : undefined}
					disabled={!canToggle}
					onClick={event => {
						event.stopPropagation();
						toggle();
					}}
				>
					{icon}
					<span className={cn("min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]", isDeleted && "line-through")}>{isGenerating ? generatingLabel : rowLabel}</span>
				</button>
			)}
			{!isGenerating && (
				<div
					className={cn(
						"relative ml-auto flex flex-wrap items-center justify-end gap-1",
						isEditingTitle ? "mt-1.5 w-full gap-2" : "shrink-0 xl:-my-1",
						shouldShowCue && similarityReasonTag && !isEditingTitle && "max-sm:-mt-2.5"
					)}
				>
					{isEditingTitle ? (
						<>
							<span
								id={titleHintId}
								className={cn("mr-auto text-xs leading-5 text-muted-foreground", (titleTooLong || saveError) && "font-medium text-destructive")}
								role={titleTooLong || saveError ? "alert" : undefined}
							>
								{saveError || (titleTooLong ? `${draftTitle.trim().length}/20 字，請縮短標題` : `${draftTitle.trim().length}/20 字`)}
							</span>
							<Button
								aria-label="取消編輯標題"
								className="h-8 px-3"
								size="sm"
								variant="ghost"
								onClick={event => {
									event.stopPropagation();
									cancelTitleEditing();
								}}
								disabled={isSaving}
							>
								取消
							</Button>
							<Button
								aria-label="儲存標題"
								className="h-8 px-3"
								size="sm"
								onClick={event => {
									event.stopPropagation();
									void saveTitle();
								}}
								disabled={!canSaveTitle}
							>
								儲存
							</Button>
						</>
					) : (
						<>
							{shouldShowCue && similarityReasonTag && (
								<Badge className={cn("shrink-0 whitespace-nowrap", similarityReasonTag.className)} variant="outline">
									{similarityReasonTag.label}
								</Badge>
							)}
							{isDeleted && (
								<Button aria-label={`復原想法：${rowLabel}`} className="h-7 gap-1.5 px-2 text-xs md:text-[13px]" size="sm" variant="outline" onClick={restoreBlock} disabled={isRestoring}>
									<RotateCcw className={cn("h-3.5 w-3.5", isRestoring && "animate-spin")} aria-hidden="true" />
									復原
								</Button>
							)}
							{!isDeleted && canShareCurrentBlock && (
								<Button
									aria-label={`${shareButtonTitle}：${rowLabel}`}
									className="h-7 gap-1.5 px-2 text-xs md:text-[13px]"
									title={shareButtonTitle}
									size="sm"
									variant="ghost"
									onClick={shareBlockToChat}
								>
									<MessageSquareShare className="h-3.5 w-3.5" aria-hidden="true" />
									傳到聊天
								</Button>
							)}
						</>
					)}
				</div>
			)}
		</div>
	);

	const isExpanded = !!block.expanded && !isGenerating && !isDeleted;

	return (
		<div
			ref={itemRootRef}
			className={cn(isExpanded ? "rounded-lg border bg-background" : "grid gap-2", isExpanded && shouldShowCue && "border-[#0f172a]", isExpanded && isHighlighted && "ring-2 ring-primary")}
		>
			{shouldShowCue && block.cueText ? (
				<TooltipProvider>
					<Tooltip>
						<TooltipTrigger asChild>{row}</TooltipTrigger>
						<TooltipContent>{block.cueText}</TooltipContent>
					</Tooltip>
				</TooltipProvider>
			) : (
				row
			)}

			{isDeleted && saveError && (
				<p className="ml-7 text-xs font-medium leading-5 text-destructive" role="alert">
					{saveError}
				</p>
			)}

			{isExpanded && (
				<div className="grid gap-1.5 p-2.5 pt-2">
					{shouldShowCue && (
						<div className="flex flex-wrap items-center gap-1.5">
							{shouldShowSimilarityReasonShareAction && (
								<Button
									aria-label="分享我的理由給相似想法對象"
									className="h-6 gap-1.5 border-yellow-700/30 px-2 text-xs text-yellow-950 hover:bg-yellow-100"
									size="sm"
									title={shareSimilarityReasonTitle}
									variant="outline"
									onClick={shareSimilarityReason}
									disabled={!canShareSimilarityReason}
								>
									<UserRound className="h-3.5 w-3.5" />
									分享我的理由
								</Button>
							)}
						</div>
					)}

					{showSimilarityCue && sharedReasons.length > 0 && (
						<div className="grid gap-2 rounded-md border border-yellow-700/30 bg-yellow-50 px-3 py-2 text-sm">
							<div className="flex flex-wrap items-center gap-2">
								<Badge className="w-fit border-yellow-700/30 bg-yellow-100 text-yellow-900" variant="outline">
									匿名分享的理由
								</Badge>
							</div>
							{sharedReasons.map(reason => (
								<div className="grid gap-1 border-t border-yellow-700/20 pt-2 first:border-t-0 first:pt-0" key={reason.id}>
									<div className="flex flex-wrap items-center gap-2 text-xs text-yellow-900">
										<span className="font-semibold text-yellow-900">相似想法</span>
										<Badge
											className={cn("w-fit px-1.5 py-0 text-[11px]", reason.isSameReason ? "border-green-700/30 bg-green-100 text-green-900" : "border-yellow-700/30 bg-yellow-100 text-yellow-900")}
											variant="outline"
										>
											{reason.isSameReason ? "same reason" : "different reason"}
										</Badge>
										<span>{reason.title}</span>
									</div>
									<p className="whitespace-pre-wrap [overflow-wrap:anywhere] leading-5 text-yellow-950">{reason.summary}</p>
								</div>
							))}
						</div>
					)}

					<div className="relative grid">
						<textarea
							ref={aiSummaryTextareaRef}
							aria-label="想法內容，可以直接修改"
							title="點一下就能修改內容"
							rows={1}
							className="min-h-8 w-full resize-none cursor-text overflow-hidden rounded-md border border-input peer bg-background py-1 pl-2 pr-8 text-sm leading-5 outline-none transition-colors hover:border-ring focus:border-ring focus:ring-1 focus:ring-ring touch:min-h-11 touch:py-2.5 touch:text-base"
							value={draftAiSummary}
							onChange={event => setDraftAiSummary(event.target.value)}
						/>
						<Pencil className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground peer-focus:hidden touch:top-4" aria-hidden="true" />
					</div>

					{(aiSummaryChanged || (saveError && !isEditingTitle)) && (
						<div className="flex flex-wrap items-center justify-between gap-2">
							{saveError && !isEditingTitle ? <p className="text-xs text-destructive">{saveError}</p> : <p className="text-xs text-muted-foreground">修改後記得儲存</p>}
							<div className="flex items-center gap-2">
								<Button aria-label="取消修改內容" className="h-8 px-3" size="sm" variant="ghost" onClick={cancelAiSummaryEditing} disabled={isSaving}>
									取消
								</Button>
								<Button aria-label="儲存內容" className="h-8 px-3" size="sm" onClick={() => void saveDraft()} disabled={!canSaveAiSummary}>
									儲存
								</Button>
							</div>
						</div>
					)}

					{showDeleteConfirm ? (
						<div key="confirm" className="flex flex-wrap items-center justify-end gap-1">
							<p className="mr-auto px-2 text-[13px] text-muted-foreground">刪除後仍可復原</p>
							<Button
								className="h-8 px-3 text-xs md:text-[13px]"
								size="sm"
								variant="ghost"
								onClick={() => {
									setShowDeleteConfirm(false);
									shouldRefocusDeleteRef.current = true;
								}}
							>
								取消
							</Button>
							<Button className="h-8 px-3 text-xs md:text-[13px]" size="sm" variant="destructive" autoFocus onClick={() => void confirmDelete()} disabled={isDeleting}>
								確認刪除
							</Button>
						</div>
					) : (
						<div key="actions" className="flex flex-wrap gap-x-1 gap-y-0.5">
							{!block.isDraft && !isEditingTitle && (
								<Button aria-label={`編輯標題：${rowLabel}`} className="h-8 gap-1.5 px-2 text-xs md:text-[13px]" size="sm" variant="ghost" onClick={startTitleEditing} disabled={isSaving}>
									<Pencil className="h-3.5 w-3.5" aria-hidden="true" />
									編輯標題
								</Button>
							)}
							{hasLinkedTranscript && (
								<Button aria-label={`查看逐字稿：${rowLabel}`} className="h-8 gap-1.5 px-2 text-xs md:text-[13px]" size="sm" variant="ghost" onClick={() => onJumpToTranscript?.(block)}>
									<FileText className="h-3.5 w-3.5" aria-hidden="true" />
									查看逐字稿
								</Button>
							)}
							<Button
								ref={node => {
									// After cancelling, focus returns here once; reopening the card later must not move it.
									if (!node || !shouldRefocusDeleteRef.current) return;
									shouldRefocusDeleteRef.current = false;
									node.focus();
								}}
								aria-label={`刪除想法：${rowLabel}`}
								className="ml-auto h-8 gap-1.5 px-2 text-xs md:text-[13px] text-destructive hover:bg-destructive/10 hover:text-destructive"
								size="sm"
								variant="ghost"
								onClick={deleteBlock}
								disabled={isDeleting}
							>
								<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
								刪除
							</Button>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

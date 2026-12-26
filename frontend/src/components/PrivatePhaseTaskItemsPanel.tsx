import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, ChevronDown, GripVertical, Pencil, Plus, Trash2, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useHeldItem } from "../hooks/useHeldItem";
import { announce } from "../lib/announce";
import { getPrivatePhaseTaskItemActionLabel, reindexPrivatePhaseTaskItems, sortPrivatePhaseTaskItems } from "../lib/privatePhaseTaskItems";
import { createRankingAnnouncements, describePlace, RANKING_INSTRUCTIONS } from "../lib/rankingAnnouncements";
import { getActionReferenceDescription, getComponentReferenceCategoryLabel, getComponentReferenceDescription, groupComponentReferenceOptions } from "../lib/taskItemReference";
import { cn } from "../lib/utils";
import {
	createPrivatePhaseTaskItem,
	deletePrivatePhaseTaskItem,
	fetchPrivatePhaseTaskItems,
	reorderPrivatePhaseTaskItems,
	updatePrivatePhaseTaskItem,
	type Phase1BuilderConfig,
	type Phase1BuilderOption,
	type PrivatePhaseTaskItem
} from "../services/api";
import { ItemsBelowHint } from "./meeting/ItemsBelowHint";
import { SectionsBelowHint } from "./SectionsBelowHint";
import { Button } from "./ui/Button";

interface PrivatePhaseTaskItemsPanelProps {
	sessionId: string;
	participantId: string;
	taskId?: string;
	builder: Phase1BuilderConfig;
}

interface PhaseTaskFormState {
	componentId: string;
	actionId: string;
	detail: string;
}

type KeywordKind = "component" | "action";

function createPhaseTaskForm(): PhaseTaskFormState {
	return {
		componentId: "",
		actionId: "",
		detail: ""
	};
}

function getParticipantUserId(participantId: string): number {
	const userId = Number(participantId);
	return Number.isInteger(userId) ? userId : 0;
}

function buildPhaseTaskStatement(component: Phase1BuilderOption | undefined, action: Phase1BuilderOption | undefined, detail = ""): string {
	if (!component || !action) {
		return "";
	}

	const template = action.template_zh?.trim();
	const normalizedDetail = detail.trim();
	const hasDetailPlaceholder = !!template?.includes("{detail}");
	const statement = template ? template.replace("{component}", component.label_zh).replace("{detail}", normalizedDetail).trim() : `${action.label_zh}「${component.label_zh}」`;
	return normalizedDetail && !hasDetailPlaceholder ? `${statement}：${normalizedDetail}` : statement;
}

function getAllowedActionsForComponent(component: Phase1BuilderOption | undefined, actions: Phase1BuilderOption[]): Phase1BuilderOption[] {
	if (!component) {
		return [];
	}

	if (!component.allowed_action_ids) {
		return actions;
	}

	const allowedActionIds = new Set(component.allowed_action_ids);
	return actions.filter(action => allowedActionIds.has(action.id));
}

function getDetailInputKind(action: Phase1BuilderOption | undefined): string {
	return action?.detail_input?.kind ?? "";
}

function isLibraryNumberAction(action: Phase1BuilderOption | undefined): boolean {
	return getDetailInputKind(action) === "library_number";
}

function normalizeLibraryNumberDetail(value: string): string {
	const trimmed = value.trim();
	if (!/^0*[1-9]\d*$/.test(trimmed)) {
		return "";
	}
	return trimmed.replace(/^0+/, "");
}

function normalizeDetailForAction(action: Phase1BuilderOption | undefined, value: string): string {
	if (!action?.requires_detail) {
		return "";
	}
	if (isLibraryNumberAction(action)) {
		return normalizeLibraryNumberDetail(value);
	}
	return value.trim();
}

function shouldKeepDetailForActionChange(currentAction: Phase1BuilderOption | undefined, nextAction: Phase1BuilderOption | undefined): boolean {
	if (!nextAction?.requires_detail) {
		return false;
	}
	if (currentAction?.id === nextAction.id) {
		return true;
	}
	return getDetailInputKind(currentAction) === getDetailInputKind(nextAction);
}

function minimumItemCount(builder: Phase1BuilderConfig): number {
	const configuredMinimum = Number(builder.minimum_items);
	return Number.isFinite(configuredMinimum) && configuredMinimum > 0 ? Math.floor(configuredMinimum) : 4;
}

function KeywordChip({
	kind,
	option,
	isSelected,
	showCategoryLabel = true,
	onSelect
}: {
	kind: KeywordKind;
	option: Phase1BuilderOption;
	isSelected: boolean;
	showCategoryLabel?: boolean;
	onSelect: () => void;
}) {
	const description = kind === "component" ? getComponentReferenceDescription(option) : getActionReferenceDescription(option);
	const categoryLabel = kind === "component" ? getComponentReferenceCategoryLabel(option) : "";
	return (
		<button
			type="button"
			className={cn(
				"inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-md border bg-card px-2.5 py-1.5 text-left text-xs font-medium leading-5 touch:min-h-11 touch:text-sm shadow-sm transition hover:border-primary/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
				isSelected && "border-primary bg-primary/10 font-semibold text-primary hover:border-primary"
			)}
			onClick={onSelect}
			aria-pressed={isSelected}
			aria-label={`選擇${kind === "component" ? "海報元件" : "改善動作"}：${option.label_zh}`}
			aria-description={description}
			title={description}
		>
			{showCategoryLabel && categoryLabel && (
				<span className="shrink-0 rounded border border-cyan-600/30 bg-white/60 px-1.5 py-0.5 text-xs font-semibold leading-none text-cyan-800 dark:border-cyan-200/30 dark:bg-cyan-950/40 dark:text-cyan-100">
					{categoryLabel}
				</span>
			)}
			{isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
			<span className="min-w-0 break-words">{option.label_zh}</span>
		</button>
	);
}

function PrivatePhaseTaskItemRow({
	item,
	index,
	itemCount,
	isMoving,
	isDeleting,
	onMove,
	onEdit,
	onDelete
}: {
	item: PrivatePhaseTaskItem;
	index: number;
	itemCount: number;
	isMoving: boolean;
	isDeleting: boolean;
	onMove: (itemId: number, rank: number) => void;
	onEdit: (item: PrivatePhaseTaskItem) => void;
	onDelete: (itemId: number) => void;
}) {
	const { attributes, listeners, setActivatorNodeRef, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: isMoving || isDeleting });
	const editLabel = getPrivatePhaseTaskItemActionLabel("編輯", item, index);
	const deleteLabel = getPrivatePhaseTaskItemActionLabel("刪除", item, index);
	const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
	const [wasDeleteCancelled, setWasDeleteCancelled] = useState(false);
	// The statement usually names both already, e.g. 放大「主標題」.
	const extraLabel = [item.component_label, item.action_label].filter(label => ![...label].every(character => item.statement.includes(character))).join(" / ");

	return (
		<div
			ref={setNodeRef}
			data-item-row={item.id}
			data-ranking-row
			data-local-space-shortcut="true"
			tabIndex={-1}
			style={{ transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : transform), transition }}
			// Without its handle the row would take Enter and Space as the start of a keyboard drag.
			{...(isConfirmingDelete ? {} : listeners)}
			className={cn(
				"grid min-h-10 cursor-grab select-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg border bg-background py-1 pl-2 pr-1.5 transition-colors",
				isDragging && "relative z-10 border-primary shadow-md",
				isMoving && "opacity-60"
			)}
		>
			<span className="relative grid h-8 shrink-0 grid-cols-[auto_auto] items-center gap-0.5 rounded-md bg-muted pl-2 pr-1 text-sm font-semibold tabular-nums text-primary focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 hover:bg-secondary touch:h-11 touch:min-w-11 touch:justify-center short:touch:h-9">
				<span className="min-w-4 text-center">{index + 1}</span>
				<ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
				<select
					className="absolute inset-0 h-full w-full cursor-pointer appearance-none text-base opacity-0 outline-none"
					aria-label={`${item.statement} 的名次`}
					title="選擇名次"
					value={index + 1}
					disabled={isMoving || isDeleting}
					onMouseDown={event => event.stopPropagation()}
					onTouchStart={event => event.stopPropagation()}
					onChange={event => onMove(item.id, Number(event.target.value))}
				>
					{Array.from({ length: itemCount }, (_, optionIndex) => (
						<option key={optionIndex} value={optionIndex + 1}>
							第 {optionIndex + 1} 名
						</option>
					))}
				</select>
			</span>
			<div className="min-w-0 break-words text-sm font-medium leading-6 [text-wrap:balance] [word-break:keep-all]">{item.statement.replaceAll("+", "\u2060+\u2060")}</div>
			{extraLabel && <div className="col-span-2 col-start-2 min-w-0 text-xs leading-5 text-muted-foreground">{extraLabel}</div>}
			<div className="col-start-3 row-start-1 flex shrink-0 items-center" onMouseDown={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()}>
				{/* The keys keep React from reusing buttons between the two sets, which would leave focus on the wrong one. */}
				{isConfirmingDelete ? (
					<Fragment key="confirm">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="px-2.5"
							autoFocus
							onClick={() => {
								setIsConfirmingDelete(false);
								setWasDeleteCancelled(true);
							}}
						>
							取消
						</Button>
						<Button type="button" variant="destructive" size="sm" className="px-2.5" aria-label={`確認${deleteLabel}`} disabled={isMoving || isDeleting} onClick={() => onDelete(item.id)}>
							確認刪除
						</Button>
					</Fragment>
				) : (
					<Fragment key="actions">
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="h-7 w-7 touch:min-w-9 touch:w-9"
							title={editLabel}
							aria-label={editLabel}
							disabled={isMoving || isDeleting}
							onClick={() => onEdit(item)}
						>
							<Pencil className="h-4 w-4" />
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="h-7 w-7 touch:min-w-9 touch:w-9"
							title={deleteLabel}
							aria-label={deleteLabel}
							disabled={isMoving || isDeleting}
							data-delete-item
							autoFocus={wasDeleteCancelled}
							onClick={() => setIsConfirmingDelete(true)}
						>
							<Trash2 className="h-4 w-4" />
						</Button>
						<button
							ref={setActivatorNodeRef}
							type="button"
							className="grid h-7 w-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-11 touch:w-9 short:touch:h-9"
							{...attributes}
							{...listeners}
							aria-label={`調整順序：${index + 1}. ${item.statement}`}
						>
							<GripVertical className="h-4 w-4" aria-hidden="true" />
						</button>
					</Fragment>
				)}
			</div>
		</div>
	);
}

// Turning a phone replaces this panel. A change still on its way must finish before the new panel loads the list,
// or a second change could overtake it.
const pendingChanges = new Map<string, Promise<unknown>>();

function trackChange<T>(key: string, change: Promise<T>): Promise<T> {
	const settled = change.then(
		() => undefined,
		() => undefined
	);
	pendingChanges.set(key, settled);
	void settled.then(() => {
		if (pendingChanges.get(key) === settled) pendingChanges.delete(key);
	});
	return change;
}

export function PrivatePhaseTaskItemsPanel({ sessionId, participantId, taskId, builder }: PrivatePhaseTaskItemsPanelProps) {
	const [items, setItems] = useState<PrivatePhaseTaskItem[]>([]);
	const [form, setForm] = useState<PhaseTaskFormState>(() => createPhaseTaskForm());
	const [editingItemId, setEditingItemId] = useState<number | null>(null);
	const [isLoading, setIsLoading] = useState(true);
	const [isSaving, setIsSaving] = useState(false);
	const [movingItemId, setMovingItemId] = useState<number | null>(null);
	const [deletingItemId, setDeletingItemId] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [isComponentListOpen, setIsComponentListOpen] = useState(false);
	const [isBuilderRequested, setIsBuilderRequested] = useState(false);
	const builderRef = useRef<HTMLDivElement | null>(null);
	const listRef = useRef<HTMLDivElement | null>(null);
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const participantUserId = getParticipantUserId(participantId);
	const changeKey = `${sessionId}:${participantUserId}`;
	const selectedComponent = builder.components.find(item => item.id === form.componentId);
	const availableActions = getAllowedActionsForComponent(selectedComponent, builder.actions);
	const selectedAction = availableActions.find(item => item.id === form.actionId);
	const selectedActionRequiresDetail = !!selectedAction?.requires_detail;
	const selectedActionUsesLibraryNumber = isLibraryNumberAction(selectedAction);
	const normalizedDetail = normalizeDetailForAction(selectedAction, form.detail);
	const hasDetailValue = form.detail.trim().length > 0;
	const isLibraryNumberInvalid = selectedActionUsesLibraryNumber && hasDetailValue && normalizedDetail.length === 0;
	const previewStatement = buildPhaseTaskStatement(selectedComponent, selectedAction, selectedActionRequiresDetail ? normalizedDetail : "");
	const componentGroups = groupComponentReferenceOptions(builder.components);
	const isDeletingTaskItem = deletingItemId !== null;
	const isBusy = isDeletingTaskItem || isSaving || movingItemId !== null;
	const canSave = !!selectedComponent && !!selectedAction && (!selectedActionRequiresDetail || normalizedDetail.length > 0) && !isBusy;
	const requiredItemCount = minimumItemCount(builder);
	const editingItem = editingItemId === null ? undefined : items.find(item => item.id === editingItemId);
	const canDeleteEditingItem = !!editingItem && !isBusy;

	// With items already listed the builder waits behind its button, so the choices are never half cut off.
	const isBuilderOpen = isBuilderRequested || !!selectedComponent || (!isLoading && items.length === 0);
	const openBuilder = () => {
		setIsBuilderRequested(true);
		window.requestAnimationFrame(() => builderRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
	};

	const resetForm = useCallback(() => {
		setForm(createPhaseTaskForm());
		setEditingItemId(null);
		setError(null);
	}, []);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			setForm(current => {
				const component = builder.components.find(item => item.id === current.componentId);
				const availableActionsForComponent = getAllowedActionsForComponent(component, builder.actions);
				const action = availableActionsForComponent.find(item => item.id === current.actionId);
				return {
					componentId: component ? current.componentId : "",
					actionId: component && action ? current.actionId : "",
					detail: component && action?.requires_detail ? current.detail : ""
				};
			});
		}, 0);
		return () => window.clearTimeout(timer);
	}, [builder]);

	useEffect(() => {
		const controller = new AbortController();
		const timer = window.setTimeout(() => {
			setIsLoading(true);
			setError(null);
			(pendingChanges.get(changeKey) ?? Promise.resolve())
				.then(() => fetchPrivatePhaseTaskItems({ sessionName: sessionId, userId: participantUserId, signal: controller.signal }))
				.then(nextItems => setItems(sortPrivatePhaseTaskItems(nextItems)))
				.catch(loadError => {
					if (loadError instanceof DOMException && loadError.name === "AbortError") {
						return;
					}
					console.error(loadError);
					setError("改善項目載入失敗，請稍後再試一次。");
				})
				.finally(() => {
					if (!controller.signal.aborted) {
						setIsLoading(false);
					}
				});
		}, 0);

		return () => {
			window.clearTimeout(timer);
			controller.abort();
		};
	}, [changeKey, participantUserId, sessionId]);

	const saveTaskItem = async () => {
		if (!selectedComponent || !selectedAction || isBusy) {
			return;
		}

		setIsSaving(true);
		setError(null);
		try {
			const detail = selectedActionRequiresDetail ? normalizedDetail : "";
			if (editingItemId !== null) {
				const updatedItem = await trackChange(
					changeKey,
					updatePrivatePhaseTaskItem(sessionId, participantUserId, editingItemId, {
						component_id: selectedComponent.id,
						action_id: selectedAction.id,
						detail
					})
				);
				setItems(current => sortPrivatePhaseTaskItems(current.map(item => (item.id === updatedItem.id ? updatedItem : item))));
				announce(`已更新「${updatedItem.statement}」。`);
			} else {
				const createdItem = await trackChange(
					changeKey,
					createPrivatePhaseTaskItem(sessionId, participantUserId, {
						task_id: taskId,
						component_id: selectedComponent.id,
						action_id: selectedAction.id,
						detail
					})
				);
				setItems(current => sortPrivatePhaseTaskItems([...current, createdItem]));
				announce(`已新增「${createdItem.statement}」，共 ${items.length + 1} 項。`);
			}
			resetForm();
		} catch (saveError) {
			console.error(saveError);
			setError("改善項目儲存失敗，請稍後再試一次。");
		} finally {
			setIsSaving(false);
		}
	};

	const selectKeyword = (kind: KeywordKind, id: string) => {
		if (kind === "component") {
			setIsComponentListOpen(false);
		}
		setForm(current => {
			if (kind === "component") {
				const component = builder.components.find(item => item.id === id);
				const availableActionsForComponent = getAllowedActionsForComponent(component, builder.actions);
				const action = availableActionsForComponent.find(action => action.id === current.actionId);
				const currentAction = availableActions.find(action => action.id === current.actionId);
				return {
					componentId: id,
					actionId: action ? current.actionId : "",
					detail: shouldKeepDetailForActionChange(currentAction, action) ? current.detail : ""
				};
			}

			const action = availableActions.find(action => action.id === id);
			const currentAction = availableActions.find(action => action.id === current.actionId);
			return {
				...current,
				actionId: id,
				detail: shouldKeepDetailForActionChange(currentAction, action) ? current.detail : ""
			};
		});
		setError(null);
	};

	const editTaskItem = (item: PrivatePhaseTaskItem) => {
		setEditingItemId(item.id);
		openBuilder();
		setForm({
			componentId: item.component_id,
			actionId: item.action_id,
			detail: item.detail
		});
		setError(null);
	};

	// Each change waits for the one before: a late answer or a rollback would otherwise undo a newer change.
	const deleteTaskItem = async (itemId: number) => {
		if (isBusy) return;
		const previousItems = items;
		const deletedEditingItem = editingItemId === itemId ? items.find(item => item.id === itemId) : undefined;
		const deletedIndex = sortPrivatePhaseTaskItems(items).findIndex(item => item.id === itemId);
		flushSync(() => {
			setDeletingItemId(itemId);
			setItems(current => reindexPrivatePhaseTaskItems(current.filter(item => item.id !== itemId)));
			if (editingItemId === itemId) {
				resetForm();
			}
			setError(null);
		});
		// The focused button left with its row. Wait on the next row, whose buttons are disabled until the server answers.
		const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-item-row]") ?? [];
		const nextRow = rows[Math.min(deletedIndex, rows.length - 1)] ?? builderRef.current?.querySelector<HTMLElement>("button:not(:disabled)");
		if (document.activeElement === document.body) nextRow?.focus();
		let hasFailed = false;
		try {
			await trackChange(changeKey, deletePrivatePhaseTaskItem(sessionId, participantUserId, itemId));
			announce(`已刪除「${previousItems.find(item => item.id === itemId)?.statement ?? "項目"}」，剩 ${previousItems.length - 1} 項。`);
		} catch (deleteError) {
			hasFailed = true;
			setItems(previousItems);
			if (deletedEditingItem) {
				setEditingItemId(deletedEditingItem.id);
				setForm({
					componentId: deletedEditingItem.component_id,
					actionId: deletedEditingItem.action_id,
					detail: deletedEditingItem.detail
				});
			}
			console.error(deleteError);
			setError("改善項目刪除失敗，請稍後再試一次。");
		} finally {
			const isStillWaiting = !!nextRow && document.activeElement === nextRow;
			flushSync(() => setDeletingItemId(current => (current === itemId ? null : current)));
			const row = hasFailed ? listRef.current?.querySelector<HTMLElement>(`[data-item-row="${itemId}"]`) : nextRow;
			if (isStillWaiting) row?.querySelector<HTMLElement>("[data-delete-item]")?.focus();
		}
	};

	const moveTaskItem = async (itemId: number, rank: number) => {
		if (isBusy) return;
		const currentItems = sortPrivatePhaseTaskItems(items);
		const currentIndex = currentItems.findIndex(item => item.id === itemId);
		const nextIndex = rank - 1;
		if (currentIndex < 0 || nextIndex < 0 || nextIndex >= currentItems.length || nextIndex === currentIndex) {
			return;
		}

		const nextItems = [...currentItems];
		const [movedItem] = nextItems.splice(currentIndex, 1);
		nextItems.splice(nextIndex, 0, movedItem);
		const reindexedItems = nextItems.map((item, index) => ({ ...item, priority: index + 1 }));
		setItems(reindexedItems);
		setMovingItemId(itemId);
		setError(null);
		try {
			const savedItems = await trackChange(
				changeKey,
				reorderPrivatePhaseTaskItems(
					sessionId,
					participantUserId,
					reindexedItems.map(item => item.id)
				)
			);
			setItems(sortPrivatePhaseTaskItems(savedItems));
			announce(describePlace(movedItem.statement, rank));
		} catch (moveError) {
			setItems(currentItems);
			console.error(moveError);
			setError("改善項目排序失敗，請稍後再試一次。");
		} finally {
			setMovingItemId(null);
		}
	};

	const sortedItems = sortPrivatePhaseTaskItems(items);
	const sensors = useSensors(
		useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
		useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
	);
	const setIsHolding = useHeldItem(listRef);
	const handleDragEnd = ({ active, over }: DragEndEvent) => {
		if (!over) return;
		const index = sortedItems.findIndex(item => item.id === over.id);
		if (active.id === over.id && index >= 0) announce(describePlace(sortedItems[index].statement, index + 1));
		void moveTaskItem(Number(active.id), sortedItems.findIndex(item => item.id === over.id) + 1);
	};

	return (
		<section className="flex h-full min-h-0 flex-col" aria-label="第一階段改善項目">
			<div ref={scrollRef} className="scroll-fade grid min-h-0 content-start gap-4 overflow-y-auto">
				<div ref={listRef} className="grid gap-2" aria-label="優先改善項目清單">
					<div className="flex items-center justify-between gap-3">
						<h2 className="sr-only">優先改善項目</h2>
						<p className="text-[13px] leading-5 text-muted-foreground max-sm:text-xs">{items.length > 0 ? <>拖曳或點名次調整，全部帶入下一階段</> : "列出你想改善的地方"}</p>
						<span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
							{items.length >= requiredItemCount && <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />}
							{items.length} 項 · 至少 {requiredItemCount} 項
						</span>
					</div>
					{isLoading && <div className="grid min-h-24 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">載入中</div>}
					{!isLoading && items.length === 0 && (
						<p className={cn("rounded-lg border border-dashed px-3 py-2 text-sm leading-6 text-muted-foreground", !selectedComponent && "max-sm:hidden")}>
							{selectedComponent ? "尚無項目。選好改善動作後，按下方的「新增」。" : "尚無項目"}
						</p>
					)}
					{!isLoading && (
						<DndContext
							sensors={sensors}
							accessibility={{ announcements: createRankingAnnouncements(sortedItems.map(item => ({ id: item.id, label: item.statement }))), screenReaderInstructions: RANKING_INSTRUCTIONS }}
							collisionDetection={closestCenter}
							onDragStart={() => setIsHolding(true)}
							onDragCancel={() => setIsHolding(false)}
							onDragEnd={event => {
								setIsHolding(false);
								if (listRef.current?.getClientRects().length) handleDragEnd(event);
							}}
						>
							<SortableContext items={sortedItems.map(item => item.id)} strategy={verticalListSortingStrategy}>
								{sortedItems.map((item, index) => (
									<PrivatePhaseTaskItemRow
										key={item.id}
										item={item}
										index={index}
										itemCount={sortedItems.length}
										isMoving={movingItemId === item.id}
										isDeleting={isBusy}
										onMove={(itemId, rank) => void moveTaskItem(itemId, rank)}
										onEdit={editTaskItem}
										onDelete={itemId => void deleteTaskItem(itemId)}
									/>
								))}
							</SortableContext>
						</DndContext>
					)}
				</div>

				<div
					ref={builderRef}
					className={cn("grid scroll-mt-1 gap-4 rounded-md border bg-muted/40 p-3 max-sm:gap-2 max-sm:p-2", !isBuilderOpen && "hidden")}
					role="group"
					aria-label="建立第一階段改善項目"
				>
					<>
						<div className="grid gap-2">
							<div className="flex items-center justify-between gap-2">
								<h3 className="text-sm font-semibold">1. 海報元件{selectedComponent && <span className="font-normal text-muted-foreground">：{selectedComponent.label_zh}</span>}</h3>
								{selectedComponent && !isComponentListOpen && (
									<Button type="button" variant="outline" size="sm" onClick={() => setIsComponentListOpen(true)}>
										更換元件
									</Button>
								)}
							</div>
							<div className={cn("grid gap-2", selectedComponent && !isComponentListOpen && "hidden")}>
								{componentGroups.map(group => (
									<section key={group.id} data-section-label={group.label} className="grid gap-1.5" aria-label={`海報元件：${group.label}`}>
										<div className="text-xs font-semibold text-muted-foreground">{group.label}</div>
										<div className="flex flex-wrap gap-2">
											{group.items.map(component => (
												<KeywordChip
													key={component.id}
													kind="component"
													option={component}
													isSelected={component.id === form.componentId}
													showCategoryLabel={false}
													onSelect={() => selectKeyword("component", component.id)}
												/>
											))}
										</div>
									</section>
								))}
							</div>
						</div>
						<div data-section-label="改善動作" className="grid gap-2">
							<h3 className={cn("text-sm font-semibold", !selectedComponent && "text-muted-foreground")}>2. 改善動作</h3>
							{!selectedComponent && <p className="text-sm leading-6 text-muted-foreground">先在上面選一個海報元件</p>}
							{selectedComponent && (
								<div className="flex flex-wrap gap-2">
									{availableActions.map(action => (
										<KeywordChip key={action.id} kind="action" option={action} isSelected={action.id === form.actionId} onSelect={() => selectKeyword("action", action.id)} />
									))}
									{availableActions.length === 0 && <div className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">此元件目前沒有可用動作</div>}
								</div>
							)}
							{selectedActionRequiresDetail && selectedActionUsesLibraryNumber && (
								<label className="grid max-w-56 gap-1.5">
									<span className="text-xs font-medium text-muted-foreground">{selectedAction?.detail_input?.label_zh || "Library 編號"}</span>
									<input
										value={form.detail}
										inputMode="numeric"
										pattern="[0-9]*"
										className="h-10 rounded-md border border-input bg-background px-3 py-2 text-sm touch:h-11 touch:text-base leading-6 text-foreground shadow-sm outline-none transition focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-ring"
										placeholder={selectedAction?.detail_input?.placeholder_zh || "例如：7"}
										onChange={event => {
											setForm(current => ({ ...current, detail: event.target.value }));
											setError(null);
										}}
									/>
									{(isLibraryNumberInvalid || normalizedDetail.length > 0) && (
										<span className={cn("text-xs text-muted-foreground", isLibraryNumberInvalid && "text-destructive")}>{isLibraryNumberInvalid ? "請輸入正整數" : `編號 ${normalizedDetail}`}</span>
									)}
								</label>
							)}
							{selectedActionRequiresDetail && !selectedActionUsesLibraryNumber && (
								<label className="grid gap-1.5">
									<span className="text-xs font-medium text-muted-foreground">自訂動作內容</span>
									<textarea
										value={form.detail}
										maxLength={280}
										className="min-h-20 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm touch:text-base leading-6 text-foreground shadow-sm outline-none transition focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-ring"
										placeholder="例如：改成更有活動邀請感的語氣"
										onChange={event => {
											setForm(current => ({ ...current, detail: event.target.value }));
											setError(null);
										}}
									/>
									{normalizedDetail.length > 0 && <span className="text-xs text-muted-foreground">{form.detail.length} / 280</span>}
								</label>
							)}
						</div>
					</>
				</div>
			</div>
			{/* One line at a time: where the builder names its next parts, that matters more than the finished items. */}
			<div className={cn("shrink-0", isBuilderOpen && "hidden short:block xl:block")}>
				<ItemsBelowHint containerRef={scrollRef} itemCount={items.length} isCompact />
			</div>
			{isBuilderOpen && <SectionsBelowHint containerRef={scrollRef} className="short:hidden" />}
			<div className={cn("flex shrink-0 flex-wrap items-center gap-2 border-t bg-background pt-2", isLoading && "hidden")}>
				{/* Outside the builder, which is closed while items are only moved or deleted. */}
				{error && (
					<p className="basis-full text-sm leading-5 text-destructive" role="alert">
						{error}
					</p>
				)}
				{selectedComponent ? (
					<div className="flex min-w-0 flex-1 items-center gap-1 rounded-md bg-muted py-1 pl-3 pr-1 text-sm leading-6">
						<span className="min-w-0 flex-1 break-words">{previewStatement || `${selectedComponent.label_zh}：再選改善動作`}</span>
						{editingItemId === null && (
							<Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0" title="清除選擇" aria-label="清除選擇" onClick={resetForm}>
								<X className="h-4 w-4" />
							</Button>
						)}
					</div>
				) : isBuilderOpen ? (
					<p className="flex min-h-10 flex-1 items-center px-1 text-sm text-muted-foreground">選好後會顯示在這裡</p>
				) : (
					<Button type="button" variant="outline" className="h-10 min-w-0 flex-1 gap-2" onClick={openBuilder}>
						<Plus className="h-4 w-4" aria-hidden="true" />
						新增改善項目
					</Button>
				)}
				<div className="flex shrink-0 gap-2 empty:hidden">
					{editingItemId !== null && (
						<Button type="button" variant="outline" size="icon" className="h-10 w-10" title="取消編輯" aria-label="取消編輯" onClick={resetForm}>
							<X className="h-4 w-4" />
						</Button>
					)}
					{editingItem && (
						<Button
							type="button"
							variant="destructive"
							className="h-10 gap-2 px-3"
							title={getPrivatePhaseTaskItemActionLabel("刪除", editingItem, Math.max(0, editingItem.priority - 1))}
							aria-label={getPrivatePhaseTaskItemActionLabel("刪除", editingItem, Math.max(0, editingItem.priority - 1))}
							disabled={!canDeleteEditingItem}
							onClick={() => void deleteTaskItem(editingItem.id)}
						>
							<Trash2 className="h-4 w-4" />
							刪除
						</Button>
					)}
					{isBuilderOpen && (
						<Button type="button" className="h-10 gap-2 px-3" disabled={!canSave} onClick={() => void saveTaskItem()}>
							{editingItemId !== null ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
							{isSaving ? "儲存中" : editingItemId !== null ? "更新" : "新增"}
						</Button>
					)}
				</div>
			</div>
		</section>
	);
}

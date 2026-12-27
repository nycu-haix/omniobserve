import { Check, Copy, ExternalLink, Link2, WifiOff } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { formatLocalDate, getDefaultRoomName } from "../lib/defaultRoomName";
import { getDefaultParticipantName, getNextAvailableParticipantId, isValidParticipantId, normalizeParticipantId } from "../lib/participantDefaults";
import { cn } from "../lib/utils";
import { fetchTaskTemplates, type TaskTemplate } from "../services/api";
import { fetchSessionParticipants } from "../services/presence";
import { Button } from "./ui/Button";

const defaultSessionName = getDefaultRoomName();
const defaultSessionSuffix = formatLocalDate(new Date());
const fallbackTaskTemplates: TaskTemplate[] = [
	{
		task_id: "lost-at-sea",
		title: "Lost at Sea",
		session_prefix: "lost-at-sea",
		description: "海上求生情境中的 15 項物品排序任務。",
		is_default: true
	},
	{
		task_id: "multimedia-hci-capstone",
		title: "Multimedia and Human Computer Interaction Capstone",
		session_prefix: "multimedia-hci-capstone",
		description: "期末專題題目討論。",
		is_default: false
	}
];

function getTemplateTaskIds(taskTemplates: TaskTemplate[]) {
	return (taskTemplates.length > 0 ? taskTemplates : fallbackTaskTemplates).map(template => template.task_id);
}

function getSessionTemplateId(sessionName: string, taskTemplates: TaskTemplate[]) {
	const normalizedSessionName = sessionName.trim().toLowerCase();
	return getTemplateTaskIds(taskTemplates).find(taskId => normalizedSessionName === taskId || normalizedSessionName.startsWith(`${taskId}-`)) || fallbackTaskTemplates[0].task_id;
}

function getSessionSuffix(sessionName: string, taskTemplates: TaskTemplate[]) {
	const trimmedSessionName = sessionName.trim();
	const normalizedSessionName = trimmedSessionName.toLowerCase();
	const matchedTaskId = getTemplateTaskIds(taskTemplates).find(taskId => normalizedSessionName === taskId || normalizedSessionName.startsWith(`${taskId}-`));
	if (!matchedTaskId) {
		return "";
	}
	return trimmedSessionName.slice(matchedTaskId.length).replace(/^-+/, "");
}

function buildSessionNameForTemplate(taskId: string, currentSessionName: string, taskTemplates: TaskTemplate[]) {
	const suffix = getSessionSuffix(currentSessionName, taskTemplates) || defaultSessionSuffix;
	return `${taskId}-${suffix}`;
}

const defaultGeneratedSessionName = buildSessionNameForTemplate(fallbackTaskTemplates[0].task_id, defaultSessionName, fallbackTaskTemplates);

function buildMeetingUrl(sessionName: string, participantId: string, displayName: string) {
	const params = new URLSearchParams();
	params.set("room_name", sessionName.trim() || defaultGeneratedSessionName);
	params.set("id", normalizeParticipantId(participantId));
	params.set("name", displayName.trim() || "User");

	return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
}

function nextFreeId(ids: string[], after?: string) {
	const taken = new Set(ids);
	let candidate = after ? BigInt(after) + 1n : BigInt(getNextAvailableParticipantId(ids));
	while (taken.has(String(candidate))) candidate++;
	return String(candidate);
}

const formGrid = "grid grid-cols-1 gap-3 sm:grid-cols-2 [@media(max-height:480px)]:grid-cols-1";

export function HomePage() {
	const [sessionName, setSessionName] = useState(defaultGeneratedSessionName);
	const [taskTemplates, setTaskTemplates] = useState<TaskTemplate[]>(fallbackTaskTemplates);
	const [participantId, setParticipantId] = useState("1");
	const [displayName, setDisplayName] = useState(getDefaultParticipantName("1"));
	const [copyResult, setCopyResult] = useState<{ url: string; success: boolean } | null>(null);
	const [templatesUnavailable, setTemplatesUnavailable] = useState(false);
	const [presenceUnavailable, setPresenceUnavailable] = useState(false);
	const participantIdRef = useRef<HTMLInputElement>(null);
	const linkRef = useRef<HTMLDivElement>(null);
	const copyTimer = useRef<number | undefined>(undefined);
	const [presence, setPresence] = useState<{ session: string; ids: string[] } | null>(null);
	const [retry, setRetry] = useState(0);
	const [isCheckingParticipantId, setIsCheckingParticipantId] = useState(false);
	const participantIdEditedRef = useRef(false);
	const displayNameEditedRef = useRef(false);
	const session = sessionName.trim() || defaultGeneratedSessionName;
	const occupied = presence?.session === session ? presence.ids : [];
	const isParticipantIdValid = isValidParticipantId(participantId);
	const conflict = occupied.includes(participantId);

	const canUseLink = isParticipantIdValid && !conflict;
	const meetingUrl = useMemo(() => buildMeetingUrl(sessionName, participantId, displayName), [displayName, participantId, sessionName]);
	const selectedTemplateId = useMemo(() => getSessionTemplateId(sessionName, taskTemplates), [sessionName, taskTemplates]);

	useEffect(() => {
		const abortController = new AbortController();
		const loadTaskTemplates = async () => {
			try {
				const templates = await fetchTaskTemplates(abortController.signal);
				if (abortController.signal.aborted) return;
				setTemplatesUnavailable(false);
				setTaskTemplates(templates.length > 0 ? templates : fallbackTaskTemplates);
			} catch (error) {
				if (error instanceof DOMException && error.name === "AbortError") {
					return;
				}
				if (!abortController.signal.aborted) setTemplatesUnavailable(true);
			}
		};

		void loadTaskTemplates();
		return () => abortController.abort();
	}, [retry]);

	useEffect(() => {
		if (isCheckingParticipantId) return;
		let disposed = false;
		let pollTimer: number | null = null;
		const abortController = new AbortController();

		const syncAvailableParticipant = async () => {
			try {
				const participants = await fetchSessionParticipants(session, abortController.signal);
				if (disposed) {
					return;
				}

				setPresenceUnavailable(false);
				setPresence({ session, ids: participants });
				const nextParticipantId = nextFreeId(participants);

				if (!participantIdEditedRef.current) {
					setParticipantId(nextParticipantId);

					if (!displayNameEditedRef.current) {
						setDisplayName(getDefaultParticipantName(nextParticipantId));
					}
				}
			} catch (error) {
				if (!disposed && !(error instanceof DOMException && error.name === "AbortError")) setPresenceUnavailable(true);
			} finally {
				// A slow presence request must finish before the next poll starts.
				if (!disposed) pollTimer = window.setTimeout(syncAvailableParticipant, 3000);
			}
		};

		void syncAvailableParticipant();

		return () => {
			disposed = true;
			abortController.abort();
			if (pollTimer !== null) {
				window.clearTimeout(pollTimer);
			}
		};
	}, [session, retry, isCheckingParticipantId]);

	useEffect(() => () => window.clearTimeout(copyTimer.current), []);
	const copied = canUseLink && copyResult?.url === meetingUrl && copyResult.success;
	const copyUrl = async () => {
		if (!canUseLink) {
			return;
		}
		window.clearTimeout(copyTimer.current);
		try {
			await navigator.clipboard.writeText(meetingUrl);
			setCopyResult({ url: meetingUrl, success: true });
			copyTimer.current = window.setTimeout(() => setCopyResult(null), 1600);
		} catch {
			setCopyResult({ url: meetingUrl, success: false });
			if (linkRef.current) {
				linkRef.current.focus();
				window.getSelection()?.selectAllChildren(linkRef.current);
			}
		}
	};

	const enterMeeting = async () => {
		if (!canUseLink) {
			return;
		}

		setIsCheckingParticipantId(true);

		try {
			const normalizedParticipantId = normalizeParticipantId(participantId);
			const participants = await fetchSessionParticipants(session);
			setPresence({ session, ids: participants });
			setPresenceUnavailable(false);

			if (participants.includes(normalizedParticipantId)) {
				participantIdEditedRef.current = true;
				return;
			}

			window.location.assign(meetingUrl);
		} catch {
			setPresenceUnavailable(true);
		} finally {
			setIsCheckingParticipantId(false);
		}
	};

	const selectTemplate = (taskId: string) => {
		participantIdEditedRef.current = false;
		displayNameEditedRef.current = false;
		setSessionName(current => buildSessionNameForTemplate(taskId, current, taskTemplates));
	};

	const suggestion = conflict ? nextFreeId(occupied) : "";
	const chooseId = (id: string) => {
		participantIdEditedRef.current = true;
		setParticipantId(id);
		if (!displayNameEditedRef.current) setDisplayName(getDefaultParticipantName(id || "1"));
	};
	const retryButton = (
		<Button type="button" className="ml-auto h-11 shrink-0 px-2" onClick={() => setRetry(n => n + 1)}>
			重試
		</Button>
	);
	// Phones held sideways have no spare line below the field; the message then uses the empty link area.
	const isShort = useMediaQuery("(max-height: 480px)");
	const errorMessage = !isParticipantIdValid ? "請輸入整數編號" : conflict ? `編號 ${participantId} 已有人使用。` : "";
	const joinError = errorMessage && (
		<span role="alert" id="join-error">
			{errorMessage}
		</span>
	);
	// The area outside the text enlarges the touch target; it ends below the fields above.
	const suggestButton = (
		<button
			type="button"
			className="relative rounded-sm font-semibold text-foreground underline underline-offset-4 before:absolute before:-inset-x-3 before:-bottom-3 before:-top-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={event => {
				chooseId(suggestion);
				// The suggestion disappears. Keep keyboard focus on the corrected field without opening a touch keyboard.
				if (event.detail === 0) queueMicrotask(() => participantIdRef.current?.focus());
			}}
		>
			改用 {suggestion} 號
		</button>
	);
	return (
		<main className="grid min-h-dvh content-start bg-muted/40 px-3 py-2 text-foreground sm:px-8 sm:py-10 [@media(max-height:480px)]:py-1 motion-reduce:[&_*]:transition-none">
			<div className="mx-auto w-full min-w-0 max-w-4xl space-y-2 sm:space-y-4 [@media(max-height:480px)]:space-y-1">
				<header className="space-y-1 sm:space-y-1.5 [@media(max-height:480px)]:sr-only">
					<p className="text-sm font-medium text-slate-600">OmniObserve</p>
					<h1 className="text-2xl font-semibold sm:text-3xl">建立會議連結</h1>
					<p className="text-sm leading-6 text-slate-600">
						<span className="hidden sm:inline">選擇任務並填寫參與者資料。</span>每位參與者都需要專屬的編號與連結。
					</p>
				</header>
				<form
					className="grid grid-cols-1 gap-3 rounded-lg border bg-card p-3 shadow-sm sm:gap-4 sm:p-6 [@media(min-width:768px)_and_(max-height:480px)]:grid-cols-2 [@media(max-height:480px)]:p-1"
					noValidate
					onSubmit={e => {
						e.preventDefault();
						if (!isCheckingParticipantId) void enterMeeting();
					}}
				>
					<fieldset className="min-w-0" disabled={isCheckingParticipantId}>
						<legend className="mb-2 w-full text-sm font-semibold">
							<span className="hidden [@media(max-height:480px)]:inline">建立會議連結 · </span>任務範本
							{templatesUnavailable && (
								<span role="status" className="ml-2 font-normal text-amber-900">
									載入失敗，目前顯示內建範本
								</span>
							)}
						</legend>
						<div className={cn(formGrid, "max-sm:gap-2")}>
							{taskTemplates.map(template => {
								const isSelected = template.task_id === selectedTemplateId;
								return (
									<button
										key={template.task_id}
										type="button"
										className={cn(
											"relative grid min-w-0 content-start sm:gap-1 [overflow-wrap:anywhere] rounded-lg border bg-background px-3 py-1.5 sm:p-4 text-left hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
											isSelected && "border-primary bg-primary/5"
										)}
										aria-pressed={isSelected}
										onClick={() => selectTemplate(template.task_id)}
									>
										<span className="min-w-0 break-words pr-6 text-sm font-semibold leading-snug">{template.title}</span>
										{isSelected && <Check className="absolute right-3 top-3 h-4 w-4 text-primary" aria-hidden="true" />}
										<span className="order-last font-mono text-[13px] leading-5 text-slate-600">{template.session_prefix}</span>
										<span className="text-sm leading-5 text-slate-700">{template.description}</span>
									</button>
								);
							})}
						</div>
						<p className="mt-2 hidden text-sm text-slate-600 [@media(max-height:480px)]:block">每人需使用專屬編號與連結。</p>
					</fieldset>
					<div className={cn(formGrid, "items-start [@media(max-height:480px)]:gap-1")}>
						<fieldset disabled={isCheckingParticipantId} className="grid min-w-0 grid-cols-2 items-start gap-3 sm:gap-4 [@media(max-height:480px)]:gap-2 [@media(max-height:480px)]:[&_label]:gap-1">
							<legend className="sr-only">會議與參與者資料</legend>
							<label className="col-span-2 grid gap-1.5 min-w-0 text-sm font-medium">
								會議名稱（Session）
								<input
									className="w-full min-w-0 h-11 rounded-md border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
									value={sessionName}
									onChange={event => {
										participantIdEditedRef.current = false;
										displayNameEditedRef.current = false;
										setSessionName(event.target.value);
									}}
									placeholder={defaultGeneratedSessionName}
								/>
							</label>

							<label className="grid gap-1.5 min-w-0 text-sm font-medium">
								參與者編號<span className="sr-only">Participant ID</span>
								<input
									className="w-full min-w-0 h-11 rounded-md border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/30"
									value={participantId}
									ref={participantIdRef}
									inputMode="numeric"
									pattern="[0-9]*"
									onChange={event => {
										chooseId(event.target.value.replace(/\D/g, ""));
									}}
									placeholder="輸入整數"
									aria-invalid={!canUseLink}
									aria-describedby={errorMessage ? "join-error" : undefined}
								/>
							</label>

							<label className="grid gap-1.5 min-w-0 text-sm font-medium">
								顯示名稱
								<input
									className="w-full min-w-0 h-11 rounded-md border border-input bg-background px-3 text-base font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring"
									value={displayName}
									onChange={event => {
										displayNameEditedRef.current = true;
										setDisplayName(event.target.value);
									}}
									placeholder="使用者顯示名稱"
								/>
							</label>
							{/* Keeps its height, so that an error moves nothing below it. */}
							{!isShort && (
								<div className="col-span-full -mt-2 flex min-h-5 flex-wrap items-center gap-x-3 text-sm leading-5 text-red-800">
									{joinError}
									{conflict && suggestButton}
								</div>
							)}
						</fieldset>
						<section className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border bg-muted/40 p-2 sm:p-4 [@media(max-height:480px)]:p-1 [@media(max-height:480px)]:gap-1" aria-labelledby="meeting-link">
							<div className="flex items-center justify-between gap-1 max-[360px]:min-h-12">
								<h2 id="meeting-link" className="flex min-w-0 items-center gap-2 text-base font-semibold max-[360px]:text-sm">
									<Link2 className="size-4 shrink-0" />
									{canUseLink ? (
										<span id="link-recipient" className="break-all">
											參與者 {participantId} · {displayName.trim() || "User"} 的連結
										</span>
									) : (
										"會議連結"
									)}
								</h2>
								<Button
									type="button"
									variant={copied ? "default" : "outline"}
									size="sm"
									className="shrink-0 px-2 text-sm"
									disabled={!canUseLink || isCheckingParticipantId}
									onClick={() => {
										displayNameEditedRef.current = false;
										chooseId(nextFreeId(occupied, participantId));
									}}
								>
									換下一位
								</Button>
							</div>

							<div
								ref={linkRef}
								tabIndex={canUseLink ? 0 : undefined}
								className={cn(
									"min-h-[82px] rounded-md text-sm leading-5 text-slate-700 [@media(max-height:480px)]:min-h-[70px] focus-visible:ring-2 focus-visible:ring-ring",
									canUseLink
										? "select-all overflow-x-auto p-2.5 [@media(max-height:480px)]:py-1 border bg-background font-mono max-[360px]:text-[13px]"
										: "flex flex-wrap items-center justify-between gap-1 bg-muted px-2 py-1"
								)}
							>
								{canUseLink ? (
									meetingUrl.split(/(?=[?&])/).map((part, i) => (
										<Fragment key={i}>
											{i > 0 && <wbr />}
											<span className="whitespace-nowrap max-[360px]:whitespace-normal max-[360px]:break-all">{part}</span>
										</Fragment>
									))
								) : (
									<>
										<p>
											{isShort && <span className="block text-red-800">{joinError}</span>}
											{conflict ? "請改用其他編號，連結才會出現。" : "填好編號後，連結會出現在這裡。"}
										</p>
										{conflict && isShort && suggestButton}
									</>
								)}
							</div>
							{canUseLink && copyResult?.url === meetingUrl && !copied && (
								<p role="alert" className="text-sm text-red-800">
									無法存取剪貼簿，請長按上方連結或使用鍵盤手動複製。
								</p>
							)}
							<div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-2 max-[360px]:[&_svg]:hidden sm:max-md:[&_svg]:hidden">
								<Button
									type="button"
									variant={presenceUnavailable || copied ? "outline" : "default"}
									className="h-11 gap-1 px-2"
									aria-describedby={canUseLink ? "link-recipient" : undefined}
									onClick={copyUrl}
									disabled={!canUseLink}
								>
									{copied ? <Check className="size-4" /> : <Copy className="size-4" />}
									<span aria-live="polite">{copied ? "已複製" : presenceUnavailable ? "複製未驗證連結" : "複製連結"}</span>
								</Button>
								<Button type="submit" variant="outline" className="h-11 gap-1 px-1" disabled={!canUseLink || isCheckingParticipantId || presenceUnavailable}>
									<ExternalLink className="size-4" />
									{isCheckingParticipantId ? "檢查中…" : "進入會議"}
								</Button>
							</div>
							{presenceUnavailable && (
								<div role="status" className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 pl-2 pr-1 py-1 short:py-0 text-sm leading-5 text-amber-950">
									<WifiOff className="size-4 shrink-0 max-[360px]:hidden" />
									<p>
										連不上伺服器，<strong>目前無法進入會議</strong>。{canUseLink && "連結仍可複製，但編號可能和別人重複。"}
									</p>
									{retryButton}
								</div>
							)}
							{canUseLink && !presenceUnavailable && presence?.session !== session && (
								<span className="justify-self-start rounded bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-950">未驗證</span>
							)}
							{templatesUnavailable && !presenceUnavailable && retryButton}
						</section>
					</div>
				</form>
			</div>
		</main>
	);
}

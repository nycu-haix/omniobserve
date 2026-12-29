import { Blend, Eye, EyeOff, Hand, Keyboard, LayoutGrid, Maximize, PictureInPicture, Plus, Settings, Users } from "lucide-react";
import type { CSSProperties } from "react";
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { CaptionBox } from "./CaptionBox";
import { useCaptions, useTranscription } from "./captions";
import { ConnectionQuality } from "./ConnectionQuality";
import { Blur, DevicesRow, Icon, Modal, SymbolIcon, Toggle, Warning } from "./Elements";
import { layouts, titles } from "./labels";
import { Panels, type Panel } from "./Panels";
import { PresentControls } from "./PresentControls";
import type { Session } from "./session";
import { SpeakerLabels } from "./speakerTracks";
import { Stage } from "./Stage";
import type { Transcript } from "./transcript";
import { useConference } from "./useConference";
import type { Devices } from "./useDevices";

const Workspace = lazy(() => import("./lab/Workspace"));
const Research = lazy(() => import("./Research"));
type Tray = "audio" | "video" | "reactions" | "captions" | "more" | null;
export function Call({
	s,
	d,
	settings,
	copy,
	notify,
	enabled,
	enable,
	disable,
	captionSettings,
	style,
	files,
	save
}: {
	enabled: boolean;
	enable: () => void;
	disable: () => void;
	captionSettings: () => void;
	style: CSSProperties;
	files: Transcript[];
	save: (file: Transcript) => void;
	s: Session;
	d: Devices;
	settings: (page?: "audio" | "video" | "general") => void;
	copy: () => void;
	notify: (msg: string) => void;
}) {
	const [pin, setPin] = useState("");
	const c = useConference(s, d, notify, pin);
	const { state, send, player } = s;
	const self = state.people.find(p => p.id === state.id)!;
	const host = state.id === state.host;
	const permissions = state.permissions;
	const [panel, pick] = useState<Panel | null>(null);
	const [labOpen, showLab] = useState(false);
	const [privateInput, setPrivate] = useState(false);
	useLayoutEffect(() => {
		player.panel(panel === "chat", privateInput);
		return () => player.panel(false, false);
	}, [panel, privateInput, player]);
	const stopDevice = d.stop;
	const lockMic = useCallback(
		(on: boolean) => {
			if (on) stopDevice("audio");
			setPrivate(on);
		},
		[stopDevice]
	);
	function toggleLab(on: boolean) {
		if (on) {
			pick(null);
			showNotes(false);
			open(null);
		}
		if (!on)
			Array.from(document.querySelectorAll<HTMLElement>(".o-open-lab"))
				.find(el => el.offsetWidth)
				?.focus();
		showLab(on);
	}
	const [notes, showNotes] = useState(false);
	const research = state.features?.notes || state.features?.transcript;
	const [tray, open] = useState<Tray>(null);
	const [modal, dialog] = useState("");
	const [layout, arrange] = useState(() => localStorage.getItem("om-meet-layout") || layouts[0]);
	const [limit, count] = useState(9);
	const [hideMuted, hide] = useState(false);
	const [hideSelf, setHidden] = useState(false);
	const [read, mark] = useState(0);
	const [more, extend] = useState(false);
	const [clock, tick] = useState(new Date());
	const pending = state.waiting?.[0];
	const sharing = !!d.tracks.screen;
	const mic = !privateInput && (host || permissions.mic),
		cam = host || permissions.camera,
		share = host || permissions.share;
	const canShare = share && !!c.endpoint && !c.error && (!d.picking || sharing);
	const trigger = useRef<HTMLElement | null>(null);
	const focus = useRef<HTMLElement | null>(null);
	const held = useRef(false);
	const [labels] = useState(() => new SpeakerLabels());
	const asr = { room: s.code, id: state.id, labels };
	const inputs = c.remote.flatMap(({ id, track }) => {
		const speaker = state.people.find(p => p.id !== state.id && p.mic && p.endpoint === id);
		return track.kind === "audio" && speaker ? [{ track, speaker }] : [];
	});
	if (!privateInput && d.tracks.audio) inputs.push({ track: d.tracks.audio, speaker: self });
	const cc = useCaptions(asr, inputs, notify, enabled, disable, !!state.features?.transcript);
	const capture = useTranscription(asr, inputs, save, notify);
	const hover = useRef(0);
	const [peek, peekCaption] = useState(false);
	function hidePeek() {
		clearTimeout(hover.current);
		hover.current = window.setTimeout(() => peekCaption(false), 220);
	}
	const shown = tray ?? (peek ? "captions" : null);
	const [details, detail] = useState(false);
	if (!state.transcribing && details) detail(false);
	const toggleCaption = () => {
		clearTimeout(hover.current);
		peekCaption(false);
		if (enabled) disable();
		else enable();
		open(null);
	};
	function finish(action: () => void, transfer = false) {
		if (capture.status !== "idle") {
			if (!transfer) {
				d.stop("audio");
				d.stop("video");
				d.stop("screen");
				disable();
			}
			dialog(transfer ? "transferring" : "finishing");
		}
		capture.stop(() => {
			dialog("");
			action();
		});
	}
	const last = s.messages.at(-1);
	const unread = panel !== "chat" && !!last && last.id !== state.id && last.key > read;
	function side(p: Panel | null) {
		showLab(false);
		showNotes(false);
		if (p === "chat" || panel === "chat") mark(last?.key || 0);
		if (p && !panel) focus.current = document.activeElement as HTMLElement;
		if (!p || p === panel) focus.current?.focus();
		pick(p === panel ? null : p);
		open(null);
		peekCaption(false);
	}
	function menu(t: Tray) {
		clearTimeout(hover.current);
		peekCaption(false);
		if (!tray || tray !== "more") trigger.current = document.activeElement as HTMLElement;
		open(t === tray ? null : t);
		extend(false);
	}
	function leave() {
		if (host) dialog("leave");
		else s.leave();
	}
	function tools(action: string) {
		open(null);
		if (action === "tools" || action === "transcription") side(action);
		if (action === "layout" || action === "keys" || action === "start" || action === "stop") dialog(action);
		if (action === "settings") settings(tray === "audio" ? "audio" : "video");
		if (action === "share" && canShare) void d.share();
		if (action === "full" && !document.fullscreenEnabled) {
			notify("瀏覽器不支援全螢幕");
			return;
		}
		if (action === "full") void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => notify("無法切換全螢幕"));
		if (action === "pip") {
			const video = document.querySelector<HTMLVideoElement>(".tile video");
			if (document.pictureInPictureElement) void document.exitPictureInPicture();
			else if (video?.requestPictureInPicture) void video.requestPictureInPicture().catch(() => notify("無法開啟子母畫面"));
			else notify("請先開啟視訊，並確認瀏覽器支援子母畫面。");
		}
		if (action === "hide") setHidden(!hideSelf);
	}
	const key = useEffectEvent((e: KeyboardEvent) => {
		if (document.querySelector("dialog[open]")) return;
		const mod = e.ctrlKey || e.metaKey;
		const k = e.key.toLowerCase();
		if (k === "escape") {
			if (peek) {
				clearTimeout(hover.current);
				peekCaption(false);
			} else if (details) detail(false);
			else if (tray) {
				trigger.current?.focus();
				open(null);
			} else if (labOpen) toggleLab(false);
			else side(null);
			return;
		}
		if (e.defaultPrevented || (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable=true]"))) return;
		if (e.repeat) return;
		if (mod && k === "d" && mic) d.toggle("audio");
		else if (mod && k === "e" && cam) d.toggle("video");
		else if (mod && k === "h" && (e.altKey || (e.metaKey && e.ctrlKey))) send("hand");
		else if (mod && k === "/") tools("keys");
		else if (!mod && k === "c") toggleCaption();
		else if (k === " " && !mod && mic && !d.tracks.audio && !(e.target instanceof Element && e.target.closest("button,a,summary"))) {
			held.current = true;
			d.toggle("audio");
		} else return;
		e.preventDefault();
	});
	const release = useEffectEvent((e: Event) => {
		if (held.current && (!(e instanceof KeyboardEvent) || e.key === " ")) {
			held.current = false;
			d.stop("audio");
		}
	});
	useEffect(() => {
		const timer = setInterval(() => tick(new Date()), 10000);
		const down = (e: KeyboardEvent) => key(e),
			up = (e: Event) => release(e);
		function outside(e: Event) {
			if (e.target instanceof Element) {
				if (!e.target.closest(".tray,.bar,dialog")) {
					open(null);
					clearTimeout(hover.current);
					peekCaption(false);
				}
				if (!e.target.closest(".capture")) detail(false);
			}
		}
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		window.addEventListener("blur", up);
		window.addEventListener("pointerdown", outside);
		return () => {
			clearInterval(timer);
			clearTimeout(hover.current);
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
			window.removeEventListener("blur", up);
			window.removeEventListener("pointerdown", outside);
		};
	}, []);
	useEffect(() => {
		if (panel || notes) document.querySelector<HTMLElement>(".panel:not([style*='none']) header button")?.focus();
	}, [panel, notes]);
	useEffect(() => {
		if (tray === "more")
			Array.from(document.querySelectorAll<HTMLButtonElement>(".tray-menu button"))
				.find(el => el.offsetWidth)
				?.focus();
	}, [tray]);
	const panelProps = {
		s,
		sharing,
		canShare,
		transfer: (id: string) => finish(() => send("transfer", { id }), true),
		panel,
		close: () => side(null),
		pin,
		setPin,
		copy,
		tools,
		capture,
		files
	};
	return (
		<main className="call">
			<header>
				<span>{clock.toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
				<i />
				{s.code}
				<Icon label="會議詳細資料" active={panel === "info"} onClick={() => side("info")}>
					<SymbolIcon name="info" />
				</Icon>
				{research && (
					<button
						className="research-toggle"
						onClick={() => {
							pick(null);
							showLab(false);
							showNotes(!notes);
						}}
					>
						筆記
					</button>
				)}
				{state.lab && (
					<button className="narrow o-open-lab" aria-label="討論空間" title="討論空間" aria-pressed={labOpen} onClick={() => toggleLab(!labOpen)}>
						<SymbolIcon name="edit_note" />
						<span className="o-lab-label">討論空間</span>
					</button>
				)}
				{state.transcribing && (
					<div className="capture" aria-live="polite" onMouseEnter={() => detail(true)} onMouseLeave={() => detail(false)}>
						<button className="capture-status" aria-label="擷取中" aria-expanded={details} onClick={() => detail(true)}>
							<SymbolIcon name="speech_to_text" />
							<span>擷取中</span>
						</button>
						{details && (
							<div className="capture-detail">
								<strong>轉錄中</strong>
								<p>會議語音由 OmniObserve 伺服器辨識，逐字稿只提供給主辦人。</p>
								{host && (
									<button
										disabled={capture.status !== "active"}
										onClick={() => {
											detail(false);
											dialog("stop");
										}}
									>
										停止轉錄
									</button>
								)}
							</div>
						)}
					</div>
				)}
				<button className="attendees" aria-label="使用者" onClick={() => side("people")}>
					<Users size={19} />
					{state.people.length}
					{state.people.some(p => p.hand > 0) && <Hand size={17} />}
				</button>
			</header>
			{sharing && !c.error && <PresentControls d={d} settings={() => settings("video")} notify={notify} published={!!c.presentation} />}
			<div className="body">
				<div className="presentation">
					<Stage {...{ s, c, d, layout, pin, setPin, hideSelf, hide: () => setHidden(true), hideMuted, limit, notify }} />
					{enabled && <CaptionBox lines={cc.lines} partial={cc.partial} self={self.id} style={style} settings={captionSettings} />}
				</div>
				<Panels {...panelProps} />
				{state.lab && (
					<Suspense>
						<Workspace
							key={state.lab.epoch}
							lab={state.lab}
							messages={s.messages}
							host={host}
							act={(action, fields) => send("lab", { epoch: state.lab?.epoch, action, ...fields })}
							others={state.people.filter(p => p.id !== state.id)}
							speaker={state.people.find(p => p.endpoint && p.endpoint === c.speaker)?.id}
							open={labOpen}
							reveal={() => toggleLab(true)}
							close={() => toggleLab(false)}
							hand={!!self.hand}
							raise={() => send("hand")}
							chat={permissions.chat ? text => send("chat", { text }) : undefined}
							asr={asr}
							muted={!d.tracks.audio && !self.mic}
							privateInput={privateInput && !d.tracks.audio && !self.mic}
							lockMic={lockMic}
						/>
					</Suspense>
				)}
				{research && (
					<Suspense>
						<Research features={state.features!} s={s} open={notes} close={() => showNotes(false)} lines={cc.notes} captions={enabled} enable={enable} />
					</Suspense>
				)}
			</div>
			{pending && panel !== "people" && (
				<div className="knock" role="status">
					<p>{pending.name} 想要加入這場通話</p>
					<button onClick={() => send("deny", { id: pending.id })}>拒絕</button>
					<button onClick={() => send("admit", { id: pending.id })}>允許</button>
				</div>
			)}
			{(c.error || !c.endpoint) && (
				<div className="banner" role="status">
					{c.error ? <button onClick={c.retry}>無法連上影音服務 · 重試</button> : "正在連接影音…"}
				</div>
			)}
			{shown && shown !== "more" && (
				<div className={shown === "captions" ? "tray cc-tray" : "tray"} role="group" onMouseEnter={() => clearTimeout(hover.current)} onMouseLeave={hidePeek}>
					{shown === "reactions" ? (
						<>
							{(more ? ["😍", "🙏", "🤩", "👀", "💯", "😁", "🙌", "🔥", "💪", "✅", "☺️", "🚀", "💡"] : ["💖", "👍", "🎉", "👏", "😂", "😮", "😢", "🤔", "👎"]).map(text => (
								<button key={text} disabled={!permissions.reactions} onClick={() => send("reactions", { text })}>
									{text}
								</button>
							))}
							<Icon label="更多表情符號" onClick={() => extend(!more)}>
								<Plus />
							</Icon>
						</>
					) : (
						<>
							{shown === "captions" ? (
								<>
									<button aria-pressed={enabled} onClick={toggleCaption}>
										<SymbolIcon name="closed_caption" />
										{enabled ? "關閉字幕" : "開啟字幕"}
									</button>
									<small>中文（繁體） · 伺服器辨識</small>
								</>
							) : (
								<DevicesRow d={d} only={shown} />
							)}
							{shown === "video" && <Blur d={d} />}
							<Icon
								label={shown === "captions" ? "字幕設定" : "設定"}
								onClick={() => {
									if (shown === "captions") {
										open(null);
										peekCaption(false);
										captionSettings();
									} else tools("settings");
								}}
							>
								<Settings />
							</Icon>
						</>
					)}
				</div>
			)}
			<footer>
				<div
					className="bar"
					onKeyDown={e => {
						if (e.key === "ArrowDown" && shown) document.querySelector<HTMLElement>(".tray button,.tray select")?.focus();
					}}
				>
					{(["audio", "video"] as const).map(kind => (
						<div key={kind} className="pair">
							<Icon label={kind === "audio" ? "音訊設定" : "影片設定"} active={tray === kind} onClick={() => menu(kind)}>
								<SymbolIcon name="keyboard_arrow_up" />
							</Icon>
							<Toggle d={d} kind={kind} disabled={kind === "audio" ? !mic : !cam} />
						</div>
					))}
					<Icon label={sharing ? "停止分享" : "分享螢幕畫面"} active={sharing} disabled={!canShare} onClick={() => tools("share")}>
						{sharing ? <SymbolIcon name="cancel_presentation" /> : <SymbolIcon name="present_to_all" />}
					</Icon>
					<Icon cls="wide" label="傳送回應" disabled={!permissions.reactions} active={tray === "reactions"} onClick={() => menu("reactions")}>
						<SymbolIcon name="mood" />
					</Icon>
					<button
						className="ctl cc-control"
						title="字幕"
						aria-label="字幕"
						aria-pressed={enabled}
						aria-expanded={shown === "captions"}
						onPointerEnter={e => {
							if (e.pointerType !== "mouse" || tray) return;
							clearTimeout(hover.current);
							hover.current = window.setTimeout(() => peekCaption(true), 240);
						}}
						onPointerLeave={hidePeek}
						onClick={() => menu("captions")}
					>
						<SymbolIcon name="closed_caption" />
					</button>
					<Icon label={self.hand ? "將手放下" : "舉手"} active={!!self.hand} onClick={() => send("hand")}>
						<SymbolIcon name="front_hand" />
					</Icon>
					<Icon label="更多選項" cls="more" active={tray === "more"} onClick={() => menu("more")}>
						<SymbolIcon name="more_vert" />
						{unread && <b className="dot narrow" />}
					</Icon>
					<Icon label="退出通話" cls="hang" onClick={leave}>
						<SymbolIcon name="call_end" />
					</Icon>
					{tray === "more" && (
						<div className="menu tray-menu">
							<div className="narrow">
								{(["chat", "tools", "host"] as const)
									.filter(p => p !== "host" || host)
									.map(p => (
										<button key={p} onClick={() => side(p)}>
											{titles[p]}
										</button>
									))}
								<button onClick={() => menu("audio")}>音訊設定</button>
								<button onClick={() => menu("video")}>影片設定</button>
								<button onClick={() => menu("reactions")} disabled={!permissions.reactions}>
									傳送回應
								</button>
								<button className="cc-overflow" onClick={() => menu("captions")}>
									字幕
								</button>
							</div>
							<button onClick={() => tools("layout")}>
								<LayoutGrid />
								調整檢視畫面
							</button>
							<button onClick={() => tools("full")}>
								<Maximize />
								{document.fullscreenElement ? "退出全螢幕" : "全螢幕"}
							</button>
							<button onClick={() => tools("pip")}>
								<PictureInPicture />
								開啟子母畫面
							</button>
							<button onClick={() => tools("hide")}>
								{hideSelf ? <Eye /> : <EyeOff />}
								{hideSelf ? "顯示自己畫面" : "隱藏自己畫面"}
							</button>
							<button onClick={() => tools("settings")}>
								<Blend />
								背景和特效
							</button>
							<hr />
							<button
								onClick={() => {
									open(null);
									dialog("network");
								}}
							>
								<SymbolIcon name="network_check" />
								連線品質
							</button>
							<button onClick={() => tools("keys")}>
								<Keyboard />
								鍵盤快速鍵
							</button>
							<button onClick={() => tools("settings")}>
								<Settings />
								設定
							</button>
						</div>
					)}
					<Warning d={d} />
				</div>
				<div className="extras">
					{state.lab && (
						<Icon cls="o-open-lab" label="討論空間" active={labOpen} onClick={() => toggleLab(!labOpen)}>
							<SymbolIcon name="edit_note" />
						</Icon>
					)}
					<Icon label="與所有參與者即時通訊" active={panel === "chat"} onClick={() => side("chat")}>
						<SymbolIcon name="chat" />
						{unread && <b className="dot" />}
					</Icon>
					<Icon label="會議工具" active={panel === "tools" || panel === "transcription"} onClick={() => side("tools")}>
						<SymbolIcon name="category" />
					</Icon>
					{host && (
						<Icon label="主辦人控制項" active={panel === "host"} onClick={() => side("host")}>
							<SymbolIcon name="lock_person" />
						</Icon>
					)}
				</div>
			</footer>
			{modal === "network" && <ConnectionQuality stats={c.stats} close={() => dialog("")} settings={() => settings("video")} />}
			{modal === "layout" && (
				<Modal title="調整檢視畫面" close={() => dialog("")}>
					<p>系統會記住你選取的版面配置，以供日後的會議使用</p>
					{layouts.map(l => (
						<label key={l}>
							<input
								type="radio"
								checked={layout === l}
								onChange={() => {
									arrange(l);
									setPin("");
									localStorage.setItem("om-meet-layout", l);
								}}
							/>
							{l}
						</label>
					))}
					<label>
						可顯示的圖塊數量上限 · {limit}
						<input type="range" min="2" max="49" value={limit} onChange={e => count(Number(e.target.value))} />
					</label>
					<label>
						<input type="checkbox" checked={hideMuted} onChange={() => hide(!hideMuted)} />
						隱藏沒開啟視訊的方格
					</label>
				</Modal>
			)}
			{modal === "keys" && (
				<Modal title="鍵盤快速鍵" close={() => dialog("")}>
					<p>
						Ctrl / ⌘ + D 麥克風
						<br />
						Ctrl / ⌘ + E 攝影機
						<br />
						Ctrl + Alt / ⌘ + H 舉手
						<br />C 字幕
						<br />
						靜音時按住空白鍵說話
						<br />
						Esc 關閉選單和面板
					</p>
				</Modal>
			)}
			{(modal === "start" || modal === "stop") && (
				<Modal title={modal === "start" ? "要開始語音轉錄嗎？" : "要停止語音轉錄嗎？"} close={() => dialog("")}>
					<p>
						{modal === "start"
							? "請先取得所有人的同意。OmniObserve 伺服器會辨識發言並自動加上標點，所有人都會看到「擷取中」。逐字稿只留在你的分頁，重整前請下載。"
							: "停止後即可下載這份逐字稿。再次開始轉錄會建立新檔案。"}
					</p>
					<div className="row">
						<button onClick={() => dialog("")}>取消</button>
						<button
							className="primary"
							onClick={() => {
								dialog("");
								if (modal === "start") capture.start();
								else capture.stop();
							}}
						>
							{modal === "start" ? "開始" : "停止"}
						</button>
					</div>
				</Modal>
			)}
			{(modal === "finishing" || modal === "transferring") && (
				<Modal title="正在完成逐字稿…">
					<p>{modal === "transferring" ? "轉錄結束後，將移交主辦人權限。" : "已關閉麥克風和攝影機，完成後會自動退出通話。"}</p>
				</Modal>
			)}
			{modal === "leave" && (
				<Modal title="要結束通話還是自己退出通話？" close={() => dialog("")}>
					<p>{capture.status === "idle" ? "如果沒有要為其他所有人結束通話，自行退出通話即可" : "退出通話時會停止轉錄。完成後，請在離會頁下載逐字稿。"}</p>
					<div className="row">
						<button onClick={() => finish(s.leave)}>直接退出通話</button>
						<button className="primary" onClick={() => finish(() => send("end"))}>
							為所有人結束這場通話
						</button>
					</div>
				</Modal>
			)}
		</main>
	);
}

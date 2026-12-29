import { Copy, Hand, LayoutGrid, Maximize, Mic, MicOff, Pin, ScreenShare, SendHorizontal, Settings, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import { TranscriptReader } from "./CaptionBox";
import type { useTranscription } from "./captions";
import { Avatar, Icon, SymbolIcon } from "./Elements";
import { titles } from "./labels";
import type { Flags, Person, Session } from "./session";
import { clock, type Transcript } from "./transcript";

const rights: Record<Flags, string> = {
	open: "允許持有連結的使用者直接加入",
	share: "允許協作者分享螢幕畫面",
	reactions: "允許協作者傳送回應",
	mic: "允許協作者開啟麥克風",
	camera: "允許協作者開啟鏡頭",
	chat: "允許出席者傳送訊息"
};
export type Panel = keyof typeof titles;
export function Panels({
	s,
	sharing,
	canShare,
	transfer,
	panel,
	close,
	pin,
	setPin,
	copy,
	tools,
	capture,
	files
}: {
	s: Session;
	sharing: boolean;
	canShare: boolean;
	transfer: (id: string) => void;
	panel: Panel | null;
	close: () => void;
	pin: string;
	setPin: (id: string) => void;
	copy: () => void;
	tools: (action: string) => void;
	capture: ReturnType<typeof useTranscription>;
	files: Transcript[];
}) {
	const { state, send } = s;
	const host = state.host === state.id;
	const [search, query] = useState("");
	const [text, edit] = useState("");
	const [actions, choose] = useState("");
	const bottom = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (panel === "chat") bottom.current?.scrollIntoView();
	}, [panel, s.messages]);
	if (!panel || (panel === "host" && !host)) return null;
	const raised = state.people.filter(p => p.hand).sort((a, b) => a.hand - b.hand);
	function permission(flag: Flags) {
		return (
			<label key={flag} className="row">
				{rights[flag]}
				<input type="checkbox" role="switch" checked={state.permissions[flag]} onChange={() => send("permission", { flag })} />
			</label>
		);
	}
	function person(p: Person) {
		const own = p.id === state.id;
		return (
			<div key={p.id}>
				<div className="person">
					<Avatar name={p.name} />
					<span>
						{p.name}
						{own && " (你)"}
						{p.id === state.host && <small>會議主辦人</small>}
					</span>
					{p.mic ? <Mic /> : <MicOff />}
					<Icon label={pin === p.id ? "取消固定" : "固定 " + p.name} active={pin === p.id} onClick={() => setPin(pin === p.id ? "" : p.id)}>
						<Pin />
					</Icon>
					{host && !own && (
						<button aria-label={"管理 " + p.name} onClick={() => choose(actions === p.id ? "" : p.id)}>
							•••
						</button>
					)}
				</div>
				{actions === p.id && host && !own && (
					<div className="manage">
						{(["mute", "transfer", "remove"] as const).map((op, i) => (
							<button
								key={op}
								onClick={() => {
									if (op === "transfer") transfer(p.id);
									else send(op, { id: p.id });
									choose("");
								}}
							>
								{["靜音", "轉移主辦人權限", "移除"][i]}
							</button>
						))}
					</div>
				)}
			</div>
		);
	}
	return (
		<aside className="panel" aria-label={titles[panel]}>
			<header>
				{panel === "transcription" ? (
					<span className="panel-title">
						<Icon label="返回會議工具" onClick={() => tools("tools")}>
							<SymbolIcon name="arrow_back" />
						</Icon>
						{titles[panel]}
					</span>
				) : (
					titles[panel]
				)}
				<Icon label="關閉" onClick={close}>
					<X />
				</Icon>
			</header>
			{panel === "chat" ? (
				<>
					{host && permission("chat")}
					<p className="note">訊息只會傳送給目前在通話中的使用者。離開通話後，訊息就會刪除。</p>
					<div role="log" className="scroll">
						{s.messages.map(m => (
							<div className="message" key={m.key}>
								<strong>{m.id === state.id ? "你" : m.name}</strong> <small>{m.time}</small>
								<p>{m.text}</p>
							</div>
						))}
						<div ref={bottom} />
					</div>
					<form
						onSubmit={e => {
							e.preventDefault();
							if (text.trim() && state.permissions.chat && send("chat", { text })) edit("");
						}}
					>
						<textarea
							aria-label="傳送訊息"
							placeholder={state.permissions.chat ? "傳送訊息" : "主辦人已關閉即時通訊"}
							disabled={!state.permissions.chat}
							maxLength={2000}
							value={text}
							rows={1}
							onChange={e => edit(e.target.value)}
							onKeyDown={e => {
								if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
									e.preventDefault();
									e.currentTarget.form?.requestSubmit();
								}
							}}
						/>
						<button aria-label="送出" disabled={!text.trim() || !state.permissions.chat}>
							<SendHorizontal />
						</button>
					</form>
				</>
			) : (
				<div className="scroll">
					{panel === "people" && (
						<>
							<button className="action" onClick={copy}>
								<Copy />
								複製會議連結
							</button>
							<input placeholder="搜尋使用者" aria-label="搜尋使用者" value={search} onChange={e => query(e.target.value)} />
							{state.waiting?.map(p => (
								<div key={p.id} className="row">
									{p.name}
									<button onClick={() => send("deny", { id: p.id })}>拒絕</button>
									<button onClick={() => send("admit", { id: p.id })}>允許</button>
								</div>
							))}
							{!!raised.length && <h3>已舉手</h3>}
							{raised.map(p => (
								<div className="row" key={p.id}>
									<Hand />
									{p.name}
									{(p.id === state.id || host) && <button onClick={() => send(p.id === state.id ? "hand" : "lower", { id: p.id })}>將手放下</button>}
								</div>
							))}
							<h3>通話中的使用者 · {state.people.length}</h3>
							{state.people.filter(p => p.name.toLowerCase().includes(search.trim().toLowerCase())).map(person)}
						</>
					)}
					{panel === "info" && (
						<>
							<h3>加入資訊</h3>
							<p>{s.link}</p>
							<button className="action" onClick={copy}>
								<Copy />
								複製會議連結
							</button>
							<hr />
							<Brand />
							<p>OmniObserve 研究用視訊會議</p>
						</>
					)}
					{panel === "host" && (
						<>
							<h3>會議存取權</h3>
							{permission("open")}
							<h3>主辦人管理</h3>
							{(["share", "reactions", "mic", "camera", "chat"] as const).map(permission)}
						</>
					)}
					{panel === "transcription" && (
						<Transcription key={capture.live?.started ?? "files"} self={state.id} host={host} active={!!state.transcribing} capture={capture} files={files} tools={tools} />
					)}
					{panel === "tools" && (
						<>
							<button className="action" aria-label="轉錄" onClick={() => tools("transcription")}>
								<SymbolIcon name="speech_to_text" />
								轉錄{state.transcribing && <small>擷取中</small>}
							</button>
							<hr />
							<button className="action" onClick={() => tools("layout")}>
								<LayoutGrid />
								調整檢視畫面
							</button>
							<button className="action" onClick={() => tools("full")}>
								<Maximize />
								全螢幕
							</button>
							<button className="action" onClick={() => tools("share")} disabled={!canShare}>
								<ScreenShare />
								{sharing ? "停止分享" : "分享螢幕畫面"}
							</button>
							<button className="action" onClick={() => tools("settings")}>
								<Settings />
								設定
							</button>
						</>
					)}
				</div>
			)}
		</aside>
	);
}

function Transcription({
	self,
	host,
	active,
	capture,
	files,
	tools
}: {
	self: string;
	host: boolean;
	active: boolean;
	capture: ReturnType<typeof useTranscription>;
	files: Transcript[];
	tools: (action: string) => void;
}) {
	const [selected, choose] = useState<number>();
	const available = host && capture.live ? [...files, capture.live] : files;
	const index = selected ?? available.length - 1;
	const file = available[index];
	const live = file === capture.live;
	const action = host && (
		<button
			className="primary"
			disabled={capture.status === "starting" || capture.status === "stopping" || (active && capture.status === "idle")}
			onClick={() => tools(capture.status === "active" ? "stop" : "start")}
		>
			{{ idle: "開始語音轉錄", starting: "正在啟動…", active: "停止語音轉錄", stopping: "正在完成逐字稿…" }[capture.status]}
		</button>
	);
	if (!file)
		return (
			<div className="transcription">
				<div className="transcription-icon">
					<SymbolIcon name="speech_to_text" />
				</div>
				<h3>{active ? "轉錄中" : "會議逐字稿"}</h3>
				<p>{host ? "只記錄會議發言，不含通話訊息。停止後可在這個分頁下載逐字稿。" : active ? "OmniObserve 伺服器正在辨識會議語音。只有主辦人可以下載逐字稿。" : "只有主辦人可以開始語音轉錄。"}</p>
				{action}
			</div>
		);
	function label(item: Transcript, i: number) {
		return item === capture.live ? "目前轉錄" : "逐字稿 " + (i + 1) + " · " + clock(item.started) + (item.interrupted ? "（中斷）" : "");
	}
	return (
		<div className="transcription transcript-reader">
			<div className="transcript-heading">
				{available.length > 1 ? (
					<select aria-label="選擇逐字稿" value={index} onChange={e => choose(Number(e.target.value))}>
						{available.map((item, i) => (
							<option value={i} key={item.started}>
								{label(item, i)}
							</option>
						))}
					</select>
				) : (
					<span>{live ? "轉錄中" : label(file, index)}</span>
				)}
				{action}
			</div>
			<p>{live ? "只有你能查看，停止轉錄後即可下載。" : "逐字稿只留在你的分頁，重整前請下載。"}</p>
			<TranscriptReader key={file.started} file={file} index={index + 1} self={self} live={live} partial={live ? capture.partial : undefined} copy={capture.copy} />
		</div>
	);
}

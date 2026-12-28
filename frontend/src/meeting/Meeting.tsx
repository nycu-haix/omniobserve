import { Volume2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import { Call } from "./Call";
import { Downloads } from "./CaptionBox";
import { CaptionSettings } from "./CaptionStyle";
import { Blur, DevicesRow, Lobby, Modal, SymbolIcon } from "./Elements";
import "./meeting.css";
import { setup, useSession } from "./session";
import "./setup.css";
import type { Transcript } from "./transcript";
import { useCaptionStyle } from "./useCaptionStyle";
import { useDevices } from "./useDevices";
import { useSounds } from "./useSounds";

const Configure = lazy(() => import("./lab/Configure"));
function Countdown() {
	const [seconds, tick] = useState(60);
	useEffect(() => {
		const id = setInterval(() => tick(t => Math.max(0, t - 1)), 1000);
		const home = setTimeout(() => location.assign("/"), 60000);
		return () => {
			clearInterval(id);
			clearTimeout(home);
		};
	}, []);
	return (
		<div className="countdown">
			<b>{seconds}</b> 正在返回主畫面
		</div>
	);
}
export default function Meeting() {
	const [notice, set] = useState("");
	const timer = useRef(0);
	const notify = useCallback((msg: string) => {
		set(msg);
		clearTimeout(timer.current);
		timer.current = window.setTimeout(() => set(""), 4200);
	}, []);
	const d = useDevices(notify);
	const sounds = useSounds(d.selected.speaker, notify);
	const s = useSession(notify, d.stop, sounds.player);
	const status = s.state.status;
	const [showConfig, expand] = useState(false);
	const [resetEpoch, confirmReset] = useState<string>();
	const [settings, configure] = useState<"devices" | "captions" | false>(false);
	const preferences = useCaptionStyle();
	const [reader, setReader] = useState("");
	const enabled = !!reader && reader === s.state.id && status === "in";
	const disable = useCallback(() => setReader(""), []);
	const [files, archive] = useState<Transcript[]>([]);
	const save = useCallback((file: Transcript) => archive(list => [...list, file]), []);
	const started = useRef(false);
	const active = !setup && ["lobby", "waiting", "in"].includes(status);
	const { start, stop } = d;
	useEffect(() => {
		if (!active) return;
		// Reconnecting or returning never silently unmutes a participant.
		if (!started.current) {
			started.current = true;
			void start("audio");
			void start("video");
		}
		return () => {
			stop("audio");
			stop("video");
			stop("screen");
			configure(false);
		};
	}, [active, start, stop]);
	function copy() {
		if (!navigator.clipboard) {
			notify("請手動複製會議連結");
			return;
		}
		navigator.clipboard
			.writeText(s.link)
			.then(() => notify("已複製會議連結"))
			.catch(() => notify("無法複製，請手動複製網址列中的連結"));
	}
	const props = { s, d, settings: () => configure("devices"), copy, notify };
	const text = { ended: "這場通話已結束", invalid: "你無法加入這場視訊通話", denied: "你的加入要求遭到拒絕", removed: "你已從通話中移除", offline: "連線中斷，正在重新連線…", left: "你已退出會議" };
	return (
		<div className="om-meet meet-root">
			{setup && (status === "loading" || status === "lobby") ? (
				<main className="setup setup-room">
					<header className="setup-title">
						<h1>
							<Brand />
							<span className="setup-label">會議設定</span>
						</h1>
						{s.state.features && (
							<button className="link" onClick={() => (s.state.lab ? confirmReset(s.state.lab.epoch) : s.send("configure", { flag: "reset" }))}>
								全部關閉
							</button>
						)}
					</header>
					{s.state.features ? (
						<div className="setup-layout">
							<section className="setup-settings" aria-label="設定會議功能">
								{resetEpoch && s.state.lab?.epoch === resetEpoch && (
									<Modal title="關閉所有功能？" close={() => confirmReset(undefined)}>
										<p>個人筆記、字幕逐字稿、草稿、比對、試探與決策都會清除。已傳送的聊天和主辦人的會議轉錄不受影響。</p>
										<div className="flex justify-end gap-2">
											<button className="rounded-full px-4 text-[#a8c7fa] hover:bg-white/10" onClick={() => confirmReset(undefined)}>
												取消
											</button>
											<button
												className="primary"
												onClick={() => {
													confirmReset(undefined);
													s.send("configure", { flag: "reset" });
												}}
											>
												確認全部關閉
											</button>
										</div>
									</Modal>
								)}
								<div className="setup-live">
									<h2>
										會議功能 <span>立即生效</span>
									</h2>
									{(["notes", "shareIdeas", "transcript"] as const).map((flag, i) => (
										<label key={flag} className="row">
											<SymbolIcon name={["edit_note", "chat", "closed_caption"][i]} />
											<span id={"setup-" + flag}>{["個人想法筆記", "分享想法到聊天室", "顯示字幕逐字稿"][i]}</span>
											{flag === "shareIdeas" && !s.state.features?.notes && <small id="notes-required">先開啟筆記</small>}
											<input
												type="checkbox"
												role="switch"
												aria-labelledby={"setup-" + flag}
												aria-describedby={flag === "shareIdeas" && !s.state.features?.notes ? "notes-required" : undefined}
												disabled={flag === "shareIdeas" && !s.state.features?.notes}
												checked={s.state.features?.[flag]}
												onChange={() => s.send("configure", { flag })}
											/>
										</label>
									))}
									<p>個人筆記與字幕逐字稿只留在目前分頁，關閉功能、重整或離開即清除。主辦人可另外在「會議工具」啟動轉錄。</p>
								</div>
								<details className="olab-setup" open={showConfig} onToggle={e => expand(e.currentTarget.open)}>
									<summary>
										<span>討論支援原型 · {s.state.lab ? "啟用中" : showConfig ? "尚未啟用" : "展開設定"}</span>
										<SymbolIcon name="expand_more" />
									</summary>
									{showConfig && (
										<Suspense fallback={<div>載入設定中…</div>}>
											<Configure key={s.state.lab?.epoch || "off"} current={s.state.lab?.config} apply={config => s.send("labConfig", { config })} />
										</Suspense>
									)}
								</details>
							</section>
							<aside className="setup-launch" aria-label="開啟會議與分享連結">
								<svg className="setup-art" viewBox="0 0 240 136" fill="none" aria-hidden="true">
									<rect x="28" y="18" width="88" height="56" rx="15" fill="#a8c7fa" />
									<circle cx="72" cy="39" r="11" fill="#0b57d0" />
									<path d="M48 74a24 22 0 0 1 48 0" fill="#0b57d0" />
									<rect x="122" y="18" width="88" height="56" rx="15" fill="#c4eed0" />
									<path d="M144 74a22 23 0 0 1 44 0" fill="#137333" />
									<circle cx="166" cy="39" r="10" fill="#137333" />
									<rect x="75" y="80" width="88" height="48" rx="15" fill="#ffe6a3" />
									<circle cx="119" cy="98" r="9" fill="#ab5100" />
									<path d="M98 128a21 18 0 0 1 42 0" fill="#ab5100" />
									<path d="M178 17a16 16 0 0 1 16-16h21a16 16 0 0 1 0 32h-22l-12 9v-15a16 16 0 0 1-3-10" fill="#0b57d0" />
									<path d="M194 17h.1m10 0h.1m10 0h.1" stroke="white" strokeWidth="4" strokeLinecap="round" />
								</svg>
								<h2 aria-live="polite">{s.state.lab ? "討論空間已啟用" : Object.values(s.state.features).some(Boolean) ? "已開啟會議功能" : "純視訊會議"}</h2>
								<p>請保留設定頁，先開啟主辦人分頁再分享連結。</p>
								<button
									className="primary"
									onClick={() => {
										const key = sessionStorage.getItem("meet-key:" + s.code);
										if (key) window.open(s.link + "#host=" + key, "_blank", "noopener,noreferrer");
										else notify("找不到本分頁的主辦人權限，請重新建立會議。");
									}}
								>
									開啟主辦人分頁 <SymbolIcon name="open_in_new" />
								</button>
								<div className="setup-share">
									<h3>參與者連結</h3>
									<p>{s.link}</p>
									<button className="link" onClick={copy}>
										<SymbolIcon name="content_copy" />
										複製會議連結
									</button>
								</div>
							</aside>
						</div>
					) : (
						<p>正在建立連線…</p>
					)}
				</main>
			) : status === "in" ? (
				<Call {...props} enabled={enabled} disable={disable} enable={() => setReader(s.state.id)} captionSettings={() => configure("captions")} style={preferences.style} files={files} save={save} />
			) : status === "lobby" || status === "waiting" || status === "loading" ? (
				<Lobby {...props} />
			) : (
				<main className="exit">
					<Brand />
					{status === "invalid" && !files.length && <Countdown />}
					<h1>{text[status]}</h1>
					<Downloads files={files} />
					{["left", "offline", "denied"].includes(status) && (
						<button className="primary" onClick={s.rejoin}>
							{status === "offline" ? "重試" : "重新加入"}
						</button>
					)}
					<a href="/" className={status === "invalid" ? "primary" : "link"}>
						返回主畫面
					</a>
				</main>
			)}
			{settings === "devices" && (
				<Modal title="設定" close={() => configure(false)}>
					<div className="row">
						<h3>音訊和視訊</h3>
						<button className="speaker-test" onClick={sounds.test}>
							<Volume2 size={18} />
							測試喇叭
						</button>
					</div>
					{notice && <p role="alert">{notice}</p>}
					<DevicesRow d={d} />
					<div className="row">
						背景模糊
						<Blur d={d} />
					</div>
					<hr />
					<label className="row">
						通知音效
						<input type="checkbox" role="switch" checked={sounds.enabled} onChange={e => sounds.toggle(e.target.checked)} />
					</label>
					<label className="row">
						收到表情符號回應時播放音效
						<input type="checkbox" role="switch" disabled={!sounds.enabled} checked={sounds.enabled && sounds.reactions} onChange={e => sounds.toggleReactions(e.target.checked)} />
					</label>
					<hr />
					<button className="action" onClick={() => configure("captions")}>
						<SymbolIcon name="closed_caption" />
						字幕
					</button>
				</Modal>
			)}
			{settings === "captions" && (
				<Modal title="字幕" close={() => configure(false)}>
					{status === "in" && (
						<label className="row">
							開啟後，有人發言時就會顯示字幕
							<input type="checkbox" role="switch" checked={enabled} onChange={e => setReader(e.target.checked ? s.state.id : "")} />
						</label>
					)}
					<p>中文（繁體） · 會議語音由 OmniObserve 伺服器辨識。即時字幕只有你看得到。</p>
					{notice && <p role="alert">{notice}</p>}
					<CaptionSettings preferences={preferences} />
				</Modal>
			)}
			{notice && !settings && (
				<div className="toast" role="status">
					{notice}
				</div>
			)}
		</div>
	);
}

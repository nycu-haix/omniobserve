import { Volume2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Call } from "./Call";
import { Blur, DevicesRow, Lobby, Modal } from "./Elements";
import "./meeting.css";
import { setup, useSession } from "./session";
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
	const [settings, configure] = useState(false);
	const started = useRef(false);
	const active = !setup && ["lobby", "waiting", "in"].includes(status);
	const { start, stop } = d;
	useEffect(() => {
		document.title = "OmniObserve · 視訊會議";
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
	const props = { s, d, settings: () => configure(true), copy, notify };
	const text = { ended: "這場通話已結束", invalid: "你無法加入這場視訊通話", denied: "你的加入要求遭到拒絕", removed: "你已從通話中移除", offline: "連線中斷，正在重新連線…", left: "你已退出會議" };
	return (
		<div className="om-meet meet-root">
			{setup && (status === "loading" || status === "lobby") ? (
				<main className="setup">
					<h1>OmniObserve 會議設定</h1>
					{s.state.features ? (
						<>
							<div className="mt-2 flex items-center justify-between gap-3">
								<span>這三個開關立即生效，與下方討論空間分開設定。</span>
								<button className="link shrink-0 !px-2" onClick={() => (s.state.lab ? confirmReset(s.state.lab.epoch) : s.send("configure", { flag: "reset" }))}>
									全部關閉
								</button>
							</div>
							{resetEpoch && s.state.lab?.epoch === resetEpoch && (
								<Modal title="關閉所有功能？" close={() => confirmReset(undefined)}>
									<p>所有人的筆記、逐字稿、草稿、比對、試探與決策都會清除。已傳送的聊天仍保留。</p>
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
							{(["notes", "shareIdeas", "transcript"] as const).map((flag, i) => (
								<label key={flag} className="row">
									{["個人想法筆記", "分享想法到聊天室", "顯示字幕逐字稿"][i]}
									<input type="checkbox" role="switch" disabled={flag === "shareIdeas" && !s.state.features?.notes} checked={s.state.features?.[flag]} onChange={() => s.send("configure", { flag })} />
								</label>
							))}
							<div className="mt-3 text-[13px] text-[#444746]">筆記與逐字稿只留在當前分頁，關閉功能、重整或離開即清除。開啟字幕後，會議語音才會送到 OmniObserve 伺服器辨識。</div>
							<details className="olab-setup" open={showConfig} onToggle={e => expand(e.currentTarget.open)}>
								<summary>討論支援原型 · {s.state.lab ? "啟用中" : "展開設定"}</summary>
								{showConfig && (
									<Suspense fallback={<div>載入設定中…</div>}>
										<Configure key={s.state.lab?.epoch || "off"} current={s.state.lab?.config} apply={config => s.send("labConfig", { config })} />
									</Suspense>
								)}
							</details>
							<hr />
							<p>
								先開啟主辦人分頁，只分享下方參與者連結。
								<br />
								{s.link}
							</p>
							<button
								className="primary"
								onClick={() => {
									const key = sessionStorage.getItem("meet-key:" + s.code);
									if (key) window.open(s.link + "#host=" + key, "_blank", "noopener,noreferrer");
									else notify("找不到本分頁的主辦人權限，請重新建立會議。");
								}}
							>
								開啟主辦人分頁
							</button>
							<button className="link" onClick={copy}>
								複製會議連結
							</button>
						</>
					) : (
						<p>正在建立連線…</p>
					)}
				</main>
			) : status === "in" ? (
				<Call {...props} />
			) : status === "lobby" || status === "waiting" || status === "loading" ? (
				<Lobby {...props} />
			) : (
				<main className="exit">
					{status === "invalid" && <Countdown />}
					<h1>{text[status]}</h1>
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
			{settings && (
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

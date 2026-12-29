import { Blend, ChevronDown, Mic, Video, Volume2, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { getPersonColor, getPersonInitial } from "../lib/meetPeople";
import { Brand } from "./Brand";
import type { Session } from "./session";
import { deviceName, type Devices, type Kind } from "./useDevices";

import "@material-symbols/font-400/outlined.css";
export function SymbolIcon({ name }: { name: string }) {
	return (
		<span aria-hidden="true" className="material-symbols-outlined">
			{name}
		</span>
	);
}
export function Level({ track }: { track: MediaStreamTrack }) {
	const ref = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		const ctx = new AudioContext();
		const input = ctx.createMediaStreamSource(new MediaStream([track]));
		const analyser = ctx.createAnalyser();
		analyser.fftSize = 256;
		input.connect(analyser);
		const samples = new Uint8Array(256);
		const timer = setInterval(() => {
			analyser.getByteTimeDomainData(samples);
			ref.current?.style.setProperty("--level", Math.min(15, 3 + (Math.max(...samples) - 128) / 2) + "px");
		}, 100);
		return () => {
			clearInterval(timer);
			void ctx.close();
		};
	}, [track]);
	return (
		<span className="level" aria-label="麥克風音量" ref={ref}>
			<i />
			<i />
			<i />
		</span>
	);
}
export function Icon({
	label,
	children,
	onClick,
	active,
	cls = "",
	disabled = false
}: {
	label: string;
	children: ReactNode;
	onClick: () => void;
	active?: boolean;
	cls?: string;
	disabled?: boolean;
}) {
	return (
		<button type="button" className={"ctl " + cls} aria-label={label} aria-pressed={active} title={label} onClick={onClick} disabled={disabled}>
			{children}
		</button>
	);
}
export function Avatar({ name }: { name: string }) {
	return (
		<span className="avatar" style={{ backgroundColor: getPersonColor(name) }}>
			{getPersonInitial(name)}
		</span>
	);
}
export function Media({ track, mirror = false, sink = "" }: { track: MediaStreamTrack; mirror?: boolean; sink?: string }) {
	const ref = useRef<HTMLVideoElement>(null);
	const [blocked, block] = useState(false);
	useEffect(() => {
		const el = ref.current!;
		el.srcObject = new MediaStream([track]);
		if (el.setSinkId && track.kind === "audio") void el.setSinkId(sink).catch(() => block(true));
		void el.play().catch(e => {
			if (e.name !== "AbortError") block(true);
		});
		return () => {
			el.srcObject = null;
		};
	}, [track, sink]);
	return (
		<>
			<video ref={ref} hidden={track.kind === "audio"} muted={track.kind === "video"} autoPlay playsInline style={{ transform: mirror ? "scaleX(-1)" : undefined }} />
			{blocked && (
				<button className="blocked" onClick={() => ref.current?.play().then(() => block(false))}>
					無法播放，按一下重試
				</button>
			)}
		</>
	);
}
export function Toggle({ d, kind, disabled = false }: { d: Devices; kind: Kind; disabled?: boolean }) {
	const isMic = kind === "audio",
		on = !!d.tracks[kind],
		error = !!d.errors[kind];
	return (
		<Icon label={(on ? "關閉" : "開啟") + deviceName[kind]} onClick={() => d.toggle(kind)} disabled={disabled} cls={!on && !error ? "off" : ""}>
			<SymbolIcon name={(isMic ? "mic" : "videocam") + (on || error ? "" : "_off")} />
			{error && <b className="warning">!</b>}
		</Icon>
	);
}
export function DeviceSelect({ d, kind }: { d: Devices; kind: Kind | "speaker" }) {
	const options = d.devices.filter(dev => dev.kind === (kind === "speaker" ? "audiooutput" : kind + "input") && dev.deviceId);
	const name = deviceName[kind],
		Glyph = kind === "audio" ? Mic : kind === "speaker" ? Volume2 : Video;
	return (
		<label className="device">
			<Glyph />
			<select
				aria-label={name}
				value={d.selected[kind]}
				disabled={!options.length || (kind === "speaker" && !("setSinkId" in HTMLMediaElement.prototype))}
				onChange={e => d.select(kind, e.target.value)}
			>
				{!options.length ? (
					<option>找不到{name}</option>
				) : (
					<>
						<option value="">預設{name}</option>
						{options.map((dev, i) => (
							<option key={dev.deviceId} value={dev.deviceId}>
								{dev.label || name + (i + 1)}
							</option>
						))}
					</>
				)}
			</select>
			<ChevronDown />
		</label>
	);
}
export function DevicesRow({ d, only }: { d: Devices; only?: Kind }) {
	return (
		<>
			{only !== "video" && (
				<>
					<DeviceSelect d={d} kind="audio" />
					<DeviceSelect d={d} kind="speaker" />
				</>
			)}
			{only !== "audio" && <DeviceSelect d={d} kind="video" />}
		</>
	);
}
export function Blur({ d }: { d: Devices }) {
	return (
		<Icon label={(d.blur ? "關閉" : "開啟") + "背景模糊效果"} active={d.blur} disabled={!d.tracks.video} onClick={() => d.setBlur(!d.blur)}>
			<SymbolIcon name="blur_on" />
		</Icon>
	);
}
export function Modal({ title, close, children }: { title: string; close?: () => void; children: ReactNode }) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const el = ref.current!;
		el.showModal();
		return () => el.close();
	}, []);
	return (
		<dialog
			className="modal"
			ref={ref}
			onCancel={event => {
				event.preventDefault();
				close?.();
			}}
			aria-label={title}
			onClick={e => {
				if (e.target === ref.current) close?.();
			}}
		>
			<section>
				<header>
					{title}
					{close && (
						<Icon label="關閉對話方塊" onClick={close}>
							<X />
						</Icon>
					)}
				</header>
				{children}
			</section>
		</dialog>
	);
}
export function Warning({ d }: { d: Devices }) {
	const kind = d.warning;
	if (!kind || !d.errors[kind]) return null;
	return (
		<div role="alert" className={"device-error " + kind}>
			<Icon label="關閉" onClick={() => d.warn(undefined)}>
				<X />
			</Icon>
			<b className="warning">!</b>
			{d.errors[kind]}
			<p>{d.errors[kind].startsWith("找不到") ? (kind === "audio" ? "請確認是否已插入麥克風" : "請確認是否已連接攝影機") : "請確認瀏覽器和系統的裝置權限，然後再試一次。"}</p>
		</div>
	);
}
export function Lobby({ s, d, settings, copy }: { s: Session; d: Devices; settings: () => void; copy: () => void }) {
	const [more, expand] = useState(false);
	const shortcut = useEffectEvent((e: KeyboardEvent) => {
		if (s.state.status === "loading" || !(e.metaKey || e.ctrlKey) || e.repeat || document.querySelector("dialog[open]")) return;
		if (e.key.toLowerCase() === "d" || e.key.toLowerCase() === "e") {
			e.preventDefault();
			d.toggle(e.key.toLowerCase() === "d" ? "audio" : "video");
		}
	});
	useEffect(() => {
		const fn = (e: KeyboardEvent) => shortcut(e);
		window.addEventListener("keydown", fn);
		return () => window.removeEventListener("keydown", fn);
	}, []);
	const waiting = s.state.status === "waiting",
		loading = s.state.status === "loading";
	return (
		<main className="lobby">
			<header>
				<Brand />
			</header>
			<section>
				<div className="preview-box" inert={loading}>
					<div className="preview">
						{d.camera ? (
							<Media track={d.camera} mirror />
						) : d.errors.video ? (
							<div className="camera-error">
								<span>
									<b className="warning">!</b>
									{d.errors.video}
								</span>
								<p>{d.errors.video.startsWith("找不到") ? "請確認是否已連接攝影機" : "請在瀏覽器設定中允許使用攝影機"}</p>
							</div>
						) : (
							<span>{d.tracks.video ? "正在套用效果…" : "攝影機已關閉"}</span>
						)}
						<Icon label="更多選項" cls="corner" onClick={() => settings()}>
							<SymbolIcon name="more_vert" />
						</Icon>
						<div className="preview-controls">
							<Toggle d={d} kind="audio" disabled={loading} />
							<Toggle d={d} kind="video" disabled={loading} />
							<Blur d={d} />
						</div>
						{d.tracks.audio && <Level track={d.tracks.audio} />}
					</div>
					<Warning d={d} />
					<div className="devices">
						<DevicesRow d={d} />
						<button disabled={!d.camera} onClick={() => settings()}>
							<Blend size={18} />
							{d.camera ? "背景和特效" : "需要相關權限"}
						</button>
					</div>
				</div>
				<form
					onSubmit={e => {
						e.preventDefault();
						if (!waiting && !loading) s.join();
					}}
				>
					<h1>{loading ? "準備中…" : waiting ? "正在等候加入…" : "準備好加入了嗎？"}</h1>
					<p>{loading ? "稍後即可加入" : waiting ? "有人允許你加入後，你就能參加通話" : s.state.count ? s.state.count + " 位參與者正在通話中" : "目前沒有其他參與者"}</p>
					{waiting ? (
						<button type="button" className="primary" onClick={s.leave}>
							取消要求
						</button>
					) : (
						!loading && (
							<>
								<input aria-label="你的姓名" autoComplete="off" required placeholder="你的姓名" maxLength={60} value={s.name} onChange={e => s.setName(e.target.value)} />
								<button className="primary" disabled={!s.name.trim()}>
									{s.state.canJoin ? "立即加入" : "要求加入"}
								</button>
								<button type="button" className="link" aria-expanded={more} onClick={() => expand(!more)}>
									{more ? "顯示較少選項" : "其他加入方式"}
									<ChevronDown />
								</button>
								{more && (
									<>
										<button type="button" className="link" onClick={copy}>
											複製會議連結
										</button>
										<button
											type="button"
											className="link"
											onClick={() => {
												d.stop("audio");
												d.stop("video");
											}}
										>
											關閉麥克風和攝影機
										</button>
									</>
								)}
							</>
						)
					)}
				</form>
			</section>
			<footer>OmniObserve 研究用會議 · 請使用研究代號加入。開啟字幕或轉錄時，會議語音會送至伺服器辨識。</footer>
		</main>
	);
}

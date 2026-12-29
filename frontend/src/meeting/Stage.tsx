import { AudioLines, EllipsisVertical, Hand, MicOff, Pin } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Icon, Media, SymbolIcon } from "./Elements";
import { layouts } from "./labels";
import "./presentation.css";
import type { Person, Session } from "./session";
import type { Conference } from "./useConference";
import type { Devices } from "./useDevices";

const scales = [25, 33, 50, 66, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500];
const fit = scales.indexOf(100);

function Screen({
	track,
	name,
	pinned,
	toggle,
	full,
	transcribing,
	audioOnly
}: {
	track?: MediaStreamTrack;
	name: string;
	pinned: boolean;
	toggle: () => void;
	full: (element: HTMLElement) => void;
	transcribing?: boolean;
	audioOnly: boolean;
}) {
	const [step, zoom] = useState(fit);
	const [fill, crop] = useState(false);
	const [expanded, expand] = useState(false);
	const [aspect, setAspect] = useState(16 / 9);
	const tile = useRef<HTMLElement>(null);
	const viewport = useRef<HTMLDivElement>(null);
	const drag = useRef({ x: 0, y: 0 });
	const scale = scales[step];
	useEffect(() => {
		const change = () => expand(document.fullscreenElement === tile.current);
		document.addEventListener("fullscreenchange", change);
		return () => document.removeEventListener("fullscreenchange", change);
	}, []);
	// Measure the decoded frame, not the letterboxed viewport. A portrait
	// tablet must not pan into empty space above or below a wide presentation.
	useEffect(() => {
		const video = viewport.current?.querySelector("video");
		if (!video) return;
		function measure() {
			if (video?.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight);
		}
		measure();
		video.addEventListener("resize", measure);
		return () => video.removeEventListener("resize", measure);
	}, [track]);
	const frameSize = fill
		? { width: scale + "%", height: scale + "%" }
		: {
				width: "min(" + scale + "cqw, " + scale * aspect + "cqh)",
				height: "min(" + scale + "cqh, " + scale / aspect + "cqw)"
			};
	// Preserve the viewport centre when zooming. Native scrolling also supports trackpads and touch.
	function setZoom(next: number) {
		const el = viewport.current!;
		const x = (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth;
		const y = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
		zoom(next);
		requestAnimationFrame(() => el.scrollTo(x * el.scrollWidth - el.clientWidth / 2, y * el.scrollHeight - el.clientHeight / 2));
	}
	return (
		<article
			ref={tile}
			className={"tile slide-tile" + (fill ? "" : " fit")}
			onDoubleClick={e => {
				if (!(e.target as Element).closest("button")) toggle();
			}}
		>
			<div className="slide-tools">
				<span title={name + " 正在分享螢幕畫面"}>{name} 正在分享螢幕畫面</span>
				{transcribing && (
					<span className="tile-capture" role="status">
						轉錄中
					</span>
				)}
				{track && (
					<div className="slide-zoom">
						<Icon label="縮小" disabled={!step} onClick={() => setZoom(step - 1)}>
							<SymbolIcon name="remove" />
						</Icon>
						<button title="還原縮放" aria-label="還原縮放" onClick={() => setZoom(fit)}>
							{scale}%
						</button>
						<Icon label="放大" disabled={step === scales.length - 1} onClick={() => setZoom(step + 1)}>
							<SymbolIcon name="add" />
						</Icon>
						<Icon
							label={fill ? "顯示完整畫面" : "填滿方格"}
							onClick={() => {
								crop(!fill);
								setZoom(fit);
							}}
						>
							<SymbolIcon name={fill ? "fit_screen" : "aspect_ratio"} />
						</Icon>
					</div>
				)}
				<Icon label={pinned ? "取消固定" : "固定 " + name + " 的簡報"} onClick={toggle}>
					<SymbolIcon name={pinned ? "keep_off" : "keep"} />
				</Icon>
				<Icon label={expanded ? "退出全螢幕" : "全螢幕"} onClick={() => full(tile.current!)}>
					<SymbolIcon name={expanded ? "fullscreen_exit" : "fullscreen"} />
				</Icon>
			</div>
			{track ? (
				<div
					className="slide-viewport"
					ref={viewport}
					data-zoomed={scale > 100}
					onPointerDown={e => {
						if (scale <= 100 || e.button !== 0 || e.pointerType === "touch" || (e.target as Element).closest("button")) return;
						const el = e.currentTarget;
						el.setPointerCapture(e.pointerId);
						drag.current = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop };
					}}
					onPointerMove={e => {
						if (e.currentTarget.hasPointerCapture(e.pointerId) && e.pointerType !== "touch") e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
					}}
				>
					<div style={frameSize}>
						<Media track={track} />
					</div>
				</div>
			) : (
				<span>{audioOnly ? "目前只接收音訊" : "正在載入分享畫面…"}</span>
			)}
		</article>
	);
}

function Filmstrip({ main, children, below }: { main: ReactNode; children: ReactNode; below: boolean }) {
	const [collapsed, collapse] = useState(false);
	const [share, resize] = useState(21);
	const adjust = (value: number) => resize(Math.min(40, Math.max(14, Math.round(value))));
	const tracks = "minmax(0, 1fr) 24px " + (collapsed ? "0" : share + "%");
	return (
		<div className="slide-layout" data-below={below} style={below ? { gridTemplateRows: tracks } : { gridTemplateColumns: tracks }}>
			{main}
			<div className="slide-divider">
				{!collapsed && (
					<div
						role="separator"
						aria-label="調整參與者列大小"
						aria-orientation={below ? "horizontal" : "vertical"}
						tabIndex={0}
						aria-valuenow={share}
						aria-valuemin={14}
						aria-valuemax={40}
						onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
						onPointerMove={e => {
							if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
							const box = e.currentTarget.closest(".slide-layout")!.getBoundingClientRect();
							adjust(100 * (below ? (box.bottom - e.clientY - 12) / box.height : (box.right - e.clientX - 12) / box.width));
						}}
						onKeyDown={e => {
							if (e.key === (below ? "ArrowUp" : "ArrowLeft")) adjust(share + 2);
							else if (e.key === (below ? "ArrowDown" : "ArrowRight")) adjust(share - 2);
							else return;
							e.preventDefault();
						}}
					/>
				)}
				<Icon label={collapsed ? "展開參與者" : "收合參與者"} onClick={() => collapse(!collapsed)}>
					<SymbolIcon name={collapsed ? "chevron_left" : "chevron_right"} />
				</Icon>
			</div>
			{!collapsed && <div className="slide-strip">{children}</div>}
		</div>
	);
}

type Source = { person: Person; id: string; screen?: boolean };
export function Stage({
	s,
	c,
	d,
	layout,
	pin,
	setPin,
	hideSelf,
	hide,
	hideMuted,
	limit,
	notify
}: {
	notify: (msg: string) => void;
	s: Session;
	c: Conference;
	d: Devices;
	layout: string;
	pin: string;
	setPin: (id: string) => void;
	hideSelf: boolean;
	hide: () => void;
	hideMuted: boolean;
	limit: number;
}) {
	const { state } = s;
	const [menu, open] = useState("");
	const [preferences, crop] = useState<Record<string, boolean>>({});
	const [size, resize] = useState({ width: 1, height: 1 });
	const stage = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const observer = new ResizeObserver(([entry]) => resize(entry.contentRect));
		observer.observe(stage.current!);
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		if (!menu) return;
		function close(e: Event) {
			if (e instanceof KeyboardEvent ? e.key !== "Escape" : e.target instanceof Element && e.target.closest(".tile-actions")) return;
			open("");
		}
		window.addEventListener("pointerdown", close);
		window.addEventListener("keydown", close);
		return () => {
			window.removeEventListener("pointerdown", close);
			window.removeEventListener("keydown", close);
		};
	}, [menu]);
	const others = state.people.filter(p => p.id !== state.id);
	const self = state.people.find(p => p.id === state.id)!;
	const screens: Source[] = state.people.filter(p => (p === self ? !!d.tracks.screen : p.sharing && p.presentation)).map(person => ({ person, id: "screen:" + person.id, screen: true }));
	const people: Source[] = state.people.filter(p => !(hideSelf && p === self) && (!hideMuted || p.camera || p.id === pin)).map(person => ({ person, id: person.id }));
	const [unpinned, unpin] = useState("");
	const shareKey = screens.map(({ person }) => (person === self ? d.tracks.screen?.id : person.presentation)).join(",");
	const sources = [...screens, ...people];
	const focus = sources.find(p => p.id === pin) || (unpinned !== shareKey ? screens[0] : undefined);
	const pip = !screens.length && layout === layouts[0] && others.length > 0 && focus?.person !== self && people.some(p => p.person === self);
	const grid = sources.filter(p => !pip || p.person !== self);
	const primary = focus || grid.find(p => p.person.endpoint && p.person.endpoint === c.speaker) || grid[0];
	const spotlight = layout === "聚光燈" || (!!focus && layout !== "側欄");
	const sidebar = (layout === "側欄" || (!!screens.length && focus && layout !== "聚光燈")) && grid.length > 1;
	const [page, move] = useState(0);
	const pages = Math.ceil(grid.length / limit);
	const start = Math.min(page, Math.max(0, pages - 1)) * limit;
	const visible = spotlight && primary ? [primary] : grid.slice(start, start + limit);
	const cols =
		layout === "並排顯示" || (visible.length === 2 && size.width > size.height)
			? Math.min(2, visible.length)
			: Math.max(1, Math.min(visible.length, Math.round(Math.sqrt(((visible.length * size.width) / size.height) * 0.75))));
	function full(target: HTMLElement) {
		if (document.fullscreenElement === target) void document.exitFullscreen().catch(() => notify("無法退出全螢幕"));
		else if (document.fullscreenEnabled) void target.requestFullscreen().catch(() => notify("無法開啟全螢幕"));
		else notify("瀏覽器不支援全螢幕");
		open("");
	}
	function tile({ person: p, id, screen }: Source, small = false) {
		const own = p.id === state.id;
		const audioOnly = !own && d.quality.receive === 0;
		const endpoint = screen ? p.presentation : p.endpoint;
		const video = own ? (screen ? d.tracks.screen : d.camera) : audioOnly ? undefined : c.remote.find(t => t.id === endpoint && t.track.kind === "video")?.track;
		if (screen) {
			const pinned = focus?.id === id;
			return (
				<Screen
					key={id}
					name={p.name + (own ? " (你)" : "")}
					track={video}
					transcribing={state.transcribing}
					audioOnly={audioOnly}
					pinned={pinned}
					full={full}
					toggle={() => {
						unpin(pinned ? shareKey : "");
						setPin(pinned ? "" : id);
					}}
				/>
			);
		}
		const fit = preferences[id];
		const speaking = p.endpoint && p.endpoint === c.speaker;
		return (
			<article
				key={p.id}
				tabIndex={state.lab ? -1 : undefined}
				onClick={e => {
					if (state.lab && !(e.target as Element).closest("button")) e.currentTarget.focus({ preventScroll: true });
				}}
				className={["tile", small ? "pip" : "", speaking && people.length > 1 ? "speaking" : "", fit ? "fit" : ""].join(" ")}
				onDoubleClick={e => {
					if (!(e.target as Element).closest("button")) setPin(pin === p.id ? "" : p.id);
				}}
			>
				{video && (own || p.camera) ? <Media track={video} mirror={own} /> : <Avatar name={p.name} />}
				<div className="tile-name">
					{pin === p.id && <Pin />}
					{p.name}
					{own && " (你)"}
				</div>
				{state.transcribing && (
					<span className="tile-capture" role="status">
						轉錄中
					</span>
				)}
				<div className="tile-icons">
					{!!p.hand && <Hand />}
					{!p.mic ? <MicOff /> : speaking && <AudioLines />}
				</div>
				<div className="tile-actions">
					<Icon label={pin === p.id ? "取消固定" : "固定 " + p.name} onClick={() => setPin(pin === p.id ? "" : p.id)}>
						<Pin />
					</Icon>
					<Icon label="更多動作" onClick={() => open(menu === p.id ? "" : p.id)}>
						<EllipsisVertical />
					</Icon>
				</div>
				{menu === p.id && (
					<div className="tile-actions menu">
						<button
							onClick={() => {
								crop(previous => ({ ...previous, [id]: !fit }));
								open("");
							}}
						>
							{fit ? "填滿方格" : "顯示完整畫面"}
						</button>
						{own && (
							<button
								onClick={() => {
									hide();
									open("");
								}}
							>
								隱藏自己畫面
							</button>
						)}
						<button onClick={e => full(e.currentTarget.closest("article")!)}>全螢幕</button>
					</div>
				)}
			</article>
		);
	}
	return (
		<div className="stage" ref={stage}>
			{!grid.length ? (
				<p>{pip ? "正在等候其他參與者加入" : "沒有可顯示的視訊方格"}</p>
			) : sidebar && screens.length ? (
				<Filmstrip main={tile(primary)} below={size.width < 680 || size.height > size.width}>
					{grid.filter(p => p !== primary).map(p => tile(p))}
				</Filmstrip>
			) : sidebar ? (
				<div className="side-layout">
					{tile(primary)}
					<div>{grid.filter(p => p !== primary).map(p => tile(p))}</div>
				</div>
			) : (
				<div
					className={"tiles " + (visible.length === 1 ? "single" : "")}
					style={{ gridTemplateColumns: "repeat(" + cols + ",minmax(0,1fr))", gridTemplateRows: "repeat(" + Math.ceil(visible.length / cols) + ",minmax(0,1fr))" }}
				>
					{visible.map(p => tile(p))}
				</div>
			)}
			{pip && tile({ person: self, id: self.id }, true)}
			{pages > 1 && !spotlight && !sidebar && (
				<button className="pages" onClick={() => move((page + 1) % pages)}>
					下一頁 · {start / limit + 1}/{pages}
				</button>
			)}
			{c.remote
				.filter(t => t.track.kind === "audio" && others.some(p => (p.endpoint === t.id && p.mic) || (p.sharing && p.presentation && p.presentation === t.id)))
				.map(t => (
					<Media key={t.track.id} track={t.track} sink={d.selected.speaker} />
				))}
			{s.reactions.map((r, i) => (
				<span key={r.key} className="reaction" style={{ left: 5 + i * 7 + "%" }}>
					{r.text}
					<small>{r.name}</small>
				</span>
			))}
		</div>
	);
}

import { AudioLines, EllipsisVertical, Hand, MicOff, Pin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar, Icon, Media } from "./Elements";
import type { Person, Session } from "./session";
import type { Conference } from "./useConference";
import type { Devices } from "./useDevices";

import { layouts } from "./labels";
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
			if ((e instanceof KeyboardEvent && e.key !== "Escape") || (e.target instanceof Element && e.target.closest(".tile-actions"))) return;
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
	const people = state.people.filter(p => !(hideSelf && p === self) && (!hideMuted || p.camera || p.sharing || p.id === pin));
	const focus = people.find(p => p.id === pin) || people.find(p => p.sharing);
	const pip = layout === layouts[0] && others.length > 0 && focus !== self && people.includes(self);
	const grid = people.filter(p => !pip || p !== self);
	const primary = focus || grid.find(p => p.endpoint && p.endpoint === c.speaker) || grid[0];
	const spotlight = layout === "聚光燈" || (!!focus && layout !== "側欄");
	const sidebar = layout === "側欄" && grid.length > 1;
	const [page, move] = useState(0);
	const pages = Math.ceil(grid.length / limit);
	const start = Math.min(page, Math.max(0, pages - 1)) * limit;
	const visible = spotlight && primary ? [primary] : grid.slice(start, start + limit);
	const cols =
		layout === "並排顯示" || (visible.length === 2 && size.width > size.height)
			? Math.min(2, visible.length)
			: Math.max(1, Math.min(visible.length, Math.round(Math.sqrt(((visible.length * size.width) / size.height) * 0.75))));
	function tile(p: Person, small = false) {
		const own = p.id === state.id,
			sharing = own ? !!d.tracks.screen : p.sharing;
		const source = p.id + (sharing ? "-screen" : "-camera");
		const fit = preferences[source] ?? sharing;
		const video = own ? d.tracks.screen || d.camera : c.remote.find(t => t.id === p.endpoint && t.track.kind === "video")?.track;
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
				{video && (own || p.camera || sharing) ? <Media track={video} mirror={own && !sharing} /> : <Avatar name={p.name} />}
				<div className="tile-name">
					{pin === p.id && <Pin />}
					{p.name}
					{own && " (你)"}
					{sharing && " 正在分享螢幕畫面"}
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
								crop(previous => ({ ...previous, [source]: !fit }));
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
						<button
							onClick={() => {
								if (document.fullscreenElement) void document.exitFullscreen().catch(() => notify("無法退出全螢幕"));
								else if (document.fullscreenEnabled)
									void document
										.querySelector(".tile:has(.menu)")
										?.requestFullscreen()
										.catch(() => notify("無法開啟全螢幕"));
								else notify("瀏覽器不支援全螢幕");
								open("");
							}}
						>
							全螢幕
						</button>
					</div>
				)}
			</article>
		);
	}
	return (
		<div className="stage" ref={stage}>
			{!grid.length ? (
				<p>{pip ? "正在等候其他參與者加入" : "沒有可顯示的視訊方格"}</p>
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
			{pip && tile(self, true)}
			{pages > 1 && !spotlight && !sidebar && (
				<button className="pages" onClick={() => move((page + 1) % pages)}>
					下一頁 · {start / limit + 1}/{pages}
				</button>
			)}
			{c.remote
				.filter(t => t.track.kind === "audio" && others.some(p => p.endpoint === t.id && p.mic))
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

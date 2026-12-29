import { useEffect, useRef, useState } from "react";
import { Icon, SymbolIcon } from "./Elements";
import type { SurfaceControl } from "./quality";
import type { Devices } from "./useDevices";

function TabZoom({ controller, notify }: { controller: SurfaceControl; notify: (text: string) => void }) {
	const [level, set] = useState(controller.zoomLevel);
	const [busy, working] = useState(false);
	useEffect(() => {
		const update = () => set(controller.zoomLevel);
		controller.addEventListener("zoomlevelchange", update);
		return () => controller.removeEventListener("zoomlevelchange", update);
	}, [controller]);
	async function adjust(action: "increaseZoomLevel" | "decreaseZoomLevel" | "resetZoomLevel") {
		working(true);
		try {
			await controller[action]();
			set(controller.zoomLevel);
		} catch {
			notify("無法調整共用分頁，請在該分頁中縮放或允許瀏覽器控制。");
		} finally {
			working(false);
		}
	}
	return (
		<div className="tab-zoom">
			<span>為所有人縮放分頁</span>
			<Icon label="為所有人縮小分頁" disabled={busy} onClick={() => void adjust("decreaseZoomLevel")}>
				<SymbolIcon name="remove" />
			</Icon>
			<button aria-label="還原分頁縮放" disabled={busy} onClick={() => void adjust("resetZoomLevel")}>
				{level ? level + "%" : "重設"}
			</button>
			<Icon label="為所有人放大分頁" disabled={busy} onClick={() => void adjust("increaseZoomLevel")}>
				<SymbolIcon name="add" />
			</Icon>
		</div>
	);
}

export function PresentControls({ d, settings, notify, published }: { d: Devices; settings: () => void; notify: (text: string) => void; published: boolean }) {
	const [open, show] = useState(false);
	const container = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const tab = d.capture.screen?.displaySurface === "browser";
	useEffect(() => {
		if (!open) return;
		const outside = (e: Event) => {
			if (!container.current?.contains(e.target as Node)) show(false);
		};
		window.addEventListener("pointerdown", outside);
		window.addEventListener("focusin", outside);
		return () => {
			window.removeEventListener("pointerdown", outside);
			window.removeEventListener("focusin", outside);
		};
	}, [open]);
	const { screenAudio } = d.tracks;
	const message = published ? (tab ? "你正在分享分頁" : "你正在分享螢幕畫面") : "正在準備分享…";
	return (
		<div
			className="present-controls"
			ref={container}
			onKeyDown={e => {
				if (e.key === "Escape" && open) {
					e.stopPropagation();
					show(false);
					trigger.current?.focus();
				}
			}}
		>
			<SymbolIcon name="present_to_all" />
			<span role="status">{message}</span>
			{screenAudio && (
				<Icon label={d.tabMuted ? "開啟分頁音訊" : "關閉分頁音訊"} onClick={d.toggleTabAudio}>
					<SymbolIcon name={d.tabMuted ? "volume_off" : "volume_up"} />
				</Icon>
			)}
			<button aria-expanded={open} title="分享選項" aria-label="分享選項" ref={trigger} onClick={() => show(!open)}>
				<SymbolIcon name="more_vert" />
			</button>
			{open && (
				<div className="present-options" role="group" aria-label="分享選項">
					<button
						disabled={d.picking}
						onClick={() => {
							show(false);
							void d.present();
						}}
					>
						<SymbolIcon name="screen_share" />
						改為分享其他畫面
					</button>
					<button
						onClick={() => {
							show(false);
							settings();
						}}
					>
						<SymbolIcon name="settings" />
						調整分享畫質
					</button>
					{tab && !screenAudio && <p>如要分享分頁音訊，請重新選取分頁並開啟音訊。</p>}
					{d.controller && <TabZoom controller={d.controller} notify={notify} />}
				</div>
			)}
			<button className="present-stop" onClick={() => d.stop("screen")} aria-label="停止分享畫面">
				停止分享
			</button>
		</div>
	);
}

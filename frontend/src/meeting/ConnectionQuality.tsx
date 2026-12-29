import { useEffect, useEffectEvent, useState } from "react";
import "./connection.css";
import { Modal, SymbolIcon } from "./Elements";
import { measureNetwork } from "./network";
import type { Conference } from "./useConference";

type Snapshot = ReturnType<typeof measureNetwork>;
type Props = { stats: Conference["stats"]; close: () => void; settings: () => void };

function speed(kbps?: number) {
	if (kbps === undefined) return "—";
	return kbps >= 1000 ? (kbps / 1000).toFixed(2) + " Mbps" : Math.round(kbps) + " kbps";
}

function Picture({ icon, label, video, idle = "無新畫面" }: { icon: string; label: string; video: Snapshot["camera"]; idle?: string }) {
	return (
		<div>
			<dt>
				<SymbolIcon name={icon} />
				{label}
			</dt>
			<dd>
				{video ? (
					<>
						{video.width} × {video.height} · {video.fps} fps
						{video.limit && <small>{video.limit === "cpu" ? "受限於處理器效能" : "受限於可用頻寬"}</small>}
					</>
				) : (
					idle
				)}
			</dd>
		</div>
	);
}

export function ConnectionQuality({ stats, close, settings }: Props) {
	const read = useEffectEvent(stats);
	const [sample, setSample] = useState<Snapshot>();
	const [status, setStatus] = useState("正在測量連線品質…");
	useEffect(() => {
		let active = true;
		let timer: number;
		let previous: Awaited<ReturnType<typeof stats>> | undefined;
		async function tick() {
			try {
				const next = await read();
				if (!active) return;
				setSample(next[0] && previous?.[0] ? measureNetwork(previous, next) : undefined);
				setStatus(next[0] ? "正在測量連線品質…" : "正在等候影音連線…");
				previous = next;
			} catch {
				if (!active) return;
				previous = undefined;
				setSample(undefined);
				setStatus("暫時無法讀取連線資訊，正在重試…");
			}
			timer = window.setTimeout(tick, 1000);
		}
		void tick();
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, []);
	return (
		<Modal title="連線品質" close={close}>
			<div className="connection-quality">
				{sample ? (
					<>
						<dl>
							<Picture icon="videocam" label="攝影機傳送" video={sample.camera} />
							<Picture icon="present_to_all" label="螢幕分享" video={sample.screen} idle={sample.sharing ? "無新畫面" : "未分享"} />
							<Picture icon="video_camera_front" label="接收影像" video={sample.received} />
						</dl>
						<hr />
						<dl>
							<div>
								<dt>傳送速率</dt>
								<dd>{speed(sample.up)}</dd>
							</div>
							<div>
								<dt>接收速率</dt>
								<dd>{speed(sample.down)}</dd>
							</div>
							<div>
								<dt>接收封包遺失率</dt>
								<dd>{sample.loss === undefined ? "—" : sample.loss.toFixed(1) + "%"}</dd>
							</div>
							<div>
								<dt>往返時間</dt>
								<dd>{sample.rtt === undefined ? "—" : sample.rtt + " ms"}</dd>
							</div>
						</dl>
						<p>每秒更新。多路影像顯示最高解析度，往返時間取最長值。靜止畫面可能暫時沒有新影格。</p>
					</>
				) : (
					<p role="status">{status}</p>
				)}
				<button
					className="primary"
					onClick={() => {
						close();
						settings();
					}}
				>
					調整畫質
				</button>
			</div>
		</Modal>
	);
}

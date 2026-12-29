import { Volume2 } from "lucide-react";
import { CaptionSettings } from "./CaptionStyle";
import { Blur, DeviceSelect, Level, Media, Modal, SymbolIcon } from "./Elements";
import "./settings.css";
import type { useCaptionStyle } from "./useCaptionStyle";
import type { Devices } from "./useDevices";
import type { useSounds } from "./useSounds";

const pages = [
	["audio", "mic", "音訊"],
	["video", "videocam", "視訊"],
	["general", "tune", "一般"],
	["captions", "closed_caption", "字幕"]
] as const;

export type SettingsPage = (typeof pages)[number][0];

function AudioSettings({ d, test }: { d: Devices; test: () => void }) {
	const canSuppress = !!navigator.mediaDevices?.getSupportedConstraints?.().noiseSuppression;
	return (
		<>
			<div className="row">
				麥克風
				{d.tracks.audio ? <Level track={d.tracks.audio} /> : <small>{d.errors.audio || "麥克風已關閉"}</small>}
			</div>
			<DeviceSelect kind="audio" d={d} />
			<div className="row">
				喇叭
				<button className="speaker-test" onClick={test}>
					<Volume2 size={18} />
					測試喇叭
				</button>
			</div>
			<DeviceSelect kind="speaker" d={d} />
			<hr />
			<label className="row">
				降噪功能
				<input type="checkbox" role="switch" disabled={!canSuppress} checked={canSuppress && d.quality.noise} onChange={e => d.setQuality({ noise: e.target.checked })} />
			</label>
			<p>{canSuppress ? "減少打字聲等背景噪音。" : "這個瀏覽器不支援調整降噪功能。"}</p>
		</>
	);
}

function Resolution({ d, direction }: { d: Devices; direction: "send" | "receive" }) {
	const send = direction === "send";
	function choose(value: string) {
		const height = Number(value);
		const resolution = height === 1080 || height === 720 || height === 360 ? height : "auto";
		if (send) d.setQuality({ send: resolution });
		else d.setQuality({ receive: height === 0 ? 0 : resolution });
	}
	return (
		<label className="row quality-choice">
			{send ? "傳送解析度" : "接收解析度"}
			<select value={d.quality[direction]} onChange={e => choose(e.target.value)}>
				<option value="auto">自動</option>
				<option value="1080">Full HD (1080p)</option>
				<option value="720">高畫質 (720p)</option>
				<option value="360">標準畫質 (360p)</option>
				{!send && <option value="0">只聽音訊</option>}
			</select>
		</label>
	);
}

function VideoSettings({ d }: { d: Devices }) {
	const { video, screen } = d.capture;
	return (
		<>
			<div className="camera-settings">
				<div>
					<div className="row">攝影機</div>
					<DeviceSelect kind="video" d={d} />
					<div className="row">
						背景模糊 <Blur d={d} />
					</div>
				</div>
				<div className="camera-sample">
					{d.camera ? (
						<Media track={d.camera} mirror />
					) : (
						<>
							<SymbolIcon name="videocam_off" />
							{d.errors.video || (d.tracks.video ? "正在套用效果…" : "攝影機已關閉")}
						</>
					)}
					{video?.width && video.height && (
						<small>
							擷取 {video.width} × {video.height}
						</small>
					)}
				</div>
			</div>
			<hr />
			<Resolution d={d} direction="send" />
			<Resolution d={d} direction="receive" />
			<p>{d.quality.receive === 0 ? "只接收其他人的音訊。你的攝影機仍可傳送影像。" : "選項為畫質上限，實際解析度依來源、網路和裝置調整。"}</p>
			<hr />
			<label className="row quality-choice">
				螢幕分享畫質
				<select value={d.quality.presentation} onChange={e => d.setQuality({ presentation: e.target.value === "motion" ? "motion" : "detail" })}>
					<option value="detail">文字清晰優先</option>
					<option value="motion">影片流暢優先</option>
				</select>
			</label>
			<p>{screen?.width && screen.height ? `分享畫面擷取尺寸為 ${screen.width} × ${screen.height}。` : "分享簡報時，建議選擇「文字清晰優先」。"}</p>
		</>
	);
}

type Props = {
	page: SettingsPage;
	navigate: (page: SettingsPage) => void;
	close: () => void;
	d: Devices;
	sounds: ReturnType<typeof useSounds>;
	preferences: ReturnType<typeof useCaptionStyle>;
	notice: string;
	captions?: boolean;
	setCaptions: (enabled: boolean) => void;
};

export function Settings({ page, navigate, close, d, sounds, preferences, notice, captions, setCaptions }: Props) {
	return (
		<Modal title="設定" close={close}>
			<div className="meet-settings">
				<nav aria-label="設定類別">
					{pages.map(([key, icon, label]) => (
						<button key={key} aria-pressed={page === key} onClick={() => navigate(key)}>
							<SymbolIcon name={icon} />
							{label}
						</button>
					))}
				</nav>
				<div className="settings-page" key={page}>
					{notice && <p role="alert">{notice}</p>}
					{page === "video" && <VideoSettings d={d} />}
					{page === "audio" && <AudioSettings d={d} test={sounds.test} />}
					{page === "general" && (
						<>
							<label className="row">
								通知音效
								<input type="checkbox" role="switch" checked={sounds.enabled} onChange={e => sounds.toggle(e.target.checked)} />
							</label>
							<label className="row">
								收到表情符號回應時播放音效
								<input type="checkbox" role="switch" disabled={!sounds.enabled} checked={sounds.enabled && sounds.reactions} onChange={e => sounds.toggleReactions(e.target.checked)} />
							</label>
						</>
					)}
					{page === "captions" && (
						<>
							{captions !== undefined && (
								<label className="row">
									開啟後，有人發言時就會顯示字幕
									<input type="checkbox" role="switch" checked={captions} onChange={e => setCaptions(e.target.checked)} />
								</label>
							)}
							<p>中文（繁體） · 會議語音由 OmniObserve 伺服器辨識。即時字幕只有你看得到。</p>
							<CaptionSettings preferences={preferences} />
						</>
					)}
				</div>
			</div>
		</Modal>
	);
}

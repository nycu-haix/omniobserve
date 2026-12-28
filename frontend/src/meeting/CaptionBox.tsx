import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import "./captions.css";
import { Avatar, Icon, SymbolIcon } from "./Elements";
import { clock, transcriptText, type Phrase, type Transcript } from "./transcript";

export function Phrases({ lines, partial, self, style }: { lines: Phrase[]; partial?: Phrase; self: string; style?: CSSProperties }) {
	const scroll = useRef<HTMLDivElement>(null);
	const [back, lookBack] = useState(false);
	useLayoutEffect(() => {
		const el = scroll.current;
		if (el && !back) el.scrollTop = el.scrollHeight;
	}, [lines, partial, back, style]);
	function phrase(item: Phrase) {
		const name = item.speaker?.name || "會議音訊";
		return (
			<div className="spoken" key={item.id}>
				{item.speaker ? <Avatar name={name} /> : <SymbolIcon name="graphic_eq" />}
				<div>
					<strong>{item.speaker?.id === self ? "你" : name}</strong> <time>{clock(item.at)}</time>
					<p>
						<span style={style}>{item.text}</span>
					</p>
				</div>
			</div>
		);
	}
	return (
		<div className="spoken-history">
			<div
				className="spoken-log"
				tabIndex={0}
				aria-label={style ? "字幕" : "逐字稿"}
				role="log"
				ref={scroll}
				onScroll={event => {
					const el = event.currentTarget;
					lookBack(el.scrollHeight - el.scrollTop - el.clientHeight > 12);
				}}
			>
				<div>
					{lines.map(phrase)}
					{partial && phrase(partial)}
				</div>
			</div>
			{back && (
				<button className="go-live" onClick={() => lookBack(false)}>
					<SymbolIcon name="arrow_downward" />
					回到最新
				</button>
			)}
		</div>
	);
}

export function CaptionBox({ lines, partial, style, self, settings }: { lines: Phrase[]; partial?: Phrase; style: CSSProperties; self: string; settings: () => void }) {
	return (
		<section className="caption" aria-label="即時字幕">
			<div className="caption-head">
				<span>
					<SymbolIcon name="closed_caption" />
					即時字幕
				</span>
				<span>
					<SymbolIcon name="language" />
					中文（繁體）
				</span>
				<Icon label="開啟字幕設定" onClick={settings}>
					<SymbolIcon name="settings" />
				</Icon>
			</div>
			<Phrases {...{ lines, partial, self, style }} />
		</section>
	);
}

function download(file: Transcript, index: number) {
	const blob = new Blob(["\ufeff", transcriptText(file)], { type: "text/plain;charset=utf-8" });
	const a = document.createElement("a");
	a.href = URL.createObjectURL(blob);
	a.download = "Omni Meet 逐字稿 " + new Date(file.started).toISOString().replaceAll(":", "-") + " " + index + ".txt";
	a.click();
	window.setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export function Downloads({ files }: { files: Transcript[] }) {
	if (!files.length) return null;
	return (
		<section className="transcripts" aria-label="會議逐字稿">
			<h3>會議逐字稿</h3>
			{files.map((file, i) => (
				<button className="action" key={file.started} onClick={() => download(file, i + 1)}>
					<SymbolIcon name="download" />
					下載逐字稿 {i + 1} · {clock(file.started)}
					{file.interrupted ? "（中斷）" : ""}
				</button>
			))}
			<p>檔案只在這個分頁。重整或關閉前請先下載。</p>
		</section>
	);
}

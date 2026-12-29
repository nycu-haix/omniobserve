import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import "./captions.css";
import { Avatar, Icon, SymbolIcon } from "./Elements";
import { addPhrases, clock, transcriptText, type Phrase, type Transcript } from "./transcript";
import { findPhrases, stepMatch, type Highlights } from "./transcriptSearch";

type SpokenProps = {
	item: Phrase;
	self: string;
	style?: CSSProperties;
	draft: boolean;
	highlights?: Highlights;
	match?: number;
};

const Spoken = memo(function Spoken({ item, self, style, draft, highlights, match }: SpokenProps) {
	const name = item.speaker?.name || "會議音訊";
	return (
		<div className="spoken" data-interim={draft || undefined}>
			{item.speaker ? <Avatar name={name} /> : <SymbolIcon name="graphic_eq" />}
			<div>
				<strong>{item.speaker?.id === self ? "你" : name}</strong> <time>{clock(item.at)}</time>
				{draft && !style && <small>辨識中</small>}
				<p>
					<span style={style}>
						{highlights
							? highlights.parts.map((text, i) =>
									i % 2 ? (
										<mark key={i} aria-current={match === highlights.first + (i - 1) / 2}>
											{text}
										</mark>
									) : (
										text
									)
								)
							: item.text}
					</span>
				</p>
			</div>
		</div>
	);
});

type PhrasesProps = {
	lines: Phrase[];
	partial?: Phrase[];
	self: string;
	style?: CSSProperties;
	results?: ReturnType<typeof findPhrases>;
	match?: number;
	archive?: boolean;
};

export function Phrases({ lines, partial, self, style, results, match, archive }: PhrasesProps) {
	const scroll = useRef<HTMLDivElement>(null);
	const [back, lookBack] = useState(false);
	const found = !!results?.count;
	const term = results?.term;
	useLayoutEffect(() => {
		const el = scroll.current;
		if (!el || archive || back || found) return;
		function follow() {
			if (el) el.scrollTop = el.scrollHeight;
		}
		follow();
		// Keep the last line in view when caption size changes or the stage resizes.
		const observer = new ResizeObserver(follow);
		observer.observe(el);
		observer.observe(el.firstElementChild!);
		return () => observer.disconnect();
	}, [archive, back, found]);

	useLayoutEffect(() => {
		if (!found) return;
		scroll.current?.querySelector('mark[aria-current="true"]')?.scrollIntoView({ block: "center" });
	}, [term, match, found]);

	const rows = useMemo(() => (partial?.length ? addPhrases(lines, ...partial) : lines), [lines, partial]);
	return (
		<div className="spoken-history">
			<div
				className="spoken-log"
				tabIndex={0}
				aria-label={style ? "字幕" : "逐字稿"}
				role={archive ? "region" : "log"}
				ref={scroll}
				onScroll={event => {
					const el = event.currentTarget;
					lookBack(el.scrollHeight - el.scrollTop - el.clientHeight > 12);
				}}
			>
				<div>
					{rows.map(item => (
						<Spoken key={item.id} item={item} self={self} style={style} draft={!!partial?.includes(item)} highlights={results?.hits.get(item.id)} match={match} />
					))}
				</div>
			</div>
			{back && !found && !archive && (
				<button className="go-live" onClick={() => lookBack(false)}>
					<SymbolIcon name="arrow_downward" />
					回到最新
				</button>
			)}
		</div>
	);
}

export function CaptionBox({ lines, partial, style, self, settings }: { lines: Phrase[]; partial?: Phrase[]; style: CSSProperties; self: string; settings: () => void }) {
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

type ReaderProps = {
	self: string;
	file: Transcript;
	index: number;
	live: boolean;
	partial?: Phrase[];
	copy: (file: Transcript) => void;
};

export function TranscriptReader({ self, file, index, live, partial, copy }: ReaderProps) {
	const [query, setQuery] = useState("");
	const [match, select] = useState(0);
	const results = useMemo(() => findPhrases(file.lines, query), [file.lines, query]);
	const count = results?.count ?? 0;
	function step(direction: -1 | 1) {
		select(current => stepMatch(current, count, direction));
	}
	return (
		<>
			<div className="transcript-actions">
				<div className="phrase-search">
					{!query && <SymbolIcon name="search" />}
					<input
						type="search"
						autoComplete="off"
						spellCheck={false}
						maxLength={128}
						aria-label="搜尋逐字稿"
						placeholder={live ? "搜尋已定稿的發言" : "搜尋逐字稿"}
						value={query}
						onChange={e => {
							setQuery(e.target.value);
							select(0);
						}}
						onKeyDown={e => {
							if (e.key === "Escape" && query) {
								e.stopPropagation();
								if (!e.nativeEvent.isComposing) setQuery("");
							}
							if (e.key === "Enter" && !e.nativeEvent.isComposing) {
								e.preventDefault();
								step(e.shiftKey ? -1 : 1);
							}
						}}
					/>
				</div>
				<Icon label="複製全文" disabled={!file.lines.length} onClick={() => copy(file)}>
					<SymbolIcon name="content_copy" />
				</Icon>
				{!live && (
					<Icon label={"下載逐字稿 " + index} onClick={() => download(file, index)}>
						<SymbolIcon name="download" />
					</Icon>
				)}
			</div>
			{results && (
				<div className="phrase-results">
					<output>{count ? match + 1 + "/" + count : "找不到"}</output>
					<Icon label="上一筆" disabled={count < 2} onClick={() => step(-1)}>
						<SymbolIcon name="keyboard_arrow_up" />
					</Icon>
					<Icon label="下一筆" disabled={count < 2} onClick={() => step(1)}>
						<SymbolIcon name="keyboard_arrow_down" />
					</Icon>
				</div>
			)}
			{!file.lines.length && !partial?.length && <span className="awaiting-speech">等候發言中…</span>}
			<Phrases self={self} lines={file.lines} partial={partial} results={results} match={match} archive={!live} />
		</>
	);
}

import { Mic, MicOff, Radio } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "../../lib/utils";
import { tileBackground } from "./motion";

// One tile per person in the call, drawn from what Jitsi reports. Nobody sends a camera
// picture in this product; when Jitsi reports one, its own view is shown instead of the tiles.

export interface MeetTile {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isSpeaking: boolean;
	isMuted: boolean;
}

/** What the person at the keyboard is doing. A muted icon would wrongly say that whispers are not recorded. */
export type OwnVoiceState = "public" | "whisper" | "off";

function VoiceBars() {
	return (
		<span className="flex h-7 w-7 items-center justify-center gap-[3px] rounded-full bg-[#a8c7fa]" title="正在發言">
			<i className="meet-voice-bar" />
			<i className="meet-voice-bar" style={{ animationDelay: "-0.3s" }} />
			<i className="meet-voice-bar" style={{ animationDelay: "-0.6s" }} />
		</span>
	);
}

function TileBadge({ tile, ownVoice }: { tile: MeetTile; ownVoice: OwnVoiceState }) {
	if (tile.isSpeaking) return <VoiceBars />;
	const [Icon, label] = tile.isSelf
		? ownVoice === "whisper"
			? [Radio, "悄悄話"]
			: ownVoice === "public"
				? [Mic, "公開發言中"]
				: [MicOff, "麥克風沒有收音"]
		: tile.isMuted
			? [MicOff, "沒有公開發言"]
			: [Mic, "公開發言中"];
	return (
		<span className="grid h-7 w-7 place-items-center rounded-full bg-black/35 text-white" title={label}>
			<Icon className="h-4 w-4" aria-hidden="true" />
		</span>
	);
}

/** `strip` is the narrow column beside the task; `grid` fills the stage. */
export function MeetTiles({ tiles, layout, ownVoice }: { tiles: MeetTile[]; layout: "strip" | "grid"; ownVoice: OwnVoiceState }) {
	const count = tiles.length;
	const style = {
		"--cols": count <= 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4,
		"--cols-narrow": count <= 2 ? 1 : 2
	} as CSSProperties;
	return (
		<ul
			className={cn(
				"h-full min-h-0 gap-2 [container-type:size]",
				layout === "strip"
					? "flex flex-col justify-center"
					: "grid auto-rows-fr grid-cols-[repeat(var(--cols-narrow),minmax(0,1fr))] sm:grid-cols-[repeat(var(--cols),minmax(0,1fr))] sm:gap-3 rail:gap-1.5"
			)}
			style={style}
			aria-label="參與者畫面"
		>
			{tiles.map(tile => (
				<li
					key={tile.id}
					className={cn("relative min-h-0 overflow-hidden rounded-2xl [container-type:size] rail:rounded-xl", layout === "strip" && "max-h-[100cqw] min-h-12 flex-1")}
					style={{ background: tileBackground(tile.color), viewTransitionName: tile.isSelf ? "meet-self" : undefined }}
					data-tile={tile.isSelf ? "self" : tile.id}
					data-speaking={tile.isSpeaking ? "" : undefined}
				>
					<div className="absolute inset-0 grid place-items-center" aria-hidden="true">
						<div
							className="grid h-[clamp(1.75rem,40cqmin,7.5rem)] w-[clamp(1.75rem,40cqmin,7.5rem)] place-items-center rounded-full text-[clamp(0.875rem,18cqmin,3.25rem)] font-normal leading-none text-white"
							style={{ backgroundColor: tile.color }}
						>
							{tile.initial}
						</div>
					</div>
					{/* Speaker outline fades in and out instead of snapping. */}
					<div
						className={cn(
							"pointer-events-none absolute inset-0 rounded-[inherit] ring-[3px] ring-inset ring-[#a8c7fa] transition-opacity duration-200 forced-colors:[border:3px_solid_Highlight]",
							tile.isSpeaking ? "opacity-100" : "opacity-0"
						)}
					/>
					<p
						className={cn(
							"absolute flex min-w-0 text-sm font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]",
							layout === "strip" ? "bottom-1.5 left-2.5 right-2 text-[13px] leading-5" : "bottom-2.5 left-3.5 right-3 rail:bottom-1 rail:left-2 rail:text-[13px]"
						)}
					>
						<span className="truncate">{tile.name}</span>
						{tile.isSelf && <span className="shrink-0 font-normal">（你）</span>}
						{tile.isSpeaking && <span className="sr-only">，正在發言</span>}
					</p>
					<div className={cn("absolute", layout === "strip" ? "right-1.5 top-1.5" : "right-2.5 top-2.5 rail:right-1 rail:top-1")}>
						<TileBadge tile={tile} ownVoice={ownVoice} />
					</div>
				</li>
			))}
		</ul>
	);
}

export interface CaptionLine {
	id: string;
	speaker: string;
	initial: string;
	color: string;
	text: string;
}

/** The last public lines under the stage. The height is fixed, so a new line never moves the task above it. */
export function MeetCaptions({ lines, onOpen }: { lines: CaptionLine[]; onOpen: () => void }) {
	const newest = lines.at(-1);
	return (
		<div className="flex h-[3.75rem] items-end overflow-hidden px-1 pt-1.5 [@media(max-height:799px)]:h-8" data-testid="captions">
			{newest && (
				<button
					type="button"
					className="grid w-full min-w-0 gap-0.5 rounded-lg text-left hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#a8c7fa]"
					aria-label={`公開討論字幕，${lines.map(line => `${line.speaker}：${line.text}`).join("；")}。開啟逐字稿`}
					title="查看逐字稿"
					onClick={onOpen}
				>
					{lines.map(line => {
						const isNewest = line === newest;
						return (
							<span key={line.id} className={cn("flex min-w-0 items-start gap-2 px-1", isNewest ? "meet-caption-new" : "text-[#c4c7c5] [@media(max-height:799px)]:hidden")}>
								<span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs text-white" style={{ backgroundColor: line.color }} aria-hidden="true">
									{line.initial}
								</span>
								<span className="shrink-0 text-[13px] leading-6 text-[#c4c7c5]">{line.speaker}</span>
								<span className={cn(isNewest ? "line-clamp-2 text-lg leading-6 text-white [@media(max-height:799px)]:line-clamp-1" : "truncate text-[15px] leading-6")}>{line.text}</span>
							</span>
						);
					})}
				</button>
			)}
		</div>
	);
}

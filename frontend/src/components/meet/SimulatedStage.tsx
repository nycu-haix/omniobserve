import { MicOff } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "../../lib/utils";
import { tileBackground } from "./motion";

// Stand-in for the video grid when there is no Jitsi: one tile per scripted participant.
// Only the person at the keyboard can have real video (their own camera, never sent anywhere).

export interface SimulatedTile {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isSpeaking: boolean;
	isMuted: boolean;
	hasRaisedHand?: boolean;
	/** Live camera stream for this tile; absent means camera off. */
	stream?: MediaStream | null;
}

export interface CaptionLine {
	id: string;
	speaker: string;
	initial: string;
	color: string;
	text: string;
}

export interface FloatingReaction {
	id: string;
	emoji: string;
	name: string;
	/** Horizontal offset in px so simultaneous reactions do not overlap. */
	offset: number;
}

interface SimulatedStageProps {
	tiles: SimulatedTile[];
	/** Most recent lines, oldest first; `undefined` hides the caption strip (captions off). */
	captions?: CaptionLine[];
	reactions?: FloatingReaction[];
	/** 0..1 loudness of whoever is speaking, when real audio is playing; otherwise the bars idle-animate. */
	level?: number | null;
}

export function CameraVideo({ stream, className }: { stream: MediaStream; className?: string }) {
	const ref = useRef<HTMLVideoElement | null>(null);
	useEffect(() => {
		if (ref.current && ref.current.srcObject !== stream) {
			ref.current.srcObject = stream;
		}
	}, [stream]);
	return <video ref={ref} autoPlay muted playsInline className={cn("h-full w-full -scale-x-100 object-cover", className)} />;
}

export function VoiceBars({ level }: { level?: number | null }) {
	const live = typeof level === "number";
	const bar = (gain: number, delay: string) => (
		<i className="meet-voice-bar" data-live={live ? "" : undefined} style={live ? ({ "--level": level, "--gain": gain } as CSSProperties) : { animationDelay: delay }} />
	);
	return (
		<span className="flex h-7 w-7 items-center justify-center gap-[3px] rounded-full bg-[#a8c7fa]" title="正在發言">
			{bar(7, "0s")}
			{bar(12, "-0.3s")}
			{bar(7, "-0.6s")}
		</span>
	);
}

export function SimulatedStage({ tiles, captions, reactions = [], level }: SimulatedStageProps) {
	const visibleCaptions = captions?.slice(-2) ?? [];
	const newest = visibleCaptions.at(-1);

	return (
		<div className="relative flex h-full flex-col">
			<div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-3">
				{tiles.map(tile => (
					<div
						key={tile.id}
						className="relative grid place-items-center overflow-hidden rounded-2xl"
						style={{ background: tileBackground(tile.color), viewTransitionName: tile.isSelf ? "meet-self" : undefined }}
						data-testid={`tile-${tile.id}`}
						data-speaking={tile.isSpeaking ? "" : undefined}
					>
						<div className="grid h-[88px] w-[88px] place-items-center rounded-full text-[40px] font-normal text-white" style={{ backgroundColor: tile.color }} aria-hidden="true">
							{tile.initial}
						</div>
						<div className={cn("absolute inset-0 transition-opacity duration-300 ease-[cubic-bezier(0.2,0,0,1)]", tile.stream ? "opacity-100" : "opacity-0")}>
							{tile.stream && <CameraVideo stream={tile.stream} />}
						</div>
						{/* Speaker outline fades in and out instead of snapping. */}
						<div
							className={cn(
								"pointer-events-none absolute inset-0 rounded-2xl ring-[3px] ring-inset ring-[#a8c7fa] transition-opacity duration-200 ease-[cubic-bezier(0.2,0,0,1)]",
								tile.isSpeaking ? "opacity-100" : "opacity-0"
							)}
						/>
						<div className="absolute bottom-3 left-4 flex items-center gap-2 text-sm font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
							{tile.hasRaisedHand && (
								<span className="meet-pop-in grid h-7 w-7 place-items-center rounded-full bg-[#e3e3e3] text-base [text-shadow:none]" aria-label="已舉手" data-testid="raised-hand">
									✋
								</span>
							)}
							<span>{tile.name}</span>
							{tile.isSelf && <span className="-ml-1 font-normal">（你）</span>}
						</div>
						<div className="absolute right-3 top-3">
							{tile.isSpeaking ? (
								<span className="meet-pop-in block">
									<VoiceBars level={level} />
								</span>
							) : (
								tile.isMuted && (
									<span className="meet-pop-in grid h-7 w-7 place-items-center rounded-full bg-black/35 text-white" title="麥克風已靜音">
										<MicOff className="h-4 w-4" />
									</span>
								)
							)}
						</div>
					</div>
				))}
			</div>
			{captions !== undefined && (
				<div className="flex h-[108px] shrink-0 flex-col justify-end overflow-hidden px-2 pb-2" aria-live="polite" data-testid="captions">
					<div className="space-y-1.5" style={{ maxWidth: "min(760px, calc(100% - 384px))" }} key={newest?.id ?? "empty"}>
						{visibleCaptions.map(line => {
							const isNewest = line.id === newest?.id;
							return (
								<div key={line.id} className={cn("flex items-start gap-3", isNewest ? "meet-caption-new" : "meet-caption-old")}>
									<span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] text-white" style={{ backgroundColor: line.color }} aria-hidden="true">
										{line.initial}
									</span>
									<div className="min-w-0">
										<p className="text-xs leading-4 text-[#c4c7c5]">{line.speaker}</p>
										<p className={cn("text-[20px] leading-[1.3] text-white", isNewest ? "line-clamp-2" : "truncate")}>{line.text}</p>
									</div>
								</div>
							);
						})}
					</div>
				</div>
			)}
			<div className="pointer-events-none absolute bottom-[120px] left-6 z-10" aria-hidden="true">
				{reactions.map(reaction => (
					<div
						key={reaction.id}
						className="meet-reaction absolute bottom-0 flex flex-col items-center"
						style={{ left: reaction.offset, "--drift": `${(reaction.offset % 24) - 12}px` } as CSSProperties}
					>
						<span className="text-[40px] leading-none">{reaction.emoji}</span>
						<span className="mt-1 whitespace-nowrap rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white">{reaction.name}</span>
					</div>
				))}
			</div>
		</div>
	);
}

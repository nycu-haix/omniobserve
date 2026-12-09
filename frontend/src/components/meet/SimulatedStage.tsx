import { MicOff, VideoOff } from "lucide-react";
import { cn } from "../../lib/utils";

// Stand-in for the video grid when there is no Jitsi: one tile per scripted participant.

export interface SimulatedTile {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isSpeaking: boolean;
	isMuted: boolean;
	isCameraOff: boolean;
}

interface SimulatedStageProps {
	tiles: SimulatedTile[];
	caption?: { speaker: string; text: string } | null;
}

export function SimulatedStage({ tiles, caption }: SimulatedStageProps) {
	return (
		<div className="flex h-full flex-col gap-2">
			<div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-3">
				{tiles.map(tile => (
					<div
						key={tile.id}
						className={cn("relative grid place-items-center overflow-hidden rounded-xl bg-[#24262c] ring-inset transition-shadow duration-200", tile.isSpeaking ? "ring-[3px] ring-sky-400" : "ring-0")}
						style={tile.isCameraOff ? undefined : { backgroundImage: `radial-gradient(120% 90% at 50% 20%, ${tile.color}55 0%, #24262c 70%)` }}
					>
						<div className="grid h-24 w-24 place-items-center rounded-full text-4xl font-medium text-white shadow-lg" style={{ backgroundColor: tile.color }} aria-hidden="true">
							{tile.initial}
						</div>
						<div className="absolute bottom-3 left-3 flex items-center gap-2 rounded-md bg-black/45 px-2.5 py-1 text-sm">
							<span>{tile.name}</span>
							{tile.isSelf && <span className="text-zinc-300">（你）</span>}
						</div>
						<div className="absolute right-3 top-3 flex items-center gap-1.5">
							{tile.isCameraOff && (
								<span className="grid h-7 w-7 place-items-center rounded-full bg-black/45 text-zinc-200" title="鏡頭已關閉">
									<VideoOff className="h-3.5 w-3.5" />
								</span>
							)}
							{tile.isSpeaking ? (
								<span className="flex h-7 w-7 items-center justify-center gap-[3px] rounded-full bg-sky-500" title="正在發言">
									<i className="meet-voice-bar" />
									<i className="meet-voice-bar [animation-delay:-0.3s]" />
									<i className="meet-voice-bar [animation-delay:-0.6s]" />
								</span>
							) : (
								tile.isMuted && (
									<span className="grid h-7 w-7 place-items-center rounded-full bg-black/45 text-zinc-200" title="麥克風已靜音">
										<MicOff className="h-3.5 w-3.5" />
									</span>
								)
							)}
						</div>
					</div>
				))}
			</div>
			<div className="flex h-14 shrink-0 items-center justify-center px-6" aria-live="polite">
				{caption && (
					<p className="max-w-[820px] truncate rounded-lg bg-black/60 px-4 py-2 text-[17px] leading-snug">
						<span className="mr-2 text-sky-300">{caption.speaker}</span>
						{caption.text}
					</p>
				)}
			</div>
		</div>
	);
}

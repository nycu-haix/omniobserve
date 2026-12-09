import { MicOff } from "lucide-react";
import { cn } from "../../lib/utils";

// Stand-in for the video grid when there is no Jitsi: one camera-off tile per scripted participant.

export interface SimulatedTile {
	id: string;
	name: string;
	initial: string;
	color: string;
	isSelf: boolean;
	isSpeaking: boolean;
	isMuted: boolean;
	hasRaisedHand?: boolean;
}

interface SimulatedStageProps {
	tiles: SimulatedTile[];
	/** `undefined` hides the caption strip entirely (captions turned off). */
	caption?: { speaker: string; initial: string; color: string; text: string } | null;
}

export function SimulatedStage({ tiles, caption }: SimulatedStageProps) {
	return (
		<div className="flex h-full flex-col">
			<div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-3">
				{tiles.map(tile => (
					<div
						key={tile.id}
						className={cn("relative grid place-items-center overflow-hidden rounded-2xl ring-inset transition-shadow duration-150", tile.isSpeaking ? "ring-[3px] ring-[#a8c7fa]" : "ring-0")}
						style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${tile.color} 46%, #0c0c0d) 0%, color-mix(in srgb, ${tile.color} 26%, #0c0c0d) 100%)` }}
					>
						<div className="grid h-[88px] w-[88px] place-items-center rounded-full text-[40px] font-normal text-white" style={{ backgroundColor: tile.color }} aria-hidden="true">
							{tile.initial}
						</div>
						<div className="absolute bottom-3 left-4 flex items-center gap-1.5 text-sm font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
							{tile.hasRaisedHand && <span aria-label="已舉手">✋</span>}
							<span>{tile.name}</span>
							{tile.isSelf && <span className="font-normal">（你）</span>}
						</div>
						<div className="absolute right-3 top-3">
							{tile.isSpeaking ? (
								<span className="flex h-7 w-7 items-center justify-center gap-[3px] rounded-full bg-[#a8c7fa]" title="正在發言">
									<i className="meet-voice-bar" />
									<i className="meet-voice-bar [animation-delay:-0.3s]" />
									<i className="meet-voice-bar [animation-delay:-0.6s]" />
								</span>
							) : (
								tile.isMuted && (
									<span className="grid h-7 w-7 place-items-center rounded-full bg-black/35 text-white" title="麥克風已靜音">
										<MicOff className="h-4 w-4" />
									</span>
								)
							)}
						</div>
					</div>
				))}
			</div>
			{caption !== undefined && (
				<div className="h-[92px] shrink-0 px-2 pt-3" aria-live="polite">
					{caption && (
						<div className="flex items-start gap-3" style={{ maxWidth: "min(760px, calc(100% - 364px))" }}>
							<span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm text-white" style={{ backgroundColor: caption.color }} aria-hidden="true">
								{caption.initial}
							</span>
							<div className="min-w-0">
								<p className="text-sm text-[#c4c7c5]">{caption.speaker}</p>
								<p className="line-clamp-2 text-[21px] leading-[1.35] text-white">{caption.text}</p>
							</div>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

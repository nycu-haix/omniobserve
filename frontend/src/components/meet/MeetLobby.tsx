import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { tileBackground } from "./motion";
import { CameraVideo } from "./SimulatedStage";

// The screens around the meeting: the pre-join lobby and the "you left" page.

export interface LobbyPerson {
	id: string;
	name: string;
	initial: string;
	color: string;
	role?: string;
}

interface MeetLobbyProps {
	productName: string;
	meetingTitle: string;
	/** Who you can join as. Real meetings pass one person; the demo passes all four. */
	people: LobbyPerson[];
	selfId: string;
	onSelfChange: (personId: string) => void;
	isMuted: boolean;
	isCameraOff: boolean;
	onToggleMic: () => void;
	onToggleCamera: () => void;
	stream?: MediaStream | null;
	cameraError?: string | null;
	onJoin: () => void;
	footnote?: ReactNode;
}

function Wordmark({ name }: { name: string }) {
	return <span className="text-[22px] font-medium tracking-tight text-[#444746]">{name}</span>;
}

function listNames(names: string[]) {
	if (names.length <= 1) {
		return names.join("");
	}
	return `${names.slice(0, -1).join("、")}和${names.at(-1)}`;
}

export function MeetLobby({ productName, meetingTitle, people, selfId, onSelfChange, isMuted, isCameraOff, onToggleMic, onToggleCamera, stream, cameraError, onJoin, footnote }: MeetLobbyProps) {
	const self = people.find(person => person.id === selfId) ?? people[0];
	const others = people.filter(person => person.id !== self.id);
	const deviceButton = (isOff: boolean, onClick: () => void, OnIcon: typeof Mic, OffIcon: typeof Mic, label: string, testId: string) => (
		<button
			type="button"
			onClick={onClick}
			aria-label={label}
			aria-pressed={!isOff}
			title={label}
			data-testid={testId}
			className={cn(
				"meet-press grid h-14 w-14 place-items-center rounded-full border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
				isOff ? "border-transparent bg-[#ea4335] text-white hover:bg-[#ee5a4d]" : "border-white bg-transparent text-white hover:bg-white/15"
			)}
		>
			<span className="meet-icon-swap grid" key={String(isOff)}>
				{isOff ? <OffIcon className="h-6 w-6" strokeWidth={1.8} /> : <OnIcon className="h-6 w-6" strokeWidth={1.8} />}
			</span>
		</button>
	);

	return (
		<div className="meet-root flex min-h-dvh flex-col bg-white text-[#1f1f1f]" data-testid="lobby">
			<header className="flex h-16 shrink-0 items-center justify-between px-6">
				<Wordmark name={productName} />
				{footnote && <span className="rounded-full bg-[#f0f4f9] px-3 py-1 text-xs text-[#444746]">{footnote}</span>}
			</header>
			<div className="flex flex-1 flex-wrap items-center justify-center gap-x-16 gap-y-8 px-6 pb-16">
				<div className="w-full max-w-[740px]">
					<div
						className="relative aspect-video overflow-hidden rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.3)]"
						style={{ background: tileBackground(self.color), viewTransitionName: "meet-self" }}
						data-testid="lobby-preview"
					>
						<div className="absolute inset-0 grid place-items-center">
							<div className="meet-pop-in grid h-[120px] w-[120px] place-items-center rounded-full text-[56px] text-white" style={{ backgroundColor: self.color }} key={self.id} aria-hidden="true">
								{self.initial}
							</div>
						</div>
						<div className={cn("absolute inset-0 transition-opacity duration-300 ease-[cubic-bezier(0.2,0,0,1)]", stream ? "opacity-100" : "opacity-0")}>
							{stream && <CameraVideo stream={stream} />}
						</div>
						<p className="absolute left-4 top-4 text-sm font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">{self.name}</p>
						{isCameraOff && !stream && <p className="absolute inset-x-0 top-[72%] text-center text-lg text-white">攝影機已關閉</p>}
						<div className="absolute inset-x-0 bottom-4 flex justify-center gap-6">
							{deviceButton(isMuted, onToggleMic, Mic, MicOff, isMuted ? "開啟麥克風" : "關閉麥克風", "lobby-mic")}
							{deviceButton(isCameraOff, onToggleCamera, Video, VideoOff, isCameraOff ? "開啟攝影機" : "關閉攝影機", "lobby-camera")}
						</div>
					</div>
					{cameraError && <p className="mt-2 text-center text-xs text-[#b3261e]">{cameraError}</p>}
				</div>

				<div className="w-full max-w-[380px] text-center">
					<h1 className="text-[28px] font-normal leading-9">準備好加入了嗎？</h1>
					<p className="mt-1 text-base text-[#444746]">{meetingTitle}</p>
					<div className="mt-5 flex justify-center -space-x-1.5">
						{others.map(person => (
							<span key={person.id} className="grid h-8 w-8 place-items-center rounded-full text-sm text-white ring-2 ring-white" style={{ backgroundColor: person.color }} aria-hidden="true">
								{person.initial}
							</span>
						))}
					</div>
					<p className="mt-2 text-sm text-[#444746]" data-testid="lobby-in-call">
						已有 {others.length} 人在會議中：{listNames(others.map(person => person.name))}
					</p>

					{people.length > 1 && (
						<fieldset className="mt-7 text-left">
							<legend className="mb-2 w-full text-center text-xs text-[#5f6368]">以誰的身分加入</legend>
							<div className="grid grid-cols-2 gap-2">
								{people.map(person => {
									const isSelected = person.id === self.id;
									return (
										<label
											key={person.id}
											className={cn(
												"meet-press flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#0b57d0]",
												isSelected ? "border-[#0b57d0] bg-[#e8f0fe]" : "border-[#c4c7c5] hover:bg-black/[0.04]"
											)}
										>
											<input type="radio" name="join-as" className="sr-only" checked={isSelected} onChange={() => onSelfChange(person.id)} data-testid={`join-as-${person.id}`} />
											<span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm text-white" style={{ backgroundColor: person.color }} aria-hidden="true">
												{person.initial}
											</span>
											<span className="min-w-0">
												<span className="block text-sm font-medium leading-5">{person.name}</span>
												{person.role && <span className="block truncate text-[11px] leading-4 text-[#5f6368]">{person.role}</span>}
											</span>
										</label>
									);
								})}
							</div>
						</fieldset>
					)}

					<button
						type="button"
						onClick={onJoin}
						data-testid="join-now"
						className="meet-press mt-7 h-14 rounded-full bg-[#0b57d0] px-10 text-base font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] hover:bg-[#0a4fc0] hover:shadow-[0_2px_6px_rgba(0,0,0,0.3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b57d0]"
					>
						立即加入
					</button>
				</div>
			</div>
		</div>
	);
}

interface MeetLeftProps {
	productName: string;
	onRejoin: () => void;
	onHome: () => void;
}

export function MeetLeft({ productName, onRejoin, onHome }: MeetLeftProps) {
	return (
		<div className="meet-root flex min-h-dvh flex-col bg-white text-[#1f1f1f]" data-testid="left-screen">
			<header className="flex h-16 shrink-0 items-center px-6">
				<Wordmark name={productName} />
			</header>
			<div className="meet-fade-in flex flex-1 flex-col items-center justify-center gap-8 px-6 pb-24 text-center">
				<h1 className="text-[36px] font-normal leading-[44px]">你已離開會議</h1>
				<div className="flex flex-wrap justify-center gap-3">
					<button
						type="button"
						onClick={onRejoin}
						data-testid="rejoin"
						className="meet-press h-10 rounded-full border border-[#747775] px-6 text-sm font-medium text-[#0b57d0] hover:bg-[#0b57d0]/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0b57d0]"
					>
						重新加入
					</button>
					<button
						type="button"
						onClick={onHome}
						data-testid="back-home"
						className="meet-press h-10 rounded-full bg-[#0b57d0] px-6 text-sm font-medium text-white hover:bg-[#0a4fc0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b57d0]"
					>
						返回主畫面
					</button>
				</div>
			</div>
		</div>
	);
}

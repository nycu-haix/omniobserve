import { Mic, Radio } from "lucide-react";
import { tileBackground } from "./motion";

// The screens around the meeting: the pre-join lobby and the "you left" page.

export interface LobbyPerson {
	name: string;
	initial: string;
	color: string;
}

interface MeetLobbyProps {
	productName: string;
	meetingTitle: string;
	/** The person this link belongs to. */
	self: LobbyPerson;
	/** How many others are in; `null` while that is not known. */
	othersInCall: number | null;
	onJoin: () => void;
}

function Wordmark({ name }: { name: string }) {
	return <span className="text-[22px] font-medium tracking-tight text-[#444746]">{name}</span>;
}

export function MeetLobby({ productName, meetingTitle, self, othersInCall, onJoin }: MeetLobbyProps) {
	return (
		<main className="meet-root meet-light flex min-h-dvh flex-col" data-testid="lobby">
			<header className="flex h-16 shrink-0 items-center px-6 max-sm:h-14 max-sm:px-4 short:h-10">
				<Wordmark name={productName} />
			</header>
			<div className="flex flex-1 flex-wrap items-center justify-center gap-x-16 gap-y-6 px-6 pb-16 max-sm:content-start max-sm:px-4 max-sm:pb-6 max-sm:pt-2 short:flex-nowrap short:gap-x-8 short:pb-4">
				<div className="w-full max-w-[740px] min-[2000px]:max-w-[960px] short:max-w-[20rem]">
					<div
						className="relative aspect-video overflow-hidden rounded-2xl shadow-[0_1px_3px_rgba(0,0,0,0.3)] [container-type:size]"
						style={{ background: tileBackground(self.color), viewTransitionName: "meet-self" }}
						data-testid="lobby-preview"
					>
						<div className="absolute inset-0 grid place-items-center" aria-hidden="true">
							<div
								className="grid h-[clamp(4rem,30cqh,10rem)] w-[clamp(4rem,30cqh,10rem)] place-items-center rounded-full text-[clamp(1.75rem,14cqh,4.5rem)] text-white"
								style={{ backgroundColor: self.color }}
							>
								{self.initial}
							</div>
						</div>
						<p className="absolute left-4 right-4 top-4 truncate text-sm font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">{self.name}</p>
					</div>
				</div>

				<div className="w-full max-w-[380px] text-center">
					<h1 className="text-[28px] font-normal leading-9 max-sm:text-2xl max-sm:leading-8 short:text-xl">準備好加入了嗎？</h1>
					<p className="mt-1 break-words text-base text-[#444746]">{meetingTitle}</p>
					<p className="mt-2 min-h-5 text-sm text-[#444746]" data-testid="lobby-in-call" role="status">
						{othersInCall === null ? "" : othersInCall === 0 ? "目前沒有其他人在會議中" : `已有 ${othersInCall} 人在會議中`}
					</p>
					<ul className="mx-auto mt-5 grid max-w-[20rem] gap-2 text-left text-sm leading-5 text-[#444746] max-sm:mt-3 short:mt-2">
						<li className="flex items-start gap-2.5">
							<Radio className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
							<span>加入後麥克風從「悄悄話」開始，瀏覽器詢問時請允許使用。</span>
						</li>
						<li className="flex items-start gap-2.5">
							<Mic className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
							<span>按「公開發言」，其他人才聽得到你。</span>
						</li>
					</ul>
					<button
						type="button"
						onClick={onJoin}
						data-testid="join-now"
						className="meet-press mt-7 h-14 rounded-full bg-[#0b57d0] px-10 text-base font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.3)] hover:bg-[#0a4fc0] hover:shadow-[0_2px_6px_rgba(0,0,0,0.3)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b57d0] forced-colors:[border:1px_solid] max-sm:mt-5 max-sm:w-full short:mt-3 short:h-11"
					>
						立即加入
					</button>
				</div>
			</div>
		</main>
	);
}

interface MeetLeftProps {
	productName: string;
	onRejoin: () => void;
}

export function MeetLeft({ productName, onRejoin }: MeetLeftProps) {
	return (
		<main className="meet-root meet-light flex min-h-dvh flex-col" data-testid="left-screen">
			<header className="flex h-16 shrink-0 items-center px-6 max-sm:px-4">
				<Wordmark name={productName} />
			</header>
			<div className="meet-fade-in flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-24 text-center short:pb-6">
				{/* The page changed under the button that was pressed, so the focus moves to what happened. */}
				<h1 className="text-[36px] font-normal leading-[44px] outline-none max-sm:text-[28px] max-sm:leading-9" tabIndex={-1} ref={node => node?.focus()}>
					你已離開會議
				</h1>
				<p className="text-sm text-[#444746]">麥克風已關閉。你可以關掉這個分頁，或再加入一次。</p>
				<button
					type="button"
					onClick={onRejoin}
					data-testid="rejoin"
					className="meet-press h-10 rounded-full bg-[#0b57d0] px-6 text-sm font-medium text-white hover:bg-[#0a4fc0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b57d0] forced-colors:[border:1px_solid] touch:h-11"
				>
					重新加入
				</button>
			</div>
		</main>
	);
}

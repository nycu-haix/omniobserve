import { Bell, Clock3, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { feedback, statement } from "./logic";
import type { Idea, Incoming, Log, WorkspaceProps } from "./types";

const answers = [
	["hear", "我想聽"],
	["agree", "我也同意"],
	["offer", "我願意代提"],
	["pass", "先略過"]
] as const;
function useSeconds(expires: number, seconds: number) {
	const [now, tick] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => tick(Date.now()), 200);
		return () => clearInterval(timer);
	}, []);
	return Math.min(seconds, Math.ceil((expires - now) / 1000));
}
export function Countdown({ incoming, seconds }: { incoming: Incoming; seconds: number }) {
	const remaining = useSeconds(incoming.expires, seconds);
	return remaining > 0 ? (
		<>
			收到詢問 <b>{remaining}秒</b>
		</>
	) : (
		<>提示</>
	);
}
export function Invitation({ incoming, act, log, seconds, pair }: { incoming: Incoming; act: WorkspaceProps["act"]; log: Log; seconds: number; pair: boolean }) {
	const remaining = useSeconds(incoming.expires, seconds);
	if (remaining <= 0) return null;
	return (
		<div className="olab o-invitation" role="region" aria-label="收到詢問">
			<div className="o-inline">
				<Bell size={16} />
				<strong>{pair ? "對方的詢問" : incoming.direct ? "只問你" : "不具名詢問"}</strong>
				<span className="o-end o-caption">
					<Clock3 size={14} />
					{remaining} 秒
				</span>
			</div>
			<p>{incoming.text}</p>
			<small>{pair ? "兩人通話，對方會知道是你。" : incoming.direct ? "提問者能辨識你的回覆。" : "僅提問者看到統計。"}代提需自己開口。</small>
			<div className="o-answers">
				{answers.map(([answer, label]) => (
					<button
						key={answer}
						className="obtn"
						onClick={() => {
							if (act("reply", { id: incoming.id, answer })) log("回應試探", undefined, answer === "offer" ? label + " · " + incoming.text : label);
						}}
					>
						{label}
					</button>
				))}
			</div>
		</div>
	);
}

export function Poke({ room, idea, log, back, sent }: { sent: () => void; room: WorkspaceProps; idea: Idea; log: Log; back: () => void }) {
	const { others, speaker, lab, act } = room;
	const pair = others.length === 1;
	const [route, choose] = useState(pair ? "pick" : "quiet");
	const [target, pick] = useState(others[0]?.id ?? "");
	const [text, edit] = useState(`我想${statement(idea, lab.config.options)}，值得提出嗎？`);
	const talking = others.find(p => p.id === speaker);
	const recipients = others.filter(p => (route === "speaker" ? p.id === speaker : route === "quiet" ? p.id !== speaker : route === "pick" ? p.id === target : true));
	const busy = lab.sent.some(p => p.active);
	return (
		<div className="o-compose o-stack">
			<div className="o-inline">
				<strong>{pair ? "詢問對方" : "不具名詢問"}</strong>
				<span className="o-end o-caption">回覆時間 {lab.config.seconds} 秒</span>
			</div>
			<label>
				對方會看到的文字
				<textarea className="ofield" rows={2} value={text} maxLength={80} onChange={e => edit(e.target.value)} />
			</label>
			{talking && recipients.length > 0 && (route === "speaker" || pair) && (
				<button className="o-link" onClick={() => edit("可以先留一點時間，聽聽其他考量嗎？")}>
					改問能否留時間給其他人
				</button>
			)}
			{(!pair || route !== "pick" || !recipients.length) && (
				<>
					<label>
						詢問對象
						<select className="ofield" value={route} onChange={e => choose(e.target.value)}>
							<option value="quiet">目前沒在發言的人</option>
							<option value="speaker">目前發言者{talking ? " · " + talking.name : ""}</option>
							<option value="pick">指定一人</option>
							<option value="relay">逐一詢問，收到回應即停止</option>
						</select>
					</label>
					{route === "pick" && (
						<select aria-label="指定一人" className="ofield" value={target} onChange={e => pick(e.target.value)}>
							<option value="">選擇對象</option>
							{others.map(p => (
								<option key={p.id} value={p.id}>
									{p.name}
								</option>
							))}
						</select>
					)}
				</>
			)}
			<p className="o-caption">
				{busy
					? "請等上一次詢問結束。"
					: !recipients.length
						? "目前沒有符合條件的對象。"
						: pair
							? `只傳給「${others[0].name}」。兩人通話，對方會知道是你。`
							: route === "relay"
								? "略過或逾時就換下一人。小組中可能猜出身分。"
								: `預計送給 ${recipients.length} 人。小組成員可能從語境猜出身分。`}
			</p>
			<div className="o-inline">
				<button
					className="obtn solid"
					disabled={busy || !text.trim() || !recipients.length}
					onClick={() => {
						if (act("poke", { id: crypto.randomUUID(), text: text.trim(), route, speaker, target, option: idea.option, direction: idea.direction })) {
							log("匿名試探", idea.id);
							sent();
						}
					}}
				>
					<Send size={15} />
					送出詢問
				</button>
				<button className="obtn" onClick={back}>
					取消
				</button>
			</div>
		</div>
	);
}
function Waiting({ expires, seconds }: { expires: number; seconds: number }) {
	const remaining = useSeconds(expires, seconds);
	return <span role="timer">{remaining > 0 ? `本次剩 ${remaining} 秒` : "等候結果…"}</span>;
}
export function SentList({ lab }: { lab: WorkspaceProps["lab"] }) {
	const recent = lab.sent.at(-1);
	if (!recent) return null;
	return (
		<div className="o-stack o-sent">
			<div className="o-inline">
				<strong>我的詢問</strong>
				<span className="o-caption o-end">{recent.active && recent.expires ? <Waiting expires={recent.expires} seconds={lab.config.seconds} /> : recent.active ? "收集中" : "已結束"}</span>
			</div>
			<p>{recent.text}</p>
			<b role="status">{feedback(recent)}</b>
			{!recent.active && <small>想聽或代提不等於同意，未回覆也不代表反對。</small>}
			{lab.sent.length > 1 && (
				<details>
					<summary>先前的詢問 · {lab.sent.length - 1}</summary>
					{lab.sent
						.slice(0, -1)
						.reverse()
						.map(s => (
							<div key={s.id}>
								<p>{s.text}</p>
								<b>{feedback(s)}</b>
							</div>
						))}
				</details>
			)}
		</div>
	);
}

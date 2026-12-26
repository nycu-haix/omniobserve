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
export function Invitation({ incoming, act, log, seconds }: { incoming: Incoming; act: WorkspaceProps["act"]; log: Log; seconds: number }) {
	const [now, tick] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => tick(Date.now()), 200);
		return () => clearInterval(timer);
	}, []);
	const remaining = Math.ceil((incoming.expires - now) / 1000);
	if (remaining <= 0) return null;
	return (
		<div className="olab o-invitation" role="region" aria-label="收到匿名試探">
			<div className="o-inline">
				<Bell size={16} />
				<strong>有人想先問問你</strong>
				<span className="o-end o-caption">
					<Clock3 size={14} />
					{Math.min(seconds, remaining)} 秒
				</span>
			</div>
			<p>{incoming.text}</p>
			<div className="o-inline">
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
			<small>匿名回覆給對方。選「願意代提」可在個人回顧查看這則詢問，不會自動公開。略過不代表反對。</small>
		</div>
	);
}

export function Poke({ room, idea, log, back, sent }: { sent: () => void; room: WorkspaceProps; idea: Idea; log: Log; back: () => void }) {
	const { others, speaker, lab, act } = room;
	const [route, choose] = useState("quiet");
	const [target, pick] = useState(others[0]?.id ?? "");
	const [text, edit] = useState(`值得提出${statement(idea, lab.config.options)}的想法嗎？`);
	const talking = others.find(p => p.id === speaker);
	const recipients = others.filter(p => (route === "speaker" ? p.id === speaker : route === "quiet" ? p.id !== speaker : route === "pick" ? p.id === target : true));
	const busy = lab.sent.some(p => p.active);
	return (
		<div className="o-compose o-stack">
			<div className="o-inline">
				<strong>匿名試探</strong>
				<span className="o-end o-caption">每次 {lab.config.seconds} 秒</span>
			</div>
			<label>
				只有接收者看得到下方文字
				<textarea className="ofield" rows={2} value={text} maxLength={80} onChange={e => edit(e.target.value)} />
			</label>
			{talking && (
				<button
					className="o-link"
					onClick={() => {
						choose("speaker");
						edit("可以先留一點時間，聽聽其他考量嗎？");
					}}
				>
					改請發言者留時間給其他人
				</button>
			)}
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
			<p className="o-caption">
				{busy
					? "請等上一次試探結束。"
					: !recipients.length
						? "目前沒有符合條件的對象。"
						: route === "relay"
							? "優先詢問已釋出相近線索的成員，略過或逾時就換下一人。"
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
					送出試探
				</button>
				<button className="obtn" onClick={back}>
					取消
				</button>
			</div>
		</div>
	);
}
export function SentList({ lab }: { lab: WorkspaceProps["lab"] }) {
	return lab.sent.length ? (
		<div className="o-stack o-sent" aria-live="polite">
			<strong>我的試探</strong>
			{[...lab.sent].reverse().map(s => (
				<div key={s.id}>
					<p>{s.text}</p>
					<b>{feedback(s)}</b> <span className="o-caption">{s.active ? "收集中" : "已結束"}</span>
				</div>
			))}
			<small>想聽或願意代提不等於同意。未回覆也不代表反對。</small>
		</div>
	) : null;
}

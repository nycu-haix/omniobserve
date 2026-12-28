import {
	ChevronDown,
	ChevronRight,
	CircleHelp,
	Ellipsis,
	Hand,
	History,
	Lightbulb,
	LockKeyhole,
	Maximize2,
	MessageCircleQuestion,
	Mic,
	Minimize2,
	NotebookPen,
	Pin,
	Radio,
	Send,
	UsersRound,
	X
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import Canvas from "./Canvas";
import { basisLabels, directionLabels } from "./config";
import Decision from "./Decision";
import Dictation from "./Dictation";
import "./lab.css";
import { canShow, makeSignal, matchLabel, noteHint, recap, rehearsal, statement } from "./logic";
import { Invitation, Poke, SentList } from "./Poke";
import Review from "./Review";
import type { Act, Basis, Direction, Idea, LabEvent, Log, Signal, WorkspaceProps } from "./types";

function blank(option: number, direction: Idea["direction"] = ""): Idea {
	return { id: "", option, direction, basis: "other", text: "", worth: false, spoken: false, pin: false };
}
function useIdle(enabled: boolean) {
	const [idle, set] = useState(false);
	useEffect(() => {
		if (!enabled) return;
		let timer = 0;
		function postpone() {
			clearTimeout(timer);
			set(false);
			timer = window.setTimeout(() => set(true), 15000);
		}
		postpone();
		window.addEventListener("pointerdown", postpone);
		window.addEventListener("keydown", postpone);
		return () => {
			clearTimeout(timer);
			window.removeEventListener("pointerdown", postpone);
			window.removeEventListener("keydown", postpone);
		};
	}, [enabled]);
	return idle;
}

type Mode = "poke" | "say" | "reason" | "named" | "anonymous";
const modes = { poke: "匿名詢問", say: "發言小抄", reason: "預覽分享理由", named: "具名聊天", anonymous: "匿名聊天" };
function Outgoing({ mode, room, idea, log, back, sent }: { sent: () => void; mode: Mode; room: WorkspaceProps; idea: Idea; log: Log; back: () => void }) {
	const [text, edit] = useState(() => (mode === "reason" ? idea.text : rehearsal(idea, room.lab.config.options)));
	const recipients = room.lab.signals.find(s => s.id === idea.id)?.audience;
	const [audience] = useState(recipients);
	const stale = mode === "reason" && (!audience || audience !== recipients);
	const limit = mode === "reason" ? 160 : mode === "say" ? 1200 : 300;
	if (mode === "poke") return <Poke {...{ room, idea, log, back, sent }} />;
	const prompts = {
		say: "只給自己看的開場白。你可以編輯、舉手，再自己開麥克風說明。",
		reason: room.others.length === 1 ? "只傳給配對的對方。兩人通話，對方會知道是你。" : "只傳給已配對的人，不附姓名。請移除身分線索。",
		named: "所有會中成員將看到你的名字和以下文字。",
		anonymous: room.others.length === 1 ? "兩人通話，對方會知道是你。" : "所有會中成員將看到以下文字。內容仍可能透露你的身分。"
	};
	const send = () => {
		if (stale) return;
		if (mode === "say") {
			room.raise();
			log("舉手", idea.id);
			return;
		}
		if (mode === "named") {
			if (!room.chat) return;
			room.chat(text.trim());
		} else if (!room.act(mode, { id: idea.id, ...(mode === "reason" ? { audience } : {}), text: text.trim() })) return;
		log(mode === "reason" ? "分享理由" : mode === "named" ? "具名文字" : "匿名文字", idea.id);
		back();
	};
	return (
		<div className="o-compose o-stack">
			<strong>{modes[mode]}</strong>
			<p className="o-caption">{prompts[mode]}</p>
			{mode === "say" && (
				<div className="o-inline">
					<span className="o-caption">套用開場白</span>
					<button className="o-chip" onClick={() => edit(rehearsal(idea, room.lab.config.options))}>
						完整
					</button>
					<button className="o-chip" onClick={() => edit("我想" + statement(idea, room.lab.config.options) + "。")}>
						一句話
					</button>
					<button className="o-chip" onClick={() => edit("如果我們" + statement(idea, room.lab.config.options) + "，大家覺得如何？")}>
						用問句
					</button>
				</div>
			)}
			{stale && <small role="alert">配對對象已變動。請取消後重新確認。</small>}
			<textarea className="ofield" rows={4} aria-label={modes[mode] + "內容"} value={text} onChange={e => edit(e.target.value)} />
			{text.length > limit && (
				<small role="alert">
					請縮短至 {limit} 字以內，目前 {text.length} 字。
				</small>
			)}
			<div className="o-inline">
				{mode === "say" ? (
					<button className="obtn solid" disabled={room.hand} onClick={send}>
						<Hand size={16} />
						{room.hand ? "已舉手" : "舉手準備發言"}
					</button>
				) : (
					<button className="obtn solid" onClick={send} disabled={stale || !text.trim() || text.length > limit || (mode !== "reason" && !room.chat)}>
						<Send size={15} />
						確認送出
					</button>
				)}
				<button className="obtn" onClick={back}>
					{mode === "say" ? "收起" : "取消"}
				</button>
			</div>
		</div>
	);
}

function Consent({ signal, act, log, pair }: { pair: boolean; signal: Signal; act: Act; log: Log }) {
	const respond = (allow: boolean) => {
		if (act("release", { id: signal.id, token: signal.pending, allow })) {
			log(allow ? "允許釋出" : "保留", signal.id);
		}
	};
	return (
		<div className="o-match">
			<strong>要互看這次的比對結果嗎？</strong>
			<span>雙方允許後才顯示選項、方向和理由類別是否相近。不顯示姓名或原文。{pair && "兩人通話可辨識身分。"}</span>
			<div className="o-consent">
				<button className="obtn" onClick={() => respond(true)}>
					允許互看結果
				</button>
				<button className="obtn" onClick={() => respond(false)}>
					這次不要
				</button>
			</div>
		</div>
	);
}

const tabs = [
	["想法", NotebookPen],
	["提示", MessageCircleQuestion],
	["決策", UsersRound],
	["回顧", History]
] as const;

export default function Workspace(room: WorkspaceProps) {
	const { lab, open, close, act, seed, active = true } = room;
	const { config } = lab;
	const [tab, switchTab] = useState(0);
	const [wide, enlarge] = useState(false);
	const pair = room.others.length === 1;
	const comparison = config.cue === "ask" ? "雙方允許後才顯示結果。收到邀請就可能推知方向相近。" : "方向相同時，雙方會得知理由類別是否相近。";
	const [ideas, set] = useState<Idea[]>(() => (seed ? [seed] : []));
	const [expanded, expand] = useState(false);
	const [deleting, confirmDelete] = useState<string>();
	const [more, optionsFor] = useState<string>();
	const [currentDraft, write] = useState<Idea>();
	const draft = currentDraft ?? blank(lab.focus);
	const [events, record] = useState<LabEvent[]>([]);
	const [out, compose] = useState<{ mode: Mode; id: string } | null>(null);
	const [search, query] = useState("");
	const [canvas, layout] = useState(false);
	const [filter, select] = useState(-1);
	const [released, show] = useState<string[]>([]);
	const [later, defer] = useState<string[]>([]);
	const [ignored, ignore] = useState<string[]>([]);
	const [detail, inspect] = useState<string>();
	const [folded, fold] = useState<string[]>([]);
	const [notice, setNotice] = useState<string>();
	const [dictating, dictate] = useState(false);

	const idle = useIdle(config.delivery === "idle" && active);
	const [summary, display] = useState<ReturnType<typeof recap>>();
	const [replacement, replace] = useState<Idea>();
	const submitted = useRef(new Set<string>());
	const summarize = () => display(recap(lab, room.messages ?? [], Date.now()));
	const timedSummary = useEffectEvent(summarize);
	const body = useRef<HTMLDivElement>(null);
	const seen = useRef(new Set<string>());
	const log: Log = (type, idea, detail) => {
		if (type === "回應試探") setNotice("已回覆 · " + detail?.split(" · ")[0]);
		if (type === "保留") setNotice("這次不分享結果");
		if (type === "撤回這次允許") setNotice("已撤回這次允許");
		record(list => [...list.slice(-499), { at: Date.now(), type, idea, detail }]);
	};
	useEffect(() => {
		if (!notice) return;
		const timer = window.setTimeout(() => setNotice(undefined), 2600);
		return () => clearTimeout(timer);
	}, [notice]);
	const append = useEffectEvent(log);
	const focus = config.options[lab.focus];
	const received = useRef(new Set<string>());
	const matches = lab.signals.filter(s => s.matched && s.audience && released.includes(s.audience) && !ignored.includes(s.id) && ideas.some(i => i.id === s.id));
	const pending = lab.signals.filter(s => s.pending && ideas.some(i => i.id === s.id));
	const idx = pending[0]?.id ?? matches.find(s => !later.includes(s.id))?.id;
	const target = ideas.find(i => i.id === out?.id);
	const incoming = active && lab.inbox[0];
	const voice = tab === 0 && open && active && dictating;
	if (dictating && !voice) dictate(false);
	const lockMic = room.lockMic;
	useEffect(() => {
		if (!voice || !lockMic) return;
		lockMic(true);
		return () => lockMic(false);
	}, [voice, lockMic]);
	useEffect(() => {
		if (!active) return;
		const deliver = lab.signals.filter(s => canShow(lab, s, idle) && s.audience && !released.includes(s.audience));
		const available = lab.signals.flatMap(s => (s.audience ? [s.audience] : []));
		if (!deliver.length && released.every(id => available.includes(id))) return;
		const timer = window.setTimeout(() => {
			show(prev => [...new Set([...prev.filter(id => available.includes(id)), ...deliver.map(s => s.audience!)])]);
		}, 0);
		return () => clearTimeout(timer);
	}, [lab, idle, released, active]);
	useEffect(() => {
		if (!active || !open) return;
		const observer = new IntersectionObserver(entries => {
			for (const entry of entries) {
				if (!entry.isIntersecting || document.hidden) continue;
				const s = lab.signals.find(x => x.id === (entry.target as HTMLElement).dataset.cue);
				if (s?.audience && !seen.current.has(s.audience)) {
					seen.current.add(s.audience);
					append("看到相似提示", s.id, matchLabel(s));
				}
			}
		});
		body.current?.querySelectorAll("[data-cue]").forEach(element => observer.observe(element));
		return () => observer.disconnect();
	}, [open, active, lab.signals, tab, detail, released, ignored, later, folded, canvas, filter, search, out]);
	useEffect(() => {
		if (!active) return;
		const ids = new Set(lab.inbox.map(p => p.id));
		for (const id of ids) if (!received.current.has(id)) append("收到試探");
		received.current = ids;
	}, [active, lab.inbox]);
	useEffect(() => {
		if (!active || !open) return;
		const timer = window.setInterval(() => timedSummary(), 120000);
		return () => clearInterval(timer);
	}, [active, open]);
	function go(t: number) {
		dictate(false);
		switchTab(t);
		replace(undefined);
		compose(null);
		body.current?.scrollTo(0, 0);
	}
	function begin(next: Idea) {
		go(0);
		expand(true);
		optionsFor(undefined);
		layout(false);
		if (next.id && next.id === draft.id) return;
		if (draft.id || draft.text.trim() || draft.basis !== "other" || draft.direction || draft.option !== lab.focus) replace(next);
		else write(next);
	}
	function start(option: number, direction: Direction) {
		begin(blank(option, direction));
	}
	function submit(idea: Idea) {
		const tags = makeSignal(idea);
		if (!tags || !act("signal", tags)) return false;
		submitted.current.add(idea.id);
		return true;
	}
	function withdraw(id: string) {
		if (!submitted.current.has(id) && !lab.signals.some(s => s.id === id)) return true;
		if (!act("withdraw", { id })) return false;
		submitted.current.delete(id);
		log("撤回比對", id);
		return true;
	}
	function save(compare: boolean) {
		const idea = { ...draft, id: draft.id || crypto.randomUUID(), text: draft.text.trim() };
		if (compare && !submit(idea)) return;
		const prev = ideas.find(i => i.id === idea.id);
		if (!compare && prev && (prev.basis !== idea.basis || prev.option !== idea.option || prev.direction !== idea.direction) && !withdraw(idea.id)) return;
		if (draft.id) set(list => list.map(i => (i.id === idea.id ? idea : i)));
		else set(list => [idea, ...list]);
		log(draft.id ? "編輯想法" : "儲存想法", idea.id);
		if (compare) log("加入比對", idea.id);

		write(undefined);
		expand(false);
		replace(undefined);
		dictate(false);
		layout(false);
		query("");
		select(-1);
		body.current?.scrollTo(0, 0);
	}
	function change(id: string, patch: Partial<Idea>) {
		if (draft.id === id) write({ ...draft, ...patch });
		set(list => list.map(i => (i.id === id ? { ...i, ...patch } : i)));
	}
	function remove(i: Idea) {
		confirmDelete(undefined);
		if (!withdraw(i.id)) return;
		if (replacement?.id === i.id) replace(undefined);
		if (ideas.length <= 2) {
			select(-1);
			query("");
			layout(false);
		}
		if (draft.id === i.id) {
			write(undefined);
			expand(false);
			replace(undefined);
			dictate(false);
		}
		optionsFor(undefined);
		log("刪除想法", i.id);
		set(ideas.filter(x => x.id !== i.id));
	}
	function pick(i: Idea, mode: Mode) {
		if (mode === "say") log("準備發言", i.id);
		compose({ id: i.id, mode });
		body.current?.scrollTo(0, 0);
		dictate(false);
	}
	function edit(i: Idea) {
		begin(i);
	}
	function cue(s: Signal, inline = false) {
		return (
			<div className="o-match">
				{!inline && (
					<b data-cue={s.id}>
						<Lightbulb size={15} />
						{matchLabel(s)}
					</b>
				)}
				<p>
					{pair ? "對方" : "有人"}也想{statement(s, config.options)}。
				</p>
				<p className="o-caption">{pair ? "兩人通話可辨識身分。" : "只和配對的人分享。"}確認後才分享理由。</p>
				{s.reasons.map((r, n) => (
					<p key={n}>對方分享的理由 · {r}</p>
				))}
				<div className="o-actions">
					<button
						className="obtn"
						onClick={() => {
							pick(ideas.find(i => i.id === s.id)!, "reason");
						}}
					>
						分享前預覽
					</button>
					{later.includes(s.id) ? (
						<button className="obtn" onClick={() => defer(later.filter(i => i !== s.id))}>
							恢復提醒
						</button>
					) : (
						<button
							className="obtn"
							onClick={() => {
								defer([...later, s.id]);
								log("延後", s.id);
							}}
						>
							稍後再看
						</button>
					)}
					<button
						className="obtn"
						onClick={() => {
							ignore([...ignored, s.id]);
							log("略過", s.id);
						}}
					>
						略過
					</button>
				</div>
			</div>
		);
	}
	function grant({ signal, token }: { signal: Signal; token: string }, index: number, list: typeof grants) {
		return (
			<div className="o-match o-grant" key={token}>
				<strong>
					{statement(signal, config.options)}
					{list.length > 1 && " · 第 " + (index + 1) + " 筆"}
				</strong>
				<p>你已允許。雙方都允許才會顯示結果。</p>
				<button
					className="o-link"
					onClick={() => {
						if (act("revoke", { id: signal.id, token })) log("撤回這次允許", signal.id);
					}}
				>
					撤回這次允許
				</button>
			</div>
		);
	}
	function card(i: Idea) {
		const signal = lab.signals.find(s => s.id === i.id);
		const match = matches.find(s => s.id === i.id && !later.includes(i.id));
		const collapsed = folded.includes(i.id);

		const hint = noteHint(signal, match);
		const inspecting = detail === i.id && !!hint;
		return (
			<article key={i.id} className="o-card">
				<div className="o-inline">
					<button className="o-title" onClick={() => fold(collapsed ? folded.filter(id => id !== i.id) : [...folded, i.id])} aria-expanded={!collapsed}>
						<ChevronRight size={16} style={{ transform: collapsed ? "none" : "rotate(90deg)" }} />
						{statement(i, config.options)}
					</button>
					{i.pin && <Pin size={15} aria-label="已固定" />}
					{!collapsed && (
						<button
							className="o-icon o-end"
							aria-label="更多操作"
							title="更多操作"
							aria-expanded={more === i.id}
							onClick={() => {
								confirmDelete(undefined);
								optionsFor(more === i.id ? undefined : i.id);
							}}
						>
							<Ellipsis size={21} />
						</button>
					)}
				</div>
				{!collapsed && (
					<>
						{i.text && <p className="o-idea-text">{i.text}</p>}
						<small className="o-audience">
							<LockKeyhole size={13} />
							{signal ? "原文保密 · 僅比對選項、方向與理由類別" : "原文只有我看得到"}
							{i.spoken && " · 已說出"}
						</small>
						<div className="o-inline o-next">
							{hint && (
								<button className="o-hint" aria-expanded={inspecting} data-cue={!signal?.pending ? match?.id : undefined} onClick={() => inspect(inspecting ? undefined : i.id)}>
									<Lightbulb size={16} />
									{hint}
									{inspecting ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
								</button>
							)}
							{config.poke && room.others.length > 0 && (
								<button className="o-link o-ask" onClick={() => pick(i, "poke")}>
									<CircleHelp size={16} />
									{pair ? "詢問對方" : "不具名詢問"}
								</button>
							)}
							{config.cue !== "off" && room.others.length > 0 && !signal && draft.id !== i.id && (
								<button className="o-link" onClick={() => edit(i)}>
									比對這則想法
								</button>
							)}
						</div>
						{inspecting && signal && (
							<div className="o-inline-details">
								{signal.pending && <Consent signal={signal} act={act} log={log} pair={pair} />}
								{grants.filter(g => g.signal.id === i.id).map(grant)}
								{match && cue(match, !signal.pending)}
							</div>
						)}
						{more === i.id && (
							<div className="o-more o-stack">
								{i.basis !== "other" && <span className="o-caption">理由類別 · {basisLabels[i.basis]}</span>}
								<div className="o-inline">
									<button className="o-icon" aria-label="固定想法" aria-pressed={i.pin} onClick={() => change(i.id, { pin: !i.pin })}>
										<Pin size={16} />
									</button>
									<label className="o-check">
										<input type="checkbox" checked={i.worth} onChange={() => change(i.id, { worth: !i.worth })} />
										值得提出
									</label>
									<label className="o-check">
										<input
											type="checkbox"
											checked={i.spoken}
											onChange={() => {
												change(i.id, { spoken: !i.spoken });
												log(i.spoken ? "撤銷說出" : "本人已說出", i.id);
											}}
										/>
										我已親口說出
									</label>
									<button className="o-link" onClick={() => pick(i, "say")}>
										發言小抄
									</button>
									<button className="o-link o-end" onClick={() => edit(i)}>
										編輯
									</button>
									{signal && (
										<button
											className="o-link"
											onClick={() => {
												withdraw(i.id);
											}}
										>
											撤回比對
										</button>
									)}
									<button className="o-link" onClick={() => confirmDelete(i.id)}>
										刪除
									</button>
								</div>
								{deleting === i.id && (
									<div className="o-inline" role="alert">
										刪除這則想法？
										<button className="o-link" onClick={() => confirmDelete(undefined)}>
											取消
										</button>
										<button className="o-link" onClick={() => remove(i)}>
											確認刪除
										</button>
									</div>
								)}
								<details>
									<summary className="o-caption">想親口說嗎？{i.intent ? " · " + i.intent : "（選填）"}</summary>
									<div className="o-inline">
										{["想開口", "再想想", "想請人代提", "先保留"].map(intent => (
											<button
												className="o-chip"
												key={intent}
												aria-pressed={i.intent === intent}
												onClick={() => {
													const next = i.intent === intent ? undefined : intent;
													change(i.id, { intent: next });
													log("調整意願", i.id, next ?? "清除");
												}}
											>
												{intent}
											</button>
										))}
									</div>
								</details>
								{config.cue !== "off" && i.direction && !signal && draft.id !== i.id && (
									<div className="o-stack">
										<span className="o-caption">
											原文保密，只送選項、方向與理由類別。{comparison}
											{pair && "兩人通話可辨識身分。"}
										</span>
										<button
											className="obtn"
											onClick={() => {
												if (submit(i)) log("加入比對", i.id);
											}}
										>
											加入比對
										</button>
									</div>
								)}
								{room.chat && (
									<div className="o-inline">
										<span className="o-caption">傳給全體</span>
										<button className="o-link" onClick={() => pick(i, "named")}>
											具名聊天
										</button>
										{config.anonymous && (
											<button className="o-link" onClick={() => pick(i, "anonymous")}>
												匿名聊天
											</button>
										)}
									</div>
								)}
							</div>
						)}
					</>
				)}
			</article>
		);
	}
	const visible = ideas
		.filter(i => (filter === -1 || filter === i.option) && (i.text + statement(i, config.options)).toLowerCase().includes(search.toLowerCase()))
		.sort((a, b) => Number(b.pin) - Number(a.pin));
	const editingSignal = lab.signals.some(s => s.id === draft.id);
	const writing = tab === 0 && !out;
	const editor = writing && (expanded || voice || !!replacement);
	const hintTitle = config.cue === "off" ? "詢問" : config.poke ? "互動" : "提示";
	const purpose = config.cue === "ask" ? "顯示結果須雙方允許" : config.cue === "auto" ? "比對後自動提示" : config.poke ? "可主動詢問" : "不進行比對";
	const last = events.at(-1);
	const grants = lab.signals.flatMap(signal => (signal.grants ?? []).map(token => ({ signal, token })));
	const response =
		last?.type === "保留"
			? "這次不分享結果，其他比對不受影響。"
			: last?.type === "撤回這次允許"
				? "已撤回這次允許，其他比對不受影響。"
				: last?.type === "回應試探"
					? "已回覆 · " + last.detail?.split(" · ")[0]
					: last?.type === "分享理由"
						? "已送出分享理由。"
						: last?.type === "撤回比對"
							? "已撤回比對，私人筆記仍保留。"
							: undefined;
	const requests = incoming && (
		<div className="o-requests" data-long={lab.inbox.some(q => q.text.length > 18)}>
			{lab.inbox.map(incoming => (
				<Invitation pair={pair} key={incoming.id} incoming={incoming} seconds={config.seconds} act={act} log={log} />
			))}
		</div>
	);
	const onBoard: Act = (action, fields) => {
		const ok = act(action, fields);
		if (ok && action === "vote") log("送出投票");
		return ok;
	};
	return (
		<>
			{!open && requests}
			{active && !open && !lab.inbox.length && idx && (
				<button
					className="o-alert"
					onClick={() => {
						go(1);
						room.reveal();
					}}
				>
					<Lightbulb size={17} />
					{pending.length ? "有比對授權請求" : "有方向相同的想法"}
					<ChevronRight size={16} />
				</button>
			)}
			<aside className="olab o-work" data-wide={wide || editor || tab !== 0 || !!out} aria-label="討論支援" hidden={!open || !active}>
				<div className="o-work-head">
					<div className="o-inline">
						<strong>討論空間</strong>
						{!room.demo && writing && !editor && (
							<button className="o-icon o-size" aria-label={wide ? "縮小討論空間" : "放大討論空間"} aria-pressed={wide} onClick={() => enlarge(!wide)}>
								{wide ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
							</button>
						)}
						{!room.demo && (
							<button
								className="o-icon o-end"
								aria-label="關閉討論空間"
								onClick={() => {
									dictate(false);
									close();
								}}
							>
								<X size={19} />
							</button>
						)}
					</div>
					<nav aria-label="討論空間分頁">
						{tabs.map(([title, Glyph], n) =>
							n === 1 && config.cue === "off" && !config.poke ? null : (
								<button key={title} title={n === 1 && hintTitle === "互動" ? "提示與詢問" : undefined} aria-pressed={tab === n} onClick={() => go(n)}>
									{n === 1 && !config.poke ? <Lightbulb size={16} /> : <Glyph size={16} />}
									{n === 1 ? hintTitle : title}
									{n === 1 && idx && tab !== 1 && <i aria-hidden="true" />}
								</button>
							)
						)}
					</nav>
				</div>
				<span className="sr-only" role="status">
					{incoming ? "收到限時詢問，可直接選擇回覆。" : response}
				</span>

				<div ref={body} className="o-body" hidden={editor}>
					{out && target && <Outgoing key={out.mode + out.id} room={room} idea={target} mode={out.mode} log={log} back={() => compose(null)} sent={() => go(1)} />}
					<section hidden={tab !== 0 || !!out} className="o-stack">
						<div className="o-context">
							<span title={focus}>
								正在討論 <b>{focus}</b>
							</span>
							<button className="o-link" aria-expanded={!!summary} onClick={() => (summary ? display(undefined) : summarize())}>
								<History size={15} />
								{summary ? "收起回看" : "回看近 2 分鐘"}
							</button>
						</div>
						{!replacement && summary && (
							<div className="o-match">
								<strong>兩分鐘回看 · {summary.name}</strong>
								<p>{summary.board}</p>
								{!!summary.quotes.length && (
									<>
										<small>最近兩分鐘的公開聊天節錄</small>
										{summary.quotes.map((q, i) => (
											<p key={i}>「{q}」</p>
										))}
									</>
								)}
								<p>你想怎麼調整「{summary.name}」？</p>
								<div className="o-inline">
									{(["up", "down"] as const).map(dir => (
										<button
											key={dir}
											className="o-link"
											onClick={() => {
												display(undefined);
												start(summary.focus, dir);
											}}
										>
											{directionLabels[dir]}
										</button>
									))}
									<button className="o-link" onClick={() => display(undefined)}>
										略過
									</button>
								</div>
							</div>
						)}
						{ideas.length > 1 && (
							<div className="o-inline o-search">
								<input className="ofield" type="search" aria-label="搜尋想法" placeholder="搜尋想法" value={search} onChange={e => query(e.target.value)} />
								<select aria-label="篩選主題" className="ofield" value={filter} onChange={e => select(+e.target.value)}>
									<option value="-1">所有主題</option>
									{config.options.map((x, i) => (
										<option key={x} value={i}>
											{x}
										</option>
									))}
								</select>
								<button className="o-link" onClick={() => layout(!canvas)}>
									{canvas ? "清單" : "便條"}
								</button>
							</div>
						)}
						{!!lab.sent.length && (
							<button className="o-link" onClick={() => go(1)}>
								查看詢問回覆 <ChevronRight size={14} />
							</button>
						)}
						{canvas && ideas.length > 1 ? <Canvas ideas={visible} options={config.options} focus={id => edit(ideas.find(i => i.id === id)!)} /> : visible.map(card)}
						{!ideas.length && (
							<div className="o-start">
								<LockKeyhole size={21} />
								<strong>筆記只有你看得到</strong>
								<p>{room.demo ? "重設或重整後清除。" : "離開、斷線或重整後清除。"}</p>
							</div>
						)}
						{ideas.length > 1 && !visible.length && <p className="o-empty">找不到符合的想法。</p>}
					</section>
					<section hidden={tab !== 1 || !!out} className="o-stack">
						{config.cue !== "off" && config.delivery === "manual" && (
							<button
								className="obtn"
								onClick={() => {
									show(lab.signals.flatMap(s => (s.audience ? [s.audience] : [])));
								}}
							>
								查看目前相似提示
							</button>
						)}
						{pending.map(s => (
							<div className="o-stack" key={s.id}>
								<strong>{statement(s, config.options)}</strong>
								<Consent signal={s} act={act} log={log} pair={pair} />
							</div>
						))}
						<SentList lab={lab} />
						{matches.map(s => (
							<div key={s.id} className="o-stack">
								{cue(s)}
							</div>
						))}
						{grants.map(grant)}
						{response && <p className="o-caption">{response}</p>}
						{!response && !grants.length && !idx && !matches.length && !lab.sent.length && (
							<p className="o-empty">{config.cue === "off" ? "送出詢問後，可在這裡看回覆。" : "目前沒有提示。沒有提示不代表其他人反對。"}</p>
						)}
						{!!ignored.length && (
							<button className="o-link" onClick={() => ignore([])}>
								重新查看略過的提示
							</button>
						)}
					</section>
					<section hidden={tab !== 2 || !!out}>
						<Decision lab={lab} act={onBoard} host={room.host} onDraft={start} />
					</section>
					<section hidden={tab !== 3 || !!out}>
						<Review ideas={ideas} lab={lab} events={events} />
					</section>
				</div>
				{open && requests}
				{notice && !incoming && tab !== 1 && <div className="o-confirm">{notice}</div>}
				<div className="o-compose-area" hidden={!writing}>
					{replacement && (
						<div className="o-info o-stack" role="alert">
							目前有未儲存的草稿。要放棄草稿，改為編輯「{config.options[replacement.option]}」嗎？
							<div className="o-inline">
								<button className="obtn" onClick={() => replace(undefined)}>
									保留草稿
								</button>
								<button
									className="o-link"
									onClick={() => {
										write(ideas.find(i => i.id === replacement.id) ?? replacement);
										replace(undefined);
										dictate(false);
									}}
								>
									放棄並切換
								</button>
							</div>
						</div>
					)}
					<div className="o-draft o-stack" hidden={!!replacement}>
						{editor && (
							<div className="o-inline">
								<LockKeyhole size={16} />
								<strong>{draft.id ? "編輯私人想法" : voice ? "私人口述" : "整理私人想法"}</strong>
								<button
									className="o-link o-end"
									onClick={() => {
										expand(false);
										dictate(false);
									}}
								>
									收起
								</button>
							</div>
						)}
						<textarea
							aria-label="私人理由"
							maxLength={600}
							className="ofield"
							rows={editor ? 3 : 1}
							value={draft.text}
							onChange={e => write({ ...draft, text: e.target.value })}
							placeholder={draft.option === lab.focus && !editor ? "寫下私人想法…" : "記下「" + config.options[draft.option] + "」的想法…"}
							onKeyDown={e => {
								if (!e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey) && e.key === "Enter" && (draft.text.trim() || draft.direction) && !voice) {
									e.preventDefault();
									save(false);
								}
							}}
						/>
						<div className="o-inline o-editor-tools">
							{!expanded && (
								<button className="o-link" title={config.cue === "off" ? "調整私人想法的主題" : purpose} onClick={() => expand(true)}>
									<span>{draft.id ? "繼續編輯" : draft.direction || draft.option !== lab.focus ? statement(draft, config.options) : config.cue === "off" ? "選主題" : "設定比對"}</span>{" "}
									<ChevronDown size={15} />
								</button>
							)}
							{room.lockMic && room.asr && (
								<button
									className="o-link"
									aria-label={dictating ? "結束口述模式，維持會議靜音" : room.muted ? "口述筆記，會議維持靜音" : "先關閉會議麥克風，改用私人口述"}
									onClick={() => {
										dictate(!dictating);
									}}
								>
									<Mic size={15} />
									{dictating ? "結束口述，維持靜音" : room.muted ? "口述筆記" : "靜音並口述"}
								</button>
							)}
						</div>
						{voice && room.privateInput && room.asr && (
							<Dictation key={draft.id} identity={room.asr} epoch={lab.epoch} onText={extra => write(prev => ({ ...(prev ?? blank(lab.focus)), text: ((prev?.text ?? "") + extra).slice(0, 600) }))} />
						)}
						{expanded && (
							<>
								<div className="o-pair">
									<label>
										選項
										<select className="ofield" aria-label="我的選項" disabled={editingSignal} value={draft.option} onChange={e => write({ ...draft, option: +e.target.value })}>
											{config.options.map((option, i) => (
												<option key={i} value={i}>
													{option}
												</option>
											))}
										</select>
									</label>
									<label>
										方向
										<select
											className="ofield"
											aria-label="我的方向"
											disabled={editingSignal}
											value={draft.direction}
											onChange={e => write({ ...draft, direction: e.target.value as Idea["direction"] })}
										>
											<option value="">未選方向</option>
											{Object.entries(directionLabels).map(([k, v]) => (
												<option key={k} value={k}>
													{v}
												</option>
											))}
										</select>
									</label>
								</div>
								<div className="o-categories">
									理由類別
									<div className="o-inline" role="group" aria-label="理由類別">
										{Object.entries(basisLabels).map(([b, title]) => (
											<button key={b} className="o-chip" disabled={editingSignal} aria-pressed={draft.basis === b} onClick={() => write({ ...draft, basis: b as Basis })}>
												{title}
											</button>
										))}
									</div>
								</div>
								{config.cue !== "off" && (
									<p className="o-caption">
										{editingSignal
											? "若要改選項、方向或類別，請先撤回比對。"
											: (draft.direction ? "" : "請先選方向。") + "原文保密，只送選項、方向與理由類別。" + comparison + (pair ? "兩人通話可辨識身分。" : "")}
									</p>
								)}
							</>
						)}
						<div className="o-inline o-save">
							{editor && draft.id && (
								<button
									className="o-link"
									onClick={() => {
										write(undefined);
										expand(false);
										replace(undefined);
										dictate(false);
									}}
								>
									取消
								</button>
							)}
							{expanded && !editingSignal && config.cue !== "off" && (
								<button className="obtn" disabled={!draft.direction} onClick={() => save(true)}>
									<Radio size={15} />
									儲存並比對
								</button>
							)}
							<button className="obtn solid" title="只存於此分頁（⌘／Ctrl + Enter）" disabled={!draft.text.trim() && !draft.direction} onClick={() => save(false)}>
								<LockKeyhole size={15} />
								{draft.id ? "儲存修改" : "只存私人"}
							</button>
						</div>
					</div>
				</div>
			</aside>
		</>
	);
}

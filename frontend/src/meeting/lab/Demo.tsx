import {
	Activity,
	ArrowUpRight,
	BookOpen,
	Check,
	ChevronRight,
	CircleDot,
	Compass,
	Hand,
	Landmark,
	MessageCircleQuestion,
	MessagesSquare,
	Mic,
	Mountain,
	RotateCcw,
	Send,
	Settings2,
	Waves,
	X
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { example } from "./config";
import Configure from "./Configure";
import "./demo.css";
import { roles, useDemo } from "./useDemo";
import Workspace from "./Workspace";

const guide = [
	["回想最近一次討論", "當時要做什麼決定？有哪些人在場？彼此熟悉嗎？有沒有時間壓力或角色差異？"],
	["一個說出口或沒說的想法", "想法何時出現？哪些事影響你開口、傳訊息、先記下或略過？如果沒有想法，也可以跳過。"],
	["比較傳達方式", "對你而言，親口說明、具名文字、匿名或請別人帶出來，各有什麼差別？什麼情況你會希望被認出？"],
	["切換發送者與接收者", "你會想先得到哪些資訊？接到問題時，哪些情況願意回覆或幫忙？若知道有人想聽或也這樣想，做法會變嗎？"],
	["比對不同條件", "試試私人整理、相似提示、雙方授權與匿名詢問。哪些提示可能造成壓力或打斷討論？你希望自己控制什麼？"]
];
function Guide() {
	return (
		<div className="o-stack">
			<h2>訪談探查</h2>
			<p>先聽實際經驗，再展示不同原型。可跳題或停止，不需輸入真實姓名。本頁不錄音或儲存訪談答案。</p>
			{guide.map(([title, text], i) => (
				<article className="o-card" key={title}>
					<strong>
						{i + 1} · {title}
					</strong>
					<p>{text}</p>
				</article>
			))}
			<p className="o-caption">試玩只使用示意內容。個人回顧可在各角色的「回顧」分頁查看。</p>
		</div>
	);
}
function OptionArt({ i }: { i: number }) {
	const shapes = [Mountain, Landmark, Waves, CircleDot];
	const Shape = shapes[i % 4];
	return (
		<span className={"demo-art art" + (i % 4)}>
			<Shape size={24} strokeWidth={1.65} />
		</span>
	);
}
export default function Demo() {
	const { scene, send, notice, error, apply, warn, messages } = useDemo();
	const [current, choose] = useState(0);
	const [speaker, talk] = useState(2);
	const [modal, open] = useState<"config" | "guide" | "restart">();
	const [chat, type] = useState("");
	const [mobile, right] = useState(true);
	const dlg = useRef<HTMLDialogElement>(null);
	const bottom = useRef<HTMLDivElement>(null);
	useEffect(() => {
		document.title = "OmniObserve · 討論試驗室";
	}, []);
	useEffect(() => {
		if (modal) dlg.current?.showModal();
		else dlg.current?.close();
	}, [modal]);
	useEffect(() => {
		if (messages.length) bottom.current?.scrollIntoView({ block: "nearest" });
	}, [messages]);
	if (error || !scene)
		return (
			<main className="olab demo-wait">
				{error ? (
					<>
						<p>{error}</p>
						<button className="obtn solid" onClick={() => location.reload()}>
							重新開始
						</button>
					</>
				) : (
					<p>正在準備四人示意會議…</p>
				)}
			</main>
		);
	const { states, cards } = scene;
	const lab = states[current].lab!;
	const { options } = lab.config;
	const seeded = JSON.stringify(options) === JSON.stringify(example);
	const name = roles[current];
	const first = lab.order[0];
	const chatEntries = [...(seeded ? [{ name: "阿哲", text: "上次大家提到可以去健行。這週末要不要就這麼定了？", time: "示例" }] : []), ...messages];
	return (
		<main className="olab demo" data-mobile={mobile ? "right" : "left"}>
			<header className="demo-bar">
				<h1>
					<span className="demo-logo">
						<Activity size={21} />
					</span>
					OmniObserve
				</h1>
				<span className="demo-tag">四人試玩</span>
				<button className="o-icon demo-mobile-reset" aria-label="重設示意會議" onClick={() => open("restart")}>
					<RotateCcw size={16} />
				</button>
				<nav>
					<button aria-label="訪談提問" title="訪談提問" className="o-link" onClick={() => open("guide")}>
						<BookOpen size={16} />
						<span>訪談提問</span>
					</button>
					<button className="obtn" onClick={() => open("config")}>
						<Settings2 size={16} />
						實驗條件
					</button>
					<a href="/meet/setup" aria-label="開多人會議" title="開多人會議" className="obtn" target="_blank" rel="noopener noreferrer">
						<span>開多人會議</span>
						<ArrowUpRight size={15} />
					</a>
				</nav>
			</header>
			<div className="demo-frame">
				<section className="demo-roles">
					<div className="demo-role-title">
						<strong>切換視角</strong>
						<p>同一人操作四個模擬角色</p>
					</div>
					<div className="demo-rolebuttons">
						{roles.map((r, i) => {
							const p = states[i];
							const inbox = p.lab?.inbox.length;
							return (
								<button
									key={r}
									aria-pressed={current === i}
									aria-label={"切換到" + r}
									onClick={() => {
										choose(i);
										right(true);
										type("");
									}}
								>
									<span className={"demo-person art" + i}>{r[0]}</span>
									<span>
										<b>{r}</b>
										<small>{inbox ? "收到詢問" : i === speaker ? "正在發言" : i === 0 ? "主辦人" : "參與者"}</small>
									</span>
									{inbox ? <MessageCircleQuestion size={18} /> : p.people.find(x => x.id === p.id)?.hand ? <Hand size={15} /> : i === current ? <Check size={16} /> : null}
								</button>
							);
						})}
					</div>
					<div className="demo-tip">
						<Compass size={18} />
						<strong>怎麼試玩</strong>
						<p>記下一則想法，再切換角色查看彼此能看到的內容。</p>
						<p>這裡不啟用影音。請用示意資料，分頁內的角色可互相切換。</p>
					</div>
					<button className="o-link" onClick={() => open("restart")}>
						<RotateCcw size={15} />
						重新試玩
					</button>
				</section>
				<nav className="demo-switch">
					<button aria-pressed={!mobile} onClick={() => right(false)}>
						公開討論
					</button>
					<button aria-pressed={mobile} onClick={() => right(true)}>
						{name}的空間
					</button>
				</nav>
				<section className="demo-main">
					<div className="demo-heading">
						<div className="o-inline">
							<span className="demo-status">{lab.final ? "已定案" : "討論中"}</span>
							<span className="o-caption">公開看板 · {["選出一項", "優先排序", "分配 100 點"][["choose", "rank", "budget"].indexOf(lab.config.decision)]}</span>
						</div>
						<h2>{seeded ? "這個週末，社團去哪裡？" : "這一輪的共同決定"}</h2>
						<p>
							目前正在談「{options[lab.focus]}」。{lab.final ? "可由主辦人重新開放。" : "主辦人可在「決策」分頁切換焦點或定案。"}
						</p>
					</div>
					<div className="demo-options">
						{lab.order.map((option, index) => (
							<div key={option} className={option === lab.focus ? "current" : ""}>
								<OptionArt i={option} />
								<b>{options[option]}</b>
								<small>
									{lab.config.decision === "budget"
										? lab.budget[option] + " 點"
										: lab.config.decision === "rank"
											? "第 " + (index + 1) + " 順位"
											: option === first
												? lab.final
													? "決定"
													: "暫定"
												: "候選"}
								</small>
							</div>
						))}
					</div>
					<section className="demo-chat">
						<div className="o-inline">
							<MessagesSquare size={17} />
							<strong>公開討論</strong>
							<label className="o-end">
								<Mic size={14} />
								模擬發言
								<select aria-label="模擬發言者" value={speaker} onChange={e => talk(+e.target.value)}>
									<option value={-1}>無人</option>
									{roles.map((r, i) => (
										<option key={r} value={i}>
											{r}
										</option>
									))}
								</select>
							</label>
						</div>
						<div className="demo-log" role="log">
							{chatEntries.map((m, i) => (
								<article key={i}>
									<span className={"demo-person art" + roles.indexOf(m.name)}>{m.name[0]}</span>
									<div>
										<b>{m.name}</b>
										<small>{m.time}</small>
										<p>{m.text}</p>
									</div>
								</article>
							))}
							<div ref={bottom} />
						</div>
						<form
							onSubmit={e => {
								e.preventDefault();
								if (chat.trim() && send(current, "chat", { text: chat.trim() })) type("");
							}}
						>
							<input maxLength={500} value={chat} placeholder={"以" + name + "的身分傳送訊息"} aria-label="傳送公開訊息" onChange={e => type(e.target.value)} />
							<button className="o-icon" disabled={!chat.trim()} aria-label="送出公開訊息">
								<Send size={18} />
							</button>
						</form>
					</section>
				</section>
				<div className="demo-work">
					{states.map((p, i) => (
						<Workspace
							key={p.id + p.lab!.epoch}
							active={current === i}
							demo
							open
							reveal={() => right(true)}
							close={() => right(false)}
							lab={p.lab!}
							host={p.id === p.host}
							others={p.people.filter(x => x.id !== p.id)}
							speaker={states[speaker]?.id}
							seed={cards[i]}
							messages={messages}
							hand={!!p.people.find(x => x.id === p.id)?.hand}
							raise={() => send(i, "hand")}
							chat={text => send(i, "chat", { text })}
							act={(action, fields) => send(i, "lab", { action, epoch: p.lab!.epoch, ...fields })}
						/>
					))}
				</div>
			</div>
			{notice && (
				<button role="alert" className="o-alert" onClick={() => warn("")}>
					{notice}
					<X size={15} />
				</button>
			)}
			<dialog ref={dlg} className="demo-modal" onCancel={() => open(undefined)}>
				<div className="o-inline">
					<button className="o-icon o-end" aria-label="關閉" onClick={() => open(undefined)}>
						<X size={19} />
					</button>
				</div>
				{modal === "config" && (
					<Configure
						current={lab.config}
						demo
						apply={cfg => {
							apply(cfg);
							open(undefined);
						}}
					/>
				)}
				{modal === "guide" && <Guide />}
				{modal === "restart" && (
					<div className="o-stack">
						<h2>重新試玩？</h2>
						<p>四個角色的草稿、公開訊息與回顧都會清除。</p>
						<button className="obtn solid" onClick={() => location.reload()}>
							清除並重新開始
							<ChevronRight size={16} />
						</button>
					</div>
				)}
			</dialog>
		</main>
	);
}

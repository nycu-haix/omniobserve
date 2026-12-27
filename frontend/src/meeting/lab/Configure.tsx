import { ArrowUpRight, Check, FlaskConical, Radio } from "lucide-react";
import { useState } from "react";
import { defaults, optionsFrom, variants } from "./config";
import "./lab.css";
import type { LabConfig } from "./types";

export default function Configure({ current, apply, demo = false }: { current?: LabConfig; apply: (cfg: LabConfig | null) => void; demo?: boolean }) {
	const [cfg, edit] = useState(current ?? defaults);
	const [text, change] = useState(cfg.options.join("\n"));
	const options = optionsFrom(text);
	const [confirm, ask] = useState(false);
	function update(patch: Partial<LabConfig>) {
		edit({ ...cfg, ...patch });
		ask(false);
	}
	return (
		<section className="olab o-config">
			<div className="o-inline">
				<FlaskConical size={18} />
				<strong>討論支援原型</strong>
				<span className="o-caption">{current ? "已啟用" : "未啟用"}</span>
				{!demo && (
					<a className="o-link" href="/meet/lab" target="_blank" rel="noopener noreferrer">
						先試玩
						<ArrowUpRight size={14} />
					</a>
				)}
			</div>
			<div className="o-info">
				以示意選項試用。私人草稿只留在當前分頁。{!demo && "私人口述由 OmniObserve 伺服器辨識。"}送出比對的標籤、主動分享的文字與投票會在會議伺服器暫存。小組中仍可能猜出身分。
			</div>
			<div className="o-inline">
				{variants.map(([label, help, settings]) => (
					<button key={label} className="o-chip" title={help} aria-pressed={Object.entries(settings).every(([k, v]) => cfg[k as keyof LabConfig] === v)} onClick={() => update(settings)}>
						{label}
					</button>
				))}
			</div>
			<label>
				固定選項 <span className="o-caption">每行一個，2–8 個，每項最多 24 字</span>
				<textarea
					className="ofield"
					rows={4}
					value={text}
					onChange={e => {
						change(e.target.value);
						ask(false);
					}}
				/>
			</label>
			{!options && <div role="alert">請確認選項數量、長度，並移除重複項目。</div>}
			<div className="o-pair">
				<label>
					共同決策
					<select className="ofield" value={cfg.decision} onChange={e => update({ decision: e.target.value as LabConfig["decision"] })}>
						<option value="choose">選出一項</option>
						<option value="rank">優先排序</option>
						<option value="budget">分配 100 點</option>
					</select>
				</label>
				<label>
					相似提示
					<select className="ofield" value={cfg.cue} onChange={e => update({ cue: e.target.value as LabConfig["cue"] })}>
						<option value="off">關閉比對</option>
						<option value="auto">自動釋出</option>
						<option value="ask">雙方逐次授權</option>
					</select>
				</label>
				{cfg.cue !== "off" && (
					<label>
						查看時機
						<select className="ofield" value={cfg.delivery} onChange={e => update({ delivery: e.target.value as LabConfig["delivery"] })}>
							<option value="now">立即</option>
							<option value="topic">討論到該選項時</option>
							<option value="idle">停下操作 15 秒後</option>
							<option value="manual">自行查看</option>
						</select>
					</label>
				)}
				{cfg.poke && (
					<label>
						每次試探時間
						<select className="ofield" value={cfg.seconds} onChange={e => update({ seconds: e.target.value === "5" ? 5 : 10 })}>
							<option value="5">5 秒</option>
							<option value="10">10 秒</option>
						</select>
					</label>
				)}
			</div>
			<div className="o-inline">
				{(["poke", "poll", "anonymous"] as const).map((key, i) => (
					<label className="o-check" key={key}>
						<input type="checkbox" checked={cfg[key]} onChange={() => update({ [key]: !cfg[key] })} />
						{["匿名試探", "七點投票", "匿名聊天"][i]}
					</label>
				))}
			</div>
			{confirm && (
				<div className="o-info" role="alert">
					重新套用會清空所有人的原型草稿、比對、試探與決策。已傳送的聊天仍保留。
				</div>
			)}
			<div className="o-inline">
				<button
					className="obtn solid"
					disabled={!options}
					onClick={() => {
						if (current && !confirm) ask(true);
						else if (options) apply({ ...cfg, options });
					}}
				>
					{confirm ? <Check size={16} /> : <Radio size={16} />}
					{confirm ? "確認重設並套用" : "套用到這間會議"}
				</button>
				{confirm ? (
					<button className="obtn" onClick={() => ask(false)}>
						取消
					</button>
				) : (
					current &&
					!demo && (
						<button className="obtn" onClick={() => apply(null)}>
							停用並清除原型
						</button>
					)
				)}
			</div>
		</section>
	);
}

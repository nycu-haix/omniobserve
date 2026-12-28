import { ArrowUpRight, Check } from "lucide-react";
import { useState } from "react";
import { defaults, optionsFrom, variants } from "./config";
import "./configure.css";
import "./lab.css";
import type { LabConfig } from "./types";

function preset(cfg: LabConfig) {
	return variants.find(([, , settings]) => Object.entries(settings).every(([key, value]) => cfg[key as keyof LabConfig] === value));
}

export default function Configure({ current, apply, demo = false }: { current?: LabConfig; apply: (cfg: LabConfig | null) => void; demo?: boolean }) {
	const [cfg, edit] = useState(current ?? defaults);
	const [text, change] = useState(cfg.options.join("\n"));
	const options = optionsFrom(text);
	const [confirm, ask] = useState<"apply" | "disable">();
	const selected = preset(cfg);
	const applied = current && preset(current);
	function update(patch: Partial<LabConfig>) {
		edit({ ...cfg, ...patch });
		ask(undefined);
	}
	return (
		<section className="olab o-config">
			<div className="o-inline">
				<strong>實驗條件</strong>
				<span className="o-caption">{current ? "目前使用「" + (applied?.[0] ?? "自訂") + "」" : "尚未啟用"} · 套用後生效</span>
				{!demo && (
					<a className="o-link o-end" href="/meet/lab" target="_blank" rel="noopener noreferrer">
						先試玩
						<ArrowUpRight size={14} />
					</a>
				)}
			</div>
			<div className="o-presets" data-active={!!current} role="group" aria-label="選擇實驗條件">
				{variants.map(([label, help, settings]) => (
					<button key={label} className="o-chip" title={help} aria-pressed={label === selected?.[0]} onClick={() => update(settings)}>
						{label === applied?.[0] && <Check size={15} aria-hidden="true" />}
						{label}
					</button>
				))}
			</div>
			<span role="status">
				{selected && selected !== applied && (
					<b>
						{current ? "待套用" : "預選"}「{selected[0]}」
					</b>
				)}
				{selected?.[1] ?? "自訂條件，依下方進階設定套用。"}
			</span>
			<details>
				<summary>調整選項與進階設定</summary>
				<div className="o-stack">
					<label>
						固定選項 <span className="o-caption">每行一個，2–8 個，每項最多 24 字</span>
						<textarea
							className="ofield"
							aria-invalid={!options}
							rows={4}
							value={text}
							onChange={e => {
								change(e.target.value);
								ask(undefined);
							}}
						/>
					</label>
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
								{["主動詢問", "七點評分", "匿名聊天"][i]}
							</label>
						))}
					</div>
				</div>
			</details>
			{!options && <div role="alert">請在進階設定填入 2–8 個不重複的選項，每項最多 24 字。</div>}
			<small>私人草稿只留在本分頁。{!demo && "口述由伺服器辨識。"}伺服器暫存比對標籤、分享內容與投票，小組中仍可能猜出身分。</small>
			{confirm && (
				<div className="o-info" role="alert">
					{confirm === "apply" ? "重新套用" : "停用"}會清空所有人的草稿、比對、試探與決策。已傳送的聊天仍保留。
				</div>
			)}
			<div className="o-inline o-config-actions">
				{confirm ? (
					<button className="obtn" onClick={() => ask(undefined)}>
						取消
					</button>
				) : (
					current &&
					!demo && (
						<button className="o-link" onClick={() => ask("disable")}>
							停用並清除原型
						</button>
					)
				)}
				<button
					className="obtn solid"
					disabled={!options && confirm !== "disable"}
					onClick={() => {
						if (confirm === "disable") apply(null);
						else if (current && !confirm) ask("apply");
						else if (options) apply({ ...cfg, options });
					}}
				>
					{confirm === "disable" ? "確認停用並清除" : confirm ? "確認重設並套用" : "套用到這間會議"}
				</button>
			</div>
		</section>
	);
}

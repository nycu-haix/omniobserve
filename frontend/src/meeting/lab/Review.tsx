import { Download, LockKeyhole } from "lucide-react";
import { useState } from "react";
import "./review.css";
import { elapsed, prompts, reviewData, spokenSummary, type Reflection } from "./reviewLogic";
import type { Idea, Lab, LabEvent } from "./types";

export default function Review({ ideas, events, lab }: { ideas: Idea[]; events: LabEvent[]; lab: Lab }) {
	const [answers, setAnswers] = useState<Reflection>({});
	const { total, worth, spoken, ratio } = spokenSummary(ideas);
	function download() {
		const data = reviewData(ideas, events, lab.config, answers);
		const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = "omniobserve-review.json";
		anchor.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
	return (
		<section className="o-review" aria-label="個人回顧">
			<div className="or-overview">
				<div className="or-title">
					<LockKeyhole size={15} />
					我的發言回顧
				</div>
				{ratio === null ? (
					<p>{total ? "還沒有標為「值得提出」的想法，暫無比例。" : "尚未留下想法卡。沒有紀錄也可能只是沒時間記下來。"}</p>
				) : (
					<>
						<div>
							<strong>{Math.round(ratio * 100)}%</strong> {spoken} / {worth} 則由我說出
						</div>
						<p>你標為值得提出的想法中，還有 {worth - spoken} 則未標為已說出。</p>
					</>
				)}
				<p className="or-hint">依目前卡片的自我標記計算。舉手、留言和請人轉述都不會算成自己開口。</p>
			</div>
			<details open>
				<summary>操作紀錄 · {events.length}</summary>
				{events.length ? (
					<ol aria-label="從第一筆操作起算的秒數">
						{events.map((e, i) => {
							const index = ideas.findIndex(x => x.id === e.idea);
							return (
								<li key={i}>
									<span>+{elapsed(events, e)} 秒</span>
									<div>
										{e.type}
										{index >= 0 && <span> · {lab.config.options[ideas[index].option]}</span>}
										{e.detail && <div className="or-hint">{e.detail}</div>}
									</div>
								</li>
							);
						})}
					</ol>
				) : (
					<p className="or-hint">有操作後，這裡會從第一筆開始計時。</p>
				)}
			</details>
			<details>
				<summary>回想剛才的討論 · 選填</summary>
				{(Object.keys(prompts) as (keyof typeof prompts)[]).map(key => {
					const [question, options] = prompts[key];
					return (
						<label key={key}>
							{question}
							<select className="ofield" value={answers[key] ?? ""} onChange={e => setAnswers({ ...answers, [key]: e.target.value })}>
								<option value="">略過</option>
								{Object.entries(options).map(([code, label]) => (
									<option key={code} value={code}>
										{label}
									</option>
								))}
							</select>
						</label>
					);
				})}
				<button type="button" className="obtn" disabled={!Object.values(answers).some(Boolean)} onClick={() => setAnswers({})}>
					清除選填答案
				</button>
			</details>
			<p className="or-hint">回顧只留在此分頁。下載檔含實驗設定、統計、選填答案及操作代碼與相對秒數，不含姓名、選項文字或筆記。</p>
			<button type="button" className="obtn" onClick={download}>
				<Download size={16} />
				下載個人回顧 JSON
			</button>
		</section>
	);
}

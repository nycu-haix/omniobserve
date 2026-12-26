import { ArrowDown, ArrowUp, Check, Circle, CircleCheck, LockKeyhole, Users } from "lucide-react";
import { useState } from "react";
import "./decision.css";
import { budgetTotal, compareBoard, validBudget, type Board } from "./decisionModel";
import type { Act, Direction, Lab } from "./types";

type Props = { lab: Lab; host: boolean; act: Act; onDraft: (option: number, direction: Direction) => void };
const title = { choose: "首選", rank: "優先順序", budget: "點數分配" };

function Topic({ lab, host, act }: Omit<Props, "onDraft">) {
	const [next, pick] = useState(lab.focus);
	const options = lab.config.options;
	return (
		<div className="od-topic">
			<div className="od-line">
				<strong>討論焦點</strong>
				<span>{lab.final ? "已定案" : "討論中"}</span>
			</div>
			{host && !lab.final ? (
				<>
					<select className="ofield" aria-label="切換討論焦點" value={next} onChange={e => pick(Number(e.target.value))}>
						{options.map((label, i) => (
							<option key={i} value={i}>
								{label}
							</option>
						))}
					</select>
					{next === lab.focus ? (
						<p>切換焦點會同步給所有人{lab.poll ? "，並清空本題投票" : ""}。公開決策會保留。</p>
					) : (
						<>
							<p>
								目前仍在討論「{options[lab.focus]}」。{lab.poll && "切換後將清空本題評分與理由。"}
							</p>
							<div className="o-inline">
								<button className="obtn solid" onClick={() => act("board", { focus: next })}>
									確認切換
								</button>
								<button className="obtn" onClick={() => pick(lab.focus)}>
									取消
								</button>
							</div>
						</>
					)}
				</>
			) : (
				<b>{options[lab.focus]}</b>
			)}
		</div>
	);
}

function Options({ lab, board, edit, personal }: { lab: Lab; board: Board; edit?: (value: Board) => void; personal: boolean }) {
	const { decision, options } = lab.config;
	const { order, budget } = board;
	const ids = options.map((_, i) => i);
	function move(index: number, step: number) {
		const next = [...order];
		[next[index], next[index + step]] = [next[index + step], next[index]];
		edit?.({ ...board, order: next });
	}
	return (
		<>
			<ul className="od-list">
				{(decision === "rank" ? order : ids).map((id, i) => {
					const label = options[id];
					const chosen = order[0] === id;
					return (
						<li key={id}>
							{decision === "choose" && !edit ? (
								<div className="od-pick" data-chosen={chosen}>
									{chosen ? <CircleCheck size={19} /> : <Circle size={19} />}
									{label}
									{chosen && <small>{lab.final ? "定案" : "暫定"}</small>}
								</div>
							) : decision === "choose" ? (
								<button className="od-pick" type="button" aria-pressed={chosen} onClick={() => edit?.({ ...board, order: [id, ...ids.filter(x => x !== id)] })}>
									{chosen ? <CircleCheck size={19} /> : <Circle size={19} />}
									{label}
									{personal && lab.order[0] === id && <small>公開首選</small>}
								</button>
							) : (
								<>
									{decision === "rank" && <span className="od-number">{i + 1}</span>}
									<div className="od-label">
										{label}
										{personal && <small>公開{decision === "rank" ? "第 " + (lab.order.indexOf(id) + 1) + " 名" : " " + lab.budget[id] + " 點"}</small>}
									</div>
									{decision === "rank" && edit && (
										<div className="od-arrows">
											<button disabled={!i} aria-label={"上移 " + label} onClick={() => move(i, -1)}>
												<ArrowUp size={16} />
											</button>
											<button disabled={i === order.length - 1} aria-label={"下移 " + label} onClick={() => move(i, 1)}>
												<ArrowDown size={16} />
											</button>
										</div>
									)}
									{decision === "budget" &&
										(edit ? (
											<label className="od-points">
												<input
													type="number"
													aria-label={label + " 點數"}
													min={0}
													max={100}
													step={1}
													value={Number.isNaN(budget[id]) ? "" : budget[id]}
													onFocus={e => e.target.select()}
													onChange={e => edit({ ...board, budget: budget.map((n, j) => (j === id ? e.target.valueAsNumber : n)) })}
												/>{" "}
												點
											</label>
										) : (
											<strong>{budget[id]} 點</strong>
										))}
								</>
							)}
						</li>
					);
				})}
			</ul>
			{decision === "budget" && edit && (
				<p role="status">
					{validBudget(budget) ? "已分配 100 點" : budget.some(n => !Number.isInteger(n) || n < 0) ? "每項請填入 0 到 100 的整數。" : "已分配 " + budgetTotal(budget) + " 點，合計須為 100 點。"}
				</p>
			)}
		</>
	);
}

function Shared({ lab, host, act }: Omit<Props, "onDraft">) {
	const [draft, change] = useState<Board | null>(null);
	const { decision } = lab.config;
	const budget = decision === "budget";
	return (
		<>
			<strong>
				{draft ? "正在編輯公開" : lab.final ? "定案" : "暫定"}
				{title[decision]}
			</strong>
			<Options board={draft ?? lab} lab={lab} edit={draft ? change : undefined} personal={false} />
			{host && (
				<div className="o-inline">
					{draft ? (
						<>
							<button
								className="obtn solid"
								disabled={budget && !validBudget(draft.budget)}
								onClick={() => {
									if (act("board", budget ? { budget: draft.budget } : { order: draft.order })) change(null);
								}}
							>
								更新公開看板
							</button>
							<button className="obtn" onClick={() => change(null)}>
								取消
							</button>
						</>
					) : (
						<>
							{!lab.final && (
								<button className="obtn" onClick={() => change({ order: lab.order, budget: lab.budget })}>
									編輯公開{title[decision]}
								</button>
							)}
							<button className="obtn solid" onClick={() => act("board", { final: !lab.final })}>
								{lab.final ? (
									"重新開放"
								) : (
									<>
										<Check size={16} />
										確認定案
									</>
								)}
							</button>
						</>
					)}
				</div>
			)}
			<p>
				{draft
					? "按「更新公開看板」後，其他人就能看到變更。"
					: lab.final
						? "此為主持人記錄的結果。"
						: host
							? "定案後會鎖定公開看板與焦點" + (lab.poll ? "，並停止投票。" : "。")
							: "由主持人更新，所有人都看得到。"}
			</p>
		</>
	);
}

function Poll({ lab, act }: { lab: Lab; act: Act }) {
	const poll = lab.poll!;
	const [score, choose] = useState(poll.mine);
	const [note, write] = useState(poll.mineNote ?? "");
	const extreme = poll.mine !== undefined && (poll.mine === poll.low || poll.mine === poll.high);
	return (
		<div className="od-poll">
			<div className="od-line">
				<strong>匿名評分</strong>
				<small aria-live="polite">{poll.count ? poll.count + " 人已回覆 · " + (poll.low === poll.high ? poll.low : poll.low + "–" + poll.high) + " 分" : "尚無人回覆"}</small>
			</div>
			<div>你有多支持「{lab.config.options[lab.focus]}」？</div>
			{!lab.final && (
				<>
					<div className="od-scale" role="group" aria-label="支持程度">
						{[1, 2, 3, 4, 5, 6, 7].map(n => (
							<button key={n} aria-pressed={score === n} onClick={() => choose(n)}>
								{n}
							</button>
						))}
					</div>
					<div className="od-line">
						<small>非常反對</small>
						<small>非常支持</small>
					</div>
					{score !== undefined && (
						<>
							{extreme && poll.high !== poll.low && !poll.mineNote && <p>你送出的分數是目前的{poll.mine === poll.low ? "最低分" : "最高分"}，願意分享考量嗎？</p>}
							<textarea className="ofield" rows={2} maxLength={100} aria-label="匿名評分理由" placeholder="補充理由（選填）" value={note} onChange={e => write(e.target.value)} />
							<p>分數落在最高或最低時，理由會匿名顯示給全體。請避免透露身分。</p>
							<button className="obtn" disabled={score === poll.mine && note.trim() === (poll.mineNote ?? "")} onClick={() => act("vote", { focus: lab.focus, value: score, note: note.trim() })}>
								{poll.mine ? "更新評分" : "送出評分"}
							</button>
						</>
					)}
				</>
			)}
			{poll.mine !== undefined && <p role="status">你已送出 {poll.mine} 分。</p>}
			{poll.notes.length > 0 && (
				<div>
					<strong>最高與最低分的匿名理由</strong>
					{poll.notes.map((n, i) => (
						<blockquote key={i}>{n}</blockquote>
					))}
				</div>
			)}
		</div>
	);
}

export default function Decision({ lab, host, act, onDraft }: Props) {
	const [personal, show] = useState(false);
	const [mine, set] = useState<Board | null>(null);
	const { options, decision } = lab.config;
	const ready = mine && (decision !== "budget" || validBudget(mine.budget));
	const diff = ready ? compareBoard(decision, mine, lab) : null;
	const ids = options.map((_, i) => i);
	return (
		<div className="od-board">
			<Topic key={lab.focus + "-" + host + "-" + lab.final + "-" + personal} lab={lab} host={host && !personal} act={act} />
			<div className="od-tabs" role="group" aria-label="決策看板">
				<button aria-pressed={!personal} onClick={() => show(false)}>
					<Users size={16} />
					公開看板
				</button>
				<button aria-pressed={personal} onClick={() => show(true)}>
					<LockKeyhole size={15} />
					我的偏好
				</button>
			</div>
			<div className="od-column" hidden={personal}>
				<Shared key={String(host) + lab.final} {...{ lab, host, act }} />
				{lab.poll && <Poll key={lab.focus + "-" + lab.final} lab={lab} act={act} />}
			</div>
			{personal && (
				<div className="od-column">
					<div className="od-line">
						<strong>我的{title[decision]}</strong>
						<button className="o-link" onClick={() => set({ order: lab.order, budget: lab.budget })}>
							沿用公開版本
						</button>
					</div>
					<p>偏好只留在這個分頁，離開會議或重整後清除。</p>
					<Options lab={lab} board={mine ?? { order: decision === "choose" ? [] : ids, budget: ids.map(() => 0) }} edit={set} personal />
					{ready && (
						<p role="status">
							{diff
								? "count" in diff
									? "有 " + diff.count + " 組選項的先後順序不同。"
									: decision === "choose"
										? "你的首選和公開首選不同。"
										: "下方列出與公開分配相比，增減最多點數的選項。"
								: "你的偏好與公開版本相同。"}
						</p>
					)}
					<strong>帶入私人草稿</strong>
					<div className="o-inline">
						<button className="obtn" onClick={() => onDraft(diff?.up ?? lab.focus, "up")}>
							<ArrowUp size={15} />
							優先考慮 {options[diff?.up ?? lab.focus]}
						</button>
						<button className="obtn" onClick={() => onDraft(diff?.down ?? lab.focus, "down")}>
							<ArrowDown size={15} />
							降低順位 {options[diff?.down ?? lab.focus]}
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

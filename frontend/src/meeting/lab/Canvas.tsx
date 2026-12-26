import { ArrowUpRight, Grip } from "lucide-react";
import { useState } from "react";
import { statement } from "./logic";
import type { Idea } from "./types";

export default function Canvas({ ideas, options, focus }: { ideas: Idea[]; options: string[]; focus: (id: string) => void }) {
	const [positions, set] = useState<Record<string, { x: number; y: number }>>({});
	const [group, groupBy] = useState(false);
	const h = Math.max(310, Math.ceil(ideas.length / 2) * 130 + 10);
	const ordered = group ? [...ideas].sort((a, b) => a.option - b.option) : ideas;
	return (
		<>
			<div className="o-inline">
				<span className="o-caption">拖曳便條或用方向鍵排列</span>
				<button
					className="o-link o-end"
					onClick={() => {
						groupBy(!group);
						set({});
					}}
				>
					{group ? "恢復順序" : "依主題排列"}
				</button>
			</div>
			<div className="o-canvas" style={{ height: h }}>
				{ordered.map((i, n) => {
					const pos = positions[i.id] ?? { x: (n % 2) * 50, y: Math.floor(n / 2) * 130 + 4 };
					function move(x: number, y: number) {
						set(prev => ({ ...prev, [i.id]: { x: Math.max(0, Math.min(51, x)), y: Math.max(0, Math.min(h - 120, y)) } }));
					}
					return (
						<article key={i.id} style={{ left: pos.x + "%", top: pos.y, background: ["#fbefcf", "#d4efe4", "#dfe9ff", "#f9e0d8"][i.option % 4] }}>
							<button
								className="o-grip"
								aria-label={"移動" + statement(i, options)}
								onPointerDown={e => {
									const el = e.currentTarget;
									el.setPointerCapture(e.pointerId);
									el.dataset.dx = String(e.clientX);
									el.dataset.dy = String(e.clientY);
								}}
								onPointerMove={e => {
									const el = e.currentTarget;
									if (!el.hasPointerCapture(e.pointerId)) return;
									const width = el.parentElement!.parentElement!.clientWidth;
									move(pos.x + ((e.clientX - Number(el.dataset.dx)) * 100) / width, pos.y + e.clientY - Number(el.dataset.dy));
									el.dataset.dx = String(e.clientX);
									el.dataset.dy = String(e.clientY);
								}}
								onKeyDown={e => {
									if (!e.key.startsWith("Arrow")) return;
									e.preventDefault();
									move(pos.x + (e.key === "ArrowRight" ? 4 : e.key === "ArrowLeft" ? -4 : 0), pos.y + (e.key === "ArrowUp" ? -12 : e.key === "ArrowDown" ? 12 : 0));
								}}
							>
								<Grip size={15} />
								{options[i.option]}
							</button>
							<button onClick={() => focus(i.id)}>
								{i.text || statement(i, options)}
								<ArrowUpRight size={14} />
							</button>
						</article>
					);
				})}
			</div>
		</>
	);
}

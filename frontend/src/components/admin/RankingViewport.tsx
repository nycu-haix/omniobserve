import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "../ui/Button";

export function RankingViewport({ composite, count, colorFrom, children }: { composite: boolean; count: number; colorFrom: number; children: ReactNode }) {
	const viewport = useRef<HTMLDivElement>(null);
	const [visible, setVisible] = useState(count);
	const [atEnd, setAtEnd] = useState(false);
	const nextColumn = () => {
		const region = viewport.current!;
		const next = region.querySelector("th:nth-child(3)");
		if (!next) return;
		const width = next.getBoundingClientRect().width;
		region.scrollLeft = atEnd ? 0 : region.scrollLeft + width;
	};
	useEffect(() => {
		const region = viewport.current!;
		const update = () => {
			const [, items, ...people] = region.querySelectorAll("th");
			const left = items.getBoundingClientRect().right;
			const masks = [];
			setAtEnd(region.scrollWidth - region.scrollLeft <= region.clientWidth + 1);
			if (region.scrollWidth - region.scrollLeft > region.clientWidth + 1) masks.push("linear-gradient(to right, black calc(100% - 1.25rem), transparent)");
			if (region.scrollHeight - region.scrollTop > region.clientHeight + 1) masks.push("linear-gradient(to bottom, black calc(100% - 1.25rem), transparent)");
			region.style.maskImage = masks.join(", ") || "none";
			const right = region.getBoundingClientRect().left + region.clientLeft + region.clientWidth;
			setVisible(
				people.filter(person => {
					const rect = person.getBoundingClientRect();
					return rect.left >= left - 1 && rect.right <= right + 1;
				}).length
			);
		};
		const observer = new ResizeObserver(update);
		observer.observe(region);
		region.addEventListener("scroll", update);
		return () => {
			observer.disconnect();
			region.removeEventListener("scroll", update);
		};
	}, [count]);
	return (
		<>
			<div className="text-sm leading-5 text-slate-600">
				<p>r0 尚未調整，r1 以上已更新。</p>
				{count ? (
					<p>
						▲ 個人較前、▼ 較後、— 與 Public 相同。<span className="whitespace-nowrap">差 {colorFrom} 名以上上色。</span>
						{visible < count && (
							<span className="mt-1 flex items-center justify-between gap-2">
								<strong>
									顯示 {visible}／{count} 位，左右捲動比較。
								</strong>
								<Button size="sm" className="text-sm" variant="outline" onClick={nextColumn}>
									{atEnd ? "回到第一欄" : "下一欄 →"}
								</Button>
							</span>
						)}
					</p>
				) : (
					<p>參與者加入並排序後，即可比較個人與公開排序。</p>
				)}
			</div>
			<div
				ref={viewport}
				className="overflow-x-auto xl:[@media(max-height:719px)]:max-h-[calc(100dvh-16rem)] rounded-lg border bg-background [mask-composite:intersect]"
				tabIndex={0}
				role="region"
				aria-label="各參與者的排序差異"
			>
				<table
					className="w-full table-fixed border-separate border-spacing-0 text-left text-sm [&_td]:border-b min-w-[calc(28px+var(--item)+var(--people)*42px)]"
					style={{ "--people": count, "--item": composite ? "min(224px, 49vw)" : "140px" } as CSSProperties}
				>
					<colgroup>
						<col className="w-7" />
						<col className={count ? "w-[var(--item)]" : undefined} />
						{count > 0 && <col span={count} />}
					</colgroup>
					{children}
				</table>
			</div>
		</>
	);
}

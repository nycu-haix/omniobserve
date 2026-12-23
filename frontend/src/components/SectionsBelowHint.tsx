import { useEffect, useState, type RefObject } from "react";
import { cn } from "../lib/utils";

/** Below the desktop layout: names the parts marked with `data-section-label` that are not completely in view yet. */
export function SectionsBelowHint({ containerRef, className }: { containerRef: RefObject<HTMLDivElement | null>; className?: string }) {
	const [labels, setLabels] = useState({ first: "", last: "" });
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		const update = () => {
			// The padding at the end is where the content fades out.
			const bottom = container.getBoundingClientRect().bottom - parseFloat(getComputedStyle(container).paddingBottom);
			const below = [...container.querySelectorAll<HTMLElement>("[data-section-label]")]
				.filter(section => section.getBoundingClientRect().bottom > bottom + 8)
				.map(section => section.dataset.sectionLabel);
			const first = below.slice(0, -1).join("、");
			const last = below.at(-1) ?? "";
			setLabels(current => (current.first === first && current.last === last ? current : { first, last }));
		};
		update();
		container.addEventListener("scroll", update, { passive: true });
		const observer = new ResizeObserver(update);
		// Anything that grows pushes the labelled parts down, also a part without a label.
		[container, ...container.children, ...container.querySelectorAll("section, details")].forEach(element => observer.observe(element));
		return () => {
			container.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [containerRef]);

	// The line keeps its height, so nothing moves when the last part comes into view. The last part is always named in full.
	return (
		<p className={cn("flex h-6 min-w-0 shrink-0 justify-center text-[13px] leading-6 text-slate-600 xl:hidden", className)} aria-hidden="true">
			{labels.last && (
				<>
					<span className="shrink-0">↓&nbsp;</span>
					{labels.first && <span className="min-w-0 truncate">{labels.first}</span>}
					<span className="shrink-0">
						{labels.first && "、"}
						{labels.last}
					</span>
				</>
			)}
		</p>
	);
}

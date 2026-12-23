import { useEffect, useState, type RefObject } from "react";

/** Below the desktop layout: names the labelled sections that are not completely in view yet. Sideways phones need the line for the controls. */
export function SectionsBelowHint({ containerRef }: { containerRef: RefObject<HTMLDivElement | null> }) {
	const [labels, setLabels] = useState("");
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		const sections = [...container.querySelectorAll<HTMLElement>("[data-section-label]")];
		const update = () => {
			// The padding at the end is where the content fades out.
			const bottom = container.getBoundingClientRect().bottom - parseFloat(getComputedStyle(container).paddingBottom);
			setLabels(
				sections
					.filter(section => section.getBoundingClientRect().bottom > bottom + 8)
					.map(section => section.dataset.sectionLabel)
					.join("、")
			);
		};
		update();
		container.addEventListener("scroll", update, { passive: true });
		const observer = new ResizeObserver(update);
		// Any card that grows pushes the labelled ones down, also one without a label.
		[container, ...container.querySelectorAll("section, details")].forEach(element => observer.observe(element));
		return () => {
			container.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, [containerRef]);

	// The line keeps its height, so the controls do not move when the last section comes into view.
	return (
		<p className="h-6 shrink-0 truncate text-center text-[13px] leading-6 text-slate-600 short:hidden xl:hidden" aria-hidden="true">
			{labels && `↓ ${labels}`}
		</p>
	);
}

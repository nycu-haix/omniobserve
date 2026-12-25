import { useEffect, useState } from "react";
import { connectLiveRegion } from "../lib/announce";

/** The one place that `announce()` writes to. Rendered once, for as long as the page is open. */
export function LiveAnnouncer() {
	const [text, setText] = useState("");
	useEffect(() => connectLiveRegion(setText), []);
	return (
		<div className="sr-only" role="status" data-live-announcer>
			{text}
		</div>
	);
}

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Hands socket messages to React one at a time.
 *
 * Consumers read a single `lastMessage` in effects and defer their updates with `setTimeout(0)`. When two messages
 * arrived back to back, the second one replaced or cancelled the first, so a phase change could be lost. The next
 * message is therefore released only after the timers started for the current one have run.
 */
export function useMessageQueue<T extends object>(): [T | null, (message: T) => void] {
	const [message, setMessage] = useState<T | null>(null);
	const pendingRef = useRef<T[]>([]);
	const isDeliveringRef = useRef(false);

	const deliverNext = useCallback(() => {
		if (isDeliveringRef.current) {
			return;
		}
		const next = pendingRef.current.shift();
		if (!next) {
			return;
		}
		isDeliveringRef.current = true;
		setMessage(next);
	}, []);

	useEffect(() => {
		if (!message) {
			return;
		}
		let timer = window.setTimeout(() => {
			timer = window.setTimeout(() => {
				isDeliveringRef.current = false;
				deliverNext();
			}, 0);
		}, 0);
		return () => window.clearTimeout(timer);
	}, [deliverNext, message]);

	const enqueue = useCallback(
		(next: T) => {
			pendingRef.current.push(next);
			deliverNext();
		},
		[deliverNext]
	);

	return [message, enqueue];
}

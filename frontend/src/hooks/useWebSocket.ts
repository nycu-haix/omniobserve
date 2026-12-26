import { useCallback, useEffect, useRef, useState } from "react";
import { useMessageQueue } from "./useMessageQueue";

interface WebSocketMessage {
	type?: string;
	payload?: unknown;
	[key: string]: unknown;
}

export function useWebSocket(
	sessionId: string,
	participantId?: string,
	displayName?: string
): {
	/** Returns false when the socket is closed and the message was not sent. */
	sendMessage: (msg: object) => boolean;
	lastMessage: object | null;
	isConnected: boolean;
	hasGivenUp: boolean;
	reconnect: () => void;
	reconnectKey: number;
} {
	const [lastMessage, enqueueMessage] = useMessageQueue<object>();
	const [isConnected, setIsConnected] = useState(false);
	const [hasGivenUp, setHasGivenUp] = useState(false);
	const [reconnectKey, setReconnectKey] = useState(0);
	const socketRef = useRef<WebSocket | null>(null);
	const retryCountRef = useRef(0);
	const retryTimerRef = useRef<number | null>(null);

	useEffect(() => {
		let disposed = false;
		retryCountRef.current = 0;

		const connect = () => {
			if (!sessionId || !participantId || disposed) {
				return;
			}

			const protocol = window.location.protocol === "https:" ? "wss" : "ws";
			const baseUrl = (import.meta.env.VITE_WS_BASE_URL || import.meta.env.VITE_AUDIO_WS_BASE_URL) as string | undefined;
			const wsBaseUrl = (baseUrl || `${protocol}://${window.location.host}`).replace(/\/+$/, "");
			const wsUrl = `${wsBaseUrl}/ws/sessions/${encodeURIComponent(sessionId)}/board?participant_id=${encodeURIComponent(participantId)}`;
			console.info("[board-ws] connecting", { sessionId, participantId, wsUrl });
			const socket = new WebSocket(wsUrl);
			socketRef.current = socket;

			socket.onopen = () => {
				retryCountRef.current = 0;
				setHasGivenUp(false);
				setIsConnected(true);
				const joinMessage = {
					type: "join",
					participant_id: participantId,
					displayName
				};
				console.info("[board-ws] open", { sessionId, participantId });
				console.info("[board-ws] send", joinMessage);
				socket.send(JSON.stringify(joinMessage));
			};

			socket.onmessage = event => {
				try {
					const parsedMessage = JSON.parse(event.data) as WebSocketMessage;
					console.info("[board-ws] receive", parsedMessage);
					enqueueMessage(parsedMessage);
				} catch {
					console.info("[board-ws] receive raw", event.data);
					enqueueMessage({ type: "raw_message", payload: event.data });
				}
			};

			socket.onclose = event => {
				console.warn("[board-ws] close", {
					code: event.code,
					reason: event.reason,
					wasClean: event.wasClean
				});
				setIsConnected(false);
				if (event.code === 1008) {
					return;
				}
				if (disposed) {
					return;
				}
				if (retryCountRef.current < 5) {
					retryCountRef.current += 1;
					console.info("[board-ws] reconnect scheduled", { retry: retryCountRef.current });
					retryTimerRef.current = window.setTimeout(connect, 3000);
					return;
				}
				setHasGivenUp(true);
			};

			socket.onerror = event => {
				console.error("[board-ws] error", event);
				socket.close();
			};
		};

		connect();

		return () => {
			disposed = true;
			if (retryTimerRef.current !== null) {
				window.clearTimeout(retryTimerRef.current);
			}
			socketRef.current?.close();
			socketRef.current = null;
		};
	}, [displayName, enqueueMessage, participantId, reconnectKey, sessionId]);

	const sendMessage = useCallback((msg: object) => {
		if (socketRef.current?.readyState === WebSocket.OPEN) {
			console.info("[board-ws] send", msg);
			socketRef.current.send(JSON.stringify(msg));
			return true;
		}
		console.warn("[board-ws] send skipped because socket is not open", {
			readyState: socketRef.current?.readyState,
			msg
		});
		return false;
	}, []);

	const reconnect = useCallback(() => {
		setHasGivenUp(false);
		setReconnectKey(current => current + 1);
	}, []);

	return { sendMessage, lastMessage, isConnected, hasGivenUp, reconnect, reconnectKey };
}

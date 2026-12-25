import { useCallback, useEffect, useState } from "react";
import { useParticipantIdentity } from "../hooks/useParticipantIdentity";
import { getPersonColor, getPersonInitial } from "../lib/meetPeople";
import { isValidParticipantId } from "../lib/participantDefaults";
import { isAdminParticipantId } from "../lib/participantRoles";
import { fetchSessionParticipants } from "../services/presence";
import MeetingRoom from "./MeetingRoom";
import { MeetLeft, MeetLobby } from "./meet/MeetLobby";
import { withViewTransition } from "./meet/motion";

const PRODUCT_NAME = "OmniObserve";
const PRESENCE_POLL_MS = 5000;

type Screen = "lobby" | "meeting" | "left";

function readJoined(key: string) {
	try {
		return window.sessionStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

function writeJoined(key: string, isJoined: boolean) {
	try {
		if (isJoined) window.sessionStorage.setItem(key, "1");
		else window.sessionStorage.removeItem(key);
	} catch {
		// Without storage a reload shows the lobby again, which still leads back into the meeting.
	}
}

/**
 * Lobby, meeting and the page after leaving. Sockets, microphone and call only exist while the meeting is shown.
 * The name of the room is never shown: it can say which condition the session belongs to.
 */
export function MeetingEntry() {
	const { participantId, displayName, roomName } = useParticipantIdentity();
	const joinedKey = `omni.meeting.joined:${roomName}:${participantId}`;
	// Reloading in the middle of a session goes straight back in. A wrong link has its own page inside the meeting.
	const [screen, setScreen] = useState<Screen>(() => (!isValidParticipantId(participantId) || readJoined(joinedKey) ? "meeting" : "lobby"));
	const [occupiedIds, setOccupiedIds] = useState<string[] | null>(null);

	useEffect(() => {
		if (screen !== "lobby") return;
		const abortController = new AbortController();
		const load = () =>
			fetchSessionParticipants(roomName, abortController.signal)
				.then(setOccupiedIds)
				.catch(() => {
					if (!abortController.signal.aborted) setOccupiedIds(null);
				});
		void load();
		const timer = window.setInterval(() => void load(), PRESENCE_POLL_MS);
		return () => {
			window.clearInterval(timer);
			abortController.abort();
		};
	}, [roomName, screen]);

	const join = () => {
		writeJoined(joinedKey, true);
		withViewTransition(() => setScreen("meeting"));
	};

	const leave = useCallback(() => {
		writeJoined(joinedKey, false);
		setScreen("left");
	}, [joinedKey]);

	if (screen === "lobby") {
		return (
			<MeetLobby
				productName={PRODUCT_NAME}
				self={{ name: displayName, initial: getPersonInitial(displayName), color: getPersonColor(displayName) }}
				othersInCall={occupiedIds && occupiedIds.filter(id => id !== participantId && !isAdminParticipantId(id)).length}
				onJoin={join}
			/>
		);
	}
	if (screen === "left") {
		return <MeetLeft productName={PRODUCT_NAME} onRejoin={join} />;
	}
	return <MeetingRoom onLeave={leave} />;
}

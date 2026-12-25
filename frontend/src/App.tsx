import { useEffect } from "react";
import "./App.css";
import { AdminPage } from "./components/AdminPage";
import { HomePage } from "./components/HomePage";
import { LiveAnnouncer } from "./components/LiveAnnouncer";
import { MeetingEntry } from "./components/MeetingEntry";
import { getDefaultRoomName } from "./lib/defaultRoomName";

function getRoomNameFromParams(params: URLSearchParams) {
	return (
		params
			.get("room_name")
			?.trim()
			.replace(/^["']|["']$/g, "") || getDefaultRoomName()
	);
}

function App() {
	const params = new URLSearchParams(window.location.search);
	const isAdminPage = window.location.pathname === "/admin";
	const shouldOpenMeeting = params.has("room_name") || params.has("id") || params.has("name");
	const roomName = getRoomNameFromParams(params);

	useEffect(() => {
		if (isAdminPage) {
			document.title = `OmniObserve Admin - ${roomName}`;
			return;
		}

		// The name of the room can say which condition it belongs to.
		document.title = shouldOpenMeeting ? "OmniObserve Meeting" : "OmniObserve";
	}, [isAdminPage, roomName, shouldOpenMeeting]);

	return (
		<>
			<LiveAnnouncer />
			{isAdminPage ? <AdminPage /> : shouldOpenMeeting ? <MeetingEntry /> : <HomePage />}
		</>
	);
}

export default App;

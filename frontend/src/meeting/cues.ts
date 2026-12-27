import type { State } from "./session";

export type RoomSnapshot = Pick<State, "status" | "id" | "host" | "people" | "waiting">;

// Compare snapshots by participant identity. A first snapshot is never a history of events.
export function roomCue(before: RoomSnapshot, after: RoomSnapshot): Cue | undefined {
	if (after.status !== "in") {
		if (before.status !== "in" && before.status !== "waiting") return;
		if (after.status === "offline" || after.status === "denied" || after.status === "removed") return "error";
		if (after.status === "ended" || (after.status === "left" && before.status === "in")) return "leave";
		return;
	}
	if (before.status !== "in") return "join";
	if (after.host === after.id && after.waiting?.length && !before.waiting?.length) return "knock";
	const previous = new Map(before.people.map(p => [p.id, p]));
	if (after.people.length < 6 && after.people.some(p => !previous.has(p.id))) return "join";
	if (after.people.some(p => p.id !== after.id && p.hand && !previous.get(p.id)?.hand)) return before.people.some(p => p.hand) ? "nextHand" : "hand";
}

// Chrome uses these versions of the Meet UI sounds. Serve them from this origin
// so that no participant event or room URL is sent to an external asset host.
export const cueFiles = {
	join: "join_call_c2a45b945ae2203b769bccea0e77d971.ogg",
	leave: "leave_call_f24e130f877b3323b829e1572e8f75f6.ogg",
	knock: "knock_7f48c197d80c24bf037bc079733b98af.ogg",
	hand: "handraise_initial_999670d7b930df491e9f40bae63c1cfa.ogg",
	nextHand: "handraise_subsequent_e2ea5debbf1b19b613cc9b57d7f22b24.ogg",
	chat: "group_chat_received_31db3eec61f51f657fbcc88b040b401a.ogg",
	mute: "in_call_notify_d3dba3973359ac82666f4532a7806b51.ogg",
	error: "error_112c2701e486b4d1e82ab68c0545e6f5.ogg",
	reaction: "reaction_confetti_305bee2f66c7939a43ee1e1ec6eb8721.mp3",
	burst: "reaction_burst_b3e7566dc83718604726698649540efb.mp3",
	test: "volume_click_587a512f5aaa5780b5f5840380313fb9.ogg"
} as const;
export type Cue = keyof typeof cueFiles;

// A burst requires distinct senders, even when someone clicks the same emoji repeatedly.
export function createReactionGroup() {
	const recent = new Map<string, Map<string, number>>();
	return (emoji: string, id: string, people: number, now: number) => {
		for (const [symbol, senders] of recent) {
			for (const [person, time] of senders) if (now - time >= 5000) senders.delete(person);
			if (!senders.size) recent.delete(symbol);
		}
		const senders = recent.get(emoji) ?? new Map<string, number>();
		senders.set(id, now);
		recent.set(emoji, senders);
		if (senders.size < (people < 11 ? 2 : 3)) return false;
		recent.delete(emoji);
		return true;
	};
}

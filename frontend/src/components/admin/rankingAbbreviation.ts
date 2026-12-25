// Derive the column from the ID so filtering out observers never renames a participant.
export function rankingAbbreviation(participantId: string) {
	const id = Number(participantId);
	if (!Number.isInteger(id) || id < 1 || id > 26 || String(id) !== participantId) return participantId;
	return String.fromCharCode("A".charCodeAt(0) + id - 1);
}

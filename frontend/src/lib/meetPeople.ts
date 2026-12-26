const PERSON_COLORS = ["#3b6fd4", "#b0568f", "#2f8f7a", "#b9772e", "#7a5fc9", "#4b7f9e", "#a35a4c", "#6f8038"];

const colorByName = new Map<string, string>();

/** One colour per name for as long as the page is open, so tile, caption and list always match. */
export function getPersonColor(name: string): string {
	const key = name.trim().toLocaleLowerCase();
	const known = colorByName.get(key);
	if (known) return known;
	const color = PERSON_COLORS[colorByName.size % PERSON_COLORS.length];
	colorByName.set(key, color);
	return color;
}

/** What stands in the circle: names that only differ in their ending ("Guest 7", "參與者 B") show that ending. */
export function getPersonInitial(name: string): string {
	const trimmed = name.trim();
	const ending = /\s([\p{L}\p{N}]{1,2})$/u.exec(trimmed)?.[1];
	return (ending ?? Array.from(trimmed)[0] ?? "?").toLocaleUpperCase();
}

/** Tiles keep their places: speaking or muting never moves anyone. The person at the keyboard comes first. */
export function sortPeople<T extends { displayName: string; isLocal: boolean }>(people: T[]): T[] {
	return [...people].sort((first, second) => {
		if (first.isLocal !== second.isLocal) return first.isLocal ? -1 : 1;
		return first.displayName.localeCompare(second.displayName, "zh-TW", { numeric: true });
	});
}

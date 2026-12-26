import type { LabConfig } from "./types";

export type Board = { order: number[]; budget: number[] };

export function budgetTotal(budget: number[]) {
	return budget.reduce((a, b) => a + b, 0);
}

export function validBudget(budget: number[]) {
	return budget.every(n => Number.isInteger(n) && n >= 0) && budgetTotal(budget) === 100;
}

// A difference describes a pair of options, never other participants' preferences.
export function compareBoard(mode: LabConfig["decision"], mine: Board, shared: Board) {
	if (mode === "choose") return mine.order[0] === shared.order[0] ? null : { up: mine.order[0], down: shared.order[0] };
	if (mode === "budget") {
		if (!validBudget(mine.budget)) return null;
		const deltas = mine.budget.map((n, i) => n - shared.budget[i]);
		const high = Math.max(...deltas);
		if (!high) return null;
		return { up: deltas.indexOf(high), down: deltas.indexOf(Math.min(...deltas)) };
	}
	const opposite = mine.order.flatMap((up, i) =>
		mine.order
			.slice(i + 1)
			.filter(down => shared.order.indexOf(up) > shared.order.indexOf(down))
			.map(down => ({ up, down }))
	);
	return opposite.length ? { ...opposite[0], count: opposite.length } : null;
}

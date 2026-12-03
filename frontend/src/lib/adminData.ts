const ADMIN_DATA_REQUEST_TIMEOUT_MS = 15_000;

export function upsertById<T extends { id: string | number }>(current: T[], incoming: T[]): T[] {
	const byId = new Map(current.map(item => [String(item.id), item]));
	for (const item of incoming) {
		const id = String(item.id);
		byId.set(id, { ...byId.get(id), ...item });
	}
	return Array.from(byId.values());
}

export async function refreshAdminData<Transcript, IdeaBlock, Similarity>(
	buildUrl: (path: string) => string,
	onLoad: {
		transcripts: (rows: Transcript[]) => void;
		ideaBlocks: (rows: IdeaBlock[]) => void;
		similarities: (rows: Similarity[]) => void;
	},
	signal: AbortSignal,
	request = fetch
): Promise<string[]> {
	async function load<T>(path: string, label: string, apply: (rows: T[]) => void): Promise<string | null> {
		try {
			const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(ADMIN_DATA_REQUEST_TIMEOUT_MS)]);
			const response = await request(buildUrl(path), { signal: requestSignal });
			if (!response.ok) {
				return `Failed to load ${label} (${response.status})`;
			}
			const rows: unknown = await response.json();
			if (!Array.isArray(rows)) {
				return `Failed to load ${label} (expected a list)`;
			}
			if (!signal.aborted) {
				apply(rows as T[]);
			}
			return null;
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			return `Failed to load ${label} (${detail})`;
		}
	}

	const errors = await Promise.all([
		load("/transcripts", "transcripts", onLoad.transcripts),
		load("/idea-blocks", "idea blocks", onLoad.ideaBlocks),
		load("/similarities", "similarities", onLoad.similarities)
	]);
	return errors.filter(error => error !== null);
}

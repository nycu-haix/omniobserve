export interface RecognitionEvent {
	resultIndex: number;
	results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
}

export function finalized({ results, resultIndex }: RecognitionEvent) {
	const text: string[] = [];
	for (let i = resultIndex; i < results.length; i++) {
		const result = results[i];
		if (result.isFinal && result[0].transcript.trim()) text.push(result[0].transcript);
	}
	return text;
}

// AudioContext handles resampling and mono mixing. Never play the input back.
class MeetPcm extends AudioWorkletProcessor {
	buffer = new Int16Array(1024);
	offset = 0;

	constructor() {
		super();
		this.port.onmessage = () => {
			if (this.offset) this.flush();
			this.port.postMessage(null);
		};
	}

	flush() {
		this.port.postMessage(this.buffer.buffer, [this.buffer.buffer]);
		this.buffer = new Int16Array(1024);
		this.offset = 0;
	}

	process(inputs, outputs) {
		const input = inputs[0]?.[0];
		for (let i = 0; i < outputs[0][0].length; i++) {
			const sample = input?.[i] ?? 0;
			this.buffer[this.offset++] = Math.max(-1, Math.min(1, sample)) * 32767;
			if (this.offset === this.buffer.length) this.flush();
		}
		return true;
	}
}

registerProcessor("meet-pcm", MeetPcm);

// One synchronized 64 ms tick per WebSocket message. No samples are ever
// summed across participants or played back through the output.
class MeetPcm extends AudioWorkletProcessor {
	buffers = [];
	offset = 0;
	stopped = false;

	constructor(options) {
		super();
		this.separate = options.processorOptions.separate;
		this.port.onmessage = () => {
			this.stopped = true;
			if (this.offset) this.flush();
			this.port.postMessage(null);
		};
	}

	flush() {
		// Private dictation keeps its original plain mono wire format.
		// Meeting frames contain (uint16 slot, 1024 int16 samples) per
		// non-silent input. A single zero word advances all silent tracks.
		const size = this.separate ? this.buffers.reduce((n, b) => n + (b ? 1025 : 0), 0) || 1 : 1024;
		const packet = new Int16Array(size);
		let pos = 0;
		for (let i = 0; i < this.buffers.length; i++) {
			const samples = this.buffers[i];
			if (!samples) continue;
			if (this.separate) packet[pos++] = i + 1;
			packet.set(samples, pos);
			pos += samples.length;
		}
		this.port.postMessage(packet.buffer, [packet.buffer]);
		this.buffers.length = 0;
		this.offset = 0;
	}

	process(inputs, outputs) {
		if (this.stopped) return false;
		const size = outputs[0][0].length;
		for (let pos = 0; pos < size; ) {
			const n = Math.min(size - pos, 1024 - this.offset);
			for (let j = 0; j < inputs.length; j++) {
				const input = inputs[j][0];
				if (!input) continue;
				for (let i = 0; i < n; i++) {
					const sample = Math.trunc(Math.max(-1, Math.min(1, input[pos + i])) * 32767);
					if (sample) (this.buffers[j] ??= new Int16Array(1024))[this.offset + i] = sample;
				}
			}
			this.offset += n;
			pos += n;
			if (this.offset === 1024) this.flush();
		}
		return true;
	}
}
registerProcessor("meet-pcm", MeetPcm);

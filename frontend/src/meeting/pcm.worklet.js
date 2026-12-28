// Web Audio downsamples each input to mono 16 kHz. Keep activity by input
// locally, send only the mixed frame, and never play the audio back.
class MeetPcm extends AudioWorkletProcessor {
	buffer = new Float32Array(1024);
	offset = 0;
	peaks = [];
	energy = [];

	constructor() {
		super();
		this.port.onmessage = () => {
			if (this.offset) this.flush();
			this.port.postMessage(null);
		};
	}

	flush() {
		const active = [];
		for (let i = 0; i < this.peaks.length; i++) if (this.peaks[i] >= 0.012 && this.energy[i] >= 0.0012 ** 2 * this.buffer.length) active.push(i);
		const frame = new Int16Array(this.buffer.length);
		for (let i = 0; i < this.offset; i++) frame[i] = Math.max(-1, Math.min(1, this.buffer[i])) * 32767;
		this.port.postMessage({ frame: frame.buffer, active }, [frame.buffer]);
		this.buffer.fill(0);
		this.peaks.fill(0);
		this.energy.fill(0);
		this.offset = 0;
	}

	process(inputs, outputs) {
		const size = outputs[0][0].length;
		for (let pos = 0; pos < size; ) {
			const n = Math.min(size - pos, this.buffer.length - this.offset);
			for (let j = 0; j < inputs.length; j++) {
				const input = inputs[j][0];
				if (!input) continue;
				let peak = this.peaks[j] || 0,
					energy = this.energy[j] || 0;
				for (let i = 0; i < n; i++) {
					const sample = input[pos + i];
					this.buffer[this.offset + i] += sample;
					peak = Math.max(peak, Math.abs(sample));
					energy += sample * sample;
				}
				this.peaks[j] = peak;
				this.energy[j] = energy;
			}
			this.offset += n;
			pos += n;
			if (this.offset === this.buffer.length) this.flush();
		}
		return true;
	}
}

registerProcessor("meet-pcm", MeetPcm);

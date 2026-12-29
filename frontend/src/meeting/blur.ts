import type { SelfieSegmentation } from "@mediapipe/selfie_segmentation";
import { script } from "./jitsi";

const files = import.meta.glob<string>("/node_modules/@mediapipe/selfie_segmentation/*.{js,binarypb,tflite,data,wasm}", { eager: true, query: "?url&no-inline", import: "default" });
const locateFile = (file: string) => files["/node_modules/@mediapipe/selfie_segmentation/" + file];
let loaded: Promise<void> | undefined;
export function blurCamera(track: MediaStreamTrack, show: (track: MediaStreamTrack) => void, fail: () => void) {
	const video = document.createElement("video"),
		snapshot = document.createElement("canvas"),
		preview = document.createElement("canvas"),
		canvas = document.createElement("canvas");
	video.muted = true;
	video.playsInline = true;
	video.srcObject = new MediaStream([track]);
	const ctx = canvas.getContext("2d")!,
		frame = snapshot.getContext("2d")!,
		layer = preview.getContext("2d")!;
	let closed = false,
		model: SelfieSegmentation | undefined,
		output: MediaStreamTrack | undefined;
	async function run() {
		await video.play();
		loaded ??= script(locateFile("selfie_segmentation.js")).catch(e => {
			loaded = undefined;
			throw e;
		});
		await loaded;
		if (closed) return;
		// Downsample the segmentation and background passes only. The foreground
		// and outgoing track keep the actual camera resolution.
		snapshot.width = canvas.width = video.videoWidth;
		snapshot.height = canvas.height = video.videoHeight;
		preview.width = Math.min(512, canvas.width);
		preview.height = Math.round((canvas.height * preview.width) / canvas.width);
		const Model = (window as unknown as { SelfieSegmentation: typeof SelfieSegmentation }).SelfieSegmentation;
		model = new Model({ locateFile });
		model.setOptions({ modelSelection: 1 });
		model.onResults(({ segmentationMask }) => {
			if (closed) return;
			const { width: w, height: h } = canvas;
			layer.clearRect(0, 0, preview.width, preview.height);
			layer.filter = "blur(10px)";
			layer.drawImage(snapshot, -12, -12, preview.width + 24, preview.height + 24);
			layer.filter = "none";
			ctx.save();
			ctx.clearRect(0, 0, w, h);
			ctx.drawImage(segmentationMask, 0, 0, w, h);
			ctx.globalCompositeOperation = "source-in";
			ctx.drawImage(snapshot, 0, 0, w, h);
			ctx.globalCompositeOperation = "destination-over";
			ctx.drawImage(preview, 0, 0, w, h);
			ctx.restore();
			if (!output) {
				output = canvas.captureStream(30).getVideoTracks()[0];
				show(output);
			}
		});
		while (!closed) {
			const start = performance.now();
			// Freeze a single full-resolution frame until its asynchronous mask is ready.
			frame.drawImage(video, 0, 0, snapshot.width, snapshot.height);
			layer.drawImage(snapshot, 0, 0, preview.width, preview.height);
			await model.send({ image: preview });
			await new Promise(r => setTimeout(r, Math.max(0, 1000 / 30 - (performance.now() - start))));
		}
	}
	void run()
		.catch(() => {
			if (!closed) fail();
		})
		.finally(() => model?.close());
	return () => {
		closed = true;
		output?.stop();
		video.srcObject = null;
	};
}

import type { SelfieSegmentation } from "@mediapipe/selfie_segmentation";
import { script } from "./jitsi";

const files = import.meta.glob<string>("/node_modules/@mediapipe/selfie_segmentation/*.{js,binarypb,tflite,data,wasm}", { eager: true, query: "?url&no-inline", import: "default" });
const locateFile = (file: string) => files["/node_modules/@mediapipe/selfie_segmentation/" + file];
let loaded: Promise<void> | undefined;
export function blurCamera(track: MediaStreamTrack, show: (track: MediaStreamTrack) => void, fail: () => void) {
	const video = document.createElement("video"),
		canvas = document.createElement("canvas");
	video.muted = true;
	video.playsInline = true;
	video.srcObject = new MediaStream([track]);
	const ctx = canvas.getContext("2d")!;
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
		canvas.width = 640;
		canvas.height = Math.round((video.videoHeight * 640) / video.videoWidth);
		const Model = (window as unknown as { SelfieSegmentation: typeof SelfieSegmentation }).SelfieSegmentation;
		model = new Model({ locateFile });
		model.setOptions({ modelSelection: 1 });
		model.onResults(({ segmentationMask, image }) => {
			if (closed) return;
			const { width: w, height: h } = canvas;
			ctx.save();
			ctx.clearRect(0, 0, w, h);
			ctx.drawImage(segmentationMask, 0, 0, w, h);
			ctx.globalCompositeOperation = "source-in";
			ctx.drawImage(image, 0, 0, w, h);
			ctx.globalCompositeOperation = "destination-over";
			ctx.filter = "blur(12px)";
			ctx.drawImage(image, -12, -12, w + 24, h + 24);
			ctx.restore();
			if (!output) {
				output = canvas.captureStream(20).getVideoTracks()[0];
				show(output);
			}
		});
		while (!closed) {
			await model.send({ image: video });
			await new Promise(r => setTimeout(r, 50));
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

const VAD_WS_URL = window.AGENT_API_WS_URL || "ws://" + window.location.hostname + ":8001/ws/audio";

const SAMPLE_RATE = 16000;
const SEND_CHUNK_SIZE = 512;

const DEBUG = false;
const SHOW_RMS = false;

let audioContext = null;
let micStream = null;
let micSource = null;
let processor = null;
let silentGain = null;
let vadWs = null;

let pendingPcm = new Float32Array(0);
let sentChunkCount = 0;

let hasStartedAgent = false;
let isStoppingAgent = false;
let hasReceivedAudioInput = false;

let lastLevelLogTime = 0;
let lastTimingLogTime = 0;
let audioSamples = 0;
let wallStart = null;

const logBox = document.getElementById("log");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");

const userIdInput = document.getElementById("userIdInput");
const displayNameInput = document.getElementById("displayNameInput");
const roomNameInput = document.getElementById("roomNameInput");

function log(message) {
	console.log(message);
	if (!logBox) return;

	logBox.textContent += `[${new Date().toTimeString().slice(0, 8)}] ${message}\n`;
	logBox.scrollTop = logBox.scrollHeight;
}

function debug(message) {
	if (!DEBUG) return;
	log("[debug] " + message);
}

function makeClientId() {
	if (window.crypto?.randomUUID) {
		return crypto.randomUUID();
	}

	return "private_" + Date.now() + "_" + Math.random().toString(16).slice(2);
}

function getUserId() {
	return userIdInput?.value?.trim() || window.AGENT_USER_ID || "unknown_user";
}

function getDisplayName() {
	return displayNameInput?.value?.trim() || window.AGENT_DISPLAY_NAME || "unknown";
}

function getRoomName() {
	return roomNameInput?.value?.trim() || window.AGENT_ROOM_NAME || "unknown_room";
}

if (startBtn) {
	startBtn.addEventListener("click", () => {
		startPrivateAgent();
	});
}

if (stopBtn) {
	stopBtn.addEventListener("click", () => {
		stopPrivateAgent();
	});
}

// log("✅ private_agent_gateway.js loaded");

async function startPrivateAgent() {
	if (hasStartedAgent) return;

	hasStartedAgent = true;
	isStoppingAgent = false;
	hasReceivedAudioInput = false;

	sentChunkCount = 0;
	pendingPcm = new Float32Array(0);
	audioSamples = 0;
	wallStart = null;
	lastLevelLogTime = 0;
	lastTimingLogTime = 0;

	let requestingMic = false;
	try {
		if (startBtn) startBtn.disabled = true;
		if (stopBtn) stopBtn.disabled = false;

		log(`參與者編號：${getUserId()}`);
		log(`顯示名稱：${getDisplayName()}`);
		log(`會議名稱：${getRoomName()}`);
		log(`音訊 WebSocket：${VAD_WS_URL}`);

		window.showAgentStatus?.("正在連線…", "connecting");
		log("正在連接音訊服務…");
		await connectVadWebSocket();

		if (isStoppingAgent) return;

		requestingMic = true;
		window.showAgentStatus?.("請允許瀏覽器使用麥克風。", "pending");
		log("正在要求麥克風權限…");

		micStream = await navigator.mediaDevices.getUserMedia({
			audio: {
				echoCancellation: true,
				noiseSuppression: true,
				autoGainControl: true,
				channelCount: 1
			},
			video: false
		});

		log("已取得麥克風權限");

		audioContext = new AudioContext();
		await audioContext.resume();

		startMicPipeline();
		if (vadWs?.readyState === WebSocket.OPEN) window.showAgentStatus?.("麥克風已開啟，正在傳送音訊。", "running");
		else window.showAgentStatus?.("未連線，請檢查音訊網址。", "error", false, "音訊服務");

		// log(`✅ Private Agent started, browser sampleRate=${audioContext.sampleRate}`);
	} catch (err) {
		log("悄悄話音訊啟動失敗\n  技術細節：" + (err.message || err));
		console.error(err);

		hasStartedAgent = false;

		if (startBtn) startBtn.disabled = true;
		if (stopBtn) stopBtn.disabled = true;
		if (requestingMic) window.showAgentStatus?.(window.microphoneFailure(err), "error", false, "麥克風");
		else window.showAgentStatus?.("無法建立連線，請檢查音訊服務網址。", "error", false, "音訊服務");
	}
}

async function stopPrivateAgent() {
	if (!hasStartedAgent && isStoppingAgent) return;

	log("正在停止悄悄話音訊測試…");

	isStoppingAgent = true;
	hasStartedAgent = false;

	if (startBtn) startBtn.disabled = false;
	if (stopBtn) stopBtn.disabled = true;

	if (processor) {
		try {
			processor.onaudioprocess = null;
			processor.disconnect();
		} catch {}

		processor = null;
	}

	if (micSource) {
		try {
			micSource.disconnect();
		} catch {}

		micSource = null;
	}

	if (silentGain) {
		try {
			silentGain.disconnect();
		} catch {}

		silentGain = null;
	}

	if (micStream) {
		try {
			micStream.getTracks().forEach(track => track.stop());
		} catch {}

		micStream = null;
	}

	if (vadWs) {
		try {
			if (vadWs.readyState === WebSocket.OPEN) {
				vadWs.send(
					JSON.stringify({
						type: "stop",
						source: "browser_private",
						scope: "private",
						agentType: "private_browser",
						roomName: getRoomName(),
						userId: getUserId(),
						displayName: getDisplayName()
					})
				);
			}
		} catch {}

		try {
			vadWs.close();
		} catch {}

		vadWs = null;
	}

	if (audioContext) {
		try {
			await audioContext.close();
		} catch {}

		audioContext = null;
	}

	pendingPcm = new Float32Array(0);
	sentChunkCount = 0;

	window.showAgentStatus?.("測試已停止", "stopped");
	log("悄悄話音訊測試已停止");
}

function connectVadWebSocket() {
	return new Promise(resolve => {
		let settled = false;

		function finish(message) {
			if (settled) return;

			settled = true;

			if (message) {
				if (!isStoppingAgent && hasStartedAgent) window.showAgentStatus?.("未連線，請檢查音訊網址。", "error", false, "音訊服務");
				log(message);
			}

			resolve();
		}

		vadWs = new WebSocket(VAD_WS_URL);
		vadWs.binaryType = "arraybuffer";

		vadWs.onopen = () => {
			log("已連上音訊服務");
			// A slow connection may open after the timeout already reported a failure.
			if (settled && hasStartedAgent && !isStoppingAgent) {
				if (processor) window.showAgentStatus?.("麥克風已開啟，正在傳送音訊。", "running", false, "音訊服務");
				else window.showAgentStatus?.("已連上音訊服務，請允許瀏覽器使用麥克風。", "pending", false, "音訊服務");
			}

			vadWs.send(
				JSON.stringify({
					type: "start",
					source: "browser_private",
					scope: "private",
					agentType: "private_browser",
					roomName: getRoomName(),
					participantId: getUserId(),
					userId: getUserId(),
					displayName: getDisplayName(),
					clientId: makeClientId()
				})
			);

			finish();
		};

		vadWs.onerror = err => {
			console.error("WebSocket error:", err);
			finish("未連上音訊服務");
		};

		vadWs.onmessage = event => {
			if (typeof event.data !== "string" || isStoppingAgent || !hasStartedAgent) return;
			try {
				const { type, text } = JSON.parse(event.data);
				if ((type === "transcript" || type === "transcript.final") && text?.trim()) window.showRecognition?.();
				if (type === "asr_error" || type === "transcript_error" || type === "pipeline_error") {
					window.showAgentStatus?.("音訊服務無法完成語音辨識，請稍後再試。", "error", false, "音訊服務");
				}
			} catch {
				debug("無法讀取音訊服務訊息");
			}
		};

		vadWs.onclose = event => {
			if (event.target === vadWs && hasStartedAgent && !isStoppingAgent) window.showAgentStatus?.("連線中斷，請檢查音訊網址。", "error", false, "音訊服務");
			debug("WebSocket closed");
		};

		setTimeout(() => {
			if (!vadWs || vadWs.readyState !== WebSocket.OPEN) {
				finish("音訊服務連線逾時");
			}
		}, 1500);
	});
}

function startMicPipeline() {
	if (!audioContext || !micStream) {
		throw new Error("audioContext or micStream not ready");
	}

	micSource = audioContext.createMediaStreamSource(micStream);
	processor = audioContext.createScriptProcessor(4096, 1, 1);

	silentGain = audioContext.createGain();
	silentGain.gain.value = 0.00001;

	micSource.connect(processor);
	processor.connect(silentGain);
	silentGain.connect(audioContext.destination);

	processor.onaudioprocess = event => {
		if (isStoppingAgent || !hasStartedAgent) return;

		const input = event.inputBuffer.getChannelData(0);

		const downsampled = downsampleTo16k(input, audioContext.sampleRate);

		if (wallStart === null) {
			wallStart = Date.now();
		}

		audioSamples += downsampled.length;

		const now = Date.now();

		if (now - lastTimingLogTime > 5000) {
			lastTimingLogTime = now;

			const audioSec = audioSamples / SAMPLE_RATE;
			const wallSec = (now - wallStart) / 1000;
			const ratio = wallSec > 0.1 ? audioSec / wallSec : 0;

			log(`悄悄話音訊秒數=${audioSec.toFixed(2)}, ` + `wallSec=${wallSec.toFixed(2)}, ` + `ratio=${ratio.toFixed(2)}`);
		}

		const pcmRms = calculateRms(downsampled);
		const pcmPeak = calculatePeak(downsampled);
		window.showLevel?.(pcmPeak);

		if (SHOW_RMS) {
			const now = Date.now();

			if (now - lastLevelLogTime > 1000) {
				lastLevelLogTime = now;

				log(`${pcmPeak >= 0.98 ? "音量過大" : pcmRms < 0.01 ? "音量過低" : "音量正常"} · 悄悄話 PCM rms=${pcmRms.toFixed(6)}, ` + `peak=${pcmPeak.toFixed(6)}, ` + `ws=${vadWs?.readyState}, ` + `chunks=${sentChunkCount}`);
			}
		}

		if ((pcmRms > 0.0005 || pcmPeak > 0.01) && !hasReceivedAudioInput) {
			hasReceivedAudioInput = true;
			log("已收到悄悄話麥克風音訊");
		}

		appendAndSendContinuousPcm(downsampled);
	};
}

function downsampleTo16k(buffer, inputSampleRate) {
	const outputSampleRate = SAMPLE_RATE;

	if (inputSampleRate === outputSampleRate) {
		return new Float32Array(buffer);
	}

	const sampleRateRatio = inputSampleRate / outputSampleRate;
	const newLength = Math.round(buffer.length / sampleRateRatio);
	const result = new Float32Array(newLength);

	let offsetResult = 0;
	let offsetBuffer = 0;

	while (offsetResult < result.length) {
		const nextOffsetBuffer = Math.round((offsetResult + 1) * sampleRateRatio);

		let accum = 0;
		let count = 0;

		for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
			accum += buffer[i];
			count++;
		}

		result[offsetResult] = count > 0 ? accum / count : 0;

		offsetResult++;
		offsetBuffer = nextOffsetBuffer;
	}

	return result;
}

function calculateRms(buffer) {
	if (!buffer || buffer.length === 0) return 0;

	let sum = 0;

	for (let i = 0; i < buffer.length; i++) {
		sum += buffer[i] * buffer[i];
	}

	return Math.sqrt(sum / buffer.length);
}

function calculatePeak(buffer) {
	if (!buffer || buffer.length === 0) return 0;

	let peak = 0;

	for (let i = 0; i < buffer.length; i++) {
		const value = Math.abs(buffer[i]);
		if (value > peak) peak = value;
	}

	return peak;
}

function appendAndSendContinuousPcm(newPcm) {
	const merged = new Float32Array(pendingPcm.length + newPcm.length);

	merged.set(pendingPcm, 0);
	merged.set(newPcm, pendingPcm.length);

	let offset = 0;

	while (offset + SEND_CHUNK_SIZE <= merged.length) {
		const chunk = merged.slice(offset, offset + SEND_CHUNK_SIZE);

		if (vadWs && vadWs.readyState === WebSocket.OPEN) {
			const safeChunk = new Float32Array(chunk);
			vadWs.send(safeChunk.buffer);

			sentChunkCount++;

			if (sentChunkCount % 100 === 0) {
				log(`已傳送悄悄話 PCM 區塊： ${sentChunkCount}, ws=${vadWs?.readyState}`);
			}
		}

		offset += SEND_CHUNK_SIZE;
	}

	pendingPcm = merged.slice(offset);
}

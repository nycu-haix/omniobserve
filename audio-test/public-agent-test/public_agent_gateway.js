const params = new URLSearchParams(window.location.search);

const JITSI_URL = params.get("jitsiUrl") || window.AGENT_JITSI_URL || "https://meet.jit.si/heiohkwnjr";

const VAD_WS_URL = params.get("apiWsUrl") || window.AGENT_API_WS_URL || "ws://" + window.location.hostname + ":8001/ws/audio";

const AUTO_START = params.get("autoStart") === "true";

const { domain: JITSI_DOMAIN, roomName: ROOM_NAME } = parseJitsiUrl(JITSI_URL);

function parseJitsiUrl(url) {
	const parsed = new URL(url);

	const domain = parsed.hostname;

	// lib-jitsi-meet 不接受大寫 room name，所以統一轉小寫
	const roomName = parsed.pathname.replace(/^\/+/, "").split("/")[0].toLowerCase();

	if (!domain || !roomName) {
		throw new Error("Invalid Jitsi URL: " + url);
	}

	return {
		domain,
		roomName
	};
}

const DEBUG = false;
const SHOW_RMS = false;

let connection = null;
let conference = null;
let audioContext = null;
let vadWs = null;

let hasReceivedAudioInput = false;
let lastLevelLogTime = 0;

let mixerNode = null;
let mixerCompressor = null;
let mixerProcessor = null;
let mixerSilentGain = null;
let mixerPipelineStarted = false;

let mixedAudioSamples = 0;
let mixedWallStart = null;
let lastTimingLogTime = 0;

let pendingPcm = new Float32Array(0);
let sentChunkCount = 0;

const remoteAudioPipelines = new Map();
const participants = new Map();

const logBox = document.getElementById("log");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");

let hasStartedAgent = false;
let isStoppingAgent = false;
let allowPageOutput = true;

function log(message, force = false) {
	console.log(message);

	if (!allowPageOutput && !force) return;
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

	return "client_" + Date.now() + "_" + Math.random().toString(16).slice(2);
}

// log("✅ public_agent_gateway.js version: audio-capturestream-final-001");

if (startBtn) {
	startBtn.addEventListener("click", () => {
		startAgent();
	});
} else {
	console.error("startBtn not found");
}

if (stopBtn) {
	stopBtn.addEventListener("click", () => {
		stopAgent();
	});
}

if (AUTO_START) {
	setTimeout(() => {
		startAgent();
	}, 300);
}

async function startAgent() {
	if (hasStartedAgent) return;

	hasStartedAgent = true;
	isStoppingAgent = false;
	allowPageOutput = true;

	try {
		if (startBtn) startBtn.disabled = true;
		if (stopBtn) stopBtn.disabled = false;

		audioContext = new AudioContext();
		await audioContext.resume();

		log(`Jitsi URL: ${JITSI_URL}`);
		log(`會議名稱：${ROOM_NAME}`);
		log(`音訊 WebSocket：${VAD_WS_URL}`);

		window.showAgentStatus?.("正在連線…", "connecting");
		log("正在連接音訊服務…");
		await connectVadWebSocket();

		if (isStoppingAgent) return;

		// log("Starting Public Agent...");
		startPublicAgent();
	} catch (err) {
		window.showAgentStatus?.(err.name === "SyntaxError" ? "音訊服務網址格式錯誤，請檢查音訊網址。" : "無法啟動公開發言音訊，請檢查會議網址。", "error", false, err.name === "SyntaxError" ? "音訊服務" : "會議程式");
		log("公開發言音訊啟動失敗\n  技術細節：" + (err.message || err), true);
		console.error(err);

		hasStartedAgent = false;

		if (startBtn) startBtn.disabled = true;
		if (stopBtn) stopBtn.disabled = true;
	}
}

async function stopAgent() {
	if (!hasStartedAgent && isStoppingAgent) return;

	log("正在停止公開發言音訊測試…", true);

	isStoppingAgent = true;
	hasStartedAgent = false;

	if (startBtn) startBtn.disabled = false;
	if (stopBtn) stopBtn.disabled = true;

	for (const [, pipeline] of remoteAudioPipelines.entries()) {
		try {
			pipeline.cleanup();
		} catch (err) {
			console.warn("Failed to cleanup audio pipeline:", err);
		}
	}

	remoteAudioPipelines.clear();
	participants.clear();

	if (mixerProcessor) {
		try {
			mixerProcessor.onaudioprocess = null;
			mixerProcessor.disconnect();
		} catch (err) {
			console.warn("Failed to disconnect mixerProcessor:", err);
		}

		mixerProcessor = null;
	}

	if (mixerNode) {
		try {
			mixerNode.disconnect();
		} catch {}

		mixerNode = null;
	}

	if (mixerCompressor) {
		try {
			mixerCompressor.disconnect();
		} catch {}

		mixerCompressor = null;
	}

	if (mixerSilentGain) {
		try {
			mixerSilentGain.disconnect();
		} catch {}

		mixerSilentGain = null;
	}

	mixerPipelineStarted = false;

	if (conference) {
		try {
			conference.leave();
		} catch (err) {
			console.warn("Failed to leave conference:", err);
		}

		conference = null;
	}

	if (connection) {
		try {
			connection.disconnect();
		} catch (err) {
			console.warn("Failed to disconnect Jitsi:", err);
		}

		connection = null;
	}

	if (vadWs) {
		try {
			if (vadWs.readyState === WebSocket.OPEN) {
				vadWs.send(
					JSON.stringify({
						type: "stop",
						source: "browser_public",
						scope: "public",
						agentType: "public agent",
						roomName: ROOM_NAME,
						userId: "public agent",
						displayName: "public agent"
					})
				);
			}
		} catch (err) {
			console.warn("Failed to send stop message:", err);
		}

		try {
			vadWs.close();
		} catch {}

		vadWs = null;
	}

	if (audioContext) {
		try {
			await audioContext.close();
		} catch (err) {
			console.warn("Failed to close audioContext:", err);
		}

		audioContext = null;
	}

	pendingPcm = new Float32Array(0);
	sentChunkCount = 0;
	mixedAudioSamples = 0;
	mixedWallStart = null;
	lastTimingLogTime = 0;
	lastLevelLogTime = 0;
	hasReceivedAudioInput = false;

	window.showAgentStatus?.("測試已停止", "stopped");
	log("公開發言音訊測試已停止", true);

	allowPageOutput = false;
}

function connectVadWebSocket() {
	return new Promise(resolve => {
		let settled = false;

		function finish(message) {
			if (settled) return;

			settled = true;

			if (message) {
				if (!isStoppingAgent && hasStartedAgent) window.showAgentStatus?.("未連上音訊服務，請檢查音訊網址後再試。", "error", false, "音訊服務");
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
				if (conference?.isJoined?.()) window.showAgentStatus?.("已加入會議，正在接收公開發言音訊。", "running", false, "音訊服務");
				else window.showAgentStatus?.("已連上音訊服務，正在加入會議。", "pending", false, "音訊服務");
			}

			vadWs.send(
				JSON.stringify({
					type: "start",
					source: "browser_public",
					scope: "public",
					agentType: "public_browser",
					roomName: ROOM_NAME,
					participantId: "public agent",
					userId: "public agent",
					displayName: "public agent",
					clientId: makeClientId()
				})
			);

			finish();
		};

		vadWs.onerror = err => {
			console.error("WebSocket error:", err);
			finish("未連上音訊服務，繼續測試會議連線");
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
			if (event.target === vadWs && hasStartedAgent && !isStoppingAgent) window.showAgentStatus?.("音訊服務已中斷，請檢查音訊網址後再試。", "error", false, "音訊服務");
			debug("WebSocket closed");
		};

		setTimeout(() => {
			if (!vadWs || vadWs.readyState !== WebSocket.OPEN) {
				finish("音訊服務連線逾時，繼續測試會議連線");
			}
		}, 1500);
	});
}

function startPublicAgent() {
	JitsiMeetJS.init();

	const options = buildJitsiOptions();

	// log("Jitsi options: " + JSON.stringify(options, null, 2));

	connection = new JitsiMeetJS.JitsiConnection(null, null, options);

	connection.addEventListener(JitsiMeetJS.events.connection.CONNECTION_ESTABLISHED, onConnectionSuccess);

	connection.addEventListener(JitsiMeetJS.events.connection.CONNECTION_FAILED, err => {
		if (isStoppingAgent) return;

		window.showAgentStatus?.("無法連上 Jitsi 會議，請檢查會議網址與網路。", "error");
		log("Jitsi 連線失敗\n  技術細節：" + JSON.stringify(err));
		console.error("Jitsi connection failed:", err);
		console.error("Jitsi options:", options);
	});

	connection.addEventListener(JitsiMeetJS.events.connection.CONNECTION_DISCONNECTED, () => {
		if (isStoppingAgent) return;

		window.showAgentStatus?.("無法連上 Jitsi 會議，請檢查會議網址與網路。", "error");
		log("Jitsi 連線已中斷");
	});

	connection.connect();
}

function normalizeServiceUrl(url) {
	if (!url) return null;

	let finalUrl = url;

	if (finalUrl.startsWith("//")) {
		if (finalUrl.includes("xmpp-websocket")) {
			finalUrl = (window.location.protocol === "https:" ? "wss:" : "ws:") + finalUrl;
		} else {
			finalUrl = window.location.protocol + finalUrl;
		}
	}

	finalUrl = finalUrl.replace("{roomName}", encodeURIComponent(ROOM_NAME));

	if (!/[?&]room=/.test(finalUrl)) {
		finalUrl += (finalUrl.includes("?") ? "&" : "?") + "room=" + encodeURIComponent(ROOM_NAME);
	}

	return finalUrl;
}

function buildJitsiOptions() {
	const serverConfig = window.config || {};

	const hosts = {
		...(serverConfig.hosts || {}),
		domain: serverConfig.hosts?.domain || JITSI_DOMAIN,
		muc: serverConfig.hosts?.muc || `conference.${JITSI_DOMAIN}`
	};

	let serviceUrl = null;

	if (serverConfig.websocket) {
		serviceUrl = normalizeServiceUrl(serverConfig.websocket);
	} else if (serverConfig.bosh) {
		serviceUrl = normalizeServiceUrl(serverConfig.bosh);
	} else {
		serviceUrl = `wss://${JITSI_DOMAIN}/xmpp-websocket?room=${encodeURIComponent(ROOM_NAME)}`;
	}

	return {
		hosts,
		serviceUrl,
		clientNode: "http://jitsi.org/jitsimeet",
		deploymentInfo: serverConfig.deploymentInfo || {}
	};
}

function onConnectionSuccess() {
	log("已連上 Jitsi");

	try {
		// log("Before initJitsiConference");

		conference = connection.initJitsiConference(ROOM_NAME, {
			p2p: {
				enabled: false
			}
		});

		// log("✅ Conference object created");
	} catch (err) {
		window.showAgentStatus?.("無法連上 Jitsi 會議，請檢查會議網址與網路。", "error");
		log("Jitsi 會議初始化失敗\n  技術細節：" + (err.message || err));
		console.error(err);
		return;
	}

	conference.on(JitsiMeetJS.events.conference.CONFERENCE_JOINED, () => {
		if (vadWs?.readyState === WebSocket.OPEN) window.showAgentStatus?.("已加入會議，正在接收公開發言音訊。", "running");
		else window.showAgentStatus?.("已加入會議，但無法傳送音訊。請檢查音訊服務後再試。", "error", false, "音訊服務");
		// log(`✅ Joined conference: ${ROOM_NAME}`);

		try {
			conference.setDisplayName("Public Audio Agent");
		} catch (err) {
			log("無法設定顯示名稱\n  技術細節：" + err.message);
		}
		addLocalMicTrackForReceivingTest();

		setTimeout(() => {
			try {
				const ps = conference.getParticipants?.() || [];
				// log(`👥 participants count=${ps.length}`);

				for (const p of ps) {
					// log(
					//   `👥 participant id=${p.getId?.()}, ` +
					//   `name=${p.getDisplayName?.()}`
					// );
				}
			} catch (err) {
				debug("Failed to list participants: " + err.message);
			}
		}, 2000);
	});

	conference.on(JitsiMeetJS.events.conference.CONFERENCE_FAILED, error => {
		window.showAgentStatus?.("無法連上 Jitsi 會議，請檢查會議網址與網路。", "error");
		log("會議連線失敗\n  技術細節：" + JSON.stringify(error));
		console.error("Conference failed:", error);
	});

	conference.on(JitsiMeetJS.events.conference.CONFERENCE_LEFT, () => {
		if (isStoppingAgent) return;
		window.showAgentStatus?.("已離開 Jitsi 會議，停止接收公開發言音訊。", "error");
		log("已離開會議");
	});

	conference.on(JitsiMeetJS.events.conference.USER_JOINED, (id, participant) => {
		const displayName = participant?.getDisplayName?.() || participant?.getProperty?.("displayName") || "unknown";

		participants.set(id, {
			participantId: id,
			displayName
		});

		log(`參與者已加入：id=${id}, name=${displayName}`);
	});

	conference.on(JitsiMeetJS.events.conference.USER_LEFT, id => {
		const participantInfo = participants.get(id);
		const displayName = participantInfo?.displayName || "unknown";

		log(`參與者已離開：id=${id}, name=${displayName}`);

		const pipeline = remoteAudioPipelines.get(id);

		if (pipeline) {
			pipeline.cleanup();
			remoteAudioPipelines.delete(id);
		}

		participants.delete(id);
	});

	conference.on(JitsiMeetJS.events.conference.TRACK_ADDED, track => {
		const mst = track.getTrack?.();

		// log(
		//   `TRACK_ADDED: type=${track.getType()}, ` +
		//   `local=${track.isLocal()}, ` +
		//   `jitsiMuted=${track.isMuted?.()}, ` +
		//   `mediaMuted=${mst?.muted}, ` +
		//   `mediaReadyState=${mst?.readyState}, ` +
		//   `participant=${track.getParticipantId?.()}`
		// );

		onTrackAdded(track);
	});

	conference.on(JitsiMeetJS.events.conference.TRACK_REMOVED, track => {
		stopRemoteAudioPipeline(track);
	});

	conference.on(JitsiMeetJS.events.conference.TRACK_MUTE_CHANGED, track => {
		const mst = track.getTrack?.();

		log(
			`🎚️ TRACK_MUTE_CHANGED: ` +
				`type=${track.getType()}, ` +
				`local=${track.isLocal()}, ` +
				`jitsiMuted=${track.isMuted?.()}, ` +
				`mediaMuted=${mst?.muted}, ` +
				`mediaReadyState=${mst?.readyState}, ` +
				`participant=${track.getParticipantId?.()}`
		);
	});

	log("正在加入會議…");

	try {
		conference.join();
		// log("conference.join() called");
	} catch (err) {
		window.showAgentStatus?.("加入 Jitsi 會議失敗，請檢查會議設定。", "error");
		log("加入會議失敗\n  技術細節：" + (err.message || err));
		console.error(err);
	}
}

function onTrackAdded(track) {
	if (isStoppingAgent) return;

	const type = track.getType();
	const isLocal = track.isLocal();

	if (isLocal) return;
	if (type !== "audio") return;

	const participantId = track.getParticipantId();
	const mediaStreamTrack = track.getTrack();

	if (!participantId || !mediaStreamTrack) {
		debug("Invalid remote audio track");
		return;
	}

	attachJitsiAudioLevelDebug(track);

	const newTrackId = mediaStreamTrack.id;
	const oldPipeline = remoteAudioPipelines.get(participantId);

	if (oldPipeline && oldPipeline.mediaStreamTrackId === newTrackId) {
		debug(`Duplicate audio track ignored: participant=${participantId}, trackId=${newTrackId}`);
		return;
	}

	const participantInfo = participants.get(participantId);
	const displayName = participantInfo?.displayName || "unknown";

	log(`🎧 Remote audio received from ` + `name=${displayName}, trackId=${newTrackId}`);

	startRemoteAudioPipeline(track);
}

function attachJitsiAudioLevelDebug(track) {
	try {
		const trackEvents = JitsiMeetJS.events?.track;

		if (!trackEvents?.TRACK_AUDIO_LEVEL_CHANGED) {
			return;
		}

		track.addEventListener(trackEvents.TRACK_AUDIO_LEVEL_CHANGED, level => {
			if (level > 0.001) {
				// log(
				//   `📈 Jitsi track audio level=${level.toFixed(4)}, ` +
				//   `participant=${track.getParticipantId?.()}`
				// );
			}
		});
	} catch (err) {
		debug("Cannot attach TRACK_AUDIO_LEVEL_CHANGED: " + err.message);
	}
}

function ensureMixedAudioPipeline() {
	if (mixerPipelineStarted) return;

	mixerNode = audioContext.createGain();
	mixerNode.gain.value = 1.0;

	mixerCompressor = audioContext.createDynamicsCompressor();
	mixerCompressor.threshold.value = -24;
	mixerCompressor.knee.value = 30;
	mixerCompressor.ratio.value = 12;
	mixerCompressor.attack.value = 0.003;
	mixerCompressor.release.value = 0.25;

	mixerProcessor = audioContext.createScriptProcessor(4096, 1, 1);

	mixerSilentGain = audioContext.createGain();

	// 讓 processor 持續被拉動，但避免輸出太大聲。
	// 如果你想聽 mixer output debug，可以暫時改成 1.0。
	mixerSilentGain.gain.value = 0.00001;

	mixerNode.connect(mixerCompressor);
	mixerCompressor.connect(mixerProcessor);
	mixerProcessor.connect(mixerSilentGain);
	mixerSilentGain.connect(audioContext.destination);

	mixerProcessor.onaudioprocess = event => {
		if (isStoppingAgent || !hasStartedAgent) return;

		const input = event.inputBuffer.getChannelData(0);

		const downsampled = downsampleTo16k(input, audioContext.sampleRate);

		if (mixedWallStart === null) {
			mixedWallStart = Date.now();
		}

		mixedAudioSamples += downsampled.length;

		const now = Date.now();

		if (now - lastTimingLogTime > 5000) {
			lastTimingLogTime = now;

			const audioSec = mixedAudioSamples / 16000;
			const wallSec = (now - mixedWallStart) / 1000;
			const ratio = wallSec > 0.1 ? audioSec / wallSec : 0;

			// log(
			//   `⏱️ audioSec=${audioSec.toFixed(2)}, ` +
			//   `wallSec=${wallSec.toFixed(2)}, ` +
			//   `ratio=${ratio.toFixed(2)}`
			// );
		}

		const pcmRms = calculateRms(downsampled);
		const pcmPeak = calculatePeak(downsampled);
		window.showLevel?.(pcmPeak);

		if (SHOW_RMS) {
			const now = Date.now();

			if (now - lastLevelLogTime > 1000) {
				lastLevelLogTime = now;

				log(`${pcmPeak >= 0.98 ? "音量過大" : pcmRms < 0.01 ? "音量過低" : "音量正常"} · pcm rms=${pcmRms.toFixed(6)}, ` + `peak=${pcmPeak.toFixed(6)}, ` + `ws=${vadWs?.readyState}, ` + `chunks=${sentChunkCount}`);
			}
		}

		if ((pcmRms > 0.0005 || pcmPeak > 0.01) && !hasReceivedAudioInput) {
			hasReceivedAudioInput = true;
			// log("✅ 成功接收到 non-silent public audio input");
		}

		appendAndSendContinuousPcm(downsampled);
	};

	mixerPipelineStarted = true;

	// log(
	//   `✅ Mixed public audio pipeline started, ` +
	//   `browser sampleRate=${audioContext.sampleRate}`
	// );
}

function startRemoteAudioPipeline(track) {
	const participantId = track.getParticipantId();
	const mediaStreamTrack = track.getTrack();

	if (!participantId || !mediaStreamTrack) {
		debug("Invalid remote audio track");
		return;
	}

	const newTrackId = mediaStreamTrack.id;
	const oldPipeline = remoteAudioPipelines.get(participantId);

	if (oldPipeline) {
		if (oldPipeline.mediaStreamTrackId === newTrackId) {
			debug(`Same audio track ignored for participant=${participantId}`);
			return;
		}

		log(`🧹 Cleaning old pipeline for participant=${participantId}, ` + `oldTrackId=${oldPipeline.mediaStreamTrackId}, newTrackId=${newTrackId}`);

		oldPipeline.cleanup();
		remoteAudioPipelines.delete(participantId);
	}

	const cleanupPipeline = startAudioElementPipeline(track, participantId);

	remoteAudioPipelines.set(participantId, {
		track,
		mediaStreamTrackId: newTrackId,
		cleanup: cleanupPipeline
	});

	// log(
	//   `✅ Started audio element pipeline for ` +
	//   `participant=${participantId}, trackId=${newTrackId}`
	// );
}

function stopRemoteAudioPipeline(track) {
	if (track.isLocal()) return;
	if (track.getType() !== "audio") return;

	const participantId = track.getParticipantId();

	if (!participantId) return;

	const pipeline = remoteAudioPipelines.get(participantId);

	if (!pipeline) return;

	if (pipeline.track !== track) {
		debug(`Ignored old removed track for participant=${participantId}`);
		return;
	}

	pipeline.cleanup();
	remoteAudioPipelines.delete(participantId);

	debug(`Stopped audio pipeline for participant=${participantId}`);
}

function startAudioElementPipeline(jitsiTrack, participantId) {
	ensureMixedAudioPipeline();

	const mediaStreamTrack = jitsiTrack.getTrack();

	if (!mediaStreamTrack) {
		log(`❌ No MediaStreamTrack for participant=${participantId}`);
		return function cleanup() {};
	}

	// log(
	//   `🎙️ Track status for audio element pipeline: ` +
	//   `enabled=${mediaStreamTrack.enabled}, ` +
	//   `muted=${mediaStreamTrack.muted}, ` +
	//   `readyState=${mediaStreamTrack.readyState}, ` +
	//   `id=${mediaStreamTrack.id}`
	// );

	const audioElement = document.createElement("audio");
	audioElement.autoplay = true;
	audioElement.playsInline = true;

	// Debug 階段先顯示出來，確認 Public Agent 頁面是否真的聽得到聲音。
	// 若確認正常，可改成 muted=true / display=none。
	audioElement.muted = false;
	audioElement.volume = 1.0;
	audioElement.controls = true;
	audioElement.style.display = "block";
	audioElement.style.marginTop = "12px";

	document.body.appendChild(audioElement);

	try {
		jitsiTrack.attach(audioElement);
		// log("✅ Jitsi track attached to audio element");
	} catch (err) {
		window.showAgentStatus?.("無法接收 Jitsi 音軌，請檢查會議連線。", "error");
		log("無法接收 Jitsi 音軌\n  技術細節：" + err.message);

		return function cleanup() {
			try {
				audioElement.remove();
			} catch {}
		};
	}

	const trackGain = audioContext.createGain();
	trackGain.gain.value = 1.0;

	let source = null;
	let capturedStream = null;

	audioElement
		.play()
		.then(() => {
			// log("▶️ remote audio element playing");

			setTimeout(() => {
				// log(
				//   `🎧 audioElement state: ` +
				//   `paused=${audioElement.paused}, ` +
				//   `muted=${audioElement.muted}, ` +
				//   `volume=${audioElement.volume}, ` +
				//   `readyState=${audioElement.readyState}, ` +
				//   `currentTime=${audioElement.currentTime.toFixed(2)}`
				// );
			}, 2000);

			try {
				if (typeof audioElement.captureStream === "function") {
					capturedStream = audioElement.captureStream();

					const capturedTracks = capturedStream.getAudioTracks();

					// log(
					//   `🎧 captureStream audioTracks=` +
					//   capturedTracks.length
					// );

					capturedTracks.forEach(t => {
						// log(
						//   `🎧 captured track: id=${t.id}, ` +
						//   `enabled=${t.enabled}, muted=${t.muted}, ` +
						//   `readyState=${t.readyState}`
						// );

						t.onmute = () => {
							log(`🔇 captured track muted: ${t.id}`);
						};

						t.onunmute = () => {
							log(`🔊 captured track unmuted: ${t.id}`);
						};

						t.onended = () => {
							log(`🛑 captured track ended: ${t.id}`);
						};
					});

					source = audioContext.createMediaStreamSource(capturedStream);
					source.connect(trackGain);
					trackGain.connect(mixerNode);

					// log(
					//   `✅ audioElement.captureStream connected to WebAudio mixer: ` +
					//   `participant=${participantId}`
					// );
				} else {
					source = audioContext.createMediaElementSource(audioElement);
					source.connect(trackGain);
					trackGain.connect(mixerNode);

					log(`✅ createMediaElementSource connected to WebAudio mixer: ` + `participant=${participantId}`);
				}
			} catch (err) {
				window.showAgentStatus?.("無法處理公開發言音訊，請檢查音訊設定。", "error");
				log("無法處理音訊\n  技術細節：" + err.message);
				console.error(err);
			}
		})
		.catch(err => {
			window.showAgentStatus?.("瀏覽器無法播放遠端音訊，請允許此網站播放聲音。", "error");
			log("無法播放遠端音訊\n  技術細節：" + err.message);
		});

	mediaStreamTrack.onmute = () => {
		log(`🔇 remote mediaStreamTrack muted: participant=${participantId}`);
	};

	mediaStreamTrack.onunmute = () => {
		log(`🔊 remote mediaStreamTrack unmuted: participant=${participantId}`);
	};

	mediaStreamTrack.onended = () => {
		log(`🛑 remote mediaStreamTrack ended: participant=${participantId}`);
	};

	return function cleanup() {
		mediaStreamTrack.onmute = null;
		mediaStreamTrack.onunmute = null;
		mediaStreamTrack.onended = null;

		try {
			if (capturedStream) {
				capturedStream.getTracks().forEach(t => {
					t.onmute = null;
					t.onunmute = null;
					t.onended = null;
					t.stop?.();
				});
			}
		} catch {}

		try {
			if (source) source.disconnect();
		} catch {}

		try {
			trackGain.disconnect();
		} catch {}

		try {
			jitsiTrack.detach(audioElement);
		} catch {}

		try {
			audioElement.pause();
		} catch {}

		try {
			audioElement.remove();
		} catch {}

		log(`🧹 Audio element pipeline cleaned: participant=${participantId}`);
	};
}

function downsampleTo16k(buffer, inputSampleRate) {
	const outputSampleRate = 16000;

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

	while (offset + 512 <= merged.length) {
		const chunk = merged.slice(offset, offset + 512);

		if (vadWs && vadWs.readyState === WebSocket.OPEN) {
			const safeChunk = new Float32Array(chunk);
			vadWs.send(safeChunk.buffer);

			sentChunkCount++;

			if (sentChunkCount % 100 === 0) {
				// log(`📤 sent PCM chunks: ${sentChunkCount}, ws=${vadWs?.readyState}`);
			}
		}

		offset += 512;
	}

	pendingPcm = merged.slice(offset);
}

function injectTestToneToMixer() {
	if (!audioContext) {
		log("❌ audioContext not ready");
		return;
	}

	ensureMixedAudioPipeline();

	const osc = audioContext.createOscillator();
	const gain = audioContext.createGain();

	osc.frequency.value = 440;
	gain.gain.value = 0.05;

	osc.connect(gain);
	gain.connect(mixerNode);

	osc.start();

	log("🧪 Test tone injected to mixer");

	setTimeout(() => {
		try {
			osc.stop();
		} catch {}

		try {
			osc.disconnect();
		} catch {}

		try {
			gain.disconnect();
		} catch {}

		log("🧪 Test tone stopped");
	}, 3000);
}

window.injectTestToneToMixer = injectTestToneToMixer;

async function addLocalMicTrackForReceivingTest() {
	try {
		if (!conference) {
			log("⚠️ Cannot add local mic track: conference not ready");
			return;
		}

		// log("🎙️ Creating local mic track for receiving test...");

		const tracks = await JitsiMeetJS.createLocalTracks({
			devices: ["audio"]
		});

		const audioTrack = tracks.find(t => t.getType() === "audio");

		if (!audioTrack) {
			window.showAgentStatus?.("Jitsi 未取得本機音軌，請確認麥克風已連接。", "error", false, "麥克風");
			log("未取得本機音軌");
			return;
		}

		try {
			await audioTrack.mute();
			// log("🔇 Local mic track muted");
		} catch (err) {
			window.showAgentStatus?.("本機麥克風靜音失敗，請停止測試並檢查裝置。", "error", false, "麥克風");
			log("麥克風靜音失敗\n  技術細節：" + err.message);
		}

		await conference.addTrack(audioTrack);

		// log("✅ Local mic track added to conference");
	} catch (err) {
		const cause = err.gum?.error?.name || err.name || "";
		const message = /NotAllowed|PERMISSION_DENIED|permission_denied/i.test(cause)
			? "麥克風權限遭拒，請允許此網站存取麥克風。"
			: /NotFound|NOT_FOUND/i.test(cause)
				? "找不到麥克風，請連接裝置後再試。"
				: "Jitsi 無法加入本機音軌，請檢查麥克風與會議設定。";
		window.showAgentStatus?.(message, "error", false, "麥克風");
		log("加入本機音軌失敗\n  技術細節：" + (err.message || err));
		console.error(err);
	}
}

window.addLocalMicTrackForReceivingTest = addLocalMicTrackForReceivingTest;

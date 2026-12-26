/*
 * omni_agent_gateway.js
 *
 * Design:
 * - One real participant browser = one LocalMicAgent.
 * - Public/private audio is captured from that participant's browser microphone.
 * - Jitsi iframe only handles meeting UI and mute state; it is NOT used as the audio source.
 *
 * Public mode:
 *   - Jitsi mic unmuted  => send this browser mic as scope=public
 *   - Jitsi mic muted    => stop sending public audio
 *
 * Private mode:
 *   - force Jitsi mic muted
 *   - send this browser mic as scope=private
 *
 * Backend WebSocket default:
 *   ws://localhost:8000/sessions/{roomName}/audio-stream?participant_id={userId}
 */

(() => {
  "use strict";

  const VERSION = "participant-browser-mic-public-input-003";

  const params = new URLSearchParams(window.location.search);
  const APP_DEFAULTS = window.OMNI_DEFAULTS || {};

  const DEFAULT_ROOM_NAME =
    APP_DEFAULTS.roomName || "lost-at-sea";

  const DEFAULT_JITSI_BASE_URL =
    APP_DEFAULTS.jitsiBaseUrl || "https://meet.omni.observe.tw";

  const DEFAULT_JITSI_URL =
    APP_DEFAULTS.jitsiUrl ||
    buildDefaultJitsiUrl(
        DEFAULT_ROOM_NAME,
        APP_DEFAULTS.displayName || APP_DEFAULTS.userId || "anonymous"
    );

  const DEFAULT_API_BASE_WS_URL =
    APP_DEFAULTS.apiBaseWsUrl || "ws://" + window.location.hostname + ":8001";

  const DEFAULT_TRANSCRIPT_BASE_WS_URL =
    APP_DEFAULTS.transcriptBaseWsUrl || "ws://" + window.location.hostname + ":8000";

  const SAMPLE_RATE = 16000;
  const SEND_CHUNK_SIZE = 512;
  const PROCESSOR_BUFFER_SIZE = 4096;

  const DEBUG = params.get("debug") === "true";
  const SHOW_RMS = params.get("showRms") === "true";

  const DEFAULT_MODE = normalizeMode(
    params.get("mode") ||
    APP_DEFAULTS.mode ||
    "public"
  );

  const AUTO_JOIN = params.has("autoJoin")
    ? params.get("autoJoin") !== "false"
    : APP_DEFAULTS.autoJoin !== false;

  let selectedMode = DEFAULT_MODE;
  let recognized = false;
  let testedMode = null;
  let tested = false;
  const failures = new Map();
  let ui = null;
  let jitsiController = null;
  let localMicAgent = null;

  const state = {
    mode: DEFAULT_MODE,
    jitsiJoined: false,
    joining: false,
    joinFailed: false,
    jitsiMicMuted: true,
    applyingRoute: false,
    routePending: false,
    autoUnmuteOnceOnPublic: false
  };

  document.addEventListener("DOMContentLoaded", () => {
    boot();
  });

  if (document.readyState === "interactive" || document.readyState === "complete") {
    setTimeout(() => {
      if (!ui) boot();
    }, 0);
  }

  function boot() {
    if (ui) return;

    ui = createUi();

    const initialConfig = readInitialConfig();

    ui.roomNameInput.value = initialConfig.roomName;
    ui.jitsiUrlInput.value = initialConfig.jitsiUrl;
    ui.apiWsUrlInput.value = initialConfig.apiWsUrl;
    ui.transcriptWsUrlInput.value = initialConfig.transcriptWsUrl;
    ui.userIdInput.value = initialConfig.userId;
    ui.displayNameInput.value = initialConfig.displayName;

    localMicAgent = new LocalMicAgent({
      getConfig,
      log,
      debug,
      onStatusChange: updateUiState
    });

    jitsiController = new JitsiIframeController({
      getConfig,
      log,
      debug,
      onJoined: async () => {
        state.jitsiJoined = true;
        state.joinFailed = false;
        state.joining = false;
        showMeetingStatus("");
        await refreshJitsiMicStatus();
        await applyAgentRouting("jitsi joined");
      },
      onLeft: async () => {
        state.jitsiJoined = false;
        state.joining = false;
        if (!state.joinFailed) showMeetingStatus("已離開 Jitsi 會議。");
        meetingNotice("");
        state.jitsiMicMuted = true;
        await localMicAgent.stop();
        updateUiState();
      },
      onAudioMuteStatusChanged: async (muted) => {
        state.jitsiMicMuted = muted;
        log(`Jitsi 麥克風${muted ? "已靜音" : "已開啟"}`);
        await applyAgentRouting("jitsi mic changed");
      }
    });

    bindUiEvents();
    ui.applyConfigBtn.disabled = false;
    showMeetingStatus(AUTO_JOIN ? "正在準備加入 Jitsi 會議…" : "已就緒，可加入 Jitsi 會議。");
    updateUiState();

    window.omniAgent = {
      joinMeeting: () => joinMeeting(),
      leaveMeeting: () => leaveMeeting(),
      switchToPublic: () => switchMode("public"),
      switchToPrivate: () => switchMode("private"),
      stopAgent: () => localMicAgent.stop(),
      getConfig,
      getState: () => ({ ...state })
    };

    log(`音訊程式已載入： ${VERSION}`);
    log(`會議名稱：${getConfig().roomName}`);
    log(`Jitsi 會議網址：${getConfig().jitsiUrl}`);
    log(`音訊 WebSocket：${getConfig().apiWsUrl}`);
    log(`逐字稿 WebSocket：${getConfig().transcriptWsUrl}`);
    log(`初始模式：${state.mode === "public" ? "公開發言" : "悄悄話"}`);

    if (AUTO_JOIN) {
      setTimeout(() => {
        joinMeeting();
      }, 300);
    }
  }

  function readInitialConfig() {
    const jitsiUrl =
      params.get("jitsiUrl") ||
      window.AGENT_JITSI_URL ||
      localStorageGet("omni.jitsiUrl", "") ||
      APP_DEFAULTS.jitsiUrl ||
      DEFAULT_JITSI_URL;

    const roomNameFromJitsiUrl = parseRoomNameFromUrl(jitsiUrl);
    const roomNameFromPath = getRoomNameFromPath();

    const roomName = normalizeRoomName(
      params.get("roomName") ||
      window.AGENT_ROOM_NAME ||
      localStorageGet("omni.roomName", "") ||
      APP_DEFAULTS.roomName ||
      roomNameFromJitsiUrl ||
      roomNameFromPath ||
      DEFAULT_ROOM_NAME
    );

    const userId =
      params.get("userId") ||
      window.AGENT_USER_ID ||
      localStorageGet("omni.userId", "") ||
      APP_DEFAULTS.userId ||
      getOrCreateAnonymousUserId();

    const displayName =
      params.get("displayName") ||
      window.AGENT_DISPLAY_NAME ||
      localStorageGet("omni.displayName", "") ||
      APP_DEFAULTS.displayName ||
      userId;

    const apiWsUrl =
      params.get("apiWsUrl") ||
      window.AGENT_API_WS_URL ||
      APP_DEFAULTS.apiWsUrl ||
      "";

    const transcriptWsUrl =
      params.get("transcriptWsUrl") ||
      window.AGENT_TRANSCRIPT_WS_URL ||
      localStorageGet("omni.transcriptWsUrl", "") ||
      APP_DEFAULTS.transcriptWsUrl ||
      "";

    return {
      roomName,
      jitsiUrl,
      apiWsUrl,
      transcriptWsUrl,
      userId,
      displayName
    };
  }

  function getConfig() {
    const jitsiUrl =
      ui.jitsiUrlInput.value.trim() ||
      DEFAULT_JITSI_URL;

    const roomName = normalizeRoomName(
      ui.roomNameInput.value.trim() ||
      parseRoomNameFromUrl(jitsiUrl) ||
      DEFAULT_ROOM_NAME
    );

    const userId =
      ui.userIdInput.value.trim() ||
      getOrCreateAnonymousUserId();

    const displayName =
      ui.displayNameInput.value.trim() ||
      userId ||
      "anonymous";

    const apiWsUrl =
      ui.apiWsUrlInput.value.trim() ||
      buildDefaultApiWsUrl(roomName, userId);

    const transcriptWsUrl =
      ui.transcriptWsUrlInput.value.trim() ||
      buildDefaultTranscriptWsUrl(roomName, userId);

    return {
      roomName,
      jitsiUrl,
      apiWsUrl,
      transcriptWsUrl,
      userId,
      displayName
    };
  }

  function bindUiEvents() {
    ui.applyConfigBtn.addEventListener("click", async () => {
      await applyConfigFromUi();
    });

    ui.joinBtn.addEventListener("click", joinMeeting);
    ui.leaveBtn.addEventListener("click", leaveMeeting);

    for (const [button, mode] of [[ui.publicModeBtn, "public"], [ui.privateModeBtn, "private"]]) {
      button.addEventListener("click", () => {
        selectedMode = mode;
        updateUiState();
      });
    }

    ui.independentBtn.addEventListener("click", async () => {
      await switchMode("private");
      revealFailedTest();
    });
    ui.startModeBtn.addEventListener("click", async () => {
      await switchMode(ui.startModeBtn.dataset.mode);
      revealFailedTest();
    });

    document.getElementById("retryBtn").onclick = async () => {
      if (state.joining) return;
      if (jitsiController.api) await leaveMeeting();
      document.getElementById("jitsi-external-api-script")?.remove();
      state.joinFailed = false;
      await joinMeeting();
    };
    document.getElementById("retryMicBtn").onclick = async () => {
      await localMicAgent.stop();
      await applyAgentRouting("retry");
      revealFailedTest();
    };
    const settings = ui.apiWsUrlInput.closest("details");
    settings.addEventListener("toggle", () => {
      if (!settings.open) settings.after(ui.applyConfigBtn);
      updateRecovery();
    });
    for (const [id, field] of [["audioSettingsBtn", ui.apiWsUrlInput], ["transcriptSettingsBtn", ui.transcriptWsUrlInput]]) {
      document.getElementById(id).onclick = () => {
        settings.open = true;
        field.closest("label").after(ui.applyConfigBtn);
        updateRecovery();
        field.focus({ preventScroll: true });
        field.scrollIntoView({ block: "center" });
      };
    }

    ui.stopAgentBtn.addEventListener("click", async () => {
      await localMicAgent.stop();
      updateUiState();
    });

    ui.refreshMicBtn.addEventListener("click", async () => {
      await refreshJitsiMicStatus();
      await applyAgentRouting("manual refresh");
    });

    ui.clearLogBtn.addEventListener("click", () => {
      ui.logBox.textContent = "";
    });

    ui.userIdInput.addEventListener("change", () => {
      localStorageSet("omni.userId", ui.userIdInput.value.trim());
      if (!ui.apiWsUrlInput.value.trim()) updateUiState();
    });

    ui.displayNameInput.addEventListener("change", () => {
      localStorageSet("omni.displayName", ui.displayNameInput.value.trim());
    });

    ui.roomNameInput.addEventListener("change", () => {
      localStorageSet("omni.roomName", ui.roomNameInput.value.trim());
      if (!ui.apiWsUrlInput.value.trim()) updateUiState();
    });
  }

  function revealFailedTest() {
    if (!failures.size || document.activeElement?.closest("details, input")) return;
    const result = document.getElementById("testResult");
    if (result.getBoundingClientRect().top < 0 || document.getElementById("recovery").getBoundingClientRect().bottom > innerHeight) result.scrollIntoView({ block: "start" });
  }

  function updateRecovery() {
    const recovery = document.getElementById("recovery");
    const result = document.getElementById("testResult");
    const agent = localMicAgent;
    const failed = failures.size > 0;
    recovery.hidden = !failed;
    // After a failure the target belongs next to the settings that would change it.
    document.getElementById(failed ? "settingsTitle" : "meetingNotice").after(document.getElementById("testTarget"));
    ui.joinBtn.hidden = state.joinFailed;
    ui.applyConfigBtn.textContent = shouldRetryAudio() ? "套用設定並重試音訊" : "套用設定";
    document.getElementById("jitsiContainer").hidden = state.joinFailed;
    document.getElementById("jitsiFailure").hidden = !state.joinFailed;

    // Without a microphone the transcript connection cannot be judged. Whether it closes before or after the microphone
    // fails is chance, so it never counts as a failure of its own then.
    const isUnverified = name => name === "逐字稿" && failures.has("麥克風");
    const toCheck = [...failures.keys()].filter(name => !isUnverified(name));

    let verdict = tested ? "已停止，未收到逐字稿" : "尚未測試";
    if (!tested && state.joining) verdict = "準備中，正在加入會議";
    if (agent.running) verdict = "測試中，等待逐字稿";
    if (recognized) verdict = "通過，已收到逐字稿";
    if (failed) {
      const summary = toCheck.length === 1 ? toCheck[0] : toCheck.length + " 項需檢查";
      verdict = (recognized ? "辨識成功，但" : "") + "未通過：" + summary;
    }
    result.dataset.failed = String(failed);
    const outcome = document.createElement("span");
    outcome.textContent = verdict;
    result.replaceChildren((testedMode ? modeLabel(testedMode) : "") + "測試結果 · ", outcome);

    const connected = socket => socket?.readyState === WebSocket.OPEN ? "已連線" : socket?.readyState === WebSocket.CONNECTING ? "連線中" : "未連線";
    const status = {
      會議程式: state.jitsiJoined ? "已加入" : state.joining ? "加入中" : "未加入",
      音訊服務: tested ? connected(agent.ws) : "尚未測試",
      逐字稿: tested ? connected(agent.transcriptWs) : "尚未測試",
      麥克風: agent.micStream ? "已開啟" : tested ? "未開啟" : "尚未測試"
    };
    const summary = document.getElementById("connectionSummary");
    summary.hidden = failed || !tested;
    summary.textContent = `音訊服務 · ${status.音訊服務}　逐字稿 · ${status.逐字稿}`;
    for (const row of recovery.querySelectorAll(".service")) {
      const name = row.dataset.service;
      const cause = isUnverified(name) ? undefined : failures.get(name);
      const label = row.querySelector("strong");
      label.textContent = cause ? "失敗" : isUnverified(name) ? "尚未確認" : status[name];
      label.classList.toggle("failed", Boolean(cause));
      row.querySelector("p").textContent = cause || (isUnverified(name) ? "麥克風恢復後再檢查。" : "");
      row.querySelector("button").hidden = !cause;
    }
    // Independent private tests can recover without first joining Jitsi.
    const priority = (testedMode || selectedMode) === "private"
      ? ["retryMicBtn", "audioSettingsBtn", "transcriptSettingsBtn", "retryBtn"]
      : ["retryBtn", "retryMicBtn", "audioSettingsBtn", "transcriptSettingsBtn"];
    const checks = priority.map(id => document.getElementById(id));
    const actions = [...checks, ui.startModeBtn, ui.stopAgentBtn, ui.joinBtn, ui.refreshMicBtn];
    const primary = actions.find(button => (!button.disabled || button.classList.contains("pending")) && !button.hidden);
    for (const button of actions) button.classList.toggle("primary", button === primary);
    if (failed && checks.includes(primary)) {
      const title = document.getElementById("checklistTitle");
      title.textContent = "建議先檢查" + primary.parentElement.dataset.service;
      if (title.nextElementSibling !== primary.parentElement) title.after(primary.parentElement);
    }
  }

  function showMeetingStatus(message) {
    if (state.joinFailed) failures.set("會議程式", message);
    else failures.delete("會議程式");
    document.getElementById("meetingNotice").textContent = state.joinFailed ? "" : message;
    updateRecovery();
  }

  function meetingNotice(message, source = "音訊服務") {
    if (message) failures.set(source, message);
    else {
      for (const service of ["音訊服務", "逐字稿", "麥克風"]) failures.delete(service);
    }
    updateRecovery();
  }

  async function joinMeeting() {
    if (state.joining || state.joinFailed) return;
    state.joining = true;
    showMeetingStatus("正在載入 Jitsi 並加入會議…");
    updateUiState();
    try {
      await jitsiController.join();
      updateUiState();
    } catch (err) {
      state.joining = false;
      state.joinFailed = true;
      showMeetingStatus(/load script|ExternalAPI/.test(err.message)
        ? "Jitsi 程式載入失敗，請檢查會議網址與網路。"
        : "無法加入 Jitsi，請檢查會議網址與網路。");
      updateUiState();
      log("加入 Jitsi 會議失敗\n  技術細節：" + (err.message || err));
      console.error(err);
    }
  }

  async function leaveMeeting() {
    await jitsiController.leave();
    await localMicAgent.stop();

    state.jitsiJoined = false;
    state.jitsiMicMuted = true;
    meetingNotice("");

    updateUiState();
  }

  async function switchMode(nextMode) {
    nextMode = normalizeMode(nextMode);
    selectedMode = nextMode;

    const oldMode = state.mode;

    if (state.mode === nextMode) {
      await applyAgentRouting("same mode clicked");
      return;
    }

    state.mode = nextMode;

    state.autoUnmuteOnceOnPublic =
      oldMode === "private" && nextMode === "public";

    log(`已切換為${nextMode === "public" ? "公開發言" : "悄悄話"}模式`);

    if (nextMode === "private") {
      log("悄悄話模式會將 Jitsi 靜音，麥克風音訊用於悄悄話逐字稿。");
    } else {
      log("公開發言模式僅在 Jitsi 麥克風開啟時傳送音訊。");
    }

    updateUiState();
    await applyAgentRouting("mode changed");
  }

  async function refreshJitsiMicStatus() {
    if (!jitsiController || !jitsiController.isJoined()) {
      state.jitsiMicMuted = true;
      updateUiState();
      return true;
    }

    try {
      const muted = await jitsiController.isAudioMuted();
      state.jitsiMicMuted = muted;
      if (!state.joinFailed) failures.delete("會議程式");
      updateUiState();
      return muted;
    } catch (err) {
      meetingNotice("無法讀取 Jitsi 麥克風狀態，請確認會議連線。", "會議程式");
      debug("Failed to refresh Jitsi mic status: " + (err.message || err));
      return state.jitsiMicMuted;
    }
  }

  async function applyAgentRouting(reason) {
    if (state.applyingRoute) {
      state.routePending = true;
      return;
    }

    state.applyingRoute = true;

    try {
      do {
        state.routePending = false;

        debug("applyAgentRouting: " + reason);

        if (state.mode === "private") {
          if (jitsiController.isJoined()) {
            await jitsiController.ensureAudioMuted();
            state.jitsiMicMuted = true;
          }

          await localMicAgent.start("private");
          updateUiState();
          continue;
        }

        if (state.mode === "public") {
          if (!jitsiController.isJoined()) {
            await localMicAgent.stop();
            updateUiState();
            continue;
          }

          let muted = await refreshJitsiMicStatus();

          if (muted && state.autoUnmuteOnceOnPublic) {
            state.autoUnmuteOnceOnPublic = false;

            log("正在開啟 Jitsi 麥克風…");
            await jitsiController.ensureAudioUnmuted();

            muted = await refreshJitsiMicStatus();
          }

          if (muted) {
            await localMicAgent.stop();
            log("Jitsi 已靜音，暫停傳送公開發言音訊。");
            updateUiState();
            continue;
          }

          await localMicAgent.start("public");
          updateUiState();
          continue;
        }
      } while (state.routePending);
    } catch (err) {
      meetingNotice(window.microphoneFailure(err), "麥克風");
      log("音訊切換失敗\n  技術細節：" + (err.message || err));
      console.error(err);
    } finally {
      state.applyingRoute = false;
      updateUiState();
    }
  }

  function updateUiState() {
    const config = getConfig();

    const agentStatus = localMicAgent?.getStatus() || {
      running: false,
      scope: null
    };

    const waiting = state.mode === "public" && !state.jitsiJoined;
    ui.jitsiStatus.hidden = !state.jitsiJoined && !state.joinFailed;
    ui.agentStatus.hidden = !tested && !state.jitsiJoined;
    ui.jitsiStatus.textContent = "Jitsi · " + (state.joinFailed ? "加入失敗" : state.joining ? "加入中" : state.jitsiJoined ? "已加入" : "未加入");
    ui.jitsiStatus.className =
      "omni-pill " + (state.joinFailed ? "error" : state.jitsiJoined ? "running" : "stopped");

    ui.jitsiMicStatus.textContent = state.jitsiMicMuted ? "靜音" : "開啟";
    ui.jitsiMicStatus.className =
      "omni-pill " + (state.jitsiMicMuted ? "stopped" : "running");

    const transmission = localMicAgent.ws?.readyState !== WebSocket.OPEN ? "未連線" : localMicAgent.micStream ? "傳送中" : "等待麥克風";
    ui.agentStatus.textContent = "音訊 · " + (agentStatus.running
      ? `${transmission} · ${modeLabel(agentStatus.scope)}`
      : waiting ? "尚未傳送" : state.mode === "public" && state.jitsiMicMuted ? "會議麥克風已靜音" : "已停止");

    ui.agentStatus.className =
      "omni-pill " + (agentStatus.running && localMicAgent.ws?.readyState === WebSocket.OPEN ? agentStatus.scope : "stopped");

    document.getElementById("jitsiContainer").dataset.placeholder = state.joining
      ? "正在載入會議畫面…" : state.jitsiJoined ? "已加入會議，等待會議畫面…" : "加入會議後，這裡會顯示 Jitsi 畫面。";
    document.getElementById("micInfo").hidden = !state.jitsiJoined;
    ui.joinBtn.textContent = "加入 Jitsi 會議";
    ui.joinBtn.disabled = state.jitsiJoined || state.joining || state.joinFailed;
    ui.leaveBtn.disabled = !state.jitsiJoined;
    ui.refreshMicBtn.disabled = !state.jitsiJoined || (!agentStatus.running && (state.mode === "private" || !state.jitsiMicMuted));
    ui.publicModeBtn.disabled = ui.privateModeBtn.disabled = false;
    ui.publicModeBtn.setAttribute("aria-pressed", selectedMode === "public");
    ui.privateModeBtn.setAttribute("aria-pressed", selectedMode === "private");

    const next = selectedMode;
    const pending = waiting && next === "public";
    ui.independentBtn.disabled = !pending || state.applyingRoute;
    ui.startModeBtn.classList.toggle("pending", pending && state.joining);
    const switching = next !== state.mode;
    ui.startModeBtn.dataset.mode = next;
    ui.startModeBtn.textContent = pending ? "等待加入會議" : switching
      ? next === "private" ? "切換至悄悄話並開始測試" : state.jitsiJoined ? "切換至公開發言並開啟麥克風" : "切換至公開發言並停止傳送"
      : "開始測試（" + modeLabel(next) + "）";
    // Waiting is a state, not something to press; the result line and the notice already say it.
    ui.startModeBtn.hidden = pending;
    ui.startModeBtn.disabled = pending || state.applyingRoute || (!switching && (agentStatus.running || failures.has("麥克風") || (next === "public" && state.jitsiMicMuted)));
    ui.stopAgentBtn.disabled = !agentStatus.running;
    updateRecovery();

    ui.currentInfo.textContent =
      `已選${modeLabel(selectedMode)} · ${config.roomName} · ${config.displayName} (${config.userId})`;
    // Applying other settings does not move a meeting that is already open, so keep naming the open one.
    const configured = meetingDestination(config);
    const current = (!state.joinFailed && jitsiController?.destination) || configured;
    document.getElementById("meetingDestination").textContent = current;
    document.getElementById("pendingDestination").textContent =
      current === configured ? "" : `設定已改為 ${configured}，離開並重新加入會議後才會生效。`;

    ui.computedWsUrl.textContent = config.apiWsUrl;
  }

  function meetingDestination(config) {
    return `${parseJitsiUrl(config.jitsiUrl, config.roomName).domain}/${config.roomName}`;
  }

  function modeLabel(mode) {
    return mode === "public" ? "公開發言" : "悄悄話";
  }

  function log(message) {
    console.log(message);

    if (!ui?.logBox) return;

    const time = new Date().toTimeString().slice(0, 8);
    ui.logBox.textContent += `[${time}] ${message}\n`;
    ui.logBox.scrollTop = ui.logBox.scrollHeight;
  }

  function debug(message) {
    if (!DEBUG) return;
    log("[debug] " + message);
  }

  class LocalMicAgent {
    constructor({ getConfig, log, debug, onStatusChange }) {
      this.getConfig = getConfig;
      this.log = log;
      this.debug = debug;
      this.onStatusChange = onStatusChange;

      this.running = false;
      this.scope = null;
      this.stopping = false;

      this.audioContext = null;
      this.micStream = null;
      this.micSource = null;
      this.processor = null;
      this.silentGain = null;

      this.ws = null;
      this.transcriptWs = null;
      this.clientId = null;

      this.pendingPcm = new Float32Array(0);
      this.sentChunkCount = 0;

      this.hasReceivedAudioInput = false;
      this.lastLevelLogTime = 0;
      this.lastLoggedConfigKey = null;
    }

    getStatus() {
      return {
        running: this.running,
        scope: this.scope,
        chunks: this.sentChunkCount
      };
    }

    async start(scope) {
      scope = normalizeMode(scope);

      if (this.running && this.scope === scope) {
        return;
      }

			if (this.running && this.scope !== scope) {
        await this.switchScope(scope);
        return;
      }

			tested = true;
			testedMode = scope;
			recognized = false;
			this.running = true;
			this.scope = scope;
			this.stopping = false;
			this.pendingPcm = new Float32Array(0);
			this.sentChunkCount = 0;
			this.hasReceivedAudioInput = false;
			this.lastLevelLogTime = 0;

			this.onStatusChange?.();

			const config = this.getConfig();
			meetingNotice("");

			try {
				// this.log(`🎙️ Starting browser mic agent as ${scope.toUpperCase()}`);
				// this.log(`參與者編號：${config.userId}`);
				// this.log(`顯示名稱：${config.displayName}`);
				// this.log(`Room Name: ${config.roomName}`);
				// this.log(`API WebSocket: ${config.apiWsUrl}`);

					await this.connectWebSocket(scope);
					this.connectTranscriptWebSocket();
	
					if (this.stopping) return;

				this.micStream = await navigator.mediaDevices.getUserMedia({
					audio: {
						echoCancellation: true,
						noiseSuppression: true,
						autoGainControl: true,
						channelCount: 1
					},
					video: false
				});

				this.audioContext = new AudioContext();
				await this.audioContext.resume();

				this.startMicPipeline();

				if (this.ws?.readyState !== WebSocket.OPEN) {
					meetingNotice("麥克風已開啟，但無法傳送音訊。請檢查音訊網址。");
				}
				if (config.transcriptWsUrl && (!this.transcriptWs || this.transcriptWs.readyState === WebSocket.CLOSED)) {
					meetingNotice("同步失敗，請檢查逐字稿網址。", "逐字稿");
				}
				this.log(`麥克風傳送已啟動：${modeLabel(scope)}`);
				this.onStatusChange?.();
			} catch (err) {
				meetingNotice(window.microphoneFailure(err), "麥克風");
				this.log("麥克風啟動失敗\n  技術細節：" + (err.message || err));
				console.error(err);
				await this.stop();
			}
		}

    async switchScope(scope) {
      scope = normalizeMode(scope);

      if (!this.running) {
        await this.start(scope);
        return;
      }

      if (this.scope === scope) {
        return;
      }

      // 如果 WebSocket 已經不在，就退回原本完整重啟流程。
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        await this.stop();
        await this.start(scope);
        return;
      }

      const oldScope = this.scope;

      this.scope = scope;
      this.clientId = makeClientId(scope);
      this.pendingPcm = new Float32Array(0);
      this.sentChunkCount = 0;
      this.hasReceivedAudioInput = false;
      this.lastLevelLogTime = 0;
      this.stopping = false;

      // 不送 stop、不關 WebSocket，只送新的 start。
      this.ws.send(JSON.stringify(this.buildStartMessage(scope)));

      testedMode = scope;
      recognized = false;
      this.log(`麥克風模式已切換：${modeLabel(oldScope)} → ${modeLabel(scope)}`);
      this.onStatusChange?.();
    }

		async stop() {
			if (!this.running && this.stopping) return;

			const oldScope = this.scope;

			this.stopping = true;
			this.running = false;
			this.scope = null;

			this.onStatusChange?.();

			if (oldScope) {
				this.log(`正在停止音訊傳送：${modeLabel(oldScope)}`);
			}

			if (this.processor) {
				try {
					this.processor.onaudioprocess = null;
					this.processor.disconnect();
				} catch {}

				this.processor = null;
			}

			if (this.micSource) {
				try {
					this.micSource.disconnect();
				} catch {}

				this.micSource = null;
			}

			if (this.silentGain) {
				try {
					this.silentGain.disconnect();
				} catch {}

				this.silentGain = null;
			}

			if (this.micStream) {
				try {
					this.micStream.getTracks().forEach(track => track.stop());
				} catch {}

				this.micStream = null;
			}

				await this.closeWebSocket(oldScope);
				this.closeTranscriptWebSocket();

				if (this.audioContext) {
					try {
						await this.audioContext.close();
					} catch {}

					this.audioContext = null;
				}

			this.pendingPcm = new Float32Array(0);
			this.sentChunkCount = 0;
			this.hasReceivedAudioInput = false;

			if (oldScope) {
				this.log(`已停止音訊傳送：${modeLabel(oldScope)}`);
			}

				this.onStatusChange?.();
			}

			connectTranscriptWebSocket() {
				const config = this.getConfig();
				if (!config.transcriptWsUrl) return;
				if (this.transcriptWs && this.transcriptWs.readyState === WebSocket.OPEN) return;

				try {
					this.transcriptWs = new WebSocket(config.transcriptWsUrl);
				} catch (err) {
					meetingNotice("同步失敗，請檢查逐字稿網址。", "逐字稿");
					this.log(`逐字稿連線建立失敗\n  技術細節：${err.message || err}`);
					return;
				}

				this.transcriptWs.onopen = () => {
					this.debug("Transcript WebSocket connected");
					this.onStatusChange?.();
				};

				this.transcriptWs.onerror = err => {
					console.warn("Transcript WebSocket error:", err);
				};

				this.transcriptWs.onmessage = event => {
					this.handleTranscriptWebSocketMessage(event);
				};

				this.transcriptWs.onclose = event => {
					if (this.running && this.transcriptWs === event.target) meetingNotice("同步失敗，請檢查逐字稿網址。", "逐字稿");
					this.debug("Transcript WebSocket closed");
				};
			}

			closeTranscriptWebSocket() {
				if (!this.transcriptWs) return;

				try {
					if (this.transcriptWs.readyState === WebSocket.OPEN) {
						this.transcriptWs.send(JSON.stringify({ type: "stop" }));
					}
				} catch (err) {
					console.warn("Failed to send transcript WebSocket stop:", err);
				}

				try {
					this.transcriptWs.close();
				} catch {}

				this.transcriptWs = null;
			}

			sendTranscriptSegment(data) {
				if (!this.transcriptWs || this.transcriptWs.readyState !== WebSocket.OPEN) {
					this.debug("Transcript WebSocket not open; transcript segment not forwarded");
					return;
				}

				if (!data?.text || !data?.reason) {
					return;
				}

				const config = this.getConfig();
				this.transcriptWs.send(JSON.stringify({
					type: "transcript_segment",
					scope: data.scope || this.scope,
					reason: data.reason,
					text: data.text,
					start: data.start,
					end: data.end,
					duration: data.duration,
					roomName: data.roomName || config.roomName,
					participantId: data.participantId || data.userId || config.userId,
					userId: data.userId || config.userId,
					displayName: data.displayName || config.displayName,
					source: data.source || sourceForScope(this.scope),
					agentType: data.agentType || agentTypeForScope(this.scope)
				}));
			}

			handleTranscriptWebSocketMessage(event) {
				if (typeof event.data !== "string") {
					return;
				}

				try {
					const data = JSON.parse(event.data);
					if (data.type === "idea_blocks_update") {
						this.log(`想法更新：${Array.isArray(data.idea_blocks) ? data.idea_blocks.length : 0}`);
						return;
					}
					if (data.type === "transcript_update") {
						this.debug(`Transcript relay saved: ${data.transcript_segment_id || "unknown"}`);
						return;
					}
					this.debug("Transcript WS: " + event.data);
				} catch {
					this.debug("Transcript WS: " + event.data);
				}
			}
	
			async connectWebSocket(scope) {
			const config = this.getConfig();
			this.clientId = makeClientId(scope);

			return new Promise(resolve => {
				let settled = false;

				const finish = message => {
					if (settled) return;
					settled = true;

					if (message) {
						this.log(message);
						if (this.running) meetingNotice("未連線，請檢查音訊網址。");
					}
					resolve();
				};

				try {
					this.ws = new WebSocket(config.apiWsUrl);
					this.ws.binaryType = "arraybuffer";
				} catch (err) {
					finish(`音訊連線建立失敗\n  技術細節：${err.message || err}`);
					return;
				}

				this.ws.onopen = () => {
					this.log(`${modeLabel(scope)} 已連上音訊服務`);
					this.onStatusChange?.();
					this.ws.send(JSON.stringify(this.buildStartMessage(scope)));
					finish();
				};

				this.ws.onerror = err => {
					console.error("WebSocket error:", err);
					finish(`${modeLabel(scope)} 尚未連上音訊服務`);
				};

				this.ws.onmessage = event => {
					this.handleBackendMessage(event);
				};

				this.ws.onclose = event => {
					if (this.running && this.ws === event.target) {
						meetingNotice("連線中斷，請檢查音訊網址。");
						this.onStatusChange?.();
					}
					this.debug(`${scope} WebSocket closed`);
				};

				setTimeout(() => {
					if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
						finish(`${modeLabel(scope)} 音訊服務連線逾時`);
					}
				}, 1500);
			});
		}

		async closeWebSocket(scopeForStop) {
			if (!this.ws) return;

			try {
				if (this.ws.readyState === WebSocket.OPEN && scopeForStop) {
					this.ws.send(JSON.stringify(this.buildStopMessage(scopeForStop)));
				}
			} catch (err) {
				console.warn("Failed to send stop message:", err);
			}

			try {
				this.ws.close();
			} catch {}

			this.ws = null;
			this.clientId = null;
		}

		buildStartMessage(scope) {
			const config = this.getConfig();

			return {
				type: "start",
				source: sourceForScope(scope),
				scope,
				agentType: agentTypeForScope(scope),

				roomName: config.roomName,
				participantId: config.userId,
				userId: config.userId,
				displayName: config.displayName,
				clientId: this.clientId,

				sampleRate: SAMPLE_RATE,
				channels: 1,
				encoding: "float32",
				format: "float32"
			};
		}

		buildStopMessage(scope) {
			const config = this.getConfig();

			return {
				type: "stop",
				source: sourceForScope(scope),
				scope,
				agentType: agentTypeForScope(scope),

				roomName: config.roomName,
				participantId: config.userId,
				userId: config.userId,
				displayName: config.displayName,
				clientId: this.clientId
			};
		}

		handleBackendMessage(event) {
			if (typeof event.data !== "string") {
				this.debug("Backend binary message ignored");
				return;
			}

			const text = event.data;

			try {
				const data = JSON.parse(text);

				if (data.type === "asr_error" || data.type === "transcript_error" || data.type === "pipeline_error") {
					meetingNotice("語音辨識失敗，請檢查音訊服務。");
					return;
				}

				if (data.type === "vad") {
					this.log(`偵測到語音事件\n  技術細節：${JSON.stringify(data.event)}`);
					return;
				}

				if (data.type === "segment_saved") {
					const startText = typeof data.start === "number" ? data.start.toFixed(2) : data.start;
					const endText = typeof data.end === "number" ? data.end.toFixed(2) : data.end;

					this.log(`音訊片段已儲存：${data.displayName || data.userId || this.getConfig().displayName}, ` + `${startText}s-${endText}s, reason=${data.reason || "unknown"}`);
					return;
				}

					if (data.type === "transcript" || data.type === "transcript.final") {
						const speaker = data.displayName || data.userId || this.getConfig().displayName;
						// A late transcript from the mode used before says nothing about the mode being tested now.
						const isCurrentMode = data.scope === undefined || data.scope === this.scope;
						if (this.running && isCurrentMode && event.target === this.ws && typeof data.text === "string" && data.text.trim()) {
							recognized = true;
							updateRecovery();
						}
	
						this.log(`${(data.scope || this.scope) === "public" ? "公開發言" : "悄悄話"}逐字稿 / ${speaker}: ${data.text}`);
						this.sendTranscriptSegment(data);
						return;
					}

				this.debug("Backend: " + text);
			} catch {
				this.debug("Backend: " + text);
			}
		}

		startMicPipeline() {
			if (!this.audioContext || !this.micStream) {
				throw new Error("audioContext or micStream not ready");
			}

			this.micSource = this.audioContext.createMediaStreamSource(this.micStream);

			this.processor = this.audioContext.createScriptProcessor(PROCESSOR_BUFFER_SIZE, 1, 1);

			this.silentGain = this.audioContext.createGain();
			this.silentGain.gain.value = 0.00001;

			this.micSource.connect(this.processor);
			this.processor.connect(this.silentGain);
			this.silentGain.connect(this.audioContext.destination);

			this.processor.onaudioprocess = event => {
				if (this.stopping || !this.running) return;

				const input = event.inputBuffer.getChannelData(0);

				const downsampled = downsampleTo16k(input, this.audioContext.sampleRate);

				const rms = calculateRms(downsampled);
				const peak = calculatePeak(downsampled);
				window.showLevel?.(peak);

				if (SHOW_RMS) {
					const now = Date.now();

					if (now - this.lastLevelLogTime > 1000) {
						this.lastLevelLogTime = now;

						this.log(`${peak >= 0.98 ? "音量過大" : rms < 0.01 ? "音量過低" : "音量正常"} · ${modeLabel(this.scope)} pcm rms=${rms.toFixed(6)}, ` + `peak=${peak.toFixed(6)}, chunks=${this.sentChunkCount}`);
					}
				}

				if ((rms > 0.0005 || peak > 0.01) && !this.hasReceivedAudioInput) {
					this.hasReceivedAudioInput = true;
					this.log(`成功接收到 ${modeLabel(this.scope)} 麥克風音訊`);
				}

				this.appendAndSendPcm(downsampled);
			};
		}

		appendAndSendPcm(newPcm) {
			if (!newPcm || newPcm.length === 0) return;

			const merged = new Float32Array(this.pendingPcm.length + newPcm.length);

      merged.set(this.pendingPcm, 0);
      merged.set(newPcm, this.pendingPcm.length);

      let offset = 0;

      while (offset + SEND_CHUNK_SIZE <= merged.length) {
        const chunk = merged.slice(offset, offset + SEND_CHUNK_SIZE);

        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          const safeChunk = new Float32Array(chunk);
          this.ws.send(safeChunk.buffer);
          this.sentChunkCount++;

          if (this.sentChunkCount % 100 === 0) {
            this.debug(
              `📤 sent ${this.scope} PCM chunks: ${this.sentChunkCount}, ws=${this.ws.readyState}`
            );
          }
        }

        offset += SEND_CHUNK_SIZE;
      }

      this.pendingPcm = merged.slice(offset);
    }
  }

  class JitsiIframeController {
    constructor({
      getConfig,
      log,
      debug,
      onJoined,
      onLeft,
      onAudioMuteStatusChanged
    }) {
      this.getConfig = getConfig;
      this.log = log;
      this.debug = debug;
      this.onJoined = onJoined;
      this.onLeft = onLeft;
      this.onAudioMuteStatusChanged = onAudioMuteStatusChanged;

      this.api = null;
      this.joined = false;
    }

    isJoined() {
      return this.joined && !!this.api;
    }

    async join() {
      if (this.api) {
        this.log("已載入 Jitsi 會議畫面");
        return;
      }

      const config = this.getConfig();
      const parsed = parseJitsiUrl(config.jitsiUrl, config.roomName);

      await loadScriptOnce(
        `https://${parsed.domain}/external_api.js`,
        "jitsi-external-api-script"
      );

      if (!window.JitsiMeetExternalAPI) {
        throw new Error("JitsiMeetExternalAPI is not available");
      }

      const parentNode = document.getElementById("jitsiContainer");
      parentNode.innerHTML = "";

      this.log(`正在加入 Jitsi 會議：domain=${parsed.domain}, room=${config.roomName}`);

      this.destination = meetingDestination(config);
      this.api = new JitsiMeetExternalAPI(parsed.domain, {
        roomName: config.roomName,
        parentNode,
        width: "100%",
        height: 560,

        userInfo: {
          displayName: config.displayName
        },

        configOverwrite: {
          prejoinPageEnabled: false,
          startWithVideoMuted: true,
          startWithAudioMuted: state.mode === "private",
          disableDeepLinking: true
        },

        interfaceConfigOverwrite: {
          SHOW_JITSI_WATERMARK: false,
          SHOW_WATERMARK_FOR_GUESTS: false
        }
      });

      this.api.addListener("errorOccurred", event => {
        if (event.type === "CONNECTION" || event.type === "CONFERENCE") {
          state.joining = false;
          state.joinFailed = true;
          showMeetingStatus("Jitsi 會議連線失敗，請檢查會議網址與網路。");
          updateUiState();
        }
      });

      this.api.addListener("videoConferenceJoined", async () => {
        this.joined = true;

        try {
          this.api.executeCommand("displayName", config.displayName);
        } catch {}

        await this.onJoined?.();
      });

      this.api.addListener("videoConferenceLeft", async () => {
        this.joined = false;
        this.destination = null;
        this.log("已離開 Jitsi 會議");
        await this.onLeft?.();
      });

      this.api.addListener("readyToClose", async () => {
        this.joined = false;
        this.destination = null;
        this.log("準備關閉會議畫面");
        await this.onLeft?.();
      });

      this.api.addListener("audioMuteStatusChanged", async (event) => {
        const muted = !!event.muted;
        await this.onAudioMuteStatusChanged?.(muted);
      });
    }

    async leave() {
      if (!this.api) return;

      try {
        this.api.executeCommand("hangup");
      } catch {}

      try {
        this.api.dispose();
      } catch {}

      this.api = null;
      this.destination = null;
      this.joined = false;

      const parentNode = document.getElementById("jitsiContainer");
      if (parentNode) parentNode.innerHTML = "";

      this.log("會議畫面已關閉");
    }

    setDisplayName(displayName) {
      if (!this.api) return;
      this.api.executeCommand("displayName", displayName);
    }

    async isAudioMuted() {
      if (!this.api) return true;

      if (typeof this.api.isAudioMuted === "function") {
        return await this.api.isAudioMuted();
      }

      return state.jitsiMicMuted;
    }

    async ensureAudioMuted() {
      if (!this.api) return;

      let muted = true;

      try {
        muted = await this.isAudioMuted();
      } catch {
        muted = state.jitsiMicMuted;
      }

      if (!muted) {
        this.log("正在將 Jitsi 麥克風靜音");

        try {
          this.api.executeCommand("toggleAudio");
        } catch (err) {
          this.log("Jitsi 靜音失敗\n  技術細節：" + (err.message || err));
        }

        state.jitsiMicMuted = true;
      }
    }

    async ensureAudioUnmuted() {
      if (!this.api) return;

      let muted = true;

      try {
        muted = await this.isAudioMuted();
      } catch {
        muted = state.jitsiMicMuted;
      }

      if (muted) {
        this.log("正在開啟 Jitsi 麥克風");

        try {
          this.api.executeCommand("toggleAudio");
        } catch (err) {
          this.log("無法開啟 Jitsi 麥克風\n  技術細節：" + (err.message || err));
          return;
        }

        await sleep(300);

        try {
          state.jitsiMicMuted = await this.isAudioMuted();
        } catch {
          state.jitsiMicMuted = false;
        }
      }
    }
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

  function buildDefaultJitsiUrl(roomName, displayName) {
    const base = String(DEFAULT_JITSI_BASE_URL || "https://meet.omni.observe.tw")
        .trim()
        .replace(/\/+$/g, "");

    const safeRoomName = encodeURIComponent(normalizeRoomName(roomName));
    const safeDisplayName = encodeURIComponent(displayName || "anonymous");

    return `${base}/?room=${safeRoomName}&id=${safeDisplayName}`;
    }

	  function buildDefaultApiWsUrl(roomName, participantId) {
	    const base = String(DEFAULT_API_BASE_WS_URL || "ws://" + window.location.hostname + ":8001")
	      .trim()
	      .replace(/\/+$/g, "");
	
	    return (
	      `${base}/sessions/${encodeURIComponent(roomName)}` +
	      `/audio-stream?participant_id=${encodeURIComponent(participantId)}`
	    );
	  }

	  function buildDefaultTranscriptWsUrl(roomName, participantId) {
	    const base = String(DEFAULT_TRANSCRIPT_BASE_WS_URL || "ws://" + window.location.hostname + ":8000")
	      .trim()
	      .replace(/\/+$/g, "");

	    return (
	      `${base}/ws/sessions/${encodeURIComponent(roomName)}` +
	      `/transcript-segments?participant_id=${encodeURIComponent(participantId)}`
	    );
	  }

  function sourceForScope(scope) {
    return normalizeMode(scope) === "private"
      ? "browser_private"
      : "browser_public";
  }

  function agentTypeForScope(scope) {
    return normalizeMode(scope) === "private"
      ? "private_browser"
      : "public_browser";
  }

  function parseJitsiUrl(url, fallbackRoomName) {
    try {
      const parsed = new URL(url);

      const domain = parsed.hostname;
      const roomName = normalizeRoomName(
        parsed.pathname.replace(/^\/+/, "").split("/")[0] ||
        fallbackRoomName ||
        DEFAULT_ROOM_NAME
      );

      return {
        domain,
        roomName
      };
    } catch {
      return {
        domain: "meet.omni.observe.tw",
        roomName: normalizeRoomName(fallbackRoomName || DEFAULT_ROOM_NAME)
      };
    }
  }

  function parseRoomNameFromUrl(url) {
    try {
      const parsed = new URL(url);

      return normalizeRoomName(
        parsed.pathname.replace(/^\/+/, "").split("/")[0]
      );
    } catch {
      return "";
    }
  }

  function normalizeRoomName(roomName) {
    return String(roomName || DEFAULT_ROOM_NAME)
      .trim()
      .replace(/^\/+|\/+$/g, "")
      .split("/")[0]
      .toLowerCase();
  }

  function normalizeMode(mode) {
    mode = String(mode || "public").toLowerCase();

    if (mode === "private") return "private";
    return "public";
  }

  function getRoomNameFromPath() {
    const firstSegment = window.location.pathname
      .split("/")
      .filter(Boolean)[0];

    if (!firstSegment) return "";
    if (firstSegment.includes(".")) return "";

    return normalizeRoomName(firstSegment);
  }

  function makeClientId(prefix = "client") {
    if (window.crypto?.randomUUID) {
      return `${prefix}_${crypto.randomUUID()}`;
    }

    return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  }

  function getOrCreateAnonymousUserId() {
    const existing = localStorageGet("omni.userId", "");

    if (existing) return existing;

    const id = "user_" + Math.random().toString(16).slice(2, 10);

    localStorageSet("omni.userId", id);

    return id;
  }

  function loadScriptOnce(src, id) {
    return new Promise((resolve, reject) => {
      const existing = document.getElementById(id);

      if (existing) {
        if (existing.dataset.loaded === "true") {
          resolve();
        } else {
          existing.addEventListener("load", () => resolve(), { once: true });
          existing.addEventListener(
            "error",
            () => reject(new Error("Failed to load script: " + src)),
            { once: true }
          );
        }

        return;
      }

      const script = document.createElement("script");
      script.id = id;
      script.src = src;
      script.async = true;

      script.onload = () => {
        script.dataset.loaded = "true";
        resolve();
      };

      script.onerror = () => {
        reject(new Error("Failed to load script: " + src));
      };

      document.head.appendChild(script);
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function localStorageGet(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  }

  function localStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }

  function createUi() {
    const requiredIds = [
      "omniAgentRoot",

      "roomNameInput",
      "jitsiUrlInput",
      "apiWsUrlInput",
      "transcriptWsUrlInput",
      "userIdInput",
      "displayNameInput",

      "applyConfigBtn",
      "joinBtn",
      "leaveBtn",

      "publicModeBtn",
      "privateModeBtn",

      "startModeBtn",
      "refreshMicBtn",
      "stopAgentBtn",
      "clearLogBtn",

      "independentBtn",
      "jitsiStatus",
      "jitsiMicStatus",
      "agentStatus",
      "currentInfo",
      "computedWsUrl",

      "log"
    ];

    for (const id of requiredIds) {
      if (!document.getElementById(id)) {
        throw new Error(`Missing HTML element: #${id}`);
      }
    }

    return {
      root: document.getElementById("omniAgentRoot"),

      roomNameInput: document.getElementById("roomNameInput"),
      jitsiUrlInput: document.getElementById("jitsiUrlInput"),
      apiWsUrlInput: document.getElementById("apiWsUrlInput"),
      transcriptWsUrlInput: document.getElementById("transcriptWsUrlInput"),
      userIdInput: document.getElementById("userIdInput"),
      displayNameInput: document.getElementById("displayNameInput"),

      applyConfigBtn: document.getElementById("applyConfigBtn"),
      joinBtn: document.getElementById("joinBtn"),
      leaveBtn: document.getElementById("leaveBtn"),

      publicModeBtn: document.getElementById("publicModeBtn"),
      privateModeBtn: document.getElementById("privateModeBtn"),

      startModeBtn: document.getElementById("startModeBtn"),
      refreshMicBtn: document.getElementById("refreshMicBtn"),
      stopAgentBtn: document.getElementById("stopAgentBtn"),
      clearLogBtn: document.getElementById("clearLogBtn"),

      independentBtn: document.getElementById("independentBtn"),
      jitsiStatus: document.getElementById("jitsiStatus"),
      jitsiMicStatus: document.getElementById("jitsiMicStatus"),
      agentStatus: document.getElementById("agentStatus"),
      currentInfo: document.getElementById("currentInfo"),
      computedWsUrl: document.getElementById("computedWsUrl"),

      logBox: document.getElementById("log")
    };
  }

  function shouldRetryAudio() {
    const failed = failures.has("音訊服務") || failures.has("逐字稿");
    return (localMicAgent.running && failed && !failures.has("麥克風")) ||
      (ui.applyConfigBtn.closest("details") !== null && (failed || failures.has("麥克風")));
  }

  async function applyConfigFromUi() {
    const config = getConfig();

    localStorageSet("omni.roomName", config.roomName);
    localStorageSet("omni.jitsiUrl", config.jitsiUrl);
    localStorageSet("omni.apiWsUrl", ui.apiWsUrlInput.value.trim());
    localStorageSet("omni.transcriptWsUrl", ui.transcriptWsUrlInput.value.trim());
    localStorageSet("omni.userId", config.userId);
    localStorageSet("omni.displayName", config.displayName);

    log("已套用設定");
    log(`會議名稱：${config.roomName}`);
    log(`Jitsi 會議網址：${config.jitsiUrl}`);
    log(`音訊 WebSocket：${config.apiWsUrl}`);
    log(`逐字稿 WebSocket：${config.transcriptWsUrl}`);
    log(`參與者編號：${config.userId}`);
    log(`顯示名稱：${config.displayName}`);

    if (jitsiController.isJoined()) {
      log("會議進行中，已變更會議或使用者設定。");

      try {
        jitsiController.setDisplayName(config.displayName);
        log("已更新 Jitsi 顯示名稱");
      } catch (err) {
        log("無法更新 Jitsi 顯示名稱\n  技術細節：" + (err.message || err));
      }

      log("若已變更會議名稱或 Jitsi 網址，請離開會議再重新加入。");
    }

    if (shouldRetryAudio()) {
      await localMicAgent.stop();
      await applyAgentRouting("retry");
      revealFailedTest();
    }
    updateUiState();
  }
})();

import {
  DEFAULT_BRIDGE_PORT,
  DEFAULT_SETTINGS,
  FLOW_MATCHES,
  FLOW_URL,
  SPEED_PRESETS,
  isFlowUrl,
  isVideoMode,
  normalizeModelId
} from "./lib/constants.js";

const STORAGE_KEYS = {
  queue: "pf:queue",
  settings: "pf:settings",
  logs: "pf:logs",
  stats: "pf:stats",
  paused: "pf:paused"
};

const MAX_LOGS = 500;
const MAX_FINISHED_JOBS = 120;
const CAPTURE_SCRIPT_ID = "pf-capture-main";

let queue = [];
let queueLoaded = false;
let settings = { ...DEFAULT_SETTINGS };
let settingsLoaded = false;
let logs = [];
let logsLoaded = false;
let isPaused = false;
let isRunning = false;
let activeTabId = null;
let bridgeSocket = null;
let reconnectTimer = null;
let reconnectDelayMs = 1500;
const bridgeInputFiles = new Map();
const downloadContexts = new Map();
const debuggerTimers = new Map();
const folderCounters = new Map();
let activeUpscaleCapture = null;

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

async function ensureLogs() {
  if (logsLoaded) return logs;
  const res = await chrome.storage.local.get(STORAGE_KEYS.logs);
  logs = Array.isArray(res[STORAGE_KEYS.logs]) ? res[STORAGE_KEYS.logs] : [];
  logsLoaded = true;
  return logs;
}

async function log(level, ctx, msg, data) {
  await ensureLogs();
  const entry = {
    ts: Date.now(),
    level,
    ctx,
    msg,
    ...(data !== undefined ? { data } : {})
  };
  logs.push(entry);
  if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
  chrome.storage.local.set({ [STORAGE_KEYS.logs]: logs }).catch(() => {});
  const line = `[premium-flow:${ctx}] ${msg}`;
  if (level === "error") console.error(line, data ?? "");
  else if (level === "warn") console.warn(line, data ?? "");
  else console.log(line, data ?? "");
}

async function ensureSettings() {
  if (settingsLoaded) return settings;
  const res = await chrome.storage.local.get([STORAGE_KEYS.settings, STORAGE_KEYS.paused]);
  settings = { ...DEFAULT_SETTINGS, ...(res[STORAGE_KEYS.settings] || {}) };
  isPaused = !!res[STORAGE_KEYS.paused];
  settingsLoaded = true;
  return settings;
}

async function saveSettings(patch) {
  await ensureSettings();
  settings = { ...settings, ...patch };
  await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
  return settings;
}

async function ensureQueue() {
  if (queueLoaded) return queue;
  const res = await chrome.storage.local.get(STORAGE_KEYS.queue);
  queue = Array.isArray(res[STORAGE_KEYS.queue]) ? res[STORAGE_KEYS.queue] : [];
  let changed = false;
  for (const job of queue) {
    if (job.status === "running" || job.status === "downloading") {
      job.status = "queued";
      job.stage = undefined;
      job.progress = 0;
      changed = true;
    }
  }
  const doneItems = queue.filter((j) => ["done", "failed", "cancelled"].includes(j.status));
  if (doneItems.length > MAX_FINISHED_JOBS) {
    const prune = new Set(doneItems.slice(0, doneItems.length - MAX_FINISHED_JOBS).map((j) => j.id));
    queue = queue.filter((j) => !prune.has(j.id));
    changed = true;
  }
  queueLoaded = true;
  if (changed) await persistQueue();
  return queue;
}

async function persistQueue() {
  await chrome.storage.local.set({ [STORAGE_KEYS.queue]: queue });
  chrome.runtime.sendMessage({ t: "queue.state", jobs: queue, running: isRunning, paused: isPaused }).catch(() => {});
}

async function getStats() {
  const res = await chrome.storage.local.get(STORAGE_KEYS.stats);
  const current = res[STORAGE_KEYS.stats];
  const key = todayKey();
  if (!current || current.date !== key) {
    return { date: key, images: 0, videos: 0 };
  }
  return current;
}

async function incrementStats(mode, count) {
  const stats = await getStats();
  if (isVideoMode(mode)) stats.videos += count;
  else stats.images += count;
  await chrome.storage.local.set({ [STORAGE_KEYS.stats]: stats });
}

function sanitizeSegment(str, maxLen = 40) {
  const cleaned = String(str || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "flow";
  if (cleaned.length <= maxLen) return cleaned.replace(/\.+$/, "") || "flow";
  const cut = cleaned.slice(0, maxLen);
  const space = cut.lastIndexOf(" ");
  return (space > 15 ? cut.slice(0, space) : cut).replace(/\.+$/, "").trim() || "flow";
}

function inferExtension(url, kind) {
  const match = /\.(png|jpe?g|gif|webp|mp4|webm|mov)(?:[?#]|$)/i.exec(url || "");
  if (match) return match[1].toLowerCase();
  if (String(url || "").startsWith("data:")) {
    const mime = /^data:([^;,]+)/.exec(url)?.[1] || "";
    const map = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp",
      "image/gif": "gif",
      "video/mp4": "mp4",
      "video/webm": "webm"
    };
    if (map[mime]) return map[mime];
  }
  return kind === "video" ? "mp4" : "png";
}

function buildFilename(jobId, ext) {
  const ctx = downloadContexts.get(jobId) || {
    subfolder: settings.downloadSubfolder || "flow-auto",
    prompt: "generation",
    autoRename: settings.autoRenameFiles !== false,
    outputCounter: 0
  };
  ctx.outputCounter += 1;
  downloadContexts.set(jobId, ctx);

  const folder = sanitizeSegment(ctx.subfolder || "flow-auto", 40);
  const seq = (folderCounters.get(folder) || 0) + 1;
  folderCounters.set(folder, seq);

  const label = ctx.autoRename ? sanitizeSegment(ctx.prompt, 44) : `flow_${Date.now()}`;
  const suffix = ctx.outputCounter > 1 ? ` (${ctx.outputCounter})` : "";
  return `${folder}/${String(seq).padStart(3, "0")} - ${label}${suffix}.${ext}`;
}

function waitForDownload(downloadId, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.downloads.onChanged.removeListener(onChange);
      reject(new Error("Download timed out"));
    }, timeoutMs);

    const finalize = async () => {
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(onChange);
      const [item] = await chrome.downloads.search({ id: downloadId });
      if (item?.state === "complete") resolve(item.filename);
      else reject(new Error(item?.error || "Download failed"));
    };

    const onChange = (delta) => {
      if (delta.id === downloadId && (delta.state?.current === "complete" || delta.state?.current === "interrupted")) {
        finalize();
      }
    };

    chrome.downloads.onChanged.addListener(onChange);
    chrome.downloads.search({ id: downloadId }).then(([item]) => {
      if (item && item.state !== "in_progress") finalize();
    });
  });
}

async function downloadMediaDirect(jobId, url, kind, ctx) {
  if (ctx) downloadContexts.set(jobId, { ...ctx, outputCounter: downloadContexts.get(jobId)?.outputCounter || 0 });
  const ext = inferExtension(url, kind);
  const filename = buildFilename(jobId, ext);
  const downloadId = await chrome.downloads.download({
    url,
    filename,
    conflictAction: "uniquify",
    saveAs: false
  });
  const savedPath = await waitForDownload(downloadId);
  await log("info", "downloads", `Saved ${savedPath}`);
  return savedPath;
}

function captureUpscaledDownload(jobId, timeoutMs, kind, ctx) {
  if (ctx) downloadContexts.set(jobId, { ...ctx, outputCounter: downloadContexts.get(jobId)?.outputCounter || 0 });
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      chrome.downloads.onDeterminingFilename.removeListener(onDetermining);
      activeUpscaleCapture = null;
    };
    activeUpscaleCapture = () => {
      cleanup();
      reject(new Error("Upscale capture cancelled"));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Upscaled download did not start within ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);

    const onDetermining = (item, suggest) => {
      const fromFlow = [item.url, item.finalUrl, item.referrer].some((u) =>
        u && /google\.com|labs\.google|flow-content\.google|googleusercontent\.com/i.test(u)
      );
      if (item.byExtensionId === chrome.runtime.id || !fromFlow) {
        suggest();
        return;
      }
      const extMatch = /\.(png|jpe?g|webp|mp4|webm|mov)$/i.exec(item.filename || "");
      const ext = extMatch ? extMatch[1].toLowerCase() : kind === "video" ? "mp4" : "png";
      const target = buildFilename(jobId, ext);
      suggest({ filename: target, conflictAction: "uniquify" });
      cleanup();
      waitForDownload(item.id).then(resolve, reject);
    };

    chrome.downloads.onDeterminingFilename.addListener(onDetermining);
  });
}

// Trusted input helpers via chrome.debugger for resilient clicks on Angular/Flow UI.
chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId !== undefined) {
    clearTimeout(debuggerTimers.get(source.tabId));
    debuggerTimers.delete(source.tabId);
  }
});

async function holdDebugger(tabId) {
  let fresh = false;
  if (!debuggerTimers.has(tabId)) {
    try {
      await chrome.debugger.attach({ tabId }, "1.3");
      fresh = true;
    } catch (err) {
      if (!String(err?.message || err).toLowerCase().includes("already attach")) throw err;
    }
  }
  clearTimeout(debuggerTimers.get(tabId));
  debuggerTimers.set(
    tabId,
    setTimeout(() => {
      debuggerTimers.delete(tabId);
      chrome.debugger.detach({ tabId }).catch(() => {});
    }, 5000)
  );
  return fresh;
}

async function trustedClick(tabId, x, y, button = "left") {
  await holdDebugger(tabId);
  const target = { tabId };
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
  await new Promise((r) => setTimeout(r, 120));
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: 1 });
  await new Promise((r) => setTimeout(r, 50));
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: 1 });
}

async function findFlowTab(createIfMissing = false) {
  const tabs = await chrome.tabs.query({ url: FLOW_MATCHES });
  for (const tab of tabs) {
    if (tab.id !== undefined && isFlowUrl(tab.url || "")) return tab;
  }
  if (!createIfMissing) return null;
  const created = await chrome.tabs.create({ url: FLOW_URL, active: true });
  return created;
}

async function getFlowTabState() {
  const tabs = await chrome.tabs.query({ url: FLOW_MATCHES });
  if (tabs.length === 0) return { state: "none", tabId: null, url: "" };
  for (const tab of tabs) {
    if (!tab.active) continue;
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    if (win && win.state !== "minimized") {
      return { state: "visible", tabId: tab.id, url: tab.url || "" };
    }
  }
  return { state: "hidden", tabId: tabs[0].id, url: tabs[0].url || "" };
}

async function ensureCaptureLoaded(tabId) {
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CAPTURE_SCRIPT_ID] }).catch(() => []);
  if (existing.length === 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: CAPTURE_SCRIPT_ID,
        js: ["capture.js"],
        matches: FLOW_MATCHES,
        runAt: "document_start",
        world: "MAIN",
        persistAcrossSessions: false
      }
    ]);
  }
  const [check] = await chrome.scripting
    .executeScript({
      target: { tabId },
      world: "MAIN",
      func: () => window[Symbol.for("premiumFlow.capture")] === true
    })
    .catch(() => []);
  if (!check?.result) {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      files: ["capture.js"]
    }).catch(() => {});
  }
}

async function ensureContentReady(tabId, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  let injected = false;
  while (Date.now() < deadline) {
    const resp = await chrome.tabs.sendMessage(tabId, { t: "page.status" }).catch(() => null);
    if (resp?.ok) return true;
    if (!injected) {
      injected = true;
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}

function getEffectiveDelays() {
  const preset = SPEED_PRESETS[settings.speedNotch] || SPEED_PRESETS[3];
  if (settings.speedMode === "manual") {
    const iMin = Math.max(0, Number(settings.customImageMinMs) || preset.imageDelay[0]);
    const iMax = Math.max(iMin, Number(settings.customImageMaxMs) || preset.imageDelay[1]);
    const bMin = Math.max(0, Number(settings.customBatchMinMs) || preset.batchDelay[0]);
    const bMax = Math.max(bMin, Number(settings.customBatchMaxMs) || preset.batchDelay[1]);
    return { imageDelay: [iMin, iMax], batchDelay: [bMin, bMax] };
  }
  return { imageDelay: preset.imageDelay, batchDelay: preset.batchDelay };
}

function randomBetween([min, max]) {
  return min + Math.random() * Math.max(0, max - min);
}

async function resolveJobImages(job) {
  if (Array.isArray(job.localImages) && job.localImages.length > 0) return job.localImages;
  const files = bridgeInputFiles.get(job.id) || [];
  if (files.length === 0) return [];
  const port = settings.bridgePort || DEFAULT_BRIDGE_PORT;
  const resolved = [];
  for (const f of files) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/files/${f.token}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const dataUrl = await new Promise((res, rej) => {
        const reader = new FileReader();
        reader.onload = () => res(reader.result);
        reader.onerror = () => rej(reader.error);
        reader.readAsDataURL(blob);
      });
      resolved.push({ name: f.name, mime: f.mime, dataUrl });
    } catch (err) {
      await log("error", "bridge", `Failed to fetch input file ${f.name}`, String(err));
    }
  }
  return resolved;
}

function sendBridge(msg) {
  if (bridgeSocket && bridgeSocket.readyState === WebSocket.OPEN) {
    bridgeSocket.send(JSON.stringify(msg));
  }
}

async function pushBridgeStatus() {
  const stats = await getStats();
  const tabState = await getFlowTabState();
  const active = queue.filter((j) => j.status === "running" || j.status === "downloading").length;
  sendBridge({
    t: "ext.status",
    loggedIn: true,
    plan: "unlimited",
    usedToday: stats.images + stats.videos,
    dailyLimit: null,
    usage: { image: stats.images, video: stats.videos },
    limits: null,
    pausedReason: isPaused ? "Paused from Premium Flow side panel" : null,
    activeJobs: active,
    grokVisible: tabState.state === "visible",
    flowTabState: tabState.state
  });
}

async function runQueueLoop() {
  if (isRunning) return;
  await ensureQueue();
  await ensureSettings();
  if (isPaused) {
    await log("info", "queue", "Queue is paused — waiting for Play");
    return;
  }

  isRunning = true;
  await chrome.alarms.create("pf:keepalive", { periodInMinutes: 0.5 });
  await persistQueue();
  await log("info", "queue", "Queue runner started (unlimited mode)");

  try {
    while (isRunning && !isPaused) {
      const nextJob = queue.find((j) => j.status === "queued");
      if (!nextJob) break;

      nextJob.status = "running";
      nextJob.stage = "preparing";
      nextJob.progress = 10;
      nextJob.startedAt = Date.now();
      nextJob.error = undefined;
      await persistQueue();

      let tab = await findFlowTab(true);
      if (!tab?.id) {
        nextJob.status = "failed";
        nextJob.error = "Could not open or locate Google Flow tab";
        nextJob.finishedAt = Date.now();
        sendBridge({ t: "job.failed", jobId: nextJob.id, reason: nextJob.error, retryable: true });
        await persistQueue();
        continue;
      }

      activeTabId = tab.id;
      await ensureCaptureLoaded(tab.id);
      const ready = await ensureContentReady(tab.id);
      if (!ready) {
        nextJob.status = "failed";
        nextJob.error = "Google Flow page content script did not respond — reload the Flow tab";
        nextJob.finishedAt = Date.now();
        sendBridge({ t: "job.failed", jobId: nextJob.id, reason: nextJob.error, retryable: true });
        await persistQueue();
        continue;
      }

      const images = await resolveJobImages(nextJob);
      const effectiveParams = {
        ...nextJob.params,
        imageModel: normalizeModelId(nextJob.params?.imageModel || (isVideoMode(nextJob.mode) ? settings.defaultVideoModel : settings.defaultImageModel)),
        downloadImageQuality: settings.upscaleImage2k ? "2k" : "1k",
        downloadVideoQuality: settings.upscaleVideo1080p ? "1080p" : "720p",
        downloadSubfolder: nextJob.params?.downloadSubfolder || settings.downloadSubfolder || "flow-auto",
        autoRenameFiles: nextJob.params?.autoRenameFiles ?? settings.autoRenameFiles,
        newProject: nextJob.params?.newProject ?? settings.newProjectPerRun
      };

      downloadContexts.set(nextJob.id, {
        subfolder: effectiveParams.downloadSubfolder,
        prompt: nextJob.prompt,
        autoRename: effectiveParams.autoRenameFiles,
        outputCounter: 0
      });

      await log("info", "queue", `Dispatching job ${nextJob.id} (${nextJob.mode}, ${effectiveParams.imageModel})`);

      const result = await chrome.tabs
        .sendMessage(tab.id, {
          t: "job.execute",
          job: { ...nextJob, params: effectiveParams },
          images
        })
        .catch((err) => ({ ok: false, error: String(err?.message || err) }));

      if (nextJob.status === "cancelled") {
        await persistQueue();
        continue;
      }

      if (result?.ok) {
        const files = Array.isArray(result.files) ? result.files : [];
        nextJob.status = "done";
        nextJob.stage = "done";
        nextJob.progress = 100;
        nextJob.files = files;
        nextJob.warning = result.warning;
        nextJob.finishedAt = Date.now();
        await incrementStats(nextJob.mode, Math.max(1, files.length));
        await log("info", "queue", `Completed job ${nextJob.id} (${files.length} file(s))`);
        sendBridge({ t: "job.result", jobId: nextJob.id, files, warning: result.warning });
      } else {
        nextJob.status = "failed";
        nextJob.stage = "failed";
        nextJob.error = result?.error || "Generation failed";
        nextJob.finishedAt = Date.now();
        await log("error", "queue", `Failed job ${nextJob.id}: ${nextJob.error}`);
        sendBridge({ t: "job.failed", jobId: nextJob.id, reason: nextJob.error, retryable: result?.retryable !== false });
      }

      downloadContexts.delete(nextJob.id);
      bridgeInputFiles.delete(nextJob.id);
      await persistQueue();
      await pushBridgeStatus();

      const hasMore = queue.some((j) => j.status === "queued");
      if (hasMore && !isPaused && isRunning) {
        const { imageDelay } = getEffectiveDelays();
        const waitMs = Math.round(randomBetween(imageDelay));
        await log("debug", "queue", `Pacing wait ${waitMs}ms before next prompt`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  } finally {
    isRunning = false;
    activeTabId = null;
    await chrome.alarms.clear("pf:keepalive");
    await persistQueue();
    await pushBridgeStatus();
  }
}

async function enqueueJob(job, source = "ui", inputFiles = []) {
  await ensureQueue();
  const record = {
    id: job.id || `pf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    mode: job.mode || "flow-text-to-image",
    prompt: job.prompt,
    params: job.params || {},
    localImages: job.localImages || [],
    assetRefs: job.assetRefs || [],
    characterRefs: job.characterRefs || [],
    source,
    status: "queued",
    stage: "queued",
    progress: 0,
    files: [],
    createdAt: Date.now()
  };
  if (inputFiles.length > 0) bridgeInputFiles.set(record.id, inputFiles);
  queue.push(record);
  await persistQueue();
  if (source === "bridge") sendBridge({ t: "job.accepted", jobId: record.id });
  if (!isPaused) runQueueLoop().catch((err) => log("error", "queue", "Runner crash", String(err)));
  return record;
}

// Local WebSocket Bridge client (127.0.0.1:8791)
function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectBridge();
  }, reconnectDelayMs);
  reconnectDelayMs = Math.min(reconnectDelayMs * 1.4, 20000);
}

async function connectBridge() {
  if (bridgeSocket && (bridgeSocket.readyState === WebSocket.OPEN || bridgeSocket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  await ensureSettings();
  const port = settings.bridgePort || DEFAULT_BRIDGE_PORT;
  try {
    await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1200) });
  } catch {
    scheduleReconnect();
    return;
  }

  let ws;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  } catch {
    scheduleReconnect();
    return;
  }

  bridgeSocket = ws;
  ws.onopen = async () => {
    reconnectDelayMs = 1500;
    await log("info", "bridge", `Connected to local bridge on :${port}`);
    sendBridge({
      t: "ext.hello",
      extVersion: chrome.runtime.getManifest().version,
      loggedIn: true,
      plan: "unlimited",
      site: "flow"
    });
    await pushBridgeStatus();
  };

  ws.onmessage = async (event) => {
    let msg;
    try {
      msg = JSON.parse(String(event.data));
    } catch {
      return;
    }
    switch (msg.t) {
      case "bridge.hello":
        await pushBridgeStatus();
        break;
      case "job.submit":
        await enqueueJob({ ...msg.job, id: msg.jobId }, "bridge", msg.inputFiles || []);
        break;
      case "job.cancel": {
        const target = queue.find((j) => j.id === msg.jobId);
        if (target) {
          target.status = "cancelled";
          target.finishedAt = Date.now();
          if (activeTabId) chrome.tabs.sendMessage(activeTabId, { t: "job.cancel", jobId: msg.jobId }).catch(() => {});
          await persistQueue();
        }
        break;
      }
      case "queue.stop":
        isPaused = true;
        await chrome.storage.local.set({ [STORAGE_KEYS.paused]: true });
        if (activeTabId) chrome.tabs.sendMessage(activeTabId, { t: "job.abort" }).catch(() => {});
        await persistQueue();
        break;
      case "queue.clear":
        await ensureQueue();
        queue = queue.filter((j) => j.status === "running" || j.status === "downloading");
        await persistQueue();
        break;
      case "status.query":
        await pushBridgeStatus();
        break;
      case "ext.reload":
        chrome.runtime.reload();
        break;
      case "logs.query":
        await ensureLogs();
        sendBridge({ t: "logs.result", entries: logs });
        break;
      case "healthcheck.run": {
        const tab = await findFlowTab(false);
        if (!tab?.id) {
          sendBridge({ t: "healthcheck.result", entries: [] });
          break;
        }
        await ensureContentReady(tab.id, 5000);
        const res = await chrome.tabs.sendMessage(tab.id, { t: "healthcheck.run" }).catch(() => null);
        sendBridge({ t: "healthcheck.result", entries: res?.entries || [], url: tab.url || "" });
        break;
      }
    }
  };

  ws.onclose = () => {
    if (bridgeSocket === ws) {
      bridgeSocket = null;
      scheduleReconnect();
    }
  };
  ws.onerror = () => {};
}

// Runtime message router for side panel and content scripts.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handle = (promise) => {
    promise
      .then((data) => sendResponse(data ?? { ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  };

  switch (msg?.t) {
    case "state.get":
      return handle(
        Promise.all([ensureQueue(), ensureSettings(), getStats(), getFlowTabState()]).then(
          ([jobs, cfg, stats, tabState]) => ({
            ok: true,
            jobs,
            settings: cfg,
            stats,
            tabState,
            running: isRunning,
            paused: isPaused,
            bridgeConnected: bridgeSocket?.readyState === WebSocket.OPEN,
            version: chrome.runtime.getManifest().version
          })
        )
      );

    case "settings.update":
      return handle(saveSettings(msg.patch || {}).then((updated) => ({ ok: true, settings: updated })));

    case "queue.enqueue":
      return handle(enqueueJob(msg.job, "ui").then((job) => ({ ok: true, job })));

    case "queue.pause":
      isPaused = true;
      return handle(
        chrome.storage.local.set({ [STORAGE_KEYS.paused]: true }).then(async () => {
          if (activeTabId) chrome.tabs.sendMessage(activeTabId, { t: "job.abort" }).catch(() => {});
          await persistQueue();
          return { ok: true, paused: true };
        })
      );

    case "queue.resume":
      isPaused = false;
      return handle(
        chrome.storage.local.set({ [STORAGE_KEYS.paused]: false }).then(async () => {
          await persistQueue();
          runQueueLoop().catch((err) => log("error", "queue", "Resume error", String(err)));
          return { ok: true, paused: false };
        })
      );

    case "queue.cancel":
      return handle(
        ensureQueue().then(async () => {
          const item = queue.find((j) => j.id === msg.jobId);
          if (item) {
            item.status = "cancelled";
            item.finishedAt = Date.now();
            if (activeTabId) chrome.tabs.sendMessage(activeTabId, { t: "job.cancel", jobId: msg.jobId }).catch(() => {});
            await persistQueue();
          }
          return { ok: true };
        })
      );

    case "queue.clearDone":
      return handle(
        ensureQueue().then(async () => {
          queue = queue.filter((j) => j.status === "queued" || j.status === "running" || j.status === "downloading");
          await persistQueue();
          return { ok: true };
        })
      );

    case "queue.clearAll":
      return handle(
        ensureQueue().then(async () => {
          if (activeTabId) chrome.tabs.sendMessage(activeTabId, { t: "job.abort" }).catch(() => {});
          queue = [];
          isPaused = false;
          await chrome.storage.local.set({ [STORAGE_KEYS.paused]: false });
          await persistQueue();
          await log("info", "queue", "Queue cleared");
          return { ok: true };
        })
      );

    case "job.progress": {
      const target = queue.find((j) => j.id === msg.jobId);
      if (target) {
        if (msg.stage) target.stage = msg.stage;
        if (typeof msg.progress === "number") target.progress = msg.progress;
        persistQueue().catch(() => {});
        sendBridge({ t: "job.progress", jobId: msg.jobId, stage: msg.stage, message: msg.message });
      }
      sendResponse({ ok: true });
      return false;
    }

    case "download.direct":
      return handle(downloadMediaDirect(msg.jobId, msg.url, msg.kind || "image", msg.ctx).then((path) => ({ ok: true, path })));

    case "download.captureFlow":
      return handle(captureUpscaledDownload(msg.jobId, msg.timeoutMs || 90000, msg.kind || "image", msg.ctx).then((path) => ({ ok: true, path })));

    case "download.captureCancel":
      activeUpscaleCapture?.();
      sendResponse({ ok: true });
      return false;

    case "debugger.hold":
      return handle(
        (sender.tab?.id !== undefined ? holdDebugger(sender.tab.id) : Promise.resolve(false)).then((fresh) => ({
          ok: true,
          fresh
        }))
      );

    case "click.trusted":
      return handle(
        (async () => {
          const tabId = sender.tab?.id;
          if (tabId === undefined) throw new Error("Missing sender tab ID");
          await trustedClick(tabId, msg.x, msg.y, msg.button || "left");
          return { ok: true };
        })()
      );

    case "flow.open":
      return handle(findFlowTab(true).then(() => ({ ok: true })));

    case "flow.focus":
      return handle(
        (async () => {
          const tab = await findFlowTab(true);
          if (tab?.id) {
            await chrome.windows.update(tab.windowId, { focused: true, state: "normal" }).catch(() => {});
            await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
          }
          return { ok: true };
        })()
      );

    case "flow.sideBySide":
      return handle(
        (async () => {
          const tab = await findFlowTab(true);
          if (tab?.id) {
            const displays = await chrome.windows.getLastFocused().catch(() => null);
            const width = Math.max(760, Math.round((displays?.width || 1440) * 0.62));
            await chrome.windows.update(tab.windowId, {
              state: "normal",
              left: 0,
              top: 0,
              width,
              focused: true
            }).catch(() => {});
            await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
          }
          return { ok: true };
        })()
      );

    case "healthcheck.run":
      return handle(
        (async () => {
          const tab = await findFlowTab(false);
          if (!tab?.id) {
            return { ok: false, error: "Open https://flow.google.com first to run the live DOM healthcheck." };
          }
          const ready = await ensureContentReady(tab.id, 6000);
          if (!ready) {
            return { ok: false, error: "Content script not active on Flow tab — refresh flow.google.com." };
          }
          const res = await chrome.tabs.sendMessage(tab.id, { t: "healthcheck.run" });
          return { ok: true, url: tab.url || "", entries: res?.entries || [] };
        })()
      );

    case "logs.get":
      return handle(ensureLogs().then((entries) => ({ ok: true, entries })));

    case "logs.clear":
      logs = [];
      return handle(chrome.storage.local.remove(STORAGE_KEYS.logs).then(() => ({ ok: true })));

    case "downloads.showFolder":
      chrome.downloads.showDefaultFolder();
      sendResponse({ ok: true });
      return false;

    case "bridge.reconnect":
      connectBridge();
      sendResponse({ ok: true });
      return false;

    default:
      return false;
  }
});

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "pf:bridge-reconnect") connectBridge();
});

chrome.runtime.onInstalled.addListener((details) => {
  log("info", "bg", `Installed (${details.reason}) v${chrome.runtime.getManifest().version}`);
  chrome.alarms.create("pf:bridge-reconnect", { periodInMinutes: 0.5 });
  connectBridge();
});

chrome.runtime.onStartup.addListener(() => {
  connectBridge();
});

(async () => {
  await ensureSettings();
  await ensureQueue();
  chrome.alarms.create("pf:bridge-reconnect", { periodInMinutes: 0.5 });
  connectBridge();
  await log("info", "bg", "Premium Flow Connector v2.0.0 ready (open-source, unlimited)");
  if (!isPaused && queue.some((j) => j.status === "queued")) {
    runQueueLoop().catch(() => {});
  }
})();
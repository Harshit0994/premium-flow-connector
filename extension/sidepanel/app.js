import {
  ALL_MODELS,
  ASPECT_RATIOS,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_SETTINGS,
  DURATION_RANGE,
  FLOW_MODES,
  IMAGE_MODELS,
  MODEL_SHORT_LABELS,
  NEW_ISSUE_URL,
  REPO_URL,
  SPEED_PRESETS,
  VIDEO_MODELS,
  buildAgentSetupPrompt,
  isVideoMode
} from "../lib/constants.js";

const STUDIO_MODE_IDS = [
  "flow-text-to-image",
  "flow-image-to-image",
  "flow-text-to-video",
  "flow-frame-to-video",
  "flow-ingredients-to-video"
];

const PRIMARY_RATIOS = ASPECT_RATIOS.slice(0, 6);
const EXTRA_RATIOS = ASPECT_RATIOS.slice(6);

let state = {
  jobs: [],
  settings: { ...DEFAULT_SETTINGS },
  stats: { images: 0, videos: 0 },
  tabState: { state: "none", url: "" },
  running: false,
  paused: false,
  bridgeConnected: false,
  version: "2.0.0"
};

let studio = {
  mode: "flow-text-to-image",
  model: "nano-banana-3",
  aspectRatio: "16:9",
  outputs: 1,
  durationSec: DURATION_RANGE.defaultSec,
  refs: []
};

let logEntries = [];
let logFilter = "all";
let lastHealthcheck = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function showToast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

function sendMsg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false });
      }
    });
  });
}

async function copyText(text, label = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    showToast("Copy failed — select text manually");
  }
}

function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  return sendMsg({ t: "settings.update", patch }).then((res) => {
    if (res?.settings) state.settings = res.settings;
    renderHeader();
    renderMetrics();
    renderSpeed();
    renderSetup();
  });
}

function fillSelect(el, items, value) {
  el.innerHTML = "";
  for (const item of items) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = item.label;
    if (item.id === value) opt.selected = true;
    el.appendChild(opt);
  }
}

function renderHeader() {
  const dot = $("bridgeDot");
  const label = $("bridgeLabel");
  if (state.bridgeConnected) {
    dot.className = "dot live";
    label.textContent = "Bridge Live";
  } else {
    dot.className = "dot off";
    label.textContent = "Bridge Off";
  }
}

function renderHero() {
  const activeCount = state.jobs.filter((j) => j.status === "running" || j.status === "downloading").length;
  const queuedCount = state.jobs.filter((j) => j.status === "queued").length;
  const tabState = state.tabState?.state || "none";
  const orb = $("heroOrbInner");
  const icon = $("heroIcon");
  const title = $("heroTitle");
  const desc = $("heroDesc");
  const actionLabel = $("btnFlowActionLabel");
  const playLabel = $("playPauseLabel");
  const playIcon = $("playPauseIcon");

  if (state.paused) {
    orb.className = "hero-orb-inner warn";
    icon.innerHTML = '<rect x="7" y="5" width="3.5" height="14" rx="1"></rect><rect x="13.5" y="5" width="3.5" height="14" rx="1"></rect>';
    title.textContent = "Queue Paused";
    desc.textContent = `${queuedCount} queued · Press Play to continue unlimited runs`;
  } else if (activeCount > 0) {
    orb.className = "hero-orb-inner";
    icon.innerHTML = '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>';
    title.textContent = "Generating...";
    desc.textContent = `${activeCount} active · ${queuedCount} waiting in local queue`;
  } else if (tabState === "none") {
    orb.className = "hero-orb-inner warn";
    icon.innerHTML = '<circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><circle cx="12" cy="16" r="0.6" fill="currentColor"></circle>';
    title.textContent = "Open Google Flow";
    desc.textContent = "Launch flow.google.com and sign in with Google to start";
  } else if (tabState === "hidden") {
    orb.className = "hero-orb-inner warn";
    icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
    title.textContent = "Flow Tab Hidden";
    desc.textContent = "Keep flow.google.com visible for reliable automation";
  } else {
    orb.className = "hero-orb-inner";
    icon.innerHTML = '<circle cx="12" cy="12" r="9"></circle><path d="M8.5 12.5l2.5 2.5 4.5-5"></path>';
    title.textContent = "Ready to Generate";
    desc.textContent = "Connected to flow.google.com · Unlimited local queue";
  }

  if (tabState === "none") actionLabel.textContent = "Open Flow";
  else if (tabState === "hidden") actionLabel.textContent = "Bring Flow Forward";
  else actionLabel.textContent = "Arrange Side by Side";

  if (state.paused) {
    playLabel.textContent = "Play";
    playIcon.innerHTML = '<polygon points="6 4 20 12 6 20 6 4"></polygon>';
  } else {
    playLabel.textContent = "Pause";
    playIcon.innerHTML = '<rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect>';
  }
}

function renderMetrics() {
  const totalToday = (state.stats?.images || 0) + (state.stats?.videos || 0);
  const activeCount = state.jobs.filter((j) => j.status === "running" || j.status === "downloading").length;
  $("metricToday").textContent = `${totalToday} / ∞`;
  $("metricActive").textContent = `${activeCount} ${activeCount === 1 ? "Job" : "Jobs"}`;
  $("metricPort").textContent = `:${state.settings.bridgePort || DEFAULT_BRIDGE_PORT}`;
}

function renderSpeed() {
  const cfg = state.settings;
  const preset = SPEED_PRESETS[cfg.speedNotch] || SPEED_PRESETS[3];
  $("speedBadge").textContent = cfg.speedMode === "manual" ? "Manual" : preset.name;
  $("speedAutoBtn").classList.toggle("active", cfg.speedMode !== "manual");
  $("speedManualBtn").classList.toggle("active", cfg.speedMode === "manual");

  const notches = $("speedNotches");
  notches.innerHTML = "";
  for (const [key, info] of Object.entries(SPEED_PRESETS)) {
    const num = Number(key);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${cfg.speedNotch === num ? " active" : ""}`;
    btn.textContent = info.label;
    btn.title = `${info.name} (${info.batchSize}/batch)`;
    btn.addEventListener("click", () => updateSettings({ speedNotch: num, speedMode: "auto" }));
    notches.appendChild(btn);
  }

  $("customImageMinMs").value = cfg.customImageMinMs ?? 2500;
  $("customImageMaxMs").value = cfg.customImageMaxMs ?? 4000;
  $("customBatchMinMs").value = cfg.customBatchMinMs ?? 6000;
  $("customBatchMaxMs").value = cfg.customBatchMaxMs ?? 10000;
}

function renderDefaults() {
  const cfg = state.settings;
  fillSelect($("defaultImageModel"), IMAGE_MODELS, cfg.defaultImageModel || "nano-banana-3");
  fillSelect($("defaultVideoModel"), VIDEO_MODELS, cfg.defaultVideoModel || "omni-flash");
  $("toggleUpscale2k").checked = !!cfg.upscaleImage2k;
  $("toggleUpscale1080p").checked = !!cfg.upscaleVideo1080p;
  $("toggleNewProject").checked = !!cfg.newProjectPerRun;
}

function renderStudioControls() {
  const topEl = $("modeGridTop");
  const bottomEl = $("modeGridBottom");
  topEl.innerHTML = "";
  bottomEl.innerHTML = "";

  STUDIO_MODE_IDS.forEach((modeId, idx) => {
    const mode = FLOW_MODES.find((m) => m.id === modeId);
    if (!mode) return;
    const btn = document.createElement("button");
    btn.type = "button";
    const active = studio.mode === modeId;
    btn.className = `chip${active ? " active" : ""}`;
    btn.innerHTML = `${active ? '<span class="dot-inline"></span>' : ""}<span>${mode.label}</span>`;
    btn.addEventListener("click", () => {
      studio.mode = modeId;
      const nowVideo = isVideoMode(modeId);
      const currentIsVideo = VIDEO_MODELS.some((m) => m.id === studio.model);
      if (nowVideo && !currentIsVideo) studio.model = state.settings.defaultVideoModel || "omni-flash";
      if (!nowVideo && currentIsVideo) studio.model = state.settings.defaultImageModel || "nano-banana-3";
      renderStudioControls();
    });
    if (idx < 3) topEl.appendChild(btn);
    else bottomEl.appendChild(btn);
  });

  fillSelect($("studioModel"), ALL_MODELS, studio.model);

  const renderRatios = (container, list) => {
    container.innerHTML = "";
    for (const r of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chip${studio.aspectRatio === r ? " active" : ""}`;
      btn.textContent = r;
      btn.addEventListener("click", () => {
        studio.aspectRatio = r;
        renderStudioControls();
      });
      container.appendChild(btn);
    }
  };
  renderRatios($("ratioGridPrimary"), PRIMARY_RATIOS);
  renderRatios($("ratioGridExtra"), EXTRA_RATIOS);

  const outGroup = $("outputsGroup");
  outGroup.innerHTML = "";
  for (const n of [1, 2, 3, 4]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${studio.outputs === n ? " active" : ""}`;
    btn.textContent = `x${n}`;
    btn.addEventListener("click", () => {
      studio.outputs = n;
      renderStudioControls();
    });
    outGroup.appendChild(btn);
  }

  const enableDuration = isVideoMode(studio.mode) && !String(studio.model || "").startsWith("veo-");
  $("durationBox").classList.toggle("disabled", !enableDuration);
  $("durationSlider").value = String(studio.durationSec);
  $("durationLabel").textContent = `${studio.durationSec}s`;

  const modeMeta = FLOW_MODES.find((m) => m.id === studio.mode);
  const maxRefs = modeMeta?.maxRefs || 0;
  $("refDropLabel").textContent =
    maxRefs === 0
      ? "Optional: attach reference image(s) (auto-switches if needed)"
      : studio.mode === "flow-frame-to-video"
        ? "Drop or pick Start / End frame image(s) (up to 2)"
        : `Drop or pick reference image(s) (up to ${maxRefs})`;

  renderThumbs();
}

function renderThumbs() {
  const wrap = $("refThumbs");
  wrap.innerHTML = "";
  studio.refs.forEach((ref, idx) => {
    const box = document.createElement("div");
    box.className = "thumb";
    const img = document.createElement("img");
    img.src = ref.dataUrl;
    img.alt = ref.name;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "×";
    del.title = "Remove";
    del.addEventListener("click", () => {
      studio.refs.splice(idx, 1);
      renderThumbs();
    });
    box.appendChild(img);
    box.appendChild(del);
    wrap.appendChild(box);
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderQueue() {
  const list = $("queueList");
  if (!state.jobs.length) {
    list.innerHTML = '<div class="queue-empty">Queue is empty. Add a prompt above or send jobs via MCP (:8791).</div>';
    return;
  }

  const ordered = [...state.jobs].reverse();
  list.innerHTML = "";
  for (const job of ordered) {
    const card = document.createElement("div");
    card.className = "queue-item";
    const modelShort = MODEL_SHORT_LABELS[job.params?.imageModel] || job.params?.imageModel || "Flow";
    const durTag = job.params?.videoOption && isVideoMode(job.mode) ? ` · ${job.params.videoOption}` : "";
    const pct = Math.max(0, Math.min(100, Number(job.progress) || (job.status === "done" ? 100 : 0)));

    let statusIcon = "";
    let rightBtn = "";
    let extra = "";

    if (job.status === "running" || job.status === "downloading") {
      statusIcon = '<svg class="icon icon-primary spin" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.2-8.56"></path></svg>';
      rightBtn = `<button class="btn btn-icon" data-cancel="${escapeHtml(job.id)}" type="button" title="Cancel"><svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>`;
      extra = `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>`;
    } else if (job.status === "queued") {
      statusIcon = '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>';
      rightBtn = `<button class="btn btn-icon" data-cancel="${escapeHtml(job.id)}" type="button" title="Remove"><svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>`;
    } else if (job.status === "done") {
      statusIcon = '<svg class="icon icon-emerald" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M8.5 12.5l2.5 2.5 4.5-5"></path></svg>';
      rightBtn = '<button class="btn btn-icon" data-open-folder="1" type="button" title="Show in Downloads"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg></button>';
    } else {
      statusIcon = '<svg class="icon icon-danger" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>';
      if (job.error) extra = `<div class="meta-err">${escapeHtml(job.error)}</div>`;
    }

    const subText =
      job.status === "done"
        ? `Saved ${job.files?.length || 1} file(s) to Downloads/${escapeHtml(job.params?.downloadSubfolder || state.settings.downloadSubfolder || "flow-auto")}`
        : job.status === "cancelled"
          ? "Cancelled"
          : `${escapeHtml(modelShort + durTag)}`;

    const pctHtml =
      job.status === "running" || job.status === "downloading"
        ? `<span class="meta-pct">${pct}%</span>`
        : job.source === "bridge"
          ? '<span class="meta-pill">MCP</span>'
          : "";

    card.innerHTML = `
      <div class="queue-item-top">
        <div class="queue-item-info">
          ${statusIcon}
          <div style="min-width:0;flex:1;">
            <div class="queue-prompt" title="${escapeHtml(job.prompt)}">${escapeHtml(job.prompt)}</div>
            <div class="queue-meta">
              <span class="meta-pill">${subText}</span>
              ${pctHtml}
            </div>
          </div>
        </div>
        ${rightBtn}
      </div>
      ${extra}
    `;
    list.appendChild(card);
  }

  list.querySelectorAll("[data-cancel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      sendMsg({ t: "queue.cancel", jobId: btn.getAttribute("data-cancel") });
    });
  });
  list.querySelectorAll("[data-open-folder]").forEach((btn) => {
    btn.addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }));
  });
}

function renderSetup() {
  const port = state.settings.bridgePort || DEFAULT_BRIDGE_PORT;
  $("setupPortTag").textContent = `MCP · :${port}`;
  const badge = $("setupBridgeBadge");
  if (state.bridgeConnected) {
    badge.className = "chip-badge";
    badge.textContent = `Connected :${port}`;
  } else {
    badge.className = "chip-badge muted";
    badge.textContent = "Disconnected";
  }

  $("mcpSnippet").textContent = JSON.stringify(
    {
      mcpServers: {
        "premium-flow": {
          command: "node",
          args: ["<PATH>/premium-flow-connector/bridge-mcp/dist/index.js"]
        }
      }
    },
    null,
    2
  );

  $("bridgePortInput").value = String(port);
  $("downloadSubfolderInput").value = state.settings.downloadSubfolder || "flow-auto";
  $("toggleAutoRename").checked = state.settings.autoRenameFiles !== false;
}

function formatTime(ts) {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

function renderLogs() {
  const consoleEl = $("logConsole");
  const filtered = logEntries.filter((e) => logFilter === "all" || e.level === logFilter);
  if (!filtered.length) {
    consoleEl.innerHTML = '<div class="card-sub">No log entries matching filter.</div>';
    return;
  }
  const recent = filtered.slice(-100);
  consoleEl.innerHTML = recent
    .map(
      (e) =>
        `<div class="log-line"><span class="log-ts">${formatTime(e.ts)}</span><span class="log-lvl ${escapeHtml(e.level)}">[${escapeHtml(e.level).toUpperCase()}]</span><span>${escapeHtml(e.msg)}</span></div>`
    )
    .join("");
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

function buildRedactedReport() {
  const hcSummary = lastHealthcheck?.entries
    ? lastHealthcheck.entries.map((e) => `- ${e.key}: ${e.matched ? "MATCH" : "MISS"} (${e.strategy})`).join("\n")
    : "Not run yet";
  const recentLogs = logEntries
    .slice(-25)
    .map((e) => `${formatTime(e.ts)} [${e.level.toUpperCase()}] ${e.ctx}: ${e.msg}`)
    .join("\n")
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s]+/g, "$1<USER>")
    .replace(/(\/Users\/|\/home\/)[^/\s]+/g, "$1<USER>");
  return `### Premium Flow Connector Diagnostic Report
- Version: ${state.version}
- Bridge: ${state.bridgeConnected ? "connected" : "disconnected"} (port ${state.settings.bridgePort || DEFAULT_BRIDGE_PORT})
- Flow Tab: ${state.tabState?.state || "unknown"}
- Queue: ${state.jobs.length} total (${state.jobs.filter((j) => j.status === "queued").length} queued)
- Default Models: image=${state.settings.defaultImageModel}, video=${state.settings.defaultVideoModel}

### DOM Healthcheck
${hcSummary}

### Recent Logs (Redacted)
\`\`\`
${recentLogs || "(empty)"}
\`\`\``;
}

function renderAll() {
  renderHeader();
  renderHero();
  renderMetrics();
  renderSpeed();
  renderDefaults();
  renderStudioControls();
  renderQueue();
  renderSetup();
  renderLogs();
}

async function refreshState() {
  const res = await sendMsg({ t: "state.get" });
  if (res?.ok) {
    state = { ...state, ...res };
    if (!studio.model) studio.model = state.settings.defaultImageModel || "nano-banana-3";
    renderAll();
  }
}

async function refreshLogs() {
  const res = await sendMsg({ t: "logs.get" });
  if (res?.ok && Array.isArray(res.entries)) {
    logEntries = res.entries;
    renderLogs();
  }
}

function readFilesAsRefs(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith("image/"));
  if (!files.length) return;
  for (const file of files.slice(0, 10)) {
    const reader = new FileReader();
    reader.onload = () => {
      studio.refs.push({ name: file.name, mime: file.type, dataUrl: String(reader.result) });
      renderThumbs();
    };
    reader.readAsDataURL(file);
  }
}

function bindEvents() {
  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll(".tab-panel").forEach((p) => {
        p.classList.toggle("active", p.id === `tab-${target}`);
      });
      $("footerText").textContent =
        target === "studio"
          ? "100% Local · Unlimited Queue · Zero Limits"
          : target === "help"
            ? `Premium Flow v${state.version} · Not affiliated with Google · MIT License`
            : "100% Local · No Sign-In · Open Source";
      if (target === "help") refreshLogs();
    });
  });

  // Header reconnect
  $("bridgePill").addEventListener("click", () => {
    sendMsg({ t: "bridge.reconnect" });
    showToast("Reconnecting to local bridge...");
    setTimeout(refreshState, 900);
  });

  // Home Hero actions
  $("btnFlowAction").addEventListener("click", async () => {
    const tState = state.tabState?.state || "none";
    if (tState === "none") await sendMsg({ t: "flow.open" });
    else if (tState === "hidden") await sendMsg({ t: "flow.focus" });
    else await sendMsg({ t: "flow.sideBySide" });
    setTimeout(refreshState, 500);
  });

  $("btnPlayPause").addEventListener("click", async () => {
    await sendMsg({ t: state.paused ? "queue.resume" : "queue.pause" });
    await refreshState();
  });

  $("btnClearQueue").addEventListener("click", async () => {
    await sendMsg({ t: "queue.clearAll" });
    showToast("Queue cleared");
    await refreshState();
  });

  // Speed & Pacing
  $("speedAutoBtn").addEventListener("click", () => updateSettings({ speedMode: "auto" }));
  $("speedManualBtn").addEventListener("click", () => {
    $("delayAccordion").classList.add("open");
    updateSettings({ speedMode: "manual" });
  });
  $("delayAccordionBtn").addEventListener("click", () => $("delayAccordion").classList.toggle("open"));

  ["customImageMinMs", "customImageMaxMs", "customBatchMinMs", "customBatchMaxMs"].forEach((id) => {
    $(id).addEventListener("change", (e) => {
      const val = Math.max(0, Number(e.target.value) || 0);
      updateSettings({ [id]: val, speedMode: "manual" });
    });
  });

  // Defaults
  $("defaultImageModel").addEventListener("change", (e) => updateSettings({ defaultImageModel: e.target.value }));
  $("defaultVideoModel").addEventListener("change", (e) => updateSettings({ defaultVideoModel: e.target.value }));
  $("toggleUpscale2k").addEventListener("change", (e) => updateSettings({ upscaleImage2k: e.target.checked }));
  $("toggleUpscale1080p").addEventListener("change", (e) => updateSettings({ upscaleVideo1080p: e.target.checked }));
  $("toggleNewProject").addEventListener("change", (e) => updateSettings({ newProjectPerRun: e.target.checked }));

  // Studio
  $("studioModel").addEventListener("change", (e) => {
    studio.model = e.target.value;
    const pickedVideo = VIDEO_MODELS.some((m) => m.id === studio.model);
    if (pickedVideo && !isVideoMode(studio.mode)) studio.mode = "flow-text-to-video";
    if (!pickedVideo && isVideoMode(studio.mode)) studio.mode = "flow-text-to-image";
    renderStudioControls();
  });

  $("toggleMoreRatios").addEventListener("click", () => {
    const extra = $("ratioGridExtra");
    const open = extra.classList.toggle("open");
    $("toggleMoreRatios").textContent = open ? "− Less ratios" : "+ More ratios";
  });

  $("durationSlider").addEventListener("input", (e) => {
    studio.durationSec = Number(e.target.value);
    $("durationLabel").textContent = `${studio.durationSec}s`;
  });

  const dz = $("refDropzone");
  const fileInput = $("refFileInput");
  dz.addEventListener("click", () => fileInput.click());
  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    readFilesAsRefs(e.dataTransfer.files);
  });
  fileInput.addEventListener("change", () => {
    readFilesAsRefs(fileInput.files);
    fileInput.value = "";
  });

  $("btnEnqueue").addEventListener("click", async () => {
    const prompt = $("studioPrompt").value.trim();
    if (!prompt) {
      showToast("Enter a prompt first");
      $("studioPrompt").focus();
      return;
    }

    let mode = studio.mode;
    if (studio.refs.length > 0 && mode === "flow-text-to-image") mode = "flow-image-to-image";
    if (studio.refs.length > 0 && mode === "flow-text-to-video") mode = "flow-ingredients-to-video";

    const job = {
      mode,
      prompt,
      localImages: studio.refs.slice(),
      params: {
        imageModel: studio.model,
        aspectRatio: studio.aspectRatio,
        outputsPerPrompt: studio.outputs,
        ...(isVideoMode(mode) && !studio.model.startsWith("veo-") ? { videoOption: `${studio.durationSec}s` } : {}),
        downloadSubfolder: state.settings.downloadSubfolder || "flow-auto",
        autoRenameFiles: state.settings.autoRenameFiles !== false,
        newProject: !!state.settings.newProjectPerRun
      }
    };

    const res = await sendMsg({ t: "queue.enqueue", job });
    if (res?.ok) {
      $("studioPrompt").value = "";
      studio.refs = [];
      renderThumbs();
      showToast("Added to queue!");
      await refreshState();
    } else {
      showToast(res?.error || "Could not enqueue job");
    }
  });

  $("btnClearDone").addEventListener("click", () => sendMsg({ t: "queue.clearDone" }));
  $("btnOpenDownloads").addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }));

  // Setup
  $("btnCopySetupPrompt").addEventListener("click", () => copyText(buildAgentSetupPrompt(), "Agent setup prompt copied!"));
  $("btnCopyMcpJson").addEventListener("click", () => copyText($("mcpSnippet").textContent, "MCP JSON copied!"));
  $("btnReconnectBridge").addEventListener("click", () => {
    sendMsg({ t: "bridge.reconnect" });
    showToast("Reconnecting...");
    setTimeout(refreshState, 900);
  });
  $("btnSetupOpenDownloads").addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }));
  $("bridgePortInput").addEventListener("change", (e) => {
    const port = Math.min(65535, Math.max(1024, Number(e.target.value) || DEFAULT_BRIDGE_PORT));
    updateSettings({ bridgePort: port }).then(() => {
      sendMsg({ t: "bridge.reconnect" });
      showToast(`Bridge port set to ${port}`);
    });
  });
  $("downloadSubfolderInput").addEventListener("change", (e) => {
    updateSettings({ downloadSubfolder: e.target.value.trim() || "flow-auto" });
  });
  $("toggleAutoRename").addEventListener("change", (e) => updateSettings({ autoRenameFiles: e.target.checked }));

  // Help
  $("btnCopyDebugReport").addEventListener("click", () => copyText(buildRedactedReport(), "Redacted debug report copied!"));
  $("btnReportIssue").addEventListener("click", () => {
    const body = encodeURIComponent(buildRedactedReport());
    const url = `${NEW_ISSUE_URL}?title=${encodeURIComponent("[Bug] ")}&body=${body}`;
    chrome.tabs.create({ url });
  });
  $("linkIssues").href = `${REPO_URL}/issues`;
  $("linkRepo").href = REPO_URL;

  $("btnRunHealthcheck").addEventListener("click", async () => {
    const btn = $("btnRunHealthcheck");
    btn.disabled = true;
    btn.textContent = "Checking...";
    const res = await sendMsg({ t: "healthcheck.run" });
    btn.disabled = false;
    btn.textContent = "Run Check";
    lastHealthcheck = res;

    if (!res?.ok) {
      $("hcBadge").className = "chip-badge err";
      $("hcBadge").textContent = "Error";
      $("hcTabUrl").textContent = res?.error || "Flow tab unavailable";
      $("hcList").innerHTML = `<div class="hc-row"><span class="meta-err">${escapeHtml(res?.error || "Check failed")}</span></div>`;
      return;
    }

    const entries = res.entries || [];
    const matched = entries.filter((e) => e.matched).length;
    $("hcTabUrl").textContent = res.url ? res.url.replace(/^https?:\/\//, "").slice(0, 36) : "flow.google.com";
    const badge = $("hcBadge");
    badge.className = matched === entries.length ? "chip-badge" : matched > 0 ? "chip-badge warn" : "chip-badge err";
    badge.textContent = `${matched} / ${entries.length} Matched`;

    $("hcList").innerHTML = entries
      .map(
        (e) => `
          <div class="hc-row">
            <span class="hc-key">${escapeHtml(e.key)}</span>
            <span class="hc-status ${e.matched ? "ok" : "miss"}">${e.matched ? "Matched ✓" : "Missing ✕"}</span>
          </div>
        `
      )
      .join("");
  });

  $("logFilters").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      logFilter = chip.getAttribute("data-lvl") || "all";
      $("logFilters").querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderLogs();
    });
  });

  $("btnCopyLogs").addEventListener("click", () => {
    const txt = logEntries.map((e) => `${formatTime(e.ts)} [${e.level.toUpperCase()}] ${e.ctx}: ${e.msg}`).join("\n");
    copyText(txt || "(no logs)", "Logs copied!");
  });

  $("btnClearLogs").addEventListener("click", async () => {
    await sendMsg({ t: "logs.clear" });
    logEntries = [];
    renderLogs();
    showToast("Logs cleared");
  });

  // Live updates from background service worker
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.t === "queue.state") {
      state.jobs = msg.jobs || [];
      state.running = !!msg.running;
      state.paused = !!msg.paused;
      renderHero();
      renderMetrics();
      renderQueue();
    }
  });
}

(async () => {
  bindEvents();
  await refreshState();
  await refreshLogs();
  setInterval(refreshState, 4000);
})();

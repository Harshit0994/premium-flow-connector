import {
  ALL_MODELS,
  ASPECT_RATIOS,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_SETTINGS,
  DURATION_RANGE,
  IMAGE_MODELS,
  MODEL_SHORT_LABELS,
  NEW_ISSUE_URL,
  SPEED_PRESETS,
  VIDEO_MODELS,
  buildAgentSetupPrompt,
  isVideoMode
} from "../lib/constants.js";

const STUDIO_MODES = [
  { id: "flow-text-to-image", label: "Image" },
  { id: "flow-image-to-image", label: "Edit" },
  { id: "flow-text-to-video", label: "Video" },
  { id: "flow-frame-to-video", label: "Frames" },
  { id: "flow-ingredients-to-video", label: "Mix" }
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
let lastHc = null;
let toastTimer = null;

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
}

function sendMsg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp || { ok: false });
    });
  });
}

async function copyText(text, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(label);
  } catch {
    showToast("Copy failed");
  }
}

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  return sendMsg({ t: "settings.update", patch }).then((res) => {
    if (res?.settings) state.settings = res.settings;
    renderStats();
    renderSpeed();
    renderSettings();
  });
}

function fillSelect(el, list, selected) {
  el.innerHTML = "";
  for (const item of list) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = item.short || item.label;
    if (item.id === selected) opt.selected = true;
    el.appendChild(opt);
  }
}

function renderHeader() {
  const dot = $("bridgeDot");
  const label = $("bridgeLabel");
  dot.className = `dot ${state.bridgeConnected ? "live" : "off"}`;
  label.textContent = state.bridgeConnected ? "Live" : "Off";
}

function renderHero() {
  const active = state.jobs.filter((j) => j.status === "running" || j.status === "downloading").length;
  const queued = state.jobs.filter((j) => j.status === "queued").length;
  const tabState = state.tabState?.state || "none";
  const orb = $("heroOrb");
  const icon = $("heroIcon");
  const title = $("heroTitle");
  const sub = $("heroSub");
  const flowBtn = $("btnFlowActionLabel");
  const playLabel = $("playPauseLabel");
  const playIcon = $("playPauseIcon");

  if (state.paused) {
    orb.className = "orb-inner warn";
    icon.innerHTML = '<rect x="7" y="5" width="3.5" height="14" rx="1"></rect><rect x="13.5" y="5" width="3.5" height="14" rx="1"></rect>';
    title.textContent = "Paused";
    sub.textContent = queued ? `${queued} waiting` : "Queue paused";
  } else if (active > 0) {
    orb.className = "orb-inner busy";
    icon.innerHTML = '<path d="M21 12a9 9 0 1 1-6.2-8.56"></path>';
    icon.classList.add("spin");
    title.textContent = "Generating";
    sub.textContent = `${active} running`;
  } else if (tabState === "none") {
    icon.classList.remove("spin");
    orb.className = "orb-inner warn";
    icon.innerHTML = '<circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="12"></line><circle cx="12" cy="16" r="0.6" fill="currentColor"></circle>';
    title.textContent = "Open Flow";
    sub.textContent = "flow.google.com closed";
  } else if (tabState === "hidden") {
    icon.classList.remove("spin");
    orb.className = "orb-inner warn";
    icon.innerHTML = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>';
    title.textContent = "Tab Hidden";
    sub.textContent = "Bring Flow forward";
  } else {
    icon.classList.remove("spin");
    orb.className = "orb-inner";
    icon.innerHTML = '<circle cx="12" cy="12" r="9"></circle><path d="M8.5 12.5l2.5 2.5 4.5-5"></path>';
    title.textContent = "Ready";
    sub.textContent = "Flow connected";
  }

  if (active === 0) icon.classList.remove("spin");

  flowBtn.textContent = tabState === "none" ? "Open Flow" : tabState === "hidden" ? "Show Flow" : "Side by Side";
  playLabel.textContent = state.paused ? "Play" : "Pause";
  playIcon.innerHTML = state.paused
    ? '<polygon points="6 4 20 12 6 20 6 4"></polygon>'
    : '<rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect>';
}

function renderStats() {
  const today = (state.stats?.images || 0) + (state.stats?.videos || 0);
  const active = state.jobs.filter((j) => j.status === "running" || j.status === "downloading").length;
  $("statToday").textContent = `${today} / ∞`;
  $("statActive").textContent = String(active);
  $("statPort").textContent = `:${state.settings.bridgePort || DEFAULT_BRIDGE_PORT}`;
}

function renderSpeed() {
  const cfg = state.settings;
  const preset = SPEED_PRESETS[cfg.speedNotch] || SPEED_PRESETS[3];
  $("speedBadge").textContent = cfg.speedMode === "manual" ? "Custom" : preset.name;

  const row = $("speedNotches");
  row.innerHTML = "";
  for (const [key, info] of Object.entries(SPEED_PRESETS)) {
    const n = Number(key);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${cfg.speedMode !== "manual" && cfg.speedNotch === n ? " active" : ""}`;
    btn.textContent = info.label;
    btn.addEventListener("click", () => updateSettings({ speedNotch: n, speedMode: "auto" }));
    row.appendChild(btn);
  }
}

function renderToggles() {
  const cfg = state.settings;
  $("toggleUpscale2k").checked = !!cfg.upscaleImage2k;
  $("toggleUpscale1080p").checked = !!cfg.upscaleVideo1080p;
  $("toggleNewProject").checked = !!cfg.newProjectPerRun;
}

function renderStudio() {
  const modeRow = $("modeRow");
  modeRow.innerHTML = "";
  for (const m of STUDIO_MODES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${studio.mode === m.id ? " active" : ""}`;
    btn.textContent = m.label;
    btn.addEventListener("click", () => {
      studio.mode = m.id;
      const nowVideo = isVideoMode(m.id);
      const isVidModel = VIDEO_MODELS.some((x) => x.id === studio.model);
      if (nowVideo && !isVidModel) studio.model = state.settings.defaultVideoModel || "omni-flash";
      if (!nowVideo && isVidModel) studio.model = state.settings.defaultImageModel || "nano-banana-3";
      renderStudio();
    });
    modeRow.appendChild(btn);
  }

  fillSelect($("studioModel"), ALL_MODELS, studio.model);

  const renderRatios = (container, list) => {
    container.innerHTML = "";
    for (const r of list) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chip${studio.aspectRatio === r ? " active-lav" : ""}`;
      btn.textContent = r;
      btn.addEventListener("click", () => {
        studio.aspectRatio = r;
        renderStudio();
      });
      container.appendChild(btn);
    }
  };
  renderRatios($("ratioRow"), PRIMARY_RATIOS);
  renderRatios($("ratioExtraRow"), EXTRA_RATIOS);

  const outRow = $("outRow");
  outRow.innerHTML = "";
  for (const n of [1, 2, 3, 4]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${studio.outputs === n ? " active" : ""}`;
    btn.textContent = `x${n}`;
    btn.addEventListener("click", () => {
      studio.outputs = n;
      renderStudio();
    });
    outRow.appendChild(btn);
  }

  // Only show duration slider when Omni video mode is selected (no disabled UI!)
  const showDuration = isVideoMode(studio.mode) && !String(studio.model || "").startsWith("veo-");
  $("durationWrap").hidden = !showDuration;
  $("durationSlider").value = String(studio.durationSec);
  $("durationLabel").textContent = `${studio.durationSec}s`;

  $("refDropLabel").textContent = studio.mode === "flow-frame-to-video" ? "Add Start / End frame" : "Add image";
  renderThumbs();
}

function renderThumbs() {
  const wrap = $("refThumbs");
  wrap.hidden = studio.refs.length === 0;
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
    del.addEventListener("click", () => {
      studio.refs.splice(idx, 1);
      renderThumbs();
    });
    box.appendChild(img);
    box.appendChild(del);
    wrap.appendChild(box);
  });
}

function renderQueue() {
  const list = $("queueList");
  const hasDone = state.jobs.some((j) => ["done", "failed", "cancelled"].includes(j.status));
  $("btnClearDone").hidden = !hasDone;

  if (!state.jobs.length) {
    list.innerHTML = '<div class="empty">No jobs yet</div>';
    return;
  }

  list.innerHTML = "";
  for (const job of [...state.jobs].reverse()) {
    const el = document.createElement("div");
    el.className = "job";
    const modelShort = MODEL_SHORT_LABELS[job.params?.imageModel] || "Flow";
    const dur = job.params?.videoOption && isVideoMode(job.mode) ? ` · ${job.params.videoOption}` : "";
    const pct = Math.max(0, Math.min(100, Number(job.progress) || 0));

    let icon = "";
    let action = "";
    let bar = "";

    if (job.status === "running" || job.status === "downloading") {
      icon = '<svg class="icon spin" style="color:#45b89e" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.2-8.56"></path></svg>';
      action = `<button class="btn btn-icon" data-cancel="${esc(job.id)}" type="button" title="Cancel"><svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>`;
      bar = `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>`;
    } else if (job.status === "queued") {
      icon = '<svg class="icon" style="color:#b69ad0" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline></svg>';
      action = `<button class="btn btn-icon" data-cancel="${esc(job.id)}" type="button" title="Remove"><svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>`;
    } else if (job.status === "done") {
      icon = '<svg class="icon" style="color:#3eb49a" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M8.5 12.5l2.5 2.5 4.5-5"></path></svg>';
      action = '<button class="btn btn-icon" data-folder="1" type="button" title="Open folder"><svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg></button>';
    } else {
      icon = '<svg class="icon" style="color:#e66b5d" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>';
      if (job.error) bar = `<div class="job-err">${esc(job.error)}</div>`;
    }

    const meta =
      job.status === "done"
        ? `Saved (${job.files?.length || 1})`
        : job.status === "running" || job.status === "downloading"
          ? `${modelShort}${dur} · ${pct}%`
          : job.status === "cancelled"
            ? "Cancelled"
            : `${modelShort}${dur}`;

    el.innerHTML = `
      <div class="job-top">
        <div class="job-left">
          ${icon}
          <div class="job-text">
            <div class="job-prompt" title="${esc(job.prompt)}">${esc(job.prompt)}</div>
            <div class="job-meta">${esc(meta)}</div>
          </div>
        </div>
        ${action}
      </div>
      ${bar}
    `;
    list.appendChild(el);
  }

  list.querySelectorAll("[data-cancel]").forEach((b) =>
    b.addEventListener("click", () => sendMsg({ t: "queue.cancel", jobId: b.getAttribute("data-cancel") }))
  );
  list.querySelectorAll("[data-folder]").forEach((b) =>
    b.addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }))
  );
}

function renderSettings() {
  const cfg = state.settings;
  const port = cfg.bridgePort || DEFAULT_BRIDGE_PORT;
  const badge = $("mcpBadge");
  badge.className = `badge ${state.bridgeConnected ? "mint" : "coral"}`;
  badge.textContent = state.bridgeConnected ? `:${port}` : "Off";

  $("mcpSnippet").textContent = JSON.stringify(
    {
      mcpServers: {
        "premium-flow": {
          command: "node",
          args: ["<PATH>/bridge-mcp/dist/index.js"]
        }
      }
    },
    null,
    2
  );

  fillSelect($("defaultImageModel"), IMAGE_MODELS, cfg.defaultImageModel || "nano-banana-3");
  fillSelect($("defaultVideoModel"), VIDEO_MODELS, cfg.defaultVideoModel || "omni-flash");
  $("bridgePortInput").value = String(port);
  $("subfolderInput").value = cfg.downloadSubfolder || "flow-auto";
  $("toggleAutoRename").checked = cfg.autoRenameFiles !== false;
  $("customImageMinMs").value = cfg.customImageMinMs ?? 2500;
  $("customImageMaxMs").value = cfg.customImageMaxMs ?? 4000;
  $("customBatchMinMs").value = cfg.customBatchMinMs ?? 6000;
  $("customBatchMaxMs").value = cfg.customBatchMaxMs ?? 10000;
}

function formatTime(ts) {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

function renderLogs() {
  const box = $("logBox");
  if (!logEntries.length) {
    box.innerHTML = '<div style="color:var(--muted)">No logs</div>';
    return;
  }
  box.innerHTML = logEntries
    .slice(-80)
    .map(
      (e) =>
        `<div class="log-line"><span>${formatTime(e.ts)}</span><span class="log-lvl ${esc(e.level)}">${esc(e.level).toUpperCase()}</span><span>${esc(e.msg)}</span></div>`
    )
    .join("");
  box.scrollTop = box.scrollHeight;
}

function buildDebugReport() {
  const hc = lastHc?.entries ? lastHc.entries.map((e) => `${e.key}: ${e.matched ? "OK" : "MISS"}`).join("\n") : "Not run";
  const logs = logEntries
    .slice(-20)
    .map((e) => `${formatTime(e.ts)} [${e.level}] ${e.msg}`)
    .join("\n")
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s]+/g, "$1<USER>")
    .replace(/(\/Users\/|\/home\/)[^/\s]+/g, "$1<USER>");
  return `Premium Flow v${state.version}\nBridge: ${state.bridgeConnected ? "live" : "off"}\nFlow tab: ${state.tabState?.state}\n\nDOM:\n${hc}\n\nLogs:\n${logs || "(empty)"}`;
}

function renderAll() {
  renderHeader();
  renderHero();
  renderStats();
  renderSpeed();
  renderToggles();
  renderStudio();
  renderQueue();
  renderSettings();
  if (!$("logBox").hidden) renderLogs();
}

async function refreshState() {
  const res = await sendMsg({ t: "state.get" });
  if (res?.ok) {
    state = { ...state, ...res };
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

function readFiles(fileList) {
  for (const file of [...fileList].filter((f) => f.type.startsWith("image/")).slice(0, 10)) {
    const reader = new FileReader();
    reader.onload = () => {
      studio.refs.push({ name: file.name, mime: file.type, dataUrl: String(reader.result) });
      renderThumbs();
    };
    reader.readAsDataURL(file);
  }
}

function bindEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
    });
  });

  $("bridgePill").addEventListener("click", () => {
    sendMsg({ t: "bridge.reconnect" });
    showToast("Reconnecting...");
    setTimeout(refreshState, 900);
  });

  $("btnFlowAction").addEventListener("click", async () => {
    const s = state.tabState?.state || "none";
    await sendMsg({ t: s === "none" ? "flow.open" : s === "hidden" ? "flow.focus" : "flow.sideBySide" });
    setTimeout(refreshState, 500);
  });

  $("btnPlayPause").addEventListener("click", async () => {
    await sendMsg({ t: state.paused ? "queue.resume" : "queue.pause" });
    await refreshState();
  });

  $("btnClearQueue").addEventListener("click", async () => {
    await sendMsg({ t: "queue.clearAll" });
    showToast("Cleared");
    await refreshState();
  });

  $("toggleUpscale2k").addEventListener("change", (e) => updateSettings({ upscaleImage2k: e.target.checked }));
  $("toggleUpscale1080p").addEventListener("change", (e) => updateSettings({ upscaleVideo1080p: e.target.checked }));
  $("toggleNewProject").addEventListener("change", (e) => updateSettings({ newProjectPerRun: e.target.checked }));

  // Studio
  $("studioModel").addEventListener("change", (e) => {
    studio.model = e.target.value;
    const isVidModel = VIDEO_MODELS.some((m) => m.id === studio.model);
    if (isVidModel && !isVideoMode(studio.mode)) studio.mode = "flow-text-to-video";
    if (!isVidModel && isVideoMode(studio.mode)) studio.mode = "flow-text-to-image";
    renderStudio();
  });

  $("toggleMoreRatios").addEventListener("click", () => {
    const row = $("ratioExtraRow");
    row.hidden = !row.hidden;
    $("toggleMoreRatios").textContent = row.hidden ? "+ More" : "− Less";
  });

  $("durationSlider").addEventListener("input", (e) => {
    studio.durationSec = Number(e.target.value);
    $("durationLabel").textContent = `${studio.durationSec}s`;
  });

  const dz = $("refDropzone");
  const fi = $("refFileInput");
  dz.addEventListener("click", () => fi.click());
  dz.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fi.click();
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
    readFiles(e.dataTransfer.files);
  });
  fi.addEventListener("change", () => {
    readFiles(fi.files);
    fi.value = "";
  });

  $("btnEnqueue").addEventListener("click", async () => {
    const prompt = $("studioPrompt").value.trim();
    if (!prompt) {
      showToast("Write a prompt");
      $("studioPrompt").focus();
      return;
    }
    let mode = studio.mode;
    if (studio.refs.length > 0 && mode === "flow-text-to-image") mode = "flow-image-to-image";
    if (studio.refs.length > 0 && mode === "flow-text-to-video") mode = "flow-ingredients-to-video";

    const res = await sendMsg({
      t: "queue.enqueue",
      job: {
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
      }
    });
    if (res?.ok) {
      $("studioPrompt").value = "";
      studio.refs = [];
      renderThumbs();
      showToast("Added");
      await refreshState();
    } else {
      showToast("Failed to add");
    }
  });

  $("btnClearDone").addEventListener("click", () => sendMsg({ t: "queue.clearDone" }));
  $("btnOpenDownloads").addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }));

  // Settings
  $("btnCopyPrompt").addEventListener("click", () => copyText(buildAgentSetupPrompt(), "Prompt copied"));
  $("btnCopyJson").addEventListener("click", () => copyText($("mcpSnippet").textContent, "JSON copied"));
  $("defaultImageModel").addEventListener("change", (e) => updateSettings({ defaultImageModel: e.target.value }));
  $("defaultVideoModel").addEventListener("change", (e) => updateSettings({ defaultVideoModel: e.target.value }));
  $("bridgePortInput").addEventListener("change", (e) => {
    const port = Math.min(65535, Math.max(1024, Number(e.target.value) || DEFAULT_BRIDGE_PORT));
    updateSettings({ bridgePort: port }).then(() => {
      sendMsg({ t: "bridge.reconnect" });
      showToast(`Port ${port}`);
    });
  });
  $("subfolderInput").addEventListener("change", (e) => {
    updateSettings({ downloadSubfolder: e.target.value.trim() || "flow-auto" });
  });
  $("btnReconnect").addEventListener("click", () => {
    sendMsg({ t: "bridge.reconnect" });
    showToast("Reconnecting...");
    setTimeout(refreshState, 900);
  });
  $("btnSettingsFolder").addEventListener("click", () => sendMsg({ t: "downloads.showFolder" }));
  $("toggleAutoRename").addEventListener("change", (e) => updateSettings({ autoRenameFiles: e.target.checked }));

  $("btnToggleDelays").addEventListener("click", () => {
    const box = $("customDelaysBox");
    box.hidden = !box.hidden;
    $("btnToggleDelays").textContent = box.hidden ? "+ Custom Delays" : "− Custom Delays";
  });
  ["customImageMinMs", "customImageMaxMs", "customBatchMinMs", "customBatchMaxMs"].forEach((id) => {
    $(id).addEventListener("change", (e) => {
      updateSettings({ [id]: Math.max(0, Number(e.target.value) || 0), speedMode: "manual" });
    });
  });

  // GitHub & Diagnostics
  $("btnReportIssue").addEventListener("click", () => {
    const url = `${NEW_ISSUE_URL}?title=${encodeURIComponent("[Bug] ")}&body=${encodeURIComponent(buildDebugReport())}`;
    chrome.tabs.create({ url });
  });
  $("btnCopyDebug").addEventListener("click", () => copyText(buildDebugReport(), "Debug copied"));

  $("btnRunHc").addEventListener("click", async () => {
    const btn = $("btnRunHc");
    btn.disabled = true;
    btn.textContent = "Checking...";
    const res = await sendMsg({ t: "healthcheck.run" });
    btn.disabled = false;
    btn.textContent = "Check DOM";
    lastHc = res;

    const badge = $("hcBadge");
    const list = $("hcList");
    badge.hidden = false;
    list.hidden = false;

    if (!res?.ok) {
      badge.className = "badge coral";
      badge.textContent = "Error";
      list.innerHTML = `<div class="hc-row"><span class="job-err">${esc(res?.error || "Open Flow tab")}</span></div>`;
      return;
    }

    const entries = res.entries || [];
    const okCount = entries.filter((e) => e.matched).length;
    badge.className = `badge ${okCount === entries.length ? "mint" : "butter"}`;
    badge.textContent = `${okCount}/${entries.length}`;
    list.innerHTML = entries
      .map(
        (e) =>
          `<div class="hc-row"><span>${esc(e.key)}</span><span style="font-weight:700;color:${e.matched ? "#2b8a76" : "#c44a3d"}">${e.matched ? "OK" : "MISS"}</span></div>`
      )
      .join("");
  });

  $("btnToggleLogs").addEventListener("click", async () => {
    const box = $("logBox");
    box.hidden = !box.hidden;
    $("logActions").hidden = box.hidden;
    $("btnToggleLogs").textContent = box.hidden ? "+ Logs" : "− Logs";
    if (!box.hidden) await refreshLogs();
  });

  $("btnCopyLogs").addEventListener("click", () => {
    copyText(logEntries.map((e) => `${formatTime(e.ts)} [${e.level}] ${e.msg}`).join("\n") || "(empty)", "Logs copied");
  });

  $("btnClearLogs").addEventListener("click", async () => {
    await sendMsg({ t: "logs.clear" });
    logEntries = [];
    renderLogs();
    showToast("Logs cleared");
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.t === "queue.state") {
      state.jobs = msg.jobs || [];
      state.running = !!msg.running;
      state.paused = !!msg.paused;
      renderHero();
      renderStats();
      renderQueue();
    }
  });
}

(async () => {
  bindEvents();
  await refreshState();
  setInterval(refreshState, 4000);
})();

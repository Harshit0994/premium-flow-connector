// Premium Flow Connector — Google Flow DOM Automation Engine (Clean MV3)
(() => {
  if (window.__premiumFlowContentLoaded) return;
  window.__premiumFlowContentLoaded = true;

  let constantsPromise = null;
  let selectorsPromise = null;

  async function loadDeps() {
    if (!constantsPromise) constantsPromise = import(chrome.runtime.getURL("lib/constants.js"));
    if (!selectorsPromise) selectorsPromise = import(chrome.runtime.getURL("lib/selectors.js"));
    const [constants, selectors] = await Promise.all([constantsPromise, selectorsPromise]);
    return { constants, selectors };
  }

  const capturedMedia = new Map();
  let lastUploadDoneTs = 0;
  let cancelledIds = new Set();
  let abortCurrent = false;

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data?.__pfNet) return;
    if (event.data.kind === "upload-done") lastUploadDoneTs = Date.now();
    if (event.data.kind === "media-ready" && typeof event.data.url === "string") {
      const id = /flow-content\.google\/(?:image|video)\/([^?/]+)/.exec(event.data.url)?.[1];
      if (id) {
        capturedMedia.set(id, {
          url: event.data.url,
          kind: /\/video\//.test(event.data.url) ? "video" : "image",
          ts: Date.now()
        });
      }
    }
  });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jitter = (min = 160, max = 340) => sleep(min + Math.random() * (max - min));

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function queryStrategy(strategy, root = document) {
    if (strategy.kind === "css") {
      const nodes = [...root.querySelectorAll(strategy.css)];
      return strategy.hidden ? nodes.filter((n) => n.isConnected) : nodes.filter(isVisible);
    }
    if (strategy.kind === "aria") {
      const sel = `${strategy.tag || ""}[aria-label*="${strategy.label}" i]`;
      return [...root.querySelectorAll(sel)].filter(isVisible);
    }
    if (strategy.kind === "text") {
      const rx = new RegExp(strategy.text, "i");
      const sel = strategy.role
        ? `[role="${strategy.role}"], ${strategy.role === "button" ? "button" : strategy.role === "option" ? "option" : "*"}`
        : strategy.tag || "button, a, [role], span, div, p";
      const matches = [...root.querySelectorAll(sel)].filter((el) => {
        if (!isVisible(el)) return false;
        const txt = (el.textContent || "").trim();
        return txt.length > 0 && txt.length < 200 && rx.test(txt);
      });
      return matches.filter((el) => !matches.some((other) => other !== el && el.contains(other)));
    }
    return [];
  }

  function findElement(strategies, root = document) {
    if (!strategies) return null;
    for (let i = 0; i < strategies.length; i++) {
      const found = queryStrategy(strategies[i], root);
      if (found.length > 0) return { el: found[0], strategy: strategies[i], index: i, count: found.length };
    }
    return null;
  }

  function waitForElement(strategies, timeoutMs = 8000, root = document) {
    return new Promise((resolve) => {
      const now = findElement(strategies, root);
      if (now) return resolve(now);

      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        observer.disconnect();
        clearInterval(poller);
        clearTimeout(timer);
        resolve(val);
      };

      const check = () => {
        const hit = findElement(strategies, root);
        if (hit) finish(hit);
      };

      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      const poller = setInterval(check, 250);
      const timer = setTimeout(() => finish(null), timeoutMs);
    });
  }

  function syntheticClick(el) {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
      button: 0
    };
    el.dispatchEvent(new PointerEvent("pointerover", opts));
    el.dispatchEvent(new PointerEvent("pointerdown", opts));
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    el.dispatchEvent(new PointerEvent("pointerup", opts));
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
  }

  async function trustedClick(el) {
    await chrome.runtime.sendMessage({ t: "debugger.hold" }).catch(() => {});
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await jitter(120, 220);
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      syntheticClick(el);
      return;
    }
    const resp = await chrome.runtime
      .sendMessage({
        t: "click.trusted",
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        button: "left"
      })
      .catch(() => null);
    if (!resp?.ok) syntheticClick(el);
    await jitter(150, 280);
  }

  async function enterText(el, text) {
    if (!(el instanceof HTMLTextAreaElement) && !(el instanceof HTMLInputElement) && !el.isContentEditable) {
      const inner = el.querySelector('[contenteditable="true"], textarea, input[type="text"], input:not([type])');
      if (inner) el = inner;
    }
    el.focus();
    await jitter(100, 200);

    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, text);
      else el.value = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    const selectAll = () => {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    };

    const normalize = (s) => (s || "").replace(/\s+/g, " ").trim();
    for (let attempt = 1; attempt <= 3; attempt++) {
      selectAll();
      await sleep(60);
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      await sleep(220);
      if (normalize(el.textContent) === normalize(text)) return;

      selectAll();
      await sleep(60);
      el.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: text, bubbles: true, cancelable: true }));
      await sleep(220);
      if (normalize(el.textContent) === normalize(text)) return;
      el.focus();
      await sleep(300 * attempt);
    }
  }

  function closeOverlays() {
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  }

  function collectMediaOnPage(SELECTORS) {
    const seen = new Set();
    const items = [];
    for (const key of ["resultVideo", "resultImage"]) {
      for (const strategy of SELECTORS[key] || []) {
        for (const el of queryStrategy(strategy)) {
          const src = el.currentSrc || el.getAttribute("src") || "";
          if (!src) continue;
          const id =
            el.closest("[data-media-id]")?.getAttribute("data-media-id") ||
            /flow-content\.google\/(?:image|video)\/([^?/]+)/.exec(src)?.[1] ||
            src;
          if (seen.has(id)) continue;
          seen.add(id);
          const kind = el.tagName === "VIDEO" || el.closest("flow-video-tile") || /\/video\//.test(src) ? "video" : "image";
          items.push({ id, src, kind, el });
        }
      }
    }
    return items;
  }

  function reportProgress(jobId, stage, progress, message) {
    chrome.runtime.sendMessage({ t: "job.progress", jobId, stage, progress, message }).catch(() => {});
  }

  async function applyDurationSlider(sliderEl, targetSec) {
    const labelText = sliderEl.closest(".duration-slider")?.parentElement?.querySelector(".duration-slider-value")?.textContent || "";
    const shown = Number(/\d+/.exec(labelText)?.[0]);
    const offset = Number.isFinite(shown) ? shown - Number(sliderEl.value) : 3;
    const rawValue = targetSec - offset;
    const min = Number(sliderEl.min || 0);
    const max = Number(sliderEl.max || 12);
    if (rawValue < min || rawValue > max) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(sliderEl, String(rawValue));
    else sliderEl.value = String(rawValue);
    sliderEl.dispatchEvent(new Event("input", { bubbles: true }));
    sliderEl.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  async function uploadReferenceImages(images, SELECTORS, mode) {
    if (!images || images.length === 0) return;
    const triggerKey = mode === "flow-frame-to-video" ? "frameSlotStart" : "attachButton";
    const files = await Promise.all(
      images.map(async (img) => {
        const blob = await (await fetch(img.dataUrl)).blob();
        return new File([blob], img.name, { type: img.mime || blob.type || "image/png" });
      })
    );

    const existingInput = findElement(SELECTORS.fileInput);
    let targetInput = existingInput?.el || null;

    if (!targetInput) {
      const trigger = await waitForElement(SELECTORS[triggerKey], 4000);
      if (trigger) {
        syntheticClick(trigger.el);
        await sleep(700);
      }
      window.postMessage({ __pfUpload: "arm" }, location.origin);
      try {
        const uploadBtn = await waitForElement(SELECTORS.uploadMediaButton, 3000);
        if (uploadBtn) {
          await trustedClick(uploadBtn.el);
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline && !targetInput) {
            targetInput = document.querySelector("input[data-pf-parked]") || findElement(SELECTORS.fileInput)?.el || null;
            if (!targetInput) await sleep(150);
          }
        }
      } finally {
        window.postMessage({ __pfUpload: "disarm" }, location.origin);
      }
    }

    if (targetInput) {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      targetInput.files = dt.files;
      targetInput.dispatchEvent(new Event("input", { bubbles: true }));
      targetInput.dispatchEvent(new Event("change", { bubbles: true }));
      targetInput.removeAttribute("data-pf-parked");
      await sleep(1600 + files.length * 400);
    }

    const addBtn = await waitForElement(SELECTORS.addToPromptButton, 2500);
    if (addBtn) {
      await trustedClick(addBtn.el);
      await sleep(500);
    }
    closeOverlays();
  }

  async function applySettings(job, constants, selectors) {
    const { SELECTORS, MODEL_OPTION_KEY } = selectors;
    const isVideo = constants.isVideoMode(job.mode);
    const params = job.params || {};
    const outputs = Math.max(1, Math.min(4, Number(params.outputsPerPrompt) || 1));

    const pill = await waitForElement(SELECTORS.settingsPill, 4000);
    if (!pill) return;

    if (!findElement(SELECTORS.settingsPanelOpen)) {
      syntheticClick(pill.el);
      await sleep(400);
    }

    if (!(await waitForElement(SELECTORS.settingsPanelOpen, 3000))) return;

    const mediumHit = findElement(isVideo ? SELECTORS.tabVideo : SELECTORS.tabImage);
    if (mediumHit) {
      syntheticClick(mediumHit.el);
      await sleep(300);
    }

    if (isVideo) {
      const subKey = job.mode === "flow-frame-to-video" ? "tabFrames" : "tabIngredients";
      const subHit = findElement(SELECTORS[subKey]);
      if (subHit) {
        syntheticClick(subHit.el);
        await sleep(300);
      }
    }

    const requestedModel = params.imageModel;
    const optKey = requestedModel ? MODEL_OPTION_KEY[requestedModel] : null;
    if (optKey && SELECTORS[optKey]) {
      const modelPill = await waitForElement(SELECTORS.modelPill, 3000);
      if (modelPill) {
        syntheticClick(modelPill.el);
        await sleep(300);
        let opt = await waitForElement(SELECTORS[optKey], 2500);
        if (!opt && requestedModel === "veo-3.1-lite-lower-priority") {
          opt = await waitForElement(SELECTORS.modelOption_veo31Lite, 2000);
        }
        if (opt) {
          syntheticClick(opt.el);
          await sleep(300);
        }
      }
    }

    if (isVideo && params.videoOption && !String(requestedModel || "").startsWith("veo-")) {
      const sec = parseInt(String(params.videoOption), 10);
      if (Number.isFinite(sec)) {
        const slider = findElement(SELECTORS.durationSlider);
        if (slider) {
          await applyDurationSlider(slider.el, sec);
        } else {
          const chipKey = `durationChip_${sec}s`;
          const chip = findElement(SELECTORS[chipKey]);
          if (chip) syntheticClick(chip.el);
        }
        await sleep(250);
      }
    }

    if (params.aspectRatio) {
      const trigger = findElement(SELECTORS.aspectMenuTrigger);
      if (trigger) {
        syntheticClick(trigger.el);
        await sleep(300);
      }
      const ratioKey = `aspectOption_${String(params.aspectRatio).replace(":", "_")}`;
      const ratioOpt = await waitForElement(SELECTORS[ratioKey], 2000);
      if (ratioOpt) {
        syntheticClick(ratioOpt.el);
        await sleep(250);
      } else if (trigger) {
        syntheticClick(trigger.el);
      }
    }

    const countHit = findElement(SELECTORS[`outputCountChip_${outputs}`]);
    if (countHit) {
      syntheticClick(countHit.el);
      await sleep(200);
    }

    closeOverlays();
    await sleep(300);
  }

  async function executeJob(job, images) {
    abortCurrent = false;
    const { constants, selectors } = await loadDeps();
    const { SELECTORS } = selectors;

    if (!constants.isFlowUrl(location.href)) {
      return { ok: false, error: "Active tab is not on Google Flow (flow.google.com)" };
    }

    if (findElement(SELECTORS.loginIndicator)) {
      return { ok: false, error: "Please sign in to your Google account in the Flow tab first", retryable: false };
    }

    if (job.params?.newProject || !constants.extractProjectId(location.href)) {
      const newBtn = await waitForElement(SELECTORS.newProjectButton, 5000);
      if (newBtn) {
        reportProgress(job.id, "opening-project", 15);
        syntheticClick(newBtn.el);
        await waitForElement(SELECTORS.promptInput, 15000);
      }
    }

    reportProgress(job.id, "applying-settings", 25);
    await applySettings(job, constants, selectors);

    if (images?.length > 0) {
      reportProgress(job.id, "attaching-images", 38);
      await uploadReferenceImages(images, SELECTORS, job.mode);
    }

    const inputHit = await waitForElement(SELECTORS.promptInput, 10000);
    if (!inputHit) {
      return { ok: false, error: "Could not find Google Flow prompt input — run DOM Healthcheck in the Help tab" };
    }

    reportProgress(job.id, "entering-prompt", 48);
    const baseline = new Set(collectMediaOnPage(SELECTORS).map((m) => m.id));
    const startTs = Date.now();
    await enterText(inputHit.el, job.prompt);
    await sleep(450);

    if (abortCurrent || cancelledIds.has(job.id)) {
      return { ok: false, error: "Cancelled", retryable: false };
    }

    const creditWarn = findElement(SELECTORS.creditWarning);
    if (creditWarn) {
      return { ok: false, error: 'Google Flow shows "Insufficient credits" for this account/model.', retryable: false };
    }

    reportProgress(job.id, "submitting", 55);
    const submitBtn = await waitForElement(SELECTORS.submitButton, 12000);
    if (submitBtn) {
      await trustedClick(submitBtn.el);
    } else {
      inputHit.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    }

    const isVideo = constants.isVideoMode(job.mode);
    const expectedCount = Math.max(1, Math.min(4, Number(job.params?.outputsPerPrompt) || 1));
    const timeoutMs = isVideo ? 10 * 60 * 1000 : 3 * 60 * 1000;
    const deadline = Date.now() + timeoutMs;

    reportProgress(job.id, "generating", 62);
    const collected = new Map();

    while (Date.now() < deadline) {
      if (abortCurrent || cancelledIds.has(job.id)) {
        return { ok: false, error: "Cancelled", retryable: false };
      }

      const mod = findElement(SELECTORS.moderationToast);
      if (mod && /polic|moderat|blocked|violat|unable to generate/i.test(mod.el.textContent || "")) {
        return { ok: false, error: (mod.el.textContent || "").trim().slice(0, 200), retryable: false };
      }

      const unusual = findElement(SELECTORS.unusualActivityToast);
      if (unusual && /unusual|suspicious|rate limit|try again later/i.test(unusual.el.textContent || "")) {
        return { ok: false, error: (unusual.el.textContent || "").trim().slice(0, 200), retryable: true };
      }

      for (const item of collectMediaOnPage(SELECTORS)) {
        if (!baseline.has(item.id) && !collected.has(item.id) && item.kind === (isVideo ? "video" : "image")) {
          collected.set(item.id, item);
        }
      }

      for (const [id, entry] of capturedMedia.entries()) {
        if (entry.ts >= startTs && !baseline.has(id) && !collected.has(id) && entry.kind === (isVideo ? "video" : "image")) {
          collected.set(id, { id, src: entry.url, kind: entry.kind, el: null });
        }
      }

      const pct = Math.min(88, 62 + Math.round(((Date.now() - startTs) / timeoutMs) * 26));
      reportProgress(job.id, "generating", collected.size > 0 ? 90 : pct);

      if (collected.size >= expectedCount) break;
      await sleep(900);
    }

    if (collected.size === 0) {
      return { ok: false, error: "Timed out waiting for generated media from Google Flow", retryable: true };
    }

    reportProgress(job.id, "downloading", 94);
    const files = [];
    for (const item of collected.values()) {
      const url = item.src.startsWith("http") || item.src.startsWith("blob:") || item.src.startsWith("data:")
        ? item.src
        : new URL(item.src, location.href).href;

      const dl = await chrome.runtime
        .sendMessage({
          t: "download.direct",
          jobId: job.id,
          url,
          kind: item.kind
        })
        .catch(() => null);

      if (dl?.ok && dl.path) {
        files.push({ path: dl.path, kind: item.kind });
      }
    }

    if (files.length === 0) {
      return { ok: false, error: "Media generated in Flow but Chrome download failed", retryable: true };
    }

    return { ok: true, files };
  }

  async function runHealthcheck() {
    const { selectors } = await loadDeps();
    const { SELECTORS, HEALTHCHECK_KEYS } = selectors;
    const entries = HEALTHCHECK_KEYS.map((key) => {
      const hit = findElement(SELECTORS[key]);
      return {
        key,
        matched: !!hit,
        strategy: hit ? `${hit.strategy.kind}#${hit.index} (${hit.count})` : "not found"
      };
    });
    return { ok: true, entries };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.t === "page.status") {
      sendResponse({ ok: true, url: location.href });
      return false;
    }
    if (msg?.t === "healthcheck.run") {
      runHealthcheck().then(sendResponse).catch((err) => sendResponse({ ok: false, error: String(err) }));
      return true;
    }
    if (msg?.t === "job.cancel") {
      cancelledIds.add(msg.jobId);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.t === "job.abort") {
      abortCurrent = true;
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.t === "job.execute") {
      executeJob(msg.job, msg.images || [])
        .then(sendResponse)
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
    return false;
  });
})();
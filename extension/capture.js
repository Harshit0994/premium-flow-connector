// MAIN-world network observer for Google Flow media results and upload completion.
(() => {
  const FLAG = Symbol.for("premiumFlow.capture");
  if (window[FLAG]) return;
  window[FLAG] = true;

  const MEDIA_URL_RE = /https:\/\/flow-content\.google\/(?:image|video)\/[^"'\\\s<>)]+/gi;
  const UPLOAD_PATH_RE = /upload/i;

  function emit(payload) {
    try {
      window.postMessage({ __pfNet: true, ...payload }, location.origin);
    } catch {
      // Ignore postMessage failures on restricted origins.
    }
  }

  function scanForMediaUrls(text) {
    if (!text || typeof text !== "string") return;
    let match;
    MEDIA_URL_RE.lastIndex = 0;
    while ((match = MEDIA_URL_RE.exec(text)) !== null) {
      const cleaned = match[0].replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&");
      if (!cleaned.includes("\\")) {
        emit({ kind: "media-ready", url: cleaned });
      }
    }
  }

  // Intercept file input creation when armed for seamless programmatic upload.
  let uploadArmed = false;
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.__pfUpload === "arm") uploadArmed = true;
    if (event.data?.__pfUpload === "disarm") uploadArmed = false;
  });

  const origClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function (...args) {
    if (uploadArmed && this.type === "file") {
      this.setAttribute("data-pf-parked", "1");
      if (!this.isConnected) {
        this.style.display = "none";
        document.body.appendChild(this);
      }
      return;
    }
    return origClick.apply(this, args);
  };

  // Observe fetch responses.
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
    const resp = await origFetch.apply(this, args);
    try {
      if (UPLOAD_PATH_RE.test(reqUrl) && resp.ok) {
        emit({ kind: "upload-done", url: reqUrl, status: resp.status });
      }
      const ctype = resp.headers.get("content-type") || "";
      if (ctype.includes("json") || ctype.includes("text")) {
        const clone = resp.clone();
        clone.text().then(scanForMediaUrls).catch(() => {});
      }
    } catch {
      // Non-fatal observation error.
    }
    return resp;
  };
})();
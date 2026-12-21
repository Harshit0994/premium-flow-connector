import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { acceptWebSocket, type WsClient } from "./ws-server.js";
import type { BridgeJob, ExtensionStatus, JobInputFile } from "./types.js";

export const DEFAULT_BRIDGE_PORT = Number(process.env.FLOW_BRIDGE_PORT || 8791);
const HOST = "127.0.0.1";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime"
};

export interface BridgeHandle {
  port: number;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(data));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 20 * 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function isTerminal(status: BridgeJob["status"]) {
  return status === "done" || status === "failed" || status === "cancelled";
}

export function startBridgeServer(port = DEFAULT_BRIDGE_PORT): Promise<BridgeHandle> {
  let extClient: WsClient | null = null;
  let extStatus: ExtensionStatus = {
    connected: false,
    loggedIn: true,
    plan: "unlimited",
    usedToday: 0,
    dailyLimit: null,
    usage: { image: 0, video: 0 },
    pausedReason: null,
    activeJobs: 0,
    flowTabState: "none"
  };

  const jobs = new Map<string, BridgeJob>();
  const fileTokens = new Map<string, JobInputFile>();
  const waiters = new Map<string, Set<() => void>>();

  const notifyWaiters = (jobId: string) => {
    const set = waiters.get(jobId);
    if (!set) return;
    waiters.delete(jobId);
    for (const fn of set) fn();
  };

  const waitForJob = (jobId: string, timeoutMs: number): Promise<BridgeJob | undefined> => {
    const current = jobs.get(jobId);
    if (!current || isTerminal(current.status)) return Promise.resolve(current);
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolve(jobs.get(jobId));
      };
      const timer = setTimeout(() => {
        waiters.get(jobId)?.delete(done);
        resolve(jobs.get(jobId));
      }, Math.max(500, timeoutMs));
      let set = waiters.get(jobId);
      if (!set) {
        set = new Set();
        waiters.set(jobId, set);
      }
      set.add(done);
    });
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${HOST}:${port}`);
    const pathname = url.pathname;

    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    if (req.method === "GET" && pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        service: "premium-flow-bridge",
        version: "2.0.0",
        port,
        extensionConnected: !!extClient?.isOpen()
      });
      return;
    }

    if (req.method === "GET" && pathname === "/status") {
      if (extClient?.isOpen()) extClient.sendJson({ t: "status.query" });
      sendJson(res, 200, {
        ok: true,
        bridge: { host: HOST, port, version: "2.0.0" },
        extension: {
          ...extStatus,
          connected: !!extClient?.isOpen()
        },
        jobs: {
          total: jobs.size,
          queued: [...jobs.values()].filter((j) => j.status === "queued" || j.status === "accepted").length,
          running: [...jobs.values()].filter((j) => j.status === "running").length,
          done: [...jobs.values()].filter((j) => j.status === "done").length
        }
      });
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/files/")) {
      const token = pathname.slice("/files/".length);
      const entry = fileTokens.get(token);
      if (!entry || !fs.existsSync(entry.diskPath)) {
        sendJson(res, 404, { ok: false, error: "File token not found" });
        return;
      }
      res.writeHead(200, {
        "Content-Type": entry.mime,
        "Access-Control-Allow-Origin": "*"
      });
      fs.createReadStream(entry.diskPath).pipe(res);
      return;
    }

    if (req.method === "GET" && pathname === "/jobs") {
      const list = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
      sendJson(res, 200, { ok: true, jobs: list });
      return;
    }

    if (req.method === "POST" && pathname === "/jobs") {
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw || "{}");
        const prompt = String(body.prompt || "").trim();
        if (!prompt) {
          sendJson(res, 400, { ok: false, error: "prompt is required" });
          return;
        }
        const jobId = `mcp_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
        const inputPaths: string[] = Array.isArray(body.inputFiles) ? body.inputFiles : [];
        const inputFiles: Array<{ token: string; name: string; mime: string }> = [];

        for (const diskPath of inputPaths) {
          if (typeof diskPath !== "string" || !fs.existsSync(diskPath)) continue;
          const token = crypto.randomBytes(12).toString("hex");
          const ext = path.extname(diskPath).toLowerCase();
          const mime = MIME_BY_EXT[ext] || "application/octet-stream";
          const name = path.basename(diskPath);
          fileTokens.set(token, { token, name, mime, diskPath });
          inputFiles.push({ token, name, mime });
        }

        const now = Date.now();
        const record: BridgeJob = {
          id: jobId,
          mode: body.mode || "flow-text-to-image",
          prompt,
          params: body.params || {},
          assetRefs: body.assetRefs,
          characterRefs: body.characterRefs,
          status: "queued",
          stage: "queued",
          files: [],
          createdAt: now,
          updatedAt: now
        };
        jobs.set(jobId, record);

        if (extClient?.isOpen()) {
          extClient.sendJson({
            t: "job.submit",
            jobId,
            job: {
              id: jobId,
              mode: record.mode,
              prompt: record.prompt,
              params: record.params,
              assetRefs: record.assetRefs,
              characterRefs: record.characterRefs
            },
            inputFiles
          });
          sendJson(res, 202, { ok: true, job: record, dispatched: true });
        } else {
          record.error = "Chrome extension is not connected to ws://127.0.0.1:" + port + "/ws";
          sendJson(res, 503, { ok: false, error: record.error, job: record });
        }
      } catch (err) {
        sendJson(res, 400, { ok: false, error: String((err as Error)?.message || err) });
      }
      return;
    }

    const jobMatch = /^\/jobs\/([^/]+)(?:\/(wait|cancel))?$/.exec(pathname);
    if (jobMatch) {
      const jobId = decodeURIComponent(jobMatch[1]);
      const action = jobMatch[2];
      const job = jobs.get(jobId);

      if (!job) {
        sendJson(res, 404, { ok: false, error: `Job ${jobId} not found` });
        return;
      }

      if (req.method === "GET" && !action) {
        sendJson(res, 200, { ok: true, job });
        return;
      }

      if (req.method === "GET" && action === "wait") {
        const timeoutMs = Number(url.searchParams.get("timeoutMs") || 180000);
        const result = await waitForJob(jobId, Math.min(timeoutMs, 15 * 60 * 1000));
        sendJson(res, 200, { ok: true, job: result });
        return;
      }

      if (req.method === "POST" && action === "cancel") {
        job.status = "cancelled";
        job.updatedAt = Date.now();
        job.finishedAt = Date.now();
        if (extClient?.isOpen()) extClient.sendJson({ t: "job.cancel", jobId });
        notifyWaiters(jobId);
        sendJson(res, 200, { ok: true, job });
        return;
      }
    }

    if (req.method === "POST" && pathname === "/queue/clear") {
      for (const [id, j] of jobs.entries()) {
        if (j.status !== "running") {
          jobs.delete(id);
          notifyWaiters(id);
        }
      }
      if (extClient?.isOpen()) extClient.sendJson({ t: "queue.clear" });
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === "POST" && pathname === "/reload-extension") {
      if (extClient?.isOpen()) extClient.sendJson({ t: "ext.reload" });
      sendJson(res, 200, { ok: true, sent: !!extClient?.isOpen() });
      return;
    }

    sendJson(res, 404, { ok: false, error: "Not found" });
  });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url || "/", `http://${HOST}:${port}`);
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    const client = acceptWebSocket(req, socket, head, {
      onMessage(sender, text) {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = String(msg.t || "");
        if (type === "ext.hello") {
          extClient = sender;
          extStatus = {
            ...extStatus,
            connected: true,
            extVersion: typeof msg.extVersion === "string" ? msg.extVersion : undefined,
            loggedIn: true,
            plan: "unlimited",
            lastSeenAt: Date.now()
          };
          sender.sendJson({ t: "bridge.hello", bridgeVersion: "2.0.0" });
        } else if (type === "ext.status") {
          extStatus = {
            connected: true,
            extVersion: extStatus.extVersion,
            loggedIn: msg.loggedIn !== false,
            plan: String(msg.plan || "unlimited"),
            usedToday: Number(msg.usedToday || 0),
            dailyLimit: null,
            usage: (msg.usage as { image: number; video: number }) || { image: 0, video: 0 },
            pausedReason: typeof msg.pausedReason === "string" ? msg.pausedReason : null,
            activeJobs: Number(msg.activeJobs || 0),
            flowTabState: String(msg.flowTabState || "unknown"),
            lastSeenAt: Date.now()
          };
        } else if (type === "job.accepted") {
          const job = jobs.get(String(msg.jobId || ""));
          if (job && job.status === "queued") {
            job.status = "accepted";
            job.updatedAt = Date.now();
          }
        } else if (type === "job.progress") {
          const job = jobs.get(String(msg.jobId || ""));
          if (job && !isTerminal(job.status)) {
            job.status = "running";
            if (typeof msg.stage === "string") job.stage = msg.stage;
            if (typeof msg.message === "string") job.message = msg.message;
            job.updatedAt = Date.now();
          }
        } else if (type === "job.result") {
          const jobId = String(msg.jobId || "");
          const job = jobs.get(jobId);
          if (job) {
            job.status = "done";
            job.stage = "done";
            job.files = Array.isArray(msg.files) ? (msg.files as Array<{ path: string; kind?: string }>) : [];
            if (typeof msg.warning === "string") job.warning = msg.warning;
            job.updatedAt = Date.now();
            job.finishedAt = Date.now();
            notifyWaiters(jobId);
          }
        } else if (type === "job.failed") {
          const jobId = String(msg.jobId || "");
          const job = jobs.get(jobId);
          if (job) {
            job.status = "failed";
            job.stage = "failed";
            job.error = String(msg.reason || "Generation failed");
            job.updatedAt = Date.now();
            job.finishedAt = Date.now();
            notifyWaiters(jobId);
          }
        }
      },
      onClose(sender) {
        if (extClient?.id === sender.id) {
          extClient = null;
          extStatus = { ...extStatus, connected: false, lastSeenAt: Date.now() };
        }
      }
    });
    if (client) {
      extClient = client;
      extStatus.connected = true;
      extStatus.lastSeenAt = Date.now();
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => {
      resolve({
        port,
        close: () =>
          new Promise<void>((res) => {
            extClient?.close();
            server.close(() => res());
          })
      });
    });
  });
}

// Standalone daemon mode when executed directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  startBridgeServer(DEFAULT_BRIDGE_PORT)
    .then((handle) => {
      console.log(`[premium-flow-bridge] Listening on http://${HOST}:${handle.port} (WS: /ws)`);
    })
    .catch((err) => {
      console.error("[premium-flow-bridge] Failed to start:", err);
      process.exit(1);
    });
}

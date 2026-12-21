import { spawn } from "child_process";
import { basename, resolve } from "path";
import { BridgeStatus, FlowJobRecord, FlowMode, INGREDIENTS_MAX, MODE_LIMITS } from "./types.js";

export const DEFAULT_BRIDGE_PORT = 8791;

export class FlowBridgeClient {
  private base: string;
  private port: number;

  constructor(port = DEFAULT_BRIDGE_PORT) {
    this.port = port;
    this.base = `http://127.0.0.1:${port}`;
  }

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.base}${path}`, init);
    const body = (await res.json()) as any;
    if (!res.ok) {
      throw new Error(body?.error ?? `HTTP ${res.status}: ${res.statusText}`);
    }
    return body;
  }

  async status(): Promise<BridgeStatus | null> {
    try {
      return await this.fetchJson<BridgeStatus>("/status?site=flow");
    } catch {
      return null;
    }
  }

  async ensureBridge(): Promise<BridgeStatus> {
    let currentStatus = await this.status();
    if (currentStatus) return currentStatus;

    // Bridge is down; attempt to launch via flow-auto bridge start
    try {
      const isWin = process.platform === "win32";
      const cmd = isWin ? "cmd.exe" : "flow-auto";
      const args = isWin ? ["/c", "flow-auto", "bridge", "start"] : ["bridge", "start"];

      const child = spawn(cmd, args, {
        detached: true,
        stdio: "ignore",
        windowsHide: true
      });
      child.unref();
    } catch (err) {
      // ignore spawn error, fallback to retry polling
    }

    // Wait up to 6 seconds for bridge to respond
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 250));
      currentStatus = await this.status();
      if (currentStatus) return currentStatus;
    }

    throw new Error(
      `Bridge daemon on port ${this.port} is not running. Please run 'flow-auto status --site flow' or start the Flow Connector extension in your browser.`
    );
  }

  validateReferences(mode: FlowMode, model?: string, count = 0): string | null {
    const limit = MODE_LIMITS[mode];
    if (!limit) return null;

    if (mode === "flow-ingredients-to-video") {
      const max = (model && model in INGREDIENTS_MAX) ? INGREDIENTS_MAX[model] : 3;
      if (count > max) {
        return `Mode '${mode}' allows at most ${max} reference(s) for model '${model ?? "default"}', got ${count}`;
      }
    } else if (count > limit.maxInputImages) {
      return `Mode '${mode}' allows at most ${limit.maxInputImages} reference image(s), got ${count}`;
    }

    return null;
  }

  async submitJob(options: {
    prompt: string;
    mode: FlowMode;
    aspectRatio?: string;
    duration?: string;
    imageModel?: string;
    outputs?: number;
    folder?: string;
    imagePaths?: string[];
  }): Promise<{ jobId: string; warning?: string }> {
    const {
      prompt,
      mode,
      aspectRatio = "16:9",
      duration,
      imageModel,
      outputs = 1,
      folder = "flow-auto",
      imagePaths = []
    } = options;

    const refError = this.validateReferences(mode, imageModel, imagePaths.length);
    if (refError) throw new Error(refError);

    const limits = MODE_LIMITS[mode];
    if (outputs > limits.maxOutputs) {
      throw new Error(`Mode '${mode}' allows at most ${limits.maxOutputs} output(s) per generation.`);
    }

    const client = process.env.GROK_AUTO_CLIENT || basename(process.cwd());

    const resolvedImages = imagePaths.map((p) => resolve(p));

    // Google Flow replaced Nano Banana Pro with Nano Banana 3 in Dec 2026;
    // normalize to the canonical bridge slot for full compatibility.
    const normalizedModel = imageModel === "nano-banana-3" ? "nano-banana-pro" : imageModel;

    const jobPayload = {
      prompt,
      mode,
      params: {
        aspectRatio,
        videoOption: duration ? `${duration}s` : undefined,
        imageModel: normalizedModel,
        outputsPerPrompt: outputs,
        downloadSubfolder: folder,
        autoRenameFiles: true
      },
      inputImages: []
    };

    return await this.fetchJson<{ jobId: string; warning?: string }>("/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        job: jobPayload,
        imagePaths: resolvedImages,
        client
      })
    });
  }

  async getJob(id: string): Promise<FlowJobRecord> {
    return await this.fetchJson<FlowJobRecord>(`/jobs/${id}`);
  }

  async listJobs(): Promise<FlowJobRecord[]> {
    const res = await this.fetchJson<{ jobs: FlowJobRecord[] }>("/jobs");
    return res.jobs || [];
  }

  async waitJob(id: string, timeoutMs = 40000): Promise<FlowJobRecord> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const slice = Math.min(30000, Math.max(1000, deadline - Date.now()));
      const job = await this.fetchJson<FlowJobRecord>(`/jobs/${id}/wait?timeoutMs=${slice}`);
      if (["done", "failed", "cancelled"].includes(job.status)) {
        return job;
      }
      if (Date.now() >= deadline) {
        return job;
      }
    }
    return await this.getJob(id);
  }

  async cancelJob(id: string): Promise<{ ok: boolean }> {
    return await this.fetchJson<{ ok: boolean }>(`/jobs/${id}/cancel`, { method: "POST" });
  }

  async clearQueue(): Promise<{ ok: boolean }> {
    return await this.fetchJson<{ ok: boolean }>("/queue/clear?site=flow", { method: "POST" });
  }

  async reloadExtension(): Promise<{ ok: boolean }> {
    return await this.fetchJson<{ ok: boolean }>("/reload-extension?site=flow", { method: "POST" });
  }
}

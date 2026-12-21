import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DEFAULT_BRIDGE_PORT, startBridgeServer } from "./bridge-server.js";

const BRIDGE_BASE = `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;

async function ensureBridgeRunning() {
  try {
    const res = await fetch(`${BRIDGE_BASE}/health`, { signal: AbortSignal.timeout(1000) });
    if (res.ok) return;
  } catch {
    // Not running yet — start embedded bridge bound to 127.0.0.1:8791.
  }
  try {
    await startBridgeServer(DEFAULT_BRIDGE_PORT);
    console.error(`[premium-flow-mcp] Started embedded local bridge on ${BRIDGE_BASE}`);
  } catch (err) {
    console.error(`[premium-flow-mcp] Bridge port notice: ${String((err as Error)?.message || err)}`);
  }
}

async function bridgeJson(path: string, init?: RequestInit) {
  const res = await fetch(`${BRIDGE_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) }
  });
  return res.json();
}

const server = new McpServer({
  name: "premium-flow-connector",
  version: "2.0.0"
});

server.tool(
  "flow_generate",
  "Generate images or videos in Google Flow through your open Chrome tab (free, unlimited local queue). Supports Nano Banana 3/2.1/2 Lite, Omni 1.2/1.1 Flash (3s-15s), and Veo 3.1 Lite/LP/Fast/Quality.",
  {
    prompt: z.string().min(1).describe("The image or video prompt."),
    mode: z
      .enum([
        "flow-text-to-image",
        "flow-image-to-image",
        "flow-text-to-video",
        "flow-frame-to-video",
        "flow-ingredients-to-video",
        "flow-video-to-video",
        "flow-extend-video",
        "flow-create-character",
        "flow-set-voice",
        "flow-rename-asset",
        "flow-upload-assets"
      ])
      .default("flow-text-to-image"),
    model: z
      .enum([
        "nano-banana-3",
        "nano-banana-pro",
        "nano-banana-2",
        "nano-banana-2-lite",
        "omni-flash",
        "veo-3.1-lite",
        "veo-3.1-lite-lower-priority",
        "veo-3.1-fast",
        "veo-3.1-quality"
      ])
      .optional(),
    aspectRatio: z.string().optional().describe("e.g. 16:9, 9:16, 1:1, 4:3, 3:4, 21:9"),
    outputs: z.number().int().min(1).max(4).optional(),
    durationSec: z.number().int().min(3).max(15).optional().describe("Omni Flash video length in seconds (3-15)."),
    inputFiles: z.array(z.string()).optional().describe("Optional absolute local image paths for I2I/Frames/Ingredients."),
    newProject: z.boolean().optional(),
    downloadSubfolder: z.string().optional(),
    wait: z.boolean().default(true).describe("Wait for completion before returning."),
    timeoutMs: z.number().int().min(5000).max(900000).default(240000)
  },
  async (args) => {
    await ensureBridgeRunning();
    const params: Record<string, unknown> = {
      ...(args.model ? { imageModel: args.model } : {}),
      ...(args.aspectRatio ? { aspectRatio: args.aspectRatio } : {}),
      ...(args.outputs ? { outputsPerPrompt: args.outputs } : {}),
      ...(args.durationSec ? { videoOption: `${args.durationSec}s` } : {}),
      ...(args.newProject !== undefined ? { newProject: args.newProject } : {}),
      ...(args.downloadSubfolder ? { downloadSubfolder: args.downloadSubfolder } : {})
    };
    const submitted = (await bridgeJson("/jobs", {
      method: "POST",
      body: JSON.stringify({
        mode: args.mode,
        prompt: args.prompt,
        params,
        inputFiles: args.inputFiles || []
      })
    })) as { ok: boolean; job?: { id: string }; error?: string };

    if (!submitted.ok || !submitted.job?.id) {
      return {
        isError: true,
        content: [{ type: "text", text: submitted.error || "Failed to dispatch job to Chrome extension." }]
      };
    }

    if (!args.wait) {
      return { content: [{ type: "text", text: JSON.stringify(submitted, null, 2) }] };
    }

    const waited = await bridgeJson(`/jobs/${encodeURIComponent(submitted.job.id)}/wait?timeoutMs=${args.timeoutMs}`);
    return { content: [{ type: "text", text: JSON.stringify(waited, null, 2) }] };
  }
);

server.tool("flow_status", "Check local bridge health, Chrome extension connection, Flow tab visibility, and daily usage.", {}, async () => {
  await ensureBridgeRunning();
  const data = await bridgeJson("/status");
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
});

server.tool("flow_list_jobs", "List recent jobs tracked by the local bridge.", {}, async () => {
  await ensureBridgeRunning();
  const data = await bridgeJson("/jobs");
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
});

server.tool(
  "flow_get_job",
  "Get status and output files of a specific job ID.",
  { jobId: z.string().min(1) },
  async ({ jobId }) => {
    await ensureBridgeRunning();
    const data = await bridgeJson(`/jobs/${encodeURIComponent(jobId)}`);
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "flow_cancel_job",
  "Cancel a queued or running job.",
  { jobId: z.string().min(1) },
  async ({ jobId }) => {
    await ensureBridgeRunning();
    const data = await bridgeJson(`/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" });
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool("flow_clear_queue", "Clear queued and finished jobs in the bridge and extension.", {}, async () => {
  await ensureBridgeRunning();
  const data = await bridgeJson("/queue/clear", { method: "POST" });
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
});

server.tool("flow_reload_extension", "Trigger a hot reload of the Premium Flow Connector Chrome extension.", {}, async () => {
  await ensureBridgeRunning();
  const data = await bridgeJson("/reload-extension", { method: "POST" });
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
});

async function main() {
  await ensureBridgeRunning();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[premium-flow-mcp] Fatal error:", err);
  process.exit(1);
});

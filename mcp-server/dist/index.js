#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FlowBridgeClient } from "./bridge.js";
import { AspectRatioSchema, DurationSchema, ImageModelSchema, ModeSchema } from "./types.js";
const server = new McpServer({
    name: "premium-flow-connector",
    version: "1.2.0"
});
const bridge = new FlowBridgeClient();
function formatJobReport(job, extra = "") {
    const parts = [];
    parts.push(`Job ID: ${job.id}`);
    parts.push(`Status: ${job.status}`);
    parts.push(`Mode: ${job.mode}`);
    parts.push(`Prompt: "${job.prompt}"`);
    if (job.error) {
        parts.push(`Error: ${job.error}`);
    }
    if (job.files && job.files.length > 0) {
        parts.push("\nGenerated Files:");
        for (const f of job.files) {
            parts.push(`- ${f.path || f.filename}`);
        }
    }
    else if (job.status === "done") {
        parts.push("\nFinished (no files downloaded directly or operation was an asset/character action).");
    }
    else if (job.status === "running" || job.status === "queued") {
        parts.push("\nStill generating in Flow. Call 'flow_get_job' with this job_id to wait for results.");
    }
    if (extra) {
        parts.push(`\n${extra}`);
    }
    return {
        content: [{ type: "text", text: parts.join("\n") }]
    };
}
// 1. flow_generate
server.tool("flow_generate", "Generate images or videos on Google Flow (flow.google.com) through the user's logged-in browser session (no API keys needed). Supports text-to-image, image-to-image (Nano Banana 3 / Pro / 2 / 2.1 / 2 Lite), text-to-video, frame-to-video, ingredients-to-video (Omni 1.2 / 1.1 Flash, Veo 3.1 Lite / Lite Lower Priority / Fast / Quality), extend-video, and character creation. Returns local file paths if finished within ~40s, or job ID to check with flow_get_job.", {
    mode: ModeSchema.describe("Generation mode: flow-text-to-image, flow-image-to-image, flow-text-to-video, flow-frame-to-video, flow-ingredients-to-video, flow-video-to-video, flow-create-character, flow-set-voice, flow-extend-video, flow-rename-asset, flow-upload-assets"),
    prompt: z.string().min(1).describe("The generation prompt or character description"),
    image_paths: z
        .array(z.string())
        .default([])
        .describe("Absolute local file paths of input images/references (for image-to-image, frame-to-video, ingredients-to-video)"),
    aspect_ratio: AspectRatioSchema.default("16:9").describe("Aspect ratio: 16:9, 9:16, 1:1, 2:3, 3:2, 4:3, 3:4, 21:9, 5:4, 1:8, 1:4, 4:5"),
    duration: DurationSchema.optional().describe("Video duration in seconds: 3..15 (requires extension 1.3.7+ for slider durations)"),
    image_model: ImageModelSchema.optional().describe("Model selection: nano-banana-3 | nano-banana-pro | nano-banana-2 | nano-banana-2-lite (images) — omni-flash | veo-3.1-lite | veo-3.1-lite-lower-priority | veo-3.1-fast | veo-3.1-quality (videos)"),
    outputs: z.number().int().min(1).max(4).default(1).describe("Number of output candidates (1 to 4)"),
    folder: z.string().default("flow-auto").describe("Subfolder under user's Chrome Downloads directory")
}, async (args) => {
    try {
        // 1. Ensure bridge is running
        let status = await bridge.ensureBridge();
        // 2. Check extension connection with 5s grace period
        const deadline = Date.now() + 35000;
        while (!status.extensionConnected && Date.now() < deadline - 5000) {
            await new Promise((r) => setTimeout(r, 1000));
            status = (await bridge.status()) ?? status;
        }
        if (!status.extensionConnected) {
            return {
                content: [
                    {
                        type: "text",
                        text: "The Flow Connector browser extension is not connected.\n\n" +
                            "Please make sure:\n" +
                            "1. Chrome is open with the Flow Connector extension installed.\n" +
                            "2. A tab is open at https://flow.google.com and logged in.\n" +
                            "3. The tab remains VISIBLE on screen (un-minimized, side-by-side with your editor).\n"
                    }
                ]
            };
        }
        // 3. Submit job
        const { jobId, warning } = await bridge.submitJob({
            prompt: args.prompt,
            mode: args.mode,
            aspectRatio: args.aspect_ratio,
            duration: args.duration,
            imageModel: args.image_model,
            outputs: args.outputs,
            folder: args.folder,
            imagePaths: args.image_paths
        });
        // 4. Poll for job completion within call budget
        const remainingTime = Math.max(1000, deadline - Date.now());
        const job = await bridge.waitJob(jobId, remainingTime);
        return formatJobReport(job, warning ? `Warning: ${warning}` : "");
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Error generating in Google Flow: ${err?.message || String(err)}` }]
        };
    }
});
// 2. flow_status
server.tool("flow_status", "Check the status of Google Flow bridge daemon, Chrome extension connection, tab visibility, plan usage, and anti-bot cooldowns.", {}, async () => {
    try {
        const status = await bridge.status();
        if (!status) {
            return {
                content: [
                    {
                        type: "text",
                        text: "Bridge daemon is currently down. It will auto-start upon calling flow_generate or running 'flow-auto status --site flow'."
                    }
                ]
            };
        }
        return {
            content: [{ type: "text", text: JSON.stringify(status, null, 2) }]
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to query bridge status: ${err?.message || String(err)}` }]
        };
    }
});
// 3. flow_list_jobs
server.tool("flow_list_jobs", "List recent generation jobs submitted through the Flow Connector, showing status, prompt, and downloaded file paths.", {}, async () => {
    try {
        const jobs = await bridge.listJobs();
        if (!jobs || jobs.length === 0) {
            return {
                content: [{ type: "text", text: "No generation jobs found in the queue." }]
            };
        }
        const lines = jobs
            .slice(0, 25)
            .map((j) => `[${j.status.toUpperCase()}] ID: ${j.id} | Mode: ${j.mode} | Prompt: "${j.prompt.slice(0, 60)}" | Files: ${j.files.map((f) => f.path || f.filename).join(", ") || "none"}`);
        return {
            content: [{ type: "text", text: lines.join("\n") }]
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to list jobs: ${err?.message || String(err)}` }]
        };
    }
});
// 4. flow_get_job
server.tool("flow_get_job", "Wait/poll for a specific generation job by job_id (up to 40 seconds) and return its current status and output file paths.", {
    job_id: z.string().describe("The ID of the job to query")
}, async (args) => {
    try {
        const job = await bridge.waitJob(args.job_id, 40000);
        return formatJobReport(job);
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to retrieve job ${args.job_id}: ${err?.message || String(err)}` }]
        };
    }
});
// 5. flow_cancel_job
server.tool("flow_cancel_job", "Cancel an in-progress or queued generation job in Google Flow.", {
    job_id: z.string().describe("The ID of the job to cancel")
}, async (args) => {
    try {
        await bridge.cancelJob(args.job_id);
        return {
            content: [{ type: "text", text: `Job ${args.job_id} cancelled.` }]
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to cancel job: ${err?.message || String(err)}` }]
        };
    }
});
// 6. flow_clear_queue
server.tool("flow_clear_queue", "Clear completed, failed, and cancelled generation jobs from the queue history.", {}, async () => {
    try {
        await bridge.clearQueue();
        return {
            content: [{ type: "text", text: "Flow queue history cleared successfully." }]
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to clear queue: ${err?.message || String(err)}` }]
        };
    }
});
// 7. flow_reload_extension
server.tool("flow_reload_extension", "Reload and reconnect the Flow Connector browser extension (useful if worker is unresponsive).", {}, async () => {
    try {
        await bridge.reloadExtension();
        return {
            content: [{ type: "text", text: "Reload signal sent to Flow Connector extension." }]
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: `Failed to reload extension: ${err?.message || String(err)}` }]
        };
    }
});
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
main().catch((err) => {
    console.error("Fatal error in Flow MCP Connector:", err);
    process.exit(1);
});

# Flow MCP Connector (Google Flow Automation)

A standalone Model Context Protocol (MCP) connector for **Google Flow** (`flow.google.com`), reverse-engineered using **REA** from the [Flow Connector Chrome Extension](https://chromewebstore.google.com/detail/flow-connector-%E2%80%94-connect/feldfgfggmlcnoihdjbcemjknoegocnm) (`feldfgfggmlcnoihdjbcemjknoegocnm`).

Generate images, animations, and videos on Google Flow directly from any AI coding agent (Antigravity, Claude Code, Cursor, Codex, Windsurf) through your own browser session — **with zero API keys or per-image costs**.

---

## Architecture & Reverse-Engineering Findings (REA)

Through static JavaScript application analysis (`analyze_javascript_application`) on the extension bundle:

```text
┌───────────────────────────────┐
│       AI Agent / Client       │
│  (Antigravity / Cursor / etc) │
└───────────────┬───────────────┘
                │ STDIO (MCP Protocol)
┌───────────────▼───────────────┐
│      flow-mcp-connector       │
│    (Node.js / TypeScript)     │
└───────────────┬───────────────┘
                │ HTTP REST / Long-Polling
┌───────────────▼───────────────┐
│     Local Bridge Daemon       │  Port: 8791
│   (127.0.0.1:8791 /health)    │  Endpoints: /jobs, /jobs/:id/wait, /status
└───────────────▲───────────────┘
                │ WebSocket (ws://127.0.0.1:8791/ws)
┌───────────────┴───────────────┐
│ Flow Connector Chrome Ext.    │  ID: feldfgfggmlcnoihdjbcemjknoegocnm
│   (Manifest V3 / SW / Main)   │  Hooks: flow.google.com / labs.google
└───────────────┬───────────────┘
                │ DOM Automation & Network Intercept
┌───────────────▼───────────────┐
│       Google Flow Tab         │  Nano Banana Pro/2/Lite (Image)
│     (flow.google.com)         │  Omni Flash / Veo 3.1 (Video)
└───────────────────────────────┘
```

### Key Technical Insights:
- **Port**: Local daemon listens on `http://127.0.0.1:8791`.
- **Extension Handshake**: Extension polls `http://127.0.0.1:8791/health` and establishes a persistent duplex WebSocket at `ws://127.0.0.1:8791/ws`.
- **Tab Visibility**: Browser engines throttle background tabs. The Flow tab must be **open, signed in, and visible on-screen** (e.g. side-by-side with your editor).
- **File Ingestion**: Input images are served through `http://127.0.0.1:8791/files/:token` to avoid cross-origin and memory limits.

---

## Supported Modes & Capabilities

| Mode | Target | Models | Max References |
|---|---|---|---|
| `flow-text-to-image` | Prompt → Image | `nano-banana-pro`, `nano-banana-2`, `nano-banana-2-lite` | 0 |
| `flow-image-to-image` | Images + Prompt → Image | `nano-banana-pro`, `nano-banana-2` | 10 |
| `flow-text-to-video` | Prompt → Video | `omni-flash`, `veo-3.1-lite`, `veo-3.1-fast`, `veo-3.1-quality` | 0 |
| `flow-frame-to-video` | Start/End Frames → Video | `omni-flash`, `veo-3.1-lite`, `veo-3.1-fast` | 2 (Start, End) |
| `flow-ingredients-to-video`| Reference Assets → Video | `omni-flash` (up to 7), `veo-3.1` (up to 3) | 7 |
| `flow-video-to-video` | Edit existing video clip | `omni-flash` | 1 |
| `flow-extend-video` | Lengthen existing Veo clip | `veo-3.1-lite`, `veo-3.1-fast`, `veo-3.1-quality` | 0 |
| `flow-create-character` | Create reusable character | Nano Banana | 0 |
| `flow-set-voice` | Assign voice to character | Flow audio engine | 0 |
| `flow-upload-assets` | Bulk import asset references | Base assets | 500 |

---

## Available MCP Tools

1. **`flow_generate`**:
   - Primary generation tool for all image and video operations.
   - Arguments:
     - `mode`: Flow mode (see table above)
     - `prompt`: Text prompt or description
     - `image_paths`: Optional array of absolute image paths
     - `aspect_ratio`: `16:9`, `9:16`, `1:1`, `2:3`, `3:2`, `4:3`, `3:4`
     - `duration`: `4`, `6`, `8`, `10` (seconds)
     - `image_model`: Selected model
     - `outputs`: Number of candidate outputs (1 to 4)
     - `folder`: Subfolder under Chrome Downloads (default: `flow-auto`)

2. **`flow_status`**:
   - Checks daemon status, extension connectivity, Flow tab visibility, and quota usage.

3. **`flow_list_jobs`**:
   - Lists recent jobs, status (`queued`, `running`, `done`, `failed`), and output file paths.

4. **`flow_get_job`**:
   - Long-polls or queries a specific job by `job_id`.

5. **`flow_cancel_job`**:
   - Cancels an in-progress or queued generation.

6. **`flow_clear_queue`**:
   - Clears finished and failed jobs from queue history.

7. **`flow_reload_extension`**:
   - Signals the browser extension worker to refresh and reconnect.

---

## Setup & Configuration

### 1. Build

```bash
cd scratch/flow-mcp-connector
npm install
npm run build
```

### 2. Register with Antigravity / Gemini CLI

In `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "flow-connector": {
      "command": "node",
      "args": [
        "C:\\Users\\Harshit\\.gemini\\antigravity\\scratch\\flow-mcp-connector\\dist\\index.js"
      ]
    }
  }
}
```

Or run via `flow-auto-mcp`:

```json
{
  "mcpServers": {
    "flow-connector": {
      "command": "cmd",
      "args": ["/c", "flow-auto-mcp"]
    }
  }
}
```
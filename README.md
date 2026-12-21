# Premium Flow Connector (v2.0.0 — Open Source)

A **100% open-source, self-hosted, free, and unlimited** Chrome extension + local MCP bridge for automating **Google Flow** (`flow.google.com`) with a fresh **Neumorphism UI** designed with Google Stitch.

- **No sign-in / no accounts** (uses your own logged-in Google Flow tab directly)
- **No payments, no upgrade banners, no daily limits**
- **100% local bridge & MCP server** (`127.0.0.1:8791`)
- **Pure offline MV3 side panel** — zero external CDNs or third-party servers
- **GitHub-only support**: [Report an issue](https://github.com/Harshit0994/premium-flow-connector/issues)

---

## Features

- **Latest Google Flow Models**:
  - **Images**: `Nano Banana 3` (Pro), `Nano Banana 2 / 2.1`, `Nano Banana 2 Lite`
  - **Videos**: `Omni 1.2 / 1.1 Flash` (**3s–15s** duration slider), `Veo 3.1 Lite`, `Veo 3.1 Lite [Lower Priority]`, `Veo 3.1 Fast`, `Veo 3.1 Quality`
- **All Modes**: Text → Image, Image → Image, Text → Video, Frames (Start/End), Ingredients, Video → Video, Extend Video, Create Character, Set Voice, Rename Asset, Upload Assets
- **14 Aspect Ratios**: `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, plus expandable `3:2`, `2:3`, `5:4`, `4:5`, `8:1`, `1:8`, `4:1`, `1:4`
- **Neumorphic 4-Tab Side Panel** (designed in Stitch):
  - **Home**: Live status orb, Arrange Side by Side / Bring Flow Forward, Play / Pause, Clear Queue, Today (`N / ∞`), Active Jobs, Port (`:8791`), Speed & Pacing (`1x–8x` + custom delays), Default Models, `2K` image / `1080p` video upscale & New Project toggles
  - **Studio**: Mode pills, prompt composer, model picker, aspect ratios, `x1–x4` outputs, `3s–15s` Omni duration slider, drag-and-drop reference images, live generation queue with progress bars
  - **Setup**: One-click coding agent setup prompt (Antigravity, Claude Code, Cursor, Codex, Windsurf), stdio MCP JSON config, port setting, reconnect button, Downloads subfolder & auto-rename toggle
  - **Help**: GitHub Issues support links, redacted debug report copy, **14-selector Flow DOM Healthcheck**, and filterable Debug Logs console

---

## Quick Start

### 1. Load the Chrome Extension
1. Download or clone this repository (or use the packaged `.zip`).
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.
4. Open [https://flow.google.com](https://flow.google.com), sign in to Google, and click the **Premium Flow** toolbar icon.

### 2. Build the Standalone Local Bridge & MCP Server
```bash
cd bridge-mcp
npm install
npm run build
```

Run the bridge manually (optional — the MCP server auto-starts it on `127.0.0.1:8791`):
```bash
npm run bridge
```

### 3. Connect Your Coding Agent (MCP)
Add to your MCP config (e.g., Antigravity, Claude Code, Cursor, Codex, Windsurf):
```json
{
  "mcpServers": {
    "premium-flow": {
      "command": "node",
      "args": ["<ABSOLUTE_PATH>/premium-flow-connector/bridge-mcp/dist/index.js"]
    }
  }
}
```

### MCP Tools Exposed
- `flow_generate` — Queue image/video jobs and optionally wait for saved file paths
- `flow_status` — Check bridge health, extension connection, Flow tab state, and daily stats
- `flow_list_jobs` — List recent jobs
- `flow_get_job` — Inspect a single job by ID
- `flow_cancel_job` — Cancel a queued or running job
- `flow_clear_queue` — Clear queued & finished jobs
- `flow_reload_extension` — Hot-reload the Chrome extension

---

## Architecture

```
premium-flow-connector/
├── extension/              # Chrome MV3 extension (100% offline, zero third-party calls)
│   ├── manifest.json
│   ├── background.js       # Unlimited local queue, downloads, debugger clicks, WS client
│   ├── content.js          # Flow DOM automation engine + 14-selector healthcheck
│   ├── capture.js          # MAIN-world fetch observer & upload interceptor
│   ├── lib/
│   │   ├── constants.js    # Models, modes, ratios, speed presets, settings defaults
│   │   └── selectors.js    # Resilient multi-strategy DOM selectors
│   ├── sidepanel/
│   │   ├── index.html      # 4-tab Neumorphic UI shell
│   │   ├── styles.css      # Pure offline Stitch Neumorphism CSS
│   │   └── app.js          # Live UI controller wired to background worker
│   └── icons/              # Custom squircle link icons (16/32/48/128)
├── bridge-mcp/             # Standalone Node/TS HTTP + RFC6455 WS bridge + stdio MCP server
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── types.ts
│       ├── ws-server.ts    # Zero-dependency RFC6455 WebSocket implementation
│       ├── bridge-server.ts
│       └── index.ts
├── LICENSE                 # MIT
└── README.md
```

---

## Disclaimer & License

Independent open-source project released under the [MIT License](LICENSE). Not affiliated with, endorsed by, or sponsored by Google. Users are responsible for complying with Google Flow's terms of service and their own account quotas.

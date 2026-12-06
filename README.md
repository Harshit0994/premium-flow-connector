# Premium Flow Connector

> Connect your AI coding agent (Antigravity, Claude Code, Cursor, Codex, Windsurf, Gemini CLI) directly to **Google Flow** (`flow.google.com`) for automated image and video generation — **no API key required**.

[![GitHub Issues](https://img.shields.io/github/issues/Harshit0994/premium-flow-connector)](https://github.com/Harshit0994/premium-flow-connector/issues)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## What's Inside

- **`extension/`** — **Premium Flow Connector** Chrome/Edge Manifest V3 extension (built on `v1.3.6`):
  - Custom **Premium Flow Connector** branding & icon set
  - **GitHub-Only Support**: WhatsApp, email, Edge promo, and third-party contact/support panels removed; bug reporting and issue tracking route directly to [GitHub Issues](https://github.com/Harshit0994/premium-flow-connector/issues) with automated redacted debug logs
  - Background generation unlocked & Pro workflow features enabled
- **`mcp-server/`** — Standalone Node.js / TypeScript MCP server (`premium-flow-connector-mcp`) exposing 7 Google Flow automation tools over `stdio`.

---

## Architecture

```text
┌────────────────────────────────────┐
│          AI Coding Agent           │
│  (Antigravity / Cursor / Claude)   │
└─────────────────┬──────────────────┘
                  │ stdio (MCP Protocol)
┌─────────────────▼──────────────────┐
│     premium-flow-connector-mcp     │
│           (mcp-server/)            │
└─────────────────┬──────────────────┘
                  │ HTTP REST (127.0.0.1:8791)
┌─────────────────▼──────────────────┐
│        Local Bridge Daemon         │
│    (flow-auto bridge start)        │
└─────────────────▲──────────────────┘
                  │ WebSocket (ws://127.0.0.1:8791/ws)
┌─────────────────┴──────────────────┐
│   Premium Flow Connector Ext.      │
│           (extension/)             │
└─────────────────┬──────────────────┘
                  │ Real Browser Automation
┌─────────────────▼──────────────────┐
│          flow.google.com           │
│   Nano Banana Pro/2 | Veo 3.1      │
└────────────────────────────────────┘
```

---

## Installation

### 1. Load the Chrome / Edge Extension

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode** (top-right).
3. Click **Load unpacked** and select the [`extension/`](extension) folder.
4. Open [https://flow.google.com](https://flow.google.com), sign in with your Google account, and keep the Flow tab visible on screen.

### 2. Install the Bridge CLI

```bash
npm install -g flow-connector-cli@latest
```

### 3. Build & Register the MCP Server

```bash
cd mcp-server
npm install
npm run build
```

Add to your agent's MCP config (e.g., `~/.gemini/config/mcp_config.json`, `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "premium-flow-connector": {
      "command": "node",
      "args": [
        "/path/to/premium-flow-connector/mcp-server/dist/index.js"
      ]
    }
  }
}
```

---

## Support

Support and bug tracking are handled exclusively through GitHub Issues:

- **Report a bug:** [Open a new issue](https://github.com/Harshit0994/premium-flow-connector/issues/new)
- **Known issues:** [View all issues](https://github.com/Harshit0994/premium-flow-connector/issues)

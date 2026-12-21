export const REPO_URL = "https://github.com/Harshit0994/premium-flow-connector";
export const ISSUES_URL = `${REPO_URL}/issues`;
export const NEW_ISSUE_URL = `${REPO_URL}/issues/new`;

export const FLOW_URL = "https://flow.google.com";
export const FLOW_MATCHES = ["https://flow.google.com/*", "https://labs.google/*"];

export const DEFAULT_BRIDGE_PORT = 8791;
export const BRIDGE_HTTP_BASE = `http://127.0.0.1:${DEFAULT_BRIDGE_PORT}`;
export const BRIDGE_WS_URL = `ws://127.0.0.1:${DEFAULT_BRIDGE_PORT}/ws`;

export const IMAGE_MODELS = [
  { id: "nano-banana-3", label: "Nano Banana 3 (Latest Image)", short: "Nano Banana 3" },
  { id: "nano-banana-2", label: "Nano Banana 2 / 2.1", short: "Nano Banana 2.1" },
  { id: "nano-banana-2-lite", label: "Nano Banana 2 Lite (Fast)", short: "NB 2 Lite" }
];

export const VIDEO_MODELS = [
  { id: "omni-flash", label: "Omni 1.2 / 1.1 Flash", short: "Omni 1.2" },
  { id: "veo-3.1-lite", label: "Veo 3.1 Lite", short: "Veo 3.1 Lite" },
  { id: "veo-3.1-lite-lower-priority", label: "Veo 3.1 Lite [Lower Priority]", short: "Veo 3.1 LP" },
  { id: "veo-3.1-fast", label: "Veo 3.1 Fast", short: "Veo 3.1 Fast" },
  { id: "veo-3.1-quality", label: "Veo 3.1 Quality", short: "Veo 3.1 Quality" }
];

export const ALL_MODELS = [...IMAGE_MODELS, ...VIDEO_MODELS];

export const MODEL_SHORT_LABELS = Object.fromEntries(
  ALL_MODELS.map((m) => [m.id, m.short]).concat([["nano-banana-pro", "Nano Banana 3"]])
);

export const FLOW_MODES = [
  { id: "flow-text-to-image", label: "Text -> Image", short: "T2I", kind: "image", maxRefs: 0 },
  { id: "flow-image-to-image", label: "Img -> Img", short: "I2I", kind: "image", maxRefs: 10 },
  { id: "flow-text-to-video", label: "Text -> Video", short: "T2V", kind: "video", maxRefs: 0 },
  { id: "flow-frame-to-video", label: "Frames", short: "Frames", kind: "video", maxRefs: 2 },
  { id: "flow-ingredients-to-video", label: "Ingredients", short: "Ingredients", kind: "video", maxRefs: 7 },
  { id: "flow-video-to-video", label: "Video -> Video", short: "V2V", kind: "video", maxRefs: 1 },
  { id: "flow-extend-video", label: "Extend Video", short: "Extend", kind: "video", maxRefs: 0 },
  { id: "flow-create-character", label: "Create Character", short: "Character", kind: "image", maxRefs: 0 },
  { id: "flow-set-voice", label: "Set Voice", short: "Voice", kind: "video", maxRefs: 0 },
  { id: "flow-rename-asset", label: "Rename Asset", short: "Rename", kind: "image", maxRefs: 1 },
  { id: "flow-upload-assets", label: "Upload Assets", short: "Upload", kind: "image", maxRefs: 500 }
];

export const VIDEO_MODES = new Set([
  "flow-text-to-video",
  "flow-frame-to-video",
  "flow-ingredients-to-video",
  "flow-video-to-video",
  "flow-extend-video"
]);

export function isVideoMode(mode) {
  return VIDEO_MODES.has(mode);
}

export function normalizeModelId(model) {
  if (model === "nano-banana-3") return "nano-banana-pro";
  return model;
}

export const ASPECT_RATIOS = [
  "16:9", "9:16", "1:1", "4:3", "3:4", "21:9",
  "3:2", "2:3", "5:4", "4:5", "8:1", "1:8", "4:1", "1:4"
];

export const RATIO_SUMMARY_MAP = {
  "16:9": "16_9",
  "9:16": "9_16",
  "1:1": "square",
  "4:3": "landscape",
  "3:4": "portrait",
  "21:9": "landscape",
  "8:1": "landscape",
  "4:1": "landscape",
  "1:8": "portrait",
  "1:4": "portrait",
  "2:3": "portrait",
  "3:2": "landscape",
  "5:4": "landscape",
  "4:5": "portrait"
};

export const DURATION_RANGE = { min: 3, max: 15, defaultSec: 6 };

export const SPEED_PRESETS = {
  1: { label: "1x", name: "Gentle", batchSize: 1, imageDelay: [6000, 9000], batchDelay: [14000, 20000] },
  2: { label: "2x", name: "Steady", batchSize: 2, imageDelay: [4000, 6000], batchDelay: [10000, 14000] },
  3: { label: "3x", name: "Balanced", batchSize: 3, imageDelay: [2500, 4000], batchDelay: [6000, 10000] },
  4: { label: "4x", name: "Brisk", batchSize: 4, imageDelay: [1800, 3000], batchDelay: [4000, 7000] },
  5: { label: "5x", name: "Fast", batchSize: 5, imageDelay: [1200, 2200], batchDelay: [2500, 4500] },
  6: { label: "8x", name: "Turbo", batchSize: 8, imageDelay: [600, 1200], batchDelay: [1200, 2500] }
};

export function isFlowUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.host === "flow.google.com") return true;
    return parsed.host === "labs.google" && parsed.pathname.includes("/fx/tools/flow");
  } catch {
    return false;
  }
}

export function isClipEditorUrl(url) {
  return /(?:\/fx\/tools\/flow)?\/project\/[^/]+\/(?:edit|scene)\/[^/?#]+/.test(url || "");
}

export function extractProjectId(url) {
  return /(?:\/fx\/tools\/flow)?\/project\/([^/?#]+)/.exec(url || "")?.[1] || null;
}

export function getFlowHomeUrl(refUrl = "") {
  const accountPrefix = /^https?:\/\/[^/]+(\/u\/\d+)(?:\/|$)/.exec(refUrl)?.[1] || "";
  return `${FLOW_URL}${accountPrefix}`;
}

export function getProjectUrl(projectId, refUrl = "") {
  return `${getFlowHomeUrl(refUrl)}/project/${projectId}`;
}

export function extractMediaId(url) {
  return /flow-content\.google\/(?:image|video)\/([^?/]+)/.exec(url || "")?.[1] || null;
}

export const DEFAULT_SETTINGS = {
  speedMode: "auto",
  speedNotch: 3,
  customImageMinMs: 2500,
  customImageMaxMs: 4000,
  customBatchMinMs: 6000,
  customBatchMaxMs: 10000,
  defaultImageModel: "nano-banana-3",
  defaultVideoModel: "omni-flash",
  upscaleImage2k: false,
  upscaleVideo1080p: false,
  newProjectPerRun: false,
  downloadSubfolder: "flow-auto",
  autoRenameFiles: true,
  bridgePort: DEFAULT_BRIDGE_PORT
};

export function buildAgentSetupPrompt() {
  return `Set up Premium Flow Connector (open-source, unlimited, no sign-in) so you can generate images and videos through my logged-in Google Flow session.

1. Check Node.js 20+:
     node --version

2. Build the local bridge & MCP server from the repo:
     git clone ${REPO_URL}.git
     cd premium-flow-connector/bridge-mcp
     npm install
     npm run build

3. Register the MCP server in your user-level config (merging with existing entries):
     {
       "mcpServers": {
         "premium-flow": {
           "command": "node",
           "args": ["<ABSOLUTE_PATH>/premium-flow-connector/bridge-mcp/dist/index.js"]
         }
       }
     }

4. Open https://flow.google.com in Chrome, sign in to Google, load the unpacked extension from \`extension/\`, and keep the Flow tab visible.

Supported latest models:
- Images: nano-banana-3, nano-banana-2 (2.1), nano-banana-2-lite
- Videos: omni-flash (Omni 1.2 / 1.1, 3s-15s), veo-3.1-lite, veo-3.1-lite-lower-priority, veo-3.1-fast, veo-3.1-quality

Support & issues: ${ISSUES_URL}`;
}
export type FlowMode =
  | "flow-text-to-image"
  | "flow-image-to-image"
  | "flow-text-to-video"
  | "flow-frame-to-video"
  | "flow-ingredients-to-video"
  | "flow-video-to-video"
  | "flow-extend-video"
  | "flow-create-character"
  | "flow-set-voice"
  | "flow-rename-asset"
  | "flow-upload-assets";

export type FlowModel =
  | "nano-banana-3"
  | "nano-banana-pro"
  | "nano-banana-2"
  | "nano-banana-2-lite"
  | "omni-flash"
  | "veo-3.1-lite"
  | "veo-3.1-lite-lower-priority"
  | "veo-3.1-fast"
  | "veo-3.1-quality";

export interface JobParams {
  aspectRatio?: string;
  imageModel?: FlowModel | string;
  outputsPerPrompt?: number;
  videoOption?: string;
  downloadImageQuality?: "1k" | "2k";
  downloadVideoQuality?: "720p" | "1080p";
  downloadSubfolder?: string;
  autoRenameFiles?: boolean;
  newProject?: boolean;
}

export interface JobInputFile {
  token: string;
  name: string;
  mime: string;
  diskPath: string;
}

export interface BridgeJob {
  id: string;
  mode: FlowMode | string;
  prompt: string;
  params: JobParams;
  assetRefs?: string[];
  characterRefs?: string[];
  status: "queued" | "accepted" | "running" | "done" | "failed" | "cancelled";
  stage?: string;
  message?: string;
  files: Array<{ path: string; kind?: string }>;
  warning?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
}

export interface ExtensionStatus {
  connected: boolean;
  extVersion?: string;
  loggedIn: boolean;
  plan: string;
  usedToday: number;
  dailyLimit: number | null;
  usage: { image: number; video: number };
  pausedReason: string | null;
  activeJobs: number;
  flowTabState: string;
  lastSeenAt?: number;
}

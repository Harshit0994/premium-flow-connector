import { z } from "zod";

export const ModeSchema = z.enum([
  "flow-text-to-image",
  "flow-image-to-image",
  "flow-text-to-video",
  "flow-frame-to-video",
  "flow-ingredients-to-video",
  "flow-video-to-video",
  "flow-create-character",
  "flow-set-voice",
  "flow-extend-video",
  "flow-rename-asset",
  "flow-upload-assets"
]);

export type FlowMode = z.infer<typeof ModeSchema>;

export const AspectRatioSchema = z.enum([
  "16:9",
  "9:16",
  "1:1",
  "2:3",
  "3:2",
  "4:3",
  "3:4",
  "21:9",
  "5:4",
  "1:8",
  "1:4",
  "4:5"
]);

export const ImageModelSchema = z.enum([
  "nano-banana-3",
  "nano-banana-pro",
  "nano-banana-2",
  "nano-banana-2-lite",
  "omni-flash",
  "veo-3.1-lite",
  "veo-3.1-lite-lower-priority",
  "veo-3.1-fast",
  "veo-3.1-quality"
]);

export const DurationSchema = z.enum([
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15"
]);

export interface BridgeStatus {
  bridgeVersion?: string;
  extensionConnected: boolean;
  flowTabVisible?: boolean;
  grokVisible?: boolean;
  pausedReason?: string | null;
  cooldownUntil?: number | null;
  activeJobsCount?: number;
  plan?: {
    dailyUsage?: number;
    dailyLimit?: number;
    resetAt?: string;
  };
}

export interface JobFile {
  filename: string;
  path: string;
  sizeBytes?: number;
  mimeType?: string;
}

export interface FlowJobRecord {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  mode: FlowMode;
  prompt: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  files: JobFile[];
}

export const MODE_LIMITS: Record<FlowMode, { maxInputImages: number; maxOutputs: number }> = {
  "flow-text-to-image": { maxInputImages: 0, maxOutputs: 4 },
  "flow-image-to-image": { maxInputImages: 10, maxOutputs: 4 },
  "flow-text-to-video": { maxInputImages: 0, maxOutputs: 4 },
  "flow-frame-to-video": { maxInputImages: 2, maxOutputs: 4 },
  "flow-ingredients-to-video": { maxInputImages: 7, maxOutputs: 4 },
  "flow-video-to-video": { maxInputImages: 1, maxOutputs: 4 },
  "flow-create-character": { maxInputImages: 0, maxOutputs: 1 },
  "flow-set-voice": { maxInputImages: 0, maxOutputs: 1 },
  "flow-extend-video": { maxInputImages: 0, maxOutputs: 1 },
  "flow-rename-asset": { maxInputImages: 1, maxOutputs: 1 },
  "flow-upload-assets": { maxInputImages: 500, maxOutputs: 1 }
};

export const INGREDIENTS_MAX: Record<string, number> = {
  "omni-flash": 7,
  "veo-3.1-lite": 3,
  "veo-3.1-lite-lower-priority": 3,
  "veo-3.1-fast": 3,
  "veo-3.1-quality": 0
};

import type { ImageProviderId, ProviderId } from "@/lib/types";
import type { ImageProvider, LlmProvider } from "../types";
import { codexImageProvider } from "./image-codex-cli";
import { mockImageProvider } from "./image-mock";
import { claudeCli } from "./claude-cli";
import { codexCli } from "./codex-cli";
import { claudeApi } from "./claude-api";
import { openaiProvider } from "./openai";
import { geminiProvider } from "./gemini";
import { mockProvider } from "./mock";

export const PROVIDERS: Record<ProviderId, LlmProvider> = {
  "claude-cli": claudeCli,
  "codex-cli": codexCli,
  "claude-api": claudeApi,
  openai: openaiProvider,
  gemini: geminiProvider,
  mock: mockProvider,
};

export function getProvider(id: ProviderId): LlmProvider {
  return PROVIDERS[id] ?? PROVIDERS["claude-cli"];
}

// ───────── 이미지 제공자 (M13) ─────────
export const IMAGE_PROVIDERS: Record<ImageProviderId, ImageProvider> = { "codex-cli": codexImageProvider, mock: mockImageProvider };

/** STORYBOARD_FORCE_PROVIDER=mock 이면 이미지도 mock */
export function getImageProvider(id: ImageProviderId): ImageProvider {
  if (process.env.STORYBOARD_FORCE_PROVIDER === "mock") return mockImageProvider;
  return IMAGE_PROVIDERS[id] ?? codexImageProvider;
}

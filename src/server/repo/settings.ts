import { getDb, j, pj } from "../db";
import type { ProviderId, Settings } from "@/lib/types";
import { IMAGE_PROVIDER_IDS, PROVIDER_IDS } from "@/lib/types";

export const DEFAULT_IMAGE_STYLE = "Anime-style still illustration, cinematic composition, soft painterly lighting, detailed background, consistent character design.";

export const DEFAULT_SETTINGS: Settings = {
  defaultProvider: "claude-cli",
  models: { "claude-cli": "", "codex-cli": "", "claude-api": "claude-opus-5-5", openai: "gpt-5", gemini: "gemini-2.5-flash", mock: "mock-1" },
  stepProviders: {},
  cli: { concurrency: 1, retries: 2, timeoutSec: 180, writeTimeoutSec: 600 },
  image: { provider: "codex-cli", model: "", timeoutSec: 300, style: DEFAULT_IMAGE_STYLE },
};

export function getSettings(): Settings {
  const r = getDb().prepare("SELECT value_json FROM settings WHERE key = 'app'").get() as { value_json: string } | undefined;
  const v = pj<Partial<Settings>>(r?.value_json, {});
  return {
    ...DEFAULT_SETTINGS,
    ...v,
    models: { ...DEFAULT_SETTINGS.models, ...(v.models ?? {}) },
    cli: { ...DEFAULT_SETTINGS.cli, ...(v.cli ?? {}) },
    image: { ...DEFAULT_SETTINGS.image, ...(v.image ?? {}) },
    stepProviders: v.stepProviders ?? {},
  };
}

export function saveSettings(next: Settings): Settings {
  const clean: Settings = {
    defaultProvider: PROVIDER_IDS.includes(next.defaultProvider) ? next.defaultProvider : DEFAULT_SETTINGS.defaultProvider,
    models: Object.fromEntries(PROVIDER_IDS.map((p) => [p, String(next.models?.[p] ?? DEFAULT_SETTINGS.models[p])])) as Record<ProviderId, string>,
    stepProviders: Object.fromEntries(
      Object.entries(next.stepProviders ?? {})
        .filter(([, v]) => v && (v.provider || v.model))
        .map(([k, v]) => [k, { provider: v?.provider && PROVIDER_IDS.includes(v.provider) ? v.provider : undefined, model: v?.model || undefined }]),
    ),
    cli: {
      concurrency: clampInt(next.cli?.concurrency, 1, 2, 1),
      retries: clampInt(next.cli?.retries, 0, 3, 2),
      timeoutSec: clampInt(next.cli?.timeoutSec, 30, 900, 180),
      writeTimeoutSec: clampInt(next.cli?.writeTimeoutSec, 60, 1800, 600),
    },
    image: {
      provider: IMAGE_PROVIDER_IDS.includes(next.image?.provider as never) ? next.image!.provider : DEFAULT_SETTINGS.image.provider,
      model: String(next.image?.model ?? ""),
      timeoutSec: clampInt(next.image?.timeoutSec, 60, 900, 300),
      style: String(next.image?.style ?? "").trim() || DEFAULT_IMAGE_STYLE,
    },
  };
  getDb().prepare("INSERT INTO settings (key, value_json) VALUES ('app', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json").run(j(clean));
  return clean;
}

function clampInt(v: unknown, min: number, max: number, d: number) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
}

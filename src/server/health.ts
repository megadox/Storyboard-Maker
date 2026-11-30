import type { ProviderId } from "@/lib/types";
import { PROVIDER_IDS } from "@/lib/types";
import { PROVIDERS } from "./ai/providers";
import { getKey, maskKey, type KeyedProvider } from "./ai/env";

export interface ProviderHealth {
  id: ProviderId;
  ok: boolean;
  detail: string;
  keyMasked: string | null;
}

const g = globalThis as unknown as { __health?: { at: number; data: ProviderHealth[] } };

/** 제공자 상태 (F16). 30초 캐시. */
export async function providerHealth(force = false): Promise<ProviderHealth[]> {
  if (!force && g.__health && Date.now() - g.__health.at < 30_000) return g.__health.data;
  const data = await Promise.all(
    PROVIDER_IDS.map(async (id) => {
      const h = await PROVIDERS[id].healthCheck().catch((e: Error) => ({ ok: false, detail: e.message }));
      const keyed = id === "claude-api" || id === "openai" || id === "gemini";
      return { id, ok: h.ok, detail: h.detail, keyMasked: keyed ? maskKey(getKey(id as KeyedProvider)) || null : null };
    }),
  );
  g.__health = { at: Date.now(), data };
  return data;
}

export function invalidateHealth() {
  g.__health = undefined;
}

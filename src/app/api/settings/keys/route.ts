import { body, handle, json } from "@/server/http";
import { KeyInput } from "@/server/inputs";
import { maskKey, setKey } from "@/server/ai/env";
import { invalidateHealth, providerHealth } from "@/server/health";

export const dynamic = "force-dynamic";

/** API 키 저장(.env.local). 응답에는 마스킹 값과 연결 확인 결과만. */
export const PUT = handle(async (req: Request) => {
  const b = await body(req, KeyInput);
  setKey(b.provider, b.key.trim());
  invalidateHealth();
  const health = (await providerHealth(true)).find((h) => h.id === b.provider);
  return json({ provider: b.provider, keyMasked: maskKey(b.key.trim()), health });
});

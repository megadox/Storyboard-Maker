import { handle, json } from "@/server/http";
import { providerHealth } from "@/server/health";
import { getSettings } from "@/server/repo/settings";
import { resolveProvider } from "@/server/ai/call";

export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const force = new URL(req.url).searchParams.get("force") === "1";
  const settings = getSettings();
  return json({ providers: await providerHealth(force), defaultProvider: settings.defaultProvider, effective: resolveProvider("extract", null, settings) });
});

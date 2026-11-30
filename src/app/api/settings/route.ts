import { body, handle, json } from "@/server/http";
import { SettingsInput } from "@/server/inputs";
import { getSettings, saveSettings } from "@/server/repo/settings";
import { invalidateHealth } from "@/server/health";
import type { Settings } from "@/lib/types";

export const dynamic = "force-dynamic";

export const GET = handle(async () => json({ settings: getSettings() }));

export const PUT = handle(async (req: Request) => {
  const b = await body(req, SettingsInput);
  invalidateHealth();
  return json({ settings: saveSettings(b as Settings) });
});

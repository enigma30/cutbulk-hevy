import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

let externalEnvLoaded = false;

/**
 * Safely hydrates `process.env` in local development from the external untracked secrets directory
 * (`../secrets/cutbulk-hevy/cutbulk-hevy.env`) if variables are not
 * already provided by Cloud Run or shell environment. Never logs or prints secret values.
 */
export function ensureServerEnvLoaded(): void {
  if (externalEnvLoaded) return;
  externalEnvLoaded = true;

  if (process.env.K_SERVICE) return; // Running on Google Cloud Run

  const candidatePaths = [
    process.env.CUTBULK_SECRETS_ENV_PATH,
    path.resolve(process.cwd(), "../secrets/cutbulk-hevy/cutbulk-hevy.env"),
    path.resolve(process.cwd(), "../../../secrets/cutbulk-hevy/cutbulk-hevy.env"),
  ].filter((p): p is string => Boolean(p));

  for (const envPath of candidatePaths) {
    if (!existsSync(envPath)) continue;
    try {
      const content = readFileSync(envPath, "utf-8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const cleaned = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
        const eqIdx = cleaned.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = cleaned.slice(0, eqIdx).trim();
        let val = cleaned.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!process.env[key] && val) {
          process.env[key] = val;
        }
      }
      break;
    } catch {
      // Ignore unreadable external secrets file
    }
  }
}

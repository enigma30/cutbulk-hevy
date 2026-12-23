import { NextResponse } from "next/server";
import {
  analyzeMealOfflineSmart,
  analyzeMealWithGemini,
  type MealAnalysisInput,
} from "@cutbulk/ai-vision";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { readSessionFromRequest } from "@/lib/cbSession";
import { ensureServerEnvLoaded } from "@/lib/envLoader";
import { globalViralAiQuotaShield } from "@/lib/viralQuotaShield";

export async function POST(req: Request) {
  ensureServerEnvLoaded();
  const rawBody = await req.text();
  if (rawBody.length > CUTBULK_NAMESPACE.quotaGuardrails.maxAiRequestBytes) {
    return NextResponse.json(
      { ok: false, error: "Image payload exceeds 600 KB limit (compress plate photo first)." },
      { status: 413 }
    );
  }

  try {
    const input = JSON.parse(rawBody) as MealAnalysisInput;
    const session = readSessionFromRequest(req);
    const geminiKey = process.env.GEMINI_API_KEY?.trim();

    const quota = globalViralAiQuotaShield.checkAndConsume({
      userId: session?.hevyUserId ?? null,
      isAuthenticatedHevyUser: Boolean(session),
    });

    if (geminiKey && quota.allowed) {
      try {
        const res = await analyzeMealWithGemini(input, {
          apiKey: geminiKey,
          model: process.env.GEMINI_VISION_MODEL?.trim() || undefined,
        });
        return NextResponse.json({ ok: true, ...res });
      } catch {
        // Automatic 429 / network fallback to $0 Offline Smart engine
      }
    }

    const offline = analyzeMealOfflineSmart(input);
    return NextResponse.json({
      ok: true,
      ...offline,
      reasoningSummary: quota.reason
        ? `${offline.reasoningSummary} (${quota.reason})`
        : offline.reasoningSummary,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Meal analysis failed" },
      { status: 400 }
    );
  }
}

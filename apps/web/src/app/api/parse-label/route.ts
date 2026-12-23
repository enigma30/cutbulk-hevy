import { NextResponse } from "next/server";
import { parseNutritionLabelWithGemini } from "@cutbulk/ai-vision";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { readSessionFromRequest } from "@/lib/cbSession";
import { ensureServerEnvLoaded } from "@/lib/envLoader";
import { globalViralAiQuotaShield } from "@/lib/viralQuotaShield";

export async function POST(req: Request) {
  ensureServerEnvLoaded();
  const rawBody = await req.text();
  if (rawBody.length > CUTBULK_NAMESPACE.quotaGuardrails.maxAiRequestBytes) {
    return NextResponse.json(
      { ok: false, error: "Label image exceeds 600 KB limit." },
      { status: 413 }
    );
  }

  const session = readSessionFromRequest(req);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const quota = globalViralAiQuotaShield.checkAndConsume({
    userId: session?.hevyUserId ?? null,
    isAuthenticatedHevyUser: Boolean(session),
  });

  if (!geminiKey || !quota.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error:
          quota.reason ||
          "Server Gemini OCR unconfigured — use barcode lookup, manual entry, or private BYOK key.",
      },
      { status: 429 }
    );
  }

  try {
    const { imageBase64 } = JSON.parse(rawBody) as { imageBase64: string };
    const draft = await parseNutritionLabelWithGemini(imageBase64, {
      apiKey: geminiKey,
      model: process.env.GEMINI_VISION_MODEL?.trim() || undefined,
    });
    return NextResponse.json({ ok: true, draft });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Label OCR failed" },
      { status: 400 }
    );
  }
}

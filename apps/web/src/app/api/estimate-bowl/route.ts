import { NextResponse } from "next/server";
import {
  estimateBowlVolumeOfflineFromHint,
  estimateBowlVolumeWithGemini,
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
      { ok: false, error: "Bowl image exceeds 600 KB limit." },
      { status: 413 }
    );
  }

  let parsedBody: { imageBase64?: string; hintText?: string };
  try {
    parsedBody = JSON.parse(rawBody) as {
      imageBase64?: string;
      hintText?: string;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request JSON." },
      { status: 400 }
    );
  }

  const hintText = (parsedBody.hintText ?? "").trim();
  if (!parsedBody.imageBase64) {
    return NextResponse.json({
      ok: true,
      draft: estimateBowlVolumeOfflineFromHint(hintText),
    });
  }

  const session = readSessionFromRequest(req);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const quota = globalViralAiQuotaShield.checkAndConsume({
    userId: session?.hevyUserId ?? null,
    isAuthenticatedHevyUser: Boolean(session),
  });

  if (!geminiKey || !quota.allowed) {
    return NextResponse.json({
      ok: true,
      draft: estimateBowlVolumeOfflineFromHint(hintText),
      fallback: true,
    });
  }

  try {
    const draft = await estimateBowlVolumeWithGemini(
      parsedBody.imageBase64,
      hintText,
      {
        apiKey: geminiKey,
        model: process.env.GEMINI_VISION_MODEL?.trim() || undefined,
      }
    );
    return NextResponse.json({ ok: true, draft });
  } catch {
    return NextResponse.json({
      ok: true,
      draft: estimateBowlVolumeOfflineFromHint(hintText),
      fallback: true,
    });
  }
}

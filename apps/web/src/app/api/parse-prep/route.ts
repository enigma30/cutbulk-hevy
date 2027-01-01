import { NextResponse } from "next/server";
import {
  parseFoodPreparationWithGemini,
  parseFoodPrepTextOffline,
} from "@cutbulk/ai-vision";
import { CUTBULK_NAMESPACE, type HouseholdBrand } from "@cutbulk/shared";
import { readSessionFromRequest } from "@/lib/cbSession";
import { ensureServerEnvLoaded } from "@/lib/envLoader";
import { globalViralAiQuotaShield } from "@/lib/viralQuotaShield";

export async function POST(req: Request) {
  ensureServerEnvLoaded();
  const rawBody = await req.text();
  if (rawBody.length > CUTBULK_NAMESPACE.quotaGuardrails.maxAiRequestBytes) {
    return NextResponse.json(
      { ok: false, error: "Food prep image exceeds 600 KB limit." },
      { status: 413 }
    );
  }

  let parsedBody: {
    imageBase64?: string;
    textHint?: string;
    brands?: HouseholdBrand[];
  };
  try {
    parsedBody = JSON.parse(rawBody) as {
      imageBase64?: string;
      textHint?: string;
      brands?: HouseholdBrand[];
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request JSON." },
      { status: 400 }
    );
  }

  const textHint = (parsedBody.textHint ?? "").trim();
  const brands = Array.isArray(parsedBody.brands) ? parsedBody.brands : [];

  // Pure text food prep description uses deterministic $0 offline parser immediately
  if (!parsedBody.imageBase64 && textHint.length >= 2) {
    const draft = parseFoodPrepTextOffline(textHint, { brands });
    return NextResponse.json({ ok: true, draft });
  }

  const session = readSessionFromRequest(req);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const quota = globalViralAiQuotaShield.checkAndConsume({
    userId: session?.hevyUserId ?? null,
    isAuthenticatedHevyUser: Boolean(session),
  });

  if (!geminiKey || !quota.allowed) {
    if (textHint.length >= 2) {
      const draft = parseFoodPrepTextOffline(textHint, { brands });
      return NextResponse.json({ ok: true, draft, fallback: true });
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          quota.reason ||
          "Vision quota unavailable — paste or type your ingredients (e.g. 500g chicken, 250g rice) to auto-fill.",
      },
      { status: 429 }
    );
  }

  try {
    const draft = await parseFoodPreparationWithGemini(
      {
        imageBase64: parsedBody.imageBase64,
        textHint,
        brands,
      },
      {
        apiKey: geminiKey,
        model: process.env.GEMINI_VISION_MODEL?.trim() || undefined,
      }
    );
    return NextResponse.json({ ok: true, draft });
  } catch (err) {
    if (textHint.length >= 2) {
      const draft = parseFoodPrepTextOffline(textHint, { brands });
      return NextResponse.json({ ok: true, draft, fallback: true });
    }
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Food prep extraction failed",
      },
      { status: 400 }
    );
  }
}

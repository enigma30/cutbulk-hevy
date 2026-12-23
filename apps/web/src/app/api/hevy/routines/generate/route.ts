import { NextResponse } from "next/server";
import { z } from "zod";
import { generatePhaseRoutineSplit } from "@cutbulk/ai-vision";
import { CURATED_HEVY_EXERCISE_CATALOG } from "@cutbulk/hevy-client";
import {
  CUTBULK_NAMESPACE,
  HevyExerciseTemplateSchema,
  HevyMuscleGroupSchema,
  PhaseTypeSchema,
} from "@cutbulk/shared";
import { ensureServerEnvLoaded } from "@/lib/envLoader";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";
import { globalViralAiQuotaShield } from "@/lib/viralQuotaShield";

const GenerateBodySchema = z.object({
  phaseType: PhaseTypeSchema,
  daysPerWeek: z.union([z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
  sessionCapMinutes: z.number().int().min(30).max(120).default(60),
  priorityMuscles: z.array(HevyMuscleGroupSchema).max(2).default([]),
  userPreferenceNote: z.string().max(400).optional(),
  verifiedCatalog: z.array(HevyExerciseTemplateSchema).optional(),
  devApiKey: z.string().optional(),
});

export async function POST(req: Request) {
  ensureServerEnvLoaded();
  const rawBody = await req.text();
  if (rawBody.length > CUTBULK_NAMESPACE.quotaGuardrails.maxAiRequestBytes) {
    return NextResponse.json(
      { ok: false, error: "Request body exceeds 600 KB guardrail." },
      { status: 413 }
    );
  }

  try {
    const parsed = GenerateBodySchema.parse(JSON.parse(rawBody));
    const { ctx, session } = await resolveHevyClientFromRequest(req, parsed.devApiKey);

    let catalog =
      parsed.verifiedCatalog && parsed.verifiedCatalog.length >= 10
        ? parsed.verifiedCatalog
        : CURATED_HEVY_EXERCISE_CATALOG;

    if (ctx && (!parsed.verifiedCatalog || parsed.verifiedCatalog.length === 0)) {
      try {
        const remote = await ctx.client.listExerciseTemplates({ maxPages: 2 });
        if (remote.length >= 10) catalog = remote;
      } catch {
        // Use verified static catalog fallback
      }
    }

    const quota = globalViralAiQuotaShield.checkAndConsume({
      userId: session?.hevyUserId ?? ctx?.userId ?? null,
      isAuthenticatedHevyUser: Boolean(session || ctx),
    });

    const serverGeminiKey = quota.allowed ? process.env.GEMINI_API_KEY?.trim() : undefined;

    const result = await generatePhaseRoutineSplit(
      {
        phaseType: parsed.phaseType,
        daysPerWeek: parsed.daysPerWeek,
        sessionCapMinutes: parsed.sessionCapMinutes,
        priorityMuscles: parsed.priorityMuscles,
        userPreferenceNote: parsed.userPreferenceNote,
        verifiedCatalog: catalog,
      },
      {
        apiKey: serverGeminiKey,
        model: process.env.GEMINI_VISION_MODEL?.trim() || undefined,
      }
    );

    return NextResponse.json({
      ok: true,
      quotaNote: quota.allowed ? undefined : quota.reason,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Routine generation failed" },
      { status: 400 }
    );
  }
}

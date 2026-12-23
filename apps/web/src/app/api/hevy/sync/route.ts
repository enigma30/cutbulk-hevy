import { NextResponse } from "next/server";
import { CURATED_HEVY_EXERCISE_CATALOG } from "@cutbulk/hevy-client";
import type { HevyExerciseHistoryEntry, ScaleEntry } from "@cutbulk/shared";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";

export async function POST(req: Request) {
  let body: { devApiKey?: string } = {};
  try {
    body = (await req.json()) as { devApiKey?: string };
  } catch {
    // Empty body valid for OAuth cookie requests
  }

  const { ctx } = await resolveHevyClientFromRequest(req, body.devApiKey);
  if (!ctx) {
    return NextResponse.json(
      { ok: false, error: "Not connected to Hevy. Sign in via Hevy OAuth or provide a dev API key." },
      { status: 401 }
    );
  }

  try {
    const [userInfo, workouts, routines, measurements, remoteTemplates] = await Promise.all([
      ctx.client.getUserInfo().catch(() => ({
        id: ctx.userId,
        username: ctx.username,
        name: ctx.username,
        weight_unit: ctx.weightUnit,
        is_pro: ctx.isPro,
      })),
      ctx.client.listWorkouts({ maxPages: 2, pageSize: 10 }),
      ctx.client.listRoutines({ maxPages: 2 }),
      ctx.client.listBodyMeasurements({ maxPages: 3 }).catch(() => []),
      ctx.client.listExerciseTemplates({ maxPages: 2 }).catch(() => CURATED_HEVY_EXERCISE_CATALOG),
    ]);

    // Pull exercise history for up to 5 primary compound exercise_template_ids present in user's routines/workouts
    const compoundIds = Array.from(
      new Set([
        ...routines.flatMap((r) => r.exercises.slice(0, 2).map((e) => e.exercise_template_id)),
        ...workouts.slice(0, 3).flatMap((w) => w.exercises.slice(0, 2).map((e) => e.exercise_template_id)),
      ])
    ).slice(0, 5);

    const exerciseHistoryById: Record<string, HevyExerciseHistoryEntry[]> = {};
    await Promise.all(
      compoundIds.map(async (tplId) => {
        try {
          exerciseHistoryById[tplId] = await ctx.client.getExerciseHistory(tplId);
        } catch {
          exerciseHistoryById[tplId] = [];
        }
      })
    );

    const scaleEntries: ScaleEntry[] = measurements
      .filter((m) => typeof m.weight_kg === "number" && m.weight_kg > 0)
      .map((m) => ({
        dateKey: m.date,
        weightKg: m.weight_kg!,
        leanMassKg: m.lean_mass_kg ?? undefined,
        fatPercent: m.fat_percent ?? undefined,
        waistCm: m.waist ?? undefined,
        source: "hevy" as const,
        syncedToHevy: true,
      }));

    return NextResponse.json({
      ok: true,
      authMode: ctx.authMode,
      userInfo,
      workouts,
      routines,
      scaleEntries,
      exerciseTemplates:
        remoteTemplates.length > 0 ? remoteTemplates : CURATED_HEVY_EXERCISE_CATALOG,
      exerciseHistoryById,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Hevy sync failed" },
      { status: 502 }
    );
  }
}

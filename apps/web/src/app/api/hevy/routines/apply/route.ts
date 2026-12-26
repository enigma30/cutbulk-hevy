import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { HevyApiError } from "@cutbulk/hevy-client";
import {
  CUTBULK_NAMESPACE,
  RoutineConversionPlanSchema,
  RoutineSnapshotRecordSchema,
  type HevyRoutine,
  type RoutineSnapshotRecord,
} from "@cutbulk/shared";
import { cbStoreGetDoc, cbStorePutDoc } from "@/lib/cbFirestoreStore";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";

const ApplyBodySchema = z.object({
  mode: z.enum(["create_folder", "update_in_place"]).default("update_in_place"),
  folderTitle: z.string().min(1).max(80).default("[CutBulk AI]"),
  reason: RoutineSnapshotRecordSchema.shape.reason.default("cut_conversion"),
  replaceRoutineId: z.string().optional(),
  plans: z.array(RoutineConversionPlanSchema).min(1).max(8),
  devApiKey: z.string().optional(),
});

function mergeRoutineUpdateSafely(
  before: HevyRoutine,
  incoming: RoutineConversionPlanSchemaOutput["hevyWritePayload"]["routine"]
): RoutineConversionPlanSchemaOutput["hevyWritePayload"]["routine"] {
  const mergedExercises = incoming.exercises.map((ex) => {
    const prevEx = before.exercises.find(
      (be) => be.exercise_template_id === ex.exercise_template_id
    );
    // Preserve non-[CutBulk AI] user pinned notes (AGENTS.md Invariant #5)
    const userNotes = (prevEx?.pinned_notes ?? [])
      .filter((n) => !n.content.trim().startsWith("[CutBulk AI]"))
      .map((n) => ({ content: n.content }));
    const cbNotes = (ex.pinned_notes ?? []).filter((n) =>
      n.content.trim().startsWith("[CutBulk AI]")
    );
    const mergedPinnedNotes = [...userNotes, ...cbNotes];

    // Preserve warmup sets & programmed working-set weights
    const prevWarmups = (prevEx?.sets ?? [])
      .filter((s) => s.type === "warmup")
      .map((s) => ({
        type: "warmup" as const,
        weight_kg: s.weight_kg ?? null,
        reps: s.reps ?? null,
        rep_range:
          s.rep_range &&
          typeof s.rep_range.start === "number" &&
          typeof s.rep_range.end === "number"
            ? { start: s.rep_range.start, end: s.rep_range.end }
            : null,
      }));
    const prevWorking = (prevEx?.sets ?? []).filter((s) => s.type !== "warmup");
    const hasIncomingWarmup = ex.sets.some((s) => s.type === "warmup");

    const mergedWorking = ex.sets.map((s, idx) => {
      if (s.type === "warmup") return s;
      const fallbackWeight =
        prevWorking[idx]?.weight_kg ??
        prevWorking[prevWorking.length - 1]?.weight_kg ??
        null;
      return {
        ...s,
        weight_kg: s.weight_kg ?? fallbackWeight,
      };
    });

    return {
      ...ex,
      superset_id: ex.superset_id ?? prevEx?.superset_id ?? null,
      pinned_notes: mergedPinnedNotes,
      sets: hasIncomingWarmup ? mergedWorking : [...prevWarmups, ...mergedWorking],
    };
  });

  return {
    ...incoming,
    notes: incoming.notes ?? before.notes ?? null,
    exercises: mergedExercises,
  };
}

type RoutineConversionPlanSchemaOutput = z.infer<typeof RoutineConversionPlanSchema>;

export async function POST(req: Request) {
  try {
    const parsed = ApplyBodySchema.parse(await req.json());
    const { ctx } = await resolveHevyClientFromRequest(req, parsed.devApiKey);
    if (!ctx) {
      return NextResponse.json(
        { ok: false, error: "Connect Hevy OAuth to sync routines into Hevy." },
        { status: 401 }
      );
    }

    const existingRoutines = await ctx.client.listRoutines({ maxPages: 3 });
    const existingById = new Map<string, HevyRoutine>(existingRoutines.map((r) => [r.id, r]));

    // Free Hevy Account 4-Routine Cap Guard (Pitfall #2):
    const normalizedPlans = parsed.plans.map((p, idx) =>
      idx === 0 && !p.sourceRoutineId && parsed.replaceRoutineId
        ? { ...p, sourceRoutineId: parsed.replaceRoutineId }
        : p
    );

    const canCreateNewFolder =
      ctx.isPro || existingRoutines.length + normalizedPlans.length <= 4;
    const allHaveSourceIds = normalizedPlans.every(
      (p) => p.sourceRoutineId && existingById.has(p.sourceRoutineId)
    );

    const effectiveMode =
      (parsed.mode === "create_folder" && !canCreateNewFolder && allHaveSourceIds) ||
      Boolean(parsed.replaceRoutineId && allHaveSourceIds)
        ? "update_in_place"
        : parsed.mode;

    const { data: prevSnapshots } = await cbStoreGetDoc<RoutineSnapshotRecord[]>(
      CUTBULK_NAMESPACE.collections.routineSnapshots,
      ctx.userId
    );
    const snapshots: RoutineSnapshotRecord[] = [...(prevSnapshots ?? [])];
    const syncedRoutines: HevyRoutine[] = [];
    const createdSnapshots: RoutineSnapshotRecord[] = [];

    if (effectiveMode === "create_folder") {
      if (!ctx.isPro && existingRoutines.length + normalizedPlans.length > 4) {
        return NextResponse.json(
          {
            ok: false,
            code: "ROUTINE_LIMIT_EXCEEDED_403",
            existingRoutines: existingRoutines.map((r) => ({ id: r.id, title: r.title })),
            error: `Free Hevy accounts support up to 4 routines (you have ${existingRoutines.length}). Select an existing routine to replace in-place (with 1-Tap Undo backup).`,
          },
          { status: 403 }
        );
      }

      const existingFolders = await ctx.client.listRoutineFolders().catch(() => []);
      const normalizedFolderTitle = parsed.folderTitle.trim().toLowerCase();
      const matchedFolder = existingFolders.find(
        (f) => f.title.trim().toLowerCase() === normalizedFolderTitle
      );
      const folder = matchedFolder ?? (await ctx.client.createRoutineFolder(parsed.folderTitle));

      for (const plan of normalizedPlans) {
        const created = await ctx.client.createRoutine({
          routine: {
            ...plan.hevyWritePayload.routine,
            folder_id: folder.id,
          },
        });
        syncedRoutines.push(created);
      }
    } else {
      // In-place update with mandatory pre-mutation snapshot backup & non-destructive field preservation!
      for (const plan of normalizedPlans) {
        if (!plan.sourceRoutineId || !existingById.has(plan.sourceRoutineId)) {
          continue;
        }
        const before = existingById.get(plan.sourceRoutineId)!;
        const snap: RoutineSnapshotRecord = {
          snapshotId: `snap_${randomUUID().slice(0, 12)}`,
          userId: ctx.userId,
          createdAt: new Date().toISOString(),
          reason: parsed.reason,
          hevyRoutineId: before.id,
          routineTitle: before.title,
          preMutationRoutine: before,
          diffSummary: plan.exerciseDiffs.map(
            (d) =>
              `${d.exerciseTitle}: ${d.beforeWorkingSets} -> ${d.afterWorkingSets} sets (${d.afterRepRange} reps)`
          ),
        };
        snapshots.unshift(snap);
        createdSnapshots.push(snap);

        const safeMergedRoutine = mergeRoutineUpdateSafely(
          before,
          plan.hevyWritePayload.routine
        );

        const updated = await ctx.client.updateRoutine(before.id, {
          routine: {
            ...safeMergedRoutine,
            folder_id: before.folder_id ?? null,
          },
        });
        syncedRoutines.push(updated);
      }
    }

    if (createdSnapshots.length > 0) {
      await cbStorePutDoc(
        CUTBULK_NAMESPACE.collections.routineSnapshots,
        ctx.userId,
        snapshots.slice(0, 40)
      );
    }

    return NextResponse.json({
      ok: true,
      effectiveMode,
      freeTierAutoFallbackApplied: effectiveMode !== parsed.mode,
      syncedRoutines,
      createdSnapshots,
    });
  } catch (err) {
    const status = err instanceof HevyApiError ? err.status : 400;
    return NextResponse.json(
      {
        ok: false,
        code: err instanceof HevyApiError ? err.code : undefined,
        error: err instanceof Error ? err.message : "Failed to apply routines to Hevy",
      },
      { status }
    );
  }
}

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
  plans: z.array(RoutineConversionPlanSchema).min(1).max(8),
  devApiKey: z.string().optional(),
});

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
    const canCreateNewFolder =
      ctx.isPro || existingRoutines.length + parsed.plans.length <= 4;
    const allHaveSourceIds = parsed.plans.every(
      (p) => p.sourceRoutineId && existingById.has(p.sourceRoutineId)
    );

    const effectiveMode =
      parsed.mode === "create_folder" && !canCreateNewFolder && allHaveSourceIds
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
      if (!ctx.isPro && existingRoutines.length + parsed.plans.length > 4) {
        return NextResponse.json(
          {
            ok: false,
            code: "ROUTINE_LIMIT_EXCEEDED_403",
            error: `Free Hevy accounts support up to 4 routines (you currently have ${existingRoutines.length}). Switch to 'Update Existing Routines in Place' (with 1-Tap Undo Snapshot) or select fewer days.`,
          },
          { status: 403 }
        );
      }

      const folder = await ctx.client.createRoutineFolder(parsed.folderTitle);
      for (const plan of parsed.plans) {
        const created = await ctx.client.createRoutine({
          routine: {
            ...plan.hevyWritePayload.routine,
            folder_id: folder.id,
          },
        });
        syncedRoutines.push(created);
      }
    } else {
      // In-place update with mandatory pre-mutation snapshot backup!
      for (const plan of parsed.plans) {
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

        const updated = await ctx.client.updateRoutine(before.id, {
          routine: {
            ...plan.hevyWritePayload.routine,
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

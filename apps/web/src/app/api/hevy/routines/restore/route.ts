import { NextResponse } from "next/server";
import { z } from "zod";
import {
  CUTBULK_NAMESPACE,
  type HevyRoutine,
  type HevyRoutineWritePayload,
  type RoutineSnapshotRecord,
} from "@cutbulk/shared";
import { cbStoreGetDoc, cbStorePutDoc } from "@/lib/cbFirestoreStore";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";

const RestoreBodySchema = z.object({
  snapshotId: z.string(),
  preMutationRoutine: z.any().optional(),
  devApiKey: z.string().optional(),
});

function routineToWritePayload(routine: HevyRoutine): HevyRoutineWritePayload {
  return {
    routine: {
      title: routine.title,
      folder_id: routine.folder_id ?? null,
      notes: routine.notes ?? undefined,
      exercises: routine.exercises.map((ex) => ({
        exercise_template_id: ex.exercise_template_id,
        superset_id: ex.superset_id ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        pinned_notes: (ex.pinned_notes ?? [])
          .filter((n) => n.content.trim().length > 0)
          .map((n) => ({ content: n.content })),
        sets: ex.sets.map((s) => ({
          type: s.type,
          weight_kg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          distance_meters: s.distance_meters ? Math.round(s.distance_meters) : null,
          duration_seconds: s.duration_seconds ? Math.round(s.duration_seconds) : null,
          custom_metric: s.custom_metric ?? null,
          rep_range:
            s.rep_range && s.rep_range.start != null && s.rep_range.end != null
              ? { start: Math.round(s.rep_range.start), end: Math.round(s.rep_range.end) }
              : null,
        })),
      })),
    },
  };
}

export async function POST(req: Request) {
  try {
    const parsed = RestoreBodySchema.parse(await req.json());
    const { ctx } = await resolveHevyClientFromRequest(req, parsed.devApiKey);
    if (!ctx) {
      return NextResponse.json(
        { ok: false, error: "Connect Hevy OAuth to restore a snapshot in Hevy." },
        { status: 401 }
      );
    }

    const { data: storedList } = await cbStoreGetDoc<RoutineSnapshotRecord[]>(
      CUTBULK_NAMESPACE.collections.routineSnapshots,
      ctx.userId
    );
    const list = storedList ?? [];
    const target = list.find((s) => s.snapshotId === parsed.snapshotId);
    const routineToRestore: HevyRoutine | undefined =
      target?.preMutationRoutine ?? parsed.preMutationRoutine;

    if (!routineToRestore?.id) {
      return NextResponse.json(
        { ok: false, error: "Routine snapshot not found." },
        { status: 404 }
      );
    }

    const restored = await ctx.client.updateRoutine(
      routineToRestore.id,
      routineToWritePayload(routineToRestore)
    );

    if (target) {
      target.restoredAt = new Date().toISOString();
      await cbStorePutDoc(CUTBULK_NAMESPACE.collections.routineSnapshots, ctx.userId, list);
    }

    return NextResponse.json({
      ok: true,
      restoredRoutine: restored,
      snapshotId: parsed.snapshotId,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Snapshot restore failed" },
      { status: 400 }
    );
  }
}

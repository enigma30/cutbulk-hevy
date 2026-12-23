import type {
  CutShieldDecision,
  HevyExerciseNoteInput,
  HevyExerciseTemplate,
  HevyMuscleGroup,
  HevyRoutine,
  HevyRoutineExercise,
  HevyRoutineSet,
  HevyRoutineWriteExercise,
  HevyRoutineWriteSet,
  MuscleVolumeAuditItem,
  PhaseConfig,
  PhaseType,
  RoutineConversionPlan,
  RoutineExerciseDiff,
} from "@cutbulk/shared";
import { inferExercisePrimaryMuscle } from "./fuelAllocator";
import type { NextSessionExerciseSwap } from "./strengthDiagnostics";

interface MuscleBucketDefinition {
  bucketName: string;
  muscles: HevyMuscleGroup[];
  cutMin: number;
  cutMax: number;
  bulkMin: number;
  bulkMax: number;
  recompMin: number;
  recompMax: number;
}

const MUSCLE_BUCKETS: MuscleBucketDefinition[] = [
  {
    bucketName: "Chest",
    muscles: ["chest"],
    cutMin: 8,
    cutMax: 12,
    bulkMin: 12,
    bulkMax: 16,
    recompMin: 10,
    recompMax: 14,
  },
  {
    bucketName: "Back",
    muscles: ["lats", "upper_back", "traps", "lower_back"],
    cutMin: 8,
    cutMax: 12,
    bulkMin: 12,
    bulkMax: 16,
    recompMin: 10,
    recompMax: 14,
  },
  {
    bucketName: "Quads",
    muscles: ["quadriceps", "full_body"],
    cutMin: 8,
    cutMax: 12,
    bulkMin: 12,
    bulkMax: 16,
    recompMin: 10,
    recompMax: 14,
  },
  {
    bucketName: "Hamstrings & Glutes",
    muscles: ["hamstrings", "glutes", "abductors", "adductors"],
    cutMin: 8,
    cutMax: 11,
    bulkMin: 12,
    bulkMax: 15,
    recompMin: 9,
    recompMax: 13,
  },
  {
    bucketName: "Shoulders",
    muscles: ["shoulders"],
    cutMin: 8,
    cutMax: 11,
    bulkMin: 12,
    bulkMax: 15,
    recompMin: 9,
    recompMax: 13,
  },
  {
    bucketName: "Biceps",
    muscles: ["biceps", "forearms"],
    cutMin: 6,
    cutMax: 9,
    bulkMin: 10,
    bulkMax: 14,
    recompMin: 8,
    recompMax: 11,
  },
  {
    bucketName: "Triceps",
    muscles: ["triceps"],
    cutMin: 6,
    cutMax: 9,
    bulkMin: 10,
    bulkMax: 14,
    recompMin: 8,
    recompMax: 11,
  },
  {
    bucketName: "Calves & Core",
    muscles: ["calves", "abdominals"],
    cutMin: 6,
    cutMax: 9,
    bulkMin: 10,
    bulkMax: 14,
    recompMin: 6,
    recompMax: 11,
  },
];

function findBucketForMuscle(muscle: HevyMuscleGroup): MuscleBucketDefinition | undefined {
  return MUSCLE_BUCKETS.find((b) => b.muscles.includes(muscle));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getBucketBoundsForPhase(
  bucket: MuscleBucketDefinition,
  phaseType: PhaseType,
  isPriority: boolean
): { minSets: number; maxSets: number } {
  if (phaseType === "cut") {
    return { minSets: bucket.cutMin, maxSets: bucket.cutMax };
  }
  if (phaseType === "lean_bulk") {
    const priorityBonus = isPriority ? 2 : 0;
    return {
      minSets: bucket.bulkMin + (isPriority ? 1 : 0),
      maxSets: bucket.bulkMax + priorityBonus,
    };
  }
  return { minSets: bucket.recompMin, maxSets: bucket.recompMax };
}

function isBucketPriority(
  bucket: MuscleBucketDefinition,
  priorityMuscles: HevyMuscleGroup[]
): boolean {
  return priorityMuscles.some((pm) => bucket.muscles.includes(pm));
}

/**
 * Classifies whether a routine exercise is a multi-joint compound vs. single-joint isolation.
 */
export function isCompoundMovement(
  primaryMuscle: HevyMuscleGroup,
  exerciseTitle: string,
  template?: HevyExerciseTemplate
): boolean {
  const t = exerciseTitle.toLowerCase();
  if (
    /fly|pec deck|lateral raise|front raise|rear delt|band pull|curl|pushdown|skullcrusher|triceps extension|overhead triceps|leg extension|leg curl|calf|crunch|plank|rollout|abduction|adduction|kickback|shrug|wrist|neck/.test(
      t
    )
  ) {
    return false;
  }
  if (
    /squat|deadlift|rdl|romanian|bench|press|row|pull-up|pull up|chin-up|chin up|pulldown|dip|lunge|hip thrust|clean|thruster/.test(
      t
    )
  ) {
    return true;
  }
  if (
    primaryMuscle === "biceps" ||
    primaryMuscle === "triceps" ||
    primaryMuscle === "calves" ||
    primaryMuscle === "abdominals" ||
    primaryMuscle === "forearms" ||
    primaryMuscle === "abductors" ||
    primaryMuscle === "adductors"
  ) {
    return false;
  }
  if (template?.equipment === "barbell") return true;
  return (
    primaryMuscle === "chest" ||
    primaryMuscle === "lats" ||
    primaryMuscle === "upper_back" ||
    primaryMuscle === "quadriceps" ||
    primaryMuscle === "hamstrings" ||
    primaryMuscle === "glutes" ||
    primaryMuscle === "lower_back" ||
    primaryMuscle === "full_body"
  );
}

function formatRepRangeFromSets(workingSets: HevyRoutineSet[]): string {
  for (const s of workingSets) {
    if (s.rep_range && s.rep_range.start !== null && s.rep_range.end !== null) {
      return `${s.rep_range.start}-${s.rep_range.end}`;
    }
  }
  const repsList = workingSets
    .map((s) => s.reps)
    .filter((r): r is number => typeof r === "number" && r > 0);
  if (repsList.length > 0) {
    const minR = Math.min(...repsList);
    const maxR = Math.max(...repsList);
    return minR === maxR ? `${minR}` : `${minR}-${maxR}`;
  }
  return "8-10";
}

function toWriteSet(
  source: HevyRoutineSet,
  repRangeOverride?: { start: number; end: number } | null
): HevyRoutineWriteSet {
  const rr =
    repRangeOverride !== undefined
      ? repRangeOverride
      : source.rep_range && source.rep_range.start !== null && source.rep_range.end !== null
        ? {
            start: Math.round(source.rep_range.start),
            end: Math.round(source.rep_range.end),
          }
        : null;

  let reps = source.reps !== undefined && source.reps !== null ? Math.round(source.reps) : null;
  if (rr && source.type !== "warmup") {
    reps = reps !== null ? Math.min(rr.end, Math.max(rr.start, reps)) : rr.end;
  }

  return {
    type: source.type ?? "normal",
    weight_kg: source.weight_kg ?? null,
    reps,
    distance_meters:
      source.distance_meters !== undefined && source.distance_meters !== null
        ? Math.round(source.distance_meters)
        : null,
    duration_seconds:
      source.duration_seconds !== undefined && source.duration_seconds !== null
        ? Math.round(source.duration_seconds)
        : null,
    custom_metric: source.custom_metric ?? null,
    rep_range: rr,
  };
}

function buildPreservedPinnedNotes(
  exercise: HevyRoutineExercise,
  coachingNote: string
): HevyExerciseNoteInput[] {
  const userNotes: HevyExerciseNoteInput[] = [];
  for (const note of exercise.pinned_notes ?? []) {
    const trimmed = note.content.trim();
    if (!trimmed || trimmed.startsWith("[CutBulk AI")) continue;
    userNotes.push({ content: note.content });
  }

  // Also migrate any legacy non-CutBulk string `notes` if not already duplicated in pinned_notes
  if (exercise.notes) {
    const legacy = exercise.notes.trim();
    if (
      legacy &&
      !legacy.startsWith("[CutBulk AI") &&
      !userNotes.some((n) => n.content.trim() === legacy)
    ) {
      userNotes.push({ content: legacy });
    }
  }

  if (coachingNote.trim()) {
    userNotes.push({ content: coachingNote });
  }
  return userNotes;
}

function estimateRoutineDurationMinutes(exercises: HevyRoutineWriteExercise[]): number {
  let totalSeconds = 0;
  for (const ex of exercises) {
    const restSec = ex.rest_seconds ?? 90;
    for (const s of ex.sets) {
      const setRest = s.type === "warmup" ? Math.min(60, restSec) : restSec;
      totalSeconds += 35 + setRest;
    }
  }
  return Math.max(15, Math.round(totalSeconds / 60));
}

/**
 * Audits weekly direct working sets per muscle bucket across the user's routines
 * against Cut MEV / Lean Bulk MAV / Recomp landmarks.
 */
export function auditWeeklyMuscleVolume(
  routines: HevyRoutine[],
  phaseConfig: PhaseConfig,
  templatesById?: Record<string, HevyExerciseTemplate>
): MuscleVolumeAuditItem[] {
  const directSetsByBucket = new Map<string, number>();
  for (const bucket of MUSCLE_BUCKETS) {
    directSetsByBucket.set(bucket.bucketName, 0);
  }

  for (const routine of routines) {
    for (const ex of routine.exercises) {
      const primary = inferExercisePrimaryMuscle(ex.exercise_template_id, ex.title, templatesById);
      const bucket = findBucketForMuscle(primary);
      if (!bucket) continue;
      const workingCount = ex.sets.filter((s) => s.type !== "warmup").length;
      directSetsByBucket.set(
        bucket.bucketName,
        (directSetsByBucket.get(bucket.bucketName) ?? 0) + workingCount
      );
    }
  }

  return MUSCLE_BUCKETS.map((bucket) => {
    const isPriority = isBucketPriority(bucket, phaseConfig.priorityMuscles);
    const { minSets, maxSets } = getBucketBoundsForPhase(
      bucket,
      phaseConfig.phaseType,
      isPriority
    );
    const weeklyDirectSets = directSetsByBucket.get(bucket.bucketName) ?? 0;

    let status: MuscleVolumeAuditItem["status"] = "optimal";
    if (weeklyDirectSets < minSets) {
      status = "under_mev";
    } else if (weeklyDirectSets > maxSets) {
      status = "over_mrv_risk";
    }

    return {
      muscleBucket: bucket.bucketName,
      weeklyDirectSets,
      optimalMinSets: minSets,
      optimalMaxSets: maxSets,
      isPriority,
      status,
    };
  });
}

interface PlannedExerciseDraft {
  routineIndex: number;
  exerciseIndex: number;
  sourceExercise: HevyRoutineExercise;
  exerciseTitle: string;
  primaryMuscle: HevyMuscleGroup;
  bucket: MuscleBucketDefinition | undefined;
  isCompound: boolean;
  isPrimaryCompoundInSession: boolean;
  isPriority: boolean;
  warmupSets: HevyRoutineSet[];
  workingSets: HevyRoutineSet[];
  beforeWorkingSets: number;
  afterWorkingSets: number;
  repRange: { start: number; end: number };
  restSeconds: number;
  changeReason: string;
  coachingNote: string;
}

/**
 * Converts existing Hevy routines for a target phase (`cut`, `lean_bulk`, or `recomp`):
 * - Preserves 100% of `warmup` sets and existing non-`[CutBulk AI` user `pinned_notes`.
 * - Appends `[CutBulk AI · ...]` coaching `pinned_note`.
 * - Enforces weekly muscle-group volume bands (`8-12` Cut MEV vs. `12-16+` Lean Bulk MAV).
 */
export function convertRoutinesForPhase(params: {
  routines: HevyRoutine[];
  targetPhase: PhaseType;
  phaseConfig: PhaseConfig;
  templatesById?: Record<string, HevyExerciseTemplate>;
  folderId?: number | null;
}): RoutineConversionPlan[] {
  const { routines, targetPhase, phaseConfig, templatesById, folderId } = params;

  const drafts: PlannedExerciseDraft[] = [];

  for (let rIdx = 0; rIdx < routines.length; rIdx += 1) {
    const routine = routines[rIdx];
    const seenCompoundBucketInSession = new Set<string>();

    for (let eIdx = 0; eIdx < routine.exercises.length; eIdx += 1) {
      const ex = routine.exercises[eIdx];
      const template = templatesById?.[ex.exercise_template_id];
      const exerciseTitle = ex.title ?? template?.title ?? ex.exercise_template_id;
      const primaryMuscle = inferExercisePrimaryMuscle(
        ex.exercise_template_id,
        exerciseTitle,
        templatesById
      );
      const bucket = findBucketForMuscle(primaryMuscle);
      const compound = isCompoundMovement(primaryMuscle, exerciseTitle, template);
      const bucketKey = bucket?.bucketName ?? primaryMuscle;
      const isPrimaryCompoundInSession = compound && !seenCompoundBucketInSession.has(bucketKey);
      if (compound) {
        seenCompoundBucketInSession.add(bucketKey);
      }

      const isPriority = bucket
        ? isBucketPriority(bucket, phaseConfig.priorityMuscles)
        : phaseConfig.priorityMuscles.includes(primaryMuscle);

      const warmupSets = ex.sets.filter((s) => s.type === "warmup");
      const workingSets = ex.sets.filter((s) => s.type !== "warmup");
      const beforeWorkingSets = workingSets.length;

      let afterWorkingSets = beforeWorkingSets;
      let repRange = { start: 8, end: 10 };
      let restSeconds = ex.rest_seconds ?? (compound ? 150 : 90);
      let changeReason = "Aligned prescription with phase landmarks.";
      let coachingNote = "";

      if (targetPhase === "cut") {
        if (compound) {
          afterWorkingSets = isPrimaryCompoundInSession
            ? Math.min(beforeWorkingSets, 3)
            : Math.min(beforeWorkingSets, beforeWorkingSets >= 4 ? 2 : Math.min(beforeWorkingSets, 2));
          if (beforeWorkingSets >= 2) {
            afterWorkingSets = Math.max(2, afterWorkingSets);
          }
          repRange = isPrimaryCompoundInSession ? { start: 5, end: 8 } : { start: 6, end: 8 };
          restSeconds = Math.min(180, Math.max(ex.rest_seconds ?? 0, isPrimaryCompoundInSession ? 180 : 150));
          coachingNote =
            "[CutBulk AI · Cut] Keep heavy top-set load on the bar at 1-2 RIR; volume trimmed and rest extended to protect strength in a deficit.";
          changeReason =
            afterWorkingSets < beforeWorkingSets
              ? `Trimmed ${beforeWorkingSets} -> ${afterWorkingSets} working sets and locked ${restSeconds}s rest for deficit strength retention.`
              : `Maintained ${afterWorkingSets} heavy tension sets (${repRange.start}-${repRange.end} reps, ${restSeconds}s rest).`;
        } else {
          afterWorkingSets = beforeWorkingSets >= 2 ? 2 : Math.max(1, beforeWorkingSets);
          repRange = { start: 8, end: 12 };
          restSeconds = 90;
          coachingNote =
            "[CutBulk AI · Cut] Execute 2 controlled sets near 1 RIR; junk isolation sets removed to save systemic recovery.";
          changeReason =
            afterWorkingSets < beforeWorkingSets
              ? `Trimmed isolation volume ${beforeWorkingSets} -> ${afterWorkingSets} sets to shed non-essential deficit fatigue.`
              : `Kept ${afterWorkingSets} efficient MEV isolation sets (${repRange.start}-${repRange.end} reps).`;
        }
      } else if (targetPhase === "lean_bulk") {
        if (compound) {
          const baseBulkSets = Math.max(3, Math.min(beforeWorkingSets, 4));
          afterWorkingSets = isPriority
            ? Math.min(4, Math.max(baseBulkSets, beforeWorkingSets + (beforeWorkingSets < 4 ? 1 : 0)))
            : baseBulkSets;
          repRange = { start: 6, end: 10 };
          restSeconds = clamp(ex.rest_seconds ?? 150, 150, 180);
          coachingNote = isPriority
            ? "[CutBulk AI · Lean Bulk] Priority muscle hypertrophy target: hit 10 reps on Set 1 at 1-2 RIR before adding +2.5 kg."
            : "[CutBulk AI · Lean Bulk] Drive progressive overload across 6-10 hypertrophy reps with full 150s recovery.";
          changeReason =
            afterWorkingSets > beforeWorkingSets
              ? `Added +${afterWorkingSets - beforeWorkingSets} hypertrophy set${
                  isPriority ? " (priority muscle)" : ""
                } to channel surplus recovery.`
              : `Set ${afterWorkingSets} hypertrophy compound sets (${repRange.start}-${repRange.end} reps).`;
        } else {
          afterWorkingSets = isPriority
            ? Math.min(4, Math.max(3, beforeWorkingSets + (beforeWorkingSets < 3 ? 1 : 0)))
            : clamp(Math.max(beforeWorkingSets, 3), 2, 3);
          repRange = { start: 10, end: 15 };
          restSeconds = 90;
          coachingNote =
            "[CutBulk AI · Lean Bulk] Push controlled 10-15 rep metabolic hypertrophy sets to 1 RIR.";
          changeReason =
            afterWorkingSets !== beforeWorkingSets
              ? `Adjusted isolation volume ${beforeWorkingSets} -> ${afterWorkingSets} sets for Lean Bulk MAV.`
              : `Aligned ${afterWorkingSets} sets into 10-15 rep hypertrophy zone.`;
        }
      } else {
        // recomp
        if (compound) {
          afterWorkingSets = isPriority ? Math.min(4, Math.max(3, beforeWorkingSets)) : 3;
          if (beforeWorkingSets === 0) afterWorkingSets = 2;
          repRange = { start: 6, end: 10 };
          restSeconds = 150;
          coachingNote =
            "[CutBulk AI · Recomp] Progress reps cleanly at 1-2 RIR while holding steady weekly bodyweight.";
          changeReason = `Balanced at ${afterWorkingSets} compound sets (6-10 reps, 150s rest) for recomposition.`;
        } else {
          afterWorkingSets = clamp(beforeWorkingSets || 2, 2, 3);
          repRange = { start: 10, end: 12 };
          restSeconds = 90;
          coachingNote =
            "[CutBulk AI · Recomp] Crisp 10-12 rep execution at 1-2 RIR without joint or systemic spillover.";
          changeReason = `Balanced at ${afterWorkingSets} accessory sets (10-12 reps) for recomposition.`;
        }
      }

      drafts.push({
        routineIndex: rIdx,
        exerciseIndex: eIdx,
        sourceExercise: ex,
        exerciseTitle,
        primaryMuscle,
        bucket,
        isCompound: compound,
        isPrimaryCompoundInSession,
        isPriority,
        warmupSets,
        workingSets,
        beforeWorkingSets,
        afterWorkingSets,
        repRange,
        restSeconds,
        changeReason,
        coachingNote,
      });
    }
  }

  // Weekly Volume Ceiling Guard on Cut: ensure no muscle bucket stays above Cut optimalMaxSets (when >=2 floor allows)
  if (targetPhase === "cut") {
    for (const bucket of MUSCLE_BUCKETS) {
      const bucketDrafts = drafts.filter((d) => d.bucket?.bucketName === bucket.bucketName);
      let weeklySets = bucketDrafts.reduce((acc, d) => acc + d.afterWorkingSets, 0);

      // Prefer trimming isolations and secondary compounds before primary compounds, never below 2 sets
      const trimOrder = [...bucketDrafts].sort((a, b) => {
        const rankA = a.isCompound ? (a.isPrimaryCompoundInSession ? 2 : 1) : 0;
        const rankB = b.isCompound ? (b.isPrimaryCompoundInSession ? 2 : 1) : 0;
        return rankA - rankB;
      });

      let progressed = true;
      while (weeklySets > bucket.cutMax && progressed) {
        progressed = false;
        for (const candidate of trimOrder) {
          if (weeklySets <= bucket.cutMax) break;
          if (candidate.afterWorkingSets > 2) {
            candidate.afterWorkingSets -= 1;
            weeklySets -= 1;
            candidate.changeReason = `Trimmed ${candidate.beforeWorkingSets} -> ${candidate.afterWorkingSets} working sets so weekly ${bucket.bucketName} volume lands inside Cut MEV (${bucket.cutMin}-${bucket.cutMax} sets/wk).`;
            progressed = true;
          }
        }
      }
    }
  }

  // Weekly Volume Ceiling Guard on Lean Bulk: prevent exceeding Bulk maxSets
  if (targetPhase === "lean_bulk") {
    for (const bucket of MUSCLE_BUCKETS) {
      const bucketDrafts = drafts.filter((d) => d.bucket?.bucketName === bucket.bucketName);
      if (!bucketDrafts.length) continue;
      const isPrio = isBucketPriority(bucket, phaseConfig.priorityMuscles);
      const { maxSets } = getBucketBoundsForPhase(bucket, "lean_bulk", isPrio);
      let weeklySets = bucketDrafts.reduce((acc, d) => acc + d.afterWorkingSets, 0);

      let progressed = true;
      while (weeklySets > maxSets && progressed) {
        progressed = false;
        for (let i = bucketDrafts.length - 1; i >= 0; i -= 1) {
          if (weeklySets <= maxSets) break;
          const d = bucketDrafts[i];
          if (!d.isCompound && d.afterWorkingSets > 2) {
            d.afterWorkingSets -= 1;
            weeklySets -= 1;
            progressed = true;
          } else if (d.isCompound && d.afterWorkingSets > 3) {
            d.afterWorkingSets -= 1;
            weeklySets -= 1;
            progressed = true;
          }
        }
      }
    }
  }

  const phaseTag =
    targetPhase === "cut" ? "Cut" : targetPhase === "lean_bulk" ? "Lean Bulk" : "Recomp";

  // Assemble RoutineConversionPlan per routine
  return routines.map((routine, rIdx) => {
    const routineDrafts = drafts
      .filter((d) => d.routineIndex === rIdx)
      .sort((a, b) => a.exerciseIndex - b.exerciseIndex);

    const exerciseDiffs: RoutineExerciseDiff[] = [];
    const writeExercises: HevyRoutineWriteExercise[] = [];

    for (const d of routineDrafts) {
      const beforeRepRange = formatRepRangeFromSets(d.workingSets);
      const afterRepRange = `${d.repRange.start}-${d.repRange.end}`;

      const preservedWarmups = d.warmupSets.map((ws) => toWriteSet(ws));
      const newWorkingSets: HevyRoutineWriteSet[] = [];
      const fallbackTemplateSet: HevyRoutineSet =
        d.workingSets[d.workingSets.length - 1] ?? {
          type: "normal",
          weight_kg: null,
          reps: d.repRange.end,
          rep_range: d.repRange,
        };

      for (let i = 0; i < d.afterWorkingSets; i += 1) {
        const sourceSet = d.workingSets[i] ?? {
          ...fallbackTemplateSet,
          type: "normal" as const,
        };
        newWorkingSets.push(toWriteSet(sourceSet, d.repRange));
      }

      const pinnedNotes = buildPreservedPinnedNotes(d.sourceExercise, d.coachingNote);

      writeExercises.push({
        exercise_template_id: d.sourceExercise.exercise_template_id,
        superset_id: d.sourceExercise.superset_id ?? null,
        rest_seconds: d.restSeconds,
        pinned_notes: pinnedNotes,
        sets: [...preservedWarmups, ...newWorkingSets],
      });

      exerciseDiffs.push({
        exerciseTemplateId: d.sourceExercise.exercise_template_id,
        exerciseTitle: d.exerciseTitle,
        primaryMuscle: d.primaryMuscle,
        beforeWorkingSets: d.beforeWorkingSets,
        afterWorkingSets: d.afterWorkingSets,
        warmupSetsPreserved: preservedWarmups.length,
        beforeRepRange,
        afterRepRange,
        restSeconds: d.restSeconds,
        coachingNote: d.coachingNote,
        changeReason: d.changeReason,
      });
    }

    const cleanBaseTitle = routine.title.replace(/\s*\[(Cut|Lean Bulk|Recomp)\]$/i, "").trim();
    const title = `${cleanBaseTitle} [${phaseTag}]`;
    const estimatedDurationMinutes = estimateRoutineDurationMinutes(writeExercises);

    return {
      sourceRoutineId: routine.id,
      title,
      targetPhase,
      estimatedDurationMinutes,
      exerciseDiffs,
      hevyWritePayload: {
        routine: {
          title,
          folder_id: folderId !== undefined ? folderId : routine.folder_id ?? null,
          notes: routine.notes ?? null,
          exercises: writeExercises,
        },
      },
    };
  });
}

/**
 * Applies a targeted `CutShieldDecision` (or `BulkGovernor` `+1` set unlock) to a single Hevy routine,
 * returning a ready-to-sync `RoutineConversionPlan` or `null` if no exercises in this routine are affected.
 */
export function applyCutShieldTrimToRoutine(
  routine: HevyRoutine,
  decision: CutShieldDecision
): RoutineConversionPlan | null {
  if (
    decision.recommendedRoutineAction === "none" ||
    decision.affectedExercises.length === 0
  ) {
    return null;
  }

  // Match affected exercises targeting this routine (or matching template ID when routineId omitted)
  const relevantAffected = decision.affectedExercises.filter(
    (a) => !a.routineId || a.routineId === routine.id
  );
  const affectedMap = new Map(relevantAffected.map((a) => [a.exerciseTemplateId, a]));
  if (affectedMap.size === 0) {
    return null;
  }

  let mutatedCount = 0;
  const exerciseDiffs: RoutineExerciseDiff[] = [];
  const writeExercises: HevyRoutineWriteExercise[] = [];

  for (const ex of routine.exercises) {
    const warmupSets = ex.sets.filter((s) => s.type === "warmup");
    const workingSets = ex.sets.filter((s) => s.type !== "warmup");
    const beforeWorkingSets = workingSets.length;
    const beforeRepRange = formatRepRangeFromSets(workingSets);
    const exerciseTitle = ex.title ?? ex.exercise_template_id;
    const primaryMuscle = inferExercisePrimaryMuscle(ex.exercise_template_id, exerciseTitle);
    const restSeconds = ex.rest_seconds ?? 150;

    const targetChange = affectedMap.get(ex.exercise_template_id);
    if (!targetChange) {
      writeExercises.push({
        exercise_template_id: ex.exercise_template_id,
        superset_id: ex.superset_id ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        pinned_notes: (ex.pinned_notes ?? []).map((n) => ({ content: n.content })),
        sets: ex.sets.map((s) => toWriteSet(s)),
      });
      exerciseDiffs.push({
        exerciseTemplateId: ex.exercise_template_id,
        exerciseTitle,
        primaryMuscle,
        beforeWorkingSets,
        afterWorkingSets: beforeWorkingSets,
        warmupSetsPreserved: warmupSets.length,
        beforeRepRange,
        afterRepRange: beforeRepRange,
        restSeconds,
        coachingNote: "",
        changeReason: "Unchanged",
      });
      continue;
    }

    const desiredSets =
      decision.recommendedRoutineAction === "trim_late_set"
        ? Math.max(2, Math.min(beforeWorkingSets - 1, targetChange.toWorkingSets))
        : Math.min(5, Math.max(beforeWorkingSets + 1, targetChange.toWorkingSets));

    if (desiredSets === beforeWorkingSets || beforeWorkingSets < 2) {
      writeExercises.push({
        exercise_template_id: ex.exercise_template_id,
        superset_id: ex.superset_id ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        pinned_notes: (ex.pinned_notes ?? []).map((n) => ({ content: n.content })),
        sets: ex.sets.map((s) => toWriteSet(s)),
      });
      exerciseDiffs.push({
        exerciseTemplateId: ex.exercise_template_id,
        exerciseTitle,
        primaryMuscle,
        beforeWorkingSets,
        afterWorkingSets: beforeWorkingSets,
        warmupSetsPreserved: warmupSets.length,
        beforeRepRange,
        afterRepRange: beforeRepRange,
        restSeconds,
        coachingNote: "",
        changeReason: "Already at minimum 2 working sets floor.",
      });
      continue;
    }

    mutatedCount += 1;
    const preservedWarmups = warmupSets.map((ws) => toWriteSet(ws));
    const fallbackSet = workingSets[workingSets.length - 1];
    const updatedWorkingSets: HevyRoutineWriteSet[] = [];
    for (let i = 0; i < desiredSets; i += 1) {
      const src = workingSets[i] ?? { ...fallbackSet, type: "normal" as const };
      updatedWorkingSets.push(toWriteSet(src));
    }

    const coachingNote =
      decision.recommendedRoutineAction === "trim_late_set"
        ? "[CutBulk AI · Cut Shield] Trimmed final fatiguing set to protect top-set load and arrest rep drop-off."
        : "[CutBulk AI · Bulk Governor] Unlocked +1 hypertrophy working set on priority muscle.";
    const pinnedNotes = buildPreservedPinnedNotes(ex, coachingNote);
    const updatedRest =
      decision.recommendedRoutineAction === "trim_late_set"
        ? Math.max(restSeconds, 150)
        : restSeconds;

    writeExercises.push({
      exercise_template_id: ex.exercise_template_id,
      superset_id: ex.superset_id ?? null,
      rest_seconds: updatedRest,
      pinned_notes: pinnedNotes,
      sets: [...preservedWarmups, ...updatedWorkingSets],
    });

    exerciseDiffs.push({
      exerciseTemplateId: ex.exercise_template_id,
      exerciseTitle,
      primaryMuscle,
      beforeWorkingSets,
      afterWorkingSets: desiredSets,
      warmupSetsPreserved: preservedWarmups.length,
      beforeRepRange,
      afterRepRange: beforeRepRange,
      restSeconds: updatedRest,
      coachingNote,
      changeReason: targetChange.reason,
    });
  }

  if (mutatedCount === 0) {
    return null;
  }

  return {
    sourceRoutineId: routine.id,
    title: routine.title,
    targetPhase: decision.phaseType,
    estimatedDurationMinutes: estimateRoutineDurationMinutes(writeExercises),
    exerciseDiffs,
    hevyWritePayload: {
      routine: {
        title: routine.title,
        folder_id: routine.folder_id ?? null,
        notes: routine.notes ?? null,
        exercises: writeExercises,
      },
    },
  };
}

/**
 * Applies a recommended next-session exercise swap (or accessory addition on Lean Bulk)
 * to a routine to maintain mechanical stimulus while managing fatigue and muscle retention.
 */
export function applyExerciseSwapToRoutine(params: {
  routine: HevyRoutine;
  swap: NextSessionExerciseSwap;
  targetPhase: PhaseType;
}): RoutineConversionPlan {
  const { routine, swap, targetPhase } = params;
  const exerciseDiffs: RoutineExerciseDiff[] = [];
  const writeExercises: HevyRoutineWriteExercise[] = [];
  let swapped = false;

  for (const ex of routine.exercises) {
    const warmupSets = ex.sets.filter((s) => s.type === "warmup");
    const workingSets = ex.sets.filter((s) => s.type !== "warmup");
    const beforeWorkingSets = workingSets.length;
    const beforeRepRange = formatRepRangeFromSets(workingSets);
    const exerciseTitle = ex.title ?? ex.exercise_template_id;
    const primaryMuscle = inferExercisePrimaryMuscle(ex.exercise_template_id, exerciseTitle);

    if (
      !swapped &&
      ex.exercise_template_id === swap.fromTemplateId &&
      swap.fromTitle !== "Optional Priority Accessory Addition"
    ) {
      swapped = true;
      const newSets: HevyRoutineWriteSet[] = [];
      for (const ws of warmupSets) {
        newSets.push(toWriteSet(ws));
      }
      const refWeight = workingSets[0]?.weight_kg ? Math.round(workingSets[0].weight_kg * 0.85) : null;
      for (let i = 0; i < swap.recommendedWorkingSets; i += 1) {
        newSets.push({
          type: "normal",
          weight_kg: refWeight,
          reps: swap.recommendedRepRange.end,
          distance_meters: null,
          duration_seconds: null,
          custom_metric: null,
          rep_range: swap.recommendedRepRange,
        });
      }
      const note = `[CutBulk · Muscle Retention Swap] Replaced ${swap.fromTitle} with ${swap.toTitle}: ${swap.rationale}`;
      writeExercises.push({
        exercise_template_id: swap.toTemplateId,
        superset_id: ex.superset_id ?? null,
        rest_seconds: swap.recommendedRestSeconds,
        pinned_notes: [{ content: note }],
        sets: newSets,
      });
      exerciseDiffs.push({
        exerciseTemplateId: swap.toTemplateId,
        exerciseTitle: `${swap.fromTitle} → ${swap.toTitle}`,
        primaryMuscle: swap.primaryMuscle,
        beforeWorkingSets,
        afterWorkingSets: swap.recommendedWorkingSets,
        warmupSetsPreserved: warmupSets.length,
        beforeRepRange,
        afterRepRange: `${swap.recommendedRepRange.start}-${swap.recommendedRepRange.end}`,
        restSeconds: swap.recommendedRestSeconds,
        coachingNote: note,
        changeReason: swap.rationale,
      });
    } else {
      writeExercises.push({
        exercise_template_id: ex.exercise_template_id,
        superset_id: ex.superset_id ?? null,
        rest_seconds: ex.rest_seconds ?? null,
        pinned_notes: (ex.pinned_notes ?? []).map((n) => ({ content: n.content })),
        sets: ex.sets.map((s) => toWriteSet(s)),
      });
      exerciseDiffs.push({
        exerciseTemplateId: ex.exercise_template_id,
        exerciseTitle,
        primaryMuscle,
        beforeWorkingSets,
        afterWorkingSets: beforeWorkingSets,
        warmupSetsPreserved: warmupSets.length,
        beforeRepRange,
        afterRepRange: beforeRepRange,
        restSeconds: ex.rest_seconds ?? 120,
        coachingNote: "",
        changeReason: "Unchanged",
      });
    }
  }

  // If Lean Bulk accessory addition (rather than in-place replacement), append exercise
  if (!swapped) {
    const newSets: HevyRoutineWriteSet[] = [];
    for (let i = 0; i < swap.recommendedWorkingSets; i += 1) {
      newSets.push({
        type: "normal",
        weight_kg: null,
        reps: swap.recommendedRepRange.end,
        distance_meters: null,
        duration_seconds: null,
        custom_metric: null,
        rep_range: swap.recommendedRepRange,
      });
    }
    const note = `[CutBulk · Priority Hypertrophy] Added ${swap.toTitle}: ${swap.rationale}`;
    writeExercises.push({
      exercise_template_id: swap.toTemplateId,
      superset_id: null,
      rest_seconds: swap.recommendedRestSeconds,
      pinned_notes: [{ content: note }],
      sets: newSets,
    });
    exerciseDiffs.push({
      exerciseTemplateId: swap.toTemplateId,
      exerciseTitle: `+ ${swap.toTitle}`,
      primaryMuscle: swap.primaryMuscle,
      beforeWorkingSets: 0,
      afterWorkingSets: swap.recommendedWorkingSets,
      warmupSetsPreserved: 0,
      beforeRepRange: "0",
      afterRepRange: `${swap.recommendedRepRange.start}-${swap.recommendedRepRange.end}`,
      restSeconds: swap.recommendedRestSeconds,
      coachingNote: note,
      changeReason: swap.rationale,
    });
  }

  return {
    sourceRoutineId: routine.id,
    title: routine.title,
    targetPhase,
    estimatedDurationMinutes: estimateRoutineDurationMinutes(writeExercises),
    exerciseDiffs,
    hevyWritePayload: {
      routine: {
        title: routine.title,
        folder_id: routine.folder_id ?? null,
        notes: routine.notes ?? null,
        exercises: writeExercises,
      },
    },
  };
}

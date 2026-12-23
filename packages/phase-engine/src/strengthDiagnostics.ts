import {
  daysBetweenDateKeys,
  round1,
  round2,
  toLocalDateKey,
  type AdaptiveTdeeEstimate,
  type CompoundLiftDiagnostic,
  type CutShieldDecision,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyRoutine,
  type PhaseConfig,
} from "@cutbulk/shared";
import { inferExercisePrimaryMuscle } from "./fuelAllocator";

interface SessionExposureSummary {
  workoutId: string;
  workoutStartTime: string;
  dateKey: string;
  topE1rmKg: number;
  fatigueDropOffRatio: number;
  workingSetsCount: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function computeMedian(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes RPE-aware Epley estimated 1RM for a single working set:
 *   rirBonus = rpe != null ? clamp(10 - rpe, 0, 3) : 0
 *   e1RM = weightKg * (1 + min(reps + rirBonus, 14) / 30)
 */
export function computeRpeAwareEpleyE1rm(
  weightKg: number,
  reps: number,
  rpe?: number | null
): number {
  if (!(weightKg > 0) || !(reps > 0)) return 0;
  const rirBonus = rpe !== null && rpe !== undefined ? clamp(10 - rpe, 0, 3) : 0;
  const effectiveReps = Math.min(reps + rirBonus, 14);
  return weightKg * (1 + effectiveReps / 30);
}

/**
 * Analyzes exercise history for a compound lift:
 * - Excludes `warmup` and `dropset` sets (`normal` and `failure` only).
 * - Computes RPE-aware Epley e1RM per exposure and Set 1 -> Set k fatigue drop-off ratio `D`
 *   across heavy working sets (`weight >= 0.90 * topWeight`).
 */
export function analyzeCompoundExerciseHistory(params: {
  exerciseTemplateId: string;
  exerciseTitle: string;
  entries: HevyExerciseHistoryEntry[];
}): CompoundLiftDiagnostic {
  const { exerciseTemplateId, exerciseTitle, entries } = params;

  const workingEntries = entries.filter(
    (e) =>
      e.exercise_template_id === exerciseTemplateId &&
      e.set_type !== "warmup" &&
      e.set_type !== "dropset" &&
      (e.weight_kg ?? 0) > 0 &&
      (e.reps ?? 0) > 0
  );

  if (!workingEntries.length) {
    return {
      exerciseTemplateId,
      exerciseTitle,
      baselineE1rmKg: 0,
      latestE1rmKg: 0,
      e1rmDeltaPct: 0,
      latestFatigueDropOffRatio: 0,
      workingSetsCount: 0,
      exposuresAnalyzed: 0,
      status: "insufficient_data",
    };
  }

  // Group working sets by workout_id preserving set order
  const grouped = new Map<string, HevyExerciseHistoryEntry[]>();
  for (const entry of workingEntries) {
    const bucket = grouped.get(entry.workout_id);
    if (bucket) {
      bucket.push(entry);
    } else {
      grouped.set(entry.workout_id, [entry]);
    }
  }

  const sessions: SessionExposureSummary[] = [];
  for (const [workoutId, sets] of grouped.entries()) {
    const startTime = sets[0].workout_start_time;
    let topWeight = 0;
    let topE1rm = 0;

    for (const s of sets) {
      const w = s.weight_kg ?? 0;
      const r = s.reps ?? 0;
      if (w > topWeight) topWeight = w;
      const e1rm = computeRpeAwareEpleyE1rm(w, r, s.rpe);
      if (e1rm > topE1rm) topE1rm = e1rm;
    }

    const heavySets = sets.filter((s) => (s.weight_kg ?? 0) >= 0.9 * topWeight);
    let dropOff = 0;
    if (heavySets.length >= 2) {
      const reps1 = heavySets[0].reps ?? 0;
      const repsK = heavySets[heavySets.length - 1].reps ?? 0;
      dropOff = clamp((reps1 - repsK) / Math.max(1, reps1), 0, 1);
    }

    sessions.push({
      workoutId,
      workoutStartTime: startTime,
      dateKey: toLocalDateKey(startTime),
      topE1rmKg: topE1rm,
      fatigueDropOffRatio: round2(dropOff),
      workingSetsCount: sets.length,
    });
  }

  sessions.sort((a, b) => a.workoutStartTime.localeCompare(b.workoutStartTime));

  const latest = sessions[sessions.length - 1];
  const latestE1rmKg = round2(latest.topE1rmKg);

  if (sessions.length < 2) {
    return {
      exerciseTemplateId,
      exerciseTitle,
      baselineE1rmKg: latestE1rmKg,
      latestE1rmKg,
      e1rmDeltaPct: 0,
      latestFatigueDropOffRatio: latest.fatigueDropOffRatio,
      workingSetsCount: latest.workingSetsCount,
      exposuresAnalyzed: 1,
      status: "insufficient_data",
    };
  }

  // Prefer baseline exposures ~14-35 days prior when timeline spans >=14 days; otherwise earliest 1-2 sessions
  const priorSessions = sessions.slice(0, -1);
  const windowBaseline = priorSessions.filter((s) => {
    const ageDays = daysBetweenDateKeys(s.dateKey, latest.dateKey);
    return ageDays >= 14 && ageDays <= 35;
  });
  const baselinePool =
    windowBaseline.length > 0
      ? windowBaseline
      : priorSessions.slice(0, Math.min(2, priorSessions.length));

  const rawBaseline =
    baselinePool.reduce((acc, s) => acc + s.topE1rmKg, 0) / baselinePool.length;
  const baselineE1rmKg = round2(rawBaseline);
  const e1rmDeltaPct =
    baselineE1rmKg > 0 ? round2(((latest.topE1rmKg - rawBaseline) / rawBaseline) * 100) : 0;

  let status: CompoundLiftDiagnostic["status"] = "retaining";
  if (e1rmDeltaPct <= -3.0) {
    status = "dipping";
  } else if (e1rmDeltaPct >= 1.5) {
    status = "progressing";
  }

  return {
    exerciseTemplateId,
    exerciseTitle,
    baselineE1rmKg,
    latestE1rmKg,
    e1rmDeltaPct,
    latestFatigueDropOffRatio: latest.fatigueDropOffRatio,
    workingSetsCount: latest.workingSetsCount,
    exposuresAnalyzed: sessions.length,
    status,
  };
}

function countRoutineWorkingSets(sets: Array<{ type?: string }>): number {
  return sets.filter((s) => s.type !== "warmup").length;
}

function matchesPriorityMuscle(
  muscle: HevyMuscleGroup,
  priorityMuscles: HevyMuscleGroup[]
): boolean {
  if (priorityMuscles.includes(muscle)) return true;
  // Treat lats & upper_back as linked back priority when user selects either
  if (
    (muscle === "lats" || muscle === "upper_back") &&
    (priorityMuscles.includes("lats") || priorityMuscles.includes("upper_back"))
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates coupled metabolic + strength telemetry to emit a `CutShieldDecision` or `BulkGovernor` action.
 */
export function evaluatePhaseHealth(params: {
  phaseConfig: PhaseConfig;
  tdee: AdaptiveTdeeEstimate;
  compoundDiagnostics: CompoundLiftDiagnostic[];
  routines: HevyRoutine[];
  templatesById?: Record<string, HevyExerciseTemplate>;
}): CutShieldDecision {
  const { phaseConfig, tdee, compoundDiagnostics, routines, templatesById } = params;

  const validDiags = compoundDiagnostics.filter(
    (d) => d.status !== "insufficient_data" && d.baselineE1rmKg > 0
  );

  const strengthRetentionPct =
    validDiags.length > 0
      ? round1(
          validDiags.reduce((acc, d) => acc + (d.latestE1rmKg / d.baselineE1rmKg) * 100, 0) /
            validDiags.length
        )
      : 100;

  const dropOffValues = compoundDiagnostics
    .filter((d) => d.exposuresAnalyzed > 0)
    .map((d) => d.latestFatigueDropOffRatio);
  const medianDropOff = computeMedian(dropOffValues);
  const maxDropOff = dropOffValues.length > 0 ? Math.max(...dropOffValues) : 0;

  // ---------------------------------------------------------------------------
  // 1. CUT PHASE -> Cut Shield
  // ---------------------------------------------------------------------------
  if (phaseConfig.phaseType === "cut") {
    const dippingCompounds = validDiags.filter((d) => d.e1rmDeltaPct <= -3.0);
    const signalE1rmDip = dippingCompounds.length >= 2;
    const signalHighDropOff = medianDropOff > 0.3 || maxDropOff > 0.3;
    const signalSteepWeightLoss = tdee.weeklyWeightChangePctBW < -0.8;

    const signalCount =
      (signalE1rmDip ? 1 : 0) + (signalHighDropOff ? 1 : 0) + (signalSteepWeightLoss ? 1 : 0);

    if (signalCount >= 2) {
      const diagByTemplate = new Map<string, CompoundLiftDiagnostic>();
      for (const d of compoundDiagnostics) {
        diagByTemplate.set(d.exerciseTemplateId, d);
      }

      const affectedExercises: CutShieldDecision["affectedExercises"] = [];
      const seenRoutineExercise = new Set<string>();

      // First pass: exercises directly exhibiting e1RM dip or drop-off > 0.25 with >= 3 working sets
      for (const routine of routines) {
        for (const ex of routine.exercises) {
          const workingSets = countRoutineWorkingSets(ex.sets);
          if (workingSets < 3) continue;
          const diag = diagByTemplate.get(ex.exercise_template_id);
          if (
            diag &&
            (diag.e1rmDeltaPct <= -2.5 || diag.latestFatigueDropOffRatio > 0.25)
          ) {
            const key = `${routine.id}::${ex.exercise_template_id}`;
            if (seenRoutineExercise.has(key)) continue;
            seenRoutineExercise.add(key);
            affectedExercises.push({
              routineId: routine.id,
              routineTitle: routine.title,
              exerciseTemplateId: ex.exercise_template_id,
              exerciseTitle:
                ex.title ??
                templatesById?.[ex.exercise_template_id]?.title ??
                diag.exerciseTitle,
              fromWorkingSets: workingSets,
              toWorkingSets: Math.max(2, workingSets - 1),
              reason: `e1RM ${diag.e1rmDeltaPct.toFixed(1)}% with ${Math.round(
                diag.latestFatigueDropOffRatio * 100
              )}% intra-session rep drop-off — trim final fatiguing set while keeping heavy top load.`,
            });
          }
        }
      }

      // Fallback pass if routines didn't share exact IDs with diagnostics: trim 4+ set compounds
      if (affectedExercises.length === 0) {
        for (const routine of routines) {
          for (const ex of routine.exercises) {
            const workingSets = countRoutineWorkingSets(ex.sets);
            if (workingSets >= 3 && affectedExercises.length < 2) {
              affectedExercises.push({
                routineId: routine.id,
                routineTitle: routine.title,
                exerciseTemplateId: ex.exercise_template_id,
                exerciseTitle:
                  ex.title ??
                  templatesById?.[ex.exercise_template_id]?.title ??
                  ex.exercise_template_id,
                fromWorkingSets: workingSets,
                toWorkingSets: Math.max(2, workingSets - 1),
                reason:
                  "Trim 1 late working set to cut systemic deficit fatigue and preserve top-set tension.",
              });
            }
          }
        }
      }

      // Safe Deficit Ceiling calorie bump (+150 .. +250 kcal) softening toward -0.60% BW/wk
      const excessPct = Math.max(0, -0.6 - tdee.weeklyWeightChangePctBW);
      const rawSofteningKcal =
        ((excessPct / 100) * tdee.currentTrendWeightKg * 7700) / 7;
      const recommendedCalorieDeltaKcal = clamp(
        Math.round(rawSofteningKcal > 0 ? rawSofteningKcal : 180),
        150,
        250
      );

      const triggerReasons: string[] = [];
      if (signalE1rmDip) {
        triggerReasons.push(
          `${dippingCompounds
            .slice(0, 2)
            .map((d) => `${d.exerciseTitle} (${d.e1rmDeltaPct.toFixed(1)}%)`)
            .join(" & ")} e1RM dipping`
        );
      }
      if (signalHighDropOff) {
        triggerReasons.push(`Set 1->k rep drop-off at ${Math.round(maxDropOff * 100)}%`);
      }
      if (signalSteepWeightLoss) {
        triggerReasons.push(
          `scale dropping at ${tdee.weeklyWeightChangePctBW.toFixed(2)}% BW/wk (faster than -0.80% safe ceiling)`
        );
      }

      const headlineNames =
        dippingCompounds.length > 0
          ? dippingCompounds
              .slice(0, 2)
              .map((d) => d.exerciseTitle.replace(/\s*\(.*\)/, ""))
              .join(" & ")
          : "Compound";

      return {
        phaseType: phaseConfig.phaseType,
        status: "cut_shield_alert",
        headline: `Cut Shield Alert: ${headlineNames} Strength Dipping (${strengthRetentionPct.toFixed(
          1
        )}% Retained)`,
        rationale: `Detected ${triggerReasons.join(
          " + "
        )}. Trim 1 late fatiguing set (keeping heavy top sets) and raise daily intake +${recommendedCalorieDeltaKcal} kcal to the Safe Deficit Ceiling.`,
        strengthRetentionPct,
        recommendedCalorieDeltaKcal,
        recommendedRoutineAction: affectedExercises.length > 0 ? "trim_late_set" : "none",
        affectedExercises,
        compoundDiagnostics,
      };
    }

    return {
      phaseType: phaseConfig.phaseType,
      status: "protected",
      headline: `Cut Shield Active: ${strengthRetentionPct.toFixed(
        1
      )}% Compound Strength Retained`,
      rationale: `Scale velocity (${tdee.weeklyWeightChangePctBW.toFixed(
        2
      )}% BW/wk) and intra-session fatigue (${Math.round(
        medianDropOff * 100
      )}% median rep drop-off) are inside the muscle-sparing Cut MEV zone.`,
      strengthRetentionPct,
      recommendedCalorieDeltaKcal: 0,
      recommendedRoutineAction: "none",
      affectedExercises: [],
      compoundDiagnostics,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. LEAN BULK PHASE -> Bulk Governor
  // ---------------------------------------------------------------------------
  if (phaseConfig.phaseType === "lean_bulk") {
    const meanE1rmDelta =
      validDiags.length > 0
        ? validDiags.reduce((acc, d) => acc + d.e1rmDeltaPct, 0) / validDiags.length
        : 0;
    const hasPositiveProgression =
      validDiags.some((d) => d.e1rmDeltaPct >= 1.5) && meanE1rmDelta > 0.5;

    if (tdee.weeklyWeightChangePctBW > 0.45 && !hasPositiveProgression) {
      return {
        phaseType: phaseConfig.phaseType,
        status: "bulk_trim_surplus",
        headline: `Bulk Governor: Surplus Outpacing Strength (+${tdee.weeklyWeightChangePctBW.toFixed(
          2
        )}% BW/wk)`,
        rationale: `Bodyweight is climbing faster than +0.45% BW/wk while compound e1RM progression is flat (${meanE1rmDelta.toFixed(
          1
        )}%). Trim daily surplus by -150 kcal to minimize fat spillover.`,
        strengthRetentionPct,
        recommendedCalorieDeltaKcal: -150,
        recommendedRoutineAction: "none",
        affectedExercises: [],
        compoundDiagnostics,
      };
    }

    // Count weekly direct working sets per muscle to check < 16/wk headroom
    const weeklySetsByMuscle = new Map<HevyMuscleGroup, number>();
    for (const routine of routines) {
      for (const ex of routine.exercises) {
        const m = inferExercisePrimaryMuscle(ex.exercise_template_id, ex.title, templatesById);
        const ws = countRoutineWorkingSets(ex.sets);
        weeklySetsByMuscle.set(m, (weeklySetsByMuscle.get(m) ?? 0) + ws);
      }
    }

    const recoveringCleanly =
      validDiags.length > 0 &&
      meanE1rmDelta >= 0 &&
      maxDropOff <= 0.2 &&
      tdee.weeklyWeightChangePctBW <= 0.45 &&
      tdee.weeklyWeightChangePctBW >= -0.05;

    if (recoveringCleanly) {
      const affectedExercises: CutShieldDecision["affectedExercises"] = [];
      for (const routine of routines) {
        for (const ex of routine.exercises) {
          if (affectedExercises.length >= 2) break;
          const muscle = inferExercisePrimaryMuscle(
            ex.exercise_template_id,
            ex.title,
            templatesById
          );
          if (!matchesPriorityMuscle(muscle, phaseConfig.priorityMuscles)) continue;

          const workingSets = countRoutineWorkingSets(ex.sets);
          const currentMuscleWeekly = weeklySetsByMuscle.get(muscle) ?? 0;
          if (workingSets >= 2 && workingSets < 4 && currentMuscleWeekly < 16) {
            affectedExercises.push({
              routineId: routine.id,
              routineTitle: routine.title,
              exerciseTemplateId: ex.exercise_template_id,
              exerciseTitle:
                ex.title ??
                templatesById?.[ex.exercise_template_id]?.title ??
                ex.exercise_template_id,
              fromWorkingSets: workingSets,
              toWorkingSets: workingSets + 1,
              reason: `Priority ${muscle.replace(
                "_",
                " "
              )} recovering cleanly (drop-off ${Math.round(
                maxDropOff * 100
              )}%, e1RM +${round1(meanE1rmDelta)}%) with weekly volume (${currentMuscleWeekly} sets) below 16-set MAV ceiling.`,
            });
            weeklySetsByMuscle.set(muscle, currentMuscleWeekly + 1);
          }
        }
      }

      if (affectedExercises.length > 0) {
        return {
          phaseType: phaseConfig.phaseType,
          status: "bulk_unlock_volume",
          headline: `Bulk Governor: +1 Priority Hypertrophy Set Unlocked (${strengthRetentionPct.toFixed(
            1
          )}% e1RM)`,
          rationale: `Controlled surplus (+${tdee.weeklyWeightChangePctBW.toFixed(
            2
          )}% BW/wk), rising compound e1RMs (+${round1(
            meanE1rmDelta
          )}%), and low intra-session fatigue (${Math.round(
            maxDropOff * 100
          )}%) support +1 working set on priority ${phaseConfig.priorityMuscles.join(" & ")}.`,
          strengthRetentionPct,
          recommendedCalorieDeltaKcal: 0,
          recommendedRoutineAction: "add_priority_set",
          affectedExercises,
          compoundDiagnostics,
        };
      }
    }

    return {
      phaseType: phaseConfig.phaseType,
      status: "protected",
      headline: `Bulk Governor: Controlled Lean Surplus (${strengthRetentionPct.toFixed(
        1
      )}% e1RM)`,
      rationale: `Rate of gain (${
        tdee.weeklyWeightChangePctBW >= 0 ? "+" : ""
      }${tdee.weeklyWeightChangePctBW.toFixed(
        2
      )}% BW/wk) and training volume are balanced inside the Lean Bulk MAV band.`,
      strengthRetentionPct,
      recommendedCalorieDeltaKcal: 0,
      recommendedRoutineAction: "none",
      affectedExercises: [],
      compoundDiagnostics,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. RECOMP PHASE
  // ---------------------------------------------------------------------------
  return {
    phaseType: phaseConfig.phaseType,
    status: "protected",
    headline: `Recomp Telemetry Healthy (${strengthRetentionPct.toFixed(1)}% Compound Strength)`,
    rationale: `Trend velocity (${
      tdee.weeklyWeightChangePctBW >= 0 ? "+" : ""
    }${tdee.weeklyWeightChangePctBW.toFixed(2)}% BW/wk) and recovery markers are on track.`,
    strengthRetentionPct,
    recommendedCalorieDeltaKcal: 0,
    recommendedRoutineAction: "none",
    affectedExercises: [],
    compoundDiagnostics,
  };
}

export interface LiftSessionDropInsight {
  exerciseTemplateId: string;
  exerciseTitle: string;
  baselineE1rmKg: number;
  latestE1rmKg: number;
  e1rmDeltaPct: number;
  firstSetReps: number;
  lastSetReps: number;
  topWeightKg: number;
  dropOffPct: number;
  severity: "stable" | "watch" | "muscle_loss_warning";
  insightText: string;
}

export interface NextSessionExerciseSwap {
  routineId: string;
  routineTitle: string;
  fromTemplateId: string;
  fromTitle: string;
  toTemplateId: string;
  toTitle: string;
  primaryMuscle: HevyMuscleGroup;
  recommendedWorkingSets: number;
  recommendedRepRange: { start: number; end: number };
  recommendedRestSeconds: number;
  rationale: string;
}

export interface FutureSessionMuscleForecast {
  riskLevel: "low" | "moderate" | "high";
  losingMuscleMassFlag: boolean;
  headline: string;
  summary: string;
  nutritionFixSummary: string;
  avgProteinGPerKg7d: number;
  dropInsights: LiftSessionDropInsight[];
  suggestedSwaps: NextSessionExerciseSwap[];
}

const LOW_FATIGUE_SWAP_MAP: Record<
  string,
  {
    toTemplateId: string;
    toTitle: string;
    muscle: HevyMuscleGroup;
    repRange: { start: number; end: number };
    restSeconds: number;
    rationale: string;
  }
> = {
  "55E6546F": {
    toTemplateId: "039A3B12",
    toTitle: "Seated Cable Row (Machine)",
    muscle: "upper_back",
    repRange: { start: 6, end: 8 },
    restSeconds: 150,
    rationale:
      "Removes lower-back isometric spinal fatigue while keeping full heavy mechanical tension on lats and rhomboids.",
  },
  "79D0BB3A": {
    toTemplateId: "50DFDFAB",
    toTitle: "Incline Bench Press (Dumbbell)",
    muscle: "chest",
    repRange: { start: 6, end: 8 },
    restSeconds: 150,
    rationale:
      "Natural shoulder path and high fiber stretch preserve chest hypertrophy stimulus when flat barbell recovery dips.",
  },
  D04AC939: {
    toTemplateId: "C7973E0E",
    toTitle: "Leg Press (Machine)",
    muscle: "quadriceps",
    repRange: { start: 6, end: 9 },
    restSeconds: 180,
    rationale:
      "Maintains heavy quadriceps tension close to failure while cutting systemic CNS and axial recovery cost in half.",
  },
  "2B4B7310": {
    toTemplateId: "72CFFAD5",
    toTitle: "Lying Leg Curl (Machine)",
    muscle: "hamstrings",
    repRange: { start: 8, end: 10 },
    restSeconds: 120,
    rationale:
      "Isolates hamstring tension through full knee flexion without compounding lower-back deficit fatigue.",
  },
  "7B8D84E8": {
    toTemplateId: "878CD1D0",
    toTitle: "Seated Shoulder Press (Dumbbell)",
    muscle: "shoulders",
    repRange: { start: 6, end: 9 },
    restSeconds: 150,
    rationale:
      "Back-supported pressing eliminates trunk stabilization drain so anterior delts maintain load.",
  },
};

/**
 * Analyzes multi-session strength drops, intra-workout rep decay, bodyweight velocity,
 * and trailing protein intake (`g/kg`) to flag early muscle-mass loss and prescribe
 * concrete next-session exercise swaps and set/macro adjustments.
 */
export function forecastMuscleRetentionAndSwaps(params: {
  phaseConfig: PhaseConfig;
  tdee: AdaptiveTdeeEstimate;
  compoundDiagnostics: CompoundLiftDiagnostic[];
  exerciseHistoryById: Record<string, HevyExerciseHistoryEntry[]>;
  routines: HevyRoutine[];
  avgDailyProteinG7d: number;
  templatesById?: Record<string, HevyExerciseTemplate>;
}): FutureSessionMuscleForecast {
  const {
    phaseConfig,
    tdee,
    compoundDiagnostics,
    exerciseHistoryById,
    routines,
    avgDailyProteinG7d,
    templatesById,
  } = params;

  const bwKg = Math.max(45, tdee.currentTrendWeightKg);
  const avgProteinGPerKg7d = round2(avgDailyProteinG7d / bwKg);

  const dropInsights: LiftSessionDropInsight[] = compoundDiagnostics
    .filter((d) => d.exposuresAnalyzed > 0)
    .map((d) => {
      const entries = (exerciseHistoryById[d.exerciseTemplateId] ?? []).filter(
        (e) => e.set_type !== "warmup" && e.set_type !== "dropset" && (e.weight_kg ?? 0) > 0
      );
      let lastWorkoutId = "";
      let latestSets: HevyExerciseHistoryEntry[] = [];
      for (const e of entries) {
        if (e.workout_id !== lastWorkoutId) {
          lastWorkoutId = e.workout_id;
          latestSets = [e];
        } else {
          latestSets.push(e);
        }
      }
      const firstSetReps = latestSets[0]?.reps ?? 8;
      const lastSetReps = latestSets[latestSets.length - 1]?.reps ?? firstSetReps;
      const topWeightKg = latestSets.reduce((m, s) => Math.max(m, s.weight_kg ?? 0), 0);
      const dropOffPct = Math.round(d.latestFatigueDropOffRatio * 100);

      let severity: LiftSessionDropInsight["severity"] = "stable";
      if (d.e1rmDeltaPct <= -3.5 || (d.e1rmDeltaPct <= -2.0 && dropOffPct >= 30)) {
        severity = "muscle_loss_warning";
      } else if (d.e1rmDeltaPct <= -1.5 || dropOffPct >= 25) {
        severity = "watch";
      }

      const insightText =
        severity === "muscle_loss_warning"
          ? `e1RM dropped ${d.e1rmDeltaPct.toFixed(1)}% (${d.baselineE1rmKg.toFixed(1)} → ${d.latestE1rmKg.toFixed(1)} kg) and reps faded ${firstSetReps} → ${lastSetReps} (-${dropOffPct}%) at ${topWeightKg} kg.`
          : severity === "watch"
            ? `Mild fatigue build-up: Set 1→${latestSets.length} reps ${firstSetReps} → ${lastSetReps} (-${dropOffPct}%), e1RM ${d.e1rmDeltaPct >= 0 ? "+" : ""}${d.e1rmDeltaPct.toFixed(1)}%.`
            : `Holding full strength: ${topWeightKg} kg (${firstSetReps}→${lastSetReps} reps, e1RM ${d.e1rmDeltaPct >= 0 ? "+" : ""}${d.e1rmDeltaPct.toFixed(1)}%).`;

      return {
        exerciseTemplateId: d.exerciseTemplateId,
        exerciseTitle: d.exerciseTitle,
        baselineE1rmKg: d.baselineE1rmKg,
        latestE1rmKg: d.latestE1rmKg,
        e1rmDeltaPct: d.e1rmDeltaPct,
        firstSetReps,
        lastSetReps,
        topWeightKg,
        dropOffPct,
        severity,
        insightText,
      };
    });

  const severeDrops = dropInsights.filter((i) => i.severity === "muscle_loss_warning");
  const steepWeightLoss = phaseConfig.phaseType === "cut" && tdee.weeklyWeightChangePctBW < -0.8;
  const lowProtein = avgDailyProteinG7d > 0 && avgProteinGPerKg7d < 1.75;

  const losingMuscleMassFlag =
    (severeDrops.length >= 1 && (steepWeightLoss || lowProtein)) || severeDrops.length >= 2;

  const riskLevel: FutureSessionMuscleForecast["riskLevel"] = losingMuscleMassFlag
    ? "high"
    : severeDrops.length >= 1 || steepWeightLoss || lowProtein
      ? "moderate"
      : "low";

  const suggestedSwaps: NextSessionExerciseSwap[] = [];
  for (const routine of routines) {
    for (const ex of routine.exercises) {
      const insight = dropInsights.find((d) => d.exerciseTemplateId === ex.exercise_template_id);
      const swapSpec = LOW_FATIGUE_SWAP_MAP[ex.exercise_template_id];
      if (!swapSpec) continue;

      // Recommend swap if lift has muscle-loss warning (or if high risk & compound has >=3 sets)
      if (
        insight?.severity === "muscle_loss_warning" ||
        (losingMuscleMassFlag && ex.sets.filter((s) => s.type !== "warmup").length >= 4)
      ) {
        // Skip if target swap exercise already exists in the same routine
        if (routine.exercises.some((other) => other.exercise_template_id === swapSpec.toTemplateId)) {
          continue;
        }
        suggestedSwaps.push({
          routineId: routine.id,
          routineTitle: routine.title,
          fromTemplateId: ex.exercise_template_id,
          fromTitle: ex.title ?? templatesById?.[ex.exercise_template_id]?.title ?? ex.exercise_template_id,
          toTemplateId: swapSpec.toTemplateId,
          toTitle: templatesById?.[swapSpec.toTemplateId]?.title ?? swapSpec.toTitle,
          primaryMuscle: swapSpec.muscle,
          recommendedWorkingSets: 3,
          recommendedRepRange: swapSpec.repRange,
          recommendedRestSeconds: swapSpec.restSeconds,
          rationale: swapSpec.rationale,
        });
      }
    }
  }

  // In Lean Bulk when strength is progressing cleanly, suggest 1 targeted accessory option if priority muscle has <14 sets
  if (!losingMuscleMassFlag && phaseConfig.phaseType === "lean_bulk" && routines.length > 0) {
    const upperRoutine = routines[0];
    if (
      upperRoutine &&
      !upperRoutine.exercises.some((e) => e.exercise_template_id === "91C3E4A2")
    ) {
      suggestedSwaps.push({
        routineId: upperRoutine.id,
        routineTitle: upperRoutine.title,
        fromTemplateId: upperRoutine.exercises[upperRoutine.exercises.length - 1]?.exercise_template_id ?? "93A552C6",
        fromTitle: "Optional Priority Accessory Addition",
        toTemplateId: "91C3E4A2",
        toTitle: templatesById?.["91C3E4A2"]?.title ?? "Cable Crossover Fly",
        primaryMuscle: "chest",
        recommendedWorkingSets: 3,
        recommendedRepRange: { start: 10, end: 14 },
        recommendedRestSeconds: 90,
        rationale:
          "Surplus recovery is strong — adding 3 controlled cable fly sets drives lengthened-position chest hypertrophy without joint strain.",
      });
    }
  }

  const targetProteinG = Math.round(bwKg * 2.2);
  const nutritionFixSummary = losingMuscleMassFlag
    ? `Raise daily intake by +200–250 kcal (softening loss rate from ${tdee.weeklyWeightChangePctBW.toFixed(2)}% toward -0.60% BW/wk) and keep protein >= ${targetProteinG}g/day (2.2 g/kg).`
    : lowProtein
      ? `Increase daily protein from ${Math.round(avgDailyProteinG7d)}g (${avgProteinGPerKg7d} g/kg) to ${targetProteinG}g/day to protect lean tissue.`
      : `Current protein (${avgProteinGPerKg7d} g/kg) and calorie pacing match your ${phaseConfig.phaseType.replace("_", " ")} goal.`;

  if (losingMuscleMassFlag) {
    const names = severeDrops.map((d) => d.exerciseTitle.replace(/\s*\(.*\)/, "")).join(" & ");
    return {
      riskLevel,
      losingMuscleMassFlag: true,
      headline: `Muscle-Loss Risk Flagged: ${names || "Compound"} Strength Dropping Across Sessions`,
      summary: `Your recent Hevy sessions show multi-set rep decay and e1RM loss alongside ${tdee.weeklyWeightChangePctBW.toFixed(2)}% BW/wk weight loss. Continuing high-fatigue 4-set axial compounds at this deficit increases lean-mass loss risk.`,
      nutritionFixSummary,
      avgProteinGPerKg7d,
      dropInsights,
      suggestedSwaps,
    };
  }

  return {
    riskLevel,
    losingMuscleMassFlag: false,
    headline:
      riskLevel === "moderate"
        ? "Next-Session Forecast: Watch Early Fatigue & Recovery Pace"
        : "Next-Session Forecast: Lean Mass & Compound Strength On Track",
    summary:
      riskLevel === "moderate"
        ? "Top-set loads are holding, though late-set reps or weekly rate warrant monitoring over the next 2 sessions."
        : "Multi-session e1RM trend, intra-workout rep retention, and weekly bodyweight rate confirm muscle mass is well protected.",
    nutritionFixSummary,
    avgProteinGPerKg7d,
    dropInsights,
    suggestedSwaps,
  };
}

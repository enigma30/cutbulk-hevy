import {
  daysBetweenDateKeys,
  round2,
  type AdaptiveTdeeEstimate,
  type DailyLogStatus,
  type LifterProfile,
  type MealLog,
  type PhaseConfig,
  type ScaleEntry,
} from "@cutbulk/shared";
import {
  addDaysToDateKey,
  computeEwmaWeightSeries,
  computeWeeklyWeightVelocity,
  detectRecompDivergence,
} from "./ewmaWeight";

const KCAL_PER_KG_TISSUE = 7700;
const MIN_TDEE_FLOOR_KCAL = 1200;
const MAX_TDEE_STEP_KCAL = 250;
const DEFAULT_FALLBACK_WEIGHT_KG = 78;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveEffectiveLeanMassKg(entry: ScaleEntry | undefined): number | undefined {
  if (!entry) return undefined;
  if (typeof entry.leanMassKg === "number" && entry.leanMassKg > 0) {
    return entry.leanMassKg;
  }
  if (
    typeof entry.fatPercent === "number" &&
    entry.fatPercent >= 2 &&
    entry.fatPercent <= 65 &&
    entry.weightKg > 0
  ) {
    return entry.weightKg * (1 - entry.fatPercent / 100);
  }
  return undefined;
}

/**
 * Computes cold-start BMR & resistance-training Prior TDEE.
 *
 * - Uses Katch-McArdle (`370 + 21.6 * LBM`) whenever `leanMassKg` or `fatPercent` is available.
 * - Falls back to Mifflin-St Jeor (`10W + 6.25H - 5A + s`, `s = male: +5, female: -161, unspecified: -78`).
 * - Multiplies BMR by lifting frequency factor `1.30 + 0.045 * plannedLiftDays`.
 */
export function computePriorTdee(
  profile: LifterProfile,
  latestEntry: ScaleEntry | undefined,
  plannedLiftDays: number
): {
  bmrKcal: number;
  priorTdeeKcal: number;
  bmrFormula: "katch_mcardle" | "mifflin_st_jeor";
} {
  const weightKg =
    latestEntry && latestEntry.weightKg > 0 ? latestEntry.weightKg : DEFAULT_FALLBACK_WEIGHT_KG;
  const lbmKg = resolveEffectiveLeanMassKg(latestEntry);
  const clampedLiftDays = clamp(plannedLiftDays, 0, 7);
  const activityMultiplier = 1.3 + 0.045 * clampedLiftDays;

  let bmrRaw: number;
  let bmrFormula: "katch_mcardle" | "mifflin_st_jeor";

  if (lbmKg !== undefined && lbmKg > 0) {
    bmrFormula = "katch_mcardle";
    bmrRaw = 370 + 21.6 * lbmKg;
  } else {
    bmrFormula = "mifflin_st_jeor";
    const sexOffset = profile.sex === "male" ? 5 : profile.sex === "female" ? -161 : -78;
    bmrRaw = 10 * weightKg + 6.25 * profile.heightCm - 5 * profile.ageYears + sexOffset;
  }

  const bmrKcal = Math.max(900, Math.round(bmrRaw));
  const priorTdeeKcal = Math.max(MIN_TDEE_FLOOR_KCAL, Math.round(bmrRaw * activityMultiplier));

  return {
    bmrKcal,
    priorTdeeKcal,
    bmrFormula,
  };
}

export interface DailyIntakeWindowAudit {
  dateKey: string;
  loggedKcal: number;
  effectiveKcal: number;
  status: DailyLogStatus;
}

/**
 * Evaluates a trailing 14-day window for partial-log anomalies and neutral imputation.
 */
export function evaluateTrailing14DayIntake(params: {
  referenceDateKey: string;
  mealLogs: MealLog[];
  anchorTdeeKcal: number;
  targetDailyDeltaKcal: number;
  confirmedLowCalorieDateKeys?: string[];
  incompleteLogDateKeys?: string[];
}): {
  days: DailyIntakeWindowAudit[];
  validLoggedDays14: number;
  suspectedPartialDateKeys: string[];
  meanEffectiveIntake14: number;
} {
  const confirmedSet = new Set(params.confirmedLowCalorieDateKeys ?? []);
  const incompleteSet = new Set(params.incompleteLogDateKeys ?? []);
  const partialCutoffKcal = Math.max(1000, 0.52 * params.anchorTdeeKcal);
  const neutralImputedKcal = Math.max(
    MIN_TDEE_FLOOR_KCAL,
    Math.round(params.anchorTdeeKcal + params.targetDailyDeltaKcal)
  );

  const kcalByDate = new Map<string, number>();
  for (const log of params.mealLogs) {
    if (!log.dateKey) continue;
    const prev = kcalByDate.get(log.dateKey) ?? 0;
    kcalByDate.set(log.dateKey, prev + Math.max(0, log.totalNutrients.calories));
  }

  const days: DailyIntakeWindowAudit[] = [];
  const suspectedPartialDateKeys: string[] = [];
  let validLoggedDays14 = 0;
  let totalEffectiveKcal = 0;

  for (let offset = 13; offset >= 0; offset -= 1) {
    const dateKey = addDaysToDateKey(params.referenceDateKey, -offset);
    const loggedKcal = round2(kcalByDate.get(dateKey) ?? 0);

    let status: DailyLogStatus;
    let effectiveKcal: number;

    if (loggedKcal <= 0) {
      status = "unlogged";
      effectiveKcal = neutralImputedKcal;
    } else if (incompleteSet.has(dateKey)) {
      status = "partial_suspected";
      suspectedPartialDateKeys.push(dateKey);
      effectiveKcal = neutralImputedKcal;
    } else if (loggedKcal < partialCutoffKcal) {
      if (confirmedSet.has(dateKey)) {
        status = "confirmed_low";
        effectiveKcal = loggedKcal;
        validLoggedDays14 += 1;
      } else {
        status = "partial_suspected";
        suspectedPartialDateKeys.push(dateKey);
        effectiveKcal = neutralImputedKcal;
      }
    } else {
      status = "complete";
      effectiveKcal = loggedKcal;
      validLoggedDays14 += 1;
    }

    totalEffectiveKcal += effectiveKcal;
    days.push({
      dateKey,
      loggedKcal,
      effectiveKcal: round2(effectiveKcal),
      status,
    });
  }

  return {
    days,
    validLoggedDays14,
    suspectedPartialDateKeys,
    meanEffectiveIntake14: totalEffectiveKcal / 14,
  };
}

/**
 * Expenditure-V3-class credibility-blended Adaptive TDEE estimator with Partial-Log Anomaly Guard.
 */
export function computeAdaptiveTdee(params: {
  profile: LifterProfile;
  phaseConfig: PhaseConfig;
  scaleEntries: ScaleEntry[];
  mealLogs: MealLog[];
  confirmedLowCalorieDateKeys?: string[];
  incompleteLogDateKeys?: string[];
  referenceDateKey: string;
  previousTdeeKcal?: number;
  e1rmDeltaPctAvg?: number;
}): AdaptiveTdeeEstimate {
  const {
    profile,
    phaseConfig,
    scaleEntries,
    mealLogs,
    confirmedLowCalorieDateKeys,
    incompleteLogDateKeys,
    referenceDateKey,
    previousTdeeKcal,
    e1rmDeltaPctAvg = 0,
  } = params;

  const entriesUpToRef = scaleEntries.filter((e) => e.dateKey <= referenceDateKey);
  const relevantEntries = entriesUpToRef.length > 0 ? entriesUpToRef : scaleEntries;
  const sortedRaw = [...relevantEntries].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  // Build latest entry carrying forward most recent body-composition metrics if omitted on latest weigh-in
  let latestEntry: ScaleEntry | undefined = sortedRaw[sortedRaw.length - 1];
  if (latestEntry && latestEntry.leanMassKg === undefined && latestEntry.fatPercent === undefined) {
    for (let i = sortedRaw.length - 2; i >= 0; i -= 1) {
      if (sortedRaw[i].leanMassKg !== undefined || sortedRaw[i].fatPercent !== undefined) {
        latestEntry = {
          ...latestEntry,
          leanMassKg: sortedRaw[i].leanMassKg,
          fatPercent: sortedRaw[i].fatPercent,
        };
        break;
      }
    }
  }

  const { bmrKcal, priorTdeeKcal, bmrFormula } = computePriorTdee(
    profile,
    latestEntry,
    phaseConfig.plannedLiftDaysPerWeek
  );

  const ewmaSeries = computeEwmaWeightSeries(relevantEntries);
  const velocity = computeWeeklyWeightVelocity(ewmaSeries);
  const currentTrendWeightKg =
    velocity.currentTrendWeightKg > 0
      ? velocity.currentTrendWeightKg
      : latestEntry?.weightKg ?? phaseConfig.goalWeightKg ?? DEFAULT_FALLBACK_WEIGHT_KG;

  const recompSignal = detectRecompDivergence(ewmaSeries, e1rmDeltaPctAvg);

  const anchorTdeeKcal = previousTdeeKcal ?? priorTdeeKcal;
  const targetWeeklyKg = (phaseConfig.targetWeeklyRatePctBW / 100) * currentTrendWeightKg;
  const targetDailyDeltaKcal = (targetWeeklyKg * KCAL_PER_KG_TISSUE) / 7;

  const intakeAudit = evaluateTrailing14DayIntake({
    referenceDateKey,
    mealLogs,
    anchorTdeeKcal,
    targetDailyDeltaKcal,
    confirmedLowCalorieDateKeys,
    incompleteLogDateKeys,
  });

  // Compute observed 14-day TDEE when at least 2 smoothed weigh-ins and >=1 valid logged day exist
  let observedTdeeKcal: number | null = null;
  if (intakeAudit.validLoggedDays14 > 0 && ewmaSeries.length >= 2) {
    const latestPoint = ewmaSeries[ewmaSeries.length - 1];
    let anchor14Point = ewmaSeries[0];
    let bestDist14 = Infinity;

    for (let i = ewmaSeries.length - 2; i >= 0; i -= 1) {
      const candidate = ewmaSeries[i];
      const d = daysBetweenDateKeys(candidate.dateKey, latestPoint.dateKey);
      if (d < 1) continue;
      const dist = Math.abs(d - 14);
      if (dist < bestDist14) {
        bestDist14 = dist;
        anchor14Point = candidate;
      }
    }

    const spanDays = Math.max(1, daysBetweenDateKeys(anchor14Point.dateKey, latestPoint.dateKey));
    const dailyTrendChangeKg = (latestPoint.trendWeightKg - anchor14Point.trendWeightKg) / spanDays;
    const rawObserved =
      intakeAudit.meanEffectiveIntake14 - KCAL_PER_KG_TISSUE * dailyTrendChangeKg;
    observedTdeeKcal = Math.max(MIN_TDEE_FLOOR_KCAL, Math.round(rawObserved));
  }

  const rawCredibility =
    observedTdeeKcal !== null ? clamp((intakeAudit.validLoggedDays14 - 5) / 9, 0, 1) : 0;
  const credibilityWeight = round2(rawCredibility);

  const blendedTdee =
    observedTdeeKcal !== null
      ? rawCredibility * observedTdeeKcal + (1 - rawCredibility) * priorTdeeKcal
      : priorTdeeKcal;

  const clampedTdee = clamp(
    Math.round(blendedTdee),
    anchorTdeeKcal - MAX_TDEE_STEP_KCAL,
    anchorTdeeKcal + MAX_TDEE_STEP_KCAL
  );
  const estimatedTdeeKcal = Math.max(MIN_TDEE_FLOOR_KCAL, clampedTdee);

  return {
    estimatedTdeeKcal,
    priorTdeeKcal,
    observedTdeeKcal,
    bmrKcal,
    bmrFormula,
    credibilityWeight,
    validLoggedDays14: intakeAudit.validLoggedDays14,
    suspectedPartialDateKeys: intakeAudit.suspectedPartialDateKeys,
    weeklyWeightChangeKg: velocity.weeklyChangeKg,
    weeklyWeightChangePctBW: velocity.weeklyChangePctBW,
    currentTrendWeightKg: round2(currentTrendWeightKg),
    recompSignal,
  };
}

import {
  DEFAULT_LIFTER_TARGETS,
  daysBetweenDateKeys,
  kgToLbs,
  round1,
  round2,
  ZERO_NUTRIENTS,
  type ActivityIntensity,
  type CompoundLiftDiagnostic,
  type CutBulkAppState,
  type DailyActivityLevel,
  type ExtraActivityLog,
  type ExtraActivityType,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyRoutine,
  type HevyWorkout,
  type LifterProfile,
  type MealLog,
  type NutrientProfile,
  type PhaseConfig,
  type ScaleEntry,
  type WeekdayKey,
  type WeightUnit,
} from "@cutbulk/shared";
import {
  buildCalibratedRecipe,
  calculateRecipeServing,
  createCleanAppState,
  findFoodReferenceById,
  getPantryPackBundle,
} from "@cutbulk/nutrition-engine";
import { computeAdaptiveTdee, resolveEffectiveLeanMassKg } from "./adaptiveTdee";
import {
  addDaysToDateKey,
  computeEwmaWeightSeries,
  computeWeeklyWeightVelocity,
} from "./ewmaWeight";
import { analyzeHevyWorkoutEnergy, inferExercisePrimaryMuscle } from "./fuelAllocator";
import { isCompoundMovement } from "./routineTransformer";
import { analyzeCompoundExerciseHistory } from "./strengthDiagnostics";

export interface DailyEnergyLedger {
  dateKey: string;
  currentWeightKg: number;
  weightSource: "hevy" | "local" | "onboarding";
  bmrKcal: number;
  baseNeatKcal: number;
  restingDailyBurnKcal: number;
  hevyLiftBurnKcal: number;
  extraActivityBurnKcal: number;
  totalBurnedTodayKcal: number;
  goalDailyDeltaKcal: number;
  recommendedIntakeKcal: number;
  consumedKcal: number;
  remainingIntakeKcal: number;
  netBalanceVsBurnKcal: number;
  goalReached?: boolean;
  weekdayKey?: WeekdayKey;
  isPlannedLiftDay?: boolean;
  /** Expected lift burn pre-credited on planned lift mornings before Hevy syncs so target stays stable all day */
  plannedLiftPreCreditKcal?: number;
  /** Effective lift burn included in today's target equation (actual synced Hevy burn when present, else planned pre-credit) */
  effectiveLiftBurnKcal: number;
  /** True when effectiveLiftBurnKcal comes from the morning planned lift pre-credit prior to Hevy sync */
  isLiftBurnPlanned: boolean;
  /** Single reconciling daily burn total (= restingDailyBurnKcal + effectiveLiftBurnKcal + extraActivityBurnKcal) */
  displayBurnKcal: number;
  /** True when both a Hevy cardio workout and a separate CutBulk cardio activity exist on the same date */
  cardioOverlapDetected?: boolean;
  /** Day-1 baseline goal delta kcal before mid-journey pace adaptation */
  baselineGoalDailyDeltaKcal?: number;
  macroTargets: NutrientProfile;
}

export interface JourneyCoachInsight {
  tone: "shoutout" | "motivate" | "neutral";
  /** True only when the coach line adds non-redundant guidance (shoutout or course correction) beyond the hero card */
  showOnToday: boolean;
  badge: string;
  headline: string;
  detail: string;
  progressPct: number;
  weeksElapsed: number;
  totalWeeks: number;
  projectedWeeklyDeltaKg: number;
  requiredWeeklyDeltaKg: number;
}

export interface SuggestedRoutineExerciseItem {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
  restSeconds: number;
  note?: string;
}

export interface JourneyRoutineRecommendation {
  sessionTitle: string;
  adaptationTag: string;
  estimatedMinutes: number;
  totalWorkingSets: number;
  sourceHevyRoutineId?: string;
  exercises: SuggestedRoutineExerciseItem[];
}

const KCAL_PER_KG_TISSUE = 7700;
const DEFAULT_WEIGHT_KG = 78;
const MAX_HEADLINE_CHARS = 72;
const MAX_DETAIL_CHARS = 115;

/**
 * Compendium of Physical Activities net METs (gross MET minus 1.0 resting MET)
 * so basal metabolic rate is never double-counted against daily resting expenditure.
 */
const NET_METS_BY_ACTIVITY: Record<
  ExtraActivityType,
  Record<ActivityIntensity, number>
> = {
  run: { easy: 6.2, moderate: 8.3, vigorous: 10.5 },
  walk: { easy: 2.2, moderate: 3.0, vigorous: 4.2 },
  cycle: { easy: 4.0, moderate: 6.0, vigorous: 8.5 },
  swim: { easy: 4.8, moderate: 6.8, vigorous: 8.8 },
  hiit: { easy: 5.5, moderate: 7.4, vigorous: 9.2 },
  sports: { easy: 4.5, moderate: 6.0, vigorous: 7.8 },
  other: { easy: 3.2, moderate: 4.6, vigorous: 6.0 },
};

const BASE_NEAT_MULTIPLIER: Record<DailyActivityLevel, number> = {
  sedentary: 0.2,
  lightly_active: 0.3,
  moderately_active: 0.42,
  very_active: 0.55,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) || value === 0 ? 0 : value;
}

function capCopy(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars - 1).trimEnd()}…`;
}

function formatSignedKg(kg: number): string {
  const clean = normalizeZero(round2(kg));
  return `${clean >= 0 ? "+" : ""}${clean.toFixed(2)} kg`;
}

function formatWeightForUnit(kg: number, unit: WeightUnit): string {
  const val = unit === "lbs" ? round1(kgToLbs(kg)) : round1(kg);
  return `${val} ${unit}`;
}

function formatSignedRateForUnit(weeklyKg: number, unit: WeightUnit): string {
  const raw = unit === "lbs" ? kgToLbs(weeklyKg) : weeklyKg;
  const clean = normalizeZero(round2(raw));
  return `${clean >= 0 ? "+" : ""}${clean.toFixed(2)} ${unit}`;
}

/**
 * Converts height in centimeters to imperial feet & whole inches (e.g. 178 cm -> 5 ft 10 in).
 */
export function cmToFeetInches(cm: number): { feet: number; inches: number } {
  const safeCm = clamp(Number.isFinite(cm) ? cm : 176, 120, 230);
  const totalInches = Math.round(safeCm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches - feet * 12;
  return { feet, inches };
}

/**
 * Converts imperial feet & inches to clamped centimeters (`[120, 230]`).
 */
export function feetInchesToCm(feet: number, inches: number): number {
  const f = Number.isFinite(feet) ? feet : 5;
  const ins = Number.isFinite(inches) ? inches : 9;
  const totalInches = Math.max(47, Math.min(90, f * 12 + ins));
  return clamp(Math.round(totalInches * 2.54), 120, 230);
}

export const WEEKDAY_KEYS: readonly WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const WEEKDAY_SHORT_LABELS: Record<WeekdayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

const DEFAULT_WEEKDAYS_BY_COUNT: Record<number, WeekdayKey[]> = {
  1: ["wed"],
  2: ["tue", "fri"],
  3: ["mon", "wed", "fri"],
  4: ["mon", "tue", "thu", "fri"],
  5: ["mon", "tue", "wed", "fri", "sat"],
  6: ["mon", "tue", "wed", "thu", "fri", "sat"],
  7: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
};

/**
 * Returns deterministic `"mon" .. "sun"` weekday key for a `YYYY-MM-DD` dateKey.
 */
export function getWeekdayKeyFromDateKey(dateKey: string): WeekdayKey {
  const [yStr, mStr, dStr] = dateKey.split("-");
  const y = Number.parseInt(yStr ?? "2026", 10);
  const m = Number.parseInt(mStr ?? "1", 10);
  const d = Number.parseInt(dStr ?? "1", 10);
  const utcDay = new Date(Date.UTC(y, Math.max(0, m - 1), d)).getUTCDay(); // 0=Sun..6=Sat
  return utcDay === 0 ? "sun" : WEEKDAY_KEYS[utcDay - 1];
}

/**
 * Resolves the user's planned lifting weekdays (explicit `plannedLiftWeekdays` when chosen,
 * else balanced weekday defaults from `plannedLiftDaysPerWeek`).
 */
export function resolvePlannedLiftWeekdays(phaseConfig: PhaseConfig): WeekdayKey[] {
  if (
    Array.isArray(phaseConfig.plannedLiftWeekdays) &&
    phaseConfig.plannedLiftWeekdays.length > 0
  ) {
    const set = new Set<WeekdayKey>(phaseConfig.plannedLiftWeekdays);
    return WEEKDAY_KEYS.filter((k) => set.has(k));
  }
  const count = clamp(Math.round(phaseConfig.plannedLiftDaysPerWeek || 4), 1, 7);
  return DEFAULT_WEEKDAYS_BY_COUNT[count] ?? DEFAULT_WEEKDAYS_BY_COUNT[4];
}

export function estimatePlannedLiftBurnKcal(
  sessionCapMinutes: number,
  weightKg: number
): number {
  const mins = clamp(sessionCapMinutes || 60, 30, 120);
  const w = clamp(weightKg || DEFAULT_WEIGHT_KG, 42, 160);
  return Math.round(clamp((mins / 60) * 3.4 * w, 140, 360));
}

function extractWorkoutDateKey(startTime: string): string {
  return startTime.slice(0, 10);
}

/**
 * Estimates net exercise energy expenditure above resting metabolism (never double-counting BMR).
 */
export function estimateExtraActivityBurn(params: {
  activityType: ExtraActivityType;
  durationMinutes: number;
  weightKg: number;
  intensity?: ActivityIntensity;
  distanceKm?: number;
}): number {
  if (!(params.durationMinutes > 0)) {
    return 0;
  }

  const mins = clamp(params.durationMinutes, 1, 600);
  const hours = mins / 60;
  const weightKg = clamp(params.weightKg || DEFAULT_WEIGHT_KG, 35, 250);
  const intensity: ActivityIntensity = params.intensity ?? "moderate";

  if (typeof params.distanceKm === "number" && params.distanceKm > 0) {
    const speedKmh = params.distanceKm / hours;

    if (params.activityType === "run") {
      // Margaria net running transport cost (~0.98 kcal/kg/km across standard running speeds),
      // tapering smoothly toward brisk walk-jog economy below 7 km/h and slight drag above 16 km/h.
      let netKcalPerKgKm = 0.98;
      if (speedKmh < 7) {
        netKcalPerKgKm = clamp(0.62 + ((speedKmh - 4) / 3) * 0.36, 0.55, 0.98);
      } else if (speedKmh > 16) {
        netKcalPerKgKm = clamp(0.98 + (speedKmh - 16) * 0.015, 0.98, 1.08);
      }

      const rawNetBurn = netKcalPerKgKm * weightKg * params.distanceKm;
      const minReasonableBurn = 2.5 * weightKg * hours;
      const maxReasonableBurn = 16.5 * weightKg * hours;
      return Math.max(1, Math.round(clamp(rawNetBurn, minReasonableBurn, maxReasonableBurn)));
    }

    if (params.activityType === "walk") {
      // Speed-adjusted Pandolf/ACSM net walking METs (~1.8 at 3 km/h, ~2.9 at 4.8 km/h, ~4.0 at 6 km/h, ~5.4 at 7.2 km/h)
      const walkNetMet = clamp(
        1.4 +
          0.52 * Math.max(0, speedKmh - 2.2) +
          0.08 * Math.max(0, speedKmh - 4.8) ** 2,
        1.5,
        6.8
      );
      return Math.max(1, Math.round(walkNetMet * weightKg * hours));
    }

    if (params.activityType === "cycle") {
      // Speed-adjusted Compendium net cycling METs (~3.2 at 13 km/h, ~6.0 at 20 km/h, ~8.6 at 25 km/h, ~11.5 at 30 km/h)
      const cycleNetMet = clamp(
        2.4 +
          0.32 * Math.max(0, speedKmh - 10) +
          0.015 * Math.max(0, speedKmh - 16) ** 2,
        2.4,
        14.0
      );
      return Math.max(1, Math.round(cycleNetMet * weightKg * hours));
    }
  }

  const netMet = NET_METS_BY_ACTIVITY[params.activityType][intensity];
  return Math.max(1, Math.round(netMet * weightKg * hours));
}

/**
 * Derives phase classification and muscle-preserving weekly/daily rate targets from a weight timeline.
 */
export function computeGoalRateFromTimeline(params: {
  startWeightKg: number;
  goalWeightKg: number;
  targetDurationWeeks: number;
}): {
  phaseType: PhaseConfig["phaseType"];
  weeklyDeltaKg: number;
  targetWeeklyRatePctBW: number;
  dailyDeltaKcal: number;
} {
  const startWeightKg = Math.max(35, params.startWeightKg || DEFAULT_WEIGHT_KG);
  const goalWeightKg = Math.max(35, params.goalWeightKg || startWeightKg);
  const weeks = Math.max(2, params.targetDurationWeeks || 26);

  const diffKg = goalWeightKg - startWeightKg;
  const phaseType: PhaseConfig["phaseType"] =
    diffKg < -0.75 ? "cut" : diffKg > 0.75 ? "lean_bulk" : "recomp";

  const rawWeeklyKg = diffKg / weeks;
  const rawPctBW = (rawWeeklyKg / startWeightKg) * 100;
  // Muscle-preserving physiological rate bounds: -1.00% BW/wk max cut, +0.55% BW/wk max lean bulk
  const clampedRawPctBW = clamp(rawPctBW, -1.0, 0.55);

  const effectiveWeeklyKg = (clampedRawPctBW / 100) * startWeightKg;
  const dailyDeltaKcal = normalizeZero(
    Math.round((effectiveWeeklyKg * KCAL_PER_KG_TISSUE) / 7)
  );

  return {
    phaseType,
    weeklyDeltaKg: normalizeZero(round2(effectiveWeeklyKg)),
    targetWeeklyRatePctBW: normalizeZero(round2(clampedRawPctBW)),
    dailyDeltaKcal,
  };
}

function resolveRelevantScaleEntries(
  scaleEntries: ScaleEntry[],
  dateKey: string
): ScaleEntry[] {
  const valid = scaleEntries.filter((e) => Boolean(e.dateKey) && e.weightKg > 0);
  if (valid.length === 0) return [];
  const upToDate = valid.filter((e) => e.dateKey <= dateKey);
  return upToDate.length > 0 ? upToDate : valid;
}

function resolveLatestCompositionEntry(
  relevantEntries: ScaleEntry[],
  currentWeightKg: number
): ScaleEntry | undefined {
  if (relevantEntries.length === 0) return undefined;
  const sorted = [...relevantEntries].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    if (sorted[i].leanMassKg !== undefined || sorted[i].fatPercent !== undefined) {
      return {
        ...sorted[i],
        weightKg: currentWeightKg > 0 ? currentWeightKg : sorted[i].weightKg,
      };
    }
  }
  return undefined;
}

function computeRestingBmrKcal(
  profile: LifterProfile,
  currentWeightKg: number,
  compositionEntry: ScaleEntry | undefined
): number {
  const lbmKg = resolveEffectiveLeanMassKg(compositionEntry);
  if (lbmKg !== undefined && lbmKg > 0) {
    return Math.max(900, Math.round(370 + 21.6 * lbmKg));
  }
  const sexOffset =
    profile.sex === "male" ? 5 : profile.sex === "female" ? -161 : -78;
  const rawMifflin =
    10 * currentWeightKg +
    6.25 * profile.heightCm -
    5 * profile.ageYears +
    sexOffset;
  return Math.max(900, Math.round(rawMifflin));
}

/**
 * Computes the complete daily metabolic energy ledger:
 * resting BMR + base NEAT (gently credibility-blended with observed non-exercise expenditure)
 * + net Hevy resistance burn + net extra cardio/sports burn -> goal-calibrated daily intake & macros.
 */
export function computeDailyEnergyLedger(params: {
  state: CutBulkAppState;
  dateKey: string;
  templatesById: Record<string, HevyExerciseTemplate>;
}): DailyEnergyLedger {
  const { state, dateKey } = params;
  const templatesById = params.templatesById ?? {};

  // 1. Resolve smoothed currentWeightKg & weightSource
  const relevantScale = resolveRelevantScaleEntries(state.scaleEntries, dateKey);
  let currentWeightKg: number;
  let weightSource: DailyEnergyLedger["weightSource"];

  if (relevantScale.length > 0) {
    const ewma = computeEwmaWeightSeries(relevantScale);
    currentWeightKg =
      ewma.length > 0
        ? round2(ewma[ewma.length - 1].trendWeightKg)
        : round2(relevantScale[relevantScale.length - 1].weightKg);
    weightSource = state.scaleEntries.some((e) => e.source === "hevy")
      ? "hevy"
      : "local";
  } else {
    const onboardingWeight =
      state.profile.baselineWeightKg ??
      state.phaseConfig.startWeightKg ??
      DEFAULT_WEIGHT_KG;
    currentWeightKg = round2(onboardingWeight > 0 ? onboardingWeight : DEFAULT_WEIGHT_KG);
    weightSource = "onboarding";
  }

  // 2. Compute BMR (Katch-McArdle when LBM/fat% exists in scaleEntries, else Mifflin-St Jeor)
  const compositionEntry = resolveLatestCompositionEntry(relevantScale, currentWeightKg);
  const bmrKcal = computeRestingBmrKcal(state.profile, currentWeightKg, compositionEntry);

  // 3. Base non-exercise NEAT + gentle adaptive TDEE non-exercise blending when credibility > 0.25
  const activityLevel: DailyActivityLevel =
    state.profile.dailyActivityLevel ?? "lightly_active";
  const neatMultiplier = BASE_NEAT_MULTIPLIER[activityLevel] ?? 0.3;
  const priorBaseNeatKcal = Math.round(bmrKcal * neatMultiplier);
  const priorRestingBurnKcal = bmrKcal + priorBaseNeatKcal;

  let restingDailyBurnKcal = priorRestingBurnKcal;

  if (relevantScale.length >= 2 && state.mealLogs.length >= 6) {
    const adaptive = computeAdaptiveTdee({
      profile: state.profile,
      phaseConfig: state.phaseConfig,
      scaleEntries: state.scaleEntries,
      mealLogs: state.mealLogs,
      confirmedLowCalorieDateKeys: state.confirmedLowCalorieDateKeys,
      incompleteLogDateKeys: state.incompleteLogDateKeys,
      referenceDateKey: dateKey,
    });

    if (adaptive.credibilityWeight > 0.25 && adaptive.observedTdeeKcal !== null) {
      const windowStartKey = addDaysToDateKey(dateKey, -13);
      let exerciseBurn14Kcal = 0;
      const overrides14 = state.hevyWorkoutBurnOverrides ?? {};

      for (const workout of state.hevyWorkouts) {
        const wkDate = extractWorkoutDateKey(workout.start_time);
        if (wkDate >= windowStartKey && wkDate <= dateKey) {
          const overrideKcal = overrides14[workout.id];
          exerciseBurn14Kcal +=
            typeof overrideKcal === "number" && overrideKcal >= 0
              ? overrideKcal
              : analyzeHevyWorkoutEnergy({
                  workout,
                  bodyWeightKg: currentWeightKg,
                  templatesById,
                }).estimatedNetLiftBurnKcal;
        }
      }

      for (const act of state.extraActivities ?? []) {
        if (act.dateKey >= windowStartKey && act.dateKey <= dateKey) {
          exerciseBurn14Kcal += Math.max(0, act.caloriesBurned);
        }
      }

      const meanDailyExercise14 = exerciseBurn14Kcal / 14;
      const observedNonExerciseKcal = clamp(
        adaptive.observedTdeeKcal - meanDailyExercise14,
        Math.round(bmrKcal * 1.08),
        Math.round(bmrKcal * 1.85)
      );

      const blendWeight = clamp((adaptive.credibilityWeight - 0.25) * 0.6, 0, 0.45);
      const blendedResting =
        (1 - blendWeight) * priorRestingBurnKcal +
        blendWeight * observedNonExerciseKcal;

      restingDailyBurnKcal = Math.max(
        Math.round(bmrKcal * 1.08),
        Math.round(
          clamp(blendedResting, priorRestingBurnKcal - 220, priorRestingBurnKcal + 220)
        )
      );
    }
  }

  const baseNeatKcal = Math.max(0, restingDailyBurnKcal - bmrKcal);

  // 4. Today's net Hevy resistance training burn (with optional user override) + net extra activity burn
  const todayHevyWorkouts = state.hevyWorkouts.filter(
    (w) => extractWorkoutDateKey(w.start_time) === dateKey
  );
  const burnOverrides = state.hevyWorkoutBurnOverrides ?? {};
  let hevyHasCardioToday = false;

  const hevyLiftBurnKcal = Math.round(
    todayHevyWorkouts.reduce((sum, workout) => {
      const analysis = analyzeHevyWorkoutEnergy({
        workout,
        bodyWeightKg: currentWeightKg,
        templatesById,
      });
      if (
        analysis.hasCardioExercises ||
        /run|jog|cardio|cycle|bike|swim|hiit|walk|treadmill/i.test(workout.title)
      ) {
        hevyHasCardioToday = true;
      }
      const overrideVal = burnOverrides[workout.id];
      const kcal =
        typeof overrideVal === "number" && Number.isFinite(overrideVal) && overrideVal >= 0
          ? overrideVal
          : analysis.estimatedNetLiftBurnKcal;
      return sum + kcal;
    }, 0)
  );

  const todayExtras = (state.extraActivities ?? []).filter((a) => a.dateKey === dateKey);
  const extraActivityBurnKcal = Math.round(
    todayExtras.reduce((sum, a) => sum + Math.max(0, a.caloriesBurned), 0)
  );

  const hasSeparateCardioExtra = todayExtras.some(
    (a) =>
      !a.id.startsWith("lift_session_") &&
      !/session burn|lift/i.test(a.title) &&
      ["run", "walk", "cycle", "swim", "hiit", "sports"].includes(a.activityType)
  );
  const cardioOverlapDetected = hevyHasCardioToday && hasSeparateCardioExtra;

  const weekdayKey = getWeekdayKeyFromDateKey(dateKey);
  const plannedWeekdays = resolvePlannedLiftWeekdays(state.phaseConfig);
  const isPlannedLiftDay = plannedWeekdays.includes(weekdayKey);
  const hasExplicitLiftSchedule =
    Array.isArray(state.phaseConfig.plannedLiftWeekdays) &&
    state.phaseConfig.plannedLiftWeekdays.length > 0;
  const hasLoggedLiftSessionToday =
    todayHevyWorkouts.length > 0 ||
    todayExtras.some(
      (a) => a.id.startsWith("lift_session_") || /session burn/i.test(a.title)
    );

  // Pre-credit expected lift burn on scheduled lift mornings before Hevy syncs so target never jumps mid-day
  const plannedLiftPreCreditKcal =
    hasExplicitLiftSchedule && isPlannedLiftDay && !hasLoggedLiftSessionToday
      ? estimatePlannedLiftBurnKcal(state.phaseConfig.sessionCapMinutes || 60, currentWeightKg)
      : 0;

  const totalBurnedTodayKcal =
    restingDailyBurnKcal + hevyLiftBurnKcal + extraActivityBurnKcal;

  // 5. Goal daily calorie delta from timeline weights (when present) or targetWeeklyRatePctBW
  const timelineStartKg =
    state.phaseConfig.startWeightKg ??
    (state.phaseConfig.targetDurationWeeks !== undefined
      ? state.profile.baselineWeightKg
      : undefined);
  const timelineGoalKg = state.phaseConfig.goalWeightKg;

  let goalDailyDeltaKcal: number;
  let baselineGoalDailyDeltaKcal: number;
  let effectivePhaseType: PhaseConfig["phaseType"] = state.phaseConfig.phaseType;
  let goalReached = false;

  if (
    typeof timelineStartKg === "number" &&
    timelineStartKg > 0 &&
    typeof timelineGoalKg === "number" &&
    timelineGoalKg > 0
  ) {
    const initialPlan = computeGoalRateFromTimeline({
      startWeightKg: timelineStartKg,
      goalWeightKg: timelineGoalKg,
      targetDurationWeeks: state.phaseConfig.targetDurationWeeks ?? 26,
    });
    baselineGoalDailyDeltaKcal = initialPlan.dailyDeltaKcal;

    const isCutGoal = timelineGoalKg < timelineStartKg - 0.75;
    const isBulkGoal = timelineGoalKg > timelineStartKg + 0.75;

    if (
      relevantScale.length > 0 &&
      ((isCutGoal && currentWeightKg <= timelineGoalKg + 0.2) ||
        (isBulkGoal && currentWeightKg >= timelineGoalKg - 0.2))
    ) {
      goalReached = true;
      goalDailyDeltaKcal = 0;
      effectivePhaseType = "recomp";
    } else if (relevantScale.length > 0 && state.phaseConfig.startedAtDateKey) {
      const totalWeeks = Math.max(2, state.phaseConfig.targetDurationWeeks ?? 26);
      const elapsedDays = Math.max(
        0,
        daysBetweenDateKeys(state.phaseConfig.startedAtDateKey, dateKey)
      );
      const elapsedWeeks = elapsedDays / 7;
      if (elapsedWeeks >= 1) {
        const remainingWeeks = Math.max(4, round1(totalWeeks - elapsedWeeks));
        const dynamicTimeline = computeGoalRateFromTimeline({
          startWeightKg: currentWeightKg,
          goalWeightKg: timelineGoalKg,
          targetDurationWeeks: remainingWeeks,
        });
        goalDailyDeltaKcal = dynamicTimeline.dailyDeltaKcal;
        effectivePhaseType = dynamicTimeline.phaseType;
      } else {
        goalDailyDeltaKcal = initialPlan.dailyDeltaKcal;
        effectivePhaseType = initialPlan.phaseType;
      }
    } else {
      goalDailyDeltaKcal = initialPlan.dailyDeltaKcal;
      effectivePhaseType = initialPlan.phaseType;
    }
  } else {
    const clampedPct = clamp(state.phaseConfig.targetWeeklyRatePctBW, -1.0, 0.55);
    const weeklyDeltaKg = (clampedPct / 100) * currentWeightKg;
    goalDailyDeltaKcal = normalizeZero(
      Math.round((weeklyDeltaKg * KCAL_PER_KG_TISSUE) / 7)
    );
    baselineGoalDailyDeltaKcal = goalDailyDeltaKcal;
  }

  // 6. Muscle-sparing intake floor & stable plan-based daily intake target
  const muscleSparingFloorKcal = Math.max(1200, Math.round(bmrKcal * 0.85));
  const effectiveLiftBurnKcal =
    hevyLiftBurnKcal > 0 ? hevyLiftBurnKcal : plannedLiftPreCreditKcal;
  const isLiftBurnPlanned =
    hevyLiftBurnKcal === 0 && plannedLiftPreCreditKcal > 0;
  const effectiveBurnForTarget = totalBurnedTodayKcal + plannedLiftPreCreditKcal;
  const displayBurnKcal = Math.round(effectiveBurnForTarget);
  const recommendedIntakeKcal = Math.max(
    muscleSparingFloorKcal,
    Math.round(effectiveBurnForTarget + goalDailyDeltaKcal)
  );

  const todayMeals = state.mealLogs.filter((m) => m.dateKey === dateKey);
  const consumedKcal = Math.round(
    todayMeals.reduce((sum, m) => sum + Math.max(0, m.totalNutrients.calories), 0)
  );
  const remainingIntakeKcal = normalizeZero(
    Math.round(recommendedIntakeKcal - consumedKcal)
  );
  const netBalanceVsBurnKcal = normalizeZero(
    Math.round(consumedKcal - totalBurnedTodayKcal)
  );

  // 7. Muscle-preserving daily macro & micronutrient targets (guaranteed 4P + 4C + 9F <= recommendedIntakeKcal)
  const isCut = effectivePhaseType === "cut" || goalDailyDeltaKcal <= -150;
  const proteinPerKg = isCut ? 2.1 : 1.85;
  let proteinG = clamp(
    Math.round(proteinPerKg * currentWeightKg),
    Math.round(1.5 * currentWeightKg),
    260
  );
  let fatG = Math.max(40, Math.round(0.8 * currentWeightKg));
  const minCarbsG = 45;
  if (4 * proteinG + 9 * fatG + 4 * minCarbsG > recommendedIntakeKcal) {
    fatG = Math.max(35, Math.round(0.65 * currentWeightKg));
    if (4 * proteinG + 9 * fatG + 4 * minCarbsG > recommendedIntakeKcal) {
      proteinG = Math.max(
        Math.min(proteinG, Math.round(1.6 * currentWeightKg)),
        Math.floor((recommendedIntakeKcal - 9 * fatG - 4 * minCarbsG) / 4)
      );
      if (4 * proteinG + 9 * fatG + 4 * minCarbsG > recommendedIntakeKcal) {
        fatG = Math.max(
          28,
          Math.floor((recommendedIntakeKcal - 4 * proteinG - 4 * minCarbsG) / 9)
        );
      }
    }
  }
  const carbsG = Math.max(
    minCarbsG,
    Math.round((recommendedIntakeKcal - 4 * proteinG - 9 * fatG) / 4)
  );
  const fiberG = clamp(Math.round((recommendedIntakeKcal / 1000) * 14), 22, 48);

  const microScale = clamp(
    recommendedIntakeKcal / DEFAULT_LIFTER_TARGETS.calories,
    0.85,
    1.35
  );
  const activeSessionToday = hevyLiftBurnKcal + extraActivityBurnKcal >= 200;
  const electrolyteBoost = activeSessionToday ? 1.1 : 1.0;

  const macroTargets: NutrientProfile = {
    calories: recommendedIntakeKcal,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    ironMg: state.profile.sex === "male" ? 11 : round1(DEFAULT_LIFTER_TARGETS.ironMg),
    calciumMg: Math.round(
      DEFAULT_LIFTER_TARGETS.calciumMg * clamp(microScale, 1.0, 1.2)
    ),
    vitaminB12Mcg: round1(DEFAULT_LIFTER_TARGETS.vitaminB12Mcg),
    vitaminCMg: Math.round(DEFAULT_LIFTER_TARGETS.vitaminCMg * microScale),
    sodiumMg: Math.round(DEFAULT_LIFTER_TARGETS.sodiumMg * electrolyteBoost),
    potassiumMg: Math.round(DEFAULT_LIFTER_TARGETS.potassiumMg * electrolyteBoost),
    saturatedFatG: Math.max(14, Math.round(fatG * 0.28)),
    sugarG: Math.max(24, Math.round(DEFAULT_LIFTER_TARGETS.sugarG * microScale)),
  };

  return {
    dateKey,
    currentWeightKg,
    weightSource,
    bmrKcal,
    baseNeatKcal,
    restingDailyBurnKcal,
    hevyLiftBurnKcal,
    extraActivityBurnKcal,
    totalBurnedTodayKcal,
    goalDailyDeltaKcal,
    recommendedIntakeKcal,
    consumedKcal,
    remainingIntakeKcal,
    netBalanceVsBurnKcal,
    goalReached,
    weekdayKey,
    isPlannedLiftDay,
    plannedLiftPreCreditKcal,
    effectiveLiftBurnKcal,
    isLiftBurnPlanned,
    displayBurnKcal,
    cardioOverlapDetected,
    baselineGoalDailyDeltaKcal,
    macroTargets,
  };
}

export function deriveExerciseHistoryFromWorkouts(
  hevyWorkouts: readonly HevyWorkout[],
  existingHistoryById?: Record<string, HevyExerciseHistoryEntry[]>
): Record<string, HevyExerciseHistoryEntry[]> {
  const merged: Record<string, HevyExerciseHistoryEntry[]> = {};
  const seenKeys = new Set<string>();

  if (existingHistoryById) {
    for (const [tplId, list] of Object.entries(existingHistoryById)) {
      if (!Array.isArray(list) || list.length === 0) continue;
      merged[tplId] = [...list];
      list.forEach((e, idx) => {
        seenKeys.add(`${tplId}::${e.workout_id}::${idx}::${e.weight_kg ?? 0}::${e.reps ?? 0}`);
      });
    }
  }

  for (const wk of hevyWorkouts) {
    for (const ex of wk.exercises) {
      const tplId = ex.exercise_template_id;
      if (!tplId) continue;
      if (!merged[tplId]) merged[tplId] = [];
      ex.sets.forEach((s, idx) => {
        const key = `${tplId}::${wk.id}::${idx}::${s.weight_kg ?? 0}::${s.reps ?? 0}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        merged[tplId]!.push({
          workout_id: wk.id,
          workout_title: ex.title ?? wk.title,
          workout_start_time: wk.start_time,
          workout_end_time: wk.end_time,
          exercise_template_id: tplId,
          weight_kg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          distance_meters: s.distance_meters ?? null,
          duration_seconds: s.duration_seconds ?? null,
          rpe: s.rpe ?? null,
          custom_metric: s.custom_metric ?? null,
          set_type: s.type ?? "normal",
        });
      });
    }
  }

  return merged;
}

function collectCompoundDiagnostics(
  exerciseHistoryById: Record<string, HevyExerciseHistoryEntry[]> | undefined,
  templatesById: Record<string, HevyExerciseTemplate>,
  hevyWorkouts: readonly HevyWorkout[] = []
): CompoundLiftDiagnostic[] {
  const combined = deriveExerciseHistoryFromWorkouts(hevyWorkouts, exerciseHistoryById);
  const diagnostics: CompoundLiftDiagnostic[] = [];
  for (const [templateId, entries] of Object.entries(combined)) {
    if (!entries || entries.length === 0) continue;
    const template = templatesById[templateId];
    const title = template?.title ?? entries[0]?.workout_title ?? templateId;
    const primary = inferExercisePrimaryMuscle(templateId, title, templatesById);
    if (!isCompoundMovement(primary, title, template)) continue;
    const diag = analyzeCompoundExerciseHistory({
      exerciseTemplateId: templateId,
      exerciseTitle: title,
      entries,
    });
    if (diag.exposuresAnalyzed > 0 && diag.latestE1rmKg > 0) {
      diagnostics.push(diag);
    }
  }
  return diagnostics;
}

/**
 * Evaluates journey pace, daily calories/protein, workouts, and compound lift retention
 * to emit a concise, jargon-free shoutout, constructive motivation, or neutral prompt.
 */
export function evaluateJourneyCoachInsight(params: {
  state: CutBulkAppState;
  ledger: DailyEnergyLedger;
  dateKey: string;
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
  templatesById: Record<string, HevyExerciseTemplate>;
}): JourneyCoachInsight {
  const { state, ledger, dateKey } = params;
  const templatesById = params.templatesById ?? {};

  const totalWeeks = Math.max(2, state.phaseConfig.targetDurationWeeks ?? 26);
  const startDateKey = state.phaseConfig.startedAtDateKey || dateKey;
  const elapsedDays = Math.max(0, daysBetweenDateKeys(startDateKey, dateKey));
  const weeksElapsed = normalizeZero(round1(elapsedDays / 7));

  const relevantScale = resolveRelevantScaleEntries(state.scaleEntries, dateKey);
  const ewmaSeries = computeEwmaWeightSeries(relevantScale);
  const earliestScaleKg = ewmaSeries[0]?.rawWeightKg;

  const startWeightKg =
    state.phaseConfig.startWeightKg ??
    state.profile.baselineWeightKg ??
    earliestScaleKg ??
    ledger.currentWeightKg;

  const goalWeightKg =
    state.phaseConfig.goalWeightKg ??
    (state.phaseConfig.phaseType === "cut"
      ? round2(startWeightKg * 0.92)
      : state.phaseConfig.phaseType === "lean_bulk"
        ? round2(startWeightKg * 1.05)
        : startWeightKg);

  const totalGoalDeltaKg = goalWeightKg - startWeightKg;
  let progressPct = 0;
  if (Math.abs(totalGoalDeltaKg) >= 0.5) {
    const achievedDeltaKg = ledger.currentWeightKg - startWeightKg;
    progressPct = clamp(
      Math.round((achievedDeltaKg / totalGoalDeltaKg) * 100),
      0,
      100
    );
  } else {
    progressPct = clamp(Math.round((weeksElapsed / totalWeeks) * 100), 0, 100);
  }

  // Required weekly delta toward goal weight across remaining timeline
  let requiredWeeklyDeltaKg: number;
  if (state.phaseConfig.goalWeightKg !== undefined && Math.abs(totalGoalDeltaKg) >= 0.5) {
    const remainingWeeks = Math.max(1, totalWeeks - weeksElapsed);
    const remainingDeltaKg =
      weeksElapsed === 0
        ? totalGoalDeltaKg
        : goalWeightKg - ledger.currentWeightKg;
    const rawRequired =
      weeksElapsed === 0
        ? totalGoalDeltaKg / totalWeeks
        : remainingDeltaKg / remainingWeeks;
    requiredWeeklyDeltaKg = normalizeZero(
      round2(
        clamp(
          rawRequired,
          -0.01 * ledger.currentWeightKg,
          0.0055 * ledger.currentWeightKg
        )
      )
    );
  } else {
    requiredWeeklyDeltaKg = normalizeZero(
      round2((ledger.goalDailyDeltaKcal * 7) / KCAL_PER_KG_TISSUE)
    );
  }

  const plannedWeeklyKg = normalizeZero(
    round2((ledger.goalDailyDeltaKcal * 7) / KCAL_PER_KG_TISSUE)
  );

  // Today & trailing 7-day nutrition + workout facts
  const todayMeals = state.mealLogs.filter((m) => m.dateKey === dateKey);
  const consumedProteinG = round1(
    todayMeals.reduce((sum, m) => sum + Math.max(0, m.totalNutrients.proteinG), 0)
  );
  const targetProteinG = Math.max(1, ledger.macroTargets.proteinG);
  const proteinRatio = consumedProteinG / targetProteinG;

  const todayWorkouts = state.hevyWorkouts.filter(
    (w) => extractWorkoutDateKey(w.start_time) === dateKey
  );
  const todayExtras = (state.extraActivities ?? []).filter(
    (a) => a.dateKey === dateKey
  );
  const didTrainToday = todayWorkouts.length > 0 || todayExtras.length > 0;

  // Trailing 7-day logged intake average (for completed prior days + today if complete)
  const kcalByDay7 = new Map<string, number>();
  for (let i = 0; i < 7; i += 1) {
    const dk = addDaysToDateKey(dateKey, -i);
    const daySum = state.mealLogs
      .filter((m) => m.dateKey === dk)
      .reduce((s, m) => s + Math.max(0, m.totalNutrients.calories), 0);
    if (daySum >= 0.45 * ledger.recommendedIntakeKcal) {
      kcalByDay7.set(dk, daySum);
    }
  }
  const trailing7AvgKcal =
    kcalByDay7.size > 0
      ? Array.from(kcalByDay7.values()).reduce((a, b) => a + b, 0) / kcalByDay7.size
      : null;

  // Projected weekly delta from multi-day EWMA velocity when available, else trailing energy balance
  const ewmaSpanDays =
    ewmaSeries.length >= 2
      ? daysBetweenDateKeys(
          ewmaSeries[0].dateKey,
          ewmaSeries[ewmaSeries.length - 1].dateKey
        )
      : 0;
  const velocity = computeWeeklyWeightVelocity(ewmaSeries);

  let projectedWeeklyDeltaKg = 0;
  if (ewmaSeries.length >= 2 && ewmaSpanDays >= 4) {
    projectedWeeklyDeltaKg = normalizeZero(velocity.weeklyChangeKg);
  } else if (trailing7AvgKcal !== null) {
    const estDailyDelta = trailing7AvgKcal - ledger.displayBurnKcal;
    projectedWeeklyDeltaKg = normalizeZero(
      round2((estDailyDelta * 7) / KCAL_PER_KG_TISSUE)
    );
  }

  const effectivePhase: PhaseConfig["phaseType"] =
    ledger.goalDailyDeltaKcal <= -150
      ? "cut"
      : ledger.goalDailyDeltaKcal >= 150
        ? "lean_bulk"
        : state.phaseConfig.phaseType;

  const intakeDiffKcal = ledger.consumedKcal - ledger.recommendedIntakeKcal;
  const intakePctDiff =
    Math.abs(intakeDiffKcal) / Math.max(1, ledger.recommendedIntakeKcal);

  // Strength diagnostics check
  const compoundDiagnostics = collectCompoundDiagnostics(
    params.exerciseHistoryById,
    templatesById,
    state.hevyWorkouts
  );
  const dippingCompounds = compoundDiagnostics.filter(
    (d) =>
      d.status === "dipping" ||
      (d.exposuresAnalyzed >= 2 &&
        d.e1rmDeltaPct <= -2.0 &&
        d.latestFatigueDropOffRatio >= 0.3)
  );

  // Multi-week weight trend check (within +-20% of planned weekly pace)
  const referencePaceKg =
    Math.abs(plannedWeeklyKg) >= 0.1 ? plannedWeeklyKg : requiredWeeklyDeltaKg;
  const hasMultiWeekTrendOnPace =
    ewmaSeries.length >= 3 &&
    ewmaSpanDays >= 10 &&
    Math.abs(referencePaceKg) >= 0.1 &&
    Math.sign(velocity.weeklyChangeKg) === Math.sign(referencePaceKg) &&
    Math.abs(velocity.weeklyChangeKg - referencePaceKg) <=
      Math.abs(referencePaceKg) * 0.2 + 0.02;

  const unit: WeightUnit = state.profile.weightUnit ?? "kg";
  const goalLabel = formatWeightForUnit(goalWeightKg, unit);
  const isGoalReached =
    Boolean(ledger.goalReached) ||
    (relevantScale.length > 0 &&
      Math.abs(totalGoalDeltaKg) >= 0.75 &&
      progressPct >= 100 &&
      ((totalGoalDeltaKg < 0 && ledger.currentWeightKg <= goalWeightKg + 0.2) ||
        (totalGoalDeltaKg > 0 && ledger.currentWeightKg >= goalWeightKg - 0.2)));

  // 2-week plateau detector (when >=3 weeks into cut/bulk and scale velocity < 0.08 kg/wk for >=10 days)
  const hasTwoWeekPlateau =
    !isGoalReached &&
    weeksElapsed >= 3 &&
    ewmaSeries.length >= 3 &&
    ewmaSpanDays >= 10 &&
    Math.abs(totalGoalDeltaKg) >= 1.0 &&
    Math.abs(velocity.weeklyChangeKg) < 0.08;

  const makeResult = (
    tone: JourneyCoachInsight["tone"],
    badge: string,
    headline: string,
    detail: string
  ): JourneyCoachInsight => ({
    tone,
    showOnToday: tone !== "neutral",
    badge,
    headline: capCopy(headline, MAX_HEADLINE_CHARS),
    detail: capCopy(detail, MAX_DETAIL_CHARS),
    progressPct,
    weeksElapsed,
    totalWeeks,
    projectedWeeklyDeltaKg,
    requiredWeeklyDeltaKg,
  });

  // ---------------------------------------------------------------------------
  // 0. Goal Reached Celebration (auto-landed on maintenance)
  // ---------------------------------------------------------------------------
  if (isGoalReached) {
    return makeResult(
      "shoutout",
      "Goal reached",
      `Goal weight (${goalLabel}) reached — target shifted to maintenance.`,
      `Hold ${ledger.recommendedIntakeKcal} kcal & ${targetProteinG}g protein, or set your next goal.`
    );
  }

  // ---------------------------------------------------------------------------
  // 1. Constructive Motivations (course-correction triggers)
  // ---------------------------------------------------------------------------
  if (effectivePhase === "cut" && intakeDiffKcal > 200) {
    const overKcal = Math.round(intakeDiffKcal);
    const walkKcalPerMin = Math.max(3.2, (3.0 * ledger.currentWeightKg) / 60);
    const walkMins = clamp(Math.round(overKcal / walkKcalPerMin), 15, 60);
    return makeResult(
      "motivate",
      "Pace check",
      `${overKcal} kcal above target — a ${walkMins}-min walk keeps your pace.`,
      `Or go lighter at your next meal to stay right on your ${goalLabel} cut timeline.`
    );
  }

  if (effectivePhase === "cut" && dippingCompounds.length > 0) {
    const primaryDip = dippingCompounds[0].exerciseTitle.replace(/\s*\(.*\)/, "");
    return makeResult(
      "motivate",
      "Muscle shield",
      "Strength dipped on recent lifts — trimmed fatigue sets to protect muscle.",
      `Keep top weight on ${primaryDip}, drop 1 late set, and hit ${targetProteinG}g protein today.`
    );
  }

  if (
    todayMeals.length > 0 &&
    ledger.consumedKcal > 0.65 * ledger.recommendedIntakeKcal &&
    proteinRatio < 0.65
  ) {
    const neededProteinG = Math.max(15, Math.round(targetProteinG - consumedProteinG));
    return makeResult(
      "motivate",
      "Protein focus",
      "Protein is running low — add lean protein next meal to protect muscle.",
      `${Math.round(consumedProteinG)}g of ${targetProteinG}g logged so far — add ~${neededProteinG}g lean protein today.`
    );
  }

  if (
    effectivePhase === "lean_bulk" &&
    ((todayMeals.length > 0 &&
      ledger.consumedKcal < 0.7 * ledger.recommendedIntakeKcal) ||
      (kcalByDay7.size >= 3 &&
        trailing7AvgKcal !== null &&
        trailing7AvgKcal < 0.8 * ledger.recommendedIntakeKcal &&
        ledger.consumedKcal < 0.85 * ledger.recommendedIntakeKcal))
  ) {
    const gapKcal = Math.max(
      200,
      Math.round(
        todayMeals.length > 0
          ? ledger.recommendedIntakeKcal - ledger.consumedKcal
          : ledger.recommendedIntakeKcal - (trailing7AvgKcal ?? 0)
      )
    );
    return makeResult(
      "motivate",
      "Fuel growth",
      `${gapKcal} kcal short of bulk target — add carbs and protein today.`,
      `Consistent daily fuel powers new reps toward your ${goalLabel} lean bulk goal.`
    );
  }

  // Crash-deficit / post-workout under-fueling guard (prevents green shoutout on 300 kcal + workout!)
  if (
    didTrainToday &&
    todayMeals.length > 0 &&
    ledger.consumedKcal < 0.45 * ledger.recommendedIntakeKcal &&
    (todayMeals.length >= 2 || todayMeals.some((m) => m.mealSlot === "dinner"))
  ) {
    const remKcal = Math.max(0, ledger.remainingIntakeKcal);
    const remProt = Math.max(0, Math.round(targetProteinG - consumedProteinG));
    return makeResult(
      "motivate",
      "Refuel muscle",
      `Intake is far below target after training — add ${remProt}g protein.`,
      `${remKcal} kcal remaining today to protect muscle recovery toward ${goalLabel}.`
    );
  }

  if (hasTwoWeekPlateau && todayMeals.length === 0 && !didTrainToday) {
    return totalGoalDeltaKg < 0
      ? makeResult(
          "motivate",
          "Plateau check",
          "Scale held flat over 2 weeks — tighten portions or add a daily walk.",
          `Aim closely for ${ledger.recommendedIntakeKcal} kcal and ${targetProteinG}g protein toward ${goalLabel}.`
        )
      : makeResult(
          "motivate",
          "Plateau check",
          "Scale held flat over 2 weeks — hit your full calorie target daily.",
          `Aim for ${ledger.recommendedIntakeKcal} kcal and ${targetProteinG}g protein toward ${goalLabel}.`
        );
  }

  // ---------------------------------------------------------------------------
  // 2. Earned Shoutouts (wins & consistency)
  // ---------------------------------------------------------------------------
  if (
    didTrainToday &&
    todayMeals.length > 0 &&
    intakePctDiff <= 0.12 &&
    proteinRatio >= 0.75
  ) {
    const activeBurn = ledger.hevyLiftBurnKcal + ledger.extraActivityBurnKcal;
    return makeResult(
      "shoutout",
      "Locked in",
      "Strong work — workout logged and daily fuel right on target.",
      `${activeBurn} kcal active burn covered with ${Math.round(consumedProteinG)}g protein for recovery.`
    );
  }

  if (todayMeals.length > 0 && intakePctDiff <= 0.12 && proteinRatio >= 0.85) {
    return makeResult(
      "shoutout",
      "On pace",
      "Right on pace — calories and muscle-protecting protein locked in.",
      `${ledger.consumedKcal} of ${ledger.recommendedIntakeKcal} kcal and ${Math.round(consumedProteinG)}g protein logged today.`
    );
  }

  if (hasMultiWeekTrendOnPace) {
    const wkLabel = Math.max(1, Math.round(weeksElapsed));
    return makeResult(
      "shoutout",
      `Week ${wkLabel} · On pace`,
      "Weight trend is tracking right on pace with your goal timeline.",
      `Averaging ${formatSignedRateForUnit(velocity.weeklyChangeKg, unit)}/wk vs ${formatSignedRateForUnit(referencePaceKg, unit)}/wk target (${progressPct}% to ${goalLabel}).`
    );
  }

  if (
    didTrainToday &&
    ledger.consumedKcal <= 1.12 * ledger.recommendedIntakeKcal
  ) {
    const activeBurn = ledger.hevyLiftBurnKcal + ledger.extraActivityBurnKcal;
    return makeResult(
      "shoutout",
      "Session done",
      `Strong work — +${activeBurn} kcal active burn added to today's budget.`,
      `${Math.max(0, ledger.remainingIntakeKcal)} kcal and ${Math.max(0, Math.round(targetProteinG - consumedProteinG))}g protein left to fuel recovery.`
    );
  }

  // ---------------------------------------------------------------------------
  // 3. Neutral (fresh day before meals/workouts, or mid-day progress)
  // ---------------------------------------------------------------------------
  if (todayMeals.length === 0 && !didTrainToday) {
    const dayBadge =
      weeksElapsed >= 1
        ? `Week ${Math.max(1, Math.ceil(weeksElapsed))}`
        : `Day ${Math.max(1, elapsedDays + 1)}`;
    return makeResult(
      "neutral",
      dayBadge,
      `Today's target: ${ledger.recommendedIntakeKcal} kcal and ${targetProteinG}g protein.`,
      `Calibrated to ${ledger.displayBurnKcal} kcal daily burn toward ${goalLabel}.`
    );
  }

  if (intakePctDiff <= 0.12 && proteinRatio < 0.85) {
    const remProt = Math.max(10, Math.round(targetProteinG - consumedProteinG));
    return makeResult(
      "motivate",
      "Close to target",
      `Calories on pace — add ${remProt}g lean protein to hit your muscle goal.`,
      `${ledger.consumedKcal} kcal and ${Math.round(consumedProteinG)}g of ${targetProteinG}g protein logged today.`
    );
  }

  if (intakeDiffKcal > 200) {
    const overKcal = Math.round(intakeDiffKcal);
    return makeResult(
      "motivate",
      "Pace check",
      `${overKcal} kcal above today's target — ease up slightly next meal.`,
      `${ledger.consumedKcal} kcal logged against ${ledger.recommendedIntakeKcal} kcal target today.`
    );
  }

  const remKcal = Math.max(0, ledger.remainingIntakeKcal);
  const remProtein = Math.max(0, Math.round(targetProteinG - consumedProteinG));
  return makeResult(
    "neutral",
    "In progress",
    `${remKcal} kcal left today — ${remProtein}g protein remaining.`,
    `${ledger.consumedKcal} of ${ledger.recommendedIntakeKcal} kcal logged against ${ledger.displayBurnKcal} kcal burned.`
  );
}

interface CatalogSplitSlot {
  preferredIds: string[];
  muscles: HevyMuscleGroup[];
  preferCompound: boolean;
}

interface CatalogSplitBlueprint {
  sessionTitle: string;
  primaryFocus: "upper" | "lower";
  slots: CatalogSplitSlot[];
}

const FOUR_DAY_CATALOG_SPLITS: readonly CatalogSplitBlueprint[] = [
  {
    sessionTitle: "Upper A · Push & Pull",
    primaryFocus: "upper",
    slots: [
      {
        preferredIds: ["79D0BB3A", "50DFDFAB", "B201F4D8", "A4B1C201"],
        muscles: ["chest"],
        preferCompound: true,
      },
      {
        preferredIds: ["039A3B12", "55E6546F", "8F4C2D19", "4E7A1B33"],
        muscles: ["upper_back", "lats"],
        preferCompound: true,
      },
      {
        preferredIds: ["6A6C31A5", "1B2B1E7C", "D14A9F03", "878CD1D0"],
        muscles: ["lats", "shoulders"],
        preferCompound: true,
      },
      {
        preferredIds: ["422B08F1", "BE289E45", "E5988A0A"],
        muscles: ["shoulders"],
        preferCompound: false,
      },
      {
        preferredIds: ["93A552C6", "A5AC6449", "81229927", "B5EFBF9C"],
        muscles: ["triceps", "biceps"],
        preferCompound: false,
      },
    ],
  },
  {
    sessionTitle: "Lower A · Quads & Glutes",
    primaryFocus: "lower",
    slots: [
      {
        preferredIds: ["D04AC939", "AC5A4C58", "C7973E0E", "5046D0A9"],
        muscles: ["quadriceps"],
        preferCompound: true,
      },
      {
        preferredIds: ["D57C2EC7", "2B4B7310", "72CFFAD5"],
        muscles: ["glutes", "hamstrings"],
        preferCompound: true,
      },
      {
        preferredIds: ["B5D3A742", "C7973E0E", "5E1A7777", "3D0C7C75"],
        muscles: ["quadriceps", "glutes"],
        preferCompound: true,
      },
      {
        preferredIds: ["11A123F3", "B8127AD1", "75A4F6C4"],
        muscles: ["hamstrings", "quadriceps"],
        preferCompound: false,
      },
      {
        preferredIds: ["06745E58", "062AB91A", "F4B4C6EE"],
        muscles: ["calves", "abductors"],
        preferCompound: false,
      },
    ],
  },
  {
    sessionTitle: "Upper B · Chest & Back",
    primaryFocus: "upper",
    slots: [
      {
        preferredIds: ["50DFDFAB", "878CD1D0", "7B8D84E8", "3A9B1F04"],
        muscles: ["chest", "shoulders"],
        preferCompound: true,
      },
      {
        preferredIds: ["1B2B1E7C", "6A6C31A5", "29083183", "D9E7A204"],
        muscles: ["lats", "upper_back"],
        preferCompound: true,
      },
      {
        preferredIds: ["A4B1C201", "7EB204C1", "91C3E4A2", "B201F4D8"],
        muscles: ["chest"],
        preferCompound: false,
      },
      {
        preferredIds: ["8F4C2D19", "039A3B12", "BE640BA0", "E5988A0A"],
        muscles: ["upper_back", "shoulders"],
        preferCompound: false,
      },
      {
        preferredIds: ["81229927", "7E3BC8B6", "B5EFBF9C", "ADA8623C"],
        muscles: ["biceps", "triceps"],
        preferCompound: false,
      },
    ],
  },
  {
    sessionTitle: "Lower B · Hamstrings & Core",
    primaryFocus: "lower",
    slots: [
      {
        preferredIds: ["2B4B7310", "C6272009", "72CFFAD5"],
        muscles: ["hamstrings", "lower_back"],
        preferCompound: true,
      },
      {
        preferredIds: ["C7973E0E", "AC5A4C58", "B5D3A742", "5046D0A9"],
        muscles: ["quadriceps"],
        preferCompound: true,
      },
      {
        preferredIds: ["B8127AD1", "D57C2EC7", "98F0B412", "11A123F3"],
        muscles: ["hamstrings", "glutes"],
        preferCompound: false,
      },
      {
        preferredIds: ["75A4F6C4", "062AB91A", "06745E58"],
        muscles: ["quadriceps", "calves"],
        preferCompound: false,
      },
      {
        preferredIds: ["23A48484", "F8356514", "99D5F10E", "C6C9B8A0"],
        muscles: ["abdominals"],
        preferCompound: false,
      },
    ],
  },
];

function computeRecent48hMuscleFatigue(
  state: CutBulkAppState,
  dateKey: string,
  templatesById: Record<string, HevyExerciseTemplate>
): {
  fatigueByMuscle: Map<HevyMuscleGroup, number>;
  mostRecentRoutineId?: string;
} {
  const fatigueByMuscle = new Map<HevyMuscleGroup, number>();
  const sortedWorkouts = [...state.hevyWorkouts].sort((a, b) =>
    b.start_time.localeCompare(a.start_time)
  );

  let mostRecentRoutineId: string | undefined;

  for (const wk of sortedWorkouts) {
    const wkDate = extractWorkoutDateKey(wk.start_time);
    const diffDays = daysBetweenDateKeys(wkDate, dateKey);
    if (diffDays < 0 || diffDays > 2) continue;

    if (!mostRecentRoutineId && wk.routine_id) {
      mostRecentRoutineId = wk.routine_id;
    }

    // Weight workouts within last 24h highest, tapering at 48h
    const recencyWeight = diffDays === 0 ? 1.0 : diffDays === 1 ? 0.9 : 0.45;

    for (const ex of wk.exercises) {
      const muscle = inferExercisePrimaryMuscle(
        ex.exercise_template_id,
        ex.title,
        templatesById
      );
      if (muscle === "other" || muscle === "cardio") continue;
      const workingSets = Math.max(
        1,
        ex.sets.filter((s) => s.type !== "warmup").length
      );
      fatigueByMuscle.set(
        muscle,
        (fatigueByMuscle.get(muscle) ?? 0) + workingSets * recencyWeight
      );
    }
  }

  return { fatigueByMuscle, mostRecentRoutineId };
}

function scoreMuscleListFatigue(
  muscles: HevyMuscleGroup[],
  fatigueByMuscle: Map<HevyMuscleGroup, number>
): number {
  if (muscles.length === 0) return 0;
  let score = 0;
  for (const m of muscles) {
    score += fatigueByMuscle.get(m) ?? 0;
    // Link lats & upper_back recovery overlap
    if (m === "lats") score += 0.5 * (fatigueByMuscle.get("upper_back") ?? 0);
    if (m === "upper_back") score += 0.5 * (fatigueByMuscle.get("lats") ?? 0);
  }
  return score / muscles.length;
}

export function estimateRoutineDurationMinutes(
  items: ReadonlyArray<{ sets: number; restSeconds: number }>
): number {
  if (items.length === 0) return 0;
  let totalSec = 300; // 5-minute general & movement warmup
  for (const item of items) {
    totalSec += item.sets * (38 + (item.restSeconds || 120));
  }
  return Math.max(15, Math.round(totalSec / 60));
}

function selectCatalogExercisesForSplit(
  split: CatalogSplitBlueprint,
  pool: HevyExerciseTemplate[],
  templatesById: Record<string, HevyExerciseTemplate>,
  dippingIds: Set<string>,
  isCutOrLowFuel: boolean
): HevyExerciseTemplate[] {
  if (pool.length === 0) return [];
  const poolById = new Map(pool.map((t) => [t.id, t]));
  const usedIds = new Set<string>();
  const picked: HevyExerciseTemplate[] = [];

  // When a barbell axial lift is dipping on a cut, prefer machine/dumbbell stability first
  const lowFatigueAlternatives: Record<string, string> = {
    "79D0BB3A": "50DFDFAB",
    "55E6546F": "039A3B12",
    D04AC939: "C7973E0E",
    "2B4B7310": "B8127AD1",
    "7B8D84E8": "878CD1D0",
  };

  for (const slot of split.slots) {
    let chosen: HevyExerciseTemplate | undefined;

    for (const prefId of slot.preferredIds) {
      const candidateId =
        isCutOrLowFuel &&
        dippingIds.has(prefId) &&
        lowFatigueAlternatives[prefId] &&
        poolById.has(lowFatigueAlternatives[prefId])
          ? lowFatigueAlternatives[prefId]
          : prefId;

      const tpl = poolById.get(candidateId);
      if (tpl && !usedIds.has(tpl.id)) {
        chosen = tpl;
        break;
      }
    }

    if (!chosen) {
      const matching = pool.filter(
        (t) =>
          !usedIds.has(t.id) &&
          slot.muscles.includes(t.primary_muscle_group)
      );
      if (matching.length > 0) {
        matching.sort((a, b) => {
          const aComp = isCompoundMovement(a.primary_muscle_group, a.title, a) ? 1 : 0;
          const bComp = isCompoundMovement(b.primary_muscle_group, b.title, b) ? 1 : 0;
          return slot.preferCompound ? bComp - aComp : aComp - bComp;
        });
        chosen = matching[0];
      }
    }

    if (chosen) {
      usedIds.add(chosen.id);
      picked.push(chosen);
    }
  }

  // Fallback fill if custom/small catalog didn't cover every slot
  if (picked.length < Math.min(4, pool.length)) {
    for (const tpl of pool) {
      if (picked.length >= 5) break;
      if (usedIds.has(tpl.id)) continue;
      if (tpl.primary_muscle_group === "cardio" && pool.length > 4) continue;
      usedIds.add(tpl.id);
      picked.push(tpl);
    }
  }

  // Ensure templatesById title enrichment if needed
  return picked.map((t) => templatesById[t.id] ?? t);
}

/**
 * Recommends the next session routine adapted to:
 * 1) Recent 48h Hevy workout muscle-group freshness (rotating to fresh muscle groups on `dayOffset = 0`),
 * 2) User's synced Hevy routines (`sourceHevyRoutineId`) or verified catalog 4-day split,
 * 3) Current metabolic phase, daily calorie fuel availability, and compound lift strength retention.
 */
export function recommendJourneyRoutine(params: {
  state: CutBulkAppState;
  ledger: DailyEnergyLedger;
  dateKey: string;
  catalog: HevyExerciseTemplate[];
  templatesById: Record<string, HevyExerciseTemplate>;
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
  dayOffset?: number;
}): JourneyRoutineRecommendation {
  const { state, ledger, dateKey } = params;
  const templatesById = params.templatesById ?? {};
  const pool =
    params.catalog.length > 0 ? params.catalog : Object.values(templatesById);

  // 1. Evaluate compound lift strength retention & daily fuel status
  const compoundDiagnostics = collectCompoundDiagnostics(
    params.exerciseHistoryById,
    templatesById,
    state.hevyWorkouts
  );
  const dippingIds = new Set(
    compoundDiagnostics
      .filter(
        (d) =>
          d.status === "dipping" ||
          (d.exposuresAnalyzed >= 2 &&
            d.e1rmDeltaPct <= -2.0 &&
            d.latestFatigueDropOffRatio >= 0.3)
      )
      .map((d) => d.exerciseTemplateId)
  );
  const hasStrengthDip = dippingIds.size > 0;

  const todayMeals = state.mealLogs.filter((m) => m.dateKey === dateKey);
  const yesterdayKey = addDaysToDateKey(dateKey, -1);
  const yesterdayKcal = state.mealLogs
    .filter((m) => m.dateKey === yesterdayKey)
    .reduce((s, m) => s + Math.max(0, m.totalNutrients.calories), 0);

  const isLowFuelDay =
    (state.confirmedLowCalorieDateKeys ?? []).includes(dateKey) ||
    (todayMeals.length >= 2 &&
      ledger.consumedKcal > 0 &&
      ledger.consumedKcal < 0.72 * ledger.recommendedIntakeKcal &&
      ledger.netBalanceVsBurnKcal <= -550) ||
    (yesterdayKcal > 0 && yesterdayKcal < 0.75 * ledger.restingDailyBurnKcal);

  const isCutMode =
    ledger.goalDailyDeltaKcal <= -250 || isLowFuelDay || hasStrengthDip;
  const isBulkMode = !isCutMode && ledger.goalDailyDeltaKcal >= 150;

  const adaptationTag = isCutMode
    ? hasStrengthDip
      ? "Cut · Strength protected"
      : isLowFuelDay && ledger.goalDailyDeltaKcal > -250
        ? "Low fuel · Keep strength"
        : "Cut · Keep strength"
    : isBulkMode
      ? "Bulk · Add reps"
      : "Maintain · Steady sets";

  // 2. Analyze last 48h muscle fatigue from Hevy workouts to pick the freshest next split
  const { fatigueByMuscle, mostRecentRoutineId } = computeRecent48hMuscleFatigue(
    state,
    dateKey,
    templatesById
  );

  const rawOffset = Math.round(params.dayOffset ?? 0);
  const sessionCapMinutes = clamp(
    state.phaseConfig.sessionCapMinutes || 60,
    30,
    120
  );
  const prioritySet = new Set<HevyMuscleGroup>(state.phaseConfig.priorityMuscles);

  const buildExercisePrescription = (
    templateId: string,
    title: string,
    primaryMuscle: HevyMuscleGroup,
    exerciseIndex: number,
    template?: HevyExerciseTemplate
  ): SuggestedRoutineExerciseItem => {
    const compound = isCompoundMovement(primaryMuscle, title, template);
    const isDipping = dippingIds.has(templateId);
    const isPriority =
      prioritySet.has(primaryMuscle) ||
      ((primaryMuscle === "lats" || primaryMuscle === "upper_back") &&
        (prioritySet.has("lats") || prioritySet.has("upper_back")));

    if (isCutMode) {
      const sets = isDipping ? 2 : compound && exerciseIndex < 2 ? 3 : 2;
      const repStart = compound ? 6 : 8;
      const repEnd = compound ? 8 : 10;
      const restSeconds = compound ? 150 : 90;
      const note = isDipping
        ? "Trimmed to 2 heavy sets — keep bar weight high and stop 1-2 reps shy of failure."
        : compound
          ? "Heavy mechanical tension at 1-2 RIR to protect lean muscle."
          : "Controlled 2-set stimulus without excess recovery drain.";
      return {
        templateId,
        title,
        sets,
        repStart,
        repEnd,
        restSeconds,
        note,
      };
    }

    if (isBulkMode) {
      const sets = compound && (exerciseIndex < 2 || isPriority) ? 4 : 3;
      const repStart = compound ? 8 : 10;
      const repEnd = compound ? 10 : 12;
      const restSeconds = compound ? 150 : 90;
      const note = compound
        ? "Surplus fuel active — add 1 rep or +2.5 kg once top reps feel crisp."
        : "Controlled 10-12 rep hypertrophy sets near 1 RIR.";
      return {
        templateId,
        title,
        sets,
        repStart,
        repEnd,
        restSeconds,
        note,
      };
    }

    // Balanced maintenance / recomp
    return {
      templateId,
      title,
      sets: 3,
      repStart: 8,
      repEnd: 10,
      restSeconds: compound ? 120 : 90,
      note: compound
        ? "Steady progressive tension at 1-2 RIR."
        : "Clean full-range reps with controlled tempo.",
    };
  };

  let sessionTitle: string;
  let sourceHevyRoutineId: string | undefined;
  let exercises: SuggestedRoutineExerciseItem[];

  // 3A. Synced Hevy routines path: rotate to freshest routine and adapt sets/reps
  if (state.hevyRoutines.length > 0) {
    const routines = state.hevyRoutines;
    const count = routines.length;
    const lastIdx = mostRecentRoutineId
      ? routines.findIndex((r) => r.id === mostRecentRoutineId)
      : -1;

    let bestStartIdx = 0;
    let lowestFatigue = Infinity;

    for (let step = 0; step < count; step += 1) {
      const candidateIdx = lastIdx >= 0 ? (lastIdx + 1 + step) % count : step;
      const routine: HevyRoutine = routines[candidateIdx];
      const routineMuscles = routine.exercises
        .map((ex) =>
          inferExercisePrimaryMuscle(
            ex.exercise_template_id,
            ex.title,
            templatesById
          )
        )
        .filter((m) => m !== "other" && m !== "cardio");
      const fatigueScore = scoreMuscleListFatigue(routineMuscles, fatigueByMuscle);
      if (fatigueScore + 0.05 < lowestFatigue) {
        lowestFatigue = fatigueScore;
        bestStartIdx = candidateIdx;
      }
    }

    const chosenIdx = (((bestStartIdx + rawOffset) % count) + count) % count;
    const chosenRoutine = routines[chosenIdx];
    sourceHevyRoutineId = chosenRoutine.id;
    sessionTitle = chosenRoutine.title.replace(/\s*\[(Cut|Lean Bulk|Recomp)\]$/i, "").trim();

    exercises = chosenRoutine.exercises.map((ex, idx) => {
      const tpl = templatesById[ex.exercise_template_id];
      const title = ex.title ?? tpl?.title ?? ex.exercise_template_id;
      const primary = inferExercisePrimaryMuscle(
        ex.exercise_template_id,
        title,
        templatesById
      );
      return buildExercisePrescription(
        ex.exercise_template_id,
        title,
        primary,
        idx,
        tpl
      );
    });
  } else {
    // 3B. Catalog 4-day balanced split rotation anchored on freshest muscle groups
    const splitCount = FOUR_DAY_CATALOG_SPLITS.length;
    let bestSplitIdx = 0;
    let lowestSplitFatigue = Infinity;

    for (let i = 0; i < splitCount; i += 1) {
      const split = FOUR_DAY_CATALOG_SPLITS[i];
      const splitMuscles = split.slots.flatMap((s) => s.muscles);
      const fatigueScore = scoreMuscleListFatigue(splitMuscles, fatigueByMuscle);
      if (fatigueScore + 0.05 < lowestSplitFatigue) {
        lowestSplitFatigue = fatigueScore;
        bestSplitIdx = i;
      }
    }

    const chosenSplitIdx =
      (((bestSplitIdx + rawOffset) % splitCount) + splitCount) % splitCount;
    const chosenSplit = FOUR_DAY_CATALOG_SPLITS[chosenSplitIdx];
    sessionTitle = chosenSplit.sessionTitle;

    const selectedTemplates = selectCatalogExercisesForSplit(
      chosenSplit,
      pool,
      templatesById,
      dippingIds,
      isCutMode
    );

    exercises = selectedTemplates.map((tpl, idx) =>
      buildExercisePrescription(
        tpl.id,
        tpl.title,
        tpl.primary_muscle_group,
        idx,
        tpl
      )
    );
  }

  // 4. Respect sessionCapMinutes gracefully without deleting exercises from a user's synced Hevy routine
  while (
    exercises.length > 3 &&
    estimateRoutineDurationMinutes(exercises) > sessionCapMinutes + 5
  ) {
    // First try trimming 1 set from trailing accessories (>2 sets)
    let trimmedSet = false;
    for (let i = exercises.length - 1; i >= 2; i -= 1) {
      if (exercises[i].sets > 2) {
        exercises[i] = { ...exercises[i], sets: exercises[i].sets - 1 };
        trimmedSet = true;
        break;
      }
    }
    if (!trimmedSet) {
      // Never drop movements from a synced Hevy routine (so in-place PUT never deletes user exercises!)
      if (sourceHevyRoutineId) {
        break;
      }
      exercises = exercises.slice(0, -1);
    }
  }

  const totalWorkingSets = exercises.reduce((sum, ex) => sum + ex.sets, 0);
  const estimatedMinutes = sourceHevyRoutineId
    ? estimateRoutineDurationMinutes(exercises)
    : Math.min(sessionCapMinutes, estimateRoutineDurationMinutes(exercises));

  return {
    sessionTitle,
    adaptationTag,
    estimatedMinutes,
    totalWorkingSets,
    ...(sourceHevyRoutineId ? { sourceHevyRoutineId } : {}),
    exercises,
  };
}

export interface WeeklyPlanDayItem {
  dateKey: string;
  weekdayKey: WeekdayKey;
  shortLabel: string;
  dayOfMonth: number;
  isToday: boolean;
  isLiftDay: boolean;
  liftSlotIndex: number | null;
  targetKcal: number;
  plannedOrActualLiftBurnKcal: number;
  completedWorkoutTitle?: string;
  routine: JourneyRoutineRecommendation | null;
}

/**
 * Builds the 7-day Monday-Sunday training & calorie plan strip containing `referenceDateKey`.
 * Each lift day maps to the user's own Hevy routines (when synced) or balanced catalog splits,
 * and shows that day's planned lift-day vs. rest-day calorie target.
 */
export function buildWeeklyPlanDays(params: {
  state: CutBulkAppState;
  referenceDateKey: string;
  catalog: HevyExerciseTemplate[];
  templatesById: Record<string, HevyExerciseTemplate>;
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
}): WeeklyPlanDayItem[] {
  const { state, referenceDateKey, catalog, templatesById, exerciseHistoryById } = params;
  const refWeekday = getWeekdayKeyFromDateKey(referenceDateKey);
  const refIdx = WEEKDAY_KEYS.indexOf(refWeekday);
  const mondayDateKey = addDaysToDateKey(referenceDateKey, -Math.max(0, refIdx));

  const liftWeekdays = resolvePlannedLiftWeekdays(state.phaseConfig);
  const liftSet = new Set<WeekdayKey>(liftWeekdays);

  // Ensure explicit weekday schedule is active when computing each day's target
  const stateWithWeekdays: CutBulkAppState = {
    ...state,
    phaseConfig: {
      ...state.phaseConfig,
      plannedLiftWeekdays: liftWeekdays,
      plannedLiftDaysPerWeek: Math.min(6, Math.max(2, liftWeekdays.length)),
    },
  };

  let liftCounter = 0;
  const out: WeeklyPlanDayItem[] = [];

  for (let i = 0; i < 7; i += 1) {
    const dk = addDaysToDateKey(mondayDateKey, i);
    const wkKey = WEEKDAY_KEYS[i];
    const isLiftDay = liftSet.has(wkKey);
    const dayLedger = computeDailyEnergyLedger({
      state: stateWithWeekdays,
      dateKey: dk,
      templatesById,
    });
    const completedWk = state.hevyWorkouts.find(
      (w) => extractWorkoutDateKey(w.start_time) === dk
    );
    const dayOfMonth = Number.parseInt(dk.slice(8, 10), 10) || i + 1;

    let routine: JourneyRoutineRecommendation | null = null;
    let liftSlotIndex: number | null = null;
    if (isLiftDay) {
      liftSlotIndex = liftCounter;
      routine = recommendJourneyRoutine({
        state: stateWithWeekdays,
        ledger: dayLedger,
        dateKey: dk,
        catalog,
        templatesById,
        exerciseHistoryById,
        dayOffset: liftCounter,
      });
      liftCounter += 1;
    }

    out.push({
      dateKey: dk,
      weekdayKey: wkKey,
      shortLabel: WEEKDAY_SHORT_LABELS[wkKey],
      dayOfMonth,
      isToday: dk === referenceDateKey,
      isLiftDay,
      liftSlotIndex,
      targetKcal: Math.round(dayLedger.recommendedIntakeKcal),
      plannedOrActualLiftBurnKcal: Math.round(
        dayLedger.hevyLiftBurnKcal > 0
          ? dayLedger.hevyLiftBurnKcal
          : (dayLedger.plannedLiftPreCreditKcal ?? 0)
      ),
      completedWorkoutTitle: completedWk?.title,
      routine,
    });
  }

  return out;
}

export interface ProgressChartPoint {
  dateKey: string;
  label: string;
  rawWeightKg?: number;
  trendWeightKg?: number;
  plannedWeightKg: number;
}

export interface ProgressWeekDayStatus {
  dateKey: string;
  shortLabel: string;
  status: "on_target" | "over" | "partial" | "unlogged";
  consumedKcal: number;
  targetKcal: number;
  didTrain: boolean;
  isConfirmedComplete: boolean;
  isMarkedIncomplete: boolean;
}

export interface PlanAdjustmentExplanation {
  visible: boolean;
  baselineTargetKcal: number;
  currentTargetKcal: number;
  deltaKcal: number;
  paceDeltaKg: number;
  summary: string;
  suggestedExtendWeeks: number;
}

export interface DailyCalorieBalancePoint {
  dateKey: string;
  shortLabel: string;
  dateLabel: string;
  intakeKcal: number;
  restingBurnKcal: number;
  hevyBurnKcal: number;
  extraCardioBurnKcal: number;
  totalBurnedKcal: number;
  plannedDeltaKcal: number;
  hasFoodLogged: boolean;
  isPartial: boolean;
  /** Daily calorie excess (> 0) or deficit (< 0) = intakeKcal - totalBurnedKcal; null when unlogged */
  netDeltaKcal: number | null;
  workoutTitle?: string;
}

export interface DailyCalorieBalanceSummary {
  days: number;
  loggedDays: number;
  avgIntakeKcal: number;
  avgBurnedKcal: number;
  totalHevyBurnKcal: number;
  /** Mean daily calorie excess (> 0) or deficit (< 0) across logged days */
  avgNetDeltaKcal: number;
  /** Sum of daily calorie excess (> 0) or deficit (< 0) across logged days */
  cumulativeNetDeltaKcal: number;
  plannedDailyDeltaKcal: number;
  points: DailyCalorieBalancePoint[];
}

export interface ProgressStrengthRetentionLift {
  templateId: string;
  title: string;
  baselineE1rmKg: number;
  latestE1rmKg: number;
  e1rmDeltaPct: number;
  exposuresAnalyzed: number;
  fatigueDropOffPct: number;
  status: "retaining" | "progressing" | "dipping" | "baseline";
}

export interface ProgressStrengthRetentionView {
  hasWorkoutData: boolean;
  overallRetentionPct: number;
  status: "protected" | "progressing" | "watch" | "no_workouts";
  badgeLabel: string;
  summary: string;
  lifts: ProgressStrengthRetentionLift[];
}

export interface JourneyProgressView {
  startWeightKg: number;
  currentTrendWeightKg: number;
  goalWeightKg: number;
  plannedWeightTodayKg: number;
  paceDeltaKg: number;
  progressPct: number;
  weeksElapsed: number;
  totalWeeks: number;
  isCalibrating: boolean;
  calibrationDayNumber: number;
  weighInCount: number;
  actualWeeklyRateKg: number | null;
  plannedWeeklyRateKg: number;
  chartPoints: ProgressChartPoint[];
  weekStrip: ProgressWeekDayStatus[];
  avgConsumed7Kcal: number;
  avgTarget7Kcal: number;
  loggedDays7: number;
  calorieBalance7d: DailyCalorieBalanceSummary;
  calorieBalance14d: DailyCalorieBalanceSummary;
  strengthRetention: ProgressStrengthRetentionView;
  planAdjustment: PlanAdjustmentExplanation;
}

function formatShortMonthDay(dateKey: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = Number.parseInt(dateKey.slice(5, 7), 10);
  const d = Number.parseInt(dateKey.slice(8, 10), 10);
  return `${months[clamp((m || 1) - 1, 0, 11)]} ${d || 1}`;
}

/**
 * Computes the trailing N-day (e.g. 7d or 14d) daily calorie intake vs. expenditure
 * (Base BMR/NEAT + Hevy workouts + Extra cardio) and net daily excess (+) or deficit (-).
 * Unlogged days keep `netDeltaKcal: null` so missing food logs never fabricate -2,300 kcal deficits.
 */
export function computeDailyCalorieBalanceSeries(params: {
  state: CutBulkAppState;
  referenceDateKey: string;
  days?: number;
  templatesById: Record<string, HevyExerciseTemplate>;
}): DailyCalorieBalanceSummary {
  const { state, referenceDateKey, templatesById } = params;
  const windowDays = clamp(Math.round(params.days ?? 7), 3, 30);
  const confirmedSet = new Set(state.confirmedLowCalorieDateKeys ?? []);
  const incompleteSet = new Set(state.incompleteLogDateKeys ?? []);

  const points: DailyCalorieBalancePoint[] = [];
  let loggedDays = 0;
  let sumIntake = 0;
  let sumBurnedLogged = 0;
  let sumNetDelta = 0;
  let totalHevyBurnKcal = 0;
  let latestPlannedDelta = 0;

  for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
    const dk = addDaysToDateKey(referenceDateKey, -offset);
    const wkKey = getWeekdayKeyFromDateKey(dk);
    const dLedger = computeDailyEnergyLedger({
      state,
      dateKey: dk,
      templatesById,
    });

    const intakeKcal = Math.round(dLedger.consumedKcal);
    const restingBurnKcal = Math.round(dLedger.restingDailyBurnKcal);
    const hevyBurnKcal = Math.round(dLedger.hevyLiftBurnKcal);
    const extraCardioBurnKcal = Math.round(dLedger.extraActivityBurnKcal);
    const totalBurnedKcal = restingBurnKcal + hevyBurnKcal + extraCardioBurnKcal;
    const plannedDeltaKcal = Math.round(dLedger.goalDailyDeltaKcal);
    latestPlannedDelta = plannedDeltaKcal;
    totalHevyBurnKcal += hevyBurnKcal;

    const isConfirmed = confirmedSet.has(dk);
    const isIncomplete = incompleteSet.has(dk);
    const hasFoodLogged = intakeKcal > 0 || isConfirmed;
    const isPartial =
      hasFoodLogged &&
      (isIncomplete || (!isConfirmed && intakeKcal < 0.52 * dLedger.recommendedIntakeKcal));

    const dayWorkouts = state.hevyWorkouts.filter(
      (w) => extractWorkoutDateKey(w.start_time) === dk
    );
    const workoutTitle =
      dayWorkouts.length > 0
        ? dayWorkouts.map((w) => w.title).join(" + ")
        : undefined;

    let netDeltaKcal: number | null = null;
    if (hasFoodLogged) {
      netDeltaKcal = normalizeZero(intakeKcal - totalBurnedKcal);
      loggedDays += 1;
      sumIntake += intakeKcal;
      sumBurnedLogged += totalBurnedKcal;
      sumNetDelta += netDeltaKcal;
    }

    points.push({
      dateKey: dk,
      shortLabel: WEEKDAY_SHORT_LABELS[wkKey],
      dateLabel: dk === referenceDateKey ? "Today" : formatShortMonthDay(dk),
      intakeKcal,
      restingBurnKcal,
      hevyBurnKcal,
      extraCardioBurnKcal,
      totalBurnedKcal,
      plannedDeltaKcal,
      hasFoodLogged,
      isPartial,
      netDeltaKcal,
      ...(workoutTitle ? { workoutTitle } : {}),
    });
  }

  return {
    days: windowDays,
    loggedDays,
    avgIntakeKcal: loggedDays > 0 ? Math.round(sumIntake / loggedDays) : 0,
    avgBurnedKcal:
      loggedDays > 0
        ? Math.round(sumBurnedLogged / loggedDays)
        : points.length > 0
          ? points[points.length - 1].totalBurnedKcal
          : 0,
    totalHevyBurnKcal,
    avgNetDeltaKcal:
      loggedDays > 0 ? normalizeZero(Math.round(sumNetDelta / loggedDays)) : 0,
    cumulativeNetDeltaKcal: normalizeZero(sumNetDelta),
    plannedDailyDeltaKcal: latestPlannedDelta,
    points,
  };
}

/**
 * Computes the read-only Progress tab summary:
 * 1) Smoothed Hevy/check-in EWMA weight trend line vs. straight start->goal plan trajectory,
 * 2) 7-day compliance strip (on_target / over / partial / unlogged + weekly averages),
 * 3) Explicit "Target changed X -> Y because..." explanation with 1-tap Extend Timeline vs Keep Date.
 */
export function computeProgressStrengthRetention(params: {
  state: CutBulkAppState;
  templatesById: Record<string, HevyExerciseTemplate>;
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
}): ProgressStrengthRetentionView {
  const diags = collectCompoundDiagnostics(
    params.exerciseHistoryById,
    params.templatesById,
    params.state.hevyWorkouts
  );

  if (diags.length === 0) {
    return {
      hasWorkoutData: false,
      overallRetentionPct: 100,
      status: "no_workouts",
      badgeLabel: "Sync Hevy",
      summary: "Connect Hevy and log compound lifts to track e1RM & muscle retention.",
      lifts: [],
    };
  }

  const sorted = [...diags].sort((a, b) => {
    if (b.exposuresAnalyzed !== a.exposuresAnalyzed) {
      return b.exposuresAnalyzed - a.exposuresAnalyzed;
    }
    return b.latestE1rmKg - a.latestE1rmKg;
  });

  const topLifts: ProgressStrengthRetentionLift[] = sorted.slice(0, 4).map((d) => ({
    templateId: d.exerciseTemplateId,
    title: d.exerciseTitle,
    baselineE1rmKg: d.baselineE1rmKg,
    latestE1rmKg: d.latestE1rmKg,
    e1rmDeltaPct: normalizeZero(d.e1rmDeltaPct),
    exposuresAnalyzed: d.exposuresAnalyzed,
    fatigueDropOffPct: Math.round(d.latestFatigueDropOffRatio * 100),
    status:
      d.exposuresAnalyzed < 2
        ? "baseline"
        : d.status === "insufficient_data"
          ? "baseline"
          : d.status,
  }));

  const multiSessionLifts = topLifts.filter((l) => l.exposuresAnalyzed >= 2);
  const rawRetention =
    multiSessionLifts.length > 0
      ? multiSessionLifts.reduce((sum, l) => sum + (100 + l.e1rmDeltaPct), 0) /
        multiSessionLifts.length
      : 100;
  const overallRetentionPct = round1(clamp(rawRetention, 70, 125));
  const dippingLift = multiSessionLifts.find((l) => l.status === "dipping");

  if (multiSessionLifts.length === 0) {
    return {
      hasWorkoutData: true,
      overallRetentionPct: 100,
      status: "protected",
      badgeLabel: "Baseline Logged",
      summary: "Baseline compound e1RMs recorded — log 1 more session per lift to score trend.",
      lifts: topLifts,
    };
  }

  if (dippingLift || overallRetentionPct < 97.5) {
    const dipName = dippingLift ? dippingLift.title.split("(")[0].trim() : "Compound strength";
    const dipPct = dippingLift ? Math.abs(dippingLift.e1rmDeltaPct).toFixed(1) : (100 - overallRetentionPct).toFixed(1);
    return {
      hasWorkoutData: true,
      overallRetentionPct,
      status: "watch",
      badgeLabel: `${Math.round(overallRetentionPct)}% · Protect Strength`,
      summary:
        params.state.phaseConfig.phaseType === "cut"
          ? `${dipName} dipped −${dipPct}% — Plan trimmed 1 fatigue set to protect top-set muscle.`
          : `${dipName} dipped −${dipPct}% — prioritize sleep and recovery carbs around lift days.`,
      lifts: topLifts,
    };
  }

  if (overallRetentionPct >= 101.2) {
    return {
      hasWorkoutData: true,
      overallRetentionPct,
      status: "progressing",
      badgeLabel: `${Math.round(overallRetentionPct)}% · Gaining Strength`,
      summary: "Compound e1RMs are trending up across sessions — muscle stimulus on track.",
      lifts: topLifts,
    };
  }

  return {
    hasWorkoutData: true,
    overallRetentionPct,
    status: "protected",
    badgeLabel: `${Math.round(overallRetentionPct)}% · Muscle Protected`,
    summary: "Compound strength is holding steady across sessions — lean mass protected.",
    lifts: topLifts,
  };
}

export function computeJourneyProgressView(params: {
  state: CutBulkAppState;
  referenceDateKey: string;
  templatesById: Record<string, HevyExerciseTemplate>;
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
}): JourneyProgressView {
  const { state, referenceDateKey, templatesById } = params;
  const unit: WeightUnit = state.profile.weightUnit ?? "kg";
  const todayLedger = computeDailyEnergyLedger({
    state,
    dateKey: referenceDateKey,
    templatesById,
  });

  const totalWeeks = Math.max(2, state.phaseConfig.targetDurationWeeks ?? 26);
  const totalDays = totalWeeks * 7;
  const startDateKey = state.phaseConfig.startedAtDateKey || referenceDateKey;
  const endDateKey = addDaysToDateKey(startDateKey, totalDays);
  const elapsedDays = Math.max(0, daysBetweenDateKeys(startDateKey, referenceDateKey));
  const weeksElapsed = normalizeZero(round1(elapsedDays / 7));

  const relevantScale = resolveRelevantScaleEntries(state.scaleEntries, referenceDateKey);
  const ewmaSeries = computeEwmaWeightSeries(relevantScale);

  const startWeightKg =
    state.phaseConfig.startWeightKg ??
    state.profile.baselineWeightKg ??
    ewmaSeries[0]?.rawWeightKg ??
    todayLedger.currentWeightKg;

  const goalWeightKg =
    state.phaseConfig.goalWeightKg ??
    (state.phaseConfig.phaseType === "cut"
      ? round2(startWeightKg * 0.92)
      : state.phaseConfig.phaseType === "lean_bulk"
        ? round2(startWeightKg * 1.05)
        : startWeightKg);

  const totalGoalDeltaKg = goalWeightKg - startWeightKg;
  const planFractionToday = clamp(elapsedDays / Math.max(1, totalDays), 0, 1);
  const plannedWeightTodayKg = round2(startWeightKg + totalGoalDeltaKg * planFractionToday);

  // Positive paceDeltaKg = ahead of goal; Negative = behind goal
  const paceDeltaKg =
    totalGoalDeltaKg < -0.25
      ? round2(plannedWeightTodayKg - todayLedger.currentWeightKg)
      : totalGoalDeltaKg > 0.25
        ? round2(todayLedger.currentWeightKg - plannedWeightTodayKg)
        : round2(-Math.abs(todayLedger.currentWeightKg - goalWeightKg));

  const progressPct =
    Math.abs(totalGoalDeltaKg) >= 0.5
      ? clamp(
          Math.round(((todayLedger.currentWeightKg - startWeightKg) / totalGoalDeltaKg) * 100),
          0,
          100
        )
      : clamp(Math.round((weeksElapsed / totalWeeks) * 100), 0, 100);

  // 1. Build Trend vs Plan chart points (start, sampled weigh-ins, today, and goal horizon)
  const ewmaByDate = new Map(ewmaSeries.map((p) => [p.dateKey, p]));
  const candidateDates = new Set<string>([startDateKey, referenceDateKey]);
  for (const pt of ewmaSeries) {
    if (pt.dateKey >= startDateKey && pt.dateKey <= endDateKey) {
      candidateDates.add(pt.dateKey);
    }
  }
  // Project 4 weeks ahead (up to endDateKey) so the plan trajectory line ahead of today is visible
  const horizonPreviewKey =
    endDateKey > referenceDateKey
      ? addDaysToDateKey(
          referenceDateKey,
          Math.min(28, daysBetweenDateKeys(referenceDateKey, endDateKey))
        )
      : endDateKey;
  candidateDates.add(horizonPreviewKey);

  const sortedDates = Array.from(candidateDates).sort((a, b) => a.localeCompare(b));
  // Downsample intermediate points to <= 18 for crisp minimal SVG rendering
  const keptDates: string[] = [];
  const step = Math.max(1, Math.ceil(sortedDates.length / 16));
  for (let i = 0; i < sortedDates.length; i += 1) {
    const dk = sortedDates[i];
    if (
      i === 0 ||
      i === sortedDates.length - 1 ||
      dk === referenceDateKey ||
      dk === startDateKey ||
      i % step === 0
    ) {
      keptDates.push(dk);
    }
  }

  const chartPoints: ProgressChartPoint[] = keptDates.map((dk) => {
    const dFromStart = clamp(daysBetweenDateKeys(startDateKey, dk), 0, totalDays);
    const frac = dFromStart / Math.max(1, totalDays);
    const plannedKg = round2(startWeightKg + totalGoalDeltaKg * frac);
    const ew = ewmaByDate.get(dk);
    const isStartWithoutEntry = dk === startDateKey && !ew;
    const isTodayWithScale = dk === referenceDateKey && ewmaSeries.length > 0 && !ew;

    return {
      dateKey: dk,
      label: dk === referenceDateKey ? "Today" : formatShortMonthDay(dk),
      rawWeightKg: ew?.rawWeightKg ?? (isStartWithoutEntry ? startWeightKg : undefined),
      trendWeightKg:
        ew?.trendWeightKg ??
        (isTodayWithScale
          ? todayLedger.currentWeightKg
          : isStartWithoutEntry
            ? startWeightKg
            : undefined),
      plannedWeightKg: plannedKg,
    };
  });

  // 2. Trailing 7-day compliance strip
  const confirmedSet = new Set(state.confirmedLowCalorieDateKeys ?? []);
  const incompleteSet = new Set(state.incompleteLogDateKeys ?? []);
  const weekStrip: ProgressWeekDayStatus[] = [];
  let sumConsumed = 0;
  let sumTarget = 0;
  let loggedDays7 = 0;

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dk = addDaysToDateKey(referenceDateKey, -offset);
    const wkKey = getWeekdayKeyFromDateKey(dk);
    const dLedger = computeDailyEnergyLedger({
      state,
      dateKey: dk,
      templatesById,
    });
    const consumed = Math.round(dLedger.consumedKcal);
    const target = Math.round(dLedger.recommendedIntakeKcal);
    const isConfirmed = confirmedSet.has(dk);
    const isIncomplete = incompleteSet.has(dk);
    const didTrain =
      state.hevyWorkouts.some((w) => extractWorkoutDateKey(w.start_time) === dk) ||
      (state.extraActivities ?? []).some((a) => a.dateKey === dk);

    let status: ProgressWeekDayStatus["status"];
    if (consumed <= 0) {
      status = "unlogged";
    } else if (isIncomplete || (!isConfirmed && consumed < 0.52 * target)) {
      status = "partial";
      loggedDays7 += 1;
      sumConsumed += consumed;
      sumTarget += target;
    } else if (
      (state.phaseConfig.phaseType === "cut" && consumed > target + 180) ||
      (state.phaseConfig.phaseType !== "cut" && Math.abs(consumed - target) > 260)
    ) {
      status = "over";
      loggedDays7 += 1;
      sumConsumed += consumed;
      sumTarget += target;
    } else {
      status = "on_target";
      loggedDays7 += 1;
      sumConsumed += consumed;
      sumTarget += target;
    }

    weekStrip.push({
      dateKey: dk,
      shortLabel: WEEKDAY_SHORT_LABELS[wkKey],
      status,
      consumedKcal: consumed,
      targetKcal: target,
      didTrain,
      isConfirmedComplete: isConfirmed,
      isMarkedIncomplete: isIncomplete,
    });
  }

  const avgConsumed7Kcal =
    loggedDays7 > 0 ? Math.round(sumConsumed / loggedDays7) : 0;
  const avgTarget7Kcal =
    loggedDays7 > 0
      ? Math.round(sumTarget / loggedDays7)
      : Math.round(todayLedger.recommendedIntakeKcal);

  // 3. Explicit Plan Adjustment Explanation ("Target changed X -> Y because...")
  const baseDelta = todayLedger.baselineGoalDailyDeltaKcal ?? todayLedger.goalDailyDeltaKcal;
  const curDelta = todayLedger.goalDailyDeltaKcal;
  const currentTargetKcal = Math.round(todayLedger.recommendedIntakeKcal);
  const baselineTargetKcal = Math.max(
    Math.max(1200, Math.round(todayLedger.bmrKcal * 0.85)),
    Math.round(currentTargetKcal - curDelta + baseDelta)
  );
  const deltaKcal = currentTargetKcal - baselineTargetKcal;
  const isDismissedToday =
    state.phaseConfig.dismissedPlanAdjustmentDateKey === referenceDateKey;

  const plannedWeeklyAbs = Math.max(
    0.2,
    Math.abs(totalGoalDeltaKg) / Math.max(1, totalWeeks)
  );
  const suggestedExtendWeeks =
    paceDeltaKg < -0.3
      ? clamp(Math.ceil(Math.abs(paceDeltaKg) / plannedWeeklyAbs), 2, 12)
      : 2;

  const absPaceDisp =
    unit === "lbs" ? round1(Math.abs(kgToLbs(paceDeltaKg))) : round1(Math.abs(paceDeltaKg));
  const visible =
    !todayLedger.goalReached &&
    !isDismissedToday &&
    ewmaSeries.length >= 2 &&
    weeksElapsed >= 1 &&
    Math.abs(deltaKcal) >= 55;

  const summary =
    paceDeltaKg < -0.2
      ? `Target adjusted ${baselineTargetKcal} → ${currentTargetKcal} kcal because trend is ${absPaceDisp} ${unit} behind plan.`
      : `Target adjusted ${baselineTargetKcal} → ${currentTargetKcal} kcal because trend is ${absPaceDisp} ${unit} ahead of plan.`;

  const ewmaSpanDays =
    ewmaSeries.length >= 2
      ? daysBetweenDateKeys(
          ewmaSeries[0].dateKey,
          ewmaSeries[ewmaSeries.length - 1].dateKey
        )
      : 0;
  const isCalibrating = ewmaSeries.length < 3 || elapsedDays < 7;
  const calibrationDayNumber = clamp(elapsedDays + 1, 1, 7);
  const actualWeeklyRateKg =
    ewmaSeries.length >= 2 && ewmaSpanDays >= 4
      ? normalizeZero(round2(computeWeeklyWeightVelocity(ewmaSeries).weeklyChangeKg))
      : null;
  const plannedWeeklyRateKg = normalizeZero(
    round2(totalGoalDeltaKg / Math.max(1, totalWeeks))
  );

  const calorieBalance7d = computeDailyCalorieBalanceSeries({
    state,
    referenceDateKey,
    days: 7,
    templatesById,
  });
  const calorieBalance14d = computeDailyCalorieBalanceSeries({
    state,
    referenceDateKey,
    days: 14,
    templatesById,
  });
  const strengthRetention = computeProgressStrengthRetention({
    state,
    templatesById,
    exerciseHistoryById: params.exerciseHistoryById,
  });

  return {
    startWeightKg,
    currentTrendWeightKg: todayLedger.currentWeightKg,
    goalWeightKg,
    plannedWeightTodayKg,
    paceDeltaKg,
    progressPct,
    weeksElapsed,
    totalWeeks,
    isCalibrating,
    calibrationDayNumber,
    weighInCount: ewmaSeries.length,
    actualWeeklyRateKg,
    plannedWeeklyRateKg,
    chartPoints,
    weekStrip,
    avgConsumed7Kcal,
    avgTarget7Kcal,
    loggedDays7,
    calorieBalance7d,
    calorieBalance14d,
    strengthRetention,
    planAdjustment: {
      visible,
      baselineTargetKcal,
      currentTargetKcal,
      deltaKcal,
      paceDeltaKg,
      summary,
      suggestedExtendWeeks,
    },
  };
}

/**
 * Builds an isolated, non-persisted 14-day global-lifter Cut preview anchored on `referenceDateKey`
 * so first-time visitors can explore populated Deficit/Excess charts, EWMA Weight Trend,
 * 3-Lift Strength Retention, Custom 450ml Bowl portioning, Close Remaining Macros, and Share Cards
 * in 1 tap before tapping "Start My Plan".
 */
export function buildSample14DayPreviewState(referenceDateKey: string): CutBulkAppState {
  const startDateKey = addDaysToDateKey(referenceDateKey, -13);
  const base = createCleanAppState({
    packIds: ["global_lifter"],
    todayDateKey: referenceDateKey,
  });
  const pack = getPantryPackBundle("global_lifter", base.profile.kitchenId);

  const previewBowl = {
    id: "ut_user_bowl_450",
    householdId: base.profile.kitchenId,
    name: "Medium Bowl",
    utensilType: "bowl" as const,
    volumeMl: 450,
    defaultFillPct: 0.85,
    calibrationMode: "water_measured" as const,
    visualSummary: "450ml (1.88 cups)",
    createdAt: `${startDateKey}T08:00:00.000Z`,
  };

  const chickenRef = findFoodReferenceById("usda_chicken_breast_raw");
  const riceRef = findFoodReferenceById("usda_jasmine_rice_cooked");
  const oilRef = findFoodReferenceById("usda_olive_oil");

  const prepRecipe =
    chickenRef && riceRef && oilRef
      ? buildCalibratedRecipe({
          id: "rec_user_preview_prep",
          householdId: base.profile.kitchenId,
          name: "Air-Fried Chicken & Jasmine Rice Prep",
          category: "bowl",
          cookingMethod: "air_fry",
          yieldType: "volume_ml",
          yieldAmount: 450 * 3,
          yieldUtensilCount: 3,
          defaultUtensilId: previewBowl.id,
          cookedToday: true,
          ingredients: [
            {
              id: "ip_1",
              foodRefId: chickenRef.id,
              name: chickenRef.name,
              quantity: 600,
              unit: "g",
              grams: 600,
              nutrientsPer100g: chickenRef.nutrientsPer100g,
            },
            {
              id: "ip_2",
              foodRefId: riceRef.id,
              name: riceRef.name,
              quantity: 450,
              unit: "g",
              grams: 450,
              nutrientsPer100g: riceRef.nutrientsPer100g,
            },
            {
              id: "ip_3",
              foodRefId: oilRef.id,
              name: oilRef.name,
              quantity: 1,
              unit: "tbsp",
              grams: 13.5,
              nutrientsPer100g: oilRef.nutrientsPer100g,
            },
          ],
          updatedAt: `${referenceDateKey}T08:30:00.000Z`,
        })
      : pack.recipes[0]!;

  const syncedPrep = {
    ...prepRecipe,
    cookedToday: true,
    cookedTodayDate: referenceDateKey,
  };

  const scaleOffsets: ReadonlyArray<[number, number]> = [
    [-13, 80.0],
    [-11, 79.8],
    [-9, 79.9],
    [-7, 79.5],
    [-5, 79.4],
    [-3, 79.3],
    [-1, 79.2],
    [0, 79.1],
  ];
  const scaleEntries: ScaleEntry[] = scaleOffsets.map(([off, w]) => ({
    dateKey: addDaysToDateKey(referenceDateKey, off),
    weightKg: w,
    source: "hevy",
    syncedToHevy: true,
  }));

  const makeUpperWorkout = (id: string, dk: string, benchKg: number, rowKg: number): HevyWorkout => ({
    id,
    title: "Upper A · Bench & Barbell Row",
    routine_id: "rt_preview_upper_a",
    start_time: `${dk}T17:10:00.000Z`,
    end_time: `${dk}T18:05:00.000Z`,
    media: [],
    exercises: [
      {
        title: "Bench Press (Barbell)",
        exercise_template_id: "79D0BB3A",
        sets: [
          { type: "warmup", weight_kg: 50, reps: 8 },
          { type: "normal", weight_kg: benchKg, reps: 8, rpe: 8 },
          { type: "normal", weight_kg: benchKg, reps: 8, rpe: 8.5 },
          { type: "normal", weight_kg: benchKg, reps: 7, rpe: 9 },
        ],
      },
      {
        title: "Bent Over Row (Barbell)",
        exercise_template_id: "55E6546F",
        sets: [
          { type: "normal", weight_kg: rowKg, reps: 8, rpe: 8 },
          { type: "normal", weight_kg: rowKg, reps: 8, rpe: 8.5 },
          { type: "normal", weight_kg: rowKg, reps: 8, rpe: 9 },
        ],
      },
      {
        title: "Overhead Press (Dumbbell)",
        exercise_template_id: "878CD1D0",
        sets: [
          { type: "normal", weight_kg: 26, reps: 10 },
          { type: "normal", weight_kg: 26, reps: 9 },
        ],
      },
    ],
  });

  const makeLowerWorkout = (id: string, dk: string, squatKg: number, rdlKg: number): HevyWorkout => ({
    id,
    title: "Lower A · Squat & RDL",
    routine_id: "rt_preview_lower_a",
    start_time: `${dk}T17:15:00.000Z`,
    end_time: `${dk}T18:15:00.000Z`,
    media: [],
    exercises: [
      {
        title: "Squat (Barbell)",
        exercise_template_id: "D04AC939",
        sets: [
          { type: "warmup", weight_kg: 60, reps: 6 },
          { type: "normal", weight_kg: squatKg, reps: 7, rpe: 8 },
          { type: "normal", weight_kg: squatKg, reps: 7, rpe: 8.5 },
          { type: "normal", weight_kg: squatKg, reps: 6, rpe: 9 },
        ],
      },
      {
        title: "Romanian Deadlift (Barbell)",
        exercise_template_id: "2B4B7310",
        sets: [
          { type: "normal", weight_kg: rdlKg, reps: 8, rpe: 8 },
          { type: "normal", weight_kg: rdlKg, reps: 8, rpe: 8.5 },
          { type: "normal", weight_kg: rdlKg, reps: 8, rpe: 9 },
        ],
      },
    ],
  });

  const hevyWorkouts: HevyWorkout[] = [
    makeUpperWorkout("wk_prev_1", addDaysToDateKey(referenceDateKey, -12), 85, 77.5),
    makeLowerWorkout("wk_prev_2", addDaysToDateKey(referenceDateKey, -10), 110, 97.5),
    makeUpperWorkout("wk_prev_3", addDaysToDateKey(referenceDateKey, -7), 85, 77.5),
    makeLowerWorkout("wk_prev_4", addDaysToDateKey(referenceDateKey, -5), 112.5, 100),
    makeLowerWorkout("wk_prev_5", addDaysToDateKey(referenceDateKey, -2), 112.5, 100),
    makeUpperWorkout("wk_prev_today", referenceDateKey, 87.5, 80),
  ].sort((a, b) => b.start_time.localeCompare(a.start_time));

  const workoutDates = new Set(hevyWorkouts.map((w) => w.start_time.slice(0, 10)));
  const prepSnap = calculateRecipeServing({
    recipe: syncedPrep,
    quantity: 1,
    unit: "utensil",
    utensil: previewBowl,
    fillRatio: 1,
  });

  const mealLogs: MealLog[] = [];
  for (let off = -13; off <= -1; off += 1) {
    const dk = addDaysToDateKey(referenceDateKey, off);
    const isLift = workoutDates.has(dk);
    // Realistic daily intake: mostly -390..-510 kcal deficit, plus 1 higher social dinner day (+160 excess) on off=-4
    const dayKcal = off === -4 ? 2480 : isLift ? 2140 : 1890;
    const dayP = isLift ? 172 : 165;
    const dayC = Math.round((dayKcal - dayP * 4 - 60 * 9) / 4);
    mealLogs.push({
      id: `m_prev_${Math.abs(off)}`,
      userId: base.profile.userId,
      dateKey: dk,
      loggedAt: `${dk}T19:15:00.000Z`,
      mealSlot: "dinner",
      items: [
        {
          id: `it_prev_${Math.abs(off)}`,
          sourceType: "recipe",
          sourceId: syncedPrep.id,
          name: "Daily Meals (Greek Yogurt Oats + Chicken Rice Bowl + Salmon Dinner)",
          unit: "serving",
          confirmedQty: 1,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: {
            ...ZERO_NUTRIENTS,
            calories: dayKcal,
            proteinG: dayP,
            carbsG: Math.max(80, dayC),
            fatG: 60,
            fiberG: 28,
          },
        },
      ],
      totalNutrients: {
        ...ZERO_NUTRIENTS,
        calories: dayKcal,
        proteinG: dayP,
        carbsG: Math.max(80, dayC),
        fatG: 60,
        fiberG: 28,
      },
    });
  }

  // On Today (referenceDateKey): log Breakfast + 1 Bowl Lunch (~1,420 kcal, ~122g P) so ~46g P & ~720 kcal remain for "Close Remaining Macros"!
  const bfSnap = {
    ...ZERO_NUTRIENTS,
    calories: 540,
    proteinG: 46,
    carbsG: 58,
    fatG: 13,
    fiberG: 7,
  };
  mealLogs.unshift(
    {
      id: "m_prev_today_lunch",
      userId: base.profile.userId,
      dateKey: referenceDateKey,
      loggedAt: `${referenceDateKey}T13:00:00.000Z`,
      mealSlot: "lunch",
      items: [
        {
          id: "it_prev_today_bowl",
          sourceType: "recipe",
          sourceId: syncedPrep.id,
          name: syncedPrep.name,
          utensilId: previewBowl.id,
          unit: "utensil",
          fillRatio: 1,
          confirmedQty: 1,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: prepSnap,
        },
      ],
      totalNutrients: prepSnap,
    },
    {
      id: "m_prev_today_bf",
      userId: base.profile.userId,
      dateKey: referenceDateKey,
      loggedAt: `${referenceDateKey}T08:30:00.000Z`,
      mealSlot: "breakfast",
      items: [
        {
          id: "it_prev_today_bf",
          sourceType: "reference",
          sourceId: "usda_greek_yogurt_0pct",
          name: "Greek Yogurt, Whey & Oats Bowl",
          unit: "serving",
          confirmedQty: 1,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: bfSnap,
        },
      ],
      totalNutrients: bfSnap,
    }
  );

  const hevyRoutines: HevyRoutine[] = [
    {
      id: "rt_preview_upper_a",
      title: "Upper A · Bench & Barbell Row",
      folder_id: null,
      exercises: [
        {
          index: 0,
          title: "Bench Press (Barbell)",
          exercise_template_id: "79D0BB3A",
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "warmup", weight_kg: 50, reps: 8 },
            { index: 1, type: "normal", weight_kg: 87.5, reps: 8, rep_range: { start: 6, end: 8 } },
            { index: 2, type: "normal", weight_kg: 87.5, reps: 8, rep_range: { start: 6, end: 8 } },
            { index: 3, type: "normal", weight_kg: 87.5, reps: 8, rep_range: { start: 6, end: 8 } },
          ],
        },
        {
          index: 1,
          title: "Bent Over Row (Barbell)",
          exercise_template_id: "55E6546F",
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "normal", weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } },
            { index: 1, type: "normal", weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } },
            { index: 2, type: "normal", weight_kg: 80, reps: 8, rep_range: { start: 6, end: 8 } },
          ],
        },
        {
          index: 2,
          title: "Overhead Press (Dumbbell)",
          exercise_template_id: "878CD1D0",
          rest_seconds: 90,
          pinned_notes: [],
          sets: [
            { index: 0, type: "normal", weight_kg: 26, reps: 10, rep_range: { start: 8, end: 10 } },
            { index: 1, type: "normal", weight_kg: 26, reps: 10, rep_range: { start: 8, end: 10 } },
          ],
        },
      ],
    },
    {
      id: "rt_preview_lower_a",
      title: "Lower A · Squat & RDL",
      folder_id: null,
      exercises: [
        {
          index: 0,
          title: "Squat (Barbell)",
          exercise_template_id: "D04AC939",
          rest_seconds: 180,
          pinned_notes: [],
          sets: [
            { index: 0, type: "warmup", weight_kg: 60, reps: 6 },
            { index: 1, type: "normal", weight_kg: 112.5, reps: 7, rep_range: { start: 6, end: 8 } },
            { index: 2, type: "normal", weight_kg: 112.5, reps: 7, rep_range: { start: 6, end: 8 } },
            { index: 3, type: "normal", weight_kg: 112.5, reps: 7, rep_range: { start: 6, end: 8 } },
          ],
        },
        {
          index: 1,
          title: "Romanian Deadlift (Barbell)",
          exercise_template_id: "2B4B7310",
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "normal", weight_kg: 100, reps: 8, rep_range: { start: 6, end: 8 } },
            { index: 1, type: "normal", weight_kg: 100, reps: 8, rep_range: { start: 6, end: 8 } },
          ],
        },
      ],
    },
  ];

  return {
    ...base,
    profile: {
      ...base.profile,
      displayName: "Sample Athlete",
      ageYears: 29,
      heightCm: 178,
      baselineWeightKg: 80.0,
      dailyActivityLevel: "lightly_active",
      sex: "male",
      weightUnit: "kg",
      hevyUsername: "sample_lifter",
      activePantryPacks: ["global_lifter"],
    },
    phaseConfig: {
      ...base.phaseConfig,
      phaseType: "cut",
      onboardingCompleted: true,
      startWeightKg: 80.0,
      goalWeightKg: 70.0,
      targetDurationWeeks: 26,
      targetWeeklyRatePctBW: -0.48,
      plannedLiftDaysPerWeek: 4,
      plannedLiftWeekdays: ["mon", "tue", "thu", "sat"],
      sessionCapMinutes: 60,
      startedAtDateKey: startDateKey,
      setupChecklistDismissed: true,
      optInWorkoutShareCard: false,
    },
    utensils: [previewBowl],
    brands: pack.brands,
    recipes: [syncedPrep, ...pack.recipes.filter((r) => r.id !== syncedPrep.id)],
    scaleEntries,
    hevyWorkouts,
    hevyRoutines,
    mealLogs,
    lastHevySyncAt: `${referenceDateKey}T18:06:00.000Z`,
  };
}

export type { ExtraActivityLog, LifterProfile, WeekdayKey };

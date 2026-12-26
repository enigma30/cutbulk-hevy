import {
  DEFAULT_LIFTER_TARGETS,
  round1,
  round2,
  type AdaptiveTdeeEstimate,
  type DailyFuelTarget,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyWorkout,
  type LifterProfile,
  type NutrientProfile,
  type PhaseConfig,
  type WorkoutDemandTier,
} from "@cutbulk/shared";

/**
 * Standard Lift-vs-Rest calorie swing divisible by 7 (`35 * 7 = 245 kcal`),
 * guaranteeing exact integer 7-day invariance (`L * C_lift + (7 - L) * C_rest === 7 * C_base`)
 * across every lifting schedule `L in 2..6`.
 */
const STANDARD_SWING_UNIT_PER_DAY_KCAL = 35;
const KCAL_PER_KG_TISSUE = 7700;

const HIGH_GLYCOGEN_MUSCLES = new Set<HevyMuscleGroup>([
  "quadriceps",
  "hamstrings",
  "glutes",
  "full_body",
]);

const ACCESSORY_ONLY_MUSCLES = new Set<HevyMuscleGroup>([
  "biceps",
  "triceps",
  "shoulders",
  "calves",
  "abdominals",
  "forearms",
]);

const KNOWN_TEMPLATE_PRIMARY_MUSCLES: Record<string, HevyMuscleGroup> = {
  "79D0BB3A": "chest",
  "50DFDFAB": "chest",
  "3A9B1F04": "chest",
  A4B1C201: "chest",
  "7EB204C1": "chest",
  "91C3E4A2": "chest",
  B201F4D8: "chest",
  "392887AA": "chest",
  C84E1B20: "chest",
  "1B2B1E7C": "lats",
  "29083183": "lats",
  "6A6C31A5": "lats",
  D14A9F03: "lats",
  E25B8C11: "lats",
  D9E7A204: "lats",
  "55E6546F": "upper_back",
  "039A3B12": "upper_back",
  "8F4C2D19": "upper_back",
  "4E7A1B33": "upper_back",
  "6C9D2E41": "upper_back",
  BE640BA0: "upper_back",
  "0B841777": "traps",
  ABEC557F: "traps",
  C6272009: "lower_back",
  "71D4E902": "lower_back",
  D04AC939: "quadriceps",
  "5046D0A9": "quadriceps",
  AC5A4C58: "quadriceps",
  C7973E0E: "quadriceps",
  B5D3A742: "quadriceps",
  "5E1A7777": "quadriceps",
  "3D0C7C75": "quadriceps",
  "75A4F6C4": "quadriceps",
  "2B4B7310": "hamstrings",
  "72CFFAD5": "hamstrings",
  B8127AD1: "hamstrings",
  "11A123F3": "hamstrings",
  "9A2E5C18": "hamstrings",
  D57C2EC7: "glutes",
  "98F0B412": "glutes",
  F8A0F421: "glutes",
  F4B4C6EE: "abductors",
  "83A1C9E4": "abductors",
  "8BEBFED6": "adductors",
  "41C8E7B2": "adductors",
  "06745E58": "calves",
  "062AB91A": "calves",
  "7B8D84E8": "shoulders",
  "878CD1D0": "shoulders",
  A69FF221: "shoulders",
  "422B08F1": "shoulders",
  BE289E45: "shoulders",
  E5988A0A: "shoulders",
  "19F3D2A7": "shoulders",
  A5AC6449: "biceps",
  "4F942934": "biceps",
  "81229927": "biceps",
  "7E3BC8B6": "biceps",
  ADA8623C: "biceps",
  "93A552C6": "triceps",
  B5EFBF9C: "triceps",
  "875F585F": "triceps",
  "35B51B87": "triceps",
  "1006DF48": "forearms",
  "50C613D0": "forearms",
  F8356514: "abdominals",
  "23A48484": "abdominals",
  "99D5F10E": "abdominals",
  C6C9B8A0: "abdominals",
  "52E1A4C9": "abdominals",
  "31A8D0F2": "neck",
  D2E810A4: "full_body",
  "64B7F2C1": "full_body",
  "1B89CA1B": "cardio",
  "243710DE": "cardio",
  "77F0C3E5": "other",
};

/**
 * Resolves an exercise's primary `HevyMuscleGroup` from `templatesById`, known canonical IDs, or title heuristics.
 */
export function inferExercisePrimaryMuscle(
  exerciseTemplateId: string,
  exerciseTitle: string | undefined,
  templatesById?: Record<string, HevyExerciseTemplate>
): HevyMuscleGroup {
  const fromCatalog = templatesById?.[exerciseTemplateId]?.primary_muscle_group;
  if (fromCatalog) return fromCatalog;

  const fromKnown = KNOWN_TEMPLATE_PRIMARY_MUSCLES[exerciseTemplateId];
  if (fromKnown) return fromKnown;

  const t = (exerciseTitle ?? "").toLowerCase();
  if (/clean and press|thruster|burpee|full[- ]?body/.test(t)) return "full_body";
  if (/romanian|rdl|leg curl|hamstring|nordic|good morning/.test(t)) return "hamstrings";
  if (/hip thrust|glute|kickback|kettlebell swing/.test(t)) return "glutes";
  if (/squat|leg press|lunge|leg extension/.test(t)) return "quadriceps";
  if (/deadlift|back extension|hyperextension/.test(t)) return "lower_back";
  if (/calf|calves/.test(t)) return "calves";
  if (/abduction/.test(t)) return "abductors";
  if (/adduction|copenhagen/.test(t)) return "adductors";
  if (/bench|chest|pec|fly|push[- ]?up|dip/.test(t)) return "chest";
  if (/pull[- ]?up|chin[- ]?up|pulldown|pullover/.test(t)) return "lats";
  if (/shrug/.test(t)) return "traps";
  if (/face pull|row|inverted/.test(t)) return "upper_back";
  if (/overhead press|shoulder press|military press|lateral raise|rear delt|front raise|band pull/.test(t)) {
    return "shoulders";
  }
  if (/tricep|pushdown|skullcrusher|overhead extension/.test(t)) return "triceps";
  if (/curl/.test(t)) return "biceps";
  if (/wrist|forearm|farmer/.test(t)) return "forearms";
  if (/crunch|plank|ab wheel|leg raise|rollout|core/.test(t)) return "abdominals";
  if (/treadmill|ergometer|cardio|bike|run/.test(t)) return "cardio";

  return "other";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Classifies a synced Hevy workout into glycogen demand tiers (`rest`, `accessory`, `standard_compound`, `high_glycogen`).
 */
export function classifyHevyWorkoutDemand(
  workout: HevyWorkout | undefined,
  templatesById?: Record<string, HevyExerciseTemplate>
): {
  tier: WorkoutDemandTier;
  multiplier: number;
  tonnageKg: number;
  primaryMuscles: HevyMuscleGroup[];
} {
  if (!workout) {
    return {
      tier: "rest",
      multiplier: 0,
      tonnageKg: 0,
      primaryMuscles: [],
    };
  }

  let rawTonnage = 0;
  const muscleSet = new Set<HevyMuscleGroup>();

  for (const ex of workout.exercises) {
    const muscle = inferExercisePrimaryMuscle(ex.exercise_template_id, ex.title, templatesById);
    if (muscle !== "other") {
      muscleSet.add(muscle);
    }
    for (const s of ex.sets) {
      if (s.type === "warmup") continue;
      const w = s.weight_kg ?? 0;
      const reps = s.reps ?? 0;
      if (w > 0 && reps > 0) {
        rawTonnage += w * reps;
      }
    }
  }

  const tonnageKg = round2(rawTonnage);
  const primaryMuscles = Array.from(muscleSet);

  const startMs = Date.parse(workout.start_time);
  const endMs = Date.parse(workout.end_time);
  const durationMinutes =
    !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs
      ? (endMs - startMs) / 60_000
      : undefined;

  const hasHighGlycogenMuscle = primaryMuscles.some((m) => HIGH_GLYCOGEN_MUSCLES.has(m));
  const titleMatchesHighGlycogen = /leg|lower|squat|deadlift|full body/i.test(workout.title);

  if (hasHighGlycogenMuscle || titleMatchesHighGlycogen || tonnageKg >= 10_000) {
    return {
      tier: "high_glycogen",
      multiplier: 1.25,
      tonnageKg,
      primaryMuscles,
    };
  }

  const isShortDuration = durationMinutes !== undefined && durationMinutes > 0 && durationMinutes < 25;
  const isAccessoryOnlyMuscles =
    primaryMuscles.length > 0 && primaryMuscles.every((m) => ACCESSORY_ONLY_MUSCLES.has(m));

  if (isShortDuration || isAccessoryOnlyMuscles) {
    return {
      tier: "accessory",
      multiplier: 0.6,
      tonnageKg,
      primaryMuscles,
    };
  }

  return {
    tier: "standard_compound",
    multiplier: 1.0,
    tonnageKg,
    primaryMuscles,
  };
}

/**
 * Computes exact zero-sum iso-weekly lift/rest daily calorie and macro targets.
 *
 * Weekly invariant:
 *   For `L` planned standard lift days (`m = 1.0`) and `R = 7 - L` rest days:
 *   `L * netTargetKcal(standard_lift) + (7 - L) * restDayTargetKcal === 7 * basePhaseKcal === weeklyTotalKcalInvariant`.
 */
export function computeDailyFuelTarget(params: {
  dateKey: string;
  profile: LifterProfile;
  phaseConfig: PhaseConfig;
  tdee: AdaptiveTdeeEstimate;
  todayWorkout?: HevyWorkout;
  templatesById?: Record<string, HevyExerciseTemplate>;
  extraCalorieDeltaKcal?: number;
  leanMassKg?: number;
}): DailyFuelTarget {
  const {
    dateKey,
    profile,
    phaseConfig,
    tdee,
    todayWorkout,
    templatesById,
    extraCalorieDeltaKcal = 0,
    leanMassKg,
  } = params;

  const weightKg = tdee.currentTrendWeightKg;
  const liftDays = clamp(Math.round(phaseConfig.plannedLiftDaysPerWeek), 1, 6);

  // Weekly target calorie balance + optional Cut Shield / Bulk Governor adjustment
  const targetWeeklyKg = (phaseConfig.targetWeeklyRatePctBW / 100) * weightKg;
  const phaseDailyDeltaKcal = (targetWeeklyKg * KCAL_PER_KG_TISSUE) / 7;
  const calorieFloor = Math.max(1250, Math.round(0.95 * tdee.bmrKcal));

  const basePhaseKcal = Math.max(
    calorieFloor,
    Math.round(tdee.estimatedTdeeKcal + phaseDailyDeltaKcal + extraCalorieDeltaKcal)
  );
  const weeklyTotalKcalInvariant = 7 * basePhaseKcal;

  // Exact zero-sum unit shift (`35 kcal * 7 = 245 kcal` standard lift-vs-rest swing)
  const shiftUnit = Math.max(
    0,
    Math.min(STANDARD_SWING_UNIT_PER_DAY_KCAL, Math.floor((basePhaseKcal - 1100) / liftDays))
  );
  const standardSwingKcal = shiftUnit * 7;
  const restDayTargetKcal = basePhaseKcal - shiftUnit * liftDays;

  const demand = classifyHevyWorkoutDemand(todayWorkout, templatesById);
  const netTargetKcal =
    demand.tier === "rest"
      ? restDayTargetKcal
      : restDayTargetKcal + Math.round(standardSwingKcal * demand.multiplier);
  const liftDayDeltaKcal = netTargetKcal - basePhaseKcal;

  // LBM-aware protein floor
  const inferredLbmKg =
    leanMassKg !== undefined && leanMassKg > 0
      ? leanMassKg
      : tdee.bmrFormula === "katch_mcardle"
        ? Math.max(35, (tdee.bmrKcal - 370) / 21.6)
        : undefined;

  let rawProteinG: number;
  if (phaseConfig.phaseType === "cut") {
    rawProteinG = inferredLbmKg !== undefined ? 2.4 * inferredLbmKg : 2.1 * weightKg;
  } else {
    rawProteinG = 1.9 * weightKg;
  }
  const minProteinG = weightKg < 55 ? Math.round(1.8 * weightKg) : 110;
  const proteinG = clamp(Math.round(rawProteinG), minProteinG, 250);

  // Endocrine dietary fat floor
  const fatG = Math.max(45, Math.round(0.75 * weightKg));

  // Remainder allocated directly to training glycogen (carbohydrates >= 50g)
  const carbsG = Math.max(50, Math.round((netTargetKcal - 4 * proteinG - 9 * fatG) / 4));
  const fiberG = clamp(Math.round((netTargetKcal / 1000) * 14), 22, 48);

  const microScale = clamp(netTargetKcal / DEFAULT_LIFTER_TARGETS.calories, 0.85, 1.35);
  const electrolyteBoost =
    demand.tier === "high_glycogen" ? 1.15 : demand.tier !== "rest" ? 1.05 : 1.0;

  const targets: NutrientProfile = {
    calories: netTargetKcal,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    ironMg: profile.sex === "male" ? 11 : round1(DEFAULT_LIFTER_TARGETS.ironMg),
    calciumMg: Math.round(DEFAULT_LIFTER_TARGETS.calciumMg * clamp(microScale, 1.0, 1.2)),
    vitaminB12Mcg: round1(DEFAULT_LIFTER_TARGETS.vitaminB12Mcg),
    vitaminCMg: Math.round(DEFAULT_LIFTER_TARGETS.vitaminCMg * microScale),
    sodiumMg: Math.round(DEFAULT_LIFTER_TARGETS.sodiumMg * electrolyteBoost),
    potassiumMg: Math.round(DEFAULT_LIFTER_TARGETS.potassiumMg * electrolyteBoost),
    saturatedFatG: Math.max(14, Math.round(fatG * 0.28)),
    sugarG: Math.max(24, Math.round(DEFAULT_LIFTER_TARGETS.sugarG * microScale)),
  };

  const swingVsRestKcal = netTargetKcal - restDayTargetKcal;
  const swingCarbsG = Math.round(swingVsRestKcal / 4);
  const explanation =
    demand.tier === "rest"
      ? `Rest Day Iso-Weekly Offset: Base ${basePhaseKcal} kcal ${liftDayDeltaKcal} kcal = ${netTargetKcal} kcal (locks 7-day total at ${weeklyTotalKcalInvariant} kcal).`
      : `Base ${basePhaseKcal} kcal ${liftDayDeltaKcal >= 0 ? "+" : ""}${liftDayDeltaKcal} kcal (${
          demand.tier
        } ${demand.multiplier.toFixed(2)}x, +${swingVsRestKcal} kcal / +${swingCarbsG}g carbs vs. rest day) = ${netTargetKcal} kcal.`;

  return {
    dateKey,
    basePhaseKcal,
    liftDayDeltaKcal,
    netTargetKcal,
    restDayTargetKcal,
    weeklyTotalKcalInvariant,
    demandTier: demand.tier,
    demandMultiplier: demand.multiplier,
    workoutTitle: todayWorkout?.title,
    workoutTonnageKg: todayWorkout ? demand.tonnageKg : undefined,
    targets,
    explanation,
  };
}

export interface HevyWorkoutEnergyAnalysis {
  workoutId: string;
  title: string;
  dateKey: string;
  durationMinutes: number;
  workingSets: number;
  warmupSets: number;
  compoundSets: number;
  isolationSets: number;
  tonnageKg: number;
  demandTier: WorkoutDemandTier;
  primaryMuscles: HevyMuscleGroup[];
  hasCardioExercises?: boolean;
  cardioBurnKcal?: number;
  /** Realistic net resistance-training energy expenditure above resting metabolic rate */
  estimatedNetLiftBurnKcal: number;
  /** Recommended peri/post-workout carbohydrate replenishment for glycogen recovery */
  recommendedRecoveryCarbsG: number;
}

/**
 * Analyzes a Hevy workout session's mechanical volume, active duration, compound/isolation split,
 * realistic net resistance-training calorie burn (avoiding 40-60% smartwatch heart-rate inflation),
 * and glycogen carbohydrate demand.
 */
export function analyzeHevyWorkoutEnergy(params: {
  workout: HevyWorkout;
  bodyWeightKg: number;
  templatesById?: Record<string, HevyExerciseTemplate>;
}): HevyWorkoutEnergyAnalysis {
  const { workout, bodyWeightKg, templatesById } = params;
  const demand = classifyHevyWorkoutDemand(workout, templatesById);

  let workingSets = 0;
  let warmupSets = 0;
  let compoundSets = 0;
  let isolationSets = 0;
  let hasCardioExercises = false;
  let cardioDurationSec = 0;
  let cardioDistanceMeters = 0;

  for (const ex of workout.exercises) {
    const title = (ex.title ?? templatesById?.[ex.exercise_template_id]?.title ?? "").toLowerCase();
    const primaryMuscle = inferExercisePrimaryMuscle(
      ex.exercise_template_id,
      ex.title,
      templatesById
    );
    const isCardioEx =
      primaryMuscle === "cardio" ||
      /treadmill|run|jog|cycle|bike|elliptical|stair|rowing machine|ergometer|swim/.test(title);
    if (isCardioEx) {
      hasCardioExercises = true;
    }

    const isCompound =
      /squat|deadlift|rdl|romanian|bench|press|row|pull-up|pull up|chin-up|chin up|pulldown|dip|lunge|hip thrust/.test(
        title
      );
    for (const s of ex.sets) {
      if (isCardioEx || (s.distance_meters ?? 0) > 0) {
        hasCardioExercises = true;
        cardioDurationSec += Math.max(0, s.duration_seconds ?? 0);
        cardioDistanceMeters += Math.max(0, s.distance_meters ?? 0);
      }
      if (s.type === "warmup") {
        warmupSets += 1;
      } else {
        workingSets += 1;
        if (isCompound) compoundSets += 1;
        else isolationSets += 1;
      }
    }
  }

  const startMs = Date.parse(workout.start_time);
  const endMs = Date.parse(workout.end_time);
  const rawMinutes =
    !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs
      ? Math.round((endMs - startMs) / 60_000)
      : Math.max(25, workingSets * 3 + Math.round(cardioDurationSec / 60));
  const durationMinutes = clamp(rawMinutes, 15, 150);

  const safeWeightKg = clamp(bodyWeightKg || 78, 42, 160);
  let cardioBurnKcal = 0;
  if (hasCardioExercises) {
    if (cardioDistanceMeters > 0) {
      cardioBurnKcal = Math.round(0.95 * safeWeightKg * (cardioDistanceMeters / 1000));
    } else if (cardioDurationSec > 0) {
      cardioBurnKcal = Math.round(6.2 * safeWeightKg * (cardioDurationSec / 3600));
    } else if (workingSets <= 2 && demand.tonnageKg === 0) {
      cardioBurnKcal = Math.round(6.0 * safeWeightKg * (durationMinutes / 60));
    }
  }

  // Evidence-based resistance training net METs (above 1.0 resting MET):
  // High-glycogen lower/full-body ~ 4.2 net METs; standard compound ~ 3.4 net METs; accessory ~ 2.5 net METs,
  // modulated modestly by work density (tonnage per minute).
  const cardioMinutes = Math.min(durationMinutes, Math.round(cardioDurationSec / 60));
  const liftMinutes =
    demand.tonnageKg > 0 || compoundSets + isolationSets > 0
      ? Math.max(0, durationMinutes - cardioMinutes)
      : 0;
  const baseNetMet =
    demand.tier === "high_glycogen" ? 4.2 : demand.tier === "standard_compound" ? 3.4 : 2.5;
  const densityKgPerMin = demand.tonnageKg / Math.max(20, liftMinutes || durationMinutes);
  const densityFactor = clamp(0.85 + densityKgPerMin / 900, 0.85, 1.22);
  const rawLiftBurn =
    liftMinutes > 0 ? baseNetMet * densityFactor * safeWeightKg * (liftMinutes / 60) : 0;
  const estimatedNetLiftBurnKcal = Math.round(
    clamp(rawLiftBurn + cardioBurnKcal, hasCardioExercises && cardioBurnKcal > 0 ? 45 : 95, 780)
  );

  const recommendedRecoveryCarbsG = Math.round(
    clamp(
      safeWeightKg * (demand.tier === "high_glycogen" ? 1.1 : demand.tier === "standard_compound" ? 0.85 : 0.55),
      30,
      140
    )
  );

  return {
    workoutId: workout.id,
    title: workout.title,
    dateKey: workout.start_time.slice(0, 10),
    durationMinutes,
    workingSets,
    warmupSets,
    compoundSets,
    isolationSets,
    tonnageKg: demand.tonnageKg,
    demandTier: demand.tier,
    primaryMuscles: demand.primaryMuscles,
    hasCardioExercises,
    cardioBurnKcal,
    estimatedNetLiftBurnKcal,
    recommendedRecoveryCarbsG,
  };
}

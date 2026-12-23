import { describe, expect, it } from "vitest";
import {
  AdaptiveTdeeEstimateSchema,
  CompoundLiftDiagnosticSchema,
  CutBulkAppStateSchema,
  CutShieldDecisionSchema,
  DailyFuelTargetSchema,
  DEFAULT_LIFTER_TARGETS,
  MuscleVolumeAuditItemSchema,
  RoutineConversionPlanSchema,
  WorkoutNoteDiagnosticSchema,
  type HevyExerciseHistoryEntry,
  type HevyWorkout,
  type LifterProfile,
  type MealLog,
  type PhaseConfig,
  type ScaleEntry,
} from "@cutbulk/shared";
import {
  addDaysToDateKey,
  analyzeCompoundExerciseHistory,
  analyzeHevyWorkoutEnergy,
  analyzeWorkoutNotesAgainst36hNutrients,
  applyCutShieldTrimToRoutine,
  applyExerciseSwapToRoutine,
  auditWeeklyMuscleVolume,
  classifyHevyWorkoutDemand,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
  computeEwmaWeightSeries,
  computePriorTdee,
  computeWeeklyWeightVelocity,
  convertRoutinesForPhase,
  createSampleDemoState,
  detectRecompDivergence,
  evaluatePhaseHealth,
  forecastMuscleRetentionAndSwaps,
  SAMPLE_DEMO_PARTIAL_LOG_DATE_KEY,
  SAMPLE_DEMO_REFERENCE_DATE_KEY,
} from "./index";

const TEST_PROFILE: LifterProfile = {
  userId: "lifter_test_01",
  kitchenId: "cb_kitchen_test",
  displayName: "Test Athlete",
  ageYears: 28,
  heightCm: 178,
  sex: "male",
  weightUnit: "kg",
  isHevyPro: false,
  activePantryPacks: ["global_lifter"],
};

const TEST_CUT_CONFIG: PhaseConfig = {
  phaseType: "cut",
  targetWeeklyRatePctBW: -0.6,
  plannedLiftDaysPerWeek: 4,
  sessionCapMinutes: 60,
  priorityMuscles: ["chest", "upper_back"],
  goalWeightKg: 76,
  startedAtDateKey: "2026-12-01",
  optInWorkoutShareCard: false,
};

function makeDailyMealLog(dateKey: string, calories: number): MealLog {
  return {
    id: `meal_${dateKey}`,
    userId: TEST_PROFILE.userId,
    dateKey,
    loggedAt: `${dateKey}T12:00:00.000Z`,
    mealSlot: "lunch",
    items: [],
    totalNutrients: {
      ...DEFAULT_LIFTER_TARGETS,
      calories,
    },
  };
}

describe("@cutbulk/phase-engine — CB-011 EWMA Weight & Recomp Divergence", () => {
  it("smooths a +1.4 kg single-day sodium spike by exactly +0.35 kg and respects multi-day gaps", () => {
    const entries: ScaleEntry[] = [
      { dateKey: "2026-12-05", weightKg: 80.0, source: "hevy", syncedToHevy: true },
      { dateKey: "2026-12-01", weightKg: 80.0, source: "hevy", syncedToHevy: true },
      { dateKey: "2026-12-02", weightKg: 81.4, source: "hevy", syncedToHevy: true },
    ];

    const series = computeEwmaWeightSeries(entries);
    expect(series.map((p) => p.dateKey)).toEqual(["2026-12-01", "2026-12-02", "2026-12-05"]);
    expect(series[0].trendWeightKg).toBe(80.0);
    // alpha = 0.25 => 0.25 * 81.4 + 0.75 * 80.0 = 80.35 (+0.35 kg exact shift)
    expect(series[1].trendWeightKg).toBe(80.35);

    // 3-day gap (Dec 2 -> Dec 5): alpha = 1 - 0.75^3 = 0.578125 => faster catch-up back toward 80.0
    const expectedGapTrend = Number((0.578125 * 80.0 + (1 - 0.578125) * 80.35).toFixed(2));
    expect(series[2].trendWeightKg).toBe(expectedGapTrend);
  });

  it("computes weekly weight velocity and detects waist/e1RM recomposition divergence", () => {
    const recompEntries: ScaleEntry[] = Array.from({ length: 15 }, (_, idx) => ({
      dateKey: addDaysToDateKey("2026-12-01", idx),
      weightKg: 79.0 + (idx % 2 === 0 ? 0.05 : -0.05),
      waistCm: idx === 0 ? 83.2 : idx === 14 ? 81.8 : undefined,
      source: "hevy" as const,
      syncedToHevy: true,
    }));

    const series = computeEwmaWeightSeries(recompEntries);
    const velocity = computeWeeklyWeightVelocity(series);
    expect(Math.abs(velocity.weeklyChangePctBW)).toBeLessThanOrEqual(0.35);

    const waistRecomp = detectRecompDivergence(series, 0.5);
    expect(waistRecomp.detected).toBe(true);
    expect(waistRecomp.summary).toContain("waist dropped");

    const strengthRecomp = detectRecompDivergence(
      series.map((p) => ({ ...p, waistCm: undefined })),
      2.6
    );
    expect(strengthRecomp.detected).toBe(true);
    expect(strengthRecomp.summary).toContain("e1RM rose");
  });
});

describe("@cutbulk/phase-engine — CB-012 Prior & Adaptive TDEE + Partial-Log Guard", () => {
  it("switches between Katch-McArdle (when LBM or fatPercent exists) and Mifflin-St Jeor", () => {
    const withLbm = computePriorTdee(
      TEST_PROFILE,
      {
        dateKey: "2026-12-20",
        weightKg: 80,
        leanMassKg: 65,
        source: "hevy",
        syncedToHevy: true,
      },
      4
    );
    expect(withLbm.bmrFormula).toBe("katch_mcardle");
    // 370 + 21.6 * 65 = 1774; * (1.30 + 0.045 * 4 = 1.48) = 2625.52 -> 2626
    expect(withLbm.bmrKcal).toBe(1774);
    expect(withLbm.priorTdeeKcal).toBe(2626);

    const withoutLbm = computePriorTdee(
      { ...TEST_PROFILE, sex: "female", heightCm: 165, ageYears: 30 },
      { dateKey: "2026-12-20", weightKg: 62, source: "local", syncedToHevy: false },
      3
    );
    expect(withoutLbm.bmrFormula).toBe("mifflin_st_jeor");
    // 10*62 + 6.25*165 - 5*30 - 161 = 620 + 1031.25 - 150 - 161 = 1340.25 -> 1340
    expect(withoutLbm.bmrKcal).toBe(1340);

    const withFatPctOnly = computePriorTdee(
      TEST_PROFILE,
      { dateKey: "2026-12-20", weightKg: 80, fatPercent: 18.75, source: "hevy", syncedToHevy: true },
      4
    );
    expect(withFatPctOnly.bmrFormula).toBe("katch_mcardle");
    expect(withFatPctOnly.bmrKcal).toBe(1774);
  });

  it("holds cold-start prior when <5 valid days exist and clamps TDEE swings within +-250 kcal (>=1200 floor)", () => {
    const coldStart = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries: [{ dateKey: "2026-12-20", weightKg: 80, source: "local", syncedToHevy: false }],
      mealLogs: [makeDailyMealLog("2026-12-20", 2050)],
      referenceDateKey: "2026-12-20",
    });
    expect(coldStart.credibilityWeight).toBe(0);
    expect(coldStart.estimatedTdeeKcal).toBe(coldStart.priorTdeeKcal);

    // Extreme metabolic downshift test: 14 days at 1500 kcal with flat weight -> clamps at previousTdee - 250
    const flatWeight: ScaleEntry[] = Array.from({ length: 15 }, (_, idx) => ({
      dateKey: addDaysToDateKey("2026-12-06", idx),
      weightKg: 80,
      source: "hevy" as const,
      syncedToHevy: true,
    }));
    const lowMeals: MealLog[] = Array.from({ length: 14 }, (_, idx) =>
      makeDailyMealLog(addDaysToDateKey("2026-12-07", idx), 1500)
    );
    const clampedDown = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries: flatWeight,
      mealLogs: lowMeals,
      referenceDateKey: "2026-12-20",
      previousTdeeKcal: 2500,
    });
    expect(clampedDown.estimatedTdeeKcal).toBe(2250);

    const floorProtected = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries: flatWeight,
      mealLogs: lowMeals,
      referenceDateKey: "2026-12-20",
      previousTdeeKcal: 1250,
    });
    expect(floorProtected.estimatedTdeeKcal).toBeGreaterThanOrEqual(1200);
  });

  it("flags unconfirmed partial-log days (< max(1000, 0.52 * anchorTdee)) without crashing TDEE", () => {
    const scaleEntries: ScaleEntry[] = Array.from({ length: 16 }, (_, idx) => ({
      dateKey: addDaysToDateKey("2026-12-05", idx),
      weightKg: round2Value(80.0 - idx * (0.5 / 7)),
      leanMassKg: 65,
      source: "hevy" as const,
      syncedToHevy: true,
    }));

    const cleanMeals: MealLog[] = Array.from({ length: 14 }, (_, idx) =>
      makeDailyMealLog(addDaysToDateKey("2026-12-07", idx), 2100)
    );

    const baselineTdee = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries,
      mealLogs: cleanMeals,
      referenceDateKey: "2026-12-20",
    });
    expect(AdaptiveTdeeEstimateSchema.safeParse(baselineTdee).success).toBe(true);
    expect(baselineTdee.validLoggedDays14).toBe(14);
    expect(baselineTdee.credibilityWeight).toBe(1);

    // Replace 2 days with half-logged 720 kcal & 840 kcal entries
    const mealsWithPartial = cleanMeals.map((m) =>
      m.dateKey === "2026-12-14"
        ? makeDailyMealLog("2026-12-14", 720)
        : m.dateKey === "2026-12-18"
          ? makeDailyMealLog("2026-12-18", 840)
          : m
    );

    const guardedTdee = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries,
      mealLogs: mealsWithPartial,
      referenceDateKey: "2026-12-20",
    });

    expect(guardedTdee.suspectedPartialDateKeys).toEqual(["2026-12-14", "2026-12-18"]);
    expect(guardedTdee.validLoggedDays14).toBe(12);
    // Guard prevents TDEE from crashing when 2 days were half-logged
    expect(Math.abs(guardedTdee.estimatedTdeeKcal - baselineTdee.estimatedTdeeKcal)).toBeLessThan(
      35
    );

    // When explicitly confirmed as true low-calorie fasting days, they count as valid
    const confirmedTdee = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries,
      mealLogs: mealsWithPartial,
      confirmedLowCalorieDateKeys: ["2026-12-14"],
      referenceDateKey: "2026-12-20",
    });
    expect(confirmedTdee.suspectedPartialDateKeys).toEqual(["2026-12-18"]);
    expect(confirmedTdee.validLoggedDays14).toBe(13);
  });
});

function round2Value(n: number): number {
  return Math.round(n * 100) / 100;
}

describe("@cutbulk/phase-engine — CB-013 Workout Demand & Zero-Sum Iso-Weekly Fuel Allocator", () => {
  const upperWorkout: HevyWorkout = {
    id: "wk_upper",
    title: "Upper Push & Pull",
    start_time: "2026-12-20T17:00:00.000Z",
    end_time: "2026-12-20T18:00:00.000Z",
    media: [],
    exercises: [
      {
        title: "Bench Press (Barbell)",
        exercise_template_id: "79D0BB3A",
        sets: [
          { type: "warmup", weight_kg: 50, reps: 8 },
          { type: "normal", weight_kg: 90, reps: 8 },
          { type: "normal", weight_kg: 90, reps: 8 },
        ],
      },
      {
        title: "Bent Over Row (Barbell)",
        exercise_template_id: "55E6546F",
        sets: [
          { type: "normal", weight_kg: 80, reps: 8 },
          { type: "normal", weight_kg: 80, reps: 8 },
        ],
      },
    ],
  };

  const legWorkout: HevyWorkout = {
    id: "wk_legs",
    title: "Heavy Lower Squat Day",
    start_time: "2026-12-20T17:00:00.000Z",
    end_time: "2026-12-20T18:05:00.000Z",
    media: [],
    exercises: [
      {
        title: "Squat (Barbell)",
        exercise_template_id: "D04AC939",
        sets: [
          { type: "warmup", weight_kg: 60, reps: 8 },
          { type: "normal", weight_kg: 120, reps: 8 },
          { type: "normal", weight_kg: 120, reps: 8 },
          { type: "normal", weight_kg: 120, reps: 8 },
        ],
      },
    ],
  };

  const armAccessoryWorkout: HevyWorkout = {
    id: "wk_arms",
    title: "Quick Arm Pump",
    start_time: "2026-12-20T17:00:00.000Z",
    end_time: "2026-12-20T17:20:00.000Z",
    media: [],
    exercises: [
      {
        title: "Barbell Curl",
        exercise_template_id: "A5AC6449",
        sets: [{ type: "normal", weight_kg: 35, reps: 12 }],
      },
    ],
  };

  it("classifies rest, accessory, standard_compound, and high_glycogen workouts excluding warmup tonnage", () => {
    expect(classifyHevyWorkoutDemand(undefined)).toEqual({
      tier: "rest",
      multiplier: 0,
      tonnageKg: 0,
      primaryMuscles: [],
    });

    const upper = classifyHevyWorkoutDemand(upperWorkout);
    expect(upper.tier).toBe("standard_compound");
    expect(upper.multiplier).toBe(1.0);
    // Excludes 50*8 warmup: 2*(90*8) + 2*(80*8) = 1440 + 1280 = 2720
    expect(upper.tonnageKg).toBe(2720);

    const legs = classifyHevyWorkoutDemand(legWorkout);
    expect(legs.tier).toBe("high_glycogen");
    expect(legs.multiplier).toBe(1.25);
    expect(legs.tonnageKg).toBe(2880);

    const arms = classifyHevyWorkoutDemand(armAccessoryWorkout);
    expect(arms.tier).toBe("accessory");
    expect(arms.multiplier).toBe(0.6);

    const highTonnageUpper: HevyWorkout = {
      ...upperWorkout,
      id: "wk_upper_marathon",
      exercises: [
        {
          title: "Bench Press (Barbell)",
          exercise_template_id: "79D0BB3A",
          sets: Array.from({ length: 10 }, () => ({
            type: "normal" as const,
            weight_kg: 105,
            reps: 10,
          })),
        },
      ],
    };
    const highTonnage = classifyHevyWorkoutDemand(highTonnageUpper);
    expect(highTonnage.tonnageKg).toBe(10500);
    expect(highTonnage.tier).toBe("high_glycogen");
    expect(highTonnage.multiplier).toBe(1.25);
  });

  it("maintains exact 7-day calorie invariance across 2, 3, 4, 5, and 6 lift-day schedules", () => {
    const tdee = computeAdaptiveTdee({
      profile: TEST_PROFILE,
      phaseConfig: TEST_CUT_CONFIG,
      scaleEntries: [
        { dateKey: "2026-12-20", weightKg: 79, leanMassKg: 66, source: "hevy", syncedToHevy: true },
      ],
      mealLogs: [],
      referenceDateKey: "2026-12-20",
    });

    for (const liftDays of [2, 3, 4, 5, 6]) {
      const cfg: PhaseConfig = { ...TEST_CUT_CONFIG, plannedLiftDaysPerWeek: liftDays };
      const liftFuel = computeDailyFuelTarget({
        dateKey: "2026-12-20",
        profile: TEST_PROFILE,
        phaseConfig: cfg,
        tdee,
        todayWorkout: upperWorkout,
      });
      const restFuel = computeDailyFuelTarget({
        dateKey: "2026-12-21",
        profile: TEST_PROFILE,
        phaseConfig: cfg,
        tdee,
      });

      expect(DailyFuelTargetSchema.safeParse(liftFuel).success).toBe(true);
      expect(DailyFuelTargetSchema.safeParse(restFuel).success).toBe(true);

      const restDays = 7 - liftDays;
      const weeklySum = liftDays * liftFuel.netTargetKcal + restDays * restFuel.netTargetKcal;
      expect(weeklySum).toBe(liftFuel.weeklyTotalKcalInvariant);
      expect(weeklySum).toBe(7 * liftFuel.basePhaseKcal);

      // Protein & fat stay locked while carbs absorb the lift-day glycogen bonus
      expect(liftFuel.targets.proteinG).toBe(restFuel.targets.proteinG);
      expect(liftFuel.targets.fatG).toBe(restFuel.targets.fatG);
      expect(liftFuel.targets.carbsG).toBeGreaterThan(restFuel.targets.carbsG + 50);
    }
  });
});

describe("@cutbulk/phase-engine — CB-014 Strength Diagnostics, Cut Shield & Bulk Governor", () => {
  it("excludes warmups/dropsets and computes RPE-aware Epley e1RM + fatigue drop-off ratio", () => {
    const entries: HevyExerciseHistoryEntry[] = [
      {
        workout_id: "w1",
        workout_title: "Upper A",
        workout_start_time: "2026-12-01T17:00:00.000Z",
        workout_end_time: "2026-12-01T18:00:00.000Z",
        exercise_template_id: "79D0BB3A",
        weight_kg: 120,
        reps: 10,
        set_type: "warmup", // Huge warmup must be ignored!
      },
      {
        workout_id: "w1",
        workout_title: "Upper A",
        workout_start_time: "2026-12-01T17:00:00.000Z",
        workout_end_time: "2026-12-01T18:00:00.000Z",
        exercise_template_id: "79D0BB3A",
        weight_kg: 90,
        reps: 8,
        rpe: 8, // rirBonus = 2 => effReps = 10 => 90 * (1 + 10/30) = 120.0
        set_type: "normal",
      },
      {
        workout_id: "w2",
        workout_title: "Upper A",
        workout_start_time: "2026-12-18T17:00:00.000Z",
        workout_end_time: "2026-12-18T18:00:00.000Z",
        exercise_template_id: "79D0BB3A",
        weight_kg: 85,
        reps: 10,
        rpe: 10, // effReps = 10 => 85 * 1.3333 = 113.33 (-5.56%)
        set_type: "normal",
      },
      {
        workout_id: "w2",
        workout_title: "Upper A",
        workout_start_time: "2026-12-18T17:00:00.000Z",
        workout_end_time: "2026-12-18T18:00:00.000Z",
        exercise_template_id: "79D0BB3A",
        weight_kg: 85,
        reps: 6,
        rpe: 10,
        set_type: "normal",
      },
      {
        workout_id: "w2",
        workout_title: "Upper A",
        workout_start_time: "2026-12-18T17:00:00.000Z",
        workout_end_time: "2026-12-18T18:00:00.000Z",
        exercise_template_id: "79D0BB3A",
        weight_kg: 60,
        reps: 15,
        set_type: "dropset", // Dropset must be ignored!
      },
    ];

    const diag = analyzeCompoundExerciseHistory({
      exerciseTemplateId: "79D0BB3A",
      exerciseTitle: "Bench Press (Barbell)",
      entries,
    });

    expect(CompoundLiftDiagnosticSchema.safeParse(diag).success).toBe(true);
    expect(diag.baselineE1rmKg).toBe(120);
    expect(diag.latestE1rmKg).toBe(113.33);
    expect(diag.e1rmDeltaPct).toBe(-5.56);
    expect(diag.latestFatigueDropOffRatio).toBe(0.4);
    expect(diag.workingSetsCount).toBe(2);
    expect(diag.status).toBe("dipping");
  });

  it("triggers bulk_trim_surplus (-150 kcal) when Lean Bulk gains > +0.45% BW/wk without e1RM progression", () => {
    const demoBulk = createSampleDemoState("lean_bulk_unlock");
    const baseTdee = computeAdaptiveTdee({
      profile: demoBulk.profile,
      phaseConfig: demoBulk.phaseConfig,
      scaleEntries: demoBulk.scaleEntries,
      mealLogs: demoBulk.mealLogs,
      referenceDateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
    });

    const decision = evaluatePhaseHealth({
      phaseConfig: demoBulk.phaseConfig,
      tdee: { ...baseTdee, weeklyWeightChangePctBW: 0.62 },
      compoundDiagnostics: [
        {
          exerciseTemplateId: "79D0BB3A",
          exerciseTitle: "Bench Press (Barbell)",
          baselineE1rmKg: 110,
          latestE1rmKg: 110.2,
          e1rmDeltaPct: 0.18,
          latestFatigueDropOffRatio: 0.12,
          workingSetsCount: 3,
          exposuresAnalyzed: 5,
          status: "retaining",
        },
      ],
      routines: demoBulk.hevyRoutines,
    });

    expect(CutShieldDecisionSchema.safeParse(decision).success).toBe(true);
    expect(decision.status).toBe("bulk_trim_surplus");
    expect(decision.recommendedCalorieDeltaKcal).toBe(-150);
  });
});

describe("@cutbulk/phase-engine — CB-015 Routine Volume Auditor, Phase Converter & Cut Shield Trimmer", () => {
  it("trims bulk routines into Cut MEV band while preserving 100% of warmup sets and user pinned_notes", () => {
    const demo = createSampleDemoState("baseline_cut");
    const beforeAudit = auditWeeklyMuscleVolume(demo.hevyRoutines, demo.phaseConfig);
    for (const item of beforeAudit) {
      expect(MuscleVolumeAuditItemSchema.safeParse(item).success).toBe(true);
    }
    const chestBefore = beforeAudit.find((a) => a.muscleBucket === "Chest")!;
    // Upper A: 4 + 4 = 8; Upper B: 4 + 3 = 7 => 15 weekly sets (> 12 Cut max)
    expect(chestBefore.weeklyDirectSets).toBe(15);
    expect(chestBefore.status).toBe("over_mrv_risk");

    const plans = convertRoutinesForPhase({
      routines: demo.hevyRoutines,
      targetPhase: "cut",
      phaseConfig: demo.phaseConfig,
      folderId: 202,
    });

    expect(plans).toHaveLength(4);
    for (const plan of plans) {
      expect(RoutineConversionPlanSchema.safeParse(plan).success).toBe(true);
    }

    const upperAPlan = plans[0];
    const benchDiff = upperAPlan.exerciseDiffs[0];
    expect(benchDiff.warmupSetsPreserved).toBe(2);
    expect(benchDiff.restSeconds).toBeGreaterThanOrEqual(150);

    const benchPayload = upperAPlan.hevyWritePayload.routine.exercises[0];
    expect(benchPayload.sets.filter((s) => s.type === "warmup")).toHaveLength(2);
    expect(
      benchPayload.pinned_notes?.some((n) => n.content.includes("Pinky on power rings"))
    ).toBe(true);
    expect(
      benchPayload.pinned_notes?.some((n) => n.content.startsWith("[CutBulk AI · Cut]"))
    ).toBe(true);

    // Re-audit converted routines: Chest must now sit cleanly inside 8..12 Cut MEV band!
    const convertedAsRoutines = plans.map((p, idx) => ({
      id: `conv_${idx}`,
      title: p.title,
      exercises: p.hevyWritePayload.routine.exercises.map((e) => ({
        exercise_template_id: e.exercise_template_id,
        rest_seconds: e.rest_seconds,
        pinned_notes: [],
        sets: e.sets,
      })),
    }));
    const afterAudit = auditWeeklyMuscleVolume(convertedAsRoutines, demo.phaseConfig);
    const chestAfter = afterAudit.find((a) => a.muscleBucket === "Chest")!;
    expect(chestAfter.weeklyDirectSets).toBeGreaterThanOrEqual(8);
    expect(chestAfter.weeklyDirectSets).toBeLessThanOrEqual(12);
    expect(chestAfter.status).toBe("optimal");
  });

  it("supports Lean Bulk & Recomp routine conversion and never trims below 2 working sets", () => {
    const demo = createSampleDemoState("lean_bulk_unlock");
    const bulkPlans = convertRoutinesForPhase({
      routines: demo.hevyRoutines,
      targetPhase: "lean_bulk",
      phaseConfig: demo.phaseConfig,
    });
    expect(bulkPlans).toHaveLength(4);
    expect(bulkPlans[0].exerciseDiffs[0].afterWorkingSets).toBe(4);
    expect(bulkPlans[0].exerciseDiffs[0].coachingNote).toContain("[CutBulk AI · Lean Bulk]");

    const recompPlans = convertRoutinesForPhase({
      routines: demo.hevyRoutines,
      targetPhase: "recomp",
      phaseConfig: { ...demo.phaseConfig, phaseType: "recomp", targetWeeklyRatePctBW: 0 },
    });
    expect(recompPlans).toHaveLength(4);
    expect(recompPlans[0].exerciseDiffs[0].coachingNote).toContain("[CutBulk AI · Recomp]");

    // 2-set routine floor protection on Cut Shield trim
    const twoSetRoutine = {
      ...demo.hevyRoutines[0],
      exercises: [
        {
          ...demo.hevyRoutines[0].exercises[0],
          sets: [
            { type: "warmup" as const, weight_kg: 40, reps: 8 },
            { type: "normal" as const, weight_kg: 85, reps: 8 },
            { type: "normal" as const, weight_kg: 85, reps: 8 },
          ],
        },
      ],
    };
    const noBelowTwo = applyCutShieldTrimToRoutine(twoSetRoutine, {
      phaseType: "cut",
      status: "cut_shield_alert",
      headline: "Alert",
      rationale: "Test",
      strengthRetentionPct: 94,
      recommendedCalorieDeltaKcal: 180,
      recommendedRoutineAction: "trim_late_set",
      affectedExercises: [
        {
          routineId: twoSetRoutine.id,
          exerciseTemplateId: "79D0BB3A",
          exerciseTitle: "Bench Press (Barbell)",
          fromWorkingSets: 2,
          toWorkingSets: 2,
          reason: "Floor test",
        },
      ],
      compoundDiagnostics: [],
    });
    expect(noBelowTwo).toBeNull();
  });

  it("returns null from 36h note diagnostics when workout notes contain no fatigue/cramp symptoms", () => {
    const demo = createSampleDemoState("baseline_cut");
    const result = analyzeWorkoutNotesAgainst36hNutrients({
      workout: demo.hevyWorkouts[0],
      mealLogs: demo.mealLogs,
      dailyTarget: DEFAULT_LIFTER_TARGETS,
    });
    expect(result).toBeNull();
  });
});

describe("@cutbulk/phase-engine — CB-016 36h Note-to-Nutrition & 4-Scenario Sample Athlete Demo Dataset", () => {
  it("validates all 4 Sample Athlete Demo scenarios end-to-end against real phase-engine telemetry", () => {
    // 1. Baseline Cut
    const baseline = createSampleDemoState("baseline_cut");
    expect(CutBulkAppStateSchema.safeParse(baseline).success).toBe(true);
    expect(baseline.scaleEntries).toHaveLength(30);
    expect(baseline.scaleEntries[0].weightKg).toBe(81.4);
    expect(baseline.scaleEntries[29].weightKg).toBe(78.8);
    const uniqueLoggedDates = new Set(baseline.mealLogs.map((m) => m.dateKey));
    expect(uniqueLoggedDates.size).toBe(26);

    const baselineTdee = computeAdaptiveTdee({
      profile: baseline.profile,
      phaseConfig: baseline.phaseConfig,
      scaleEntries: baseline.scaleEntries,
      mealLogs: baseline.mealLogs,
      referenceDateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
    });
    expect(baselineTdee.suspectedPartialDateKeys).toContain(SAMPLE_DEMO_PARTIAL_LOG_DATE_KEY);

    const baselineDiags = Object.entries(baseline.demoExerciseHistory).map(([id, entries]) =>
      analyzeCompoundExerciseHistory({
        exerciseTemplateId: id,
        exerciseTitle: id,
        entries,
      })
    );
    const baselineHealth = evaluatePhaseHealth({
      phaseConfig: baseline.phaseConfig,
      tdee: baselineTdee,
      compoundDiagnostics: baselineDiags,
      routines: baseline.hevyRoutines,
    });
    expect(baselineHealth.status).toBe("protected");

    // 2. Heavy Leg Webhook + 36h Note-to-Nutrition Alert
    const legScenario = createSampleDemoState("heavy_leg_webhook");
    const todayLegWorkout = legScenario.hevyWorkouts[0];
    const legFuel = computeDailyFuelTarget({
      dateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
      profile: legScenario.profile,
      phaseConfig: legScenario.phaseConfig,
      tdee: baselineTdee,
      todayWorkout: todayLegWorkout,
    });
    expect(legFuel.demandTier).toBe("high_glycogen");
    expect(legFuel.demandMultiplier).toBe(1.25);

    const noteDiag = analyzeWorkoutNotesAgainst36hNutrients({
      workout: todayLegWorkout,
      mealLogs: legScenario.mealLogs,
      dailyTarget: legFuel.targets,
    });
    expect(noteDiag).not.toBeNull();
    expect(WorkoutNoteDiagnosticSchema.safeParse(noteDiag).success).toBe(true);
    expect(noteDiag!.matchedKeywords).toEqual(expect.arrayContaining(["flat", "cramp"]));
    expect(noteDiag!.flaggedDeficits.map((d) => d.nutrient)).toEqual(
      expect.arrayContaining(["carbs", "sodium"])
    );

    // 3. Cut Shield Alert + 1-Set Routine Trimmer
    const alertState = createSampleDemoState("cut_shield_alert");
    const alertTdee = computeAdaptiveTdee({
      profile: alertState.profile,
      phaseConfig: alertState.phaseConfig,
      scaleEntries: alertState.scaleEntries,
      mealLogs: alertState.mealLogs,
      referenceDateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
    });
    expect(alertTdee.weeklyWeightChangePctBW).toBeLessThan(-0.8);

    const alertDiags = [
      analyzeCompoundExerciseHistory({
        exerciseTemplateId: "79D0BB3A",
        exerciseTitle: "Bench Press (Barbell)",
        entries: alertState.demoExerciseHistory["79D0BB3A"],
      }),
      analyzeCompoundExerciseHistory({
        exerciseTemplateId: "55E6546F",
        exerciseTitle: "Bent Over Row (Barbell)",
        entries: alertState.demoExerciseHistory["55E6546F"],
      }),
    ];
    expect(alertDiags[0].latestFatigueDropOffRatio).toBe(0.4);
    expect(alertDiags[1].latestFatigueDropOffRatio).toBe(0.4);

    const alertDecision = evaluatePhaseHealth({
      phaseConfig: alertState.phaseConfig,
      tdee: alertTdee,
      compoundDiagnostics: alertDiags,
      routines: alertState.hevyRoutines,
    });
    expect(alertDecision.status).toBe("cut_shield_alert");
    expect(alertDecision.recommendedRoutineAction).toBe("trim_late_set");
    expect(alertDecision.recommendedCalorieDeltaKcal).toBeGreaterThanOrEqual(150);
    expect(alertDecision.recommendedCalorieDeltaKcal).toBeLessThanOrEqual(250);

    const trimmedPlan = applyCutShieldTrimToRoutine(alertState.hevyRoutines[0], alertDecision);
    expect(trimmedPlan).not.toBeNull();
    expect(RoutineConversionPlanSchema.safeParse(trimmedPlan).success).toBe(true);
    expect(trimmedPlan!.exerciseDiffs[0].beforeWorkingSets).toBe(4);
    expect(trimmedPlan!.exerciseDiffs[0].afterWorkingSets).toBe(3);
    expect(trimmedPlan!.exerciseDiffs[0].warmupSetsPreserved).toBe(2);

    // 4. Lean Bulk Unlock (+1 set on priority muscles)
    const bulkState = createSampleDemoState("lean_bulk_unlock");
    const bulkTdee = computeAdaptiveTdee({
      profile: bulkState.profile,
      phaseConfig: bulkState.phaseConfig,
      scaleEntries: bulkState.scaleEntries,
      mealLogs: bulkState.mealLogs,
      referenceDateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
    });
    expect(bulkTdee.weeklyWeightChangePctBW).toBeGreaterThan(0.15);
    expect(bulkTdee.weeklyWeightChangePctBW).toBeLessThan(0.35);

    const bulkDiags = Object.entries(bulkState.demoExerciseHistory).map(([id, entries]) =>
      analyzeCompoundExerciseHistory({
        exerciseTemplateId: id,
        exerciseTitle: id,
        entries,
      })
    );
    const bulkDecision = evaluatePhaseHealth({
      phaseConfig: bulkState.phaseConfig,
      tdee: bulkTdee,
      compoundDiagnostics: bulkDiags,
      routines: bulkState.hevyRoutines,
    });
    expect(bulkDecision.status).toBe("bulk_unlock_volume");
    expect(bulkDecision.recommendedRoutineAction).toBe("add_priority_set");
    expect(bulkDecision.affectedExercises.length).toBeGreaterThanOrEqual(1);
    expect(bulkDecision.affectedExercises[0].fromWorkingSets).toBe(3);
    expect(bulkDecision.affectedExercises[0].toWorkingSets).toBe(4);

    // 5. Workout energy & future-session muscle-loss forecast + exercise swaps
    const legEnergy = analyzeHevyWorkoutEnergy({
      workout: todayLegWorkout,
      bodyWeightKg: 79,
    });
    expect(legEnergy.workingSets).toBeGreaterThan(8);
    expect(legEnergy.estimatedNetLiftBurnKcal).toBeGreaterThan(150);
    expect(legEnergy.estimatedNetLiftBurnKcal).toBeLessThan(520);

    const forecast = forecastMuscleRetentionAndSwaps({
      phaseConfig: alertState.phaseConfig,
      tdee: alertTdee,
      compoundDiagnostics: alertDiags,
      exerciseHistoryById: alertState.demoExerciseHistory,
      routines: alertState.hevyRoutines,
      avgDailyProteinG7d: 165,
    });
    expect(forecast.losingMuscleMassFlag).toBe(true);
    expect(forecast.riskLevel).toBe("high");
    expect(forecast.suggestedSwaps.length).toBeGreaterThanOrEqual(1);

    const swapPlan = applyExerciseSwapToRoutine({
      routine: alertState.hevyRoutines[0],
      swap: forecast.suggestedSwaps[0],
      targetPhase: "cut",
    });
    expect(
      swapPlan.hevyWritePayload.routine.exercises.some(
        (e) => e.exercise_template_id === forecast.suggestedSwaps[0].toTemplateId
      )
    ).toBe(true);
  });
});

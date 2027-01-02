import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIFTER_TARGETS,
  NutrientProfileSchema,
  type CutBulkAppState,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyWorkout,
  type MealLog,
  type ScaleEntry,
} from "@cutbulk/shared";
import {
  addDaysToDateKey,
  buildSample14DayPreviewState,
  buildWeeklyPlanDays,
  cmToFeetInches,
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  computeJourneyProgressView,
  createSampleDemoState,
  estimateExtraActivityBurn,
  estimateRoutineDurationMinutes,
  evaluateJourneyCoachInsight,
  feetInchesToCm,
  recommendJourneyRoutine,
} from "./index";

const TEST_CATALOG: HevyExerciseTemplate[] = [
  {
    id: "79D0BB3A",
    title: "Bench Press (Barbell)",
    type: "weight_reps",
    primary_muscle_group: "chest",
    secondary_muscle_groups: ["triceps", "shoulders"],
    equipment: "barbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "50DFDFAB",
    title: "Incline Bench Press (Dumbbell)",
    type: "weight_reps",
    primary_muscle_group: "chest",
    secondary_muscle_groups: ["shoulders", "triceps"],
    equipment: "dumbbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "55E6546F",
    title: "Bent Over Row (Barbell)",
    type: "weight_reps",
    primary_muscle_group: "upper_back",
    secondary_muscle_groups: ["lats", "biceps"],
    equipment: "barbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "039A3B12",
    title: "Seated Cable Row",
    type: "weight_reps",
    primary_muscle_group: "upper_back",
    secondary_muscle_groups: ["lats", "biceps"],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "6A6C31A5",
    title: "Lat Pulldown (Cable/Machine)",
    type: "weight_reps",
    primary_muscle_group: "lats",
    secondary_muscle_groups: ["biceps", "upper_back"],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "422B08F1",
    title: "Lateral Raise (Dumbbell)",
    type: "weight_reps",
    primary_muscle_group: "shoulders",
    secondary_muscle_groups: [],
    equipment: "dumbbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "93A552C6",
    title: "Triceps Rope Pushdown",
    type: "weight_reps",
    primary_muscle_group: "triceps",
    secondary_muscle_groups: [],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "81229927",
    title: "Incline Dumbbell Curl",
    type: "weight_reps",
    primary_muscle_group: "biceps",
    secondary_muscle_groups: [],
    equipment: "dumbbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "D04AC939",
    title: "Squat (Barbell)",
    type: "weight_reps",
    primary_muscle_group: "quadriceps",
    secondary_muscle_groups: ["glutes", "hamstrings"],
    equipment: "barbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "C7973E0E",
    title: "Leg Press (Machine)",
    type: "weight_reps",
    primary_muscle_group: "quadriceps",
    secondary_muscle_groups: ["glutes"],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "B5D3A742",
    title: "Bulgarian Split Squat",
    type: "weight_reps",
    primary_muscle_group: "quadriceps",
    secondary_muscle_groups: ["glutes"],
    equipment: "dumbbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "2B4B7310",
    title: "Romanian Deadlift (Barbell)",
    type: "weight_reps",
    primary_muscle_group: "hamstrings",
    secondary_muscle_groups: ["glutes", "lower_back"],
    equipment: "barbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "D57C2EC7",
    title: "Hip Thrust (Barbell)",
    type: "weight_reps",
    primary_muscle_group: "glutes",
    secondary_muscle_groups: ["hamstrings"],
    equipment: "barbell",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "11A123F3",
    title: "Seated Leg Curl (Machine)",
    type: "weight_reps",
    primary_muscle_group: "hamstrings",
    secondary_muscle_groups: [],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "B8127AD1",
    title: "Lying Leg Curl (Machine)",
    type: "weight_reps",
    primary_muscle_group: "hamstrings",
    secondary_muscle_groups: [],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "06745E58",
    title: "Standing Calf Raise",
    type: "weight_reps",
    primary_muscle_group: "calves",
    secondary_muscle_groups: [],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
  {
    id: "23A48484",
    title: "Cable Crunch",
    type: "weight_reps",
    primary_muscle_group: "abdominals",
    secondary_muscle_groups: [],
    equipment: "machine",
    is_custom: false,
    thumbnail_url: null,
  },
];

const TEMPLATES_BY_ID: Record<string, HevyExerciseTemplate> = Object.fromEntries(
  TEST_CATALOG.map((t) => [t.id, t])
);

function makeBaseJourneyState(overrides?: Partial<CutBulkAppState>): CutBulkAppState {
  const demo = createSampleDemoState("baseline_cut");
  return {
    ...demo,
    profile: {
      ...demo.profile,
      ageYears: 28,
      heightCm: 178,
      sex: "male",
      baselineWeightKg: 80,
      dailyActivityLevel: "lightly_active",
    },
    phaseConfig: {
      ...demo.phaseConfig,
      phaseType: "cut",
      onboardingCompleted: true,
      startWeightKg: 80,
      goalWeightKg: 70,
      targetDurationWeeks: 26,
      targetWeeklyRatePctBW: -0.48,
      plannedLiftDaysPerWeek: 4,
      sessionCapMinutes: 60,
      priorityMuscles: ["chest", "upper_back"],
      startedAtDateKey: "2026-12-01",
      optInWorkoutShareCard: false,
    },
    scaleEntries: [],
    mealLogs: [],
    extraActivities: [],
    hevyWorkouts: [],
    hevyRoutines: [],
    ...overrides,
  };
}

function makeMeal(
  dateKey: string,
  calories: number,
  proteinG: number,
  idSuffix = "1"
): MealLog {
  return {
    id: `meal_${dateKey}_${idSuffix}`,
    userId: "demo_lifter_alex",
    dateKey,
    loggedAt: `${dateKey}T12:30:00.000Z`,
    mealSlot: "lunch",
    items: [],
    totalNutrients: {
      ...DEFAULT_LIFTER_TARGETS,
      calories,
      proteinG,
    },
  };
}

describe("@cutbulk/phase-engine — Journey Coach & Daily Energy Ledger", () => {
  describe("1. computeGoalRateFromTimeline (10 kg / 6-month cut & rate clamps)", () => {
    it("computes exact 80 kg -> 70 kg over 26 weeks (~6 months) cut pacing", () => {
      const plan = computeGoalRateFromTimeline({
        startWeightKg: 80,
        goalWeightKg: 70,
        targetDurationWeeks: 26,
      });

      expect(plan.phaseType).toBe("cut");
      // -10 kg / 26 wk = -0.3846 kg/wk => -0.38 kg/wk (-0.48% BW/wk) => -423 kcal/day
      expect(plan.weeklyDeltaKg).toBe(-0.38);
      expect(plan.targetWeeklyRatePctBW).toBe(-0.48);
      expect(plan.dailyDeltaKcal).toBe(-423);
    });

    it("clamps overly aggressive cut timelines at -1.0% BW/wk and lean bulks at +0.55% BW/wk", () => {
      const extremeCut = computeGoalRateFromTimeline({
        startWeightKg: 80,
        goalWeightKg: 60,
        targetDurationWeeks: 10,
      });
      expect(extremeCut.phaseType).toBe("cut");
      expect(extremeCut.targetWeeklyRatePctBW).toBe(-1);
      expect(extremeCut.weeklyDeltaKg).toBe(-0.8);
      expect(extremeCut.dailyDeltaKcal).toBe(-880);

      const extremeBulk = computeGoalRateFromTimeline({
        startWeightKg: 75,
        goalWeightKg: 86,
        targetDurationWeeks: 10,
      });
      expect(extremeBulk.phaseType).toBe("lean_bulk");
      expect(extremeBulk.targetWeeklyRatePctBW).toBe(0.55);
      expect(extremeBulk.weeklyDeltaKg).toBe(0.41);
      expect(extremeBulk.dailyDeltaKcal).toBe(454);

      const recomp = computeGoalRateFromTimeline({
        startWeightKg: 78,
        goalWeightKg: 77.6,
        targetDurationWeeks: 16,
      });
      expect(recomp.phaseType).toBe("recomp");
    });
  });

  describe("2. estimateExtraActivityBurn (Net METs without resting BMR double-counting)", () => {
    it("computes distance-aware net running burn (~0.98 kcal/kg/km) and Compendium net METs for walking/cardio", () => {
      // 80 kg runner covering 5 km in 30 min (10 km/h): net cost = 0.98 * 80 * 5 = 392 kcal
      // (Gross burn would be ~432 kcal; resting 40 kcal is already in daily BMR!)
      const run5kNet = estimateExtraActivityBurn({
        activityType: "run",
        durationMinutes: 30,
        weightKg: 80,
        distanceKm: 5,
      });
      expect(run5kNet).toBe(392);

      // Moderate run without distance: 8.3 net METs * 80 kg * 0.5 h = 332 kcal
      const runModerateNoDist = estimateExtraActivityBurn({
        activityType: "run",
        durationMinutes: 30,
        weightKg: 80,
        intensity: "moderate",
      });
      expect(runModerateNoDist).toBe(332);

      // Moderate 45-min walk at 80 kg: 3.0 net METs * 80 * 0.75 h = 180 kcal (not ~240 gross)
      const walk45 = estimateExtraActivityBurn({
        activityType: "walk",
        durationMinutes: 45,
        weightKg: 80,
        intensity: "moderate",
      });
      expect(walk45).toBe(180);

      expect(
        estimateExtraActivityBurn({
          activityType: "walk",
          durationMinutes: 45,
          weightKg: 80,
          intensity: "easy",
        })
      ).toBe(Math.round(2.2 * 80 * 0.75));

      expect(
        estimateExtraActivityBurn({
          activityType: "hiit",
          durationMinutes: 20,
          weightKg: 80,
          intensity: "vigorous",
        })
      ).toBe(Math.round(9.2 * 80 * (20 / 60)));
    });
  });

  describe("3. computeDailyEnergyLedger (Hevy weight override, BMR+NEAT, Hevy workout + run burn summation)", () => {
    it("uses onboarding weight initially, then overrides with smoothed Hevy EWMA weight and Katch-McArdle BMR", () => {
      const onboardingState = makeBaseJourneyState();
      const ledgerOnboarding = computeDailyEnergyLedger({
        state: onboardingState,
        dateKey: "2026-12-01",
        templatesById: TEMPLATES_BY_ID,
      });

      expect(ledgerOnboarding.weightSource).toBe("onboarding");
      expect(ledgerOnboarding.currentWeightKg).toBe(80);
      // Mifflin-St Jeor: 10*80 + 6.25*178 - 5*28 + 5 = 800 + 1112.5 - 140 + 5 = 1777.5 -> 1778
      expect(ledgerOnboarding.bmrKcal).toBe(1778);
      // lightly_active: 0.30 * 1778 = 533 -> resting = 2311
      expect(ledgerOnboarding.baseNeatKcal).toBe(533);
      expect(ledgerOnboarding.restingDailyBurnKcal).toBe(2311);
      expect(ledgerOnboarding.goalDailyDeltaKcal).toBe(-423);
      expect(ledgerOnboarding.recommendedIntakeKcal).toBe(2311 - 423);
      expect(NutrientProfileSchema.safeParse(ledgerOnboarding.macroTargets).success).toBe(true);
      // Cut protein: 2.1 g/kg * 80 = 168 g
      expect(ledgerOnboarding.macroTargets.proteinG).toBe(168);

      // Now sync Hevy scale weigh-ins (78.0 -> 77.2 kg with leanMassKg = 64.5)
      const hevyScale: ScaleEntry[] = [
        {
          dateKey: "2026-12-10",
          weightKg: 78.0,
          leanMassKg: 64.5,
          source: "hevy",
          syncedToHevy: true,
        },
        {
          dateKey: "2026-12-11",
          weightKg: 77.2,
          source: "hevy",
          syncedToHevy: true,
        },
      ];
      const ledgerHevy = computeDailyEnergyLedger({
        state: makeBaseJourneyState({ scaleEntries: hevyScale }),
        dateKey: "2026-12-11",
        templatesById: TEMPLATES_BY_ID,
      });

      expect(ledgerHevy.weightSource).toBe("hevy");
      // 7-day EWMA: 0.25 * 77.2 + 0.75 * 78.0 = 77.8 kg
      expect(ledgerHevy.currentWeightKg).toBe(77.8);
      // Katch-McArdle carried forward from Dec 10 LBM (64.5 kg): 370 + 21.6 * 64.5 = 1763.2 -> 1763
      expect(ledgerHevy.bmrKcal).toBe(1763);
    });

    it("sums resting burn + Hevy lift net burn + extra run burn and tracks signed remaining calories", () => {
      const dateKey = "2026-12-15";
      const upperWorkout: HevyWorkout = {
        id: "wk_upper_dec15",
        title: "Upper Strength",
        start_time: `${dateKey}T17:00:00.000Z`,
        end_time: `${dateKey}T18:00:00.000Z`,
        media: [],
        exercises: [
          {
            title: "Bench Press (Barbell)",
            exercise_template_id: "79D0BB3A",
            sets: [
              { type: "warmup", weight_kg: 50, reps: 8 },
              { type: "normal", weight_kg: 90, reps: 8 },
              { type: "normal", weight_kg: 90, reps: 8 },
              { type: "normal", weight_kg: 90, reps: 7 },
            ],
          },
          {
            title: "Bent Over Row (Barbell)",
            exercise_template_id: "55E6546F",
            sets: [
              { type: "normal", weight_kg: 80, reps: 8 },
              { type: "normal", weight_kg: 80, reps: 8 },
              { type: "normal", weight_kg: 80, reps: 8 },
            ],
          },
        ],
      };

      const runBurn = estimateExtraActivityBurn({
        activityType: "run",
        durationMinutes: 28,
        weightKg: 80,
        distanceKm: 4.5,
      });

      const state = makeBaseJourneyState({
        hevyWorkouts: [upperWorkout],
        extraActivities: [
          {
            id: "act_run_1",
            dateKey,
            loggedAt: `${dateKey}T07:30:00.000Z`,
            activityType: "run",
            title: "Morning 4.5 km Run",
            durationMinutes: 28,
            intensity: "moderate",
            distanceKm: 4.5,
            caloriesBurned: runBurn,
          },
        ],
        mealLogs: [makeMeal(dateKey, 1650, 145)],
      });

      const ledger = computeDailyEnergyLedger({
        state,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      expect(ledger.hevyLiftBurnKcal).toBeGreaterThan(150);
      expect(ledger.extraActivityBurnKcal).toBe(runBurn);
      expect(ledger.totalBurnedTodayKcal).toBe(
        ledger.restingDailyBurnKcal + ledger.hevyLiftBurnKcal + runBurn
      );
      expect(ledger.recommendedIntakeKcal).toBe(
        ledger.totalBurnedTodayKcal + ledger.goalDailyDeltaKcal
      );
      expect(ledger.consumedKcal).toBe(1650);
      expect(ledger.remainingIntakeKcal).toBe(ledger.recommendedIntakeKcal - 1650);
      expect(ledger.netBalanceVsBurnKcal).toBe(1650 - ledger.totalBurnedTodayKcal);

      // Over-eating yields signed negative remainingIntakeKcal
      const overLedger = computeDailyEnergyLedger({
        state: makeBaseJourneyState({
          mealLogs: [makeMeal(dateKey, 2500, 170)],
        }),
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(overLedger.remainingIntakeKcal).toBeLessThan(0);
    });

    it("gently adapts restingDailyBurnKcal with observed non-exercise expenditure when credibilityWeight > 0.25 and enforces muscle-sparing floor", () => {
      // 14 days at 1950 kcal with flat 80.0 kg weight => observed TDEE (~1950) is below prior resting (~2311)
      const scaleEntries: ScaleEntry[] = Array.from({ length: 15 }, (_, idx) => ({
        dateKey: addDaysToDateKey("2026-12-01", idx),
        weightKg: 80.0,
        source: "local" as const,
        syncedToHevy: false,
      }));
      const mealLogs: MealLog[] = Array.from({ length: 14 }, (_, idx) =>
        makeMeal(addDaysToDateKey("2026-12-02", idx), 1950, 168)
      );

      const adaptedLedger = computeDailyEnergyLedger({
        state: makeBaseJourneyState({ scaleEntries, mealLogs }),
        dateKey: "2026-12-15",
        templatesById: TEMPLATES_BY_ID,
      });

      expect(adaptedLedger.weightSource).toBe("local");
      expect(adaptedLedger.restingDailyBurnKcal).toBeLessThan(2311);
      expect(adaptedLedger.bmrKcal + adaptedLedger.baseNeatKcal).toBe(
        adaptedLedger.restingDailyBurnKcal
      );

      // Muscle-sparing floor protection: Math.max(1200, Math.round(bmrKcal * 0.85))
      const tinyAthleteState = makeBaseJourneyState({
        profile: {
          ...makeBaseJourneyState().profile,
          sex: "female",
          heightCm: 158,
          ageYears: 34,
          baselineWeightKg: 54,
          dailyActivityLevel: "sedentary",
        },
        phaseConfig: {
          ...makeBaseJourneyState().phaseConfig,
          startWeightKg: 54,
          goalWeightKg: 46,
          targetDurationWeeks: 12,
        },
      });
      const floorLedger = computeDailyEnergyLedger({
        state: tinyAthleteState,
        dateKey: "2026-12-01",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(floorLedger.recommendedIntakeKcal).toBeGreaterThanOrEqual(
        Math.max(1200, Math.round(floorLedger.bmrKcal * 0.85))
      );
    });
  });

  describe("4. evaluateJourneyCoachInsight (Shoutouts, Motivations & Neutral length/tone invariants)", () => {
    it("emits neutral prompt when 0 meals & 0 workouts are logged on Day 1", () => {
      const state = makeBaseJourneyState();
      const ledger = computeDailyEnergyLedger({
        state,
        dateKey: "2026-12-01",
        templatesById: TEMPLATES_BY_ID,
      });
      const insight = evaluateJourneyCoachInsight({
        state,
        ledger,
        dateKey: "2026-12-01",
        templatesById: TEMPLATES_BY_ID,
      });

      expect(insight.tone).toBe("neutral");
      expect(insight.headline.length).toBeLessThanOrEqual(72);
      expect(insight.detail.length).toBeLessThanOrEqual(115);
      expect(insight.headline).toContain(`${ledger.recommendedIntakeKcal} kcal`);
    });

    it("emits a shoutout when calories are within +-12% and protein >= 85%", () => {
      const dateKey = "2026-12-10";
      const baseState = makeBaseJourneyState();
      const baseLedger = computeDailyEnergyLedger({
        state: baseState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      const stateOnTarget = makeBaseJourneyState({
        mealLogs: [
          makeMeal(
            dateKey,
            baseLedger.recommendedIntakeKcal - 40,
            Math.round(baseLedger.macroTargets.proteinG * 0.92)
          ),
        ],
      });
      const ledger = computeDailyEnergyLedger({
        state: stateOnTarget,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const insight = evaluateJourneyCoachInsight({
        state: stateOnTarget,
        ledger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      expect(insight.tone).toBe("shoutout");
      expect(insight.headline.length).toBeLessThanOrEqual(72);
      expect(insight.detail.length).toBeLessThanOrEqual(115);
    });

    it("emits a multi-week weight trend shoutout when Hevy weigh-ins track within +-20% of planned pace", () => {
      // Planned pace for 80 -> 70 kg over 26 wks is ~-0.385 kg/wk (-0.055 kg/day)
      const scaleEntries: ScaleEntry[] = Array.from({ length: 16 }, (_, idx) => ({
        dateKey: addDaysToDateKey("2026-12-01", idx),
        weightKg: Number((80 - idx * 0.055).toFixed(2)),
        source: "hevy" as const,
        syncedToHevy: true,
      }));
      const dateKey = addDaysToDateKey("2026-12-01", 15);
      const state = makeBaseJourneyState({ scaleEntries });
      const ledger = computeDailyEnergyLedger({
        state,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const insight = evaluateJourneyCoachInsight({
        state,
        ledger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      expect(insight.tone).toBe("shoutout");
      expect(insight.progressPct).toBeGreaterThan(0);
      expect(insight.headline.length).toBeLessThanOrEqual(72);
      expect(insight.detail.length).toBeLessThanOrEqual(115);
    });

    it("emits constructive motivation on cut calorie overshoot (>200 kcal), lagging protein, and compound strength dips", () => {
      const dateKey = "2026-12-12";
      const baseLedger = computeDailyEnergyLedger({
        state: makeBaseJourneyState(),
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      // A) Over calorie target on cut by > 200 kcal
      const overState = makeBaseJourneyState({
        mealLogs: [makeMeal(dateKey, baseLedger.recommendedIntakeKcal + 260, 165)],
      });
      const overLedger = computeDailyEnergyLedger({
        state: overState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const overInsight = evaluateJourneyCoachInsight({
        state: overState,
        ledger: overLedger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(overInsight.tone).toBe("motivate");
      expect(overInsight.headline).toContain("260 kcal above target");
      expect(overInsight.headline.length).toBeLessThanOrEqual(72);
      expect(overInsight.detail.length).toBeLessThanOrEqual(115);

      // B) Lagging protein (< 65% of protein target when > 65% of calories eaten)
      const lowProteinState = makeBaseJourneyState({
        mealLogs: [
          makeMeal(dateKey, Math.round(baseLedger.recommendedIntakeKcal * 0.8), 75),
        ],
      });
      const lowProtLedger = computeDailyEnergyLedger({
        state: lowProteinState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const lowProtInsight = evaluateJourneyCoachInsight({
        state: lowProteinState,
        ledger: lowProtLedger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(lowProtInsight.tone).toBe("motivate");
      expect(lowProtInsight.headline.toLowerCase()).toContain("protein");
      expect(lowProtInsight.headline.length).toBeLessThanOrEqual(72);

      // C) Compound lift strength dip on a cut
      const dippingHistory: Record<string, HevyExerciseHistoryEntry[]> = {
        "79D0BB3A": [
          {
            workout_id: "w1",
            workout_title: "Upper A",
            workout_start_time: "2026-11-28T17:00:00.000Z",
            workout_end_time: "2026-11-28T18:00:00.000Z",
            exercise_template_id: "79D0BB3A",
            weight_kg: 92.5,
            reps: 8,
            rpe: 8.5,
            set_type: "normal",
          },
          {
            workout_id: "w2",
            workout_title: "Upper A",
            workout_start_time: "2026-12-11T17:00:00.000Z",
            workout_end_time: "2026-12-11T18:00:00.000Z",
            exercise_template_id: "79D0BB3A",
            weight_kg: 85,
            reps: 7,
            rpe: 10,
            set_type: "normal",
          },
        ],
      };
      const dipInsight = evaluateJourneyCoachInsight({
        state: makeBaseJourneyState(),
        ledger: baseLedger,
        dateKey,
        exerciseHistoryById: dippingHistory,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(dipInsight.tone).toBe("motivate");
      expect(dipInsight.headline.toLowerCase()).toContain("strength dipped");
      expect(dipInsight.headline.length).toBeLessThanOrEqual(72);
      expect(dipInsight.detail.length).toBeLessThanOrEqual(115);

      // D) Workout/cardio logged today + intake on track -> workout shoutout
      const activeState = makeBaseJourneyState({
        extraActivities: [
          {
            id: "act_walk_shout",
            dateKey,
            loggedAt: `${dateKey}T10:00:00.000Z`,
            activityType: "walk",
            title: "Brisk Walk",
            durationMinutes: 45,
            intensity: "moderate",
            caloriesBurned: 180,
          },
        ],
        mealLogs: [makeMeal(dateKey, baseLedger.recommendedIntakeKcal + 180, 165)],
      });
      const activeLedger = computeDailyEnergyLedger({
        state: activeState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const activeInsight = evaluateJourneyCoachInsight({
        state: activeState,
        ledger: activeLedger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(activeInsight.tone).toBe("shoutout");
      expect(activeInsight.headline).toContain("Strong work");

      // E) Severe under-eating on a Lean Bulk -> fuel motivation
      const bulkUnderState = makeBaseJourneyState({
        phaseConfig: {
          ...makeBaseJourneyState().phaseConfig,
          phaseType: "lean_bulk",
          startWeightKg: 78,
          goalWeightKg: 84,
          targetDurationWeeks: 26,
        },
        mealLogs: [makeMeal(dateKey, 1400, 110)],
      });
      const bulkUnderLedger = computeDailyEnergyLedger({
        state: bulkUnderState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      const bulkUnderInsight = evaluateJourneyCoachInsight({
        state: bulkUnderState,
        ledger: bulkUnderLedger,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(bulkUnderInsight.tone).toBe("motivate");
      expect(bulkUnderInsight.headline.length).toBeLessThanOrEqual(72);
    });
  });

  describe("5. recommendJourneyRoutine (48h Hevy freshness rotation + Cut/Bulk/Maintain volume adaptation)", () => {
    it("rotates away from Upper muscles trained yesterday to recommend fresh Lower muscles today", () => {
      const dateKey = "2026-12-15";
      const yesterdayUpper: HevyWorkout = {
        id: "wk_yesterday_upper",
        title: "Upper Push & Row",
        start_time: "2026-12-14T17:00:00.000Z",
        end_time: "2026-12-14T18:00:00.000Z",
        media: [],
        exercises: [
          {
            title: "Bench Press (Barbell)",
            exercise_template_id: "79D0BB3A",
            sets: [
              { type: "normal", weight_kg: 90, reps: 8 },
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
              { type: "normal", weight_kg: 80, reps: 8 },
            ],
          },
          {
            title: "Lateral Raise (Dumbbell)",
            exercise_template_id: "422B08F1",
            sets: [
              { type: "normal", weight_kg: 12, reps: 12 },
              { type: "normal", weight_kg: 12, reps: 12 },
            ],
          },
        ],
      };

      const cutState = makeBaseJourneyState({ hevyWorkouts: [yesterdayUpper] });
      const cutLedger = computeDailyEnergyLedger({
        state: cutState,
        dateKey,
        templatesById: TEMPLATES_BY_ID,
      });

      const todayRec = recommendJourneyRoutine({
        state: cutState,
        ledger: cutLedger,
        dateKey,
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
        dayOffset: 0,
      });

      // Must recommend fresh Lower session on dayOffset=0 after Upper yesterday
      expect(todayRec.sessionTitle).toContain("Lower");
      expect(todayRec.adaptationTag).toBe("Cut · Keep strength");
      expect(todayRec.exercises.length).toBeGreaterThanOrEqual(4);
      // Every exercise templateId must belong to the verified catalog
      const catalogIdSet = new Set(TEST_CATALOG.map((c) => c.id));
      for (const ex of todayRec.exercises) {
        expect(catalogIdSet.has(ex.templateId)).toBe(true);
        expect(ex.sets).toBeGreaterThanOrEqual(2);
        expect(ex.sets).toBeLessThanOrEqual(3);
      }
      expect(todayRec.totalWorkingSets).toBe(
        todayRec.exercises.reduce((s, e) => s + e.sets, 0)
      );

      // dayOffset=1 rotates back to Upper for tomorrow
      const tomorrowRec = recommendJourneyRoutine({
        state: cutState,
        ledger: cutLedger,
        dateKey,
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
        dayOffset: 1,
      });
      expect(tomorrowRec.sessionTitle).toContain("Upper");
    });

    it("adapts user's synced Hevy routines across Cut, Lean Bulk, and Maintain calorie phases", () => {
      const demoBulk = createSampleDemoState("lean_bulk_unlock");
      const bulkState: CutBulkAppState = {
        ...demoBulk,
        phaseConfig: {
          ...demoBulk.phaseConfig,
          phaseType: "lean_bulk",
          startWeightKg: 78,
          goalWeightKg: 84,
          targetDurationWeeks: 26,
        },
        // Yesterday was Upper A -> today should pick fresh Lower routine from synced routines!
        hevyWorkouts: [
          {
            ...demoBulk.hevyWorkouts[0],
            routine_id: "routine_upper_a",
            start_time: "2026-12-22T17:00:00.000Z",
            end_time: "2026-12-22T18:00:00.000Z",
          },
        ],
      };

      const bulkLedger = computeDailyEnergyLedger({
        state: bulkState,
        dateKey: "2026-12-23",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(bulkLedger.goalDailyDeltaKcal).toBeGreaterThanOrEqual(150);

      const bulkRec = recommendJourneyRoutine({
        state: bulkState,
        ledger: bulkLedger,
        dateKey: "2026-12-23",
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
      });

      expect(bulkRec.sourceHevyRoutineId).toBe("routine_lower_a");
      expect(bulkRec.adaptationTag).toBe("Bulk · Add reps");
      for (const ex of bulkRec.exercises) {
        expect(ex.sets).toBeGreaterThanOrEqual(3);
        expect(ex.sets).toBeLessThanOrEqual(4);
        expect(ex.repStart).toBeGreaterThanOrEqual(8);
        expect(ex.repEnd).toBeLessThanOrEqual(12);
      }

      // Maintain phase check (80 -> 80 kg)
      const maintainState = makeBaseJourneyState({
        phaseConfig: {
          ...makeBaseJourneyState().phaseConfig,
          phaseType: "recomp",
          startWeightKg: 80,
          goalWeightKg: 80,
          targetDurationWeeks: 26,
          targetWeeklyRatePctBW: 0,
        },
      });
      const maintainLedger = computeDailyEnergyLedger({
        state: maintainState,
        dateKey: "2026-12-15",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(maintainLedger.goalDailyDeltaKcal).toBe(0);

      const maintainRec = recommendJourneyRoutine({
        state: maintainState,
        ledger: maintainLedger,
        dateKey: "2026-12-15",
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(maintainRec.adaptationTag).toBe("Maintain · Steady sets");
      for (const ex of maintainRec.exercises) {
        expect(ex.sets).toBe(3);
        expect(ex.repStart).toBe(8);
        expect(ex.repEnd).toBe(10);
      }

      // Dipping compound history trims sets to 2 on affected lift to protect muscle
      const alertDemo = createSampleDemoState("cut_shield_alert");
      const alertState: CutBulkAppState = {
        ...alertDemo,
        hevyWorkouts: [
          {
            ...alertDemo.hevyWorkouts[1],
            routine_id: "routine_lower_b",
            start_time: "2026-12-22T17:00:00.000Z",
            end_time: "2026-12-22T18:00:00.000Z",
          },
        ],
      };
      const alertLedger = computeDailyEnergyLedger({
        state: alertState,
        dateKey: "2026-12-23",
        templatesById: TEMPLATES_BY_ID,
      });
      const dipRec = recommendJourneyRoutine({
        state: alertState,
        ledger: alertLedger,
        dateKey: "2026-12-23",
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
        exerciseHistoryById: alertDemo.demoExerciseHistory,
      });
      expect(dipRec.adaptationTag).toBe("Cut · Strength protected");
      const benchEx = dipRec.exercises.find((e) => e.templateId === "79D0BB3A");
      expect(benchEx?.sets).toBe(2);
    });

    it("handles P0-P2 boundary cases: goal-reached maintenance landing, 2-week plateau check, crash-deficit guard, lbs copy, walk/cycle distance speed, and synced routine preservation", () => {
      // 1) Goal-reached maintenance landing (80 -> 70 kg cut reaches 69.5 kg)
      const reachedState = makeBaseJourneyState({
        scaleEntries: [
          { dateKey: "2026-12-01", weightKg: 80.0, source: "hevy", syncedToHevy: true },
          { dateKey: "2027-05-20", weightKg: 69.8, source: "hevy", syncedToHevy: true },
          { dateKey: "2027-05-27", weightKg: 69.5, source: "hevy", syncedToHevy: true },
        ],
      });
      const reachedLedger = computeDailyEnergyLedger({
        state: reachedState,
        dateKey: "2027-05-27",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(reachedLedger.goalReached).toBe(true);
      expect(reachedLedger.goalDailyDeltaKcal).toBe(0);
      expect(reachedLedger.recommendedIntakeKcal).toBe(reachedLedger.totalBurnedTodayKcal);
      const reachedInsight = evaluateJourneyCoachInsight({
        state: reachedState,
        ledger: reachedLedger,
        dateKey: "2027-05-27",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(reachedInsight.tone).toBe("shoutout");
      expect(reachedInsight.badge).toBe("Goal reached");

      // 2) 2-week plateau nudge at Week 4 when scale held flat at 78.0 kg
      const plateauState = makeBaseJourneyState({
        profile: { ...makeBaseJourneyState().profile, weightUnit: "lbs" },
        scaleEntries: [
          { dateKey: "2026-12-01", weightKg: 80.0, source: "hevy", syncedToHevy: true },
          { dateKey: "2026-12-15", weightKg: 78.0, source: "hevy", syncedToHevy: true },
          { dateKey: "2026-12-22", weightKg: 78.0, source: "hevy", syncedToHevy: true },
          { dateKey: "2026-12-29", weightKg: 78.0, source: "hevy", syncedToHevy: true },
        ],
      });
      const plateauLedger = computeDailyEnergyLedger({
        state: plateauState,
        dateKey: "2026-12-29",
        templatesById: TEMPLATES_BY_ID,
      });
      const plateauInsight = evaluateJourneyCoachInsight({
        state: plateauState,
        ledger: plateauLedger,
        dateKey: "2026-12-29",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(plateauInsight.tone).toBe("motivate");
      expect(plateauInsight.badge).toBe("Plateau check");
      expect(plateauInsight.detail).toContain("lbs");
      expect(plateauInsight.detail).not.toContain("70 kg");

      // 3) Crash-deficit post-workout guard (300 kcal dinner + 600 kcal run must motivate refueling, NOT shoutout)
      const crashState = makeBaseJourneyState({
        mealLogs: [
          {
            ...makeMeal("2026-12-15", 300, 22),
            mealSlot: "dinner",
          },
        ],
        extraActivities: [
          {
            id: "act_crash_run",
            dateKey: "2026-12-15",
            loggedAt: "2026-12-15T18:00:00.000Z",
            activityType: "run",
            title: "Run",
            durationMinutes: 45,
            intensity: "vigorous",
            caloriesBurned: 600,
          },
        ],
      });
      const crashLedger = computeDailyEnergyLedger({
        state: crashState,
        dateKey: "2026-12-15",
        templatesById: TEMPLATES_BY_ID,
      });
      const crashInsight = evaluateJourneyCoachInsight({
        state: crashState,
        ledger: crashLedger,
        dateKey: "2026-12-15",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(crashInsight.tone).toBe("motivate");
      expect(crashInsight.badge).toBe("Refuel muscle");

      // 4) Walk & Cycle distance speed scaling + imperial height round-trip
      const walkSlow = estimateExtraActivityBurn({
        activityType: "walk",
        durationMinutes: 60,
        weightKg: 80,
        distanceKm: 3,
      });
      const walkBrisk = estimateExtraActivityBurn({
        activityType: "walk",
        durationMinutes: 60,
        weightKg: 80,
        distanceKm: 6.2,
      });
      expect(walkBrisk).toBeGreaterThan(walkSlow + 120);

      const cycleEasy = estimateExtraActivityBurn({
        activityType: "cycle",
        durationMinutes: 45,
        weightKg: 80,
        distanceKm: 10,
      });
      const cycleFast = estimateExtraActivityBurn({
        activityType: "cycle",
        durationMinutes: 45,
        weightKg: 80,
        distanceKm: 24,
      });
      expect(cycleFast).toBeGreaterThan(cycleEasy + 200);

      const fi = cmToFeetInches(178);
      expect(fi).toEqual({ feet: 5, inches: 10 });
      expect(feetInchesToCm(fi.feet, fi.inches)).toBe(178);

      // 5) Synced 7-exercise Hevy routine under 45m cap keeps all 7 exercises (zero destructive deletion)
      const sevenExRoutine = {
        id: "hevy_rt_7",
        title: "Full Upper",
        folder_id: null,
        exercises: TEST_CATALOG.slice(0, 7).map((tpl, idx) => ({
          index: idx,
          title: tpl.title,
          exercise_template_id: tpl.id,
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "normal" as const, weight_kg: 80, reps: 8 },
            { index: 1, type: "normal" as const, weight_kg: 80, reps: 8 },
            { index: 2, type: "normal" as const, weight_kg: 80, reps: 8 },
          ],
        })),
      };
      const capState = makeBaseJourneyState({
        phaseConfig: { ...makeBaseJourneyState().phaseConfig, sessionCapMinutes: 45 },
        hevyRoutines: [sevenExRoutine],
      });
      const capLedger = computeDailyEnergyLedger({
        state: capState,
        dateKey: "2026-12-15",
        templatesById: TEMPLATES_BY_ID,
      });
      const capRec = recommendJourneyRoutine({
        state: capState,
        ledger: capLedger,
        dateKey: "2026-12-15",
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(capRec.exercises).toHaveLength(7);
      expect(estimateRoutineDurationMinutes(capRec.exercises)).toBeGreaterThan(20);
    });

    it("supports stable plan-based lift pre-credit, burn overrides, cardio double-count flag, 7-day weekday plan, and Progress trend/adjustment summary", () => {
      // 2026-12-21 is Monday; plannedLiftWeekdays = ["mon", "wed", "fri"]
      const baseWithSchedule = makeBaseJourneyState({
        phaseConfig: {
          ...makeBaseJourneyState().phaseConfig,
          startedAtDateKey: "2026-11-24",
          plannedLiftDaysPerWeek: 3,
          plannedLiftWeekdays: ["mon", "wed", "fri"],
          sessionCapMinutes: 60,
        },
      });

      // Morning on planned Lift Day (Mon Dec 21) pre-credits lift burn; Rest Day (Tue Dec 22) does not
      const monMorning = computeDailyEnergyLedger({
        state: baseWithSchedule,
        dateKey: "2026-12-21",
        templatesById: TEMPLATES_BY_ID,
      });
      const tueRest = computeDailyEnergyLedger({
        state: baseWithSchedule,
        dateKey: "2026-12-22",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(monMorning.isPlannedLiftDay).toBe(true);
      expect(monMorning.plannedLiftPreCreditKcal).toBeGreaterThan(200);
      expect(monMorning.isLiftBurnPlanned).toBe(true);
      // Exact reconciling equation: displayBurnKcal = resting + effectiveLift + activity, and displayBurnKcal + goalDelta = target
      expect(monMorning.displayBurnKcal).toBe(
        monMorning.restingDailyBurnKcal +
          monMorning.effectiveLiftBurnKcal +
          monMorning.extraActivityBurnKcal
      );
      expect(monMorning.displayBurnKcal + monMorning.goalDailyDeltaKcal).toBe(
        monMorning.recommendedIntakeKcal
      );
      expect(tueRest.isPlannedLiftDay).toBe(false);
      expect(tueRest.plannedLiftPreCreditKcal).toBe(0);
      expect(tueRest.isLiftBurnPlanned).toBe(false);
      expect(tueRest.displayBurnKcal + tueRest.goalDailyDeltaKcal).toBe(
        tueRest.recommendedIntakeKcal
      );
      expect(monMorning.recommendedIntakeKcal).toBeGreaterThan(tueRest.recommendedIntakeKcal + 200);

      // Once Hevy syncs on Mon Dec 21 (including a treadmill cardio set) + user also logged a separate Run -> pre-credit swaps out, burn override works, and cardioOverlapDetected fires!
      const syncedCardioLift: HevyWorkout = {
        id: "wk_mon_cardio_lift",
        title: "Upper + Treadmill Run",
        start_time: "2026-12-21T17:00:00.000Z",
        end_time: "2026-12-21T18:00:00.000Z",
        media: [],
        exercises: [
          {
            title: "Bench Press (Barbell)",
            exercise_template_id: "79D0BB3A",
            sets: [
              { type: "normal", weight_kg: 90, reps: 8 },
              { type: "normal", weight_kg: 90, reps: 8 },
            ],
          },
          {
            title: "Treadmill Run",
            exercise_template_id: "1B89CA1B",
            sets: [{ type: "normal", distance_meters: 3000, duration_seconds: 900 }],
          },
        ],
      };
      const syncedState = {
        ...baseWithSchedule,
        hevyWorkouts: [syncedCardioLift],
        hevyWorkoutBurnOverrides: { wk_mon_cardio_lift: 310 },
        extraActivities: [
          {
            id: "act_dup_run",
            dateKey: "2026-12-21",
            loggedAt: "2026-12-21T18:10:00.000Z",
            activityType: "run" as const,
            title: "Run",
            durationMinutes: 15,
            intensity: "moderate" as const,
            caloriesBurned: 160,
          },
        ],
      };
      const monEvening = computeDailyEnergyLedger({
        state: syncedState,
        dateKey: "2026-12-21",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(monEvening.plannedLiftPreCreditKcal).toBe(0);
      expect(monEvening.hevyLiftBurnKcal).toBe(310);
      expect(monEvening.cardioOverlapDetected).toBe(true);

      // 7-Day Weekday Plan Strip (Mon-Sun)
      const weekPlan = buildWeeklyPlanDays({
        state: baseWithSchedule,
        referenceDateKey: "2026-12-23",
        catalog: TEST_CATALOG,
        templatesById: TEMPLATES_BY_ID,
      });
      expect(weekPlan).toHaveLength(7);
      expect(weekPlan.filter((d) => d.isLiftDay)).toHaveLength(3);
      expect(weekPlan.find((d) => d.weekdayKey === "wed")?.isToday).toBe(true);
      expect(weekPlan.find((d) => d.weekdayKey === "tue")?.routine).toBeNull();

      // Progress View: behind-pace weigh-ins show Trend vs Plan chart + explicit Plan Adjustment explanation
      const behindProgressState: CutBulkAppState = {
        ...baseWithSchedule,
        scaleEntries: [
          { dateKey: "2026-11-24", weightKg: 80.0, source: "hevy", syncedToHevy: true },
          { dateKey: "2026-12-14", weightKg: 79.8, source: "hevy", syncedToHevy: true },
          { dateKey: "2026-12-21", weightKg: 79.7, source: "hevy", syncedToHevy: true },
        ],
        mealLogs: [makeMeal("2026-12-20", 1900, 165), makeMeal("2026-12-21", 2100, 160)],
      };
      const progressView = computeJourneyProgressView({
        state: behindProgressState,
        referenceDateKey: "2026-12-21",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(progressView.chartPoints.length).toBeGreaterThanOrEqual(3);
      expect(progressView.weekStrip).toHaveLength(7);
      expect(progressView.loggedDays7).toBe(2);
      expect(progressView.isCalibrating).toBe(false);
      expect(progressView.actualWeeklyRateKg).not.toBeNull();
      expect(progressView.planAdjustment.visible).toBe(true);
      expect(progressView.planAdjustment.summary).toContain("Target adjusted");
      expect(progressView.planAdjustment.suggestedExtendWeeks).toBeGreaterThanOrEqual(2);

      // Day-1 honesty: partial meal still counts in loggedDays7 (never 0/7 after logging!) and isCalibrating is true
      const day1State: CutBulkAppState = {
        ...baseWithSchedule,
        phaseConfig: { ...baseWithSchedule.phaseConfig, startedAtDateKey: "2026-12-21" },
        scaleEntries: [{ dateKey: "2026-12-21", weightKg: 80.0, source: "local", syncedToHevy: false }],
        mealLogs: [makeMeal("2026-12-21", 204, 38)],
      };
      const day1Progress = computeJourneyProgressView({
        state: day1State,
        referenceDateKey: "2026-12-21",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(day1Progress.isCalibrating).toBe(true);
      expect(day1Progress.loggedDays7).toBe(1);
      expect(day1Progress.avgConsumed7Kcal).toBe(204);

      // Daily Calorie Deficit / Excess Series: compares food intake vs (Base BMR/NEAT + Hevy burn + Cardio)
      const balanceState: CutBulkAppState = {
        ...baseWithSchedule,
        hevyWorkouts: [syncedCardioLift],
        hevyWorkoutBurnOverrides: { wk_mon_cardio_lift: 300 },
        mealLogs: [
          makeMeal("2026-12-20", 2900, 175), // Excess day (+surplus over resting burn)
          makeMeal("2026-12-21", 2050, 170), // Deficit day (intake 2050 vs resting + 300 Hevy lift)
        ],
      };
      const balProgress = computeJourneyProgressView({
        state: balanceState,
        referenceDateKey: "2026-12-21",
        templatesById: TEMPLATES_BY_ID,
      });
      const bal7 = balProgress.calorieBalance7d;
      expect(bal7.points).toHaveLength(7);
      expect(bal7.loggedDays).toBe(2);
      expect(bal7.totalHevyBurnKcal).toBe(300);

      // Unlogged days must keep netDeltaKcal === null so they never fabricate -2,300 kcal deficits
      const unloggedDay = bal7.points.find((p) => p.dateKey === "2026-12-19")!;
      expect(unloggedDay.hasFoodLogged).toBe(false);
      expect(unloggedDay.netDeltaKcal).toBeNull();

      // Dec 20 (rest day, 2900 intake) -> calorie excess (> 0)
      const excessDay = bal7.points.find((p) => p.dateKey === "2026-12-20")!;
      expect(excessDay.netDeltaKcal).toBe(
        excessDay.intakeKcal - excessDay.totalBurnedKcal
      );
      expect(excessDay.netDeltaKcal!).toBeGreaterThan(200);

      // Dec 21 (Hevy lift 300 kcal + resting burn, 2050 intake) -> calorie deficit (< 0)
      const deficitDay = bal7.points.find((p) => p.dateKey === "2026-12-21")!;
      expect(deficitDay.hevyBurnKcal).toBe(300);
      expect(deficitDay.netDeltaKcal).toBe(
        2050 - (deficitDay.restingBurnKcal + 300)
      );
      expect(deficitDay.netDeltaKcal!).toBeLessThan(-400);

      // 14-Day Sample Preview & Strength Retention Card derived directly from state.hevyWorkouts
      const previewState = buildSample14DayPreviewState("2027-01-02");
      const previewProgress = computeJourneyProgressView({
        state: previewState,
        referenceDateKey: "2027-01-02",
        templatesById: TEMPLATES_BY_ID,
      });
      expect(previewProgress.isCalibrating).toBe(false);
      expect(previewProgress.loggedDays7).toBe(7);
      expect(previewProgress.calorieBalance14d.loggedDays).toBe(14);
      expect(previewProgress.strengthRetention.hasWorkoutData).toBe(true);
      expect(previewProgress.strengthRetention.lifts.length).toBeGreaterThanOrEqual(3);
      expect(previewProgress.strengthRetention.overallRetentionPct).toBeGreaterThanOrEqual(100);
      expect(["protected", "progressing"]).toContain(previewProgress.strengthRetention.status);
    });
  });
});

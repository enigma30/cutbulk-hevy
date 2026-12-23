import {
  addNutrients,
  CUTBULK_NAMESPACE,
  round2,
  scaleNutrients,
  type CutBulkAppState,
  type HevyExerciseHistoryEntry,
  type HevyRoutine,
  type HevyWorkout,
  type MealLog,
  type MealLogItem,
  type NutrientProfile,
  type ScaleEntry,
} from "@cutbulk/shared";
import {
  aggregateMealNutrients,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
} from "@cutbulk/nutrition-engine";
import { addDaysToDateKey } from "./ewmaWeight";

export type SampleDemoScenario =
  | "baseline_cut"
  | "heavy_leg_webhook"
  | "cut_shield_alert"
  | "lean_bulk_unlock";

export type SampleDemoState = CutBulkAppState & {
  demoExerciseHistory: Record<string, HevyExerciseHistoryEntry[]>;
  activeDemoScenario: string;
};

export const SAMPLE_DEMO_START_DATE_KEY = "2026-11-24";
export const SAMPLE_DEMO_REFERENCE_DATE_KEY = "2026-12-23";
export const SAMPLE_DEMO_PARTIAL_LOG_DATE_KEY = "2026-12-18";

// 30 days of realistic glycogen/sodium water noise (anchored at 0 on day 0 and day 29)
const DAILY_WATER_NOISE_30: readonly number[] = [
  0.0, 0.24, -0.18, 0.31, -0.12, -0.22, 0.19, 0.28, -0.16, 0.08,
  -0.25, 0.21, 0.14, -0.19, 0.27, -0.08, 0.18, -0.14, 0.22, -0.17,
  0.12, -0.09, 0.16, -0.11, 0.09, -0.07, 0.11, -0.06, 0.05, 0.0,
];

function buildDemoScaleEntries(scenario: SampleDemoScenario): ScaleEntry[] {
  const entries: ScaleEntry[] = [];

  for (let day = 0; day < 30; day += 1) {
    const dateKey = addDaysToDateKey(SAMPLE_DEMO_START_DATE_KEY, day);
    const noise = DAILY_WATER_NOISE_30[day] ?? 0;

    let baseWeight: number;
    let waistCm: number;
    let fatPercent: number;
    let leanMassKg: number;

    if (scenario === "lean_bulk_unlock") {
      // Controlled Lean Bulk: 78.80 -> 79.60 kg (+0.0276 kg/day => ~+0.19 kg/wk => +0.24% BW/wk)
      baseWeight = 78.8 + (0.8 * day) / 29;
      waistCm = 81.4 + (0.3 * day) / 29;
      fatPercent = 15.8 + (0.2 * day) / 29;
      leanMassKg = 66.35 + (0.55 * day) / 29;
    } else if (scenario === "cut_shield_alert") {
      // First 16 days normal cut (81.4 -> 79.65), final 13 days steep deficit (-0.118 kg/day => ~-1.02% BW/wk)
      if (day <= 16) {
        baseWeight = 81.4 - (1.75 * day) / 16;
      } else {
        baseWeight = 79.65 - 0.118 * (day - 16);
      }
      waistCm = 84.4 - (3.1 * day) / 29;
      fatPercent = 18.6 - (2.9 * day) / 29;
      leanMassKg = day <= 18 ? 66.25 : 66.25 - 0.035 * (day - 18);
    } else {
      // baseline_cut & heavy_leg_webhook: 81.4 kg -> 78.8 kg
      // Initial glycogen drop days 0..15 (81.4 -> 79.68), then steady -0.44 kg/wk (-0.56% BW/wk) days 15..29
      if (day <= 15) {
        baseWeight = 81.4 - (1.72 * day) / 15;
      } else {
        baseWeight = 79.68 - (0.88 * (day - 15)) / 14;
      }
      waistCm = 84.4 - (2.8 * day) / 29;
      fatPercent = 18.6 - (2.6 * day) / 29;
      leanMassKg = 66.25;
    }

    const weightKg = round2(baseWeight + noise);

    entries.push({
      dateKey,
      weightKg,
      leanMassKg: day % 7 === 0 || day === 29 ? round2(leanMassKg) : undefined,
      fatPercent: day % 7 === 0 || day === 29 ? round2(fatPercent) : undefined,
      waistCm: day % 7 === 0 || day === 29 ? round2(waistCm) : undefined,
      source: "hevy",
      syncedToHevy: true,
    });
  }

  return entries;
}

function buildDemoRoutines(scenario: SampleDemoScenario): HevyRoutine[] {
  const isLeanBulk = scenario === "lean_bulk_unlock";
  // In Lean Bulk Wk 6, routines start at 3 working sets so Bulk Governor can unlock +1 set (3 -> 4)
  // In Cut scenarios, routines carry 4-set pre-cut bulk volume so Mode A Converter & Cut Shield showcase trims
  const primarySetsCount = isLeanBulk ? 3 : 4;

  const makeWorkingSets = (count: number, weightKg: number | null, start: number, end: number) =>
    Array.from({ length: count }, (_, idx) => ({
      index: idx + 2,
      type: "normal" as const,
      weight_kg: weightKg,
      reps: end,
      rep_range: { start, end },
    }));

  return [
    {
      id: "routine_upper_a",
      title: "Upper A — Heavy Push & Row",
      folder_id: 101,
      notes: "Primary horizontal press & row strength anchor.",
      updated_at: "2026-12-15T09:00:00.000Z",
      created_at: "2026-11-24T09:00:00.000Z",
      exercises: [
        {
          index: 0,
          title: "Bench Press (Barbell)",
          exercise_template_id: "79D0BB3A",
          rest_seconds: 180,
          pinned_notes: [
            {
              id: "note_user_bench_1",
              content: "Pinky on power rings; 1s controlled pause on sternum.",
              created_at: "2026-11-24T09:00:00.000Z",
            },
          ],
          sets: [
            { index: 0, type: "warmup", weight_kg: 40, reps: 10, rep_range: null },
            { index: 1, type: "warmup", weight_kg: 65, reps: 5, rep_range: null },
            ...makeWorkingSets(primarySetsCount, 87.5, 6, 10),
          ],
        },
        {
          index: 1,
          title: "Bent Over Row (Barbell)",
          exercise_template_id: "55E6546F",
          rest_seconds: 150,
          pinned_notes: [
            {
              id: "note_user_row_1",
              content: "Strict 15-degree torso angle, pull to lower ribs.",
              created_at: "2026-11-24T09:00:00.000Z",
            },
          ],
          sets: [
            { index: 0, type: "warmup", weight_kg: 50, reps: 8, rep_range: null },
            ...makeWorkingSets(primarySetsCount, 80, 6, 10),
          ],
        },
        {
          index: 2,
          title: "Incline Bench Press (Dumbbell)",
          exercise_template_id: "50DFDFAB",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(isLeanBulk ? 3 : 4, 32, 8, 12),
        },
        {
          index: 3,
          title: "Lat Pulldown (Cable/Machine)",
          exercise_template_id: "6A6C31A5",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(3, 68, 8, 12),
        },
        {
          index: 4,
          title: "Lateral Raise (Dumbbell)",
          exercise_template_id: "422B08F1",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(isLeanBulk ? 3 : 4, 12, 12, 15),
        },
        {
          index: 5,
          title: "Triceps Rope Pushdown",
          exercise_template_id: "93A552C6",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(3, 28, 10, 14),
        },
      ],
    },
    {
      id: "routine_lower_a",
      title: "Lower A — Squat & Posterior Chain",
      folder_id: 101,
      notes: "Quad-dominant squat + hamstring hinge.",
      updated_at: "2026-12-15T09:00:00.000Z",
      created_at: "2026-11-24T09:00:00.000Z",
      exercises: [
        {
          index: 0,
          title: "Squat (Barbell)",
          exercise_template_id: "D04AC939",
          rest_seconds: 180,
          pinned_notes: [
            {
              id: "note_user_squat_1",
              content: "High-bar stance, belt on working sets >= 110 kg.",
              created_at: "2026-11-24T09:00:00.000Z",
            },
          ],
          sets: [
            { index: 0, type: "warmup", weight_kg: 60, reps: 8, rep_range: null },
            { index: 1, type: "warmup", weight_kg: 90, reps: 4, rep_range: null },
            ...makeWorkingSets(primarySetsCount, 117.5, 5, 8),
          ],
        },
        {
          index: 1,
          title: "Romanian Deadlift (Barbell)",
          exercise_template_id: "2B4B7310",
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "warmup", weight_kg: 70, reps: 6, rep_range: null },
            ...makeWorkingSets(3, 107.5, 6, 10),
          ],
        },
        {
          index: 2,
          title: "Leg Press (Machine)",
          exercise_template_id: "C7973E0E",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(3, 180, 10, 12),
        },
        {
          index: 3,
          title: "Seated Leg Curl (Machine)",
          exercise_template_id: "11A123F3",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(3, 55, 10, 14),
        },
        {
          index: 4,
          title: "Standing Calf Raise",
          exercise_template_id: "06745E58",
          rest_seconds: 75,
          pinned_notes: [],
          sets: makeWorkingSets(3, 75, 10, 15),
        },
      ],
    },
    {
      id: "routine_upper_b",
      title: "Upper B — Overhead & Vertical Pull",
      folder_id: 101,
      notes: "Vertical press/pull + upper chest & arms.",
      updated_at: "2026-12-15T09:00:00.000Z",
      created_at: "2026-11-24T09:00:00.000Z",
      exercises: [
        {
          index: 0,
          title: "Overhead Press (Barbell)",
          exercise_template_id: "7B8D84E8",
          rest_seconds: 150,
          pinned_notes: [],
          sets: [
            { index: 0, type: "warmup", weight_kg: 35, reps: 8, rep_range: null },
            ...makeWorkingSets(3, 55, 6, 8),
          ],
        },
        {
          index: 1,
          title: "Pull Up",
          exercise_template_id: "1B2B1E7C",
          rest_seconds: 150,
          pinned_notes: [],
          sets: makeWorkingSets(3, 10, 6, 10),
        },
        {
          index: 2,
          title: "Bench Press (Dumbbell)",
          exercise_template_id: "A4B1C201",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(isLeanBulk ? 3 : 4, 34, 8, 12),
        },
        {
          index: 3,
          title: "Seated Cable Row",
          exercise_template_id: "039A3B12",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(3, 65, 8, 12),
        },
        {
          index: 4,
          title: "Chest Fly (Machine)",
          exercise_template_id: "7EB204C1",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(3, 52, 10, 15),
        },
        {
          index: 5,
          title: "Incline Dumbbell Curl",
          exercise_template_id: "81229927",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(3, 14, 10, 14),
        },
      ],
    },
    {
      id: "routine_lower_b",
      title: "Lower B — Hinge & Unilateral Quad",
      folder_id: 101,
      notes: "Posterior chain + unilateral knee flexion.",
      updated_at: "2026-12-15T09:00:00.000Z",
      created_at: "2026-11-24T09:00:00.000Z",
      exercises: [
        {
          index: 0,
          title: "Romanian Deadlift (Barbell)",
          exercise_template_id: "2B4B7310",
          rest_seconds: 180,
          pinned_notes: [],
          sets: [
            { index: 0, type: "warmup", weight_kg: 70, reps: 6, rep_range: null },
            ...makeWorkingSets(primarySetsCount, 110, 6, 8),
          ],
        },
        {
          index: 1,
          title: "Bulgarian Split Squat",
          exercise_template_id: "B5D3A742",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(3, 24, 8, 10),
        },
        {
          index: 2,
          title: "Hip Thrust (Barbell)",
          exercise_template_id: "D57C2EC7",
          rest_seconds: 120,
          pinned_notes: [],
          sets: makeWorkingSets(3, 130, 8, 12),
        },
        {
          index: 3,
          title: "Leg Extension (Machine)",
          exercise_template_id: "75A4F6C4",
          rest_seconds: 90,
          pinned_notes: [],
          sets: makeWorkingSets(3, 60, 12, 15),
        },
        {
          index: 4,
          title: "Cable Crunch",
          exercise_template_id: "23A48484",
          rest_seconds: 75,
          pinned_notes: [],
          sets: makeWorkingSets(3, 38, 12, 15),
        },
      ],
    },
  ];
}

function buildDemoMealLogs(
  baseState: CutBulkAppState,
  scenario: SampleDemoScenario
): MealLog[] {
  const userId = baseState.profile.userId;
  const chickenRice = baseState.recipes.find((r) => r.id === "rec_chicken_rice_bowl")!;
  const proats = baseState.recipes.find((r) => r.id === "rec_proats_bowl")!;
  const eggScramble = baseState.recipes.find((r) => r.id === "rec_eggs_whites_scramble")!;
  const whey = baseState.brands.find((b) => b.id === "br_whey_isolate_std")!;
  const yogurt = baseState.brands.find((b) => b.id === "br_greek_yogurt_0")!;
  const milk = baseState.brands.find((b) => b.id === "br_ultra_milk")!;
  const riceRef = findFoodReferenceById("usda_jasmine_rice_cooked")!;
  const berriesRef = findFoodReferenceById("usda_mixed_berries")!;

  const proatsNutr = calculateRecipeServing({ recipe: proats, quantity: 1, unit: "serving" });
  const chickenBowlNutr = calculateRecipeServing({
    recipe: chickenRice,
    quantity: 1,
    unit: "serving",
  });
  const eggsNutr = calculateRecipeServing({
    recipe: eggScramble,
    quantity: 1,
    unit: "serving",
  });
  const whey15Nutr = calculateBrandServing({ brand: whey, quantity: 1.5, unit: "serving" });
  const milkNutr = calculateBrandServing({ brand: milk, quantity: 1, unit: "serving" });
  const yogurtNutr = calculateBrandServing({ brand: yogurt, quantity: 1, unit: "serving" });
  const extraRiceNutr = calculateReferenceServing({
    foodRef: riceRef,
    quantity: 180,
    unit: "g",
  });
  const berriesNutr = calculateReferenceServing({
    foodRef: berriesRef,
    quantity: 100,
    unit: "g",
  });

  // 4 unlogged days out of 30 => exactly 26 logged days
  const unloggedDayIndices = new Set([3, 9, 14, 19]);
  const logs: MealLog[] = [];

  for (let day = 0; day < 30; day += 1) {
    if (unloggedDayIndices.has(day)) continue;
    const dateKey = addDaysToDateKey(SAMPLE_DEMO_START_DATE_KEY, day);

    // Day 24 ("2026-12-18"): Intentional 780 kcal partial-log day showcasing Partial-Log Anomaly Guard!
    if (dateKey === SAMPLE_DEMO_PARTIAL_LOG_DATE_KEY) {
      const partialBreakfastNutr: NutrientProfile = {
        ...scaleNutrients(proatsNutr, 0.92),
        calories: 490,
      };
      const partialShakeNutr: NutrientProfile = {
        ...scaleNutrients(whey15Nutr, 1.0),
        calories: 290,
      };

      const bItem: MealLogItem = {
        id: `demo_item_${day}_partial_b`,
        sourceType: "recipe",
        sourceId: proats.id,
        name: proats.name,
        unit: "serving",
        confirmedQty: 0.92,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: partialBreakfastNutr,
      };
      const sItem: MealLogItem = {
        id: `demo_item_${day}_partial_s`,
        sourceType: "brand",
        sourceId: whey.id,
        name: "100% Whey Protein Isolate (1.5 scoops)",
        unit: "serving",
        confirmedQty: 1.5,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: partialShakeNutr,
      };

      logs.push(
        {
          id: `demo_meal_${day}_1`,
          userId,
          dateKey,
          loggedAt: `${dateKey}T08:15:00.000Z`,
          mealSlot: "breakfast",
          items: [bItem],
          totalNutrients: partialBreakfastNutr,
          notes: "Busy travel morning — forgot to log lunch & dinner",
        },
        {
          id: `demo_meal_${day}_2`,
          userId,
          dateKey,
          loggedAt: `${dateKey}T13:10:00.000Z`,
          mealSlot: "snack",
          items: [sItem],
          totalNutrients: partialShakeNutr,
        }
      );
      continue;
    }

    // For `heavy_leg_webhook`, make trailing 36h (days 28 & 29 pre-workout) low in carbs & sodium/potassium
    if (scenario === "heavy_leg_webhook" && (day === 28 || day === 29)) {
      const lowSodiumShake = addNutrients(whey15Nutr, yogurtNutr);
      const lowCarbItem1: MealLogItem = {
        id: `demo_item_${day}_lc1`,
        sourceType: "brand",
        sourceId: whey.id,
        name: "Whey Isolate + 0% Greek Yogurt",
        unit: "serving",
        confirmedQty: 1.5,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: {
          ...lowSodiumShake,
          sodiumMg: 260,
          potassiumMg: 520,
          carbsG: 18,
          calories: 560,
        },
      };
      const lowCarbItem2: MealLogItem = {
        id: `demo_item_${day}_lc2`,
        sourceType: "recipe",
        sourceId: eggScramble.id,
        name: "Unsalted Egg White Scramble + Berries",
        unit: "serving",
        confirmedQty: 1.2,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: {
          ...addNutrients(eggsNutr, berriesNutr),
          sodiumMg: 340,
          potassiumMg: 610,
          carbsG: 26,
          calories: 640,
        },
      };

      logs.push(
        {
          id: `demo_meal_${day}_lc_am`,
          userId,
          dateKey,
          loggedAt: `${dateKey}T08:30:00.000Z`,
          mealSlot: "breakfast",
          items: [lowCarbItem1],
          totalNutrients: lowCarbItem1.nutrientsSnapshot,
        },
        {
          id: `demo_meal_${day}_lc_pm`,
          userId,
          dateKey,
          loggedAt: `${dateKey}T13:30:00.000Z`,
          mealSlot: "lunch",
          items: [lowCarbItem2],
          totalNutrients: lowCarbItem2.nutrientsSnapshot,
        }
      );
      continue;
    }

    const isLiftDay = day % 7 === 0 || day % 7 === 1 || day % 7 === 3 || day % 7 === 5;
    const bulkScale = scenario === "lean_bulk_unlock" ? 1.28 : 1.0;
    const cutShieldExtraScale = scenario === "cut_shield_alert" && day >= 17 ? 0.88 : 1.0;
    const dayFactor = bulkScale * cutShieldExtraScale;

    const breakfastItem: MealLogItem = {
      id: `demo_item_${day}_b`,
      sourceType: "recipe",
      sourceId: proats.id,
      name: proats.name,
      unit: "serving",
      confirmedQty: round2(1 * dayFactor),
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: scaleNutrients(proatsNutr, dayFactor),
    };

    const lunchBowlFactor = (isLiftDay ? 1.15 : 0.95) * dayFactor;
    const lunchItem: MealLogItem = {
      id: `demo_item_${day}_l`,
      sourceType: "recipe",
      sourceId: chickenRice.id,
      name: chickenRice.name,
      unit: "serving",
      confirmedQty: round2(lunchBowlFactor),
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: scaleNutrients(chickenBowlNutr, lunchBowlFactor),
    };

    const postShakeNutr = addNutrients(
      whey15Nutr,
      isLiftDay ? addNutrients(milkNutr, extraRiceNutr) : yogurtNutr
    );
    const shakeItem: MealLogItem = {
      id: `demo_item_${day}_p`,
      sourceType: "brand",
      sourceId: whey.id,
      name: isLiftDay
        ? "Post-Lift Whey Isolate + Milk + Jasmine Rice"
        : "Whey Isolate + 0% Greek Yogurt Bowl",
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: scaleNutrients(postShakeNutr, dayFactor),
    };

    const dinnerNutr = scaleNutrients(addNutrients(chickenBowlNutr, eggsNutr), 0.72 * dayFactor);
    const dinnerItem: MealLogItem = {
      id: `demo_item_${day}_d`,
      sourceType: "recipe",
      sourceId: chickenRice.id,
      name: "Evening Chicken & Egg-White Recovery Plate",
      unit: "serving",
      confirmedQty: round2(0.72 * dayFactor),
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: dinnerNutr,
    };

    logs.push(
      {
        id: `demo_meal_${day}_b`,
        userId,
        dateKey,
        loggedAt: `${dateKey}T08:00:00.000Z`,
        mealSlot: "breakfast",
        items: [breakfastItem],
        totalNutrients: aggregateMealNutrients([breakfastItem]),
      },
      {
        id: `demo_meal_${day}_l`,
        userId,
        dateKey,
        loggedAt: `${dateKey}T12:45:00.000Z`,
        mealSlot: "lunch",
        items: [lunchItem],
        totalNutrients: aggregateMealNutrients([lunchItem]),
      },
      {
        id: `demo_meal_${day}_p`,
        userId,
        dateKey,
        loggedAt: `${dateKey}T17:45:00.000Z`,
        mealSlot: "post_workout",
        items: [shakeItem],
        totalNutrients: aggregateMealNutrients([shakeItem]),
      },
      {
        id: `demo_meal_${day}_d`,
        userId,
        dateKey,
        loggedAt: `${dateKey}T20:15:00.000Z`,
        mealSlot: "dinner",
        items: [dinnerItem],
        totalNutrients: aggregateMealNutrients([dinnerItem]),
      }
    );
  }

  return logs;
}

function makeHistorySession(params: {
  workoutId: string;
  workoutTitle: string;
  dateKey: string;
  exerciseTemplateId: string;
  warmupWeightKg: number;
  workingSets: Array<{ weightKg: number; reps: number; rpe?: number }>;
}): HevyExerciseHistoryEntry[] {
  const startTime = `${params.dateKey}T17:00:00.000Z`;
  const endTime = `${params.dateKey}T18:02:00.000Z`;

  const entries: HevyExerciseHistoryEntry[] = [
    {
      workout_id: params.workoutId,
      workout_title: params.workoutTitle,
      workout_start_time: startTime,
      workout_end_time: endTime,
      exercise_template_id: params.exerciseTemplateId,
      weight_kg: params.warmupWeightKg,
      reps: 8,
      rpe: null,
      set_type: "warmup",
    },
  ];

  for (const ws of params.workingSets) {
    entries.push({
      workout_id: params.workoutId,
      workout_title: params.workoutTitle,
      workout_start_time: startTime,
      workout_end_time: endTime,
      exercise_template_id: params.exerciseTemplateId,
      weight_kg: ws.weightKg,
      reps: ws.reps,
      rpe: ws.rpe ?? 8.5,
      set_type: "normal",
    });
  }

  return entries;
}

function buildDemoHistoryAndWorkouts(scenario: SampleDemoScenario): {
  demoExerciseHistory: Record<string, HevyExerciseHistoryEntry[]>;
  hevyWorkouts: HevyWorkout[];
} {
  const upperDates = [0, 5, 11, 17, 23, 29].map((d) =>
    addDaysToDateKey(SAMPLE_DEMO_START_DATE_KEY, d)
  );
  const lowerDates = [1, 7, 13, 19, 25, 28].map((d) =>
    addDaysToDateKey(SAMPLE_DEMO_START_DATE_KEY, d)
  );

  const benchHistory: HevyExerciseHistoryEntry[] = [];
  const rowHistory: HevyExerciseHistoryEntry[] = [];
  const squatHistory: HevyExerciseHistoryEntry[] = [];
  const rdlHistory: HevyExerciseHistoryEntry[] = [];

  for (let i = 0; i < upperDates.length; i += 1) {
    const dateKey = upperDates[i];
    const isLatest = i === upperDates.length - 1;

    let benchSets = [
      { weightKg: 87.5, reps: 10, rpe: 8.5 },
      { weightKg: 87.5, reps: 9, rpe: 9 },
      { weightKg: 87.5, reps: 9, rpe: 9.5 },
    ];
    let rowSets = [
      { weightKg: 80, reps: 10, rpe: 8.5 },
      { weightKg: 80, reps: 9, rpe: 9 },
      { weightKg: 80, reps: 9, rpe: 9.5 },
    ];

    if (scenario === "cut_shield_alert" && i >= 4) {
      // Steep strength & endurance drop-off: 10 -> 8 -> 7 -> 6 reps at reduced bar weight
      benchSets = isLatest
        ? [
            { weightKg: 82.5, reps: 10, rpe: 9.5 },
            { weightKg: 82.5, reps: 8, rpe: 9.5 },
            { weightKg: 82.5, reps: 7, rpe: 10 },
            { weightKg: 82.5, reps: 6, rpe: 10 },
          ]
        : [
            { weightKg: 85, reps: 10, rpe: 9 },
            { weightKg: 85, reps: 8, rpe: 9.5 },
            { weightKg: 85, reps: 7, rpe: 10 },
            { weightKg: 85, reps: 6, rpe: 10 },
          ];
      rowSets = isLatest
        ? [
            { weightKg: 75, reps: 10, rpe: 9.5 },
            { weightKg: 75, reps: 8, rpe: 9.5 },
            { weightKg: 75, reps: 7, rpe: 10 },
            { weightKg: 75, reps: 6, rpe: 10 },
          ]
        : [
            { weightKg: 77.5, reps: 10, rpe: 9 },
            { weightKg: 77.5, reps: 8, rpe: 9.5 },
            { weightKg: 77.5, reps: 7, rpe: 10 },
            { weightKg: 77.5, reps: 6, rpe: 10 },
          ];
    } else if (scenario === "lean_bulk_unlock") {
      const wBench = 85 + i * 1.0;
      const wRow = 77.5 + i * 1.0;
      benchSets = [
        { weightKg: wBench, reps: i >= 3 ? 9 : 8, rpe: 8 },
        { weightKg: wBench, reps: i >= 3 ? 9 : 8, rpe: 8.5 },
        { weightKg: wBench, reps: 8, rpe: 9 },
      ];
      rowSets = [
        { weightKg: wRow, reps: i >= 3 ? 9 : 8, rpe: 8 },
        { weightKg: wRow, reps: i >= 3 ? 9 : 8, rpe: 8.5 },
        { weightKg: wRow, reps: 8, rpe: 9 },
      ];
    }

    benchHistory.push(
      ...makeHistorySession({
        workoutId: `wk_upper_${i + 1}`,
        workoutTitle: "Upper A — Heavy Push & Row",
        dateKey,
        exerciseTemplateId: "79D0BB3A",
        warmupWeightKg: 50,
        workingSets: benchSets,
      })
    );
    rowHistory.push(
      ...makeHistorySession({
        workoutId: `wk_upper_${i + 1}`,
        workoutTitle: "Upper A — Heavy Push & Row",
        dateKey,
        exerciseTemplateId: "55E6546F",
        warmupWeightKg: 50,
        workingSets: rowSets,
      })
    );
  }

  for (let i = 0; i < lowerDates.length; i += 1) {
    const dateKey =
      scenario === "heavy_leg_webhook" && i === lowerDates.length - 1
        ? SAMPLE_DEMO_REFERENCE_DATE_KEY
        : lowerDates[i];

    let squatSets = [
      { weightKg: 117.5, reps: 7, rpe: 8.5 },
      { weightKg: 117.5, reps: 7, rpe: 9 },
      { weightKg: 117.5, reps: 6, rpe: 9 },
    ];
    let rdlSets = [
      { weightKg: 107.5, reps: 8, rpe: 8.5 },
      { weightKg: 107.5, reps: 8, rpe: 9 },
      { weightKg: 107.5, reps: 7, rpe: 9 },
    ];

    if (scenario === "lean_bulk_unlock") {
      const wSquat = 115 + i * 1.5;
      const wRdl = 105 + i * 1.5;
      squatSets = [
        { weightKg: wSquat, reps: 8, rpe: 8 },
        { weightKg: wSquat, reps: 8, rpe: 8.5 },
        { weightKg: wSquat, reps: 7, rpe: 8.5 },
      ];
      rdlSets = [
        { weightKg: wRdl, reps: 8, rpe: 8 },
        { weightKg: wRdl, reps: 8, rpe: 8.5 },
        { weightKg: wRdl, reps: 8, rpe: 9 },
      ];
    }

    squatHistory.push(
      ...makeHistorySession({
        workoutId: `wk_lower_${i + 1}`,
        workoutTitle: "Lower A — Squat & Posterior Chain",
        dateKey,
        exerciseTemplateId: "D04AC939",
        warmupWeightKg: 70,
        workingSets: squatSets,
      })
    );
    rdlHistory.push(
      ...makeHistorySession({
        workoutId: `wk_lower_${i + 1}`,
        workoutTitle: "Lower A — Squat & Posterior Chain",
        dateKey,
        exerciseTemplateId: "2B4B7310",
        warmupWeightKg: 70,
        workingSets: rdlSets,
      })
    );
  }

  // Recent synced Hevy workouts (most recent first)
  const latestUpperWorkout: HevyWorkout = {
    id:
      scenario === "cut_shield_alert"
        ? "wk_upper_cut_shield_latest"
        : "wk_upper_6",
    title: "Upper A — Heavy Push & Row",
    routine_id: "routine_upper_a",
    description:
      scenario === "cut_shield_alert"
        ? "Bar felt heavy on set 3 and 4; lost 4 reps by the last set of bench and rows."
        : "Crisp bar speed across top sets.",
    start_time: `${
      scenario === "heavy_leg_webhook"
        ? addDaysToDateKey(SAMPLE_DEMO_REFERENCE_DATE_KEY, -2)
        : SAMPLE_DEMO_REFERENCE_DATE_KEY
    }T17:00:00.000Z`,
    end_time: `${
      scenario === "heavy_leg_webhook"
        ? addDaysToDateKey(SAMPLE_DEMO_REFERENCE_DATE_KEY, -2)
        : SAMPLE_DEMO_REFERENCE_DATE_KEY
    }T18:04:00.000Z`,
    media: [],
    exercises: [
      {
        index: 0,
        title: "Bench Press (Barbell)",
        exercise_template_id: "79D0BB3A",
        sets:
          scenario === "cut_shield_alert"
            ? [
                { index: 0, type: "warmup", weight_kg: 50, reps: 8 },
                { index: 1, type: "normal", weight_kg: 82.5, reps: 10, rpe: 9.5 },
                { index: 2, type: "normal", weight_kg: 82.5, reps: 8, rpe: 9.5 },
                { index: 3, type: "normal", weight_kg: 82.5, reps: 7, rpe: 10 },
                { index: 4, type: "normal", weight_kg: 82.5, reps: 6, rpe: 10 },
              ]
            : [
                { index: 0, type: "warmup", weight_kg: 50, reps: 8 },
                { index: 1, type: "normal", weight_kg: 87.5, reps: 10, rpe: 8.5 },
                { index: 2, type: "normal", weight_kg: 87.5, reps: 9, rpe: 9 },
                { index: 3, type: "normal", weight_kg: 87.5, reps: 9, rpe: 9.5 },
              ],
      },
      {
        index: 1,
        title: "Bent Over Row (Barbell)",
        exercise_template_id: "55E6546F",
        sets:
          scenario === "cut_shield_alert"
            ? [
                { index: 0, type: "warmup", weight_kg: 50, reps: 8 },
                { index: 1, type: "normal", weight_kg: 75, reps: 10, rpe: 9.5 },
                { index: 2, type: "normal", weight_kg: 75, reps: 8, rpe: 9.5 },
                { index: 3, type: "normal", weight_kg: 75, reps: 7, rpe: 10 },
                { index: 4, type: "normal", weight_kg: 75, reps: 6, rpe: 10 },
              ]
            : [
                { index: 0, type: "warmup", weight_kg: 50, reps: 8 },
                { index: 1, type: "normal", weight_kg: 80, reps: 10, rpe: 8.5 },
                { index: 2, type: "normal", weight_kg: 80, reps: 9, rpe: 9 },
                { index: 3, type: "normal", weight_kg: 80, reps: 9, rpe: 9.5 },
              ],
      },
      {
        index: 2,
        title: "Incline Bench Press (Dumbbell)",
        exercise_template_id: "50DFDFAB",
        sets: [
          { index: 0, type: "normal", weight_kg: 32, reps: 10, rpe: 8.5 },
          { index: 1, type: "normal", weight_kg: 32, reps: 9, rpe: 9 },
          { index: 2, type: "normal", weight_kg: 32, reps: 9, rpe: 9.5 },
        ],
      },
    ],
  };

  const heavyLegWorkoutDate =
    scenario === "heavy_leg_webhook"
      ? SAMPLE_DEMO_REFERENCE_DATE_KEY
      : addDaysToDateKey(SAMPLE_DEMO_REFERENCE_DATE_KEY, -1);

  const heavyLegWorkout: HevyWorkout = {
    id:
      scenario === "heavy_leg_webhook"
        ? "wk_webhook_heavy_legs_live"
        : "wk_lower_6",
    title: "Lower A — Heavy Squat & RDL",
    routine_id: "routine_lower_a",
    description:
      scenario === "heavy_leg_webhook"
        ? "Felt flat on final RDL sets, slight calf cramp"
        : "Solid depth on squats and smooth hamstring stretch on RDLs.",
    start_time: `${heavyLegWorkoutDate}T16:40:00.000Z`,
    end_time: `${heavyLegWorkoutDate}T17:48:00.000Z`,
    media: [],
    exercises: [
      {
        index: 0,
        title: "Squat (Barbell)",
        exercise_template_id: "D04AC939",
        sets: [
          { index: 0, type: "warmup", weight_kg: 60, reps: 8 },
          { index: 1, type: "normal", weight_kg: 120, reps: 8, rpe: 8.5 },
          { index: 2, type: "normal", weight_kg: 120, reps: 8, rpe: 9 },
          { index: 3, type: "normal", weight_kg: 120, reps: 7, rpe: 9 },
          { index: 4, type: "normal", weight_kg: 115, reps: 8, rpe: 9 },
        ],
      },
      {
        index: 1,
        title: "Romanian Deadlift (Barbell)",
        exercise_template_id: "2B4B7310",
        notes:
          scenario === "heavy_leg_webhook"
            ? "Felt flat on final RDL sets, slight calf cramp"
            : null,
        sets: [
          { index: 0, type: "warmup", weight_kg: 70, reps: 6 },
          { index: 1, type: "normal", weight_kg: 110, reps: 8, rpe: 8.5 },
          { index: 2, type: "normal", weight_kg: 110, reps: 8, rpe: 9 },
          { index: 3, type: "normal", weight_kg: 110, reps: 7, rpe: 9.5 },
        ],
      },
      {
        index: 2,
        title: "Leg Press (Machine)",
        exercise_template_id: "C7973E0E",
        sets: [
          { index: 0, type: "normal", weight_kg: 190, reps: 12, rpe: 8.5 },
          { index: 1, type: "normal", weight_kg: 190, reps: 12, rpe: 9 },
          { index: 2, type: "normal", weight_kg: 190, reps: 10, rpe: 9.5 },
        ],
      },
      {
        index: 3,
        title: "Standing Calf Raise",
        exercise_template_id: "06745E58",
        sets: [
          { index: 0, type: "normal", weight_kg: 75, reps: 14, rpe: 8.5 },
          { index: 1, type: "normal", weight_kg: 75, reps: 12, rpe: 9 },
        ],
      },
    ],
  };

  const hevyWorkouts =
    scenario === "heavy_leg_webhook"
      ? [heavyLegWorkout, latestUpperWorkout]
      : [latestUpperWorkout, heavyLegWorkout];

  return {
    demoExerciseHistory: {
      "79D0BB3A": benchHistory,
      "55E6546F": rowHistory,
      D04AC939: squatHistory,
      "2B4B7310": rdlHistory,
    },
    hevyWorkouts,
  };
}

/**
 * Generates a complete, deterministic 30-day realistic lifter state (`CutBulkAppState`)
 * plus compound exercise history for instant zero-auth Sample Athlete Demo previews and 1-click scenario switching.
 */
export function createSampleDemoState(
  scenario: SampleDemoScenario = "baseline_cut"
): SampleDemoState {
  const clean = createCleanAppState({
    userId: "demo_lifter_alex",
    kitchenId: CUTBULK_NAMESPACE.defaults.kitchenId,
    displayName: "Alex Rivera",
    packIds: ["global_lifter", "mediterranean_kitchen"],
    todayDateKey: SAMPLE_DEMO_START_DATE_KEY,
  });

  const isLeanBulk = scenario === "lean_bulk_unlock";

  const profile = {
    ...clean.profile,
    displayName: "Alex Rivera",
    ageYears: 28,
    heightCm: 178,
    sex: "male" as const,
    weightUnit: "kg" as const,
    isHevyPro: false,
    hevyUsername: "alex_lifts",
    hevyUserId: "demo_hevy_alex_01",
  };

  const phaseConfig = {
    ...clean.phaseConfig,
    phaseType: isLeanBulk ? ("lean_bulk" as const) : ("cut" as const),
    targetWeeklyRatePctBW: isLeanBulk ? 0.25 : -0.6,
    plannedLiftDaysPerWeek: 4,
    sessionCapMinutes: 60,
    priorityMuscles: ["chest", "upper_back"] as ("chest" | "upper_back")[],
    goalWeightKg: isLeanBulk ? 82.5 : 76.0,
    startedAtDateKey: SAMPLE_DEMO_START_DATE_KEY,
    optInWorkoutShareCard: false,
  };

  const scaleEntries = buildDemoScaleEntries(scenario);
  const hevyRoutines = buildDemoRoutines(scenario);
  const mealLogs = buildDemoMealLogs({ ...clean, profile, phaseConfig }, scenario);
  const { demoExerciseHistory, hevyWorkouts } = buildDemoHistoryAndWorkouts(scenario);

  return {
    ...clean,
    profile,
    phaseConfig,
    scaleEntries,
    confirmedLowCalorieDateKeys: [],
    mealLogs,
    hevyRoutines,
    hevyWorkouts,
    routineSnapshots: [],
    lastHevySyncAt: `${SAMPLE_DEMO_REFERENCE_DATE_KEY}T18:05:00.000Z`,
    demoExerciseHistory,
    activeDemoScenario: scenario,
  };
}

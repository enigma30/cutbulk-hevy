import { describe, expect, it } from "vitest";
import {
  applyFreeFormCorrectionToDraft,
  analyzeMealOfflineSmart,
  calculateGenericInventoryItemServing,
  estimateBowlVolumeOfflineFromHint,
  parseFoodPrepTextOffline,
  searchGenericFoodInventory,
} from "@cutbulk/ai-vision";
import { buildQuickFoodShortcuts, updateHabitsFromMeal } from "@cutbulk/habit-engine";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  CURATED_HEVY_TEMPLATES_BY_ID,
} from "@cutbulk/hevy-client/catalog";
import {
  buildCalibratedRecipe,
  calculateRecipeServing,
  createCleanAppState,
  getPantryPackBundle,
  hasUserStockedFoodOrMeal,
  isRecipePreparedOnDate,
} from "@cutbulk/nutrition-engine";
import {
  buildWeeklyPlanDays,
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  computeJourneyProgressView,
  estimateExtraActivityBurn,
  estimatePlannedLiftBurnKcal,
  evaluateJourneyCoachInsight,
} from "@cutbulk/phase-engine";
import { appendDeletedRecordId, mergeCutBulkStates } from "@cutbulk/storage";

describe("End-to-End Critical User Journeys (CUJ-01 .. CUJ-12)", () => {
  it("CUJ-01..03: 3-step onboarding preview matches Today target, starter packs have 0 fake pins, and setup ticks only on real actions", () => {
    const todayKey = "2027-01-01"; // Thursday (lift day in mon/tue/thu/fri)
    const rate = computeGoalRateFromTimeline({
      startWeightKg: 80,
      goalWeightKg: 70,
      targetDurationWeeks: 26,
    });
    const pack = getPantryPackBundle("global_lifter");
    expect(pack.recipes.every((r) => r.cookedToday === false)).toBe(true);

    const state = {
      ...createCleanAppState({ packIds: ["global_lifter"], todayDateKey: todayKey }),
      utensils: [],
      recipes: pack.recipes,
      brands: pack.brands,
      profile: {
        userId: "u_cuj",
        kitchenId: "k_cuj",
        displayName: "Athlete",
        ageYears: 29,
        heightCm: 176,
        baselineWeightKg: 80,
        dailyActivityLevel: "lightly_active" as const,
        sex: "male" as const,
        weightUnit: "kg" as const,
        isHevyPro: false,
        activePantryPacks: ["global_lifter" as const],
      },
      phaseConfig: {
        phaseType: rate.phaseType,
        onboardingCompleted: true,
        startWeightKg: 80,
        goalWeightKg: 70,
        targetDurationWeeks: 26,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
        plannedLiftDaysPerWeek: 4,
        plannedLiftWeekdays: ["mon" as const, "tue" as const, "thu" as const, "fri" as const],
        sessionCapMinutes: 60,
        priorityMuscles: ["chest" as const, "upper_back" as const],
        startedAtDateKey: todayKey,
        optInWorkoutShareCard: false,
      },
    };

    expect(hasUserStockedFoodOrMeal(state.recipes, state.brands, todayKey)).toBe(false);
    expect(state.recipes.filter((r) => isRecipePreparedOnDate(r, todayKey))).toHaveLength(0);

    const ledger = computeDailyEnergyLedger({
      state,
      dateKey: todayKey,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    const insight = evaluateJourneyCoachInsight({
      state,
      ledger,
      dateKey: todayKey,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });

    expect(ledger.isLiftBurnPlanned).toBe(true);
    expect(ledger.displayBurnKcal).toBe(
      ledger.restingDailyBurnKcal + ledger.effectiveLiftBurnKcal + ledger.extraActivityBurnKcal
    );
    expect(ledger.displayBurnKcal + ledger.goalDailyDeltaKcal).toBe(ledger.recommendedIntakeKcal);
    expect(insight.showOnToday).toBe(false);
  });

  it("CUJ-04..09: Pantry stocking, date-expiring Prepared Meals, live food search, draft edits, and cross-device merge with delete undo/tombstones", async () => {
    const todayKey = "2027-01-01";
    const tomorrowKey = "2027-01-02";
    const base = createCleanAppState({ todayDateKey: todayKey });

    const hits = await searchGenericFoodInventory("chicken breast", { includeRemote: false });
    expect(hits.length).toBeGreaterThan(0);
    const chicken = hits[0]!;
    const servingNutrients = calculateGenericInventoryItemServing(chicken, 180, "g");
    expect(servingNutrients.proteinG).toBeGreaterThan(35);

    const chili = buildCalibratedRecipe({
      id: "user_prep_chili",
      householdId: base.profile.kitchenId,
      name: "Weeknight Turkey Chili",
      category: "stew",
      cookingMethod: "saute",
      yieldType: "pieces",
      yieldAmount: 4,
      cookedToday: true,
      ingredients: [
        {
          id: "i1",
          name: chicken.name,
          quantity: 600,
          unit: "g",
          grams: 600,
          nutrientsPer100g: chicken.nutrientsPer100g,
        },
      ],
      updatedAt: `${todayKey}T12:00:00.000Z`,
    });

    expect(isRecipePreparedOnDate(chili, todayKey)).toBe(true);
    expect(isRecipePreparedOnDate(chili, tomorrowKey)).toBe(false);
    expect(hasUserStockedFoodOrMeal([chili], [], todayKey)).toBe(true);

    const draft = analyzeMealOfflineSmart({
      userId: base.profile.userId,
      mealSlot: "dinner",
      userHint: "1 serving Weeknight Turkey Chili",
      utensils: [],
      recipes: [chili],
      brands: [],
      habits: [],
    });
    const edited = applyFreeFormCorrectionToDraft(draft.items, "1.5 servings", {
      userId: base.profile.userId,
      mealSlot: "dinner",
      utensils: [],
      recipes: [chili],
      brands: [],
      habits: [],
    });
    expect(edited.totalNutrients.calories).toBeCloseTo(
      calculateRecipeServing({ recipe: chili, quantity: 1.5, unit: "piece" }).calories,
      0
    );

    const loggedMeal = {
      id: "meal_dinner_1",
      userId: base.profile.userId,
      dateKey: todayKey,
      loggedAt: `${todayKey}T19:00:00.000Z`,
      mealSlot: "dinner" as const,
      items: edited.items,
      totalNutrients: edited.totalNutrients,
    };

    const webState = {
      ...base,
      recipes: [chili],
      mealLogs: [loggedMeal],
      habits: updateHabitsFromMeal(base.habits, loggedMeal),
      updatedAt: `${todayKey}T19:00:05.000Z`,
    };
    const stalePhoneState = {
      ...base,
      mealLogs: [],
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };

    const mergedOnPhone = mergeCutBulkStates(stalePhoneState, webState);
    expect(mergedOnPhone.addedFromRemoteMeals).toBe(1);
    expect(mergedOnPhone.merged.mealLogs).toHaveLength(1);

    const shortcuts = buildQuickFoodShortcuts({
      mealLogs: mergedOnPhone.merged.mealLogs,
      habits: mergedOnPhone.merged.habits,
      favoriteFoodKeys: [],
      mealSlot: "dinner",
    });
    const deduped = shortcuts.filter(
      (s) =>
        !(
          s.sourceType === "recipe" &&
          isRecipePreparedOnDate(chili, todayKey) &&
          s.sourceId === chili.id
        )
    );
    expect(deduped).toHaveLength(0);

    const afterDelete = {
      ...mergedOnPhone.merged,
      mealLogs: [],
      deletedRecordIds: appendDeletedRecordId(
        mergedOnPhone.merged.deletedRecordIds,
        "meal_dinner_1"
      ),
      updatedAt: `${todayKey}T19:05:00.000Z`,
    };
    const reMerged = mergeCutBulkStates(afterDelete, webState);
    expect(reMerged.merged.mealLogs).toHaveLength(0);
  });

  it("CUJ-10..12: Unified lift-burn estimator across Today & Plan, and honest Day-1 Progress calibration + partial-day logging count", () => {
    const todayKey = "2027-01-01";
    const state = {
      ...createCleanAppState({ todayDateKey: todayKey }),
      phaseConfig: {
        phaseType: "cut" as const,
        onboardingCompleted: true,
        startWeightKg: 80,
        goalWeightKg: 70,
        targetDurationWeeks: 26,
        targetWeeklyRatePctBW: -0.48,
        plannedLiftDaysPerWeek: 4,
        plannedLiftWeekdays: ["mon" as const, "tue" as const, "thu" as const, "fri" as const],
        sessionCapMinutes: 60,
        priorityMuscles: ["chest" as const, "upper_back" as const],
        startedAtDateKey: todayKey,
        optInWorkoutShareCard: false,
      },
      scaleEntries: [
        { dateKey: todayKey, weightKg: 80, source: "local" as const, syncedToHevy: false },
      ],
    };

    const weekDays = buildWeeklyPlanDays({
      state,
      referenceDateKey: todayKey,
      catalog: CURATED_HEVY_EXERCISE_CATALOG,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    const thuPlan = weekDays.find((d) => d.weekdayKey === "thu")!;
    expect(thuPlan.isLiftDay).toBe(true);

    const unifiedBurn = estimatePlannedLiftBurnKcal(60, 80);
    const ledger = computeDailyEnergyLedger({
      state,
      dateKey: todayKey,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    expect(ledger.effectiveLiftBurnKcal).toBe(unifiedBurn);

    const cardioBurn = estimateExtraActivityBurn({
      activityType: "run",
      durationMinutes: 30,
      weightKg: 80,
      intensity: "moderate",
    });
    expect(cardioBurn).toBeGreaterThan(250);

    const stateWithPartialMeal = {
      ...state,
      mealLogs: [
        {
          id: "m_204",
          userId: state.profile.userId,
          dateKey: todayKey,
          loggedAt: `${todayKey}T13:00:00.000Z`,
          mealSlot: "lunch" as const,
          items: [],
          totalNutrients: {
            calories: 204,
            proteinG: 38,
            carbsG: 0,
            fatG: 4,
            fiberG: 0,
            ironMg: 0,
            calciumMg: 0,
            vitaminB12Mcg: 0,
            vitaminCMg: 0,
            sodiumMg: 0,
            potassiumMg: 0,
            saturatedFatG: 0,
            sugarG: 0,
          },
        },
      ],
    };

    const progress = computeJourneyProgressView({
      state: stateWithPartialMeal,
      referenceDateKey: todayKey,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    expect(progress.isCalibrating).toBe(true);
    expect(progress.loggedDays7).toBe(1);
    expect(progress.avgConsumed7Kcal).toBe(204);
    expect(progress.weekStrip[progress.weekStrip.length - 1]?.status).toBe("partial");
  });

  it("CUJ-13..15: New-user onboarding with custom bowl sizes, food-prep recipe import, and Hevy burn vs food intake daily deficit/excess chart", () => {
    const todayKey = "2027-01-02";
    const yesterdayKey = "2027-01-01";
    const base = createCleanAppState({ todayDateKey: todayKey });

    // 1. User calibrates a custom bowl (500 ml ceramic bowl) during onboarding / Foods setup
    const bowlDraft = estimateBowlVolumeOfflineFromHint("Deep Ceramic Bowl 500ml");
    const customBowl = {
      id: "ut_user_ceramic_500",
      householdId: base.profile.kitchenId,
      name: bowlDraft.name,
      utensilType: bowlDraft.utensilType,
      volumeMl: bowlDraft.volumeMl,
      defaultFillPct: 0.85,
      calibrationMode: "water_measured" as const,
      visualSummary: bowlDraft.visualSummary,
      createdAt: `${yesterdayKey}T09:00:00.000Z`,
    };
    expect(customBowl.volumeMl).toBe(500);
    expect(hasUserStockedFoodOrMeal([], [], todayKey, [customBowl])).toBe(true);

    // 2. User imports a custom food preparation batch linked to their 500ml bowl
    const prepDraft = parseFoodPrepTextOffline(
      "Grilled Chicken & Rice Prep: 600g chicken breast, 360g cooked jasmine rice, 1 tbsp olive oil, makes 3 bowls"
    );
    expect(prepDraft.servings).toBe(3);
    expect(prepDraft.ingredients.length).toBe(3);

    const prepRecipe = buildCalibratedRecipe({
      id: "rec_user_chicken_rice_bowls",
      householdId: base.profile.kitchenId,
      name: prepDraft.name,
      category: "bowl",
      cookingMethod: prepDraft.cookingMethod,
      yieldType: "volume_ml",
      yieldAmount: customBowl.volumeMl * prepDraft.servings,
      yieldUtensilCount: prepDraft.servings,
      defaultUtensilId: customBowl.id,
      ingredients: prepDraft.ingredients,
      cookedToday: true,
      updatedAt: `${todayKey}T10:00:00.000Z`,
    });

    const fullBowlNutrients = calculateRecipeServing({
      recipe: prepRecipe,
      quantity: 1,
      unit: "utensil",
      utensil: customBowl,
      fillRatio: 1,
    });
    const halfBowlNutrients = calculateRecipeServing({
      recipe: prepRecipe,
      quantity: 1,
      unit: "utensil",
      utensil: customBowl,
      fillRatio: 0.5,
    });
    expect(fullBowlNutrients.calories).toBeGreaterThan(400);
    expect(halfBowlNutrients.calories).toBeCloseTo(fullBowlNutrients.calories / 2, 0);

    // 3. Track Hevy workout calories burned + food calories intake -> Daily Calorie Deficit / Excess chart
    const hevyLegWorkout = {
      id: "wk_hevy_legs_01",
      title: "Lower Body Squat & RDL",
      start_time: `${todayKey}T17:00:00.000Z`,
      end_time: `${todayKey}T18:05:00.000Z`,
      media: [],
      exercises: [
        {
          title: "Squat (Barbell)",
          exercise_template_id: "D04AC939",
          sets: [
            { type: "normal" as const, weight_kg: 110, reps: 8 },
            { type: "normal" as const, weight_kg: 110, reps: 8 },
            { type: "normal" as const, weight_kg: 110, reps: 8 },
          ],
        },
        {
          title: "Romanian Deadlift (Barbell)",
          exercise_template_id: "2B4B7310",
          sets: [
            { type: "normal" as const, weight_kg: 100, reps: 10 },
            { type: "normal" as const, weight_kg: 100, reps: 10 },
          ],
        },
      ],
    };

    const makeTotalMeal = (id: string, dk: string, kcal: number, p: number) => ({
      id,
      userId: base.profile.userId,
      dateKey: dk,
      loggedAt: `${dk}T18:30:00.000Z`,
      mealSlot: "dinner" as const,
      items: [],
      totalNutrients: {
        calories: kcal,
        proteinG: p,
        carbsG: 180,
        fatG: 55,
        fiberG: 25,
        ironMg: 8,
        calciumMg: 400,
        vitaminB12Mcg: 2,
        vitaminCMg: 40,
        sodiumMg: 1500,
        potassiumMg: 2400,
        saturatedFatG: 12,
        sugarG: 20,
      },
    });

    const stateWithJourney = {
      ...base,
      utensils: [customBowl],
      recipes: [prepRecipe],
      hevyWorkouts: [hevyLegWorkout],
      mealLogs: [
        makeTotalMeal("m_excess", yesterdayKey, 2750, 175), // Rest day excess
        makeTotalMeal("m_deficit", todayKey, 2050, 175), // Hevy lift day deficit
      ],
      phaseConfig: {
        ...base.phaseConfig,
        phaseType: "cut" as const,
        onboardingCompleted: true,
        startWeightKg: 80,
        goalWeightKg: 70,
        targetDurationWeeks: 26,
        targetWeeklyRatePctBW: -0.48,
        plannedLiftWeekdays: ["mon" as const, "wed" as const, "fri" as const, "sat" as const],
        startedAtDateKey: yesterdayKey,
      },
    };

    const progress = computeJourneyProgressView({
      state: stateWithJourney,
      referenceDateKey: todayKey,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    const bal7 = progress.calorieBalance7d;
    expect(bal7.loggedDays).toBe(2);
    expect(bal7.totalHevyBurnKcal).toBeGreaterThan(200);

    const yesterdayPt = bal7.points.find((p) => p.dateKey === yesterdayKey)!;
    const todayPt = bal7.points.find((p) => p.dateKey === todayKey)!;
    expect(yesterdayPt.netDeltaKcal!).toBeGreaterThan(150); // Excess (+)
    expect(todayPt.hevyBurnKcal).toBeGreaterThan(200);
    expect(todayPt.netDeltaKcal!).toBe(todayPt.intakeKcal - todayPt.totalBurnedKcal);
    expect(todayPt.netDeltaKcal!).toBeLessThan(-350); // Deficit (-)
  });
});

import { describe, expect, it } from "vitest";
import {
  buildLifterQuickCombos,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
  getPantryPackBundle,
  hasUserStockedFoodOrMeal,
  searchFoodReferences,
  solveMacroGapFromPantry,
  validateOrEstimateAtwaterCalories,
} from "./index";
import { ZERO_NUTRIENTS } from "@cutbulk/shared";

describe("@cutbulk/nutrition-engine", () => {
  it("ships >= 35 scientific USDA FDC items across American, Mediterranean, and Plant-Based athlete staples", () => {
    expect(FOOD_REFERENCE_DB.length).toBeGreaterThanOrEqual(35);
    expect(searchFoodReferences("whey").length).toBeGreaterThanOrEqual(1);
    expect(searchFoodReferences("tofu").length).toBeGreaterThanOrEqual(1);
    expect(searchFoodReferences("hummus").length).toBeGreaterThanOrEqual(1);
    expect(searchFoodReferences("pita").length).toBeGreaterThanOrEqual(1);
  });

  it("creates clean pantry packs with zero pre-logged personal meals", () => {
    const state = createCleanAppState({
      packIds: ["global_lifter", "mediterranean_kitchen", "plant_lifter"],
      todayDateKey: "2026-12-22",
    });
    expect(state.mealLogs).toHaveLength(0);
    expect(state.recipes.length).toBeGreaterThanOrEqual(7);
    expect(state.phaseConfig.optInWorkoutShareCard).toBe(false);

    const chickenBowl = state.recipes.find((r) => r.id === "rec_chicken_rice_bowl")!;
    const serving = calculateRecipeServing({
      recipe: chickenBowl,
      quantity: 1,
      unit: "serving",
    });
    expect(serving.proteinG).toBeGreaterThan(50);
    expect(serving.calories).toBeGreaterThan(500);
  });

  it("builds 1-tap lifter quick combos with deterministic macro totals", () => {
    const pack = getPantryPackBundle("global_lifter");
    const combos = buildLifterQuickCombos({ recipes: pack.recipes, brands: pack.brands });
    expect(combos.length).toBeGreaterThanOrEqual(3);
    const shake = combos.find((c) => c.id === "combo_post_lift_shake")!;
    expect(shake.totalNutrients.proteinG).toBeGreaterThan(45);
  });

  it("solves remaining macro gaps ('Close My Macros') within tight protein & calorie bounds", () => {
    const pack = getPantryPackBundle("global_lifter");
    const results = solveMacroGapFromPantry({
      remainingCalories: 350,
      remainingProteinG: 42,
      remainingCarbsG: 30,
      recipes: pack.recipes,
      brands: pack.brands,
      limit: 3,
    });
    expect(results.length).toBe(3);
    expect(Math.abs(results[0].proteinDeltaG)).toBeLessThan(12);
    expect(Math.abs(results[0].calorieDelta)).toBeLessThan(110);
  });

  it("scales whey/supplement brands in a 600ml shaker by scoop mass (not 600g powder) and validates Atwater macros", () => {
    const whey = {
      id: "b_whey",
      householdId: "h1",
      brandName: "Custom",
      productName: "Whey Isolate",
      category: "other" as const,
      servingLabel: "30g scoop",
      servingGrams: 30,
      nutrientsPer100g: { ...ZERO_NUTRIENTS, calories: 390, proteinG: 82, carbsG: 5, fatG: 3 },
      updatedAt: "2026-12-25T00:00:00Z",
    };
    const shaker = {
      id: "u_shaker",
      householdId: "h1",
      name: "600ml Shaker",
      utensilType: "shaker" as const,
      volumeMl: 600,
      defaultFillPct: 0.75,
      calibrationMode: "water_measured" as const,
      visualSummary: "600ml shaker",
      createdAt: "2026-12-25T00:00:00Z",
    };
    const oneShake = calculateBrandServing({
      brand: whey,
      quantity: 1,
      unit: "utensil",
      utensil: shaker,
      fillRatio: 0.75,
    });
    // 30g * 3.9 = 117 kcal, ~24.6g protein (NOT 1,755 kcal!)
    expect(Math.round(oneShake.calories)).toBe(117);
    expect(Math.round(oneShake.proteinG)).toBe(25);

    const autoFilled = validateOrEstimateAtwaterCalories({
      caloriesInput: 0,
      proteinG: 30,
      carbsG: 40,
      fatG: 10,
    });
    expect(autoFilled.effectiveCalories).toBe(370);
    expect(autoFilled.hasMacroMismatch).toBe(false);

    const mismatch = validateOrEstimateAtwaterCalories({
      caloriesInput: 100,
      proteinG: 50,
      carbsG: 50,
      fatG: 20,
    });
    expect(mismatch.atwaterKcal).toBe(580);
    expect(mismatch.hasMacroMismatch).toBe(true);

    // Starter packs must never fake-pin recipes as cookedToday on Day 1
    for (const packId of ["global_lifter", "mediterranean_kitchen", "plant_lifter"] as const) {
      const bundle = getPantryPackBundle(packId);
      expect(bundle.recipes.every((r) => r.cookedToday === false)).toBe(true);
    }

    // Custom bowl scaling works for USDA reference items and ticks setup checklist
    const riceRef = findFoodReferenceById("usda_jasmine_rice_cooked")!;
    const customBowl = {
      id: "ut_user_rice_bowl",
      householdId: "h1",
      name: "Medium Rice Bowl",
      utensilType: "bowl" as const,
      volumeMl: 450,
      defaultFillPct: 0.85,
      calibrationMode: "water_measured" as const,
      visualSummary: "450ml bowl",
      createdAt: "2027-01-01T00:00:00Z",
    };
    const fullBowlRice = calculateReferenceServing({
      foodRef: riceRef,
      quantity: 1,
      unit: "utensil",
      utensil: customBowl,
      fillRatio: 1,
    });
    const halfBowlRice = calculateReferenceServing({
      foodRef: riceRef,
      quantity: 1,
      unit: "utensil",
      utensil: customBowl,
      fillRatio: 0.5,
    });
    expect(fullBowlRice.calories).toBeGreaterThan(350);
    expect(halfBowlRice.calories).toBeCloseTo(fullBowlRice.calories / 2, 0);
    expect(hasUserStockedFoodOrMeal([], [], "2027-01-01", [customBowl])).toBe(true);
  });
});

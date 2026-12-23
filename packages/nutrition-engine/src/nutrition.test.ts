import { describe, expect, it } from "vitest";
import {
  buildLifterQuickCombos,
  calculateRecipeServing,
  createCleanAppState,
  FOOD_REFERENCE_DB,
  getPantryPackBundle,
  searchFoodReferences,
  solveMacroGapFromPantry,
} from "./index";

describe("@cutbulk/nutrition-engine", () => {
  it("ships >= 35 scientific USDA FDC + IFCT 2017 items across lifter and home kitchens", () => {
    expect(FOOD_REFERENCE_DB.length).toBeGreaterThanOrEqual(35);
    expect(searchFoodReferences("whey").length).toBeGreaterThanOrEqual(1);
    expect(searchFoodReferences("tofu").length).toBeGreaterThanOrEqual(1);
    expect(searchFoodReferences("toor dal").length).toBeGreaterThanOrEqual(1);
  });

  it("creates clean pantry packs with zero pre-logged personal meals", () => {
    const state = createCleanAppState({
      packIds: ["global_lifter", "plant_lifter", "indian_kitchen"],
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
});

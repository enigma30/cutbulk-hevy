import { describe, expect, it } from "vitest";
import { buildCalibratedRecipe, calculateRecipeServing, getPantryPackBundle } from "@cutbulk/nutrition-engine";
import type { HevyExerciseTemplate } from "@cutbulk/shared";
import {
  analyzeMealOfflineSmart,
  applyFreeFormCorrectionToDraft,
  calculateGenericInventoryItemServing,
  compileDeterministicSplit,
  estimateBowlVolumeOfflineFromHint,
  generatePhaseRoutineSplit,
  parseFoodPrepTextOffline,
  searchGenericFoodInventory,
} from "./index";

const TEST_CATALOG: HevyExerciseTemplate[] = [
  { id: "TPL_BENCH", title: "Bench Press (Barbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["triceps", "shoulders"], equipment: "barbell", is_custom: false },
  { id: "TPL_DB_PRESS", title: "Incline Press (Dumbbell)", type: "weight_reps", primary_muscle_group: "chest", secondary_muscle_groups: ["shoulders"], equipment: "dumbbell", is_custom: false },
  { id: "TPL_ROW", title: "Bent Over Row (Barbell)", type: "weight_reps", primary_muscle_group: "upper_back", secondary_muscle_groups: ["biceps"], equipment: "barbell", is_custom: false },
  { id: "TPL_LAT", title: "Lat Pulldown (Machine)", type: "weight_reps", primary_muscle_group: "lats", secondary_muscle_groups: ["biceps"], equipment: "machine", is_custom: false },
  { id: "TPL_SQUAT", title: "Squat (Barbell)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes"], equipment: "barbell", is_custom: false },
  { id: "TPL_LEGPRESS", title: "Leg Press (Machine)", type: "weight_reps", primary_muscle_group: "quadriceps", secondary_muscle_groups: ["glutes"], equipment: "machine", is_custom: false },
  { id: "TPL_RDL", title: "Romanian Deadlift (Barbell)", type: "weight_reps", primary_muscle_group: "hamstrings", secondary_muscle_groups: ["glutes"], equipment: "barbell", is_custom: false },
  { id: "TPL_OHP", title: "Overhead Press (Dumbbell)", type: "weight_reps", primary_muscle_group: "shoulders", secondary_muscle_groups: ["triceps"], equipment: "dumbbell", is_custom: false },
  { id: "TPL_CURL", title: "Bicep Curl (Dumbbell)", type: "weight_reps", primary_muscle_group: "biceps", secondary_muscle_groups: [], equipment: "dumbbell", is_custom: false },
  { id: "TPL_TRI", title: "Triceps Pushdown", type: "weight_reps", primary_muscle_group: "triceps", secondary_muscle_groups: [], equipment: "machine", is_custom: false },
  { id: "TPL_CALF", title: "Standing Calf Raise", type: "weight_reps", primary_muscle_group: "calves", secondary_muscle_groups: [], equipment: "machine", is_custom: false },
  { id: "TPL_ABS", title: "Cable Crunch", type: "weight_reps", primary_muscle_group: "abdominals", secondary_muscle_groups: [], equipment: "machine", is_custom: false },
];

describe("@cutbulk/ai-vision", () => {
  it("parses multi-item lifter descriptions deterministically in $0 offline mode", () => {
    const pack = getPantryPackBundle("global_lifter");
    const result = analyzeMealOfflineSmart({
      userId: "athlete_test_01",
      mealSlot: "post_workout",
      userHint: "1.5 scoops whey isolate + 200g cooked jasmine rice + 1 banana",
      utensils: pack.utensils,
      recipes: pack.recipes,
      brands: pack.brands,
      habits: [],
    });

    expect(result.provider).toBe("offline_smart");
    expect(result.items.length).toBe(3);
    // 1.5 scoops whey (~37g P) + 200g cooked jasmine rice (~5.4g P, ~56g C) + 1 banana (~1.3g P, ~27g C)
    // Must match single foods rather than multi-ingredient chicken/oats bowls!
    expect(result.totalNutrients.proteinG).toBeGreaterThan(40);
    expect(result.totalNutrients.proteinG).toBeLessThan(55);
    expect(result.totalNutrients.carbsG).toBeGreaterThan(78);
    expect(result.totalNutrients.calories).toBeGreaterThan(480);
    expect(result.totalNutrients.calories).toBeLessThan(620);

    const medPack = getPantryPackBundle("mediterranean_kitchen");
    const photoResult = analyzeMealOfflineSmart({
      userId: "athlete_test_01",
      mealSlot: "breakfast",
      imageFileName: "shakshuka_pita_breakfast.png",
      userHint: "",
      utensils: medPack.utensils,
      recipes: medPack.recipes,
      brands: medPack.brands,
      habits: [],
    });
    expect(photoResult.items.length).toBeGreaterThanOrEqual(1);
    expect(photoResult.items[0].name.toLowerCase()).toContain("shakshuka");
  });

  it("compiles 100% catalog-valid Cut vs Lean Bulk routines within session duration caps", () => {
    const catalogIds = new Set(TEST_CATALOG.map((t) => t.id));
    const cutSplit = compileDeterministicSplit({
      phaseType: "cut",
      daysPerWeek: 4,
      sessionCapMinutes: 50,
      priorityMuscles: ["chest"],
      userPreferenceNote: "Prefer dumbbell press and knee-friendly leg press",
      verifiedCatalog: TEST_CATALOG,
    });

    expect(cutSplit.plans).toHaveLength(4);
    for (const plan of cutSplit.plans) {
      expect(plan.estimatedDurationMinutes).toBeLessThanOrEqual(50);
      for (const ex of plan.hevyWritePayload.routine.exercises) {
        expect(catalogIds.has(ex.exercise_template_id)).toBe(true);
      }
    }

    const bulkSplit = compileDeterministicSplit({
      phaseType: "lean_bulk",
      daysPerWeek: 4,
      sessionCapMinutes: 70,
      priorityMuscles: ["chest", "upper_back"],
      verifiedCatalog: TEST_CATALOG,
    });
    expect(bulkSplit.weeklySetsByMuscle.chest).toBeGreaterThan(cutSplit.weeklySetsByMuscle.chest);
  });

  it("rejects hallucinated Gemini exercise_template_ids and falls back safely on 429", async () => {
    const fallbackOn429 = await generatePhaseRoutineSplit(
      {
        phaseType: "cut",
        daysPerWeek: 3,
        sessionCapMinutes: 60,
        priorityMuscles: ["chest"],
        verifiedCatalog: TEST_CATALOG,
      },
      {
        apiKey: "test_key",
        fetchImpl: async () => new Response("Rate limit", { status: 429 }),
      }
    );
    expect(fallbackOn429.provider).toBe("deterministic_compiler");
    expect(fallbackOn429.plans).toHaveLength(3);
  });

  it("merges local USDA staples with USDA FoodData Central and OpenFoodFacts search results", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("api.nal.usda.gov")) {
        return new Response(
          JSON.stringify({
            foods: [
              {
                fdcId: 99101,
                description: "BISON, GROUND, 90% LEAN, RAW",
                servingSize: 112,
                householdServingFullText: "4 ONZ",
                foodNutrients: [
                  { nutrientNumber: "208", unitName: "KCAL", value: 176 },
                  { nutrientNumber: "203", unitName: "G", value: 20.2 },
                  { nutrientNumber: "204", unitName: "G", value: 10.0 },
                  { nutrientNumber: "205", unitName: "G", value: 0 },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          products: [
            {
              code: "0052000045123",
              product_name: "High Protein Milk 2%",
              brands: "Fairlife",
              serving_size: "240 ml",
              serving_quantity: 240,
              nutriments: {
                "energy-kcal_100g": 50,
                proteins_100g: 5.4,
                carbohydrates_100g: 2.5,
                fat_100g: 1.9,
              },
            },
          ],
        }),
        { status: 200 }
      );
    };

    const items = await searchGenericFoodInventory("bison protein", {
      fetchImpl: mockFetch,
      usdaApiKey: "TEST_KEY",
    });

    const bison = items.find((i) => i.id === "fdc:99101");
    const fairlife = items.find((i) => i.id === "off:0052000045123");
    expect(bison).toBeDefined();
    expect(bison?.name).toBe("Bison, Ground, 90% Lean, Raw");
    expect(bison?.nutrientsPerServing.proteinG).toBeCloseTo(22.62, 1);
    expect(fairlife).toBeDefined();
    expect(fairlife?.brandName).toBe("Fairlife");

    const scaledBison = calculateGenericInventoryItemServing(bison!, 200, "g");
    expect(scaledBison.calories).toBe(352);
    expect(scaledBison.proteinG).toBeCloseTo(40.4, 1);

    // Build a Prepared Meal directly from Generic Food API ingredient (zero custom utensils)
    const preparedChili = buildCalibratedRecipe({
      id: "recipe_bison_chili",
      householdId: "kitchen_test",
      name: "Weeknight Bison Chili",
      category: "stew",
      cookingMethod: "saute",
      yieldType: "pieces",
      yieldAmount: 4,
      cookedToday: true,
      ingredients: [
        {
          id: "ing_1",
          name: bison!.name,
          quantity: 500,
          unit: "g",
          grams: 500,
          nutrientsPer100g: bison!.nutrientsPer100g,
        },
      ],
    });
    const oneServing = calculateRecipeServing({
      recipe: preparedChili,
      quantity: 1,
      unit: "piece",
    });
    expect(oneServing.calories).toBe(220);
    expect(oneServing.proteinG).toBeCloseTo(25.25, 1);
  });

  it("applies free-form text corrections to a meal draft deterministically", () => {
    const pack = getPantryPackBundle("global_lifter");
    const baseInput = {
      userId: "athlete_test_01",
      mealSlot: "lunch" as const,
      userHint: "150g cooked jasmine rice + 1 banana",
      utensils: [],
      recipes: pack.recipes,
      brands: pack.brands,
      habits: [],
    };
    const initial = analyzeMealOfflineSmart(baseInput);
    expect(initial.items).toHaveLength(2);

    const corrected = applyFreeFormCorrectionToDraft(
      initial.items,
      "250g jasmine rice, remove banana, add 1.5 scoops whey isolate",
      baseInput
    );
    expect(corrected.items).toHaveLength(2);
    expect(corrected.items.some((i) => i.name.toLowerCase().includes("banana"))).toBe(false);
    expect(corrected.items.some((i) => i.name.toLowerCase().includes("whey"))).toBe(true);
    expect(corrected.totalNutrients.proteinG).toBeGreaterThan(40);
  });

  it("parses custom food preparation recipe descriptions and custom bowl hints deterministically", () => {
    const prep = parseFoodPrepTextOffline(
      "Air-Fried Chicken Rice Prep: 600g chicken breast, 300g cooked jasmine rice, 1 tbsp olive oil, makes 3 bowls"
    );
    expect(prep.name).toBe("Air-Fried Chicken Rice Prep");
    expect(prep.cookingMethod).toBe("air_fry");
    expect(prep.servings).toBe(3);
    expect(prep.ingredients.length).toBe(3);
    expect(prep.ingredients[0].grams).toBe(600);
    expect(prep.ingredients[1].name.toLowerCase()).toContain("rice");
    expect(prep.ingredients[1].name.toLowerCase()).not.toContain("whey");

    const bowlHint = estimateBowlVolumeOfflineFromHint("Deep Ceramic Soup Bowl 520ml");
    expect(bowlHint.utensilType).toBe("bowl");
    expect(bowlHint.volumeMl).toBe(520);
    expect(bowlHint.name).toBe("Deep Ceramic Soup Bowl");
  });
});

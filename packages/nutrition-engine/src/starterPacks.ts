import {
  CUTBULK_NAMESPACE,
  toLocalDateKey,
  type CutBulkAppState,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type MealLogItem,
  type MealSlot,
  type NutrientProfile,
  type PantryPackId,
} from "@cutbulk/shared";
import {
  aggregateMealNutrients,
  buildCalibratedRecipe,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
} from "./calculator";
import { findFoodReferenceById } from "./foodDatabase";

export interface PantryPackBundle {
  packId: PantryPackId;
  title: string;
  description: string;
  utensils: HouseholdUtensil[];
  brands: HouseholdBrand[];
  recipes: HouseholdRecipe[];
}

export interface LifterQuickCombo {
  id: string;
  packId: PantryPackId;
  title: string;
  subtitle: string;
  defaultSlot: MealSlot;
  items: MealLogItem[];
  totalNutrients: NutrientProfile;
}

export function getPantryPackBundle(
  packId: PantryPackId,
  kitchenId: string = CUTBULK_NAMESPACE.defaults.kitchenId,
  nowIso = "2026-12-22T08:00:00.000Z"
): PantryPackBundle {
  if (packId === "plant_lifter") {
    const utensils: HouseholdUtensil[] = [
      {
        id: "ut_shaker_700",
        householdId: kitchenId,
        name: "700ml Protein Shaker",
        utensilType: "shaker",
        volumeMl: 700,
        defaultFillPct: 0.75,
        calibrationMode: "water_measured",
        visualSummary: "Matte 700ml shaker bottle with 100ml markings",
        createdAt: nowIso,
      },
      {
        id: "ut_prep_box_750",
        householdId: kitchenId,
        name: "750ml Glass Meal-Prep Container",
        utensilType: "meal_prep_box",
        volumeMl: 750,
        defaultFillPct: 0.85,
        calibrationMode: "water_measured",
        visualSummary: "Rectangular borosilicate meal-prep bowl",
        createdAt: nowIso,
      },
    ];

    const brands: HouseholdBrand[] = [
      {
        id: "br_plant_protein",
        householdId: kitchenId,
        brandName: "Lifter Staples",
        productName: "Pea & Rice Protein Isolate",
        category: "supplement",
        servingLabel: "1 scoop (32g)",
        servingGrams: 32,
        nutrientsPer100g: findFoodReferenceById("usda_pea_rice_protein")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
      {
        id: "br_extra_firm_tofu",
        householdId: kitchenId,
        brandName: "Organic Soy",
        productName: "High-Protein Extra-Firm Tofu",
        category: "protein",
        servingLabel: "1/2 block (170g)",
        servingGrams: 170,
        nutrientsPer100g: findFoodReferenceById("usda_extra_firm_tofu")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
    ];

    const recipes: HouseholdRecipe[] = [
      buildCalibratedRecipe({
        id: "rec_tofu_jasmine_bowl",
        householdId: kitchenId,
        name: "Crispy Tofu, Edamame & Jasmine Rice Bowl",
        category: "bowl",
        cookingMethod: "air_fry",
        yieldType: "weight_g",
        yieldAmount: 480,
        yieldUtensilCount: 1,
        defaultUtensilId: "ut_prep_box_750",
        ingredients: [
          { id: "i1", foodRefId: "usda_extra_firm_tofu", name: "Extra-Firm Tofu", quantity: 180, unit: "g", grams: 180 },
          { id: "i2", foodRefId: "usda_edamame_shelled", name: "Shelled Edamame", quantity: 80, unit: "g", grams: 80 },
          { id: "i3", foodRefId: "usda_jasmine_rice_cooked", name: "Cooked Jasmine Rice", quantity: 200, unit: "g", grams: 200 },
          { id: "i4", foodRefId: "usda_olive_oil", name: "Extra-Virgin Olive Oil", quantity: 1, unit: "tsp", grams: 4.5 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_tempeh_quinoa_bowl",
        householdId: kitchenId,
        name: "Seared Tempeh, Quinoa & Avocado Bowl",
        category: "bowl",
        cookingMethod: "saute",
        yieldType: "weight_g",
        yieldAmount: 410,
        yieldUtensilCount: 1,
        ingredients: [
          { id: "i1", foodRefId: "usda_tempeh", name: "Tempeh", quantity: 150, unit: "g", grams: 150 },
          { id: "i2", foodRefId: "usda_quinoa_cooked", name: "Cooked Quinoa", quantity: 185, unit: "g", grams: 185 },
          { id: "i3", foodRefId: "usda_avocado", name: "Hass Avocado", quantity: 60, unit: "g", grams: 60 },
          { id: "i4", foodRefId: "usda_spinach_raw", name: "Baby Spinach", quantity: 40, unit: "g", grams: 40 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_med_lentil_chickpea",
        householdId: kitchenId,
        name: "Mediterranean Lentil, Chickpea & Tahini Stew",
        category: "stew",
        cookingMethod: "boil",
        yieldType: "weight_g",
        yieldAmount: 420,
        yieldUtensilCount: 1,
        ingredients: [
          { id: "i1", foodRefId: "usda_red_lentils_cooked", name: "Cooked Lentils", quantity: 180, unit: "g", grams: 180 },
          { id: "i2", foodRefId: "usda_chickpeas_cooked", name: "Cooked Chickpeas", quantity: 120, unit: "g", grams: 120 },
          { id: "i3", foodRefId: "usda_tomato_raw", name: "Ripe Tomatoes", quantity: 100, unit: "g", grams: 100 },
          { id: "i4", foodRefId: "usda_tahini", name: "Sesame Tahini", quantity: 1, unit: "tbsp", grams: 15 },
        ],
        updatedAt: nowIso,
      }),
    ];

    return {
      packId,
      title: "Plant-Based Global Staples",
      description: "Extra-firm tofu, seared tempeh, edamame, quinoa, lentil-chickpea bowls, and pea-rice isolate.",
      utensils,
      brands,
      recipes,
    };
  }

  if (packId === "mediterranean_kitchen") {
    const utensils: HouseholdUtensil[] = [
      {
        id: "ut_med_plate_340",
        householdId: kitchenId,
        name: "Wide Ceramic Dinner Plate",
        utensilType: "plate",
        volumeMl: 500,
        defaultFillPct: 0.85,
        calibrationMode: "water_measured",
        visualSummary: "26cm matte ceramic plate for grilled proteins, rice, and chopped salad",
        createdAt: nowIso,
      },
      {
        id: "ut_skillet_shakshuka",
        householdId: kitchenId,
        name: "Individual Cast-Iron Skillet (380ml)",
        utensilType: "skillet",
        volumeMl: 380,
        defaultFillPct: 0.85,
        calibrationMode: "water_measured",
        visualSummary: "Single-serve skillet for poached egg shakshuka",
        createdAt: nowIso,
      },
    ];

    const brands: HouseholdBrand[] = [
      {
        id: "br_hummus_classic",
        householdId: kitchenId,
        brandName: "Mediterranean Deli",
        productName: "Classic Chickpea & Tahini Hummus",
        category: "protein",
        servingLabel: "4 tbsp (60g)",
        servingGrams: 60,
        nutrientsPer100g: findFoodReferenceById("usda_hummus")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
      {
        id: "br_pita_whole_wheat",
        householdId: kitchenId,
        brandName: "Stone-Baked Bakery",
        productName: "Whole-Wheat Pita Bread",
        category: "bread",
        servingLabel: "1 pita (64g)",
        servingGrams: 64,
        nutrientsPer100g: findFoodReferenceById("usda_whole_wheat_pita")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
      {
        id: "br_labneh_feta",
        householdId: kitchenId,
        brandName: "Levantine Dairy",
        productName: "Strained Labneh / Light Feta",
        category: "dairy",
        servingLabel: "1/2 cup (100g)",
        servingGrams: 100,
        nutrientsPer100g: findFoodReferenceById("usda_feta_labneh")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
    ];

    const recipes: HouseholdRecipe[] = [
      buildCalibratedRecipe({
        id: "rec_shawarma_plate",
        householdId: kitchenId,
        name: "Grilled Chicken Shawarma, Herb Rice & Chopped Salad",
        category: "protein_main",
        cookingMethod: "grill",
        yieldType: "weight_g",
        yieldAmount: 510,
        yieldUtensilCount: 1,
        defaultUtensilId: "ut_med_plate_340",
        cookedToday: false,
        ingredients: [
          { id: "i1", foodRefId: "usda_chicken_breast_cooked", name: "Grilled Shawarma Chicken Breast", quantity: 180, unit: "g", grams: 180 },
          { id: "i2", foodRefId: "usda_jasmine_rice_cooked", name: "Cooked Herb Rice", quantity: 180, unit: "g", grams: 180 },
          { id: "i3", foodRefId: "usda_cucumber_raw", name: "Diced Cucumber", quantity: 80, unit: "g", grams: 80 },
          { id: "i4", foodRefId: "usda_tomato_raw", name: "Diced Tomato", quantity: 80, unit: "g", grams: 80 },
          { id: "i5", foodRefId: "usda_tahini", name: "Tahini Drizzle", quantity: 1, unit: "tbsp", grams: 15 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_shakshuka_pita",
        householdId: kitchenId,
        name: "Shakshuka (Poached Eggs & Pepper Sauce) with Whole-Wheat Pita",
        category: "breakfast",
        cookingMethod: "saute",
        yieldType: "weight_g",
        yieldAmount: 440,
        yieldUtensilCount: 1,
        defaultUtensilId: "ut_skillet_shakshuka",
        ingredients: [
          { id: "i1", foodRefId: "usda_whole_egg", name: "Poached Whole Eggs", quantity: 2, unit: "large", grams: 110 },
          { id: "i2", foodRefId: "usda_egg_whites", name: "Extra Egg Whites", quantity: 100, unit: "g", grams: 100 },
          { id: "i3", foodRefId: "usda_tomato_raw", name: "Crushed Tomatoes", quantity: 140, unit: "g", grams: 140 },
          { id: "i4", foodRefId: "usda_bell_pepper", name: "Roasted Red Pepper", quantity: 70, unit: "g", grams: 70 },
          { id: "i5", foodRefId: "usda_whole_wheat_pita", name: "Whole-Wheat Pita", quantity: 1, unit: "piece", grams: 64 },
          { id: "i6", foodRefId: "usda_olive_oil", name: "Extra-Virgin Olive Oil", quantity: 1, unit: "tsp", grams: 4.5 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_salmon_quinoa_med",
        householdId: kitchenId,
        name: "Baked Salmon, Quinoa & Mediterranean Chopped Salad",
        category: "bowl",
        cookingMethod: "bake",
        yieldType: "weight_g",
        yieldAmount: 460,
        yieldUtensilCount: 1,
        ingredients: [
          { id: "i1", foodRefId: "usda_atlantic_salmon", name: "Baked Atlantic Salmon", quantity: 160, unit: "g", grams: 160 },
          { id: "i2", foodRefId: "usda_quinoa_cooked", name: "Cooked Quinoa", quantity: 170, unit: "g", grams: 170 },
          { id: "i3", foodRefId: "usda_cucumber_raw", name: "Diced Cucumber", quantity: 70, unit: "g", grams: 70 },
          { id: "i4", foodRefId: "usda_tomato_raw", name: "Ripe Tomato", quantity: 70, unit: "g", grams: 70 },
          { id: "i5", foodRefId: "usda_olive_oil", name: "Olive Oil & Lemon", quantity: 1, unit: "tsp", grams: 4.5 },
        ],
        updatedAt: nowIso,
      }),
    ];

    return {
      packId,
      title: "Mediterranean & Israeli Kitchen",
      description: "Chicken shawarma & chopped salad plates, egg shakshuka with whole-wheat pita, hummus, tahini, labneh, and salmon quinoa bowls.",
      utensils,
      brands,
      recipes,
    };
  }

  // Default: global_lifter (American & Global Gym Staples)
  const utensils: HouseholdUtensil[] = [
    {
      id: "ut_shaker_700",
      householdId: kitchenId,
      name: "700ml Protein Shaker",
      utensilType: "shaker",
      volumeMl: 700,
      defaultFillPct: 0.75,
      calibrationMode: "water_measured",
      visualSummary: "700ml shaker bottle with 30g scoop graduations",
      createdAt: nowIso,
    },
    {
      id: "ut_prep_box_750",
      householdId: kitchenId,
      name: "750ml Meal-Prep Bowl",
      utensilType: "meal_prep_box",
      volumeMl: 750,
      defaultFillPct: 0.85,
      calibrationMode: "water_measured",
      visualSummary: "750ml glass meal-prep container",
      createdAt: nowIso,
    },
    {
      id: "ut_cereal_bowl_400",
      householdId: kitchenId,
      name: "400ml Oats & Yogurt Bowl",
      utensilType: "bowl",
      volumeMl: 400,
      defaultFillPct: 0.8,
      calibrationMode: "water_measured",
      visualSummary: "400ml deep ceramic breakfast bowl",
      createdAt: nowIso,
    },
  ];

  const brands: HouseholdBrand[] = [
    {
      id: "br_whey_isolate_std",
      householdId: kitchenId,
      brandName: "Lifter Staples",
      productName: "100% Whey Protein Isolate",
      category: "supplement",
      servingLabel: "1 scoop (30g)",
      servingGrams: 30,
      nutrientsPer100g: findFoodReferenceById("usda_whey_isolate")!.nutrientsPer100g,
      updatedAt: nowIso,
    },
    {
      id: "br_greek_yogurt_0",
      householdId: kitchenId,
      brandName: "High-Protein Dairy",
      productName: "0% Nonfat Greek Yogurt",
      category: "dairy",
      servingLabel: "1 cup (225g)",
      servingGrams: 225,
      nutrientsPer100g: findFoodReferenceById("usda_greek_yogurt_0pct")!.nutrientsPer100g,
      updatedAt: nowIso,
    },
    {
      id: "br_ultra_milk",
      householdId: kitchenId,
      brandName: "Ultra-Filtered",
      productName: "High-Protein Low-Fat Milk",
      category: "dairy",
      servingLabel: "1 cup (240ml)",
      servingGrams: 247,
      nutrientsPer100g: findFoodReferenceById("usda_skim_ultra_milk")!.nutrientsPer100g,
      updatedAt: nowIso,
    },
    {
      id: "br_sourdough_slice",
      householdId: kitchenId,
      brandName: "Artisan Bakery",
      productName: "Sourdough Bread",
      category: "bread",
      servingLabel: "1 slice (45g)",
      servingGrams: 45,
      nutrientsPer100g: findFoodReferenceById("usda_sourdough_bread")!.nutrientsPer100g,
      updatedAt: nowIso,
    },
  ];

  const recipes: HouseholdRecipe[] = [
    buildCalibratedRecipe({
      id: "rec_chicken_rice_bowl",
      householdId: kitchenId,
      name: "Grilled Chicken, Jasmine Rice & Broccoli Bowl",
      category: "bowl",
      cookingMethod: "grill",
      yieldType: "weight_g",
      yieldAmount: 480,
      yieldUtensilCount: 1,
      defaultUtensilId: "ut_prep_box_750",
      cookedToday: false,
      ingredients: [
        { id: "i1", foodRefId: "usda_chicken_breast_cooked", name: "Grilled Chicken Breast", quantity: 175, unit: "g", grams: 175 },
        { id: "i2", foodRefId: "usda_jasmine_rice_cooked", name: "Cooked Jasmine Rice", quantity: 200, unit: "g", grams: 200 },
        { id: "i3", foodRefId: "usda_broccoli_steamed", name: "Steamed Broccoli", quantity: 100, unit: "g", grams: 100 },
        { id: "i4", foodRefId: "usda_olive_oil", name: "Extra-Virgin Olive Oil", quantity: 1, unit: "tsp", grams: 4.5 },
      ],
      updatedAt: nowIso,
    }),
    buildCalibratedRecipe({
      id: "rec_steak_sweet_potato",
      householdId: kitchenId,
      name: "Sirloin Steak, Baked Sweet Potato & Broccoli Plate",
      category: "protein_main",
      cookingMethod: "grill",
      yieldType: "weight_g",
      yieldAmount: 440,
      yieldUtensilCount: 1,
      ingredients: [
        { id: "i1", foodRefId: "usda_sirloin_steak", name: "Grilled Top Sirloin Steak", quantity: 170, unit: "g", grams: 170 },
        { id: "i2", foodRefId: "usda_sweet_potato_baked", name: "Baked Sweet Potato", quantity: 180, unit: "g", grams: 180 },
        { id: "i3", foodRefId: "usda_broccoli_steamed", name: "Roasted Broccoli", quantity: 100, unit: "g", grams: 100 },
      ],
      updatedAt: nowIso,
    }),
    buildCalibratedRecipe({
      id: "rec_proats_bowl",
      householdId: kitchenId,
      name: "Pre-Workout Whey Oats & Banana Bowl",
      category: "breakfast",
      cookingMethod: "boil",
      yieldType: "weight_g",
      yieldAmount: 380,
      yieldUtensilCount: 1,
      defaultUtensilId: "ut_cereal_bowl_400",
      ingredients: [
        { id: "i1", foodRefId: "usda_rolled_oats", name: "Rolled Oats", quantity: 70, unit: "g", grams: 70 },
        { id: "i2", foodRefId: "usda_whey_isolate", name: "Whey Isolate", quantity: 1, unit: "scoop", grams: 30 },
        { id: "i3", foodRefId: "usda_banana", name: "Ripe Banana", quantity: 1, unit: "medium", grams: 118 },
        { id: "i4", foodRefId: "usda_peanut_butter", name: "Natural Peanut Butter", quantity: 1, unit: "tbsp", grams: 16 },
      ],
      updatedAt: nowIso,
    }),
    buildCalibratedRecipe({
      id: "rec_eggs_whites_scramble",
      householdId: kitchenId,
      name: "Egg White, Whole Egg & Spinach Scramble",
      category: "breakfast",
      cookingMethod: "saute",
      yieldType: "weight_g",
      yieldAmount: 275,
      yieldUtensilCount: 1,
      ingredients: [
        { id: "i1", foodRefId: "usda_whole_egg", name: "Whole Eggs", quantity: 2, unit: "large", grams: 110 },
        { id: "i2", foodRefId: "usda_egg_whites", name: "Liquid Egg Whites", quantity: 180, unit: "g", grams: 180 },
        { id: "i3", foodRefId: "usda_spinach_raw", name: "Baby Spinach", quantity: 40, unit: "g", grams: 40 },
      ],
      updatedAt: nowIso,
    }),
  ];

  return {
    packId: "global_lifter",
    title: "American & Global Gym Staples",
    description: "Whey isolate, grilled chicken & rice prep bowls, sirloin & sweet potato, 0% Greek yogurt, protein oats, and egg scrambles.",
    utensils,
    brands,
    recipes,
  };
}

export function buildLifterQuickCombos(state: {
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
}): LifterQuickCombo[] {
  const combos: LifterQuickCombo[] = [];

  const whey = state.brands.find((b) => b.id === "br_whey_isolate_std" || b.id === "br_plant_protein");
  const milk = state.brands.find((b) => b.id === "br_ultra_milk");
  if (whey) {
    const items: MealLogItem[] = [
      {
        id: "combo_item_whey",
        sourceType: "brand",
        sourceId: whey.id,
        name: `${whey.productName} (1.5 scoops)`,
        unit: "serving",
        confirmedQty: 1.5,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({ brand: whey, quantity: 1.5, unit: "serving" }),
      },
    ];
    if (milk) {
      items.push({
        id: "combo_item_milk",
        sourceType: "brand",
        sourceId: milk.id,
        name: `${milk.productName} (1 cup)`,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({ brand: milk, quantity: 1, unit: "serving" }),
      });
    }
    combos.push({
      id: "combo_post_lift_shake",
      packId: "global_lifter",
      title: "Post-Workout Whey Shake",
      subtitle: milk ? "1.5 scoops Isolate + 240ml Ultra-Filtered Milk" : "1.5 scoops Protein Isolate",
      defaultSlot: "post_workout",
      items,
      totalNutrients: aggregateMealNutrients(items),
    });
  }

  for (const recId of [
    "rec_chicken_rice_bowl",
    "rec_steak_sweet_potato",
    "rec_shawarma_plate",
    "rec_shakshuka_pita",
    "rec_salmon_quinoa_med",
    "rec_proats_bowl",
    "rec_tofu_jasmine_bowl",
  ]) {
    const recipe = state.recipes.find((r) => r.id === recId);
    if (!recipe) continue;
    const items: MealLogItem[] = [
      {
        id: `combo_${recipe.id}`,
        sourceType: "recipe",
        sourceId: recipe.id,
        name: recipe.name,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateRecipeServing({ recipe, quantity: 1, unit: "serving" }),
      },
    ];
    combos.push({
      id: `combo_card_${recipe.id}`,
      packId: recipe.id.includes("tofu")
        ? "plant_lifter"
        : recipe.id.includes("shawarma") ||
            recipe.id.includes("shakshuka") ||
            recipe.id.includes("salmon_quinoa")
          ? "mediterranean_kitchen"
          : "global_lifter",
      title: recipe.name,
      subtitle: "1 calibrated portion",
      defaultSlot: recipe.category === "breakfast" ? "breakfast" : "lunch",
      items,
      totalNutrients: aggregateMealNutrients(items),
    });
  }

  const yogurt = state.brands.find((b) => b.id === "br_greek_yogurt_0");
  if (yogurt) {
    const berries = findFoodReferenceById("usda_mixed_berries")!;
    const items: MealLogItem[] = [
      {
        id: "combo_yogurt",
        sourceType: "brand",
        sourceId: yogurt.id,
        name: `${yogurt.productName} (1 cup)`,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({ brand: yogurt, quantity: 1, unit: "serving" }),
      },
      {
        id: "combo_berries",
        sourceType: "reference",
        sourceId: berries.id,
        name: "Mixed Berries (100g)",
        unit: "g",
        confirmedQty: 100,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({ foodRef: berries, quantity: 100, unit: "g" }),
      },
    ];
    combos.push({
      id: "combo_cut_yogurt_bowl",
      packId: "global_lifter",
      title: "0% Greek Yogurt & Berry Bowl",
      subtitle: "225g 0% Greek Yogurt + 100g Berries",
      defaultSlot: "snack",
      items,
      totalNutrients: aggregateMealNutrients(items),
    });
  }

  return combos;
}

export function createCleanAppState(opts?: {
  userId?: string;
  kitchenId?: string;
  displayName?: string;
  packIds?: PantryPackId[];
  todayDateKey?: string;
}): CutBulkAppState {
  const userId = opts?.userId ?? CUTBULK_NAMESPACE.defaults.userId;
  const kitchenId = opts?.kitchenId ?? CUTBULK_NAMESPACE.defaults.kitchenId;
  const packIds: PantryPackId[] = opts?.packIds?.length
    ? opts.packIds
    : ["global_lifter", "mediterranean_kitchen"];
  const todayDateKey = opts?.todayDateKey ?? toLocalDateKey(new Date());

  const utensilMap = new Map<string, HouseholdUtensil>();
  const brandMap = new Map<string, HouseholdBrand>();
  const recipeMap = new Map<string, HouseholdRecipe>();

  for (const packId of packIds) {
    const bundle = getPantryPackBundle(packId, kitchenId);
    for (const u of bundle.utensils) utensilMap.set(u.id, u);
    for (const b of bundle.brands) brandMap.set(b.id, b);
    for (const r of bundle.recipes) recipeMap.set(r.id, r);
  }

  return {
    version: 1,
    profile: {
      userId,
      kitchenId,
      displayName: opts?.displayName ?? "Athlete",
      ageYears: 29,
      heightCm: 176,
      baselineWeightKg: 80,
      dailyActivityLevel: "lightly_active",
      sex: "unspecified",
      weightUnit: "kg",
      isHevyPro: false,
      activePantryPacks: packIds,
    },
    phaseConfig: {
      phaseType: "cut",
      onboardingCompleted: false,
      startWeightKg: 80,
      goalWeightKg: 70,
      targetDurationWeeks: 26,
      targetWeeklyRatePctBW: -0.5,
      plannedLiftDaysPerWeek: 4,
      sessionCapMinutes: 60,
      priorityMuscles: ["chest", "upper_back"],
      startedAtDateKey: todayDateKey,
      optInWorkoutShareCard: false,
    },
    scaleEntries: [],
    confirmedLowCalorieDateKeys: [],
    utensils: Array.from(utensilMap.values()),
    recipes: Array.from(recipeMap.values()),
    brands: Array.from(brandMap.values()),
    mealLogs: [],
    extraActivities: [],
    habits: [],
    hevyRoutines: [],
    hevyWorkouts: [],
    routineSnapshots: [],
  };
}

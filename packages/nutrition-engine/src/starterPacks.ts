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
        name: "700ml Blender Shaker",
        utensilType: "shaker",
        volumeMl: 700,
        defaultFillPct: 0.75,
        calibrationMode: "water_measured",
        visualSummary: "Matte black 700ml protein shaker with 100ml markings",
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
        name: "Crispy Air-Fried Tofu & Edamame Rice Bowl",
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
          { id: "i4", foodRefId: "usda_olive_oil", name: "Olive Oil Spray", quantity: 1, unit: "tsp", grams: 4.5 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_soya_chunk_masala",
        householdId: kitchenId,
        name: "High-Protein Soya Chunk Skillet",
        category: "protein_main",
        cookingMethod: "saute",
        yieldType: "weight_g",
        yieldAmount: 280,
        yieldUtensilCount: 1,
        ingredients: [
          { id: "i1", foodRefId: "ifct_soya_chunks_dry", name: "Dry Soya Chunks", quantity: 60, unit: "g", grams: 60 },
          { id: "i2", foodRefId: "ifct_tomato", name: "Tomato", quantity: 100, unit: "g", grams: 100 },
          { id: "i3", foodRefId: "ifct_onion", name: "Onion", quantity: 80, unit: "g", grams: 80 },
          { id: "i4", foodRefId: "usda_olive_oil", name: "Olive Oil", quantity: 1, unit: "tsp", grams: 4.5 },
        ],
        updatedAt: nowIso,
      }),
    ];

    return {
      packId,
      title: "Plant / Veg Lifter Pack",
      description: "Extra-firm tofu, tempeh, edamame, soya chunks, and pea-rice isolate bowls.",
      utensils,
      brands,
      recipes,
    };
  }

  if (packId === "indian_kitchen") {
    const utensils: HouseholdUtensil[] = [
      {
        id: "ut_steel_katori_200",
        householdId: kitchenId,
        name: "Standard Steel Katori (200ml)",
        utensilType: "katori",
        volumeMl: 200,
        defaultFillPct: 0.85,
        calibrationMode: "water_measured",
        visualSummary: "200ml stainless steel katori for dal and curries",
        createdAt: nowIso,
      },
      {
        id: "ut_curry_bowl_320",
        householdId: kitchenId,
        name: "Medium Curry Bowl (320ml)",
        utensilType: "bowl",
        volumeMl: 320,
        defaultFillPct: 0.8,
        calibrationMode: "water_measured",
        visualSummary: "320ml ceramic serving bowl",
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
        productName: "0% Plain Greek Yogurt",
        category: "dairy",
        servingLabel: "1 cup (200g)",
        servingGrams: 200,
        nutrientsPer100g: findFoodReferenceById("usda_greek_yogurt_0pct")!.nutrientsPer100g,
        updatedAt: nowIso,
      },
    ];

    const recipes: HouseholdRecipe[] = [
      buildCalibratedRecipe({
        id: "rec_home_toor_dal",
        householdId: kitchenId,
        name: "Home-Cooked Toor Dal Tadka",
        category: "dal",
        cookingMethod: "pressure_cook",
        yieldType: "volume_ml",
        yieldAmount: 600,
        defaultUtensilId: "ut_steel_katori_200",
        yieldUtensilCount: 3,
        ingredients: [
          { id: "i1", foodRefId: "ifct_toor_dal", name: "Toor Dal (Raw)", quantity: 120, unit: "g", grams: 120 },
          { id: "i2", foodRefId: "ifct_tomato", name: "Tomato", quantity: 80, unit: "g", grams: 80 },
          { id: "i3", foodRefId: "ifct_onion", name: "Onion", quantity: 60, unit: "g", grams: 60 },
          { id: "i4", foodRefId: "ifct_ghee", name: "Ghee Tadka", quantity: 1.5, unit: "tsp", grams: 7 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_paneer_bhurji_lean",
        householdId: kitchenId,
        name: "High-Protein Paneer Bhurji",
        category: "protein_main",
        cookingMethod: "saute",
        yieldType: "weight_g",
        yieldAmount: 260,
        yieldUtensilCount: 1,
        ingredients: [
          { id: "i1", foodRefId: "ifct_paneer", name: "Paneer", quantity: 150, unit: "g", grams: 150 },
          { id: "i2", foodRefId: "ifct_onion", name: "Onion", quantity: 70, unit: "g", grams: 70 },
          { id: "i3", foodRefId: "ifct_tomato", name: "Tomato", quantity: 70, unit: "g", grams: 70 },
          { id: "i4", foodRefId: "ifct_ghee", name: "Ghee", quantity: 1, unit: "tsp", grams: 4.7 },
        ],
        updatedAt: nowIso,
      }),
      buildCalibratedRecipe({
        id: "rec_whole_wheat_roti",
        householdId: kitchenId,
        name: "Whole-Wheat Tawa Phulka / Roti",
        category: "bread",
        cookingMethod: "tawa_roast",
        yieldType: "pieces",
        yieldAmount: 4,
        ingredients: [
          { id: "i1", foodRefId: "ifct_whole_wheat_atta", name: "Chakki Atta", quantity: 120, unit: "g", grams: 120 },
        ],
        updatedAt: nowIso,
      }),
    ];

    return {
      packId,
      title: "Indian Home Kitchen Pack",
      description: "IFCT-calibrated Toor Dal, Paneer Bhurji, Tawa Rotis, and calibrated steel katoris.",
      utensils,
      brands,
      recipes,
    };
  }

  // Default: global_lifter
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
      servingLabel: "1 tub / cup (225g)",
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
      name: "Grilled Chicken, Jasmine Rice & Broccoli Prep Bowl",
      category: "bowl",
      cookingMethod: "grill",
      yieldType: "weight_g",
      yieldAmount: 480,
      yieldUtensilCount: 1,
      defaultUtensilId: "ut_prep_box_750",
      cookedToday: true,
      ingredients: [
        { id: "i1", foodRefId: "usda_chicken_breast_cooked", name: "Grilled Chicken Breast", quantity: 175, unit: "g", grams: 175 },
        { id: "i2", foodRefId: "usda_jasmine_rice_cooked", name: "Cooked Jasmine Rice", quantity: 200, unit: "g", grams: 200 },
        { id: "i3", foodRefId: "usda_broccoli_steamed", name: "Steamed Broccoli", quantity: 100, unit: "g", grams: 100 },
        { id: "i4", foodRefId: "usda_olive_oil", name: "Extra-Virgin Olive Oil", quantity: 1, unit: "tsp", grams: 4.5 },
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
      name: "High-Protein Whole Egg + Egg White Scramble",
      category: "breakfast",
      cookingMethod: "saute",
      yieldType: "weight_g",
      yieldAmount: 275,
      yieldUtensilCount: 1,
      ingredients: [
        { id: "i1", foodRefId: "usda_whole_egg", name: "Whole Eggs", quantity: 2, unit: "large", grams: 110 },
        { id: "i2", foodRefId: "usda_egg_whites", name: "Liquid Egg Whites", quantity: 180, unit: "g", grams: 180 },
        { id: "i3", foodRefId: "ifct_palak", name: "Spinach", quantity: 40, unit: "g", grams: 40 },
      ],
      updatedAt: nowIso,
    }),
  ];

  return {
    packId: "global_lifter",
    title: "Global Lifter Staples",
    description: "Whey isolate, chicken/rice meal-prep bowls, 0% Greek yogurt, proats, and egg-white scrambles.",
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
      title: "Post-Lift Recovery Shake",
      subtitle: milk ? "1.5 scoops Isolate + 240ml Ultra-Filtered Milk" : "1.5 scoops Protein Isolate",
      defaultSlot: "post_workout",
      items,
      totalNutrients: aggregateMealNutrients(items),
    });
  }

  for (const recId of ["rec_chicken_rice_bowl", "rec_proats_bowl", "rec_tofu_jasmine_bowl", "rec_home_toor_dal"]) {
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
    if (recipe.id === "rec_home_toor_dal") {
      const riceRef = findFoodReferenceById("usda_jasmine_rice_cooked")!;
      items.push({
        id: "combo_dal_rice",
        sourceType: "reference",
        sourceId: riceRef.id,
        name: "Steamed Rice (180g)",
        unit: "g",
        confirmedQty: 180,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({ foodRef: riceRef, quantity: 180, unit: "g" }),
      });
    }
    combos.push({
      id: `combo_card_${recipe.id}`,
      packId: recipe.id.includes("tofu")
        ? "plant_lifter"
        : recipe.id.includes("dal")
          ? "indian_kitchen"
          : "global_lifter",
      title: recipe.name,
      subtitle: "1 calibrated lifter portion",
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
      title: "Cut Greek Yogurt & Berry Bowl",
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
  const packIds: PantryPackId[] = opts?.packIds?.length ? opts.packIds : ["global_lifter"];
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
      sex: "unspecified",
      weightUnit: "kg",
      isHevyPro: false,
      activePantryPacks: packIds,
    },
    phaseConfig: {
      phaseType: "cut",
      targetWeeklyRatePctBW: -0.6,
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
    habits: [],
    hevyWorkouts: [],
    hevyRoutines: [],
    routineSnapshots: [],
  };
}

import {
  addNutrients,
  round2,
  scaleNutrients,
  ZERO_NUTRIENTS,
  type CookingMethod,
  type FoodReferenceItem,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type MealLog,
  type MealLogItem,
  type NutrientProfile,
  type RecipeIngredient,
  type YieldType,
} from "@cutbulk/shared";
import { findFoodReferenceById } from "./foodDatabase";

export const COOKING_RETENTION_FACTORS: Record<
  CookingMethod,
  { vitaminC: number; potassium: number; iron: number }
> = {
  raw: { vitaminC: 1.0, potassium: 1.0, iron: 1.0 },
  grill: { vitaminC: 0.78, potassium: 0.94, iron: 0.98 },
  air_fry: { vitaminC: 0.8, potassium: 0.95, iron: 0.98 },
  bake: { vitaminC: 0.75, potassium: 0.95, iron: 0.98 },
  boil: { vitaminC: 0.65, potassium: 0.85, iron: 0.95 },
  pressure_cook: { vitaminC: 0.7, potassium: 0.92, iron: 0.98 },
  tawa_roast: { vitaminC: 0.8, potassium: 0.95, iron: 0.98 },
  saute: { vitaminC: 0.75, potassium: 0.94, iron: 0.98 },
  shallow_fry: { vitaminC: 0.7, potassium: 0.92, iron: 0.96 },
  deep_fry: { vitaminC: 0.65, potassium: 0.9, iron: 0.95 },
  ferment: { vitaminC: 0.95, potassium: 1.0, iron: 1.0 },
};

export const DEFAULT_COOKING_YIELD_FACTORS: Record<CookingMethod, number> = {
  raw: 1.0,
  grill: 0.76,
  air_fry: 0.78,
  bake: 0.85,
  boil: 2.5,
  pressure_cook: 2.4,
  tawa_roast: 0.85,
  saute: 0.78,
  shallow_fry: 0.8,
  deep_fry: 0.82,
  ferment: 1.0,
};

export function resolveIngredientGrams(
  quantity: number,
  unit: RecipeIngredient["unit"],
  foodRef?: FoodReferenceItem,
  brand?: HouseholdBrand,
  servingGramsOverride?: number
): number {
  if (unit === "g") return round2(quantity);
  if (unit === "ml") {
    const density = foodRef?.densityGPerMl ?? 1.0;
    return round2(quantity * density);
  }
  if (foodRef?.unitWeightsG[unit]) {
    return round2(quantity * foodRef.unitWeightsG[unit]);
  }
  if (brand && (unit === "piece" || unit === "scoop")) {
    return round2(quantity * brand.servingGrams);
  }
  if (servingGramsOverride && servingGramsOverride > 0 && (unit === "piece" || unit === "scoop")) {
    return round2(quantity * servingGramsOverride);
  }
  const genericWeights: Record<string, number> = {
    scoop: 30,
    cup: 180,
    tbsp: 14,
    tsp: 5,
    piece: 50,
    small: 70,
    medium: 100,
    large: 150,
  };
  return round2(quantity * (genericWeights[unit] ?? 100));
}

export function applyCookingRetention(
  nutrients: NutrientProfile,
  method: CookingMethod
): NutrientProfile {
  const factor = COOKING_RETENTION_FACTORS[method] ?? COOKING_RETENTION_FACTORS.raw;
  return {
    ...nutrients,
    vitaminCMg: round2(nutrients.vitaminCMg * factor.vitaminC),
    potassiumMg: round2(nutrients.potassiumMg * factor.potassium),
    ironMg: round2(nutrients.ironMg * factor.iron),
  };
}

export interface RecipeCalculationInput {
  ingredients: RecipeIngredient[];
  cookingMethod: CookingMethod;
  yieldType: YieldType;
  yieldAmount: number;
  brands?: HouseholdBrand[];
  extraFoodRefs?: FoodReferenceItem[];
}

export interface RecipeCalculationResult {
  totalBatchNutrients: NutrientProfile;
  nutrientsPerBaseUnit: NutrientProfile;
}

export function calculateRecipeNutrition(
  input: RecipeCalculationInput
): RecipeCalculationResult {
  let rawSum: NutrientProfile = { ...ZERO_NUTRIENTS };

  for (const ing of input.ingredients) {
    let per100g: NutrientProfile | undefined;

    if (ing.brandId && input.brands) {
      const brand = input.brands.find((b) => b.id === ing.brandId);
      if (brand) per100g = brand.nutrientsPer100g;
    }

    if (!per100g && ing.foodRefId) {
      const ref =
        input.extraFoodRefs?.find((f) => f.id === ing.foodRefId) ??
        findFoodReferenceById(ing.foodRefId);
      if (ref) per100g = ref.nutrientsPer100g;
    }

    if (!per100g && ing.nutrientsPer100g) {
      per100g = ing.nutrientsPer100g;
    }

    if (!per100g) continue;
    rawSum = addNutrients(rawSum, scaleNutrients(per100g, ing.grams / 100));
  }

  const totalBatchNutrients = applyCookingRetention(rawSum, input.cookingMethod);
  const safeYield = Math.max(input.yieldAmount, 0.001);
  const baseMultiplier = input.yieldType === "pieces" ? 1 / safeYield : 100 / safeYield;

  return {
    totalBatchNutrients,
    nutrientsPerBaseUnit: scaleNutrients(totalBatchNutrients, baseMultiplier),
  };
}

export function calculateRecipeServing(params: {
  recipe: HouseholdRecipe;
  quantity: number;
  unit: MealLogItem["unit"];
  utensil?: HouseholdUtensil;
  fillRatio?: number;
  applyModifier?: boolean;
}): NutrientProfile {
  const { recipe, quantity, unit, utensil, fillRatio = 1, applyModifier = false } = params;
  let served: NutrientProfile;

  if (recipe.yieldType === "volume_ml") {
    let volumeMl: number;
    if (unit === "utensil" && utensil) {
      volumeMl = utensil.volumeMl * quantity * fillRatio;
    } else if (unit === "cup") {
      volumeMl = quantity * 240;
    } else if (unit === "ml") {
      volumeMl = quantity;
    } else if (unit === "serving") {
      volumeMl = utensil ? utensil.volumeMl * quantity * fillRatio : quantity * 250;
    } else {
      volumeMl = quantity * 200;
    }
    served = scaleNutrients(recipe.nutrientsPerBaseUnit, volumeMl / 100);
  } else if (recipe.yieldType === "pieces") {
    served = scaleNutrients(recipe.nutrientsPerBaseUnit, quantity);
  } else {
    let grams: number;
    if (unit === "g") {
      grams = quantity;
    } else if (unit === "utensil" && utensil) {
      grams = utensil.volumeMl * 0.85 * quantity * fillRatio;
    } else if (unit === "cup") {
      grams = quantity * 160;
    } else if (unit === "serving") {
      grams = (recipe.yieldAmount / Math.max(1, recipe.yieldUtensilCount ?? 1)) * quantity;
    } else {
      grams = quantity * 100;
    }
    served = scaleNutrients(recipe.nutrientsPerBaseUnit, grams / 100);
  }

  if (applyModifier && recipe.quickModifierNutrients) {
    served = addNutrients(served, recipe.quickModifierNutrients);
  }
  return served;
}

export interface AtwaterValidationResult {
  effectiveCalories: number;
  atwaterKcal: number;
  hasMacroMismatch: boolean;
}

/**
 * Computes Atwater 4/4/9 macro calories, auto-fills blank calories, and flags >25% label mismatches.
 */
export function validateOrEstimateAtwaterCalories(params: {
  caloriesInput?: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}): AtwaterValidationResult {
  const p = Math.max(0, Number.isFinite(params.proteinG) ? params.proteinG : 0);
  const c = Math.max(0, Number.isFinite(params.carbsG) ? params.carbsG : 0);
  const f = Math.max(0, Number.isFinite(params.fatG) ? params.fatG : 0);
  const atwaterKcal = Math.round(4 * p + 4 * c + 9 * f);
  const rawCal =
    typeof params.caloriesInput === "number" &&
    Number.isFinite(params.caloriesInput) &&
    params.caloriesInput > 0
      ? Math.round(params.caloriesInput)
      : 0;

  if (rawCal === 0) {
    return {
      effectiveCalories: atwaterKcal,
      atwaterKcal,
      hasMacroMismatch: false,
    };
  }

  const hasMacroMismatch =
    atwaterKcal >= 40 &&
    Math.abs(rawCal - atwaterKcal) / Math.max(rawCal, atwaterKcal) > 0.25;

  return {
    effectiveCalories: rawCal,
    atwaterKcal,
    hasMacroMismatch,
  };
}

export function calculateBrandServing(params: {
  brand: HouseholdBrand;
  quantity: number;
  unit: MealLogItem["unit"];
  utensil?: HouseholdUtensil;
  fillRatio?: number;
}): NutrientProfile {
  const { brand, quantity, unit, utensil, fillRatio = 1 } = params;
  let grams: number;
  if (unit === "g") {
    grams = quantity;
  } else if (unit === "ml") {
    grams = quantity;
  } else if (unit === "utensil" && utensil) {
    const isScoopOrPowderSupplement =
      utensil.utensilType === "shaker" ||
      (brand.servingGrams <= 45 && brand.nutrientsPer100g.calories >= 320);
    if (isScoopOrPowderSupplement) {
      // Shakers and dry scoop supplements scale by scoop/serving mass (e.g. 30g whey), not 600ml liquid volume
      grams = quantity * brand.servingGrams;
    } else {
      grams = Math.round(utensil.volumeMl * 0.85 * quantity * fillRatio);
    }
  } else if (unit === "cup") {
    grams = quantity * 240;
  } else {
    // "serving", "scoop", or "piece"
    grams = quantity * brand.servingGrams;
  }
  return scaleNutrients(brand.nutrientsPer100g, grams / 100);
}

export function calculateReferenceServing(params: {
  foodRef: FoodReferenceItem;
  quantity: number;
  unit: MealLogItem["unit"];
  utensil?: HouseholdUtensil;
  fillRatio?: number;
}): NutrientProfile {
  const { foodRef, quantity, unit, utensil, fillRatio = 1 } = params;
  let grams: number;
  if (unit === "g") {
    grams = quantity;
  } else if (unit === "ml") {
    grams = quantity * (foodRef.densityGPerMl ?? 1.0);
  } else if (unit === "utensil" && utensil) {
    const isScoopSupplement =
      utensil.utensilType === "shaker" ||
      utensil.utensilType === "scoop" ||
      (Boolean(foodRef.unitWeightsG.scoop) && foodRef.nutrientsPer100g.calories >= 320);
    if (isScoopSupplement) {
      grams = quantity * (foodRef.unitWeightsG.scoop ?? 30);
    } else {
      grams = round2(
        utensil.volumeMl * (foodRef.densityGPerMl ?? 0.85) * quantity * fillRatio
      );
    }
  } else if (foodRef.unitWeightsG[unit]) {
    grams = quantity * foodRef.unitWeightsG[unit];
  } else if (unit === "scoop") {
    grams = quantity * (foodRef.unitWeightsG.scoop ?? 30);
  } else if (unit === "serving" || unit === "piece") {
    grams = quantity * (foodRef.unitWeightsG.piece ?? foodRef.unitWeightsG.medium ?? 100);
  } else if (unit === "cup") {
    grams = quantity * (foodRef.unitWeightsG.cup ?? 160);
  } else {
    grams = quantity * 100;
  }
  return scaleNutrients(foodRef.nutrientsPer100g, grams / 100);
}

export function aggregateMealNutrients(items: MealLogItem[]): NutrientProfile {
  return items.reduce<NutrientProfile>(
    (acc, item) => addNutrients(acc, item.nutrientsSnapshot),
    { ...ZERO_NUTRIENTS }
  );
}

export function aggregateDailyNutrients(meals: MealLog[]): NutrientProfile {
  return meals.reduce<NutrientProfile>(
    (acc, meal) => addNutrients(acc, meal.totalNutrients),
    { ...ZERO_NUTRIENTS }
  );
}

/**
 * Returns true ONLY when a recipe was explicitly marked Prepared Today for the active calendar dateKey,
 * automatically expiring stale pins on subsequent days.
 */
export function isRecipePreparedOnDate(
  recipe: Pick<HouseholdRecipe, "cookedToday" | "cookedTodayDate">,
  activeDateKey: string
): boolean {
  if (!recipe.cookedToday) return false;
  if (!recipe.cookedTodayDate) return false;
  return recipe.cookedTodayDate === activeDateKey;
}

/**
 * Returns true only when the user actually created/pinned a recipe or stocked a non-starter pantry food,
 * preventing seeded starter packs from auto-ticking the Day-1 setup checklist.
 */
export function hasUserStockedFoodOrMeal(
  recipes: readonly HouseholdRecipe[],
  brands: readonly HouseholdBrand[],
  activeDateKey: string,
  utensils?: readonly HouseholdUtensil[]
): boolean {
  const hasUserRecipe = recipes.some(
    (r) => !r.id.startsWith("rec_") || r.id.startsWith("rec_user_") || isRecipePreparedOnDate(r, activeDateKey)
  );
  const hasUserBrand = brands.some((b) => !b.id.startsWith("br_"));
  const hasUserUtensil = (utensils ?? []).some(
    (u) => !u.id.startsWith("ut_") || u.id.startsWith("ut_user_") || u.id.startsWith("ut_custom_")
  );
  return hasUserRecipe || hasUserBrand || hasUserUtensil;
}

export function buildCalibratedRecipe(params: {
  id: string;
  householdId: string;
  name: string;
  category: HouseholdRecipe["category"];
  cookingMethod: CookingMethod;
  ingredients: RecipeIngredient[];
  yieldType: YieldType;
  yieldAmount: number;
  defaultUtensilId?: string;
  yieldUtensilCount?: number;
  quickModifierLabel?: string;
  quickModifierNutrients?: NutrientProfile;
  cookedToday?: boolean;
  notes?: string;
  brands?: HouseholdBrand[];
  updatedAt?: string;
}): HouseholdRecipe {
  const calc = calculateRecipeNutrition({
    ingredients: params.ingredients,
    cookingMethod: params.cookingMethod,
    yieldType: params.yieldType,
    yieldAmount: params.yieldAmount,
    brands: params.brands,
  });

  const now = params.updatedAt ?? new Date().toISOString();
  return {
    id: params.id,
    householdId: params.householdId,
    name: params.name,
    category: params.category,
    cookingMethod: params.cookingMethod,
    ingredients: params.ingredients,
    yieldType: params.yieldType,
    yieldAmount: params.yieldAmount,
    defaultUtensilId: params.defaultUtensilId,
    yieldUtensilCount: params.yieldUtensilCount,
    totalBatchNutrients: calc.totalBatchNutrients,
    nutrientsPerBaseUnit: calc.nutrientsPerBaseUnit,
    quickModifierLabel: params.quickModifierLabel,
    quickModifierNutrients: params.quickModifierNutrients,
    cookedToday: params.cookedToday ?? false,
    cookedTodayDate: params.cookedToday ? now.slice(0, 10) : undefined,
    notes: params.notes,
    version: 1,
    updatedAt: now,
  };
}

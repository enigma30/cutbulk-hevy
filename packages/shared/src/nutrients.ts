import { z } from "zod";

export const KG_TO_LBS = 2.20462262185;

export const WeightUnitSchema = z.enum(["kg", "lbs"]);
export type WeightUnit = z.infer<typeof WeightUnitSchema>;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function kgToLbs(kg: number): number {
  return round2(kg * KG_TO_LBS);
}

export function lbsToKg(lbs: number): number {
  return round2(lbs / KG_TO_LBS);
}

export function formatWeight(weightKg: number, unit: WeightUnit = "kg", decimals = 1): string {
  const val = unit === "lbs" ? weightKg * KG_TO_LBS : weightKg;
  return `${val.toFixed(decimals)} ${unit}`;
}

/**
 * Formats a Date or ISO string into a local calendar YYYY-MM-DD key.
 * Prevents UTC midnight rollover bugs for evening meals and weigh-ins.
 */
export function toLocalDateKey(input: Date | string = new Date()): string {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return input;
  }
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, "0")}-${String(fallback.getDate()).padStart(2, "0")}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function daysBetweenDateKeys(startDateKey: string, endDateKey: string): number {
  const [sy, sm, sd] = startDateKey.split("-").map(Number);
  const [ey, em, ed] = endDateKey.split("-").map(Number);
  const startUtc = Date.UTC(sy, (sm || 1) - 1, sd || 1);
  const endUtc = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.round((endUtc - startUtc) / 86_400_000);
}

/**
 * Standardized 13-field nutrient profile covering primary macros + key lifter micronutrients.
 */
export const NutrientProfileSchema = z.object({
  calories: z.number().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbsG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),

  ironMg: z.number().nonnegative().default(0),
  calciumMg: z.number().nonnegative().default(0),
  vitaminB12Mcg: z.number().nonnegative().default(0),
  vitaminCMg: z.number().nonnegative().default(0),
  sodiumMg: z.number().nonnegative().default(0),
  potassiumMg: z.number().nonnegative().default(0),
  saturatedFatG: z.number().nonnegative().default(0),
  sugarG: z.number().nonnegative().default(0),
});
export type NutrientProfile = z.infer<typeof NutrientProfileSchema>;

export const ZERO_NUTRIENTS: NutrientProfile = {
  calories: 0,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
  fiberG: 0,
  ironMg: 0,
  calciumMg: 0,
  vitaminB12Mcg: 0,
  vitaminCMg: 0,
  sodiumMg: 0,
  potassiumMg: 0,
  saturatedFatG: 0,
  sugarG: 0,
};

export const DEFAULT_LIFTER_TARGETS: NutrientProfile = {
  calories: 2200,
  proteinG: 170,
  carbsG: 235,
  fatG: 64,
  fiberG: 32,
  ironMg: 18,
  calciumMg: 1000,
  vitaminB12Mcg: 2.4,
  vitaminCMg: 90,
  sodiumMg: 2300,
  potassiumMg: 3500,
  saturatedFatG: 20,
  sugarG: 36,
};

export function addNutrients(a: NutrientProfile, b: NutrientProfile): NutrientProfile {
  return {
    calories: round2(a.calories + b.calories),
    proteinG: round2(a.proteinG + b.proteinG),
    carbsG: round2(a.carbsG + b.carbsG),
    fatG: round2(a.fatG + b.fatG),
    fiberG: round2(a.fiberG + b.fiberG),
    ironMg: round2(a.ironMg + b.ironMg),
    calciumMg: round2(a.calciumMg + b.calciumMg),
    vitaminB12Mcg: round2(a.vitaminB12Mcg + b.vitaminB12Mcg),
    vitaminCMg: round2(a.vitaminCMg + b.vitaminCMg),
    sodiumMg: round2(a.sodiumMg + b.sodiumMg),
    potassiumMg: round2(a.potassiumMg + b.potassiumMg),
    saturatedFatG: round2(a.saturatedFatG + b.saturatedFatG),
    sugarG: round2(a.sugarG + b.sugarG),
  };
}

export function scaleNutrients(profile: NutrientProfile, factor: number): NutrientProfile {
  return {
    calories: round2(profile.calories * factor),
    proteinG: round2(profile.proteinG * factor),
    carbsG: round2(profile.carbsG * factor),
    fatG: round2(profile.fatG * factor),
    fiberG: round2(profile.fiberG * factor),
    ironMg: round2(profile.ironMg * factor),
    calciumMg: round2(profile.calciumMg * factor),
    vitaminB12Mcg: round2(profile.vitaminB12Mcg * factor),
    vitaminCMg: round2(profile.vitaminCMg * factor),
    sodiumMg: round2(profile.sodiumMg * factor),
    potassiumMg: round2(profile.potassiumMg * factor),
    saturatedFatG: round2(profile.saturatedFatG * factor),
    sugarG: round2(profile.sugarG * factor),
  };
}

// ---------------------------------------------------------------------------
// Reference Foods, Utensils, Recipes, Brands & Meal Logs
// ---------------------------------------------------------------------------

export const FoodSourceSchema = z.enum([
  "USDA_FDC",
  "EUROFIR_MED",
  "IFCT_2017",
  "INDB_2024",
  "OPEN_FOOD_FACTS",
  "USER_CUSTOM",
]);
export type FoodSource = z.infer<typeof FoodSourceSchema>;

export const FoodReferenceItemSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  category: z.enum([
    "protein",
    "dairy",
    "grain_flour",
    "legume_pulse",
    "dal_pulse",
    "vegetable",
    "fruit",
    "fat_oil",
    "bread_bakery",
    "spice_herb",
    "cooked_baseline",
    "other",
  ]),
  source: FoodSourceSchema,
  state: z.enum(["raw", "cooked", "packaged"]),
  nutrientsPer100g: NutrientProfileSchema,
  unitWeightsG: z.record(z.string(), z.number().positive()).default({}),
  densityGPerMl: z.number().positive().optional(),
});
export type FoodReferenceItem = z.infer<typeof FoodReferenceItemSchema>;

export const PantryPackIdSchema = z.preprocess(
  (val) => (val === "indian_kitchen" ? "mediterranean_kitchen" : val),
  z.enum(["global_lifter", "mediterranean_kitchen", "plant_lifter"])
);
export type PantryPackId = "global_lifter" | "mediterranean_kitchen" | "plant_lifter";

export const UtensilTypeSchema = z.preprocess(
  (val) => (val === "katori" ? "bowl" : val),
  z.enum([
    "shaker",
    "scoop",
    "meal_prep_box",
    "bowl",
    "plate",
    "cup",
    "glass",
    "skillet",
    "ladle",
  ])
);
export type UtensilType = z.infer<typeof UtensilTypeSchema>;

export const UtensilCalibrationPhotoSchema = z.object({
  id: z.string(),
  label: z.string(),
  volumeMl: z.number().positive(),
  fillRatio: z.number().min(0.05).max(1.2),
  photoDataUrl: z.string(),
});
export type UtensilCalibrationPhoto = z.infer<typeof UtensilCalibrationPhotoSchema>;

export const HouseholdUtensilSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  name: z.string(),
  utensilType: UtensilTypeSchema,
  volumeMl: z.number().positive(),
  defaultFillPct: z.number().min(0.1).max(1.5).default(0.85),
  calibrationMode: z.enum(["water_measured", "ai_estimated"]),
  visualSummary: z.string().default(""),
  photoDataUrl: z.string().optional(),
  calibrationPhotos: z.array(UtensilCalibrationPhotoSchema).optional(),
  createdAt: z.string(),
});
export type HouseholdUtensil = z.infer<typeof HouseholdUtensilSchema>;

export const CookingMethodSchema = z.enum([
  "raw",
  "grill",
  "air_fry",
  "bake",
  "boil",
  "pressure_cook",
  "tawa_roast",
  "saute",
  "shallow_fry",
  "deep_fry",
  "ferment",
]);
export type CookingMethod = z.infer<typeof CookingMethodSchema>;

export const IngredientUnitSchema = z.enum([
  "g",
  "ml",
  "scoop",
  "cup",
  "tbsp",
  "tsp",
  "piece",
  "small",
  "medium",
  "large",
]);
export type IngredientUnit = z.infer<typeof IngredientUnitSchema>;

export const RecipeIngredientSchema = z.object({
  id: z.string(),
  foodRefId: z.string().optional(),
  brandId: z.string().optional(),
  name: z.string(),
  quantity: z.number().positive(),
  unit: IngredientUnitSchema,
  grams: z.number().positive(),
  nutrientsPer100g: NutrientProfileSchema.optional(),
});
export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;

export const YieldTypeSchema = z.enum(["weight_g", "volume_ml", "pieces"]);
export type YieldType = z.infer<typeof YieldTypeSchema>;

export const HouseholdRecipeSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  name: z.string(),
  category: z.preprocess(
    (val) => (val === "dal" || val === "curry" || val === "sabzi" ? "stew" : val),
    z.enum([
      "protein_main",
      "bowl",
      "shake",
      "breakfast",
      "rice",
      "bread",
      "stew",
      "salad",
      "wrap",
      "side",
      "other",
    ])
  ),
  cookingMethod: CookingMethodSchema,
  ingredients: z.array(RecipeIngredientSchema),
  yieldType: YieldTypeSchema,
  yieldAmount: z.number().positive(),
  defaultUtensilId: z.string().optional(),
  yieldUtensilCount: z.number().positive().optional(),
  totalBatchNutrients: NutrientProfileSchema,
  nutrientsPerBaseUnit: NutrientProfileSchema,
  quickModifierLabel: z.string().optional(),
  quickModifierNutrients: NutrientProfileSchema.optional(),
  cookedToday: z.boolean().default(false),
  cookedTodayDate: z.string().optional(),
  photoDataUrl: z.string().optional(),
  notes: z.string().optional(),
  version: z.number().int().positive().default(1),
  updatedAt: z.string(),
});
export type HouseholdRecipe = z.infer<typeof HouseholdRecipeSchema>;

export const HouseholdBrandSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  brandName: z.string(),
  productName: z.string(),
  category: z.enum([
    "supplement",
    "protein",
    "dairy",
    "bread",
    "oil_ghee",
    "snack",
    "beverage",
    "other",
  ]),
  barcode: z.string().optional(),
  servingLabel: z.string(),
  servingGrams: z.number().positive(),
  nutrientsPer100g: NutrientProfileSchema,
  photoDataUrl: z.string().optional(),
  labelPhotoDataUrl: z.string().optional(),
  updatedAt: z.string(),
});
export type HouseholdBrand = z.infer<typeof HouseholdBrandSchema>;

export const MealSlotSchema = z.enum([
  "breakfast",
  "pre_workout",
  "post_workout",
  "lunch",
  "snack",
  "dinner",
]);
export type MealSlot = z.infer<typeof MealSlotSchema>;

export const ServingUnitSchema = z.enum([
  "serving",
  "g",
  "scoop",
  "utensil",
  "cup",
  "ml",
  "piece",
]);
export type ServingUnit = z.infer<typeof ServingUnitSchema>;

export const MealLogItemSchema = z.object({
  id: z.string(),
  sourceType: z.enum(["recipe", "brand", "reference"]),
  sourceId: z.string(),
  name: z.string(),
  utensilId: z.string().optional(),
  unit: ServingUnitSchema,
  fillRatio: z.number().min(0.05).max(1.5).optional(),
  aiEstimatedQty: z.number().positive().optional(),
  confirmedQty: z.number().positive(),
  modifierApplied: z.boolean().default(false),
  confidence: z.enum(["high", "medium", "low"]).default("high"),
  alternatives: z.array(z.string()).default([]),
  userEdited: z.boolean().default(false),
  nutrientsSnapshot: NutrientProfileSchema,
});
export type MealLogItem = z.infer<typeof MealLogItemSchema>;

export const MealLogSchema = z.object({
  id: z.string(),
  userId: z.string(),
  dateKey: z.string(),
  loggedAt: z.string(),
  mealSlot: MealSlotSchema,
  photoDataUrl: z.string().optional(),
  items: z.array(MealLogItemSchema),
  totalNutrients: NutrientProfileSchema,
  notes: z.string().optional(),
});
export type MealLog = z.infer<typeof MealLogSchema>;

export const UserDishHabitSchema = z.object({
  userId: z.string(),
  sourceType: z.enum(["recipe", "brand", "reference"]),
  sourceId: z.string(),
  dishName: z.string(),
  mealSlot: MealSlotSchema,
  emaQty: z.number().positive(),
  preferredUnit: ServingUnitSchema,
  preferredUtensilId: z.string().optional(),
  sampleCount: z.number().int().nonnegative(),
  visionBiasFactor: z.number().min(0.75).max(1.3).default(1.0),
  coOccurrences: z.record(z.string(), z.number().int().nonnegative()).default({}),
  updatedAt: z.string(),
});
export type UserDishHabit = z.infer<typeof UserDishHabitSchema>;

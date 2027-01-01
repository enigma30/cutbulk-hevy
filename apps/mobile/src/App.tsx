import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path, Polyline, Rect } from "react-native-svg";
import Storage from "expo-sqlite/kv-store";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  CURATED_HEVY_TEMPLATES_BY_ID,
} from "@cutbulk/hevy-client/catalog";
import {
  aggregateDailyNutrients,
  aggregateMealNutrients,
  buildCalibratedRecipe,
  calculateBrandServing,
  calculateRecipeNutrition,
  calculateRecipeServing,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
  getPantryPackBundle,
  resolveIngredientGrams,
  searchFoodReferences,
  validateOrEstimateAtwaterCalories,
} from "@cutbulk/nutrition-engine";
import {
  addDaysToDateKey,
  analyzeHevyWorkoutEnergy,
  buildWeeklyPlanDays,
  cmToFeetInches,
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  computeJourneyProgressView,
  estimateExtraActivityBurn,
  estimateRoutineDurationMinutes,
  evaluateJourneyCoachInsight,
  feetInchesToCm,
  getWeekdayKeyFromDateKey,
  recommendJourneyRoutine,
  resolvePlannedLiftWeekdays,
  WEEKDAY_KEYS,
  WEEKDAY_SHORT_LABELS,
  type SuggestedRoutineExerciseItem,
} from "@cutbulk/phase-engine";
import {
  daysBetweenDateKeys,
  formatWeight,
  kgToLbs,
  lbsToKg,
  round1,
  round2,
  scaleNutrients,
  toLocalDateKey,
  ZERO_NUTRIENTS,
  type ActivityIntensity,
  type BiologicalSex,
  type CookingMethod,
  type CutBulkAppState,
  type DailyActivityLevel,
  type ExtraActivityLog,
  type ExtraActivityType,
  type FoodReferenceItem,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyRoutine,
  type HevyWorkout,
  type HouseholdBrand,
  type HouseholdRecipe,
  type IngredientUnit,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type NutrientProfile,
  type PantryPackId,
  type RecipeIngredient,
  type RoutineConversionPlan,
  type ScaleEntry,
  type UserDishHabit,
  type WeekdayKey,
  type WeightUnit,
} from "@cutbulk/shared";

const PRODUCTION_WEB_ORIGIN = "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app";
const MOBILE_STATE_STORAGE_KEY = "cutbulk_hevy_mobile_clean_v5";
const MOBILE_THEME_STORAGE_KEY = "cutbulk_hevy_mobile_theme_v5";
const MOBILE_HEVY_AUTH_STORAGE_KEY = "cutbulk_hevy_mobile_token_v6";
const MOBILE_OB_DRAFT_STORAGE_KEY = "cutbulk_hevy_mobile_ob_draft_v1";

type EquipmentKind = "barbell" | "dumbbell" | "cable" | "machine" | "bodyweight";
type StarterPantryOption = "empty" | PantryPackId;

interface PersistedOnboardingDraft {
  obStep: 1 | 2 | 3;
  obPreset: "cut_10" | "bulk_5" | "maintain" | "custom";
  obCurrentWeight: string;
  obGoalWeight: string;
  obMonths: string;
  obAge: string;
  obHeightCm: string;
  obHeightFt: string;
  obHeightIn: string;
  obSex: BiologicalSex;
  obActivityLevel: DailyActivityLevel;
  obLiftWeekdays: WeekdayKey[];
  obSessionCap: 45 | 60 | 75;
  obStarterPantry: StarterPantryOption;
  unit: WeightUnit;
}

interface PersistedHevyMobileAuth {
  hevyToken?: string;
  hevyDevApiKey?: string;
  extraTemplates?: HevyExerciseTemplate[];
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
}

interface GenericFoodInventoryItem {
  id: string;
  name: string;
  brandName?: string;
  source: "usda_local" | "usda_fdc" | "open_food_facts";
  sourceBadge: "USDA" | "OpenFoodFacts";
  servingLabel: string;
  servingGrams: number;
  defaultUnit: "serving" | "g" | "scoop" | "cup" | "piece";
  barcode?: string;
  foodRefId?: string;
  nutrientsPer100g: NutrientProfile;
  nutrientsPerServing: NutrientProfile;
}

interface ParsedBrandDraft {
  brandName: string;
  productName: string;
  servingLabel: string;
  servingGrams: number;
  barcode?: string;
  nutrientsPer100g: NutrientProfile;
}

interface CompanionSuggestion {
  sourceType: "recipe" | "brand";
  sourceId: string;
  dishName: string;
  suggestedQty: number;
  unit: MealLogItem["unit"];
  reason: string;
  score: number;
}

const ACTIVITY_OPTIONS: Array<{ type: ExtraActivityType; label: string }> = [
  { type: "run", label: "Run" },
  { type: "walk", label: "Walk" },
  { type: "cycle", label: "Cycle" },
  { type: "swim", label: "Swim" },
  { type: "hiit", label: "HIIT" },
  { type: "sports", label: "Sports" },
];

const INTENSITY_OPTIONS: Array<{ key: ActivityIntensity; label: string }> = [
  { key: "easy", label: "Easy" },
  { key: "moderate", label: "Moderate" },
  { key: "vigorous", label: "Vigorous" },
];

const SEX_OPTIONS: Array<{ key: BiologicalSex; label: string }> = [
  { key: "male", label: "Male" },
  { key: "female", label: "Female" },
  { key: "unspecified", label: "Other" },
];

const DAILY_ACTIVITY_OPTIONS: Array<{ key: DailyActivityLevel; label: string }> = [
  { key: "sedentary", label: "Desk" },
  { key: "lightly_active", label: "Light" },
  { key: "moderately_active", label: "Active" },
  { key: "very_active", label: "Very Active" },
];

const MEAL_SLOT_OPTIONS: Array<{ key: MealSlot; label: string }> = [
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snack" },
];

const ALL_DISPLAY_SLOTS: Array<{ key: MealSlot; label: string }> = [
  { key: "breakfast", label: "Breakfast" },
  { key: "pre_workout", label: "Pre-Workout" },
  { key: "post_workout", label: "Post-Workout" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snack" },
];

const COOKING_METHOD_OPTIONS: Array<{ key: CookingMethod; label: string }> = [
  { key: "grill", label: "Grill" },
  { key: "air_fry", label: "Air Fry" },
  { key: "bake", label: "Bake" },
  { key: "boil", label: "Boil" },
  { key: "saute", label: "Saute" },
  { key: "raw", label: "Raw" },
];

const INGREDIENT_UNIT_OPTIONS: Array<{ key: IngredientUnit; label: string }> = [
  { key: "g", label: "g" },
  { key: "cup", label: "cup" },
  { key: "tbsp", label: "tbsp" },
  { key: "piece", label: "piece" },
  { key: "scoop", label: "scoop" },
];

const STARTER_PANTRY_OPTIONS: Array<{
  key: StarterPantryOption;
  label: string;
  subtitle: string;
}> = [
  {
    key: "global_lifter",
    label: "Global Staples",
    subtitle: "Whey, Greek yogurt, oats, chicken & rice bowls, turkey chili",
  },
  {
    key: "mediterranean_kitchen",
    label: "Mediterranean",
    subtitle: "Shakshuka, grilled chicken & herb rice, hummus, olive oil & feta",
  },
  {
    key: "plant_lifter",
    label: "Plant-Based",
    subtitle: "Tofu scramble, lentil bowls, plant protein isolate, edamame & oats",
  },
  {
    key: "empty",
    label: "Start Empty",
    subtitle: "Begin blank — search USDA & OpenFoodFacts or add your own meals",
  },
];

const WEEKDAY_SINGLE_LETTERS: Record<WeekdayKey, string> = {
  mon: "M",
  tue: "T",
  wed: "W",
  thu: "T",
  fri: "F",
  sat: "S",
  sun: "S",
};

// ---------------------------------------------------------------------------
// Generic Food Inventory Local Fallback & Serving Math
// ---------------------------------------------------------------------------

function mapFoodRefToInventoryItem(ref: FoodReferenceItem): GenericFoodInventoryItem {
  let defaultUnit: GenericFoodInventoryItem["defaultUnit"] = "serving";
  let servingGrams = 100;
  let servingLabel = "100g";

  if (ref.unitWeightsG.scoop) {
    defaultUnit = "scoop";
    servingGrams = ref.unitWeightsG.scoop;
    servingLabel = `1 scoop (${servingGrams}g)`;
  } else if (ref.unitWeightsG.piece) {
    defaultUnit = "piece";
    servingGrams = ref.unitWeightsG.piece;
    servingLabel = `1 piece (${servingGrams}g)`;
  } else if (ref.unitWeightsG.cup) {
    defaultUnit = "cup";
    servingGrams = ref.unitWeightsG.cup;
    servingLabel = `1 cup (${servingGrams}g)`;
  } else if (ref.unitWeightsG.medium) {
    defaultUnit = "piece";
    servingGrams = ref.unitWeightsG.medium;
    servingLabel = `1 medium (${servingGrams}g)`;
  }

  const nutrientsPerServing =
    defaultUnit === "serving"
      ? scaleNutrients(ref.nutrientsPer100g, servingGrams / 100)
      : calculateReferenceServing({ foodRef: ref, quantity: 1, unit: defaultUnit });

  return {
    id: `ref:${ref.id}`,
    name: ref.name,
    source: "usda_local",
    sourceBadge: "USDA",
    servingLabel,
    servingGrams,
    defaultUnit,
    foodRefId: ref.id,
    nutrientsPer100g: ref.nutrientsPer100g,
    nutrientsPerServing,
  };
}

function searchGenericFoodInventoryLocal(query: string, limit = 12): GenericFoodInventoryItem[] {
  const clean = query.replace(/\s+/g, " ").trim();
  if (clean.length < 2) {
    return FOOD_REFERENCE_DB.slice(0, Math.min(limit, 10)).map(mapFoodRefToInventoryItem);
  }
  return searchFoodReferences(clean).slice(0, limit).map(mapFoodRefToInventoryItem);
}

function calculateGenericInventoryItemServing(
  item: GenericFoodInventoryItem,
  quantity: number,
  unit: MealLogItem["unit"]
): NutrientProfile {
  const safeQty = Math.max(0.05, Number.isFinite(quantity) ? quantity : 1);
  if (item.foodRefId) {
    const localRef = FOOD_REFERENCE_DB.find((f) => f.id === item.foodRefId);
    if (localRef) {
      return calculateReferenceServing({ foodRef: localRef, quantity: safeQty, unit });
    }
  }
  let grams = safeQty * item.servingGrams;
  if (unit === "g" || unit === "ml") {
    grams = safeQty;
  } else if (unit === "cup") {
    grams = item.defaultUnit === "cup" ? safeQty * item.servingGrams : safeQty * 180;
  } else if (unit === "scoop") {
    grams = item.defaultUnit === "scoop" ? safeQty * item.servingGrams : safeQty * 30;
  }
  return scaleNutrients(item.nutrientsPer100g, grams / 100);
}

// ---------------------------------------------------------------------------
// Deterministic Habit, Companion Suggestions & Quick Food Shortcuts Engine
// ---------------------------------------------------------------------------

interface RecentFoodShortcut {
  key: string;
  sourceType: MealLogItem["sourceType"];
  sourceId: string;
  name: string;
  lastItem: MealLogItem;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  isFavorite: boolean;
  frequency: number;
  lastLoggedAt: string;
}

function makeFoodKey(sourceType: MealLogItem["sourceType"], sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

function updateHabitsFromMeal(
  existingHabits: UserDishHabit[],
  meal: MealLog
): UserDishHabit[] {
  const EMA_ALPHA = 0.35;
  const habitMap = new Map<string, UserDishHabit>();
  for (const h of existingHabits) {
    habitMap.set(`${h.userId}|${h.mealSlot}|${makeFoodKey(h.sourceType, h.sourceId)}`, {
      ...h,
      coOccurrences: { ...h.coOccurrences },
    });
  }
  const now = new Date().toISOString();

  for (const item of meal.items) {
    const key = `${meal.userId}|${meal.mealSlot}|${makeFoodKey(item.sourceType, item.sourceId)}`;
    const prev = habitMap.get(key);
    const nextCoOccurrences: Record<string, number> = { ...(prev?.coOccurrences ?? {}) };
    for (const companion of meal.items) {
      if (companion.sourceId === item.sourceId && companion.sourceType === item.sourceType) {
        continue;
      }
      const cKey = makeFoodKey(companion.sourceType, companion.sourceId);
      nextCoOccurrences[cKey] = (nextCoOccurrences[cKey] ?? 0) + 1;
    }

    const cleanUnit: MealLogItem["unit"] =
      item.unit === "utensil" ? "serving" : item.unit;

    if (prev) {
      habitMap.set(key, {
        ...prev,
        dishName: item.name,
        emaQty: round2(prev.emaQty * (1 - EMA_ALPHA) + item.confirmedQty * EMA_ALPHA),
        preferredUnit: cleanUnit,
        preferredUtensilId: undefined,
        sampleCount: prev.sampleCount + 1,
        coOccurrences: nextCoOccurrences,
        updatedAt: now,
      });
    } else {
      habitMap.set(key, {
        userId: meal.userId,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        dishName: item.name,
        mealSlot: meal.mealSlot,
        emaQty: round2(item.confirmedQty),
        preferredUnit: cleanUnit,
        sampleCount: 1,
        visionBiasFactor: 1.0,
        coOccurrences: nextCoOccurrences,
        updatedAt: now,
      });
    }
  }
  return Array.from(habitMap.values());
}

function getCompanionSuggestions(params: {
  userId: string;
  mealSlot: MealSlot;
  currentItems: Array<{ sourceType: MealLogItem["sourceType"]; sourceId: string }>;
  habits: UserDishHabit[];
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
  limit?: number;
}): CompanionSuggestion[] {
  const { userId, mealSlot, currentItems, habits, recipes, brands, limit = 3 } = params;
  const presentKeys = new Set(currentItems.map((i) => makeFoodKey(i.sourceType, i.sourceId)));
  const scoreMap = new Map<string, { score: number; anchorDish: string }>();

  for (const item of currentItems) {
    const habit = habits.find(
      (h) =>
        h.userId === userId &&
        h.mealSlot === mealSlot &&
        h.sourceType === item.sourceType &&
        h.sourceId === item.sourceId
    );
    if (!habit) continue;

    for (const [coKey, count] of Object.entries(habit.coOccurrences)) {
      if (presentKeys.has(coKey)) continue;
      const existing = scoreMap.get(coKey);
      const addedScore = count / Math.max(habit.sampleCount, 1);
      if (!existing || existing.score < addedScore) {
        scoreMap.set(coKey, {
          score: (existing?.score ?? 0) + addedScore,
          anchorDish: habit.dishName,
        });
      }
    }
  }

  const suggestions: CompanionSuggestion[] = [];
  for (const [coKey, info] of scoreMap.entries()) {
    const [sourceType, sourceId] = coKey.split(":") as ["recipe" | "brand", string];
    const targetHabit = habits.find(
      (h) =>
        h.userId === userId &&
        h.mealSlot === mealSlot &&
        h.sourceType === sourceType &&
        h.sourceId === sourceId
    );
    const prefUnit: MealLogItem["unit"] =
      targetHabit?.preferredUnit && targetHabit.preferredUnit !== "utensil"
        ? targetHabit.preferredUnit
        : "serving";

    if (sourceType === "recipe") {
      const recipe = recipes.find((r) => r.id === sourceId);
      if (!recipe) continue;
      suggestions.push({
        sourceType: "recipe",
        sourceId: recipe.id,
        dishName: recipe.name,
        suggestedQty: targetHabit?.emaQty ?? 1,
        unit: prefUnit,
        reason: `Often paired with ${info.anchorDish}`,
        score: info.score + (recipe.cookedToday ? 0.5 : 0),
      });
    } else if (sourceType === "brand") {
      const brand = brands.find((b) => b.id === sourceId);
      if (!brand) continue;
      suggestions.push({
        sourceType: "brand",
        sourceId: brand.id,
        dishName: brand.productName,
        suggestedQty: targetHabit?.emaQty ?? 1,
        unit: prefUnit,
        reason: `Often paired with ${info.anchorDish}`,
        score: info.score,
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score).slice(0, limit);
}

function buildQuickFoodShortcuts(params: {
  mealLogs: MealLog[];
  habits?: UserDishHabit[];
  favoriteFoodKeys?: string[];
  recipes?: HouseholdRecipe[];
  brands?: HouseholdBrand[];
  mealSlot?: MealSlot;
  limit?: number;
}): RecentFoodShortcut[] {
  const {
    mealLogs,
    habits = [],
    favoriteFoodKeys = [],
    recipes = [],
    brands = [],
    mealSlot,
    limit = 10,
  } = params;
  const favSet = new Set(favoriteFoodKeys);
  const byKey = new Map<string, RecentFoodShortcut>();
  const sortedMeals = [...mealLogs].sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

  for (const meal of sortedMeals) {
    for (const item of meal.items) {
      const key = makeFoodKey(item.sourceType, item.sourceId);
      const existing = byKey.get(key);
      const slotBonus = mealSlot && meal.mealSlot === mealSlot ? 1.5 : 1;
      if (!existing) {
        const habitCount = habits
          .filter((h) => h.sourceType === item.sourceType && h.sourceId === item.sourceId)
          .reduce((s, h) => s + h.sampleCount, 0);
        const sanitizedItem: MealLogItem = {
          ...item,
          utensilId: undefined,
          unit: item.unit === "utensil" ? "serving" : item.unit,
        };
        byKey.set(key, {
          key,
          sourceType: item.sourceType,
          sourceId: item.sourceId,
          name: item.name.replace(/\s*\([^)]*\)\s*$/, ""),
          lastItem: sanitizedItem,
          calories: Math.round(item.nutrientsSnapshot.calories),
          proteinG: Math.round(item.nutrientsSnapshot.proteinG),
          carbsG: Math.round(item.nutrientsSnapshot.carbsG),
          fatG: Math.round(item.nutrientsSnapshot.fatG),
          isFavorite: favSet.has(key),
          frequency: Math.max(1, habitCount) * slotBonus,
          lastLoggedAt: meal.loggedAt,
        });
      } else {
        existing.frequency += slotBonus;
      }
    }
  }

  for (const favKey of favoriteFoodKeys) {
    if (byKey.has(favKey)) continue;
    const [srcType, srcId] = favKey.split(":") as [MealLogItem["sourceType"], string];
    if (srcType === "recipe") {
      const r = recipes.find((x) => x.id === srcId);
      if (!r) continue;
      const snap = calculateRecipeServing({ recipe: r, quantity: 1, unit: "serving" });
      const item: MealLogItem = {
        id: `fav_${r.id}`,
        sourceType: "recipe",
        sourceId: r.id,
        name: `${r.name} (1 serving)`,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: snap,
      };
      byKey.set(favKey, {
        key: favKey,
        sourceType: "recipe",
        sourceId: r.id,
        name: r.name,
        lastItem: item,
        calories: Math.round(snap.calories),
        proteinG: Math.round(snap.proteinG),
        carbsG: Math.round(snap.carbsG),
        fatG: Math.round(snap.fatG),
        isFavorite: true,
        frequency: 1,
        lastLoggedAt: r.updatedAt,
      });
    } else if (srcType === "brand") {
      const b = brands.find((x) => x.id === srcId);
      if (!b) continue;
      const snap = calculateBrandServing({ brand: b, quantity: 1, unit: "serving" });
      const item: MealLogItem = {
        id: `fav_${b.id}`,
        sourceType: "brand",
        sourceId: b.id,
        name: `${b.productName} (${b.servingLabel})`,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: snap,
      };
      byKey.set(favKey, {
        key: favKey,
        sourceType: "brand",
        sourceId: b.id,
        name: b.productName,
        lastItem: item,
        calories: Math.round(snap.calories),
        proteinG: Math.round(snap.proteinG),
        carbsG: Math.round(snap.carbsG),
        fatG: Math.round(snap.fatG),
        isFavorite: true,
        frequency: 1,
        lastLoggedAt: b.updatedAt,
      });
    } else if (srcType === "reference") {
      const ref = findFoodReferenceById(srcId);
      if (!ref) continue;
      const inv = mapFoodRefToInventoryItem(ref);
      const item: MealLogItem = {
        id: `fav_${ref.id}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: `${ref.name} (${inv.servingLabel})`,
        unit: inv.defaultUnit,
        confirmedQty: inv.defaultUnit === "g" ? inv.servingGrams : 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: inv.nutrientsPerServing,
      };
      byKey.set(favKey, {
        key: favKey,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        lastItem: item,
        calories: Math.round(inv.nutrientsPerServing.calories),
        proteinG: Math.round(inv.nutrientsPerServing.proteinG),
        carbsG: Math.round(inv.nutrientsPerServing.carbsG),
        fatG: Math.round(inv.nutrientsPerServing.fatG),
        isFavorite: true,
        frequency: 1,
        lastLoggedAt: "",
      });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      if (Math.abs(b.frequency - a.frequency) >= 1.2) return b.frequency - a.frequency;
      return b.lastLoggedAt.localeCompare(a.lastLoggedAt);
    })
    .slice(0, limit);
}

function getYesterdayRepeatCandidates(params: {
  mealLogs: MealLog[];
  activeDateKey: string;
  yesterdayDateKey: string;
  mealSlot?: MealSlot;
}): MealLog[] {
  const { mealLogs, activeDateKey, yesterdayDateKey, mealSlot } = params;
  const activeSignatures = new Set(
    mealLogs
      .filter((m) => m.dateKey === activeDateKey)
      .map(
        (m) =>
          `${m.mealSlot}|${m.items
            .map((i) => `${i.sourceType}:${i.sourceId}:${Math.round(i.nutrientsSnapshot.calories)}`)
            .join(",")}`
      )
  );
  return mealLogs.filter((m) => {
    if (m.dateKey !== yesterdayDateKey) return false;
    if (mealSlot && m.mealSlot !== mealSlot) return false;
    const sig = `${m.mealSlot}|${m.items
      .map((i) => `${i.sourceType}:${i.sourceId}:${Math.round(i.nutrientsSnapshot.calories)}`)
      .join(",")}`;
    return !activeSignatures.has(sig);
  });
}

// ---------------------------------------------------------------------------
// Deterministic $0 On-Device Smart Meal Text Parser & Free-Form Draft Editor
// ---------------------------------------------------------------------------

const LIFTER_SYNONYMS: Record<string, string[]> = {
  whey: ["whey", "isolate", "shake", "scoop", "scoops", "protein"],
  chicken: ["chicken", "breast", "grilled chicken", "shawarma"],
  turkey: ["turkey", "ground turkey", "chili"],
  beef: ["beef", "steak", "sirloin", "mince", "burger"],
  salmon: ["salmon", "tuna", "fish"],
  eggs: ["egg", "eggs", "whites", "scramble", "omelette", "shakshuka", "poached"],
  yogurt: ["yogurt", "yoghurt", "greek", "skyr", "labneh", "feta", "cottage"],
  tofu: ["tofu", "tempeh", "edamame", "soy"],
  legumes: ["hummus", "chickpea", "chickpeas", "lentil", "lentils", "tahini", "beans"],
  oats: ["oats", "oatmeal", "proats", "porridge"],
  rice: ["rice", "jasmine", "herb rice", "brown rice", "quinoa", "pasta"],
  bread: ["bread", "sourdough", "toast", "pita", "tortilla", "wrap"],
  fruit: ["banana", "berries", "blueberries"],
};

const PREP_STOP_WORDS = new Set([
  "cooked",
  "raw",
  "fresh",
  "ripe",
  "boiled",
  "steamed",
  "grilled",
  "baked",
  "plain",
]);

const COMBO_RECIPE_HINTS =
  /\b(bowl|shake|combo|plate|skillet|stew|chili|shakshuka|shawarma|sandwich|wrap|proats)\b/i;

function tokenizeFoodHint(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s./-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function parseSegmentQtyAndUnit(segment: string): {
  qty?: number;
  unit?: MealLogItem["unit"];
} {
  const gramMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|grams?)\b/i);
  if (gramMatch) return { qty: Number(gramMatch[1]), unit: "g" };

  const mlMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:ml)\b/i);
  if (mlMatch) return { qty: Number(mlMatch[1]), unit: "ml" };

  const scoopMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:scoops?)\b/i);
  if (scoopMatch) return { qty: Number(scoopMatch[1]), unit: "scoop" };

  const cupMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:cups?)\b/i);
  if (cupMatch) return { qty: Number(cupMatch[1]), unit: "cup" };

  const servingMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:servings?)\b/i);
  if (servingMatch) return { qty: Number(servingMatch[1]), unit: "serving" };

  const pieceMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:pieces?|slices?|eggs?|pitas?|wraps?|fillets?)\b/i);
  if (pieceMatch) return { qty: Number(pieceMatch[1]), unit: "piece" };

  const countMatch = segment.match(/\b(\d+(?:\.\d+)?)\s*(?:x\b)?/i);
  if (countMatch) {
    const n = Number(countMatch[1]);
    if (Number.isFinite(n) && n > 0 && n <= 16) {
      return { qty: n };
    }
  }
  return {};
}

function stripQtyUnitAndPrep(segment: string): string {
  return segment
    .replace(
      /\b\d+(?:\.\d+)?\s*(?:g|gm|grams?|ml|scoops?|cups?|pieces?|slices?|servings?|bowls?|x)\b/gi,
      " "
    )
    .replace(/\b\d+(?:\.\d+)?\b/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !PREP_STOP_WORDS.has(w.toLowerCase()))
    .join(" ")
    .trim();
}

function scoreFoodNameMatch(
  segment: string,
  candidateName: string,
  boost = 0,
  isMultiIngredientRecipe = false
): number {
  const segLower = segment.toLowerCase();
  const candLower = candidateName.toLowerCase();
  let score = 0;

  if (segLower.includes(candLower)) score += 18;
  const candTokens = tokenizeFoodHint(candLower).filter(
    (t) => t.length >= 3 && !PREP_STOP_WORDS.has(t)
  );
  const segTokens = new Set(tokenizeFoodHint(segLower));

  let matchedCandTokens = 0;
  for (const tok of candTokens) {
    if (segTokens.has(tok)) {
      matchedCandTokens += 1;
      score += 4;
    }
  }

  if (
    isMultiIngredientRecipe &&
    !segLower.includes(candLower) &&
    candTokens.length >= 3 &&
    matchedCandTokens < Math.min(2, Math.ceil(candTokens.length * 0.5))
  ) {
    return 0;
  }

  for (const group of Object.values(LIFTER_SYNONYMS)) {
    const inSeg = group.some((w) => segTokens.has(w) || segLower.includes(w));
    const inCand = group.some((w) => candLower.includes(w));
    if (inSeg && inCand) score += 5;
  }

  return score > 0 ? score + boost : 0;
}

function analyzeMealOfflineSmart(input: {
  userHint: string;
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
}): { items: MealLogItem[]; totalNutrients: NutrientProfile } {
  const rawHint = input.userHint.trim();
  const segments = rawHint
    ? rawHint
        .split(/[,+&;\n]+|\band\b|\bwith\b/i)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const items: MealLogItem[] = [];
  const usedKeys = new Set<string>();

  for (const seg of segments) {
    const { qty, unit } = parseSegmentQtyAndUnit(seg);

    let bestRecipe: { r: HouseholdRecipe; score: number } | undefined;
    for (const r of input.recipes) {
      const s = scoreFoodNameMatch(
        seg,
        r.name,
        r.cookedToday ? 2 : 0,
        r.ingredients.length >= 2
      );
      if (s > 0 && (!bestRecipe || s > bestRecipe.score)) {
        bestRecipe = { r, score: s };
      }
    }

    let bestBrand: { b: HouseholdBrand; score: number } | undefined;
    for (const b of input.brands) {
      const s = scoreFoodNameMatch(seg, `${b.brandName} ${b.productName}`);
      if (s > 0 && (!bestBrand || s > bestBrand.score)) {
        bestBrand = { b, score: s };
      }
    }

    const coreQuery = stripQtyUnitAndPrep(seg);
    const matchingRefs = coreQuery ? searchFoodReferences(coreQuery) : [];
    const wantsComboRecipe = COMBO_RECIPE_HINTS.test(seg);

    if (
      matchingRefs.length > 0 &&
      !wantsComboRecipe &&
      (unit === "g" || (!bestBrand && (!bestRecipe || bestRecipe.r.ingredients.length >= 2)))
    ) {
      const ref = matchingRefs[0]!;
      const key = `reference:${ref.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit ??
        (ref.unitWeightsG.scoop ? "scoop" : ref.unitWeightsG.piece ? "piece" : "cup");
      const q = round2(qty ?? (effUnit === "g" ? 100 : 1));
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        unit: effUnit,
        aiEstimatedQty: q,
        confirmedQty: q,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: ref,
          quantity: q,
          unit: effUnit,
        }),
      });
      continue;
    }

    if (bestBrand && (!bestRecipe || bestBrand.score > bestRecipe.score)) {
      const b = bestBrand.b;
      const key = `brand:${b.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit === "g" || unit === "ml" ? unit : "serving";
      const effQty = round2(qty ?? 1);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "brand",
        sourceId: b.id,
        name: b.productName,
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({
          brand: b,
          quantity: effQty,
          unit: effUnit,
        }),
      });
      continue;
    }

    if (bestRecipe && bestRecipe.score >= 5) {
      const r = bestRecipe.r;
      const key = `recipe:${r.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] = unit === "g" ? "g" : "serving";
      const effQty = round2(qty ?? 1);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "recipe",
        sourceId: r.id,
        name: r.name,
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateRecipeServing({
          recipe: r,
          quantity: effQty,
          unit: effUnit,
        }),
      });
      continue;
    }

    let bestRef = matchingRefs[0];
    if (!bestRef) {
      let bestRefScore = 0;
      for (const f of FOOD_REFERENCE_DB) {
        const s = scoreFoodNameMatch(seg, `${f.name} ${f.aliases.join(" ")}`);
        if (s > bestRefScore) {
          bestRefScore = s;
          bestRef = f;
        }
      }
    }
    if (bestRef) {
      const key = `reference:${bestRef.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit ??
        (bestRef.unitWeightsG.scoop
          ? "scoop"
          : bestRef.unitWeightsG.piece
            ? "piece"
            : "cup");
      const effQty = round2(qty ?? 1);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "reference",
        sourceId: bestRef.id,
        name: bestRef.name,
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: bestRef,
          quantity: effQty,
          unit: effUnit,
        }),
      });
    }
  }

  return {
    items,
    totalNutrients: aggregateMealNutrients(items),
  };
}

function applyFreeFormCorrectionToDraft(
  currentItems: MealLogItem[],
  correctionText: string,
  context: { recipes: HouseholdRecipe[]; brands: HouseholdBrand[] }
): { items: MealLogItem[]; totalNutrients: NutrientProfile; summary: string } {
  const text = correctionText.trim();
  if (!text) {
    return {
      items: currentItems,
      totalNutrients: aggregateMealNutrients(currentItems),
      summary: "",
    };
  }

  if (currentItems.length === 0) {
    const fresh = analyzeMealOfflineSmart({
      userHint: text,
      recipes: context.recipes,
      brands: context.brands,
    });
    return {
      items: fresh.items,
      totalNutrients: fresh.totalNutrients,
      summary:
        fresh.items.length > 0
          ? `Added ${fresh.items.length} item${fresh.items.length === 1 ? "" : "s"}`
          : "No matching food found",
    };
  }

  const segments = text
    .split(/[,+&;\n]+|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  let updated = currentItems.map((i) => ({ ...i }));
  const notes: string[] = [];

  for (const seg of segments) {
    const isRemoval = /^\s*(?:no|remove|delete|drop|without)\b/i.test(seg);
    const cleanedSeg = seg
      .replace(/^\s*(?:no|remove|delete|drop|without|add|plus)\b\s*/i, "")
      .trim();
    const { qty, unit } = parseSegmentQtyAndUnit(cleanedSeg);

    let matchedDraftIdx = -1;
    let bestDraftScore = 0;
    updated.forEach((it, idx) => {
      const s = scoreFoodNameMatch(cleanedSeg, it.name);
      if (s > bestDraftScore) {
        bestDraftScore = s;
        matchedDraftIdx = idx;
      }
    });

    if (isRemoval) {
      if (matchedDraftIdx >= 0) {
        const removed = updated[matchedDraftIdx]!;
        updated = updated.filter((_, idx) => idx !== matchedDraftIdx);
        notes.push(`Removed ${removed.name}`);
      }
      continue;
    }

    const isExplicitAdd = /^\s*(?:add|plus)\b/i.test(seg);
    if (!isExplicitAdd && (matchedDraftIdx >= 0 || (updated.length === 1 && qty !== undefined))) {
      const targetIdx = matchedDraftIdx >= 0 ? matchedDraftIdx : 0;
      const item = { ...updated[targetIdx]! };
      const prevQty = Math.max(0.01, item.confirmedQty);
      const prevUnit = item.unit;
      const nextUnit = unit ?? item.unit;
      const nextQty = round2(qty ?? item.confirmedQty);

      item.unit = nextUnit;
      item.confirmedQty = nextQty;
      item.userEdited = true;

      if (item.sourceType === "recipe") {
        const recipe = context.recipes.find((r) => r.id === item.sourceId);
        if (recipe) {
          item.nutrientsSnapshot = calculateRecipeServing({
            recipe,
            quantity: nextQty,
            unit: nextUnit,
          });
        }
      } else if (item.sourceType === "brand") {
        const brand = context.brands.find((b) => b.id === item.sourceId);
        if (brand) {
          item.nutrientsSnapshot = calculateBrandServing({
            brand,
            quantity: nextQty,
            unit: nextUnit,
          });
        } else if (nextUnit === prevUnit) {
          item.nutrientsSnapshot = scaleNutrients(item.nutrientsSnapshot, nextQty / prevQty);
        }
      } else {
        const ref = findFoodReferenceById(item.sourceId);
        if (ref) {
          item.nutrientsSnapshot = calculateReferenceServing({
            foodRef: ref,
            quantity: nextQty,
            unit: nextUnit,
          });
        } else if (nextUnit === prevUnit) {
          item.nutrientsSnapshot = scaleNutrients(item.nutrientsSnapshot, nextQty / prevQty);
        }
      }

      updated[targetIdx] = item;
      notes.push(`Updated ${item.name}`);
      continue;
    }

    const parsedNew = analyzeMealOfflineSmart({
      userHint: cleanedSeg,
      recipes: context.recipes,
      brands: context.brands,
    });
    for (const newItem of parsedNew.items) {
      const existingIdx = updated.findIndex(
        (it) => it.sourceType === newItem.sourceType && it.sourceId === newItem.sourceId
      );
      if (existingIdx >= 0) {
        updated[existingIdx] = { ...newItem, id: updated[existingIdx]!.id, userEdited: true };
        notes.push(`Updated ${newItem.name}`);
      } else {
        updated.push({ ...newItem, userEdited: true });
        notes.push(`Added ${newItem.name}`);
      }
    }
  }

  return {
    items: updated,
    totalNutrients: aggregateMealNutrients(updated),
    summary: notes.length > 0 ? notes.join(" · ") : "No matching item found",
  };
}

// ---------------------------------------------------------------------------
// Helpers & Monochrome Editorial SVG Icons
// ---------------------------------------------------------------------------

function currentTimeHm(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function buildLoggedAtIso(dateKey: string, timeHm: string): string {
  const match = timeHm.trim().match(/^(\d{1,2}):(\d{2})$/);
  const [yStr, mStr, dStr] = dateKey.split("-");
  const d = new Date();
  const y = Number.parseInt(yStr ?? "", 10);
  const mo = Number.parseInt(mStr ?? "", 10);
  const da = Number.parseInt(dStr ?? "", 10);
  if (Number.isFinite(y) && Number.isFinite(mo) && Number.isFinite(da)) {
    d.setFullYear(y, mo - 1, da);
  }
  if (match) {
    const hh = Math.min(23, Math.max(0, Number.parseInt(match[1]!, 10)));
    const mm = Math.min(59, Math.max(0, Number.parseInt(match[2]!, 10)));
    d.setHours(hh, mm, 0, 0);
  }
  return d.toISOString();
}

function weeksToMonthsDisplay(weeks?: number): number {
  const w = weeks && weeks > 0 ? weeks : 26;
  return Math.max(1, Math.round(w / (52 / 12)));
}

function monthsToWeeks(months: number): number {
  return Math.max(2, Math.min(104, Math.round(months * (52 / 12))));
}

function formatWeightNumber(kg: number, unit: WeightUnit): string {
  const val = unit === "lbs" ? kgToLbs(kg) : kg;
  return String(round1(val));
}

function parseWeightToKg(input: string, unit: WeightUnit, fallbackKg: number): number {
  const parsed = Number.parseFloat(input);
  if (!Number.isFinite(parsed) || parsed <= 20) return fallbackKg;
  const kg = unit === "lbs" ? lbsToKg(parsed) : parsed;
  return Math.max(30, Math.min(260, round1(kg)));
}

function parseQueryParamsFromUrl(rawUrl: string): Record<string, string> {
  const qIndex = rawUrl.indexOf("?");
  if (qIndex < 0) return {};
  const query = rawUrl.slice(qIndex + 1).split("#")[0] ?? "";
  const out: Record<string, string> = {};
  for (const pair of query.split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq < 0) continue;
    const k = decodeURIComponent(pair.slice(0, eq).replace(/\+/g, " "));
    const v = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, " "));
    out[k] = v;
  }
  return out;
}

function formatDateStepperLabel(offset: number, dateKey: string): string {
  if (offset === 0) return "Today";
  if (offset === -1) return "Yesterday";
  const parts = dateKey.split("-");
  const monthIdx = Number(parts[1] || "1") - 1;
  const dayNum = Number(parts[2] || "1");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${months[monthIdx] ?? parts[1]} ${dayNum}`;
}

function formatItemDisplayLabel(item: MealLogItem): string {
  const baseName = item.name.replace(/\s*\([^)]*\)\s*$/, "");
  const cleanUnit = item.unit === "utensil" ? "serving" : item.unit;
  const uText =
    cleanUnit === "g" || cleanUnit === "ml"
      ? `${round1(item.confirmedQty)}${cleanUnit}`
      : `${round2(item.confirmedQty)} ${cleanUnit}${item.confirmedQty === 1 ? "" : "s"}`;
  return `${baseName} (${uText})`;
}

function detectEquipment(title: string): EquipmentKind {
  const raw = title.toLowerCase();
  if (raw.includes("dumbbell") || raw.includes("db ")) return "dumbbell";
  if (raw.includes("cable") || raw.includes("pulldown") || raw.includes("rope")) return "cable";
  if (raw.includes("machine") || raw.includes("leg press") || raw.includes("pec")) return "machine";
  if (
    raw.includes("pull up") ||
    raw.includes("chin up") ||
    raw.includes("dip") ||
    raw.includes("plank") ||
    raw.includes("push-up") ||
    raw.includes("push up")
  ) {
    return "bodyweight";
  }
  return "barbell";
}

function EquipmentGlyphNative({
  kind,
  color,
  size = 17,
}: {
  kind: EquipmentKind;
  color: string;
  size?: number;
}) {
  if (kind === "dumbbell") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x="3" y="7" width="3" height="10" rx="1" stroke={color} strokeWidth={1.8} />
        <Rect x="18" y="7" width="3" height="10" rx="1" stroke={color} strokeWidth={1.8} />
        <Path
          d="M6 12h12M1.5 9.5v5M22.5 9.5v5"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (kind === "cable") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx="12" cy="6" r="3" stroke={color} strokeWidth={1.8} />
        <Path
          d="M9 6v11M15 6v8l-3 3 3 3M6 21h6"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (kind === "machine") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x="5" y="4" width="14" height="16" rx="2" stroke={color} strokeWidth={1.8} />
        <Path d="M8 8h8M8 12h8M8 16h5" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    );
  }
  if (kind === "bodyweight") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path d="M4 5h16M8 5v6M16 5v6" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
        <Circle cx="8" cy="14" r="2.5" stroke={color} strokeWidth={1.8} />
        <Circle cx="16" cy="14" r="2.5" stroke={color} strokeWidth={1.8} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M2 12h20M5 6v12M8 8v8M16 8v8M19 6v12"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function IconTodayNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 13h16a7 7 0 0 1-14 0h-2ZM7 9c0-2 1.5-3 3-3M12 9c0-2 1.5-3 3-3"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function IconPlanNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="3" stroke={color} strokeWidth={1.9} />
      <Path d="M8 9h8M8 13h8M8 17h5" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

function IconTrendNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 17l6-6 4 4 8-8M17 7h4v4"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function IconGearNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3.2" stroke={color} strokeWidth={1.8} />
      <Path
        d="M12 3.2v2.1M12 18.7v2.1M3.2 12h2.1M18.7 12h2.1M5.8 5.8l1.5 1.5M16.7 16.7l1.5 1.5M18.2 5.8l-1.5 1.5M7.3 16.7l-1.5 1.5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function IconCheckBadgeNative({ color, size = 17 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={1.9} />
      <Path
        d="M8.5 12.3l2.3 2.4 4.8-5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function IconBoltNative({ color, size = 17 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13 3L5.5 13.5H12L11 21L18.5 10.5H12L13 3Z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function IconCompassNative({ color, size = 17 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="2.5" stroke={color} strokeWidth={1.8} />
      <Path
        d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function stripRecipeUtensils(recipes: HouseholdRecipe[]): HouseholdRecipe[] {
  return recipes.map((r) => ({
    ...r,
    defaultUtensilId: undefined,
  }));
}

function createDefaultMobileState(todayKey: string): CutBulkAppState {
  const clean = createCleanAppState({ todayDateKey: todayKey, packIds: ["global_lifter"] });
  return {
    ...clean,
    profile: {
      ...clean.profile,
      sex: "male",
      dailyActivityLevel: "lightly_active",
      activePantryPacks: ["global_lifter"],
    },
    phaseConfig: {
      ...clean.phaseConfig,
      plannedLiftWeekdays: ["mon", "tue", "thu", "fri"],
      plannedLiftDaysPerWeek: 4,
    },
    utensils: [],
    recipes: stripRecipeUtensils(clean.recipes),
    favoriteFoodKeys: [],
    incompleteLogDateKeys: [],
    hevyWorkoutBurnOverrides: {},
  };
}

function normalizeHydratedState(raw: Partial<CutBulkAppState>, todayKey: string): CutBulkAppState {
  const clean = createDefaultMobileState(todayKey);
  const rawSex = raw.profile?.sex;
  return {
    ...clean,
    ...raw,
    profile: {
      ...clean.profile,
      ...(raw.profile ?? {}),
      sex:
        !raw.phaseConfig?.onboardingCompleted && (!rawSex || rawSex === "unspecified")
          ? "male"
          : (rawSex ?? "male"),
      dailyActivityLevel: raw.profile?.dailyActivityLevel ?? "lightly_active",
    },
    phaseConfig: {
      ...clean.phaseConfig,
      ...(raw.phaseConfig ?? {}),
    },
    scaleEntries: Array.isArray(raw.scaleEntries) ? raw.scaleEntries : [],
    confirmedLowCalorieDateKeys: Array.isArray(raw.confirmedLowCalorieDateKeys)
      ? raw.confirmedLowCalorieDateKeys
      : [],
    incompleteLogDateKeys: Array.isArray(raw.incompleteLogDateKeys)
      ? raw.incompleteLogDateKeys
      : [],
    favoriteFoodKeys: Array.isArray(raw.favoriteFoodKeys) ? raw.favoriteFoodKeys : [],
    hevyWorkoutBurnOverrides:
      raw.hevyWorkoutBurnOverrides && typeof raw.hevyWorkoutBurnOverrides === "object"
        ? raw.hevyWorkoutBurnOverrides
        : {},
    utensils: [],
    recipes: Array.isArray(raw.recipes) ? stripRecipeUtensils(raw.recipes) : clean.recipes,
    brands: Array.isArray(raw.brands) ? raw.brands : clean.brands,
    mealLogs: Array.isArray(raw.mealLogs) ? raw.mealLogs : [],
    extraActivities: Array.isArray(raw.extraActivities) ? raw.extraActivities : [],
    habits: Array.isArray(raw.habits) ? raw.habits : [],
    hevyRoutines: Array.isArray(raw.hevyRoutines) ? raw.hevyRoutines : [],
    hevyWorkouts: Array.isArray(raw.hevyWorkouts) ? raw.hevyWorkouts : [],
    routineSnapshots: Array.isArray(raw.routineSnapshots) ? raw.routineSnapshots : [],
  };
}

function CutBulkMobileScreen() {
  const insets = useSafeAreaInsets();
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const lastAutoSyncMsRef = useRef<number>(0);

  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<"today" | "plan" | "progress">("today");
  const [selectedDateOffset, setSelectedDateOffset] = useState<number>(0);
  const activeDateKey = useMemo(
    () => addDaysToDateKey(todayKey, selectedDateOffset),
    [todayKey, selectedDateOffset]
  );

  const [appState, setAppState] = useState<CutBulkAppState>(() =>
    createDefaultMobileState(todayKey)
  );

  // Two-Way Hevy Deep-Link OAuth + Dev API Key + Remote Catalog/History State
  const [hevyToken, setHevyToken] = useState<string>("");
  const [hevyDevApiKey, setHevyDevApiKey] = useState<string>("");
  const [devApiKeyDraft, setDevApiKeyDraft] = useState<string>("");
  const [extraHevyTemplates, setExtraHevyTemplates] = useState<HevyExerciseTemplate[]>([]);
  const [exerciseHistoryById, setExerciseHistoryById] = useState<
    Record<string, HevyExerciseHistoryEntry[]>
  >({});
  const [isSyncingHevy, setIsSyncingHevy] = useState(false);
  const [isPushingRoutine, setIsPushingRoutine] = useState(false);
  const [pendingReplaceRoutines, setPendingReplaceRoutines] = useState<
    Array<{ id: string; title: string }>
  >([]);

  // Onboarding wizard (3-step guided setup + OAuth draft persistence)
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [obStep, setObStep] = useState<1 | 2 | 3>(1);
  const [obPreset, setObPreset] = useState<"cut_10" | "bulk_5" | "maintain" | "custom">("cut_10");
  const obPresetRef = useRef<"cut_10" | "bulk_5" | "maintain" | "custom">("cut_10");
  obPresetRef.current = obPreset;
  const [obCurrentWeight, setObCurrentWeight] = useState("80");
  const [obGoalWeight, setObGoalWeight] = useState("70");
  const [obMonths, setObMonths] = useState("6");
  const [obAge, setObAge] = useState("29");
  const [obHeightCm, setObHeightCm] = useState("176");
  const [obHeightFt, setObHeightFt] = useState("5");
  const [obHeightIn, setObHeightIn] = useState("9");
  const [obSex, setObSex] = useState<BiologicalSex>("male");
  const [obActivityLevel, setObActivityLevel] = useState<DailyActivityLevel>("lightly_active");
  const [obLiftWeekdays, setObLiftWeekdays] = useState<WeekdayKey[]>([
    "mon",
    "tue",
    "thu",
    "fri",
  ]);
  const [obSessionCap, setObSessionCap] = useState<45 | 60 | 75>(60);
  const [obStarterPantry, setObStarterPantry] = useState<StarterPantryOption>("global_lifter");
  const [showQuickGuideModal, setShowQuickGuideModal] = useState(false);

  // Today -> Meal Draft Composer, Live Generic Food API Search, Describe & Inline Meal Edit
  const [activeMealSlot, setActiveMealSlot] = useState<MealSlot>("lunch");
  const [mealTimeHm, setMealTimeHm] = useState<string>(() => currentTimeHm());
  const [foodComposer, setFoodComposer] = useState<"none" | "search" | "describe" | "custom">(
    "none"
  );
  const [describePhrase, setDescribePhrase] = useState("");
  const [mealDraftItems, setMealDraftItems] = useState<MealLogItem[]>([]);
  const [draftCorrectionText, setDraftCorrectionText] = useState("");
  const [foodQuery, setFoodQuery] = useState("");
  const [remoteFoodItems, setRemoteFoodItems] = useState<GenericFoodInventoryItem[]>([]);
  const [isSearchingFoodApi, setIsSearchingFoodApi] = useState(false);
  const [fallbackKcal, setFallbackKcal] = useState("");
  const [fallbackProt, setFallbackProt] = useState("");
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [editingItemQtyDrafts, setEditingItemQtyDrafts] = useState<Record<string, string>>({});

  const [customMealName, setCustomMealName] = useState("");
  const [customMealKcal, setCustomMealKcal] = useState("");
  const [customMealProt, setCustomMealProt] = useState("");
  const [customMealCarb, setCustomMealCarb] = useState("");
  const [customMealFat, setCustomMealFat] = useState("");

  // Prepared Meal Builder Modal ("Meals We Prepare")
  const [showPreparedMealModal, setShowPreparedMealModal] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [prepMealName, setPrepMealName] = useState("");
  const [prepCookingMethod, setPrepCookingMethod] = useState<CookingMethod>("saute");
  const [prepServingsMade, setPrepServingsMade] = useState("4");
  const [prepCookedToday, setPrepCookedToday] = useState(true);
  const [prepIngredients, setPrepIngredients] = useState<RecipeIngredient[]>([]);
  const [prepIngQuery, setPrepIngQuery] = useState("");
  const [prepIngQty, setPrepIngQty] = useState("100");
  const [prepIngUnit, setPrepIngUnit] = useState<IngredientUnit>("g");
  const [prepRemoteHits, setPrepRemoteHits] = useState<GenericFoodInventoryItem[]>([]);
  const [isSearchingPrepApi, setIsSearchingPrepApi] = useState(false);

  // Today -> Activity & Burn state
  const [showActivityComposer, setShowActivityComposer] = useState(false);
  const [actType, setActType] = useState<ExtraActivityType>("run");
  const [actMinutes, setActMinutes] = useState("30");
  const [actDistanceKm, setActDistanceKm] = useState("");
  const [actIntensity, setActIntensity] = useState<ActivityIntensity>("moderate");
  const [actKcalOverride, setActKcalOverride] = useState("");
  const [editingBurnTarget, setEditingBurnTarget] = useState<{
    kind: "hevy" | "activity";
    id: string;
  } | null>(null);
  const [editingBurnKcalDraft, setEditingBurnKcalDraft] = useState("");

  // Tab 2 -> Plan state
  const [selectedPlanWeekday, setSelectedPlanWeekday] = useState<WeekdayKey>(() =>
    getWeekdayKeyFromDateKey(todayKey)
  );
  const [planViewMode, setPlanViewMode] = useState<"week" | "saved" | "new">("week");
  const [showScheduleEditor, setShowScheduleEditor] = useState(false);
  const [savedRoutineIdx, setSavedRoutineIdx] = useState(0);
  const [editedWeekdayRows, setEditedWeekdayRows] = useState<
    Partial<Record<WeekdayKey, SuggestedRoutineExerciseItem[]>>
  >({});
  const [newRoutineTitle, setNewRoutineTitle] = useState("Custom Session");
  const [newRoutineRows, setNewRoutineRows] = useState<SuggestedRoutineExerciseItem[]>([]);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");

  // Settings Modal (Goal | Foods | Hevy)
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"goal" | "kitchen" | "hevy">("goal");
  const [checkInWeightInput, setCheckInWeightInput] = useState("");
  const [stStartWeight, setStStartWeight] = useState("80");
  const [stGoalWeight, setStGoalWeight] = useState("70");
  const [stMonths, setStMonths] = useState("6");
  const [stAge, setStAge] = useState("29");
  const [stHeightCm, setStHeightCm] = useState("176");
  const [stHeightFt, setStHeightFt] = useState("5");
  const [stHeightIn, setStHeightIn] = useState("9");
  const [stSex, setStSex] = useState<BiologicalSex>("male");
  const [stActivityLevel, setStActivityLevel] = useState<DailyActivityLevel>("lightly_active");

  // Settings -> Foods -> Pantry Foods + Generic Food API Search + Barcode Lookup
  const [pantryApiQuery, setPantryApiQuery] = useState("");
  const [pantryRemoteHits, setPantryRemoteHits] = useState<GenericFoodInventoryItem[]>([]);
  const [isSearchingPantryApi, setIsSearchingPantryApi] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");
  const [newBrandGrams, setNewBrandGrams] = useState("100");
  const [newBrandKcal, setNewBrandKcal] = useState("");
  const [newBrandProt, setNewBrandProt] = useState("");
  const [newBrandCarb, setNewBrandCarb] = useState("");
  const [newBrandFat, setNewBrandFat] = useState("");

  // Progress -> Inline Weight Check-In Toggle
  const [showProgressCheckIn, setShowProgressCheckIn] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const isDark = theme === "dark";
  const palette = {
    bg: isDark ? "#121214" : "#F6F5F2",
    card: isDark ? "#1A1A1E" : "#FFFFFF",
    subtle: isDark ? "#242429" : "#EFEEE9",
    tile: isDark ? "#222227" : "#F4F3EF",
    border: isDark ? "#2D2D34" : "#E4E2DC",
    text: isDark ? "#F4F4F5" : "#18181B",
    sub: isDark ? "#B5B5BE" : "#4A4A52",
    muted: isDark ? "#84848E" : "#74747E",
    ink: isDark ? "#F4F4F5" : "#18181B",
    inkText: isDark ? "#18181B" : "#FFFFFF",
    hevyLink: isDark ? "#5A9BF6" : "#1D64C8",
    cutAccent: isDark ? "#E5933A" : "#B45309",
    bulkAccent: isDark ? "#E26452" : "#B83B2A",
    protein: isDark ? "#E26452" : "#B83B2A",
    carbs: isDark ? "#E5933A" : "#C2781E",
    fat: isDark ? "#8A99AD" : "#556270",
    shoutoutBg: isDark ? "#17261D" : "#F1F8F3",
    shoutoutBorder: isDark ? "#264532" : "#CBE5D3",
    shoutoutAccent: isDark ? "#5AC985" : "#1D7A42",
    motivateBg: isDark ? "#282013" : "#FDF7EC",
    motivateBorder: isDark ? "#4A381D" : "#ECD8B4",
    motivateAccent: isDark ? "#EEAA3B" : "#B45309",
  };

  const isHevyConnected = Boolean(hevyToken || hevyDevApiKey);

  useEffect(() => {
    setSelectedPlanWeekday(getWeekdayKeyFromDateKey(activeDateKey));
  }, [activeDateKey]);

  const mergedTemplatesById = useMemo(() => {
    if (extraHevyTemplates.length === 0) return CURATED_HEVY_TEMPLATES_BY_ID;
    const map: Record<string, HevyExerciseTemplate> = { ...CURATED_HEVY_TEMPLATES_BY_ID };
    for (const tpl of extraHevyTemplates) {
      map[tpl.id] = tpl;
    }
    return map;
  }, [extraHevyTemplates]);

  const mergedExerciseCatalog = useMemo(() => {
    if (extraHevyTemplates.length === 0) return CURATED_HEVY_EXERCISE_CATALOG;
    const seen = new Set<string>();
    const combined: HevyExerciseTemplate[] = [];
    for (const tpl of [...CURATED_HEVY_EXERCISE_CATALOG, ...extraHevyTemplates]) {
      if (seen.has(tpl.id)) continue;
      seen.add(tpl.id);
      combined.push(tpl);
    }
    return combined;
  }, [extraHevyTemplates]);

  function flashNotice(text: string) {
    setNotice(text);
    setTimeout(() => {
      setNotice((cur) => (cur === text ? null : cur));
    }, 2400);
  }

  function persistHevyAuthSnapshot(next: PersistedHevyMobileAuth) {
    void Storage.setItemAsync(MOBILE_HEVY_AUTH_STORAGE_KEY, JSON.stringify(next)).catch(
      () => {}
    );
  }

  const syncDraftFormsFromState = useCallback((state: CutBulkAppState) => {
    const u = state.profile.weightUnit;
    const latestScaleKg =
      state.scaleEntries.length > 0
        ? state.scaleEntries[state.scaleEntries.length - 1]!.weightKg
        : undefined;
    const curKg =
      latestScaleKg ?? state.profile.baselineWeightKg ?? state.phaseConfig.startWeightKg ?? 80;
    const startKg = state.phaseConfig.startWeightKg ?? curKg;
    const goalKg = state.phaseConfig.goalWeightKg ?? Math.max(45, startKg - 10);
    const months = String(weeksToMonthsDisplay(state.phaseConfig.targetDurationWeeks));
    const age = String(state.profile.ageYears || 29);
    const cm = state.profile.heightCm || 176;
    const fi = cmToFeetInches(cm);
    const sexVal: BiologicalSex = state.profile.sex ?? "male";
    const actVal: DailyActivityLevel = state.profile.dailyActivityLevel ?? "lightly_active";
    const weekdays = resolvePlannedLiftWeekdays(state.phaseConfig);
    const cap =
      state.phaseConfig.sessionCapMinutes === 45 || state.phaseConfig.sessionCapMinutes === 75
        ? state.phaseConfig.sessionCapMinutes
        : 60;
    const firstPack = state.profile.activePantryPacks?.[0];

    setObCurrentWeight(formatWeightNumber(curKg, u));
    setObGoalWeight(formatWeightNumber(goalKg, u));
    setObMonths(months);
    setObAge(age);
    setObHeightCm(String(cm));
    setObHeightFt(String(fi.feet));
    setObHeightIn(String(fi.inches));
    setObSex(sexVal);
    setObActivityLevel(actVal);
    setObLiftWeekdays(weekdays);
    setObSessionCap(cap);
    setObStarterPantry(
      state.recipes.length === 0 && state.brands.length === 0
        ? "empty"
        : (firstPack ?? "global_lifter")
    );

    setCheckInWeightInput(formatWeightNumber(curKg, u));
    setStStartWeight(formatWeightNumber(startKg, u));
    setStGoalWeight(formatWeightNumber(goalKg, u));
    setStMonths(months);
    setStAge(age);
    setStHeightCm(String(cm));
    setStHeightFt(String(fi.feet));
    setStHeightIn(String(fi.inches));
    setStSex(sexVal);
    setStActivityLevel(actVal);
  }, []);

  function commitState(
    updater: (prev: CutBulkAppState) => CutBulkAppState,
    tokenForCloud?: string
  ) {
    setAppState((prev) => {
      const next = updater(prev);
      void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      const activeJwt = tokenForCloud ?? hevyToken;
      if (activeJwt) {
        void fetch(`${PRODUCTION_WEB_ORIGIN}/api/state`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${activeJwt}`,
          },
          body: JSON.stringify({ state: next }),
        }).catch(() => {});
      }
      return next;
    });
  }

  // Debounced Live Generic Food Inventory Search (/api/food-search) for Today -> + Food
  useEffect(() => {
    const q = foodQuery.trim();
    if (foodComposer !== "search" || q.length < 2) {
      setRemoteFoodItems([]);
      setIsSearchingFoodApi(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsSearchingFoodApi(true);

    const timer = setTimeout(() => {
      void fetch(
        `${PRODUCTION_WEB_ORIGIN}/api/food-search?q=${encodeURIComponent(q)}&limit=16`,
        { signal: controller.signal }
      )
        .then((res) => res.json())
        .then((data: { ok?: boolean; items?: GenericFoodInventoryItem[] }) => {
          if (cancelled) return;
          if (data?.ok && Array.isArray(data.items)) {
            setRemoteFoodItems(data.items);
          }
        })
        .catch(() => {
          // Offline mode uses instant local searchGenericFoodInventoryLocal seamlessly
        })
        .finally(() => {
          if (!cancelled) setIsSearchingFoodApi(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [foodQuery, foodComposer]);

  // Debounced Live Generic Food Inventory Search (/api/food-search) for Prepared Meal Builder
  useEffect(() => {
    const q = prepIngQuery.trim();
    if (!showPreparedMealModal || q.length < 2) {
      setPrepRemoteHits([]);
      setIsSearchingPrepApi(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsSearchingPrepApi(true);

    const timer = setTimeout(() => {
      void fetch(
        `${PRODUCTION_WEB_ORIGIN}/api/food-search?q=${encodeURIComponent(q)}&limit=14`,
        { signal: controller.signal }
      )
        .then((res) => res.json())
        .then((data: { ok?: boolean; items?: GenericFoodInventoryItem[] }) => {
          if (cancelled) return;
          if (data?.ok && Array.isArray(data.items)) {
            setPrepRemoteHits(data.items);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsSearchingPrepApi(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [prepIngQuery, showPreparedMealModal]);

  // Debounced Live Generic Food Inventory Search (/api/food-search) for Settings -> Foods -> Pantry Foods
  useEffect(() => {
    const q = pantryApiQuery.trim();
    if (!showSettingsModal || settingsTab !== "kitchen" || q.length < 2) {
      setPantryRemoteHits([]);
      setIsSearchingPantryApi(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setIsSearchingPantryApi(true);

    const timer = setTimeout(() => {
      void fetch(
        `${PRODUCTION_WEB_ORIGIN}/api/food-search?q=${encodeURIComponent(q)}&limit=12`,
        { signal: controller.signal }
      )
        .then((res) => res.json())
        .then((data: { ok?: boolean; items?: GenericFoodInventoryItem[] }) => {
          if (cancelled) return;
          if (data?.ok && Array.isArray(data.items)) {
            setPantryRemoteHits(data.items);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setIsSearchingPantryApi(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [pantryApiQuery, showSettingsModal, settingsTab]);

  const persistOnboardingDraftSnapshot = useCallback(
    (unitOverride?: WeightUnit) => {
      if (appState.phaseConfig.onboardingCompleted) return;
      const draft: PersistedOnboardingDraft = {
        obStep,
        obPreset,
        obCurrentWeight,
        obGoalWeight,
        obMonths,
        obAge,
        obHeightCm,
        obHeightFt,
        obHeightIn,
        obSex,
        obActivityLevel,
        obLiftWeekdays,
        obSessionCap,
        obStarterPantry,
        unit: unitOverride ?? appState.profile.weightUnit,
      };
      void Storage.setItemAsync(MOBILE_OB_DRAFT_STORAGE_KEY, JSON.stringify(draft)).catch(
        () => {}
      );
    },
    [
      appState.phaseConfig.onboardingCompleted,
      appState.profile.weightUnit,
      obStep,
      obPreset,
      obCurrentWeight,
      obGoalWeight,
      obMonths,
      obAge,
      obHeightCm,
      obHeightFt,
      obHeightIn,
      obSex,
      obActivityLevel,
      obLiftWeekdays,
      obSessionCap,
      obStarterPantry,
    ]
  );

  // Persist Onboarding Draft on field edits while !onboardingCompleted
  useEffect(() => {
    if (!hydrated || appState.phaseConfig.onboardingCompleted) return;
    persistOnboardingDraftSnapshot();
  }, [hydrated, appState.phaseConfig.onboardingCompleted, persistOnboardingDraftSnapshot]);

  const handleSyncWithHevy = useCallback(
    async (opts?: { tokenOverride?: string; devApiKeyOverride?: string; silent?: boolean }) => {
      const token = opts?.tokenOverride ?? hevyToken;
      const apiKey = opts?.devApiKeyOverride ?? hevyDevApiKey;
      if (!token && !apiKey) {
        if (!opts?.silent) flashNotice("Connect Hevy first");
        return;
      }

      setIsSyncingHevy(true);
      try {
        const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/hevy/sync`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(apiKey ? { devApiKey: apiKey } : {}),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          userInfo?: {
            id?: string;
            username?: string;
            weight_unit?: WeightUnit;
            is_pro?: boolean;
          };
          workouts?: HevyWorkout[];
          routines?: HevyRoutine[];
          scaleEntries?: ScaleEntry[];
          exerciseTemplates?: HevyExerciseTemplate[];
          exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
          syncedAt?: string;
        };

        if (!res.ok || !data.ok) {
          if (!opts?.silent) flashNotice(data.error || "Hevy sync failed");
          return;
        }

        const nextTemplates = Array.isArray(data.exerciseTemplates)
          ? data.exerciseTemplates
          : [];
        const nextHistory =
          data.exerciseHistoryById && typeof data.exerciseHistoryById === "object"
            ? data.exerciseHistoryById
            : {};

        setExtraHevyTemplates(nextTemplates);
        setExerciseHistoryById(nextHistory);
        persistHevyAuthSnapshot({
          hevyToken: token || undefined,
          hevyDevApiKey: apiKey || undefined,
          extraTemplates: nextTemplates,
          exerciseHistoryById: nextHistory,
        });

        commitState((prev) => {
          const remoteWorkouts = Array.isArray(data.workouts) ? data.workouts : [];
          const workoutMap = new Map<string, HevyWorkout>();
          for (const w of prev.hevyWorkouts) workoutMap.set(w.id, w);
          for (const w of remoteWorkouts) workoutMap.set(w.id, w);
          const mergedWorkouts = Array.from(workoutMap.values()).sort((a, b) =>
            b.start_time.localeCompare(a.start_time)
          );

          const remoteRoutines = Array.isArray(data.routines) ? data.routines : [];
          const localOnlyRoutines = prev.hevyRoutines.filter((r) => r.id.startsWith("rt_"));
          const mergedRoutines = [...remoteRoutines, ...localOnlyRoutines];

          const scaleMap = new Map<string, ScaleEntry>();
          for (const s of prev.scaleEntries) scaleMap.set(s.dateKey, s);
          for (const s of data.scaleEntries ?? []) scaleMap.set(s.dateKey, s);
          const mergedScale = Array.from(scaleMap.values()).sort((a, b) =>
            a.dateKey.localeCompare(b.dateKey)
          );

          const latestScaleKg =
            mergedScale.length > 0 ? mergedScale[mergedScale.length - 1]!.weightKg : undefined;

          let nextGoalKg = prev.phaseConfig.goalWeightKg;
          let nextStartKg = prev.phaseConfig.startWeightKg;

          if (
            !prev.phaseConfig.onboardingCompleted &&
            typeof latestScaleKg === "number" &&
            latestScaleKg > 20
          ) {
            const activeUnit =
              data.userInfo?.weight_unit === "lbs" || data.userInfo?.weight_unit === "kg"
                ? data.userInfo.weight_unit
                : prev.profile.weightUnit;
            const activePreset = obPresetRef.current;
            nextStartKg = latestScaleKg;
            const nextCurFormatted = formatWeightNumber(latestScaleKg, activeUnit);
            let nextGoalFormatted: string | undefined;

            if (activePreset === "cut_10") {
              const targetKg =
                activeUnit === "lbs"
                  ? Math.max(42, lbsToKg(Math.round(kgToLbs(latestScaleKg)) - 22))
                  : Math.max(42, latestScaleKg - 10);
              nextGoalKg = targetKg;
              nextGoalFormatted = formatWeightNumber(targetKg, activeUnit);
            } else if (activePreset === "bulk_5") {
              const targetKg =
                activeUnit === "lbs"
                  ? Math.min(240, lbsToKg(Math.round(kgToLbs(latestScaleKg)) + 11))
                  : Math.min(240, latestScaleKg + 5);
              nextGoalKg = targetKg;
              nextGoalFormatted = formatWeightNumber(targetKg, activeUnit);
            } else if (activePreset === "maintain") {
              nextGoalKg = latestScaleKg;
              nextGoalFormatted = formatWeightNumber(latestScaleKg, activeUnit);
            }

            queueMicrotask(() => {
              setObCurrentWeight(nextCurFormatted);
              setCheckInWeightInput(nextCurFormatted);
              if (nextGoalFormatted !== undefined) {
                setObGoalWeight(nextGoalFormatted);
              }
            });
          }

          return {
            ...prev,
            profile: {
              ...prev.profile,
              hevyUsername: data.userInfo?.username || prev.profile.hevyUsername,
              hevyUserId: data.userInfo?.id || prev.profile.hevyUserId,
              weightUnit:
                !prev.phaseConfig.onboardingCompleted &&
                (data.userInfo?.weight_unit === "lbs" || data.userInfo?.weight_unit === "kg")
                  ? data.userInfo.weight_unit
                  : prev.profile.weightUnit,
              isHevyPro:
                typeof data.userInfo?.is_pro === "boolean"
                  ? data.userInfo.is_pro
                  : prev.profile.isHevyPro,
              baselineWeightKg: latestScaleKg ?? prev.profile.baselineWeightKg,
            },
            phaseConfig: {
              ...prev.phaseConfig,
              startWeightKg: nextStartKg,
              goalWeightKg: nextGoalKg,
            },
            hevyWorkouts: mergedWorkouts,
            hevyRoutines: mergedRoutines,
            scaleEntries: mergedScale,
            lastHevySyncAt: data.syncedAt || new Date().toISOString(),
          };
        }, token);

        if (!opts?.silent) {
          flashNotice(
            `Synced ${data.workouts?.length ?? 0} workouts & ${data.routines?.length ?? 0} routines`
          );
        }
      } catch {
        if (!opts?.silent) flashNotice("Network error syncing Hevy");
      } finally {
        setIsSyncingHevy(false);
      }
    },
    [hevyToken, hevyDevApiKey]
  );

  // Hydrate persisted SQLite KV state + Hevy token + Onboarding draft
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rawState, rawTheme, rawAuth, rawObDraft] = await Promise.all([
          Storage.getItemAsync(MOBILE_STATE_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_THEME_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_HEVY_AUTH_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_OB_DRAFT_STORAGE_KEY),
        ]);
        if (!active) return;
        if (rawTheme === "dark" || rawTheme === "light") {
          setTheme(rawTheme);
        }

        let hydratedState = createDefaultMobileState(todayKey);
        if (rawState) {
          const parsed = JSON.parse(rawState) as Partial<CutBulkAppState>;
          if (parsed && typeof parsed === "object") {
            hydratedState = normalizeHydratedState(parsed, todayKey);
          }
        }

        let draftParsed: Partial<PersistedOnboardingDraft> | null = null;
        if (!hydratedState.phaseConfig.onboardingCompleted && rawObDraft) {
          try {
            const candidate = JSON.parse(rawObDraft) as Partial<PersistedOnboardingDraft>;
            if (candidate && typeof candidate === "object") {
              draftParsed = candidate;
              if (candidate.unit === "kg" || candidate.unit === "lbs") {
                hydratedState = {
                  ...hydratedState,
                  profile: {
                    ...hydratedState.profile,
                    weightUnit: candidate.unit,
                  },
                };
              }
            }
          } catch {
            // Ignore malformed draft
          }
        }

        setAppState(hydratedState);
        syncDraftFormsFromState(hydratedState);

        if (draftParsed) {
          if (draftParsed.obStep === 1 || draftParsed.obStep === 2 || draftParsed.obStep === 3) {
            setObStep(draftParsed.obStep);
          }
          if (
            draftParsed.obPreset === "cut_10" ||
            draftParsed.obPreset === "bulk_5" ||
            draftParsed.obPreset === "maintain" ||
            draftParsed.obPreset === "custom"
          ) {
            setObPreset(draftParsed.obPreset);
          }
          if (typeof draftParsed.obCurrentWeight === "string") {
            setObCurrentWeight(draftParsed.obCurrentWeight);
          }
          if (typeof draftParsed.obGoalWeight === "string") {
            setObGoalWeight(draftParsed.obGoalWeight);
          }
          if (typeof draftParsed.obMonths === "string") setObMonths(draftParsed.obMonths);
          if (typeof draftParsed.obAge === "string") setObAge(draftParsed.obAge);
          if (typeof draftParsed.obHeightCm === "string") setObHeightCm(draftParsed.obHeightCm);
          if (typeof draftParsed.obHeightFt === "string") setObHeightFt(draftParsed.obHeightFt);
          if (typeof draftParsed.obHeightIn === "string") setObHeightIn(draftParsed.obHeightIn);
          if (
            draftParsed.obSex === "male" ||
            draftParsed.obSex === "female" ||
            draftParsed.obSex === "unspecified"
          ) {
            setObSex(draftParsed.obSex);
          }
          if (
            draftParsed.obActivityLevel === "sedentary" ||
            draftParsed.obActivityLevel === "lightly_active" ||
            draftParsed.obActivityLevel === "moderately_active" ||
            draftParsed.obActivityLevel === "very_active"
          ) {
            setObActivityLevel(draftParsed.obActivityLevel);
          }
          if (Array.isArray(draftParsed.obLiftWeekdays) && draftParsed.obLiftWeekdays.length > 0) {
            setObLiftWeekdays(draftParsed.obLiftWeekdays);
          }
          if (
            draftParsed.obSessionCap === 45 ||
            draftParsed.obSessionCap === 60 ||
            draftParsed.obSessionCap === 75
          ) {
            setObSessionCap(draftParsed.obSessionCap);
          }
          if (
            draftParsed.obStarterPantry === "empty" ||
            draftParsed.obStarterPantry === "global_lifter" ||
            draftParsed.obStarterPantry === "mediterranean_kitchen" ||
            draftParsed.obStarterPantry === "plant_lifter"
          ) {
            setObStarterPantry(draftParsed.obStarterPantry);
          }
        }

        if (rawAuth) {
          const authParsed = JSON.parse(rawAuth) as PersistedHevyMobileAuth;
          if (authParsed.hevyToken) setHevyToken(authParsed.hevyToken);
          if (authParsed.hevyDevApiKey) {
            setHevyDevApiKey(authParsed.hevyDevApiKey);
            setDevApiKeyDraft(authParsed.hevyDevApiKey);
          }
          if (Array.isArray(authParsed.extraTemplates)) {
            setExtraHevyTemplates(authParsed.extraTemplates);
          }
          if (authParsed.exerciseHistoryById) {
            setExerciseHistoryById(authParsed.exerciseHistoryById);
          }
        }
      } catch {
        // Fresh state
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [todayKey, syncDraftFormsFromState]);

  // Listen for `cutbulk://auth?hevy_token=<JWT>&username=<user>&unit=<kg|lbs>` deep-link callback
  useEffect(() => {
    const consumeDeepLink = (url: string | null | undefined) => {
      if (!url || !url.includes("hevy_token=")) return;
      const params = parseQueryParamsFromUrl(url);
      const token = params.hevy_token?.trim();
      if (!token) return;

      setHevyToken(token);
      persistHevyAuthSnapshot({
        hevyToken: token,
        hevyDevApiKey: hevyDevApiKey || undefined,
        extraTemplates: extraHevyTemplates,
        exerciseHistoryById,
      });

      commitState(
        (prev) => ({
          ...prev,
          profile: {
            ...prev.profile,
            hevyUsername: params.username || prev.profile.hevyUsername,
            weightUnit:
              params.unit === "lbs" || params.unit === "kg"
                ? params.unit
                : prev.profile.weightUnit,
          },
        }),
        token
      );

      flashNotice(
        params.username ? `Connected Hevy (@${params.username})` : "Connected to Hevy"
      );
      lastAutoSyncMsRef.current = Date.now();
      void handleSyncWithHevy({ tokenOverride: token });
    };

    void Linking.getInitialURL()
      .then((initialUrl) => consumeDeepLink(initialUrl))
      .catch(() => {});

    const sub = Linking.addEventListener("url", (event) => {
      consumeDeepLink(event.url);
    });
    return () => {
      sub.remove();
    };
  }, [hevyDevApiKey, extraHevyTemplates, exerciseHistoryById, handleSyncWithHevy]);

  // Auto-Focus Hevy Sync on App Foreground (throttled >= 60s)
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextAppState) => {
      if (
        nextAppState === "active" &&
        isHevyConnected &&
        Date.now() - lastAutoSyncMsRef.current >= 60_000
      ) {
        lastAutoSyncMsRef.current = Date.now();
        void handleSyncWithHevy({ silent: true });
      }
    });
    return () => {
      sub.remove();
    };
  }, [isHevyConnected, handleSyncWithHevy]);

  function openHevyOAuthFlow() {
    persistOnboardingDraftSnapshot();
    const returnTo = encodeURIComponent("cutbulk://auth");
    void Linking.openURL(
      `${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start?client=mobile&return_to=${returnTo}`
    );
  }

  function toggleTheme(nextTheme: "light" | "dark") {
    setTheme(nextTheme);
    void Storage.setItemAsync(MOBILE_THEME_STORAGE_KEY, nextTheme).catch(() => {});
  }

  const unit = appState.profile.weightUnit;
  const phase = appState.phaseConfig.phaseType;

  function handleChangeWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === unit) return;
    const convertDraftWeight = (val: string) => {
      const num = Number.parseFloat(val);
      if (!Number.isFinite(num) || num <= 0) return val;
      const kg = unit === "lbs" ? lbsToKg(num) : num;
      return formatWeightNumber(kg, nextUnit);
    };

    if (nextUnit === "lbs") {
      const obCm = Math.max(120, Math.min(230, Math.round(Number.parseFloat(obHeightCm) || 176)));
      const obFi = cmToFeetInches(obCm);
      setObHeightFt(String(obFi.feet));
      setObHeightIn(String(obFi.inches));

      const stCm = Math.max(120, Math.min(230, Math.round(Number.parseFloat(stHeightCm) || 176)));
      const stFi = cmToFeetInches(stCm);
      setStHeightFt(String(stFi.feet));
      setStHeightIn(String(stFi.inches));
    } else {
      const obCm = feetInchesToCm(
        Number.parseFloat(obHeightFt) || 5,
        Number.parseFloat(obHeightIn) || 9
      );
      setObHeightCm(String(obCm));

      const stCm = feetInchesToCm(
        Number.parseFloat(stHeightFt) || 5,
        Number.parseFloat(stHeightIn) || 9
      );
      setStHeightCm(String(stCm));
    }

    setObCurrentWeight(convertDraftWeight);
    setObGoalWeight(convertDraftWeight);
    setCheckInWeightInput(convertDraftWeight);
    setStStartWeight(convertDraftWeight);
    setStGoalWeight(convertDraftWeight);

    commitState((prev) => ({
      ...prev,
      profile: { ...prev.profile, weightUnit: nextUnit },
    }));
  }

  // Core Daily Energy Ledger, Coach Insight, Weekly Plan & Progress View
  const ledger = useMemo(
    () =>
      computeDailyEnergyLedger({
        state: appState,
        dateKey: activeDateKey,
        templatesById: mergedTemplatesById,
      }),
    [appState, activeDateKey, mergedTemplatesById]
  );

  const activeDateMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === activeDateKey),
    [appState.mealLogs, activeDateKey]
  );

  const activeDateNutrients = useMemo(
    () => aggregateDailyNutrients(activeDateMeals),
    [activeDateMeals]
  );

  const consumedKcal = useMemo(() => {
    if (activeDateMeals.length > 0 && ledger.consumedKcal === 0) {
      return Math.round(activeDateNutrients.calories);
    }
    return Math.round(ledger.consumedKcal);
  }, [activeDateMeals.length, ledger.consumedKcal, activeDateNutrients.calories]);

  const remainingKcal = Math.round(ledger.recommendedIntakeKcal - consumedKcal);

  const coachInsight = useMemo(
    () =>
      evaluateJourneyCoachInsight({
        state: appState,
        ledger,
        dateKey: activeDateKey,
        exerciseHistoryById,
        templatesById: mergedTemplatesById,
      }),
    [appState, ledger, activeDateKey, exerciseHistoryById, mergedTemplatesById]
  );

  const weeklyPlanDays = useMemo(
    () =>
      buildWeeklyPlanDays({
        state: appState,
        referenceDateKey: activeDateKey,
        catalog: mergedExerciseCatalog,
        templatesById: mergedTemplatesById,
        exerciseHistoryById,
      }),
    [appState, activeDateKey, mergedExerciseCatalog, mergedTemplatesById, exerciseHistoryById]
  );

  const progressView = useMemo(
    () =>
      computeJourneyProgressView({
        state: appState,
        referenceDateKey: activeDateKey,
        templatesById: mergedTemplatesById,
      }),
    [appState, activeDateKey, mergedTemplatesById]
  );

  // Onboarding Live Plan Preview: Est. BMR · Lift Day · Rest Day · Protein
  const onboardingPreview = useMemo(() => {
    const curKg = parseWeightToKg(obCurrentWeight, unit, 80);
    const goalKg = parseWeightToKg(obGoalWeight, unit, 70);
    const months = Math.max(1, Math.min(24, Number.parseFloat(obMonths) || 6));
    const weeks = monthsToWeeks(months);
    const age = Math.max(18, Math.min(100, Math.round(Number.parseFloat(obAge) || 29)));
    const height =
      unit === "lbs"
        ? feetInchesToCm(
            Number.parseFloat(obHeightFt) || 5,
            Number.parseFloat(obHeightIn) || 9
          )
        : Math.max(120, Math.min(230, Math.round(Number.parseFloat(obHeightCm) || 176)));

    const rate = computeGoalRateFromTimeline({
      startWeightKg: curKg,
      goalWeightKg: goalKg,
      targetDurationWeeks: weeks,
    });

    const draftState: CutBulkAppState = {
      ...appState,
      profile: {
        ...appState.profile,
        baselineWeightKg: curKg,
        ageYears: age,
        heightCm: height,
        sex: obSex,
        dailyActivityLevel: obActivityLevel,
      },
      phaseConfig: {
        ...appState.phaseConfig,
        phaseType: rate.phaseType,
        startWeightKg: curKg,
        goalWeightKg: goalKg,
        targetDurationWeeks: weeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
        plannedLiftWeekdays: obLiftWeekdays,
        plannedLiftDaysPerWeek: Math.min(6, Math.max(2, obLiftWeekdays.length)),
        sessionCapMinutes: obSessionCap,
      },
      hevyWorkouts: [],
      extraActivities: [],
      scaleEntries: [
        {
          dateKey: todayKey,
          weightKg: curKg,
          source: "local",
          syncedToHevy: false,
        },
      ],
    };

    const refWeekday = getWeekdayKeyFromDateKey(todayKey);
    const mondayKey = addDaysToDateKey(todayKey, -Math.max(0, WEEKDAY_KEYS.indexOf(refWeekday)));
    const liftWeekday = obLiftWeekdays[0] ?? "mon";
    const restWeekday = WEEKDAY_KEYS.find((k) => !obLiftWeekdays.includes(k));

    const liftDateKey = addDaysToDateKey(mondayKey, Math.max(0, WEEKDAY_KEYS.indexOf(liftWeekday)));
    const liftLedger = computeDailyEnergyLedger({
      state: draftState,
      dateKey: liftDateKey,
      templatesById: mergedTemplatesById,
    });

    const restLedger = restWeekday
      ? computeDailyEnergyLedger({
          state: draftState,
          dateKey: addDaysToDateKey(mondayKey, Math.max(0, WEEKDAY_KEYS.indexOf(restWeekday))),
          templatesById: mergedTemplatesById,
        })
      : liftLedger;

    const rawWeeklyDeltaKg = (goalKg - curKg) / Math.max(1, weeks);
    const isPaceClamped =
      rate.phaseType !== "recomp" && Math.abs(rawWeeklyDeltaKg - rate.weeklyDeltaKg) > 0.08;

    return {
      curKg,
      goalKg,
      months,
      weeks,
      age,
      height,
      rate,
      isPaceClamped,
      bmrKcal: Math.round(liftLedger.bmrKcal),
      liftDayKcal: Math.round(liftLedger.recommendedIntakeKcal),
      restDayKcal: Math.round(restLedger.recommendedIntakeKcal),
      proteinG: Math.round(liftLedger.macroTargets.proteinG),
    };
  }, [
    obCurrentWeight,
    obGoalWeight,
    obMonths,
    obAge,
    obHeightCm,
    obHeightFt,
    obHeightIn,
    obSex,
    obActivityLevel,
    obLiftWeekdays,
    obSessionCap,
    unit,
    appState,
    todayKey,
    mergedTemplatesById,
  ]);

  const settingsGoalPreview = useMemo(() => {
    const startKg = parseWeightToKg(
      stStartWeight,
      unit,
      appState.phaseConfig.startWeightKg ?? ledger.currentWeightKg ?? 80
    );
    const goalKg = parseWeightToKg(
      stGoalWeight,
      unit,
      appState.phaseConfig.goalWeightKg ?? startKg
    );
    const months = Math.max(1, Math.min(24, Number.parseFloat(stMonths) || 6));
    const weeks = monthsToWeeks(months);
    const age = Math.max(18, Math.min(100, Math.round(Number.parseFloat(stAge) || 29)));
    const height =
      unit === "lbs"
        ? feetInchesToCm(
            Number.parseFloat(stHeightFt) || 5,
            Number.parseFloat(stHeightIn) || 9
          )
        : Math.max(120, Math.min(230, Math.round(Number.parseFloat(stHeightCm) || 176)));
    const rate = computeGoalRateFromTimeline({
      startWeightKg: startKg,
      goalWeightKg: goalKg,
      targetDurationWeeks: weeks,
    });
    return { startKg, goalKg, months, weeks, age, height, rate };
  }, [
    stStartWeight,
    stGoalWeight,
    stMonths,
    stAge,
    stHeightCm,
    stHeightFt,
    stHeightIn,
    unit,
    appState.phaseConfig.startWeightKg,
    appState.phaseConfig.goalWeightKg,
    ledger.currentWeightKg,
  ]);

  function applyOnboardingPreset(preset: "cut_10" | "bulk_5" | "maintain") {
    setObPreset(preset);
    const curKg = parseWeightToKg(obCurrentWeight, unit, 80);
    if (preset === "cut_10") {
      const targetKg =
        unit === "lbs"
          ? Math.max(42, lbsToKg(Math.round(kgToLbs(curKg)) - 22))
          : Math.max(42, curKg - 10);
      setObGoalWeight(formatWeightNumber(targetKg, unit));
      setObMonths("6");
    } else if (preset === "bulk_5") {
      const targetKg =
        unit === "lbs"
          ? Math.min(240, lbsToKg(Math.round(kgToLbs(curKg)) + 11))
          : Math.min(240, curKg + 5);
      setObGoalWeight(formatWeightNumber(targetKg, unit));
      setObMonths("5");
    } else {
      setObGoalWeight(formatWeightNumber(curKg, unit));
      setObMonths("6");
    }
  }

  function toggleOnboardingWeekday(wk: WeekdayKey) {
    setObLiftWeekdays((prev) => {
      const exists = prev.includes(wk);
      if (exists && prev.length <= 1) return prev;
      const next = exists ? prev.filter((k) => k !== wk) : [...prev, wk];
      return WEEKDAY_KEYS.filter((k) => next.includes(k));
    });
  }

  function togglePlanLiftWeekday(wk: WeekdayKey) {
    commitState((prev) => {
      const current = resolvePlannedLiftWeekdays(prev.phaseConfig);
      const exists = current.includes(wk);
      const rawNext = exists ? current.filter((k) => k !== wk) : [...current, wk];
      const next =
        rawNext.length > 0 ? WEEKDAY_KEYS.filter((k) => rawNext.includes(k)) : [wk];
      return {
        ...prev,
        phaseConfig: {
          ...prev.phaseConfig,
          plannedLiftWeekdays: next,
          plannedLiftDaysPerWeek: Math.min(6, Math.max(2, next.length)),
        },
      };
    });
    setEditedWeekdayRows({});
  }

  function handleCompleteOnboarding() {
    const { curKg, goalKg, weeks, age, height, rate } = onboardingPreview;
    const fi = cmToFeetInches(height);
    commitState((prev) => {
      let nextRecipes = prev.recipes;
      let nextBrands = prev.brands;
      let nextPacks = prev.profile.activePantryPacks;

      if (!prev.phaseConfig.onboardingCompleted || obStarterPantry !== (prev.profile.activePantryPacks?.[0] ?? "global_lifter")) {
        if (obStarterPantry === "empty") {
          nextRecipes = [];
          nextBrands = [];
          nextPacks = ["global_lifter"];
        } else {
          const bundle = getPantryPackBundle(obStarterPantry, prev.profile.kitchenId);
          nextRecipes = stripRecipeUtensils(bundle.recipes);
          nextBrands = bundle.brands;
          nextPacks = [obStarterPantry];
        }
      }

      return {
        ...prev,
        profile: {
          ...prev.profile,
          baselineWeightKg: curKg,
          ageYears: age,
          heightCm: height,
          sex: obSex,
          dailyActivityLevel: obActivityLevel,
          activePantryPacks: nextPacks,
        },
        phaseConfig: {
          ...prev.phaseConfig,
          onboardingCompleted: true,
          phaseType: rate.phaseType,
          startWeightKg: curKg,
          goalWeightKg: goalKg,
          targetDurationWeeks: weeks,
          targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
          plannedLiftWeekdays: obLiftWeekdays,
          plannedLiftDaysPerWeek: Math.min(6, Math.max(2, obLiftWeekdays.length)),
          sessionCapMinutes: obSessionCap,
          startedAtDateKey: prev.phaseConfig.onboardingCompleted
            ? prev.phaseConfig.startedAtDateKey
            : todayKey,
        },
        utensils: [],
        recipes: nextRecipes,
        brands: nextBrands,
        scaleEntries: [
          ...prev.scaleEntries.filter((e) => e.dateKey !== todayKey),
          {
            dateKey: todayKey,
            weightKg: curKg,
            source: "local" as const,
            syncedToHevy: false,
          },
        ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
      };
    });
    void Storage.removeItemAsync(MOBILE_OB_DRAFT_STORAGE_KEY).catch(() => {});
    setObStep(1);
    setEditedWeekdayRows({});
    setReopenOnboarding(false);
    setCheckInWeightInput(formatWeightNumber(curKg, unit));
    setStStartWeight(formatWeightNumber(curKg, unit));
    setStGoalWeight(formatWeightNumber(goalKg, unit));
    setStMonths(String(weeksToMonthsDisplay(weeks)));
    setStAge(String(age));
    setStHeightCm(String(height));
    setStHeightFt(String(fi.feet));
    setStHeightIn(String(fi.inches));
    setStSex(obSex);
    setStActivityLevel(obActivityLevel);
    flashNotice("Plan active");
  }

  function handleWeightCheckIn() {
    const parsed = Number.parseFloat(checkInWeightInput);
    if (!Number.isFinite(parsed) || parsed <= 20) return;
    const weightKg = parseWeightToKg(checkInWeightInput, unit, ledger.currentWeightKg || 80);

    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        baselineWeightKg: weightKg,
      },
      scaleEntries: [
        ...prev.scaleEntries.filter((e) => e.dateKey !== activeDateKey),
        {
          dateKey: activeDateKey,
          weightKg,
          source: "local" as const,
          syncedToHevy: isHevyConnected,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    }));

    if (isHevyConnected) {
      void fetch(`${PRODUCTION_WEB_ORIGIN}/api/hevy/measurements`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
        },
        body: JSON.stringify({
          dateKey: activeDateKey,
          weightKg,
          ...(hevyDevApiKey ? { devApiKey: hevyDevApiKey } : {}),
        }),
      }).catch(() => {});
    }

    flashNotice(`Checked in ${formatWeight(weightKg, unit, 1)}`);
  }

  function handleSaveGoalSettings() {
    const { startKg, goalKg, weeks, age, height, rate } = settingsGoalPreview;
    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        ageYears: age,
        heightCm: height,
        sex: stSex,
        dailyActivityLevel: stActivityLevel,
      },
      phaseConfig: {
        ...prev.phaseConfig,
        onboardingCompleted: true,
        phaseType: rate.phaseType,
        startWeightKg: startKg,
        goalWeightKg: goalKg,
        targetDurationWeeks: weeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
      },
    }));
    setEditedWeekdayRows({});
    setShowSettingsModal(false);
    flashNotice("Goal updated");
  }

  function handleLockMaintenanceAtCurrentWeight() {
    const holdKg = round1(ledger.currentWeightKg);
    commitState((prev) => ({
      ...prev,
      phaseConfig: {
        ...prev.phaseConfig,
        phaseType: "recomp",
        startWeightKg: holdKg,
        goalWeightKg: holdKg,
        targetWeeklyRatePctBW: 0,
      },
    }));
    setEditedWeekdayRows({});
    flashNotice("Maintenance locked in");
  }

  // ---------------------------------------------------------------------------
  // Meal Draft Composer, Live Generic Food Search, Prepared Meals & Barcode
  // ---------------------------------------------------------------------------

  const favoriteSet = useMemo(
    () => new Set(appState.favoriteFoodKeys ?? []),
    [appState.favoriteFoodKeys]
  );

  const preparedTodayRecipes = useMemo(
    () => appState.recipes.filter((r) => r.cookedToday),
    [appState.recipes]
  );

  const yesterdayDateKey = useMemo(
    () => addDaysToDateKey(activeDateKey, -1),
    [activeDateKey]
  );

  const yesterdayRepeatCandidates = useMemo(
    () =>
      getYesterdayRepeatCandidates({
        mealLogs: appState.mealLogs,
        activeDateKey,
        yesterdayDateKey,
      }),
    [appState.mealLogs, activeDateKey, yesterdayDateKey]
  );

  const quickFoodShortcuts = useMemo(
    () =>
      buildQuickFoodShortcuts({
        mealLogs: appState.mealLogs,
        habits: appState.habits,
        favoriteFoodKeys: appState.favoriteFoodKeys ?? [],
        recipes: appState.recipes,
        brands: appState.brands,
        mealSlot: activeMealSlot,
        limit: 10,
      }),
    [
      appState.mealLogs,
      appState.habits,
      appState.favoriteFoodKeys,
      appState.recipes,
      appState.brands,
      activeMealSlot,
    ]
  );

  const mealDraftTotals = useMemo(
    () => aggregateMealNutrients(mealDraftItems),
    [mealDraftItems]
  );

  const draftCompanionSuggestions = useMemo(
    () =>
      getCompanionSuggestions({
        userId: appState.profile.userId,
        mealSlot: activeMealSlot,
        currentItems: mealDraftItems.map((i) => ({
          sourceType: i.sourceType,
          sourceId: i.sourceId,
        })),
        habits: appState.habits,
        recipes: appState.recipes,
        brands: appState.brands,
        limit: 3,
      }),
    [
      appState.profile.userId,
      activeMealSlot,
      mealDraftItems,
      appState.habits,
      appState.recipes,
      appState.brands,
    ]
  );

  function appendLoggedMeal(meal: MealLog, extraBrand?: HouseholdBrand) {
    commitState((prev) => ({
      ...prev,
      ...(extraBrand ? { brands: [extraBrand, ...prev.brands] } : {}),
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
  }

  function handleToggleFavoriteFoodKey(foodKey: string) {
    commitState((prev) => {
      const cur = prev.favoriteFoodKeys ?? [];
      const exists = cur.includes(foodKey);
      return {
        ...prev,
        favoriteFoodKeys: exists ? cur.filter((k) => k !== foodKey) : [foodKey, ...cur],
      };
    });
  }

  function resolveApiBrandId(item: GenericFoodInventoryItem): string {
    return `api_${item.id.replace(/[^a-zA-Z0-9_]/g, "_")}`;
  }

  function handleToggleFavoriteGenericApiItem(item: GenericFoodInventoryItem) {
    if (item.foodRefId) {
      handleToggleFavoriteFoodKey(makeFoodKey("reference", item.foodRefId));
      return;
    }
    const brandId = resolveApiBrandId(item);
    const favKey = makeFoodKey("brand", brandId);
    commitState((prev) => {
      const curFavs = prev.favoriteFoodKeys ?? [];
      const alreadyStarred = curFavs.includes(favKey);
      const existsInBrands = prev.brands.some((b) => b.id === brandId);
      const savedBrand: HouseholdBrand = {
        id: brandId,
        householdId: prev.profile.kitchenId,
        brandName: item.brandName || item.sourceBadge,
        productName: item.name,
        category: "other",
        barcode: item.barcode,
        servingLabel: item.servingLabel,
        servingGrams: item.servingGrams,
        nutrientsPer100g: item.nutrientsPer100g,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...prev,
        brands: !existsInBrands && !alreadyStarred ? [savedBrand, ...prev.brands] : prev.brands,
        favoriteFoodKeys: alreadyStarred
          ? curFavs.filter((k) => k !== favKey)
          : [favKey, ...curFavs],
      };
    });
  }

  function addOrMergeDraftItem(incoming: MealLogItem, extraBrand?: HouseholdBrand) {
    if (extraBrand) {
      commitState((prev) =>
        prev.brands.some((b) => b.id === extraBrand.id)
          ? prev
          : { ...prev, brands: [extraBrand, ...prev.brands] }
      );
    }
    setMealDraftItems((prev) => {
      const idx = prev.findIndex(
        (x) =>
          x.sourceType === incoming.sourceType &&
          x.sourceId === incoming.sourceId &&
          x.unit === incoming.unit
      );
      if (idx < 0) return [...prev, incoming];
      return prev.map((it, i) => {
        if (i !== idx) return it;
        const step = it.unit === "g" || it.unit === "ml" ? incoming.confirmedQty : 1;
        const nextQty = round2(it.confirmedQty + step);
        const factor = nextQty / Math.max(0.01, it.confirmedQty);
        return {
          ...it,
          confirmedQty: nextQty,
          nutrientsSnapshot: scaleNutrients(it.nutrientsSnapshot, factor),
        };
      });
    });
  }

  function handleAddRecipeToDraftOrLog(recipe: HouseholdRecipe, immediate = false) {
    const snap = calculateRecipeServing({ recipe, quantity: 1, unit: "serving" });
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "recipe",
      sourceId: recipe.id,
      name: recipe.name,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    if (immediate) {
      const meal: MealLog = {
        id: `meal_${Date.now()}`,
        userId: appState.profile.userId,
        dateKey: activeDateKey,
        loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
        mealSlot: activeMealSlot,
        items: [item],
        totalNutrients: snap,
      };
      appendLoggedMeal(meal);
      flashNotice(`+${Math.round(snap.calories)} kcal`);
      return;
    }
    addOrMergeDraftItem(item);
  }

  function handleAddBrandToDraft(brand: HouseholdBrand) {
    const snap = calculateBrandServing({ brand, quantity: 1, unit: "serving" });
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: brand.productName,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    addOrMergeDraftItem(item);
  }

  function handleAddGenericApiItemToDraft(apiItem: GenericFoodInventoryItem) {
    const qty = apiItem.defaultUnit === "g" ? apiItem.servingGrams : 1;
    const snap = calculateGenericInventoryItemServing(apiItem, qty, apiItem.defaultUnit);

    if (apiItem.foodRefId) {
      const item: MealLogItem = {
        id: `item_${Date.now()}`,
        sourceType: "reference",
        sourceId: apiItem.foodRefId,
        name: apiItem.name,
        unit: apiItem.defaultUnit,
        confirmedQty: qty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: snap,
      };
      addOrMergeDraftItem(item);
      return;
    }

    const brandId = resolveApiBrandId(apiItem);
    const savedBrand: HouseholdBrand = {
      id: brandId,
      householdId: appState.profile.kitchenId,
      brandName: apiItem.brandName || apiItem.sourceBadge,
      productName: apiItem.name,
      category: "other",
      barcode: apiItem.barcode,
      servingLabel: apiItem.servingLabel,
      servingGrams: apiItem.servingGrams,
      nutrientsPer100g: apiItem.nutrientsPer100g,
      updatedAt: new Date().toISOString(),
    };
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brandId,
      name: apiItem.brandName ? `${apiItem.brandName} ${apiItem.name}` : apiItem.name,
      unit: apiItem.defaultUnit,
      confirmedQty: qty,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    addOrMergeDraftItem(item, savedBrand);
  }

  function handleScaleDraftItem(itemId: string, factor: number) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const nextQty = round2(Math.max(0.1, it.confirmedQty * factor));
        const effFactor = nextQty / Math.max(0.01, it.confirmedQty);
        return {
          ...it,
          confirmedQty: nextQty,
          userEdited: true,
          nutrientsSnapshot: scaleNutrients(it.nutrientsSnapshot, effFactor),
        };
      })
    );
  }

  function handleToggleDraftItemUnit(itemId: string) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const nextUnit: MealLogItem["unit"] = it.unit === "g" ? "serving" : "g";
        if (it.sourceType === "recipe") {
          const r = appState.recipes.find((x) => x.id === it.sourceId);
          if (!r) return it;
          const nextQty = nextUnit === "g" ? 250 : 1;
          return {
            ...it,
            unit: nextUnit,
            confirmedQty: nextQty,
            nutrientsSnapshot: calculateRecipeServing({ recipe: r, quantity: nextQty, unit: nextUnit }),
          };
        }
        if (it.sourceType === "brand") {
          const b = appState.brands.find((x) => x.id === it.sourceId);
          if (!b) return it;
          const nextQty = nextUnit === "g" ? b.servingGrams : 1;
          return {
            ...it,
            unit: nextUnit,
            confirmedQty: nextQty,
            nutrientsSnapshot: calculateBrandServing({ brand: b, quantity: nextQty, unit: nextUnit }),
          };
        }
        const ref = findFoodReferenceById(it.sourceId);
        if (!ref) return it;
        const inv = mapFoodRefToInventoryItem(ref);
        const nextQty = nextUnit === "g" ? inv.servingGrams : 1;
        const targetUnit = nextUnit === "g" ? "g" : inv.defaultUnit;
        return {
          ...it,
          unit: targetUnit,
          confirmedQty: nextQty,
          nutrientsSnapshot: calculateReferenceServing({
            foodRef: ref,
            quantity: nextQty,
            unit: targetUnit,
          }),
        };
      })
    );
  }

  function handleApplyDraftCorrectionText() {
    if (!draftCorrectionText.trim()) return;
    const result = applyFreeFormCorrectionToDraft(mealDraftItems, draftCorrectionText, {
      recipes: appState.recipes,
      brands: appState.brands,
    });
    setMealDraftItems(result.items);
    setDraftCorrectionText("");
    if (result.summary) flashNotice(result.summary);
  }

  function handleBuildDraftFromDescription() {
    const raw = describePhrase.trim();
    if (!raw) return;
    const parsed = analyzeMealOfflineSmart({
      userHint: raw,
      recipes: appState.recipes,
      brands: appState.brands,
    });
    if (parsed.items.length > 0) {
      setMealDraftItems(parsed.items);
      setDescribePhrase("");
      setFoodComposer("search");
      flashNotice(
        `Draft built (${parsed.items.length} item${parsed.items.length === 1 ? "" : "s"} · ${Math.round(parsed.totalNutrients.calories)} kcal)`
      );
      return;
    }
    setFoodQuery(raw);
    setDescribePhrase("");
    setFoodComposer("search");
    flashNotice("Searching food catalog...");
  }

  function handleAddCompanionToDraft(comp: CompanionSuggestion) {
    if (comp.sourceType === "recipe") {
      const r = appState.recipes.find((x) => x.id === comp.sourceId);
      if (!r) return;
      const qty = round2(comp.suggestedQty || 1);
      addOrMergeDraftItem({
        id: `item_${Date.now()}`,
        sourceType: "recipe",
        sourceId: r.id,
        name: r.name,
        unit: "serving",
        confirmedQty: qty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateRecipeServing({ recipe: r, quantity: qty, unit: "serving" }),
      });
    } else {
      const b = appState.brands.find((x) => x.id === comp.sourceId);
      if (!b) return;
      const qty = round2(comp.suggestedQty || 1);
      addOrMergeDraftItem({
        id: `item_${Date.now()}`,
        sourceType: "brand",
        sourceId: b.id,
        name: b.productName,
        unit: "serving",
        confirmedQty: qty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({ brand: b, quantity: qty, unit: "serving" }),
      });
    }
  }

  function handleCommitMealDraft() {
    if (mealDraftItems.length === 0) return;
    const formattedItems = mealDraftItems.map((it) => ({
      ...it,
      utensilId: undefined,
      name: formatItemDisplayLabel(it),
    }));
    const totals = aggregateMealNutrients(formattedItems);
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
      mealSlot: activeMealSlot,
      items: formattedItems,
      totalNutrients: totals,
    };
    appendLoggedMeal(meal);
    setMealDraftItems([]);
    setFoodQuery("");
    setDraftCorrectionText("");
    setFoodComposer("none");
    flashNotice(`+${Math.round(totals.calories)} kcal`);
  }

  function handleRepeatYesterdayMeals() {
    if (yesterdayRepeatCandidates.length === 0) return;
    const loggedIso = buildLoggedAtIso(activeDateKey, mealTimeHm);
    const clonedMeals: MealLog[] = yesterdayRepeatCandidates.map((m, idx) => ({
      ...m,
      id: `meal_rep_${Date.now()}_${idx}`,
      dateKey: activeDateKey,
      loggedAt: loggedIso,
      items: m.items.map((it, ii) => ({
        ...it,
        id: `item_rep_${Date.now()}_${idx}_${ii}`,
        utensilId: undefined,
        unit: it.unit === "utensil" ? "serving" : it.unit,
      })),
    }));

    commitState((prev) => {
      let nextHabits = prev.habits;
      for (const cm of clonedMeals) {
        nextHabits = updateHabitsFromMeal(nextHabits, cm);
      }
      return {
        ...prev,
        mealLogs: [...clonedMeals, ...prev.mealLogs],
        habits: nextHabits,
      };
    });

    const totalAddedKcal = Math.round(
      clonedMeals.reduce((s, m) => s + m.totalNutrients.calories, 0)
    );
    flashNotice(`Repeated +${totalAddedKcal} kcal`);
  }

  function handleLogQuickShortcut(shortcut: RecentFoodShortcut) {
    const clonedItem: MealLogItem = {
      ...shortcut.lastItem,
      id: `item_${Date.now()}`,
      utensilId: undefined,
      unit: shortcut.lastItem.unit === "utensil" ? "serving" : shortcut.lastItem.unit,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
      mealSlot: activeMealSlot,
      items: [clonedItem],
      totalNutrients: clonedItem.nutrientsSnapshot,
    };
    appendLoggedMeal(meal);
    flashNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  function handleQuickFallbackLog() {
    const title = foodQuery.trim();
    const p = Math.max(0, Number.parseFloat(fallbackProt) || 0);
    const rawKcal = Number.parseFloat(fallbackKcal);
    const kcal =
      Number.isFinite(rawKcal) && rawKcal > 0 ? rawKcal : Math.max(50, Math.round(p * 4));
    if (!title || kcal <= 0) return;

    const brand: HouseholdBrand = {
      id: `quick_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Quick Add",
      productName: title,
      category: "other",
      servingLabel: "1 serving (100g)",
      servingGrams: 100,
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: kcal,
        proteinG: p,
      },
      updatedAt: new Date().toISOString(),
    };
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: `${brand.productName} (1 serving)`,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: true,
      nutrientsSnapshot: brand.nutrientsPer100g,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
      mealSlot: activeMealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };
    appendLoggedMeal(meal, brand);
    setFoodQuery("");
    setFallbackKcal("");
    setFallbackProt("");
    setFoodComposer("none");
    flashNotice(`+${Math.round(kcal)} kcal`);
  }

  // ---------------------------------------------------------------------------
  // Prepared Meal Builder ("Meals We Prepare") Handlers
  // ---------------------------------------------------------------------------

  function openNewPreparedMealModal() {
    setEditingRecipeId(null);
    setPrepMealName("");
    setPrepCookingMethod("saute");
    setPrepServingsMade("4");
    setPrepCookedToday(true);
    setPrepIngredients([]);
    setPrepIngQuery("");
    setPrepIngUnit("g");
    setPrepIngQty("100");
    setShowPreparedMealModal(true);
  }

  function openEditPreparedMealModal(recipe: HouseholdRecipe) {
    setEditingRecipeId(recipe.id);
    setPrepMealName(recipe.name);
    setPrepCookingMethod(recipe.cookingMethod);
    setPrepServingsMade(
      String(
        recipe.yieldType === "pieces"
          ? Math.max(1, Math.round(recipe.yieldAmount))
          : Math.max(1, Math.round(recipe.yieldUtensilCount ?? 1))
      )
    );
    setPrepCookedToday(recipe.cookedToday);
    setPrepIngredients(recipe.ingredients);
    setPrepIngQuery("");
    setPrepIngUnit("g");
    setPrepIngQty("100");
    setShowPreparedMealModal(true);
  }

  const prepIngredientHits = useMemo(() => {
    const q = prepIngQuery.trim();
    const local = searchGenericFoodInventoryLocal(q, 10);
    if (prepRemoteHits.length === 0) return local;
    const seen = new Set<string>();
    const merged: GenericFoodInventoryItem[] = [];
    for (const it of [...local, ...prepRemoteHits]) {
      const k = `${(it.brandName ?? "").toLowerCase()}::${it.name.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(it);
      if (merged.length >= 12) break;
    }
    return merged;
  }, [prepIngQuery, prepRemoteHits]);

  function handleAddIngredientToPreparedMeal(hit: GenericFoodInventoryItem) {
    const qty = Math.max(0.1, Number.parseFloat(prepIngQty) || (prepIngUnit === "g" ? 100 : 1));
    const localRef = hit.foodRefId ? findFoodReferenceById(hit.foodRefId) : undefined;
    const grams = resolveIngredientGrams(qty, prepIngUnit, localRef, undefined, hit.servingGrams);

    const ing: RecipeIngredient = {
      id: `ing_${Date.now()}_${prepIngredients.length}`,
      ...(hit.foodRefId ? { foodRefId: hit.foodRefId } : {}),
      name: hit.brandName ? `${hit.brandName} ${hit.name}` : hit.name,
      quantity: round2(qty),
      unit: prepIngUnit,
      grams,
      nutrientsPer100g: hit.nutrientsPer100g,
    };
    setPrepIngredients((prev) => [...prev, ing]);
    setPrepIngQuery("");
  }

  function handleStepPreparedIngredientQty(ingId: string, direction: -1 | 1) {
    setPrepIngredients((prev) =>
      prev.map((ing) => {
        if (ing.id !== ingId) return ing;
        const isMassOrVol = ing.unit === "g" || ing.unit === "ml";
        const delta = isMassOrVol ? 25 * direction : 0.5 * direction;
        const minQty = isMassOrVol ? 5 : 0.25;
        const nextQty = round2(Math.max(minQty, ing.quantity + delta));
        const nextGrams = isMassOrVol
          ? nextQty
          : round1((ing.grams / Math.max(0.01, ing.quantity)) * nextQty);
        return {
          ...ing,
          quantity: nextQty,
          grams: Math.max(1, nextGrams),
        };
      })
    );
  }

  const preparedMealLivePreview = useMemo(() => {
    const safeServings = Math.max(1, Math.round(Number.parseFloat(prepServingsMade) || 4));
    const calc = calculateRecipeNutrition({
      ingredients: prepIngredients,
      cookingMethod: prepCookingMethod,
      yieldType: "pieces",
      yieldAmount: safeServings,
      brands: appState.brands,
    });
    return {
      safeServings,
      perServing: calc.nutrientsPerBaseUnit,
      batch: calc.totalBatchNutrients,
    };
  }, [prepIngredients, prepCookingMethod, prepServingsMade, appState.brands]);

  function handleSavePreparedMeal(alsoLogOneServing = false) {
    if (!prepMealName.trim() || prepIngredients.length === 0) {
      flashNotice("Add a meal name and at least 1 ingredient");
      return;
    }
    const recipe = buildCalibratedRecipe({
      id: editingRecipeId ?? `rec_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: prepMealName.trim(),
      category: "protein_main",
      cookingMethod: prepCookingMethod,
      ingredients: prepIngredients,
      yieldType: "pieces",
      yieldAmount: preparedMealLivePreview.safeServings,
      cookedToday: prepCookedToday,
      brands: appState.brands,
    });

    commitState((prev) => {
      const exists = prev.recipes.some((r) => r.id === recipe.id);
      const nextRecipes = exists
        ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r))
        : [recipe, ...prev.recipes];

      if (!alsoLogOneServing) {
        return { ...prev, recipes: nextRecipes };
      }

      const snap = calculateRecipeServing({ recipe, quantity: 1, unit: "serving" });
      const item: MealLogItem = {
        id: `item_${Date.now()}`,
        sourceType: "recipe",
        sourceId: recipe.id,
        name: `${recipe.name} (1 serving)`,
        unit: "serving",
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: snap,
      };
      const meal: MealLog = {
        id: `meal_${Date.now()}`,
        userId: prev.profile.userId,
        dateKey: activeDateKey,
        loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
        mealSlot: activeMealSlot,
        items: [item],
        totalNutrients: snap,
      };
      return {
        ...prev,
        recipes: nextRecipes,
        mealLogs: [meal, ...prev.mealLogs],
        habits: updateHabitsFromMeal(prev.habits, meal),
      };
    });

    setShowPreparedMealModal(false);
    flashNotice(
      alsoLogOneServing
        ? `Saved & logged ${recipe.name}`
        : `Saved ${recipe.name}`
    );
  }

  function handleToggleRecipePreparedToday(recipeId: string) {
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.map((r) =>
        r.id === recipeId
          ? {
              ...r,
              cookedToday: !r.cookedToday,
              cookedTodayDate: !r.cookedToday ? activeDateKey : undefined,
            }
          : r
      ),
    }));
  }

  // ---------------------------------------------------------------------------
  // Custom Food & Barcode Lookup Handlers
  // ---------------------------------------------------------------------------

  const customMealAtwater = useMemo(
    () =>
      validateOrEstimateAtwaterCalories({
        caloriesInput: Number.parseFloat(customMealKcal) || undefined,
        proteinG: Number.parseFloat(customMealProt) || 0,
        carbsG: Number.parseFloat(customMealCarb) || 0,
        fatG: Number.parseFloat(customMealFat) || 0,
      }),
    [customMealKcal, customMealProt, customMealCarb, customMealFat]
  );

  const kitchenBrandAtwater = useMemo(
    () =>
      validateOrEstimateAtwaterCalories({
        caloriesInput: Number.parseFloat(newBrandKcal) || undefined,
        proteinG: Number.parseFloat(newBrandProt) || 0,
        carbsG: Number.parseFloat(newBrandCarb) || 0,
        fatG: Number.parseFloat(newBrandFat) || 0,
      }),
    [newBrandKcal, newBrandProt, newBrandCarb, newBrandFat]
  );

  async function handleLookupBarcode() {
    const clean = barcodeInput.replace(/[^0-9]/g, "");
    if (clean.length < 6) {
      flashNotice("Enter a valid UPC/EAN barcode");
      return;
    }
    setIsLookingUpBarcode(true);
    try {
      const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/lookup-barcode`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: clean }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        draft?: ParsedBrandDraft;
      };
      if (!res.ok || !data.ok || !data.draft) {
        flashNotice(data.error || "Barcode not found");
        return;
      }
      const d = data.draft;
      const factor = d.servingGrams / 100;
      const combinedTitle =
        d.brandName && !d.productName.toLowerCase().includes(d.brandName.toLowerCase())
          ? `${d.brandName} ${d.productName}`
          : d.productName;
      setNewBrandName(combinedTitle.trim());
      setNewBrandGrams(String(Math.round(d.servingGrams)));
      setNewBrandKcal(String(Math.round(d.nutrientsPer100g.calories * factor)));
      setNewBrandProt(String(round1(d.nutrientsPer100g.proteinG * factor)));
      setNewBrandCarb(String(round1(d.nutrientsPer100g.carbsG * factor)));
      setNewBrandFat(String(round1(d.nutrientsPer100g.fatG * factor)));
      flashNotice("Barcode loaded — review & Save");
    } catch {
      flashNotice("Offline or barcode lookup failed");
    } finally {
      setIsLookingUpBarcode(false);
    }
  }

  function handleAddCustomMeal() {
    const kcal = customMealAtwater.effectiveCalories;
    if (!customMealName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const p = Number.parseFloat(customMealProt) || 0;
    const c = Number.parseFloat(customMealCarb) || 0;
    const f = Number.parseFloat(customMealFat) || 0;

    const brand: HouseholdBrand = {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom",
      productName: customMealName.trim(),
      category: "other",
      servingLabel: "1 serving (100g)",
      servingGrams: 100,
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: kcal,
        proteinG: p,
        carbsG: c,
        fatG: f,
      },
      updatedAt: new Date().toISOString(),
    };

    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: `${brand.productName} (1 serving)`,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: true,
      nutrientsSnapshot: brand.nutrientsPer100g,
    };

    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeHm),
      mealSlot: activeMealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };

    appendLoggedMeal(meal, brand);
    setCustomMealName("");
    setCustomMealKcal("");
    setCustomMealProt("");
    setCustomMealCarb("");
    setCustomMealFat("");
    setFoodComposer("none");
    flashNotice(`+${Math.round(kcal)} kcal`);
  }

  function handleScaleMeal(mealId: string, factor: number) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          const nextQty = round2(it.confirmedQty * factor);
          const updated: MealLogItem = {
            ...it,
            utensilId: undefined,
            unit: it.unit === "utensil" ? "serving" : it.unit,
            confirmedQty: nextQty,
            nutrientsSnapshot: scaleNutrients(it.nutrientsSnapshot, factor),
          };
          return {
            ...updated,
            name: formatItemDisplayLabel(updated),
          };
        });
        return {
          ...m,
          items: nextItems,
          totalNutrients: aggregateMealNutrients(nextItems),
        };
      }),
    }));
  }

  function handleChangeMealSlot(mealId: string, nextSlot: MealSlot) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) =>
        m.id === mealId ? { ...m, mealSlot: nextSlot } : m
      ),
    }));
  }

  function handleApplyMealItemQty(mealId: string, itemId: string) {
    const raw = editingItemQtyDrafts[itemId];
    const nextQty = Number.parseFloat(raw ?? "");
    if (!Number.isFinite(nextQty) || nextQty <= 0) return;

    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          if (it.id !== itemId) return it;
          const factor = nextQty / Math.max(0.01, it.confirmedQty);
          const cleanUnit: MealLogItem["unit"] =
            it.unit === "utensil" ? "serving" : it.unit;
          const updated: MealLogItem = {
            ...it,
            utensilId: undefined,
            unit: cleanUnit,
            confirmedQty: round2(nextQty),
            userEdited: true,
            nutrientsSnapshot: scaleNutrients(it.nutrientsSnapshot, factor),
          };
          return {
            ...updated,
            name: formatItemDisplayLabel(updated),
          };
        });
        return {
          ...m,
          items: nextItems,
          totalNutrients: aggregateMealNutrients(nextItems),
        };
      }),
    }));
    flashNotice("Updated portion");
  }

  function handleRemoveMealItem(mealId: string, itemId: string) {
    commitState((prev) => {
      const target = prev.mealLogs.find((m) => m.id === mealId);
      if (!target) return prev;
      if (target.items.length <= 1) {
        return {
          ...prev,
          mealLogs: prev.mealLogs.filter((m) => m.id !== mealId),
        };
      }
      return {
        ...prev,
        mealLogs: prev.mealLogs.map((m) => {
          if (m.id !== mealId) return m;
          const nextItems = m.items.filter((i) => i.id !== itemId);
          return {
            ...m,
            items: nextItems,
            totalNutrients: aggregateMealNutrients(nextItems),
          };
        }),
      };
    });
  }

  const isConfirmedCompleteToday = (appState.confirmedLowCalorieDateKeys ?? []).includes(
    activeDateKey
  );
  const isMarkedIncompleteToday = (appState.incompleteLogDateKeys ?? []).includes(
    activeDateKey
  );

  function handleSetLogCompleteness(status: "complete" | "incomplete") {
    commitState((prev) => {
      const conf = new Set(prev.confirmedLowCalorieDateKeys ?? []);
      const inc = new Set(prev.incompleteLogDateKeys ?? []);
      if (status === "complete") {
        if (conf.has(activeDateKey)) {
          conf.delete(activeDateKey);
        } else {
          conf.add(activeDateKey);
          inc.delete(activeDateKey);
        }
      } else if (inc.has(activeDateKey)) {
        inc.delete(activeDateKey);
      } else {
        inc.add(activeDateKey);
        conf.delete(activeDateKey);
      }
      return {
        ...prev,
        confirmedLowCalorieDateKeys: Array.from(conf),
        incompleteLogDateKeys: Array.from(inc),
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Activity & Burn + Editable Burn Overrides
  // ---------------------------------------------------------------------------

  const supportsDistanceKm = actType === "run" || actType === "walk" || actType === "cycle";
  const parsedActDistanceKm = useMemo(() => {
    if (!supportsDistanceKm) return undefined;
    const d = Number.parseFloat(actDistanceKm);
    return Number.isFinite(d) && d > 0 ? round2(d) : undefined;
  }, [supportsDistanceKm, actDistanceKm]);

  const estimatedActivityKcal = useMemo(() => {
    const mins = Math.max(1, Number.parseFloat(actMinutes) || 30);
    return estimateExtraActivityBurn({
      activityType: actType,
      durationMinutes: mins,
      weightKg: ledger.currentWeightKg || 78,
      intensity: actIntensity,
      distanceKm: parsedActDistanceKm,
    });
  }, [actType, actMinutes, actIntensity, ledger.currentWeightKg, parsedActDistanceKm]);

  const effectiveActivityKcal = useMemo(() => {
    const manual = Number.parseFloat(actKcalOverride);
    if (Number.isFinite(manual) && manual >= 0) return Math.round(manual);
    return estimatedActivityKcal;
  }, [actKcalOverride, estimatedActivityKcal]);

  const activeDateActivities = useMemo(
    () => (appState.extraActivities ?? []).filter((a) => a.dateKey === activeDateKey),
    [appState.extraActivities, activeDateKey]
  );

  const activeDateHevyWorkouts = useMemo(
    () => appState.hevyWorkouts.filter((w) => w.start_time.slice(0, 10) === activeDateKey),
    [appState.hevyWorkouts, activeDateKey]
  );

  function computeSingleHevyWorkoutBurn(wk: HevyWorkout): {
    effectiveKcal: number;
    autoKcal: number;
    isOverridden: boolean;
  } {
    const autoKcal = Math.round(
      analyzeHevyWorkoutEnergy({
        workout: wk,
        bodyWeightKg: ledger.currentWeightKg || 78,
        templatesById: mergedTemplatesById,
      }).estimatedNetLiftBurnKcal
    );
    const ov = appState.hevyWorkoutBurnOverrides?.[wk.id];
    if (typeof ov === "number" && Number.isFinite(ov) && ov >= 0) {
      return { effectiveKcal: Math.round(ov), autoKcal, isOverridden: true };
    }
    return { effectiveKcal: autoKcal, autoKcal, isOverridden: false };
  }

  function handleSaveEditedBurn() {
    if (!editingBurnTarget) return;
    const kcal = Math.max(0, Math.round(Number.parseFloat(editingBurnKcalDraft) || 0));
    if (editingBurnTarget.kind === "hevy") {
      commitState((prev) => ({
        ...prev,
        hevyWorkoutBurnOverrides: {
          ...(prev.hevyWorkoutBurnOverrides ?? {}),
          [editingBurnTarget.id]: kcal,
        },
      }));
    } else {
      commitState((prev) => ({
        ...prev,
        extraActivities: (prev.extraActivities ?? []).map((a) =>
          a.id === editingBurnTarget.id ? { ...a, caloriesBurned: kcal } : a
        ),
      }));
    }
    setEditingBurnTarget(null);
    flashNotice(`Updated burn to ${kcal} kcal`);
  }

  function handleResetHevyBurnOverride(workoutId: string) {
    commitState((prev) => {
      const nextMap = { ...(prev.hevyWorkoutBurnOverrides ?? {}) };
      delete nextMap[workoutId];
      return { ...prev, hevyWorkoutBurnOverrides: nextMap };
    });
    setEditingBurnTarget(null);
    flashNotice("Restored auto Hevy burn");
  }

  function handleAddActivity() {
    const mins = Math.max(1, Math.round(Number.parseFloat(actMinutes) || 30));
    const label = ACTIVITY_OPTIONS.find((o) => o.type === actType)?.label ?? "Activity";
    const entry: ExtraActivityLog = {
      id: `act_${Date.now()}`,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      activityType: actType,
      title: label,
      durationMinutes: mins,
      intensity: actIntensity,
      ...(parsedActDistanceKm ? { distanceKm: parsedActDistanceKm } : {}),
      caloriesBurned: effectiveActivityKcal,
    };
    commitState((prev) => ({
      ...prev,
      extraActivities: [entry, ...(prev.extraActivities ?? [])],
    }));
    setActKcalOverride("");
    setActDistanceKm("");
    setShowActivityComposer(false);
    flashNotice(`+${effectiveActivityKcal} kcal burn`);
  }

  // ---------------------------------------------------------------------------
  // Tab 2 — Plan: Weekday-Mapped 7-Day Schedule, Hevy Routines First & "+ New"
  // ---------------------------------------------------------------------------

  const selectedPlanDay = useMemo(
    () =>
      weeklyPlanDays.find((d) => d.weekdayKey === selectedPlanWeekday) ??
      weeklyPlanDays[0]!,
    [weeklyPlanDays, selectedPlanWeekday]
  );

  const fallbackDayRoutine = useMemo(
    () =>
      recommendJourneyRoutine({
        state: appState,
        ledger,
        dateKey: selectedPlanDay?.dateKey ?? activeDateKey,
        catalog: mergedExerciseCatalog,
        templatesById: mergedTemplatesById,
        exerciseHistoryById,
        dayOffset: 0,
      }),
    [
      appState,
      ledger,
      selectedPlanDay,
      activeDateKey,
      mergedExerciseCatalog,
      mergedTemplatesById,
      exerciseHistoryById,
    ]
  );

  const activeSavedRoutine =
    appState.hevyRoutines[
      Math.min(savedRoutineIdx, Math.max(0, appState.hevyRoutines.length - 1))
    ];

  const activeWeekRoutine = selectedPlanDay?.routine ?? fallbackDayRoutine;

  const displayedExercises: SuggestedRoutineExerciseItem[] = useMemo(() => {
    if (planViewMode === "new") {
      return newRoutineRows;
    }
    if (planViewMode === "saved" && activeSavedRoutine) {
      return activeSavedRoutine.exercises.map((ex) => {
        const workingSets = ex.sets.filter((s) => s.type !== "warmup");
        const refSet = workingSets[0] ?? ex.sets[0];
        return {
          templateId: ex.exercise_template_id,
          title:
            ex.title ??
            mergedTemplatesById[ex.exercise_template_id]?.title ??
            ex.exercise_template_id,
          sets: Math.max(1, workingSets.length || ex.sets.length),
          repStart: refSet?.rep_range?.start ?? refSet?.reps ?? 8,
          repEnd: refSet?.rep_range?.end ?? refSet?.reps ?? 10,
          restSeconds: ex.rest_seconds ?? 120,
        };
      });
    }
    if (!selectedPlanDay?.isLiftDay) {
      return [];
    }
    return editedWeekdayRows[selectedPlanWeekday] ?? activeWeekRoutine.exercises;
  }, [
    planViewMode,
    newRoutineRows,
    activeSavedRoutine,
    selectedPlanDay,
    editedWeekdayRows,
    selectedPlanWeekday,
    activeWeekRoutine,
    mergedTemplatesById,
  ]);

  const totalWorkingSets = displayedExercises.reduce((acc, e) => acc + e.sets, 0);
  const liveMinutes = useMemo(
    () => estimateRoutineDurationMinutes(displayedExercises),
    [displayedExercises]
  );

  function updateRoutineExercises(
    fn: (rows: SuggestedRoutineExerciseItem[]) => SuggestedRoutineExerciseItem[]
  ) {
    if (planViewMode === "new") {
      setNewRoutineRows(fn);
      return;
    }
    if (planViewMode === "saved" && activeSavedRoutine) {
      commitState((prev) => ({
        ...prev,
        hevyRoutines: prev.hevyRoutines.map((r) => {
          if (r.id !== activeSavedRoutine.id) return r;
          const updated = fn(displayedExercises);
          return {
            ...r,
            exercises: updated.map((row, idx) => {
              const prevEx =
                r.exercises[idx]?.exercise_template_id === row.templateId
                  ? r.exercises[idx]
                  : r.exercises.find((e) => e.exercise_template_id === row.templateId);
              const warmupSets = (prevEx?.sets ?? []).filter((s) => s.type === "warmup");
              const prevWorking = (prevEx?.sets ?? []).filter((s) => s.type !== "warmup");
              const fallbackWeightKg =
                prevWorking.length > 0
                  ? (prevWorking[prevWorking.length - 1]?.weight_kg ?? null)
                  : null;
              const workingSets = Array.from({ length: row.sets }, (_, si) => {
                const existingSet = prevWorking[si];
                return {
                  type:
                    existingSet?.type && existingSet.type !== "warmup"
                      ? existingSet.type
                      : ("normal" as const),
                  weight_kg:
                    existingSet !== undefined
                      ? (existingSet.weight_kg ?? null)
                      : fallbackWeightKg,
                  reps: row.repEnd,
                  rep_range: { start: row.repStart, end: row.repEnd },
                };
              });
              const combinedSets = [...warmupSets, ...workingSets].map((s, sIdx) => ({
                ...s,
                index: sIdx,
              }));
              return {
                index: idx,
                title: row.title,
                exercise_template_id: row.templateId,
                superset_id: prevEx?.superset_id ?? null,
                rest_seconds: row.restSeconds || 120,
                pinned_notes: prevEx?.pinned_notes ?? [],
                sets: combinedSets,
              };
            }),
          };
        }),
      }));
      return;
    }
    setEditedWeekdayRows((prev) => ({
      ...prev,
      [selectedPlanWeekday]: fn(displayedExercises),
    }));
  }

  function handleResetEditedWeekdayRoutine() {
    setEditedWeekdayRows((prev) => {
      const next = { ...prev };
      delete next[selectedPlanWeekday];
      return next;
    });
    flashNotice("Reset to calibrated session");
  }

  function handleSwapExercise(rowIdx: number) {
    const row = displayedExercises[rowIdx];
    if (!row) return;
    const primary = mergedTemplatesById[row.templateId]?.primary_muscle_group;
    const used = new Set(displayedExercises.map((e) => e.templateId));
    const pick =
      mergedExerciseCatalog.find(
        (t) => t.primary_muscle_group === primary && !used.has(t.id)
      ) ??
      mergedExerciseCatalog.find(
        (t) => t.primary_muscle_group === primary && t.id !== row.templateId
      );
    if (!pick) return;
    updateRoutineExercises((list) =>
      list.map((it, i) =>
        i === rowIdx ? { ...it, templateId: pick.id, title: pick.title } : it
      )
    );
    flashNotice(`Swapped to ${pick.title}`);
  }

  function resolveCurrentRoutineTitle(): string {
    if (planViewMode === "new") {
      return newRoutineTitle.trim() || "Custom Session";
    }
    if (planViewMode === "saved" && activeSavedRoutine) {
      return activeSavedRoutine.title;
    }
    return `${activeWeekRoutine.sessionTitle} (${WEEKDAY_SHORT_LABELS[selectedPlanWeekday]})`;
  }

  function handleSaveLocalRoutineDraft() {
    if (!displayedExercises.length) return;
    const title = resolveCurrentRoutineTitle();
    const newRoutine: HevyRoutine = {
      id: `rt_${Date.now()}`,
      title,
      folder_id: null,
      exercises: displayedExercises.map((row, idx) => ({
        index: idx,
        title: row.title,
        exercise_template_id: row.templateId,
        rest_seconds: row.restSeconds || 120,
        pinned_notes: row.note
          ? [
              {
                id: `note_${Date.now()}_${idx}`,
                content: `[CutBulk AI] ${row.note}`,
                created_at: new Date().toISOString(),
              },
            ]
          : [],
        sets: Array.from({ length: row.sets }, (_, si) => ({
          index: si,
          type: "normal" as const,
          weight_kg: null,
          reps: row.repEnd,
          rep_range: { start: row.repStart, end: row.repEnd },
        })),
      })),
    };
    commitState((prev) => ({
      ...prev,
      hevyRoutines: [newRoutine, ...prev.hevyRoutines],
    }));
    setPlanViewMode("saved");
    setSavedRoutineIdx(0);
    flashNotice("Saved local routine draft");
  }

  function buildRoutineConversionPlan(params: {
    title: string;
    exercises: SuggestedRoutineExerciseItem[];
    adaptationLabel: string;
    existingRemoteId?: string;
    sourceSavedRoutine?: HevyRoutine;
  }): RoutineConversionPlan {
    const {
      title,
      exercises,
      adaptationLabel,
      existingRemoteId,
      sourceSavedRoutine,
    } = params;
    const estMins = estimateRoutineDurationMinutes(exercises);
    return {
      ...(existingRemoteId ? { sourceRoutineId: existingRemoteId } : {}),
      title,
      targetPhase: phase,
      estimatedDurationMinutes: Math.max(20, estMins),
      exerciseDiffs: exercises.map((ex) => {
        const prevEx = sourceSavedRoutine?.exercises.find(
          (e) => e.exercise_template_id === ex.templateId
        );
        const warmupCount = (prevEx?.sets ?? []).filter((s) => s.type === "warmup").length;
        return {
          exerciseTemplateId: ex.templateId,
          exerciseTitle: ex.title,
          primaryMuscle:
            mergedTemplatesById[ex.templateId]?.primary_muscle_group ?? "other",
          beforeWorkingSets: ex.sets,
          afterWorkingSets: ex.sets,
          warmupSetsPreserved: warmupCount,
          beforeRepRange: `${ex.repStart}-${ex.repEnd}`,
          afterRepRange: `${ex.repStart}-${ex.repEnd}`,
          restSeconds: ex.restSeconds || 120,
          coachingNote: ex.note || adaptationLabel,
          changeReason: adaptationLabel,
        };
      }),
      hevyWritePayload: {
        routine: {
          title,
          folder_id: null,
          notes: null,
          exercises: exercises.map((ex) => {
            const prevEx = sourceSavedRoutine?.exercises.find(
              (e) => e.exercise_template_id === ex.templateId
            );
            const warmups = (prevEx?.sets ?? [])
              .filter((s) => s.type === "warmup")
              .map((s) => ({
                type: "warmup" as const,
                weight_kg: s.weight_kg ?? null,
                reps: s.reps ?? null,
                rep_range:
                  s.rep_range &&
                  typeof s.rep_range.start === "number" &&
                  typeof s.rep_range.end === "number"
                    ? { start: s.rep_range.start, end: s.rep_range.end }
                    : null,
              }));
            const prevWorking = (prevEx?.sets ?? []).filter((s) => s.type !== "warmup");
            const fallbackWeightKg =
              prevWorking.length > 0
                ? (prevWorking[prevWorking.length - 1]?.weight_kg ?? null)
                : null;
            const workingSets = Array.from({ length: ex.sets }, (_, si) => {
              const existingSet = prevWorking[si];
              return {
                type:
                  existingSet?.type && existingSet.type !== "warmup"
                    ? existingSet.type
                    : ("normal" as const),
                weight_kg:
                  existingSet !== undefined
                    ? (existingSet.weight_kg ?? null)
                    : fallbackWeightKg,
                reps: ex.repEnd,
                rep_range: { start: ex.repStart, end: ex.repEnd },
              };
            });
            return {
              exercise_template_id: ex.templateId,
              superset_id: prevEx?.superset_id ?? null,
              rest_seconds: ex.restSeconds || 120,
              pinned_notes: ex.note ? [{ content: `[CutBulk AI] ${ex.note}` }] : [],
              sets: [...warmups, ...workingSets],
            };
          }),
        },
      },
    };
  }

  async function submitRoutinePlansToHevy(
    plans: RoutineConversionPlan[],
    replaceRoutineId?: string
  ) {
    if (plans.length === 0 || !isHevyConnected) return;
    setIsPushingRoutine(true);
    try {
      const allHaveRemoteIds =
        !replaceRoutineId && plans.every((p) => Boolean(p.sourceRoutineId));
      const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/hevy/routines/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
        },
        body: JSON.stringify({
          mode:
            replaceRoutineId || allHaveRemoteIds ? "update_in_place" : "create_folder",
          folderTitle: "[CutBulk AI]",
          reason:
            phase === "cut"
              ? "cut_conversion"
              : phase === "lean_bulk"
                ? "bulk_conversion"
                : "ai_new_split",
          ...(replaceRoutineId ? { replaceRoutineId } : {}),
          ...(hevyDevApiKey ? { devApiKey: hevyDevApiKey } : {}),
          plans,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
        existingRoutines?: Array<{ id: string; title: string }>;
        syncedRoutines?: HevyRoutine[];
      };

      if (res.status === 403 && data.code === "ROUTINE_LIMIT_EXCEEDED_403") {
        setPendingReplaceRoutines(data.existingRoutines ?? []);
        flashNotice("Free Hevy 4-routine cap — pick one to replace");
        return;
      }

      if (!res.ok || !data.ok) {
        flashNotice(data.error || "Could not sync routine to Hevy");
        return;
      }

      setPendingReplaceRoutines([]);
      const syncedList = Array.isArray(data.syncedRoutines) ? data.syncedRoutines : [];
      if (syncedList.length > 0) {
        const syncedIds = new Set(syncedList.map((sr) => sr.id));
        commitState((prev) => ({
          ...prev,
          hevyRoutines: [
            ...syncedList,
            ...prev.hevyRoutines.filter((r) => !syncedIds.has(r.id)),
          ],
        }));
        if (planViewMode === "new") {
          setPlanViewMode("week");
        }
      }
      flashNotice(
        plans.length > 1
          ? `Synced ${plans.length} lift sessions to Hevy`
          : "Synced routine to Hevy"
      );
    } catch {
      flashNotice("Network error pushing routine");
    } finally {
      setIsPushingRoutine(false);
    }
  }

  async function handlePushRoutineToHevy(replaceRoutineId?: string) {
    if (!displayedExercises.length || !isHevyConnected) return;
    const title = resolveCurrentRoutineTitle();
    const existingRemoteId =
      replaceRoutineId ??
      (planViewMode === "new"
        ? undefined
        : planViewMode === "saved" &&
            activeSavedRoutine &&
            !activeSavedRoutine.id.startsWith("rt_")
          ? activeSavedRoutine.id
          : activeWeekRoutine.sourceHevyRoutineId &&
              !activeWeekRoutine.sourceHevyRoutineId.startsWith("rt_")
            ? activeWeekRoutine.sourceHevyRoutineId
            : undefined);

    const sourceSavedRoutine =
      existingRemoteId
        ? appState.hevyRoutines.find((r) => r.id === existingRemoteId)
        : planViewMode === "saved"
          ? activeSavedRoutine
          : undefined;

    const adaptationLabel =
      planViewMode === "new" ? "Custom lifter routine" : activeWeekRoutine.adaptationTag;

    const plan = buildRoutineConversionPlan({
      title,
      exercises: displayedExercises,
      adaptationLabel,
      existingRemoteId,
      sourceSavedRoutine,
    });
    await submitRoutinePlansToHevy([plan], replaceRoutineId);
  }

  async function handlePushAllWeekLiftDaysToHevy() {
    if (!isHevyConnected) return;
    const seenKeys = new Set<string>();
    const plans: RoutineConversionPlan[] = [];

    for (const day of weeklyPlanDays) {
      if (!day.isLiftDay || !day.routine) continue;
      const dayRoutine = day.routine;
      const customRows = editedWeekdayRows[day.weekdayKey];
      const rows = customRows ?? dayRoutine.exercises;
      if (rows.length === 0) continue;

      const remoteSourceId =
        dayRoutine.sourceHevyRoutineId && !dayRoutine.sourceHevyRoutineId.startsWith("rt_")
          ? dayRoutine.sourceHevyRoutineId
          : undefined;

      const dedupeKey = customRows
        ? `edited:${day.weekdayKey}`
        : remoteSourceId
          ? `src:${remoteSourceId}`
          : `title:${dayRoutine.sessionTitle.trim().toLowerCase()}`;

      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const sourceSavedRoutine = remoteSourceId
        ? appState.hevyRoutines.find((r) => r.id === remoteSourceId)
        : undefined;

      const title =
        remoteSourceId && !customRows
          ? dayRoutine.sessionTitle
          : customRows
            ? `${dayRoutine.sessionTitle} (${day.shortLabel})`
            : dayRoutine.sessionTitle;

      plans.push(
        buildRoutineConversionPlan({
          title,
          exercises: rows,
          adaptationLabel: dayRoutine.adaptationTag,
          existingRemoteId: customRows ? undefined : remoteSourceId,
          sourceSavedRoutine,
        })
      );
    }

    if (plans.length === 0) {
      flashNotice("No lift-day exercises to sync");
      return;
    }
    await submitRoutinePlansToHevy(plans);
  }

  function handleLogOfflineSessionBurn() {
    if (!displayedExercises.length) return;
    const estBurn = Math.max(60, Math.round(liveMinutes * 5.2));
    const entry: ExtraActivityLog = {
      id: `lift_session_${Date.now()}`,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      activityType: "other",
      title: `Session Burn · ${resolveCurrentRoutineTitle()}`,
      durationMinutes: Math.max(15, liveMinutes),
      intensity: "moderate",
      caloriesBurned: estBurn,
    };
    commitState((prev) => ({
      ...prev,
      extraActivities: [entry, ...(prev.extraActivities ?? [])],
    }));
    flashNotice(`+${estBurn} kcal session burn logged`);
  }

  // ---------------------------------------------------------------------------
  // Tab 3 — Progress: Plan Adjustment Handlers & SVG Chart Geometry
  // ---------------------------------------------------------------------------

  function handleExtendPlanTimeline(addWeeks: number) {
    commitState((prev) => {
      const nextWeeks = Math.min(104, (prev.phaseConfig.targetDurationWeeks ?? 26) + addWeeks);
      const startKg = prev.phaseConfig.startWeightKg ?? ledger.currentWeightKg ?? 80;
      const goalKg = prev.phaseConfig.goalWeightKg ?? startKg;
      const rate = computeGoalRateFromTimeline({
        startWeightKg: startKg,
        goalWeightKg: goalKg,
        targetDurationWeeks: nextWeeks,
      });
      return {
        ...prev,
        phaseConfig: {
          ...prev.phaseConfig,
          targetDurationWeeks: nextWeeks,
          targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
          dismissedPlanAdjustmentDateKey: activeDateKey,
        },
      };
    });
    flashNotice(`Extended timeline by +${addWeeks} wks`);
  }

  function handleKeepTargetDate() {
    commitState((prev) => ({
      ...prev,
      phaseConfig: {
        ...prev.phaseConfig,
        dismissedPlanAdjustmentDateKey: activeDateKey,
      },
    }));
    flashNotice("Keeping original target date");
  }

  const progressSvgGeometry = useMemo(() => {
    const pts = progressView.chartPoints;
    if (pts.length === 0) {
      return { planLine: "", trendLine: "", trendCircles: [] as Array<{ x: number; y: number }> };
    }
    const toDisp = (kg: number) => (unit === "lbs" ? kgToLbs(kg) : kg);
    const allVals: number[] = [];
    for (const p of pts) {
      allVals.push(toDisp(p.plannedWeightKg));
      if (typeof p.trendWeightKg === "number") allVals.push(toDisp(p.trendWeightKg));
    }
    const minV = Math.min(...allVals) - 0.6;
    const maxV = Math.max(...allVals) + 0.6;
    const span = Math.max(1, maxV - minV);
    const left = 16;
    const right = 304;
    const top = 14;
    const bottom = 104;
    const width = right - left;
    const height = bottom - top;

    const xAt = (idx: number) =>
      pts.length === 1 ? left + width / 2 : round1(left + (idx / (pts.length - 1)) * width);
    const yAt = (kg: number) =>
      round1(bottom - ((toDisp(kg) - minV) / span) * height);

    const planLine = pts.map((p, idx) => `${xAt(idx)},${yAt(p.plannedWeightKg)}`).join(" ");
    const trendCircles: Array<{ x: number; y: number }> = [];
    const trendCoords: string[] = [];
    pts.forEach((p, idx) => {
      if (typeof p.trendWeightKg === "number") {
        const x = xAt(idx);
        const y = yAt(p.trendWeightKg);
        trendCircles.push({ x, y });
        trendCoords.push(`${x},${y}`);
      }
    });

    return {
      planLine,
      trendLine: trendCoords.join(" "),
      trendCircles,
    };
  }, [progressView.chartPoints, unit]);

  // Settings -> Foods -> Pantry Generic API Search + 1-Tap Stock + Manual Pantry Save
  const pantryApiResults = useMemo(() => {
    const q = pantryApiQuery.trim();
    if (q.length < 2) return [];
    const localHits = searchGenericFoodInventoryLocal(q, 8);
    if (pantryRemoteHits.length === 0) return localHits.slice(0, 8);
    const seen = new Set<string>();
    const merged: GenericFoodInventoryItem[] = [];
    for (const item of [...localHits, ...pantryRemoteHits]) {
      const k = `${(item.brandName ?? "").toLowerCase()}::${item.name.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(item);
      if (merged.length >= 10) break;
    }
    return merged;
  }, [pantryApiQuery, pantryRemoteHits]);

  function resolvePantryStockBrandId(item: GenericFoodInventoryItem): string {
    return item.foodRefId ? `pantry_ref_${item.foodRefId}` : resolveApiBrandId(item);
  }

  function handleStockGenericApiItemToPantry(item: GenericFoodInventoryItem) {
    const brandId = resolvePantryStockBrandId(item);
    if (appState.brands.some((b) => b.id === brandId)) {
      flashNotice("Already in Pantry Foods");
      return;
    }
    const brand: HouseholdBrand = {
      id: brandId,
      householdId: appState.profile.kitchenId,
      brandName: item.brandName || item.sourceBadge,
      productName: item.brandName ? `${item.brandName} ${item.name}` : item.name,
      category: "other",
      ...(item.barcode ? { barcode: item.barcode } : {}),
      servingLabel: item.servingLabel,
      servingGrams: Math.max(1, Math.round(item.servingGrams)),
      nutrientsPer100g: item.nutrientsPer100g,
      updatedAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
    }));
    flashNotice(`Stocked ${item.name}`);
  }

  // Settings -> Foods -> Save Pantry Food
  function handleAddPantryFood() {
    const kcal = kitchenBrandAtwater.effectiveCalories;
    const grams = Math.max(1, Number.parseFloat(newBrandGrams) || 100);
    if (!newBrandName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const p = Number.parseFloat(newBrandProt) || 0;
    const c = Number.parseFloat(newBrandCarb) || 0;
    const f = Number.parseFloat(newBrandFat) || 0;
    const factor100 = 100 / grams;
    const cleanBarcode = barcodeInput.replace(/[^0-9]/g, "");

    const brand: HouseholdBrand = {
      id: `brand_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Pantry",
      productName: newBrandName.trim(),
      category: "other",
      ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
      servingLabel: `${Math.round(grams)}g`,
      servingGrams: Math.round(grams),
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: round2(kcal * factor100),
        proteinG: round2(p * factor100),
        carbsG: round2(c * factor100),
        fatG: round2(f * factor100),
      },
      updatedAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
    }));
    setBarcodeInput("");
    setNewBrandName("");
    setNewBrandGrams("100");
    setNewBrandKcal("");
    setNewBrandProt("");
    setNewBrandCarb("");
    setNewBrandFat("");
    flashNotice(`Saved ${brand.productName}`);
  }

  // Unified Search Results in Today -> + Food:
  // a) Prepared Meals (appState.recipes), b) Pantry Foods (appState.brands), c) Live Generic Food API
  const matchingPreparedMeals = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    const sorted = [...appState.recipes].sort(
      (a, b) => Number(b.cookedToday) - Number(a.cookedToday)
    );
    if (!q) return sorted.slice(0, 3);
    return sorted.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 5);
  }, [appState.recipes, foodQuery]);

  const matchingPantryBrands = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return appState.brands.slice(0, 3);
    return appState.brands
      .filter(
        (b) =>
          b.productName.toLowerCase().includes(q) ||
          b.brandName.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [appState.brands, foodQuery]);

  const unifiedGenericApiItems = useMemo(() => {
    const localHits = searchGenericFoodInventoryLocal(foodQuery, 10);
    if (remoteFoodItems.length === 0) return localHits.slice(0, 10);
    const seen = new Set<string>();
    const merged: GenericFoodInventoryItem[] = [];
    for (const item of [...localHits, ...remoteFoodItems]) {
      const k = `${(item.brandName ?? "").toLowerCase()}::${item.name.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(item);
      if (merged.length >= 14) break;
    }
    return merged;
  }, [foodQuery, remoteFoodItems]);

  const groupedActiveMeals = useMemo(() => {
    return ALL_DISPLAY_SLOTS.map((slot) => {
      const meals = activeDateMeals.filter((m) => m.mealSlot === slot.key);
      const totals = aggregateDailyNutrients(meals);
      return { slot, meals, totals };
    }).filter((g) => g.meals.length > 0);
  }, [activeDateMeals]);

  const filteredExerciseCatalog = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return mergedExerciseCatalog.slice(0, 12);
    return mergedExerciseCatalog
      .filter((t) => t.title.toLowerCase().includes(q))
      .slice(0, 16);
  }, [exerciseSearch, mergedExerciseCatalog]);

  const resolvedLiftWeekdays = useMemo(
    () => resolvePlannedLiftWeekdays(appState.phaseConfig),
    [appState.phaseConfig]
  );

  const topSafePadding = Math.max(insets.top, StatusBar.currentHeight ?? 28) + 10;
  const bottomSafePadding = Math.max(insets.bottom, 12);

  if (!hydrated) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.bg }}>
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      </View>
    );
  }

  const showOnboardingScreen = !appState.phaseConfig.onboardingCompleted || reopenOnboarding;

  // ---------------------------------------------------------------------------
  // GUIDED 3-STEP ONBOARDING WIZARD (`1 · Goal` -> `2 · Training` -> `3 · Foods`)
  // ---------------------------------------------------------------------------
  if (showOnboardingScreen) {
    const obPaceSummaryText =
      onboardingPreview.rate.phaseType === "recomp"
        ? `Maintain ${formatWeight(onboardingPreview.curKg, unit, 1)} · Est. ${onboardingPreview.liftDayKcal} kcal lift / ${onboardingPreview.restDayKcal} kcal rest`
        : onboardingPreview.isPaceClamped
          ? `Safe pace cap: ${onboardingPreview.rate.weeklyDeltaKg > 0 ? "+" : ""}${formatWeight(onboardingPreview.rate.weeklyDeltaKg, unit, 2)}/wk (${onboardingPreview.rate.dailyDeltaKcal > 0 ? "+" : ""}${onboardingPreview.rate.dailyDeltaKcal} kcal/d) to protect lean mass`
          : `Pace: ${onboardingPreview.rate.weeklyDeltaKg > 0 ? "+" : ""}${formatWeight(onboardingPreview.rate.weeklyDeltaKg, unit, 2)}/wk (${onboardingPreview.rate.dailyDeltaKcal > 0 ? "+" : ""}${onboardingPreview.rate.dailyDeltaKcal} kcal/d) · Est. BMR ${onboardingPreview.bmrKcal} kcal`;

    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, backgroundColor: palette.bg }}
      >
        <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

        <View
          style={{
            paddingTop: topSafePadding,
            paddingHorizontal: 18,
            paddingBottom: 12,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottomWidth: 1,
            borderBottomColor: palette.border,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View
              style={{
                width: 25,
                height: 25,
                borderRadius: 6,
                backgroundColor: palette.ink,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: palette.inkText, fontSize: 11, fontWeight: "800" }}>
                CB
              </Text>
            </View>
            <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
              CutBulk
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {(["kg", "lbs"] as const).map((u) => (
              <Pressable
                key={u}
                testID={u === "kg" ? "ob-unit-kg" : "ob-unit-lbs"}
                onPress={() => handleChangeWeightUnit(u)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                  borderWidth: 1,
                  borderColor: unit === u ? palette.ink : palette.border,
                  backgroundColor: unit === u ? palette.ink : palette.card,
                }}
              >
                <Text
                  style={{
                    color: unit === u ? palette.inkText : palette.sub,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  {u.toUpperCase()}
                </Text>
              </Pressable>
            ))}

            {appState.phaseConfig.onboardingCompleted && (
              <Pressable
                onPress={() => setReopenOnboarding(false)}
                style={{
                  marginLeft: 4,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 7,
                  backgroundColor: palette.subtle,
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "600" }}>
                  Close
                </Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* Tappable 3-Step Pill Bar (`1 · Goal` | `2 · Training` | `3 · Foods`) */}
        <View
          style={{
            paddingHorizontal: 18,
            paddingTop: 12,
            paddingBottom: 4,
            flexDirection: "row",
            gap: 6,
          }}
        >
          {(
            [
              [1, "1 · Goal"],
              [2, "2 · Training"],
              [3, "3 · Foods"],
            ] as const
          ).map(([stepNum, stepLabel]) => {
            const active = obStep === stepNum;
            const completed = obStep > stepNum;
            return (
              <Pressable
                key={stepNum}
                testID={`ob-step-${stepNum}`}
                onPress={() => setObStep(stepNum)}
                style={{
                  flex: 1,
                  paddingVertical: 7,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: active
                    ? palette.ink
                    : completed
                      ? palette.shoutoutBorder
                      : palette.border,
                  backgroundColor: active
                    ? palette.ink
                    : completed
                      ? palette.shoutoutBg
                      : palette.card,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    color: active
                      ? palette.inkText
                      : completed
                        ? palette.shoutoutAccent
                        : palette.sub,
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                >
                  {stepLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 18,
            paddingBottom: 28 + bottomSafePadding,
            gap: 13,
          }}
        >
          {obStep === 1 ? (
            <>
              <View style={{ gap: 4 }}>
                <Text style={{ color: palette.text, fontSize: 21, fontWeight: "700" }}>
                  Set your goal & BMR
                </Text>
                <Text style={{ color: palette.sub, fontSize: 13, lineHeight: 18 }}>
                  Pick a pace or enter exact targets. Connect Hevy to import your weight automatically.
                </Text>
              </View>

              {/* Bordered Connect Hevy Card — Import Weight & Routines */}
              <Pressable
                onPress={openHevyOAuthFlow}
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 11,
                  padding: 13,
                  borderWidth: 1.5,
                  borderColor: palette.hevyLink,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: palette.hevyLink, fontSize: 13.5, fontWeight: "700" }}>
                    {isHevyConnected
                      ? `✓ Hevy Connected${appState.profile.hevyUsername ? ` (@${appState.profile.hevyUsername})` : ""}`
                      : "Connect Hevy — Import Weight & Routines"}
                  </Text>
                  <Text style={{ color: palette.sub, fontSize: 11.5 }}>
                    {isHevyConnected
                      ? "Workouts, routines, and weigh-ins sync automatically."
                      : "Pull your current body weight, lifting routines, and workout burn."}
                  </Text>
                </View>
                <Text style={{ color: palette.hevyLink, fontSize: 15, fontWeight: "700" }}>
                  →
                </Text>
              </Pressable>

              {/* 3 Goal Presets */}
              <View style={{ gap: 8 }}>
                {(
                  [
                    {
                      id: "cut_10" as const,
                      title:
                        unit === "lbs"
                          ? "Cut · Lose 22 lbs in 6 mo"
                          : "Cut · Lose 10 kg in 6 mo",
                      sub: "Steady deficit with muscle-retaining lifting volume",
                    },
                    {
                      id: "bulk_5" as const,
                      title:
                        unit === "lbs"
                          ? "Bulk · Gain 11 lbs in 5 mo"
                          : "Bulk · Gain 5 kg in 5 mo",
                      sub: "Measured lean surplus with progressive hypertrophy sets",
                    },
                    {
                      id: "maintain" as const,
                      title: "Maintain",
                      sub: "Hold bodyweight while building strength & work capacity",
                    },
                  ]
                ).map((preset) => {
                  const active = obPreset === preset.id;
                  return (
                    <Pressable
                      key={preset.id}
                      onPress={() => applyOnboardingPreset(preset.id)}
                      style={{
                        backgroundColor: palette.card,
                        borderRadius: 11,
                        padding: 12,
                        borderWidth: 1.5,
                        borderColor: active ? palette.ink : palette.border,
                        gap: 2,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                        {preset.title}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 12 }}>{preset.sub}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Editable Current, Goal, Months, Age, Height, Sex & Activity */}
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 11,
                }}
              >
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Current ({unit})
                    </Text>
                    <TextInput
                      value={obCurrentWeight}
                      onChangeText={(t) => {
                        setObPreset("custom");
                        setObCurrentWeight(t);
                      }}
                      keyboardType="decimal-pad"
                      placeholder={unit === "lbs" ? "176" : "80"}
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        fontWeight: "600",
                      }}
                    />
                  </View>

                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Goal ({unit})
                    </Text>
                    <TextInput
                      value={obGoalWeight}
                      onChangeText={(t) => {
                        setObPreset("custom");
                        setObGoalWeight(t);
                      }}
                      keyboardType="decimal-pad"
                      placeholder={unit === "lbs" ? "154" : "70"}
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        fontWeight: "600",
                      }}
                    />
                  </View>

                  <View style={{ width: 80, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Months
                    </Text>
                    <TextInput
                      value={obMonths}
                      onChangeText={(t) => {
                        setObPreset("custom");
                        setObMonths(t);
                      }}
                      keyboardType="numeric"
                      placeholder="6"
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        fontWeight: "600",
                      }}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Age (yrs)
                    </Text>
                    <TextInput
                      value={obAge}
                      onChangeText={setObAge}
                      keyboardType="numeric"
                      placeholder="29"
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        fontWeight: "600",
                      }}
                    />
                  </View>

                  {unit === "lbs" ? (
                    <>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                          Height (ft)
                        </Text>
                        <TextInput
                          value={obHeightFt}
                          onChangeText={setObHeightFt}
                          keyboardType="numeric"
                          placeholder="5"
                          placeholderTextColor={palette.muted}
                          style={{
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: 14,
                            fontWeight: "600",
                          }}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                          Height (in)
                        </Text>
                        <TextInput
                          value={obHeightIn}
                          onChangeText={setObHeightIn}
                          keyboardType="numeric"
                          placeholder="9"
                          placeholderTextColor={palette.muted}
                          style={{
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: 14,
                            fontWeight: "600",
                          }}
                        />
                      </View>
                    </>
                  ) : (
                    <View style={{ flex: 1.4, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Height (cm)
                      </Text>
                      <TextInput
                        value={obHeightCm}
                        onChangeText={setObHeightCm}
                        keyboardType="numeric"
                        placeholder="176"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 14,
                          fontWeight: "600",
                        }}
                      />
                    </View>
                  )}
                </View>

                <View style={{ gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text
                      style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 52 }}
                    >
                      Sex
                    </Text>
                    {SEX_OPTIONS.map((opt) => {
                      const active = obSex === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => setObSex(opt.key)}
                          style={{
                            flex: 1,
                            paddingVertical: 6,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: active ? palette.ink : palette.border,
                            backgroundColor: active ? palette.ink : palette.subtle,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: active ? palette.inkText : palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text
                      style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 52 }}
                    >
                      Activity
                    </Text>
                    {DAILY_ACTIVITY_OPTIONS.map((opt) => {
                      const active = obActivityLevel === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => setObActivityLevel(opt.key)}
                          style={{
                            flex: 1,
                            paddingVertical: 6,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: active ? palette.ink : palette.border,
                            backgroundColor: active ? palette.ink : palette.subtle,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              color: active ? palette.inkText : palette.sub,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Compact Pace Safety Summary */}
                <View
                  style={{
                    backgroundColor: onboardingPreview.isPaceClamped
                      ? palette.motivateBg
                      : palette.tile,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: onboardingPreview.isPaceClamped
                      ? palette.motivateBorder
                      : palette.border,
                    paddingHorizontal: 11,
                    paddingVertical: 8,
                  }}
                >
                  <Text
                    style={{
                      color: onboardingPreview.isPaceClamped
                        ? palette.motivateAccent
                        : palette.sub,
                      fontSize: 11.5,
                      fontWeight: "600",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {obPaceSummaryText}
                  </Text>
                </View>
              </View>

              <Pressable
                testID="ob-next-step"
                onPress={() => setObStep(2)}
                style={{
                  backgroundColor: palette.ink,
                  paddingVertical: 14,
                  borderRadius: 10,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: palette.inkText, fontSize: 15, fontWeight: "700" }}>
                  Next: Training →
                </Text>
              </Pressable>
            </>
          ) : obStep === 2 ? (
            <>
              <View style={{ gap: 4 }}>
                <Text style={{ color: palette.text, fontSize: 21, fontWeight: "700" }}>
                  Weekly lifting schedule
                </Text>
                <Text style={{ color: palette.sub, fontSize: 13, lineHeight: 18 }}>
                  Lift days pre-credit morning carbs & kcal so your daily target stays steady.
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 13,
                }}
              >
                <View style={{ gap: 8 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                      Lift Days ({obLiftWeekdays.length}d/wk)
                    </Text>
                    <View style={{ flexDirection: "row", gap: 5 }}>
                      {([45, 60, 75] as const).map((cap) => {
                        const active = obSessionCap === cap;
                        return (
                          <Pressable
                            key={cap}
                            onPress={() => setObSessionCap(cap)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 6,
                              borderWidth: 1,
                              borderColor: active ? palette.ink : palette.border,
                              backgroundColor: active ? palette.ink : palette.subtle,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? palette.inkText : palette.sub,
                                fontSize: 11.5,
                                fontWeight: "600",
                              }}
                            >
                              {cap}m
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", gap: 5 }}>
                    {WEEKDAY_KEYS.map((wk) => {
                      const active = obLiftWeekdays.includes(wk);
                      return (
                        <Pressable
                          key={wk}
                          onPress={() => toggleOnboardingWeekday(wk)}
                          style={{
                            flex: 1,
                            paddingVertical: 9,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: active ? palette.ink : palette.border,
                            backgroundColor: active ? palette.ink : palette.subtle,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: active ? palette.inkText : palette.sub,
                              fontSize: 12,
                              fontWeight: "700",
                            }}
                          >
                            {WEEKDAY_SINGLE_LETTERS[wk]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Live Calculated Plan Preview: Est. BMR · Lift Day · Rest Day · Protein */}
                <View
                  style={{
                    backgroundColor: palette.tile,
                    borderRadius: 9,
                    borderWidth: 1,
                    borderColor: palette.border,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    gap: 4,
                  }}
                >
                  <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "700" }}>
                    CALCULATED DAILY TARGETS
                  </Text>
                  <Text
                    selectable
                    style={{
                      color: palette.text,
                      fontSize: 12.5,
                      fontWeight: "700",
                      lineHeight: 18,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    Est. BMR: {onboardingPreview.bmrKcal} kcal · Lift Day:{" "}
                    {onboardingPreview.liftDayKcal} kcal · Rest Day:{" "}
                    {onboardingPreview.restDayKcal} kcal · Protein:{" "}
                    {onboardingPreview.proteinG}g
                  </Text>
                </View>

                {/* 1-Line Hevy Status */}
                <Pressable
                  onPress={() => {
                    if (!isHevyConnected) openHevyOAuthFlow();
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    backgroundColor: isHevyConnected ? palette.shoutoutBg : palette.subtle,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: isHevyConnected ? palette.shoutoutBorder : palette.border,
                    paddingHorizontal: 11,
                    paddingVertical: 9,
                  }}
                >
                  <Text
                    style={{
                      color: isHevyConnected ? palette.shoutoutAccent : palette.sub,
                      fontSize: 12,
                      fontWeight: "600",
                      flex: 1,
                    }}
                  >
                    {isHevyConnected
                      ? `✓ Connected${appState.profile.hevyUsername ? ` (@${appState.profile.hevyUsername})` : ""}`
                      : "Connect Hevy anytime, or build routines in Plan"}
                  </Text>
                  {!isHevyConnected && (
                    <Text style={{ color: palette.hevyLink, fontSize: 12, fontWeight: "700" }}>
                      Connect →
                    </Text>
                  )}
                </Pressable>
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable
                  onPress={() => setObStep(1)}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: palette.border,
                    backgroundColor: palette.card,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "600" }}>
                    ← Back
                  </Text>
                </Pressable>

                <Pressable
                  testID="ob-next-step"
                  onPress={() => setObStep(3)}
                  style={{
                    flex: 1,
                    backgroundColor: palette.ink,
                    paddingVertical: 14,
                    borderRadius: 10,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.inkText, fontSize: 15, fontWeight: "700" }}>
                    Next: Foods →
                  </Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={{ gap: 4 }}>
                <Text style={{ color: palette.text, fontSize: 21, fontWeight: "700" }}>
                  Starter pantry & meals
                </Text>
                <Text style={{ color: palette.sub, fontSize: 13, lineHeight: 18 }}>
                  Seed common staples and home-prepared meals, or start empty and stock your own.
                </Text>
              </View>

              {/* 4 Selectable Starter Pantry Cards (Zero Utensils) */}
              <View style={{ gap: 8 }}>
                {STARTER_PANTRY_OPTIONS.map((opt) => {
                  const active = obStarterPantry === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => setObStarterPantry(opt.key)}
                      style={{
                        backgroundColor: palette.card,
                        borderRadius: 11,
                        padding: 12,
                        borderWidth: 1.5,
                        borderColor: active ? palette.ink : palette.border,
                        gap: 3,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                          {opt.label}
                        </Text>
                        <Text
                          style={{
                            color: active ? palette.text : palette.muted,
                            fontSize: 12,
                            fontWeight: "700",
                          }}
                        >
                          {active ? "✓ Selected" : "Select"}
                        </Text>
                      </View>
                      <Text style={{ color: palette.muted, fontSize: 12, lineHeight: 17 }}>
                        {opt.subtitle}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Compact 3-Item "How logging works" Row */}
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 11,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 6,
                }}
              >
                <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "700" }}>
                  HOW LOGGING WORKS
                </Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {[
                    ["USDA & OpenFoodFacts API", "Live search + barcodes"],
                    ["Prepared Meals", "Batch cook in servings"],
                    ["Quick Describe", "Type 1 line -> draft"],
                  ].map(([title, sub]) => (
                    <View
                      key={title}
                      style={{
                        flex: 1,
                        backgroundColor: palette.tile,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: palette.border,
                        padding: 8,
                        gap: 2,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 11, fontWeight: "700" }}>
                        {title}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 10, lineHeight: 14 }}>
                        {sub}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable
                  onPress={() => setObStep(2)}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: palette.border,
                    backgroundColor: palette.card,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "600" }}>
                    ← Back
                  </Text>
                </Pressable>

                <Pressable
                  testID="ob-start-plan"
                  onPress={handleCompleteOnboarding}
                  style={{
                    flex: 1,
                    backgroundColor: palette.ink,
                    paddingVertical: 14,
                    borderRadius: 10,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.inkText, fontSize: 15, fontWeight: "700" }}>
                    Start Plan
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------------------------------------------------------------------------
  // MAIN 3-TAB APP (`Today` | `Plan` | `Progress` + `⚙️` Settings)
  // ---------------------------------------------------------------------------
  const startKgBadge = appState.phaseConfig.startWeightKg ?? ledger.currentWeightKg ?? 80;
  const goalKgBadge = appState.phaseConfig.goalWeightKg ?? startKgBadge;
  const monthsBadge = weeksToMonthsDisplay(appState.phaseConfig.targetDurationWeeks);
  const compactGoalBadgeText = ledger.goalReached
    ? `${formatWeightNumber(ledger.currentWeightKg, unit)} ${unit} · Goal Reached`
    : Math.abs(goalKgBadge - startKgBadge) < 0.25
      ? `${formatWeightNumber(ledger.currentWeightKg, unit)} ${unit} · Maintain`
      : coachInsight.progressPct > 0
        ? `${formatWeightNumber(ledger.currentWeightKg, unit)} → ${formatWeightNumber(
            goalKgBadge,
            unit
          )} ${unit} · ${coachInsight.progressPct}%`
        : `${formatWeightNumber(startKgBadge, unit)} → ${formatWeightNumber(
            goalKgBadge,
            unit
          )} ${unit} · ${monthsBadge}m`;

  const stripBg =
    coachInsight.tone === "shoutout"
      ? palette.shoutoutBg
      : coachInsight.tone === "motivate"
        ? palette.motivateBg
        : palette.card;
  const stripBorder =
    coachInsight.tone === "shoutout"
      ? palette.shoutoutBorder
      : coachInsight.tone === "motivate"
        ? palette.motivateBorder
        : palette.border;
  const stripAccent =
    coachInsight.tone === "shoutout"
      ? palette.shoutoutAccent
      : coachInsight.tone === "motivate"
        ? palette.motivateAccent
        : palette.sub;

  const plannedPreCreditKcal = Math.round(ledger.plannedLiftPreCreditKcal ?? 0);

  const setupChecklistRows = [
    {
      id: "goal",
      title: "Goal & BMR calibrated",
      done: Boolean(appState.phaseConfig.onboardingCompleted),
      actionLabel: "Edit",
      onAction: () => {
        syncDraftFormsFromState(appState);
        setSettingsTab("goal");
        setShowSettingsModal(true);
      },
    },
    {
      id: "hevy_or_plan",
      title: "Connect Hevy or review Weekly Plan",
      done: isHevyConnected || appState.hevyRoutines.length > 0,
      actionLabel: isHevyConnected ? "Plan →" : "Connect",
      secondaryLabel: !isHevyConnected ? "Plan →" : undefined,
      onAction: () => {
        if (isHevyConnected) {
          setActiveTab("plan");
        } else {
          openHevyOAuthFlow();
        }
      },
      onSecondaryAction: () => setActiveTab("plan"),
    },
    {
      id: "pantry",
      title: "Stock a Prepared Meal or Pantry Food",
      done: appState.recipes.length > 0 || appState.brands.length > 0,
      actionLabel: "+ Prepared",
      onAction: () => openNewPreparedMealModal(),
    },
    {
      id: "first_meal",
      title: "Log your first meal",
      done: appState.mealLogs.length > 0,
      actionLabel: "+ Food",
      onAction: () => {
        setMealTimeHm(currentTimeHm());
        setFoodComposer("search");
      },
    },
  ];
  const completedSetupCount = setupChecklistRows.filter((r) => r.done).length;
  const showSetupChecklistCard =
    !appState.phaseConfig.setupChecklistDismissed && completedSetupCount < 4;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flex: 1, backgroundColor: palette.bg }}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Top Safe-Area Editorial Header */}
      <View
        style={{
          paddingTop: topSafePadding,
          paddingHorizontal: 16,
          paddingBottom: 10,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottomWidth: 1,
          borderBottomColor: palette.border,
          backgroundColor: palette.bg,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              backgroundColor: palette.ink,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: palette.inkText, fontSize: 11, fontWeight: "800" }}>CB</Text>
          </View>
          <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
            CutBulk
          </Text>

          <Pressable
            testID="btn-goal-pill"
            hitSlop={6}
            onPress={() => {
              syncDraftFormsFromState(appState);
              setSettingsTab("goal");
              setShowSettingsModal(true);
            }}
            style={{
              backgroundColor: palette.subtle,
              borderWidth: 1,
              borderColor: palette.border,
              borderRadius: 6,
              paddingHorizontal: 8,
              paddingVertical: 4,
              flexShrink: 1,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                color: palette.sub,
                fontSize: 11,
                fontWeight: "600",
                fontVariant: ["tabular-nums"],
              }}
            >
              {compactGoalBadgeText}
            </Text>
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Pressable
            testID="btn-quick-guide"
            accessibilityLabel="Quick Guide"
            hitSlop={6}
            onPress={() => setShowQuickGuideModal(true)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "700" }}>?</Text>
          </Pressable>

          <Pressable
            testID="btn-settings"
            accessibilityLabel="Settings"
            hitSlop={6}
            onPress={() => {
              syncDraftFormsFromState(appState);
              setShowSettingsModal(true);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <IconGearNative color={palette.sub} size={16} />
          </Pressable>
        </View>
      </View>

      {notice && (
        <View
          style={{
            alignSelf: "center",
            backgroundColor: palette.ink,
            paddingHorizontal: 14,
            paddingVertical: 6,
            borderRadius: 8,
            marginTop: 8,
          }}
        >
          <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "600" }}>
            {notice}
          </Text>
        </View>
      )}

      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isSyncingHevy}
            onRefresh={() => {
              if (isHevyConnected) {
                lastAutoSyncMsRef.current = Date.now();
                void handleSyncWithHevy();
              } else {
                flashNotice("Connect Hevy in Settings to sync");
              }
            }}
          />
        }
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 98 + bottomSafePadding,
          gap: 12,
        }}
      >
        {activeTab === "today" ? (
          <>
            {/* Day-1 Getting Started (X/4) Setup Checklist */}
            {showSetupChecklistCard && (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  padding: 13,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                    Getting Started · {completedSetupCount}/4
                  </Text>
                  <Pressable
                    hitSlop={6}
                    onPress={() =>
                      commitState((prev) => ({
                        ...prev,
                        phaseConfig: {
                          ...prev.phaseConfig,
                          setupChecklistDismissed: true,
                        },
                      }))
                    }
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 7,
                      backgroundColor: palette.subtle,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: palette.sub, fontSize: 11.5 }}>✕</Text>
                  </Pressable>
                </View>

                {setupChecklistRows.map((row, rIdx) => (
                  <View
                    key={row.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingTop: rIdx === 0 ? 2 : 7,
                      borderTopWidth: rIdx === 0 ? 0 : 1,
                      borderTopColor: palette.border,
                      gap: 8,
                    }}
                  >
                    <Pressable
                      onPress={row.onAction}
                      style={{
                        flex: 1,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: row.done ? palette.shoutoutBorder : palette.border,
                          backgroundColor: row.done ? palette.shoutoutBg : palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            color: row.done ? palette.shoutoutAccent : palette.muted,
                            fontSize: 11,
                            fontWeight: "800",
                          }}
                        >
                          {row.done ? "✓" : rIdx + 1}
                        </Text>
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          color: row.done ? palette.sub : palette.text,
                          fontSize: 12.5,
                          fontWeight: row.done ? "500" : "600",
                        }}
                      >
                        {row.title}
                      </Text>
                    </Pressable>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                      <Pressable
                        hitSlop={4}
                        onPress={row.onAction}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: row.done ? palette.border : palette.ink,
                          backgroundColor: row.done ? palette.subtle : palette.card,
                        }}
                      >
                        <Text
                          style={{
                            color: row.done ? palette.sub : palette.text,
                            fontSize: 11,
                            fontWeight: "700",
                          }}
                        >
                          {row.actionLabel}
                        </Text>
                      </Pressable>

                      {row.secondaryLabel && row.onSecondaryAction && (
                        <Pressable
                          hitSlop={4}
                          onPress={row.onSecondaryAction}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 6,
                            backgroundColor: palette.subtle,
                          }}
                        >
                          <Text
                            style={{
                              color: palette.sub,
                              fontSize: 11,
                              fontWeight: "600",
                            }}
                          >
                            {row.secondaryLabel}
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* 1. Shoutout / Motivation Strip */}
            <View
              style={{
                backgroundColor: stripBg,
                borderRadius: 12,
                padding: 13,
                borderWidth: 1,
                borderColor: stripBorder,
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 10,
              }}
            >
              <View style={{ marginTop: 1 }}>
                {coachInsight.tone === "shoutout" ? (
                  <IconCheckBadgeNative color={stripAccent} size={18} />
                ) : coachInsight.tone === "motivate" ? (
                  <IconBoltNative color={stripAccent} size={18} />
                ) : (
                  <IconCompassNative color={stripAccent} size={18} />
                )}
              </View>

              <View style={{ flex: 1, gap: 3 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      color: stripAccent,
                      fontSize: 11,
                      fontWeight: "700",
                      textTransform: "uppercase",
                      letterSpacing: 0.4,
                    }}
                  >
                    {coachInsight.badge}
                  </Text>

                  {ledger.goalReached && phase !== "recomp" && (
                    <Pressable
                      hitSlop={6}
                      onPress={handleLockMaintenanceAtCurrentWeight}
                      style={{
                        backgroundColor: palette.ink,
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 11, fontWeight: "700" }}>
                        Maintain Here
                      </Text>
                    </Pressable>
                  )}
                </View>

                <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                  {coachInsight.headline}
                </Text>
                <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                  {coachInsight.detail}
                </Text>
              </View>
            </View>

            {/* 2. Energy Balance Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 11,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "600" }}>
                  Energy Balance
                </Text>

                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    backgroundColor: palette.subtle,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: palette.border,
                    paddingHorizontal: 2,
                    paddingVertical: 1,
                  }}
                >
                  <Pressable
                    hitSlop={6}
                    disabled={selectedDateOffset <= -14}
                    onPress={() => setSelectedDateOffset((d) => Math.max(-14, d - 1))}
                    style={{
                      width: 28,
                      height: 26,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: selectedDateOffset <= -14 ? 0.35 : 1,
                    }}
                  >
                    <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "700" }}>‹</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => setSelectedDateOffset(0)}
                    style={{ paddingHorizontal: 6 }}
                  >
                    <Text
                      style={{
                        color: palette.text,
                        fontSize: 11.5,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {formatDateStepperLabel(selectedDateOffset, activeDateKey)}
                    </Text>
                  </Pressable>

                  <Pressable
                    hitSlop={6}
                    disabled={selectedDateOffset >= 0}
                    onPress={() => setSelectedDateOffset((d) => Math.min(0, d + 1))}
                    style={{
                      width: 28,
                      height: 26,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: selectedDateOffset >= 0 ? 0.35 : 1,
                    }}
                  >
                    <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "700" }}>›</Text>
                  </Pressable>
                </View>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "flex-end",
                }}
              >
                <Text
                  selectable
                  style={{
                    color: palette.text,
                    fontSize: 25,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {consumedKcal}{" "}
                  <Text style={{ color: palette.muted, fontSize: 14, fontWeight: "500" }}>
                    / {Math.round(ledger.recommendedIntakeKcal)} kcal
                  </Text>
                </Text>

                <View
                  style={{
                    backgroundColor: remainingKcal >= 0 ? palette.subtle : palette.motivateBg,
                    borderWidth: 1,
                    borderColor: remainingKcal >= 0 ? palette.border : palette.motivateBorder,
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                    borderRadius: 7,
                  }}
                >
                  <Text
                    style={{
                      color: remainingKcal >= 0 ? palette.text : palette.motivateAccent,
                      fontSize: 12,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {Math.abs(remainingKcal)} {remainingKcal >= 0 ? "left" : "over"}
                  </Text>
                </View>
              </View>

              <Text
                selectable
                numberOfLines={1}
                style={{
                  color: palette.sub,
                  fontSize: 11.5,
                  fontVariant: ["tabular-nums"],
                }}
              >
                Burned {Math.round(ledger.totalBurnedTodayKcal)} = Base{" "}
                {Math.round(ledger.restingDailyBurnKcal)} (BMR {Math.round(ledger.bmrKcal)}) +{" "}
                {plannedPreCreditKcal > 0
                  ? `Planned Lift +${plannedPreCreditKcal}`
                  : `Hevy ${Math.round(ledger.hevyLiftBurnKcal)}`}{" "}
                + Activity {Math.round(ledger.extraActivityBurnKcal)}
              </Text>

              <View style={{ flexDirection: "row", gap: 8 }}>
                {[
                  {
                    label: "Protein",
                    val: Math.round(activeDateNutrients.proteinG),
                    target: Math.round(ledger.macroTargets.proteinG),
                    color: palette.protein,
                  },
                  {
                    label: "Carbs",
                    val: Math.round(activeDateNutrients.carbsG),
                    target: Math.round(ledger.macroTargets.carbsG),
                    color: palette.carbs,
                  },
                  {
                    label: "Fat",
                    val: Math.round(activeDateNutrients.fatG),
                    target: Math.round(ledger.macroTargets.fatG),
                    color: palette.fat,
                  },
                ].map((m) => {
                  const pct = Math.min(100, Math.round((m.val / Math.max(1, m.target)) * 100));
                  return (
                    <View
                      key={m.label}
                      style={{
                        flex: 1,
                        backgroundColor: palette.tile,
                        borderWidth: 1,
                        borderColor: palette.border,
                        borderRadius: 8,
                        padding: 9,
                        gap: 4,
                      }}
                    >
                      <Text style={{ color: palette.muted, fontSize: 11 }}>{m.label}</Text>
                      <Text
                        style={{
                          color: palette.text,
                          fontSize: 13,
                          fontWeight: "700",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {m.val}
                        <Text style={{ color: palette.muted, fontWeight: "500" }}>
                          /{m.target}g
                        </Text>
                      </Text>
                      <View
                        style={{
                          height: 4,
                          borderRadius: 2,
                          backgroundColor: palette.border,
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            width: `${pct}%`,
                            height: "100%",
                            backgroundColor: m.color,
                          }}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* 3. Meals Card: Prepared Today + Generic Food API Draft Composer + Grouped Slots */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Meals
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                  <Pressable
                    testID="btn-add-food"
                    hitSlop={6}
                    onPress={() => {
                      if (foodComposer !== "search") {
                        setMealTimeHm(currentTimeHm());
                      }
                      setFoodComposer((m) => (m === "search" ? "none" : "search"));
                    }}
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "search" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "search" ? palette.ink : palette.card,
                      paddingHorizontal: 9,
                      paddingVertical: 5.5,
                      borderRadius: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: foodComposer === "search" ? palette.inkText : palette.text,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      + Food
                    </Text>
                  </Pressable>

                  <Pressable
                    testID="btn-describe-meal"
                    hitSlop={6}
                    onPress={() => {
                      if (foodComposer !== "describe") {
                        setMealTimeHm(currentTimeHm());
                      }
                      setFoodComposer((m) => (m === "describe" ? "none" : "describe"));
                    }}
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "describe" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "describe" ? palette.ink : palette.card,
                      paddingHorizontal: 8,
                      paddingVertical: 5.5,
                      borderRadius: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: foodComposer === "describe" ? palette.inkText : palette.text,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      Describe
                    </Text>
                  </Pressable>

                  <Pressable
                    testID="btn-prepared-meal"
                    hitSlop={6}
                    onPress={openNewPreparedMealModal}
                    style={{
                      borderWidth: 1,
                      borderColor: palette.border,
                      backgroundColor: palette.card,
                      paddingHorizontal: 8,
                      paddingVertical: 5.5,
                      borderRadius: 7,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "600" }}>
                      + Prepared
                    </Text>
                  </Pressable>

                  <Pressable
                    testID="btn-add-custom"
                    hitSlop={6}
                    onPress={() =>
                      setFoodComposer((m) => (m === "custom" ? "none" : "custom"))
                    }
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "custom" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "custom" ? palette.ink : palette.card,
                      paddingHorizontal: 8,
                      paddingVertical: 5.5,
                      borderRadius: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: foodComposer === "custom" ? palette.inkText : palette.text,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      Custom
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Meal Slot Pills + Optional HH:MM Time */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {MEAL_SLOT_OPTIONS.map((slot) => {
                  const active = activeMealSlot === slot.key;
                  return (
                    <Pressable
                      key={slot.key}
                      onPress={() => setActiveMealSlot(slot.key)}
                      style={{
                        flex: 1,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: active ? palette.ink : palette.border,
                        backgroundColor: active ? palette.subtle : palette.card,
                        alignItems: "center",
                      }}
                    >
                      <Text
                        style={{
                          color: active ? palette.text : palette.muted,
                          fontSize: 11.5,
                          fontWeight: active ? "700" : "500",
                        }}
                      >
                        {slot.label}
                      </Text>
                    </Pressable>
                  );
                })}

                {foodComposer !== "none" && (
                  <TextInput
                    value={mealTimeHm}
                    onChangeText={setMealTimeHm}
                    placeholder="12:30"
                    placeholderTextColor={palette.muted}
                    style={{
                      width: 58,
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 7,
                      paddingHorizontal: 6,
                      paddingVertical: 5,
                      fontSize: 11.5,
                      textAlign: "center",
                      fontVariant: ["tabular-nums"],
                    }}
                  />
                )}
              </View>

              {/* "Prepared Today" 1-Tap Strip (above ★ Favorites & Recents) */}
              {preparedTodayRecipes.length > 0 && (
                <View style={{ gap: 4 }}>
                  <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "700" }}>
                    PREPARED TODAY · 1-TAP LOG
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {preparedTodayRecipes.map((rec) => {
                      const perServ = calculateRecipeServing({
                        recipe: rec,
                        quantity: 1,
                        unit: "serving",
                      });
                      return (
                        <Pressable
                          key={rec.id}
                          onPress={() =>
                            handleAddRecipeToDraftOrLog(rec, foodComposer !== "search")
                          }
                          style={{
                            backgroundColor: palette.shoutoutBg,
                            borderWidth: 1,
                            borderColor: palette.shoutoutBorder,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 7,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              color: palette.text,
                              fontSize: 11.5,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            + {rec.name.length > 24 ? `${rec.name.slice(0, 23)}…` : rec.name} ·{" "}
                            {Math.round(perServ.calories)} kcal
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* 1-Tap Repeat Yesterday & ★ Favorites / Recents Strip */}
              {(yesterdayRepeatCandidates.length > 0 || quickFoodShortcuts.length > 0) && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {yesterdayRepeatCandidates.length > 0 && (
                    <Pressable
                      onPress={handleRepeatYesterdayMeals}
                      style={{
                        backgroundColor: palette.tile,
                        borderWidth: 1,
                        borderColor: palette.ink,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                      }}
                    >
                      <Text
                        style={{
                          color: palette.text,
                          fontSize: 11.5,
                          fontWeight: "700",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        ↻ Repeat Yesterday (
                        {Math.round(
                          yesterdayRepeatCandidates.reduce(
                            (s, m) => s + m.totalNutrients.calories,
                            0
                          )
                        )}{" "}
                        kcal)
                      </Text>
                    </Pressable>
                  )}

                  {quickFoodShortcuts.map((sc) => (
                    <Pressable
                      key={sc.key}
                      onPress={() => handleLogQuickShortcut(sc)}
                      style={{
                        backgroundColor: palette.subtle,
                        borderWidth: 1,
                        borderColor: palette.border,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 7,
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={{
                          color: palette.text,
                          fontSize: 11.5,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {sc.isFavorite ? "★ " : "+ "}
                        {sc.name.length > 22 ? `${sc.name.slice(0, 21)}…` : sc.name} ·{" "}
                        {sc.calories}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {/* 1-Line Smart Phrase Describe Bar -> Builds Editable Meal Draft */}
              {foodComposer === "describe" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 7,
                  }}
                >
                  <Text style={{ color: palette.sub, fontSize: 11.5, fontWeight: "600" }}>
                    Describe items to build an editable meal draft
                  </Text>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <TextInput
                      value={describePhrase}
                      onChangeText={setDescribePhrase}
                      onSubmitEditing={handleBuildDraftFromDescription}
                      returnKeyType="done"
                      placeholder="e.g. 2 eggs + 150g greek yogurt + 1 banana"
                      placeholderTextColor={palette.muted}
                      style={{
                        flex: 1,
                        backgroundColor: palette.card,
                        color: palette.text,
                        borderRadius: 7,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        fontSize: 12.5,
                      }}
                    />
                    <Pressable
                      onPress={handleBuildDraftFromDescription}
                      style={{
                        backgroundColor: palette.ink,
                        paddingHorizontal: 12,
                        justifyContent: "center",
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
                        Build Draft
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Meal Draft Composer + Live Generic Food Inventory Search */}
              {foodComposer === "search" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  {/* Active Meal Draft Tray */}
                  {mealDraftItems.length > 0 && (
                    <View
                      style={{
                        backgroundColor: palette.card,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: palette.ink,
                        padding: 9,
                        gap: 7,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                          Meal Draft ({mealDraftItems.length})
                        </Text>
                        <Pressable onPress={() => setMealDraftItems([])}>
                          <Text style={{ color: palette.muted, fontSize: 11.5, fontWeight: "600" }}>
                            Clear
                          </Text>
                        </Pressable>
                      </View>

                      {mealDraftItems.map((di) => (
                        <View
                          key={di.id}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}
                            >
                              {di.name.replace(/\s*\([^)]*\)\s*$/, "")}
                            </Text>
                            <Text
                              style={{
                                color: palette.muted,
                                fontSize: 11,
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {round2(di.confirmedQty)} {di.unit} ·{" "}
                              {Math.round(di.nutrientsSnapshot.calories)} kcal ·{" "}
                              {Math.round(di.nutrientsSnapshot.proteinG)}g P
                            </Text>
                          </View>

                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <Pressable
                              onPress={() => handleToggleDraftItemUnit(di.id)}
                              style={{
                                paddingHorizontal: 7,
                                height: 28,
                                borderRadius: 6,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontSize: 10.5, fontWeight: "700" }}>
                                {di.unit === "g" ? "serv" : "g"}
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => handleScaleDraftItem(di.id, 0.75)}
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 6,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontWeight: "700" }}>−</Text>
                            </Pressable>
                            <Pressable
                              onPress={() => handleScaleDraftItem(di.id, 1.3333)}
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 6,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontWeight: "700" }}>+</Text>
                            </Pressable>
                            <Pressable
                              onPress={() =>
                                setMealDraftItems((prev) => prev.filter((x) => x.id !== di.id))
                              }
                              style={{
                                width: 28,
                                height: 28,
                                borderRadius: 6,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontSize: 11 }}>✕</Text>
                            </Pressable>
                          </View>
                        </View>
                      ))}

                      {/* Companion Suggestions Chips (<= 3) */}
                      {draftCompanionSuggestions.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 6 }}
                        >
                          {draftCompanionSuggestions.map((comp) => (
                            <Pressable
                              key={`${comp.sourceType}:${comp.sourceId}`}
                              onPress={() => handleAddCompanionToDraft(comp)}
                              style={{
                                backgroundColor: palette.subtle,
                                borderWidth: 1,
                                borderColor: palette.border,
                                paddingHorizontal: 8,
                                paddingVertical: 4,
                                borderRadius: 6,
                              }}
                            >
                              <Text style={{ color: palette.sub, fontSize: 11, fontWeight: "600" }}>
                                + {comp.dishName.length > 22 ? `${comp.dishName.slice(0, 21)}…` : comp.dishName}
                              </Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      )}

                      <Pressable
                        onPress={handleCommitMealDraft}
                        style={{
                          backgroundColor: palette.ink,
                          paddingVertical: 10,
                          borderRadius: 8,
                          alignItems: "center",
                        }}
                      >
                        <Text
                          style={{
                            color: palette.inkText,
                            fontSize: 13,
                            fontWeight: "700",
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          Log Meal ({Math.round(mealDraftTotals.calories)} kcal ·{" "}
                          {Math.round(mealDraftTotals.proteinG)}g P)
                        </Text>
                      </Pressable>
                    </View>
                  )}

                  {/* Quick Text Edit / Parse (applyFreeFormCorrectionToDraft) */}
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <TextInput
                      value={draftCorrectionText}
                      onChangeText={setDraftCorrectionText}
                      onSubmitEditing={handleApplyDraftCorrectionText}
                      returnKeyType="done"
                      placeholder="e.g. 1.5 servings, add 200g rice"
                      placeholderTextColor={palette.muted}
                      style={{
                        flex: 1,
                        backgroundColor: palette.card,
                        color: palette.text,
                        borderRadius: 7,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        fontSize: 12.5,
                      }}
                    />
                    <Pressable
                      onPress={handleApplyDraftCorrectionText}
                      style={{
                        backgroundColor: palette.ink,
                        paddingHorizontal: 12,
                        justifyContent: "center",
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
                        Apply
                      </Text>
                    </Pressable>
                  </View>

                  {/* Generic Food Inventory Search Input */}
                  <View style={{ gap: 4 }}>
                    <TextInput
                      value={foodQuery}
                      onChangeText={setFoodQuery}
                      placeholder="Search USDA, OpenFoodFacts, prepared meals..."
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.card,
                        color: palette.text,
                        borderRadius: 7,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        fontSize: 13,
                      }}
                    />
                    {isSearchingFoodApi && (
                      <Text style={{ color: palette.muted, fontSize: 11 }}>
                        Searching USDA & OpenFoodFacts...
                      </Text>
                    )}
                  </View>

                  {/* a) Matching Prepared Meals */}
                  {matchingPreparedMeals.map((rec) => {
                    const perServ = calculateRecipeServing({
                      recipe: rec,
                      quantity: 1,
                      unit: "serving",
                    });
                    const fKey = makeFoodKey("recipe", rec.id);
                    const starred = favoriteSet.has(fKey);
                    return (
                      <View
                        key={rec.id}
                        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                      >
                        <Pressable
                          onPress={() => handleAddRecipeToDraftOrLog(rec, false)}
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                            paddingVertical: 6,
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                            >
                              {rec.name}
                            </Text>
                            <Text
                              style={{
                                color: rec.cookedToday ? palette.shoutoutAccent : palette.muted,
                                fontSize: 11,
                                fontWeight: rec.cookedToday ? "700" : "400",
                              }}
                            >
                              {rec.cookedToday ? "Prepared Today" : "Prepared Meal"} · 1 serving
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {Math.round(perServ.calories)} kcal ·{" "}
                            {Math.round(perServ.proteinG)}g P
                          </Text>
                        </Pressable>

                        <Pressable
                          hitSlop={6}
                          onPress={() => handleToggleFavoriteFoodKey(fKey)}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 7,
                            backgroundColor: palette.card,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: starred ? palette.cutAccent : palette.muted,
                              fontSize: 14,
                            }}
                          >
                            {starred ? "★" : "☆"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}

                  {/* b) Matching Saved Pantry Foods */}
                  {matchingPantryBrands.map((brand) => {
                    const perServ = calculateBrandServing({
                      brand,
                      quantity: 1,
                      unit: "serving",
                    });
                    const fKey = makeFoodKey("brand", brand.id);
                    const starred = favoriteSet.has(fKey);
                    return (
                      <View
                        key={brand.id}
                        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                      >
                        <Pressable
                          onPress={() => handleAddBrandToDraft(brand)}
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                            paddingVertical: 6,
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                            >
                              {brand.productName}
                            </Text>
                            <Text style={{ color: palette.muted, fontSize: 11 }}>
                              Pantry · {brand.servingLabel}
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {Math.round(perServ.calories)} kcal ·{" "}
                            {Math.round(perServ.proteinG)}g P
                          </Text>
                        </Pressable>

                        <Pressable
                          hitSlop={6}
                          onPress={() => handleToggleFavoriteFoodKey(fKey)}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 7,
                            backgroundColor: palette.card,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: starred ? palette.cutAccent : palette.muted,
                              fontSize: 14,
                            }}
                          >
                            {starred ? "★" : "☆"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}

                  {/* c) Live Generic Food Inventory Items (USDA + OpenFoodFacts) */}
                  {unifiedGenericApiItems.slice(0, 9).map((item) => {
                    const favKey = item.foodRefId
                      ? makeFoodKey("reference", item.foodRefId)
                      : makeFoodKey("brand", resolveApiBrandId(item));
                    const starred = favoriteSet.has(favKey);
                    return (
                      <View
                        key={item.id}
                        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                      >
                        <Pressable
                          onPress={() => handleAddGenericApiItemToDraft(item)}
                          style={{
                            flex: 1,
                            flexDirection: "row",
                            justifyContent: "space-between",
                            alignItems: "center",
                            paddingVertical: 6,
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.text, fontSize: 13, fontWeight: "500" }}
                            >
                              {item.brandName ? `${item.brandName} · ${item.name}` : item.name}
                            </Text>
                            <Text style={{ color: palette.muted, fontSize: 11 }}>
                              {item.sourceBadge} · {item.servingLabel}
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {Math.round(item.nutrientsPerServing.calories)} kcal ·{" "}
                            {Math.round(item.nutrientsPerServing.proteinG)}g P
                          </Text>
                        </Pressable>

                        <Pressable
                          hitSlop={6}
                          onPress={() => handleToggleFavoriteGenericApiItem(item)}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 7,
                            backgroundColor: palette.card,
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: starred ? palette.cutAccent : palette.muted,
                              fontSize: 14,
                            }}
                          >
                            {starred ? "★" : "☆"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}

                  {/* No Search Dead-Ends: Quick Add "<foodQuery>" Fallback Card */}
                  {foodQuery.trim().length >= 2 && (
                    <View
                      style={{
                        backgroundColor: palette.card,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: palette.border,
                        padding: 9,
                        gap: 7,
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}
                      >
                        Quick Add "{foodQuery.trim()}"
                      </Text>
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TextInput
                          value={fallbackKcal}
                          onChangeText={setFallbackKcal}
                          keyboardType="numeric"
                          placeholder="kcal"
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 9,
                            paddingVertical: 6,
                            fontSize: 12.5,
                          }}
                        />
                        <TextInput
                          value={fallbackProt}
                          onChangeText={setFallbackProt}
                          keyboardType="numeric"
                          placeholder="P (g)"
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 9,
                            paddingVertical: 6,
                            fontSize: 12.5,
                          }}
                        />
                        <Pressable
                          onPress={handleQuickFallbackLog}
                          style={{
                            backgroundColor: palette.ink,
                            paddingHorizontal: 14,
                            justifyContent: "center",
                            borderRadius: 7,
                          }}
                        >
                          <Text
                            style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}
                          >
                            Log
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {foodComposer === "custom" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <TextInput
                    value={customMealName}
                    onChangeText={setCustomMealName}
                    placeholder="Meal name"
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderRadius: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      fontSize: 13,
                    }}
                  />
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {(
                      [
                        ["kcal", customMealKcal, setCustomMealKcal],
                        ["P (g)", customMealProt, setCustomMealProt],
                        ["C (g)", customMealCarb, setCustomMealCarb],
                        ["F (g)", customMealFat, setCustomMealFat],
                      ] as const
                    ).map(([ph, val, setter]) => (
                      <TextInput
                        key={ph}
                        value={val}
                        onChangeText={setter}
                        keyboardType="numeric"
                        placeholder={ph}
                        placeholderTextColor={palette.muted}
                        style={{
                          flex: 1,
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                          fontSize: 13,
                        }}
                      />
                    ))}
                  </View>

                  {customMealAtwater.atwaterKcal > 0 &&
                    (!customMealKcal.trim() || customMealAtwater.hasMacroMismatch) && (
                      <Pressable
                        onPress={() =>
                          setCustomMealKcal(String(customMealAtwater.atwaterKcal))
                        }
                        style={{
                          alignSelf: "flex-start",
                          backgroundColor: customMealAtwater.hasMacroMismatch
                            ? palette.motivateBg
                            : palette.card,
                          borderWidth: 1,
                          borderColor: customMealAtwater.hasMacroMismatch
                            ? palette.motivateBorder
                            : palette.border,
                          paddingHorizontal: 9,
                          paddingVertical: 4,
                          borderRadius: 6,
                        }}
                      >
                        <Text
                          style={{
                            color: customMealAtwater.hasMacroMismatch
                              ? palette.motivateAccent
                              : palette.sub,
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          Macros ≈ {customMealAtwater.atwaterKcal} kcal · Use
                        </Text>
                      </Pressable>
                    )}

                  <Pressable
                    onPress={handleAddCustomMeal}
                    style={{
                      backgroundColor: palette.ink,
                      paddingVertical: 9,
                      borderRadius: 8,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                      Add Meal
                    </Text>
                  </Pressable>
                </View>
              )}

              {/* Grouped Logged Meals by Slot + Utensil-Free Inline Edit */}
              {groupedActiveMeals.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No meals logged for{" "}
                  {formatDateStepperLabel(selectedDateOffset, activeDateKey).toLowerCase()}.
                </Text>
              ) : (
                groupedActiveMeals.map(({ slot, meals, totals }) => (
                  <View
                    key={slot.key}
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      paddingTop: 8,
                      gap: 6,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Text
                        style={{
                          color: palette.muted,
                          fontSize: 11,
                          fontWeight: "700",
                          textTransform: "uppercase",
                          letterSpacing: 0.4,
                        }}
                      >
                        {slot.label}
                      </Text>
                      <Text
                        style={{
                          color: palette.sub,
                          fontSize: 11.5,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {Math.round(totals.calories)} kcal · {Math.round(totals.proteinG)}g P
                      </Text>
                    </View>

                    {meals.map((meal) => {
                      const isEditingThis = editingMealId === meal.id;
                      return (
                        <View key={meal.id} style={{ gap: 6 }}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingVertical: 4,
                              gap: 8,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text
                                numberOfLines={2}
                                style={{
                                  color: palette.text,
                                  fontSize: 13.5,
                                  fontWeight: "600",
                                }}
                              >
                                {meal.items.map((i) => i.name).join(" + ")}
                              </Text>
                              <Text
                                style={{
                                  color: palette.muted,
                                  fontSize: 12,
                                  fontVariant: ["tabular-nums"],
                                }}
                              >
                                {Math.round(meal.totalNutrients.calories)} kcal ·{" "}
                                {Math.round(meal.totalNutrients.proteinG)}g P ·{" "}
                                {Math.round(meal.totalNutrients.carbsG)}g C ·{" "}
                                {Math.round(meal.totalNutrients.fatG)}g F
                              </Text>
                            </View>

                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                              <Pressable
                                hitSlop={6}
                                onPress={() => {
                                  if (isEditingThis) {
                                    setEditingMealId(null);
                                  } else {
                                    const drafts: Record<string, string> = {};
                                    for (const it of meal.items) {
                                      drafts[it.id] = String(it.confirmedQty);
                                    }
                                    setEditingItemQtyDrafts(drafts);
                                    setEditingMealId(meal.id);
                                  }
                                }}
                                style={{
                                  height: 34,
                                  paddingHorizontal: 8,
                                  borderRadius: 7,
                                  backgroundColor: isEditingThis ? palette.ink : palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text
                                  style={{
                                    color: isEditingThis ? palette.inkText : palette.sub,
                                    fontSize: 11.5,
                                    fontWeight: "600",
                                  }}
                                >
                                  Edit
                                </Text>
                              </Pressable>
                              <Pressable
                                hitSlop={6}
                                onPress={() => handleScaleMeal(meal.id, 0.8)}
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 7,
                                  backgroundColor: palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ color: palette.sub, fontWeight: "700" }}>−</Text>
                              </Pressable>
                              <Pressable
                                hitSlop={6}
                                onPress={() => handleScaleMeal(meal.id, 1.25)}
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 7,
                                  backgroundColor: palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ color: palette.sub, fontWeight: "700" }}>+</Text>
                              </Pressable>
                              <Pressable
                                hitSlop={6}
                                onPress={() =>
                                  commitState((prev) => ({
                                    ...prev,
                                    mealLogs: prev.mealLogs.filter((m) => m.id !== meal.id),
                                  }))
                                }
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 7,
                                  backgroundColor: palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                              </Pressable>
                            </View>
                          </View>

                          {isEditingThis && (
                            <View
                              style={{
                                backgroundColor: palette.subtle,
                                borderRadius: 8,
                                padding: 9,
                                gap: 8,
                              }}
                            >
                              <View style={{ flexDirection: "row", gap: 5 }}>
                                {MEAL_SLOT_OPTIONS.map((sl) => {
                                  const activeSl = meal.mealSlot === sl.key;
                                  return (
                                    <Pressable
                                      key={sl.key}
                                      onPress={() => handleChangeMealSlot(meal.id, sl.key)}
                                      style={{
                                        flex: 1,
                                        paddingVertical: 4,
                                        borderRadius: 6,
                                        borderWidth: 1,
                                        borderColor: activeSl ? palette.ink : palette.border,
                                        backgroundColor: activeSl ? palette.ink : palette.card,
                                        alignItems: "center",
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: activeSl ? palette.inkText : palette.sub,
                                          fontSize: 11,
                                          fontWeight: "600",
                                        }}
                                      >
                                        {sl.label}
                                      </Text>
                                    </Pressable>
                                  );
                                })}
                              </View>

                              {meal.items.map((it) => {
                                const dispUnit =
                                  it.unit === "utensil" ? "serving" : it.unit;
                                return (
                                  <View
                                    key={it.id}
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      gap: 6,
                                    }}
                                  >
                                    <Text
                                      numberOfLines={1}
                                      style={{
                                        flex: 1,
                                        color: palette.text,
                                        fontSize: 12,
                                        fontWeight: "500",
                                      }}
                                    >
                                      {it.name.replace(/\s*\([^)]*\)\s*$/, "")}
                                    </Text>
                                    <TextInput
                                      value={editingItemQtyDrafts[it.id] ?? String(it.confirmedQty)}
                                      onChangeText={(val) =>
                                        setEditingItemQtyDrafts((prev) => ({
                                          ...prev,
                                          [it.id]: val,
                                        }))
                                      }
                                      keyboardType="decimal-pad"
                                      style={{
                                        width: 58,
                                        backgroundColor: palette.card,
                                        color: palette.text,
                                        borderRadius: 6,
                                        paddingHorizontal: 7,
                                        paddingVertical: 4,
                                        fontSize: 12,
                                        textAlign: "center",
                                      }}
                                    />
                                    <Text style={{ color: palette.muted, fontSize: 11 }}>
                                      {dispUnit}
                                    </Text>
                                    <Pressable
                                      onPress={() => handleApplyMealItemQty(meal.id, it.id)}
                                      style={{
                                        backgroundColor: palette.ink,
                                        paddingHorizontal: 8,
                                        paddingVertical: 5,
                                        borderRadius: 6,
                                      }}
                                    >
                                      <Text
                                        style={{
                                          color: palette.inkText,
                                          fontSize: 11,
                                          fontWeight: "700",
                                        }}
                                      >
                                        Set
                                      </Text>
                                    </Pressable>
                                    <Pressable
                                      onPress={() => handleRemoveMealItem(meal.id, it.id)}
                                      style={{
                                        width: 28,
                                        height: 28,
                                        borderRadius: 6,
                                        backgroundColor: palette.card,
                                        alignItems: "center",
                                        justifyContent: "center",
                                      }}
                                    >
                                      <Text style={{ color: palette.sub, fontSize: 11 }}>✕</Text>
                                    </Pressable>
                                  </View>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                ))
              )}

              {/* End-of-Day "Logged everything?" Check */}
              {activeDateMeals.length > 0 && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    borderTopWidth: 1,
                    borderTopColor: palette.border,
                    paddingTop: 9,
                  }}
                >
                  <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "500" }}>
                    Logged everything?
                  </Text>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Pressable
                      onPress={() => handleSetLogCompleteness("complete")}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: isConfirmedCompleteToday
                          ? palette.shoutoutAccent
                          : palette.border,
                        backgroundColor: isConfirmedCompleteToday
                          ? palette.shoutoutBg
                          : palette.subtle,
                      }}
                    >
                      <Text
                        style={{
                          color: isConfirmedCompleteToday
                            ? palette.shoutoutAccent
                            : palette.sub,
                          fontSize: 11.5,
                          fontWeight: "700",
                        }}
                      >
                        ✓ Yes
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => handleSetLogCompleteness("incomplete")}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: isMarkedIncompleteToday
                          ? palette.motivateAccent
                          : palette.border,
                        backgroundColor: isMarkedIncompleteToday
                          ? palette.motivateBg
                          : palette.subtle,
                      }}
                    >
                      <Text
                        style={{
                          color: isMarkedIncompleteToday
                            ? palette.motivateAccent
                            : palette.sub,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        Not all
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>

            {/* 4. Activity & Burn Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                    Activity & Burn
                  </Text>
                  {ledger.hevyLiftBurnKcal + ledger.extraActivityBurnKcal > 0 && (
                    <Text
                      style={{
                        color: palette.muted,
                        fontSize: 12,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      +{Math.round(ledger.hevyLiftBurnKcal + ledger.extraActivityBurnKcal)} kcal
                    </Text>
                  )}
                </View>

                <Pressable
                  testID="btn-add-activity"
                  hitSlop={6}
                  onPress={() => setShowActivityComposer((v) => !v)}
                  style={{
                    borderWidth: 1,
                    borderColor: showActivityComposer ? palette.ink : palette.border,
                    backgroundColor: showActivityComposer ? palette.ink : palette.card,
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    borderRadius: 7,
                  }}
                >
                  <Text
                    style={{
                      color: showActivityComposer ? palette.inkText : palette.text,
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    + Log
                  </Text>
                </Pressable>
              </View>

              {ledger.cardioOverlapDetected && (
                <View
                  style={{
                    backgroundColor: palette.motivateBg,
                    borderWidth: 1,
                    borderColor: palette.motivateBorder,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                  }}
                >
                  <Text
                    style={{ color: palette.motivateAccent, fontSize: 11.5, fontWeight: "600" }}
                  >
                    Cardio logged in both Hevy & Activity — tap to edit duplicate.
                  </Text>
                </View>
              )}

              {showActivityComposer && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    {ACTIVITY_OPTIONS.map((opt) => {
                      const active = actType === opt.type;
                      return (
                        <Pressable
                          key={opt.type}
                          onPress={() => setActType(opt.type)}
                          style={{
                            paddingHorizontal: 11,
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: active ? palette.ink : palette.border,
                            backgroundColor: active ? palette.ink : palette.card,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? palette.inkText : palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = actIntensity === opt.key;
                      return (
                        <Pressable
                          key={opt.key}
                          onPress={() => setActIntensity(opt.key)}
                          style={{
                            flex: 1,
                            alignItems: "center",
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: active ? palette.ink : palette.border,
                            backgroundColor: active ? palette.ink : palette.card,
                          }}
                        >
                          <Text
                            style={{
                              color: active ? palette.inkText : palette.sub,
                              fontSize: 11.5,
                              fontWeight: "600",
                            }}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: palette.muted, fontSize: 11 }}>Minutes</Text>
                      <TextInput
                        value={actMinutes}
                        onChangeText={setActMinutes}
                        keyboardType="numeric"
                        placeholder="30"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 9,
                          paddingVertical: 6,
                          fontSize: 13,
                        }}
                      />
                    </View>

                    {supportsDistanceKm && (
                      <View style={{ width: 68, gap: 3 }}>
                        <Text style={{ color: palette.muted, fontSize: 11 }}>km (opt)</Text>
                        <TextInput
                          value={actDistanceKm}
                          onChangeText={setActDistanceKm}
                          keyboardType="decimal-pad"
                          placeholder="5.0"
                          placeholderTextColor={palette.muted}
                          style={{
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 6,
                            fontSize: 13,
                          }}
                        />
                      </View>
                    )}

                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: palette.muted, fontSize: 11 }}>
                        kcal (~{estimatedActivityKcal})
                      </Text>
                      <TextInput
                        value={actKcalOverride}
                        onChangeText={setActKcalOverride}
                        keyboardType="numeric"
                        placeholder={`${estimatedActivityKcal}`}
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 9,
                          paddingVertical: 6,
                          fontSize: 13,
                        }}
                      />
                    </View>

                    <Pressable
                      testID="btn-submit-activity"
                      onPress={handleAddActivity}
                      style={{
                        alignSelf: "flex-end",
                        backgroundColor: palette.ink,
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                        Add
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {activeDateHevyWorkouts.map((wk) => {
                const workingSets = wk.exercises.reduce(
                  (s, ex) => s + ex.sets.filter((st) => st.type !== "warmup").length,
                  0
                );
                const burnInfo = computeSingleHevyWorkoutBurn(wk);
                const isEditingWk =
                  editingBurnTarget?.kind === "hevy" && editingBurnTarget.id === wk.id;

                return (
                  <View
                    key={wk.id}
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      paddingTop: 7,
                      gap: 6,
                    }}
                  >
                    <Pressable
                      onPress={() => {
                        if (isEditingWk) {
                          setEditingBurnTarget(null);
                        } else {
                          setEditingBurnKcalDraft(String(burnInfo.effectiveKcal));
                          setEditingBurnTarget({ kind: "hevy", id: wk.id });
                        }
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <View style={{ flex: 1, gap: 1 }}>
                        <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                          {wk.title}
                        </Text>
                        <Text style={{ color: palette.hevyLink, fontSize: 11.5, fontWeight: "600" }}>
                          Hevy · {wk.exercises.length} movements · {workingSets} sets · tap to edit burn
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: palette.text,
                          fontSize: 13,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        +{burnInfo.effectiveKcal} kcal
                      </Text>
                    </Pressable>

                    {isEditingWk && (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <TextInput
                          value={editingBurnKcalDraft}
                          onChangeText={setEditingBurnKcalDraft}
                          keyboardType="numeric"
                          placeholder={String(burnInfo.autoKcal)}
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            fontSize: 13,
                          }}
                        />
                        <Pressable
                          onPress={handleSaveEditedBurn}
                          style={{
                            backgroundColor: palette.ink,
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
                            Save
                          </Text>
                        </Pressable>
                        {burnInfo.isOverridden && (
                          <Pressable
                            onPress={() => handleResetHevyBurnOverride(wk.id)}
                            style={{
                              backgroundColor: palette.subtle,
                              paddingHorizontal: 10,
                              paddingVertical: 7,
                              borderRadius: 7,
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "600" }}>
                              Auto ({burnInfo.autoKcal})
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}

              {activeDateHevyWorkouts.length === 0 && activeDateActivities.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No workouts or extra cardio logged.
                </Text>
              ) : (
                activeDateActivities.map((act) => {
                  const isEditingAct =
                    editingBurnTarget?.kind === "activity" && editingBurnTarget.id === act.id;
                  return (
                    <View
                      key={act.id}
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        paddingTop: 7,
                        gap: 6,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <Pressable
                          onPress={() => {
                            if (isEditingAct) {
                              setEditingBurnTarget(null);
                            } else {
                              setEditingBurnKcalDraft(String(Math.round(act.caloriesBurned)));
                              setEditingBurnTarget({ kind: "activity", id: act.id });
                            }
                          }}
                          style={{ flex: 1 }}
                        >
                          <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                            {act.title} · {act.durationMinutes}m
                            {act.distanceKm ? ` · ${act.distanceKm} km` : ""}
                          </Text>
                          <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                            {act.intensity.charAt(0).toUpperCase() + act.intensity.slice(1)} · tap to edit kcal
                          </Text>
                        </Pressable>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Pressable
                            onPress={() => {
                              setEditingBurnKcalDraft(String(Math.round(act.caloriesBurned)));
                              setEditingBurnTarget({ kind: "activity", id: act.id });
                            }}
                          >
                            <Text
                              style={{
                                color: palette.text,
                                fontSize: 13,
                                fontWeight: "600",
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              +{Math.round(act.caloriesBurned)} kcal
                            </Text>
                          </Pressable>
                          <Pressable
                            hitSlop={6}
                            onPress={() =>
                              commitState((prev) => ({
                                ...prev,
                                extraActivities: (prev.extraActivities ?? []).filter(
                                  (a) => a.id !== act.id
                                ),
                              }))
                            }
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 7,
                              backgroundColor: palette.subtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                          </Pressable>
                        </View>
                      </View>

                      {isEditingAct && (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <TextInput
                            value={editingBurnKcalDraft}
                            onChangeText={setEditingBurnKcalDraft}
                            keyboardType="numeric"
                            style={{
                              flex: 1,
                              backgroundColor: palette.subtle,
                              color: palette.text,
                              borderRadius: 7,
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              fontSize: 13,
                            }}
                          />
                          <Pressable
                            onPress={handleSaveEditedBurn}
                            style={{
                              backgroundColor: palette.ink,
                              paddingHorizontal: 12,
                              paddingVertical: 7,
                              borderRadius: 7,
                            }}
                          >
                            <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
                              Save
                            </Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </View>
          </>
        ) : activeTab === "plan" ? (
          <>
            {/* TAB 2 — PLAN: Weekday-Mapped 7-Day Strip + Hevy Routines First + "+ New" + Honest CTAs */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 12,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                  Weekly Plan ({resolvedLiftWeekdays.length} lift days)
                </Text>

                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Pressable
                    onPress={() => setShowScheduleEditor((v) => !v)}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 5,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: showScheduleEditor ? palette.ink : palette.border,
                      backgroundColor: showScheduleEditor ? palette.ink : palette.subtle,
                    }}
                  >
                    <Text
                      style={{
                        color: showScheduleEditor ? palette.inkText : palette.sub,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      Lift Days
                    </Text>
                  </Pressable>

                  <Pressable
                    testID="btn-new-routine"
                    onPress={() => {
                      setPlanViewMode("new");
                      setNewRoutineTitle("Custom Session");
                      setNewRoutineRows([]);
                      setShowAddExercise(true);
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: planViewMode === "new" ? palette.ink : palette.border,
                      backgroundColor: planViewMode === "new" ? palette.ink : palette.card,
                    }}
                  >
                    <Text
                      style={{
                        color: planViewMode === "new" ? palette.inkText : palette.text,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      + New
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={{ flexDirection: "row", gap: 4 }}>
                {weeklyPlanDays.map((day) => {
                  const selected =
                    planViewMode === "week" && selectedPlanWeekday === day.weekdayKey;
                  const completed = Boolean(day.completedWorkoutTitle);
                  return (
                    <Pressable
                      key={day.weekdayKey}
                      onPress={() => {
                        setPlanViewMode("week");
                        setSelectedPlanWeekday(day.weekdayKey);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 7,
                        paddingHorizontal: 2,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: selected
                          ? palette.ink
                          : day.isToday
                            ? palette.sub
                            : palette.border,
                        backgroundColor: selected ? palette.ink : palette.tile,
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <Text
                        style={{
                          color: selected ? palette.inkText : palette.sub,
                          fontSize: 10.5,
                          fontWeight: "700",
                        }}
                      >
                        {day.shortLabel}
                      </Text>

                      {completed ? (
                        <Text
                          style={{
                            color: selected ? palette.inkText : palette.shoutoutAccent,
                            fontSize: 10,
                            fontWeight: "800",
                          }}
                        >
                          ✓
                        </Text>
                      ) : (
                        <View
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 99,
                            backgroundColor: day.isLiftDay
                              ? selected
                                ? palette.inkText
                                : phase === "lean_bulk"
                                  ? palette.bulkAccent
                                  : palette.cutAccent
                              : "transparent",
                            borderWidth: day.isLiftDay ? 0 : 1,
                            borderColor: selected ? palette.inkText : palette.muted,
                          }}
                        />
                      )}

                      <Text
                        numberOfLines={1}
                        style={{
                          color: selected ? palette.inkText : palette.muted,
                          fontSize: 9.5,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {day.targetKcal}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {showScheduleEditor && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 8,
                    padding: 9,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", gap: 5 }}>
                    {WEEKDAY_KEYS.map((wk) => {
                      const isLift = resolvedLiftWeekdays.includes(wk);
                      return (
                        <Pressable
                          key={wk}
                          onPress={() => togglePlanLiftWeekday(wk)}
                          style={{
                            flex: 1,
                            paddingVertical: 6,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isLift ? palette.ink : palette.border,
                            backgroundColor: isLift ? palette.ink : palette.card,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: isLift ? palette.inkText : palette.sub,
                              fontSize: 11,
                              fontWeight: "700",
                            }}
                          >
                            {WEEKDAY_SINGLE_LETTERS[wk]}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text style={{ color: palette.muted, fontSize: 11.5 }}>Session Cap</Text>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {([45, 60, 75] as const).map((cap) => {
                        const active = (appState.phaseConfig.sessionCapMinutes || 60) === cap;
                        return (
                          <Pressable
                            key={cap}
                            onPress={() => {
                              commitState((prev) => ({
                                ...prev,
                                phaseConfig: { ...prev.phaseConfig, sessionCapMinutes: cap },
                              }));
                              setEditedWeekdayRows({});
                            }}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 6,
                              borderWidth: 1,
                              borderColor: active ? palette.ink : palette.border,
                              backgroundColor: active ? palette.ink : palette.card,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? palette.inkText : palette.sub,
                                fontSize: 11.5,
                                fontWeight: "600",
                              }}
                            >
                              {cap}m
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                </View>
              )}

              {appState.hevyRoutines.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                >
                  <Pressable
                    onPress={() => setPlanViewMode("week")}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: planViewMode === "week" ? palette.ink : palette.border,
                      backgroundColor: planViewMode === "week" ? palette.subtle : palette.card,
                    }}
                  >
                    <Text
                      style={{
                        color: planViewMode === "week" ? palette.text : palette.muted,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      Week Rotation
                    </Text>
                  </Pressable>
                  {appState.hevyRoutines.map((rt, rIdx) => {
                    const active = planViewMode === "saved" && savedRoutineIdx === rIdx;
                    return (
                      <Pressable
                        key={rt.id}
                        onPress={() => {
                          setPlanViewMode("saved");
                          setSavedRoutineIdx(rIdx);
                        }}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 7,
                          borderWidth: 1,
                          borderColor: active ? palette.ink : palette.border,
                          backgroundColor: active ? palette.subtle : palette.card,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            color: active ? palette.text : palette.muted,
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          {rt.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            {planViewMode === "week" && !selectedPlanDay.isLiftDay ? (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  padding: 16,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 10,
                }}
              >
                <View style={{ gap: 3 }}>
                  <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                    {selectedPlanDay.shortLabel} · Rest & Recovery
                  </Text>
                  <Text style={{ color: palette.sub, fontSize: 12.5, lineHeight: 18 }}>
                    Recovery target is {selectedPlanDay.targetKcal} kcal with full muscle-sparing protein.
                  </Text>
                </View>

                <Pressable
                  onPress={() => togglePlanLiftWeekday(selectedPlanWeekday)}
                  style={{
                    alignSelf: "flex-start",
                    borderWidth: 1,
                    borderColor: palette.ink,
                    backgroundColor: palette.card,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 8,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                    Make Lift Day
                  </Text>
                </Pressable>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 10,
                }}
              >
                {planViewMode === "new" && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <TextInput
                      value={newRoutineTitle}
                      onChangeText={setNewRoutineTitle}
                      placeholder="New Routine Title (e.g. Upper Push)"
                      placeholderTextColor={palette.muted}
                      style={{
                        flex: 1,
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 14,
                        fontWeight: "700",
                      }}
                    />
                    <Pressable
                      onPress={() => {
                        setPlanViewMode("week");
                        setShowAddExercise(false);
                      }}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: 8,
                        backgroundColor: palette.subtle,
                      }}
                    >
                      <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "600" }}>
                        Week
                      </Text>
                    </Pressable>
                  </View>
                )}

                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, gap: 4 }}>
                    {planViewMode !== "new" && (
                      <Text style={{ color: palette.text, fontSize: 15.5, fontWeight: "700" }}>
                        {planViewMode === "saved" && activeSavedRoutine
                          ? activeSavedRoutine.title
                          : activeWeekRoutine.sessionTitle}
                      </Text>
                    )}
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 6,
                      }}
                    >
                      <View
                        style={{
                          backgroundColor: palette.subtle,
                          borderWidth: 1,
                          borderColor: palette.border,
                          borderRadius: 5,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                        }}
                      >
                        <Text style={{ color: palette.sub, fontSize: 11, fontWeight: "600" }}>
                          {planViewMode === "new"
                            ? "Build from scratch"
                            : planViewMode === "saved"
                              ? activeSavedRoutine?.id.startsWith("rt_")
                                ? "Local Draft"
                                : "Hevy Routine"
                              : activeWeekRoutine.adaptationTag}
                        </Text>
                      </View>
                      <Text
                        style={{
                          color: palette.muted,
                          fontSize: 11.5,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {totalWorkingSets} sets · ~{liveMinutes}m
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {planViewMode === "week" &&
                      Boolean(editedWeekdayRows[selectedPlanWeekday]) && (
                        <Pressable
                          hitSlop={6}
                          onPress={handleResetEditedWeekdayRoutine}
                          style={{
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "600" }}>
                            Reset
                          </Text>
                        </Pressable>
                      )}

                    <Pressable
                      hitSlop={6}
                      onPress={() => setShowAddExercise((v) => !v)}
                      style={{
                        borderWidth: 1,
                        borderColor: palette.border,
                        backgroundColor: palette.card,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                        + Movement
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {showAddExercise && (
                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 8,
                      padding: 10,
                      gap: 8,
                    }}
                  >
                    <TextInput
                      value={exerciseSearch}
                      onChangeText={setExerciseSearch}
                      placeholder="Search Hevy exercise catalog..."
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.card,
                        color: palette.text,
                        borderRadius: 7,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        fontSize: 13,
                      }}
                    />
                    {filteredExerciseCatalog.slice(0, 6).map((tpl) => (
                      <Pressable
                        key={tpl.id}
                        onPress={() => {
                          updateRoutineExercises((rows) => [
                            ...rows,
                            {
                              templateId: tpl.id,
                              title: tpl.title,
                              sets: phase === "cut" ? 3 : 4,
                              repStart: phase === "cut" ? 6 : 8,
                              repEnd: phase === "cut" ? 8 : 12,
                              restSeconds: 120,
                            },
                          ]);
                          if (planViewMode !== "new") {
                            setShowAddExercise(false);
                          }
                          setExerciseSearch("");
                        }}
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 13, fontWeight: "500" }}>
                          {tpl.title}
                        </Text>
                        <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                          +
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                {displayedExercises.length === 0 ? (
                  <Text style={{ color: palette.muted, fontSize: 13, paddingVertical: 6 }}>
                    Tap + Movement above to pick exercises from the verified Hevy catalog.
                  </Text>
                ) : (
                  displayedExercises.map((ex, idx) => {
                    const eqKind = detectEquipment(ex.title);
                    return (
                      <View
                        key={`${ex.templateId}_${idx}`}
                        style={{
                          paddingVertical: 9,
                          borderBottomWidth: idx === displayedExercises.length - 1 ? 0 : 1,
                          borderBottomColor: palette.border,
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                          <View
                            style={{
                              width: 36,
                              height: 36,
                              borderRadius: 8,
                              backgroundColor: palette.tile,
                              borderWidth: 1,
                              borderColor: palette.border,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <EquipmentGlyphNative kind={eqKind} color={palette.sub} size={17} />
                          </View>

                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={2}
                              style={{
                                color: palette.text,
                                fontSize: 14,
                                fontWeight: "600",
                                lineHeight: 19,
                              }}
                            >
                              {ex.title}
                            </Text>
                          </View>
                        </View>

                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingLeft: 46,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <View style={{ flexDirection: "row", gap: 3 }}>
                              {Array.from({ length: ex.sets }).map((_, pi) => (
                                <View
                                  key={pi}
                                  style={{
                                    width: 6,
                                    height: 6,
                                    borderRadius: 2,
                                    backgroundColor:
                                      phase === "lean_bulk"
                                        ? palette.bulkAccent
                                        : palette.cutAccent,
                                  }}
                                />
                              ))}
                            </View>
                            <Text
                              style={{
                                color: palette.muted,
                                fontSize: 12.5,
                                fontWeight: "600",
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {ex.sets} × {ex.repStart}–{ex.repEnd}
                            </Text>
                          </View>

                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <Pressable
                              hitSlop={6}
                              onPress={() =>
                                updateRoutineExercises((rows) =>
                                  rows.map((r, i) =>
                                    i === idx ? { ...r, sets: Math.max(1, r.sets - 1) } : r
                                  )
                                )
                              }
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: palette.border,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontWeight: "700", fontSize: 15 }}>
                                −
                              </Text>
                            </Pressable>
                            <Pressable
                              hitSlop={6}
                              onPress={() =>
                                updateRoutineExercises((rows) =>
                                  rows.map((r, i) =>
                                    i === idx ? { ...r, sets: Math.min(6, r.sets + 1) } : r
                                  )
                                )
                              }
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: palette.border,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontWeight: "700", fontSize: 15 }}>
                                +
                              </Text>
                            </Pressable>
                            <Pressable
                              hitSlop={6}
                              onPress={() => handleSwapExercise(idx)}
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: palette.border,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontSize: 13 }}>⇄</Text>
                            </Pressable>
                            <Pressable
                              hitSlop={6}
                              onPress={() =>
                                updateRoutineExercises((rows) => rows.filter((_, i) => i !== idx))
                              }
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: palette.border,
                                backgroundColor: palette.subtle,
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    );
                  })
                )}

                {pendingReplaceRoutines.length > 0 && (
                  <View
                    style={{
                      backgroundColor: palette.motivateBg,
                      borderWidth: 1,
                      borderColor: palette.motivateBorder,
                      borderRadius: 9,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <Text
                      style={{
                        color: palette.motivateAccent,
                        fontSize: 12,
                        fontWeight: "700",
                      }}
                    >
                      Free Hevy 4-routine limit — tap a routine to replace in-place:
                    </Text>
                    {pendingReplaceRoutines.map((er) => (
                      <Pressable
                        key={er.id}
                        onPress={() => void handlePushRoutineToHevy(er.id)}
                        style={{
                          backgroundColor: palette.card,
                          borderWidth: 1,
                          borderColor: palette.border,
                          borderRadius: 7,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ color: palette.text, fontSize: 13, fontWeight: "600", flex: 1 }}
                        >
                          {er.title}
                        </Text>
                        <Text style={{ color: palette.hevyLink, fontSize: 12, fontWeight: "700" }}>
                          Replace →
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                {isHevyConnected ? (
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        testID="btn-save-routine"
                        disabled={displayedExercises.length === 0 || isPushingRoutine}
                        onPress={() => void handlePushRoutineToHevy()}
                        style={{
                          flex: 1,
                          backgroundColor: palette.hevyLink,
                          paddingVertical: 12,
                          borderRadius: 9,
                          alignItems: "center",
                          opacity:
                            displayedExercises.length === 0 || isPushingRoutine ? 0.45 : 1,
                        }}
                      >
                        <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                          {isPushingRoutine ? "Syncing..." : "Sync Routine to Hevy"}
                        </Text>
                      </Pressable>

                      {planViewMode === "saved" &&
                      activeSavedRoutine &&
                      activeSavedRoutine.id.startsWith("rt_") ? (
                        <Pressable
                          onPress={() => {
                            commitState((prev) => {
                              const remaining = prev.hevyRoutines.filter(
                                (r) => r.id !== activeSavedRoutine.id
                              );
                              if (remaining.length === 0) setPlanViewMode("week");
                              return { ...prev, hevyRoutines: remaining };
                            });
                            setSavedRoutineIdx(0);
                            flashNotice("Draft removed");
                          }}
                          style={{
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                            paddingHorizontal: 14,
                            justifyContent: "center",
                            borderRadius: 9,
                          }}
                        >
                          <Text style={{ color: palette.protein, fontSize: 13, fontWeight: "600" }}>
                            Delete
                          </Text>
                        </Pressable>
                      ) : (
                        <Pressable
                          disabled={displayedExercises.length === 0}
                          onPress={handleSaveLocalRoutineDraft}
                          style={{
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                            paddingHorizontal: 13,
                            justifyContent: "center",
                            borderRadius: 9,
                            opacity: displayedExercises.length === 0 ? 0.45 : 1,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}>
                            Save Draft
                          </Text>
                        </Pressable>
                      )}
                    </View>

                    {planViewMode === "week" && resolvedLiftWeekdays.length > 1 && (
                      <Pressable
                        disabled={isPushingRoutine}
                        onPress={() => void handlePushAllWeekLiftDaysToHevy()}
                        style={{
                          borderWidth: 1,
                          borderColor: palette.hevyLink,
                          backgroundColor: palette.card,
                          paddingVertical: 9,
                          borderRadius: 8,
                          alignItems: "center",
                          opacity: isPushingRoutine ? 0.5 : 1,
                        }}
                      >
                        <Text style={{ color: palette.hevyLink, fontSize: 12.5, fontWeight: "700" }}>
                          Sync All {resolvedLiftWeekdays.length} Lift Days
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ) : (
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <Pressable
                      onPress={openHevyOAuthFlow}
                      style={{
                        backgroundColor: palette.hevyLink,
                        paddingVertical: 12,
                        borderRadius: 9,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                        Connect Hevy to Send Routine
                      </Text>
                    </Pressable>

                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        testID="btn-save-routine"
                        disabled={displayedExercises.length === 0}
                        onPress={handleSaveLocalRoutineDraft}
                        style={{
                          flex: 1,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          paddingVertical: 9,
                          borderRadius: 8,
                          alignItems: "center",
                          opacity: displayedExercises.length === 0 ? 0.45 : 1,
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}>
                          Save Local Draft
                        </Text>
                      </Pressable>

                      {displayedExercises.length > 0 && (
                        <Pressable
                          onPress={handleLogOfflineSessionBurn}
                          style={{
                            flex: 1,
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                            paddingVertical: 9,
                            borderRadius: 8,
                            alignItems: "center",
                          }}
                        >
                          <Text
                            style={{
                              color: palette.text,
                              fontSize: 12,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            Log Session Burn (+~{Math.round(liveMinutes * 5.2)} kcal)
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                )}
              </View>
            )}
          </>
        ) : (
          <>
            {/* TAB 3 — PROGRESS: Read-Only "Am I On Track?" Hero */}
            {progressView.planAdjustment.visible && (
              <View
                style={{
                  backgroundColor: palette.motivateBg,
                  borderRadius: 12,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: palette.motivateBorder,
                  gap: 10,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                  Plan Target Adjusted
                </Text>
                <Text style={{ color: palette.sub, fontSize: 12.5, lineHeight: 18 }}>
                  {progressView.planAdjustment.summary}
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable
                    onPress={() =>
                      handleExtendPlanTimeline(
                        progressView.planAdjustment.suggestedExtendWeeks
                      )
                    }
                    style={{
                      flex: 1,
                      backgroundColor: palette.ink,
                      paddingVertical: 9,
                      borderRadius: 8,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                      Extend +{progressView.planAdjustment.suggestedExtendWeeks} wks
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleKeepTargetDate}
                    style={{
                      flex: 1,
                      borderWidth: 1,
                      borderColor: palette.border,
                      backgroundColor: palette.card,
                      paddingVertical: 9,
                      borderRadius: 8,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}>
                      Keep Date
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 11,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Trend vs. Plan
                </Text>

                <View
                  style={{
                    backgroundColor:
                      progressView.paceDeltaKg >= -0.25
                        ? palette.shoutoutBg
                        : palette.motivateBg,
                    borderWidth: 1,
                    borderColor:
                      progressView.paceDeltaKg >= -0.25
                        ? palette.shoutoutBorder
                        : palette.motivateBorder,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}
                >
                  <Text
                    style={{
                      color:
                        progressView.paceDeltaKg >= -0.25
                          ? palette.shoutoutAccent
                          : palette.motivateAccent,
                      fontSize: 11,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {Math.abs(progressView.paceDeltaKg) < 0.2
                      ? "On Pace"
                      : progressView.paceDeltaKg > 0
                        ? `${formatWeight(progressView.paceDeltaKg, unit, 1)} ahead`
                        : `${formatWeight(Math.abs(progressView.paceDeltaKg), unit, 1)} behind`}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
                {[
                  {
                    label: "Start",
                    val: formatWeight(progressView.startWeightKg, unit, 1),
                  },
                  {
                    label: "Trend",
                    val: formatWeight(progressView.currentTrendWeightKg, unit, 1),
                  },
                  {
                    label: "Goal",
                    val: formatWeight(progressView.goalWeightKg, unit, 1),
                  },
                ].map((tile) => (
                  <View
                    key={tile.label}
                    style={{
                      flex: 1,
                      backgroundColor: palette.tile,
                      borderWidth: 1,
                      borderColor: palette.border,
                      borderRadius: 8,
                      padding: 9,
                      gap: 2,
                    }}
                  >
                    <Text style={{ color: palette.muted, fontSize: 11 }}>{tile.label}</Text>
                    <Text
                      style={{
                        color: palette.text,
                        fontSize: 14,
                        fontWeight: "700",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {tile.val}
                    </Text>
                  </View>
                ))}
              </View>

              <View
                style={{
                  backgroundColor: palette.tile,
                  borderRadius: 9,
                  borderWidth: 1,
                  borderColor: palette.border,
                  paddingVertical: 8,
                  paddingHorizontal: 6,
                  gap: 4,
                }}
              >
                <Svg width="100%" height={116} viewBox="0 0 320 116">
                  <Line
                    x1="16"
                    y1="104"
                    x2="304"
                    y2="104"
                    stroke={palette.border}
                    strokeWidth={1}
                  />
                  {progressSvgGeometry.planLine.length > 0 && (
                    <Polyline
                      points={progressSvgGeometry.planLine}
                      fill="none"
                      stroke={palette.muted}
                      strokeWidth={1.7}
                      strokeDasharray="4,4"
                    />
                  )}
                  {progressSvgGeometry.trendLine.length > 0 && (
                    <Polyline
                      points={progressSvgGeometry.trendLine}
                      fill="none"
                      stroke={palette.ink}
                      strokeWidth={2.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {progressSvgGeometry.trendCircles.map((c, idx) => (
                    <Circle key={idx} cx={c.x} cy={c.y} r={3.2} fill={palette.ink} />
                  ))}
                </Svg>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    paddingHorizontal: 8,
                  }}
                >
                  <Text style={{ color: palette.muted, fontSize: 10.5 }}>
                    {progressView.chartPoints[0]?.label ?? "Start"}
                  </Text>
                  <Text style={{ color: palette.sub, fontSize: 10.5, fontWeight: "600" }}>
                    — Trend · -- Plan ({progressView.progressPct}%)
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 10.5 }}>
                    {progressView.chartPoints[progressView.chartPoints.length - 1]?.label ??
                      "Goal"}
                  </Text>
                </View>
              </View>

              {appState.scaleEntries.length < 2 && (
                <Text style={{ color: palette.muted, fontSize: 11.5, lineHeight: 16 }}>
                  Log weight in Hevy or check in 2–3×/wk to plot your smoothed trend.
                </Text>
              )}

              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <Pressable
                  onPress={() => {
                    syncDraftFormsFromState(appState);
                    setSettingsTab("goal");
                    setShowSettingsModal(true);
                  }}
                  style={{ paddingVertical: 2 }}
                >
                  <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "600" }}>
                    Weight syncs from Hevy · Goal →
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    if (!showProgressCheckIn) {
                      setCheckInWeightInput(formatWeightNumber(ledger.currentWeightKg, unit));
                    }
                    setShowProgressCheckIn((v) => !v);
                  }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: showProgressCheckIn ? palette.ink : palette.border,
                    backgroundColor: showProgressCheckIn ? palette.ink : palette.subtle,
                  }}
                >
                  <Text
                    style={{
                      color: showProgressCheckIn ? palette.inkText : palette.text,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    Check in
                  </Text>
                </Pressable>
              </View>

              {showProgressCheckIn && (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    value={checkInWeightInput}
                    onChangeText={setCheckInWeightInput}
                    keyboardType="decimal-pad"
                    placeholder={`${formatWeightNumber(ledger.currentWeightKg, unit)} ${unit}`}
                    placeholderTextColor={palette.muted}
                    style={{
                      flex: 1,
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13.5,
                      fontWeight: "600",
                    }}
                  />
                  <Pressable
                    onPress={() => {
                      handleWeightCheckIn();
                      setShowProgressCheckIn(false);
                    }}
                    style={{
                      backgroundColor: palette.ink,
                      paddingHorizontal: 16,
                      justifyContent: "center",
                      borderRadius: 8,
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                      Save
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>

            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 11,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    color: palette.text,
                    fontSize: 13.5,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  7d Avg: {progressView.avgConsumed7Kcal} / {progressView.avgTarget7Kcal} kcal
                </Text>
                <Text
                  style={{
                    color: palette.muted,
                    fontSize: 11.5,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {progressView.loggedDays7}/7 logged
                </Text>
              </View>

              <View style={{ flexDirection: "row", gap: 5 }}>
                {progressView.weekStrip.map((wd) => {
                  const statusColor =
                    wd.status === "on_target"
                      ? palette.shoutoutAccent
                      : wd.status === "over"
                        ? palette.motivateAccent
                        : palette.muted;
                  const statusGlyph =
                    wd.status === "on_target"
                      ? "✓"
                      : wd.status === "over"
                        ? "+"
                        : wd.status === "partial"
                          ? "~"
                          : "—";

                  return (
                    <Pressable
                      key={wd.dateKey}
                      onPress={() => {
                        const diff = daysBetweenDateKeys(todayKey, wd.dateKey);
                        setSelectedDateOffset(Math.max(-14, Math.min(0, diff)));
                        setActiveTab("today");
                      }}
                      style={{
                        flex: 1,
                        backgroundColor: palette.tile,
                        borderWidth: 1,
                        borderColor:
                          wd.dateKey === activeDateKey ? palette.ink : palette.border,
                        borderRadius: 8,
                        paddingVertical: 8,
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <Text style={{ color: palette.sub, fontSize: 10.5, fontWeight: "700" }}>
                        {wd.shortLabel}
                      </Text>

                      <Text style={{ color: statusColor, fontSize: 12, fontWeight: "800" }}>
                        {statusGlyph}
                      </Text>

                      <View
                        style={{
                          width: 5,
                          height: 5,
                          borderRadius: 99,
                          backgroundColor: wd.didTrain ? palette.hevyLink : "transparent",
                        }}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* Prepared Meal Builder Modal ("Meals We Prepare" — Zero Utensils) */}
      <Modal
        visible={showPreparedMealModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowPreparedMealModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{
            flex: 1,
            backgroundColor: "rgba(10,10,12,0.48)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              maxHeight: "90%",
              backgroundColor: palette.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              paddingTop: 16,
              paddingHorizontal: 18,
              paddingBottom: 20 + bottomSafePadding,
              gap: 11,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                {editingRecipeId ? "Edit Prepared Meal" : "New Prepared Meal"}
              </Text>
              <Pressable
                hitSlop={6}
                onPress={() => setShowPreparedMealModal(false)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  backgroundColor: palette.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 11, paddingBottom: 12 }}
            >
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                    Meal Name
                  </Text>
                  <TextInput
                    value={prepMealName}
                    onChangeText={setPrepMealName}
                    placeholder="e.g. Turkey Chili"
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13.5,
                      fontWeight: "600",
                    }}
                  />
                </View>

                <View style={{ width: 92, gap: 4 }}>
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                    Servings Made
                  </Text>
                  <TextInput
                    value={prepServingsMade}
                    onChangeText={setPrepServingsMade}
                    keyboardType="numeric"
                    placeholder="4"
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13.5,
                      fontWeight: "600",
                      textAlign: "center",
                    }}
                  />
                </View>
              </View>

              {/* Cooking Method Pills + Prepared Today Toggle */}
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                    Cooking Method
                  </Text>
                  <Pressable
                    onPress={() => setPrepCookedToday((v) => !v)}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: prepCookedToday ? palette.shoutoutAccent : palette.border,
                      backgroundColor: prepCookedToday ? palette.shoutoutBg : palette.subtle,
                    }}
                  >
                    <Text
                      style={{
                        color: prepCookedToday ? palette.shoutoutAccent : palette.sub,
                        fontSize: 11,
                        fontWeight: "700",
                      }}
                    >
                      {prepCookedToday ? "✓ Prepared Today" : "Pin Prepared Today"}
                    </Text>
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {COOKING_METHOD_OPTIONS.map((cm) => {
                    const active = prepCookingMethod === cm.key;
                    return (
                      <Pressable
                        key={cm.key}
                        onPress={() => setPrepCookingMethod(cm.key)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 7,
                          borderWidth: 1,
                          borderColor: active ? palette.ink : palette.border,
                          backgroundColor: active ? palette.ink : palette.subtle,
                        }}
                      >
                        <Text
                          style={{
                            color: active ? palette.inkText : palette.sub,
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          {cm.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Live Per-Serving Macro Preview */}
              <View
                style={{
                  backgroundColor: palette.tile,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: palette.border,
                  paddingHorizontal: 11,
                  paddingVertical: 9,
                }}
              >
                <Text
                  selectable
                  style={{
                    color: palette.text,
                    fontSize: 12,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  Per serving (1 of {preparedMealLivePreview.safeServings}):{" "}
                  {Math.round(preparedMealLivePreview.perServing.calories)} kcal ·{" "}
                  {Math.round(preparedMealLivePreview.perServing.proteinG)}g P ·{" "}
                  {Math.round(preparedMealLivePreview.perServing.carbsG)}g C ·{" "}
                  {Math.round(preparedMealLivePreview.perServing.fatG)}g F
                </Text>
              </View>

              {/* Ingredient Search via /api/food-search */}
              <View
                style={{
                  backgroundColor: palette.subtle,
                  borderRadius: 9,
                  padding: 10,
                  gap: 8,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                  Add Ingredients (USDA & OpenFoodFacts)
                </Text>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <TextInput
                    value={prepIngQty}
                    onChangeText={setPrepIngQty}
                    keyboardType="decimal-pad"
                    placeholder="Qty"
                    placeholderTextColor={palette.muted}
                    style={{
                      width: 62,
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderRadius: 7,
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      fontSize: 12.5,
                      textAlign: "center",
                    }}
                  />
                  {INGREDIENT_UNIT_OPTIONS.map((uo) => {
                    const active = prepIngUnit === uo.key;
                    return (
                      <Pressable
                        key={uo.key}
                        onPress={() => {
                          setPrepIngUnit(uo.key);
                          if (uo.key === "g" && Number.parseFloat(prepIngQty) <= 5) {
                            setPrepIngQty("100");
                          } else if (uo.key !== "g" && Number.parseFloat(prepIngQty) >= 30) {
                            setPrepIngQty("1");
                          }
                        }}
                        style={{
                          flex: 1,
                          paddingVertical: 6,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: active ? palette.ink : palette.border,
                          backgroundColor: active ? palette.ink : palette.card,
                          alignItems: "center",
                        }}
                      >
                        <Text
                          style={{
                            color: active ? palette.inkText : palette.sub,
                            fontSize: 11,
                            fontWeight: "600",
                          }}
                        >
                          {uo.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <TextInput
                  value={prepIngQuery}
                  onChangeText={setPrepIngQuery}
                  placeholder="Search ingredient (e.g. ground turkey, beans, olive oil)..."
                  placeholderTextColor={palette.muted}
                  style={{
                    backgroundColor: palette.card,
                    color: palette.text,
                    borderRadius: 7,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    fontSize: 12.5,
                  }}
                />
                {isSearchingPrepApi && (
                  <Text style={{ color: palette.muted, fontSize: 11 }}>
                    Searching food database...
                  </Text>
                )}

                {prepIngredientHits.slice(0, 6).map((hit) => (
                  <Pressable
                    key={hit.id}
                    onPress={() => handleAddIngredientToPreparedMeal(hit)}
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingVertical: 5,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={{ color: palette.text, fontSize: 12.5, fontWeight: "500" }}
                      >
                        {hit.brandName ? `${hit.brandName} · ${hit.name}` : hit.name}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 10.5 }}>
                        {hit.sourceBadge} · {Math.round(hit.nutrientsPer100g.calories)} kcal/100g
                      </Text>
                    </View>
                    <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                      + Add
                    </Text>
                  </Pressable>
                ))}
              </View>

              {/* Added Ingredients List */}
              {prepIngredients.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "700" }}>
                    BATCH INGREDIENTS ({prepIngredients.length})
                  </Text>
                  {prepIngredients.map((ing) => {
                    const ingKcal = Math.round(
                      ((ing.nutrientsPer100g?.calories ?? 0) * ing.grams) / 100
                    );
                    return (
                      <View
                        key={ing.id}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          paddingVertical: 5,
                          borderBottomWidth: 1,
                          borderBottomColor: palette.border,
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                          >
                            {ing.name}
                          </Text>
                          <Text
                            style={{
                              color: palette.muted,
                              fontSize: 11.5,
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {ing.quantity} {ing.unit} ({Math.round(ing.grams)}g) · {ingKcal} kcal
                          </Text>
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Pressable
                            hitSlop={6}
                            onPress={() => handleStepPreparedIngredientQty(ing.id, -1)}
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 7,
                              backgroundColor: palette.subtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "700" }}>
                              −
                            </Text>
                          </Pressable>
                          <Pressable
                            hitSlop={6}
                            onPress={() => handleStepPreparedIngredientQty(ing.id, 1)}
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 7,
                              backgroundColor: palette.subtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 14, fontWeight: "700" }}>
                              +
                            </Text>
                          </Pressable>
                          <Pressable
                            hitSlop={6}
                            onPress={() =>
                              setPrepIngredients((prev) => prev.filter((x) => x.id !== ing.id))
                            }
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 7,
                              backgroundColor: palette.subtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              <View style={{ flexDirection: "row", gap: 8, paddingTop: 4 }}>
                <Pressable
                  onPress={() => handleSavePreparedMeal(false)}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: palette.ink,
                    backgroundColor: palette.card,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                    Save Meal
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => handleSavePreparedMeal(true)}
                  style={{
                    flex: 1,
                    backgroundColor: palette.ink,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                    Save & Log 1 Serving
                  </Text>
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Quick Guide Modal ("How CutBulk Works" — 4 Compact Setup Cards) */}
      <Modal
        visible={showQuickGuideModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowQuickGuideModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{
            flex: 1,
            backgroundColor: "rgba(10,10,12,0.48)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              maxHeight: "88%",
              backgroundColor: palette.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              paddingTop: 16,
              paddingHorizontal: 18,
              paddingBottom: 20 + bottomSafePadding,
              gap: 12,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                How CutBulk Works
              </Text>
              <Pressable
                hitSlop={6}
                onPress={() => setShowQuickGuideModal(false)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  backgroundColor: palette.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 10, paddingBottom: 12 }}
            >
              {[
                {
                  title: "1. Goal & Adaptive Burn",
                  body: "Daily kcal & macros adjust to your BMR, planned lift days, synced Hevy workouts, and extra cardio.",
                  onOpen: () => {
                    setShowQuickGuideModal(false);
                    syncDraftFormsFromState(appState);
                    setSettingsTab("goal");
                    setShowSettingsModal(true);
                  },
                },
                {
                  title: "2. Prepared Meals & Food API",
                  body: "Search USDA & OpenFoodFacts, batch-cook home meals in servings, scan barcodes, or describe meals in 1 line.",
                  onOpen: () => {
                    setShowQuickGuideModal(false);
                    setSettingsTab("kitchen");
                    setShowSettingsModal(true);
                  },
                },
                {
                  title: "3. Weekly Plan & Hevy Sync",
                  body: "Map lift weekdays (45m/60m/75m), calibrate set volume to your deficit or surplus, and sync routines to Hevy.",
                  onOpen: () => {
                    setShowQuickGuideModal(false);
                    setActiveTab("plan");
                  },
                },
                {
                  title: "4. Progress & Weigh-Ins",
                  body: "Track your smoothed trend weight against your target plan line and review 7-day calorie consistency.",
                  onOpen: () => {
                    setShowQuickGuideModal(false);
                    setActiveTab("progress");
                  },
                },
              ].map((card) => (
                <View
                  key={card.title}
                  style={{
                    backgroundColor: palette.tile,
                    borderRadius: 11,
                    borderWidth: 1,
                    borderColor: palette.border,
                    padding: 12,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                      {card.title}
                    </Text>
                    <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                      {card.body}
                    </Text>
                  </View>

                  <Pressable
                    onPress={card.onOpen}
                    style={{
                      backgroundColor: palette.card,
                      borderWidth: 1,
                      borderColor: palette.ink,
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 7,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "700" }}>
                      Open
                    </Text>
                  </Pressable>
                </View>
              ))}

              <Pressable
                onPress={() => {
                  syncDraftFormsFromState(appState);
                  setShowQuickGuideModal(false);
                  setObStep(1);
                  setReopenOnboarding(true);
                }}
                style={{
                  backgroundColor: palette.ink,
                  paddingVertical: 12,
                  borderRadius: 9,
                  alignItems: "center",
                  marginTop: 2,
                }}
              >
                <Text style={{ color: palette.inkText, fontSize: 13.5, fontWeight: "700" }}>
                  Run Onboarding Wizard
                </Text>
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Settings Modal (`Goal` | `Foods` | `Hevy` tabs — Zero Custom Utensils) */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{
            flex: 1,
            backgroundColor: "rgba(10,10,12,0.48)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              maxHeight: "88%",
              backgroundColor: palette.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              paddingTop: 16,
              paddingHorizontal: 18,
              paddingBottom: 20 + bottomSafePadding,
              gap: 12,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                Settings
              </Text>
              <Pressable
                hitSlop={6}
                onPress={() => setShowSettingsModal(false)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  backgroundColor: palette.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
              </Pressable>
            </View>

            <View
              style={{
                flexDirection: "row",
                backgroundColor: palette.subtle,
                borderRadius: 9,
                padding: 3,
                gap: 3,
              }}
            >
              {(
                [
                  ["goal", "Goal", "settings-tab-goal"],
                  ["kitchen", "Foods", "settings-tab-kitchen"],
                  ["hevy", "Hevy", "settings-tab-hevy"],
                ] as const
              ).map(([tabKey, label, tid]) => {
                const active = settingsTab === tabKey;
                return (
                  <Pressable
                    key={tabKey}
                    testID={tid}
                    onPress={() => setSettingsTab(tabKey)}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 7,
                      alignItems: "center",
                      backgroundColor: active ? palette.card : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        color: active ? palette.text : palette.muted,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 12, paddingBottom: 14 }}
            >
              {settingsTab === "goal" ? (
                <>
                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 10,
                      padding: 10,
                      gap: 6,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                      Current Weight Check-In ({unit})
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <TextInput
                        value={checkInWeightInput}
                        onChangeText={setCheckInWeightInput}
                        keyboardType="decimal-pad"
                        placeholder={formatWeightNumber(ledger.currentWeightKg, unit)}
                        placeholderTextColor={palette.muted}
                        style={{
                          flex: 1,
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 14,
                          fontWeight: "600",
                        }}
                      />
                      <Pressable
                        testID="btn-weight-checkin"
                        onPress={handleWeightCheckIn}
                        style={{
                          backgroundColor: palette.ink,
                          paddingHorizontal: 16,
                          justifyContent: "center",
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                          Check In
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Start ({unit})
                      </Text>
                      <TextInput
                        value={stStartWeight}
                        onChangeText={setStStartWeight}
                        keyboardType="decimal-pad"
                        placeholder="80"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 13.5,
                        }}
                      />
                    </View>

                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Target ({unit})
                      </Text>
                      <TextInput
                        value={stGoalWeight}
                        onChangeText={setStGoalWeight}
                        keyboardType="decimal-pad"
                        placeholder="70"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 13.5,
                        }}
                      />
                    </View>

                    <View style={{ width: 78, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Months
                      </Text>
                      <TextInput
                        value={stMonths}
                        onChangeText={setStMonths}
                        keyboardType="numeric"
                        placeholder="6"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 13.5,
                        }}
                      />
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Age (yrs)
                      </Text>
                      <TextInput
                        value={stAge}
                        onChangeText={setStAge}
                        keyboardType="numeric"
                        placeholder="29"
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 13.5,
                        }}
                      />
                    </View>

                    {unit === "lbs" ? (
                      <>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                            Height (ft)
                          </Text>
                          <TextInput
                            value={stHeightFt}
                            onChangeText={setStHeightFt}
                            keyboardType="numeric"
                            placeholder="5"
                            placeholderTextColor={palette.muted}
                            style={{
                              backgroundColor: palette.subtle,
                              color: palette.text,
                              borderRadius: 8,
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              fontSize: 13.5,
                            }}
                          />
                        </View>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                            Height (in)
                          </Text>
                          <TextInput
                            value={stHeightIn}
                            onChangeText={setStHeightIn}
                            keyboardType="numeric"
                            placeholder="9"
                            placeholderTextColor={palette.muted}
                            style={{
                              backgroundColor: palette.subtle,
                              color: palette.text,
                              borderRadius: 8,
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              fontSize: 13.5,
                            }}
                          />
                        </View>
                      </>
                    ) : (
                      <View style={{ flex: 1.4, gap: 4 }}>
                        <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                          Height (cm)
                        </Text>
                        <TextInput
                          value={stHeightCm}
                          onChangeText={setStHeightCm}
                          keyboardType="numeric"
                          placeholder="176"
                          placeholderTextColor={palette.muted}
                          style={{
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: 13.5,
                          }}
                        />
                      </View>
                    )}
                  </View>

                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text
                        style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 50 }}
                      >
                        Sex
                      </Text>
                      {SEX_OPTIONS.map((opt) => {
                        const active = stSex === opt.key;
                        return (
                          <Pressable
                            key={opt.key}
                            onPress={() => setStSex(opt.key)}
                            style={{
                              flex: 1,
                              paddingVertical: 6,
                              borderRadius: 7,
                              borderWidth: 1,
                              borderColor: active ? palette.ink : palette.border,
                              backgroundColor: active ? palette.ink : palette.subtle,
                              alignItems: "center",
                            }}
                          >
                            <Text
                              style={{
                                color: active ? palette.inkText : palette.sub,
                                fontSize: 12,
                                fontWeight: "600",
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text
                        style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 50 }}
                      >
                        Activity
                      </Text>
                      {DAILY_ACTIVITY_OPTIONS.map((opt) => {
                        const active = stActivityLevel === opt.key;
                        return (
                          <Pressable
                            key={opt.key}
                            onPress={() => setStActivityLevel(opt.key)}
                            style={{
                              flex: 1,
                              paddingVertical: 6,
                              borderRadius: 7,
                              borderWidth: 1,
                              borderColor: active ? palette.ink : palette.border,
                              backgroundColor: active ? palette.ink : palette.subtle,
                              alignItems: "center",
                            }}
                          >
                            <Text
                              style={{
                                color: active ? palette.inkText : palette.sub,
                                fontSize: 11.5,
                                fontWeight: "600",
                              }}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <Text
                    style={{
                      color: palette.sub,
                      fontSize: 12,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    Pace: {settingsGoalPreview.rate.weeklyDeltaKg > 0 ? "+" : ""}
                    {formatWeight(settingsGoalPreview.rate.weeklyDeltaKg, unit, 2)}/wk (
                    {settingsGoalPreview.rate.dailyDeltaKcal > 0 ? "+" : ""}
                    {settingsGoalPreview.rate.dailyDeltaKcal} kcal/d)
                  </Text>

                  <Pressable
                    onPress={handleSaveGoalSettings}
                    style={{
                      backgroundColor: palette.ink,
                      paddingVertical: 11,
                      borderRadius: 9,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 13.5, fontWeight: "700" }}>
                      Save Goal
                    </Text>
                  </Pressable>

                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingTop: 4,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                      Units
                    </Text>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {(["kg", "lbs"] as const).map((u) => (
                        <Pressable
                          key={u}
                          onPress={() => handleChangeWeightUnit(u)}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: unit === u ? palette.ink : palette.border,
                            backgroundColor: unit === u ? palette.ink : palette.card,
                          }}
                        >
                          <Text
                            style={{
                              color: unit === u ? palette.inkText : palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                          >
                            {u.toUpperCase()}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                      Theme
                    </Text>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {(["light", "dark"] as const).map((t) => (
                        <Pressable
                          key={t}
                          onPress={() => toggleTheme(t)}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 6,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: theme === t ? palette.ink : palette.border,
                            backgroundColor: theme === t ? palette.ink : palette.card,
                          }}
                        >
                          <Text
                            style={{
                              color: theme === t ? palette.inkText : palette.sub,
                              fontSize: 12,
                              fontWeight: "600",
                            }}
                          >
                            {t === "light" ? "Light" : "Dark"}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>

                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      paddingTop: 10,
                      gap: 8,
                    }}
                  >
                    <Pressable
                      onPress={() => {
                        setShowSettingsModal(false);
                        setShowQuickGuideModal(true);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        backgroundColor: palette.subtle,
                        borderRadius: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}>
                        Quick Guide & Setup
                      </Text>
                      <Text style={{ color: palette.sub, fontSize: 12, fontWeight: "700" }}>
                        Open →
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        syncDraftFormsFromState(appState);
                        setShowSettingsModal(false);
                        setObStep(1);
                        setReopenOnboarding(true);
                      }}
                      style={{
                        paddingVertical: 4,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: palette.sub, fontSize: 12.5, fontWeight: "600" }}>
                        Open Full Goal Setup Wizard
                      </Text>
                    </Pressable>
                  </View>
                </>
              ) : settingsTab === "kitchen" ? (
                <>
                  {/* Sub-Section 1: Prepared Meals ("Meals We Prepare") */}
                  <View style={{ gap: 8 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                        Prepared Meals
                      </Text>
                      <Pressable
                        onPress={() => {
                          setShowSettingsModal(false);
                          openNewPreparedMealModal();
                        }}
                        style={{
                          backgroundColor: palette.ink,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 7,
                        }}
                      >
                        <Text style={{ color: palette.inkText, fontSize: 11.5, fontWeight: "700" }}>
                          + New Meal
                        </Text>
                      </Pressable>
                    </View>

                    {appState.recipes.length === 0 ? (
                      <Text style={{ color: palette.muted, fontSize: 12 }}>
                        No home-prepared meals yet. Tap + New Meal to batch-calculate a recipe.
                      </Text>
                    ) : (
                      appState.recipes.map((rec) => {
                        const perServ = calculateRecipeServing({
                          recipe: rec,
                          quantity: 1,
                          unit: "serving",
                        });
                        return (
                          <View
                            key={rec.id}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingVertical: 6,
                              borderBottomWidth: 1,
                              borderBottomColor: palette.border,
                              gap: 6,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text
                                numberOfLines={1}
                                style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                              >
                                {rec.name}
                              </Text>
                              <Text
                                style={{
                                  color: palette.muted,
                                  fontSize: 11.5,
                                  fontVariant: ["tabular-nums"],
                                }}
                              >
                                1 serving · {Math.round(perServ.calories)} kcal ·{" "}
                                {Math.round(perServ.proteinG)}g P
                              </Text>
                            </View>

                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                              <Pressable
                                hitSlop={6}
                                onPress={() => handleToggleRecipePreparedToday(rec.id)}
                                style={{
                                  height: 30,
                                  paddingHorizontal: 8,
                                  borderRadius: 6,
                                  borderWidth: 1,
                                  borderColor: rec.cookedToday
                                    ? palette.shoutoutAccent
                                    : palette.border,
                                  backgroundColor: rec.cookedToday
                                    ? palette.shoutoutBg
                                    : palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text
                                  style={{
                                    color: rec.cookedToday
                                      ? palette.shoutoutAccent
                                      : palette.sub,
                                    fontSize: 10.5,
                                    fontWeight: "700",
                                  }}
                                >
                                  {rec.cookedToday ? "✓ Today" : "Today"}
                                </Text>
                              </Pressable>

                              <Pressable
                                hitSlop={6}
                                onPress={() => {
                                  setShowSettingsModal(false);
                                  openEditPreparedMealModal(rec);
                                }}
                                style={{
                                  height: 30,
                                  paddingHorizontal: 8,
                                  borderRadius: 6,
                                  backgroundColor: palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ color: palette.sub, fontSize: 11, fontWeight: "600" }}>
                                  Edit
                                </Text>
                              </Pressable>

                              <Pressable
                                hitSlop={6}
                                onPress={() =>
                                  commitState((prev) => ({
                                    ...prev,
                                    recipes: prev.recipes.filter((x) => x.id !== rec.id),
                                  }))
                                }
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius: 7,
                                  backgroundColor: palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                              </Pressable>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>

                  {/* Sub-Section 2: Pantry Foods + Generic Food API Search + Barcode Lookup */}
                  <View style={{ gap: 8, paddingTop: 6 }}>
                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                      Pantry Foods
                    </Text>

                    {/* Generic Food API Search to Stock Pantry */}
                    <View
                      style={{
                        backgroundColor: palette.subtle,
                        borderRadius: 9,
                        padding: 10,
                        gap: 7,
                      }}
                    >
                      <TextInput
                        value={pantryApiQuery}
                        onChangeText={setPantryApiQuery}
                        placeholder="Search USDA & OpenFoodFacts to stock pantry..."
                        placeholderTextColor={palette.muted}
                        style={{
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          fontSize: 12.5,
                        }}
                      />
                      {isSearchingPantryApi && (
                        <Text style={{ color: palette.muted, fontSize: 11 }}>
                          Searching USDA & OpenFoodFacts...
                        </Text>
                      )}
                      {pantryApiResults.slice(0, 6).map((hit) => {
                        const stocked = appState.brands.some(
                          (b) => b.id === resolvePantryStockBrandId(hit)
                        );
                        return (
                          <View
                            key={hit.id}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              paddingVertical: 4,
                              gap: 8,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Text
                                numberOfLines={1}
                                style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}
                              >
                                {hit.brandName ? `${hit.brandName} · ${hit.name}` : hit.name}
                              </Text>
                              <Text
                                style={{
                                  color: palette.muted,
                                  fontSize: 11,
                                  fontVariant: ["tabular-nums"],
                                }}
                              >
                                {hit.sourceBadge} · {hit.servingLabel} ·{" "}
                                {Math.round(hit.nutrientsPerServing.calories)} kcal ·{" "}
                                {Math.round(hit.nutrientsPerServing.proteinG)}g P
                              </Text>
                            </View>
                            <Pressable
                              disabled={stocked}
                              onPress={() => handleStockGenericApiItemToPantry(hit)}
                              style={{
                                backgroundColor: stocked ? palette.card : palette.ink,
                                borderWidth: 1,
                                borderColor: stocked ? palette.border : palette.ink,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 6,
                              }}
                            >
                              <Text
                                style={{
                                  color: stocked ? palette.sub : palette.inkText,
                                  fontSize: 11.5,
                                  fontWeight: "700",
                                }}
                              >
                                {stocked ? "✓ Stocked" : "+ Stock"}
                              </Text>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>

                    <View
                      style={{
                        backgroundColor: palette.subtle,
                        borderRadius: 9,
                        padding: 10,
                        gap: 8,
                      }}
                    >
                      {/* Compact Barcode Lookup Row */}
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TextInput
                          value={barcodeInput}
                          onChangeText={setBarcodeInput}
                          keyboardType="numeric"
                          placeholder="UPC / EAN barcode..."
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            fontSize: 12.5,
                          }}
                        />
                        <Pressable
                          disabled={isLookingUpBarcode}
                          onPress={() => void handleLookupBarcode()}
                          style={{
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            paddingHorizontal: 12,
                            justifyContent: "center",
                            borderRadius: 7,
                            opacity: isLookingUpBarcode ? 0.55 : 1,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                            {isLookingUpBarcode ? "..." : "Lookup"}
                          </Text>
                        </Pressable>
                      </View>

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TextInput
                          value={newBrandName}
                          onChangeText={setNewBrandName}
                          placeholder="Food name"
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            fontSize: 13,
                          }}
                        />
                        <TextInput
                          value={newBrandGrams}
                          onChangeText={setNewBrandGrams}
                          keyboardType="numeric"
                          placeholder="Serving g"
                          placeholderTextColor={palette.muted}
                          style={{
                            width: 78,
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 7,
                            fontSize: 13,
                            textAlign: "center",
                          }}
                        />
                      </View>

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        {(
                          [
                            ["kcal", newBrandKcal, setNewBrandKcal],
                            ["P (g)", newBrandProt, setNewBrandProt],
                            ["C (g)", newBrandCarb, setNewBrandCarb],
                            ["F (g)", newBrandFat, setNewBrandFat],
                          ] as const
                        ).map(([ph, val, setter]) => (
                          <TextInput
                            key={ph}
                            value={val}
                            onChangeText={setter}
                            keyboardType="numeric"
                            placeholder={ph}
                            placeholderTextColor={palette.muted}
                            style={{
                              flex: 1,
                              backgroundColor: palette.card,
                              color: palette.text,
                              borderRadius: 7,
                              paddingHorizontal: 8,
                              paddingVertical: 6,
                              fontSize: 12.5,
                            }}
                          />
                        ))}
                      </View>

                      {kitchenBrandAtwater.atwaterKcal > 0 &&
                        (!newBrandKcal.trim() || kitchenBrandAtwater.hasMacroMismatch) && (
                          <Pressable
                            onPress={() =>
                              setNewBrandKcal(String(kitchenBrandAtwater.atwaterKcal))
                            }
                            style={{
                              alignSelf: "flex-start",
                              backgroundColor: kitchenBrandAtwater.hasMacroMismatch
                                ? palette.motivateBg
                                : palette.card,
                              borderWidth: 1,
                              borderColor: kitchenBrandAtwater.hasMacroMismatch
                                ? palette.motivateBorder
                                : palette.border,
                              paddingHorizontal: 9,
                              paddingVertical: 4,
                              borderRadius: 6,
                            }}
                          >
                            <Text
                              style={{
                                color: kitchenBrandAtwater.hasMacroMismatch
                                  ? palette.motivateAccent
                                  : palette.sub,
                                fontSize: 11.5,
                                fontWeight: "600",
                              }}
                            >
                              Macros ≈ {kitchenBrandAtwater.atwaterKcal} kcal · Use
                            </Text>
                          </Pressable>
                        )}

                      <Pressable
                        onPress={handleAddPantryFood}
                        style={{
                          backgroundColor: palette.ink,
                          paddingVertical: 9,
                          borderRadius: 7,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                          + Save Pantry Food
                        </Text>
                      </Pressable>
                    </View>

                    {appState.brands.map((b) => {
                      const servingKcal = Math.round(
                        (b.nutrientsPer100g.calories * b.servingGrams) / 100
                      );
                      const servingProt = Math.round(
                        (b.nutrientsPer100g.proteinG * b.servingGrams) / 100
                      );
                      return (
                        <View
                          key={b.id}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingVertical: 6,
                            borderBottomWidth: 1,
                            borderBottomColor: palette.border,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                              {b.productName}
                            </Text>
                            <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                              {b.servingLabel} · {servingKcal} kcal · {servingProt}g P
                            </Text>
                          </View>
                          <Pressable
                            hitSlop={6}
                            onPress={() =>
                              commitState((prev) => ({
                                ...prev,
                                brands: prev.brands.filter((x) => x.id !== b.id),
                              }))
                            }
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 7,
                              backgroundColor: palette.subtle,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                </>
              ) : (
                <>
                  {/* Hevy Account Two-Way OAuth, API Key, Cross-Device Sync */}
                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 10,
                      padding: 13,
                      gap: 10,
                    }}
                  >
                    <View style={{ gap: 3 }}>
                      <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                        Hevy Two-Way Sync
                      </Text>
                      <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                        {isHevyConnected
                          ? `Connected${appState.profile.hevyUsername ? ` as @${appState.profile.hevyUsername}` : ""}${
                              appState.lastHevySyncAt
                                ? ` · Last sync ${appState.lastHevySyncAt.slice(0, 10)}`
                                : ""
                            }. Workouts, body weight, and data sync across web & phone.`
                          : "Connect Hevy to sync workouts, body weight, and data across web & phone."}
                      </Text>
                    </View>

                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable
                        onPress={openHevyOAuthFlow}
                        style={{
                          flex: 1,
                          backgroundColor: palette.hevyLink,
                          paddingVertical: 10,
                          borderRadius: 8,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                          {hevyToken ? "Reconnect OAuth" : "Connect Hevy"}
                        </Text>
                      </Pressable>

                      {isHevyConnected && (
                        <Pressable
                          disabled={isSyncingHevy}
                          onPress={() => void handleSyncWithHevy()}
                          style={{
                            flex: 1,
                            backgroundColor: palette.ink,
                            paddingVertical: 10,
                            borderRadius: 8,
                            alignItems: "center",
                            opacity: isSyncingHevy ? 0.55 : 1,
                          }}
                        >
                          <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                            {isSyncingHevy ? "Syncing..." : "Sync Now"}
                          </Text>
                        </Pressable>
                      )}
                    </View>

                    <View style={{ gap: 6, paddingTop: 2 }}>
                      <Text style={{ color: palette.muted, fontSize: 11.5, fontWeight: "600" }}>
                        Or Hevy Pro Developer API Key
                      </Text>
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TextInput
                          value={devApiKeyDraft}
                          onChangeText={setDevApiKeyDraft}
                          secureTextEntry
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder="Paste Hevy API key..."
                          placeholderTextColor={palette.muted}
                          style={{
                            flex: 1,
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 10,
                            paddingVertical: 7,
                            fontSize: 12.5,
                          }}
                        />
                        <Pressable
                          onPress={() => {
                            const key = devApiKeyDraft.trim();
                            setHevyDevApiKey(key);
                            persistHevyAuthSnapshot({
                              hevyToken: hevyToken || undefined,
                              hevyDevApiKey: key || undefined,
                              extraTemplates: extraHevyTemplates,
                              exerciseHistoryById,
                            });
                            if (key) {
                              void handleSyncWithHevy({ devApiKeyOverride: key });
                            } else {
                              flashNotice("Cleared API key");
                            }
                          }}
                          style={{
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            paddingHorizontal: 12,
                            justifyContent: "center",
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                            Save Key
                          </Text>
                        </Pressable>
                      </View>
                    </View>

                    {isHevyConnected && (
                      <Pressable
                        onPress={() => {
                          setHevyToken("");
                          setHevyDevApiKey("");
                          setDevApiKeyDraft("");
                          persistHevyAuthSnapshot({});
                          commitState((prev) => ({
                            ...prev,
                            profile: {
                              ...prev.profile,
                              hevyUsername: undefined,
                              hevyUserId: undefined,
                            },
                          }));
                          flashNotice("Disconnected Hevy");
                        }}
                        style={{ alignSelf: "flex-start", paddingVertical: 2 }}
                      >
                        <Text style={{ color: palette.protein, fontSize: 12, fontWeight: "600" }}>
                          Disconnect Hevy
                        </Text>
                      </Pressable>
                    )}
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingVertical: 4,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                      Session Cap
                    </Text>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {([45, 60, 75] as const).map((m) => {
                        const active = (appState.phaseConfig.sessionCapMinutes || 60) === m;
                        return (
                          <Pressable
                            key={m}
                            onPress={() => {
                              commitState((prev) => ({
                                ...prev,
                                phaseConfig: { ...prev.phaseConfig, sessionCapMinutes: m },
                              }));
                              setEditedWeekdayRows({});
                            }}
                            style={{
                              paddingHorizontal: 11,
                              paddingVertical: 6,
                              borderRadius: 7,
                              borderWidth: 1,
                              borderColor: active ? palette.ink : palette.border,
                              backgroundColor: active ? palette.ink : palette.card,
                            }}
                          >
                            <Text
                              style={{
                                color: active ? palette.inkText : palette.sub,
                                fontSize: 12,
                                fontWeight: "600",
                              }}
                            >
                              {m}m
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      paddingTop: 14,
                      marginTop: 4,
                    }}
                  >
                    <Pressable
                      onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/privacy`)}
                    >
                      <Text style={{ color: palette.sub, fontSize: 13, fontWeight: "500" }}>
                        Privacy Policy
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        const fresh = createDefaultMobileState(todayKey);
                        setAppState(fresh);
                        syncDraftFormsFromState(fresh);
                        setEditedWeekdayRows({});
                        setMealDraftItems([]);
                        setHevyToken("");
                        setHevyDevApiKey("");
                        setDevApiKeyDraft("");
                        setExtraHevyTemplates([]);
                        setExerciseHistoryById({});
                        setSelectedDateOffset(0);
                        setObStep(1);
                        void Storage.setItemAsync(
                          MOBILE_STATE_STORAGE_KEY,
                          JSON.stringify(fresh)
                        ).catch(() => {});
                        void Storage.removeItemAsync(MOBILE_OB_DRAFT_STORAGE_KEY).catch(
                          () => {}
                        );
                        persistHevyAuthSnapshot({});
                        setShowSettingsModal(false);
                        flashNotice("Cleared local data");
                      }}
                    >
                      <Text style={{ color: palette.protein, fontSize: 13, fontWeight: "700" }}>
                        Reset Local Data
                      </Text>
                    </Pressable>
                  </View>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Minimal Compact 3-Tab Bottom Dock (`Today` | `Plan` | `Progress`, ~310dp total) */}
      <View
        style={{
          position: "absolute",
          bottom: bottomSafePadding,
          alignSelf: "center",
          flexDirection: "row",
          backgroundColor: palette.card,
          borderWidth: 1,
          borderColor: palette.border,
          borderRadius: 11,
          padding: 4,
          gap: 4,
        }}
      >
        <Pressable
          testID="tab-today"
          onPress={() => setActiveTab("today")}
          style={{
            width: 98,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8.5,
            borderRadius: 8,
            backgroundColor: activeTab === "today" ? palette.ink : "transparent",
          }}
        >
          <IconTodayNative
            color={activeTab === "today" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "today" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Today
          </Text>
        </Pressable>

        <Pressable
          testID="tab-plan"
          onPress={() => setActiveTab("plan")}
          style={{
            width: 98,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8.5,
            borderRadius: 8,
            backgroundColor: activeTab === "plan" ? palette.ink : "transparent",
          }}
        >
          <IconPlanNative
            color={activeTab === "plan" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "plan" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Plan
          </Text>
        </Pressable>

        <Pressable
          testID="tab-progress"
          onPress={() => setActiveTab("progress")}
          style={{
            width: 102,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8.5,
            borderRadius: 8,
            backgroundColor: activeTab === "progress" ? palette.ink : "transparent",
          }}
        >
          <IconTrendNative
            color={activeTab === "progress" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "progress" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Progress
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <CutBulkMobileScreen />
    </SafeAreaProvider>
  );
}

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  analyzeMealOfflineSmart,
  applyFreeFormCorrectionToDraft,
  calculateGenericInventoryItemServing,
  estimateBowlVolumeOfflineFromHint,
  mapFoodRefToInventoryItem,
  parseFoodPrepTextOffline,
  type EstimatedBowlDraft,
  type GenericFoodInventoryItem,
  type ParsedBrandDraft,
  type ParsedFoodPrepDraft,
} from "@cutbulk/ai-vision";
import {
  buildQuickFoodShortcuts,
  getCompanionSuggestions,
  getYesterdayRepeatCandidates,
  updateHabitsFromMeal,
  type CompanionSuggestion,
  type RecentFoodShortcut,
} from "@cutbulk/habit-engine";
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
  hasUserStockedFoodOrMeal,
  isRecipePreparedOnDate,
  resolveIngredientGrams,
  solveMacroGapFromPantry,
  validateOrEstimateAtwaterCalories,
} from "@cutbulk/nutrition-engine";
import {
  addDaysToDateKey,
  analyzeHevyWorkoutEnergy,
  buildSample14DayPreviewState,
  buildWeeklyPlanDays,
  cmToFeetInches,
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  computeJourneyProgressView,
  estimateExtraActivityBurn,
  estimatePlannedLiftBurnKcal,
  estimateRoutineDurationMinutes,
  evaluateJourneyCoachInsight,
  feetInchesToCm,
  getWeekdayKeyFromDateKey,
  recommendJourneyRoutine,
  resolvePlannedLiftWeekdays,
  WEEKDAY_KEYS,
  WEEKDAY_SHORT_LABELS,
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
  daysBetweenDateKeys,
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
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyRoutine,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type IngredientUnit,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type PantryPackId,
  type PhaseType,
  type RecipeIngredient,
  type RoutineConversionPlan,
  type RoutineSnapshotRecord,
  type UtensilType,
  type WeekdayKey,
  type WeightUnit,
} from "@cutbulk/shared";
import {
  appendDeletedRecordId,
  createBrowserCutBulkStore,
  mergeCutBulkStates,
  stripPhotosForCloudSync,
} from "@cutbulk/storage";
import {
  ActivityGlyph,
  detectEquipmentFromTitle,
  EquipmentGlyph,
  IconBarcode,
  IconBolt,
  IconBowl,
  IconCamera,
  IconCheck,
  IconChevron,
  IconEdit,
  IconFlame,
  IconGear,
  IconHelp,
  IconMoon,
  IconNutrition,
  IconPlan,
  IconPlus,
  IconRepeat,
  IconStar,
  IconSun,
  IconSwap,
  IconSync,
  IconToday,
  IconTrash,
  IconTrend,
} from "./CutBulkIcons";
import {
  StrengthRetentionCard,
  WebBarcodeCameraModal,
  WorkoutShareCardModal,
  type WorkoutShareCardPayload,
} from "./LeanLiftFeatureCards";

type MainTab = "today" | "plan" | "progress";
type SettingsTab = "goal" | "foods" | "hevy" | "data";
type LogSheetTab = "search" | "prepared" | "photo" | "quick";
type StarterPantryOption = "empty" | PantryPackId;
type OnboardingStep = 1 | 2 | 3;

interface ToastNotice {
  id: number;
  message: string;
  onUndo?: () => void;
}

const ONBOARDING_DRAFT_STORAGE_KEY = "cutbulk_hevy_onboarding_draft_v1";

interface OnboardingCustomBowlDraft {
  id: string;
  name: string;
  volumeMl: number;
}

interface OnboardingDraftSnapshot {
  weightUnit: WeightUnit;
  goalPreset: PhaseType;
  goalStartInput: string;
  goalTargetInput: string;
  goalMonthsInput: string;
  goalAgeInput: string;
  goalHeightInput: string;
  goalFeetInput: string;
  goalInchesInput: string;
  goalSex: BiologicalSex;
  goalActivity: DailyActivityLevel;
  goalLiftWeekdays: WeekdayKey[];
  goalSessionCap: 45 | 60 | 75;
  starterPantryChoice: StarterPantryOption;
  onboardingStep: OnboardingStep;
  onboardingBowlPresetIds?: string[];
  onboardingCustomBowls?: OnboardingCustomBowlDraft[];
}

interface BowlPresetOption {
  id: string;
  chipLabel: string;
  settingsChipLabel: string;
  name: string;
  utensilType: UtensilType;
  volumeMl: number;
}

const ONBOARDING_BOWL_PRESETS: readonly BowlPresetOption[] = [
  {
    id: "ut_user_bowl_300",
    chipLabel: "Small Bowl · 300ml",
    settingsChipLabel: "+ 300ml Small Bowl",
    name: "Small Bowl",
    utensilType: "bowl",
    volumeMl: 300,
  },
  {
    id: "ut_user_bowl_450",
    chipLabel: "Medium Bowl · 450ml",
    settingsChipLabel: "+ 450ml Medium Bowl",
    name: "Medium Bowl",
    utensilType: "bowl",
    volumeMl: 450,
  },
  {
    id: "ut_user_prep_750",
    chipLabel: "Prep Box · 750ml",
    settingsChipLabel: "+ 750ml Prep Box",
    name: "Prep Box",
    utensilType: "meal_prep_box",
    volumeMl: 750,
  },
  {
    id: "ut_user_shaker_700",
    chipLabel: "Shaker · 700ml",
    settingsChipLabel: "+ 700ml Shaker",
    name: "Protein Shaker",
    utensilType: "shaker",
    volumeMl: 700,
  },
];

const SETTINGS_BOWL_PRESETS: readonly BowlPresetOption[] = [
  ONBOARDING_BOWL_PRESETS[0],
  ONBOARDING_BOWL_PRESETS[1],
  {
    id: "ut_user_bowl_650",
    chipLabel: "Large Bowl · 650ml",
    settingsChipLabel: "+ 650ml Large Bowl",
    name: "Large Bowl",
    utensilType: "bowl",
    volumeMl: 650,
  },
  ONBOARDING_BOWL_PRESETS[2],
  ONBOARDING_BOWL_PRESETS[3],
];

const UTENSIL_TYPE_OPTIONS: ReadonlyArray<{
  value: "bowl" | "meal_prep_box" | "plate" | "cup" | "shaker";
  label: string;
}> = [
  { value: "bowl", label: "Bowl" },
  { value: "meal_prep_box", label: "Prep Box" },
  { value: "plate", label: "Plate" },
  { value: "cup", label: "Cup / Mug" },
  { value: "shaker", label: "Shaker" },
];

const BOWL_FILL_OPTIONS: ReadonlyArray<{
  ratio: 0.5 | 0.75 | 1 | 1.5;
  label: string;
}> = [
  { ratio: 0.5, label: "½" },
  { ratio: 0.75, label: "¾" },
  { ratio: 1, label: "Full" },
  { ratio: 1.5, label: "1.5×" },
];

interface EditableExerciseRow {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
  restSeconds: number;
  note?: string;
}

const MONTH_ABBR = [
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
] as const;

const MEAL_SLOT_ORDER: ReadonlyArray<{ slot: MealSlot; label: string }> = [
  { slot: "breakfast", label: "Breakfast" },
  { slot: "pre_workout", label: "Pre-Lift" },
  { slot: "lunch", label: "Lunch" },
  { slot: "post_workout", label: "Post-Lift" },
  { slot: "dinner", label: "Dinner" },
  { slot: "snack", label: "Snack" },
];

const DAILY_ACTIVITY_OPTIONS: ReadonlyArray<{
  value: DailyActivityLevel;
  shortLabel: string;
}> = [
  { value: "sedentary", shortLabel: "Desk" },
  { value: "lightly_active", shortLabel: "Light" },
  { value: "moderately_active", shortLabel: "Active" },
  { value: "very_active", shortLabel: "Very Active" },
];

const COOKING_METHOD_OPTIONS: ReadonlyArray<{
  value: CookingMethod;
  label: string;
}> = [
  { value: "grill", label: "Grill" },
  { value: "air_fry", label: "Air Fry" },
  { value: "bake", label: "Bake" },
  { value: "saute", label: "Saute" },
  { value: "boil", label: "Boil" },
  { value: "raw", label: "No Cook" },
];

const INGREDIENT_UNIT_OPTIONS: ReadonlyArray<{
  value: IngredientUnit;
  label: string;
}> = [
  { value: "g", label: "g" },
  { value: "cup", label: "cup" },
  { value: "tbsp", label: "tbsp" },
  { value: "piece", label: "piece" },
  { value: "scoop", label: "scoop" },
];

const STARTER_PANTRY_CARDS: ReadonlyArray<{
  id: StarterPantryOption;
  label: string;
  subtitle: string;
}> = [
  {
    id: "global_lifter",
    label: "Global Staples",
    subtitle: "Chicken & rice prep, sirloin & sweet potato, whey oats, Greek yogurt",
  },
  {
    id: "mediterranean_kitchen",
    label: "Mediterranean",
    subtitle: "Chicken shawarma plate, shakshuka & pita, salmon quinoa, hummus",
  },
  {
    id: "plant_lifter",
    label: "Plant-Based",
    subtitle: "Crispy tofu & rice, seared tempeh quinoa, lentil stew, plant isolate",
  },
  {
    id: "empty",
    label: "Empty",
    subtitle: "0 preloaded foods — search USDA / OpenFoodFacts or add meals as you go",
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

const ACTIVITY_OPTIONS: Array<{
  type: ExtraActivityType;
  label: string;
  hasDistance: boolean;
}> = [
  { type: "run", label: "Run", hasDistance: true },
  { type: "walk", label: "Walk", hasDistance: true },
  { type: "cycle", label: "Cycle", hasDistance: true },
  { type: "swim", label: "Swim", hasDistance: false },
  { type: "hiit", label: "HIIT", hasDistance: false },
  { type: "sports", label: "Sports", hasDistance: false },
];

interface GoalPresetOption {
  phase: PhaseType;
  titleKg: string;
  subtitleKg: string;
  titleLbs: string;
  subtitleLbs: string;
  startKg: number;
  goalKg: number;
  months: number;
}

const GOAL_PRESETS: readonly GoalPresetOption[] = [
  {
    phase: "cut",
    titleKg: "Cut · Lose Weight, Keep Muscle",
    subtitleKg: "80 → 70 kg · 6m",
    titleLbs: "Cut · Lose 22 lbs, Keep Muscle",
    subtitleLbs: "176 → 154 lbs · 6m",
    startKg: 80,
    goalKg: 70,
    months: 6,
  },
  {
    phase: "lean_bulk",
    titleKg: "Lean Bulk · Build Muscle",
    subtitleKg: "75 → 80 kg · 5m",
    titleLbs: "Lean Bulk · Build Muscle",
    subtitleLbs: "165 → 176 lbs · 5m",
    startKg: 75,
    goalKg: 80,
    months: 5,
  },
  {
    phase: "recomp",
    titleKg: "Maintain · Recomp & Strength",
    subtitleKg: "78 → 78 kg",
    titleLbs: "Maintain · Recomp & Strength",
    subtitleLbs: "172 → 172 lbs",
    startKg: 78,
    goalKg: 78,
    months: 6,
  },
];

function currentTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function inferDefaultMealSlotFromHour(hour = new Date().getHours()): MealSlot {
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 21) return "dinner";
  return "snack";
}

function formatSyncTimeHHMM(iso?: string): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

function encodeTransferCode(state: CutBulkAppState): string {
  const stripped = stripPhotosForCloudSync(state);
  const json = JSON.stringify(stripped);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `CB1:${window.btoa(binary)}`;
}

function decodeBackupOrTransferPayload(raw: string): CutBulkAppState | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let jsonStr = trimmed;
  if (trimmed.startsWith("CB1:") || trimmed.startsWith("LL1:")) {
    const b64 = trimmed.slice(4).trim();
    const binary = window.atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    jsonStr = new TextDecoder().decode(bytes);
  }
  const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
  const candidate =
    parsed &&
    typeof parsed === "object" &&
    parsed.state &&
    typeof parsed.state === "object"
      ? (parsed.state as Record<string, unknown>)
      : parsed;
  if (
    !candidate ||
    typeof candidate !== "object" ||
    !candidate.profile ||
    !candidate.phaseConfig ||
    !Array.isArray(candidate.mealLogs)
  ) {
    return null;
  }
  return {
    ...(candidate as unknown as CutBulkAppState),
    utensils: Array.isArray(candidate.utensils)
      ? (candidate.utensils as HouseholdUtensil[])
      : [],
  };
}

function buildLoggedAtIso(dateKey: string, timeHHMM: string): string {
  const match = timeHHMM.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return new Date().toISOString();
  const [y, m, d] = dateKey.split("-").map(Number);
  const hh = Math.max(0, Math.min(23, Number(match[1]) || 0));
  const mm = Math.max(0, Math.min(59, Number(match[2]) || 0));
  const localDate = new Date(y || 2026, (m || 1) - 1, d || 1, hh, mm, 0);
  return Number.isNaN(localDate.getTime())
    ? new Date().toISOString()
    : localDate.toISOString();
}

function displayWeightNumber(kg: number, unit: WeightUnit): number {
  return unit === "lbs" ? round1(kgToLbs(kg)) : round1(kg);
}

function parseInputToKg(raw: string, unit: WeightUnit, fallbackKg: number): number {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num) || num <= 20) return fallbackKg;
  return unit === "lbs" ? lbsToKg(num) : round2(num);
}

function presetGoalKgFromStart(startKg: number, preset: PhaseType): number {
  if (preset === "cut") return Math.max(45, round1(startKg - 10));
  if (preset === "lean_bulk") return round1(startKg + 5);
  return round1(startKg);
}

function formatWeeklyRate(weeklyDeltaKg: number, unit: WeightUnit): string {
  const val = unit === "lbs" ? round2(kgToLbs(weeklyDeltaKg)) : round2(weeklyDeltaKg);
  if (Math.abs(val) < 0.01) return `0 ${unit}/wk`;
  const sign = val > 0 ? "+" : "−";
  return `${sign}${Math.abs(val).toFixed(2)} ${unit}/wk`;
}

function formatDateOffsetLabel(offset: number, dateKey: string): string {
  if (offset === 0) return "Today";
  if (offset === -1) return "Yesterday";
  const [, mm, dd] = dateKey.split("-").map(Number);
  const month = MONTH_ABBR[Math.max(0, Math.min(11, (mm || 1) - 1))];
  return `${month} ${dd || 1}`;
}

function normalizeSessionCap(val?: number): 45 | 60 | 75 {
  if (val && val <= 50) return 45;
  if (val && val >= 70) return 75;
  return 60;
}

function mealSignature(m: MealLog): string {
  return `${m.mealSlot}|${m.items.map((i) => `${i.sourceType}:${i.sourceId}`).join(",")}`;
}

function toOnlineBrandId(apiItemId: string): string {
  return `brand_${apiItemId.replace(/[^a-zA-Z0-9_]/g, "_")}`;
}

async function compressMealImage(file: File, maxDim = 840): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.76);
}

function normalizeSelectableBowlType(
  raw: UtensilType
): "bowl" | "meal_prep_box" | "plate" | "cup" | "shaker" {
  if (
    raw === "bowl" ||
    raw === "meal_prep_box" ||
    raw === "plate" ||
    raw === "cup" ||
    raw === "shaker"
  ) {
    return raw;
  }
  if (raw === "glass" || raw === "scoop" || raw === "ladle") return "cup";
  return "bowl";
}

function normalizeMealItemUtensil(
  item: MealLogItem,
  utensils: readonly HouseholdUtensil[]
): MealLogItem {
  if (item.unit === "utensil") {
    const hasValid = Boolean(
      item.utensilId && utensils.some((u) => u.id === item.utensilId)
    );
    if (hasValid) {
      return {
        ...item,
        unit: "utensil",
        utensilId: item.utensilId,
        fillRatio: item.fillRatio ?? 1,
      };
    }
    return {
      ...item,
      unit: "serving",
      utensilId: undefined,
      fillRatio: undefined,
    };
  }
  return {
    ...item,
    utensilId:
      item.utensilId && utensils.some((u) => u.id === item.utensilId)
        ? item.utensilId
        : undefined,
    fillRatio: undefined,
  };
}

function resolveRecipeDefaultUtensil(
  recipe: HouseholdRecipe,
  utensils: readonly HouseholdUtensil[]
): HouseholdUtensil | undefined {
  if (recipe.defaultUtensilId) {
    const found = utensils.find((u) => u.id === recipe.defaultUtensilId);
    if (found) return found;
  }
  if (
    recipe.yieldType === "volume_ml" &&
    recipe.yieldUtensilCount &&
    recipe.yieldUtensilCount > 0
  ) {
    return {
      id: recipe.defaultUtensilId ?? "ut_recipe_fallback",
      householdId: recipe.householdId,
      name: "Serving Bowl",
      utensilType: "bowl",
      volumeMl: round1(recipe.yieldAmount / recipe.yieldUtensilCount),
      defaultFillPct: 1,
      calibrationMode: "water_measured",
      visualSummary: "",
      createdAt: recipe.updatedAt,
    };
  }
  return undefined;
}

function getAllowedUnitsForItem(
  item: MealLogItem,
  recipes: HouseholdRecipe[],
  utensils: readonly HouseholdUtensil[] = []
): Array<{ value: string; label: string }> {
  const bowlOpts = utensils.map((u) => ({
    value: `utensil:${u.id}`,
    label: `${u.name} (${Math.round(u.volumeMl)}ml)`,
  }));

  if (item.sourceType === "recipe") {
    const rec = recipes.find((r) => r.id === item.sourceId);
    if (rec && rec.yieldType === "weight_g") {
      return [
        { value: "serving", label: "servings" },
        { value: "g", label: "g" },
        ...bowlOpts,
      ];
    }
    return [{ value: "serving", label: "servings" }, ...bowlOpts];
  }

  if (item.sourceType === "brand") {
    return [
      { value: "serving", label: "servings" },
      { value: "g", label: "g" },
      { value: "scoop", label: "scoop" },
      { value: "cup", label: "cup" },
      ...bowlOpts,
    ];
  }

  return [
    { value: "serving", label: "servings" },
    { value: "piece", label: "piece" },
    { value: "g", label: "g" },
    { value: "cup", label: "cup" },
    { value: "scoop", label: "scoop" },
    ...bowlOpts,
  ];
}

function getMealItemUnitSelectValue(
  item: MealLogItem,
  options: ReadonlyArray<{ value: string; label: string }>
): string {
  if (item.unit === "utensil" && item.utensilId) {
    const encoded = `utensil:${item.utensilId}`;
    if (options.some((o) => o.value === encoded)) return encoded;
  }
  if (options.some((o) => o.value === item.unit)) return item.unit;
  return options[0]?.value ?? "serving";
}

function rescaleMealItem(
  item: MealLogItem,
  nextQty: number,
  brands: HouseholdBrand[],
  recipes: HouseholdRecipe[],
  utensils: readonly HouseholdUtensil[],
  inventoryCache: Record<string, GenericFoodInventoryItem>,
  opts?: {
    nextUnit?: MealLogItem["unit"];
    nextUtensilId?: string;
    nextFillRatio?: number;
  }
): MealLogItem {
  const requestedUnit = opts?.nextUnit ?? item.unit;
  const requestedUtensilId =
    requestedUnit === "utensil"
      ? (opts?.nextUtensilId ?? item.utensilId)
      : undefined;
  const activeUtensil = requestedUtensilId
    ? utensils.find((u) => u.id === requestedUtensilId)
    : undefined;
  const rawUnit: MealLogItem["unit"] =
    requestedUnit === "utensil" && !activeUtensil ? "serving" : requestedUnit;
  const activeFillRatio =
    rawUnit === "utensil" ? (opts?.nextFillRatio ?? item.fillRatio ?? 1) : undefined;
  const safeQty =
    rawUnit === "g" || rawUnit === "ml"
      ? Math.max(5, Math.round(nextQty))
      : Math.max(0.25, round2(nextQty));

  if (item.sourceType === "recipe") {
    const recipe = recipes.find((r) => r.id === item.sourceId);
    if (recipe) {
      if (rawUnit === "utensil" && activeUtensil) {
        const effFill = activeFillRatio ?? 1;
        const calcQty =
          recipe.yieldType === "pieces" ? round2(safeQty * effFill) : safeQty;
        return {
          ...item,
          utensilId: activeUtensil.id,
          fillRatio: effFill,
          unit: "utensil",
          confirmedQty: safeQty,
          userEdited: true,
          nutrientsSnapshot: calculateRecipeServing({
            recipe,
            quantity: calcQty,
            unit: "utensil",
            utensil: activeUtensil,
            fillRatio: effFill,
          }),
        };
      }

      const effectiveUnit =
        recipe.yieldType === "pieces" && rawUnit === "g" ? "serving" : rawUnit;
      const effQty =
        recipe.yieldType === "pieces" && rawUnit === "g" ? 1 : safeQty;
      const defaultUtensil = resolveRecipeDefaultUtensil(recipe, utensils);
      return {
        ...item,
        utensilId: undefined,
        fillRatio: undefined,
        unit: effectiveUnit,
        confirmedQty: effQty,
        userEdited: true,
        nutrientsSnapshot: calculateRecipeServing({
          recipe,
          quantity: effQty,
          unit: effectiveUnit,
          utensil: defaultUtensil,
          fillRatio: 1,
        }),
      };
    }
  }

  if (item.sourceType === "reference") {
    const ref = findFoodReferenceById(item.sourceId);
    if (ref) {
      return {
        ...item,
        utensilId: activeUtensil?.id,
        fillRatio: activeFillRatio,
        unit: rawUnit,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: ref,
          quantity: safeQty,
          unit: rawUnit,
          utensil: activeUtensil,
          fillRatio: activeFillRatio ?? 1,
        }),
      };
    }
    const cachedApi = inventoryCache[item.sourceId];
    if (cachedApi) {
      return {
        ...item,
        utensilId: activeUtensil?.id,
        fillRatio: activeFillRatio,
        unit: rawUnit,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateGenericInventoryItemServing(
          cachedApi,
          safeQty,
          rawUnit,
          activeUtensil,
          activeFillRatio ?? 1
        ),
      };
    }
  }

  if (item.sourceType === "brand") {
    const brand = brands.find((b) => b.id === item.sourceId);
    if (brand) {
      return {
        ...item,
        utensilId: activeUtensil?.id,
        fillRatio: activeFillRatio,
        unit: rawUnit,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateBrandServing({
          brand,
          quantity: safeQty,
          unit: rawUnit,
          utensil: activeUtensil,
          fillRatio: activeFillRatio ?? 1,
        }),
      };
    }
  }

  const prevUtensil = item.utensilId
    ? utensils.find((u) => u.id === item.utensilId)
    : undefined;
  const prevGramsEq =
    item.unit === "g" || item.unit === "ml"
      ? Math.max(1, item.confirmedQty)
      : item.unit === "utensil" && prevUtensil
        ? Math.max(
            1,
            prevUtensil.volumeMl *
              0.85 *
              Math.max(0.25, item.confirmedQty) *
              (item.fillRatio ?? 1)
          )
        : Math.max(0.25, item.confirmedQty) * 100;
  const nextGramsEq =
    rawUnit === "g" || rawUnit === "ml"
      ? safeQty
      : rawUnit === "utensil" && activeUtensil
        ? Math.max(
            1,
            activeUtensil.volumeMl * 0.85 * safeQty * (activeFillRatio ?? 1)
          )
        : safeQty * 100;
  const factor = prevGramsEq > 0 ? nextGramsEq / prevGramsEq : 1;

  return {
    ...item,
    utensilId: activeUtensil?.id,
    fillRatio: activeFillRatio,
    unit: rawUnit,
    confirmedQty: safeQty,
    userEdited: true,
    nutrientsSnapshot: scaleNutrients(item.nutrientsSnapshot, factor),
  };
}

function defaultQtyWhenSwitchingUnit(
  item: MealLogItem,
  targetUnit: MealLogItem["unit"],
  brands: HouseholdBrand[],
  recipes: HouseholdRecipe[],
  inventoryCache: Record<string, GenericFoodInventoryItem>
): number {
  if (targetUnit !== "g") return 1;
  if (item.unit === "g") return item.confirmedQty;

  if (item.sourceType === "brand") {
    const brand = brands.find((b) => b.id === item.sourceId);
    return Math.round(brand?.servingGrams ?? 100);
  }
  if (item.sourceType === "recipe") {
    const recipe = recipes.find((r) => r.id === item.sourceId);
    if (recipe && recipe.yieldType === "weight_g") {
      return Math.round(
        recipe.yieldAmount / Math.max(1, recipe.yieldUtensilCount ?? 1)
      );
    }
    return 150;
  }
  const ref = findFoodReferenceById(item.sourceId);
  if (ref) {
    return Math.round(
      ref.unitWeightsG.serving ??
        ref.unitWeightsG.piece ??
        ref.unitWeightsG.medium ??
        Object.values(ref.unitWeightsG)[0] ??
        100
    );
  }
  const cachedApi = inventoryCache[item.sourceId];
  return Math.round(cachedApi?.servingGrams ?? 100);
}

function isLegacySampleState(s: CutBulkAppState | null | undefined): boolean {
  if (!s) return true;
  if (s.profile.userId.includes("demo") || s.profile.userId.includes("sample")) return true;
  if (s.mealLogs.some((m) => m.id.startsWith("demo_") || m.id.startsWith("sample_"))) return true;
  if (s.hevyRoutines.some((r) => r.id.startsWith("routine_upper_a") || r.id.startsWith("demo_"))) {
    return true;
  }
  return false;
}

function isManagedPinnedNote(content: string): boolean {
  const trimmed = content.trim();
  return trimmed.startsWith("[LeanLift]") || trimmed.startsWith("[CutBulk AI]");
}

function formatManagedPinnedNote(rawNote: string): string {
  const trimmed = rawNote.trim();
  return isManagedPinnedNote(trimmed) ? trimmed : `[LeanLift] ${trimmed}`;
}

function hevyRoutineToRows(routine: HevyRoutine): EditableExerciseRow[] {
  return routine.exercises.map((ex) => {
    const working = ex.sets.filter((s) => s.type !== "warmup");
    const firstRange = working[0]?.rep_range;
    const reps = working[0]?.reps ?? 10;
    const cbNote = ex.pinned_notes?.find((n) =>
      isManagedPinnedNote(n.content)
    )?.content;
    return {
      templateId: ex.exercise_template_id,
      title: ex.title ?? ex.exercise_template_id,
      sets: Math.max(1, working.length || ex.sets.length || 3),
      repStart: firstRange?.start ?? reps,
      repEnd: firstRange?.end ?? reps,
      restSeconds: ex.rest_seconds ?? 120,
      ...(cbNote ? { note: cbNote } : {}),
    };
  });
}

function recipeServingNutrients(
  recipe: HouseholdRecipe,
  utensils: readonly HouseholdUtensil[] = []
) {
  const defaultUtensil = resolveRecipeDefaultUtensil(recipe, utensils);
  return calculateRecipeServing({
    recipe,
    quantity: 1,
    unit: "serving",
    utensil: defaultUtensil,
    fillRatio: 1,
  });
}

export default function CutBulkApp() {
  const localStore = useMemo(() => createBrowserCutBulkStore(), []);

  const [mounted, setMounted] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>("today");
  const [selectedDateOffset, setSelectedDateOffset] = useState<number>(0);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [appState, setAppState] = useState<CutBulkAppState>(() =>
    createCleanAppState({ todayDateKey: "2026-12-25" })
  );
  const [exerciseCatalog, setExerciseCatalog] = useState<HevyExerciseTemplate[]>(
    CURATED_HEVY_EXERCISE_CATALOG
  );
  const [exerciseHistoryById, setExerciseHistoryById] = useState<
    Record<string, HevyExerciseHistoryEntry[]>
  >({});

  const [hevyConnected, setHevyConnected] = useState(false);
  const [hevySyncing, setHevySyncing] = useState(false);
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [isSamplePreview, setIsSamplePreview] = useState(false);
  const [shareCardWorkoutId, setShareCardWorkoutId] = useState<string | null>(null);
  const [showBarcodeScanner, setShowBarcodeScanner] = useState(false);

  // Onboarding, Quick Guide, Calc Breakdown, Setup Bar & Settings modal state
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(1);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showCalcSheet, setShowCalcSheet] = useState(false);
  const [setupExpanded, setSetupExpanded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("goal");
  const [importDataText, setImportDataText] = useState("");
  const [confirmResetData, setConfirmResetData] = useState(false);

  // Full-Height Tabbed Logging Sheet state
  const [showLogSheet, setShowLogSheet] = useState(false);
  const [logSheetTab, setLogSheetTab] = useState<LogSheetTab>("search");
  const [showLogPrepForm, setShowLogPrepForm] = useState(false);

  // Progress inline check-in toggle & Daily Calorie Balance window
  const [showInlineProgressCheckIn, setShowInlineProgressCheckIn] = useState(false);
  const [balanceWindowDays, setBalanceWindowDays] = useState<7 | 14>(7);
  const [selectedBalanceDateKey, setSelectedBalanceDateKey] = useState<string | null>(null);

  // Goal / Onboarding & Weight Check-In form fields
  const [checkInWeightInput, setCheckInWeightInput] = useState("80");
  const [goalPreset, setGoalPreset] = useState<PhaseType>("cut");
  const [goalStartInput, setGoalStartInput] = useState("80");
  const [goalTargetInput, setGoalTargetInput] = useState("70");
  const [goalMonthsInput, setGoalMonthsInput] = useState("6");
  const [goalAgeInput, setGoalAgeInput] = useState("29");
  const [goalHeightInput, setGoalHeightInput] = useState("176");
  const [goalFeetInput, setGoalFeetInput] = useState("5");
  const [goalInchesInput, setGoalInchesInput] = useState("9");
  const [goalSex, setGoalSex] = useState<BiologicalSex>("male");
  const [goalActivity, setGoalActivity] = useState<DailyActivityLevel>("lightly_active");
  const [goalLiftWeekdays, setGoalLiftWeekdays] = useState<WeekdayKey[]>([
    "mon",
    "tue",
    "thu",
    "fri",
  ]);
  const [goalSessionCap, setGoalSessionCap] = useState<45 | 60 | 75>(60);
  const [starterPantryChoice, setStarterPantryChoice] =
    useState<StarterPantryOption>("global_lifter");
  const [onboardingBowlPresetIds, setOnboardingBowlPresetIds] = useState<string[]>([]);
  const [onboardingCustomBowls, setOnboardingCustomBowls] = useState<
    OnboardingCustomBowlDraft[]
  >([]);
  const [showOnboardingCustomBowl, setShowOnboardingCustomBowl] = useState(false);
  const [onboardingBowlName, setOnboardingBowlName] = useState("");
  const [onboardingBowlMl, setOnboardingBowlMl] = useState("520");

  // Meals, Generic Food Inventory Search, Draft Composer & Inline Meal Edit state
  const [foodQuery, setFoodQuery] = useState("");
  const [apiFoodResults, setApiFoodResults] = useState<GenericFoodInventoryItem[]>(() =>
    FOOD_REFERENCE_DB.slice(0, 10).map(mapFoodRefToInventoryItem)
  );
  const [searchingApiFoods, setSearchingApiFoods] = useState(false);
  const [quickFallbackKcal, setQuickFallbackKcal] = useState("");
  const [quickFallbackProtein, setQuickFallbackProtein] = useState("");
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [mealTimeInput, setMealTimeInput] = useState("12:30");
  const [draftPhotoUrl, setDraftPhotoUrl] = useState<string | undefined>(undefined);
  const [photoHint, setPhotoHint] = useState("");
  const [quickCorrectionText, setQuickCorrectionText] = useState("");
  const [draftItems, setDraftItems] = useState<MealLogItem[]>([]);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [editingMealId, setEditingMealId] = useState<string | null>(null);

  // Prepared Meal Builder ("Meals We Prepare") state
  const [showSettingsPrepForm, setShowSettingsPrepForm] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [prepName, setPrepName] = useState("");
  const [prepMethod, setPrepMethod] = useState<CookingMethod>("saute");
  const [prepServings, setPrepServings] = useState("4");
  const [prepUtensilId, setPrepUtensilId] = useState("");
  const [prepCookedToday, setPrepCookedToday] = useState(true);
  const [prepIngredients, setPrepIngredients] = useState<RecipeIngredient[]>([]);
  const [prepImportText, setPrepImportText] = useState("");
  const [parsingPrepPhoto, setParsingPrepPhoto] = useState(false);
  const [ingQuery, setIngQuery] = useState("");
  const [ingQtyInput, setIngQtyInput] = useState("100");
  const [ingUnit, setIngUnit] = useState<IngredientUnit>("g");
  const [ingApiResults, setIngApiResults] = useState<GenericFoodInventoryItem[]>(() =>
    FOOD_REFERENCE_DB.slice(0, 6).map(mapFoodRefToInventoryItem)
  );
  const [searchingIngApi, setSearchingIngApi] = useState(false);

  // Pantry Foods, Live Pantry Stock Search, Barcode & Label Photo OCR inputs
  const [pantrySearchQuery, setPantrySearchQuery] = useState("");
  const [pantryApiResults, setPantryApiResults] = useState<GenericFoodInventoryItem[]>([]);
  const [searchingPantryApi, setSearchingPantryApi] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [lookingUpBarcode, setLookingUpBarcode] = useState(false);
  const [parsingLabelPhoto, setParsingLabelPhoto] = useState(false);
  const [customBarcode, setCustomBarcode] = useState<string | undefined>(undefined);
  const [customName, setCustomName] = useState("");
  const [customServingG, setCustomServingG] = useState("100");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customCarbs, setCustomCarbs] = useState("");
  const [customFat, setCustomFat] = useState("");
  const [quickSaveToPantry, setQuickSaveToPantry] = useState(false);

  // Bowls & Containers (Settings -> Foods -> Bowls & Containers)
  const [bowlNameInput, setBowlNameInput] = useState("");
  const [bowlTypeInput, setBowlTypeInput] = useState<
    "bowl" | "meal_prep_box" | "plate" | "cup" | "shaker"
  >("bowl");
  const [bowlVolumeInput, setBowlVolumeInput] = useState("450");
  const [bowlVisualSummary, setBowlVisualSummary] = useState("");
  const [bowlCalibrationMode, setBowlCalibrationMode] = useState<
    "water_measured" | "ai_estimated"
  >("water_measured");
  const [estimatingBowlPhoto, setEstimatingBowlPhoto] = useState(false);

  // Extra Activity / Cardio & Inline Burn Edit state (Today)
  const [showActivityComposer, setShowActivityComposer] = useState(false);
  const [actType, setActType] = useState<ExtraActivityType>("run");
  const [actMinutes, setActMinutes] = useState("30");
  const [actDistanceKm, setActDistanceKm] = useState("");
  const [actIntensity, setActIntensity] = useState<ActivityIntensity>("moderate");
  const [actBurnOverride, setActBurnOverride] = useState<string | null>(null);
  const [editingBurnTarget, setEditingBurnTarget] = useState<
    { kind: "hevy" | "extra"; id: string } | null
  >(null);
  const [editingBurnInput, setEditingBurnInput] = useState("");

  // Plan Tab (7-Day Weekday Strip, Hevy Routines, + New Manual Routine & Free-Tier 4-Cap)
  const [selectedPlanWeekday, setSelectedPlanWeekday] = useState<WeekdayKey>("mon");
  const [showScheduleEditor, setShowScheduleEditor] = useState(false);
  const [planSubMode, setPlanSubMode] = useState<"day" | "hevy" | "custom_new">("day");
  const [selectedHevyIdx, setSelectedHevyIdx] = useState<number>(0);
  const [editedPlanByWeekday, setEditedPlanByWeekday] = useState<
    Partial<Record<WeekdayKey, EditableExerciseRow[]>>
  >({});
  const [customRoutineTitle, setCustomRoutineTitle] = useState("Custom Session");
  const [customRoutineExercises, setCustomRoutineExercises] = useState<
    EditableExerciseRow[]
  >([]);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");
  const [limitRoutineOptions, setLimitRoutineOptions] = useState<
    Array<{ id: string; title: string }>
  >([]);
  const [replaceRoutineId, setReplaceRoutineId] = useState<string>("");

  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const labelPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const prepPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const bowlPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const inventoryItemsByIdRef = useRef<Record<string, GenericFoodInventoryItem>>({});
  const goalPresetRef = useRef<PhaseType>("cut");
  const hevyConnectedRef = useRef(false);
  const hevySyncingRef = useRef(false);
  const lastSyncMsRef = useRef(0);
  const isSamplePreviewRef = useRef(false);
  const prePreviewStateRef = useRef<CutBulkAppState | null>(null);

  useEffect(() => {
    isSamplePreviewRef.current = isSamplePreview;
  }, [isSamplePreview]);

  useEffect(() => {
    goalPresetRef.current = goalPreset;
  }, [goalPreset]);

  useEffect(() => {
    hevyConnectedRef.current = hevyConnected;
  }, [hevyConnected]);

  useEffect(() => {
    hevySyncingRef.current = hevySyncing;
  }, [hevySyncing]);

  function showNotice(message: string, onUndo?: () => void) {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, message, onUndo });
    toastTimerRef.current = setTimeout(
      () => {
        setToast((prev) => (prev?.id === id ? null : prev));
      },
      onUndo ? 5000 : 2600
    );
  }

  function closeSettingsModal() {
    setShowSettings(false);
    setPantrySearchQuery("");
    setPantryApiResults([]);
    setSearchingPantryApi(false);
    setConfirmResetData(false);
  }

  function openLogSheet(opts?: {
    slot?: MealSlot;
    tab?: LogSheetTab;
    openPrepBuilder?: boolean;
  }) {
    setMealSlot(opts?.slot ?? inferDefaultMealSlotFromHour());
    setMealTimeInput(currentTimeHHMM());
    setLogSheetTab(opts?.tab ?? "search");
    if (opts?.openPrepBuilder) {
      resetPreparedMealBuilder();
      setShowLogPrepForm(true);
    }
    setShowLogSheet(true);
  }

  function cacheInventoryItems(items: GenericFoodInventoryItem[]) {
    for (const it of items) {
      inventoryItemsByIdRef.current[it.id] = it;
      if (it.foodRefId) {
        inventoryItemsByIdRef.current[it.foodRefId] = it;
      }
    }
  }

  function persistOnboardingDraftNow() {
    if (typeof window === "undefined") return;
    try {
      const snap: OnboardingDraftSnapshot = {
        weightUnit: appState.profile.weightUnit,
        goalPreset,
        goalStartInput,
        goalTargetInput,
        goalMonthsInput,
        goalAgeInput,
        goalHeightInput,
        goalFeetInput,
        goalInchesInput,
        goalSex,
        goalActivity,
        goalLiftWeekdays,
        goalSessionCap,
        starterPantryChoice,
        onboardingStep,
        onboardingBowlPresetIds,
        onboardingCustomBowls,
      };
      window.localStorage.setItem(
        ONBOARDING_DRAFT_STORAGE_KEY,
        JSON.stringify(snap)
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function clearOnboardingDraftStorage() {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(ONBOARDING_DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }

  function restoreOnboardingDraftIfPresent(targetUnit: WeightUnit): boolean {
    if (typeof window === "undefined") return false;
    try {
      const raw = window.localStorage.getItem(ONBOARDING_DRAFT_STORAGE_KEY);
      if (!raw) return false;
      const draft = JSON.parse(raw) as Partial<OnboardingDraftSnapshot>;
      if (!draft || typeof draft !== "object" || !draft.goalPreset) return false;

      const draftUnit: WeightUnit = draft.weightUnit === "lbs" ? "lbs" : "kg";
      const startKg = parseInputToKg(draft.goalStartInput ?? "80", draftUnit, 80);
      const targetKg = parseInputToKg(draft.goalTargetInput ?? "70", draftUnit, 70);

      setGoalPreset(draft.goalPreset);
      goalPresetRef.current = draft.goalPreset;
      setGoalStartInput(String(displayWeightNumber(startKg, targetUnit)));
      setGoalTargetInput(String(displayWeightNumber(targetKg, targetUnit)));
      if (draft.goalMonthsInput) setGoalMonthsInput(draft.goalMonthsInput);
      if (draft.goalAgeInput) setGoalAgeInput(draft.goalAgeInput);
      if (draft.goalHeightInput) setGoalHeightInput(draft.goalHeightInput);
      if (draft.goalFeetInput) setGoalFeetInput(draft.goalFeetInput);
      if (draft.goalInchesInput) setGoalInchesInput(draft.goalInchesInput);
      if (draft.goalSex) setGoalSex(draft.goalSex);
      if (draft.goalActivity) setGoalActivity(draft.goalActivity);
      if (Array.isArray(draft.goalLiftWeekdays) && draft.goalLiftWeekdays.length > 0) {
        setGoalLiftWeekdays(draft.goalLiftWeekdays);
      }
      if (
        draft.goalSessionCap === 45 ||
        draft.goalSessionCap === 60 ||
        draft.goalSessionCap === 75
      ) {
        setGoalSessionCap(draft.goalSessionCap);
      }
      if (draft.starterPantryChoice) {
        setStarterPantryChoice(draft.starterPantryChoice);
      }
      if (
        draft.onboardingStep === 1 ||
        draft.onboardingStep === 2 ||
        draft.onboardingStep === 3
      ) {
        setOnboardingStep(draft.onboardingStep);
      }
      if (Array.isArray(draft.onboardingBowlPresetIds)) {
        setOnboardingBowlPresetIds(
          draft.onboardingBowlPresetIds.filter((id): id is string => typeof id === "string")
        );
      }
      if (Array.isArray(draft.onboardingCustomBowls)) {
        setOnboardingCustomBowls(
          draft.onboardingCustomBowls.filter(
            (b): b is OnboardingCustomBowlDraft =>
              Boolean(
                b &&
                  typeof b.id === "string" &&
                  typeof b.name === "string" &&
                  typeof b.volumeMl === "number" &&
                  b.volumeMl > 0
              )
          )
        );
      }
      return true;
    } catch {
      return false;
    }
  }

  function syncGoalFormFromState(s: CutBulkAppState, currentWeightHintKg?: number) {
    const u = s.profile.weightUnit;
    const startKg = s.phaseConfig.startWeightKg ?? s.profile.baselineWeightKg ?? 80;
    const latestScaleKg =
      s.scaleEntries.length > 0
        ? s.scaleEntries[s.scaleEntries.length - 1].weightKg
        : undefined;
    const curKg = currentWeightHintKg ?? latestScaleKg ?? startKg;
    const targetKg =
      s.phaseConfig.goalWeightKg ??
      presetGoalKgFromStart(startKg, s.phaseConfig.phaseType);
    const weeks = s.phaseConfig.targetDurationWeeks ?? 26;
    const months = Math.max(1, Math.round(weeks / 4.33));
    const hCm = s.profile.heightCm || 176;
    const fi = cmToFeetInches(hCm);

    setCheckInWeightInput(String(displayWeightNumber(curKg, u)));
    setGoalPreset(s.phaseConfig.phaseType);
    goalPresetRef.current = s.phaseConfig.phaseType;
    setGoalStartInput(String(displayWeightNumber(startKg, u)));
    setGoalTargetInput(String(displayWeightNumber(targetKg, u)));
    setGoalMonthsInput(String(months));
    setGoalAgeInput(String(s.profile.ageYears || 29));
    setGoalHeightInput(String(Math.round(hCm)));
    setGoalFeetInput(String(fi.feet));
    setGoalInchesInput(String(fi.inches));
    setGoalSex(s.profile.sex === "unspecified" ? "male" : s.profile.sex);
    setGoalActivity(s.profile.dailyActivityLevel ?? "lightly_active");
    setGoalLiftWeekdays(resolvePlannedLiftWeekdays(s.phaseConfig));
    setGoalSessionCap(normalizeSessionCap(s.phaseConfig.sessionCapMinutes));
    if (s.brands.length === 0 && s.recipes.length === 0) {
      setStarterPantryChoice("empty");
    } else if (s.profile.activePantryPacks[0]) {
      setStarterPantryChoice(s.profile.activePantryPacks[0]);
    }
    const existingPresetIds = ONBOARDING_BOWL_PRESETS.filter((p) =>
      s.utensils.some((u) => u.id === p.id)
    ).map((p) => p.id);
    setOnboardingBowlPresetIds(existingPresetIds);
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Continuously save onboarding draft to localStorage while user is onboarding
  useEffect(() => {
    if (!hydrated || isSamplePreview) return;
    if (!appState.phaseConfig.onboardingCompleted || showOnboardingModal) {
      persistOnboardingDraftNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hydrated,
    isSamplePreview,
    appState.phaseConfig.onboardingCompleted,
    appState.profile.weightUnit,
    showOnboardingModal,
    goalPreset,
    goalStartInput,
    goalTargetInput,
    goalMonthsInput,
    goalAgeInput,
    goalHeightInput,
    goalFeetInput,
    goalInchesInput,
    goalSex,
    goalActivity,
    goalLiftWeekdays,
    goalSessionCap,
    starterPantryChoice,
    onboardingStep,
    onboardingBowlPresetIds,
    onboardingCustomBowls,
  ]);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    setMealSlot(inferDefaultMealSlotFromHour());
    setMealTimeInput(currentTimeHHMM());

    const params = new URLSearchParams(window.location.search);
    if (params.get("hevy_error")) {
      showNotice("Hevy sign-in cancelled — your draft was kept");
      const cleanParams = new URLSearchParams(window.location.search);
      cleanParams.delete("hevy_error");
      const qs = cleanParams.toString();
      window.history.replaceState(
        {},
        "",
        `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`
      );
    }

    const tab = params.get("tab");
    if (tab === "plan" || tab === "routine" || tab === "routines" || tab === "routine_ai") {
      setActiveTab("plan");
    } else if (tab === "progress" || tab === "weight" || tab === "phase_hub") {
      setActiveTab("progress");
    } else {
      setActiveTab("today");
    }

    if ("serviceWorker" in window.navigator) {
      window.navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    let cancelled = false;
    (async () => {
      const nowKey = toLocalDateKey(new Date());
      const localSaved = await localStore.loadState();
      const rawLocal =
        localSaved && !isLegacySampleState(localSaved)
          ? localSaved
          : createCleanAppState({ todayDateKey: nowKey });
      const cleanLocal: CutBulkAppState = {
        ...rawLocal,
        utensils: Array.isArray(rawLocal.utensils) ? rawLocal.utensils : [],
      };

      if (!cancelled) {
        setAppState(cleanLocal);
        syncGoalFormFromState(cleanLocal);
        if (!cleanLocal.phaseConfig.onboardingCompleted) {
          restoreOnboardingDraftIfPresent(cleanLocal.profile.weightUnit);
        }
        setSelectedPlanWeekday(getWeekdayKeyFromDateKey(nowKey));
        if (cleanLocal.lastHevySyncAt) {
          lastSyncMsRef.current = Date.parse(cleanLocal.lastHevySyncAt) || 0;
        }
        setHydrated(true);
      }

      try {
        const res = await fetch("/api/state");
        if (!res.ok) return;
        const json = (await res.json()) as {
          authenticated?: boolean;
          session?: {
            hevyUserId: string;
            username: string;
            weightUnit: "kg" | "lbs";
            isPro: boolean;
          };
          state?: CutBulkAppState | null;
        };
        if (cancelled || isSamplePreviewRef.current || !json.authenticated || !json.session) return;

        setHevyConnected(true);
        hevyConnectedRef.current = true;
        const hasValidRemote = Boolean(
          json.state && !isLegacySampleState(json.state)
        );
        const mergeOutcome = hasValidRemote
          ? mergeCutBulkStates(cleanLocal, json.state as CutBulkAppState)
          : {
              merged: cleanLocal,
              addedFromRemoteMeals: 0,
              addedFromRemoteRecipes: 0,
              addedFromRemoteBrands: 0,
            };

        const merged: CutBulkAppState = {
          ...mergeOutcome.merged,
          profile: {
            ...mergeOutcome.merged.profile,
            hevyUserId: json.session.hevyUserId,
            hevyUsername: json.session.username,
            weightUnit: json.session.weightUnit,
            isHevyPro: json.session.isPro,
          },
        };
        setAppState(merged);
        syncGoalFormFromState(merged);
        if (!merged.phaseConfig.onboardingCompleted) {
          restoreOnboardingDraftIfPresent(merged.profile.weightUnit);
        }
        if (merged.lastHevySyncAt) {
          lastSyncMsRef.current = Date.parse(merged.lastHevySyncAt) || 0;
        }
        await localStore.saveState(merged);

        if (mergeOutcome.addedFromRemoteMeals > 0) {
          showNotice(
            `Restored ${mergeOutcome.addedFromRemoteMeals} meals from cloud`
          );
        }

        if (
          params.get("hevy_connected") === "1" ||
          merged.hevyRoutines.length === 0 ||
          Date.now() - lastSyncMsRef.current > 60_000
        ) {
          void handleHevySync(merged, {
            silent: params.get("hevy_connected") !== "1",
          });
        }
      } catch {
        // Offline local mode
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-Focus / Visibility Hevy Sync (> 60s throttle)
  useEffect(() => {
    if (typeof window === "undefined") return;
    function triggerAutoSync() {
      if (
        document.visibilityState === "visible" &&
        hevyConnectedRef.current &&
        !hevySyncingRef.current &&
        Date.now() - lastSyncMsRef.current > 60_000
      ) {
        void handleHevySync(undefined, { silent: true });
      }
    }
    window.addEventListener("focus", triggerAutoSync);
    document.addEventListener("visibilitychange", triggerAutoSync);
    return () => {
      window.removeEventListener("focus", triggerAutoSync);
      document.removeEventListener("visibilitychange", triggerAutoSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced Live Generic Food API Search (/api/food-search) inside Log Sheet -> Search
  useEffect(() => {
    if (!showLogSheet || logSheetTab !== "search") return;
    const q = foodQuery.trim();
    const localInstant = (
      q.length < 2
        ? FOOD_REFERENCE_DB.slice(0, 10)
        : FOOD_REFERENCE_DB.filter(
            (f) =>
              f.name.toLowerCase().includes(q.toLowerCase()) ||
              f.aliases.some((a) => a.toLowerCase().includes(q.toLowerCase()))
          ).slice(0, 10)
    ).map(mapFoodRefToInventoryItem);

    cacheInventoryItems(localInstant);
    setApiFoodResults(localInstant);

    if (q.length < 2) {
      setSearchingApiFoods(false);
      return;
    }

    setSearchingApiFoods(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/food-search?q=${encodeURIComponent(q)}&limit=16`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          items?: GenericFoodInventoryItem[];
        };
        if (json.ok && Array.isArray(json.items)) {
          cacheInventoryItems(json.items);
          setApiFoodResults(json.items);
        }
      } catch {
        // Keep instant local matches on network abort/offline
      } finally {
        if (!controller.signal.aborted) {
          setSearchingApiFoods(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showLogSheet, logSheetTab, foodQuery]);

  // Debounced Live Generic Food API Search for Prepared Meal Builder ingredients
  const isPrepBuilderOpen =
    (showLogSheet && logSheetTab === "prepared" && showLogPrepForm) ||
    (showSettings && settingsTab === "foods" && showSettingsPrepForm);

  useEffect(() => {
    if (!isPrepBuilderOpen) return;
    const q = ingQuery.trim();
    const localInstant = (
      q.length < 2
        ? FOOD_REFERENCE_DB.slice(0, 6)
        : FOOD_REFERENCE_DB.filter(
            (f) =>
              f.name.toLowerCase().includes(q.toLowerCase()) ||
              f.aliases.some((a) => a.toLowerCase().includes(q.toLowerCase()))
          ).slice(0, 8)
    ).map(mapFoodRefToInventoryItem);

    cacheInventoryItems(localInstant);
    setIngApiResults(localInstant);

    if (q.length < 2) {
      setSearchingIngApi(false);
      return;
    }

    setSearchingIngApi(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/food-search?q=${encodeURIComponent(q)}&limit=12`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          items?: GenericFoodInventoryItem[];
        };
        if (json.ok && Array.isArray(json.items)) {
          cacheInventoryItems(json.items);
          setIngApiResults(json.items);
        }
      } catch {
        // Keep instant local matches
      } finally {
        if (!controller.signal.aborted) {
          setSearchingIngApi(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isPrepBuilderOpen, ingQuery]);

  // Debounced Live Generic Food API Search inside ⚙️ Settings -> Foods -> Pantry Foods (+ Stock)
  useEffect(() => {
    if (!showSettings || settingsTab !== "foods") return;
    const q = pantrySearchQuery.trim();
    if (q.length < 2) {
      setPantryApiResults([]);
      setSearchingPantryApi(false);
      return;
    }

    const localInstant = FOOD_REFERENCE_DB.filter(
      (f) =>
        f.name.toLowerCase().includes(q.toLowerCase()) ||
        f.aliases.some((a) => a.toLowerCase().includes(q.toLowerCase()))
    )
      .slice(0, 6)
      .map(mapFoodRefToInventoryItem);
    setPantryApiResults(localInstant);
    setSearchingPantryApi(true);

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/food-search?q=${encodeURIComponent(q)}&limit=10`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          items?: GenericFoodInventoryItem[];
        };
        if (json.ok && Array.isArray(json.items)) {
          cacheInventoryItems(json.items);
          setPantryApiResults(json.items);
        }
      } catch {
        // Keep instant local matches
      } finally {
        if (!controller.signal.aborted) {
          setSearchingPantryApi(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showSettings, settingsTab, pantrySearchQuery]);

  function commitState(updater: (prev: CutBulkAppState) => CutBulkAppState) {
    setAppState((prev) => {
      const next: CutBulkAppState = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      };
      if (isSamplePreviewRef.current) {
        return next;
      }
      void localStore.saveState(next);
      if (hevyConnectedRef.current) {
        if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = setTimeout(() => {
          if (isSamplePreviewRef.current) return;
          void fetch("/api/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state: next }),
          })
            .then((res) => {
              if (res.status === 429) {
                showNotice(
                  "Cloud sync paused until tomorrow — saved on device"
                );
              }
            })
            .catch(() => {});
        }, CUTBULK_NAMESPACE.quotaGuardrails.clientSyncDebounceMs);
      }
      return next;
    });
  }

  function handleStartSamplePreview() {
    prePreviewStateRef.current = appState;
    isSamplePreviewRef.current = true;
    setIsSamplePreview(true);
    setSelectedDateOffset(0);
    setAppState(buildSample14DayPreviewState(activeDateKey));
    setActiveTab("today");
  }

  function handleExitSamplePreview() {
    const restored =
      prePreviewStateRef.current ??
      createCleanAppState({ todayDateKey: todayKey });
    isSamplePreviewRef.current = false;
    setIsSamplePreview(false);
    setSelectedDateOffset(0);
    setAppState(restored);
    syncGoalFormFromState(restored);
    if (!restored.phaseConfig.onboardingCompleted) {
      restoreOnboardingDraftIfPresent(restored.profile.weightUnit);
    }
  }

  async function handleHevySync(
    seedState?: CutBulkAppState,
    opts?: { silent?: boolean }
  ) {
    if (hevySyncingRef.current || isSamplePreviewRef.current) return;
    setHevySyncing(true);
    hevySyncingRef.current = true;
    try {
      const res = await fetch("/api/hevy/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        userInfo?: {
          id: string;
          username: string;
          weight_unit?: "kg" | "lbs";
          is_pro?: boolean;
        };
        workouts?: CutBulkAppState["hevyWorkouts"];
        routines?: HevyRoutine[];
        scaleEntries?: CutBulkAppState["scaleEntries"];
        exerciseTemplates?: HevyExerciseTemplate[];
        exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
        syncedAt?: string;
      };
      if (!res.ok || !json.ok) {
        if (!opts?.silent) showNotice(json.error || "Sync failed");
        return;
      }
      setHevyConnected(true);
      hevyConnectedRef.current = true;
      lastSyncMsRef.current = Date.now();
      if (json.exerciseTemplates?.length) setExerciseCatalog(json.exerciseTemplates);
      if (json.exerciseHistoryById) setExerciseHistoryById(json.exerciseHistoryById);

      const base = seedState ?? appState;
      const scaleMap = new Map(base.scaleEntries.map((e) => [e.dateKey, e]));
      for (const se of json.scaleEntries ?? []) scaleMap.set(se.dateKey, se);
      const mergedScale = Array.from(scaleMap.values()).sort((a, b) =>
        a.dateKey.localeCompare(b.dateKey)
      );
      const latestHevyKg =
        mergedScale.length > 0 ? mergedScale[mergedScale.length - 1].weightKg : undefined;

      const syncedIso = json.syncedAt ?? new Date().toISOString();
      const next: CutBulkAppState = {
        ...base,
        profile: {
          ...base.profile,
          hevyUserId: json.userInfo?.id ?? base.profile.hevyUserId,
          hevyUsername: json.userInfo?.username ?? base.profile.hevyUsername,
          weightUnit: json.userInfo?.weight_unit ?? base.profile.weightUnit,
          isHevyPro: Boolean(json.userInfo?.is_pro),
          baselineWeightKg: base.phaseConfig.onboardingCompleted
            ? base.profile.baselineWeightKg
            : (latestHevyKg ?? base.profile.baselineWeightKg),
        },
        scaleEntries: mergedScale,
        hevyWorkouts: json.workouts ?? base.hevyWorkouts,
        hevyRoutines: json.routines ?? base.hevyRoutines,
        lastHevySyncAt: syncedIso,
      };
      setAppState(next);

      // Preset-Safe Weight Import during onboarding: update BOTH Current AND Goal weight
      // for the active preset so a lighter user's Cut preset never flips into a Bulk!
      if (!next.phaseConfig.onboardingCompleted && latestHevyKg) {
        const u = next.profile.weightUnit;
        const activePreset = goalPresetRef.current;
        const nextGoalKg = presetGoalKgFromStart(latestHevyKg, activePreset);
        setGoalStartInput(String(displayWeightNumber(latestHevyKg, u)));
        setGoalTargetInput(String(displayWeightNumber(nextGoalKg, u)));
      }

      await localStore.saveState(next);
      if (!opts?.silent) showNotice("Synced with Hevy");
    } catch {
      if (!opts?.silent) showNotice("Could not reach Hevy");
    } finally {
      setHevySyncing(false);
      hevySyncingRef.current = false;
    }
  }

  const todayKey = useMemo(
    () => (mounted ? toLocalDateKey(new Date()) : "2026-12-25"),
    [mounted]
  );

  const activeDateKey = useMemo(
    () => addDaysToDateKey(todayKey, selectedDateOffset),
    [todayKey, selectedDateOffset]
  );

  useEffect(() => {
    setSelectedPlanWeekday(getWeekdayKeyFromDateKey(activeDateKey));
  }, [activeDateKey]);

  const unit = appState.profile.weightUnit;
  const phase = appState.phaseConfig.phaseType;

  const templatesById = useMemo(() => {
    const map: Record<string, HevyExerciseTemplate> = { ...CURATED_HEVY_TEMPLATES_BY_ID };
    for (const t of exerciseCatalog) map[t.id] = t;
    return map;
  }, [exerciseCatalog]);

  // Unified Energy Ledger, Coach Insight, Weekly Plan & Progress View
  const ledger = useMemo(
    () =>
      computeDailyEnergyLedger({
        state: appState,
        dateKey: activeDateKey,
        templatesById,
      }),
    [appState, activeDateKey, templatesById]
  );

  const coachInsight = useMemo(
    () =>
      evaluateJourneyCoachInsight({
        state: appState,
        ledger,
        dateKey: activeDateKey,
        exerciseHistoryById,
        templatesById,
      }),
    [appState, ledger, activeDateKey, exerciseHistoryById, templatesById]
  );

  const weeklyPlanDays = useMemo(
    () =>
      buildWeeklyPlanDays({
        state: appState,
        referenceDateKey: activeDateKey,
        catalog: exerciseCatalog,
        templatesById,
        exerciseHistoryById,
      }),
    [appState, activeDateKey, exerciseCatalog, templatesById, exerciseHistoryById]
  );

  const progressView = useMemo(
    () =>
      computeJourneyProgressView({
        state: appState,
        referenceDateKey: activeDateKey,
        templatesById,
        exerciseHistoryById,
      }),
    [appState, activeDateKey, templatesById, exerciseHistoryById]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === activeDateKey),
    [appState.mealLogs, activeDateKey]
  );
  const consumed = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  const remainingMacroGapKcal =
    Math.round(ledger.recommendedIntakeKcal) -
    Math.round(ledger.consumedKcal || consumed.calories);
  const remainingProteinGapG = ledger.macroTargets.proteinG - consumed.proteinG;
  const remainingCarbsGapG = Math.max(
    0,
    ledger.macroTargets.carbsG - consumed.carbsG
  );

  const macroGapSuggestions = useMemo(() => {
    if (
      consumed.calories <= 0 ||
      remainingMacroGapKcal < 80 ||
      remainingMacroGapKcal > 1600 ||
      remainingProteinGapG < 10
    ) {
      return [];
    }
    return solveMacroGapFromPantry({
      remainingCalories: remainingMacroGapKcal,
      remainingProteinG: Math.max(0, remainingProteinGapG),
      remainingCarbsG: remainingCarbsGapG,
      recipes: appState.recipes,
      brands: appState.brands,
      limit: 3,
    });
  }, [
    remainingMacroGapKcal,
    remainingProteinGapG,
    remainingCarbsGapG,
    appState.recipes,
    appState.brands,
  ]);

  const shareCardPayload: WorkoutShareCardPayload | null = useMemo(() => {
    if (!shareCardWorkoutId) return null;
    const wk = appState.hevyWorkouts.find((w) => w.id === shareCardWorkoutId);
    if (!wk) return null;
    const energy = analyzeHevyWorkoutEnergy({
      workout: wk,
      bodyWeightKg: ledger.currentWeightKg,
      templatesById,
    });
    const overrideKcal = appState.hevyWorkoutBurnOverrides?.[wk.id];
    const liftKcal =
      typeof overrideKcal === "number"
        ? Math.round(overrideKcal)
        : Math.round(energy.estimatedNetLiftBurnKcal);
    const dispTonnage =
      unit === "lbs"
        ? `${Math.round(kgToLbs(energy.tonnageKg)).toLocaleString()} LBS`
        : `${Math.round(energy.tonnageKg).toLocaleString()} KG`;
    const wkNum = Math.max(1, Math.round(progressView.weeksElapsed || 1));
    const phaseName =
      phase === "cut"
        ? "CUT PHASE"
        : phase === "lean_bulk"
          ? "LEAN BULK"
          : "RECOMP PHASE";
    const sr = progressView.strengthRetention;
    const shieldText =
      sr.status === "watch"
        ? "MUSCLE RETENTION: WATCH"
        : sr.status === "progressing"
          ? "STRENGTH TREND: GAINING"
          : "MUSCLE RETENTION: PROTECTED";

    return {
      workoutId: wk.id,
      workoutTitle: wk.title,
      phaseLabel: `${phaseName} · WK ${wkNum}`,
      tonnageText: dispTonnage,
      setsCount: energy.workingSets,
      liftDayCarbBumpText: `+${liftKcal} KCAL (+${energy.recommendedRecoveryCarbsG}G CARBS)`,
      netTargetText: `${Math.round(ledger.recommendedIntakeKcal).toLocaleString()} KCAL · ${Math.round(ledger.macroTargets.proteinG)}G PROTEIN`,
      strengthRetentionPct: sr.overallRetentionPct,
      shieldStatusText: shieldText,
      mediaCount: wk.media?.length ?? 0,
    };
  }, [
    shareCardWorkoutId,
    appState.hevyWorkouts,
    appState.hevyWorkoutBurnOverrides,
    ledger.currentWeightKg,
    ledger.recommendedIntakeKcal,
    ledger.macroTargets.proteinG,
    templatesById,
    unit,
    phase,
    progressView.weeksElapsed,
    progressView.strengthRetention,
  ]);

  const todayHevyWorkouts = useMemo(
    () => appState.hevyWorkouts.filter((w) => w.start_time.slice(0, 10) === activeDateKey),
    [appState.hevyWorkouts, activeDateKey]
  );

  const todayExtraActivities = useMemo(
    () => (appState.extraActivities ?? []).filter((a) => a.dateKey === activeDateKey),
    [appState.extraActivities, activeDateKey]
  );

  // Date-Expiring Prepared Today Recipes + Yesterday Repeat Candidates + Deduplicated ★ Favorites/Recents
  const preparedTodayRecipes = useMemo(
    () =>
      appState.recipes.filter((r) => isRecipePreparedOnDate(r, activeDateKey)),
    [appState.recipes, activeDateKey]
  );

  const preparedTodayIds = useMemo(
    () => new Set(preparedTodayRecipes.map((r) => r.id)),
    [preparedTodayRecipes]
  );

  const yesterdayDateKey = useMemo(
    () => addDaysToDateKey(activeDateKey, -1),
    [activeDateKey]
  );

  const yesterdayRepeatMeals = useMemo(() => {
    const cands = getYesterdayRepeatCandidates({
      mealLogs: appState.mealLogs,
      activeDateKey,
      yesterdayDateKey,
    });
    if (cands.length === 0) return [];
    const loggedSigs = new Set(todayMeals.map(mealSignature));
    return cands.filter((m) => !loggedSigs.has(mealSignature(m)));
  }, [appState.mealLogs, activeDateKey, yesterdayDateKey, todayMeals]);

  const quickShortcuts = useMemo(() => {
    const base = buildQuickFoodShortcuts({
      mealLogs: appState.mealLogs,
      habits: appState.habits,
      favoriteFoodKeys: appState.favoriteFoodKeys ?? [],
      mealSlot,
      limit: 10,
    });
    const present = new Set(base.map((b) => b.key));
    const extraFavs: RecentFoodShortcut[] = [];

    for (const key of appState.favoriteFoodKeys ?? []) {
      if (present.has(key)) continue;
      const [srcType, srcId] = key.split(":");
      if (srcType === "reference") {
        const ref = findFoodReferenceById(srcId);
        if (!ref) continue;
        const inv = mapFoodRefToInventoryItem(ref);
        const item: MealLogItem = {
          id: `fav_${srcId}`,
          sourceType: "reference",
          sourceId: ref.id,
          name: ref.name,
          unit: inv.defaultUnit,
          confirmedQty: 1,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: inv.nutrientsPerServing,
        };
        extraFavs.push({
          key,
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
      } else if (srcType === "brand") {
        const brand = appState.brands.find((b) => b.id === srcId);
        if (!brand) continue;
        const snap = calculateBrandServing({
          brand,
          quantity: 1,
          unit: "serving",
        });
        const item: MealLogItem = {
          id: `fav_${srcId}`,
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
        extraFavs.push({
          key,
          sourceType: "brand",
          sourceId: brand.id,
          name: brand.productName,
          lastItem: item,
          calories: Math.round(snap.calories),
          proteinG: Math.round(snap.proteinG),
          carbsG: Math.round(snap.carbsG),
          fatG: Math.round(snap.fatG),
          isFavorite: true,
          frequency: 1,
          lastLoggedAt: "",
        });
      } else if (srcType === "recipe") {
        const rec = appState.recipes.find((r) => r.id === srcId);
        if (!rec) continue;
        const linkedBowl = rec.defaultUtensilId
          ? appState.utensils.find((u) => u.id === rec.defaultUtensilId)
          : undefined;
        const snap = linkedBowl
          ? calculateRecipeServing({
              recipe: rec,
              quantity: 1,
              unit: "utensil",
              utensil: linkedBowl,
              fillRatio: 1,
            })
          : recipeServingNutrients(rec, appState.utensils);
        const item: MealLogItem = {
          id: `fav_${srcId}`,
          sourceType: "recipe",
          sourceId: rec.id,
          name: rec.name,
          unit: linkedBowl ? "utensil" : "serving",
          ...(linkedBowl ? { utensilId: linkedBowl.id, fillRatio: 1 } : {}),
          confirmedQty: 1,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: snap,
        };
        extraFavs.push({
          key,
          sourceType: "recipe",
          sourceId: rec.id,
          name: rec.name,
          lastItem: item,
          calories: Math.round(snap.calories),
          proteinG: Math.round(snap.proteinG),
          carbsG: Math.round(snap.carbsG),
          fatG: Math.round(snap.fatG),
          isFavorite: true,
          frequency: 1,
          lastLoggedAt: "",
        });
      }
    }

    return [...extraFavs, ...base]
      .filter(
        (sc) => !(sc.sourceType === "recipe" && preparedTodayIds.has(sc.sourceId))
      )
      .slice(0, 12);
  }, [
    appState.mealLogs,
    appState.habits,
    appState.favoriteFoodKeys,
    appState.brands,
    appState.recipes,
    appState.utensils,
    mealSlot,
    preparedTodayIds,
  ]);

  const favoriteSet = useMemo(
    () => new Set(appState.favoriteFoodKeys ?? []),
    [appState.favoriteFoodKeys]
  );

  // Companion Suggestions inside Log Sheet Draft Review (<= 3 chips)
  const draftCompanionSuggestions: CompanionSuggestion[] = useMemo(() => {
    if (!showLogSheet || draftItems.length === 0) return [];
    return getCompanionSuggestions({
      userId: appState.profile.userId,
      mealSlot,
      currentItems: draftItems.map((i) => ({
        sourceType: i.sourceType,
        sourceId: i.sourceId,
      })),
      habits: appState.habits,
      recipes: appState.recipes,
      brands: appState.brands,
      limit: 3,
    });
  }, [
    showLogSheet,
    draftItems,
    appState.profile.userId,
    mealSlot,
    appState.habits,
    appState.recipes,
    appState.brands,
  ]);

  function handleToggleFavoriteFood(
    sourceType: MealLogItem["sourceType"],
    sourceId: string
  ) {
    const key = `${sourceType}:${sourceId}`;
    commitState((prev) => {
      const cur = prev.favoriteFoodKeys ?? [];
      const exists = cur.includes(key);
      return {
        ...prev,
        favoriteFoodKeys: exists ? cur.filter((k) => k !== key) : [key, ...cur],
      };
    });
  }

  function handleStockApiItemInPantry(
    item: GenericFoodInventoryItem,
    alsoStar = false
  ) {
    const savedBrandId = toOnlineBrandId(item.id);
    const favKey = `brand:${savedBrandId}`;
    commitState((prev) => {
      const brandExists = prev.brands.some((b) => b.id === savedBrandId);
      const nextBrand: HouseholdBrand = {
        id: savedBrandId,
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
      const curFavs = prev.favoriteFoodKeys ?? [];
      const nextFavs =
        alsoStar && !curFavs.includes(favKey) ? [favKey, ...curFavs] : curFavs;
      return {
        ...prev,
        brands: brandExists ? prev.brands : [nextBrand, ...prev.brands],
        favoriteFoodKeys: nextFavs,
      };
    });
    if (!alsoStar) {
      showNotice(`Stocked ${item.name}`);
    }
  }

  function handleToggleFavoriteApiItem(item: GenericFoodInventoryItem) {
    if (item.foodRefId) {
      handleToggleFavoriteFood("reference", item.foodRefId);
      return;
    }
    const savedBrandId = toOnlineBrandId(item.id);
    const favKey = `brand:${savedBrandId}`;
    if (favoriteSet.has(favKey)) {
      commitState((prev) => ({
        ...prev,
        favoriteFoodKeys: (prev.favoriteFoodKeys ?? []).filter((k) => k !== favKey),
      }));
      return;
    }
    handleStockApiItemInPantry(item, true);
  }

  function handleQuickLogRecipeOneTap(recipe: HouseholdRecipe) {
    const linkedBowl = recipe.defaultUtensilId
      ? appState.utensils.find((u) => u.id === recipe.defaultUtensilId)
      : undefined;
    const snap = linkedBowl
      ? calculateRecipeServing({
          recipe,
          quantity: 1,
          unit: "utensil",
          utensil: linkedBowl,
          fillRatio: 1,
        })
      : recipeServingNutrients(recipe, appState.utensils);
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "recipe",
      sourceId: recipe.id,
      name: recipe.name,
      unit: linkedBowl ? "utensil" : "serving",
      ...(linkedBowl ? { utensilId: linkedBowl.id, fillRatio: 1 } : {}),
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      items: [item],
      totalNutrients: snap,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    showNotice(`+${Math.round(snap.calories)} kcal`);
  }

  function handleQuickLogShortcut(sc: RecentFoodShortcut) {
    const normalized = normalizeMealItemUtensil(sc.lastItem, appState.utensils);
    const clonedItem: MealLogItem = {
      ...normalized,
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      items: [clonedItem],
      totalNutrients: clonedItem.nutrientsSnapshot,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    showNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  function handleRepeatYesterdayMeals() {
    if (yesterdayRepeatMeals.length === 0) return;
    const nowIso = buildLoggedAtIso(activeDateKey, mealTimeInput);
    const clonedMeals: MealLog[] = yesterdayRepeatMeals.map((ym, idx) => ({
      id: `meal_rep_${Date.now()}_${idx}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: nowIso,
      mealSlot: ym.mealSlot,
      items: ym.items.map((it, ii) => ({
        ...normalizeMealItemUtensil(it, appState.utensils),
        id: `item_rep_${Date.now()}_${idx}_${ii}`,
      })),
      totalNutrients: ym.totalNutrients,
    }));
    const addedKcal = Math.round(
      clonedMeals.reduce((s, m) => s + m.totalNutrients.calories, 0)
    );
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
    showNotice(`Repeated yesterday (+${addedKcal} kcal)`);
  }

  function handleQuickSearchFallbackLog() {
    const name = foodQuery.trim();
    if (name.length < 2) return;
    const rawKcal = Number.parseFloat(quickFallbackKcal);
    const p = Math.max(0, Number.parseFloat(quickFallbackProtein) || 0);
    const check = validateOrEstimateAtwaterCalories({
      caloriesInput: Number.isFinite(rawKcal) && rawKcal > 0 ? rawKcal : undefined,
      proteinG: p,
      carbsG: 0,
      fatG: 0,
    });
    if (check.effectiveCalories <= 0) return;

    const brand: HouseholdBrand = {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom",
      productName: name,
      category: "other",
      servingLabel: "1 serving",
      servingGrams: 100,
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: check.effectiveCalories,
        proteinG: p,
      },
      updatedAt: new Date().toISOString(),
    };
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
      userEdited: true,
      nutrientsSnapshot: brand.nutrientsPer100g,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };
    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    setFoodQuery("");
    setQuickFallbackKcal("");
    setQuickFallbackProtein("");
    setShowLogSheet(false);
    showNotice(`+${check.effectiveCalories} kcal`);
  }

  // Live Goal Onboarding Preview (BMR, Lift Day kcal, Rest Day kcal, Target Protein)
  const resolvedFormHeightCm = useMemo(() => {
    if (unit === "lbs") {
      return feetInchesToCm(
        Number.parseFloat(goalFeetInput) || 5,
        Number.parseFloat(goalInchesInput) || 9
      );
    }
    return Math.max(
      120,
      Math.min(230, Math.round(Number.parseFloat(goalHeightInput) || 176))
    );
  }, [unit, goalFeetInput, goalInchesInput, goalHeightInput]);

  const onboardingPreview = useMemo(() => {
    const startKg = parseInputToKg(goalStartInput, unit, 80);
    const goalKg = parseInputToKg(goalTargetInput, unit, 70);
    const months = Math.max(1, Math.min(24, Number.parseFloat(goalMonthsInput) || 6));
    const targetDurationWeeks = Math.max(2, Math.round(months * 4.33));
    const ageYears = Math.max(
      18,
      Math.min(100, Math.round(Number.parseFloat(goalAgeInput) || 29))
    );
    const heightCm = resolvedFormHeightCm;
    const safeWeekdays: WeekdayKey[] =
      goalLiftWeekdays.length > 0 ? goalLiftWeekdays : ["mon", "tue", "thu", "fri"];

    const rate = computeGoalRateFromTimeline({
      startWeightKg: startKg,
      goalWeightKg: goalKg,
      targetDurationWeeks,
    });
    const rawWeeklyPct =
      (((goalKg - startKg) / targetDurationWeeks) / Math.max(35, startKg)) * 100;
    const wasRateCapped = Math.abs(rawWeeklyPct - rate.targetWeeklyRatePctBW) > 0.06;

    const previewState: CutBulkAppState = {
      ...appState,
      profile: {
        ...appState.profile,
        ageYears,
        heightCm,
        sex: goalSex,
        baselineWeightKg: startKg,
        dailyActivityLevel: goalActivity,
      },
      phaseConfig: {
        ...appState.phaseConfig,
        phaseType: rate.phaseType,
        startWeightKg: startKg,
        goalWeightKg: goalKg,
        targetDurationWeeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
        plannedLiftWeekdays: safeWeekdays,
        plannedLiftDaysPerWeek: Math.min(6, Math.max(2, safeWeekdays.length)),
        sessionCapMinutes: goalSessionCap,
      },
      scaleEntries: [],
      mealLogs: [],
      extraActivities: [],
      hevyWorkouts: [],
    };

    const refWk = getWeekdayKeyFromDateKey(activeDateKey);
    const mondayKey = addDaysToDateKey(activeDateKey, -WEEKDAY_KEYS.indexOf(refWk));
    const liftWkIdx = WEEKDAY_KEYS.findIndex((k) => safeWeekdays.includes(k));
    const restWkIdx = WEEKDAY_KEYS.findIndex((k) => !safeWeekdays.includes(k));

    const liftDateKey = addDaysToDateKey(mondayKey, liftWkIdx >= 0 ? liftWkIdx : 0);
    const liftLedger = computeDailyEnergyLedger({
      state: previewState,
      dateKey: liftDateKey,
      templatesById,
    });

    let restDayKcal: number;
    if (restWkIdx >= 0) {
      const restLedger = computeDailyEnergyLedger({
        state: previewState,
        dateKey: addDaysToDateKey(mondayKey, restWkIdx),
        templatesById,
      });
      restDayKcal = Math.round(restLedger.recommendedIntakeKcal);
    } else {
      restDayKcal = Math.max(
        1200,
        Math.round(
          liftLedger.recommendedIntakeKcal - (liftLedger.plannedLiftPreCreditKcal ?? 0)
        )
      );
    }

    return {
      startKg,
      goalKg,
      months,
      targetDurationWeeks,
      ageYears,
      heightCm,
      safeWeekdays,
      rate,
      wasRateCapped,
      bmrKcal: Math.round(liftLedger.bmrKcal),
      liftDayKcal: Math.round(liftLedger.recommendedIntakeKcal),
      restDayKcal,
      targetProteinG: Math.round(liftLedger.macroTargets.proteinG),
    };
  }, [
    appState,
    goalActivity,
    goalAgeInput,
    goalLiftWeekdays,
    goalMonthsInput,
    goalSessionCap,
    goalSex,
    goalStartInput,
    goalTargetInput,
    resolvedFormHeightCm,
    templatesById,
    activeDateKey,
    unit,
  ]);

  function handleChangeWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === unit) return;
    const curStartKg = parseInputToKg(goalStartInput, unit, 80);
    const curTargetKg = parseInputToKg(goalTargetInput, unit, 70);
    const curCheckInKg = parseInputToKg(
      checkInWeightInput,
      unit,
      ledger.currentWeightKg || 80
    );
    const curHeightCm = resolvedFormHeightCm;

    setGoalStartInput(String(displayWeightNumber(curStartKg, nextUnit)));
    setGoalTargetInput(String(displayWeightNumber(curTargetKg, nextUnit)));
    setCheckInWeightInput(String(displayWeightNumber(curCheckInKg, nextUnit)));
    setGoalHeightInput(String(curHeightCm));
    const fi = cmToFeetInches(curHeightCm);
    setGoalFeetInput(String(fi.feet));
    setGoalInchesInput(String(fi.inches));

    commitState((prev) => ({
      ...prev,
      profile: { ...prev.profile, weightUnit: nextUnit },
    }));
  }

  function handleApplyGoalPreset(preset: GoalPresetOption) {
    const latestHevyKg =
      !appState.phaseConfig.onboardingCompleted && appState.scaleEntries.length > 0
        ? appState.scaleEntries[appState.scaleEntries.length - 1].weightKg
        : undefined;
    const startKg = latestHevyKg ?? preset.startKg;
    const goalKg = presetGoalKgFromStart(startKg, preset.phase);

    setGoalPreset(preset.phase);
    goalPresetRef.current = preset.phase;
    setGoalStartInput(String(displayWeightNumber(startKg, unit)));
    setGoalTargetInput(String(displayWeightNumber(goalKg, unit)));
    setGoalMonthsInput(String(preset.months));
  }

  function handleToggleGoalWeekday(wk: WeekdayKey) {
    setGoalLiftWeekdays((prev) => {
      const exists = prev.includes(wk);
      if (exists && prev.length <= 1) return prev;
      const nextSet = new Set(exists ? prev.filter((d) => d !== wk) : [...prev, wk]);
      return WEEKDAY_KEYS.filter((k) => nextSet.has(k));
    });
  }

  function handleToggleLivePlanWeekday(wk: WeekdayKey) {
    commitState((prev) => {
      const cur = resolvePlannedLiftWeekdays(prev.phaseConfig);
      const exists = cur.includes(wk);
      if (exists && cur.length <= 1) return prev;
      const nextSet = new Set(exists ? cur.filter((d) => d !== wk) : [...cur, wk]);
      const ordered = WEEKDAY_KEYS.filter((k) => nextSet.has(k));
      return {
        ...prev,
        phaseConfig: {
          ...prev.phaseConfig,
          plannedLiftWeekdays: ordered,
          plannedLiftDaysPerWeek: Math.min(6, Math.max(2, ordered.length)),
        },
      };
    });
  }

  function handleToggleOnboardingBowlPreset(presetId: string) {
    setOnboardingBowlPresetIds((prev) =>
      prev.includes(presetId)
        ? prev.filter((id) => id !== presetId)
        : [...prev, presetId]
    );
  }

  function handleAddOnboardingCustomBowl() {
    const name = onboardingBowlName.trim();
    const ml = Math.round(Number.parseFloat(onboardingBowlMl) || 0);
    if (!name || ml < 30 || ml > 4000) {
      showNotice("Enter a bowl name and size (30–4000 ml)");
      return;
    }
    const id = `ut_custom_${Date.now()}`;
    setOnboardingCustomBowls((prev) => [...prev, { id, name, volumeMl: ml }]);
    setOnboardingBowlName("");
    setOnboardingBowlMl("520");
    setShowOnboardingCustomBowl(false);
  }

  function handleCommitGoalPlan(applyStarterPantry = false) {
    const {
      startKg,
      goalKg,
      targetDurationWeeks,
      ageYears,
      heightCm,
      safeWeekdays,
      rate,
    } = onboardingPreview;

    commitState((prev) => {
      let nextBrands = prev.brands;
      let nextRecipes = prev.recipes;
      let nextPacks = prev.profile.activePantryPacks;
      let nextUtensils = prev.utensils;

      if (applyStarterPantry) {
        const nowIso = new Date().toISOString();
        const presetIdSet = new Set(ONBOARDING_BOWL_PRESETS.map((p) => p.id));
        const selectedPresets: HouseholdUtensil[] = ONBOARDING_BOWL_PRESETS.filter(
          (p) => onboardingBowlPresetIds.includes(p.id)
        ).map((p) => ({
          id: p.id,
          householdId: prev.profile.kitchenId,
          name: p.name,
          utensilType: p.utensilType,
          volumeMl: p.volumeMl,
          defaultFillPct: 1,
          calibrationMode: "water_measured",
          visualSummary: "",
          createdAt: nowIso,
        }));
        const addedCustom: HouseholdUtensil[] = onboardingCustomBowls.map((cb) => ({
          id: cb.id,
          householdId: prev.profile.kitchenId,
          name: cb.name,
          utensilType: "bowl",
          volumeMl: cb.volumeMl,
          defaultFillPct: 1,
          calibrationMode: "water_measured",
          visualSummary: "",
          createdAt: nowIso,
        }));

        const retainedUserUtensils = prev.utensils.filter((u) => {
          if (presetIdSet.has(u.id)) return false;
          if (!prev.phaseConfig.onboardingCompleted || starterPantryChoice === "empty") {
            return (
              !u.id.startsWith("ut_") ||
              u.id.startsWith("ut_user_") ||
              u.id.startsWith("ut_custom_")
            );
          }
          return true;
        });

        const utMap = new Map<string, HouseholdUtensil>();
        for (const u of retainedUserUtensils) utMap.set(u.id, u);
        for (const u of selectedPresets) utMap.set(u.id, u);
        for (const u of addedCustom) utMap.set(u.id, u);
        nextUtensils = Array.from(utMap.values());

        if (starterPantryChoice === "empty") {
          const userCustomBrands = prev.brands.filter(
            (b) => b.id.startsWith("custom_") || b.id.startsWith("brand_")
          );
          const userCustomRecipes = prev.recipes.filter(
            (r) => !r.id.startsWith("rec_") || r.id.startsWith("rec_user_")
          );
          nextBrands = prev.phaseConfig.onboardingCompleted ? userCustomBrands : [];
          nextRecipes = prev.phaseConfig.onboardingCompleted ? userCustomRecipes : [];
          nextPacks = [];
        } else {
          const bundle = getPantryPackBundle(
            starterPantryChoice,
            prev.profile.kitchenId
          );
          const validUtensilIds = new Set(nextUtensils.map((u) => u.id));
          const sanitizedPackRecipes = bundle.recipes.map((r) => ({
            ...r,
            defaultUtensilId:
              r.defaultUtensilId && validUtensilIds.has(r.defaultUtensilId)
                ? r.defaultUtensilId
                : undefined,
          }));
          if (!prev.phaseConfig.onboardingCompleted) {
            nextBrands = bundle.brands;
            nextRecipes = sanitizedPackRecipes;
          } else {
            const existingB = new Map(prev.brands.map((b) => [b.id, b]));
            for (const b of bundle.brands) existingB.set(b.id, b);
            const existingR = new Map(prev.recipes.map((r) => [r.id, r]));
            for (const r of sanitizedPackRecipes) existingR.set(r.id, r);
            nextBrands = Array.from(existingB.values());
            nextRecipes = Array.from(existingR.values());
          }
          nextPacks = [starterPantryChoice];
        }
      }

      return {
        ...prev,
        utensils: nextUtensils,
        brands: nextBrands,
        recipes: nextRecipes,
        profile: {
          ...prev.profile,
          ageYears,
          heightCm,
          sex: goalSex,
          dailyActivityLevel: goalActivity,
          baselineWeightKg: startKg,
          activePantryPacks: nextPacks,
        },
        phaseConfig: {
          ...prev.phaseConfig,
          onboardingCompleted: true,
          phaseType: rate.phaseType,
          startWeightKg: startKg,
          goalWeightKg: goalKg,
          targetDurationWeeks,
          targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
          plannedLiftWeekdays: safeWeekdays,
          plannedLiftDaysPerWeek: Math.min(6, Math.max(2, safeWeekdays.length)),
          sessionCapMinutes: goalSessionCap,
          startedAtDateKey: prev.phaseConfig.startedAtDateKey || activeDateKey,
        },
      };
    });
    clearOnboardingDraftStorage();
    setOnboardingCustomBowls([]);
    setShowOnboardingCustomBowl(false);
    setEditedPlanByWeekday({});
    setOnboardingStep(1);
    setShowOnboardingModal(false);
    closeSettingsModal();
    showNotice("Goal plan active");
  }

  async function handleCheckInWeight() {
    const val = Number.parseFloat(checkInWeightInput);
    if (!Number.isFinite(val) || val <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(val) : round2(val);

    commitState((prev) => ({
      ...prev,
      scaleEntries: [
        ...prev.scaleEntries.filter((e) => e.dateKey !== activeDateKey),
        {
          dateKey: activeDateKey,
          weightKg,
          source: "local" as const,
          syncedToHevy: hevyConnected,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    }));

    if (hevyConnected && !isSamplePreviewRef.current) {
      await fetch("/api/hevy/measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateKey: activeDateKey, weightKg }),
      }).catch(() => {});
    }
    showNotice(`Checked in ${displayWeightNumber(weightKg, unit)} ${unit}`);
  }

  function handleMaintainAtCurrentWeight() {
    const w = round2(ledger.currentWeightKg);
    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        baselineWeightKg: w,
      },
      phaseConfig: {
        ...prev.phaseConfig,
        phaseType: "recomp",
        startWeightKg: w,
        goalWeightKg: w,
        targetWeeklyRatePctBW: 0,
        startedAtDateKey: activeDateKey,
      },
    }));
    setEditedPlanByWeekday({});
    showNotice("Switched to Maintain");
  }

  // Live Extra Activity Burn auto-estimate & Burn Edit handlers
  const autoEstimatedActivityKcal = useMemo(() => {
    const mins = Math.max(1, Number.parseFloat(actMinutes) || 30);
    const dist = Number.parseFloat(actDistanceKm);
    return estimateExtraActivityBurn({
      activityType: actType,
      durationMinutes: mins,
      weightKg: ledger.currentWeightKg || 78,
      intensity: actIntensity,
      distanceKm: Number.isFinite(dist) && dist > 0 ? dist : undefined,
    });
  }, [actType, actMinutes, actDistanceKm, actIntensity, ledger.currentWeightKg]);

  function handleAddExtraActivity() {
    const mins = Math.max(1, Number.parseFloat(actMinutes) || 30);
    const dist = Number.parseFloat(actDistanceKm);
    const overrideNum =
      actBurnOverride !== null ? Number.parseFloat(actBurnOverride) : Number.NaN;
    const kcal =
      Number.isFinite(overrideNum) && overrideNum >= 0
        ? Math.round(overrideNum)
        : autoEstimatedActivityKcal;
    const opt = ACTIVITY_OPTIONS.find((o) => o.type === actType);

    const log: ExtraActivityLog = {
      id: `act_${Date.now()}`,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      activityType: actType,
      title: opt?.label ?? "Activity",
      durationMinutes: round1(mins),
      intensity: actIntensity,
      ...(opt?.hasDistance && Number.isFinite(dist) && dist > 0
        ? { distanceKm: round2(dist) }
        : {}),
      caloriesBurned: kcal,
    };

    commitState((prev) => ({
      ...prev,
      extraActivities: [log, ...(prev.extraActivities ?? [])],
    }));
    setActBurnOverride(null);
    setActDistanceKm("");
    setShowActivityComposer(false);
    showNotice(`+${kcal} kcal burned`);
  }

  function handleSaveEditedBurn() {
    if (!editingBurnTarget) return;
    const nextKcal = Math.max(0, Math.round(Number.parseFloat(editingBurnInput) || 0));
    const target = editingBurnTarget;

    if (target.kind === "hevy") {
      commitState((prev) => ({
        ...prev,
        hevyWorkoutBurnOverrides: {
          ...(prev.hevyWorkoutBurnOverrides ?? {}),
          [target.id]: nextKcal,
        },
      }));
    } else {
      commitState((prev) => ({
        ...prev,
        extraActivities: (prev.extraActivities ?? []).map((a) =>
          a.id === target.id ? { ...a, caloriesBurned: nextKcal } : a
        ),
      }));
    }
    setEditingBurnTarget(null);
    showNotice("Updated burn");
  }

  function handleDeleteExtraActivity(id: string) {
    const target = (appState.extraActivities ?? []).find((a) => a.id === id);
    commitState((prev) => ({
      ...prev,
      extraActivities: (prev.extraActivities ?? []).filter((a) => a.id !== id),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, id),
    }));
    if (target) {
      showNotice(`Deleted ${target.title}`, () => {
        commitState((prev) => ({
          ...prev,
          extraActivities: [
            target,
            ...(prev.extraActivities ?? []).filter((a) => a.id !== target.id),
          ],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (x) => x !== target.id
          ),
        }));
      });
    }
  }

  // Meal Photo + Optional Hint Re-estimate (with calibrated user Bowls & Containers)
  async function runPhotoAnalysis(compressedDataUrl: string, hintText: string) {
    setAnalyzingPhoto(true);
    try {
      const payload = {
        userId: appState.profile.userId,
        mealSlot,
        imageBase64: compressedDataUrl,
        imageFileName: "dish.jpg",
        userHint: hintText.trim(),
        utensils: appState.utensils,
        recipes: appState.recipes,
        brands: appState.brands,
        habits: appState.habits,
      };

      if (hevyConnected) {
        const res = await fetch("/api/analyze-meal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const json = (await res.json()) as { items?: MealLogItem[] };
          if (json.items?.length) {
            setDraftItems(
              json.items.map((it) =>
                normalizeMealItemUtensil(it, appState.utensils)
              )
            );
            return;
          }
        }
      }

      const offline = analyzeMealOfflineSmart(payload);
      setDraftItems(
        offline.items.map((it) =>
          normalizeMealItemUtensil(it, appState.utensils)
        )
      );
    } finally {
      setAnalyzingPhoto(false);
    }
  }

  async function handlePhotoSelected(file: File) {
    setDraftItems([]);
    setPhotoHint("");
    setQuickCorrectionText("");
    setMealTimeInput(currentTimeHHMM());
    setLogSheetTab("photo");
    setShowLogSheet(true);
    setAnalyzingPhoto(true);
    try {
      const compressed = await compressMealImage(file);
      setDraftPhotoUrl(compressed);
      await runPhotoAnalysis(compressed, "");
    } finally {
      setAnalyzingPhoto(false);
    }
  }

  function openDraftWithAppendedItem(item: MealLogItem) {
    if (draftItems.length === 0) {
      setMealTimeInput(currentTimeHHMM());
    }
    setDraftItems((prev) => [...prev, item]);
    setFoodQuery("");
    setShowLogSheet(true);
  }

  function handleAppendMacroGapSuggestion(items: MealLogItem[]) {
    if (items.length === 0) return;
    if (draftItems.length === 0) {
      setMealTimeInput(currentTimeHHMM());
    }
    const ts = Date.now();
    const freshItems = items.map((it, idx) =>
      normalizeMealItemUtensil(
        {
          ...it,
          id: `item_${ts}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        },
        appState.utensils
      )
    );
    setDraftItems((prev) => [...prev, ...freshItems]);
  }

  function handlePickInventoryApiItem(inv: GenericFoodInventoryItem) {
    cacheInventoryItems([inv]);
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "reference",
      sourceId: inv.foodRefId ?? inv.id,
      name: inv.brandName ? `${inv.brandName} ${inv.name}` : inv.name,
      unit: inv.defaultUnit,
      confirmedQty: inv.defaultUnit === "g" ? inv.servingGrams : 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: inv.nutrientsPerServing,
    };
    openDraftWithAppendedItem(item);
  }

  function handlePickBrandFood(brand: HouseholdBrand) {
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: brand.productName,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: calculateBrandServing({
        brand,
        quantity: 1,
        unit: "serving",
      }),
    };
    openDraftWithAppendedItem(item);
  }

  function handlePickRecipeFood(recipe: HouseholdRecipe) {
    const linkedBowl = recipe.defaultUtensilId
      ? appState.utensils.find((u) => u.id === recipe.defaultUtensilId)
      : undefined;
    const snap = linkedBowl
      ? calculateRecipeServing({
          recipe,
          quantity: 1,
          unit: "utensil",
          utensil: linkedBowl,
          fillRatio: 1,
        })
      : recipeServingNutrients(recipe, appState.utensils);
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "recipe",
      sourceId: recipe.id,
      name: recipe.name,
      unit: linkedBowl ? "utensil" : "serving",
      ...(linkedBowl ? { utensilId: linkedBowl.id, fillRatio: 1 } : {}),
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    openDraftWithAppendedItem(item);
  }

  function handleAddCompanionToDraft(comp: CompanionSuggestion) {
    if (comp.sourceType === "recipe") {
      const rec = appState.recipes.find((r) => r.id === comp.sourceId);
      if (!rec) return;
      const qty = Math.max(0.25, round2(comp.suggestedQty || 1));
      const item: MealLogItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sourceType: "recipe",
        sourceId: rec.id,
        name: rec.name,
        unit: "serving",
        confirmedQty: qty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateRecipeServing({
          recipe: rec,
          quantity: qty,
          unit: "serving",
        }),
      };
      setDraftItems((prev) => [...prev, item]);
      return;
    }

    const brand = appState.brands.find((b) => b.id === comp.sourceId);
    if (!brand) return;
    const qty = Math.max(0.25, round2(comp.suggestedQty || 1));
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: brand.productName,
      unit: "serving",
      confirmedQty: qty,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: calculateBrandServing({
        brand,
        quantity: qty,
        unit: "serving",
      }),
    };
    setDraftItems((prev) => [...prev, item]);
  }

  function handleApplyQuickCorrection() {
    if (!quickCorrectionText.trim()) return;
    const result = applyFreeFormCorrectionToDraft(
      draftItems,
      quickCorrectionText,
      {
        userId: appState.profile.userId,
        mealSlot,
        utensils: appState.utensils,
        recipes: appState.recipes,
        brands: appState.brands,
        habits: appState.habits,
      }
    );
    setDraftItems(
      result.items.map((it) => normalizeMealItemUtensil(it, appState.utensils))
    );
    setQuickCorrectionText("");
    if (result.summary) {
      showNotice(result.summary);
    }
  }

  function handleSaveDraftMeal() {
    if (!draftItems.length) return;
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      photoDataUrl: draftPhotoUrl,
      items: draftItems,
      totalNutrients: aggregateMealNutrients(draftItems),
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    setDraftItems([]);
    setDraftPhotoUrl(undefined);
    setPhotoHint("");
    setQuickCorrectionText("");
    setShowLogSheet(false);
    showNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  // =========================================================================
  // PREPARED MEAL BUILDER ("Meals We Prepare" — Ingredient Steppers & Prep Import)
  // =========================================================================
  function resetPreparedMealBuilder() {
    setEditingRecipeId(null);
    setPrepName("");
    setPrepMethod("saute");
    setPrepServings("4");
    setPrepUtensilId("");
    setPrepCookedToday(true);
    setPrepIngredients([]);
    setPrepImportText("");
    setIngQuery("");
    setIngQtyInput("100");
    setIngUnit("g");
  }

  function handleEditPreparedMeal(recipe: HouseholdRecipe) {
    setEditingRecipeId(recipe.id);
    setPrepName(recipe.name);
    setPrepMethod(recipe.cookingMethod);
    const servCount =
      recipe.yieldType === "pieces"
        ? recipe.yieldAmount
        : (recipe.yieldUtensilCount ?? 1);
    setPrepServings(String(Math.max(1, Math.round(servCount))));
    setPrepUtensilId(
      recipe.defaultUtensilId &&
        appState.utensils.some((u) => u.id === recipe.defaultUtensilId)
        ? recipe.defaultUtensilId
        : ""
    );
    setPrepCookedToday(isRecipePreparedOnDate(recipe, activeDateKey));
    setPrepIngredients(recipe.ingredients);
    setPrepImportText("");
    setIngQuery("");
  }

  function applyParsedFoodPrepDraft(draft: ParsedFoodPrepDraft) {
    if (!prepName.trim() && draft.name) {
      setPrepName(draft.name);
    }
    setPrepMethod(draft.cookingMethod);
    setPrepServings(String(Math.max(1, Math.round(draft.servings || 4))));
    if (draft.ingredients.length > 0) {
      setPrepIngredients(draft.ingredients);
      showNotice(`Imported ${draft.ingredients.length} ingredients`);
    } else {
      showNotice("Add quantities like '600g chicken, 300g cooked rice'");
    }
  }

  function handleAutoFillPrepFromText() {
    const text = prepImportText.trim();
    if (text.length < 2) {
      showNotice("Type or paste ingredients to auto-fill");
      return;
    }
    const draft = parseFoodPrepTextOffline(text, { brands: appState.brands });
    applyParsedFoodPrepDraft(draft);
  }

  async function handlePrepPhotoSelected(file: File) {
    setParsingPrepPhoto(true);
    try {
      const compressed = await compressMealImage(file, 780);
      const res = await fetch("/api/parse-prep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: compressed,
          textHint: prepImportText.trim(),
          brands: appState.brands,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        draft?: ParsedFoodPrepDraft;
      };
      if (!res.ok || !json.ok || !json.draft) {
        if (prepImportText.trim().length >= 2) {
          applyParsedFoodPrepDraft(
            parseFoodPrepTextOffline(prepImportText.trim(), {
              brands: appState.brands,
            })
          );
          return;
        }
        showNotice(json.error || "Could not parse prep photo — paste ingredients instead");
        return;
      }
      applyParsedFoodPrepDraft(json.draft);
    } catch {
      if (prepImportText.trim().length >= 2) {
        applyParsedFoodPrepDraft(
          parseFoodPrepTextOffline(prepImportText.trim(), {
            brands: appState.brands,
          })
        );
      } else {
        showNotice("Prep scan unavailable — type ingredients above to auto-fill");
      }
    } finally {
      setParsingPrepPhoto(false);
    }
  }

  function handleStepPrepIngredient(idx: number, direction: -1 | 1) {
    setPrepIngredients((prev) =>
      prev.map((ing, i) => {
        if (i !== idx) return ing;
        const isMass = ing.unit === "g" || ing.unit === "ml";
        const delta = isMass ? 25 : 0.5;
        const minQty = isMass ? 10 : 0.25;
        const nextQty = round2(Math.max(minQty, ing.quantity + direction * delta));
        const ratio = ing.quantity > 0 ? nextQty / ing.quantity : 1;
        const nextGrams =
          ing.unit === "g" ? nextQty : Math.max(1, round2(ing.grams * ratio));
        return {
          ...ing,
          quantity: nextQty,
          grams: nextGrams,
        };
      })
    );
  }

  function handleAddIngredientFromApi(inv: GenericFoodInventoryItem) {
    const qty = Math.max(
      0.1,
      Number.parseFloat(ingQtyInput) || (ingUnit === "g" ? 100 : 1)
    );
    const localRef = inv.foodRefId ? findFoodReferenceById(inv.foodRefId) : undefined;
    const grams = resolveIngredientGrams(
      qty,
      ingUnit,
      localRef,
      undefined,
      inv.servingGrams
    );
    const ing: RecipeIngredient = {
      id: `ing_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      ...(inv.foodRefId ? { foodRefId: inv.foodRefId } : {}),
      name: inv.brandName ? `${inv.brandName} ${inv.name}` : inv.name,
      quantity: round2(qty),
      unit: ingUnit,
      grams,
      nutrientsPer100g: inv.nutrientsPer100g,
    };
    setPrepIngredients((prev) => [...prev, ing]);
    setIngQuery("");
  }

  function handleAddIngredientFromBrand(brand: HouseholdBrand) {
    const qty = Math.max(
      0.1,
      Number.parseFloat(ingQtyInput) || (ingUnit === "g" ? brand.servingGrams : 1)
    );
    const grams = resolveIngredientGrams(
      qty,
      ingUnit,
      undefined,
      brand,
      brand.servingGrams
    );
    const ing: RecipeIngredient = {
      id: `ing_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      brandId: brand.id,
      name: brand.productName,
      quantity: round2(qty),
      unit: ingUnit,
      grams,
      nutrientsPer100g: brand.nutrientsPer100g,
    };
    setPrepIngredients((prev) => [...prev, ing]);
    setIngQuery("");
  }

  const livePrepCalc = useMemo(() => {
    const servings = Math.max(1, Number.parseFloat(prepServings) || 4);
    const linkedBowl = prepUtensilId
      ? appState.utensils.find((u) => u.id === prepUtensilId)
      : undefined;
    const yieldType = linkedBowl ? ("volume_ml" as const) : ("pieces" as const);
    const yieldAmount = linkedBowl
      ? round1(servings * linkedBowl.volumeMl)
      : servings;
    const calc = calculateRecipeNutrition({
      ingredients: prepIngredients,
      cookingMethod: prepMethod,
      yieldType,
      yieldAmount,
      brands: appState.brands,
    });
    const perServing = linkedBowl
      ? scaleNutrients(calc.nutrientsPerBaseUnit, linkedBowl.volumeMl / 100)
      : calc.nutrientsPerBaseUnit;
    return {
      servings,
      linkedBowl,
      calc,
      perServing,
    };
  }, [
    prepIngredients,
    prepMethod,
    prepServings,
    prepUtensilId,
    appState.utensils,
    appState.brands,
  ]);

  function savePreparedMealRecord(alsoLogOneServing: boolean) {
    if (!prepName.trim() || prepIngredients.length === 0) return;
    const servings = Math.max(1, round1(Number.parseFloat(prepServings) || 4));
    const linkedBowl = prepUtensilId
      ? appState.utensils.find((u) => u.id === prepUtensilId)
      : undefined;
    const built = buildCalibratedRecipe({
      id: editingRecipeId ?? `rec_user_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: prepName.trim(),
      category: linkedBowl ? "bowl" : "protein_main",
      cookingMethod: prepMethod,
      ingredients: prepIngredients,
      yieldType: linkedBowl ? "volume_ml" : "pieces",
      yieldAmount: linkedBowl
        ? round1(servings * linkedBowl.volumeMl)
        : servings,
      ...(linkedBowl
        ? {
            defaultUtensilId: linkedBowl.id,
            yieldUtensilCount: servings,
          }
        : {}),
      cookedToday: prepCookedToday,
      brands: appState.brands,
      updatedAt: new Date().toISOString(),
    });
    const recipe: HouseholdRecipe = {
      ...built,
      cookedToday: prepCookedToday,
      cookedTodayDate: prepCookedToday ? activeDateKey : undefined,
    };

    if (alsoLogOneServing) {
      const snap = linkedBowl
        ? calculateRecipeServing({
            recipe,
            quantity: 1,
            unit: "utensil",
            utensil: linkedBowl,
            fillRatio: 1,
          })
        : recipeServingNutrients(recipe, appState.utensils);
      const item: MealLogItem = {
        id: `item_${Date.now()}`,
        sourceType: "recipe",
        sourceId: recipe.id,
        name: recipe.name,
        unit: linkedBowl ? "utensil" : "serving",
        ...(linkedBowl ? { utensilId: linkedBowl.id, fillRatio: 1 } : {}),
        confirmedQty: 1,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: snap,
      };
      const meal: MealLog = {
        id: `meal_${Date.now()}`,
        userId: appState.profile.userId,
        dateKey: activeDateKey,
        loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
        mealSlot,
        items: [item],
        totalNutrients: snap,
      };
      commitState((prev) => {
        const exists = prev.recipes.some((r) => r.id === recipe.id);
        return {
          ...prev,
          recipes: exists
            ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r))
            : [recipe, ...prev.recipes],
          mealLogs: [meal, ...prev.mealLogs],
          habits: updateHabitsFromMeal(prev.habits, meal),
        };
      });
      resetPreparedMealBuilder();
      setShowLogPrepForm(false);
      setShowLogSheet(false);
      showNotice(`Saved & logged +${Math.round(snap.calories)} kcal`);
      return;
    }

    commitState((prev) => {
      const exists = prev.recipes.some((r) => r.id === recipe.id);
      return {
        ...prev,
        recipes: exists
          ? prev.recipes.map((r) => (r.id === recipe.id ? recipe : r))
          : [recipe, ...prev.recipes],
      };
    });
    resetPreparedMealBuilder();
    setShowSettingsPrepForm(false);
    setShowLogPrepForm(false);
    showNotice(`Saved ${recipe.name}`);
  }

  function handleToggleRecipeCookedToday(recipeId: string) {
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.map((r) => {
        if (r.id !== recipeId) return r;
        const currentlyPinned = isRecipePreparedOnDate(r, activeDateKey);
        return {
          ...r,
          cookedToday: !currentlyPinned,
          cookedTodayDate: !currentlyPinned ? activeDateKey : undefined,
        };
      }),
    }));
  }

  function handleDeletePreparedMeal(recipeId: string) {
    const target = appState.recipes.find((r) => r.id === recipeId);
    if (editingRecipeId === recipeId) {
      resetPreparedMealBuilder();
      setShowSettingsPrepForm(false);
      setShowLogPrepForm(false);
    }
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.filter((r) => r.id !== recipeId),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, recipeId),
    }));
    if (target) {
      showNotice(`Deleted ${target.name}`, () => {
        commitState((prev) => ({
          ...prev,
          recipes: [
            target,
            ...prev.recipes.filter((r) => r.id !== target.id),
          ],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (id) => id !== target.id
          ),
        }));
      });
    }
  }

  function handleDeletePantryBrand(brandId: string) {
    const target = appState.brands.find((b) => b.id === brandId);
    commitState((prev) => ({
      ...prev,
      brands: prev.brands.filter((b) => b.id !== brandId),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, brandId),
    }));
    if (target) {
      showNotice(`Deleted ${target.productName}`, () => {
        commitState((prev) => ({
          ...prev,
          brands: [target, ...prev.brands.filter((b) => b.id !== target.id)],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (id) => id !== target.id
          ),
        }));
      });
    }
  }

  // =========================================================================
  // CUSTOM BOWLS & CONTAINERS (Presets, Manual ml Form, Bowl Photo, 5s Undo)
  // =========================================================================
  function handleAddSettingsPresetBowl(preset: BowlPresetOption) {
    const alreadyExists = appState.utensils.some((u) => u.id === preset.id);
    if (alreadyExists) return;
    const utensil: HouseholdUtensil = {
      id: preset.id,
      householdId: appState.profile.kitchenId,
      name: preset.name,
      utensilType: preset.utensilType,
      volumeMl: preset.volumeMl,
      defaultFillPct: 1,
      calibrationMode: "water_measured",
      visualSummary: "",
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      utensils: [...prev.utensils, utensil],
      deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
        (id) => id !== utensil.id
      ),
    }));
    showNotice(`Added ${preset.name} (${preset.volumeMl} ml)`);
  }

  function handleAddCustomBowl() {
    const name = bowlNameInput.trim();
    const volumeMl = Math.round(Number.parseFloat(bowlVolumeInput) || 0);
    if (!name || volumeMl < 30 || volumeMl > 4000) {
      showNotice("Enter a name and volume between 30 and 4000 ml");
      return;
    }
    const utensil: HouseholdUtensil = {
      id: `ut_custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name,
      utensilType: bowlTypeInput,
      volumeMl,
      defaultFillPct: 1,
      calibrationMode: bowlCalibrationMode,
      visualSummary: bowlVisualSummary,
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      utensils: [utensil, ...prev.utensils],
    }));
    setBowlNameInput("");
    setBowlVisualSummary("");
    setBowlCalibrationMode("water_measured");
    showNotice(`Saved ${utensil.name} (${utensil.volumeMl} ml)`);
  }

  async function handleBowlPhotoSelected(file: File) {
    setEstimatingBowlPhoto(true);
    try {
      const compressed = await compressMealImage(file, 760);
      const res = await fetch("/api/estimate-bowl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: compressed,
          hintText: bowlNameInput.trim(),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        draft?: EstimatedBowlDraft;
      };
      const draft =
        res.ok && json.ok && json.draft
          ? json.draft
          : estimateBowlVolumeOfflineFromHint(bowlNameInput.trim());
      setBowlNameInput(draft.name);
      setBowlTypeInput(normalizeSelectableBowlType(draft.utensilType));
      setBowlVolumeInput(String(Math.max(30, Math.round(draft.volumeMl))));
      setBowlVisualSummary(draft.visualSummary || "");
      setBowlCalibrationMode("ai_estimated");
      showNotice(`Estimated ${draft.name} (~${Math.round(draft.volumeMl)} ml)`);
    } catch {
      const fallback = estimateBowlVolumeOfflineFromHint(bowlNameInput.trim());
      setBowlNameInput(fallback.name);
      setBowlTypeInput(normalizeSelectableBowlType(fallback.utensilType));
      setBowlVolumeInput(String(Math.max(30, Math.round(fallback.volumeMl))));
      setBowlVisualSummary(fallback.visualSummary || "");
      setBowlCalibrationMode("ai_estimated");
      showNotice(`Estimated ~${Math.round(fallback.volumeMl)} ml — adjust & save`);
    } finally {
      setEstimatingBowlPhoto(false);
    }
  }

  function handleDeleteUtensil(utensilId: string) {
    const target = appState.utensils.find((u) => u.id === utensilId);
    commitState((prev) => ({
      ...prev,
      utensils: prev.utensils.filter((u) => u.id !== utensilId),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, utensilId),
    }));
    if (target) {
      showNotice(`Deleted ${target.name}`, () => {
        commitState((prev) => ({
          ...prev,
          utensils: [target, ...prev.utensils.filter((u) => u.id !== target.id)],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (id) => id !== target.id
          ),
        }));
      });
    }
  }

  // Inline Logged Meal Editing (Slot, Item Standard Units, Item Delete)
  function mutateLoggedMeal(
    mealId: string,
    updater: (meal: MealLog, s: CutBulkAppState) => MealLog | null
  ) {
    commitState((prev) => {
      const nextMeals: MealLog[] = [];
      for (const m of prev.mealLogs) {
        if (m.id !== mealId) {
          nextMeals.push(m);
          continue;
        }
        const updated = updater(m, prev);
        if (updated && updated.items.length > 0) {
          nextMeals.push({
            ...updated,
            totalNutrients: aggregateMealNutrients(updated.items),
          });
        }
      }
      return {
        ...prev,
        mealLogs: nextMeals,
      };
    });
  }

  // End-of-Day "Logged everything?" completeness status
  function handleMarkDayCompleteness(status: "complete" | "incomplete") {
    commitState((prev) => {
      const confirmed = new Set(prev.confirmedLowCalorieDateKeys);
      const incomplete = new Set(prev.incompleteLogDateKeys ?? []);
      if (status === "complete") {
        confirmed.add(activeDateKey);
        incomplete.delete(activeDateKey);
      } else {
        incomplete.add(activeDateKey);
        confirmed.delete(activeDateKey);
      }
      return {
        ...prev,
        confirmedLowCalorieDateKeys: Array.from(confirmed),
        incompleteLogDateKeys: Array.from(incomplete),
      };
    });
  }

  // Atwater 4/4/9 validation, Barcode Lookup & Label Photo OCR for Pantry Foods
  const customAtwater = useMemo(() => {
    const rawKcal = Number.parseFloat(customKcal);
    return validateOrEstimateAtwaterCalories({
      caloriesInput: Number.isFinite(rawKcal) && rawKcal > 0 ? rawKcal : undefined,
      proteinG: Number.parseFloat(customProtein) || 0,
      carbsG: Number.parseFloat(customCarbs) || 0,
      fatG: Number.parseFloat(customFat) || 0,
    });
  }, [customKcal, customProtein, customCarbs, customFat]);

  function applyParsedBrandDraftToForm(d: ParsedBrandDraft, fallbackBarcode?: string) {
    const sg = Math.max(5, round1(d.servingGrams || 100));
    const mult = sg / 100;
    const labelName =
      d.brandName && d.brandName !== "Pantry Brand" && d.brandName !== "Custom Brand"
        ? `${d.brandName} ${d.productName}`.trim()
        : d.productName;
    setCustomBarcode(d.barcode || fallbackBarcode);
    setCustomName(labelName);
    setCustomServingG(String(sg));
    setCustomKcal(String(Math.round(d.nutrientsPer100g.calories * mult)));
    setCustomProtein(String(round1(d.nutrientsPer100g.proteinG * mult)));
    setCustomCarbs(String(round1(d.nutrientsPer100g.carbsG * mult)));
    setCustomFat(String(round1(d.nutrientsPer100g.fatG * mult)));
  }

  async function handleBarcodeLookup(explicitCode?: string) {
    const source = typeof explicitCode === "string" ? explicitCode : barcodeInput;
    const code = source.replace(/[^0-9]/g, "");
    if (typeof explicitCode === "string") {
      setBarcodeInput(code);
    }
    if (code.length < 6) {
      showNotice("Enter a valid UPC/EAN barcode");
      return;
    }
    setLookingUpBarcode(true);
    try {
      const res = await fetch("/api/lookup-barcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ barcode: code }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        draft?: ParsedBrandDraft;
      };
      if (!res.ok || !json.ok || !json.draft) {
        showNotice(json.error || "Barcode not found");
        return;
      }
      applyParsedBrandDraftToForm(json.draft, code);
      showNotice("Loaded nutrition from barcode");
    } catch {
      showNotice("Barcode lookup failed");
    } finally {
      setLookingUpBarcode(false);
    }
  }

  async function handleLabelPhotoSelected(file: File) {
    setParsingLabelPhoto(true);
    try {
      const compressed = await compressMealImage(file, 760);
      const res = await fetch("/api/parse-label", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: compressed }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        draft?: ParsedBrandDraft;
      };
      if (!res.ok || !json.ok || !json.draft) {
        showNotice(json.error || "Use barcode or manual entry");
        return;
      }
      applyParsedBrandDraftToForm(json.draft);
      setQuickSaveToPantry(true);
      showNotice("Parsed nutrition label");
    } catch {
      showNotice("Label scan unavailable — enter macros below");
    } finally {
      setParsingLabelPhoto(false);
    }
  }

  function createCustomBrandRecord(): HouseholdBrand | null {
    const kcal = customAtwater.effectiveCalories;
    if (!customName.trim() || kcal <= 0) return null;
    const servingG = Math.max(5, Number.parseFloat(customServingG) || 100);
    const p = Math.max(0, Number.parseFloat(customProtein) || 0);
    const c = Math.max(0, Number.parseFloat(customCarbs) || 0);
    const f = Math.max(0, Number.parseFloat(customFat) || 0);
    const per100Factor = 100 / servingG;

    return {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Pantry",
      productName: customName.trim(),
      category: "other",
      ...(customBarcode ? { barcode: customBarcode } : {}),
      servingLabel: `${Math.round(servingG)}g`,
      servingGrams: round1(servingG),
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: round2(kcal * per100Factor),
        proteinG: round2(p * per100Factor),
        carbsG: round2(c * per100Factor),
        fatG: round2(f * per100Factor),
      },
      updatedAt: new Date().toISOString(),
    };
  }

  function resetCustomFoodInputs() {
    setCustomBarcode(undefined);
    setBarcodeInput("");
    setCustomName("");
    setCustomServingG("100");
    setCustomKcal("");
    setCustomProtein("");
    setCustomCarbs("");
    setCustomFat("");
  }

  function handleQuickKcalLogOnly() {
    const kcal = customAtwater.effectiveCalories;
    if (!customName.trim() || kcal <= 0) return;
    const p = Math.max(0, Number.parseFloat(customProtein) || 0);
    const c = Math.max(0, Number.parseFloat(customCarbs) || 0);
    const f = Math.max(0, Number.parseFloat(customFat) || 0);
    const snap = {
      ...ZERO_NUTRIENTS,
      calories: round2(kcal),
      proteinG: round2(p),
      carbsG: round2(c),
      fatG: round2(f),
    };
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: `quick_${Date.now()}`,
      name: customName.trim(),
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: true,
      nutrientsSnapshot: snap,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      items: [item],
      totalNutrients: snap,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    resetCustomFoodInputs();
    setShowLogSheet(false);
    showNotice(`+${Math.round(snap.calories)} kcal`);
  }

  function handleSaveCustomFoodAndLog() {
    const brand = createCustomBrandRecord();
    if (!brand) return;
    const snap = calculateBrandServing({
      brand,
      quantity: 1,
      unit: "serving",
    });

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
      userEdited: true,
      nutrientsSnapshot: snap,
    };

    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: buildLoggedAtIso(activeDateKey, mealTimeInput),
      mealSlot,
      items: [item],
      totalNutrients: snap,
    };

    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));

    resetCustomFoodInputs();
    setShowLogSheet(false);
    showNotice(`Saved & logged +${Math.round(snap.calories)} kcal`);
  }

  function handleSaveCustomFoodToPantryOnly() {
    const brand = createCustomBrandRecord();
    if (!brand) return;
    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
    }));
    resetCustomFoodInputs();
    showNotice(`Saved ${brand.productName}`);
  }

  function handleScaleMeal(mealId: string, factor: number) {
    mutateLoggedMeal(mealId, (m, prev) => ({
      ...m,
      items: m.items.map((it) =>
        rescaleMealItem(
          it,
          it.confirmedQty * factor,
          prev.brands,
          prev.recipes,
          prev.utensils,
          inventoryItemsByIdRef.current
        )
      ),
    }));
  }

  function handleDeleteMeal(mealId: string) {
    if (editingMealId === mealId) setEditingMealId(null);
    const target = appState.mealLogs.find((m) => m.id === mealId);
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.filter((m) => m.id !== mealId),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, mealId),
    }));
    if (target) {
      showNotice("Meal deleted", () => {
        commitState((prev) => ({
          ...prev,
          mealLogs: [
            target,
            ...prev.mealLogs.filter((m) => m.id !== target.id),
          ],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (id) => id !== target.id
          ),
        }));
      });
    }
  }

  // Backup, CB1 Transfer Code & Non-Destructive Merge Import (Settings -> Data)
  function handleExportJsonBackup() {
    if (typeof window === "undefined") return;
    const blob = new Blob([JSON.stringify(appState, null, 2)], {
      type: "application/json",
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cutbulk-backup-${activeDateKey}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    showNotice("Exported JSON backup");
  }

  async function handleCopyTransferCode() {
    if (typeof window === "undefined") return;
    try {
      const code = encodeTransferCode(appState);
      if (window.navigator?.clipboard?.writeText) {
        await window.navigator.clipboard.writeText(code);
        showNotice("Copied CB1 transfer code");
      } else {
        setImportDataText(code);
        showNotice("Transfer code ready in text box");
      }
    } catch {
      showNotice("Could not generate transfer code");
    }
  }

  function handleImportBackupPayload(rawPayload: string) {
    try {
      const parsed = decodeBackupOrTransferPayload(rawPayload);
      if (!parsed) {
        showNotice("Invalid backup JSON or CB1 transfer code");
        return;
      }
      const outcome = mergeCutBulkStates(appState, parsed);
      const nextMerged: CutBulkAppState = {
        ...outcome.merged,
      };
      commitState(() => nextMerged);
      syncGoalFormFromState(nextMerged);
      setImportDataText("");
      showNotice(
        `Merged backup (${nextMerged.mealLogs.length} meals, ${nextMerged.recipes.length} prepared)`
      );
    } catch {
      showNotice("Invalid backup JSON or CB1 transfer code");
    }
  }

  // Unified + Food Search Matches: (a) Prepared Meals, (b) Saved Pantry Foods, (c) Generic Food API
  const matchedPreparedRecipes = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    const sorted = [...appState.recipes].sort(
      (a, b) =>
        Number(isRecipePreparedOnDate(b, activeDateKey)) -
        Number(isRecipePreparedOnDate(a, activeDateKey))
    );
    if (!q) return sorted.slice(0, 4);
    return sorted.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 6);
  }, [appState.recipes, foodQuery, activeDateKey]);

  const matchedBrands = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return appState.brands.slice(0, 4);
    return appState.brands
      .filter(
        (b) =>
          b.productName.toLowerCase().includes(q) ||
          b.brandName.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [appState.brands, foodQuery]);

  const matchedIngredientBrands = useMemo(() => {
    const q = ingQuery.trim().toLowerCase();
    if (!q) return [];
    return appState.brands
      .filter(
        (b) =>
          b.productName.toLowerCase().includes(q) ||
          b.brandName.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [appState.brands, ingQuery]);

  // =========================================================================
  // PLAN TAB RESOLUTION (Weekday 7-Day Plan, Hevy Routines & + New Custom)
  // =========================================================================
  const selectedPlanDay = useMemo(
    () =>
      weeklyPlanDays.find((d) => d.weekdayKey === selectedPlanWeekday) ??
      weeklyPlanDays[0],
    [weeklyPlanDays, selectedPlanWeekday]
  );

  const fallbackDayRecommendation = useMemo(
    () =>
      recommendJourneyRoutine({
        state: appState,
        ledger,
        dateKey: selectedPlanDay?.dateKey ?? activeDateKey,
        catalog: exerciseCatalog,
        templatesById,
        exerciseHistoryById,
        dayOffset: selectedPlanDay?.liftSlotIndex ?? 0,
      }),
    [
      appState,
      ledger,
      selectedPlanDay,
      activeDateKey,
      exerciseCatalog,
      templatesById,
      exerciseHistoryById,
    ]
  );

  const activeDayRoutineRec = selectedPlanDay?.routine ?? fallbackDayRecommendation;

  const activeHevyRoutine =
    planSubMode === "hevy" && appState.hevyRoutines.length > 0
      ? appState.hevyRoutines[
          Math.min(selectedHevyIdx, appState.hevyRoutines.length - 1)
        ]
      : undefined;

  const activeRoutineExercises: EditableExerciseRow[] = useMemo(() => {
    if (planSubMode === "custom_new") {
      return customRoutineExercises;
    }
    if (planSubMode === "hevy" && activeHevyRoutine) {
      return hevyRoutineToRows(activeHevyRoutine);
    }
    return (
      editedPlanByWeekday[selectedPlanWeekday] ??
      activeDayRoutineRec.exercises.map((e) => ({
        templateId: e.templateId,
        title: e.title,
        sets: e.sets,
        repStart: e.repStart,
        repEnd: e.repEnd,
        restSeconds: e.restSeconds,
        ...(e.note ? { note: e.note } : {}),
      }))
    );
  }, [
    planSubMode,
    customRoutineExercises,
    activeHevyRoutine,
    editedPlanByWeekday,
    selectedPlanWeekday,
    activeDayRoutineRec.exercises,
  ]);

  const activeSessionTitle =
    planSubMode === "custom_new"
      ? customRoutineTitle.trim() || "Custom Session"
      : planSubMode === "hevy" && activeHevyRoutine
        ? activeHevyRoutine.title.replace(/^\[.*?\]\s*/, "")
        : activeDayRoutineRec.sessionTitle;

  const activeAdaptationTag =
    planSubMode === "custom_new"
      ? "Custom manual routine"
      : planSubMode === "hevy" && activeHevyRoutine
        ? "Your Hevy routine"
        : activeDayRoutineRec.adaptationTag;

  const activeSourceHevyId =
    planSubMode === "custom_new"
      ? undefined
      : planSubMode === "hevy" && activeHevyRoutine
        ? activeHevyRoutine.id
        : activeDayRoutineRec.sourceHevyRoutineId;

  const totalSessionSets = activeRoutineExercises.reduce((sum, e) => sum + e.sets, 0);
  const liveEstimatedMinutes = useMemo(
    () => estimateRoutineDurationMinutes(activeRoutineExercises),
    [activeRoutineExercises]
  );

  const syncedHevyOnlyRoutines = useMemo(
    () => appState.hevyRoutines.filter((r) => !r.id.startsWith("local_")),
    [appState.hevyRoutines]
  );

  const hasValidHevySource = Boolean(
    activeSourceHevyId &&
      !activeSourceHevyId.startsWith("local_") &&
      syncedHevyOnlyRoutines.some((r) => r.id === activeSourceHevyId)
  );

  const needsFreeTierReplace =
    hevyConnected &&
    !hasValidHevySource &&
    ((!appState.profile.isHevyPro && syncedHevyOnlyRoutines.length >= 4) ||
      limitRoutineOptions.length > 0);

  const replaceCandidates = useMemo(
    () =>
      limitRoutineOptions.length > 0
        ? limitRoutineOptions
        : syncedHevyOnlyRoutines.map((r) => ({ id: r.id, title: r.title })),
    [limitRoutineOptions, syncedHevyOnlyRoutines]
  );

  const effectiveReplaceId =
    replaceRoutineId && replaceCandidates.some((c) => c.id === replaceRoutineId)
      ? replaceRoutineId
      : (replaceCandidates[0]?.id ?? "");

  function mutateActiveRoutineExercises(
    fn: (list: EditableExerciseRow[]) => EditableExerciseRow[]
  ) {
    if (planSubMode === "custom_new") {
      setCustomRoutineExercises((prev) => fn(prev));
      return;
    }

    if (planSubMode === "hevy" && activeHevyRoutine) {
      const targetId = activeHevyRoutine.id;
      commitState((prev) => ({
        ...prev,
        hevyRoutines: prev.hevyRoutines.map((r) => {
          if (r.id !== targetId) return r;
          const nextRows = fn(hevyRoutineToRows(r));
          return {
            ...r,
            exercises: nextRows.map((row, idx) => {
              const prevEx = r.exercises.find(
                (pe) => pe.exercise_template_id === row.templateId
              );
              const userNotes = (prevEx?.pinned_notes ?? []).filter(
                (n) => !isManagedPinnedNote(n.content)
              );
              const cbNotes = row.note
                ? [
                    {
                      id: `cb_note_${idx}`,
                      created_at: new Date().toISOString(),
                      content: formatManagedPinnedNote(row.note),
                    },
                  ]
                : [];
              // Preserve existing warmup sets and working-set weight_kg locally
              const prevWarmups = (prevEx?.sets ?? [])
                .filter((s) => s.type === "warmup")
                .map((s, wi) => ({
                  ...s,
                  index: wi,
                  type: "warmup" as const,
                }));
              const prevWorking = (prevEx?.sets ?? []).filter(
                (s) => s.type !== "warmup"
              );
              const workingSets = Array.from({ length: row.sets }, (_, si) => {
                const inheritedWeight =
                  prevWorking[si]?.weight_kg ??
                  prevWorking[prevWorking.length - 1]?.weight_kg ??
                  null;
                return {
                  index: prevWarmups.length + si,
                  type: "normal" as const,
                  weight_kg: inheritedWeight,
                  reps: row.repEnd,
                  rep_range: { start: row.repStart, end: row.repEnd },
                };
              });

              return {
                index: idx,
                title: row.title,
                exercise_template_id: row.templateId,
                rest_seconds: row.restSeconds,
                pinned_notes: [...userNotes, ...cbNotes],
                sets: [...prevWarmups, ...workingSets],
              };
            }),
          };
        }),
      }));
      return;
    }

    setEditedPlanByWeekday((prev) => ({
      ...prev,
      [selectedPlanWeekday]: fn(activeRoutineExercises),
    }));
  }

  function handleSwapExercise(rowIdx: number) {
    const row = activeRoutineExercises[rowIdx];
    if (!row) return;
    const curMuscle = templatesById[row.templateId]?.primary_muscle_group;
    const usedIds = new Set(activeRoutineExercises.map((e) => e.templateId));
    const pick =
      exerciseCatalog.find(
        (t) => t.primary_muscle_group === curMuscle && !usedIds.has(t.id)
      ) ??
      exerciseCatalog.find(
        (t) => t.primary_muscle_group === curMuscle && t.id !== row.templateId
      ) ??
      exerciseCatalog.find((t) => !usedIds.has(t.id));
    if (!pick) return;

    mutateActiveRoutineExercises((list) =>
      list.map((it, i) =>
        i === rowIdx
          ? { ...it, templateId: pick.id, title: pick.title, note: undefined }
          : it
      )
    );
    showNotice(`Swapped to ${pick.title}`);
  }

  function handleSaveLocalDraftRoutine() {
    if (activeRoutineExercises.length === 0) return;
    const localId = activeSourceHevyId ?? `local_rt_${Date.now()}`;
    const newRoutine: HevyRoutine = {
      id: localId,
      title: activeSessionTitle,
      folder_id: null,
      exercises: activeRoutineExercises.map((e, idx) => ({
        index: idx,
        title: e.title,
        exercise_template_id: e.templateId,
        rest_seconds: e.restSeconds,
        pinned_notes: e.note
          ? [
              {
                id: `cb_note_${idx}`,
                created_at: new Date().toISOString(),
                content: formatManagedPinnedNote(e.note),
              },
            ]
          : [],
        sets: Array.from({ length: e.sets }, (_, si) => ({
          index: si,
          type: "normal" as const,
          weight_kg: null,
          reps: e.repEnd,
          rep_range: { start: e.repStart, end: e.repEnd },
        })),
      })),
    };
    commitState((prev) => {
      const exists = prev.hevyRoutines.some((r) => r.id === localId);
      return {
        ...prev,
        hevyRoutines: exists
          ? prev.hevyRoutines.map((r) => (r.id === localId ? newRoutine : r))
          : [newRoutine, ...prev.hevyRoutines],
      };
    });
    setPlanSubMode("hevy");
    setSelectedHevyIdx(0);
    showNotice("Saved local routine draft");
  }

  function buildRoutineConversionPlan(
    title: string,
    rows: EditableExerciseRow[],
    sourceRoutineId: string | undefined,
    changeReason: string
  ): RoutineConversionPlan {
    const estMins =
      estimateRoutineDurationMinutes(rows) ||
      appState.phaseConfig.sessionCapMinutes ||
      60;
    return {
      sourceRoutineId,
      title,
      targetPhase: phase,
      estimatedDurationMinutes: estMins,
      exerciseDiffs: rows.map((e) => ({
        exerciseTemplateId: e.templateId,
        exerciseTitle: e.title,
        primaryMuscle: templatesById[e.templateId]?.primary_muscle_group ?? "other",
        warmupSetsPreserved: 0,
        beforeWorkingSets: e.sets,
        afterWorkingSets: e.sets,
        beforeRepRange: `${e.repStart}-${e.repEnd}`,
        afterRepRange: `${e.repStart}-${e.repEnd}`,
        restSeconds: e.restSeconds,
        coachingNote: e.note ?? "",
        changeReason,
      })),
      hevyWritePayload: {
        routine: {
          title,
          notes: null,
          exercises: rows.map((e) => ({
            exercise_template_id: e.templateId,
            superset_id: null,
            rest_seconds: e.restSeconds,
            pinned_notes: e.note
              ? [
                  {
                    content: formatManagedPinnedNote(e.note),
                  },
                ]
              : [],
            sets: Array.from({ length: e.sets }, () => ({
              type: "normal" as const,
              weight_kg: null,
              reps: e.repEnd,
              rep_range: { start: e.repStart, end: e.repEnd },
            })),
          })),
        },
      },
    };
  }

  async function applyRoutinePlansToHevy(
    plans: RoutineConversionPlan[],
    mode: "create_folder" | "update_in_place",
    explicitReplaceId?: string
  ) {
    setSavingRoutine(true);
    try {
      const reason =
        mode === "update_in_place"
          ? phase === "lean_bulk"
            ? "bulk_conversion"
            : "cut_conversion"
          : "ai_new_split";

      const res = await fetch("/api/hevy/routines/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          folderTitle: `LeanLift · ${phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Plan"}`,
          reason,
          ...(explicitReplaceId ? { replaceRoutineId: explicitReplaceId } : {}),
          plans,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        code?: string;
        error?: string;
        existingRoutines?: Array<{ id: string; title: string }>;
        syncedRoutines?: HevyRoutine[];
        createdSnapshots?: RoutineSnapshotRecord[];
      };
      if (!res.ok || !json.ok) {
        if (
          (res.status === 403 || json.code === "ROUTINE_LIMIT_EXCEEDED_403") &&
          json.existingRoutines?.length
        ) {
          setLimitRoutineOptions(json.existingRoutines);
          setReplaceRoutineId(json.existingRoutines[0].id);
          showNotice("Free 4-routine cap — pick routine to replace");
          return;
        }
        showNotice(json.error || "Hevy sync failed");
        return;
      }
      setLimitRoutineOptions([]);
      commitState((prev) => {
        const synced = json.syncedRoutines ?? [];
        let nextRoutines = prev.hevyRoutines;
        if (mode === "update_in_place" && synced.length > 0) {
          const byId = new Map(synced.map((sr) => [sr.id, sr]));
          const updatedExisting = prev.hevyRoutines.map((r) => byId.get(r.id) ?? r);
          const brandNew = synced.filter(
            (sr) => !prev.hevyRoutines.some((r) => r.id === sr.id)
          );
          nextRoutines = [...brandNew, ...updatedExisting];
        } else if (synced.length > 0) {
          nextRoutines = [...synced, ...prev.hevyRoutines];
        }
        return {
          ...prev,
          hevyRoutines: nextRoutines,
          routineSnapshots: [
            ...(json.createdSnapshots ?? []),
            ...prev.routineSnapshots,
          ],
        };
      });
      if (planSubMode === "custom_new") {
        setPlanSubMode("hevy");
        setSelectedHevyIdx(0);
      }
      showNotice(
        plans.length > 1
          ? `Synced ${plans.length} lift days to Hevy`
          : "Synced routine to Hevy"
      );
    } finally {
      setSavingRoutine(false);
    }
  }

  async function handleSaveRoutineToHevy() {
    if (activeRoutineExercises.length === 0) return;
    if (!hevyConnected) {
      handleSaveLocalDraftRoutine();
      return;
    }

    const chosenSourceId = hasValidHevySource
      ? activeSourceHevyId
      : needsFreeTierReplace && effectiveReplaceId
        ? effectiveReplaceId
        : undefined;
    const plan = buildRoutineConversionPlan(
      activeSessionTitle,
      activeRoutineExercises,
      chosenSourceId,
      activeAdaptationTag
    );
    await applyRoutinePlansToHevy(
      [plan],
      chosenSourceId ? "update_in_place" : "create_folder",
      needsFreeTierReplace && effectiveReplaceId ? effectiveReplaceId : undefined
    );
  }

  async function handleSyncAllPlannedLiftDays() {
    if (!hevyConnected) return;
    const seenTitles = new Set<string>();
    const seenSources = new Set<string>();
    const plans: RoutineConversionPlan[] = [];

    for (const d of weeklyPlanDays) {
      if (!d.isLiftDay || !d.routine) continue;
      const rows: EditableExerciseRow[] =
        editedPlanByWeekday[d.weekdayKey] ??
        d.routine.exercises.map((e) => ({
          templateId: e.templateId,
          title: e.title,
          sets: e.sets,
          repStart: e.repStart,
          repEnd: e.repEnd,
          restSeconds: e.restSeconds,
          ...(e.note ? { note: e.note } : {}),
        }));
      if (rows.length === 0) continue;

      const normTitle = d.routine.sessionTitle.trim().toLowerCase();
      if (seenTitles.has(normTitle)) continue;

      const validSrc =
        d.routine.sourceHevyRoutineId &&
        !d.routine.sourceHevyRoutineId.startsWith("local_") &&
        syncedHevyOnlyRoutines.some((r) => r.id === d.routine!.sourceHevyRoutineId)
          ? d.routine.sourceHevyRoutineId
          : undefined;
      if (validSrc && seenSources.has(validSrc)) continue;

      seenTitles.add(normTitle);
      if (validSrc) seenSources.add(validSrc);

      plans.push(
        buildRoutineConversionPlan(
          d.routine.sessionTitle,
          rows,
          validSrc,
          d.routine.adaptationTag
        )
      );
    }

    if (plans.length === 0) return;
    const allInPlace = plans.every((p) => Boolean(p.sourceRoutineId));
    await applyRoutinePlansToHevy(
      plans,
      allInPlace ? "update_in_place" : "create_folder"
    );
  }

  const offlinePlannedSessionBurnKcal = useMemo(
    () => estimatePlannedLiftBurnKcal(liveEstimatedMinutes, ledger.currentWeightKg),
    [liveEstimatedMinutes, ledger.currentWeightKg]
  );

  const selectedRestDayProteinG = useMemo(() => {
    if (!selectedPlanDay) return Math.round(ledger.macroTargets.proteinG);
    const dayLedger = computeDailyEnergyLedger({
      state: appState,
      dateKey: selectedPlanDay.dateKey,
      templatesById,
    });
    return Math.round(dayLedger.macroTargets.proteinG);
  }, [appState, selectedPlanDay, templatesById, ledger.macroTargets.proteinG]);

  function handleLogOfflineSessionBurn() {
    if (activeRoutineExercises.length === 0) return;
    const burnKcal = offlinePlannedSessionBurnKcal;
    const log: ExtraActivityLog = {
      id: `act_lift_${Date.now()}`,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      activityType: "other",
      title: activeSessionTitle,
      durationMinutes: liveEstimatedMinutes,
      intensity: "moderate",
      caloriesBurned: burnKcal,
    };
    commitState((prev) => ({
      ...prev,
      extraActivities: [log, ...(prev.extraActivities ?? [])],
    }));
    showNotice(`+${burnKcal} kcal session burn`);
  }

  const filteredCatalog = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return exerciseCatalog.slice(0, 20);
    return exerciseCatalog
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.primary_muscle_group.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [exerciseCatalog, exerciseSearch]);

  // Subtle Header Goal & 6-Month Journey Progress Pill (Suppresses % during calibration)
  const headerGoalText = useMemo(() => {
    const startKg =
      appState.phaseConfig.startWeightKg ?? appState.profile.baselineWeightKg ?? 80;
    const goalKg = appState.phaseConfig.goalWeightKg ?? startKg;
    const months = Math.max(
      1,
      Math.round((appState.phaseConfig.targetDurationWeeks ?? 26) / 4.33)
    );
    const curDisp = displayWeightNumber(ledger.currentWeightKg, unit);
    const startDisp = displayWeightNumber(startKg, unit);
    const goalDisp = displayWeightNumber(goalKg, unit);

    if (ledger.goalReached) {
      return `${curDisp} ${unit} · Goal Reached`;
    }
    if (Math.abs(goalKg - startKg) < 0.25) {
      return `${curDisp} ${unit} · Maintain`;
    }
    if (!progressView.isCalibrating && coachInsight.progressPct > 0) {
      return `${curDisp} → ${goalDisp} ${unit} · ${coachInsight.progressPct}%`;
    }
    return `${startDisp} → ${goalDisp} ${unit} · ${months}m`;
  }, [
    appState.phaseConfig.startWeightKg,
    appState.phaseConfig.goalWeightKg,
    appState.phaseConfig.targetDurationWeeks,
    appState.profile.baselineWeightKg,
    ledger.goalReached,
    ledger.currentWeightKg,
    progressView.isCalibrating,
    coachInsight.progressPct,
    unit,
  ]);

  // SVG Geometry for Progress Trend vs Plan Trajectory Chart
  const chartGeometry = useMemo(() => {
    const pts = progressView.chartPoints;
    if (pts.length === 0) return null;

    const allWeights: number[] = [];
    for (const p of pts) {
      allWeights.push(displayWeightNumber(p.plannedWeightKg, unit));
      if (typeof p.trendWeightKg === "number") {
        allWeights.push(displayWeightNumber(p.trendWeightKg, unit));
      }
      if (typeof p.rawWeightKg === "number") {
        allWeights.push(displayWeightNumber(p.rawWeightKg, unit));
      }
    }
    const rawMin = Math.min(...allWeights);
    const rawMax = Math.max(...allWeights);
    const pad = Math.max(0.6, (rawMax - rawMin) * 0.2);
    const minYVal = rawMin - pad;
    const maxYVal = rawMax + pad;
    const spanY = Math.max(1, maxYVal - minYVal);

    const firstDate = pts[0].dateKey;
    const lastDate = pts[pts.length - 1].dateKey;
    const spanDays = Math.max(1, daysBetweenDateKeys(firstDate, lastDate));

    const leftX = 14;
    const rightX = 326;
    const topY = 18;
    const bottomY = 110;

    const toX = (dk: string, idx: number): number => {
      if (pts.length === 1) return (leftX + rightX) / 2;
      const d = daysBetweenDateKeys(firstDate, dk);
      const frac =
        spanDays > 0
          ? Math.max(0, Math.min(1, d / spanDays))
          : idx / (pts.length - 1);
      return round1(leftX + frac * (rightX - leftX));
    };

    const toY = (kg: number): number => {
      const val = displayWeightNumber(kg, unit);
      const frac = (val - minYVal) / spanY;
      return round1(bottomY - frac * (bottomY - topY));
    };

    const planPolyline = pts
      .map((p, i) => `${toX(p.dateKey, i)},${toY(p.plannedWeightKg)}`)
      .join(" ");

    const trendCoords: Array<{ x: number; y: number }> = [];
    const rawDots: Array<{ x: number; y: number; key: string }> = [];

    pts.forEach((p, i) => {
      const x = toX(p.dateKey, i);
      if (typeof p.trendWeightKg === "number") {
        trendCoords.push({ x, y: toY(p.trendWeightKg) });
      }
      if (typeof p.rawWeightKg === "number") {
        rawDots.push({ x, y: toY(p.rawWeightKg), key: p.dateKey });
      }
    });

    return {
      planPolyline,
      trendPolyline: trendCoords.map((c) => `${c.x},${c.y}`).join(" "),
      latestTrendDot: trendCoords[trendCoords.length - 1] ?? null,
      rawDots,
      topLabel: `${round1(rawMax)} ${unit}`,
      bottomLabel: `${round1(rawMin)} ${unit}`,
      startLabel: pts[0].label,
      endLabel: pts[pts.length - 1].label,
      topY,
      bottomY,
      leftX,
      rightX,
    };
  }, [progressView.chartPoints, unit]);

  const activeCalorieBalance =
    balanceWindowDays === 14
      ? progressView.calorieBalance14d
      : progressView.calorieBalance7d;

  const selectedBalancePoint = useMemo(() => {
    const pts = activeCalorieBalance.points;
    if (pts.length === 0) return null;
    if (selectedBalanceDateKey) {
      const explicit = pts.find((p) => p.dateKey === selectedBalanceDateKey);
      if (explicit) return explicit;
    }
    const activePt = pts.find((p) => p.dateKey === activeDateKey);
    if (activePt && activePt.hasFoodLogged) return activePt;
    for (let i = pts.length - 1; i >= 0; i -= 1) {
      if (pts[i].hasFoodLogged) return pts[i];
    }
    return activePt ?? pts[pts.length - 1];
  }, [activeCalorieBalance.points, selectedBalanceDateKey, activeDateKey]);

  const balanceChartGeometry = useMemo(() => {
    const pts = activeCalorieBalance.points;
    if (pts.length === 0) return null;

    const leftX = 14;
    const rightX = 330;
    const plotLeft = 24;
    const plotRight = 328;
    const topY = 16;
    const bottomY = 122;
    const zeroY = 69;
    const halfSpanPx = 53;

    let peakAbs = Math.max(550, Math.abs(activeCalorieBalance.plannedDailyDeltaKcal));
    for (const pt of pts) {
      if (pt.hasFoodLogged && typeof pt.netDeltaKcal === "number") {
        peakAbs = Math.max(peakAbs, Math.abs(pt.netDeltaKcal));
      }
    }
    const scaleMaxKcal = Math.max(600, Math.ceil((peakAbs * 1.15) / 100) * 100);
    const toY = (deltaKcal: number): number => {
      const raw = zeroY - (deltaKcal / scaleMaxKcal) * halfSpanPx;
      return round1(Math.max(topY, Math.min(bottomY, raw)));
    };

    const goalY = toY(activeCalorieBalance.plannedDailyDeltaKcal);
    const colStep = (plotRight - plotLeft) / pts.length;
    const barWidth = pts.length <= 7 ? 20 : 11;

    return {
      leftX,
      rightX,
      topY,
      bottomY,
      zeroY,
      goalY,
      scaleMaxKcal,
      colStep,
      plotLeft,
      barWidth,
    };
  }, [activeCalorieBalance]);

  const needsOnboarding =
    hydrated && !isSamplePreview && !appState.phaseConfig.onboardingCompleted;

  function renderHeightField() {
    if (unit === "lbs") {
      return (
        <div className="cb-field-label">
          <span>Height (ft / in)</span>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            <input
              type="number"
              min={4}
              max={7}
              aria-label="Height feet"
              placeholder="ft"
              className="cb-input"
              value={goalFeetInput}
              onChange={(e) => {
                const f = e.target.value;
                setGoalFeetInput(f);
                setGoalHeightInput(
                  String(
                    feetInchesToCm(
                      Number.parseFloat(f) || 5,
                      Number.parseFloat(goalInchesInput) || 0
                    )
                  )
                );
              }}
            />
            <input
              type="number"
              min={0}
              max={11}
              aria-label="Height inches"
              placeholder="in"
              className="cb-input"
              value={goalInchesInput}
              onChange={(e) => {
                const ins = e.target.value;
                setGoalInchesInput(ins);
                setGoalHeightInput(
                  String(
                    feetInchesToCm(
                      Number.parseFloat(goalFeetInput) || 5,
                      Number.parseFloat(ins) || 0
                    )
                  )
                );
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <label className="cb-field-label">
        <span>Height (cm)</span>
        <input
          type="number"
          min={120}
          max={230}
          className="cb-input"
          value={goalHeightInput}
          onChange={(e) => {
            const cmVal = e.target.value;
            setGoalHeightInput(cmVal);
            const fi = cmToFeetInches(Number.parseFloat(cmVal) || 176);
            setGoalFeetInput(String(fi.feet));
            setGoalInchesInput(String(fi.inches));
          }}
        />
      </label>
    );
  }

  function renderPreparedMealBuilder(allowLogImmediately: boolean) {
    const perServ = livePrepCalc.perServing;
    const batchKcal = Math.round(livePrepCalc.calc.totalBatchNutrients.calories);
    const canSavePrep = Boolean(prepName.trim()) && prepIngredients.length > 0;

    return (
      <div className="cb-subpanel">
        <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.82rem", fontWeight: 700 }}>
            {editingRecipeId ? "Edit Prepared Meal" : "New Prepared Meal"}
          </span>
          <button
            type="button"
            className="cb-tag"
            style={{ padding: "3px 8px", fontSize: "0.72rem" }}
            data-active={prepCookedToday}
            onClick={() => setPrepCookedToday((v) => !v)}
          >
            {prepCookedToday ? "✓ Prepared Today" : "Pin for Today"}
          </button>
        </div>

        {/* Import Food Prep (Photo or Recipe Text) */}
        <div
          style={{
            padding: "8px 9px",
            borderRadius: 8,
            background: "var(--bg-card)",
            border: "1px solid var(--border-line)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <span style={{ fontSize: "0.73rem", fontWeight: 700, color: "var(--text-secondary)" }}>
            Import Food Prep (Photo or Recipe Text)
          </span>
          <input
            type="text"
            className="cb-input"
            placeholder="e.g. 600g chicken breast, 300g cooked rice, 1 tbsp olive oil, makes 3 bowls"
            value={prepImportText}
            onChange={(e) => setPrepImportText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAutoFillPrepFromText();
              }
            }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button
              type="button"
              className="cb-action-btn"
              disabled={prepImportText.trim().length < 2}
              onClick={handleAutoFillPrepFromText}
            >
              Auto-Fill
            </button>
            <button
              type="button"
              className="cb-action-btn"
              disabled={parsingPrepPhoto}
              onClick={() => prepPhotoInputRef.current?.click()}
            >
              <IconCamera size={13} />
              <span>{parsingPrepPhoto ? "Scanning..." : "Prep Photo"}</span>
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 6 }}>
          <label className="cb-field-label">
            <span>Meal Name</span>
            <input
              type="text"
              className="cb-input"
              placeholder="e.g. Turkey Chili"
              value={prepName}
              onChange={(e) => setPrepName(e.target.value)}
            />
          </label>
          <label className="cb-field-label">
            <span>Cooking Method</span>
            <select
              className="cb-select"
              value={prepMethod}
              onChange={(e) => setPrepMethod(e.target.value as CookingMethod)}
            >
              {COOKING_METHOD_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "0.75fr 1.45fr", gap: 6 }}>
          <label className="cb-field-label">
            <span>Servings</span>
            <input
              type="number"
              min={1}
              step="1"
              className="cb-input"
              value={prepServings}
              onChange={(e) => setPrepServings(e.target.value)}
            />
          </label>
          <label className="cb-field-label">
            <span>Serving Container</span>
            <select
              className="cb-select"
              aria-label="Serving Container"
              value={prepUtensilId}
              onChange={(e) => setPrepUtensilId(e.target.value)}
            >
              <option value="">Standard Servings</option>
              {appState.utensils.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({Math.round(u.volumeMl)}ml)
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Ingredient Search via /api/food-search + Pantry */}
        <div style={{ display: "grid", gridTemplateColumns: "1.5fr 0.65fr 0.8fr", gap: 6 }}>
          <label className="cb-field-label">
            <span>Ingredient Search</span>
            <input
              type="text"
              className="cb-input"
              placeholder="USDA / OpenFoodFacts..."
              value={ingQuery}
              onChange={(e) => setIngQuery(e.target.value)}
            />
          </label>
          <label className="cb-field-label">
            <span>Qty</span>
            <input
              type="number"
              min={0.1}
              step="any"
              className="cb-input"
              value={ingQtyInput}
              onChange={(e) => setIngQtyInput(e.target.value)}
            />
          </label>
          <label className="cb-field-label">
            <span>Unit</span>
            <select
              className="cb-select"
              value={ingUnit}
              onChange={(e) => {
                const nextU = e.target.value as IngredientUnit;
                setIngUnit(nextU);
                setIngQtyInput(nextU === "g" ? "100" : "1");
              }}
            >
              {INGREDIENT_UNIT_OPTIONS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {searchingIngApi && ingApiResults.length === 0 && (
          <div className="cb-muted">Searching food inventory...</div>
        )}

        {(ingQuery.trim().length > 0 || prepIngredients.length === 0) && (
          <div
            style={{
              maxHeight: 132,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {matchedIngredientBrands.map((b) => (
              <button
                key={b.id}
                type="button"
                className="cb-action-btn"
                style={{ justifyContent: "space-between" }}
                onClick={() => handleAddIngredientFromBrand(b)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  + {b.productName}
                </span>
                <span className="cb-muted">Pantry</span>
              </button>
            ))}
            {ingApiResults.map((inv) => (
              <button
                key={inv.id}
                type="button"
                className="cb-action-btn"
                style={{ justifyContent: "space-between" }}
                onClick={() => handleAddIngredientFromApi(inv)}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  + {inv.brandName ? `${inv.brandName} ` : ""}
                  {inv.name}
                </span>
                <span className="cb-muted">
                  {inv.sourceBadge} · {Math.round(inv.nutrientsPer100g.calories)}/100g
                </span>
              </button>
            ))}
          </div>
        )}

        {prepIngredients.length > 0 && (
          <div className="cb-list">
            {prepIngredients.map((ing, idx) => {
              const ingKcal = Math.round(
                ((ing.nutrientsPer100g?.calories ?? 0) * ing.grams) / 100
              );
              return (
                <div
                  key={ing.id}
                  className="cb-row-between"
                  style={{ padding: "5px 0", fontSize: "0.78rem", flexWrap: "wrap" }}
                >
                  <span style={{ minWidth: 0, flex: "1 1 130px" }}>
                    {ing.name} · {ing.quantity} {ing.unit} ({Math.round(ing.grams)}g)
                  </span>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: "auto" }}>
                    <span className="cb-muted" style={{ marginRight: 2 }}>
                      {ingKcal} kcal
                    </span>
                    <button
                      type="button"
                      className="cb-step-btn"
                      style={{ width: 28, height: 28 }}
                      aria-label="Decrease ingredient"
                      onClick={() => handleStepPrepIngredient(idx, -1)}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      className="cb-step-btn"
                      style={{ width: 28, height: 28 }}
                      aria-label="Increase ingredient"
                      onClick={() => handleStepPrepIngredient(idx, 1)}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="cb-step-btn"
                      style={{ width: 28, height: 28 }}
                      aria-label="Remove ingredient"
                      onClick={() =>
                        setPrepIngredients((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div
          style={{
            padding: "7px 9px",
            borderRadius: 7,
            background: "var(--bg-card)",
            border: "1px solid var(--border-line)",
            fontSize: "0.76rem",
            fontWeight: 600,
          }}
        >
          Per{" "}
          {livePrepCalc.linkedBowl
            ? `bowl (${livePrepCalc.linkedBowl.name} · ${Math.round(livePrepCalc.linkedBowl.volumeMl)}ml, 1 of ${Math.round(livePrepCalc.servings)})`
            : `serving (1 of ${Math.round(livePrepCalc.servings)})`}
          : {Math.round(perServ.calories)} kcal · {Math.round(perServ.proteinG)}g P ·{" "}
          {Math.round(perServ.carbsG)}g C · {Math.round(perServ.fatG)}g F
          <span className="cb-muted"> (Batch {batchKcal} kcal)</span>
        </div>

        {!canSavePrep && (
          <div className="cb-muted">
            Add a meal name and at least 1 ingredient to save.
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {allowLogImmediately ? (
            <>
              <button
                type="button"
                className="cb-cta-block"
                style={{ flex: 1 }}
                disabled={!canSavePrep}
                onClick={() => savePreparedMealRecord(true)}
              >
                Save & Log 1 Serving
              </button>
              <button
                type="button"
                className="cb-action-btn"
                disabled={!canSavePrep}
                onClick={() => savePreparedMealRecord(false)}
              >
                Save Only
              </button>
            </>
          ) : (
            <button
              type="button"
              className="cb-cta-block"
              style={{ flex: 1 }}
              disabled={!canSavePrep}
              onClick={() => savePreparedMealRecord(false)}
            >
              Save Prepared Meal
            </button>
          )}
          <button
            type="button"
            className="cb-action-btn"
            onClick={() => {
              resetPreparedMealBuilder();
              setShowSettingsPrepForm(false);
              setShowLogPrepForm(false);
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const syncedTimeHHMM = formatSyncTimeHHMM(appState.lastHevySyncAt);
  const connectedHevyStatusLabel = hevyConnected
    ? `Connected @${appState.profile.hevyUsername || "hevy"}${syncedTimeHHMM ? ` · synced ${syncedTimeHHMM}` : ""}`
    : "Connect Hevy (Optional)";

  function renderToastBanner(aboveFab: boolean) {
    if (!toast) return null;
    return (
      <div
        className="cb-toast"
        role="status"
        aria-live="polite"
        data-above-fab={aboveFab}
      >
        <span>{toast.message}</span>
        {toast.onUndo && (
          <button
            type="button"
            className="cb-toast-undo"
            onClick={() => {
              const fn = toast.onUndo;
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              setToast(null);
              fn?.();
            }}
          >
            Undo
          </button>
        )}
      </div>
    );
  }

  // Guided 3-Step Onboarding Wizard (1 · Goal -> 2 · Training -> 3 · Foods)
  function renderGoalOnboardingCard(isModal: boolean) {
    return (
      <section
        className={isModal ? "" : "cb-card"}
        style={{ display: "flex", flexDirection: "column", gap: 12 }}
      >
        <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
          <div>
            <h2 className="cb-section-title" style={{ fontSize: "1rem" }}>
              Setup Your Plan
            </h2>
            <div className="cb-muted">3 quick steps · editable anytime in ⚙️</div>
          </div>

          <div style={{ display: "inline-flex", gap: 4 }}>
            {(["kg", "lbs"] as const).map((u) => (
              <button
                key={u}
                type="button"
                className="cb-tag"
                data-active={unit === u}
                onClick={() => handleChangeWeightUnit(u)}
              >
                {u.toUpperCase()}
              </button>
            ))}
            {isModal && (
              <button
                type="button"
                className="cb-icon-btn"
                aria-label="Close"
                onClick={() => setShowOnboardingModal(false)}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Tappable 3-Step Pill Header */}
        <div className="cb-seg-tabs" role="tablist" aria-label="Onboarding steps">
          {(
            [
              [1, "1 · Goal"],
              [2, "2 · Training"],
              [3, "3 · Foods"],
            ] as const
          ).map(([st, label]) => (
            <button
              key={st}
              type="button"
              className="cb-seg-btn"
              data-active={onboardingStep === st}
              onClick={() => setOnboardingStep(st)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* STEP 1: GOAL, BMR & DAILY ACTIVITY */}
        {onboardingStep === 1 && (
          <>
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 9,
                border: "1px solid var(--border-line)",
                background: "var(--bg-subtle)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "0.81rem", fontWeight: 700 }}>
                  {connectedHevyStatusLabel}
                </div>
                <div className="cb-muted">
                  {hevyConnected
                    ? appState.scaleEntries.length > 0
                      ? `Imported ${displayWeightNumber(appState.scaleEntries[appState.scaleEntries.length - 1].weightKg, unit)} ${unit} & ${appState.hevyRoutines.length} routines`
                      : "Workouts & routines synced"
                    : "Import weight, workouts & routines"}
                </div>
              </div>
              {hevyConnected ? (
                <button
                  type="button"
                  className="cb-action-btn"
                  disabled={hevySyncing}
                  onClick={() => void handleHevySync()}
                >
                  <IconSync size={13} />
                  <span>{hevySyncing ? "Syncing..." : "Sync"}</span>
                </button>
              ) : (
                <a
                  href="/api/hevy/oauth/start"
                  className="cb-action-btn"
                  data-hevy="true"
                  onClick={persistOnboardingDraftNow}
                >
                  Connect Hevy
                </a>
              )}
            </div>

            <div className="cb-preset-list">
              {GOAL_PRESETS.map((p) => (
                <button
                  key={p.phase}
                  type="button"
                  className="cb-preset-card"
                  data-active={goalPreset === p.phase}
                  onClick={() => handleApplyGoalPreset(p)}
                >
                  <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                    {unit === "lbs" ? p.titleLbs : p.titleKg}
                  </span>
                  <span className="cb-muted">
                    {unit === "lbs" ? p.subtitleLbs : p.subtitleKg}
                  </span>
                </button>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
              <label className="cb-field-label">
                <span>Current ({unit})</span>
                <input
                  type="number"
                  step="0.1"
                  className="cb-input"
                  value={goalStartInput}
                  onChange={(e) => setGoalStartInput(e.target.value)}
                />
              </label>
              <label className="cb-field-label">
                <span>Goal ({unit})</span>
                <input
                  type="number"
                  step="0.1"
                  className="cb-input"
                  value={goalTargetInput}
                  onChange={(e) => setGoalTargetInput(e.target.value)}
                />
              </label>
              <label className="cb-field-label">
                <span>Months</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  className="cb-input"
                  value={goalMonthsInput}
                  onChange={(e) => setGoalMonthsInput(e.target.value)}
                />
              </label>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  unit === "lbs" ? "0.85fr 1.3fr 0.95fr" : "repeat(3, 1fr)",
                gap: 8,
              }}
            >
              <label className="cb-field-label">
                <span>Age</span>
                <input
                  type="number"
                  min={18}
                  max={100}
                  className="cb-input"
                  value={goalAgeInput}
                  onChange={(e) => setGoalAgeInput(e.target.value)}
                />
              </label>
              {renderHeightField()}
              <label className="cb-field-label">
                <span>Sex</span>
                <select
                  className="cb-select"
                  value={goalSex}
                  onChange={(e) => setGoalSex(e.target.value as BiologicalSex)}
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="unspecified">Other</option>
                </select>
              </label>
            </div>

            {/* Daily Activity Baseline Selector */}
            <div className="cb-field-label">
              <span>Daily Activity (Non-Workout)</span>
              <div className="cb-seg-4">
                {DAILY_ACTIVITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="cb-seg-btn"
                    style={{ fontSize: "0.73rem", padding: "6px 4px" }}
                    data-active={goalActivity === opt.value}
                    onClick={() => setGoalActivity(opt.value)}
                  >
                    {opt.shortLabel}
                  </button>
                ))}
              </div>
            </div>

            {/* Pace Safety Summary */}
            <div
              style={{
                padding: "7px 10px",
                borderRadius: 8,
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-line)",
                fontSize: "0.75rem",
                fontWeight: 600,
              }}
            >
              Pace: {formatWeeklyRate(onboardingPreview.rate.weeklyDeltaKg, unit)} (
              {Math.abs(onboardingPreview.rate.targetWeeklyRatePctBW).toFixed(2)}% BW/wk ·{" "}
              {onboardingPreview.wasRateCapped
                ? "capped for muscle retention"
                : "muscle-safe pace"}
              )
            </div>

            <button
              type="button"
              className="cb-cta-block"
              onClick={() => setOnboardingStep(2)}
            >
              Next: Training →
            </button>

            {!isModal && (
              <button
                type="button"
                className="cb-action-btn"
                style={{ width: "100%", padding: "10px 14px" }}
                data-testid="btn-sample-preview"
                onClick={handleStartSamplePreview}
              >
                Preview 14-Day Sample Cut
              </button>
            )}
          </>
        )}

        {/* STEP 2: TRAINING SCHEDULE & LIVE FUEL TARGETS */}
        {onboardingStep === 2 && (
          <>
            <div className="cb-field-label">
              <span>Lift Days ({goalLiftWeekdays.length} days/wk)</span>
              <div className="cb-weekday-pills">
                {WEEKDAY_KEYS.map((wk) => (
                  <button
                    key={wk}
                    type="button"
                    className="cb-weekday-pill"
                    aria-label={WEEKDAY_SHORT_LABELS[wk]}
                    data-active={goalLiftWeekdays.includes(wk)}
                    onClick={() => handleToggleGoalWeekday(wk)}
                  >
                    {WEEKDAY_SINGLE_LETTERS[wk]}
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-field-label">
              <span>Session Cap</span>
              <div className="cb-seg-tabs">
                {([45, 60, 75] as const).map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    className="cb-seg-btn"
                    data-active={goalSessionCap === cap}
                    onClick={() => setGoalSessionCap(cap)}
                  >
                    {cap} min
                  </button>
                ))}
              </div>
            </div>

            {/* Live Calculated Plan Preview Box */}
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 9,
                background: "var(--bg-subtle)",
                border: "1px solid var(--border-line)",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
              }}
            >
              <div>
                <div className="cb-muted">Est. BMR</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                  {onboardingPreview.bmrKcal.toLocaleString()} kcal
                </div>
              </div>
              <div>
                <div className="cb-muted">Target Protein</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                  {onboardingPreview.targetProteinG}g / day
                </div>
              </div>
              <div>
                <div className="cb-muted">Lift Day Target</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                  {onboardingPreview.liftDayKcal.toLocaleString()} kcal
                </div>
              </div>
              <div>
                <div className="cb-muted">Rest Day Target</div>
                <div style={{ fontSize: "0.9rem", fontWeight: 700 }}>
                  {onboardingPreview.restDayKcal.toLocaleString()} kcal
                </div>
              </div>
            </div>

            <div className="cb-muted">
              {hevyConnected
                ? `✓ ${connectedHevyStatusLabel} (${appState.hevyRoutines.length} routines)`
                : "Connect Hevy anytime, or build routines in Plan."}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 8 }}>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setOnboardingStep(1)}
              >
                ← Back
              </button>
              <button
                type="button"
                className="cb-cta-block"
                onClick={() => setOnboardingStep(3)}
              >
                Next: Foods →
              </button>
            </div>
          </>
        )}

        {/* STEP 3: STARTER PANTRY & HOW LOGGING WORKS */}
        {onboardingStep === 3 && (
          <>
            <div className="cb-field-label">
              <span>Starter Pantry & Prepared Meals</span>
              <div className="cb-preset-list">
                {STARTER_PANTRY_CARDS.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className="cb-preset-card"
                    style={{ flexDirection: "column", alignItems: "flex-start", gap: 2 }}
                    data-active={starterPantryChoice === card.id}
                    onClick={() => setStarterPantryChoice(card.id)}
                  >
                    <span style={{ fontSize: "0.83rem", fontWeight: 700 }}>
                      {card.label}
                    </span>
                    <span className="cb-muted">{card.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-field-label">
              <span>My Bowls & Containers (Optional)</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {ONBOARDING_BOWL_PRESETS.map((preset) => {
                  const active = onboardingBowlPresetIds.includes(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className="cb-tag"
                      style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                      data-active={active}
                      onClick={() => handleToggleOnboardingBowlPreset(preset.id)}
                    >
                      {active ? "✓ " : ""}
                      {preset.chipLabel}
                    </button>
                  );
                })}
                {onboardingCustomBowls.map((cb) => (
                  <button
                    key={cb.id}
                    type="button"
                    className="cb-tag"
                    style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                    data-active="true"
                    title="Tap to remove"
                    onClick={() =>
                      setOnboardingCustomBowls((prev) =>
                        prev.filter((x) => x.id !== cb.id)
                      )
                    }
                  >
                    ✓ {cb.name} · {cb.volumeMl}ml ✕
                  </button>
                ))}
                <button
                  type="button"
                  className="cb-tag"
                  style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                  data-active={showOnboardingCustomBowl}
                  onClick={() => setShowOnboardingCustomBowl((v) => !v)}
                >
                  + Custom Bowl (ml)
                </button>
              </div>

              {showOnboardingCustomBowl && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 0.85fr auto",
                    gap: 6,
                    marginTop: 4,
                  }}
                >
                  <input
                    type="text"
                    className="cb-input"
                    placeholder="Bowl name (e.g. Soup Bowl)"
                    value={onboardingBowlName}
                    onChange={(e) => setOnboardingBowlName(e.target.value)}
                  />
                  <input
                    type="number"
                    min={30}
                    max={4000}
                    className="cb-input"
                    placeholder="ml (e.g. 520)"
                    value={onboardingBowlMl}
                    onChange={(e) => setOnboardingBowlMl(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={handleAddOnboardingCustomBowl}
                  >
                    Add
                  </button>
                </div>
              )}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              <span className="cb-badge-rect">USDA & OpenFoodFacts API</span>
              <span className="cb-badge-rect">Prepared Meals (Servings)</span>
              <span className="cb-badge-rect">Photo & Quick Text</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 8 }}>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setOnboardingStep(2)}
              >
                ← Back
              </button>
              <button
                type="button"
                className="cb-cta-block"
                onClick={() => handleCommitGoalPlan(true)}
              >
                Start Plan
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  // Wait silently for 3ms IndexedDB check to avoid onboarding flash
  if (!hydrated) {
    return (
      <div className="cb-app">
        <header className="cb-header">
          <div className="cb-brand">
            <span className="cb-mark">LL</span>
            <span>LeanLift</span>
          </div>
        </header>
      </div>
    );
  }

  // First-Run Goal Onboarding View
  if (needsOnboarding) {
    return (
      <div className="cb-app">
        {renderToastBanner(false)}
        <header className="cb-header">
          <div className="cb-brand">
            <span className="cb-mark">LL</span>
            <span>LeanLift</span>
          </div>
          <button
            type="button"
            className="cb-icon-btn"
            aria-label="Toggle theme"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          >
            {theme === "light" ? <IconMoon size={16} /> : <IconSun size={16} />}
          </button>
        </header>
        {renderGoalOnboardingCard(false)}
      </div>
    );
  }

  const consumedKcal = Math.round(ledger.consumedKcal || consumed.calories);
  const targetKcal = Math.round(ledger.recommendedIntakeKcal);
  const remainingKcal = targetKcal - consumedKcal;
  const dateLabel = formatDateOffsetLabel(selectedDateOffset, activeDateKey);
  const kcalPlaceholder = customAtwater.atwaterKcal > 0
    ? `~${customAtwater.atwaterKcal}`
    : "e.g. 240";

  const displayBurnTotal = Math.round(ledger.displayBurnKcal);
  const baseBurnRounded = Math.round(ledger.restingDailyBurnKcal);
  const liftBurnRounded = Math.round(ledger.effectiveLiftBurnKcal);
  const cardioBurnRounded = Math.round(ledger.extraActivityBurnKcal);
  const goalDeltaRounded = Math.round(ledger.goalDailyDeltaKcal);
  const bmrFloorActive =
    Math.abs(displayBurnTotal + goalDeltaRounded - targetKcal) > 3;

  const burnParts: string[] = [`Base ${baseBurnRounded.toLocaleString()}`];
  if (liftBurnRounded > 0) {
    burnParts.push(
      `Lift ${liftBurnRounded.toLocaleString()}${ledger.isLiftBurnPlanned ? " planned" : ""}`
    );
  } else if (!ledger.isPlannedLiftDay && cardioBurnRounded === 0) {
    burnParts.push("Rest day");
  }
  if (cardioBurnRounded > 0) {
    burnParts.push(`Cardio ${cardioBurnRounded.toLocaleString()}`);
  }
  const goalDeltaClause =
    goalDeltaRounded < 0
      ? `− Cut ${Math.abs(goalDeltaRounded).toLocaleString()}`
      : goalDeltaRounded > 0
        ? `+ Bulk ${goalDeltaRounded.toLocaleString()}`
        : "· Maintain";
  const reconcilingEquationText = `Target ${targetKcal.toLocaleString()} = Burn ${displayBurnTotal.toLocaleString()} (${burnParts.join(" + ")}) ${goalDeltaClause}${bmrFloorActive ? " · BMR floor" : ""}`;

  const isDayConfirmedComplete =
    appState.confirmedLowCalorieDateKeys.includes(activeDateKey);
  const isDayMarkedIncomplete = (appState.incompleteLogDateKeys ?? []).includes(
    activeDateKey
  );

  const livePlannedWeekdays = resolvePlannedLiftWeekdays(appState.phaseConfig);
  const liveSessionCap = normalizeSessionCap(appState.phaseConfig.sessionCapMinutes);

  const paceAbsDisp = displayWeightNumber(Math.abs(progressView.paceDeltaKg), unit);
  const paceBadgeLabel = progressView.isCalibrating
    ? `Calibrating · Day ${progressView.calibrationDayNumber}/7`
    : Math.abs(progressView.paceDeltaKg) <= 0.25
      ? "On pace"
      : progressView.paceDeltaKg > 0
        ? `+${paceAbsDisp} ${unit}`
        : `−${paceAbsDisp} ${unit}`;

  const weeklyPaceReadout =
    progressView.actualWeeklyRateKg !== null
      ? `Actual ${formatWeeklyRate(progressView.actualWeeklyRateKg, unit)} vs ${formatWeeklyRate(progressView.plannedWeeklyRateKg, unit)} planned`
      : `Planned pace: ${formatWeeklyRate(progressView.plannedWeeklyRateKg, unit)}`;

  // Day-1 Getting Started (X/4) Setup Bar Status (Step 3 only ticks on real user food/meal actions)
  const setupGoalDone = Boolean(appState.phaseConfig.onboardingCompleted);
  const setupPlanDone = hevyConnected || appState.hevyRoutines.length > 0;
  const setupFoodsDone = hasUserStockedFoodOrMeal(
    appState.recipes,
    appState.brands,
    activeDateKey,
    appState.utensils
  );
  const setupFirstMealDone = appState.mealLogs.length > 0;
  const setupDoneCount = [
    setupGoalDone,
    setupPlanDone,
    setupFoodsDone,
    setupFirstMealDone,
  ].filter(Boolean).length;
  const nextSetupStepLabel = !setupGoalDone
    ? "Calibrate goal"
    : !setupPlanDone
      ? "Review weekly plan"
      : !setupFoodsDone
        ? "Stock a meal or food"
        : "Log first meal";
  const showSetupChecklist =
    !appState.phaseConfig.setupChecklistDismissed && setupDoneCount < 4;

  const anySheetOpen =
    showLogSheet ||
    showSettings ||
    showGuideModal ||
    showOnboardingModal ||
    showCalcSheet ||
    showActivityComposer ||
    Boolean(shareCardWorkoutId) ||
    showBarcodeScanner;
  const showStickyLogFab = activeTab === "today" && !anySheetOpen;
  const draftTotalKcal = Math.round(aggregateMealNutrients(draftItems).calories);
  const sendsToHevyDestination = hasValidHevySource
    ? "updates existing"
    : needsFreeTierReplace && effectiveReplaceId
      ? "replaces selected routine"
      : "creates new";

  return (
    <div className="cb-app" data-has-fab={activeTab === "today"}>
      {renderToastBanner(showStickyLogFab)}

      {/* Hidden File Inputs (Dish Photo, Label OCR, Food Prep Photo, Bowl Photo) */}
      <input
        ref={photoInputRef}
        id="cb-dish-photo-input"
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePhotoSelected(f);
          e.target.value = "";
        }}
      />
      <input
        ref={labelPhotoInputRef}
        id="cb-label-photo-input"
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleLabelPhotoSelected(f);
          e.target.value = "";
        }}
      />
      <input
        ref={prepPhotoInputRef}
        id="cb-prep-photo-input"
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePrepPhotoSelected(f);
          e.target.value = "";
        }}
      />
      <input
        ref={bowlPhotoInputRef}
        id="cb-bowl-photo-input"
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleBowlPhotoSelected(f);
          e.target.value = "";
        }}
      />

      {/* Minimal Top Header: [LL] LeanLift + Goal Pill | ? Quick Guide + ⚙️ Settings */}
      <header className="cb-header">
        <div className="cb-brand-group">
          <div className="cb-brand">
            <span className="cb-mark">LL</span>
            <span>LeanLift</span>
          </div>
          <button
            type="button"
            className="cb-goal-pill"
            title="Check in weight or edit goal"
            onClick={() => {
              syncGoalFormFromState(appState, ledger.currentWeightKg);
              setSettingsTab("goal");
              setShowSettings(true);
            }}
          >
            <span>{headerGoalText}</span>
          </button>
        </div>

        <div className="cb-header-actions">
          <button
            type="button"
            className="cb-icon-btn"
            aria-label="Quick Guide"
            title="Quick Guide"
            onClick={() => setShowGuideModal(true)}
          >
            <IconHelp size={16} />
          </button>
          <button
            type="button"
            className="cb-icon-btn"
            style={{ position: "relative" }}
            aria-label="Settings"
            onClick={() => {
              syncGoalFormFromState(appState, ledger.currentWeightKg);
              setShowSettings(true);
            }}
          >
            <IconGear size={16} />
            {hevyConnected && (
              <span
                className="cb-dot"
                style={{
                  position: "absolute",
                  top: 5,
                  right: 5,
                  background: "var(--ok-green)",
                }}
              />
            )}
          </button>
        </div>
      </header>

      {isSamplePreview && (
        <div
          className="cb-setup-bar"
          data-testid="sample-preview-banner"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            background: "var(--bg-subtle)",
          }}
        >
          <span style={{ fontSize: "0.79rem", fontWeight: 700 }}>
            14-Day Sample Preview
          </span>
          <button
            type="button"
            className="cb-action-btn"
            style={{ padding: "5px 10px", fontSize: "0.76rem" }}
            onClick={handleExitSamplePreview}
          >
            Start My Plan →
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: TODAY (Non-Redundant Coach, 1-Line Setup, Hero, Meals, Cardio) */}
      {/* ===================================================================== */}
      {activeTab === "today" && (
        <>
          {/* Coach Status Strip — rendered ONLY on earned shoutout, nudge, or goalReached */}
          {(coachInsight.showOnToday || Boolean(ledger.goalReached)) && (
            <div className="cb-coach-strip" data-tone={coachInsight.tone}>
              <div className="cb-coach-icon">
                {coachInsight.tone === "shoutout" ? (
                  <IconCheck size={15} />
                ) : coachInsight.tone === "motivate" ? (
                  <IconBolt size={15} />
                ) : (
                  <span
                    className="cb-dot"
                    style={{ background: "var(--text-muted)", width: 7, height: 7 }}
                  />
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                  {coachInsight.headline}
                </div>
                <div className="cb-coach-detail">{coachInsight.detail}</div>
              </div>
              {ledger.goalReached ? (
                <button
                  type="button"
                  className="cb-action-btn"
                  style={{ flexShrink: 0 }}
                  onClick={handleMaintainAtCurrentWeight}
                >
                  Maintain Here
                </button>
              ) : (
                coachInsight.badge && (
                  <span className="cb-badge-rect">{coachInsight.badge}</span>
                )
              )}
            </div>
          )}

          {/* 1-Line Collapsible Day-1 Setup Bar */}
          {showSetupChecklist && (
            <section className="cb-setup-bar">
              <div className="cb-row-between">
                <button
                  type="button"
                  className="cb-setup-trigger"
                  aria-expanded={setupExpanded}
                  onClick={() => setSetupExpanded((v) => !v)}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Setup {setupDoneCount}/4 · Next: {nextSetupStepLabel}
                  </span>
                  <IconChevron size={13} up={setupExpanded} />
                </button>
                <button
                  type="button"
                  className="cb-step-btn"
                  style={{ width: 26, height: 26 }}
                  aria-label="Dismiss setup checklist"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      phaseConfig: {
                        ...prev.phaseConfig,
                        setupChecklistDismissed: true,
                      },
                    }))
                  }
                >
                  ✕
                </button>
              </div>

              {setupExpanded && (
                <div style={{ marginTop: 6, borderTop: "1px solid var(--border-line)", paddingTop: 4 }}>
                  <div className="cb-checklist-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <span style={{ color: setupGoalDone ? "var(--ok-green)" : "var(--text-muted)" }}>
                        {setupGoalDone ? "✓" : "○"}
                      </span>
                      <span>Goal & BMR calibrated</span>
                    </span>
                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                      onClick={() => {
                        syncGoalFormFromState(appState, ledger.currentWeightKg);
                        setSettingsTab("goal");
                        setShowSettings(true);
                      }}
                    >
                      Edit
                    </button>
                  </div>

                  <div className="cb-checklist-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <span style={{ color: setupPlanDone ? "var(--ok-green)" : "var(--text-muted)" }}>
                        {setupPlanDone ? "✓" : "○"}
                      </span>
                      <span>Connect Hevy or review Weekly Plan</span>
                    </span>
                    <div style={{ display: "inline-flex", gap: 4 }}>
                      {!hevyConnected && (
                        <a
                          href="/api/hevy/oauth/start"
                          className="cb-action-btn"
                          data-hevy="true"
                          style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                        >
                          Connect
                        </a>
                      )}
                      <button
                        type="button"
                        className="cb-action-btn"
                        style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                        onClick={() => setActiveTab("plan")}
                      >
                        Plan →
                      </button>
                    </div>
                  </div>

                  <div className="cb-checklist-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <span style={{ color: setupFoodsDone ? "var(--ok-green)" : "var(--text-muted)" }}>
                        {setupFoodsDone ? "✓" : "○"}
                      </span>
                      <span>Stock a Prepared Meal or Pantry Food</span>
                    </span>
                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                      onClick={() =>
                        openLogSheet({ tab: "prepared", openPrepBuilder: true })
                      }
                    >
                      + Prepared
                    </button>
                  </div>

                  <div className="cb-checklist-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                      <span style={{ color: setupFirstMealDone ? "var(--ok-green)" : "var(--text-muted)" }}>
                        {setupFirstMealDone ? "✓" : "○"}
                      </span>
                      <span>Log your first meal</span>
                    </span>
                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                      onClick={() => openLogSheet({ tab: "search" })}
                    >
                      + Log
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Reconciling Energy Hero Card */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 4, flexWrap: "wrap" }}>
              <div className="cb-date-stepper" aria-label="Log date">
                <button
                  type="button"
                  className="cb-date-step-arrow"
                  aria-label="Previous day"
                  disabled={selectedDateOffset <= -14}
                  onClick={() => setSelectedDateOffset((d) => Math.max(-14, d - 1))}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="cb-date-step-label"
                  title="Jump to Today"
                  onClick={() => setSelectedDateOffset(0)}
                >
                  {dateLabel}
                </button>
                <button
                  type="button"
                  className="cb-date-step-arrow"
                  aria-label="Next day"
                  disabled={selectedDateOffset >= 0}
                  onClick={() => setSelectedDateOffset((d) => Math.min(0, d + 1))}
                >
                  ›
                </button>
              </div>

              <span className="cb-muted" style={{ fontWeight: 600 }}>
                {consumedKcal.toLocaleString()} / {targetKcal.toLocaleString()} eaten
              </span>
            </div>

            <div
              style={{
                fontSize: "1.65rem",
                fontWeight: 700,
                letterSpacing: "-0.02em",
                color: remainingKcal < 0 ? "var(--phase-cut)" : "var(--text-primary)",
              }}
            >
              {remainingKcal >= 0
                ? `${remainingKcal.toLocaleString()} kcal left`
                : `${Math.abs(remainingKcal).toLocaleString()} kcal over`}
            </div>

            <button
              type="button"
              className="cb-burn-eq-btn"
              onClick={() => setShowCalcSheet(true)}
            >
              <span>{reconcilingEquationText}</span>
              <IconHelp size={14} />
            </button>

            <div className="cb-macro-tiles">
              {[
                {
                  label: "Protein",
                  val: Math.round(consumed.proteinG),
                  target: Math.round(ledger.macroTargets.proteinG),
                  color: "var(--macro-protein)",
                },
                {
                  label: "Carbs",
                  val: Math.round(consumed.carbsG),
                  target: Math.round(ledger.macroTargets.carbsG),
                  color: "var(--macro-carbs)",
                },
                {
                  label: "Fat",
                  val: Math.round(consumed.fatG),
                  target: Math.round(ledger.macroTargets.fatG),
                  color: "var(--macro-fat)",
                },
              ].map((m) => (
                <div key={m.label} className="cb-macro-tile">
                  <div className="cb-muted">{m.label}</div>
                  <div style={{ fontSize: "0.88rem", fontWeight: 700, marginTop: 1 }}>
                    {m.val}
                    <span style={{ fontWeight: 500, color: "var(--text-muted)" }}>
                      /{m.target}g
                    </span>
                  </div>
                  <div className="cb-bar-track">
                    <div
                      className="cb-bar-fill"
                      style={{
                        width: `${Math.min(100, Math.round((m.val / Math.max(1, m.target)) * 100))}%`,
                        background: m.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Clean Meals Card (Single "+ Log" Architecture + Quick Chips + Slot "+ Add") */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ flexWrap: "wrap", marginBottom: 8 }}>
              <h2 className="cb-section-title">Meals</h2>
              {yesterdayRepeatMeals.length > 0 && (
                <button
                  type="button"
                  className="cb-action-btn"
                  style={{ padding: "4px 9px", fontSize: "0.73rem" }}
                  onClick={handleRepeatYesterdayMeals}
                >
                  <IconRepeat size={12} />
                  <span>Repeat Yesterday</span>
                </button>
              )}
            </div>

            {preparedTodayRecipes.length > 0 && (
              <div className="cb-chip-fade-wrap" style={{ marginBottom: 8 }}>
                <div className="cb-tag-row">
                  {preparedTodayRecipes.map((rec) => {
                    const snap = recipeServingNutrients(rec, appState.utensils);
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        className="cb-tag"
                        title={`Log 1 serving of ${rec.name}`}
                        onClick={() => handleQuickLogRecipeOneTap(rec)}
                      >
                        <span
                          className="cb-dot"
                          style={{ background: "var(--ok-green)" }}
                        />
                        <span className="cb-chip-text">{rec.name}</span>
                        <span className="cb-muted">· {Math.round(snap.calories)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {quickShortcuts.length > 0 && (
              <div className="cb-chip-fade-wrap" style={{ marginBottom: 10 }}>
                <div className="cb-tag-row">
                  {quickShortcuts.map((sc) => (
                    <button
                      key={sc.key}
                      type="button"
                      className="cb-tag"
                      title={`Log ${sc.name}`}
                      onClick={() => handleQuickLogShortcut(sc)}
                    >
                      {sc.isFavorite ? <IconStar size={11} filled /> : <span>+</span>}
                      <span className="cb-chip-text">{sc.name}</span>
                      <span className="cb-muted">· {sc.calories}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {todayMeals.length === 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="cb-muted">
                  No meals logged for {dateLabel.toLowerCase()}.
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {(
                    [
                      ["breakfast", "Breakfast"],
                      ["lunch", "Lunch"],
                      ["dinner", "Dinner"],
                      ["snack", "Snack"],
                    ] as const
                  ).map(([sl, lbl]) => (
                    <button
                      key={sl}
                      type="button"
                      className="cb-tag"
                      style={{ padding: "5px 9px", fontSize: "0.74rem" }}
                      onClick={() => openLogSheet({ slot: sl, tab: "search" })}
                    >
                      + {lbl}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {MEAL_SLOT_ORDER.map(({ slot, label }) => {
                  const slotMeals = todayMeals.filter((m) => m.mealSlot === slot);
                  if (slotMeals.length === 0) return null;
                  const slotKcal = Math.round(
                    slotMeals.reduce((s, m) => s + m.totalNutrients.calories, 0)
                  );
                  const slotProtein = Math.round(
                    slotMeals.reduce((s, m) => s + m.totalNutrients.proteinG, 0)
                  );

                  return (
                    <div key={slot}>
                      <div className="cb-slot-header">
                        <span>{label}</span>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                          <span className="cb-muted" style={{ fontWeight: 600 }}>
                            {slotKcal} kcal · {slotProtein}g P
                          </span>
                          <button
                            type="button"
                            className="cb-slot-add-btn"
                            onClick={() => openLogSheet({ slot, tab: "search" })}
                          >
                            + Add
                          </button>
                        </div>
                      </div>

                      <div className="cb-list">
                        {slotMeals.map((meal) => {
                          const isEditing = editingMealId === meal.id;
                          return (
                            <div
                              key={meal.id}
                              style={{ borderBottom: "1px solid var(--border-line)" }}
                            >
                              <div className="cb-list-row" style={{ borderBottom: "none" }}>
                                <div className="cb-glyph-box">
                                  {meal.photoDataUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={meal.photoDataUrl} alt="Meal" />
                                  ) : (
                                    <IconNutrition size={16} />
                                  )}
                                </div>
                                <div className="cb-row-main">
                                  <div className="cb-row-title">
                                    {meal.items.map((i) => i.name).join(" + ")}
                                  </div>
                                  <div className="cb-row-meta">
                                    <span>
                                      {Math.round(meal.totalNutrients.calories)} kcal ·{" "}
                                      {Math.round(meal.totalNutrients.proteinG)}g P ·{" "}
                                      {Math.round(meal.totalNutrients.carbsG)}g C ·{" "}
                                      {Math.round(meal.totalNutrients.fatG)}g F
                                    </span>
                                  </div>
                                </div>
                                <div className="cb-row-actions">
                                  <button
                                    type="button"
                                    className="cb-step-btn"
                                    title="Smaller portion"
                                    aria-label="Decrease meal portion"
                                    onClick={() => handleScaleMeal(meal.id, 0.8)}
                                  >
                                    −
                                  </button>
                                  <button
                                    type="button"
                                    className="cb-step-btn"
                                    title="Larger portion"
                                    aria-label="Increase meal portion"
                                    onClick={() => handleScaleMeal(meal.id, 1.25)}
                                  >
                                    +
                                  </button>
                                  <button
                                    type="button"
                                    className="cb-step-btn"
                                    title="Edit meal"
                                    aria-label="Edit meal"
                                    onClick={() =>
                                      setEditingMealId((cur) =>
                                        cur === meal.id ? null : meal.id
                                      )
                                    }
                                  >
                                    <IconEdit size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    className="cb-step-btn"
                                    aria-label="Delete meal"
                                    onClick={() => handleDeleteMeal(meal.id)}
                                  >
                                    <IconTrash size={12} />
                                  </button>
                                </div>
                              </div>

                              {isEditing && (
                                <div className="cb-subpanel" style={{ marginTop: 2 }}>
                                  <div className="cb-row-between">
                                    <select
                                      aria-label="Change meal slot"
                                      className="cb-select"
                                      style={{ width: "auto" }}
                                      value={meal.mealSlot}
                                      onChange={(e) => {
                                        const nextSlot = e.target.value as MealSlot;
                                        mutateLoggedMeal(meal.id, (m) => ({
                                          ...m,
                                          mealSlot: nextSlot,
                                        }));
                                      }}
                                    >
                                      {MEAL_SLOT_ORDER.map((ms) => (
                                        <option key={ms.slot} value={ms.slot}>
                                          {ms.label}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className="cb-action-btn"
                                      onClick={() => setEditingMealId(null)}
                                    >
                                      Done
                                    </button>
                                  </div>

                                  {meal.items.map((it, itemIdx) => {
                                    const unitOpts = getAllowedUnitsForItem(
                                      it,
                                      appState.recipes,
                                      appState.utensils
                                    );
                                    const selVal = getMealItemUnitSelectValue(
                                      it,
                                      unitOpts
                                    );
                                    return (
                                      <div
                                        key={it.id}
                                        style={{
                                          display: "flex",
                                          flexDirection: "column",
                                          gap: 5,
                                          paddingTop: itemIdx > 0 ? 6 : 0,
                                          borderTop:
                                            itemIdx > 0
                                              ? "1px solid var(--border-line)"
                                              : "none",
                                        }}
                                      >
                                        <div
                                          className="cb-row-between"
                                          style={{ fontSize: "0.79rem" }}
                                        >
                                          <span style={{ fontWeight: 600 }}>{it.name}</span>
                                          <span className="cb-muted">
                                            {Math.round(it.nutrientsSnapshot.calories)} kcal
                                          </span>
                                        </div>
                                        <div
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                            gap: 6,
                                          }}
                                        >
                                          <select
                                            className="cb-select"
                                            style={{ flex: "1 1 110px" }}
                                            value={selVal}
                                            onChange={(e) => {
                                              const rawVal = e.target.value;
                                              mutateLoggedMeal(meal.id, (m, prev) => ({
                                                ...m,
                                                items: m.items.map((row, ri) => {
                                                  if (ri !== itemIdx) return row;
                                                  if (rawVal.startsWith("utensil:")) {
                                                    const utId = rawVal.slice(
                                                      "utensil:".length
                                                    );
                                                    return rescaleMealItem(
                                                      row,
                                                      1,
                                                      prev.brands,
                                                      prev.recipes,
                                                      prev.utensils,
                                                      inventoryItemsByIdRef.current,
                                                      {
                                                        nextUnit: "utensil",
                                                        nextUtensilId: utId,
                                                        nextFillRatio: 1,
                                                      }
                                                    );
                                                  }
                                                  const nextU =
                                                    rawVal as MealLogItem["unit"];
                                                  const nextQ = defaultQtyWhenSwitchingUnit(
                                                    row,
                                                    nextU,
                                                    prev.brands,
                                                    prev.recipes,
                                                    inventoryItemsByIdRef.current
                                                  );
                                                  return rescaleMealItem(
                                                    row,
                                                    nextQ,
                                                    prev.brands,
                                                    prev.recipes,
                                                    prev.utensils,
                                                    inventoryItemsByIdRef.current,
                                                    { nextUnit: nextU }
                                                  );
                                                }),
                                              }));
                                            }}
                                          >
                                            {unitOpts.map((uo) => (
                                              <option key={uo.value} value={uo.value}>
                                                {uo.label}
                                              </option>
                                            ))}
                                          </select>

                                          <input
                                            type="number"
                                            min={it.unit === "g" ? 5 : 0.25}
                                            step={it.unit === "g" ? 5 : 0.25}
                                            className="cb-input"
                                            style={{ width: 68 }}
                                            value={it.confirmedQty}
                                            onChange={(e) => {
                                              const v = Number.parseFloat(e.target.value);
                                              if (!Number.isFinite(v) || v <= 0) return;
                                              mutateLoggedMeal(meal.id, (m, prev) => ({
                                                ...m,
                                                items: m.items.map((row, ri) =>
                                                  ri === itemIdx
                                                    ? rescaleMealItem(
                                                        row,
                                                        v,
                                                        prev.brands,
                                                        prev.recipes,
                                                        prev.utensils,
                                                        inventoryItemsByIdRef.current
                                                      )
                                                    : row
                                                ),
                                              }));
                                            }}
                                          />
                                          <button
                                            type="button"
                                            className="cb-step-btn"
                                            aria-label="Remove item"
                                            onClick={() =>
                                              mutateLoggedMeal(meal.id, (m) => ({
                                                ...m,
                                                items: m.items.filter(
                                                  (_, ri) => ri !== itemIdx
                                                ),
                                              }))
                                            }
                                          >
                                            <IconTrash size={11} />
                                          </button>
                                        </div>

                                        {it.unit === "utensil" && it.utensilId && (
                                          <div
                                            style={{
                                              display: "flex",
                                              alignItems: "center",
                                              flexWrap: "wrap",
                                              gap: 5,
                                            }}
                                          >
                                            <span
                                              className="cb-muted"
                                              style={{ fontSize: "0.72rem" }}
                                            >
                                              Fill:
                                            </span>
                                            {BOWL_FILL_OPTIONS.map((fo) => {
                                              const isActiveFill =
                                                Math.abs((it.fillRatio ?? 1) - fo.ratio) <
                                                  0.03 &&
                                                Math.abs(it.confirmedQty - 1) < 0.03;
                                              return (
                                                <button
                                                  key={fo.label}
                                                  type="button"
                                                  className="cb-tag"
                                                  style={{
                                                    padding: "3px 8px",
                                                    fontSize: "0.72rem",
                                                  }}
                                                  data-active={isActiveFill}
                                                  onClick={() =>
                                                    mutateLoggedMeal(
                                                      meal.id,
                                                      (m, prev) => ({
                                                        ...m,
                                                        items: m.items.map((row, ri) =>
                                                          ri === itemIdx
                                                            ? rescaleMealItem(
                                                                row,
                                                                1,
                                                                prev.brands,
                                                                prev.recipes,
                                                                prev.utensils,
                                                                inventoryItemsByIdRef.current,
                                                                {
                                                                  nextUnit: "utensil",
                                                                  nextUtensilId:
                                                                    row.utensilId,
                                                                  nextFillRatio: fo.ratio,
                                                                }
                                                              )
                                                            : row
                                                        ),
                                                      })
                                                    )
                                                  }
                                                >
                                                  {fo.label}
                                                </button>
                                              );
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                <div
                  className="cb-row-between"
                  style={{
                    paddingTop: 6,
                    flexWrap: "wrap",
                  }}
                >
                  <span className="cb-muted">Logged everything?</span>
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button
                      type="button"
                      className="cb-tag"
                      style={{ padding: "4px 9px", fontSize: "0.73rem" }}
                      data-active={isDayConfirmedComplete}
                      onClick={() => handleMarkDayCompleteness("complete")}
                    >
                      ✓ Yes
                    </button>
                    <button
                      type="button"
                      className="cb-tag"
                      style={{ padding: "4px 9px", fontSize: "0.73rem" }}
                      data-active={isDayMarkedIncomplete}
                      onClick={() => handleMarkDayCompleteness("incomplete")}
                    >
                      Not all
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Activity Card */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 8 }}>
              <h2 className="cb-section-title">Activity</h2>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setShowActivityComposer(true)}
              >
                <IconPlus size={13} />
                <span>Log</span>
              </button>
            </div>

            {ledger.cardioOverlapDetected && (
              <div
                style={{
                  marginBottom: 8,
                  padding: "7px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--phase-cut)",
                  background: "var(--phase-cut-bg)",
                  color: "var(--phase-cut)",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                }}
              >
                Cardio is logged in both Hevy and Activity — edit or remove duplicate.
              </div>
            )}

            {todayHevyWorkouts.length === 0 && todayExtraActivities.length === 0 ? (
              <div className="cb-muted" style={{ padding: "2px 0" }}>
                No extra cardio or Hevy lifts for {dateLabel.toLowerCase()}.
              </div>
            ) : (
              <div className="cb-list">
                {todayHevyWorkouts.map((w) => {
                  const durMin = Math.max(
                    1,
                    Math.round(
                      (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60000
                    ) || 45
                  );
                  const overrideKcal = appState.hevyWorkoutBurnOverrides?.[w.id];
                  const workoutKcal =
                    typeof overrideKcal === "number"
                      ? Math.round(overrideKcal)
                      : Math.round(
                          analyzeHevyWorkoutEnergy({
                            workout: w,
                            bodyWeightKg: ledger.currentWeightKg,
                            templatesById,
                          }).estimatedNetLiftBurnKcal
                        );
                  const isEditingBurn =
                    editingBurnTarget?.kind === "hevy" && editingBurnTarget.id === w.id;

                  return (
                    <div key={w.id} className="cb-list-row">
                      <div className="cb-glyph-box">
                        <EquipmentGlyph kind="barbell" size={16} />
                      </div>
                      <div className="cb-row-main">
                        <div className="cb-row-title">{w.title}</div>
                        <div className="cb-row-meta">
                          <span>
                            Hevy · {durMin}m · {workoutKcal} kcal
                          </span>
                        </div>
                      </div>
                      {isEditingBurn ? (
                        <div className="cb-row-actions">
                          <input
                            type="number"
                            min={0}
                            className="cb-input"
                            style={{ width: 68 }}
                            value={editingBurnInput}
                            onChange={(e) => setEditingBurnInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="cb-action-btn"
                            onClick={handleSaveEditedBurn}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="cb-row-actions">
                          <button
                            type="button"
                            className="cb-action-btn"
                            style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                            data-testid="btn-workout-share-card"
                            onClick={() => setShareCardWorkoutId(w.id)}
                          >
                            Share Card
                          </button>
                          <span className="cb-badge-rect">Synced</span>
                          <button
                            type="button"
                            className="cb-step-btn"
                            title="Edit kcal burn"
                            aria-label="Edit Hevy workout burn"
                            onClick={() => {
                              setEditingBurnTarget({ kind: "hevy", id: w.id });
                              setEditingBurnInput(String(workoutKcal));
                            }}
                          >
                            <IconEdit size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {todayExtraActivities.map((act) => {
                  const isEditingBurn =
                    editingBurnTarget?.kind === "extra" && editingBurnTarget.id === act.id;
                  return (
                    <div key={act.id} className="cb-list-row">
                      <div className="cb-glyph-box">
                        <ActivityGlyph type={act.activityType} size={16} />
                      </div>
                      <div className="cb-row-main">
                        <div className="cb-row-title">{act.title}</div>
                        <div className="cb-row-meta">
                          <span>
                            {Math.round(act.durationMinutes)}m
                            {act.distanceKm ? ` · ${act.distanceKm} km` : ""} ·{" "}
                            {Math.round(act.caloriesBurned)} kcal
                          </span>
                        </div>
                      </div>
                      {isEditingBurn ? (
                        <div className="cb-row-actions">
                          <input
                            type="number"
                            min={0}
                            className="cb-input"
                            style={{ width: 68 }}
                            value={editingBurnInput}
                            onChange={(e) => setEditingBurnInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="cb-action-btn"
                            onClick={handleSaveEditedBurn}
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="cb-row-actions">
                          <button
                            type="button"
                            className="cb-step-btn"
                            title="Edit kcal burn"
                            aria-label="Edit activity burn"
                            onClick={() => {
                              setEditingBurnTarget({ kind: "extra", id: act.id });
                              setEditingBurnInput(String(Math.round(act.caloriesBurned)));
                            }}
                          >
                            <IconEdit size={13} />
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label="Delete activity"
                            onClick={() => handleDeleteExtraActivity(act.id)}
                          >
                            <IconTrash size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: PLAN (7-Day Weekday Strip, Hevy Routines, + New & Multi-Sync)  */}
      {/* ===================================================================== */}
      {activeTab === "plan" && (
        <>
          <section className="cb-card" style={{ padding: "11px 12px" }}>
            <div className="cb-row-between" style={{ flexWrap: "wrap", marginBottom: 8 }}>
              <span style={{ fontSize: "0.81rem", fontWeight: 700 }}>
                Weekly Plan · {livePlannedWeekdays.length}d/wk
              </span>
              <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 6 }}>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => setShowScheduleEditor((v) => !v)}
                >
                  Lift Days
                </button>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    setPlanSubMode("custom_new");
                    setCustomRoutineTitle("Custom Session");
                    setCustomRoutineExercises([]);
                    setShowAddExercise(true);
                  }}
                >
                  <IconPlus size={12} />
                  <span>New</span>
                </button>
              </div>
            </div>

            {showScheduleEditor && (
              <div className="cb-subpanel">
                <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.75rem", fontWeight: 600 }}>
                    Tap Lift Days & Session Cap
                  </span>
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    {([45, 60, 75] as const).map((cap) => (
                      <button
                        key={cap}
                        type="button"
                        className="cb-tag"
                        style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                        data-active={liveSessionCap === cap}
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            phaseConfig: {
                              ...prev.phaseConfig,
                              sessionCapMinutes: cap,
                            },
                          }))
                        }
                      >
                        {cap}m
                      </button>
                    ))}
                  </div>
                </div>
                <div className="cb-weekday-pills">
                  {WEEKDAY_KEYS.map((wk) => (
                    <button
                      key={wk}
                      type="button"
                      className="cb-weekday-pill"
                      data-active={livePlannedWeekdays.includes(wk)}
                      onClick={() => handleToggleLivePlanWeekday(wk)}
                    >
                      {WEEKDAY_SHORT_LABELS[wk]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="cb-week-grid">
              {weeklyPlanDays.map((d) => {
                const isSelected =
                  planSubMode === "day" && d.weekdayKey === selectedPlanWeekday;
                return (
                  <button
                    key={d.weekdayKey}
                    type="button"
                    className="cb-week-cell"
                    data-today={d.isToday}
                    data-active={isSelected}
                    onClick={() => {
                      setPlanSubMode("day");
                      setSelectedPlanWeekday(d.weekdayKey);
                    }}
                  >
                    <span style={{ fontSize: "0.68rem", fontWeight: 700 }}>
                      {d.shortLabel}
                    </span>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        color: isSelected
                          ? "currentColor"
                          : d.completedWorkoutTitle
                            ? "var(--ok-green)"
                            : d.isLiftDay
                              ? "var(--text-primary)"
                              : "var(--text-muted)",
                      }}
                    >
                      {d.completedWorkoutTitle ? "✓" : d.isLiftDay ? "●" : "–"}
                    </span>
                    <span style={{ fontSize: "0.64rem", opacity: 0.86 }}>
                      {d.targetKcal}
                    </span>
                  </button>
                );
              })}
            </div>

            {appState.hevyRoutines.length > 0 && (
              <div className="cb-tag-row" style={{ marginTop: 8 }}>
                {appState.hevyRoutines.map((r, idx) => (
                  <button
                    key={r.id}
                    type="button"
                    className="cb-tag"
                    data-active={planSubMode === "hevy" && selectedHevyIdx === idx}
                    onClick={() => {
                      setPlanSubMode("hevy");
                      setSelectedHevyIdx(idx);
                    }}
                  >
                    {r.title.replace(/^\[.*?\]\s*/, "")}
                  </button>
                ))}
              </div>
            )}
          </section>

          {planSubMode === "day" && selectedPlanDay && !selectedPlanDay.isLiftDay ? (
            <section className="cb-card">
              <div className="cb-row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                <div>
                  <h2 className="cb-section-title">
                    {selectedPlanDay.shortLabel} · Rest Day
                  </h2>
                  <div className="cb-muted" style={{ marginTop: 2 }}>
                    {selectedPlanDay.targetKcal.toLocaleString()} kcal ·{" "}
                    {selectedRestDayProteinG}g protein · 8k–10k steps & recovery
                  </div>
                </div>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => handleToggleLivePlanWeekday(selectedPlanDay.weekdayKey)}
                >
                  Make Lift Day
                </button>
              </div>
            </section>
          ) : (
            <section className="cb-card">
              <div className="cb-row-between" style={{ flexWrap: "wrap", marginBottom: 8 }}>
                <div style={{ flex: 1, minWidth: 160 }}>
                  {planSubMode === "custom_new" ? (
                    <input
                      type="text"
                      className="cb-input"
                      style={{ fontWeight: 700, marginBottom: 4 }}
                      placeholder="Routine title"
                      value={customRoutineTitle}
                      onChange={(e) => setCustomRoutineTitle(e.target.value)}
                    />
                  ) : (
                    <h2 className="cb-section-title">{activeSessionTitle}</h2>
                  )}
                  <div className="cb-muted">
                    {activeAdaptationTag} · {totalSessionSets} sets · ~
                    {liveEstimatedMinutes}m
                  </div>
                </div>

                <div style={{ display: "inline-flex", gap: 6, flexShrink: 0 }}>
                  {planSubMode === "day" &&
                    editedPlanByWeekday[selectedPlanWeekday] && (
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() =>
                          setEditedPlanByWeekday((prev) => {
                            const copy = { ...prev };
                            delete copy[selectedPlanWeekday];
                            return copy;
                          })
                        }
                      >
                        Reset
                      </button>
                    )}
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => setShowAddExercise((v) => !v)}
                  >
                    <IconPlus size={13} />
                    <span>Movement</span>
                  </button>
                </div>
              </div>

              {showAddExercise && (
                <div className="cb-subpanel">
                  <input
                    type="text"
                    className="cb-input"
                    placeholder="Search Hevy exercise catalog..."
                    value={exerciseSearch}
                    onChange={(e) => setExerciseSearch(e.target.value)}
                  />
                  <div
                    style={{
                      maxHeight: 170,
                      overflowY: "auto",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    {filteredCatalog.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className="cb-action-btn"
                        style={{ justifyContent: "space-between" }}
                        onClick={() => {
                          mutateActiveRoutineExercises((list) => [
                            ...list,
                            {
                              templateId: tpl.id,
                              title: tpl.title,
                              sets: phase === "cut" ? 3 : 4,
                              repStart: 8,
                              repEnd: 12,
                              restSeconds: 120,
                            },
                          ]);
                          if (planSubMode !== "custom_new") {
                            setShowAddExercise(false);
                          }
                          setExerciseSearch("");
                        }}
                      >
                        <span>{tpl.title}</span>
                        <IconPlus size={12} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeRoutineExercises.length === 0 ? (
                <div className="cb-muted" style={{ padding: "4px 0" }}>
                  Add movements from the verified Hevy catalog above.
                </div>
              ) : (
                <div className="cb-list">
                  {activeRoutineExercises.map((ex, idx) => {
                    const eqKind = detectEquipmentFromTitle(ex.title);
                    return (
                      <div key={`${ex.templateId}_${idx}`} className="cb-list-row">
                        <div className="cb-glyph-box" title={eqKind}>
                          <EquipmentGlyph kind={eqKind} size={17} />
                        </div>

                        <div className="cb-row-main">
                          <div className="cb-row-title">{ex.title}</div>
                          <div className="cb-row-meta">
                            <span className="cb-set-pips" aria-hidden="true">
                              {Array.from({ length: ex.sets }).map((_, pi) => (
                                <span
                                  key={pi}
                                  className="cb-set-pip"
                                  data-bulk={phase === "lean_bulk"}
                                />
                              ))}
                            </span>
                            <span>
                              {ex.sets} × {ex.repStart}–{ex.repEnd}
                            </span>
                          </div>
                        </div>

                        <div className="cb-row-actions">
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label="Decrease sets"
                            onClick={() =>
                              mutateActiveRoutineExercises((list) =>
                                list.map((it, i) =>
                                  i === idx ? { ...it, sets: Math.max(1, it.sets - 1) } : it
                                )
                              )
                            }
                          >
                            −
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label="Increase sets"
                            onClick={() =>
                              mutateActiveRoutineExercises((list) =>
                                list.map((it, i) =>
                                  i === idx ? { ...it, sets: Math.min(6, it.sets + 1) } : it
                                )
                              )
                            }
                          >
                            +
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            title="Swap movement"
                            aria-label="Swap movement"
                            onClick={() => handleSwapExercise(idx)}
                          >
                            <IconSwap size={12} />
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            title="Remove"
                            aria-label="Remove movement"
                            onClick={() =>
                              mutateActiveRoutineExercises((list) =>
                                list.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            <IconTrash size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div style={{ marginTop: 14 }}>
                {needsFreeTierReplace && replaceCandidates.length > 0 && (
                  <label className="cb-field-label" style={{ marginBottom: 10 }}>
                    <span>Replace in Hevy (Free 4-routine limit · Undo saved)</span>
                    <select
                      className="cb-select"
                      value={effectiveReplaceId}
                      onChange={(e) => setReplaceRoutineId(e.target.value)}
                    >
                      {replaceCandidates.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="cb-muted" style={{ marginBottom: 7 }}>
                  Sends to Hevy as:{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    {activeSessionTitle}
                  </strong>{" "}
                  ({sendsToHevyDestination})
                </div>

                {hevyConnected ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    <button
                      type="button"
                      className="cb-cta-block"
                      disabled={savingRoutine || activeRoutineExercises.length === 0}
                      onClick={() => void handleSaveRoutineToHevy()}
                    >
                      {savingRoutine ? "Syncing..." : "Sync Routine to Hevy"}
                    </button>
                    {planSubMode === "day" && livePlannedWeekdays.length > 1 && (
                      <button
                        type="button"
                        className="cb-action-btn"
                        style={{ width: "100%" }}
                        disabled={savingRoutine}
                        onClick={() => void handleSyncAllPlannedLiftDays()}
                      >
                        <IconSync size={13} />
                        <span>Sync All {livePlannedWeekdays.length} Lift Days</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <a href="/api/hevy/oauth/start" className="cb-cta-block">
                      Connect Hevy to Send Routine
                    </a>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={activeRoutineExercises.length === 0}
                        onClick={handleSaveLocalDraftRoutine}
                      >
                        Save Local Draft
                      </button>
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={activeRoutineExercises.length === 0}
                        onClick={handleLogOfflineSessionBurn}
                      >
                        <IconFlame size={13} />
                        <span>
                          Log Burn (+~{offlinePlannedSessionBurnKcal} kcal)
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PROGRESS ("Am I On Track?" Hero + 1-Tap Inline Check-In)       */}
      {/* ===================================================================== */}
      {activeTab === "progress" && (
        <>
          {progressView.planAdjustment.visible && (
            <section className="cb-card">
              <div style={{ fontSize: "0.82rem", fontWeight: 600, marginBottom: 9 }}>
                {progressView.planAdjustment.summary}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    const addWks = progressView.planAdjustment.suggestedExtendWeeks;
                    commitState((prev) => ({
                      ...prev,
                      phaseConfig: {
                        ...prev.phaseConfig,
                        targetDurationWeeks:
                          (prev.phaseConfig.targetDurationWeeks ?? 26) + addWks,
                        dismissedPlanAdjustmentDateKey: activeDateKey,
                      },
                    }));
                    showNotice(`Extended plan +${addWks} wks`);
                  }}
                >
                  Extend +{progressView.planAdjustment.suggestedExtendWeeks} wks
                </button>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      phaseConfig: {
                        ...prev.phaseConfig,
                        dismissedPlanAdjustmentDateKey: activeDateKey,
                      },
                    }))
                  }
                >
                  Keep Date
                </button>
              </div>
            </section>
          )}

          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 6, flexWrap: "wrap" }}>
              <h2 className="cb-section-title">Weight Trend vs. Plan</h2>
              <span
                className="cb-badge-rect"
                data-ok={!progressView.isCalibrating && progressView.paceDeltaKg >= -0.25}
                data-over={!progressView.isCalibrating && progressView.paceDeltaKg < -0.25}
              >
                {paceBadgeLabel}
              </span>
            </div>

            <div className="cb-macro-tiles" style={{ marginTop: 4, marginBottom: 7 }}>
              {[
                {
                  label: "Start",
                  val: `${displayWeightNumber(progressView.startWeightKg, unit)} ${unit}`,
                },
                {
                  label: "Trend",
                  val: `${displayWeightNumber(progressView.currentTrendWeightKg, unit)} ${unit}`,
                },
                {
                  label: "Goal",
                  val: `${displayWeightNumber(progressView.goalWeightKg, unit)} ${unit}`,
                },
              ].map((st) => (
                <div key={st.label} className="cb-macro-tile">
                  <div className="cb-muted">{st.label}</div>
                  <div style={{ fontSize: "0.88rem", fontWeight: 700, marginTop: 1 }}>
                    {st.val}
                  </div>
                </div>
              ))}
            </div>

            <div className="cb-muted" style={{ marginBottom: 8, fontWeight: 600 }}>
              {weeklyPaceReadout}
            </div>

            {chartGeometry && (
              <div>
                <svg
                  viewBox="0 0 340 136"
                  style={{ width: "100%", height: "auto", display: "block" }}
                  role="img"
                  aria-label="Weight trend versus planned goal trajectory"
                >
                  <line
                    x1={chartGeometry.leftX}
                    y1={chartGeometry.topY}
                    x2={chartGeometry.rightX}
                    y2={chartGeometry.topY}
                    stroke="var(--border-line)"
                    strokeWidth="1"
                  />
                  <line
                    x1={chartGeometry.leftX}
                    y1={chartGeometry.bottomY}
                    x2={chartGeometry.rightX}
                    y2={chartGeometry.bottomY}
                    stroke="var(--border-line)"
                    strokeWidth="1"
                  />
                  <text
                    x={chartGeometry.leftX}
                    y={chartGeometry.topY - 5}
                    fontSize="9"
                    fill="var(--text-muted)"
                  >
                    {chartGeometry.topLabel}
                  </text>
                  <text
                    x={chartGeometry.leftX}
                    y={chartGeometry.bottomY - 5}
                    fontSize="9"
                    fill="var(--text-muted)"
                  >
                    {chartGeometry.bottomLabel}
                  </text>
                  <text
                    x={chartGeometry.leftX}
                    y={chartGeometry.bottomY + 14}
                    fontSize="9"
                    fill="var(--text-muted)"
                  >
                    {chartGeometry.startLabel}
                  </text>
                  <text
                    x={chartGeometry.rightX}
                    y={chartGeometry.bottomY + 14}
                    fontSize="9"
                    textAnchor="end"
                    fill="var(--text-muted)"
                  >
                    {chartGeometry.endLabel}
                  </text>

                  <polyline
                    fill="none"
                    stroke="var(--text-muted)"
                    strokeWidth="1.6"
                    strokeDasharray="4 4"
                    points={chartGeometry.planPolyline}
                  />

                  {chartGeometry.rawDots.map((d) => (
                    <circle
                      key={d.key}
                      cx={d.x}
                      cy={d.y}
                      r="2.2"
                      fill="var(--border-bright)"
                    />
                  ))}

                  {chartGeometry.trendPolyline && (
                    <polyline
                      fill="none"
                      stroke="var(--text-primary)"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={chartGeometry.trendPolyline}
                    />
                  )}
                  {chartGeometry.latestTrendDot && (
                    <circle
                      cx={chartGeometry.latestTrendDot.x}
                      cy={chartGeometry.latestTrendDot.y}
                      r="3.4"
                      fill="var(--text-primary)"
                    />
                  )}
                </svg>

                <div className="cb-row-between" style={{ marginTop: 6, flexWrap: "wrap" }}>
                  <span className="cb-muted">— Trend · - - Plan</span>
                  <button
                    type="button"
                    className="cb-action-btn"
                    style={{ padding: "4px 9px", fontSize: "0.73rem" }}
                    onClick={() => {
                      setCheckInWeightInput(
                        String(displayWeightNumber(ledger.currentWeightKg, unit))
                      );
                      setShowInlineProgressCheckIn((v) => !v);
                    }}
                  >
                    {showInlineProgressCheckIn ? "Cancel" : "Check in weight"}
                  </button>
                </div>

                {showInlineProgressCheckIn && (
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <input
                      type="number"
                      step="0.1"
                      className="cb-input"
                      style={{ flex: 1 }}
                      aria-label={`Check in weight (${unit})`}
                      placeholder={`Weight (${unit})`}
                      value={checkInWeightInput}
                      onChange={(e) => setCheckInWeightInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={async () => {
                        await handleCheckInWeight();
                        setShowInlineProgressCheckIn(false);
                      }}
                    >
                      Save
                    </button>
                  </div>
                )}

                {appState.scaleEntries.length < 2 && (
                  <div className="cb-muted" style={{ marginTop: 6 }}>
                    Log weight in Hevy or check in 2–3×/wk to plot your smoothed trend.
                  </div>
                )}
              </div>
            )}
          </section>

          <StrengthRetentionCard
            view={progressView.strengthRetention}
            unit={unit}
            hevyConnected={hevyConnected}
          />

          {/* Daily Calorie Deficit / Excess Diverging Bar Chart */}
          <section className="cb-card" data-testid="calorie-balance-card">
            <div className="cb-row-between" style={{ flexWrap: "wrap", marginBottom: 4 }}>
              <h2 className="cb-section-title">Daily Calorie Balance</h2>
              <div
                style={{ display: "inline-flex", gap: 4 }}
                role="group"
                aria-label="Calorie balance window"
              >
                {([7, 14] as const).map((win) => (
                  <button
                    key={win}
                    type="button"
                    className="cb-tag"
                    style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                    data-active={balanceWindowDays === win}
                    onClick={() => setBalanceWindowDays(win)}
                  >
                    {win}d
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-macro-tiles" style={{ marginTop: 6, marginBottom: 8 }}>
              <div className="cb-macro-tile">
                <div className="cb-muted">Avg Intake</div>
                <div style={{ fontSize: "0.84rem", fontWeight: 700, marginTop: 1 }}>
                  {activeCalorieBalance.avgIntakeKcal.toLocaleString()} kcal
                </div>
              </div>
              <div className="cb-macro-tile">
                <div className="cb-muted">Avg Burned</div>
                <div style={{ fontSize: "0.84rem", fontWeight: 700, marginTop: 1 }}>
                  {activeCalorieBalance.avgBurnedKcal.toLocaleString()} kcal
                </div>
                {activeCalorieBalance.totalHevyBurnKcal > 0 && (
                  <div className="cb-muted" style={{ fontSize: "0.69rem", marginTop: 1 }}>
                    Hevy +{activeCalorieBalance.totalHevyBurnKcal.toLocaleString()} kcal
                  </div>
                )}
              </div>
              <div className="cb-macro-tile">
                <div className="cb-muted">Avg Net</div>
                <div style={{ fontSize: "0.84rem", fontWeight: 700, marginTop: 1 }}>
                  {activeCalorieBalance.loggedDays === 0
                    ? "—"
                    : `${
                        activeCalorieBalance.avgNetDeltaKcal <= 0
                          ? `−${Math.abs(activeCalorieBalance.avgNetDeltaKcal).toLocaleString()}`
                          : `+${activeCalorieBalance.avgNetDeltaKcal.toLocaleString()}`
                      } kcal/d`}
                </div>
                <div className="cb-muted" style={{ fontSize: "0.69rem", marginTop: 1 }}>
                  {activeCalorieBalance.loggedDays === 0
                    ? "No food logged"
                    : activeCalorieBalance.avgNetDeltaKcal < 0
                      ? "Deficit"
                      : activeCalorieBalance.avgNetDeltaKcal > 0
                        ? "Excess"
                        : "Balanced"}
                </div>
              </div>
            </div>

            {balanceChartGeometry && (
              <svg
                viewBox="0 0 340 148"
                style={{ width: "100%", height: "auto", display: "block" }}
                role="img"
                aria-label="Daily calorie excess or deficit chart"
              >
                {/* 0 kcal Maintenance Baseline */}
                <line
                  x1={balanceChartGeometry.leftX}
                  y1={balanceChartGeometry.zeroY}
                  x2={balanceChartGeometry.rightX}
                  y2={balanceChartGeometry.zeroY}
                  stroke="var(--border-bright)"
                  strokeWidth="1.2"
                />
                <text
                  x={balanceChartGeometry.leftX}
                  y={balanceChartGeometry.zeroY - 3}
                  fontSize="8.5"
                  fill="var(--text-muted)"
                >
                  0
                </text>

                {/* Dashed Planned Goal Delta Line (Label anchored left so Today's right column never overlaps it) */}
                <line
                  x1={balanceChartGeometry.leftX}
                  y1={balanceChartGeometry.goalY}
                  x2={balanceChartGeometry.rightX}
                  y2={balanceChartGeometry.goalY}
                  stroke="var(--text-muted)"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
                <text
                  x={balanceChartGeometry.leftX}
                  y={
                    balanceChartGeometry.goalY < balanceChartGeometry.zeroY
                      ? Math.max(11, balanceChartGeometry.goalY - 3)
                      : Math.min(125, balanceChartGeometry.goalY + 10)
                  }
                  fontSize="8.5"
                  textAnchor="start"
                  fill="var(--text-muted)"
                >
                  Goal{" "}
                  {activeCalorieBalance.plannedDailyDeltaKcal <= 0
                    ? `−${Math.abs(activeCalorieBalance.plannedDailyDeltaKcal)}`
                    : `+${activeCalorieBalance.plannedDailyDeltaKcal}`}
                </text>

                {activeCalorieBalance.points.map((pt, idx) => {
                  const cx = round1(
                    balanceChartGeometry.plotLeft +
                      idx * balanceChartGeometry.colStep +
                      balanceChartGeometry.colStep / 2
                  );
                  const isSelected = selectedBalancePoint?.dateKey === pt.dateKey;
                  const showLabel =
                    activeCalorieBalance.points.length <= 7 ||
                    idx % 2 === 1 ||
                    isSelected;
                  const xLabel =
                    activeCalorieBalance.points.length <= 7
                      ? pt.shortLabel
                      : pt.dateLabel;

                  let barNode: React.ReactNode;
                  if (!pt.hasFoodLogged || pt.netDeltaKcal === null) {
                    barNode = (
                      <line
                        x1={cx - 4}
                        y1={balanceChartGeometry.zeroY}
                        x2={cx + 4}
                        y2={balanceChartGeometry.zeroY}
                        stroke="var(--text-muted)"
                        strokeWidth="2"
                        strokeLinecap="round"
                        opacity="0.65"
                      />
                    );
                  } else {
                    const rawY =
                      balanceChartGeometry.zeroY -
                      (pt.netDeltaKcal / balanceChartGeometry.scaleMaxKcal) * 53;
                    const clampedY = Math.max(
                      balanceChartGeometry.topY,
                      Math.min(balanceChartGeometry.bottomY, rawY)
                    );
                    const barHeight = Math.max(
                      3,
                      round1(Math.abs(clampedY - balanceChartGeometry.zeroY))
                    );
                    const barTop =
                      pt.netDeltaKcal >= 0
                        ? round1(balanceChartGeometry.zeroY - barHeight)
                        : balanceChartGeometry.zeroY;
                    const isAligned =
                      phase === "cut"
                        ? pt.netDeltaKcal <= 0
                        : phase === "lean_bulk"
                          ? pt.netDeltaKcal >= -50 &&
                            pt.netDeltaKcal <=
                              activeCalorieBalance.plannedDailyDeltaKcal + 220
                          : Math.abs(pt.netDeltaKcal) <= 200;

                    barNode = (
                      <rect
                        x={round1(cx - balanceChartGeometry.barWidth / 2)}
                        y={barTop}
                        width={balanceChartGeometry.barWidth}
                        height={barHeight}
                        rx={activeCalorieBalance.points.length <= 7 ? 4 : 3}
                        fill={isAligned ? "var(--ok-green)" : "var(--phase-cut)"}
                        opacity={pt.isPartial ? 0.65 : 0.92}
                      />
                    );
                  }

                  return (
                    <g
                      key={pt.dateKey}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedBalanceDateKey(pt.dateKey)}
                    >
                      {isSelected && (
                        <rect
                          x={round1(cx - balanceChartGeometry.colStep / 2 + 1)}
                          y={balanceChartGeometry.topY - 3}
                          width={Math.max(8, round1(balanceChartGeometry.colStep - 2))}
                          height={
                            balanceChartGeometry.bottomY -
                            balanceChartGeometry.topY +
                            24
                          }
                          rx="5"
                          fill="var(--bg-subtle)"
                        />
                      )}
                      <rect
                        x={round1(cx - balanceChartGeometry.colStep / 2)}
                        y={balanceChartGeometry.topY - 4}
                        width={round1(balanceChartGeometry.colStep)}
                        height={
                          balanceChartGeometry.bottomY -
                          balanceChartGeometry.topY +
                          26
                        }
                        fill="transparent"
                      />
                      {barNode}
                      {showLabel && (
                        <text
                          x={cx}
                          y={139}
                          fontSize="8.5"
                          fontWeight={isSelected ? 700 : 500}
                          textAnchor="middle"
                          fill={
                            isSelected ? "var(--text-primary)" : "var(--text-muted)"
                          }
                        >
                          {xLabel}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}

            {selectedBalancePoint && (
              <div
                style={{
                  marginTop: 6,
                  padding: "7px 9px",
                  borderRadius: 7,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-line)",
                  fontSize: "0.74rem",
                  lineHeight: 1.35,
                  wordBreak: "break-word",
                }}
              >
                {(() => {
                  const pt = selectedBalancePoint;
                  const bParts: string[] = [
                    `Base ${pt.restingBurnKcal.toLocaleString()}`,
                  ];
                  if (pt.hevyBurnKcal > 0) {
                    bParts.push(`Hevy ${pt.hevyBurnKcal.toLocaleString()}`);
                  }
                  if (pt.extraCardioBurnKcal > 0) {
                    bParts.push(`Cardio ${pt.extraCardioBurnKcal.toLocaleString()}`);
                  }
                  if (pt.hasFoodLogged && pt.netDeltaKcal !== null) {
                    const netStr =
                      pt.netDeltaKcal < 0
                        ? `−${Math.abs(pt.netDeltaKcal).toLocaleString()} kcal deficit`
                        : pt.netDeltaKcal > 0
                          ? `+${pt.netDeltaKcal.toLocaleString()} kcal excess`
                          : "0 kcal balanced";
                    return `${pt.dateLabel} · Intake ${pt.intakeKcal.toLocaleString()} − Burn ${pt.totalBurnedKcal.toLocaleString()} (${bParts.join(" + ")}) = ${netStr}`;
                  }
                  return `${pt.dateLabel} · No food logged yet · Burn so far ${pt.totalBurnedKcal.toLocaleString()} kcal (${bParts.join(" + ")})`;
                })()}
              </div>
            )}

            <div className="cb-muted" style={{ marginTop: 6, fontSize: "0.72rem" }}>
              Down = Deficit (−) · Up = Excess (+) · - - Goal
            </div>
          </section>

          <section className="cb-card">
            <div className="cb-row-between" style={{ flexWrap: "wrap", marginBottom: 10 }}>
              <h2 className="cb-section-title">
                7d Avg: {progressView.avgConsumed7Kcal.toLocaleString()} /{" "}
                {progressView.avgTarget7Kcal.toLocaleString()} kcal
              </h2>
              <span className="cb-muted">
                {progressView.loggedDays7}/7 days logged
              </span>
            </div>

            <div className="cb-week-grid">
              {progressView.weekStrip.map((day) => {
                const offset = Math.max(
                  -14,
                  Math.min(0, daysBetweenDateKeys(todayKey, day.dateKey))
                );
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    className="cb-week-cell"
                    data-today={day.dateKey === activeDateKey}
                    title={`${day.dateKey}: ${day.consumedKcal} / ${day.targetKcal} kcal`}
                    onClick={() => {
                      setSelectedDateOffset(offset);
                      setActiveTab("today");
                    }}
                  >
                    <span style={{ fontSize: "0.68rem", fontWeight: 700 }}>
                      {day.shortLabel}
                    </span>

                    {day.status === "on_target" ? (
                      <span
                        style={{
                          fontSize: "0.76rem",
                          fontWeight: 800,
                          color: "var(--ok-green)",
                        }}
                      >
                        ✓
                      </span>
                    ) : day.status === "over" ? (
                      <span
                        className="cb-dot"
                        style={{
                          width: 7,
                          height: 7,
                          margin: "3px 0",
                          background: "var(--phase-cut)",
                        }}
                      />
                    ) : day.status === "partial" ? (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          margin: "3px 0",
                          borderRadius: 99,
                          border: "1.5px solid var(--text-muted)",
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          fontSize: "0.74rem",
                          color: "var(--text-muted)",
                        }}
                      >
                        –
                      </span>
                    )}

                    <span
                      style={{
                        height: 5,
                        display: "inline-flex",
                        alignItems: "center",
                      }}
                    >
                      {day.didTrain && (
                        <span
                          className="cb-dot"
                          style={{
                            width: 4,
                            height: 4,
                            background: "var(--text-primary)",
                          }}
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="cb-muted" style={{ marginTop: 8, fontSize: "0.72rem" }}>
              ✓ on target · ○ partial · ● over · – unlogged
            </div>
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* STICKY "+ LOG" PRIMARY BUTTON ON TODAY                                */}
      {/* ===================================================================== */}
      {showStickyLogFab && (
        <button
          type="button"
          className="cb-sticky-log-btn"
          aria-label="Log meal"
          onClick={() => openLogSheet({ tab: "search" })}
        >
          <IconPlus size={15} />
          <span>Log</span>
        </button>
      )}

      {/* ===================================================================== */}
      {/* "HOW THIS IS CALCULATED" RECONCILING EQUATION SHEET                   */}
      {/* ===================================================================== */}
      {showCalcSheet && (
        <div
          className="cb-modal-backdrop"
          onClick={() => setShowCalcSheet(false)}
        >
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "0.96rem" }}>
                How this is calculated
              </h3>
              <button
                type="button"
                className="cb-icon-btn"
                aria-label="Close breakdown"
                onClick={() => setShowCalcSheet(false)}
              >
                ✕
              </button>
            </div>

            <div className="cb-list">
              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Est. BMR</div>
                  <div className="cb-muted">
                    Resting metabolism from weight, height, age & sex
                  </div>
                </div>
                <strong>{Math.round(ledger.bmrKcal).toLocaleString()} kcal</strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Daily non-workout activity</div>
                  <div className="cb-muted">
                    Baseline steps & daily movement (Base = {baseBurnRounded.toLocaleString()})
                  </div>
                </div>
                <strong>+{Math.round(ledger.baseNeatKcal).toLocaleString()} kcal</strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">
                    Lift burn {ledger.isLiftBurnPlanned ? "(planned)" : ""}
                  </div>
                  <div className="cb-muted">
                    {ledger.isLiftBurnPlanned
                      ? "Pre-credited so your lift-day target stays stable; updates on Hevy sync"
                      : liftBurnRounded > 0
                        ? "Synced from Hevy workout volume"
                        : "Rest day / no lift scheduled"}
                  </div>
                </div>
                <strong>+{liftBurnRounded.toLocaleString()} kcal</strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Extra cardio & activity</div>
                  <div className="cb-muted">Logged runs, walks & sports</div>
                </div>
                <strong>+{cardioBurnRounded.toLocaleString()} kcal</strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Total daily burn</div>
                  <div className="cb-muted">Base + Lift + Extra cardio</div>
                </div>
                <strong>{displayBurnTotal.toLocaleString()} kcal</strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Goal adjustment</div>
                  <div className="cb-muted">
                    {goalDeltaRounded < 0
                      ? "Muscle-safe deficit toward goal timeline"
                      : goalDeltaRounded > 0
                        ? "Lean surplus for muscle growth"
                        : "Maintenance energy balance"}
                  </div>
                </div>
                <strong>
                  {goalDeltaRounded < 0
                    ? `−${Math.abs(goalDeltaRounded).toLocaleString()}`
                    : `+${goalDeltaRounded.toLocaleString()}`}{" "}
                  kcal
                </strong>
              </div>

              <div className="cb-list-row">
                <div className="cb-row-main">
                  <div className="cb-row-title">Daily target</div>
                  <div className="cb-muted">
                    {bmrFloorActive
                      ? "Protected by BMR floor for muscle retention"
                      : `Includes ${Math.round(ledger.macroTargets.proteinG)}g protein target`}
                  </div>
                </div>
                <strong>{targetKcal.toLocaleString()} kcal</strong>
              </div>
            </div>

            <button
              type="button"
              className="cb-action-btn"
              style={{ width: "100%" }}
              onClick={() => {
                setShowCalcSheet(false);
                setActiveTab("progress");
              }}
            >
              <IconTrend size={13} />
              <span>View Deficit / Excess Chart</span>
            </button>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="cb-action-btn"
                style={{ flex: 1 }}
                onClick={() => {
                  setShowCalcSheet(false);
                  syncGoalFormFromState(appState, ledger.currentWeightKg);
                  setSettingsTab("goal");
                  setShowSettings(true);
                }}
              >
                Edit Goal & Activity
              </button>
              <button
                type="button"
                className="cb-cta-block"
                style={{ flex: 1 }}
                onClick={() => setShowCalcSheet(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FULL-HEIGHT TABBED LOGGING SHEET (Search | Prepared | Photo | Quick)  */}
      {/* ===================================================================== */}
      {showLogSheet && (
        <div
          className="cb-modal-backdrop"
          onClick={() => setShowLogSheet(false)}
        >
          <div className="cb-sheet-full" onClick={(e) => e.stopPropagation()}>
            <div className="cb-sheet-header">
              <div className="cb-row-between">
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Log Meal</h3>
                  <select
                    aria-label="Meal slot"
                    className="cb-select"
                    style={{ width: "auto", padding: "4px 8px", fontSize: "0.77rem" }}
                    value={mealSlot}
                    onChange={(e) => setMealSlot(e.target.value as MealSlot)}
                  >
                    {MEAL_SLOT_ORDER.map((ms) => (
                      <option key={ms.slot} value={ms.slot}>
                        {ms.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  className="cb-icon-btn"
                  aria-label="Close meal logger"
                  onClick={() => setShowLogSheet(false)}
                >
                  ✕
                </button>
              </div>

              <div className="cb-seg-4" role="tablist" aria-label="Meal logging modes">
                {(
                  [
                    ["search", "Search"],
                    ["prepared", "Prepared"],
                    ["photo", "Photo"],
                    ["quick", "Quick kcal"],
                  ] as const
                ).map(([tId, lbl]) => (
                  <button
                    key={tId}
                    type="button"
                    role="tab"
                    aria-selected={logSheetTab === tId}
                    className="cb-seg-btn"
                    style={{ fontSize: "0.74rem", padding: "6px 4px" }}
                    data-active={logSheetTab === tId}
                    onClick={() => setLogSheetTab(tId)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-sheet-body">
              {/* DRAFT REVIEW PANEL (Expands inside sheet whenever items or photo are staged) */}
              {(draftItems.length > 0 || analyzingPhoto) && (
                <div className="cb-subpanel" style={{ marginBottom: 2 }}>
                  <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      {draftPhotoUrl && (
                        <div className="cb-glyph-box">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={draftPhotoUrl} alt="Dish preview" />
                        </div>
                      )}
                      <span style={{ fontSize: "0.81rem", fontWeight: 700 }}>
                        Draft Review ({draftItems.length})
                      </span>
                    </div>

                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <input
                        type="time"
                        aria-label="Meal time"
                        className="cb-input"
                        style={{ width: "auto", padding: "4px 7px", fontSize: "0.76rem" }}
                        value={mealTimeInput}
                        onChange={(e) => setMealTimeInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cb-action-btn"
                        style={{ padding: "4px 8px", fontSize: "0.73rem" }}
                        onClick={() => {
                          setDraftItems([]);
                          setDraftPhotoUrl(undefined);
                          setPhotoHint("");
                          setQuickCorrectionText("");
                        }}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {analyzingPhoto ? (
                    <div className="cb-muted">Analyzing dish photo...</div>
                  ) : (
                    draftItems.map((it, idx) => {
                      const unitOptions = getAllowedUnitsForItem(
                        it,
                        appState.recipes,
                        appState.utensils
                      );
                      const curUnit = getMealItemUnitSelectValue(it, unitOptions);
                      const isFav = favoriteSet.has(`${it.sourceType}:${it.sourceId}`);

                      return (
                        <div
                          key={it.id}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                            paddingTop: idx > 0 ? 8 : 2,
                            borderTop: idx > 0 ? "1px solid var(--border-line)" : "none",
                          }}
                        >
                          <div className="cb-row-between" style={{ fontSize: "0.82rem" }}>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                              <button
                                type="button"
                                className="cb-step-btn"
                                style={{ width: 26, height: 26 }}
                                aria-label={isFav ? "Unfavorite" : "Favorite"}
                                onClick={() =>
                                  handleToggleFavoriteFood(it.sourceType, it.sourceId)
                                }
                              >
                                <IconStar size={12} filled={isFav} />
                              </button>
                              <span style={{ fontWeight: 600 }}>{it.name}</span>
                            </div>
                            <div className="cb-muted" style={{ flexShrink: 0 }}>
                              {Math.round(it.nutrientsSnapshot.calories)} kcal ·{" "}
                              {Math.round(it.nutrientsSnapshot.proteinG)}g P
                            </div>
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: 6,
                            }}
                          >
                            <select
                              className="cb-select"
                              style={{ flex: "1 1 105px" }}
                              aria-label="Portion unit"
                              value={curUnit}
                              onChange={(e) => {
                                const rawVal = e.target.value;
                                setDraftItems((list) =>
                                  list.map((row, i) => {
                                    if (i !== idx) return row;
                                    if (rawVal.startsWith("utensil:")) {
                                      const utId = rawVal.slice("utensil:".length);
                                      return rescaleMealItem(
                                        row,
                                        1,
                                        appState.brands,
                                        appState.recipes,
                                        appState.utensils,
                                        inventoryItemsByIdRef.current,
                                        {
                                          nextUnit: "utensil",
                                          nextUtensilId: utId,
                                          nextFillRatio: 1,
                                        }
                                      );
                                    }
                                    const nextU = rawVal as MealLogItem["unit"];
                                    const nextQ = defaultQtyWhenSwitchingUnit(
                                      row,
                                      nextU,
                                      appState.brands,
                                      appState.recipes,
                                      inventoryItemsByIdRef.current
                                    );
                                    return rescaleMealItem(
                                      row,
                                      nextQ,
                                      appState.brands,
                                      appState.recipes,
                                      appState.utensils,
                                      inventoryItemsByIdRef.current,
                                      { nextUnit: nextU }
                                    );
                                  })
                                );
                              }}
                            >
                              {unitOptions.map((uo) => (
                                <option key={uo.value} value={uo.value}>
                                  {uo.label}
                                </option>
                              ))}
                            </select>

                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                marginLeft: "auto",
                              }}
                            >
                              <input
                                type="number"
                                min={it.unit === "g" ? 5 : 0.25}
                                step={it.unit === "g" ? 5 : 0.25}
                                className="cb-input"
                                style={{ width: 68 }}
                                aria-label="Quantity"
                                value={it.confirmedQty}
                                onChange={(e) => {
                                  const v = Number.parseFloat(e.target.value);
                                  if (!Number.isFinite(v) || v <= 0) return;
                                  setDraftItems((list) =>
                                    list.map((row, i) =>
                                      i === idx
                                        ? rescaleMealItem(
                                            row,
                                            v,
                                            appState.brands,
                                            appState.recipes,
                                            appState.utensils,
                                            inventoryItemsByIdRef.current
                                          )
                                        : row
                                    )
                                  );
                                }}
                              />

                              <div className="cb-row-actions">
                                <button
                                  type="button"
                                  className="cb-step-btn"
                                  aria-label="Decrease portion"
                                  onClick={() =>
                                    setDraftItems((list) =>
                                      list.map((row, i) =>
                                        i === idx
                                          ? rescaleMealItem(
                                              row,
                                              row.unit === "g"
                                                ? Math.max(15, row.confirmedQty - 25)
                                                : Math.max(0.25, row.confirmedQty - 0.25),
                                              appState.brands,
                                              appState.recipes,
                                              appState.utensils,
                                              inventoryItemsByIdRef.current
                                            )
                                          : row
                                      )
                                    )
                                  }
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  className="cb-step-btn"
                                  aria-label="Increase portion"
                                  onClick={() =>
                                    setDraftItems((list) =>
                                      list.map((row, i) =>
                                        i === idx
                                          ? rescaleMealItem(
                                              row,
                                              row.unit === "g"
                                                ? row.confirmedQty + 25
                                                : row.confirmedQty + 0.25,
                                              appState.brands,
                                              appState.recipes,
                                              appState.utensils,
                                              inventoryItemsByIdRef.current
                                            )
                                          : row
                                      )
                                    )
                                  }
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  className="cb-step-btn"
                                  aria-label="Remove item"
                                  onClick={() =>
                                    setDraftItems((list) =>
                                      list.filter((_, i) => i !== idx)
                                    )
                                  }
                                >
                                  <IconTrash size={11} />
                                </button>
                              </div>
                            </div>
                          </div>

                          {it.unit === "utensil" && it.utensilId && (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                flexWrap: "wrap",
                                gap: 5,
                              }}
                            >
                              <span
                                className="cb-muted"
                                style={{ fontSize: "0.72rem" }}
                              >
                                Fill:
                              </span>
                              {BOWL_FILL_OPTIONS.map((fo) => {
                                const isActiveFill =
                                  Math.abs((it.fillRatio ?? 1) - fo.ratio) < 0.03 &&
                                  Math.abs(it.confirmedQty - 1) < 0.03;
                                return (
                                  <button
                                    key={fo.label}
                                    type="button"
                                    className="cb-tag"
                                    style={{ padding: "3px 8px", fontSize: "0.72rem" }}
                                    data-active={isActiveFill}
                                    onClick={() =>
                                      setDraftItems((list) =>
                                        list.map((row, i) =>
                                          i === idx
                                            ? rescaleMealItem(
                                                row,
                                                1,
                                                appState.brands,
                                                appState.recipes,
                                                appState.utensils,
                                                inventoryItemsByIdRef.current,
                                                {
                                                  nextUnit: "utensil",
                                                  nextUtensilId: row.utensilId,
                                                  nextFillRatio: fo.ratio,
                                                }
                                              )
                                            : row
                                        )
                                      )
                                    }
                                  >
                                    {fo.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}

                  {draftCompanionSuggestions.length > 0 && (
                    <div className="cb-tag-row">
                      {draftCompanionSuggestions.map((comp) => (
                        <button
                          key={`${comp.sourceType}:${comp.sourceId}`}
                          type="button"
                          className="cb-tag"
                          title={comp.reason}
                          onClick={() => handleAddCompanionToDraft(comp)}
                        >
                          + {comp.dishName}
                        </button>
                      ))}
                    </div>
                  )}

                  {!analyzingPhoto && draftItems.length > 0 && (
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="text"
                        className="cb-input"
                        placeholder="e.g. 1.5 servings, add 200g rice, no banana"
                        value={quickCorrectionText}
                        onChange={(e) => setQuickCorrectionText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleApplyQuickCorrection();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={!quickCorrectionText.trim()}
                        onClick={handleApplyQuickCorrection}
                      >
                        Apply
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    className="cb-cta-block"
                    disabled={analyzingPhoto || draftItems.length === 0}
                    onClick={handleSaveDraftMeal}
                  >
                    Log Meal ({draftTotalKcal} kcal)
                  </button>
                </div>
              )}

              {/* LOG SHEET TAB 1: SEARCH (Auto-Focused + Two-Line Result Rows) */}
              {logSheetTab === "search" && (
                <>
                  <input
                    type="text"
                    autoFocus
                    className="cb-input"
                    placeholder="Search USDA, OpenFoodFacts, prepared & pantry..."
                    value={foodQuery}
                    onChange={(e) => setFoodQuery(e.target.value)}
                  />

                  {foodQuery.trim() === "" && macroGapSuggestions.length > 0 && (
                    <div
                      className="cb-subpanel"
                      data-testid="close-macros-strip"
                      style={{ marginBottom: 2 }}
                    >
                      <div style={{ fontSize: "0.77rem", fontWeight: 700 }}>
                        Close Remaining Macros (
                        {Math.max(
                          0,
                          Math.round(
                            ledger.macroTargets.proteinG - consumed.proteinG
                          )
                        )}
                        g P · {remainingKcal} kcal left)
                      </div>
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 5,
                        }}
                      >
                        {macroGapSuggestions.map((sug) => (
                          <button
                            key={sug.id}
                            type="button"
                            className="cb-action-btn"
                            style={{
                              justifyContent: "flex-start",
                              textAlign: "left",
                              whiteSpace: "normal",
                              lineHeight: 1.3,
                            }}
                            onClick={() =>
                              handleAppendMacroGapSuggestion(sug.items)
                            }
                          >
                            + {sug.label} ·{" "}
                            {Math.round(sug.totalNutrients.calories)} kcal ·{" "}
                            {Math.round(sug.totalNutrients.proteinG)}g P
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchingApiFoods && apiFoodResults.length === 0 && (
                    <div className="cb-muted">Searching USDA & OpenFoodFacts...</div>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {matchedPreparedRecipes.map((rec) => {
                      const snap = recipeServingNutrients(rec, appState.utensils);
                      const isFav = favoriteSet.has(`recipe:${rec.id}`);
                      const isTodayPin = isRecipePreparedOnDate(rec, activeDateKey);
                      return (
                        <div key={rec.id} className="cb-search-row-2line">
                          <button
                            type="button"
                            className="cb-search-row-main"
                            onClick={() => handlePickRecipeFood(rec)}
                          >
                            <span className="cb-search-row-title">{rec.name}</span>
                            <span className="cb-search-row-sub">
                              {isTodayPin ? "Prepared Today" : "Prepared Meal"} · 1 serving ·{" "}
                              {Math.round(snap.calories)} kcal · {Math.round(snap.proteinG)}g P
                            </span>
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label={isFav ? "Unfavorite" : "Favorite"}
                            onClick={() => handleToggleFavoriteFood("recipe", rec.id)}
                          >
                            <IconStar size={13} filled={isFav} />
                          </button>
                        </div>
                      );
                    })}

                    {matchedBrands.map((b) => {
                      const kcal = Math.round(
                        (b.nutrientsPer100g.calories * b.servingGrams) / 100
                      );
                      const p = Math.round(
                        (b.nutrientsPer100g.proteinG * b.servingGrams) / 100
                      );
                      const isFav = favoriteSet.has(`brand:${b.id}`);
                      return (
                        <div key={b.id} className="cb-search-row-2line">
                          <button
                            type="button"
                            className="cb-search-row-main"
                            onClick={() => handlePickBrandFood(b)}
                          >
                            <span className="cb-search-row-title">{b.productName}</span>
                            <span className="cb-search-row-sub">
                              Pantry · {b.servingLabel} · {kcal} kcal · {p}g P
                            </span>
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label={isFav ? "Unfavorite" : "Favorite"}
                            onClick={() => handleToggleFavoriteFood("brand", b.id)}
                          >
                            <IconStar size={13} filled={isFav} />
                          </button>
                        </div>
                      );
                    })}

                    {apiFoodResults.map((inv) => {
                      const favKey = inv.foodRefId
                        ? `reference:${inv.foodRefId}`
                        : `brand:${toOnlineBrandId(inv.id)}`;
                      const isFav = favoriteSet.has(favKey);
                      const badgeLabel = inv.brandName
                        ? `${inv.brandName} · ${inv.sourceBadge}`
                        : inv.sourceBadge;
                      return (
                        <div key={inv.id} className="cb-search-row-2line">
                          <button
                            type="button"
                            className="cb-search-row-main"
                            onClick={() => handlePickInventoryApiItem(inv)}
                          >
                            <span className="cb-search-row-title">{inv.name}</span>
                            <span className="cb-search-row-sub">
                              {badgeLabel} · {inv.servingLabel} ·{" "}
                              {Math.round(inv.nutrientsPerServing.calories)} kcal ·{" "}
                              {Math.round(inv.nutrientsPerServing.proteinG)}g P
                            </span>
                          </button>
                          <button
                            type="button"
                            className="cb-step-btn"
                            aria-label={isFav ? "Unfavorite" : "Favorite"}
                            onClick={() => handleToggleFavoriteApiItem(inv)}
                          >
                            <IconStar size={13} filled={isFav} />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {foodQuery.trim().length >= 2 && (
                    <div
                      style={{
                        borderTop: "1px solid var(--border-line)",
                        paddingTop: 10,
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ fontSize: "0.76rem", fontWeight: 700 }}>
                        Quick Add &ldquo;{foodQuery.trim()}&rdquo;
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 6 }}>
                        <input
                          type="number"
                          className="cb-input"
                          placeholder="Calories"
                          value={quickFallbackKcal}
                          onChange={(e) => setQuickFallbackKcal(e.target.value)}
                        />
                        <input
                          type="number"
                          className="cb-input"
                          placeholder="Protein (g)"
                          value={quickFallbackProtein}
                          onChange={(e) => setQuickFallbackProtein(e.target.value)}
                        />
                        <button
                          type="button"
                          className="cb-action-btn"
                          onClick={handleQuickSearchFallbackLog}
                        >
                          Log
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* LOG SHEET TAB 2: PREPARED MEALS */}
              {logSheetTab === "prepared" && (
                <>
                  <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
                    <span style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                      Prepared Meals ({appState.recipes.length})
                    </span>
                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={() => {
                        if (showLogPrepForm) {
                          resetPreparedMealBuilder();
                          setShowLogPrepForm(false);
                        } else {
                          resetPreparedMealBuilder();
                          setShowLogPrepForm(true);
                        }
                      }}
                    >
                      <IconPlus size={12} />
                      <span>
                        {showLogPrepForm ? "Close Builder" : "New Prepared Meal"}
                      </span>
                    </button>
                  </div>

                  {showLogPrepForm && renderPreparedMealBuilder(true)}

                  {appState.recipes.length === 0 ? (
                    <div className="cb-muted">
                      Batch-cook once and log 1 serving anytime.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                      {appState.recipes.map((r) => {
                        const snap = recipeServingNutrients(r, appState.utensils);
                        const isPinnedToday = isRecipePreparedOnDate(r, activeDateKey);
                        return (
                          <div
                            key={r.id}
                            className="cb-search-row-2line"
                            style={{ flexWrap: "wrap" }}
                          >
                            <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                              <div className="cb-search-row-title">{r.name}</div>
                              <div className="cb-search-row-sub">
                                1 serving · {Math.round(snap.calories)} kcal ·{" "}
                                {Math.round(snap.proteinG)}g P
                              </div>
                            </div>
                            <div className="cb-row-actions">
                              <button
                                type="button"
                                className="cb-action-btn"
                                style={{ padding: "5px 9px", fontSize: "0.73rem" }}
                                onClick={() => {
                                  handleQuickLogRecipeOneTap(r);
                                  setShowLogSheet(false);
                                }}
                              >
                                Log 1 Serving
                              </button>
                              <button
                                type="button"
                                className="cb-tag"
                                style={{ padding: "4px 7px", fontSize: "0.71rem" }}
                                data-active={isPinnedToday}
                                onClick={() => handleToggleRecipeCookedToday(r.id)}
                              >
                                {isPinnedToday ? "✓ Today" : "Today"}
                              </button>
                              <button
                                type="button"
                                className="cb-step-btn"
                                aria-label="Edit prepared meal"
                                onClick={() => {
                                  handleEditPreparedMeal(r);
                                  setShowLogPrepForm(true);
                                }}
                              >
                                <IconEdit size={12} />
                              </button>
                              <button
                                type="button"
                                className="cb-step-btn"
                                aria-label="Delete prepared meal"
                                onClick={() => handleDeletePreparedMeal(r.id)}
                              >
                                <IconTrash size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* LOG SHEET TAB 3: PHOTO */}
              {logSheetTab === "photo" && (
                <div className="cb-subpanel" style={{ marginBottom: 0 }}>
                  <button
                    type="button"
                    className="cb-cta-block"
                    onClick={() => photoInputRef.current?.click()}
                  >
                    <IconCamera size={15} />
                    <span>Choose or Snap Meal Photo</span>
                  </button>

                  <label className="cb-field-label">
                    <span>Optional Dish Hint</span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="text"
                        className="cb-input"
                        placeholder="e.g. grilled chicken rice bowl"
                        value={photoHint}
                        onChange={(e) => setPhotoHint(e.target.value)}
                      />
                      {draftPhotoUrl && (
                        <button
                          type="button"
                          className="cb-action-btn"
                          disabled={analyzingPhoto}
                          onClick={() =>
                            void runPhotoAnalysis(draftPhotoUrl, photoHint)
                          }
                        >
                          Re-estimate
                        </button>
                      )}
                    </div>
                  </label>

                  <div className="cb-muted">
                    Upload a dish photo to populate Draft Review above, then adjust servings or text before logging.
                  </div>
                </div>
              )}

              {/* LOG SHEET TAB 4: QUICK KCAL */}
              {logSheetTab === "quick" && (
                <div className="cb-subpanel" style={{ marginBottom: 0 }}>
                  <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
                    <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 6 }}>
                      <button
                        type="button"
                        className="cb-action-btn"
                        data-testid="btn-quick-barcode-scan"
                        disabled={lookingUpBarcode}
                        onClick={() => setShowBarcodeScanner(true)}
                      >
                        <IconBarcode size={14} />
                        <span>{lookingUpBarcode ? "Looking up..." : "Scan"}</span>
                      </button>
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={parsingLabelPhoto}
                        onClick={() => labelPhotoInputRef.current?.click()}
                      >
                        <IconCamera size={13} />
                        <span>{parsingLabelPhoto ? "Scanning..." : "Label Photo"}</span>
                      </button>
                    </div>

                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: "0.77rem",
                        fontWeight: 600,
                        color: "var(--text-secondary)",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={quickSaveToPantry}
                        onChange={(e) => setQuickSaveToPantry(e.target.checked)}
                      />
                      <span>Save to Pantry</span>
                    </label>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1.8fr 1fr", gap: 8 }}>
                    <label className="cb-field-label">
                      <span>Food Name</span>
                      <input
                        type="text"
                        className="cb-input"
                        placeholder="e.g. Cafe Wrap"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Serving (g)</span>
                      <input
                        type="number"
                        className="cb-input"
                        value={customServingG}
                        onChange={(e) => setCustomServingG(e.target.value)}
                      />
                    </label>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
                    <label className="cb-field-label">
                      <span>Calories</span>
                      <input
                        type="number"
                        className="cb-input"
                        placeholder={kcalPlaceholder}
                        value={customKcal}
                        onChange={(e) => setCustomKcal(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Protein (g)</span>
                      <input
                        type="number"
                        className="cb-input"
                        placeholder="0"
                        value={customProtein}
                        onChange={(e) => setCustomProtein(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Carbs (g)</span>
                      <input
                        type="number"
                        className="cb-input"
                        placeholder="0"
                        value={customCarbs}
                        onChange={(e) => setCustomCarbs(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Fat (g)</span>
                      <input
                        type="number"
                        className="cb-input"
                        placeholder="0"
                        value={customFat}
                        onChange={(e) => setCustomFat(e.target.value)}
                      />
                    </label>
                  </div>

                  {customAtwater.hasMacroMismatch && (
                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{
                        borderColor: "var(--phase-cut)",
                        color: "var(--phase-cut)",
                      }}
                      onClick={() => setCustomKcal(String(customAtwater.atwaterKcal))}
                    >
                      Macros ≈ {customAtwater.atwaterKcal} kcal · Use
                    </button>
                  )}

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
                    <button
                      type="button"
                      className="cb-cta-block"
                      style={{ flex: 1 }}
                      disabled={!customName.trim() || customAtwater.effectiveCalories <= 0}
                      onClick={
                        quickSaveToPantry
                          ? handleSaveCustomFoodAndLog
                          : handleQuickKcalLogOnly
                      }
                    >
                      Log Meal
                    </button>
                    {!quickSaveToPantry && (
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={!customName.trim() || customAtwater.effectiveCalories <= 0}
                        onClick={handleSaveCustomFoodAndLog}
                      >
                        Save to Pantry & Log
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ACTIVITY "+ LOG" MODAL SHEET WITH CANCEL                              */}
      {/* ===================================================================== */}
      {showActivityComposer && (
        <div
          className="cb-modal-backdrop"
          onClick={() => setShowActivityComposer(false)}
        >
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "0.96rem" }}>Log Activity</h3>
              <button
                type="button"
                className="cb-icon-btn"
                aria-label="Close activity logger"
                onClick={() => setShowActivityComposer(false)}
              >
                ✕
              </button>
            </div>

            <div className="cb-tag-row" style={{ paddingRight: 0, flexWrap: "wrap" }}>
              {ACTIVITY_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  className="cb-tag"
                  data-active={actType === opt.type}
                  onClick={() => {
                    setActType(opt.type);
                    setActBurnOverride(null);
                  }}
                >
                  <ActivityGlyph type={opt.type} size={14} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            <div className="cb-seg-tabs">
              {(
                [
                  ["easy", "Easy"],
                  ["moderate", "Mod"],
                  ["vigorous", "Hard"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className="cb-seg-btn"
                  data-active={actIntensity === val}
                  onClick={() => {
                    setActIntensity(val);
                    setActBurnOverride(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: ACTIVITY_OPTIONS.find((o) => o.type === actType)
                  ?.hasDistance
                  ? "1fr 1fr 1fr"
                  : "1fr 1fr",
                gap: 8,
              }}
            >
              <label className="cb-field-label">
                <span>Minutes</span>
                <input
                  type="number"
                  min={1}
                  className="cb-input"
                  value={actMinutes}
                  onChange={(e) => {
                    setActMinutes(e.target.value);
                    setActBurnOverride(null);
                  }}
                />
              </label>

              {ACTIVITY_OPTIONS.find((o) => o.type === actType)?.hasDistance && (
                <label className="cb-field-label">
                  <span>km (opt)</span>
                  <input
                    type="number"
                    step="0.1"
                    className="cb-input"
                    placeholder="—"
                    value={actDistanceKm}
                    onChange={(e) => {
                      setActDistanceKm(e.target.value);
                      setActBurnOverride(null);
                    }}
                  />
                </label>
              )}

              <label className="cb-field-label">
                <span>Est. Burn (kcal)</span>
                <input
                  type="number"
                  min={0}
                  className="cb-input"
                  value={actBurnOverride ?? String(autoEstimatedActivityKcal)}
                  onChange={(e) => setActBurnOverride(e.target.value)}
                />
              </label>
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setShowActivityComposer(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="cb-cta-block"
                style={{ flex: 1 }}
                onClick={handleAddExtraActivity}
              >
                Add Activity
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* HOW CUTBULK WORKS — QUICK GUIDE MODAL (?)                             */}
      {/* ===================================================================== */}
      {showGuideModal && (
        <div
          className="cb-modal-backdrop"
          onClick={() => setShowGuideModal(false)}
        >
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "0.98rem" }}>How LeanLift Works</h3>
              <button
                type="button"
                className="cb-icon-btn"
                aria-label="Close guide"
                onClick={() => setShowGuideModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="cb-list">
              <div className="cb-list-row">
                <div className="cb-glyph-box">
                  <IconFlame size={16} />
                </div>
                <div className="cb-row-main">
                  <div className="cb-row-title">1. Goal & Adaptive Burn</div>
                  <div className="cb-muted">
                    Daily kcal & protein adapt to BMR, lift days & cardio.
                  </div>
                </div>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    setShowGuideModal(false);
                    syncGoalFormFromState(appState, ledger.currentWeightKg);
                    setSettingsTab("goal");
                    setShowSettings(true);
                  }}
                >
                  Open
                </button>
              </div>

              <div className="cb-list-row">
                <div className="cb-glyph-box">
                  <IconNutrition size={16} />
                </div>
                <div className="cb-row-main">
                  <div className="cb-row-title">2. Prepared Meals & Food API</div>
                  <div className="cb-muted">
                    Search USDA / OpenFoodFacts, batch-cook servings, or snap a photo.
                  </div>
                </div>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    setShowGuideModal(false);
                    setActiveTab("today");
                    openLogSheet({ tab: "search" });
                  }}
                >
                  Open
                </button>
              </div>

              <div className="cb-list-row">
                <div className="cb-glyph-box">
                  <IconPlan size={16} />
                </div>
                <div className="cb-row-main">
                  <div className="cb-row-title">3. Weekly Plan & Hevy Sync</div>
                  <div className="cb-muted">
                    Map lift weekdays and sync muscle-retaining sets to Hevy.
                  </div>
                </div>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    setShowGuideModal(false);
                    setActiveTab("plan");
                  }}
                >
                  Open
                </button>
              </div>

              <div className="cb-list-row">
                <div className="cb-glyph-box">
                  <IconTrend size={16} />
                </div>
                <div className="cb-row-main">
                  <div className="cb-row-title">4. Progress & Weigh-Ins</div>
                  <div className="cb-muted">
                    Track smoothed weight trend vs. plan and 7-day compliance.
                  </div>
                </div>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => {
                    setShowGuideModal(false);
                    setActiveTab("progress");
                  }}
                >
                  Open
                </button>
              </div>
            </div>

            {appState.phaseConfig.setupChecklistDismissed && setupDoneCount < 4 && (
              <button
                type="button"
                className="cb-action-btn"
                style={{ width: "100%" }}
                onClick={() => {
                  commitState((prev) => ({
                    ...prev,
                    phaseConfig: {
                      ...prev.phaseConfig,
                      setupChecklistDismissed: false,
                    },
                  }));
                  setSetupExpanded(true);
                  setShowGuideModal(false);
                  setActiveTab("today");
                }}
              >
                Show Setup Checklist ({setupDoneCount}/4)
              </button>
            )}

            <button
              type="button"
              className="cb-cta-block"
              onClick={() => {
                setShowGuideModal(false);
                syncGoalFormFromState(appState, ledger.currentWeightKg);
                setOnboardingStep(1);
                setShowOnboardingModal(true);
              }}
            >
              Re-open Setup Wizard
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* RE-OPENABLE 3-STEP GOAL ONBOARDING WIZARD MODAL                       */}
      {/* ===================================================================== */}
      {showOnboardingModal && (
        <div
          className="cb-modal-backdrop"
          onClick={() => setShowOnboardingModal(false)}
        >
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            {renderGoalOnboardingCard(true)}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FULL-HEIGHT 4-TAB SETTINGS SHEET (Goal · Foods · Hevy · Data)         */}
      {/* ===================================================================== */}
      {showSettings && (
        <div className="cb-modal-backdrop" onClick={closeSettingsModal}>
          <div className="cb-sheet-full" onClick={(e) => e.stopPropagation()}>
            <div className="cb-sheet-header">
              <div className="cb-row-between">
                <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Settings</h3>
                <button
                  type="button"
                  className="cb-icon-btn"
                  aria-label="Close settings"
                  onClick={closeSettingsModal}
                >
                  ✕
                </button>
              </div>

              <div className="cb-seg-4" role="tablist" aria-label="Settings tabs">
                {(
                  [
                    ["goal", "Goal"],
                    ["foods", "Foods"],
                    ["hevy", "Hevy"],
                    ["data", "Data"],
                  ] as const
                ).map(([tId, label]) => (
                  <button
                    key={tId}
                    type="button"
                    role="tab"
                    aria-selected={settingsTab === tId}
                    className="cb-seg-btn"
                    style={{ fontSize: "0.75rem", padding: "6px 4px" }}
                    data-active={settingsTab === tId}
                    onClick={() => {
                      setSettingsTab(tId);
                      setConfirmResetData(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-sheet-body">
              {/* SETTINGS TAB 1: GOAL & CURRENT WEIGHT CHECK-IN */}
              {settingsTab === "goal" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 9,
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--border-line)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div className="cb-row-between">
                      <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>
                        Current Weight Check-In ({unit})
                      </span>
                      <span className="cb-muted">
                        {hevyConnected ? "Syncs to Hevy" : dateLabel}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        step="0.1"
                        className="cb-input"
                        style={{ flex: 1, background: "var(--bg-card)" }}
                        aria-label={`Current weight (${unit})`}
                        value={checkInWeightInput}
                        onChange={(e) => setCheckInWeightInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => void handleCheckInWeight()}
                      >
                        Check In
                      </button>
                    </div>
                  </div>

                  <div className="cb-row-between" style={{ flexWrap: "wrap" }}>
                    <span className="cb-muted">
                      Ongoing weight syncs automatically from Hevy.
                    </span>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => {
                          closeSettingsModal();
                          setShowGuideModal(true);
                        }}
                      >
                        Quick Guide
                      </button>
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => {
                          closeSettingsModal();
                          setOnboardingStep(1);
                          setShowOnboardingModal(true);
                        }}
                      >
                        Wizard
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                    <label className="cb-field-label">
                      <span>Start ({unit})</span>
                      <input
                        type="number"
                        step="0.1"
                        className="cb-input"
                        value={goalStartInput}
                        onChange={(e) => setGoalStartInput(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Goal ({unit})</span>
                      <input
                        type="number"
                        step="0.1"
                        className="cb-input"
                        value={goalTargetInput}
                        onChange={(e) => setGoalTargetInput(e.target.value)}
                      />
                    </label>
                    <label className="cb-field-label">
                      <span>Months</span>
                      <input
                        type="number"
                        min={1}
                        max={24}
                        className="cb-input"
                        value={goalMonthsInput}
                        onChange={(e) => setGoalMonthsInput(e.target.value)}
                      />
                    </label>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        unit === "lbs" ? "0.85fr 1.3fr 0.95fr" : "repeat(3, 1fr)",
                      gap: 8,
                    }}
                  >
                    <label className="cb-field-label">
                      <span>Age</span>
                      <input
                        type="number"
                        min={18}
                        max={100}
                        className="cb-input"
                        value={goalAgeInput}
                        onChange={(e) => setGoalAgeInput(e.target.value)}
                      />
                    </label>
                    {renderHeightField()}
                    <label className="cb-field-label">
                      <span>Sex</span>
                      <select
                        className="cb-select"
                        value={goalSex}
                        onChange={(e) => setGoalSex(e.target.value as BiologicalSex)}
                      >
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="unspecified">Other</option>
                      </select>
                    </label>
                  </div>

                  <div className="cb-field-label">
                    <div className="cb-row-between">
                      <span>Lift Schedule ({goalLiftWeekdays.length}d/wk)</span>
                      <div style={{ display: "inline-flex", gap: 4 }}>
                        {([45, 60, 75] as const).map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            className="cb-tag"
                            style={{ padding: "2px 7px", fontSize: "0.7rem" }}
                            data-active={goalSessionCap === cap}
                            onClick={() => setGoalSessionCap(cap)}
                          >
                            {cap}m
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="cb-weekday-pills">
                      {WEEKDAY_KEYS.map((wk) => (
                        <button
                          key={wk}
                          type="button"
                          className="cb-weekday-pill"
                          data-active={goalLiftWeekdays.includes(wk)}
                          onClick={() => handleToggleGoalWeekday(wk)}
                        >
                          {WEEKDAY_SINGLE_LETTERS[wk]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="cb-field-label">
                    <span>Daily Activity Baseline</span>
                    <select
                      className="cb-select"
                      value={goalActivity}
                      onChange={(e) =>
                        setGoalActivity(e.target.value as DailyActivityLevel)
                      }
                    >
                      <option value="sedentary">Sedentary (Desk)</option>
                      <option value="lightly_active">Lightly Active</option>
                      <option value="moderately_active">Moderately Active</option>
                      <option value="very_active">Very Active</option>
                    </select>
                  </label>

                  <div className="cb-row-between">
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      {(["kg", "lbs"] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          className="cb-tag"
                          data-active={unit === u}
                          onClick={() => handleChangeWeightUnit(u)}
                        >
                          {u.toUpperCase()}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
                    >
                      {theme === "light" ? <IconMoon size={14} /> : <IconSun size={14} />}
                      <span>{theme === "light" ? "Dark" : "Light"}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="cb-cta-block"
                    onClick={() => handleCommitGoalPlan(false)}
                  >
                    Save Goal
                  </button>
                </div>
              )}

              {/* SETTINGS TAB 2: FOODS (Prepared Meals + Labeled Pantry Stock / Barcode / Label Photo) */}
              {settingsTab === "foods" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div>
                    <div className="cb-row-between" style={{ marginBottom: 6 }}>
                      <span style={{ fontSize: "0.83rem", fontWeight: 700 }}>
                        Prepared Meals ({appState.recipes.length})
                      </span>
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => {
                          if (showSettingsPrepForm) {
                            resetPreparedMealBuilder();
                            setShowSettingsPrepForm(false);
                          } else {
                            resetPreparedMealBuilder();
                            setShowSettingsPrepForm(true);
                          }
                        }}
                      >
                        <IconPlus size={12} />
                        <span>{showSettingsPrepForm ? "Close" : "New"}</span>
                      </button>
                    </div>

                    {showSettingsPrepForm && renderPreparedMealBuilder(false)}

                    {appState.recipes.length === 0 ? (
                      <div className="cb-muted">No prepared meals saved yet.</div>
                    ) : (
                      <div className="cb-list">
                        {appState.recipes.map((r) => {
                          const snap = recipeServingNutrients(r, appState.utensils);
                          const isPinnedToday = isRecipePreparedOnDate(r, activeDateKey);
                          return (
                            <div key={r.id} className="cb-list-row" style={{ padding: "6px 0" }}>
                              <div className="cb-row-main">
                                <div className="cb-row-title" style={{ fontSize: "0.81rem" }}>
                                  {r.name}
                                </div>
                                <div className="cb-muted">
                                  1 serving · {Math.round(snap.calories)} kcal ·{" "}
                                  {Math.round(snap.proteinG)}g P
                                </div>
                              </div>
                              <div className="cb-row-actions">
                                <button
                                  type="button"
                                  className="cb-tag"
                                  style={{ padding: "4px 7px", fontSize: "0.7rem" }}
                                  data-active={isPinnedToday}
                                  onClick={() => handleToggleRecipeCookedToday(r.id)}
                                >
                                  {isPinnedToday ? "✓ Today" : "Today"}
                                </button>
                                <button
                                  type="button"
                                  className="cb-step-btn"
                                  aria-label="Edit prepared meal"
                                  onClick={() => {
                                    handleEditPreparedMeal(r);
                                    setShowSettingsPrepForm(true);
                                  }}
                                >
                                  <IconEdit size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="cb-step-btn"
                                  aria-label="Delete prepared meal"
                                  onClick={() => handleDeletePreparedMeal(r.id)}
                                >
                                  <IconTrash size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Sub-Section 2: Bowls & Containers */}
                  <div style={{ borderTop: "1px solid var(--border-line)", paddingTop: 10 }}>
                    <div className="cb-row-between" style={{ marginBottom: 6, flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: "0.83rem",
                          fontWeight: 700,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <IconBowl size={14} />
                        <span>Bowls & Containers ({appState.utensils.length})</span>
                      </span>
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={estimatingBowlPhoto}
                        onClick={() => bowlPhotoInputRef.current?.click()}
                      >
                        <IconCamera size={13} />
                        <span>{estimatingBowlPhoto ? "Estimating..." : "Bowl Photo"}</span>
                      </button>
                    </div>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
                      {SETTINGS_BOWL_PRESETS.map((preset) => {
                        const alreadyAdded = appState.utensils.some(
                          (u) => u.id === preset.id
                        );
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className="cb-tag"
                            style={{ padding: "4px 8px", fontSize: "0.73rem" }}
                            data-active={alreadyAdded}
                            disabled={alreadyAdded}
                            onClick={() => handleAddSettingsPresetBowl(preset)}
                          >
                            {alreadyAdded
                              ? `✓ ${preset.volumeMl}ml ${preset.name}`
                              : preset.settingsChipLabel}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.35fr 1fr 0.9fr",
                        gap: 6,
                        marginBottom: 6,
                      }}
                    >
                      <label className="cb-field-label">
                        <span>Bowl / Container Name</span>
                        <input
                          type="text"
                          className="cb-input"
                          placeholder="e.g. Ceramic Bowl"
                          value={bowlNameInput}
                          onChange={(e) => setBowlNameInput(e.target.value)}
                        />
                      </label>
                      <label className="cb-field-label">
                        <span>Type</span>
                        <select
                          className="cb-select"
                          value={bowlTypeInput}
                          onChange={(e) =>
                            setBowlTypeInput(
                              e.target.value as
                                | "bowl"
                                | "meal_prep_box"
                                | "plate"
                                | "cup"
                                | "shaker"
                            )
                          }
                        >
                          {UTENSIL_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="cb-field-label">
                        <span>
                          Size (ml) · ≈{" "}
                          {(
                            Math.max(0, Number.parseFloat(bowlVolumeInput) || 0) /
                            240
                          ).toFixed(1)}{" "}
                          cups
                        </span>
                        <input
                          type="number"
                          min={30}
                          max={4000}
                          className="cb-input"
                          value={bowlVolumeInput}
                          onChange={(e) => {
                            setBowlVolumeInput(e.target.value);
                            setBowlCalibrationMode("water_measured");
                          }}
                        />
                      </label>
                    </div>

                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{ width: "100%", marginBottom: 8 }}
                      disabled={
                        !bowlNameInput.trim() ||
                        (Number.parseFloat(bowlVolumeInput) || 0) < 30
                      }
                      onClick={handleAddCustomBowl}
                    >
                      <IconPlus size={13} />
                      <span>Add Bowl / Container</span>
                    </button>

                    {appState.utensils.length === 0 ? (
                      <div className="cb-muted">
                        No custom bowls saved yet — tap a preset or add your bowl size in ml.
                      </div>
                    ) : (
                      <div className="cb-list">
                        {appState.utensils.map((u) => (
                          <div
                            key={u.id}
                            className="cb-list-row"
                            style={{ padding: "6px 0" }}
                          >
                            <div className="cb-row-main">
                              <div
                                className="cb-row-title"
                                style={{ fontSize: "0.81rem" }}
                              >
                                {u.name}
                              </div>
                              <div className="cb-muted">
                                {Math.round(u.volumeMl)} ml (
                                {(u.volumeMl / 240).toFixed(1)} cups)
                              </div>
                            </div>
                            <button
                              type="button"
                              className="cb-step-btn"
                              aria-label={`Delete ${u.name}`}
                              onClick={() => handleDeleteUtensil(u.id)}
                            >
                              <IconTrash size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Sub-Section 3: Pantry Foods */}
                  <div style={{ borderTop: "1px solid var(--border-line)", paddingTop: 10 }}>
                    <div style={{ fontSize: "0.83rem", fontWeight: 700, marginBottom: 6 }}>
                      Pantry Foods ({appState.brands.length})
                    </div>

                    {/* Live Generic Food API Search to Stock Pantry */}
                    <div style={{ marginBottom: 8 }}>
                      <input
                        type="text"
                        className="cb-input"
                        placeholder="Search USDA & OpenFoodFacts to stock pantry..."
                        value={pantrySearchQuery}
                        onChange={(e) => setPantrySearchQuery(e.target.value)}
                      />
                      {searchingPantryApi && pantryApiResults.length === 0 && (
                        <div className="cb-muted" style={{ marginTop: 4 }}>
                          Searching food inventory...
                        </div>
                      )}
                      {pantrySearchQuery.trim().length >= 2 &&
                        pantryApiResults.length > 0 && (
                          <div
                            style={{
                              marginTop: 6,
                              maxHeight: 150,
                              overflowY: "auto",
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                            }}
                          >
                            {pantryApiResults.map((inv) => {
                              const targetId = toOnlineBrandId(inv.id);
                              const alreadyStocked = appState.brands.some(
                                (b) => b.id === targetId
                              );
                              return (
                                <div
                                  key={inv.id}
                                  className="cb-row-between"
                                  style={{
                                    padding: "6px 8px",
                                    borderRadius: 7,
                                    background: "var(--bg-subtle)",
                                    fontSize: "0.76rem",
                                  }}
                                >
                                  <span
                                    style={{
                                      minWidth: 0,
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {inv.brandName ? `${inv.brandName} · ` : ""}
                                    {inv.name} ({Math.round(inv.nutrientsPerServing.calories)} kcal)
                                  </span>
                                  <button
                                    type="button"
                                    className="cb-action-btn"
                                    style={{ padding: "3px 8px", fontSize: "0.72rem", flexShrink: 0 }}
                                    disabled={alreadyStocked}
                                    onClick={() => handleStockApiItemInPantry(inv)}
                                  >
                                    {alreadyStocked ? "✓ Stocked" : "+ Stock"}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                    </div>

                    {/* Compact Barcode Lookup + Camera Scan + Label Photo Upload Row */}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="cb-input"
                        style={{ flex: "1 1 130px" }}
                        placeholder="UPC / EAN barcode..."
                        value={barcodeInput}
                        onChange={(e) => setBarcodeInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={lookingUpBarcode}
                        onClick={() => void handleBarcodeLookup()}
                      >
                        <IconBarcode size={14} />
                        <span>{lookingUpBarcode ? "..." : "Lookup"}</span>
                      </button>
                      <button
                        type="button"
                        className="cb-action-btn"
                        data-testid="btn-pantry-barcode-scan"
                        disabled={lookingUpBarcode}
                        onClick={() => setShowBarcodeScanner(true)}
                      >
                        <IconCamera size={13} />
                        <span>Scan</span>
                      </button>
                      <button
                        type="button"
                        className="cb-action-btn"
                        disabled={parsingLabelPhoto}
                        onClick={() => labelPhotoInputRef.current?.click()}
                      >
                        <IconCamera size={13} />
                        <span>{parsingLabelPhoto ? "..." : "Label Photo"}</span>
                      </button>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "1.8fr 1fr", gap: 6, marginBottom: 6 }}>
                      <label className="cb-field-label">
                        <span>Food Name</span>
                        <input
                          type="text"
                          className="cb-input"
                          placeholder="e.g. Greek Yogurt"
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                        />
                      </label>
                      <label className="cb-field-label">
                        <span>Serving (g)</span>
                        <input
                          type="number"
                          className="cb-input"
                          value={customServingG}
                          onChange={(e) => setCustomServingG(e.target.value)}
                        />
                      </label>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 8 }}>
                      <label className="cb-field-label">
                        <span>Calories</span>
                        <input
                          type="number"
                          className="cb-input"
                          placeholder={kcalPlaceholder}
                          value={customKcal}
                          onChange={(e) => setCustomKcal(e.target.value)}
                        />
                      </label>
                      <label className="cb-field-label">
                        <span>Protein (g)</span>
                        <input
                          type="number"
                          className="cb-input"
                          placeholder="0"
                          value={customProtein}
                          onChange={(e) => setCustomProtein(e.target.value)}
                        />
                      </label>
                      <label className="cb-field-label">
                        <span>Carbs (g)</span>
                        <input
                          type="number"
                          className="cb-input"
                          placeholder="0"
                          value={customCarbs}
                          onChange={(e) => setCustomCarbs(e.target.value)}
                        />
                      </label>
                      <label className="cb-field-label">
                        <span>Fat (g)</span>
                        <input
                          type="number"
                          className="cb-input"
                          placeholder="0"
                          value={customFat}
                          onChange={(e) => setCustomFat(e.target.value)}
                        />
                      </label>
                    </div>
                    {customAtwater.hasMacroMismatch && (
                      <button
                        type="button"
                        className="cb-action-btn"
                        style={{
                          width: "100%",
                          marginBottom: 8,
                          borderColor: "var(--phase-cut)",
                          color: "var(--phase-cut)",
                        }}
                        onClick={() => setCustomKcal(String(customAtwater.atwaterKcal))}
                      >
                        Macros ≈ {customAtwater.atwaterKcal} kcal · Use
                      </button>
                    )}
                    <button
                      type="button"
                      className="cb-action-btn"
                      style={{ width: "100%", marginBottom: 8 }}
                      disabled={!customName.trim() || customAtwater.effectiveCalories <= 0}
                      onClick={handleSaveCustomFoodToPantryOnly}
                    >
                      <IconPlus size={13} />
                      <span>Add Pantry Food</span>
                    </button>

                    <div className="cb-list">
                      {appState.brands.map((b) => {
                        const kcal = Math.round(
                          (b.nutrientsPer100g.calories * b.servingGrams) / 100
                        );
                        const p = Math.round(
                          (b.nutrientsPer100g.proteinG * b.servingGrams) / 100
                        );
                        return (
                          <div key={b.id} className="cb-list-row" style={{ padding: "6px 0" }}>
                            <div className="cb-row-main">
                              <div className="cb-row-title" style={{ fontSize: "0.81rem" }}>
                                {b.productName}
                              </div>
                              <div className="cb-muted">
                                {Math.round(b.servingGrams)}g · {kcal} kcal · {p}g P
                              </div>
                            </div>
                            <button
                              type="button"
                              className="cb-step-btn"
                              aria-label="Delete pantry food"
                              onClick={() => handleDeletePantryBrand(b.id)}
                            >
                              <IconTrash size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* SETTINGS TAB 3: HEVY */}
              {settingsTab === "hevy" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="cb-muted">
                    Connect Hevy to sync workouts, body weight, routines, and meals across devices.
                  </div>

                  <div className="cb-row-between" style={{ flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                        {hevyConnected ? connectedHevyStatusLabel : "Hevy Sync"}
                      </div>
                      <div className="cb-muted">
                        {hevyConnected
                          ? `${appState.hevyWorkouts.length} lifts · ${appState.scaleEntries.length} weigh-ins`
                          : "Not connected"}
                      </div>
                    </div>

                    {hevyConnected ? (
                      <div style={{ display: "inline-flex", gap: 6 }}>
                        <button
                          type="button"
                          className="cb-action-btn"
                          disabled={hevySyncing}
                          onClick={() => void handleHevySync()}
                        >
                          <IconSync size={13} />
                          <span>{hevySyncing ? "Syncing..." : "Sync Now"}</span>
                        </button>
                        <button
                          type="button"
                          className="cb-action-btn"
                          onClick={async () => {
                            await fetch("/api/hevy/disconnect", {
                              method: "POST",
                            }).catch(() => {});
                            setHevyConnected(false);
                            hevyConnectedRef.current = false;
                            showNotice("Disconnected Hevy");
                          }}
                        >
                          Disconnect
                        </button>
                      </div>
                    ) : (
                      <a
                        href="/api/hevy/oauth/start"
                        className="cb-action-btn"
                        data-hevy="true"
                      >
                        Connect Hevy
                      </a>
                    )}
                  </div>

                  {appState.routineSnapshots.length > 0 && (
                    <div style={{ borderTop: "1px solid var(--border-line)", paddingTop: 10 }}>
                      <div className="cb-muted" style={{ marginBottom: 6 }}>
                        Routine Backups ({appState.routineSnapshots.length})
                      </div>
                      {appState.routineSnapshots.slice(0, 6).map((snap) => (
                        <div
                          key={snap.snapshotId}
                          className="cb-row-between"
                          style={{ padding: "4px 0", fontSize: "0.8rem" }}
                        >
                          <span>{snap.routineTitle}</span>
                          <button
                            type="button"
                            className="cb-action-btn"
                            onClick={async () => {
                              if (hevyConnected) {
                                await fetch("/api/hevy/routines/restore", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    snapshotId: snap.snapshotId,
                                    preMutationRoutine: snap.preMutationRoutine,
                                  }),
                                }).catch(() => {});
                              }
                              commitState((prev) => ({
                                ...prev,
                                hevyRoutines: prev.hevyRoutines.map((r) =>
                                  r.id === snap.hevyRoutineId
                                    ? snap.preMutationRoutine
                                    : r
                                ),
                              }));
                              showNotice("Restored backup");
                            }}
                          >
                            Restore
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* SETTINGS TAB 4: DATA & PRIVACY */}
              {settingsTab === "data" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div className="cb-muted">
                    Export a backup or copy a CB1 transfer code to move meals, prepared recipes, and goals between devices without losing data.
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={handleExportJsonBackup}
                    >
                      Export JSON Backup
                    </button>
                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={() => void handleCopyTransferCode()}
                    >
                      Copy Transfer Code
                    </button>
                  </div>

                  <div
                    style={{
                      borderTop: "1px solid var(--border-line)",
                      paddingTop: 10,
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <label className="cb-field-label">
                      <span>Import Backup / Transfer Code</span>
                      <textarea
                        rows={3}
                        className="cb-input"
                        style={{ resize: "vertical", fontFamily: "inherit" }}
                        placeholder="Paste CB1:... transfer code or JSON backup..."
                        value={importDataText}
                        onChange={(e) => setImportDataText(e.target.value)}
                      />
                    </label>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <input
                        ref={backupFileInputRef}
                        type="file"
                        accept="application/json,.json"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = () => {
                              handleImportBackupPayload(String(reader.result || ""));
                            };
                            reader.readAsText(file);
                          }
                          e.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => backupFileInputRef.current?.click()}
                      >
                        Choose .json File
                      </button>
                      <button
                        type="button"
                        className="cb-cta-block"
                        style={{ flex: 1 }}
                        disabled={!importDataText.trim()}
                        onClick={() => handleImportBackupPayload(importDataText)}
                      >
                        Import & Merge
                      </button>
                    </div>
                  </div>

                  <div
                    className="cb-row-between"
                    style={{
                      borderTop: "1px solid var(--border-line)",
                      paddingTop: 12,
                      fontSize: "0.78rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "inline-flex", gap: 14 }}>
                      <Link href="/privacy" style={{ color: "var(--text-muted)" }}>
                        Privacy
                      </Link>
                      <Link href="/terms" style={{ color: "var(--text-muted)" }}>
                        Terms
                      </Link>
                    </div>

                    {!confirmResetData ? (
                      <button
                        type="button"
                        className="cb-action-btn"
                        onClick={() => setConfirmResetData(true)}
                      >
                        Reset Local Data
                      </button>
                    ) : (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <button
                          type="button"
                          className="cb-danger-btn"
                          onClick={() => {
                            const fresh = {
                              ...createCleanAppState({ todayDateKey: todayKey }),
                              utensils: [],
                            };
                            isSamplePreviewRef.current = false;
                            setIsSamplePreview(false);
                            prePreviewStateRef.current = null;
                            clearOnboardingDraftStorage();
                            setAppState(fresh);
                            setSelectedDateOffset(0);
                            setOnboardingStep(1);
                            syncGoalFormFromState(fresh);
                            void localStore.saveState(fresh);
                            closeSettingsModal();
                            showNotice("Reset local data");
                          }}
                        >
                          Confirm Reset
                        </button>
                        <button
                          type="button"
                          className="cb-action-btn"
                          onClick={() => setConfirmResetData(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <WorkoutShareCardModal
        open={Boolean(shareCardWorkoutId && shareCardPayload)}
        payload={shareCardPayload}
        hevyConnected={hevyConnected}
        isSamplePreview={isSamplePreview}
        onClose={() => setShareCardWorkoutId(null)}
        onNotice={(msg) => showNotice(msg)}
        onUploaded={(wkId) => {
          commitState((prev) => ({
            ...prev,
            hevyWorkouts: prev.hevyWorkouts.map((wk) =>
              wk.id === wkId
                ? {
                    ...wk,
                    media: [
                      ...(wk.media ?? []),
                      { type: "image" as const, url: "hevy://uploaded-share-card" },
                    ],
                  }
                : wk
            ),
          }));
        }}
      />

      <WebBarcodeCameraModal
        open={showBarcodeScanner}
        initialBarcode={barcodeInput}
        onClose={() => setShowBarcodeScanner(false)}
        onDetected={(code) => {
          setBarcodeInput(code);
          void handleBarcodeLookup(code);
        }}
      />

      {/* Floating 3-Tab Bottom Dock (Today | Plan | Progress) */}
      <nav className="cb-bottom-dock" aria-label="Main navigation">
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "today"}
          onClick={() => setActiveTab("today")}
        >
          <IconToday size={15} />
          <span>Today</span>
        </button>
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "plan"}
          onClick={() => setActiveTab("plan")}
        >
          <IconPlan size={15} />
          <span>Plan</span>
        </button>
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "progress"}
          onClick={() => setActiveTab("progress")}
        >
          <IconTrend size={15} />
          <span>Progress</span>
        </button>
      </nav>
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path, Polyline, Rect, Text as SvgText } from "react-native-svg";
import Storage from "expo-sqlite/kv-store";
import {
  analyzeMealOfflineSmart,
  applyFreeFormCorrectionToDraft,
  calculateGenericInventoryItemServing,
  mapFoodRefToInventoryItem,
  parseFoodPrepTextOffline,
  type GenericFoodInventoryItem,
  type MealAnalysisInput,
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
  searchFoodReferences,
  solveMacroGapFromPantry,
  validateOrEstimateAtwaterCalories,
  type MacroSolverSuggestion,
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
  type SuggestedRoutineExerciseItem,
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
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
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyRoutine,
  type HevyWorkout,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type IngredientUnit,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type PantryPackId,
  type RecipeIngredient,
  type RoutineConversionPlan,
  type ScaleEntry,
  type UtensilType,
  type WeekdayKey,
  type WeightUnit,
} from "@cutbulk/shared";
import {
  appendDeletedRecordId,
  mergeCutBulkStates,
  stripPhotosForCloudSync,
} from "@cutbulk/storage";
import {
  BarcodeScannerModal,
  BottomToastBanner,
  BowlPortionPickerRow,
  BowlsManagerSection,
  buildReconcilingHeroEquation,
  captureAndAnalyzeMealPhoto,
  captureAndParseFoodPrepPhoto,
  captureAndParseLabelPhoto,
  DailyCalorieBalanceCard,
  decodeTransferCode,
  encodeTransferCode,
  EnergyBreakdownModal,
  FoodPrepImportCard,
  formatKcalWithCommas,
  lookupBarcodeFromApi,
  STARTER_BOWL_PRESETS,
  StrengthRetentionCard,
  WorkoutShareCardModal,
  type StarterBowlPreset,
  type WorkoutShareCardPayload,
} from "./mobileCameraAndTransfer";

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
  obSelectedBowlKeys?: string[];
  obCustomBowlName?: string;
  obCustomBowlMl?: string;
  unit: WeightUnit;
}

interface PersistedHevyMobileAuth {
  hevyToken?: string;
  hevyDevApiKey?: string;
  extraTemplates?: HevyExerciseTemplate[];
  exerciseHistoryById?: Record<string, HevyExerciseHistoryEntry[]>;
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
  { key: "pre_workout", label: "Pre-Lift" },
  { key: "lunch", label: "Lunch" },
  { key: "post_workout", label: "Post-Lift" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snack" },
];

const ALL_DISPLAY_SLOTS: Array<{ key: MealSlot; label: string }> = MEAL_SLOT_OPTIONS;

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
// Generic Food Inventory Local Fallback & Shared Key Helpers
// ---------------------------------------------------------------------------

function searchGenericFoodInventoryLocal(query: string, limit = 12): GenericFoodInventoryItem[] {
  const clean = query.replace(/\s+/g, " ").trim();
  if (clean.length < 2) {
    return FOOD_REFERENCE_DB.slice(0, Math.min(limit, 10)).map(mapFoodRefToInventoryItem);
  }
  return searchFoodReferences(clean).slice(0, limit).map(mapFoodRefToInventoryItem);
}

function makeFoodKey(sourceType: MealLogItem["sourceType"], sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

function isCoachPinnedNote(content: string): boolean {
  const trimmed = content.trim();
  return trimmed.startsWith("[LeanLift]") || trimmed.startsWith("[CutBulk AI]");
}

function formatCoachPinnedNote(rawNote: string): string {
  const trimmed = rawNote.trim();
  if (trimmed.startsWith("[LeanLift]") || trimmed.startsWith("[CutBulk AI]")) {
    return trimmed.replace(/^\[CutBulk AI\]/, "[LeanLift]");
  }
  return `[LeanLift] ${trimmed}`;
}

function formatSyncTimeHm(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatSignedWeeklyRate(weeklyKg: number, unit: WeightUnit): string {
  const raw = unit === "lbs" ? kgToLbs(weeklyKg) : weeklyKg;
  const clean = Object.is(raw, -0) ? 0 : round2(raw);
  return `${clean > 0 ? "+" : ""}${clean.toFixed(2)} ${unit}`;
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

function formatFillRatioLabel(ratio = 1): string {
  if (Math.abs(ratio - 0.5) < 0.04) return "½";
  if (Math.abs(ratio - 0.75) < 0.04) return "¾";
  if (Math.abs(ratio - 1) < 0.04) return "Full";
  if (Math.abs(ratio - 1.5) < 0.04) return "1.5×";
  return `${Math.round(ratio * 100)}%`;
}

function formatItemDisplayLabel(
  item: MealLogItem,
  utensils?: readonly HouseholdUtensil[]
): string {
  const baseName = item.name.replace(/\s*\([^)]*\)\s*$/, "");
  if (item.unit === "utensil") {
    const ut = item.utensilId
      ? utensils?.find((u) => u.id === item.utensilId)
      : undefined;
    const fillLbl = formatFillRatioLabel(item.fillRatio ?? 1);
    const qtyPrefix =
      Math.abs(item.confirmedQty - 1) > 0.02 ? `${round2(item.confirmedQty)}× ` : "";
    const bowlDesc = ut ? `${qtyPrefix}${fillLbl} ${ut.name}` : `${qtyPrefix}${fillLbl} bowl`;
    return `${baseName} (${bowlDesc})`;
  }
  const uText =
    item.unit === "g" || item.unit === "ml"
      ? `${round1(item.confirmedQty)}${item.unit}`
      : `${round2(item.confirmedQty)} ${item.unit}${item.confirmedQty === 1 ? "" : "s"}`;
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
    utensils: Array.isArray(raw.utensils) ? raw.utensils : [],
    recipes: Array.isArray(raw.recipes) ? raw.recipes : clean.recipes,
    brands: Array.isArray(raw.brands) ? raw.brands : clean.brands,
    mealLogs: Array.isArray(raw.mealLogs) ? raw.mealLogs : [],
    extraActivities: Array.isArray(raw.extraActivities) ? raw.extraActivities : [],
    habits: Array.isArray(raw.habits) ? raw.habits : [],
    hevyRoutines: Array.isArray(raw.hevyRoutines) ? raw.hevyRoutines : [],
    hevyWorkouts: Array.isArray(raw.hevyWorkouts) ? raw.hevyWorkouts : [],
    routineSnapshots: Array.isArray(raw.routineSnapshots) ? raw.routineSnapshots : [],
    lastHevySyncAt: typeof raw.lastHevySyncAt === "string" ? raw.lastHevySyncAt : undefined,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
    deletedRecordIds: Array.isArray(raw.deletedRecordIds) ? raw.deletedRecordIds : [],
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
  const [isSamplePreview, setIsSamplePreview] = useState(false);
  const isSamplePreviewRef = useRef(false);
  isSamplePreviewRef.current = isSamplePreview;
  const prePreviewStateRef = useRef<CutBulkAppState | null>(null);
  const [shareCardWorkout, setShareCardWorkout] = useState<HevyWorkout | null>(null);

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
  const [obSelectedBowlKeys, setObSelectedBowlKeys] = useState<string[]>([]);
  const [obCustomBowlName, setObCustomBowlName] = useState("");
  const [obCustomBowlMl, setObCustomBowlMl] = useState("");
  const [showQuickGuideModal, setShowQuickGuideModal] = useState(false);

  // Today -> Full-Screen 4-Tab Logging Modal (`Search` · `Prepared` · `Photo / Scan` · `Quick kcal`)
  const [activeMealSlot, setActiveMealSlot] = useState<MealSlot>("lunch");
  const [mealTimeHm, setMealTimeHm] = useState<string>(() => currentTimeHm());
  const [showLogModal, setShowLogModal] = useState(false);
  const [logModalTab, setLogModalTab] = useState<"search" | "prepared" | "photo" | "quick">(
    "search"
  );
  const [photoHintDraft, setPhotoHintDraft] = useState("");
  const [isAnalyzingMealPhoto, setIsAnalyzingMealPhoto] = useState(false);
  const [photoAnalysisNote, setPhotoAnalysisNote] = useState<string | null>(null);
  const [barcodeScanTarget, setBarcodeScanTarget] = useState<"log" | "pantry" | null>(null);
  const [showEnergyMathModal, setShowEnergyMathModal] = useState(false);
  const [setupChecklistExpanded, setSetupChecklistExpanded] = useState(false);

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
  const [customMealGrams, setCustomMealGrams] = useState("100");
  const [customMealKcal, setCustomMealKcal] = useState("");
  const [customMealProt, setCustomMealProt] = useState("");
  const [customMealCarb, setCustomMealCarb] = useState("");
  const [customMealFat, setCustomMealFat] = useState("");
  const [customMealSaveToPantry, setCustomMealSaveToPantry] = useState(true);
  const [isScanningLabel, setIsScanningLabel] = useState(false);

  // Prepared Meal Builder Modal ("Meals We Prepare")
  const [showPreparedMealModal, setShowPreparedMealModal] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [prepMealName, setPrepMealName] = useState("");
  const [prepCookingMethod, setPrepCookingMethod] = useState<CookingMethod>("saute");
  const [prepServingsMade, setPrepServingsMade] = useState("4");
  const [prepCookedToday, setPrepCookedToday] = useState(true);
  const [prepDefaultUtensilId, setPrepDefaultUtensilId] = useState<string | undefined>(
    undefined
  );
  const [prepImportText, setPrepImportText] = useState("");
  const [isImportingPrepPhoto, setIsImportingPrepPhoto] = useState(false);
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

  // Settings Modal (Goal | Foods | Hevy | Data)
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"goal" | "kitchen" | "hevy" | "data">("goal");
  const [generatedTransferCode, setGeneratedTransferCode] = useState("");
  const [importTransferCodeInput, setImportTransferCodeInput] = useState("");
  const [confirmResetLocalData, setConfirmResetLocalData] = useState(false);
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

  const [toast, setToast] = useState<{ text: string; onUndo?: () => void } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hevyTokenRef = useRef<string>("");
  hevyTokenRef.current = hevyToken;
  const cloudPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCloudStateRef = useRef<CutBulkAppState | null>(null);
  const pendingCloudTokenRef = useRef<string>("");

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

  const flashNotice = useCallback(
    (text: string, opts?: { durationMs?: number; onUndo?: () => void }) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({ text, onUndo: opts?.onUndo });
      const duration = opts?.onUndo ? 5000 : (opts?.durationMs ?? 2600);
      toastTimerRef.current = setTimeout(() => {
        setToast((cur) => (cur?.text === text ? null : cur));
      }, duration);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (cloudPushTimerRef.current) clearTimeout(cloudPushTimerRef.current);
    };
  }, []);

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
    setObSelectedBowlKeys(
      STARTER_BOWL_PRESETS.filter((preset) =>
        state.utensils.some(
          (ut) =>
            ut.id === preset.utensilId ||
            (ut.name.toLowerCase() === preset.name.toLowerCase() &&
              ut.volumeMl === preset.volumeMl)
        )
      ).map((p) => p.key)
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

  const flushCloudStatePush = useCallback(
    async (stateOverride?: CutBulkAppState, tokenOverride?: string) => {
      if (cloudPushTimerRef.current) {
        clearTimeout(cloudPushTimerRef.current);
        cloudPushTimerRef.current = null;
      }
      if (isSamplePreviewRef.current) {
        pendingCloudStateRef.current = null;
        pendingCloudTokenRef.current = "";
        return;
      }
      const stateToPush = stateOverride ?? pendingCloudStateRef.current;
      const activeJwt = tokenOverride || pendingCloudTokenRef.current || hevyTokenRef.current;
      pendingCloudStateRef.current = null;
      pendingCloudTokenRef.current = "";
      if (!stateToPush || !activeJwt) return;

      try {
        const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/state`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${activeJwt}`,
          },
          body: JSON.stringify({ state: stripPhotosForCloudSync(stateToPush) }),
        });
        if (res.status === 429) {
          flashNotice("Cloud sync paused until tomorrow — saved on device", {
            durationMs: 4200,
          });
        }
      } catch {
        // Offline edits remain safely persisted in local SQLite KV store
      }
    },
    [flashNotice]
  );

  const scheduleDebouncedCloudPush = useCallback(
    (nextState: CutBulkAppState, activeJwt: string) => {
      if (isSamplePreviewRef.current) return;
      pendingCloudStateRef.current = nextState;
      pendingCloudTokenRef.current = activeJwt;
      if (cloudPushTimerRef.current) {
        clearTimeout(cloudPushTimerRef.current);
      }
      cloudPushTimerRef.current = setTimeout(() => {
        void flushCloudStatePush();
      }, CUTBULK_NAMESPACE.quotaGuardrails.clientSyncDebounceMs);
    },
    [flushCloudStatePush]
  );

  function commitState(
    updater: (prev: CutBulkAppState) => CutBulkAppState,
    tokenForCloud?: string
  ) {
    setAppState((prev) => {
      const rawNext = updater(prev);
      const next: CutBulkAppState = {
        ...rawNext,
        updatedAt: new Date().toISOString(),
      };
      if (!isSamplePreviewRef.current) {
        void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        const activeJwt = tokenForCloud ?? hevyTokenRef.current;
        if (activeJwt) {
          scheduleDebouncedCloudPush(next, activeJwt);
        }
      }
      return next;
    });
  }

  const pullAndMergeCloudState = useCallback(
    async (token: string) => {
      if (isSamplePreviewRef.current) return;
      const cleanToken = token.trim();
      if (!cleanToken) return;
      try {
        const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/state`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${cleanToken}`,
          },
        });
        if (res.status === 429) {
          flashNotice("Cloud sync paused until tomorrow — saved on device", {
            durationMs: 4200,
          });
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          authenticated?: boolean;
          state?: Partial<CutBulkAppState> | null;
        };
        if (!data?.authenticated || !data.state || typeof data.state !== "object") {
          return;
        }
        if (isSamplePreviewRef.current) return;
        const remoteNormalized = normalizeHydratedState(data.state, todayKey);
        setAppState((prev) => {
          if (isSamplePreviewRef.current) return prev;
          const { merged, addedFromRemoteMeals } = mergeCutBulkStates(prev, remoteNormalized);
          void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(merged)).catch(
            () => {}
          );
          queueMicrotask(() => {
            syncDraftFormsFromState(merged);
            if (addedFromRemoteMeals > 0) {
              flashNotice(`Restored ${addedFromRemoteMeals} meals from cloud`, {
                durationMs: 3600,
              });
            }
          });
          return merged;
        });
      } catch {
        // Offline launch continues seamlessly with local device state
      }
    },
    [todayKey, syncDraftFormsFromState, flashNotice]
  );

  // Debounced Live Generic Food Inventory Search (/api/food-search) for Logging Modal -> Search
  useEffect(() => {
    const q = foodQuery.trim();
    if (!showLogModal || logModalTab !== "search" || q.length < 2) {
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
  }, [foodQuery, showLogModal, logModalTab]);

  // Debounced Live Generic Food Inventory Search (/api/food-search) for Prepared Meal Builder
  useEffect(() => {
    const q = prepIngQuery.trim();
    const isPrepSurfaceOpen =
      showPreparedMealModal || (showLogModal && logModalTab === "prepared");
    if (!isPrepSurfaceOpen || q.length < 2) {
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
  }, [prepIngQuery, showPreparedMealModal, showLogModal, logModalTab]);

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
      if (isSamplePreviewRef.current || appState.phaseConfig.onboardingCompleted) return;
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
        obSelectedBowlKeys,
        obCustomBowlName,
        obCustomBowlMl,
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
      obSelectedBowlKeys,
      obCustomBowlName,
      obCustomBowlMl,
    ]
  );

  // Persist Onboarding Draft on field edits while !onboardingCompleted
  useEffect(() => {
    if (!hydrated || isSamplePreview || appState.phaseConfig.onboardingCompleted) return;
    persistOnboardingDraftSnapshot();
  }, [hydrated, isSamplePreview, appState.phaseConfig.onboardingCompleted, persistOnboardingDraftSnapshot]);

  const handleSyncWithHevy = useCallback(
    async (opts?: { tokenOverride?: string; devApiKeyOverride?: string; silent?: boolean }) => {
      if (isSamplePreviewRef.current) {
        if (!opts?.silent) {
          flashNotice("Exit 14-day sample preview first to sync your Hevy account");
        }
        return;
      }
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
          if (Array.isArray(draftParsed.obSelectedBowlKeys)) {
            setObSelectedBowlKeys(draftParsed.obSelectedBowlKeys);
          }
          if (typeof draftParsed.obCustomBowlName === "string") {
            setObCustomBowlName(draftParsed.obCustomBowlName);
          }
          if (typeof draftParsed.obCustomBowlMl === "string") {
            setObCustomBowlMl(draftParsed.obCustomBowlMl);
          }
        }

        if (rawAuth) {
          const authParsed = JSON.parse(rawAuth) as PersistedHevyMobileAuth;
          if (authParsed.hevyToken) {
            setHevyToken(authParsed.hevyToken);
            hevyTokenRef.current = authParsed.hevyToken;
            void pullAndMergeCloudState(authParsed.hevyToken);
          }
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
  }, [todayKey, syncDraftFormsFromState, pullAndMergeCloudState]);

  // Listen for `cutbulk://auth?hevy_token=<JWT>&username=<user>&unit=<kg|lbs>` or `hevy_error=...`
  useEffect(() => {
    const consumeDeepLink = (url: string | null | undefined) => {
      if (!url) return;
      const params = parseQueryParamsFromUrl(url);
      if (params.hevy_error || url.includes("hevy_error=")) {
        flashNotice("Hevy sign-in cancelled — your draft was kept", { durationMs: 3600 });
        return;
      }
      if (!url.includes("hevy_token=")) return;
      const token = params.hevy_token?.trim();
      if (!token) return;

      if (isSamplePreviewRef.current) {
        const restored = prePreviewStateRef.current ?? createDefaultMobileState(todayKey);
        prePreviewStateRef.current = null;
        isSamplePreviewRef.current = false;
        setIsSamplePreview(false);
        setAppState(restored);
      }

      setHevyToken(token);
      hevyTokenRef.current = token;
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
      void pullAndMergeCloudState(token);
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
  }, [
    hevyDevApiKey,
    extraHevyTemplates,
    exerciseHistoryById,
    handleSyncWithHevy,
    pullAndMergeCloudState,
    flashNotice,
  ]);

  // Auto-Focus Cloud State Merge + Hevy Sync on App Foreground (throttled >= 60s), flush push on background
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "background" || nextAppState === "inactive") {
        if (pendingCloudStateRef.current) {
          void flushCloudStatePush();
        }
        return;
      }
      if (
        nextAppState === "active" &&
        isHevyConnected &&
        Date.now() - lastAutoSyncMsRef.current >= 60_000
      ) {
        lastAutoSyncMsRef.current = Date.now();
        if (hevyTokenRef.current) {
          void pullAndMergeCloudState(hevyTokenRef.current);
        }
        void handleSyncWithHevy({ silent: true });
      }
    });
    return () => {
      sub.remove();
    };
  }, [isHevyConnected, handleSyncWithHevy, pullAndMergeCloudState, flushCloudStatePush]);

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
        exerciseHistoryById,
      }),
    [appState, activeDateKey, mergedTemplatesById, exerciseHistoryById]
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

  function handleEnterSample14DayPreview() {
    if (!isSamplePreviewRef.current) {
      prePreviewStateRef.current = appState;
    }
    if (cloudPushTimerRef.current) {
      clearTimeout(cloudPushTimerRef.current);
      cloudPushTimerRef.current = null;
    }
    pendingCloudStateRef.current = null;
    pendingCloudTokenRef.current = "";
    isSamplePreviewRef.current = true;
    setIsSamplePreview(true);
    setReopenOnboarding(false);
    setMealDraftItems([]);
    setEditedWeekdayRows({});
    setAppState(buildSample14DayPreviewState(activeDateKey));
    setActiveTab("today");
    flashNotice("Exploring 14-day sample cut — nothing saved to your account");
  }

  function handleExitSample14DayPreview() {
    const restored = prePreviewStateRef.current ?? createDefaultMobileState(todayKey);
    prePreviewStateRef.current = null;
    isSamplePreviewRef.current = false;
    setIsSamplePreview(false);
    setMealDraftItems([]);
    setEditedWeekdayRows({});
    setShareCardWorkout(null);
    setAppState(restored);
    setObStep(1);
    setReopenOnboarding(Boolean(restored.phaseConfig.onboardingCompleted));
  }

  function handleCompleteOnboarding() {
    const { curKg, goalKg, weeks, age, height, rate } = onboardingPreview;
    const fi = cmToFeetInches(height);
    const customNameTrimmed = obCustomBowlName.trim();
    const customMlParsed = Math.round(Number.parseFloat(obCustomBowlMl) || 0);
    const hasCustomObBowl =
      (customNameTrimmed.length > 0 || customMlParsed >= 30) && customMlParsed <= 3500;

    const restoredBeforePreview = isSamplePreviewRef.current
      ? (prePreviewStateRef.current ?? createDefaultMobileState(todayKey))
      : null;
    if (isSamplePreviewRef.current) {
      prePreviewStateRef.current = null;
      isSamplePreviewRef.current = false;
      setIsSamplePreview(false);
    }

    commitState((rawPrev) => {
      const prev = restoredBeforePreview ?? rawPrev;
      const nowIso = new Date().toISOString();
      let nextRecipes = prev.recipes;
      let nextBrands = prev.brands;
      let nextPacks = prev.profile.activePantryPacks;

      const nextUtensils: HouseholdUtensil[] = [...prev.utensils];
      let nextDeletedIds = prev.deletedRecordIds ?? [];

      for (const bowlKey of obSelectedBowlKeys) {
        const preset = STARTER_BOWL_PRESETS.find((p) => p.key === bowlKey);
        if (!preset) continue;
        const alreadyExists = nextUtensils.some(
          (u) =>
            u.id === preset.utensilId ||
            (u.name.toLowerCase() === preset.name.toLowerCase() &&
              u.volumeMl === preset.volumeMl)
        );
        if (!alreadyExists) {
          nextUtensils.push({
            id: preset.utensilId,
            householdId: prev.profile.kitchenId,
            name: preset.name,
            utensilType: preset.utensilType,
            volumeMl: preset.volumeMl,
            defaultFillPct: preset.defaultFillPct,
            calibrationMode: "water_measured",
            visualSummary: preset.visualSummary,
            createdAt: nowIso,
          });
          nextDeletedIds = nextDeletedIds.filter((id) => id !== preset.utensilId);
        }
      }

      if (hasCustomObBowl) {
        const effMl =
          customMlParsed >= 30 ? customMlParsed : 450;
        const effName = customNameTrimmed || `Custom Bowl (${effMl}ml)`;
        nextUtensils.push({
          id: `ut_custom_${Date.now()}`,
          householdId: prev.profile.kitchenId,
          name: effName,
          utensilType: "bowl",
          volumeMl: effMl,
          defaultFillPct: 0.85,
          calibrationMode: "water_measured",
          visualSummary: `${effMl}ml custom bowl`,
          createdAt: nowIso,
        });
      }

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
        utensils: nextUtensils,
        deletedRecordIds: nextDeletedIds,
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
    setObCustomBowlName("");
    setObCustomBowlMl("");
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
    () => appState.recipes.filter((r) => isRecipePreparedOnDate(r, activeDateKey)),
    [appState.recipes, activeDateKey]
  );

  const yesterdayDateKey = useMemo(
    () => addDaysToDateKey(activeDateKey, -1),
    [activeDateKey]
  );

  const yesterdayRepeatCandidates = useMemo(() => {
    const raw = getYesterdayRepeatCandidates({
      mealLogs: appState.mealLogs,
      activeDateKey,
      yesterdayDateKey,
    });
    const activeSignatures = new Set(
      appState.mealLogs
        .filter((m) => m.dateKey === activeDateKey)
        .map(
          (m) =>
            `${m.mealSlot}|${m.items
              .map((i) => `${i.sourceType}:${i.sourceId}:${Math.round(i.nutrientsSnapshot.calories)}`)
              .join(",")}`
        )
    );
    return raw.filter((m) => {
      const sig = `${m.mealSlot}|${m.items
        .map((i) => `${i.sourceType}:${i.sourceId}:${Math.round(i.nutrientsSnapshot.calories)}`)
        .join(",")}`;
      return !activeSignatures.has(sig);
    });
  }, [appState.mealLogs, activeDateKey, yesterdayDateKey]);

  const quickFoodShortcuts = useMemo(() => {
    const preparedKeys = new Set(
      preparedTodayRecipes.map((r) => makeFoodKey("recipe", r.id))
    );
    const fromHistory = buildQuickFoodShortcuts({
      mealLogs: appState.mealLogs,
      habits: appState.habits,
      favoriteFoodKeys: appState.favoriteFoodKeys ?? [],
      mealSlot: activeMealSlot,
      limit: 16,
    }).map((sc) => {
      const hasValidUtensil =
        sc.lastItem.unit === "utensil" &&
        Boolean(sc.lastItem.utensilId) &&
        appState.utensils.some((u) => u.id === sc.lastItem.utensilId);
      return {
        ...sc,
        name: sc.name.replace(/\s*\([^)]*\)\s*$/, ""),
        lastItem: hasValidUtensil
          ? sc.lastItem
          : {
              ...sc.lastItem,
              utensilId: undefined,
              fillRatio: undefined,
              unit:
                sc.lastItem.unit === "utensil"
                  ? ("serving" as const)
                  : sc.lastItem.unit,
            },
      };
    });

    const seen = new Set(fromHistory.map((s) => s.key));
    const extras: RecentFoodShortcut[] = [];
    for (const favKey of appState.favoriteFoodKeys ?? []) {
      if (seen.has(favKey) || preparedKeys.has(favKey)) continue;
      const [srcType, srcId] = favKey.split(":") as [MealLogItem["sourceType"], string];
      if (srcType === "recipe") {
        const r = appState.recipes.find((x) => x.id === srcId);
        if (!r) continue;
        const snap = calculateRecipeServing({ recipe: r, quantity: 1, unit: "serving" });
        extras.push({
          key: favKey,
          sourceType: "recipe",
          sourceId: r.id,
          name: r.name,
          lastItem: {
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
          },
          calories: Math.round(snap.calories),
          proteinG: Math.round(snap.proteinG),
          carbsG: Math.round(snap.carbsG),
          fatG: Math.round(snap.fatG),
          isFavorite: true,
          frequency: 1,
          lastLoggedAt: r.updatedAt,
        });
      } else if (srcType === "brand") {
        const b = appState.brands.find((x) => x.id === srcId);
        if (!b) continue;
        const snap = calculateBrandServing({ brand: b, quantity: 1, unit: "serving" });
        extras.push({
          key: favKey,
          sourceType: "brand",
          sourceId: b.id,
          name: b.productName,
          lastItem: {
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
          },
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
        extras.push({
          key: favKey,
          sourceType: "reference",
          sourceId: ref.id,
          name: ref.name,
          lastItem: {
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
          },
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

    return [...extras, ...fromHistory]
      .filter((sc) => !preparedKeys.has(sc.key))
      .slice(0, 10);
  }, [
    appState.mealLogs,
    appState.habits,
    appState.favoriteFoodKeys,
    appState.recipes,
    appState.brands,
    appState.utensils,
    activeMealSlot,
    preparedTodayRecipes,
  ]);

  const mealDraftTotals = useMemo(
    () => aggregateMealNutrients(mealDraftItems),
    [mealDraftItems]
  );

  const solverRemainingKcal = useMemo(
    () => Math.round(ledger.recommendedIntakeKcal - (consumedKcal + mealDraftTotals.calories)),
    [ledger.recommendedIntakeKcal, consumedKcal, mealDraftTotals.calories]
  );

  const solverRemainingProteinG = useMemo(
    () =>
      round1(
        ledger.macroTargets.proteinG - (activeDateNutrients.proteinG + mealDraftTotals.proteinG)
      ),
    [ledger.macroTargets.proteinG, activeDateNutrients.proteinG, mealDraftTotals.proteinG]
  );

  const solverRemainingCarbsG = useMemo(
    () =>
      round1(
        Math.max(
          0,
          ledger.macroTargets.carbsG - (activeDateNutrients.carbsG + mealDraftTotals.carbsG)
        )
      ),
    [ledger.macroTargets.carbsG, activeDateNutrients.carbsG, mealDraftTotals.carbsG]
  );

  const closeRemainingMacroSuggestions = useMemo(() => {
    if (
      !showLogModal ||
      logModalTab !== "search" ||
      foodQuery.trim() !== "" ||
      activeDateNutrients.calories <= 0 ||
      solverRemainingProteinG < 10 ||
      solverRemainingKcal < 80 ||
      solverRemainingKcal > 1600
    ) {
      return [];
    }
    return solveMacroGapFromPantry({
      remainingCalories: solverRemainingKcal,
      remainingProteinG: solverRemainingProteinG,
      remainingCarbsG: solverRemainingCarbsG,
      recipes: appState.recipes,
      brands: appState.brands,
      limit: 3,
    });
  }, [
    showLogModal,
    logModalTab,
    foodQuery,
    activeDateNutrients.calories,
    solverRemainingProteinG,
    solverRemainingKcal,
    solverRemainingCarbsG,
    appState.recipes,
    appState.brands,
  ]);

  function handleStageMacroSolverSuggestion(sug: MacroSolverSuggestion) {
    const stamped = sug.items.map((it, idx) => ({
      ...it,
      id: `draft_solver_${Date.now()}_${idx}_${it.sourceId}`,
    }));
    setMealDraftItems((prev) => [...prev, ...stamped]);
    flashNotice(`Staged ${sug.label}`);
  }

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
          x.unit === incoming.unit &&
          (x.utensilId ?? "") === (incoming.utensilId ?? "") &&
          Math.abs((x.fillRatio ?? 1) - (incoming.fillRatio ?? 1)) < 0.04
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

  function recalculateMealItemForPortion(params: {
    item: MealLogItem;
    nextUnit: MealLogItem["unit"];
    nextQty: number;
    nextUtensilId?: string;
    nextFillRatio?: number;
    state: Pick<CutBulkAppState, "recipes" | "brands" | "utensils">;
  }): MealLogItem {
    const { item, nextUnit, state } = params;
    const safeQty = round2(
      Math.max(0.05, Number.isFinite(params.nextQty) ? params.nextQty : 1)
    );
    const utensil =
      nextUnit === "utensil" && params.nextUtensilId
        ? state.utensils.find((u) => u.id === params.nextUtensilId)
        : undefined;
    const fillRatio =
      nextUnit === "utensil" ? (params.nextFillRatio ?? 1) : undefined;

    let nutrientsSnapshot = item.nutrientsSnapshot;

    if (item.sourceType === "recipe") {
      const recipe = state.recipes.find((r) => r.id === item.sourceId);
      if (recipe) {
        if (nextUnit === "utensil" && utensil && recipe.yieldType === "pieces") {
          const totalIngGrams = recipe.ingredients.reduce(
            (sum, ing) => sum + (ing.grams || 0),
            0
          );
          const gramsPerPiece =
            totalIngGrams > 0
              ? totalIngGrams / Math.max(1, recipe.yieldAmount)
              : 0;
          const targetGrams = utensil.volumeMl * 0.85 * safeQty * (fillRatio ?? 1);
          const equivQty =
            gramsPerPiece > 20
              ? targetGrams / gramsPerPiece
              : safeQty * (fillRatio ?? 1);
          nutrientsSnapshot = calculateRecipeServing({
            recipe,
            quantity: equivQty,
            unit: "utensil",
            utensil,
            fillRatio: fillRatio ?? 1,
            applyModifier: item.modifierApplied,
          });
        } else {
          nutrientsSnapshot = calculateRecipeServing({
            recipe,
            quantity: safeQty,
            unit: nextUnit,
            utensil,
            fillRatio: fillRatio ?? 1,
            applyModifier: item.modifierApplied,
          });
        }
      }
    } else if (item.sourceType === "brand") {
      const brand = state.brands.find((b) => b.id === item.sourceId);
      if (brand) {
        nutrientsSnapshot = calculateBrandServing({
          brand,
          quantity: safeQty,
          unit: nextUnit,
          utensil,
          fillRatio: fillRatio ?? 1,
        });
      } else {
        const prevUt =
          item.unit === "utensil" && item.utensilId
            ? state.utensils.find((u) => u.id === item.utensilId)
            : undefined;
        const prevGrams =
          item.unit === "g" || item.unit === "ml"
            ? item.confirmedQty
            : item.unit === "utensil"
              ? (prevUt?.volumeMl ?? 400) *
                0.85 *
                item.confirmedQty *
                (item.fillRatio ?? 1)
              : item.confirmedQty * 100;
        const nextGrams =
          nextUnit === "g" || nextUnit === "ml"
            ? safeQty
            : nextUnit === "utensil" && utensil
              ? utensil.volumeMl * 0.85 * safeQty * (fillRatio ?? 1)
              : safeQty * 100;
        nutrientsSnapshot = scaleNutrients(
          item.nutrientsSnapshot,
          nextGrams / Math.max(1, prevGrams)
        );
      }
    } else {
      const ref = findFoodReferenceById(item.sourceId);
      if (ref) {
        nutrientsSnapshot = calculateReferenceServing({
          foodRef: ref,
          quantity: safeQty,
          unit: nextUnit,
          utensil,
          fillRatio: fillRatio ?? 1,
        });
      }
    }

    return {
      ...item,
      unit: nextUnit,
      utensilId: utensil ? utensil.id : undefined,
      fillRatio,
      confirmedQty: safeQty,
      userEdited: true,
      nutrientsSnapshot,
    };
  }

  function resolveDefaultStandardUnitForItem(
    item: MealLogItem,
    state: Pick<CutBulkAppState, "recipes" | "brands" | "utensils">
  ): { unit: MealLogItem["unit"]; qty: number } {
    if (item.sourceType === "reference") {
      const ref = findFoodReferenceById(item.sourceId);
      if (ref) {
        const inv = mapFoodRefToInventoryItem(ref);
        return {
          unit: inv.defaultUnit,
          qty: inv.defaultUnit === "g" ? inv.servingGrams : 1,
        };
      }
    }
    return { unit: "serving", qty: 1 };
  }

  function handleSelectDraftItemStandard(itemId: string) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const std = resolveDefaultStandardUnitForItem(it, appState);
        return recalculateMealItemForPortion({
          item: it,
          nextUnit: std.unit,
          nextQty: std.qty,
          state: appState,
        });
      })
    );
  }

  function handleSelectDraftItemBowl(itemId: string, utensil: HouseholdUtensil) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const nextFill = it.unit === "utensil" && it.fillRatio ? it.fillRatio : 1;
        return recalculateMealItemForPortion({
          item: it,
          nextUnit: "utensil",
          nextQty: 1,
          nextUtensilId: utensil.id,
          nextFillRatio: nextFill,
          state: appState,
        });
      })
    );
  }

  function handleSelectDraftItemFillRatio(
    itemId: string,
    fillRatio: 0.5 | 0.75 | 1 | 1.5
  ) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId || it.unit !== "utensil" || !it.utensilId) return it;
        return recalculateMealItemForPortion({
          item: it,
          nextUnit: "utensil",
          nextQty: it.confirmedQty,
          nextUtensilId: it.utensilId,
          nextFillRatio: fillRatio,
          state: appState,
        });
      })
    );
  }

  function handleScaleDraftItem(itemId: string, factor: number) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const nextQty = round2(Math.max(0.1, it.confirmedQty * factor));
        return recalculateMealItemForPortion({
          item: it,
          nextUnit: it.unit,
          nextQty,
          nextUtensilId: it.utensilId,
          nextFillRatio: it.fillRatio,
          state: appState,
        });
      })
    );
  }

  function handleToggleDraftItemUnit(itemId: string) {
    setMealDraftItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        if (it.unit === "g") {
          const std = resolveDefaultStandardUnitForItem(it, appState);
          const fallbackUnit = std.unit === "g" ? "serving" : std.unit;
          return recalculateMealItemForPortion({
            item: it,
            nextUnit: fallbackUnit,
            nextQty: 1,
            state: appState,
          });
        }
        let defaultGrams = 100;
        if (it.sourceType === "recipe") {
          defaultGrams = 250;
        } else if (it.sourceType === "brand") {
          const b = appState.brands.find((x) => x.id === it.sourceId);
          if (b) defaultGrams = b.servingGrams;
        } else {
          const ref = findFoodReferenceById(it.sourceId);
          if (ref) defaultGrams = mapFoodRefToInventoryItem(ref).servingGrams;
        }
        return recalculateMealItemForPortion({
          item: it,
          nextUnit: "g",
          nextQty: defaultGrams,
          state: appState,
        });
      })
    );
  }

  function buildMealAnalysisInput(
    overrides?: Partial<MealAnalysisInput>
  ): MealAnalysisInput {
    return {
      userId: appState.profile.userId,
      mealSlot: activeMealSlot,
      utensils: appState.utensils,
      recipes: appState.recipes,
      brands: appState.brands,
      habits: appState.habits,
      ...overrides,
    };
  }

  function openLogSheet(
    tab: "search" | "prepared" | "photo" | "quick" = "search",
    slotOverride?: MealSlot
  ) {
    if (slotOverride) {
      setActiveMealSlot(slotOverride);
    }
    setMealTimeHm(currentTimeHm());
    setLogModalTab(tab);
    setPhotoAnalysisNote(null);
    setShowLogModal(true);
  }

  async function handleMealPhotoCapture(source: "camera" | "library") {
    if (isAnalyzingMealPhoto) return;
    setIsAnalyzingMealPhoto(true);
    setPhotoAnalysisNote(null);
    try {
      const outcome = await captureAndAnalyzeMealPhoto({
        source,
        productionOrigin: PRODUCTION_WEB_ORIGIN,
        hevyToken: hevyToken || undefined,
        analysisInput: buildMealAnalysisInput({
          userHint: photoHintDraft.trim() || undefined,
        }),
      });
      if (outcome.status === "cancelled") {
        return;
      }
      if (outcome.status === "permission_denied") {
        flashNotice(outcome.message, { durationMs: 3400 });
        return;
      }
      if (outcome.result.items.length > 0) {
        setMealDraftItems((prev) => [...prev, ...outcome.result.items]);
        setPhotoAnalysisNote(outcome.result.reasoningSummary);
        flashNotice(
          `Added ${outcome.result.items.length} item${outcome.result.items.length === 1 ? "" : "s"} to draft`
        );
      } else {
        setPhotoAnalysisNote(
          "Could not match items automatically — describe your plate below or search."
        );
      }
    } finally {
      setIsAnalyzingMealPhoto(false);
    }
  }

  function handleApplyDraftCorrectionText() {
    if (!draftCorrectionText.trim()) return;
    const result = applyFreeFormCorrectionToDraft(
      mealDraftItems,
      draftCorrectionText,
      buildMealAnalysisInput()
    );
    setMealDraftItems(result.items);
    setDraftCorrectionText("");
    if (result.summary) flashNotice(result.summary);
  }

  function handleBuildDraftFromDescription() {
    const raw = describePhrase.trim();
    if (!raw) return;
    const parsed = analyzeMealOfflineSmart(buildMealAnalysisInput({ userHint: raw }));
    if (parsed.items.length > 0) {
      setMealDraftItems((prev) => [...prev, ...parsed.items]);
      setDescribePhrase("");
      setPhotoAnalysisNote(parsed.reasoningSummary);
      flashNotice(
        `Draft built (${parsed.items.length} item${parsed.items.length === 1 ? "" : "s"} · ${Math.round(parsed.totalNutrients.calories)} kcal)`
      );
      return;
    }
    setFoodQuery(raw);
    setDescribePhrase("");
    setLogModalTab("search");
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
      utensilId: it.unit === "utensil" ? it.utensilId : undefined,
      fillRatio: it.unit === "utensil" ? (it.fillRatio ?? 1) : undefined,
      name: formatItemDisplayLabel(it, appState.utensils),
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
    setPhotoHintDraft("");
    setPhotoAnalysisNote(null);
    setShowLogModal(false);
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
    const rawItem = shortcut.lastItem;
    const clonedItem: MealLogItem = {
      ...rawItem,
      id: `item_${Date.now()}`,
      name: formatItemDisplayLabel(rawItem, appState.utensils),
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
    setShowLogModal(false);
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
    setPrepDefaultUtensilId(undefined);
    setPrepImportText("");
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
    setPrepCookedToday(isRecipePreparedOnDate(recipe, activeDateKey));
    setPrepDefaultUtensilId(recipe.defaultUtensilId);
    setPrepImportText("");
    setPrepIngredients(recipe.ingredients);
    setPrepIngQuery("");
    setPrepIngUnit("g");
    setPrepIngQty("100");
    setShowPreparedMealModal(true);
  }

  function applyParsedFoodPrepDraft(draft: ParsedFoodPrepDraft) {
    setPrepMealName(draft.name);
    setPrepCookingMethod(draft.cookingMethod);
    setPrepServingsMade(String(Math.max(1, Math.round(draft.servings || 4))));
    if (draft.ingredients.length > 0) {
      setPrepIngredients(draft.ingredients);
    }
    flashNotice(
      `Auto-filled ${draft.ingredients.length} ingredient${
        draft.ingredients.length === 1 ? "" : "s"
      } (${draft.servings} servings)`
    );
  }

  function handleAutoFillPrepFromText() {
    const raw = prepImportText.trim();
    if (raw.length < 2) {
      flashNotice("Paste or type batch ingredients first, or snap a prep photo");
      return;
    }
    const draft = parseFoodPrepTextOffline(raw, { brands: appState.brands });
    if (draft.ingredients.length === 0) {
      flashNotice("No matching ingredients found — try e.g. 500g chicken, 200g rice");
      return;
    }
    applyParsedFoodPrepDraft(draft);
  }

  async function handleImportPrepFromPhoto(source: "camera" | "library") {
    if (isImportingPrepPhoto) return;
    setIsImportingPrepPhoto(true);
    try {
      const out = await captureAndParseFoodPrepPhoto(
        PRODUCTION_WEB_ORIGIN,
        source,
        prepImportText,
        appState.brands,
        hevyToken || undefined
      );
      if (!out.ok) {
        if (!out.cancelled) flashNotice(out.error, { durationMs: 3600 });
        return;
      }
      applyParsedFoodPrepDraft(out.draft);
    } finally {
      setIsImportingPrepPhoto(false);
    }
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
    const totalBatchGrams = Math.max(
      50,
      Math.round(prepIngredients.reduce((sum, ing) => sum + (ing.grams || 0), 0))
    );
    const baseRecipe = buildCalibratedRecipe({
      id: editingRecipeId ?? `rec_user_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: prepMealName.trim(),
      category: "protein_main",
      cookingMethod: prepCookingMethod,
      ingredients: prepIngredients,
      yieldType: "weight_g",
      yieldAmount: totalBatchGrams,
      yieldUtensilCount: preparedMealLivePreview.safeServings,
      defaultUtensilId: prepDefaultUtensilId,
      cookedToday: prepCookedToday,
      brands: appState.brands,
    });
    const recipe: HouseholdRecipe = {
      ...baseRecipe,
      cookedToday: prepCookedToday,
      cookedTodayDate: prepCookedToday ? activeDateKey : undefined,
    };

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
    setEditingRecipeId(null);
    setPrepMealName("");
    setPrepDefaultUtensilId(undefined);
    setPrepImportText("");
    setPrepIngredients([]);
    if (alsoLogOneServing) {
      setShowLogModal(false);
    }
    flashNotice(
      alsoLogOneServing
        ? `Saved & logged ${recipe.name}`
        : `Saved ${recipe.name}`
    );
  }

  function handleToggleRecipePreparedToday(recipeId: string) {
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.map((r) => {
        if (r.id !== recipeId) return r;
        const currentlyPinned = isRecipePreparedOnDate(r, activeDateKey);
        return {
          ...r,
          cookedToday: !currentlyPinned,
          cookedTodayDate: !currentlyPinned ? activeDateKey : undefined,
          updatedAt: new Date().toISOString(),
        };
      }),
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

  function applyBarcodeDraftToPantryForm(d: ParsedBrandDraft, code: string) {
    const factor = d.servingGrams / 100;
    const combinedTitle =
      d.brandName && !d.productName.toLowerCase().includes(d.brandName.toLowerCase())
        ? `${d.brandName} ${d.productName}`
        : d.productName;
    setBarcodeInput(code);
    setNewBrandName(combinedTitle.trim());
    setNewBrandGrams(String(Math.round(d.servingGrams)));
    setNewBrandKcal(String(Math.round(d.nutrientsPer100g.calories * factor)));
    setNewBrandProt(String(round1(d.nutrientsPer100g.proteinG * factor)));
    setNewBrandCarb(String(round1(d.nutrientsPer100g.carbsG * factor)));
    setNewBrandFat(String(round1(d.nutrientsPer100g.fatG * factor)));
  }

  function handleBarcodeDraftResolved(draft: ParsedBrandDraft, code: string) {
    const target = barcodeScanTarget;
    setBarcodeScanTarget(null);

    if (target === "pantry") {
      applyBarcodeDraftToPantryForm(draft, code);
      flashNotice("Scanned barcode — review & Save Pantry Food");
      return;
    }

    const brandId = `brand_upc_${code}`;
    const combinedTitle =
      draft.brandName &&
      !draft.productName.toLowerCase().includes(draft.brandName.toLowerCase())
        ? `${draft.brandName} ${draft.productName}`
        : draft.productName;
    const savedBrand: HouseholdBrand = {
      id: brandId,
      householdId: appState.profile.kitchenId,
      brandName: draft.brandName || "Scanned",
      productName: combinedTitle.trim() || "Scanned Food",
      category: "other",
      barcode: code,
      servingLabel: draft.servingLabel || `${Math.round(draft.servingGrams)}g`,
      servingGrams: Math.max(1, Math.round(draft.servingGrams)),
      nutrientsPer100g: draft.nutrientsPer100g,
      updatedAt: new Date().toISOString(),
    };
    const snap = calculateBrandServing({ brand: savedBrand, quantity: 1, unit: "serving" });
    const item: MealLogItem = {
      id: `item_upc_${Date.now()}`,
      sourceType: "brand",
      sourceId: savedBrand.id,
      name: savedBrand.productName,
      unit: "serving",
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
    addOrMergeDraftItem(item, savedBrand);
    flashNotice(`Scanned ${savedBrand.productName} (${Math.round(snap.calories)} kcal)`);
  }

  async function handleLookupBarcode() {
    setIsLookingUpBarcode(true);
    try {
      const out = await lookupBarcodeFromApi(PRODUCTION_WEB_ORIGIN, barcodeInput);
      if (!out.ok) {
        flashNotice(out.error);
        return;
      }
      applyBarcodeDraftToPantryForm(out.draft, out.barcode);
      flashNotice("Barcode loaded — review & Save");
    } finally {
      setIsLookingUpBarcode(false);
    }
  }

  async function handleScanLabelForQuickMeal(source: "camera" | "library") {
    if (isScanningLabel) return;
    setIsScanningLabel(true);
    try {
      const out = await captureAndParseLabelPhoto(
        PRODUCTION_WEB_ORIGIN,
        source,
        hevyToken || undefined
      );
      if (!out.ok) {
        if (!out.cancelled) flashNotice(out.error, { durationMs: 3600 });
        return;
      }
      const d = out.draft;
      const factor = d.servingGrams / 100;
      const combinedTitle =
        d.brandName && !d.productName.toLowerCase().includes(d.brandName.toLowerCase())
          ? `${d.brandName} ${d.productName}`
          : d.productName;
      setCustomMealName(combinedTitle.trim());
      setCustomMealGrams(String(Math.max(1, Math.round(d.servingGrams))));
      setCustomMealKcal(String(Math.round(d.nutrientsPer100g.calories * factor)));
      setCustomMealProt(String(round1(d.nutrientsPer100g.proteinG * factor)));
      setCustomMealCarb(String(round1(d.nutrientsPer100g.carbsG * factor)));
      setCustomMealFat(String(round1(d.nutrientsPer100g.fatG * factor)));
      setCustomMealSaveToPantry(true);
      flashNotice("Scanned nutrition label — review & Log");
    } finally {
      setIsScanningLabel(false);
    }
  }

  async function handleScanLabelForPantry(source: "camera" | "library") {
    if (isScanningLabel) return;
    setIsScanningLabel(true);
    try {
      const out = await captureAndParseLabelPhoto(
        PRODUCTION_WEB_ORIGIN,
        source,
        hevyToken || undefined
      );
      if (!out.ok) {
        if (!out.cancelled) flashNotice(out.error, { durationMs: 3600 });
        return;
      }
      applyBarcodeDraftToPantryForm(out.draft, out.draft.barcode ?? barcodeInput);
      flashNotice("Scanned nutrition label — review & + Save Pantry Food");
    } finally {
      setIsScanningLabel(false);
    }
  }

  function handleAddCustomMeal() {
    const kcal = customMealAtwater.effectiveCalories;
    if (!customMealName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const grams = Math.max(1, Math.round(Number.parseFloat(customMealGrams) || 100));
    const p = Number.parseFloat(customMealProt) || 0;
    const c = Number.parseFloat(customMealCarb) || 0;
    const f = Number.parseFloat(customMealFat) || 0;
    const factor100 = 100 / grams;

    const servingNutrients = {
      ...ZERO_NUTRIENTS,
      calories: kcal,
      proteinG: p,
      carbsG: c,
      fatG: f,
    };

    const brand: HouseholdBrand = {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: customMealSaveToPantry ? "Pantry" : "Custom",
      productName: customMealName.trim(),
      category: "other",
      servingLabel: `1 serving (${grams}g)`,
      servingGrams: grams,
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: round2(kcal * factor100),
        proteinG: round2(p * factor100),
        carbsG: round2(c * factor100),
        fatG: round2(f * factor100),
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
      nutrientsSnapshot: servingNutrients,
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

    appendLoggedMeal(meal, customMealSaveToPantry ? brand : undefined);
    setCustomMealName("");
    setCustomMealGrams("100");
    setCustomMealKcal("");
    setCustomMealProt("");
    setCustomMealCarb("");
    setCustomMealFat("");
    setShowLogModal(false);
    flashNotice(
      customMealSaveToPantry
        ? `+${Math.round(kcal)} kcal · Saved to Pantry`
        : `+${Math.round(kcal)} kcal`
    );
  }

  function handleDeleteMeal(meal: MealLog) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.filter((m) => m.id !== meal.id),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, meal.id),
    }));
    if (editingMealId === meal.id) setEditingMealId(null);
    flashNotice(`Removed meal (${Math.round(meal.totalNutrients.calories)} kcal)`, {
      onUndo: () => {
        commitState((prev) => ({
          ...prev,
          mealLogs: prev.mealLogs.some((m) => m.id === meal.id)
            ? prev.mealLogs
            : [meal, ...prev.mealLogs].sort((a, b) => b.loggedAt.localeCompare(a.loggedAt)),
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter((id) => id !== meal.id),
        }));
      },
    });
  }

  function handleDeletePreparedMeal(recipe: HouseholdRecipe) {
    commitState((prev) => ({
      ...prev,
      recipes: prev.recipes.filter((r) => r.id !== recipe.id),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, recipe.id),
    }));
    flashNotice(`Deleted "${recipe.name}"`, {
      onUndo: () => {
        commitState((prev) => ({
          ...prev,
          recipes: prev.recipes.some((r) => r.id === recipe.id)
            ? prev.recipes
            : [recipe, ...prev.recipes],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter((id) => id !== recipe.id),
        }));
      },
    });
  }

  function handleAddPresetBowl(preset: StarterBowlPreset) {
    commitState((prev) => {
      if (
        prev.utensils.some(
          (u) =>
            u.id === preset.utensilId ||
            (u.name.toLowerCase() === preset.name.toLowerCase() &&
              u.volumeMl === preset.volumeMl)
        )
      ) {
        return prev;
      }
      const nextBowl: HouseholdUtensil = {
        id: preset.utensilId,
        householdId: prev.profile.kitchenId,
        name: preset.name,
        utensilType: preset.utensilType,
        volumeMl: preset.volumeMl,
        defaultFillPct: preset.defaultFillPct,
        calibrationMode: "water_measured",
        visualSummary: preset.visualSummary,
        createdAt: new Date().toISOString(),
      };
      return {
        ...prev,
        utensils: [nextBowl, ...prev.utensils],
        deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
          (id) => id !== preset.utensilId
        ),
      };
    });
    flashNotice(`Added ${preset.label}`);
  }

  function handleSaveCustomBowl(params: {
    name: string;
    utensilType: UtensilType;
    volumeMl: number;
    calibrationMode: "water_measured" | "ai_estimated";
    visualSummary: string;
  }) {
    const nextBowl: HouseholdUtensil = {
      id: `ut_custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: params.name,
      utensilType: params.utensilType,
      volumeMl: params.volumeMl,
      defaultFillPct: params.utensilType === "shaker" ? 0.75 : 0.85,
      calibrationMode: params.calibrationMode,
      visualSummary: params.visualSummary,
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      utensils: [nextBowl, ...prev.utensils],
    }));
    flashNotice(`Saved ${nextBowl.name} (${nextBowl.volumeMl}ml)`);
  }

  function handleDeleteUtensil(utensil: HouseholdUtensil) {
    const affectedRecipeIds = appState.recipes
      .filter((r) => r.defaultUtensilId === utensil.id)
      .map((r) => r.id);
    commitState((prev) => ({
      ...prev,
      utensils: prev.utensils.filter((u) => u.id !== utensil.id),
      recipes: prev.recipes.map((r) =>
        r.defaultUtensilId === utensil.id
          ? { ...r, defaultUtensilId: undefined }
          : r
      ),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, utensil.id),
    }));
    flashNotice(`Deleted "${utensil.name}"`, {
      onUndo: () => {
        commitState((prev) => ({
          ...prev,
          utensils: prev.utensils.some((u) => u.id === utensil.id)
            ? prev.utensils
            : [utensil, ...prev.utensils],
          recipes: prev.recipes.map((r) =>
            affectedRecipeIds.includes(r.id) && !r.defaultUtensilId
              ? { ...r, defaultUtensilId: utensil.id }
              : r
          ),
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter(
            (id) => id !== utensil.id
          ),
        }));
      },
    });
  }

  function handleDeletePantryBrand(brand: HouseholdBrand) {
    commitState((prev) => ({
      ...prev,
      brands: prev.brands.filter((b) => b.id !== brand.id),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, brand.id),
    }));
    flashNotice(`Deleted "${brand.productName}"`, {
      onUndo: () => {
        commitState((prev) => ({
          ...prev,
          brands: prev.brands.some((b) => b.id === brand.id)
            ? prev.brands
            : [brand, ...prev.brands],
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter((id) => id !== brand.id),
        }));
      },
    });
  }

  function handleDeleteActivity(act: ExtraActivityLog) {
    commitState((prev) => ({
      ...prev,
      extraActivities: (prev.extraActivities ?? []).filter((a) => a.id !== act.id),
      deletedRecordIds: appendDeletedRecordId(prev.deletedRecordIds, act.id),
    }));
    flashNotice(`Removed ${act.title} (${Math.round(act.caloriesBurned)} kcal)`, {
      onUndo: () => {
        commitState((prev) => ({
          ...prev,
          extraActivities: (prev.extraActivities ?? []).some((a) => a.id === act.id)
            ? (prev.extraActivities ?? [])
            : [act, ...(prev.extraActivities ?? [])].sort((a, b) =>
                b.loggedAt.localeCompare(a.loggedAt)
              ),
          deletedRecordIds: (prev.deletedRecordIds ?? []).filter((id) => id !== act.id),
        }));
      },
    });
  }

  function handleScaleMeal(mealId: string, factor: number) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          const nextQty = round2(Math.max(0.05, it.confirmedQty * factor));
          const updated = recalculateMealItemForPortion({
            item: it,
            nextUnit: it.unit,
            nextQty,
            nextUtensilId: it.utensilId,
            nextFillRatio: it.fillRatio,
            state: prev,
          });
          return {
            ...updated,
            name: formatItemDisplayLabel(updated, prev.utensils),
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
          const updated = recalculateMealItemForPortion({
            item: it,
            nextUnit: it.unit,
            nextQty: round2(nextQty),
            nextUtensilId: it.utensilId,
            nextFillRatio: it.fillRatio,
            state: prev,
          });
          return {
            ...updated,
            name: formatItemDisplayLabel(updated, prev.utensils),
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

  function handleSelectLoggedMealItemStandard(mealId: string, itemId: string) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          if (it.id !== itemId) return it;
          const std = resolveDefaultStandardUnitForItem(it, prev);
          const updated = recalculateMealItemForPortion({
            item: it,
            nextUnit: std.unit,
            nextQty: std.qty,
            state: prev,
          });
          queueMicrotask(() => {
            setEditingItemQtyDrafts((cur) => ({
              ...cur,
              [itemId]: String(updated.confirmedQty),
            }));
          });
          return {
            ...updated,
            name: formatItemDisplayLabel(updated, prev.utensils),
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

  function handleSelectLoggedMealItemBowl(
    mealId: string,
    itemId: string,
    utensil: HouseholdUtensil
  ) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          if (it.id !== itemId) return it;
          const nextFill =
            it.unit === "utensil" && it.fillRatio ? it.fillRatio : 1;
          const updated = recalculateMealItemForPortion({
            item: it,
            nextUnit: "utensil",
            nextQty: 1,
            nextUtensilId: utensil.id,
            nextFillRatio: nextFill,
            state: prev,
          });
          queueMicrotask(() => {
            setEditingItemQtyDrafts((cur) => ({
              ...cur,
              [itemId]: "1",
            }));
          });
          return {
            ...updated,
            name: formatItemDisplayLabel(updated, prev.utensils),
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

  function handleSelectLoggedMealItemFillRatio(
    mealId: string,
    itemId: string,
    fillRatio: 0.5 | 0.75 | 1 | 1.5
  ) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) => {
          if (it.id !== itemId || it.unit !== "utensil" || !it.utensilId) return it;
          const updated = recalculateMealItemForPortion({
            item: it,
            nextUnit: "utensil",
            nextQty: it.confirmedQty,
            nextUtensilId: it.utensilId,
            nextFillRatio: fillRatio,
            state: prev,
          });
          return {
            ...updated,
            name: formatItemDisplayLabel(updated, prev.utensils),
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

  function handleRemoveMealItem(mealId: string, itemId: string) {
    const existingMeal = appState.mealLogs.find((m) => m.id === mealId);
    if (existingMeal && existingMeal.items.length <= 1) {
      handleDeleteMeal(existingMeal);
      return;
    }
    commitState((prev) => {
      const target = prev.mealLogs.find((m) => m.id === mealId);
      if (!target) return prev;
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
        const coachNote = ex.pinned_notes?.find((n) => isCoachPinnedNote(n.content))?.content;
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
          ...(coachNote ? { note: coachNote } : {}),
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
              const userNotes = (prevEx?.pinned_notes ?? []).filter(
                (n) => !isCoachPinnedNote(n.content)
              );
              const coachNotes = row.note
                ? [
                    {
                      id: `ll_note_${idx}`,
                      content: formatCoachPinnedNote(row.note),
                      created_at: new Date().toISOString(),
                    },
                  ]
                : [];
              return {
                index: idx,
                title: row.title,
                exercise_template_id: row.templateId,
                superset_id: prevEx?.superset_id ?? null,
                rest_seconds: row.restSeconds || 120,
                pinned_notes: [...userNotes, ...coachNotes],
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
                content: formatCoachPinnedNote(row.note),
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
            const preservedUserNotes = (prevEx?.pinned_notes ?? [])
              .filter((n) => !isCoachPinnedNote(n.content))
              .map((n) => ({ content: n.content }));
            const nextCoachNotes = ex.note
              ? [{ content: formatCoachPinnedNote(ex.note) }]
              : [];
            return {
              exercise_template_id: ex.templateId,
              superset_id: prevEx?.superset_id ?? null,
              rest_seconds: ex.restSeconds || 120,
              pinned_notes: [...preservedUserNotes, ...nextCoachNotes],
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
          folderTitle: `LeanLift · ${phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Plan"}`,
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
    const estBurn = estimatePlannedLiftBurnKcal(liveMinutes, ledger.currentWeightKg);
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
      return {
        planLine: "",
        trendLine: "",
        trendCircles: [] as Array<{ x: number; y: number }>,
        yTicks: [] as Array<{ y: number; label: string }>,
      };
    }
    const toDisp = (kg: number) => (unit === "lbs" ? kgToLbs(kg) : kg);
    const allVals: number[] = [];
    for (const p of pts) {
      allVals.push(toDisp(p.plannedWeightKg));
      if (typeof p.trendWeightKg === "number") allVals.push(toDisp(p.trendWeightKg));
    }
    const minV = Math.min(...allVals) - 0.6;
    const maxV = Math.max(...allVals) + 0.6;
    const span = Math.max(1.2, maxV - minV);
    const left = 46;
    const right = 308;
    const top = 16;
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

    const midV = (minV + maxV) / 2;
    const yTicks: Array<{ y: number; label: string }> = [
      { y: top, label: `${round1(maxV)}` },
      { y: Math.round((top + bottom) / 2), label: `${round1(midV)}` },
      { y: bottom, label: `${round1(minV)}` },
    ];

    return {
      planLine,
      trendLine: trendCoords.join(" "),
      trendCircles,
      yTicks,
    };
  }, [progressView.chartPoints, unit]);

  function closeSettingsModal() {
    setShowSettingsModal(false);
    setPantryApiQuery("");
    setPantryRemoteHits([]);
    setConfirmResetLocalData(false);
  }

  async function handleGenerateAndShareTransferCode() {
    const code = encodeTransferCode(appState);
    setGeneratedTransferCode(code);
    try {
      await Share.share({
        message: code,
        title: "LeanLift Transfer Code",
      });
      flashNotice("Transfer code ready to copy or save");
    } catch {
      flashNotice("Transfer code generated below — long-press to copy");
    }
  }

  function handleImportTransferCode() {
    try {
      const decoded = decodeTransferCode(importTransferCodeInput);
      const importedState = normalizeHydratedState(decoded, todayKey);
      commitState((prev) => {
        const { merged, addedFromRemoteMeals, addedFromRemoteRecipes, addedFromRemoteBrands } =
          mergeCutBulkStates(prev, importedState);
        queueMicrotask(() => {
          syncDraftFormsFromState(merged);
          const addedFoods = addedFromRemoteRecipes + addedFromRemoteBrands;
          flashNotice(
            `Imported backup (+${addedFromRemoteMeals} meals, +${addedFoods} foods)`,
            { durationMs: 3600 }
          );
        });
        return merged;
      });
      setImportTransferCodeInput("");
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "Invalid transfer code", {
        durationMs: 3600,
      });
    }
  }

  function handleExecuteResetLocalData() {
    if (cloudPushTimerRef.current) {
      clearTimeout(cloudPushTimerRef.current);
      cloudPushTimerRef.current = null;
    }
    pendingCloudStateRef.current = null;
    pendingCloudTokenRef.current = "";
    prePreviewStateRef.current = null;
    isSamplePreviewRef.current = false;
    setIsSamplePreview(false);
    setShareCardWorkout(null);
    const fresh = createDefaultMobileState(todayKey);
    setAppState(fresh);
    syncDraftFormsFromState(fresh);
    setEditedWeekdayRows({});
    setMealDraftItems([]);
    setHevyToken("");
    hevyTokenRef.current = "";
    setHevyDevApiKey("");
    setDevApiKeyDraft("");
    setExtraHevyTemplates([]);
    setExerciseHistoryById({});
    setSelectedDateOffset(0);
    setObStep(1);
    setObSelectedBowlKeys([]);
    setObCustomBowlName("");
    setObCustomBowlMl("");
    setGeneratedTransferCode("");
    setImportTransferCodeInput("");
    setConfirmResetLocalData(false);
    void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(fresh)).catch(() => {});
    void Storage.removeItemAsync(MOBILE_OB_DRAFT_STORAGE_KEY).catch(() => {});
    persistHevyAuthSnapshot({});
    closeSettingsModal();
    flashNotice("Cleared local data");
  }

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
      (a, b) =>
        Number(isRecipePreparedOnDate(b, activeDateKey)) -
        Number(isRecipePreparedOnDate(a, activeDateKey))
    );
    if (!q) return sorted.slice(0, 4);
    return sorted.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 6);
  }, [appState.recipes, foodQuery, activeDateKey]);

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

  const activeShareCardPayload = useMemo<WorkoutShareCardPayload | null>(() => {
    if (!shareCardWorkout) return null;
    let workingSets = 0;
    let tonnageKg = 0;
    for (const ex of shareCardWorkout.exercises) {
      for (const st of ex.sets) {
        if (st.type === "warmup") continue;
        workingSets += 1;
        const wKg = st.weight_kg ?? 0;
        const reps = st.reps ?? 0;
        if (wKg > 0 && reps > 0) {
          tonnageKg += wKg * reps;
        }
      }
    }
    const tonnageDisp =
      unit === "lbs" ? Math.round(kgToLbs(tonnageKg)) : Math.round(tonnageKg);
    const tonnageText = `${formatKcalWithCommas(tonnageDisp)} ${unit.toUpperCase()}`;
    const phaseName =
      phase === "cut" ? "CUT PHASE" : phase === "lean_bulk" ? "LEAN BULK" : "MAINTAIN";
    const wkNum = Math.max(1, Math.round(progressView.weeksElapsed || 1));
    const liftBurnKcal = Math.round(
      analyzeHevyWorkoutEnergy({
        workout: shareCardWorkout,
        bodyWeightKg: ledger.currentWeightKg || 78,
        templatesById: mergedTemplatesById,
      }).estimatedNetLiftBurnKcal
    );
    const effBurn =
      appState.hevyWorkoutBurnOverrides?.[shareCardWorkout.id] ?? liftBurnKcal;
    const extraCarbsG = Math.max(0, Math.round((effBurn * 0.75) / 4));
    const liftDayCarbBumpText =
      effBurn > 0
        ? `+${formatKcalWithCommas(effBurn)} KCAL (+${extraCarbsG}G CARBS)`
        : "RESTING BASE TARGET";
    const netTargetText = `${formatKcalWithCommas(ledger.recommendedIntakeKcal)} KCAL · ${Math.round(ledger.macroTargets.proteinG)}G PROTEIN`;
    const shieldStatusText =
      progressView.strengthRetention.status === "watch"
        ? "STRENGTH WATCH: TRIM 1 SET"
        : progressView.strengthRetention.status === "progressing"
          ? "STRENGTH GAINING: ON TRACK"
          : "MUSCLE RETENTION: PROTECTED";

    return {
      workoutId: shareCardWorkout.id,
      workoutTitle: shareCardWorkout.title,
      phaseLabel: `${phaseName} · WK ${wkNum}`,
      tonnageText,
      setsCount: workingSets,
      liftDayCarbBumpText,
      netTargetText,
      strengthRetentionPct: progressView.strengthRetention.overallRetentionPct,
      shieldStatusText,
      ...(hevyDevApiKey ? { devApiKey: hevyDevApiKey } : {}),
    };
  }, [
    shareCardWorkout,
    unit,
    phase,
    progressView.weeksElapsed,
    progressView.strengthRetention.overallRetentionPct,
    progressView.strengthRetention.status,
    ledger.currentWeightKg,
    ledger.recommendedIntakeKcal,
    ledger.macroTargets.proteinG,
    mergedTemplatesById,
    appState.hevyWorkoutBurnOverrides,
    hevyDevApiKey,
  ]);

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
                LL
              </Text>
            </View>
            <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
              LeanLift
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
                      ? `Connected${appState.profile.hevyUsername ? ` @${appState.profile.hevyUsername}` : ""}${
                          formatSyncTimeHm(appState.lastHevySyncAt)
                            ? ` · synced ${formatSyncTimeHm(appState.lastHevySyncAt)}`
                            : ""
                        }`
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

              <Pressable
                testID="ob-preview-sample-cut"
                onPress={handleEnterSample14DayPreview}
                style={{
                  backgroundColor: palette.card,
                  borderWidth: 1,
                  borderColor: palette.border,
                  paddingVertical: 12,
                  borderRadius: 10,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                  Preview 14-Day Sample Cut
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

              {/* 4 Selectable Starter Pantry Cards */}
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

              {/* Compact "My Bowls & Containers (Optional)" 1-Tap Presets + Quick Custom Bowl */}
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 11,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: palette.border,
                  gap: 8,
                }}
              >
                <View style={{ gap: 2 }}>
                  <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                    My Bowls & Containers (Optional)
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                    Tap bowls you eat from for 1-tap ½ · ¾ · Full portioning.
                  </Text>
                </View>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {STARTER_BOWL_PRESETS.map((preset) => {
                    const selected = obSelectedBowlKeys.includes(preset.key);
                    return (
                      <Pressable
                        key={preset.key}
                        onPress={() =>
                          setObSelectedBowlKeys((prev) =>
                            prev.includes(preset.key)
                              ? prev.filter((k) => k !== preset.key)
                              : [...prev, preset.key]
                          )
                        }
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 7,
                          borderWidth: 1,
                          borderColor: selected ? palette.ink : palette.border,
                          backgroundColor: selected ? palette.ink : palette.subtle,
                        }}
                      >
                        <Text
                          style={{
                            color: selected ? palette.inkText : palette.text,
                            fontSize: 11.5,
                            fontWeight: "600",
                          }}
                        >
                          {selected ? `✓ ${preset.compactLabel}` : `+ ${preset.compactLabel}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    value={obCustomBowlName}
                    onChangeText={setObCustomBowlName}
                    placeholder="Custom bowl name (optional)"
                    placeholderTextColor={palette.muted}
                    style={{
                      flex: 1,
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      fontSize: 12.5,
                    }}
                  />
                  <TextInput
                    value={obCustomBowlMl}
                    onChangeText={setObCustomBowlMl}
                    keyboardType="numeric"
                    placeholder="ml (450)"
                    placeholderTextColor={palette.muted}
                    style={{
                      width: 96,
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 9,
                      paddingVertical: 7,
                      fontSize: 12.5,
                      textAlign: "center",
                    }}
                  />
                </View>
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

        {toast && (
          <View
            style={{
              position: "absolute",
              left: 16,
              right: 16,
              bottom: bottomSafePadding + 10,
              backgroundColor: palette.ink,
              borderRadius: 10,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "600", flex: 1 }}>
              {toast.text}
            </Text>
          </View>
        )}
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
      : !progressView.isCalibrating && coachInsight.progressPct > 0
        ? `${formatWeightNumber(ledger.currentWeightKg, unit)} → ${formatWeightNumber(
            goalKgBadge,
            unit
          )} ${unit} · ${coachInsight.progressPct}%`
        : `${formatWeightNumber(ledger.currentWeightKg, unit)} → ${formatWeightNumber(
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
      done: hasUserStockedFoodOrMeal(
        appState.recipes,
        appState.brands,
        activeDateKey,
        appState.utensils
      ),
      actionLabel: "+ Prepared",
      onAction: () => openLogSheet("prepared"),
    },
    {
      id: "first_meal",
      title: "Log your first meal",
      done: appState.mealLogs.length > 0,
      actionLabel: "+ Log",
      onAction: () => openLogSheet("search"),
    },
  ];
  const completedSetupCount = setupChecklistRows.filter((r) => r.done).length;
  const nextIncompleteSetupRow = setupChecklistRows.find((r) => !r.done);
  const showSetupChecklistCard =
    !appState.phaseConfig.setupChecklistDismissed && completedSetupCount < 4;
  const shouldShowCoachStrip =
    coachInsight.showOnToday || Boolean(ledger.goalReached);
  const reconcilingEquationText = buildReconcilingHeroEquation(ledger);
  const syncTimeHm = formatSyncTimeHm(appState.lastHevySyncAt);
  const preparedSaveDisabledReason = !prepMealName.trim()
    ? prepIngredients.length === 0
      ? "Enter a meal name and add at least 1 ingredient to save."
      : "Enter a meal name to save."
    : prepIngredients.length === 0
      ? "Add at least 1 ingredient from USDA or OpenFoodFacts to save."
      : null;
  const quickKcalDisabledReason = !customMealName.trim()
    ? "Enter a meal or food name to log."
    : customMealAtwater.effectiveCalories <= 0
      ? "Enter calories or protein/carbs/fat grams to log."
      : null;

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
            <Text style={{ color: palette.inkText, fontSize: 11, fontWeight: "800" }}>LL</Text>
          </View>
          <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
            LeanLift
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
              backgroundColor: palette.subtle,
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
              setConfirmResetLocalData(false);
              setShowSettingsModal(true);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              backgroundColor: palette.subtle,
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

      {isSamplePreview && (
        <Pressable
          testID="banner-exit-sample-preview"
          onPress={handleExitSample14DayPreview}
          style={{
            backgroundColor: palette.motivateBg,
            borderBottomWidth: 1,
            borderBottomColor: palette.motivateBorder,
            paddingHorizontal: 16,
            paddingVertical: 9,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              color: palette.motivateAccent,
              fontSize: 12.5,
              fontWeight: "700",
            }}
          >
            14-Day Sample Preview · Start My Plan →
          </Text>
          <View
            style={{
              backgroundColor: palette.ink,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <Text style={{ color: palette.inkText, fontSize: 11, fontWeight: "700" }}>
              Start
            </Text>
          </View>
        </Pressable>
      )}

      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isSyncingHevy}
            onRefresh={() => {
              if (isHevyConnected) {
                lastAutoSyncMsRef.current = Date.now();
                if (hevyTokenRef.current) {
                  void pullAndMergeCloudState(hevyTokenRef.current);
                }
                void handleSyncWithHevy();
              } else {
                flashNotice("Connect Hevy in Settings to sync");
              }
            }}
          />
        }
        contentContainerStyle={{
          padding: 16,
          paddingBottom: (activeTab === "today" ? 152 : 108) + bottomSafePadding,
          gap: 12,
        }}
      >
        {activeTab === "today" ? (
          <>
            {/* Collapsible 1-Line Setup X/4 Bar (Expands on Tap, Dismissible, Re-enableable in ? Quick Guide) */}
            {showSetupChecklistCard && (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 11,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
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
                    gap: 8,
                  }}
                >
                  <Pressable
                    onPress={() => setSetupChecklistExpanded((v) => !v)}
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: palette.subtle,
                        borderWidth: 1,
                        borderColor: palette.border,
                        paddingHorizontal: 7,
                        paddingVertical: 2.5,
                        borderRadius: 6,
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
                        Setup {completedSetupCount}/4
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        color: palette.sub,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {nextIncompleteSetupRow
                        ? nextIncompleteSetupRow.title
                        : "All setup steps complete"}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "700" }}>
                      {setupChecklistExpanded ? "▴" : "▾"}
                    </Text>
                  </Pressable>

                  <Pressable
                    hitSlop={6}
                    accessibilityLabel="Dismiss Setup Checklist"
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
                      width: 26,
                      height: 26,
                      borderRadius: 6,
                      backgroundColor: palette.subtle,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: palette.sub, fontSize: 11 }}>✕</Text>
                  </Pressable>
                </View>

                {setupChecklistExpanded &&
                  setupChecklistRows.map((row, rIdx) => (
                    <View
                      key={row.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingTop: 7,
                        borderTopWidth: 1,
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

            {/* 1. Coach Strip (Rendered ONLY when coachInsight.showOnToday || ledger.goalReached) */}
            {shouldShowCoachStrip && (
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
            )}

            {/* 2. Reconciling Today Hero Card */}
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
                  Daily Energy Budget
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
                  gap: 10,
                }}
              >
                <Text
                  selectable
                  style={{
                    color: remainingKcal >= 0 ? palette.text : palette.motivateAccent,
                    fontSize: 28,
                    fontWeight: "800",
                    fontVariant: ["tabular-nums"],
                    letterSpacing: -0.4,
                  }}
                >
                  {formatKcalWithCommas(Math.abs(remainingKcal))}{" "}
                  <Text
                    style={{
                      color: remainingKcal >= 0 ? palette.sub : palette.motivateAccent,
                      fontSize: 15,
                      fontWeight: "600",
                    }}
                  >
                    kcal {remainingKcal >= 0 ? "left" : "over"}
                  </Text>
                </Text>

                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderWidth: 1,
                    borderColor: palette.border,
                    paddingHorizontal: 9,
                    paddingVertical: 4.5,
                    borderRadius: 7,
                  }}
                >
                  <Text
                    style={{
                      color: palette.sub,
                      fontSize: 12,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {formatKcalWithCommas(consumedKcal)} /{" "}
                    {formatKcalWithCommas(ledger.recommendedIntakeKcal)} eaten
                  </Text>
                </View>
              </View>

              <Pressable
                testID="btn-energy-equation"
                onPress={() => setShowEnergyMathModal(true)}
                style={{
                  backgroundColor: palette.tile,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: palette.border,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <Text
                  selectable
                  style={{
                    flex: 1,
                    color: palette.sub,
                    fontSize: 11.5,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                    lineHeight: 16,
                  }}
                >
                  {reconcilingEquationText}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "700" }}>ⓘ</Text>
              </Pressable>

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

            {/* 3. Meals Card: Date-Expiring Prepared Today + Deduplicated Shortcuts + 6 Slots with `+ Add` */}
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
                  gap: 8,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Meals
                </Text>
                <Text
                  style={{
                    color: palette.muted,
                    fontSize: 12,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {activeDateMeals.length === 0
                    ? "Tap + Add on a slot or + Log below"
                    : `${activeDateMeals.length} meal${activeDateMeals.length === 1 ? "" : "s"} · ${formatKcalWithCommas(consumedKcal)} kcal`}
                </Text>
              </View>

              {/* "Prepared Today" 1-Tap Strip (Date-Expiring via isRecipePreparedOnDate) */}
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
                          onPress={() => handleAddRecipeToDraftOrLog(rec, true)}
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

              {/* 1-Tap Repeat Yesterday & Deduplicated ★ Favorites / Recents Strip */}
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

              {/* All 6 Meal Slots (`Breakfast`, `Pre-Lift`, `Lunch`, `Post-Lift`, `Dinner`, `Snack`) with `+ Add` per slot */}
              {ALL_DISPLAY_SLOTS.map((slot, slotIdx) => {
                const meals = activeDateMeals.filter((m) => m.mealSlot === slot.key);
                const totals = aggregateDailyNutrients(meals);
                return (
                  <View
                    key={slot.key}
                    style={{
                      borderTopWidth: slotIdx === 0 ? 0 : 1,
                      borderTopColor: palette.border,
                      paddingTop: slotIdx === 0 ? 2 : 8,
                      gap: 6,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                        <Text
                          style={{
                            color: meals.length > 0 ? palette.text : palette.muted,
                            fontSize: 11.5,
                            fontWeight: "700",
                            textTransform: "uppercase",
                            letterSpacing: 0.4,
                          }}
                        >
                          {slot.label}
                        </Text>
                        {meals.length > 0 && (
                          <Text
                            style={{
                              color: palette.sub,
                              fontSize: 11.5,
                              fontWeight: "600",
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            · {Math.round(totals.calories)} kcal · {Math.round(totals.proteinG)}g P
                          </Text>
                        )}
                      </View>

                      <Pressable
                        testID={slotIdx === 0 ? "btn-add-food" : `btn-slot-add-${slot.key}`}
                        hitSlop={6}
                        onPress={() => openLogSheet("search", slot.key)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4.5,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "700" }}>
                          + Add
                        </Text>
                      </Pressable>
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
                                onPress={() => handleDeleteMeal(meal)}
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
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ gap: 5 }}
                              >
                                {MEAL_SLOT_OPTIONS.map((sl) => {
                                  const activeSl = meal.mealSlot === sl.key;
                                  return (
                                    <Pressable
                                      key={sl.key}
                                      onPress={() => handleChangeMealSlot(meal.id, sl.key)}
                                      style={{
                                        paddingHorizontal: 10,
                                        paddingVertical: 5,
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
                              </ScrollView>

                              {meal.items.map((it) => {
                                const activeUt =
                                  it.unit === "utensil" && it.utensilId
                                    ? appState.utensils.find((u) => u.id === it.utensilId)
                                    : undefined;
                                const dispUnit =
                                  it.unit === "utensil"
                                    ? activeUt
                                      ? activeUt.name
                                      : "bowl"
                                    : it.unit;
                                const linkedRecipeUtId =
                                  it.sourceType === "recipe"
                                    ? appState.recipes.find((r) => r.id === it.sourceId)
                                        ?.defaultUtensilId
                                    : undefined;
                                return (
                                  <View key={it.id} style={{ gap: 5 }}>
                                    <View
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
                                        value={
                                          editingItemQtyDrafts[it.id] ?? String(it.confirmedQty)
                                        }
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
                                      <Text
                                        numberOfLines={1}
                                        style={{
                                          maxWidth: 72,
                                          color: palette.muted,
                                          fontSize: 11,
                                        }}
                                      >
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

                                    <BowlPortionPickerRow
                                      utensils={appState.utensils}
                                      activeUnit={it.unit}
                                      activeUtensilId={it.utensilId}
                                      activeFillRatio={it.fillRatio}
                                      preferredUtensilId={linkedRecipeUtId}
                                      palette={palette}
                                      onSelectStandard={() =>
                                        handleSelectLoggedMealItemStandard(meal.id, it.id)
                                      }
                                      onSelectBowl={(u) =>
                                        handleSelectLoggedMealItemBowl(meal.id, it.id, u)
                                      }
                                      onSelectFillRatio={(r) =>
                                        handleSelectLoggedMealItemFillRatio(meal.id, it.id, r)
                                      }
                                    />
                                  </View>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      );
                    })}
                  </View>
                );
              })}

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
                      onPress={() => {
                        setActKcalOverride("");
                        setActDistanceKm("");
                        setShowActivityComposer(false);
                      }}
                      style={{
                        alignSelf: "flex-end",
                        borderWidth: 1,
                        borderColor: palette.border,
                        backgroundColor: palette.card,
                        paddingHorizontal: 11,
                        paddingVertical: 8,
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.sub, fontSize: 12.5, fontWeight: "600" }}>
                        Cancel
                      </Text>
                    </Pressable>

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
                          if (isEditingWk) {
                            setEditingBurnTarget(null);
                          } else {
                            setEditingBurnKcalDraft(String(burnInfo.effectiveKcal));
                            setEditingBurnTarget({ kind: "hevy", id: wk.id });
                          }
                        }}
                        style={{ flex: 1, gap: 1 }}
                      >
                        <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                          {wk.title}
                        </Text>
                        <Text style={{ color: palette.hevyLink, fontSize: 11.5, fontWeight: "600" }}>
                          Hevy · {wk.exercises.length} movements · {workingSets} sets · tap to edit burn
                        </Text>
                      </Pressable>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                        <Pressable
                          onPress={() => {
                            if (isEditingWk) {
                              setEditingBurnTarget(null);
                            } else {
                              setEditingBurnKcalDraft(String(burnInfo.effectiveKcal));
                              setEditingBurnTarget({ kind: "hevy", id: wk.id });
                            }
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
                            +{burnInfo.effectiveKcal} kcal
                          </Text>
                        </Pressable>

                        <Pressable
                          testID={`btn-share-workout-${wk.id}`}
                          hitSlop={4}
                          onPress={() => setShareCardWorkout(wk)}
                          style={{
                            paddingHorizontal: 9,
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 11, fontWeight: "700" }}>
                            Share Card
                          </Text>
                        </Pressable>
                      </View>
                    </View>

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
                            onPress={() => handleDeleteActivity(act)}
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
                  gap: 11,
                }}
              >
                <View style={{ gap: 3 }}>
                  <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                    {selectedPlanDay.shortLabel} · Rest & Recovery
                  </Text>
                  <Text style={{ color: palette.sub, fontSize: 12.5, lineHeight: 18 }}>
                    Prioritize muscle protein synthesis, light walking, and sleep ahead of your next lift session.
                  </Text>
                </View>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  {[
                    {
                      label: "Target",
                      val: `${formatKcalWithCommas(selectedPlanDay.targetKcal)} kcal`,
                    },
                    {
                      label: "Protein",
                      val: `${Math.round(ledger.macroTargets.proteinG)}g`,
                    },
                    {
                      label: "Movement",
                      val: "8k–10k steps",
                    },
                  ].map((rt) => (
                    <View
                      key={rt.label}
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
                      <Text style={{ color: palette.muted, fontSize: 11 }}>{rt.label}</Text>
                      <Text
                        style={{
                          color: palette.text,
                          fontSize: 12.5,
                          fontWeight: "700",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {rt.val}
                      </Text>
                    </View>
                  ))}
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

                {displayedExercises.length > 0 && (
                  <Text style={{ color: palette.muted, fontSize: 11.5, fontWeight: "600" }}>
                    Sends to Hevy as: {resolveCurrentRoutineTitle()}
                  </Text>
                )}

                {isHevyConnected ? (
                  <View style={{ gap: 8, marginTop: 2 }}>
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
                  <View style={{ gap: 8, marginTop: 2 }}>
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
                            Log Burn (+~
                            {estimatePlannedLiftBurnKcal(liveMinutes, ledger.currentWeightKg)} kcal)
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
                    backgroundColor: progressView.isCalibrating
                      ? palette.subtle
                      : progressView.paceDeltaKg >= -0.25
                        ? palette.shoutoutBg
                        : palette.motivateBg,
                    borderWidth: 1,
                    borderColor: progressView.isCalibrating
                      ? palette.border
                      : progressView.paceDeltaKg >= -0.25
                        ? palette.shoutoutBorder
                        : palette.motivateBorder,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 6,
                  }}
                >
                  <Text
                    style={{
                      color: progressView.isCalibrating
                        ? palette.sub
                        : progressView.paceDeltaKg >= -0.25
                          ? palette.shoutoutAccent
                          : palette.motivateAccent,
                      fontSize: 11,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {progressView.isCalibrating
                      ? `Calibrating · Day ${progressView.calibrationDayNumber}/7`
                      : Math.abs(progressView.paceDeltaKg) < 0.2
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

              {/* Weekly Rate vs Planned Readout */}
              <View
                style={{
                  backgroundColor: palette.subtle,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={{ color: palette.muted, fontSize: 11.5, fontWeight: "600" }}>
                  Weekly Rate
                </Text>
                <Text
                  style={{
                    color: palette.text,
                    fontSize: 11.5,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {progressView.actualWeeklyRateKg !== null
                    ? `${formatSignedWeeklyRate(progressView.actualWeeklyRateKg, unit)}/wk vs ${formatSignedWeeklyRate(progressView.plannedWeeklyRateKg, unit)}/wk planned`
                    : `Planned ${formatSignedWeeklyRate(progressView.plannedWeeklyRateKg, unit)}/wk · calibrating`}
                </Text>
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
                <Svg width="100%" height={120} viewBox="0 0 320 120">
                  {progressSvgGeometry.yTicks.map((tk, idx) => (
                    <React.Fragment key={idx}>
                      <Line
                        x1="46"
                        y1={tk.y}
                        x2="308"
                        y2={tk.y}
                        stroke={palette.border}
                        strokeWidth={1}
                        strokeDasharray={idx === 2 ? undefined : "2,3"}
                      />
                      <SvgText
                        x="41"
                        y={tk.y + 3.5}
                        textAnchor="end"
                        fontSize="9.5"
                        fontWeight="600"
                        fill={palette.muted}
                      >
                        {tk.label}
                      </SvgText>
                    </React.Fragment>
                  ))}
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
                    — Trend · -- Plan
                    {!progressView.isCalibrating ? ` (${progressView.progressPct}%)` : ""}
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
                    paddingHorizontal: 11,
                    paddingVertical: 6,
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
                    Check in weight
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

            <StrengthRetentionCard
              view={progressView.strengthRetention}
              unit={unit}
              hevyConnected={isHevyConnected}
              onConnectHevy={() => {
                syncDraftFormsFromState(appState);
                setSettingsTab("hevy");
                setShowSettingsModal(true);
              }}
              palette={palette}
            />

            <DailyCalorieBalanceCard
              balance7d={progressView.calorieBalance7d}
              balance14d={progressView.calorieBalance14d}
              phaseType={appState.phaseConfig.phaseType}
              activeDateKey={activeDateKey}
              palette={palette}
            />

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
                        : wd.status === "partial"
                          ? palette.sub
                          : palette.muted;
                  const statusGlyph =
                    wd.status === "on_target"
                      ? "✓"
                      : wd.status === "over"
                        ? "●"
                        : wd.status === "partial"
                          ? "○"
                          : "–";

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

              <Text style={{ color: palette.muted, fontSize: 11, textAlign: "center" }}>
                ✓ on target · ○ partial · ● over · – unlogged
              </Text>
            </View>
          </>
        )}
      </ScrollView>

      {/* Full-Screen 4-Tab Logging Modal (`Search` · `Prepared` · `Photo / Scan` · `Quick kcal`) */}
      <Modal
        visible={showLogModal}
        animationType="slide"
        onRequestClose={() => setShowLogModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1, backgroundColor: palette.bg }}
        >
          {/* Sticky Safe-Area Header + 6-Slot Bar + 4-Tab Segmented Control */}
          <View
            style={{
              paddingTop: topSafePadding,
              paddingHorizontal: 16,
              paddingBottom: 10,
              backgroundColor: palette.card,
              borderBottomWidth: 1,
              borderBottomColor: palette.border,
              gap: 10,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
                Log Food
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <TextInput
                  value={mealTimeHm}
                  onChangeText={setMealTimeHm}
                  placeholder="12:30"
                  placeholderTextColor={palette.muted}
                  style={{
                    width: 62,
                    backgroundColor: palette.subtle,
                    color: palette.text,
                    borderRadius: 7,
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    fontSize: 12,
                    textAlign: "center",
                    fontVariant: ["tabular-nums"],
                  }}
                />
                <Pressable
                  hitSlop={6}
                  onPress={() => setShowLogModal(false)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    backgroundColor: palette.subtle,
                    borderWidth: 1,
                    borderColor: palette.border,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
                </Pressable>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {MEAL_SLOT_OPTIONS.map((slot) => {
                const active = activeMealSlot === slot.key;
                return (
                  <Pressable
                    key={slot.key}
                    onPress={() => setActiveMealSlot(slot.key)}
                    style={{
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: active ? palette.ink : palette.border,
                      backgroundColor: active ? palette.ink : palette.subtle,
                    }}
                  >
                    <Text
                      style={{
                        color: active ? palette.inkText : palette.sub,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {slot.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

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
                  ["search", "Search", "log-tab-search"],
                  ["prepared", "Prepared", "log-tab-prepared"],
                  ["photo", "Photo / Scan", "log-tab-photo"],
                  ["quick", "Quick kcal", "log-tab-quick"],
                ] as const
              ).map(([tabKey, label, tid]) => {
                const active = logModalTab === tabKey;
                return (
                  <Pressable
                    key={tabKey}
                    testID={tid}
                    onPress={() => setLogModalTab(tabKey)}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 7,
                      alignItems: "center",
                      backgroundColor: active ? palette.card : "transparent",
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        color: active ? palette.text : palette.muted,
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              padding: 16,
              paddingBottom: 28 + bottomSafePadding,
              gap: 12,
            }}
          >
            {/* Shared Editable Meal Draft Tray across Search / Photo / Scan */}
            {mealDraftItems.length > 0 && (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 11,
                  borderWidth: 1.5,
                  borderColor: palette.ink,
                  padding: 12,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                    Meal Draft ({mealDraftItems.length})
                  </Text>
                  <Pressable onPress={() => setMealDraftItems([])}>
                    <Text style={{ color: palette.muted, fontSize: 12, fontWeight: "600" }}>
                      Clear
                    </Text>
                  </Pressable>
                </View>

                {mealDraftItems.map((di) => {
                  const activeBowl =
                    di.unit === "utensil" && di.utensilId
                      ? appState.utensils.find((u) => u.id === di.utensilId)
                      : undefined;
                  const qtyUnitText =
                    di.unit === "utensil"
                      ? `${
                          Math.abs(di.confirmedQty - 1) > 0.02
                            ? `${round2(di.confirmedQty)}× `
                            : ""
                        }${formatFillRatioLabel(di.fillRatio ?? 1)} ${
                          activeBowl ? activeBowl.name : "bowl"
                        }`
                      : `${round2(di.confirmedQty)} ${di.unit}`;
                  const linkedRecipeUtId =
                    di.sourceType === "recipe"
                      ? appState.recipes.find((r) => r.id === di.sourceId)
                          ?.defaultUtensilId
                      : undefined;

                  return (
                    <View
                      key={di.id}
                      style={{
                        gap: 6,
                        paddingBottom: appState.utensils.length > 0 ? 4 : 0,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                          >
                            {di.name.replace(/\s*\([^)]*\)\s*$/, "")}
                          </Text>
                          <Text
                            style={{
                              color: palette.muted,
                              fontSize: 11.5,
                              fontVariant: ["tabular-nums"],
                            }}
                          >
                            {qtyUnitText} · {Math.round(di.nutrientsSnapshot.calories)} kcal ·{" "}
                            {Math.round(di.nutrientsSnapshot.proteinG)}g P
                          </Text>
                        </View>

                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <Pressable
                            onPress={() => handleToggleDraftItemUnit(di.id)}
                            style={{
                              paddingHorizontal: 7,
                              height: 29,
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
                              width: 29,
                              height: 29,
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
                              width: 29,
                              height: 29,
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
                              width: 29,
                              height: 29,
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

                      <BowlPortionPickerRow
                        utensils={appState.utensils}
                        activeUnit={di.unit}
                        activeUtensilId={di.utensilId}
                        activeFillRatio={di.fillRatio}
                        preferredUtensilId={linkedRecipeUtId}
                        palette={palette}
                        onSelectStandard={() => handleSelectDraftItemStandard(di.id)}
                        onSelectBowl={(u) => handleSelectDraftItemBowl(di.id, u)}
                        onSelectFillRatio={(r) => handleSelectDraftItemFillRatio(di.id, r)}
                      />
                    </View>
                  );
                })}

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

                <View style={{ flexDirection: "row", gap: 6 }}>
                  <TextInput
                    value={draftCorrectionText}
                    onChangeText={setDraftCorrectionText}
                    onSubmitEditing={handleApplyDraftCorrectionText}
                    returnKeyType="done"
                    placeholder="Adjust draft, e.g. 1.5 servings, add 200g rice"
                    placeholderTextColor={palette.muted}
                    style={{
                      flex: 1,
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      fontSize: 12,
                    }}
                  />
                  <Pressable
                    onPress={handleApplyDraftCorrectionText}
                    style={{
                      backgroundColor: palette.subtle,
                      borderWidth: 1,
                      borderColor: palette.border,
                      paddingHorizontal: 12,
                      justifyContent: "center",
                      borderRadius: 7,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                      Apply
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  onPress={handleCommitMealDraft}
                  style={{
                    backgroundColor: palette.ink,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      color: palette.inkText,
                      fontSize: 13.5,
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

            {logModalTab === "search" ? (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: palette.border,
                  padding: 13,
                  gap: 10,
                }}
              >
                <View style={{ gap: 4 }}>
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                    Search Foods & Prepared Meals
                  </Text>
                  <TextInput
                    value={foodQuery}
                    onChangeText={setFoodQuery}
                    placeholder="Search USDA, OpenFoodFacts, pantry, prepared..."
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 11,
                      paddingVertical: 9,
                      fontSize: 13.5,
                    }}
                  />
                  {isSearchingFoodApi && (
                    <Text style={{ color: palette.muted, fontSize: 11 }}>
                      Searching USDA & OpenFoodFacts...
                    </Text>
                  )}
                </View>

                {foodQuery.trim() === "" && closeRemainingMacroSuggestions.length > 0 && (
                  <View
                    style={{
                      backgroundColor: palette.tile,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 10,
                      gap: 7,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                        Close Remaining Macros
                      </Text>
                      <Text
                        style={{
                          color: palette.sub,
                          fontSize: 11,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {solverRemainingKcal} kcal · {Math.round(solverRemainingProteinG)}g P left
                      </Text>
                    </View>

                    <View style={{ gap: 6 }}>
                      {closeRemainingMacroSuggestions.map((sug) => (
                        <Pressable
                          key={sug.id}
                          onPress={() => handleStageMacroSolverSuggestion(sug)}
                          style={{
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}
                            >
                              + {sug.label}
                            </Text>
                            <Text
                              style={{
                                color: palette.muted,
                                fontSize: 11,
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {Math.round(sug.totalNutrients.calories)} kcal ·{" "}
                              {Math.round(sug.totalNutrients.proteinG)}g P ·{" "}
                              {Math.round(sug.totalNutrients.carbsG)}g C
                            </Text>
                          </View>
                          <Text style={{ color: palette.ink, fontSize: 11.5, fontWeight: "700" }}>
                            Stage
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {/* a) Matching Prepared Meals (2-Line Rows) */}
                {matchingPreparedMeals.map((rec) => {
                  const perServ = calculateRecipeServing({
                    recipe: rec,
                    quantity: 1,
                    unit: "serving",
                  });
                  const fKey = makeFoodKey("recipe", rec.id);
                  const starred = favoriteSet.has(fKey);
                  const pinnedToday = isRecipePreparedOnDate(rec, activeDateKey);
                  return (
                    <View
                      key={rec.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        paddingTop: 8,
                        gap: 8,
                      }}
                    >
                      <Pressable
                        onPress={() => handleAddRecipeToDraftOrLog(rec, false)}
                        style={{ flex: 1, gap: 3 }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}
                        >
                          {rec.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: pinnedToday ? palette.shoutoutAccent : palette.muted,
                            fontSize: 11.5,
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          {pinnedToday ? "Prepared Today" : "Prepared Meal"} · 1 serving ·{" "}
                          {Math.round(perServ.calories)} kcal · {Math.round(perServ.proteinG)}g P
                        </Text>
                      </Pressable>

                      <Pressable
                        hitSlop={6}
                        onPress={() => handleToggleFavoriteFoodKey(fKey)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 7,
                          backgroundColor: palette.subtle,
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

                {/* b) Matching Saved Pantry Foods (2-Line Rows) */}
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
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        paddingTop: 8,
                        gap: 8,
                      }}
                    >
                      <Pressable
                        onPress={() => handleAddBrandToDraft(brand)}
                        style={{ flex: 1, gap: 3 }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}
                        >
                          {brand.productName}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: palette.muted,
                            fontSize: 11.5,
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          Pantry · {brand.servingLabel} · {Math.round(perServ.calories)} kcal ·{" "}
                          {Math.round(perServ.proteinG)}g P
                        </Text>
                      </Pressable>

                      <Pressable
                        hitSlop={6}
                        onPress={() => handleToggleFavoriteFoodKey(fKey)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 7,
                          backgroundColor: palette.subtle,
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

                {/* c) Live Generic Food Inventory Items (2-Line Rows) */}
                {unifiedGenericApiItems.slice(0, 12).map((item) => {
                  const favKey = item.foodRefId
                    ? makeFoodKey("reference", item.foodRefId)
                    : makeFoodKey("brand", resolveApiBrandId(item));
                  const starred = favoriteSet.has(favKey);
                  return (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        paddingTop: 8,
                        gap: 8,
                      }}
                    >
                      <Pressable
                        onPress={() => handleAddGenericApiItemToDraft(item)}
                        style={{ flex: 1, gap: 3 }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ color: palette.text, fontSize: 13.5, fontWeight: "500" }}
                        >
                          {item.brandName ? `${item.brandName} · ${item.name}` : item.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: palette.muted,
                            fontSize: 11.5,
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          {item.sourceBadge} · {item.servingLabel} ·{" "}
                          {Math.round(item.nutrientsPerServing.calories)} kcal ·{" "}
                          {Math.round(item.nutrientsPerServing.proteinG)}g P
                        </Text>
                      </Pressable>

                      <Pressable
                        hitSlop={6}
                        onPress={() => handleToggleFavoriteGenericApiItem(item)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 7,
                          backgroundColor: palette.subtle,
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

                {foodQuery.trim().length >= 2 && (
                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 10,
                      gap: 8,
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
                        placeholder="Calories (kcal)"
                        placeholderTextColor={palette.muted}
                        style={{
                          flex: 1,
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 9,
                          paddingVertical: 7,
                          fontSize: 12.5,
                        }}
                      />
                      <TextInput
                        value={fallbackProt}
                        onChangeText={setFallbackProt}
                        keyboardType="numeric"
                        placeholder="Protein (g)"
                        placeholderTextColor={palette.muted}
                        style={{
                          flex: 1,
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 7,
                          paddingHorizontal: 9,
                          paddingVertical: 7,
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
                        <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                          Log
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            ) : logModalTab === "prepared" ? (
              <View style={{ gap: 12 }}>
                {appState.recipes.length > 0 && (
                  <View
                    style={{
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      gap: 8,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                      Saved Prepared Meals
                    </Text>
                    {appState.recipes.map((rec) => {
                      const perServ = calculateRecipeServing({
                        recipe: rec,
                        quantity: 1,
                        unit: "serving",
                      });
                      const pinnedToday = isRecipePreparedOnDate(rec, activeDateKey);
                      return (
                        <View
                          key={rec.id}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            borderTopWidth: 1,
                            borderTopColor: palette.border,
                            paddingTop: 8,
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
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
                          <Pressable
                            onPress={() => handleToggleRecipePreparedToday(rec.id)}
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 5,
                              borderRadius: 6,
                              borderWidth: 1,
                              borderColor: pinnedToday ? palette.shoutoutAccent : palette.border,
                              backgroundColor: pinnedToday ? palette.shoutoutBg : palette.subtle,
                            }}
                          >
                            <Text
                              style={{
                                color: pinnedToday ? palette.shoutoutAccent : palette.sub,
                                fontSize: 11,
                                fontWeight: "700",
                              }}
                            >
                              {pinnedToday ? "✓ Today" : "Pin Today"}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              handleAddRecipeToDraftOrLog(rec, true);
                              setShowLogModal(false);
                            }}
                            style={{
                              backgroundColor: palette.ink,
                              paddingHorizontal: 10,
                              paddingVertical: 6,
                              borderRadius: 7,
                            }}
                          >
                            <Text style={{ color: palette.inkText, fontSize: 11.5, fontWeight: "700" }}>
                              + Log 1
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                )}

                <View
                  style={{
                    backgroundColor: palette.card,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: palette.border,
                    padding: 13,
                    gap: 11,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                    Build New Prepared Meal
                  </Text>

                  <FoodPrepImportCard
                    importText={prepImportText}
                    onChangeImportText={setPrepImportText}
                    isImportingPhoto={isImportingPrepPhoto}
                    onAutoFillText={handleAutoFillPrepFromText}
                    onCapturePhoto={(src) => void handleImportPrepFromPhoto(src)}
                    palette={palette}
                  />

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
                        }}
                      />
                    </View>
                    <View style={{ width: 96, gap: 4 }}>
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
                          textAlign: "center",
                        }}
                      />
                    </View>
                  </View>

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

                  {appState.utensils.length > 0 && (
                    <View style={{ gap: 5 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Default Bowl / Container (Optional)
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 6 }}
                      >
                        <Pressable
                          onPress={() => setPrepDefaultUtensilId(undefined)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: !prepDefaultUtensilId ? palette.ink : palette.border,
                            backgroundColor: !prepDefaultUtensilId ? palette.ink : palette.subtle,
                          }}
                        >
                          <Text
                            style={{
                              color: !prepDefaultUtensilId ? palette.inkText : palette.sub,
                              fontSize: 11.5,
                              fontWeight: "600",
                            }}
                          >
                            None
                          </Text>
                        </Pressable>
                        {appState.utensils.map((u) => {
                          const selected = prepDefaultUtensilId === u.id;
                          return (
                            <Pressable
                              key={u.id}
                              onPress={() => setPrepDefaultUtensilId(u.id)}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 7,
                                borderWidth: 1,
                                borderColor: selected ? palette.ink : palette.border,
                                backgroundColor: selected ? palette.ink : palette.subtle,
                              }}
                            >
                              <Text
                                style={{
                                  color: selected ? palette.inkText : palette.sub,
                                  fontSize: 11.5,
                                  fontWeight: "600",
                                }}
                              >
                                {u.name} ({u.volumeMl}ml)
                              </Text>
                            </Pressable>
                          );
                        })}
                      </ScrollView>
                    </View>
                  )}

                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 9,
                      padding: 10,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
                      <View style={{ width: 68, gap: 3 }}>
                        <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                          Amount
                        </Text>
                        <TextInput
                          value={prepIngQty}
                          onChangeText={setPrepIngQty}
                          keyboardType="decimal-pad"
                          placeholder="100"
                          placeholderTextColor={palette.muted}
                          style={{
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 6,
                            fontSize: 12.5,
                            textAlign: "center",
                          }}
                        />
                      </View>

                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                          Unit
                        </Text>
                        <View style={{ flexDirection: "row", gap: 4 }}>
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
                                  paddingVertical: 7,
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
                      </View>
                    </View>

                    <View style={{ gap: 3 }}>
                      <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                        Search Ingredient (USDA & OpenFoodFacts)
                      </Text>
                      <TextInput
                        value={prepIngQuery}
                        onChangeText={setPrepIngQuery}
                        placeholder="e.g. ground turkey, beans, olive oil..."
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
                    </View>

                    {prepIngredientHits.slice(0, 5).map((hit) => (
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
                        <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                          + Add
                        </Text>
                      </Pressable>
                    ))}
                  </View>

                  {prepIngredients.length > 0 && (
                    <View style={{ gap: 6 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "700" }}>
                        INGREDIENTS ({prepIngredients.length}) ·{" "}
                        {Math.round(preparedMealLivePreview.perServing.calories)} kcal / serving
                      </Text>
                      {prepIngredients.map((ing) => (
                        <View
                          key={ing.id}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingVertical: 4,
                            borderBottomWidth: 1,
                            borderBottomColor: palette.border,
                            gap: 8,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={{ flex: 1, color: palette.text, fontSize: 12.5, fontWeight: "600" }}
                          >
                            {ing.name} ({ing.quantity} {ing.unit})
                          </Text>
                          <Pressable
                            onPress={() => handleStepPreparedIngredientQty(ing.id, -1)}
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
                            onPress={() => handleStepPreparedIngredientQty(ing.id, 1)}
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
                              setPrepIngredients((prev) => prev.filter((x) => x.id !== ing.id))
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
                      ))}
                    </View>
                  )}

                  {preparedSaveDisabledReason && (
                    <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                      {preparedSaveDisabledReason}
                    </Text>
                  )}

                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={Boolean(preparedSaveDisabledReason)}
                      onPress={() => handleSavePreparedMeal(false)}
                      style={{
                        flex: 1,
                        borderWidth: 1,
                        borderColor: palette.ink,
                        backgroundColor: palette.card,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                        opacity: preparedSaveDisabledReason ? 0.45 : 1,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                        Save Meal
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={Boolean(preparedSaveDisabledReason)}
                      onPress={() => handleSavePreparedMeal(true)}
                      style={{
                        flex: 1,
                        backgroundColor: palette.ink,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                        opacity: preparedSaveDisabledReason ? 0.45 : 1,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                        Save & Log 1
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : logModalTab === "photo" ? (
              <View style={{ gap: 12 }}>
                <View
                  style={{
                    backgroundColor: palette.card,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: palette.border,
                    padding: 13,
                    gap: 10,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                    Meal Photo & Barcode Scan
                  </Text>
                  <View style={{ gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Optional Photo Hint
                    </Text>
                    <TextInput
                      value={photoHintDraft}
                      onChangeText={setPhotoHintDraft}
                      placeholder="e.g. grilled salmon, quinoa, olive oil"
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 13,
                      }}
                    />
                  </View>

                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable
                      disabled={isAnalyzingMealPhoto}
                      onPress={() => void handleMealPhotoCapture("camera")}
                      style={{
                        flex: 1,
                        backgroundColor: palette.ink,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                        opacity: isAnalyzingMealPhoto ? 0.55 : 1,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                        Camera Photo
                      </Text>
                    </Pressable>

                    <Pressable
                      disabled={isAnalyzingMealPhoto}
                      onPress={() => void handleMealPhotoCapture("library")}
                      style={{
                        flex: 1,
                        borderWidth: 1,
                        borderColor: palette.ink,
                        backgroundColor: palette.card,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                        opacity: isAnalyzingMealPhoto ? 0.55 : 1,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                        Gallery Photo
                      </Text>
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => setBarcodeScanTarget("log")}
                    style={{
                      borderWidth: 1,
                      borderColor: palette.border,
                      backgroundColor: palette.subtle,
                      paddingVertical: 11,
                      borderRadius: 9,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                      Scan Barcode (UPC / EAN)
                    </Text>
                  </Pressable>

                  {isAnalyzingMealPhoto && (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <ActivityIndicator size="small" color={palette.text} />
                      <Text style={{ color: palette.sub, fontSize: 12 }}>
                        Analyzing plate & calculating USDA macros...
                      </Text>
                    </View>
                  )}

                  {photoAnalysisNote && (
                    <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                      {photoAnalysisNote}
                    </Text>
                  )}
                </View>

                <View
                  style={{
                    backgroundColor: palette.card,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: palette.border,
                    padding: 13,
                    gap: 8,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                    Smart Describe
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                    Type items & portions in one phrase to build an editable draft offline.
                  </Text>
                  <TextInput
                    value={describePhrase}
                    onChangeText={setDescribePhrase}
                    onSubmitEditing={handleBuildDraftFromDescription}
                    returnKeyType="done"
                    placeholder="e.g. 2 eggs + 150g greek yogurt + 1 banana"
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.subtle,
                      color: palette.text,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 9,
                      fontSize: 13,
                    }}
                  />
                  <Pressable
                    onPress={handleBuildDraftFromDescription}
                    style={{
                      backgroundColor: palette.ink,
                      paddingVertical: 10,
                      borderRadius: 8,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                      Build Draft
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: palette.card,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: palette.border,
                  padding: 13,
                  gap: 10,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                    Quick Calories & Macros
                  </Text>

                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Pressable
                      disabled={isScanningLabel}
                      onPress={() => void handleScanLabelForQuickMeal("camera")}
                      style={{
                        backgroundColor: palette.subtle,
                        borderWidth: 1,
                        borderColor: palette.border,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 7,
                        opacity: isScanningLabel ? 0.55 : 1,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "700" }}>
                        📷 Scan Label
                      </Text>
                    </Pressable>
                    <Pressable
                      disabled={isScanningLabel}
                      onPress={() => void handleScanLabelForQuickMeal("library")}
                      style={{
                        backgroundColor: palette.subtle,
                        borderWidth: 1,
                        borderColor: palette.border,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 7,
                        opacity: isScanningLabel ? 0.55 : 1,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "700" }}>
                        🖼 Photo
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {isScanningLabel && (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <ActivityIndicator size="small" color={palette.text} />
                    <Text style={{ color: palette.sub, fontSize: 11.5 }}>
                      Reading nutrition label...
                    </Text>
                  </View>
                )}

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Meal or Food Name
                    </Text>
                    <TextInput
                      value={customMealName}
                      onChangeText={setCustomMealName}
                      placeholder="e.g. Restaurant Chicken Plate"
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
                  <View style={{ width: 92, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Serving (g)
                    </Text>
                    <TextInput
                      value={customMealGrams}
                      onChangeText={setCustomMealGrams}
                      keyboardType="numeric"
                      placeholder="100"
                      placeholderTextColor={palette.muted}
                      style={{
                        backgroundColor: palette.subtle,
                        color: palette.text,
                        borderRadius: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 8,
                        fontSize: 13.5,
                        textAlign: "center",
                      }}
                    />
                  </View>
                </View>

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                      Calories (kcal)
                    </Text>
                    <TextInput
                      value={customMealKcal}
                      onChangeText={setCustomMealKcal}
                      keyboardType="numeric"
                      placeholder="550"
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
                      Protein (g)
                    </Text>
                    <TextInput
                      value={customMealProt}
                      onChangeText={setCustomMealProt}
                      keyboardType="numeric"
                      placeholder="45"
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
                      Carbs (g)
                    </Text>
                    <TextInput
                      value={customMealCarb}
                      onChangeText={setCustomMealCarb}
                      keyboardType="numeric"
                      placeholder="50"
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
                      Fat (g)
                    </Text>
                    <TextInput
                      value={customMealFat}
                      onChangeText={setCustomMealFat}
                      keyboardType="numeric"
                      placeholder="16"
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

                {customMealAtwater.atwaterKcal > 0 &&
                  (!customMealKcal.trim() || customMealAtwater.hasMacroMismatch) && (
                    <Pressable
                      onPress={() => setCustomMealKcal(String(customMealAtwater.atwaterKcal))}
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: customMealAtwater.hasMacroMismatch
                          ? palette.motivateBg
                          : palette.subtle,
                        borderWidth: 1,
                        borderColor: customMealAtwater.hasMacroMismatch
                          ? palette.motivateBorder
                          : palette.border,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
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
                        Macros ≈ {customMealAtwater.atwaterKcal} kcal · Tap to use
                      </Text>
                    </Pressable>
                  )}

                {quickKcalDisabledReason && (
                  <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                    {quickKcalDisabledReason}
                  </Text>
                )}

                <Pressable
                  onPress={() => setCustomMealSaveToPantry((v) => !v)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    backgroundColor: palette.subtle,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: customMealSaveToPantry ? palette.ink : palette.border,
                    paddingHorizontal: 11,
                    paddingVertical: 8,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "600" }}>
                    Save to Pantry
                  </Text>
                  <Text
                    style={{
                      color: customMealSaveToPantry ? palette.shoutoutAccent : palette.muted,
                      fontSize: 12,
                      fontWeight: "700",
                    }}
                  >
                    {customMealSaveToPantry ? "✓ On" : "Off"}
                  </Text>
                </Pressable>

                <Pressable
                  disabled={Boolean(quickKcalDisabledReason)}
                  onPress={handleAddCustomMeal}
                  style={{
                    backgroundColor: palette.ink,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                    opacity: quickKcalDisabledReason ? 0.45 : 1,
                  }}
                >
                  <Text style={{ color: palette.inkText, fontSize: 13.5, fontWeight: "700" }}>
                    Log Quick Meal
                  </Text>
                </Pressable>
              </View>
            )}
          </ScrollView>

          <BottomToastBanner
            toast={toast}
            bottomOffset={bottomSafePadding + 12}
            palette={palette}
            onTriggerUndo={() => {
              const undoFn = toast?.onUndo;
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              setToast(null);
              undoFn?.();
              flashNotice("Restored");
            }}
          />

          <BarcodeScannerModal
            visible={barcodeScanTarget === "log"}
            inlineOverlay
            productionOrigin={PRODUCTION_WEB_ORIGIN}
            palette={palette}
            bottomSafePadding={bottomSafePadding}
            onClose={() => setBarcodeScanTarget(null)}
            onResolvedDraft={handleBarcodeDraftResolved}
            onErrorNotice={(msg) => flashNotice(msg)}
          />
        </KeyboardAvoidingView>
      </Modal>

      {/* Prepared Meal Builder Modal ("Meals We Prepare") */}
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
              <FoodPrepImportCard
                importText={prepImportText}
                onChangeImportText={setPrepImportText}
                isImportingPhoto={isImportingPrepPhoto}
                onAutoFillText={handleAutoFillPrepFromText}
                onCapturePhoto={(src) => void handleImportPrepFromPhoto(src)}
                palette={palette}
              />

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
              {appState.utensils.length > 0 && (
                <View style={{ gap: 5 }}>
                  <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                    Default Bowl / Container (Optional)
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    <Pressable
                      onPress={() => setPrepDefaultUtensilId(undefined)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: !prepDefaultUtensilId ? palette.ink : palette.border,
                        backgroundColor: !prepDefaultUtensilId ? palette.ink : palette.subtle,
                      }}
                    >
                      <Text
                        style={{
                          color: !prepDefaultUtensilId ? palette.inkText : palette.sub,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        None
                      </Text>
                    </Pressable>
                    {appState.utensils.map((u) => {
                      const selected = prepDefaultUtensilId === u.id;
                      return (
                        <Pressable
                          key={u.id}
                          onPress={() => setPrepDefaultUtensilId(u.id)}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 7,
                            borderWidth: 1,
                            borderColor: selected ? palette.ink : palette.border,
                            backgroundColor: selected ? palette.ink : palette.subtle,
                          }}
                        >
                          <Text
                            style={{
                              color: selected ? palette.inkText : palette.sub,
                              fontSize: 11.5,
                              fontWeight: "600",
                            }}
                          >
                            {u.name} ({u.volumeMl}ml)
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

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

              {preparedSaveDisabledReason && (
                <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                  {preparedSaveDisabledReason}
                </Text>
              )}

              <View style={{ flexDirection: "row", gap: 8, paddingTop: 4 }}>
                <Pressable
                  disabled={Boolean(preparedSaveDisabledReason)}
                  onPress={() => handleSavePreparedMeal(false)}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: palette.ink,
                    backgroundColor: palette.card,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                    opacity: preparedSaveDisabledReason ? 0.45 : 1,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                    Save Meal
                  </Text>
                </Pressable>
                <Pressable
                  disabled={Boolean(preparedSaveDisabledReason)}
                  onPress={() => handleSavePreparedMeal(true)}
                  style={{
                    flex: 1,
                    backgroundColor: palette.ink,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                    opacity: preparedSaveDisabledReason ? 0.45 : 1,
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

      {/* Quick Guide Modal ("How LeanLift Works" — 4 Compact Setup Cards) */}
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
                How LeanLift Works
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

              {Boolean(appState.phaseConfig.setupChecklistDismissed) && (
                <Pressable
                  onPress={() => {
                    commitState((prev) => ({
                      ...prev,
                      phaseConfig: {
                        ...prev.phaseConfig,
                        setupChecklistDismissed: false,
                      },
                    }));
                    setSetupChecklistExpanded(true);
                    setShowQuickGuideModal(false);
                    setActiveTab("today");
                    flashNotice("Setup checklist restored on Today");
                  }}
                  style={{
                    borderWidth: 1,
                    borderColor: palette.border,
                    backgroundColor: palette.subtle,
                    paddingVertical: 11,
                    borderRadius: 9,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                    Show Setup Checklist on Today
                  </Text>
                </Pressable>
              )}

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

      {/* Full-Screen Sticky-Header 4-Tab Settings Modal (`Goal` · `Foods` · `Hevy` · `Data`) */}
      <Modal
        visible={showSettingsModal}
        animationType="slide"
        onRequestClose={closeSettingsModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1, backgroundColor: palette.bg }}
        >
          <View
            style={{
              paddingTop: topSafePadding,
              paddingHorizontal: 18,
              paddingBottom: 12,
              backgroundColor: palette.card,
              borderBottomWidth: 1,
              borderBottomColor: palette.border,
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
              <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
                Settings
              </Text>
              <Pressable
                hitSlop={6}
                onPress={closeSettingsModal}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  backgroundColor: palette.subtle,
                  borderWidth: 1,
                  borderColor: palette.border,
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
                  ["data", "Data", "settings-tab-data"],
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
                        fontSize: 12.5,
                        fontWeight: "700",
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ flex: 1, paddingHorizontal: 18 }}>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingTop: 14,
                paddingBottom: 28 + bottomSafePadding,
                gap: 12,
              }}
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
                                  borderColor: isRecipePreparedOnDate(rec, activeDateKey)
                                    ? palette.shoutoutAccent
                                    : palette.border,
                                  backgroundColor: isRecipePreparedOnDate(rec, activeDateKey)
                                    ? palette.shoutoutBg
                                    : palette.subtle,
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text
                                  style={{
                                    color: isRecipePreparedOnDate(rec, activeDateKey)
                                      ? palette.shoutoutAccent
                                      : palette.sub,
                                    fontSize: 10.5,
                                    fontWeight: "700",
                                  }}
                                >
                                  {isRecipePreparedOnDate(rec, activeDateKey) ? "✓ Today" : "Today"}
                                </Text>
                              </Pressable>

                              <Pressable
                                hitSlop={6}
                                onPress={() => {
                                  closeSettingsModal();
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
                                onPress={() => handleDeletePreparedMeal(rec)}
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

                  {/* Sub-Section 1.5: Bowls & Containers Manager */}
                  <BowlsManagerSection
                    utensils={appState.utensils}
                    palette={palette}
                    productionOrigin={PRODUCTION_WEB_ORIGIN}
                    hevyToken={hevyToken || undefined}
                    onAddPresetBowl={handleAddPresetBowl}
                    onSaveCustomBowl={handleSaveCustomBowl}
                    onDeleteBowl={handleDeleteUtensil}
                    onNotice={(msg) => flashNotice(msg)}
                  />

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
                      {/* Compact Barcode Lookup, Camera Scan & Nutrition Label OCR Row */}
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
                          onPress={() => setBarcodeScanTarget("pantry")}
                          style={{
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            paddingHorizontal: 11,
                            justifyContent: "center",
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                            Scan
                          </Text>
                        </Pressable>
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
                        <Pressable
                          disabled={isScanningLabel}
                          onPress={() => void handleScanLabelForPantry("camera")}
                          style={{
                            flex: 1,
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            paddingVertical: 7,
                            borderRadius: 7,
                            alignItems: "center",
                            opacity: isScanningLabel ? 0.55 : 1,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                            📷 Scan Label
                          </Text>
                        </Pressable>
                        <Pressable
                          disabled={isScanningLabel}
                          onPress={() => void handleScanLabelForPantry("library")}
                          style={{
                            flex: 1,
                            backgroundColor: palette.card,
                            borderWidth: 1,
                            borderColor: palette.border,
                            paddingVertical: 7,
                            borderRadius: 7,
                            alignItems: "center",
                            opacity: isScanningLabel ? 0.55 : 1,
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
                            🖼 Label Photo
                          </Text>
                        </Pressable>
                      </View>

                      {isScanningLabel && (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <ActivityIndicator size="small" color={palette.text} />
                          <Text style={{ color: palette.sub, fontSize: 11.5 }}>
                            Reading nutrition label...
                          </Text>
                        </View>
                      )}

                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <View style={{ flex: 1, gap: 3 }}>
                          <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                            Food Name
                          </Text>
                          <TextInput
                            value={newBrandName}
                            onChangeText={setNewBrandName}
                            placeholder="e.g. 0% Greek Yogurt"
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
                        </View>
                        <View style={{ width: 92, gap: 3 }}>
                          <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                            Serving (g)
                          </Text>
                          <TextInput
                            value={newBrandGrams}
                            onChangeText={setNewBrandGrams}
                            keyboardType="numeric"
                            placeholder="100"
                            placeholderTextColor={palette.muted}
                            style={{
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
                      </View>

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        {(
                          [
                            ["kcal", newBrandKcal, setNewBrandKcal],
                            ["Protein (g)", newBrandProt, setNewBrandProt],
                            ["Carbs (g)", newBrandCarb, setNewBrandCarb],
                            ["Fat (g)", newBrandFat, setNewBrandFat],
                          ] as const
                        ).map(([lbl, val, setter]) => (
                          <View key={lbl} style={{ flex: 1, gap: 3 }}>
                            <Text
                              numberOfLines={1}
                              style={{ color: palette.muted, fontSize: 10, fontWeight: "600" }}
                            >
                              {lbl}
                            </Text>
                            <TextInput
                              value={val}
                              onChangeText={setter}
                              keyboardType="numeric"
                              placeholder="0"
                              placeholderTextColor={palette.muted}
                              style={{
                                backgroundColor: palette.card,
                                color: palette.text,
                                borderRadius: 7,
                                paddingHorizontal: 8,
                                paddingVertical: 6,
                                fontSize: 12.5,
                              }}
                            />
                          </View>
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
                            onPress={() => handleDeletePantryBrand(b)}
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
              ) : settingsTab === "hevy" ? (
                <>
                  {/* Hevy Account Two-Way OAuth, API Key & Honest Sync Copy */}
                  <View
                    style={{
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      gap: 10,
                    }}
                  >
                    <View style={{ gap: 4 }}>
                      <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                        Hevy Connection
                      </Text>
                      {isHevyConnected && (
                        <Text
                          style={{
                            color: palette.shoutoutAccent,
                            fontSize: 12.5,
                            fontWeight: "700",
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          Connected
                          {appState.profile.hevyUsername
                            ? ` @${appState.profile.hevyUsername}`
                            : ""}
                          {syncTimeHm ? ` · synced ${syncTimeHm}` : ""}
                        </Text>
                      )}
                      <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                        {hevyToken
                          ? "Hevy OAuth syncs workouts, routines, and body weight with Hevy, and backs up meals, pantry foods, and goals across web & phone."
                          : hevyDevApiKey
                            ? "Hevy Developer API key syncs workouts and routines with Hevy. Connect Hevy OAuth (or export a Transfer Code in Data) to back up meals across devices."
                            : "Connect Hevy OAuth to sync workouts, routines & body weight, and back up your meals and goals across web & phone."}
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
                          onPress={() => {
                            if (hevyTokenRef.current) {
                              void pullAndMergeCloudState(hevyTokenRef.current);
                            }
                            void handleSyncWithHevy();
                          }}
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
                            backgroundColor: palette.subtle,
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
                            backgroundColor: palette.subtle,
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
                          hevyTokenRef.current = "";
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
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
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
                              backgroundColor: active ? palette.ink : palette.subtle,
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
                </>
              ) : (
                <>
                  {/* Tab 4 — Data: Portable LL1/CB1 Transfer Code, Cloud Merge, Privacy/Terms & 2-Tap Reset */}
                  <View
                    style={{
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      gap: 10,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                      Transfer Code Backup
                    </Text>
                    <Text style={{ color: palette.sub, fontSize: 12, lineHeight: 17 }}>
                      Export a portable transfer code to move or merge meals, prepared recipes, pantry foods, and weigh-ins across devices without an account.
                    </Text>

                    <Pressable
                      testID="btn-copy-transfer-code"
                      onPress={() => void handleGenerateAndShareTransferCode()}
                      style={{
                        backgroundColor: palette.ink,
                        paddingVertical: 10,
                        borderRadius: 8,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                        Copy Transfer Code
                      </Text>
                    </Pressable>

                    {generatedTransferCode.length > 0 && (
                      <View style={{ gap: 4 }}>
                        <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
                          Generated Transfer Code (long-press to select & copy)
                        </Text>
                        <TextInput
                          value={generatedTransferCode}
                          editable={false}
                          selectTextOnFocus
                          multiline
                          numberOfLines={2}
                          style={{
                            backgroundColor: palette.subtle,
                            color: palette.text,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            fontSize: 11.5,
                            maxHeight: 68,
                          }}
                        />
                      </View>
                    )}

                    <View
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        paddingTop: 10,
                        gap: 6,
                      }}
                    >
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Import Transfer Code (Non-Destructive Merge)
                      </Text>
                      <TextInput
                        value={importTransferCodeInput}
                        onChangeText={setImportTransferCodeInput}
                        placeholder="Paste LL1:... or CB1:... transfer code"
                        placeholderTextColor={palette.muted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={{
                          backgroundColor: palette.subtle,
                          color: palette.text,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 12.5,
                        }}
                      />
                      <Pressable
                        testID="btn-import-transfer-code"
                        disabled={!importTransferCodeInput.trim()}
                        onPress={handleImportTransferCode}
                        style={{
                          borderWidth: 1,
                          borderColor: palette.ink,
                          backgroundColor: palette.card,
                          paddingVertical: 9,
                          borderRadius: 8,
                          alignItems: "center",
                          opacity: importTransferCodeInput.trim() ? 1 : 0.45,
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: "700" }}>
                          Import Transfer Code
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  <View
                    style={{
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Pressable
                      onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/privacy`)}
                    >
                      <Text style={{ color: palette.sub, fontSize: 13, fontWeight: "600" }}>
                        Privacy Policy
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/terms`)}
                    >
                      <Text style={{ color: palette.sub, fontSize: 13, fontWeight: "600" }}>
                        Terms of Service
                      </Text>
                    </Pressable>
                  </View>

                  <View
                    style={{
                      backgroundColor: palette.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: palette.border,
                      padding: 13,
                      gap: 8,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "700" }}>
                      Device Storage
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      Clears meals, weigh-ins, routines, and saved credentials stored on this phone.
                    </Text>

                    {!confirmResetLocalData ? (
                      <Pressable
                        testID="btn-reset-local-data"
                        onPress={() => setConfirmResetLocalData(true)}
                        style={{
                          alignSelf: "flex-start",
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          paddingHorizontal: 13,
                          paddingVertical: 8,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ color: palette.protein, fontSize: 13, fontWeight: "700" }}>
                          Reset Local Data
                        </Text>
                      </Pressable>
                    ) : (
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Pressable
                          testID="btn-confirm-reset-local-data"
                          onPress={handleExecuteResetLocalData}
                          style={{
                            flex: 1,
                            backgroundColor: palette.protein,
                            paddingVertical: 10,
                            borderRadius: 8,
                            alignItems: "center",
                          }}
                        >
                          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                            Confirm Reset
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setConfirmResetLocalData(false)}
                          style={{
                            flex: 1,
                            borderWidth: 1,
                            borderColor: palette.border,
                            backgroundColor: palette.subtle,
                            paddingVertical: 10,
                            borderRadius: 8,
                            alignItems: "center",
                          }}
                        >
                          <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                            Cancel
                          </Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                </>
              )}
            </ScrollView>
          </View>

          <BottomToastBanner
            toast={toast}
            bottomOffset={bottomSafePadding + 12}
            palette={palette}
            onTriggerUndo={() => {
              const undoFn = toast?.onUndo;
              if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
              setToast(null);
              undoFn?.();
              flashNotice("Restored");
            }}
          />

          <BarcodeScannerModal
            visible={barcodeScanTarget === "pantry"}
            inlineOverlay
            productionOrigin={PRODUCTION_WEB_ORIGIN}
            palette={palette}
            bottomSafePadding={bottomSafePadding}
            onClose={() => setBarcodeScanTarget(null)}
            onResolvedDraft={handleBarcodeDraftResolved}
            onErrorNotice={(msg) => flashNotice(msg)}
          />
        </KeyboardAvoidingView>
      </Modal>

      {/* Reconciling Hero Equation Breakdown Modal ("How this is calculated") */}
      <EnergyBreakdownModal
        visible={showEnergyMathModal}
        ledger={ledger}
        palette={palette}
        bottomSafePadding={bottomSafePadding}
        onClose={() => setShowEnergyMathModal(false)}
        onOpenGoalSettings={() => {
          syncDraftFormsFromState(appState);
          setSettingsTab("goal");
          setShowSettingsModal(true);
        }}
      />

      {/* Post-Workout 800×800 Share Card Modal (Today -> Activity) */}
      <WorkoutShareCardModal
        visible={Boolean(shareCardWorkout && activeShareCardPayload)}
        onClose={() => setShareCardWorkout(null)}
        productionOrigin={PRODUCTION_WEB_ORIGIN}
        hevyToken={hevyToken || undefined}
        canAttachToHevy={
          isHevyConnected &&
          !isSamplePreview &&
          Boolean(
            shareCardWorkout &&
              !shareCardWorkout.id.startsWith("wk_prev_") &&
              (shareCardWorkout.media?.length ?? 0) < 3
          )
        }
        payload={activeShareCardPayload}
        palette={palette}
        bottomSafePadding={bottomSafePadding}
        onNotice={(msg) => flashNotice(msg)}
      />

      {/* Single Sticky Primary "+ Log" Button above Bottom Dock on Today */}
      {activeTab === "today" && (
        <Pressable
          testID="btn-open-log-sheet"
          onPress={() => openLogSheet("search")}
          style={{
            position: "absolute",
            right: 16,
            bottom: bottomSafePadding + 54,
            backgroundColor: palette.ink,
            borderRadius: 999,
            paddingHorizontal: 18,
            paddingVertical: 11,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            borderWidth: 1,
            borderColor: palette.border,
            shadowColor: "#000000",
            shadowOpacity: 0.16,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 3 },
            elevation: 4,
          }}
        >
          <Text
            style={{
              color: palette.inkText,
              fontSize: 13.5,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            + Log{mealDraftItems.length > 0 ? ` (${mealDraftItems.length})` : ""}
          </Text>
        </Pressable>
      )}

      {/* Bottom Toast Banner with Optional 5s Undo (Never Overlaps Top Header or + Log Button) */}
      <BottomToastBanner
        toast={!showLogModal && !showSettingsModal ? toast : null}
        bottomOffset={bottomSafePadding + (activeTab === "today" ? 104 : 54)}
        palette={palette}
        onTriggerUndo={() => {
          const undoFn = toast?.onUndo;
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setToast(null);
          undoFn?.();
          flashNotice("Restored");
        }}
      />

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

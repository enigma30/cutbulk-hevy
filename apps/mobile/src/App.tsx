import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import Storage from "expo-sqlite/kv-store";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  CURATED_HEVY_TEMPLATES_BY_ID,
} from "@cutbulk/hevy-client/catalog";
import {
  aggregateDailyNutrients,
  aggregateMealNutrients,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
  searchFoodReferences,
  validateOrEstimateAtwaterCalories,
} from "@cutbulk/nutrition-engine";
import {
  addDaysToDateKey,
  cmToFeetInches,
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  estimateExtraActivityBurn,
  estimateRoutineDurationMinutes,
  evaluateJourneyCoachInsight,
  feetInchesToCm,
  recommendJourneyRoutine,
  type SuggestedRoutineExerciseItem,
} from "@cutbulk/phase-engine";
import {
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
  type HouseholdUtensil,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type NutrientProfile,
  type RoutineConversionPlan,
  type ScaleEntry,
  type UtensilType,
  type WeightUnit,
} from "@cutbulk/shared";

const PRODUCTION_WEB_ORIGIN = "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app";
const MOBILE_STATE_STORAGE_KEY = "cutbulk_hevy_mobile_clean_v5";
const MOBILE_THEME_STORAGE_KEY = "cutbulk_hevy_mobile_theme_v5";
const MOBILE_HEVY_AUTH_STORAGE_KEY = "cutbulk_hevy_mobile_token_v6";

type EquipmentKind = "barbell" | "dumbbell" | "cable" | "machine" | "bodyweight";
type RoutineDayOffset = 0 | 1 | 2 | 3;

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
  { key: "moderately_active", label: "Mod" },
  { key: "very_active", label: "Active" },
];

const MEAL_SLOT_OPTIONS: Array<{ key: MealSlot; label: string }> = [
  { key: "breakfast", label: "Breakfast" },
  { key: "lunch", label: "Lunch" },
  { key: "dinner", label: "Dinner" },
  { key: "snack", label: "Snack" },
];

const UTENSIL_TYPE_OPTIONS: Array<{ key: UtensilType; label: string }> = [
  { key: "bowl", label: "Bowl" },
  { key: "meal_prep_box", label: "Prep Box" },
  { key: "plate", label: "Plate" },
  { key: "shaker", label: "Shaker" },
];

const ROUTINE_DAY_TABS: Array<{ offset: RoutineDayOffset; label: string }> = [
  { offset: 0, label: "Today" },
  { offset: 1, label: "Day 2" },
  { offset: 2, label: "Day 3" },
  { offset: 3, label: "Day 4" },
];

// ---------------------------------------------------------------------------
// Deterministic $0 On-Device Smart Meal Text Parser (100% @cutbulk/nutrition-engine math)
// ---------------------------------------------------------------------------

const LIFTER_SYNONYMS: Record<string, string[]> = {
  whey: ["whey", "isolate", "shake", "scoop", "scoops", "protein"],
  chicken: ["chicken", "breast", "grilled chicken", "shawarma"],
  turkey: ["turkey", "ground turkey"],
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
  /\b(bowl|shake|combo|plate|skillet|stew|shakshuka|shawarma|sandwich|wrap|proats)\b/i;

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

  const countMatch = segment.match(
    /\b(\d+(?:\.\d+)?)\s*(?:x\b|pieces?|slices?|servings?|bowls?|plates?|eggs?|pitas?|wraps?|tortillas?|fillets?)?\b/i
  );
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
        name: `${ref.name} (${q} ${effUnit})`,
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
        name: `${b.productName} (${effQty} ${effUnit})`,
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
      const effUnit: MealLogItem["unit"] =
        unit ?? (r.yieldType === "pieces" ? "piece" : "serving");
      const effQty = round2(qty ?? (r.yieldType === "pieces" ? 2 : 1));
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "recipe",
        sourceId: r.id,
        name: `${r.name} (${effQty}×)`,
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
        name: `${bestRef.name} (${effQty} ${effUnit})`,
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

// ---------------------------------------------------------------------------
// Helpers & Monochrome Editorial SVG Icons
// ---------------------------------------------------------------------------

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

function estimateFoodDensityGPerMl(ref: FoodReferenceItem): number {
  if (ref.densityGPerMl && ref.densityGPerMl > 0) return ref.densityGPerMl;
  if (ref.unitWeightsG.cup && ref.unitWeightsG.cup > 0) {
    return round2(ref.unitWeightsG.cup / 240);
  }
  return 0.8;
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

function IconRoutineNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="3" stroke={color} strokeWidth={1.9} />
      <Path d="M8 9h8M8 13h8M8 17h5" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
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

function createDefaultMobileState(todayKey: string): CutBulkAppState {
  const clean = createCleanAppState({ todayDateKey: todayKey });
  return {
    ...clean,
    profile: {
      ...clean.profile,
      sex: "male",
      dailyActivityLevel: "lightly_active",
    },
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
    utensils: Array.isArray(raw.utensils) && raw.utensils.length > 0 ? raw.utensils : clean.utensils,
    recipes: Array.isArray(raw.recipes) ? raw.recipes : clean.recipes,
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

  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<"today" | "routine">("today");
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

  // Onboarding wizard (auto-shown when !onboardingCompleted, or re-opened from Settings)
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [obPreset, setObPreset] = useState<"cut_10" | "bulk_5" | "maintain" | "custom">("cut_10");
  const [obCurrentWeight, setObCurrentWeight] = useState("80");
  const [obGoalWeight, setObGoalWeight] = useState("70");
  const [obMonths, setObMonths] = useState("6");
  const [obAge, setObAge] = useState("29");
  const [obHeightCm, setObHeightCm] = useState("176");
  const [obHeightFt, setObHeightFt] = useState("5");
  const [obHeightIn, setObHeightIn] = useState("9");
  const [obSex, setObSex] = useState<BiologicalSex>("male");
  const [obActivityLevel, setObActivityLevel] = useState<DailyActivityLevel>("lightly_active");

  // Meal composer + Slot + Quick Text + Kitchen Bowl / Grams selector
  const [activeMealSlot, setActiveMealSlot] = useState<MealSlot>("lunch");
  const [foodComposer, setFoodComposer] = useState<"none" | "search" | "custom">("none");
  const [quickMealText, setQuickMealText] = useState("");
  const [foodQuery, setFoodQuery] = useState("");
  const [selectedUtensilId, setSelectedUtensilId] = useState<string | null>(null);
  const [gramsOverride, setGramsOverride] = useState("");
  const [bowlPortionMult, setBowlPortionMult] = useState<number>(1);

  const [customMealName, setCustomMealName] = useState("");
  const [customMealKcal, setCustomMealKcal] = useState("");
  const [customMealProt, setCustomMealProt] = useState("");
  const [customMealCarb, setCustomMealCarb] = useState("");
  const [customMealFat, setCustomMealFat] = useState("");

  // Extra Activity composer (including Walk/Cycle/Run distance km)
  const [showActivityComposer, setShowActivityComposer] = useState(false);
  const [actType, setActType] = useState<ExtraActivityType>("run");
  const [actMinutes, setActMinutes] = useState("30");
  const [actDistanceKm, setActDistanceKm] = useState("");
  const [actIntensity, setActIntensity] = useState<ActivityIntensity>("moderate");
  const [actKcalOverride, setActKcalOverride] = useState("");

  // Routine tab state
  const [routineSource, setRoutineSource] = useState<"suggested" | "saved">("suggested");
  const [selectedDayOffset, setSelectedDayOffset] = useState<RoutineDayOffset>(0);
  const [savedRoutineIdx, setSavedRoutineIdx] = useState(0);
  const [editedDayRows, setEditedDayRows] = useState<
    Partial<Record<RoutineDayOffset, SuggestedRoutineExerciseItem[]>>
  >({});
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");

  // Settings Modal (Goal | Kitchen | Hevy)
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

  // Kitchen settings: Add Bowl & Add Custom Food
  const [newBowlName, setNewBowlName] = useState("");
  const [newBowlMl, setNewBowlMl] = useState("");
  const [newBowlType, setNewBowlType] = useState<UtensilType>("bowl");

  const [newBrandName, setNewBrandName] = useState("");
  const [newBrandGrams, setNewBrandGrams] = useState("100");
  const [newBrandKcal, setNewBrandKcal] = useState("");
  const [newBrandProt, setNewBrandProt] = useState("");
  const [newBrandCarb, setNewBrandCarb] = useState("");
  const [newBrandFat, setNewBrandFat] = useState("");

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

    setObCurrentWeight(formatWeightNumber(curKg, u));
    setObGoalWeight(formatWeightNumber(goalKg, u));
    setObMonths(months);
    setObAge(age);
    setObHeightCm(String(cm));
    setObHeightFt(String(fi.feet));
    setObHeightIn(String(fi.inches));
    setObSex(sexVal);
    setObActivityLevel(actVal);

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

          return {
            ...prev,
            profile: {
              ...prev.profile,
              hevyUsername: data.userInfo?.username || prev.profile.hevyUsername,
              hevyUserId: data.userInfo?.id || prev.profile.hevyUserId,
              isHevyPro:
                typeof data.userInfo?.is_pro === "boolean"
                  ? data.userInfo.is_pro
                  : prev.profile.isHevyPro,
              baselineWeightKg: latestScaleKg ?? prev.profile.baselineWeightKg,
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

  // Hydrate persisted SQLite KV state + Hevy token
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rawState, rawTheme, rawAuth] = await Promise.all([
          Storage.getItemAsync(MOBILE_STATE_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_THEME_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_HEVY_AUTH_STORAGE_KEY),
        ]);
        if (!active) return;
        if (rawTheme === "dark" || rawTheme === "light") {
          setTheme(rawTheme);
        }
        if (rawState) {
          const parsed = JSON.parse(rawState) as Partial<CutBulkAppState>;
          if (parsed && typeof parsed === "object") {
            const normalized = normalizeHydratedState(parsed, todayKey);
            setAppState(normalized);
            syncDraftFormsFromState(normalized);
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

      commitState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          hevyUsername: params.username || prev.profile.hevyUsername,
          weightUnit:
            params.unit === "lbs" || params.unit === "kg"
              ? params.unit
              : prev.profile.weightUnit,
        },
      }), token);

      flashNotice(
        params.username ? `Connected Hevy (@${params.username})` : "Connected to Hevy"
      );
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

  function openHevyOAuthFlow() {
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

  // Core Daily Energy Ledger & Journey Coach Insight (for activeDateKey)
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

  // Onboarding Live Preview (with Sex, DailyActivity, and Imperial ft/in Height support)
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
      },
      scaleEntries: [
        {
          dateKey: todayKey,
          weightKg: curKg,
          source: "local",
          syncedToHevy: false,
        },
      ],
    };

    const draftLedger = computeDailyEnergyLedger({
      state: draftState,
      dateKey: todayKey,
      templatesById: mergedTemplatesById,
    });

    return {
      curKg,
      goalKg,
      months,
      weeks,
      age,
      height,
      rate,
      bmrKcal: Math.round(draftLedger.bmrKcal),
      dailyTargetKcal: Math.round(draftLedger.recommendedIntakeKcal),
      proteinG: Math.round(draftLedger.macroTargets.proteinG),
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
    unit,
    appState,
    todayKey,
    mergedTemplatesById,
  ]);

  // Settings Goal Live Preview (Start Weight -> Target Weight timeline)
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

  function handleCompleteOnboarding() {
    const { curKg, goalKg, weeks, age, height, rate } = onboardingPreview;
    const fi = cmToFeetInches(height);
    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        baselineWeightKg: curKg,
        ageYears: age,
        heightCm: height,
        sex: obSex,
        dailyActivityLevel: obActivityLevel,
      },
      phaseConfig: {
        ...prev.phaseConfig,
        onboardingCompleted: true,
        phaseType: rate.phaseType,
        startWeightKg: curKg,
        goalWeightKg: goalKg,
        targetDurationWeeks: weeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
        startedAtDateKey: prev.phaseConfig.onboardingCompleted
          ? prev.phaseConfig.startedAtDateKey
          : todayKey,
      },
      scaleEntries: [
        ...prev.scaleEntries.filter((e) => e.dateKey !== todayKey),
        {
          dateKey: todayKey,
          weightKg: curKg,
          source: "local" as const,
          syncedToHevy: false,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    }));
    setEditedDayRows({});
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

  // Non-Hevy & Hevy Weight Check-In (does NOT overwrite phaseConfig.startWeightKg!)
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
    setEditedDayRows({});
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
    setEditedDayRows({});
    flashNotice("Maintenance locked in");
  }

  // Kitchen Bowl / Grams & Quick Text Food Logging
  const activeUtensil = useMemo(
    () => appState.utensils.find((u) => u.id === selectedUtensilId) ?? null,
    [appState.utensils, selectedUtensilId]
  );

  function computeReferenceSelection(ref: FoodReferenceItem): {
    grams: number;
    label: string;
    nutrients: NutrientProfile;
  } {
    if (activeUtensil) {
      const fill = activeUtensil.defaultFillPct || 0.85;
      const density = estimateFoodDensityGPerMl(ref);
      const grams = Math.max(
        10,
        Math.round(activeUtensil.volumeMl * fill * bowlPortionMult * density)
      );
      return {
        grams,
        label: `${bowlPortionMult}× ${activeUtensil.name} (~${grams}g)`,
        nutrients: calculateReferenceServing({
          foodRef: ref,
          quantity: grams,
          unit: "g",
        }),
      };
    }
    const typedG = Number.parseFloat(gramsOverride);
    const defaultG = ref.unitWeightsG.serving ?? Object.values(ref.unitWeightsG)[0] ?? 150;
    const grams = Number.isFinite(typedG) && typedG > 0 ? Math.round(typedG) : defaultG;
    return {
      grams,
      label: `${grams}g`,
      nutrients: calculateReferenceServing({
        foodRef: ref,
        quantity: grams,
        unit: "g",
      }),
    };
  }

  function computeBrandSelection(brand: HouseholdBrand): {
    qty: number;
    unitType: MealLogItem["unit"];
    label: string;
    nutrients: NutrientProfile;
  } {
    if (activeUtensil) {
      const fill = activeUtensil.defaultFillPct || 0.85;
      const nutrients = calculateBrandServing({
        brand,
        quantity: bowlPortionMult,
        unit: "utensil",
        utensil: activeUtensil,
        fillRatio: fill,
      });
      const isScoopLike =
        activeUtensil.utensilType === "shaker" ||
        (brand.servingGrams <= 45 && brand.nutrientsPer100g.calories >= 320);
      const approxG = isScoopLike
        ? Math.round(bowlPortionMult * brand.servingGrams)
        : Math.round(activeUtensil.volumeMl * 0.85 * bowlPortionMult * fill);
      return {
        qty: bowlPortionMult,
        unitType: "utensil",
        label: `${bowlPortionMult}× ${activeUtensil.name} (~${approxG}g)`,
        nutrients,
      };
    }
    const typedG = Number.parseFloat(gramsOverride);
    const grams = Number.isFinite(typedG) && typedG > 0 ? Math.round(typedG) : brand.servingGrams;
    return {
      qty: grams,
      unitType: "g",
      label: `${grams}g`,
      nutrients: calculateBrandServing({
        brand,
        quantity: grams,
        unit: "g",
      }),
    };
  }

  function handleQuickTextMealParse() {
    if (!quickMealText.trim()) return;
    const parsed = analyzeMealOfflineSmart({
      userHint: quickMealText,
      recipes: appState.recipes,
      brands: appState.brands,
    });
    if (parsed.items.length === 0) {
      flashNotice("No matching food — try search below");
      return;
    }
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      mealSlot: activeMealSlot,
      items: parsed.items,
      totalNutrients: parsed.totalNutrients,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
    }));
    setQuickMealText("");
    setFoodComposer("none");
    flashNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  function handleAddUsdaFood(refId: string) {
    const ref = findFoodReferenceById(refId);
    if (!ref) return;
    const sel = computeReferenceSelection(ref);
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "reference",
      sourceId: ref.id,
      name: `${ref.name} (${sel.label})`,
      utensilId: activeUtensil?.id,
      unit: activeUtensil ? "utensil" : "g",
      fillRatio: activeUtensil ? activeUtensil.defaultFillPct || 0.85 : undefined,
      confirmedQty: activeUtensil ? bowlPortionMult : sel.grams,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: sel.nutrients,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      mealSlot: activeMealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
    }));
    setFoodComposer("none");
    setFoodQuery("");
    flashNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  function handleAddBrandFood(brandId: string) {
    const brand = appState.brands.find((b) => b.id === brandId);
    if (!brand) return;
    const sel = computeBrandSelection(brand);
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: `${brand.productName} (${sel.label})`,
      utensilId: activeUtensil?.id,
      unit: sel.unitType,
      fillRatio: activeUtensil ? activeUtensil.defaultFillPct || 0.85 : undefined,
      confirmedQty: sel.qty,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: sel.nutrients,
    };
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      mealSlot: activeMealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };
    commitState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
    }));
    setFoodComposer("none");
    setFoodQuery("");
    flashNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  // Atwater Macro-Calorie Validation for both Custom Food forms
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
      loggedAt: new Date().toISOString(),
      mealSlot: activeMealSlot,
      items: [item],
      totalNutrients: item.nutrientsSnapshot,
    };

    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
      mealLogs: [meal, ...prev.mealLogs],
    }));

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
        const nextItems = m.items.map((it) => ({
          ...it,
          confirmedQty: round2(it.confirmedQty * factor),
          nutrientsSnapshot: scaleNutrients(it.nutrientsSnapshot, factor),
        }));
        return {
          ...m,
          items: nextItems,
          totalNutrients: aggregateMealNutrients(nextItems),
        };
      }),
    }));
  }

  // Extra Activity & Burn handlers (with Distance km for Run / Walk / Cycle)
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

  // Suggested & Saved Routines (Tab 2)
  const suggestedRoutine = useMemo(() => {
    const syncedHevyRoutines = appState.hevyRoutines.filter((r) => !r.id.startsWith("rt_"));
    return recommendJourneyRoutine({
      state: { ...appState, hevyRoutines: syncedHevyRoutines },
      ledger,
      dateKey: activeDateKey,
      catalog: mergedExerciseCatalog,
      templatesById: mergedTemplatesById,
      exerciseHistoryById,
      dayOffset: selectedDayOffset,
    });
  }, [
    appState,
    ledger,
    activeDateKey,
    mergedExerciseCatalog,
    mergedTemplatesById,
    exerciseHistoryById,
    selectedDayOffset,
  ]);

  const activeSavedRoutine =
    appState.hevyRoutines[
      Math.min(savedRoutineIdx, Math.max(0, appState.hevyRoutines.length - 1))
    ];

  const displayedExercises: SuggestedRoutineExerciseItem[] = useMemo(() => {
    if (routineSource === "saved" && activeSavedRoutine) {
      return activeSavedRoutine.exercises.map((ex) => ({
        templateId: ex.exercise_template_id,
        title: ex.title ?? mergedTemplatesById[ex.exercise_template_id]?.title ?? ex.exercise_template_id,
        sets: Math.max(1, ex.sets.length),
        repStart: ex.sets[0]?.rep_range?.start ?? 8,
        repEnd: ex.sets[0]?.rep_range?.end ?? ex.sets[0]?.reps ?? 10,
        restSeconds: ex.rest_seconds ?? 120,
      }));
    }
    return editedDayRows[selectedDayOffset] ?? suggestedRoutine.exercises;
  }, [
    routineSource,
    activeSavedRoutine,
    editedDayRows,
    selectedDayOffset,
    suggestedRoutine,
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
    if (routineSource === "saved" && activeSavedRoutine) {
      commitState((prev) => ({
        ...prev,
        hevyRoutines: prev.hevyRoutines.map((r) => {
          if (r.id !== activeSavedRoutine.id) return r;
          const updated = fn(displayedExercises);
          return {
            ...r,
            exercises: updated.map((row, idx) => ({
              index: idx,
              title: row.title,
              exercise_template_id: row.templateId,
              rest_seconds: row.restSeconds || 120,
              pinned_notes: r.exercises[idx]?.pinned_notes ?? [],
              sets: Array.from({ length: row.sets }, (_, si) => ({
                index: si,
                type: "normal" as const,
                weight_kg: null,
                reps: row.repEnd,
                rep_range: { start: row.repStart, end: row.repEnd },
              })),
            })),
          };
        }),
      }));
      return;
    }
    setEditedDayRows((prev) => ({
      ...prev,
      [selectedDayOffset]: fn(displayedExercises),
    }));
  }

  function handleResetEditedDayRoutine() {
    setEditedDayRows((prev) => {
      const next = { ...prev };
      delete next[selectedDayOffset];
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
    const dayLabel =
      ROUTINE_DAY_TABS.find((t) => t.offset === selectedDayOffset)?.label ?? "Today";
    return routineSource === "saved" && activeSavedRoutine
      ? activeSavedRoutine.title
      : `${suggestedRoutine.sessionTitle} (${dayLabel})`;
  }

  function handleSaveRoutine() {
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
    setRoutineSource("saved");
    setSavedRoutineIdx(0);
    flashNotice("Routine saved");
  }

  async function handlePushRoutineToHevy(replaceRoutineId?: string) {
    if (!displayedExercises.length || !isHevyConnected) return;
    setIsPushingRoutine(true);
    try {
      const title = resolveCurrentRoutineTitle();
      const existingRemoteId =
        replaceRoutineId ??
        (routineSource === "saved" &&
        activeSavedRoutine &&
        !activeSavedRoutine.id.startsWith("rt_")
          ? activeSavedRoutine.id
          : suggestedRoutine.sourceHevyRoutineId);

      const plan: RoutineConversionPlan = {
        ...(existingRemoteId ? { sourceRoutineId: existingRemoteId } : {}),
        title,
        targetPhase: phase,
        estimatedDurationMinutes: Math.max(20, liveMinutes),
        exerciseDiffs: displayedExercises.map((ex) => ({
          exerciseTemplateId: ex.templateId,
          exerciseTitle: ex.title,
          primaryMuscle:
            mergedTemplatesById[ex.templateId]?.primary_muscle_group ?? "other",
          beforeWorkingSets: ex.sets,
          afterWorkingSets: ex.sets,
          warmupSetsPreserved: 0,
          beforeRepRange: `${ex.repStart}-${ex.repEnd}`,
          afterRepRange: `${ex.repStart}-${ex.repEnd}`,
          restSeconds: ex.restSeconds || 120,
          coachingNote: ex.note || suggestedRoutine.adaptationTag,
          changeReason: suggestedRoutine.adaptationTag,
        })),
        hevyWritePayload: {
          routine: {
            title,
            folder_id: null,
            notes: null,
            exercises: displayedExercises.map((ex) => ({
              exercise_template_id: ex.templateId,
              superset_id: null,
              rest_seconds: ex.restSeconds || 120,
              pinned_notes: ex.note ? [{ content: `[CutBulk AI] ${ex.note}` }] : [],
              sets: Array.from({ length: ex.sets }, () => ({
                type: "normal" as const,
                weight_kg: null,
                reps: ex.repEnd,
                rep_range: { start: ex.repStart, end: ex.repEnd },
              })),
            })),
          },
        },
      };

      const res = await fetch(`${PRODUCTION_WEB_ORIGIN}/api/hevy/routines/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
        },
        body: JSON.stringify({
          mode: existingRemoteId ? "update_in_place" : "create_folder",
          folderTitle: "[CutBulk AI]",
          reason:
            phase === "cut"
              ? "cut_conversion"
              : phase === "lean_bulk"
                ? "bulk_conversion"
                : "ai_new_split",
          ...(replaceRoutineId ? { replaceRoutineId } : {}),
          ...(hevyDevApiKey ? { devApiKey: hevyDevApiKey } : {}),
          plans: [plan],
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
      if (Array.isArray(data.syncedRoutines) && data.syncedRoutines.length > 0) {
        const synced = data.syncedRoutines[0]!;
        commitState((prev) => ({
          ...prev,
          hevyRoutines: [
            synced,
            ...prev.hevyRoutines.filter((r) => r.id !== synced.id),
          ],
        }));
      }
      flashNotice("Synced routine to Hevy");
    } catch {
      flashNotice("Network error pushing routine");
    } finally {
      setIsPushingRoutine(false);
    }
  }

  function handleLogOfflineSessionBurn() {
    if (!displayedExercises.length) return;
    const estBurn = Math.max(60, Math.round(liveMinutes * 5.2));
    const entry: ExtraActivityLog = {
      id: `lift_${Date.now()}`,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      activityType: "other",
      title: resolveCurrentRoutineTitle(),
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

  // Settings Kitchen CRUD: Utensils & Custom Brands
  function handleAddKitchenBowl() {
    const ml = Math.round(Number.parseFloat(newBowlMl));
    if (!newBowlName.trim() || !Number.isFinite(ml) || ml < 30) return;
    const utensil: HouseholdUtensil = {
      id: `ut_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: newBowlName.trim(),
      utensilType: newBowlType,
      volumeMl: ml,
      defaultFillPct: 0.85,
      calibrationMode: "water_measured",
      visualSummary: `${ml}ml ${newBowlType.replace(/_/g, " ")}`,
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      utensils: [utensil, ...prev.utensils],
    }));
    setNewBowlName("");
    setNewBowlMl("");
    flashNotice(`Added ${utensil.name}`);
  }

  function handleAddKitchenCustomFood() {
    const kcal = kitchenBrandAtwater.effectiveCalories;
    const grams = Math.max(1, Number.parseFloat(newBrandGrams) || 100);
    if (!newBrandName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const p = Number.parseFloat(newBrandProt) || 0;
    const c = Number.parseFloat(newBrandCarb) || 0;
    const f = Number.parseFloat(newBrandFat) || 0;
    const factor100 = 100 / grams;

    const brand: HouseholdBrand = {
      id: `brand_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom",
      productName: newBrandName.trim(),
      category: "other",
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
    setNewBrandName("");
    setNewBrandGrams("100");
    setNewBrandKcal("");
    setNewBrandProt("");
    setNewBrandCarb("");
    setNewBrandFat("");
    flashNotice(`Saved ${brand.productName}`);
  }

  const filteredBrands = useMemo(() => {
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

  const filteredUsdaFoods = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return FOOD_REFERENCE_DB.slice(0, 8);
    return FOOD_REFERENCE_DB.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q))
    ).slice(0, 14);
  }, [foodQuery]);

  const filteredExerciseCatalog = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return mergedExerciseCatalog.slice(0, 12);
    return mergedExerciseCatalog
      .filter((t) => t.title.toLowerCase().includes(q))
      .slice(0, 16);
  }, [exerciseSearch, mergedExerciseCatalog]);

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
  // FIRST-RUN GOAL JOURNEY ONBOARDING SCREEN
  // ---------------------------------------------------------------------------
  if (showOnboardingScreen) {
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

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 18,
            paddingBottom: 28 + bottomSafePadding,
            gap: 14,
          }}
        >
          <View style={{ gap: 4 }}>
            <Text style={{ color: palette.text, fontSize: 22, fontWeight: "700" }}>
              Set your goal & timeline
            </Text>
            <Text style={{ color: palette.sub, fontSize: 13, lineHeight: 19 }}>
              Daily calorie targets, protein, and weekly lifting sets calibrate directly to your timeline.
            </Text>
          </View>

          {/* 3 Goal Presets (Localized for KG vs LBS) */}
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
                    padding: 13,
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

          {/* Editable Goal & BMR Inputs */}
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

              <View style={{ width: 82, gap: 4 }}>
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

            {/* Compact Sex & Daily Activity Chips for Exact Mifflin-St Jeor + NEAT BMR Parity */}
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 52 }}>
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
                <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600", width: 52 }}>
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

            {/* Live 1-Line BMR & Daily Target Preview */}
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
                numberOfLines={1}
                style={{
                  color: palette.text,
                  fontSize: 12,
                  fontWeight: "600",
                  fontVariant: ["tabular-nums"],
                }}
              >
                BMR {onboardingPreview.bmrKcal} kcal · Daily Target{" "}
                {onboardingPreview.dailyTargetKcal} kcal · {onboardingPreview.proteinG}g P
              </Text>
            </View>
          </View>

          <Pressable
            testID="ob-start-plan"
            onPress={handleCompleteOnboarding}
            style={{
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

          <Pressable
            onPress={openHevyOAuthFlow}
            style={{
              paddingVertical: 8,
              alignItems: "center",
            }}
          >
            <Text style={{ color: palette.hevyLink, fontSize: 13, fontWeight: "600" }}>
              {isHevyConnected
                ? `Hevy Connected${appState.profile.hevyUsername ? ` (@${appState.profile.hevyUsername})` : ""} · Reconnect`
                : "Connect Hevy Account →"}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------------------------------------------------------------------------
  // MAIN 2-TAB APP (`Today` & `Routine`)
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

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flex: 1, backgroundColor: palette.bg }}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Top Safe-Area Editorial Header: [CB] CutBulk + Dynamic Progress Goal Pill + Settings Gear */}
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
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 96 + bottomSafePadding,
          gap: 12,
        }}
      >
        {activeTab === "today" ? (
          <>
            {/* 1. Shoutout / Motivation Strip (with 1-Tap "Maintain Here" when goalReached) */}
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

            {/* 2. Energy Balance Card (with subtle ‹ Today › Date Stepper) */}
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

                {/* ‹ Today › Date Stepper (0 down to -14 days) */}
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

              {/* 1-Line Burned = Base BMR + Hevy + Activity */}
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
                {Math.round(ledger.restingDailyBurnKcal)} (BMR {Math.round(ledger.bmrKcal)}) + Hevy{" "}
                {Math.round(ledger.hevyLiftBurnKcal)} + Activity{" "}
                {Math.round(ledger.extraActivityBurnKcal)}
              </Text>

              {/* 3 Macro Stat Tiles */}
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

            {/* 3. Meals Card (Meal Slots + Quick Text Parse + Kitchen Bowl / Grams + Atwater) */}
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
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Meals
                </Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <Pressable
                    testID="btn-add-food"
                    hitSlop={6}
                    onPress={() =>
                      setFoodComposer((m) => (m === "search" ? "none" : "search"))
                    }
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "search" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "search" ? palette.ink : palette.card,
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: foodComposer === "search" ? palette.inkText : palette.text,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      + Food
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
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 7,
                    }}
                  >
                    <Text
                      style={{
                        color: foodComposer === "custom" ? palette.inkText : palette.text,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      Custom
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* Compact Meal-Slot Chips */}
              <View style={{ flexDirection: "row", gap: 6 }}>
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
              </View>

              {foodComposer === "search" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  {/* 1-Line Quick Text Meal Parser ($0 offline analyzeMealOfflineSmart) */}
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <TextInput
                      value={quickMealText}
                      onChangeText={setQuickMealText}
                      onSubmitEditing={handleQuickTextMealParse}
                      returnKeyType="done"
                      placeholder="Quick text: 2 eggs and 1 bowl oats"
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
                      onPress={handleQuickTextMealParse}
                      style={{
                        backgroundColor: palette.ink,
                        paddingHorizontal: 12,
                        justifyContent: "center",
                        borderRadius: 7,
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
                        Parse
                      </Text>
                    </Pressable>
                  </View>

                  {/* Kitchen Bowl / Grams Selector */}
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6 }}
                  >
                    <Pressable
                      onPress={() => setSelectedUtensilId(null)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: selectedUtensilId === null ? palette.ink : palette.border,
                        backgroundColor: selectedUtensilId === null ? palette.ink : palette.card,
                      }}
                    >
                      <Text
                        style={{
                          color: selectedUtensilId === null ? palette.inkText : palette.sub,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        Grams (g)
                      </Text>
                    </Pressable>

                    {appState.utensils.map((ut) => {
                      const active = selectedUtensilId === ut.id;
                      return (
                        <Pressable
                          key={ut.id}
                          onPress={() => setSelectedUtensilId(ut.id)}
                          style={{
                            paddingHorizontal: 10,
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
                            {ut.name} ({ut.volumeMl}ml)
                          </Text>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      onPress={() => {
                        setSettingsTab("kitchen");
                        setShowSettingsModal(true);
                      }}
                      style={{
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: palette.border,
                        backgroundColor: palette.card,
                      }}
                    >
                      <Text style={{ color: palette.muted, fontSize: 11.5, fontWeight: "600" }}>
                        + Bowl
                      </Text>
                    </Pressable>
                  </ScrollView>

                  {activeUtensil ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={{ color: palette.muted, fontSize: 11.5 }}>Fill:</Text>
                      {([0.5, 1, 1.5, 2] as const).map((mult) => {
                        const active = bowlPortionMult === mult;
                        return (
                          <Pressable
                            key={mult}
                            onPress={() => setBowlPortionMult(mult)}
                            style={{
                              paddingHorizontal: 9,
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
                              {mult}× bowl
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : (
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <TextInput
                        value={foodQuery}
                        onChangeText={setFoodQuery}
                        placeholder="Search chicken, steak, oats, yogurt, pita..."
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
                        value={gramsOverride}
                        onChangeText={setGramsOverride}
                        keyboardType="numeric"
                        placeholder="Auto g"
                        placeholderTextColor={palette.muted}
                        style={{
                          width: 72,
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
                  )}

                  {activeUtensil && (
                    <TextInput
                      value={foodQuery}
                      onChangeText={setFoodQuery}
                      placeholder="Search chicken, steak, oats, yogurt, pita..."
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
                  )}

                  {/* Saved Custom / Pantry Brands */}
                  {filteredBrands.map((brand) => {
                    const sel = computeBrandSelection(brand);
                    return (
                      <Pressable
                        key={brand.id}
                        onPress={() => handleAddBrandFood(brand.id)}
                        style={{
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
                            Saved · {sel.label}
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
                          {Math.round(sel.nutrients.calories)} kcal ·{" "}
                          {Math.round(sel.nutrients.proteinG)}g P
                        </Text>
                      </Pressable>
                    );
                  })}

                  {/* 42 Global / Mediterranean USDA Foods */}
                  {filteredUsdaFoods.slice(0, 7).map((f) => {
                    const sel = computeReferenceSelection(f);
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => handleAddUsdaFood(f.id)}
                        style={{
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
                            {f.name}
                          </Text>
                          <Text style={{ color: palette.muted, fontSize: 11 }}>
                            USDA · {sel.label}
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
                          {Math.round(sel.nutrients.calories)} kcal ·{" "}
                          {Math.round(sel.nutrients.proteinG)}g P
                        </Text>
                      </Pressable>
                    );
                  })}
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

              {activeDateMeals.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No meals logged for {formatDateStepperLabel(selectedDateOffset, activeDateKey).toLowerCase()}.
                </Text>
              ) : (
                activeDateMeals.map((meal) => {
                  const slotLabel =
                    MEAL_SLOT_OPTIONS.find((s) => s.key === meal.mealSlot)?.label ??
                    meal.mealSlot.replace(/_/g, " ");
                  return (
                    <View
                      key={meal.id}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingVertical: 7,
                        borderTopWidth: 1,
                        borderTopColor: palette.border,
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={2}
                          style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}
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
                          {slotLabel} · {Math.round(meal.totalNutrients.calories)} kcal ·{" "}
                          {Math.round(meal.totalNutrients.proteinG)}g P ·{" "}
                          {Math.round(meal.totalNutrients.carbsG)}g C ·{" "}
                          {Math.round(meal.totalNutrients.fatG)}g F
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", gap: 5 }}>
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
                  );
                })
              )}
            </View>

            {/* 4. Activity & Burn Card (Synced Hevy Workouts + Distance km + 34x34 targets) */}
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

              {/* Synced Hevy Workouts on activeDateKey */}
              {activeDateHevyWorkouts.map((wk) => {
                const workingSets = wk.exercises.reduce(
                  (s, ex) => s + ex.sets.filter((st) => st.type !== "warmup").length,
                  0
                );
                return (
                  <View
                    key={wk.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: 6,
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                    }}
                  >
                    <View style={{ flex: 1, gap: 1 }}>
                      <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                        {wk.title}
                      </Text>
                      <Text style={{ color: palette.hevyLink, fontSize: 11.5, fontWeight: "600" }}>
                        Hevy · {wk.exercises.length} movements · {workingSets} sets
                      </Text>
                    </View>
                    {activeDateHevyWorkouts.length === 1 && ledger.hevyLiftBurnKcal > 0 && (
                      <Text
                        style={{
                          color: palette.text,
                          fontSize: 13,
                          fontWeight: "600",
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        +{Math.round(ledger.hevyLiftBurnKcal)} kcal
                      </Text>
                    )}
                  </View>
                );
              })}

              {activeDateHevyWorkouts.length === 0 && activeDateActivities.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No workouts or extra cardio logged.
                </Text>
              ) : (
                activeDateActivities.map((act) => (
                  <View
                    key={act.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: 7,
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                        {act.title} · {act.durationMinutes}m
                        {act.distanceKm ? ` · ${act.distanceKm} km` : ""}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                        {act.intensity.charAt(0).toUpperCase() + act.intensity.slice(1)} intensity
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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
                ))
              )}
            </View>
          </>
        ) : (
          <>
            {/* TAB 2 — ROUTINE: Suggested Daily/Weekly Routine + Saved + Two-Way Hevy Push */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {ROUTINE_DAY_TABS.map((tab) => {
                const active =
                  routineSource === "suggested" && selectedDayOffset === tab.offset;
                return (
                  <Pressable
                    key={tab.offset}
                    onPress={() => {
                      setRoutineSource("suggested");
                      setSelectedDayOffset(tab.offset);
                    }}
                    style={{
                      paddingHorizontal: 12,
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
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}

              {appState.hevyRoutines.length > 0 && (
                <Pressable
                  onPress={() => setRoutineSource("saved")}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: routineSource === "saved" ? palette.ink : palette.border,
                    backgroundColor: routineSource === "saved" ? palette.ink : palette.card,
                  }}
                >
                  <Text
                    style={{
                      color: routineSource === "saved" ? palette.inkText : palette.sub,
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Saved ({appState.hevyRoutines.length})
                  </Text>
                </Pressable>
              )}
            </ScrollView>

            {routineSource === "saved" && appState.hevyRoutines.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}
              >
                {appState.hevyRoutines.map((rt, rIdx) => {
                  const active = savedRoutineIdx === rIdx;
                  return (
                    <Pressable
                      key={rt.id}
                      onPress={() => setSavedRoutineIdx(rIdx)}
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
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: palette.text, fontSize: 15.5, fontWeight: "700" }}>
                    {routineSource === "saved" && activeSavedRoutine
                      ? activeSavedRoutine.title
                      : suggestedRoutine.sessionTitle}
                  </Text>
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
                        {routineSource === "saved"
                          ? activeSavedRoutine?.id.startsWith("rt_")
                            ? "Saved Routine"
                            : "Hevy Routine"
                          : suggestedRoutine.adaptationTag}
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
                  {routineSource === "suggested" &&
                    Boolean(editedDayRows[selectedDayOffset]) && (
                      <Pressable
                        hitSlop={6}
                        onPress={handleResetEditedDayRoutine}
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
                        setShowAddExercise(false);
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
                  No movements in this session. Tap + Movement or Reset.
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
                      {/* Top Row: Monochrome Equipment Glyph + Full Readable Exercise Title */}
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

                      {/* Bottom Row: Visual Set Pips + 34x34 Touch Targets [-][+][Swap][Remove] */}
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

              {/* Free Hevy 4-Routine Cap Inline Replacement Picker */}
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

              {routineSource === "suggested" ? (
                <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                  <Pressable
                    testID="btn-save-routine"
                    disabled={displayedExercises.length === 0}
                    onPress={handleSaveRoutine}
                    style={{
                      flex: 1,
                      backgroundColor: palette.ink,
                      paddingVertical: 12,
                      borderRadius: 9,
                      alignItems: "center",
                      opacity: displayedExercises.length === 0 ? 0.45 : 1,
                    }}
                  >
                    <Text style={{ color: palette.inkText, fontSize: 14, fontWeight: "700" }}>
                      Save Routine
                    </Text>
                  </Pressable>

                  {isHevyConnected && (
                    <Pressable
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
                        {isPushingRoutine ? "Syncing..." : "Sync to Hevy"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              ) : (
                activeSavedRoutine && (
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                    <Pressable
                      testID="btn-save-routine"
                      disabled={displayedExercises.length === 0}
                      onPress={
                        isHevyConnected
                          ? () => void handlePushRoutineToHevy()
                          : handleSaveRoutine
                      }
                      style={{
                        flex: 1,
                        backgroundColor: isHevyConnected ? palette.hevyLink : palette.ink,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                        opacity:
                          displayedExercises.length === 0 || isPushingRoutine ? 0.45 : 1,
                      }}
                    >
                      <Text
                        style={{
                          color: isHevyConnected ? "#FFFFFF" : palette.inkText,
                          fontSize: 13.5,
                          fontWeight: "700",
                        }}
                      >
                        {isHevyConnected
                          ? isPushingRoutine
                            ? "Syncing..."
                            : "Sync to Hevy"
                          : "Save Copy"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        commitState((prev) => {
                          const remaining = prev.hevyRoutines.filter(
                            (r) => r.id !== activeSavedRoutine.id
                          );
                          if (remaining.length === 0) setRoutineSource("suggested");
                          return { ...prev, hevyRoutines: remaining };
                        });
                        setSavedRoutineIdx(0);
                        flashNotice("Routine removed");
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
                  </View>
                )
              )}

              {/* Non-Hevy Offline Session Burn Credit Button */}
              {!isHevyConnected && displayedExercises.length > 0 && (
                <Pressable
                  onPress={handleLogOfflineSessionBurn}
                  style={{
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
                      fontSize: 12.5,
                      fontWeight: "600",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    Log Session Burn (+~{Math.round(liveMinutes * 5.2)} kcal)
                  </Text>
                </Pressable>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Settings Modal (`Goal` | `Kitchen` | `Hevy` tabs) wrapped in KeyboardAvoidingView */}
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

            {/* 3-Tab Segmented Switcher inside Settings Modal: Goal | Kitchen | Hevy */}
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
                  ["kitchen", "Kitchen", "settings-tab-kitchen"],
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
                  {/* 1-Row Current Weight Check-In (does NOT overwrite Start Weight) */}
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

                  {/* Sex & Activity Chips in Settings -> Goal */}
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

                  <Pressable
                    onPress={() => {
                      syncDraftFormsFromState(appState);
                      setShowSettingsModal(false);
                      setReopenOnboarding(true);
                    }}
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      paddingTop: 10,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: palette.sub, fontSize: 12.5, fontWeight: "600" }}>
                      Open Full Goal Setup Wizard
                    </Text>
                  </Pressable>
                </>
              ) : settingsTab === "kitchen" ? (
                <>
                  {/* Kitchen Bowl Onboarding */}
                  <View style={{ gap: 8 }}>
                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                      Kitchen Bowls & Shakers
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      Calibrate your bowls once in ml to log meals without weighing every portion.
                    </Text>

                    <View
                      style={{
                        backgroundColor: palette.subtle,
                        borderRadius: 9,
                        padding: 10,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: "row", gap: 6 }}>
                        {UTENSIL_TYPE_OPTIONS.map((opt) => {
                          const active = newBowlType === opt.key;
                          return (
                            <Pressable
                              key={opt.key}
                              onPress={() => setNewBowlType(opt.key)}
                              style={{
                                flex: 1,
                                paddingVertical: 5,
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
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={{ flexDirection: "row", gap: 6 }}>
                        <TextInput
                          value={newBowlName}
                          onChangeText={setNewBowlName}
                          placeholder="Bowl name (e.g. White Soup Bowl)"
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
                          value={newBowlMl}
                          onChangeText={setNewBowlMl}
                          keyboardType="numeric"
                          placeholder="ml"
                          placeholderTextColor={palette.muted}
                          style={{
                            width: 68,
                            backgroundColor: palette.card,
                            color: palette.text,
                            borderRadius: 7,
                            paddingHorizontal: 8,
                            paddingVertical: 7,
                            fontSize: 13,
                            textAlign: "center",
                          }}
                        />
                        <Pressable
                          onPress={handleAddKitchenBowl}
                          style={{
                            backgroundColor: palette.ink,
                            paddingHorizontal: 12,
                            justifyContent: "center",
                            borderRadius: 7,
                          }}
                        >
                          <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                            Add
                          </Text>
                        </Pressable>
                      </View>
                    </View>

                    {appState.utensils.map((ut) => (
                      <View
                        key={ut.id}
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
                            {ut.name}
                          </Text>
                          <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                            {ut.volumeMl} ml · {ut.utensilType.replace(/_/g, " ")}
                          </Text>
                        </View>
                        <Pressable
                          hitSlop={6}
                          onPress={() => {
                            if (selectedUtensilId === ut.id) setSelectedUtensilId(null);
                            commitState((prev) => ({
                              ...prev,
                              utensils: prev.utensils.filter((x) => x.id !== ut.id),
                            }));
                          }}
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
                    ))}
                  </View>

                  {/* Custom Foods (appState.brands) with Atwater Auto-Fill / Validation */}
                  <View style={{ gap: 8, paddingTop: 6 }}>
                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                      Custom Foods
                    </Text>

                    <View
                      style={{
                        backgroundColor: palette.subtle,
                        borderRadius: 9,
                        padding: 10,
                        gap: 8,
                      }}
                    >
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
                        onPress={handleAddKitchenCustomFood}
                        style={{
                          backgroundColor: palette.ink,
                          paddingVertical: 9,
                          borderRadius: 7,
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                          + Save Custom Food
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
                  {/* Hevy Account Two-Way OAuth, API Key, Sync Now, Disconnect, Privacy & Reset */}
                  <View
                    style={{
                      backgroundColor: palette.subtle,
                      borderRadius: 10,
                      padding: 13,
                      gap: 10,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
                        Hevy Two-Way Sync
                      </Text>
                      <Text style={{ color: palette.sub, fontSize: 12 }}>
                        {isHevyConnected
                          ? `Connected${appState.profile.hevyUsername ? ` as @${appState.profile.hevyUsername}` : ""}${
                              appState.lastHevySyncAt
                                ? ` · Last sync ${appState.lastHevySyncAt.slice(0, 10)}`
                                : ""
                            }`
                          : "Sync workouts, routines, strength history, and weigh-ins with Hevy."}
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

                    {/* Optional Hevy Developer API Key */}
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
                              setEditedDayRows({});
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
                        setEditedDayRows({});
                        setHevyToken("");
                        setHevyDevApiKey("");
                        setDevApiKeyDraft("");
                        setExtraHevyTemplates([]);
                        setExerciseHistoryById({});
                        setSelectedDateOffset(0);
                        void Storage.setItemAsync(
                          MOBILE_STATE_STORAGE_KEY,
                          JSON.stringify(fresh)
                        ).catch(() => {});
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

      {/* Minimal Floating 2-Tab Bottom Dock (`Today` | `Routine`) */}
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
            width: 118,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingVertical: 9,
            borderRadius: 8,
            backgroundColor: activeTab === "today" ? palette.ink : "transparent",
          }}
        >
          <IconTodayNative
            color={activeTab === "today" ? palette.inkText : palette.muted}
            size={15}
          />
          <Text
            style={{
              color: activeTab === "today" ? palette.inkText : palette.muted,
              fontSize: 12.5,
              fontWeight: "600",
            }}
          >
            Today
          </Text>
        </Pressable>

        <Pressable
          testID="tab-routine"
          onPress={() => setActiveTab("routine")}
          style={{
            width: 118,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingVertical: 9,
            borderRadius: 8,
            backgroundColor: activeTab === "routine" ? palette.ink : "transparent",
          }}
        >
          <IconRoutineNative
            color={activeTab === "routine" ? palette.inkText : palette.muted}
            size={15}
          />
          <Text
            style={{
              color: activeTab === "routine" ? palette.inkText : palette.muted,
              fontSize: 12.5,
              fontWeight: "600",
            }}
          >
            Routine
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

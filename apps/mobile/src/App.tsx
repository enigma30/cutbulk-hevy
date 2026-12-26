import React, { useEffect, useMemo, useState } from "react";
import {
  Linking,
  Modal,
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
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
} from "@cutbulk/nutrition-engine";
import {
  computeDailyEnergyLedger,
  computeGoalRateFromTimeline,
  estimateExtraActivityBurn,
  evaluateJourneyCoachInsight,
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
  type CutBulkAppState,
  type ExtraActivityLog,
  type ExtraActivityType,
  type FoodReferenceItem,
  type HevyRoutine,
  type HouseholdBrand,
  type HouseholdUtensil,
  type MealLog,
  type MealLogItem,
  type UtensilType,
  type WeightUnit,
} from "@cutbulk/shared";

const PRODUCTION_WEB_ORIGIN = "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app";
const MOBILE_STATE_STORAGE_KEY = "cutbulk_hevy_mobile_clean_v5";
const MOBILE_THEME_STORAGE_KEY = "cutbulk_hevy_mobile_theme_v5";

type EquipmentKind = "barbell" | "dumbbell" | "cable" | "machine" | "bodyweight";
type RoutineDayOffset = 0 | 1 | 2 | 3;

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
      <Path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function normalizeHydratedState(raw: Partial<CutBulkAppState>, todayKey: string): CutBulkAppState {
  const clean = createCleanAppState({ todayDateKey: todayKey });
  return {
    ...clean,
    ...raw,
    profile: {
      ...clean.profile,
      ...(raw.profile ?? {}),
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
  const [appState, setAppState] = useState<CutBulkAppState>(() =>
    createCleanAppState({ todayDateKey: todayKey })
  );

  // Onboarding wizard (auto-shown when !onboardingCompleted, or re-opened from Settings)
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [obPreset, setObPreset] = useState<"cut_10" | "bulk_5" | "maintain" | "custom">("cut_10");
  const [obCurrentWeight, setObCurrentWeight] = useState("80");
  const [obGoalWeight, setObGoalWeight] = useState("70");
  const [obMonths, setObMonths] = useState("6");
  const [obAge, setObAge] = useState("29");
  const [obHeightCm, setObHeightCm] = useState("176");

  // Meal composer + Kitchen Bowl / Grams selector
  const [foodComposer, setFoodComposer] = useState<"none" | "search" | "custom">("none");
  const [foodQuery, setFoodQuery] = useState("");
  const [selectedUtensilId, setSelectedUtensilId] = useState<string | null>(null);
  const [gramsOverride, setGramsOverride] = useState("");
  const [bowlPortionMult, setBowlPortionMult] = useState<number>(1);

  const [customMealName, setCustomMealName] = useState("");
  const [customMealKcal, setCustomMealKcal] = useState("");
  const [customMealProt, setCustomMealProt] = useState("");
  const [customMealCarb, setCustomMealCarb] = useState("");
  const [customMealFat, setCustomMealFat] = useState("");

  // Extra Activity composer
  const [showActivityComposer, setShowActivityComposer] = useState(false);
  const [actType, setActType] = useState<ExtraActivityType>("run");
  const [actMinutes, setActMinutes] = useState("30");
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
  const [stCurrentWeight, setStCurrentWeight] = useState("80");
  const [stGoalWeight, setStGoalWeight] = useState("70");
  const [stMonths, setStMonths] = useState("6");
  const [stAge, setStAge] = useState("29");
  const [stHeightCm, setStHeightCm] = useState("176");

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

  function syncDraftFormsFromState(state: CutBulkAppState) {
    const u = state.profile.weightUnit;
    const latestScaleKg =
      state.scaleEntries.length > 0
        ? state.scaleEntries[state.scaleEntries.length - 1]!.weightKg
        : undefined;
    const curKg = latestScaleKg ?? state.profile.baselineWeightKg ?? state.phaseConfig.startWeightKg ?? 80;
    const goalKg = state.phaseConfig.goalWeightKg ?? Math.max(45, curKg - 10);
    const months = String(weeksToMonthsDisplay(state.phaseConfig.targetDurationWeeks));
    const age = String(state.profile.ageYears || 29);
    const height = String(state.profile.heightCm || 176);

    setObCurrentWeight(formatWeightNumber(curKg, u));
    setObGoalWeight(formatWeightNumber(goalKg, u));
    setObMonths(months);
    setObAge(age);
    setObHeightCm(height);

    setStCurrentWeight(formatWeightNumber(curKg, u));
    setStGoalWeight(formatWeightNumber(goalKg, u));
    setStMonths(months);
    setStAge(age);
    setStHeightCm(height);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rawState, rawTheme] = await Promise.all([
          Storage.getItemAsync(MOBILE_STATE_STORAGE_KEY),
          Storage.getItemAsync(MOBILE_THEME_STORAGE_KEY),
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
      } catch {
        // Fresh state
      } finally {
        if (active) setHydrated(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [todayKey]);

  function commitState(updater: (prev: CutBulkAppState) => CutBulkAppState) {
    setAppState((prev) => {
      const next = updater(prev);
      void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function toggleTheme(nextTheme: "light" | "dark") {
    setTheme(nextTheme);
    void Storage.setItemAsync(MOBILE_THEME_STORAGE_KEY, nextTheme).catch(() => {});
  }

  function flashNotice(text: string) {
    setNotice(text);
    setTimeout(() => {
      setNotice((cur) => (cur === text ? null : cur));
    }, 2200);
  }

  const unit = appState.profile.weightUnit;
  const phase = appState.phaseConfig.phaseType;

  function handleChangeWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === unit) return;
    const convertDraft = (val: string) => {
      const num = Number.parseFloat(val);
      if (!Number.isFinite(num) || num <= 0) return val;
      const kg = unit === "lbs" ? lbsToKg(num) : num;
      return formatWeightNumber(kg, nextUnit);
    };
    setObCurrentWeight(convertDraft);
    setObGoalWeight(convertDraft);
    setStCurrentWeight(convertDraft);
    setStGoalWeight(convertDraft);
    commitState((prev) => ({
      ...prev,
      profile: { ...prev.profile, weightUnit: nextUnit },
    }));
  }

  // Core Daily Energy Ledger & Journey Coach Insight
  const ledger = useMemo(
    () =>
      computeDailyEnergyLedger({
        state: appState,
        dateKey: todayKey,
        templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      }),
    [appState, todayKey]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === todayKey),
    [appState.mealLogs, todayKey]
  );

  const todayNutrients = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  const consumedKcal = useMemo(() => {
    if (todayMeals.length > 0 && ledger.consumedKcal === 0) {
      return Math.round(todayNutrients.calories);
    }
    return Math.round(ledger.consumedKcal);
  }, [todayMeals.length, ledger.consumedKcal, todayNutrients.calories]);

  const remainingKcal = Math.round(ledger.recommendedIntakeKcal - consumedKcal);

  const coachInsight = useMemo(
    () =>
      evaluateJourneyCoachInsight({
        state: appState,
        ledger,
        dateKey: todayKey,
        templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      }),
    [appState, ledger, todayKey]
  );

  // Onboarding Live Preview
  const onboardingPreview = useMemo(() => {
    const curKg = parseWeightToKg(obCurrentWeight, unit, 80);
    const goalKg = parseWeightToKg(obGoalWeight, unit, 70);
    const months = Math.max(1, Math.min(24, Number.parseFloat(obMonths) || 6));
    const weeks = monthsToWeeks(months);
    const age = Math.max(18, Math.min(100, Math.round(Number.parseFloat(obAge) || 29)));
    const height = Math.max(120, Math.min(230, Math.round(Number.parseFloat(obHeightCm) || 176)));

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
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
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
  }, [obCurrentWeight, obGoalWeight, obMonths, obAge, obHeightCm, unit, appState, todayKey]);

  // Settings Goal Live Preview
  const settingsGoalPreview = useMemo(() => {
    const curKg = parseWeightToKg(stCurrentWeight, unit, ledger.currentWeightKg || 80);
    const goalKg = parseWeightToKg(
      stGoalWeight,
      unit,
      appState.phaseConfig.goalWeightKg ?? curKg
    );
    const months = Math.max(1, Math.min(24, Number.parseFloat(stMonths) || 6));
    const weeks = monthsToWeeks(months);
    const age = Math.max(18, Math.min(100, Math.round(Number.parseFloat(stAge) || 29)));
    const height = Math.max(120, Math.min(230, Math.round(Number.parseFloat(stHeightCm) || 176)));
    const rate = computeGoalRateFromTimeline({
      startWeightKg: curKg,
      goalWeightKg: goalKg,
      targetDurationWeeks: weeks,
    });
    return { curKg, goalKg, months, weeks, age, height, rate };
  }, [stCurrentWeight, stGoalWeight, stMonths, stAge, stHeightCm, unit, ledger.currentWeightKg, appState.phaseConfig.goalWeightKg]);

  function applyOnboardingPreset(preset: "cut_10" | "bulk_5" | "maintain") {
    setObPreset(preset);
    const curKg = parseWeightToKg(obCurrentWeight, unit, 80);
    if (preset === "cut_10") {
      setObGoalWeight(formatWeightNumber(Math.max(42, curKg - 10), unit));
      setObMonths("6");
    } else if (preset === "bulk_5") {
      setObGoalWeight(formatWeightNumber(Math.min(240, curKg + 5), unit));
      setObMonths("5");
    } else {
      setObGoalWeight(formatWeightNumber(curKg, unit));
      setObMonths("6");
    }
  }

  function handleCompleteOnboarding() {
    const { curKg, goalKg, weeks, age, height, rate } = onboardingPreview;
    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        baselineWeightKg: curKg,
        ageYears: age,
        heightCm: height,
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
    setStCurrentWeight(formatWeightNumber(curKg, unit));
    setStGoalWeight(formatWeightNumber(goalKg, unit));
    setStMonths(String(weeksToMonthsDisplay(weeks)));
    setStAge(String(age));
    setStHeightCm(String(height));
    flashNotice("Plan active");
  }

  function handleSaveGoalSettings() {
    const { curKg, goalKg, weeks, age, height, rate } = settingsGoalPreview;
    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        baselineWeightKg: curKg,
        ageYears: age,
        heightCm: height,
      },
      phaseConfig: {
        ...prev.phaseConfig,
        onboardingCompleted: true,
        phaseType: rate.phaseType,
        startWeightKg: prev.phaseConfig.startWeightKg ?? curKg,
        goalWeightKg: goalKg,
        targetDurationWeeks: weeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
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
    setShowSettingsModal(false);
    flashNotice("Goal updated");
  }

  // Kitchen Bowl / Grams Food Logging
  const activeUtensil = useMemo(
    () => appState.utensils.find((u) => u.id === selectedUtensilId) ?? null,
    [appState.utensils, selectedUtensilId]
  );

  function computeReferenceSelection(ref: FoodReferenceItem): {
    grams: number;
    label: string;
    nutrients: ReturnType<typeof calculateReferenceServing>;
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
    nutrients: ReturnType<typeof calculateBrandServing>;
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
      const approxG = Math.round(activeUtensil.volumeMl * fill * bowlPortionMult);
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
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
      mealSlot: "lunch",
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
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
      mealSlot: "lunch",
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

  function handleAddCustomMeal() {
    const kcal = Number.parseFloat(customMealKcal);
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
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
      mealSlot: "lunch",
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

  // Extra Activity & Burn handlers
  const estimatedActivityKcal = useMemo(() => {
    const mins = Math.max(1, Number.parseFloat(actMinutes) || 30);
    return estimateExtraActivityBurn({
      activityType: actType,
      durationMinutes: mins,
      weightKg: ledger.currentWeightKg || 78,
      intensity: actIntensity,
    });
  }, [actType, actMinutes, actIntensity, ledger.currentWeightKg]);

  const effectiveActivityKcal = useMemo(() => {
    const manual = Number.parseFloat(actKcalOverride);
    if (Number.isFinite(manual) && manual >= 0) return Math.round(manual);
    return estimatedActivityKcal;
  }, [actKcalOverride, estimatedActivityKcal]);

  const todayActivities = useMemo(
    () => (appState.extraActivities ?? []).filter((a) => a.dateKey === todayKey),
    [appState.extraActivities, todayKey]
  );

  function handleAddActivity() {
    const mins = Math.max(1, Math.round(Number.parseFloat(actMinutes) || 30));
    const label = ACTIVITY_OPTIONS.find((o) => o.type === actType)?.label ?? "Activity";
    const entry: ExtraActivityLog = {
      id: `act_${Date.now()}`,
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
      activityType: actType,
      title: label,
      durationMinutes: mins,
      intensity: actIntensity,
      caloriesBurned: effectiveActivityKcal,
    };
    commitState((prev) => ({
      ...prev,
      extraActivities: [entry, ...(prev.extraActivities ?? [])],
    }));
    setActKcalOverride("");
    setShowActivityComposer(false);
    flashNotice(`+${effectiveActivityKcal} kcal burn`);
  }

  // Suggested & Saved Routines (Tab 2)
  const suggestedRoutine = useMemo(() => {
    const syncedHevyRoutines = appState.hevyRoutines.filter((r) => !r.id.startsWith("rt_"));
    return recommendJourneyRoutine({
      state: { ...appState, hevyRoutines: syncedHevyRoutines },
      ledger,
      dateKey: todayKey,
      catalog: CURATED_HEVY_EXERCISE_CATALOG,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      dayOffset: selectedDayOffset,
    });
  }, [appState, ledger, todayKey, selectedDayOffset]);

  const activeSavedRoutine =
    appState.hevyRoutines[
      Math.min(savedRoutineIdx, Math.max(0, appState.hevyRoutines.length - 1))
    ];

  const displayedExercises: SuggestedRoutineExerciseItem[] = useMemo(() => {
    if (routineSource === "saved" && activeSavedRoutine) {
      return activeSavedRoutine.exercises.map((ex) => ({
        templateId: ex.exercise_template_id,
        title: ex.title ?? ex.exercise_template_id,
        sets: Math.max(1, ex.sets.length),
        repStart: ex.sets[0]?.rep_range?.start ?? 8,
        repEnd: ex.sets[0]?.rep_range?.end ?? ex.sets[0]?.reps ?? 10,
        restSeconds: ex.rest_seconds ?? 120,
      }));
    }
    return editedDayRows[selectedDayOffset] ?? suggestedRoutine.exercises;
  }, [routineSource, activeSavedRoutine, editedDayRows, selectedDayOffset, suggestedRoutine]);

  const totalWorkingSets = displayedExercises.reduce((acc, e) => acc + e.sets, 0);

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

  function handleSwapExercise(rowIdx: number) {
    const row = displayedExercises[rowIdx];
    if (!row) return;
    const primary = CURATED_HEVY_TEMPLATES_BY_ID[row.templateId]?.primary_muscle_group;
    const used = new Set(displayedExercises.map((e) => e.templateId));
    const pick =
      CURATED_HEVY_EXERCISE_CATALOG.find(
        (t) => t.primary_muscle_group === primary && !used.has(t.id)
      ) ??
      CURATED_HEVY_EXERCISE_CATALOG.find(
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

  function handleSaveRoutine() {
    if (!displayedExercises.length) return;
    const dayLabel =
      ROUTINE_DAY_TABS.find((t) => t.offset === selectedDayOffset)?.label ?? "Today";
    const title =
      routineSource === "saved" && activeSavedRoutine
        ? activeSavedRoutine.title
        : `${suggestedRoutine.sessionTitle} (${dayLabel})`;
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
      visualSummary: `${ml}ml ${newBowlType}`,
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
    const kcal = Number.parseFloat(newBrandKcal);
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
    if (!q) return CURATED_HEVY_EXERCISE_CATALOG.slice(0, 12);
    return CURATED_HEVY_EXERCISE_CATALOG.filter((t) =>
      t.title.toLowerCase().includes(q)
    ).slice(0, 16);
  }, [exerciseSearch]);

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
      <View style={{ flex: 1, backgroundColor: palette.bg }}>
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

          {/* 3 Goal Presets */}
          <View style={{ gap: 8 }}>
            {(
              [
                {
                  id: "cut_10" as const,
                  title: "Cut · Lose 10 kg in 6 mo",
                  sub: "Steady deficit with muscle-retaining lifting volume",
                },
                {
                  id: "bulk_5" as const,
                  title: "Bulk · Gain 5 kg in 5 mo",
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
              gap: 12,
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
                  placeholder="80"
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
                  placeholder="70"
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

              <View style={{ width: 86, gap: 4 }}>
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

              <View style={{ flex: 1, gap: 4 }}>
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
            onPress={() =>
              void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start`)
            }
            style={{
              paddingVertical: 8,
              alignItems: "center",
            }}
          >
            <Text style={{ color: palette.hevyLink, fontSize: 13, fontWeight: "600" }}>
              Connect Hevy Account →
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  // ---------------------------------------------------------------------------
  // MAIN 2-TAB APP (`Today` & `Routine`)
  // ---------------------------------------------------------------------------
  const startKgBadge = appState.phaseConfig.startWeightKg ?? ledger.currentWeightKg ?? 80;
  const goalKgBadge = appState.phaseConfig.goalWeightKg ?? startKgBadge;
  const monthsBadge = weeksToMonthsDisplay(appState.phaseConfig.targetDurationWeeks);
  const compactGoalBadgeText = `${formatWeightNumber(startKgBadge, unit)} → ${formatWeightNumber(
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
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Top Safe-Area Editorial Header: [CB] CutBulk + Compact Goal Badge + Single Settings Gear */}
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
              paddingVertical: 3,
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
          accessibilityLabel="Settings"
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
          paddingBottom: 94 + bottomSafePadding,
          gap: 12,
        }}
      >
        {activeTab === "today" ? (
          <>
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

              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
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
                  alignItems: "flex-end",
                }}
              >
                <View>
                  <Text style={{ color: palette.muted, fontSize: 12 }}>Energy Balance</Text>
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
                </View>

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
                    val: Math.round(todayNutrients.proteinG),
                    target: Math.round(ledger.macroTargets.proteinG),
                    color: palette.protein,
                  },
                  {
                    label: "Carbs",
                    val: Math.round(todayNutrients.carbsG),
                    target: Math.round(ledger.macroTargets.carbsG),
                    color: palette.carbs,
                  },
                  {
                    label: "Fat",
                    val: Math.round(todayNutrients.fatG),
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

            {/* 3. Meals Card (with Kitchen Bowl / Grams Selector) */}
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
                    onPress={() =>
                      setFoodComposer((m) => (m === "search" ? "none" : "search"))
                    }
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "search" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "search" ? palette.ink : palette.card,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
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
                    onPress={() =>
                      setFoodComposer((m) => (m === "custom" ? "none" : "custom"))
                    }
                    style={{
                      borderWidth: 1,
                      borderColor: foodComposer === "custom" ? palette.ink : palette.border,
                      backgroundColor: foodComposer === "custom" ? palette.ink : palette.card,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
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

              {foodComposer === "search" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 9,
                    padding: 10,
                    gap: 8,
                  }}
                >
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

                  {/* Portion Control for Grams vs Selected Kitchen Bowl */}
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
                          paddingVertical: 5,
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
                          paddingVertical: 5,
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

              {todayMeals.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No meals logged today.
                </Text>
              ) : (
                todayMeals.map((meal) => (
                  <View
                    key={meal.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: 6,
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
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
                        {Math.round(meal.totalNutrients.calories)} kcal ·{" "}
                        {Math.round(meal.totalNutrients.proteinG)}g P ·{" "}
                        {Math.round(meal.totalNutrients.carbsG)}g C ·{" "}
                        {Math.round(meal.totalNutrients.fatG)}g F
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", gap: 4 }}>
                      <Pressable
                        onPress={() => handleScaleMeal(meal.id, 0.8)}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontWeight: "700" }}>−</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleScaleMeal(meal.id, 1.25)}
                        style={{
                          width: 26,
                          height: 26,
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
                          commitState((prev) => ({
                            ...prev,
                            mealLogs: prev.mealLogs.filter((m) => m.id !== meal.id),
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
                  </View>
                ))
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
                  {ledger.extraActivityBurnKcal > 0 && (
                    <Text
                      style={{
                        color: palette.muted,
                        fontSize: 12,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      +{Math.round(ledger.extraActivityBurnKcal)} kcal
                    </Text>
                  )}
                </View>

                <Pressable
                  onPress={() => setShowActivityComposer((v) => !v)}
                  style={{
                    borderWidth: 1,
                    borderColor: showActivityComposer ? palette.ink : palette.border,
                    backgroundColor: showActivityComposer ? palette.ink : palette.card,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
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
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          fontSize: 13,
                        }}
                      />
                    </View>

                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={{ color: palette.muted, fontSize: 11 }}>
                        Burn kcal (est. {estimatedActivityKcal})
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
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          fontSize: 13,
                        }}
                      />
                    </View>

                    <Pressable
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

              {todayActivities.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  No extra cardio or sports logged today.
                </Text>
              ) : (
                todayActivities.map((act) => (
                  <View
                    key={act.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: 6,
                      borderTopWidth: 1,
                      borderTopColor: palette.border,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: "600" }}>
                        {act.title} · {act.durationMinutes}m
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
                        onPress={() =>
                          commitState((prev) => ({
                            ...prev,
                            extraActivities: (prev.extraActivities ?? []).filter(
                              (a) => a.id !== act.id
                            ),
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
                  </View>
                ))
              )}
            </View>
          </>
        ) : (
          <>
            {/* TAB 2 — ROUTINE: Suggested Daily/Weekly Routine + Saved Routines */}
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
                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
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
                          ? "Saved Routine"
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
                      {totalWorkingSets} sets · ~{suggestedRoutine.estimatedMinutes}m
                    </Text>
                  </View>
                </View>

                <Pressable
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
                        paddingVertical: 5,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "500" }}>
                        {tpl.title}
                      </Text>
                      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
                        +
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              {displayedExercises.map((ex, idx) => {
                const eqKind = detectEquipment(ex.title);
                return (
                  <View
                    key={`${ex.templateId}_${idx}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingVertical: 7,
                      borderBottomWidth: idx === displayedExercises.length - 1 ? 0 : 1,
                      borderBottomColor: palette.border,
                    }}
                  >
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
                        numberOfLines={1}
                        style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}
                      >
                        {ex.title}
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          marginTop: 2,
                        }}
                      >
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
                            fontSize: 12,
                            fontVariant: ["tabular-nums"],
                          }}
                        >
                          {ex.sets} × {ex.repStart}–{ex.repEnd}
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Pressable
                        onPress={() =>
                          updateRoutineExercises((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, sets: Math.max(1, r.sets - 1) } : r
                            )
                          )
                        }
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontWeight: "700" }}>−</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          updateRoutineExercises((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, sets: Math.min(6, r.sets + 1) } : r
                            )
                          )
                        }
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontWeight: "700" }}>+</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleSwapExercise(idx)}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontSize: 12 }}>⇄</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          updateRoutineExercises((rows) => rows.filter((_, i) => i !== idx))
                        }
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          borderWidth: 1,
                          borderColor: palette.border,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontSize: 11 }}>✕</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              {routineSource === "suggested" ? (
                <Pressable
                  onPress={handleSaveRoutine}
                  style={{
                    marginTop: 4,
                    backgroundColor: palette.ink,
                    paddingVertical: 12,
                    borderRadius: 9,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: palette.inkText, fontSize: 14, fontWeight: "700" }}>
                    Save Routine
                  </Text>
                </Pressable>
              ) : (
                activeSavedRoutine && (
                  <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
                    <Pressable
                      onPress={handleSaveRoutine}
                      style={{
                        flex: 1,
                        backgroundColor: palette.ink,
                        paddingVertical: 11,
                        borderRadius: 9,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: palette.inkText, fontSize: 13.5, fontWeight: "700" }}>
                        Save Copy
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
            </View>
          </>
        )}
      </ScrollView>

      {/* Settings Modal (`Goal` | `Kitchen` | `Hevy` tabs) */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(10,10,12,0.48)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              maxHeight: "86%",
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
                onPress={() => setShowSettingsModal(false)}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 7,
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
                  ["goal", "Goal"],
                  ["kitchen", "Kitchen"],
                  ["hevy", "Hevy"],
                ] as const
              ).map(([tabKey, label]) => {
                const active = settingsTab === tabKey;
                return (
                  <Pressable
                    key={tabKey}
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
              contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
            >
              {settingsTab === "goal" ? (
                <>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
                        Current Weight ({unit})
                      </Text>
                      <TextInput
                        value={stCurrentWeight}
                        onChangeText={setStCurrentWeight}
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
                        Target Weight ({unit})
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

                    <View style={{ width: 82, gap: 4 }}>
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

                    <View style={{ flex: 1, gap: 4 }}>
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
                            {ut.volumeMl} ml · {ut.utensilType.replace("_", " ")}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => {
                            if (selectedUtensilId === ut.id) setSelectedUtensilId(null);
                            commitState((prev) => ({
                              ...prev,
                              utensils: prev.utensils.filter((x) => x.id !== ut.id),
                            }));
                          }}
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
                    ))}
                  </View>

                  {/* Custom Foods (appState.brands) */}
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

                      <Pressable
                        onPress={handleAddKitchenCustomFood}
                        style={{
                          backgroundColor: palette.ink,
                          paddingVertical: 8,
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
                            onPress={() =>
                              commitState((prev) => ({
                                ...prev,
                                brands: prev.brands.filter((x) => x.id !== b.id),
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
                      );
                    })}
                  </View>
                </>
              ) : (
                <>
                  {/* Hevy Account, Privacy & Reset Tab */}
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
                        Hevy Sync
                      </Text>
                      <Text style={{ color: palette.sub, fontSize: 12 }}>
                        {appState.profile.hevyUsername
                          ? `Connected as @${appState.profile.hevyUsername}`
                          : "Sync your logged workouts, routines, and body measurements with Hevy."}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() =>
                        void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start`)
                      }
                      style={{
                        backgroundColor: palette.hevyLink,
                        paddingVertical: 10,
                        borderRadius: 8,
                        alignItems: "center",
                      }}
                    >
                      <Text style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" }}>
                        Connect Hevy
                      </Text>
                    </Pressable>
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
                        const fresh = createCleanAppState({ todayDateKey: todayKey });
                        setAppState(fresh);
                        syncDraftFormsFromState(fresh);
                        setEditedDayRows({});
                        void Storage.setItemAsync(
                          MOBILE_STATE_STORAGE_KEY,
                          JSON.stringify(fresh)
                        ).catch(() => {});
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
        </View>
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
          onPress={() => setActiveTab("today")}
          style={{
            width: 116,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingVertical: 8,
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
          onPress={() => setActiveTab("routine")}
          style={{
            width: 116,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            paddingVertical: 8,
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
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <CutBulkMobileScreen />
    </SafeAreaProvider>
  );
}

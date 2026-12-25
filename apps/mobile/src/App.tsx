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
import Svg, { Circle, Ellipse, Path, Polyline, Rect } from "react-native-svg";
import Storage from "expo-sqlite/kv-store";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  CURATED_HEVY_TEMPLATES_BY_ID,
} from "@cutbulk/hevy-client/catalog";
import {
  aggregateDailyNutrients,
  aggregateMealNutrients,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
} from "@cutbulk/nutrition-engine";
import {
  computeAdaptiveTdee,
  computeDailyFuelTarget,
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
  type CutBulkAppState,
  type HevyMuscleGroup,
  type HevyRoutine,
  type HouseholdBrand,
  type MealLog,
  type MealLogItem,
  type PhaseType,
} from "@cutbulk/shared";

const PRODUCTION_WEB_ORIGIN = "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app";
const MOBILE_STATE_STORAGE_KEY = "cutbulk_hevy_mobile_clean_v2";

type VisualMuscleKey =
  | "chest"
  | "back"
  | "shoulders"
  | "quadriceps"
  | "hamstrings"
  | "glutes"
  | "biceps"
  | "triceps"
  | "abdominals";

const VISUAL_MUSCLE_GROUPS: Array<{
  key: VisualMuscleKey;
  label: string;
  hevyMuscles: HevyMuscleGroup[];
}> = [
  { key: "chest", label: "Chest", hevyMuscles: ["chest"] },
  { key: "back", label: "Back", hevyMuscles: ["upper_back", "lats", "traps", "lower_back"] },
  { key: "shoulders", label: "Shoulders", hevyMuscles: ["shoulders"] },
  { key: "quadriceps", label: "Quadriceps", hevyMuscles: ["quadriceps"] },
  { key: "hamstrings", label: "Hamstrings", hevyMuscles: ["hamstrings", "calves"] },
  { key: "glutes", label: "Glutes", hevyMuscles: ["glutes"] },
  { key: "biceps", label: "Biceps", hevyMuscles: ["biceps", "forearms"] },
  { key: "triceps", label: "Triceps", hevyMuscles: ["triceps"] },
  { key: "abdominals", label: "Abs", hevyMuscles: ["abdominals"] },
];

function mapHevyMuscleToVisual(m?: HevyMuscleGroup): VisualMuscleKey {
  switch (m) {
    case "chest":
      return "chest";
    case "upper_back":
    case "lats":
    case "traps":
    case "lower_back":
      return "back";
    case "shoulders":
      return "shoulders";
    case "quadriceps":
    case "abductors":
    case "adductors":
      return "quadriceps";
    case "hamstrings":
    case "calves":
      return "hamstrings";
    case "glutes":
      return "glutes";
    case "biceps":
    case "forearms":
      return "biceps";
    case "triceps":
      return "triceps";
    case "abdominals":
      return "abdominals";
    default:
      return "chest";
  }
}

interface MobileExerciseRow {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
}

function buildExercisesForMuscles(
  muscles: VisualMuscleKey[],
  phase: PhaseType,
  durationMin: 45 | 60 | 75
): MobileExerciseRow[] {
  const allowed = new Set<HevyMuscleGroup>(
    muscles.flatMap((mk) => VISUAL_MUSCLE_GROUPS.find((g) => g.key === mk)?.hevyMuscles ?? [])
  );
  const matching = CURATED_HEVY_EXERCISE_CATALOG.filter((t) =>
    allowed.has(t.primary_muscle_group)
  );
  const limit = durationMin <= 45 ? 5 : durationMin <= 60 ? 6 : 8;
  const sets = phase === "cut" ? 3 : 4;
  return (matching.length ? matching : CURATED_HEVY_EXERCISE_CATALOG)
    .slice(0, limit)
    .map((t) => ({
      templateId: t.id,
      title: t.title,
      sets,
      repStart: 8,
      repEnd: 10,
    }));
}

function MuscleIconNative({ muscle, size = 40 }: { muscle: VisualMuscleKey; size?: number }) {
  const baseFill = "#D5DAE2";
  const activeFill = "#D6453A";
  const isLower =
    muscle === "quadriceps" || muscle === "hamstrings" || muscle === "glutes";

  if (isLower) {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Path d="M21 8h22l3 12-4 36h-7l-3-24-3 24h-7L18 20l3-12Z" fill={baseFill} />
        {muscle === "glutes" && (
          <>
            <Ellipse cx="27" cy="21" rx="5.5" ry="6.5" fill={activeFill} />
            <Ellipse cx="37" cy="21" rx="5.5" ry="6.5" fill={activeFill} />
          </>
        )}
        {muscle === "quadriceps" && (
          <>
            <Path d="M21 25h9l-1.5 19h-6L21 25Z" fill={activeFill} />
            <Path d="M34 25h9l-1.5 19h-6L34 25Z" fill={activeFill} />
          </>
        )}
        {muscle === "hamstrings" && (
          <>
            <Rect x="22.5" y="26" width="6.5" height="17" rx="3" fill={activeFill} />
            <Rect x="35" y="26" width="6.5" height="17" rx="3" fill={activeFill} />
          </>
        )}
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle cx="32" cy="11" r="5.5" fill={baseFill} />
      <Path
        d="M20 20c3-2 7-3 12-3s9 1 12 3l6 18-5 2-4-11-2 25H25l-2-25-4 11-5-2 6-18Z"
        fill={baseFill}
      />
      {muscle === "chest" && (
        <>
          <Path d="M23 22h8v8c-4 1-7-1-8-4v-4Z" fill={activeFill} />
          <Path d="M33 22h8v4c-1 3-4 5-8 4v-8Z" fill={activeFill} />
        </>
      )}
      {muscle === "back" && (
        <Path d="M23 21h18l-3 19h-4l-2-9-2 9h-4l-3-19Z" fill={activeFill} />
      )}
      {muscle === "shoulders" && (
        <>
          <Ellipse cx="19.5" cy="24" rx="4" ry="5.5" fill={activeFill} />
          <Ellipse cx="44.5" cy="24" rx="4" ry="5.5" fill={activeFill} />
        </>
      )}
      {muscle === "biceps" && (
        <>
          <Ellipse cx="16.5" cy="32" rx="2.8" ry="5.5" fill={activeFill} />
          <Ellipse cx="47.5" cy="32" rx="2.8" ry="5.5" fill={activeFill} />
        </>
      )}
      {muscle === "triceps" && (
        <>
          <Rect x="14.2" y="27" width="4.8" height="10" rx="2.4" fill={activeFill} />
          <Rect x="45" y="27" width="4.8" height="10" rx="2.4" fill={activeFill} />
        </>
      )}
      {muscle === "abdominals" && (
        <>
          <Rect x="28" y="31" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <Rect x="32.5" y="31" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <Rect x="28" y="36.8" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <Rect x="32.5" y="36.8" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <Rect x="28" y="42.6" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <Rect x="32.5" y="42.6" width="3.5" height="4.5" rx="1" fill={activeFill} />
        </>
      )}
    </Svg>
  );
}

function NavIconDumbbell({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function NavIconFlame({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3c1.5 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.3-4.5 2.5-6 0 2 1.2 3 2.5 3 0-2.5-.5-4.8 0-7Z"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function NavIconGear({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3.2" stroke={color} strokeWidth={1.9} />
      <Path
        d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function CutBulkMobileScreen() {
  const insets = useSafeAreaInsets();
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<"routines" | "today">("routines");
  const [appState, setAppState] = useState<CutBulkAppState>(() =>
    createCleanAppState({ todayDateKey: todayKey })
  );

  const [selectedMuscles, setSelectedMuscles] = useState<VisualMuscleKey[]>([
    "glutes",
    "hamstrings",
  ]);
  const [durationMin, setDurationMin] = useState<45 | 60 | 75>(60);
  const [routineMode, setRoutineMode] = useState<"builder" | "saved">("builder");
  const [savedRoutineIdx, setSavedRoutineIdx] = useState(0);
  const [builderRows, setBuilderRows] = useState<MobileExerciseRow[]>(() =>
    buildExercisesForMuscles(["glutes", "hamstrings"], "cut", 60)
  );

  const [showMuscleModal, setShowMuscleModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");

  const [foodComposer, setFoodComposer] = useState<"none" | "search" | "custom">("none");
  const [foodQuery, setFoodQuery] = useState("");
  const [customName, setCustomName] = useState("");
  const [customKcal, setCustomKcal] = useState("");
  const [customProt, setCustomProt] = useState("");
  const [customCarb, setCustomCarb] = useState("");
  const [customFat, setCustomFat] = useState("");
  const [weightInput, setWeightInput] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const isDark = theme === "dark";
  const palette = {
    bg: isDark ? "#111316" : "#F5F6F8",
    card: isDark ? "#1A1D22" : "#FFFFFF",
    subtle: isDark ? "#23272F" : "#EEF0F4",
    tile: isDark ? "#23272F" : "#F3F4F7",
    border: isDark ? "#2B303A" : "#E4E7EE",
    text: isDark ? "#F3F4F6" : "#141619",
    sub: isDark ? "#B4BAC5" : "#4A515D",
    muted: isDark ? "#7F8794" : "#7A8290",
    blue: isDark ? "#3B8AF5" : "#1D6FE8",
    blueBg: isDark ? "rgba(59,138,245,0.16)" : "rgba(29,111,232,0.10)",
    green: isDark ? "#3FB950" : "#26913D",
    greenBg: isDark ? "rgba(63,185,80,0.16)" : "rgba(38,145,61,0.12)",
    protein: isDark ? "#E06350" : "#C94A38",
    carbs: isDark ? "#E39A42" : "#D4842A",
    fat: isDark ? "#8898AB" : "#5C6B7D",
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await Storage.getItemAsync(MOBILE_STATE_STORAGE_KEY);
        if (!raw || !active) return;
        const parsed = JSON.parse(raw) as CutBulkAppState;
        if (parsed && Array.isArray(parsed.mealLogs)) {
          setAppState(parsed);
        }
      } catch {
        // Fresh state
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function commitState(updater: (prev: CutBulkAppState) => CutBulkAppState) {
    setAppState((prev) => {
      const next = updater(prev);
      void Storage.setItemAsync(MOBILE_STATE_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function flashNotice(text: string) {
    setNotice(text);
    setTimeout(() => {
      setNotice((cur) => (cur === text ? null : cur));
    }, 2200);
  }

  const phase = appState.phaseConfig.phaseType;
  const unit = appState.profile.weightUnit;

  const tdee = useMemo(
    () =>
      computeAdaptiveTdee({
        profile: appState.profile,
        phaseConfig: appState.phaseConfig,
        scaleEntries: appState.scaleEntries,
        mealLogs: appState.mealLogs,
        confirmedLowCalorieDateKeys: appState.confirmedLowCalorieDateKeys,
        referenceDateKey: todayKey,
      }),
    [appState, todayKey]
  );

  const fuel = useMemo(
    () =>
      computeDailyFuelTarget({
        dateKey: todayKey,
        profile: appState.profile,
        phaseConfig: appState.phaseConfig,
        tdee,
        todayWorkout: undefined,
        templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      }),
    [todayKey, appState.profile, appState.phaseConfig, tdee]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === todayKey),
    [appState.mealLogs, todayKey]
  );
  const consumed = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  const activeSavedRoutine =
    appState.hevyRoutines[Math.min(savedRoutineIdx, Math.max(0, appState.hevyRoutines.length - 1))];

  const displayedExercises: MobileExerciseRow[] = useMemo(() => {
    if (routineMode === "saved" && activeSavedRoutine) {
      return activeSavedRoutine.exercises.map((ex) => ({
        templateId: ex.exercise_template_id,
        title: ex.title ?? ex.exercise_template_id,
        sets: Math.max(1, ex.sets.length),
        repStart: ex.sets[0]?.rep_range?.start ?? 8,
        repEnd: ex.sets[0]?.rep_range?.end ?? ex.sets[0]?.reps ?? 10,
      }));
    }
    return builderRows;
  }, [routineMode, activeSavedRoutine, builderRows]);

  const muscleSetCounts = useMemo(() => {
    const counts: Record<VisualMuscleKey, number> = {
      chest: 0,
      back: 0,
      shoulders: 0,
      quadriceps: 0,
      hamstrings: 0,
      glutes: 0,
      biceps: 0,
      triceps: 0,
      abdominals: 0,
    };
    for (const ex of displayedExercises) {
      const vm = mapHevyMuscleToVisual(
        CURATED_HEVY_TEMPLATES_BY_ID[ex.templateId]?.primary_muscle_group
      );
      counts[vm] += ex.sets;
    }
    return counts;
  }, [displayedExercises]);

  function updateExercises(fn: (rows: MobileExerciseRow[]) => MobileExerciseRow[]) {
    if (routineMode === "saved" && activeSavedRoutine) {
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
              rest_seconds: 120,
              pinned_notes: [],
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
    setBuilderRows(fn);
  }

  function handleToggleMuscle(key: VisualMuscleKey) {
    const exists = selectedMuscles.includes(key);
    const next = exists
      ? selectedMuscles.length > 1
        ? selectedMuscles.filter((k) => k !== key)
        : selectedMuscles
      : [...selectedMuscles, key];
    setSelectedMuscles(next);
    setRoutineMode("builder");
    setBuilderRows(buildExercisesForMuscles(next, phase, durationMin));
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
    updateExercises((list) =>
      list.map((it, i) =>
        i === rowIdx ? { ...it, templateId: pick.id, title: pick.title } : it
      )
    );
    flashNotice(`Swapped to ${pick.title}`);
  }

  function handleSaveRoutine() {
    if (!displayedExercises.length) return;
    const title = `${selectedMuscles
      .slice(0, 2)
      .map((m) => m[0].toUpperCase() + m.slice(1))
      .join(" & ")} (${phase === "cut" ? "Cut" : "Bulk"})`;
    const newRoutine: HevyRoutine = {
      id: `rt_${Date.now()}`,
      title,
      folder_id: null,
      exercises: displayedExercises.map((row, idx) => ({
        index: idx,
        title: row.title,
        exercise_template_id: row.templateId,
        rest_seconds: 120,
        pinned_notes: [],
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
    setRoutineMode("saved");
    setSavedRoutineIdx(0);
    flashNotice("Routine saved");
  }

  function handleAddUsdaFood(refId: string) {
    const ref = findFoodReferenceById(refId);
    if (!ref) return;
    const defGrams = ref.unitWeightsG.serving ?? Object.values(ref.unitWeightsG)[0] ?? 150;
    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "reference",
      sourceId: ref.id,
      name: ref.name,
      unit: "g",
      confirmedQty: defGrams,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: calculateReferenceServing({
        foodRef: ref,
        quantity: defGrams,
        unit: "g",
      }),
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
    const kcal = Number.parseFloat(customKcal);
    if (!customName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const p = Number.parseFloat(customProt) || 0;
    const c = Number.parseFloat(customCarb) || 0;
    const f = Number.parseFloat(customFat) || 0;

    const brand: HouseholdBrand = {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom",
      productName: customName.trim(),
      category: "other",
      servingLabel: "1 serving",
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

    setCustomName("");
    setCustomKcal("");
    setCustomProt("");
    setCustomCarb("");
    setCustomFat("");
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

  function handleSaveWeight() {
    const num = Number.parseFloat(weightInput);
    if (!Number.isFinite(num) || num <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(num) : num;
    commitState((prev) => ({
      ...prev,
      scaleEntries: [
        ...prev.scaleEntries.filter((e) => e.dateKey !== todayKey),
        {
          dateKey: todayKey,
          weightKg,
          source: "local" as const,
          syncedToHevy: false,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    }));
    setWeightInput("");
    flashNotice(`Logged ${formatWeight(weightKg, unit)}`);
  }

  const ringRadius = 40;
  const ringCirc = 2 * Math.PI * ringRadius;
  const kcalPct = Math.min(1, Math.max(0, consumed.calories / Math.max(1, fuel.netTargetKcal)));
  const ringOffset = ringCirc * (1 - kcalPct);

  const sparkPoints = useMemo(() => {
    const entries = appState.scaleEntries.slice(-14);
    if (entries.length < 2) return "";
    const vals = entries.map((e) => (unit === "lbs" ? kgToLbs(e.weightKg) : e.weightKg));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(0.5, maxV - minV);
    return vals
      .map((v, idx) => {
        const x = 14 + (idx / (vals.length - 1)) * 272;
        const y = 58 - ((v - minV) / span) * 40;
        return `${round1(x)},${round1(y)}`;
      })
      .join(" ");
  }, [appState.scaleEntries, unit]);

  const topSafePadding = Math.max(insets.top, StatusBar.currentHeight ?? 28) + 8;
  const bottomSafePadding = Math.max(insets.bottom, 10);

  const filteredCatalog = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return CURATED_HEVY_EXERCISE_CATALOG.slice(0, 14);
    return CURATED_HEVY_EXERCISE_CATALOG.filter((t) =>
      t.title.toLowerCase().includes(q)
    ).slice(0, 18);
  }, [exerciseSearch]);

  const filteredFoods = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return FOOD_REFERENCE_DB.slice(0, 10);
    return FOOD_REFERENCE_DB.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q))
    ).slice(0, 14);
  }, [foodQuery]);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Minimal Safe-Area Padded Header (Zero Overlap with Clock/Battery) */}
      <View
        style={{
          paddingTop: topSafePadding,
          paddingHorizontal: 16,
          paddingBottom: 10,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: palette.bg,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              backgroundColor: palette.blue,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <NavIconDumbbell color="#FFFFFF" size={16} />
          </View>
          <Text style={{ color: palette.text, fontSize: 19, fontWeight: "700" }}>
            CutBulk
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start`)}
            style={{
              backgroundColor: palette.blue,
              paddingHorizontal: 13,
              paddingVertical: 7,
              borderRadius: 999,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "600" }}>
              Connect Hevy
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 14, color: palette.sub }}>{isDark ? "☀" : "☾"}</Text>
          </Pressable>

          <Pressable
            onPress={() => setShowSettingsModal(true)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <NavIconGear color={palette.sub} size={16} />
          </Pressable>
        </View>
      </View>

      {notice && (
        <View
          style={{
            alignSelf: "center",
            backgroundColor: palette.text,
            paddingHorizontal: 14,
            paddingVertical: 6,
            borderRadius: 999,
            marginBottom: 6,
          }}
        >
          <Text style={{ color: palette.card, fontSize: 12, fontWeight: "600" }}>
            {notice}
          </Text>
        </View>
      )}

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingBottom: 96 + bottomSafePadding,
          gap: 14,
        }}
      >
        {activeTab === "routines" ? (
          <>
            {/* Compact Filter Pills (Lyfta Generate Workout Style) */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {appState.hevyRoutines.length > 0 && (
                <>
                  <Pressable
                    onPress={() => setRoutineMode("saved")}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 7,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: routineMode === "saved" ? palette.blue : palette.border,
                      backgroundColor: routineMode === "saved" ? palette.blueBg : palette.card,
                    }}
                  >
                    <Text
                      style={{
                        color: routineMode === "saved" ? palette.blue : palette.sub,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      Saved ({appState.hevyRoutines.length})
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setRoutineMode("builder")}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 7,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: routineMode === "builder" ? palette.blue : palette.border,
                      backgroundColor: routineMode === "builder" ? palette.blueBg : palette.card,
                    }}
                  >
                    <Text
                      style={{
                        color: routineMode === "builder" ? palette.blue : palette.sub,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      Generate
                    </Text>
                  </Pressable>
                </>
              )}

              <Pressable
                onPress={() => {
                  const nextPhase: PhaseType = phase === "cut" ? "lean_bulk" : "cut";
                  commitState((prev) => ({
                    ...prev,
                    phaseConfig: {
                      ...prev.phaseConfig,
                      phaseType: nextPhase,
                      targetWeeklyRatePctBW: nextPhase === "cut" ? -0.5 : 0.25,
                    },
                  }));
                  setBuilderRows(buildExercisesForMuscles(selectedMuscles, nextPhase, durationMin));
                }}
                style={{
                  paddingHorizontal: 13,
                  paddingVertical: 7,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: palette.blue,
                  backgroundColor: palette.blueBg,
                }}
              >
                <Text style={{ color: palette.blue, fontSize: 13, fontWeight: "600" }}>
                  {phase === "cut" ? "Cut ▾" : "Bulk ▾"}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const nextDur: 45 | 60 | 75 =
                    durationMin === 45 ? 60 : durationMin === 60 ? 75 : 45;
                  setDurationMin(nextDur);
                  setBuilderRows(buildExercisesForMuscles(selectedMuscles, phase, nextDur));
                }}
                style={{
                  paddingHorizontal: 13,
                  paddingVertical: 7,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: palette.border,
                  backgroundColor: palette.card,
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 13, fontWeight: "600" }}>
                  {durationMin} min ▾
                </Text>
              </Pressable>
            </ScrollView>

            {/* Target Muscles Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 18,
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
                  Target muscles
                </Text>
                <Pressable
                  onPress={() => setShowMuscleModal(true)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 999,
                    backgroundColor: palette.subtle,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: palette.blue, fontSize: 18, fontWeight: "600" }}>+</Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
              >
                {VISUAL_MUSCLE_GROUPS.map((mg) => {
                  const isSel = selectedMuscles.includes(mg.key);
                  return (
                    <Pressable
                      key={mg.key}
                      onPress={() => handleToggleMuscle(mg.key)}
                      style={{ alignItems: "center", gap: 5, width: 66 }}
                    >
                      <View
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 999,
                          backgroundColor: isSel ? palette.blueBg : palette.tile,
                          borderWidth: 2,
                          borderColor: isSel ? palette.blue : "transparent",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <MuscleIconNative muscle={mg.key} size={40} />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: isSel ? palette.blue : palette.sub,
                          fontSize: 12,
                          fontWeight: "600",
                        }}
                      >
                        {mg.label}
                      </Text>
                      <View
                        style={{
                          backgroundColor: palette.greenBg,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 999,
                        }}
                      >
                        <Text style={{ color: palette.green, fontSize: 10, fontWeight: "700" }}>
                          {muscleSetCounts[mg.key]}s
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            {/* Clean Exercise List Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 18,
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
                  {displayedExercises.length} Exercises
                </Text>
                <Pressable
                  onPress={() => setShowAddExercise((v) => !v)}
                  style={{
                    backgroundColor: palette.subtle,
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                    + Add
                  </Text>
                </Pressable>
              </View>

              {showAddExercise && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 12,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <TextInput
                    value={exerciseSearch}
                    onChangeText={setExerciseSearch}
                    placeholder="Search Hevy exercises..."
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderRadius: 9,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                    }}
                  />
                  {filteredCatalog.slice(0, 6).map((tpl) => (
                    <Pressable
                      key={tpl.id}
                      onPress={() => {
                        updateExercises((rows) => [
                          ...rows,
                          {
                            templateId: tpl.id,
                            title: tpl.title,
                            sets: phase === "cut" ? 3 : 4,
                            repStart: 8,
                            repEnd: 12,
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
                      <Text style={{ color: palette.blue, fontSize: 13, fontWeight: "700" }}>
                        +
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              {displayedExercises.map((ex, idx) => {
                const vm = mapHevyMuscleToVisual(
                  CURATED_HEVY_TEMPLATES_BY_ID[ex.templateId]?.primary_muscle_group
                );
                return (
                  <View
                    key={`${ex.templateId}_${idx}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 11,
                      paddingVertical: 6,
                      borderBottomWidth: idx === displayedExercises.length - 1 ? 0 : 1,
                      borderBottomColor: palette.border,
                    }}
                  >
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 11,
                        backgroundColor: palette.tile,
                        borderWidth: 1,
                        borderColor: palette.border,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <MuscleIconNative muscle={vm} size={34} />
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}
                      >
                        {ex.title}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 12, marginTop: 1 }}>
                        {ex.sets} Set{ex.sets > 1 ? "s" : ""} · {ex.repStart}–{ex.repEnd} reps
                      </Text>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Pressable
                        onPress={() =>
                          updateExercises((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, sets: Math.max(1, r.sets - 1) } : r
                            )
                          )
                        }
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 7,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontWeight: "700" }}>−</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          updateExercises((rows) =>
                            rows.map((r, i) =>
                              i === idx ? { ...r, sets: Math.min(6, r.sets + 1) } : r
                            )
                          )
                        }
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 7,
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
                          borderRadius: 7,
                          backgroundColor: palette.subtle,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: palette.sub, fontSize: 12 }}>⇄</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          updateExercises((rows) => rows.filter((_, i) => i !== idx))
                        }
                        style={{
                          width: 26,
                          height: 26,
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

              <Pressable
                onPress={handleSaveRoutine}
                style={{
                  marginTop: 6,
                  backgroundColor: palette.blue,
                  paddingVertical: 13,
                  borderRadius: 999,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>
                  Save Routine
                </Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            {/* TODAY TAB: Clean Calorie Ring + 3 Slim Bars */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 18,
                padding: 16,
                borderWidth: 1,
                borderColor: palette.border,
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
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Macros
                </Text>
                <Text style={{ color: palette.muted, fontSize: 12 }}>
                  {phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Maintain"}
                </Text>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                <View style={{ width: 98, height: 98, alignItems: "center", justifyContent: "center" }}>
                  <Svg width={98} height={98} viewBox="0 0 98 98">
                    <Circle
                      cx="49"
                      cy="49"
                      r={ringRadius}
                      stroke={palette.subtle}
                      strokeWidth={8.5}
                      fill="none"
                    />
                    <Circle
                      cx="49"
                      cy="49"
                      r={ringRadius}
                      stroke={palette.blue}
                      strokeWidth={8.5}
                      strokeLinecap="round"
                      strokeDasharray={`${ringCirc} ${ringCirc}`}
                      strokeDashoffset={ringOffset}
                      rotation="-90"
                      origin="49, 49"
                      fill="none"
                    />
                  </Svg>
                  <View style={{ position: "absolute", alignItems: "center" }}>
                    <Text style={{ color: palette.text, fontSize: 17, fontWeight: "700" }}>
                      {Math.round(consumed.calories)}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 10 }}>
                      / {fuel.netTargetKcal}
                    </Text>
                  </View>
                </View>

                <View style={{ flex: 1, gap: 9 }}>
                  {[
                    {
                      label: "Protein",
                      val: Math.round(consumed.proteinG),
                      target: Math.round(fuel.targets.proteinG),
                      color: palette.protein,
                    },
                    {
                      label: "Carbs",
                      val: Math.round(consumed.carbsG),
                      target: Math.round(fuel.targets.carbsG),
                      color: palette.carbs,
                    },
                    {
                      label: "Fat",
                      val: Math.round(consumed.fatG),
                      target: Math.round(fuel.targets.fatG),
                      color: palette.fat,
                    },
                  ].map((m) => {
                    const pct = Math.min(100, Math.round((m.val / Math.max(1, m.target)) * 100));
                    return (
                      <View key={m.label} style={{ gap: 3 }}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                            {m.label}
                          </Text>
                          <Text style={{ color: palette.muted, fontSize: 12 }}>
                            {m.val} / {m.target}g
                          </Text>
                        </View>
                        <View
                          style={{
                            height: 6,
                            borderRadius: 999,
                            backgroundColor: palette.subtle,
                            overflow: "hidden",
                          }}
                        >
                          <View
                            style={{
                              width: `${pct}%`,
                              height: "100%",
                              backgroundColor: m.color,
                              borderRadius: 999,
                            }}
                          />
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* Meals Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 18,
                padding: 16,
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
                      backgroundColor: palette.subtle,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                      + Food
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      setFoodComposer((m) => (m === "custom" ? "none" : "custom"))
                    }
                    style={{
                      backgroundColor: palette.subtle,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 999,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                      Custom
                    </Text>
                  </Pressable>
                </View>
              </View>

              {foodComposer === "search" && (
                <View
                  style={{
                    backgroundColor: palette.subtle,
                    borderRadius: 12,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <TextInput
                    value={foodQuery}
                    onChangeText={setFoodQuery}
                    placeholder="Search chicken, steak, shakshuka, yogurt, oats..."
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderRadius: 9,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                    }}
                  />
                  {filteredFoods.slice(0, 7).map((f) => {
                    const g = f.unitWeightsG.serving ?? Object.values(f.unitWeightsG)[0] ?? 100;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => handleAddUsdaFood(f.id)}
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ color: palette.text, fontSize: 13, fontWeight: "500" }}>
                          {f.name}
                        </Text>
                        <Text style={{ color: palette.muted, fontSize: 12 }}>
                          {Math.round((f.nutrientsPer100g.calories * g) / 100)} kcal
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
                    borderRadius: 12,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <TextInput
                    value={customName}
                    onChangeText={setCustomName}
                    placeholder="Meal name"
                    placeholderTextColor={palette.muted}
                    style={{
                      backgroundColor: palette.card,
                      color: palette.text,
                      borderRadius: 9,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                    }}
                  />
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {[
                      ["kcal", customKcal, setCustomKcal],
                      ["P (g)", customProt, setCustomProt],
                      ["C (g)", customCarb, setCustomCarb],
                      ["F (g)", customFat, setCustomFat],
                    ].map(([ph, val, setter]) => (
                      <TextInput
                        key={ph as string}
                        value={val as string}
                        onChangeText={setter as (t: string) => void}
                        keyboardType="numeric"
                        placeholder={ph as string}
                        placeholderTextColor={palette.muted}
                        style={{
                          flex: 1,
                          backgroundColor: palette.card,
                          color: palette.text,
                          borderRadius: 9,
                          paddingHorizontal: 8,
                          paddingVertical: 7,
                          fontSize: 13,
                        }}
                      />
                    ))}
                  </View>
                  <Pressable
                    onPress={handleAddCustomMeal}
                    style={{
                      backgroundColor: palette.blue,
                      paddingVertical: 9,
                      borderRadius: 999,
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                      Add Meal
                    </Text>
                  </Pressable>
                </View>
              )}

              {todayMeals.length === 0 ? (
                <Text style={{ color: palette.muted, fontSize: 13, paddingVertical: 4 }}>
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
                        style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}
                      >
                        {meal.items.map((i) => i.name).join(" + ")}
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 12 }}>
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
                          borderRadius: 7,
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
                          borderRadius: 7,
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

            {/* Weight & Expenditure Sparkline Card */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 18,
                padding: 16,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Weight
                </Text>
                <Text style={{ color: palette.muted, fontSize: 12 }}>
                  {appState.scaleEntries.length > 0
                    ? `${formatWeight(tdee.currentTrendWeightKg, unit)} · `
                    : ""}
                  {Math.round(tdee.estimatedTdeeKcal)} kcal TDEE
                </Text>
              </View>

              {appState.scaleEntries.length >= 2 ? (
                <Svg width="100%" height={68} viewBox="0 0 300 68">
                  <Polyline
                    points={sparkPoints}
                    fill="none"
                    stroke={palette.blue}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              ) : (
                <Text style={{ color: palette.muted, fontSize: 12 }}>
                  {appState.scaleEntries.length === 0
                    ? "Log your weight to track trend and adaptive TDEE."
                    : "Log 1 more weigh-in to plot your trend line."}
                </Text>
              )}

              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={weightInput}
                  onChangeText={setWeightInput}
                  keyboardType="decimal-pad"
                  placeholder={`Weight (${unit})`}
                  placeholderTextColor={palette.muted}
                  style={{
                    flex: 1,
                    backgroundColor: palette.subtle,
                    color: palette.text,
                    borderRadius: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    fontSize: 14,
                  }}
                />
                <Pressable
                  onPress={handleSaveWeight}
                  style={{
                    backgroundColor: palette.blue,
                    paddingHorizontal: 16,
                    borderRadius: 999,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
                    Log
                  </Text>
                </Pressable>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* Full 3x3 Muscle Groups Modal (Lyfta Image 7 Style) */}
      <Modal
        visible={showMuscleModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMuscleModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(10,12,16,0.45)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              backgroundColor: palette.card,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              paddingBottom: 24 + bottomSafePadding,
              gap: 16,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <View>
                <Text style={{ color: palette.text, fontSize: 20, fontWeight: "700" }}>
                  Muscle Groups
                </Text>
                <Text style={{ color: palette.muted, fontSize: 13, marginTop: 2 }}>
                  Select which muscle groups to target
                </Text>
              </View>
              <Pressable
                onPress={() => setShowMuscleModal(false)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 999,
                  backgroundColor: palette.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 15 }}>✕</Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14 }}>
              {VISUAL_MUSCLE_GROUPS.map((mg) => {
                const isSel = selectedMuscles.includes(mg.key);
                return (
                  <Pressable
                    key={mg.key}
                    onPress={() => handleToggleMuscle(mg.key)}
                    style={{ width: "33.33%", alignItems: "center", gap: 5 }}
                  >
                    <View
                      style={{
                        width: 66,
                        height: 66,
                        borderRadius: 999,
                        backgroundColor: isSel ? palette.blueBg : palette.tile,
                        borderWidth: 2,
                        borderColor: isSel ? palette.blue : "transparent",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <MuscleIconNative muscle={mg.key} size={46} />
                    </View>
                    <Text
                      style={{
                        color: isSel ? palette.blue : palette.text,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {mg.label}
                    </Text>
                    <View
                      style={{
                        backgroundColor: palette.greenBg,
                        paddingHorizontal: 9,
                        paddingVertical: 2,
                        borderRadius: 999,
                      }}
                    >
                      <Text style={{ color: palette.green, fontSize: 11, fontWeight: "700" }}>
                        {muscleSetCounts[mg.key]}s
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => setShowMuscleModal(false)}
              style={{
                backgroundColor: palette.blue,
                paddingVertical: 13,
                borderRadius: 999,
                alignItems: "center",
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>
                Done
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Minimal Settings Sheet */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(10,12,16,0.45)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              backgroundColor: palette.card,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              padding: 20,
              paddingBottom: 24 + bottomSafePadding,
              gap: 16,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 18, fontWeight: "700" }}>
                Settings
              </Text>
              <Pressable
                onPress={() => setShowSettingsModal(false)}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 999,
                  backgroundColor: palette.subtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: palette.sub, fontSize: 14 }}>✕</Text>
              </Pressable>
            </View>

            <View style={{ gap: 8 }}>
              <Text style={{ color: palette.muted, fontSize: 12 }}>Goal</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(
                  [
                    ["cut", "Cut"],
                    ["recomp", "Maintain"],
                    ["lean_bulk", "Bulk"],
                  ] as const
                ).map(([pId, label]) => (
                  <Pressable
                    key={pId}
                    onPress={() => {
                      commitState((prev) => ({
                        ...prev,
                        phaseConfig: {
                          ...prev.phaseConfig,
                          phaseType: pId,
                          targetWeeklyRatePctBW:
                            pId === "cut" ? -0.5 : pId === "lean_bulk" ? 0.25 : 0,
                        },
                      }));
                      setBuilderRows(buildExercisesForMuscles(selectedMuscles, pId, durationMin));
                    }}
                    style={{
                      flex: 1,
                      paddingVertical: 9,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: phase === pId ? palette.blue : palette.border,
                      backgroundColor: phase === pId ? palette.blueBg : palette.subtle,
                      alignItems: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: phase === pId ? palette.blue : palette.sub,
                        fontSize: 13,
                        fontWeight: "600",
                      }}
                    >
                      {label}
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
              <Text style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}>
                Units
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {(["kg", "lbs"] as const).map((u) => (
                  <Pressable
                    key={u}
                    onPress={() =>
                      commitState((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, weightUnit: u },
                      }))
                    }
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 7,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: unit === u ? palette.blue : palette.border,
                      backgroundColor: unit === u ? palette.blueBg : palette.subtle,
                    }}
                  >
                    <Text
                      style={{
                        color: unit === u ? palette.blue : palette.sub,
                        fontSize: 13,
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
                borderTopWidth: 1,
                borderTopColor: palette.border,
                paddingTop: 14,
              }}
            >
              <Pressable
                onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/privacy`)}
              >
                <Text style={{ color: palette.muted, fontSize: 13 }}>Privacy Policy</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  const fresh = createCleanAppState({ todayDateKey: todayKey });
                  setAppState(fresh);
                  void Storage.setItemAsync(
                    MOBILE_STATE_STORAGE_KEY,
                    JSON.stringify(fresh)
                  ).catch(() => {});
                  setShowSettingsModal(false);
                  flashNotice("Cleared local logs");
                }}
              >
                <Text style={{ color: palette.protein, fontSize: 13, fontWeight: "600" }}>
                  Reset Local Data
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Minimal 2-Tab Bottom Navigation Bar */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: palette.card,
          borderTopWidth: 1,
          borderTopColor: palette.border,
          paddingTop: 8,
          paddingBottom: bottomSafePadding,
          flexDirection: "row",
        }}
      >
        <Pressable
          onPress={() => setActiveTab("routines")}
          style={{ flex: 1, alignItems: "center", gap: 3 }}
        >
          <NavIconDumbbell
            color={activeTab === "routines" ? palette.blue : palette.muted}
            size={21}
          />
          <Text
            style={{
              color: activeTab === "routines" ? palette.blue : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Routines
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab("today")}
          style={{ flex: 1, alignItems: "center", gap: 3 }}
        >
          <NavIconFlame
            color={activeTab === "today" ? palette.blue : palette.muted}
            size={21}
          />
          <Text
            style={{
              color: activeTab === "today" ? palette.blue : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Today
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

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
import Svg, { Circle, Path, Polyline, Rect } from "react-native-svg";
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
const MOBILE_STATE_STORAGE_KEY = "cutbulk_hevy_mobile_clean_v3";

type EquipmentKind = "barbell" | "dumbbell" | "cable" | "machine" | "bodyweight";
type FocusKey = "all" | "push" | "pull" | "legs" | "shoulders" | "arms";

const FOCUS_TAGS: Array<{
  key: FocusKey;
  label: string;
  muscles: HevyMuscleGroup[];
}> = [
  { key: "all", label: "Full Split", muscles: ["chest", "upper_back", "quadriceps", "hamstrings"] },
  { key: "push", label: "Chest & Push", muscles: ["chest", "triceps"] },
  { key: "pull", label: "Back & Pull", muscles: ["upper_back", "lats", "traps", "lower_back"] },
  { key: "legs", label: "Legs & Glutes", muscles: ["quadriceps", "hamstrings", "glutes", "calves"] },
  { key: "shoulders", label: "Shoulders", muscles: ["shoulders"] },
  { key: "arms", label: "Arms", muscles: ["biceps", "triceps", "forearms"] },
];

function detectEquipment(title: string): EquipmentKind {
  const raw = title.toLowerCase();
  if (raw.includes("dumbbell") || raw.includes("db ")) return "dumbbell";
  if (raw.includes("cable") || raw.includes("pulldown") || raw.includes("rope")) return "cable";
  if (raw.includes("machine") || raw.includes("leg press") || raw.includes("pec")) return "machine";
  if (raw.includes("pull up") || raw.includes("chin up") || raw.includes("dip") || raw.includes("plank")) {
    return "bodyweight";
  }
  return "barbell";
}

function EquipmentGlyphNative({ kind, color, size = 17 }: { kind: EquipmentKind; color: string; size?: number }) {
  if (kind === "dumbbell") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Rect x="3" y="7" width="3" height="10" rx="1" stroke={color} strokeWidth={1.8} />
        <Rect x="18" y="7" width="3" height="10" rx="1" stroke={color} strokeWidth={1.8} />
        <Path d="M6 12h12M1.5 9.5v5M22.5 9.5v5" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    );
  }
  if (kind === "cable") {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx="12" cy="6" r="3" stroke={color} strokeWidth={1.8} />
        <Path d="M9 6v11M15 6v8l-3 3 3 3M6 21h6" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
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
      <Path d="M2 12h20M5 6v12M8 8v8M16 8v8M19 6v12" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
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

function IconFuelNative({ color, size = 16 }: { color: string; size?: number }) {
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

function IconScaleNative({ color, size = 15 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="3.5" stroke={color} strokeWidth={1.8} />
      <Path d="M8.5 10.5a4 4 0 0 1 7 0M12 10.5l1.8-2.2" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

function IconSlidersNative({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 7h16M4 12h16M4 17h16" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Circle cx="9" cy="7" r="2" fill={color} />
      <Circle cx="15" cy="12" r="2" fill={color} />
      <Circle cx="10" cy="17" r="2" fill={color} />
    </Svg>
  );
}

interface MobileExerciseRow {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
}

function buildRowsForFocus(
  focus: FocusKey,
  phase: PhaseType,
  durationMin: 45 | 60 | 75
): MobileExerciseRow[] {
  const tag = FOCUS_TAGS.find((t) => t.key === focus) ?? FOCUS_TAGS[0];
  const allowed = new Set<HevyMuscleGroup>(tag.muscles);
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
      repStart: phase === "cut" ? 6 : 8,
      repEnd: phase === "cut" ? 8 : 12,
    }));
}

function CutBulkMobileScreen() {
  const insets = useSafeAreaInsets();
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);

  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<"routines" | "meals" | "weight">("routines");
  const [appState, setAppState] = useState<CutBulkAppState>(() =>
    createCleanAppState({ todayDateKey: todayKey })
  );

  const [focusKey, setFocusKey] = useState<FocusKey>("all");
  const [durationMin, setDurationMin] = useState<45 | 60 | 75>(60);
  const [routineMode, setRoutineMode] = useState<"builder" | "saved">("builder");
  const [savedRoutineIdx, setSavedRoutineIdx] = useState(0);
  const [builderRows, setBuilderRows] = useState<MobileExerciseRow[]>(() =>
    buildRowsForFocus("all", "cut", 60)
  );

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
    bg: isDark ? "#121214" : "#F6F5F2",
    card: isDark ? "#1A1A1E" : "#FFFFFF",
    subtle: isDark ? "#242429" : "#EFEEE9",
    tile: isDark ? "#222227" : "#F4F3EF",
    border: isDark ? "#2D2D34" : "#E4E2DC",
    text: isDark ? "#F4F4F5" : "#18181B",
    sub: isDark ? "#B5B5BE" : "#4A4A52",
    muted: isDark ? "#80808A" : "#787882",
    ink: isDark ? "#F4F4F5" : "#18181B",
    inkText: isDark ? "#18181B" : "#FFFFFF",
    hevyLink: isDark ? "#5294F4" : "#1D64C8",
    cutAccent: isDark ? "#E5933A" : "#B45309",
    bulkAccent: isDark ? "#E26452" : "#B83B2A",
    protein: isDark ? "#E26452" : "#B83B2A",
    carbs: isDark ? "#E5933A" : "#C2781E",
    fat: isDark ? "#8A99AD" : "#556270",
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

  const totalSets = displayedExercises.reduce((acc, e) => acc + e.sets, 0);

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

  function handleSelectPhase(nextPhase: PhaseType) {
    commitState((prev) => ({
      ...prev,
      phaseConfig: {
        ...prev.phaseConfig,
        phaseType: nextPhase,
        targetWeeklyRatePctBW:
          nextPhase === "cut" ? -0.5 : nextPhase === "lean_bulk" ? 0.25 : 0,
      },
    }));
    setBuilderRows(buildRowsForFocus(focusKey, nextPhase, durationMin));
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
    const focusLabel = FOCUS_TAGS.find((t) => t.key === focusKey)?.label ?? "Split";
    const title = `${focusLabel} · ${phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Maintain"}`;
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
        const y = 52 - ((v - minV) / span) * 36;
        return `${round1(x)},${round1(y)}`;
      })
      .join(" ");
  }, [appState.scaleEntries, unit]);

  const topSafePadding = Math.max(insets.top, StatusBar.currentHeight ?? 28) + 10;
  const bottomSafePadding = Math.max(insets.bottom, 12);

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

  const remainingKcal = Math.max(0, Math.round(fuel.netTargetKcal - consumed.calories));

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      {/* Minimal Safe-Area Editorial Header — Only Brand + Single Settings Icon */}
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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
        </View>

        <Pressable
          onPress={() => setShowSettingsModal(true)}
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
          <IconSlidersNative color={palette.sub} size={15} />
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
          paddingBottom: 92 + bottomSafePadding,
          gap: 12,
        }}
      >
        {/* CutBulk Signature: 3-Way Metabolic Phase Bar */}
        <View
          style={{
            flexDirection: "row",
            backgroundColor: palette.subtle,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: palette.border,
            padding: 3,
            gap: 3,
          }}
        >
          {(
            [
              ["cut", "Cut", palette.cutAccent],
              ["recomp", "Maintain", palette.muted],
              ["lean_bulk", "Bulk", palette.bulkAccent],
            ] as const
          ).map(([pId, label, dot]) => {
            const active = phase === pId;
            return (
              <Pressable
                key={pId}
                onPress={() => handleSelectPhase(pId)}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  paddingVertical: 7,
                  borderRadius: 7,
                  backgroundColor: active ? palette.card : "transparent",
                }}
              >
                <View style={{ width: 6, height: 6, borderRadius: 99, backgroundColor: dot }} />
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

        {activeTab === "routines" ? (
          <>
            {/* Rectangular Split & Focus Filter Tags */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {appState.hevyRoutines.length > 0 && (
                <Pressable
                  onPress={() => setRoutineMode("saved")}
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: routineMode === "saved" ? palette.ink : palette.border,
                    backgroundColor: routineMode === "saved" ? palette.ink : palette.card,
                  }}
                >
                  <Text
                    style={{
                      color: routineMode === "saved" ? palette.inkText : palette.sub,
                      fontSize: 12,
                      fontWeight: "600",
                    }}
                  >
                    Saved ({appState.hevyRoutines.length})
                  </Text>
                </Pressable>
              )}

              {FOCUS_TAGS.map((ft) => {
                const active = routineMode === "builder" && focusKey === ft.key;
                return (
                  <Pressable
                    key={ft.key}
                    onPress={() => {
                      setRoutineMode("builder");
                      setFocusKey(ft.key);
                      setBuilderRows(buildRowsForFocus(ft.key, phase, durationMin));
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
                      {ft.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Equipment-Coded Routine Card */}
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
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <View>
                  <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                    {routineMode === "saved" && activeSavedRoutine
                      ? activeSavedRoutine.title
                      : FOCUS_TAGS.find((t) => t.key === focusKey)?.label ?? "Split"}
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 12, marginTop: 1 }}>
                    {totalSets} sets · ~{durationMin}m ·{" "}
                    {phase === "cut" ? "Cut MEV" : phase === "lean_bulk" ? "Bulk MAV" : "Maintain"}
                  </Text>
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
                    placeholder="Search Hevy catalog..."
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
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
                        <View style={{ flexDirection: "row", gap: 3 }}>
                          {Array.from({ length: ex.sets }).map((_, pi) => (
                            <View
                              key={pi}
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 2,
                                backgroundColor:
                                  phase === "lean_bulk" ? palette.bulkAccent : palette.cutAccent,
                              }}
                            />
                          ))}
                        </View>
                        <Text style={{ color: palette.muted, fontSize: 12 }}>
                          {ex.sets} × {ex.repStart}–{ex.repEnd}
                        </Text>
                      </View>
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
                          updateExercises((rows) =>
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
                          updateExercises((rows) => rows.filter((_, i) => i !== idx))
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
            </View>
          </>
        ) : activeTab === "meals" ? (
          <>
            {/* MEALS TAB: Editorial Energy Header + 3-Tile Macro Grid */}
            <View
              style={{
                backgroundColor: palette.card,
                borderRadius: 12,
                padding: 15,
                borderWidth: 1,
                borderColor: palette.border,
                gap: 12,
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
                  <Text style={{ color: palette.muted, fontSize: 12 }}>Daily Intake</Text>
                  <Text style={{ color: palette.text, fontSize: 25, fontWeight: "700" }}>
                    {Math.round(consumed.calories)}{" "}
                    <Text style={{ color: palette.muted, fontSize: 14, fontWeight: "500" }}>
                      / {fuel.netTargetKcal} kcal
                    </Text>
                  </Text>
                </View>
                <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                  {remainingKcal} left
                </Text>
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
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
                      <Text style={{ color: palette.text, fontSize: 13, fontWeight: "700" }}>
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

            {/* Meals Card */}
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
                      borderColor: palette.border,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 7,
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
                      borderWidth: 1,
                      borderColor: palette.border,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 7,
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
                    borderRadius: 8,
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
                      borderRadius: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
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
                          paddingVertical: 5,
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
                    borderRadius: 8,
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
                      borderRadius: 7,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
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
          </>
        ) : (
          <>
            {/* WEIGHT TAB: Scale & Expenditure Strip */}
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
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
                  Scale & Expenditure
                </Text>
                <Text style={{ color: palette.muted, fontSize: 12 }}>
                  {appState.scaleEntries.length > 0
                    ? `${formatWeight(tdee.currentTrendWeightKg, unit)} · `
                    : ""}
                  ~{Math.round(tdee.estimatedTdeeKcal)} kcal/d
                </Text>
              </View>

              {appState.scaleEntries.length >= 2 && (
                <Svg width="100%" height={60} viewBox="0 0 300 60">
                  <Polyline
                    points={sparkPoints}
                    fill="none"
                    stroke={palette.text}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              )}

              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={weightInput}
                  onChangeText={setWeightInput}
                  keyboardType="decimal-pad"
                  placeholder={`Current weight (${unit})`}
                  placeholderTextColor={palette.muted}
                  style={{
                    flex: 1,
                    backgroundColor: palette.subtle,
                    color: palette.text,
                    borderRadius: 7,
                    paddingHorizontal: 11,
                    paddingVertical: 8,
                    fontSize: 13,
                  }}
                />
                <Pressable
                  onPress={handleSaveWeight}
                  style={{
                    borderWidth: 1,
                    borderColor: palette.border,
                    backgroundColor: palette.card,
                    paddingHorizontal: 14,
                    borderRadius: 7,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                    Log
                  </Text>
                </Pressable>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* Preferences Sheet */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(10,10,12,0.45)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              backgroundColor: palette.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              padding: 18,
              paddingBottom: 22 + bottomSafePadding,
              gap: 14,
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

            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}>
                Hevy Account
              </Text>
              <Pressable
                onPress={() =>
                  void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start`)
                }
                style={{
                  borderWidth: 1,
                  borderColor: palette.hevyLink,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: palette.hevyLink, fontSize: 12, fontWeight: "600" }}>
                  Connect Hevy
                </Text>
              </Pressable>
            </View>

            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}>
                Appearance
              </Text>
              <Pressable
                onPress={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
                style={{
                  borderWidth: 1,
                  borderColor: palette.border,
                  backgroundColor: palette.subtle,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 7,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 12, fontWeight: "600" }}>
                  {isDark ? "☀ Light Mode" : "☾ Dark Mode"}
                </Text>
              </Pressable>
            </View>

            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 14, fontWeight: "600" }}>
                Session Length
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {([45, 60, 75] as const).map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => {
                      setDurationMin(m);
                      setBuilderRows(buildRowsForFocus(focusKey, phase, m));
                    }}
                    style={{
                      paddingHorizontal: 11,
                      paddingVertical: 6,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: durationMin === m ? palette.ink : palette.border,
                      backgroundColor: durationMin === m ? palette.ink : palette.card,
                    }}
                  >
                    <Text
                      style={{
                        color: durationMin === m ? palette.inkText : palette.sub,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      {m}m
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
              <View style={{ flexDirection: "row", gap: 6 }}>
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
                borderTopWidth: 1,
                borderTopColor: palette.border,
                paddingTop: 12,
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

      {/* Floating Segmented 3-Tab Bottom Dock (Routines | Meals | Weight) */}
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
          onPress={() => setActiveTab("routines")}
          style={{
            width: 100,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: activeTab === "routines" ? palette.ink : "transparent",
          }}
        >
          <IconPlanNative
            color={activeTab === "routines" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "routines" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Routines
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab("meals")}
          style={{
            width: 100,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: activeTab === "meals" ? palette.ink : "transparent",
          }}
        >
          <IconFuelNative
            color={activeTab === "meals" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "meals" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Meals
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setActiveTab("weight")}
          style={{
            width: 100,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: activeTab === "weight" ? palette.ink : "transparent",
          }}
        >
          <IconScaleNative
            color={activeTab === "weight" ? palette.inkText : palette.muted}
            size={14}
          />
          <Text
            style={{
              color: activeTab === "weight" ? palette.inkText : palette.muted,
              fontSize: 12,
              fontWeight: "600",
            }}
          >
            Weight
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

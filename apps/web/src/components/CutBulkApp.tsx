"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { analyzeMealOfflineSmart } from "@cutbulk/ai-vision";
import { updateHabitsFromMeal } from "@cutbulk/habit-engine";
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
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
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
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyRoutine,
  type HouseholdBrand,
  type HouseholdUtensil,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type PhaseType,
  type RoutineConversionPlan,
  type RoutineSnapshotRecord,
  type UtensilType,
  type WeightUnit,
} from "@cutbulk/shared";
import { createBrowserCutBulkStore } from "@cutbulk/storage";
import {
  ActivityGlyph,
  detectEquipmentFromTitle,
  EquipmentGlyph,
  IconBolt,
  IconBowl,
  IconCamera,
  IconCheck,
  IconFlame,
  IconGear,
  IconMoon,
  IconNutrition,
  IconPlan,
  IconPlus,
  IconSearch,
  IconSun,
  IconSwap,
  IconSync,
  IconToday,
  IconTrash,
} from "./CutBulkIcons";

type MainTab = "today" | "routine";
type SettingsTab = "goal" | "kitchen" | "hevy";

interface EditableExerciseRow {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
  restSeconds: number;
}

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

const GOAL_PRESETS: Array<{
  phase: PhaseType;
  title: string;
  subtitle: string;
  startKg: number;
  goalKg: number;
  months: number;
}> = [
  {
    phase: "cut",
    title: "Cut · Lose Weight, Keep Muscle",
    subtitle: "80 → 70 kg · 6m",
    startKg: 80,
    goalKg: 70,
    months: 6,
  },
  {
    phase: "lean_bulk",
    title: "Bulk · Build Lean Muscle",
    subtitle: "75 → 80 kg · 5m",
    startKg: 75,
    goalKg: 80,
    months: 5,
  },
  {
    phase: "recomp",
    title: "Maintain · Recomp & Strength",
    subtitle: "78 → 78 kg",
    startKg: 78,
    goalKg: 78,
    months: 6,
  },
];

function displayWeightNumber(kg: number, unit: WeightUnit): number {
  return unit === "lbs" ? round1(kgToLbs(kg)) : round1(kg);
}

function parseInputToKg(raw: string, unit: WeightUnit, fallbackKg: number): number {
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num) || num <= 20) return fallbackKg;
  return unit === "lbs" ? lbsToKg(num) : round2(num);
}

function formatWeeklyRate(weeklyDeltaKg: number, unit: WeightUnit): string {
  const val = unit === "lbs" ? round2(kgToLbs(weeklyDeltaKg)) : round2(weeklyDeltaKg);
  if (Math.abs(val) < 0.01) return `0 ${unit}/wk`;
  const sign = val > 0 ? "+" : "−";
  return `${sign}${Math.abs(val).toFixed(2)} ${unit}/wk`;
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

function rescaleMealItem(
  item: MealLogItem,
  nextQty: number,
  brands: HouseholdBrand[],
  nextUnit?: MealLogItem["unit"],
  nextUtensilId?: string | null
): MealLogItem {
  const unit = nextUnit ?? item.unit;
  const safeQty = unit === "g" ? Math.max(5, Math.round(nextQty)) : Math.max(0.25, round2(nextQty));
  const utensilId =
    nextUtensilId === null ? undefined : (nextUtensilId ?? item.utensilId);

  if (item.sourceType === "reference") {
    const ref = findFoodReferenceById(item.sourceId);
    if (ref) {
      return {
        ...item,
        unit,
        utensilId,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: ref,
          quantity: safeQty,
          unit,
        }),
      };
    }
  }

  if (item.sourceType === "brand") {
    const brand = brands.find((b) => b.id === item.sourceId);
    if (brand) {
      return {
        ...item,
        unit,
        utensilId,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateBrandServing({
          brand,
          quantity: safeQty,
          unit,
        }),
      };
    }
  }

  const factor = item.confirmedQty > 0 ? safeQty / item.confirmedQty : 1;
  return {
    ...item,
    unit,
    utensilId,
    confirmedQty: safeQty,
    userEdited: true,
    nutrientsSnapshot: scaleNutrients(item.nutrientsSnapshot, factor),
  };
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

function hevyRoutineToRows(routine: HevyRoutine): EditableExerciseRow[] {
  return routine.exercises.map((ex) => {
    const working = ex.sets.filter((s) => s.type !== "warmup");
    const firstRange = working[0]?.rep_range;
    const reps = working[0]?.reps ?? 10;
    return {
      templateId: ex.exercise_template_id,
      title: ex.title ?? ex.exercise_template_id,
      sets: Math.max(1, working.length || ex.sets.length || 3),
      repStart: firstRange?.start ?? reps,
      repEnd: firstRange?.end ?? reps,
      restSeconds: ex.rest_seconds ?? 120,
    };
  });
}

export default function CutBulkApp() {
  const localStore = useMemo(() => createBrowserCutBulkStore(), []);

  const [mounted, setMounted] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>("today");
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
  const [toast, setToast] = useState<string | null>(null);

  // Onboarding & Settings modal state
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("goal");

  // Goal / Onboarding form fields
  const [goalPreset, setGoalPreset] = useState<PhaseType>("cut");
  const [goalStartInput, setGoalStartInput] = useState("80");
  const [goalTargetInput, setGoalTargetInput] = useState("70");
  const [goalMonthsInput, setGoalMonthsInput] = useState("6");
  const [goalAgeInput, setGoalAgeInput] = useState("29");
  const [goalHeightInput, setGoalHeightInput] = useState("176");
  const [goalSex, setGoalSex] = useState<BiologicalSex>("male");
  const [goalActivity, setGoalActivity] = useState<DailyActivityLevel>("lightly_active");

  // Meals & Kitchen Bowl state
  const [foodComposerMode, setFoodComposerMode] = useState<"none" | "search" | "custom" | "draft">(
    "none"
  );
  const [foodQuery, setFoodQuery] = useState("");
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [draftPhotoUrl, setDraftPhotoUrl] = useState<string | undefined>(undefined);
  const [draftItems, setDraftItems] = useState<MealLogItem[]>([]);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);

  // Quick Custom Meal / Brand inputs (Today & Kitchen settings)
  const [customName, setCustomName] = useState("");
  const [customServingG, setCustomServingG] = useState("100");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customCarbs, setCustomCarbs] = useState("");
  const [customFat, setCustomFat] = useState("");

  // Kitchen Bowl adder inputs (Settings > Kitchen)
  const [newBowlName, setNewBowlName] = useState("");
  const [newBowlType, setNewBowlType] = useState<UtensilType>("bowl");
  const [newBowlMl, setNewBowlMl] = useState("400");

  // Extra Activity / Cardio composer state (Today)
  const [showActivityComposer, setShowActivityComposer] = useState(false);
  const [actType, setActType] = useState<ExtraActivityType>("run");
  const [actMinutes, setActMinutes] = useState("30");
  const [actDistanceKm, setActDistanceKm] = useState("");
  const [actIntensity, setActIntensity] = useState<ActivityIntensity>("moderate");
  const [actBurnOverride, setActBurnOverride] = useState<string | null>(null);

  // Routine Tab state
  const [routineMode, setRoutineMode] = useState<"recommended" | "hevy">("recommended");
  const [dayOffset, setDayOffset] = useState<number>(0);
  const [selectedHevyIdx, setSelectedHevyIdx] = useState<number>(0);
  const [editedRecommendedByOffset, setEditedRecommendedByOffset] = useState<
    Record<number, EditableExerciseRow[]>
  >({});
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");

  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  function showNotice(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }

  function syncGoalFormFromState(s: CutBulkAppState) {
    const u = s.profile.weightUnit;
    const latestScaleKg =
      s.scaleEntries.length > 0
        ? s.scaleEntries[s.scaleEntries.length - 1].weightKg
        : undefined;
    const startKg =
      s.phaseConfig.startWeightKg ?? latestScaleKg ?? s.profile.baselineWeightKg ?? 80;
    const targetKg =
      s.phaseConfig.goalWeightKg ??
      (s.phaseConfig.phaseType === "cut"
        ? Math.max(45, startKg - 10)
        : s.phaseConfig.phaseType === "lean_bulk"
          ? startKg + 5
          : startKg);
    const weeks = s.phaseConfig.targetDurationWeeks ?? 26;
    const months = Math.max(1, Math.round(weeks / 4.33));

    setGoalPreset(s.phaseConfig.phaseType);
    setGoalStartInput(String(displayWeightNumber(startKg, u)));
    setGoalTargetInput(String(displayWeightNumber(targetKg, u)));
    setGoalMonthsInput(String(months));
    setGoalAgeInput(String(s.profile.ageYears || 29));
    setGoalHeightInput(String(s.profile.heightCm || 176));
    setGoalSex(s.profile.sex === "unspecified" ? "male" : s.profile.sex);
    setGoalActivity(s.profile.dailyActivityLevel ?? "lightly_active");
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "routine" || tab === "routines" || tab === "routine_ai") {
      setActiveTab("routine");
    } else {
      setActiveTab("today");
    }

    if ("serviceWorker" in window.navigator) {
      window.navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    let cancelled = false;
    (async () => {
      const localSaved = await localStore.loadState();
      const cleanLocal =
        localSaved && !isLegacySampleState(localSaved)
          ? localSaved
          : createCleanAppState({ todayDateKey: toLocalDateKey(new Date()) });

      if (!cancelled) {
        setAppState(cleanLocal);
        syncGoalFormFromState(cleanLocal);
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
        if (cancelled || !json.authenticated || !json.session) return;

        setHevyConnected(true);
        const remoteClean =
          json.state && !isLegacySampleState(json.state) ? json.state : cleanLocal;
        const merged: CutBulkAppState = {
          ...remoteClean,
          profile: {
            ...remoteClean.profile,
            hevyUserId: json.session.hevyUserId,
            hevyUsername: json.session.username,
            weightUnit: json.session.weightUnit,
            isHevyPro: json.session.isPro,
          },
        };
        setAppState(merged);
        syncGoalFormFromState(merged);
        await localStore.saveState(merged);

        if (params.get("hevy_connected") === "1" || merged.hevyRoutines.length === 0) {
          void handleHevySync(merged);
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

  function commitState(updater: (prev: CutBulkAppState) => CutBulkAppState) {
    setAppState((prev) => {
      const next = updater(prev);
      void localStore.saveState(next);
      if (hevyConnected) {
        if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = setTimeout(() => {
          void fetch("/api/state", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ state: next }),
          }).catch(() => {});
        }, CUTBULK_NAMESPACE.quotaGuardrails.clientSyncDebounceMs);
      }
      return next;
    });
  }

  async function handleHevySync(seedState?: CutBulkAppState) {
    setHevySyncing(true);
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
        showNotice(json.error || "Sync failed");
        return;
      }
      setHevyConnected(true);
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

      const next: CutBulkAppState = {
        ...base,
        profile: {
          ...base.profile,
          hevyUserId: json.userInfo?.id ?? base.profile.hevyUserId,
          hevyUsername: json.userInfo?.username ?? base.profile.hevyUsername,
          weightUnit: json.userInfo?.weight_unit ?? base.profile.weightUnit,
          isHevyPro: Boolean(json.userInfo?.is_pro),
          baselineWeightKg: latestHevyKg ?? base.profile.baselineWeightKg,
        },
        scaleEntries: mergedScale,
        hevyWorkouts: json.workouts ?? base.hevyWorkouts,
        hevyRoutines: json.routines ?? base.hevyRoutines,
        lastHevySyncAt: json.syncedAt ?? new Date().toISOString(),
      };
      setAppState(next);
      if (!next.phaseConfig.onboardingCompleted) {
        syncGoalFormFromState(next);
      }
      await localStore.saveState(next);
      showNotice("Synced with Hevy");
    } catch {
      showNotice("Could not reach Hevy");
    } finally {
      setHevySyncing(false);
    }
  }

  const todayKey = useMemo(
    () => (mounted ? toLocalDateKey(new Date()) : "2026-12-25"),
    [mounted]
  );

  const unit = appState.profile.weightUnit;
  const phase = appState.phaseConfig.phaseType;

  const templatesById = useMemo(() => {
    const map: Record<string, HevyExerciseTemplate> = { ...CURATED_HEVY_TEMPLATES_BY_ID };
    for (const t of exerciseCatalog) map[t.id] = t;
    return map;
  }, [exerciseCatalog]);

  // Unified Energy Ledger, Coach Insight & Recommended Routine from @cutbulk/phase-engine
  const ledger = useMemo(
    () =>
      computeDailyEnergyLedger({
        state: appState,
        dateKey: todayKey,
        templatesById,
      }),
    [appState, todayKey, templatesById]
  );

  const coachInsight = useMemo(
    () =>
      evaluateJourneyCoachInsight({
        state: appState,
        ledger,
        dateKey: todayKey,
        exerciseHistoryById,
        templatesById,
      }),
    [appState, ledger, todayKey, exerciseHistoryById, templatesById]
  );

  const recommendedRoutine = useMemo(
    () =>
      recommendJourneyRoutine({
        state: appState,
        ledger,
        dateKey: todayKey,
        catalog: exerciseCatalog,
        templatesById,
        exerciseHistoryById,
        dayOffset,
      }),
    [appState, ledger, todayKey, exerciseCatalog, templatesById, exerciseHistoryById, dayOffset]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === todayKey),
    [appState.mealLogs, todayKey]
  );
  const consumed = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  const todayHevyWorkouts = useMemo(
    () => appState.hevyWorkouts.filter((w) => toLocalDateKey(w.start_time) === todayKey),
    [appState.hevyWorkouts, todayKey]
  );

  const todayExtraActivities = useMemo(
    () => (appState.extraActivities ?? []).filter((a) => a.dateKey === todayKey),
    [appState.extraActivities, todayKey]
  );

  // Live Goal Onboarding Preview via computeGoalRateFromTimeline + computeDailyEnergyLedger
  const onboardingPreview = useMemo(() => {
    const startKg = parseInputToKg(goalStartInput, unit, 80);
    const goalKg = parseInputToKg(goalTargetInput, unit, 70);
    const months = Math.max(1, Math.min(24, Number.parseFloat(goalMonthsInput) || 6));
    const targetDurationWeeks = Math.max(2, Math.round(months * 4.33));
    const ageYears = Math.max(18, Math.min(100, Math.round(Number.parseFloat(goalAgeInput) || 29)));
    const heightCm = Math.max(120, Math.min(230, Math.round(Number.parseFloat(goalHeightInput) || 176)));

    const rate = computeGoalRateFromTimeline({
      startWeightKg: startKg,
      goalWeightKg: goalKg,
      targetDurationWeeks,
    });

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
      },
      scaleEntries: [],
      mealLogs: [],
      extraActivities: [],
      hevyWorkouts: [],
    };

    const previewLedger = computeDailyEnergyLedger({
      state: previewState,
      dateKey: todayKey,
      templatesById,
    });

    return {
      startKg,
      goalKg,
      months,
      targetDurationWeeks,
      ageYears,
      heightCm,
      rate,
      bmrKcal: Math.round(previewLedger.bmrKcal),
      dailyTargetKcal: Math.round(previewLedger.recommendedIntakeKcal),
    };
  }, [
    appState,
    goalActivity,
    goalAgeInput,
    goalHeightInput,
    goalMonthsInput,
    goalSex,
    goalStartInput,
    goalTargetInput,
    templatesById,
    todayKey,
    unit,
  ]);

  function handleChangeWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === unit) return;
    const curStartKg = parseInputToKg(goalStartInput, unit, 80);
    const curTargetKg = parseInputToKg(goalTargetInput, unit, 70);
    setGoalStartInput(String(displayWeightNumber(curStartKg, nextUnit)));
    setGoalTargetInput(String(displayWeightNumber(curTargetKg, nextUnit)));
    commitState((prev) => ({
      ...prev,
      profile: { ...prev.profile, weightUnit: nextUnit },
    }));
  }

  function handleApplyGoalPreset(preset: (typeof GOAL_PRESETS)[number]) {
    const latestHevyKg =
      appState.scaleEntries.length > 0
        ? appState.scaleEntries[appState.scaleEntries.length - 1].weightKg
        : undefined;
    const startKg = latestHevyKg ?? preset.startKg;
    const goalKg =
      preset.phase === "cut"
        ? Math.max(45, round1(startKg - 10))
        : preset.phase === "lean_bulk"
          ? round1(startKg + 5)
          : round1(startKg);

    setGoalPreset(preset.phase);
    setGoalStartInput(String(displayWeightNumber(startKg, unit)));
    setGoalTargetInput(String(displayWeightNumber(goalKg, unit)));
    setGoalMonthsInput(String(preset.months));
  }

  function handleCommitGoalPlan() {
    const {
      startKg,
      goalKg,
      targetDurationWeeks,
      ageYears,
      heightCm,
      rate,
    } = onboardingPreview;

    commitState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        ageYears,
        heightCm,
        sex: goalSex,
        dailyActivityLevel: goalActivity,
        baselineWeightKg: startKg,
      },
      phaseConfig: {
        ...prev.phaseConfig,
        onboardingCompleted: true,
        phaseType: rate.phaseType,
        startWeightKg: startKg,
        goalWeightKg: goalKg,
        targetDurationWeeks,
        targetWeeklyRatePctBW: rate.targetWeeklyRatePctBW,
        startedAtDateKey: prev.phaseConfig.startedAtDateKey || todayKey,
      },
    }));
    setEditedRecommendedByOffset({});
    setShowOnboardingModal(false);
    setShowSettings(false);
    showNotice("Goal plan updated");
  }

  // Live Extra Activity Burn auto-estimate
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
      dateKey: todayKey,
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

  function handleDeleteExtraActivity(id: string) {
    commitState((prev) => ({
      ...prev,
      extraActivities: (prev.extraActivities ?? []).filter((a) => a.id !== id),
    }));
  }

  // Meal Photo, USDA + Custom Food Search & Kitchen Bowl Selector
  async function handlePhotoSelected(file: File) {
    setAnalyzingPhoto(true);
    setDraftItems([]);
    setFoodComposerMode("draft");
    try {
      const compressed = await compressMealImage(file);
      setDraftPhotoUrl(compressed);

      const payload = {
        userId: appState.profile.userId,
        mealSlot,
        imageBase64: compressed,
        imageFileName: file.name,
        userHint: "",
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
            setDraftItems(json.items);
            return;
          }
        }
      }

      const offline = analyzeMealOfflineSmart(payload);
      setDraftItems(offline.items);
    } finally {
      setAnalyzingPhoto(false);
    }
  }

  function handlePickReferenceFood(refId: string) {
    const ref = findFoodReferenceById(refId);
    if (!ref) return;
    const defGrams = ref.unitWeightsG.serving ?? Object.values(ref.unitWeightsG)[0] ?? 150;
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
    setDraftItems((prev) => [...prev, item]);
    setFoodQuery("");
    setFoodComposerMode("draft");
  }

  function handlePickBrandFood(brand: HouseholdBrand) {
    const item: MealLogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: brand.productName,
      unit: "g",
      confirmedQty: brand.servingGrams,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: calculateBrandServing({
        brand,
        quantity: brand.servingGrams,
        unit: "g",
      }),
    };
    setDraftItems((prev) => [...prev, item]);
    setFoodQuery("");
    setFoodComposerMode("draft");
  }

  function handleSelectBowlForDraftItem(idx: number, selection: string) {
    setDraftItems((list) =>
      list.map((row, i) => {
        if (i !== idx) return row;

        if (selection === "__g__") {
          const fallbackG = row.unit === "g" ? row.confirmedQty : 150;
          return rescaleMealItem(row, fallbackG, appState.brands, "g", null);
        }

        if (selection === "__serving__" && row.sourceType === "brand") {
          const brand = appState.brands.find((b) => b.id === row.sourceId);
          return rescaleMealItem(
            row,
            brand?.servingGrams ?? 100,
            appState.brands,
            "g",
            null
          );
        }

        const bowl = appState.utensils.find((u) => u.id === selection);
        if (!bowl) return row;

        const ref =
          row.sourceType === "reference" ? findFoodReferenceById(row.sourceId) : undefined;
        const density = ref?.densityGPerMl ?? 0.85;
        const estGrams = Math.max(
          10,
          Math.round(bowl.volumeMl * bowl.defaultFillPct * density)
        );
        return {
          ...rescaleMealItem(row, estGrams, appState.brands, "g", bowl.id),
          fillRatio: bowl.defaultFillPct,
        };
      })
    );
  }

  function handleSaveDraftMeal() {
    if (!draftItems.length) return;
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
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
    setFoodComposerMode("none");
    showNotice(`+${Math.round(meal.totalNutrients.calories)} kcal`);
  }

  function createCustomBrandRecord(): HouseholdBrand | null {
    const kcal = Number.parseFloat(customKcal);
    if (!customName.trim() || !Number.isFinite(kcal) || kcal <= 0) return null;
    const servingG = Math.max(5, Number.parseFloat(customServingG) || 100);
    const p = Math.max(0, Number.parseFloat(customProtein) || 0);
    const c = Math.max(0, Number.parseFloat(customCarbs) || 0);
    const f = Math.max(0, Number.parseFloat(customFat) || 0);
    const per100Factor = 100 / servingG;

    return {
      id: `custom_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom",
      productName: customName.trim(),
      category: "other",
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
    setCustomName("");
    setCustomServingG("100");
    setCustomKcal("");
    setCustomProtein("");
    setCustomCarbs("");
    setCustomFat("");
  }

  function handleSaveCustomFoodAndLog() {
    const brand = createCustomBrandRecord();
    if (!brand) return;
    const snap = calculateBrandServing({
      brand,
      quantity: brand.servingGrams,
      unit: "g",
    });

    const item: MealLogItem = {
      id: `item_${Date.now()}`,
      sourceType: "brand",
      sourceId: brand.id,
      name: brand.productName,
      unit: "g",
      confirmedQty: brand.servingGrams,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: true,
      nutrientsSnapshot: snap,
    };

    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: todayKey,
      loggedAt: new Date().toISOString(),
      mealSlot,
      items: [item],
      totalNutrients: snap,
    };

    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
      mealLogs: [meal, ...prev.mealLogs],
    }));

    resetCustomFoodInputs();
    setFoodComposerMode("none");
    showNotice(`+${Math.round(snap.calories)} kcal`);
  }

  function handleSaveCustomFoodToKitchenOnly() {
    const brand = createCustomBrandRecord();
    if (!brand) return;
    commitState((prev) => ({
      ...prev,
      brands: [brand, ...prev.brands],
    }));
    resetCustomFoodInputs();
    showNotice(`Saved ${brand.productName}`);
  }

  function handleAddKitchenBowl() {
    const vol = Math.round(Number.parseFloat(newBowlMl));
    if (!newBowlName.trim() || !Number.isFinite(vol) || vol < 25) return;
    const utensil: HouseholdUtensil = {
      id: `ut_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      name: newBowlName.trim(),
      utensilType: newBowlType,
      volumeMl: vol,
      defaultFillPct: newBowlType === "shaker" ? 0.75 : 0.85,
      calibrationMode: "water_measured",
      visualSummary: `${vol}ml ${newBowlType}`,
      createdAt: new Date().toISOString(),
    };
    commitState((prev) => ({
      ...prev,
      utensils: [utensil, ...prev.utensils],
    }));
    setNewBowlName("");
    setNewBowlMl("400");
    showNotice(`Added ${utensil.name}`);
  }

  function handleScaleMeal(mealId: string, factor: number) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) =>
          rescaleMealItem(it, it.confirmedQty * factor, prev.brands)
        );
        return {
          ...m,
          items: nextItems,
          totalNutrients: aggregateMealNutrients(nextItems),
        };
      }),
    }));
  }

  function handleDeleteMeal(mealId: string) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.filter((m) => m.id !== mealId),
    }));
  }

  // Combined search across saved custom/staple brands + 42 USDA reference foods
  const matchedBrands = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return appState.brands.slice(0, 5);
    return appState.brands
      .filter(
        (b) =>
          b.productName.toLowerCase().includes(q) ||
          b.brandName.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [appState.brands, foodQuery]);

  const matchedUsdaFoods = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return FOOD_REFERENCE_DB.slice(0, 12);
    return FOOD_REFERENCE_DB.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q))
    ).slice(0, 14);
  }, [foodQuery]);

  // Active Routine Rows (Recommended vs Synced Hevy Routine)
  const activeHevyRoutine =
    routineMode === "hevy" && appState.hevyRoutines.length > 0
      ? appState.hevyRoutines[
          Math.min(selectedHevyIdx, appState.hevyRoutines.length - 1)
        ]
      : undefined;

  const activeRoutineExercises: EditableExerciseRow[] = useMemo(() => {
    if (routineMode === "hevy" && activeHevyRoutine) {
      return hevyRoutineToRows(activeHevyRoutine);
    }
    return (
      editedRecommendedByOffset[dayOffset] ??
      recommendedRoutine.exercises.map((e) => ({
        templateId: e.templateId,
        title: e.title,
        sets: e.sets,
        repStart: e.repStart,
        repEnd: e.repEnd,
        restSeconds: e.restSeconds,
      }))
    );
  }, [
    routineMode,
    activeHevyRoutine,
    editedRecommendedByOffset,
    dayOffset,
    recommendedRoutine.exercises,
  ]);

  const activeSessionTitle =
    routineMode === "hevy" && activeHevyRoutine
      ? activeHevyRoutine.title.replace(/^\[.*?\]\s*/, "")
      : recommendedRoutine.sessionTitle;

  const activeAdaptationTag =
    routineMode === "hevy" && activeHevyRoutine
      ? "Synced Hevy routine"
      : recommendedRoutine.adaptationTag;

  const activeSourceHevyId =
    routineMode === "hevy" && activeHevyRoutine
      ? activeHevyRoutine.id
      : recommendedRoutine.sourceHevyRoutineId;

  const totalSessionSets = activeRoutineExercises.reduce((sum, e) => sum + e.sets, 0);

  function mutateActiveRoutineExercises(
    fn: (list: EditableExerciseRow[]) => EditableExerciseRow[]
  ) {
    if (routineMode === "hevy" && activeHevyRoutine) {
      const targetId = activeHevyRoutine.id;
      commitState((prev) => ({
        ...prev,
        hevyRoutines: prev.hevyRoutines.map((r) => {
          if (r.id !== targetId) return r;
          const nextRows = fn(hevyRoutineToRows(r));
          return {
            ...r,
            exercises: nextRows.map((row, idx) => ({
              index: idx,
              title: row.title,
              exercise_template_id: row.templateId,
              rest_seconds: row.restSeconds,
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

    setEditedRecommendedByOffset((prev) => ({
      ...prev,
      [dayOffset]: fn(activeRoutineExercises),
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
        i === rowIdx ? { ...it, templateId: pick.id, title: pick.title } : it
      )
    );
    showNotice(`Swapped to ${pick.title}`);
  }

  async function handleSaveRoutineToHevy() {
    if (activeRoutineExercises.length === 0) return;
    setSavingRoutine(true);
    try {
      const estMins =
        recommendedRoutine.estimatedMinutes ||
        appState.phaseConfig.sessionCapMinutes ||
        60;
      const plan: RoutineConversionPlan = {
        sourceRoutineId: activeSourceHevyId,
        title: activeSessionTitle,
        targetPhase: phase,
        estimatedDurationMinutes: estMins,
        exerciseDiffs: activeRoutineExercises.map((e) => ({
          exerciseTemplateId: e.templateId,
          exerciseTitle: e.title,
          primaryMuscle: templatesById[e.templateId]?.primary_muscle_group ?? "other",
          warmupSetsPreserved: 0,
          beforeWorkingSets: e.sets,
          afterWorkingSets: e.sets,
          beforeRepRange: `${e.repStart}-${e.repEnd}`,
          afterRepRange: `${e.repStart}-${e.repEnd}`,
          restSeconds: e.restSeconds,
          coachingNote: "",
          changeReason: activeAdaptationTag,
        })),
        hevyWritePayload: {
          routine: {
            title: activeSessionTitle,
            notes: null,
            exercises: activeRoutineExercises.map((e) => ({
              exercise_template_id: e.templateId,
              superset_id: null,
              rest_seconds: e.restSeconds,
              pinned_notes: [],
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

      if (hevyConnected) {
        const hasValidHevySource = Boolean(
          activeSourceHevyId &&
            !activeSourceHevyId.startsWith("local_") &&
            appState.hevyRoutines.some((r) => r.id === activeSourceHevyId)
        );
        const mode = hasValidHevySource ? "update_in_place" : "create_folder";
        const reason = hasValidHevySource
          ? phase === "lean_bulk"
            ? "bulk_conversion"
            : "cut_conversion"
          : "ai_new_split";

        const res = await fetch("/api/hevy/routines/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            folderTitle: `CutBulk · ${phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Plan"}`,
            reason,
            plans: [plan],
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          syncedRoutines?: HevyRoutine[];
          createdSnapshots?: RoutineSnapshotRecord[];
        };
        if (!res.ok || !json.ok) {
          showNotice(json.error || "Hevy sync failed");
          return;
        }
        commitState((prev) => ({
          ...prev,
          hevyRoutines:
            mode === "update_in_place" && json.syncedRoutines?.length
              ? prev.hevyRoutines.map(
                  (r) => json.syncedRoutines!.find((sr) => sr.id === r.id) ?? r
                )
              : [...(json.syncedRoutines ?? []), ...prev.hevyRoutines],
          routineSnapshots: [
            ...(json.createdSnapshots ?? []),
            ...prev.routineSnapshots,
          ],
        }));
        showNotice("Synced routine to Hevy");
        return;
      }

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
          pinned_notes: [],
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
      setRoutineMode("hevy");
      setSelectedHevyIdx(0);
      showNotice("Saved routine");
    } finally {
      setSavingRoutine(false);
    }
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

  // Subtle Header Goal Pill Text
  const headerGoalText = useMemo(() => {
    const currentKg =
      appState.scaleEntries.length > 0
        ? appState.scaleEntries[appState.scaleEntries.length - 1].weightKg
        : (appState.phaseConfig.startWeightKg ?? appState.profile.baselineWeightKg ?? 80);
    const goalKg = appState.phaseConfig.goalWeightKg ?? currentKg;
    const months = Math.max(
      1,
      Math.round((appState.phaseConfig.targetDurationWeeks ?? 26) / 4.33)
    );
    const curVal = displayWeightNumber(currentKg, unit);
    const goalVal = displayWeightNumber(goalKg, unit);
    if (Math.abs(goalKg - currentKg) < 0.25) {
      return `${curVal} ${unit} · Maintain`;
    }
    return `${curVal} → ${goalVal} ${unit} · ${months}m`;
  }, [appState.scaleEntries, appState.phaseConfig, appState.profile.baselineWeightKg, unit]);

  const needsOnboarding = hydrated && !appState.phaseConfig.onboardingCompleted;

  function renderGoalOnboardingCard(isModal: boolean) {
    return (
      <section className={isModal ? "" : "cb-card"} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="cb-row-between">
          <div>
            <h2 className="cb-section-title" style={{ fontSize: "1rem" }}>
              Set Your Goal
            </h2>
            <div className="cb-muted">1 plan for daily fuel & muscle retention</div>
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

        {/* 3 Quick Goal Presets */}
        <div className="cb-preset-list">
          {GOAL_PRESETS.map((p) => (
            <button
              key={p.phase}
              type="button"
              className="cb-preset-card"
              data-active={goalPreset === p.phase}
              onClick={() => handleApplyGoalPreset(p)}
            >
              <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>{p.title}</span>
              <span className="cb-muted">{p.subtitle}</span>
            </button>
          ))}
        </div>

        {/* Weight & Timeline Row */}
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

        {/* Compact BMR Row (Age, Height cm, Sex) */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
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
          <label className="cb-field-label">
            <span>Height (cm)</span>
            <input
              type="number"
              min={120}
              max={230}
              className="cb-input"
              value={goalHeightInput}
              onChange={(e) => setGoalHeightInput(e.target.value)}
            />
          </label>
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

        {/* Live 1-Line Summary Preview */}
        <div
          style={{
            padding: "8px 10px",
            borderRadius: 8,
            background: "var(--bg-subtle)",
            border: "1px solid var(--border-line)",
            fontSize: "0.78rem",
            fontWeight: 600,
          }}
        >
          BMR ~{onboardingPreview.bmrKcal.toLocaleString()} kcal · Daily target ~
          {onboardingPreview.dailyTargetKcal.toLocaleString()} kcal (
          {formatWeeklyRate(onboardingPreview.rate.weeklyDeltaKg, unit)})
        </div>

        <button type="button" className="cb-cta-block" onClick={handleCommitGoalPlan}>
          Start Plan
        </button>

        <div className="cb-row-between" style={{ fontSize: "0.78rem" }}>
          <span className="cb-muted">
            {hevyConnected
              ? `Hevy @${appState.profile.hevyUsername || "connected"}`
              : "Pull workouts, routines & weight"}
          </span>
          {hevyConnected ? (
            <button
              type="button"
              className="cb-action-btn"
              disabled={hevySyncing}
              onClick={() => void handleHevySync()}
            >
              <IconSync size={13} />
              <span>{hevySyncing ? "Syncing..." : "Sync Hevy"}</span>
            </button>
          ) : (
            <a href="/api/hevy/oauth/start" className="cb-action-btn" data-hevy="true">
              Connect Hevy
            </a>
          )}
        </div>
      </section>
    );
  }

  // Wait silently for 3ms IndexedDB check to avoid onboarding flash
  if (!hydrated) {
    return (
      <div className="cb-app">
        <header className="cb-header">
          <div className="cb-brand">
            <span className="cb-mark">CB</span>
            <span>CutBulk</span>
          </div>
        </header>
      </div>
    );
  }

  // First-Run Goal Onboarding View
  if (needsOnboarding) {
    return (
      <div className="cb-app">
        {toast && <div className="cb-toast">{toast}</div>}
        <header className="cb-header">
          <div className="cb-brand">
            <span className="cb-mark">CB</span>
            <span>CutBulk</span>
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

  return (
    <div className="cb-app">
      {toast && <div className="cb-toast">{toast}</div>}

      {/* Minimal Top Header: [CB] CutBulk + Goal Pill | Single Settings Gear */}
      <header className="cb-header">
        <div className="cb-brand-group">
          <div className="cb-brand">
            <span className="cb-mark">CB</span>
            <span>CutBulk</span>
          </div>
          <button
            type="button"
            className="cb-goal-pill"
            title="Edit goal"
            onClick={() => {
              syncGoalFormFromState(appState);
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
            style={{ position: "relative" }}
            aria-label="Settings"
            onClick={() => {
              syncGoalFormFromState(appState);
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

      {/* ===================================================================== */}
      {/* TAB 1: TODAY (Coach Strip, Energy Balance, Meals + Bowls, Activity)   */}
      {/* ===================================================================== */}
      {activeTab === "today" && (
        <>
          {/* Coach Status Strip */}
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
              <div className="cb-muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {coachInsight.detail}
              </div>
            </div>
            {coachInsight.badge && (
              <span className="cb-badge-rect">{coachInsight.badge}</span>
            )}
          </div>

          {/* Energy Balance Card */}
          <section className="cb-card">
            <div className="cb-row-between">
              <div>
                <div className="cb-muted">Intake Today</div>
                <div style={{ fontSize: "1.6rem", fontWeight: 700, letterSpacing: "-0.02em" }}>
                  {consumedKcal.toLocaleString()}{" "}
                  <span style={{ fontSize: "0.92rem", fontWeight: 500, color: "var(--text-muted)" }}>
                    / {targetKcal.toLocaleString()} kcal
                  </span>
                </div>
              </div>
              <span className="cb-badge-rect" data-over={remainingKcal < 0}>
                {remainingKcal >= 0
                  ? `${remainingKcal.toLocaleString()} left`
                  : `${Math.abs(remainingKcal).toLocaleString()} over`}
              </span>
            </div>

            {/* Compact 1-Line Burn Breakdown */}
            <div className="cb-burn-strip">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 600 }}>
                <IconFlame size={13} />
                <span>Burned {Math.round(ledger.totalBurnedTodayKcal).toLocaleString()} kcal</span>
              </span>
              <span className="cb-muted">
                Base {Math.round(ledger.restingDailyBurnKcal)} · Hevy{" "}
                {Math.round(ledger.hevyLiftBurnKcal)} · Activity{" "}
                {Math.round(ledger.extraActivityBurnKcal)}
              </span>
            </div>

            {/* 3 Slim Macro Tiles */}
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

          {/* Meals Card (Photo, USDA + Custom Foods, & Kitchen Bowl Selector) */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 10 }}>
              <h2 className="cb-section-title">Meals</h2>

              <div style={{ display: "inline-flex", gap: 6 }}>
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
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => photoInputRef.current?.click()}
                >
                  <IconCamera size={14} />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() =>
                    setFoodComposerMode((m) => (m === "search" ? "none" : "search"))
                  }
                >
                  <IconPlus size={13} />
                  <span>Food</span>
                </button>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() =>
                    setFoodComposerMode((m) => (m === "custom" ? "none" : "custom"))
                  }
                >
                  <IconPlus size={13} />
                  <span>Custom</span>
                </button>
              </div>
            </div>

            {/* [+ Food] Search: Searches BOTH saved custom foods (brands) & 42 USDA items */}
            {foodComposerMode === "search" && (
              <div className="cb-subpanel">
                <div style={{ display: "flex", gap: 6 }}>
                  <div style={{ position: "relative", flex: 1 }}>
                    <input
                      type="text"
                      className="cb-input"
                      placeholder="Search USDA & custom foods (chicken, oats, yogurt...)"
                      value={foodQuery}
                      onChange={(e) => setFoodQuery(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="cb-action-btn"
                    title="Manage bowls & custom foods"
                    onClick={() => {
                      setSettingsTab("kitchen");
                      setShowSettings(true);
                    }}
                  >
                    <IconBowl size={14} />
                  </button>
                </div>

                <div
                  style={{
                    maxHeight: 200,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {matchedBrands.map((b) => {
                    const kcal = Math.round(
                      (b.nutrientsPer100g.calories * b.servingGrams) / 100
                    );
                    return (
                      <button
                        key={b.id}
                        type="button"
                        className="cb-action-btn"
                        style={{ justifyContent: "space-between" }}
                        onClick={() => handlePickBrandFood(b)}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {b.productName}
                        </span>
                        <span className="cb-muted">
                          {Math.round(b.servingGrams)}g · {kcal} kcal
                        </span>
                      </button>
                    );
                  })}

                  {matchedUsdaFoods.map((f) => {
                    const g =
                      f.unitWeightsG.serving ?? Object.values(f.unitWeightsG)[0] ?? 100;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className="cb-action-btn"
                        style={{ justifyContent: "space-between" }}
                        onClick={() => handlePickReferenceFood(f.id)}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {f.name}
                        </span>
                        <span className="cb-muted">
                          {Math.round(g)}g · {Math.round((f.nutrientsPer100g.calories * g) / 100)} kcal
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* [+ Custom] Quick Custom Food & Meal Logger */}
            {foodComposerMode === "custom" && (
              <div className="cb-subpanel">
                <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 6 }}>
                  <input
                    type="text"
                    className="cb-input"
                    placeholder="Food / meal name"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    placeholder="Serving (g)"
                    value={customServingG}
                    onChange={(e) => setCustomServingG(e.target.value)}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
                  <input
                    type="number"
                    className="cb-input"
                    placeholder="kcal"
                    value={customKcal}
                    onChange={(e) => setCustomKcal(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    placeholder="P (g)"
                    value={customProtein}
                    onChange={(e) => setCustomProtein(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    placeholder="C (g)"
                    value={customCarbs}
                    onChange={(e) => setCustomCarbs(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    placeholder="F (g)"
                    value={customFat}
                    onChange={(e) => setCustomFat(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="cb-cta-block"
                  onClick={handleSaveCustomFoodAndLog}
                >
                  Save & Log Meal
                </button>
              </div>
            )}

            {/* Draft Composer (Photo & Food Selection + Kitchen Bowl Portion Selector) */}
            {foodComposerMode === "draft" && (
              <div className="cb-subpanel">
                <div className="cb-row-between">
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {draftPhotoUrl && (
                      <div className="cb-glyph-box">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={draftPhotoUrl} alt="Dish preview" />
                      </div>
                    )}
                    <select
                      className="cb-select"
                      style={{ width: "auto" }}
                      value={mealSlot}
                      onChange={(e) => setMealSlot(e.target.value as MealSlot)}
                    >
                      <option value="breakfast">Breakfast</option>
                      <option value="lunch">Lunch</option>
                      <option value="dinner">Dinner</option>
                      <option value="snack">Snack</option>
                      <option value="pre_workout">Pre-Lift</option>
                      <option value="post_workout">Post-Lift</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => {
                      setSettingsTab("kitchen");
                      setShowSettings(true);
                    }}
                  >
                    <IconBowl size={13} />
                    <span>Bowls</span>
                  </button>
                </div>

                {analyzingPhoto ? (
                  <div className="cb-muted">Analyzing dish...</div>
                ) : (
                  draftItems.map((it, idx) => (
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
                        <div style={{ fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {it.name}
                        </div>
                        <div className="cb-muted">
                          {Math.round(it.nutrientsSnapshot.calories)} kcal ·{" "}
                          {Math.round(it.nutrientsSnapshot.proteinG)}g P
                        </div>
                      </div>

                      {/* Portion / Kitchen Bowl Selector + Grams Input + Step Buttons */}
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <select
                          className="cb-select"
                          style={{ flex: 1 }}
                          aria-label="Portion or kitchen bowl"
                          value={it.utensilId ?? "__g__"}
                          onChange={(e) =>
                            handleSelectBowlForDraftItem(idx, e.target.value)
                          }
                        >
                          <option value="__g__">Grams (g)</option>
                          {it.sourceType === "brand" && (
                            <option value="__serving__">1 serving</option>
                          )}
                          {appState.utensils.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name} ({u.volumeMl}ml)
                            </option>
                          ))}
                        </select>

                        <input
                          type="number"
                          className="cb-input"
                          style={{ width: 74 }}
                          aria-label="Quantity"
                          value={it.confirmedQty}
                          onChange={(e) => {
                            const v = Number.parseFloat(e.target.value);
                            if (!Number.isFinite(v) || v <= 0) return;
                            setDraftItems((list) =>
                              list.map((row, i) =>
                                i === idx
                                  ? rescaleMealItem(row, v, appState.brands)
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
                                        appState.brands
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
                                        appState.brands
                                      )
                                    : row
                                )
                              )
                            }
                          >
                            +
                          </button>
                          {draftItems.length > 1 && (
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
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}

                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="cb-cta-block"
                    style={{ flex: 1 }}
                    disabled={analyzingPhoto || draftItems.length === 0}
                    onClick={handleSaveDraftMeal}
                  >
                    Log Meal
                  </button>
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => {
                      setDraftItems([]);
                      setDraftPhotoUrl(undefined);
                      setFoodComposerMode("none");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Today's Logged Meals List */}
            {todayMeals.length === 0 ? (
              <div className="cb-muted" style={{ padding: "2px 0" }}>
                No meals logged today.
              </div>
            ) : (
              <div className="cb-list">
                {todayMeals.map((meal) => (
                  <div key={meal.id} className="cb-list-row">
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
                        aria-label="Delete meal"
                        onClick={() => handleDeleteMeal(meal.id)}
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Extra Activity / Cardio & Synced Hevy Lift Burn Card */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 8 }}>
              <h2 className="cb-section-title">Activity</h2>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setShowActivityComposer((v) => !v)}
              >
                <IconPlus size={13} />
                <span>Log</span>
              </button>
            </div>

            {showActivityComposer && (
              <div className="cb-subpanel">
                {/* Activity Type Icon Chips */}
                <div className="cb-tag-row">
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

                {/* Intensity Chips */}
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

                {/* Minutes, Optional km & Live Est. Burn (kcal) */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: ACTIVITY_OPTIONS.find((o) => o.type === actType)
                      ?.hasDistance
                      ? "1fr 1fr 1fr"
                      : "1fr 1fr",
                    gap: 6,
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

                <button
                  type="button"
                  className="cb-cta-block"
                  onClick={handleAddExtraActivity}
                >
                  Add
                </button>
              </div>
            )}

            {todayHevyWorkouts.length === 0 && todayExtraActivities.length === 0 ? (
              <div className="cb-muted" style={{ padding: "2px 0" }}>
                No extra cardio or Hevy lifts today.
              </div>
            ) : (
              <div className="cb-list">
                {/* Synced Hevy Workouts for Today (Read-only) */}
                {todayHevyWorkouts.map((w) => {
                  const durMin = Math.max(
                    1,
                    Math.round(
                      (Date.parse(w.end_time) - Date.parse(w.start_time)) / 60000
                    ) || 45
                  );
                  const perWorkoutKcal = Math.round(
                    ledger.hevyLiftBurnKcal / Math.max(1, todayHevyWorkouts.length)
                  );
                  return (
                    <div key={w.id} className="cb-list-row">
                      <div className="cb-glyph-box">
                        <EquipmentGlyph kind="barbell" size={16} />
                      </div>
                      <div className="cb-row-main">
                        <div className="cb-row-title">{w.title}</div>
                        <div className="cb-row-meta">
                          <span>
                            Hevy · {durMin}m · {perWorkoutKcal} kcal
                          </span>
                        </div>
                      </div>
                      <span className="cb-badge-rect">Synced</span>
                    </div>
                  );
                })}

                {/* Logged Extra Cardio / Activities */}
                {todayExtraActivities.map((act) => (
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
                    <div className="cb-row-actions">
                      <button
                        type="button"
                        className="cb-step-btn"
                        aria-label="Delete activity"
                        onClick={() => handleDeleteExtraActivity(act.id)}
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: ROUTINE (Suggested from Hevy History & Daily Calorie Intake)   */}
      {/* ===================================================================== */}
      {activeTab === "routine" && (
        <>
          {/* Day Selector Chips: Today, Day 2, Day 3, Day 4 + Hevy (N) */}
          <div className="cb-tag-row">
            {(
              [
                [0, "Today"],
                [1, "Day 2"],
                [2, "Day 3"],
                [3, "Day 4"],
              ] as const
            ).map(([offset, label]) => (
              <button
                key={offset}
                type="button"
                className="cb-tag"
                data-active={routineMode === "recommended" && dayOffset === offset}
                onClick={() => {
                  setRoutineMode("recommended");
                  setDayOffset(offset);
                }}
              >
                {label}
              </button>
            ))}

            {appState.hevyRoutines.length > 0 && (
              <button
                type="button"
                className="cb-tag"
                data-active={routineMode === "hevy"}
                onClick={() => {
                  setRoutineMode("hevy");
                  setSelectedHevyIdx(0);
                }}
              >
                Hevy ({appState.hevyRoutines.length})
              </button>
            )}
          </div>

          <section className="cb-card">
            {routineMode === "hevy" && appState.hevyRoutines.length > 1 && (
              <div className="cb-tag-row" style={{ marginBottom: 10 }}>
                {appState.hevyRoutines.map((r, idx) => (
                  <button
                    key={r.id}
                    type="button"
                    className="cb-tag"
                    data-active={idx === selectedHevyIdx}
                    onClick={() => setSelectedHevyIdx(idx)}
                  >
                    {r.title.replace(/^\[.*?\]\s*/, "")}
                  </button>
                ))}
              </div>
            )}

            <div className="cb-row-between" style={{ marginBottom: 8 }}>
              <div style={{ minWidth: 0 }}>
                <h2 className="cb-section-title">{activeSessionTitle}</h2>
                <div className="cb-muted">
                  {activeAdaptationTag} · {totalSessionSets} sets
                </div>
              </div>

              <div style={{ display: "inline-flex", gap: 6, flexShrink: 0 }}>
                {routineMode === "recommended" &&
                  editedRecommendedByOffset[dayOffset] && (
                    <button
                      type="button"
                      className="cb-action-btn"
                      onClick={() =>
                        setEditedRecommendedByOffset((prev) => {
                          const copy = { ...prev };
                          delete copy[dayOffset];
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
                        setShowAddExercise(false);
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

            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="cb-cta-block"
                disabled={savingRoutine || activeRoutineExercises.length === 0}
                onClick={() => void handleSaveRoutineToHevy()}
              >
                {savingRoutine
                  ? "Saving..."
                  : hevyConnected
                    ? "Sync Routine to Hevy"
                    : "Save Routine"}
              </button>
            </div>
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* RE-OPENABLE GOAL ONBOARDING PRESETS MODAL                             */}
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
      {/* SETTINGS MODAL (Single Top-Right Gear — Goal | Kitchen | Hevy)        */}
      {/* ===================================================================== */}
      {showSettings && (
        <div className="cb-modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Settings</h3>
              <button
                type="button"
                className="cb-icon-btn"
                aria-label="Close settings"
                onClick={() => setShowSettings(false)}
              >
                ✕
              </button>
            </div>

            {/* 3-Way Modal Tabs: Goal | Kitchen | Hevy */}
            <div className="cb-seg-tabs" role="tablist">
              {(
                [
                  ["goal", "Goal"],
                  ["kitchen", "Kitchen"],
                  ["hevy", "Hevy"],
                ] as const
              ).map(([tId, label]) => (
                <button
                  key={tId}
                  type="button"
                  className="cb-seg-btn"
                  data-active={settingsTab === tId}
                  onClick={() => setSettingsTab(tId)}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* SETTINGS TAB 1: GOAL */}
            {settingsTab === "goal" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div className="cb-row-between">
                  <span className="cb-muted">
                    Ongoing weight syncs automatically from Hevy.
                  </span>
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => {
                      setShowSettings(false);
                      setShowOnboardingModal(true);
                    }}
                  >
                    Presets
                  </button>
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

                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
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
                  <label className="cb-field-label">
                    <span>Height (cm)</span>
                    <input
                      type="number"
                      min={120}
                      max={230}
                      className="cb-input"
                      value={goalHeightInput}
                      onChange={(e) => setGoalHeightInput(e.target.value)}
                    />
                  </label>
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
                  onClick={handleCommitGoalPlan}
                >
                  Save Goal
                </button>
              </div>
            )}

            {/* SETTINGS TAB 2: KITCHEN (My Bowls & Containers + Custom Foods) */}
            {settingsTab === "kitchen" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {/* My Bowls & Containers */}
                <div>
                  <div style={{ fontSize: "0.83rem", fontWeight: 700, marginBottom: 6 }}>
                    My Bowls & Containers
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 0.8fr", gap: 6, marginBottom: 6 }}>
                    <input
                      type="text"
                      className="cb-input"
                      placeholder="Cereal Bowl"
                      value={newBowlName}
                      onChange={(e) => setNewBowlName(e.target.value)}
                    />
                    <select
                      className="cb-select"
                      value={newBowlType}
                      onChange={(e) => setNewBowlType(e.target.value as UtensilType)}
                    >
                      <option value="bowl">Bowl</option>
                      <option value="plate">Plate</option>
                      <option value="shaker">Shaker</option>
                      <option value="meal_prep_box">Box</option>
                    </select>
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="ml"
                      value={newBowlMl}
                      onChange={(e) => setNewBowlMl(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="cb-action-btn"
                    style={{ width: "100%", marginBottom: 6 }}
                    onClick={handleAddKitchenBowl}
                  >
                    <IconPlus size={13} />
                    <span>Add Bowl</span>
                  </button>

                  <div className="cb-list" style={{ maxHeight: 145, overflowY: "auto" }}>
                    {appState.utensils.map((u) => (
                      <div key={u.id} className="cb-list-row" style={{ padding: "6px 0" }}>
                        <IconBowl size={15} />
                        <div className="cb-row-main">
                          <div className="cb-row-title" style={{ fontSize: "0.81rem" }}>
                            {u.name}
                          </div>
                        </div>
                        <span className="cb-muted">{u.volumeMl} ml</span>
                        <button
                          type="button"
                          className="cb-step-btn"
                          aria-label="Delete bowl"
                          onClick={() =>
                            commitState((prev) => ({
                              ...prev,
                              utensils: prev.utensils.filter((x) => x.id !== u.id),
                            }))
                          }
                        >
                          <IconTrash size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Custom Foods */}
                <div style={{ borderTop: "1px solid var(--border-line)", paddingTop: 10 }}>
                  <div style={{ fontSize: "0.83rem", fontWeight: 700, marginBottom: 6 }}>
                    Custom Foods
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 6, marginBottom: 6 }}>
                    <input
                      type="text"
                      className="cb-input"
                      placeholder="Food name"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="Serving g"
                      value={customServingG}
                      onChange={(e) => setCustomServingG(e.target.value)}
                    />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginBottom: 6 }}>
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="kcal"
                      value={customKcal}
                      onChange={(e) => setCustomKcal(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="P"
                      value={customProtein}
                      onChange={(e) => setCustomProtein(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="C"
                      value={customCarbs}
                      onChange={(e) => setCustomCarbs(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      placeholder="F"
                      value={customFat}
                      onChange={(e) => setCustomFat(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="cb-action-btn"
                    style={{ width: "100%", marginBottom: 6 }}
                    onClick={handleSaveCustomFoodToKitchenOnly}
                  >
                    <IconPlus size={13} />
                    <span>Add Custom Food</span>
                  </button>

                  <div className="cb-list" style={{ maxHeight: 145, overflowY: "auto" }}>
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
                            aria-label="Delete custom food"
                            onClick={() =>
                              commitState((prev) => ({
                                ...prev,
                                brands: prev.brands.filter((x) => x.id !== b.id),
                              }))
                            }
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
                <div className="cb-row-between">
                  <div>
                    <div style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                      {hevyConnected
                        ? `@${appState.profile.hevyUsername || "hevy"}`
                        : "Hevy Sync"}
                    </div>
                    <div className="cb-muted">
                      {hevyConnected
                        ? `${appState.hevyWorkouts.length} lifts · ${appState.scaleEntries.length} weigh-ins`
                        : "Sync workouts, routines & body weight"}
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
                    {appState.routineSnapshots.slice(0, 4).map((snap) => (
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

                <div
                  className="cb-row-between"
                  style={{
                    borderTop: "1px solid var(--border-line)",
                    paddingTop: 12,
                    fontSize: "0.76rem",
                  }}
                >
                  <div style={{ display: "inline-flex", gap: 12 }}>
                    <Link href="/privacy" style={{ color: "var(--text-muted)" }}>
                      Privacy
                    </Link>
                    <Link href="/terms" style={{ color: "var(--text-muted)" }}>
                      Terms
                    </Link>
                  </div>
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => {
                      const fresh = createCleanAppState({ todayDateKey: todayKey });
                      setAppState(fresh);
                      syncGoalFormFromState(fresh);
                      void localStore.saveState(fresh);
                      setShowSettings(false);
                      showNotice("Reset local data");
                    }}
                  >
                    Reset Local Data
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating 2-Tab Bottom Dock (Today | Routine) */}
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
          data-active={activeTab === "routine"}
          onClick={() => setActiveTab("routine")}
        >
          <IconPlan size={15} />
          <span>Routine</span>
        </button>
      </nav>
    </div>
  );
}

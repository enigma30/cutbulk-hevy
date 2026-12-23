"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  analyzeMealOfflineSmart,
  analyzeMealWithGemini,
  analyzeMealWithOpenAI,
  compileDeterministicSplit,
} from "@cutbulk/ai-vision";
import { updateHabitsFromMeal } from "@cutbulk/habit-engine";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  CURATED_HEVY_TEMPLATES_BY_ID,
} from "@cutbulk/hevy-client/catalog";
import {
  aggregateDailyNutrients,
  aggregateMealNutrients,
  buildLifterQuickCombos,
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
  getPantryPackBundle,
  solveMacroGapFromPantry,
} from "@cutbulk/nutrition-engine";
import {
  analyzeCompoundExerciseHistory,
  analyzeHevyWorkoutEnergy,
  analyzeWorkoutNotesAgainst36hNutrients,
  applyCutShieldTrimToRoutine,
  applyExerciseSwapToRoutine,
  auditWeeklyMuscleVolume,
  classifyHevyWorkoutDemand,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
  computeEwmaWeightSeries,
  convertRoutinesForPhase,
  createSampleDemoState,
  evaluatePhaseHealth,
  forecastMuscleRetentionAndSwaps,
  SAMPLE_DEMO_REFERENCE_DATE_KEY,
  type NextSessionExerciseSwap,
  type SampleDemoScenario,
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
  formatWeight,
  kgToLbs,
  lbsToKg,
  round1,
  round2,
  scaleNutrients,
  toLocalDateKey,
  ZERO_NUTRIENTS,
  type CutBulkAppState,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyRoutine,
  type HevyWorkout,
  type HouseholdBrand,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type PantryPackId,
  type PhaseType,
  type RoutineConversionPlan,
  type RoutineSnapshotRecord,
} from "@cutbulk/shared";
import { createBrowserCutBulkStore } from "@cutbulk/storage";
import { ScaleTdeeChart } from "./ScaleTdeeChart";

type MainTab = "phase_hub" | "routine_ai" | "fuel_log" | "pantry_sync";
type RoutineSubMode = "convert" | "edit_direct" | "architect" | "snapshots";
type ClientAiMode = "server_shield" | "offline_zero" | "byok_gemini" | "byok_openai";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

async function compressMealImageInBrowser(file: File, maxDim = 920): Promise<string> {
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
  return canvas.toDataURL("image/jpeg", 0.78);
}

function rescaleMealItemQuantity(item: MealLogItem, nextQty: number): MealLogItem {
  const safeQty = Math.max(0.1, round2(nextQty));
  if (item.sourceType === "reference") {
    const ref = findFoodReferenceById(item.sourceId);
    if (ref) {
      return {
        ...item,
        confirmedQty: safeQty,
        userEdited: true,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: ref,
          quantity: safeQty,
          unit: item.unit,
        }),
      };
    }
  }
  const factor = item.confirmedQty > 0 ? safeQty / item.confirmedQty : 1;
  return {
    ...item,
    confirmedQty: safeQty,
    userEdited: true,
    nutrientsSnapshot: scaleNutrients(item.nutrientsSnapshot, factor),
  };
}

const PRIORITY_MUSCLE_CHOICES: Array<{ id: HevyMuscleGroup; label: string }> = [
  { id: "chest", label: "Chest" },
  { id: "upper_back", label: "Upper Back" },
  { id: "lats", label: "Lats" },
  { id: "shoulders", label: "Shoulders" },
  { id: "quadriceps", label: "Quads" },
  { id: "hamstrings", label: "Hamstrings" },
  { id: "glutes", label: "Glutes" },
  { id: "biceps", label: "Biceps" },
  { id: "triceps", label: "Triceps" },
];

export default function CutBulkApp() {
  const localStore = useMemo(() => createBrowserCutBulkStore(), []);
  const initialDemo = useMemo(() => createSampleDemoState("baseline_cut"), []);

  const [isDemoMode, setIsDemoMode] = useState<boolean>(true);
  const [demoScenario, setDemoScenario] = useState<SampleDemoScenario>("baseline_cut");
  const [appState, setAppState] = useState<CutBulkAppState>(() => initialDemo);
  const [exerciseHistoryById, setExerciseHistoryById] = useState<
    Record<string, HevyExerciseHistoryEntry[]>
  >(() => initialDemo.demoExerciseHistory);
  const [exerciseCatalog, setExerciseCatalog] = useState<HevyExerciseTemplate[]>(
    CURATED_HEVY_EXERCISE_CATALOG
  );

  const [activeTab, setActiveTab] = useState<MainTab>("phase_hub");
  const [routineSubMode, setRoutineSubMode] = useState<RoutineSubMode>("convert");
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [hevyConnected, setHevyConnected] = useState<boolean>(false);
  const [hevySyncing, setHevySyncing] = useState<boolean>(false);
  const [devApiKey, setDevApiKey] = useState<string>("");
  const [toast, setToast] = useState<{ text: string; tone?: "info" | "warn" | "ok" } | null>(
    null
  );

  // Weigh-in CRUD state
  const [weightDateVal, setWeightDateVal] = useState<string>(SAMPLE_DEMO_REFERENCE_DATE_KEY);
  const [weightInputVal, setWeightInputVal] = useState<string>("");
  const [weightFatPctVal, setWeightFatPctVal] = useState<string>("");
  const [showWeighInHistory, setShowWeighInHistory] = useState<boolean>(false);
  const [editingScaleDate, setEditingScaleDate] = useState<string | null>(null);
  const [editingScaleWeight, setEditingScaleWeight] = useState<string>("");

  // Workout CRUD state
  const [showAddWorkoutForm, setShowAddWorkoutForm] = useState<boolean>(false);
  const [newWorkoutTitle, setNewWorkoutTitle] = useState<string>("Upper Strength Session");
  const [newWorkoutTemplateId, setNewWorkoutTemplateId] = useState<string>("79D0BB3A");
  const [newWorkoutSets, setNewWorkoutSets] = useState<string>("3");
  const [newWorkoutWeight, setNewWorkoutWeight] = useState<string>("90");
  const [newWorkoutReps, setNewWorkoutReps] = useState<string>("7");
  const [newWorkoutDurationMin, setNewWorkoutDurationMin] = useState<string>("50");
  const [newWorkoutNotes, setNewWorkoutNotes] = useState<string>("");
  const [editingWorkoutId, setEditingWorkoutId] = useState<string | null>(null);
  const [editingWorkoutTitle, setEditingWorkoutTitle] = useState<string>("");
  const [editingWorkoutNote, setEditingWorkoutNote] = useState<string>("");

  // Routine AI & Direct Routine Editor state
  const [convertTargetPhase, setConvertTargetPhase] = useState<PhaseType>("cut");
  const [syncRoutineMode, setSyncRoutineMode] = useState<"create_folder" | "update_in_place">(
    "update_in_place"
  );
  const [showPayloadJson, setShowPayloadJson] = useState<boolean>(false);
  const [addExerciseTemplateByRoutine, setAddExerciseTemplateByRoutine] = useState<
    Record<string, string>
  >({});
  const [archPhase, setArchPhase] = useState<PhaseType>("cut");
  const [archDays, setArchDays] = useState<3 | 4 | 5 | 6>(4);
  const [archCapMin, setArchCapMin] = useState<number>(60);
  const [archPriority, setArchPriority] = useState<HevyMuscleGroup[]>(["chest", "upper_back"]);
  const [archPrefNote, setArchPrefNote] = useState<string>("");
  const [generatedPlans, setGeneratedPlans] = useState<RoutineConversionPlan[]>(() =>
    compileDeterministicSplit({
      phaseType: "cut",
      daysPerWeek: 4,
      sessionCapMinutes: 60,
      priorityMuscles: ["chest", "upper_back"],
      verifiedCatalog: CURATED_HEVY_EXERCISE_CATALOG,
    }).plans
  );
  const [generatingSplit, setGeneratingSplit] = useState<boolean>(false);

  // Nutrition Log, Dish Upload & Meal CRUD state
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [mealHintText, setMealHintText] = useState<string>("");
  const [mealPhotoDataUrl, setMealPhotoDataUrl] = useState<string | undefined>(undefined);
  const [mealPhotoFileName, setMealPhotoFileName] = useState<string>("");
  const [draftItems, setDraftItems] = useState<MealLogItem[]>([]);
  const [draftReason, setDraftReason] = useState<string>("");
  const [draftAddRefId, setDraftAddRefId] = useState<string>("usda_chicken_breast_cooked");
  const [draftAddGrams, setDraftAddGrams] = useState<string>("150");
  const [analyzingMeal, setAnalyzingMeal] = useState<boolean>(false);
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [editingMealSlot, setEditingMealSlot] = useState<MealSlot>("lunch");
  const [editingMealItems, setEditingMealItems] = useState<MealLogItem[]>([]);
  const [editingMealNotes, setEditingMealNotes] = useState<string>("");

  // Custom Food / Dish CRUD & Barcode / Label OCR state
  const [aiMode, setAiMode] = useState<ClientAiMode>("server_shield");
  const [byokKey, setByokKey] = useState<string>("");
  const [barcodeInput, setBarcodeInput] = useState<string>("");
  const [customFoodName, setCustomFoodName] = useState<string>("");
  const [customFoodServingG, setCustomFoodServingG] = useState<string>("250");
  const [customFoodKcal, setCustomFoodKcal] = useState<string>("");
  const [customFoodProtein, setCustomFoodProtein] = useState<string>("");
  const [customFoodCarbs, setCustomFoodCarbs] = useState<string>("");
  const [customFoodFat, setCustomFoodFat] = useState<string>("");
  const [editingBrandId, setEditingBrandId] = useState<string | null>(null);
  const [editBrandName, setEditBrandName] = useState<string>("");
  const [editBrandGrams, setEditBrandGrams] = useState<string>("");
  const [editBrandKcal, setEditBrandKcal] = useState<string>("");
  const [editBrandProtein, setEditBrandProtein] = useState<string>("");
  const [editBrandCarbs, setEditBrandCarbs] = useState<string>("");
  const [editBrandFat, setEditBrandFat] = useState<string>("");
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [editRecipeName, setEditRecipeName] = useState<string>("");

  // Share Card Modal & PWA Install Modal
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);
  const [shareWorkoutId, setShareWorkoutId] = useState<string | undefined>(undefined);
  const [shareLoading, setShareLoading] = useState<boolean>(false);
  const [showInstallModal, setShowInstallModal] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(false);

  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (
      tabParam === "phase_hub" ||
      tabParam === "routine_ai" ||
      tabParam === "fuel_log" ||
      tabParam === "pantry_sync"
    ) {
      setActiveTab(tabParam);
    }

    if ("serviceWorker" in window.navigator) {
      window.navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    setIsStandalonePwa(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsStandalonePwa(true);
      setDeferredInstallPrompt(null);
      setShowInstallModal(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const savedByok =
      typeof window !== "undefined"
        ? window.localStorage.getItem(CUTBULK_NAMESPACE.localStorage.byokAi)
        : null;
    if (savedByok) {
      try {
        const parsed = JSON.parse(savedByok) as { mode?: ClientAiMode; key?: string };
        if (parsed.mode) setAiMode(parsed.mode);
        if (parsed.key) setByokKey(parsed.key);
      } catch {
        // Ignore
      }
    }

    (async () => {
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
        setIsDemoMode(false);
        setWeightDateVal(toLocalDateKey(new Date()));

        const localSaved = await localStore.loadState();
        const base =
          json.state ??
          localSaved ??
          createCleanAppState({
            userId: json.session.hevyUserId,
            displayName: json.session.username,
          });

        base.profile.hevyUserId = json.session.hevyUserId;
        base.profile.hevyUsername = json.session.username;
        base.profile.weightUnit = json.session.weightUnit;
        base.profile.isHevyPro = json.session.isPro;
        setAppState(base);

        const params = new URLSearchParams(window.location.search);
        if (params.get("hevy_connected") === "1" || base.hevyRoutines.length === 0) {
          void handleHevySync(base);
        }
      } catch {
        // Stay in Sample Demo Mode
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function updateState(updater: (prev: CutBulkAppState) => CutBulkAppState) {
    setAppState((prev) => {
      const next = updater(prev);
      if (!isDemoMode) {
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
      }
      return next;
    });
  }

  function switchDemoScenario(scenario: SampleDemoScenario) {
    const nextDemo = createSampleDemoState(scenario);
    setIsDemoMode(true);
    setDemoScenario(scenario);
    setAppState(nextDemo);
    setExerciseHistoryById(nextDemo.demoExerciseHistory);
    setConvertTargetPhase(nextDemo.phaseConfig.phaseType);
    setWeightDateVal(SAMPLE_DEMO_REFERENCE_DATE_KEY);
    const labelMap: Record<SampleDemoScenario, string> = {
      baseline_cut: "Loaded Week 4 Cut baseline (strength steady, -0.62% bodyweight/wk).",
      heavy_leg_webhook:
        "Loaded Heavy Leg Session: training-day carb shift applied & 36h cramp/fatigue note analyzed.",
      cut_shield_alert:
        "Loaded Muscle-Loss Drop scenario: Bench & Row strength dropping at -1.08% BW/wk — exercise swaps ready.",
      lean_bulk_unlock:
        "Loaded Lean Bulk scenario (+0.24% BW/wk): recovery supports +1 set on priority muscles.",
    };
    setToast({ text: labelMap[scenario], tone: scenario === "cut_shield_alert" ? "warn" : "ok" });
  }

  async function handleHevySync(overrideBase?: CutBulkAppState) {
    setHevySyncing(true);
    try {
      const res = await fetch("/api/hevy/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devApiKey: devApiKey || undefined }),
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
        setToast({ text: json.error || "Hevy sync failed", tone: "warn" });
        return;
      }

      setIsDemoMode(false);
      setHevyConnected(true);
      if (json.exerciseTemplates?.length) setExerciseCatalog(json.exerciseTemplates);
      if (json.exerciseHistoryById) setExerciseHistoryById(json.exerciseHistoryById);

      const seed = overrideBase ?? (isDemoMode ? createCleanAppState() : appState);
      const mergedScale = new Map(seed.scaleEntries.map((e) => [e.dateKey, e]));
      for (const se of json.scaleEntries ?? []) {
        mergedScale.set(se.dateKey, se);
      }

      const next: CutBulkAppState = {
        ...seed,
        profile: {
          ...seed.profile,
          hevyUserId: json.userInfo?.id ?? seed.profile.hevyUserId,
          hevyUsername: json.userInfo?.username ?? seed.profile.hevyUsername,
          weightUnit: json.userInfo?.weight_unit ?? seed.profile.weightUnit,
          isHevyPro: Boolean(json.userInfo?.is_pro),
        },
        scaleEntries: Array.from(mergedScale.values()),
        hevyWorkouts: json.workouts ?? seed.hevyWorkouts,
        hevyRoutines: json.routines ?? seed.hevyRoutines,
        lastHevySyncAt: json.syncedAt ?? new Date().toISOString(),
      };
      setAppState(next);
      await localStore.saveState(next);
      setToast({
        text: `Synced ${next.hevyWorkouts.length} workouts, ${next.hevyRoutines.length} routines, and ${next.scaleEntries.length} weigh-ins from Hevy.`,
        tone: "ok",
      });
    } catch {
      setToast({ text: "Network error while syncing with Hevy.", tone: "warn" });
    } finally {
      setHevySyncing(false);
    }
  }

  // -------------------------------------------------------------------------
  // Deterministic Physiological Calculations
  // -------------------------------------------------------------------------

  const activeDateKey = useMemo(
    () => (isDemoMode ? SAMPLE_DEMO_REFERENCE_DATE_KEY : toLocalDateKey(new Date())),
    [isDemoMode]
  );

  const templatesById = useMemo(() => {
    const map: Record<string, HevyExerciseTemplate> = { ...CURATED_HEVY_TEMPLATES_BY_ID };
    for (const t of exerciseCatalog) map[t.id] = t;
    return map;
  }, [exerciseCatalog]);

  const ewmaSeries = useMemo(
    () => computeEwmaWeightSeries(appState.scaleEntries),
    [appState.scaleEntries]
  );

  const tdeeEstimate = useMemo(
    () =>
      computeAdaptiveTdee({
        profile: appState.profile,
        phaseConfig: appState.phaseConfig,
        scaleEntries: appState.scaleEntries,
        mealLogs: appState.mealLogs,
        confirmedLowCalorieDateKeys: appState.confirmedLowCalorieDateKeys,
        referenceDateKey: activeDateKey,
      }),
    [
      appState.profile,
      appState.phaseConfig,
      appState.scaleEntries,
      appState.mealLogs,
      appState.confirmedLowCalorieDateKeys,
      activeDateKey,
    ]
  );

  const todayWorkout = useMemo(
    () => appState.hevyWorkouts.find((w) => w.start_time.slice(0, 10) === activeDateKey),
    [appState.hevyWorkouts, activeDateKey]
  );

  const compoundDiagnostics = useMemo(() => {
    return Object.entries(exerciseHistoryById)
      .map(([tplId, entries]) => {
        if (!entries.length) return null;
        const title =
          templatesById[tplId]?.title ??
          appState.hevyRoutines
            .flatMap((r) => r.exercises)
            .find((e) => e.exercise_template_id === tplId)?.title ??
          tplId;
        return analyzeCompoundExerciseHistory({
          exerciseTemplateId: tplId,
          exerciseTitle: title,
          entries,
        });
      })
      .filter((d): d is NonNullable<typeof d> => Boolean(d && d.exposuresAnalyzed > 0));
  }, [exerciseHistoryById, templatesById, appState.hevyRoutines]);

  const phaseDecision = useMemo(
    () =>
      evaluatePhaseHealth({
        phaseConfig: appState.phaseConfig,
        tdee: tdeeEstimate,
        compoundDiagnostics,
        routines: appState.hevyRoutines,
        templatesById,
      }),
    [appState.phaseConfig, tdeeEstimate, compoundDiagnostics, appState.hevyRoutines, templatesById]
  );

  // Trailing 7-day average intake & protein for energy balance and muscle-loss forecast
  const trailing7DayNutrition = useMemo(() => {
    const byDay = new Map<string, { kcal: number; proteinG: number }>();
    for (const m of appState.mealLogs) {
      const cur = byDay.get(m.dateKey) ?? { kcal: 0, proteinG: 0 };
      cur.kcal += m.totalNutrients.calories;
      cur.proteinG += m.totalNutrients.proteinG;
      byDay.set(m.dateKey, cur);
    }
    const recentDays = Array.from(byDay.entries())
      .filter(([dk, v]) => dk <= activeDateKey && v.kcal >= 1000)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 7);
    if (!recentDays.length) {
      return { avgKcal: 0, avgProteinG: 0, daysCount: 0 };
    }
    const sumKcal = recentDays.reduce((s, [, v]) => s + v.kcal, 0);
    const sumProt = recentDays.reduce((s, [, v]) => s + v.proteinG, 0);
    return {
      avgKcal: Math.round(sumKcal / recentDays.length),
      avgProteinG: Math.round(sumProt / recentDays.length),
      daysCount: recentDays.length,
    };
  }, [appState.mealLogs, activeDateKey]);

  const muscleForecast = useMemo(
    () =>
      forecastMuscleRetentionAndSwaps({
        phaseConfig: appState.phaseConfig,
        tdee: tdeeEstimate,
        compoundDiagnostics,
        exerciseHistoryById,
        routines: appState.hevyRoutines,
        avgDailyProteinG7d: trailing7DayNutrition.avgProteinG || 165,
        templatesById,
      }),
    [
      appState.phaseConfig,
      tdeeEstimate,
      compoundDiagnostics,
      exerciseHistoryById,
      appState.hevyRoutines,
      trailing7DayNutrition.avgProteinG,
      templatesById,
    ]
  );

  const dailyFuel = useMemo(
    () =>
      computeDailyFuelTarget({
        dateKey: activeDateKey,
        profile: appState.profile,
        phaseConfig: appState.phaseConfig,
        tdee: tdeeEstimate,
        todayWorkout,
        templatesById,
      }),
    [activeDateKey, appState.profile, appState.phaseConfig, tdeeEstimate, todayWorkout, templatesById]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === activeDateKey),
    [appState.mealLogs, activeDateKey]
  );

  const todayConsumed = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  const remainingKcal = Math.max(0, Math.round(dailyFuel.netTargetKcal - todayConsumed.calories));
  const remainingProteinG = Math.max(
    0,
    Math.round(dailyFuel.targets.proteinG - todayConsumed.proteinG)
  );
  const remainingCarbsG = Math.max(
    0,
    Math.round(dailyFuel.targets.carbsG - todayConsumed.carbsG)
  );

  const quickCombos = useMemo(
    () => buildLifterQuickCombos({ recipes: appState.recipes, brands: appState.brands }),
    [appState.recipes, appState.brands]
  );

  const macroSolverSuggestions = useMemo(
    () =>
      solveMacroGapFromPantry({
        remainingCalories: remainingKcal,
        remainingProteinG,
        remainingCarbsG,
        recipes: appState.recipes,
        brands: appState.brands,
        limit: 3,
      }),
    [remainingKcal, remainingProteinG, remainingCarbsG, appState.recipes, appState.brands]
  );

  const muscleVolumeAudit = useMemo(
    () => auditWeeklyMuscleVolume(appState.hevyRoutines, appState.phaseConfig, templatesById),
    [appState.hevyRoutines, appState.phaseConfig, templatesById]
  );

  const convertedRoutinePlans = useMemo(
    () =>
      convertRoutinesForPhase({
        routines: appState.hevyRoutines,
        targetPhase: convertTargetPhase,
        phaseConfig: { ...appState.phaseConfig, phaseType: convertTargetPhase },
        templatesById,
      }),
    [appState.hevyRoutines, convertTargetPhase, appState.phaseConfig, templatesById]
  );

  const latestNoteDiagnostic = useMemo(() => {
    const latestW = todayWorkout ?? appState.hevyWorkouts[0];
    if (!latestW) return null;
    return analyzeWorkoutNotesAgainst36hNutrients({
      workout: latestW,
      mealLogs: appState.mealLogs,
      dailyTarget: dailyFuel.targets,
    });
  }, [todayWorkout, appState.hevyWorkouts, appState.mealLogs, dailyFuel.targets]);

  const unit = appState.profile.weightUnit;
  const freeTierWouldExceed4 =
    !appState.profile.isHevyPro &&
    appState.hevyRoutines.length + convertedRoutinePlans.length > 4;

  // -------------------------------------------------------------------------
  // Interactive Handlers (Weigh-In CRUD, Workout CRUD, Routine Swaps, Meals & Foods CRUD)
  // -------------------------------------------------------------------------

  async function handleLogWeight() {
    const num = Number.parseFloat(weightInputVal);
    if (!Number.isFinite(num) || num <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(num) : num;
    const fatNum = Number.parseFloat(weightFatPctVal);
    const fatPercent = Number.isFinite(fatNum) && fatNum >= 3 && fatNum <= 60 ? fatNum : undefined;
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(weightDateVal) ? weightDateVal : activeDateKey;

    updateState((prev) => {
      const existing = prev.scaleEntries.find((e) => e.dateKey === targetDate);
      const filtered = prev.scaleEntries.filter((e) => e.dateKey !== targetDate);
      const nextFat = fatPercent ?? existing?.fatPercent;
      const nextLean = nextFat !== undefined ? round2(weightKg * (1 - nextFat / 100)) : existing?.leanMassKg;
      return {
        ...prev,
        scaleEntries: [
          ...filtered,
          {
            dateKey: targetDate,
            weightKg,
            fatPercent: nextFat,
            leanMassKg: nextLean,
            waistCm: existing?.waistCm,
            source: "local" as const,
            syncedToHevy: hevyConnected && !isDemoMode,
          },
        ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
      };
    });
    setWeightInputVal("");
    setWeightFatPctVal("");

    if (!isDemoMode && (hevyConnected || devApiKey)) {
      const res = await fetch("/api/hevy/measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateKey: targetDate,
          weightKg,
          devApiKey: devApiKey || undefined,
        }),
      });
      if (res.ok) {
        setToast({
          text: `Saved ${formatWeight(weightKg, unit)} (${targetDate}) and synced to Hevy.`,
          tone: "ok",
        });
        return;
      }
    }
    setToast({
      text: `Saved ${formatWeight(weightKg, unit)} (${targetDate}) to bodyweight trend.`,
      tone: "ok",
    });
  }

  function handleSaveEditedWeighIn(dateKey: string) {
    const num = Number.parseFloat(editingScaleWeight);
    if (!Number.isFinite(num) || num <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(num) : num;
    updateState((prev) => ({
      ...prev,
      scaleEntries: prev.scaleEntries.map((e) =>
        e.dateKey === dateKey ? { ...e, weightKg } : e
      ),
    }));
    setEditingScaleDate(null);
    setToast({ text: `Updated weigh-in for ${dateKey} to ${formatWeight(weightKg, unit)}.`, tone: "ok" });
  }

  function handleDeleteWeighIn(dateKey: string) {
    updateState((prev) => ({
      ...prev,
      scaleEntries: prev.scaleEntries.filter((e) => e.dateKey !== dateKey),
    }));
    setToast({ text: `Deleted weigh-in for ${dateKey}.`, tone: "info" });
  }

  function handleAddLocalWorkout() {
    const setsN = Math.max(1, Math.min(10, Number.parseInt(newWorkoutSets, 10) || 3));
    const weightVal = Number.parseFloat(newWorkoutWeight) || 60;
    const weightKg = unit === "lbs" ? lbsToKg(weightVal) : weightVal;
    const repsN = Math.max(1, Math.min(30, Number.parseInt(newWorkoutReps, 10) || 8));
    const durMin = Math.max(15, Math.min(150, Number.parseInt(newWorkoutDurationMin, 10) || 45));
    const tpl = templatesById[newWorkoutTemplateId];
    const startIso = `${activeDateKey}T17:00:00.000Z`;
    const endIso = new Date(Date.parse(startIso) + durMin * 60_000).toISOString();
    const wid = `local_w_${Date.now()}`;

    const workout: HevyWorkout = {
      id: wid,
      title: newWorkoutTitle.trim() || "Training Session",
      description: newWorkoutNotes.trim() || undefined,
      start_time: startIso,
      end_time: endIso,
      media: [],
      exercises: [
        {
          index: 0,
          title: tpl?.title ?? "Compound Lift",
          exercise_template_id: newWorkoutTemplateId,
          pinned_notes: [],
          sets: Array.from({ length: setsN }, (_, idx) => ({
            index: idx,
            type: "normal" as const,
            weight_kg: weightKg,
            reps: repsN,
          })),
        },
      ],
    };

    updateState((prev) => ({
      ...prev,
      hevyWorkouts: [workout, ...prev.hevyWorkouts],
    }));

    // Also append to local exerciseHistoryById so muscle retention reads this new exposure immediately
    setExerciseHistoryById((prev) => {
      const existing = prev[newWorkoutTemplateId] ?? [];
      const newEntries: HevyExerciseHistoryEntry[] = workout.exercises[0].sets.map((s) => ({
        workout_id: wid,
        workout_title: workout.title,
        workout_start_time: startIso,
        workout_end_time: endIso,
        exercise_template_id: newWorkoutTemplateId,
        weight_kg: s.weight_kg ?? weightKg,
        reps: s.reps ?? repsN,
        distance_meters: null,
        duration_seconds: null,
        rpe: null,
        custom_metric: null,
        set_type: "normal",
      }));
      return {
        ...prev,
        [newWorkoutTemplateId]: [...existing, ...newEntries],
      };
    });

    setShowAddWorkoutForm(false);
    setNewWorkoutNotes("");
    setToast({
      text: `Logged "${workout.title}" — daily carb shift and muscle retention updated.`,
      tone: "ok",
    });
  }

  function handleSaveEditedWorkout(workoutId: string) {
    updateState((prev) => ({
      ...prev,
      hevyWorkouts: prev.hevyWorkouts.map((w) =>
        w.id === workoutId
          ? {
              ...w,
              title: editingWorkoutTitle.trim() || w.title,
              description: editingWorkoutNote.trim() || undefined,
            }
          : w
      ),
    }));
    setEditingWorkoutId(null);
    setToast({ text: "Updated workout session details.", tone: "ok" });
  }

  function handleDeleteWorkout(workoutId: string) {
    updateState((prev) => ({
      ...prev,
      hevyWorkouts: prev.hevyWorkouts.filter((w) => w.id !== workoutId),
    }));
    setToast({ text: "Removed workout session.", tone: "info" });
  }

  async function handleApplyExerciseSwap(swap: NextSessionExerciseSwap) {
    const targetRoutine = appState.hevyRoutines.find((r) => r.id === swap.routineId);
    if (!targetRoutine) return;

    const plan = applyExerciseSwapToRoutine({
      routine: targetRoutine,
      swap,
      targetPhase: appState.phaseConfig.phaseType,
    });

    const snapshot: RoutineSnapshotRecord = {
      snapshotId: `snap_swap_${Date.now()}`,
      userId: appState.profile.userId,
      createdAt: new Date().toISOString(),
      reason: "cut_shield_trim",
      hevyRoutineId: targetRoutine.id,
      routineTitle: targetRoutine.title,
      preMutationRoutine: targetRoutine,
      diffSummary: [`Swapped ${swap.fromTitle} → ${swap.toTitle} (${swap.recommendedWorkingSets}×${swap.recommendedRepRange.start}-${swap.recommendedRepRange.end})`],
    };

    if (!isDemoMode && (hevyConnected || devApiKey)) {
      await fetch("/api/hevy/routines/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "update_in_place",
          reason: "cut_shield_trim",
          plans: [plan],
          devApiKey: devApiKey || undefined,
        }),
      }).catch(() => {});
    }

    updateState((prev) => ({
      ...prev,
      phaseConfig: {
        ...prev.phaseConfig,
        targetWeeklyRatePctBW:
          prev.phaseConfig.phaseType === "cut" && muscleForecast.losingMuscleMassFlag
            ? -0.55
            : prev.phaseConfig.targetWeeklyRatePctBW,
      },
      hevyRoutines: prev.hevyRoutines.map((r) =>
        r.id !== targetRoutine.id
          ? r
          : {
              ...r,
              exercises: plan.hevyWritePayload.routine.exercises.map((we, idx) => ({
                index: idx,
                title: templatesById[we.exercise_template_id]?.title ?? we.exercise_template_id,
                exercise_template_id: we.exercise_template_id,
                rest_seconds: we.rest_seconds ?? 150,
                pinned_notes: (we.pinned_notes ?? []).map((n, ni) => ({
                  id: `note_sw_${ni}`,
                  content: n.content,
                  created_at: new Date().toISOString(),
                })),
                sets: we.sets.map((s, si) => ({
                  index: si,
                  type: s.type,
                  weight_kg: s.weight_kg ?? null,
                  reps: s.reps ?? null,
                  rep_range: s.rep_range ?? null,
                })),
              })),
            }
      ),
      routineSnapshots: [snapshot, ...prev.routineSnapshots],
    }));

    setToast({
      text: `Updated "${targetRoutine.title}": replaced ${swap.fromTitle} with ${swap.toTitle} (backup saved).`,
      tone: "ok",
    });
  }

  async function handleApplyCutShieldAction() {
    const trimPlans = appState.hevyRoutines
      .map((r) => applyCutShieldTrimToRoutine(r, phaseDecision))
      .filter((p): p is RoutineConversionPlan => Boolean(p));

    const snapshotsCreated: RoutineSnapshotRecord[] = [];
    const nextRoutines = appState.hevyRoutines.map((r) => {
      const match = trimPlans.find((p) => p.sourceRoutineId === r.id);
      if (!match) return r;
      snapshotsCreated.push({
        snapshotId: `snap_${Date.now()}_${r.id.slice(0, 6)}`,
        userId: appState.profile.userId,
        createdAt: new Date().toISOString(),
        reason: "cut_shield_trim",
        hevyRoutineId: r.id,
        routineTitle: r.title,
        preMutationRoutine: r,
        diffSummary: match.exerciseDiffs
          .filter((d) => d.beforeWorkingSets !== d.afterWorkingSets)
          .map((d) => `${d.exerciseTitle}: ${d.beforeWorkingSets} → ${d.afterWorkingSets} working sets`),
      });
      return {
        ...r,
        exercises: match.hevyWritePayload.routine.exercises.map((we, idx) => ({
          index: idx,
          title:
            templatesById[we.exercise_template_id]?.title ??
            r.exercises[idx]?.title ??
            we.exercise_template_id,
          exercise_template_id: we.exercise_template_id,
          rest_seconds: we.rest_seconds ?? 150,
          pinned_notes: (we.pinned_notes ?? []).map((n, ni) => ({
            id: `note_${ni}`,
            content: n.content,
            created_at: new Date().toISOString(),
          })),
          sets: we.sets.map((s, si) => ({
            index: si,
            type: s.type,
            weight_kg: s.weight_kg ?? null,
            reps: s.reps ?? null,
            rep_range: s.rep_range ?? null,
          })),
        })),
      };
    });

    if (!isDemoMode && (hevyConnected || devApiKey) && trimPlans.length > 0) {
      await fetch("/api/hevy/routines/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "update_in_place",
          reason: "cut_shield_trim",
          plans: trimPlans,
          devApiKey: devApiKey || undefined,
        }),
      });
    }

    updateState((prev) => ({
      ...prev,
      phaseConfig: {
        ...prev.phaseConfig,
        targetWeeklyRatePctBW:
          prev.phaseConfig.phaseType === "cut" ? -0.55 : prev.phaseConfig.targetWeeklyRatePctBW,
      },
      hevyRoutines: nextRoutines,
      routineSnapshots: [...snapshotsCreated, ...prev.routineSnapshots],
    }));

    setToast({
      text: `Trimmed late fatigue sets across ${snapshotsCreated.length} routine(s) and adjusted target pace to -0.55% BW/wk.`,
      tone: "ok",
    });
  }

  // Direct Routine Exercise CRUD (Adjust working sets, Add exercise, Delete exercise)
  function handleAdjustRoutineExerciseSets(routineId: string, exerciseIndex: number, delta: number) {
    updateState((prev) => ({
      ...prev,
      hevyRoutines: prev.hevyRoutines.map((r) => {
        if (r.id !== routineId) return r;
        return {
          ...r,
          exercises: r.exercises.map((ex, idx) => {
            if (idx !== exerciseIndex) return ex;
            const warmups = ex.sets.filter((s) => s.type === "warmup");
            const working = ex.sets.filter((s) => s.type !== "warmup");
            const nextCount = Math.max(1, Math.min(6, working.length + delta));
            const templateSet = working[working.length - 1] ?? {
              type: "normal" as const,
              weight_kg: null,
              reps: 8,
            };
            const nextWorking = Array.from({ length: nextCount }, (_, si) => ({
              ...(working[si] ?? templateSet),
              index: warmups.length + si,
              type: (working[si]?.type ?? "normal") as "normal",
            }));
            return { ...ex, sets: [...warmups, ...nextWorking] };
          }),
        };
      }),
    }));
  }

  function handleDeleteRoutineExercise(routineId: string, exerciseIndex: number) {
    updateState((prev) => ({
      ...prev,
      hevyRoutines: prev.hevyRoutines.map((r) =>
        r.id !== routineId
          ? r
          : {
              ...r,
              exercises: r.exercises
                .filter((_, idx) => idx !== exerciseIndex)
                .map((e, ni) => ({ ...e, index: ni })),
            }
      ),
    }));
    setToast({ text: "Removed exercise from routine.", tone: "info" });
  }

  function handleAddExerciseToRoutine(routineId: string) {
    const tplId = addExerciseTemplateByRoutine[routineId] || "039A3B12";
    const tpl = templatesById[tplId];
    if (!tpl) return;
    updateState((prev) => ({
      ...prev,
      hevyRoutines: prev.hevyRoutines.map((r) =>
        r.id !== routineId
          ? r
          : {
              ...r,
              exercises: [
                ...r.exercises,
                {
                  index: r.exercises.length,
                  title: tpl.title,
                  exercise_template_id: tpl.id,
                  rest_seconds: 120,
                  pinned_notes: [],
                  sets: [
                    { index: 0, type: "normal", weight_kg: null, reps: 10 },
                    { index: 1, type: "normal", weight_kg: null, reps: 10 },
                    { index: 2, type: "normal", weight_kg: null, reps: 10 },
                  ],
                },
              ],
            }
      ),
    }));
    setToast({ text: `Added ${tpl.title} to routine.`, tone: "ok" });
  }

  async function handleApplyRoutinePlans(
    plans: RoutineConversionPlan[],
    mode: "create_folder" | "update_in_place",
    reason: RoutineSnapshotRecord["reason"]
  ) {
    if (!isDemoMode && (hevyConnected || devApiKey)) {
      const res = await fetch("/api/hevy/routines/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          folderTitle: `[CutBulk · ${convertTargetPhase.toUpperCase()}]`,
          reason,
          plans,
          devApiKey: devApiKey || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        syncedRoutines?: HevyRoutine[];
        createdSnapshots?: RoutineSnapshotRecord[];
        freeTierAutoFallbackApplied?: boolean;
      };
      if (!res.ok || !json.ok) {
        setToast({ text: json.error || "Failed to sync routines to Hevy", tone: "warn" });
        return;
      }
      updateState((prev) => ({
        ...prev,
        phaseConfig: { ...prev.phaseConfig, phaseType: plans[0]?.targetPhase ?? prev.phaseConfig.phaseType },
        hevyRoutines:
          mode === "update_in_place" && json.syncedRoutines?.length
            ? json.syncedRoutines
            : [...(json.syncedRoutines ?? []), ...prev.hevyRoutines],
        routineSnapshots: [...(json.createdSnapshots ?? []), ...prev.routineSnapshots],
      }));
      setToast({
        text: json.freeTierAutoFallbackApplied
          ? "Updated routines in-place in Hevy (4-routine limit safe) with backup snapshot."
          : `Synced ${plans.length} routine(s) to Hevy.`,
        tone: "ok",
      });
      return;
    }

    const snaps: RoutineSnapshotRecord[] = [];
    const updatedRoutines: HevyRoutine[] = plans.map((plan, pIdx) => {
      const existing = appState.hevyRoutines.find((r) => r.id === plan.sourceRoutineId);
      if (existing) {
        snaps.push({
          snapshotId: `demo_snap_${Date.now()}_${pIdx}`,
          userId: appState.profile.userId,
          createdAt: new Date().toISOString(),
          reason,
          hevyRoutineId: existing.id,
          routineTitle: existing.title,
          preMutationRoutine: existing,
          diffSummary: plan.exerciseDiffs.map(
            (d) => `${d.exerciseTitle}: ${d.beforeWorkingSets} → ${d.afterWorkingSets} sets (${d.afterRepRange})`
          ),
        });
      }
      return {
        id: existing?.id ?? `demo_routine_${Date.now()}_${pIdx}`,
        title: plan.hevyWritePayload.routine.title,
        folder_id: existing?.folder_id ?? 1,
        exercises: plan.hevyWritePayload.routine.exercises.map((we, idx) => ({
          index: idx,
          title: templatesById[we.exercise_template_id]?.title ?? we.exercise_template_id,
          exercise_template_id: we.exercise_template_id,
          rest_seconds: we.rest_seconds ?? 120,
          pinned_notes: (we.pinned_notes ?? []).map((n, ni) => ({
            id: `n_${ni}`,
            content: n.content,
            created_at: new Date().toISOString(),
          })),
          sets: we.sets.map((s, si) => ({
            index: si,
            type: s.type,
            weight_kg: s.weight_kg ?? null,
            reps: s.reps ?? null,
            rep_range: s.rep_range ?? null,
          })),
        })),
      };
    });

    updateState((prev) => ({
      ...prev,
      phaseConfig: { ...prev.phaseConfig, phaseType: plans[0]?.targetPhase ?? prev.phaseConfig.phaseType },
      hevyRoutines: updatedRoutines,
      routineSnapshots: [...snaps, ...prev.routineSnapshots],
    }));
    setToast({
      text: `Saved ${plans.length} ${plans[0]?.targetPhase.replace("_", " ") ?? ""} routine(s) with backup snapshot.`,
      tone: "ok",
    });
  }

  async function handleRestoreSnapshot(snap: RoutineSnapshotRecord) {
    if (!isDemoMode && (hevyConnected || devApiKey)) {
      const res = await fetch("/api/hevy/routines/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snapshotId: snap.snapshotId,
          preMutationRoutine: snap.preMutationRoutine,
          devApiKey: devApiKey || undefined,
        }),
      });
      if (!res.ok) {
        setToast({ text: "Failed to restore snapshot in Hevy.", tone: "warn" });
        return;
      }
    }

    updateState((prev) => ({
      ...prev,
      hevyRoutines: prev.hevyRoutines.map((r) =>
        r.id === snap.hevyRoutineId ? snap.preMutationRoutine : r
      ),
      routineSnapshots: prev.routineSnapshots.map((s) =>
        s.snapshotId === snap.snapshotId ? { ...s, restoredAt: new Date().toISOString() } : s
      ),
    }));
    setToast({ text: `Restored "${snap.routineTitle}" to previous sets and notes.`, tone: "ok" });
  }

  function handleDeleteSnapshot(snapshotId: string) {
    updateState((prev) => ({
      ...prev,
      routineSnapshots: prev.routineSnapshots.filter((s) => s.snapshotId !== snapshotId),
    }));
    setToast({ text: "Deleted routine backup snapshot.", tone: "info" });
  }

  async function handleGenerateArchitectSplit() {
    setGeneratingSplit(true);
    try {
      if (!isDemoMode && hevyConnected) {
        const res = await fetch("/api/hevy/routines/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phaseType: archPhase,
            daysPerWeek: archDays,
            sessionCapMinutes: archCapMin,
            priorityMuscles: archPriority,
            userPreferenceNote: archPrefNote || undefined,
            verifiedCatalog: exerciseCatalog,
            devApiKey: devApiKey || undefined,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          plans?: RoutineConversionPlan[];
          reasoningSummary?: string;
        };
        if (res.ok && json.ok && json.plans) {
          setGeneratedPlans(json.plans);
          setToast({ text: json.reasoningSummary || "Built custom routine split.", tone: "ok" });
          return;
        }
      }

      const localRes = compileDeterministicSplit({
        phaseType: archPhase,
        daysPerWeek: archDays,
        sessionCapMinutes: archCapMin,
        priorityMuscles: archPriority,
        userPreferenceNote: archPrefNote || undefined,
        verifiedCatalog: exerciseCatalog,
      });
      setGeneratedPlans(localRes.plans);
      setToast({ text: localRes.reasoningSummary, tone: "ok" });
    } finally {
      setGeneratingSplit(false);
    }
  }

  // Meal & Dish Photo Analysis + CRUD
  function logMealItemsImmediate(
    items: MealLogItem[],
    slot: MealSlot = mealSlot,
    label?: string,
    photoUrl?: string
  ) {
    if (!items.length) return;
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      mealSlot: slot,
      photoDataUrl: photoUrl ?? mealPhotoDataUrl,
      items,
      totalNutrients: aggregateMealNutrients(items),
      notes: mealPhotoFileName ? `Photo: ${mealPhotoFileName}` : undefined,
    };
    updateState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    setDraftItems([]);
    setDraftReason("");
    setMealHintText("");
    setMealPhotoDataUrl(undefined);
    setMealPhotoFileName("");
    setToast({
      text: `Logged ${label ?? `${items.length} item(s)`} (+${Math.round(meal.totalNutrients.calories)} kcal · +${Math.round(meal.totalNutrients.proteinG)}g protein).`,
      tone: "ok",
    });
  }

  async function handleAnalyzeMealDraft(overridePhotoUrl?: string, overrideFileName?: string) {
    setAnalyzingMeal(true);
    const activePhoto = overridePhotoUrl ?? mealPhotoDataUrl;
    const activeFile = overrideFileName ?? mealPhotoFileName;
    try {
      const payload = {
        userId: appState.profile.userId,
        mealSlot,
        imageBase64: activePhoto,
        imageFileName: activeFile || undefined,
        userHint: mealHintText,
        utensils: appState.utensils,
        recipes: appState.recipes,
        brands: appState.brands,
        habits: appState.habits,
      };

      if (aiMode === "byok_gemini" && byokKey.trim()) {
        const r = await analyzeMealWithGemini(payload, { apiKey: byokKey.trim() });
        setDraftItems(r.items);
        setDraftReason(r.reasoningSummary);
        return;
      }
      if (aiMode === "byok_openai" && byokKey.trim()) {
        const r = await analyzeMealWithOpenAI(payload, { apiKey: byokKey.trim() });
        setDraftItems(r.items);
        setDraftReason(r.reasoningSummary);
        return;
      }
      if (aiMode === "server_shield" && hevyConnected && !isDemoMode) {
        const res = await fetch("/api/analyze-meal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const r = (await res.json()) as { items: MealLogItem[]; reasoningSummary: string };
          setDraftItems(r.items);
          setDraftReason(r.reasoningSummary);
          return;
        }
      }

      const offline = analyzeMealOfflineSmart(payload);
      setDraftItems(offline.items);
      setDraftReason(offline.reasoningSummary);
    } catch {
      const offline = analyzeMealOfflineSmart({
        userId: appState.profile.userId,
        mealSlot,
        imageFileName: activeFile || undefined,
        userHint: mealHintText,
        utensils: appState.utensils,
        recipes: appState.recipes,
        brands: appState.brands,
        habits: appState.habits,
      });
      setDraftItems(offline.items);
      setDraftReason(offline.reasoningSummary);
    } finally {
      setAnalyzingMeal(false);
    }
  }

  function handleAddIngredientToDraft() {
    const ref = findFoodReferenceById(draftAddRefId);
    if (!ref) return;
    const grams = Math.max(5, Number.parseFloat(draftAddGrams) || 100);
    const newItem: MealLogItem = {
      id: `draft_ref_${Date.now()}`,
      sourceType: "reference",
      sourceId: ref.id,
      name: ref.name,
      unit: "g",
      confirmedQty: grams,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: true,
      nutrientsSnapshot: calculateReferenceServing({ foodRef: ref, quantity: grams, unit: "g" }),
    };
    setDraftItems((prev) => [...prev, newItem]);
  }

  function startEditingLoggedMeal(m: MealLog) {
    setEditingMealId(m.id);
    setEditingMealSlot(m.mealSlot);
    setEditingMealItems(m.items.map((it) => ({ ...it })));
    setEditingMealNotes(m.notes ?? "");
  }

  function saveEditedLoggedMeal(mealId: string) {
    if (editingMealItems.length === 0) {
      updateState((prev) => ({
        ...prev,
        mealLogs: prev.mealLogs.filter((x) => x.id !== mealId),
      }));
      setEditingMealId(null);
      setToast({ text: "Removed empty meal entry.", tone: "info" });
      return;
    }
    const updatedTotal = aggregateMealNutrients(editingMealItems);
    updateState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) =>
        m.id === mealId
          ? {
              ...m,
              mealSlot: editingMealSlot,
              items: editingMealItems,
              totalNutrients: updatedTotal,
              notes: editingMealNotes.trim() || undefined,
            }
          : m
      ),
    }));
    setEditingMealId(null);
    setToast({
      text: `Updated meal (${Math.round(updatedTotal.calories)} kcal · ${Math.round(updatedTotal.proteinG)}g protein).`,
      tone: "ok",
    });
  }

  // Custom Food / Dish CRUD
  function handleAddCustomFood() {
    const name = customFoodName.trim();
    const grams = Math.max(1, Number.parseFloat(customFoodServingG) || 100);
    const kcal = Math.max(0, Number.parseFloat(customFoodKcal) || 0);
    const prot = Math.max(0, Number.parseFloat(customFoodProtein) || 0);
    const carbs = Math.max(0, Number.parseFloat(customFoodCarbs) || 0);
    const fat = Math.max(0, Number.parseFloat(customFoodFat) || 0);
    if (!name || (kcal === 0 && prot === 0 && carbs === 0 && fat === 0)) {
      setToast({ text: "Enter a dish/food name and its macros per serving.", tone: "warn" });
      return;
    }
    const computedKcal = kcal > 0 ? kcal : round1(prot * 4 + carbs * 4 + fat * 9);
    const scale100 = 100 / grams;
    const newBrand: HouseholdBrand = {
      id: `custom_food_${Date.now()}`,
      householdId: appState.profile.kitchenId,
      brandName: "Custom Dish",
      productName: name,
      category: "protein",
      servingLabel: `1 serving (${grams}g)`,
      servingGrams: grams,
      nutrientsPer100g: {
        ...ZERO_NUTRIENTS,
        calories: round2(computedKcal * scale100),
        proteinG: round2(prot * scale100),
        carbsG: round2(carbs * scale100),
        fatG: round2(fat * scale100),
      },
      updatedAt: new Date().toISOString(),
    };
    updateState((prev) => ({
      ...prev,
      brands: [newBrand, ...prev.brands],
    }));
    setCustomFoodName("");
    setCustomFoodKcal("");
    setCustomFoodProtein("");
    setCustomFoodCarbs("");
    setCustomFoodFat("");
    setToast({ text: `Saved "${name}" (${Math.round(computedKcal)} kcal · ${prot}g P) to your foods.`, tone: "ok" });
  }

  function startEditingBrand(b: HouseholdBrand) {
    const factor = b.servingGrams / 100;
    setEditingBrandId(b.id);
    setEditBrandName(b.productName);
    setEditBrandGrams(String(b.servingGrams));
    setEditBrandKcal(String(Math.round(b.nutrientsPer100g.calories * factor)));
    setEditBrandProtein(String(round1(b.nutrientsPer100g.proteinG * factor)));
    setEditBrandCarbs(String(round1(b.nutrientsPer100g.carbsG * factor)));
    setEditBrandFat(String(round1(b.nutrientsPer100g.fatG * factor)));
  }

  function saveEditedBrand(brandId: string) {
    const grams = Math.max(1, Number.parseFloat(editBrandGrams) || 100);
    const kcal = Math.max(0, Number.parseFloat(editBrandKcal) || 0);
    const prot = Math.max(0, Number.parseFloat(editBrandProtein) || 0);
    const carbs = Math.max(0, Number.parseFloat(editBrandCarbs) || 0);
    const fat = Math.max(0, Number.parseFloat(editBrandFat) || 0);
    const s100 = 100 / grams;

    updateState((prev) => ({
      ...prev,
      brands: prev.brands.map((b) =>
        b.id !== brandId
          ? b
          : {
              ...b,
              productName: editBrandName.trim() || b.productName,
              servingGrams: grams,
              servingLabel: `1 serving (${grams}g)`,
              nutrientsPer100g: {
                ...b.nutrientsPer100g,
                calories: round2(kcal * s100),
                proteinG: round2(prot * s100),
                carbsG: round2(carbs * s100),
                fatG: round2(fat * s100),
              },
              updatedAt: new Date().toISOString(),
            }
      ),
    }));
    setEditingBrandId(null);
    setToast({ text: "Updated saved food macros.", tone: "ok" });
  }

  async function handlePreviewShareCard(workoutId?: string, uploadToHevy = false) {
    setShareLoading(true);
    setShareWorkoutId(workoutId);
    try {
      const targetW =
        appState.hevyWorkouts.find((w) => w.id === workoutId) ??
        todayWorkout ??
        appState.hevyWorkouts[0];
      const demand = classifyHevyWorkoutDemand(targetW, templatesById);
      const setsCount = targetW
        ? targetW.exercises.reduce(
            (acc, ex) => acc + ex.sets.filter((s) => s.type !== "warmup").length,
            0
          )
        : 16;

      const res = await fetch("/api/hevy/share-card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workoutId: targetW?.id,
          uploadToHevy,
          workoutTitle: targetW?.title ?? "HEVY TRAINING SESSION",
          phaseLabel: `${appState.phaseConfig.phaseType.replace("_", " ").toUpperCase()} PHASE`,
          tonnageText:
            unit === "lbs"
              ? `${Math.round(kgToLbs(demand.tonnageKg)).toLocaleString("en-US")} LBS`
              : `${Math.round(demand.tonnageKg).toLocaleString("en-US")} KG`,
          setsCount,
          liftDayCarbBumpText: `${dailyFuel.liftDayDeltaKcal >= 0 ? "+" : ""}${dailyFuel.liftDayDeltaKcal} KCAL TRAINING SHIFT`,
          netTargetText: `${dailyFuel.netTargetKcal} KCAL · ${Math.round(dailyFuel.targets.proteinG)}G PROTEIN`,
          strengthRetentionPct: phaseDecision.strengthRetentionPct,
          shieldStatusText:
            muscleForecast.losingMuscleMassFlag
              ? "MUSCLE GUARD: VOLUME ADJUSTED"
              : "MUSCLE RETENTION: ON TRACK",
          devApiKey: devApiKey || undefined,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        uploaded?: boolean;
        previewDataUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setToast({ text: json.error || "Share card error", tone: "warn" });
        return;
      }
      if (json.previewDataUrl) setSharePreviewUrl(json.previewDataUrl);
      if (uploadToHevy && json.uploaded) {
        setToast({ text: "Uploaded 800×800 workout summary image to Hevy.", tone: "ok" });
      }
    } finally {
      setShareLoading(false);
    }
  }

  function togglePantryPack(packId: PantryPackId) {
    updateState((prev) => {
      const active = prev.profile.activePantryPacks.includes(packId)
        ? prev.profile.activePantryPacks.filter((p) => p !== packId)
        : [...prev.profile.activePantryPacks, packId];
      const safePacks: PantryPackId[] = active.length ? active : ["global_lifter"];

      const utMap = new Map(prev.utensils.map((u) => [u.id, u]));
      const brMap = new Map(prev.brands.map((b) => [b.id, b]));
      const recMap = new Map(prev.recipes.map((r) => [r.id, r]));
      for (const p of safePacks) {
        const b = getPantryPackBundle(p, prev.profile.kitchenId);
        for (const u of b.utensils) utMap.set(u.id, u);
        for (const br of b.brands) brMap.set(br.id, br);
        for (const r of b.recipes) recMap.set(r.id, r);
      }

      return {
        ...prev,
        profile: { ...prev.profile, activePantryPacks: safePacks },
        utensils: Array.from(utMap.values()),
        brands: Array.from(brMap.values()),
        recipes: Array.from(recMap.values()),
      };
    });
  }

  async function handleDisconnectAndPurge() {
    await fetch("/api/hevy/disconnect", { method: "DELETE" }).catch(() => {});
    await localStore.clearState();
    setHevyConnected(false);
    switchDemoScenario("baseline_cut");
    setToast({
      text: "Disconnected Hevy and deleted synced tokens, webhooks, and routine backups.",
      tone: "info",
    });
  }

  const kcalPct = Math.min(
    100,
    Math.round((todayConsumed.calories / Math.max(1, dailyFuel.netTargetKcal)) * 100)
  );
  const ringCircumference = 2 * Math.PI * 56;
  const ringDashoffset = ringCircumference * (1 - kcalPct / 100);

  const weeklyRateDisplay =
    unit === "lbs"
      ? `${tdeeEstimate.weeklyWeightChangeKg >= 0 ? "+" : ""}${round1(kgToLbs(tdeeEstimate.weeklyWeightChangeKg))} lbs/wk (${tdeeEstimate.weeklyWeightChangePctBW >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangePctBW}%)`
      : `${tdeeEstimate.weeklyWeightChangeKg >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangeKg.toFixed(2)} kg/wk (${tdeeEstimate.weeklyWeightChangePctBW >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangePctBW}%)`;

  const todayNetEnergyBalance = Math.round(todayConsumed.calories - tdeeEstimate.estimatedTdeeKcal);

  return (
    <div className="cb-shell">
      {/* Clean Utility Top Bar */}
      <header className="cb-topbar">
        <div className="cb-topbar-inner">
          <div className="cb-brand-row">
            <span className="cb-brand-mark">
              <span
                style={{
                  width: 10,
                  height: 18,
                  borderRadius: 3,
                  background: "var(--hevy-cobalt)",
                  display: "inline-block",
                }}
              />
              CutBulk
            </span>
            <span className="cb-phase-pill" data-phase={appState.phaseConfig.phaseType}>
              {appState.phaseConfig.phaseType === "cut"
                ? "Cut"
                : appState.phaseConfig.phaseType === "lean_bulk"
                  ? "Lean Bulk"
                  : "Maintenance"}{" "}
              · {appState.phaseConfig.targetWeeklyRatePctBW > 0 ? "+" : ""}
              {appState.phaseConfig.targetWeeklyRatePctBW}% / wk
            </span>
            <a
              href="https://www.hevyapp.com/?utm_source=cutbulk&utm_medium=badge&utm_campaign=works-with-hevy"
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: "inline-flex", alignItems: "center" }}
              title="Works with Hevy"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://developers.hevy.com/badges/works-with-hevy-${theme === "dark" ? "dark" : "light"}.svg`}
                alt="Works with Hevy"
                width={98}
                height={38}
              />
            </a>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() =>
                updateState((p) => ({
                  ...p,
                  profile: {
                    ...p.profile,
                    weightUnit: p.profile.weightUnit === "kg" ? "lbs" : "kg",
                  },
                }))
              }
            >
              {unit.toUpperCase()}
            </button>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            >
              {theme === "dark" ? "Light" : "Dark"}
            </button>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() => setShowInstallModal(true)}
            >
              Install
            </button>

            {hevyConnected && !isDemoMode ? (
              <>
                <span className="cb-badge cb-badge-emerald">
                  @{appState.profile.hevyUsername ?? "connected"}
                </span>
                <button
                  type="button"
                  className="cb-btn cb-btn-sm cb-btn-primary"
                  disabled={hevySyncing}
                  onClick={() => void handleHevySync()}
                >
                  {hevySyncing ? "Syncing…" : "Sync Hevy"}
                </button>
              </>
            ) : (
              <a href="/api/hevy/oauth/start" className="cb-btn cb-btn-sm cb-btn-primary">
                Connect Hevy
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Sample Dataset Bar */}
      <div className="cb-demo-bar">
        <div className="cb-demo-bar-inner">
          <div>
            <strong>
              {isDemoMode ? "Sample 30-Day Athlete Log:" : "Connected Account — Sample Datasets:"}
            </strong>{" "}
            <span style={{ color: "var(--text-muted)" }}>
              Preview training, expenditure, and muscle-loss scenarios:
            </span>
          </div>
          <div className="cb-demo-triggers">
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "baseline_cut" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("baseline_cut")}
            >
              Week 4 Cut
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "heavy_leg_webhook" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("heavy_leg_webhook")}
            >
              Heavy Leg Day
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "cut_shield_alert" ? "cb-btn-amber" : ""}`}
              onClick={() => switchDemoScenario("cut_shield_alert")}
            >
              Muscle-Loss Drop
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "lean_bulk_unlock" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("lean_bulk_unlock")}
            >
              Lean Bulk
            </button>
          </div>
        </div>
      </div>

      {/* Toast Banner */}
      {toast && (
        <div style={{ maxWidth: 1200, margin: "10px auto 0", padding: "0 20px" }}>
          <div
            style={{
              padding: "9px 14px",
              borderRadius: 8,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              fontSize: "0.83rem",
              background:
                toast.tone === "warn" ? "var(--warn-amber-glow)" : "var(--bg-card)",
              border: `1px solid ${toast.tone === "warn" ? "var(--warn-amber)" : "var(--border-bright)"}`,
            }}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() => setToast(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Primary Desktop Tabs */}
      <nav className="cb-desktop-tabs" aria-label="Primary sections">
        {(
          [
            ["phase_hub", "Overview"],
            ["routine_ai", "Routines"],
            ["fuel_log", "Nutrition"],
            ["pantry_sync", "Foods & Hevy"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="cb-tab-btn"
            data-active={activeTab === id}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="cb-main">
        {/* =============================================================== */}
        {/* TAB 1: OVERVIEW                                                 */}
        {/* =============================================================== */}
        {activeTab === "phase_hub" && (
          <>
            <div className="cb-grid-2">
              {/* Card A: Daily Calories Consumed vs Expenditure & Macro Targets */}
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Daily Energy &amp; Macros ({activeDateKey})</div>
                    <h2 className="cb-title">Calories Consumed &amp; Macro Targets</h2>
                  </div>
                  <span className="cb-badge cb-badge-cobalt">
                    {dailyFuel.demandTier === "high_glycogen"
                      ? "Lower / High-Volume Day"
                      : dailyFuel.demandTier === "standard_compound"
                        ? "Upper / Compound Day"
                        : dailyFuel.demandTier === "accessory"
                          ? "Accessory Day"
                          : "Rest Day"}
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
                  <svg width={136} height={136} viewBox="0 0 136 136">
                    <circle
                      cx={68}
                      cy={68}
                      r={56}
                      fill="none"
                      stroke="var(--bg-subtle)"
                      strokeWidth={10}
                    />
                    <circle
                      cx={68}
                      cy={68}
                      r={56}
                      fill="none"
                      stroke="var(--hevy-cobalt)"
                      strokeWidth={10}
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference.toFixed(2)}
                      strokeDashoffset={ringDashoffset.toFixed(2)}
                      transform="rotate(-90 68 68)"
                    />
                    <text
                      x={68}
                      y={63}
                      textAnchor="middle"
                      fill="var(--text-primary)"
                      fontSize={20}
                      fontWeight={700}
                    >
                      {Math.round(todayConsumed.calories)}
                    </text>
                    <text
                      x={68}
                      y={81}
                      textAnchor="middle"
                      fill="var(--text-muted)"
                      fontSize={11}
                      fontWeight={600}
                    >
                      / {dailyFuel.netTargetKcal} kcal
                    </text>
                    <text
                      x={68}
                      y={98}
                      textAnchor="middle"
                      fill="var(--text-secondary)"
                      fontSize={10}
                      fontWeight={600}
                    >
                      {remainingKcal > 0 ? `${remainingKcal} remaining` : "Goal met"}
                    </text>
                  </svg>

                  <div style={{ flex: 1, minWidth: 210, display: "flex", flexDirection: "column", gap: 10 }}>
                    {[
                      {
                        label: "Protein",
                        cur: todayConsumed.proteinG,
                        max: dailyFuel.targets.proteinG,
                        color: "var(--macro-protein)",
                      },
                      {
                        label: "Carbohydrates",
                        cur: todayConsumed.carbsG,
                        max: dailyFuel.targets.carbsG,
                        color: "var(--macro-carbs)",
                      },
                      {
                        label: "Fat",
                        cur: todayConsumed.fatG,
                        max: dailyFuel.targets.fatG,
                        color: "var(--macro-fat)",
                      },
                    ].map((m) => (
                      <div key={m.label}>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "0.8rem",
                            marginBottom: 4,
                          }}
                        >
                          <span>{m.label}</span>
                          <strong>
                            {Math.round(m.cur)} / {Math.round(m.max)} g
                          </strong>
                        </div>
                        <div className="cb-macro-bar-track">
                          <div
                            className="cb-macro-bar-fill"
                            style={{
                              width: `${Math.min(100, Math.round((m.cur / Math.max(1, m.max)) * 100))}%`,
                              background: m.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="cb-formula-strip">
                  <span>
                    Base Target: <strong>{dailyFuel.basePhaseKcal} kcal</strong>
                  </span>
                  <span>
                    {dailyFuel.liftDayDeltaKcal >= 0 ? "+" : "−"} Training Day Shift:{" "}
                    <strong>
                      {dailyFuel.liftDayDeltaKcal >= 0 ? "+" : ""}
                      {dailyFuel.liftDayDeltaKcal} kcal
                    </strong>
                  </span>
                  <span>
                    = <strong>{dailyFuel.netTargetKcal} kcal</strong>
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>
                    · Net vs TDEE ({Math.round(tdeeEstimate.estimatedTdeeKcal)} kcal):{" "}
                    <strong>
                      {todayNetEnergyBalance >= 0 ? "+" : ""}
                      {todayNetEnergyBalance} kcal
                    </strong>
                  </span>
                </div>

                {tdeeEstimate.suspectedPartialDateKeys.length > 0 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "8px 12px",
                      borderRadius: 6,
                      background: "var(--bg-subtle)",
                      border: "1px solid var(--border-line)",
                      fontSize: "0.77rem",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span>
                      <strong>Incomplete Log Filter:</strong> Partial day (
                      {tdeeEstimate.suspectedPartialDateKeys.join(", ")}) excluded so your{" "}
                      {Math.round(tdeeEstimate.estimatedTdeeKcal)} kcal expenditure stays accurate.
                    </span>
                    <button
                      type="button"
                      className="cb-btn cb-btn-sm"
                      onClick={() =>
                        updateState((prev) => ({
                          ...prev,
                          confirmedLowCalorieDateKeys: Array.from(
                            new Set([
                              ...prev.confirmedLowCalorieDateKeys,
                              ...tdeeEstimate.suspectedPartialDateKeys,
                            ])
                          ),
                        }))
                      }
                    >
                      Confirm Fast Day
                    </button>
                  </div>
                )}
              </section>

              {/* Card B: Muscle Retention, Multi-Session Drop Insights & Next-Session Exercise Swaps */}
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Strength Drops &amp; Next-Session Guidance</div>
                    <h2 className="cb-title">{muscleForecast.headline}</h2>
                  </div>
                  <span
                    className={`cb-badge ${
                      muscleForecast.losingMuscleMassFlag
                        ? "cb-badge-danger"
                        : muscleForecast.riskLevel === "moderate"
                          ? "cb-badge-amber"
                          : "cb-badge-emerald"
                    }`}
                  >
                    {muscleForecast.losingMuscleMassFlag
                      ? "Muscle-Loss Risk"
                      : `${phaseDecision.strengthRetentionPct.toFixed(1)}% Strength Held`}
                  </span>
                </div>

                <p style={{ margin: "0 0 8px", fontSize: "0.84rem", color: "var(--text-secondary)" }}>
                  {muscleForecast.summary}
                </p>
                <div
                  style={{
                    marginBottom: 10,
                    padding: "7px 10px",
                    borderRadius: 6,
                    background: "var(--bg-subtle)",
                    fontSize: "0.78rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  <strong>Nutrition Pace:</strong> {muscleForecast.nutritionFixSummary}
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
                  {muscleForecast.dropInsights.slice(0, 4).map((ins) => (
                    <div
                      key={ins.exerciseTemplateId}
                      style={{
                        padding: "7px 10px",
                        borderRadius: 6,
                        background: "var(--bg-elevated)",
                        border: "1px solid var(--border-line)",
                        fontSize: "0.79rem",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>{ins.exerciseTitle}</strong>
                        <span
                          className={`cb-badge ${
                            ins.severity === "muscle_loss_warning"
                              ? "cb-badge-danger"
                              : ins.severity === "watch"
                                ? "cb-badge-amber"
                                : "cb-badge-emerald"
                          }`}
                        >
                          {ins.e1rmDeltaPct >= 0 ? "+" : ""}
                          {ins.e1rmDeltaPct}% e1RM · {ins.firstSetReps}→{ins.lastSetReps} reps
                        </span>
                      </div>
                      <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {ins.insightText}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Suggested Next-Session Exercise Swaps */}
                {muscleForecast.suggestedSwaps.length > 0 && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: muscleForecast.losingMuscleMassFlag
                        ? "var(--warn-amber-glow)"
                        : "var(--bg-subtle)",
                      border: `1px solid ${
                        muscleForecast.losingMuscleMassFlag ? "var(--warn-amber)" : "var(--border-line)"
                      }`,
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ fontSize: "0.78rem", fontWeight: 700, marginBottom: 6 }}>
                      {muscleForecast.losingMuscleMassFlag
                        ? "Recommended Next-Session Exercise Swaps (Preserve Muscle, Lower Systemic Fatigue):"
                        : "Suggested Hypertrophy Progression Option:"}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {muscleForecast.suggestedSwaps.map((sw) => (
                        <div
                          key={`${sw.routineId}_${sw.fromTemplateId}_${sw.toTemplateId}`}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                            flexWrap: "wrap",
                            padding: "6px 8px",
                            borderRadius: 6,
                            background: "var(--bg-card)",
                            border: "1px solid var(--border-line)",
                            fontSize: "0.78rem",
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 180 }}>
                            <strong>
                              {sw.fromTitle === "Optional Priority Accessory Addition"
                                ? `+ Add ${sw.toTitle}`
                                : `${sw.fromTitle} → ${sw.toTitle}`}
                            </strong>{" "}
                            <span style={{ color: "var(--text-muted)" }}>
                              ({sw.recommendedWorkingSets}×{sw.recommendedRepRange.start}–
                              {sw.recommendedRepRange.end})
                            </span>
                            <div style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                              {sw.rationale}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm cb-btn-primary"
                            onClick={() => void handleApplyExerciseSwap(sw)}
                          >
                            Apply Swap
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {phaseDecision.status === "cut_shield_alert" && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="cb-btn cb-btn-sm cb-btn-amber"
                      onClick={() => void handleApplyCutShieldAction()}
                    >
                      Keep Exercises &amp; Trim 1 Late Set (+Safe Calorie Pace)
                    </button>
                    <button
                      type="button"
                      className="cb-btn cb-btn-sm"
                      onClick={() => {
                        setActiveTab("routine_ai");
                        setRoutineSubMode("edit_direct");
                      }}
                    >
                      Edit Routine Directly
                    </button>
                  </div>
                )}
              </section>
            </div>

            {/* 30-Day Scale Weight vs Expenditure + Weigh-In Add / Edit / Delete */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Smoothed Bodyweight &amp; Calibrated Expenditure</div>
                  <h2 className="cb-title">
                    Bodyweight Trend ({formatWeight(tdeeEstimate.currentTrendWeightKg, unit)}) &amp; TDEE
                  </h2>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    type="date"
                    value={weightDateVal}
                    onChange={(e) => setWeightDateVal(e.target.value)}
                    className="cb-input"
                    style={{ width: 138 }}
                    aria-label="Weigh-in date"
                  />
                  <input
                    type="number"
                    step="0.1"
                    placeholder={`Weight (${unit})`}
                    value={weightInputVal}
                    onChange={(e) => setWeightInputVal(e.target.value)}
                    className="cb-input"
                    style={{ width: 118 }}
                  />
                  <input
                    type="number"
                    step="0.1"
                    placeholder="BF % (opt)"
                    value={weightFatPctVal}
                    onChange={(e) => setWeightFatPctVal(e.target.value)}
                    className="cb-input"
                    style={{ width: 96 }}
                  />
                  <button
                    type="button"
                    className="cb-btn cb-btn-primary"
                    onClick={() => void handleLogWeight()}
                  >
                    Save Weight
                  </button>
                  <button
                    type="button"
                    className="cb-btn cb-btn-sm"
                    onClick={() => setShowWeighInHistory((v) => !v)}
                  >
                    {showWeighInHistory ? "Hide Log" : `Edit Log (${appState.scaleEntries.length})`}
                  </button>
                </div>
              </div>

              <ScaleTdeeChart
                series={ewmaSeries}
                unit={unit}
                estimatedTdeeKcal={tdeeEstimate.estimatedTdeeKcal}
                weeklyRateText={weeklyRateDisplay}
              />

              {showWeighInHistory && (
                <div
                  style={{
                    marginTop: 12,
                    paddingTop: 12,
                    borderTop: "1px solid var(--border-line)",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                    gap: 8,
                  }}
                >
                  {[...appState.scaleEntries]
                    .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
                    .slice(0, 8)
                    .map((se) => (
                      <div
                        key={se.dateKey}
                        className="cb-diff-row"
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "8px 10px",
                        }}
                      >
                        {editingScaleDate === se.dateKey ? (
                          <div style={{ display: "flex", gap: 6, alignItems: "center", width: "100%" }}>
                            <strong style={{ fontSize: "0.78rem" }}>{se.dateKey}</strong>
                            <input
                              type="number"
                              step="0.1"
                              className="cb-input"
                              style={{ width: 82, padding: "4px 6px" }}
                              value={editingScaleWeight}
                              onChange={(e) => setEditingScaleWeight(e.target.value)}
                            />
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-primary"
                              onClick={() => handleSaveEditedWeighIn(se.dateKey)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm"
                              onClick={() => setEditingScaleDate(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <span style={{ fontSize: "0.8rem" }}>
                              <strong>{se.dateKey}</strong> · {formatWeight(se.weightKg, unit)}
                              {se.fatPercent ? ` (${se.fatPercent.toFixed(1)}% BF)` : ""}
                            </span>
                            <span style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="cb-btn cb-btn-sm"
                                onClick={() => {
                                  setEditingScaleDate(se.dateKey);
                                  setEditingScaleWeight(
                                    String(
                                      unit === "lbs" ? round1(kgToLbs(se.weightKg)) : round1(se.weightKg)
                                    )
                                  );
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="cb-btn cb-btn-sm cb-btn-danger"
                                onClick={() => handleDeleteWeighIn(se.dateKey)}
                              >
                                Delete
                              </button>
                            </span>
                          </>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </section>

            {/* Hevy Workout Analysis, Calorie Breakdown & Add/Edit/Delete Sessions */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">
                    How We Analyze Hevy Workouts: Active Sets, Mechanical Volume, Net Lifting Burn &amp; Notes
                  </div>
                  <h2 className="cb-title">Recent Hevy Workouts &amp; Energy Analysis</h2>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="cb-btn cb-btn-sm"
                    onClick={() => setShowAddWorkoutForm((v) => !v)}
                  >
                    {showAddWorkoutForm ? "Cancel" : "+ Log Workout"}
                  </button>
                  <button
                    type="button"
                    className="cb-btn cb-btn-sm"
                    disabled={shareLoading}
                    onClick={() => void handlePreviewShareCard(appState.hevyWorkouts[0]?.id, false)}
                  >
                    {shareLoading ? "Rendering…" : "800×800 Summary Image"}
                  </button>
                </div>
              </div>

              {showAddWorkoutForm && (
                <div className="cb-diff-row" style={{ marginBottom: 14, padding: 14 }}>
                  <strong style={{ fontSize: "0.85rem" }}>
                    Add Training Session (analyzes session calorie burn, carb shift &amp; strength trend)
                  </strong>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                    <input
                      type="text"
                      className="cb-input"
                      placeholder="Session title"
                      value={newWorkoutTitle}
                      onChange={(e) => setNewWorkoutTitle(e.target.value)}
                      style={{ flex: 1, minWidth: 180 }}
                    />
                    <select
                      className="cb-select"
                      value={newWorkoutTemplateId}
                      onChange={(e) => setNewWorkoutTemplateId(e.target.value)}
                    >
                      {exerciseCatalog.slice(0, 30).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      className="cb-input"
                      style={{ width: 78 }}
                      placeholder="Sets"
                      value={newWorkoutSets}
                      onChange={(e) => setNewWorkoutSets(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      style={{ width: 102 }}
                      placeholder={`Load (${unit})`}
                      value={newWorkoutWeight}
                      onChange={(e) => setNewWorkoutWeight(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      style={{ width: 78 }}
                      placeholder="Reps"
                      value={newWorkoutReps}
                      onChange={(e) => setNewWorkoutReps(e.target.value)}
                    />
                    <input
                      type="number"
                      className="cb-input"
                      style={{ width: 92 }}
                      placeholder="Min"
                      value={newWorkoutDurationMin}
                      onChange={(e) => setNewWorkoutDurationMin(e.target.value)}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      className="cb-input"
                      style={{ flex: 1, minWidth: 220 }}
                      placeholder="Optional workout note (e.g., felt flat on final sets, calf cramp)"
                      value={newWorkoutNotes}
                      onChange={(e) => setNewWorkoutNotes(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cb-btn cb-btn-primary"
                      onClick={handleAddLocalWorkout}
                    >
                      Save Workout
                    </button>
                  </div>
                </div>
              )}

              {latestNoteDiagnostic && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: "var(--warn-amber-glow)",
                    border: "1px solid var(--warn-amber)",
                    fontSize: "0.82rem",
                  }}
                >
                  <strong>
                    Workout Note Nutrition Check ({latestNoteDiagnostic.workoutTitle} —{" "}
                    {latestNoteDiagnostic.matchedKeywords.map((k) => `"${k}"`).join(", ")}):
                  </strong>{" "}
                  {latestNoteDiagnostic.summary}
                </div>
              )}

              <div className="cb-grid-3">
                {appState.hevyWorkouts.slice(0, 6).map((w) => {
                  const analysis = analyzeHevyWorkoutEnergy({
                    workout: w,
                    bodyWeightKg: tdeeEstimate.currentTrendWeightKg,
                    templatesById,
                  });
                  const isEditingThis = editingWorkoutId === w.id;
                  return (
                    <div key={w.id} className="cb-diff-row">
                      {isEditingThis ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <input
                            type="text"
                            className="cb-input"
                            value={editingWorkoutTitle}
                            onChange={(e) => setEditingWorkoutTitle(e.target.value)}
                          />
                          <input
                            type="text"
                            className="cb-input"
                            placeholder="Workout notes"
                            value={editingWorkoutNote}
                            onChange={(e) => setEditingWorkoutNote(e.target.value)}
                          />
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-primary"
                              onClick={() => handleSaveEditedWorkout(w.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm"
                              onClick={() => setEditingWorkoutId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <strong>{w.title}</strong>
                            <span className="cb-badge">{analysis.demandTier.replace("_", " ")}</span>
                          </div>
                          <div style={{ fontSize: "0.79rem", color: "var(--text-secondary)" }}>
                            {analysis.dateKey} · {analysis.durationMinutes} min ·{" "}
                            <strong>{analysis.workingSets} sets</strong> ({analysis.compoundSets} compound)
                          </div>
                          <div style={{ fontSize: "0.79rem", color: "var(--text-secondary)" }}>
                            Volume: <strong>{formatWeight(analysis.tonnageKg, unit, 0)}</strong> · Est. Net Lift Burn:{" "}
                            <strong>~{analysis.estimatedNetLiftBurnKcal} kcal</strong> · Recovery:{" "}
                            <strong>{analysis.recommendedRecoveryCarbsG}g carbs</strong>
                          </div>
                          {w.description && (
                            <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                              Note: &ldquo;{w.description}&rdquo;
                            </div>
                          )}
                          <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm"
                              onClick={() => {
                                setEditingWorkoutId(w.id);
                                setEditingWorkoutTitle(w.title);
                                setEditingWorkoutNote(w.description ?? "");
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm"
                              onClick={() => void handlePreviewShareCard(w.id, false)}
                            >
                              Summary Card
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-danger"
                              onClick={() => handleDeleteWorkout(w.id)}
                            >
                              Delete
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 2: ROUTINES                                                 */}
        {/* =============================================================== */}
        {activeTab === "routine_ai" && (
          <>
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Hevy Routine Volume, Exercise Editor &amp; Phase Splits</div>
                  <h2 className="cb-title">Cut &amp; Bulk Routine Planner</h2>
                </div>
                <div className="cb-pill-group">
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "convert"}
                    onClick={() => setRoutineSubMode("convert")}
                  >
                    Adapt Existing
                  </button>
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "edit_direct"}
                    onClick={() => setRoutineSubMode("edit_direct")}
                  >
                    Edit Exercises ({appState.hevyRoutines.length})
                  </button>
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "architect"}
                    onClick={() => setRoutineSubMode("architect")}
                  >
                    Build New Split
                  </button>
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "snapshots"}
                    onClick={() => setRoutineSubMode("snapshots")}
                  >
                    Backups ({appState.routineSnapshots.length})
                  </button>
                </div>
              </div>

              {/* Weekly Muscle Volume Landmarks */}
              <div style={{ marginBottom: 16 }}>
                <div className="cb-eyebrow" style={{ marginBottom: 8 }}>
                  Weekly Working Sets per Muscle vs.{" "}
                  {appState.phaseConfig.phaseType.replace("_", " ").toUpperCase()} Target Range
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
                    gap: 8,
                  }}
                >
                  {muscleVolumeAudit.map((m) => (
                    <div key={m.muscleBucket} className="cb-diff-row" style={{ padding: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <strong style={{ fontSize: "0.82rem" }}>{m.muscleBucket}</strong>
                        <span
                          className={`cb-badge ${
                            m.status === "over_mrv_risk"
                              ? "cb-badge-amber"
                              : m.status === "optimal"
                                ? "cb-badge-emerald"
                                : ""
                          }`}
                        >
                          {m.weeklyDirectSets} sets
                        </span>
                      </div>
                      <div style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                        Target: {m.optimalMinSets}–{m.optimalMaxSets} sets/wk
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* SUB-MODE 1: ADAPT EXISTING HEVY ROUTINES */}
              {routineSubMode === "convert" && (
                <div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      padding: 12,
                      borderRadius: 8,
                      background: "var(--bg-elevated)",
                      border: "1px solid var(--border-line)",
                      marginBottom: 14,
                    }}
                  >
                    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.83rem", fontWeight: 600 }}>Target Goal:</span>
                      {(
                        [
                          ["cut", "Cut (Strength Maintenance)"],
                          ["lean_bulk", "Lean Bulk (Hypertrophy)"],
                          ["recomp", "Maintenance / Recomp"],
                        ] as const
                      ).map(([ph, label]) => (
                        <button
                          key={ph}
                          type="button"
                          className="cb-pill-choice"
                          data-selected={convertTargetPhase === ph}
                          onClick={() => setConvertTargetPhase(ph)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <select
                        className="cb-select"
                        value={freeTierWouldExceed4 ? "update_in_place" : syncRoutineMode}
                        onChange={(e) =>
                          setSyncRoutineMode(e.target.value as "create_folder" | "update_in_place")
                        }
                      >
                        <option value="update_in_place">
                          Update In-Place (Saves Undo Backup · Free-Account Safe)
                        </option>
                        <option value="create_folder" disabled={freeTierWouldExceed4}>
                          Save as New Folder in Hevy{" "}
                          {freeTierWouldExceed4 ? "(Hevy Pro needed >4 routines)" : ""}
                        </option>
                      </select>
                      <button
                        type="button"
                        className="cb-btn cb-btn-sm"
                        onClick={() => setShowPayloadJson((v) => !v)}
                      >
                        {showPayloadJson ? "Hide API JSON" : "View API JSON"}
                      </button>
                      <button
                        type="button"
                        className="cb-btn cb-btn-primary"
                        onClick={() =>
                          void handleApplyRoutinePlans(
                            convertedRoutinePlans,
                            freeTierWouldExceed4 ? "update_in_place" : syncRoutineMode,
                            convertTargetPhase === "cut" ? "cut_conversion" : "bulk_conversion"
                          )
                        }
                      >
                        Apply Routine Changes
                      </button>
                    </div>
                  </div>

                  <div className="cb-grid-2">
                    {convertedRoutinePlans.map((plan) => (
                      <div key={plan.title} className="cb-diff-row" style={{ padding: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <strong>{plan.title}</strong>
                          <span className="cb-badge">~{plan.estimatedDurationMinutes} min</span>
                        </div>
                        {plan.exerciseDiffs.map((d) => (
                          <div
                            key={`${plan.title}_${d.exerciseTemplateId}`}
                            style={{
                              padding: "8px 10px",
                              borderRadius: 6,
                              background: "var(--bg-card)",
                              border: "1px solid var(--border-line)",
                              fontSize: "0.79rem",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                              <strong>{d.exerciseTitle}</strong>
                              <span>
                                Sets: <strong>{d.beforeWorkingSets} → {d.afterWorkingSets}</strong> ·{" "}
                                {d.afterRepRange} reps · {d.restSeconds}s
                              </span>
                            </div>
                            <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: 2 }}>
                              {d.changeReason}
                            </div>
                          </div>
                        ))}
                        {showPayloadJson && (
                          <pre
                            style={{
                              marginTop: 8,
                              padding: 10,
                              borderRadius: 6,
                              background: "var(--bg-subtle)",
                              color: "var(--text-primary)",
                              fontSize: 11,
                              overflowX: "auto",
                              maxHeight: 200,
                            }}
                          >
                            {JSON.stringify(plan.hevyWritePayload, null, 2)}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SUB-MODE 2: DIRECT ROUTINE EXERCISE ADD / EDIT SETS / DELETE */}
              {routineSubMode === "edit_direct" && (
                <div className="cb-grid-2">
                  {appState.hevyRoutines.map((routine) => (
                    <div key={routine.id} className="cb-diff-row" style={{ padding: 14 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>{routine.title}</strong>
                        <span className="cb-badge">{routine.exercises.length} exercises</span>
                      </div>
                      {routine.exercises.map((ex, idx) => {
                        const workingCount = ex.sets.filter((s) => s.type !== "warmup").length;
                        return (
                          <div
                            key={`${routine.id}_${ex.exercise_template_id}_${idx}`}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                              padding: "7px 10px",
                              borderRadius: 6,
                              background: "var(--bg-card)",
                              border: "1px solid var(--border-line)",
                              fontSize: "0.8rem",
                            }}
                          >
                            <span>
                              <strong>
                                {ex.title ??
                                  templatesById[ex.exercise_template_id]?.title ??
                                  ex.exercise_template_id}
                              </strong>{" "}
                              <span style={{ color: "var(--text-muted)" }}>({workingCount} sets)</span>
                            </span>
                            <span style={{ display: "flex", gap: 4 }}>
                              <button
                                type="button"
                                className="cb-btn cb-btn-sm"
                                onClick={() => handleAdjustRoutineExerciseSets(routine.id, idx, -1)}
                                title="Decrease working sets"
                              >
                                − Set
                              </button>
                              <button
                                type="button"
                                className="cb-btn cb-btn-sm"
                                onClick={() => handleAdjustRoutineExerciseSets(routine.id, idx, 1)}
                                title="Increase working sets"
                              >
                                + Set
                              </button>
                              <button
                                type="button"
                                className="cb-btn cb-btn-sm cb-btn-danger"
                                onClick={() => handleDeleteRoutineExercise(routine.id, idx)}
                              >
                                Remove
                              </button>
                            </span>
                          </div>
                        );
                      })}
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <select
                          className="cb-select"
                          style={{ flex: 1 }}
                          value={addExerciseTemplateByRoutine[routine.id] ?? "039A3B12"}
                          onChange={(e) =>
                            setAddExerciseTemplateByRoutine((prev) => ({
                              ...prev,
                              [routine.id]: e.target.value,
                            }))
                          }
                        >
                          {exerciseCatalog.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title} ({t.primary_muscle_group.replace("_", " ")})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="cb-btn cb-btn-sm cb-btn-primary"
                          onClick={() => handleAddExerciseToRoutine(routine.id)}
                        >
                          + Add Exercise
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* SUB-MODE 3: BUILD NEW SPLIT */}
              {routineSubMode === "architect" && (
                <div>
                  <div className="cb-diff-row" style={{ padding: 14, marginBottom: 14, gap: 12 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                      <div>
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>Goal</div>
                        <div className="cb-pill-group">
                          {(["cut", "lean_bulk", "recomp"] as const).map((ph) => (
                            <button
                              key={ph}
                              type="button"
                              className="cb-pill-choice"
                              data-selected={archPhase === ph}
                              onClick={() => setArchPhase(ph)}
                            >
                              {ph === "cut" ? "Cut" : ph === "lean_bulk" ? "Lean Bulk" : "Maintenance"}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>Days / Week</div>
                        <div className="cb-pill-group">
                          {([3, 4, 5, 6] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              className="cb-pill-choice"
                              data-selected={archDays === d}
                              onClick={() => setArchDays(d)}
                            >
                              {d} Days
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>Max Duration</div>
                        <div className="cb-pill-group">
                          {[45, 60, 75].map((m) => (
                            <button
                              key={m}
                              type="button"
                              className="cb-pill-choice"
                              data-selected={archCapMin === m}
                              onClick={() => setArchCapMin(m)}
                            >
                              {m} min
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="cb-eyebrow" style={{ marginBottom: 6 }}>
                        Priority Muscles (up to 2)
                      </div>
                      <div className="cb-pill-group">
                        {PRIORITY_MUSCLE_CHOICES.map((mc) => {
                          const selected = archPriority.includes(mc.id);
                          return (
                            <button
                              key={mc.id}
                              type="button"
                              className="cb-pill-choice"
                              data-selected={selected}
                              onClick={() =>
                                setArchPriority((prev) =>
                                  selected
                                    ? prev.filter((x) => x !== mc.id)
                                    : [...prev.slice(-1), mc.id]
                                )
                              }
                            >
                              {mc.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        className="cb-input"
                        style={{ flex: 1, minWidth: 240 }}
                        placeholder="Equipment preferences (e.g., prefer dumbbell press, leg press over barbell squat)"
                        value={archPrefNote}
                        onChange={(e) => setArchPrefNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cb-btn cb-btn-primary"
                        disabled={generatingSplit}
                        onClick={() => void handleGenerateArchitectSplit()}
                      >
                        {generatingSplit ? "Building…" : "Build Split"}
                      </button>
                      <button
                        type="button"
                        className="cb-btn"
                        onClick={() =>
                          void handleApplyRoutinePlans(
                            generatedPlans,
                            "create_folder",
                            "ai_new_split"
                          )
                        }
                      >
                        Save Split to Routines
                      </button>
                    </div>
                  </div>

                  <div className="cb-grid-2">
                    {generatedPlans.map((plan) => (
                      <div key={plan.title} className="cb-diff-row" style={{ padding: 14 }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <strong>{plan.title}</strong>
                          <span className="cb-badge">~{plan.estimatedDurationMinutes} min</span>
                        </div>
                        {plan.exerciseDiffs.map((d) => (
                          <div
                            key={`${plan.title}_${d.exerciseTemplateId}`}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: "0.8rem",
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "var(--bg-card)",
                              border: "1px solid var(--border-line)",
                            }}
                          >
                            <span>
                              <strong>{d.exerciseTitle}</strong>
                            </span>
                            <strong>
                              {d.afterWorkingSets} × {d.afterRepRange}
                            </strong>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SUB-MODE 4: BACKUPS & RESTORE / DELETE */}
              {routineSubMode === "snapshots" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {appState.routineSnapshots.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", fontSize: "0.86rem", margin: 0 }}>
                      No routine backups saved yet. Any routine conversion or exercise swap saves a backup here automatically.
                    </p>
                  ) : (
                    appState.routineSnapshots.map((snap) => (
                      <div key={snap.snapshotId} className="cb-diff-row">
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <div>
                            <strong>{snap.routineTitle}</strong>{" "}
                            <span className="cb-badge">{snap.reason.replace(/_/g, " ")}</span>{" "}
                            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                              {snap.createdAt.replace("T", " ").slice(0, 19)} UTC
                            </span>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-primary"
                              onClick={() => void handleRestoreSnapshot(snap)}
                            >
                              {snap.restoredAt ? "Restored (Restore Again)" : "Restore Backup"}
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-danger"
                              onClick={() => handleDeleteSnapshot(snap.snapshotId)}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                        <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)" }}>
                          {snap.diffSummary.join(" · ")}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 3: NUTRITION (UPLOAD DISH PHOTO + MEAL ADD / EDIT / DELETE) */}
        {/* =============================================================== */}
        {activeTab === "fuel_log" && (
          <>
            <div className="cb-grid-2">
              {/* Upload Dish Photo & Meal Builder */}
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Upload a Dish Photo or Enter Ingredients</div>
                    <h2 className="cb-title">Log a Meal or Dish</h2>
                  </div>
                  <select
                    className="cb-select"
                    aria-label="Meal slot"
                    value={mealSlot}
                    onChange={(e) => setMealSlot(e.target.value as MealSlot)}
                  >
                    <option value="breakfast">Breakfast</option>
                    <option value="pre_workout">Pre-Workout</option>
                    <option value="post_workout">Post-Workout</option>
                    <option value="lunch">Lunch</option>
                    <option value="snack">Snack</option>
                    <option value="dinner">Dinner</option>
                  </select>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <label
                      htmlFor="cb-dish-photo-input"
                      className="cb-btn cb-btn-sm"
                      style={{ cursor: "pointer" }}
                    >
                      Upload Dish Photo
                      <input
                        id="cb-dish-photo-input"
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const compressed = await compressMealImageInBrowser(f);
                          setMealPhotoDataUrl(compressed);
                          setMealPhotoFileName(f.name);
                          void handleAnalyzeMealDraft(compressed, f.name);
                        }}
                      />
                    </label>
                    {mealPhotoDataUrl && (
                      <>
                        <span className="cb-badge cb-badge-cobalt">
                          {mealPhotoFileName || "Photo attached"}
                        </span>
                        <button
                          type="button"
                          className="cb-btn cb-btn-sm"
                          onClick={() => {
                            setMealPhotoDataUrl(undefined);
                            setMealPhotoFileName("");
                          }}
                        >
                          Clear Photo
                        </button>
                      </>
                    )}
                  </div>

                  {mealPhotoDataUrl && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: 8,
                        borderRadius: 8,
                        background: "var(--bg-elevated)",
                        border: "1px solid var(--border-line)",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={mealPhotoDataUrl}
                        alt="Uploaded dish preview"
                        style={{
                          width: 72,
                          height: 72,
                          objectFit: "cover",
                          borderRadius: 6,
                          border: "1px solid var(--border-line)",
                        }}
                      />
                      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                        <strong>{mealPhotoFileName || "Uploaded Dish"}</strong>
                        <div>Compressed on-device (&lt;140 KB, GPS metadata stripped). Adjust detected portions below before saving.</div>
                      </div>
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input
                      type="text"
                      className="cb-input"
                      style={{ flex: 1, minWidth: 220 }}
                      value={mealHintText}
                      onChange={(e) => setMealHintText(e.target.value)}
                      placeholder="e.g., Grilled chicken shawarma + 180g rice, or 2 eggs + whole-wheat pita"
                    />
                    <button
                      type="button"
                      className="cb-btn cb-btn-primary"
                      disabled={analyzingMeal}
                      onClick={() => void handleAnalyzeMealDraft()}
                    >
                      {analyzingMeal ? "Calculating…" : "Calculate Macros"}
                    </button>
                  </div>

                  {/* Add individual USDA ingredient directly to draft */}
                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                      flexWrap: "wrap",
                      alignItems: "center",
                      paddingTop: 4,
                    }}
                  >
                    <select
                      className="cb-select"
                      style={{ flex: 1, minWidth: 180 }}
                      aria-label="Select food ingredient"
                      value={draftAddRefId}
                      onChange={(e) => setDraftAddRefId(e.target.value)}
                    >
                      {FOOD_REFERENCE_DB.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name} ({Math.round(f.nutrientsPer100g.calories)} kcal / 100g)
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      className="cb-input"
                      style={{ width: 88 }}
                      value={draftAddGrams}
                      onChange={(e) => setDraftAddGrams(e.target.value)}
                      aria-label="Grams"
                      placeholder="Grams"
                    />
                    <button
                      type="button"
                      className="cb-btn cb-btn-sm"
                      onClick={handleAddIngredientToDraft}
                    >
                      + Add Ingredient
                    </button>
                  </div>

                  {draftItems.length > 0 && (
                    <div className="cb-diff-row" style={{ marginTop: 4 }}>
                      {draftReason && (
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                          {draftReason}
                        </div>
                      )}
                      {draftItems.map((it, idx) => (
                        <div
                          key={it.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                            flexWrap: "wrap",
                            fontSize: "0.81rem",
                            padding: "6px 8px",
                            borderRadius: 6,
                            background: "var(--bg-card)",
                            border: "1px solid var(--border-line)",
                          }}
                        >
                          <strong style={{ flex: 1, minWidth: 140 }}>{it.name}</strong>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <input
                              type="number"
                              step="0.25"
                              min="0.1"
                              className="cb-input"
                              style={{ width: 74, padding: "4px 6px" }}
                              value={it.confirmedQty}
                              aria-label={`Quantity for ${it.name}`}
                              onChange={(e) => {
                                const v = Number.parseFloat(e.target.value);
                                if (!Number.isFinite(v) || v <= 0) return;
                                setDraftItems((prev) =>
                                  prev.map((row, ri) =>
                                    ri === idx ? rescaleMealItemQuantity(row, v) : row
                                  )
                                );
                              }}
                            />
                            <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                              {it.unit}
                            </span>
                            <span>
                              <strong>{Math.round(it.nutrientsSnapshot.calories)} kcal</strong> ·{" "}
                              {Math.round(it.nutrientsSnapshot.proteinG)}g P
                            </span>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-danger"
                              onClick={() =>
                                setDraftItems((prev) => prev.filter((_, ri) => ri !== idx))
                              }
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: 4,
                        }}
                      >
                        <span style={{ fontSize: "0.81rem", fontWeight: 600 }}>
                          Total: {Math.round(aggregateMealNutrients(draftItems).calories)} kcal ·{" "}
                          {Math.round(aggregateMealNutrients(draftItems).proteinG)}g P ·{" "}
                          {Math.round(aggregateMealNutrients(draftItems).carbsG)}g C
                        </span>
                        <button
                          type="button"
                          className="cb-btn cb-btn-primary"
                          onClick={() => logMealItemsImmediate(draftItems, mealSlot, "Meal")}
                        >
                          Add Meal to Log
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Today's Logged Meals (Full Add / Edit / Delete) */}
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">
                      {Math.round(todayConsumed.calories)} kcal · {Math.round(todayConsumed.proteinG)}g P ·{" "}
                      {Math.round(todayConsumed.carbsG)}g C · {Math.round(todayConsumed.fatG)}g F
                    </div>
                    <h2 className="cb-title">Today&apos;s Meals ({todayMeals.length})</h2>
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {todayMeals.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: 0 }}>
                      No meals logged for {activeDateKey}. Upload a dish photo or pick a quick meal below.
                    </p>
                  ) : (
                    todayMeals.map((m) => {
                      const isEditing = editingMealId === m.id;
                      return (
                        <div key={m.id} className="cb-diff-row">
                          {isEditing ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                                <select
                                  className="cb-select"
                                  value={editingMealSlot}
                                  onChange={(e) => setEditingMealSlot(e.target.value as MealSlot)}
                                >
                                  <option value="breakfast">Breakfast</option>
                                  <option value="pre_workout">Pre-Workout</option>
                                  <option value="post_workout">Post-Workout</option>
                                  <option value="lunch">Lunch</option>
                                  <option value="snack">Snack</option>
                                  <option value="dinner">Dinner</option>
                                </select>
                                <div style={{ display: "flex", gap: 6 }}>
                                  <button
                                    type="button"
                                    className="cb-btn cb-btn-sm cb-btn-primary"
                                    onClick={() => saveEditedLoggedMeal(m.id)}
                                  >
                                    Save Meal
                                  </button>
                                  <button
                                    type="button"
                                    className="cb-btn cb-btn-sm"
                                    onClick={() => setEditingMealId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                              {editingMealItems.map((it, idx) => (
                                <div
                                  key={it.id}
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: 6,
                                    fontSize: "0.8rem",
                                  }}
                                >
                                  <span style={{ flex: 1 }}>{it.name}</span>
                                  <input
                                    type="number"
                                    step="0.25"
                                    min="0.1"
                                    className="cb-input"
                                    style={{ width: 74, padding: "4px 6px" }}
                                    value={it.confirmedQty}
                                    onChange={(e) => {
                                      const v = Number.parseFloat(e.target.value);
                                      if (!Number.isFinite(v) || v <= 0) return;
                                      setEditingMealItems((prev) =>
                                        prev.map((row, ri) =>
                                          ri === idx ? rescaleMealItemQuantity(row, v) : row
                                        )
                                      );
                                    }}
                                  />
                                  <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                                    {it.unit} ({Math.round(it.nutrientsSnapshot.calories)} kcal)
                                  </span>
                                  <button
                                    type="button"
                                    className="cb-btn cb-btn-sm cb-btn-danger"
                                    onClick={() =>
                                      setEditingMealItems((prev) => prev.filter((_, ri) => ri !== idx))
                                    }
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                              <input
                                type="text"
                                className="cb-input"
                                placeholder="Meal note (optional)"
                                value={editingMealNotes}
                                onChange={(e) => setEditingMealNotes(e.target.value)}
                              />
                            </div>
                          ) : (
                            <>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                                  {m.photoDataUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={m.photoDataUrl}
                                      alt="Logged dish"
                                      style={{
                                        width: 44,
                                        height: 44,
                                        objectFit: "cover",
                                        borderRadius: 6,
                                        border: "1px solid var(--border-line)",
                                      }}
                                    />
                                  )}
                                  <div>
                                    <strong style={{ textTransform: "capitalize" }}>
                                      {m.mealSlot.replace("_", " ")}
                                    </strong>
                                    <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                                      {m.items
                                        .map((i) => `${i.name} (${i.confirmedQty} ${i.unit})`)
                                        .join(" + ")}
                                    </div>
                                    {m.notes && (
                                      <div style={{ fontSize: "0.73rem", color: "var(--text-muted)" }}>
                                        {m.notes}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                                  <div style={{ fontSize: "0.82rem" }}>
                                    <strong>{Math.round(m.totalNutrients.calories)} kcal</strong>
                                  </div>
                                  <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>
                                    {Math.round(m.totalNutrients.proteinG)}g P ·{" "}
                                    {Math.round(m.totalNutrients.carbsG)}g C ·{" "}
                                    {Math.round(m.totalNutrients.fatG)}g F
                                  </div>
                                </div>
                              </div>
                              <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                                <button
                                  type="button"
                                  className="cb-btn cb-btn-sm"
                                  onClick={() => startEditingLoggedMeal(m)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="cb-btn cb-btn-sm cb-btn-danger"
                                  onClick={() => {
                                    updateState((prev) => ({
                                      ...prev,
                                      mealLogs: prev.mealLogs.filter((x) => x.id !== m.id),
                                    }));
                                    setToast({ text: "Deleted meal entry.", tone: "info" });
                                  }}
                                >
                                  Delete
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>

            {/* Quick Global & Mediterranean Meals */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">American, Mediterranean &amp; Global Athlete Staples</div>
                  <h2 className="cb-title">Quick Meals</h2>
                </div>
              </div>

              <div className="cb-grid-3">
                {quickCombos.map((combo) => (
                  <div key={combo.id} className="cb-diff-row" style={{ justifyContent: "space-between" }}>
                    <div>
                      <strong>{combo.title}</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>
                        {combo.subtitle}
                      </div>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 8,
                      }}
                    >
                      <span style={{ fontSize: "0.79rem", fontWeight: 600 }}>
                        {Math.round(combo.totalNutrients.calories)} kcal ·{" "}
                        <span style={{ color: "var(--macro-protein)" }}>
                          {Math.round(combo.totalNutrients.proteinG)}g P
                        </span>{" "}
                        · {Math.round(combo.totalNutrients.carbsG)}g C
                      </span>
                      <button
                        type="button"
                        className="cb-btn cb-btn-sm cb-btn-primary"
                        onClick={() =>
                          logMealItemsImmediate(combo.items, combo.defaultSlot, combo.title)
                        }
                      >
                        + Log
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Macro Gap Suggestions */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Suggested Portions from Your Saved Foods</div>
                  <h2 className="cb-title">
                    Close Remaining Macros ({remainingKcal} kcal · {remainingProteinG}g P ·{" "}
                    {remainingCarbsG}g C left)
                  </h2>
                </div>
              </div>

              {macroSolverSuggestions.length === 0 ? (
                <p style={{ color: "var(--text-secondary)", fontSize: "0.86rem", margin: 0 }}>
                  Daily calorie and protein targets are met for today.
                </p>
              ) : (
                <div className="cb-grid-3">
                  {macroSolverSuggestions.map((sug) => (
                    <div key={sug.id} className="cb-diff-row">
                      <strong style={{ fontSize: "0.84rem" }}>{sug.label}</strong>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                        {Math.round(sug.totalNutrients.calories)} kcal ·{" "}
                        <strong>{Math.round(sug.totalNutrients.proteinG)}g P</strong> ·{" "}
                        {Math.round(sug.totalNutrients.carbsG)}g C
                      </div>
                      <button
                        type="button"
                        className="cb-btn cb-btn-sm"
                        onClick={() => logMealItemsImmediate(sug.items, "snack", sug.label)}
                      >
                        Log Suggestion
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 4: FOODS & HEVY (CUISINE PACKS + CUSTOM DISH CRUD + SYNC)   */}
        {/* =============================================================== */}
        {activeTab === "pantry_sync" && (
          <div className="cb-grid-2">
            {/* Cuisine Packs & Custom Dish / Food CRUD */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">USDA-Calibrated Cuisines &amp; Custom Dishes</div>
                  <h2 className="cb-title">Food Packs &amp; Saved Dishes</h2>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
                {(
                  [
                    [
                      "global_lifter",
                      "American & Global Gym Staples",
                      "Grilled chicken & rice bowls, sirloin steak & sweet potato, whey isolate, 0% Greek yogurt, protein oats, egg scrambles.",
                    ],
                    [
                      "mediterranean_kitchen",
                      "Mediterranean & Israeli Kitchen",
                      "Chicken shawarma & chopped salad plates, egg shakshuka with whole-wheat pita, hummus, tahini, labneh, baked salmon & quinoa.",
                    ],
                    [
                      "plant_lifter",
                      "Plant-Based Global Staples",
                      "Crispy tofu & edamame bowls, seared tempeh & quinoa, Mediterranean lentil & chickpea stew, pea-rice protein.",
                    ],
                  ] as const
                ).map(([pid, title, desc]) => {
                  const active = appState.profile.activePantryPacks.includes(pid);
                  return (
                    <div key={pid} className="cb-diff-row">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>{title}</strong>
                        <button
                          type="button"
                          className={`cb-btn cb-btn-sm ${active ? "cb-btn-primary" : ""}`}
                          onClick={() => togglePantryPack(pid)}
                        >
                          {active ? "Enabled" : "Enable"}
                        </button>
                      </div>
                      <div style={{ fontSize: "0.77rem", color: "var(--text-muted)" }}>{desc}</div>
                    </div>
                  );
                })}
              </div>

              {/* Add Custom Dish / Food */}
              <div className="cb-diff-row" style={{ marginBottom: 14 }}>
                <strong style={{ fontSize: "0.84rem" }}>Add Custom Dish or Food</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <input
                    type="text"
                    className="cb-input"
                    style={{ flex: 1, minWidth: 160 }}
                    placeholder="Dish name (e.g., Turkey Pita Wrap)"
                    value={customFoodName}
                    onChange={(e) => setCustomFoodName(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    style={{ width: 88 }}
                    placeholder="Grams"
                    value={customFoodServingG}
                    onChange={(e) => setCustomFoodServingG(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <input
                    type="number"
                    className="cb-input"
                    style={{ width: 84 }}
                    placeholder="kcal"
                    value={customFoodKcal}
                    onChange={(e) => setCustomFoodKcal(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    style={{ width: 84 }}
                    placeholder="Prot (g)"
                    value={customFoodProtein}
                    onChange={(e) => setCustomFoodProtein(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    style={{ width: 84 }}
                    placeholder="Carb (g)"
                    value={customFoodCarbs}
                    onChange={(e) => setCustomFoodCarbs(e.target.value)}
                  />
                  <input
                    type="number"
                    className="cb-input"
                    style={{ width: 80 }}
                    placeholder="Fat (g)"
                    value={customFoodFat}
                    onChange={(e) => setCustomFoodFat(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cb-btn cb-btn-sm cb-btn-primary"
                    onClick={handleAddCustomFood}
                  >
                    + Save Dish
                  </button>
                </div>
              </div>

              {/* Barcode Lookup */}
              <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
                <input
                  type="text"
                  className="cb-input"
                  style={{ flex: 1 }}
                  placeholder="Lookup barcode (EAN / UPC)"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                />
                <button
                  type="button"
                  className="cb-btn cb-btn-sm"
                  onClick={async () => {
                    if (!barcodeInput.trim()) return;
                    const res = await fetch("/api/lookup-barcode", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ barcode: barcodeInput.trim() }),
                    });
                    const json = (await res.json()) as {
                      ok?: boolean;
                      error?: string;
                      draft?: {
                        brandName: string;
                        productName: string;
                        servingLabel: string;
                        servingGrams: number;
                        barcode?: string;
                        nutrientsPer100g: CutBulkAppState["brands"][number]["nutrientsPer100g"];
                      };
                    };
                    if (!res.ok || !json.ok || !json.draft) {
                      setToast({ text: json.error || "Barcode not found", tone: "warn" });
                      return;
                    }
                    const d = json.draft;
                    updateState((prev) => ({
                      ...prev,
                      brands: [
                        {
                          id: `br_${Date.now()}`,
                          householdId: prev.profile.kitchenId,
                          brandName: d.brandName,
                          productName: d.productName,
                          category: "protein",
                          barcode: d.barcode,
                          servingLabel: d.servingLabel,
                          servingGrams: d.servingGrams,
                          nutrientsPer100g: d.nutrientsPer100g,
                          updatedAt: new Date().toISOString(),
                        },
                        ...prev.brands,
                      ],
                    }));
                    setBarcodeInput("");
                    setToast({ text: `Added ${d.brandName} ${d.productName}.`, tone: "ok" });
                  }}
                >
                  Add Barcode
                </button>
              </div>

              {/* Saved Dishes & Foods List (Edit / Delete) */}
              <div className="cb-eyebrow" style={{ marginBottom: 6 }}>
                Saved Foods &amp; Custom Dishes ({appState.brands.length + appState.recipes.length})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 340, overflowY: "auto" }}>
                {appState.brands.map((b) => {
                  const factor = b.servingGrams / 100;
                  const isEd = editingBrandId === b.id;
                  return (
                    <div key={b.id} className="cb-diff-row" style={{ padding: "8px 10px" }}>
                      {isEd ? (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          <input
                            type="text"
                            className="cb-input"
                            style={{ flex: 1, minWidth: 140 }}
                            value={editBrandName}
                            onChange={(e) => setEditBrandName(e.target.value)}
                          />
                          <input
                            type="number"
                            className="cb-input"
                            style={{ width: 68 }}
                            value={editBrandGrams}
                            onChange={(e) => setEditBrandGrams(e.target.value)}
                          />
                          <input
                            type="number"
                            className="cb-input"
                            style={{ width: 68 }}
                            value={editBrandKcal}
                            onChange={(e) => setEditBrandKcal(e.target.value)}
                          />
                          <input
                            type="number"
                            className="cb-input"
                            style={{ width: 64 }}
                            value={editBrandProtein}
                            onChange={(e) => setEditBrandProtein(e.target.value)}
                          />
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm cb-btn-primary"
                            onClick={() => saveEditedBrand(b.id)}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm"
                            onClick={() => setEditingBrandId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <div style={{ fontSize: "0.79rem" }}>
                            <strong>{b.productName}</strong>{" "}
                            <span style={{ color: "var(--text-muted)" }}>({b.servingGrams}g)</span>
                            <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
                              {Math.round(b.nutrientsPer100g.calories * factor)} kcal ·{" "}
                              {round1(b.nutrientsPer100g.proteinG * factor)}g P ·{" "}
                              {round1(b.nutrientsPer100g.carbsG * factor)}g C ·{" "}
                              {round1(b.nutrientsPer100g.fatG * factor)}g F
                            </div>
                          </div>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm"
                              onClick={() => startEditingBrand(b)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="cb-btn cb-btn-sm cb-btn-danger"
                              onClick={() => {
                                updateState((prev) => ({
                                  ...prev,
                                  brands: prev.brands.filter((x) => x.id !== b.id),
                                }));
                                setToast({ text: `Removed "${b.productName}".`, tone: "info" });
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {appState.recipes.map((r) => (
                  <div key={r.id} className="cb-diff-row" style={{ padding: "8px 10px" }}>
                    {editingRecipeId === r.id ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          type="text"
                          className="cb-input"
                          style={{ flex: 1 }}
                          value={editRecipeName}
                          onChange={(e) => setEditRecipeName(e.target.value)}
                        />
                        <button
                          type="button"
                          className="cb-btn cb-btn-sm cb-btn-primary"
                          onClick={() => {
                            updateState((prev) => ({
                              ...prev,
                              recipes: prev.recipes.map((x) =>
                                x.id === r.id ? { ...x, name: editRecipeName.trim() || x.name } : x
                              ),
                            }));
                            setEditingRecipeId(null);
                            setToast({ text: "Updated recipe name.", tone: "ok" });
                          }}
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ fontSize: "0.79rem" }}>
                          <strong>{r.name}</strong>
                          <div style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>
                            {Math.round(r.totalBatchNutrients.calories)} kcal ·{" "}
                            {Math.round(r.totalBatchNutrients.proteinG)}g P ·{" "}
                            {Math.round(r.totalBatchNutrients.carbsG)}g C
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm"
                            onClick={() => {
                              setEditingRecipeId(r.id);
                              setEditRecipeName(r.name);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm cb-btn-danger"
                            onClick={() => {
                              updateState((prev) => ({
                                ...prev,
                                recipes: prev.recipes.filter((x) => x.id !== r.id),
                              }));
                              setToast({ text: `Removed "${r.name}".`, tone: "info" });
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Hevy Account Sync, Photo Analysis Settings & Data Controls */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Account Connection &amp; Privacy</div>
                  <h2 className="cb-title">Hevy Sync &amp; Settings</h2>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="cb-diff-row">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <strong>Hevy OAuth 2.0</strong>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                        Connects Free and Pro Hevy accounts for automatic workout, routine, and bodyweight sync.
                      </div>
                    </div>
                    <a href="/api/hevy/oauth/start" className="cb-btn cb-btn-sm cb-btn-primary">
                      {hevyConnected ? "Reconnect Hevy" : "Connect Hevy"}
                    </a>
                  </div>

                  <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                    <input
                      type="password"
                      className="cb-input"
                      style={{ flex: 1 }}
                      placeholder="Optional: Personal Hevy Pro API Key"
                      value={devApiKey}
                      onChange={(e) => setDevApiKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cb-btn cb-btn-sm"
                      disabled={!devApiKey.trim() || hevySyncing}
                      onClick={() => void handleHevySync()}
                    >
                      Sync Key
                    </button>
                  </div>
                </div>

                <div className="cb-diff-row">
                  <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, cursor: "pointer" }}>
                    <div>
                      <strong>Opt-In 800×800 Workout Summary Image</strong>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                        Off by default. Posts workout volume and macro summary graphic only when enabled and workout has &lt;3 images.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={appState.phaseConfig.optInWorkoutShareCard}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          phaseConfig: {
                            ...prev.phaseConfig,
                            optInWorkoutShareCard: e.target.checked,
                          },
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="cb-diff-row">
                  <strong>Photo Recognition Mode</strong>
                  <select
                    className="cb-select"
                    value={aiMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as ClientAiMode;
                      setAiMode(nextMode);
                      if (typeof window !== "undefined") {
                        window.localStorage.setItem(
                          CUTBULK_NAMESPACE.localStorage.byokAi,
                          JSON.stringify({ mode: nextMode, key: byokKey })
                        );
                      }
                    }}
                  >
                    <option value="server_shield">
                      Automatic (Cloud Vision when signed in + USDA Offline Engine)
                    </option>
                    <option value="offline_zero">
                      Offline Only (100% On-Device USDA Food Matcher)
                    </option>
                    <option value="byok_gemini">Own Gemini API Key (Stored in Browser)</option>
                    <option value="byok_openai">Own OpenAI API Key (Stored in Browser)</option>
                  </select>

                  {(aiMode === "byok_gemini" || aiMode === "byok_openai") && (
                    <input
                      type="password"
                      className="cb-input"
                      placeholder="Paste API key (stored locally in your browser)"
                      value={byokKey}
                      onChange={(e) => {
                        setByokKey(e.target.value);
                        if (typeof window !== "undefined") {
                          window.localStorage.setItem(
                            CUTBULK_NAMESPACE.localStorage.byokAi,
                            JSON.stringify({ mode: aiMode, key: e.target.value })
                          );
                        }
                      }}
                    />
                  )}
                </div>

                <div className="cb-diff-row">
                  <div style={{ fontSize: "0.77rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    <strong>Data &amp; Privacy:</strong> All expenditure, macro, and strength calculations run deterministically in TypeScript. Meal photos stay local and are stripped before cloud sync in isolated{" "}
                    <code>cb_*</code> storage.{" "}
                    <Link href="/privacy" style={{ color: "var(--hevy-cobalt)" }}>
                      Privacy Policy
                    </Link>{" "}
                    ·{" "}
                    <Link href="/terms" style={{ color: "var(--hevy-cobalt)" }}>
                      Terms of Service
                    </Link>
                  </div>
                  <button
                    type="button"
                    className="cb-btn cb-btn-danger cb-btn-sm"
                    onClick={() => void handleDisconnectAndPurge()}
                  >
                    Disconnect Hevy &amp; Delete Synced Data
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="cb-mobile-nav" aria-label="Mobile navigation">
        {(
          [
            ["phase_hub", "Overview"],
            ["routine_ai", "Routines"],
            ["fuel_log", "Nutrition"],
            ["pantry_sync", "Foods & Hevy"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="cb-mobile-nav-btn"
            data-active={activeTab === id}
            onClick={() => setActiveTab(id)}
          >
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* 800x800 Workout Summary Card Preview Modal */}
      {sharePreviewUrl && (
        <div className="cb-modal-backdrop" onClick={() => setSharePreviewUrl(null)}>
          <div className="cb-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <strong>800×800 Hevy Workout Summary Image</strong>
              <button
                type="button"
                className="cb-btn cb-btn-sm"
                onClick={() => setSharePreviewUrl(null)}
              >
                Close
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={sharePreviewUrl}
              alt="800x800 Workout Summary Card"
              style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border-line)" }}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
              <a
                href={sharePreviewUrl}
                download="cutbulk-hevy-summary-800x800.png"
                className="cb-btn"
              >
                Download PNG
              </a>
              {hevyConnected && !isDemoMode && shareWorkoutId && (
                <button
                  type="button"
                  className="cb-btn cb-btn-primary"
                  disabled={shareLoading}
                  onClick={() => void handlePreviewShareCard(shareWorkoutId, true)}
                >
                  Attach to Hevy Workout
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Install App Modal */}
      {showInstallModal && (
        <div className="cb-modal-backdrop" onClick={() => setShowInstallModal(false)}>
          <div className="cb-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <strong>Install CutBulk (Phone &amp; Desktop)</strong>
              <button
                type="button"
                className="cb-btn cb-btn-sm"
                onClick={() => setShowInstallModal(false)}
              >
                Close
              </button>
            </div>
            <div style={{ fontSize: "0.86rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
              {isStandalonePwa ? (
                <p style={{ color: "var(--shield-emerald)", fontWeight: 600 }}>
                  CutBulk is running in installed standalone app mode.
                </p>
              ) : deferredInstallPrompt ? (
                <div style={{ marginBottom: 12 }}>
                  <button
                    type="button"
                    className="cb-btn cb-btn-primary"
                    onClick={() => {
                      void (async () => {
                        await deferredInstallPrompt.prompt();
                        await deferredInstallPrompt.userChoice.catch(() => null);
                        setDeferredInstallPrompt(null);
                      })();
                    }}
                  >
                    Install App Now
                  </button>
                </div>
              ) : null}
              <p>
                <strong>Desktop Chrome / Edge:</strong> Click the install icon in the address bar
                (or ⋮ → <strong>Cast, save, and share → Install CutBulk</strong>).
              </p>
              <p>
                <strong>iPhone / iPad (Safari):</strong> Tap <em>Share</em> →{" "}
                <strong>Add to Home Screen</strong>.
              </p>
              <p>
                <strong>Android:</strong> Tap the Chrome menu (⋮) → <strong>Install App</strong>, or install via our Android build (`com.cutbulkai.hevy`).
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

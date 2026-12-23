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
  createCleanAppState,
  getPantryPackBundle,
  solveMacroGapFromPantry,
} from "@cutbulk/nutrition-engine";
import {
  analyzeCompoundExerciseHistory,
  analyzeWorkoutNotesAgainst36hNutrients,
  applyCutShieldTrimToRoutine,
  auditWeeklyMuscleVolume,
  classifyHevyWorkoutDemand,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
  computeEwmaWeightSeries,
  convertRoutinesForPhase,
  createSampleDemoState,
  evaluatePhaseHealth,
  SAMPLE_DEMO_REFERENCE_DATE_KEY,
  type SampleDemoScenario,
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
  formatWeight,
  kgToLbs,
  lbsToKg,
  round1,
  toLocalDateKey,
  type CutBulkAppState,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyRoutine,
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
type RoutineSubMode = "convert" | "architect" | "snapshots";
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
  // HTMLCanvasElement re-encoding automatically strips EXIF GPS metadata & caps size <140 KB!
  return canvas.toDataURL("image/jpeg", 0.76);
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
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [hevyConnected, setHevyConnected] = useState<boolean>(false);
  const [hevySyncing, setHevySyncing] = useState<boolean>(false);
  const [devApiKey, setDevApiKey] = useState<string>("");
  const [toast, setToast] = useState<{ text: string; tone?: "info" | "warn" | "ok" } | null>(
    null
  );

  // Weigh-in input
  const [weightInputVal, setWeightInputVal] = useState<string>("");

  // Routine AI state
  const [convertTargetPhase, setConvertTargetPhase] = useState<PhaseType>("cut");
  const [syncRoutineMode, setSyncRoutineMode] = useState<"create_folder" | "update_in_place">(
    "update_in_place"
  );
  const [showPayloadJson, setShowPayloadJson] = useState<boolean>(false);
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

  // Fuel Log & AI Vision state
  const [mealSlot, setMealSlot] = useState<MealSlot>("post_workout");
  const [mealHintText, setMealHintText] = useState<string>(
    "1.5 scoops whey isolate + 200g cooked jasmine rice + 1 banana"
  );
  const [mealPhotoDataUrl, setMealPhotoDataUrl] = useState<string | undefined>(undefined);
  const [draftItems, setDraftItems] = useState<MealLogItem[]>([]);
  const [draftReason, setDraftReason] = useState<string>("");
  const [analyzingMeal, setAnalyzingMeal] = useState<boolean>(false);
  const [aiMode, setAiMode] = useState<ClientAiMode>("server_shield");
  const [byokKey, setByokKey] = useState<string>("");
  const [barcodeInput, setBarcodeInput] = useState<string>("");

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

  // Bootstrap: check if returning from Hevy OAuth or existing authenticated session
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

        // Trigger fresh Hevy bootstrap sync if returning from OAuth redirect or empty workouts
        const params = new URLSearchParams(window.location.search);
        if (params.get("hevy_connected") === "1" || base.hevyRoutines.length === 0) {
          void handleHevySync(base);
        }
      } catch {
        // Stay cleanly in Sample Demo Mode
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced local + cloud persistence (NEVER writes to Firestore during Sample Demo Mode!)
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
    const labelMap: Record<SampleDemoScenario, string> = {
      baseline_cut: "Loaded 30-Day Baseline Cut (Week 4 · 99.6% Strength Retained).",
      heavy_leg_webhook:
        "Simulated Heavy Leg Hevy Webhook: +Carb Shift applied & 36h cramp/flatness note diagnosed!",
      cut_shield_alert:
        "Simulated Cut Shield Alert: -1.02% BW/wk + Bench/Row rep drop-off -> 1-Tap Routine Trim ready!",
      lean_bulk_unlock:
        "Switched to Lean Bulk Week 6 (+0.24% BW/wk): Bulk Governor unlocked +1 priority hypertrophy set!",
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
        text: `Synced ${next.hevyWorkouts.length} workouts, ${next.hevyRoutines.length} routines & ${next.scaleEntries.length} weigh-ins from Hevy!`,
        tone: "ok",
      });
    } catch {
      setToast({ text: "Network error while syncing with Hevy.", tone: "warn" });
    } finally {
      setHevySyncing(false);
    }
  }

  // -------------------------------------------------------------------------
  // Deterministic Live Telemetry Calculations (@cutbulk/phase-engine)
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
    () =>
      appState.hevyWorkouts.find((w) => toLocalDateKey(w.start_time) === activeDateKey),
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
  // Interactive Actions
  // -------------------------------------------------------------------------

  async function handleLogWeight() {
    const num = Number.parseFloat(weightInputVal);
    if (!Number.isFinite(num) || num <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(num) : num;

    updateState((prev) => {
      const filtered = prev.scaleEntries.filter((e) => e.dateKey !== activeDateKey);
      return {
        ...prev,
        scaleEntries: [
          ...filtered,
          {
            dateKey: activeDateKey,
            weightKg,
            source: "local",
            syncedToHevy: hevyConnected && !isDemoMode,
          },
        ],
      };
    });
    setWeightInputVal("");

    if (!isDemoMode && (hevyConnected || devApiKey)) {
      const res = await fetch("/api/hevy/measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateKey: activeDateKey,
          weightKg,
          devApiKey: devApiKey || undefined,
        }),
      });
      if (res.ok) {
        setToast({
          text: `Logged ${formatWeight(weightKg, unit)} and synced non-destructively to Hevy body_measurements!`,
          tone: "ok",
        });
        return;
      }
    }
    setToast({
      text: `Logged ${formatWeight(weightKg, unit)} into 7-day EWMA Scale Trend.`,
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
          .map((d) => `${d.exerciseTitle}: ${d.beforeWorkingSets} -> ${d.afterWorkingSets} working sets`),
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
      text: `Cut Shield applied: trimmed ${snapshotsCreated.length} fatiguing routine(s), raised Safe Deficit Ceiling (-0.55% BW/wk), and saved 1-Tap Undo Snapshot!`,
      tone: "ok",
    });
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
          folderTitle: `[CutBulk AI · ${convertTargetPhase.toUpperCase()}]`,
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
          ? "Synced in-place to Hevy (Free 4-routine cap guard active) with 1-Tap Undo Snapshot!"
          : `Synced ${plans.length} phase-calibrated routine(s) directly to Hevy!`,
        tone: "ok",
      });
      return;
    }

    // Instant Demo Mode preview mutation + Undo Snapshot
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
            (d) => `${d.exerciseTitle}: ${d.beforeWorkingSets} -> ${d.afterWorkingSets} sets (${d.afterRepRange})`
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
      text: `Applied ${plans.length} ${plans[0]?.targetPhase ?? ""} routine(s) with 1-Tap Undo Snapshot!`,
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
    setToast({ text: `Restored '${snap.routineTitle}' to exact pre-change sets & notes!`, tone: "ok" });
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
          setToast({ text: json.reasoningSummary || "Generated catalog-verified split!", tone: "ok" });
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

  function logMealItemsImmediate(items: MealLogItem[], slot: MealSlot = mealSlot, label?: string) {
    if (!items.length) return;
    const meal: MealLog = {
      id: `meal_${Date.now()}`,
      userId: appState.profile.userId,
      dateKey: activeDateKey,
      loggedAt: new Date().toISOString(),
      mealSlot: slot,
      photoDataUrl: mealPhotoDataUrl,
      items,
      totalNutrients: aggregateMealNutrients(items),
    };
    updateState((prev) => ({
      ...prev,
      mealLogs: [meal, ...prev.mealLogs],
      habits: updateHabitsFromMeal(prev.habits, meal),
    }));
    setDraftItems([]);
    setMealPhotoDataUrl(undefined);
    setToast({
      text: `Logged ${label ?? `${items.length} item(s)`} (+${Math.round(meal.totalNutrients.calories)} kcal · +${Math.round(meal.totalNutrients.proteinG)}g P)!`,
      tone: "ok",
    });
  }

  async function handleAnalyzeMealDraft() {
    setAnalyzingMeal(true);
    try {
      const payload = {
        userId: appState.profile.userId,
        mealSlot,
        imageBase64: mealPhotoDataUrl,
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
          phaseLabel: `${appState.phaseConfig.phaseType.replace("_", " ").toUpperCase()} · AUTOPILOT`,
          tonnageText:
            unit === "lbs"
              ? `${Math.round(kgToLbs(demand.tonnageKg)).toLocaleString("en-US")} LBS`
              : `${Math.round(demand.tonnageKg).toLocaleString("en-US")} KG`,
          setsCount,
          liftDayCarbBumpText: `${dailyFuel.liftDayDeltaKcal >= 0 ? "+" : ""}${dailyFuel.liftDayDeltaKcal} KCAL CARB SHIFT`,
          netTargetText: `${dailyFuel.netTargetKcal} KCAL · ${Math.round(dailyFuel.targets.proteinG)}G PROTEIN`,
          strengthRetentionPct: phaseDecision.strengthRetentionPct,
          shieldStatusText:
            phaseDecision.status === "cut_shield_alert"
              ? "CUT SHIELD: VOLUME TRIMMED"
              : "CUT SHIELD: STRENGTH PROTECTED",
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
        setToast({ text: "Uploaded 800x800 telemetry graphic to your Hevy workout!", tone: "ok" });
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
      for (const pid of safePacks) {
        const bundle = getPantryPackBundle(pid, prev.profile.kitchenId);
        for (const u of bundle.utensils) utMap.set(u.id, u);
        for (const b of bundle.brands) brMap.set(b.id, b);
        for (const r of bundle.recipes) recMap.set(r.id, r);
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
      text: "Disconnected Hevy and permanently purged cb_hevy_tokens, webhooks, and cloud snapshots.",
      tone: "info",
    });
  }

  const kcalPct = Math.min(
    100,
    Math.round((todayConsumed.calories / Math.max(1, dailyFuel.netTargetKcal)) * 100)
  );
  const ringCircumference = 2 * Math.PI * 58;
  const ringDashoffset = ringCircumference * (1 - kcalPct / 100);

  const weeklyRateDisplay =
    unit === "lbs"
      ? `${tdeeEstimate.weeklyWeightChangeKg >= 0 ? "+" : ""}${round1(kgToLbs(tdeeEstimate.weeklyWeightChangeKg))} lbs/wk (${tdeeEstimate.weeklyWeightChangePctBW >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangePctBW}% BW)`
      : `${tdeeEstimate.weeklyWeightChangeKg >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangeKg.toFixed(2)} kg/wk (${tdeeEstimate.weeklyWeightChangePctBW >= 0 ? "+" : ""}${tdeeEstimate.weeklyWeightChangePctBW}% BW)`;

  return (
    <div className="cb-shell">
      {/* Persistent Top Telemetry Bar */}
      <header className="cb-topbar">
        <div className="cb-topbar-inner">
          <div className="cb-brand-row">
            <span className="cb-brand-mark">
              <span
                style={{
                  width: 11,
                  height: 11,
                  borderRadius: "50%",
                  background: "var(--hevy-cobalt)",
                  boxShadow: "0 0 12px var(--hevy-cobalt)",
                }}
              />
              CutBulk AI
            </span>
            <span className="cb-phase-pill" data-phase={appState.phaseConfig.phaseType}>
              {appState.phaseConfig.phaseType === "cut"
                ? "Cut Phase"
                : appState.phaseConfig.phaseType === "lean_bulk"
                  ? "Lean Bulk"
                  : "Recomp"}{" "}
              · Target {appState.phaseConfig.targetWeeklyRatePctBW > 0 ? "+" : ""}
              {appState.phaseConfig.targetWeeklyRatePctBW}% BW/wk
            </span>
            <a
              href="https://www.hevyapp.com/?utm_source=cutbulk_ai&utm_medium=badge&utm_campaign=works-with-hevy"
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: "inline-flex", alignItems: "center" }}
              title="Works with Hevy"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://developers.hevy.com/badges/works-with-hevy-${theme === "dark" ? "dark" : "light"}.svg`}
                alt="Works with Hevy"
                width={106}
                height={42}
              />
            </a>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
              {theme === "dark" ? "Light UI" : "Dark UI"}
            </button>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() => setShowInstallModal(true)}
            >
              Install App
            </button>

            {hevyConnected && !isDemoMode ? (
              <>
                <span className="cb-badge cb-badge-emerald">
                  Hevy Live · @{appState.profile.hevyUsername ?? "athlete"}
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
              <a href="/api/hevy/oauth/start" className="cb-btn cb-btn-primary">
                Connect with Hevy (OAuth)
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Interactive 10-Second Sample Athlete Demo Bar (0 Firestore Reads/Writes!) */}
      <div className="cb-demo-bar">
        <div className="cb-demo-bar-inner">
          <div>
            <strong>
              {isDemoMode
                ? "30-Day Interactive Sample Athlete Demo (Zero-Auth Sandbox):"
                : "Live Hevy Account Active — Test Demo Scenarios Anytime:"}
            </strong>{" "}
            <span style={{ color: "var(--text-secondary)" }}>
              Click any scenario to inspect real-time TDEE, Carb Shift &amp; Cut Shield math:
            </span>
          </div>
          <div className="cb-demo-triggers">
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "baseline_cut" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("baseline_cut")}
            >
              1. Baseline Cut Wk 4
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "heavy_leg_webhook" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("heavy_leg_webhook")}
            >
              2. Simulate Heavy Leg Webhook
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "cut_shield_alert" ? "cb-btn-amber" : ""}`}
              onClick={() => switchDemoScenario("cut_shield_alert")}
            >
              3. Trigger Cut Shield Alert
            </button>
            <button
              type="button"
              className={`cb-btn cb-btn-sm ${isDemoMode && demoScenario === "lean_bulk_unlock" ? "cb-btn-primary" : ""}`}
              onClick={() => switchDemoScenario("lean_bulk_unlock")}
            >
              4. Lean Bulk (+1 Set Unlock)
            </button>
          </div>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div style={{ maxWidth: 1240, margin: "12px auto 0", padding: "0 20px" }}>
          <div
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              fontSize: "0.85rem",
              background:
                toast.tone === "warn"
                  ? "var(--warn-amber-glow)"
                  : "var(--shield-emerald-glow)",
              border: `1px solid ${toast.tone === "warn" ? "var(--warn-amber)" : "var(--shield-emerald)"}`,
            }}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              className="cb-btn cb-btn-sm"
              onClick={() => setToast(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Desktop Navigation Tabs */}
      <nav className="cb-desktop-tabs" aria-label="Primary sections">
        {(
          [
            ["phase_hub", "1. Phase Hub (TDEE & Cut Shield)"],
            ["routine_ai", "2. Routine AI (Create & Convert Hevy Splits)"],
            ["fuel_log", "3. Fuel Log (<10s Lifter Meals)"],
            ["pantry_sync", "4. Pantry, Hevy Sync & Privacy"],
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
        {/* TAB 1: PHASE HUB                                                */}
        {/* =============================================================== */}
        {activeTab === "phase_hub" && (
          <>
            <div className="cb-grid-2">
              {/* Card A: Today's Net Fuel Ring */}
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Scale-Calibrated Fuel Autopilot</div>
                    <h2 className="cb-title">Today&apos;s Net Macro Target ({activeDateKey})</h2>
                  </div>
                  <span className="cb-badge cb-badge-cobalt">
                    {dailyFuel.demandTier === "high_glycogen"
                      ? "Heavy Glycogen Lift Day"
                      : dailyFuel.demandTier === "standard_compound"
                        ? "Compound Lift Day"
                        : dailyFuel.demandTier === "accessory"
                          ? "Accessory Lift Day"
                          : "Recovery Rest Day"}
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
                  <svg width={142} height={142} viewBox="0 0 142 142">
                    <circle
                      cx={71}
                      cy={71}
                      r={58}
                      fill="none"
                      stroke="var(--bg-subtle)"
                      strokeWidth={12}
                    />
                    <circle
                      cx={71}
                      cy={71}
                      r={58}
                      fill="none"
                      stroke="var(--hevy-cobalt)"
                      strokeWidth={12}
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashoffset}
                      transform="rotate(-90 71 71)"
                    />
                    <text
                      x={71}
                      y={66}
                      textAnchor="middle"
                      fill="var(--text-primary)"
                      fontSize={21}
                      fontWeight={800}
                    >
                      {Math.round(todayConsumed.calories)}
                    </text>
                    <text
                      x={71}
                      y={86}
                      textAnchor="middle"
                      fill="var(--text-muted)"
                      fontSize={11.5}
                      fontWeight={700}
                    >
                      / {dailyFuel.netTargetKcal} kcal
                    </text>
                    <text
                      x={71}
                      y={104}
                      textAnchor="middle"
                      fill="var(--shield-emerald)"
                      fontSize={10.5}
                      fontWeight={700}
                    >
                      {remainingKcal} left
                    </text>
                  </svg>

                  <div style={{ flex: 1, minWidth: 210, display: "flex", flexDirection: "column", gap: 10 }}>
                    {[
                      {
                        label: "Protein (Muscle Floor)",
                        cur: todayConsumed.proteinG,
                        max: dailyFuel.targets.proteinG,
                        color: "#10B981",
                      },
                      {
                        label: "Carbs (Hevy Lift Fuel)",
                        cur: todayConsumed.carbsG,
                        max: dailyFuel.targets.carbsG,
                        color: "#3B82F6",
                      },
                      {
                        label: "Fats (Endocrine Floor)",
                        cur: todayConsumed.fatG,
                        max: dailyFuel.targets.fatG,
                        color: "#F59E0B",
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
                    Base Phase: <strong>{dailyFuel.basePhaseKcal} kcal</strong>
                  </span>
                  <span>
                    {dailyFuel.liftDayDeltaKcal >= 0 ? "+" : "−"} Hevy Day Shift:{" "}
                    <strong style={{ color: "var(--hevy-cobalt)" }}>
                      {dailyFuel.liftDayDeltaKcal >= 0 ? "+" : ""}
                      {dailyFuel.liftDayDeltaKcal} kcal
                    </strong>
                  </span>
                  <span>
                    = <strong>{dailyFuel.netTargetKcal} kcal Net</strong>
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>
                    (Rest days: {dailyFuel.restDayTargetKcal} kcal · 7d sum locked at{" "}
                    {dailyFuel.weeklyTotalKcalInvariant.toLocaleString("en-US")} kcal)
                  </span>
                </div>

                {tdeeEstimate.suspectedPartialDateKeys.length > 0 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "var(--hevy-cobalt-glow)",
                      border: "1px solid var(--border-bright)",
                      fontSize: "0.78rem",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span>
                      <strong>Partial-Log TDEE Shield Active:</strong> Half-logged day(s) (
                      {tdeeEstimate.suspectedPartialDateKeys.join(", ")}) auto-imputed neutrally so
                      your {Math.round(tdeeEstimate.estimatedTdeeKcal)} kcal TDEE didn&apos;t crash.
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
                      Mark Day Complete Fasting
                    </button>
                  </div>
                )}
              </section>

              {/* Card B: Cut Shield / Bulk Governor */}
              <section
                className={`cb-card ${
                  phaseDecision.status === "cut_shield_alert"
                    ? "cb-card-alert"
                    : phaseDecision.status === "bulk_unlock_volume"
                      ? "cb-card-bulk"
                      : "cb-card-protected"
                }`}
              >
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Hevy Strength × Volume Maintenance</div>
                    <h2 className="cb-title">{phaseDecision.headline}</h2>
                  </div>
                  <span
                    className={`cb-badge ${
                      phaseDecision.status === "cut_shield_alert"
                        ? "cb-badge-amber"
                        : "cb-badge-emerald"
                    }`}
                  >
                    {phaseDecision.strengthRetentionPct.toFixed(1)}% e1RM Retained
                  </span>
                </div>

                <p style={{ margin: "0 0 12px", fontSize: "0.86rem", color: "var(--text-secondary)" }}>
                  {phaseDecision.rationale}
                </p>

                {tdeeEstimate.recompSignal.detected && (
                  <div style={{ marginBottom: 10 }}>
                    <span className="cb-badge cb-badge-emerald">
                      Recomp Signal: {tdeeEstimate.recompSignal.summary}
                    </span>
                  </div>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 14 }}>
                  {compoundDiagnostics.slice(0, 4).map((diag) => (
                    <div
                      key={diag.exerciseTemplateId}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "7px 10px",
                        borderRadius: 8,
                        background: "var(--bg-elevated)",
                        fontSize: "0.8rem",
                      }}
                    >
                      <span>
                        <strong>{diag.exerciseTitle}</strong>{" "}
                        <span style={{ color: "var(--text-muted)" }}>
                          (e1RM {formatWeight(diag.latestE1rmKg, unit)})
                        </span>
                      </span>
                      <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span style={{ color: "var(--text-muted)" }}>
                          Drop-off: {Math.round(diag.latestFatigueDropOffRatio * 100)}%
                        </span>
                        <span
                          className={`cb-badge ${
                            diag.status === "dipping" ? "cb-badge-amber" : "cb-badge-emerald"
                          }`}
                        >
                          {diag.e1rmDeltaPct >= 0 ? "+" : ""}
                          {diag.e1rmDeltaPct}%
                        </span>
                      </span>
                    </div>
                  ))}
                </div>

                {phaseDecision.status === "cut_shield_alert" && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="cb-btn cb-btn-amber"
                      onClick={() => void handleApplyCutShieldAction()}
                    >
                      1-Tap Protect Strength (Trim 1 Late Junk Set + Safe Deficit Bump)
                    </button>
                    <button
                      type="button"
                      className="cb-btn"
                      onClick={() => {
                        setActiveTab("routine_ai");
                        setRoutineSubMode("convert");
                      }}
                    >
                      Inspect Routine Diff
                    </button>
                  </div>
                )}

                {phaseDecision.status === "bulk_unlock_volume" && (
                  <button
                    type="button"
                    className="cb-btn cb-btn-primary"
                    onClick={() => {
                      setConvertTargetPhase("lean_bulk");
                      setActiveTab("routine_ai");
                      setRoutineSubMode("convert");
                    }}
                  >
                    Allocate +1 Surplus Hypertrophy Set in Routine AI →
                  </button>
                )}
              </section>
            </div>

            {/* 30-Day EWMA Scale Trend vs Adaptive TDEE Chart + Quick Weigh-In */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Zero-Smartwatch Expenditure Engine</div>
                  <h2 className="cb-title">
                    30-Day Hevy Scale Trend ({formatWeight(tdeeEstimate.currentTrendWeightKg, unit)}
                    ) vs. True TDEE
                  </h2>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    type="number"
                    step="0.1"
                    placeholder={`Today (${unit})`}
                    value={weightInputVal}
                    onChange={(e) => setWeightInputVal(e.target.value)}
                    className="cb-input"
                    style={{ width: 132 }}
                  />
                  <button
                    type="button"
                    className="cb-btn cb-btn-primary"
                    onClick={() => void handleLogWeight()}
                  >
                    Log &amp; Sync to Hevy
                  </button>
                </div>
              </div>

              <ScaleTdeeChart
                series={ewmaSeries}
                unit={unit}
                estimatedTdeeKcal={tdeeEstimate.estimatedTdeeKcal}
                weeklyRateText={weeklyRateDisplay}
              />
            </section>

            {/* Recent Hevy Workouts, Note-to-Nutrition Link & 800x800 Share Card */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Real-Time Hevy Webhook Telemetry</div>
                  <h2 className="cb-title">Recent Synced Hevy Sessions &amp; Note Diagnostics</h2>
                </div>
                <button
                  type="button"
                  className="cb-btn cb-btn-sm"
                  disabled={shareLoading}
                  onClick={() => void handlePreviewShareCard(appState.hevyWorkouts[0]?.id, false)}
                >
                  {shareLoading ? "Rendering PNG…" : "Preview 800×800 Hevy Feed Card"}
                </button>
              </div>

              {latestNoteDiagnostic && (
                <div
                  style={{
                    marginBottom: 14,
                    padding: "12px 14px",
                    borderRadius: 10,
                    background: "var(--warn-amber-glow)",
                    border: "1px solid var(--warn-amber)",
                    fontSize: "0.84rem",
                  }}
                >
                  <strong>
                    Note-to-Nutrition Link ({latestNoteDiagnostic.workoutTitle} — matched:{" "}
                    {latestNoteDiagnostic.matchedKeywords.map((k) => `"${k}"`).join(", ")}):
                  </strong>{" "}
                  {latestNoteDiagnostic.summary}
                </div>
              )}

              <div className="cb-grid-3">
                {appState.hevyWorkouts.slice(0, 3).map((w) => {
                  const d = classifyHevyWorkoutDemand(w, templatesById);
                  return (
                    <div key={w.id} className="cb-diff-row">
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <strong>{w.title}</strong>
                        <span className="cb-badge cb-badge-cobalt">{d.tier.replace("_", " ")}</span>
                      </div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
                        Date: {w.start_time.slice(0, 10)} · Tonnage:{" "}
                        <strong>{formatWeight(d.tonnageKg, unit, 0)}</strong> ·{" "}
                        {w.exercises.length} exercises
                      </div>
                      {w.description && (
                        <div style={{ fontSize: "0.77rem", color: "var(--text-muted)" }}>
                          Note: &ldquo;{w.description}&rdquo;
                        </div>
                      )}
                      <div style={{ marginTop: 4 }}>
                        <button
                          type="button"
                          className="cb-btn cb-btn-sm"
                          onClick={() => void handlePreviewShareCard(w.id, false)}
                        >
                          800×800 Card
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 2: ROUTINE AI (FLAGSHIP)                                    */}
        {/* =============================================================== */}
        {activeTab === "routine_ai" && (
          <>
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Hevy Routine Creation &amp; Phase Maintenance</div>
                  <h2 className="cb-title">
                    AI Cut &amp; Bulk Routine Coach (100% Verified Hevy Template IDs)
                  </h2>
                </div>
                <div className="cb-pill-group">
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "convert"}
                    onClick={() => setRoutineSubMode("convert")}
                  >
                    Mode A: Convert My Hevy Routines
                  </button>
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "architect"}
                    onClick={() => setRoutineSubMode("architect")}
                  >
                    Mode B: Build New Phase Split
                  </button>
                  <button
                    type="button"
                    className="cb-pill-choice"
                    data-selected={routineSubMode === "snapshots"}
                    onClick={() => setRoutineSubMode("snapshots")}
                  >
                    Mode C: Undo Snapshots ({appState.routineSnapshots.length})
                  </button>
                </div>
              </div>

              {/* Weekly Muscle Volume Landmarks Heatmap */}
              <div style={{ marginBottom: 18 }}>
                <div className="cb-eyebrow" style={{ marginBottom: 8 }}>
                  Current Weekly Direct Sets vs.{" "}
                  {appState.phaseConfig.phaseType.replace("_", " ").toUpperCase()} Landmarks
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                    gap: 8,
                  }}
                >
                  {muscleVolumeAudit.map((m) => (
                    <div key={m.muscleBucket} className="cb-diff-row">
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <strong style={{ fontSize: "0.84rem" }}>{m.muscleBucket}</strong>
                        <span
                          className={`cb-badge ${
                            m.status === "over_mrv_risk"
                              ? "cb-badge-amber"
                              : m.status === "optimal"
                                ? "cb-badge-emerald"
                                : ""
                          }`}
                        >
                          {m.weeklyDirectSets} sets/wk
                        </span>
                      </div>
                      <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                        Target band: {m.optimalMinSets}–{m.optimalMaxSets} sets
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* MODE A: CONVERT EXISTING HEVY ROUTINES */}
              {routineSubMode === "convert" && (
                <div>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      padding: 14,
                      borderRadius: 12,
                      background: "var(--bg-elevated)",
                      marginBottom: 16,
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>Convert For:</span>
                      {(
                        [
                          ["cut", "Cut (Heavy Tension MEV)"],
                          ["lean_bulk", "Lean Bulk (Hypertrophy MAV)"],
                          ["recomp", "Recomp"],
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
                          setSyncRoutineMode(
                            e.target.value as "create_folder" | "update_in_place"
                          )
                        }
                      >
                        <option value="update_in_place">
                          Update In-Place (Saves 1-Tap Undo Snapshot · Free-Tier 4-Routine Safe)
                        </option>
                        <option value="create_folder" disabled={freeTierWouldExceed4}>
                          Create New [CutBulk AI] Folder in Hevy{" "}
                          {freeTierWouldExceed4 ? "(Requires Hevy Pro >4 routines)" : ""}
                        </option>
                      </select>
                      <button
                        type="button"
                        className="cb-btn cb-btn-sm"
                        onClick={() => setShowPayloadJson((v) => !v)}
                      >
                        {showPayloadJson ? "Hide Hevy JSON" : "Inspect Hevy JSON"}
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
                        Sync Phase Conversion to Hevy
                      </button>
                    </div>
                  </div>

                  <div className="cb-grid-2">
                    {convertedRoutinePlans.map((plan) => (
                      <div key={plan.title} className="cb-diff-row" style={{ padding: 16 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <strong>{plan.title}</strong>
                          <span className="cb-badge cb-badge-cobalt">
                            ~{plan.estimatedDurationMinutes} min
                          </span>
                        </div>
                        {plan.exerciseDiffs.map((d) => (
                          <div
                            key={`${plan.title}_${d.exerciseTemplateId}`}
                            style={{
                              padding: "8px 10px",
                              borderRadius: 8,
                              background: "var(--bg-card)",
                              border: "1px solid var(--border-line)",
                              fontSize: "0.8rem",
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between" }}>
                              <strong>{d.exerciseTitle}</strong>
                              <span>
                                Sets:{" "}
                                <strong>
                                  {d.beforeWorkingSets} → {d.afterWorkingSets}
                                </strong>{" "}
                                · Reps: <strong>{d.afterRepRange}</strong> · Rest {d.restSeconds}s
                              </span>
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 3 }}>
                              {d.changeReason} {d.warmupSetsPreserved > 0 ? `(${d.warmupSetsPreserved} warmup preserved)` : ""}
                            </div>
                          </div>
                        ))}
                        {showPayloadJson && (
                          <pre
                            style={{
                              marginTop: 8,
                              padding: 10,
                              borderRadius: 8,
                              background: "#06090F",
                              color: "#93C5FD",
                              fontSize: 11,
                              overflowX: "auto",
                              maxHeight: 220,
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

              {/* MODE B: BUILD NEW SPLIT FROM SCRATCH */}
              {routineSubMode === "architect" && (
                <div>
                  <div
                    className="cb-diff-row"
                    style={{ padding: 16, marginBottom: 16, gap: 12 }}
                  >
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
                      <div>
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>1. Phase Goal</div>
                        <div className="cb-pill-group">
                          {(["cut", "lean_bulk", "recomp"] as const).map((ph) => (
                            <button
                              key={ph}
                              type="button"
                              className="cb-pill-choice"
                              data-selected={archPhase === ph}
                              onClick={() => setArchPhase(ph)}
                            >
                              {ph === "cut" ? "Cut (MEV)" : ph === "lean_bulk" ? "Lean Bulk (MAV)" : "Recomp"}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>2. Days / Week</div>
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
                        <div className="cb-eyebrow" style={{ marginBottom: 6 }}>3. Session Cap</div>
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
                        4. Priority Muscles (Pick up to 2 for extra volume retention / allocation)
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

                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <input
                        type="text"
                        className="cb-input"
                        style={{ flex: 1, minWidth: 240 }}
                        placeholder="Optional preferences (e.g., Prefer dumbbell press, knee-friendly leg press)"
                        value={archPrefNote}
                        onChange={(e) => setArchPrefNote(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cb-btn cb-btn-primary"
                        disabled={generatingSplit}
                        onClick={() => void handleGenerateArchitectSplit()}
                      >
                        {generatingSplit ? "Architecting Split…" : "Generate Phase Split"}
                      </button>
                      <button
                        type="button"
                        className="cb-btn cb-btn-emerald"
                        onClick={() =>
                          void handleApplyRoutinePlans(
                            generatedPlans,
                            "create_folder",
                            "ai_new_split"
                          )
                        }
                      >
                        Sync Split Folder to Hevy
                      </button>
                    </div>
                  </div>

                  <div className="cb-grid-2">
                    {generatedPlans.map((plan) => (
                      <div key={plan.title} className="cb-diff-row" style={{ padding: 16 }}>
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <strong>{plan.title}</strong>
                          <span className="cb-badge cb-badge-emerald">
                            ~{plan.estimatedDurationMinutes} min
                          </span>
                        </div>
                        {plan.exerciseDiffs.map((d) => (
                          <div
                            key={`${plan.title}_${d.exerciseTemplateId}`}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: "0.81rem",
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "var(--bg-card)",
                            }}
                          >
                            <span>
                              <strong>{d.exerciseTitle}</strong>{" "}
                              <code style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                                [{d.exerciseTemplateId}]
                              </code>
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

              {/* MODE C: SNAPSHOTS & 1-TAP UNDO */}
              {routineSubMode === "snapshots" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {appState.routineSnapshots.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>
                      No routine mutations yet. Whenever Routine AI or Cut Shield modifies an existing
                      Hevy routine, an immutable snapshot appears here for 1-tap restoration.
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
                            <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                              {snap.createdAt.replace("T", " ").slice(0, 19)} UTC
                            </span>
                          </div>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm cb-btn-primary"
                            onClick={() => void handleRestoreSnapshot(snap)}
                          >
                            {snap.restoredAt ? "Restored ✓ (Restore Again)" : "1-Tap Restore in Hevy"}
                          </button>
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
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
        {/* TAB 3: FUEL LOG (<10s LIFTER MEALS)                             */}
        {/* =============================================================== */}
        {activeTab === "fuel_log" && (
          <>
            {/* 1-Tap Lifter Combos */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">10-Second Daily Nutrition Routine</div>
                  <h2 className="cb-title">1-Tap Lifter Staples &amp; Recovery Combos</h2>
                </div>
                <select
                  className="cb-select"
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

              <div className="cb-grid-3">
                {quickCombos.map((combo) => (
                  <div key={combo.id} className="cb-diff-row" style={{ justifyContent: "space-between" }}>
                    <div>
                      <strong>{combo.title}</strong>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginTop: 2 }}>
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
                      <span style={{ fontSize: "0.8rem", fontWeight: 700 }}>
                        {Math.round(combo.totalNutrients.calories)} kcal ·{" "}
                        <span style={{ color: "var(--shield-emerald)" }}>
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
                        + 1-Tap Log
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* "Close My Macros" Deterministic Pantry Solver */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Deterministic Zero-LLM Pantry Solver</div>
                  <h2 className="cb-title">
                    &ldquo;Close My Macros&rdquo; — Remaining: {remainingKcal} kcal ·{" "}
                    {remainingProteinG}g Protein · {remainingCarbsG}g Carbs
                  </h2>
                </div>
              </div>

              {macroSolverSuggestions.length === 0 ? (
                <p style={{ color: "var(--shield-emerald)", fontSize: "0.88rem", margin: 0 }}>
                  Today&apos;s calorie and protein targets are complete — recovery locked in!
                </p>
              ) : (
                <div className="cb-grid-3">
                  {macroSolverSuggestions.map((sug) => (
                    <div key={sug.id} className="cb-diff-row">
                      <strong style={{ fontSize: "0.86rem" }}>{sug.label}</strong>
                      <div style={{ fontSize: "0.79rem", color: "var(--text-secondary)" }}>
                        {Math.round(sug.totalNutrients.calories)} kcal ·{" "}
                        <strong>{Math.round(sug.totalNutrients.proteinG)}g P</strong> ·{" "}
                        {Math.round(sug.totalNutrients.carbsG)}g C
                      </div>
                      <button
                        type="button"
                        className="cb-btn cb-btn-sm cb-btn-emerald"
                        onClick={() => logMealItemsImmediate(sug.items, "snack", sug.label)}
                      >
                        Log Exact Pairing
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* AI Bowl Vision, Natural Language & Barcode Logger */}
            <div className="cb-grid-2">
              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Zero-LLM-Math Deterministic Hydration</div>
                    <h2 className="cb-title">AI Bowl Photo Vision &amp; Quick Text Parser</h2>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <input
                    type="text"
                    className="cb-input"
                    value={mealHintText}
                    onChange={(e) => setMealHintText(e.target.value)}
                    placeholder="e.g., 1.5 scoops whey + 200g jasmine rice + 1 banana"
                  />

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <label className="cb-btn cb-btn-sm" style={{ cursor: "pointer" }}>
                      Snap / Choose Meal Photo
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: "none" }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const compressed = await compressMealImageInBrowser(f);
                          setMealPhotoDataUrl(compressed);
                        }}
                      />
                    </label>
                    {mealPhotoDataUrl && (
                      <span className="cb-badge cb-badge-emerald">
                        Compressed &lt;140 KB (EXIF Stripped)
                      </span>
                    )}
                    <button
                      type="button"
                      className="cb-btn cb-btn-primary"
                      disabled={analyzingMeal}
                      onClick={() => void handleAnalyzeMealDraft()}
                    >
                      {analyzingMeal ? "Analyzing…" : "Parse & Compute Macros"}
                    </button>
                  </div>

                  {draftItems.length > 0 && (
                    <div className="cb-diff-row" style={{ marginTop: 6 }}>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                        {draftReason}
                      </div>
                      {draftItems.map((it) => (
                        <div
                          key={it.id}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "0.82rem",
                          }}
                        >
                          <span>
                            <strong>{it.name}</strong> ({it.confirmedQty} {it.unit})
                          </span>
                          <span>
                            {Math.round(it.nutrientsSnapshot.calories)} kcal ·{" "}
                            {Math.round(it.nutrientsSnapshot.proteinG)}g P
                          </span>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="cb-btn cb-btn-emerald"
                        onClick={() => logMealItemsImmediate(draftItems, mealSlot, "Parsed Meal")}
                      >
                        Confirm &amp; Log Meal
                      </button>
                    </div>
                  )}
                </div>
              </section>

              <section className="cb-card">
                <div className="cb-card-header">
                  <div>
                    <div className="cb-eyebrow">Today&apos;s Fuel Ledger ({activeDateKey})</div>
                    <h2 className="cb-title">{todayMeals.length} Logged Meal(s)</h2>
                  </div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {todayMeals.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      No meals logged yet for {activeDateKey}. Tap any Lifter Combo above!
                    </p>
                  ) : (
                    todayMeals.map((m) => (
                      <div key={m.id} className="cb-diff-row">
                        <div style={{ display: "flex", justifyContent: "space-between" }}>
                          <strong style={{ textTransform: "capitalize" }}>
                            {m.mealSlot.replace("_", " ")}
                          </strong>
                          <span>
                            <strong>{Math.round(m.totalNutrients.calories)} kcal</strong> ·{" "}
                            {Math.round(m.totalNutrients.proteinG)}g P ·{" "}
                            {Math.round(m.totalNutrients.carbsG)}g C
                          </span>
                        </div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: "0.78rem",
                            color: "var(--text-muted)",
                          }}
                        >
                          <span>{m.items.map((i) => i.name).join(" + ")}</span>
                          <button
                            type="button"
                            className="cb-btn cb-btn-sm"
                            onClick={() =>
                              updateState((prev) => ({
                                ...prev,
                                mealLogs: prev.mealLogs.filter((x) => x.id !== m.id),
                              }))
                            }
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 4: PANTRY, HEVY SYNC & PRIVACY                              */}
        {/* =============================================================== */}
        {activeTab === "pantry_sync" && (
          <div className="cb-grid-2">
            {/* Pantry Packs & Barcode */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">USDA FDC + IFCT 2017 Calibrated Packs</div>
                  <h2 className="cb-title">1-Click Lifter Pantry Packs</h2>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
                {(
                  [
                    [
                      "global_lifter",
                      "Global Lifter Staples",
                      "Whey isolate, chicken/rice meal-prep bowls, 0% Greek yogurt, proats, egg-white scrambles.",
                    ],
                    [
                      "plant_lifter",
                      "Plant / Veg Lifter Pack",
                      "Extra-firm tofu, tempeh, edamame, soya chunks, and pea-rice protein isolate.",
                    ],
                    [
                      "indian_kitchen",
                      "Indian Home Kitchen Pack",
                      "Home-cooked Toor Dal, Paneer Bhurji, Whole-Wheat Rotis, and calibrated steel katoris.",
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
                          className={`cb-btn cb-btn-sm ${active ? "cb-btn-emerald" : ""}`}
                          onClick={() => togglePantryPack(pid)}
                        >
                          {active ? "Active ✓" : "Enable Pack"}
                        </button>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{desc}</div>
                    </div>
                  );
                })}
              </div>

              <div className="cb-eyebrow" style={{ marginBottom: 6 }}>
                OpenFoodFacts Barcode Lookup
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  className="cb-input"
                  style={{ flex: 1 }}
                  placeholder="Enter product barcode (EAN/UPC)"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                />
                <button
                  type="button"
                  className="cb-btn"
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
                    setToast({ text: `Added ${d.brandName} ${d.productName} to Pantry!`, tone: "ok" });
                  }}
                >
                  Add Barcode
                </button>
              </div>
            </section>

            {/* Hevy OAuth, BYOK Shield, Opt-In Card & 1-Click Purge */}
            <section className="cb-card">
              <div className="cb-card-header">
                <div>
                  <div className="cb-eyebrow">Hevy Integration, Cost Shield &amp; Compliance</div>
                  <h2 className="cb-title">Hevy OAuth 2.0, BYOK AI &amp; Data Controls</h2>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div className="cb-diff-row">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <div>
                      <strong>Official Hevy OAuth 2.0</strong>
                      <div style={{ fontSize: "0.77rem", color: "var(--text-muted)" }}>
                        Works for both Free &amp; Hevy Pro accounts with automatic 1-hour token refresh.
                      </div>
                    </div>
                    <a href="/api/hevy/oauth/start" className="cb-btn cb-btn-primary">
                      {hevyConnected ? "Reconnect Hevy OAuth" : "Connect with Hevy"}
                    </a>
                  </div>

                  <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                    <input
                      type="password"
                      className="cb-input"
                      style={{ flex: 1 }}
                      placeholder="Optional: Personal Hevy Pro API Key (dev fallback)"
                      value={devApiKey}
                      onChange={(e) => setDevApiKey(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cb-btn"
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
                      <strong>Opt-In 800×800 Workout Feed Card on Webhook</strong>
                      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                        Off by default. When enabled, posts recovery fuel &amp; strength retention graphic if workout has &lt;3 media items.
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
                  <strong>AI Vision Engine &amp; Private On-Device BYOK ($0 Server Cost)</strong>
                  <select
                    className="cb-select"
                    value={aiMode}
                    onChange={(e) => {
                      const nextMode = e.target.value as ClientAiMode;
                      setAiMode(nextMode);
                      window.localStorage.setItem(
                        CUTBULK_NAMESPACE.localStorage.byokAi,
                        JSON.stringify({ mode: nextMode, key: byokKey })
                      );
                    }}
                  >
                    <option value="server_shield">
                      Server Free-Tier Shield (5/day auth cap → $0 deterministic fallback)
                    </option>
                    <option value="offline_zero">
                      $0 Offline Smart Lifter Engine (Zero network calls)
                    </option>
                    <option value="byok_gemini">
                      Private Browser BYOK — Google Gemini API Key
                    </option>
                    <option value="byok_openai">
                      Private Browser BYOK — OpenAI gpt-4o-mini Key
                    </option>
                  </select>
                  {(aiMode === "byok_gemini" || aiMode === "byok_openai") && (
                    <input
                      type="password"
                      className="cb-input"
                      placeholder="Stored ONLY in browser localStorage — never sent to CutBulk servers"
                      value={byokKey}
                      onChange={(e) => {
                        setByokKey(e.target.value);
                        window.localStorage.setItem(
                          CUTBULK_NAMESPACE.localStorage.byokAi,
                          JSON.stringify({ mode: aiMode, key: e.target.value })
                        );
                      }}
                    />
                  )}
                </div>

                <div className="cb-diff-row">
                  <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                    <strong>AI Provider &amp; Privacy Disclosure (Hevy Terms Clause 5):</strong> All
                    TDEE, carb-shift, and routine conversions execute in deterministic TypeScript.
                    On-demand AI split/vision calls use Google Gemini API (or your BYOK provider)
                    with zero model-training retention. Isolated namespace:{" "}
                    <code>cb_*</code>.{" "}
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
                    Disconnect Hevy &amp; Purge Synced Hevy Data
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Mobile Thumb-Friendly Safe-Area Bottom Navigation (PWA) */}
      <nav className="cb-mobile-nav" aria-label="Mobile navigation">
        {(
          [
            ["phase_hub", "Phase Hub"],
            ["routine_ai", "Routine AI"],
            ["fuel_log", "Fuel Log"],
            ["pantry_sync", "Pantry & Sync"],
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

      {/* 800x800 Workout Telemetry Card Preview Modal */}
      {sharePreviewUrl && (
        <div className="cb-modal-backdrop" onClick={() => setSharePreviewUrl(null)}>
          <div className="cb-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <strong>800×800 Native Hevy Workout Telemetry Card</strong>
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
              alt="800x800 Workout Telemetry Card"
              style={{ width: "100%", borderRadius: 12, border: "1px solid var(--border-line)" }}
            />
            <div style={{ display: "flex", gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
              <a
                href={sharePreviewUrl}
                download="cutbulk-hevy-card-800x800.png"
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
                  Post Raw Binary PNG to Hevy Workout
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Installable PWA Guide Modal (iOS + Android + Desktop) */}
      {showInstallModal && (
        <div className="cb-modal-backdrop" onClick={() => setShowInstallModal(false)}>
          <div className="cb-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <strong>Install CutBulk AI (iOS, Android &amp; Desktop)</strong>
              <button
                type="button"
                className="cb-btn cb-btn-sm"
                onClick={() => setShowInstallModal(false)}
              >
                Close
              </button>
            </div>
            <div style={{ fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
              {isStandalonePwa ? (
                <p style={{ color: "var(--shield-emerald)", fontWeight: 600 }}>
                  CutBulk AI is running in installed standalone PWA mode.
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
                    Install Native PWA Now (1-Click)
                  </button>
                </div>
              ) : null}
              <p>
                <strong>Desktop Chrome / Edge:</strong> Click the install icon in the address bar
                (or ⋮ → <strong>Cast, save, and share → Install CutBulk AI</strong>).
              </p>
              <p>
                <strong>iPhone / iPad (Safari):</strong> Tap the <em>Share</em> icon at the bottom of
                Safari → select <strong>Add to Home Screen</strong> for full-screen standalone launch.
              </p>
              <p>
                <strong>Android (Chrome):</strong> Tap the browser menu (⋮) →{" "}
                <strong>Install App / Add to Home Screen</strong>, or build the native Expo React
                Native Android package from <code>apps/mobile</code>.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

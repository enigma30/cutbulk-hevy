"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  analyzeMealOfflineSmart,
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
  calculateReferenceServing,
  createCleanAppState,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
} from "@cutbulk/nutrition-engine";
import {
  analyzeCompoundExerciseHistory,
  applyExerciseSwapToRoutine,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
  forecastMuscleRetentionAndSwaps,
  type NextSessionExerciseSwap,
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
  type HouseholdBrand,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type PhaseType,
  type RoutineConversionPlan,
  type RoutineSnapshotRecord,
} from "@cutbulk/shared";
import { createBrowserCutBulkStore } from "@cutbulk/storage";
import {
  IconCamera,
  IconDumbbell,
  IconFlame,
  IconGear,
  IconMoon,
  IconPlus,
  IconScale,
  IconSearch,
  IconSun,
  IconSwap,
  IconSync,
  IconTrash,
  mapHevyMuscleToVisual,
  MuscleSilhouetteSvg,
  VISUAL_MUSCLE_GROUPS,
  type VisualMuscleKey,
} from "./MuscleIcons";

type ActiveTab = "routines" | "today";

interface EditableExerciseRow {
  templateId: string;
  title: string;
  sets: number;
  repStart: number;
  repEnd: number;
  restSeconds: number;
}

interface EditableDayPlan {
  id: string;
  title: string;
  sourceHevyId?: string;
  exercises: EditableExerciseRow[];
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

function rescaleItemQty(item: MealLogItem, nextQty: number): MealLogItem {
  const safeQty = Math.max(0.25, round2(nextQty));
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

function isLegacySampleState(s: CutBulkAppState | null | undefined): boolean {
  if (!s) return true;
  if (s.profile.userId.includes("demo") || s.profile.userId.includes("sample")) return true;
  if (s.mealLogs.some((m) => m.id.startsWith("demo_") || m.id.startsWith("sample_"))) return true;
  if (s.hevyRoutines.some((r) => r.id.startsWith("routine_upper_a") || r.id.startsWith("demo_"))) {
    return true;
  }
  return false;
}

function plansToEditableDays(
  plans: RoutineConversionPlan[],
  templatesById: Record<string, HevyExerciseTemplate>
): EditableDayPlan[] {
  return plans.map((p, idx) => ({
    id: `gen_day_${idx}`,
    title: p.hevyWritePayload.routine.title,
    exercises: p.hevyWritePayload.routine.exercises.map((ex) => {
      const working = ex.sets.filter((s) => s.type !== "warmup");
      const firstRange = working[0]?.rep_range;
      const reps = working[0]?.reps ?? 10;
      return {
        templateId: ex.exercise_template_id,
        title: templatesById[ex.exercise_template_id]?.title ?? ex.exercise_template_id,
        sets: Math.max(1, working.length),
        repStart: firstRange?.start ?? Math.max(6, reps - 2),
        repEnd: firstRange?.end ?? reps,
        restSeconds: ex.rest_seconds ?? 120,
      };
    }),
  }));
}

function hevyRoutinesToEditableDays(routines: HevyRoutine[]): EditableDayPlan[] {
  return routines.map((r) => ({
    id: r.id,
    title: r.title,
    sourceHevyId: r.id,
    exercises: r.exercises.map((ex) => {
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
    }),
  }));
}

export default function CutBulkApp() {
  const localStore = useMemo(() => createBrowserCutBulkStore(), []);

  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("routines");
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
  const [showSettings, setShowSettings] = useState(false);
  const [showMuscleModal, setShowMuscleModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Routine Builder state (Lyfta-style minimal controls)
  const [routineSource, setRoutineSource] = useState<"builder" | "hevy">("builder");
  const [daysPerWeek, setDaysPerWeek] = useState<3 | 4 | 5>(4);
  const [durationMin, setDurationMin] = useState<45 | 60 | 75>(60);
  const [selectedMuscles, setSelectedMuscles] = useState<VisualMuscleKey[]>([
    "chest",
    "back",
    "quadriceps",
    "glutes",
  ]);
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState("");

  const templatesById = useMemo(() => {
    const map: Record<string, HevyExerciseTemplate> = { ...CURATED_HEVY_TEMPLATES_BY_ID };
    for (const t of exerciseCatalog) map[t.id] = t;
    return map;
  }, [exerciseCatalog]);

  const [builderDays, setBuilderDays] = useState<EditableDayPlan[]>(() => {
    const compiled = compileDeterministicSplit({
      phaseType: "cut",
      daysPerWeek: 4,
      sessionCapMinutes: 60,
      priorityMuscles: ["chest", "upper_back", "quadriceps", "glutes"],
      verifiedCatalog: CURATED_HEVY_EXERCISE_CATALOG,
    });
    return plansToEditableDays(compiled.plans, CURATED_HEVY_TEMPLATES_BY_ID);
  });

  // Today Nutrition & Weight state
  const [foodComposerMode, setFoodComposerMode] = useState<"none" | "search" | "custom" | "draft">(
    "none"
  );
  const [foodQuery, setFoodQuery] = useState("");
  const [mealSlot, setMealSlot] = useState<MealSlot>("lunch");
  const [draftPhotoUrl, setDraftPhotoUrl] = useState<string | undefined>(undefined);
  const [draftItems, setDraftItems] = useState<MealLogItem[]>([]);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);

  const [customName, setCustomName] = useState("");
  const [customKcal, setCustomKcal] = useState("");
  const [customProtein, setCustomProtein] = useState("");
  const [customCarbs, setCustomCarbs] = useState("");
  const [customFat, setCustomFat] = useState("");

  const [chartMetric, setChartMetric] = useState<"weight" | "tdee">("weight");
  const [weightInput, setWeightInput] = useState("");
  const [showWeightList, setShowWeightList] = useState(false);

  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  function showNotice(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "today" || tab === "fuel_log" || tab === "phase_hub") {
      setActiveTab("today");
    } else if (tab === "routines" || tab === "routine_ai") {
      setActiveTab("routines");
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
        if (cleanLocal.hevyRoutines.length > 0) {
          setRoutineSource("hevy");
        }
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
        await localStore.saveState(merged);

        if (params.get("hevy_connected") === "1" || merged.hevyRoutines.length === 0) {
          void handleHevySync(merged);
        } else {
          setRoutineSource("hevy");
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

  function rebuildBuilderPlans(
    nextPhase: PhaseType,
    nextDays: 3 | 4 | 5,
    nextDur: 45 | 60 | 75,
    nextMuscles: VisualMuscleKey[]
  ) {
    const hevyMuscles: HevyMuscleGroup[] = nextMuscles.flatMap(
      (mk) => VISUAL_MUSCLE_GROUPS.find((g) => g.key === mk)?.hevyMuscles.slice(0, 1) ?? []
    );
    const compiled = compileDeterministicSplit({
      phaseType: nextPhase,
      daysPerWeek: nextDays,
      sessionCapMinutes: nextDur,
      priorityMuscles: hevyMuscles.length ? hevyMuscles : ["chest", "upper_back"],
      verifiedCatalog: exerciseCatalog,
    });
    const nextEditable = plansToEditableDays(compiled.plans, templatesById);
    // Filter or prioritize selected muscles if 1-3 specific muscles are chosen
    if (nextMuscles.length >= 1 && nextMuscles.length <= 3) {
      const allowedSet = new Set<HevyMuscleGroup>(
        nextMuscles.flatMap(
          (mk) => VISUAL_MUSCLE_GROUPS.find((g) => g.key === mk)?.hevyMuscles ?? []
        )
      );
      const matchingPool = exerciseCatalog.filter((t) =>
        allowedSet.has(t.primary_muscle_group)
      );
      const targetSets = nextPhase === "cut" ? 3 : 4;
      const customSingle: EditableDayPlan = {
        id: "gen_custom_focus",
        title: `${nextMuscles.map((m) => m[0].toUpperCase() + m.slice(1)).join(" & ")} (${nextPhase === "cut" ? "Cut" : "Bulk"})`,
        exercises: matchingPool.slice(0, nextDur <= 45 ? 5 : 7).map((tpl) => ({
          templateId: tpl.id,
          title: tpl.title,
          sets: targetSets,
          repStart: 8,
          repEnd: 10,
          restSeconds: 120,
        })),
      };
      if (customSingle.exercises.length > 0) {
        setBuilderDays([customSingle, ...nextEditable.slice(1)]);
        setSelectedDayIdx(0);
        return;
      }
    }
    setBuilderDays(nextEditable);
    setSelectedDayIdx(0);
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

      const next: CutBulkAppState = {
        ...base,
        profile: {
          ...base.profile,
          hevyUserId: json.userInfo?.id ?? base.profile.hevyUserId,
          hevyUsername: json.userInfo?.username ?? base.profile.hevyUsername,
          weightUnit: json.userInfo?.weight_unit ?? base.profile.weightUnit,
          isHevyPro: Boolean(json.userInfo?.is_pro),
        },
        scaleEntries: Array.from(scaleMap.values()).sort((a, b) =>
          a.dateKey.localeCompare(b.dateKey)
        ),
        hevyWorkouts: json.workouts ?? base.hevyWorkouts,
        hevyRoutines: json.routines ?? base.hevyRoutines,
        lastHevySyncAt: json.syncedAt ?? new Date().toISOString(),
      };
      setAppState(next);
      await localStore.saveState(next);
      if (next.hevyRoutines.length > 0) {
        setRoutineSource("hevy");
        setSelectedDayIdx(0);
      }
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

  // Calculations from real state only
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

  const todayWorkout = useMemo(
    () => appState.hevyWorkouts.find((w) => w.start_time.slice(0, 10) === todayKey),
    [appState.hevyWorkouts, todayKey]
  );

  const fuel = useMemo(
    () =>
      computeDailyFuelTarget({
        dateKey: todayKey,
        profile: appState.profile,
        phaseConfig: appState.phaseConfig,
        tdee,
        todayWorkout,
        templatesById,
      }),
    [todayKey, appState.profile, appState.phaseConfig, tdee, todayWorkout, templatesById]
  );

  const todayMeals = useMemo(
    () => appState.mealLogs.filter((m) => m.dateKey === todayKey),
    [appState.mealLogs, todayKey]
  );
  const consumed = useMemo(() => aggregateDailyNutrients(todayMeals), [todayMeals]);

  // Real synced strength drop swaps (zero fake flags when no workout history exists)
  const swapByTemplateId = useMemo(() => {
    const entriesCount = Object.values(exerciseHistoryById).reduce(
      (acc, arr) => acc + arr.length,
      0
    );
    if (entriesCount === 0 || appState.hevyRoutines.length === 0) {
      return new Map<string, NextSessionExerciseSwap>();
    }
    const diags = Object.entries(exerciseHistoryById)
      .map(([id, entries]) =>
        entries.length
          ? analyzeCompoundExerciseHistory({
              exerciseTemplateId: id,
              exerciseTitle: templatesById[id]?.title ?? id,
              entries,
            })
          : null
      )
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    const forecast = forecastMuscleRetentionAndSwaps({
      phaseConfig: appState.phaseConfig,
      tdee,
      compoundDiagnostics: diags,
      exerciseHistoryById,
      routines: appState.hevyRoutines,
      avgDailyProteinG7d: Math.max(120, Math.round(consumed.proteinG)),
      templatesById,
    });
    const map = new Map<string, NextSessionExerciseSwap>();
    for (const sw of forecast.suggestedSwaps) {
      map.set(sw.fromTemplateId, sw);
    }
    return map;
  }, [exerciseHistoryById, appState.hevyRoutines, appState.phaseConfig, tdee, consumed.proteinG, templatesById]);

  const activeDays: EditableDayPlan[] = useMemo(() => {
    if (routineSource === "hevy" && appState.hevyRoutines.length > 0) {
      return hevyRoutinesToEditableDays(appState.hevyRoutines);
    }
    return builderDays;
  }, [routineSource, appState.hevyRoutines, builderDays]);

  const currentDay = activeDays[Math.min(selectedDayIdx, Math.max(0, activeDays.length - 1))];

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
    for (const d of activeDays) {
      for (const ex of d.exercises) {
        const vm = mapHevyMuscleToVisual(templatesById[ex.templateId]?.primary_muscle_group);
        counts[vm] += ex.sets;
      }
    }
    return counts;
  }, [activeDays, templatesById]);

  function mutateCurrentDayExercises(
    fn: (list: EditableExerciseRow[]) => EditableExerciseRow[]
  ) {
    if (!currentDay) return;
    if (routineSource === "hevy" && currentDay.sourceHevyId) {
      commitState((prev) => ({
        ...prev,
        hevyRoutines: prev.hevyRoutines.map((r) => {
          if (r.id !== currentDay.sourceHevyId) return r;
          const nextRows = fn(hevyRoutinesToEditableDays([r])[0].exercises);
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
    setBuilderDays((prev) =>
      prev.map((d, idx) =>
        idx === Math.min(selectedDayIdx, prev.length - 1)
          ? { ...d, exercises: fn(d.exercises) }
          : d
      )
    );
  }

  function handleQuickSwapExercise(rowIdx: number) {
    if (!currentDay) return;
    const row = currentDay.exercises[rowIdx];
    if (!row) return;
    const recommended = swapByTemplateId.get(row.templateId);
    if (recommended && routineSource === "hevy" && currentDay.sourceHevyId) {
      const targetRoutine = appState.hevyRoutines.find((r) => r.id === currentDay.sourceHevyId);
      if (targetRoutine) {
        const plan = applyExerciseSwapToRoutine({
          routine: targetRoutine,
          swap: recommended,
          targetPhase: phase,
        });
        mutateCurrentDayExercises((list) =>
          list.map((it, i) =>
            i === rowIdx
              ? {
                  templateId: recommended.toTemplateId,
                  title: recommended.toTitle,
                  sets: recommended.recommendedWorkingSets,
                  repStart: recommended.recommendedRepRange.start,
                  repEnd: recommended.recommendedRepRange.end,
                  restSeconds: 120,
                }
              : it
          )
        );
        if (hevyConnected) {
          void fetch("/api/hevy/routines/apply", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "update_in_place",
              reason: "cut_shield_trim",
              plans: [plan],
            }),
          }).catch(() => {});
        }
        showNotice(`Swapped to ${recommended.toTitle}`);
        return;
      }
    }

    const curMuscle = templatesById[row.templateId]?.primary_muscle_group;
    const usedIds = new Set(currentDay.exercises.map((e) => e.templateId));
    const candidates = exerciseCatalog.filter(
      (t) => t.primary_muscle_group === curMuscle && !usedIds.has(t.id)
    );
    const fallback = exerciseCatalog.filter(
      (t) => t.primary_muscle_group === curMuscle && t.id !== row.templateId
    );
    const pick = candidates[0] ?? fallback[0];
    if (!pick) return;
    mutateCurrentDayExercises((list) =>
      list.map((it, i) =>
        i === rowIdx ? { ...it, templateId: pick.id, title: pick.title } : it
      )
    );
    showNotice(`Swapped to ${pick.title}`);
  }

  async function handleSaveRoutineToHevy() {
    if (!currentDay) return;
    setSavingRoutine(true);
    try {
      const plan: RoutineConversionPlan = {
        sourceRoutineId: currentDay.sourceHevyId,
        title: currentDay.title,
        targetPhase: phase,
        estimatedDurationMinutes: durationMin,
        exerciseDiffs: currentDay.exercises.map((e) => ({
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
          changeReason: phase === "cut" ? "Cut volume" : "Bulk volume",
        })),
        hevyWritePayload: {
          routine: {
            title: currentDay.title,
            notes: null,
            exercises: currentDay.exercises.map((e) => ({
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
        const mode = currentDay.sourceHevyId ? "update_in_place" : "create_folder";
        const res = await fetch("/api/hevy/routines/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            folderTitle: `CutBulk · ${phase === "cut" ? "Cut" : "Bulk"}`,
            reason: currentDay.sourceHevyId ? "phase_switch" : "ai_new_split",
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
          routineSnapshots: [...(json.createdSnapshots ?? []), ...prev.routineSnapshots],
        }));
        showNotice("Saved to Hevy");
        return;
      }

      // Save locally into user's routine list
      const localId = currentDay.sourceHevyId ?? `local_rt_${Date.now()}`;
      const newRoutine: HevyRoutine = {
        id: localId,
        title: currentDay.title,
        folder_id: null,
        exercises: currentDay.exercises.map((e, idx) => ({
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
      setRoutineSource("hevy");
      setSelectedDayIdx(0);
      showNotice("Routine saved");
    } finally {
      setSavingRoutine(false);
    }
  }

  // Meal Photo & Food Logging
  async function handlePhotoSelected(file: File) {
    setAnalyzingPhoto(true);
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

  function handlePickUsdaFood(refId: string) {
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
    setDraftPhotoUrl(undefined);
    setDraftItems([item]);
    setFoodComposerMode("draft");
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

  function handleSaveCustomMeal() {
    const kcal = Number.parseFloat(customKcal);
    if (!customName.trim() || !Number.isFinite(kcal) || kcal <= 0) return;
    const p = Number.parseFloat(customProtein) || 0;
    const c = Number.parseFloat(customCarbs) || 0;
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
      mealSlot,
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
    setCustomProtein("");
    setCustomCarbs("");
    setCustomFat("");
    setFoodComposerMode("none");
    showNotice(`+${Math.round(kcal)} kcal`);
  }

  function handleScaleMeal(mealId: string, factor: number) {
    commitState((prev) => ({
      ...prev,
      mealLogs: prev.mealLogs.map((m) => {
        if (m.id !== mealId) return m;
        const nextItems = m.items.map((it) =>
          rescaleItemQty(it, round2(it.confirmedQty * factor))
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

  async function handleSaveWeight() {
    const val = Number.parseFloat(weightInput);
    if (!Number.isFinite(val) || val <= 20) return;
    const weightKg = unit === "lbs" ? lbsToKg(val) : val;

    commitState((prev) => ({
      ...prev,
      scaleEntries: [
        ...prev.scaleEntries.filter((e) => e.dateKey !== todayKey),
        {
          dateKey: todayKey,
          weightKg,
          source: "local" as const,
          syncedToHevy: hevyConnected,
        },
      ].sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
    }));
    setWeightInput("");

    if (hevyConnected) {
      await fetch("/api/hevy/measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dateKey: todayKey, weightKg }),
      }).catch(() => {});
    }
    showNotice(`Logged ${formatWeight(weightKg, unit)}`);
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

  const filteredFoods = useMemo(() => {
    const q = foodQuery.trim().toLowerCase();
    if (!q) return FOOD_REFERENCE_DB.slice(0, 12);
    return FOOD_REFERENCE_DB.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q))
    ).slice(0, 16);
  }, [foodQuery]);

  // Calorie Ring math
  const ringRadius = 42;
  const ringCirc = 2 * Math.PI * ringRadius;
  const kcalPct = Math.min(1, Math.max(0, consumed.calories / Math.max(1, fuel.netTargetKcal)));
  const ringOffset = ringCirc * (1 - kcalPct);

  // Sparkline points for real weigh-ins
  const sparkPoints = useMemo(() => {
    const entries = appState.scaleEntries.slice(-14);
    if (entries.length < 2) return "";
    const vals = entries.map((e) => (unit === "lbs" ? kgToLbs(e.weightKg) : e.weightKg));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(0.5, maxV - minV);
    return vals
      .map((v, idx) => {
        const x = 16 + (idx / (vals.length - 1)) * 288;
        const y = 62 - ((v - minV) / span) * 44;
        return `${round1(x)},${round1(y)}`;
      })
      .join(" ");
  }, [appState.scaleEntries, unit]);

  return (
    <div className="cb-app">
      {toast && <div className="cb-toast">{toast}</div>}

      {/* Minimal Header */}
      <header className="cb-header">
        <div className="cb-brand">
          <span className="cb-logo-dot">
            <IconDumbbell size={15} />
          </span>
          <span>CutBulk</span>
        </div>

        <div className="cb-header-actions">
          {hevyConnected ? (
            <button
              type="button"
              className="cb-btn-pill"
              onClick={() => void handleHevySync()}
              disabled={hevySyncing}
              title="Sync Hevy"
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 99,
                  background: "var(--shield-emerald)",
                }}
              />
              <span>@{appState.profile.hevyUsername || "hevy"}</span>
              <IconSync size={13} />
            </button>
          ) : (
            <a href="/api/hevy/oauth/start" className="cb-btn-pill" data-primary="true">
              Connect Hevy
            </a>
          )}

          <button
            type="button"
            className="cb-icon-circle"
            aria-label="Toggle theme"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          >
            {theme === "light" ? <IconMoon size={16} /> : <IconSun size={16} />}
          </button>

          <button
            type="button"
            className="cb-icon-circle"
            aria-label="Settings"
            onClick={() => setShowSettings(true)}
          >
            <IconGear size={16} />
          </button>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* TAB 1: ROUTINES (Lyfta-style Visual Muscle Selector & Workout List)   */}
      {/* ===================================================================== */}
      {activeTab === "routines" && (
        <>
          {/* Compact Top Filter Chips */}
          <div className="cb-chip-row">
            {appState.hevyRoutines.length > 0 && (
              <>
                <button
                  type="button"
                  className="cb-chip"
                  data-active={routineSource === "hevy"}
                  onClick={() => {
                    setRoutineSource("hevy");
                    setSelectedDayIdx(0);
                  }}
                >
                  My Routines ({appState.hevyRoutines.length})
                </button>
                <button
                  type="button"
                  className="cb-chip"
                  data-active={routineSource === "builder"}
                  onClick={() => {
                    setRoutineSource("builder");
                    setSelectedDayIdx(0);
                  }}
                >
                  Generate
                </button>
              </>
            )}

            <button
              type="button"
              className="cb-chip"
              data-active={phase === "cut"}
              onClick={() => {
                const nextPhase: PhaseType = phase === "cut" ? "lean_bulk" : "cut";
                commitState((prev) => ({
                  ...prev,
                  phaseConfig: {
                    ...prev.phaseConfig,
                    phaseType: nextPhase,
                    targetWeeklyRatePctBW: nextPhase === "cut" ? -0.5 : 0.25,
                  },
                }));
                rebuildBuilderPlans(nextPhase, daysPerWeek, durationMin, selectedMuscles);
              }}
            >
              {phase === "cut" ? "Cut ▾" : "Bulk ▾"}
            </button>

            {routineSource === "builder" && (
              <>
                <button
                  type="button"
                  className="cb-chip"
                  onClick={() => {
                    const nextDays: 3 | 4 | 5 =
                      daysPerWeek === 3 ? 4 : daysPerWeek === 4 ? 5 : 3;
                    setDaysPerWeek(nextDays);
                    rebuildBuilderPlans(phase, nextDays, durationMin, selectedMuscles);
                  }}
                >
                  {daysPerWeek} Days ▾
                </button>

                <button
                  type="button"
                  className="cb-chip"
                  onClick={() => {
                    const nextDur: 45 | 60 | 75 =
                      durationMin === 45 ? 60 : durationMin === 60 ? 75 : 45;
                    setDurationMin(nextDur);
                    rebuildBuilderPlans(phase, daysPerWeek, nextDur, selectedMuscles);
                  }}
                >
                  {durationMin} min ▾
                </button>
              </>
            )}
          </div>

          {/* Target Muscles Card (Visual Anatomical Icons) */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 10 }}>
              <h2 className="cb-section-title">Target muscles</h2>
              <button
                type="button"
                className="cb-icon-circle"
                style={{ width: 30, height: 30 }}
                aria-label="Choose muscle groups"
                onClick={() => setShowMuscleModal(true)}
              >
                <IconPlus size={15} />
              </button>
            </div>

            <div className="cb-muscle-strip">
              {VISUAL_MUSCLE_GROUPS.map((mg) => {
                const isSelected = selectedMuscles.includes(mg.key);
                const setsCount = muscleSetCounts[mg.key];
                return (
                  <button
                    key={mg.key}
                    type="button"
                    className="cb-muscle-item"
                    data-selected={isSelected}
                    onClick={() => {
                      const exists = selectedMuscles.includes(mg.key);
                      const next = exists
                        ? selectedMuscles.length > 1
                          ? selectedMuscles.filter((k) => k !== mg.key)
                          : selectedMuscles
                        : [...selectedMuscles, mg.key];
                      setSelectedMuscles(next);
                      setRoutineSource("builder");
                      rebuildBuilderPlans(phase, daysPerWeek, durationMin, next);
                    }}
                  >
                    <div className="cb-muscle-avatar">
                      <MuscleSilhouetteSvg muscle={mg.key} size={42} />
                    </div>
                    <span className="cb-muscle-name">{mg.label}</span>
                    <span className="cb-muscle-badge">{setsCount}s</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Workout / Routine Exercise List */}
          <section className="cb-card">
            {activeDays.length > 1 && (
              <div className="cb-chip-row" style={{ marginBottom: 12 }}>
                {activeDays.map((d, idx) => (
                  <button
                    key={d.id}
                    type="button"
                    className="cb-chip"
                    data-active={idx === selectedDayIdx}
                    onClick={() => setSelectedDayIdx(idx)}
                  >
                    {d.title.replace(/^\[.*?\]\s*/, "")}
                  </button>
                ))}
              </div>
            )}

            <div className="cb-row-between" style={{ marginBottom: 10 }}>
              <h2 className="cb-section-title">
                {currentDay ? `${currentDay.exercises.length} Exercises` : "0 Exercises"}
              </h2>
              <button
                type="button"
                className="cb-btn-pill"
                onClick={() => setShowAddExercise((v) => !v)}
              >
                <IconPlus size={13} />
                <span>Add</span>
              </button>
            </div>

            {showAddExercise && (
              <div
                style={{
                  marginBottom: 12,
                  padding: 10,
                  borderRadius: 12,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  className="cb-input"
                  placeholder="Search Hevy exercises..."
                  value={exerciseSearch}
                  onChange={(e) => setExerciseSearch(e.target.value)}
                />
                <div style={{ maxHeight: 180, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                  {filteredCatalog.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="cb-btn-pill"
                      style={{ justifyContent: "space-between", borderRadius: 10 }}
                      onClick={() => {
                        mutateCurrentDayExercises((list) => [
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
                      <IconPlus size={13} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="cb-list">
              {(currentDay?.exercises ?? []).map((ex, idx) => {
                const visualMuscle = mapHevyMuscleToVisual(
                  templatesById[ex.templateId]?.primary_muscle_group
                );
                const strengthDropSwap = swapByTemplateId.get(ex.templateId);

                return (
                  <div key={`${ex.templateId}_${idx}`} className="cb-list-row">
                    <div className="cb-tile">
                      <MuscleSilhouetteSvg muscle={visualMuscle} size={36} />
                    </div>

                    <div className="cb-row-main">
                      <div className="cb-row-title">{ex.title}</div>
                      <div className="cb-row-sub">
                        {ex.sets} Set{ex.sets > 1 ? "s" : ""} · {ex.repStart}–{ex.repEnd} reps
                        {strengthDropSwap && (
                          <button
                            type="button"
                            onClick={() => handleQuickSwapExercise(idx)}
                            style={{
                              marginLeft: 8,
                              border: "none",
                              borderRadius: 99,
                              padding: "1px 8px",
                              fontSize: "0.7rem",
                              fontWeight: 600,
                              background: "var(--warn-amber-bg)",
                              color: "var(--warn-amber)",
                              cursor: "pointer",
                            }}
                          >
                            Swap → {strengthDropSwap.toTitle}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="cb-row-actions">
                      <button
                        type="button"
                        className="cb-mini-btn"
                        aria-label="Decrease sets"
                        onClick={() =>
                          mutateCurrentDayExercises((list) =>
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
                        className="cb-mini-btn"
                        aria-label="Increase sets"
                        onClick={() =>
                          mutateCurrentDayExercises((list) =>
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
                        className="cb-mini-btn"
                        title="Swap exercise"
                        aria-label="Swap exercise"
                        onClick={() => handleQuickSwapExercise(idx)}
                      >
                        <IconSwap size={13} />
                      </button>
                      <button
                        type="button"
                        className="cb-mini-btn"
                        title="Remove"
                        aria-label="Remove exercise"
                        onClick={() =>
                          mutateCurrentDayExercises((list) => list.filter((_, i) => i !== idx))
                        }
                      >
                        <IconTrash size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ marginTop: 16 }}>
              <button
                type="button"
                className="cb-primary-pill"
                disabled={savingRoutine || !currentDay || currentDay.exercises.length === 0}
                onClick={() => void handleSaveRoutineToHevy()}
              >
                {savingRoutine
                  ? "Saving..."
                  : hevyConnected
                    ? "Save to Hevy"
                    : "Save Routine"}
              </button>
            </div>
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: TODAY (Minimal Calorie Ring, Dish/Food Log & Weight Trend)     */}
      {/* ===================================================================== */}
      {activeTab === "today" && (
        <>
          {/* Macros Ring & Slim Bars */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 12 }}>
              <h2 className="cb-section-title">Macros</h2>
              <span className="cb-muted">
                {phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Bulk" : "Maintain"}
                {fuel.liftDayDeltaKcal !== 0
                  ? ` · ${fuel.liftDayDeltaKcal > 0 ? "+" : ""}${fuel.liftDayDeltaKcal} kcal lift`
                  : ""}
              </span>
            </div>

            <div className="cb-macro-hero">
              <div style={{ position: "relative", width: 104, height: 104, flexShrink: 0 }}>
                <svg width="104" height="104" viewBox="0 0 104 104">
                  <circle
                    cx="52"
                    cy="52"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--bg-subtle)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="52"
                    cy="52"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--hevy-cobalt)"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 52 52)"
                  />
                </svg>
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <span style={{ fontSize: "1.1rem", fontWeight: 700 }}>
                    {Math.round(consumed.calories)}
                  </span>
                  <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                    / {fuel.netTargetKcal}
                  </span>
                </div>
              </div>

              <div className="cb-macro-bars">
                {[
                  {
                    label: "Protein",
                    val: Math.round(consumed.proteinG),
                    target: Math.round(fuel.targets.proteinG),
                    color: "var(--macro-protein)",
                  },
                  {
                    label: "Carbs",
                    val: Math.round(consumed.carbsG),
                    target: Math.round(fuel.targets.carbsG),
                    color: "var(--macro-carbs)",
                  },
                  {
                    label: "Fat",
                    val: Math.round(consumed.fatG),
                    target: Math.round(fuel.targets.fatG),
                    color: "var(--macro-fat)",
                  },
                ].map((m) => (
                  <div key={m.label}>
                    <div className="cb-row-between" style={{ fontSize: "0.78rem" }}>
                      <span style={{ fontWeight: 600 }}>{m.label}</span>
                      <span style={{ color: "var(--text-muted)" }}>
                        {m.val} / {m.target}g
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
            </div>
          </section>

          {/* Meals Card */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 12 }}>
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
                  className="cb-btn-pill"
                  onClick={() => photoInputRef.current?.click()}
                >
                  <IconCamera size={14} />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  className="cb-btn-pill"
                  onClick={() =>
                    setFoodComposerMode((m) => (m === "search" ? "none" : "search"))
                  }
                >
                  <IconSearch size={14} />
                  <span>Food</span>
                </button>
                <button
                  type="button"
                  className="cb-btn-pill"
                  onClick={() =>
                    setFoodComposerMode((m) => (m === "custom" ? "none" : "custom"))
                  }
                >
                  <IconPlus size={14} />
                </button>
              </div>
            </div>

            {/* Food Search Picker */}
            {foodComposerMode === "search" && (
              <div
                style={{
                  marginBottom: 12,
                  padding: 10,
                  borderRadius: 12,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  className="cb-input"
                  placeholder="Search chicken, steak, shakshuka, yogurt, oats..."
                  value={foodQuery}
                  onChange={(e) => setFoodQuery(e.target.value)}
                />
                <div style={{ maxHeight: 190, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                  {filteredFoods.map((f) => {
                    const g = f.unitWeightsG.serving ?? Object.values(f.unitWeightsG)[0] ?? 100;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className="cb-btn-pill"
                        style={{ justifyContent: "space-between", borderRadius: 10 }}
                        onClick={() => handlePickUsdaFood(f.id)}
                      >
                        <span>{f.name}</span>
                        <span className="cb-muted">
                          {Math.round((f.nutrientsPer100g.calories * g) / 100)} kcal
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Custom Food Inline Adder */}
            {foodComposerMode === "custom" && (
              <div
                style={{
                  marginBottom: 12,
                  padding: 10,
                  borderRadius: 12,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  className="cb-input"
                  placeholder="Meal name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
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
                  className="cb-btn-pill"
                  data-primary="true"
                  onClick={handleSaveCustomMeal}
                >
                  Add Meal
                </button>
              </div>
            )}

            {/* Photo / Food Draft Confirmation */}
            {foodComposerMode === "draft" && (
              <div
                style={{
                  marginBottom: 12,
                  padding: 12,
                  borderRadius: 14,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {draftPhotoUrl && (
                    <div className="cb-tile">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={draftPhotoUrl} alt="Dish preview" />
                    </div>
                  )}
                  <select
                    className="cb-select"
                    value={mealSlot}
                    onChange={(e) => setMealSlot(e.target.value as MealSlot)}
                  >
                    <option value="breakfast">Breakfast</option>
                    <option value="lunch">Lunch</option>
                    <option value="dinner">Dinner</option>
                    <option value="snack">Snack</option>
                  </select>
                </div>

                {analyzingPhoto ? (
                  <div className="cb-muted">Analyzing dish...</div>
                ) : (
                  draftItems.map((it, idx) => (
                    <div key={it.id} className="cb-row-between" style={{ fontSize: "0.84rem" }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600 }}>{it.name}</div>
                        <div className="cb-muted">
                          {it.confirmedQty} {it.unit} · {Math.round(it.nutrientsSnapshot.calories)}{" "}
                          kcal · {Math.round(it.nutrientsSnapshot.proteinG)}g P
                        </div>
                      </div>
                      <div className="cb-row-actions">
                        <button
                          type="button"
                          className="cb-mini-btn"
                          onClick={() =>
                            setDraftItems((list) =>
                              list.map((row, i) =>
                                i === idx
                                  ? rescaleItemQty(
                                      row,
                                      row.unit === "g"
                                        ? Math.max(25, row.confirmedQty - 25)
                                        : Math.max(0.25, row.confirmedQty - 0.25)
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
                          className="cb-mini-btn"
                          onClick={() =>
                            setDraftItems((list) =>
                              list.map((row, i) =>
                                i === idx
                                  ? rescaleItemQty(
                                      row,
                                      row.unit === "g"
                                        ? row.confirmedQty + 25
                                        : row.confirmedQty + 0.25
                                    )
                                  : row
                              )
                            )
                          }
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))
                )}

                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    className="cb-btn-pill"
                    data-primary="true"
                    style={{ flex: 1 }}
                    disabled={analyzingPhoto || draftItems.length === 0}
                    onClick={handleSaveDraftMeal}
                  >
                    Log Meal
                  </button>
                  <button
                    type="button"
                    className="cb-btn-pill"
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

            {/* Today's Logged Meals */}
            {todayMeals.length === 0 ? (
              <div className="cb-muted" style={{ padding: "8px 0" }}>
                No meals logged today.
              </div>
            ) : (
              <div className="cb-list">
                {todayMeals.map((meal) => (
                  <div key={meal.id} className="cb-list-row">
                    <div className="cb-tile">
                      {meal.photoDataUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={meal.photoDataUrl} alt="Meal" />
                      ) : (
                        <IconFlame size={18} />
                      )}
                    </div>
                    <div className="cb-row-main">
                      <div className="cb-row-title">
                        {meal.items.map((i) => i.name).join(" + ")}
                      </div>
                      <div className="cb-row-sub">
                        {Math.round(meal.totalNutrients.calories)} kcal ·{" "}
                        {Math.round(meal.totalNutrients.proteinG)}g P ·{" "}
                        {Math.round(meal.totalNutrients.carbsG)}g C ·{" "}
                        {Math.round(meal.totalNutrients.fatG)}g F
                      </div>
                    </div>
                    <div className="cb-row-actions">
                      <button
                        type="button"
                        className="cb-mini-btn"
                        title="Smaller portion"
                        onClick={() => handleScaleMeal(meal.id, 0.8)}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="cb-mini-btn"
                        title="Larger portion"
                        onClick={() => handleScaleMeal(meal.id, 1.25)}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className="cb-mini-btn"
                        aria-label="Delete meal"
                        onClick={() => handleDeleteMeal(meal.id)}
                      >
                        <IconTrash size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Weight & TDEE Sparkline Card */}
          <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 10 }}>
              <div className="cb-chip-row">
                <button
                  type="button"
                  className="cb-chip"
                  data-active={chartMetric === "weight"}
                  onClick={() => setChartMetric("weight")}
                >
                  <IconScale size={14} />
                  <span>
                    {appState.scaleEntries.length > 0
                      ? formatWeight(tdee.currentTrendWeightKg, unit)
                      : "Weight"}
                  </span>
                </button>
                <button
                  type="button"
                  className="cb-chip"
                  data-active={chartMetric === "tdee"}
                  onClick={() => setChartMetric("tdee")}
                >
                  <IconFlame size={14} />
                  <span>{Math.round(tdee.estimatedTdeeKcal)} kcal TDEE</span>
                </button>
              </div>

              {appState.scaleEntries.length > 0 && (
                <button
                  type="button"
                  className="cb-btn-pill"
                  onClick={() => setShowWeightList((v) => !v)}
                >
                  {showWeightList ? "Hide" : "History"}
                </button>
              )}
            </div>

            {appState.scaleEntries.length >= 2 ? (
              <svg
                width="100%"
                height="74"
                viewBox="0 0 320 74"
                style={{ display: "block", marginBottom: 8 }}
              >
                <polyline
                  fill="none"
                  stroke="var(--hevy-cobalt)"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparkPoints}
                />
              </svg>
            ) : (
              <div className="cb-muted" style={{ marginBottom: 10 }}>
                {appState.scaleEntries.length === 0
                  ? "Log your current weight to calibrate daily targets."
                  : "Log 1 more weigh-in to plot your trend line."}
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="number"
                step="0.1"
                className="cb-input"
                style={{ flex: 1 }}
                placeholder={`Weight (${unit})`}
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
              />
              <button
                type="button"
                className="cb-btn-pill"
                data-primary="true"
                onClick={() => void handleSaveWeight()}
              >
                Log
              </button>
            </div>

            {showWeightList && appState.scaleEntries.length > 0 && (
              <div className="cb-list" style={{ marginTop: 12 }}>
                {appState.scaleEntries
                  .slice()
                  .reverse()
                  .slice(0, 10)
                  .map((entry) => (
                    <div key={entry.dateKey} className="cb-row-between" style={{ fontSize: "0.82rem" }}>
                      <span>
                        {entry.dateKey} · <strong>{formatWeight(entry.weightKg, unit)}</strong>
                      </span>
                      <button
                        type="button"
                        className="cb-mini-btn"
                        aria-label="Delete weigh-in"
                        onClick={() =>
                          commitState((prev) => ({
                            ...prev,
                            scaleEntries: prev.scaleEntries.filter(
                              (e) => e.dateKey !== entry.dateKey
                            ),
                          }))
                        }
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* FULL 3x3 MUSCLE GROUPS PICKER MODAL (Lyfta Image 7 Style)             */}
      {/* ===================================================================== */}
      {showMuscleModal && (
        <div className="cb-modal-backdrop" onClick={() => setShowMuscleModal(false)}>
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <div>
                <h3 style={{ margin: 0, fontSize: "1.12rem" }}>Muscle Groups</h3>
                <div className="cb-muted">Select which muscle groups to target</div>
              </div>
              <button
                type="button"
                className="cb-icon-circle"
                onClick={() => setShowMuscleModal(false)}
              >
                ✕
              </button>
            </div>

            <div className="cb-muscle-grid">
              {VISUAL_MUSCLE_GROUPS.map((mg) => {
                const isSelected = selectedMuscles.includes(mg.key);
                return (
                  <button
                    key={mg.key}
                    type="button"
                    className="cb-muscle-item"
                    data-selected={isSelected}
                    onClick={() => {
                      const next = isSelected
                        ? selectedMuscles.length > 1
                          ? selectedMuscles.filter((k) => k !== mg.key)
                          : selectedMuscles
                        : [...selectedMuscles, mg.key];
                      setSelectedMuscles(next);
                      setRoutineSource("builder");
                      rebuildBuilderPlans(phase, daysPerWeek, durationMin, next);
                    }}
                  >
                    <div className="cb-muscle-avatar">
                      <MuscleSilhouetteSvg muscle={mg.key} size={44} />
                    </div>
                    <span className="cb-muscle-name">{mg.label}</span>
                    <span className="cb-muscle-badge">{muscleSetCounts[mg.key]}s</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="cb-primary-pill"
              onClick={() => setShowMuscleModal(false)}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MINIMAL SETTINGS SHEET                                                */}
      {/* ===================================================================== */}
      {showSettings && (
        <div className="cb-modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "1.05rem" }}>Settings</h3>
              <button
                type="button"
                className="cb-icon-circle"
                onClick={() => setShowSettings(false)}
              >
                ✕
              </button>
            </div>

            <div>
              <div className="cb-muted" style={{ marginBottom: 6 }}>
                Goal
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                {(
                  [
                    ["cut", "Cut"],
                    ["recomp", "Maintain"],
                    ["lean_bulk", "Bulk"],
                  ] as const
                ).map(([pId, label]) => (
                  <button
                    key={pId}
                    type="button"
                    className="cb-chip"
                    style={{ justifyContent: "center" }}
                    data-active={phase === pId}
                    onClick={() => {
                      commitState((prev) => ({
                        ...prev,
                        phaseConfig: {
                          ...prev.phaseConfig,
                          phaseType: pId,
                          targetWeeklyRatePctBW:
                            pId === "cut" ? -0.5 : pId === "lean_bulk" ? 0.25 : 0,
                        },
                      }));
                      rebuildBuilderPlans(pId, daysPerWeek, durationMin, selectedMuscles);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>Units</span>
              <div style={{ display: "inline-flex", gap: 6 }}>
                {(["kg", "lbs"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    className="cb-chip"
                    data-active={unit === u}
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        profile: { ...prev.profile, weightUnit: u },
                      }))
                    }
                  >
                    {u.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.88rem", fontWeight: 600 }}>Hevy</span>
              {hevyConnected ? (
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="cb-btn-pill"
                    onClick={() => void handleHevySync()}
                  >
                    Sync Now
                  </button>
                  <button
                    type="button"
                    className="cb-btn-pill"
                    onClick={async () => {
                      await fetch("/api/hevy/disconnect", { method: "POST" }).catch(() => {});
                      setHevyConnected(false);
                      showNotice("Disconnected Hevy");
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <a href="/api/hevy/oauth/start" className="cb-btn-pill" data-primary="true">
                  Connect Hevy
                </a>
              )}
            </div>

            {appState.routineSnapshots.length > 0 && (
              <div>
                <div className="cb-muted" style={{ marginBottom: 6 }}>
                  Routine Backups ({appState.routineSnapshots.length})
                </div>
                {appState.routineSnapshots.slice(0, 3).map((snap) => (
                  <div
                    key={snap.snapshotId}
                    className="cb-row-between"
                    style={{ padding: "4px 0", fontSize: "0.82rem" }}
                  >
                    <span>{snap.routineTitle}</span>
                    <button
                      type="button"
                      className="cb-btn-pill"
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
                            r.id === snap.hevyRoutineId ? snap.preMutationRoutine : r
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
                fontSize: "0.78rem",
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
                className="cb-btn-pill"
                onClick={() => {
                  const fresh = createCleanAppState({ todayDateKey: todayKey });
                  setAppState(fresh);
                  void localStore.saveState(fresh);
                  setShowSettings(false);
                  showNotice("Reset local logs");
                }}
              >
                Reset Local Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MINIMAL 2-TAB BOTTOM NAVIGATION BAR (Icons + Short Labels)            */}
      {/* ===================================================================== */}
      <nav className="cb-bottom-bar" aria-label="Main navigation">
        <div className="cb-bottom-bar-inner">
          <button
            type="button"
            className="cb-nav-tab"
            data-active={activeTab === "routines"}
            onClick={() => setActiveTab("routines")}
          >
            <IconDumbbell size={20} />
            <span>Routines</span>
          </button>
          <button
            type="button"
            className="cb-nav-tab"
            data-active={activeTab === "today"}
            onClick={() => setActiveTab("today")}
          >
            <IconFlame size={20} />
            <span>Today</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

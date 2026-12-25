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
  detectEquipmentFromTitle,
  EquipmentGlyph,
  FOCUS_GROUPS,
  IconCamera,
  IconGear,
  IconMoon,
  IconNutrition,
  IconPlan,
  IconPlus,
  IconScale,
  IconSearch,
  IconSun,
  IconSwap,
  IconTrash,
  type FocusGroupKey,
} from "./CutBulkIcons";

type ActiveTab = "routines" | "meals" | "weight";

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
  const [toast, setToast] = useState<string | null>(null);

  // CutBulk Phase & Focus Split Builder state
  const [routineSource, setRoutineSource] = useState<"builder" | "hevy">("builder");
  const [daysPerWeek, setDaysPerWeek] = useState<3 | 4 | 5>(4);
  const [durationMin, setDurationMin] = useState<45 | 60 | 75>(60);
  const [focusKey, setFocusKey] = useState<"all" | FocusGroupKey>("all");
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
      priorityMuscles: ["chest", "upper_back"],
      verifiedCatalog: CURATED_HEVY_EXERCISE_CATALOG,
    });
    return plansToEditableDays(compiled.plans, CURATED_HEVY_TEMPLATES_BY_ID);
  });

  // Nutrition & Weight state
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

  const [weightInput, setWeightInput] = useState("");
  const [showWeightList, setShowWeightList] = useState(false);

  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  function showNotice(msg: string) {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2500);
  }

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    setMounted(true);
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "meals" || tab === "today" || tab === "fuel_log") {
      setActiveTab("meals");
    } else if (tab === "weight" || tab === "phase_hub") {
      setActiveTab("weight");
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

  function rebuildSplit(
    nextPhase: PhaseType,
    nextDays: 3 | 4 | 5,
    nextDur: 45 | 60 | 75,
    nextFocus: "all" | FocusGroupKey
  ) {
    const focusEntry = FOCUS_GROUPS.find((g) => g.key === nextFocus);
    const priority: HevyMuscleGroup[] = focusEntry
      ? focusEntry.hevyMuscles.slice(0, 2)
      : ["chest", "upper_back"];

    const compiled = compileDeterministicSplit({
      phaseType: nextPhase,
      daysPerWeek: nextDays,
      sessionCapMinutes: nextDur,
      priorityMuscles: priority,
      verifiedCatalog: exerciseCatalog,
    });
    const splitDays = plansToEditableDays(compiled.plans, templatesById);

    if (focusEntry) {
      const allowed = new Set<HevyMuscleGroup>(focusEntry.hevyMuscles);
      const pool = exerciseCatalog.filter((t) => allowed.has(t.primary_muscle_group));
      const sets = nextPhase === "cut" ? 3 : 4;
      const focusedSession: EditableDayPlan = {
        id: `focus_${focusEntry.key}`,
        title: `${focusEntry.label} · ${nextPhase === "cut" ? "Cut" : nextPhase === "lean_bulk" ? "Bulk" : "Maintain"}`,
        exercises: pool.slice(0, nextDur <= 45 ? 5 : 6).map((tpl) => ({
          templateId: tpl.id,
          title: tpl.title,
          sets,
          repStart: nextPhase === "cut" ? 6 : 8,
          repEnd: nextPhase === "cut" ? 8 : 12,
          restSeconds: 120,
        })),
      };
      if (focusedSession.exercises.length > 0) {
        setBuilderDays([focusedSession]);
        setSelectedDayIdx(0);
        return;
      }
    }

    setBuilderDays(splitDays);
    setSelectedDayIdx(0);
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
    rebuildSplit(nextPhase, daysPerWeek, durationMin, focusKey);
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
    for (const sw of forecast.suggestedSwaps) map.set(sw.fromTemplateId, sw);
    return map;
  }, [exerciseHistoryById, appState.hevyRoutines, appState.phaseConfig, tdee, consumed.proteinG, templatesById]);

  const activeDays: EditableDayPlan[] = useMemo(() => {
    if (routineSource === "hevy" && appState.hevyRoutines.length > 0) {
      return hevyRoutinesToEditableDays(appState.hevyRoutines);
    }
    return builderDays;
  }, [routineSource, appState.hevyRoutines, builderDays]);

  const currentDay = activeDays[Math.min(selectedDayIdx, Math.max(0, activeDays.length - 1))];
  const totalSessionSets = (currentDay?.exercises ?? []).reduce((sum, e) => sum + e.sets, 0);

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
    const pick =
      exerciseCatalog.find(
        (t) => t.primary_muscle_group === curMuscle && !usedIds.has(t.id)
      ) ??
      exerciseCatalog.find(
        (t) => t.primary_muscle_group === curMuscle && t.id !== row.templateId
      );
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
        showNotice("Synced routine to Hevy");
        return;
      }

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
      showNotice("Saved routine");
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

  const sparkPoints = useMemo(() => {
    const entries = appState.scaleEntries.slice(-14);
    if (entries.length < 2) return "";
    const vals = entries.map((e) => (unit === "lbs" ? kgToLbs(e.weightKg) : e.weightKg));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(0.5, maxV - minV);
    return vals
      .map((v, idx) => {
        const x = 12 + (idx / (vals.length - 1)) * 296;
        const y = 54 - ((v - minV) / span) * 38;
        return `${round1(x)},${round1(y)}`;
      })
      .join(" ");
  }, [appState.scaleEntries, unit]);

  const remainingKcal = Math.max(0, Math.round(fuel.netTargetKcal - consumed.calories));

  return (
    <div className="cb-app">
      {toast && <div className="cb-toast">{toast}</div>}

      {/* Minimal Editorial Header — Only Brand + Single Settings Icon */}
      <header className="cb-header">
        <div className="cb-brand">
          <span className="cb-mark">CB</span>
          <span>CutBulk</span>
        </div>

        <div className="cb-header-actions">
          <button
            type="button"
            className="cb-icon-btn"
            style={{ position: "relative" }}
            aria-label="Settings"
            onClick={() => setShowSettings(true)}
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

      {/* CutBulk Signature: Synchronized 3-Way Metabolic Phase Bar */}
      <div className="cb-phase-bar" role="tablist" aria-label="Metabolic phase">
        {(
          [
            ["cut", "Cut", "var(--phase-cut)"],
            ["recomp", "Maintain", "var(--text-muted)"],
            ["lean_bulk", "Bulk", "var(--phase-bulk)"],
          ] as const
        ).map(([pId, label, dotColor]) => (
          <button
            key={pId}
            type="button"
            className="cb-phase-seg"
            data-active={phase === pId}
            onClick={() => handleSelectPhase(pId)}
          >
            <span className="cb-dot" style={{ background: dotColor }} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: PLAN (Phase-Calibrated Split & Equipment-Coded Routine Table)  */}
      {/* ===================================================================== */}
      {activeTab === "routines" && (
        <>
          {/* Rectangular Split & Focus Filter Tags */}
          <div className="cb-tag-row">
            {appState.hevyRoutines.length > 0 && (
              <button
                type="button"
                className="cb-tag"
                data-active={routineSource === "hevy"}
                onClick={() => {
                  setRoutineSource("hevy");
                  setSelectedDayIdx(0);
                }}
              >
                Hevy ({appState.hevyRoutines.length})
              </button>
            )}

            <button
              type="button"
              className="cb-tag"
              data-active={routineSource === "builder" && focusKey === "all"}
              onClick={() => {
                setRoutineSource("builder");
                setFocusKey("all");
                rebuildSplit(phase, daysPerWeek, durationMin, "all");
              }}
            >
              {daysPerWeek}-Day Split
            </button>

            {FOCUS_GROUPS.map((fg) => (
              <button
                key={fg.key}
                type="button"
                className="cb-tag"
                data-active={routineSource === "builder" && focusKey === fg.key}
                onClick={() => {
                  setRoutineSource("builder");
                  setFocusKey(fg.key);
                  rebuildSplit(phase, daysPerWeek, durationMin, fg.key);
                }}
              >
                {fg.label}
              </button>
            ))}
          </div>

          {/* Routine Card */}
          <section className="cb-card">
            {activeDays.length > 1 && (
              <div className="cb-tag-row" style={{ marginBottom: 12 }}>
                {activeDays.map((d, idx) => (
                  <button
                    key={d.id}
                    type="button"
                    className="cb-tag"
                    data-active={idx === selectedDayIdx}
                    onClick={() => setSelectedDayIdx(idx)}
                  >
                    {d.title.replace(/^\[.*?\]\s*/, "")}
                  </button>
                ))}
              </div>
            )}

            <div className="cb-row-between" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="cb-section-title">
                  {currentDay ? currentDay.title.replace(/^\[.*?\]\s*/, "") : "Routine"}
                </h2>
                <div className="cb-muted">
                  {totalSessionSets} sets · ~{durationMin}m ·{" "}
                  {phase === "cut" ? "Cut MEV" : phase === "lean_bulk" ? "Bulk MAV" : "Maintenance"}
                </div>
              </div>

              <div style={{ display: "inline-flex", gap: 6 }}>
                {routineSource === "builder" && focusKey === "all" && (
                  <button
                    type="button"
                    className="cb-action-btn"
                    onClick={() => {
                      const nextD: 3 | 4 | 5 =
                        daysPerWeek === 3 ? 4 : daysPerWeek === 4 ? 5 : 3;
                      setDaysPerWeek(nextD);
                      rebuildSplit(phase, nextD, durationMin, focusKey);
                    }}
                  >
                    {daysPerWeek}d/wk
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
              <div
                style={{
                  marginBottom: 10,
                  padding: 10,
                  borderRadius: 8,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <input
                  type="text"
                  className="cb-input"
                  placeholder="Search Hevy catalog..."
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
                      <IconPlus size={12} />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="cb-list">
              {(currentDay?.exercises ?? []).map((ex, idx) => {
                const eqKind = detectEquipmentFromTitle(ex.title);
                const strengthDropSwap = swapByTemplateId.get(ex.templateId);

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
                        {strengthDropSwap && (
                          <button
                            type="button"
                            onClick={() => handleQuickSwapExercise(idx)}
                            style={{
                              border: "1px solid var(--phase-cut)",
                              borderRadius: 5,
                              padding: "1px 6px",
                              fontSize: "0.68rem",
                              fontWeight: 600,
                              background: "var(--phase-cut-bg)",
                              color: "var(--phase-cut)",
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
                        className="cb-step-btn"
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
                        className="cb-step-btn"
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
                        className="cb-step-btn"
                        title="Swap movement"
                        aria-label="Swap movement"
                        onClick={() => handleQuickSwapExercise(idx)}
                      >
                        <IconSwap size={12} />
                      </button>
                      <button
                        type="button"
                        className="cb-step-btn"
                        title="Remove"
                        aria-label="Remove movement"
                        onClick={() =>
                          mutateCurrentDayExercises((list) => list.filter((_, i) => i !== idx))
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
                disabled={savingRoutine || !currentDay || currentDay.exercises.length === 0}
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
      {/* TAB 2: MEALS (Editorial Calorie Meter & Dish/Food Log)                */}
      {/* ===================================================================== */}
      {activeTab === "meals" && (
        <>
          {/* Editorial Energy & 3-Tile Macro Split */}
          <section className="cb-card">
            <div className="cb-row-between">
              <div>
                <div className="cb-muted">Daily Intake</div>
                <div style={{ fontSize: "1.65rem", fontWeight: 700, letterSpacing: "-0.02em" }}>
                  {Math.round(consumed.calories)}{" "}
                  <span style={{ fontSize: "0.95rem", fontWeight: 500, color: "var(--text-muted)" }}>
                    / {fuel.netTargetKcal} kcal
                  </span>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "0.86rem", fontWeight: 600 }}>
                  {remainingKcal} left
                </div>
                {fuel.liftDayDeltaKcal !== 0 && (
                  <div className="cb-muted">
                    {fuel.liftDayDeltaKcal > 0 ? "+" : ""}
                    {fuel.liftDayDeltaKcal} training shift
                  </div>
                )}
              </div>
            </div>

            <div className="cb-macro-tiles">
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
                <div key={m.label} className="cb-macro-tile">
                  <div className="cb-muted">{m.label}</div>
                  <div style={{ fontSize: "0.9rem", fontWeight: 700, marginTop: 2 }}>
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

          {/* Meals Card */}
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
                  <IconSearch size={14} />
                  <span>Food</span>
                </button>
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() =>
                    setFoodComposerMode((m) => (m === "custom" ? "none" : "custom"))
                  }
                >
                  <IconPlus size={14} />
                </button>
              </div>
            </div>

            {foodComposerMode === "search" && (
              <div
                style={{
                  marginBottom: 10,
                  padding: 10,
                  borderRadius: 8,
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
                <div
                  style={{
                    maxHeight: 180,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {filteredFoods.map((f) => {
                    const g = f.unitWeightsG.serving ?? Object.values(f.unitWeightsG)[0] ?? 100;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className="cb-action-btn"
                        style={{ justifyContent: "space-between" }}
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

            {foodComposerMode === "custom" && (
              <div
                style={{
                  marginBottom: 10,
                  padding: 10,
                  borderRadius: 8,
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
                <button type="button" className="cb-cta-block" onClick={handleSaveCustomMeal}>
                  Add Meal
                </button>
              </div>
            )}

            {foodComposerMode === "draft" && (
              <div
                style={{
                  marginBottom: 10,
                  padding: 10,
                  borderRadius: 8,
                  background: "var(--bg-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  {draftPhotoUrl && (
                    <div className="cb-glyph-box">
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
                    <div key={it.id} className="cb-row-between" style={{ fontSize: "0.82rem" }}>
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
                          className="cb-step-btn"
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
                          className="cb-step-btn"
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

            {todayMeals.length === 0 ? (
              <div className="cb-muted" style={{ padding: "4px 0" }}>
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
                        onClick={() => handleScaleMeal(meal.id, 0.8)}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        className="cb-step-btn"
                        title="Larger portion"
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
        </>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: WEIGHT (Scale Trend & Adaptive TDEE)                           */}
      {/* ===================================================================== */}
      {activeTab === "weight" && (
        <section className="cb-card">
            <div className="cb-row-between" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="cb-section-title">Scale & Expenditure</h2>
                <div className="cb-muted">
                  {appState.scaleEntries.length > 0
                    ? `${formatWeight(tdee.currentTrendWeightKg, unit)} trend · `
                    : ""}
                  ~{Math.round(tdee.estimatedTdeeKcal)} kcal/d TDEE
                </div>
              </div>

              {appState.scaleEntries.length > 0 && (
                <button
                  type="button"
                  className="cb-action-btn"
                  onClick={() => setShowWeightList((v) => !v)}
                >
                  {showWeightList ? "Hide" : "History"}
                </button>
              )}
            </div>

            {appState.scaleEntries.length >= 2 && (
              <svg
                width="100%"
                height="64"
                viewBox="0 0 320 64"
                style={{ display: "block", marginBottom: 8 }}
              >
                <polyline
                  fill="none"
                  stroke="var(--text-primary)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparkPoints}
                />
              </svg>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="number"
                step="0.1"
                className="cb-input"
                style={{ flex: 1 }}
                placeholder={`Current weight (${unit})`}
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
              />
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => void handleSaveWeight()}
              >
                Log
              </button>
            </div>

            {showWeightList && appState.scaleEntries.length > 0 && (
              <div className="cb-list" style={{ marginTop: 10 }}>
                {appState.scaleEntries
                  .slice()
                  .reverse()
                  .slice(0, 10)
                  .map((entry) => (
                    <div
                      key={entry.dateKey}
                      className="cb-row-between"
                      style={{ padding: "5px 0", fontSize: "0.8rem" }}
                    >
                      <span>
                        {entry.dateKey} · <strong>{formatWeight(entry.weightKg, unit)}</strong>
                      </span>
                      <button
                        type="button"
                        className="cb-step-btn"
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
      )}

      {/* ===================================================================== */}
      {/* SETTINGS & ONBOARDING SHEET (Behind Single Settings Icon)             */}
      {/* ===================================================================== */}
      {showSettings && (
        <div className="cb-modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="cb-row-between">
              <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Settings</h3>
              <button
                type="button"
                className="cb-icon-btn"
                onClick={() => setShowSettings(false)}
              >
                ✕
              </button>
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>Hevy Account</span>
              {hevyConnected ? (
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="cb-action-btn"
                    disabled={hevySyncing}
                    onClick={() => void handleHevySync()}
                  >
                    {hevySyncing ? "Syncing..." : `Sync @${appState.profile.hevyUsername || "hevy"}`}
                  </button>
                  <button
                    type="button"
                    className="cb-action-btn"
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
                <a href="/api/hevy/oauth/start" className="cb-action-btn" data-hevy="true">
                  Connect Hevy
                </a>
              )}
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>Appearance</span>
              <button
                type="button"
                className="cb-action-btn"
                onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              >
                {theme === "light" ? <IconMoon size={14} /> : <IconSun size={14} />}
                <span>{theme === "light" ? "Dark Mode" : "Light Mode"}</span>
              </button>
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>Session Length</span>
              <div style={{ display: "inline-flex", gap: 6 }}>
                {([45, 60, 75] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className="cb-tag"
                    data-active={durationMin === m}
                    onClick={() => {
                      setDurationMin(m);
                      rebuildSplit(phase, daysPerWeek, m, focusKey);
                    }}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>

            <div className="cb-row-between">
              <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>Units</span>
              <div style={{ display: "inline-flex", gap: 6 }}>
                {(["kg", "lbs"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    className="cb-tag"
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

            {appState.routineSnapshots.length > 0 && (
              <div>
                <div className="cb-muted" style={{ marginBottom: 6 }}>
                  Backups ({appState.routineSnapshots.length})
                </div>
                {appState.routineSnapshots.slice(0, 3).map((snap) => (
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

      {/* Floating Segmented 3-Tab Main Navigation (Routines | Meals | Weight) */}
      <nav className="cb-bottom-dock" aria-label="Main navigation">
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "routines"}
          onClick={() => setActiveTab("routines")}
        >
          <IconPlan size={15} />
          <span>Routines</span>
        </button>
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "meals"}
          onClick={() => setActiveTab("meals")}
        >
          <IconNutrition size={15} />
          <span>Meals</span>
        </button>
        <button
          type="button"
          className="cb-dock-btn"
          data-active={activeTab === "weight"}
          onClick={() => setActiveTab("weight")}
        >
          <IconScale size={15} />
          <span>Weight</span>
        </button>
      </nav>
    </div>
  );
}

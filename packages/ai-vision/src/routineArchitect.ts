import { z } from "zod";
import {
  CUTBULK_NAMESPACE,
  type HevyExerciseTemplate,
  type HevyMuscleGroup,
  type HevyRoutineWriteExercise,
  type PhaseType,
  type RoutineConversionPlan,
  type RoutineExerciseDiff,
} from "@cutbulk/shared";
import { DEFAULT_GEMINI_MODEL } from "./mealVision";

export interface PhaseSplitArchitectRequest {
  phaseType: PhaseType;
  daysPerWeek: 3 | 4 | 5 | 6;
  sessionCapMinutes: number;
  priorityMuscles: HevyMuscleGroup[];
  userPreferenceNote?: string;
  verifiedCatalog: HevyExerciseTemplate[];
  folderId?: number | null;
}

export interface PhaseSplitArchitectResult {
  provider: "gemini" | "deterministic_compiler";
  folderTitle: string;
  splitName: string;
  plans: RoutineConversionPlan[];
  weeklySetsByMuscle: Record<string, number>;
  reasoningSummary: string;
}

const GeminiRoutineDraftSchema = z.object({
  reasoningSummary: z.string().optional(),
  days: z.array(
    z.object({
      title: z.string(),
      exercises: z.array(
        z.object({
          exercise_template_id: z.string(),
          workingSets: z.number().int().min(1).max(6).optional(),
          repStart: z.number().int().min(3).max(25).optional(),
          repEnd: z.number().int().min(4).max(30).optional(),
          restSeconds: z.number().int().min(45).max(300).optional(),
          coachingCue: z.string().optional(),
        })
      ),
    })
  ),
});

interface DayBlueprint {
  title: string;
  slots: Array<{
    muscles: HevyMuscleGroup[];
    isCompound: boolean;
    preferDumbbell?: boolean;
    preferMachine?: boolean;
  }>;
}

function getSplitBlueprints(daysPerWeek: 3 | 4 | 5 | 6): {
  splitName: string;
  days: DayBlueprint[];
} {
  if (daysPerWeek === 3) {
    return {
      splitName: "3-Day Full Body (High Frequency)",
      days: [
        {
          title: "Full Body A — Squat & Horizontal Push/Pull",
          slots: [
            { muscles: ["quadriceps"], isCompound: true },
            { muscles: ["chest"], isCompound: true },
            { muscles: ["upper_back", "lats"], isCompound: true },
            { muscles: ["hamstrings", "glutes"], isCompound: false },
            { muscles: ["shoulders"], isCompound: false },
            { muscles: ["triceps", "biceps"], isCompound: false },
          ],
        },
        {
          title: "Full Body B — Hinge, Overhead & Vertical Pull",
          slots: [
            { muscles: ["hamstrings", "glutes"], isCompound: true },
            { muscles: ["shoulders"], isCompound: true },
            { muscles: ["lats", "upper_back"], isCompound: true },
            { muscles: ["quadriceps"], isCompound: true, preferMachine: true },
            { muscles: ["chest"], isCompound: false },
            { muscles: ["biceps", "abdominals"], isCompound: false },
          ],
        },
        {
          title: "Full Body C — Hypertrophy & Unilateral Tension",
          slots: [
            { muscles: ["chest"], isCompound: true, preferDumbbell: true },
            { muscles: ["quadriceps", "glutes"], isCompound: true },
            { muscles: ["lats", "upper_back"], isCompound: true },
            { muscles: ["hamstrings"], isCompound: false },
            { muscles: ["shoulders"], isCompound: false },
            { muscles: ["biceps", "triceps"], isCompound: false },
          ],
        },
      ],
    };
  }

  if (daysPerWeek === 5) {
    return {
      splitName: "5-Day Upper / Lower + Push / Pull / Legs",
      days: [
        {
          title: "Day 1 — Upper Heavy Tension",
          slots: [
            { muscles: ["chest"], isCompound: true },
            { muscles: ["upper_back", "lats"], isCompound: true },
            { muscles: ["shoulders"], isCompound: true },
            { muscles: ["lats"], isCompound: true },
            { muscles: ["triceps"], isCompound: false },
            { muscles: ["biceps"], isCompound: false },
          ],
        },
        {
          title: "Day 2 — Lower Heavy Tension",
          slots: [
            { muscles: ["quadriceps"], isCompound: true },
            { muscles: ["hamstrings", "glutes"], isCompound: true },
            { muscles: ["quadriceps"], isCompound: false },
            { muscles: ["hamstrings"], isCompound: false },
            { muscles: ["calves", "abdominals"], isCompound: false },
          ],
        },
        {
          title: "Day 3 — Push Hypertrophy",
          slots: [
            { muscles: ["chest"], isCompound: true, preferDumbbell: true },
            { muscles: ["chest"], isCompound: false },
            { muscles: ["shoulders"], isCompound: true, preferDumbbell: true },
            { muscles: ["shoulders"], isCompound: false },
            { muscles: ["triceps"], isCompound: false },
          ],
        },
        {
          title: "Day 4 — Pull Hypertrophy",
          slots: [
            { muscles: ["lats"], isCompound: true },
            { muscles: ["upper_back"], isCompound: true },
            { muscles: ["shoulders", "traps"], isCompound: false },
            { muscles: ["biceps"], isCompound: false },
            { muscles: ["biceps", "forearms"], isCompound: false },
          ],
        },
        {
          title: "Day 5 — Legs & Posterior Chain",
          slots: [
            { muscles: ["quadriceps"], isCompound: true, preferMachine: true },
            { muscles: ["glutes", "hamstrings"], isCompound: true },
            { muscles: ["hamstrings"], isCompound: false },
            { muscles: ["calves"], isCompound: false },
            { muscles: ["abdominals"], isCompound: false },
          ],
        },
      ],
    };
  }

  if (daysPerWeek === 6) {
    return {
      splitName: "6-Day Push / Pull / Legs (A/B)",
      days: ["A", "B"].flatMap((variant) => [
        {
          title: `Push ${variant}`,
          slots: [
            { muscles: ["chest"], isCompound: true, preferDumbbell: variant === "B" },
            { muscles: ["shoulders"], isCompound: true, preferDumbbell: variant === "A" },
            { muscles: ["chest"], isCompound: false },
            { muscles: ["shoulders"], isCompound: false },
            { muscles: ["triceps"], isCompound: false },
          ],
        },
        {
          title: `Pull ${variant}`,
          slots: [
            { muscles: ["upper_back", "lats"], isCompound: true },
            { muscles: ["lats"], isCompound: true },
            { muscles: ["upper_back", "traps"], isCompound: false },
            { muscles: ["biceps"], isCompound: false },
            { muscles: ["abdominals", "forearms"], isCompound: false },
          ],
        },
        {
          title: `Legs ${variant}`,
          slots: [
            { muscles: ["quadriceps"], isCompound: true, preferMachine: variant === "B" },
            { muscles: ["hamstrings", "glutes"], isCompound: true },
            { muscles: ["quadriceps"], isCompound: false },
            { muscles: ["hamstrings"], isCompound: false },
            { muscles: ["calves"], isCompound: false },
          ],
        },
      ]),
    };
  }

  // Default: 4-Day Upper / Lower
  return {
    splitName: "4-Day Upper / Lower Phase Split",
    days: [
      {
        title: "Upper A — Horizontal Push & Row Focus",
        slots: [
          { muscles: ["chest"], isCompound: true },
          { muscles: ["upper_back", "lats"], isCompound: true },
          { muscles: ["shoulders"], isCompound: true, preferDumbbell: true },
          { muscles: ["lats"], isCompound: true },
          { muscles: ["triceps"], isCompound: false },
          { muscles: ["biceps"], isCompound: false },
        ],
      },
      {
        title: "Lower A — Quad & RDL Focus",
        slots: [
          { muscles: ["quadriceps"], isCompound: true },
          { muscles: ["hamstrings", "glutes"], isCompound: true },
          { muscles: ["quadriceps"], isCompound: false },
          { muscles: ["hamstrings"], isCompound: false },
          { muscles: ["calves", "abdominals"], isCompound: false },
        ],
      },
      {
        title: "Upper B — Incline, Overhead & Vertical Pull",
        slots: [
          { muscles: ["shoulders"], isCompound: true },
          { muscles: ["lats"], isCompound: true },
          { muscles: ["chest"], isCompound: true, preferDumbbell: true },
          { muscles: ["upper_back"], isCompound: true },
          { muscles: ["shoulders"], isCompound: false },
          { muscles: ["biceps", "triceps"], isCompound: false },
        ],
      },
      {
        title: "Lower B — Posterior Chain & Unilateral",
        slots: [
          { muscles: ["glutes", "hamstrings"], isCompound: true },
          { muscles: ["quadriceps"], isCompound: true, preferMachine: true },
          { muscles: ["hamstrings"], isCompound: false },
          { muscles: ["quadriceps", "glutes"], isCompound: false },
          { muscles: ["abdominals", "calves"], isCompound: false },
        ],
      },
    ],
  };
}

function phaseLabel(phase: PhaseType): string {
  return phase === "cut" ? "Cut" : phase === "lean_bulk" ? "Lean Bulk" : "Recomp";
}

function estimateRoutineDurationMinutes(exercises: HevyRoutineWriteExercise[]): number {
  let totalSec = 180; // general transition overhead
  for (const ex of exercises) {
    const rest = ex.rest_seconds ?? 120;
    for (const s of ex.sets) {
      const workSec = s.type === "warmup" ? 25 : 40;
      const restSec = s.type === "warmup" ? 60 : rest;
      totalSec += workSec + restSec;
    }
  }
  return Math.max(20, Math.round(totalSec / 60));
}

function finalizeDayPlan(params: {
  dayTitle: string;
  phaseType: PhaseType;
  priorityMuscles: HevyMuscleGroup[];
  sessionCapMinutes: number;
  folderId?: number | null;
  selected: Array<{
    template: HevyExerciseTemplate;
    isCompound: boolean;
    customCue?: string;
  }>;
}): RoutineConversionPlan {
  const { dayTitle, phaseType, priorityMuscles, sessionCapMinutes, folderId } = params;
  const prioritySet = new Set(priorityMuscles);
  const tag = `[CutBulk AI · ${phaseLabel(phaseType)}]`;

  const exerciseItems = params.selected.map((entry, idx) => {
    const isPriority = prioritySet.has(entry.template.primary_muscle_group);
    let workingSets: number;
    let repStart: number;
    let repEnd: number;
    let restSeconds: number;
    let coachingNote: string;

    if (phaseType === "cut") {
      workingSets = entry.isCompound ? (isPriority ? 3 : 2) : isPriority ? 3 : 2;
      repStart = entry.isCompound ? 6 : 8;
      repEnd = entry.isCompound ? 8 : 12;
      restSeconds = entry.isCompound ? 165 : 90;
      coachingNote = `${tag} ${
        entry.customCue ??
        (entry.isCompound
          ? "Keep bar weight heavy (1-2 RIR) to signal muscle retention; volume trimmed for deficit recovery."
          : "Controlled tempo, stop 1 RIR short of failure to manage systemic fatigue.")
      }`;
    } else if (phaseType === "lean_bulk") {
      workingSets = entry.isCompound ? (isPriority ? 4 : 3) : isPriority ? 4 : 3;
      repStart = entry.isCompound ? 6 : 10;
      repEnd = entry.isCompound ? 10 : 15;
      restSeconds = entry.isCompound ? 150 : 90;
      coachingNote = `${tag} ${
        entry.customCue ??
        (isPriority
          ? "Priority muscle (+1 surplus set): add 1 rep or +2.5 kg once you hit top of rep range."
          : "Progressive hypertrophy volume funded by lean surplus.")
      }`;
    } else {
      workingSets = 3;
      repStart = entry.isCompound ? 6 : 10;
      repEnd = entry.isCompound ? 10 : 14;
      restSeconds = entry.isCompound ? 150 : 90;
      coachingNote = `${tag} ${entry.customCue ?? "Recomp progression: push rep quality at 1-2 RIR."}`;
    }

    const warmupCount = entry.isCompound && idx < 2 ? 1 : 0;
    return {
      template: entry.template,
      isCompound: entry.isCompound,
      isPriority,
      workingSets,
      warmupCount,
      repStart,
      repEnd,
      restSeconds,
      coachingNote,
    };
  });

  const buildWriteExercises = (): HevyRoutineWriteExercise[] =>
    exerciseItems.map((it) => ({
      exercise_template_id: it.template.id,
      rest_seconds: it.restSeconds,
      pinned_notes: [{ content: it.coachingNote }],
      sets: [
        ...Array.from({ length: it.warmupCount }, () => ({
          type: "warmup" as const,
          rep_range: { start: 8, end: 10 },
        })),
        ...Array.from({ length: it.workingSets }, () => ({
          type: "normal" as const,
          rep_range: { start: it.repStart, end: it.repEnd },
        })),
      ],
    }));

  // Deterministically trim accessory exercises/sets if duration exceeds sessionCapMinutes
  let writeExercises = buildWriteExercises();
  while (
    estimateRoutineDurationMinutes(writeExercises) > sessionCapMinutes &&
    exerciseItems.length > 3
  ) {
    const trimTarget = [...exerciseItems]
      .reverse()
      .find((it) => it.workingSets > 2 && !it.isPriority);
    if (trimTarget) {
      trimTarget.workingSets -= 1;
    } else {
      exerciseItems.pop();
    }
    writeExercises = buildWriteExercises();
  }

  const exerciseDiffs: RoutineExerciseDiff[] = exerciseItems.map((it) => ({
    exerciseTemplateId: it.template.id,
    exerciseTitle: it.template.title,
    primaryMuscle: it.template.primary_muscle_group,
    beforeWorkingSets: 0,
    afterWorkingSets: it.workingSets,
    warmupSetsPreserved: it.warmupCount,
    beforeRepRange: "New",
    afterRepRange: `${it.repStart}-${it.repEnd}`,
    restSeconds: it.restSeconds,
    coachingNote: it.coachingNote,
    changeReason:
      phaseType === "cut"
        ? "Heavy tension MEV allocation for strength retention"
        : phaseType === "lean_bulk" && it.isPriority
          ? "Priority muscle MAV surplus allocation (+1 set)"
          : "Balanced phase volume landmark",
  }));

  const fullTitle = `${tag} ${dayTitle}`;
  return {
    title: fullTitle,
    targetPhase: phaseType,
    estimatedDurationMinutes: estimateRoutineDurationMinutes(writeExercises),
    exerciseDiffs,
    hevyWritePayload: {
      routine: {
        title: fullTitle,
        folder_id: folderId ?? null,
        notes: `Generated by CutBulk AI for ${phaseLabel(phaseType)} phase (${sessionCapMinutes}m cap).`,
        exercises: writeExercises,
      },
    },
  };
}

function summarizeWeeklyMuscleSets(plans: RoutineConversionPlan[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const plan of plans) {
    for (const diff of plan.exerciseDiffs) {
      totals[diff.primaryMuscle] = (totals[diff.primaryMuscle] ?? 0) + diff.afterWorkingSets;
    }
  }
  return totals;
}

/**
 * $0 Deterministic Phase Split Compiler (`<5 ms`, 100% verified Hevy ExerciseTemplate IDs).
 * Used directly in offline/demo mode and as the instant fallback whenever Gemini is unconfigured or 429-limited.
 */
export function compileDeterministicSplit(
  req: PhaseSplitArchitectRequest
): PhaseSplitArchitectResult {
  if (req.verifiedCatalog.length === 0) {
    throw new Error("verifiedCatalog must contain at least 1 HevyExerciseTemplate");
  }
  const { splitName, days } = getSplitBlueprints(req.daysPerWeek);
  const prefLower = (req.userPreferenceNote ?? "").toLowerCase();
  const wantsDumbbell = prefLower.includes("dumbbell") || prefLower.includes("no barbell");
  const wantsKneeFriendly = prefLower.includes("knee") || prefLower.includes("leg press");

  const usedGlobalCounts = new Map<string, number>();

  const plans = days.map((day) => {
    const usedToday = new Set<string>();
    const selected = day.slots.map((slot) => {
      const candidates = req.verifiedCatalog.filter(
        (t) => slot.muscles.includes(t.primary_muscle_group) && !usedToday.has(t.id)
      );
      const pool = candidates.length > 0 ? candidates : req.verifiedCatalog;

      const scored = pool
        .map((t) => {
          let score = 10 - (usedGlobalCounts.get(t.id) ?? 0) * 4;
          if (slot.isCompound && (t.equipment === "barbell" || t.equipment === "dumbbell" || t.equipment === "machine")) {
            score += 4;
          }
          if ((slot.preferDumbbell || wantsDumbbell) && t.equipment === "dumbbell") score += 5;
          if ((slot.preferMachine || (wantsKneeFriendly && t.primary_muscle_group === "quadriceps")) && t.equipment === "machine") {
            score += 6;
          }
          if (!slot.isCompound && (t.equipment === "machine" || t.equipment === "dumbbell" || t.equipment === "other")) {
            score += 2;
          }
          return { t, score };
        })
        .sort((a, b) => b.score - a.score);

      const chosen = scored[0].t;
      usedToday.add(chosen.id);
      usedGlobalCounts.set(chosen.id, (usedGlobalCounts.get(chosen.id) ?? 0) + 1);
      return {
        template: chosen,
        isCompound: slot.isCompound,
      };
    });

    return finalizeDayPlan({
      dayTitle: day.title,
      phaseType: req.phaseType,
      priorityMuscles: req.priorityMuscles,
      sessionCapMinutes: req.sessionCapMinutes,
      folderId: req.folderId,
      selected,
    });
  });

  return {
    provider: "deterministic_compiler",
    folderTitle: `CutBulk AI · ${phaseLabel(req.phaseType)} (${req.daysPerWeek}d)`,
    splitName,
    plans,
    weeklySetsByMuscle: summarizeWeeklyMuscleSets(plans),
    reasoningSummary: `Compiled ${splitName} calibrated for ${phaseLabel(req.phaseType)} (${req.sessionCapMinutes}m session cap) using 100% verified Hevy exercise template IDs.`,
  };
}

/**
 * Catalog-Grounded Gemini Routine AI Split Architect with strict Zod post-validation
 * and automatic `<5 ms` fallback to `compileDeterministicSplit`.
 */
export async function generatePhaseRoutineSplit(
  req: PhaseSplitArchitectRequest,
  options?: { apiKey?: string; model?: string; fetchImpl?: typeof fetch }
): Promise<PhaseSplitArchitectResult> {
  const apiKey = options?.apiKey?.trim();
  if (!apiKey) {
    return compileDeterministicSplit(req);
  }

  const catalogById = new Map(req.verifiedCatalog.map((t) => [t.id, t]));
  const fetchFn = options?.fetchImpl ?? fetch;
  const model = options?.model ?? DEFAULT_GEMINI_MODEL;

  const compactCatalog = req.verifiedCatalog.slice(0, 80).map((t) => ({
    id: t.id,
    title: t.title,
    muscle: t.primary_muscle_group,
    equip: t.equipment,
  }));

  const prompt = [
    "You are an evidence-based strength & hypertrophy coach building a Hevy routine folder.",
    `Phase: ${req.phaseType} | Days/Week: ${req.daysPerWeek} | Max Session: ${req.sessionCapMinutes} min | Priority Muscles: ${req.priorityMuscles.join(", ") || "balanced"}`,
    req.userPreferenceNote ? `Athlete preferences: ${req.userPreferenceNote}` : "",
    "STRICT RULE: Every exercise_template_id MUST come verbatim from VERIFIED_CATALOG below. Never invent an ID.",
    "Choose 4-6 exercises per day, starting with multi-joint compounds before isolations.",
    "VERIFIED_CATALOG:",
    JSON.stringify(compactCatalog),
    'Return ONLY valid JSON: { "reasoningSummary": string, "days": [{ "title": string, "exercises": [{ "exercise_template_id": string, "coachingCue"?: string }] }] }',
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: CUTBULK_NAMESPACE.quotaGuardrails.maxGeminiOutputTokens,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) {
      return compileDeterministicSplit(req);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const draft = GeminiRoutineDraftSchema.parse(
      JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}")
    );

    if (draft.days.length !== req.daysPerWeek) {
      return compileDeterministicSplit(req);
    }

    const plans = draft.days.map((day) => {
      const validExercises = day.exercises
        .map((ex, idx) => {
          const tpl = catalogById.get(ex.exercise_template_id);
          if (!tpl) return null;
          return {
            template: tpl,
            isCompound: idx < 2 || tpl.equipment === "barbell",
            customCue: ex.coachingCue,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (validExercises.length < 3) {
        throw new Error("Insufficient verified exercise_template_ids in Gemini output");
      }

      return finalizeDayPlan({
        dayTitle: day.title,
        phaseType: req.phaseType,
        priorityMuscles: req.priorityMuscles,
        sessionCapMinutes: req.sessionCapMinutes,
        folderId: req.folderId,
        selected: validExercises,
      });
    });

    return {
      provider: "gemini",
      folderTitle: `CutBulk AI · ${phaseLabel(req.phaseType)} (${req.daysPerWeek}d)`,
      splitName: `${req.daysPerWeek}-Day AI ${phaseLabel(req.phaseType)} Split`,
      plans,
      weeklySetsByMuscle: summarizeWeeklyMuscleSets(plans),
      reasoningSummary:
        draft.reasoningSummary ??
        `AI-architected ${req.daysPerWeek}-day ${phaseLabel(req.phaseType)} split validated against official Hevy catalog.`,
    };
  } catch {
    return compileDeterministicSplit(req);
  }
}

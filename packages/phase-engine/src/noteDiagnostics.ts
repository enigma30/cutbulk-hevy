import {
  round1,
  toLocalDateKey,
  ZERO_NUTRIENTS,
  addNutrients,
  type HevyWorkout,
  type MealLog,
  type NutrientProfile,
  type WorkoutNoteDiagnostic,
} from "@cutbulk/shared";
import { addDaysToDateKey } from "./ewmaWeight";

type DiagnosticNutrientKey = "carbs" | "sodium" | "potassium" | "iron" | "calories";

interface SymptomKeywordRule {
  label: string;
  pattern: RegExp;
  relatedNutrients: DiagnosticNutrientKey[];
}

const SYMPTOM_KEYWORD_RULES: SymptomKeywordRule[] = [
  {
    label: "flat",
    pattern: /\bflat\b|\bdepleted\b/i,
    relatedNutrients: ["carbs", "sodium", "calories"],
  },
  {
    label: "low energy",
    pattern: /\blow[- ]energy\b|\bsluggish\b|\bbonk(?:ed)?\b/i,
    relatedNutrients: ["calories", "carbs", "iron"],
  },
  {
    label: "tired",
    pattern: /\btired\b|\bfatigued?\b|\bexhausted\b/i,
    relatedNutrients: ["calories", "carbs", "iron"],
  },
  {
    label: "weak",
    pattern: /\bweak\b|\bgassed\b/i,
    relatedNutrients: ["carbs", "calories", "sodium"],
  },
  {
    label: "cramp",
    pattern: /\bcramps?\b|\bcramping\b/i,
    relatedNutrients: ["sodium", "potassium"],
  },
  {
    label: "spasm",
    pattern: /\bspasms?\b|\btwitch(?:es|ing)?\b/i,
    relatedNutrients: ["potassium", "sodium"],
  },
  {
    label: "dizzy",
    pattern: /\bdizzy\b|\bdizziness\b/i,
    relatedNutrients: ["sodium", "calories", "iron"],
  },
  {
    label: "lightheaded",
    pattern: /\blight[- ]?headed\b/i,
    relatedNutrients: ["sodium", "calories", "iron"],
  },
];

const WINDOW_HOURS = 36;
const WINDOW_SCALE = WINDOW_HOURS / 24; // 1.5x dailyTarget
const DEFICIT_RATIO_THRESHOLD = 0.82;

/**
 * Cross-checks Hevy workout & exercise notes for fatigue/electrolyte symptom keywords
 * against the preceding 36 hours of logged nutrients (`1.5 * dailyTarget`).
 */
export function analyzeWorkoutNotesAgainst36hNutrients(params: {
  workout: HevyWorkout;
  mealLogs: MealLog[];
  dailyTarget: NutrientProfile;
}): WorkoutNoteDiagnostic | null {
  const { workout, mealLogs, dailyTarget } = params;

  const noteFragments: string[] = [];
  if (workout.description) noteFragments.push(workout.description);
  for (const ex of workout.exercises) {
    if (ex.notes) noteFragments.push(ex.notes);
    for (const pn of ex.pinned_notes ?? []) {
      if (!pn.content.trim().startsWith("[CutBulk AI")) {
        noteFragments.push(pn.content);
      }
    }
  }

  const combinedNotes = noteFragments.join(" ").trim();
  if (!combinedNotes) {
    return null;
  }

  const matchedKeywords: string[] = [];
  const priorityNutrients = new Set<DiagnosticNutrientKey>();

  for (const rule of SYMPTOM_KEYWORD_RULES) {
    if (rule.pattern.test(combinedNotes)) {
      matchedKeywords.push(rule.label);
      for (const n of rule.relatedNutrients) {
        priorityNutrients.add(n);
      }
    }
  }

  if (matchedKeywords.length === 0) {
    return null;
  }

  const endMs = Date.parse(workout.end_time || workout.start_time);
  const hasValidEndMs = !Number.isNaN(endMs);
  const startWindowMs = hasValidEndMs ? endMs - WINDOW_HOURS * 3_600_000 : 0;
  const workoutDateKey = toLocalDateKey(workout.start_time);
  const prevDateKey = addDaysToDateKey(workoutDateKey, -1);

  let totals36h: NutrientProfile = { ...ZERO_NUTRIENTS };
  for (const log of mealLogs) {
    const loggedMs = Date.parse(log.loggedAt);
    if (hasValidEndMs && !Number.isNaN(loggedMs)) {
      if (loggedMs >= startWindowMs && loggedMs <= endMs + 1_800_000) {
        totals36h = addNutrients(totals36h, log.totalNutrients);
      }
    } else if (log.dateKey === workoutDateKey || log.dateKey === prevDateKey) {
      totals36h = addNutrients(totals36h, log.totalNutrients);
    }
  }

  const candidateChecks: Array<{
    nutrient: DiagnosticNutrientKey;
    actualAmount: number;
    expectedAmount: number;
    unit: string;
    recommendation: string;
  }> = [
    {
      nutrient: "carbs",
      actualAmount: round1(totals36h.carbsG),
      expectedAmount: round1(dailyTarget.carbsG * WINDOW_SCALE),
      unit: "g",
      recommendation:
        "Add 45-60g fast-digesting carbs (banana, jasmine rice, or oats) 60-90 min pre-lift to restore muscle glycogen.",
    },
    {
      nutrient: "sodium",
      actualAmount: Math.round(totals36h.sodiumMg),
      expectedAmount: Math.round(dailyTarget.sodiumMg * WINDOW_SCALE),
      unit: "mg",
      recommendation:
        "Add 500-800 mg sodium (1/4 tsp salt or electrolyte mix in 500ml water) pre-workout to restore plasma volume and prevent cramps.",
    },
    {
      nutrient: "potassium",
      actualAmount: Math.round(totals36h.potassiumMg),
      expectedAmount: Math.round(dailyTarget.potassiumMg * WINDOW_SCALE),
      unit: "mg",
      recommendation:
        "Include potassium-rich whole foods (potato, banana, spinach, or coconut water) to support neuromuscular firing.",
    },
    {
      nutrient: "iron",
      actualAmount: round1(totals36h.ironMg),
      expectedAmount: round1(dailyTarget.ironMg * WINDOW_SCALE),
      unit: "mg",
      recommendation:
        "Pair iron-dense foods (lean meat, lentils/dal, or spinach) with Vitamin C to support oxygen transport.",
    },
    {
      nutrient: "calories",
      actualAmount: Math.round(totals36h.calories),
      expectedAmount: Math.round(dailyTarget.calories * WINDOW_SCALE),
      unit: "kcal",
      recommendation:
        "Close your 36-hour pre-workout energy gap so acute deficit depth does not tank bar speed.",
    },
  ];

  const flaggedDeficits = candidateChecks
    .filter(
      (c) => c.expectedAmount > 0 && c.actualAmount < c.expectedAmount * DEFICIT_RATIO_THRESHOLD
    )
    .sort((a, b) => {
      const aPrio = priorityNutrients.has(a.nutrient) ? 1 : 0;
      const bPrio = priorityNutrients.has(b.nutrient) ? 1 : 0;
      if (aPrio !== bPrio) return bPrio - aPrio;
      return a.actualAmount / a.expectedAmount - b.actualAmount / b.expectedAmount;
    });

  const summary =
    flaggedDeficits.length > 0
      ? `Workout notes flagged [${matchedKeywords.join(", ")}]: 36h ${flaggedDeficits
          .slice(0, 2)
          .map(
            (d) =>
              `${d.nutrient} at ${d.actualAmount} ${d.unit} vs ${d.expectedAmount} ${d.unit} target (${Math.round(
                (1 - d.actualAmount / d.expectedAmount) * 100
              )}% deficit)`
          )
          .join(" & ")}.`
      : `Workout notes mentioned [${matchedKeywords.join(
          ", "
        )}], while 36h macro and electrolyte logs met >=82% of target — check hydration timing and sleep recovery.`;

  return {
    workoutId: workout.id,
    workoutTitle: workout.title,
    matchedKeywords,
    WindowHours: WINDOW_HOURS,
    flaggedDeficits,
    summary,
  };
}

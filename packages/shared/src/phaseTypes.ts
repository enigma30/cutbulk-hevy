import { z } from "zod";
import {
  HevyMuscleGroupSchema,
  HevyRoutineSchema,
  HevyRoutineWritePayloadSchema,
  HevyWorkoutSchema,
} from "./hevyTypes";
import {
  HouseholdBrandSchema,
  HouseholdRecipeSchema,
  HouseholdUtensilSchema,
  MealLogSchema,
  NutrientProfileSchema,
  PantryPackIdSchema,
  UserDishHabitSchema,
  WeightUnitSchema,
} from "./nutrients";

export const PhaseTypeSchema = z.enum(["cut", "lean_bulk", "recomp"]);
export type PhaseType = z.infer<typeof PhaseTypeSchema>;

export const WeekdayKeySchema = z.enum([
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
]);
export type WeekdayKey = z.infer<typeof WeekdayKeySchema>;

export const BiologicalSexSchema = z.enum(["female", "male", "unspecified"]);
export type BiologicalSex = z.infer<typeof BiologicalSexSchema>;

export const DailyActivityLevelSchema = z.enum([
  "sedentary",
  "lightly_active",
  "moderately_active",
  "very_active",
]);
export type DailyActivityLevel = z.infer<typeof DailyActivityLevelSchema>;

export const LifterProfileSchema = z.object({
  userId: z.string(),
  kitchenId: z.string(),
  displayName: z.string().default("Athlete"),
  ageYears: z.number().int().min(18).max(100).default(29),
  heightCm: z.number().min(120).max(230).default(176),
  baselineWeightKg: z.number().min(30).max(260).optional(),
  dailyActivityLevel: DailyActivityLevelSchema.optional(),
  sex: BiologicalSexSchema.default("unspecified"),
  weightUnit: WeightUnitSchema.default("kg"),
  isHevyPro: z.boolean().default(false),
  hevyUsername: z.string().optional(),
  hevyUserId: z.string().optional(),
  activePantryPacks: z.array(PantryPackIdSchema).default(["global_lifter"]),
});
export type LifterProfile = z.infer<typeof LifterProfileSchema>;

export const PhaseConfigSchema = z.object({
  phaseType: PhaseTypeSchema.default("cut"),
  /** Whether the user has completed the initial goal journey onboarding */
  onboardingCompleted: z.boolean().optional(),
  /** Starting bodyweight when the goal journey began */
  startWeightKg: z.number().positive().optional(),
  /** Target bodyweight at the end of the journey (e.g. startWeightKg - 10 for "lose 10kg") */
  goalWeightKg: z.number().positive().optional(),
  /** Planned journey horizon in weeks (e.g. 26 weeks = ~6 months) */
  targetDurationWeeks: z.number().int().min(2).max(104).optional(),
  /** Target weekly bodyweight change as % of current bodyweight (e.g. -0.60 for Cut, +0.25 for Lean Bulk) */
  targetWeeklyRatePctBW: z.number().min(-1.25).max(0.75).default(-0.5),
  plannedLiftDaysPerWeek: z.number().int().min(2).max(6).default(4),
  /** Explicit lift weekdays selected by the user (e.g. ["mon","wed","fri","sat"]); enables stable morning lift-day calorie pre-credit */
  plannedLiftWeekdays: z.array(WeekdayKeySchema).max(7).optional(),
  sessionCapMinutes: z.number().int().min(30).max(120).default(60),
  priorityMuscles: z.array(HevyMuscleGroupSchema).max(2).default(["chest", "upper_back"]),
  startedAtDateKey: z.string(),
  /** DateKey when user acknowledged "Keep the date" on a dynamic calorie target adjustment */
  dismissedPlanAdjustmentDateKey: z.string().optional(),
  /** Whether the user dismissed the Day-1 Getting Started setup checklist on Today */
  setupChecklistDismissed: z.boolean().optional(),
  /** Strictly opt-in (`false` by default) to avoid unexpected Hevy feed image posts */
  optInWorkoutShareCard: z.boolean().default(false),
});
export type PhaseConfig = z.infer<typeof PhaseConfigSchema>;

export const ExtraActivityTypeSchema = z.enum([
  "run",
  "walk",
  "cycle",
  "swim",
  "hiit",
  "sports",
  "other",
]);
export type ExtraActivityType = z.infer<typeof ExtraActivityTypeSchema>;

export const ActivityIntensitySchema = z.enum(["easy", "moderate", "vigorous"]);
export type ActivityIntensity = z.infer<typeof ActivityIntensitySchema>;

export const ExtraActivityLogSchema = z.object({
  id: z.string(),
  dateKey: z.string(),
  loggedAt: z.string(),
  activityType: ExtraActivityTypeSchema,
  title: z.string(),
  durationMinutes: z.number().positive(),
  intensity: ActivityIntensitySchema.default("moderate"),
  distanceKm: z.number().positive().optional(),
  caloriesBurned: z.number().nonnegative(),
});
export type ExtraActivityLog = z.infer<typeof ExtraActivityLogSchema>;

export const ScaleEntrySchema = z.object({
  dateKey: z.string(),
  weightKg: z.number().positive(),
  leanMassKg: z.number().positive().optional(),
  fatPercent: z.number().min(2).max(65).optional(),
  waistCm: z.number().positive().optional(),
  source: z.enum(["hevy", "local"]).default("local"),
  syncedToHevy: z.boolean().default(false),
});
export type ScaleEntry = z.infer<typeof ScaleEntrySchema>;

export const EwmaWeightPointSchema = z.object({
  dateKey: z.string(),
  rawWeightKg: z.number().positive(),
  trendWeightKg: z.number().positive(),
  leanMassKg: z.number().positive().optional(),
  fatPercent: z.number().optional(),
  waistCm: z.number().optional(),
});
export type EwmaWeightPoint = z.infer<typeof EwmaWeightPointSchema>;

export const DailyLogStatusSchema = z.enum([
  "complete",
  "partial_suspected",
  "confirmed_low",
  "unlogged",
]);
export type DailyLogStatus = z.infer<typeof DailyLogStatusSchema>;

export const AdaptiveTdeeEstimateSchema = z.object({
  estimatedTdeeKcal: z.number().positive(),
  priorTdeeKcal: z.number().positive(),
  observedTdeeKcal: z.number().positive().nullable(),
  bmrKcal: z.number().positive(),
  bmrFormula: z.enum(["katch_mcardle", "mifflin_st_jeor"]),
  credibilityWeight: z.number().min(0).max(1),
  validLoggedDays14: z.number().int().min(0).max(14),
  suspectedPartialDateKeys: z.array(z.string()),
  weeklyWeightChangeKg: z.number(),
  weeklyWeightChangePctBW: z.number(),
  currentTrendWeightKg: z.number().positive(),
  recompSignal: z.object({
    detected: z.boolean(),
    summary: z.string(),
  }),
});
export type AdaptiveTdeeEstimate = z.infer<typeof AdaptiveTdeeEstimateSchema>;

export const WorkoutDemandTierSchema = z.enum([
  "rest",
  "accessory",
  "standard_compound",
  "high_glycogen",
]);
export type WorkoutDemandTier = z.infer<typeof WorkoutDemandTierSchema>;

export const DailyFuelTargetSchema = z.object({
  dateKey: z.string(),
  basePhaseKcal: z.number().positive(),
  liftDayDeltaKcal: z.number(),
  netTargetKcal: z.number().positive(),
  restDayTargetKcal: z.number().positive(),
  weeklyTotalKcalInvariant: z.number().positive(),
  demandTier: WorkoutDemandTierSchema,
  demandMultiplier: z.number().nonnegative(),
  workoutTitle: z.string().optional(),
  workoutTonnageKg: z.number().nonnegative().optional(),
  targets: NutrientProfileSchema,
  explanation: z.string(),
});
export type DailyFuelTarget = z.infer<typeof DailyFuelTargetSchema>;

export const CompoundLiftDiagnosticSchema = z.object({
  exerciseTemplateId: z.string(),
  exerciseTitle: z.string(),
  baselineE1rmKg: z.number().nonnegative(),
  latestE1rmKg: z.number().nonnegative(),
  e1rmDeltaPct: z.number(),
  latestFatigueDropOffRatio: z.number().min(0).max(1),
  workingSetsCount: z.number().int().nonnegative(),
  exposuresAnalyzed: z.number().int().nonnegative(),
  status: z.enum(["retaining", "progressing", "dipping", "insufficient_data"]),
});
export type CompoundLiftDiagnostic = z.infer<typeof CompoundLiftDiagnosticSchema>;

export const CutShieldDecisionSchema = z.object({
  phaseType: PhaseTypeSchema,
  status: z.enum(["protected", "cut_shield_alert", "bulk_unlock_volume", "bulk_trim_surplus"]),
  headline: z.string(),
  rationale: z.string(),
  strengthRetentionPct: z.number(),
  recommendedCalorieDeltaKcal: z.number(),
  recommendedRoutineAction: z.enum(["none", "trim_late_set", "add_priority_set"]),
  affectedExercises: z.array(
    z.object({
      routineId: z.string().optional(),
      routineTitle: z.string().optional(),
      exerciseTemplateId: z.string(),
      exerciseTitle: z.string(),
      fromWorkingSets: z.number().int(),
      toWorkingSets: z.number().int(),
      reason: z.string(),
    })
  ),
  compoundDiagnostics: z.array(CompoundLiftDiagnosticSchema),
});
export type CutShieldDecision = z.infer<typeof CutShieldDecisionSchema>;

export const MuscleVolumeAuditItemSchema = z.object({
  muscleBucket: z.string(),
  weeklyDirectSets: z.number(),
  optimalMinSets: z.number(),
  optimalMaxSets: z.number(),
  isPriority: z.boolean(),
  status: z.enum(["under_mev", "optimal", "over_mrv_risk"]),
});
export type MuscleVolumeAuditItem = z.infer<typeof MuscleVolumeAuditItemSchema>;

export const RoutineExerciseDiffSchema = z.object({
  exerciseTemplateId: z.string(),
  exerciseTitle: z.string(),
  primaryMuscle: HevyMuscleGroupSchema,
  beforeWorkingSets: z.number().int(),
  afterWorkingSets: z.number().int(),
  warmupSetsPreserved: z.number().int(),
  beforeRepRange: z.string(),
  afterRepRange: z.string(),
  restSeconds: z.number().int(),
  coachingNote: z.string(),
  changeReason: z.string(),
});
export type RoutineExerciseDiff = z.infer<typeof RoutineExerciseDiffSchema>;

export const RoutineConversionPlanSchema = z.object({
  sourceRoutineId: z.string().optional(),
  title: z.string(),
  targetPhase: PhaseTypeSchema,
  estimatedDurationMinutes: z.number().int(),
  exerciseDiffs: z.array(RoutineExerciseDiffSchema),
  hevyWritePayload: HevyRoutineWritePayloadSchema,
});
export type RoutineConversionPlan = z.infer<typeof RoutineConversionPlanSchema>;

export const RoutineSnapshotRecordSchema = z.object({
  snapshotId: z.string(),
  userId: z.string(),
  createdAt: z.string(),
  reason: z.enum([
    "cut_conversion",
    "bulk_conversion",
    "cut_shield_trim",
    "bulk_governor_add",
    "ai_new_split",
  ]),
  hevyRoutineId: z.string(),
  routineTitle: z.string(),
  preMutationRoutine: HevyRoutineSchema,
  diffSummary: z.array(z.string()),
  restoredAt: z.string().optional(),
});
export type RoutineSnapshotRecord = z.infer<typeof RoutineSnapshotRecordSchema>;

export const WorkoutNoteDiagnosticSchema = z.object({
  workoutId: z.string(),
  workoutTitle: z.string(),
  matchedKeywords: z.array(z.string()),
  WindowHours: z.number().default(36),
  flaggedDeficits: z.array(
    z.object({
      nutrient: z.enum(["carbs", "sodium", "potassium", "iron", "calories"]),
      actualAmount: z.number(),
      expectedAmount: z.number(),
      unit: z.string(),
      recommendation: z.string(),
    })
  ),
  summary: z.string(),
});
export type WorkoutNoteDiagnostic = z.infer<typeof WorkoutNoteDiagnosticSchema>;

export const CutBulkAppStateSchema = z.object({
  version: z.number().int().default(1),
  profile: LifterProfileSchema,
  phaseConfig: PhaseConfigSchema,
  scaleEntries: z.array(ScaleEntrySchema).default([]),
  confirmedLowCalorieDateKeys: z.array(z.string()).default([]),
  incompleteLogDateKeys: z.array(z.string()).optional(),
  favoriteFoodKeys: z.array(z.string()).optional(),
  hevyWorkoutBurnOverrides: z.record(z.string(), z.number().nonnegative()).optional(),
  utensils: z.array(HouseholdUtensilSchema).default([]),
  recipes: z.array(HouseholdRecipeSchema).default([]),
  brands: z.array(HouseholdBrandSchema).default([]),
  mealLogs: z.array(MealLogSchema).default([]),
  extraActivities: z.array(ExtraActivityLogSchema).optional(),
  habits: z.array(UserDishHabitSchema).default([]),
  hevyWorkouts: z.array(HevyWorkoutSchema).default([]),
  hevyRoutines: z.array(HevyRoutineSchema).default([]),
  routineSnapshots: z.array(RoutineSnapshotRecordSchema).default([]),
  lastHevySyncAt: z.string().optional(),
  updatedAt: z.string().optional(),
  deletedRecordIds: z.array(z.string()).optional(),
});
export type CutBulkAppState = z.infer<typeof CutBulkAppStateSchema>;

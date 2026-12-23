import { z } from "zod";

/**
 * Verbatim Official Hevy OpenAPI 3.0 Schemas (`developers.hevy.com/openapi.json`)
 */

export const HevyMuscleGroupSchema = z.enum([
  "abdominals",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quadriceps",
  "hamstrings",
  "calves",
  "glutes",
  "abductors",
  "adductors",
  "lats",
  "upper_back",
  "traps",
  "lower_back",
  "chest",
  "cardio",
  "neck",
  "full_body",
  "other",
]);
export type HevyMuscleGroup = z.infer<typeof HevyMuscleGroupSchema>;

export const HevyEquipmentCategorySchema = z.enum([
  "none",
  "barbell",
  "dumbbell",
  "kettlebell",
  "machine",
  "plate",
  "resistance_band",
  "suspension",
  "other",
]);
export type HevyEquipmentCategory = z.infer<typeof HevyEquipmentCategorySchema>;

export const HevySetTypeSchema = z.enum(["warmup", "normal", "failure", "dropset"]);
export type HevySetType = z.infer<typeof HevySetTypeSchema>;

export const HevyRepRangeSchema = z.object({
  start: z.number().nullable(),
  end: z.number().nullable(),
});
export type HevyRepRange = z.infer<typeof HevyRepRangeSchema>;

export const HevyExerciseNoteSchema = z.object({
  id: z.string(),
  content: z.string(),
  created_at: z.string(),
});
export type HevyExerciseNote = z.infer<typeof HevyExerciseNoteSchema>;

export const HevyExerciseNoteInputSchema = z.object({
  content: z.string().min(1).max(10_000),
});
export type HevyExerciseNoteInput = z.infer<typeof HevyExerciseNoteInputSchema>;

// ---------------------------------------------------------------------------
// User Info (`GET /v1/user/info` -> `{ data: HevyUserInfo }`)
// ---------------------------------------------------------------------------

export const HevyUserInfoSchema = z.object({
  id: z.string(),
  username: z.string(),
  name: z.string().optional().default(""),
  url: z.string().optional(),
  weight_unit: z.enum(["kg", "lbs"]).optional().default("kg"),
  distance_unit: z.string().optional(),
  is_pro: z.boolean().optional().default(false),
});
export type HevyUserInfo = z.infer<typeof HevyUserInfoSchema>;

// ---------------------------------------------------------------------------
// Exercise Templates & History
// ---------------------------------------------------------------------------

export const HevyExerciseTemplateSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string().default("weight_reps"),
  primary_muscle_group: HevyMuscleGroupSchema,
  secondary_muscle_groups: z.array(HevyMuscleGroupSchema).default([]),
  equipment: HevyEquipmentCategorySchema.default("other"),
  is_custom: z.boolean().default(false),
  thumbnail_url: z.string().nullable().optional(),
});
export type HevyExerciseTemplate = z.infer<typeof HevyExerciseTemplateSchema>;

export const HevyExerciseHistoryEntrySchema = z.object({
  workout_id: z.string(),
  workout_title: z.string(),
  workout_start_time: z.string(),
  workout_end_time: z.string(),
  exercise_template_id: z.string(),
  weight_kg: z.number().nullable().optional(),
  reps: z.number().int().nullable().optional(),
  distance_meters: z.number().nullable().optional(),
  duration_seconds: z.number().nullable().optional(),
  rpe: z.number().nullable().optional(),
  custom_metric: z.number().nullable().optional(),
  set_type: HevySetTypeSchema.default("normal"),
});
export type HevyExerciseHistoryEntry = z.infer<typeof HevyExerciseHistoryEntrySchema>;

// ---------------------------------------------------------------------------
// Routines & Routine Folders
// ---------------------------------------------------------------------------

export const HevyRoutineSetSchema = z.object({
  index: z.number().int().optional(),
  type: HevySetTypeSchema.default("normal"),
  weight_kg: z.number().nullable().optional(),
  reps: z.number().int().nullable().optional(),
  rep_range: HevyRepRangeSchema.nullable().optional(),
  distance_meters: z.number().nullable().optional(),
  duration_seconds: z.number().nullable().optional(),
  custom_metric: z.number().nullable().optional(),
});
export type HevyRoutineSet = z.infer<typeof HevyRoutineSetSchema>;

export const HevyRoutineExerciseSchema = z.object({
  index: z.number().int().optional(),
  title: z.string().optional(),
  exercise_template_id: z.string(),
  superset_id: z.number().int().nullable().optional(),
  rest_seconds: z.number().int().nullable().optional(),
  notes: z.string().nullable().optional(),
  pinned_notes: z.array(HevyExerciseNoteSchema).optional().default([]),
  sets: z.array(HevyRoutineSetSchema),
});
export type HevyRoutineExercise = z.infer<typeof HevyRoutineExerciseSchema>;

export const HevyRoutineSchema = z.object({
  id: z.string(),
  title: z.string(),
  folder_id: z.number().nullable().optional(),
  notes: z.string().nullable().optional(),
  updated_at: z.string().optional(),
  created_at: z.string().optional(),
  exercises: z.array(HevyRoutineExerciseSchema),
});
export type HevyRoutine = z.infer<typeof HevyRoutineSchema>;

export const HevyRoutineWriteSetSchema = z.object({
  type: HevySetTypeSchema,
  weight_kg: z.number().nullable().optional(),
  reps: z.number().int().nullable().optional(),
  distance_meters: z.number().int().nullable().optional(),
  duration_seconds: z.number().int().nullable().optional(),
  custom_metric: z.number().nullable().optional(),
  rep_range: z
    .object({
      start: z.number().int(),
      end: z.number().int(),
    })
    .nullable()
    .optional(),
});
export type HevyRoutineWriteSet = z.infer<typeof HevyRoutineWriteSetSchema>;

export const HevyRoutineWriteExerciseSchema = z.object({
  exercise_template_id: z.string(),
  superset_id: z.number().int().nullable().optional(),
  rest_seconds: z.number().int().nullable().optional(),
  pinned_notes: z.array(HevyExerciseNoteInputSchema).optional(),
  sets: z.array(HevyRoutineWriteSetSchema),
});
export type HevyRoutineWriteExercise = z.infer<typeof HevyRoutineWriteExerciseSchema>;

export const HevyRoutineWritePayloadSchema = z.object({
  routine: z.object({
    title: z.string().min(1),
    folder_id: z.number().nullable().optional(),
    notes: z.string().nullable().optional(),
    exercises: z.array(HevyRoutineWriteExerciseSchema),
  }),
});
export type HevyRoutineWritePayload = z.infer<typeof HevyRoutineWritePayloadSchema>;

export const HevyRoutineFolderSchema = z.object({
  id: z.number(),
  index: z.number().int(),
  title: z.string(),
  updated_at: z.string().optional(),
  created_at: z.string().optional(),
});
export type HevyRoutineFolder = z.infer<typeof HevyRoutineFolderSchema>;

// ---------------------------------------------------------------------------
// Workouts & Media
// ---------------------------------------------------------------------------

export const HevyWorkoutMediaSchema = z.object({
  type: z.enum(["image", "video"]),
  url: z.string(),
  thumbnail_url: z.string().optional(),
});
export type HevyWorkoutMedia = z.infer<typeof HevyWorkoutMediaSchema>;

export const HevyWorkoutSetSchema = z.object({
  index: z.number().int().optional(),
  type: HevySetTypeSchema.default("normal"),
  weight_kg: z.number().nullable().optional(),
  reps: z.number().int().nullable().optional(),
  distance_meters: z.number().nullable().optional(),
  duration_seconds: z.number().nullable().optional(),
  rpe: z.number().nullable().optional(),
  custom_metric: z.number().nullable().optional(),
});
export type HevyWorkoutSet = z.infer<typeof HevyWorkoutSetSchema>;

export const HevyWorkoutExerciseSchema = z.object({
  index: z.number().int().optional(),
  title: z.string(),
  notes: z.string().nullable().optional(),
  pinned_notes: z.array(HevyExerciseNoteSchema).optional(),
  exercise_template_id: z.string(),
  superset_id: z.number().int().nullable().optional(),
  sets: z.array(HevyWorkoutSetSchema),
});
export type HevyWorkoutExercise = z.infer<typeof HevyWorkoutExerciseSchema>;

export const HevyWorkoutSchema = z.object({
  id: z.string(),
  title: z.string(),
  routine_id: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  start_time: z.string(),
  end_time: z.string(),
  updated_at: z.string().optional(),
  created_at: z.string().optional(),
  media: z.array(HevyWorkoutMediaSchema).optional().default([]),
  exercises: z.array(HevyWorkoutExerciseSchema),
});
export type HevyWorkout = z.infer<typeof HevyWorkoutSchema>;

// ---------------------------------------------------------------------------
// Body Measurements (Preserve all 16 optional fields on PUT!)
// ---------------------------------------------------------------------------

export const HEVY_MEASUREMENT_MUTABLE_FIELDS = [
  "weight_kg",
  "lean_mass_kg",
  "fat_percent",
  "neck_cm",
  "shoulder_cm",
  "chest_cm",
  "left_bicep_cm",
  "right_bicep_cm",
  "left_forearm_cm",
  "right_forearm_cm",
  "abdomen",
  "waist",
  "hips",
  "left_thigh",
  "right_thigh",
  "left_calf",
  "right_calf",
] as const;

export const HevyPutBodyMeasurementSchema = z.object({
  weight_kg: z.number().nullable().optional(),
  lean_mass_kg: z.number().nullable().optional(),
  fat_percent: z.number().nullable().optional(),
  neck_cm: z.number().nullable().optional(),
  shoulder_cm: z.number().nullable().optional(),
  chest_cm: z.number().nullable().optional(),
  left_bicep_cm: z.number().nullable().optional(),
  right_bicep_cm: z.number().nullable().optional(),
  left_forearm_cm: z.number().nullable().optional(),
  right_forearm_cm: z.number().nullable().optional(),
  abdomen: z.number().nullable().optional(),
  waist: z.number().nullable().optional(),
  hips: z.number().nullable().optional(),
  left_thigh: z.number().nullable().optional(),
  right_thigh: z.number().nullable().optional(),
  left_calf: z.number().nullable().optional(),
  right_calf: z.number().nullable().optional(),
});
export type HevyPutBodyMeasurement = z.infer<typeof HevyPutBodyMeasurementSchema>;

export const HevyBodyMeasurementSchema = HevyPutBodyMeasurementSchema.extend({
  date: z.string(), // YYYY-MM-DD
  picture_url: z.string().nullable().optional(),
});
export type HevyBodyMeasurement = z.infer<typeof HevyBodyMeasurementSchema>;

// ---------------------------------------------------------------------------
// OAuth Token & Webhook Payloads
// ---------------------------------------------------------------------------

export const HevyOAuthTokenRecordSchema = z.object({
  hevyUserId: z.string(),
  username: z.string(),
  profilePic: z.string().nullable().optional(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAtMs: z.number().int(),
  weightUnit: z.enum(["kg", "lbs"]).default("kg"),
  isPro: z.boolean().default(false),
  connectedAt: z.string(),
  updatedAt: z.string(),
});
export type HevyOAuthTokenRecord = z.infer<typeof HevyOAuthTokenRecordSchema>;

export const HevyWebhookPayloadSchema = z.object({
  type: z.string().default("workout.created"),
  workoutId: z.string(),
  userId: z.string().optional(),
});
export type HevyWebhookPayload = z.infer<typeof HevyWebhookPayloadSchema>;

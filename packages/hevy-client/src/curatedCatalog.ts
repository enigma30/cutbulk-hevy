import type {
  HevyEquipmentCategory,
  HevyExerciseTemplate,
  HevyMuscleGroup,
} from "@cutbulk/shared";

function tpl(
  id: string,
  title: string,
  primary: HevyMuscleGroup,
  equipment: HevyEquipmentCategory,
  secondary: HevyMuscleGroup[] = [],
  type = "weight_reps"
): HevyExerciseTemplate {
  return {
    id,
    title,
    type,
    primary_muscle_group: primary,
    secondary_muscle_groups: secondary,
    equipment,
    is_custom: false,
    thumbnail_url: null,
  };
}

/**
 * Verified 76-movement offline & sample sandbox Hevy ExerciseTemplate catalog.
 * Covers all 20 official `HevyMuscleGroup` values and all 9 `HevyEquipmentCategory` values.
 */
export const CURATED_HEVY_EXERCISE_CATALOG: HevyExerciseTemplate[] = [
  // --- Chest (9) ---
  tpl("79D0BB3A", "Bench Press (Barbell)", "chest", "barbell", ["triceps", "shoulders"]),
  tpl("50DFDFAB", "Incline Bench Press (Dumbbell)", "chest", "dumbbell", ["shoulders", "triceps"]),
  tpl("3A9B1F04", "Incline Bench Press (Barbell)", "chest", "barbell", ["shoulders", "triceps"]),
  tpl("A4B1C201", "Bench Press (Dumbbell)", "chest", "dumbbell", ["triceps", "shoulders"]),
  tpl("7EB204C1", "Chest Fly (Machine)", "chest", "machine", ["shoulders"]),
  tpl("91C3E4A2", "Cable Crossover Fly", "chest", "machine", ["shoulders"]),
  tpl("B201F4D8", "Chest Press (Machine)", "chest", "machine", ["triceps", "shoulders"]),
  tpl("392887AA", "Push Up", "chest", "none", ["triceps", "shoulders", "abdominals"], "reps_only"),
  tpl("C84E1B20", "Chest Dip (Weighted)", "chest", "plate", ["triceps", "shoulders"]),

  // --- Lats & Upper Back & Traps & Lower Back (16) ---
  tpl("1B2B1E7C", "Pull Up", "lats", "none", ["biceps", "upper_back"], "bodyweight_weighted"),
  tpl("29083183", "Chin Up", "lats", "none", ["biceps", "forearms"], "bodyweight_weighted"),
  tpl("6A6C31A5", "Lat Pulldown (Cable/Machine)", "lats", "machine", ["biceps", "upper_back"]),
  tpl("D14A9F03", "Close-Grip Lat Pulldown", "lats", "machine", ["biceps", "upper_back"]),
  tpl("E25B8C11", "Straight Arm Lat Pulldown", "lats", "machine", ["triceps"]),
  tpl("D9E7A204", "One Arm Dumbbell Row", "lats", "dumbbell", ["upper_back", "biceps"]),
  tpl("55E6546F", "Bent Over Row (Barbell)", "upper_back", "barbell", ["lats", "biceps", "lower_back"]),
  tpl("039A3B12", "Seated Cable Row", "upper_back", "machine", ["lats", "biceps"]),
  tpl("8F4C2D19", "Chest Supported T-Bar Row", "upper_back", "machine", ["lats", "biceps"]),
  tpl("4E7A1B33", "Chest Supported Incline Row (Dumbbell)", "upper_back", "dumbbell", ["lats", "biceps"]),
  tpl("6C9D2E41", "Inverted Row (Suspension)", "upper_back", "suspension", ["lats", "biceps"], "reps_only"),
  tpl("BE640BA0", "Face Pull", "upper_back", "machine", ["shoulders", "traps"]),
  tpl("0B841777", "Barbell Shrug", "traps", "barbell", ["forearms"]),
  tpl("ABEC557F", "Dumbbell Shrug", "traps", "dumbbell", ["forearms"]),
  tpl("C6272009", "Deadlift (Barbell)", "lower_back", "barbell", [
    "hamstrings",
    "glutes",
    "upper_back",
    "traps",
    "forearms",
  ]),
  tpl("71D4E902", "Back Extension (Weighted)", "lower_back", "plate", ["glutes", "hamstrings"]),

  // --- Quadriceps (8) ---
  tpl("D04AC939", "Squat (Barbell)", "quadriceps", "barbell", ["glutes", "hamstrings", "lower_back"]),
  tpl("5046D0A9", "Front Squat (Barbell)", "quadriceps", "barbell", ["glutes", "upper_back", "abdominals"]),
  tpl("AC5A4C58", "Hack Squat (Machine)", "quadriceps", "machine", ["glutes"]),
  tpl("C7973E0E", "Leg Press (Machine)", "quadriceps", "machine", ["glutes", "hamstrings"]),
  tpl("B5D3A742", "Bulgarian Split Squat", "quadriceps", "dumbbell", ["glutes", "hamstrings"]),
  tpl("5E1A7777", "Walking Lunge (Dumbbell)", "quadriceps", "dumbbell", ["glutes", "hamstrings"]),
  tpl("3D0C7C75", "Goblet Squat (Kettlebell)", "quadriceps", "kettlebell", ["glutes", "abdominals"]),
  tpl("75A4F6C4", "Leg Extension (Machine)", "quadriceps", "machine", []),

  // --- Hamstrings (5) ---
  tpl("2B4B7310", "Romanian Deadlift (Barbell)", "hamstrings", "barbell", ["glutes", "lower_back"]),
  tpl("72CFFAD5", "Romanian Deadlift (Dumbbell)", "hamstrings", "dumbbell", ["glutes", "lower_back"]),
  tpl("B8127AD1", "Lying Leg Curl (Machine)", "hamstrings", "machine", ["calves"]),
  tpl("11A123F3", "Seated Leg Curl (Machine)", "hamstrings", "machine", []),
  tpl("9A2E5C18", "Nordic Hamstring Curl", "hamstrings", "none", ["glutes"], "reps_only"),

  // --- Glutes, Abductors, Adductors, Calves (9) ---
  tpl("D57C2EC7", "Hip Thrust (Barbell)", "glutes", "barbell", ["hamstrings", "quadriceps"]),
  tpl("98F0B412", "Glute Kickback (Machine)", "glutes", "machine", ["hamstrings"]),
  tpl("F8A0F421", "Kettlebell Swing", "glutes", "kettlebell", ["hamstrings", "lower_back", "shoulders"]),
  tpl("F4B4C6EE", "Hip Abduction (Machine)", "abductors", "machine", ["glutes"]),
  tpl("83A1C9E4", "Banded Lateral Walk", "abductors", "resistance_band", ["glutes"], "reps_only"),
  tpl("8BEBFED6", "Hip Adduction (Machine)", "adductors", "machine", ["glutes"]),
  tpl("41C8E7B2", "Copenhagen Side Plank", "adductors", "none", ["abdominals"], "duration"),
  tpl("06745E58", "Standing Calf Raise", "calves", "machine", []),
  tpl("062AB91A", "Seated Calf Raise", "calves", "plate", []),

  // --- Shoulders (7) ---
  tpl("7B8D84E8", "Overhead Press (Barbell)", "shoulders", "barbell", ["triceps", "upper_back"]),
  tpl("878CD1D0", "Seated Shoulder Press (Dumbbell)", "shoulders", "dumbbell", ["triceps"]),
  tpl("A69FF221", "Shoulder Press (Machine)", "shoulders", "machine", ["triceps"]),
  tpl("422B08F1", "Lateral Raise (Dumbbell)", "shoulders", "dumbbell", ["traps"]),
  tpl("BE289E45", "Cable Lateral Raise", "shoulders", "machine", []),
  tpl("E5988A0A", "Reverse Pec Deck (Rear Delt)", "shoulders", "machine", ["upper_back", "traps"]),
  tpl("19F3D2A7", "Band Pull-Apart", "shoulders", "resistance_band", ["upper_back", "traps"], "reps_only"),

  // --- Biceps, Triceps, Forearms (11) ---
  tpl("A5AC6449", "Barbell Curl", "biceps", "barbell", ["forearms"]),
  tpl("4F942934", "EZ-Bar Preacher Curl", "biceps", "barbell", ["forearms"]),
  tpl("81229927", "Incline Dumbbell Curl", "biceps", "dumbbell", ["forearms"]),
  tpl("7E3BC8B6", "Hammer Curl (Dumbbell)", "biceps", "dumbbell", ["forearms"]),
  tpl("ADA8623C", "Cable Bicep Curl", "biceps", "machine", ["forearms"]),
  tpl("93A552C6", "Triceps Rope Pushdown", "triceps", "machine", []),
  tpl("B5EFBF9C", "Overhead Triceps Extension", "triceps", "dumbbell", []),
  tpl("875F585F", "Skullcrusher (EZ-Bar)", "triceps", "barbell", []),
  tpl("35B51B87", "Close-Grip Bench Press (Barbell)", "triceps", "barbell", ["chest", "shoulders"]),
  tpl("1006DF48", "Wrist Curl (Dumbbell)", "forearms", "dumbbell", []),
  tpl("50C613D0", "Farmer's Walk (Kettlebell)", "forearms", "kettlebell", ["traps", "abdominals", "calves"]),

  // --- Abdominals, Neck, Full Body, Cardio, Other (11) ---
  tpl("F8356514", "Hanging Leg Raise", "abdominals", "none", ["forearms"], "reps_only"),
  tpl("23A48484", "Cable Crunch", "abdominals", "machine", []),
  tpl("99D5F10E", "Ab Wheel Rollout", "abdominals", "other", ["shoulders", "lats"], "reps_only"),
  tpl("C6C9B8A0", "Plank", "abdominals", "none", ["shoulders", "glutes"], "duration"),
  tpl("52E1A4C9", "Suspension Pike Rollout", "abdominals", "suspension", ["shoulders"], "reps_only"),
  tpl("31A8D0F2", "Neck Harness Extension", "neck", "plate", ["traps"]),
  tpl("D2E810A4", "Clean and Press (Barbell)", "full_body", "barbell", [
    "shoulders",
    "quadriceps",
    "glutes",
    "traps",
  ]),
  tpl("64B7F2C1", "Thruster (Dumbbell)", "full_body", "dumbbell", ["quadriceps", "shoulders", "glutes"]),
  tpl("1B89CA1B", "Rowing Ergometer", "cardio", "machine", ["upper_back", "quadriceps"], "distance_duration"),
  tpl("243710DE", "Incline Treadmill Walk", "cardio", "machine", ["calves", "glutes"], "distance_duration"),
  tpl("77F0C3E5", "Prowler Sled Push", "other", "other", ["quadriceps", "glutes", "calves"]),
];

export function buildTemplatesMap(
  templates: HevyExerciseTemplate[]
): Record<string, HevyExerciseTemplate> {
  const map: Record<string, HevyExerciseTemplate> = {};
  for (const template of templates) {
    map[template.id] = template;
  }
  return map;
}

export const CURATED_HEVY_TEMPLATES_BY_ID: Record<string, HevyExerciseTemplate> =
  buildTemplatesMap(CURATED_HEVY_EXERCISE_CATALOG);

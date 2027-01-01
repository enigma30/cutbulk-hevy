import type {
  CutBulkAppState,
  ExtraActivityLog,
  HevyRoutine,
  HevyWorkout,
  HouseholdBrand,
  HouseholdRecipe,
  HouseholdUtensil,
  MealLog,
  RoutineSnapshotRecord,
  ScaleEntry,
  UserDishHabit,
} from "@cutbulk/shared";

const MAX_DELETED_IDS = 300;

export function appendDeletedRecordId(
  existing: readonly string[] | undefined,
  deletedId: string
): string[] {
  const clean = deletedId.trim();
  if (!clean) return [...(existing ?? [])];
  const filtered = (existing ?? []).filter((id) => id !== clean);
  return [clean, ...filtered].slice(0, MAX_DELETED_IDS);
}

function mergeByIdWithTimestamp<T extends { id: string }>(
  localItems: readonly T[],
  remoteItems: readonly T[],
  deletedSet: ReadonlySet<string>,
  getIsoTimestamp: (item: T) => string
): { items: T[]; addedFromRemote: number } {
  const map = new Map<string, T>();
  for (const item of localItems) {
    if (!deletedSet.has(item.id)) {
      map.set(item.id, item);
    }
  }
  let addedFromRemote = 0;
  for (const rem of remoteItems) {
    if (deletedSet.has(rem.id)) continue;
    const loc = map.get(rem.id);
    if (!loc) {
      map.set(rem.id, rem);
      addedFromRemote += 1;
    } else if (getIsoTimestamp(rem) > getIsoTimestamp(loc)) {
      map.set(rem.id, rem);
    }
  }
  return { items: Array.from(map.values()), addedFromRemote };
}

function mergeScaleEntries(
  localEntries: readonly ScaleEntry[],
  remoteEntries: readonly ScaleEntry[]
): ScaleEntry[] {
  const byDate = new Map<string, ScaleEntry>();
  for (const entry of remoteEntries) {
    if (entry.dateKey) byDate.set(entry.dateKey, entry);
  }
  for (const loc of localEntries) {
    if (!loc.dateKey) continue;
    const rem = byDate.get(loc.dateKey);
    if (!rem) {
      byDate.set(loc.dateKey, loc);
    } else if (loc.source === "hevy" && rem.source !== "hevy") {
      byDate.set(loc.dateKey, loc);
    } else if (rem.source === "hevy" && loc.source !== "hevy") {
      byDate.set(loc.dateKey, rem);
    } else {
      byDate.set(loc.dateKey, loc);
    }
  }
  return Array.from(byDate.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

function mergeHabits(
  localHabits: readonly UserDishHabit[],
  remoteHabits: readonly UserDishHabit[]
): UserDishHabit[] {
  const keyOf = (h: UserDishHabit) => `${h.userId}::${h.sourceType}::${h.sourceId}::${h.mealSlot}`;
  const map = new Map<string, UserDishHabit>();
  for (const h of localHabits) map.set(keyOf(h), h);
  for (const h of remoteHabits) {
    const k = keyOf(h);
    const cur = map.get(k);
    if (!cur || h.updatedAt > cur.updatedAt) {
      map.set(k, h);
    }
  }
  return Array.from(map.values());
}

export interface MergeCutBulkStatesResult {
  merged: CutBulkAppState;
  addedFromRemoteMeals: number;
  addedFromRemoteRecipes: number;
  addedFromRemoteBrands: number;
  addedFromRemoteUtensils?: number;
}

/**
 * Non-destructively merges local device state with remote Cloud Run / Firestore state
 * per record ID and timestamp, respecting deletedRecordIds tombstones so a stale phone
 * or browser tab can never wipe meals, recipes, pantry items, or weigh-ins logged on another device.
 */
export function mergeCutBulkStates(
  local: CutBulkAppState,
  remote: CutBulkAppState
): MergeCutBulkStatesResult {
  const deletedList = Array.from(
    new Set([...(local.deletedRecordIds ?? []), ...(remote.deletedRecordIds ?? [])])
  ).slice(0, MAX_DELETED_IDS);
  const deletedSet = new Set(deletedList);

  const localTs = local.updatedAt ?? "";
  const remoteTs = remote.updatedAt ?? "";
  const preferRemoteScalars =
    (!local.phaseConfig.onboardingCompleted && Boolean(remote.phaseConfig.onboardingCompleted)) ||
    (Boolean(remote.phaseConfig.onboardingCompleted) && remoteTs > localTs);

  const primary = preferRemoteScalars ? remote : local;
  const secondary = preferRemoteScalars ? local : remote;

  const mealsMerged = mergeByIdWithTimestamp<MealLog>(
    local.mealLogs,
    remote.mealLogs,
    deletedSet,
    (m) => m.loggedAt
  );
  mealsMerged.items.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

  const recipesMerged = mergeByIdWithTimestamp<HouseholdRecipe>(
    local.recipes,
    remote.recipes,
    deletedSet,
    (r) => r.updatedAt
  );

  const brandsMerged = mergeByIdWithTimestamp<HouseholdBrand>(
    local.brands,
    remote.brands,
    deletedSet,
    (b) => b.updatedAt
  );

  const utensilsMerged = mergeByIdWithTimestamp<HouseholdUtensil>(
    local.utensils ?? [],
    remote.utensils ?? [],
    deletedSet,
    (u) => u.createdAt
  );

  const extrasMerged = mergeByIdWithTimestamp<ExtraActivityLog>(
    local.extraActivities ?? [],
    remote.extraActivities ?? [],
    deletedSet,
    (a) => a.loggedAt
  );
  extrasMerged.items.sort((a, b) => b.loggedAt.localeCompare(a.loggedAt));

  const workoutsMerged = mergeByIdWithTimestamp<HevyWorkout>(
    local.hevyWorkouts,
    remote.hevyWorkouts,
    deletedSet,
    (w) => w.updated_at ?? w.start_time
  );
  workoutsMerged.items.sort((a, b) => b.start_time.localeCompare(a.start_time));

  const routinesMerged = mergeByIdWithTimestamp<HevyRoutine>(
    local.hevyRoutines,
    remote.hevyRoutines,
    deletedSet,
    (r) => r.updated_at ?? ""
  );

  const snapshotsMap = new Map<string, RoutineSnapshotRecord>();
  for (const s of [...remote.routineSnapshots, ...local.routineSnapshots]) {
    if (!deletedSet.has(s.snapshotId)) {
      snapshotsMap.set(s.snapshotId, s);
    }
  }
  const routineSnapshots = Array.from(snapshotsMap.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 40);

  const confirmedLowCalorieDateKeys = Array.from(
    new Set([
      ...(local.confirmedLowCalorieDateKeys ?? []),
      ...(remote.confirmedLowCalorieDateKeys ?? []),
    ])
  );
  const incompleteLogDateKeys = Array.from(
    new Set([
      ...(local.incompleteLogDateKeys ?? []),
      ...(remote.incompleteLogDateKeys ?? []),
    ])
  );
  const favoriteFoodKeys = Array.from(
    new Set([...(local.favoriteFoodKeys ?? []), ...(remote.favoriteFoodKeys ?? [])])
  );

  const hevyWorkoutBurnOverrides = {
    ...(secondary.hevyWorkoutBurnOverrides ?? {}),
    ...(primary.hevyWorkoutBurnOverrides ?? {}),
  };

  const latestSyncAt =
    (local.lastHevySyncAt ?? "") >= (remote.lastHevySyncAt ?? "")
      ? (local.lastHevySyncAt ?? remote.lastHevySyncAt)
      : remote.lastHevySyncAt;

  const latestUpdatedAt =
    localTs >= remoteTs ? (local.updatedAt ?? remote.updatedAt) : remote.updatedAt;

  return {
    merged: {
      version: Math.max(local.version || 1, remote.version || 1),
      profile: {
        ...primary.profile,
        hevyUserId: primary.profile.hevyUserId ?? secondary.profile.hevyUserId,
        hevyUsername: primary.profile.hevyUsername ?? secondary.profile.hevyUsername,
      },
      phaseConfig: {
        ...primary.phaseConfig,
        onboardingCompleted:
          Boolean(local.phaseConfig.onboardingCompleted) ||
          Boolean(remote.phaseConfig.onboardingCompleted),
      },
      scaleEntries: mergeScaleEntries(local.scaleEntries, remote.scaleEntries),
      confirmedLowCalorieDateKeys,
      incompleteLogDateKeys,
      favoriteFoodKeys,
      hevyWorkoutBurnOverrides,
      utensils: utensilsMerged.items,
      recipes: recipesMerged.items,
      brands: brandsMerged.items,
      mealLogs: mealsMerged.items,
      extraActivities: extrasMerged.items,
      habits: mergeHabits(local.habits, remote.habits),
      hevyWorkouts: workoutsMerged.items,
      hevyRoutines: routinesMerged.items,
      routineSnapshots,
      lastHevySyncAt: latestSyncAt,
      updatedAt: latestUpdatedAt,
      deletedRecordIds: deletedList,
    },
    addedFromRemoteMeals: mealsMerged.addedFromRemote,
    addedFromRemoteRecipes: recipesMerged.addedFromRemote,
    addedFromRemoteBrands: brandsMerged.addedFromRemote,
    addedFromRemoteUtensils: utensilsMerged.addedFromRemote,
  };
}

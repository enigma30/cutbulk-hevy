import { describe, expect, it } from "vitest";
import { CUTBULK_NAMESPACE, type CutBulkAppState } from "@cutbulk/shared";
import {
  LocalJsonCutBulkStore,
  MemoryCutBulkStore,
  stripPhotosForCloudSync,
} from "./index";

const SAMPLE_STATE: CutBulkAppState = {
  version: 1,
  profile: {
    userId: "lifter_primary",
    kitchenId: "cb_kitchen_default",
    displayName: "Athlete",
    ageYears: 29,
    heightCm: 176,
    sex: "unspecified",
    weightUnit: "kg",
    isHevyPro: false,
    activePantryPacks: ["global_lifter"],
  },
  phaseConfig: {
    phaseType: "cut",
    targetWeeklyRatePctBW: -0.6,
    plannedLiftDaysPerWeek: 4,
    sessionCapMinutes: 60,
    priorityMuscles: ["chest", "upper_back"],
    startedAtDateKey: "2026-12-22",
    optInWorkoutShareCard: false,
  },
  scaleEntries: [],
  confirmedLowCalorieDateKeys: [],
  utensils: [],
  recipes: [],
  brands: [],
  mealLogs: [],
  habits: [],
  hevyWorkouts: [],
  hevyRoutines: [],
  routineSnapshots: [],
};

describe("@cutbulk/storage", () => {
  it("rejects non-cutbulk_hevy_* storage keys to prevent namespace leaks", async () => {
    const map = new Map<string, string>();
    const driver = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
      removeItem: (k: string) => {
        map.delete(k);
      },
    };
    expect(() => new LocalJsonCutBulkStore(driver, "other_app_key")).toThrow();

    const store = new LocalJsonCutBulkStore(driver, CUTBULK_NAMESPACE.localStorage.appState);
    await store.saveState(SAMPLE_STATE);
    const loaded = await store.loadState();
    expect(loaded?.profile.userId).toBe("lifter_primary");
  });

  it("strips base64 photo URLs before cloud sync", async () => {
    const mem = new MemoryCutBulkStore({
      ...SAMPLE_STATE,
      mealLogs: [
        {
          id: "m1",
          userId: "lifter_primary",
          dateKey: "2026-12-22",
          loggedAt: "2026-12-22T12:00:00Z",
          mealSlot: "lunch",
          photoDataUrl: "data:image/jpeg;base64,AAAA",
          items: [],
          totalNutrients: {
            calories: 500,
            proteinG: 40,
            carbsG: 50,
            fatG: 12,
            fiberG: 6,
            ironMg: 2,
            calciumMg: 40,
            vitaminB12Mcg: 0.4,
            vitaminCMg: 10,
            sodiumMg: 200,
            potassiumMg: 400,
            saturatedFatG: 2,
            sugarG: 3,
          },
        },
      ],
    });
    const raw = (await mem.loadState())!;
    const stripped = stripPhotosForCloudSync(raw);
    expect(stripped.mealLogs[0].photoDataUrl).toBeUndefined();
  });
});

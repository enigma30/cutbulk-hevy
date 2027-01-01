import { describe, expect, it } from "vitest";
import { CUTBULK_NAMESPACE, type CutBulkAppState } from "@cutbulk/shared";
import {
  appendDeletedRecordId,
  LocalJsonCutBulkStore,
  MemoryCutBulkStore,
  mergeCutBulkStates,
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

  it("merges web and mobile states per record without wiping remote meals and respects delete tombstones", () => {
    const staleMobile: CutBulkAppState = {
      ...SAMPLE_STATE,
      updatedAt: "2027-01-01T08:00:00Z",
      mealLogs: [],
    };
    const newerWeb: CutBulkAppState = {
      ...SAMPLE_STATE,
      phaseConfig: { ...SAMPLE_STATE.phaseConfig, onboardingCompleted: true },
      updatedAt: "2027-01-01T10:00:00Z",
      mealLogs: [
        {
          id: "meal_web_1",
          userId: "lifter_primary",
          dateKey: "2027-01-01",
          loggedAt: "2027-01-01T09:30:00Z",
          mealSlot: "breakfast",
          items: [],
          totalNutrients: {
            calories: 420,
            proteinG: 35,
            carbsG: 40,
            fatG: 10,
            fiberG: 5,
            ironMg: 1,
            calciumMg: 20,
            vitaminB12Mcg: 0.2,
            vitaminCMg: 4,
            sodiumMg: 180,
            potassiumMg: 300,
            saturatedFatG: 2,
            sugarG: 4,
          },
        },
        {
          id: "meal_deleted_on_phone",
          userId: "lifter_primary",
          dateKey: "2027-01-01",
          loggedAt: "2027-01-01T08:15:00Z",
          mealSlot: "snack",
          items: [],
          totalNutrients: {
            calories: 150,
            proteinG: 10,
            carbsG: 15,
            fatG: 4,
            fiberG: 2,
            ironMg: 0,
            calciumMg: 10,
            vitaminB12Mcg: 0,
            vitaminCMg: 0,
            sodiumMg: 50,
            potassiumMg: 100,
            saturatedFatG: 1,
            sugarG: 2,
          },
        },
      ],
    };

    const mobileWithDelete: CutBulkAppState = {
      ...staleMobile,
      utensils: [
        {
          id: "ut_user_bowl_450",
          householdId: "cb_kitchen_default",
          name: "Medium Ceramic Bowl",
          utensilType: "bowl",
          volumeMl: 450,
          defaultFillPct: 0.85,
          calibrationMode: "water_measured",
          visualSummary: "450ml bowl",
          createdAt: "2027-01-01T08:05:00Z",
        },
      ],
      deletedRecordIds: appendDeletedRecordId(
        appendDeletedRecordId([], "meal_deleted_on_phone"),
        "ut_deleted_old"
      ),
    };

    const webWithBowls: CutBulkAppState = {
      ...newerWeb,
      utensils: [
        {
          id: "ut_web_prep_750",
          householdId: "cb_kitchen_default",
          name: "Glass Prep Box",
          utensilType: "meal_prep_box",
          volumeMl: 750,
          defaultFillPct: 0.85,
          calibrationMode: "water_measured",
          visualSummary: "750ml prep box",
          createdAt: "2027-01-01T09:50:00Z",
        },
        {
          id: "ut_deleted_old",
          householdId: "cb_kitchen_default",
          name: "Old Mug",
          utensilType: "cup",
          volumeMl: 300,
          defaultFillPct: 0.85,
          calibrationMode: "water_measured",
          visualSummary: "300ml mug",
          createdAt: "2026-12-30T09:00:00Z",
        },
      ],
    };

    const res = mergeCutBulkStates(mobileWithDelete, webWithBowls);
    expect(res.addedFromRemoteMeals).toBe(1);
    expect(res.addedFromRemoteUtensils).toBe(1);
    expect(res.merged.mealLogs.map((m) => m.id)).toEqual(["meal_web_1"]);
    expect(res.merged.utensils.map((u) => u.id).sort()).toEqual([
      "ut_user_bowl_450",
      "ut_web_prep_750",
    ]);
    expect(res.merged.phaseConfig.onboardingCompleted).toBe(true);
  });
});

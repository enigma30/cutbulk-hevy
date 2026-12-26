import { describe, expect, it } from "vitest";
import { ZERO_NUTRIENTS, type MealLog } from "@cutbulk/shared";
import {
  buildQuickFoodShortcuts,
  calibrateAiEstimate,
  getYesterdayRepeatCandidates,
  updateHabitsFromMeal,
} from "./index";

describe("@cutbulk/habit-engine", () => {
  it("learns EMA portion quantities and AI vision bias factors per athlete", () => {
    const meal: MealLog = {
      id: "m1",
      userId: "athlete_01",
      dateKey: "2026-12-22",
      loggedAt: "2026-12-22T12:00:00Z",
      mealSlot: "post_workout",
      items: [
        {
          id: "it1",
          sourceType: "brand",
          sourceId: "br_whey_isolate_std",
          name: "Whey Isolate",
          unit: "serving",
          aiEstimatedQty: 1,
          confirmedQty: 1.5,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: true,
          nutrientsSnapshot: ZERO_NUTRIENTS,
        },
      ],
      totalNutrients: ZERO_NUTRIENTS,
    };

    const h1 = updateHabitsFromMeal([], meal);
    const h2 = updateHabitsFromMeal(h1, meal);
    expect(h2[0].sampleCount).toBe(2);
    expect(h2[0].visionBiasFactor).toBeGreaterThan(1.1);

    const calibrated = calibrateAiEstimate({
      aiQty: 1,
      userId: "athlete_01",
      mealSlot: "post_workout",
      sourceType: "brand",
      sourceId: "br_whey_isolate_std",
      habits: h2,
    });
    expect(calibrated).toBeGreaterThan(1.1);
  });

  it("ranks Favorites first, then Recents, and returns Yesterday repeat candidates", () => {
    const mYesterday: MealLog = {
      id: "m_yest",
      userId: "athlete_01",
      dateKey: "2026-12-25",
      loggedAt: "2026-12-25T08:00:00Z",
      mealSlot: "breakfast",
      items: [
        {
          id: "it_oats",
          sourceType: "reference",
          sourceId: "oats_rolled_dry",
          name: "Rolled Oats",
          unit: "g",
          confirmedQty: 80,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: { ...ZERO_NUTRIENTS, calories: 311, proteinG: 11 },
        },
        {
          id: "it_eggs",
          sourceType: "reference",
          sourceId: "eggs_whole",
          name: "Whole Eggs",
          unit: "g",
          confirmedQty: 150,
          modifierApplied: false,
          confidence: "high",
          alternatives: [],
          userEdited: false,
          nutrientsSnapshot: { ...ZERO_NUTRIENTS, calories: 215, proteinG: 19 },
        },
      ],
      totalNutrients: { ...ZERO_NUTRIENTS, calories: 526, proteinG: 30 },
    };

    const shortcuts = buildQuickFoodShortcuts({
      mealLogs: [mYesterday],
      favoriteFoodKeys: ["reference:eggs_whole"],
      mealSlot: "breakfast",
    });
    expect(shortcuts).toHaveLength(2);
    expect(shortcuts[0].sourceId).toBe("eggs_whole");
    expect(shortcuts[0].isFavorite).toBe(true);

    const repeat = getYesterdayRepeatCandidates({
      mealLogs: [mYesterday],
      activeDateKey: "2026-12-26",
      yesterdayDateKey: "2026-12-25",
      mealSlot: "breakfast",
    });
    expect(repeat).toHaveLength(1);
    expect(repeat[0].id).toBe("m_yest");
  });
});

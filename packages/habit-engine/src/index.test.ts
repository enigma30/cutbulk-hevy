import { describe, expect, it } from "vitest";
import { ZERO_NUTRIENTS, type MealLog } from "@cutbulk/shared";
import { calibrateAiEstimate, updateHabitsFromMeal } from "./index";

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
});

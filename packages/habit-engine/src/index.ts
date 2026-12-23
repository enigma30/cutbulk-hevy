import {
  round2,
  type HouseholdBrand,
  type HouseholdRecipe,
  type MealLog,
  type MealLogItem,
  type MealSlot,
  type UserDishHabit,
} from "@cutbulk/shared";

const EMA_ALPHA = 0.35;
const MIN_BIAS = 0.75;
const MAX_BIAS = 1.3;

function dishKey(sourceType: MealLogItem["sourceType"], sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function updateHabitsFromMeal(
  existingHabits: UserDishHabit[],
  meal: MealLog
): UserDishHabit[] {
  const habitMap = new Map<string, UserDishHabit>();
  for (const h of existingHabits) {
    habitMap.set(`${h.userId}|${h.mealSlot}|${dishKey(h.sourceType, h.sourceId)}`, {
      ...h,
      coOccurrences: { ...h.coOccurrences },
    });
  }

  const now = new Date().toISOString();

  for (const item of meal.items) {
    const key = `${meal.userId}|${meal.mealSlot}|${dishKey(item.sourceType, item.sourceId)}`;
    const prev = habitMap.get(key);

    let nextBias = prev?.visionBiasFactor ?? 1.0;
    if (item.aiEstimatedQty && item.aiEstimatedQty > 0) {
      const observedRatio = clamp(item.confirmedQty / item.aiEstimatedQty, MIN_BIAS, MAX_BIAS);
      nextBias = round2(
        prev ? prev.visionBiasFactor * 0.75 + observedRatio * 0.25 : observedRatio
      );
    }

    const nextCoOccurrences: Record<string, number> = { ...(prev?.coOccurrences ?? {}) };
    for (const companion of meal.items) {
      if (companion.sourceId === item.sourceId && companion.sourceType === item.sourceType) {
        continue;
      }
      const cKey = dishKey(companion.sourceType, companion.sourceId);
      nextCoOccurrences[cKey] = (nextCoOccurrences[cKey] ?? 0) + 1;
    }

    if (prev) {
      habitMap.set(key, {
        ...prev,
        dishName: item.name,
        emaQty: round2(prev.emaQty * (1 - EMA_ALPHA) + item.confirmedQty * EMA_ALPHA),
        preferredUnit: item.unit,
        preferredUtensilId: item.utensilId ?? prev.preferredUtensilId,
        sampleCount: prev.sampleCount + 1,
        visionBiasFactor: clamp(nextBias, MIN_BIAS, MAX_BIAS),
        coOccurrences: nextCoOccurrences,
        updatedAt: now,
      });
    } else {
      habitMap.set(key, {
        userId: meal.userId,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        dishName: item.name,
        mealSlot: meal.mealSlot,
        emaQty: round2(item.confirmedQty),
        preferredUnit: item.unit,
        preferredUtensilId: item.utensilId,
        sampleCount: 1,
        visionBiasFactor: clamp(nextBias, MIN_BIAS, MAX_BIAS),
        coOccurrences: nextCoOccurrences,
        updatedAt: now,
      });
    }
  }

  return Array.from(habitMap.values());
}

export interface CompanionSuggestion {
  sourceType: "recipe" | "brand";
  sourceId: string;
  dishName: string;
  suggestedQty: number;
  unit: MealLogItem["unit"];
  preferredUtensilId?: string;
  reason: string;
  score: number;
}

export function getCompanionSuggestions(params: {
  userId: string;
  mealSlot: MealSlot;
  currentItems: Array<{ sourceType: MealLogItem["sourceType"]; sourceId: string }>;
  habits: UserDishHabit[];
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
  limit?: number;
}): CompanionSuggestion[] {
  const { userId, mealSlot, currentItems, habits, recipes, brands, limit = 4 } = params;
  const presentKeys = new Set(currentItems.map((i) => dishKey(i.sourceType, i.sourceId)));
  const scoreMap = new Map<string, { score: number; anchorDish: string }>();

  for (const item of currentItems) {
    const habit = habits.find(
      (h) =>
        h.userId === userId &&
        h.mealSlot === mealSlot &&
        h.sourceType === item.sourceType &&
        h.sourceId === item.sourceId
    );
    if (!habit) continue;

    for (const [coKey, count] of Object.entries(habit.coOccurrences)) {
      if (presentKeys.has(coKey)) continue;
      const existing = scoreMap.get(coKey);
      const addedScore = count / Math.max(habit.sampleCount, 1);
      if (!existing || existing.score < addedScore) {
        scoreMap.set(coKey, {
          score: (existing?.score ?? 0) + addedScore,
          anchorDish: habit.dishName,
        });
      }
    }
  }

  const suggestions: CompanionSuggestion[] = [];
  for (const [coKey, info] of scoreMap.entries()) {
    const [sourceType, sourceId] = coKey.split(":") as ["recipe" | "brand", string];
    const targetHabit = habits.find(
      (h) =>
        h.userId === userId &&
        h.mealSlot === mealSlot &&
        h.sourceType === sourceType &&
        h.sourceId === sourceId
    );

    if (sourceType === "recipe") {
      const recipe = recipes.find((r) => r.id === sourceId);
      if (!recipe) continue;
      suggestions.push({
        sourceType: "recipe",
        sourceId: recipe.id,
        dishName: recipe.name,
        suggestedQty: targetHabit?.emaQty ?? 1,
        unit: targetHabit?.preferredUnit ?? "serving",
        preferredUtensilId: targetHabit?.preferredUtensilId ?? recipe.defaultUtensilId,
        reason: `Often paired with ${info.anchorDish}`,
        score: info.score + (recipe.cookedToday ? 0.5 : 0),
      });
    } else if (sourceType === "brand") {
      const brand = brands.find((b) => b.id === sourceId);
      if (!brand) continue;
      suggestions.push({
        sourceType: "brand",
        sourceId: brand.id,
        dishName: `${brand.brandName} ${brand.productName}`.trim(),
        suggestedQty: targetHabit?.emaQty ?? 1,
        unit: targetHabit?.preferredUnit ?? "serving",
        preferredUtensilId: targetHabit?.preferredUtensilId,
        reason: `Often paired with ${info.anchorDish}`,
        score: info.score,
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function rankRecipesForSlot(params: {
  recipes: HouseholdRecipe[];
  habits: UserDishHabit[];
  userId: string;
  mealSlot: MealSlot;
}): HouseholdRecipe[] {
  const { recipes, habits, userId, mealSlot } = params;
  return [...recipes].sort((a, b) => {
    const aCooked = a.cookedToday ? 100 : 0;
    const bCooked = b.cookedToday ? 100 : 0;
    const aHabit =
      habits.find((h) => h.userId === userId && h.mealSlot === mealSlot && h.sourceId === a.id)
        ?.sampleCount ?? 0;
    const bHabit =
      habits.find((h) => h.userId === userId && h.mealSlot === mealSlot && h.sourceId === b.id)
        ?.sampleCount ?? 0;
    return bCooked + bHabit - (aCooked + aHabit);
  });
}

export function calibrateAiEstimate(params: {
  aiQty: number;
  userId: string;
  mealSlot: MealSlot;
  sourceType: MealLogItem["sourceType"];
  sourceId: string;
  habits: UserDishHabit[];
}): number {
  const habit = params.habits.find(
    (h) =>
      h.userId === params.userId &&
      h.mealSlot === params.mealSlot &&
      h.sourceType === params.sourceType &&
      h.sourceId === params.sourceId
  );
  if (!habit || habit.sampleCount < 2) return round2(params.aiQty);
  return round2(params.aiQty * habit.visionBiasFactor);
}

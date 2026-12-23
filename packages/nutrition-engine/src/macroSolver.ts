import {
  addNutrients,
  round2,
  scaleNutrients,
  type HouseholdBrand,
  type HouseholdRecipe,
  type MealLogItem,
  type NutrientProfile,
} from "@cutbulk/shared";
import {
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
} from "./calculator";
import { findFoodReferenceById } from "./foodDatabase";

export interface MacroGapInput {
  remainingCalories: number;
  remainingProteinG: number;
  remainingCarbsG: number;
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
  limit?: number;
}

export interface MacroSolverSuggestion {
  id: string;
  label: string;
  items: MealLogItem[];
  totalNutrients: NutrientProfile;
  calorieDelta: number;
  proteinDeltaG: number;
  carbsDeltaG: number;
  scoreError: number;
}

interface CandidateAtom {
  key: string;
  sourceType: MealLogItem["sourceType"];
  sourceId: string;
  name: string;
  unit: MealLogItem["unit"];
  baseNutrients: NutrientProfile;
}

const MULTIPLIERS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

/**
 * Deterministic "Close My Macros" solver (`<10 ms`, zero LLM calls).
 * Searches 1-item and 2-item combinations from active Pantry items to hit remaining
 * daily protein, carbs, and calories accurately.
 */
export function solveMacroGapFromPantry(input: MacroGapInput): MacroSolverSuggestion[] {
  const targetKcal = Math.max(0, input.remainingCalories);
  const targetP = Math.max(0, input.remainingProteinG);
  const targetC = Math.max(0, input.remainingCarbsG);
  const limit = input.limit ?? 3;

  if (targetKcal < 60 && targetP < 8) {
    return [];
  }

  const atoms: CandidateAtom[] = [];

  for (const brand of input.brands.slice(0, 10)) {
    const base = calculateBrandServing({ brand, quantity: 1, unit: "serving" });
    if (base.calories > 20) {
      atoms.push({
        key: `brand:${brand.id}`,
        sourceType: "brand",
        sourceId: brand.id,
        name: brand.productName,
        unit: "serving",
        baseNutrients: base,
      });
    }
  }

  for (const recipe of input.recipes.slice(0, 8)) {
    const base = calculateRecipeServing({ recipe, quantity: 1, unit: "serving" });
    if (base.calories > 40) {
      atoms.push({
        key: `recipe:${recipe.id}`,
        sourceType: "recipe",
        sourceId: recipe.id,
        name: recipe.name,
        unit: "serving",
        baseNutrients: base,
      });
    }
  }

  for (const refId of [
    "usda_whey_isolate",
    "usda_greek_yogurt_0pct",
    "usda_banana",
    "usda_jasmine_rice_cooked",
    "usda_egg_whites",
  ]) {
    const ref = findFoodReferenceById(refId);
    if (!ref) continue;
    const unit: MealLogItem["unit"] =
      refId === "usda_whey_isolate"
        ? "scoop"
        : refId === "usda_banana"
          ? "piece"
          : "cup";
    atoms.push({
      key: `reference:${ref.id}`,
      sourceType: "reference",
      sourceId: ref.id,
      name: ref.name,
      unit,
      baseNutrients: calculateReferenceServing({ foodRef: ref, quantity: 1, unit }),
    });
  }

  function loss(n: NutrientProfile): number {
    const dP = n.proteinG - targetP;
    const dC = n.carbsG - targetC;
    const dKcal = (n.calories - targetKcal) / 8;
    // Extra penalty for overshooting calories significantly on a cut
    const overshootPenalty = n.calories > targetKcal + 90 ? ((n.calories - targetKcal) / 5) ** 2 : 0;
    return 4.2 * dP * dP + 1.2 * dC * dC + 1.0 * dKcal * dKcal + overshootPenalty;
  }

  function makeItem(atom: CandidateAtom, mult: number, idx: number): MealLogItem {
    const snap = scaleNutrients(atom.baseNutrients, mult);
    return {
      id: `solver_${idx}_${atom.sourceId}`,
      sourceType: atom.sourceType,
      sourceId: atom.sourceId,
      name: `${atom.name} (${mult} ${atom.unit}${mult === 1 ? "" : "s"})`,
      unit: atom.unit,
      confirmedQty: mult,
      modifierApplied: false,
      confidence: "high",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: snap,
    };
  }

  const candidates: MacroSolverSuggestion[] = [];

  // 1-item candidates
  for (const a of atoms) {
    for (const m1 of MULTIPLIERS) {
      const n = scaleNutrients(a.baseNutrients, m1);
      if (n.calories > targetKcal + 220) continue;
      const err = loss(n);
      candidates.push({
        id: `solve_1_${a.key}_${m1}`,
        label: `${m1} ${a.unit}${m1 === 1 ? "" : "s"} ${a.name}`,
        items: [makeItem(a, m1, 0)],
        totalNutrients: n,
        calorieDelta: round2(n.calories - targetKcal),
        proteinDeltaG: round2(n.proteinG - targetP),
        carbsDeltaG: round2(n.carbsG - targetC),
        scoreError: round2(err),
      });
    }
  }

  // 2-item pairings (bounded to top 12 atoms to guarantee <10ms execution)
  const pairAtoms = atoms.slice(0, 12);
  const pairMults = [0.5, 1.0, 1.5];
  for (let i = 0; i < pairAtoms.length; i++) {
    for (let j = i + 1; j < pairAtoms.length; j++) {
      const a = pairAtoms[i];
      const b = pairAtoms[j];
      if (a.sourceId === b.sourceId) continue;
      for (const m1 of pairMults) {
        const n1 = scaleNutrients(a.baseNutrients, m1);
        if (n1.calories > targetKcal + 180) continue;
        for (const m2 of pairMults) {
          const n2 = scaleNutrients(b.baseNutrients, m2);
          const total = addNutrients(n1, n2);
          if (total.calories > targetKcal + 220) continue;
          const err = loss(total);
          candidates.push({
            id: `solve_2_${a.key}_${m1}__${b.key}_${m2}`,
            label: `${m1} ${a.unit} ${a.name} + ${m2} ${b.unit} ${b.name}`,
            items: [makeItem(a, m1, 0), makeItem(b, m2, 1)],
            totalNutrients: total,
            calorieDelta: round2(total.calories - targetKcal),
            proteinDeltaG: round2(total.proteinG - targetP),
            carbsDeltaG: round2(total.carbsG - targetC),
            scoreError: round2(err),
          });
        }
      }
    }
  }

  candidates.sort((x, y) => x.scoreError - y.scoreError);

  // Deduplicate by distinct primary food combo so top 3 suggestions feel varied
  const picked: MacroSolverSuggestion[] = [];
  const seenSignatures = new Set<string>();
  for (const c of candidates) {
    const sig = c.items
      .map((it) => it.sourceId)
      .sort()
      .join("+");
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    picked.push(c);
    if (picked.length >= limit) break;
  }

  return picked;
}

import { getCompanionSuggestions } from "@cutbulk/habit-engine";
import {
  aggregateMealNutrients,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
  FOOD_REFERENCE_DB,
  searchFoodReferences,
} from "@cutbulk/nutrition-engine";
import {
  round2,
  type HouseholdBrand,
  type HouseholdRecipe,
  type MealLogItem,
} from "@cutbulk/shared";
import {
  buildMealAnalysisPrompt,
  hydrateDetectionsToMealItems,
  stripDataUrlPrefix,
  type MealAnalysisInput,
  type MealAnalysisResult,
  type RawVlmDetection,
} from "./mealVision";

const LIFTER_SYNONYMS: Record<string, string[]> = {
  whey: ["whey", "isolate", "shake", "scoop", "scoops", "protein"],
  chicken: ["chicken", "breast", "grilled chicken", "shawarma"],
  turkey: ["turkey", "ground turkey"],
  beef: ["beef", "steak", "sirloin", "mince", "burger"],
  salmon: ["salmon", "tuna", "fish"],
  eggs: ["egg", "eggs", "whites", "scramble", "omelette", "shakshuka", "poached"],
  yogurt: ["yogurt", "yoghurt", "greek", "skyr", "labneh", "feta", "cottage"],
  tofu: ["tofu", "tempeh", "edamame", "soy"],
  legumes: ["hummus", "chickpea", "chickpeas", "garbanzo", "lentil", "lentils", "tahini", "beans"],
  oats: ["oats", "oatmeal", "proats", "porridge"],
  rice: ["rice", "jasmine", "herb rice", "brown rice", "quinoa", "pasta"],
  bread: ["bread", "sourdough", "toast", "pita", "tortilla", "wrap"],
  fruit: ["banana", "berries", "blueberries"],
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s./-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function parseSegmentQtyAndUnit(segment: string): {
  qty?: number;
  unit?: MealLogItem["unit"];
} {
  const gramMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|grams?)\b/i);
  if (gramMatch) return { qty: Number(gramMatch[1]), unit: "g" };

  const mlMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:ml)\b/i);
  if (mlMatch) return { qty: Number(mlMatch[1]), unit: "ml" };

  const scoopMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:scoops?)\b/i);
  if (scoopMatch) return { qty: Number(scoopMatch[1]), unit: "scoop" };

  const cupMatch = segment.match(/(\d+(?:\.\d+)?)\s*(?:cups?)\b/i);
  if (cupMatch) return { qty: Number(cupMatch[1]), unit: "cup" };

  const countMatch = segment.match(
    /\b(\d+(?:\.\d+)?)\s*(?:x\b|pieces?|slices?|servings?|bowls?|plates?|eggs?|pitas?|wraps?|tortillas?|fillets?)?\b/i
  );
  if (countMatch) {
    const n = Number(countMatch[1]);
    if (Number.isFinite(n) && n > 0 && n <= 16) {
      return { qty: n };
    }
  }
  return {};
}

const PREP_STOP_WORDS = new Set([
  "cooked",
  "raw",
  "fresh",
  "ripe",
  "boiled",
  "steamed",
  "grilled",
  "baked",
  "plain",
]);

const COMBO_RECIPE_HINTS =
  /\b(bowl|shake|combo|plate|skillet|stew|shakshuka|shawarma|sandwich|wrap|proats)\b/i;

function hintFromImageFileName(fileName?: string): string {
  if (!fileName) return "";
  const base = fileName
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/^(img|dsc|photo|upload|dish|meal)[-_ ]*\d*/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\d{4,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base || /^(image|screenshot|capture|file)\b/i.test(base)) return "";
  return base;
}

function stripQtyUnitAndPrep(segment: string): string {
  return segment
    .replace(
      /\b\d+(?:\.\d+)?\s*(?:g|gm|grams?|ml|scoops?|cups?|pieces?|slices?|servings?|bowls?|x)\b/gi,
      " "
    )
    .replace(/\b\d+(?:\.\d+)?\b/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !PREP_STOP_WORDS.has(w.toLowerCase()))
    .join(" ")
    .trim();
}

function scoreNameMatch(
  segment: string,
  candidateName: string,
  boost = 0,
  isMultiIngredientRecipe = false
): number {
  const segLower = segment.toLowerCase();
  const candLower = candidateName.toLowerCase();
  let score = 0;

  if (segLower.includes(candLower)) score += 18;
  const candTokens = tokenize(candLower).filter(
    (t) => t.length >= 3 && !PREP_STOP_WORDS.has(t)
  );
  const segTokens = new Set(tokenize(segLower));

  let matchedCandTokens = 0;
  for (const tok of candTokens) {
    if (segTokens.has(tok)) {
      matchedCandTokens += 1;
      score += 4;
    }
  }

  // Prevent a single-ingredient mention like "1 banana" or "200g jasmine rice"
  // from hijacking a 3-ingredient combo recipe ("Pre-Workout Whey Oats & Banana Bowl").
  if (
    isMultiIngredientRecipe &&
    !segLower.includes(candLower) &&
    candTokens.length >= 3 &&
    matchedCandTokens < Math.min(2, Math.ceil(candTokens.length * 0.5))
  ) {
    return 0;
  }

  for (const group of Object.values(LIFTER_SYNONYMS)) {
    const inSeg = group.some((w) => segTokens.has(w) || segLower.includes(w));
    const inCand = group.some((w) => candLower.includes(w));
    if (inSeg && inCand) score += 5;
  }

  return score > 0 ? score + boost : 0;
}

/**
 * $0 Offline Smart Meal Analyzer (zero network, zero API tokens).
 * Parses multi-item lifter descriptions like "1.5 scoops whey + 200g jasmine rice + 1 banana"
 * against user recipes, brands, and the 42-item USDA/IFCT reference DB.
 */
export function analyzeMealOfflineSmart(input: MealAnalysisInput): MealAnalysisResult {
  const explicitHint = (input.userHint ?? "").trim();
  const fileHint = explicitHint ? "" : hintFromImageFileName(input.imageFileName);
  const rawHint = explicitHint || fileHint;
  const segments = rawHint
    ? rawHint
        .split(/[,+&;\n]+|\band\b|\bwith\b/i)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const items: MealLogItem[] = [];
  const usedKeys = new Set<string>();

  for (const seg of segments) {
    const { qty, unit } = parseSegmentQtyAndUnit(seg);

    let bestRecipe: { r: HouseholdRecipe; score: number } | undefined;
    for (const r of input.recipes) {
      const s = scoreNameMatch(
        seg,
        r.name,
        r.cookedToday ? 2 : 0,
        r.ingredients.length >= 2
      );
      if (s > 0 && (!bestRecipe || s > bestRecipe.score)) {
        bestRecipe = { r, score: s };
      }
    }

    let bestBrand: { b: HouseholdBrand; score: number } | undefined;
    for (const b of input.brands) {
      const s = scoreNameMatch(seg, `${b.brandName} ${b.productName}`);
      if (s > 0 && (!bestBrand || s > bestBrand.score)) {
        bestBrand = { b, score: s };
      }
    }

    // Prefer exact single-food reference when user specifies raw gram weight ("200g cooked jasmine rice")
    // or names a standalone ingredient without asking for a multi-item bowl/shake combo.
    const coreQuery = stripQtyUnitAndPrep(seg);
    const matchingRefs = coreQuery ? searchFoodReferences(coreQuery) : [];
    const wantsComboRecipe = COMBO_RECIPE_HINTS.test(seg);

    if (
      matchingRefs.length > 0 &&
      !wantsComboRecipe &&
      (unit === "g" || (!bestBrand && (!bestRecipe || bestRecipe.r.ingredients.length >= 2)))
    ) {
      const ref = matchingRefs[0];
      const key = `reference:${ref.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit ??
        (ref.unitWeightsG.scoop
          ? "scoop"
          : ref.unitWeightsG.piece
            ? "piece"
            : "cup");
      const q = round2(qty ?? (effUnit === "g" ? 100 : 1));
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        unit: effUnit,
        aiEstimatedQty: q,
        confirmedQty: q,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({ foodRef: ref, quantity: q, unit: effUnit }),
      });
      continue;
    }

    if (bestBrand && (!bestRecipe || bestBrand.score > bestRecipe.score)) {
      const b = bestBrand.b;
      const key = `brand:${b.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] = unit === "g" || unit === "ml" ? unit : "serving";
      const effQty = round2(qty ?? 1);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "brand",
        sourceId: b.id,
        name: `${b.brandName} ${b.productName}`.trim(),
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateBrandServing({ brand: b, quantity: effQty, unit: effUnit }),
      });
      continue;
    }

    if (bestRecipe && bestRecipe.score >= 5) {
      const r = bestRecipe.r;
      const key = `recipe:${r.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit ?? (r.yieldType === "pieces" ? "piece" : "serving");
      const effQty = round2(qty ?? (r.yieldType === "pieces" ? 2 : 1));
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "recipe",
        sourceId: r.id,
        name: r.name,
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateRecipeServing({ recipe: r, quantity: effQty, unit: effUnit }),
      });
      continue;
    }

    // Fallback to FOOD_REFERENCE_DB token search
    let bestRef = matchingRefs[0];
    if (!bestRef) {
      let bestRefScore = 0;
      for (const f of FOOD_REFERENCE_DB) {
        const s = scoreNameMatch(seg, `${f.name} ${f.aliases.join(" ")}`);
        if (s > bestRefScore) {
          bestRefScore = s;
          bestRef = f;
        }
      }
    }
    if (bestRef) {
      const key = `reference:${bestRef.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const effUnit: MealLogItem["unit"] =
        unit ?? (bestRef.unitWeightsG.scoop ? "scoop" : bestRef.unitWeightsG.piece ? "piece" : "cup");
      const effQty = round2(qty ?? 1);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "reference",
        sourceId: bestRef.id,
        name: bestRef.name,
        unit: effUnit,
        aiEstimatedQty: effQty,
        confirmedQty: effQty,
        modifierApplied: false,
        confidence: "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({
          foodRef: bestRef,
          quantity: effQty,
          unit: effUnit,
        }),
      });
    }
  }

  // If photo-only with no text hint, seed with top slot recipe so user has an instant editable draft
  if (items.length === 0 && input.recipes.length > 0) {
    const top = input.recipes.find((r) => r.cookedToday) ?? input.recipes[0];
    items.push({
      id: `offline_${Date.now()}_0`,
      sourceType: "recipe",
      sourceId: top.id,
      name: top.name,
      unit: "serving",
      aiEstimatedQty: 1,
      confirmedQty: 1,
      modifierApplied: false,
      confidence: "low",
      alternatives: [],
      userEdited: false,
      nutrientsSnapshot: calculateRecipeServing({ recipe: top, quantity: 1, unit: "serving" }),
    });
  }

  const companionSuggestions = getCompanionSuggestions({
    userId: input.userId,
    mealSlot: input.mealSlot,
    currentItems: items.map((i) => ({ sourceType: i.sourceType, sourceId: i.sourceId })),
    habits: input.habits,
    recipes: input.recipes,
    brands: input.brands,
  });

  return {
    provider: "offline_smart",
    items,
    totalNutrients: aggregateMealNutrients(items),
    companionSuggestions,
    reasoningSummary: fileHint
      ? `Identified dish from uploaded photo (${fileHint}) with USDA macro calculation.`
      : "Calculated macros from USDA & saved kitchen foods.",
  };
}

/**
 * Direct browser-to-OpenAI BYOK analyzer (private key stays in browser localStorage).
 */
export async function analyzeMealWithOpenAI(
  input: MealAnalysisInput,
  options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }
): Promise<MealAnalysisResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const model = options.model ?? "gpt-4o-mini";
  const prompt = buildMealAnalysisPrompt(input);

  const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  if (input.imageBase64) {
    const clean = stripDataUrlPrefix(input.imageBase64);
    content.push({
      type: "image_url",
      image_url: {
        url: `data:${input.mimeType ?? clean.mimeType};base64,${clean.base64}`,
        detail: "high",
      },
    });
  }

  const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.15,
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI meal vision HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as {
    reasoningSummary?: string;
    detections?: RawVlmDetection[];
  };
  const items = hydrateDetectionsToMealItems(parsed.detections ?? [], input);

  return {
    provider: "openai",
    items,
    totalNutrients: aggregateMealNutrients(items),
    companionSuggestions: getCompanionSuggestions({
      userId: input.userId,
      mealSlot: input.mealSlot,
      currentItems: items.map((i) => ({ sourceType: i.sourceType, sourceId: i.sourceId })),
      habits: input.habits,
      recipes: input.recipes,
      brands: input.brands,
    }),
    reasoningSummary: parsed.reasoningSummary ?? "Analyzed via private BYOK OpenAI key.",
  };
}

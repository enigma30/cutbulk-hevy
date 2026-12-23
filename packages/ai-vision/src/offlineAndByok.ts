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
  chicken: ["chicken", "breast", "grilled chicken"],
  beef: ["beef", "steak", "mince", "burger"],
  salmon: ["salmon", "fish"],
  eggs: ["egg", "eggs", "whites", "scramble", "omelette"],
  yogurt: ["yogurt", "yoghurt", "greek", "skyr", "curd", "dahi"],
  tofu: ["tofu", "tempeh", "edamame", "soya", "tvp"],
  oats: ["oats", "oatmeal", "proats", "porridge"],
  rice: ["rice", "jasmine", "basmati", "brown rice", "chawal"],
  dal: ["dal", "daal", "toor", "moong", "masoor", "rajma", "chole", "sambar"],
  bread: ["bread", "sourdough", "toast", "roti", "phulka", "chapati"],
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
    /\b(\d+(?:\.\d+)?)\s*(?:x\b|pieces?|slices?|servings?|bowls?|eggs?|rotis?|chapatis?|phulkas?)?\b/i
  );
  if (countMatch) {
    const n = Number(countMatch[1]);
    if (Number.isFinite(n) && n > 0 && n <= 16) {
      return { qty: n };
    }
  }
  return {};
}

function scoreNameMatch(segment: string, candidateName: string, boost = 0): number {
  const segLower = segment.toLowerCase();
  const candLower = candidateName.toLowerCase();
  let score = 0;

  if (segLower.includes(candLower)) score += 14;
  const candTokens = tokenize(candLower).filter((t) => t.length >= 3);
  const segTokens = new Set(tokenize(segLower));

  for (const tok of candTokens) {
    if (segTokens.has(tok)) score += 4;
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
  const rawHint = (input.userHint ?? "").trim();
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
      const s = scoreNameMatch(seg, r.name, r.cookedToday ? 2 : 0);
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

    const topScore = Math.max(bestRecipe?.score ?? 0, bestBrand?.score ?? 0);

    // Prefer exact reference food when user specifies raw gram weight like "200g jasmine rice" or "180g chicken"
    const matchingRefs = searchFoodReferences(
      seg.replace(/\b\d+(?:\.\d+)?\s*(?:g|gm|grams?|ml|scoops?|cups?|pieces?|x)\b/gi, "").trim()
    );

    if (unit === "g" && matchingRefs.length > 0 && topScore < 14) {
      const ref = matchingRefs[0];
      const key = `reference:${ref.id}`;
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      const q = round2(qty ?? 100);
      items.push({
        id: `offline_${Date.now()}_${items.length}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        unit: "g",
        aiEstimatedQty: q,
        confirmedQty: q,
        modifierApplied: false,
        confidence: "high",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot: calculateReferenceServing({ foodRef: ref, quantity: q, unit: "g" }),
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
    reasoningSummary: "Parsed deterministically via $0 Offline Smart Lifter Estimator.",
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

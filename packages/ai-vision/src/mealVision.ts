import {
  calibrateAiEstimate,
  getCompanionSuggestions,
  rankRecipesForSlot,
  type CompanionSuggestion,
} from "@cutbulk/habit-engine";
import {
  aggregateMealNutrients,
  calculateBrandServing,
  calculateRecipeServing,
  calculateReferenceServing,
  findFoodReferenceById,
  FOOD_REFERENCE_DB,
  searchFoodReferences,
} from "@cutbulk/nutrition-engine";
import {
  CUTBULK_NAMESPACE,
  NutrientProfileSchema,
  round2,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type MealLogItem,
  type MealSlot,
  type NutrientProfile,
  type UserDishHabit,
} from "@cutbulk/shared";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export interface MealAnalysisInput {
  userId: string;
  mealSlot: MealSlot;
  imageBase64?: string;
  imageFileName?: string;
  mimeType?: string;
  userHint?: string;
  utensils: HouseholdUtensil[];
  recipes: HouseholdRecipe[];
  brands: HouseholdBrand[];
  habits: UserDishHabit[];
}

export interface MealAnalysisResult {
  provider: "gemini" | "openai" | "offline_smart";
  items: MealLogItem[];
  totalNutrients: NutrientProfile;
  companionSuggestions: CompanionSuggestion[];
  reasoningSummary: string;
}

export interface RawVlmDetection {
  sourceType: "recipe" | "brand" | "reference";
  sourceId: string;
  dishName: string;
  utensilId?: string;
  estimatedQty: number;
  unit: MealLogItem["unit"];
  fillRatio?: number;
  confidence: "high" | "medium" | "low";
  alternativeIds?: string[];
}

export interface ParsedBrandDraft {
  brandName: string;
  productName: string;
  servingLabel: string;
  servingGrams: number;
  barcode?: string;
  nutrientsPer100g: NutrientProfile;
}

export function stripDataUrlPrefix(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  return { mimeType: "image/jpeg", base64: dataUrl };
}

/**
 * Deterministically converts VLM detections into MealLogItems using @cutbulk/nutrition-engine.
 * Zero LLM arithmetic is ever trusted for calories, macros, or micronutrients.
 */
export function hydrateDetectionsToMealItems(
  detections: RawVlmDetection[],
  input: MealAnalysisInput
): MealLogItem[] {
  const items: MealLogItem[] = [];

  detections.forEach((det, idx) => {
    const safeQty = Number.isFinite(det.estimatedQty) && det.estimatedQty > 0 ? det.estimatedQty : 1;
    const calibratedQty = calibrateAiEstimate({
      aiQty: safeQty,
      userId: input.userId,
      mealSlot: input.mealSlot,
      sourceType: det.sourceType,
      sourceId: det.sourceId,
      habits: input.habits,
    });

    const utensil = det.utensilId
      ? input.utensils.find((u) => u.id === det.utensilId)
      : undefined;

    if (det.sourceType === "recipe") {
      const recipe = input.recipes.find((r) => r.id === det.sourceId);
      if (!recipe) return;

      const effectiveUtensil =
        utensil ??
        (recipe.defaultUtensilId
          ? input.utensils.find((u) => u.id === recipe.defaultUtensilId)
          : undefined);
      const fillRatio = det.fillRatio ?? effectiveUtensil?.defaultFillPct ?? 0.85;

      const nutrientsSnapshot = calculateRecipeServing({
        recipe,
        quantity: calibratedQty,
        unit: det.unit,
        utensil: effectiveUtensil,
        fillRatio: det.unit === "utensil" ? fillRatio : 1,
        applyModifier: false,
      });

      items.push({
        id: `draft_${Date.now()}_${idx}`,
        sourceType: "recipe",
        sourceId: recipe.id,
        name: recipe.name,
        utensilId: effectiveUtensil?.id,
        unit: det.unit,
        fillRatio: det.unit === "utensil" ? fillRatio : undefined,
        aiEstimatedQty: safeQty,
        confirmedQty: calibratedQty,
        modifierApplied: false,
        confidence: det.confidence ?? "medium",
        alternatives: (det.alternativeIds ?? []).slice(0, 3),
        userEdited: false,
        nutrientsSnapshot,
      });
    } else if (det.sourceType === "brand") {
      const brand = input.brands.find((b) => b.id === det.sourceId);
      if (!brand) return;

      const nutrientsSnapshot = calculateBrandServing({
        brand,
        quantity: calibratedQty,
        unit: det.unit,
        utensil,
        fillRatio: det.fillRatio ?? 1,
      });

      items.push({
        id: `draft_${Date.now()}_${idx}`,
        sourceType: "brand",
        sourceId: brand.id,
        name: `${brand.brandName} ${brand.productName}`.trim(),
        utensilId: utensil?.id,
        unit: det.unit,
        fillRatio: det.fillRatio,
        aiEstimatedQty: safeQty,
        confirmedQty: calibratedQty,
        modifierApplied: false,
        confidence: det.confidence ?? "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot,
      });
    } else {
      const ref =
        findFoodReferenceById(det.sourceId) ??
        searchFoodReferences(det.dishName || "")[0] ??
        FOOD_REFERENCE_DB[0];

      const nutrientsSnapshot = calculateReferenceServing({
        foodRef: ref,
        quantity: calibratedQty,
        unit: det.unit,
      });

      items.push({
        id: `draft_${Date.now()}_${idx}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        unit: det.unit,
        aiEstimatedQty: safeQty,
        confirmedQty: calibratedQty,
        modifierApplied: false,
        confidence: det.confidence ?? "medium",
        alternatives: [],
        userEdited: false,
        nutrientsSnapshot,
      });
    }
  });

  return items;
}

export function buildMealAnalysisPrompt(input: MealAnalysisInput): string {
  const rankedRecipes = rankRecipesForSlot({
    recipes: input.recipes,
    habits: input.habits,
    userId: input.userId,
    mealSlot: input.mealSlot,
  });

  return [
    "You are a precision athletic & home-cooked meal vision recognizer for CutBulk AI.",
    "Identify ONLY the foods/dishes, calibrated containers/shakers/bowls, fill ratios (0.10 to 1.00 of TOTAL VOLUME), scoops, grams, or piece counts visible in the meal photo or hint.",
    "DO NOT calculate calories or macros; our deterministic nutrition engine computes macros and micronutrients from matched IDs.",
    `Meal slot: ${input.mealSlot}`,
    input.userHint ? `User hint: ${input.userHint}` : "",
    "CALIBRATED CONTAINERS:",
    JSON.stringify(
      input.utensils.map((u) => ({
        id: u.id,
        name: u.name,
        type: u.utensilType,
        volumeMl: u.volumeMl,
      }))
    ),
    "RECIPES (prioritize cookedToday=true):",
    JSON.stringify(
      rankedRecipes.map((r) => ({
        id: r.id,
        name: r.name,
        yieldType: r.yieldType,
        cookedToday: r.cookedToday,
      }))
    ),
    "PANTRY BRANDS:",
    JSON.stringify(
      input.brands.map((b) => ({
        id: b.id,
        name: `${b.brandName} ${b.productName}`.trim(),
        servingLabel: b.servingLabel,
      }))
    ),
    "REFERENCE FOODS (use sourceType='reference' if no recipe/brand matches):",
    JSON.stringify(
      FOOD_REFERENCE_DB.slice(0, 28).map((f) => ({
        id: f.id,
        name: f.name,
      }))
    ),
    'Return ONLY valid JSON: { "reasoningSummary": string, "detections": [{ "sourceType": "recipe"|"brand"|"reference", "sourceId": string, "dishName": string, "utensilId"?: string, "estimatedQty": number, "unit": "serving"|"g"|"scoop"|"utensil"|"cup"|"ml"|"piece", "fillRatio"?: number, "confidence": "high"|"medium"|"low" }] }',
  ]
    .filter(Boolean)
    .join("\n");
}

export async function analyzeMealWithGemini(
  input: MealAnalysisInput,
  options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }
): Promise<MealAnalysisResult> {
  const model = options.model ?? DEFAULT_GEMINI_MODEL;
  const fetchFn = options.fetchImpl ?? fetch;
  const prompt = buildMealAnalysisPrompt(input);

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (input.imageBase64) {
    const clean = stripDataUrlPrefix(input.imageBase64);
    parts.push({
      inline_data: {
        mime_type: input.mimeType ?? clean.mimeType,
        data: clean.base64,
      },
    });
  }

  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: CUTBULK_NAMESPACE.quotaGuardrails.maxGeminiOutputTokens,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    throw new Error(`Gemini meal vision HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
  const parsed = JSON.parse(rawText) as {
    reasoningSummary?: string;
    detections?: RawVlmDetection[];
  };

  const items = hydrateDetectionsToMealItems(parsed.detections ?? [], input);
  const companionSuggestions = getCompanionSuggestions({
    userId: input.userId,
    mealSlot: input.mealSlot,
    currentItems: items.map((i) => ({ sourceType: i.sourceType, sourceId: i.sourceId })),
    habits: input.habits,
    recipes: input.recipes,
    brands: input.brands,
  });

  return {
    provider: "gemini",
    items,
    totalNutrients: aggregateMealNutrients(items),
    companionSuggestions,
    reasoningSummary: parsed.reasoningSummary ?? "Analyzed with Gemini Vision.",
  };
}

export async function lookupOpenFoodFactsBarcode(
  barcode: string,
  fetchImpl: typeof fetch = fetch
): Promise<ParsedBrandDraft | null> {
  const cleanCode = barcode.replace(/[^0-9]/g, "");
  if (!cleanCode) return null;

  const res = await fetchImpl(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json`,
    {
      headers: {
        "User-Agent": "CutBulkAI/0.1 (https://github.com/enigma30/cutbulk-hevy)",
      },
    }
  );
  if (!res.ok) return null;

  const data = (await res.json()) as {
    status?: number;
    product?: {
      brands?: string;
      product_name?: string;
      serving_size?: string;
      serving_quantity?: number | string;
      nutriments?: Record<string, number | undefined>;
    };
  };
  if (data.status !== 1 || !data.product) return null;

  const p = data.product;
  const n = p.nutriments ?? {};
  const servingGrams = Math.max(1, Number(p.serving_quantity ?? 100) || 100);

  const nutrientsPer100g = NutrientProfileSchema.parse({
    calories: round2(Number(n["energy-kcal_100g"] ?? 0)),
    proteinG: round2(Number(n.proteins_100g ?? 0)),
    carbsG: round2(Number(n.carbohydrates_100g ?? 0)),
    fatG: round2(Number(n.fat_100g ?? 0)),
    fiberG: round2(Number(n.fiber_100g ?? 0)),
    ironMg: round2(Number(n.iron_100g ?? 0) * 1000),
    calciumMg: round2(Number(n.calcium_100g ?? 0) * 1000),
    vitaminB12Mcg: round2(Number(n["vitamin-b12_100g"] ?? 0) * 1_000_000),
    vitaminCMg: round2(Number(n["vitamin-c_100g"] ?? 0) * 1000),
    sodiumMg: round2(Number(n.sodium_100g ?? 0) * 1000),
    potassiumMg: round2(Number(n.potassium_100g ?? 0) * 1000),
    saturatedFatG: round2(Number(n["saturated-fat_100g"] ?? 0)),
    sugarG: round2(Number(n.sugars_100g ?? 0)),
  });

  return {
    brandName: (p.brands ?? "Pantry Brand").split(",")[0].trim(),
    productName: p.product_name ?? `Product ${cleanCode}`,
    servingLabel: p.serving_size ?? `${servingGrams}g`,
    servingGrams,
    barcode: cleanCode,
    nutrientsPer100g,
  };
}

export async function parseNutritionLabelWithGemini(
  imageBase64: string,
  options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }
): Promise<ParsedBrandDraft> {
  const model = options.model ?? DEFAULT_GEMINI_MODEL;
  const fetchFn = options.fetchImpl ?? fetch;
  const clean = stripDataUrlPrefix(imageBase64);

  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: 'Extract this nutrition label into JSON normalized per 100g: { "brandName": string, "productName": string, "servingLabel": string, "servingGrams": number, "nutrientsPer100g": { "calories": number, "proteinG": number, "carbsG": number, "fatG": number, "fiberG": number, "sodiumMg": number, "sugarG": number, "saturatedFatG": number } }',
              },
              { inline_data: { mime_type: clean.mimeType, data: clean.base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 600,
          responseMimeType: "application/json",
        },
      }),
    }
  );
  if (!res.ok) {
    throw new Error(`Gemini label OCR HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parsed = JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}") as Partial<ParsedBrandDraft>;
  return {
    brandName: parsed.brandName || "Custom Brand",
    productName: parsed.productName || "Scanned Item",
    servingLabel: parsed.servingLabel || "1 serving",
    servingGrams: Math.max(1, Number(parsed.servingGrams) || 30),
    nutrientsPer100g: NutrientProfileSchema.parse(parsed.nutrientsPer100g ?? {}),
  };
}

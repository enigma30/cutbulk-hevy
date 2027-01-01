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
  resolveIngredientGrams,
  searchFoodReferences,
} from "@cutbulk/nutrition-engine";
import {
  CUTBULK_NAMESPACE,
  NutrientProfileSchema,
  round2,
  type CookingMethod,
  type HouseholdBrand,
  type HouseholdRecipe,
  type HouseholdUtensil,
  type IngredientUnit,
  type MealLogItem,
  type MealSlot,
  type NutrientProfile,
  type RecipeIngredient,
  type UserDishHabit,
  type UtensilType,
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

      const refFillRatio =
        det.unit === "utensil" ? (det.fillRatio ?? utensil?.defaultFillPct ?? 0.85) : undefined;
      const nutrientsSnapshot = calculateReferenceServing({
        foodRef: ref,
        quantity: calibratedQty,
        unit: det.unit,
        utensil,
        fillRatio: refFillRatio ?? 1,
      });

      items.push({
        id: `draft_${Date.now()}_${idx}`,
        sourceType: "reference",
        sourceId: ref.id,
        name: ref.name,
        utensilId: det.unit === "utensil" ? utensil?.id : undefined,
        unit: det.unit,
        fillRatio: refFillRatio,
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

  const hasUtensilPhotos = input.utensils.some(
    (u) => Boolean(u.photoDataUrl || (u.calibrationPhotos && u.calibrationPhotos.length > 0))
  );

  return [
    "You are a precision athletic & home-cooked meal vision recognizer for CutBulk AI.",
    "Identify ONLY the foods/dishes, calibrated containers/shakers/bowls, fill ratios (0.10 to 1.00 of TOTAL VOLUME, NOT linear height), scoops, grams, or piece counts visible in the meal photo or hint.",
    hasUtensilPhotos
      ? "Visually compare bowls, plates, cups, and prep containers in the meal photo against the attached REFERENCE BOWL/CONTAINER PHOTOS to match exact utensilId and fillRatio by volume."
      : "",
    "BOWL GEOMETRY RULE: Tapered/round bowls are narrower at the base and wider at the rim, so volume scales non-linearly with height (roughly h^2 to h^2.5). A bowl filled to ~50% visual height typically holds ~30-35% of full volume (fillRatio ~ 0.35), not 0.50.",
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
        visualSummary: u.visualSummary,
        hasReferencePhoto: Boolean(u.photoDataUrl),
        calibrationLevels: (u.calibrationPhotos ?? []).map((c) => ({
          label: c.label,
          volumeMl: c.volumeMl,
          fillRatio: c.fillRatio,
        })),
      }))
    ),
    "RECIPES (prioritize cookedToday=true):",
    JSON.stringify(
      rankedRecipes.map((r) => ({
        id: r.id,
        name: r.name,
        yieldType: r.yieldType,
        defaultUtensilId: r.defaultUtensilId,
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
    "USER MEAL-SLOT HABIT PRIORS:",
    JSON.stringify(
      input.habits
        .filter((h) => h.mealSlot === input.mealSlot)
        .map((h) => ({
          sourceId: h.sourceId,
          dishName: h.dishName,
          typicalQty: h.emaQty,
          unit: h.preferredUnit,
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
  const rankedRecipes = rankRecipesForSlot({
    recipes: input.recipes,
    habits: input.habits,
    userId: input.userId,
    mealSlot: input.mealSlot,
  });

  const utensilRefsWithPhotos = input.utensils
    .filter((u) => Boolean(u.photoDataUrl || (u.calibrationPhotos && u.calibrationPhotos.length > 0)))
    .slice(0, 4);
  const recipeRefsWithPhotos = rankedRecipes
    .filter((r) => Boolean(r.photoDataUrl))
    .slice(0, 3);

  const prompt = buildMealAnalysisPrompt(input);
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];

  for (const u of utensilRefsWithPhotos) {
    if (u.photoDataUrl) {
      const clean = stripDataUrlPrefix(u.photoDataUrl);
      parts.push({
        text: `REFERENCE BOWL/CONTAINER PHOTO — id="${u.id}", name="${u.name}", type="${u.utensilType}", calibratedFullVolumeMl=${u.volumeMl}:`,
      });
      parts.push({
        inline_data: {
          mime_type: clean.mimeType,
          data: clean.base64,
        },
      });
    }
    for (const cp of (u.calibrationPhotos ?? []).slice(0, 2)) {
      const cleanCp = stripDataUrlPrefix(cp.photoDataUrl);
      parts.push({
        text: `CALIBRATION LEVEL PHOTO for container id="${u.id}" ("${u.name}", full=${u.volumeMl}ml) — shows ${cp.label} (${cp.volumeMl}ml, fillRatio=${cp.fillRatio}):`,
      });
      parts.push({
        inline_data: {
          mime_type: cleanCp.mimeType,
          data: cleanCp.base64,
        },
      });
    }
  }

  for (const r of recipeRefsWithPhotos) {
    const clean = stripDataUrlPrefix(r.photoDataUrl!);
    parts.push({
      text: `REFERENCE PREPARED MEAL PHOTO — id="${r.id}", name="${r.name}", cookedToday=${r.cookedToday}:`,
    });
    parts.push({
      inline_data: {
        mime_type: clean.mimeType,
        data: clean.base64,
      },
    });
  }

  if (input.imageBase64) {
    const clean = stripDataUrlPrefix(input.imageBase64);
    parts.push({
      text: "DAILY MEAL PLATE PHOTO TO ANALYZE (compare bowls/containers against REFERENCE BOWL/CONTAINER PHOTOS above when present):",
    });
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

export interface ParsedFoodPrepDraft {
  name: string;
  cookingMethod: CookingMethod;
  servings: number;
  ingredients: RecipeIngredient[];
  provider: "gemini" | "offline_smart";
}

function normalizeIngredientUnitToken(rawUnit?: string): IngredientUnit {
  const u = (rawUnit ?? "").trim().toLowerCase();
  if (u === "g" || u === "gram" || u === "grams") return "g";
  if (u === "ml" || u === "milliliter" || u === "milliliters") return "ml";
  if (u === "cup" || u === "cups") return "cup";
  if (u === "tbsp" || u === "tablespoon" || u === "tablespoons") return "tbsp";
  if (u === "tsp" || u === "teaspoon" || u === "teaspoons") return "tsp";
  if (u === "scoop" || u === "scoops") return "scoop";
  if (u === "piece" || u === "pieces" || u === "whole" || u === "egg" || u === "eggs") {
    return "piece";
  }
  return "g";
}

function inferCookingMethodFromText(text: string): CookingMethod {
  const t = text.toLowerCase();
  if (/air[- ]?fr(y|ied)/.test(t)) return "air_fry";
  if (/grill(ed)?|bbq/.test(t)) return "grill";
  if (/bake(d)?|roast(ed)?|oven/.test(t)) return "bake";
  if (/boil(ed)?|simmer|stew|soup|poach/.test(t)) return "boil";
  if (/raw|no[- ]?cook|overnight|salad|smoothie|shake/.test(t)) return "raw";
  return "saute";
}

function resolveCandidateIngredient(
  queryName: string,
  quantity: number,
  unit: IngredientUnit,
  idx: number,
  brands: readonly HouseholdBrand[] = []
): RecipeIngredient | null {
  const cleanName = queryName
    .replace(/\b(of|fresh|diced|chopped|sliced|boneless|skinless)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanName.length < 2) return null;
  const safeQty = Math.max(0.1, Number.isFinite(quantity) && quantity > 0 ? round2(quantity) : 100);

  const lower = cleanName.toLowerCase();
  const matchedBrand = brands.find(
    (b) =>
      b.productName.toLowerCase().includes(lower) ||
      lower.includes(b.productName.toLowerCase())
  );
  if (matchedBrand) {
    const grams = resolveIngredientGrams(
      safeQty,
      unit,
      undefined,
      matchedBrand,
      matchedBrand.servingGrams
    );
    return {
      id: `ing_prep_${Date.now()}_${idx}`,
      brandId: matchedBrand.id,
      name: matchedBrand.productName,
      quantity: safeQty,
      unit,
      grams,
      nutrientsPer100g: matchedBrand.nutrientsPer100g,
    };
  }

  const hits = searchFoodReferences(cleanName);
  const ref = hits[0];
  if (!ref) {
    const genericGrams = resolveIngredientGrams(safeQty, unit);
    return {
      id: `ing_prep_${Date.now()}_${idx}`,
      name: cleanName,
      quantity: safeQty,
      unit,
      grams: genericGrams,
      nutrientsPer100g: NutrientProfileSchema.parse({
        calories: 130,
        proteinG: 7,
        carbsG: 16,
        fatG: 4,
        fiberG: 2,
      }),
    };
  }
  const effectiveUnit: IngredientUnit =
    unit === "g" && safeQty <= 8 && (ref.unitWeightsG.piece || ref.unitWeightsG.medium)
      ? "piece"
      : unit;
  const grams = resolveIngredientGrams(safeQty, effectiveUnit, ref);
  return {
    id: `ing_prep_${Date.now()}_${idx}`,
    foodRefId: ref.id,
    name: ref.name,
    quantity: safeQty,
    unit: effectiveUnit,
    grams,
    nutrientsPer100g: ref.nutrientsPer100g,
  };
}

/**
 * Deterministic $0 offline parser for pasted/typed food preparation descriptions
 * (e.g. "Turkey Chili: 500g lean turkey, 200g chickpeas, 1 tbsp olive oil, makes 4 bowls").
 * Resolves every ingredient against verified pantry/USDA profiles with zero LLM math.
 */
export function parseFoodPrepTextOffline(
  rawText: string,
  options?: { brands?: readonly HouseholdBrand[] }
): ParsedFoodPrepDraft {
  const brands = options?.brands ?? [];
  const trimmed = rawText.trim();
  const cookingMethod = inferCookingMethodFromText(trimmed);

  let servings = 4;
  const servMatch = trimmed.match(
    /(?:makes|yields|for|into)?\s*(\d+(?:\.\d+)?)\s*(?:servings?|bowls?|containers?|portions?|boxes|plates?)/i
  );
  if (servMatch) {
    const parsedServ = Number.parseFloat(servMatch[1]);
    if (Number.isFinite(parsedServ) && parsedServ >= 1 && parsedServ <= 24) {
      servings = Math.round(parsedServ);
    }
  }

  let workingBody = trimmed;
  let explicitTitle = "";
  const colonIdx = trimmed.indexOf(":");
  if (colonIdx > 1 && colonIdx < 48) {
    explicitTitle = trimmed.slice(0, colonIdx).trim();
    workingBody = trimmed.slice(colonIdx + 1).trim();
  }

  const cleanedBody = workingBody.replace(
    /(?:,|\.|;|\n|-)?\s*(?:makes|yields)\s*\d+(?:\.\d+)?\s*(?:servings?|bowls?|containers?|portions?|boxes|plates?)/gi,
    ""
  );

  const segments = cleanedBody
    .split(/(?:,|\n|;|\+|\band\b)/i)
    .map((s) => s.replace(/^[-*•\s]+/, "").trim())
    .filter((s) => s.length >= 2);

  const ingredients: RecipeIngredient[] = [];
  segments.forEach((seg, idx) => {
    if (/^(makes|yields|servings?|bowls?)\b/i.test(seg)) return;
    const matchLeading = seg.match(
      /^(\d+(?:\.\d+)?)\s*(g|grams?|ml|cups?|tbsp|tablespoons?|tsp|teaspoons?|scoops?|pieces?|eggs?|oz)?\b\s*(?:of\s+)?(.+)$/i
    );
    if (matchLeading) {
      let qty = Number.parseFloat(matchLeading[1]) || 100;
      const rawU = (matchLeading[2] ?? "").toLowerCase();
      let unit: IngredientUnit = rawU
        ? normalizeIngredientUnitToken(rawU)
        : qty >= 20
          ? "g"
          : "piece";
      if (rawU === "oz") {
        qty = round2(qty * 28.35);
        unit = "g";
      }
      const foodText = rawU.startsWith("egg") ? `egg ${matchLeading[3]}` : matchLeading[3];
      const resolved = resolveCandidateIngredient(foodText, qty, unit, idx, brands);
      if (resolved) ingredients.push(resolved);
      return;
    }

    const matchTrailing = seg.match(
      /^(.+?)\s+(\d+(?:\.\d+)?)\s*(g|grams?|ml|cups?|tbsp|tsp|scoops?|pieces?|oz)$/i
    );
    if (matchTrailing) {
      let qty = Number.parseFloat(matchTrailing[2]) || 100;
      const rawU = matchTrailing[3].toLowerCase();
      let unit = normalizeIngredientUnitToken(rawU);
      if (rawU === "oz") {
        qty = round2(qty * 28.35);
        unit = "g";
      }
      const resolved = resolveCandidateIngredient(matchTrailing[1], qty, unit, idx, brands);
      if (resolved) ingredients.push(resolved);
      return;
    }

    const hits = searchFoodReferences(seg);
    if (hits.length > 0) {
      const ref = hits[0];
      const defaultUnit: IngredientUnit = ref.unitWeightsG.piece
        ? "piece"
        : ref.unitWeightsG.scoop
          ? "scoop"
          : "g";
      const defaultQty = defaultUnit === "g" ? 150 : 1;
      const resolved = resolveCandidateIngredient(ref.name, defaultQty, defaultUnit, idx, brands);
      if (resolved) ingredients.push(resolved);
    }
  });

  const inferredName =
    explicitTitle ||
    (ingredients.length >= 2
      ? `${ingredients[0].name.split(",")[0]} & ${ingredients[1].name.split(",")[0]} Prep`
      : ingredients[0]
        ? `${ingredients[0].name.split(",")[0]} Prep`
        : "Custom Meal Prep");

  return {
    name: inferredName.slice(0, 60),
    cookingMethod,
    servings,
    ingredients,
    provider: "offline_smart",
  };
}

/**
 * Extracts food preparation ingredients from an uploaded batch-cook / recipe photo (and optional text)
 * via Gemini Vision, then deterministically resolves every ingredient against verified USDA/Pantry foods.
 */
export async function parseFoodPreparationWithGemini(
  input: {
    imageBase64?: string;
    textHint?: string;
    brands?: readonly HouseholdBrand[];
  },
  options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }
): Promise<ParsedFoodPrepDraft> {
  if (!input.imageBase64 && input.textHint) {
    return parseFoodPrepTextOffline(input.textHint, { brands: input.brands });
  }
  const model = options.model ?? DEFAULT_GEMINI_MODEL;
  const fetchFn = options.fetchImpl ?? fetch;

  const parts: Array<Record<string, unknown>> = [
    {
      text: [
        "Extract this home food preparation, meal-prep batch, or recipe card into structured ingredients.",
        "DO NOT calculate calories or macros; only identify the dish name, cooking method, number of servings/bowls, and raw/cooked ingredient quantities.",
        input.textHint ? `User description: ${input.textHint}` : "",
        'Return ONLY valid JSON: { "name": string, "cookingMethod": "grill"|"air_fry"|"bake"|"saute"|"boil"|"raw", "servings": number, "ingredients": [{ "queryName": string, "quantity": number, "unit": "g"|"ml"|"cup"|"tbsp"|"tsp"|"piece"|"scoop" }] }',
      ]
        .filter(Boolean)
        .join("\n"),
    },
  ];

  if (input.imageBase64) {
    const clean = stripDataUrlPrefix(input.imageBase64);
    parts.push({
      inline_data: {
        mime_type: clean.mimeType,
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
          maxOutputTokens: 700,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    if (input.textHint) {
      return parseFoodPrepTextOffline(input.textHint, { brands: input.brands });
    }
    throw new Error(`Gemini food prep parser HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parsed = JSON.parse(
    json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"
  ) as {
    name?: string;
    cookingMethod?: CookingMethod;
    servings?: number;
    ingredients?: Array<{ queryName?: string; quantity?: number; unit?: string }>;
  };

  const validMethods = new Set<CookingMethod>([
    "raw",
    "grill",
    "air_fry",
    "bake",
    "boil",
    "saute",
  ]);
  const method: CookingMethod =
    parsed.cookingMethod && validMethods.has(parsed.cookingMethod)
      ? parsed.cookingMethod
      : inferCookingMethodFromText(input.textHint ?? parsed.name ?? "");
  const servings = Math.max(
    1,
    Math.min(24, Math.round(Number(parsed.servings) || 4))
  );

  const ingredients: RecipeIngredient[] = [];
  (parsed.ingredients ?? []).forEach((rawIng, idx) => {
    if (!rawIng.queryName) return;
    const resolved = resolveCandidateIngredient(
      rawIng.queryName,
      Number(rawIng.quantity) || 100,
      normalizeIngredientUnitToken(rawIng.unit),
      idx,
      input.brands ?? []
    );
    if (resolved) ingredients.push(resolved);
  });

  if (ingredients.length === 0 && input.textHint) {
    return parseFoodPrepTextOffline(input.textHint, { brands: input.brands });
  }

  return {
    name: (parsed.name || "Prepared Meal").trim().slice(0, 60),
    cookingMethod: method,
    servings,
    ingredients,
    provider: "gemini",
  };
}

export interface EstimatedBowlDraft {
  name: string;
  utensilType: UtensilType;
  volumeMl: number;
  visualSummary: string;
  provider: "gemini" | "offline_smart";
}

export function estimateBowlVolumeOfflineFromHint(hintText = ""): EstimatedBowlDraft {
  const t = hintText.trim().toLowerCase();
  let utensilType: UtensilType = "bowl";
  let defaultMl = 450;
  let defaultName = "Medium Bowl";

  if (/shaker|bottle/.test(t)) {
    utensilType = "shaker";
    defaultMl = 700;
    defaultName = "Protein Shaker";
  } else if (/box|container|tupperware|prep/.test(t)) {
    utensilType = "meal_prep_box";
    defaultMl = 750;
    defaultName = "Meal-Prep Container";
  } else if (/plate|platter/.test(t)) {
    utensilType = "plate";
    defaultMl = 500;
    defaultName = "Dinner Plate";
  } else if (/mug|cup/.test(t)) {
    utensilType = "cup";
    defaultMl = 350;
    defaultName = "Mug / Cup";
  } else if (/glass|tumbler/.test(t)) {
    utensilType = "glass";
    defaultMl = 400;
    defaultName = "Drinking Glass";
  } else if (/scoop/.test(t)) {
    utensilType = "scoop";
    defaultMl = 70;
    defaultName = "Supplement Scoop";
  } else if (/small|cereal|dessert/.test(t)) {
    utensilType = "bowl";
    defaultMl = 300;
    defaultName = "Small Bowl";
  } else if (/large|salad|ramen|poke|deep/.test(t)) {
    utensilType = "bowl";
    defaultMl = 680;
    defaultName = "Large Bowl";
  }

  const mlMatch = t.match(/(\d+(?:\.\d+)?)\s*ml\b/i);
  const cupMatch = t.match(/(\d+(?:\.\d+)?)\s*cups?\b/i);
  const ozMatch = t.match(/(\d+(?:\.\d+)?)\s*(?:fl\s*)?oz\b/i);
  let volumeMl = defaultMl;
  if (mlMatch) {
    volumeMl = Math.round(Number.parseFloat(mlMatch[1]) || defaultMl);
  } else if (cupMatch) {
    volumeMl = Math.round((Number.parseFloat(cupMatch[1]) || 1.8) * 240);
  } else if (ozMatch) {
    volumeMl = Math.round((Number.parseFloat(ozMatch[1]) || 15) * 29.57);
  }
  volumeMl = Math.max(30, Math.min(3000, volumeMl));

  const cleanLabel = hintText
    .replace(/\b\d+(?:\.\d+)?\s*(?:ml|cups?|oz)\b/gi, "")
    .trim();

  return {
    name: (cleanLabel ? cleanLabel : defaultName).slice(0, 44),
    utensilType,
    volumeMl,
    visualSummary: `${volumeMl}ml (${round2(volumeMl / 240)} cups)`,
    provider: "offline_smart",
  };
}

export async function estimateBowlVolumeWithGemini(
  imageBase64: string,
  hintText: string | undefined,
  options: { apiKey: string; model?: string; fetchImpl?: typeof fetch }
): Promise<EstimatedBowlDraft> {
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
                text: [
                  "Estimate the total brim liquid capacity in milliliters (volumeMl) of this kitchen bowl, plate, cup, shaker, or meal-prep container.",
                  hintText ? `User hint: ${hintText}` : "",
                  'Return ONLY valid JSON: { "name": string, "utensilType": "bowl"|"meal_prep_box"|"plate"|"cup"|"glass"|"shaker"|"scoop", "volumeMl": number, "visualSummary": string }',
                ]
                  .filter(Boolean)
                  .join("\n"),
              },
              { inline_data: { mime_type: clean.mimeType, data: clean.base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 350,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    return estimateBowlVolumeOfflineFromHint(hintText);
  }
  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parsed = JSON.parse(
    json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"
  ) as {
    name?: string;
    utensilType?: UtensilType;
    volumeMl?: number;
    visualSummary?: string;
  };
  const fallback = estimateBowlVolumeOfflineFromHint(hintText);
  const validTypes = new Set<UtensilType>([
    "bowl",
    "meal_prep_box",
    "plate",
    "cup",
    "glass",
    "shaker",
    "scoop",
    "skillet",
    "ladle",
  ]);
  const utensilType =
    parsed.utensilType && validTypes.has(parsed.utensilType)
      ? parsed.utensilType
      : fallback.utensilType;
  const volumeMl = Math.max(
    30,
    Math.min(3000, Math.round(Number(parsed.volumeMl) || fallback.volumeMl))
  );

  return {
    name: (parsed.name || fallback.name).trim().slice(0, 44),
    utensilType,
    volumeMl,
    visualSummary:
      (parsed.visualSummary || `${volumeMl}ml (${round2(volumeMl / 240)} cups)`)
        .trim()
        .slice(0, 90),
    provider: "gemini",
  };
}

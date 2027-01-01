import {
  calculateReferenceServing,
  FOOD_REFERENCE_DB,
  searchFoodReferences,
  validateOrEstimateAtwaterCalories,
} from "@cutbulk/nutrition-engine";
import {
  NutrientProfileSchema,
  round2,
  scaleNutrients,
  type FoodReferenceItem,
  type HouseholdUtensil,
  type MealLogItem,
  type NutrientProfile,
} from "@cutbulk/shared";

export interface GenericFoodInventoryItem {
  id: string;
  name: string;
  brandName?: string;
  source: "usda_local" | "usda_fdc" | "open_food_facts";
  sourceBadge: "USDA" | "OpenFoodFacts";
  servingLabel: string;
  servingGrams: number;
  defaultUnit: "serving" | "g" | "scoop" | "cup" | "piece";
  barcode?: string;
  foodRefId?: string;
  nutrientsPer100g: NutrientProfile;
  nutrientsPerServing: NutrientProfile;
}

interface CacheEntry {
  expiresAt: number;
  items: GenericFoodInventoryItem[];
}

const REMOTE_FOOD_CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 200;
const CACHE_TTL_MS = 30 * 60 * 1000;

function formatCleanFoodTitle(raw: string): string {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (!trimmed) return "Food Item";
  const letters = trimmed.replace(/[^a-zA-Z]/g, "");
  const isAllCaps = letters.length >= 4 && letters === letters.toUpperCase();
  if (!isAllCaps) return trimmed;
  return trimmed
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bUsda\b/g, "USDA");
}

export function mapFoodRefToInventoryItem(ref: FoodReferenceItem): GenericFoodInventoryItem {
  let defaultUnit: GenericFoodInventoryItem["defaultUnit"] = "serving";
  let servingGrams = 100;
  let servingLabel = "100g";

  if (ref.unitWeightsG.scoop) {
    defaultUnit = "scoop";
    servingGrams = ref.unitWeightsG.scoop;
    servingLabel = `1 scoop (${servingGrams}g)`;
  } else if (ref.unitWeightsG.piece) {
    defaultUnit = "piece";
    servingGrams = ref.unitWeightsG.piece;
    servingLabel = `1 piece (${servingGrams}g)`;
  } else if (ref.unitWeightsG.cup) {
    defaultUnit = "cup";
    servingGrams = ref.unitWeightsG.cup;
    servingLabel = `1 cup (${servingGrams}g)`;
  } else if (ref.unitWeightsG.medium) {
    defaultUnit = "piece";
    servingGrams = ref.unitWeightsG.medium;
    servingLabel = `1 medium (${servingGrams}g)`;
  }

  const nutrientsPerServing =
    defaultUnit === "serving"
      ? scaleNutrients(ref.nutrientsPer100g, servingGrams / 100)
      : calculateReferenceServing({ foodRef: ref, quantity: 1, unit: defaultUnit });

  return {
    id: `ref:${ref.id}`,
    name: ref.name,
    source: "usda_local",
    sourceBadge: "USDA",
    servingLabel,
    servingGrams,
    defaultUnit,
    foodRefId: ref.id,
    nutrientsPer100g: ref.nutrientsPer100g,
    nutrientsPerServing,
  };
}

export function calculateGenericInventoryItemServing(
  item: GenericFoodInventoryItem,
  quantity: number,
  unit: MealLogItem["unit"],
  utensil?: HouseholdUtensil,
  fillRatio = 1
): NutrientProfile {
  const safeQty = Math.max(0.05, Number.isFinite(quantity) ? quantity : 1);
  if (item.foodRefId) {
    const localRef = FOOD_REFERENCE_DB.find((f) => f.id === item.foodRefId);
    if (localRef) {
      return calculateReferenceServing({
        foodRef: localRef,
        quantity: safeQty,
        unit,
        utensil,
        fillRatio,
      });
    }
  }
  let grams = safeQty * item.servingGrams;
  if (unit === "g" || unit === "ml") {
    grams = safeQty;
  } else if (unit === "utensil" && utensil) {
    const isPowder =
      utensil.utensilType === "shaker" ||
      utensil.utensilType === "scoop" ||
      (item.servingGrams <= 45 && item.nutrientsPer100g.calories >= 320);
    grams = isPowder
      ? safeQty * item.servingGrams
      : Math.round(utensil.volumeMl * 0.85 * safeQty * fillRatio);
  } else if (unit === "cup") {
    grams = item.defaultUnit === "cup" ? safeQty * item.servingGrams : safeQty * 180;
  } else if (unit === "scoop") {
    grams = item.defaultUnit === "scoop" ? safeQty * item.servingGrams : safeQty * 30;
  }
  return scaleNutrients(item.nutrientsPer100g, grams / 100);
}

interface UsdaFdcFoodNutrient {
  nutrientId?: number;
  nutrientNumber?: string;
  nutrientName?: string;
  unitName?: string;
  value?: number;
}

interface UsdaFdcFoodHit {
  fdcId?: number;
  description?: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodNutrients?: UsdaFdcFoodNutrient[];
}

function parseUsdaFdcHit(hit: UsdaFdcFoodHit): GenericFoodInventoryItem | null {
  if (!hit.fdcId || !hit.description) return null;
  const nutrients = hit.foodNutrients ?? [];
  const findVal = (numbers: string[], ids: number[], unitFilter?: string): number => {
    for (const n of nutrients) {
      const numMatch = n.nutrientNumber && numbers.includes(String(n.nutrientNumber));
      const idMatch = typeof n.nutrientId === "number" && ids.includes(n.nutrientId);
      if (!numMatch && !idMatch) continue;
      if (unitFilter && n.unitName && n.unitName.toUpperCase() !== unitFilter) continue;
      const val = Number(n.value ?? 0);
      if (Number.isFinite(val) && val >= 0) return val;
    }
    return 0;
  };

  const proteinG = round2(findVal(["203"], [1003]));
  const fatG = round2(findVal(["204"], [1004]));
  const carbsG = round2(findVal(["205"], [1005]));
  let calories = round2(findVal(["208", "957", "958"], [1008, 2047, 2048], "KCAL"));
  if (calories <= 0) {
    const kj = findVal(["208", "268"], [1008, 1062], "KJ");
    if (kj > 0) calories = round2(kj / 4.184);
  }
  if (calories <= 0 && (proteinG > 0 || carbsG > 0 || fatG > 0)) {
    calories = validateOrEstimateAtwaterCalories({ proteinG, carbsG, fatG }).effectiveCalories;
  }
  if (calories <= 0 && proteinG <= 0 && carbsG <= 0 && fatG <= 0) {
    return null;
  }

  const nutrientsPer100g = NutrientProfileSchema.parse({
    calories,
    proteinG,
    carbsG,
    fatG,
    fiberG: round2(findVal(["291"], [1079])),
    sugarG: round2(findVal(["269", "539"], [2000, 1063])),
    saturatedFatG: round2(findVal(["606"], [1258])),
    calciumMg: round2(findVal(["301"], [1087])),
    ironMg: round2(findVal(["303"], [1089])),
    potassiumMg: round2(findVal(["306"], [1092])),
    sodiumMg: round2(findVal(["307"], [1093])),
    vitaminCMg: round2(findVal(["401"], [1162])),
    vitaminB12Mcg: round2(findVal(["418"], [1178])),
  });

  const rawServing = Number(hit.servingSize ?? 0);
  const servingGrams = Number.isFinite(rawServing) && rawServing >= 5 && rawServing <= 1000 ? round2(rawServing) : 100;
  const householdText = hit.householdServingFullText?.trim();
  const servingLabel = householdText
    ? `${formatCleanFoodTitle(householdText)} (${servingGrams}g)`
    : `${servingGrams}g`;
  const brandRaw = (hit.brandName || hit.brandOwner || "").trim();
  const brandName = brandRaw ? formatCleanFoodTitle(brandRaw) : undefined;

  return {
    id: `fdc:${hit.fdcId}`,
    name: formatCleanFoodTitle(hit.description),
    brandName,
    source: "usda_fdc",
    sourceBadge: "USDA",
    servingLabel,
    servingGrams,
    defaultUnit: servingGrams === 100 ? "g" : "serving",
    nutrientsPer100g,
    nutrientsPerServing: scaleNutrients(nutrientsPer100g, servingGrams / 100),
  };
}

interface OffProductHit {
  code?: string;
  product_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
}

function parseOpenFoodFactsHit(p: OffProductHit, idx: number): GenericFoodInventoryItem | null {
  const rawName = (p.product_name ?? "").trim();
  if (!rawName) return null;
  const n = p.nutriments ?? {};
  const num = (key: string): number => {
    const v = Number(n[key] ?? 0);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  };

  const proteinG = round2(num("proteins_100g"));
  const carbsG = round2(num("carbohydrates_100g"));
  const fatG = round2(num("fat_100g"));
  let calories = round2(num("energy-kcal_100g"));
  if (calories <= 0) {
    const kj = num("energy_100g");
    if (kj > 0) calories = round2(kj / 4.184);
  }
  if (calories <= 0 && (proteinG > 0 || carbsG > 0 || fatG > 0)) {
    calories = validateOrEstimateAtwaterCalories({ proteinG, carbsG, fatG }).effectiveCalories;
  }
  if (calories <= 0 && proteinG <= 0 && carbsG <= 0 && fatG <= 0) {
    return null;
  }
  if (calories > 950 || proteinG > 100 || carbsG > 100 || fatG > 100) {
    return null;
  }

  const nutrientsPer100g = NutrientProfileSchema.parse({
    calories,
    proteinG,
    carbsG,
    fatG,
    fiberG: round2(num("fiber_100g")),
    sugarG: round2(num("sugars_100g")),
    saturatedFatG: round2(num("saturated-fat_100g")),
    sodiumMg: round2(num("sodium_100g") * 1000),
    potassiumMg: round2(num("potassium_100g") * 1000),
    calciumMg: round2(num("calcium_100g") * 1000),
    ironMg: round2(num("iron_100g") * 1000),
    vitaminCMg: round2(num("vitamin-c_100g") * 1000),
    vitaminB12Mcg: round2(num("vitamin-b12_100g") * 1_000_000),
  });

  const parsedQty = Number(p.serving_quantity ?? 0);
  const servingGrams =
    Number.isFinite(parsedQty) && parsedQty >= 5 && parsedQty <= 1000 ? round2(parsedQty) : 100;
  const brandFirst = (p.brands ?? "").split(",")[0]?.trim();
  const code = (p.code ?? "").replace(/[^0-9]/g, "");

  return {
    id: `off:${code || `${idx}_${rawName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`}`,
    name: formatCleanFoodTitle(rawName),
    brandName: brandFirst ? formatCleanFoodTitle(brandFirst) : undefined,
    source: "open_food_facts",
    sourceBadge: "OpenFoodFacts",
    servingLabel: p.serving_size?.trim() || `${servingGrams}g`,
    servingGrams,
    defaultUnit: servingGrams === 100 ? "g" : "serving",
    barcode: code || undefined,
    nutrientsPer100g,
    nutrientsPerServing: scaleNutrients(nutrientsPer100g, servingGrams / 100),
  };
}

async function fetchWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs: number,
  headers?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      signal: controller.signal,
      headers,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Searches generic whole foods and packaged groceries across:
 *  1) Instant verified local USDA/Mediterranean staples (FOOD_REFERENCE_DB)
 *  2) USDA FoodData Central public Food Search API
 *  3) OpenFoodFacts global food database
 */
export async function searchGenericFoodInventory(
  query: string,
  options?: {
    limit?: number;
    usdaApiKey?: string;
    fetchImpl?: typeof fetch;
    includeRemote?: boolean;
    timeoutMs?: number;
  }
): Promise<GenericFoodInventoryItem[]> {
  const limit = Math.max(4, Math.min(30, options?.limit ?? 18));
  const cleanQuery = query.replace(/\s+/g, " ").trim();

  if (cleanQuery.length < 2) {
    return FOOD_REFERENCE_DB.slice(0, Math.min(limit, 14)).map(mapFoodRefToInventoryItem);
  }

  const localItems = searchFoodReferences(cleanQuery)
    .slice(0, 8)
    .map(mapFoodRefToInventoryItem);

  if (options?.includeRemote === false) {
    return localItems.slice(0, limit);
  }

  const cacheKey = cleanQuery.toLowerCase();
  const now = Date.now();
  const cached = REMOTE_FOOD_CACHE.get(cacheKey);
  let remoteItems: GenericFoodInventoryItem[] = [];

  if (cached && cached.expiresAt > now) {
    remoteItems = cached.items;
  } else {
    const fetchFn = options?.fetchImpl ?? fetch;
    const timeoutMs = options?.timeoutMs ?? 3500;
    const usdaApiKey = options?.usdaApiKey?.trim() || "DEMO_KEY";

    const usdaUrl =
      `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(usdaApiKey)}` +
      `&query=${encodeURIComponent(cleanQuery)}&pageSize=10`;
    const offUrl =
      `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(cleanQuery)}` +
      `&search_simple=1&action=process&json=1&page_size=10` +
      `&fields=code,product_name,brands,serving_size,serving_quantity,nutriments`;

    const [usdaSettled, offSettled] = await Promise.allSettled([
      fetchWithTimeout(usdaUrl, fetchFn, timeoutMs, {
        Accept: "application/json",
      }),
      fetchWithTimeout(offUrl, fetchFn, timeoutMs, {
        Accept: "application/json",
        "User-Agent": "CutBulkAI/1.0 (https://github.com/enigma30/cutbulk-hevy)",
      }),
    ]);

    const usdaParsed: GenericFoodInventoryItem[] = [];
    if (usdaSettled.status === "fulfilled" && usdaSettled.value.ok) {
      try {
        const data = (await usdaSettled.value.json()) as { foods?: UsdaFdcFoodHit[] };
        for (const hit of data.foods ?? []) {
          const item = parseUsdaFdcHit(hit);
          if (item) usdaParsed.push(item);
        }
      } catch {
        // Ignore upstream malformed JSON
      }
    }

    const offParsed: GenericFoodInventoryItem[] = [];
    if (offSettled.status === "fulfilled" && offSettled.value.ok) {
      try {
        const data = (await offSettled.value.json()) as { products?: OffProductHit[] };
        (data.products ?? []).forEach((prod, idx) => {
          const item = parseOpenFoodFactsHit(prod, idx);
          if (item) offParsed.push(item);
        });
      } catch {
        // Ignore upstream malformed JSON
      }
    }

    remoteItems = [...usdaParsed, ...offParsed];
    if (remoteItems.length > 0) {
      if (REMOTE_FOOD_CACHE.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = REMOTE_FOOD_CACHE.keys().next().value;
        if (oldestKey) REMOTE_FOOD_CACHE.delete(oldestKey);
      }
      REMOTE_FOOD_CACHE.set(cacheKey, {
        expiresAt: now + CACHE_TTL_MS,
        items: remoteItems,
      });
    }
  }

  const seenNames = new Set<string>();
  const merged: GenericFoodInventoryItem[] = [];

  for (const item of [...localItems, ...remoteItems]) {
    const dedupeKey = `${(item.brandName ?? "").toLowerCase()}::${item.name.toLowerCase()}`;
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);
    merged.push(item);
    if (merged.length >= limit) break;
  }

  return merged;
}

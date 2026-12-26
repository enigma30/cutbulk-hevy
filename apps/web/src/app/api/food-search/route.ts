import { NextResponse } from "next/server";
import { searchGenericFoodInventory } from "@cutbulk/ai-vision";
import { ensureServerEnvLoaded } from "@/lib/envLoader";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: Request) {
  ensureServerEnvLoaded();
  try {
    const url = new URL(req.url);
    const query = (url.searchParams.get("q") ?? "").trim();
    const limitRaw = Number(url.searchParams.get("limit") ?? 18);
    const limit = Number.isFinite(limitRaw) ? Math.max(4, Math.min(30, limitRaw)) : 18;

    const items = await searchGenericFoodInventory(query, {
      limit,
      usdaApiKey: process.env.USDA_FDC_API_KEY?.trim() || "DEMO_KEY",
    });

    return NextResponse.json(
      { ok: true, query, items },
      {
        headers: {
          ...CORS_HEADERS,
          "Cache-Control": "public, max-age=300, stale-while-revalidate=900",
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Food search failed",
        items: [],
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

import { NextResponse } from "next/server";
import { lookupOpenFoodFactsBarcode } from "@cutbulk/ai-vision";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const { barcode } = (await req.json()) as { barcode?: string };
    if (!barcode) {
      return NextResponse.json(
        { ok: false, error: "barcode is required" },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const draft = await lookupOpenFoodFactsBarcode(barcode);
    if (!draft) {
      return NextResponse.json(
        { ok: false, error: "Product not found in OpenFoodFacts" },
        { status: 404, headers: CORS_HEADERS }
      );
    }
    return NextResponse.json({ ok: true, draft }, { headers: CORS_HEADERS });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Barcode lookup failed" },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}

import { NextResponse } from "next/server";
import { lookupOpenFoodFactsBarcode } from "@cutbulk/ai-vision";

export async function POST(req: Request) {
  try {
    const { barcode } = (await req.json()) as { barcode?: string };
    if (!barcode) {
      return NextResponse.json({ ok: false, error: "barcode is required" }, { status: 400 });
    }
    const draft = await lookupOpenFoodFactsBarcode(barcode);
    if (!draft) {
      return NextResponse.json({ ok: false, error: "Product not found in OpenFoodFacts" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, draft });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Barcode lookup failed" },
      { status: 400 }
    );
  }
}

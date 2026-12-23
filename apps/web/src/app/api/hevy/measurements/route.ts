import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";

const BodySchema = z.object({
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weightKg: z.number().min(25).max(350),
  devApiKey: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = BodySchema.parse(await req.json());
    const { ctx } = await resolveHevyClientFromRequest(req, parsed.devApiKey);
    if (!ctx) {
      return NextResponse.json(
        { ok: false, error: "Connect Hevy OAuth to sync body measurements." },
        { status: 401 }
      );
    }

    // Safe GET -> 404 POST or 200 merge all 16 optional circumference/fat% fields -> PUT
    const result = await ctx.client.upsertBodyWeightSafe(parsed.dateKey, parsed.weightKg);
    return NextResponse.json({
      ok: true,
      action: result.action,
      measurement: result.measurement,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Body weight sync failed" },
      { status: 400 }
    );
  }
}

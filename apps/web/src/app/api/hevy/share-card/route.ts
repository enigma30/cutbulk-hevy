import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveHevyClientFromRequest } from "@/lib/hevyServerHelper";
import { renderWorkoutTelemetryPng800 } from "@/lib/shareCardPng";

const ShareCardSchema = z.object({
  workoutId: z.string().optional(),
  uploadToHevy: z.boolean().default(false),
  workoutTitle: z.string().default("HEVY STRENGTH SESSION"),
  phaseLabel: z.string().default("CUT PHASE · AUTOPILOT"),
  tonnageText: z.string().default("11,420 KG"),
  setsCount: z.number().int().nonnegative().default(16),
  liftDayCarbBumpText: z.string().default("+280 KCAL (+70G CARBS)"),
  netTargetText: z.string().default("2,380 KCAL · 175G PROTEIN"),
  strengthRetentionPct: z.number().default(99.6),
  shieldStatusText: z.string().default("CUT SHIELD: PROTECTED"),
  devApiKey: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const parsed = ShareCardSchema.parse(await req.json());
    const pngBuffer = renderWorkoutTelemetryPng800(parsed);
    const previewDataUrl = `data:image/png;base64,${pngBuffer.toString("base64")}`;

    if (!parsed.uploadToHevy) {
      return NextResponse.json({
        ok: true,
        uploaded: false,
        dimensions: "800x800",
        byteLength: pngBuffer.byteLength,
        previewDataUrl,
      });
    }

    if (!parsed.workoutId) {
      return NextResponse.json(
        { ok: false, error: "workoutId is required to post image to Hevy." },
        { status: 400 }
      );
    }

    const { ctx } = await resolveHevyClientFromRequest(req, parsed.devApiKey);
    if (!ctx) {
      return NextResponse.json(
        { ok: false, error: "Connect Hevy OAuth to upload workout card." },
        { status: 401 }
      );
    }

    // Raw binary upload with <3 media pre-check enforced by HevyApiClient!
    const updatedWorkout = await ctx.client.uploadWorkoutImageRaw({
      workoutId: parsed.workoutId,
      imageBytes: new Uint8Array(pngBuffer),
      contentType: "image/png",
    });

    return NextResponse.json({
      ok: true,
      uploaded: true,
      dimensions: "800x800",
      previewDataUrl,
      mediaCount: updatedWorkout.media?.length ?? 1,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Share card failed" },
      { status: 400 }
    );
  }
}

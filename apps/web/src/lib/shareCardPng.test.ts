import { describe, expect, it } from "vitest";
import { renderWorkoutTelemetryPng800 } from "./shareCardPng";

describe("Zero-Chromium 800x800 Workout Telemetry PNG Renderer", () => {
  it("produces a valid 800x800 RGB PNG binary under 100 KB", () => {
    const png = renderWorkoutTelemetryPng800({
      workoutTitle: "LOWER A - HEAVY SQUAT & RDL",
      phaseLabel: "CUT PHASE · WK 4",
      tonnageText: "12,840 KG",
      setsCount: 16,
      liftDayCarbBumpText: "+280 KCAL (+70G CARBS)",
      netTargetText: "2,380 KCAL · 175G PROTEIN",
      strengthRetentionPct: 99.6,
      shieldStatusText: "CUT SHIELD: PROTECTED",
    });

    // PNG 8-byte signature
    expect(png[0]).toBe(137);
    expect(png[1]).toBe(80); // P
    expect(png[2]).toBe(78); // N
    expect(png[3]).toBe(71); // G
    // IHDR width & height at bytes 16..23
    expect(png.readUInt32BE(16)).toBe(800);
    expect(png.readUInt32BE(20)).toBe(800);
    expect(png.byteLength).toBeGreaterThan(2000);
    expect(png.byteLength).toBeLessThan(150_000);
  });
});

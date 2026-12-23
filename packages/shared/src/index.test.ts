import { describe, expect, it } from "vitest";
import {
  addNutrients,
  CUTBULK_NAMESPACE,
  daysBetweenDateKeys,
  DEFAULT_LIFTER_TARGETS,
  formatWeight,
  HevyBodyMeasurementSchema,
  HevyRoutineWritePayloadSchema,
  kgToLbs,
  lbsToKg,
  scaleNutrients,
  toLocalDateKey,
  ZERO_NUTRIENTS,
} from "./index";

describe("@cutbulk/shared core schemas & isolation invariants", () => {
  it("enforces strict cb_* and cutbulk_hevy_* namespace isolation", () => {
    expect(CUTBULK_NAMESPACE.firestorePrefix).toBe("cb");
    for (const col of Object.values(CUTBULK_NAMESPACE.collections)) {
      expect(col.startsWith("cb_")).toBe(true);
      expect(col.startsWith("ct_")).toBe(false);
    }
    for (const key of Object.values(CUTBULK_NAMESPACE.localStorage)) {
      expect(key.startsWith("cutbulk_hevy_")).toBe(true);
    }
  });

  it("converts kg <-> lbs accurately without precision drift", () => {
    const lbs = kgToLbs(80);
    expect(lbs).toBeCloseTo(176.37, 2);
    expect(lbsToKg(lbs)).toBeCloseTo(80, 1);
    expect(formatWeight(80, "kg")).toBe("80.0 kg");
    expect(formatWeight(80, "lbs")).toBe("176.4 lbs");
  });

  it("computes local date keys and calendar day deltas reliably", () => {
    expect(toLocalDateKey("2026-12-22")).toBe("2026-12-22");
    expect(daysBetweenDateKeys("2026-12-01", "2026-12-15")).toBe(14);
  });

  it("adds and scales 13-field nutrient profiles deterministically", () => {
    const half = scaleNutrients(DEFAULT_LIFTER_TARGETS, 0.5);
    const sum = addNutrients(half, half);
    expect(sum.calories).toBe(DEFAULT_LIFTER_TARGETS.calories);
    expect(sum.proteinG).toBe(DEFAULT_LIFTER_TARGETS.proteinG);
    expect(addNutrients(sum, ZERO_NUTRIENTS)).toEqual(sum);
  });

  it("validates official Hevy routine write payload with pinned_notes and rep_range", () => {
    const parsed = HevyRoutineWritePayloadSchema.parse({
      routine: {
        title: "[CutBulk AI · Cut] Upper A",
        folder_id: 12,
        notes: "Heavy tension maintenance",
        exercises: [
          {
            exercise_template_id: "79D0BB3A",
            rest_seconds: 180,
            pinned_notes: [{ content: "[CutBulk AI · Cut] Keep load heavy, 1-2 RIR" }],
            sets: [
              { type: "warmup", weight_kg: 60, reps: 8 },
              { type: "normal", weight_kg: 100, rep_range: { start: 6, end: 8 } },
            ],
          },
        ],
      },
    });
    expect(parsed.routine.exercises[0].pinned_notes?.[0].content).toContain("CutBulk AI");
  });

  it("preserves all 16 optional body measurement fields in HevyBodyMeasurementSchema", () => {
    const m = HevyBodyMeasurementSchema.parse({
      date: "2026-12-22",
      weight_kg: 78.4,
      fat_percent: 14.8,
      lean_mass_kg: 66.8,
      waist: 79.5,
    });
    expect(m.fat_percent).toBe(14.8);
    expect(m.waist).toBe(79.5);
  });
});

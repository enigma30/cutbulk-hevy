import {
  daysBetweenDateKeys,
  round1,
  round2,
  type EwmaWeightPoint,
  type ScaleEntry,
} from "@cutbulk/shared";

const BASE_EWMA_ALPHA = 0.25;
const MAX_GAP_DAYS = 7;

/**
 * Pure UTC calendar arithmetic on `YYYY-MM-DD` keys (immune to local timezone/DST shifts).
 */
export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

/**
 * Computes a chronologically sorted, gap-aware 7-day EWMA weight trend series.
 *
 * Formula (`ARCHITECTURE.md` Section 4.1):
 *   alpha_i = 1 - (1 - 0.25)^min(deltaDays_i, 7)
 *   S_0 = W_0
 *   S_i = alpha_i * W_i + (1 - alpha_i) * S_{i-1}
 */
export function computeEwmaWeightSeries(entries: ScaleEntry[]): EwmaWeightPoint[] {
  if (!entries.length) {
    return [];
  }

  // Deduplicate same-day entries while preserving non-undefined composition fields
  const byDate = new Map<string, ScaleEntry>();
  for (const entry of entries) {
    if (!entry.dateKey || !(entry.weightKg > 0)) continue;
    const prev = byDate.get(entry.dateKey);
    if (!prev) {
      byDate.set(entry.dateKey, { ...entry });
    } else {
      byDate.set(entry.dateKey, {
        ...prev,
        ...entry,
        leanMassKg: entry.leanMassKg ?? prev.leanMassKg,
        fatPercent: entry.fatPercent ?? prev.fatPercent,
        waistCm: entry.waistCm ?? prev.waistCm,
      });
    }
  }

  const sorted = Array.from(byDate.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  if (!sorted.length) {
    return [];
  }

  const series: EwmaWeightPoint[] = [];
  let prevTrend = sorted[0].weightKg;

  for (let i = 0; i < sorted.length; i += 1) {
    const curr = sorted[i];
    let trend = curr.weightKg;

    if (i > 0) {
      const prev = sorted[i - 1];
      const deltaDays = Math.max(1, daysBetweenDateKeys(prev.dateKey, curr.dateKey));
      const effectiveGap = Math.min(deltaDays, MAX_GAP_DAYS);
      const alpha = 1 - Math.pow(1 - BASE_EWMA_ALPHA, effectiveGap);
      trend = alpha * curr.weightKg + (1 - alpha) * prevTrend;
    }

    prevTrend = trend;

    const point: EwmaWeightPoint = {
      dateKey: curr.dateKey,
      rawWeightKg: round2(curr.weightKg),
      trendWeightKg: round2(trend),
    };
    if (curr.leanMassKg !== undefined) point.leanMassKg = round2(curr.leanMassKg);
    if (curr.fatPercent !== undefined) point.fatPercent = round2(curr.fatPercent);
    if (curr.waistCm !== undefined) point.waistCm = round2(curr.waistCm);

    series.push(point);
  }

  return series;
}

/**
 * Computes weekly smoothed trend velocity (`kg/wk` and `%BW/wk`) using a 7-day smoothed delta
 * (or linear slope across available smoothed points when span < 7 days).
 */
export function computeWeeklyWeightVelocity(series: EwmaWeightPoint[]): {
  weeklyChangeKg: number;
  weeklyChangePctBW: number;
  currentTrendWeightKg: number;
} {
  if (!series.length) {
    return {
      weeklyChangeKg: 0,
      weeklyChangePctBW: 0,
      currentTrendWeightKg: 0,
    };
  }

  const sorted = [...series].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const latest = sorted[sorted.length - 1];
  const currentTrendWeightKg = round2(latest.trendWeightKg);

  if (sorted.length < 2) {
    return {
      weeklyChangeKg: 0,
      weeklyChangePctBW: 0,
      currentTrendWeightKg,
    };
  }

  // Pick anchor closest to 7 days prior (requiring >= 4 days span when available)
  let anchor = sorted[0];
  let bestDistFrom7 = Infinity;
  const maxSpan = daysBetweenDateKeys(sorted[0].dateKey, latest.dateKey);

  if (maxSpan >= 4) {
    for (let i = sorted.length - 2; i >= 0; i -= 1) {
      const candidate = sorted[i];
      const d = daysBetweenDateKeys(candidate.dateKey, latest.dateKey);
      if (d < 4) continue;
      const dist = Math.abs(d - 7);
      if (dist < bestDistFrom7) {
        bestDistFrom7 = dist;
        anchor = candidate;
      }
      if (d > 14 && bestDistFrom7 < Infinity) {
        break;
      }
    }
  }

  const spanDays = Math.max(1, daysBetweenDateKeys(anchor.dateKey, latest.dateKey));
  const rawWeeklyKg = ((latest.trendWeightKg - anchor.trendWeightKg) / spanDays) * 7;
  const weeklyChangeKg = round2(rawWeeklyKg);
  const weeklyChangePctBW =
    latest.trendWeightKg > 0 ? round2((rawWeeklyKg / latest.trendWeightKg) * 100) : 0;

  return {
    weeklyChangeKg,
    weeklyChangePctBW,
    currentTrendWeightKg,
  };
}

/**
 * Detects body recomposition divergence: scale trend stays stable within +-0.35% BW/wk
 * while waist circumference drops >= 1.0 cm or compound e1RM rises >= 2.0%.
 */
export function detectRecompDivergence(
  series: EwmaWeightPoint[],
  e1rmDeltaPctAvg = 0
): { detected: boolean; summary: string } {
  if (series.length < 2) {
    return {
      detected: false,
      summary: "Log at least 7 days of weigh-ins to evaluate body recomposition signals.",
    };
  }

  const sorted = [...series].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const totalSpanDays = daysBetweenDateKeys(sorted[0].dateKey, sorted[sorted.length - 1].dateKey);
  if (totalSpanDays < 5) {
    return {
      detected: false,
      summary: "Insufficient timeline (<5 days) for recomposition divergence check.",
    };
  }

  const { weeklyChangePctBW, currentTrendWeightKg } = computeWeeklyWeightVelocity(sorted);
  const isWeightStable = Math.abs(weeklyChangePctBW) <= 0.35;

  const waistPoints = sorted.filter(
    (p): p is EwmaWeightPoint & { waistCm: number } =>
      typeof p.waistCm === "number" && p.waistCm > 0
  );
  const waistDeltaCm =
    waistPoints.length >= 2
      ? round1(waistPoints[waistPoints.length - 1].waistCm - waistPoints[0].waistCm)
      : null;

  const waistDropped = waistDeltaCm !== null && waistDeltaCm <= -1.0;
  const strengthRising = Number.isFinite(e1rmDeltaPctAvg) && e1rmDeltaPctAvg >= 2.0;

  if (isWeightStable && (waistDropped || strengthRising)) {
    const signals: string[] = [];
    if (waistDropped && waistDeltaCm !== null) {
      signals.push(`waist dropped ${waistDeltaCm.toFixed(1)} cm`);
    }
    if (strengthRising) {
      signals.push(`compound e1RM rose +${round1(e1rmDeltaPctAvg).toFixed(1)}%`);
    }
    return {
      detected: true,
      summary: `Recomp divergence active: trend weight steady at ${currentTrendWeightKg.toFixed(
        1
      )} kg (${weeklyChangePctBW >= 0 ? "+" : ""}${weeklyChangePctBW.toFixed(
        2
      )}% BW/wk) while ${signals.join(" and ")}.`,
    };
  }

  return {
    detected: false,
    summary: isWeightStable
      ? `Weight trend is stable (${weeklyChangePctBW >= 0 ? "+" : ""}${weeklyChangePctBW.toFixed(
          2
        )}% BW/wk) without >=1.0 cm waist drop or >=2.0% e1RM gain yet.`
      : `Active mass shift (${weeklyChangePctBW >= 0 ? "+" : ""}${weeklyChangePctBW.toFixed(
          2
        )}% BW/wk) outside steady-weight recomposition band.`,
  };
}

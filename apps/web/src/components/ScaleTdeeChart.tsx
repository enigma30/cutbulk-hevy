"use client";

import React from "react";
import { kgToLbs, type EwmaWeightPoint, type WeightUnit } from "@cutbulk/shared";

export interface ScaleTdeeChartProps {
  series: EwmaWeightPoint[];
  unit: WeightUnit;
  estimatedTdeeKcal: number;
  weeklyRateText: string;
}

export function ScaleTdeeChart({
  series,
  unit,
  estimatedTdeeKcal,
  weeklyRateText,
}: ScaleTdeeChartProps) {
  const pts = series.slice(-30);
  if (pts.length < 2) {
    return (
      <div
        style={{
          padding: "24px 16px",
          textAlign: "center",
          color: "var(--text-muted)",
          border: "1px dashed var(--border-line)",
          borderRadius: 10,
        }}
      >
        Add at least 2 weigh-ins to view your smoothed 7-day bodyweight trend.
      </div>
    );
  }

  const convert = (kg: number) => (unit === "lbs" ? kgToLbs(kg) : kg);
  const rawVals = pts.map((p) => convert(p.rawWeightKg));
  const trendVals = pts.map((p) => convert(p.trendWeightKg));
  const allVals = [...rawVals, ...trendVals];
  const minV = Math.min(...allVals) - 0.35;
  const maxV = Math.max(...allVals) + 0.35;
  const span = Math.max(0.5, maxV - minV);

  const W = 680;
  const H = 200;
  const padL = 48;
  const padR = 18;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx: number) => padL + (idx / Math.max(1, pts.length - 1)) * plotW;
  const yOf = (val: number) => padT + (1 - (val - minV) / span) * plotH;

  const trendPolyline = pts
    .map((p, i) => `${xOf(i).toFixed(1)},${yOf(convert(p.trendWeightKg)).toFixed(1)}`)
    .join(" ");

  const midV = (minV + maxV) / 2;

  return (
    <div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 8,
          fontSize: "0.79rem",
        }}
      >
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 14,
                height: 2.5,
                background: "var(--hevy-cobalt)",
                display: "inline-block",
                borderRadius: 2,
              }}
            />
            <strong>7-Day Trend Weight</strong>
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              color: "var(--text-muted)",
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "var(--text-muted)",
                opacity: 0.55,
                display: "inline-block",
              }}
            />
            Scale Weigh-Ins
          </span>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <span className="cb-badge">Weekly Change: {weeklyRateText}</span>
          <span className="cb-badge cb-badge-cobalt">
            Expenditure (TDEE): {Math.round(estimatedTdeeKcal).toLocaleString("en-US")} kcal/d
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="30-day scale weight and 7-day trend chart"
      >
        {[maxV, midV, minV].map((gv, gi) => {
          const gy = Number(yOf(gv).toFixed(1));
          return (
            <g key={gi}>
              <line
                x1={padL}
                y1={gy}
                x2={W - padR}
                y2={gy}
                stroke="var(--border-line)"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <text
                x={padL - 8}
                y={gy + 4}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize={11}
              >
                {gv.toFixed(1)}
              </text>
            </g>
          );
        })}

        <polyline
          fill="none"
          stroke="var(--hevy-cobalt)"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={trendPolyline}
        />

        {pts.map((p, i) => {
          const tip = `${p.dateKey}: Scale ${convert(p.rawWeightKg).toFixed(1)} ${unit} · Trend ${convert(p.trendWeightKg).toFixed(1)} ${unit}`;
          return (
            <circle
              key={p.dateKey}
              cx={xOf(i).toFixed(1)}
              cy={yOf(convert(p.rawWeightKg)).toFixed(1)}
              r={3}
              fill="var(--text-muted)"
              fillOpacity={0.5}
              aria-label={tip}
            />
          );
        })}

        <text x={padL} y={H - 6} fill="var(--text-muted)" fontSize={11}>
          {pts[0].dateKey}
        </text>
        <text x={W - padR} y={H - 6} textAnchor="end" fill="var(--text-muted)" fontSize={11}>
          {pts[pts.length - 1].dateKey} ({unit})
        </text>
      </svg>
    </div>
  );
}

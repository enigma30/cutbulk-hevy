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
          padding: "28px 16px",
          textAlign: "center",
          color: "var(--text-muted)",
          border: "1px dashed var(--border-line)",
          borderRadius: 12,
        }}
      >
        Log or sync at least 2 morning weigh-ins to render your 7-day EWMA Scale Trend curve.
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
  const H = 210;
  const padL = 48;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx: number) => padL + (idx / Math.max(1, pts.length - 1)) * plotW;
  const yOf = (val: number) => padT + (1 - (val - minV) / span) * plotH;

  const trendPolyline = pts
    .map((p, i) => `${xOf(i).toFixed(1)},${yOf(convert(p.trendWeightKg)).toFixed(1)}`)
    .join(" ");

  const areaPath = `M ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts
    .map((p, i) => `${xOf(i).toFixed(1)} ${yOf(convert(p.trendWeightKg)).toFixed(1)}`)
    .join(" L ")} L ${xOf(pts.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const midV = (minV + maxV) / 2;

  return (
    <div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 10,
          fontSize: "0.8rem",
        }}
      >
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span
              style={{
                width: 12,
                height: 3,
                background: "#3B82F6",
                display: "inline-block",
                borderRadius: 2,
              }}
            />
            <strong>7-Day EWMA Trend</strong>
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
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#94A3B8",
                opacity: 0.6,
                display: "inline-block",
              }}
            />
            Raw Hevy Weigh-Ins
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <span className="cb-badge cb-badge-cobalt">Velocity: {weeklyRateText}</span>
          <span className="cb-badge cb-badge-emerald">
            True TDEE: {Math.round(estimatedTdeeKcal).toLocaleString("en-US")} kcal/d
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="30-day scale weight and 7-day EWMA trend chart"
      >
        <defs>
          <linearGradient id="cbTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
          </linearGradient>
        </defs>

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
                strokeDasharray="4 4"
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

        <path d={areaPath} fill="url(#cbTrendFill)" />
        <polyline
          fill="none"
          stroke="#3B82F6"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={trendPolyline}
        />

        {pts.map((p, i) => {
          const tip = `${p.dateKey}: Raw ${convert(p.rawWeightKg).toFixed(1)} ${unit} · Trend ${convert(p.trendWeightKg).toFixed(1)} ${unit}`;
          return (
            <circle
              key={p.dateKey}
              cx={xOf(i).toFixed(1)}
              cy={yOf(convert(p.rawWeightKg)).toFixed(1)}
              r={3.2}
              fill="#94A3B8"
              fillOpacity={0.65}
              aria-label={tip}
            />
          );
        })}

        <text x={padL} y={H - 8} fill="var(--text-muted)" fontSize={11}>
          {pts[0].dateKey}
        </text>
        <text x={W - padR} y={H - 8} textAnchor="end" fill="var(--text-muted)" fontSize={11}>
          {pts[pts.length - 1].dateKey} ({unit})
        </text>
      </svg>
    </div>
  );
}

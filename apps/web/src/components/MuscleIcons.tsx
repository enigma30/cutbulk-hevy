import React from "react";
import type { HevyMuscleGroup } from "@cutbulk/shared";

export type VisualMuscleKey =
  | "chest"
  | "back"
  | "shoulders"
  | "quadriceps"
  | "hamstrings"
  | "glutes"
  | "biceps"
  | "triceps"
  | "abdominals";

export const VISUAL_MUSCLE_GROUPS: Array<{
  key: VisualMuscleKey;
  label: string;
  hevyMuscles: HevyMuscleGroup[];
}> = [
  { key: "chest", label: "Chest", hevyMuscles: ["chest"] },
  { key: "back", label: "Back", hevyMuscles: ["upper_back", "lats", "traps", "lower_back"] },
  { key: "shoulders", label: "Shoulders", hevyMuscles: ["shoulders"] },
  { key: "quadriceps", label: "Quadriceps", hevyMuscles: ["quadriceps"] },
  { key: "hamstrings", label: "Hamstrings", hevyMuscles: ["hamstrings", "calves"] },
  { key: "glutes", label: "Glutes", hevyMuscles: ["glutes"] },
  { key: "biceps", label: "Biceps", hevyMuscles: ["biceps", "forearms"] },
  { key: "triceps", label: "Triceps", hevyMuscles: ["triceps"] },
  { key: "abdominals", label: "Abs", hevyMuscles: ["abdominals"] },
];

export function mapHevyMuscleToVisual(m?: HevyMuscleGroup): VisualMuscleKey {
  switch (m) {
    case "chest":
      return "chest";
    case "upper_back":
    case "lats":
    case "traps":
    case "lower_back":
      return "back";
    case "shoulders":
      return "shoulders";
    case "quadriceps":
    case "abductors":
    case "adductors":
      return "quadriceps";
    case "hamstrings":
    case "calves":
      return "hamstrings";
    case "glutes":
      return "glutes";
    case "biceps":
    case "forearms":
      return "biceps";
    case "triceps":
      return "triceps";
    case "abdominals":
      return "abdominals";
    default:
      return "chest";
  }
}

/**
 * Clean anatomical silhouette SVG highlighting the active muscle group
 * in warm crimson (#D6453A) over a muted silver body silhouette (#CFD4DC).
 */
export function MuscleSilhouetteSvg({
  muscle,
  size = 44,
}: {
  muscle: VisualMuscleKey;
  size?: number;
}) {
  const isLower =
    muscle === "quadriceps" || muscle === "hamstrings" || muscle === "glutes";
  const baseFill = "#D5DAE2";
  const activeFill = "#D6453A";

  if (isLower) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
      >
        {/* Waist & Hip silhouette */}
        <path
          d="M21 8h22l3 12-4 36h-7l-3-24-3 24h-7L18 20l3-12Z"
          fill={baseFill}
        />
        {muscle === "glutes" && (
          <>
            <ellipse cx="27" cy="21" rx="5.5" ry="6.5" fill={activeFill} />
            <ellipse cx="37" cy="21" rx="5.5" ry="6.5" fill={activeFill} />
          </>
        )}
        {muscle === "quadriceps" && (
          <>
            <path d="M21 25h9l-1.5 19h-6L21 25Z" fill={activeFill} />
            <path d="M34 25h9l-1.5 19h-6L34 25Z" fill={activeFill} />
          </>
        )}
        {muscle === "hamstrings" && (
          <>
            <rect x="22.5" y="26" width="6.5" height="17" rx="3" fill={activeFill} />
            <rect x="35" y="26" width="6.5" height="17" rx="3" fill={activeFill} />
          </>
        )}
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      {/* Head + Neck + Torso + Arms silhouette */}
      <circle cx="32" cy="11" r="5.5" fill={baseFill} />
      <path
        d="M20 20c3-2 7-3 12-3s9 1 12 3l6 18-5 2-4-11-2 25H25l-2-25-4 11-5-2 6-18Z"
        fill={baseFill}
      />
      {muscle === "chest" && (
        <>
          <path d="M23 22h8v8c-4 1-7-1-8-4v-4Z" fill={activeFill} />
          <path d="M33 22h8v4c-1 3-4 5-8 4v-8Z" fill={activeFill} />
        </>
      )}
      {muscle === "back" && (
        <path
          d="M23 21h18l-3 19h-4l-2-9-2 9h-4l-3-19Z"
          fill={activeFill}
        />
      )}
      {muscle === "shoulders" && (
        <>
          <ellipse cx="19.5" cy="24" rx="4" ry="5.5" fill={activeFill} />
          <ellipse cx="44.5" cy="24" rx="4" ry="5.5" fill={activeFill} />
        </>
      )}
      {muscle === "biceps" && (
        <>
          <ellipse
            cx="16.5"
            cy="32"
            rx="2.8"
            ry="5.5"
            transform="rotate(14 16.5 32)"
            fill={activeFill}
          />
          <ellipse
            cx="47.5"
            cy="32"
            rx="2.8"
            ry="5.5"
            transform="rotate(-14 47.5 32)"
            fill={activeFill}
          />
        </>
      )}
      {muscle === "triceps" && (
        <>
          <rect
            x="14"
            y="27"
            width="4.8"
            height="10"
            rx="2.4"
            transform="rotate(14 14 27)"
            fill={activeFill}
          />
          <rect
            x="45.2"
            y="27"
            width="4.8"
            height="10"
            rx="2.4"
            transform="rotate(-14 45.2 27)"
            fill={activeFill}
          />
        </>
      )}
      {muscle === "abdominals" && (
        <>
          <rect x="28" y="31" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <rect x="32.5" y="31" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <rect x="28" y="36.8" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <rect x="32.5" y="36.8" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <rect x="28" y="42.6" width="3.5" height="4.5" rx="1" fill={activeFill} />
          <rect x="32.5" y="42.6" width="3.5" height="4.5" rx="1" fill={activeFill} />
        </>
      )}
    </svg>
  );
}

export function IconDumbbell({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
    </svg>
  );
}

export function IconFlame({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3c1.5 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.3-4.5 2.5-6 0 2 1.2 3 2.5 3 0-2.5-.5-4.8 0-7Z" />
    </svg>
  );
}

export function IconGear({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

export function IconMoon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}

export function IconSun({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </svg>
  );
}

export function IconCamera({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

export function IconSearch({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function IconPlus({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconSwap({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m16 3 4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16" />
    </svg>
  );
}

export function IconSync({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a9 9 0 0 0-15.5-6.3L3 8M3 3v5h5M3 12a9 9 0 0 0 15.5 6.3L21 16M21 21v-5h-5" />
    </svg>
  );
}

export function IconTrash({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  );
}

export function IconScale({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M8 9a4 4 0 0 1 8 0M12 9l2-2" />
    </svg>
  );
}

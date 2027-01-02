import React from "react";
import Link from "next/link";

export default function TermsOfServicePage() {
  return (
    <main
      style={{
        maxWidth: 820,
        margin: "0 auto",
        padding: "48px 24px",
        color: "var(--text-primary)",
        fontFamily: "system-ui, sans-serif",
        lineHeight: 1.65,
      }}
    >
      <Link
        href="/"
        style={{ color: "var(--hevy-link)", textDecoration: "none", fontSize: 14, fontWeight: 600 }}
      >
        ← Back to LeanLift
      </Link>
      <h1 style={{ fontSize: 30, marginTop: 16, marginBottom: 8 }}>
        Terms of Service — LeanLift: Cut &amp; Bulk Coach
      </h1>
      <p style={{ color: "var(--text-muted)", fontSize: 14 }}>
        Effective Date: December 22, 2026 · Updated: January 1, 2027
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>1. Independent Companion Utility</h2>
      <p style={{ color: "var(--text-secondary)" }}>
        LeanLift: Cut &amp; Bulk Coach is an independent companion utility built on the official
        Hevy Public API for goal-calibrated routine planning, daily calorie deficit/surplus
        tracking, and nutrition logging. LeanLift is not an in-gym workout set logger or competing
        fitness social network—all live workouts are performed inside the official Hevy app.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>2. Educational &amp; Fitness Disclaimer</h2>
      <p style={{ color: "var(--text-secondary)" }}>
        Calorie, macronutrient, expenditure, and training volume recommendations provided by
        LeanLift are mathematical estimates for healthy adult strength athletes and do not
        constitute medical or clinical dietetic advice. Consult a qualified physician before
        beginning a caloric deficit or resistance training program.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>3. User Control Over Hevy Mutations</h2>
      <p style={{ color: "var(--text-secondary)" }}>
        LeanLift only creates or updates Hevy routines, body measurements, or workout summary
        graphics when explicitly initiated by you, and saves pre-update routine snapshots so you
        can restore prior routine states in one tap.
      </p>
    </main>
  );
}

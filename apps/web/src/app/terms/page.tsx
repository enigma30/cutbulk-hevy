import React from "react";
import Link from "next/link";

export default function TermsOfServicePage() {
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "48px 24px", color: "#E2E8F0", fontFamily: "system-ui, sans-serif", lineHeight: 1.65 }}>
      <Link href="/" style={{ color: "#60A5FA", textDecoration: "none", fontSize: 14 }}>
        ← Back to CutBulk AI
      </Link>
      <h1 style={{ fontSize: 32, marginTop: 16, marginBottom: 8, color: "#F8FAFC" }}>
        Terms of Service — CutBulk AI
      </h1>
      <p style={{ color: "#94A3B8", fontSize: 14 }}>Effective Date: December 22, 2026</p>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>1. Independent Companion Utility</h2>
      <p>
        CutBulk AI is an independent companion utility built on the official Hevy Public API for phase-calibrated routine planning
        and nutrition tracking. CutBulk AI is not a workout set logger or competing fitness social network—all live workouts are performed inside the official Hevy app.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>2. Educational &amp; Fitness Disclaimer</h2>
      <p>
        Calorie, macronutrient, TDEE, and training volume recommendations provided by CutBulk AI are mathematical estimates for healthy adult strength athletes
        and do not constitute medical or clinical dietetic advice. Consult a qualified physician before beginning an aggressive caloric deficit or resistance training program.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>3. User Control Over Hevy Mutations</h2>
      <p>
        CutBulk AI only creates or updates Hevy routines, body measurements, or workout summary graphics when explicitly initiated or opted into by you,
        and saves pre-update routine snapshots so you can restore prior routine states in one tap.
      </p>
    </main>
  );
}

import React from "react";
import Link from "next/link";

export default function PrivacyPolicyPage() {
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
        Privacy Policy — LeanLift: Cut &amp; Bulk Coach
      </h1>
      <p style={{ color: "var(--text-muted)", fontSize: 14 }}>
        Effective Date: December 22, 2026 · Updated: January 1, 2027
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>1. Hevy Data We Access</h2>
      <p style={{ color: "var(--text-secondary)" }}>
        When you connect your Hevy account via official Hevy OAuth 2.0, LeanLift accesses only the
        scopes you authorize: your Hevy profile preferences (<code>weight_unit</code>,{" "}
        <code>is_pro</code>), workout history &amp; exercise set history, saved routines/folders,
        and body measurements. Your data is displayed solely to you.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>
        2. AI Provider &amp; Data Retention Disclosure (Hevy Developer Terms Clause 5)
      </h2>
      <ul style={{ color: "var(--text-secondary)" }}>
        <li>
          <strong>Deterministic Math First:</strong> All TDEE, 7-day EWMA scale weight, daily
          calorie deficit/excess charts, lift-day carbohydrate targets, Epley e1RM strength
          diagnostics, and routine set adjustments run in deterministic TypeScript with zero
          third-party AI calls.
        </li>
        <li>
          <strong>On-Demand Vision Features:</strong> Only when you explicitly upload a meal, food
          preparation, custom bowl, or nutrition label photo is your compressed image (EXIF GPS
          stripped in-browser) sent to <strong>Google Gemini API</strong> to extract food or
          container attributes.
        </li>
        <li>
          <strong>No AI Model Training / Reuse:</strong> Hevy Data is transmitted strictly to
          generate the immediate recommendation you requested and is never sold, shared with other
          users, or retained for AI model training by LeanLift.
        </li>
        <li>
          <strong>Retention &amp; Storage Isolation:</strong> Meal photos remain on your local
          device and are stripped prior to cloud state sync. Connected OAuth tokens and routine undo
          snapshots are stored in isolated <code>cb_*</code> records only while your account remains
          connected.
        </li>
      </ul>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>
        3. Instant 1-Click Disconnect &amp; Data Deletion
      </h2>
      <p style={{ color: "var(--text-secondary)" }}>
        You may revoke access and permanently delete all stored Hevy tokens, webhook records, and
        routine snapshots at any time by clicking <strong>Disconnect</strong> in{" "}
        <em>Settings → Hevy</em> (<code>POST /api/hevy/disconnect</code>), or by disconnecting
        LeanLift inside your Hevy account settings.
      </p>
    </main>
  );
}

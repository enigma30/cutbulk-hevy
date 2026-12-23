import React from "react";
import Link from "next/link";

export default function PrivacyPolicyPage() {
  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "48px 24px", color: "#E2E8F0", fontFamily: "system-ui, sans-serif", lineHeight: 1.65 }}>
      <Link href="/" style={{ color: "#60A5FA", textDecoration: "none", fontSize: 14 }}>
        ← Back to CutBulk AI
      </Link>
      <h1 style={{ fontSize: 32, marginTop: 16, marginBottom: 8, color: "#F8FAFC" }}>
        Privacy Policy — CutBulk AI
      </h1>
      <p style={{ color: "#94A3B8", fontSize: 14 }}>Effective Date: December 22, 2026</p>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>1. Hevy Data We Access</h2>
      <p>
        When you connect your Hevy account via official Hevy OAuth 2.0, CutBulk AI accesses only the scopes you authorize:
        your Hevy profile preferences (<code>weight_unit</code>, <code>is_pro</code>), workout history &amp; exercise set history,
        saved routines/folders, and body measurements. Your data is displayed solely to you.
      </p>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>
        2. AI Provider &amp; Data Retention Disclosure (Hevy Developer Terms Clause 5)
      </h2>
      <ul>
        <li>
          <strong>Deterministic Math First:</strong> All TDEE, 7-day EWMA scale weight, lift-day carbohydrate shifts,
          Epley e1RM strength diagnostics, and existing routine Cut/Bulk set conversions run in deterministic TypeScript with zero third-party AI calls.
        </li>
        <li>
          <strong>On-Demand AI Features:</strong> Only when you explicitly request AI Routine Split Generation or AI Meal Photo/Label analysis
          are your compact prompt parameters (or compressed meal image, EXIF GPS stripped in-browser) sent to <strong>Google Gemini API</strong>
          (or your own browser-stored BYOK provider if configured).
        </li>
        <li>
          <strong>No AI Model Training / Reuse:</strong> Hevy Data is transmitted strictly to generate the immediate recommendation you requested
          and is never sold, shared with other users, or retained for AI model training by CutBulk AI.
        </li>
        <li>
          <strong>Retention &amp; Storage Isolation:</strong> Meal photos remain on your local device and are stripped prior to cloud state sync.
          Connected OAuth tokens and routine undo snapshots are stored in isolated <code>cb_*</code> records only while your account remains connected.
        </li>
      </ul>

      <h2 style={{ fontSize: 20, marginTop: 28, color: "#F8FAFC" }}>
        3. Instant 1-Click Disconnect &amp; Data Deletion
      </h2>
      <p>
        You may revoke access and permanently delete all stored Hevy tokens, webhook records, and routine snapshots at any time
        by clicking <strong>Disconnect Hevy &amp; Purge Synced Hevy Data</strong> in the <em>Pantry &amp; Sync</em> tab (<code>DELETE /api/hevy/disconnect</code>),
        or by disconnecting CutBulk AI inside your Hevy account settings.
      </p>
    </main>
  );
}

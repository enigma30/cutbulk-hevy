# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2026-12-25` (Focused 1-CUJ Time-Bound Goal Journey, BMR + Hevy + Activity Energy Ledger, Kitchen Bowl & Custom Food Estimator, `Today` | `Routine` Minimal Shell)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, Expo SDK `58.1.5`, `versionCode: 6`, `targetSdkVersion: 36`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **Single Focused 1-CUJ Architecture (`CB-001` → `CB-043`, `CB-049`) Complete & Live:**
  - **1 High-Level Journey CUJ:** Users pick a time-bound body-composition goal during first-run **Goal Onboarding** (e.g., *Cut: Lose 10 kg in 6 months while protecting muscle*, *Lean Bulk*, or *Maintain*), then operate from a clean 2-tab shell (`Today` | `Routine`) with a single `⚙️` **Settings** icon (`Goal`, `Kitchen` Bowls & Custom Foods, `Hevy` sync). Ongoing bodyweight is fetched automatically from Hevy (`GET /v1/body_measurements`), keeping the main UI free of redundant phase-switcher tabs or duplicate weight-logging tabs.
  - **Deterministic Journey & Energy Engine (`@cutbulk/phase-engine` — `journeyCoach.ts`):**
    - `computeGoalRateFromTimeline`: Converts `startWeightKg -> targetWeightKg` over `targetDurationWeeks` into muscle-safe weekly rates (`[-1.0% BW/wk, +0.55% BW/wk]`) and daily calorie deltas (`7700 kcal/kg`).
    - `computeDailyEnergyLedger`: Computes `bmrKcal` (Katch-McArdle when Hevy `lean_mass_kg`/`fat_percent` exists, else Mifflin-St Jeor) + scale-calibrated `baseNeatKcal` + net Hevy lifting burn (`analyzeHevyWorkoutEnergy`) + net extra cardio/activity burn (`estimateExtraActivityBurn` using Compendium net METs and distance-aware running cost) without double-counting BMR.
    - `evaluateJourneyCoachInsight`: Emits concise Shoutouts when intake, protein, and Hevy weight trends are on pace, and actionable Motivations when calories overshoot, protein lags, or compound lift e1RM dips during a cut.
    - `recommendJourneyRoutine`: Rotates daily/weekly Hevy workout suggestions by 48-hour muscle recovery and adapts set/rep volume to current calorie intake and compound strength retention.
  - **Installable PWA (`apps/web`) & Native Companion (`apps/mobile`):**
    - Original warm-stone (`#F6F5F2`), white card (`#FFFFFF`), and charcoal (`#18181B`) editorial UI with monochrome geometric line glyphs (`CutBulkIcons.tsx`), calibrated **Kitchen Bowls (`ml`)** + **Custom Foods** (Atwater-validated), non-Hevy **Current Weight Check-In** fallback (`upsertBodyWeightSafe`), `‹ Today ›` date stepper, imperial `Ft`/`In` height, Mobile `cutbulk://auth` Hevy deep-link sync + `KeyboardAvoidingView`, and `58/58` passing Vitest tests (`9/9` workspace typechecks, `20/20` Expo Doctor checks).

---

## 2. Final Developer Portal OAuth Review Action (`CB-042`)

1. Open **`https://developers.hevy.com/apps`** -> select **CutBulk AI**:
   - **Add Production Redirect URI:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/oauth/callback` *(keep `http://localhost:3000/api/hevy/oauth/callback` as the 2nd URI for local dev)*
   - **Set Webhook URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/webhook`
   - **Submit for OAuth Review (Lifts 10-User Cap):**
     - **Demo URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
     - **Privacy Policy URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`
     - **Terms of Service URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/terms`
     - Confirm **`I am not building a clone of Hevy or a competing product`** on the OAuth review form.
2. Re-deploy after any future code edits with:
   ```bash
   pnpm lint:sanitize && pnpm typecheck && pnpm test && pnpm build:web
   ./scripts/deploy-cloudrun.sh
   ```

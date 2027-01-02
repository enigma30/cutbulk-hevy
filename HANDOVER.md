# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2027-01-02` (Phase 12 Complete: `LeanLift: Cut & Bulk Coach` Rebrand, 3-Lift Strength Retention, 14-Day Sample Preview, Macro Closer, Share/OpenGraph Cards, `vc11`)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (Revision `cutbulk-hevy-00017-ksp`, live-verified)
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, display name `LeanLift`, Expo SDK `58.1.5`, `versionCode: 11`, `buildNumber: "11"`, `targetSdkVersion: 36`, Android AAB Build `40c22761-b2a3-4303-bd1c-25f2008f3769` -> `apps/mobile/dist-android/leanlift-1.0.0-vc11.aab`, iOS Build `73d2846d-76e3-44d9-967d-4f80ac70d98d` submitted to TestFlight `dee3e824-1aa2-4d29-b334-d0e9ea832e3b`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **All Product, Rebranding, Data-Safety & UX Milestones (`CB-001` → `CB-075`) Complete & Verified:**
  - **`LeanLift: Cut & Bulk Coach` Brand & Conversion Hooks (`CB-045`, `CB-073`..`CB-075`):**
    - Visible display brand updated to **`LeanLift: Cut & Bulk Coach`** (`LL` mark + `LeanLift` title, dynamic `1200×630` `opengraph-image.tsx`, `800×800` Workout Summary PNG card, store listings, and `docs/MARKETING_KIT.md`) while keeping `com.cutbulkai.hevy`, `cb_*`, and `cutbulk_hevy_*` intact.
    - Shipped **`Strength & Muscle Retention`** card (`computeProgressStrengthRetention` from `hevyWorkouts`) on `Progress`, memory-only **`Preview 14-Day Sample Cut`** (`buildSample14DayPreviewState`) on Onboarding Step 1, **`"Close Remaining Macros"`** (`solveMacroGapFromPantry`) 1-tap suggestions in `+ Log -> Search`, **`800×800` Post-Workout Share Card** modal on `Today -> Activity`, and Web `BarcodeDetector` camera barcode scanning.
  - **Trust, Custom Bowls & Food-Prep Uploads (`CB-046`, `CB-047`, `CB-053`..`CB-057`, `CB-071`, `CB-072`):**
    - Both Web PWA and Native Mobile pull `GET /api/state`, merge per record (`mealLogs`, `recipes`, `brands`, `utensils`, `extraActivities`, `scaleEntries`, `hevyWorkouts`, `hevyRoutines`) via `mergeCutBulkStates` (`packages/storage/src/mergeState.ts`) respecting `deletedRecordIds` tombstones, debounce `POST /api/state` by `15s` within the `60/day` write cap, and support offline/non-Hevy portability via JSON Backup & `CB1:`/`LL1:` Transfer Codes (`⚙️ Settings -> Data`).
    - Users can calibrate optional **Custom Bowls & Containers** (`ml` / `cups` presets in Onboarding Step 3 or `⚙️ -> Foods`, plus `📷 Bowl Photo` `/api/estimate-bowl` & tapered-bowl vision grounding), upload/import **Food Preparations** via photo or recipe text (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`), upload **Nutrition Label Photos** (`/api/parse-label`) directly in `+ Log -> Quick kcal` & Pantry Foods across Web and Mobile, and portion meals with `½ · ¾ · Full · 1.5×` bowl fill pills.
    - **`Daily Calorie Balance` (Deficit / Excess) Chart (`7d` | `14d`)** on `Progress` plots `Food Intake − (Base BMR/NEAT + Synced Hevy Workout Burn + Extra Cardio)` as diverging deficit (`−kcal`) vs. excess (`+kcal`) bars against the planned goal delta while keeping unlogged days neutral (`netDeltaKcal: null`).
  - **Automated Verification Gates:** `68/68` Vitest unit & 15-CUJ integration tests (`11/11` suites), `6/6` automated Playwright Chromium E2E tests (`pnpm test:e2e`, wired into `.github/workflows/ci.yml`), `9/9` workspace TypeScript checks, `25/25` Next.js 15 routes, `20/20` Expo Doctor checks, clean Hermes Android bundle export, and `pnpm lint:sanitize` passing with zero touch to personal `CalorieTracker`.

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
   pnpm lint:sanitize && pnpm typecheck && pnpm test && pnpm build:web && pnpm test:e2e
   ./scripts/deploy-cloudrun.sh
   ```

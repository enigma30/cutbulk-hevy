# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2027-01-01` (Phase 11 Complete: Onboarding Custom Bowls, Food-Prep & Label Uploads, Tapered-Bowl Vision, Daily Calorie Deficit/Excess Chart, `vc10`)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (Revision `cutbulk-hevy-00016-hp9`, live-verified)
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, Expo SDK `58.1.5`, `versionCode: 10`, `buildNumber: "10"`, `targetSdkVersion: 36`, EAS Build `68234b27-b1a1-41a4-b361-bb8af55f511f` -> `apps/mobile/dist-android/cutbulk-hevy-1.0.0-vc10.aab`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **All Product, Data-Safety & UX Milestones (`CB-001` → `CB-072`) Complete & Verified:**
  - **Trust, Custom Bowls & Food-Prep Uploads (`CB-046`, `CB-047`, `CB-053`..`CB-057`, `CB-071`, `CB-072`):**
    - Both Web PWA and Native Mobile pull `GET /api/state`, merge per record (`mealLogs`, `recipes`, `brands`, `utensils`, `extraActivities`, `scaleEntries`, `hevyWorkouts`, `hevyRoutines`) via `mergeCutBulkStates` (`packages/storage/src/mergeState.ts`) respecting `deletedRecordIds` tombstones, debounce `POST /api/state` by `15s` within the `60/day` write cap, and support offline/non-Hevy portability via JSON Backup & `CB1:` Transfer Codes (`⚙️ Settings -> Data`).
    - Users can calibrate optional **Custom Bowls & Containers** (`ml` / `cups` presets in Onboarding Step 3 or `⚙️ -> Foods`, plus `📷 Bowl Photo` `/api/estimate-bowl` & tapered-bowl vision grounding), upload/import **Food Preparations** via photo or recipe text (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`), upload **Nutrition Label Photos** (`/api/parse-label`) directly in `+ Log -> Quick kcal` & Pantry Foods across Web and Mobile, and portion meals with `½ · ¾ · Full · 1.5×` bowl fill pills.
    - **`Daily Calorie Balance` (Deficit / Excess) Chart (`7d` | `14d`)** on `Progress` plots `Food Intake − (Base BMR/NEAT + Synced Hevy Workout Burn + Extra Cardio)` as diverging deficit (`−kcal`) vs. excess (`+kcal`) bars against the planned goal delta while keeping unlogged days neutral (`netDeltaKcal: null`).
  - **Streamlined UX Across Web PWA (`apps/web`) & Native Mobile (`apps/mobile`, `vc10`):**
    - 3-step guided Onboarding Wizard (`1 · Goal` → `2 · Training` → `3 · Foods & Bowls`) with OAuth draft persistence, reconciling `Today` Hero card + `"How this is calculated"` sheet, 1-line collapsible `Setup X/4` bar, deduplicated `320px`-faded quick-log chips, single sticky **`+ Log`** button opening a full-height 4-tab Logging Sheet (`Search` · `Prepared` · `Photo / Scan` · `Quick kcal`), `expo-camera` barcode scanning & `expo-image-picker` meal/label/prep/bowl vision on Mobile (`mobileCameraAndTransfer.tsx`), and full-height sticky-header 4-tab `⚙️ Settings` (`Goal · Foods · Hevy · Data`).
  - **Automated Verification Gates:** `68/68` Vitest unit & 15-CUJ integration tests (`11/11` suites), `5/5` automated Playwright Chromium E2E tests (`pnpm test:e2e`, wired into `.github/workflows/ci.yml`), `9/9` workspace TypeScript checks, `24/24` Next.js 15 routes, `20/20` Expo Doctor checks, clean Hermes Android bundle export, and `pnpm lint:sanitize` passing with zero touch to personal `CalorieTracker`.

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

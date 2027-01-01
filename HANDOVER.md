# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2027-01-01` (Phase 0–6 Complete: Cross-Device Cloud Merge, Reconciling Hero Math, Single `+ Log` Sheet, Mobile Camera/Photo `vc9`, Automated Playwright E2E Suite)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (Revision `cutbulk-hevy-00014-w65`, live-verified)
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, Expo SDK `58.1.5`, `versionCode: 9`, `buildNumber: "9"`, `targetSdkVersion: 36`, EAS Build `8e6ccf31-f3c9-46e3-a03d-b45db57fa740` -> `apps/mobile/dist-android/cutbulk-hevy-1.0.0-vc9.aab`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **All Product, Data-Safety & UX Milestones (`CB-001` → `CB-070`) Complete & Verified:**
  - **Trust & Data Safety (`CB-053`..`CB-057`):**
    - Both Web PWA and Native Mobile pull `GET /api/state`, merge per record via `mergeCutBulkStates` (`packages/storage/src/mergeState.ts`) respecting `deletedRecordIds` tombstones, debounce `POST /api/state` by `15s` within the `60/day` write cap, and support offline/non-Hevy portability via JSON Backup & `CB1:` Transfer Codes (`⚙️ Settings -> Data`).
    - Single reconciling energy model (`displayBurnKcal = restingDailyBurnKcal + effectiveLiftBurnKcal + extraActivityBurnKcal`, unified `estimatePlannedLiftBurnKcal`), date-expiring `Prepared Today` pins (`isRecipePreparedOnDate`, `cookedToday: false` in starter packs), honest Day-1 `Progress` calibration (`Calibrating · Day N/7` + partial meals counted in `loggedDays7`), `5s Undo` bottom toasts on every delete, and two-step `Confirm Reset`.
  - **Streamlined UX Across Web PWA (`apps/web`) & Native Mobile (`apps/mobile`, `vc9`):**
    - 3-step guided Onboarding Wizard (`1 · Goal` → `2 · Training` → `3 · Foods`) with OAuth draft persistence, reconciling `Today` Hero card + `"How this is calculated"` sheet, 1-line collapsible `Setup X/4` bar, deduplicated `320px`-faded quick-log chips, single sticky **`+ Log`** button opening a full-height 4-tab Logging Sheet (`Search` · `Prepared` · `Photo / Scan` · `Quick kcal`), `expo-camera` barcode scanning & `expo-image-picker` meal photo vision on Mobile (`mobileCameraAndTransfer.tsx`), and full-height sticky-header 4-tab `⚙️ Settings` (`Goal · Foods · Hevy · Data`).
  - **Automated Verification Gates:** `66/66` Vitest unit & 12-CUJ integration tests (`11/11` suites), `4/4` automated Playwright Chromium E2E tests (`pnpm test:e2e`, wired into `.github/workflows/ci.yml`), `9/9` workspace TypeScript checks, `22/22` Next.js 15 routes, `20/20` Expo Doctor checks, clean Hermes Android bundle export, and `pnpm lint:sanitize` passing with zero touch to personal `CalorieTracker`.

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

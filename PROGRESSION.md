# PROGRESSION.md — Milestone Scorecard & Chronological Build Ledger

## 1. Phase Readiness Scorecard

| Phase | Milestone | Tasks | Status | Completion |
|---|---|---|---|---|
| **Phase 0** | Deep Research, Brand Lock (`CutBulk AI`) & AI-Native Repo Harness | `CB-001`..`CB-004` | **DONE** | `100%` |
| **Phase 1** | Monorepo Toolchain & Sanitized Nutrition/Storage Core (`@cutbulk/*`) | `CB-005`..`CB-010` | **DONE** | `100%` |
| **Phase 2** | Deterministic `@cutbulk/phase-engine` (EWMA, TDEE, Carb Shift, Cut Shield) | `CB-011`..`CB-016` | **DONE** | `100%` |
| **Phase 3** | `@cutbulk/hevy-client` SDK (OAuth, HMAC Webhooks, Safe Upserts) | `CB-017`..`CB-022` | **DONE** | `100%` |
| **Phase 4** | `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Split Architect | `CB-023`..`CB-026` | **DONE** | `100%` |
| **Phase 5** | Next.js 15 API Routes, `cb_*` Persistence & `/privacy` + `/terms` | `CB-027`..`CB-031` | **DONE** | `100%` |
| **Phase 6** | 4-Tab Athletic Telemetry PWA & 30-Day Interactive Sample Athlete Demo | `CB-032`..`CB-036` | **DONE** | `100%` |
| **Phase 7** | Opt-In `800x800` Workout Card, Responsive QA & Production Build | `CB-037`..`CB-039` | **DONE** | `100%` |
| **Phase 8** | Expo Mobile Companion (`SDK 58`, `API 36`) & Isolated Cloud Run Deploy | `CB-040`..`CB-041` | **LIVE** | `95%` *(Portal URL paste `CB-042` remaining)* |
| **Phase 9** | Focused 1-CUJ 3-Tab Minimal UX, Guided 3-Step Onboarding, Generic Food API & Prepared Meals | `CB-043`, `CB-049`..`CB-052` | **DONE** | `100%` |
| **Phase 10** | Correctness & Data-Safety Merge, Reconciling Hero Math, Single `+ Log` Sheet, Mobile Camera & Playwright E2E | `CB-053`..`CB-070` | **DONE** | `100%` |
| **Phase 11** | Onboarding Custom Bowls, Food-Prep & Label Uploads, Tapered-Bowl Vision & Daily Calorie Deficit/Excess Chart | `CB-046`, `CB-047`, `CB-071`, `CB-072` | **DONE** | `100%` |
| **Phase 12** | **`LeanLift: Cut & Bulk Coach`** Rebrand, 3-Lift Strength Retention, 14-Day Sample Preview, Macro Closer & Share/OpenGraph Cards | `CB-045`, `CB-073`..`CB-075` | **DONE** | `100%` |

---

## 2. Package & App Health Matrix (`68/68` Vitest Tests + `6/6` Playwright E2E Specs · `9/9` Typechecks Passing)

| Workspace Project | Typecheck | Unit / E2E Tests | Build / Bundle | Isolation / Sanitization |
|---|---|---|---|---|
| `@cutbulk/shared` | **PASS** | **PASS** (`6` tests) | Workspace TS | **PASS** (`cb_*`) |
| `@cutbulk/nutrition-engine` | **PASS** | **PASS** (`5` tests · custom bowls + macro solver) | Workspace TS | **PASS** (`42` USDA foods) |
| `@cutbulk/habit-engine` | **PASS** | **PASS** (`2` tests) | Workspace TS | **PASS** |
| `@cutbulk/storage` | **PASS** | **PASS** (`3` tests · `mergeCutBulkStates` + `utensils`) | Workspace TS | **PASS** (`cutbulk_hevy_*`) |
| `@cutbulk/phase-engine` | **PASS** | **PASS** (`27` tests · Deficit/Excess + Strength Guard + 14d Preview) | Workspace TS | **PASS** |
| `@cutbulk/hevy-client` | **PASS** | **PASS** (`12` tests) | Workspace TS | **PASS** (`76` Hevy templates) |
| `@cutbulk/ai-vision` | **PASS** | **PASS** (`6` tests · food-prep & bowl vision) | Workspace TS | **PASS** (`USDA FDC + OpenFoodFacts`) |
| `@cutbulk/web` (`apps/web` PWA) | **PASS** | **PASS** (`7` Vitest + `6/6` Playwright E2E) | **PASS** (`25/25` Next.js 15 routes + `opengraph-image`) | **PASS** |
| `@cutbulk/mobile` (`apps/mobile` Expo) | **PASS** | `20/20` Expo Doctor + Maestro CUJ flow | **PASS** (`SDK 58.1.5`, `targetSdkVersion 36`, `versionCode 11`) | **PASS** |

---

## 3. Production & Hevy OAuth Review Readiness

- [x] Standalone brand & complementary companion positioning locked (**LeanLift: Cut & Bulk Coach**).
- [x] Public GitHub repository live (`https://github.com/enigma30/cutbulk-hevy`) with GitHub Actions CI.
- [x] Working live Cloud Run PWA (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`) with instant 30-Day Sample Athlete Demo + 1-Tap Hevy OAuth (`hevyOAuthConfigured: true`).
- [x] Live `/terms` (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/terms`) and `/privacy` (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`) URLs with Hevy Terms Clause 5 AI provider disclosure & 1-click purge.
- [x] Official **Works with Hevy** badge displayed in top header.
- [ ] Add live Cloud Run Redirect URI & Webhook URL in `developers.hevy.com/apps` and click **Apply for Review** to lift the 10-user OAuth testing cap (`CB-042`).

---

## 4. Chronological Session Log (Append-Only)

### `2026-12-22` — Session 1: Deep Research, Brand Lock & AI-Native Repository Initialization
- Completed `CB-001`..`CB-004` (`c4aa9f5`).

### `2026-12-22` — Session 2: Full Phases 1–8 Build, Parallel Engineering & Live Cloud Run Deployment
- **Completed:** `CB-005`..`CB-041`.
- Built all 7 `@cutbulk/*` TypeScript packages, Next.js 15 Installable PWA (`apps/web`), Expo SDK 52 React Native companion (`apps/mobile`), 5-layer Reddit/GCP billing & abuse shield, zero-Chromium `800x800` PNG Workout Telemetry Card renderer, and multi-stage `node:22-alpine` Cloud Run container.
- Deployed live to `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (`cutbulk-hevy-00001-hmq` in `us-central1` on `gen-lang-client-0724125144`) and verified `/api/health`, `/`, `/privacy`, `/terms`, `/manifest.webmanifest`, `/api/hevy/oauth/start`, and `/api/hevy/share-card`.

### `2026-12-22` — Session 3: Standalone Product Documentation & Sandbox Naming Polish
- Standardized all docs, identifiers (`sampleDemoDataset.ts`), UI strings (`30-Day Interactive Sample Athlete Demo`), and `pnpm lint:sanitize` guardrails for standalone open-source product presentation, and redeployed live to Cloud Run.

### `2026-12-23` — Session 4: PWA Manifest/Icon Hardening & 7 Live Browser Critical User Journeys (CUJs)
- Added raster `192x192` and `512x512` PNG icons, `180x180` `apple-touch-icon.png`, PWA manifest home-screen shortcuts (`/?tab=*`), Service Worker `v2`, and native `beforeinstallprompt` install UX.
- Executed 7 end-to-end live browser CUJs against `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`, resolving an SSR-vs-client timezone/locale hydration mismatch (React `#418`) and tightening single-food matching in `analyzeMealOfflineSmart`.

### `2026-12-23` — Session 5: Clean MacroFactor/Hevy Utility Palette, Global/Mediterranean Cuisines, Muscle-Loss Swaps, Full CRUD & Google Play Store Package
- Redesigned UI to a clean paper-and-graphite athletic utility palette (zero teal/neon glows), replaced all Indian examples with American, Mediterranean/Israeli, and global plant-based dishes, added full Add/Edit/Delete CRUD + workout energy analysis + next-session muscle-loss exercise swaps, prepared the Google Play Store listing bundle (`apps/mobile/store-listing/google-play/`), and verified live dish-upload CUJs on Cloud Run.

### `2026-12-25` — Session 6: Minimal 2-Purpose Original Editorial UX, Zero Fake Data & Android Edge-to-Edge Safe-Area Fix
- Removed 100% of preloaded sample/fake athlete datasets from both `apps/web` and `apps/mobile` and deferred secondary panels (`CB-044`..`CB-048`) to `TODO.md`.
- Replaced anatomical icons with original monochrome geometric equipment/activity line glyphs (`CutBulkIcons.tsx`) on a warm-stone (`#F6F5F2`) and charcoal (`#18181B`) editorial palette.
- Upgraded `apps/mobile` to Expo SDK `58.1.5` (`targetSdkVersion: 36`) with `react-native-safe-area-context` and `expo-sqlite/kv-store` (`20/20` Expo Doctor checks).

### `2026-12-25` — Session 7: Unified 1-CUJ Time-Bound Goal Journey Engine & Minimal `Today` / `Routine` UX (`CB-049`)
- Removed main-shell `Cut | Maintain | Bulk` switcher and standalone `Weight` tab across `apps/web` and `apps/mobile` (`versionCode: 5`); bodyweight is captured once in first-run **Goal Onboarding** and synced automatically from Hevy `GET /v1/body_measurements`.
- Implemented `packages/phase-engine/src/journeyCoach.ts` + `journeyCoach.test.ts` (`12` new scenario tests; `56/56` monorepo tests passing): Katch-McArdle / Mifflin-St Jeor BMR + scale-calibrated NEAT, non-double-counted Hevy lift burn + Compendium net-MET / Margaria running extra activity burn, Shoutout & Motivation rule engine, and 48-hour muscle-freshness + calorie-adapted daily/weekly routine recommendations.
- Added calibrated **Kitchen Bowl (`ml` / fill fraction)** & **Custom Food** onboarding/logging plus `+ Log` Extra Activity (`Run`, `Walk`, `Cycle`, `Swim`, `HIIT`, `Sports`) across Web PWA and Native Mobile.

### `2026-12-25` — Session 8: Deep Multi-Platform Stress Testing (PWA, iOS Simulator, Android Emulator) & Full `P0–P2` Hardening (`CB-050`)
- Stress-tested live builds across iOS Simulator (`iPhone`, SDK `58.1.5`), Android Emulator (`emulator-5554`), live Cloud Run PWA (`412×892` & `320×568`), and 6 physiological boundary probes, then resolved all `P0–P2` corners (`58/58` tests passing).
- Hardened Kitchen Bowl multipliers (`unit: "utensil"`), Shaker dry-scoop mass scaling, Atwater `4/4/9` macro validation, imperial `LBS` `Ft`/`In` height & unit-localized Coach copy, non-Hevy `"Current Weight"` check-in (with `upsertBodyWeightSafe` sync & preserved `startWeightKg`), Goal-Reached maintenance landing, 2-week plateau detection, crash-deficit guards, `‹ Today ›` date stepping, non-destructive Hevy `PUT` merges + folder reuse + Free-tier `replaceRoutineId` picker, Native Mobile `cutbulk://auth` Hevy OAuth deep-link + `KeyboardAvoidingView`, and `320px` responsive wrapping + `34×34` touch targets (`versionCode: 6`).

### `2026-12-26` — Session 9: 3-Tab Minimal Shell (`Today` | `Plan` | `Progress`), Generic Food Inventory API, Prepared Meals & Utensil-Free v1 (`CB-051`)
- Shipped the minimal 3-tab shell (`Today` | `Plan` | `Progress` + top-right `⚙️` Settings) across Web PWA (`apps/web`) and Native Mobile (`apps/mobile`, `versionCode: 7`): stable morning lift-day pre-credit targets, 7-day `Mon..Sun` weekday `Plan` strip with user Hevy routines first + `+ New` manual routine builder, read-only `Trend vs. Plan` SVG weight chart + 7-day compliance strip + explicit target adjustment cards, auto-focus Hevy sync, editable session kcal overrides, cardio-overlap notice, and end-of-day `"Logged everything?"` partial-day TDEE protection (`incompleteLogDateKeys`).
- Added live **Generic Food Inventory Search** (`GET /api/food-search` + `packages/ai-vision/src/foodInventoryApi.ts` merging USDA FoodData Central, OpenFoodFacts, and 42 local USDA staples + `POST /api/lookup-barcode`), **Prepared Meal Builder** (*"Meals We Prepare"* via `buildCalibratedRecipe` with ingredient `nutrientsPer100g` snapshots, per-serving macro preview, and 1-tap `"Prepared Today"` pins), free-form meal draft edits (`applyFreeFormCorrectionToDraft`), companion suggestions, and starter pantry onboarding while removing all v1 custom utensil/bowl UI (`62/62` tests passing).

### `2026-12-31` — Session 10: Guided 3-Step Onboarding Wizard, Day-1 Setup Checklist, `?` Quick Guide & CUJ Playbook (`CB-052`)
- Authored `docs/ONBOARDING_AND_CUJ_GUIDE.md` (`CUJ-01`..`CUJ-08`) and shipped the 3-step guided Onboarding Wizard (`1 · Goal` → `2 · Training` → `3 · Foods`) across `apps/web` and `apps/mobile` (`versionCode: 8`) with OAuth draft persistence (`cutbulk_hevy_onboarding_draft_v1`), preset-safe Hevy weight import, and Web `Daily Activity` baseline parity.
- Added the dismissible Day-1 **`Getting Started · X/4`** setup checklist card on `Today`, top-header **`?` Quick Guide** modal sheet (`How CutBulk Works` + `Re-open Setup Wizard`), Pantry live `/api/food-search` **`+ Stock`** + Web Label Photo OCR (`/api/parse-label`), inline **`−` / `+`** ingredient steppers in the Prepared Meal Builder, Mobile **`Describe`** multi-item phrase drafter, **`Sync All N Lift Days`** + local warmup/`weight_kg` preservation in `Plan`, and inline weight check-in on `Progress`.

### `2027-01-01` — Session 11: Phase 0–6 Trust, Reconciling Hero Math, Single `+ Log` Sheet, Mobile Cloud Merge/Camera & Playwright E2E (`CB-053`..`CB-070`)
- Implemented per-record cross-device cloud merge (`packages/storage/src/mergeState.ts` + `deletedRecordIds` tombstones + Mobile `GET /api/state` pull on launch/foreground/OAuth + `15s` debounced push + `429` notice), single reconciling energy equation (`displayBurnKcal = resting + effectiveLift + activity` + unified `estimatePlannedLiftBurnKcal`), honest `Progress` calibration (`Calibrating · Day N/7` + partial days counted in `loggedDays7`), date-expiring `Prepared Today` pins (`cookedToday: false` in starter packs), and `5s Undo` bottom toasts + 2-step `Confirm Reset`.
- Redesigned `Today` around one reconciling Hero card (`"How this is calculated"` sheet), a 1-line collapsible `Setup X/4` bar, deduplicated `320px`-faded quick-log chips, and one sticky **`+ Log`** button opening a full-height 4-tab Logging Sheet (`Search` · `Prepared` · `Photo / Scan` · `Quick kcal`), plus full-height 4-tab `⚙️ Settings` (`Goal · Foods · Hevy · Data` with JSON & `CB1:` Transfer Code portability).
- Deduplicated ~850 lines in `apps/mobile` against `@cutbulk/ai-vision` & `@cutbulk/habit-engine` (`6`-slot parity), added `expo-camera` UPC/EAN barcode scanning + `expo-image-picker` meal photo vision (`apps/mobile/src/mobileCameraAndTransfer.tsx`, `versionCode: 9`), added `66/66` Vitest unit/CUJ tests + `4/4` automated Playwright E2E specs (`apps/web/e2e/cuj.spec.ts` in CI), refreshed `FEATURES.md`, `docs/UX_AND_PRODUCT_SPEC.md`, and `docs/ONBOARDING_AND_CUJ_GUIDE.md`, deployed Cloud Run revision `cutbulk-hevy-00014-w65`, and built production Android App Bundle `8e6ccf31-f3c9-46e3-a03d-b45db57fa740` (`cutbulk-hevy-1.0.0-vc9.aab`).

### `2027-01-01` — Session 12: Onboarding Custom Bowls, Food-Prep & Label Uploads, Tapered-Bowl Vision & Daily Calorie Deficit/Excess Chart (`CB-046`, `CB-047`, `CB-071`, `CB-072`)
- Audited `CalorieTracker` read-only (`0` diff) and ported sanitized tapered-bowl non-linear volume geometry (`h^2`–`h^2.5`) + reference bowl/recipe photo grounding into `@cutbulk/ai-vision`, fixed `mergeCutBulkStates` to merge `utensils` across devices with `deletedRecordIds` tombstones, and extended `calculateReferenceServing` + `calculateGenericInventoryItemServing` for custom bowl `ml`/fill-ratio scaling.
- Shipped Onboarding Step 3 **`My Bowls & Containers`** presets (`300ml`, `450ml`, `750ml`, `700ml` + custom `ml`), `⚙️ Settings -> Foods -> Bowls & Containers` (`📷 Bowl Photo` `/api/estimate-bowl` + `5s Undo` delete), **`Import Food Prep (Photo or Recipe Text)`** (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`) with custom bowl yield linking, **`📷 Label Photo` OCR** directly inside `+ Log -> Quick kcal` & Pantry Foods across Web PWA and Native Mobile (`versionCode: 10`), and Draft Review `½ · ¾ · Full · 1.5×` bowl fill pills.
- Implemented `computeDailyCalorieBalanceSeries` (`7d` | `14d`) and rendered the **`Daily Calorie Balance` (Deficit / Excess)** diverging bar chart on `Progress` across Web PWA and Native Mobile comparing Food Logged Intake against Total Calories Burned (`Base BMR/NEAT + Synced Hevy Workout Burn + Extra Cardio`), verified by `68/68` Vitest tests (`11/11` suites), `5/5` Playwright browser E2E specs, `24/24` Next.js routes, `20/20` Expo Doctor checks, live Cloud Run revision `cutbulk-hevy-00016-hp9`, and EAS Android App Bundle `68234b27-b1a1-41a4-b361-bb8af55f511f` (`cutbulk-hevy-1.0.0-vc10.aab`).

### `2027-01-02` — Session 13: **`LeanLift: Cut & Bulk Coach`** Rebrand, 3-Lift Strength Retention, 14-Day Sample Preview, Macro Closer, Share/OpenGraph Cards & Marketing Kit (`CB-045`, `CB-073`..`CB-075`)
- Rebranded visible product identity to **`LeanLift: Cut & Bulk Coach`** (`LL` monogram + `LeanLift` title across Web PWA, Native Mobile `versionCode: 11`, PWA manifest, `/privacy`, `/terms`, `800×800` Workout Summary PNG renderer, `1200×630` dynamic `opengraph-image.tsx` social preview card, `store.config.json`, Google Play `en-US` listing, and `docs/MARKETING_KIT.md`) while keeping `com.cutbulkai.hevy` package IDs, `cb_*` collections, and `cutbulk_hevy_*` keys 100% intact.
- Shipped **`computeProgressStrengthRetention`** (`3-Lift Strength & Muscle Retention` card on `Progress` derived directly from `state.hevyWorkouts` + `exerciseHistoryById`), memory-only **`Preview 14-Day Sample Cut`** (`buildSample14DayPreviewState`) on Onboarding Step 1, **`"Close Remaining Macros"`** (`solveMacroGapFromPantry`) 1-tap suggestions inside `+ Log -> Search`, user-triggered **`800×800` Post-Workout Share Card** modal (`Download PNG` + `Attach to Hevy Workout`), and Web `<WebBarcodeCameraModal />` (`BarcodeDetector` camera scanner), verified by `68/68` Vitest tests, `6/6` Playwright browser E2E specs, Cloud Run revision `cutbulk-hevy-00017-ksp`, Android `vc11` AAB `40c22761-b2a3-4303-bd1c-25f2008f3769`, and iOS build `73d2846d-76e3-44d9-967d-4f80ac70d98d` (TestFlight submission `dee3e824-1aa2-4d29-b334-d0e9ea832e3b`).

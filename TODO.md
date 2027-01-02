# TODO.md — Atomic AI Agent Task Queue (`cutbulk-hevy`)

> **State Legend:** `[x]` Done · `[-]` In Progress · `[ ]` Pending · `[!]` Blocked
> **Agent Rule:** Claim tasks by marking `[-]`, run the listed verification gate, then mark `[x]` and update `PROGRESSION.md` + `HANDOVER.md` in the same commit.

---

## Phase 0: Deep Research, Brand Lock & AI-Native Harness
- [x] `CB-001` Audit official Hevy OpenAPI 3.0 (`developers.hevy.com/openapi.json`), OAuth 2.0 scopes/refresh, `Hevy-Signature` webhooks, rate limits, and Developer Terms (`docs/HEVY_API_CONTRACT.md`).
- [x] `CB-002` Audit `CalorieTracker` read-only and map sanitized `@cutbulk/*` port (`ARCHITECTURE.md`).
- [x] `CB-003` Author AI-native repository control plane (`AGENTS.md`, `README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `TODO.md`, `PROGRESSION.md`, `HANDOVER.md`, `docs/UX_AND_PRODUCT_SPEC.md`, `docs/IMPLEMENTATION_PLAN.md`).
- [x] `CB-004` Lock brand `CutBulk AI` and publish public GitHub repository `enigma30/cutbulk-hevy` on `main`.

---

## Phase 1: Monorepo Toolchain & Sanitized Nutrition/Storage Core
- [x] `CB-005` Scaffold root monorepo toolchain (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `.env.example`) and run `pnpm install`.
- [x] `CB-006` Implement `@cutbulk/shared` (`CUTBULK_NAMESPACE`, `NutrientProfile`, `kg`/`lbs` unit helpers, official Hevy OpenAPI Zod schemas, Phase/CutShield/Snapshot schemas) + `packages/shared/src/index.test.ts`.
- [x] `CB-007` Implement `@cutbulk/nutrition-engine` (`foodDatabase.ts` with 42 USDA items, `calculator.ts` with grill/air_fry & deterministic yield math, `starterPacks.ts` for `global_lifter`, `mediterranean_kitchen`, `plant_lifter`) + unit tests.
- [x] `CB-008` Implement deterministic `"Close My Macros"` pantry solver (`packages/nutrition-engine/src/macroSolver.ts` + tests).
- [x] `CB-009` Port sanitized `@cutbulk/habit-engine` and `@cutbulk/storage` (`cutbulk_hevy_*` keys + `stripPhotosForCloudSync`) + unit tests.
- [x] `CB-010` Run Phase 1 sanitization & test gate (`pnpm typecheck && pnpm test && pnpm lint:sanitize`).

---

## Phase 2: Deterministic `@cutbulk/phase-engine` (TDEE, Carb Shift, Cut Shield, Routine Diffs)
- [x] `CB-011` Implement gap-aware 7-day EWMA weight smoother & recomp waist-divergence metrics (`packages/phase-engine/src/ewmaWeight.ts` + tests).
- [x] `CB-012` Implement Katch-McArdle / Mifflin-St Jeor cold-start prior, Partial-Log Anomaly Guard, and rolling 14-day credibility-blended Adaptive TDEE (`src/adaptiveTdee.ts` + tests).
- [x] `CB-013` Implement Hevy workout muscle-demand classifier & exact zero-sum Iso-Weekly Lift-Day Carb/Calorie Allocator (`src/fuelAllocator.ts` + tests proving 7-day invariance).
- [x] `CB-014` Implement RPE-aware Epley e1RM, Set 1 -> Set $k$ fatigue drop-off ratio, `CutShieldDecision`, and `BulkGovernorDecision` (`src/strengthDiagnostics.ts` + tests).
- [x] `CB-015` Implement weekly muscle-volume auditor, Cut/Bulk Hevy Routine Converter (warmup + user `pinned_notes` preserving), and Cut Shield 1-set trimmer (`src/routineTransformer.ts` + tests).
- [x] `CB-016` Implement 36-hour Note-to-Nutrition diagnostic (`src/noteDiagnostics.ts`) and 30-day realistic Sample Athlete Demo dataset + 4 live scenario mutators (`src/sampleDemoDataset.ts` + tests).

---

## Phase 3: `@cutbulk/hevy-client` SDK (OAuth, HMAC Webhooks, Safe Upserts)
- [x] `CB-017` Implement Hevy OAuth 2.0 helper (`authorize` URL, code exchange, 5-min-buffer `refresh_token` rotation) in `packages/hevy-client/src/oauth.ts` + tests.
- [x] `CB-018` Implement `verifyHevyWebhookSignature` (`timingSafeEqual` HMAC-SHA256) in `packages/hevy-client/src/webhook.ts` + tests.
- [x] `CB-019` Implement typed `HevyApiClient` (`user/info`, paginated `workouts`/`routines`/`routine_folders`/`exercise_templates`, `exercise_history`) with `Bearer` + dev `api-key` support.
- [x] `CB-020` Implement safe non-destructive `upsertBodyWeightSafe(date, weightKg)` (`GET` -> `404 POST` or `200` merge all 16 measurement fields -> `PUT`) + raw binary `uploadWorkoutImageRaw` (`<3` media guard, `Content-Type: image/png`) + pitfall unit tests.
- [x] `CB-021` Bundle verified 76-movement static Hevy `ExerciseTemplate` catalog (`packages/hevy-client/src/curatedCatalog.ts` + `@cutbulk/hevy-client/catalog` browser/RN entrypoint).
- [x] `CB-022` Pass full `@cutbulk/hevy-client` Vitest (`12/12`) & typecheck gate.

---

## Phase 4: `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Architect
- [x] `CB-023` Implement sanitized meal photo analyzer, label OCR, and OpenFoodFacts barcode lookup (`CutBulkAI/0.1`) in `packages/ai-vision/src/mealVision.ts`.
- [x] `CB-024` Implement browser BYOK (Gemini + OpenAI) and `$0` `analyzeMealOfflineSmart` with expanded lifter food synonyms + generic-fixture unit tests.
- [x] `CB-025` Implement catalog-grounded Gemini Routine Split Architect + deterministic offline Split Compiler fallback (`packages/ai-vision/src/routineArchitect.ts`) enforcing 100% valid `exercise_template_id`s and session duration caps.
- [x] `CB-026` Pass `@cutbulk/ai-vision` Vitest (`3/3`) & sanitization gate.

---

## Phase 5: Next.js 15 App Router Backend, `cb_*` Firestore Store & Legal Compliance Pages
- [x] `CB-027` Scaffold `apps/web` (`next.config.ts` standalone, `cbFirestoreStore.ts` using `cb_*` + `60/day` write budget, `cbSession.ts`, `viralQuotaShield.ts`, `/api/health`, `/api/state`).
- [x] `CB-028` Implement `/api/hevy/oauth/start`, `/api/hevy/oauth/callback`, `/api/hevy/sync`, `/api/hevy/measurements`, and `/api/hevy/disconnect` (1-click full `cb_hevy_*` purge).
- [x] `CB-029` Implement `/api/hevy/routines/generate`, `/api/hevy/routines/apply` (with `is_pro` 4-routine cap guard + `cb_routine_snapshots` backup), and `/api/hevy/routines/restore`.
- [x] `CB-030` Implement `/api/hevy/webhook` (HMAC-first gate), `/api/analyze-meal`, `/api/parse-label`, and `/api/lookup-barcode` + unit & E2E tests.
- [x] `CB-031` Create Hevy OAuth review compliance pages `/privacy` (AI provider & retention disclosure per Terms Clause 5) and `/terms`.

---

## Phase 6: 4-Tab Athletic Telemetry PWA UI & 30-Day Interactive Sample Athlete Demo
- [x] `CB-032` Build Athletic Telemetry Dark/Light design system (`globals.css`), `manifest.webmanifest`, `sw.js`, iOS standalone meta, and top header (Phase Pill, Hevy OAuth CTA, 4-scenario Interactive Sample Athlete Demo Bar, `kg/lbs` switch, PWA Install Modal, official *Works with Hevy* badge).
- [x] `CB-033` Build Tab 1 `Phase Hub` (Today Net Fuel Ring with Lift-Day Carb Shift formula, Partial-Log TDEE Shield chip, Cut Shield / Bulk Governor Action Card, 30-Day SVG EWMA Weight vs. TDEE chart, Quick Weigh-In Sync, Synced Hevy Workout & Note-to-Nutrition feed).
- [x] `CB-034` Build Tab 2 `Routine AI` (Mode A Existing Routine Cut/Bulk Converter + Muscle Volume Heatmap; Mode B 4-Pill Split Architect + JSON Payload Inspector; Mode C Snapshot History & 1-Tap Undo).
- [x] `CB-035` Build Tab 3 `Fuel Log` (1-Tap Lifter Combos, `"Close My Macros"` Pantry Solver cards, AI Plate Vision / BYOK / `$0` Offline logger).
- [x] `CB-036` Build Tab 4 `Pantry & Sync` (3 Lifter Pantry Packs, OpenFoodFacts Barcode adder, Hevy OAuth + Dev Key sandbox, Opt-in Share Card toggle, Disconnect & Purge button).

---

## Phase 7: Opt-In `800x800` Workout Card, Mobile Polish & Full Build Gate
- [x] `CB-037` Implement zero-Chromium `800x800` PNG Workout Telemetry Card generator (`shareCardPng.ts` + `shareCardPng.test.ts`) & `/api/hevy/share-card` (`<3` media check, raw `image/png` upload, modal preview).
- [x] `CB-038` Verify responsive desktop + mobile thumb bottom-nav PWA and standalone E2E smoke test suite.
- [x] `CB-039` Full production build & sanitization verification (`pnpm lint:sanitize && pnpm typecheck && pnpm test && pnpm build:web`).

---

## Phase 8: Expo Mobile Companion, Isolated Cloud Run Deploy & OAuth Review Readiness
- [x] `CB-040` Build `apps/mobile` (`@cutbulk/mobile` Expo SDK 52 React Native Android/iOS companion verified via `bundle:android`), multi-stage `Dockerfile` (`node:22-alpine`), `.github/workflows/ci.yml`, and `scripts/deploy-cloudrun.sh`.
- [x] `CB-041` Deploy `cutbulk-hevy` live to Cloud Run Always-Free (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`), verify `/api/health`, `/`, `/privacy`, `/terms`, `/api/hevy/oauth/start`, and `/api/hevy/share-card` return HTTP `200`/`307`, and confirm `CalorieTracker` is 100% untouched.
- [ ] `CB-042` *(User Developer Portal Action — Ready Now)* Paste live Callback URL `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/oauth/callback` and Webhook URL `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/webhook` into `developers.hevy.com/apps` and submit OAuth review (`termsUrl` + `privacyUrl`) to lift the 10-user testing cap.

---

## Phase 9: Focused 1-CUJ Goal Journey UX (Active) & Future Iterations Backlog (Deferred)
- [x] `CB-043` Strip all preloaded sample/fake datasets from `apps/web` and `apps/mobile`, fix Android Edge-to-Edge status-bar safe-area insets, and streamline UI to minimal original geometric line glyphs (`CutBulkIcons.tsx`) + compact `Settings` drawer.
- [x] `CB-049` Unify `CutBulk AI` around a single time-bound Goal Journey CUJ (`packages/phase-engine/src/journeyCoach.ts` + `apps/web` + `apps/mobile` `versionCode: 5`): remove main-shell `Cut | Maintain | Bulk` switcher and standalone weight-logging tab (weight syncs automatically from Hevy `body_measurements` + Goal Onboarding baseline), add time-bound Goal Onboarding (*Cut / Lean Bulk / Maintain* over weeks/months), Daily Energy Ledger (`Base BMR + NEAT + Hevy Lift Burn + Extra Activity Burn`), Extra Cardio/Activity logger (`Run`, `Walk`, `Cycle`, `Swim`, `HIIT`, `Sports`), calibrated Kitchen Bowl & Custom Food estimators, earned Shoutout / constructive Motivation insights, and 48h muscle-freshness + calorie-adapted `Routine` recommendations (`56/56` tests passing).
- [x] `CB-050` Execute full `P0–P2` multi-platform CUJ hardening across `@cutbulk/phase-engine`, `@cutbulk/nutrition-engine`, `apps/web`, and `apps/mobile` (`versionCode: 6`, `58/58` tests passing): fix Web Kitchen Bowl multiplier (`unit: "utensil"`) & Shaker dry-scoop scaling, add Atwater `4/4/9` macro auto-fill/mismatch chips, support imperial `LBS` `Ft`/`In` height & unit-aware Coach copy, add non-Hevy `"Current Weight"` check-in (with `upsertBodyWeightSafe` sync & preserved `startWeightKg`), add Goal-Reached maintenance landing + 2-week plateau detection + crash-deficit guard + `‹ Today ›` date stepper, preserve Hevy `warmup`/`weight_kg`/`superset_id`/non-`[CutBulk AI]` `pinned_notes` + reuse routine folders + Free-tier `replaceRoutineId` picker, add Mobile `cutbulk://auth` Hevy OAuth deep-link + `KeyboardAvoidingView`, and fix `320×568` small-screen wrapping & `34×34` touch targets.
- [x] `CB-051` Complete `P0 + P1` 3-tab minimal UX (`Today` | `Plan` | `Progress` + `⚙️` Settings), add Generic Food Inventory Search API (`GET /api/food-search` combining USDA FoodData Central, OpenFoodFacts, and local USDA staples + `POST /api/lookup-barcode`), add Prepared Meal Builder (*"Meals We Prepare"* via `buildCalibratedRecipe` + 1-tap `"Prepared Today"` pins + free-form draft text edits & companion suggestions + starter pantry onboarding), and remove all v1 custom utensil/bowl UI across `apps/web` and `apps/mobile` (`versionCode: 7`, `62/62` tests passing).
- [x] `CB-052` Audit and ship complete Onboarding, First-Day Setup & CUJ guides (`docs/ONBOARDING_AND_CUJ_GUIDE.md` + Web PWA + Native Mobile `versionCode: 8`): replace single-form onboarding with a 3-step guided wizard (`1 · Goal` → `2 · Training` → `3 · Foods`) with OAuth draft persistence (`cutbulk_hevy_onboarding_draft_v1`) and preset-safe Hevy bodyweight import, add dismissible Day-1 `Getting Started · X/4` checklist (`setupChecklistDismissed`) and header `?` Quick Guide sheet, add Pantry live `/api/food-search` `+ Stock` + Web Label Photo OCR + inline Prepared-Meal ingredient steppers + Mobile `Describe` phrase drafter, add `Sync All N Lift Days` + local warmup/`weight_kg` preservation on `Plan`, and add inline weight check-in on `Progress`.
- [x] `CB-053`..`CB-057` *(Phase 0 — Correctness & Data Safety)* Implement per-record cross-device cloud merge (`packages/storage/src/mergeState.ts` + `deletedRecordIds` tombstones + Mobile `GET /api/state` pull on launch/foreground/OAuth + `15s` debounced push + `429` notice), single reconciling energy model (`displayBurnKcal = resting + effectiveLift + activity` + unified `estimatePlannedLiftBurnKcal`), honest `Progress` calibration (`Calibrating · Day N/7` until `>= 3` weigh-ins over `>= 7` days + partial meals counted in `loggedDays7`), date-expiring `Prepared Today` pins (`isRecipePreparedOnDate` + `cookedToday: false` in starter packs), and `5s Undo` bottom toasts on deletes + two-step `Confirm Reset` guard.
- [x] `CB-058`..`CB-065` *(Phases 1–3 — Today, Logging Sheet, Setup, Settings, Plan & Progress Redesign)* Ship reconciling Hero card + `"How this is calculated"` sheet + non-redundant Coach line, single sticky `+ Log` button opening a full-height 4-tab Logging Sheet (`Search` 2-line rows · `Prepared` labeled fields & disabled-state reason · `Photo / Scan` · `Quick kcal`), deduplicated `320px`-faded quick-log chips, 1-line collapsible `Setup X/4` bar (`hasUserStockedFoodOrMeal`), Activity sheet with `Cancel`, full-height sticky-header 4-tab Settings (`Goal · Foods · Hevy · Data` with JSON / `CB1:` Transfer Code export/import), plain-language `Plan` labels (`"Sends to Hevy as:"` + Rest Day targets), and `Progress` weekly rate vs. plan + compliance legend.
- [x] `CB-066`..`CB-070` *(Phases 4–6 — Mobile Parity, Camera, Automated E2E Suite & Spec Refresh)* Deduplicate Mobile AI/habit helpers directly against `@cutbulk/ai-vision` & `@cutbulk/habit-engine` + 6-slot parity, add Mobile `expo-camera` UPC/EAN barcode scanner + `expo-image-picker` meal photo vision + matte header gear (`apps/mobile/src/mobileCameraAndTransfer.tsx`, `versionCode: 9`), add `66/66` Vitest unit/CUJ tests (`cujEndToEnd.test.ts`) + `4/4` Playwright browser E2E specs (`apps/web/e2e/cuj.spec.ts` wired into `.github/workflows/ci.yml`) + `.maestro/cuj_onboarding_and_log.yaml`, and refresh `FEATURES.md`, `docs/UX_AND_PRODUCT_SPEC.md`, and `docs/ONBOARDING_AND_CUJ_GUIDE.md`.
- [x] `CB-046` Add dedicated barcode scanner & nutrition label OCR camera/photo upload directly into `+ Log -> Quick kcal` and `⚙️ Settings -> Foods -> Pantry Foods` across Web PWA and Native Mobile (`expo-camera` + `expo-image-picker` -> `/api/parse-label`).
- [x] `CB-047` Add calibrated Custom Bowl & Container sizes (`HouseholdUtensil` in `ml` / `cups` + `📷 Bowl Photo` volume estimator `/api/estimate-bowl` + tapered-bowl vision grounding ported & sanitized from `CalorieTracker`, Onboarding Step 3 presets, `½ · ¾ · Full · 1.5×` fill portioning, and cross-device `mergeCutBulkStates` utensil sync).
- [x] `CB-071` Add Food Preparation Upload & Recipe Auto-Fill (`POST /api/parse-prep` + `$0` `parseFoodPrepTextOffline` + `parseFoodPreparationWithGemini`) inside the Prepared Meal Builder across Web PWA and Native Mobile (`versionCode: 10`), with optional custom bowl yield linking.
- [x] `CB-072` Implement `Daily Calorie Balance (Deficit / Excess)` chart (`computeDailyCalorieBalanceSeries` `7d` / `14d` on `Progress` across Web PWA and Native Mobile) comparing Food Logged Intake vs. Total Calories Burned (`Base BMR/NEAT + Hevy Workout Burn + Extra Cardio`) with diverging deficit/excess bars, goal reference line, and tap-to-inspect day breakdown.
- [x] `CB-045` Surface user-triggered `800x800` Post-Workout Summary Card (`POST /api/hevy/share-card`) on `Today -> Activity` across Web PWA and Native Mobile (`Download PNG` + optional `Attach to Hevy Workout` when `<3` media items exist).
- [x] `CB-073` Rebrand visible display identity to **`LeanLift: Cut & Bulk Coach`** (`LL` mark, `LeanLift` title, updated PWA manifest, `1200x630` `opengraph-image.tsx` social preview card, `/privacy`, `/terms`, `store.config.json`, Google Play `en-US` store listing, and `docs/MARKETING_KIT.md`) while keeping `com.cutbulkai.hevy` package IDs, `cb_*` collections, and `cutbulk_hevy_*` storage keys 100% intact.
- [x] `CB-074` Add 3-Lift **`Strength & Muscle Retention`** card (`computeProgressStrengthRetention` derived directly from `state.hevyWorkouts` + `exerciseHistoryById`) on `Progress` and opt-in non-persisted **`Preview 14-Day Sample Cut`** mode (`buildSample14DayPreviewState`) on Onboarding Step 1 across Web PWA and Native Mobile (`versionCode: 11`).
- [x] `CB-075` Surface **`"Close Remaining Macros"`** (`solveMacroGapFromPantry`) 1-tap pantry suggestions inside `+ Log -> Search` across Web PWA and Native Mobile + `<WebBarcodeCameraModal />` (`BarcodeDetector` camera UPC/EAN scanner) on Web PWA.
- [ ] `CB-044` *(Future Iteration)* Re-introduce 36-hour workout note-to-nutrition electrolyte/sodium insight chips once 14+ days of real user logs exist.
- [ ] `CB-048` *(Future Iteration)* Add advanced BYOK API key drawer and multi-mesocycle deload scheduler.

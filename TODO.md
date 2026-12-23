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
- [x] `CB-005` *(deps: CB-004)* Scaffold root monorepo toolchain (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, `.env.example`) and run `pnpm install`.
- [x] `CB-006` *(deps: CB-005)* Implement `@cutbulk/shared` (`CUTBULK_NAMESPACE`, `NutrientProfile`, `kg`/`lbs` unit helpers, official Hevy OpenAPI Zod schemas, Phase/CutShield/Snapshot schemas) + `packages/shared/src/index.test.ts`.
- [x] `CB-007` *(deps: CB-006)* Implement `@cutbulk/nutrition-engine` (`foodDatabase.ts` with 42 USDA + IFCT items, `calculator.ts` with grill/air_fry & deterministic yield math, `starterPacks.ts` for `global_lifter`, `plant_lifter`, `indian_kitchen`) + unit tests.
- [x] `CB-008` *(deps: CB-007)* Implement deterministic `"Close My Macros"` pantry solver (`packages/nutrition-engine/src/macroSolver.ts` + `macroSolver.test.ts`).
- [x] `CB-009` *(deps: CB-006)* Port sanitized `@cutbulk/habit-engine` and `@cutbulk/storage` (`cutbulk_hevy_*` keys only) + unit tests.
- [x] `CB-010` *(deps: CB-007, CB-008, CB-009)* Run Phase 1 sanitization & test gate (`pnpm typecheck && pnpm test` + zero-match personal-string `grep -RniE` check).

---

## Phase 2: Deterministic `@cutbulk/phase-engine` (TDEE, Carb Shift, Cut Shield, Routine Diffs)
- [-] `CB-011` *(deps: CB-006)* Implement gap-aware 7-day EWMA weight smoother & recomp waist-divergence metrics (`packages/phase-engine/src/ewmaWeight.ts` + tests).
- [-] `CB-012` *(deps: CB-011)* Implement Katch-McArdle / Mifflin-St Jeor cold-start prior, Partial-Log Anomaly Guard, and rolling 14-day credibility-blended Adaptive TDEE (`src/adaptiveTdee.ts` + tests).
- [-] `CB-013` *(deps: CB-012)* Implement Hevy workout muscle-demand classifier & exact zero-sum Iso-Weekly Lift-Day Carb/Calorie Allocator (`src/fuelAllocator.ts` + tests proving 7-day invariance).
- [-] `CB-014` *(deps: CB-011)* Implement RPE-aware Epley e1RM, Set 1 -> Set $k$ fatigue drop-off ratio, `CutShieldDecision`, and `BulkGovernorDecision` (`src/strengthDiagnostics.ts` + tests).
- [-] `CB-015` *(deps: CB-014)* Implement weekly muscle-volume auditor, Cut/Bulk Hevy Routine Converter (warmup + user `pinned_notes` preserving), and Cut Shield 1-set trimmer (`src/routineTransformer.ts` + tests).
- [-] `CB-016` *(deps: CB-013, CB-015)* Implement 36-hour Note-to-Nutrition diagnostic (`src/noteDiagnostics.ts`) and 30-day realistic Judge Demo dataset + 3 live scenario mutators (`src/judgeDemoDataset.ts` + tests).

---

## Phase 3: `@cutbulk/hevy-client` SDK (OAuth, HMAC Webhooks, Safe Upserts)
- [-] `CB-017` *(deps: CB-006)* Implement Hevy OAuth 2.0 helper (`authorize` URL, code exchange, 5-min-buffer `refresh_token` rotation) in `packages/hevy-client/src/oauth.ts` + tests.
- [-] `CB-018` *(deps: CB-006)* Implement `verifyHevyWebhookSignature` (`timingSafeEqual` HMAC-SHA256) in `packages/hevy-client/src/webhook.ts` + tests.
- [-] `CB-019` *(deps: CB-017)* Implement typed `HevyApiClient` (`user/info`, paginated `workouts`/`routines`/`routine_folders`/`exercise_templates`, `exercise_history`) with `Bearer` + dev `api-key` support.
- [-] `CB-020` *(deps: CB-019)* Implement safe non-destructive `upsertBodyWeightSafe(date, weightKg)` (`GET` -> `404 POST` or `200` merge all 16 measurement fields -> `PUT`) + raw binary `uploadWorkoutImageRaw` (`<3` media guard, `Content-Type: image/png`) + pitfall unit tests.
- [-] `CB-021` *(deps: CB-006)* Bundle verified 65+ movement static Hevy `ExerciseTemplate` catalog (`packages/hevy-client/src/curatedCatalog.ts`) for instant offline/Demo split compilation.
- [-] `CB-022` *(deps: CB-020, CB-021)* Pass full `@cutbulk/hevy-client` Vitest & typecheck gate.

---

## Phase 4: `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Architect
- [ ] `CB-023` *(deps: CB-007, CB-009)* Port sanitized meal photo analyzer, label OCR, and OpenFoodFacts barcode lookup (`CutBulkAI/0.1`) into `packages/ai-vision/src/mealVision.ts`.
- [ ] `CB-024` *(deps: CB-023)* Port browser BYOK (Gemini + OpenAI) and `$0` `analyzeMealOfflineSmart` with expanded lifter food synonyms (`whey`, `scoop`, `chicken`, `tofu`, `greek yogurt`, `oats`, `egg whites`) + generic-fixture unit tests.
- [ ] `CB-025` *(deps: CB-015, CB-021)* Implement catalog-grounded Gemini Routine Split Architect + deterministic offline Split Compiler fallback (`packages/ai-vision/src/routineArchitect.ts`) enforcing 100% valid `exercise_template_id`s and session duration caps.
- [ ] `CB-026` *(deps: CB-024, CB-025)* Pass `@cutbulk/ai-vision` Vitest & sanitization gate.

---

## Phase 5: Next.js 15 App Router Backend, `cb_*` Firestore Store & Legal Compliance Pages
- [ ] `CB-027` *(deps: CB-010)* Scaffold `apps/web` (`next.config.ts` standalone, `package.json`, `cbFirestoreStore.ts` using `cb_*` / `.cutbulk-data`, `cbSession.ts`, `geminiQuota.ts`, `/api/health`, `/api/state`).
- [ ] `CB-028` *(deps: CB-022, CB-027)* Implement `/api/hevy/oauth/start`, `/api/hevy/oauth/callback`, `/api/hevy/sync`, `/api/hevy/measurements`, and `/api/hevy/disconnect` (1-click full `cb_hevy_*` purge).
- [ ] `CB-029` *(deps: CB-015, CB-025, CB-028)* Implement `/api/hevy/routines/generate`, `/api/hevy/routines/apply` (with `is_pro` 4-routine cap guard + `cb_routine_snapshots` backup), and `/api/hevy/routines/restore`.
- [ ] `CB-030` *(deps: CB-016, CB-018, CB-028)* Implement `/api/hevy/webhook`, `/api/analyze-meal`, `/api/parse-label`, and `/api/lookup-barcode` + route unit tests.
- [ ] `CB-031` *(deps: CB-027)* Create Hevy OAuth review compliance pages `/privacy` (AI provider & retention disclosure per Terms Clause 5) and `/terms`.

---

## Phase 6: 4-Tab Athletic Telemetry UI & 30-Day Interactive Judge Demo
- [ ] `CB-032` *(deps: CB-027)* Build Athletic Telemetry Dark/Light design system (`globals.css`), `TopTelemetryHeader` (Phase Pill, Hevy OAuth CTA, 3-button Interactive Judge Demo Bar, `kg/lbs` switch, official *Works with Hevy* badge).
- [ ] `CB-033` *(deps: CB-016, CB-032)* Build Tab 1 `PhaseHubTab` (Today Net Fuel Ring with Lift-Day Carb Shift formula, Cut Shield / Bulk Governor Action Card, 30-Day SVG EWMA Weight vs. TDEE chart, Quick Weigh-In Sync, Synced Hevy Workout & Note-to-Nutrition feed).
- [ ] `CB-034` *(deps: CB-029, CB-032)* Build Tab 2 `RoutineAiTab` (Mode A Existing Routine Cut/Bulk Converter + Muscle Volume Heatmap; Mode B 4-Pill Split Architect + JSON Payload Inspector; Mode C Snapshot History & 1-Tap Undo).
- [ ] `CB-035` *(deps: CB-008, CB-030, CB-032)* Build Tab 3 `FuelLogTab` (1-Tap Lifter Combos, `"Close My Macros"` Pantry Solver cards, AI Plate Vision / Label OCR / BYOK / `$0` Offline logger).
- [ ] `CB-036` *(deps: CB-028, CB-031, CB-032)* Build Tab 4 `PantryAndSyncTab` (3 Lifter Pantry Packs, Custom Recipes/Brands/Shakers, Hevy OAuth + Dev Key sandbox, Webhook Simulator, Opt-in Share Card toggle, Disconnect & Purge button).

---

## Phase 7: Opt-In `800x800` Workout Card, Mobile Polish & Full Build Gate
- [ ] `CB-037` *(deps: CB-020, CB-033)* Implement zero-Chromium `800x800` PNG Workout Telemetry Card generator & `/api/hevy/share-card` (`<3` media check, raw `image/png` upload, modal preview).
- [ ] `CB-038` *(deps: CB-033, CB-034, CB-035, CB-036, CB-037)* Responsive desktop (`1440px`) + mobile (`390px`) polish, a11y contrast/focus check, and end-to-end Judge Demo walkthrough test.
- [ ] `CB-039` *(deps: CB-038)* Full production build & sanitization verification (`pnpm typecheck && pnpm test && pnpm build:web`).

---

## Phase 8: Isolated Cloud Run Deploy, OAuth Cap-Lift Request & Submission Assets
- [ ] `CB-040` *(deps: CB-039)* Scaffold `apps/mobile` (`@cutbulk/mobile` Expo SDK 52 React Native companion sharing `@cutbulk/*` packages + Android APK build helper), multi-stage `Dockerfile` (`node:22-alpine`), `.github/workflows/ci.yml`, and `scripts/deploy-cloudrun.sh` (`--max-instances=2 --cpu-throttling --timeout=25`, auto-loading external `/Users/Javeshg/Documents/Antigravity/secrets/cutbulk-hevy/cutbulk-hevy.env`).
- [ ] `CB-041` *(deps: CB-040)* Deploy `cutbulk-hevy` to Cloud Run Always-Free, verify `/api/health`, `/`, `/privacy`, `/terms` return HTTP `200`, and confirm `calorie-tracker` + `ct_*` are completely untouched.
- [ ] `CB-042` *(deps: CB-041)* Configure Hevy OAuth App #1 redirect/webhook URLs on `developers.hevy.com/apps`, submit OAuth review (`isInLabs: true`) to lift 10-user cap, verify live Hevy OAuth + webhook E2E, and capture 3 crisp hackathon screenshots.

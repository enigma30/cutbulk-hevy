# Detailed Phased Implementation Plan — CutBulk AI (`cutbulk-hevy`)

> **Execution Scope:** Phased full-stack engineering blueprint across 8 phases (`CB-001` .. `CB-042`).
> **Task Mapping:** Every phase below maps 1:1 to atomic `CB-XXX` items in [`TODO.md`](../TODO.md).

---

## Phase 0 — Deep Research, UX Design & AI-Native Harness *(COMPLETED Dec 22)*
- Official Hevy OpenAPI 3.0 & Developer Portal bundle audited (`docs/HEVY_API_CONTRACT.md`).
- Evidence-based Cut/Bulk volume, Expenditure-V3 adaptive TDEE, and partial-log guard specified (`ARCHITECTURE.md`, `FEATURES.md`).
- Read-only `CalorieTracker` audit completed with strict sanitization map.
- AI-native control plane (`AGENTS.md`, `README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `TODO.md`, `PROGRESSION.md`, `HANDOVER.md`, `docs/*`) committed and pushed to `enigma30/cutbulk-hevy`.

---

## Phase 1 — Monorepo Toolchain & Sanitized Foundation (`@cutbulk/shared`, `@cutbulk/nutrition-engine`, `@cutbulk/habit-engine`, `@cutbulk/storage`)
**Tasks:** `CB-005` .. `CB-010` · **Target:** Day 1 (Dec 22–23)

### Exact Files to Create
1. **Root Config:**
   - `package.json` (`name: "cutbulk-hevy"`, `packageManager: "pnpm@12.21.0"`, scripts: `dev:web`, `build:web`, `test`, `typecheck`, `lint:sanitize`)
   - `pnpm-workspace.yaml` (`packages/*`, `apps/*`)
   - `tsconfig.base.json` (`ES2022`, `Bundler`, `strict: true`)
   - `vitest.config.ts` (`packages/**/*.test.ts`, `apps/**/*.test.ts`)
   - `.env.example` (`HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, `HEVY_REDIRECT_URI`, `GEMINI_API_KEY`, `GEMINI_VISION_MODEL=gemini-2.5-flash`, `AUTH_SESSION_SECRET`, `CB_COLLECTION_PREFIX=cb`)
2. **`packages/shared/` (`@cutbulk/shared`):**
   - `src/namespace.ts`: `CUTBULK_NAMESPACE` (`cb_*` collections, `.cutbulk-data`, `cutbulk_hevy_*` storage keys, `cb_session`).
   - `src/nutrients.ts`: `NutrientProfileSchema`, `ZERO_NUTRIENTS`, `addNutrients`, `scaleNutrients`, `round2`, `toLocalDateKey`, `kgToLbs`, `lbsToKg`, `formatWeight`.
   - `src/hevyTypes.ts`: Official Zod schemas matching `docs/HEVY_API_CONTRACT.md` (`HevyMuscleGroupSchema`, `HevyEquipmentCategorySchema`, `HevySetTypeSchema`, `HevyUserInfoSchema`, `HevyBodyMeasurementSchema`, `HevyPutBodyMeasurementSchema`, `HevyRoutineSchema`, `HevyPostRoutineBodySchema`, `HevyPutRoutineBodySchema`, `HevyWorkoutSchema`, `HevyExerciseTemplateSchema`, `HevyExerciseHistoryEntrySchema`, `HevyWebhookEventSchema`).
   - `src/phaseTypes.ts`: `PhaseConfigSchema`, `ScaleEntrySchema`, `DailyLogCompletenessSchema`, `DailyFuelTargetSchema`, `CutShieldAlertSchema`, `RoutineDiffSchema`, `RoutineSnapshotRecordSchema`, `CutBulkAppStateSchema`.
   - `src/index.ts` & `src/index.test.ts`.
3. **`packages/nutrition-engine/` (`@cutbulk/nutrition-engine`):**
   - `src/foodDatabase.ts`: 42 scientific USDA FDC items covering American, Mediterranean/Israeli, and Plant-Based athlete staples (chicken breast, sirloin steak, ground turkey, salmon, tuna, whey isolate, 0% Greek yogurt, labneh/feta, hummus, tahini, chickpeas, lentils, whole-wheat pita, quinoa, extra-firm tofu, tempeh, rolled oats, jasmine rice, brown rice, sweet potato, whole-wheat pasta, sourdough, banana, mixed berries, peanut butter, olive oil, avocado).
   - `src/calculator.ts`: Deterministic cooking retention/yield math (`grill` & `air_fry` added), recipe/brand serving hydration, daily aggregation.
   - `src/starterPacks.ts`: Clean, zero-personal-data `getPantryPackBundle("global_lifter" | "mediterranean_kitchen" | "plant_lifter")` + Quick Meal Staples.
   - `src/macroSolver.ts`: Deterministic `"Close My Macros"` 1–2 item pantry solver (`solveMacroGapFromPantry`).
   - `src/calculator.test.ts` & `src/macroSolver.test.ts`.
4. **`packages/habit-engine/` & `packages/storage/`:**
   - Sanitized port of EMA portion priors & browser `localStorage` adapter scoped exclusively to `CUTBULK_NAMESPACE`.

**Phase 1 Verification Gate:**
- `pnpm install && pnpm typecheck && pnpm test`
- `grep -RniE 'mitali|javesh|calorie_tracker|calorie-tracker|ct_users|ct_households|ct_usage' packages` returns `0` matches.

---

## Phase 2 — Deterministic `@cutbulk/phase-engine` (EWMA Scale, Adaptive TDEE, Carb Shift, Cut Shield & Routine Diffs)
**Tasks:** `CB-011` .. `CB-016` · **Target:** Day 2 (Dec 23)

### Exact Files to Create (`packages/phase-engine/`)
1. `src/ewmaWeight.ts`:
   - `computeEwmaWeightSeries(entries: ScaleEntry[])` -> smoothed daily trend, 7-day & 14-day rate (`kg/wk`, `%BW/wk`), recomp waist-divergence indicator.
2. `src/adaptiveTdee.ts`:
   - `computePriorTdee(profile, latestMeasurement, liftDaysPerWeek)` (Katch-McArdle when LBM/BF% present, else Mifflin-St Jeor).
   - `detectPartialLogDays(dailyIntake, currentTdee)` -> flags `< max(1000, 0.52 * currentTdee)` unless confirmed complete.
   - `computeAdaptiveTdee(params)` -> credibility-weighted 14-day energy balance ($\pm 250\text{ kcal/wk}$ clamp).
3. `src/fuelAllocator.ts`:
   - `classifyHevyWorkoutDemand(workout, templatesById)` -> `{ tier: "high_glycogen" | "standard_compound" | "accessory", multiplier: 1.25 | 1.0 | 0.6, primaryMuscles, tonnageKg }`.
   - `computeDailyFuelTarget(params)` -> exact zero-sum iso-weekly lift-day vs. rest-day calories & LBM-scaled macros (`proteinG`, `carbsG`, `fatG`, `fiberG`).
4. `src/strengthDiagnostics.ts`:
   - `computeSessionE1rmAndDropOff(historyEntries)` -> filters `set_type in ["normal", "failure"]`, computes RPE-aware Epley e1RM & Set 1 -> Set $k$ drop-off ratio $D$.
   - `evaluatePhaseHealth(params)` -> emits `CutShieldDecision` (Cut strength dip + fast loss -> routine trim + Safe Deficit Ceiling bump) or `BulkGovernorDecision` (Bulk surplus + low fatigue -> `+1` set unlock or `-150 kcal` fat-spillover trim).
5. `src/routineTransformer.ts`:
   - `auditWeeklyMuscleVolume(routines, templatesById)` -> sets/muscle/week vs. Cut MEV / Bulk MAV landmarks.
   - `convertRoutinesForPhase(routines, targetPhase, priorityMuscles, templatesById)` -> non-destructive routine payloads + structured `RoutineExerciseDiff[]` (preserving warmup sets & user `pinned_notes`, updating `[CutBulk AI · ...]` pinned note).
   - `applyCutShieldTrimToRoutine(routine, compoundDiagnostics)` -> trims 1 fatiguing final working set (never `< 2` working sets).
6. `src/noteDiagnostics.ts`:
   - `analyzeWorkoutNotesAgainst36hNutrients(workout, recentMeals, targets)` -> flags low 36h carbs, sodium, potassium, iron, or energy availability when notes mention flatness/cramps/dizziness.
7. `src/sampleDemoDataset.ts`:
   - Deterministic 30-day realistic lifter dataset (`Alex · 8-Wk Cut · Week 4`) + 4 pure state transition scenarios for the Sample Athlete Demo bar!
8. Comprehensive Vitest suites (`*.test.ts`) covering every mathematical invariant.

---

## Phase 3 — `@cutbulk/hevy-client` SDK, OAuth 2.0, HMAC Webhooks & Safe Sync Routes
**Tasks:** `CB-017` .. `CB-022` · **Target:** Day 3 (Dec 24)

### Exact Files to Create
1. **`packages/hevy-client/`:**
   - `src/oauth.ts`: Authorize URL builder, token exchange, proactive 5-min-buffer `refresh_token` rotator.
   - `src/webhook.ts`: `verifyHevyWebhookSignature` (`timingSafeEqual` HMAC-SHA256).
   - `src/client.ts`: Typed `HevyApiClient` supporting `{ accessToken }` or `{ apiKey }` with:
     - `getUserInfo()`
     - `listWorkouts()`, `getWorkout(id)`, `uploadWorkoutImageRaw(workoutId, pngBytes, contentType)` (raw binary guard + `<3` media pre-check!)
     - `listRoutines()` (auto-paginating `pageSize=10`), `createRoutine()`, `updateRoutine()`, `listRoutineFolders()`, `createRoutineFolder()`
     - `listExerciseTemplates()` (auto-paginating `pageSize=100`)
     - `getExerciseHistory(templateId, startDate?)`
     - `listBodyMeasurements()` (`pageSize=10`), `upsertBodyWeightSafe(dateKey, weightKg)` (**GET-merge-PUT / 404-POST guard!**)
   - `src/curatedCatalog.ts`: Bundled verified dictionary of 76 core Hevy `ExerciseTemplate` entries (so Sample Demo Mode & offline split compilation have real movement metadata & muscle mappings instantaneously).
   - `src/client.test.ts` (mocked `fetch` verifying all 6 Hevy API pitfalls: `409`/null-overwrite merge, `403` routine cap error typing, raw binary `image/png` header, `pageSize<=10`, `pinned_notes`, token refresh on `401`).

---

## Phase 4 — `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Split Architect
**Tasks:** `CB-023` .. `CB-026` · **Target:** Day 4 (Dec 25)

### Exact Files to Create (`packages/ai-vision/`)
1. `src/mealVision.ts`: Sanitized Gemini 2.5 Flash meal analyzer + nutrition label OCR + OpenFoodFacts barcode lookup (`User-Agent: CutBulkAI/0.1`).
2. `src/offlineAndByok.ts`: Browser BYOK Gemini/OpenAI + zero-network `analyzeMealOfflineSmart` with expanded lifter food synonyms (`whey`, `scoop`, `chicken`, `tofu`, `greek yogurt`, `oats`, `egg whites`, `rice`, `dal`).
3. `src/routineArchitect.ts`:
   - `generatePhaseRoutineSplit(config, verifiedCatalog, geminiApiKey?)`:
     - Prompts Gemini 2.5 Flash with candidate `id -> title/muscle/equipment` list and strict JSON output schema.
     - Validates every returned `exercise_template_id` against `verifiedCatalog`, clamps sets/reps/rest to phase rules (`Cut` vs. `Lean Bulk` vs. `Recomp`) and `sessionCapMinutes`.
     - Falls back seamlessly to deterministic `compileDeterministicSplit(config, verifiedCatalog)` when offline or without API key!
4. Unit tests (`src/mealVision.test.ts`, `src/routineArchitect.test.ts`) using strictly generic fixtures (`athlete@example.com`).

---

## Phase 5 — Next.js 15 App Router Backend, `cb_*` Persistence & Compliance Routes
**Tasks:** `CB-027` .. `CB-031` · **Target:** Day 4–5 (Dec 25–26)

### Exact Files to Create (`apps/web/`)
1. `next.config.ts` (`output: "standalone"`, `outputFileTracingRoot`, `transpilePackages`), `package.json`, `tsconfig.json`.
2. `src/lib/cbFirestoreStore.ts` (Cloud Run ADC Firestore REST + `.cutbulk-data` local JSON fallback, strictly `cb_*` collections), `src/lib/cbSession.ts` (`cb_session` HMAC cookie), `src/lib/geminiQuota.ts`.
3. **API Routes (`src/app/api/`):**
   - `/api/health/route.ts`
   - `/api/state/route.ts` (`GET`/`POST` `cb_users` & `cb_kitchens`)
   - `/api/hevy/oauth/start/route.ts` & `/api/hevy/oauth/callback/route.ts`
   - `/api/hevy/sync/route.ts` (bootstraps `userInfo`, `workouts`, `routines`, `body_measurements`, compound `exercise_history`)
   - `/api/hevy/measurements/route.ts` (safe bidirectional weight upsert)
   - `/api/hevy/routines/generate/route.ts`, `/api/hevy/routines/apply/route.ts` (Free 4-routine guard + `cb_routine_snapshots` backup), `/api/hevy/routines/restore/route.ts`
   - `/api/hevy/webhook/route.ts` (`Hevy-Signature` HMAC check + workout demand + Cut Shield evaluation + optional `800x800` card)
   - `/api/hevy/share-card/route.ts` (pure SVG -> `800x800` PNG renderer + optional upload to `POST /v1/workouts/{id}/images`)
   - `/api/hevy/disconnect/route.ts` (`DELETE` — immediate purge of `cb_hevy_tokens`, `cb_hevy_webhooks`, `cb_routine_snapshots` per Hevy Developer Terms Clause 7/9)
   - `/api/analyze-meal/route.ts`, `/api/parse-label/route.ts`, `/api/lookup-barcode/route.ts`
4. **Public OAuth Review Compliance Pages:**
   - `src/app/privacy/page.tsx` (explicit AI provider & retention disclosure per Hevy Terms Clause 5 + 1-click deletion details)
   - `src/app/terms/page.tsx`

---

## Phase 6 — 4-Tab Athletic Telemetry Web UI & 30-Day Sample Athlete Demo Mode
**Tasks:** `CB-032` .. `CB-036` · **Target:** Day 5–6 (Dec 26–27)

### Exact UI Modules (`apps/web/src/components/`)
1. `src/app/globals.css`: High-contrast Athletic Telemetry Dark/Light design tokens (`#0B0F17` slate, `#3B82F6` Hevy cobalt, `#10B981` Cut Shield emerald, `#F59E0B` warning amber, `#F97316` Bulk coral, tabular numerals, responsive desktop bento + mobile bottom tab bar).
2. `TopTelemetryHeader.tsx`: Active Phase Pill + `Connect with Hevy (OAuth)` + **Interactive Sample Athlete Demo Bar** (`1. Baseline Cut Wk 4`, `2. Simulate Heavy Leg Webhook`, `3. Trigger Cut Shield Alert`, `4. Lean Bulk (+1 Set Unlock)`) + `kg/lbs` toggle + official *Works with Hevy* badge.
3. `PhaseHubTab.tsx`:
   - Coupled Dual Hero: **Today Net Fuel Ring** (Base + Hevy Lift-Day Carb Shift breakdown + Partial-Log guard chip) + **Cut Shield / Bulk Governor Status & 1-Tap Action Card**.
   - **30-Day EWMA Scale Trend vs. Adaptive TDEE SVG Chart** + inline `Log Weight & Sync to Hevy` input.
   - **Recent Hevy Workouts Feed** with session tonnage, glycogen tier badge, 36h Note-to-Nutrition alert callout, and `Preview 800x800 Hevy Card` button.
4. `RoutineAiTab.tsx`:
   - **Mode A (`Convert My Hevy Routines`):** Muscle-volume heatmap vs. Cut MEV / Bulk MAV bands, Before -> After exercise/set/rep diff cards, Free-account 4-routine cap indicator, and 1-tap sync.
   - **Mode B (`Build New Cut/Bulk Split`):** 4-pill configurator (Phase, Days/Wk, Duration Cap, Priority Muscles) + free-text preferences -> live Routine Diff & Hevy API JSON payload preview -> 1-tap sync.
   - **Mode C (`Snapshots & 1-Tap Undo`):** Audit history with instant `Restore in Hevy`.
5. `FuelLogTab.tsx`: 1-Tap Lifter Combos, `"Close My Macros"` instant pantry pairings, quick gram/scoop logger, and AI Plate Vision / Label OCR / BYOK / \$0 Offline modal.
6. `PantryAndSyncTab.tsx`: Food Pack switcher (`American & Global Gym Staples`, `Mediterranean & Israeli Kitchen`, `Plant-Based Global Staples`), custom dishes/foods Add/Edit/Delete, Hevy OAuth + Dev API Key panel, Opt-in Share Card toggle (off by default), AI Provider Disclosure, and `Disconnect & Delete Synced Data`.

---

## Phase 7 — Opt-In `800x800` Workout Card Renderer, Responsive QA & E2E Polish
**Tasks:** `CB-037` .. `CB-039` · **Target:** Day 7 (Dec 28)
- Crisp `800x800` PNG workout recovery & strength-retention card renderer (zero heavy native Chromium dependency so Cloud Run `node:22-alpine` stays `<180 MB` and cold-starts in `<800 ms`!).
- Desktop (`1440px`) + Mobile (`390px`) UX verification, accessibility contrast & keyboard navigation check, and zero console errors.

---

## Phase 8 — Isolated Cloud Run Deployment & Hevy OAuth Production Verification
**Tasks:** `CB-040` .. `CB-042` · **Target:** Day 8 (Dec 29–30)
- `Dockerfile` + `scripts/deploy-cloudrun.sh` targeting GCP project `gen-lang-client-0724125144` (`mitali.agarwal30@gmail.com`), Cloud Run service **`cutbulk-hevy`**, Artifact Registry repo **`cutbulk-hevy`** (pruned to latest 2 images).
- Configure Hevy OAuth credentials on `developers.hevy.com/apps` with live `https://cutbulk-hevy-...run.app/api/hevy/oauth/callback`, webhook `.../api/hevy/webhook`, `/terms`, `/privacy`, and submit OAuth review to lift the 10-user testing cap.

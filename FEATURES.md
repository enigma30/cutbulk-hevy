# FEATURES.md — LeanLift: Cut & Bulk Coach Feature Specification & Acceptance Criteria

> **Status Legend:** `[PLANNED]` · `[IN_PROGRESS]` · `[VERIFIED]`
> Every feature lists its physiological/API rules and deterministic acceptance criteria.

---

## Feature Matrix Overview

| ID | Tier | Feature | Status | Primary Package / Route | Hevy Scopes / Endpoints |
|---|---|---|---|---|---|
| `F-01` | **P0** | Hevy OAuth 2.0, Auto-Refresh, Unit/Pro Sync & Draft-Safe Redirects | `[VERIFIED]` | `@cutbulk/hevy-client`, `/api/hevy/oauth/*` | `read-profile`, `GET /v1/user/info`, `hevy.com/oauth/*` |
| `F-02` | **P0** | 7-Day EWMA Scale Trend & Non-Destructive Measurement Sync | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/measurements` | `read/modify-body-measurement`, `GET/POST/PUT /v1/body_measurements` |
| `F-03` | **P0** | Reconciling Daily Energy Ledger, Adaptive TDEE & Partial-Log Guard | `[VERIFIED]` | `@cutbulk/phase-engine` | `body_measurements` + `workouts` + `mealLogs` |
| `F-04` | **P0** | Planned Lift Pre-Credit & Webhook Lift-Day Fuel Calibration | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/webhook` | `read-workout`, `GET /v1/workouts/{id}`, Webhook |
| `F-05` | **P0** | Weekly Routine Plan (`Mon–Sun`) & Non-Destructive Hevy Routine Sync | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/routines/apply` | `read/modify-routine`, `GET/POST/PUT /v1/routines`, `POST /v1/routine_folders` |
| `F-06` | **P0** | Catalog-Grounded Custom & Split Routine Builder (`0` Hallucinated IDs) | `[VERIFIED]` | `@cutbulk/ai-vision`, `/api/hevy/routines/generate` | `read-exercise`, `GET /v1/exercise_templates` |
| `F-07` | **P0** | Compound Strength & Muscle Retention Card + `cb_routine_snapshots` Undo | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/routines/restore` | `computeProgressStrengthRetention` (`hevyWorkouts` + `exercise_history`) |
| `F-08` | **P0** | Live Generic Food Inventory API & `"Close Remaining Macros"` Solver | `[VERIFIED]` | `@cutbulk/ai-vision`, `@cutbulk/nutrition-engine`, `/api/food-search` | Local 42 USDA items + USDA FDC + OpenFoodFacts + `solveMacroGapFromPantry` |
| `F-09` | **P0** | Prepared Meals (*"Meals We Prepare"*), Photo/Recipe Upload & Custom Bowls | `[VERIFIED]` | `@cutbulk/nutrition-engine`, `@cutbulk/ai-vision`, `/api/parse-prep`, `/api/estimate-bowl` | Batch ingredient extraction + custom `ml`/cup bowls + date-expiring pins |
| `F-10` | **P0** | Multimodal Plate Photo, Barcode Camera, Label OCR & `$0` Smart Parser | `[VERIFIED]` | `@cutbulk/ai-vision`, `/api/analyze-meal`, `/api/lookup-barcode`, `/api/parse-label` | Tapered-bowl geometry + reference bowl/recipe grounding + Zero LLM math |
| `F-11` | **P0** | Per-Record Cross-Device Cloud Merge, 5s Undo & Transfer Code Backup | `[VERIFIED]` | `@cutbulk/storage`, `/api/state` | `cb_users` + `mergeCutBulkStates` (`utensils`, `recipes`, `mealLogs`) + `deletedRecordIds` |
| `F-12` | **P0** | Daily Calorie Deficit/Excess Chart, Honest Calibration & Dynamic Adjustments | `[VERIFIED]` | `@cutbulk/phase-engine` | `computeDailyCalorieBalanceSeries` (`7d`/`14d`) + `computeJourneyProgressView` |
| `F-13` | **P0** | 3-Platform Delivery (PWA + Expo iOS/Android `API 36`) & 5-Layer Cost Shield | `[VERIFIED]` | `apps/web`, `apps/mobile`, `viralQuotaShield.ts` | Auth-gated AI, `60/day` write cap, `--max-instances=2` |
| `F-14` | **P0** | Post-Workout `800x800` Summary Share Card, `1200x630` OpenGraph & Sample Preview | `[VERIFIED]` | `/api/hevy/share-card`, `opengraph-image.tsx`, `buildSample14DayPreviewState` | Raw `image/png` `<3` media guard + non-persisted 14-day preview + 1-click purge |

---

## Core Feature Rules & Deterministic Invariants

1. **Single Reconciling Energy Equation (`F-03`, `F-04`):**
   - `displayBurnKcal = restingDailyBurnKcal + effectiveLiftBurnKcal + extraActivityBurnKcal`, where `effectiveLiftBurnKcal` equals synced net Hevy lifting burn (`analyzeHevyWorkoutEnergy`) once logged, or `estimatePlannedLiftBurnKcal` on scheduled lift mornings beforehand.
   - `recommendedIntakeKcal = max(muscleSparingFloorKcal, displayBurnKcal + goalDailyDeltaKcal)` so every calorie displayed on `Today` and `Plan` reconciles identically.
2. **Per-Record Cloud Merge & Write-Budget Protection (`F-11`, `F-13`):**
   - Both Web PWA and Native Mobile pull `GET /api/state` on launch/foreground, merge per record (`mealLogs`, `recipes`, `brands`, `extraActivities`, `scaleEntries`, `hevyWorkouts`, `hevyRoutines`) via `mergeCutBulkStates` respecting `deletedRecordIds` tombstones, and debounce `POST /api/state` by `15,000ms` within the `60 writes/day` Firestore budget.
3. **Food Preparation Uploads, Custom Bowl Sizes & Date-Scoped Prepared Meals (`F-08`, `F-09`, `F-10`):**
   - Users can log in standard `servings`, `piece`, `g`, `cup`, and `scoop` OR calibrate optional **Custom Bowls & Containers** (`ml` / `cups` presets, water-measured `ml`, or `📷 Bowl Photo` estimation via `/api/estimate-bowl`) with `½ · ¾ · Full · 1.5×` fill pills and non-linear tapered-bowl vision grounding.
   - Prepared Meals support 1-step photo or recipe-text import (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`), optional serving-bowl yield linking, `cookedToday: false` starter defaults, and `isRecipePreparedOnDate(recipe, activeDateKey)` auto-expiry on the next calendar date.
4. **Daily Calorie Excess/Deficit Chart, Honest Progress & Safe Deletes (`F-11`, `F-12`):**
   - `computeDailyCalorieBalanceSeries` (`7d` / `14d`) compares Food Logged Intake against Total Calories Burned (`Resting BMR/NEAT + Synced Hevy Workout Burn + Extra Cardio`) to plot daily Deficit (`−kcal`) vs. Excess (`+kcal`) bars against the planned goal delta while keeping unlogged days neutral (`netDeltaKcal: null`).
   - Any day with `consumedKcal > 0` counts in `loggedDays7` (marked `partial` until confirmed or `>= 52%` target), `"On pace"` and header `%` wait until `>= 3` weigh-ins span `>= 7` days (`Calibrating · Day N/7`), every item delete offers a 5-second `Undo` toast, and `Reset Local Data` requires explicit two-step confirmation.

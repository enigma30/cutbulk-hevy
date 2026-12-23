# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2026-12-22` (End of Phase 0 — Research, UX & AI-Native Harness)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot (Read This First)

- **What Exists Right Now:**
  - Complete AI-native control plane and engineering specifications (`AGENTS.md`, `README.md`, `FEATURES.md`, `ARCHITECTURE.md`, `TODO.md`, `PROGRESSION.md`, `HANDOVER.md`, `docs/UX_AND_PRODUCT_SPEC.md`, `docs/HEVY_API_CONTRACT.md`, `docs/IMPLEMENTATION_PLAN.md`, `.gitignore`).
  - **No application code (`packages/*`, `apps/web/*`) has been scaffolded yet.** Phase 1 (`CB-005`) is ready to start cleanly from greenfield TypeScript files.
- **Account & Cloud Identity (Mandatory Invariants):**
  - Git author (already configured in `.git/config`): `Mitali Agarwal <mitali.agarwal30@gmail.com>`
  - GitHub account: `enigma30` -> repo `enigma30/cutbulk-hevy`
  - GCP project for Cloud Run & Firestore: `gen-lang-client-0724125144` (Cloud Run service name: `cutbulk-hevy`, Firestore collection prefix: `cb_*`)
  - **STRICT ISOLATION:** `/Users/Javeshg/Documents/Antigravity/CalorieTracker` may ONLY be read as a reference for pure math/vision porting—**NEVER modify any file in `CalorieTracker` and NEVER touch `ct_*` Firestore collections or `calorie-tracker` Cloud Run service.**

---

## 2. Immediate Next Actions (Pick Up Here: `CB-005` → `CB-010`)

Execute **Phase 1** from `TODO.md` and `docs/IMPLEMENTATION_PLAN.md`:

1. **`CB-005` — Root Monorepo Toolchain:**
   - Create root `package.json` (`pnpm@12.21.0`, `typescript: ^5.7.3`, `vitest: ^3.0.5`), `pnpm-workspace.yaml`, `tsconfig.base.json`, `vitest.config.ts`, and `.env.example`.
2. **`CB-006` — `@cutbulk/shared`:**
   - Implement `CUTBULK_NAMESPACE` (`cb_*`, `.cutbulk-data`, `cutbulk_hevy_*`), 13-field `NutrientProfileSchema`, `kg`/`lbs` helpers, official Hevy OpenAPI Zod schemas (matching `docs/HEVY_API_CONTRACT.md`), and Cut/Bulk phase + snapshot schemas + Vitest tests.
3. **`CB-007` & `CB-008` — `@cutbulk/nutrition-engine`:**
   - Port deterministic cooking/serving math from `CalorieTracker/packages/nutrition-engine/src/calculator.ts` (**DO NOT copy `createStarterAppState` lines 302–763** which contain personal household items/dates).
   - Expand `foodDatabase.ts` to 42 scientific USDA FDC + IFCT 2017 items, build clean `createStarterPack("global_lifter" | "plant_lifter" | "indian_kitchen")`, and implement deterministic `solveMacroGapFromPantry` (`"Close My Macros"` solver) + tests.
4. **`CB-009` & `CB-010` — `@cutbulk/habit-engine`, `@cutbulk/storage` & Sanitization Gate:**
   - Port sanitized EMA habit priors and `cutbulk_hevy_*` browser local storage, then run:
     ```bash
     pnpm install && pnpm typecheck && pnpm test
     grep -RniE 'mitali|javesh|calorie_tracker|calorie-tracker|ct_users|ct_households|ct_usage' packages
     ```
     *(Verify `grep` returns zero matches, update `TODO.md` + `PROGRESSION.md` + `HANDOVER.md`, commit, and `git push origin main`.)*

---

## 3. Critical Landmines to Remember Across All Phases

1. **Personal Strings Inside `CalorieTracker` Tests — NEVER Copy Verbatim:**
   - `CalorieTracker/packages/ai-vision/src/offlineAndByok.test.ts`, `CalorieTracker/apps/web/src/lib/authSession.test.ts`, and `CalorieTrackerApp.tsx` (line 1695) contain personal email addresses and `"2026-11-23"` bowl fixtures. Write fresh unit tests using `athlete@example.com` / `lifter_01`.
2. **Hevy API `PUT /v1/body_measurements/{date}` Null-Overwrite:**
   - Always `GET /v1/body_measurements/{date}` first; if `404` -> `POST /v1/body_measurements`; if `200` -> spread existing measurement fields (`lean_mass_kg`, `fat_percent`, `waist`, etc.) and update `weight_kg` before `PUT`.
3. **Hevy Free Account 4-Routine Cap (`403`):**
   - Always check `is_pro` from `GET /v1/user/info` + `routines.length`. Default Free users near cap to **In-Place Phase Conversion (`PUT /v1/routines/{routineId}`)** with automatic `cb_routine_snapshots` 1-Tap Undo.
4. **Hevy Workout Images (`POST /v1/workouts/{id}/images`):**
   - Raw binary body (`Content-Type: image/png`), native `800x800` square dimensions, check `(workout.media?.length ?? 0) < 3`, strictly opt-in (`optInWorkoutShareCard === false` default).

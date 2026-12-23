# AGENTS.md — AI-Native Operating Protocol for `cutbulk-hevy`

Welcome, Agent. This repository (**CutBulk AI** — `enigma30/cutbulk-hevy`) is engineered to be **100% AI-native**: self-describing, state-tracked, deterministic, and seamlessly resumable across autonomous coding agents and sessions.

---

## 1. 30-Second Cold-Start Boot Sequence

Before writing code or running commands in a new session, read these files in order:
1. **`HANDOVER.md`** — Current repo state, active blockers, environment facts, and the exact next atomic tasks to pick up.
2. **`TODO.md`** — Machine-parseable backlog (`CB-001` .. `CB-042`) with dependencies, target file paths, and verification gates.
3. **`PROGRESSION.md`** — Phase readiness scorecard, test/build health matrix, and production release checklist.
4. **Targeted Specs (load as needed for your active task):**
   - **`FEATURES.md`** — Product requirements, physiological rules, and acceptance criteria (`F-01` .. `F-12`).
   - **`ARCHITECTURE.md`** — Monorepo package DAG, Zod domain schemas, deterministic math formulas, `CalorieTracker` sanitization map, and `cb_*` Firestore isolation.
   - **`docs/HEVY_API_CONTRACT.md`** — Ground-truth Hevy OpenAPI 3.0 schemas, OAuth 2.0 token rotation, `Hevy-Signature` HMAC webhooks, rate limits, and **6 critical Hevy API traps**.
   - **`docs/UX_AND_PRODUCT_SPEC.md`** — 4-tab Clean Matte Utility UI (`Overview`, `Routines`, `Nutrition`, `Foods & Hevy`), MacroFactor/Hevy-inspired Light paper (`#F5F6F8`/`#FFFFFF`) & Matte Graphite Dark tokens, and 30-Day Sample Athlete Demo scenarios.
   - **`docs/IMPLEMENTATION_PLAN.md`** — File-by-file, phase-by-phase build blueprint (Phases 1–8).

---

## 2. Ten Non-Negotiable Invariants

1. **Zero Touch to Personal `CalorieTracker`:**
   - NEVER modify, commit to, or write inside `/Users/Javeshg/Documents/Antigravity/CalorieTracker`.
   - NEVER read or write `ct_*` Firestore collections (`ct_households`, `ct_users`, `ct_usage`, `ct_invites`), `calorie-tracker` Cloud Run service, or `calorie_tracker_*` `localStorage` keys.
   - All `CutBulk AI` persistence MUST use `cb_*` collections (`cb_kitchens`, `cb_users`, `cb_hevy_tokens`, `cb_hevy_webhooks`, `cb_routine_snapshots`, `cb_usage`), `.cutbulk-data` local fallback dir, and `cutbulk_hevy_*` browser keys.
2. **Sanitization Gate on Ported Code:**
   - When porting pure math/vision/storage primitives from `CalorieTracker`, strip ALL personal emails, names, household defaults (`2026-11-23`, personal katori/bowl fixtures, personal placeholders). Run `grep -RniE 'mitali|javesh|calorie_tracker|calorie-tracker|ct_users|ct_households|ct_usage' packages apps` before committing—output MUST be empty.
3. **Zero LLM Arithmetic:**
   - LLMs (Gemini / OpenAI) may ONLY classify meal items, parse nutrition labels, or select candidate `exercise_template_id`s from a provided verified catalog.
   - 100% of calories, macros, micronutrients, EWMA trend weights, adaptive TDEE, iso-weekly carb shifts, Epley e1RMs, fatigue drop-off ratios, and set/rep bounds MUST be computed deterministically in `@cutbulk/nutrition-engine` and `@cutbulk/phase-engine`.
4. **Zero Hallucinated Hevy `exercise_template_id`s:**
   - Every `exercise_template_id` emitted by `Routine AI` MUST exist in the verified `GET /v1/exercise_templates` catalog (or bundled verified offline catalog in Demo Mode), enforced by a strict Zod post-validator.
5. **Hevy API Trap Protection (Mandatory — see `docs/HEVY_API_CONTRACT.md`):**
   - **Body Measurements Null-Overwrite Trap:** `PUT /v1/body_measurements/{date}` overwrites omitted fields (`fat_percent`, `lean_mass_kg`, `waist`, etc.) to `null`, while `POST /v1/body_measurements` returns `409` if the date exists. Always `GET /v1/body_measurements/{date}` first: if `404` -> `POST`; if `200` -> merge existing fields + updated `weight_kg` -> `PUT`.
   - **Free Account 4-Routine Cap (`403`):** Check `GET /v1/user/info` (`is_pro`) and existing `routines.length`. When `is_pro === false` and creating routines would exceed `4`, default to **In-Place Phase Conversion (`PUT /v1/routines/{routineId}`)** backed by `cb_routine_snapshots` 1-Tap Undo.
   - **Raw Binary Workout Image Upload:** `POST /v1/workouts/{workoutId}/images` accepts ONLY raw binary (`Content-Type: image/png` / `image/jpeg` / `image/webp`, NOT `multipart/form-data` which fails with `415`), resizes to `800x800`, and fails with `400` if `workout.media.length >= 3`. Render native `800x800` PNGs and keep upload strictly opt-in.
   - **Pinned Notes Replacement:** Use `pinned_notes: [{ content }]` (not deprecated `notes`). Preserve existing user notes on `PUT /v1/routines/{routineId}` while replacing only `[CutBulk AI]`-prefixed notes.
   - **OAuth 1-Hour Expiry:** Hevy OAuth `access_token` expires in `3600s`. Auto-refresh via `grant_type=refresh_token` whenever within 5 minutes of expiry (`expiresAtMs - Date.now() < 300_000`) or on `401`.
6. **Complementary Companion Scope (Non-Competing With Hevy):**
   - `CutBulk AI` focuses strictly on **metabolic phase routines (Cut MEV vs. Bulk MAV set volume, strength retention, adaptive TDEE, lift-day carb shifting, and meal logging)**.
   - Never build an in-app workout set logger, rest timer, or social workout feed; users execute live workouts inside the official Hevy app.
7. **Git Identity & Automatic Remote Sync:**
   - Repo-local git identity MUST remain `Mitali Agarwal <mitali.agarwal30@gmail.com>`.
   - Default GCP project: `gen-lang-client-0724125144` (Cloud Run service: `cutbulk-hevy`).
   - Never commit `.env`, API keys, OAuth secrets, or tokens. Push verified commits to `origin/main` (`https://github.com/enigma30/cutbulk-hevy`).
8. **Terminal & Disk Guardrails:**
   - Do not run persistent watch processes (`vitest` watch, `next dev`, `tail -f`) in agent terminals. Use single-shot `pnpm test`, `pnpm typecheck`, `pnpm build:web` with bounded output (`| tail -n 80` or redirected to `/tmp/cutbulk-cmd.log`).
9. **Clean Non-AI UX, Global Cuisines & Standalone Copy:**
   - Preserve the clean MacroFactor/Hevy editorial Light-default & Matte Graphite palette (zero teal/neon glows or AI buzzwords), American/Mediterranean/Israeli/Global USDA foods (`0` Indian dish fixtures), full Add/Edit/Delete CRUD across meals/foods/weigh-ins/workouts/routines, and keep `pnpm lint:sanitize` passing on every commit.
10. **Expo (`eas-cli`) & Google Play Console Account Routing:**
    - Git commits (`Mitali Agarwal <mitali.agarwal30@gmail.com>`) and GCP Cloud Run (`gen-lang-client-0724125144`) use Mitali's account, whereas **Expo / EAS (`@another-engineer/cutbulk-hevy`, `com.cutbulkai.hevy`)** and **Google Play Console (`App ID 4973700304622838547`)** use the Expo/Play developer owner's session — never open `expo.dev` or `play.google.com/console` in Mitali's Chrome `Profile 3`.

---

## 3. Atomic Task Execution & State Update Loop

Every time you complete a work unit (one task or a cohesive batch of tasks from `TODO.md`), execute this exact 5-step loop before finishing your turn:

1. **Claim:** Mark active task(s) `[-]` in `TODO.md`.
2. **Implement & Test:** Write clean TypeScript + unit tests in `packages/*` or `apps/web/*`.
3. **Verify Gates:**
   ```bash
   pnpm typecheck && pnpm test && pnpm build:web
   ```
   *(During early package-only phases before `apps/web` is scaffolded, run `pnpm typecheck && pnpm test`.)*
4. **Update AI State Files (Mandatory on Every Milestone Commit):**
   - `TODO.md`: Mark completed tasks `[x]` (with commit/date note) and unblock downstream tasks.
   - `PROGRESSION.md`: Update phase completion `%`, test counts, and append a concise session entry.
   - `HANDOVER.md`: Rewrite the live snapshot so the very next agent knows exact current status, verified commands, and the next 1–3 `CB-XXX` tasks.
   - `FEATURES.md` / `ARCHITECTURE.md`: Update feature status badges or schema notes if contracts evolved.
5. **Commit & Push:** Commit atomically under `Mitali Agarwal <mitali.agarwal30@gmail.com>` and `git push origin main`.

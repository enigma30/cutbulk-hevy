# FEATURES.md — CutBulk AI Feature Specification & Acceptance Criteria

> **Status Legend:** `[PLANNED]` · `[IN_PROGRESS]` · `[VERIFIED]`
> Every feature lists its physiological/API rules and deterministic acceptance criteria. AI agents MUST update status badges as features pass `pnpm test` and E2E verification.

---

## Feature Matrix Overview

| ID | Tier | Feature | Status | Primary Package / Route | Hevy Scopes / Endpoints |
|---|---|---|---|---|---|
| `F-01` | **P0** | Hevy OAuth 2.0, Auto-Refresh, Unit/Pro Sync & Dev Key Fallback | `[VERIFIED]` | `@cutbulk/hevy-client`, `/api/hevy/oauth/*` | `read-profile`, `GET /v1/user/info`, `hevy.com/oauth/*` |
| `F-02` | **P0** | 7-Day EWMA Scale Trend & Non-Destructive Measurement Sync | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/measurements` | `read/modify-body-measurement`, `GET/POST/PUT /v1/body_measurements` |
| `F-03` | **P0** | Adaptive TDEE Engine (Expenditure-V3 Class + Partial-Log Guard) | `[VERIFIED]` | `@cutbulk/phase-engine` | `body_measurements` + local `mealLogs` |
| `F-04` | **P0** | Iso-Weekly Webhook Lift-Day Carb & Calorie Allocator | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/webhook` | `read-workout`, `GET /v1/workouts/{id}`, Webhook |
| `F-05` | **P0** | Routine AI Mode A: Convert Existing Hevy Routines for Cut/Bulk | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/routines/apply` | `read/modify-routine`, `GET/POST/PUT /v1/routines`, `POST /v1/routine_folders` |
| `F-06` | **P0** | Routine AI Mode B: Catalog-Grounded Cut/Bulk Split Architect | `[VERIFIED]` | `@cutbulk/ai-vision`, `/api/hevy/routines/generate` | `read-exercise`, `GET /v1/exercise_templates`, `POST /v1/routines` |
| `F-07` | **P0** | Cut Shield & Bulk Governor + `cb_routine_snapshots` 1-Tap Undo | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/routines/restore` | `read-workout`, `GET /v1/exercise_history/{id}`, `PUT /v1/routines/{id}` |
| `F-08` | **P0** | 10-Second Lifter Fuel Log & "Close My Macros" Pantry Solver | `[VERIFIED]` | `@cutbulk/nutrition-engine`, `apps/web` | Local + `cb_*` Firestore |
| `F-09` | **P0** | Multimodal Plate Vision, Label OCR, Barcode, BYOK & \$0 Offline | `[VERIFIED]` | `@cutbulk/ai-vision`, `/api/analyze-meal`, `/api/parse-label` | Zero-LLM-math deterministic hydration |
| `F-10` | **P0** | 30-Day Interactive Sample Athlete Demo & Live Scenario Triggers | `[VERIFIED]` | `@cutbulk/phase-engine`, `apps/web` | Zero-auth sandbox + real API payload inspector |
| `F-11` | **P1** | Opt-In `800x800` Workout Feed Telemetry Card | `[VERIFIED]` | `apps/web`, `/api/hevy/share-card` | `modify-workout`, `POST /v1/workouts/{id}/images` |
| `F-12` | **P1/P2** | 36h Note-to-Nutrition Link + Hevy Terms Compliance (`/privacy`, `/terms`, Purge) | `[VERIFIED]` | `@cutbulk/phase-engine`, `/api/hevy/disconnect` | Webhook `Workout` notes + `cb_*` purge |
| `F-13` | **P0** | 3-Platform Delivery (Installable PWA + Expo Android/iOS) & 5-Layer Reddit Cost Shield | `[VERIFIED]` | `apps/web`, `apps/mobile`, `viralQuotaShield.ts` | Auth-gated AI (`5/day`), `0`-DB Demo, `--max-instances=2` |

---

## Detailed Feature Specifications

### `F-01` — Hevy OAuth 2.0, Auto-Refresh, Unit/Pro Sync & Dev Key Fallback (`P0`)
- **User Story:** A Hevy lifter (Free or Pro) connects their account in 1 tap via OAuth (or enters a personal Hevy Pro `api-key` in local/dev testing), and `CutBulk AI` automatically adopts their preferred unit (`kg` or `lbs`) and routine quota tier (`is_pro`).
- **Rules & Edge Cases:**
  1. Redirects to `https://hevy.com/oauth/authorize?client_id=...&redirect_uri=...&state=...` with cryptographic CSRF `state` cookie (`HttpOnly`, `SameSite=Lax`, 10-min TTL).
  2. Callback exchanges `code` via `POST https://hevy.com/api/token` (`application/x-www-form-urlencoded`), persisting `{ accessToken, refreshToken, expiresAtMs, hevyUserId, username, profilePic }` in `cb_hevy_tokens/{hevyUserId}` and indexing user session.
  3. Calls `GET /v1/user/info` immediately after connect to capture `weight_unit` (`"kg" | "lbs"`) and `is_pro` (`boolean`).
  4. Auto-refreshes tokens (`grant_type=refresh_token`) whenever `expiresAtMs - Date.now() < 300_000` (5 min buffer) or upon receiving HTTP `401`.
- **Acceptance Criteria:**
  - Unit tests verify CSRF `state` mismatch rejection, token exchange parsing, proactive refresh before 3600s expiry, `api-key` header fallback vs. `Authorization: Bearer`, and `kg`/`lbs` display conversion without mutating underlying `weight_kg` precision.

---

### `F-02` — 7-Day EWMA Scale Trend & Non-Destructive Bidirectional Measurement Sync (`P0`)
- **User Story:** Daily scale spikes from sodium, carbs, or sore-leg inflammation are smoothed into a calm 7-day trend weight, and logging morning weight in `CutBulk AI` syncs back to Hevy without erasing existing tape measurements or body fat entries.
- **Rules & Edge Cases:**
  1. Pulls paginated `GET /v1/body_measurements` (`pageSize=10`), extracting `date`, `weight_kg`, `lean_mass_kg`, `fat_percent`, and `waist`.
  2. Computes gap-aware EWMA trend $S_t$ ($\alpha = 0.25$, decay across $\Delta d$ calendar days $\alpha_{\text{eff}} = 1 - (1 - 0.25)^{\min(\Delta d, 7)}$).
  3. **Non-Destructive Upsert Rule:** Before writing weight for `YYYY-MM-DD`, call `GET /v1/body_measurements/{date}`:
     - `404` -> `POST /v1/body_measurements` with `{ date, weight_kg }`.
     - `200` -> strip read-only `date` and `picture_url`, preserve all 16 optional circumference/composition fields (`lean_mass_kg`, `fat_percent`, `neck_cm`, ..., `right_calf`), overwrite `weight_kg`, and call `PUT /v1/body_measurements/{date}`.
- **Acceptance Criteria:**
  - Test proves a `+1.4 kg` single-day sodium spike shifts 7-day EWMA by only `0.35 kg`, and updating `weight_kg` on a date with `fat_percent: 16.5, waist: 79.0` preserves both fields in the `PUT` payload.

---

### `F-03` — Expenditure-V3-Class Adaptive TDEE & Partial-Log Anomaly Guard (`P0`)
- **User Story:** Lifters get their true daily calorie burn derived from real scale trend vs. intake—never distorted by smartwatch errors or ruined for 3 weeks by a single half-logged day.
- **Rules & Edge Cases:**
  1. Cold-start prior: Mifflin-St Jeor BMR (or Katch-McArdle when Hevy `lean_mass_kg` / `fat_percent` exists!) $\times$ resistance-training frequency multiplier (`3d: 1.42`, `4d: 1.48`, `5d: 1.54`, `6d: 1.60`).
  2. Rolling 14-day observed expenditure: $\text{TDEE}_{\text{obs}} = \bar{I}_{\text{valid}} - 7700 \cdot \Delta S_{14}$, blended via empirical Bayes credibility weight $w = \text{clamp}((n_{\text{valid}} - 5) / 9, 0, 1)$, with weekly rate-of-change clamped to $\pm 250\text{ kcal}$.
  3. **Partial-Log Anomaly Guard:** Any day with `0 < loggedKcal < max(1000, 0.52 * currentTdee)` where `dayConfirmedComplete !== true` is flagged `partial_suspected` and imputed with `targetKcal` in the TDEE window (preventing artificial TDEE crash) while prompting a 1-tap confirm/estimate chip in UI.
  4. **LBM-Aware Protein & Safe Deficit Floors:**
     - Cut protein target: `2.4 g/kg LBM` (if `lean_mass_kg`/`fat_percent` known) else `2.1 g/kg` goal bodyweight (`1.8–2.2 g/kg` on Bulk).
     - Dietary fat floor: `max(45g, 0.7 g/kg BW)` for endocrine health.
     - Minimum daily calorie floor: `max(1250 kcal, 0.95 * BMR)`.
- **Acceptance Criteria:**
  - Tests cover cold-start (<5 days), steady weight loss matching predicted TDEE, metabolic adaptation detection (-220 kcal downshift), and immunity to an unconfirmed `850 kcal` partial-log day.

---

### `F-04` — Iso-Weekly Webhook Lift-Day Carb & Calorie Allocator (`P0`)
- **User Story:** When a user finishes a heavy Squat or Pull workout in Hevy, `CutBulk AI` receives the webhook within seconds and shifts `+145..+300 kcal` of recovery carbs onto today while trimming rest-day calories so total weekly Cut/Bulk energy balance stays 100% locked.
- **Rules & Edge Cases:**
  1. Verifies `Hevy-Signature: sha256=<hmac>` using `HEVY_CLIENT_SECRET` (`crypto.timingSafeEqual`) or dev webhook `Authorization` token.
  2. Fetches `GET /v1/workouts/{workoutId}`, classifies muscle demand & session tonnage (`Legs / Lower / Full Body` or tonnage `>= 10,000 kg` -> `1.25x = +300 kcal`; `Upper / Push / Pull` -> `1.0x = +240 kcal`; `Arms / Shoulders / Abs / <25 min` -> `0.6x = +145 kcal`).
  3. Allocates `85%` of the lift bonus to carbohydrates and `15%` to protein; offsets non-lifting rest days across the 7-day cycle so $\sum_{d=1}^7 C_d = 7 \cdot C_{\text{base}}$.
- **Acceptance Criteria:**
  - Unit tests assert exact 7-day calorie invariance across 3, 4, 5, and 6 lift-day schedules and verify HMAC signature rejection on tampered payloads.

---

### `F-05` — Routine AI Mode A: Convert Existing Hevy Routines for Cut or Bulk (`P0`)
- **User Story:** A lifter switching from a Bulk to a Cut (or Cut to Lean Bulk) converts their existing Hevy routines in 1 click—seeing an exact exercise-by-exercise set/rep/rest diff and keeping a 1-tap restore backup.
- **Scientific Conversion Rules (Helms / Israetel):**
  - **Adapt for Cut (Strength Preservation / MEV):**
    - Primary compounds (`barbell`/`dumbbell`/`machine` multi-joint, first 1–2 exercises per muscle): Keep heavy tension rep range (`5–8` or `6–8`), ensure `rest_seconds >= 150`, cap working sets at `3` (trimming `4+ -> 3`, or `3 -> 2` if weekly muscle volume exceeds Cut ceiling `13 sets/wk`).
    - Secondary isolations: Trim `4 -> 2` or `3 -> 2` working sets (`8–12` reps, `90s` rest) to eliminate junk systemic fatigue.
    - Preserve all warmup sets (`type: "warmup"`) and non-CutBulk `pinned_notes`, adding a single `[CutBulk AI · Cut]` pinned note with execution cues (*"Keep load heavy at 1-2 RIR; volume trimmed for deficit recovery"*).
  - **Adapt for Lean Bulk (Hypertrophy / MAV):**
    - Scale priority muscle groups toward `12–16 sets/wk` (`+1` working set on key compound/hypertrophy movements up to `4` sets max per exercise), set hypertrophy `rep_range` (`6–10` compounds, `10–15` isolations), and attach `[CutBulk AI · Lean Bulk]` progression note.
  - **Free-Account 4-Routine Cap Awareness:**
    - If `is_pro === false` and `existingRoutines.length + targetRoutines.length > 4`, UI defaults to **In-Place Update (`PUT /v1/routines/{routineId}`) with `cb_routine_snapshots` Backup** instead of `POST /v1/routines` (avoiding HTTP `403`). Pro users (or `<4` total routines) can choose either **New `[CutBulk AI ...]` Folder** or **In-Place Update**.
- **Acceptance Criteria:**
  - Tests verify Cut conversion trims weekly chest sets from `18 -> 11` without dropping warmup sets or user `pinned_notes`, and Free-tier guard prevents `403` overflow.

---

### `F-06` — Routine AI Mode B: Catalog-Grounded Cut/Bulk Split Architect (`P0`)
- **User Story:** A lifter starting fresh configures Phase (`Cut` / `Lean Bulk` / `Recomp`), Days/Week (`3`, `4`, `5`, `6`), Session Cap (`45m`, `60m`, `75m`), and up to 2 Priority Muscles—and gets a complete, science-backed routine synced straight into Hevy.
- **Rules & Edge Cases:**
  1. Fetches & caches account's verified `GET /v1/exercise_templates` (`pageSize=100` paginated) + ships a verified static baseline dictionary of canonical Hevy exercise template IDs.
  2. Gemini 2.5 Flash selects movements strictly from the candidate ID map; if `GEMINI_API_KEY` is absent or quota-limited, a deterministic **Template Split Compiler** generates the exact split (`3d Full Body`, `4d Upper/Lower`, `5d UL+PPL`, `6d PPL`) with zero network failure!
  3. Post-validator rejects/replaces any unknown `exercise_template_id`, verifies weekly muscle-group set totals match phase landmarks (`Cut: 8–12 sets/wk`, `Bulk: 12–16 sets/wk`, `+2–3 sets` on priority muscles), estimates session duration ($\sum (\text{sets} \times (35\text{s} + \text{rest\_seconds}))$), and previews before Hevy sync.
- **Acceptance Criteria:**
  - Tests verify 100% valid `exercise_template_id`s in both Gemini-assisted and deterministic fallback paths, accurate session duration capping (`<= 45m / 60m / 75m`), and `403` Free-account routine cap handling.

---

### `F-07` — Cut Shield & Bulk Governor + `cb_routine_snapshots` 1-Tap Undo (`P0`)
- **User Story:** During a cut, if bar speed/reps fade and scale weight drops too fast, *Cut Shield* catches muscle-loss risk early and offers a 1-tap strength-saving routine trim + calorie floor bump—with a permanent 1-tap undo snapshot.
- **Rules & Edge Cases:**
  1. Pulls `GET /v1/exercise_history/{exerciseTemplateId}` for the user's primary compound lifts (`normal`/`failure` working sets only; excludes `warmup` and `dropset`).
  2. Computes top-set Epley $\text{e1RM} = w \cdot (1 + \min(\text{reps}, 12)/30)$ (RPE-adjusted when `rpe` is logged: $\text{effectiveReps} = \text{reps} + \max(0, 10 - \text{rpe})$) and intra-exercise drop-off $D = (\text{reps}_1 - \text{reps}_k)/\max(1, \text{reps}_1)$ across sets at $\ge 90\%$ top-set weight.
  3. **Cut Shield Trigger (`phase === "cut"`):** Fires when $\ge 2$ of: (a) $\text{e1RM}$ down $\ge 3.0\%$ vs. 21d baseline on $\ge 2$ lifts, (b) $D > 0.30$ across last 2 exposures, (c) smoothed weight loss $> 0.80\%\text{ BW/wk}$.
  4. **Bulk Governor Trigger (`phase === "bulk"`):** Unlocks `+1` set on priority muscles when $\text{e1RM}$ slope $\ge 0$, $D < 0.18$, and muscle sets $< 16/\text{wk}$; recommends `-150 kcal` trim if weight gain $> 0.45\%\text{ BW/wk}$ for 14d with flat $\text{e1RM}$.
  5. **Atomic Snapshot Before Every Mutation:** Before any `PUT /v1/routines/{routineId}`, stores full pre-mutation routine JSON in `cb_routine_snapshots/{snapshotId}` so `POST /api/hevy/routines/restore` restores exact sets, rep ranges, rest timers, and pinned notes in 1 tap.
- **Acceptance Criteria:**
  - Unit tests cover warmup exclusion, RPE-aware e1RM, Cut Shield trigger/non-trigger matrices, Bulk Governor triggers, and lossless round-trip snapshot restore.

---

### `F-08` — 10-Second Lifter Fuel Log & "Close My Macros" Pantry Solver (`P0`)
- **User Story:** Logging post-workout shakes, chicken/tofu rice bowls, Greek yogurt, or home-cooked dal takes 1 tap, and an evening "Close My Macros" solver suggests exact 1–2 item pantry pairings to nail remaining protein & calories.
- **Rules & Edge Cases:**
  1. Ships 3 toggleable Pantry Packs: **American & Global Gym Staples** (default), **Mediterranean & Israeli Kitchen** (shawarma, shakshuka & pita, hummus, tahini, labneh, salmon & quinoa), and **Plant-Based Global Staples** (42 USDA FDC items).
  2. **Deterministic "Close My Macros" Solver:** Given remaining `(kcal_rem, protein_rem, carbs_rem)`, searches single items and 2-item combinations across active Pantry items, solving bounded non-negative serving multiples (`0.5x .. 2.5x` in `0.25x` steps) minimizing weighted L2 error $4 \cdot (\Delta P)^2 + 1.5 \cdot (\Delta C)^2 + 0.5 \cdot (\Delta \text{kcal}/10)^2$.
- **Acceptance Criteria:**
  - Solver returns top 3 pantry combinations within `<15 ms` deterministically with exact `NutrientProfile` totals.

---

### `F-09` — Multimodal Plate Vision, Label OCR, Barcode, BYOK & \$0 Offline Smart Estimator (`P0`)
- **User Story:** Users can snap a meal photo, nutrition label, or barcode—or type `"1.5 scoops whey + 220g jasmine rice"`—working out-of-the-box for \$0 (Server Free tier, private browser BYOK Gemini/OpenAI, or zero-network Offline Smart parser).
- **Acceptance Criteria:**
  - Sanitized port of `@cutbulk/ai-vision` passes unit tests with zero personal emails/fixtures, lifters' synonyms (`whey`, `scoop`, `chicken`, `tofu`, `egg whites`, `oats`, `greek yogurt`), and 100% deterministic nutrient hydration.

---

### `F-10` — 30-Day Interactive Sample Athlete Demo & Live Scenario Switcher (`P0`)
- **User Story:** Any lifter opening the live Cloud Run URL sees a rich 30-day Cut dataset in `<2 seconds` with zero login required, and can click 4 header simulation buttons (**`1. Baseline Cut Wk 4`**, **`2. Simulate Heavy Leg Webhook`**, **`3. Trigger Cut Shield Alert`**, **`4. Lean Bulk (+1 Set Unlock)`**) plus inspect exact Hevy API JSON payloads.
- **Acceptance Criteria:**
  - Demo state runs isolated in memory/demo namespace without overwriting a real connected Hevy session, and all 3 scenario buttons visibly transition gauges, charts, and Routine Diff cards.

---

### `F-11` — Opt-In `800x800` Workout Feed Telemetry Card (`P1`)
- **User Story:** Lifters can preview and post a sleek dark-mode `800x800` PNG summary (*"Session Tonnage · Lift-Day Carb Target · Cut Shield: 99.6% Strength Retained"*) to their Hevy workout (`POST /v1/workouts/{id}/images`).
- **Rules:** Off by default (explicit opt-in toggle or manual 1-tap post); verifies `workout.media.length < 3` before uploading raw `image/png` bytes; respects `100 images / 24h` account rate limit.

---

### `F-12` — 36-Hour Note-to-Nutrition Link & Hevy Developer Terms Compliance (`P1/P2`)
- **User Story:** Writing *"felt flat"*, *"low energy"*, or *"calf cramps"* in Hevy workout description/exercise notes automatically cross-checks the last 36 hours of logged nutrients (carbs, sodium, potassium, iron, hydration/calories) and surfaces an actionable fix; meanwhile `/privacy`, `/terms`, AI provider disclosure, and 1-click **Disconnect & Purge Hevy Data** satisfy every Hevy Developer Portal review requirement.

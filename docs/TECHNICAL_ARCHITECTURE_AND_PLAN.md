# Technical Architecture & 8-Day Implementation Plan

## 1. Strict Zero-Touch Isolation Architecture

To guarantee `enigma30/CalorieTracker` (private repo, `calorie-tracker` Cloud Run service, and `ct_*` Firestore collections) remains **100% untouched**:

| Layer | Personal App (Untouched) | Hackathon Entry #1 (`PhaseLock`) |
|---|---|---|
| **Git Repo** | `enigma30/CalorieTracker` (Private) | New standalone repo (`enigma30/phaselock-hevy`, workspace `/Users/Javeshg/Documents/Antigravity/HevyFuel`) |
| **Package Scope** | `@calorie-tracker/*` | `@phaselock/*` |
| **Cloud Run Service** | `calorie-tracker` | `phaselock-hevy` (separate Artifact Registry image & env vars) |
| **Firestore Prefix** | `ct_*` (`ct_states`, `ct_usage`, etc.) | `hf_*` (`hf_states`, `hf_hevy_tokens`, `hf_hevy_webhooks`, `hf_routine_snapshots`, `hf_usage`) |
| **Browser LocalStorage** | `calorie_tracker_state_v1` | `phaselock_hevy_state_v1` |
| **Hevy Credentials** | None / personal env | Hevy OAuth App #1 (`HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, `HEVY_WEBHOOK_SECRET`) |

> **Sanitization Rule When Porting Modules:** Only pure, generic domain packages (`nutrition-engine`, `ai-vision`, `habit-engine`, core `shared` nutrient types, and sanitized `storage` helpers) are copied into `packages/*`—stripping any personal household defaults, emails, or spreadsheet IDs before the first commit.

---

## 2. Monorepo Package Architecture

```text
phaselock-hevy/
├── docs/
│   ├── UX_AND_PRODUCT_SPEC.md
│   └── TECHNICAL_ARCHITECTURE_AND_PLAN.md
├── packages/
│   ├── shared/             # Zod schemas: NutrientProfile, PhaseConfig, RoutineDiff, CutShieldAlert, Hevy types
│   ├── nutrition-engine/   # Deterministic macro/micro math + Global Lifter Staples + Indian home-cooked DB
│   ├── phase-engine/       # NEW: EWMA Scale TDEE, Lift-Day Carb Allocator, Cut Shield, Bulk Governor, Routine Diffs
│   ├── hevy-client/        # NEW: Hevy OAuth2 client, token refresh, routines/workouts/measurements/history/images REST SDK
│   ├── ai-vision/          # Meal photo vision + Label OCR + Gemini Routine Architect (strict catalog-ID grounded)
│   └── storage/            # Browser LocalStore + isolated hf_* Firestore REST adapter
├── apps/
│   └── web/                # Next.js 15 App Router (4-tab PhaseLock UI, SVG charts, OAuth & Webhook API routes, Share Card PNG generator)
├── Dockerfile              # Multi-stage Next.js standalone image for Cloud Run Always-Free (512Mi)
├── scripts/
│   └── deploy-cloudrun.sh  # Isolated deploy to GCP project gen-lang-client-0724125144 -> service phaselock-hevy
├── package.json
├── pnpm-workspace.yaml
└── vitest.config.ts
```

---

## 3. Core Deterministic Algorithms (`packages/phase-engine`)

All calorie, TDEE, e1RM, fatigue, and set-volume calculations execute in **deterministic, unit-tested TypeScript** (never delegated to LLM arithmetic).

### 3.1 7-Day Smoothed Weight & True Adaptive TDEE (No Smartwatch Double-Counting)
1. **Exponentially Weighted Moving Average (EWMA) Scale Trend:**
   - Given daily weigh-ins $W_t$ (in kg) from Hevy `GET /v1/body_measurements` + local logs, compute smoothed trend $S_t$:
     $$S_t = \alpha W_t + (1 - \alpha) S_{t-1}, \quad \alpha = 0.25 \text{ (7-day effective window)}$$
   - Missing days interpolate linearly across gaps $\le 4$ days so single-day water/glycogen fluctuations never whipsaw calories.
2. **Rolling 14-Day Energy Balance TDEE:**
   - With mean daily logged intake $\bar{I}_{14}$ and smoothed daily weight change $\Delta S_{14} = (S_t - S_{t-14}) / 14$, using energy density $\rho = 7700\text{ kcal/kg}$:
     $$\text{TDEE}_{\text{obs}} = \bar{I}_{14} - \rho \cdot \Delta S_{14}$$
   - Blend $\text{TDEE}_{\text{obs}}$ with prior $\text{TDEE}_{\text{prior}}$ (Mifflin-St Jeor $\times$ lifting frequency factor) weighted by valid logged days $n \in [0, 14]$ ($w = \min(1, \max(0, (n - 4)/10))$), and clamp weekly adjustments to $\pm 250\text{ kcal}$ for safety.

### 3.2 Iso-Weekly Lift-Day Carb Shifting
- Let target daily average intake be $C_{\text{base}} = \text{TDEE} + \Delta_{\text{phase}}$ (e.g., $\Delta_{\text{cut}} = -500\text{ kcal}$ for $-0.45\text{ kg/wk}$; $\Delta_{\text{bulk}} = +225\text{ kcal}$ for $+0.20\text{ kg/wk}$).
- Let planned lifting days per week be $L \in [2, 6]$ and rest days $R = 7 - L$.
- Session demand multiplier $m \in \{0.6, 1.0, 1.25\}$ (Arms/Delts `0.6`, Upper/Push/Pull `1.0`, Heavy Legs/Full-Body or tonnage `>10,000 kg` `1.25`), yielding lift-day bonus $B = \text{round}(240 \cdot m)$ (`+145` to `+300 kcal`, allocated `85%` to carbohydrates / `15%` to protein).
- Rest-day target is offset by $- \frac{L \cdot \bar{B}}{R}$ so **7-day total weekly calories remain 100% invariant** while glycogen goes directly to heavy Hevy sessions:
  $$7 \cdot C_{\text{base}} = \sum_{d \in \text{Lift}} (C_{\text{base}} + B_d) + \sum_{d \in \text{Rest}} C_{\text{rest}}$$

### 3.3 Cut Shield & Bulk Governor Diagnostics
For each primary compound exercise tracked in `GET /v1/exercise_history/{exerciseTemplateId}`:
1. **Session Top-Set Estimated 1RM (Epley, capped at $\le 12$ reps):**
   $$\text{e1RM} = w_{\text{kg}} \cdot \left(1 + \frac{\min(\text{reps}, 12)}{30}\right)$$
2. **Intra-Exercise Fatigue Drop-Off Ratio** across working sets $1 \dots k$ ($k \ge 3$) at comparable load ($\ge 90\%$ of Set 1 weight):
   $$D = \frac{\text{reps}_1 - \text{reps}_k}{\max(1, \text{reps}_1)}$$
3. **Cut Shield Trigger Rule (Active during `phase === "cut"`):**
   - Trigger **Warning / Remedy** when **any two** of the following hold over the last 2–3 exposures:
     1. Rolling top-set $\text{e1RM}$ drops $\ge 3.0\%$ from 21-day phase baseline on $\ge 2$ primary lifts.
     2. Intra-exercise fatigue drop-off $D > 0.30$ (e.g., `10 reps -> 6 reps` by Set 4).
     3. Weekly smoothed weight loss exceeds $0.80\%\text{ BW/wk}$.
   - **Deterministic Remedy Generated:**
     - **Routine Trim Patch:** Removes the final working set (`Set k`) on exercises with $D > 0.25$ or $>3$ working sets (never dropping below 2 working sets, never reducing top-set target load).
     - **Safe Deficit Ceiling Bump:** Raises daily calories so projected loss slows to $\le 0.65\%\text{ BW/wk}$ (typically `+150` to `+250 kcal/day`), enforcing protein floor $\ge 2.2\text{ g/kg}$ goal bodyweight.
4. **Bulk Governor Rule (Active during `phase === "bulk"`):**
   - **Unlock `+1` Hypertrophy Set:** When $\text{e1RM}$ is trending flat/up, $D < 0.18$, and priority muscle weekly volume is below `16 sets/wk`.
   - **Trim Excess Surplus (`-150 kcal`):** When smoothed weight gain exceeds $0.45\%\text{ BW/wk}$ for 2 consecutive weeks without positive $\text{e1RM}$ slope.

---

## 4. Hevy API & Webhook Integration Contract (`packages/hevy-client` & `apps/web/src/app/api/hevy/*`)

### 4.1 API Routes

| Route | Method | Description |
|---|---|---|
| `/api/hevy/oauth/start` | `GET` | Generates cryptographic `state` cookie and redirects to `https://hevy.com/oauth/authorize?client_id=...&redirect_uri=...&state=...` |
| `/api/hevy/oauth/callback` | `GET` | Verifies `state`, exchanges `code` via `POST https://hevy.com/api/token`, stores encrypted/server-side `access_token` + `refresh_token` in `hf_hevy_tokens/{userId}`, triggers initial bootstrap sync. |
| `/api/hevy/sync` | `POST` | Pulls `GET /v1/workouts`, `GET /v1/routines`, `GET /v1/body_measurements`, and top compound `GET /v1/exercise_history/{id}` (auto-refreshing OAuth Bearer token or accepting dev `api-key` fallback). |
| `/api/hevy/routines/apply` | `POST` | Saves backup snapshot to `hf_routine_snapshots/{snapshotId}`, then creates `[PhaseLock ...]` folder (`POST /v1/routine_folders` + `POST /v1/routines`) or applies `PUT /v1/routines/{routineId}` patch. |
| `/api/hevy/routines/restore` | `POST` | Restores a previous routine snapshot via `PUT /v1/routines/{routineId}` in 1 tap. |
| `/api/hevy/routines/generate` | `POST` | Fetches/caches verified Hevy `GET /v1/exercise_templates`, prompts Gemini 2.5 Flash with strict JSON schema constrained to valid `exercise_template_id`s + deterministic phase set/rep bounds, returns previewable routine folder diff. |
| `/api/hevy/measurements` | `POST` | Logs today's bodyweight locally and syncs to Hevy via `POST` or `PUT /v1/body_measurements/{date}`. |
| `/api/hevy/webhook` | `POST` | Receives Hevy post-workout webhook callback, fetches full workout payload (`GET /v1/workouts/{workoutId}`), computes session tonnage + muscle split + Note-to-Nutrition diagnostic + Cut Shield check, updates `hf_hevy_webhooks/{userId}`, and (if explicitly opted-in and media count `<3`) posts recovery summary image via `POST /v1/workouts/{workoutId}/images`. |
| `/api/hevy/share-card` | `POST` | Renders crisp `1080x1350` SVG/PNG recovery & strength-retention card and optionally uploads to `POST /v1/workouts/{workoutId}/images`. |

### 4.2 Zero-Hallucination Routine Generation Guardrail
When Routine AI creates a new Cut or Bulk split:
1. We maintain a curated, verified map of canonical Hevy `exercise_template_id`s fetched from `GET /v1/exercise_templates` (cached in memory/disk + fallback static catalog for Judge Demo Mode).
2. Gemini selects exercises **only** from that candidate dictionary; a post-generation Zod validator verifies every `exercise_template_id` exists in the catalog, clamping set counts (`2–3` sets/exercise on Cut, `3–4` on Bulk) and rest seconds (`90–180s`) deterministically before returning the preview.

---

## 5. Judge Demo Mode Specification (10-Second Wow Factor)

Judges evaluating 50+ hackathon submissions must see the full loop immediately **even before connecting their personal Hevy account** (and safely when they do connect):
- **30-Day Realistic Dataset ("Alex — 8-Week Cut, Week 4"):**
  - 30 days of realistic Hevy bodyweight entries (`81.2 kg -> 78.6 kg`), 16 logged Hevy workouts (Upper/Lower 4-day split with realistic set-by-set weights/reps), and 28 days of lifter meal logs.
- **3 Interactive Judge Simulation Triggers in Header:**
  1. **`Simulate Heavy Leg Day Webhook`:** Fires the exact webhook pipeline on a heavy Squat + RDL workout (`12,840 kg` tonnage, note: *"felt flat on final RDL sets"*), visibly animating Today's Fuel Ring from `2,100 -> 2,380 kcal (+70g carbs)` and popping up the 36-hour low-carb/sodium note diagnostic!
  2. **`Simulate Cut Shield Strength Dip`:** Advances 2 sessions showing `-0.98% BW/wk` drop + Bench Press `100 kg x 8 -> 100 kg x 6` & Set 4 drop-off, triggering the Cut Shield banner with live **Routine Diff Preview** & **1-Tap Undo**.
  3. **`Test AI Routine Architect`:** Lets judges convert the 4-day Bulk Upper/Lower into a Cut Strength-Preservation split or generate a brand-new 3/4/5-day routine and inspect the exact Hevy API payload.

---

## 6. 8-Day Execution Schedule (Dec 22 → Dec 30, 2026)

| Day | Focus | Concrete Deliverables & Verification |
|---|---|---|
| **Day 1 (Dec 22)** | **Repo, Brand Lock, & Sanitized Core Packages** | Lock app/repo name, create GitHub repo & push foundation docs; scaffold pnpm monorepo (`@phaselock/shared`, `@phaselock/nutrition-engine` + Global Lifter Staples pack, `@phaselock/storage` with `hf_*` prefix). Pass `pnpm test`. |
| **Day 2 (Dec 23)** | **`@phaselock/phase-engine` Math & Unit Tests** | Implement 7-day EWMA scale trend, 14-day adaptive TDEE, Iso-Weekly Lift-Day Carb Allocator, Epley e1RM + Fatigue Drop-Off Cut Shield, Bulk Governor, and Routine Diff/Snapshot generator with `100%` deterministic Vitest coverage. |
| **Day 3 (Dec 24)** | **`@phaselock/hevy-client`, OAuth & Webhooks** | Implement Hevy OAuth (`/oauth/start`, `/oauth/callback`, token refresh), `routines`, `routine_folders`, `workouts`, `exercise_history`, `body_measurements`, `exercise_templates`, and `/api/hevy/webhook` handler + Hevy Developer Portal App #1 registration & 10-user cap removal request. |
| **Day 4 (Dec 25)** | **Routine AI Architect & Diff/Undo Engine** | Build catalog-grounded Gemini Routine Generator + Existing Hevy Routine Cut/Bulk Converter + Safe `[PhaseLock]` Folder Sync + Snapshot Restore API routes & tests. |
| **Day 5 (Dec 26)** | **4-Tab Athletic Telemetry Web UI (`Phase Hub` + `Routine AI`)** | Build Next.js 15 dark/light UI: Top Phase/Demo bar, Coupled Fuel Ring + Cut Shield Card, 30-Day SVG Weight/TDEE chart, Bidirectional Weight input, and full `Routine AI` Convert/Build/History UI. |
| **Day 6 (Dec 27)** | **`Fuel Log`, `Pantry & Sync` & 30-Day Judge Demo** | Wire 1-Tap Lifter Combos, "Close My Macros" Pantry Solver, AI Bowl Photo Vision / BYOK / Offline Smart Estimator, and 3 interactive Judge Demo simulation triggers. |
| **Day 7 (Dec 28)** | **P1 Share Card + P2 Note-to-Nutrition + Mobile Polish** | Implement `1080x1350` Opt-In Workout Recovery Card (`POST /v1/workouts/{id}/images`), 36h Note-to-Nutrition analyzer, and responsive mobile bottom-nav verification. |
| **Day 8 (Dec 29–30)** | **Isolated Cloud Run Deploy & Live E2E Verification** | Deploy `phaselock-hevy` to Cloud Run (`gen-lang-client-0724125144`, `hf_*` Firestore), bind live Hevy OAuth redirect URI & webhook URL, run end-to-end live Hevy workout + routine sync test, and capture hackathon screenshots. |

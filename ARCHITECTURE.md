# ARCHITECTURE.md — CutBulk AI System Design, Math & Isolation Spec

## 1. Monorepo Package DAG & Zero-Build TypeScript Setup

```mermaid
flowchart TD
    Shared["@cutbulk/shared\nZod Schemas, CUTBULK_NAMESPACE,\nNutrientProfile, Phase & Hevy Types"]
    Nutrition["@cutbulk/nutrition-engine\n42 USDA Global/Med Food DB, 3 Cuisine Packs,\nCooking Yield Math, 'Close My Macros' Solver"]
    Habit["@cutbulk/habit-engine\nEMA Portion Priors, Vision Bias,\nCo-Occurrence Companion Suggestions"]
    Phase["@cutbulk/phase-engine\n7d EWMA Weight, Expenditure-V3 TDEE,\nIso-Weekly Carb Shift, Cut Shield, Routine Diffs"]
    Hevy["@cutbulk/hevy-client\nHevy OAuth 2.0 + Auto-Refresh, HMAC Webhook,\nNon-Destructive Measurements, Routines & Images SDK"]
    Vision["@cutbulk/ai-vision\nGemini 2.5 Flash Meal Vision, Label OCR,\nBarcode, BYOK, $0 Offline + Catalog Routine AI"]
    Storage["@cutbulk/storage\ncutbulk_hevy_* Browser Store +\ncb_* Isolated Firestore / File Adapter"]
    Web["apps/web (@cutbulk/web)\nNext.js 15 Installable PWA (Standalone),\n4-Tab Telemetry UI, 5-Layer Billing Shield, /api/hevy/*"]
    Mobile["apps/mobile (@cutbulk/mobile)\nExpo SDK 52 React Native (Android APK + iOS Expo Go)\nSharing 100% of @cutbulk/* TypeScript Packages"]

    Shared --> Nutrition
    Shared --> Habit
    Shared --> Phase
    Shared --> Hevy
    Shared --> Storage
    Nutrition --> Vision
    Habit --> Vision
    Hevy --> Vision
    Shared --> Vision
    Nutrition --> Web
    Habit --> Web
    Phase --> Web
    Hevy --> Web
    Vision --> Web
    Storage --> Web
    Shared --> Mobile
    Nutrition --> Mobile
    Phase --> Mobile
    Hevy --> Mobile
    Storage --> Mobile
```

### Toolchain & 3-Platform Strategy (100% TypeScript)
- **Node / Package Manager:** `node:22-alpine`, `pnpm@12.21.0` (`corepack enable`)
- **Primary Web & Installable PWA (`apps/web`):** Next.js `^15.2.4` (`output: "standalone"`, `outputFileTracingRoot: "../../"`), `manifest.webmanifest`, Service Worker (`public/sw.js`), iOS standalone meta tags, safe-area thumb bottom navigation, and camera capture (`accept="image/*" capture="environment"`).
- **Native Mobile Companion (`apps/mobile`):** Expo SDK `^52.0.38` + React Native `0.77.1` consuming `@cutbulk/*` workspace packages directly for signed Android `.apk` releases and iOS/Android Expo Go live previews.
- **Zero-Build Internal Packages:** Each `packages/*/package.json` exports `"./src/index.ts"` directly (`transpilePackages` in `next.config.ts`), allowing instant `vitest run` and `tsc --noEmit` without stale `dist/` artifacts.

### 5-Layer Viral Reddit Billing & Abuse Shield (`$0.00` Risk)
1. **Unbilled Free-Tier AI Studio Key + `<50 ms` Deterministic Fallback:** Server `GEMINI_API_KEY` defaults to a Free-Tier AI Studio project (zero credit card attached); on `429` or missing key, Routine AI and Meal Vision fall back automatically to `compileDeterministicSplit` and `analyzeMealOfflineSmart` + browser BYOK.
2. **Authenticated-Only Server AI + Dual Token Bucket:** Anonymous/Sample Demo users consume `0` server Gemini calls; authenticated `cb_session` users are capped at `5` calls/user/day (`2/min`), `150` global calls/day, `<600 KB` request payload, and `maxOutputTokens: 900`.
3. **Cloud Run Hard Scaling Ceiling:** `--min-instances=0 --max-instances=2 --cpu=1 --memory=512Mi --cpu-throttling --concurrency=80 --timeout=25`.
4. **Firestore (`cb_*`) Zero-Amplification:** Sample Demo runs 100% client-side (`0` reads/writes); authenticated `/api/state` strips photo `data:` URLs, caps payload `<256 KB`, debounces `>= 15s`, and limits `<= 60` writes/user/day; `/api/hevy/webhook` verifies `Hevy-Signature` HMAC in memory before touching Firestore.
5. **Secrets Outside Git:** Local dev/deploy loads `/Users/Javeshg/Documents/Antigravity/secrets/cutbulk-hevy/cutbulk-hevy.env` (or GitHub Actions secrets in CI) without ever writing secrets into tracked files.

---

## 2. Strict Isolation Contract (`cb_*` vs. `ct_*`)

All storage keys and collection names MUST be imported from `CUTBULK_NAMESPACE` in `@cutbulk/shared`:

```typescript
export const CUTBULK_NAMESPACE = {
  appName: "CutBulk AI",
  cloudRunService: "cutbulk-hevy",
  firestorePrefix: "cb",
  collections: {
    kitchens: "cb_kitchens",
    users: "cb_users",
    hevyTokens: "cb_hevy_tokens",
    hevyWebhooks: "cb_hevy_webhooks",
    routineSnapshots: "cb_routine_snapshots",
    usage: "cb_usage",
  },
  localDataDir: ".cutbulk-data",
  localStorage: {
    appState: "cutbulk_hevy_state_v1",
    identity: "cutbulk_hevy_identity_v1",
    byokAi: "cutbulk_hevy_byok_v1",
    hevyDevKey: "cutbulk_hevy_dev_key_v1",
  },
  sessionCookie: "cb_session",
  headers: {
    platform: "x-cb-platform",
    userId: "x-cb-user-id",
  },
} as const;
```

---

## 3. Core Domain Schemas (`@cutbulk/shared`)

In addition to `NutrientProfileSchema`, `MealLogSchema`, `HouseholdRecipeSchema` (extended with `"protein_main" | "bowl" | "shake"` and `"grill" | "air_fry"`), `HouseholdUtensilSchema` (extended with `"shaker" | "scoop" | "meal_prep_box"`), and `HouseholdBrandSchema` (extended with `"supplement"`):

1. **`PhaseConfigSchema`**:
   - `phaseType`: `"cut" | "lean_bulk" | "recomp"`
   - `targetWeeklyRatePctBW`: number (Cut default `-0.60`, range `[-1.0, -0.25]`; Lean Bulk default `+0.25`, range `[+0.10, +0.45]`; Recomp `0.0`)
   - `plannedLiftDaysPerWeek`: integer `2..6` (default `4`)
   - `priorityMuscles`: `HevyMuscleGroup[]` (max `2`, e.g. `["chest", "shoulders"]`)
   - `proteinFloorMode`: `"lbm_scaled" | "goal_bw_scaled"`
   - `optInWorkoutShareCard`: boolean (default `false` — strictly opt-in!)
   - `startedAtDateKey`: `YYYY-MM-DD`
   - `goalWeightKg`: optional number
2. **`ScaleEntrySchema`**:
   - `{ dateKey, weightKg, leanMassKg?, fatPercent?, waistCm?, source: "hevy" | "local", syncedToHevy: boolean }`
3. **`DailyLogCompletenessSchema`**:
   - `{ dateKey, loggedKcal, status: "complete" | "partial_suspected" | "estimated" | "unlogged", userConfirmedComplete?: boolean }`
4. **`RoutineSnapshotRecordSchema`**:
   - `{ snapshotId, userId, createdAt, reason: "cut_conversion" | "bulk_conversion" | "cut_shield_trim" | "bulk_governor_add" | "ai_new_split", hevyRoutineId, preMutationRoutine: HevyRoutinePayload, diffSummary: string[], restoredAt?: string }`

---

## 4. Deterministic Mathematical Specifications (`@cutbulk/phase-engine`)

### 4.1 Gap-Aware 7-Day EWMA Scale Trend
Given chronologically sorted weigh-ins $(d_i, W_i)$ where $\Delta d_i = \max(1, \text{daysBetween}(d_{i-1}, d_i))$:
$$\alpha_i = 1 - (1 - 0.25)^{\min(\Delta d_i, 7)}, \qquad S_i = \alpha_i W_i + (1 - \alpha_i) S_{i-1} \quad (S_0 = W_0)$$
Weekly trend velocity (kg/wk and %BW/wk) uses a 7-day smoothed delta (or linear slope across available smoothed points when span $\in [4, 7]$ days):
$$v_{\text{kg/wk}} = \frac{S_t - S_{t-\Delta}}{\Delta} \times 7, \qquad v_{\%\text{BW/wk}} = \frac{v_{\text{kg/wk}}}{S_t} \times 100$$

### 4.2 Cold-Start Prior + Credibility-Blended Adaptive TDEE
1. **Basal Metabolic Rate ($\text{BMR}$):**
   - If `leanMassKg` (or `weightKg` + `fatPercent`) is available from Hevy `body_measurements`, use **Katch-McArdle**:
     $$\text{BMR} = 370 + 21.6 \cdot \text{LBM}_{\text{kg}}$$
   - Else use **Mifflin-St Jeor** ($10 W + 6.25 H - 5 A + s$, $s \in \{+5, -161, -78\}$).
   - $\text{TDEE}_{\text{prior}} = \text{BMR} \cdot M(L)$, where lifting-frequency multiplier $M(L) = 1.30 + 0.045 \cdot L$ ($L \in [2, 6]$).
2. **Partial-Log Anomaly Filter & Rolling 14-Day Expenditure:**
   - Over the trailing 14 days, each day $t$'s effective intake $\tilde{I}_t$ is:
     - `loggedKcal` if `loggedKcal >= max(1000, 0.52 * prevTdee)` OR `userConfirmedComplete === true` (counts toward $n_{\text{valid}}$).
     - Imputed as current `baseTargetKcal` (and excluded from $n_{\text{valid}}$) if `0 < loggedKcal < max(1000, 0.52 * prevTdee)` (`status = "partial_suspected"`) or `loggedKcal === 0` (`status = "unlogged"`).
   - Observed expenditure ($\rho = 7700\text{ kcal/kg}$):
     $$\text{TDEE}_{\text{obs}} = \frac{1}{14}\sum_{t=1}^{14} \tilde{I}_t - \rho \cdot \frac{S_{\text{now}} - S_{\text{now}-14}}{14}$$
   - Credibility blend $w = \text{clamp}\left(\frac{n_{\text{valid}} - 5}{9}, 0, 1\right)$:
     $$\text{TDEE}_{\text{est}} = \text{clamp}\Big(w \cdot \text{TDEE}_{\text{obs}} + (1 - w) \cdot \text{TDEE}_{\text{prior}},\; \text{TDEE}_{\text{prev}} - 250,\; \text{TDEE}_{\text{prev}} + 250\Big)$$

### 4.3 Iso-Weekly Lift-Day Carb Shift & Macro Partitioning
- Weekly average daily target:
  $$C_{\text{base}} = \max\left(C_{\text{floor}},\; \text{round}\left(\text{TDEE}_{\text{est}} + \frac{v_{\text{target, kg/wk}} \cdot 7700}{7}\right)\right)$$
- Session demand tier $m_d$ from Hevy workout muscles & tonnage:
  - **High Glycogen (`m = 1.25`, `+300 kcal`):** Primary muscles include `quadriceps`, `hamstrings`, `glutes`, or `full_body`, OR session tonnage $\ge 10{,}000\text{ kg}$.
  - **Standard Compound (`m = 1.00`, `+240 kcal`):** `chest`, `lats`, `upper_back`, `lower_back`, `traps`.
  - **Accessory / Short (`m = 0.60`, `+145 kcal`):** `shoulders`, `biceps`, `triceps`, `calves`, `abdominals`, `forearms`, or duration $< 25\text{ min}$.
- For $L$ planned weekly lift days (expected average bonus $\bar{B} = 240\text{ kcal}$) and $R = \max(1, 7 - L)$ rest days:
  - **Lift Day Today:** $C_{\text{today}} = C_{\text{base}} + B_{\text{today}} - \frac{L \cdot \bar{B}}{7}$ *(or direct zero-sum: Lift Day $= C_{\text{base}} + B_{\text{today}} \cdot \frac{R}{7}$, Rest Day $= C_{\text{base}} - \bar{B} \cdot \frac{L}{7}$, guaranteeing $L \cdot C_{\text{lift}} + R \cdot C_{\text{rest}} \equiv 7 \cdot C_{\text{base}}$!)*.
  - Let's use the exact zero-sum form:
    $$C_{\text{lift}}(m) = C_{\text{base}} + \text{round}\left(240 \cdot m \cdot \frac{7 - L}{7}\right) + \text{round}\left(240 \cdot (m - 1) \cdot \frac{L}{7}\right), \qquad C_{\text{rest}} = C_{\text{base}} - \text{round}\left(240 \cdot \frac{L}{7}\right)$$
    Notice: for $L=4, R=3, m=1.25$: $C_{\text{lift}} = C_{\text{base}} + 103 + 34 = C_{\text{base}} + 137$ vs $C_{\text{rest}} = C_{\text{base}} - 137$, making the **Lift vs. Rest Swing $= +274\text{ kcal}$ (`+60g` carbs!)** while $4(C_{\text{base}} + 103) + 3(C_{\text{base}} - 137) = 7 C_{\text{base}}$ to the exact kilocalorie!
- **Macro Partitioning:**
  1. **Protein:** Cut $= \text{round}(2.4 \cdot \text{LBM}_{\text{kg}})$ (or $2.1 \cdot W_{\text{goal}}$); Bulk/Recomp $= \text{round}(1.9 \cdot W_{\text{kg}})$, clamped to $[110, 250]\text{ g}$ (or scaled for $<55\text{ kg}$ lifters at $2.2\text{ g/kg}$).
  2. **Fat:** $\max(45, \text{round}(0.75 \cdot W_{\text{kg}}))\text{ g}$ (`9 kcal/g`).
  3. **Carbohydrates:** Remainder $\max(50, \text{round}((C_{\text{day}} - 4P - 9F)/4))\text{ g}$ — so 100% of the lift-day vs. rest-day swing channels directly into muscle glycogen!

### 4.4 Volume Landmarks & Cut Shield / Bulk Governor Matrix

| Muscle Group Bucket | Cut Maintenance / MEV (`sets/wk`) | Lean Bulk MAV (`sets/wk`) | Priority Bulk Cap (`sets/wk`) |
|---|---|---|---|
| Chest / Back (`lats` + `upper_back`) / Quads | `8 – 12` | `12 – 16` | `18` |
| Hamstrings + Glutes / Shoulders | `8 – 11` | `12 – 15` | `17` |
| Biceps / Triceps / Calves / Abs | `6 – 9` | `10 – 14` | `16` |

- **RPE-Aware Epley e1RM (working sets `type in ["normal", "failure"]`, `reps <= 12`):**
  $$\text{reps}_{\text{eff}} = \text{reps} + (\text{rpe} != \text{null} ? \max(0, \min(3, 10 - \text{rpe})) : 0), \qquad \text{e1RM} = w_{\text{kg}} \cdot \left(1 + \frac{\min(\text{reps}_{\text{eff}}, 14)}{30}\right)$$
- **Intra-Session Fatigue Drop-Off $D$:** Across working sets $1 \dots k$ ($k \ge 3$) where $w_k \ge 0.90 w_1$:
  $$D = \frac{\text{reps}_1 - \text{reps}_k}{\max(1, \text{reps}_1)}$$
- **Cut Shield Fires (`phase === "cut"`):** $\ge 2$ of `{ e1RM delta <= -3.0% on >=2 compounds, median D > 0.30, smoothed weekly rate < -0.80% BW/wk }`.
  - **Action 1 (Hevy Routine Trim):** Trims final working set (`Set k`) on exercises with $k \ge 3$ and ($D > 0.25$ or muscle weekly sets $> 10$), never below `2` working sets, keeping heavy top-set `weight_kg` & `rep_range`.
  - **Action 2 (Safe Deficit Ceiling):** Raises $C_{\text{base}}$ so target rate softens to `-0.60% BW/wk` (`+150..+250 kcal/day`).

---

## 5. Sanitized Porting Map From `CalorieTracker` (Read-Only Source)

| Source in `CalorieTracker` | Target in `cutbulk-hevy` | Required Sanitization / Upgrade |
|---|---|---|
| `packages/shared/src/index.ts` | `packages/shared/src/index.ts` | Add `CUTBULK_NAMESPACE`, phase/Hevy schemas, `"shaker"\|"scoop"\|"meal_prep_box"`, `"grill"\|"air_fry"`, `"protein_main"\|"bowl"\|"shake"`, `"supplement"`. Replace `"calorie_tracker"` prefix with `"cb"`. |
| `packages/nutrition-engine/src/foodDatabase.ts` | `packages/nutrition-engine/src/foodDatabase.ts` | Curated 42 USDA FDC items covering American, Mediterranean/Israeli, and Plant-Based athlete staples (chicken breast, sirloin steak, ground turkey, salmon, tuna, whey isolate, 0% Greek yogurt, labneh/feta, hummus, tahini, chickpeas, lentils, whole-wheat pita, quinoa, extra-firm tofu, tempeh, jasmine/brown rice, sweet potato, pasta, banana, berries, olive oil, peanut butter, avocado). |
| `packages/nutrition-engine/src/calculator.ts` | `packages/nutrition-engine/src/calculator.ts` | Keep pure deterministic cooking/serving math. **Delete** personal `createStarterAppState` (`2026-11-23`, personal household utensils/meals); replace with clean `createLifterStarterState(packId)` + add `"Close My Macros"` solver (`solveMacroGapFromPantry`). |
| `packages/habit-engine/src/index.ts` | `packages/habit-engine/src/index.ts` | Update import `@calorie-tracker/shared` -> `@cutbulk/shared`. Zero personal data inside. |
| `packages/ai-vision/src/*` | `packages/ai-vision/src/*` | Default Gemini model to `gemini-2.5-flash` (env-overridable); replace `analyzeMealDemoHousehold` hardcoded sourdough/rajma fallback with `analyzeMealOfflineSmart`; extend `DISH_SYNONYMS` with lifter foods; change OpenFoodFacts `User-Agent` to `CutBulkAI/0.1`; **rewrite unit tests from scratch using generic `athlete@example.com`** (DO NOT copy personal test fixtures). |
| `packages/storage/src/index.ts` + `apps/web/src/lib/firestoreAdmin.ts` | `packages/storage/src/index.ts` + `apps/web/src/lib/firestoreStore.ts` | Replace all `ct_*`, `.calorie-tracker-data`, and `calorie_tracker_state_v1` constants with `CUTBULK_NAMESPACE` (`cb_*`, `.cutbulk-data`, `cutbulk_hevy_state_v1`). |

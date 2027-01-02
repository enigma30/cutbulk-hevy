# UX & Product Specification — LeanLift: Cut & Bulk Coach

## 1. Product Positioning & Companion Boundary

**One-Line Promise:** *Pick a goal once. Every day LeanLift tells you what to eat, logs meal prep in seconds, and keeps your Hevy training calibrated for a cut or bulk.*

| Dimension | **Official Hevy App** *(In-Gym Execution)* | **LeanLift: Cut & Bulk Coach** *(Metabolic Goal & Nutrition Companion)* |
|---|---|---|
| **Core Role** | Live gym set checkoffs, rest timers, plate calculator, PR history, and workout feed. | Calibrates daily calorie & protein targets from BMR + activity + Hevy lift burn, logs food via USDA/OpenFoodFacts & batch Prepared Meals, and adapts weekly Hevy routine sets for Cut vs. Lean Bulk. |
| **Data Ownership** | Source of truth for completed `workouts`, `routines`, `exercise_templates`, and `body_measurements`. | Isolated `cb_*` cloud state with per-record cross-device merge (`mergeCutBulkStates`), 1-Tap Undo routine snapshots (`cb_routine_snapshots`), and portable JSON / transfer-code backups. |

---

## 2. Information Architecture: 3-Tab Minimal Shell + `?` + `⚙️`

- **Top Header:**
  - Brand mark (`LL LeanLift`)
  - **Goal Pill:** Shows `80 → 70 kg · 6m` while calibrating (`< 3` weigh-ins or `< 7` days), transitioning to `77.5 → 70 kg · 25%` once smoothed trend velocity is established, and `70 kg · Goal Reached` on completion.
  - **`?` Quick Guide:** Concise 4-card setup & workflow sheet (`How LeanLift Works`) with 1-tap `Open` actions and `Re-open Setup Wizard`.
  - **`⚙️` Settings:** Full-height sticky-header sheet with 4 sections (`Goal` · `Foods` · `Hevy` · `Data`), matte card surface on both Web and iOS/Android, and green status indicator when Hevy is connected.
- **Floating 3-Tab Bottom Dock (`320px`-safe):** **`Today`** | **`Plan`** | **`Progress`**.

---

## 3. Screen-by-Screen UX Specification

### 3.1 Guided 3-Step Onboarding (`1 · Goal` → `2 · Training` → `3 · Foods`)
1. **`1 · Goal`:** `KG` / `LBS` toggle (`Ft` / `In` height in `LBS`), optional **Connect Hevy** card (persisting draft state across OAuth redirects and recalculating preset target weight from imported Hevy bodyweight), 3 presets (`Cut`, `Lean Bulk`, `Maintain`), `Current`, `Goal`, `Months`, `Age`, `Height`, `Sex`, `Daily Activity` (`Desk`, `Light`, `Active`, `Very Active`), and muscle-safe weekly pace summary.
2. **`2 · Training`:** `Lift Days (M T W T F S S)` + `Session Cap (45m / 60m / 75m)` + live `2×2` preview (`Est. BMR`, `Target Protein`, `Lift Day Target`, `Rest Day Target`) matching `Today` to the exact calorie.
3. **`3 · Foods`:** Starter inventory cards (`Global Staples`, `Mediterranean`, `Plant-Based`, `Empty` — seeded with `cookedToday: false` so zero fake pins appear on Day 1) + optional 1-tap **My Bowls & Containers** presets (`300ml`, `450ml`, `750ml`, `700ml` or custom `ml`) -> **`Start Plan`**.

### 3.2 Tab 1 — `Today` & Single `"+ Log"` Sheet
1. **Hero Energy Card (Self-Reconciling):**
   - Primary figure: **`1,933 kcal left`** (or **`120 kcal over`**) alongside `204 / 2,137 eaten` and `‹ Today ›` date stepper.
   - Single tappable equation line: `Target 2,137 = Burn 2,560 (Base 2,288 + Lift 272 planned) − Cut 423`. Tapping opens **"How this is calculated"** (`Est. BMR`, `Non-workout NEAT`, `Planned vs. Synced Hevy Lift Burn`, `Extra Cardio`, `Goal Delta`).
   - Three macro progress tiles (`Protein`, `Carbs`, `Fat`).
   - Non-redundant **Coach Line**: rendered only when `coachInsight.showOnToday` is true (earned shoutouts or course-correction nudges).
2. **Collapsible 1-Line `Setup X/4` Bar:**
   - Compact bar (`Setup 1/4 · Next: ...`) expanding to 4 real-action milestones (`Goal & BMR`, `Hevy or Weekly Plan`, `User-Created/Pinned Meal or Stocked Pantry Food`, `First Logged Meal`). Disappears at `4/4` or when dismissed (`✕`).
3. **Deduplicated Quick-Log Chips & Slot-Grouped Meals:**
   - Date-scoped **`Prepared Today`** pins (`cookedToday && cookedTodayDate === activeDateKey`, expiring automatically tomorrow) take priority and never duplicate in **`★ Favorites & Recents`** or **`↻ Repeat Yesterday`**.
   - Each meal slot header (`Breakfast`, `Pre-Lift`, `Lunch`, `Post-Lift`, `Dinner`, `Snack`) includes a subtle `+ Add` action; end-of-day **`Logged everything?`** (`✓ Yes` / `Not all`) protects adaptive TDEE from partial logs.
4. **Sticky `"+ Log"` Primary Action -> Full-Height 4-Tab Logging Sheet:**
   - **`Search`:** Auto-focused live `/api/food-search` (local USDA + USDA FoodData Central + OpenFoodFacts) with **two-line result rows** (Line 1: full food name; Line 2: `source · serving · kcal · P` + `★`) and bottom `Quick Add` fallback.
   - **`Prepared`:** Saved batch recipes + **`+ New Prepared Meal`** builder with **Upload Prep Photo / Paste Recipe Text** auto-fill (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`), optional saved Bowl/Container yield link, explicit field labels, inline `−` / `+` ingredient gram steppers, and live per-serving preview.
   - **`Photo / Scan`:** Meal photo vision (`/api/analyze-meal` with non-linear tapered-bowl geometry & reference bowl/recipe grounding + `$0` offline smart fallback), camera barcode scanning (`expo-camera` on iOS/Android), and Draft Review custom bowl fill pills (`½ · ¾ · Full · 1.5×`).
   - **`Quick kcal`:** **`📷 Label Photo` OCR** (`/api/parse-label` on Web & Mobile) + `"Save to Pantry"` toggle + labeled manual macro entry with Atwater `4P + 4C + 9F` auto-calorie estimation.
5. **Activity & Burn Sheet:**
   - Dedicated sheet with `Cancel`, Compendium net-MET / speed-aware distance burn, inline kcal override (`✎`), duplicate Hevy-cardio warning, and bottom toast with **5-second `Undo`** on deletes.

### 3.3 Tab 2 — `Plan`
- **`Mon..Sun` 7-Day Strip:** Displays scheduled Lift Days (`●`), Rest Days (`–`), completed Hevy workouts (`✓`), and per-day calorie targets.
- **Plain-Language Sessions & Hevy Link:** Shows `"Upper A · Push & Pull"`, `"Cut · Keep strength · 12 sets · ~41m"`, and `"Sends to Hevy as: <Routine Title>"`. Offline `Log Burn` uses the same `estimatePlannedLiftBurnKcal` formula as `Today`.
- **Rest Day Card:** Shows rest-day `kcal`, `protein (g)`, and `8k–10k steps & recovery` guidance.
- **Safe Hevy Sync:** Preserves warmups, programmed weights, supersets, and user `pinned_notes`, backs up pre-mutation JSON in `cb_routine_snapshots`, supports `Sync All N Lift Days`, and offers a replacement picker on Free Hevy accounts (`4`-routine limit).

### 3.4 Tab 3 — `Progress`
- **Calibration Honesty:** Shows **`Calibrating · Day N/7`** until `>= 3` weigh-ins span `>= 7` days (never premature `"On pace"` on Day 1).
- **Weight Trend vs. Plan Chart:** Clean left y-axis labels, dashed planned trajectory vs. solid 7-day EWMA trend, weekly rate comparison (`Actual −0.40 kg/wk vs −0.38 planned`), and plain **`Check in weight`** inline input (`upsertBodyWeightSafe` to Hevy).
- **Strength & Muscle Retention Card:** Derives multi-session Epley e1RM retention % across top compound lifts (`Squat`, `Bench Press`, `Romanian Deadlift`, `Barbell Row`) directly from synced `hevyWorkouts` (`101% · Muscle Protected`, `Baseline Logged`, or `Protect Strength` alert).
- **Daily Calorie Balance (Deficit / Excess) Chart (`7d` | `14d`):** Compares logged food intake against total daily burn (`Base BMR/NEAT + Synced Hevy Workout Burn + Extra Cardio`), plotting diverging bars below `0` for **Deficit (`−kcal`)** and above `0` for **Excess (`+kcal`)** against a dashed `Goal` reference line, keeping unlogged days neutral (`—`), and showing a tap-to-inspect day equation (`Intake − Burn (Base + Hevy) = Net`).
- **7-Day Compliance Strip:** Counts every day with logged food (`✓` on target, `○` partial, `●` over, `–` unlogged) with legend and tap-to-inspect navigation.

### 3.5 Full-Height `⚙️ Settings` (`Goal` · `Foods` · `Hevy` · `Data`)
- Sticky header (`Settings` + `✕`) across 4 sections:
  - **`Goal`:** Current weight check-in, timeline/BMR editor, `KG`/`LBS`, Light/Dark theme, Quick Guide.
  - **`Foods`:** Prepared Meals CRUD + Pantry Foods CRUD (live `/api/food-search` `+ Stock`, UPC/EAN barcode lookup/camera, Web Label Photo OCR, labeled `Serving (g)` manual form; search state clears on close).
  - **`Hevy`:** Connect/Sync/Disconnect (`Connected @user · synced HH:MM`) + 1-Tap Undo routine backups.
  - **`Data`:** Export JSON Backup, Copy/Import Transfer Code (non-Hevy cross-device portability), `/privacy` & `/terms`, and two-step **`Confirm Reset`** local data erase.

---

## 4. Visual Tokens ("Clean Editorial Matte — Paper & Graphite")

- **Light Paper:** Canvas `#F6F5F2`, Card `#FFFFFF`, Subtle `#EFECE6`, Ink `#18181B`, Border `#E4E2DC`.
- **Matte Graphite Dark:** Canvas `#111214`, Card `#181A1E`, Subtle `#22252A`, Ink `#F4F4F5`, Border `#2B2E35`.
- **Functional Accents (Zero Neon / Zero AI Gradients):** Protein Terracotta `#C94A38`, Carbs Ochre `#D4842A`, Fat Slate `#5C6B7D`, Hevy Link Blue `#1C7ED6`, Forest Green `#2E7D32`.
- **Bottom Toast & Safe Area:** All toasts (including `5s Undo`) anchor above the bottom dock (`bottom: 72px + safe-area-inset-bottom`) so top navigation is never obscured.

# CutBulk AI — Onboarding, Setup & Critical User Journeys (CUJ) Guide

CutBulk AI is a **complementary nutrition & metabolic routine companion for Hevy lifters** across Web PWA, iOS, and Android. You continue logging live gym sets and rest timers inside the official **Hevy** app while CutBulk calibrates your daily calorie/macro targets, adapts your weekly lifting volume for fat loss (**Cut**) or muscle gain (**Lean Bulk**), and logs meals in seconds without custom utensil calibration.

---

## 1. Information Architecture (3 Tabs + `?` Guide + `⚙️` Settings)

```mermaid
flowchart LR
    OB["3-Step Guided Onboarding\n1. Goal & BMR\n2. Lift Week & Hevy\n3. Foods & Prepared Meals"]
    Today["Tab 1 · Today\nSetup Checklist · Energy Ledger\nMeals · Activity & Burn"]
    Plan["Tab 2 · Plan\nMon–Sun Lift/Rest Strip\nHevy Routines · + New Routine"]
    Progress["Tab 3 · Progress\nWeight Trend vs. Plan Chart\n7-Day Compliance · Quick Check-In"]
    Gear["⚙️ Settings & ? Quick Guide\nGoal · Foods (Prepared + Pantry) · Hevy"]

    OB --> Today
    Today <--> Plan
    Plan <--> Progress
    Today -.-> Gear
```

- **Top Header:** Brand mark + **Goal Progress Pill** (`80 → 70 kg · 6m` or `77.5 → 70 kg · 25%`, tap to check in weight or edit goal) + **`?` Quick Guide** + **`⚙️` Settings** (green status dot when Hevy is connected).
- **Bottom Dock (`320px`-safe):** **`Today`** | **`Plan`** | **`Progress`**.

---

## 2. Onboarding & First-Day Setup CUJs

### `CUJ-01` — 3-Step First-Run Goal & Setup Wizard (~20 Seconds)

1. **Step 1 of 3 — Goal & Baseline (`Goal & BMR`):**
   - Switch between **`KG`** (cm) and **`LBS`** (`Ft` / `In`) at the top right.
   - *(Optional)* Tap **Connect Hevy**: your in-progress onboarding draft is persisted locally before redirecting to Hevy OAuth (`hevy.com/oauth/authorize` on Web or `cutbulk://auth` deep-link on iOS/Android). Returning from Hevy automatically imports your latest `body_measurements` weight, workouts, and saved routines, and recalculates your target weight to preserve your chosen preset (`Cut`, `Lean Bulk`, or `Maintain`).
   - Pick a Goal Preset (**Cut**, **Lean Bulk**, or **Maintain**) or enter custom **Current Weight**, **Goal Weight**, **Months**, **Age**, **Height**, **Sex**, and **Daily Activity** (*Desk*, *Light*, *Active*, *Very Active*).
   - Review the live weekly rate and muscle-safe pace indicator (`[-1.0% BW/wk, +0.55% BW/wk]`).
2. **Step 2 of 3 — Weekly Training & Lift-Day Fuel (`Training & Hevy`):**
   - Select your scheduled **Lift Days (`M T W T F S S`)** and **Session Cap (`45m` | `60m` | `75m`)**.
   - Review your live **Est. BMR**, **Lift Day** calorie target (pre-credited with planned lifting recovery carbs so morning targets never jump mid-day), **Rest Day** calorie target, and **Target Protein**.
3. **Step 3 of 3 — Kitchen & Food Inventory Seed (`Foods & Meals`):**
   - Pick a utensil-free starter inventory:
     - **Global Staples** (*Chicken, Greek yogurt, eggs, oats, rice, whey + prepared meals*)
     - **Mediterranean** (*Grilled chicken, shakshuka, hummus, salmon, feta + prepared meals*)
     - **Plant-Based** (*Tofu, lentils, tempeh, chickpeas, oats, plant protein + prepared meals*)
     - **Start Empty** (*Clean slate — search USDA FoodData Central & OpenFoodFacts live or add your own meals*)
   - Tap **`Start Plan`** to enter **`Today`**.

---

### `CUJ-02` — Day-1 Getting Started Checklist & `?` Quick Guide

- **Interactive `Getting Started (X/4)` Card on `Today`:**
  - Appears automatically for new users until all 4 milestones are completed or dismissed (`✕`):
    1. **Goal & BMR calibrated** (`✓` complete after onboarding; tap `Edit` anytime)
    2. **Connect Hevy or review Weekly Plan** (`Connect` / `Open Plan →`)
    3. **Stock a Prepared Meal or Pantry Food** (`+ Prepared` / `Foods →`)
    4. **Log your first meal today** (`+ Food`)
- **In-App `?` Quick Guide Sheet:**
  - Tap **`?`** in the header (or **`Setup & Quick Guide`** inside `⚙️ Settings`) at any time to view concise 1-screen setup cards for **Goal & Burn**, **Prepared Meals & Food API**, **Hevy Routines**, and **Progress**, each with a 1-tap **`Open →`** shortcut and **`Re-run Onboarding Wizard`**.

---

### `CUJ-03` — Stocking Pantry Foods via Generic Food API, Barcode, or Label OCR

Open **`⚙️ Settings -> Foods -> Pantry Foods`** (or star `★` any food in `Today -> + Food`):
1. **Live Generic Food Inventory Search (`/api/food-search`):** Type any whole food or grocery brand (e.g., `"ground bison"`, `"Fairlife milk"`, `"Chobani"`, `"sourdough"`). Queries local verified USDA staples, **USDA FoodData Central**, and **OpenFoodFacts** in parallel; tap **`+ Stock`** to save directly to your offline Pantry.
2. **UPC / EAN Barcode Lookup (`/api/lookup-barcode`):** Enter a package barcode and tap **`Lookup`** to pre-fill serving grams, calories, and macros from OpenFoodFacts.
3. **Nutrition Label Photo OCR (`/api/parse-label`, Web PWA):** Tap **`Label Photo`** to extract per-serving macros from a nutrition facts photo.
4. **Manual Entry with Atwater `4/4/9` Guard:** Enter `Name`, `Serving (g)`, and `P / C / F`; calories auto-fill from `4P + 4C + 9F` (and warn if typed calories diverge by `> 25%`).

---

### `CUJ-04` — Creating `"Meals We Prepare"` (Batch Recipes Without Custom Utensils)

Tap **`+ Prepared Meal`** (`+ Prepared` on Mobile) on `Today -> Meals` or inside **`⚙️ Settings -> Foods -> Prepared Meals`**:
1. Enter **Meal Name** (e.g., *Weeknight Turkey Chili*, *Chicken & Quinoa Meal Prep*).
2. Choose **Cooking Method** (*Grill*, *Air Fry*, *Bake*, *Saute*, *Boil*, *No Cook*) and **Servings Made** (e.g., `4` servings — no bowl/utensil ml measurements needed).
3. Search ingredients via the **Generic Food Inventory API** (`/api/food-search`), pick unit (`g`, `cup`, `tbsp`, `piece`, `scoop`), add to the batch, and adjust any ingredient quantity inline with **`−` / `+`**.
4. Review the live deterministic **Per-Serving (`1 of N`) & Batch Macro Preview** (`kcal · P · C · F`).
5. Keep **`✓ Prepared Today`** active so the meal pins to the top of `Today -> Meals` for 1-tap daily logging, then tap **`Save & Log 1 Serving`** or **`Save Only`**.

---

## 3. Daily Tracking & Coaching CUJs

### `CUJ-05` — Fast Daily Meal Logging & End-of-Day Completeness (`Today`)

- **1-Tap Logging (`< 3 seconds`):**
  - Tap any green-dot **`Prepared Today`** chip to log `1 serving` into the active meal slot.
  - Tap **`★ Favorites & Recents`** chips or **`↻ Repeat Yesterday`** when eating recurring meals.
- **Search, Smart Describe & Photo Drafts:**
  - **`+ Food`:** Unified live search across Prepared Meals, Saved Pantry Foods, and USDA/OpenFoodFacts (`/api/food-search`), plus a bottom **`Quick Add "<query>"`** (`kcal` + `P`) fallback so no search ever hits a dead end.
  - **`📷 Photo` (Web) / `Describe` (Mobile):** Upload a meal photo or type a multi-item phrase (`"2 eggs + 150g greek yogurt + 1 banana"`) to build an editable multi-item draft.
  - **Draft Composer:** Adjust `servings` or `g`, set `HH:MM` meal time, tap learned **Companion Suggestions** (`+ Add ...`), or apply a free-form text tweak (`"1.5 servings, no banana"` -> `Apply`) before tapping **`Log Meal`**.
- **Inline Edit & Partial-Log TDEE Protection:**
  - Tap **`✎`** on any logged meal to change its meal slot, rescale portions, or delete items.
  - At the bottom of `Meals`, answer **`Logged everything?`** (`✓ Yes` confirms a true low-calorie day; `Not all` adds the date to `incompleteLogDateKeys` so partial logging never drags down your adaptive TDEE).

---

### `CUJ-06` — Weekly Routine Planning & Hevy Sync (`Plan`)

1. Open **`Plan`** to view your **`Mon..Sun` 7-Day Strip** showing scheduled Lift Days (`●`), Rest Days (`–`), completed Hevy workouts (`✓`), and each day's exact calorie target.
2. Tap **`Lift Days`** to toggle training weekdays or change your session cap (`45m` / `60m` / `75m`).
3. **Choose or Build Routines:**
   - **Synced Hevy Routines:** Automatically surfaced as chips when Hevy is connected; adjusting working sets (`−` / `+`) preserves warmup sets, programmed weights, supersets, and your personal Hevy notes while saving a 1-Tap Undo backup snapshot (`cb_routine_snapshots`).
   - **Suggested Lift-Day Split:** Calibrated to 48-hour muscle recovery and your active phase (**Cut MEV** heavy top sets vs. **Lean Bulk MAV** progressive volume).
   - **`+ New` Manual Routine:** Build a custom session from scratch using the verified Hevy exercise catalog.
4. **Sync Actions:**
   - **Connected to Hevy:** Tap **`Sync Routine to Hevy`** (single session) or **`Sync All Lift Days`** (pushes your weekly split in one action; automatically offers a replacement picker if a Free Hevy account hits Hevy's 4-routine cap).
   - **Without Hevy:** Tap **`Connect Hevy to Send Routine`**, **`Save Local Draft`**, or **`Log Burn`** to credit the session's energy expenditure locally.

---

### `CUJ-07` — Activity Burn, Auto-Sync & Duplicate Cardio Guard (`Today`)

- **Automatic Hevy Sync:** Foregrounding the app (after `> 60s`) or pulling down to refresh on Mobile silently syncs completed Hevy workouts and `body_measurements` weigh-ins, replacing `Planned Lift +X kcal` with actual net lifting burn (`analyzeHevyWorkoutEnergy`, zero BMR double-counting).
- **Extra Cardio & Editable Burn:** Tap **`+ Log`** under `Activity & Burn` to log `Run`, `Walk`, `Cycle`, `Swim`, `HIIT`, or `Sports` (with speed-aware distance support in `km`), or tap **`✎`** on any Hevy workout or cardio row to override its kcal burn directly. If cardio was already logged inside a Hevy workout on the same day, CutBulk displays a duplicate-burn notice.

---

### `CUJ-08` — Checking Pace, Weigh-Ins & Plan Adjustments (`Progress`)

1. Open **`Progress`** to compare your **solid smoothed 7-day EWMA weight trend** against your **dashed straight planned trajectory** (`Start` | `Trend` | `Goal`).
2. **Weight Sync & Inline Check-In:** Weight imports automatically from Hevy (`GET /v1/body_measurements`), or tap **`Check in`** directly on `Progress` (or in `⚙️ Settings -> Goal`) to log today's scale weight (which safely upserts back to Hevy without overwriting body-fat or waist fields).
3. **Transparent Target Adjustments & 7-Day Strip:** When real TDEE shifts your daily target by `>= 75 kcal`, an explicit card explains the change with **`Extend +N wks`** or **`Keep Date`** options. Tap any day in the **7-Day Compliance Strip** (`✓` on target, red dot over, ring partial, `–` unlogged) to jump straight to `Today` for that date.

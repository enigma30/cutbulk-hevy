# CutBulk AI — Onboarding, Setup & Critical User Journeys (`CUJ-01` – `CUJ-12`)

CutBulk AI is a **complementary nutrition & metabolic routine companion for Hevy lifters** across Web PWA, iOS, and Android. Live gym set checkoffs and rest timers stay inside the official **Hevy** app while CutBulk calibrates your daily calorie/macro targets, logs food in seconds without custom utensil calibration, and keeps your weekly Hevy training volume matched to a **Cut**, **Lean Bulk**, or **Maintenance** phase.

---

## 1. Information Architecture (3 Tabs + Sticky `+ Log` + `?` + `⚙️`)

```mermaid
flowchart TD
    OB["3-Step Guided Onboarding\n1. Goal & BMR · 2. Lift Week · 3. Foods"]
    Today["Tab 1 · Today\nHero Reconciling Equation · 1-Line Setup Bar\nQuick Chips · Slot Meals · Activity"]
    LogSheet["Full-Height '+ Log' Sheet\nSearch · Prepared · Photo/Scan · Quick kcal"]
    Plan["Tab 2 · Plan\nMon–Sun Lift/Rest Strip\nHevy Routines · + New Routine"]
    Progress["Tab 3 · Progress\nCalibration / Pace Badge · Trend vs. Plan Chart\n7-Day Compliance · Check in weight"]
    Settings["⚙️ 4-Tab Settings & ? Quick Guide\nGoal · Foods · Hevy · Data & Privacy"]

    OB --> Today
    Today -->|"+ Log / + Add"| LogSheet
    Today <--> Plan
    Plan <--> Progress
    Today -.-> Settings
```

---

## 2. Onboarding & Setup CUJs (`CUJ-01` – `CUJ-06`)

| CUJ | Journey | Key Guarantees & Verification Criteria |
|---|---|---|
| **`CUJ-01` · First-Run 3-Step Wizard** | `1 · Goal` → `2 · Training` → `3 · Foods` → `Start Plan` | Step 2 live preview (`Est. BMR`, `Target Protein`, `Lift Day`, `Rest Day`) matches `Today` on the same weekday to the exact calorie. Draft persists across page reloads and Hevy OAuth redirects (`cutbulk_hevy_onboarding_draft_v1`), and importing Hevy bodyweight recalculates preset target weight so a `Cut` never flips into a `Bulk`. |
| **`CUJ-02` · Connect Hevy OAuth** | Onboarding or `⚙️ -> Hevy -> Connect Hevy` | Lands back on the active screen (`/?hevy_connected=1` on Web, `cutbulk://auth` on iOS/Android), imports `body_measurements`, `workouts`, and `routines`, shows `Connected @user · synced HH:MM`, and handles OAuth cancel (`?hevy_error=...`) non-destructively. |
| **`CUJ-03` · Day-1 1-Line Setup Bar** | `Setup X/4 · Next: ...` on `Today` + `?` Quick Guide | Collapses into a 1-line bar that expands on tap. Items tick **only** on real user actions (`hasUserStockedFoodOrMeal` ignores starter-pack defaults). Auto-hides at `4/4` or when dismissed (`✕`) and can be restored from `? Quick Guide`. |
| **`CUJ-04` · Stocking Pantry Foods** | `⚙️ -> Foods -> Pantry Foods` | Stock items in 1 tap via live `/api/food-search` (`+ Stock`), UPC/EAN barcode lookup (`Lookup` or mobile `expo-camera` scanner), Web `Label Photo` OCR (`/api/parse-label`), or labeled manual macro fields (`Serving (g)`, `kcal`, `P`, `C`, `F` with Atwater `4/4/9` check). Search state resets cleanly on sheet close. |
| **`CUJ-05` · Creating Prepared Meals** | `+ Log -> Prepared -> + New` (or `⚙️ -> Foods`) | Explicit field labels (`Meal Name`, `Cooking Method`, `Servings`, `Ingredient Search`, `Qty`, `Unit`), inline `−` / `+` gram steppers on added ingredients, live per-serving macro preview, clear disabled-state hint, and date-scoped **`Prepared Today`** pins (`cookedTodayDate === activeDateKey`, expiring automatically tomorrow). |
| **`CUJ-06` · Cross-Device Sync & Backup** | Sign into Hevy on Web + Mobile, or use `⚙️ -> Data` | Both Web and Mobile pull `GET /api/state` on launch/foreground, merge per record (`mergeCutBulkStates`) respecting `deletedRecordIds` tombstones (zero data loss!), debounce `POST /api/state` by `15s` within the `60/day` budget, and offer `$0` **Export JSON / Transfer Code** portability in `⚙️ -> Data` for users without Hevy. |

---

## 3. Core Daily Loop CUJs (`CUJ-07` – `CUJ-12`)

| CUJ | Journey | Key Guarantees & Verification Criteria |
|---|---|---|
| **`CUJ-07` · 1-Tap Repeat Meal Log** | Tap `Prepared Today`, `★ Favorites`, or `↻ Repeat Yesterday` | Logs into the time-inferred meal slot in **1 tap** with a bottom **5-second `Undo`** toast. Quick-log chips are deduplicated so `Prepared Today` items never repeat in `★ Favorites & Recents`. |
| **`CUJ-08` · Logging a New Food** | Tap sticky **`+ Log`** (or slot `+ Add`) → `Search` / `Photo / Scan` / `Quick kcal` | Full-height Logging Sheet with **two-line search result rows** (no mid-page clipping), bottom `Quick Add` fallback, mobile camera barcode/photo support, and Draft Review (`qty`, `unit`, `HH:MM` time, free-form text tweak, companion chips -> `Log Meal`). |
| **`CUJ-09` · Editing & Deleting Meals** | Tap `✎` or `🗑` on any logged meal | Inline edit adjusts slot, portion, or items for that date only. Every delete (meal, recipe, pantry food, activity) shows a bottom **5-second `Undo`** toast, and two-step **`Confirm Reset`** guards `Reset Local Data`. |
| **`CUJ-10` · Workouts & Cardio Burn** | Hevy auto-sync or `Activity -> + Log` | Hero equation (`Target = Burn (Base + Lift planned) − Cut`) reconciles to the calorie (`displayBurnKcal`), swapping planned lift pre-credit for actual net Hevy burn once synced. `Today` and `Plan` share a single lift-burn estimator (`estimatePlannedLiftBurnKcal`). Activity sheet includes `Cancel` and duplicate-cardio detection. |
| **`CUJ-11` · Weekly Plan → Hevy** | `Plan` → weekday (`Mon..Sun`) → `Sync Routine to Hevy` / `Sync All Lift Days` | Plain-language titles (`Upper A · Push & Pull`, `Cut · Keep strength`), explicit `"Sends to Hevy as: <Routine>"` line, rest-day targets (`kcal`, `protein`, `8k–10k steps`), non-destructive warmup/weight/notes preservation with 1-Tap Undo snapshots, and Free-tier 4-routine replacement picker. |
| **`CUJ-12` · Progress & Weight Check-In** | `Progress` → `Check in weight` | Counts every day with food logged in `7d Avg` & `N/7 days logged` (`○` partial until confirmed). Displays **`Calibrating · Day N/7`** (and hides header `%`) until `>= 3` weigh-ins span `>= 7` days, shows weekly rate vs. plan, clean left y-axis labels, compliance legend, and explicit `Target adjusted` cards. |

# LeanLift: Cut & Bulk Coach — Onboarding, Setup & Critical User Journeys (`CUJ-01` – `CUJ-16`)

LeanLift: Cut & Bulk Coach is a **complementary nutrition & metabolic routine companion for Hevy lifters** across Web PWA, iOS, and Android. Live gym set checkoffs and rest timers stay inside the official **Hevy** app while LeanLift calibrates your daily calorie/macro targets, lets you upload food preparations, nutrition labels, and optional custom bowl sizes, monitors compound strength retention, and plots your daily calorie deficit or excess (`Food Intake − (Base BMR/NEAT + Hevy Workout Burn + Cardio)`).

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
| **`CUJ-01` · First-Run 3-Step Wizard** | `1 · Goal` → `2 · Training` → `3 · Foods & Bowls` → `Start Plan` | Step 2 live preview (`Est. BMR`, `Target Protein`, `Lift Day`, `Rest Day`) matches `Today` on the same weekday to the exact calorie. Step 3 offers starter pantries + optional 1-tap **Custom Bowl / Container presets** (`300ml`, `450ml`, `750ml`, `700ml` or custom `ml`). Draft persists across reloads and Hevy OAuth redirects (`cutbulk_hevy_onboarding_draft_v1`). |
| **`CUJ-02` · Connect Hevy OAuth** | Onboarding or `⚙️ -> Hevy -> Connect Hevy` | Lands back on the active screen (`/?hevy_connected=1` on Web, `cutbulk://auth` on iOS/Android), imports `body_measurements`, `workouts`, and `routines`, shows `Connected @user · synced HH:MM`, and handles OAuth cancel (`?hevy_error=...`) non-destructively. |
| **`CUJ-03` · Day-1 1-Line Setup Bar** | `Setup X/4 · Next: ...` on `Today` + `?` Quick Guide | Collapses into a 1-line bar that expands on tap. Items tick **only** on real user actions (`hasUserStockedFoodOrMeal` ignores starter-pack defaults). Auto-hides at `4/4` or when dismissed (`✕`) and can be restored from `? Quick Guide`. |
| **`CUJ-04` · Stocking Custom Foods & Bowls** | `+ Log -> Quick kcal` or `⚙️ -> Foods` | Stock custom foods via live `/api/food-search` (`+ Stock`), UPC/EAN barcode camera/lookup, **Nutrition Label Photo OCR** (`/api/parse-label` on both Web & Mobile), or manual macros (`Atwater 4/4/9`). Calibrate **Custom Bowls & Containers** (`ml` / `cups` or `📷 Bowl Photo` `/api/estimate-bowl`). |
| **`CUJ-05` · Uploading Food Preparations** | `+ Log -> Prepared -> + New` (or `⚙️ -> Foods`) | Upload a **Prep Photo** or paste recipe text (`/api/parse-prep` + `$0` `parseFoodPrepTextOffline`) to auto-extract ingredients, cooking method, and servings; link an optional serving bowl/container (`defaultUtensilId`); tweak with `−` / `+` gram steppers; and pin **`Prepared Today`** (`cookedTodayDate === activeDateKey`, expiring tomorrow). |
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
| **`CUJ-12` · Progress, Strength Guard & Deficit Chart** | `Progress` → `Strength & Muscle Retention` + `Daily Calorie Balance (7d / 14d)` & `Check in weight` | Tracks multi-session compound e1RM retention % (`Squat`, `Bench`, `Row`, `RDL`), plots daily **Calorie Deficit (`−kcal`) or Excess (`+kcal`)** (`Food Intake − (Base BMR/NEAT + Hevy Workout Burn + Cardio)`) as diverging bars around `0 kcal` with a dashed `Goal` line and muted `—` ticks on unlogged days, alongside `Calibrating · Day N/7`, EWMA `Weight Trend vs. Plan`, and 7-day compliance. |
| **`CUJ-16` · Cold-Visitor Sample Preview & Share Card** | Onboarding `Preview 14-Day Sample Cut` + `Today -> Share Card` + `+ Log -> Close Remaining Macros` | Loads a realistic 14-day global-lifter cut purely in memory (never overwriting local/cloud user data) with 1-tap `Start My Plan` exit, offers 1-tap `"Close Remaining Macros"` pantry combos, and previews/downloads/attaches `800×800` `LeanLift` workout summary PNG cards. |

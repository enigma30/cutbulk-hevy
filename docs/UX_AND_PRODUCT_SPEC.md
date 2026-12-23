# UX & Product Specification — AI Cut & Bulk Routine Autopilot for Hevy

## 1. Product Positioning & Brand Naming

### 1.1 Reframing the Core Value Proposition
"HevyFuel" undersold half of the product by sounding like a passive calorie diary, and starting a third-party app name with `"Hevy..."` blurs brand identity in hackathon judging.

The true core of Entry #1 is **AI that creates and maintains a lifter's coupled Cut or Bulk routine across both Hevy workouts and daily nutrition**:
1. **Training Side (Hevy Routines):** Creates or converts Hevy routines for **Cut (Strength Preservation / Minimum Effective Volume)** vs. **Lean Bulk (Hypertrophy Volume Allocation)**, and continuously maintains set volume as real workout recovery data arrives via Hevy webhooks.
2. **Nutrition Side (Scale-Calibrated Fuel Routine):** Maintains true TDEE from Hevy's 7-day smoothed bodyweight trend, shifts recovery carbs onto heavy Hevy lift days, and makes hitting daily protein/calorie targets take `<10 seconds` per meal.

### 1.2 Boundary Between Our Two Hackathon Entries (Zero Overlap)

| Dimension | Entry #1: **PhaseLock** *(Best Utility)* | Entry #2: **GymTwin** *(Best AI & Agents)* |
|---|---|---|
| **Core Problem** | *"How should my weekly sets, daily calories, and lift-day carbs adjust so I lose fat without losing strength (or bulk without getting fat)?"* | *"Which exercises and exact machine pin weights work in THIS physical room right now, and how do I track chained multi-lift complexes in Hevy?"* |
| **Primary AI Loop** | **Metabolic Phase Coach:** Builds Cut/Bulk Hevy routine splits, monitors e1RM + fatigue drop-off vs. scale weight velocity, trims/adds sets + calibrates TDEE & meal macros. | **Spatial Hardware & Movement Agent:** 30s Gemini video gym/stack scanner, `10-lb` pin double-progression compiler, and custom `POST /v1/exercise_templates` complex studio. |
| **Hevy Endpoints Highlighted** | `OAuth`, `webhooks`, `GET/POST/PUT /v1/routines`, `POST /v1/routine_folders`, `GET /v1/exercise_history/{id}`, `GET/POST/PUT /v1/body_measurements`, `POST /v1/workouts/{id}/images` | `OAuth`, `webhooks`, `POST /v1/exercise_templates`, `GET/PUT /v1/routines/{id}`, `GET /v1/workouts` |

### 1.3 Top 5 Name Candidates (Replacing "HevyFuel")

| Rank | Name | Tagline | Proposed Repo Slug | Why It Works |
|---|---|---|---|---|
| **1 (Recommended)** | **PhaseLock** | *AI Cut & Bulk Routine Autopilot for Hevy* | `phaselock-hevy` | Lifters train in **phases** (Cut, Bulk, Recomp). Conveys locking in your phase routine, weekly rate, and strength (*Cut Shield*). Pairs cleanly with `GymTwin`. |
| **2** | **CutBulk AI** | *Smart Cut & Bulk Routine Coach for Hevy* | `cutbulk-hevy` | Instant 2-second comprehension for `r/Hevy` Community Choice voters and hackathon judges. |
| **3** | **MassGuard** | *Cut Shield & Lean Bulk Autopilot for Hevy* | `massguard-hevy` | Speaks directly to every lifter's #1 fear (losing muscle/strength on a cut) and #1 goal (lean mass). |
| **4** | **RecompPilot** | *Synced Lifting Volume & Macro Autopilot* | `recomppilot-hevy` | Strong MacroFactor-meets-RP-Hypertrophy "Autopilot" framing across cuts, bulks, and recomps. |
| **5** | **MacroLift** | *Phase-Matched Hevy Routines & Daily Fuel* | `macrolift-hevy` | Explicitly bridges Macros + Lifting routines in two syllables. |

---

## 2. Primary User Personas & Jobs-to-Be-Done

1. **The Cutting Lifter ("Protect My Bench & Squat"):**
   - Wants to drop `0.5–0.75%` bodyweight/week for 8–12 weeks without watching their Hevy e1RM plummet.
   - Needs their 4-set bulk routine converted into a crisp 2–3 set heavy-tension Cut routine in Hevy, automatic carb bumps on heavy Leg/Back days, and an early-warning *Cut Shield* before overtraining costs muscle.
2. **The Lean Bulker ("Grow Muscle, Not Waistline"):**
   - Wants a controlled `+0.2–0.35%` bodyweight/week surplus where extra recovery capacity is systematically channeled into `+1–2` extra hypertrophy sets on priority muscles in Hevy.
3. **The Time-Pressed Hackathon Judge ("Show Me Magic in 15 Seconds"):**
   - Clicks the live URL on a laptop. Needs **both** a 1-click **30-Day Interactive Judge Demo** (with live Cut Shield / Leg-Day Webhook / Routine Diff simulation) **and** a 1-tap **Connect with Hevy (OAuth)** flow to test on their real Hevy account safely (non-destructive folder creation + routine snapshot undo).

---

## 3. End-to-End User Journeys

```mermaid
flowchart TD
    Landing["Landing Header: Connect Hevy OAuth OR Try 30-Day Judge Demo"]
    PhaseSetup["1. Pick Phase Goal: Cut (-0.6% BW/wk) | Lean Bulk (+0.25% BW/wk) | Recomp"]
    RoutineChoice["2. Routine AI Setup: Convert Existing Hevy Routines OR Generate New Phase Split"]
    SyncHevy["Creates '[PhaseLock Cut]' Folder in Hevy (Original Routines Preserved)"]
    DailyLoop["3. Daily Loop: Log Meals in <10s + Log/Sync Morning Scale Weight"]
    Webhook["4. Complete Workout in Hevy App -> Instant Webhook Fired"]
    Autopilot["5. Autopilot Engine Runs: Lift-Day Carb Shift + e1RM / Set Drop-Off Check"]
    Action["6. 1-Tap Action: Apply Cut Shield (-1 Junk Set in Hevy + Safe Deficit Bump) or Bulk +1 Set"]

    Landing --> PhaseSetup --> RoutineChoice --> SyncHevy --> DailyLoop --> Webhook --> Autopilot --> Action
```

---

## 4. Information Architecture: Streamlined 4-Tab Lifter Shell

Unlike general family food trackers, every pixel of the UI is built around the **Lifter's Active Cut/Bulk Phase**.

### Global Top Bar (Persistent Across All 4 Tabs)
- **Brand Mark + Active Phase Pill:** `PhaseLock · 8-Wk Cut (Wk 4) · Target -0.50 kg/wk`
- **Connection Pill:**
  - Disconnected: Primary CTA **`Connect Hevy (OAuth)`** + Secondary CTA **`30-Day Judge Demo`**
  - Demo Mode: Interactive bar **`Judge Demo Active`** with 3 instant scenario buttons:
    1. `Trigger Cut Shield Alert` (simulates fast weight drop + Bench/Row rep drop-off)
    2. `Simulate Heavy Leg Webhook` (simulates fresh Hevy Squat/RDL session -> `+280 kcal` carb shift)
    3. `Switch to Lean Bulk Wk 6` (simulates booming recovery -> `+1` hypertrophy set unlock)
  - Connected: Green badge **`Hevy Connected · Webhook Live`** + manual `Sync Now` icon.

---

### Tab 1: `Phase Hub` *(Default Landing — Daily Autopilot & Cut Shield)*

1. **Hero Row — Coupled Dual Gauges (2-Column Desktop / Stacked Mobile):**
   - **Card A — Today's Net Fuel Target Ring:**
     - Center readout: **`1,840 / 2,380 kcal`** (`540 kcal left`)
     - Transparent formula strip underneath:
       `Base Cut: 2,100 kcal` + `Hevy Pull Day Carb Shift: +280 kcal (+70g Carbs)` = **`2,380 kcal Net`**
     - Badge: *`True TDEE: 2,600 kcal (7-day Hevy scale trend · Zero smartwatch double-count)`*
     - Macro Progress Bars:
       - **Protein (Cut Floor Locked):** `152 / 175 g` (`2.2 g/kg` muscle-retention floor)
       - **Carbs (Training Fuel):** `195 / 275 g` (`+70 g` shifted from rest days)
       - **Fats (Hormone Floor):** `54 / 62 g`
   - **Card B — Phase Routine Health ("Cut Shield" / "Bulk Governor"):**
     - **Healthy State (Green):**
       - `Strength Retention: 99.6% e1RM across 4 compound lifts`
       - `Weekly Volume: 11.5 sets/muscle (Optimal Cut MEV band: 10–13)`
       - `Intra-Session Fatigue: 11% rep drop Set 1 -> Set 3 (Healthy)`
     - **Alert State (Amber/Red — Cut Shield Triggered):**
       - Headline: **`Cut Shield Alert: Bench & Barbell Row Strength Dipping (-4.2% e1RM)`**
       - Evidence Pill: *`Scale dropping at -1.05% BW/wk (too fast) + Set 1->4 reps fell 10 -> 6`*
       - Side-by-Side Remedy Preview:
         - **Hevy Routine Trim:** `Upper A: Remove Set 4 on Barbell Row & Incline Press (keep heavy Top Sets 1–2)`
         - **Fuel Floor Bump:** `Raise daily target +180 kcal (+20g P, +25g C) to Safe Deficit Ceiling`
       - Actions: Primary **`1-Tap Protect Strength (Sync to Hevy)`** · Secondary **`Preview Routine Diff`** (always creates an instant backup snapshot for 1-tap restore).

2. **Middle Row — 14/30-Day Scale Trend vs. Adaptive TDEE Chart (Custom Crisp SVG):**
   - Dual series: Raw daily weigh-ins (faint dots) + **7-day EWMA Smoothed Trend** (bold line) + weekly rate badge (`-0.48 kg/wk · Target -0.50 kg/wk`).
   - Inline Quick Weigh-In input: `[ 78.4 ] kg` -> **`Log & Sync to Hevy`** (`PUT /v1/body_measurements/{date}`).

3. **Bottom Row — Recent Hevy Workouts & Note-to-Nutrition Insights:**
   - Displays the latest synced Hevy workouts with tonnage, set count, muscle split tag (`Legs / High Glycogen`, `Upper Push`, `Pull`), and carb-shift applied.
   - **Note-to-Nutrition Callout (P2 Polish):** If workout notes contain fatigue/cramp keywords (*"felt flat"*, *"low energy"*, *"calf cramp"*, *"dizzy"*), highlights 36-hour nutrient gaps from `nutrition-engine` (e.g., *"36h Carbs 34% below target & Sodium 1,180 mg vs 2,300 mg target — add electrolytes + 45g pre-lift carbs"*).
   - **Opt-In Share Card Button (P1 Viral):** **`Preview & Post Fuel Card to Hevy Workout`** (`POST /v1/workouts/{id}/images`, strictly opt-in or toggleable, checks `<3` existing media items).

---

### Tab 2: `Routine AI` *(Create, Convert & Maintain Hevy Cut/Bulk Routines)*

This tab directly fulfills the primary user goal: **AI help to create and maintain your Hevy workout routine for cutting or bulking.**

1. **Sub-Mode A — `Convert My Hevy Routines` (For Existing Hevy Users):**
   - Lists user's existing Hevy routines pulled via `GET /v1/routines` with automatic volume & fatigue audit:
     - Shows current weekly sets per muscle group (Chest, Back, Quads, Hamstrings/Glutes, Shoulders, Arms) against **Phase Optimal Bands** (*Cut MEV-MAV: 8–13 sets/wk* vs. *Lean Bulk MAV: 12–18 sets/wk*).
   - **1-Tap AI Phase Conversion (`Adapt for My Cut` / `Adapt for My Lean Bulk`):**
     - Generates an interactive **Before -> After Routine Diff Card** for every exercise:
       - *Cut Conversion:* Keeps top heavy compound sets (`6–8` reps), trims excess late sets (`4 sets -> 3 sets` on compounds, `4 -> 2` on redundant isolations), sets adequate rest timers (`150–180s` on heavy compounds to preserve load), and writes clear Hevy exercise notes (*"PhaseLock Cut: Maintain top-set weight; stop at 1–2 RIR"*).
       - *Bulk Conversion:* Adds `+1` progressive set on user-selected priority muscles, shifts accessory rep ranges into `8–12 / 10–15` hypertrophy zones, and writes target progression notes.
   - **Safe Sync Modes (User Choice):**
     - **Recommended Default:** **`Save as New Hevy Folder "[PhaseLock Cut]"`** (`POST /v1/routine_folders` + `POST /v1/routines`) — zero risk to user's existing routines!
     - **Direct Update:** **`Update Existing Routines in Place (with Undo Snapshot)`** (`PUT /v1/routines/{id}`).

2. **Sub-Mode B — `Build New Phase Routine` (AI Routine Architect from Scratch):**
   - Clean 4-pill configurator:
     1. **Phase:** `Cut (Strength Retention)` · `Lean Bulk (Hypertrophy)` · `Recomp`
     2. **Schedule:** `3 Days (Full Body)` · `4 Days (Upper / Lower)` · `5 Days (UL + PPL)` · `6 Days (PPL)`
     3. **Session Duration Cap:** `45 min` · `60 min` · `75 min`
     4. **Priority Muscles (Pick up to 2):** `Chest` · `Back/Lats` · `Shoulders` · `Arms` · `Quads` · `Glutes/Hams`
   - Optional free-text preference box (*"Prefer dumbbell press over flat barbell; knee-friendly quad work"*).
   - **Deterministic Catalog Grounding:** AI selects strictly from the verified Hevy `exercise_templates` catalog (`exercise_template_id` verified prior to render), previews weekly set-per-muscle heatmap + estimated session duration, and pushes the full folder to Hevy in **1 click (`Sync Folder to Hevy`)**!

3. **Sub-Mode C — `Maintenance History & Undo Snapshots`:**
   - Chronological audit log of every Routine AI creation and Cut Shield / Bulk Governor adjustment, each with a **Before/After Set Diff** and **`1-Tap Restore in Hevy`**.

---

### Tab 3: `Fuel Log` *(10-Second Lifter Meal Routine)*

Streamlined from `CalorieTracker` to remove friction for daily lifting adherence:
1. **1-Tap Lifter Combos & Phase Staples Strip (Top):**
   - Instant 1-tap cards with inline gram/scoop stepper:
     - *Post-Lift Shake (`1.5 scoops Whey + 250ml Fairlife/Skim Milk` — `48g P · 240 kcal`)*
     - *High-Carb Lift Bowl (`180g Chicken/Tofu + 220g Cooked Jasmine/Basmati Rice` — `52g P · 64g C`)*
     - *Cut Greek Yogurt Bowl (`250g 0% Greek Yogurt + Berries + 15g Whey` — `37g P · 215 kcal`)*
     - *Oats & Egg Whites Pre-Lift* / *Home-Cooked Toor Dal + Rice + 2 Chapatis*
2. **"Close My Macros" AI Pantry Solver:**
   - Shows remaining daily macros (e.g., *`410 kcal · 44g P · 38g C left`*) and suggests 2 exact combinations from the user's active Pantry items that hit within `±5g` protein and `±40 kcal` in 1 tap.
3. **AI Bowl Photo Vision & Label OCR (Collapsible / Modal):**
   - Snap a meal photo or nutrition label -> Gemini 2.5 Flash-Lite (or BYOK / \$0 Offline Smart Estimator) identifies items -> deterministic `@phaselock/nutrition-engine` computes exact 13-nutrient profile (macros + sodium, potassium, iron, fiber, calcium, B12).

---

### Tab 4: `Pantry & Sync` *(Staples Packs, Hevy OAuth/Webhooks & Privacy)*

1. **1-Click Lifter Pantry Packs:**
   - Toggleable preset packs: **Global Lifter Staples** (default active), **Plant/Veg Lifter Pack**, **Indian Home-Cooked Kitchen** (preserved from `CalorieTracker`), plus custom recipes, calibrated bowls/shakers, and barcode brands.
2. **Hevy Integration & Developer Sandbox Panel:**
   - **OAuth Connection Card:** Connect/Disconnect Hevy OAuth (`https://hevy.com/oauth/authorize`), displays token status, connected Hevy username, and last webhook timestamp.
   - **Personal Hevy API Key Fallback:** Collapsible developer input so users/testers with a personal `api-key` can also test immediately in local/dev environments.
   - **Opt-In Workout Feed Card Settings:** Toggle off by default; preview exact `1080x1350` dark-mode PNG graphic (*"Session Tonnage · Recovery Carb Target · Cut Shield: 99.6% Strength Retained"*) before enabling auto-upload or manual 1-tap upload.
   - **Storage & Privacy Isolation Card:** Shows local-first / isolated `hf_*` cloud sync status and private on-device BYOK AI key controls (never sent to Firestore).

---

## 5. Visual Design System ("Athletic Telemetry Dark/Light")

- **Aesthetic Direction:** High-contrast precision athletic telemetry (inspired by Hevy's crisp cobalt-blue dark UI + MacroFactor's clean data density), avoiding generic purple-gradient AI clichés.
- **Color Tokens:**
  - Deep Slate Canvas `#0B0F17`, Elevated Card `#131A26`, Hairline Border `#222E42` (plus crisp Daylight mode toggle).
  - **Hevy Cobalt Accent:** `#2563EB` / `#3B82F6` (Hevy sync actions & lift-day carb shifts)
  - **Cut Shield Emerald:** `#10B981` (Strength retained / on-track rate)
  - **Cut Shield Amber Warning:** `#F59E0B` (Fatigue drop-off / deficit too steep)
  - **Hypertrophy Coral/Orange:** `#F97316` (Lean Bulk surplus & volume unlocks)
- **Typography:** Tabular numerals (`font-variant-numeric: tabular-nums`) on all kg, e1RM, set counts, and kcal rings so metrics align cleanly and scan in `<1 second`.
- **Responsive Mobile-First Layout:** Sticky bottom tab bar on mobile (`<768px`) for thumb-friendly gym/kitchen use; clean top-nav + 12-column bento grid on desktop for laptop hackathon judges.

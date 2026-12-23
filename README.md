# PhaseLock for Hevy *(Working Title — Replacing "HevyFuel")*

> **AI Cut & Bulk Routine Autopilot for Hevy Lifters** — Creates phase-calibrated Hevy workout routines, protects strength during calorie deficits (*Cut Shield*), scales hypertrophy volume during lean bulks (*Bulk Governor*), and auto-calibrates daily macros & lift-day carbs from your real Hevy scale trend.

- **Hackathon:** Hevy Labs (`developers.hevy.com` · Deadline: Jan 16, 2027, 23:59 PST)
- **Target Category:** **Best Utility** (+ eligible for **Staff Favorite** & **Community Choice**)
- **Strict Isolation Guarantee:** 100% standalone repository, Cloud Run service (`phaselock-hevy`), and Firestore collection prefix (`hf_*`) — zero shared runtime state or touches to personal `CalorieTracker` (`ct_*`).

---

## Why Lifters Need Coupled Training + Nutrition Phase Management

Most cuts and bulks fail because **lifting volume** and **calorie intake** are managed in silos:
1. **Cutting on a Bulk Routine Burns Muscle:** Dropping `-500 kcal/day` shrinks recovery capacity, yet lifters keep running `18–22` exhausting sets per muscle per week. Late-session reps crash, estimated 1-Rep Max (e1RM) drops, and muscle is lost.
2. **Bulking Without Directed Volume Wastes Surplus:** Adding `+300 kcal/day` without allocating progressive hypertrophy sets to target muscles leads to fat spillover instead of new tissue.
3. **Smartwatch Calorie Estimates Are Broken for Lifting:** Wearables misestimate resistance-training burn by `30–50%`, derailing weekly fat-loss and lean-gain rates.

**PhaseLock** couples **Hevy Routine Creation & Maintenance** with **Scale-Calibrated Daily Fuel**:
- **AI Phase Routine Architect (`GET/POST/PUT /v1/routines`, `POST /v1/routine_folders`):** Generates a fresh Cut, Lean Bulk, or Recomp routine folder in Hevy — or converts your existing Hevy routines non-destructively (preserving heavy tension top sets on a Cut while trimming junk fatigue sets; scaling hypertrophy volume on a Bulk).
- **Cut Shield & Bulk Governor (`webhooks`, `GET /v1/exercise_history/{id}`):** Continuously monitors e1RM trends and Set 1 -> Set 4 rep drop-off against weekly bodyweight velocity (`%BW/wk`). Offers **1-Tap Protect Strength** routine trims (with full snapshot undo) and Safe Deficit Ceiling calorie nudges.
- **Zero-Smartwatch TDEE & Lift-Day Carb Shift (`GET/POST/PUT /v1/body_measurements`, `GET /v1/workouts`):** Computes true adaptive TDEE from your 7-day smoothed Hevy scale trend vs. logged meals and shifts `+200–325 kcal` of recovery carbs onto heavy Hevy training days while keeping weekly deficit/surplus locked.
- **10-Second Lifter Fuel Log & Judge Demo Mode:** Pre-loaded 30-day interactive Cut/Bulk Judge Demo (zero sign-in required to preview) + Global Lifter Staples, AI Bowl Vision, and deterministic macro/micronutrient math (zero LLM arithmetic).

---

## Documentation

- [`docs/UX_AND_PRODUCT_SPEC.md`](./docs/UX_AND_PRODUCT_SPEC.md) — Brand naming rationale, user journeys, 4-tab information architecture, screen-by-screen wireframes, and Judge Demo scenarios.
- [`docs/TECHNICAL_ARCHITECTURE_AND_PLAN.md`](./docs/TECHNICAL_ARCHITECTURE_AND_PLAN.md) — Monorepo architecture, sanitized module porting map from `CalorieTracker`, deterministic TDEE & Cut Shield formulas, Hevy OAuth/Webhook specs, `hf_*` Firestore isolation, and 8-day execution schedule (Dec 22–30).

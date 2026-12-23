# CutBulk AI (`cutbulk-hevy`)

> **Smart Cut & Bulk Routine Coach for Hevy Lifters** — AI that creates and maintains your coupled **Hevy lifting routine** (Cut strength-preservation MEV vs. Lean Bulk hypertrophy MAV) and **scale-calibrated daily macro routine** (Expenditure-V3-class adaptive TDEE + webhook lift-day carb shifting + `<10s` meal logging).

[![Works with Hevy](https://developers.hevy.com/badges/works-with-hevy-dark.svg)](https://www.hevyapp.com/?utm_source=cutbulk_ai&utm_medium=badge&utm_campaign=works-with-hevy)

- **Hackathon:** Hevy Labs (`developers.hevy.com` · Deadline: **Jan 16, 2027, 23:59 PST**)
- **Category:** **Best Utility** *(+ eligible for Staff Favorite & Community Choice)*
- **Live Cloud Run PWA (iOS, Android, Desktop):** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
- **Public Repository:** `https://github.com/enigma30/cutbulk-hevy`
- **Isolation Guarantee:** Standalone `@cutbulk/*` monorepo, Cloud Run service (`cutbulk-hevy`), and Firestore prefix (`cb_*`) — **100% isolated** from personal `CalorieTracker` (`ct_*`).

---

## 1. The Problem & Coupled Solution

Most cuts and bulks fail because **training volume** and **nutrition** operate blind to each other:
- **Cutting on a Bulk Routine Burns Muscle:** A `-500 kcal/day` deficit reduces recovery capacity, yet lifters keep running `16–22` sets/muscle/week. Intra-session reps collapse (`Set 1: 10 -> Set 4: 5`), compound e1RMs drop, and lean tissue is lost.
- **Bulking Without Directed Volume Wastes Surplus:** Eating `+250 kcal/day` without allocating progressive hypertrophy sets to target muscles drives fat gain rather than contractile tissue.
- **Wearable Calorie Math Breaks on Lifting:** Smartwatches misestimate resistance-training energy burn by `30–50%` and ignore metabolic adaptation.

```mermaid
flowchart LR
    Hevy["Hevy App\n(Workouts, Scale Weight,\nRoutines, Webhooks)"]
    Engine["CutBulk AI Engine\n1. 7d EWMA Scale -> True TDEE\n2. e1RM + Set Drop-Off -> Cut Shield / Bulk Governor\n3. Lift-Day Carb Shift (+145..300 kcal)"]
    Routines["Hevy Routine Sync\nConvert Existing or Generate Split\n+ 1-Tap Snapshot Undo"]
    Fuel["10s Lifter Fuel Routine\nLifter Staples + 'Close My Macros'\n+ AI Bowl Vision / $0 Offline"]

    Hevy -->|OAuth + HMAC Webhook| Engine
    Engine -->|POST/PUT /v1/routines| Routines
    Engine -->|PUT /v1/body_measurements| Hevy
    Engine --> Fuel
```

---

## 2. AI-Native Repository Control Plane

This repository is structured so **any autonomous AI coding agent or human engineer** can take over instantly with zero lost context:

| File | Role in the AI-Native Harness |
|---|---|
| [`AGENTS.md`](./AGENTS.md) | **Start Here (Agents):** 30-second boot sequence, 10 non-negotiable invariants, Hevy API trap guardrails, and state-update commit loop. |
| [`HANDOVER.md`](./HANDOVER.md) | **Live Session State:** Current snapshot, environment facts, landmines, and exact next `CB-XXX` tasks to execute. |
| [`TODO.md`](./TODO.md) | **Atomic Task Backlog:** Ordered tasks (`CB-001` .. `CB-042`) across Phases 0–8 with dependencies, target files, and verification commands. |
| [`PROGRESSION.md`](./PROGRESSION.md) | **Milestone Ledger:** Phase completion `%`, package test matrix, hackathon submission readiness checklist, and chronological build log. |
| [`FEATURES.md`](./FEATURES.md) | **Product & Science Spec:** `F-01` .. `F-12` user stories, Helms/Israetel/MacroFactor rules, edge cases, and acceptance criteria. |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | **System Design & Math:** Package DAG, Zod schemas, deterministic EWMA/TDEE/Cut Shield equations, `CalorieTracker` sanitization map, and `cb_*` storage. |
| [`docs/HEVY_API_CONTRACT.md`](./docs/HEVY_API_CONTRACT.md) | **Official Hevy API Spec:** Verbatim OpenAPI 3.0 endpoints, OAuth scopes & 1h refresh, `Hevy-Signature` webhooks, rate limits, and 6 API pitfalls. |
| [`docs/UX_AND_PRODUCT_SPEC.md`](./docs/UX_AND_PRODUCT_SPEC.md) | **4-Tab Lifter UX:** `Phase Hub`, `Routine AI`, `Fuel Log`, `Pantry & Sync` wireframes, telemetry tokens, and 30-Day Judge Demo flows. |
| [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md) | **Execution Blueprint:** File-by-file phased implementation guide (Phases 1–8, Dec 22–30, 2026). |

---

## 3. Development Commands *(Active Once Phase 1 Scaffold Lands)*

```bash
pnpm install          # Install all monorepo workspace dependencies
pnpm typecheck        # Strict TypeScript check across all @cutbulk/* packages & apps/web
pnpm test             # Deterministic Vitest unit + integration suites (single-shot)
pnpm build:web        # Production Next.js 15 standalone build verification
pnpm dev:web          # Local web server on http://localhost:3000
```

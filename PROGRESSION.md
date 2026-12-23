# PROGRESSION.md — Milestone Scorecard & Chronological Build Ledger

## 1. Phase Readiness Scorecard

| Phase | Milestone | Tasks | Status | Completion |
|---|---|---|---|---|
| **Phase 0** | Deep Research, Brand Lock (`CutBulk AI`) & AI-Native Repo Harness | `CB-001`..`CB-004` | **DONE** | `100%` |
| **Phase 1** | Monorepo Toolchain & Sanitized Nutrition/Storage Core (`@cutbulk/*`) | `CB-005`..`CB-010` | **DONE** | `100%` |
| **Phase 2** | Deterministic `@cutbulk/phase-engine` (EWMA, TDEE, Carb Shift, Cut Shield) | `CB-011`..`CB-016` | **IN_PROGRESS** | `0%` |
| **Phase 3** | `@cutbulk/hevy-client` SDK (OAuth, HMAC Webhooks, Safe Upserts) | `CB-017`..`CB-022` | **IN_PROGRESS** | `0%` |
| **Phase 4** | `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Split Architect | `CB-023`..`CB-026` | **IN_PROGRESS** | `0%` |
| **Phase 5** | Next.js 15 API Routes, `cb_*` Persistence & `/privacy` + `/terms` | `CB-027`..`CB-031` | Pending | `0%` |
| **Phase 6** | 4-Tab Athletic Telemetry UI & 30-Day Interactive Judge Demo | `CB-032`..`CB-036` | Pending | `0%` |
| **Phase 7** | Opt-In `800x800` Workout Card, Responsive QA & Production Build | `CB-037`..`CB-039` | Pending | `0%` |
| **Phase 8** | Isolated Cloud Run Deploy (`cutbulk-hevy`) & Hevy OAuth Review | `CB-040`..`CB-042` | Pending | `0%` |

---

## 2. Package & App Health Matrix

| Workspace Package | Typecheck | Unit Tests | Isolation / Sanitization Verified |
|---|---|---|---|
| `docs/*` + AI-Native Harness | N/A | N/A | **PASS** (`0` personal touches to `CalorieTracker`) |
| `@cutbulk/shared` | **PASS** | **PASS** (`6` tests) | **PASS** |
| `@cutbulk/nutrition-engine` | **PASS** | **PASS** (`4` tests) | **PASS** |
| `@cutbulk/habit-engine` | **PASS** | **PASS** (`1` test) | **PASS** |
| `@cutbulk/storage` | **PASS** | **PASS** (`2` tests) | **PASS** |
| `@cutbulk/phase-engine` | Pending (`CB-011`) | Pending | Pending |
| `@cutbulk/hevy-client` | Pending (`CB-017`) | Pending | Pending |
| `@cutbulk/ai-vision` | Pending (`CB-023`) | Pending | Pending |
| `@cutbulk/web` (`apps/web`) | Pending (`CB-027`) | Pending | Pending |

---

## 3. Hevy Labs Hackathon Submission Readiness (`Deadline: Jan 16, 2027, 23:59 PST`)

- [x] Standalone brand & non-competing positioning locked (**CutBulk AI** — *Best Utility* category).
- [x] Public GitHub repository initialized (`https://github.com/enigma30/cutbulk-hevy`).
- [ ] Working live Cloud Run URL (`cutbulk-hevy`) with instant 30-Day Judge Demo + 1-Tap Hevy OAuth.
- [ ] Live `/terms` and `/privacy` URLs (with AI provider disclosure) for Hevy OAuth review form.
- [ ] Hevy OAuth App #1 created on `developers.hevy.com/apps` (7 scopes) & review submitted (`5–7` day turnaround to lift 10-user testing cap for *Community Choice*).
- [ ] Official **Works with Hevy** badge displayed in header/footer.
- [ ] 3 high-resolution screenshots + 20-second demo GIF prepared for Typeform (`https://form.typeform.com/to/CEbSAyiA`) and `r/Hevy`.

---

## 4. Chronological Session Log (Append-Only)

### `2026-12-22` — Session 1: Deep Research, Brand Lock & AI-Native Repository Initialization
- **Completed:** `CB-001`, `CB-002`, `CB-003`, `CB-004`.
- **Key Research Unlocks Recorded in `docs/HEVY_API_CONTRACT.md` & `ARCHITECTURE.md`:**
  1. Extracted official `developers.hevy.com/openapi.json` & portal bundle: documented all 9 OAuth scope IDs, 1-hour `access_token` refresh requirement, `Hevy-Signature: sha256=...` HMAC-SHA256 webhook verification, and fixed-window rate limits.
  2. Caught **6 critical Hevy API pitfalls** upfront: (a) `PUT /v1/body_measurements/{date}` overwrites omitted fields (`fat_percent`, `waist`, etc.) to `null`, requiring `GET`-merge-`PUT` / `404`-`POST`; (b) Free Hevy accounts (`is_pro: false` on `GET /v1/user/info`) have a 4-routine cap (`403` on `POST /v1/routines`), requiring default in-place `PUT /v1/routines/{id}` with `cb_routine_snapshots` undo; (c) `POST /v1/workouts/{id}/images` requires raw binary (`800x800`), NOT `multipart/form-data`; (d) `pageSize` max `10` on workouts/routines/measurements vs `100` on `exercise_templates`; (e) `pinned_notes: [{ content }]` replaces deprecated `notes`; (f) Developer Terms Clause 5/7/9 require `/terms`, `/privacy`, AI provider disclosure, and 1-click data purge.
  3. Completed read-only audit of `/Users/Javeshg/Documents/Antigravity/CalorieTracker` (`0` files modified) and mapped every personal identifier to strip when porting nutrition/vision primitives.
- **Next Up:** `CB-005` -> `CB-010` (Phase 1 Monorepo Toolchain & Sanitized Foundation Packages).

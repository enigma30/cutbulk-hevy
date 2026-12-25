# PROGRESSION.md — Milestone Scorecard & Chronological Build Ledger

## 1. Phase Readiness Scorecard

| Phase | Milestone | Tasks | Status | Completion |
|---|---|---|---|---|
| **Phase 0** | Deep Research, Brand Lock (`CutBulk AI`) & AI-Native Repo Harness | `CB-001`..`CB-004` | **DONE** | `100%` |
| **Phase 1** | Monorepo Toolchain & Sanitized Nutrition/Storage Core (`@cutbulk/*`) | `CB-005`..`CB-010` | **DONE** | `100%` |
| **Phase 2** | Deterministic `@cutbulk/phase-engine` (EWMA, TDEE, Carb Shift, Cut Shield) | `CB-011`..`CB-016` | **DONE** | `100%` |
| **Phase 3** | `@cutbulk/hevy-client` SDK (OAuth, HMAC Webhooks, Safe Upserts) | `CB-017`..`CB-022` | **DONE** | `100%` |
| **Phase 4** | `@cutbulk/ai-vision` & Catalog-Grounded Routine AI Split Architect | `CB-023`..`CB-026` | **DONE** | `100%` |
| **Phase 5** | Next.js 15 API Routes, `cb_*` Persistence & `/privacy` + `/terms` | `CB-027`..`CB-031` | **DONE** | `100%` |
| **Phase 6** | 4-Tab Athletic Telemetry PWA & 30-Day Interactive Sample Athlete Demo | `CB-032`..`CB-036` | **DONE** | `100%` |
| **Phase 7** | Opt-In `800x800` Workout Card, Responsive QA & Production Build | `CB-037`..`CB-039` | **DONE** | `100%` |
| **Phase 8** | Expo Mobile Companion & Isolated Cloud Run Deploy (`cutbulk-hevy`) | `CB-040`..`CB-041` | **LIVE** | `95%` *(Portal URL paste `CB-042` remaining)* |

---

## 2. Package & App Health Matrix (`44/44` Vitest Tests Passing · `9/9` Typechecks Passing)

| Workspace Project | Typecheck | Unit / E2E Tests | Build / Bundle | Isolation / Sanitization |
|---|---|---|---|---|
| `@cutbulk/shared` | **PASS** | **PASS** (`6` tests) | Workspace TS | **PASS** (`cb_*`) |
| `@cutbulk/nutrition-engine` | **PASS** | **PASS** (`4` tests) | Workspace TS | **PASS** (`42` USDA foods) |
| `@cutbulk/habit-engine` | **PASS** | **PASS** (`1` test) | Workspace TS | **PASS** |
| `@cutbulk/storage` | **PASS** | **PASS** (`2` tests) | Workspace TS | **PASS** (`cutbulk_hevy_*`) |
| `@cutbulk/phase-engine` | **PASS** | **PASS** (`13` tests) | Workspace TS | **PASS** |
| `@cutbulk/hevy-client` | **PASS** | **PASS** (`12` tests) | Workspace TS | **PASS** (`76` Hevy templates) |
| `@cutbulk/ai-vision` | **PASS** | **PASS** (`3` tests) | Workspace TS | **PASS** |
| `@cutbulk/web` (`apps/web` PWA) | **PASS** | **PASS** (`3` unit + live HTTPS E2E) | **PASS** (`21/21` Next.js 15 routes) | **PASS** |
| `@cutbulk/mobile` (`apps/mobile` Expo) | **PASS** | `18/18` Expo Doctor + `emulator-5554` E2E | **PASS** (EAS `.aab` `55a4bcfb-0fa1-4008-822d-ffc50ce83617` `FINISHED`) | **PASS** |

---

## 3. Production & Hevy OAuth Review Readiness

- [x] Standalone brand & complementary companion positioning locked (**CutBulk AI**).
- [x] Public GitHub repository live (`https://github.com/enigma30/cutbulk-hevy`) with GitHub Actions CI.
- [x] Working live Cloud Run PWA (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`) with instant 30-Day Sample Athlete Demo + 1-Tap Hevy OAuth (`hevyOAuthConfigured: true`).
- [x] Live `/terms` (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/terms`) and `/privacy` (`https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`) URLs with Hevy Terms Clause 5 AI provider disclosure & 1-click purge.
- [x] Official **Works with Hevy** badge displayed in top header.
- [ ] Add live Cloud Run Redirect URI & Webhook URL in `developers.hevy.com/apps` and click **Apply for Review** to lift the 10-user OAuth testing cap (`CB-042`).

---

## 4. Chronological Session Log (Append-Only)

### `2026-12-22` — Session 1: Deep Research, Brand Lock & AI-Native Repository Initialization
- Completed `CB-001`..`CB-004` (`c4aa9f5`).

### `2026-12-22` — Session 2: Full Phases 1–8 Build, Parallel Engineering & Live Cloud Run Deployment
- **Completed:** `CB-005`..`CB-041`.
- Built all 7 `@cutbulk/*` TypeScript packages, Next.js 15 Installable PWA (`apps/web`), Expo SDK 52 React Native companion (`apps/mobile`), 5-layer Reddit/GCP billing & abuse shield, zero-Chromium `800x800` PNG Workout Telemetry Card renderer, and multi-stage `node:22-alpine` Cloud Run container.
- Deployed live to `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (`cutbulk-hevy-00001-hmq` in `us-central1` on `gen-lang-client-0724125144`) and verified `/api/health`, `/`, `/privacy`, `/terms`, `/manifest.webmanifest`, `/api/hevy/oauth/start`, and `/api/hevy/share-card`.

### `2026-12-22` — Session 3: Standalone Product Documentation & Sandbox Naming Polish
- Standardized all docs, identifiers (`sampleDemoDataset.ts`), UI strings (`30-Day Interactive Sample Athlete Demo`), and `pnpm lint:sanitize` guardrails for standalone open-source product presentation, and redeployed live to Cloud Run.

### `2026-12-23` — Session 4: PWA Manifest/Icon Hardening & 7 Live Browser Critical User Journeys (CUJs)
- Added raster `192x192` and `512x512` PNG icons, `180x180` `apple-touch-icon.png`, PWA manifest home-screen shortcuts (`/?tab=*`), Service Worker `v2`, and native `beforeinstallprompt` install UX.
- Executed 7 end-to-end live browser CUJs against `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`, resolving an SSR-vs-client timezone/locale hydration mismatch (React `#418`) and tightening single-food matching in `analyzeMealOfflineSmart`.

### `2026-12-23` — Session 5: Clean MacroFactor/Hevy Utility Palette, Global/Mediterranean Cuisines, Muscle-Loss Swaps, Full CRUD & Google Play Store Package
- Redesigned UI to a clean paper-and-graphite athletic utility palette (zero teal/neon glows), replaced all Indian examples with American, Mediterranean/Israeli, and global plant-based dishes, added full Add/Edit/Delete CRUD + workout energy analysis + next-session muscle-loss exercise swaps, prepared the Google Play Store listing bundle (`apps/mobile/store-listing/google-play/`), and verified live dish-upload CUJs on Cloud Run.

### `2026-12-25` — Session 6: Minimal 2-Purpose Lyfta-Inspired UX, Zero Fake Data & Android Edge-to-Edge Safe-Area Fix
- Removed 100% of preloaded sample/fake athlete datasets from both `apps/web` and `apps/mobile` and deferred secondary panels (`CB-044`..`CB-048`) to `TODO.md`.
- Streamlined UI to 2 core icon-driven tabs (`Routines` with anatomical SVG muscle-group avatars, compact filter pills, and 1-tap `Save to Hevy`, plus `Today` calorie ring, dish photo/USDA food log, and weight sparkline) + compact `Settings` sheet.
- Fixed Android 15/16 Edge-to-Edge status-bar header padding (`react-native-safe-area-context`) and persistent on-device SQLite KV storage (`expo-sqlite/kv-store`) in `apps/mobile` (`versionCode: 3`, `20/20` Expo Doctor checks).

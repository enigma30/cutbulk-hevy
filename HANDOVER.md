# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2026-12-31` (3-Step Guided Onboarding Wizard, Day-1 `Getting Started` Checklist, `?` Quick Guide, Pantry API `+ Stock`, Prepared Meals & 3-Tab Minimal Shell)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, Expo SDK `58.1.5`, `versionCode: 8`, `buildNumber: "8"`, `targetSdkVersion: 36`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **Minimal 3-Tab Shell + `?` Quick Guide + `⚙️` Settings (`CB-001` → `CB-052`) Complete & Live:**
  - **Guided 3-Step Onboarding & Day-1 Setup (`docs/ONBOARDING_AND_CUJ_GUIDE.md`):**
    - `1 · Goal` → `2 · Training` → `3 · Foods` wizard with OAuth draft persistence across Hevy sign-in, preset-safe imported bodyweight recalculation, dismissible Day-1 **`Getting Started · X/4`** checklist on `Today`, and top-header **`?` Quick Guide** sheet (`How CutBulk Works`).
  - **`Today` | `Plan` | `Progress` + Top-Right `⚙️` (`Goal` | `Foods` | `Hevy`):**
    - **`Today`:** Stable plan-based daily calorie target (`Planned Lift +X kcal` pre-credited on scheduled lift mornings before Hevy syncs), 1-tap **`Prepared Today`** pins + **`★ Favorites & Recents`** + **`↻ Repeat Yesterday`**, live **Generic Food Inventory Search** (`GET /api/food-search` merging USDA FoodData Central, OpenFoodFacts, and 42 local USDA staples) + zero-dead-end `Quick Add`, Prepared Meal builder (`+ Prepared Meal`), Plate Photo + free-form draft text edits (`applyFreeFormCorrectionToDraft`) + companion suggestions (`getCompanionSuggestions`), slot-grouped meals with inline edit, `"Logged everything?"` partial-log TDEE shield (`incompleteLogDateKeys`), editable Hevy & cardio kcal overrides, and cardio overlap detection. Zero custom utensil/bowl prompts in v1 (`utensils: []`, standard units `servings`, `piece`, `g`, `scoop`, `cup`).
    - **`Plan`:** 7-day `Mon..Sun` weekday strip (`buildWeeklyPlanDays`) with lift/rest/completed (`✓`) markers and per-day calorie targets, inline weekday (`M..S`) & session-cap (`45m`/`60m`/`75m`) schedule editor, user's synced Hevy routines first + `+ New` manual routine builder, and honest connected vs. disconnected CTAs (`Sync Routine to Hevy` vs. `Connect Hevy to Send Routine` + `Save Local Draft` + `Log Burn`).
    - **`Progress`:** Read-only `Weight Trend vs. Plan` SVG chart (`computeJourneyProgressView` plotting dashed planned trajectory vs. solid EWMA smoothed trend + raw Hevy weigh-ins), explicit `Target adjusted X → Y kcal` banner (`Extend +N wks` | `Keep Date`), and tappable 7-day compliance strip (`7d Avg` + training dots).
    - **`⚙️ Settings` & Goal Onboarding:** Live calculated `Est. BMR · Lift Day · Rest Day · Target Protein` preview, optional Starter Pantry (`Empty` | `Global Staples` | `Mediterranean` | `Plant-Based`), `Training Week (M..S)` + `Connect Hevy`, `Foods` (`Prepared Meals` CRUD + `Pantry Foods` CRUD with `POST /api/lookup-barcode` UPC/EAN lookup), and non-Hevy `Current Weight Check-In`.
  - **Verification Health:** `62/62` Vitest tests passing across 10 test suites, `9/9` workspace TypeScript typechecks passing, `22/22` Next.js 15 routes building cleanly, `20/20` Expo Doctor checks passing, and `pnpm lint:sanitize` passing with zero touch to personal `CalorieTracker`.

---

## 2. Final Developer Portal OAuth Review Action (`CB-042`)

1. Open **`https://developers.hevy.com/apps`** -> select **CutBulk AI**:
   - **Add Production Redirect URI:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/oauth/callback` *(keep `http://localhost:3000/api/hevy/oauth/callback` as the 2nd URI for local dev)*
   - **Set Webhook URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/api/hevy/webhook`
   - **Submit for OAuth Review (Lifts 10-User Cap):**
     - **Demo URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
     - **Privacy Policy URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`
     - **Terms of Service URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/terms`
     - Confirm **`I am not building a clone of Hevy or a competing product`** on the OAuth review form.
2. Re-deploy after any future code edits with:
   ```bash
   pnpm lint:sanitize && pnpm typecheck && pnpm test && pnpm build:web
   ./scripts/deploy-cloudrun.sh
   ```

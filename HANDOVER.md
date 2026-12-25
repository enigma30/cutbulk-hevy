# HANDOVER.md — Live Context Packet for AI Agents & Engineers

> **Last Updated:** `2026-12-25` (Minimal 2-Purpose Lyfta-Inspired UX, Zero Fake Data, Safe-Area Mobile & Cloud Run Live!)
> **Active Branch:** `main` · **Remote:** `https://github.com/enigma30/cutbulk-hevy` (Public)
> **Live Cloud Run URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`
> **Expo / EAS Project:** `@another-engineer/cutbulk-hevy` (`28fc295c-f32a-43a7-b5bc-63371c450682`, `com.cutbulkai.hevy`, `versionCode: 3`, `API 36`)
> **Workspace Path:** `/Users/Javeshg/Documents/Antigravity/HevyFuel`

---

## 1. Current State Snapshot

- **All Engineering Phases (`CB-001` → `CB-041`) Complete & Live:**
  - **7 Core TypeScript Packages (`packages/*`):** `@cutbulk/shared`, `@cutbulk/nutrition-engine` (42 USDA American, Mediterranean/Israeli & Plant-Based items, 3 Cuisine Packs, `"Close My Macros"` solver), `@cutbulk/habit-engine`, `@cutbulk/storage` (`cutbulk_hevy_*`), `@cutbulk/phase-engine` (7d EWMA weight, Expenditure-V3 TDEE + Partial-Log Guard, zero-sum Lift-Day Carb Shift, Workout Energy/Calorie Burn Analyzer, Multi-Session Muscle-Loss Drop Forecast & Next-Session Exercise Swap Engine, Hevy Routine Converter, 36h Note-to-Nutrition analyzer, 30-day Sample Athlete Demo dataset), `@cutbulk/hevy-client` (OAuth 2.0 + 5m proactive token refresh, HMAC-SHA256 `Hevy-Signature` verification, non-destructive 16-field `upsertBodyWeightSafe`, raw binary `800x800` image upload, 76 verified Hevy ExerciseTemplates), and `@cutbulk/ai-vision` (Dish Photo Vision, Label OCR, OpenFoodFacts Barcode, BYOK, `$0` Offline Smart parser, Catalog-Grounded Routine Split Architect).
  - **Installable PWA (`apps/web`):** Next.js 15 App Router standalone (`21/21` routes), `192x192` + `512x512` PNG icons, `apple-touch-icon.png`, manifest shortcuts, Service Worker `v2`, native `beforeinstallprompt`, 4-tab Athletic Telemetry Dark/Light UI, 4-button 10-second Sample Athlete Demo Bar (`0` Firestore ops), 5-Layer Viral Reddit Billing Shield (`5` AI calls/user/day auth-gated, `60` cloud writes/user/day photo-stripped, `--max-instances=2 --cpu-throttling`), `/privacy`, `/terms`, zero-Chromium `800x800` PNG card generator, and 7/7 live browser CUJs verified with 0 hydration or console errors.
  - **Native Mobile Companion (`apps/mobile`):** Expo SDK 52 React Native (`Android` + `iOS`) sharing `@cutbulk/*` workspace packages (`1.88 MB` Android Hermes bundle verified).
  - **Cloud Run Service (`cutbulk-hevy`):** Live at `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` (`hevyOAuthConfigured: true`, `namespacePrefix: "cb"`).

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

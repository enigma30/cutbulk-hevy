# Google Play Store Listing & Console Setup Guide (`com.cutbulkai.hevy`)

## 1. Store Listing Fields (`Grow -> Store presence -> Main store listing`)
- **App name (`<= 30` chars):** `CutBulk: Hevy Routine & Macros` (`30` chars — `en-US/title.txt`)
- **Short description (`<= 80` chars):** `Cut & bulk routine planner, muscle-loss tracking & macro nutrition for Hevy.` (`76` chars — `en-US/short_description.txt`)
- **Full description (`<= 4000` chars):** See `en-US/full_description.txt`
- **App category:** `App` -> `Health & Fitness`
- **Tags:** `Fitness`, `Workout`, `Nutrition`, `Weight loss`
- **Contact email:** `support@cutbulk.app` *(or your Google Play developer support email)*
- **Website:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app`

## 2. Graphic Assets (`graphics/`)
- **App icon (`512 × 512` 32-bit PNG, `< 1 MB`):** `graphics/icon-512x512.png`
- **Feature graphic (`1024 × 500` PNG, `< 15 MB`):** `graphics/feature-graphic-1024x500.png`
- **Phone screenshots (`16:9` / `9:16`, min `320px`, max `3840px`):** `graphics/phone-screenshot-1.png` .. `phone-screenshot-3.png`

## 3. App Content Declarations (`Policy -> App content`)
- **Privacy Policy URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`
- **Terms of Service URL:** `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/terms`
- **App Access:**
  - *All or some functionality is restricted?* -> **No, all core functionality is available immediately via the built-in 30-day sample athlete log without sign-in; users may optionally connect a free Hevy account via OAuth.**
- **Ads:** **No, my app does not contain ads.**
- **Target Audience & Content:** **18 and over** (adult strength training & nutrition utility; not directed at children).
- **Health Apps Declaration:**
  - Check **Activity and fitness** and **Nutrition and weight management** (wellness/fitness utility only; zero medical device or clinical claims).
- **Data Safety Summary:**
  - **Data collected (optional, only when user connects Hevy OAuth):** Account identifier (`Hevy userId/username`), Fitness info (workouts, routines, body weight measurements), Nutrition logs.
  - **Encrypted in transit:** Yes (HTTPS/TLS).
  - **User can request data deletion:** Yes — instant 1-click **Disconnect Hevy & Delete Synced Data** inside the app (`DELETE /api/hevy/disconnect`) and documented at `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app/privacy`.
  - **Meal photos:** Processed on-device / ephemeral analysis only; stripped prior to cloud state sync and never sold or shared with third parties for advertising.

## 4. Building the Signed Production Android App Bundle (`.aab`)
```bash
cd apps/mobile
npx eas-cli build --platform android --profile production
```
*(Or wrap the live verified PWA at `https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app` as a Trusted Web Activity `.aab` via `@bubblewrap/cli` using `manifest.webmanifest`.)*

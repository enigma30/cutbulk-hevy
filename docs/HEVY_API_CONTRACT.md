# Official Hevy API v1, OAuth 2.0, Webhooks & Developer Terms Contract

> **Ground-Truth Source:** Extracted directly from `https://developers.hevy.com/openapi.json` and the official Hevy Developer Portal (`https://developers.hevy.com`).
> Every AI agent working on `@cutbulk/hevy-client` or `/api/hevy/*` MUST follow these exact schemas and guardrails.

---

## 1. Authentication Modes & OAuth 2.0 Lifecycle

Hevy supports two mutually compatible auth modes against base URL `https://api.hevyapp.com`:
1. **OAuth 2.0 Bearer Token (Primary — Required for Hevy Labs Public Apps & Non-Pro Users):**
   - Header: `Authorization: Bearer <ACCESS_TOKEN>`
2. **Personal Developer API Key (Dev/Self-Testing Fallback — Requires Hevy Pro):**
   - Header: `api-key: <YOUR_API_KEY>`

### 1.1 Official OAuth Scopes (`developers.hevy.com/apps`)
When registering **CutBulk AI** on `developers.hevy.com`, enable these **7 scopes** (omitting custom exercise creation so permissions stay minimal for faster review):

| Scope ID | Portal Label | Endpoints Unlocked | Needed by CutBulk AI? |
|---|---|---|---|
| `read-profile` | Read the profile | `GET /v1/user/info` | **YES** (`weight_unit`, `is_pro`, `username`) |
| `read-workout` | Read workouts and exercise history | `GET /v1/workouts*`, `GET /v1/exercise_history/{id}` | **YES** (tonnage, notes, Cut Shield e1RM) |
| `modify-workout` | Read, log and edit workouts | `POST/PUT /v1/workouts*`, `POST /v1/workouts/{id}/images` | **YES** (opt-in `800x800` Workout Feed Card) |
| `read-routine` | Read routines and routine folders | `GET /v1/routines*`, `GET /v1/routine_folders*` | **YES** (audit weekly sets/muscle) |
| `modify-routine` | Read, create and edit routines and routine folders | `POST/PUT /v1/routines*`, `POST /v1/routine_folders` | **YES** (Cut/Bulk conversion, split creation, Cut Shield trim & restore) |
| `read-exercise` | Read exercises and pinned notes | `GET /v1/exercise_templates*`, `GET /v1/pinned_notes` | **YES** (verified catalog IDs for Routine AI) |
| `modify-exercise` | Create custom exercises & edit template pinned notes | `POST /v1/exercise_templates`, `POST/PUT/DELETE /v1/pinned_notes*` | **NO** *(Reserved for Entry #2 `GymTwin` Complex Studio! Routine-scoped `pinned_notes` work under `modify-routine`)* |
| `read-body-measurement` | Read body measurements | `GET /v1/body_measurements*` | **YES** (7-day EWMA weight, LBM/BF%, waist) |
| `modify-body-measurement` | Read, log and edit body measurements | `POST /v1/body_measurements`, `PUT /v1/body_measurements/{date}*` | **YES** (bidirectional morning weigh-in sync) |

### 1.2 OAuth Endpoints & 1-Hour Token Refresh
1. **Authorize Redirect (`GET`):**
   ```text
   https://hevy.com/oauth/authorize?client_id=YOUR_CLIENT_ID&redirect_uri=https://yourapp.com/api/hevy/oauth/callback&state=RANDOM_STRING
   ```
   *(Up to 5 Redirect URIs allowed per OAuth app; `http://localhost:3000/api/hevy/oauth/callback` is explicitly permitted for development alongside the `https://` Cloud Run URL.)*
2. **Code Exchange (`POST https://hevy.com/api/token`, `application/x-www-form-urlencoded`):**
   - Body: `grant_type=authorization_code&code=AUTH_CODE&client_id=...&client_secret=...` (`code` single-use, 10-min TTL).
   - Response JSON:
     ```json
     {
       "access_token": "...",
       "token_type": "Bearer",
       "expires_in": 3600,
       "refresh_token": "...",
       "user_id": "5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c",
       "username": "jane_lifts",
       "profile_pic": "https://d2l9nsnmtah87f.cloudfront.net/profile-images/jane_lifts-thumbnail.jpg"
     }
     ```
3. **Refresh Token Exchange (`POST https://hevy.com/api/token`, `application/x-www-form-urlencoded`):**
   - Body: `grant_type=refresh_token&refresh_token=REFRESH_TOKEN&client_id=...&client_secret=...`
   - **CRITICAL:** `expires_in` is `3600` seconds (1 hour). Always store `expiresAtMs = Date.now() + expires_in * 1000` and refresh proactively when `expiresAtMs - Date.now() < 300_000` (or retry once on `401`). Persist rotated `refresh_token` atomically in `cb_hevy_tokens/{hevyUserId}`.

---

## 2. Official Webhooks & `Hevy-Signature` HMAC Verification

### 2.1 OAuth App Webhook Format
Hevy `POST`s raw JSON to your configured OAuth App Webhook URL (`https://<domain>/api/hevy/webhook`):
```http
POST /api/hevy/webhook HTTP/1.1
Content-Type: application/json
Hevy-Signature: sha256=5f8c0e...

{
  "type": "workout.created",
  "workoutId": "f1085cdb-32b2-4003-967d-53a3af8eaecb",
  "userId": "5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c"
}
```

### 2.2 Mandatory Signature Verification (Exact Official Algorithm)
```typescript
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyHevyWebhookSignature(rawBody: string, signatureHeader: string | null, clientSecret: string): boolean {
  if (!signatureHeader || !clientSecret) return false;
  const expected = "sha256=" + createHmac("sha256", clientSecret).update(rawBody).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(signatureHeader, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
}
```
*(Note: Personal API-key webhooks send an optional static `Authorization` header configured by the user instead of `Hevy-Signature`. Support `Hevy-Signature` first, and optional `HEVY_DEV_WEBHOOK_AUTH` fallback only when `Hevy-Signature` is absent in dev mode.)*

---

## 3. Fixed-Window Rate Limits (`developers.hevy.com/rate-limits`)

Exceeding a limit returns HTTP `429` with an empty body and no `Retry-After` header. Fixed window resets after duration from first request:

| Method & Path | Limit | Scope |
|---|---|---|
| `ALL` (Every request) | `1,000 per 5 minutes` | Per Server IP address |
| `POST /v1/workouts` | `1,000 per 24 hours` | Per Hevy account |
| `POST /v1/routines` | `40 per 5 minutes` | Per Hevy account |
| `PUT /v1/routines/{routineId}` | `20 per 5 minutes` | Per Hevy account |
| `POST /v1/routine_folders` | `20 per 5 minutes` | Per Hevy account |
| `POST /v1/pinned_notes` | `100 per 5 minutes` | Per Hevy account |
| `POST /v1/workouts/{workoutId}/images` + `PUT /v1/body_measurements/{date}/image` | `100 per 24 hours` (**shared pool**) | Per Hevy account |

---

## 4. Six Critical OpenAPI Schema Pitfalls (DO NOT VIOLATE)

### Pitfall 1: `PUT /v1/body_measurements/{date}` Nulls Out Omitted Fields!
- `POST /v1/body_measurements` requires `{ date: "YYYY-MM-DD", weight_kg?, ... }` and returns **`409 Conflict`** if an entry already exists for `date` (`201` has an **empty response body**!).
- `PUT /v1/body_measurements/{date}` takes `PutBodyMeasurement` (NO `date` or `picture_url` key in body!) and **overwrites ALL omitted fields (`lean_mass_kg`, `fat_percent`, `neck_cm`, `shoulder_cm`, `chest_cm`, `left_bicep_cm`, `right_bicep_cm`, `left_forearm_cm`, `right_forearm_cm`, `abdomen`, `waist`, `hips`, `left_thigh`, `right_thigh`, `left_calf`, `right_calf`) to `null`!**
- **Mandatory Safe Upsert Pattern:**
  1. `GET /v1/body_measurements/{date}`
  2. If `404` -> `POST /v1/body_measurements` with `{ date, weight_kg }`.
  3. If `200` -> destructure out `date` and `picture_url`, preserve all 16 existing measurement fields, set `weight_kg`, and `PUT /v1/body_measurements/{date}`.

### Pitfall 2: Free Hevy Accounts Have a Hard 4-Routine Cap (`403` on `POST /v1/routines`)
- `GET /v1/user/info` returns `{ data: { id, username, name, url, weight_unit: "kg" | "lbs", distance_unit, is_pro: boolean } }`.
- When `data.is_pro === false`, `POST /v1/routines` fails with HTTP `403` once the account has `4` routines!
- **Mandatory Guard:** Check `is_pro` + total routine count. For Free accounts where `existingCount + newCount > 4`, default Routine AI to **In-Place Phase Update (`PUT /v1/routines/{routineId}`)** backed by `cb_routine_snapshots` 1-Tap Undo!

### Pitfall 3: `POST /v1/workouts/{workoutId}/images` Requires Raw Binary (`800x800`), NOT `multipart/form-data`!
- Sending `FormData` (`multipart/form-data`) returns **`415 Unsupported Media Type`**.
- Send raw binary bytes (`Buffer` / `Uint8Array`) with `Content-Type: image/png` (or `image/jpeg` / `image/webp`), `< 10 MB`.
- Hevy resizes images to fit `800x800` and rejects with **`400 Bad Request`** if `workout.media.length >= 3`. Always render native `800x800` square PNGs and check `(workout.media?.length ?? 0) < 3` first.

### Pitfall 4: Pagination `pageSize` Maximums Differ Across Endpoints!
- `GET /v1/workouts`, `GET /v1/workouts/events`, `GET /v1/routines`, `GET /v1/routine_folders`, `GET /v1/body_measurements`: **`maximum: 10`** (`pageSize > 10` returns **`400 Invalid page size`**!).
- `GET /v1/exercise_templates`: **`default: 100, maximum: 100`**.
- `GET /v1/exercise_history/{exerciseTemplateId}`: Unpaginated array `{ exercise_history: ExerciseHistoryEntry[] }` with optional `start_date` and `end_date` ISO-8601 query filters.

### Pitfall 5: `notes` Is Deprecated on Routine Exercises — Use `pinned_notes`!
- In `PostRoutinesRequestExercise` and `PutRoutinesRequestExercise`:
  - `notes` is marked `deprecated: true` (*"Ignored when `pinned_notes` is sent. Use `pinned_notes` instead"*).
  - `pinned_notes` is `Array<{ content: string }>` (`minLength: 1, maxLength: 10000`). On `PUT`, `pinned_notes` **replaces all notes on that exercise in that routine**.
  - Always preserve existing user `pinned_notes` (filtering out prior `[CutBulk AI` notes) and append the single updated `[CutBulk AI · ...]` note!
- Note also: `Routine` returned by `GET /v1/routines` has `{ id, title, folder_id, updated_at, created_at, exercises }` (top-level `notes` is accepted on `POST`/`PUT` `{ routine: { title, folder_id, notes, exercises } }`).
- In `PostRoutineFolderRequestBody`: `{ routine_folder: { title: string } }`.

### Pitfall 6: Official MuscleGroup & EquipmentCategory Enums
- **`MuscleGroup` (`20` exact strings):**
  `"abdominals" | "shoulders" | "biceps" | "triceps" | "forearms" | "quadriceps" | "hamstrings" | "calves" | "glutes" | "abductors" | "adductors" | "lats" | "upper_back" | "traps" | "lower_back" | "chest" | "cardio" | "neck" | "full_body" | "other"`
- **`EquipmentCategory` (`9` exact strings):**
  `"none" | "barbell" | "dumbbell" | "kettlebell" | "machine" | "plate" | "resistance_band" | "suspension" | "other"`
- **`Set.type` (`4` exact strings):** `"warmup" | "normal" | "failure" | "dropset"` (`ExerciseHistoryEntry` uses field name `set_type` instead of `type`!).

---

## 5. Hevy API Developer Terms & OAuth Review Compliance Checklist

To pass Hevy's 5–7 day OAuth cap-removal review (`developers.hevy.com/apps`) and Hevy Labs eligibility:
1. **Public `/terms` and `/privacy` URLs:** Required fields (`termsUrl`, `privacyUrl`) on the OAuth submission form. Must be live HTTPS routes (`https://<cloud-run-url>/terms` and `/privacy`).
2. **AI Provider Disclosure (Clause 5):** Clearly disclose in `/privacy` and the `Pantry & Sync` tab that Hevy routine/workout summaries are sent to **Google Gemini API** (or user-configured BYOK provider) solely on-demand to generate the user's requested routine/nutrition recommendations, with zero training reuse.
3. **1-Click Disconnect & Data Deletion (Clauses 7 & 9):** Provide a prominent **`Disconnect Hevy & Delete Synced Hevy Data`** button (`DELETE /api/hevy/disconnect`) that deletes `cb_hevy_tokens`, `cb_hevy_webhooks`, and `cb_routine_snapshots` for that user immediately.
4. **Non-Competing Positioning (`isNotAClone`):** Never replicate Hevy's live gym workout logger, set timer, or social workout feed. Always link users back to Hevy to perform their workouts and display the official **Works with Hevy** badge (`https://developers.hevy.com/badges/works-with-hevy-dark.svg`).

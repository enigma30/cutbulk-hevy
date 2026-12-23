import { describe, expect, it, vi } from "vitest";
import {
  HEVY_MEASUREMENT_MUTABLE_FIELDS,
  HevyEquipmentCategorySchema,
  HevyExerciseTemplateSchema,
  HevyMuscleGroupSchema,
  type HevyOAuthTokenRecord,
} from "@cutbulk/shared";
import {
  CURATED_HEVY_EXERCISE_CATALOG,
  HEVY_OAUTH_AUTHORIZE_URL,
  HEVY_OAUTH_TOKEN_URL,
  HevyApiClient,
  HevyApiError,
  HevyWebhookAuthError,
  buildHevyOAuthAuthorizeUrl,
  buildTemplatesMap,
  computeHevyWebhookSignature,
  exchangeHevyAuthCode,
  parseVerifiedHevyWebhook,
  refreshHevyOAuthTokenIfNeeded,
  verifyHevyWebhookSignature,
} from "./index";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? "" : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("@cutbulk/hevy-client — OAuth 2.0 lifecycle", () => {
  it("builds a valid Hevy OAuth authorize URL with encoded parameters", () => {
    const url = buildHevyOAuthAuthorizeUrl({
      clientId: "cb_client_123",
      redirectUri: "https://cutbulk.example.com/api/hevy/oauth/callback",
      state: "csrf_state_xyz",
    });

    expect(url.startsWith(HEVY_OAUTH_AUTHORIZE_URL)).toBe(true);
    const parsed = new URL(url);
    expect(parsed.searchParams.get("client_id")).toBe("cb_client_123");
    expect(parsed.searchParams.get("redirect_uri")).toBe(
      "https://cutbulk.example.com/api/hevy/oauth/callback"
    );
    expect(parsed.searchParams.get("state")).toBe("csrf_state_xyz");
  });

  it("exchanges authorization_code via application/x-www-form-urlencoded and computes 1h expiresAtMs", async () => {
    const nowMs = 1_766_500_000_000;
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(HEVY_OAUTH_TOKEN_URL);
      expect(init?.method).toBe("POST");
      expect((init?.headers as Record<string, string>)["Content-Type"]).toBe(
        "application/x-www-form-urlencoded"
      );

      const params = new URLSearchParams(String(init?.body));
      expect(params.get("grant_type")).toBe("authorization_code");
      expect(params.get("code")).toBe("single_use_code_99");
      expect(params.get("client_id")).toBe("cid_1");
      expect(params.get("client_secret")).toBe("csec_1");
      expect(params.get("redirect_uri")).toBe(
        "http://localhost:3000/api/hevy/oauth/callback"
      );

      return jsonResponse({
        access_token: "at_initial",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "rt_initial",
        user_id: "5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c",
        username: "alex_lifts",
        profile_pic: "https://cdn.example.com/alex.jpg",
      });
    });

    const record = await exchangeHevyAuthCode({
      code: "single_use_code_99",
      clientId: "cid_1",
      clientSecret: "csec_1",
      redirectUri: "http://localhost:3000/api/hevy/oauth/callback",
      fetchImpl: mockFetch as unknown as typeof fetch,
      nowMs,
    });

    expect(record.hevyUserId).toBe("5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c");
    expect(record.username).toBe("alex_lifts");
    expect(record.accessToken).toBe("at_initial");
    expect(record.refreshToken).toBe("rt_initial");
    expect(record.expiresAtMs).toBe(nowMs + 3_600_000);
  });

  it("skips refresh when > 5 minutes remain and rotates refresh_token when <= 5 minutes remain", async () => {
    const baseNow = 1_766_500_000_000;
    const initialRecord: HevyOAuthTokenRecord = {
      hevyUserId: "hevy_u1",
      username: "alex_lifts",
      profilePic: null,
      accessToken: "at_old",
      refreshToken: "rt_old",
      expiresAtMs: baseNow + 3_600_000,
      weightUnit: "lbs",
      isPro: true,
      connectedAt: new Date(baseNow).toISOString(),
      updatedAt: new Date(baseNow).toISOString(),
    };

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const params = new URLSearchParams(String(init?.body));
      expect(params.get("grant_type")).toBe("refresh_token");
      expect(params.get("refresh_token")).toBe("rt_old");
      return jsonResponse({
        access_token: "at_rotated",
        expires_in: 3600,
        refresh_token: "rt_rotated",
      });
    });

    // 10 minutes before expiry (> 300_000ms buffer) -> no network call
    const skipped = await refreshHevyOAuthTokenIfNeeded({
      tokenRecord: initialRecord,
      clientId: "cid_1",
      clientSecret: "csec_1",
      fetchImpl: mockFetch as unknown as typeof fetch,
      nowMs: initialRecord.expiresAtMs - 600_000,
    });
    expect(skipped.refreshed).toBe(false);
    expect(skipped.record.accessToken).toBe("at_old");
    expect(mockFetch).not.toHaveBeenCalled();

    // 4 minutes before expiry (<= 300_000ms buffer) -> proactive refresh & rotation
    const refreshTime = initialRecord.expiresAtMs - 240_000;
    const rotated = await refreshHevyOAuthTokenIfNeeded({
      tokenRecord: initialRecord,
      clientId: "cid_1",
      clientSecret: "csec_1",
      fetchImpl: mockFetch as unknown as typeof fetch,
      nowMs: refreshTime,
    });
    expect(rotated.refreshed).toBe(true);
    expect(rotated.record.accessToken).toBe("at_rotated");
    expect(rotated.record.refreshToken).toBe("rt_rotated");
    expect(rotated.record.expiresAtMs).toBe(refreshTime + 3_600_000);
    expect(rotated.record.weightUnit).toBe("lbs");
    expect(rotated.record.isPro).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe("@cutbulk/hevy-client — Hevy-Signature HMAC webhook verification", () => {
  const clientSecret = "hevy_oauth_secret_abc123";
  const rawBody = JSON.stringify({
    type: "workout.created",
    workoutId: "f1085cdb-32b2-4003-967d-53a3af8eaecb",
    userId: "5c3a9b8e-1f2d-4e6a-9b7c-0d1e2f3a4b5c",
  });

  it("verifies valid sha256=<hex> signatures and rejects tampered payloads or wrong length headers", () => {
    const validSig = computeHevyWebhookSignature(rawBody, clientSecret);

    expect(
      verifyHevyWebhookSignature({
        rawBody,
        signatureHeader: validSig,
        clientSecret,
      })
    ).toBe(true);

    expect(
      verifyHevyWebhookSignature({
        rawBody: rawBody + " ",
        signatureHeader: validSig,
        clientSecret,
      })
    ).toBe(false);

    expect(
      verifyHevyWebhookSignature({
        rawBody,
        signatureHeader: "sha256=short",
        clientSecret,
      })
    ).toBe(false);

    expect(
      verifyHevyWebhookSignature({
        rawBody,
        signatureHeader: null,
        clientSecret,
      })
    ).toBe(false);
  });

  it("parses verified Hevy-Signature webhooks and permits devWebhookSecret only when Hevy-Signature is absent", () => {
    const validSig = computeHevyWebhookSignature(rawBody, clientSecret);

    const payload = parseVerifiedHevyWebhook({
      rawBody,
      signatureHeader: validSig,
      clientSecret,
    });
    expect(payload.workoutId).toBe("f1085cdb-32b2-4003-967d-53a3af8eaecb");
    expect(payload.type).toBe("workout.created");

    // If Hevy-Signature IS present and invalid, must reject even if devWebhookSecret matches!
    expect(() =>
      parseVerifiedHevyWebhook({
        rawBody,
        signatureHeader: "sha256=0000000000000000000000000000000000000000000000000000000000000000",
        authHeader: "Bearer local_dev_secret",
        clientSecret,
        devWebhookSecret: "local_dev_secret",
      })
    ).toThrowError(HevyWebhookAuthError);

    // When Hevy-Signature is absent and devWebhookSecret is configured, accepts matching authHeader
    const devParsed = parseVerifiedHevyWebhook({
      rawBody,
      signatureHeader: null,
      authHeader: "Bearer local_dev_secret",
      devWebhookSecret: "local_dev_secret",
    });
    expect(devParsed.workoutId).toBe("f1085cdb-32b2-4003-967d-53a3af8eaecb");

    // Rejects wrong dev authHeader with HevyWebhookAuthError
    try {
      parseVerifiedHevyWebhook({
        rawBody,
        signatureHeader: undefined,
        authHeader: "Bearer wrong_secret",
        devWebhookSecret: "local_dev_secret",
      });
      expect.unreachable("Should have thrown HevyWebhookAuthError");
    } catch (err) {
      expect(err).toBeInstanceOf(HevyWebhookAuthError);
      expect((err as HevyWebhookAuthError).code).toBe("INVALID_DEV_AUTH");
    }
  });
});

describe("@cutbulk/hevy-client — Curated Exercise Catalog", () => {
  it("contains 65+ valid movements covering all 20 muscle groups and all 9 equipment categories", () => {
    expect(CURATED_HEVY_EXERCISE_CATALOG.length).toBeGreaterThanOrEqual(65);

    const ids = new Set<string>();
    const titles = new Set<string>();
    const primaryMuscles = new Set<string>();
    const equipments = new Set<string>();

    for (const entry of CURATED_HEVY_EXERCISE_CATALOG) {
      const parsed = HevyExerciseTemplateSchema.parse(entry);
      expect(ids.has(parsed.id)).toBe(false);
      expect(titles.has(parsed.title)).toBe(false);
      ids.add(parsed.id);
      titles.add(parsed.title);
      primaryMuscles.add(parsed.primary_muscle_group);
      equipments.add(parsed.equipment);
    }

    for (const muscle of HevyMuscleGroupSchema.options) {
      expect(primaryMuscles.has(muscle)).toBe(true);
    }
    for (const equip of HevyEquipmentCategorySchema.options) {
      expect(equipments.has(equip)).toBe(true);
    }

    const map = buildTemplatesMap(CURATED_HEVY_EXERCISE_CATALOG);
    expect(Object.keys(map).length).toBe(CURATED_HEVY_EXERCISE_CATALOG.length);
    expect(titles.has("Bench Press (Barbell)")).toBe(true);
    expect(titles.has("Squat (Barbell)")).toBe(true);
    expect(titles.has("Deadlift (Barbell)")).toBe(true);
    expect(titles.has("Bulgarian Split Squat")).toBe(true);
  });
});

describe("@cutbulk/hevy-client — HevyApiClient & 6 OpenAPI Pitfall Guards", () => {
  it("unwraps GET /v1/user/info { data } and retries once on 401 when onUnauthorizedRefresh is configured", async () => {
    let callCount = 0;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      callCount += 1;
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (callCount === 1) {
        expect(auth).toBe("Bearer expired_token");
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      expect(auth).toBe("Bearer refreshed_token_v2");
      return jsonResponse({
        data: {
          id: "u_123",
          username: "athlete_one",
          name: "Athlete One",
          weight_unit: "lbs",
          is_pro: false,
        },
      });
    });

    const onUnauthorizedRefresh = vi.fn(async () => "refreshed_token_v2");
    const client = new HevyApiClient({
      accessToken: "expired_token",
      fetchImpl: mockFetch as unknown as typeof fetch,
      onUnauthorizedRefresh,
    });

    const user = await client.getUserInfo();
    expect(user.username).toBe("athlete_one");
    expect(user.weight_unit).toBe("lbs");
    expect(user.is_pro).toBe(false);
    expect(onUnauthorizedRefresh).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("clamps workouts pageSize <= 10 (Pitfall #4), uses api-key header when configured, and uses pageSize=100 on exercise_templates", async () => {
    const requestedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(input);
      requestedUrls.push(urlStr);
      expect((init?.headers as Record<string, string>)["api-key"]).toBe("dev_pro_key");

      const parsedUrl = new URL(urlStr);
      if (parsedUrl.pathname === "/v1/workouts") {
        const page = Number(parsedUrl.searchParams.get("page"));
        return jsonResponse({
          page,
          page_count: 2,
          workouts: [
            {
              id: `w_${page}`,
              title: `Upper Session ${page}`,
              start_time: "2026-12-20T10:00:00Z",
              end_time: "2026-12-20T11:00:00Z",
              media: [],
              exercises: [],
            },
          ],
        });
      }

      if (parsedUrl.pathname === "/v1/exercise_templates") {
        return jsonResponse({
          page: 1,
          page_count: 1,
          exercise_templates: [CURATED_HEVY_EXERCISE_CATALOG[0]],
        });
      }

      return jsonResponse({}, 404);
    });

    const client = new HevyApiClient({
      apiKey: "dev_pro_key",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    // Request pageSize: 50 -> must clamp to 10!
    const workouts = await client.listWorkouts({ pageSize: 50, maxPages: 3 });
    expect(workouts).toHaveLength(2);
    expect(new URL(requestedUrls[0]!).searchParams.get("pageSize")).toBe("10");
    expect(new URL(requestedUrls[1]!).searchParams.get("pageSize")).toBe("10");

    const templates = await client.listExerciseTemplates();
    expect(templates).toHaveLength(1);
    expect(new URL(requestedUrls[2]!).searchParams.get("pageSize")).toBe("100");
  });

  it("maps POST /v1/routines HTTP 403 to ROUTINE_LIMIT_EXCEEDED_403 (Pitfall #2 Free 4-Routine Cap)", async () => {
    const mockFetch = vi.fn(async () =>
      jsonResponse({ error: "Routine limit reached for free account" }, 403)
    );

    const client = new HevyApiClient({
      accessToken: "valid_token",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    await expect(
      client.createRoutine({
        routine: {
          title: "Cut Upper A",
          exercises: [
            {
              exercise_template_id: "79D0BB3A",
              pinned_notes: [{ content: "[CutBulk AI] Keep top set heavy" }],
              sets: [{ type: "normal", weight_kg: 90, reps: 6 }],
            },
          ],
        },
      })
    ).rejects.toMatchObject({
      name: "HevyApiError",
      status: 403,
      code: "ROUTINE_LIMIT_EXCEEDED_403",
    });
  });

  it("Pitfall #1: upsertBodyWeightSafe POSTs on 404 (handling empty 201 body) and preserves all 16 measurement fields on 200 PUT without date/picture_url", async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body: parsedBody });

      // Date 1: 2026-12-21 does not exist -> 404 on GET, 201 empty body on POST
      if (url.endsWith("/v1/body_measurements/2026-12-21") && method === "GET") {
        return new Response("", { status: 404 });
      }
      if (url.endsWith("/v1/body_measurements") && method === "POST") {
        return new Response("", { status: 201 });
      }

      // Date 2: 2026-12-22 exists with fat_percent, lean_mass_kg, waist, picture_url
      if (url.endsWith("/v1/body_measurements/2026-12-22") && method === "GET") {
        return jsonResponse({
          date: "2026-12-22",
          weight_kg: 81.4,
          lean_mass_kg: 68.2,
          fat_percent: 16.2,
          waist: 80.5,
          chest_cm: 106.0,
          picture_url: "https://cdn.example.com/progress.jpg",
        });
      }
      if (url.endsWith("/v1/body_measurements/2026-12-22") && method === "PUT") {
        return new Response("", { status: 200 });
      }

      return jsonResponse({}, 500);
    });

    const client = new HevyApiClient({
      accessToken: "token_abc",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    // Scenario A: 404 -> POST
    const created = await client.upsertBodyWeightSafe("2026-12-21", 80.9);
    expect(created.action).toBe("created");
    expect(created.measurement.date).toBe("2026-12-21");
    expect(created.measurement.weight_kg).toBe(80.9);
    expect(calls[1]).toEqual({
      method: "POST",
      url: "https://api.hevyapp.com/v1/body_measurements",
      body: { date: "2026-12-21", weight_kg: 80.9 },
    });

    // Scenario B: 200 -> Merge all 16 mutable fields -> PUT (no date or picture_url!)
    const updated = await client.upsertBodyWeightSafe("2026-12-22", 81.1);
    expect(updated.action).toBe("updated");
    expect(updated.measurement.weight_kg).toBe(81.1);
    expect(updated.measurement.fat_percent).toBe(16.2);
    expect(updated.measurement.waist).toBe(80.5);
    expect(updated.measurement.lean_mass_kg).toBe(68.2);

    const putPayload = calls[3]!.body as Record<string, unknown>;
    expect(calls[3]!.method).toBe("PUT");
    expect("date" in putPayload).toBe(false);
    expect("picture_url" in putPayload).toBe(false);
    expect(Object.keys(putPayload).sort()).toEqual(
      [...HEVY_MEASUREMENT_MUTABLE_FIELDS].sort()
    );
    expect(putPayload.weight_kg).toBe(81.1);
    expect(putPayload.fat_percent).toBe(16.2);
    expect(putPayload.waist).toBe(80.5);
    expect(putPayload.lean_mass_kg).toBe(68.2);
    expect(putPayload.chest_cm).toBe(106.0);
    expect(putPayload.neck_cm).toBeNull();
  });

  it("Pitfall #3: uploadWorkoutImageRaw enforces <3 media pre-check and sends raw binary image/png (never multipart/form-data)", async () => {
    const pngHeaderBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    let imagePostCalled = false;

    const fullMediaFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") {
        imagePostCalled = true;
      }
      return jsonResponse({
        id: String(input).split("/").pop(),
        title: "Heavy Lower",
        start_time: "2026-12-22T15:00:00Z",
        end_time: "2026-12-22T16:10:00Z",
        media: [
          { type: "image", url: "https://cdn.example.com/1.png" },
          { type: "image", url: "https://cdn.example.com/2.png" },
          { type: "video", url: "https://cdn.example.com/3.mp4" },
        ],
        exercises: [],
      });
    });

    const blockedClient = new HevyApiClient({
      accessToken: "token_abc",
      fetchImpl: fullMediaFetch as unknown as typeof fetch,
    });

    await expect(
      blockedClient.uploadWorkoutImageRaw({
        workoutId: "w_full",
        imageBytes: pngHeaderBytes,
      })
    ).rejects.toMatchObject({
      status: 400,
      code: "MEDIA_LIMIT_OR_BAD_IMAGE_400",
    });
    expect(imagePostCalled).toBe(false);

    // Now test workout with 1 existing media item -> uploads raw binary with Content-Type: image/png
    let capturedContentType: string | undefined;
    let capturedBody: unknown;

    const okMediaFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if ((init?.method ?? "GET") === "GET") {
        return jsonResponse({
          id: "w_ok",
          title: "Heavy Lower",
          start_time: "2026-12-22T15:00:00Z",
          end_time: "2026-12-22T16:10:00Z",
          media: [{ type: "image", url: "https://cdn.example.com/1.png" }],
          exercises: [],
        });
      }
      expect(url).toBe("https://api.hevyapp.com/v1/workouts/w_ok/images");
      capturedContentType = (init?.headers as Record<string, string>)["Content-Type"];
      capturedBody = init?.body;
      return jsonResponse({
        id: "w_ok",
        title: "Heavy Lower",
        start_time: "2026-12-22T15:00:00Z",
        end_time: "2026-12-22T16:10:00Z",
        media: [
          { type: "image", url: "https://cdn.example.com/1.png" },
          { type: "image", url: "https://cdn.example.com/cutbulk-card.png" },
        ],
        exercises: [],
      });
    });

    const okClient = new HevyApiClient({
      accessToken: "token_abc",
      fetchImpl: okMediaFetch as unknown as typeof fetch,
    });

    const updatedWorkout = await okClient.uploadWorkoutImageRaw({
      workoutId: "w_ok",
      imageBytes: pngHeaderBytes,
    });

    expect(capturedContentType).toBe("image/png");
    expect(capturedContentType).not.toContain("multipart/form-data");
    expect(capturedBody).toBeInstanceOf(Uint8Array);
    expect(updatedWorkout.media).toHaveLength(2);
  });

  it("supports getExerciseHistory date filters, routine folders, updateRoutine, and 429 rate-limit typing", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";

      if (url.pathname === "/v1/exercise_history/79D0BB3A") {
        expect(url.searchParams.get("start_date")).toBe("2026-12-01T00:00:00Z");
        expect(url.searchParams.get("end_date")).toBe("2026-12-22T23:59:59Z");
        return jsonResponse({
          exercise_history: [
            {
              workout_id: "w_1",
              workout_title: "Push A",
              workout_start_time: "2026-12-20T10:00:00Z",
              workout_end_time: "2026-12-20T11:00:00Z",
              exercise_template_id: "79D0BB3A",
              weight_kg: 100,
              reps: 6,
              rpe: 8.5,
              set_type: "normal",
            },
          ],
        });
      }

      if (url.pathname === "/v1/routine_folders" && method === "POST") {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ routine_folder: { title: "CutBulk Phase 1" } });
        return jsonResponse({
          routine_folder: {
            id: 42,
            index: 1,
            title: "CutBulk Phase 1",
          },
        });
      }

      if (url.pathname === "/v1/routines/r_1" && method === "PUT") {
        return jsonResponse({
          routine: [
            {
              id: "r_1",
              title: "Cut Push A",
              folder_id: 42,
              exercises: [
                {
                  exercise_template_id: "79D0BB3A",
                  pinned_notes: [
                    {
                      id: "n_1",
                      content: "[CutBulk AI] Maintain 100kg top set",
                      created_at: "2026-12-22T10:00:00Z",
                    },
                  ],
                  sets: [{ type: "normal", weight_kg: 100, reps: 6 }],
                },
              ],
            },
          ],
        });
      }

      return new Response("", { status: 429 });
    });

    const client = new HevyApiClient({
      accessToken: "token_xyz",
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    const history = await client.getExerciseHistory("79D0BB3A", {
      startDateIso: "2026-12-01T00:00:00Z",
      endDateIso: "2026-12-22T23:59:59Z",
    });
    expect(history).toHaveLength(1);
    expect(history[0]!.weight_kg).toBe(100);
    expect(history[0]!.set_type).toBe("normal");

    const folder = await client.createRoutineFolder("CutBulk Phase 1");
    expect(folder.id).toBe(42);

    const updatedRoutine = await client.updateRoutine("r_1", {
      routine: {
        title: "Cut Push A",
        exercises: [
          {
            exercise_template_id: "79D0BB3A",
            pinned_notes: [{ content: "[CutBulk AI] Maintain 100kg top set" }],
            sets: [{ type: "normal", weight_kg: 100, reps: 6 }],
          },
        ],
      },
    });
    expect(updatedRoutine.id).toBe("r_1");
    expect(updatedRoutine.exercises[0]!.pinned_notes[0]!.content).toContain(
      "[CutBulk AI]"
    );

    await expect(client.listRoutines()).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED_429",
    });
  });
});

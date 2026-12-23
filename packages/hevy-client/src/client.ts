import {
  HEVY_MEASUREMENT_MUTABLE_FIELDS,
  HevyBodyMeasurementSchema,
  HevyExerciseHistoryEntrySchema,
  HevyExerciseTemplateSchema,
  HevyPutBodyMeasurementSchema,
  HevyRoutineFolderSchema,
  HevyRoutineSchema,
  HevyRoutineWritePayloadSchema,
  HevyUserInfoSchema,
  HevyWorkoutSchema,
  type HevyBodyMeasurement,
  type HevyExerciseHistoryEntry,
  type HevyExerciseTemplate,
  type HevyPutBodyMeasurement,
  type HevyRoutine,
  type HevyRoutineFolder,
  type HevyRoutineWritePayload,
  type HevyUserInfo,
  type HevyWorkout,
} from "@cutbulk/shared";

export const HEVY_API_BASE_URL = "https://api.hevyapp.com";
export const HEVY_MAX_STANDARD_PAGE_SIZE = 10;
export const HEVY_MAX_TEMPLATE_PAGE_SIZE = 100;
export const HEVY_MAX_WORKOUT_MEDIA_COUNT = 3;
export const HEVY_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type HevyApiErrorCode =
  | "ROUTINE_LIMIT_EXCEEDED_403"
  | "MEDIA_LIMIT_OR_BAD_IMAGE_400"
  | "UNSUPPORTED_MEDIA_415"
  | "RATE_LIMITED_429"
  | "UNAUTHORIZED_401"
  | "CONFLICT_409"
  | "NOT_FOUND_404"
  | "HEVY_HTTP_ERROR";

export class HevyApiError extends Error {
  readonly status: number;
  readonly code: HevyApiErrorCode;
  readonly responseBody?: string;

  constructor(
    status: number,
    code: HevyApiErrorCode,
    message: string,
    responseBody?: string
  ) {
    super(message);
    this.name = "HevyApiError";
    this.status = status;
    this.code = code;
    this.responseBody = responseBody;
  }
}

export type HevyAuthCredentials =
  | { accessToken: string; apiKey?: undefined }
  | { apiKey: string; accessToken?: undefined };

export type HevyApiClientOptions = HevyAuthCredentials & {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  onUnauthorizedRefresh?: () => Promise<string>;
};

interface InternalRequestOptions {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  query?: Record<string, string | number | undefined>;
  jsonBody?: unknown;
  rawBody?: Uint8Array;
  contentType?: string;
  errorCodeOverrides?: Partial<Record<number, HevyApiErrorCode>>;
}

function mapStatusToErrorCode(
  status: number,
  overrides?: Partial<Record<number, HevyApiErrorCode>>
): HevyApiErrorCode {
  if (overrides && overrides[status]) {
    return overrides[status]!;
  }
  switch (status) {
    case 401:
      return "UNAUTHORIZED_401";
    case 404:
      return "NOT_FOUND_404";
    case 409:
      return "CONFLICT_409";
    case 415:
      return "UNSUPPORTED_MEDIA_415";
    case 429:
      return "RATE_LIMITED_429";
    default:
      return "HEVY_HTTP_ERROR";
  }
}

function unwrapRoutinePayload(raw: unknown): HevyRoutine {
  if (raw && typeof raw === "object" && "routine" in raw) {
    const inner = (raw as { routine: unknown }).routine;
    return HevyRoutineSchema.parse(Array.isArray(inner) ? inner[0] : inner);
  }
  if (Array.isArray(raw)) {
    return HevyRoutineSchema.parse(raw[0]);
  }
  return HevyRoutineSchema.parse(raw);
}

export class HevyApiClient {
  private accessToken?: string;
  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly onUnauthorizedRefresh?: () => Promise<string>;

  constructor(options: HevyApiClientOptions) {
    if ("accessToken" in options && typeof options.accessToken === "string") {
      if (!options.accessToken.trim()) {
        throw new Error("HevyApiClient accessToken cannot be empty.");
      }
      this.accessToken = options.accessToken.trim();
    } else if ("apiKey" in options && typeof options.apiKey === "string") {
      if (!options.apiKey.trim()) {
        throw new Error("HevyApiClient apiKey cannot be empty.");
      }
      this.apiKey = options.apiKey.trim();
    } else {
      throw new Error("HevyApiClient requires either accessToken or apiKey.");
    }

    this.baseUrl = (options.baseUrl ?? HEVY_API_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.onUnauthorizedRefresh = options.onUnauthorizedRefresh;
  }

  private buildAuthHeaders(): Record<string, string> {
    if (this.accessToken !== undefined) {
      return { Authorization: `Bearer ${this.accessToken}` };
    }
    return { "api-key": this.apiKey! };
  }

  private buildUrl(
    path: string,
    query?: Record<string, string | number | undefined>
  ): string {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async requestJson(
    opts: InternalRequestOptions,
    isRetry = false
  ): Promise<unknown> {
    const url = this.buildUrl(opts.path, opts.query);
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...this.buildAuthHeaders(),
    };

    let body: BodyInit | undefined;
    if (opts.rawBody !== undefined) {
      headers["Content-Type"] = opts.contentType ?? "application/octet-stream";
      body = opts.rawBody as unknown as BodyInit;
    } else if (opts.jsonBody !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.jsonBody);
    }

    const response = await this.fetchImpl(url, {
      method: opts.method,
      headers,
      body,
    });

    if (
      response.status === 401 &&
      !isRetry &&
      this.accessToken !== undefined &&
      this.onUnauthorizedRefresh
    ) {
      const refreshedAccessToken = await this.onUnauthorizedRefresh();
      if (refreshedAccessToken && refreshedAccessToken.trim().length > 0) {
        this.accessToken = refreshedAccessToken.trim();
        return this.requestJson(opts, true);
      }
    }

    const rawText = await response.text();
    if (!response.ok) {
      const code = mapStatusToErrorCode(
        response.status,
        opts.errorCodeOverrides
      );
      const detail = rawText.trim().slice(0, 300);
      throw new HevyApiError(
        response.status,
        code,
        `Hevy API ${opts.method} ${opts.path} failed (${response.status} ${code})${detail ? `: ${detail}` : ""}`,
        rawText
      );
    }

    if (!rawText || rawText.trim().length === 0) {
      return null;
    }

    try {
      return JSON.parse(rawText);
    } catch {
      throw new HevyApiError(
        response.status,
        "HEVY_HTTP_ERROR",
        `Hevy API ${opts.method} ${opts.path} returned malformed JSON.`,
        rawText
      );
    }
  }

  async getUserInfo(): Promise<HevyUserInfo> {
    const json = await this.requestJson({
      method: "GET",
      path: "/v1/user/info",
    });
    const raw =
      json && typeof json === "object" && "data" in json
        ? (json as { data: unknown }).data
        : json;
    return HevyUserInfoSchema.parse(raw);
  }

  async listWorkouts(opts?: {
    maxPages?: number;
    pageSize?: number;
  }): Promise<HevyWorkout[]> {
    const maxPages = Math.max(1, Math.trunc(opts?.maxPages ?? 10));
    const pageSize = Math.max(
      1,
      Math.min(
        HEVY_MAX_STANDARD_PAGE_SIZE,
        Math.trunc(opts?.pageSize ?? HEVY_MAX_STANDARD_PAGE_SIZE)
      )
    );

    const results: HevyWorkout[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const json = (await this.requestJson({
        method: "GET",
        path: "/v1/workouts",
        query: { page, pageSize },
      })) as {
        page?: number;
        page_count?: number;
        workouts?: unknown[];
      } | null;

      const items = Array.isArray(json?.workouts) ? json!.workouts : [];
      for (const item of items) {
        results.push(HevyWorkoutSchema.parse(item));
      }

      const pageCount =
        typeof json?.page_count === "number" ? json.page_count : page;
      if (items.length === 0 || page >= pageCount) {
        break;
      }
    }

    return results;
  }

  async getWorkout(workoutId: string): Promise<HevyWorkout> {
    const json = await this.requestJson({
      method: "GET",
      path: `/v1/workouts/${encodeURIComponent(workoutId)}`,
    });
    const raw =
      json && typeof json === "object" && "workout" in json
        ? (json as { workout: unknown }).workout
        : json;
    return HevyWorkoutSchema.parse(raw);
  }

  async listRoutines(opts?: { maxPages?: number }): Promise<HevyRoutine[]> {
    const maxPages = Math.max(1, Math.trunc(opts?.maxPages ?? 10));
    const results: HevyRoutine[] = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const json = (await this.requestJson({
        method: "GET",
        path: "/v1/routines",
        query: { page, pageSize: HEVY_MAX_STANDARD_PAGE_SIZE },
      })) as {
        page?: number;
        page_count?: number;
        routines?: unknown[];
      } | null;

      const items = Array.isArray(json?.routines) ? json!.routines : [];
      for (const item of items) {
        results.push(HevyRoutineSchema.parse(item));
      }

      const pageCount =
        typeof json?.page_count === "number" ? json.page_count : page;
      if (items.length === 0 || page >= pageCount) {
        break;
      }
    }

    return results;
  }

  async getRoutine(routineId: string): Promise<HevyRoutine> {
    const json = await this.requestJson({
      method: "GET",
      path: `/v1/routines/${encodeURIComponent(routineId)}`,
    });
    return unwrapRoutinePayload(json);
  }

  async createRoutine(payload: HevyRoutineWritePayload): Promise<HevyRoutine> {
    const validated = HevyRoutineWritePayloadSchema.parse(payload);
    const json = await this.requestJson({
      method: "POST",
      path: "/v1/routines",
      jsonBody: validated,
      errorCodeOverrides: {
        403: "ROUTINE_LIMIT_EXCEEDED_403",
      },
    });
    return unwrapRoutinePayload(json);
  }

  async updateRoutine(
    routineId: string,
    payload: HevyRoutineWritePayload
  ): Promise<HevyRoutine> {
    const validated = HevyRoutineWritePayloadSchema.parse(payload);
    const json = await this.requestJson({
      method: "PUT",
      path: `/v1/routines/${encodeURIComponent(routineId)}`,
      jsonBody: validated,
    });
    return unwrapRoutinePayload(json);
  }

  async listRoutineFolders(): Promise<HevyRoutineFolder[]> {
    const maxPages = 10;
    const results: HevyRoutineFolder[] = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const json = (await this.requestJson({
        method: "GET",
        path: "/v1/routine_folders",
        query: { page, pageSize: HEVY_MAX_STANDARD_PAGE_SIZE },
      })) as {
        page?: number;
        page_count?: number;
        routine_folders?: unknown[];
      } | null;

      const items = Array.isArray(json?.routine_folders)
        ? json!.routine_folders
        : [];
      for (const item of items) {
        results.push(HevyRoutineFolderSchema.parse(item));
      }

      const pageCount =
        typeof json?.page_count === "number" ? json.page_count : page;
      if (items.length === 0 || page >= pageCount) {
        break;
      }
    }

    return results;
  }

  async createRoutineFolder(title: string): Promise<HevyRoutineFolder> {
    const trimmed = title.trim();
    if (!trimmed) {
      throw new Error("Routine folder title cannot be empty.");
    }
    const json = await this.requestJson({
      method: "POST",
      path: "/v1/routine_folders",
      jsonBody: { routine_folder: { title: trimmed } },
    });
    const raw =
      json && typeof json === "object" && "routine_folder" in json
        ? (json as { routine_folder: unknown }).routine_folder
        : json;
    return HevyRoutineFolderSchema.parse(Array.isArray(raw) ? raw[0] : raw);
  }

  async listExerciseTemplates(opts?: {
    maxPages?: number;
  }): Promise<HevyExerciseTemplate[]> {
    const maxPages = Math.max(1, Math.trunc(opts?.maxPages ?? 10));
    const results: HevyExerciseTemplate[] = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const json = (await this.requestJson({
        method: "GET",
        path: "/v1/exercise_templates",
        query: { page, pageSize: HEVY_MAX_TEMPLATE_PAGE_SIZE },
      })) as {
        page?: number;
        page_count?: number;
        exercise_templates?: unknown[];
      } | null;

      const items = Array.isArray(json?.exercise_templates)
        ? json!.exercise_templates
        : [];
      for (const item of items) {
        results.push(HevyExerciseTemplateSchema.parse(item));
      }

      const pageCount =
        typeof json?.page_count === "number" ? json.page_count : page;
      if (items.length === 0 || page >= pageCount) {
        break;
      }
    }

    return results;
  }

  async getExerciseHistory(
    exerciseTemplateId: string,
    opts?: { startDateIso?: string; endDateIso?: string }
  ): Promise<HevyExerciseHistoryEntry[]> {
    const json = (await this.requestJson({
      method: "GET",
      path: `/v1/exercise_history/${encodeURIComponent(exerciseTemplateId)}`,
      query: {
        start_date: opts?.startDateIso,
        end_date: opts?.endDateIso,
      },
    })) as { exercise_history?: unknown[] } | null;

    const items = Array.isArray(json?.exercise_history)
      ? json!.exercise_history
      : Array.isArray(json)
        ? json
        : [];
    return items.map((entry) => HevyExerciseHistoryEntrySchema.parse(entry));
  }

  async listBodyMeasurements(opts?: {
    maxPages?: number;
  }): Promise<HevyBodyMeasurement[]> {
    const maxPages = Math.max(1, Math.trunc(opts?.maxPages ?? 10));
    const results: HevyBodyMeasurement[] = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const json = (await this.requestJson({
        method: "GET",
        path: "/v1/body_measurements",
        query: { page, pageSize: HEVY_MAX_STANDARD_PAGE_SIZE },
      })) as {
        page?: number;
        page_count?: number;
        body_measurements?: unknown[];
        data?: unknown[];
      } | null;

      const items = Array.isArray(json?.body_measurements)
        ? json!.body_measurements
        : Array.isArray(json?.data)
          ? json!.data
          : [];
      for (const item of items) {
        results.push(HevyBodyMeasurementSchema.parse(item));
      }

      const pageCount =
        typeof json?.page_count === "number" ? json.page_count : page;
      if (items.length === 0 || page >= pageCount) {
        break;
      }
    }

    return results;
  }

  async getBodyMeasurementByDate(
    dateKey: string
  ): Promise<HevyBodyMeasurement | null> {
    try {
      const json = await this.requestJson({
        method: "GET",
        path: `/v1/body_measurements/${encodeURIComponent(dateKey)}`,
      });
      if (json === null) {
        return null;
      }
      const raw =
        json && typeof json === "object" && "body_measurement" in json
          ? (json as { body_measurement: unknown }).body_measurement
          : json && typeof json === "object" && "data" in json
            ? (json as { data: unknown }).data
            : json;
      return HevyBodyMeasurementSchema.parse(raw);
    } catch (error) {
      if (error instanceof HevyApiError && error.code === "NOT_FOUND_404") {
        return null;
      }
      throw error;
    }
  }

  /**
   * Pitfall #1 Safe Non-Destructive Weight Upsert:
   * - Fetches `GET /v1/body_measurements/{dateKey}` first.
   * - On `404` (`null`), calls `POST /v1/body_measurements` (`201` has empty body).
   * - On `200`, copies ALL 16 mutable fields (`HEVY_MEASUREMENT_MUTABLE_FIELDS`) so
   *   `fat_percent`, `lean_mass_kg`, `waist`, etc. are NEVER nulled out, overwrites
   *   `weight_kg`, strips `date` and `picture_url`, and calls `PUT /v1/body_measurements/{dateKey}`.
   */
  async upsertBodyWeightSafe(
    dateKey: string,
    weightKg: number
  ): Promise<{ action: "created" | "updated"; measurement: HevyBodyMeasurement }> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      throw new Error(
        `Invalid Hevy body measurement dateKey "${dateKey}"; expected YYYY-MM-DD.`
      );
    }
    if (!Number.isFinite(weightKg) || weightKg <= 0) {
      throw new Error("weightKg must be a finite positive number.");
    }

    const existing = await this.getBodyMeasurementByDate(dateKey);

    if (existing === null) {
      const postJson = await this.requestJson({
        method: "POST",
        path: "/v1/body_measurements",
        jsonBody: {
          date: dateKey,
          weight_kg: weightKg,
        },
      });

      const created =
        postJson && typeof postJson === "object"
          ? HevyBodyMeasurementSchema.parse(
              "body_measurement" in postJson
                ? (postJson as { body_measurement: unknown }).body_measurement
                : "data" in postJson
                  ? (postJson as { data: unknown }).data
                  : postJson
            )
          : HevyBodyMeasurementSchema.parse({
              date: dateKey,
              weight_kg: weightKg,
            });

      return {
        action: "created",
        measurement: created,
      };
    }

    const mutableCopy: Record<string, number | null> = {};
    for (const field of HEVY_MEASUREMENT_MUTABLE_FIELDS) {
      mutableCopy[field] = existing[field] ?? null;
    }
    mutableCopy.weight_kg = weightKg;

    const validatedPut: HevyPutBodyMeasurement =
      HevyPutBodyMeasurementSchema.parse(mutableCopy);

    const putJson = await this.requestJson({
      method: "PUT",
      path: `/v1/body_measurements/${encodeURIComponent(dateKey)}`,
      jsonBody: validatedPut,
    });

    const updated =
      putJson && typeof putJson === "object"
        ? HevyBodyMeasurementSchema.parse(
            "body_measurement" in putJson
              ? (putJson as { body_measurement: unknown }).body_measurement
              : "data" in putJson
                ? (putJson as { data: unknown }).data
                : putJson
          )
        : HevyBodyMeasurementSchema.parse({
            ...validatedPut,
            date: dateKey,
            picture_url: existing.picture_url ?? null,
          });

    return {
      action: "updated",
      measurement: updated,
    };
  }

  /**
   * Pitfall #3 Raw Binary Workout Image Upload:
   * - Pre-checks `workout.media.length < 3` unless `skipMediaCountPrecheck` is true.
   * - Sends raw binary bytes (`Uint8Array`) with `Content-Type: image/png` (or jpeg/webp),
   *   NEVER `multipart/form-data` (which fails with `415`).
   */
  async uploadWorkoutImageRaw(params: {
    workoutId: string;
    imageBytes: Uint8Array;
    contentType?: "image/png" | "image/jpeg" | "image/webp";
    skipMediaCountPrecheck?: boolean;
  }): Promise<HevyWorkout> {
    const contentType = params.contentType ?? "image/png";

    if (!params.imageBytes || params.imageBytes.byteLength === 0) {
      throw new HevyApiError(
        400,
        "MEDIA_LIMIT_OR_BAD_IMAGE_400",
        "Workout image byte buffer cannot be empty."
      );
    }

    if (params.imageBytes.byteLength >= HEVY_MAX_IMAGE_BYTES) {
      throw new HevyApiError(
        400,
        "MEDIA_LIMIT_OR_BAD_IMAGE_400",
        "Workout image exceeds Hevy 10 MB payload limit."
      );
    }

    if (!params.skipMediaCountPrecheck) {
      const currentWorkout = await this.getWorkout(params.workoutId);
      const mediaCount = currentWorkout.media?.length ?? 0;
      if (mediaCount >= HEVY_MAX_WORKOUT_MEDIA_COUNT) {
        throw new HevyApiError(
          400,
          "MEDIA_LIMIT_OR_BAD_IMAGE_400",
          `Workout ${params.workoutId} already has ${mediaCount} media items (Hevy maximum is ${HEVY_MAX_WORKOUT_MEDIA_COUNT}).`
        );
      }
    }

    const json = await this.requestJson({
      method: "POST",
      path: `/v1/workouts/${encodeURIComponent(params.workoutId)}/images`,
      rawBody: params.imageBytes,
      contentType,
      errorCodeOverrides: {
        400: "MEDIA_LIMIT_OR_BAD_IMAGE_400",
        415: "UNSUPPORTED_MEDIA_415",
      },
    });

    if (json && typeof json === "object") {
      const raw =
        "workout" in json ? (json as { workout: unknown }).workout : json;
      return HevyWorkoutSchema.parse(raw);
    }

    return this.getWorkout(params.workoutId);
  }
}

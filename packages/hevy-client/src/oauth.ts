import {
  HevyOAuthTokenRecordSchema,
  type HevyOAuthTokenRecord,
} from "@cutbulk/shared";

export const HEVY_OAUTH_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_OAUTH_TOKEN_URL = "https://hevy.com/api/token";
export const DEFAULT_OAUTH_REFRESH_BUFFER_MS = 300_000; // 5 minutes before 1-hour expiry

export class HevyOAuthError extends Error {
  readonly status: number;
  readonly responseBody?: string;

  constructor(message: string, status: number, responseBody?: string) {
    super(message);
    this.name = "HevyOAuthError";
    this.status = status;
    this.responseBody = responseBody;
  }
}

interface RawHevyTokenResponse {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  user_id?: string;
  username?: string;
  profile_pic?: string | null;
}

export function buildHevyOAuthAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const clientId = params.clientId.trim();
  const redirectUri = params.redirectUri.trim();
  const state = params.state.trim();

  if (!clientId) {
    throw new Error("Hevy OAuth clientId is required.");
  }
  if (!redirectUri) {
    throw new Error("Hevy OAuth redirectUri is required.");
  }
  if (!state) {
    throw new Error("Hevy OAuth state parameter is required.");
  }

  const url = new URL(HEVY_OAUTH_AUTHORIZE_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("state", state);
  return url.toString();
}

async function postTokenForm(
  form: URLSearchParams,
  fetchImpl: typeof fetch
): Promise<RawHevyTokenResponse> {
  const response = await fetchImpl(HEVY_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });

  const rawText = await response.text();
  if (!response.ok) {
    throw new HevyOAuthError(
      `Hevy OAuth token request failed with HTTP ${response.status}.`,
      response.status,
      rawText
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new HevyOAuthError(
      "Hevy OAuth token endpoint returned invalid JSON.",
      response.status,
      rawText
    );
  }

  if (!parsed || typeof parsed !== "object") {
    throw new HevyOAuthError(
      "Hevy OAuth token endpoint returned a non-object payload.",
      response.status,
      rawText
    );
  }

  return parsed as RawHevyTokenResponse;
}

export async function exchangeHevyAuthCode(params: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<HevyOAuthTokenRecord> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const nowMs = params.nowMs ?? Date.now();

  const form = new URLSearchParams();
  form.set("grant_type", "authorization_code");
  form.set("code", params.code);
  form.set("client_id", params.clientId);
  form.set("client_secret", params.clientSecret);
  if (params.redirectUri) {
    form.set("redirect_uri", params.redirectUri);
  }

  const data = await postTokenForm(form, fetchImpl);

  if (!data.access_token || !data.refresh_token || !data.user_id) {
    throw new HevyOAuthError(
      "Hevy OAuth code exchange response missing access_token, refresh_token, or user_id.",
      502
    );
  }

  const expiresInSec =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in) && data.expires_in > 0
      ? data.expires_in
      : 3600;
  const isoNow = new Date(nowMs).toISOString();

  return HevyOAuthTokenRecordSchema.parse({
    hevyUserId: String(data.user_id),
    username: String(data.username ?? data.user_id),
    profilePic: data.profile_pic ?? null,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAtMs: Math.round(nowMs + expiresInSec * 1000),
    weightUnit: "kg",
    isPro: false,
    connectedAt: isoNow,
    updatedAt: isoNow,
  });
}

export async function refreshHevyOAuthTokenIfNeeded(params: {
  tokenRecord: HevyOAuthTokenRecord;
  clientId: string;
  clientSecret: string;
  bufferMs?: number;
  force?: boolean;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ record: HevyOAuthTokenRecord; refreshed: boolean }> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const nowMs = params.nowMs ?? Date.now();
  const bufferMs = params.bufferMs ?? DEFAULT_OAUTH_REFRESH_BUFFER_MS;
  const remainingMs = params.tokenRecord.expiresAtMs - nowMs;

  if (!params.force && remainingMs > bufferMs) {
    return {
      record: params.tokenRecord,
      refreshed: false,
    };
  }

  const form = new URLSearchParams();
  form.set("grant_type", "refresh_token");
  form.set("refresh_token", params.tokenRecord.refreshToken);
  form.set("client_id", params.clientId);
  form.set("client_secret", params.clientSecret);

  const data = await postTokenForm(form, fetchImpl);

  if (!data.access_token) {
    throw new HevyOAuthError(
      "Hevy OAuth refresh response missing access_token.",
      502
    );
  }

  const expiresInSec =
    typeof data.expires_in === "number" && Number.isFinite(data.expires_in) && data.expires_in > 0
      ? data.expires_in
      : 3600;
  const isoNow = new Date(nowMs).toISOString();

  const updated = HevyOAuthTokenRecordSchema.parse({
    ...params.tokenRecord,
    hevyUserId: data.user_id ? String(data.user_id) : params.tokenRecord.hevyUserId,
    username: data.username ? String(data.username) : params.tokenRecord.username,
    profilePic:
      data.profile_pic !== undefined ? data.profile_pic : params.tokenRecord.profilePic,
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? params.tokenRecord.refreshToken,
    expiresAtMs: Math.round(nowMs + expiresInSec * 1000),
    updatedAt: isoNow,
  });

  return {
    record: updated,
    refreshed: true,
  };
}

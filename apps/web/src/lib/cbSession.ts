import { createHmac, timingSafeEqual } from "node:crypto";
import { CUTBULK_NAMESPACE, type WeightUnit } from "@cutbulk/shared";
import { ensureServerEnvLoaded } from "./envLoader";

export interface CutBulkSessionPayload {
  hevyUserId: string;
  username: string;
  weightUnit: WeightUnit;
  isPro: boolean;
  issuedAtMs: number;
  expiresAtMs: number;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function getSessionSecret(): string {
  ensureServerEnvLoaded();
  return (
    process.env.AUTH_SESSION_SECRET?.trim() ||
    "cutbulk-hevy-dev-only-session-secret-v1"
  );
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function createSignedSessionToken(
  params: Omit<CutBulkSessionPayload, "issuedAtMs" | "expiresAtMs"> & { nowMs?: number }
): string {
  const nowMs = params.nowMs ?? Date.now();
  const payload: CutBulkSessionPayload = {
    hevyUserId: params.hevyUserId,
    username: params.username,
    weightUnit: params.weightUnit,
    isPro: params.isPro,
    issuedAtMs: nowMs,
    expiresAtMs: nowMs + SESSION_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = createHmac("sha256", getSessionSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedSessionToken(
  token: string | undefined | null,
  nowMs = Date.now()
): CutBulkSessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, receivedSig] = parts;
  const expectedSig = createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const a = Buffer.from(expectedSig, "utf8");
  const b = Buffer.from(receivedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as CutBulkSessionPayload;
    if (!parsed.hevyUserId || parsed.expiresAtMs < nowMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readSessionFromRequest(req: Request): CutBulkSessionPayload | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const verified = verifySignedSessionToken(authHeader.slice(7).trim());
    if (verified) return verified;
  }

  const cookieHeader = req.headers.get("cookie") ?? "";
  const cookieName = `${CUTBULK_NAMESPACE.sessionCookie}=`;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(cookieName)) {
      const val = decodeURIComponent(trimmed.slice(cookieName.length));
      return verifySignedSessionToken(val);
    }
  }
  return null;
}

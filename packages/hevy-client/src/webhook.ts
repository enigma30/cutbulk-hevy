import { createHmac, timingSafeEqual } from "node:crypto";
import {
  HevyWebhookPayloadSchema,
  type HevyWebhookPayload,
} from "@cutbulk/shared";

export type HevyWebhookErrorCode =
  | "MISSING_SIGNATURE"
  | "INVALID_SIGNATURE"
  | "INVALID_DEV_AUTH"
  | "INVALID_JSON"
  | "INVALID_PAYLOAD";

export class HevyWebhookAuthError extends Error {
  readonly code: HevyWebhookErrorCode;
  readonly status: number;

  constructor(
    message: string,
    code: HevyWebhookErrorCode = "INVALID_SIGNATURE",
    status = 401
  ) {
    super(message);
    this.name = "HevyWebhookAuthError";
    this.code = code;
    this.status = status;
  }
}

export function computeHevyWebhookSignature(
  rawBody: string,
  clientSecret: string
): string {
  return (
    "sha256=" +
    createHmac("sha256", clientSecret).update(rawBody, "utf8").digest("hex")
  );
}

function timingSafeUtf8Equal(expected: string, received: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

export function verifyHevyWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  clientSecret: string;
}): boolean {
  const { rawBody, signatureHeader, clientSecret } = params;
  if (!signatureHeader || !clientSecret) {
    return false;
  }
  const expected = computeHevyWebhookSignature(rawBody, clientSecret);
  return timingSafeUtf8Equal(expected, signatureHeader);
}

export function parseVerifiedHevyWebhook(params: {
  rawBody: string;
  signatureHeader?: string | null;
  authHeader?: string | null;
  clientSecret?: string;
  devWebhookSecret?: string;
}): HevyWebhookPayload {
  const {
    rawBody,
    signatureHeader,
    authHeader,
    clientSecret,
    devWebhookSecret,
  } = params;

  const hasSignatureHeader =
    typeof signatureHeader === "string" && signatureHeader.length > 0;

  if (hasSignatureHeader) {
    const valid = verifyHevyWebhookSignature({
      rawBody,
      signatureHeader,
      clientSecret: clientSecret ?? "",
    });
    if (!valid) {
      throw new HevyWebhookAuthError(
        "Hevy-Signature HMAC verification failed.",
        "INVALID_SIGNATURE",
        401
      );
    }
  } else if (typeof devWebhookSecret === "string" && devWebhookSecret.length > 0) {
    if (!authHeader || authHeader.length === 0) {
      throw new HevyWebhookAuthError(
        "Missing webhook Authorization header for dev webhook mode.",
        "INVALID_DEV_AUTH",
        401
      );
    }
    const matchesRaw = timingSafeUtf8Equal(devWebhookSecret, authHeader);
    const matchesBearer = timingSafeUtf8Equal(
      `Bearer ${devWebhookSecret}`,
      authHeader
    );
    if (!matchesRaw && !matchesBearer) {
      throw new HevyWebhookAuthError(
        "Invalid webhook Authorization header for dev webhook mode.",
        "INVALID_DEV_AUTH",
        401
      );
    }
  } else {
    throw new HevyWebhookAuthError(
      "Missing required Hevy-Signature header.",
      "MISSING_SIGNATURE",
      401
    );
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawBody);
  } catch {
    throw new HevyWebhookAuthError(
      "Webhook body is not valid JSON.",
      "INVALID_JSON",
      400
    );
  }

  if (!rawJson || typeof rawJson !== "object") {
    throw new HevyWebhookAuthError(
      "Webhook payload must be a JSON object.",
      "INVALID_PAYLOAD",
      400
    );
  }

  const record = rawJson as Record<string, unknown>;
  const nestedPayload =
    record.payload && typeof record.payload === "object"
      ? (record.payload as Record<string, unknown>)
      : undefined;

  const normalizedCandidate = {
    type:
      typeof record.type === "string" && record.type.length > 0
        ? record.type
        : "workout.created",
    workoutId: record.workoutId ?? nestedPayload?.workoutId,
    userId: record.userId ?? nestedPayload?.userId,
  };

  const parsed = HevyWebhookPayloadSchema.safeParse(normalizedCandidate);
  if (!parsed.success || parsed.data.workoutId.trim().length === 0) {
    throw new HevyWebhookAuthError(
      "Webhook JSON does not match expected HevyWebhookPayload schema.",
      "INVALID_PAYLOAD",
      400
    );
  }

  return parsed.data;
}

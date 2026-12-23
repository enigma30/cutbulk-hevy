import { NextResponse } from "next/server";
import {
  CUTBULK_NAMESPACE,
  CutBulkAppStateSchema,
} from "@cutbulk/shared";
import { stripPhotosForCloudSync } from "@cutbulk/storage";
import {
  cbStoreGetDoc,
  cbStorePutDoc,
  checkFirestoreWriteBudget,
} from "@/lib/cbFirestoreStore";
import { readSessionFromRequest } from "@/lib/cbSession";

export async function GET(req: Request) {
  const session = readSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ authenticated: false, state: null });
  }

  const [{ data: state, backend }, { data: latestWebhook }] = await Promise.all([
    cbStoreGetDoc(CUTBULK_NAMESPACE.collections.users, session.hevyUserId),
    cbStoreGetDoc(CUTBULK_NAMESPACE.collections.hevyWebhooks, session.hevyUserId),
  ]);

  return NextResponse.json({
    authenticated: true,
    session: {
      hevyUserId: session.hevyUserId,
      username: session.username,
      weightUnit: session.weightUnit,
      isPro: session.isPro,
    },
    backend,
    state,
    latestWebhook,
  });
}

export async function POST(req: Request) {
  const session = readSessionFromRequest(req);
  if (!session) {
    // Sample Demo & unauthenticated users keep state 100% client-side (0 Firestore writes!)
    return NextResponse.json(
      { ok: false, error: "Connect Hevy OAuth to enable cloud state sync." },
      { status: 401 }
    );
  }

  const rawText = await req.text();
  if (rawText.length > CUTBULK_NAMESPACE.quotaGuardrails.maxStatePayloadBytes) {
    return NextResponse.json(
      { ok: false, error: "State payload exceeds 256 KB cloud guardrail." },
      { status: 413 }
    );
  }

  const budget = checkFirestoreWriteBudget(session.hevyUserId);
  if (!budget.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Daily cloud sync budget reached (${budget.limit}/day); changes remain saved on-device.`,
      },
      { status: 429 }
    );
  }

  try {
    const body = JSON.parse(rawText) as { state?: unknown };
    const parsed = CutBulkAppStateSchema.parse(body.state);
    const sanitized = stripPhotosForCloudSync(parsed);
    const backend = await cbStorePutDoc(
      CUTBULK_NAMESPACE.collections.users,
      session.hevyUserId,
      sanitized
    );
    return NextResponse.json({ ok: true, backend, writesUsedToday: budget.usedToday });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid state payload" },
      { status: 400 }
    );
  }
}

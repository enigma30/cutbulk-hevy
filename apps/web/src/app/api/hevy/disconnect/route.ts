import { NextResponse } from "next/server";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { cbStoreDeleteDoc } from "@/lib/cbFirestoreStore";
import { readSessionFromRequest } from "@/lib/cbSession";

/**
 * Hevy Developer Terms Clauses 7 & 9 Compliance:
 * Immediate 1-click revocation and permanent purge of stored Hevy tokens, webhooks, and routine snapshots.
 */
export async function DELETE(req: Request) {
  const session = readSessionFromRequest(req);
  if (session?.hevyUserId) {
    await Promise.all([
      cbStoreDeleteDoc(CUTBULK_NAMESPACE.collections.hevyTokens, session.hevyUserId),
      cbStoreDeleteDoc(CUTBULK_NAMESPACE.collections.hevyWebhooks, session.hevyUserId),
      cbStoreDeleteDoc(CUTBULK_NAMESPACE.collections.routineSnapshots, session.hevyUserId),
      cbStoreDeleteDoc(CUTBULK_NAMESPACE.collections.users, session.hevyUserId),
    ]);
  }

  const res = NextResponse.json({
    ok: true,
    purgedCollections: [
      CUTBULK_NAMESPACE.collections.hevyTokens,
      CUTBULK_NAMESPACE.collections.hevyWebhooks,
      CUTBULK_NAMESPACE.collections.routineSnapshots,
      CUTBULK_NAMESPACE.collections.users,
    ],
  });
  res.cookies.delete(CUTBULK_NAMESPACE.sessionCookie);
  return res;
}

import {
  HevyApiClient,
  refreshHevyOAuthTokenIfNeeded,
} from "@cutbulk/hevy-client";
import {
  CUTBULK_NAMESPACE,
  type HevyOAuthTokenRecord,
} from "@cutbulk/shared";
import { cbStoreGetDoc, cbStorePutDoc } from "./cbFirestoreStore";
import { readSessionFromRequest, type CutBulkSessionPayload } from "./cbSession";
import { ensureServerEnvLoaded } from "./envLoader";

export interface ResolvedHevyClientContext {
  client: HevyApiClient;
  userId: string;
  username: string;
  isPro: boolean;
  weightUnit: "kg" | "lbs";
  authMode: "oauth" | "dev_api_key";
}

export function resolvePublicOrigin(req: Request): string {
  const reqUrl = new URL(req.url);
  const fwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = fwdHost || req.headers.get("host")?.trim() || reqUrl.host;
  const fwdProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto =
    fwdProto ||
    (process.env.K_SERVICE || (!host.startsWith("localhost") && !host.startsWith("127.0.0.1"))
      ? "https"
      : reqUrl.protocol.replace(":", ""));
  return `${proto}://${host}`;
}

export function getHevyOAuthEnv(req?: Request): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  ensureServerEnvLoaded();
  const configuredRedirect = process.env.HEVY_REDIRECT_URI?.trim();
  const publicOrigin = req ? resolvePublicOrigin(req) : "http://localhost:3000";

  const redirectUri =
    configuredRedirect && !(process.env.K_SERVICE && configuredRedirect.includes("localhost"))
      ? configuredRedirect
      : `${publicOrigin}/api/hevy/oauth/callback`;

  return {
    clientId: process.env.HEVY_CLIENT_ID?.trim() ?? "",
    clientSecret: process.env.HEVY_CLIENT_SECRET?.trim() ?? "",
    redirectUri,
  };
}

/**
 * Resolves an authenticated HevyApiClient for either:
 * 1) A signed-in Hevy OAuth user (`cb_session` cookie / Bearer token -> `cb_hevy_tokens/{hevyUserId}` with auto 5-min refresh)
 * 2) A developer passing an explicit `devApiKey` in request body/header for local testing.
 */
export async function resolveHevyClientFromRequest(
  req: Request,
  devApiKey?: string
): Promise<{
  ctx: ResolvedHevyClientContext | null;
  session: CutBulkSessionPayload | null;
}> {
  const session = readSessionFromRequest(req);

  if (session?.hevyUserId) {
    const { data: tokenRec } = await cbStoreGetDoc<HevyOAuthTokenRecord>(
      CUTBULK_NAMESPACE.collections.hevyTokens,
      session.hevyUserId
    );
    if (tokenRec) {
      const { clientId, clientSecret } = getHevyOAuthEnv();
      let activeRecord = tokenRec;

      if (clientId && clientSecret) {
        const refreshed = await refreshHevyOAuthTokenIfNeeded({
          tokenRecord: tokenRec,
          clientId,
          clientSecret,
        });
        if (refreshed.refreshed) {
          activeRecord = refreshed.record;
          await cbStorePutDoc(
            CUTBULK_NAMESPACE.collections.hevyTokens,
            activeRecord.hevyUserId,
            activeRecord
          );
        }
      }

      const client = new HevyApiClient({
        accessToken: activeRecord.accessToken,
        onUnauthorizedRefresh:
          clientId && clientSecret
            ? async () => {
                const forced = await refreshHevyOAuthTokenIfNeeded({
                  tokenRecord: activeRecord,
                  clientId,
                  clientSecret,
                  force: true,
                });
                activeRecord = forced.record;
                await cbStorePutDoc(
                  CUTBULK_NAMESPACE.collections.hevyTokens,
                  activeRecord.hevyUserId,
                  activeRecord
                );
                return activeRecord.accessToken;
              }
            : undefined,
      });

      return {
        session,
        ctx: {
          client,
          userId: activeRecord.hevyUserId,
          username: activeRecord.username,
          isPro: activeRecord.isPro,
          weightUnit: activeRecord.weightUnit,
          authMode: "oauth",
        },
      };
    }
  }

  const trimmedDevKey = devApiKey?.trim() || req.headers.get("x-hevy-dev-api-key")?.trim();
  if (trimmedDevKey) {
    const client = new HevyApiClient({ apiKey: trimmedDevKey });
    return {
      session,
      ctx: {
        client,
        userId: session?.hevyUserId ?? "dev_apikey_user",
        username: session?.username ?? "dev_tester",
        isPro: true,
        weightUnit: session?.weightUnit ?? "kg",
        authMode: "dev_api_key",
      },
    };
  }

  return { session, ctx: null };
}

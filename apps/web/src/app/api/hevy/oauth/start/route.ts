import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { buildHevyOAuthAuthorizeUrl } from "@cutbulk/hevy-client";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { getHevyOAuthEnv, resolvePublicOrigin } from "@/lib/hevyServerHelper";

export async function GET(req: Request) {
  const publicOrigin = resolvePublicOrigin(req);
  const { clientId, redirectUri } = getHevyOAuthEnv(req);

  if (!clientId) {
    return NextResponse.redirect(
      new URL("/?oauth_error=missing_hevy_client_id", publicOrigin)
    );
  }

  const state = randomBytes(24).toString("base64url");
  const authorizeUrl = buildHevyOAuthAuthorizeUrl({
    clientId,
    redirectUri,
    state,
  });

  const res = NextResponse.redirect(authorizeUrl);
  res.cookies.set(CUTBULK_NAMESPACE.oauthStateCookie, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: publicOrigin.startsWith("https:"),
    maxAge: 600,
    path: "/",
  });
  return res;
}

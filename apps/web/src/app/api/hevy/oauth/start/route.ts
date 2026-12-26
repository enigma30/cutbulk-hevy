import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { buildHevyOAuthAuthorizeUrl } from "@cutbulk/hevy-client";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { getHevyOAuthEnv, resolvePublicOrigin } from "@/lib/hevyServerHelper";

function isAllowedMobileReturnUri(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith("cutbulk://") || trimmed.startsWith("exp://")) &&
    trimmed.length <= 240
  ) {
    return trimmed;
  }
  return null;
}

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const publicOrigin = resolvePublicOrigin(req);
  const { clientId, redirectUri } = getHevyOAuthEnv(req);

  if (!clientId) {
    return NextResponse.redirect(
      new URL("/?oauth_error=missing_hevy_client_id", publicOrigin)
    );
  }

  const mobileReturnUri =
    isAllowedMobileReturnUri(reqUrl.searchParams.get("return_to")) ??
    (reqUrl.searchParams.get("client") === "mobile" ? "cutbulk://auth" : null);

  const nonce = randomBytes(20).toString("base64url");
  const state = mobileReturnUri
    ? `m.${Buffer.from(mobileReturnUri, "utf8").toString("base64url")}.${nonce}`
    : nonce;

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

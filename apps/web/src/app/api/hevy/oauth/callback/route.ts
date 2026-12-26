import { NextResponse } from "next/server";
import { exchangeHevyAuthCode, HevyApiClient } from "@cutbulk/hevy-client";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { cbStorePutDoc } from "@/lib/cbFirestoreStore";
import { createSignedSessionToken } from "@/lib/cbSession";
import { getHevyOAuthEnv, resolvePublicOrigin } from "@/lib/hevyServerHelper";

function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get("cookie") ?? "";
  const prefix = `${name}=`;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

function decodeMobileReturnUriFromVerifiedState(state: string): string | null {
  if (!state.startsWith("m.")) return null;
  const parts = state.split(".");
  if (parts.length !== 3) return null;
  try {
    const decoded = Buffer.from(parts[1], "base64url").toString("utf8");
    if (
      (decoded.startsWith("cutbulk://") || decoded.startsWith("exp://")) &&
      decoded.length <= 240
    ) {
      return decoded;
    }
  } catch {
    return null;
  }
  return null;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const publicOrigin = resolvePublicOrigin(req);
  const code = url.searchParams.get("code")?.trim();
  const state = url.searchParams.get("state")?.trim();
  const expectedState = readCookie(req, CUTBULK_NAMESPACE.oauthStateCookie);

  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/?oauth_error=invalid_state_or_code", publicOrigin));
  }

  const { clientId, clientSecret, redirectUri } = getHevyOAuthEnv(req);
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL("/?oauth_error=server_oauth_unconfigured", publicOrigin));
  }

  try {
    const tokenRecord = await exchangeHevyAuthCode({
      code,
      clientId,
      clientSecret,
      redirectUri,
    });

    const client = new HevyApiClient({ accessToken: tokenRecord.accessToken });
    try {
      const userInfo = await client.getUserInfo();
      tokenRecord.weightUnit = userInfo.weight_unit ?? "kg";
      tokenRecord.isPro = Boolean(userInfo.is_pro);
      if (userInfo.username) tokenRecord.username = userInfo.username;
    } catch {
      // Non-fatal if read-profile scope is unavailable
    }

    await cbStorePutDoc(
      CUTBULK_NAMESPACE.collections.hevyTokens,
      tokenRecord.hevyUserId,
      tokenRecord
    );

    const sessionJwt = createSignedSessionToken({
      hevyUserId: tokenRecord.hevyUserId,
      username: tokenRecord.username,
      weightUnit: tokenRecord.weightUnit,
      isPro: tokenRecord.isPro,
    });

    const mobileReturnUri = decodeMobileReturnUriFromVerifiedState(state);
    const redirectTarget = mobileReturnUri
      ? `${mobileReturnUri}${mobileReturnUri.includes("?") ? "&" : "?"}hevy_token=${encodeURIComponent(
          sessionJwt
        )}&username=${encodeURIComponent(tokenRecord.username)}&unit=${encodeURIComponent(
          tokenRecord.weightUnit
        )}`
      : new URL("/?hevy_connected=1", publicOrigin).toString();

    const res = NextResponse.redirect(redirectTarget);
    res.cookies.delete(CUTBULK_NAMESPACE.oauthStateCookie);
    res.cookies.set(CUTBULK_NAMESPACE.sessionCookie, sessionJwt, {
      httpOnly: true,
      sameSite: "lax",
      secure: publicOrigin.startsWith("https:"),
      maxAge: 30 * 24 * 60 * 60,
      path: "/",
    });
    return res;
  } catch {
    return NextResponse.redirect(new URL("/?oauth_error=token_exchange_failed", publicOrigin));
  }
}

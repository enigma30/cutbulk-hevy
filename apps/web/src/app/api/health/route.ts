import { NextResponse } from "next/server";
import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { getHevyOAuthEnv } from "@/lib/hevyServerHelper";

export async function GET() {
  const oauth = getHevyOAuthEnv();
  return NextResponse.json({
    ok: true,
    service: CUTBULK_NAMESPACE.cloudRunService,
    appName: CUTBULK_NAMESPACE.appName,
    namespacePrefix: CUTBULK_NAMESPACE.firestorePrefix,
    hevyOAuthConfigured: Boolean(oauth.clientId && oauth.clientSecret),
    geminiServerConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    timestamp: new Date().toISOString(),
  });
}

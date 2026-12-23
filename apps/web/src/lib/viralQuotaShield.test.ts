import { describe, expect, it } from "vitest";
import { createSignedSessionToken, verifySignedSessionToken } from "./cbSession";
import { createViralAiQuotaShield } from "./viralQuotaShield";

describe("5-Layer Viral Reddit Billing & Session Shield", () => {
  it("blocks anonymous/bot traffic from consuming server Gemini quota", () => {
    const shield = createViralAiQuotaShield({
      perUserDailyLimit: 2,
      perUserRpmLimit: 2,
      globalDailyLimit: 5,
    });

    const anon = shield.checkAndConsume({ userId: null, isAuthenticatedHevyUser: false });
    expect(anon.allowed).toBe(false);
    expect(anon.globalUsedToday).toBe(0);

    const first = shield.checkAndConsume({ userId: "hevy_u1", isAuthenticatedHevyUser: true });
    const second = shield.checkAndConsume({ userId: "hevy_u1", isAuthenticatedHevyUser: true });
    const third = shield.checkAndConsume({ userId: "hevy_u1", isAuthenticatedHevyUser: true });

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
  });

  it("signs and verifies stateless cb_session tokens with timing-safe HMAC", () => {
    const token = createSignedSessionToken({
      hevyUserId: "uuid-athlete-1",
      username: "alex_lifts",
      weightUnit: "lbs",
      isPro: true,
      nowMs: 1_700_000_000_000,
    });

    const verified = verifySignedSessionToken(token, 1_700_000_050_000);
    expect(verified?.username).toBe("alex_lifts");
    expect(verified?.weightUnit).toBe("lbs");
    expect(verifySignedSessionToken(`${token}tampered`, 1_700_000_050_000)).toBeNull();
  });
});

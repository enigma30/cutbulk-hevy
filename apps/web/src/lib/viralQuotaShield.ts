import { CUTBULK_NAMESPACE } from "@cutbulk/shared";
import { ensureServerEnvLoaded } from "./envLoader";

export interface ViralAiQuotaDecision {
  allowed: boolean;
  reason?: string;
  userUsedToday: number;
  userDailyLimit: number;
  globalUsedToday: number;
  globalDailyLimit: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function createViralAiQuotaShield(opts?: {
  perUserDailyLimit?: number;
  perUserRpmLimit?: number;
  globalDailyLimit?: number;
  nowFn?: () => number;
}) {
  const nowFn = opts?.nowFn ?? (() => Date.now());
  let activeUtcDate = "";
  let globalUsedToday = 0;
  const userDailyMap = new Map<string, number>();
  const userMinuteMap = new Map<string, number[]>();

  function getLimits() {
    ensureServerEnvLoaded();
    return {
      perUserDailyLimit:
        opts?.perUserDailyLimit ??
        parsePositiveInt(
          process.env.GEMINI_PER_USER_DAILY_LIMIT,
          CUTBULK_NAMESPACE.quotaGuardrails.perUserDailyAiLimit
        ),
      perUserRpmLimit:
        opts?.perUserRpmLimit ??
        parsePositiveInt(
          process.env.GEMINI_PER_USER_RPM_LIMIT,
          CUTBULK_NAMESPACE.quotaGuardrails.perUserRpmAiLimit
        ),
      globalDailyLimit:
        opts?.globalDailyLimit ??
        parsePositiveInt(
          process.env.GEMINI_GLOBAL_DAILY_LIMIT,
          CUTBULK_NAMESPACE.quotaGuardrails.globalDailyAiLimit
        ),
    };
  }

  function rolloverIfNeeded(nowMs: number) {
    const utcDay = new Date(nowMs).toISOString().slice(0, 10);
    if (utcDay !== activeUtcDate) {
      activeUtcDate = utcDay;
      globalUsedToday = 0;
      userDailyMap.clear();
      userMinuteMap.clear();
    }
  }

  function checkAndConsume(params: {
    userId: string | null | undefined;
    isAuthenticatedHevyUser: boolean;
  }): ViralAiQuotaDecision {
    const nowMs = nowFn();
    rolloverIfNeeded(nowMs);
    const { perUserDailyLimit, perUserRpmLimit, globalDailyLimit } = getLimits();

    if (!params.isAuthenticatedHevyUser || !params.userId) {
      return {
        allowed: false,
        reason:
          "Unauthenticated/Demo traffic uses $0 deterministic engine (connect Hevy OAuth or enter a private BYOK key for live VLM calls).",
        userUsedToday: 0,
        userDailyLimit: perUserDailyLimit,
        globalUsedToday,
        globalDailyLimit,
      };
    }

    const uid = params.userId;
    const userUsed = userDailyMap.get(uid) ?? 0;

    if (globalUsedToday >= globalDailyLimit) {
      return {
        allowed: false,
        reason: `Global daily free-tier shield reached (${globalUsedToday}/${globalDailyLimit}) — automatically using $0 deterministic engine.`,
        userUsedToday: userUsed,
        userDailyLimit: perUserDailyLimit,
        globalUsedToday,
        globalDailyLimit,
      };
    }

    if (userUsed >= perUserDailyLimit) {
      return {
        allowed: false,
        reason: `Per-user daily free-tier cap reached (${userUsed}/${perUserDailyLimit}) — using $0 deterministic engine (or add private BYOK key).`,
        userUsedToday: userUsed,
        userDailyLimit: perUserDailyLimit,
        globalUsedToday,
        globalDailyLimit,
      };
    }

    const recent = (userMinuteMap.get(uid) ?? []).filter((ts) => ts > nowMs - 60_000);
    if (recent.length >= perUserRpmLimit) {
      userMinuteMap.set(uid, recent);
      return {
        allowed: false,
        reason: `Per-minute rate limit (${perUserRpmLimit}/min) — using $0 deterministic engine.`,
        userUsedToday: userUsed,
        userDailyLimit: perUserDailyLimit,
        globalUsedToday,
        globalDailyLimit,
      };
    }

    recent.push(nowMs);
    userMinuteMap.set(uid, recent);
    userDailyMap.set(uid, userUsed + 1);
    globalUsedToday += 1;

    return {
      allowed: true,
      userUsedToday: userUsed + 1,
      userDailyLimit: perUserDailyLimit,
      globalUsedToday,
      globalDailyLimit,
    };
  }

  return { checkAndConsume };
}

export const globalViralAiQuotaShield = createViralAiQuotaShield();

/**
 * Centralized isolation namespace for CutBulk AI (`cutbulk-hevy`).
 * Guarantees standalone `cb_*` and `cutbulk_hevy_*` namespace isolation.
 */
export const CUTBULK_NAMESPACE = {
  appName: "CutBulk AI",
  tagline: "Smart Cut & Bulk Routine Coach for Hevy",
  cloudRunService: "cutbulk-hevy",
  firestorePrefix: "cb",
  collections: {
    kitchens: "cb_kitchens",
    users: "cb_users",
    hevyTokens: "cb_hevy_tokens",
    hevyWebhooks: "cb_hevy_webhooks",
    routineSnapshots: "cb_routine_snapshots",
    usage: "cb_usage",
  },
  localDataDir: ".cutbulk-data",
  localStorage: {
    appState: "cutbulk_hevy_state_v1",
    demoState: "cutbulk_hevy_demo_v1",
    identity: "cutbulk_hevy_identity_v1",
    byokAi: "cutbulk_hevy_byok_v1",
    hevyDevKey: "cutbulk_hevy_dev_key_v1",
  },
  sessionCookie: "cb_session",
  oauthStateCookie: "cb_hevy_oauth_state",
  headers: {
    platform: "x-cb-platform",
    userId: "x-cb-user-id",
  },
  defaults: {
    kitchenId: "cb_kitchen_default",
    userId: "lifter_primary",
  },
  /**
   * 5-Layer Viral Traffic / Reddit Billing & Abuse Guardrails
   */
  quotaGuardrails: {
    perUserDailyAiLimit: 5,
    perUserRpmAiLimit: 2,
    globalDailyAiLimit: 150,
    maxAiRequestBytes: 614_400, // 600 KB
    maxGeminiOutputTokens: 900,
    maxStatePayloadBytes: 262_144, // 256 KB (photos stripped)
    maxDailyStateWritesPerUser: 60,
    clientSyncDebounceMs: 15_000,
  },
} as const;

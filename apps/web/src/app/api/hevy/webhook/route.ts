import { NextResponse } from "next/server";
import {
  CURATED_HEVY_TEMPLATES_BY_ID,
  HevyApiClient,
  HevyWebhookAuthError,
  parseVerifiedHevyWebhook,
  refreshHevyOAuthTokenIfNeeded,
} from "@cutbulk/hevy-client";
import {
  analyzeWorkoutNotesAgainst36hNutrients,
  classifyHevyWorkoutDemand,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
} from "@cutbulk/phase-engine";
import {
  CUTBULK_NAMESPACE,
  toLocalDateKey,
  type CutBulkAppState,
  type HevyOAuthTokenRecord,
} from "@cutbulk/shared";
import { cbStoreGetDoc, cbStorePutDoc } from "@/lib/cbFirestoreStore";
import { ensureServerEnvLoaded } from "@/lib/envLoader";
import { getHevyOAuthEnv } from "@/lib/hevyServerHelper";
import { renderWorkoutTelemetryPng800 } from "@/lib/shareCardPng";

export async function POST(req: Request) {
  ensureServerEnvLoaded();
  const rawBody = await req.text();
  const { clientId, clientSecret } = getHevyOAuthEnv();

  // Layer 4 Cost Shield: Verify HMAC-SHA256 in memory BEFORE touching Firestore!
  let event;
  try {
    event = parseVerifiedHevyWebhook({
      rawBody,
      signatureHeader: req.headers.get("hevy-signature"),
      authHeader: req.headers.get("authorization"),
      clientSecret: clientSecret || undefined,
      devWebhookSecret: process.env.HEVY_DEV_WEBHOOK_AUTH?.trim() || undefined,
    });
  } catch (err) {
    const status = err instanceof HevyWebhookAuthError ? 401 : 400;
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid webhook signature" },
      { status }
    );
  }

  const targetUserId = event.userId ?? "dev_apikey_user";
  const { data: tokenRec } = await cbStoreGetDoc<HevyOAuthTokenRecord>(
    CUTBULK_NAMESPACE.collections.hevyTokens,
    targetUserId
  );

  if (!tokenRec) {
    return NextResponse.json({
      ok: true,
      processed: false,
      reason: "Verified webhook received, no active OAuth token record stored for userId.",
    });
  }

  let activeToken = tokenRec;
  if (clientId && clientSecret) {
    const refreshed = await refreshHevyOAuthTokenIfNeeded({
      tokenRecord: tokenRec,
      clientId,
      clientSecret,
    });
    if (refreshed.refreshed) {
      activeToken = refreshed.record;
      await cbStorePutDoc(
        CUTBULK_NAMESPACE.collections.hevyTokens,
        activeToken.hevyUserId,
        activeToken
      );
    }
  }

  const hevyClient = new HevyApiClient({ accessToken: activeToken.accessToken });
  const workout = await hevyClient.getWorkout(event.workoutId);
  const demand = classifyHevyWorkoutDemand(workout, CURATED_HEVY_TEMPLATES_BY_ID);

  const { data: userState } = await cbStoreGetDoc<CutBulkAppState>(
    CUTBULK_NAMESPACE.collections.users,
    targetUserId
  );

  let noteDiagnostic = null;
  let shareCardUploaded = false;
  let dailyFuel = null;

  if (userState) {
    const workoutDateKey = toLocalDateKey(workout.start_time);
    const tdee = computeAdaptiveTdee({
      profile: userState.profile,
      phaseConfig: userState.phaseConfig,
      scaleEntries: userState.scaleEntries,
      mealLogs: userState.mealLogs,
      confirmedLowCalorieDateKeys: userState.confirmedLowCalorieDateKeys,
      referenceDateKey: workoutDateKey,
    });
    dailyFuel = computeDailyFuelTarget({
      dateKey: workoutDateKey,
      profile: userState.profile,
      phaseConfig: userState.phaseConfig,
      tdee,
      todayWorkout: workout,
      templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
    });
    noteDiagnostic = analyzeWorkoutNotesAgainst36hNutrients({
      workout,
      mealLogs: userState.mealLogs,
      dailyTarget: dailyFuel.targets,
    });

    // Strictly opt-in 800x800 Workout Feed Card (<3 existing media items)
    if (
      userState.phaseConfig.optInWorkoutShareCard &&
      (workout.media?.length ?? 0) < 3
    ) {
      try {
        const workingSets = workout.exercises.reduce(
          (acc, ex) => acc + ex.sets.filter((s) => s.type !== "warmup").length,
          0
        );
        const png = renderWorkoutTelemetryPng800({
          workoutTitle: workout.title,
          phaseLabel: `${userState.phaseConfig.phaseType.replace("_", " ").toUpperCase()} · AUTOPILOT`,
          tonnageText: `${Math.round(demand.tonnageKg).toLocaleString()} KG`,
          setsCount: workingSets,
          liftDayCarbBumpText: `${dailyFuel.liftDayDeltaKcal >= 0 ? "+" : ""}${dailyFuel.liftDayDeltaKcal} KCAL LIFT TARGET`,
          netTargetText: `${dailyFuel.netTargetKcal} KCAL · ${Math.round(dailyFuel.targets.proteinG)}G P`,
          strengthRetentionPct: 99.5,
          shieldStatusText: "CUTBULK AI: PHASE LOCKED",
        });
        await hevyClient.uploadWorkoutImageRaw({
          workoutId: workout.id,
          imageBytes: new Uint8Array(png),
          contentType: "image/png",
          skipMediaCountPrecheck: true,
        });
        shareCardUploaded = true;
      } catch {
        // Non-fatal if image quota reached
      }
    }
  }

  const webhookRecord = {
    receivedAt: new Date().toISOString(),
    workoutId: workout.id,
    workoutTitle: workout.title,
    demandTier: demand.tier,
    tonnageKg: demand.tonnageKg,
    liftDayDeltaKcal: dailyFuel?.liftDayDeltaKcal ?? 0,
    noteDiagnostic,
    shareCardUploaded,
  };

  await cbStorePutDoc(
    CUTBULK_NAMESPACE.collections.hevyWebhooks,
    targetUserId,
    webhookRecord
  );

  return NextResponse.json({
    ok: true,
    processed: true,
    webhookRecord,
  });
}

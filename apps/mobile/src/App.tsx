import React, { useMemo, useState } from "react";
import {
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { CURATED_HEVY_TEMPLATES_BY_ID } from "@cutbulk/hevy-client/catalog";
import { aggregateDailyNutrients, solveMacroGapFromPantry } from "@cutbulk/nutrition-engine";
import {
  analyzeCompoundExerciseHistory,
  computeAdaptiveTdee,
  computeDailyFuelTarget,
  createSampleDemoState,
  evaluatePhaseHealth,
  SAMPLE_DEMO_REFERENCE_DATE_KEY,
  type SampleDemoScenario,
} from "@cutbulk/phase-engine";
import { formatWeight } from "@cutbulk/shared";

const PRODUCTION_WEB_ORIGIN = "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app";

export default function App() {
  const [scenario, setScenario] = useState<SampleDemoScenario>("baseline_cut");
  const demo = useMemo(() => createSampleDemoState(scenario), [scenario]);

  const tdee = useMemo(
    () =>
      computeAdaptiveTdee({
        profile: demo.profile,
        phaseConfig: demo.phaseConfig,
        scaleEntries: demo.scaleEntries,
        mealLogs: demo.mealLogs,
        confirmedLowCalorieDateKeys: demo.confirmedLowCalorieDateKeys,
        referenceDateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
      }),
    [demo]
  );

  const todayWorkout = demo.hevyWorkouts.find((w) =>
    w.start_time.startsWith(SAMPLE_DEMO_REFERENCE_DATE_KEY)
  );

  const fuel = useMemo(
    () =>
      computeDailyFuelTarget({
        dateKey: SAMPLE_DEMO_REFERENCE_DATE_KEY,
        profile: demo.profile,
        phaseConfig: demo.phaseConfig,
        tdee,
        todayWorkout,
        templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      }),
    [demo, tdee, todayWorkout]
  );

  const compoundDiagnostics = useMemo(
    () =>
      Object.entries(demo.demoExerciseHistory).map(([id, entries]) =>
        analyzeCompoundExerciseHistory({
          exerciseTemplateId: id,
          exerciseTitle: CURATED_HEVY_TEMPLATES_BY_ID[id]?.title ?? id,
          entries,
        })
      ),
    [demo]
  );

  const shield = useMemo(
    () =>
      evaluatePhaseHealth({
        phaseConfig: demo.phaseConfig,
        tdee,
        compoundDiagnostics,
        routines: demo.hevyRoutines,
        templatesById: CURATED_HEVY_TEMPLATES_BY_ID,
      }),
    [demo, tdee, compoundDiagnostics]
  );

  const todayConsumed = useMemo(
    () =>
      aggregateDailyNutrients(
        demo.mealLogs.filter((m) => m.dateKey === SAMPLE_DEMO_REFERENCE_DATE_KEY)
      ),
    [demo]
  );

  const solver = useMemo(
    () =>
      solveMacroGapFromPantry({
        remainingCalories: Math.max(0, fuel.netTargetKcal - todayConsumed.calories),
        remainingProteinG: Math.max(0, fuel.targets.proteinG - todayConsumed.proteinG),
        remainingCarbsG: Math.max(0, fuel.targets.carbsG - todayConsumed.carbsG),
        recipes: demo.recipes,
        brands: demo.brands,
        limit: 2,
      }),
    [fuel, todayConsumed, demo]
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.headerRow}>
          <Text style={styles.brand}>CutBulk AI · Native Companion</Text>
          <TouchableOpacity
            style={styles.oauthBtn}
            onPress={() => void Linking.openURL(`${PRODUCTION_WEB_ORIGIN}/api/hevy/oauth/start`)}
          >
            <Text style={styles.oauthBtnText}>Connect Hevy</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.scenarioRow}>
          {(
            [
              ["baseline_cut", "Wk4 Cut"],
              ["heavy_leg_webhook", "Leg Webhook"],
              ["cut_shield_alert", "Cut Shield"],
              ["lean_bulk_unlock", "Lean Bulk"],
            ] as const
          ).map(([id, label]) => (
            <TouchableOpacity
              key={id}
              style={[styles.pill, scenario === id && styles.pillActive]}
              onPress={() => setScenario(id)}
            >
              <Text style={styles.pillText}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.eyebrow}>TODAY NET FUEL TARGET</Text>
          <Text style={styles.heroKcal}>
            {Math.round(todayConsumed.calories)} / {fuel.netTargetKcal} kcal
          </Text>
          <Text style={styles.subText}>
            Base {fuel.basePhaseKcal} + Hevy Shift {fuel.liftDayDeltaKcal >= 0 ? "+" : ""}
            {fuel.liftDayDeltaKcal} kcal · {Math.round(fuel.targets.proteinG)}g P /{" "}
            {Math.round(fuel.targets.carbsG)}g C / {Math.round(fuel.targets.fatG)}g F
          </Text>
          <Text style={styles.subText}>
            7d Trend: {formatWeight(tdee.currentTrendWeightKg, "kg")} · True TDEE:{" "}
            {Math.round(tdee.estimatedTdeeKcal)} kcal/d
          </Text>
        </View>

        <View
          style={[
            styles.card,
            shield.status === "cut_shield_alert" ? styles.cardAmber : styles.cardEmerald,
          ]}
        >
          <Text style={styles.eyebrow}>
            STRENGTH RETENTION ({shield.strengthRetentionPct.toFixed(1)}%)
          </Text>
          <Text style={styles.cardTitle}>{shield.headline}</Text>
          <Text style={styles.subText}>{shield.rationale}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.eyebrow}>CLOSE MY MACROS (DETERMINISTIC SOLVER)</Text>
          {solver.map((s) => (
            <View key={s.id} style={styles.solverItem}>
              <Text style={styles.solverLabel}>{s.label}</Text>
              <Text style={styles.subText}>
                {Math.round(s.totalNutrients.calories)} kcal ·{" "}
                {Math.round(s.totalNutrients.proteinG)}g P ·{" "}
                {Math.round(s.totalNutrients.carbsG)}g C
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B0F17" },
  container: { padding: 18, gap: 14 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { color: "#F8FAFC", fontSize: 19, fontWeight: "800" },
  oauthBtn: { backgroundColor: "#2563EB", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  oauthBtnText: { color: "#FFFFFF", fontWeight: "700", fontSize: 13 },
  scenarioRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#161F2F",
    borderWidth: 1,
    borderColor: "#25344D",
  },
  pillActive: { borderColor: "#3B82F6", backgroundColor: "#1E3A8A" },
  pillText: { color: "#E2E8F0", fontSize: 12, fontWeight: "700" },
  card: {
    backgroundColor: "#161F2F",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#25344D",
    gap: 6,
  },
  cardAmber: { borderColor: "#F59E0B" },
  cardEmerald: { borderColor: "#10B981" },
  eyebrow: { color: "#8B9BB4", fontSize: 11, fontWeight: "800", letterSpacing: 0.8 },
  heroKcal: { color: "#F8FAFC", fontSize: 28, fontWeight: "800" },
  cardTitle: { color: "#F8FAFC", fontSize: 16, fontWeight: "700" },
  subText: { color: "#CBD5E1", fontSize: 13, lineHeight: 19 },
  solverItem: { paddingTop: 6, borderTopWidth: 1, borderTopColor: "#25344D" },
  solverLabel: { color: "#F8FAFC", fontSize: 14, fontWeight: "700" },
});

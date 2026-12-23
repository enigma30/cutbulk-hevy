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
  forecastMuscleRetentionAndSwaps,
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

  const forecast = useMemo(
    () =>
      forecastMuscleRetentionAndSwaps({
        phaseConfig: demo.phaseConfig,
        tdee,
        compoundDiagnostics,
        exerciseHistoryById: demo.demoExerciseHistory,
        routines: demo.hevyRoutines,
        avgDailyProteinG7d: 165,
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
          <Text style={styles.brand}>CutBulk · Hevy Companion</Text>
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
              ["baseline_cut", "Wk 4 Cut"],
              ["heavy_leg_webhook", "Leg Day"],
              ["cut_shield_alert", "Muscle-Loss Drop"],
              ["lean_bulk_unlock", "Lean Bulk"],
            ] as const
          ).map(([id, label]) => (
            <TouchableOpacity
              key={id}
              style={[styles.pill, scenario === id && styles.pillActive]}
              onPress={() => setScenario(id)}
            >
              <Text style={[styles.pillText, scenario === id && styles.pillTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.eyebrow}>DAILY CALORIES & MACROS</Text>
          <Text style={styles.heroKcal}>
            {Math.round(todayConsumed.calories)} / {fuel.netTargetKcal} kcal
          </Text>
          <Text style={styles.subText}>
            Base {fuel.basePhaseKcal} + Training Shift {fuel.liftDayDeltaKcal >= 0 ? "+" : ""}
            {fuel.liftDayDeltaKcal} kcal · {Math.round(fuel.targets.proteinG)}g P /{" "}
            {Math.round(fuel.targets.carbsG)}g C / {Math.round(fuel.targets.fatG)}g F
          </Text>
          <Text style={styles.subText}>
            7d Trend: {formatWeight(tdee.currentTrendWeightKg, "kg")} · Expenditure:{" "}
            {Math.round(tdee.estimatedTdeeKcal)} kcal/d
          </Text>
        </View>

        <View
          style={[
            styles.card,
            forecast.losingMuscleMassFlag ? styles.cardAlert : styles.cardClean,
          ]}
        >
          <Text style={styles.eyebrow}>MUSCLE RETENTION & NEXT SESSION</Text>
          <Text style={styles.cardTitle}>{forecast.headline}</Text>
          <Text style={styles.subText}>{forecast.summary}</Text>
          {forecast.suggestedSwaps.slice(0, 2).map((sw) => (
            <Text key={`${sw.fromTemplateId}_${sw.toTemplateId}`} style={styles.swapText}>
              Suggested Swap: {sw.fromTitle} → {sw.toTitle} ({sw.recommendedWorkingSets}×
              {sw.recommendedRepRange.start}–{sw.recommendedRepRange.end})
            </Text>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.eyebrow}>SUGGESTED MEALS FROM SAVED FOODS</Text>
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
  safe: { flex: 1, backgroundColor: "#F5F6F8" },
  container: { padding: 18, gap: 12 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { color: "#141619", fontSize: 18, fontWeight: "700" },
  oauthBtn: { backgroundColor: "#1864AB", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  oauthBtnText: { color: "#FFFFFF", fontWeight: "600", fontSize: 13 },
  scenarioRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E5EC",
  },
  pillActive: { borderColor: "#1C7ED6", backgroundColor: "#E7F5FF" },
  pillText: { color: "#49505B", fontSize: 12, fontWeight: "600" },
  pillTextActive: { color: "#1864AB" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E5EC",
    gap: 6,
  },
  cardAlert: { borderColor: "#B45309" },
  cardClean: { borderColor: "#E2E5EC" },
  eyebrow: { color: "#747C89", fontSize: 11, fontWeight: "600", letterSpacing: 0.4 },
  heroKcal: { color: "#141619", fontSize: 26, fontWeight: "700" },
  cardTitle: { color: "#141619", fontSize: 15, fontWeight: "700" },
  subText: { color: "#49505B", fontSize: 13, lineHeight: 19 },
  swapText: { color: "#B45309", fontSize: 12, fontWeight: "600", marginTop: 2 },
  solverItem: { paddingTop: 6, borderTopWidth: 1, borderTopColor: "#EEF0F4" },
  solverLabel: { color: "#141619", fontSize: 14, fontWeight: "600" },
});

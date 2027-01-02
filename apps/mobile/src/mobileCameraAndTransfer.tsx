import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import {
  analyzeMealOfflineSmart,
  estimateBowlVolumeOfflineFromHint,
  parseFoodPrepTextOffline,
  type EstimatedBowlDraft,
  type MealAnalysisInput,
  type MealAnalysisResult,
  type ParsedBrandDraft,
  type ParsedFoodPrepDraft,
} from "@cutbulk/ai-vision";
import type {
  DailyCalorieBalancePoint,
  DailyCalorieBalanceSummary,
  DailyEnergyLedger,
  ProgressStrengthRetentionView,
} from "@cutbulk/phase-engine";
import {
  kgToLbs,
  round1,
  type CutBulkAppState,
  type HouseholdBrand,
  type HouseholdUtensil,
  type PhaseConfig,
  type UtensilType,
  type WeightUnit,
} from "@cutbulk/shared";
import { stripPhotosForCloudSync } from "@cutbulk/storage";

export interface MobileSurfacePalette {
  bg: string;
  card: string;
  subtle: string;
  tile: string;
  border: string;
  text: string;
  sub: string;
  muted: string;
  ink: string;
  inkText: string;
  hevyLink: string;
  cutAccent: string;
  bulkAccent: string;
  protein: string;
  shoutoutBg: string;
  shoutoutBorder: string;
  shoutoutAccent: string;
  motivateBg: string;
  motivateBorder: string;
  motivateAccent: string;
}

// ---------------------------------------------------------------------------
// Deterministic UTF-8 <-> Base64 Portable `LL1:` / `CB1:` Transfer Code Codec
// ---------------------------------------------------------------------------

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function utf8ToBytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

function bytesToUtf8(bytes: number[]): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i]!;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const cp = ((b0 & 0x1f) << 6) | (bytes[i + 1]! & 0x3f);
      out += String.fromCharCode(cp);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const cp =
        ((b0 & 0x0f) << 12) |
        ((bytes[i + 1]! & 0x3f) << 6) |
        (bytes[i + 2]! & 0x3f);
      out += String.fromCharCode(cp);
      i += 3;
    } else if (i + 3 < bytes.length) {
      const cp =
        ((b0 & 0x07) << 18) |
        ((bytes[i + 1]! & 0x3f) << 12) |
        ((bytes[i + 2]! & 0x3f) << 6) |
        (bytes[i + 3]! & 0x3f);
      const offset = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff));
      i += 4;
    } else {
      i += 1;
    }
  }
  return out;
}

function utf8ToBase64(text: string): string {
  const bytes = utf8ToBytes(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(triplet >> 18) & 0x3f];
    out += B64_CHARS[(triplet >> 12) & 0x3f];
    out += hasB1 ? B64_CHARS[(triplet >> 6) & 0x3f] : "=";
    out += hasB2 ? B64_CHARS[triplet & 0x3f] : "=";
  }
  return out;
}

function base64ToUtf8(b64Raw: string): string {
  const cleaned = b64Raw.replace(/[\s\r\n]+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (ch === "=") break;
    const idx = B64_CHARS.indexOf(ch);
    if (idx < 0) {
      throw new Error("Invalid Base64 character in transfer code");
    }
    buffer = (buffer << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return bytesToUtf8(bytes);
}

export function encodeTransferCode(state: CutBulkAppState): string {
  const cleanState = stripPhotosForCloudSync(state);
  const envelope = {
    v: 1,
    exportedAt: new Date().toISOString(),
    state: cleanState,
  };
  return `LL1:${utf8ToBase64(JSON.stringify(envelope))}`;
}

export function decodeTransferCode(rawInput: string): Partial<CutBulkAppState> {
  const trimmed = rawInput.trim().replace(/^["']+|["']+$/g, "");
  if (!trimmed) {
    throw new Error("Paste an LL1:... or CB1:... transfer code first.");
  }

  let jsonText: string;
  if (/^(?:LL1|CB1):/i.test(trimmed)) {
    const payload = trimmed.slice(4).trim();
    if (!payload) {
      throw new Error("Transfer code is empty after LL1: or CB1: prefix.");
    }
    jsonText = base64ToUtf8(payload);
  } else if (trimmed.startsWith("{")) {
    jsonText = trimmed;
  } else {
    jsonText = base64ToUtf8(trimmed);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid transfer code format. Copy the complete LL1:... or CB1:... string.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Transfer code did not contain valid app data.");
  }

  const record = parsed as Record<string, unknown>;
  const candidate =
    record.state && typeof record.state === "object"
      ? (record.state as Partial<CutBulkAppState>)
      : (record as Partial<CutBulkAppState>);

  if (
    !candidate.profile &&
    !candidate.phaseConfig &&
    !Array.isArray(candidate.mealLogs) &&
    !Array.isArray(candidate.recipes) &&
    !Array.isArray(candidate.brands)
  ) {
    throw new Error("Transfer code is missing LeanLift profile and meal records.");
  }

  return candidate;
}

// ---------------------------------------------------------------------------
// Barcode Lookup Helper + Camera Barcode Scanner Modal (`expo-camera`)
// ---------------------------------------------------------------------------

export async function lookupBarcodeFromApi(
  productionOrigin: string,
  rawBarcode: string
): Promise<
  | { ok: true; barcode: string; draft: ParsedBrandDraft }
  | { ok: false; barcode: string; error: string }
> {
  const clean = rawBarcode.replace(/[^0-9]/g, "");
  if (clean.length < 6) {
    return { ok: false, barcode: clean, error: "Enter a valid UPC or EAN barcode (6+ digits)" };
  }
  try {
    const res = await fetch(`${productionOrigin}/api/lookup-barcode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ barcode: clean }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      draft?: ParsedBrandDraft;
    };
    if (!res.ok || !data.ok || !data.draft) {
      return {
        ok: false,
        barcode: clean,
        error: data.error || `Barcode ${clean} not found in OpenFoodFacts`,
      };
    }
    return { ok: true, barcode: clean, draft: data.draft };
  } catch {
    return {
      ok: false,
      barcode: clean,
      error: "Offline or barcode lookup service unreachable",
    };
  }
}

export function BarcodeScannerModal({
  visible,
  inlineOverlay = false,
  productionOrigin,
  palette,
  bottomSafePadding,
  onClose,
  onResolvedDraft,
  onErrorNotice,
}: {
  visible: boolean;
  inlineOverlay?: boolean;
  productionOrigin: string;
  palette: MobileSurfacePalette;
  bottomSafePadding: number;
  onClose: () => void;
  onResolvedDraft: (draft: ParsedBrandDraft, barcode: string) => void;
  onErrorNotice: (msg: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [manualBarcode, setManualBarcode] = useState("");
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [statusLine, setStatusLine] = useState<string>("Align UPC / EAN barcode inside frame");
  const scanLockRef = useRef(false);

  useEffect(() => {
    if (visible) {
      scanLockRef.current = false;
      setIsLookingUp(false);
      setManualBarcode("");
      setStatusLine("Align UPC / EAN barcode inside frame");
    }
  }, [visible]);

  async function resolveCode(code: string) {
    if (isLookingUp) return;
    setIsLookingUp(true);
    setStatusLine(`Looking up ${code}...`);
    const out = await lookupBarcodeFromApi(productionOrigin, code);
    setIsLookingUp(false);
    if (!out.ok) {
      setStatusLine(out.error);
      onErrorNotice(out.error);
      setTimeout(() => {
        scanLockRef.current = false;
      }, 1600);
      return;
    }
    onResolvedDraft(out.draft, out.barcode);
  }

  function handleBarcodeScanned(event: BarcodeScanningResult) {
    if (scanLockRef.current || isLookingUp) return;
    const digits = (event.data ?? "").replace(/[^0-9]/g, "");
    if (digits.length < 6) return;
    scanLockRef.current = true;
    void resolveCode(digits);
  }

  if (!visible) return null;

  const sheetBody = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{
        flex: 1,
        backgroundColor: "rgba(10,10,12,0.56)",
        justifyContent: "flex-end",
      }}
    >
      <View
        style={{
          backgroundColor: palette.card,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          paddingTop: 16,
          paddingHorizontal: 18,
          paddingBottom: 20 + bottomSafePadding,
          gap: 12,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
            Scan Barcode
          </Text>
          <Pressable
            hitSlop={6}
            onPress={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              backgroundColor: palette.subtle,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
          </Pressable>
        </View>

        {!permission?.granted ? (
          <View
            style={{
              backgroundColor: palette.subtle,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: palette.border,
              padding: 16,
              alignItems: "center",
              gap: 10,
            }}
          >
            <Text
              style={{
                color: palette.text,
                fontSize: 13.5,
                fontWeight: "600",
                textAlign: "center",
              }}
            >
              Allow camera access to scan packaged food UPC & EAN barcodes
            </Text>
            <Pressable
              onPress={() => void requestPermission()}
              style={{
                backgroundColor: palette.ink,
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 8,
              }}
            >
              <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                Enable Camera
              </Text>
            </Pressable>
          </View>
        ) : (
          <View
            style={{
              height: 230,
              borderRadius: 12,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: palette.border,
              backgroundColor: "#0E0E10",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <CameraView
              style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
              facing="back"
              barcodeScannerSettings={{
                barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"],
              }}
              onBarcodeScanned={isLookingUp ? undefined : handleBarcodeScanned}
            />
            <View
              pointerEvents="none"
              style={{
                width: 210,
                height: 110,
                borderRadius: 10,
                borderWidth: 2,
                borderColor: "#FFFFFF",
                backgroundColor: "rgba(0,0,0,0.12)",
              }}
            />
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {isLookingUp && <ActivityIndicator size="small" color={palette.text} />}
          <Text style={{ color: palette.sub, fontSize: 12, flex: 1 }}>{statusLine}</Text>
        </View>

        <View style={{ gap: 5 }}>
          <Text style={{ color: palette.muted, fontSize: 11, fontWeight: "600" }}>
            Or enter UPC / EAN digits manually
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              value={manualBarcode}
              onChangeText={setManualBarcode}
              keyboardType="numeric"
              placeholder="e.g. 0016000275287"
              placeholderTextColor={palette.muted}
              onSubmitEditing={() => void resolveCode(manualBarcode)}
              style={{
                flex: 1,
                backgroundColor: palette.subtle,
                color: palette.text,
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 13,
              }}
            />
            <Pressable
              disabled={isLookingUp}
              onPress={() => void resolveCode(manualBarcode)}
              style={{
                backgroundColor: palette.ink,
                paddingHorizontal: 14,
                justifyContent: "center",
                borderRadius: 8,
                opacity: isLookingUp ? 0.55 : 1,
              }}
            >
              <Text style={{ color: palette.inkText, fontSize: 12.5, fontWeight: "700" }}>
                Lookup
              </Text>
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={onClose}
          style={{
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor: palette.subtle,
            paddingVertical: 10,
            borderRadius: 8,
            alignItems: "center",
          }}
        >
          <Text style={{ color: palette.sub, fontSize: 13, fontWeight: "600" }}>
            Cancel
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );

  if (inlineOverlay) {
    return (
      <View
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 80,
        }}
      >
        {sheetBody}
      </View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {sheetBody}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Meal Photo Capture / Picker + `/api/analyze-meal` (+ Offline Fallback)
// ---------------------------------------------------------------------------

export type MealPhotoCaptureOutcome =
  | { status: "cancelled" }
  | { status: "permission_denied"; message: string }
  | {
      status: "ok";
      result: MealAnalysisResult;
      usedOfflineFallback: boolean;
    };

export async function captureAndAnalyzeMealPhoto(params: {
  source: "camera" | "library";
  productionOrigin: string;
  hevyToken?: string;
  analysisInput: Omit<MealAnalysisInput, "imageBase64" | "mimeType" | "imageFileName">;
}): Promise<MealPhotoCaptureOutcome> {
  const { source, productionOrigin, hevyToken, analysisInput } = params;

  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      return {
        status: "permission_denied",
        message: "Camera permission is required to take a meal photo.",
      };
    }
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        status: "permission_denied",
        message: "Photo library permission is required to pick a meal photo.",
      };
    }
  }

  const pickerOptions: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.5,
    base64: true,
    allowsEditing: false,
  };

  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(pickerOptions)
      : await ImagePicker.launchImageLibraryAsync(pickerOptions);

  if (picked.canceled || !picked.assets || picked.assets.length === 0) {
    return { status: "cancelled" };
  }

  const asset = picked.assets[0]!;
  const fullInput: MealAnalysisInput = {
    ...analysisInput,
    imageBase64: asset.base64 ?? undefined,
    mimeType: asset.mimeType || "image/jpeg",
    imageFileName: asset.fileName ?? undefined,
  };

  try {
    const res = await fetch(`${productionOrigin}/api/analyze-meal`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
      },
      body: JSON.stringify(fullInput),
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<MealAnalysisResult> & { ok?: boolean };
      if (data.ok && Array.isArray(data.items)) {
        return {
          status: "ok",
          result: {
            provider: data.provider ?? "gemini",
            items: data.items,
            totalNutrients: data.totalNutrients ?? analyzeMealOfflineSmart(fullInput).totalNutrients,
            companionSuggestions: data.companionSuggestions ?? [],
            reasoningSummary: data.reasoningSummary ?? "Analyzed meal photo.",
          },
          usedOfflineFallback: data.provider === "offline_smart",
        };
      }
    }
  } catch {
    // Fall through to deterministic $0 offline analyzer
  }

  const fallback = analyzeMealOfflineSmart(fullInput);
  return {
    status: "ok",
    result: fallback,
    usedOfflineFallback: true,
  };
}

// ---------------------------------------------------------------------------
// Reconciling Daily Target Equation Modal ("How this is calculated")
// ---------------------------------------------------------------------------

export function formatKcalWithCommas(kcal: number): string {
  return Math.round(kcal).toLocaleString("en-US");
}

export function buildReconcilingHeroEquation(ledger: DailyEnergyLedger): string {
  const target = Math.round(ledger.recommendedIntakeKcal);
  const burn = Math.round(ledger.displayBurnKcal);
  const base = Math.round(ledger.restingDailyBurnKcal);
  const lift = Math.round(ledger.effectiveLiftBurnKcal);
  const extra = Math.round(ledger.extraActivityBurnKcal);

  const parts: string[] = [`Base ${formatKcalWithCommas(base)}`];
  if (lift > 0) {
    parts.push(`Lift ${formatKcalWithCommas(lift)}${ledger.isLiftBurnPlanned ? " planned" : ""}`);
  }
  if (extra > 0) {
    parts.push(`Activity ${formatKcalWithCommas(extra)}`);
  }

  const diff = target - burn;
  const deltaPart =
    diff < 0
      ? ` − Cut ${formatKcalWithCommas(Math.abs(diff))}`
      : diff > 0
        ? ` + Bulk ${formatKcalWithCommas(diff)}`
        : "";

  return `Target ${formatKcalWithCommas(target)} = Burn ${formatKcalWithCommas(burn)} (${parts.join(" + ")})${deltaPart}`;
}

export function EnergyBreakdownModal({
  visible,
  ledger,
  palette,
  bottomSafePadding,
  onClose,
  onOpenGoalSettings,
}: {
  visible: boolean;
  ledger: DailyEnergyLedger;
  palette: MobileSurfacePalette;
  bottomSafePadding: number;
  onClose: () => void;
  onOpenGoalSettings: () => void;
}) {
  const target = Math.round(ledger.recommendedIntakeKcal);
  const burn = Math.round(ledger.displayBurnKcal);
  const bmr = Math.round(ledger.bmrKcal);
  const neat = Math.round(ledger.baseNeatKcal);
  const base = Math.round(ledger.restingDailyBurnKcal);
  const lift = Math.round(ledger.effectiveLiftBurnKcal);
  const extra = Math.round(ledger.extraActivityBurnKcal);
  const effectiveDelta = target - burn;

  const rows: Array<{ label: string; sub?: string; value: string; bold?: boolean }> = [
    {
      label: "Resting Base Burn",
      sub: `BMR ${formatKcalWithCommas(bmr)} + Daily Activity ${formatKcalWithCommas(neat)}`,
      value: `${formatKcalWithCommas(base)} kcal`,
    },
    {
      label: ledger.isLiftBurnPlanned
        ? "Planned Lift Pre-Credit"
        : "Synced Lifting Burn",
      sub: ledger.isLiftBurnPlanned
        ? "Pre-credited on scheduled lift days so your target stays steady all day; replaced once Hevy syncs."
        : "Net resistance training burn above resting metabolism.",
      value: `+${formatKcalWithCommas(lift)} kcal`,
    },
  ];

  if (extra > 0) {
    rows.push({
      label: "Extra Cardio & Activity",
      sub: "Net logged cardio or sports expenditure.",
      value: `+${formatKcalWithCommas(extra)} kcal`,
    });
  }

  rows.push(
    {
      label: "Total Daily Burn",
      value: `${formatKcalWithCommas(burn)} kcal`,
      bold: true,
    },
    {
      label:
        effectiveDelta < 0
          ? "Cut Deficit Adjustment"
          : effectiveDelta > 0
            ? "Lean Bulk Surplus Adjustment"
            : "Maintenance Adjustment",
      sub: "Calibrated to your goal weight timeline while respecting a muscle-sparing calorie floor.",
      value:
        effectiveDelta === 0
          ? "0 kcal"
          : `${effectiveDelta > 0 ? "+" : "−"}${formatKcalWithCommas(Math.abs(effectiveDelta))} kcal`,
    },
    {
      label: "Daily Target Intake",
      value: `${formatKcalWithCommas(target)} kcal`,
      bold: true,
    }
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(10,10,12,0.52)",
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            backgroundColor: palette.card,
            borderTopLeftRadius: 18,
            borderTopRightRadius: 18,
            paddingTop: 16,
            paddingHorizontal: 18,
            paddingBottom: 20 + bottomSafePadding,
            gap: 12,
            maxHeight: "86%",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
              How this is calculated
            </Text>
            <Pressable
              hitSlop={6}
              onPress={onClose}
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                backgroundColor: palette.subtle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 6 }}>
            <View
              style={{
                backgroundColor: palette.tile,
                borderRadius: 9,
                borderWidth: 1,
                borderColor: palette.border,
                padding: 11,
              }}
            >
              <Text
                selectable
                style={{
                  color: palette.text,
                  fontSize: 12.5,
                  fontWeight: "700",
                  fontVariant: ["tabular-nums"],
                  lineHeight: 18,
                }}
              >
                {buildReconcilingHeroEquation(ledger)}
              </Text>
            </View>

            {rows.map((r) => (
              <View
                key={r.label}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  borderTopWidth: r.bold ? 1 : 0,
                  borderTopColor: palette.border,
                  paddingTop: r.bold ? 8 : 2,
                  gap: 10,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={{
                      color: palette.text,
                      fontSize: 13,
                      fontWeight: r.bold ? "700" : "600",
                    }}
                  >
                    {r.label}
                  </Text>
                  {r.sub && (
                    <Text style={{ color: palette.muted, fontSize: 11.5, lineHeight: 16 }}>
                      {r.sub}
                    </Text>
                  )}
                </View>
                <Text
                  style={{
                    color: palette.text,
                    fontSize: 13,
                    fontWeight: r.bold ? "800" : "600",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {r.value}
                </Text>
              </View>
            ))}
          </ScrollView>

          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              onPress={() => {
                onClose();
                onOpenGoalSettings();
              }}
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: palette.border,
                backgroundColor: palette.subtle,
                paddingVertical: 11,
                borderRadius: 9,
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
                Edit Goal & BMR
              </Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              style={{
                flex: 1,
                backgroundColor: palette.ink,
                paddingVertical: 11,
                borderRadius: 9,
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.inkText, fontSize: 13, fontWeight: "700" }}>
                Got it
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function BottomToastBanner({
  toast,
  bottomOffset,
  palette,
  onTriggerUndo,
}: {
  toast: { text: string; onUndo?: () => void } | null;
  bottomOffset: number;
  palette: MobileSurfacePalette;
  onTriggerUndo: () => void;
}) {
  if (!toast) return null;
  return (
    <View
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom: bottomOffset,
        backgroundColor: palette.ink,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        shadowColor: "#000000",
        shadowOpacity: 0.18,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 5,
      }}
    >
      <Text
        numberOfLines={2}
        style={{
          flex: 1,
          color: palette.inkText,
          fontSize: 12.5,
          fontWeight: "600",
        }}
      >
        {toast.text}
      </Text>
      {toast.onUndo && (
        <Pressable
          testID="btn-toast-undo"
          hitSlop={6}
          onPress={onTriggerUndo}
          style={{
            backgroundColor: palette.card,
            paddingHorizontal: 11,
            paddingVertical: 5,
            borderRadius: 6,
          }}
        >
          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
            Undo
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Nutrition Label OCR, Food Prep Photo/Text Parser & Bowl Volume Estimator
// ---------------------------------------------------------------------------

export interface StarterBowlPreset {
  key: string;
  utensilId: string;
  name: string;
  label: string;
  compactLabel: string;
  utensilType: UtensilType;
  volumeMl: number;
  defaultFillPct: number;
  visualSummary: string;
}

export const STARTER_BOWL_PRESETS: readonly StarterBowlPreset[] = [
  {
    key: "small_bowl_300",
    utensilId: "ut_user_small_bowl_300",
    name: "Small Bowl",
    label: "Small Bowl · 300ml",
    compactLabel: "Small Bowl 300ml",
    utensilType: "bowl",
    volumeMl: 300,
    defaultFillPct: 0.85,
    visualSummary: "300ml small cereal or yogurt bowl",
  },
  {
    key: "medium_bowl_450",
    utensilId: "ut_user_medium_bowl_450",
    name: "Medium Bowl",
    label: "Medium Bowl · 450ml",
    compactLabel: "Medium Bowl 450ml",
    utensilType: "bowl",
    volumeMl: 450,
    defaultFillPct: 0.85,
    visualSummary: "450ml medium everyday bowl",
  },
  {
    key: "prep_box_750",
    utensilId: "ut_user_prep_box_750",
    name: "Prep Box",
    label: "Prep Box · 750ml",
    compactLabel: "Prep Box 750ml",
    utensilType: "meal_prep_box",
    volumeMl: 750,
    defaultFillPct: 0.85,
    visualSummary: "750ml meal-prep container",
  },
  {
    key: "shaker_700",
    utensilId: "ut_user_shaker_700",
    name: "Shaker",
    label: "Shaker · 700ml",
    compactLabel: "Shaker 700ml",
    utensilType: "shaker",
    volumeMl: 700,
    defaultFillPct: 0.75,
    visualSummary: "700ml protein shaker bottle",
  },
];

export const BOWL_FILL_OPTIONS: ReadonlyArray<{
  ratio: 0.5 | 0.75 | 1 | 1.5;
  label: string;
}> = [
  { ratio: 0.5, label: "½" },
  { ratio: 0.75, label: "¾" },
  { ratio: 1, label: "Full" },
  { ratio: 1.5, label: "1.5×" },
];

export const UTENSIL_TYPE_OPTIONS: ReadonlyArray<{
  key: UtensilType;
  label: string;
}> = [
  { key: "bowl", label: "Bowl" },
  { key: "meal_prep_box", label: "Prep Box" },
  { key: "plate", label: "Plate" },
  { key: "cup", label: "Cup" },
  { key: "shaker", label: "Shaker" },
];

async function pickCompressedBase64Image(
  source: "camera" | "library"
): Promise<
  | { status: "ok"; base64: string; mimeType: string }
  | { status: "cancelled" }
  | { status: "permission_denied"; error: string }
> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      return {
        status: "permission_denied",
        error: "Camera permission is required to take a photo.",
      };
    }
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return {
        status: "permission_denied",
        error: "Photo library permission is required to choose a photo.",
      };
    }
  }

  const pickerOptions: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    quality: 0.45,
    base64: true,
    allowsEditing: false,
  };

  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(pickerOptions)
      : await ImagePicker.launchImageLibraryAsync(pickerOptions);

  if (picked.canceled || !picked.assets || picked.assets.length === 0) {
    return { status: "cancelled" };
  }
  const asset = picked.assets[0]!;
  if (!asset.base64) {
    return {
      status: "permission_denied",
      error: "Could not read photo data from selected image.",
    };
  }
  return {
    status: "ok",
    base64: asset.base64,
    mimeType: asset.mimeType || "image/jpeg",
  };
}

export async function captureAndParseLabelPhoto(
  productionOrigin: string,
  source: "camera" | "library",
  hevyToken?: string
): Promise<
  | { ok: true; draft: ParsedBrandDraft }
  | { ok: false; error: string; cancelled?: boolean }
> {
  const picked = await pickCompressedBase64Image(source);
  if (picked.status === "cancelled") {
    return { ok: false, error: "Cancelled", cancelled: true };
  }
  if (picked.status === "permission_denied") {
    return { ok: false, error: picked.error };
  }

  try {
    const res = await fetch(`${productionOrigin}/api/parse-label`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
      },
      body: JSON.stringify({
        imageBase64: `data:${picked.mimeType};base64,${picked.base64}`,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      draft?: ParsedBrandDraft;
    };
    if (!res.ok || !data.ok || !data.draft) {
      return {
        ok: false,
        error:
          data.error ||
          "Could not read nutrition label — scan barcode or enter macros manually.",
      };
    }
    return { ok: true, draft: data.draft };
  } catch {
    return {
      ok: false,
      error: "Offline or label scanner unreachable — enter macros manually.",
    };
  }
}

export async function captureAndParseFoodPrepPhoto(
  productionOrigin: string,
  source: "camera" | "library",
  textHint: string,
  brands: HouseholdBrand[],
  hevyToken?: string
): Promise<
  | { ok: true; draft: ParsedFoodPrepDraft; fallback?: boolean }
  | { ok: false; error: string; cancelled?: boolean }
> {
  const picked = await pickCompressedBase64Image(source);
  if (picked.status === "cancelled") {
    return { ok: false, error: "Cancelled", cancelled: true };
  }
  if (picked.status === "permission_denied") {
    return { ok: false, error: picked.error };
  }

  const cleanHint = textHint.trim();
  const lightBrands = brands.map(
    ({ photoDataUrl: _p, labelPhotoDataUrl: _l, ...rest }) => rest
  );

  try {
    const res = await fetch(`${productionOrigin}/api/parse-prep`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
      },
      body: JSON.stringify({
        imageBase64: `data:${picked.mimeType};base64,${picked.base64}`,
        textHint: cleanHint,
        brands: lightBrands,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      fallback?: boolean;
      draft?: ParsedFoodPrepDraft;
    };
    if (res.ok && data.ok && data.draft) {
      return {
        ok: true,
        draft: data.draft,
        fallback: Boolean(data.fallback),
      };
    }
    if (cleanHint.length > 0) {
      const offlineDraft = parseFoodPrepTextOffline(cleanHint, { brands });
      if (offlineDraft.ingredients.length > 0) {
        return { ok: true, draft: offlineDraft, fallback: true };
      }
    }
    return {
      ok: false,
      error:
        data.error ||
        "Could not parse prep photo — type ingredients (e.g. 500g chicken, 200g rice) and tap Auto-Fill.",
    };
  } catch {
    if (cleanHint.length > 0) {
      return {
        ok: true,
        draft: parseFoodPrepTextOffline(cleanHint, { brands }),
        fallback: true,
      };
    }
    return {
      ok: false,
      error:
        "Offline — type your batch ingredients (e.g. 500g turkey, 200g beans) and tap Auto-Fill.",
    };
  }
}

export async function captureAndEstimateBowlPhoto(
  productionOrigin: string,
  source: "camera" | "library",
  hintText: string,
  hevyToken?: string
): Promise<
  | { ok: true; draft: EstimatedBowlDraft; fallback?: boolean }
  | { ok: false; error: string; cancelled?: boolean }
> {
  const picked = await pickCompressedBase64Image(source);
  if (picked.status === "cancelled") {
    return { ok: false, error: "Cancelled", cancelled: true };
  }
  if (picked.status === "permission_denied") {
    return { ok: false, error: picked.error };
  }

  const cleanHint = hintText.trim();
  try {
    const res = await fetch(`${productionOrigin}/api/estimate-bowl`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
      },
      body: JSON.stringify({
        imageBase64: `data:${picked.mimeType};base64,${picked.base64}`,
        hintText: cleanHint,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      fallback?: boolean;
      draft?: EstimatedBowlDraft;
    };
    if (res.ok && data.ok && data.draft) {
      return {
        ok: true,
        draft: data.draft,
        fallback: Boolean(data.fallback),
      };
    }
  } catch {
    // Fall back to deterministic hint-based volume estimator
  }

  return {
    ok: true,
    draft: estimateBowlVolumeOfflineFromHint(cleanHint),
    fallback: true,
  };
}

// ---------------------------------------------------------------------------
// Reusable Bowl Portioning, Prep Import & Daily Calorie Balance Components
// ---------------------------------------------------------------------------

export function BowlPortionPickerRow({
  utensils,
  activeUnit,
  activeUtensilId,
  activeFillRatio,
  preferredUtensilId,
  palette,
  onSelectStandard,
  onSelectBowl,
  onSelectFillRatio,
}: {
  utensils: readonly HouseholdUtensil[];
  activeUnit: string;
  activeUtensilId?: string;
  activeFillRatio?: number;
  preferredUtensilId?: string;
  palette: MobileSurfacePalette;
  onSelectStandard: () => void;
  onSelectBowl: (utensil: HouseholdUtensil) => void;
  onSelectFillRatio: (ratio: 0.5 | 0.75 | 1 | 1.5) => void;
}) {
  if (utensils.length === 0) return null;

  const orderedUtensils = preferredUtensilId
    ? [...utensils].sort(
        (a, b) =>
          Number(b.id === preferredUtensilId) - Number(a.id === preferredUtensilId)
      )
    : utensils;

  const isBowlActive = activeUnit === "utensil" && Boolean(activeUtensilId);
  const currentRatio = activeFillRatio ?? 1;

  return (
    <View style={{ gap: 5 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 5, alignItems: "center" }}
      >
        <Pressable
          onPress={onSelectStandard}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: !isBowlActive ? palette.ink : palette.border,
            backgroundColor: !isBowlActive ? palette.ink : palette.card,
          }}
        >
          <Text
            style={{
              color: !isBowlActive ? palette.inkText : palette.sub,
              fontSize: 10.5,
              fontWeight: "600",
            }}
          >
            Standard
          </Text>
        </Pressable>

        {orderedUtensils.map((u) => {
          const selected = isBowlActive && activeUtensilId === u.id;
          return (
            <Pressable
              key={u.id}
              onPress={() => onSelectBowl(u)}
              style={{
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: selected ? palette.ink : palette.border,
                backgroundColor: selected ? palette.ink : palette.card,
              }}
            >
              <Text
                style={{
                  color: selected ? palette.inkText : palette.sub,
                  fontSize: 10.5,
                  fontWeight: "600",
                }}
              >
                {u.name} · {u.volumeMl}ml
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {isBowlActive && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
            Fill:
          </Text>
          {BOWL_FILL_OPTIONS.map((opt) => {
            const active = Math.abs(currentRatio - opt.ratio) < 0.04;
            return (
              <Pressable
                key={opt.label}
                onPress={() => onSelectFillRatio(opt.ratio)}
                style={{
                  paddingHorizontal: 9,
                  paddingVertical: 4,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: active ? palette.ink : palette.border,
                  backgroundColor: active ? palette.ink : palette.subtle,
                }}
              >
                <Text
                  style={{
                    color: active ? palette.inkText : palette.text,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

export function FoodPrepImportCard({
  importText,
  onChangeImportText,
  isImportingPhoto,
  onAutoFillText,
  onCapturePhoto,
  palette,
}: {
  importText: string;
  onChangeImportText: (val: string) => void;
  isImportingPhoto: boolean;
  onAutoFillText: () => void;
  onCapturePhoto: (source: "camera" | "library") => void;
  palette: MobileSurfacePalette;
}) {
  return (
    <View
      style={{
        backgroundColor: palette.subtle,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: palette.border,
        padding: 10,
        gap: 7,
      }}
    >
      <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
        Import Prep (Photo or Recipe Text)
      </Text>
      <TextInput
        value={importText}
        onChangeText={onChangeImportText}
        multiline
        placeholder="e.g. Turkey Chili: 500g lean turkey, 200g beans, 1 tbsp olive oil, makes 4 bowls"
        placeholderTextColor={palette.muted}
        style={{
          minHeight: 52,
          backgroundColor: palette.card,
          color: palette.text,
          borderRadius: 7,
          paddingHorizontal: 10,
          paddingVertical: 7,
          fontSize: 12.5,
          textAlignVertical: "top",
        }}
      />
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Pressable
          disabled={isImportingPhoto}
          onPress={onAutoFillText}
          style={{
            flex: 1.15,
            backgroundColor: palette.ink,
            paddingVertical: 8,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            opacity: isImportingPhoto ? 0.55 : 1,
          }}
        >
          <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
            Auto-Fill
          </Text>
        </Pressable>
        <Pressable
          disabled={isImportingPhoto}
          onPress={() => onCapturePhoto("camera")}
          style={{
            flex: 1,
            backgroundColor: palette.card,
            borderWidth: 1,
            borderColor: palette.border,
            paddingVertical: 8,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            opacity: isImportingPhoto ? 0.55 : 1,
          }}
        >
          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
            📷 Camera
          </Text>
        </Pressable>
        <Pressable
          disabled={isImportingPhoto}
          onPress={() => onCapturePhoto("library")}
          style={{
            flex: 1,
            backgroundColor: palette.card,
            borderWidth: 1,
            borderColor: palette.border,
            paddingVertical: 8,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            opacity: isImportingPhoto ? 0.55 : 1,
          }}
        >
          <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
            🖼 Photo
          </Text>
        </Pressable>
      </View>
      {isImportingPhoto && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <ActivityIndicator size="small" color={palette.text} />
          <Text style={{ color: palette.sub, fontSize: 11.5 }}>
            Extracting batch ingredients & resolving USDA macros...
          </Text>
        </View>
      )}
    </View>
  );
}

export function DailyCalorieBalanceCard({
  balance7d,
  balance14d,
  phaseType,
  activeDateKey,
  palette,
}: {
  balance7d: DailyCalorieBalanceSummary;
  balance14d: DailyCalorieBalanceSummary;
  phaseType: PhaseConfig["phaseType"];
  activeDateKey: string;
  palette: MobileSurfacePalette;
}) {
  const [windowMode, setWindowMode] = useState<7 | 14>(7);
  const summary = windowMode === 7 ? balance7d : balance14d;
  const [selectedDateKey, setSelectedDateKey] = useState<string>(activeDateKey);

  useEffect(() => {
    setSelectedDateKey(activeDateKey);
  }, [activeDateKey]);

  const selectedPoint: DailyCalorieBalancePoint | undefined =
    summary.points.find((pt) => pt.dateKey === selectedDateKey) ??
    [...summary.points].reverse().find((pt) => pt.hasFoodLogged) ??
    summary.points[summary.points.length - 1];

  const maxAbsScale = Math.max(
    400,
    Math.abs(summary.plannedDailyDeltaKcal || 0),
    ...summary.points.map((pt) => Math.abs(pt.netDeltaKcal ?? 0))
  );
  const halfTrackHeight = 46;
  const barWidth = windowMode === 7 ? 16 : 9;

  function resolveBarColor(netDelta: number): string {
    if (phaseType === "cut") {
      return netDelta <= 50 ? palette.shoutoutAccent : palette.motivateAccent;
    }
    if (phaseType === "lean_bulk") {
      return netDelta >= -50 ? palette.shoutoutAccent : palette.motivateAccent;
    }
    return Math.abs(netDelta) <= 200 ? palette.shoutoutAccent : palette.motivateAccent;
  }

  const avgNetText =
    summary.loggedDays === 0
      ? "—"
      : summary.avgNetDeltaKcal < 0
        ? `−${formatKcalWithCommas(Math.abs(summary.avgNetDeltaKcal))}`
        : summary.avgNetDeltaKcal > 0
          ? `+${formatKcalWithCommas(summary.avgNetDeltaKcal)}`
          : "0";

  const avgNetSub =
    summary.loggedDays === 0
      ? "No logged days"
      : summary.avgNetDeltaKcal < 0
        ? "Deficit / day"
        : summary.avgNetDeltaKcal > 0
          ? "Excess / day"
          : "Balanced";

  const avgNetColor =
    summary.loggedDays === 0
      ? palette.text
      : resolveBarColor(summary.avgNetDeltaKcal);

  function formatSelectedDayEquation(pt: DailyCalorieBalancePoint): string {
    const burnParts = [`Base ${formatKcalWithCommas(pt.restingBurnKcal)}`];
    if (pt.hevyBurnKcal > 0 || Boolean(pt.workoutTitle)) {
      burnParts.push(`Hevy ${formatKcalWithCommas(pt.hevyBurnKcal)}`);
    } else {
      burnParts.push("Hevy 0");
    }
    if (pt.extraCardioBurnKcal > 0) {
      burnParts.push(`Cardio ${formatKcalWithCommas(pt.extraCardioBurnKcal)}`);
    }

    if (!pt.hasFoodLogged || pt.netDeltaKcal === null) {
      return `Unlogged day · Est. Burn ${formatKcalWithCommas(pt.totalBurnedKcal)} (${burnParts.join(" + ")}) kcal`;
    }

    const net = pt.netDeltaKcal;
    const netText =
      net < 0
        ? `−${formatKcalWithCommas(Math.abs(net))} kcal deficit`
        : net > 0
          ? `+${formatKcalWithCommas(net)} kcal excess`
          : "0 kcal balanced";

    return `Intake ${formatKcalWithCommas(pt.intakeKcal)} − Burn ${formatKcalWithCommas(pt.totalBurnedKcal)} (${burnParts.join(" + ")}) = ${netText}`;
  }

  return (
    <View
      style={{
        backgroundColor: palette.card,
        borderRadius: 12,
        padding: 15,
        borderWidth: 1,
        borderColor: palette.border,
        gap: 11,
      }}
    >
      {/* Header + 7d | 14d Toggle */}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700" }}>
            Calorie Balance
          </Text>
          <Text style={{ color: palette.muted, fontSize: 11, fontVariant: ["tabular-nums"] }}>
            {summary.loggedDays}/{summary.days} days logged · Intake vs. Total Burn
          </Text>
        </View>

        <View
          style={{
            flexDirection: "row",
            backgroundColor: palette.subtle,
            borderRadius: 8,
            padding: 2,
            borderWidth: 1,
            borderColor: palette.border,
          }}
        >
          {([7, 14] as const).map((d) => {
            const active = windowMode === d;
            return (
              <Pressable
                key={d}
                onPress={() => setWindowMode(d)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 6,
                  backgroundColor: active ? palette.card : "transparent",
                }}
              >
                <Text
                  style={{
                    color: active ? palette.text : palette.muted,
                    fontSize: 11.5,
                    fontWeight: "700",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {d}d
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* 3 KPI Tiles: Avg Intake / Avg Burned (Hevy +X kcal) / Avg Net */}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View
          style={{
            flex: 1,
            backgroundColor: palette.tile,
            borderWidth: 1,
            borderColor: palette.border,
            borderRadius: 8,
            padding: 9,
            gap: 2,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 11 }}>Avg Intake</Text>
          <Text
            style={{
              color: palette.text,
              fontSize: 14,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {summary.loggedDays > 0
              ? `${formatKcalWithCommas(summary.avgIntakeKcal)}`
              : "—"}
          </Text>
          <Text style={{ color: palette.muted, fontSize: 10 }}>
            kcal / logged d
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            backgroundColor: palette.tile,
            borderWidth: 1,
            borderColor: palette.border,
            borderRadius: 8,
            padding: 9,
            gap: 2,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 11 }}>Avg Burned</Text>
          <Text
            style={{
              color: palette.text,
              fontSize: 14,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {summary.avgBurnedKcal > 0
              ? `${formatKcalWithCommas(summary.avgBurnedKcal)}`
              : "—"}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              color: summary.totalHevyBurnKcal > 0 ? palette.hevyLink : palette.muted,
              fontSize: 10,
              fontWeight: summary.totalHevyBurnKcal > 0 ? "700" : "400",
              fontVariant: ["tabular-nums"],
            }}
          >
            {summary.totalHevyBurnKcal > 0
              ? `Hevy +${formatKcalWithCommas(summary.totalHevyBurnKcal)} kcal`
              : "Base + activity"}
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            backgroundColor: palette.tile,
            borderWidth: 1,
            borderColor: palette.border,
            borderRadius: 8,
            padding: 9,
            gap: 2,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 11 }}>Avg Net</Text>
          <Text
            style={{
              color: avgNetColor,
              fontSize: 14,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {avgNetText}
          </Text>
          <Text style={{ color: palette.muted, fontSize: 10 }}>{avgNetSub}</Text>
        </View>
      </View>

      {/* Pure React Native View Diverging Bar Chart around 0 kcal center line */}
      <View
        style={{
          backgroundColor: palette.tile,
          borderRadius: 9,
          borderWidth: 1,
          borderColor: palette.border,
          paddingVertical: 9,
          paddingHorizontal: 8,
          gap: 6,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingHorizontal: 2,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 10, fontWeight: "600" }}>
            ↑ Excess (+kcal)
          </Text>
          <Text
            style={{
              color: palette.muted,
              fontSize: 10,
              fontVariant: ["tabular-nums"],
            }}
          >
            ±{formatKcalWithCommas(maxAbsScale)} kcal
          </Text>
        </View>

        <View style={{ position: "relative" }}>
          {/* 0 kcal Continuous Center Reference Line */}
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: halfTrackHeight,
              height: 1,
              backgroundColor: palette.border,
            }}
          />

          <View style={{ flexDirection: "row", alignItems: "stretch" }}>
            {summary.points.map((pt, idx) => {
              const isSelected = selectedPoint?.dateKey === pt.dateKey;
              const delta = pt.netDeltaKcal;
              const isUnlogged = !pt.hasFoodLogged || delta === null;
              const excessHeight =
                !isUnlogged && delta > 0
                  ? Math.max(4, Math.min(halfTrackHeight, Math.round((delta / maxAbsScale) * halfTrackHeight)))
                  : 0;
              const deficitHeight =
                !isUnlogged && delta < 0
                  ? Math.max(
                      4,
                      Math.min(
                        halfTrackHeight,
                        Math.round((Math.abs(delta) / maxAbsScale) * halfTrackHeight)
                      )
                    )
                  : 0;
              const barColor = !isUnlogged ? resolveBarColor(delta) : palette.muted;
              const colLabel =
                windowMode === 7
                  ? pt.shortLabel
                  : idx % 2 === 0 || idx === summary.points.length - 1
                    ? pt.shortLabel.slice(0, 1)
                    : "·";

              return (
                <Pressable
                  key={pt.dateKey}
                  hitSlop={3}
                  onPress={() => setSelectedDateKey(pt.dateKey)}
                  style={{
                    flex: 1,
                    alignItems: "center",
                    borderRadius: 6,
                    paddingVertical: 2,
                    backgroundColor: isSelected ? palette.subtle : "transparent",
                  }}
                >
                  {/* Top Half: Excess (+kcal) */}
                  <View
                    style={{
                      height: halfTrackHeight,
                      width: "100%",
                      justifyContent: "flex-end",
                      alignItems: "center",
                    }}
                  >
                    {excessHeight > 0 && (
                      <View
                        style={{
                          width: barWidth,
                          height: excessHeight,
                          backgroundColor: barColor,
                          borderTopLeftRadius: 3,
                          borderTopRightRadius: 3,
                          opacity: pt.isPartial ? 0.55 : 1,
                        }}
                      />
                    )}
                  </View>

                  {/* 0 kcal Midline Row (with muted — tick for unlogged days) */}
                  <View
                    style={{
                      height: 1,
                      width: "100%",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {isUnlogged ? (
                      <Text
                        style={{
                          position: "absolute",
                          color: palette.muted,
                          fontSize: 10,
                          fontWeight: "700",
                        }}
                      >
                        —
                      </Text>
                    ) : delta === 0 ? (
                      <View
                        style={{
                          position: "absolute",
                          width: barWidth,
                          height: 3,
                          borderRadius: 2,
                          backgroundColor: barColor,
                        }}
                      />
                    ) : null}
                  </View>

                  {/* Bottom Half: Deficit (-kcal) */}
                  <View
                    style={{
                      height: halfTrackHeight,
                      width: "100%",
                      justifyContent: "flex-start",
                      alignItems: "center",
                    }}
                  >
                    {deficitHeight > 0 && (
                      <View
                        style={{
                          width: barWidth,
                          height: deficitHeight,
                          backgroundColor: barColor,
                          borderBottomLeftRadius: 3,
                          borderBottomRightRadius: 3,
                          opacity: pt.isPartial ? 0.55 : 1,
                        }}
                      />
                    )}
                  </View>

                  {/* Day Label + Hevy Lift Dot */}
                  <Text
                    style={{
                      marginTop: 4,
                      color: isSelected ? palette.text : palette.sub,
                      fontSize: windowMode === 7 ? 10 : 9.5,
                      fontWeight: isSelected ? "800" : "600",
                    }}
                  >
                    {colLabel}
                  </Text>
                  <View
                    style={{
                      marginTop: 2,
                      width: 4,
                      height: 4,
                      borderRadius: 99,
                      backgroundColor:
                        pt.hevyBurnKcal > 0 ? palette.hevyLink : "transparent",
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingHorizontal: 2,
          }}
        >
          <Text style={{ color: palette.muted, fontSize: 10, fontWeight: "600" }}>
            ↓ Deficit (−kcal)
          </Text>
          <Text style={{ color: palette.muted, fontSize: 10 }}>
            0 kcal midline · — unlogged
          </Text>
        </View>
      </View>

      {/* Tappable Selected-Day Reconciling Breakdown */}
      {selectedPoint && (
        <View
          style={{
            backgroundColor: palette.subtle,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 3,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Text style={{ color: palette.text, fontSize: 11.5, fontWeight: "700" }}>
              {selectedPoint.dateLabel} ({selectedPoint.shortLabel})
              {selectedPoint.isPartial ? " · Partial log" : ""}
            </Text>
            {selectedPoint.workoutTitle && (
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: palette.hevyLink,
                  fontSize: 11,
                  fontWeight: "600",
                }}
              >
                {selectedPoint.workoutTitle}
              </Text>
            )}
          </View>
          <Text
            selectable
            style={{
              color: palette.sub,
              fontSize: 11.5,
              fontWeight: "600",
              fontVariant: ["tabular-nums"],
              lineHeight: 16,
            }}
          >
            {formatSelectedDayEquation(selectedPoint)}
          </Text>
        </View>
      )}
    </View>
  );
}

export function BowlsManagerSection({
  utensils,
  palette,
  productionOrigin,
  hevyToken,
  onAddPresetBowl,
  onSaveCustomBowl,
  onDeleteBowl,
  onNotice,
}: {
  utensils: readonly HouseholdUtensil[];
  palette: MobileSurfacePalette;
  productionOrigin: string;
  hevyToken?: string;
  onAddPresetBowl: (preset: StarterBowlPreset) => void;
  onSaveCustomBowl: (params: {
    name: string;
    utensilType: UtensilType;
    volumeMl: number;
    calibrationMode: "water_measured" | "ai_estimated";
    visualSummary: string;
  }) => void;
  onDeleteBowl: (utensil: HouseholdUtensil) => void;
  onNotice: (msg: string) => void;
}) {
  const [bowlName, setBowlName] = useState("");
  const [bowlType, setBowlType] = useState<UtensilType>("bowl");
  const [bowlMl, setBowlMl] = useState("450");
  const [visualSummary, setVisualSummary] = useState("");
  const [usedPhotoEstimate, setUsedPhotoEstimate] = useState(false);
  const [isEstimatingBowl, setIsEstimatingBowl] = useState(false);

  async function handleEstimateFromPhoto(source: "camera" | "library") {
    if (isEstimatingBowl) return;
    setIsEstimatingBowl(true);
    try {
      const out = await captureAndEstimateBowlPhoto(
        productionOrigin,
        source,
        bowlName,
        hevyToken
      );
      if (!out.ok) {
        if (!out.cancelled) onNotice(out.error);
        return;
      }
      setBowlName(out.draft.name);
      setBowlType(out.draft.utensilType);
      setBowlMl(String(out.draft.volumeMl));
      setVisualSummary(out.draft.visualSummary);
      setUsedPhotoEstimate(out.draft.provider === "gemini");
      onNotice(`Estimated ${out.draft.volumeMl}ml — review & + Save Bowl`);
    } finally {
      setIsEstimatingBowl(false);
    }
  }

  function handleCommitCustomBowl() {
    const cleanName = bowlName.trim();
    const parsedMl = Math.round(Number.parseFloat(bowlMl) || 0);
    if (!cleanName || parsedMl < 30 || parsedMl > 3500) {
      onNotice("Enter a bowl name and capacity (30–3500 ml)");
      return;
    }
    onSaveCustomBowl({
      name: cleanName,
      utensilType: bowlType,
      volumeMl: parsedMl,
      calibrationMode: usedPhotoEstimate ? "ai_estimated" : "water_measured",
      visualSummary: visualSummary || `${parsedMl}ml ${bowlType.replace(/_/g, " ")}`,
    });
    setBowlName("");
    setBowlMl("450");
    setVisualSummary("");
    setUsedPhotoEstimate(false);
  }

  return (
    <View style={{ gap: 8, paddingTop: 6 }}>
      <View style={{ gap: 2 }}>
        <Text style={{ color: palette.text, fontSize: 14, fontWeight: "700" }}>
          Bowls & Containers
        </Text>
        <Text style={{ color: palette.muted, fontSize: 11.5 }}>
          Save your bowls or prep boxes to portion meals with ½ · ¾ · Full · 1.5× taps.
        </Text>
      </View>

      {/* 1-Tap Starter Bowl Preset Chips */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {STARTER_BOWL_PRESETS.map((preset) => {
          const exists = utensils.some(
            (u) =>
              u.id === preset.utensilId ||
              (u.name.toLowerCase() === preset.name.toLowerCase() &&
                u.volumeMl === preset.volumeMl)
          );
          return (
            <Pressable
              key={preset.key}
              disabled={exists}
              onPress={() => onAddPresetBowl(preset)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: exists ? palette.shoutoutBorder : palette.border,
                backgroundColor: exists ? palette.shoutoutBg : palette.subtle,
              }}
            >
              <Text
                style={{
                  color: exists ? palette.shoutoutAccent : palette.text,
                  fontSize: 11.5,
                  fontWeight: "600",
                }}
              >
                {exists ? `✓ ${preset.label}` : `+ ${preset.label}`}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Custom Bowl Form + Photo Volume Estimator */}
      <View
        style={{
          backgroundColor: palette.subtle,
          borderRadius: 9,
          padding: 10,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
              Bowl / Container Name
            </Text>
            <TextInput
              value={bowlName}
              onChangeText={setBowlName}
              placeholder="e.g. Deep Ceramic Bowl"
              placeholderTextColor={palette.muted}
              style={{
                backgroundColor: palette.card,
                color: palette.text,
                borderRadius: 7,
                paddingHorizontal: 10,
                paddingVertical: 7,
                fontSize: 13,
              }}
            />
          </View>
          <View style={{ width: 92, gap: 3 }}>
            <Text style={{ color: palette.muted, fontSize: 10.5, fontWeight: "600" }}>
              Volume (ml)
            </Text>
            <TextInput
              value={bowlMl}
              onChangeText={setBowlMl}
              keyboardType="numeric"
              placeholder="450"
              placeholderTextColor={palette.muted}
              style={{
                backgroundColor: palette.card,
                color: palette.text,
                borderRadius: 7,
                paddingHorizontal: 8,
                paddingVertical: 7,
                fontSize: 13,
                textAlign: "center",
              }}
            />
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}
        >
          {UTENSIL_TYPE_OPTIONS.map((opt) => {
            const active = bowlType === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setBowlType(opt.key)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: active ? palette.ink : palette.border,
                  backgroundColor: active ? palette.ink : palette.card,
                }}
              >
                <Text
                  style={{
                    color: active ? palette.inkText : palette.sub,
                    fontSize: 11,
                    fontWeight: "600",
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable
            disabled={isEstimatingBowl}
            onPress={() => void handleEstimateFromPhoto("camera")}
            style={{
              flex: 1,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              paddingVertical: 8,
              borderRadius: 7,
              alignItems: "center",
              opacity: isEstimatingBowl ? 0.55 : 1,
            }}
          >
            <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
              📷 Bowl Photo
            </Text>
          </Pressable>
          <Pressable
            disabled={isEstimatingBowl}
            onPress={() => void handleEstimateFromPhoto("library")}
            style={{
              flex: 1,
              backgroundColor: palette.card,
              borderWidth: 1,
              borderColor: palette.border,
              paddingVertical: 8,
              borderRadius: 7,
              alignItems: "center",
              opacity: isEstimatingBowl ? 0.55 : 1,
            }}
          >
            <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>
              🖼 Library
            </Text>
          </Pressable>
          <Pressable
            onPress={handleCommitCustomBowl}
            style={{
              flex: 1.15,
              backgroundColor: palette.ink,
              paddingVertical: 8,
              borderRadius: 7,
              alignItems: "center",
            }}
          >
            <Text style={{ color: palette.inkText, fontSize: 12, fontWeight: "700" }}>
              + Save Bowl
            </Text>
          </Pressable>
        </View>

        {isEstimatingBowl && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <ActivityIndicator size="small" color={palette.text} />
            <Text style={{ color: palette.sub, fontSize: 11.5 }}>
              Estimating container volume...
            </Text>
          </View>
        )}
      </View>

      {utensils.map((u) => (
        <View
          key={u.id}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingVertical: 6,
            borderBottomWidth: 1,
            borderBottomColor: palette.border,
            gap: 8,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}>
              {u.name}
            </Text>
            <Text
              style={{
                color: palette.muted,
                fontSize: 11.5,
                fontVariant: ["tabular-nums"],
              }}
            >
              {u.volumeMl}ml · {u.utensilType.replace(/_/g, " ")}
            </Text>
          </View>
          <Pressable
            hitSlop={6}
            onPress={() => onDeleteBowl(u)}
            style={{
              width: 34,
              height: 34,
              borderRadius: 7,
              backgroundColor: palette.subtle,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: palette.sub, fontSize: 12 }}>✕</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Strength & Muscle Retention Card (Progress Tab — A1)
// ---------------------------------------------------------------------------

export function StrengthRetentionCard({
  view,
  unit,
  hevyConnected,
  onConnectHevy,
  palette,
}: {
  view: ProgressStrengthRetentionView;
  unit: WeightUnit;
  hevyConnected: boolean;
  onConnectHevy: () => void;
  palette: MobileSurfacePalette;
}) {
  const badgeTone =
    view.status === "protected" || view.status === "progressing"
      ? {
          bg: palette.shoutoutBg,
          border: palette.shoutoutBorder,
          text: palette.shoutoutAccent,
        }
      : view.status === "watch"
        ? {
            bg: palette.motivateBg,
            border: palette.motivateBorder,
            text: palette.motivateAccent,
          }
        : {
            bg: palette.subtle,
            border: palette.border,
            text: palette.sub,
          };

  return (
    <View
      style={{
        backgroundColor: palette.card,
        borderRadius: 12,
        padding: 15,
        borderWidth: 1,
        borderColor: palette.border,
        gap: 10,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Text style={{ color: palette.text, fontSize: 15, fontWeight: "700", flexShrink: 1 }}>
          Strength & Muscle Retention
        </Text>
        <View
          style={{
            backgroundColor: badgeTone.bg,
            borderWidth: 1,
            borderColor: badgeTone.border,
            borderRadius: 7,
            paddingHorizontal: 9,
            paddingVertical: 4,
          }}
        >
          <Text
            style={{
              color: badgeTone.text,
              fontSize: 11,
              fontWeight: "700",
              fontVariant: ["tabular-nums"],
            }}
          >
            {view.badgeLabel}
          </Text>
        </View>
      </View>

      <Text style={{ color: palette.sub, fontSize: 12.5, lineHeight: 17 }}>
        {view.summary}
      </Text>

      {view.lifts.length > 0 ? (
        <View style={{ gap: 6 }}>
          {view.lifts.map((lift) => {
            const latestVal =
              unit === "lbs" ? round1(kgToLbs(lift.latestE1rmKg)) : round1(lift.latestE1rmKg);

            let deltaLabel = "Baseline";
            let deltaBg = palette.subtle;
            let deltaBorder = palette.border;
            let deltaColor = palette.sub;

            if (lift.status !== "baseline" && lift.exposuresAnalyzed >= 2) {
              if (Math.abs(lift.e1rmDeltaPct) < 0.3) {
                deltaLabel = "Stable";
                deltaBg = palette.shoutoutBg;
                deltaBorder = palette.shoutoutBorder;
                deltaColor = palette.shoutoutAccent;
              } else if (lift.e1rmDeltaPct >= 0.3) {
                deltaLabel = `+${lift.e1rmDeltaPct.toFixed(1)}%`;
                deltaBg = palette.shoutoutBg;
                deltaBorder = palette.shoutoutBorder;
                deltaColor = palette.shoutoutAccent;
              } else {
                deltaLabel = `−${Math.abs(lift.e1rmDeltaPct).toFixed(1)}%`;
                if (lift.status === "dipping") {
                  deltaBg = palette.motivateBg;
                  deltaBorder = palette.motivateBorder;
                  deltaColor = palette.motivateAccent;
                }
              }
            }

            return (
              <View
                key={lift.templateId}
                style={{
                  backgroundColor: palette.tile,
                  borderWidth: 1,
                  borderColor: palette.border,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={{ color: palette.text, fontSize: 13, fontWeight: "600" }}
                  >
                    {lift.title}
                  </Text>
                  <Text
                    style={{
                      color: palette.muted,
                      fontSize: 11,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {lift.exposuresAnalyzed} session{lift.exposuresAnalyzed === 1 ? "" : "s"}
                    {lift.fatigueDropOffPct > 0 ? ` · ${lift.fatigueDropOffPct}% rep drop-off` : ""}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                  <Text
                    style={{
                      color: palette.text,
                      fontSize: 12.5,
                      fontWeight: "700",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    e1RM {latestVal} {unit}
                  </Text>
                  <View
                    style={{
                      backgroundColor: deltaBg,
                      borderWidth: 1,
                      borderColor: deltaBorder,
                      borderRadius: 6,
                      paddingHorizontal: 7,
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={{
                        color: deltaColor,
                        fontSize: 11,
                        fontWeight: "700",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {deltaLabel}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        !hevyConnected && (
          <Pressable
            onPress={onConnectHevy}
            style={{
              alignSelf: "flex-start",
              borderWidth: 1,
              borderColor: palette.hevyLink,
              backgroundColor: palette.card,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 7,
            }}
          >
            <Text style={{ color: palette.hevyLink, fontSize: 12.5, fontWeight: "700" }}>
              Connect Hevy →
            </Text>
          </Pressable>
        )
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Post-Workout 800×800 Share Card Modal (Today -> Activity — A4)
// ---------------------------------------------------------------------------

export interface WorkoutShareCardPayload {
  workoutId?: string;
  workoutTitle: string;
  phaseLabel: string;
  tonnageText: string;
  setsCount: number;
  liftDayCarbBumpText: string;
  netTargetText: string;
  strengthRetentionPct: number;
  shieldStatusText: string;
  devApiKey?: string;
}

export function WorkoutShareCardModal({
  visible,
  onClose,
  productionOrigin,
  hevyToken,
  canAttachToHevy,
  payload,
  palette,
  bottomSafePadding = 16,
  onNotice,
}: {
  visible: boolean;
  onClose: () => void;
  productionOrigin: string;
  hevyToken?: string;
  canAttachToHevy: boolean;
  payload: WorkoutShareCardPayload | null;
  palette: MobileSurfacePalette;
  bottomSafePadding?: number;
  onNotice: (msg: string) => void;
}) {
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isAttachingToHevy, setIsAttachingToHevy] = useState(false);
  const [attachedToHevy, setAttachedToHevy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !payload) {
      setPreviewDataUrl(null);
      setIsLoadingPreview(false);
      setIsAttachingToHevy(false);
      setAttachedToHevy(false);
      setErrorText(null);
      return;
    }

    let active = true;
    setIsLoadingPreview(true);
    setErrorText(null);
    setAttachedToHevy(false);

    (async () => {
      try {
        const res = await fetch(`${productionOrigin}/api/hevy/share-card`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
          },
          body: JSON.stringify({
            ...payload,
            uploadToHevy: false,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          previewDataUrl?: string;
          error?: string;
        };
        if (!active) return;
        if (res.ok && data.ok && data.previewDataUrl) {
          setPreviewDataUrl(data.previewDataUrl);
        } else {
          setErrorText(data.error || "Could not render workout card image.");
        }
      } catch {
        if (active) {
          setErrorText("Offline — preview image unavailable, text summary ready to share.");
        }
      } finally {
        if (active) {
          setIsLoadingPreview(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [visible, payload, productionOrigin, hevyToken]);

  if (!visible || !payload) return null;

  async function handleShareTextLink() {
    if (!payload) return;
    const message = [
      `LeanLift · ${payload.workoutTitle}`,
      `${payload.phaseLabel} · ${payload.tonnageText} (${payload.setsCount} working sets)`,
      `Training Day Target: ${payload.netTargetText} (${payload.liftDayCarbBumpText})`,
      `${payload.shieldStatusText} · ${payload.strengthRetentionPct.toFixed(1)}% Strength Retained`,
      productionOrigin,
    ].join("\n");
    try {
      await Share.share({
        title: `LeanLift · ${payload.workoutTitle}`,
        message,
      });
    } catch {
      onNotice("Could not open system share sheet");
    }
  }

  async function handleAttachToHevyWorkout() {
    if (!payload || !payload.workoutId || isAttachingToHevy || attachedToHevy) return;
    setIsAttachingToHevy(true);
    try {
      const res = await fetch(`${productionOrigin}/api/hevy/share-card`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(hevyToken ? { Authorization: `Bearer ${hevyToken}` } : {}),
        },
        body: JSON.stringify({
          ...payload,
          uploadToHevy: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        uploaded?: boolean;
        previewDataUrl?: string;
        error?: string;
      };
      if (res.ok && data.ok && data.uploaded) {
        if (data.previewDataUrl) {
          setPreviewDataUrl(data.previewDataUrl);
        }
        setAttachedToHevy(true);
        onNotice("Attached 800×800 workout card to Hevy");
      } else {
        onNotice(data.error || "Could not attach card to Hevy workout");
      }
    } catch {
      onNotice("Network error attaching card to Hevy");
    } finally {
      setIsAttachingToHevy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(10,10,12,0.56)",
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            backgroundColor: palette.card,
            borderTopLeftRadius: 18,
            borderTopRightRadius: 18,
            paddingTop: 16,
            paddingHorizontal: 18,
            paddingBottom: 20 + bottomSafePadding,
            gap: 12,
            maxHeight: "90%",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: "700" }}>
                Workout Share Card
              </Text>
              <Text numberOfLines={1} style={{ color: palette.muted, fontSize: 11.5 }}>
                {payload.workoutTitle} · 800×800 Hevy Card
              </Text>
            </View>
            <Pressable
              hitSlop={6}
              onPress={onClose}
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                backgroundColor: palette.subtle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: palette.sub, fontSize: 13 }}>✕</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ gap: 10 }}>
            {previewDataUrl ? (
              <Image
                source={{ uri: previewDataUrl }}
                resizeMode="contain"
                style={{
                  width: "100%",
                  aspectRatio: 1,
                  borderRadius: 10,
                  backgroundColor: "#141619",
                }}
              />
            ) : (
              <View
                style={{
                  width: "100%",
                  aspectRatio: 1,
                  borderRadius: 10,
                  backgroundColor: "#141619",
                  borderWidth: 1,
                  borderColor: palette.border,
                  padding: 18,
                  justifyContent: "center",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                {isLoadingPreview ? (
                  <>
                    <ActivityIndicator size="small" color="#F4F4F5" />
                    <Text style={{ color: "#B5B5BE", fontSize: 12.5, fontWeight: "600" }}>
                      Rendering 800×800 workout card...
                    </Text>
                  </>
                ) : (
                  <>
                    <Text
                      style={{
                        color: "#F4F4F5",
                        fontSize: 15,
                        fontWeight: "700",
                        textAlign: "center",
                      }}
                    >
                      {payload.workoutTitle}
                    </Text>
                    <Text
                      style={{
                        color: "#5A9BF6",
                        fontSize: 18,
                        fontWeight: "800",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {payload.tonnageText} · {payload.setsCount} sets
                    </Text>
                    <Text
                      style={{
                        color: "#B5B5BE",
                        fontSize: 12,
                        textAlign: "center",
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {payload.netTargetText} · {payload.strengthRetentionPct.toFixed(1)}% retained
                    </Text>
                    {errorText && (
                      <Text
                        style={{
                          color: "#84848E",
                          fontSize: 11,
                          textAlign: "center",
                        }}
                      >
                        {errorText}
                      </Text>
                    )}
                  </>
                )}
              </View>
            )}
          </ScrollView>

          <View style={{ gap: 8 }}>
            <Pressable
              onPress={() => void handleShareTextLink()}
              style={{
                backgroundColor: palette.ink,
                paddingVertical: 12,
                borderRadius: 9,
                alignItems: "center",
              }}
            >
              <Text style={{ color: palette.inkText, fontSize: 13.5, fontWeight: "700" }}>
                Share Text / Link
              </Text>
            </Pressable>

            {canAttachToHevy && Boolean(payload.workoutId) && (
              <Pressable
                disabled={isAttachingToHevy || attachedToHevy}
                onPress={() => void handleAttachToHevyWorkout()}
                style={{
                  borderWidth: 1,
                  borderColor: attachedToHevy ? palette.shoutoutBorder : palette.hevyLink,
                  backgroundColor: attachedToHevy ? palette.shoutoutBg : palette.card,
                  paddingVertical: 11,
                  borderRadius: 9,
                  alignItems: "center",
                  opacity: isAttachingToHevy ? 0.6 : 1,
                }}
              >
                <Text
                  style={{
                    color: attachedToHevy ? palette.shoutoutAccent : palette.hevyLink,
                    fontSize: 13,
                    fontWeight: "700",
                  }}
                >
                  {attachedToHevy
                    ? "✓ Attached to Hevy Workout"
                    : isAttachingToHevy
                      ? "Attaching to Hevy..."
                      : "Attach to Hevy Workout"}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

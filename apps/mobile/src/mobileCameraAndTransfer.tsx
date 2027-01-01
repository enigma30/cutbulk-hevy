import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import {
  analyzeMealOfflineSmart,
  type MealAnalysisInput,
  type MealAnalysisResult,
  type ParsedBrandDraft,
} from "@cutbulk/ai-vision";
import type { DailyEnergyLedger } from "@cutbulk/phase-engine";
import type { CutBulkAppState } from "@cutbulk/shared";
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
// Deterministic UTF-8 <-> Base64 Portable `CB1:` Transfer Code Codec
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
  return `CB1:${utf8ToBase64(JSON.stringify(envelope))}`;
}

export function decodeTransferCode(rawInput: string): Partial<CutBulkAppState> {
  const trimmed = rawInput.trim().replace(/^["']+|["']+$/g, "");
  if (!trimmed) {
    throw new Error("Paste a CB1:... transfer code first.");
  }

  let jsonText: string;
  if (/^CB1:/i.test(trimmed)) {
    const payload = trimmed.slice(4).trim();
    if (!payload) {
      throw new Error("Transfer code is empty after CB1: prefix.");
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
    throw new Error("Invalid transfer code format. Copy the complete CB1:... string.");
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
    throw new Error("Transfer code is missing CutBulk profile and meal records.");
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

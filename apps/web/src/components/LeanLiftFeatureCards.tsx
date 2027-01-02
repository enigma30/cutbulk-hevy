"use client";

import React, { useEffect, useRef, useState } from "react";
import type { ProgressStrengthRetentionView } from "@cutbulk/phase-engine";
import { kgToLbs, round1, type WeightUnit } from "@cutbulk/shared";
import {
  detectEquipmentFromTitle,
  EquipmentGlyph,
  IconBarcode,
  IconCamera,
} from "./CutBulkIcons";

export interface StrengthRetentionCardProps {
  view: ProgressStrengthRetentionView;
  unit: WeightUnit;
  hevyConnected: boolean;
}

export function StrengthRetentionCard({
  view,
  unit,
  hevyConnected,
}: StrengthRetentionCardProps) {
  const isOk = view.status === "protected" || view.status === "progressing";
  const isWatch = view.status === "watch";

  return (
    <section className="cb-card" data-testid="strength-retention-card">
      <div
        className="cb-row-between"
        style={{ flexWrap: "wrap", gap: 6, marginBottom: 6 }}
      >
        <h2 className="cb-section-title">Strength &amp; Muscle Retention</h2>
        <span className="cb-badge-rect" data-ok={isOk} data-over={isWatch}>
          {view.badgeLabel}
        </span>
      </div>

      <div className="cb-muted" style={{ lineHeight: 1.38 }}>
        {view.summary}
      </div>

      {view.hasWorkoutData && view.lifts.length > 0 && (
        <div className="cb-list" style={{ marginTop: 8 }}>
          {view.lifts.map((lift) => {
            const displayWeight =
              unit === "lbs"
                ? round1(kgToLbs(lift.latestE1rmKg))
                : round1(lift.latestE1rmKg);
            const eqKind = detectEquipmentFromTitle(lift.title);
            const isBaseline =
              lift.exposuresAnalyzed < 2 || lift.status === "baseline";

            let deltaLabel = "Baseline";
            let deltaOk = false;
            let deltaOver = false;

            if (!isBaseline) {
              if (Math.abs(lift.e1rmDeltaPct) < 0.5) {
                deltaLabel = "Stable";
                deltaOk = true;
              } else if (lift.e1rmDeltaPct > 0) {
                deltaLabel = `+${lift.e1rmDeltaPct.toFixed(1)}%`;
                deltaOk = true;
              } else {
                deltaLabel = `−${Math.abs(lift.e1rmDeltaPct).toFixed(1)}%`;
                if (lift.status === "dipping" || lift.e1rmDeltaPct <= -2.5) {
                  deltaOver = true;
                } else {
                  deltaOk = true;
                }
              }
            }

            return (
              <div key={lift.templateId} className="cb-list-row">
                <div className="cb-glyph-box">
                  <EquipmentGlyph kind={eqKind} size={16} />
                </div>
                <div className="cb-row-main">
                  <div className="cb-row-title">{lift.title}</div>
                  <div className="cb-row-meta">
                    <span>
                      e1RM {displayWeight} {unit}
                    </span>
                  </div>
                </div>
                <div className="cb-row-actions">
                  <span
                    className="cb-badge-rect"
                    data-ok={deltaOk}
                    data-over={deltaOver}
                  >
                    {deltaLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!view.hasWorkoutData && !hevyConnected && (
        <div style={{ marginTop: 10 }}>
          <a
            href="/api/hevy/oauth/start"
            className="cb-action-btn"
            data-hevy="true"
          >
            Connect Hevy
          </a>
        </div>
      )}
    </section>
  );
}

export interface WorkoutShareCardPayload {
  workoutId: string;
  workoutTitle: string;
  phaseLabel: string;
  tonnageText: string;
  setsCount: number;
  liftDayCarbBumpText: string;
  netTargetText: string;
  strengthRetentionPct: number;
  shieldStatusText: string;
  mediaCount: number;
}

export interface WorkoutShareCardModalProps {
  open: boolean;
  payload: WorkoutShareCardPayload | null;
  hevyConnected: boolean;
  isSamplePreview: boolean;
  onClose: () => void;
  onUploaded?: (workoutId: string) => void;
  onNotice?: (message: string) => void;
}

export function WorkoutShareCardModal({
  open,
  payload,
  hevyConnected,
  isSamplePreview,
  onClose,
  onUploaded,
  onNotice,
}: WorkoutShareCardModalProps) {
  const [previewDataUrl, setPreviewDataUrl] = useState<string>("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [errorText, setErrorText] = useState<string>("");

  const workoutId = payload?.workoutId ?? "";
  const workoutTitle = payload?.workoutTitle ?? "";
  const phaseLabel = payload?.phaseLabel ?? "";
  const tonnageText = payload?.tonnageText ?? "";
  const setsCount = payload?.setsCount ?? 0;
  const liftDayCarbBumpText = payload?.liftDayCarbBumpText ?? "";
  const netTargetText = payload?.netTargetText ?? "";
  const strengthRetentionPct = payload?.strengthRetentionPct ?? 100;
  const shieldStatusText = payload?.shieldStatusText ?? "";
  const mediaCount = payload?.mediaCount ?? 0;

  useEffect(() => {
    if (!open || !workoutId) {
      setPreviewDataUrl("");
      setLoadingPreview(false);
      setUploading(false);
      setUploaded(false);
      setErrorText("");
      return;
    }

    const controller = new AbortController();
    setLoadingPreview(true);
    setUploaded(false);
    setErrorText("");

    (async () => {
      try {
        const res = await fetch("/api/hevy/share-card", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            workoutId,
            uploadToHevy: false,
            workoutTitle,
            phaseLabel,
            tonnageText,
            setsCount,
            liftDayCarbBumpText,
            netTargetText,
            strengthRetentionPct,
            shieldStatusText,
          }),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          previewDataUrl?: string;
        };
        if (controller.signal.aborted) return;
        if (!res.ok || !json.ok || !json.previewDataUrl) {
          setErrorText(json.error || "Could not render workout summary card.");
          return;
        }
        setPreviewDataUrl(json.previewDataUrl);
      } catch {
        if (!controller.signal.aborted) {
          setErrorText("Could not render workout summary card.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingPreview(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    open,
    workoutId,
    workoutTitle,
    phaseLabel,
    tonnageText,
    setsCount,
    liftDayCarbBumpText,
    netTargetText,
    strengthRetentionPct,
    shieldStatusText,
  ]);

  if (!open || !payload) return null;

  const canAttachToHevy =
    hevyConnected && !isSamplePreview && mediaCount < 3;

  async function handleAttachToHevy() {
    if (!canAttachToHevy || uploading || uploaded) return;
    setUploading(true);
    setErrorText("");
    try {
      const res = await fetch("/api/hevy/share-card", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workoutId,
          uploadToHevy: true,
          workoutTitle,
          phaseLabel,
          tonnageText,
          setsCount,
          liftDayCarbBumpText,
          netTargetText,
          strengthRetentionPct,
          shieldStatusText,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        uploaded?: boolean;
        error?: string;
        previewDataUrl?: string;
      };
      if (!res.ok || !json.ok) {
        setErrorText(json.error || "Could not attach card to Hevy workout.");
        return;
      }
      if (json.previewDataUrl) {
        setPreviewDataUrl(json.previewDataUrl);
      }
      setUploaded(true);
      onUploaded?.(workoutId);
      onNotice?.("Attached summary card to Hevy workout");
    } catch {
      setErrorText("Could not reach Hevy to attach workout card.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="cb-modal-backdrop"
      style={{ zIndex: 85 }}
      data-testid="workout-share-card-modal"
      onClick={onClose}
    >
      <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cb-row-between">
          <h3 style={{ margin: 0, fontSize: "0.96rem" }}>Workout Summary Card</h3>
          <button
            type="button"
            className="cb-icon-btn"
            aria-label="Close share card"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {previewDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={previewDataUrl}
            alt="Workout summary card"
            style={{
              width: "100%",
              borderRadius: 10,
              display: "block",
              border: "1px solid var(--border-line)",
            }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              aspectRatio: "1 / 1",
              borderRadius: 10,
              border: "1px solid var(--border-line)",
              background: "var(--bg-subtle)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <span className="cb-muted">
              {loadingPreview
                ? "Rendering 800×800 card..."
                : "Preview unavailable"}
            </span>
          </div>
        )}

        {errorText && (
          <div className="cb-muted" style={{ color: "var(--phase-bulk)" }}>
            {errorText}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {previewDataUrl ? (
            <a
              download="leanlift-workout.png"
              href={previewDataUrl}
              className={canAttachToHevy ? "cb-action-btn" : "cb-cta-block"}
              style={{ flex: 1 }}
            >
              Download PNG
            </a>
          ) : (
            <button
              type="button"
              className="cb-action-btn"
              style={{ flex: 1 }}
              disabled
            >
              Download PNG
            </button>
          )}

          {canAttachToHevy && (
            <button
              type="button"
              className="cb-cta-block"
              style={{ flex: 1.3 }}
              disabled={uploading || uploaded || loadingPreview}
              onClick={() => void handleAttachToHevy()}
            >
              {uploaded
                ? "✓ Attached to Hevy"
                : uploading
                  ? "Uploading..."
                  : "Attach to Hevy Workout"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface DetectedBarcodeLike {
  rawValue?: string;
}

interface BarcodeDetectorInstanceLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcodeLike[]>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorInstanceLike;
}

export interface WebBarcodeCameraModalProps {
  open: boolean;
  initialBarcode?: string;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export function WebBarcodeCameraModal({
  open,
  initialBarcode = "",
  onDetected,
  onClose,
}: WebBarcodeCameraModalProps) {
  const [manualCode, setManualCode] = useState(initialBarcode);
  const [cameraState, setCameraState] = useState<
    "starting" | "scanning" | "fallback"
  >("starting");
  const [fallbackReason, setFallbackReason] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resolvedRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onDetectedRef.current = onDetected;
    onCloseRef.current = onClose;
  }, [onDetected, onClose]);

  function stopMediaTracks() {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  useEffect(() => {
    if (!open) {
      stopMediaTracks();
      return;
    }

    resolvedRef.current = false;
    setManualCode(initialBarcode);
    setCameraState("starting");
    setFallbackReason("");

    const DetectorCtor =
      typeof window !== "undefined"
        ? (
            window as unknown as {
              BarcodeDetector?: BarcodeDetectorConstructorLike;
            }
          ).BarcodeDetector
        : undefined;

    if (
      !DetectorCtor ||
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      setCameraState("fallback");
      setFallbackReason(
        "Live camera barcode scanning is unavailable in this browser — enter the UPC / EAN digits below."
      );
      return () => {
        stopMediaTracks();
      };
    }

    let detector: BarcodeDetectorInstanceLike;
    try {
      detector = new DetectorCtor({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e"],
      });
    } catch {
      setCameraState("fallback");
      setFallbackReason(
        "Barcode format detection is unavailable on this device — enter the UPC / EAN digits below."
      );
      return () => {
        stopMediaTracks();
      };
    }

    let cancelled = false;
    let scanningFrame = false;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });

        if (cancelled) {
          for (const track of stream.getTracks()) {
            try {
              track.stop();
            } catch {
              // Ignore
            }
          }
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraState("scanning");

        pollTimerRef.current = setInterval(async () => {
          if (cancelled || resolvedRef.current || scanningFrame) return;
          const videoEl = videoRef.current;
          if (!videoEl || videoEl.readyState < 2) return;

          scanningFrame = true;
          try {
            const results = await detector.detect(videoEl);
            if (cancelled || resolvedRef.current) return;
            for (const item of results) {
              const digits = (item.rawValue ?? "").replace(/[^0-9]/g, "");
              if (digits.length >= 6) {
                resolvedRef.current = true;
                stopMediaTracks();
                onDetectedRef.current(digits);
                onCloseRef.current();
                break;
              }
            }
          } catch {
            // Ignore transient frame errors
          } finally {
            scanningFrame = false;
          }
        }, 250);
      } catch {
        if (!cancelled) {
          stopMediaTracks();
          setCameraState("fallback");
          setFallbackReason(
            "Camera access unavailable — enter the UPC / EAN digits below."
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopMediaTracks();
    };
  }, [open, initialBarcode]);

  if (!open) return null;

  function handleCloseClick() {
    stopMediaTracks();
    onClose();
  }

  function handleManualSubmit() {
    const clean = manualCode.replace(/[^0-9]/g, "");
    if (clean.length < 6) return;
    resolvedRef.current = true;
    stopMediaTracks();
    onDetected(clean);
    onClose();
  }

  return (
    <div
      className="cb-modal-backdrop"
      style={{ zIndex: 85 }}
      data-testid="barcode-camera-modal"
      onClick={handleCloseClick}
    >
      <div className="cb-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="cb-row-between">
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <IconCamera size={15} />
            <h3 style={{ margin: 0, fontSize: "0.96rem" }}>Scan Barcode</h3>
          </div>
          <button
            type="button"
            className="cb-icon-btn"
            aria-label="Close barcode scanner"
            onClick={handleCloseClick}
          >
            ✕
          </button>
        </div>

        {cameraState !== "fallback" ? (
          <div
            style={{
              position: "relative",
              width: "100%",
              aspectRatio: "4 / 3",
              borderRadius: 10,
              overflow: "hidden",
              border: "1px solid var(--border-line)",
              background: "#121214",
            }}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
              }}
            />
            {cameraState === "starting" && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#f4f4f5",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                }}
              >
                Starting camera...
              </div>
            )}
          </div>
        ) : (
          <div className="cb-subpanel" style={{ marginBottom: 0 }}>
            <div className="cb-muted" style={{ lineHeight: 1.4 }}>
              {fallbackReason}
            </div>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="cb-muted">
            {cameraState === "scanning"
              ? "Center UPC or EAN barcode in frame, or enter digits manually:"
              : "Manual UPC / EAN lookup:"}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              inputMode="numeric"
              className="cb-input"
              style={{ flex: 1 }}
              aria-label="Manual UPC or EAN barcode"
              placeholder="UPC / EAN digits (e.g. 012345678905)"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleManualSubmit();
                }
              }}
            />
            <button
              type="button"
              className="cb-cta-block"
              style={{ width: "auto", padding: "8px 14px" }}
              disabled={manualCode.replace(/[^0-9]/g, "").length < 6}
              onClick={handleManualSubmit}
            >
              <IconBarcode size={14} />
              <span>Lookup</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

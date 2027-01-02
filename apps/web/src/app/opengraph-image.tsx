import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "LeanLift: Cut & Bulk Coach — Nutrition & Strength Companion for Hevy";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          backgroundColor: "#F6F5F2",
          color: "#18181B",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <div
              style={{
                width: "58px",
                height: "58px",
                borderRadius: "14px",
                backgroundColor: "#18181B",
                color: "#FFFFFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "26px",
                fontWeight: 800,
                letterSpacing: "-0.03em",
              }}
            >
              LL
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: "34px", fontWeight: 800, letterSpacing: "-0.02em" }}>
                LeanLift
              </span>
              <span style={{ fontSize: "18px", color: "#686660", fontWeight: 600 }}>
                Cut &amp; Bulk Coach
              </span>
            </div>
          </div>

          <div
            style={{
              padding: "10px 20px",
              borderRadius: "999px",
              backgroundColor: "#FFFFFF",
              border: "2px solid #E4E2DC",
              fontSize: "20px",
              fontWeight: 700,
              color: "#1C7ED6",
              display: "flex",
              alignItems: "center",
            }}
          >
            Works with Hevy
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: "58px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              maxWidth: "980px",
            }}
          >
            Cut fat or lean bulk without losing gym strength.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#57554F",
              lineHeight: 1.38,
              maxWidth: "940px",
            }}
          >
            Track daily calorie deficit vs. Hevy workout burn, log batch meal prep in your own
            bowls, and monitor compound lift retention.
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px" }}>
          {[
            { label: "Daily Calorie Balance", val: "Intake − (BMR + Hevy Burn)" },
            { label: "Meal Prep & Bowls", val: "USDA · Barcode · ml / Cups" },
            { label: "Muscle Guard", val: "Compound e1RM & Routine Sync" },
          ].map((tile) => (
            <div
              key={tile.label}
              style={{
                flex: 1,
                padding: "20px 24px",
                borderRadius: "16px",
                backgroundColor: "#FFFFFF",
                border: "2px solid #E4E2DC",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <span style={{ fontSize: "17px", color: "#686660", fontWeight: 600 }}>
                {tile.label}
              </span>
              <span style={{ fontSize: "22px", color: "#18181B", fontWeight: 700 }}>
                {tile.val}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size }
  );
}

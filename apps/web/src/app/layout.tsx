import React from "react";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_ORIGIN || "https://cutbulk-hevy-yfviaxmzyq-uc.a.run.app"
  ),
  title: "LeanLift: Cut & Bulk Coach",
  description:
    "Connect Hevy workouts and scale weight with fast meal-prep & custom bowl logging, daily calorie deficit/excess charts, and muscle-retaining routines.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LeanLift",
  },
  openGraph: {
    title: "LeanLift: Cut & Bulk Coach — Works with Hevy",
    description:
      "Track daily calorie deficit vs. Hevy workout burn, log batch meal prep in your actual bowl sizes, and retain compound strength.",
    type: "website",
    siteName: "LeanLift",
  },
  twitter: {
    card: "summary_large_image",
    title: "LeanLift: Cut & Bulk Coach",
    description:
      "Daily calorie deficit vs. Hevy workout burn, custom bowl meal-prep logging, and muscle-safe routines.",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#F6F5F2",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

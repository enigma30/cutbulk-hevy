import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  transpilePackages: [
    "@cutbulk/shared",
    "@cutbulk/nutrition-engine",
    "@cutbulk/habit-engine",
    "@cutbulk/phase-engine",
    "@cutbulk/hevy-client",
    "@cutbulk/ai-vision",
    "@cutbulk/storage",
  ],
};

export default nextConfig;

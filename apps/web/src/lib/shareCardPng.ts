import { deflateSync } from "node:zlib";

export interface WorkoutTelemetryCardInput {
  workoutTitle: string;
  phaseLabel: string; // e.g. "CUT PHASE · WK 4"
  tonnageText: string; // e.g. "12,840 KG"
  setsCount: number;
  liftDayCarbBumpText: string; // e.g. "+280 KCAL (+70G CARBS)"
  netTargetText: string; // e.g. "2,380 KCAL · 175G PROTEIN"
  strengthRetentionPct: number; // e.g. 99.6
  shieldStatusText: string; // e.g. "CUT SHIELD: PROTECTED"
}

// 5x7 crisp pixel-art uppercase telemetry bitmap font
const FONT_5X7: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "%": ["11001", "11010", "00100", "01000", "10110", "00110", "00000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "/": ["00001", "00010", "00100", "00100", "01000", "10000", "00000"],
  "·": ["00000", "00000", "00000", "00100", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

type RGB = [number, number, number];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, "ascii");
  Buffer.from(data).copy(chunk, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  chunk.writeUInt32BE(crc, 8 + data.length);
  return chunk;
}

/**
 * Pure zero-Chromium, zero-C++ native `800x800` RGBA PNG generator (`image/png`).
 * Renders a crisp dark-mode Athletic Telemetry card compatible with Hevy's
 * `POST /v1/workouts/{workoutId}/images` raw binary 800x800 specification.
 */
export function renderWorkoutTelemetryPng800(input: WorkoutTelemetryCardInput): Buffer {
  const W = 800;
  const H = 800;
  // Each scanline: 1 filter byte (0) + W * 3 RGB bytes
  const stride = 1 + W * 3;
  const raw = new Uint8Array(H * stride);

  const setPixel = (x: number, y: number, [r, g, b]: RGB) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const idx = y * stride + 1 + x * 3;
    raw[idx] = r;
    raw[idx + 1] = g;
    raw[idx + 2] = b;
  };

  const fillRect = (x0: number, y0: number, w: number, h: number, col: RGB) => {
    const xEnd = Math.min(W, x0 + w);
    const yEnd = Math.min(H, y0 + h);
    const xStart = Math.max(0, x0);
    const yStart = Math.max(0, y0);
    for (let y = yStart; y < yEnd; y++) {
      let idx = y * stride + 1 + xStart * 3;
      for (let x = xStart; x < xEnd; x++) {
        raw[idx] = col[0];
        raw[idx + 1] = col[1];
        raw[idx + 2] = col[2];
        idx += 3;
      }
    }
  };

  const strokeRect = (x0: number, y0: number, w: number, h: number, thickness: number, col: RGB) => {
    fillRect(x0, y0, w, thickness, col);
    fillRect(x0, y0 + h - thickness, w, thickness, col);
    fillRect(x0, y0, thickness, h, col);
    fillRect(x0 + w - thickness, y0, thickness, h, col);
  };

  const drawText = (text: string, x0: number, y0: number, scale: number, col: RGB) => {
    const upper = text.toUpperCase().slice(0, 44);
    let cursorX = x0;
    for (const ch of upper) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[" "];
      for (let gy = 0; gy < 7; gy++) {
        const row = glyph[gy];
        for (let gx = 0; gx < 5; gx++) {
          if (row[gx] === "1") {
            fillRect(cursorX + gx * scale, y0 + gy * scale, scale, scale, col);
          }
        }
      }
      cursorX += 6 * scale;
    }
  };

  // 1. Clean Matte Graphite canvas (#141619) + top Hevy Royal Blue accent bar
  fillRect(0, 0, W, H, [20, 22, 25]);
  fillRect(0, 0, W, 10, [28, 126, 214]);

  // Outer card frame
  strokeRect(28, 28, 744, 744, 2, [46, 50, 58]);

  // Header brand + phase pill
  drawText("LEANLIFT  ·  CUT & BULK COACH", 56, 62, 3, [244, 245, 247]);
  fillRect(56, 102, 360, 40, [30, 33, 39]);
  strokeRect(56, 102, 360, 40, 2, [28, 126, 214]);
  drawText(input.phaseLabel, 72, 113, 2, [226, 232, 240]);

  // Workout Title
  drawText(input.workoutTitle.slice(0, 26), 56, 174, 4, [248, 250, 252]);

  // Card 1: Session Volume & Sets
  fillRect(56, 232, 688, 148, [27, 29, 34]);
  strokeRect(56, 232, 688, 148, 2, [46, 50, 58]);
  drawText("WORKOUT VOLUME & SETS", 82, 256, 2, [160, 168, 180]);
  drawText(input.tonnageText, 82, 294, 6, [51, 154, 240]);
  drawText(`${input.setsCount} WORKING SETS LOGGED`, 460, 316, 2, [203, 213, 225]);

  // Card 2: Lift-Day Recovery Carb Target
  fillRect(56, 404, 688, 152, [27, 29, 34]);
  strokeRect(56, 404, 688, 152, 2, [46, 50, 58]);
  drawText("TRAINING DAY NUTRITION TARGET", 82, 428, 2, [212, 132, 42]);
  drawText(input.liftDayCarbBumpText, 82, 464, 4, [248, 250, 252]);
  drawText(`DAILY GOAL: ${input.netTargetText}`, 82, 514, 2, [160, 168, 180]);

  // Card 3: Strength & Muscle Retention Bar
  const isProtected = input.strengthRetentionPct >= 97;
  const accent: RGB = isProtected ? [76, 175, 80] : [212, 132, 42];
  fillRect(56, 580, 688, 142, [27, 29, 34]);
  strokeRect(56, 580, 688, 142, 2, accent);
  drawText(input.shieldStatusText, 82, 604, 3, accent);
  drawText(`${input.strengthRetentionPct.toFixed(1)}% COMPOUND STRENGTH RETAINED`, 82, 646, 2, [241, 245, 249]);

  // Retention progress bar
  fillRect(82, 682, 636, 18, [40, 44, 52]);
  const barW = Math.round((Math.max(0, Math.min(100, input.strengthRetentionPct)) / 100) * 636);
  fillRect(82, 682, barW, 18, accent);

  setPixel(32, 32, [28, 126, 214]);
  drawText("SCALE-CALIBRATED EXPENDITURE  ·  MUSCLE RETENTION", 56, 744, 2, [125, 132, 145]);

  // Assemble PNG binary
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth 8
  ihdr[9] = 2; // color type 2 = Truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    makePngChunk("IHDR", ihdr),
    makePngChunk("IDAT", compressed),
    makePngChunk("IEND", new Uint8Array(0)),
  ]);
}

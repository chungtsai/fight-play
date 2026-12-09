import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const ARTIFACT_DIR =
  "/Users/andytsai/.gemini/antigravity-cli/brain/95840edf-d325-42ba-9fc2-00cf7471263a";
const OUT_DIR = path.join(ROOT, "public", "assets");
const FFMPEG = fs.existsSync("/opt/homebrew/bin/ffmpeg") ? "/opt/homebrew/bin/ffmpeg" : "ffmpeg";
const FFPROBE = fs.existsSync("/opt/homebrew/bin/ffprobe") ? "/opt/homebrew/bin/ffprobe" : "ffprobe";

fs.mkdirSync(OUT_DIR, { recursive: true });

const INPUTS = {
  gantetsuPortrait: path.join(ARTIFACT_DIR, "gantetsu_portrait_1796804449095.jpg"),
  gantetsuSheet1: path.join(ARTIFACT_DIR, "gantetsu_sheet_1_1796804472980.jpg"),
  rinPortrait: path.join(ARTIFACT_DIR, "rin_portrait_1796804455795.jpg"),
  rinSheet1: path.join(ARTIFACT_DIR, "rin_sheet_1_1796804486291.jpg"),
  sayaPortrait: path.join(ARTIFACT_DIR, "saya_portrait_1796804440549.jpg")
};

function probeDimensions(filePath) {
  const out = execFileSync(FFPROBE, [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=s=x:p=0",
    filePath
  ])
    .toString()
    .trim();
  const [w, h] = out.split("x").map(Number);
  return { width: w, height: h };
}

function decodeRgba(filePath) {
  const { width, height } = probeDimensions(filePath);
  const data = execFileSync(
    FFMPEG,
    ["-v", "error", "-i", filePath, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  return { width, height, data: new Uint8ClampedArray(data) };
}

function encodePng(width, height, rgba, outPath) {
  execFileSync(
    FFMPEG,
    [
      "-v",
      "error",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${width}x${height}`,
      "-i",
      "pipe:0",
      outPath
    ],
    {
      input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength),
      maxBuffer: 64 * 1024 * 1024
    }
  );
}

function resizePortrait(srcPath, outName, targetW = 96, targetH = 96) {
  const outPath = path.join(OUT_DIR, outName);
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-y",
    "-i",
    srcPath,
    "-vf",
    `scale=${targetW}:${targetH}:flags=lanczos`,
    outPath
  ]);
  console.log(`Processed ${outName} (${targetW}x${targetH})`);
}

function cleanGreenChroma(w, h, buf) {
  const sampleOffsets = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4
  ];
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  for (const off of sampleOffsets) {
    bgR += buf[off];
    bgG += buf[off + 1];
    bgB += buf[off + 2];
  }
  bgR = Math.round(bgR / 4);
  bgG = Math.round(bgG / 4);
  bgB = Math.round(bgB / 4);

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const pushBorder = (idx) => {
    if (!visited[idx]) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x += 1) {
    pushBorder(x);
    pushBorder((h - 1) * w + x);
  }
  for (let y = 0; y < h; y += 1) {
    pushBorder(y * w);
    pushBorder(y * w + (w - 1));
  }

  const isGreenBg = (r, g, b) => {
    const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
    if (dist <= 95) return true;
    return g > 125 && g > Math.max(r, b) + 42;
  };

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx / w) | 0;
    const p = idx * 4;
    if (!isGreenBg(buf[p], buf[p + 1], buf[p + 2])) continue;

    buf[p + 3] = 0;

    if (x > 0) pushBorder(idx - 1);
    if (x + 1 < w) pushBorder(idx + 1);
    if (y > 0) pushBorder(idx - w);
    if (y + 1 < h) pushBorder(idx + w);
  }

  // Clear enclosed bright green pockets (between legs/arms)
  for (let idx = 0; idx < w * h; idx += 1) {
    const p = idx * 4;
    if (buf[p + 3] === 0) continue;
    const r = buf[p];
    const g = buf[p + 1];
    const b = buf[p + 2];
    if (g > 150 && g > Math.max(r, b) + 45) {
      buf[p + 3] = 0;
    }
  }

  // 1px green-fringe spill cleanup adjacent to transparent pixels
  const fringeClear = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      if (buf[p + 3] === 0) continue;
      const adjTransparent =
        (x > 0 && buf[(idx - 1) * 4 + 3] === 0) ||
        (x + 1 < w && buf[(idx + 1) * 4 + 3] === 0) ||
        (y > 0 && buf[(idx - w) * 4 + 3] === 0) ||
        (y + 1 < h && buf[(idx + w) * 4 + 3] === 0);
      if (!adjTransparent) continue;

      const r = buf[p];
      const g = buf[p + 1];
      const b = buf[p + 2];
      if (g > Math.max(r, b) + 22) {
        if (g > 165 && r < 115 && b < 115) {
          fringeClear.push(p);
        } else {
          buf[p + 1] = Math.min(g, Math.max(r, b) + 8);
          buf[p + 3] = 210;
        }
      }
    }
  }
  for (const p of fringeClear) {
    buf[p + 3] = 0;
  }

  // Remove isolated 1px speckles and compute tight bounding box
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      if (buf[p + 3] === 0) continue;

      const neighbors =
        (x > 0 && buf[(idx - 1) * 4 + 3] > 0 ? 1 : 0) +
        (x + 1 < w && buf[(idx + 1) * 4 + 3] > 0 ? 1 : 0) +
        (y > 0 && buf[(idx - w) * 4 + 3] > 0 ? 1 : 0) +
        (y + 1 < h && buf[(idx + w) * 4 + 3] > 0 ? 1 : 0);

      if (neighbors === 0) {
        buf[p + 3] = 0;
        continue;
      }

      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) {
    return { w: 1, h: 1, rgba: new Uint8ClampedArray(4) };
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cropped = new Uint8ClampedArray(cropW * cropH * 4);
  for (let y = 0; y < cropH; y += 1) {
    const srcOff = ((minY + y) * w + minX) * 4;
    const dstOff = y * cropW * 4;
    cropped.set(buf.subarray(srcOff, srcOff + cropW * 4), dstOff);
  }

  return { w: cropW, h: cropH, rgba: cropped };
}

function extractQuadrantCells(srcPath) {
  const { width, height, data } = decodeRgba(srcPath);
  const halfW = Math.floor(width / 2);
  const halfH = Math.floor(height / 2);
  const inset = 6;
  const cells = [];

  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < 2; col += 1) {
      const sx = col * halfW + inset;
      const sy = row * halfH + inset;
      const cw = halfW - inset * 2;
      const ch = halfH - inset * 2;
      const buf = new Uint8ClampedArray(cw * ch * 4);

      for (let y = 0; y < ch; y += 1) {
        const srcRowOffset = ((sy + y) * width + sx) * 4;
        const dstRowOffset = y * cw * 4;
        buf.set(data.subarray(srcRowOffset, srcRowOffset + cw * 4), dstRowOffset);
      }
      cells.push(cleanGreenChroma(cw, ch, buf));
    }
  }
  return cells;
}

function scaleNearest(cell, dstW, dstH) {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let y = 0; y < dstH; y += 1) {
    const sy = Math.min(cell.h - 1, Math.floor((y * cell.h) / dstH));
    for (let x = 0; x < dstW; x += 1) {
      const sx = Math.min(cell.w - 1, Math.floor((x * cell.w) / dstW));
      const sp = (sy * cell.w + sx) * 4;
      const dp = (y * dstW + x) * 4;
      out[dp] = cell.rgba[sp];
      out[dp + 1] = cell.rgba[sp + 1];
      out[dp + 2] = cell.rgba[sp + 2];
      out[dp + 3] = cell.rgba[sp + 3];
    }
  }
  return out;
}

function renderCellToFrame(cell, frameW, frameH, baseScale) {
  let scale = baseScale;
  if (cell.w * scale > frameW - 8) {
    scale = (frameW - 8) / cell.w;
  }
  if (cell.h * scale > frameH - 8) {
    scale = (frameH - 8) / cell.h;
  }
  const dstW = Math.max(1, Math.round(cell.w * scale));
  const dstH = Math.max(1, Math.round(cell.h * scale));
  const scaled = scaleNearest(cell, dstW, dstH);

  const frame = new Uint8ClampedArray(frameW * frameH * 4);
  const pasteX = Math.floor((frameW - dstW) / 2);
  const baselineY = frameH - 6;
  const pasteY = baselineY - dstH;

  for (let y = 0; y < dstH; y += 1) {
    const ty = pasteY + y;
    if (ty < 0 || ty >= frameH) continue;
    for (let x = 0; x < dstW; x += 1) {
      const tx = pasteX + x;
      if (tx < 0 || tx >= frameW) continue;
      const sp = (y * dstW + x) * 4;
      if (scaled[sp + 3] === 0) continue;
      const dp = (ty * frameW + tx) * 4;
      frame[dp] = scaled[sp];
      frame[dp + 1] = scaled[sp + 1];
      frame[dp + 2] = scaled[sp + 2];
      frame[dp + 3] = scaled[sp + 3];
    }
  }
  return frame;
}

function setPixelBlend(buf, w, h, x, y, r, g, b, a = 255) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || xi >= w || yi < 0 || yi >= h) return;
  const p = (yi * w + xi) * 4;
  const srcA = a / 255;
  const dstA = buf[p + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[p] = Math.round((r * srcA + buf[p] * dstA * (1 - srcA)) / outA);
  buf[p + 1] = Math.round((g * srcA + buf[p + 1] * dstA * (1 - srcA)) / outA);
  buf[p + 2] = Math.round((b * srcA + buf[p + 2] * dstA * (1 - srcA)) / outA);
  buf[p + 3] = Math.round(outA * 255);
}

function drawDisc(buf, w, h, cx, cy, radius, r, g, b, a = 255) {
  const r2 = radius * radius;
  const minX = Math.floor(cx - radius);
  const maxX = Math.ceil(cx + radius);
  const minY = Math.floor(cy - radius);
  const maxY = Math.ceil(cy + radius);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 <= r2) {
        setPixelBlend(buf, w, h, x, y, r, g, b, a);
      }
    }
  }
}

function drawThickLine(buf, w, h, x0, y0, x1, y1, radius, r, g, b, a = 255) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    drawDisc(buf, w, h, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, radius, r, g, b, a);
  }
}

function findOpaqueBounds(frame, w, h) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (frame[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function buildGuardFrame(idleFrame, w, h, accentRgb) {
  const out = new Uint8ClampedArray(w * h * 4);
  // Shift slightly back (-2px) and compress slightly vertically
  for (let y = 0; y < h; y += 1) {
    for (let x = 2; x < w; x += 1) {
      const sp = (y * w + x) * 4;
      const dp = (y * w + (x - 2)) * 4;
      out[dp] = idleFrame[sp];
      out[dp + 1] = idleFrame[sp + 1];
      out[dp + 2] = idleFrame[sp + 2];
      out[dp + 3] = idleFrame[sp + 3];
    }
  }
  const b = findOpaqueBounds(out, w, h);
  const midX = Math.round((b.minX + b.maxX) * 0.5) + 10;
  const midY = Math.round(b.minY + (b.maxY - b.minY) * 0.36);
  // Crisp cyan-accent defensive guard arc in front of arms
  for (let a = -1.0; a <= 1.0; a += 0.05) {
    const gx = midX + Math.cos(a) * 14;
    const gy = midY + Math.sin(a) * 18;
    drawDisc(out, w, h, gx, gy, 1.4, accentRgb[0], accentRgb[1], accentRgb[2], 190);
    drawDisc(out, w, h, gx - 1, gy, 0.8, 255, 255, 255, 175);
  }
  return out;
}

function buildHurtFrame(idleFrame, w, h) {
  const out = new Uint8ClampedArray(w * h * 4);
  const baseline = h - 6;
  for (let y = 0; y < h; y += 1) {
    // Lean backward as y goes higher above baseline
    const shiftX = Math.round((baseline - y) * 0.14);
    for (let x = 0; x < w; x += 1) {
      const sp = (y * w + x) * 4;
      if (idleFrame[sp + 3] === 0) continue;
      const tx = x - shiftX;
      if (tx < 0 || tx >= w) continue;
      const dp = (y * w + tx) * 4;
      // Subtle warm hurt flash tint
      out[dp] = Math.min(255, Math.round(idleFrame[sp] * 1.12 + 18));
      out[dp + 1] = Math.round(idleFrame[sp + 1] * 0.88);
      out[dp + 2] = Math.round(idleFrame[sp + 2] * 0.88);
      out[dp + 3] = idleFrame[sp + 3];
    }
  }
  return out;
}

function buildNunchakuFrame(strikeFrame, w, h) {
  const out = new Uint8ClampedArray(strikeFrame);
  const b = findOpaqueBounds(out, w, h);
  // Anchor weapon near front extended fist
  const handX = Math.min(w - 22, b.maxX - 8);
  const handY = Math.round(b.minY + (b.maxY - b.minY) * 0.34);

  // Outer amber/orange curved motion swoosh arc
  for (let t = 0; t <= 1; t += 0.02) {
    const ang = -0.85 + t * 2.1;
    const radius = 26;
    const sx = handX + Math.cos(ang) * radius - 4;
    const sy = handY + Math.sin(ang) * radius + 4;
    drawDisc(out, w, h, sx, sy, 2.2, 249, 115, 22, Math.round(110 + t * 120));
    drawDisc(out, w, h, sx - 2, sy, 1.3, 253, 224, 71, Math.round(130 + t * 120));
  }

  // Handle held in hand + flying second baton + connecting silver chain
  drawThickLine(out, w, h, handX - 4, handY + 5, handX + 5, handY - 6, 1.8, 180, 83, 9, 255);
  drawThickLine(out, w, h, handX - 4, handY + 5, handX + 5, handY - 6, 1.0, 245, 158, 11, 255);

  const tipX = handX + 18;
  const tipY = handY + 14;
  drawThickLine(out, w, h, handX + 5, handY - 6, tipX - 5, tipY - 6, 0.9, 226, 232, 240, 240);
  drawThickLine(out, w, h, tipX - 5, tipY - 6, tipX + 4, tipY + 9, 1.8, 180, 83, 9, 255);
  drawThickLine(out, w, h, tipX - 5, tipY - 6, tipX + 4, tipY + 9, 1.0, 251, 191, 36, 255);

  return out;
}

function buildSuperFrame(baseFrame, w, h, outerRgb, innerRgb) {
  const out = new Uint8ClampedArray(w * h * 4);
  const maxDist = 8;

  // Compute nearest opaque pixel distance for crisp pixel aura
  const distGrid = new Float32Array(w * h);
  distGrid.fill(99);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (baseFrame[(y * w + x) * 4 + 3] > 60) {
        distGrid[y * w + x] = 0;
      }
    }
  }

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (distGrid[y * w + x] === 0) continue;
      let best = 99;
      for (let dy = -maxDist; dy <= maxDist; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -maxDist; dx <= maxDist; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (baseFrame[(ny * w + nx) * 4 + 3] > 60) {
            const d = Math.hypot(dx, dy);
            if (d < best) best = d;
          }
        }
      }
      distGrid[y * w + x] = best;
    }
  }

  // Paint aura layer underneath character
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const d = distGrid[idx];
      if (d > 0 && d <= maxDist) {
        // Subtle jagged flame modulation
        const flicker = Math.sin(x * 0.45 + y * 0.28) * 1.4;
        const effD = d + flicker;
        if (effD <= 2.4) {
          out[p] = 255;
          out[p + 1] = 255;
          out[p + 2] = 240;
          out[p + 3] = 235;
        } else if (effD <= 5.2) {
          out[p] = innerRgb[0];
          out[p + 1] = innerRgb[1];
          out[p + 2] = innerRgb[2];
          out[p + 3] = 205;
        } else if (effD <= 7.8) {
          out[p] = outerRgb[0];
          out[p + 1] = outerRgb[1];
          out[p + 2] = outerRgb[2];
          out[p + 3] = 135;
        }
      }
    }
  }

  // Composite character sprite on top with slight bright highlight
  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4;
    if (baseFrame[p + 3] === 0) continue;
    const alpha = baseFrame[p + 3] / 255;
    out[p] = Math.min(255, Math.round(baseFrame[p] * alpha + out[p] * (1 - alpha) + 10));
    out[p + 1] = Math.min(255, Math.round(baseFrame[p + 1] * alpha + out[p + 1] * (1 - alpha) + 10));
    out[p + 2] = Math.min(255, Math.round(baseFrame[p + 2] * alpha + out[p + 2] * (1 - alpha) + 10));
    out[p + 3] = Math.max(out[p + 3], baseFrame[p + 3]);
  }

  // Add crisp floating energy sparks
  const b = findOpaqueBounds(baseFrame, w, h);
  const sparks = [
    [b.minX - 6, b.minY + 14],
    [b.maxX + 6, b.minY + 18],
    [b.minX - 4, b.minY + 46],
    [b.maxX + 5, b.minY + 52],
    [Math.round((b.minX + b.maxX) * 0.5), b.minY - 5]
  ];
  for (const [sx, sy] of sparks) {
    drawDisc(out, w, h, sx, sy, 1.5, 255, 255, 255, 240);
    drawDisc(out, w, h, sx, sy - 2, 1.0, innerRgb[0], innerRgb[1], innerRgb[2], 220);
  }

  return out;
}

function packEightFrameSheet(frames, frameW, frameH, outName) {
  const sheetW = frameW * frames.length;
  const sheetH = frameH;
  const sheet = new Uint8ClampedArray(sheetW * sheetH * 4);

  frames.forEach((frame, frameIdx) => {
    const offsetX = frameIdx * frameW;
    for (let y = 0; y < frameH; y += 1) {
      for (let x = 0; x < frameW; x += 1) {
        const sp = (y * frameW + x) * 4;
        if (frame[sp + 3] === 0) continue;
        const dp = (y * sheetW + offsetX + x) * 4;
        sheet[dp] = frame[sp];
        sheet[dp + 1] = frame[sp + 1];
        sheet[dp + 2] = frame[sp + 2];
        sheet[dp + 3] = frame[sp + 3];
      }
    }
  });

  encodePng(sheetW, sheetH, sheet, path.join(OUT_DIR, outName));
  console.log(`Processed ${outName} (${sheetW}x${sheetH}, ${frames.length} frames)`);
}

/**
 * Derive Saya's white/indigo/violet martial qipao + azure-violet chi wraps from Rin's clean cells,
 * preserving natural peach skin tones and dark outlines.
 */
function deriveSayaCellsFromRin(rinCells) {
  return rinCells.map((cell, cellIdx) => {
    const out = new Uint8ClampedArray(cell.rgba);
    const w = cell.w;
    const h = cell.h;

    for (let i = 0; i < w * h; i += 1) {
      const p = i * 4;
      const a = out[p + 3];
      if (a === 0) continue;
      const r = out[p];
      const g = out[p + 1];
      const b = out[p + 2];

      // 1. Protect warm peach skin tones: R > G > B where G is noticeably above B
      const isWarmSkin = r > g && g > b + 14 && r - g < 85 && b < 195;

      // 2. Detect neon pink / magenta jacket, gloves & sneaker trim
      const isPinkMagenta = !isWarmSkin && r > g + 26 && r > 75 && b >= g - 12;

      if (isPinkMagenta) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum >= 145) {
          // Bright highlight -> crisp pearl-white / soft lavender qipao fabric
          out[p] = 238;
          out[p + 1] = 236;
          out[p + 2] = 252;
        } else if (lum >= 100) {
          // Midtone -> soft lilac-white / royal violet
          out[p] = 196;
          out[p + 1] = 175;
          out[p + 2] = 248;
        } else {
          // Deep shadow -> deep indigo-violet trim
          out[p] = 88;
          out[p + 1] = 52;
          out[p + 2] = 148;
        }
        continue;
      }

      // 3. Detect cyan shin/leg wraps -> glowing azure-violet chi wraps
      const isCyanWrap = b > r + 28 && g > r + 15;
      if (isCyanWrap) {
        const lum = (g + b) * 0.5;
        if (lum > 180) {
          out[p] = 185;
          out[p + 1] = 200;
          out[p + 2] = 255;
        } else {
          out[p] = 115;
          out[p + 1] = 118;
          out[p + 2] = 242;
        }
      }
    }

    // Add twin violet hair-ribbon accent pixels near top-center/back of head
    // and glowing azure-violet chi energy orb around extended palm on Frame 2
    let minX = w;
    let minY = h;
    let maxX = -1;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (out[(y * w + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
        }
      }
    }

    if (maxX > minX) {
      const ribX = Math.round(minX + (maxX - minX) * 0.34);
      const ribY = Math.round(minY + h * 0.08);
      drawThickLine(out, w, h, ribX, ribY, ribX - 10, ribY + 6, 2.2, 168, 85, 247, 240);
      drawThickLine(out, w, h, ribX, ribY + 2, ribX - 8, ribY + 12, 1.8, 192, 132, 252, 235);

      if (cellIdx === 2) {
        // Extended palm chi aura on Frame 2
        const palmX = maxX - 5;
        const palmY = Math.round(minY + h * 0.31);
        drawDisc(out, w, h, palmX, palmY, 10, 168, 85, 247, 130);
        drawDisc(out, w, h, palmX, palmY, 6, 56, 189, 248, 175);
        drawDisc(out, w, h, palmX, palmY, 3, 255, 255, 255, 220);
      }
    }

    return { w, h, rgba: out };
  });
}

function buildCharacterSheet(baseCells, outName, guardRgb, outerSuperRgb, innerSuperRgb) {
  const frameW = 128;
  const frameH = 128;
  const refHeight = baseCells[0].h || 100;
  const baseScale = 104 / refHeight;

  const f0 = renderCellToFrame(baseCells[0], frameW, frameH, baseScale);
  const f1 = renderCellToFrame(baseCells[1], frameW, frameH, baseScale);
  const f2 = renderCellToFrame(baseCells[2], frameW, frameH, baseScale);
  const f3 = renderCellToFrame(baseCells[3], frameW, frameH, baseScale);
  const f4 = buildGuardFrame(f0, frameW, frameH, guardRgb);
  const f5 = buildHurtFrame(f0, frameW, frameH);
  const f6 = buildNunchakuFrame(f2, frameW, frameH);
  const f7 = buildSuperFrame(f0, frameW, frameH, outerSuperRgb, innerSuperRgb);

  packEightFrameSheet([f0, f1, f2, f3, f4, f5, f6, f7], frameW, frameH, outName);
}

// 1. Portraits (96x96)
resizePortrait(INPUTS.gantetsuPortrait, "hero-gantetsu-portrait.png", 96, 96);
resizePortrait(INPUTS.rinPortrait, "hero-rin-portrait.png", 96, 96);
resizePortrait(INPUTS.sayaPortrait, "hero-saya-portrait.png", 96, 96);

// 2. Character 8-frame sprite sheets (1024x128)
const gantetsuCells = extractQuadrantCells(INPUTS.gantetsuSheet1);
buildCharacterSheet(
  gantetsuCells,
  "hero-gantetsu-sheet.png",
  [251, 146, 60],
  [249, 115, 22],
  [250, 204, 21]
);

const rinCells = extractQuadrantCells(INPUTS.rinSheet1);
buildCharacterSheet(
  rinCells,
  "hero-rin-sheet.png",
  [56, 189, 248],
  [236, 72, 153],
  [56, 189, 248]
);

const sayaCells = deriveSayaCellsFromRin(rinCells);
buildCharacterSheet(
  sayaCells,
  "hero-saya-sheet.png",
  [192, 132, 252],
  [168, 85, 247],
  [56, 189, 248]
);

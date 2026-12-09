import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RAW_DIR = path.join(ROOT, "assets-raw");
const OUT_DIR = path.join(ROOT, "public", "assets");
const FFMPEG = fs.existsSync("/opt/homebrew/bin/ffmpeg") ? "/opt/homebrew/bin/ffmpeg" : "ffmpeg";
const FFPROBE = fs.existsSync("/opt/homebrew/bin/ffprobe") ? "/opt/homebrew/bin/ffprobe" : "ffprobe";

fs.mkdirSync(OUT_DIR, { recursive: true });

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
  ]).toString().trim();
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
    { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), maxBuffer: 64 * 1024 * 1024 }
  );
}

function resizeSimple(srcName, outName, targetW, targetH, flags = "lanczos") {
  const srcPath = path.join(RAW_DIR, srcName);
  const outPath = path.join(OUT_DIR, outName);
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-y",
    "-i",
    srcPath,
    "-vf",
    `scale=${targetW}:${targetH}:flags=${flags}`,
    outPath
  ]);
  console.log(`Processed ${outName} (${targetW}x${targetH})`);
}

/**
 * Crop top empty sky strip from bg-shops and scale cleanly so bg-sky's
 * moon and skyline appear naturally above the rooftops with zero wall artifacts.
 */
function processShopLayer(srcName, outName, targetW, targetH) {
  const srcPath = path.join(RAW_DIR, srcName);
  const outPath = path.join(OUT_DIR, outName);
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-y",
    "-i",
    srcPath,
    "-vf",
    `crop=iw:ih*0.85:0:ih*0.15,scale=${targetW}:${targetH}:flags=lanczos`,
    outPath
  ]);
  console.log(`Processed ${outName} (${targetW}x${targetH})`);
}

function extractQuadrantCells(srcName) {
  const { width, height, data } = decodeRgba(path.join(RAW_DIR, srcName));
  const halfW = Math.floor(width / 2);
  const halfH = Math.floor(height / 2);
  const inset = 4;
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
      cells.push(cleanCellChroma(cw, ch, buf));
    }
  }
  return cells;
}

function cleanCellChroma(w, h, buf) {
  // Sample exterior corners for backdrop RGB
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

  const isBgColor = (r, g, b) => {
    const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
    if (dist <= 95) return true;
    // Strong magenta dominance from JPEG compression near #FF00FF
    return r > 135 && b > 135 && g < Math.min(r, b) - 55;
  };

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx / w) | 0;
    const p = idx * 4;
    if (!isBgColor(buf[p], buf[p + 1], buf[p + 2])) continue;

    buf[p + 3] = 0;

    if (x > 0) pushBorder(idx - 1);
    if (x + 1 < w) pushBorder(idx + 1);
    if (y > 0) pushBorder(idx - w);
    if (y + 1 < h) pushBorder(idx + w);
  }

  // Also clear any enclosed bright/compressed magenta pockets (e.g. inside aura loops or chains)
  for (let idx = 0; idx < w * h; idx += 1) {
    const p = idx * 4;
    if (buf[p + 3] === 0) continue;
    const r = buf[p];
    const g = buf[p + 1];
    const b = buf[p + 2];
    if (r > 155 && b > 140 && g < Math.min(r, b) - 45) {
      buf[p + 3] = 0;
    }
  }

  // 1px fringe cleanup on pixels adjacent to transparent pixels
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
      if (r > g + 28 && b > g + 28) {
        if (r + b > 220 && g < 120) {
          fringeClear.push(p);
        } else {
          // Desaturate magenta spill on dark outlines
          buf[p] = Math.min(r, g + 10);
          buf[p + 2] = Math.min(b, g + 10);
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

function buildSpriteSheet(cells, frameW, frameH, outName, mode = "character") {
  const sheetW = frameW * cells.length;
  const sheetH = frameH;
  const sheet = new Uint8ClampedArray(sheetW * sheetH * 4);

  // Use frame 0 (idle stance) height as reference scale for consistent character proportions
  const refHeight = cells[0].h || 100;
  const baseScale = mode === "character" ? 104 / refHeight : 52 / Math.max(cells[0].w, cells[0].h);

  cells.forEach((cell, frameIdx) => {
    let scale = mode === "character" ? baseScale : 52 / Math.max(cell.w, cell.h);
    if (cell.w * scale > frameW - 6) {
      scale = (frameW - 6) / cell.w;
    }
    if (cell.h * scale > frameH - 8) {
      scale = (frameH - 8) / cell.h;
    }

    const dstW = Math.max(1, Math.round(cell.w * scale));
    const dstH = Math.max(1, Math.round(cell.h * scale));
    const scaled = scaleNearest(cell, dstW, dstH);

    const frameOffsetX = frameIdx * frameW;
    const pasteX = frameOffsetX + Math.floor((frameW - dstW) / 2);
    const baselineY = mode === "character" ? frameH - 6 : frameH - 6;
    const pasteY = mode === "character"
      ? baselineY - dstH
      : Math.floor((frameH - dstH) / 2);

    for (let y = 0; y < dstH; y += 1) {
      const ty = pasteY + y;
      if (ty < 0 || ty >= sheetH) continue;
      for (let x = 0; x < dstW; x += 1) {
        const tx = pasteX + x;
        if (tx < frameOffsetX || tx >= frameOffsetX + frameW) continue;
        const sp = (y * dstW + x) * 4;
        if (scaled[sp + 3] === 0) continue;
        const dp = (ty * sheetW + tx) * 4;
        sheet[dp] = scaled[sp];
        sheet[dp + 1] = scaled[sp + 1];
        sheet[dp + 2] = scaled[sp + 2];
        sheet[dp + 3] = scaled[sp + 3];
      }
    }
  });

  encodePng(sheetW, sheetH, sheet, path.join(OUT_DIR, outName));
  console.log(`Processed ${outName} (${sheetW}x${sheetH}, ${cells.length} frames)`);
}

// 1. Background layers & portrait
resizeSimple("bg-sky.jpg", "bg-sky.png", 960, 280);
processShopLayer("bg-shops.jpg", "bg-shops.png", 960, 265);
resizeSimple("bg-road.jpg", "bg-road.png", 960, 240);
resizeSimple("hero-portrait.jpg", "hero-portrait.png", 96, 96);

// 2. Character, Boss & Item/Prop sprite sheets
const heroCells = [...extractQuadrantCells("hero-sheet-1.jpg"), ...extractQuadrantCells("hero-sheet-2.jpg")];
buildSpriteSheet(heroCells, 128, 128, "hero-sheet.png", "character");

const thugCells = extractQuadrantCells("thug-sheet.jpg");
buildSpriteSheet(thugCells, 128, 128, "thug-sheet.png", "character");

const bossCells = extractQuadrantCells("boss-sheet.jpg");
buildSpriteSheet(bossCells, 128, 128, "boss-sheet.png", "character");

const itemCells = extractQuadrantCells("items-props.jpg");
buildSpriteSheet(itemCells, 64, 64, "items-props.png", "item");

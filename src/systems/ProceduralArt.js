/**
 * Runtime-generated hi-bit pixel art (no external asset files needed):
 * - "mech"        4-frame 128x128 spritesheet for the final-stage robot boss
 * - "item-icons"  48x48 icon frames for the extended pickup items
 * - "hazard-stripe" tiling red/black warning stripes for boss intro letterbox
 *
 * Everything is drawn on a coarse logical grid then upscaled with nearest-neighbour
 * so it matches the chunky pixel look of the PNG sheets.
 */

export const ITEM_ICON_FRAMES = {
  staminaDrink: 0,
  shield: 1,
  speedShoes: 2,
  firecracker: 3,
  coinBag: 4,
  energyDrink: 5
};

function makePixelPainter(ctx, unit) {
  const fill = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x * unit), Math.round(y * unit), Math.round(w * unit), Math.round(h * unit));
  };
  // Outlined, shaded block: outline -> base -> top highlight -> bottom shadow
  const box = (x, y, w, h, base, light, dark, outline = "#0b0f1a") => {
    fill(x - 1, y - 1, w + 2, h + 2, outline);
    fill(x, y, w, h, base);
    if (light) fill(x, y, w, 1, light);
    if (dark) fill(x, y + h - 1, w, 1, dark);
  };
  return { fill, box };
}

function addGridFrames(texture, count, frameW, frameH) {
  for (let i = 0; i < count; i += 1) {
    texture.add(i, 0, i * frameW, 0, frameW, frameH);
  }
}

const MECH = {
  steelDark: "#1e293b",
  steel: "#475569",
  steelLight: "#94a3b8",
  steelShade: "#334155",
  crimson: "#be123c",
  crimsonLight: "#fb7185",
  crimsonDark: "#881337",
  gold: "#facc15",
  goldDark: "#a16207",
  cyan: "#22d3ee",
  eye: "#ef4444",
  flame: "#fb923c"
};

function drawMechFrame(p, ox, frame) {
  const walk = frame === 1;
  const attack = frame === 2;
  const hurt = frame === 3;
  const backLegShift = walk ? -2 : 0;
  const frontLegShift = walk ? 2 : 0;
  const bob = walk ? 1 : 0;
  const X = (v) => ox + v;

  // Back arm (darker, behind torso)
  p.box(X(11), 25 + bob, 6, 14, MECH.steelShade, MECH.steel, MECH.steelDark);
  p.box(X(10), 38 + bob, 8, 4, MECH.steelDark, MECH.steelShade, null);

  // Back leg
  p.box(X(20 + backLegShift), 41, 8, 9, MECH.steelShade, MECH.steel, MECH.steelDark);
  p.box(X(19 + backLegShift), 50, 9, 8, MECH.steelDark, MECH.steelShade, null);
  p.box(X(16 + backLegShift), 58, 14, 3, MECH.steelShade, MECH.steelLight, MECH.steelDark);

  // Back missile pod
  p.box(X(8), 11 + bob, 11, 11, MECH.crimsonDark, MECH.crimson, MECH.steelDark);
  for (let r = 0; r < 2; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      p.fill(X(10 + c * 4), 13 + bob + r * 4, 2, 2, attack ? MECH.flame : "#0b0f1a");
    }
  }

  // Pelvis
  p.box(X(21), 37 + bob, 22, 5, MECH.steelDark, MECH.steel, null);

  // Torso
  p.box(X(16), 18 + bob, 30, 20, MECH.steel, MECH.steelLight, MECH.steelShade);
  // Chest armour plates
  p.box(X(19), 21 + bob, 11, 12, MECH.crimson, MECH.crimsonLight, MECH.crimsonDark);
  p.box(X(32), 21 + bob, 11, 12, MECH.crimson, MECH.crimsonLight, MECH.crimsonDark);
  // Reactor core
  const coreColor = hurt ? "#64748b" : attack ? "#fef08a" : MECH.gold;
  p.fill(X(28), 25 + bob, 6, 6, "#0b0f1a");
  p.fill(X(29), 26 + bob, 4, 4, coreColor);
  p.fill(X(30), 27 + bob, 2, 2, hurt ? "#94a3b8" : "#ffffff");
  // Vents
  for (let i = 0; i < 3; i += 1) {
    p.fill(X(19 + i * 3), 35 + bob, 2, 1, MECH.steelDark);
  }

  // Front leg
  p.box(X(35 + frontLegShift), 41, 8, 9, MECH.steel, MECH.steelLight, MECH.steelShade);
  p.fill(X(36 + frontLegShift), 44, 6, 2, MECH.crimson);
  p.box(X(34 + frontLegShift), 50, 9, 8, MECH.steelShade, MECH.steel, MECH.steelDark);
  p.box(X(32 + frontLegShift), 58, 16, 3, MECH.steel, MECH.steelLight, MECH.steelDark);

  // Head
  p.box(X(27), 10 + bob, 11, 8, MECH.steelShade, MECH.steelLight, MECH.steelDark);
  p.fill(X(31), 13 + bob, 7, 2, hurt ? "#7f1d1d" : MECH.eye);
  if (!hurt) p.fill(X(36), 13 + bob, 2, 2, "#fecaca");
  // Antenna / horn
  p.fill(X(29), 6 + bob, 2, 4, MECH.crimson);
  p.fill(X(29), 5 + bob, 2, 1, MECH.crimsonLight);

  // Front missile pod
  p.box(X(40), 10 + bob, 13, 12, MECH.crimson, MECH.crimsonLight, MECH.crimsonDark);
  for (let r = 0; r < 2; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      p.fill(X(42 + c * 4), 12 + bob + r * 5, 2, 3, attack ? MECH.flame : "#0b0f1a");
    }
  }

  // Front arm: hangs down normally, cannon levelled forward when attacking
  if (attack) {
    p.box(X(44), 23 + bob, 7, 8, MECH.steel, MECH.steelLight, MECH.steelShade);
    p.box(X(48), 25 + bob, 13, 6, MECH.steelShade, MECH.steelLight, MECH.steelDark);
    p.fill(X(58), 26 + bob, 3, 4, "#fef08a");
    p.fill(X(61), 27 + bob, 2, 2, MECH.flame);
  } else {
    p.box(X(44), 23 + bob, 7, 9, MECH.steel, MECH.steelLight, MECH.steelShade);
    p.box(X(45), 32 + bob, 8, 11, MECH.steelShade, MECH.steel, MECH.steelDark);
    p.fill(X(46), 42 + bob, 6, 2, hurt ? "#475569" : MECH.cyan);
  }

  if (hurt) {
    // Damage sparks & scorch marks
    p.fill(X(22), 24, 3, 2, "#0b0f1a");
    p.fill(X(37), 29, 2, 3, "#0b0f1a");
    p.fill(X(24), 19, 1, 1, "#fef08a");
    p.fill(X(40), 33, 1, 1, MECH.flame);
    p.fill(X(14), 30, 1, 1, "#fef08a");
  }
}

export function ensureMechTexture(scene) {
  if (scene.textures.exists("mech")) return;
  const frameSize = 128;
  const unit = 2; // 64x64 logical grid per frame
  const canvasTex = scene.textures.createCanvas("mech", frameSize * 4, frameSize);
  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  const p = makePixelPainter(ctx, unit);
  for (let f = 0; f < 4; f += 1) {
    drawMechFrame(p, f * 64, f);
  }
  canvasTex.refresh();
  addGridFrames(canvasTex, 4, frameSize, frameSize);
}

function drawItemIcon(p, ox, kind) {
  const X = (v) => ox + v;
  switch (kind) {
    case "staminaDrink": {
      p.box(X(9), 3, 6, 3, "#e2e8f0", "#ffffff", "#94a3b8");
      p.box(X(7), 6, 10, 15, "#2563eb", "#60a5fa", "#1e3a8a");
      p.fill(X(8), 10, 8, 6, "#f8fafc");
      // lightning bolt
      p.fill(X(12), 10, 2, 2, "#f59e0b");
      p.fill(X(11), 12, 2, 2, "#f59e0b");
      p.fill(X(10), 14, 3, 1, "#f59e0b");
      break;
    }
    case "shield": {
      p.box(X(6), 4, 12, 15, "#eab308", "#fde047", "#a16207");
      p.fill(X(8), 19, 8, 2, "#a16207");
      p.fill(X(10), 21, 4, 1, "#a16207");
      p.fill(X(9), 7, 6, 8, "#b91c1c");
      p.fill(X(11), 8, 2, 6, "#fde047");
      p.fill(X(10), 10, 4, 2, "#fde047");
      break;
    }
    case "speedShoes": {
      p.box(X(4), 11, 12, 7, "#dc2626", "#f87171", "#7f1d1d");
      p.box(X(12), 14, 8, 4, "#dc2626", "#f87171", "#7f1d1d");
      p.fill(X(3), 18, 18, 2, "#f8fafc");
      p.fill(X(6), 13, 6, 1, "#f8fafc");
      // flames trailing
      p.fill(X(0), 12, 3, 2, "#fb923c");
      p.fill(X(1), 15, 2, 2, "#facc15");
      p.fill(X(0), 9, 2, 2, "#facc15");
      break;
    }
    case "firecracker": {
      for (let i = 0; i < 4; i += 1) {
        const cx = 4 + i * 4;
        const cy = 8 + (i % 2) * 3;
        p.box(X(cx), cy, 3, 8, "#dc2626", "#f87171", "#7f1d1d");
        p.fill(X(cx), cy + 3, 3, 1, "#facc15");
      }
      p.fill(X(19), 4, 1, 4, "#a16207");
      p.fill(X(20), 2, 2, 2, "#fde047");
      p.fill(X(21), 1, 1, 1, "#fb923c");
      break;
    }
    case "coinBag": {
      p.box(X(5), 9, 14, 12, "#ca8a04", "#fde047", "#854d0e");
      p.box(X(8), 5, 8, 4, "#a16207", "#facc15", null);
      p.fill(X(7), 8, 10, 1, "#7c2d12");
      p.fill(X(11), 11, 2, 8, "#fef9c3");
      p.fill(X(9), 12, 6, 2, "#fef9c3");
      p.fill(X(9), 16, 6, 2, "#fef9c3");
      break;
    }
    case "energyDrink":
    default: {
      p.box(X(7), 4, 10, 17, "#0891b2", "#67e8f9", "#164e63");
      p.fill(X(7), 4, 10, 2, "#cbd5e1");
      p.fill(X(9), 9, 6, 7, "#ecfeff");
      p.fill(X(11), 10, 2, 5, "#0e7490");
      p.fill(X(10), 12, 4, 1, "#0e7490");
      break;
    }
  }
}

export function ensureItemIconTexture(scene) {
  if (scene.textures.exists("item-icons")) return;
  const frameSize = 48;
  const order = Object.keys(ITEM_ICON_FRAMES).sort(
    (a, b) => ITEM_ICON_FRAMES[a] - ITEM_ICON_FRAMES[b]
  );
  const canvasTex = scene.textures.createCanvas("item-icons", frameSize * order.length, frameSize);
  const ctx = canvasTex.getContext();
  ctx.imageSmoothingEnabled = false;
  const p = makePixelPainter(ctx, 2); // 24x24 logical grid
  order.forEach((kind, idx) => drawItemIcon(p, idx * 24, kind));
  canvasTex.refresh();
  addGridFrames(canvasTex, order.length, frameSize, frameSize);
}

export function ensureHazardStripeTexture(scene) {
  if (scene.textures.exists("hazard-stripe")) return;
  const w = 48;
  const h = 24;
  const canvasTex = scene.textures.createCanvas("hazard-stripe", w, h);
  const ctx = canvasTex.getContext();
  ctx.fillStyle = "#0b0f1a";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#dc2626";
  for (let x = -h; x < w + h; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.lineTo(x + 12, h);
    ctx.lineTo(x + 12 + h, 0);
    ctx.lineTo(x + h, 0);
    ctx.closePath();
    ctx.fill();
  }
  canvasTex.refresh();
}

export function ensureProceduralArt(scene) {
  ensureMechTexture(scene);
  ensureItemIconTexture(scene);
  ensureHazardStripeTexture(scene);
}

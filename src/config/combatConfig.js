export const GAME_WIDTH = 960;
export const GAME_HEIGHT = 540;
export const WORLD_WIDTH = 3400;

export const ARENA = {
  left: 70,
  right: 3330,
  top: 315,
  bottom: 475
};

export const PLAYER_CONFIG = {
  maxHealth: 100,
  maxGuard: 100,
  guardRegenDelayMs: 1200,
  guardRegenPerSec: 35,
  guardBreakDurationMs: 1000,
  justGuardWindowMs: 120,
  guardDamageMultiplier: 0.2,
  moveSpeedX: 230,
  moveSpeedY: 155,
  dashSpeedX: 360,
  dashDurationMs: 320,
  dashDoubleTapWindowMs: 240,
  inputBufferMs: 150,
  maxMeter: 200,
  wakeupIframeMs: 700,
  meterOnGuard: 4,
  meterOnJustGuard: 18,
  meterOnDamaged: 7,
  meterOnKill: 10,

  // Stamina (體力): every attack / dash / dodge spends it; running dry = EXHAUSTED.
  maxStamina: 100,
  staminaRegenDelayMs: 520,
  staminaRegenPerSec: 30,
  staminaIdleRegenMult: 1.7,
  staminaGuardRegenMult: 0.45,
  staminaCostByType: {
    light: 6,
    medium: 9,
    heavy: 11,
    finisher: 10,
    nunchaku: 7,
    nunchakuFinisher: 10
  },
  dashStaminaCost: 10,
  exhaustedDurationMs: 1100,
  exhaustedMoveMult: 0.4,
  exhaustedRecoverTo: 40,

  // Dodge roll (閃避): i-frames, perfect dodge triggers slow-motion counter window.
  dodgeStaminaCost: 22,
  dodgeDurationMs: 380,
  dodgeIframeMs: 280,
  dodgeSpeedX: 400,
  dodgeSpeedY: 250,
  perfectDodgeWindowMs: 190,
  perfectDodgeSlowMs: 900,
  perfectDodgeSlowScale: 0.3,
  meterOnPerfectDodge: 20,
  meterOnRushRepel: 14,
  meterOnRushReversal: 26
};

export const MOVES = {
  punch1: {
    id: "punch1",
    label: "輕拳 1",
    startupMs: 65,
    activeMs: 70,
    recoveryMs: 140,
    damage: 8,
    rangeX: 68,
    rangeY: 26,
    hitstunMs: 180,
    knockbackVx: 60,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 35,
    shake: { intensity: 2, duration: 70 },
    meterGain: 6,
    trailColor: 0xbae6fd,
    sfxType: "light",
    next: { punch: "punch2", kick: "kick" }
  },
  punch2: {
    id: "punch2",
    label: "輕拳 2",
    startupMs: 65,
    activeMs: 70,
    recoveryMs: 150,
    damage: 9,
    rangeX: 72,
    rangeY: 26,
    hitstunMs: 200,
    knockbackVx: 70,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 35,
    shake: { intensity: 2, duration: 70 },
    meterGain: 6,
    trailColor: 0xbae6fd,
    sfxType: "light",
    next: { punch: "punch3", kick: "sweep" }
  },
  punch3: {
    id: "punch3",
    label: "上勾拳",
    startupMs: 80,
    activeMs: 80,
    recoveryMs: 180,
    damage: 12,
    rangeX: 76,
    rangeY: 28,
    hitstunMs: 280,
    knockbackVx: 110,
    launchVz: 95,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 55,
    shake: { intensity: 4, duration: 110 },
    meterGain: 8,
    trailColor: 0x7dd3fc,
    sfxType: "medium",
    next: { punch: "punch4", kick: "spinKick" }
  },
  punch4: {
    id: "punch4",
    label: "爆裂直拳",
    startupMs: 110,
    activeMs: 90,
    recoveryMs: 260,
    damage: 18,
    rangeX: 88,
    rangeY: 30,
    hitstunMs: 400,
    knockbackVx: 310,
    launchVz: 220,
    knockdown: true,
    bowlingDamage: 10,
    hitstopMs: 90,
    shake: { intensity: 7, duration: 170 },
    meterGain: 14,
    trailColor: 0xf97316,
    sfxType: "finisher",
    next: null
  },
  kick: {
    id: "kick",
    label: "前踹",
    startupMs: 115,
    activeMs: 95,
    recoveryMs: 230,
    damage: 14,
    rangeX: 92,
    rangeY: 28,
    hitstunMs: 280,
    knockbackVx: 230,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 55,
    shake: { intensity: 4, duration: 110 },
    meterGain: 10,
    trailColor: 0xfb923c,
    sfxType: "medium",
    next: null
  },
  sweep: {
    id: "sweep",
    label: "掃堂腿",
    startupMs: 100,
    activeMs: 90,
    recoveryMs: 240,
    damage: 15,
    rangeX: 86,
    rangeY: 30,
    hitstunMs: 350,
    knockbackVx: 95,
    launchVz: 145,
    knockdown: true,
    bowlingDamage: 0,
    hitstopMs: 65,
    shake: { intensity: 5, duration: 130 },
    meterGain: 10,
    trailColor: 0xfb923c,
    sfxType: "heavy",
    next: null
  },
  spinKick: {
    id: "spinKick",
    label: "迴旋重踢",
    startupMs: 120,
    activeMs: 100,
    recoveryMs: 280,
    damage: 22,
    rangeX: 98,
    rangeY: 34,
    hitstunMs: 450,
    knockbackVx: 350,
    launchVz: 250,
    knockdown: true,
    bowlingDamage: 10,
    hitstopMs: 95,
    shake: { intensity: 8, duration: 190 },
    meterGain: 14,
    trailColor: 0xef4444,
    sfxType: "finisher",
    next: null
  },
  dashPunch: {
    id: "dashPunch",
    label: "衝刺肘擊",
    startupMs: 85,
    activeMs: 120,
    recoveryMs: 220,
    damage: 15,
    rangeX: 95,
    rangeY: 28,
    hitstunMs: 300,
    knockbackVx: 210,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    lungeVx: 180,
    hitstopMs: 60,
    shake: { intensity: 5, duration: 120 },
    meterGain: 10,
    trailColor: 0x38bdf8,
    sfxType: "heavy",
    next: null
  },
  dashKick: {
    id: "dashKick",
    label: "衝刺飛踢",
    startupMs: 110,
    activeMs: 150,
    recoveryMs: 260,
    damage: 19,
    rangeX: 105,
    rangeY: 28,
    hitstunMs: 380,
    knockbackVx: 300,
    launchVz: 200,
    knockdown: true,
    bowlingDamage: 0,
    lungeVx: 230,
    hitstopMs: 80,
    shake: { intensity: 6, duration: 150 },
    meterGain: 12,
    trailColor: 0xf97316,
    sfxType: "heavy",
    next: null
  },
  nunchaku1: {
    id: "nunchaku1",
    label: "雙節棍・迅打",
    startupMs: 55,
    activeMs: 90,
    recoveryMs: 130,
    damage: 12,
    rangeX: 102,
    rangeY: 34,
    hitstunMs: 190,
    knockbackVx: 75,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 40,
    shake: { intensity: 3, duration: 80 },
    meterGain: 8,
    trailColor: 0xfbbf24,
    sfxType: "nunchaku",
    next: { punch: "nunchaku2", kick: "kick" }
  },
  nunchaku2: {
    id: "nunchaku2",
    label: "雙節棍・連旋",
    startupMs: 60,
    activeMs: 100,
    recoveryMs: 150,
    damage: 14,
    rangeX: 108,
    rangeY: 34,
    hitstunMs: 220,
    knockbackVx: 95,
    launchVz: 0,
    knockdown: false,
    bowlingDamage: 0,
    hitstopMs: 45,
    shake: { intensity: 4, duration: 95 },
    meterGain: 8,
    trailColor: 0xf97316,
    sfxType: "nunchaku",
    next: { punch: "nunchaku3", kick: "spinKick" }
  },
  nunchaku3: {
    id: "nunchaku3",
    label: "雙節棍・龍捲破",
    startupMs: 85,
    activeMs: 120,
    recoveryMs: 220,
    damage: 22,
    rangeX: 114,
    rangeY: 36,
    hitstunMs: 420,
    knockbackVx: 330,
    launchVz: 230,
    knockdown: true,
    bowlingDamage: 10,
    hitstopMs: 85,
    shake: { intensity: 6, duration: 150 },
    meterGain: 14,
    trailColor: 0xef4444,
    sfxType: "nunchakuFinisher",
    next: null
  }
};

export const SKILL_CONFIG = {
  ex: {
    name: "烈風旋風破",
    nunchakuName: "雙龍旋風擊",
    cost: 100,
    iframeMs: 300,
    durationMs: 560,
    tickIntervalMs: 120,
    ticks: 4,
    damagePerTick: 12,
    rangeX: 105,
    nunchakuRangeX: 130,
    rangeY: 46,
    nunchakuRangeY: 54
  },
  super: {
    name: "霸王街頭奧義・極限亂舞",
    nunchakuName: "雙龍火舞・極限亂舞",
    cost: 200,
    flashMs: 350,
    flurryMs: 1150,
    totalMs: 1500,
    flurryHits: 9,
    damagePerHit: 10,
    finisherDamage: 40,
    rangeX: 280,
    rangeY: 64
  }
};

export const ITEM_CONFIG = {
  dropLifeMs: 15000,
  blinkLastMs: 3000,
  // Drop director pacing: fewer but better-timed drops
  pityKills: 6,
  gruntDropChance: 0.2,
  propDropChance: 0.7,
  minDropIntervalMs: 6500,
  lowHpThreshold: 0.45,
  criticalHpThreshold: 0.3,
  lowHpHealWeight: 0.75,
  healthyHealWeight: 0.12,
  zoneClearHealBelow: 0.55,
  zoneClearBonusChance: 0.35,
  fullHpExpireBonus: 500,
  nunchaku: {
    durationMs: 30000,
    warnLastMs: 5000,
    attackMultiplier: 1.5,
    superAttackMultiplier: 1.25,
    reachBonusPx: 24,
    speedBonusRatio: 0.15
  },
  baozi: {
    healAmount: 35
  }
};

export const ENEMY_CONFIG = {
  maxAttackTokens: 2,
  gruntsBeforeBoss: 6,
  maxActiveGrunts: 3,
  thug: {
    type: "thug",
    label: "夜市小混混",
    hp: 45,
    speedX: 95,
    speedY: 65,
    attackRangeX: 62,
    attackRangeY: 24,
    damage: 8,
    guardCost: 15,
    telegraphMs: 420,
    cooldownMs: 1200,
    score: 150,
    scale: 0.9,
    tint: 0xffffff
  },
  kicker: {
    type: "kicker",
    label: "疾風踢手",
    hp: 50,
    speedX: 125,
    speedY: 78,
    attackRangeX: 78,
    attackRangeY: 24,
    damage: 12,
    guardCost: 22,
    telegraphMs: 460,
    cooldownMs: 1450,
    score: 220,
    scale: 0.88,
    tint: 0x7dd3fc,
    rush: {
      label: "⚠ 飛身衝撞!",
      chance: 0.5,
      minDist: 120,
      maxDist: 320,
      speed: 470,
      telegraphMs: 560,
      damage: 11,
      guardCost: 24
    }
  },
  bruiser: {
    type: "bruiser",
    label: "鐵管流氓",
    hp: 65,
    speedX: 88,
    speedY: 60,
    attackRangeX: 90,
    attackRangeY: 26,
    damage: 14,
    guardCost: 25,
    telegraphMs: 480,
    cooldownMs: 1450,
    score: 280,
    scale: 0.94,
    tint: 0xfdba74,
    dropChance: 0.4,
    preferWeaponDrop: true,
    rush: {
      label: "⚠ 鐵管突刺!",
      chance: 0.3,
      minDist: 110,
      maxDist: 260,
      speed: 400,
      telegraphMs: 600,
      damage: 13,
      guardCost: 26
    }
  },
  heavy: {
    type: "heavy",
    label: "街頭壯漢",
    hp: 110,
    speedX: 72,
    speedY: 48,
    attackRangeX: 84,
    attackRangeY: 30,
    damage: 20,
    guardCost: 40,
    telegraphMs: 680,
    cooldownMs: 1850,
    score: 450,
    scale: 1.12,
    tint: 0xc084fc,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    isElite: true,
    unblockableAttack: true,
    superArmorOnTelegraph: true,
    dropChance: 0.45,
    rush: {
      label: "⚠ 蠻牛衝撞!",
      chance: 0.55,
      minDist: 130,
      maxDist: 380,
      speed: 420,
      telegraphMs: 700,
      damage: 18,
      guardCost: 38
    }
  },
  boss: {
    type: "boss",
    name: "夜王・赤虎",
    hp: 420,
    speedX: 85,
    speedY: 55,
    attackRangeX: 112,
    attackRangeY: 36,
    lightDamage: 12,
    heavyDamage: 22,
    slamDamage: 26,
    slamRangeX: 165,
    slamRangeY: 56,
    slamTelegraphMs: 820,
    lightGuardCost: 25,
    heavyGuardCost: 45,
    lightTelegraphMs: 480,
    heavyTelegraphMs: 780,
    cooldownMs: 1500,
    score: 2000,
    scale: 1.28,
    tint: 0xffffff
  }
};

export const STAGE_ZONES = [
  {
    id: 1,
    title: "ZONE 1 // 夜市入口",
    lockMinX: 0,
    lockMaxX: 960,
    triggerX: 160,
    maxConcurrent: 3,
    waves: [
      ["thug", "thug"],
      ["thug", "kicker"]
    ]
  },
  {
    id: 2,
    title: "ZONE 2 // 塗鴉巷口",
    lockMinX: 900,
    lockMaxX: 1860,
    triggerX: 1120,
    maxConcurrent: 3,
    waves: [
      ["thug", "bruiser", "kicker"],
      ["bruiser", "kicker", "thug"]
    ]
  },
  {
    id: 3,
    title: "ZONE 3 // 高架橋下",
    lockMinX: 1800,
    lockMaxX: 2760,
    triggerX: 2020,
    maxConcurrent: 3,
    waves: [
      ["heavy", "thug", "kicker"],
      ["heavy", "bruiser"]
    ]
  },
  {
    id: 4,
    title: "ZONE 4 // 霓虹倉庫決戰",
    lockMinX: 2440,
    lockMaxX: 3400,
    triggerX: 2680,
    maxConcurrent: 3,
    isBossZone: true,
    waves: [["boss"]]
  }
];

export const STAGE_PROPS = [
  { x: 420, y: 395, type: "crate", guaranteedItem: "nunchaku" },
  { x: 1260, y: 365, type: "barrel" },
  { x: 1620, y: 430, type: "crate" },
  { x: 2220, y: 370, type: "crate", guaranteedItem: "baozi" },
  { x: 2540, y: 435, type: "barrel" },
  { x: 2980, y: 360, type: "crate" }
];

export const STAGE_GRADE_THRESHOLDS = [
  { min: 88, grade: "S", color: "#facc15" },
  { min: 74, grade: "A", color: "#fb7185" },
  { min: 58, grade: "B", color: "#38bdf8" },
  { min: 42, grade: "C", color: "#34d399" },
  { min: 0, grade: "D", color: "#cbd5e1" }
];

export function calculateStageGrade({
  remainingHp = 0,
  maxHp = 100,
  maxCombo = 0,
  clearTimeMs = 0,
  parTimeMs = 720000,
  justGuardCount = 0,
  score = 0
} = {}) {
  const safeHpRatio = Math.max(0, Math.min(1, maxHp > 0 ? remainingHp / maxHp : 0));
  const hpScore = Math.round(safeHpRatio * 30);
  const comboScore = Math.min(25, Math.round(maxCombo * 1.4));
  const safeParMs = Math.max(60000, parTimeMs || 720000);
  const timeScore =
    clearTimeMs <= safeParMs
      ? 25
      : Math.max(5, Math.round(25 - ((clearTimeMs - safeParMs) / 10000) * 3));
  const techScore = Math.min(20, justGuardCount * 5 + Math.floor(score / 800));

  const totalPoints = hpScore + comboScore + timeScore + techScore;
  const matched =
    STAGE_GRADE_THRESHOLDS.find((tier) => totalPoints >= tier.min) ||
    STAGE_GRADE_THRESHOLDS[STAGE_GRADE_THRESHOLDS.length - 1];

  return {
    totalPoints,
    grade: matched.grade,
    color: matched.color,
    breakdown: {
      hpScore,
      comboScore,
      timeScore,
      techScore
    }
  };
}

export const COMBO_RANKS = [
  { min: 18, rank: "S", color: "#facc15" },
  { min: 12, rank: "A", color: "#fb7185" },
  { min: 8, rank: "B", color: "#38bdf8" },
  { min: 4, rank: "C", color: "#34d399" },
  { min: 1, rank: "D", color: "#cbd5e1" }
];

export const COUNTER_MULTIPLIER = 1.25;

export function getComboDamageMultiplier(comboCount) {
  if (comboCount >= 11) return 1.1;
  if (comboCount >= 6) return 1.05;
  return 1.0;
}

export function getComboRank(comboCount) {
  for (const tier of COMBO_RANKS) {
    if (comboCount >= tier.min) return tier;
  }
  return { min: 0, rank: "-", color: "#94a3b8" };
}

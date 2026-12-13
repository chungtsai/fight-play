import { ARENA, STAGE_GRADE_THRESHOLDS } from "./combatConfig.js";

const PROGRESS_STORAGE_KEY = "streetBrawler.progress.v2";
const GRADE_ORDER = { S: 5, A: 4, B: 3, C: 2, D: 1 };

export function assetUrl(relPath) {
  const base =
    (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL) || "./";
  return `${base.replace(/\/?$/, "/")}${relPath.replace(/^\/+/, "")}`;
}

export const DIFFICULTY_PRESETS = {
  easy: {
    key: "easy",
    label: "輕鬆街機",
    desc: "高血量・5條命・約10-12分/關",
    enemyHpMult: 0.78,
    enemyDmgMult: 0.72,
    enemySpeedMult: 0.94,
    playerMaxHp: 130,
    lives: 5,
    parTimeMs: 720000,
    condensed: false
  },
  normal: {
    key: "normal",
    label: "標準突圍",
    desc: "推薦難度・每關約12分鐘・3條命",
    enemyHpMult: 1.0,
    enemyDmgMult: 1.0,
    enemySpeedMult: 1.0,
    playerMaxHp: 100,
    lives: 3,
    parTimeMs: 720000,
    condensed: false
  },
  hard: {
    key: "hard",
    label: "修羅硬核",
    desc: "敵人高攻高血・2條命・極限挑戰",
    enemyHpMult: 1.25,
    enemyDmgMult: 1.28,
    enemySpeedMult: 1.08,
    playerMaxHp: 100,
    lives: 2,
    parTimeMs: 780000,
    condensed: false
  },
  fast: {
    key: "fast",
    label: "快速體驗",
    desc: "精簡波次・每關約3分鐘・直闖五魔王",
    enemyHpMult: 0.92,
    enemyDmgMult: 0.95,
    enemySpeedMult: 1.0,
    playerMaxHp: 110,
    lives: 3,
    parTimeMs: 210000,
    condensed: true
  }
};

export const EXTENDED_ITEMS = {
  nunchaku: { type: "nunchaku", label: "雙節棍", durationMs: 30000 },
  smallBaozi: { type: "smallBaozi", label: "小籠包", healAmount: 20 },
  baozi: { type: "baozi", label: "大肉包", healAmount: 35 },
  bento: { type: "bento", label: "夜市雞腿便當", healAmount: 60 },
  energyDrink: { type: "energyDrink", label: "機能能量飲", meterAmount: 50 },
  staminaDrink: {
    type: "staminaDrink",
    label: "運動飲料",
    durationMs: 12000,
    desc: "體力全滿＋12秒體力無限"
  },
  shield: { type: "shield", label: "金鐘罩護符", hits: 2, durationMs: 25000, desc: "抵擋 2 次傷害" },
  speedShoes: {
    type: "speedShoes",
    label: "風火輪球鞋",
    durationMs: 15000,
    moveMult: 1.3,
    dodgeCostMult: 0.5,
    desc: "移速+30%・閃避體力減半"
  },
  firecracker: {
    type: "firecracker",
    label: "鞭炮串",
    damage: 32,
    rangeX: 210,
    rangeY: 80,
    desc: "撿起即引爆，炸飛周圍敵人"
  },
  coinBag: { type: "coinBag", label: "金幣袋", score: 400 }
};

export const BOSS_CATALOG = {
  boss_tiger: {
    id: "boss_tiger",
    type: "boss_tiger",
    name: "夜王・赤虎",
    title: "STAGE 1 BOSS // 夜市之王",
    tier: 1,
    tierStars: "★☆☆☆☆",
    isBoss: true,
    hp: 520,
    speedX: 88,
    speedY: 56,
    attackRangeX: 138,
    attackRangeY: 40,
    slamRangeX: 190,
    slamRangeY: 62,
    lightDamage: 12,
    heavyDamage: 22,
    slamDamage: 26,
    lightGuardCost: 25,
    heavyGuardCost: 45,
    lightTelegraphMs: 480,
    heavyTelegraphMs: 780,
    slamTelegraphMs: 820,
    cooldownMs: 1450,
    phaseThresholds: [0.5],
    moveset: ["light", "charge", "groundSlam"],
    summons: [{ threshold: 0.7, adds: ["thug", "thug"] }],
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    tint: 0xffffff,
    scale: 1.85,
    score: 2500
  },
  boss_shark: {
    id: "boss_shark",
    type: "boss_shark",
    name: "鐵錨・巨鯊",
    title: "STAGE 2 BOSS // 碼頭霸主",
    tier: 2,
    tierStars: "★★☆☆☆",
    isBoss: true,
    hp: 720,
    speedX: 95,
    speedY: 62,
    attackRangeX: 146,
    attackRangeY: 42,
    slamRangeX: 200,
    slamRangeY: 66,
    lightDamage: 15,
    heavyDamage: 26,
    slamDamage: 30,
    lightGuardCost: 28,
    heavyGuardCost: 50,
    lightTelegraphMs: 460,
    heavyTelegraphMs: 740,
    slamTelegraphMs: 790,
    cooldownMs: 1320,
    phaseThresholds: [0.55],
    superArmorOnHeavy: true,
    moveset: ["light", "charge", "doubleCharge", "groundSlam"],
    summons: [{ threshold: 0.65, adds: ["kicker", "bruiser"] }],
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    tint: 0x38bdf8,
    scale: 1.95,
    score: 3500
  },
  boss_viper: {
    id: "boss_viper",
    type: "boss_viper",
    name: "霓虹幻影・紫蛇",
    title: "STAGE 3 BOSS // 地鐵幻影刺客",
    tier: 3,
    tierStars: "★★★☆☆",
    isBoss: true,
    hp: 920,
    speedX: 122,
    speedY: 80,
    attackRangeX: 140,
    attackRangeY: 42,
    slamRangeX: 190,
    slamRangeY: 62,
    lightDamage: 17,
    heavyDamage: 28,
    slamDamage: 32,
    lightGuardCost: 30,
    heavyGuardCost: 52,
    lightTelegraphMs: 430,
    heavyTelegraphMs: 700,
    slamTelegraphMs: 760,
    cooldownMs: 1150,
    phaseThresholds: [0.6],
    moveset: ["light", "blinkStrike", "whirlwind", "charge"],
    summons: [{ threshold: 0.65, adds: ["kicker", "kicker", "bruiser"] }],
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    tint: 0xc084fc,
    scale: 1.8,
    score: 4800
  },
  boss_dragon: {
    id: "boss_dragon",
    type: "boss_dragon",
    name: "雷霆戰神・黑龍",
    title: "STAGE 4 BOSS // 天台雷霆戰神",
    tier: 4,
    tierStars: "★★★★☆",
    isBoss: true,
    hp: 1180,
    speedX: 110,
    speedY: 72,
    attackRangeX: 150,
    attackRangeY: 44,
    slamRangeX: 210,
    slamRangeY: 70,
    lightDamage: 20,
    heavyDamage: 32,
    slamDamage: 36,
    lightGuardCost: 34,
    heavyGuardCost: 58,
    lightTelegraphMs: 420,
    heavyTelegraphMs: 680,
    slamTelegraphMs: 740,
    cooldownMs: 1050,
    phaseThresholds: [0.65, 0.3],
    superArmorOnHeavy: true,
    moveset: ["light", "comboFlurry", "charge", "thunderNova", "groundSlam"],
    summons: [
      { threshold: 0.65, adds: ["bruiser", "kicker"] },
      { threshold: 0.3, adds: ["heavy", "kicker"] }
    ],
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    tint: 0xfbbf24,
    scale: 2.0,
    score: 6500
  },
  boss_shura: {
    id: "boss_shura",
    type: "boss_shura",
    name: "修羅霸主・機甲巨神 Ω",
    title: "FINAL BOSS // 戰略殲滅機甲",
    tier: 5,
    tierStars: "★★★★★",
    isBoss: true,
    isMech: true,
    hp: 1650,
    speedX: 96,
    speedY: 64,
    attackRangeX: 156,
    attackRangeY: 46,
    slamRangeX: 230,
    slamRangeY: 76,
    lightDamage: 22,
    heavyDamage: 34,
    slamDamage: 40,
    missileDamage: 24,
    laserDamage: 30,
    lightGuardCost: 36,
    heavyGuardCost: 60,
    lightTelegraphMs: 440,
    heavyTelegraphMs: 700,
    slamTelegraphMs: 760,
    cooldownMs: 1050,
    phaseThresholds: [0.7, 0.35],
    superArmorOnHeavy: true,
    rageArmorPhase: 3,
    moveset: ["light", "rocketRush", "missileBarrage", "laserSweep", "groundSlam", "bombRain"],
    summons: [
      { threshold: 0.7, adds: ["heavy", "bruiser"] },
      { threshold: 0.35, adds: ["heavy", "kicker", "bruiser"] }
    ],
    spriteKey: "mech",
    walkAnimKey: "mech-walk",
    tint: 0xffffff,
    scale: 2.15,
    score: 12000
  },

  midboss_1: {
    id: "midboss_1",
    type: "midboss_1",
    name: "夜市惡霸・鐵拳",
    label: "夜市惡霸・鐵拳",
    isMidBoss: true,
    isElite: true,
    superArmorOnTelegraph: true,
    unblockableAttack: false,
    hp: 210,
    speedX: 84,
    speedY: 54,
    attackRangeX: 96,
    attackRangeY: 32,
    damage: 18,
    guardCost: 32,
    telegraphMs: 620,
    cooldownMs: 1650,
    score: 900,
    scale: 1.45,
    tint: 0xf97316,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    dropChance: 1.0,
    guaranteedDrop: "bento",
    rush: {
      label: "⚠ 頭目衝撞!",
      chance: 0.45,
      minDist: 130,
      maxDist: 400,
      speed: 450,
      telegraphMs: 640,
      damage: 20,
      guardCost: 40
    }
  },
  midboss_2: {
    id: "midboss_2",
    type: "midboss_2",
    name: "碼頭隊長・鋼腕",
    label: "碼頭隊長・鋼腕",
    isMidBoss: true,
    isElite: true,
    superArmorOnTelegraph: true,
    unblockableAttack: false,
    hp: 270,
    speedX: 88,
    speedY: 58,
    attackRangeX: 98,
    attackRangeY: 32,
    damage: 21,
    guardCost: 36,
    telegraphMs: 590,
    cooldownMs: 1550,
    score: 1200,
    scale: 1.5,
    tint: 0x0ea5e9,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    dropChance: 1.0,
    guaranteedDrop: "bento",
    rush: {
      label: "⚠ 頭目衝撞!",
      chance: 0.45,
      minDist: 130,
      maxDist: 400,
      speed: 450,
      telegraphMs: 640,
      damage: 20,
      guardCost: 40
    }
  },
  midboss_3: {
    id: "midboss_3",
    type: "midboss_3",
    name: "地下車手・影刃",
    label: "地下車手・影刃",
    isMidBoss: true,
    isElite: true,
    superArmorOnTelegraph: true,
    unblockableAttack: false,
    hp: 330,
    speedX: 106,
    speedY: 68,
    attackRangeX: 98,
    attackRangeY: 32,
    damage: 23,
    guardCost: 40,
    telegraphMs: 550,
    cooldownMs: 1420,
    score: 1500,
    scale: 1.45,
    tint: 0xa855f7,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    dropChance: 1.0,
    guaranteedDrop: "bento",
    rush: {
      label: "⚠ 頭目衝撞!",
      chance: 0.45,
      minDist: 130,
      maxDist: 400,
      speed: 450,
      telegraphMs: 640,
      damage: 20,
      guardCost: 40
    }
  },
  midboss_4: {
    id: "midboss_4",
    type: "midboss_4",
    name: "天台護法・雷錘",
    label: "天台護法・雷錘",
    isMidBoss: true,
    isElite: true,
    superArmorOnTelegraph: true,
    unblockableAttack: false,
    hp: 400,
    speedX: 96,
    speedY: 64,
    attackRangeX: 102,
    attackRangeY: 34,
    damage: 26,
    guardCost: 45,
    telegraphMs: 530,
    cooldownMs: 1350,
    score: 1900,
    scale: 1.55,
    tint: 0xeab308,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    dropChance: 1.0,
    guaranteedDrop: "bento",
    rush: {
      label: "⚠ 頭目衝撞!",
      chance: 0.45,
      minDist: 130,
      maxDist: 400,
      speed: 450,
      telegraphMs: 640,
      damage: 20,
      guardCost: 40
    }
  },
  midboss_5: {
    id: "midboss_5",
    type: "midboss_5",
    name: "修羅親衛・血煞",
    label: "修羅親衛・血煞",
    isMidBoss: true,
    isElite: true,
    superArmorOnTelegraph: true,
    unblockableAttack: false,
    hp: 460,
    speedX: 104,
    speedY: 70,
    attackRangeX: 104,
    attackRangeY: 34,
    damage: 30,
    guardCost: 50,
    telegraphMs: 500,
    cooldownMs: 1260,
    score: 2400,
    scale: 1.6,
    tint: 0xe11d48,
    spriteKey: "boss",
    walkAnimKey: "boss-walk",
    dropChance: 1.0,
    guaranteedDrop: "bento",
    rush: {
      label: "⚠ 頭目衝撞!",
      chance: 0.45,
      minDist: 130,
      maxDist: 400,
      speed: 450,
      telegraphMs: 640,
      damage: 20,
      guardCost: 40
    }
  }
};

const FULL_WORLD_WIDTH = 7800;
const FULL_ARENA_BOUNDS = {
  left: ARENA.left,
  right: FULL_WORLD_WIDTH - 70,
  top: ARENA.top,
  bottom: ARENA.bottom
};

const CONDENSED_WORLD_WIDTH = 3400;
const CONDENSED_ARENA_BOUNDS = {
  left: ARENA.left,
  right: CONDENSED_WORLD_WIDTH - 70,
  top: ARENA.top,
  bottom: ARENA.bottom
};

function buildZoneBounds(zoneIndex) {
  const lockMinX = zoneIndex * 760;
  const lockMaxX = lockMinX + 960;
  const triggerX = zoneIndex === 0 ? 180 : lockMinX + 200;
  return { lockMinX, lockMaxX, triggerX };
}

function buildStageZones({ zoneTitles, midBossId, bossId, earlyMix, midMix, lateMix }) {
  return zoneTitles.map((title, idx) => {
    const id = idx + 1;
    const { lockMinX, lockMaxX, triggerX } = buildZoneBounds(idx);

    if (id === 5) {
      return {
        id,
        title: `ZONE ${id} // ${title}`,
        lockMinX,
        lockMaxX,
        triggerX,
        maxConcurrent: 3,
        isMidBossZone: true,
        waves: [
          ["thug", "kicker"],
          [midBossId, "bruiser"]
        ]
      };
    }

    if (id === 10) {
      return {
        id,
        title: `ZONE ${id} // ${title}`,
        lockMinX,
        lockMaxX,
        triggerX,
        maxConcurrent: 4,
        isBossZone: true,
        waves: [[bossId]]
      };
    }

    if (id <= 4) {
      const waves = earlyMix[id - 1];
      return {
        id,
        title: `ZONE ${id} // ${title}`,
        lockMinX,
        lockMaxX,
        triggerX,
        maxConcurrent: id <= 2 ? 3 : 4,
        waves
      };
    }

    const waves = id <= 7 ? midMix[id - 6] : lateMix[id - 8];
    return {
      id,
      title: `ZONE ${id} // ${title}`,
      lockMinX,
      lockMaxX,
      triggerX,
      maxConcurrent: 4,
      waves
    };
  });
}

function buildStageProps() {
  // Only a handful of crates are guaranteed (weapon early, supplies before mid-boss/boss);
  // the rest roll through the Drop Director so drops follow player need.
  const layout = [
    { x: 320, y: 390, type: "crate", guaranteedItem: "nunchaku" },
    { x: 640, y: 440, type: "barrel" },
    { x: 960, y: 365, type: "crate" },
    { x: 1290, y: 425, type: "barrel" },
    { x: 1620, y: 370, type: "crate", guaranteedItem: "staminaDrink" },
    { x: 1940, y: 445, type: "barrel" },
    { x: 2240, y: 365, type: "crate" },
    { x: 2580, y: 430, type: "barrel", guaranteedItem: "firecracker" },
    { x: 2920, y: 375, type: "crate", guaranteedItem: "shield" },
    { x: 3220, y: 440, type: "barrel" },
    { x: 3560, y: 360, type: "crate" },
    { x: 3890, y: 435, type: "barrel", guaranteedItem: "coinBag" },
    { x: 4210, y: 375, type: "crate" },
    { x: 4540, y: 445, type: "barrel", guaranteedItem: "speedShoes" },
    { x: 4860, y: 365, type: "crate", guaranteedItem: "nunchaku" },
    { x: 5180, y: 430, type: "barrel" },
    { x: 5490, y: 370, type: "crate" },
    { x: 5820, y: 440, type: "barrel", guaranteedItem: "firecracker" },
    { x: 6140, y: 365, type: "crate" },
    { x: 6460, y: 435, type: "barrel" },
    { x: 6780, y: 375, type: "crate", guaranteedItem: "staminaDrink" },
    { x: 7060, y: 440, type: "barrel" },
    { x: 7310, y: 365, type: "crate", guaranteedItem: "shield" },
    { x: 7500, y: 425, type: "barrel" }
  ];
  return layout.map((prop) => ({ ...prop }));
}

export const STAGES = [
  {
    id: 1,
    name: "霓虹夜市",
    subtitle: "NIGHT MARKET",
    bgmKey: "bgm-stage1",
    bossBgmKey: "bgm-boss",
    bossId: "boss_tiger",
    midBossId: "midboss_1",
    weather: "none",
    worldWidth: FULL_WORLD_WIDTH,
    arenaBounds: { ...FULL_ARENA_BOUNDS },
    parTimeMs: 720000,
    enemyScaling: {
      hpMult: 1.0,
      dmgMult: 1.0,
      speedMult: 1.0,
      maxAttackTokens: 2
    },
    palette: {
      skyTint: 0xffffff,
      shopsTint: 0xffffff,
      roadTint: 0xffffff,
      ambientColor: 0x0f172a,
      ambientAlpha: 0.08
    },
    zones: buildStageZones({
      zoneTitles: [
        "夜市牌樓入口",
        "霓虹小吃攤街",
        "塗鴉電玩巷口",
        "高架橋下停車場",
        "中央夜市廣場（中頭目）",
        "霓虹貨櫃小巷",
        "機台遊樂場後門",
        "紅燈燒烤長廊",
        "倉庫卸貨月台",
        "赤虎霓虹堂口（大頭目）"
      ],
      midBossId: "midboss_1",
      bossId: "boss_tiger",
      earlyMix: [
        [
          ["thug", "thug", "thug"],
          ["thug", "kicker", "thug"],
          ["thug", "kicker", "bruiser", "thug"]
        ],
        [
          ["thug", "kicker", "thug"],
          ["bruiser", "thug", "kicker", "thug"],
          ["thug", "bruiser", "kicker", "thug"]
        ],
        [
          ["thug", "kicker", "bruiser"],
          ["kicker", "bruiser", "thug"],
          ["heavy", "thug", "kicker"],
          ["bruiser", "kicker", "thug"]
        ],
        [
          ["thug", "bruiser", "kicker"],
          ["heavy", "thug", "kicker"],
          ["bruiser", "kicker", "thug"],
          ["heavy", "bruiser", "thug", "kicker"]
        ]
      ],
      midMix: [
        [
          ["thug", "kicker", "bruiser"],
          ["heavy", "thug", "kicker"],
          ["bruiser", "kicker", "thug"],
          ["heavy", "bruiser", "kicker", "thug"]
        ],
        [
          ["kicker", "bruiser", "thug"],
          ["heavy", "kicker", "thug"],
          ["bruiser", "heavy", "kicker", "thug"],
          ["heavy", "bruiser", "kicker", "thug"]
        ]
      ],
      lateMix: [
        [
          ["bruiser", "kicker", "thug"],
          ["heavy", "bruiser", "kicker", "thug"],
          ["heavy", "kicker", "bruiser", "thug"],
          ["heavy", "bruiser", "kicker", "thug"]
        ],
        [
          ["heavy", "thug", "kicker"],
          ["heavy", "bruiser", "kicker", "thug"],
          ["heavy", "bruiser", "kicker", "thug"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ]
      ]
    }),
    props: buildStageProps()
  },
  {
    id: 2,
    name: "霓虹碼頭倉庫",
    subtitle: "NEON HARBOR DOCKS",
    bgmKey: "bgm-stage2",
    bossBgmKey: "bgm-boss",
    bossId: "boss_shark",
    midBossId: "midboss_2",
    weather: "none",
    worldWidth: FULL_WORLD_WIDTH,
    arenaBounds: { ...FULL_ARENA_BOUNDS },
    parTimeMs: 720000,
    enemyScaling: {
      hpMult: 1.15,
      dmgMult: 1.1,
      speedMult: 1.05,
      maxAttackTokens: 2
    },
    palette: {
      skyTint: 0x7dd3fc,
      shopsTint: 0x93c5fd,
      roadTint: 0x64748b,
      ambientColor: 0x0c4a6e,
      ambientAlpha: 0.14
    },
    zones: buildStageZones({
      zoneTitles: [
        "港灣檢查哨口",
        "吊車貨櫃通道",
        "冷凍魚市場廊道",
        "油桶裝卸區",
        "一號碼頭甲板（中頭目）",
        "藍光倉儲內廊",
        "起重機維修橋",
        "走私船隻泊位",
        "鐵錨貨輪跳板",
        "巨鯊鋼鐵船塢（大頭目）"
      ],
      midBossId: "midboss_2",
      bossId: "boss_shark",
      earlyMix: [
        [
          ["thug", "kicker", "thug"],
          ["kicker", "bruiser", "thug"],
          ["bruiser", "kicker", "thug", "thug"]
        ],
        [
          ["thug", "bruiser", "kicker"],
          ["kicker", "bruiser", "thug", "kicker"],
          ["heavy", "thug", "kicker", "bruiser"]
        ],
        [
          ["kicker", "bruiser", "thug"],
          ["heavy", "kicker", "thug"],
          ["bruiser", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker"]
        ],
        [
          ["bruiser", "kicker", "thug"],
          ["heavy", "bruiser", "kicker"],
          ["kicker", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker", "thug"]
        ]
      ],
      midMix: [
        [
          ["kicker", "bruiser", "thug"],
          ["heavy", "bruiser", "kicker"],
          ["bruiser", "kicker", "heavy"],
          ["heavy", "bruiser", "kicker", "bruiser"]
        ],
        [
          ["bruiser", "kicker", "kicker"],
          ["heavy", "bruiser", "thug"],
          ["heavy", "kicker", "bruiser", "thug"],
          ["heavy", "bruiser", "kicker", "bruiser"]
        ]
      ],
      lateMix: [
        [
          ["heavy", "kicker", "thug"],
          ["heavy", "bruiser", "kicker", "thug"],
          ["bruiser", "heavy", "kicker", "kicker"],
          ["heavy", "bruiser", "bruiser", "kicker"]
        ],
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "kicker", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker", "thug"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ]
      ]
    }),
    props: buildStageProps()
  },
  {
    id: 3,
    name: "地下鐵廢棄站",
    subtitle: "CYBERPUNK SUBWAY",
    bgmKey: "bgm-stage3",
    bossBgmKey: "bgm-boss",
    bossId: "boss_viper",
    midBossId: "midboss_3",
    weather: "none",
    worldWidth: FULL_WORLD_WIDTH,
    arenaBounds: { ...FULL_ARENA_BOUNDS },
    parTimeMs: 720000,
    enemyScaling: {
      hpMult: 1.32,
      dmgMult: 1.2,
      speedMult: 1.1,
      maxAttackTokens: 3
    },
    palette: {
      skyTint: 0xc084fc,
      shopsTint: 0xa78bfa,
      roadTint: 0x475569,
      ambientColor: 0x3b0764,
      ambientAlpha: 0.18
    },
    zones: buildStageZones({
      zoneTitles: [
        "廢棄剪票大廳",
        "塗鴉電扶梯口",
        "閃爍地下商店街",
        "停駛車廂內部",
        "交叉轉運月台（中頭目）",
        "高壓變電隧道",
        "紫光維修軌道",
        "地下飆車通道",
        "深層機房前廳",
        "紫蛇幻影月台（大頭目）"
      ],
      midBossId: "midboss_3",
      bossId: "boss_viper",
      earlyMix: [
        [
          ["kicker", "thug", "kicker"],
          ["kicker", "bruiser", "thug"],
          ["kicker", "kicker", "bruiser", "thug"]
        ],
        [
          ["kicker", "bruiser", "kicker"],
          ["heavy", "kicker", "thug", "kicker"],
          ["bruiser", "kicker", "kicker", "thug"]
        ],
        [
          ["kicker", "bruiser", "thug"],
          ["heavy", "kicker", "kicker"],
          ["bruiser", "heavy", "thug"],
          ["kicker", "bruiser", "heavy"]
        ],
        [
          ["kicker", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker"],
          ["kicker", "bruiser", "heavy"],
          ["heavy", "kicker", "bruiser", "kicker"]
        ]
      ],
      midMix: [
        [
          ["kicker", "bruiser", "kicker"],
          ["heavy", "kicker", "bruiser"],
          ["bruiser", "kicker", "heavy"],
          ["heavy", "kicker", "bruiser", "kicker"]
        ],
        [
          ["heavy", "kicker", "thug"],
          ["bruiser", "kicker", "kicker"],
          ["heavy", "bruiser", "kicker", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"]
        ]
      ],
      lateMix: [
        [
          ["heavy", "kicker", "bruiser"],
          ["kicker", "kicker", "heavy", "bruiser"],
          ["heavy", "bruiser", "kicker", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"]
        ],
        [
          ["heavy", "kicker", "kicker"],
          ["heavy", "bruiser", "kicker", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"]
        ]
      ]
    }),
    props: buildStageProps()
  },
  {
    id: 4,
    name: "摩天大樓雨夜天台",
    subtitle: "ROOFTOP RAIN",
    bgmKey: "bgm-stage4",
    bossBgmKey: "bgm-boss",
    bossId: "boss_dragon",
    midBossId: "midboss_4",
    weather: "rain",
    worldWidth: FULL_WORLD_WIDTH,
    arenaBounds: { ...FULL_ARENA_BOUNDS },
    parTimeMs: 720000,
    enemyScaling: {
      hpMult: 1.5,
      dmgMult: 1.32,
      speedMult: 1.15,
      maxAttackTokens: 3
    },
    palette: {
      skyTint: 0x60a5fa,
      shopsTint: 0x94a3b8,
      roadTint: 0x334155,
      ambientColor: 0x0f172a,
      ambientAlpha: 0.24
    },
    zones: buildStageZones({
      zoneTitles: [
        "玻璃空橋入口",
        "暴雨空調機組區",
        "霓虹巨型廣告架",
        "高空玻璃清潔道",
        "雨夜直升機坪（中頭目）",
        "雷達天線陣列",
        "避雷針高壓平臺",
        "雷雨鋼骨鷹架",
        "頂樓觀景迴廊",
        "黑龍雷霆天壇（大頭目）"
      ],
      midBossId: "midboss_4",
      bossId: "boss_dragon",
      earlyMix: [
        [
          ["kicker", "bruiser", "thug"],
          ["heavy", "kicker", "thug"],
          ["bruiser", "kicker", "bruiser", "thug"]
        ],
        [
          ["bruiser", "kicker", "kicker"],
          ["heavy", "bruiser", "kicker", "thug"],
          ["heavy", "kicker", "bruiser", "kicker"]
        ],
        [
          ["heavy", "kicker", "bruiser"],
          ["bruiser", "bruiser", "kicker"],
          ["heavy", "kicker", "heavy"],
          ["heavy", "bruiser", "kicker"]
        ],
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "kicker", "bruiser"],
          ["bruiser", "heavy", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ]
      ],
      midMix: [
        [
          ["heavy", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker"],
          ["bruiser", "heavy", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"]
        ],
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "kicker", "bruiser"],
          ["heavy", "bruiser", "heavy", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ]
      ],
      lateMix: [
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker", "bruiser"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ],
        [
          ["heavy", "heavy", "kicker"],
          ["heavy", "bruiser", "heavy", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "bruiser", "bruiser"]
        ]
      ]
    }),
    props: buildStageProps()
  },
  {
    id: 5,
    name: "修羅霓虹總部",
    subtitle: "SYNDICATE FORTRESS",
    bgmKey: "bgm-stage5",
    bossBgmKey: "bgm-boss",
    bossId: "boss_shura",
    midBossId: "midboss_5",
    weather: "embers",
    worldWidth: FULL_WORLD_WIDTH,
    arenaBounds: { ...FULL_ARENA_BOUNDS },
    parTimeMs: 720000,
    enemyScaling: {
      hpMult: 1.72,
      dmgMult: 1.45,
      speedMult: 1.2,
      maxAttackTokens: 3
    },
    palette: {
      skyTint: 0xfb7185,
      shopsTint: 0xf43f5e,
      roadTint: 0x3f3f46,
      ambientColor: 0x450a0a,
      ambientAlpha: 0.22
    },
    zones: buildStageZones({
      zoneTitles: [
        "赤紅要塞正門",
        "修羅武館長廊",
        "熔爐霓虹迴廊",
        "禁衛軍訓練場",
        "血煞殿前庭（中頭目）",
        "煉鋼高架棧道",
        "黃金霓虹大廳",
        "核心反應爐旁",
        "帝王御前階梯",
        "修羅霸主王座（最終決戰）"
      ],
      midBossId: "midboss_5",
      bossId: "boss_shura",
      earlyMix: [
        [
          ["bruiser", "kicker", "bruiser"],
          ["heavy", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker", "kicker"]
        ],
        [
          ["heavy", "kicker", "bruiser"],
          ["heavy", "bruiser", "kicker", "bruiser"],
          ["heavy", "heavy", "kicker", "thug"]
        ],
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker"],
          ["bruiser", "heavy", "kicker"],
          ["heavy", "heavy", "bruiser"]
        ],
        [
          ["heavy", "kicker", "bruiser"],
          ["heavy", "heavy", "bruiser"],
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ]
      ],
      midMix: [
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker"],
          ["heavy", "bruiser", "heavy"],
          ["heavy", "heavy", "bruiser", "kicker"]
        ],
        [
          ["heavy", "heavy", "kicker"],
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "bruiser", "bruiser"]
        ]
      ],
      lateMix: [
        [
          ["heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "bruiser", "kicker"],
          ["heavy", "heavy", "kicker", "bruiser"],
          ["heavy", "heavy", "bruiser", "bruiser"]
        ],
        [
          ["heavy", "heavy", "bruiser"],
          ["heavy", "heavy", "kicker", "bruiser"],
          ["heavy", "heavy", "bruiser", "bruiser"],
          ["heavy", "heavy", "heavy", "kicker"]
        ]
      ]
    }),
    props: buildStageProps()
  }
];

function cloneEnemyWithDifficulty(rawCfg, difficulty) {
  const cloned = {
    ...rawCfg,
    baseHp: rawCfg.hp,
    hp: Math.round(rawCfg.hp * difficulty.enemyHpMult),
    speedX: Math.round(rawCfg.speedX * difficulty.enemySpeedMult),
    speedY: Math.round(rawCfg.speedY * difficulty.enemySpeedMult)
  };

  if (typeof rawCfg.lightDamage === "number") {
    cloned.lightDamage = Math.max(1, Math.round(rawCfg.lightDamage * difficulty.enemyDmgMult));
  }
  if (typeof rawCfg.heavyDamage === "number") {
    cloned.heavyDamage = Math.max(1, Math.round(rawCfg.heavyDamage * difficulty.enemyDmgMult));
  }
  if (typeof rawCfg.slamDamage === "number") {
    cloned.slamDamage = Math.max(1, Math.round(rawCfg.slamDamage * difficulty.enemyDmgMult));
  }
  if (typeof rawCfg.damage === "number") {
    cloned.damage = Math.max(1, Math.round(rawCfg.damage * difficulty.enemyDmgMult));
  }
  if (typeof rawCfg.missileDamage === "number") {
    cloned.missileDamage = Math.max(1, Math.round(rawCfg.missileDamage * difficulty.enemyDmgMult));
  }
  if (typeof rawCfg.laserDamage === "number") {
    cloned.laserDamage = Math.max(1, Math.round(rawCfg.laserDamage * difficulty.enemyDmgMult));
  }
  if (rawCfg.rush) {
    cloned.rush = {
      ...rawCfg.rush,
      damage: Math.max(1, Math.round(rawCfg.rush.damage * difficulty.enemyDmgMult))
    };
  }
  if (Array.isArray(rawCfg.phaseThresholds)) {
    cloned.phaseThresholds = [...rawCfg.phaseThresholds];
  }
  if (Array.isArray(rawCfg.moveset)) {
    cloned.moveset = [...rawCfg.moveset];
  }
  if (Array.isArray(rawCfg.summons)) {
    cloned.summons = rawCfg.summons.map((s) => ({
      ...s,
      adds: [...s.adds]
    }));
  }
  return cloned;
}

function buildCondensedZones(stage) {
  const z1 = stage.zones[0];
  const z5 = stage.zones[4];
  const z8 = stage.zones[7];
  const z10 = stage.zones[9];

  return [
    {
      id: 1,
      title: `ZONE 1 // ${z1.title.replace(/^ZONE \d+ \/\/ /, "")}`,
      lockMinX: 0,
      lockMaxX: 960,
      triggerX: 160,
      maxConcurrent: 3,
      waves: [z1.waves[0].slice(), z1.waves[z1.waves.length - 1].slice()]
    },
    {
      id: 2,
      title: `ZONE 2 // ${z5.title.replace(/^ZONE \d+ \/\/ /, "")}`,
      lockMinX: 820,
      lockMaxX: 1780,
      triggerX: 1020,
      maxConcurrent: 3,
      isMidBossZone: true,
      waves: z5.waves.map((w) => [...w])
    },
    {
      id: 3,
      title: `ZONE 3 // ${z8.title.replace(/^ZONE \d+ \/\/ /, "")}`,
      lockMinX: 1640,
      lockMaxX: 2600,
      triggerX: 1840,
      maxConcurrent: 4,
      waves: [z8.waves[0].slice(), z8.waves[z8.waves.length - 1].slice()]
    },
    {
      id: 4,
      title: `ZONE 4 // ${z10.title.replace(/^ZONE \d+ \/\/ /, "")}`,
      lockMinX: 2440,
      lockMaxX: 3400,
      triggerX: 2680,
      maxConcurrent: 4,
      isBossZone: true,
      waves: z10.waves.map((w) => [...w])
    }
  ];
}

function buildCondensedProps() {
  return [
    { x: 380, y: 390, type: "crate", guaranteedItem: "nunchaku" },
    { x: 920, y: 435, type: "barrel" },
    { x: 1320, y: 370, type: "crate", guaranteedItem: "staminaDrink" },
    { x: 1740, y: 430, type: "barrel", guaranteedItem: "firecracker" },
    { x: 2140, y: 375, type: "crate" },
    { x: 2560, y: 440, type: "barrel", guaranteedItem: "shield" },
    { x: 2980, y: 365, type: "crate" }
  ];
}

export function buildStageRuntimeConfig(stageIndex = 0, difficultyKey = "normal") {
  const safeIndex = Math.max(0, Math.min(STAGES.length - 1, Math.floor(Number(stageIndex) || 0)));
  const stage = STAGES[safeIndex] || STAGES[0];
  const difficulty = DIFFICULTY_PRESETS[difficultyKey] || DIFFICULTY_PRESETS.normal;

  const isCondensed = Boolean(difficulty.condensed);
  const worldWidth = isCondensed ? CONDENSED_WORLD_WIDTH : stage.worldWidth;
  const arenaBounds = isCondensed ? { ...CONDENSED_ARENA_BOUNDS } : { ...stage.arenaBounds };
  const zones = isCondensed
    ? buildCondensedZones(stage)
    : stage.zones.map((z) => ({
        ...z,
        waves: z.waves.map((w) => [...w])
      }));
  const props = isCondensed
    ? buildCondensedProps()
    : stage.props.map((p) => ({ ...p }));

  const scaling = {
    hpMult: Number((stage.enemyScaling.hpMult * difficulty.enemyHpMult).toFixed(3)),
    dmgMult: Number((stage.enemyScaling.dmgMult * difficulty.enemyDmgMult).toFixed(3)),
    speedMult: Number((stage.enemyScaling.speedMult * difficulty.enemySpeedMult).toFixed(3)),
    maxAttackTokens: stage.enemyScaling.maxAttackTokens
  };

  const bossCfg = cloneEnemyWithDifficulty(BOSS_CATALOG[stage.bossId], difficulty);
  const midBossCfg = cloneEnemyWithDifficulty(BOSS_CATALOG[stage.midBossId], difficulty);

  return {
    stage,
    difficulty,
    worldWidth,
    arenaBounds,
    zones,
    props,
    scaling,
    bossCfg,
    midBossCfg,
    playerMaxHp: difficulty.playerMaxHp,
    lives: difficulty.lives,
    parTimeMs: difficulty.parTimeMs
  };
}

export function calculateStageGradeV2({
  remainingHp = 0,
  maxHp = 100,
  maxCombo = 0,
  clearTimeMs = 0,
  parTimeMs = 720000,
  justGuardCount = 0,
  score = 0,
  livesLost = 0
} = {}) {
  const safeHpRatio = Math.max(0, Math.min(1, maxHp > 0 ? remainingHp / maxHp : 0));
  const hpScore = Math.round(safeHpRatio * 30);
  const comboScore = Math.min(25, Math.round(Math.max(0, maxCombo) * 1.25));

  const safeParMs = Math.max(60000, parTimeMs || 720000);
  const timeScore =
    clearTimeMs <= safeParMs
      ? 25
      : Math.max(5, Math.round(25 - ((clearTimeMs - safeParMs) / 30000) * 3));

  const techScore = Math.min(
    20,
    Math.max(0, justGuardCount) * 4 + Math.floor(Math.max(0, score) / 2500)
  );
  const lifePenalty = Math.min(25, Math.max(0, livesLost) * 7);

  const totalPoints = Math.max(0, hpScore + comboScore + timeScore + techScore - lifePenalty);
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
      techScore,
      lifePenalty
    }
  };
}

function createDefaultProgress() {
  return {
    version: 2,
    unlockedStageId: 1,
    stages: {}
  };
}

export function loadStageProgress() {
  const fallback = createDefaultProgress();
  try {
    if (typeof localStorage === "undefined") {
      return fallback;
    }
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return fallback;
    }
    const unlockedStageId = Math.max(
      1,
      Math.min(STAGES.length, Number(parsed.unlockedStageId) || 1)
    );
    const stages =
      parsed.stages && typeof parsed.stages === "object" && !Array.isArray(parsed.stages)
        ? parsed.stages
        : {};
    return {
      version: 2,
      unlockedStageId,
      stages
    };
  } catch {
    return fallback;
  }
}

export function saveStageClear(stageId, difficultyKey, grade, clearTimeMs, score) {
  const progress = loadStageProgress();
  const safeStageId = Math.max(1, Math.min(STAGES.length, Math.floor(Number(stageId) || 1)));
  const safeDiff = DIFFICULTY_PRESETS[difficultyKey] ? difficultyKey : "normal";
  const safeGrade = GRADE_ORDER[grade] ? grade : "D";
  const safeTimeMs = Math.max(0, Math.round(Number(clearTimeMs) || 0));
  const safeScore = Math.max(0, Math.round(Number(score) || 0));

  const key = String(safeStageId);
  const existingStage = progress.stages[key] || {
    cleared: false,
    bestGrade: null,
    bestScore: 0,
    bestTimeMs: null,
    byDifficulty: {}
  };

  const existingDiff = existingStage.byDifficulty?.[safeDiff] || {
    grade: null,
    bestScore: 0,
    bestTimeMs: null,
    clears: 0
  };

  const isBetterStageGrade =
    !existingStage.bestGrade || GRADE_ORDER[safeGrade] > (GRADE_ORDER[existingStage.bestGrade] || 0);
  const isBetterDiffGrade =
    !existingDiff.grade || GRADE_ORDER[safeGrade] > (GRADE_ORDER[existingDiff.grade] || 0);

  const updatedDiff = {
    grade: isBetterDiffGrade ? safeGrade : existingDiff.grade,
    bestScore: Math.max(existingDiff.bestScore || 0, safeScore),
    bestTimeMs:
      existingDiff.bestTimeMs == null ? safeTimeMs : Math.min(existingDiff.bestTimeMs, safeTimeMs),
    clears: (existingDiff.clears || 0) + 1
  };

  progress.stages[key] = {
    cleared: true,
    bestGrade: isBetterStageGrade ? safeGrade : existingStage.bestGrade,
    bestScore: Math.max(existingStage.bestScore || 0, safeScore),
    bestTimeMs:
      existingStage.bestTimeMs == null
        ? safeTimeMs
        : Math.min(existingStage.bestTimeMs, safeTimeMs),
    byDifficulty: {
      ...(existingStage.byDifficulty || {}),
      [safeDiff]: updatedDiff
    }
  };

  progress.unlockedStageId = Math.max(
    progress.unlockedStageId,
    Math.min(STAGES.length, safeStageId + 1)
  );

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }

  return progress;
}

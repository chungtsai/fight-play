import Phaser from "phaser";
import { ARENA, ITEM_CONFIG } from "../config/combatConfig.js";
import { EXTENDED_ITEMS } from "../config/stagesConfig.js";
import { ITEM_ICON_FRAMES } from "./ProceduralArt.js";

const HEAL_ITEM_TYPES = new Set(["smallBaozi", "baozi", "bento"]);
const BUFF_ITEM_TYPES = new Set(["staminaDrink", "shield", "speedShoes"]);

const AURA_COLORS = {
  nunchaku: 0xfbbf24,
  energyDrink: 0x22d3ee,
  bento: 0xfb923c,
  staminaDrink: 0x60a5fa,
  shield: 0xfde047,
  speedShoes: 0xf97316,
  firecracker: 0xef4444,
  coinBag: 0xfacc15
};

const PICKUP_TEXT = {
  staminaDrink: "運動飲料! 體力無限 12s",
  shield: "金鐘罩! 抵擋 2 次傷害",
  speedShoes: "風火輪! 移速UP・閃避省力",
  firecracker: "鞭炮串 引爆!!"
};

function weightedPick(entries) {
  const total = entries.reduce((sum, [, w]) => sum + Math.max(0, w), 0);
  if (total <= 0) return entries[0]?.[0] || "smallBaozi";
  let roll = Math.random() * total;
  for (const [type, w] of entries) {
    roll -= Math.max(0, w);
    if (roll <= 0) return type;
  }
  return entries[entries.length - 1][0];
}

/**
 * Drop Director: need-based, paced item drops.
 *  - Healing only shows up when someone is actually hurt (more & bigger when critical)
 *  - Minimum interval between random drops so the floor isn't flooded
 *  - Guaranteed rewards at meaningful moments: mid-boss kill, zone clear when hurt,
 *    pre-boss supply cache, and a comeback drop when a boss changes phase
 */
export class DropSystem {
  constructor(scene, audio, hitFeel, callbacks = {}) {
    this.scene = scene;
    this.audio = audio;
    this.hitFeel = hitFeel;
    this.onBonusScore = callbacks.onBonusScore || (() => {});
    this.onFirecracker = callbacks.onFirecracker || (() => {});

    this.items = [];
    this.killsWithoutDrop = 0;
    this.lastRandomDropAt = -99999;
  }

  _alive(playersOrPlayer) {
    return (Array.isArray(playersOrPlayer) ? playersOrPlayer : [playersOrPlayer]).filter(
      (p) => p && p.isAlive?.()
    );
  }

  _lowestHpRatio(players) {
    if (!players.length) return 1;
    return Math.min(...players.map((p) => p.health / Math.max(1, p.maxHealth)));
  }

  _rollHealType(preferLarge = false) {
    const roll = Math.random();
    if (preferLarge) {
      if (roll < 0.38) return "bento";
      if (roll < 0.82) return "baozi";
      return "smallBaozi";
    }
    if (roll < 0.18) return "bento";
    if (roll < 0.56) return "baozi";
    return "smallBaozi";
  }

  chooseItemType(playersOrPlayer, enemy = null, { source = "kill" } = {}) {
    const players = this._alive(playersOrPlayer);
    const hpRatio = this._lowestHpRatio(players);
    const anyHurt = players.some((p) => p.health < p.maxHealth);
    const missingNunchaku = players.some((p) => !p.hasNunchaku());
    const needsMeter = players.some((p) => p.meter < p.maxMeter * 0.6);
    const lowStamina = players.some((p) => p.stamina < p.maxStamina * 0.35);

    // 1) Healing gate scales with how hurt the team is
    let healChance = ITEM_CONFIG.healthyHealWeight;
    if (hpRatio < ITEM_CONFIG.criticalHpThreshold) healChance = 0.85;
    else if (hpRatio < ITEM_CONFIG.lowHpThreshold) healChance = ITEM_CONFIG.lowHpHealWeight;
    else if (hpRatio < 0.65) healChance = 0.38;
    if (anyHurt && Math.random() < healChance) {
      return this._rollHealType(hpRatio < ITEM_CONFIG.lowHpThreshold);
    }

    // 2) Utility / fun items weighted by context
    const weights = [
      ["nunchaku", missingNunchaku ? (enemy?.cfg?.preferWeaponDrop ? 34 : 18) : 0],
      ["energyDrink", needsMeter ? 16 : 4],
      ["staminaDrink", lowStamina ? 20 : 10],
      ["shield", hpRatio < 0.6 ? 16 : 9],
      ["speedShoes", 9],
      ["firecracker", 13],
      ["coinBag", source === "prop" ? 26 : 10]
    ];
    return weightedPick(weights);
  }

  onEnemyKilled(enemy, playersOrPlayer) {
    if (!enemy || enemy.isBoss) return;
    const now = this.scene.time?.now ?? 0;

    // Mid-bosses always pay out: their guaranteed item + a context pick
    if (enemy.isMidBoss || enemy.cfg?.guaranteedDrop) {
      if (enemy.cfg?.guaranteedDrop) {
        this.spawnItem(enemy.x - 20, enemy.y, enemy.cfg.guaranteedDrop);
      }
      this.spawnItem(enemy.x + 20, enemy.y, this.chooseItemType(playersOrPlayer, enemy));
      this.killsWithoutDrop = 0;
      this.lastRandomDropAt = now;
      return;
    }

    const dropChance = enemy.cfg?.dropChance ?? ITEM_CONFIG.gruntDropChance;
    this.killsWithoutDrop += 1;
    const isPity = this.killsWithoutDrop >= ITEM_CONFIG.pityKills;
    const players = this._alive(playersOrPlayer);
    const emergency = this._lowestHpRatio(players) < ITEM_CONFIG.criticalHpThreshold;
    const tooSoon = now - this.lastRandomDropAt < ITEM_CONFIG.minDropIntervalMs;

    if (!isPity && (tooSoon && !emergency)) return;
    if (!isPity && Math.random() >= (emergency ? Math.max(dropChance, 0.45) : dropChance)) {
      return;
    }

    this.killsWithoutDrop = 0;
    this.lastRandomDropAt = now;
    this.spawnItem(enemy.x, enemy.y, this.chooseItemType(playersOrPlayer, enemy));
  }

  spawnFromProp(x, y, guaranteedItem = null, playersOrPlayer = null) {
    const targetPlayers = playersOrPlayer || this.scene.players || this.scene.player;
    if (guaranteedItem) {
      this.spawnItem(x, y, guaranteedItem);
      return;
    }
    if (Math.random() < ITEM_CONFIG.propDropChance) {
      this.spawnItem(x, y, this.chooseItemType(targetPlayers, null, { source: "prop" }));
    }
  }

  /** Reward for clearing a zone: healing when hurt, sometimes a bonus utility item. */
  onZoneCleared(playersOrPlayer, x, y, { preBoss = false } = {}) {
    const players = this._alive(playersOrPlayer);
    const hpRatio = this._lowestHpRatio(players);

    if (preBoss) {
      // Supply cache before the boss arena
      if (players.some((p) => p.health < p.maxHealth)) {
        this.spawnItem(x - 30, y, hpRatio < 0.5 ? "bento" : "baozi");
      }
      this.spawnItem(x + 30, y, Math.random() < 0.5 ? "staminaDrink" : "shield");
      this.hitFeel.spawnFloatingText(x, y - 70, "決戰補給!", "buff");
      return;
    }

    if (hpRatio < ITEM_CONFIG.zoneClearHealBelow) {
      this.spawnItem(x, y, this._rollHealType(hpRatio < ITEM_CONFIG.criticalHpThreshold));
    } else if (Math.random() < ITEM_CONFIG.zoneClearBonusChance) {
      this.spawnItem(x, y, this.chooseItemType(players, null, { source: "zone" }));
    }
  }

  /** Comeback drop when a boss enters a new phase. */
  onBossPhaseChange(playersOrPlayer, boss) {
    const players = this._alive(playersOrPlayer);
    if (!boss || !players.length) return;
    const hpRatio = this._lowestHpRatio(players);
    const target = players.reduce((a, b) =>
      a.health / a.maxHealth <= b.health / b.maxHealth ? a : b
    );
    const dropX = target.x + (boss.x > target.x ? -60 : 60);
    if (hpRatio < 0.5) {
      this.spawnItem(dropX, target.y, hpRatio < ITEM_CONFIG.criticalHpThreshold ? "bento" : "baozi");
    } else if (Math.random() < 0.6) {
      this.spawnItem(dropX, target.y, Math.random() < 0.5 ? "firecracker" : "energyDrink");
    }
  }

  spawnItem(x, y, itemType) {
    const bounds = this.scene.arenaBounds || ARENA;
    const clampedX = Phaser.Math.Clamp(x, bounds.left + 28, bounds.right - 28);
    const clampedY = Phaser.Math.Clamp(y, bounds.top + 18, bounds.bottom - 18);

    const container = this.scene.add.container(clampedX, clampedY);
    const shadow = this.scene.add.ellipse(0, 2, 26, 9, 0x020617, 0.55);
    const auraColor = AURA_COLORS[itemType] ?? 0x4ade80;
    const aura = this.scene.add.ellipse(0, 1, 34, 12, auraColor, 0.22);
    aura.setStrokeStyle(1.5, auraColor, 0.85);

    const icon = this.buildItemIcon(itemType);
    container.add([shadow, aura, icon]);
    container.setDepth(clampedY);

    const item = {
      type: itemType,
      container,
      shadow,
      aura,
      icon,
      x: clampedX,
      y: clampedY,
      vx: (Math.random() - 0.5) * 110,
      vy: (Math.random() - 0.5) * 24,
      z: 14,
      vz: 215,
      bounces: 0,
      ageMs: 0,
      lastFullHpHintAt: -9999
    };

    this.items.push(item);
    return item;
  }

  buildItemIcon(itemType) {
    if (ITEM_ICON_FRAMES[itemType] !== undefined && this.scene.textures.exists("item-icons")) {
      const icon = this.scene.add.sprite(0, -18, "item-icons", ITEM_ICON_FRAMES[itemType]);
      icon.setScale(itemType === "coinBag" ? 0.82 : 0.9);
      return icon;
    }
    const frameIndex = itemType === "nunchaku" ? 0 : 1;
    const icon = this.scene.add.sprite(0, -18, "items-props", frameIndex);
    switch (itemType) {
      case "smallBaozi":
        icon.setTint(0xfef08a);
        icon.setScale(0.62);
        break;
      case "bento":
        icon.setTint(0xfb923c);
        icon.setScale(0.86);
        break;
      case "energyDrink":
        icon.setTint(0x22d3ee);
        icon.setScale(0.68);
        break;
      case "baozi":
      case "nunchaku":
      default:
        icon.setScale(0.76);
        break;
    }
    return icon;
  }

  update(delta, playersOrPlayer, now) {
    if (!this.items.length) return;
    const dt = delta / 1000;
    const bounds = this.scene.arenaBounds || ARENA;
    const alivePlayers = (Array.isArray(playersOrPlayer) ? playersOrPlayer : [playersOrPlayer]).filter(
      (p) => p && p.isAlive?.()
    );

    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const item = this.items[i];
      item.ageMs += delta;

      // Expiration check at 15s
      if (item.ageMs >= ITEM_CONFIG.dropLifeMs) {
        const fullHpHealExpire =
          HEAL_ITEM_TYPES.has(item.type) &&
          alivePlayers.length > 0 &&
          alivePlayers.every((p) => p.health >= p.maxHealth);
        const fullMeterDrinkExpire =
          item.type === "energyDrink" &&
          alivePlayers.length > 0 &&
          alivePlayers.every((p) => p.meter >= p.maxMeter);

        if (fullHpHealExpire || fullMeterDrinkExpire) {
          this.onBonusScore(ITEM_CONFIG.fullHpExpireBonus);
          this.hitFeel.spawnFloatingText(item.x, item.y - 28, `+${ITEM_CONFIG.fullHpExpireBonus} BONUS`, "crit");
        }
        item.container.destroy();
        this.items.splice(i, 1);
        continue;
      }

      // Parabolic bounce physics
      if (item.z > 0 || item.vz !== 0) {
        item.x = Phaser.Math.Clamp(item.x + item.vx * dt, bounds.left + 20, bounds.right - 20);
        item.y = Phaser.Math.Clamp(item.y + item.vy * dt, bounds.top + 12, bounds.bottom - 12);
        item.vz -= 780 * dt;
        item.z += item.vz * dt;

        if (item.z <= 0) {
          item.z = 0;
          if (item.bounces < 2) {
            item.bounces += 1;
            item.vz = item.bounces === 1 ? 115 : 55;
            item.z = 1;
            item.vx *= 0.55;
            item.vy *= 0.55;
          } else {
            item.vz = 0;
            item.vx = 0;
            item.vy = 0;
          }
        }
      }

      // Visual float & aura pulse
      const hover = item.z === 0 ? Math.sin(item.ageMs * 0.006) * 2.5 : 0;
      item.icon.y = -item.z - hover;
      item.shadow.setScale(Math.max(0.55, 1 - item.z / 120));
      item.aura.setScale(1 + Math.sin(item.ageMs * 0.008) * 0.12);
      item.container.setPosition(item.x, item.y);
      item.container.setDepth(item.y);

      // Blink during final 3 seconds
      const remaining = ITEM_CONFIG.dropLifeMs - item.ageMs;
      if (remaining <= ITEM_CONFIG.blinkLastMs) {
        item.container.setAlpha(Math.floor(item.ageMs / 110) % 2 === 0 ? 0.3 : 1);
      } else {
        item.container.setAlpha(1);
      }

      // Auto-pickup check after initial pop-out across all alive players (closest first)
      if (alivePlayers.length > 0 && item.ageMs >= 220) {
        const sorted = [...alivePlayers].sort(
          (a, b) => Math.hypot(a.x - item.x, a.y - item.y) - Math.hypot(b.x - item.x, b.y - item.y)
        );
        for (const p of sorted) {
          const dx = Math.abs(p.x - item.x);
          const dy = Math.abs(p.y - item.y);
          if (dx <= 34 && dy <= 26) {
            const consumed = this.tryPickup(item, p, now);
            if (consumed) {
              item.container.destroy();
              this.items.splice(i, 1);
              break;
            }
          }
        }
      }
    }
  }

  tryPickup(item, player, now) {
    if (item.type === "nunchaku") {
      player.equipNunchaku(ITEM_CONFIG.nunchaku.durationMs);
      this.audio.playPickupWeapon();
      this.hitFeel.spawnFloatingText(item.x, item.y - 42, "雙節棍! ATK +50% (30s)", "buff");
      return true;
    }

    if (HEAL_ITEM_TYPES.has(item.type)) {
      // Full-HP Protection: leave healing food on ground if HP is already full
      if (player.health >= player.maxHealth) {
        if (now - item.lastFullHpHintAt >= 1800) {
          item.lastFullHpHintAt = now;
          this.hitFeel.spawnFloatingText(item.x, item.y - 34, "HP FULL", "chip");
        }
        return false;
      }

      const healAmount = EXTENDED_ITEMS[item.type]?.healAmount ?? ITEM_CONFIG.baozi.healAmount;
      const healed = player.heal(healAmount);
      this.hitFeel.spawnHealParticles(player.x, player.y - 48, healed);
      this.audio.playHeal();
      return true;
    }

    if (BUFF_ITEM_TYPES.has(item.type)) {
      player.applyItemBuff(item.type);
      this.hitFeel.spawnFloatingText(item.x, item.y - 42, PICKUP_TEXT[item.type], "buff");
      this.hitFeel.spawnCycloneRing(player.x, player.y - 40, 52, false);
      this.audio.playPickupWeapon();
      return true;
    }

    if (item.type === "firecracker") {
      this.hitFeel.spawnFloatingText(item.x, item.y - 42, PICKUP_TEXT.firecracker, "crit");
      this.onFirecracker(player, item.x, item.y);
      return true;
    }

    if (item.type === "coinBag") {
      const pts = EXTENDED_ITEMS.coinBag.score;
      this.onBonusScore(pts);
      this.hitFeel.spawnFloatingText(item.x, item.y - 42, `+${pts} 金幣!`, "buff");
      this.audio.playGoChime();
      return true;
    }

    if (item.type === "energyDrink") {
      // Full-Meter Protection: leave Energy Drink on ground if EX/Super meter is full
      if (player.meter >= player.maxMeter) {
        if (now - item.lastFullHpHintAt >= 1800) {
          item.lastFullHpHintAt = now;
          this.hitFeel.spawnFloatingText(item.x, item.y - 34, "EX FULL", "chip");
        }
        return false;
      }

      const meterAmount = EXTENDED_ITEMS.energyDrink?.meterAmount ?? 50;
      const prevMeter = player.meter;
      player.addMeter(meterAmount);
      const gained = Math.round(player.meter - prevMeter);
      this.hitFeel.spawnFloatingText(player.x, player.y - 52, `+${gained} EX`, "parry");
      this.audio.playHeal();
      return true;
    }

    return false;
  }
}

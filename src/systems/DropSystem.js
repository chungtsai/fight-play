import Phaser from "phaser";
import { ARENA, ITEM_CONFIG } from "../config/combatConfig.js";
import { EXTENDED_ITEMS } from "../config/stagesConfig.js";

const HEAL_ITEM_TYPES = new Set(["smallBaozi", "baozi", "bento"]);

/**
 * Smart Drop Director managing ground item pickups (Nunchaku, Baozi, Bento, Energy Drink),
 * pity guarantees, parabolic bounce physics, full-HP/meter protection, and bonus scoring.
 */
export class DropSystem {
  constructor(scene, audio, hitFeel, callbacks = {}) {
    this.scene = scene;
    this.audio = audio;
    this.hitFeel = hitFeel;
    this.onBonusScore = callbacks.onBonusScore || (() => {});

    this.items = [];
    this.killsWithoutDrop = 0;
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

  chooseItemType(playersOrPlayer, enemy = null) {
    const players = Array.isArray(playersOrPlayer)
      ? playersOrPlayer.filter((p) => p && p.isAlive?.())
      : playersOrPlayer
        ? [playersOrPlayer]
        : [];
    const lowestHpPlayer =
      players.length > 0
        ? players.reduce((best, p) =>
            p.health / Math.max(1, p.maxHealth) < best.health / Math.max(1, best.maxHealth) ? p : best
          )
        : null;
    const playerMissingNunchaku = players.some((p) => !p.hasNunchaku());
    const playerNeedsMeter = players.some((p) => p.meter < p.maxMeter * 0.65);

    if (
      lowestHpPlayer &&
      lowestHpPlayer.health / Math.max(1, lowestHpPlayer.maxHealth) < ITEM_CONFIG.lowHpThreshold
    ) {
      if (Math.random() < ITEM_CONFIG.lowHpHealWeight) {
        return this._rollHealType(true);
      }
      return Math.random() < 0.72 ? "nunchaku" : "energyDrink";
    }

    if (playerMissingNunchaku) {
      const weaponChance = enemy?.cfg?.preferWeaponDrop ? 0.72 : 0.56;
      if (Math.random() < weaponChance) {
        return "nunchaku";
      }
    }

    if (playerNeedsMeter && Math.random() < 0.34) {
      return "energyDrink";
    }

    const roll = Math.random();
    if (roll < 0.28) return "smallBaozi";
    if (roll < 0.54) return "baozi";
    if (roll < 0.68) return "bento";
    if (roll < 0.84) return "energyDrink";
    return "nunchaku";
  }

  onEnemyKilled(enemy, playersOrPlayer) {
    if (!enemy || enemy.isBoss) return;

    const dropChance = enemy.cfg?.dropChance ?? ITEM_CONFIG.gruntDropChance;
    this.killsWithoutDrop += 1;
    const isPity = this.killsWithoutDrop >= ITEM_CONFIG.pityKills;
    if (!isPity && Math.random() >= dropChance) {
      return;
    }

    this.killsWithoutDrop = 0;
    const itemType = this.chooseItemType(playersOrPlayer, enemy);
    this.spawnItem(enemy.x, enemy.y, itemType);
  }

  spawnFromProp(x, y, guaranteedItem = null, playersOrPlayer = null) {
    const targetPlayers = playersOrPlayer || this.scene.players || this.scene.player;
    if (guaranteedItem) {
      this.spawnItem(x, y, guaranteedItem);
      return;
    }
    if (Math.random() < ITEM_CONFIG.propDropChance) {
      this.spawnItem(x, y, this.chooseItemType(targetPlayers));
    }
  }

  spawnItem(x, y, itemType) {
    const bounds = this.scene.arenaBounds || ARENA;
    const clampedX = Phaser.Math.Clamp(x, bounds.left + 28, bounds.right - 28);
    const clampedY = Phaser.Math.Clamp(y, bounds.top + 18, bounds.bottom - 18);

    const container = this.scene.add.container(clampedX, clampedY);
    const shadow = this.scene.add.ellipse(0, 2, 26, 9, 0x020617, 0.55);
    const auraColor =
      itemType === "nunchaku"
        ? 0xfbbf24
        : itemType === "energyDrink"
          ? 0x22d3ee
          : itemType === "bento"
            ? 0xfb923c
            : 0x4ade80;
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

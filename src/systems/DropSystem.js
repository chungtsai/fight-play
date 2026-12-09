import Phaser from "phaser";
import { ARENA, ITEM_CONFIG } from "../config/combatConfig.js";

/**
 * Smart Drop Director managing ground item pickups (Nunchaku & Baozi),
 * pity guarantees, parabolic bounce physics, full-HP protection, and bonus scoring.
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

  chooseItemType(player, enemy = null) {
    if (player && player.health / player.maxHealth < ITEM_CONFIG.lowHpThreshold) {
      return Math.random() < ITEM_CONFIG.lowHpHealWeight ? "baozi" : "nunchaku";
    }
    if (player && !player.hasNunchaku()) {
      const weaponChance = enemy?.cfg?.preferWeaponDrop ? 0.75 : 0.65;
      return Math.random() < weaponChance ? "nunchaku" : "baozi";
    }
    return Math.random() < 0.5 ? "baozi" : "nunchaku";
  }

  onEnemyKilled(enemy, player) {
    if (!enemy || enemy.isBoss) return;

    const dropChance = enemy.cfg?.dropChance ?? ITEM_CONFIG.gruntDropChance;
    this.killsWithoutDrop += 1;
    const isPity = this.killsWithoutDrop >= ITEM_CONFIG.pityKills;
    if (!isPity && Math.random() >= dropChance) {
      return;
    }

    this.killsWithoutDrop = 0;
    const itemType = this.chooseItemType(player, enemy);
    this.spawnItem(enemy.x, enemy.y, itemType);
  }

  spawnFromProp(x, y, guaranteedItem = null, player = null) {
    const targetPlayer = player || this.scene.player;
    if (guaranteedItem) {
      this.spawnItem(x, y, guaranteedItem);
      return;
    }
    if (Math.random() < ITEM_CONFIG.propDropChance) {
      this.spawnItem(x, y, this.chooseItemType(targetPlayer));
    }
  }

  spawnItem(x, y, itemType) {
    const clampedX = Phaser.Math.Clamp(x, ARENA.left + 28, ARENA.right - 28);
    const clampedY = Phaser.Math.Clamp(y, ARENA.top + 18, ARENA.bottom - 18);

    const container = this.scene.add.container(clampedX, clampedY);
    const shadow = this.scene.add.ellipse(0, 2, 26, 9, 0x020617, 0.55);
    const auraColor = itemType === "nunchaku" ? 0xfbbf24 : 0x4ade80;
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
    icon.setScale(0.76);
    return icon;
  }

  update(delta, player, now) {
    if (!this.items.length) return;
    const dt = delta / 1000;

    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const item = this.items[i];
      item.ageMs += delta;

      // Expiration check at 15s
      if (item.ageMs >= ITEM_CONFIG.dropLifeMs) {
        if (
          item.type === "baozi" &&
          player &&
          player.isAlive() &&
          player.health >= player.maxHealth
        ) {
          this.onBonusScore(ITEM_CONFIG.fullHpExpireBonus);
          this.hitFeel.spawnFloatingText(item.x, item.y - 28, `+${ITEM_CONFIG.fullHpExpireBonus} BONUS`, "crit");
        }
        item.container.destroy();
        this.items.splice(i, 1);
        continue;
      }

      // Parabolic bounce physics
      if (item.z > 0 || item.vz !== 0) {
        item.x = Phaser.Math.Clamp(item.x + item.vx * dt, ARENA.left + 20, ARENA.right - 20);
        item.y = Phaser.Math.Clamp(item.y + item.vy * dt, ARENA.top + 12, ARENA.bottom - 12);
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

      // Auto-pickup check after initial pop-out
      if (player && player.isAlive() && item.ageMs >= 220) {
        const dx = Math.abs(player.x - item.x);
        const dy = Math.abs(player.y - item.y);
        if (dx <= 34 && dy <= 26) {
          const consumed = this.tryPickup(item, player, now);
          if (consumed) {
            item.container.destroy();
            this.items.splice(i, 1);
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

    if (item.type === "baozi") {
      // Full-HP Protection: leave Baozi on ground if HP is already full
      if (player.health >= player.maxHealth) {
        if (now - item.lastFullHpHintAt >= 1800) {
          item.lastFullHpHintAt = now;
          this.hitFeel.spawnFloatingText(item.x, item.y - 34, "HP FULL", "chip");
        }
        return false;
      }

      const healed = player.heal(ITEM_CONFIG.baozi.healAmount);
      this.hitFeel.spawnHealParticles(player.x, player.y - 48, healed);
      this.audio.playHeal();
      return true;
    }

    return false;
  }
}

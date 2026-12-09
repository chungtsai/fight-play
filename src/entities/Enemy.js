import Phaser from "phaser";
import { ENEMY_CONFIG } from "../config/combatConfig.js";

export class Enemy extends Phaser.GameObjects.Container {
  constructor(scene, x, y, type, audio, hitFeel) {
    super(scene, x, y);
    this.scene = scene;
    this.enemyType = type;
    this.cfg = ENEMY_CONFIG[type];
    this.isBoss = type === "boss";
    this.audio = audio;
    this.hitFeel = hitFeel;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    const isBossSprite = this.cfg.spriteKey === "boss" || this.isBoss;
    const bodyW = this.isBoss ? 42 : this.cfg.isElite ? 34 : 28;
    const bodyH = this.isBoss ? 18 : this.cfg.isElite ? 16 : 14;
    this.body.setSize(bodyW, bodyH);
    this.body.setOffset(-bodyW / 2, -bodyH / 2);
    this.body.setCollideWorldBounds(true);

    this.shadow = scene.add.ellipse(
      0,
      0,
      this.isBoss ? 68 : this.cfg.isElite ? 54 : 42,
      this.isBoss ? 18 : this.cfg.isElite ? 15 : 13,
      0x020617,
      0.55
    );
    this.baseScale = this.cfg.scale;
    this.spriteKey = this.cfg.spriteKey || (this.isBoss ? "boss" : "thug");
    this.walkAnimKey = this.cfg.walkAnimKey || (this.isBoss ? "boss-walk" : "thug-walk");
    this.sprite = scene.add.sprite(0, 0, this.spriteKey, 0);
    this.sprite.setOrigin(0.5, 0.96);
    this.sprite.setScale(this.baseScale);
    this.sprite.baseTint = this.cfg.tint || 0xffffff;
    if (this.sprite.baseTint !== 0xffffff) {
      this.sprite.setTint(this.sprite.baseTint);
    }

    this.telegraphGfx = scene.add.graphics();
    this.warnText = scene.add
      .text(0, isBossSprite ? -158 : -124, "", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "18px",
        fontStyle: "bold",
        color: "#f87171",
        stroke: "#450a0a",
        strokeThickness: 4
      })
      .setOrigin(0.5);

    this.add([this.shadow, this.sprite, this.telegraphGfx, this.warnText]);

    // Overhead mini HP bar for non-boss enemies
    if (!this.isBoss) {
      const hpY = isBossSprite ? -130 : -112;
      this.hpBg = scene.add.rectangle(0, hpY, 42, 5, 0x0f172a, 0.85);
      this.hpBar = scene.add.rectangle(-20, hpY, 40, 3, this.cfg.isElite ? 0xc084fc : 0xf43f5e, 1).setOrigin(0, 0.5);
      this.add([this.hpBg, this.hpBar]);
    }

    this.health = this.cfg.hp;
    this.maxHealth = this.cfg.hp;
    this.facing = -1;
    this.state = "APPROACH";
    this.stateTimerMs = 0;
    this.nextAttackAt = 0;
    this.orbitAngleOffset = (Math.random() - 0.5) * 0.9;
    this.enraged = false;

    // Current attack metadata
    this.currentAttackKind = "normal";
    this.currentAttackUnblockable = false;
    this.currentAttackDamage = this.isBoss ? this.cfg.lightDamage : this.cfg.damage;
    this.currentAttackGuardCost = this.isBoss ? this.cfg.lightGuardCost : this.cfg.guardCost;
    this.attackDidConnect = false;

    // Knockdown & Bowling collision physics
    this.z = 0;
    this.vz = 0;
    this.knockbackVx = 0;
    this.bouncedOnce = false;
    this.isLaunched = false;
    this.bowlingHitSet = new Set();

    this.setDepth(this.y + (this.isBoss ? 1 : 0));
  }

  isAlive() {
    return this.active && this.state !== "DEAD" && this.health > 0;
  }

  canReceiveAttackToken() {
    return (
      this.isAlive() &&
      this.state !== "KNOCKDOWN" &&
      this.state !== "HITSTUN" &&
      this.state !== "STAGGERED" &&
      this.state !== "DEAD"
    );
  }

  hasSuperArmor() {
    return Boolean(this.cfg.superArmorOnTelegraph && this.state === "TELEGRAPH");
  }

  applyPlayerHit(damage, move, dirX, now, options = {}) {
    if (!this.isAlive()) return { killed: false };

    const armorActive = this.hasSuperArmor();
    this.health = Math.max(0, this.health - damage);

    if (this.hpBar) {
      this.hpBar.width = Math.max(0, 40 * (this.health / this.maxHealth));
    }

    // Boss Phase 2 enrage at <= 50% HP
    if (this.isBoss && !this.enraged && this.health > 0 && this.health <= this.maxHealth * 0.5) {
      this.enraged = true;
      this.sprite.baseTint = 0xff6b6b;
      this.hitFeel.spawnFloatingText(this.x, this.y - 152, "狂暴覺醒！", "crit");
      this.hitFeel.shake(7, 220);
    }

    if (this.health <= 0) {
      this.telegraphGfx.clear();
      this.warnText.setText("");
      this.hitFeel.flashEntity(this.sprite, 0xffffff, 85);
      this.state = "DEAD";
      this.isLaunched = true;
      this.bowlingHitSet.clear();
      this.knockbackVx = dirX * Math.max(220, move.knockbackVx || 220);
      this.vz = Math.max(180, move.launchVz || 180);
      this.z = 1;
      this.bouncedOnce = false;
      this.stateTimerMs = 550;
      this.audio.playKo();
      return { killed: true };
    }

    if (armorActive && !options.breaksArmor) {
      this.hitFeel.flashEntity(this.sprite, 0xc084fc, 85);
      this.hitFeel.spawnFloatingText(this.x, this.y - 122, "ARMOR", "armor");
      return { killed: false, armored: true };
    }

    if (armorActive && options.breaksArmor) {
      this.hitFeel.spawnFloatingText(this.x, this.y - 134, "ARMOR BREAK!", "crit");
    }

    this.telegraphGfx.clear();
    this.warnText.setText("");
    this.hitFeel.flashEntity(this.sprite, 0xffffff, 85);

    if (move.knockdown) {
      this.state = "KNOCKDOWN";
      this.isLaunched = true;
      this.bowlingHitSet.clear();
      this.knockbackVx = dirX * move.knockbackVx;
      this.vz = move.launchVz;
      this.z = 1;
      this.bouncedOnce = false;
      this.stateTimerMs = 680;
    } else {
      this.state = "HITSTUN";
      this.stateTimerMs = move.hitstunMs;
      this.body.setVelocity(dirX * move.knockbackVx, 0);
      if (move.launchVz > 0) {
        this.vz = move.launchVz;
        this.z = 1;
      }
    }

    this.nextAttackAt = Math.max(this.nextAttackAt, now + 350);
    return { killed: false };
  }

  applyBowlingImpact(damage, dirX) {
    if (!this.isAlive()) return false;
    this.health = Math.max(0, this.health - damage);
    if (this.hpBar) {
      this.hpBar.width = Math.max(0, 40 * (this.health / this.maxHealth));
    }
    this.hitFeel.flashEntity(this.sprite, 0xffffff, 80);
    this.hitFeel.spawnFloatingText(this.x, this.y - 80, `-${damage}`, "crit");

    if (this.health <= 0) {
      this.state = "DEAD";
      this.isLaunched = false;
      this.knockbackVx = dirX * 190;
      this.vz = 150;
      this.z = 1;
      this.stateTimerMs = 500;
      this.audio.playKo();
      return true;
    }

    this.state = "KNOCKDOWN";
    this.isLaunched = false;
    this.knockbackVx = dirX * 170;
    this.vz = 155;
    this.z = 1;
    this.bouncedOnce = false;
    this.stateTimerMs = 620;
    return false;
  }

  enterStaggered(durationMs = 600) {
    this.state = "STAGGERED";
    this.stateTimerMs = durationMs;
    this.telegraphGfx.clear();
    this.warnText.setText("STAGGER!");
    this.warnText.setColor("#facc15");
    this.body.setVelocity(-this.facing * 80, 0);
  }

  updateAI(delta, now, player, hasAttackToken) {
    if (!this.active) return;

    switch (this.state) {
      case "HITSTUN": {
        this.stateTimerMs -= delta;
        this.body.setVelocity(this.body.velocity.x * 0.86, 0);
        if (this.z > 0 || this.vz > 0) {
          this.stepZ(delta, false);
        }
        if (this.stateTimerMs <= 0 && this.z <= 0) {
          this.state = "APPROACH";
        }
        break;
      }

      case "STAGGERED": {
        this.stateTimerMs -= delta;
        this.body.setVelocity(this.body.velocity.x * 0.85, 0);
        if (this.stateTimerMs <= 0) {
          this.warnText.setText("");
          this.warnText.setColor("#f87171");
          this.state = "APPROACH";
        }
        break;
      }

      case "KNOCKDOWN": {
        this.stepZ(delta, true);
        if (this.z <= 0) {
          this.isLaunched = false;
          this.stateTimerMs -= delta;
          if (this.stateTimerMs <= 0) {
            this.state = "APPROACH";
          }
        }
        break;
      }

      case "DEAD": {
        this.stepZ(delta, true);
        if (this.z <= 0) {
          this.stateTimerMs -= delta;
          this.sprite.setAlpha(Math.max(0, this.stateTimerMs / 450));
          if (this.stateTimerMs <= 0) {
            this.destroy();
            return;
          }
        }
        break;
      }

      case "TELEGRAPH": {
        this.body.setVelocity(0, 0);
        this.stateTimerMs -= delta;
        if (this.stateTimerMs <= 0) {
          this.state = "ATTACK";
          this.stateTimerMs = this.currentAttackKind === "groundSlam" ? 240 : 180;
          this.attackDidConnect = false;
          this.telegraphGfx.clear();
          this.warnText.setText("");
          if (this.currentAttackKind === "groundSlam") {
            this.hitFeel.spawnBossShockwave(this.x, this.y);
            this.audio.playBossSlam();
            this.hitFeel.shake(9, 240);
          } else {
            this.audio.playWhoosh(this.currentAttackUnblockable);
            if (this.currentAttackUnblockable) {
              this.body.setVelocity(this.facing * (this.isBoss ? 170 : 120), 0);
            }
          }
        }
        break;
      }

      case "ATTACK": {
        this.stateTimerMs -= delta;
        this.body.setVelocity(this.body.velocity.x * 0.88, 0);
        if (this.stateTimerMs <= 0) {
          const cd = this.enraged ? this.cfg.cooldownMs * 0.8 : this.cfg.cooldownMs;
          this.nextAttackAt = now + cd;
          this.state = "APPROACH";
        }
        break;
      }

      case "APPROACH":
      case "ORBIT":
      default: {
        if (!player.isAlive()) {
          this.body.setVelocity(0, 0);
          this.sprite.anims.stop();
          break;
        }
        const dx = player.x - this.x;
        const dy = player.y - this.y;
        this.facing = dx >= 0 ? 1 : -1;
        this.sprite.setFlipX(this.facing < 0);

        const speedMult = this.enraged ? 1.2 : 1.0;

        if (hasAttackToken) {
          const inRangeX = Math.abs(dx) <= this.cfg.attackRangeX;
          const inRangeY = Math.abs(dy) <= this.cfg.attackRangeY;
          if (inRangeX && inRangeY) {
            this.body.setVelocity(0, 0);
            this.sprite.anims.stop();
            this.sprite.setFrame(0);
            if (now >= this.nextAttackAt) {
              this.beginTelegraph();
            }
          } else {
            const vx = Math.abs(dx) > this.cfg.attackRangeX * 0.8 ? Math.sign(dx) * this.cfg.speedX * speedMult : 0;
            const vy = Math.abs(dy) > 10 ? Math.sign(dy) * this.cfg.speedY * speedMult : 0;
            this.body.setVelocity(vx, vy);
            this.sprite.anims.play(this.walkAnimKey, true);
          }
        } else {
          // Orbit outside immediate melee box to prevent dogpiling
          const side = this.x < player.x ? -1 : 1;
          const targetX = player.x + side * 165;
          const targetY = player.y + Math.sin(now * 0.002 + this.orbitAngleOffset) * 34;
          const ox = targetX - this.x;
          const oy = targetY - this.y;
          const dist = Math.hypot(ox, oy);
          if (dist > 22) {
            this.body.setVelocity(
              (ox / dist) * this.cfg.speedX * 0.85,
              (oy / dist) * this.cfg.speedY * 0.85
            );
            this.sprite.anims.play(this.walkAnimKey, true);
          } else {
            this.body.setVelocity(0, 0);
            this.sprite.anims.stop();
            this.sprite.setFrame(0);
          }
        }
        break;
      }
    }

    this.updateVisuals(now);
    this.setDepth(this.y + (this.isBoss ? 1 : 0));
  }

  beginTelegraph() {
    this.state = "TELEGRAPH";
    this.currentAttackKind = "normal";
    let warnLabel = "⚠ 不可防禦!";

    if (this.isBoss) {
      if (this.enraged) {
        const roll = Math.random();
        if (roll < 0.35) {
          this.currentAttackKind = "light";
          this.currentAttackUnblockable = false;
          this.currentAttackDamage = this.cfg.lightDamage;
          this.currentAttackGuardCost = this.cfg.lightGuardCost;
          this.stateTimerMs = this.cfg.lightTelegraphMs;
        } else if (roll < 0.65) {
          this.currentAttackKind = "charge";
          this.currentAttackUnblockable = true;
          this.currentAttackDamage = this.cfg.heavyDamage;
          this.currentAttackGuardCost = this.cfg.heavyGuardCost;
          this.stateTimerMs = this.cfg.heavyTelegraphMs;
        } else {
          this.currentAttackKind = "groundSlam";
          this.currentAttackUnblockable = true;
          this.currentAttackDamage = this.cfg.slamDamage;
          this.currentAttackGuardCost = this.cfg.heavyGuardCost;
          this.stateTimerMs = this.cfg.slamTelegraphMs;
          warnLabel = "⚠ 震地衝擊波!";
        }
      } else {
        const doHeavy = Math.random() < 0.35;
        this.currentAttackKind = doHeavy ? "charge" : "light";
        this.currentAttackUnblockable = doHeavy;
        this.currentAttackDamage = doHeavy ? this.cfg.heavyDamage : this.cfg.lightDamage;
        this.currentAttackGuardCost = doHeavy ? this.cfg.heavyGuardCost : this.cfg.lightGuardCost;
        this.stateTimerMs = doHeavy ? this.cfg.heavyTelegraphMs : this.cfg.lightTelegraphMs;
      }
    } else {
      this.currentAttackUnblockable = Boolean(this.cfg.unblockableAttack);
      this.currentAttackDamage = this.cfg.damage;
      this.currentAttackGuardCost = this.cfg.guardCost;
      this.stateTimerMs = this.cfg.telegraphMs;
      if (this.enemyType === "heavy") {
        warnLabel = "⚠ 重錘!";
      }
    }

    if (this.enraged) {
      this.stateTimerMs = Math.round(this.stateTimerMs * 0.82);
    }

    if (this.currentAttackUnblockable) {
      this.warnText.setColor("#f87171");
      this.warnText.setText(warnLabel);
    }
    this.audio.playTelegraph(this.currentAttackUnblockable);
  }

  stepZ(delta, allowBounce) {
    const dt = delta / 1000;
    this.body.setVelocity(this.knockbackVx, 0);
    this.knockbackVx *= 0.96;

    if (this.z > 0 || this.vz > 0) {
      this.vz -= 780 * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        this.z = 0;
        if (allowBounce && !this.bouncedOnce && Math.abs(this.vz) > 110) {
          this.bouncedOnce = true;
          this.vz = 120;
          this.z = 1;
          this.hitFeel.spawnDustPuff(this.x, this.y, 4);
          this.audio.playKnockdownBounce();
        } else {
          this.vz = 0;
          this.knockbackVx = 0;
        }
      }
    }
  }

  updateVisuals(now) {
    this.sprite.y = -this.z;
    this.shadow.setScale(Math.max(0.5, 1 - this.z / 160));

    if (this.state === "KNOCKDOWN" || this.state === "DEAD") {
      this.sprite.anims.stop();
      this.sprite.setFrame(3);
      this.sprite.setRotation(-this.facing * 1.25);
      this.sprite.setScale(this.baseScale);
    } else if (this.state === "ATTACK") {
      this.sprite.anims.stop();
      this.sprite.setFrame(2);
      this.sprite.setRotation(this.facing * 0.06);
      this.sprite.setScale(this.baseScale * 1.06, this.baseScale * 0.96);
    } else if (this.state === "TELEGRAPH") {
      this.sprite.anims.stop();
      this.sprite.setFrame(2);
      this.sprite.setRotation(-this.facing * 0.08);
      this.sprite.setScale(this.baseScale * 0.96, this.baseScale * 1.03);
    } else if (this.state === "HITSTUN" || this.state === "STAGGERED") {
      this.sprite.anims.stop();
      this.sprite.setFrame(3);
      this.sprite.setRotation(-this.facing * 0.08);
      this.sprite.setScale(this.baseScale);
    } else {
      this.sprite.setRotation(0);
      this.sprite.setScale(this.baseScale);
    }

    this.telegraphGfx.clear();
    const isBossSprite = this.cfg.spriteKey === "boss" || this.isBoss;
    if (this.state === "TELEGRAPH") {
      const pulse = 0.45 + 0.45 * Math.sin(now * 0.035);
      const color = this.currentAttackUnblockable ? 0xef4444 : 0xfef08a;
      const radius = this.isBoss ? 48 : this.cfg.isElite ? 38 : 28;
      this.telegraphGfx.lineStyle(3, color, pulse);
      this.telegraphGfx.strokeCircle(this.facing * 10, isBossSprite ? -84 : -54, radius);

      if (this.currentAttackKind === "groundSlam") {
        this.telegraphGfx.lineStyle(2.5, 0xf97316, pulse);
        this.telegraphGfx.strokeEllipse(0, -4, this.cfg.slamRangeX * 1.4, this.cfg.slamRangeY * 1.2);
      } else if (this.hasSuperArmor()) {
        this.telegraphGfx.lineStyle(2.5, 0xc084fc, 0.65);
        this.telegraphGfx.strokeEllipse(0, -6, 66, 20);
      } else if (this.enemyType === "bruiser") {
        // Steel pipe wind-up silhouette
        this.telegraphGfx.lineStyle(5, 0x94a3b8, 0.95);
        this.telegraphGfx.beginPath();
        this.telegraphGfx.moveTo(-this.facing * 6, -46);
        this.telegraphGfx.lineTo(-this.facing * 32, -88);
        this.telegraphGfx.strokePath();
        this.telegraphGfx.lineStyle(2, 0xfef08a, pulse);
        this.telegraphGfx.strokeCircle(-this.facing * 32, -88, 6);
      }
    } else if (this.state === "ATTACK" && this.enemyType === "bruiser") {
      // Crisp steel-pipe swing accent
      this.telegraphGfx.lineStyle(6, 0xe2e8f0, 0.95);
      this.telegraphGfx.beginPath();
      this.telegraphGfx.moveTo(this.facing * 8, -50);
      this.telegraphGfx.lineTo(this.facing * 72, -46);
      this.telegraphGfx.strokePath();

      this.telegraphGfx.lineStyle(3, 0xfdba74, 0.85);
      this.telegraphGfx.beginPath();
      this.telegraphGfx.arc(
        this.facing * 14,
        -48,
        58,
        this.facing > 0 ? -0.9 : Math.PI - 0.55,
        this.facing > 0 ? 0.55 : Math.PI + 0.9,
        false
      );
      this.telegraphGfx.strokePath();
    } else if (this.enraged && this.isAlive()) {
      this.telegraphGfx.lineStyle(2, 0xef4444, 0.42);
      this.telegraphGfx.strokeEllipse(0, -6, 74, 20);
    }
  }
}

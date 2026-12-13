import Phaser from "phaser";
import { ARENA, ENEMY_CONFIG } from "../config/combatConfig.js";
import { BOSS_CATALOG } from "../config/stagesConfig.js";

const PHASE2_BOSS_MOVES = new Set(["groundSlam", "thunderNova", "bombRain"]);
const RANGED_BOSS_MOVES = new Set(["missileBarrage", "laserSweep", "bombRain"]);
const RUSH_KINDS = new Set(["rush", "charge", "doubleCharge", "rocketRush"]);

export class Enemy extends Phaser.GameObjects.Container {
  constructor(scene, x, y, type, audio, hitFeel, options = {}) {
    super(scene, x, y);
    this.scene = scene;
    this.enemyType = type;

    const baseCfg =
      options.customCfg || BOSS_CATALOG[type] || ENEMY_CONFIG[type] || ENEMY_CONFIG.thug;
    this.cfg = {
      ...baseCfg,
      moveset: Array.isArray(baseCfg.moveset) ? [...baseCfg.moveset] : undefined,
      phaseThresholds: Array.isArray(baseCfg.phaseThresholds)
        ? [...baseCfg.phaseThresholds]
        : undefined
    };

    this.isBoss = Boolean(this.cfg.isBoss || type === "boss");
    this.isMidBoss = Boolean(this.cfg.isMidBoss);
    this.onPhaseChange = typeof options.onPhaseChange === "function" ? options.onPhaseChange : null;

    if (options.scaling && (!options.customCfg || options.applyScaling)) {
      const hpMult = options.scaling.hpMult ?? 1;
      const dmgMult = options.scaling.dmgMult ?? 1;
      const speedMult = options.scaling.speedMult ?? 1;
      const scaleInt = (val, mult) => (val != null ? Math.max(1, Math.round(val * mult)) : val);
      this.cfg.hp = scaleInt(this.cfg.hp, hpMult);
      this.cfg.damage = scaleInt(this.cfg.damage, dmgMult);
      this.cfg.lightDamage = scaleInt(this.cfg.lightDamage, dmgMult);
      this.cfg.heavyDamage = scaleInt(this.cfg.heavyDamage, dmgMult);
      this.cfg.slamDamage = scaleInt(this.cfg.slamDamage, dmgMult);
      this.cfg.speedX = scaleInt(this.cfg.speedX, speedMult);
      this.cfg.speedY = scaleInt(this.cfg.speedY, speedMult);
      this.cfg.score = scaleInt(this.cfg.score, hpMult);
      if (this.cfg.rush && !options.customCfg) {
        this.cfg.rush = { ...this.cfg.rush, damage: scaleInt(this.cfg.rush.damage, dmgMult) };
      }
    }
    this.isMech = Boolean(this.cfg.isMech);

    this.audio = audio;
    this.hitFeel = hitFeel;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    const isBossSprite = this.cfg.spriteKey === "boss" || this.isBoss;
    const scaleRef = this.cfg.scale || 1;
    // Visual anchors derived from sprite scale so big bosses get correctly placed UI/FX
    this.headY = -Math.round(110 * scaleRef);
    this.chestY = Math.round(this.headY * 0.55);
    this.hurtExtraX = this.isBoss ? Math.round(14 * scaleRef) : this.isMidBoss ? Math.round(8 * scaleRef) : 0;
    this.hurtExtraY = this.isBoss ? 16 : this.isMidBoss ? 8 : 0;
    const bodyW = this.isBoss ? Math.round(26 * scaleRef) : this.cfg.isElite ? Math.round(30 * scaleRef) : 28;
    const bodyH = this.isBoss ? 20 : this.cfg.isElite ? 16 : 14;
    this.body.setSize(bodyW, bodyH);
    this.body.setOffset(-bodyW / 2, -bodyH / 2);
    this.body.setCollideWorldBounds(true);

    this.shadow = scene.add.ellipse(
      0,
      0,
      this.isBoss || this.isMidBoss ? Math.round(44 * scaleRef) : this.cfg.isElite ? 54 : 42,
      this.isBoss || this.isMidBoss ? Math.round(12 * scaleRef) : this.cfg.isElite ? 15 : 13,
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
      .text(0, this.headY - 26, "", {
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
      const hpY = this.headY - 10;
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
    this.phase = 1;
    this.phaseThresholds = Array.isArray(this.cfg.phaseThresholds)
      ? [...this.cfg.phaseThresholds]
      : this.isBoss
        ? [0.5]
        : [];
    this.totalPhases = this.phaseThresholds.length + 1;

    // Current attack metadata
    this.currentAttackKind = "normal";
    this.currentAttackUnblockable = false;
    this.currentAttackDamage = this.isBoss ? this.cfg.lightDamage : this.cfg.damage;
    this.currentAttackGuardCost = this.isBoss ? this.cfg.lightGuardCost : this.cfg.guardCost;
    this.currentAttackRangeX = this.cfg.attackRangeX;
    this.currentAttackRangeY = this.cfg.attackRangeY;
    this.currentAttackIsRadial = false;
    this.attackHitPlayers = new Set();
    this.subHitsRemaining = 0;
    this.subHitTimerMs = 0;
    this.attackStepIndex = 0;

    // Rush (衝撞) runtime
    this.rush = null;
    this.nextRushRollAt = 0;
    this.currentAttackNoMelee = false;
    this.showWarnLabel = false;
    this.rushDustTimer = 0;
    this.lastPlayers = null;
    this.onIntroLanded = null;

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
      this.state !== "INTRO" &&
      this.state !== "DEAD"
    );
  }

  isRushing() {
    return this.state === "ATTACK" && this.currentAttackKind === "rush" && Boolean(this.rush);
  }

  /** Boss entrance: drop in from above, frozen until the scene releases the cinematic. */
  startIntro(dropHeight = 420, onLanded = null) {
    this.state = "INTRO";
    this.z = dropHeight;
    this.vz = 0;
    this.onIntroLanded = onLanded;
    this.body.setVelocity(0, 0);
  }

  endIntro(now) {
    if (this.state !== "INTRO") return;
    this.z = 0;
    this.vz = 0;
    this.state = "APPROACH";
    this.nextAttackAt = now + 900;
  }

  /**
   * Called when a guarding player stops a rush. strong = Just Guard reversal.
   * Non-boss strong reversals are converted into a knockdown hit by CombatSystem.
   */
  repelRush(strong = false) {
    const dir = this.rush?.dir || this.facing;
    this.rush = null;
    this.currentAttackKind = "recover";
    this.currentAttackNoMelee = true;
    this.subHitsRemaining = 0;
    if (this.isBoss) {
      this.enterStaggered(strong ? 1300 : 520);
    } else {
      this.enterStaggered(strong ? 1100 : 950);
    }
    this.warnText.setText(strong ? "REVERSAL!" : "反彈!");
    this.body.setVelocity(-dir * (strong ? 320 : 240), 0);
    this.hitFeel.spawnDustPuff(this.x, this.y, 5);
  }

  hasSuperArmor() {
    if (this.state !== "TELEGRAPH") return false;
    if (this.cfg.superArmorOnTelegraph) return true;
    if (this.cfg.superArmorOnHeavy && this.currentAttackUnblockable) return true;
    if (this.cfg.rageArmorPhase && this.phase >= this.cfg.rageArmorPhase) return true;
    return false;
  }

  applyPlayerHit(damage, move, dirX, now, options = {}) {
    if (!this.isAlive()) return { killed: false };

    const armorActive = this.hasSuperArmor();
    this.health = Math.max(0, this.health - damage);

    if (this.hpBar) {
      this.hpBar.width = Math.max(0, 40 * (this.health / this.maxHealth));
    }

    // Multi-phase Boss progression
    if (this.isBoss && this.health > 0 && this.phaseThresholds.length > 0) {
      const ratio = this.health / this.maxHealth;
      const targetPhase = 1 + this.phaseThresholds.filter((t) => ratio <= t).length;
      if (targetPhase > this.phase) {
        this.phase = targetPhase;
        this.enraged = this.phase >= 2;
        if (this.isMech) {
          this.sprite.baseTint = this.phase >= 3 ? 0xffa3a3 : 0xffd0d0;
        } else {
          this.sprite.baseTint = this.phase >= 3 ? 0xf43f5e : 0xff6b6b;
        }
        this.sprite.setTint(this.sprite.baseTint);
        this.hitFeel.spawnFloatingText(
          this.x,
          this.y + this.headY - 20,
          this.isMech
            ? this.phase >= 3
              ? "核心暴走！OVERDRIVE MAX"
              : "系統過載！OVERDRIVE"
            : this.phase >= 3
              ? "修羅終極狂暴！"
              : "狂暴覺醒！",
          "crit"
        );
        if (this.isMech) {
          this.hitFeel.spawnBossShockwave(this.x, this.y);
          this.audio.playExplosion?.(true);
        }
        this.hitFeel.shake(7, 220);
        this.onPhaseChange?.(this, this.phase);
      }
    }

    if (this.health <= 0) {
      this.subHitsRemaining = 0;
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

    this.subHitsRemaining = 0;
    this.rush = null;
    this.currentAttackNoMelee = false;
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
    this.subHitsRemaining = 0;
    this.rush = null;
    this.state = "STAGGERED";
    this.stateTimerMs = durationMs;
    this.telegraphGfx.clear();
    this.warnText.setText("STAGGER!");
    this.warnText.setColor("#facc15");
    this.body.setVelocity(-this.facing * 80, 0);
  }

  _selectTargetPlayer(playersOrPlayer) {
    if (!playersOrPlayer) return null;
    if (!Array.isArray(playersOrPlayer)) {
      return playersOrPlayer.isAlive?.() ? playersOrPlayer : null;
    }
    let nearest = null;
    let bestDist = Infinity;
    for (const p of playersOrPlayer) {
      if (!p || !p.active || !p.isAlive()) continue;
      const d = Math.hypot(p.x - this.x, (p.y - this.y) * 1.4);
      if (d < bestDist) {
        bestDist = d;
        nearest = p;
      }
    }
    return nearest;
  }

  updateAI(delta, now, playersOrPlayer, hasAttackToken) {
    if (!this.active) return;
    this.lastPlayers = playersOrPlayer;
    const player = this._selectTargetPlayer(playersOrPlayer);

    switch (this.state) {
      case "INTRO": {
        this.body.setVelocity(0, 0);
        if (this.z > 0) {
          const dt = delta / 1000;
          this.vz -= (this.isMech ? 700 : 1500) * dt;
          if (this.isMech) this.vz = Math.max(this.vz, -380);
          this.z += this.vz * dt;
          if (this.z <= 0) {
            this.z = 0;
            this.vz = 0;
            const cb = this.onIntroLanded;
            this.onIntroLanded = null;
            cb?.(this);
          }
        }
        break;
      }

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
          this.executeTelegraphAttack(player);
        }
        break;
      }

      case "ATTACK": {
        if (this.currentAttackKind === "rush" && this.rush) {
          this.updateRush(delta, player);
          break;
        }
        this.stateTimerMs -= delta;
        if (this.currentAttackKind === "whirlwind" && player && player.isAlive()) {
          const dx = player.x - this.x;
          const dy = player.y - this.y;
          const dist = Math.hypot(dx, dy) || 1;
          this.body.setVelocity((dx / dist) * 95, (dy / dist) * 62);
          this.facing = dx >= 0 ? 1 : -1;
          this.sprite.setFlipX(this.facing < 0);
        } else {
          this.body.setVelocity(this.body.velocity.x * 0.88, 0);
        }

        if (this.subHitsRemaining > 0) {
          this.subHitTimerMs -= delta;
          if (this.subHitTimerMs <= 0) {
            this.triggerBossFollowupHit(player);
          }
        }

        if (this.stateTimerMs <= 0 && this.subHitsRemaining <= 0) {
          const cdMult = this.phase >= 3 ? 0.68 : this.enraged ? 0.8 : 1.0;
          this.nextAttackAt = now + Math.round(this.cfg.cooldownMs * cdMult);
          this.state = "APPROACH";
        }
        break;
      }

      case "APPROACH":
      case "ORBIT":
      default: {
        if (!player || !player.isAlive()) {
          this.body.setVelocity(0, 0);
          this.sprite.anims.stop();
          break;
        }
        const dx = player.x - this.x;
        const dy = player.y - this.y;
        this.facing = dx >= 0 ? 1 : -1;
        this.sprite.setFlipX(this.facing < 0);

        const speedMult = this.phase >= 3 ? 1.32 : this.enraged ? 1.2 : 1.0;

        if (hasAttackToken) {
          const inRangeX = Math.abs(dx) <= this.cfg.attackRangeX;
          const inRangeY = Math.abs(dy) <= this.cfg.attackRangeY;
          if (inRangeX && inRangeY) {
            this.body.setVelocity(0, 0);
            this.sprite.anims.stop();
            this.sprite.setFrame(0);
            if (now >= this.nextAttackAt) {
              this.beginTelegraph(player);
            }
          } else if (now >= this.nextAttackAt && this._tryRangedOpener(player, now)) {
            // Rush / ranged opener started from mid-range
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

  /**
   * Mid-range openers: grunts with a rush config charge across the lane;
   * bosses may open with a rush or (mech) a ranged barrage.
   */
  _tryRangedOpener(player, now) {
    if (!player || now < this.nextRushRollAt) return false;
    this.nextRushRollAt = now + 650;
    const dx = player.x - this.x;
    const adx = Math.abs(dx);
    const ady = Math.abs(player.y - this.y);

    if (this.isBoss) {
      if (adx < this.cfg.attackRangeX * 1.4 || Math.random() > 0.35) return false;
      const pool = (this.cfg.moveset || []).filter(
        (m) =>
          (RUSH_KINDS.has(m) && ady <= 40) ||
          (RANGED_BOSS_MOVES.has(m) && (m !== "bombRain" || this.phase >= 2))
      );
      if (!pool.length) return false;
      this.beginTelegraph(player, pool[Math.floor(Math.random() * pool.length)]);
      return true;
    }

    const rushCfg = this.cfg.rush;
    if (!rushCfg) return false;
    if (adx < rushCfg.minDist || adx > rushCfg.maxDist || ady > 34) return false;
    if (Math.random() > rushCfg.chance) return false;
    this.state = "TELEGRAPH";
    this.attackStepIndex = 0;
    this.subHitsRemaining = 0;
    this._configureRush({
      dir: Math.sign(dx) || this.facing,
      distance: adx + 110,
      speed: rushCfg.speed,
      damage: rushCfg.damage,
      guardCost: rushCfg.guardCost,
      telegraphMs: rushCfg.telegraphMs,
      repeats: 0
    });
    if (this.enraged) this.stateTimerMs = Math.round(this.stateTimerMs * 0.85);
    this.warnText.setColor("#fb923c");
    this.warnText.setText(rushCfg.label || "⚠ 衝撞!");
    this.audio.playTelegraph(false);
    return true;
  }

  _configureRush({ dir, distance, speed, damage, guardCost, telegraphMs, repeats = 0 }) {
    this.currentAttackKind = "rush";
    this.currentAttackUnblockable = false;
    this.currentAttackNoMelee = false;
    this.currentAttackIsRadial = false;
    this.currentAttackDamage = damage;
    this.currentAttackGuardCost = guardCost;
    this.facing = dir;
    this.sprite.setFlipX(dir < 0);
    this.rush = {
      dir,
      speed,
      distance: Phaser.Math.Clamp(distance, 140, 560),
      remainingMs: 0,
      repeats,
      damage,
      guardCost,
      telegraphMs
    };
    this.stateTimerMs = telegraphMs;
  }

  updateRush(delta, player) {
    const r = this.rush;
    r.remainingMs -= delta;
    this.body.setVelocity(r.dir * r.speed, 0);

    this.rushDustTimer -= delta;
    if (this.rushDustTimer <= 0) {
      this.rushDustTimer = 70;
      this.hitFeel.spawnDustPuff(this.x - r.dir * 20, this.y, 2);
    }

    const hitWall = (r.dir < 0 && this.body.blocked.left) || (r.dir > 0 && this.body.blocked.right);
    if (hitWall && r.remainingMs < r.distance / r.speed * 1000 - 120) {
      // Slammed into the arena edge: dazed — free punish window
      this.rush = null;
      this.hitFeel.shake(this.isBoss ? 8 : 4, 160);
      this.hitFeel.spawnHitSparks(this.x + r.dir * 24, this.y + this.chestY, r.dir, "heavy");
      this.audio.playKnockdownBounce();
      this.enterStaggered(this.isBoss ? 1100 : 900);
      this.warnText.setText("撞牆暈眩!");
      return;
    }

    if (r.remainingMs <= 0) {
      if (r.repeats > 0 && player && player.isAlive()) {
        const dx = player.x - this.x;
        this.state = "TELEGRAPH";
        this._configureRush({
          ...r,
          dir: Math.sign(dx) || -r.dir,
          distance: Math.abs(dx) + 120,
          telegraphMs: 360,
          repeats: r.repeats - 1
        });
        this.body.setVelocity(0, 0);
        this.audio.playTelegraph(false);
        return;
      }
      this.rush = null;
      this.currentAttackKind = "recover";
      this.currentAttackNoMelee = true;
      this.stateTimerMs = this.isBoss ? 420 : 360;
      this.body.setVelocity(r.dir * 60, 0);
    }
  }

  beginTelegraph(player = null, forcedMove = null) {
    this.state = "TELEGRAPH";
    this.rush = null;
    this.currentAttackKind = "normal";
    this.currentAttackNoMelee = false;
    this.showWarnLabel = false;
    this.currentAttackIsRadial = false;
    this.currentAttackRangeX = this.cfg.attackRangeX;
    this.currentAttackRangeY = this.cfg.attackRangeY;
    this.subHitsRemaining = 0;
    this.subHitTimerMs = 0;
    this.attackStepIndex = 0;
    let warnLabel = "⚠ 不可防禦!";

    if (this.isBoss) {
      const catalogMoves =
        Array.isArray(this.cfg.moveset) && this.cfg.moveset.length
          ? this.cfg.moveset
          : ["light", "charge", "groundSlam"];
      const filtered =
        this.phase >= 2
          ? catalogMoves
          : catalogMoves.filter((move) => !PHASE2_BOSS_MOVES.has(move));
      const pool = filtered.length > 0 ? filtered : catalogMoves;
      const chosen = forcedMove || pool[Math.floor(Math.random() * pool.length)];

      warnLabel = this.configureBossTelegraph(chosen, player);
    } else {
      this.currentAttackUnblockable = Boolean(this.cfg.unblockableAttack);
      this.currentAttackDamage = this.cfg.damage;
      this.currentAttackGuardCost = this.cfg.guardCost;
      this.stateTimerMs = this.cfg.telegraphMs;
      if (this.enemyType === "heavy") {
        warnLabel = "⚠ 重錘!";
      }
    }

    if (this.phase >= 3) {
      this.stateTimerMs = Math.round(this.stateTimerMs * 0.74);
    } else if (this.enraged) {
      this.stateTimerMs = Math.round(this.stateTimerMs * 0.82);
    }

    if (this.rush) {
      this.rush.telegraphMs = this.stateTimerMs;
    }

    if (this.currentAttackUnblockable) {
      this.warnText.setColor("#f87171");
      this.warnText.setText(warnLabel);
    } else if (this.showWarnLabel || this.currentAttackKind === "rush") {
      this.warnText.setColor("#fb923c");
      this.warnText.setText(warnLabel);
    }
    this.audio.playTelegraph(this.currentAttackUnblockable);
  }

  _bossRush(player, { speed, damage, guardCost, repeats = 0, telegraphMs }) {
    const dx = player ? player.x - this.x : this.facing * 200;
    this._configureRush({
      dir: Math.sign(dx) || this.facing,
      distance: Math.abs(dx) + 160,
      speed,
      damage,
      guardCost,
      telegraphMs,
      repeats
    });
  }

  configureBossTelegraph(moveKind, player = null) {
    this.currentAttackKind = moveKind;
    switch (moveKind) {
      case "charge":
        this._bossRush(player, {
          speed: 520,
          damage: this.cfg.heavyDamage,
          guardCost: this.cfg.heavyGuardCost,
          telegraphMs: this.cfg.heavyTelegraphMs
        });
        return "⚠ 猛衝突襲! 防禦可反彈";

      case "doubleCharge":
        this._bossRush(player, {
          speed: 540,
          damage: Math.max(1, Math.round(this.cfg.heavyDamage * 0.85)),
          guardCost: this.cfg.heavyGuardCost,
          telegraphMs: this.cfg.heavyTelegraphMs,
          repeats: 1
        });
        return "⚠ 二連猛衝!";

      case "rocketRush":
        this._bossRush(player, {
          speed: 640,
          damage: this.cfg.heavyDamage,
          guardCost: this.cfg.heavyGuardCost,
          telegraphMs: this.cfg.heavyTelegraphMs,
          repeats: this.phase >= 3 ? 1 : 0
        });
        return "⚠ 火箭推進衝撞!";

      case "missileBarrage":
        this.currentAttackUnblockable = false;
        this.currentAttackNoMelee = true;
        this.showWarnLabel = true;
        this.stateTimerMs = this.cfg.heavyTelegraphMs;
        return "⚠ 飛彈齊射! 快移動!";

      case "laserSweep": {
        this.currentAttackUnblockable = false;
        this.currentAttackNoMelee = true;
        this.showWarnLabel = true;
        const warnMs = Math.round(this.cfg.heavyTelegraphMs * 1.05);
        this.stateTimerMs = warnMs;
        const laneY = player ? player.y : this.y;
        const dir = player ? Math.sign(player.x - this.x) || this.facing : this.facing;
        this.facing = dir;
        this.sprite.setFlipX(dir < 0);
        const hazards = this.scene.hazards;
        const originX = this.x + dir * 60;
        const laserDmg = this.cfg.laserDamage || this.cfg.heavyDamage;
        hazards?.spawnLaser({ originX, y: laneY, dir, warnMs, activeMs: 420, damage: laserDmg });
        if (this.phase >= 3) {
          const bounds = this.scene.arenaBounds;
          const alt = laneY + (laneY < (bounds.top + bounds.bottom) / 2 ? 62 : -62);
          hazards?.spawnLaser({ originX, y: alt, dir, warnMs: warnMs + 260, activeMs: 420, damage: laserDmg });
        }
        return "⚠ 雷射掃射! 換線閃避!";
      }

      case "bombRain":
        this.currentAttackUnblockable = false;
        this.currentAttackNoMelee = true;
        this.showWarnLabel = true;
        this.stateTimerMs = Math.round((this.cfg.slamTelegraphMs || 760) * 1.25);
        this.audio.playAlarm?.(2);
        this.scene.game?.events?.emit("hud:alert", { text: "⚠ 地毯式轟炸 ⚠", durationMs: 1400 });
        return "⚠ 地毯式轟炸!";

      case "groundSlam":
        this.currentAttackUnblockable = true;
        this.currentAttackDamage = this.cfg.slamDamage;
        this.currentAttackGuardCost = this.cfg.heavyGuardCost;
        this.currentAttackRangeX = this.cfg.slamRangeX || 165;
        this.currentAttackRangeY = this.cfg.slamRangeY || 56;
        this.currentAttackIsRadial = true;
        this.stateTimerMs = this.cfg.slamTelegraphMs || 780;
        return "⚠ 震地衝擊波!";

      case "blinkStrike":
        this.currentAttackUnblockable = true;
        this.currentAttackDamage = this.cfg.heavyDamage;
        this.currentAttackGuardCost = this.cfg.heavyGuardCost;
        this.currentAttackRangeX = this.cfg.attackRangeX + 18;
        this.currentAttackRangeY = this.cfg.attackRangeY + 6;
        this.stateTimerMs = Math.round((this.cfg.lightTelegraphMs || 430) * 1.2);
        return "⚠ 瞬步奇襲!";

      case "whirlwind":
        this.currentAttackUnblockable = false;
        this.currentAttackDamage = Math.max(8, Math.round(this.cfg.lightDamage * 0.75));
        this.currentAttackGuardCost = Math.max(12, Math.round(this.cfg.lightGuardCost * 0.65));
        this.currentAttackRangeX = 115;
        this.currentAttackRangeY = 48;
        this.currentAttackIsRadial = true;
        this.stateTimerMs = Math.round((this.cfg.heavyTelegraphMs || 680) * 0.78);
        return "⚠ 旋風連斬!";

      case "thunderNova":
        this.currentAttackUnblockable = true;
        this.currentAttackDamage = this.cfg.slamDamage;
        this.currentAttackGuardCost = this.cfg.heavyGuardCost;
        this.currentAttackRangeX = 140;
        this.currentAttackRangeY = 54;
        this.currentAttackIsRadial = true;
        this.stateTimerMs = this.cfg.slamTelegraphMs || 740;
        return "⚠ 雙重雷霆新星!";

      case "comboFlurry":
        this.currentAttackUnblockable = false;
        this.currentAttackDamage = this.cfg.lightDamage;
        this.currentAttackGuardCost = this.cfg.lightGuardCost;
        this.currentAttackRangeX = this.cfg.attackRangeX + 10;
        this.stateTimerMs = this.cfg.lightTelegraphMs;
        return "⚠ 修羅連擊!";

      case "light":
      default:
        this.currentAttackKind = "light";
        this.currentAttackUnblockable = false;
        this.currentAttackDamage = this.cfg.lightDamage;
        this.currentAttackGuardCost = this.cfg.lightGuardCost;
        this.stateTimerMs = this.cfg.lightTelegraphMs;
        return "⚠ 不可防禦!";
    }
  }

  _alivePlayers() {
    const list = Array.isArray(this.lastPlayers) ? this.lastPlayers : [this.lastPlayers];
    return list.filter((p) => p && p.active && p.isAlive?.());
  }

  _launchMissileVolley(count, { fromSky = false } = {}) {
    const hazards = this.scene.hazards;
    if (!hazards) return;
    const players = this._alivePlayers();
    const wb = this.scene.physics.world.bounds;
    const cam = this.scene.cameras.main;
    const dmg = this.cfg.missileDamage || Math.round(this.cfg.heavyDamage * 0.7);
    for (let i = 0; i < count; i += 1) {
      let tx;
      let ty;
      const p = players.length ? players[i % players.length] : null;
      if (p && i < players.length * 2) {
        // First shots are aimed straight at (then slightly ahead of) each player
        tx = p.x + (i < players.length ? 0 : Phaser.Math.Between(-70, 70));
        ty = p.y + (i < players.length ? 0 : Phaser.Math.Between(-24, 24));
      } else {
        tx = Phaser.Math.Between(Math.max(wb.x, cam.scrollX) + 40, Math.min(wb.x + wb.width, cam.scrollX + cam.width) - 40);
        ty = Phaser.Math.Between(wb.y + 12, wb.y + wb.height - 12);
      }
      hazards.launchMissile({
        fromX: fromSky ? tx + Phaser.Math.Between(-160, 160) : this.x - this.facing * 30,
        fromY: fromSky ? this.y - 520 : this.y + this.headY * 0.82,
        targetX: tx,
        targetY: ty,
        flightMs: fromSky ? 1150 : 950,
        delayMs: i * (fromSky ? 95 : 130),
        damage: dmg,
        radiusX: fromSky ? 64 : 72,
        radiusY: fromSky ? 27 : 30
      });
    }
  }

  executeTelegraphAttack(player) {
    this.state = "ATTACK";
    this.attackHitPlayers.clear();
    this.telegraphGfx.clear();
    this.warnText.setText("");

    switch (this.currentAttackKind) {
      case "rush": {
        const r = this.rush;
        if (!r) {
          this.stateTimerMs = 200;
          break;
        }
        r.remainingMs = (r.distance / r.speed) * 1000;
        this.stateTimerMs = 99999;
        this.body.setVelocity(r.dir * r.speed, 0);
        this.audio.playWhoosh(true);
        this.hitFeel.spawnDustPuff(this.x, this.y, 5);
        if (this.isBoss) this.hitFeel.shake(3, 120);
        break;
      }

      case "missileBarrage": {
        const count = this.phase >= 3 ? 9 : this.phase === 2 ? 7 : 5;
        this._launchMissileVolley(count);
        this.stateTimerMs = 700 + count * 70;
        this.audio.playWhoosh(true);
        this.hitFeel.spawnHitSparks(this.x - this.facing * 20, this.y + this.headY * 0.85, -this.facing, "heavy");
        this.hitFeel.shake(4, 140);
        break;
      }

      case "laserSweep":
        this.stateTimerMs = this.phase >= 3 ? 720 : 460;
        break;

      case "bombRain": {
        const count = this.phase >= 3 ? 15 : 11;
        this._launchMissileVolley(count, { fromSky: true });
        this.stateTimerMs = 1100;
        this.hitFeel.spawnHitSparks(this.x, this.y + this.headY, 1, "finisher");
        this.audio.playWhoosh(true);
        break;
      }

      case "groundSlam":
        this.stateTimerMs = 240;
        this.hitFeel.spawnBossShockwave(this.x, this.y);
        this.audio.playBossSlam();
        this.hitFeel.shake(9, 240);
        break;

      case "charge":
        this.stateTimerMs = 240;
        this.audio.playWhoosh(true);
        this.body.setVelocity(this.facing * 185, 0);
        break;

      case "doubleCharge":
        this.subHitsRemaining = 1;
        this.subHitTimerMs = 230;
        this.stateTimerMs = 470;
        this.audio.playWhoosh(true);
        this.body.setVelocity(this.facing * 195, 0);
        this.hitFeel.spawnDustPuff(this.x, this.y, 4);
        break;

      case "blinkStrike": {
        const oldX = this.x;
        const oldY = this.y;
        const worldBounds = this.scene.physics?.world?.bounds;
        const fallbackBounds = this.scene.arenaBounds || ARENA;
        const minX = (worldBounds ? worldBounds.x : fallbackBounds.left) + 42;
        const maxX = (worldBounds ? worldBounds.x + worldBounds.width : fallbackBounds.right) - 42;
        const minY = (worldBounds ? worldBounds.y : fallbackBounds.top) + 14;
        const maxY = (worldBounds ? worldBounds.y + worldBounds.height : fallbackBounds.bottom) - 14;

        let targetX = oldX + this.facing * 90;
        let targetY = oldY;
        if (player && player.isAlive()) {
          const behindDir = -(player.facing || 1);
          targetX = player.x + behindDir * 72;
          if (targetX < minX || targetX > maxX) {
            targetX = player.x - behindDir * 72;
          }
          targetY = player.y;
        }
        const newX = Phaser.Math.Clamp(targetX, minX, maxX);
        const newY = Phaser.Math.Clamp(targetY, minY, maxY);
        this.setPosition(newX, newY);
        if (player) {
          this.facing = player.x >= this.x ? 1 : -1;
          this.sprite.setFlipX(this.facing < 0);
        }
        this.hitFeel.spawnBlinkEffect?.(oldX, oldY, newX, newY, this.cfg.tint || 0xc084fc);
        this.body.setVelocity(this.facing * 155, 0);
        this.audio.playWhoosh(true);
        this.stateTimerMs = 220;
        break;
      }

      case "whirlwind":
        this.subHitsRemaining = 2;
        this.subHitTimerMs = 175;
        this.stateTimerMs = 540;
        this.hitFeel.spawnBossWhirlwind?.(this.x, this.y - 40, this.cfg.tint || 0xc084fc);
        this.audio.playWhoosh(true);
        break;

      case "thunderNova":
        this.subHitsRemaining = 1;
        this.subHitTimerMs = 260;
        this.stateTimerMs = 490;
        this.currentAttackRangeX = 140;
        this.currentAttackRangeY = 54;
        this.hitFeel.spawnThunderNova?.(this.x, this.y, false);
        this.audio.playBossSlam();
        this.hitFeel.shake(7, 180);
        break;

      case "comboFlurry":
        this.attackStepIndex = 1;
        this.subHitsRemaining = 2;
        this.subHitTimerMs = 175;
        this.stateTimerMs = 560;
        this.currentAttackUnblockable = false;
        this.currentAttackDamage = this.cfg.lightDamage;
        this.currentAttackGuardCost = this.cfg.lightGuardCost;
        this.body.setVelocity(this.facing * 95, 0);
        this.audio.playWhoosh(false);
        break;

      default:
        this.stateTimerMs = 180;
        this.audio.playWhoosh(this.currentAttackUnblockable);
        if (this.currentAttackUnblockable) {
          this.body.setVelocity(this.facing * (this.isBoss ? 185 : 120), 0);
        }
        break;
    }
  }

  triggerBossFollowupHit(player) {
    if (player && player.isAlive() && this.currentAttackKind !== "thunderNova") {
      this.facing = player.x >= this.x ? 1 : -1;
      this.sprite.setFlipX(this.facing < 0);
    }

    this.attackHitPlayers.clear();
    this.subHitsRemaining = Math.max(0, this.subHitsRemaining - 1);

    switch (this.currentAttackKind) {
      case "doubleCharge":
        this.stateTimerMs = Math.max(this.stateTimerMs, 240);
        this.body.setVelocity(this.facing * 210, 0);
        this.audio.playWhoosh(true);
        this.hitFeel.spawnDustPuff(this.x, this.y, 4);
        break;

      case "whirlwind":
        this.subHitTimerMs = 175;
        this.hitFeel.spawnBossWhirlwind?.(this.x, this.y - 40, this.cfg.tint || 0xc084fc);
        this.audio.playWhoosh(this.subHitsRemaining === 0);
        break;

      case "thunderNova":
        this.currentAttackRangeX = 210;
        this.currentAttackRangeY = 74;
        this.stateTimerMs = Math.max(this.stateTimerMs, 220);
        this.hitFeel.spawnThunderNova?.(this.x, this.y, true);
        this.audio.playBossSlam();
        this.hitFeel.shake(10, 220);
        break;

      case "comboFlurry":
        this.attackStepIndex += 1;
        if (this.attackStepIndex === 2) {
          this.subHitTimerMs = 195;
          this.currentAttackUnblockable = false;
          this.currentAttackDamage = this.cfg.lightDamage;
          this.currentAttackGuardCost = this.cfg.lightGuardCost;
          this.body.setVelocity(this.facing * 115, 0);
          this.audio.playWhoosh(false);
        } else {
          this.stateTimerMs = Math.max(this.stateTimerMs, 240);
          this.currentAttackUnblockable = true;
          this.currentAttackDamage = this.cfg.heavyDamage;
          this.currentAttackGuardCost = this.cfg.heavyGuardCost;
          this.body.setVelocity(this.facing * 195, 0);
          this.audio.playWhoosh(true);
          this.hitFeel.spawnDustPuff(this.x, this.y, 4);
        }
        break;

      default:
        break;
    }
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

    if (this.state === "INTRO") {
      this.sprite.anims.stop();
      this.sprite.setFrame(this.z > 0 ? 2 : 0);
      this.sprite.setRotation(0);
      this.sprite.setScale(this.baseScale);
    } else if (this.state === "KNOCKDOWN" || this.state === "DEAD") {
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
    const tg = this.telegraphGfx;

    // Mech thruster flames (intro descent & rocket rush)
    if (this.isMech && ((this.state === "INTRO" && this.z > 0) || this.isRushing())) {
      const flick = 0.75 + Math.random() * 0.5;
      if (this.state === "INTRO") {
        for (const fx of [-18, 22]) {
          tg.fillStyle(0xf97316, 0.85);
          tg.fillTriangle(fx - 9, -this.z, fx + 9, -this.z, fx, -this.z + 46 * flick);
          tg.fillStyle(0xfef08a, 0.95);
          tg.fillTriangle(fx - 4, -this.z, fx + 4, -this.z, fx, -this.z + 24 * flick);
        }
      } else {
        const bx = -this.facing * 40;
        const by = this.chestY;
        tg.fillStyle(0xf97316, 0.85);
        tg.fillTriangle(bx, by - 14, bx, by + 14, bx - this.facing * 70 * flick, by);
        tg.fillStyle(0xfef08a, 0.95);
        tg.fillTriangle(bx, by - 6, bx, by + 6, bx - this.facing * 38 * flick, by);
      }
    }

    if (this.state === "TELEGRAPH") {
      const pulse = 0.45 + 0.45 * Math.sin(now * 0.035);
      const isRush = this.currentAttackKind === "rush" && this.rush;
      const color = this.currentAttackUnblockable ? 0xef4444 : isRush ? 0xfb923c : 0xfef08a;
      const radius = this.isBoss ? Math.round(26 * this.baseScale) : this.cfg.isElite ? 38 : 28;
      tg.lineStyle(3, color, pulse);
      tg.strokeCircle(this.facing * 10, this.chestY, radius);

      if (isRush) {
        // Charge lane: shows exactly where the rush will travel — sidestep or guard to bounce it
        const len = this.rush.distance;
        const dir = this.rush.dir;
        const progress = 1 - Math.max(0, this.stateTimerMs) / Math.max(1, this.rush.telegraphMs || 600);
        const laneH = this.isBoss ? 30 : 22;
        tg.fillStyle(0xfb923c, 0.12 + progress * 0.16);
        tg.fillRect(dir > 0 ? 0 : -len, -laneH / 2, len, laneH);
        tg.lineStyle(2, 0xfb923c, 0.5 + pulse * 0.45);
        tg.strokeRect(dir > 0 ? 0 : -len, -laneH / 2, len, laneH);
        for (let i = 1; i <= 3; i += 1) {
          const ax = dir * len * (i / 3.4) * Math.min(1, progress * 1.6);
          tg.fillStyle(0xfef08a, 0.85);
          tg.fillTriangle(ax, -7, ax, 7, ax + dir * 12, 0);
        }
      } else if (this.currentAttackKind === "missileBarrage" || this.currentAttackKind === "bombRain") {
        const podY = this.headY * 0.82;
        tg.fillStyle(0xf97316, pulse);
        tg.fillCircle(-this.facing * 30, podY, 8 + pulse * 6);
        tg.fillCircle(this.facing * 34, podY, 8 + pulse * 6);
      } else if (this.currentAttackKind === "laserSweep") {
        tg.fillStyle(0xf43f5e, 0.5 + pulse * 0.5);
        tg.fillCircle(this.facing * 60, this.chestY - 10, 6 + pulse * 10);
      }

      if (this.currentAttackKind === "groundSlam") {
        this.telegraphGfx.lineStyle(2.5, 0xf97316, pulse);
        this.telegraphGfx.strokeEllipse(
          0,
          -4,
          (this.cfg.slamRangeX || 165) * 2,
          (this.cfg.slamRangeY || 56) * 2
        );
      } else if (this.currentAttackKind === "thunderNova") {
        this.telegraphGfx.lineStyle(2.5, 0xfacc15, pulse);
        this.telegraphGfx.strokeEllipse(0, -4, 140 * 1.4, 54 * 1.2);
      } else if (this.currentAttackKind === "whirlwind") {
        this.telegraphGfx.lineStyle(2.5, 0xc084fc, pulse);
        this.telegraphGfx.strokeEllipse(0, -4, 115 * 1.4, 48 * 1.2);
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
      this.telegraphGfx.strokeEllipse(0, -6, Math.round(52 * this.baseScale), Math.round(14 * this.baseScale));
    }
  }
}

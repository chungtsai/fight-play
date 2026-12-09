import Phaser from "phaser";
import { ITEM_CONFIG, MOVES, PLAYER_CONFIG, SKILL_CONFIG } from "../config/combatConfig.js";

export class Player extends Phaser.GameObjects.Container {
  constructor(scene, x, y, audio, hitFeel, inputManager = null, options = {}) {
    super(scene, x, y);
    this.scene = scene;
    this.audio = audio;
    this.hitFeel = hitFeel;
    this.inputManager = inputManager || scene?.game?.registry?.get("inputManager") || null;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.body.setSize(28, 14);
    this.body.setOffset(-14, -7);
    this.body.setCollideWorldBounds(true);

    this.shadow = scene.add.ellipse(0, 0, 42, 13, 0x020617, 0.55);
    this.baseScale = 0.92;
    this.sprite = scene.add.sprite(0, 0, "hero", 0);
    this.sprite.setOrigin(0.5, 0.96);
    this.sprite.setScale(this.baseScale);
    this.sprite.baseTint = 0xffffff;

    this.nunchakuGraphic = scene.add.graphics();
    this.guardGraphic = scene.add.graphics();
    this.add([this.shadow, this.sprite, this.nunchakuGraphic, this.guardGraphic]);

    // Combat & resource state
    this.state = "IDLE";
    this.facing = 1;
    this.maxHealth = options.maxHealth ?? PLAYER_CONFIG.maxHealth;
    this.health = this.maxHealth;
    this.guardGauge = PLAYER_CONFIG.maxGuard;
    this.maxGuard = PLAYER_CONFIG.maxGuard;
    this.meter = 0;
    this.maxMeter = PLAYER_CONFIG.maxMeter;

    // Weapon buff state (Nunchaku)
    this.weaponType = null;
    this.weaponRemainingMs = 0;
    this.lastWarnSecond = 0;

    this.stateTimerMs = 0;
    this.guardStartAt = 0;
    this.guardReleasedAt = 0;
    this.wakeupUntil = 0;

    // Dash double-tap tracking
    this.lastTapDir = 0;
    this.lastTapAt = 0;
    this.dashDir = 1;

    // Attack & input buffer
    this.currentMove = null;
    this.effectiveStartupMs = 0;
    this.effectiveActiveMs = 0;
    this.effectiveRecoveryMs = 0;
    this.attackElapsedMs = 0;
    this.attackHitSet = new Set();
    this.attackSwingShown = false;
    this.bufferedAction = null;
    this.bufferExpiresAt = 0;

    // EX / Super skill runtime
    this.skillElapsedMs = 0;
    this.skillTicksDone = 0;
    this.superFlurryDone = 0;
    this.superFinisherDone = false;
    this.pendingSkillHits = [];

    // Z-height physics for knockdowns
    this.z = 0;
    this.vz = 0;
    this.knockbackVx = 0;
    this.bouncedOnce = false;

    this.setDepth(this.y);
  }

  isAlive() {
    return this.state !== "DEAD" && this.health > 0;
  }

  isInvulnerable(now) {
    return (
      this.state === "DEAD" ||
      this.state === "KNOCKDOWN" ||
      this.state === "SUPER_ART" ||
      now < this.wakeupUntil
    );
  }

  isInSuperFlash() {
    return this.state === "SUPER_ART" && this.skillElapsedMs < SKILL_CONFIG.super.flashMs;
  }

  hasNunchaku() {
    return this.weaponType === "nunchaku" && this.weaponRemainingMs > 0;
  }

  equipNunchaku(durationMs = ITEM_CONFIG.nunchaku.durationMs) {
    this.weaponType = "nunchaku";
    this.weaponRemainingMs = durationMs;
    this.lastWarnSecond = 0;
  }

  heal(amount) {
    if (!this.isAlive() || amount <= 0) return 0;
    const prev = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health - prev;
  }

  consumeSkillHitEvents() {
    if (!this.pendingSkillHits.length) return [];
    const events = this.pendingSkillHits;
    this.pendingSkillHits = [];
    return events;
  }

  isInJustGuardWindow(now) {
    return this.state === "GUARD" && now - this.guardStartAt <= PLAYER_CONFIG.justGuardWindowMs;
  }

  addMeter(amount) {
    if (amount <= 0 || !this.isAlive()) return;
    this.meter = Math.min(this.maxMeter, this.meter + amount);
  }

  respawnInPlace(now = 0) {
    this.health = this.maxHealth;
    this.guardGauge = this.maxGuard;
    this.state = "IDLE";
    this.stateTimerMs = 0;
    this.z = 0;
    this.vz = 0;
    this.knockbackVx = 0;
    this.bouncedOnce = false;
    this.currentMove = null;
    this.bufferedAction = null;
    this.wakeupUntil = now + 2200;
    this.body.setVelocity(0, 0);
    this.sprite.setAlpha(1);
    this.sprite.setRotation(0);
    this.sprite.setScale(this.baseScale);
    this.sprite.x = 0;
    this.sprite.y = 0;
    this.shadow.setScale(1);
    this.sprite.anims.stop();
    this.sprite.setFrame(0);
    this.hitFeel.spawnCycloneRing(this.x, this.y - 36, 72, false);
    this.hitFeel.spawnFloatingText(this.x, this.y - 88, "REVIVE!", "parry");
  }

  handleInput(now) {
    if (!this.isAlive() || !this.inputManager) return;

    this.inputManager.update(now);
    const input = this.inputManager.getState();
    const jp = input?.justPressed || {};

    if (jp.punch || jp.kick || jp.ex || jp.super || jp.dash) {
      this.audio.unlock();
    }

    if (jp.super) {
      this.bufferedAction = "super";
      this.bufferExpiresAt = now + PLAYER_CONFIG.inputBufferMs;
    } else if (jp.ex) {
      this.bufferedAction = "ex";
      this.bufferExpiresAt = now + PLAYER_CONFIG.inputBufferMs;
    } else if (jp.punch) {
      this.bufferedAction = "punch";
      this.bufferExpiresAt = now + PLAYER_CONFIG.inputBufferMs;
    } else if (jp.kick) {
      this.bufferedAction = "kick";
      this.bufferExpiresAt = now + PLAYER_CONFIG.inputBufferMs;
    }

    // Single-press dash or double-tap left/right dash check
    if (this.state === "IDLE" || this.state === "WALK") {
      if (jp.dash) {
        const dir = Math.abs(input.moveX) > 0.25 ? Math.sign(input.moveX) : this.facing;
        this.lastTapDir = 0;
        this.startDash(dir);
        this.inputManager?.rumble("light");
        return;
      }
      if (jp.dashLeft) {
        this.lastTapDir = 0;
        this.startDash(-1);
        this.inputManager?.rumble("light");
        return;
      }
      if (jp.dashRight) {
        this.lastTapDir = 0;
        this.startDash(1);
        this.inputManager?.rumble("light");
        return;
      }
      if (jp.left) {
        if (this.lastTapDir === -1 && now - this.lastTapAt <= PLAYER_CONFIG.dashDoubleTapWindowMs) {
          this.lastTapDir = 0;
          this.startDash(-1);
          this.inputManager?.rumble("light");
          return;
        }
        this.lastTapDir = -1;
        this.lastTapAt = now;
      } else if (jp.right) {
        if (this.lastTapDir === 1 && now - this.lastTapAt <= PLAYER_CONFIG.dashDoubleTapWindowMs) {
          this.lastTapDir = 0;
          this.startDash(1);
          this.inputManager?.rumble("light");
          return;
        }
        this.lastTapDir = 1;
        this.lastTapAt = now;
      }
    }
  }

  startDash(dir) {
    this.state = "DASH";
    this.dashDir = dir;
    this.facing = dir;
    this.sprite.setFlipX(dir < 0);
    this.stateTimerMs = PLAYER_CONFIG.dashDurationMs;
    this.body.setVelocity(dir * PLAYER_CONFIG.dashSpeedX, 0);
    this.hitFeel.spawnDustPuff(this.x - dir * 10, this.y, 4);
    this.audio.playWhoosh(false);
  }

  startAttack(moveId) {
    const move = MOVES[moveId];
    if (!move) return;

    const speedFactor =
      this.hasNunchaku() && !move.id.startsWith("nunchaku")
        ? 1 - ITEM_CONFIG.nunchaku.speedBonusRatio
        : 1;

    this.state = "ATTACK";
    this.currentMove = move;
    this.effectiveStartupMs = Math.round(move.startupMs * speedFactor);
    this.effectiveActiveMs = move.activeMs;
    this.effectiveRecoveryMs = Math.round(move.recoveryMs * speedFactor);
    this.attackElapsedMs = 0;
    this.attackHitSet.clear();
    this.attackSwingShown = false;
    this.bufferedAction = null;

    this.sprite.anims.stop();
    const attackFrame = move.id.startsWith("nunchaku")
      ? 6
      : move.id.includes("kick") || move.id === "sweep" || move.id === "spinKick" || move.id === "dashKick"
        ? 3
        : 2;
    this.sprite.setFrame(attackFrame);

    const lunge = move.lungeVx || 26;
    this.body.setVelocity(this.facing * lunge, 0);
    this.audio.playWhoosh(
      move.sfxType === "heavy" || move.sfxType === "finisher" || move.sfxType === "nunchakuFinisher"
    );
  }

  tryTriggerSkillFromBuffer(now) {
    if (!this.bufferedAction || now > this.bufferExpiresAt) return false;
    if (this.bufferedAction === "super" && this.meter >= SKILL_CONFIG.super.cost) {
      this.bufferedAction = null;
      this.startSuperArt(now);
      return true;
    }
    if (this.bufferedAction === "ex" && this.meter >= SKILL_CONFIG.ex.cost) {
      this.bufferedAction = null;
      this.startExSkill(now);
      return true;
    }
    return false;
  }

  startExSkill(now) {
    if (this.meter < SKILL_CONFIG.ex.cost) return;
    this.meter -= SKILL_CONFIG.ex.cost;
    this.state = "EX_SKILL";
    this.currentMove = null;
    this.bufferedAction = null;
    this.wakeupUntil = Math.max(this.wakeupUntil, now + SKILL_CONFIG.ex.iframeMs);
    this.skillElapsedMs = 0;
    this.skillTicksDone = 0;
    this.pendingSkillHits = [];
    this.body.setVelocity(0, 0);
    this.sprite.anims.stop();
    this.sprite.setFrame(7);

    const skillName = this.hasNunchaku() ? SKILL_CONFIG.ex.nunchakuName : SKILL_CONFIG.ex.name;
    this.hitFeel.spawnFloatingText(this.x, this.y - 92, skillName, this.hasNunchaku() ? "buff" : "parry");
    this.audio.playExSkill();
    this.inputManager?.rumble("medium");
  }

  startSuperArt(now) {
    if (this.meter < SKILL_CONFIG.super.cost) return;
    this.meter -= SKILL_CONFIG.super.cost;
    this.state = "SUPER_ART";
    this.currentMove = null;
    this.bufferedAction = null;
    this.wakeupUntil = Math.max(this.wakeupUntil, now + SKILL_CONFIG.super.totalMs);
    this.skillElapsedMs = 0;
    this.superFlurryDone = 0;
    this.superFinisherDone = false;
    this.pendingSkillHits = [];
    this.body.setVelocity(0, 0);
    this.sprite.anims.stop();
    this.sprite.setFrame(7);

    const title = this.hasNunchaku() ? SKILL_CONFIG.super.nunchakuName : SKILL_CONFIG.super.name;
    this.hitFeel.clearHitstop();
    this.hitFeel.playSuperFlashOverlay(this.x, this.y - 44, title, SKILL_CONFIG.super.flashMs);
    this.audio.playSuperFlash();
    this.inputManager?.rumble("super");
  }

  consumeBufferedAction(now) {
    if (!this.bufferedAction || now > this.bufferExpiresAt) {
      this.bufferedAction = null;
      return null;
    }
    if (this.bufferedAction === "ex" || this.bufferedAction === "super") {
      // Clear unusable skill buffer so it never stalls normal actions
      this.bufferedAction = null;
      return null;
    }
    const action = this.bufferedAction;
    this.bufferedAction = null;
    return action;
  }

  enterGuard(now) {
    if (this.state !== "GUARD") {
      this.state = "GUARD";
      this.guardStartAt = now;
      this.body.setVelocity(0, 0);
      this.sprite.anims.stop();
      this.sprite.setFrame(4);
    }
  }

  triggerJustGuardSuccess(now) {
    this.state = "JUST_GUARD";
    this.stateTimerMs = 150;
    this.guardStartAt = now - 999;
    this.addMeter(PLAYER_CONFIG.meterOnJustGuard);
    this.hitFeel.flashEntity(this.sprite, 0x67e8f9, 130);
    this.hitFeel.spawnHitSparks(this.x + this.facing * 20, this.y - 46, this.facing, "parry");
    this.hitFeel.spawnFloatingText(this.x, this.y - 84, "JUST GUARD!", "parry");
    this.audio.playJustGuard();
    this.inputManager?.rumble("parry");
  }

  triggerGuardBreak() {
    this.state = "GUARD_BREAK";
    this.stateTimerMs = PLAYER_CONFIG.guardBreakDurationMs;
    this.guardGauge = 0;
    this.body.setVelocity(-this.facing * 90, 0);
    this.hitFeel.flashEntity(this.sprite, 0xf87171, 200);
    this.hitFeel.spawnFloatingText(this.x, this.y - 84, "GUARD BREAK!", "guardBreak");
    this.audio.playGuardBreak();
    this.inputManager?.rumble("heavy");
  }

  takeDirectHit(damage, dirX, knockdown = false, now = 0) {
    if (!this.isAlive()) return;
    this.health = Math.max(0, this.health - damage);
    this.addMeter(PLAYER_CONFIG.meterOnDamaged);
    this.hitFeel.resetCombo();
    this.hitFeel.flashEntity(this.sprite, 0xff7777, 160);
    this.hitFeel.spawnFloatingText(this.x, this.y - 78, `-${damage}`, "damage");
    this.inputManager?.rumble("damage");

    if (this.health <= 0) {
      this.state = "DEAD";
      this.knockbackVx = dirX * 200;
      this.vz = 170;
      this.z = 1;
      this.bouncedOnce = false;
      this.audio.playKo();
      return;
    }

    if (knockdown) {
      this.state = "KNOCKDOWN";
      this.knockbackVx = dirX * 220;
      this.vz = 185;
      this.z = 1;
      this.bouncedOnce = false;
      this.stateTimerMs = 700;
    } else {
      this.state = "HITSTUN";
      this.stateTimerMs = 240;
      this.body.setVelocity(dirX * 140, 0);
    }
    this.wakeupUntil = now;
  }

  takeChipDamage(chipDamage, guardCost, dirX) {
    if (!this.isAlive()) return;
    if (this.health > 1) {
      this.health = Math.max(1, this.health - chipDamage);
    }
    this.guardGauge = Math.max(0, this.guardGauge - guardCost);
    this.addMeter(PLAYER_CONFIG.meterOnGuard);
    this.hitFeel.spawnHitSparks(this.x + this.facing * 18, this.y - 44, this.facing, "guard");
    this.hitFeel.spawnFloatingText(this.x, this.y - 76, chipDamage > 0 ? `GUARD -${chipDamage}` : "GUARD", "chip");
    this.audio.playGuard();

    if (this.guardGauge <= 0) {
      this.triggerGuardBreak();
    } else {
      this.body.setVelocity(dirX * 95, 0);
    }
  }

  update(delta, now) {
    this.handleInput(now);

    // Nunchaku 30s countdown timer (persists through hits; warns in final 5s)
    if (this.weaponType === "nunchaku" && this.weaponRemainingMs > 0 && this.isAlive()) {
      this.weaponRemainingMs = Math.max(0, this.weaponRemainingMs - delta);
      if (this.weaponRemainingMs > 0 && this.weaponRemainingMs <= ITEM_CONFIG.nunchaku.warnLastMs) {
        const sec = Math.ceil(this.weaponRemainingMs / 1000);
        if (sec !== this.lastWarnSecond) {
          this.lastWarnSecond = sec;
          this.audio.playWarningTick();
        }
      }
      if (this.weaponRemainingMs <= 0) {
        this.weaponType = null;
        this.weaponRemainingMs = 0;
        this.lastWarnSecond = 0;
        this.hitFeel.spawnFloatingText(this.x, this.y - 86, "雙節棍結束", "buff");
      }
    }

    // Guard gauge auto-regeneration when not guarding or broken
    if (this.state !== "GUARD" && this.state !== "GUARD_BREAK" && this.isAlive()) {
      if (now - this.guardReleasedAt >= PLAYER_CONFIG.guardRegenDelayMs && this.guardGauge < this.maxGuard) {
        this.guardGauge = Math.min(this.maxGuard, this.guardGauge + (PLAYER_CONFIG.guardRegenPerSec * delta) / 1000);
      }
    }

    // Wakeup / EX invulnerability blink (skip blink during Super Art dramatic pose)
    if (now < this.wakeupUntil && this.isAlive() && this.state !== "SUPER_ART") {
      this.sprite.setAlpha(Math.floor(now / 65) % 2 === 0 ? 0.45 : 1);
    } else if (this.state !== "DEAD") {
      this.sprite.setAlpha(1);
    }

    const guardHeld = Boolean(this.inputManager?.getState()?.guardHeld);

    switch (this.state) {
      case "IDLE":
      case "WALK": {
        if (this.tryTriggerSkillFromBuffer(now)) {
          break;
        }
        if (guardHeld && this.guardGauge > 0) {
          this.enterGuard(now);
          break;
        }
        const buffered = this.consumeBufferedAction(now);
        if (buffered === "punch") {
          this.startAttack(this.hasNunchaku() ? "nunchaku1" : "punch1");
          break;
        }
        if (buffered === "kick") {
          this.startAttack("kick");
          break;
        }
        this.updateMovement();
        break;
      }

      case "DASH": {
        if (this.tryTriggerSkillFromBuffer(now)) {
          break;
        }
        this.stateTimerMs -= delta;
        const buffered = this.consumeBufferedAction(now);
        if (buffered === "punch") {
          this.startAttack("dashPunch");
          break;
        }
        if (buffered === "kick") {
          this.startAttack("dashKick");
          break;
        }
        if (this.stateTimerMs <= 0) {
          this.state = "IDLE";
          this.body.setVelocity(0, 0);
        }
        break;
      }

      case "ATTACK": {
        this.updateAttack(delta, now);
        break;
      }

      case "EX_SKILL": {
        this.updateExSkill(delta);
        break;
      }

      case "SUPER_ART": {
        this.updateSuperArt(delta);
        break;
      }

      case "GUARD": {
        if (this.tryTriggerSkillFromBuffer(now)) {
          break;
        }
        this.body.setVelocity(this.body.velocity.x * 0.8, 0);
        if (!guardHeld) {
          this.guardReleasedAt = now;
          this.state = "IDLE";
        }
        break;
      }

      case "JUST_GUARD":
      case "HITSTUN":
      case "GUARD_BREAK": {
        this.stateTimerMs -= delta;
        this.body.setVelocity(this.body.velocity.x * 0.85, 0);
        if (this.stateTimerMs <= 0) {
          if (this.state === "GUARD_BREAK") {
            this.guardGauge = Math.round(this.maxGuard * 0.45);
          }
          this.state = "IDLE";
        }
        break;
      }

      case "KNOCKDOWN":
      case "DEAD": {
        this.updateAirborne(delta, now);
        break;
      }

      default:
        break;
    }

    this.updateVisualPose(now);
    this.setDepth(this.y);
  }

  updateMovement() {
    const { moveX, moveY } = this.inputManager
      ? this.inputManager.getState()
      : { moveX: 0, moveY: 0 };

    const mag = Math.hypot(moveX, moveY);
    if (mag > 0.05) {
      this.state = "WALK";
      const nx = mag > 1 ? moveX / mag : moveX;
      const ny = mag > 1 ? moveY / mag : moveY;
      this.body.setVelocity(nx * PLAYER_CONFIG.moveSpeedX, ny * PLAYER_CONFIG.moveSpeedY);
      if (Math.abs(nx) > 0.12) {
        this.facing = nx > 0 ? 1 : -1;
        this.sprite.setFlipX(this.facing < 0);
      }
      this.sprite.anims.play("hero-walk", true);
    } else {
      this.state = "IDLE";
      this.body.setVelocity(0, 0);
      this.sprite.anims.stop();
      this.sprite.setFrame(0);
    }
  }

  updateAttack(delta, now) {
    const move = this.currentMove;
    if (!move) {
      this.state = "IDLE";
      return;
    }

    // Hit-Cancel into EX Skill or Super Art as soon as current move lands a hit
    if (this.attackHitSet.size > 0 && this.tryTriggerSkillFromBuffer(now)) {
      return;
    }

    this.attackElapsedMs += delta;
    this.body.setVelocity(this.body.velocity.x * 0.88, 0);

    // Spawn motion arc right as active hitbox begins
    if (!this.attackSwingShown && this.attackElapsedMs >= this.effectiveStartupMs) {
      this.attackSwingShown = true;
      this.hitFeel.spawnMotionArc(
        this.x + this.facing * 24,
        this.y - 44,
        this.facing,
        move.id,
        move.trailColor
      );
    }

    const activeEnd = this.effectiveStartupMs + this.effectiveActiveMs;
    const totalEnd = activeEnd + this.effectiveRecoveryMs;

    // Allow hit-cancel / buffered combo transition once active phase finishes
    if (this.attackElapsedMs >= activeEnd && move.next && this.attackHitSet.size > 0) {
      const buffered = this.consumeBufferedAction(now);
      if (buffered && move.next[buffered]) {
        this.startAttack(move.next[buffered]);
        return;
      }
    }

    if (this.attackElapsedMs >= totalEnd) {
      if (this.tryTriggerSkillFromBuffer(now)) {
        return;
      }
      const buffered = this.consumeBufferedAction(now);
      if (buffered && move.next?.[buffered]) {
        this.startAttack(move.next[buffered]);
        return;
      }
      this.currentMove = null;
      this.state = "IDLE";
      this.body.setVelocity(0, 0);
    }
  }

  updateExSkill(delta) {
    this.skillElapsedMs += delta;
    this.body.setVelocity(0, 0);

    const usingNunchaku = this.hasNunchaku();
    const rangeX = usingNunchaku ? SKILL_CONFIG.ex.nunchakuRangeX : SKILL_CONFIG.ex.rangeX;
    const rangeY = usingNunchaku ? SKILL_CONFIG.ex.nunchakuRangeY : SKILL_CONFIG.ex.rangeY;

    while (
      this.skillTicksDone < SKILL_CONFIG.ex.ticks &&
      this.skillElapsedMs >= this.skillTicksDone * SKILL_CONFIG.ex.tickIntervalMs
    ) {
      this.hitFeel.spawnCycloneRing(this.x, this.y - 40, usingNunchaku ? 88 : 70, usingNunchaku);
      this.pendingSkillHits.push({
        kind: "ex",
        tickIndex: this.skillTicksDone,
        isFinisher: this.skillTicksDone === SKILL_CONFIG.ex.ticks - 1,
        damage: SKILL_CONFIG.ex.damagePerTick,
        rangeX,
        rangeY
      });
      this.skillTicksDone += 1;
    }

    if (this.skillElapsedMs >= SKILL_CONFIG.ex.durationMs) {
      this.state = "IDLE";
      this.body.setVelocity(0, 0);
    }
  }

  updateSuperArt(delta) {
    this.skillElapsedMs += delta;

    if (this.skillElapsedMs < SKILL_CONFIG.super.flashMs) {
      this.body.setVelocity(0, 0);
      return;
    }

    const flurryElapsed = this.skillElapsedMs - SKILL_CONFIG.super.flashMs;
    const usingNunchaku = this.hasNunchaku();
    this.body.setVelocity(flurryElapsed < 980 ? this.facing * 55 : 0, 0);

    while (
      this.superFlurryDone < SKILL_CONFIG.super.flurryHits &&
      flurryElapsed >= 40 + this.superFlurryDone * 100
    ) {
      const idx = this.superFlurryDone;
      const arcOffsetX = this.facing * (34 + (idx % 3) * 32);
      const arcOffsetY = -44 + ((idx % 3) - 1) * 12;
      this.hitFeel.spawnMotionArc(
        this.x + arcOffsetX,
        this.y + arcOffsetY,
        this.facing,
        usingNunchaku ? "nunchaku1" : idx % 2 === 0 ? "punch3" : "kick",
        usingNunchaku ? 0xfbbf24 : idx % 2 === 0 ? 0x38bdf8 : 0xf97316
      );
      this.audio.playWhoosh(idx % 2 === 0);

      this.pendingSkillHits.push({
        kind: "superFlurry",
        hitIndex: idx,
        isFinisher: false,
        damage: SKILL_CONFIG.super.damagePerHit,
        rangeX: SKILL_CONFIG.super.rangeX,
        rangeY: SKILL_CONFIG.super.rangeY
      });
      this.superFlurryDone += 1;
    }

    if (!this.superFinisherDone && flurryElapsed >= 990) {
      this.superFinisherDone = true;
      this.hitFeel.spawnSuperShockwave(
        this.x + this.facing * 44,
        this.y - 40,
        this.facing,
        usingNunchaku
      );
      this.pendingSkillHits.push({
        kind: "superFinisher",
        hitIndex: SKILL_CONFIG.super.flurryHits,
        isFinisher: true,
        damage: SKILL_CONFIG.super.finisherDamage,
        rangeX: SKILL_CONFIG.super.rangeX,
        rangeY: SKILL_CONFIG.super.rangeY
      });
    }

    if (this.skillElapsedMs >= SKILL_CONFIG.super.totalMs) {
      this.state = "IDLE";
      this.body.setVelocity(0, 0);
    }
  }

  isAttackActive() {
    if (this.state !== "ATTACK" || !this.currentMove) return false;
    return (
      this.attackElapsedMs >= this.effectiveStartupMs &&
      this.attackElapsedMs <= this.effectiveStartupMs + this.effectiveActiveMs
    );
  }

  updateAirborne(delta, now) {
    const dt = delta / 1000;
    this.body.setVelocity(this.knockbackVx, 0);
    this.knockbackVx *= 0.96;

    if (this.z > 0 || this.vz > 0) {
      this.vz -= 780 * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        this.z = 0;
        if (!this.bouncedOnce && Math.abs(this.vz) > 100) {
          this.bouncedOnce = true;
          this.vz = 115;
          this.z = 1;
          this.hitFeel.spawnDustPuff(this.x, this.y, 5);
          this.audio.playKnockdownBounce();
        } else {
          this.vz = 0;
          this.knockbackVx = 0;
        }
      }
    } else if (this.state === "KNOCKDOWN") {
      this.stateTimerMs -= delta;
      if (this.stateTimerMs <= 0) {
        this.state = "IDLE";
        this.wakeupUntil = now + PLAYER_CONFIG.wakeupIframeMs;
      }
    }
  }

  updateVisualPose(now) {
    this.sprite.y = -this.z;
    this.shadow.setScale(Math.max(0.5, 1 - this.z / 160));

    // Procedural pose frame mapping + subtle squash/stretch for 8-frame Hi-Bit sheet
    if (this.state === "ATTACK" && this.currentMove) {
      const inActive = this.isAttackActive();
      const attackFrame = this.currentMove.id.startsWith("nunchaku")
        ? 6
        : this.currentMove.id.includes("kick") ||
            this.currentMove.id === "sweep" ||
            this.currentMove.id === "spinKick" ||
            this.currentMove.id === "dashKick"
          ? 3
          : 2;
      this.sprite.setFrame(inActive ? attackFrame : 0);
      this.sprite.setScale(
        inActive ? this.baseScale * 1.07 : this.baseScale * 0.98,
        inActive ? this.baseScale * 0.96 : this.baseScale * 1.02
      );
      this.sprite.x = inActive ? this.facing * 7 : 0;
      this.sprite.setRotation(inActive ? this.facing * 0.05 : 0);
    } else if (this.state === "GUARD" || this.state === "JUST_GUARD") {
      this.sprite.setFrame(4);
      this.sprite.setScale(this.baseScale * 1.03, this.baseScale * 0.96);
      this.sprite.x = -this.facing * 2;
      this.sprite.setRotation(0);
    } else if (this.state === "HITSTUN" || this.state === "GUARD_BREAK") {
      this.sprite.setFrame(5);
      this.sprite.setScale(this.baseScale);
      this.sprite.x = -this.facing * 3;
      this.sprite.setRotation(0);
    } else if (this.state === "KNOCKDOWN" || this.state === "DEAD") {
      this.sprite.setFrame(5);
      this.sprite.setScale(this.baseScale);
      this.sprite.x = 0;
      this.sprite.setRotation(-this.facing * 1.25);
    } else if (this.state === "EX_SKILL") {
      const spinPhase = Math.floor(this.skillElapsedMs / 70) % 2 === 0 ? 1 : -1;
      const exFrame = this.hasNunchaku() ? (spinPhase > 0 ? 6 : 7) : spinPhase > 0 ? 3 : 7;
      this.sprite.setFrame(exFrame);
      this.sprite.setFlipX(spinPhase < 0);
      this.sprite.setScale(this.baseScale * 1.08, this.baseScale * 0.96);
      this.sprite.x = 0;
      this.sprite.setRotation(spinPhase * 0.08);
    } else if (this.state === "SUPER_ART") {
      if (this.isInSuperFlash()) {
        this.sprite.setFrame(7);
        this.sprite.setFlipX(this.facing < 0);
        this.sprite.setScale(this.baseScale * 1.12);
        this.sprite.x = 0;
        this.sprite.setRotation(0);
      } else {
        const flurrySeq = this.hasNunchaku() ? [6, 7, 3, 6] : [2, 3, 2, 7];
        const frameIdx = flurrySeq[Math.floor(this.skillElapsedMs / 85) % flurrySeq.length];
        this.sprite.setFrame(frameIdx);
        this.sprite.setFlipX(this.facing < 0);
        const pulse = Math.sin(this.skillElapsedMs * 0.06);
        this.sprite.setScale(this.baseScale * (1.06 + pulse * 0.04), this.baseScale * 0.98);
        this.sprite.x = this.facing * (5 + pulse * 3);
        this.sprite.setRotation(this.facing * 0.06);
      }
    } else if (this.state === "DASH") {
      this.sprite.setFrame(1);
      this.sprite.setScale(this.baseScale * 1.04, this.baseScale * 0.96);
      this.sprite.x = 0;
      this.sprite.setRotation(this.facing * 0.08);
    } else {
      this.sprite.setFlipX(this.facing < 0);
      this.sprite.setScale(this.baseScale);
      this.sprite.x = 0;
      this.sprite.setRotation(0);
    }

    // Subtle golden aura & nunchaku indicator when buff is active
    this.nunchakuGraphic.clear();
    if (this.hasNunchaku() && this.isAlive()) {
      const pulse = 0.22 + 0.12 * Math.sin(now * 0.015);
      this.nunchakuGraphic.lineStyle(2, 0xfbbf24, pulse + 0.35);
      this.nunchakuGraphic.strokeEllipse(0, -4, 52, 16);
      if (this.state !== "ATTACK" || !this.currentMove?.id.startsWith("nunchaku")) {
        const handX = this.facing * 16;
        const handY = -44;
        this.nunchakuGraphic.fillStyle(0xfbbf24, pulse);
        this.nunchakuGraphic.fillCircle(handX, handY, 12);
      }
    }

    // Guard / Just Guard / Guard Break visual shield indicator
    this.guardGraphic.clear();
    if (this.state === "GUARD") {
      const isJustWindow = this.isInJustGuardWindow(now);
      const color = isJustWindow ? 0x67e8f9 : 0x38bdf8;
      this.guardGraphic.lineStyle(3, color, isJustWindow ? 0.95 : 0.72);
      const arcStart = this.facing > 0 ? -0.95 : Math.PI - 0.95;
      const arcEnd = this.facing > 0 ? 0.95 : Math.PI + 0.95;
      this.guardGraphic.beginPath();
      this.guardGraphic.arc(this.facing * 10, -44, 30, arcStart, arcEnd, false);
      this.guardGraphic.strokePath();
    } else if (this.state === "GUARD_BREAK") {
      this.guardGraphic.lineStyle(2, 0xf87171, 0.85);
      this.guardGraphic.strokeCircle(0, -48, 24);
    }
  }
}

import Phaser from "phaser";
import { getCharacterConfig } from "../config/charactersConfig.js";
import { ITEM_CONFIG, PLAYER_CONFIG } from "../config/combatConfig.js";
import { EXTENDED_ITEMS } from "../config/stagesConfig.js";

export class Player extends Phaser.GameObjects.Container {
  constructor(scene, x, y, audio, hitFeel, inputManager = null, options = {}) {
    super(scene, x, y);
    this.scene = scene;
    this.audio = audio;
    this.hitFeel = hitFeel;
    this.inputManager = inputManager || scene?.game?.registry?.get("inputManager") || null;

    this.playerIndex = Number(options.playerIndex) || 0;
    this.controlMode = options.controlMode === "cpu" ? "cpu" : "human";
    this.partnerAI = options.partnerAI || null;
    this.charConfig = getCharacterConfig(options.charId);
    this.useAltTint = Boolean(options.useAltTint);
    this.showPlayerTag = Boolean(options.showPlayerTag);

    this.lives = options.lives ?? 3;
    this.livesLost = 0;
    this.respawning = false;
    this.currentInput = null;

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.body.setSize(28, 14);
    this.body.setOffset(-14, -7);
    this.body.setCollideWorldBounds(true);

    this.shadow = scene.add.ellipse(0, 0, 42, 13, 0x020617, 0.55);
    this.playerRing = scene.add.ellipse(0, 0, 48, 16, 0x000000, 0);
    this.playerRing.setVisible(this.showPlayerTag);

    this.baseScale = this.charConfig.baseScale ?? 0.92;
    this.sprite = scene.add.sprite(0, 0, this.charConfig.spriteKey, 0);
    this.sprite.setOrigin(0.5, 0.96);
    this.sprite.setScale(this.baseScale);
    this.sprite.baseTint = this.useAltTint ? this.charConfig.altTint || 0x93c5fd : 0xffffff;
    if (this.sprite.baseTint !== 0xffffff) {
      this.sprite.setTint(this.sprite.baseTint);
    }

    this.nunchakuGraphic = scene.add.graphics();
    this.guardGraphic = scene.add.graphics();
    this.buffGraphic = scene.add.graphics();

    this.playerTag = scene.add
      .text(0, -112, "", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#67e8f9",
        stroke: "#020617",
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setVisible(this.showPlayerTag);

    this.add([
      this.shadow,
      this.playerRing,
      this.sprite,
      this.nunchakuGraphic,
      this.guardGraphic,
      this.buffGraphic,
      this.playerTag
    ]);

    this._refreshPlayerBadge();

    // Combat & resource state from character config
    const stats = this.charConfig.stats;
    this.state = "IDLE";
    this.facing = 1;
    const baseHp = options.maxHealth ?? PLAYER_CONFIG.maxHealth;
    this.maxHealth = Math.max(1, Math.round(baseHp * (stats.hpMult ?? 1)));
    this.health = this.maxHealth;
    this.maxGuard = stats.guardMax ?? PLAYER_CONFIG.maxGuard;
    this.guardGauge = this.maxGuard;
    this.moveSpeedX = stats.moveSpeedX ?? PLAYER_CONFIG.moveSpeedX;
    this.moveSpeedY = stats.moveSpeedY ?? PLAYER_CONFIG.moveSpeedY;
    this.dashSpeedX = stats.dashSpeedX ?? PLAYER_CONFIG.dashSpeedX;
    this.dashDurationMs = stats.dashDurationMs ?? PLAYER_CONFIG.dashDurationMs;
    this.meterGainMult = stats.meterGainMult ?? 1.0;

    this.meter = 0;
    this.maxMeter = PLAYER_CONFIG.maxMeter;

    // Stamina (體力) & exhaustion
    this.maxStamina = PLAYER_CONFIG.maxStamina;
    this.stamina = this.maxStamina;
    this.lastStaminaSpendAt = -9999;
    this.pendingExhaust = false;
    this.lastNoStaminaHintAt = -9999;

    // Dodge roll
    this.dodgeStartAt = -9999;
    this.dodgeVx = 0;
    this.dodgeVy = 0;
    this.perfectDodgeReady = false;

    // Timed pickup buffs
    this.staminaInfiniteMs = 0;
    this.speedBuffMs = 0;
    this.shieldHits = 0;
    this.shieldMs = 0;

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
    this.lastBlinkX = x;
    this.lastBlinkY = y;

    // Z-height physics for knockdowns
    this.z = 0;
    this.vz = 0;
    this.knockbackVx = 0;
    this.bouncedOnce = false;

    this.setDepth(this.y);
  }

  _refreshPlayerBadge() {
    if (!this.playerTag || !this.playerRing) return;
    if (!this.showPlayerTag) {
      this.playerTag.setVisible(false);
      this.playerRing.setVisible(false);
      return;
    }

    const isP1 = this.playerIndex === 0;
    const isCpu = this.controlMode === "cpu";
    const label = isP1 ? "1P" : isCpu ? "CPU" : "2P";
    const hex = isP1 ? "#22d3ee" : isCpu ? "#4ade80" : "#f472b6";
    const colorInt = isP1 ? 0x22d3ee : isCpu ? 0x4ade80 : 0xf472b6;

    this.playerTag.setText(label).setColor(hex).setVisible(true);
    this.playerRing.setStrokeStyle(1.8, colorInt, 0.78).setVisible(true);
  }

  setControlMode(mode, partnerAI = null) {
    this.controlMode = mode === "cpu" ? "cpu" : "human";
    if (partnerAI) {
      this.partnerAI = partnerAI;
    }
    this.bufferedAction = null;
    this._refreshPlayerBadge();
  }

  _rumble(preset) {
    if (this.controlMode === "human") {
      this.inputManager?.rumble(preset, this.playerIndex);
    }
  }

  getControlInput(now, delta = 16, context = null) {
    if (this.controlMode === "cpu" && this.partnerAI) {
      this.currentInput = this.partnerAI.update(delta, now, this, context || {});
      return this.currentInput;
    }
    if (this.inputManager) {
      this.currentInput = this.inputManager.getState(this.playerIndex);
      return this.currentInput;
    }
    this.currentInput = null;
    return null;
  }

  isAlive() {
    return this.state !== "DEAD" && this.health > 0;
  }

  isInvulnerable(now) {
    return (
      this.state === "DEAD" ||
      this.state === "KNOCKDOWN" ||
      this.state === "SUPER_ART" ||
      now < this.wakeupUntil ||
      this.isDodgeInvulnerable(now)
    );
  }

  isDodgeInvulnerable(now) {
    return this.state === "DODGE" && now - this.dodgeStartAt <= PLAYER_CONFIG.dodgeIframeMs;
  }

  /** True while the roll is fresh enough that an attack passing through counts as PERFECT. */
  isInPerfectDodgeWindow(now) {
    return (
      this.state === "DODGE" &&
      this.perfectDodgeReady &&
      now - this.dodgeStartAt <= PLAYER_CONFIG.perfectDodgeWindowMs
    );
  }

  consumePerfectDodge() {
    if (!this.perfectDodgeReady) return false;
    this.perfectDodgeReady = false;
    this.addMeter(Math.round(PLAYER_CONFIG.meterOnPerfectDodge * this.meterGainMult));
    this.stamina = Math.min(this.maxStamina, this.stamina + 25);
    this.hitFeel.spawnFloatingText(this.x, this.y - 92, "PERFECT DODGE!", "parry");
    this.hitFeel.spawnBlinkEffect?.(this.x - this.dodgeVx * 0.12, this.y, this.x, this.y, 0x67e8f9);
    this.audio.playDodge?.(true);
    this._rumble("parry");
    return true;
  }

  hasInfiniteStamina() {
    return this.staminaInfiniteMs > 0;
  }

  hasSpeedBuff() {
    return this.speedBuffMs > 0;
  }

  hasShield() {
    return this.shieldHits > 0 && this.shieldMs > 0;
  }

  /** Returns true if a hit was fully absorbed by the 金鐘罩 shield. */
  tryAbsorbWithShield() {
    if (!this.hasShield()) return false;
    this.shieldHits -= 1;
    if (this.shieldHits <= 0) {
      this.shieldMs = 0;
    }
    this.hitFeel.flashEntity(this.sprite, 0xfde047, 120);
    this.hitFeel.spawnCycloneRing(this.x, this.y - 44, 46, true);
    this.hitFeel.spawnFloatingText(
      this.x,
      this.y - 88,
      this.shieldHits > 0 ? `金鐘罩! 剩 ${this.shieldHits}` : "金鐘罩 碎裂!",
      "buff"
    );
    this.audio.playJustGuard();
    this._rumble("medium");
    return true;
  }

  applyItemBuff(type) {
    if (type === "staminaDrink") {
      this.stamina = this.maxStamina;
      this.staminaInfiniteMs = EXTENDED_ITEMS.staminaDrink.durationMs;
      if (this.state === "EXHAUSTED") {
        this.state = "IDLE";
      }
      this.pendingExhaust = false;
    } else if (type === "speedShoes") {
      this.speedBuffMs = EXTENDED_ITEMS.speedShoes.durationMs;
    } else if (type === "shield") {
      this.shieldHits = EXTENDED_ITEMS.shield.hits;
      this.shieldMs = EXTENDED_ITEMS.shield.durationMs;
    }
  }

  _staminaCostForMove(move) {
    if (Number.isFinite(move.staminaCost)) return move.staminaCost;
    const table = PLAYER_CONFIG.staminaCostByType;
    let cost = table[move.sfxType] ?? 8;
    if (move.lungeVx) cost += 2;
    return cost;
  }

  /** Spend stamina; returns false (and shows a hint) when the action can't be afforded. */
  _spendStamina(cost, now, { allowOverdraw = false } = {}) {
    if (this.hasInfiniteStamina() || cost <= 0) return true;
    if (this.stamina <= 0 || (!allowOverdraw && this.stamina < cost)) {
      if (now - this.lastNoStaminaHintAt > 700) {
        this.lastNoStaminaHintAt = now;
        this.hitFeel.spawnFloatingText(this.x, this.y - 96, "體力不足!", "guardBreak");
        this.audio.playWarningTick?.();
      }
      return false;
    }
    this.stamina = Math.max(0, this.stamina - cost);
    this.lastStaminaSpendAt = now;
    if (this.stamina <= 0) {
      this.pendingExhaust = true;
    }
    return true;
  }

  enterExhausted() {
    this.pendingExhaust = false;
    this.state = "EXHAUSTED";
    this.stateTimerMs = PLAYER_CONFIG.exhaustedDurationMs;
    this.currentMove = null;
    this.bufferedAction = null;
    this.body.setVelocity(0, 0);
    this.hitFeel.spawnFloatingText(this.x, this.y - 96, "體力耗盡! 喘息中…", "guardBreak");
    this.audio.playExhausted?.();
    this._rumble("light");
  }

  _canStartDodge() {
    return (
      this.state === "IDLE" ||
      this.state === "WALK" ||
      this.state === "GUARD" ||
      this.state === "DASH" ||
      (this.state === "ATTACK" &&
        this.currentMove &&
        this.attackElapsedMs >= this.effectiveStartupMs + this.effectiveActiveMs)
    );
  }

  startDodge(now, input) {
    const cost = Math.round(
      PLAYER_CONFIG.dodgeStaminaCost *
        (this.hasSpeedBuff() ? EXTENDED_ITEMS.speedShoes.dodgeCostMult : 1)
    );
    if (!this._spendStamina(cost, now)) return false;

    const dirX = Math.abs(input?.moveX || 0) > 0.25 ? Math.sign(input.moveX) : 0;
    let dirY = Math.abs(input?.moveY || 0) > 0.35 ? Math.sign(input.moveY) : 0;
    if (dirX === 0 && dirY === 0) {
      // Neutral dodge: sidestep out of the current lane toward the arena centre
      // (beats charges and laser lanes; a backward roll would get run down by a rush)
      const bounds = this.scene.physics?.world?.bounds;
      const midY = bounds ? bounds.y + bounds.height / 2 : 395;
      dirY = this.y <= midY ? 1 : -1;
    }
    const speedMult = this.hasSpeedBuff() ? 1.12 : 1;
    this.dodgeVx = dirX * PLAYER_CONFIG.dodgeSpeedX * speedMult;
    this.dodgeVy = dirY * PLAYER_CONFIG.dodgeSpeedY * speedMult;
    if (dirX !== 0 && dirY !== 0) {
      this.dodgeVx *= 0.8;
      this.dodgeVy *= 0.8;
    }

    this.state = "DODGE";
    this.dodgeStartAt = now;
    this.perfectDodgeReady = true;
    this.stateTimerMs = PLAYER_CONFIG.dodgeDurationMs;
    this.currentMove = null;
    this.bufferedAction = null;
    this.body.setVelocity(this.dodgeVx, this.dodgeVy);
    this.hitFeel.spawnDustPuff(this.x, this.y, 4);
    this.audio.playDodge?.(false);
    this._rumble("light");
    return true;
  }

  isInSuperFlash() {
    const flashMs = this.charConfig?.superArt?.flashMs ?? 350;
    return this.state === "SUPER_ART" && this.skillElapsedMs < flashMs;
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

  respawnInPlace(now = 0, spawnPos = null) {
    if (spawnPos) {
      this.setPosition(spawnPos.x, spawnPos.y);
    }
    this.health = this.maxHealth;
    this.guardGauge = this.maxGuard;
    this.stamina = this.maxStamina;
    this.pendingExhaust = false;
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

  handleInput(now, delta, context) {
    if (!this.isAlive()) return;

    const input = this.getControlInput(now, delta, context);
    const jp = input?.justPressed || {};

    if (
      this.controlMode === "human" &&
      (jp.punch || jp.kick || jp.ex || jp.super || jp.dash || jp.dodge)
    ) {
      this.audio.unlock();
    }

    // Dodge roll: dedicated button, or Guard + Dash / Guard + double-tap
    const guardHeldNow = Boolean(input?.guardHeld);
    const wantsDodge =
      jp.dodge || (guardHeldNow && (jp.dash || jp.dashLeft || jp.dashRight));
    if (wantsDodge && this._canStartDodge()) {
      const dodgeInput = { moveX: input?.moveX || 0, moveY: input?.moveY || 0 };
      if (jp.dashLeft && !jp.dodge) dodgeInput.moveX = -1;
      if (jp.dashRight && !jp.dodge) dodgeInput.moveX = 1;
      if (this.startDodge(now, dodgeInput)) {
        return;
      }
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
        this._rumble("light");
        return;
      }
      if (jp.dashLeft) {
        this.lastTapDir = 0;
        this.startDash(-1);
        this._rumble("light");
        return;
      }
      if (jp.dashRight) {
        this.lastTapDir = 0;
        this.startDash(1);
        this._rumble("light");
        return;
      }
      if (jp.left) {
        if (this.lastTapDir === -1 && now - this.lastTapAt <= PLAYER_CONFIG.dashDoubleTapWindowMs) {
          this.lastTapDir = 0;
          this.startDash(-1);
          this._rumble("light");
          return;
        }
        this.lastTapDir = -1;
        this.lastTapAt = now;
      } else if (jp.right) {
        if (this.lastTapDir === 1 && now - this.lastTapAt <= PLAYER_CONFIG.dashDoubleTapWindowMs) {
          this.lastTapDir = 0;
          this.startDash(1);
          this._rumble("light");
          return;
        }
        this.lastTapDir = 1;
        this.lastTapAt = now;
      }
    }
  }

  startDash(dir) {
    if (!this._spendStamina(PLAYER_CONFIG.dashStaminaCost, this.scene.time.now)) return;
    this.state = "DASH";
    this.dashDir = dir;
    this.facing = dir;
    this.sprite.setFlipX(dir < 0);
    this.stateTimerMs = this.dashDurationMs;
    this.body.setVelocity(dir * this.dashSpeedX, 0);
    this.hitFeel.spawnDustPuff(this.x - dir * 10, this.y, 4);
    this.audio.playWhoosh(false);
  }

  _resolveAttackFrame(move) {
    if (Number.isFinite(move.attackFrame)) return move.attackFrame;
    if (move.id.startsWith("nunchaku")) return 6;
    if (move.id.toLowerCase().includes("kick") || move.id.toLowerCase().includes("sweep")) return 3;
    return 2;
  }

  startAttack(moveId) {
    const move = this.charConfig.moves?.[moveId];
    if (!move) return;
    // Attacks may overdraw the last bit of stamina, which then exhausts after the swing.
    if (!this._spendStamina(this._staminaCostForMove(move), this.scene.time.now, { allowOverdraw: true })) {
      this.bufferedAction = null;
      if (this.state === "ATTACK") {
        this.currentMove = null;
        this.state = "IDLE";
        this.body.setVelocity(0, 0);
      }
      return;
    }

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
    this.sprite.setFrame(this._resolveAttackFrame(move));

    const lunge = move.lungeVx || 26;
    this.body.setVelocity(this.facing * lunge, 0);
    this.audio.playWhoosh(
      move.sfxType === "heavy" || move.sfxType === "finisher" || move.sfxType === "nunchakuFinisher"
    );
  }

  tryTriggerSkillFromBuffer(now) {
    if (!this.bufferedAction || now > this.bufferExpiresAt) return false;
    const superCost = this.charConfig.superArt?.cost ?? 200;
    const exCost = this.charConfig.exSkill?.cost ?? 100;
    if (this.bufferedAction === "super" && this.meter >= superCost) {
      this.bufferedAction = null;
      this.startSuperArt(now);
      return true;
    }
    if (this.bufferedAction === "ex" && this.meter >= exCost) {
      this.bufferedAction = null;
      this.startExSkill(now);
      return true;
    }
    return false;
  }

  startExSkill(now) {
    const exCfg = this.charConfig.exSkill;
    if (!exCfg || this.meter < exCfg.cost) return;
    this.meter -= exCfg.cost;
    this.state = "EX_SKILL";
    this.currentMove = null;
    this.bufferedAction = null;
    this.wakeupUntil = Math.max(this.wakeupUntil, now + (exCfg.iframeMs || 300));
    this.skillElapsedMs = 0;
    this.skillTicksDone = 0;
    this.pendingSkillHits = [];
    this.lastBlinkX = this.x;
    this.lastBlinkY = this.y;
    this.body.setVelocity(0, 0);
    this.sprite.anims.stop();
    this.sprite.setFrame(7);

    const skillName = this.hasNunchaku() ? exCfg.nunchakuName : exCfg.name;
    this.hitFeel.spawnFloatingText(
      this.x,
      this.y - 92,
      skillName,
      this.hasNunchaku() ? "buff" : "parry"
    );
    this.audio.playExSkill();
    this._rumble("medium");
  }

  startSuperArt(now) {
    const superCfg = this.charConfig.superArt;
    if (!superCfg || this.meter < superCfg.cost) return;
    this.meter -= superCfg.cost;
    this.state = "SUPER_ART";
    this.currentMove = null;
    this.bufferedAction = null;
    this.wakeupUntil = Math.max(this.wakeupUntil, now + (superCfg.totalMs || 1500));
    this.skillElapsedMs = 0;
    this.superFlurryDone = 0;
    this.superFinisherDone = false;
    this.pendingSkillHits = [];
    this.lastBlinkX = this.x;
    this.lastBlinkY = this.y;
    this.body.setVelocity(0, 0);
    this.sprite.anims.stop();
    this.sprite.setFrame(7);

    const title = this.hasNunchaku() ? superCfg.nunchakuName : superCfg.name;
    this.hitFeel.clearHitstop();
    this.hitFeel.playSuperFlashOverlay(
      this.x,
      this.y - 44,
      title,
      superCfg.flashMs || 350,
      this.charConfig.accentColor || 0xfacc15
    );
    this.audio.playSuperFlash();
    this._rumble("super");
  }

  consumeBufferedAction(now) {
    if (!this.bufferedAction || now > this.bufferExpiresAt) {
      this.bufferedAction = null;
      return null;
    }
    if (this.bufferedAction === "ex" || this.bufferedAction === "super") {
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
    this.addMeter(Math.round(PLAYER_CONFIG.meterOnJustGuard * this.meterGainMult));
    this.hitFeel.flashEntity(this.sprite, 0x67e8f9, 130);
    this.hitFeel.spawnHitSparks(this.x + this.facing * 20, this.y - 46, this.facing, "parry");
    this.hitFeel.spawnFloatingText(this.x, this.y - 84, "JUST GUARD!", "parry");
    this.audio.playJustGuard();
    this._rumble("parry");
  }

  triggerGuardBreak() {
    this.state = "GUARD_BREAK";
    this.stateTimerMs = PLAYER_CONFIG.guardBreakDurationMs;
    this.guardGauge = 0;
    this.body.setVelocity(-this.facing * 90, 0);
    this.hitFeel.flashEntity(this.sprite, 0xf87171, 200);
    this.hitFeel.spawnFloatingText(this.x, this.y - 84, "GUARD BREAK!", "guardBreak");
    this.audio.playGuardBreak();
    this._rumble("heavy");
  }

  takeDirectHit(damage, dirX, knockdown = false, now = 0) {
    if (!this.isAlive()) return;
    this.health = Math.max(0, this.health - damage);
    this.addMeter(Math.round(PLAYER_CONFIG.meterOnDamaged * this.meterGainMult));
    this.hitFeel.resetCombo();
    this.hitFeel.flashEntity(this.sprite, 0xff7777, 160);
    this.hitFeel.spawnFloatingText(this.x, this.y - 78, `-${damage}`, "damage");
    this._rumble("damage");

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
    this.addMeter(Math.round(PLAYER_CONFIG.meterOnGuard * this.meterGainMult));
    this.hitFeel.spawnHitSparks(this.x + this.facing * 18, this.y - 44, this.facing, "guard");
    this.hitFeel.spawnFloatingText(
      this.x,
      this.y - 76,
      chipDamage > 0 ? `GUARD -${chipDamage}` : "GUARD",
      "chip"
    );
    this.audio.playGuard();

    if (this.guardGauge <= 0) {
      this.triggerGuardBreak();
    } else {
      this.body.setVelocity(dirX * 95, 0);
    }
  }

  update(delta, now, context = null) {
    this.handleInput(now, delta, context);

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

    // Timed pickup buffs
    if (this.staminaInfiniteMs > 0) this.staminaInfiniteMs = Math.max(0, this.staminaInfiniteMs - delta);
    if (this.speedBuffMs > 0) this.speedBuffMs = Math.max(0, this.speedBuffMs - delta);
    if (this.shieldMs > 0) {
      this.shieldMs = Math.max(0, this.shieldMs - delta);
      if (this.shieldMs <= 0) this.shieldHits = 0;
    }

    // Stamina regeneration (faster when standing still, slower while guarding)
    if (this.isAlive() && this.stamina < this.maxStamina) {
      if (this.state === "EXHAUSTED") {
        this.stamina = Math.min(
          this.maxStamina,
          this.stamina + ((PLAYER_CONFIG.exhaustedRecoverTo * 1000) / PLAYER_CONFIG.exhaustedDurationMs) * (delta / 1000)
        );
      } else if (now - this.lastStaminaSpendAt >= PLAYER_CONFIG.staminaRegenDelayMs) {
        let mult = 1;
        if (this.state === "IDLE") mult = PLAYER_CONFIG.staminaIdleRegenMult;
        else if (this.state === "GUARD") mult = PLAYER_CONFIG.staminaGuardRegenMult;
        else if (this.state === "ATTACK" || this.state === "DODGE" || this.state === "DASH") mult = 0;
        this.stamina = Math.min(
          this.maxStamina,
          this.stamina + (PLAYER_CONFIG.staminaRegenPerSec * mult * delta) / 1000
        );
      }
    }

    // Guard gauge auto-regeneration when not guarding or broken
    if (this.state !== "GUARD" && this.state !== "GUARD_BREAK" && this.isAlive()) {
      if (
        now - this.guardReleasedAt >= PLAYER_CONFIG.guardRegenDelayMs &&
        this.guardGauge < this.maxGuard
      ) {
        this.guardGauge = Math.min(
          this.maxGuard,
          this.guardGauge + (PLAYER_CONFIG.guardRegenPerSec * delta) / 1000
        );
      }
    }

    // Wakeup / EX invulnerability blink (skip blink during Super Art dramatic pose)
    if (now < this.wakeupUntil && this.isAlive() && this.state !== "SUPER_ART") {
      this.sprite.setAlpha(Math.floor(now / 65) % 2 === 0 ? 0.45 : 1);
    } else if (this.state !== "DEAD") {
      this.sprite.setAlpha(1);
    }

    const guardHeld = Boolean(this.currentInput?.guardHeld);
    const starters = this.charConfig.starterMoves;

    switch (this.state) {
      case "IDLE":
      case "WALK": {
        if (this.pendingExhaust) {
          this.enterExhausted();
          break;
        }
        if (this.tryTriggerSkillFromBuffer(now)) {
          break;
        }
        if (guardHeld && this.guardGauge > 0) {
          this.enterGuard(now);
          break;
        }
        const buffered = this.consumeBufferedAction(now);
        if (buffered === "punch") {
          this.startAttack(this.hasNunchaku() ? starters.nunchaku : starters.punch);
          break;
        }
        if (buffered === "kick") {
          this.startAttack(starters.kick);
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
          this.startAttack(starters.dashPunch);
          break;
        }
        if (buffered === "kick") {
          this.startAttack(starters.dashKick);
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

      case "DODGE": {
        this.stateTimerMs -= delta;
        const t = 1 - Math.max(0, this.stateTimerMs) / PLAYER_CONFIG.dodgeDurationMs;
        const ease = t < 0.6 ? 1 : Math.max(0, 1 - (t - 0.6) / 0.4);
        this.body.setVelocity(this.dodgeVx * ease, this.dodgeVy * ease);
        if (this.stateTimerMs <= 0) {
          this.perfectDodgeReady = false;
          this.body.setVelocity(0, 0);
          this.state = "IDLE";
        }
        break;
      }

      case "EXHAUSTED": {
        this.stateTimerMs -= delta;
        const { moveX = 0, moveY = 0 } = this.currentInput || {};
        const slow = PLAYER_CONFIG.exhaustedMoveMult;
        this.body.setVelocity(moveX * this.moveSpeedX * slow, moveY * this.moveSpeedY * slow);
        if (Math.abs(moveX) > 0.2) {
          this.facing = moveX > 0 ? 1 : -1;
        }
        if (this.stateTimerMs <= 0) {
          this.stamina = Math.max(this.stamina, PLAYER_CONFIG.exhaustedRecoverTo);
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
    const { moveX, moveY } = this.currentInput || { moveX: 0, moveY: 0 };

    const mag = Math.hypot(moveX, moveY);
    if (mag > 0.05) {
      this.state = "WALK";
      const nx = mag > 1 ? moveX / mag : moveX;
      const ny = mag > 1 ? moveY / mag : moveY;
      const speedMult = this.hasSpeedBuff() ? EXTENDED_ITEMS.speedShoes.moveMult : 1;
      this.body.setVelocity(nx * this.moveSpeedX * speedMult, ny * this.moveSpeedY * speedMult);
      if (Math.abs(nx) > 0.12) {
        this.facing = nx > 0 ? 1 : -1;
        this.sprite.setFlipX(this.facing < 0);
      }
      this.sprite.anims.play(this.charConfig.walkAnimKey, true);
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

    // Spawn motion arc / chi wave right as active hitbox begins
    if (!this.attackSwingShown && this.attackElapsedMs >= this.effectiveStartupMs) {
      this.attackSwingShown = true;
      if (move.vfx === "chiWave") {
        this.hitFeel.spawnChiWave?.(
          this.x,
          this.y,
          this.facing,
          move.rangeX,
          move.trailColor || 0xa855f7
        );
      } else {
        this.hitFeel.spawnMotionArc(
          this.x + this.facing * 24,
          this.y - 44,
          this.facing,
          move.id,
          move.trailColor
        );
      }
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
      if (this.pendingExhaust) {
        this.enterExhausted();
      }
    }
  }

  updateExSkill(delta) {
    this.skillElapsedMs += delta;
    const exCfg = this.charConfig.exSkill;
    const usingNunchaku = this.hasNunchaku();
    const rangeX = usingNunchaku ? exCfg.nunchakuRangeX : exCfg.rangeX;
    const rangeY = usingNunchaku ? exCfg.nunchakuRangeY : exCfg.rangeY;

    switch (exCfg.behavior) {
      case "earthSlam": {
        this.body.setVelocity(0, 0);
        const tickTimes = exCfg.tickTimes || [70, 310];
        const damages = exCfg.damages || [26, 34];
        while (
          this.skillTicksDone < tickTimes.length &&
          this.skillElapsedMs >= tickTimes[this.skillTicksDone]
        ) {
          const idx = this.skillTicksDone;
          const isLast = idx === tickTimes.length - 1;
          this.hitFeel.spawnGroundSlamWave?.(
            this.x,
            this.y,
            usingNunchaku ? 0xfbbf24 : 0xf97316,
            isLast ? 1.25 : 0.95
          );
          this.audio.playBossSlam();
          this.pendingSkillHits.push({
            kind: "ex",
            shape: "radial",
            tickIndex: idx,
            isFinisher: isLast,
            damage: damages[idx] ?? 26,
            rangeX,
            rangeY,
            breaksArmor: true,
            knockbackVx: isLast ? 340 : 120,
            launchVz: isLast ? 240 : 110,
            knockdown: isLast,
            bowlingDamage: isLast ? 12 : 0,
            hitstopMs: isLast ? 95 : 55,
            shake: { intensity: isLast ? 9 : 7, duration: isLast ? 210 : 150 }
          });
          this.skillTicksDone += 1;
        }
        break;
      }

      case "blinkDash": {
        const dashActive = this.skillElapsedMs < exCfg.durationMs - 60;
        this.body.setVelocity(dashActive ? this.facing * 420 : 0, 0);
        while (
          this.skillTicksDone < exCfg.ticks &&
          this.skillElapsedMs >= this.skillTicksDone * exCfg.tickIntervalMs
        ) {
          const idx = this.skillTicksDone;
          const isLast = idx === exCfg.ticks - 1;
          this.hitFeel.spawnBlinkEffect?.(
            this.lastBlinkX,
            this.lastBlinkY,
            this.x,
            this.y,
            usingNunchaku ? 0xfbbf24 : 0xec4899
          );
          this.lastBlinkX = this.x;
          this.lastBlinkY = this.y;
          this.hitFeel.spawnMotionArc(
            this.x + this.facing * 26,
            this.y - 42,
            this.facing,
            usingNunchaku ? "nunchaku1" : idx % 2 === 0 ? "r_kick2" : "r_punch3",
            usingNunchaku ? 0xfbbf24 : idx % 2 === 0 ? 0xec4899 : 0x22d3ee
          );
          this.audio.playWhoosh(isLast);
          this.pendingSkillHits.push({
            kind: "ex",
            shape: "corridor",
            tickIndex: idx,
            isFinisher: isLast,
            damage: exCfg.damagePerTick,
            rangeX,
            rangeY,
            knockbackVx: isLast ? 290 : 35,
            launchVz: isLast ? 215 : 40,
            knockdown: isLast,
            bowlingDamage: isLast ? 8 : 0,
            hitstopMs: isLast ? 75 : 32,
            shake: { intensity: isLast ? 7 : 3, duration: isLast ? 140 : 75 }
          });
          this.skillTicksDone += 1;
        }
        break;
      }

      case "chiBeam": {
        this.body.setVelocity(0, 0);
        while (
          this.skillTicksDone < exCfg.ticks &&
          this.skillElapsedMs >= this.skillTicksDone * exCfg.tickIntervalMs
        ) {
          const idx = this.skillTicksDone;
          const isLast = idx === exCfg.ticks - 1;
          if (idx === 0 || idx === 3) {
            this.hitFeel.spawnChiBeam?.(
              this.x,
              this.y,
              this.facing,
              rangeX,
              usingNunchaku ? 0xfbbf24 : 0xa855f7
            );
          }
          this.pendingSkillHits.push({
            kind: "ex",
            shape: "forward",
            tickIndex: idx,
            isFinisher: isLast,
            damage: exCfg.damagePerTick,
            rangeX,
            rangeY,
            knockbackVx: isLast ? 300 : 28,
            launchVz: isLast ? 185 : 30,
            knockdown: isLast,
            bowlingDamage: isLast ? 10 : 0,
            hitstopMs: isLast ? 75 : 32,
            shake: { intensity: isLast ? 7 : 4, duration: isLast ? 150 : 80 }
          });
          this.skillTicksDone += 1;
        }
        break;
      }

      case "cyclone":
      default: {
        this.body.setVelocity(0, 0);
        while (
          this.skillTicksDone < exCfg.ticks &&
          this.skillElapsedMs >= this.skillTicksDone * exCfg.tickIntervalMs
        ) {
          this.hitFeel.spawnCycloneRing(this.x, this.y - 40, usingNunchaku ? 88 : 70, usingNunchaku);
          this.pendingSkillHits.push({
            kind: "ex",
            shape: "radial",
            tickIndex: this.skillTicksDone,
            isFinisher: this.skillTicksDone === exCfg.ticks - 1,
            damage: exCfg.damagePerTick,
            rangeX,
            rangeY
          });
          this.skillTicksDone += 1;
        }
        break;
      }
    }

    if (this.skillElapsedMs >= exCfg.durationMs) {
      this.state = "IDLE";
      this.body.setVelocity(0, 0);
    }
  }

  updateSuperArt(delta) {
    this.skillElapsedMs += delta;
    const superCfg = this.charConfig.superArt;
    const flashMs = superCfg.flashMs ?? 350;

    if (this.skillElapsedMs < flashMs) {
      this.body.setVelocity(0, 0);
      return;
    }

    const flurryElapsed = this.skillElapsedMs - flashMs;
    const usingNunchaku = this.hasNunchaku();

    switch (superCfg.behavior) {
      case "titanMeteor": {
        this.body.setVelocity(flurryElapsed < 960 ? this.facing * 85 : 0, 0);
        const slamHits = superCfg.slamHits || 5;
        while (this.superFlurryDone < slamHits && flurryElapsed >= 60 + this.superFlurryDone * 195) {
          const idx = this.superFlurryDone;
          this.hitFeel.spawnGroundSlamWave?.(
            this.x + this.facing * 18,
            this.y,
            usingNunchaku ? 0xfbbf24 : 0xf97316,
            1.1
          );
          this.audio.playBossSlam();
          this.pendingSkillHits.push({
            kind: "superFlurry",
            shape: "radial",
            hitIndex: idx,
            isFinisher: false,
            damage: superCfg.damagePerSlam || 22,
            rangeX: superCfg.rangeX || 175,
            rangeY: superCfg.rangeY || 68,
            breaksArmor: true,
            knockbackVx: 36,
            launchVz: 70
          });
          this.superFlurryDone += 1;
        }

        if (!this.superFinisherDone && flurryElapsed >= 1020) {
          this.superFinisherDone = true;
          this.hitFeel.spawnGroundSlamWave?.(
            this.x,
            this.y,
            usingNunchaku ? 0xfbbf24 : 0xef4444,
            1.55
          );
          this.audio.playBossSlam();
          this.pendingSkillHits.push({
            kind: "superFinisher",
            shape: "radial",
            hitIndex: slamHits,
            isFinisher: true,
            damage: superCfg.finisherDamage || 56,
            rangeX: superCfg.finisherRangeX || 240,
            rangeY: superCfg.finisherRangeY || 85,
            breaksArmor: true,
            knockbackVx: 400,
            launchVz: 280,
            knockdown: true,
            bowlingDamage: 16
          });
        }
        break;
      }

      case "phantomBlitz": {
        const zigVx = flurryElapsed < 940 ? this.facing * 125 : 0;
        this.body.setVelocity(zigVx, 0);
        const hits = superCfg.flurryHits || 14;
        while (this.superFlurryDone < hits && flurryElapsed >= 30 + this.superFlurryDone * 68) {
          const idx = this.superFlurryDone;
          const arcOffsetX = this.facing * (32 + (idx % 4) * 34);
          const arcOffsetY = -44 + ((idx % 3) - 1) * 14;
          if (idx % 2 === 0) {
            this.hitFeel.spawnBlinkEffect?.(
              this.lastBlinkX,
              this.lastBlinkY,
              this.x,
              this.y,
              usingNunchaku ? 0xfbbf24 : 0xec4899
            );
            this.lastBlinkX = this.x;
            this.lastBlinkY = this.y;
          }
          this.hitFeel.spawnMotionArc(
            this.x + arcOffsetX,
            this.y + arcOffsetY,
            this.facing,
            usingNunchaku ? "nunchaku1" : idx % 2 === 0 ? "r_kick2" : "r_punch4",
            usingNunchaku ? 0xfbbf24 : idx % 2 === 0 ? 0xec4899 : 0x22d3ee
          );
          this.audio.playWhoosh(idx % 3 === 0);
          this.pendingSkillHits.push({
            kind: "superFlurry",
            shape: "forward",
            hitIndex: idx,
            isFinisher: false,
            damage: superCfg.damagePerHit || 8,
            rangeX: superCfg.rangeX || 260,
            rangeY: superCfg.rangeY || 66,
            knockbackVx: 14,
            launchVz: 45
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
            shape: "forward",
            hitIndex: hits,
            isFinisher: true,
            damage: superCfg.finisherDamage || 44,
            rangeX: superCfg.rangeX || 260,
            rangeY: superCfg.rangeY || 66,
            knockbackVx: 360,
            launchVz: 265,
            knockdown: true,
            bowlingDamage: 14
          });
        }
        break;
      }

      case "novaStorm": {
        this.body.setVelocity(0, 0);
        const pulses = superCfg.pulses || 8;
        while (this.superFlurryDone < pulses && flurryElapsed >= 45 + this.superFlurryDone * 115) {
          const idx = this.superFlurryDone;
          this.hitFeel.spawnAstralNova?.(this.x, this.y, false);
          this.audio.playWhoosh(idx % 2 === 0);
          this.pendingSkillHits.push({
            kind: "superFlurry",
            shape: "radial",
            hitIndex: idx,
            isFinisher: false,
            damage: superCfg.damagePerPulse || 12,
            rangeX: superCfg.rangeX || 255,
            rangeY: superCfg.rangeY || 96,
            knockbackVx: 18,
            launchVz: 45
          });
          this.superFlurryDone += 1;
        }

        if (!this.superFinisherDone && flurryElapsed >= 1000) {
          this.superFinisherDone = true;
          this.hitFeel.spawnAstralNova?.(this.x, this.y, true);
          this.audio.playBossSlam();
          this.pendingSkillHits.push({
            kind: "superFinisher",
            shape: "radial",
            hitIndex: pulses,
            isFinisher: true,
            damage: superCfg.finisherDamage || 48,
            rangeX: superCfg.rangeX || 255,
            rangeY: superCfg.rangeY || 96,
            breaksArmor: true,
            knockbackVx: 380,
            launchVz: 265,
            knockdown: true,
            bowlingDamage: 14
          });
        }
        break;
      }

      case "flurry":
      default: {
        this.body.setVelocity(flurryElapsed < 980 ? this.facing * 55 : 0, 0);
        const flurryHits = superCfg.flurryHits || 9;
        while (
          this.superFlurryDone < flurryHits &&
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
            shape: "forward",
            hitIndex: idx,
            isFinisher: false,
            damage: superCfg.damagePerHit,
            rangeX: superCfg.rangeX,
            rangeY: superCfg.rangeY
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
            shape: "forward",
            hitIndex: flurryHits,
            isFinisher: true,
            damage: superCfg.finisherDamage,
            rangeX: superCfg.rangeX,
            rangeY: superCfg.rangeY
          });
        }
        break;
      }
    }

    if (this.skillElapsedMs >= (superCfg.totalMs || 1500)) {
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
    if (this.playerTag && this.showPlayerTag) {
      this.playerTag.y = -112 - this.z;
    }

    if (this.state === "ATTACK" && this.currentMove) {
      const inActive = this.isAttackActive();
      const attackFrame = this._resolveAttackFrame(this.currentMove);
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
      const behavior = this.charConfig.exSkill?.behavior;
      if (behavior === "chiBeam" || behavior === "earthSlam") {
        this.sprite.setFrame(7);
        this.sprite.setFlipX(this.facing < 0);
        this.sprite.setScale(this.baseScale * 1.08, this.baseScale * 0.96);
        this.sprite.x = this.facing * 4;
        this.sprite.setRotation(0);
      } else {
        const spinPhase = Math.floor(this.skillElapsedMs / 70) % 2 === 0 ? 1 : -1;
        const exFrame = this.hasNunchaku() ? (spinPhase > 0 ? 6 : 7) : spinPhase > 0 ? 3 : 7;
        this.sprite.setFrame(exFrame);
        this.sprite.setFlipX(behavior === "blinkDash" ? this.facing < 0 : spinPhase < 0);
        this.sprite.setScale(this.baseScale * 1.08, this.baseScale * 0.96);
        this.sprite.x = 0;
        this.sprite.setRotation(behavior === "blinkDash" ? this.facing * 0.1 : spinPhase * 0.08);
      }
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
    } else if (this.state === "DODGE") {
      const t = 1 - Math.max(0, this.stateTimerMs) / PLAYER_CONFIG.dodgeDurationMs;
      const rollDir = this.dodgeVx !== 0 ? Math.sign(this.dodgeVx) : this.facing;
      this.sprite.setFrame(5);
      this.sprite.setFlipX(this.facing < 0);
      this.sprite.setScale(this.baseScale * 1.02, this.baseScale * (0.78 + 0.18 * Math.abs(Math.cos(t * Math.PI))));
      this.sprite.x = 0;
      this.sprite.setRotation(rollDir * t * Math.PI * 2 * (this.dodgeVx !== 0 ? 1 : 0));
      this.sprite.setAlpha(this.isDodgeInvulnerable(now) ? 0.55 : 0.9);
    } else if (this.state === "EXHAUSTED") {
      const pant = Math.sin(now * 0.02);
      this.sprite.setFrame(5);
      this.sprite.setFlipX(this.facing < 0);
      this.sprite.setScale(this.baseScale * (1 + pant * 0.02), this.baseScale * (0.95 - pant * 0.025));
      this.sprite.x = 0;
      this.sprite.setRotation(this.facing * 0.12);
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

    // Pickup buff auras, exhaustion sweat & low-stamina warning
    const bg = this.buffGraphic;
    bg.clear();
    if (!this.isAlive()) return;
    if (this.hasShield()) {
      const pulse = 0.35 + 0.2 * Math.sin(now * 0.01);
      bg.lineStyle(2, 0xfde047, pulse + 0.3);
      bg.strokeEllipse(0, -46 - this.z, 70, 98);
      bg.fillStyle(0xfde047, pulse * 0.18);
      bg.fillEllipse(0, -46 - this.z, 70, 98);
    }
    if (this.hasSpeedBuff()) {
      const flick = Math.floor(now / 70) % 2;
      bg.fillStyle(0xf97316, 0.75);
      bg.fillTriangle(-this.facing * 14, -4, -this.facing * (30 + flick * 6), -8, -this.facing * 14, -12);
      bg.fillStyle(0xfacc15, 0.85);
      bg.fillTriangle(-this.facing * 12, -6, -this.facing * (22 + flick * 4), -8, -this.facing * 12, -10);
    }
    if (this.hasInfiniteStamina()) {
      bg.lineStyle(1.5, 0x60a5fa, 0.6 + 0.3 * Math.sin(now * 0.02));
      bg.strokeEllipse(0, -2, 58, 18);
    }
    if (this.state === "EXHAUSTED") {
      const drip = (now % 600) / 600;
      bg.fillStyle(0x93c5fd, 1 - drip);
      bg.fillCircle(this.facing * 14, -96 + drip * 18, 3);
      bg.fillCircle(-this.facing * 10, -100 + ((drip + 0.5) % 1) * 18, 2.5);
    } else if (!this.hasInfiniteStamina() && this.stamina < this.maxStamina * 0.25) {
      const blink = Math.floor(now / 160) % 2 === 0;
      if (blink) {
        bg.fillStyle(0xf97316, 0.9);
        bg.fillRect(-16, -108 - this.z, 32 * (this.stamina / this.maxStamina) / 0.25, 3);
      }
    }
  }
}

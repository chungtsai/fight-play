import { GAME_HEIGHT, GAME_WIDTH, getComboRank } from "../config/combatConfig.js";

const FLOAT_STYLES = {
  damage: { fontSize: "19px", color: "#f8fafc", stroke: "#0f172a", strokeThickness: 4 },
  crit: { fontSize: "24px", color: "#facc15", stroke: "#7c2d12", strokeThickness: 5 },
  counter: { fontSize: "22px", color: "#fb923c", stroke: "#431407", strokeThickness: 5 },
  parry: { fontSize: "20px", color: "#67e8f9", stroke: "#083344", strokeThickness: 5 },
  guard: { fontSize: "15px", color: "#93c5fd", stroke: "#172554", strokeThickness: 4 },
  guardBreak: { fontSize: "21px", color: "#f87171", stroke: "#450a0a", strokeThickness: 5 },
  chip: { fontSize: "14px", color: "#cbd5e1", stroke: "#0f172a", strokeThickness: 3 },
  heal: { fontSize: "20px", color: "#4ade80", stroke: "#052e16", strokeThickness: 4 },
  buff: { fontSize: "20px", color: "#fbbf24", stroke: "#451a03", strokeThickness: 5 },
  armor: { fontSize: "15px", color: "#d8b4fe", stroke: "#3b0764", strokeThickness: 4 }
};

/**
 * 5-Layer Impact Feedback Engine:
 * 1) Hitstop freeze  2) Camera shake & micro-zoom  3) Flash / Arc / Sparks / Floating text
 * 4) Combo tracking  5) Bridges directly with AudioSystem
 */
export class HitFeelSystem {
  constructor(scene, audioSystem) {
    this.scene = scene;
    this.audio = audioSystem;
    this.hitstopRemainingMs = 0;

    this.comboCount = 0;
    this.comboTimerMs = 0;
    this.comboDecayMs = 2600;
    this.maxCombo = 0;
  }

  triggerHitstop(ms) {
    if (ms > 0) {
      this.hitstopRemainingMs = Math.max(this.hitstopRemainingMs, ms);
    }
  }

  clearHitstop() {
    this.hitstopRemainingMs = 0;
  }

  consumeHitstop(delta) {
    if (this.hitstopRemainingMs <= 0) {
      return { frozen: false };
    }
    this.hitstopRemainingMs = Math.max(0, this.hitstopRemainingMs - delta);
    return { frozen: true };
  }

  updateComboTimer(delta) {
    if (this.comboCount <= 0) return;
    this.comboTimerMs -= delta;
    if (this.comboTimerMs <= 0) {
      this.comboCount = 0;
      this.comboTimerMs = 0;
      this.emitCombo();
    }
  }

  registerComboHit() {
    this.comboCount += 1;
    this.comboTimerMs = this.comboDecayMs;
    if (this.comboCount > this.maxCombo) {
      this.maxCombo = this.comboCount;
    }
    this.emitCombo();
    return this.comboCount;
  }

  resetCombo() {
    if (this.comboCount === 0) return;
    this.comboCount = 0;
    this.comboTimerMs = 0;
    this.emitCombo();
  }

  emitCombo() {
    const tier = getComboRank(this.comboCount);
    this.scene.game.events.emit("hud:combo", {
      count: this.comboCount,
      maxCombo: this.maxCombo,
      rank: tier.rank,
      color: tier.color,
      ratio: this.comboCount > 0 ? Math.max(0, this.comboTimerMs / this.comboDecayMs) : 0
    });
  }

  shake(intensityPx = 4, durationMs = 100) {
    const cam = this.scene.cameras?.main;
    if (!cam || intensityPx <= 0) return;
    const normalized = intensityPx / GAME_WIDTH;
    cam.shake(durationMs, normalized, true);
  }

  microZoom(targetZoom = 1.035, durationMs = 140) {
    const cam = this.scene.cameras?.main;
    if (!cam) return;
    this.scene.tweens.killTweensOf(cam);
    cam.setZoom(1);
    this.scene.tweens.add({
      targets: cam,
      zoom: targetZoom,
      duration: Math.round(durationMs * 0.45),
      yoyo: true,
      ease: "Quad.easeOut",
      onComplete: () => {
        if (cam.scene) cam.setZoom(1);
      }
    });
  }

  flashEntity(sprite, color = 0xffffff, durationMs = 85) {
    if (!sprite || !sprite.active) return;
    const restoreTint = sprite.baseTint ?? 0xffffff;
    sprite.setTintFill(color);
    this.scene.time.delayedCall(durationMs, () => {
      if (!sprite.active) return;
      if (restoreTint === 0xffffff) {
        sprite.clearTint();
      } else {
        sprite.setTint(restoreTint);
      }
    });
  }

  spawnMotionArc(x, y, facing, moveType = "punch", color = 0xbae6fd) {
    const gfx = this.scene.add.graphics({ x, y });
    gfx.setDepth(y + 18);
    const isNunchaku = moveType.toLowerCase().includes("nunchaku");
    const isKick = moveType.toLowerCase().includes("kick") || moveType === "sweep";
    const radius = isNunchaku ? 56 : isKick ? 52 : 40;
    const startAngle = facing > 0 ? -0.95 : Math.PI - 0.55;
    const endAngle = facing > 0 ? 0.55 : Math.PI + 0.95;

    gfx.lineStyle(isNunchaku || isKick ? 10 : 7, color, 0.9);
    gfx.beginPath();
    gfx.arc(0, 0, radius, startAngle, endAngle, false);
    gfx.strokePath();

    if (isNunchaku) {
      gfx.lineStyle(4, 0xfef08a, 0.85);
      gfx.beginPath();
      gfx.arc(0, 0, radius - 9, startAngle + 0.1, endAngle - 0.05, false);
      gfx.strokePath();
    }

    gfx.lineStyle(3, 0xffffff, 0.9);
    gfx.beginPath();
    gfx.arc(0, 0, radius - 3, startAngle + 0.15, endAngle - 0.1, false);
    gfx.strokePath();

    this.scene.tweens.add({
      targets: gfx,
      alpha: 0,
      scaleX: 1.18,
      scaleY: 1.12,
      duration: 130,
      ease: "Cubic.easeOut",
      onComplete: () => gfx.destroy()
    });
  }

  spawnHitSparks(x, y, facing = 1, level = "light") {
    const depth = y + 24;
    const isParry = level === "parry";
    const isGuard = level === "guard";
    const isFinisher = level === "finisher" || level === "nunchakuFinisher";
    const isNunchaku = level === "nunchaku" || level === "nunchakuFinisher";
    const isHeavy = level === "heavy" || isFinisher || isNunchaku;

    const ringColor = isParry
      ? 0x67e8f9
      : isGuard
        ? 0x93c5fd
        : isNunchaku
          ? 0xfbbf24
          : isFinisher
            ? 0xf97316
            : 0xfef08a;
    const sparkCount = isParry ? 10 : isFinisher ? 12 : isHeavy ? 8 : 5;
    const maxRadius = isParry ? 42 : isFinisher ? 44 : isHeavy ? 32 : 22;

    // Expanding shock ring
    const ring = this.scene.add.circle(x, y, 6, ringColor, 0);
    ring.setStrokeStyle(isParry || isFinisher ? 3 : 2, ringColor, 0.95);
    ring.setDepth(depth);
    this.scene.tweens.add({
      targets: ring,
      scale: maxRadius / 6,
      alpha: 0,
      duration: isParry ? 180 : 140,
      ease: "Quad.easeOut",
      onComplete: () => {
        if (ring.active) ring.destroy();
      }
    });

    // Directional spark streaks
    for (let i = 0; i < sparkCount; i += 1) {
      const spread = (Math.random() - 0.5) * (isParry ? Math.PI * 2 : 1.4);
      const baseAngle = isParry ? 0 : facing > 0 ? 0 : Math.PI;
      const angle = baseAngle + spread;
      const dist = (isHeavy ? 28 : 18) + Math.random() * 26;

      const spark = this.scene.add.rectangle(x, y, isHeavy ? 10 : 7, 3, i % 2 === 0 ? 0xffffff : ringColor);
      spark.setRotation(angle);
      spark.setDepth(depth + 1);

      this.scene.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        scaleX: 0.25,
        alpha: 0,
        duration: 130 + Math.random() * 70,
        ease: "Cubic.easeOut",
        onComplete: () => spark.destroy()
      });
    }
  }

  spawnDustPuff(x, y, count = 4) {
    for (let i = 0; i < count; i += 1) {
      const ox = (Math.random() - 0.5) * 26;
      const oy = (Math.random() - 0.5) * 8;
      const puff = this.scene.add.circle(x + ox, y + oy, 4 + Math.random() * 4, 0x94a3b8, 0.45);
      puff.setDepth(y - 1);
      this.scene.tweens.add({
        targets: puff,
        x: x + ox * 1.8,
        y: y + oy - 10 - Math.random() * 8,
        scale: 1.7,
        alpha: 0,
        duration: 240,
        ease: "Quad.easeOut",
        onComplete: () => puff.destroy()
      });
    }
  }

  spawnFloatingText(x, y, text, styleType = "damage") {
    const cfg = FLOAT_STYLES[styleType] || FLOAT_STYLES.damage;
    const label = this.scene.add.text(x, y, text, {
      fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
      fontSize: cfg.fontSize,
      fontStyle: "bold",
      color: cfg.color,
      stroke: cfg.stroke,
      strokeThickness: cfg.strokeThickness
    });
    label.setOrigin(0.5);
    label.setDepth(900);
    label.setScale(0.65);

    this.scene.tweens.add({
      targets: label,
      scale: 1.12,
      y: y - 16,
      duration: 110,
      ease: "Back.easeOut",
      onComplete: () => {
        this.scene.tweens.add({
          targets: label,
          scale: 0.95,
          y: y - 42,
          alpha: 0,
          duration: 360,
          ease: "Quad.easeIn",
          onComplete: () => label.destroy()
        });
      }
    });
  }

  /**
   * Dramatic full-screen dark spotlight overlay + radiant burst + 1.06x zoom for Super Art startup.
   */
  playSuperFlashOverlay(playerX, playerY, titleText, durationMs = 350) {
    const cam = this.scene.cameras?.main;
    if (cam) {
      this.scene.tweens.killTweensOf(cam);
      cam.setZoom(1);
      this.scene.tweens.add({
        targets: cam,
        zoom: 1.06,
        duration: Math.round(durationMs * 0.6),
        ease: "Cubic.easeOut",
        onComplete: () => {
          if (!this.scene?.sys?.isActive() || !cam.scene) return;
          this.scene.tweens.add({
            targets: cam,
            zoom: 1,
            duration: 240,
            ease: "Quad.easeOut"
          });
        }
      });
    }

    const overlay = this.scene.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH + 60, GAME_HEIGHT + 60, 0x020617, 0.65)
      .setScrollFactor(0)
      .setDepth(820);

    const bannerBg = this.scene.add
      .rectangle(GAME_WIDTH / 2, 160, GAME_WIDTH, 58, 0x0f172a, 0.85)
      .setScrollFactor(0)
      .setDepth(830);
    const bannerTopLine = this.scene.add
      .rectangle(GAME_WIDTH / 2, 131, GAME_WIDTH, 3, 0xfacc15, 0.95)
      .setScrollFactor(0)
      .setDepth(831);
    const bannerBottomLine = this.scene.add
      .rectangle(GAME_WIDTH / 2, 189, GAME_WIDTH, 3, 0xf97316, 0.95)
      .setScrollFactor(0)
      .setDepth(831);

    const callout = this.scene.add
      .text(GAME_WIDTH / 2, 160, titleText, {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "28px",
        fontStyle: "bold",
        color: "#fef08a",
        stroke: "#7c2d12",
        strokeThickness: 6
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(832)
      .setScale(0.75);

    this.scene.tweens.add({
      targets: callout,
      scale: 1.06,
      duration: Math.round(durationMs * 0.7),
      ease: "Back.easeOut"
    });

    // Radiant burst rings around player in world space (tween scale, destroy on tween complete)
    const ringColors = [0xfef08a, 0xf59e0b, 0xef4444];
    ringColors.forEach((col, idx) => {
      const startRadius = 16 + idx * 14;
      const targetScale = (95 + idx * 35) / startRadius;
      const ring = this.scene.add.circle(playerX, playerY, startRadius, col, 0);
      ring.setStrokeStyle(4 - idx, col, 0.95);
      ring.setDepth(825);
      this.scene.tweens.add({
        targets: ring,
        scale: targetScale,
        alpha: 0,
        duration: durationMs,
        ease: "Cubic.easeOut",
        onComplete: () => {
          if (ring.active) ring.destroy();
        }
      });
    });

    this.scene.time.delayedCall(durationMs, () => {
      if (callout.active) {
        this.scene.tweens.killTweensOf(callout);
        callout.destroy();
      }
      if (overlay.active) overlay.destroy();
      if (bannerBg.active) bannerBg.destroy();
      if (bannerTopLine.active) bannerTopLine.destroy();
      if (bannerBottomLine.active) bannerBottomLine.destroy();
    });
  }

  /**
   * Spinning whirlwind arc VFX for EX Skill.
   */
  spawnCycloneRing(x, y, radius = 72, isNunchaku = false) {
    const gfx = this.scene.add.graphics({ x, y });
    gfx.setDepth(y + 40);

    const outerColor = isNunchaku ? 0xfbbf24 : 0x22d3ee;
    const innerColor = isNunchaku ? 0xef4444 : 0x67e8f9;

    gfx.lineStyle(8, outerColor, 0.85);
    gfx.beginPath();
    gfx.arc(0, 0, radius, 0, Math.PI * 1.45, false);
    gfx.strokePath();

    gfx.lineStyle(5, innerColor, 0.9);
    gfx.beginPath();
    gfx.arc(0, 0, radius * 0.72, Math.PI * 0.6, Math.PI * 2.1, false);
    gfx.strokePath();

    gfx.lineStyle(2, 0xffffff, 0.95);
    gfx.beginPath();
    gfx.arc(0, 0, radius * 0.86, 0.2, Math.PI * 1.15, false);
    gfx.strokePath();

    this.scene.tweens.add({
      targets: gfx,
      angle: 300,
      scaleX: 1.16,
      scaleY: 0.72,
      alpha: 0,
      duration: 210,
      ease: "Cubic.easeOut",
      onComplete: () => gfx.destroy()
    });
  }

  /**
   * Dramatic forward shockwave burst for Super Art finisher.
   */
  spawnSuperShockwave(x, y, facing = 1, isNunchaku = false) {
    const primary = isNunchaku ? 0xfbbf24 : 0xf97316;
    const secondary = isNunchaku ? 0xef4444 : 0xfef08a;
    const depth = y + 48;

    const ring = this.scene.add.ellipse(x, y, 36, 22, primary, 0.25);
    ring.setStrokeStyle(5, secondary, 0.95);
    ring.setDepth(depth);
    this.scene.tweens.add({
      targets: ring,
      x: x + facing * 130,
      scaleX: 4.4,
      scaleY: 2.8,
      alpha: 0,
      duration: 300,
      ease: "Cubic.easeOut",
      onComplete: () => ring.destroy()
    });

    for (let i = 0; i < 14; i += 1) {
      const spread = (Math.random() - 0.5) * 1.1;
      const baseAngle = facing > 0 ? 0 : Math.PI;
      const angle = baseAngle + spread;
      const dist = 70 + Math.random() * 145;
      const streak = this.scene.add.rectangle(
        x,
        y + (Math.random() - 0.5) * 28,
        18,
        4,
        i % 2 === 0 ? secondary : 0xffffff
      );
      streak.setRotation(angle);
      streak.setDepth(depth + 1);
      this.scene.tweens.add({
        targets: streak,
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        scaleX: 0.2,
        alpha: 0,
        duration: 240 + Math.random() * 90,
        ease: "Cubic.easeOut",
        onComplete: () => streak.destroy()
      });
    }
  }

  /**
   * Warm steam & green sparkles + +HP floating text on Baozi heal.
   */
  spawnHealParticles(x, y, amount) {
    if (amount > 0) {
      this.spawnFloatingText(x, y - 34, `+${amount} HP`, "heal");
    }

    for (let i = 0; i < 8; i += 1) {
      const ox = (Math.random() - 0.5) * 34;
      const oy = (Math.random() - 0.5) * 16;
      const isSteam = i % 2 === 0;
      const orb = this.scene.add.circle(
        x + ox,
        y + oy,
        isSteam ? 5 : 3.5,
        isSteam ? 0xf8fafc : 0x4ade80,
        0.85
      );
      orb.setDepth(y + 40);
      this.scene.tweens.add({
        targets: orb,
        x: x + ox * 1.25,
        y: y + oy - 36 - Math.random() * 24,
        scale: isSteam ? 1.5 : 0.6,
        alpha: 0,
        duration: 420 + Math.random() * 140,
        ease: "Quad.easeOut",
        onComplete: () => {
          if (orb.active) orb.destroy();
        }
      });
    }
  }

  /**
   * Crimson-orange expanding ground shockwave for Boss Phase 2 Ground Slam.
   * Uses scale tweens ONLY (never tweens Arc.radius).
   */
  spawnBossShockwave(x, y) {
    const depth = y + 28;

    const outer = this.scene.add.ellipse(x, y - 2, 56, 20, 0xef4444, 0.24);
    outer.setStrokeStyle(4, 0xf97316, 0.95);
    outer.setDepth(depth);
    this.scene.tweens.add({
      targets: outer,
      scaleX: 5.8,
      scaleY: 5.2,
      alpha: 0,
      duration: 380,
      ease: "Cubic.easeOut",
      onComplete: () => {
        if (outer.active) outer.destroy();
      }
    });

    const inner = this.scene.add.circle(x, y - 2, 18, 0xf97316, 0.16);
    inner.setStrokeStyle(3.5, 0xfef08a, 0.95);
    inner.setDepth(depth + 1);
    inner.setScale(1, 0.42);
    this.scene.tweens.add({
      targets: inner,
      scaleX: 7.4,
      scaleY: 2.8,
      alpha: 0,
      duration: 320,
      ease: "Quad.easeOut",
      onComplete: () => {
        if (inner.active) inner.destroy();
      }
    });

    for (let i = 0; i < 12; i += 1) {
      const angle = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.2;
      const distX = 105 + Math.random() * 65;
      const distY = 34 + Math.random() * 20;
      const spark = this.scene.add.rectangle(
        x,
        y - 4,
        14,
        4,
        i % 2 === 0 ? 0xf97316 : 0xfef08a
      );
      spark.setRotation(angle);
      spark.setDepth(depth + 2);
      this.scene.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * distX,
        y: y - 4 + Math.sin(angle) * distY,
        scaleX: 0.2,
        alpha: 0,
        duration: 280 + Math.random() * 90,
        ease: "Cubic.easeOut",
        onComplete: () => {
          if (spark.active) spark.destroy();
        }
      });
    }
  }

  /**
   * Afterimage flash & dash streak line for Boss Blink Strike.
   * Uses scale/alpha tweens ONLY (never tweens Arc.radius).
   */
  spawnBlinkEffect(fromX, fromY, toX, toY, color = 0xc084fc) {
    const depth = Math.max(fromY, toY) + 32;

    const streak = this.scene.add.graphics();
    streak.setDepth(depth);
    streak.lineStyle(6, color, 0.78);
    streak.beginPath();
    streak.moveTo(fromX, fromY - 44);
    streak.lineTo(toX, toY - 44);
    streak.strokePath();

    streak.lineStyle(2, 0xffffff, 0.9);
    streak.beginPath();
    streak.moveTo(fromX, fromY - 44);
    streak.lineTo(toX, toY - 44);
    streak.strokePath();

    this.scene.tweens.add({
      targets: streak,
      alpha: 0,
      duration: 220,
      ease: "Cubic.easeOut",
      onComplete: () => {
        if (streak.active) streak.destroy();
      }
    });

    const pts = [
      { x: fromX, y: fromY, startScale: 1.0, endScale: 0.4 },
      { x: toX, y: toY, startScale: 0.65, endScale: 1.45 }
    ];
    for (const pt of pts) {
      const ghost = this.scene.add.ellipse(pt.x, pt.y - 44, 42, 74, color, 0.45);
      ghost.setStrokeStyle(2.5, 0xffffff, 0.85);
      ghost.setDepth(pt.y + 34);
      ghost.setScale(pt.startScale);
      this.scene.tweens.add({
        targets: ghost,
        scaleX: pt.endScale,
        scaleY: pt.endScale * 0.92,
        alpha: 0,
        duration: 240,
        ease: "Quad.easeOut",
        onComplete: () => {
          if (ghost.active) ghost.destroy();
        }
      });
    }
  }

  /**
   * Spinning whirlwind ring VFX for Boss Whirlwind attack.
   */
  spawnBossWhirlwind(x, y, color = 0xc084fc) {
    const gfx = this.scene.add.graphics({ x, y });
    gfx.setDepth(y + 40);
    const radius = 84;

    gfx.lineStyle(8, color, 0.85);
    gfx.beginPath();
    gfx.arc(0, 0, radius, 0, Math.PI * 1.4, false);
    gfx.strokePath();

    gfx.lineStyle(4, 0x22d3ee, 0.9);
    gfx.beginPath();
    gfx.arc(0, 0, radius * 0.72, Math.PI * 0.5, Math.PI * 1.95, false);
    gfx.strokePath();

    gfx.lineStyle(2, 0xffffff, 0.95);
    gfx.beginPath();
    gfx.arc(0, 0, radius * 0.86, 0.15, Math.PI * 1.1, false);
    gfx.strokePath();

    this.scene.tweens.add({
      targets: gfx,
      angle: 320,
      scaleX: 1.25,
      scaleY: 0.65,
      alpha: 0,
      duration: 220,
      ease: "Cubic.easeOut",
      onComplete: () => {
        if (gfx.active) gfx.destroy();
      }
    });
  }

  /**
   * Expanding electric yellow/cyan ring + sparks for Boss Thunder Nova.
   * Uses scaleX/scaleY/alpha tweens ONLY (never tweens Arc.radius).
   */
  spawnThunderNova(x, y, isOuter = false) {
    const depth = y + 36;
    const targetScaleX = isOuter ? 6.8 : 4.6;
    const targetScaleY = isOuter ? 4.4 : 3.1;

    const ring = this.scene.add.ellipse(x, y - 4, 60, 24, 0xfacc15, 0.18);
    ring.setStrokeStyle(isOuter ? 5 : 4, isOuter ? 0x22d3ee : 0xfacc15, 0.95);
    ring.setDepth(depth);
    this.scene.tweens.add({
      targets: ring,
      scaleX: targetScaleX,
      scaleY: targetScaleY,
      alpha: 0,
      duration: isOuter ? 360 : 280,
      ease: "Cubic.easeOut",
      onComplete: () => {
        if (ring.active) ring.destroy();
      }
    });

    const core = this.scene.add.ellipse(x, y - 4, 40, 16, 0x38bdf8, 0.24);
    core.setStrokeStyle(2.5, 0xffffff, 0.95);
    core.setDepth(depth + 1);
    this.scene.tweens.add({
      targets: core,
      scaleX: targetScaleX * 0.9,
      scaleY: targetScaleY * 0.9,
      alpha: 0,
      duration: isOuter ? 310 : 240,
      ease: "Quad.easeOut",
      onComplete: () => {
        if (core.active) core.destroy();
      }
    });

    const sparkCount = isOuter ? 14 : 10;
    for (let i = 0; i < sparkCount; i += 1) {
      const angle = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.25;
      const distX = (isOuter ? 145 : 95) + Math.random() * 55;
      const distY = (isOuter ? 48 : 32) + Math.random() * 18;
      const bolt = this.scene.add.rectangle(
        x,
        y - 6,
        isOuter ? 16 : 12,
        3.5,
        i % 2 === 0 ? 0xfef08a : 0x22d3ee
      );
      bolt.setRotation(angle);
      bolt.setDepth(depth + 2);
      this.scene.tweens.add({
        targets: bolt,
        x: x + Math.cos(angle) * distX,
        y: y - 6 + Math.sin(angle) * distY,
        scaleX: 0.2,
        alpha: 0,
        duration: 240 + Math.random() * 90,
        ease: "Cubic.easeOut",
        onComplete: () => {
          if (bolt.active) bolt.destroy();
        }
      });
    }
  }
}

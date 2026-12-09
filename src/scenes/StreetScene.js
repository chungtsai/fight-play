import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH, ITEM_CONFIG } from "../config/combatConfig.js";
import {
  DIFFICULTY_PRESETS,
  STAGES,
  assetUrl,
  buildStageRuntimeConfig,
  calculateStageGradeV2,
  saveStageClear
} from "../config/stagesConfig.js";
import { HitFeelSystem } from "../systems/HitFeelSystem.js";
import { CombatSystem } from "../systems/CombatSystem.js";
import { DropSystem } from "../systems/DropSystem.js";
import { Player } from "../entities/Player.js";
import { Enemy } from "../entities/Enemy.js";
import { DestructibleProp } from "../entities/DestructibleProp.js";

/**
 * Main 2.5D beat-'em-up gameplay scene supporting 5 full stages, 4 difficulty presets,
 * multi-life respawn, pause/resume, weather VFX, and multi-phase bosses.
 */
export class StreetScene extends Phaser.Scene {
  constructor() {
    super("street");
  }

  init(data) {
    this.stageIndex = Math.max(0, Math.min(STAGES.length - 1, Number(data?.stageIndex) || 0));
    this.difficultyKey = DIFFICULTY_PRESETS[data?.difficultyKey] ? data.difficultyKey : "normal";
    this.campaignScore = Number(data?.campaignScore) || 0;
    this.runtimeCfg = buildStageRuntimeConfig(this.stageIndex, this.difficultyKey);
    this.worldWidth = this.runtimeCfg.worldWidth;
    this.arenaBounds = this.runtimeCfg.arenaBounds;
    this.stageZones = this.runtimeCfg.zones;
    this.lives = this.runtimeCfg.lives;
    this.livesLost = 0;
    this.paused = false;
    this.elapsedMs = 0;
  }

  preload() {
    if (!this.textures.exists("bg-sky")) {
      this.load.image("bg-sky", assetUrl("assets/bg-sky.png"));
    }
    if (!this.textures.exists("bg-shops")) {
      this.load.image("bg-shops", assetUrl("assets/bg-shops.png"));
    }
    if (!this.textures.exists("bg-road")) {
      this.load.image("bg-road", assetUrl("assets/bg-road.png"));
    }
    if (!this.textures.exists("hero-portrait")) {
      this.load.image("hero-portrait", assetUrl("assets/hero-portrait.png"));
    }

    if (!this.textures.exists("hero")) {
      this.load.spritesheet("hero", assetUrl("assets/hero-sheet.png"), {
        frameWidth: 128,
        frameHeight: 128
      });
    }
    if (!this.textures.exists("thug")) {
      this.load.spritesheet("thug", assetUrl("assets/thug-sheet.png"), {
        frameWidth: 128,
        frameHeight: 128
      });
    }
    if (!this.textures.exists("boss")) {
      this.load.spritesheet("boss", assetUrl("assets/boss-sheet.png"), {
        frameWidth: 128,
        frameHeight: 128
      });
    }
    if (!this.textures.exists("items-props")) {
      this.load.spritesheet("items-props", assetUrl("assets/items-props.png"), {
        frameWidth: 64,
        frameHeight: 64
      });
    }
  }

  create() {
    this.audio = this.game.registry.get("audioSystem");
    this.inputManager = this.game.registry.get("inputManager");
    this.touchControls = this.game.registry.get("touchControls");

    this.enemies = [];
    this.props = [];
    this.score = this.campaignScore;
    this.boss = null;
    this.activeMidBoss = null;
    this.triggeredBossSummons = new Set();
    this.gameOver = false;
    this.respawning = false;
    this.stageCleared = false;
    this.wasInSuperFlash = false;

    this.currentZoneIndex = 0;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;
    this.stageStats = {
      justGuardCount: 0,
      damageTaken: 0
    };

    this.hitFeel = new HitFeelSystem(this, this.audio);
    this.dropSystem = new DropSystem(this, this.audio, this.hitFeel, {
      onBonusScore: (pts) => {
        this.score += pts;
      }
    });
    this.combat = new CombatSystem(this, this.hitFeel, this.audio, {
      onEnemyKilled: (enemy) => this.handleEnemyKilled(enemy),
      onPlayerKilled: () => this.handlePlayerKilled(),
      onJustGuard: () => {
        this.stageStats.justGuardCount += 1;
      },
      onPlayerDamaged: (dmg) => {
        this.stageStats.damageTaken += dmg;
      }
    });

    this.createAnimations();
    this.drawNeonStreet();
    this.createWeather();

    this.physics.world.setBounds(
      this.arenaBounds.left,
      this.arenaBounds.top,
      this.arenaBounds.right - this.arenaBounds.left,
      this.arenaBounds.bottom - this.arenaBounds.top
    );

    this.player = new Player(
      this,
      220,
      405,
      this.audio,
      this.hitFeel,
      this.inputManager,
      { maxHealth: this.runtimeCfg.playerMaxHp }
    );

    for (const propCfg of this.runtimeCfg.props) {
      this.props.push(
        new DestructibleProp(this, propCfg.x, propCfg.y, propCfg.type, {
          guaranteedItem: propCfg.guaranteedItem || null,
          audio: this.audio,
          hitFeel: this.hitFeel,
          dropSystem: this.dropSystem
        })
      );
    }

    this.cameras.main.setBounds(0, 0, this.worldWidth, GAME_HEIGHT);
    this.cameras.main.startFollow(this.player, true, 0.09, 0.09);

    if (!this.scene.isActive("ui")) {
      this.scene.launch("ui");
    } else {
      this.scene.bringToTop("ui");
    }

    this.game.events.emit("hud:reset");
    this.game.events.emit("hud:context", { inGameplay: true });

    const stage = this.runtimeCfg.stage;
    const difficulty = this.runtimeCfg.difficulty;
    this.audio?.playBgm(stage.bgmKey, { loop: true });

    this.game.events.emit("hud:banner", {
      text: `STAGE ${stage.id}/5 // ${stage.name}\n目標通關: ${difficulty.label}`,
      durationMs: 2400
    });

    this.onPointerDownUnlock = () => this.audio?.unlock();
    this.onKeyDownUnlock = () => this.audio?.unlock();
    this.input.on("pointerdown", this.onPointerDownUnlock);
    this.input.keyboard?.on("keydown", this.onKeyDownUnlock);

    this.registerEventHandlers();

    this.emitHudState();
    this.hitFeel.emitCombo();
  }

  registerEventHandlers() {
    this.onRetryStage = () => this.restartCurrentStage();
    this.onNextStage = () => this.advanceToNextStage();
    this.onReturnTitle = () => this.returnToTitle();
    this.onTogglePause = () => {
      if (!this.gameOver && !this.stageCleared) {
        this.setPaused(!this.paused);
      }
    };
    this.onResume = () => {
      if (this.paused) {
        this.setPaused(false);
      }
    };
    this.onToggleMute = () => {
      this.audio?.toggleMute();
      this.emitHudState();
    };
    this.onToggleTouch = () => {
      this.touchControls?.toggle();
      this.emitHudState();
    };

    this.game.events.on("game:retryStage", this.onRetryStage);
    this.game.events.on("game:nextStage", this.onNextStage);
    this.game.events.on("game:returnTitle", this.onReturnTitle);
    this.game.events.on("game:togglePause", this.onTogglePause);
    this.game.events.on("game:resume", this.onResume);
    this.game.events.on("game:toggleMute", this.onToggleMute);
    this.game.events.on("game:toggleTouch", this.onToggleTouch);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointerdown", this.onPointerDownUnlock);
      this.input.keyboard?.off("keydown", this.onKeyDownUnlock);

      this.game.events.off("game:retryStage", this.onRetryStage);
      this.game.events.off("game:nextStage", this.onNextStage);
      this.game.events.off("game:returnTitle", this.onReturnTitle);
      this.game.events.off("game:togglePause", this.onTogglePause);
      this.game.events.off("game:resume", this.onResume);
      this.game.events.off("game:toggleMute", this.onToggleMute);
      this.game.events.off("game:toggleTouch", this.onToggleTouch);

      if (this.paused) {
        this.paused = false;
        this.physics?.world?.resume();
        this.tweens?.resumeAll();
      }
    });
  }

  restartCurrentStage() {
    if (this.paused) {
      this.paused = false;
      this.physics?.world?.resume();
      this.tweens?.resumeAll();
    }
    this.game.events.emit("hud:reset");
    this.scene.restart({
      stageIndex: this.stageIndex,
      difficultyKey: this.difficultyKey,
      campaignScore: this.campaignScore
    });
  }

  advanceToNextStage() {
    if (this.paused) {
      this.paused = false;
      this.physics?.world?.resume();
      this.tweens?.resumeAll();
    }
    if (this.stageIndex < STAGES.length - 1) {
      this.game.events.emit("hud:reset");
      this.scene.start("street", {
        stageIndex: this.stageIndex + 1,
        difficultyKey: this.difficultyKey,
        campaignScore: this.score
      });
    } else {
      this.returnToTitle();
    }
  }

  returnToTitle() {
    if (this.paused) {
      this.paused = false;
      this.physics?.world?.resume();
      this.tweens?.resumeAll();
    }
    this.audio?.stopBgm?.(350);
    this.game.events.emit("hud:context", { inGameplay: false });
    if (this.scene.isActive("ui")) {
      this.scene.stop("ui");
    }
    this.scene.start("title", {
      stageIndex: this.stageIndex,
      difficultyKey: this.difficultyKey
    });
  }

  setPaused(nextPaused) {
    if (this.gameOver || this.stageCleared) return;
    this.paused = Boolean(nextPaused);

    if (this.paused) {
      this.physics.world.pause();
      this.tweens.pauseAll();
      this.game.events.emit("hud:context", { inGameplay: false });
      this.game.events.emit("hud:pause", {
        paused: true,
        stageId: this.runtimeCfg.stage.id,
        stageName: this.runtimeCfg.stage.name,
        difficultyLabel: this.runtimeCfg.difficulty.label
      });
    } else {
      this.physics.world.resume();
      this.tweens.resumeAll();
      this.game.events.emit("hud:context", { inGameplay: true });
      this.game.events.emit("hud:pause", { paused: false });
    }
  }

  createAnimations() {
    if (!this.anims.exists("hero-walk")) {
      this.anims.create({
        key: "hero-walk",
        frames: this.anims.generateFrameNumbers("hero", { start: 0, end: 1 }),
        frameRate: 7,
        repeat: -1
      });
    }
    if (!this.anims.exists("thug-walk")) {
      this.anims.create({
        key: "thug-walk",
        frames: this.anims.generateFrameNumbers("thug", { start: 0, end: 1 }),
        frameRate: 6,
        repeat: -1
      });
    }
    if (!this.anims.exists("boss-walk")) {
      this.anims.create({
        key: "boss-walk",
        frames: this.anims.generateFrameNumbers("boss", { start: 0, end: 1 }),
        frameRate: 5,
        repeat: -1
      });
    }
  }

  drawNeonStreet() {
    const palette = this.runtimeCfg.stage.palette || {};

    // L0: Distant neon skyline & moon (parallax 0.18)
    this.bgSky = this.add
      .tileSprite(0, 0, GAME_WIDTH, 280, "bg-sky")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(0);
    if (palette.skyTint && palette.skyTint !== 0xffffff) {
      this.bgSky.setTint(palette.skyTint);
    }

    // L1: Midground night-market shops, lanterns & neon signs (parallax 0.72)
    this.bgShops = this.add
      .tileSprite(0, 64, GAME_WIDTH, 265, "bg-shops")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(1);
    if (palette.shopsTint && palette.shopsTint !== 0xffffff) {
      this.bgShops.setTint(palette.shopsTint);
    }

    // L2: Playable wet cracked asphalt street with neon puddle reflections (scroll 1.0)
    this.bgRoad = this.add
      .tileSprite(0, 302, GAME_WIDTH, 240, "bg-road")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2);
    if (palette.roadTint && palette.roadTint !== 0xffffff) {
      this.bgRoad.setTint(palette.roadTint);
    }

    // Subtle atmospheric stage ambient color overlay
    if (palette.ambientColor !== undefined && palette.ambientAlpha > 0) {
      this.add
        .rectangle(
          GAME_WIDTH / 2,
          GAME_HEIGHT / 2,
          GAME_WIDTH,
          GAME_HEIGHT,
          palette.ambientColor,
          palette.ambientAlpha
        )
        .setScrollFactor(0)
        .setDepth(2.4);
    }

    // Subtle atmospheric contrast strip behind fighters so sprites pop cleanly
    const contrastStrip = this.add.graphics().setScrollFactor(0).setDepth(2.5);
    contrastStrip.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0.35, 0.35, 0, 0);
    contrastStrip.fillRect(0, 295, GAME_WIDTH, 60);

    // L4: Foreground passing streetlamp silhouettes (parallax 1.22)
    const fg = this.add.graphics().setScrollFactor(1.22).setDepth(820);
    fg.fillStyle(0x020617, 0.42);
    for (let x = 320; x < this.worldWidth * 1.25; x += 680) {
      fg.fillRect(x, 0, 14, GAME_HEIGHT);
      fg.fillRect(x - 16, 42, 46, 8);
    }

    // Zone wall markers along the stage street
    const zoneMarkers = this.add.graphics().setDepth(3);
    for (const zone of this.stageZones) {
      const markerX = Math.max(28, zone.lockMinX + 24);
      const color = zone.isBossZone ? "#f43f5e" : zone.isMidBossZone ? "#fb923c" : "#22d3ee";
      const lineColor = zone.isBossZone ? 0xf43f5e : zone.isMidBossZone ? 0xfb923c : 0x22d3ee;

      if (zone.lockMinX > 0) {
        zoneMarkers.lineStyle(2, lineColor, 0.45);
        zoneMarkers.lineBetween(
          zone.lockMinX,
          this.arenaBounds.top - 4,
          zone.lockMinX,
          this.arenaBounds.bottom + 4
        );
      }

      this.add
        .text(markerX, 286, zone.title, {
          fontFamily: "'DM Mono', 'Noto Sans TC', monospace",
          fontSize: "12px",
          color,
          stroke: "#020617",
          strokeThickness: 4
        })
        .setDepth(3);
    }
  }

  createWeather() {
    this.weatherType = this.runtimeCfg.stage.weather || "none";
    this.weatherParticles = [];
    this.weatherGfx = null;

    if (this.weatherType === "rain") {
      this.weatherGfx = this.add.graphics().setScrollFactor(0).setDepth(830);
      for (let i = 0; i < 48; i += 1) {
        this.weatherParticles.push({
          x: Math.random() * GAME_WIDTH,
          y: Math.random() * GAME_HEIGHT,
          len: 14 + Math.random() * 14,
          speed: 520 + Math.random() * 240,
          alpha: 0.22 + Math.random() * 0.28
        });
      }
    } else if (this.weatherType === "embers") {
      this.weatherGfx = this.add.graphics().setScrollFactor(0).setDepth(830);
      for (let i = 0; i < 32; i += 1) {
        this.weatherParticles.push({
          x: Math.random() * GAME_WIDTH,
          y: Math.random() * GAME_HEIGHT,
          radius: 1.5 + Math.random() * 2.2,
          speedY: 36 + Math.random() * 48,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.38 + Math.random() * 0.45,
          color: i % 3 === 0 ? 0xfacc15 : i % 2 === 0 ? 0xf97316 : 0xf43f5e
        });
      }
    }
  }

  updateWeather(delta, time) {
    if (!this.weatherGfx || !this.weatherParticles.length) return;
    const dt = delta / 1000;
    const g = this.weatherGfx;
    g.clear();

    if (this.weatherType === "rain") {
      for (const drop of this.weatherParticles) {
        drop.x -= drop.speed * 0.22 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > GAME_HEIGHT + 20) {
          drop.y = -20;
          drop.x = Math.random() * (GAME_WIDTH + 120);
        }
        if (drop.x < -30) {
          drop.x = GAME_WIDTH + 20;
        }
        g.lineStyle(1.2, 0x93c5fd, drop.alpha);
        g.lineBetween(drop.x, drop.y, drop.x - drop.len * 0.22, drop.y + drop.len);
      }
    } else if (this.weatherType === "embers") {
      for (const ember of this.weatherParticles) {
        ember.y -= ember.speedY * dt;
        ember.x += Math.sin(time * 0.002 + ember.phase) * 18 * dt;
        if (ember.y < -12) {
          ember.y = GAME_HEIGHT + 12;
          ember.x = Math.random() * GAME_WIDTH;
        }
        g.fillStyle(ember.color, ember.alpha);
        g.fillCircle(ember.x, ember.y, ember.radius);
      }
    }
  }

  getCurrentZone() {
    return this.stageZones[this.currentZoneIndex] || null;
  }

  checkZoneProgression() {
    if (this.gameOver || this.stageCleared || this.zoneState !== "ADVANCING") return;
    const zone = this.getCurrentZone();
    if (!zone) return;
    if (this.player.x >= zone.triggerX) {
      this.enterZone(zone);
    }
  }

  enterZone(zone) {
    this.zoneState = "LOCKED";
    const boundLeft = Math.max(this.arenaBounds.left, zone.lockMinX);
    const boundRight = Math.min(this.arenaBounds.right, zone.lockMaxX);

    this.physics.world.setBounds(
      boundLeft,
      this.arenaBounds.top,
      boundRight - boundLeft,
      this.arenaBounds.bottom - this.arenaBounds.top
    );
    this.cameras.main.setBounds(zone.lockMinX, 0, zone.lockMaxX - zone.lockMinX, GAME_HEIGHT);

    this.game.events.emit("hud:go", { visible: false });

    const bossName = this.runtimeCfg.bossCfg?.name || "魔王";
    const midBossName = this.runtimeCfg.midBossCfg?.name || "中頭目";
    const bannerText = zone.isBossZone
      ? `WARNING! ${zone.title}\n關底魔王『${bossName}』登場！`
      : zone.isMidBossZone
        ? `MID-BOSS! ${zone.title}\n中頭目『${midBossName}』現身！`
        : zone.title;

    this.game.events.emit("hud:banner", {
      text: bannerText,
      durationMs: zone.isBossZone ? 2400 : zone.isMidBossZone ? 2100 : 1700
    });

    this.pendingWaveQueue = zone.waves.flat();
    this.totalZoneEnemies = this.pendingWaveQueue.length;
    this.remainingZoneEnemies = this.pendingWaveQueue.length;
    this.fillZoneSpawns(zone);
  }

  fillZoneSpawns(zone) {
    if (!zone || this.gameOver || this.stageCleared || this.zoneState !== "LOCKED") return;
    let activeCount = this.enemies.filter((e) => e.active && e.isAlive() && e.countsForZone).length;
    while (activeCount < zone.maxConcurrent && this.pendingWaveQueue.length > 0) {
      const enemyType = this.pendingWaveQueue.shift();
      this.spawnZoneEnemy(enemyType, zone);
      activeCount += 1;
    }
  }

  spawnZoneEnemy(enemyType, zone) {
    const boundLeft = Math.max(this.arenaBounds.left, zone.lockMinX);
    const boundRight = Math.min(this.arenaBounds.right, zone.lockMaxX);

    if (enemyType === this.runtimeCfg.stage.bossId) {
      const spawnX = Math.min(boundRight - 70, zone.lockMaxX - 100);
      const boss = new Enemy(this, spawnX, 405, enemyType, this.audio, this.hitFeel, {
        customCfg: this.runtimeCfg.bossCfg,
        onPhaseChange: (b, phase) => this.handleBossPhaseChange(b, phase)
      });
      boss.countsForZone = true;
      this.boss = boss;
      this.enemies.push(boss);
      this.audio?.playBgm(this.runtimeCfg.stage.bossBgmKey, { loop: true });
      return;
    }

    const leftX = boundLeft + Phaser.Math.Between(18, 44);
    const rightX = boundRight - Phaser.Math.Between(18, 44);
    let spawnX = Math.random() < 0.5 ? leftX : rightX;
    if (Math.abs(spawnX - this.player.x) < 170) {
      spawnX = spawnX === leftX ? rightX : leftX;
    }
    const spawnY = Phaser.Math.Between(this.arenaBounds.top + 32, this.arenaBounds.bottom - 24);

    if (enemyType === this.runtimeCfg.stage.midBossId) {
      const midBoss = new Enemy(this, spawnX, spawnY, enemyType, this.audio, this.hitFeel, {
        customCfg: this.runtimeCfg.midBossCfg
      });
      midBoss.countsForZone = true;
      this.activeMidBoss = midBoss;
      this.enemies.push(midBoss);
      this.game.events.emit("hud:banner", {
        text: `MID-BOSS! ${this.runtimeCfg.midBossCfg.name}`,
        durationMs: 1800
      });
      return;
    }

    const enemy = new Enemy(this, spawnX, spawnY, enemyType, this.audio, this.hitFeel, {
      scaling: this.runtimeCfg.scaling
    });
    enemy.countsForZone = true;
    this.enemies.push(enemy);
  }

  handleBossPhaseChange(boss, phase) {
    if (!boss || !boss.active) return;
    this.hitFeel.spawnFloatingText(boss.x, boss.y - 154, `PHASE ${phase} 覺醒！`, "crit");
    this.hitFeel.shake(7, 220);
  }

  unlockCurrentZone() {
    this.physics.world.setBounds(
      this.arenaBounds.left,
      this.arenaBounds.top,
      this.arenaBounds.right - this.arenaBounds.left,
      this.arenaBounds.bottom - this.arenaBounds.top
    );
    this.cameras.main.setBounds(0, 0, this.worldWidth, GAME_HEIGHT);

    this.currentZoneIndex += 1;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;

    this.game.events.emit("hud:go", { visible: true });
    this.audio?.playGoChime();
  }

  checkBossReinforcements() {
    if (!this.boss || !this.boss.isAlive()) return;
    const summons = this.runtimeCfg.bossCfg?.summons || [];
    if (!summons.length) return;

    const zone = this.getCurrentZone();
    const minX = (zone ? Math.max(this.arenaBounds.left, zone.lockMinX) : this.arenaBounds.left) + 30;
    const maxX = (zone ? Math.min(this.arenaBounds.right, zone.lockMaxX) : this.arenaBounds.right) - 30;

    summons.forEach((summon, idx) => {
      if (this.triggeredBossSummons.has(idx)) return;
      if (this.boss.health > this.boss.maxHealth * summon.threshold) return;

      this.triggeredBossSummons.add(idx);
      const adds = summon.adds || [];
      adds.forEach((addType, addIdx) => {
        const dir = addIdx % 2 === 0 ? -1 : 1;
        const offset = dir * (200 + addIdx * 45);
        const sx = Phaser.Math.Clamp(this.player.x + offset, minX, maxX);
        const sy = Phaser.Math.Between(this.arenaBounds.top + 35, this.arenaBounds.bottom - 25);
        const add = new Enemy(this, sx, sy, addType, this.audio, this.hitFeel, {
          scaling: this.runtimeCfg.scaling
        });
        add.countsForZone = false;
        this.enemies.push(add);
      });

      this.hitFeel.spawnFloatingText(this.boss.x, this.boss.y - 140, "街頭援軍來了！", "crit");
    });
  }

  handleEnemyKilled(enemy) {
    this.score += enemy.cfg.score;
    if (enemy === this.activeMidBoss) {
      this.activeMidBoss = null;
    }
    if (enemy.countsForZone) {
      this.remainingZoneEnemies = Math.max(0, this.remainingZoneEnemies - 1);
    }

    if (enemy.isBoss) {
      this.boss = null;
      this.stageCleared = true;
      this.gameOver = true;
      this.zoneState = "CLEARED_ALL";
      this.audio?.playStageClear();
      this.audio?.playBgm("bgm-victory", { loop: false, fadeMs: 300 });

      for (const other of this.enemies) {
        if (other !== enemy && other.isAlive()) {
          const dir = other.x >= enemy.x ? 1 : -1;
          other.applyPlayerHit(
            9999,
            { knockbackVx: 200, launchVz: 160, knockdown: true },
            dir,
            this.time.now,
            { breaksArmor: true }
          );
        }
      }

      this.time.delayedCall(1100, () => {
        if (!this.sys.isActive()) return;
        const clearTimeMs = Math.max(1000, Math.round(this.elapsedMs));
        const parTimeMs = this.runtimeCfg.parTimeMs;
        const gradeResult = calculateStageGradeV2({
          remainingHp: this.player.health,
          maxHp: this.player.maxHealth,
          maxCombo: this.hitFeel.maxCombo,
          clearTimeMs,
          parTimeMs,
          justGuardCount: this.stageStats.justGuardCount,
          score: this.score,
          livesLost: this.livesLost
        });

        saveStageClear(
          this.runtimeCfg.stage.id,
          this.difficultyKey,
          gradeResult.grade,
          clearTimeMs,
          this.score
        );

        this.game.events.emit("hud:context", { inGameplay: false });
        this.game.events.emit("hud:clear", {
          stageId: this.runtimeCfg.stage.id,
          stageIndex: this.stageIndex,
          stageName: this.runtimeCfg.stage.name,
          difficultyKey: this.difficultyKey,
          difficultyLabel: this.runtimeCfg.difficulty.label,
          hasNextStage: this.stageIndex < STAGES.length - 1,
          isCampaignClear: this.stageIndex === STAGES.length - 1,
          score: this.score,
          clearTimeMs,
          parTimeMs,
          maxCombo: this.hitFeel.maxCombo,
          justGuardCount: this.stageStats.justGuardCount,
          remainingHp: this.player.health,
          maxHp: this.player.maxHealth,
          livesRemaining: this.lives,
          livesLost: this.livesLost,
          damageTaken: this.stageStats.damageTaken,
          ...gradeResult
        });
      });
      return;
    }

    this.dropSystem.onEnemyKilled(enemy, this.player);

    const zone = this.getCurrentZone();
    if (this.zoneState === "LOCKED" && zone) {
      this.fillZoneSpawns(zone);
      if (!zone.isBossZone && this.pendingWaveQueue.length === 0 && this.remainingZoneEnemies <= 0) {
        this.unlockCurrentZone();
      }
    }
  }

  handlePlayerKilled() {
    if (this.respawning || this.gameOver || this.stageCleared) return;

    if (this.lives > 1) {
      this.lives -= 1;
      this.livesLost += 1;
      this.respawning = true;
      this.game.events.emit("hud:banner", {
        text: `生命 -1！剩餘生命 ×${this.lives}`,
        durationMs: 1200
      });

      this.time.delayedCall(1100, () => {
        if (!this.sys.isActive() || this.stageCleared) return;
        this.respawning = false;
        this.gameOver = false;
        if (typeof this.player.respawnInPlace === "function") {
          this.player.respawnInPlace(this.time.now);
        } else {
          this.player.health = this.player.maxHealth;
          this.player.guardGauge = this.player.maxGuard;
          this.player.state = "IDLE";
          this.player.wakeupUntil = this.time.now + 1500;
        }
      });
      return;
    }

    this.lives = 0;
    this.gameOver = true;
    this.game.events.emit("hud:context", { inGameplay: false });
    this.game.events.emit("hud:gameover", {
      stageIndex: this.stageIndex,
      stageId: this.runtimeCfg.stage.id,
      stageName: this.runtimeCfg.stage.name,
      score: this.score
    });
  }

  assignAttackTokens() {
    const candidates = this.enemies
      .filter((e) => e.canReceiveAttackToken())
      .sort(
        (a, b) =>
          Phaser.Math.Distance.Between(this.player.x, this.player.y, a.x, a.y) -
          Phaser.Math.Distance.Between(this.player.x, this.player.y, b.x, b.y)
      );

    return new Set(candidates.slice(0, this.runtimeCfg.scaling.maxAttackTokens));
  }

  update(time, delta) {
    const input = this.inputManager ? this.inputManager.update(time) : null;

    if (input?.justPressed?.pause && !this.gameOver && !this.stageCleared) {
      this.setPaused(!this.paused);
    }

    if (input?.justPressed?.restart && !this.paused && !this.gameOver && !this.stageCleared) {
      this.restartCurrentStage();
      return;
    }

    if (this.paused) {
      this.emitHudState();
      return;
    }

    if (!this.stageCleared && !this.gameOver) {
      this.elapsedMs += delta;
    }

    // Sync 5-layer parallax scrolling with camera
    const sx = this.cameras.main.scrollX;
    if (this.bgSky) this.bgSky.tilePositionX = sx * 0.18;
    if (this.bgShops) this.bgShops.tilePositionX = sx * 0.72;
    if (this.bgRoad) this.bgRoad.tilePositionX = sx;

    this.updateWeather(delta, time);

    this.enemies = this.enemies.filter((e) => e.active);
    this.props = this.props.filter((p) => p.active);
    this.hitFeel.updateComboTimer(delta);
    this.dropSystem.update(delta, this.player, time);

    const { frozen } = this.hitFeel.consumeHitstop(delta);
    if (frozen) {
      // Freeze active fighter physics & anims while camera shake and VFX run
      this.player.body.setVelocity(0, 0);
      for (const enemy of this.enemies) {
        if (enemy.body) enemy.body.setVelocity(0, 0);
      }
      this.emitHudState();
      return;
    }

    this.player.update(delta, time);
    this.checkZoneProgression();

    const inSuperFlash = this.player.isInSuperFlash();
    if (inSuperFlash && !this.wasInSuperFlash) {
      this.audio?.duckBgm?.(0.25, 1000);
    }
    this.wasInSuperFlash = inSuperFlash;

    if (inSuperFlash) {
      // Freeze enemies during dramatic Super Art Flash spotlight
      for (const enemy of this.enemies) {
        if (enemy.body) enemy.body.setVelocity(0, 0);
      }
    } else {
      const tokenHolders = this.assignAttackTokens();
      for (const enemy of this.enemies) {
        enemy.updateAI(delta, time, this.player, tokenHolders.has(enemy));
      }
    }

    if (!this.gameOver && !this.stageCleared) {
      this.combat.resolvePlayerAttack(this.player, this.enemies, this.props, time);
      for (const hitSpec of this.player.consumeSkillHitEvents()) {
        this.combat.resolvePlayerSkillHit(this.player, this.enemies, this.props, hitSpec, time);
      }
      this.combat.resolveBowlingCollisions(this.enemies);
      if (!inSuperFlash) {
        this.combat.resolveEnemyAttacks(this.enemies, this.player, time);
      }
      this.checkBossReinforcements();
    }

    this.emitHudState();
  }

  emitHudState() {
    const zone = this.getCurrentZone();
    const lastZone = this.stageZones[this.stageZones.length - 1];
    const bossCfg = this.runtimeCfg.bossCfg;

    this.game.events.emit("hud:state", {
      hp: this.player.health,
      maxHp: this.player.maxHealth,
      guard: this.player.guardGauge,
      maxGuard: this.player.maxGuard,
      guardBroken: this.player.state === "GUARD_BREAK",
      meter: this.player.meter,
      maxMeter: this.player.maxMeter,
      nunchaku: this.player.hasNunchaku()
        ? {
            remainingMs: this.player.weaponRemainingMs,
            durationMs: ITEM_CONFIG.nunchaku.durationMs
          }
        : null,
      score: this.score,
      elapsedMs: this.elapsedMs,
      lives: this.lives,
      maxLives: this.runtimeCfg.lives,
      stage: {
        id: this.runtimeCfg.stage.id,
        total: STAGES.length,
        name: this.runtimeCfg.stage.name,
        difficultyLabel: this.runtimeCfg.difficulty.label
      },
      audioMuted: Boolean(this.audio?.isMuted?.()),
      touchEnabled: Boolean(this.touchControls?.isVisible?.()),
      zone: zone
        ? {
            id: zone.id,
            total: this.stageZones.length,
            title: zone.title,
            state: this.zoneState,
            remaining: this.remainingZoneEnemies,
            totalEnemies: this.totalZoneEnemies,
            isBossZone: Boolean(zone.isBossZone)
          }
        : {
            id: this.stageZones.length,
            total: this.stageZones.length,
            title: lastZone?.title || "",
            state: this.zoneState,
            remaining: 0,
            totalEnemies: 0,
            isBossZone: true
          },
      boss: this.boss?.active
        ? {
            name: bossCfg?.name || "BOSS",
            tierStars: bossCfg?.tierStars || "",
            phase: this.boss.phase || (this.boss.enraged ? 2 : 1),
            phaseThresholds: bossCfg?.phaseThresholds || [0.5],
            hp: this.boss.health,
            maxHp: this.boss.maxHealth,
            enraged: this.boss.enraged
          }
        : null
    });
  }
}

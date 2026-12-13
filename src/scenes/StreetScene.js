import Phaser from "phaser";
import {
  CHARACTER_LIST,
  DEFAULT_P1_CHAR_ID,
  DEFAULT_P2_CHAR_ID,
  getCharacterConfig
} from "../config/charactersConfig.js";
import { GAME_HEIGHT, GAME_WIDTH, ITEM_CONFIG, PLAYER_CONFIG } from "../config/combatConfig.js";
import {
  DIFFICULTY_PRESETS,
  EXTENDED_ITEMS,
  STAGES,
  assetUrl,
  buildStageRuntimeConfig,
  calculateStageGradeV2,
  saveStageClear
} from "../config/stagesConfig.js";
import { HitFeelSystem } from "../systems/HitFeelSystem.js";
import { CombatSystem } from "../systems/CombatSystem.js";
import { DropSystem } from "../systems/DropSystem.js";
import { HazardSystem } from "../systems/HazardSystem.js";
import { ensureProceduralArt } from "../systems/ProceduralArt.js";
import { PartnerAI } from "../systems/PartnerAI.js";
import { Player } from "../entities/Player.js";
import { Enemy } from "../entities/Enemy.js";
import { DestructibleProp } from "../entities/DestructibleProp.js";

const VALID_P2_MODES = new Set(["off", "cpu", "player"]);

/**
 * Main 2.5D beat-'em-up gameplay scene supporting 4 unique playable fighters,
 * 1P / 2P CPU Partner / 2P Human Co-Op, 5 full stages, 4 difficulty presets,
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

    this.p1CharId = getCharacterConfig(data?.p1CharId || DEFAULT_P1_CHAR_ID).id;
    this.p2Mode = VALID_P2_MODES.has(data?.p2Mode) ? data.p2Mode : "off";
    this.p2CharId = getCharacterConfig(data?.p2CharId || DEFAULT_P2_CHAR_ID).id;

    this.runtimeCfg = buildStageRuntimeConfig(this.stageIndex, this.difficultyKey);
    if (this.p2Mode !== "off") {
      this.runtimeCfg.scaling.hpMult = Number((this.runtimeCfg.scaling.hpMult * 1.22).toFixed(2));
      this.runtimeCfg.scaling.maxAttackTokens = (this.runtimeCfg.scaling.maxAttackTokens || 2) + 1;
      this.runtimeCfg.zones = this.runtimeCfg.zones.map((z) => ({
        ...z,
        maxConcurrent: Math.min(5, (z.maxConcurrent || 3) + 1)
      }));
    }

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

    for (const charCfg of CHARACTER_LIST) {
      if (!this.textures.exists(charCfg.portraitKey)) {
        this.load.image(charCfg.portraitKey, assetUrl(charCfg.portraitPath));
      }
      if (!this.textures.exists(charCfg.spriteKey)) {
        this.load.spritesheet(charCfg.spriteKey, assetUrl(charCfg.sheetPath), {
          frameWidth: 128,
          frameHeight: 128
        });
      }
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

    this.inputManager?.setTwoPlayerHumanMode(this.p2Mode === "player");

    this.enemies = [];
    this.props = [];
    this.players = [];
    this.p2PartnerAI = null;
    this.score = this.campaignScore;
    this.boss = null;
    this.activeMidBoss = null;
    this.triggeredBossSummons = new Set();
    this.gameOver = false;
    this.stageCleared = false;
    this.wasInSuperFlash = false;
    this.cinematic = null;
    this.slowMoUntil = 0;
    this.slowMoScale = 1;

    this.currentZoneIndex = 0;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;
    this.stageStats = {
      justGuardCount: 0,
      damageTaken: 0,
      perfectDodgeCount: 0,
      rushRepelCount: 0
    };

    ensureProceduralArt(this);

    this.hitFeel = new HitFeelSystem(this, this.audio);
    this.dropSystem = new DropSystem(this, this.audio, this.hitFeel, {
      onBonusScore: (pts) => {
        this.score += pts;
      },
      onFirecracker: (player, x, y) => this.detonateFirecracker(player, x, y)
    });
    this.combat = new CombatSystem(
      this,
      this.hitFeel,
      this.audio,
      {
        onEnemyKilled: (enemy) => this.handleEnemyKilled(enemy),
        onPlayerKilled: (player) => this.handlePlayerKilled(player),
        onJustGuard: () => {
          this.stageStats.justGuardCount += 1;
        },
        onPlayerDamaged: (dmg) => {
          this.stageStats.damageTaken += dmg;
        },
        onPerfectDodge: () => {
          this.stageStats.perfectDodgeCount += 1;
          this.triggerSlowMo(PLAYER_CONFIG.perfectDodgeSlowMs, PLAYER_CONFIG.perfectDodgeSlowScale);
        },
        onRushRepelled: () => {
          this.stageStats.rushRepelCount += 1;
        }
      },
      this.inputManager
    );

    this.hazards = new HazardSystem(this, this.hitFeel, this.audio, {
      onPlayerHit: (player, dmg, dirX, now, opts) =>
        this.combat.applyHazardHit(player, dmg, dirX, now, opts),
      onPlayerDodged: (player, now) => this.combat.handleDodgeThrough(player, now),
      onEnemyHit: (enemy, dmg, dirX) => {
        const killed = enemy.applyBowlingImpact(dmg, dirX);
        if (killed) this.handleEnemyKilled(enemy);
      }
    });

    this.slowMoOverlay = this.add
      .rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x22d3ee, 0.1)
      .setScrollFactor(0)
      .setDepth(845)
      .setVisible(false);

    this.createAnimations();
    this.drawNeonStreet();
    this.createWeather();

    this.physics.world.setBounds(
      this.arenaBounds.left,
      this.arenaBounds.top,
      this.arenaBounds.right - this.arenaBounds.left,
      this.arenaBounds.bottom - this.arenaBounds.top
    );

    const hasP2 = this.p2Mode !== "off";
    const p1 = new Player(this, 220, hasP2 ? 385 : 405, this.audio, this.hitFeel, this.inputManager, {
      maxHealth: this.runtimeCfg.playerMaxHp,
      charId: this.p1CharId,
      playerIndex: 0,
      controlMode: "human",
      lives: this.runtimeCfg.lives,
      showPlayerTag: hasP2
    });
    this.player = p1;
    this.players.push(p1);

    this.p2Player = null;
    if (hasP2) {
      this.p2PartnerAI = new PartnerAI(this);
      const p2 = new Player(this, 170, 435, this.audio, this.hitFeel, this.inputManager, {
        maxHealth: this.runtimeCfg.playerMaxHp,
        charId: this.p2CharId,
        playerIndex: 1,
        controlMode: this.p2Mode === "cpu" ? "cpu" : "human",
        useAltTint: this.p2CharId === this.p1CharId,
        lives: this.runtimeCfg.lives,
        partnerAI: this.p2PartnerAI,
        showPlayerTag: true
      });
      this.p2Player = p2;
      this.players.push(p2);
    }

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

    this.cameraFocus = { x: this.player.x, y: GAME_HEIGHT / 2 };
    this.cameras.main.setBounds(0, 0, this.worldWidth, GAME_HEIGHT);
    this.cameras.main.startFollow(this.cameraFocus, true, 0.1, 0.1);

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

    const modeSuffix =
      this.p2Mode === "cpu"
        ? " • 2P 電腦夥伴同行"
        : this.p2Mode === "player"
          ? " • 2P 雙人協力"
          : "";
    this.game.events.emit("hud:banner", {
      text: `STAGE ${stage.id}/5 // ${stage.name}\n目標通關: ${difficulty.label}${modeSuffix}`,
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
    this.onToggleP2Control = () => {
      if (this.p2Mode === "off" || !this.p2Player) return;
      this.p2Mode = this.p2Mode === "cpu" ? "player" : "cpu";
      this.inputManager?.setTwoPlayerHumanMode(this.p2Mode === "player");
      this.p2Player.setControlMode(this.p2Mode === "cpu" ? "cpu" : "human", this.p2PartnerAI);
      if (this.paused) {
        this.game.events.emit("hud:pause", {
          paused: true,
          stageId: this.runtimeCfg.stage.id,
          stageName: this.runtimeCfg.stage.name,
          difficultyLabel: this.runtimeCfg.difficulty.label,
          p2Mode: this.p2Mode
        });
      }
      this.emitHudState();
    };

    this.game.events.on("game:retryStage", this.onRetryStage);
    this.game.events.on("game:nextStage", this.onNextStage);
    this.game.events.on("game:returnTitle", this.onReturnTitle);
    this.game.events.on("game:togglePause", this.onTogglePause);
    this.game.events.on("game:resume", this.onResume);
    this.game.events.on("game:toggleMute", this.onToggleMute);
    this.game.events.on("game:toggleTouch", this.onToggleTouch);
    this.game.events.on("game:toggleP2Control", this.onToggleP2Control);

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
      this.game.events.off("game:toggleP2Control", this.onToggleP2Control);

      this.inputManager?.setTwoPlayerHumanMode(false);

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
      campaignScore: this.campaignScore,
      p1CharId: this.p1CharId,
      p2Mode: this.p2Mode,
      p2CharId: this.p2CharId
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
        campaignScore: this.score,
        p1CharId: this.p1CharId,
        p2Mode: this.p2Mode,
        p2CharId: this.p2CharId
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
    this.inputManager?.setTwoPlayerHumanMode(false);
    this.audio?.stopBgm?.(350);
    this.game.events.emit("hud:context", { inGameplay: false });
    if (this.scene.isActive("ui")) {
      this.scene.stop("ui");
    }
    this.scene.start("title", {
      stageIndex: this.stageIndex,
      difficultyKey: this.difficultyKey,
      p1CharId: this.p1CharId,
      p2Mode: this.p2Mode,
      p2CharId: this.p2CharId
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
        difficultyLabel: this.runtimeCfg.difficulty.label,
        p2Mode: this.p2Mode
      });
    } else {
      this.physics.world.resume();
      this.tweens.resumeAll();
      this.game.events.emit("hud:context", { inGameplay: true });
      this.game.events.emit("hud:pause", { paused: false });
    }
  }

  createAnimations() {
    for (const charCfg of CHARACTER_LIST) {
      if (!this.anims.exists(charCfg.walkAnimKey)) {
        this.anims.create({
          key: charCfg.walkAnimKey,
          frames: this.anims.generateFrameNumbers(charCfg.spriteKey, { start: 0, end: 1 }),
          frameRate: 7,
          repeat: -1
        });
      }
    }
    if (!this.anims.exists("thug-walk")) {
      this.anims.create({
        key: "thug-walk",
        frames: this.anims.generateFrameNumbers("thug", { start: 0, end: 1 }),
        frameRate: 6,
        repeat: -1
      });
    }
    if (!this.anims.exists("mech-walk") && this.textures.exists("mech")) {
      this.anims.create({
        key: "mech-walk",
        frames: this.anims.generateFrameNumbers("mech", { start: 0, end: 1 }),
        frameRate: 4,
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

    this.bgSky = this.add
      .tileSprite(0, 0, GAME_WIDTH, 280, "bg-sky")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(0);
    if (palette.skyTint && palette.skyTint !== 0xffffff) {
      this.bgSky.setTint(palette.skyTint);
    }

    this.bgShops = this.add
      .tileSprite(0, 64, GAME_WIDTH, 265, "bg-shops")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(1);
    if (palette.shopsTint && palette.shopsTint !== 0xffffff) {
      this.bgShops.setTint(palette.shopsTint);
    }

    this.bgRoad = this.add
      .tileSprite(0, 302, GAME_WIDTH, 240, "bg-road")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2);
    if (palette.roadTint && palette.roadTint !== 0xffffff) {
      this.bgRoad.setTint(palette.roadTint);
    }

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

    const contrastStrip = this.add.graphics().setScrollFactor(0).setDepth(2.5);
    contrastStrip.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0.35, 0.35, 0, 0);
    contrastStrip.fillRect(0, 295, GAME_WIDTH, 60);

    const fg = this.add.graphics().setScrollFactor(1.22).setDepth(820);
    fg.fillStyle(0x020617, 0.42);
    for (let x = 320; x < this.worldWidth * 1.25; x += 680) {
      fg.fillRect(x, 0, 14, GAME_HEIGHT);
      fg.fillRect(x - 16, 42, 46, 8);
    }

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

  _getAlivePlayers() {
    return this.players.filter((p) => p && p.isAlive());
  }

  _getLeadPlayerX() {
    const alive = this._getAlivePlayers();
    if (!alive.length) return this.player?.x || 0;
    return Math.max(...alive.map((p) => p.x));
  }

  _getPrimaryTargetForSpawn() {
    const alive = this._getAlivePlayers();
    return alive[0] || this.player;
  }

  _updateCameraFocusAndLeash() {
    const alive = this._getAlivePlayers();
    if (alive.length > 0 && this.cameraFocus) {
      const avgX = alive.reduce((sum, p) => sum + p.x, 0) / alive.length;
      this.cameraFocus.x = avgX;
      this.cameraFocus.y = GAME_HEIGHT / 2;
    }

    if (this.players.length > 1 && this.zoneState === "ADVANCING") {
      const cam = this.cameras.main;
      const minScreenX = Math.max(this.arenaBounds.left + 28, cam.scrollX + 34);
      const maxScreenX = Math.min(this.arenaBounds.right - 28, cam.scrollX + GAME_WIDTH - 34);
      if (maxScreenX > minScreenX + 40) {
        for (const p of alive) {
          if (p.x < minScreenX) p.x = minScreenX;
          else if (p.x > maxScreenX) p.x = maxScreenX;
        }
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
    if (this._getLeadPlayerX() >= zone.triggerX) {
      this.enterZone(zone);
    }
  }

  enterZone(zone) {
    this.zoneState = "LOCKED";
    const boundLeft = Math.max(this.arenaBounds.left, zone.lockMinX);
    const boundRight = Math.min(this.arenaBounds.right, zone.lockMaxX);

    // Pull any trailing partner cleanly inside the locked zone bounds
    for (const p of this.players) {
      if (!p) continue;
      p.x = Phaser.Math.Clamp(p.x, boundLeft + 28, boundRight - 28);
    }

    this.physics.world.setBounds(
      boundLeft,
      this.arenaBounds.top,
      boundRight - boundLeft,
      this.arenaBounds.bottom - this.arenaBounds.top
    );
    this.cameras.main.setBounds(zone.lockMinX, 0, zone.lockMaxX - zone.lockMinX, GAME_HEIGHT);

    this.game.events.emit("hud:go", { visible: false });

    // Boss zones get the full-screen entrance cinematic instead of a text banner
    if (!zone.isBossZone) {
      this.game.events.emit("hud:banner", {
        text: zone.isMidBossZone ? `${zone.title}\n⚠ 中頭目氣息逼近…` : zone.title,
        durationMs: zone.isMidBossZone ? 2000 : 1700
      });
    }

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
    const refPlayer = this._getPrimaryTargetForSpawn();

    if (enemyType === this.runtimeCfg.stage.bossId) {
      const spawnX = Math.min(boundRight - 70, zone.lockMaxX - 100);
      const boss = new Enemy(this, spawnX, 405, enemyType, this.audio, this.hitFeel, {
        customCfg: this.runtimeCfg.bossCfg,
        applyScaling: this.p2Mode !== "off",
        scaling: this.p2Mode !== "off" ? { hpMult: 1.25, dmgMult: 1, speedMult: 1 } : null,
        onPhaseChange: (b, phase) => this.handleBossPhaseChange(b, phase)
      });
      boss.countsForZone = true;
      this.boss = boss;
      this.enemies.push(boss);
      this.audio?.playBgm(this.runtimeCfg.stage.bossBgmKey, { loop: true });
      this.startBossIntro(boss, { minor: false });
      return;
    }

    const leftX = boundLeft + Phaser.Math.Between(18, 44);
    const rightX = boundRight - Phaser.Math.Between(18, 44);
    let spawnX = Math.random() < 0.5 ? leftX : rightX;
    if (refPlayer && Math.abs(spawnX - refPlayer.x) < 170) {
      spawnX = spawnX === leftX ? rightX : leftX;
    }
    const spawnY = Phaser.Math.Between(this.arenaBounds.top + 32, this.arenaBounds.bottom - 24);

    if (enemyType === this.runtimeCfg.stage.midBossId) {
      const midBoss = new Enemy(this, spawnX, spawnY, enemyType, this.audio, this.hitFeel, {
        customCfg: this.runtimeCfg.midBossCfg,
        applyScaling: this.p2Mode !== "off",
        scaling: this.p2Mode !== "off" ? { hpMult: 1.22, dmgMult: 1, speedMult: 1 } : null
      });
      midBoss.countsForZone = true;
      this.activeMidBoss = midBoss;
      this.enemies.push(midBoss);
      this.startBossIntro(midBoss, { minor: true });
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
    this.hitFeel.spawnFloatingText(boss.x, boss.y + boss.headY - 44, `PHASE ${phase} 覺醒！`, "crit");
    this.hitFeel.shake(7, 220);
    this.game.events.emit("hud:alert", {
      text: boss.isMech ? `⚠ OVERDRIVE PHASE ${phase} ⚠` : `⚠ PHASE ${phase} ⚠`,
      durationMs: 1200
    });
    this.dropSystem.onBossPhaseChange(this.players, boss);
  }

  /**
   * Boss / mid-boss entrance: freeze the fight, pan & zoom to the boss as it drops in,
   * and show the full-screen WARNING banner in the HUD.
   */
  startBossIntro(enemy, { minor = false } = {}) {
    const now = this.time.now;
    const cfg = enemy.cfg || {};
    const durationMs = minor ? 1900 : 3200;
    this.cinematic = { enemy, until: now + durationMs, minor };
    this.hazards?.clear();

    enemy.startIntro(minor ? 300 : 620, (e) => this.onBossLanded(e, minor));

    for (const p of this.players) {
      if (!p?.body) continue;
      p.body.setVelocity(0, 0);
      if (p.state === "WALK" || p.state === "DASH" || p.state === "DODGE") {
        p.state = "IDLE";
      }
      p.bufferedAction = null;
    }

    const cam = this.cameras.main;
    cam.stopFollow();
    cam.pan(enemy.x, GAME_HEIGHT / 2, 650, "Sine.easeInOut");
    cam.zoomTo(minor ? 1.08 : 1.18, 650, "Sine.easeInOut");

    this.game.events.emit("hud:banner", { text: "", durationMs: 1 });
    this.game.events.emit("hud:bossIntro", {
      name: cfg.name || "BOSS",
      title: minor ? "MID-BOSS // 中頭目" : cfg.title || `STAGE ${this.runtimeCfg.stage.id} BOSS`,
      stars: minor ? "" : cfg.tierStars || "",
      minor,
      isMech: Boolean(cfg.isMech),
      durationMs
    });
    this.audio?.playAlarm?.(minor ? 1 : 3);
    this.audio?.duckBgm?.(0.35, durationMs);
  }

  onBossLanded(enemy, minor) {
    if (!enemy?.active) return;
    this.hitFeel.shake(minor ? 7 : 13, minor ? 260 : 420);
    this.hitFeel.spawnBossShockwave(enemy.x, enemy.y);
    this.hitFeel.spawnDustPuff(enemy.x - 30, enemy.y, 6);
    this.hitFeel.spawnDustPuff(enemy.x + 30, enemy.y, 6);
    if (enemy.isMech) {
      this.audio?.playExplosion?.(true);
      this.hitFeel.spawnGroundSlamWave?.(enemy.x, enemy.y, 0xf43f5e, 1.4);
    } else {
      this.audio?.playBossSlam();
    }
    this.hitFeel.spawnFloatingText(
      enemy.x,
      enemy.y + enemy.headY - 30,
      enemy.isMech ? "SYSTEM ONLINE" : minor ? "!!" : "咆哮!!",
      "crit"
    );
  }

  endBossIntro() {
    const cin = this.cinematic;
    this.cinematic = null;
    const cam = this.cameras.main;
    cam.zoomTo(1, 380, "Sine.easeInOut");
    cam.startFollow(this.cameraFocus, true, 0.1, 0.1);
    if (cin?.enemy?.active) {
      cin.enemy.endIntro(this.time.now);
    }
  }

  triggerSlowMo(durationMs, scale) {
    this.slowMoUntil = this.time.now + durationMs;
    this.slowMoScale = scale;
    this.game.events.emit("hud:alert", { text: "PERFECT DODGE — 反擊時間!", durationMs: 700, color: "#67e8f9" });
  }

  detonateFirecracker(player, x, y) {
    const cfg = EXTENDED_ITEMS.firecracker;
    this.hitFeel.spawnBossShockwave(x, y);
    this.hitFeel.spawnGroundSlamWave?.(x, y, 0xef4444, 1.2);
    for (let i = 0; i < 6; i += 1) {
      this.time.delayedCall(i * 70, () => {
        if (!this.sys.isActive()) return;
        this.hitFeel.spawnHitSparks(
          x + Phaser.Math.Between(-90, 90),
          y - Phaser.Math.Between(10, 60),
          i % 2 === 0 ? 1 : -1,
          "finisher"
        );
      });
    }
    this.audio?.playExplosion?.(true);
    this.hitFeel.shake(8, 220);
    player.pendingSkillHits.push({
      kind: "ex",
      shape: "radial",
      tickIndex: 0,
      isFinisher: true,
      damage: cfg.damage,
      rangeX: cfg.rangeX,
      rangeY: cfg.rangeY,
      breaksArmor: true,
      knockbackVx: 320,
      launchVz: 230,
      knockdown: true,
      bowlingDamage: 10,
      hitstopMs: 90,
      shake: { intensity: 9, duration: 220 }
    });
  }

  playMechDeathExplosions(x, y, headY) {
    for (let i = 0; i < 8; i += 1) {
      this.time.delayedCall(i * 140, () => {
        if (!this.sys.isActive()) return;
        const ex = x + Phaser.Math.Between(-70, 70);
        const ey = y + Phaser.Math.Between(Math.round(headY * 0.9), -10);
        this.hitFeel.spawnHitSparks(ex, ey, i % 2 === 0 ? 1 : -1, "finisher");
        this.hitFeel.spawnBossShockwave(ex, Math.max(ey, y - 20));
        this.audio?.playExplosion?.(i === 7);
        this.hitFeel.shake(i === 7 ? 14 : 6, i === 7 ? 420 : 140);
      });
    }
  }

  unlockCurrentZone() {
    this.physics.world.setBounds(
      this.arenaBounds.left,
      this.arenaBounds.top,
      this.arenaBounds.right - this.arenaBounds.left,
      this.arenaBounds.bottom - this.arenaBounds.top
    );
    this.cameras.main.setBounds(0, 0, this.worldWidth, GAME_HEIGHT);

    const clearedZone = this.stageZones[this.currentZoneIndex];
    this.currentZoneIndex += 1;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;

    const nextZone = this.stageZones[this.currentZoneIndex];
    const lead = this._getAlivePlayers()[0] || this.player;
    const rewardX = Phaser.Math.Clamp(
      (lead?.x || 0) + 70,
      (clearedZone?.lockMinX ?? 0) + 60,
      (clearedZone?.lockMaxX ?? this.worldWidth) - 60
    );
    const rewardY = (this.arenaBounds.top + this.arenaBounds.bottom) / 2;
    this.dropSystem.onZoneCleared(this.players, rewardX, rewardY, {
      preBoss: Boolean(nextZone?.isBossZone)
    });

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
    const refPlayer = this._getPrimaryTargetForSpawn();

    summons.forEach((summon, idx) => {
      if (this.triggeredBossSummons.has(idx)) return;
      if (this.boss.health > this.boss.maxHealth * summon.threshold) return;

      this.triggeredBossSummons.add(idx);
      const adds = summon.adds || [];
      adds.forEach((addType, addIdx) => {
        const dir = addIdx % 2 === 0 ? -1 : 1;
        const offset = dir * (200 + addIdx * 45);
        const sx = Phaser.Math.Clamp((refPlayer?.x || this.boss.x) + offset, minX, maxX);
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
      this.hazards?.clear();
      if (this.cinematic) this.endBossIntro();
      if (enemy.isMech) {
        this.playMechDeathExplosions(enemy.x, enemy.y, enemy.headY);
      }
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

      this.time.delayedCall(enemy.isMech ? 1600 : 1100, () => {
        if (!this.sys.isActive()) return;
        const clearTimeMs = Math.max(1000, Math.round(this.elapsedMs));
        const parTimeMs = this.runtimeCfg.parTimeMs;
        const alive = this._getAlivePlayers();
        const gradePlayer = this.player.isAlive() ? this.player : alive[0] || this.player;
        const gradeResult = calculateStageGradeV2({
          remainingHp: gradePlayer.health,
          maxHp: gradePlayer.maxHealth,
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

        const totalRemainingLives = this.players.reduce((sum, p) => sum + (p?.lives || 0), 0);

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
          remainingHp: gradePlayer.health,
          maxHp: gradePlayer.maxHealth,
          livesRemaining: totalRemainingLives,
          livesLost: this.livesLost,
          damageTaken: this.stageStats.damageTaken,
          p1CharName: this.player.charConfig.name,
          p2CharName: this.p2Player ? this.p2Player.charConfig.name : null,
          p2Mode: this.p2Mode,
          ...gradeResult
        });
      });
      return;
    }

    this.dropSystem.onEnemyKilled(enemy, this.players);

    const zone = this.getCurrentZone();
    if (this.zoneState === "LOCKED" && zone) {
      this.fillZoneSpawns(zone);
      if (!zone.isBossZone && this.pendingWaveQueue.length === 0 && this.remainingZoneEnemies <= 0) {
        this.unlockCurrentZone();
      }
    }
  }

  handlePlayerKilled(killedPlayer = this.player) {
    if (!killedPlayer || killedPlayer.respawning || this.gameOver || this.stageCleared) return;

    const tag =
      killedPlayer.playerIndex === 0 ? "1P" : killedPlayer.controlMode === "cpu" ? "CPU" : "2P";

    if (killedPlayer.lives > 1) {
      killedPlayer.lives -= 1;
      if (killedPlayer === this.player) {
        this.lives = killedPlayer.lives;
      }
      this.livesLost += 1;
      killedPlayer.respawning = true;
      this.game.events.emit("hud:banner", {
        text: `${tag} 生命 -1！剩餘生命 ×${killedPlayer.lives}`,
        durationMs: 1200
      });

      this.time.delayedCall(1100, () => {
        if (!this.sys.isActive() || this.stageCleared) return;
        killedPlayer.respawning = false;
        const aliveTeammate = this.players.find((p) => p && p !== killedPlayer && p.isAlive());
        const zone = this.getCurrentZone();
        const minX =
          this.zoneState === "LOCKED" && zone
            ? Math.max(this.arenaBounds.left, zone.lockMinX) + 32
            : this.arenaBounds.left + 32;
        const maxX =
          this.zoneState === "LOCKED" && zone
            ? Math.min(this.arenaBounds.right, zone.lockMaxX) - 32
            : this.arenaBounds.right - 32;
        const spawnPos = aliveTeammate
          ? {
              x: Phaser.Math.Clamp(aliveTeammate.x - aliveTeammate.facing * 42, minX, maxX),
              y: Phaser.Math.Clamp(
                aliveTeammate.y + 20,
                this.arenaBounds.top + 16,
                this.arenaBounds.bottom - 16
              )
            }
          : {
              x: Phaser.Math.Clamp(killedPlayer.x, minX, maxX),
              y: Phaser.Math.Clamp(
                killedPlayer.y,
                this.arenaBounds.top + 16,
                this.arenaBounds.bottom - 16
              )
            };
        killedPlayer.respawnInPlace(this.time.now, spawnPos);
      });
      return;
    }

    killedPlayer.lives = 0;
    if (killedPlayer === this.player) {
      this.lives = 0;
    }

    const allOut = this.players.every((p) => !p || (!p.isAlive() && p.lives <= 0 && !p.respawning));
    if (allOut) {
      this.gameOver = true;
      this.game.events.emit("hud:context", { inGameplay: false });
      this.game.events.emit("hud:gameover", {
        stageIndex: this.stageIndex,
        stageId: this.runtimeCfg.stage.id,
        stageName: this.runtimeCfg.stage.name,
        score: this.score
      });
    } else {
      this.game.events.emit("hud:banner", {
        text: `${tag} 戰力耗盡！`,
        durationMs: 1400
      });
    }
  }

  assignAttackTokens() {
    const alivePlayers = this._getAlivePlayers();
    if (!alivePlayers.length) return new Set();

    const distToNearestPlayer = (enemy) => {
      let minDist = Infinity;
      for (const p of alivePlayers) {
        const d = Phaser.Math.Distance.Between(p.x, p.y, enemy.x, enemy.y);
        if (d < minDist) minDist = d;
      }
      return minDist;
    };

    const candidates = this.enemies
      .filter((e) => e.canReceiveAttackToken())
      .sort((a, b) => distToNearestPlayer(a) - distToNearestPlayer(b));

    return new Set(candidates.slice(0, this.runtimeCfg.scaling.maxAttackTokens));
  }

  update(time, delta) {
    if (this.inputManager) {
      this.inputManager.update(time);
    }
    const inputP1 = this.inputManager ? this.inputManager.getState(0) : null;
    const inputP2 = this.inputManager ? this.inputManager.getState(1) : null;

    if ((inputP1?.justPressed?.pause || inputP2?.justPressed?.pause) && !this.gameOver && !this.stageCleared) {
      this.setPaused(!this.paused);
    }

    if (
      (inputP1?.justPressed?.restart || inputP2?.justPressed?.restart) &&
      !this.paused &&
      !this.gameOver &&
      !this.stageCleared
    ) {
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

    const sx = this.cameras.main.scrollX;
    if (this.bgSky) this.bgSky.tilePositionX = sx * 0.18;
    if (this.bgShops) this.bgShops.tilePositionX = sx * 0.72;
    if (this.bgRoad) this.bgRoad.tilePositionX = sx;

    this.updateWeather(delta, time);

    this.enemies = this.enemies.filter((e) => e.active);
    this.props = this.props.filter((p) => p.active);
    this.hitFeel.updateComboTimer(delta);
    this.dropSystem.update(delta, this.players, time);

    const { frozen } = this.hitFeel.consumeHitstop(delta);
    if (frozen) {
      for (const p of this.players) {
        if (p?.body) p.body.setVelocity(0, 0);
      }
      for (const enemy of this.enemies) {
        if (enemy.body) enemy.body.setVelocity(0, 0);
      }
      this.emitHudState();
      return;
    }

    // Boss entrance cinematic: everything but the boss drop-in is frozen
    if (this.cinematic) {
      if (time >= this.cinematic.until || !this.cinematic.enemy?.active) {
        this.endBossIntro();
      } else {
        for (const p of this.players) {
          if (p?.body) p.body.setVelocity(0, 0);
        }
        for (const enemy of this.enemies) {
          if (enemy === this.cinematic.enemy) {
            enemy.updateAI(delta, time, this.players, false);
          } else if (enemy.body) {
            enemy.body.setVelocity(0, 0);
          }
        }
        this.emitHudState();
        return;
      }
    }

    const slowMoActive = time < this.slowMoUntil;
    const enemyDelta = slowMoActive ? delta * this.slowMoScale : delta;
    if (this.slowMoOverlay.visible !== slowMoActive) {
      this.slowMoOverlay.setVisible(slowMoActive);
    }

    const aiContext = {
      players: this.players,
      enemies: this.enemies,
      items: this.dropSystem.items,
      zoneState: this.zoneState,
      arenaBounds: this.arenaBounds
    };

    for (const p of this.players) {
      if (p?.active) {
        p.update(delta, time, aiContext);
      }
    }

    this._updateCameraFocusAndLeash();
    this.checkZoneProgression();

    const inSuperFlash = this.players.some((p) => p && p.isAlive() && p.isInSuperFlash());
    if (inSuperFlash && !this.wasInSuperFlash) {
      this.audio?.duckBgm?.(0.25, 1000);
    }
    this.wasInSuperFlash = inSuperFlash;

    if (inSuperFlash) {
      for (const enemy of this.enemies) {
        if (enemy.body) enemy.body.setVelocity(0, 0);
      }
    } else {
      const tokenHolders = this.assignAttackTokens();
      for (const enemy of this.enemies) {
        // Undo last frame's slow-mo velocity scaling so AI logic sees true velocities
        if (enemy.body && enemy._velScale) {
          enemy.body.velocity.x /= enemy._velScale;
          enemy.body.velocity.y /= enemy._velScale;
          enemy._velScale = 0;
        }
        enemy.updateAI(enemyDelta, time, this.players, tokenHolders.has(enemy));
        if (slowMoActive && enemy.active && enemy.body) {
          enemy.body.velocity.x *= this.slowMoScale;
          enemy.body.velocity.y *= this.slowMoScale;
          enemy._velScale = this.slowMoScale;
        }
      }
      this.hazards.update(enemyDelta, this.players, this.enemies, time);
    }

    if (!this.gameOver && !this.stageCleared) {
      for (const p of this.players) {
        if (!p || !p.isAlive()) continue;
        this.combat.resolvePlayerAttack(p, this.enemies, this.props, time);
        for (const hitSpec of p.consumeSkillHitEvents()) {
          this.combat.resolvePlayerSkillHit(p, this.enemies, this.props, hitSpec, time);
        }
      }
      this.combat.resolveBowlingCollisions(this.enemies);
      if (!inSuperFlash) {
        this.combat.resolveEnemyAttacks(this.enemies, this.players, time);
      }
      this.checkBossReinforcements();
    }

    this.emitHudState();
  }

  _buildPlayerHudPayload(player) {
    if (!player) return null;
    return {
      charId: player.charConfig.id,
      charName: player.charConfig.shortName,
      fullName: player.charConfig.name,
      portraitKey: player.charConfig.portraitKey,
      accentColor: player.charConfig.accentColor,
      accentHex: player.charConfig.accentHex,
      controlMode: player.controlMode,
      lives: player.lives,
      hp: player.health,
      maxHp: player.maxHealth,
      guard: player.guardGauge,
      maxGuard: player.maxGuard,
      guardBroken: player.state === "GUARD_BREAK",
      meter: player.meter,
      maxMeter: player.maxMeter,
      stamina: player.stamina,
      maxStamina: player.maxStamina,
      exhausted: player.state === "EXHAUSTED",
      buffs: {
        staminaInfiniteMs: player.staminaInfiniteMs,
        speedBuffMs: player.speedBuffMs,
        shieldHits: player.shieldHits,
        shieldMs: player.shieldMs
      },
      nunchaku: player.hasNunchaku()
        ? {
            remainingMs: player.weaponRemainingMs,
            durationMs: ITEM_CONFIG.nunchaku.durationMs
          }
        : null
    };
  }

  emitHudState() {
    const zone = this.getCurrentZone();
    const lastZone = this.stageZones[this.stageZones.length - 1];
    const bossCfg = this.runtimeCfg.bossCfg;
    const p1Hud = this._buildPlayerHudPayload(this.player);
    const p2Hud = this._buildPlayerHudPayload(this.p2Player);

    this.game.events.emit("hud:state", {
      hp: this.player.health,
      maxHp: this.player.maxHealth,
      guard: this.player.guardGauge,
      maxGuard: this.player.maxGuard,
      guardBroken: this.player.state === "GUARD_BREAK",
      meter: this.player.meter,
      maxMeter: this.player.maxMeter,
      nunchaku: p1Hud?.nunchaku || null,
      lives: this.player.lives,
      maxLives: this.runtimeCfg.lives,
      p1: p1Hud,
      p2: p2Hud,
      p2Mode: this.p2Mode,
      score: this.score,
      elapsedMs: this.elapsedMs,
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

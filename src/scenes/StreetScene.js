import Phaser from "phaser";
import {
  ARENA,
  ENEMY_CONFIG,
  GAME_HEIGHT,
  GAME_WIDTH,
  ITEM_CONFIG,
  STAGE_PROPS,
  STAGE_ZONES,
  WORLD_WIDTH,
  calculateStageGrade
} from "../config/combatConfig.js";
import { AudioSystem } from "../systems/AudioSystem.js";
import { HitFeelSystem } from "../systems/HitFeelSystem.js";
import { CombatSystem } from "../systems/CombatSystem.js";
import { DropSystem } from "../systems/DropSystem.js";
import { Player } from "../entities/Player.js";
import { Enemy } from "../entities/Enemy.js";
import { DestructibleProp } from "../entities/DestructibleProp.js";

export class StreetScene extends Phaser.Scene {
  constructor() {
    super("street");
  }

  preload() {
    this.load.image("bg-sky", "/assets/bg-sky.png");
    this.load.image("bg-shops", "/assets/bg-shops.png");
    this.load.image("bg-road", "/assets/bg-road.png");
    this.load.image("hero-portrait", "/assets/hero-portrait.png");

    this.load.spritesheet("hero", "/assets/hero-sheet.png", {
      frameWidth: 128,
      frameHeight: 128
    });
    this.load.spritesheet("thug", "/assets/thug-sheet.png", {
      frameWidth: 128,
      frameHeight: 128
    });
    this.load.spritesheet("boss", "/assets/boss-sheet.png", {
      frameWidth: 128,
      frameHeight: 128
    });
    this.load.spritesheet("items-props", "/assets/items-props.png", {
      frameWidth: 64,
      frameHeight: 64
    });
  }

  create() {
    this.enemies = [];
    this.props = [];
    this.score = 0;
    this.boss = null;
    this.bossSummonedAdds = false;
    this.gameOver = false;

    this.currentZoneIndex = 0;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;
    this.stageStats = {
      startTime: null,
      justGuardCount: 0,
      damageTaken: 0
    };

    this.audio = new AudioSystem();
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

    this.physics.world.setBounds(
      ARENA.left,
      ARENA.top,
      ARENA.right - ARENA.left,
      ARENA.bottom - ARENA.top
    );

    this.player = new Player(this, 220, 405, this.audio, this.hitFeel);

    for (const propCfg of STAGE_PROPS) {
      this.props.push(
        new DestructibleProp(this, propCfg.x, propCfg.y, propCfg.type, {
          guaranteedItem: propCfg.guaranteedItem || null,
          audio: this.audio,
          hitFeel: this.hitFeel,
          dropSystem: this.dropSystem
        })
      );
    }

    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, GAME_HEIGHT);
    this.cameras.main.startFollow(this.player, true, 0.09, 0.09);

    if (!this.scene.isActive("ui")) {
      this.scene.launch("ui");
    }
    this.game.events.emit("hud:reset");

    this.restartKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.input.keyboard.on("keydown", () => this.audio.unlock());
    this.input.on("pointerdown", () => this.audio.unlock());

    this.emitHudState();
    this.hitFeel.emitCombo();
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
    // L0: Distant neon skyline & moon (parallax 0.18)
    this.bgSky = this.add
      .tileSprite(0, 0, GAME_WIDTH, 280, "bg-sky")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(0);

    // L1: Midground night-market shops, lanterns & neon signs (parallax 0.72)
    this.bgShops = this.add
      .tileSprite(0, 64, GAME_WIDTH, 265, "bg-shops")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(1);

    // L2: Playable wet cracked asphalt street with neon puddle reflections (scroll 1.0)
    this.bgRoad = this.add
      .tileSprite(0, 302, GAME_WIDTH, 240, "bg-road")
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(2);

    // Subtle atmospheric contrast strip behind fighters so sprites pop cleanly
    const contrastStrip = this.add.graphics().setScrollFactor(0).setDepth(2.5);
    contrastStrip.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0.35, 0.35, 0, 0);
    contrastStrip.fillRect(0, 295, GAME_WIDTH, 60);

    // L4: Foreground passing streetlamp silhouettes (parallax 1.22)
    const fg = this.add.graphics().setScrollFactor(1.22).setDepth(820);
    fg.fillStyle(0x020617, 0.42);
    for (let x = 320; x < WORLD_WIDTH * 1.25; x += 680) {
      fg.fillRect(x, 0, 14, GAME_HEIGHT);
      fg.fillRect(x - 16, 42, 46, 8);
    }

    // Zone wall markers along the 3400px street for Zones 1-4
    const zoneMarkers = this.add.graphics().setDepth(3);
    for (const zone of STAGE_ZONES) {
      const markerX = Math.max(28, zone.lockMinX + 24);
      const color = zone.isBossZone ? "#f43f5e" : "#22d3ee";
      const lineColor = zone.isBossZone ? 0xf43f5e : 0x22d3ee;

      if (zone.lockMinX > 0) {
        zoneMarkers.lineStyle(2, lineColor, 0.45);
        zoneMarkers.lineBetween(zone.lockMinX, ARENA.top - 4, zone.lockMinX, ARENA.bottom + 4);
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

  getCurrentZone() {
    return STAGE_ZONES[this.currentZoneIndex] || null;
  }

  checkZoneProgression() {
    if (this.gameOver || this.zoneState !== "ADVANCING") return;
    const zone = this.getCurrentZone();
    if (!zone) return;
    if (this.player.x >= zone.triggerX) {
      this.enterZone(zone);
    }
  }

  enterZone(zone) {
    this.zoneState = "LOCKED";
    const boundLeft = Math.max(ARENA.left, zone.lockMinX);
    const boundRight = Math.min(ARENA.right, zone.lockMaxX);

    this.physics.world.setBounds(boundLeft, ARENA.top, boundRight - boundLeft, ARENA.bottom - ARENA.top);
    this.cameras.main.setBounds(zone.lockMinX, 0, zone.lockMaxX - zone.lockMinX, GAME_HEIGHT);

    this.game.events.emit("hud:go", { visible: false });
    this.game.events.emit("hud:banner", {
      text: zone.isBossZone ? `WARNING! ${zone.title}\n關底魔王『夜王・赤虎』登場！` : zone.title,
      durationMs: zone.isBossZone ? 2200 : 1700
    });

    this.pendingWaveQueue = zone.waves.flat();
    this.totalZoneEnemies = this.pendingWaveQueue.length;
    this.remainingZoneEnemies = this.pendingWaveQueue.length;
    this.fillZoneSpawns(zone);
  }

  fillZoneSpawns(zone) {
    if (!zone || this.gameOver || this.zoneState !== "LOCKED") return;
    let activeCount = this.enemies.filter((e) => e.active && e.isAlive() && e.countsForZone).length;
    while (activeCount < zone.maxConcurrent && this.pendingWaveQueue.length > 0) {
      const enemyType = this.pendingWaveQueue.shift();
      this.spawnZoneEnemy(enemyType, zone);
      activeCount += 1;
    }
  }

  spawnZoneEnemy(enemyType, zone) {
    const boundLeft = Math.max(ARENA.left, zone.lockMinX);
    const boundRight = Math.min(ARENA.right, zone.lockMaxX);

    if (enemyType === "boss") {
      const spawnX = Math.min(boundRight - 70, zone.lockMaxX - 100);
      const boss = new Enemy(this, spawnX, 405, "boss", this.audio, this.hitFeel);
      boss.countsForZone = true;
      this.boss = boss;
      this.enemies.push(boss);
      return;
    }

    const leftX = boundLeft + Phaser.Math.Between(18, 44);
    const rightX = boundRight - Phaser.Math.Between(18, 44);
    let spawnX = Math.random() < 0.5 ? leftX : rightX;
    if (Math.abs(spawnX - this.player.x) < 170) {
      spawnX = spawnX === leftX ? rightX : leftX;
    }
    const spawnY = Phaser.Math.Between(ARENA.top + 32, ARENA.bottom - 24);
    const enemy = new Enemy(this, spawnX, spawnY, enemyType, this.audio, this.hitFeel);
    enemy.countsForZone = true;
    this.enemies.push(enemy);
  }

  unlockCurrentZone() {
    this.physics.world.setBounds(
      ARENA.left,
      ARENA.top,
      ARENA.right - ARENA.left,
      ARENA.bottom - ARENA.top
    );
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, GAME_HEIGHT);

    this.currentZoneIndex += 1;
    this.zoneState = "ADVANCING";
    this.pendingWaveQueue = [];
    this.totalZoneEnemies = 0;
    this.remainingZoneEnemies = 0;

    this.game.events.emit("hud:go", { visible: true });
    this.audio.playGoChime();
  }

  checkBossReinforcements() {
    if (
      !this.boss ||
      !this.boss.isAlive() ||
      this.bossSummonedAdds ||
      this.boss.health > this.boss.maxHealth * 0.7
    ) {
      return;
    }

    this.bossSummonedAdds = true;
    const zone = this.getCurrentZone();
    const minX = (zone ? Math.max(ARENA.left, zone.lockMinX) : ARENA.left) + 30;
    const maxX = (zone ? Math.min(ARENA.right, zone.lockMaxX) : ARENA.right) - 30;
    const offsets = [-240, 240];
    for (const offset of offsets) {
      const sx = Phaser.Math.Clamp(this.player.x + offset, minX, maxX);
      const sy = Phaser.Math.Between(ARENA.top + 35, ARENA.bottom - 25);
      const thug = new Enemy(this, sx, sy, "thug", this.audio, this.hitFeel);
      thug.countsForZone = false;
      this.enemies.push(thug);
    }
    this.hitFeel.spawnFloatingText(this.boss.x, this.boss.y - 140, "街頭援軍來了！", "crit");
  }

  handleEnemyKilled(enemy) {
    this.score += enemy.cfg.score;
    if (enemy.countsForZone) {
      this.remainingZoneEnemies = Math.max(0, this.remainingZoneEnemies - 1);
    }

    if (enemy.isBoss) {
      this.boss = null;
      this.gameOver = true;
      this.zoneState = "CLEARED_ALL";
      this.audio.playStageClear();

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
        const clearTimeMs = Math.max(
          1000,
          this.time.now - (this.stageStats.startTime ?? this.time.now)
        );
        const gradeResult = calculateStageGrade({
          remainingHp: this.player.health,
          maxHp: this.player.maxHealth,
          maxCombo: this.hitFeel.maxCombo,
          clearTimeMs,
          justGuardCount: this.stageStats.justGuardCount,
          score: this.score
        });
        this.game.events.emit("hud:clear", {
          score: this.score,
          clearTimeMs,
          maxCombo: this.hitFeel.maxCombo,
          justGuardCount: this.stageStats.justGuardCount,
          remainingHp: this.player.health,
          maxHp: this.player.maxHealth,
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
    this.gameOver = true;
    this.game.events.emit("hud:banner", {
      text: "被打倒了！按 R 重新開始",
      durationMs: 0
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

    return new Set(candidates.slice(0, ENEMY_CONFIG.maxAttackTokens));
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.restartKey)) {
      this.game.events.emit("hud:reset");
      this.scene.restart();
      return;
    }

    if (this.stageStats.startTime === null) {
      this.stageStats.startTime = time;
    }

    // Sync 5-layer parallax scrolling with camera
    const sx = this.cameras.main.scrollX;
    if (this.bgSky) this.bgSky.tilePositionX = sx * 0.18;
    if (this.bgShops) this.bgShops.tilePositionX = sx * 0.72;
    if (this.bgRoad) this.bgRoad.tilePositionX = sx;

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

    if (!this.gameOver) {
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
      zone: zone
        ? {
            id: zone.id,
            total: STAGE_ZONES.length,
            title: zone.title,
            state: this.zoneState,
            remaining: this.remainingZoneEnemies,
            totalEnemies: this.totalZoneEnemies,
            isBossZone: Boolean(zone.isBossZone)
          }
        : {
            id: STAGE_ZONES.length,
            total: STAGE_ZONES.length,
            title: STAGE_ZONES[STAGE_ZONES.length - 1].title,
            state: this.zoneState,
            remaining: 0,
            totalEnemies: 0,
            isBossZone: true
          },
      boss: this.boss?.active
        ? {
            name: ENEMY_CONFIG.boss.name,
            hp: this.boss.health,
            maxHp: this.boss.maxHealth,
            enraged: this.boss.enraged
          }
        : null
    });
  }
}

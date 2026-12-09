import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "../config/combatConfig.js";

function formatClock(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

/**
 * Arcade HUD & interactive overlay scene running in parallel over StreetScene.
 */
export class UIScene extends Phaser.Scene {
  constructor() {
    super("ui");
  }

  create() {
    this.audio = this.game.registry.get("audioSystem");
    this.inputManager = this.game.registry.get("inputManager");
    this.touchControls = this.game.registry.get("touchControls");

    this.maxHp = 100;
    this.drainHp = 100;
    this.targetHp = 100;
    this.currentMeter = 0;
    this.nunchakuState = null;

    this.activeOverlay = null;
    this.overlayButtons = [];
    this.overlayButtonIndex = 0;
    this.overlayInputGuardUntil = 0;
    this.bossThresholdsKey = "";
    this.bossThresholdTicks = [];
    this.bannerTimer = null;
    this.toastTimer = null;

    this.createPlayerHud();
    this.createTopCenterPill();
    this.createTopUtilityButtons();
    this.createScoreAndComboHud();
    this.createBossBar();
    this.createBannersAndToasts();
    this.createPauseOverlay();
    this.createGameOverOverlay();
    this.createClearOverlay();

    this.onState = (data) => this.handleState(data);
    this.onCombo = (data) => this.handleCombo(data);
    this.onBanner = (data) => this.handleBanner(data);
    this.onGo = (data) => this.handleGo(data);
    this.onClear = (data) => this.handleClear(data);
    this.onPause = (data) => this.handlePause(data);
    this.onGameOver = (data) => this.handleGameOver(data);
    this.onGamepad = (data) => this.handleGamepadToast(data);
    this.onReset = () => this.handleReset();

    this.game.events.on("hud:state", this.onState);
    this.game.events.on("hud:combo", this.onCombo);
    this.game.events.on("hud:banner", this.onBanner);
    this.game.events.on("hud:go", this.onGo);
    this.game.events.on("hud:clear", this.onClear);
    this.game.events.on("hud:pause", this.onPause);
    this.game.events.on("hud:gameover", this.onGameOver);
    this.game.events.on("hud:gamepad", this.onGamepad);
    this.game.events.on("hud:reset", this.onReset);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off("hud:state", this.onState);
      this.game.events.off("hud:combo", this.onCombo);
      this.game.events.off("hud:banner", this.onBanner);
      this.game.events.off("hud:go", this.onGo);
      this.game.events.off("hud:clear", this.onClear);
      this.game.events.off("hud:pause", this.onPause);
      this.game.events.off("hud:gameover", this.onGameOver);
      this.game.events.off("hud:gamepad", this.onGamepad);
      this.game.events.off("hud:reset", this.onReset);
    });
  }

  createPlayerHud() {
    const panel = this.add.graphics();
    panel.fillStyle(0x0b1120, 0.84);
    panel.fillRoundedRect(14, 12, 368, 96, 8);
    panel.lineStyle(1.5, 0x334155, 0.95);
    panel.strokeRoundedRect(14, 12, 368, 96, 8);

    this.add.rectangle(51, 60, 62, 62, 0x0f172a).setStrokeStyle(2, 0x22d3ee, 0.85);
    this.portrait = this.add.image(51, 60, "hero-portrait").setDisplaySize(58, 58);

    this.add.text(90, 20, "HERO", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "12px",
      fontStyle: "bold",
      color: "#fb923c"
    });

    this.hpText = this.add
      .text(368, 20, "100 / 100", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        color: "#e2e8f0"
      })
      .setOrigin(1, 0);

    // HP Bar + delayed white drain layer
    this.add.rectangle(90, 38, 278, 13, 0x1e293b).setOrigin(0, 0);
    this.hpDrainBar = this.add.rectangle(90, 38, 278, 13, 0xffffff, 0.85).setOrigin(0, 0);
    this.hpBar = this.add.rectangle(90, 38, 278, 13, 0x22c55e).setOrigin(0, 0);

    // Guard Gauge
    this.add.text(90, 56, "GUARD", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#93c5fd"
    });
    this.add.rectangle(132, 58, 120, 7, 0x1e293b).setOrigin(0, 0);
    this.guardBar = this.add.rectangle(132, 58, 120, 7, 0x38bdf8).setOrigin(0, 0);

    // Dual Meter Bars
    this.add.text(90, 72, "BAR 1", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#67e8f9"
    });
    this.add.rectangle(132, 74, 155, 8, 0x1e293b).setOrigin(0, 0);
    this.meterBar1 = this.add.rectangle(132, 74, 0, 8, 0x06b6d4).setOrigin(0, 0);
    this.meter1Tag = this.add.text(294, 72, "EX", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#475569"
    });

    this.add.text(90, 87, "BAR 2", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#fcd34d"
    });
    this.add.rectangle(132, 89, 155, 8, 0x1e293b).setOrigin(0, 0);
    this.meterBar2 = this.add.rectangle(132, 89, 0, 8, 0xf59e0b).setOrigin(0, 0);
    this.meter2Tag = this.add.text(294, 87, "SUPER", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#475569"
    });

    // Active Nunchaku Weapon Buff Box stacked below top-left panel
    this.buffContainer = this.add.container(14, 114).setVisible(false);
    this.buffBg = this.add
      .rectangle(0, 0, 212, 44, 0x0b1120, 0.86)
      .setOrigin(0, 0)
      .setStrokeStyle(1.5, 0xfbbf24, 0.95);
    const buffIcon = this.add.sprite(20, 22, "items-props", 0).setScale(0.45);

    this.buffTitle = this.add.text(38, 8, "雙節棍 ATK +50%", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "12px",
      fontStyle: "bold",
      color: "#fde047"
    });
    this.buffTimeText = this.add
      .text(202, 8, "30.0s", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#fef08a"
      })
      .setOrigin(1, 0);
    this.buffBarBg = this.add.rectangle(38, 30, 164, 6, 0x1e293b).setOrigin(0, 0);
    this.buffBar = this.add.rectangle(38, 30, 164, 6, 0xfbbf24).setOrigin(0, 0);
    this.buffContainer.add([
      this.buffBg,
      buffIcon,
      this.buffTitle,
      this.buffTimeText,
      this.buffBarBg,
      this.buffBar
    ]);
  }

  createTopCenterPill() {
    this.stagePillContainer = this.add.container(507, 33);
    const pillBg = this.add
      .rectangle(0, 0, 232, 42, 0x0b1120, 0.84)
      .setStrokeStyle(1.4, 0x334155, 0.95);

    this.stageTimerText = this.add
      .text(-104, -9, "STAGE 1/5 • 00:00", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#e2e8f0"
      })
      .setOrigin(0, 0.5);

    this.livesText = this.add
      .text(104, -9, "♥ ×3", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#fb7185"
      })
      .setOrigin(1, 0.5);

    this.diffSubText = this.add
      .text(0, 10, "標準突圍 • 霓虹夜市", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "11px",
        color: "#67e8f9"
      })
      .setOrigin(0.5, 0.5);

    this.stagePillContainer.add([pillBg, this.stageTimerText, this.livesText, this.diffSubText]);
  }

  createTopUtilityButtons() {
    const makeUtilBtn = (cx, label, onClick) => {
      const bg = this.add
        .rectangle(cx, 28, 34, 32, 0x0b1120, 0.86)
        .setStrokeStyle(1.4, 0x475569, 0.95)
        .setInteractive({ useHandCursor: true });
      const text = this.add
        .text(cx, 28, label, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "15px",
          color: "#f8fafc"
        })
        .setOrigin(0.5);

      bg.on("pointerdown", () => {
        this.audio?.unlock?.();
        onClick();
      });
      return { bg, text };
    };

    this.muteUtilBtn = makeUtilBtn(649, "🔊", () => {
      this.game.events.emit("game:toggleMute");
    });
    this.touchUtilBtn = makeUtilBtn(689, "🕹️", () => {
      this.game.events.emit("game:toggleTouch");
    });
    this.pauseUtilBtn = makeUtilBtn(729, "⏸", () => {
      this.game.events.emit("game:togglePause");
    });
  }

  createScoreAndComboHud() {
    this.scoreText = this.add
      .text(GAME_WIDTH - 18, 16, "SCORE 000000", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "16px",
        fontStyle: "bold",
        color: "#f8fafc",
        stroke: "#0f172a",
        strokeThickness: 4
      })
      .setOrigin(1, 0);

    this.waveText = this.add
      .text(GAME_WIDTH - 18, 38, "ZONE 1/10  剩餘 0", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "13px",
        color: "#cbd5e1",
        stroke: "#0f172a",
        strokeThickness: 3
      })
      .setOrigin(1, 0);

    this.comboText = this.add
      .text(GAME_WIDTH - 18, 66, "", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "26px",
        fontStyle: "bold",
        color: "#facc15",
        stroke: "#0f172a",
        strokeThickness: 5
      })
      .setOrigin(1, 0);

    this.comboBarBg = this.add
      .rectangle(GAME_WIDTH - 148, 100, 130, 4, 0x1e293b)
      .setOrigin(0, 0)
      .setVisible(false);
    this.comboBar = this.add
      .rectangle(GAME_WIDTH - 148, 100, 130, 4, 0xfacc15)
      .setOrigin(0, 0)
      .setVisible(false);
  }

  createBossBar() {
    this.bossContainer = this.add.container(GAME_WIDTH / 2, 504).setVisible(false);
    const bossBg = this.add
      .rectangle(0, 0, 460, 18, 0x0b1120, 0.88)
      .setStrokeStyle(1.5, 0xef4444, 0.9);
    this.bossHpBar = this.add.rectangle(-226, 0, 452, 12, 0xe11d48).setOrigin(0, 0.5);
    this.bossTicksContainer = this.add.container(0, 0);
    this.bossNameText = this.add
      .text(-228, -17, "夜王・赤虎", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "14px",
        fontStyle: "bold",
        color: "#fda4af",
        stroke: "#0f172a",
        strokeThickness: 4
      })
      .setOrigin(0, 0.5);
    this.bossStarsText = this.add
      .text(228, -17, "★☆☆☆☆", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "13px",
        color: "#fbbf24",
        stroke: "#0f172a",
        strokeThickness: 3
      })
      .setOrigin(1, 0.5);

    this.bossContainer.add([
      bossBg,
      this.bossHpBar,
      this.bossTicksContainer,
      this.bossNameText,
      this.bossStarsText
    ]);
  }

  syncBossPhaseTicks(thresholds) {
    const list = Array.isArray(thresholds) && thresholds.length ? thresholds : [0.5];
    const key = list.join(",");
    if (key === this.bossThresholdsKey) return;

    this.bossThresholdsKey = key;
    this.bossTicksContainer.removeAll(true);
    for (const ratio of list) {
      const clamped = Math.max(0.05, Math.min(0.95, Number(ratio) || 0.5));
      const tickX = -226 + 452 * clamped;
      const tick = this.add.rectangle(tickX, 0, 2, 18, 0xfef08a, 0.92);
      this.bossTicksContainer.add(tick);
    }
  }

  createBannersAndToasts() {
    this.bannerText = this.add
      .text(GAME_WIDTH / 2, 165, "", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "30px",
        fontStyle: "bold",
        color: "#fef3c7",
        stroke: "#0f172a",
        strokeThickness: 6,
        align: "center"
      })
      .setOrigin(0.5);

    this.goContainer = this.add
      .container(GAME_WIDTH - 92, Math.round(GAME_HEIGHT * 0.44))
      .setVisible(false)
      .setDepth(850);
    const goBg = this.add
      .rectangle(0, 0, 126, 46, 0x082f49, 0.85)
      .setStrokeStyle(2, 0x22d3ee, 0.95);
    const goLabel = this.add
      .text(0, 0, "GO! →", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "26px",
        fontStyle: "bold",
        color: "#fde047",
        stroke: "#0c4a6e",
        strokeThickness: 5
      })
      .setOrigin(0.5);
    this.goContainer.add([goBg, goLabel]);

    // Gamepad hot-plug toast
    this.toastContainer = this.add
      .container(GAME_WIDTH / 2, 74)
      .setVisible(false)
      .setDepth(900);
    this.toastBg = this.add
      .rectangle(0, 0, 280, 30, 0x0f172a, 0.92)
      .setStrokeStyle(1.4, 0x22c55e, 0.95);
    this.toastText = this.add
      .text(0, 0, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#86efac"
      })
      .setOrigin(0.5);
    this.toastContainer.add([this.toastBg, this.toastText]);
  }

  createOverlayButton(parentContainer, x, y, width, height, label, accentColor, onClick) {
    const bg = this.add
      .rectangle(x, y, width, height, 0x162238, 0.95)
      .setStrokeStyle(1.8, accentColor, 0.9)
      .setInteractive({ useHandCursor: true });
    const text = this.add
      .text(x, y, label, {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "16px",
        fontStyle: "bold",
        color: "#f8fafc"
      })
      .setOrigin(0.5);

    const btnObj = { bg, text, accentColor, onClick };

    bg.on("pointerover", () => {
      const idx = this.overlayButtons.indexOf(btnObj);
      if (idx >= 0) {
        this.overlayButtonIndex = idx;
        this.refreshOverlayButtonFocus();
      }
    });
    bg.on("pointerdown", () => {
      this.audio?.unlock?.();
      onClick();
    });

    parentContainer.add([bg, text]);
    return btnObj;
  }

  createPauseOverlay() {
    this.pauseContainer = this.add
      .container(GAME_WIDTH / 2, GAME_HEIGHT / 2)
      .setVisible(false)
      .setDepth(940);

    const backdrop = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.72);
    const panel = this.add
      .rectangle(0, 0, 390, 290, 0x0b1120, 0.95)
      .setStrokeStyle(2.2, 0x22d3ee, 0.95);

    const title = this.add
      .text(0, -104, "遊戲暫停 // PAUSED", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "24px",
        fontStyle: "bold",
        color: "#fef08a"
      })
      .setOrigin(0.5);

    this.pauseSubText = this.add
      .text(0, -70, "", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "13px",
        color: "#94a3b8"
      })
      .setOrigin(0.5);

    this.pauseContainer.add([backdrop, panel, title, this.pauseSubText]);

    this.pauseButtons = [
      this.createOverlayButton(this.pauseContainer, 0, -18, 256, 42, "繼續遊戲", 0x22d3ee, () => {
        this.game.events.emit("game:resume");
      }),
      this.createOverlayButton(this.pauseContainer, 0, 36, 256, 42, "重新開始本關", 0xfbbf24, () => {
        this.game.events.emit("game:retryStage");
      }),
      this.createOverlayButton(this.pauseContainer, 0, 90, 256, 42, "返回主選單", 0xf43f5e, () => {
        this.game.events.emit("game:returnTitle");
      })
    ];
  }

  createGameOverOverlay() {
    this.gameOverContainer = this.add
      .container(GAME_WIDTH / 2, GAME_HEIGHT / 2)
      .setVisible(false)
      .setDepth(945);

    const backdrop = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.78);
    const panel = this.add
      .rectangle(0, 0, 420, 270, 0x0b1120, 0.95)
      .setStrokeStyle(2.4, 0xf43f5e, 0.95);

    const title = this.add
      .text(0, -90, "挑戰失敗 // GAME OVER", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "25px",
        fontStyle: "bold",
        color: "#fb7185"
      })
      .setOrigin(0.5);

    this.gameOverInfoText = this.add
      .text(0, -44, "", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "14px",
        color: "#cbd5e1",
        align: "center"
      })
      .setOrigin(0.5);

    this.gameOverContainer.add([backdrop, panel, title, this.gameOverInfoText]);

    this.gameOverButtons = [
      this.createOverlayButton(this.gameOverContainer, 0, 20, 256, 44, "重試本關", 0x22d3ee, () => {
        this.game.events.emit("game:retryStage");
      }),
      this.createOverlayButton(this.gameOverContainer, 0, 76, 256, 44, "返回主選單", 0xf43f5e, () => {
        this.game.events.emit("game:returnTitle");
      })
    ];
  }

  createClearOverlay() {
    this.clearContainer = this.add
      .container(GAME_WIDTH / 2, GAME_HEIGHT / 2)
      .setVisible(false)
      .setDepth(950);

    const clearBackdrop = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.74);
    const clearPanel = this.add
      .rectangle(0, 0, 580, 396, 0x0b1120, 0.95)
      .setStrokeStyle(2.5, 0x22d3ee, 0.95);
    const clearTopAccent = this.add.rectangle(0, -198, 580, 4, 0xfacc15, 0.95);

    this.clearTitle = this.add
      .text(0, -162, "STAGE CLEAR!", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "24px",
        fontStyle: "bold",
        color: "#fef08a",
        stroke: "#451a03",
        strokeThickness: 5
      })
      .setOrigin(0.5);

    this.clearStatsText = this.add
      .text(-248, -116, "", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "15px",
        lineSpacing: 11,
        color: "#e2e8f0"
      })
      .setOrigin(0, 0);

    this.clearRankBox = this.add
      .rectangle(160, -24, 152, 148, 0x0f172a, 0.9)
      .setStrokeStyle(2.5, 0xfacc15, 0.9);
    const rankCaption = this.add
      .text(160, -72, "CLEAR RANK", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#94a3b8"
      })
      .setOrigin(0.5);
    this.clearRankText = this.add
      .text(160, -16, "RANK S", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "32px",
        fontStyle: "bold",
        color: "#facc15",
        stroke: "#020617",
        strokeThickness: 6
      })
      .setOrigin(0.5);
    this.clearPointsText = this.add
      .text(160, 28, "100 / 100 PTS", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        color: "#cbd5e1"
      })
      .setOrigin(0.5);

    this.clearContainer.add([
      clearBackdrop,
      clearPanel,
      clearTopAccent,
      this.clearTitle,
      this.clearStatsText,
      this.clearRankBox,
      rankCaption,
      this.clearRankText,
      this.clearPointsText
    ]);

    this.clearPrimaryAction = () => this.game.events.emit("game:nextStage");
    this.clearButtons = [
      this.createOverlayButton(this.clearContainer, -110, 142, 232, 44, "前進下一關 →", 0x22d3ee, () => {
        this.clearPrimaryAction();
      }),
      this.createOverlayButton(this.clearContainer, 134, 142, 184, 44, "重玩本關", 0xfbbf24, () => {
        this.game.events.emit("game:retryStage");
      })
    ];
  }

  setOverlayFocus(overlayKey, buttons) {
    this.activeOverlay = overlayKey;
    this.overlayButtons = buttons || [];
    this.overlayButtonIndex = 0;
    this.overlayInputGuardUntil = this.time.now + 220;
    this.refreshOverlayButtonFocus();
  }

  clearOverlayFocus() {
    this.activeOverlay = null;
    this.overlayButtons = [];
    this.overlayButtonIndex = 0;
  }

  refreshOverlayButtonFocus() {
    this.overlayButtons.forEach((btn, idx) => {
      const focused = idx === this.overlayButtonIndex;
      btn.bg.setFillStyle(focused ? 0x0e7490 : 0x162238, focused ? 0.98 : 0.9);
      btn.bg.setStrokeStyle(focused ? 2.6 : 1.5, focused ? 0xfef08a : btn.accentColor, 0.98);
      btn.text.setColor(focused ? "#fef08a" : "#e2e8f0");
    });
  }

  handleState(data) {
    this.maxHp = Math.max(1, data.maxHp || 100);
    this.targetHp = data.hp;
    const hpRatio = Math.max(0, Math.min(1, data.hp / this.maxHp));
    this.hpBar.width = 278 * hpRatio;
    this.hpBar.fillColor = hpRatio > 0.5 ? 0x22c55e : hpRatio > 0.25 ? 0xf59e0b : 0xef4444;
    this.hpText.setText(`${data.hp} / ${this.maxHp}`);

    if (this.portrait) {
      if (data.hp <= 0) this.portrait.setTint(0x64748b);
      else if (hpRatio <= 0.25) this.portrait.setTint(0xfca5a5);
      else this.portrait.clearTint();
    }

    const guardRatio = Math.max(0, Math.min(1, data.guard / Math.max(1, data.maxGuard || 100)));
    this.guardBar.width = 120 * guardRatio;
    this.guardBar.fillColor = data.guardBroken ? 0xef4444 : 0x38bdf8;

    this.currentMeter = data.meter;
    this.nunchakuState = data.nunchaku || null;

    const bar1Fill = Math.min(1, data.meter / 100);
    const bar2Fill = Math.max(0, Math.min(1, (data.meter - 100) / 100));
    this.meterBar1.width = 155 * bar1Fill;
    this.meterBar2.width = 155 * bar2Fill;
    this.meter1Tag.setColor(bar1Fill >= 1 ? "#22d3ee" : "#475569");
    this.meter1Tag.setText(bar1Fill >= 1 ? "EX [U]" : "EX");
    this.meter2Tag.setColor(bar2Fill >= 1 ? "#facc15" : "#475569");
    this.meter2Tag.setText(bar2Fill >= 1 ? "MAX [I]" : "SUPER");

    if (this.nunchakuState && this.nunchakuState.remainingMs > 0) {
      this.buffContainer.setVisible(true);
      const secs = (this.nunchakuState.remainingMs / 1000).toFixed(1);
      const ratio = Math.max(
        0,
        Math.min(1, this.nunchakuState.remainingMs / this.nunchakuState.durationMs)
      );
      const isWarn = this.nunchakuState.remainingMs <= 5000;
      this.buffTimeText.setText(`${secs}s`);
      this.buffTimeText.setColor(isWarn ? "#fca5a5" : "#fef08a");
      this.buffTitle.setColor(isWarn ? "#f87171" : "#fde047");
      this.buffBar.width = 164 * ratio;
      this.buffBar.fillColor = isWarn ? 0xef4444 : 0xfbbf24;
      this.buffBg.setStrokeStyle(1.5, isWarn ? 0xef4444 : 0xfbbf24, 0.95);
    } else {
      this.buffContainer.setVisible(false);
    }

    if (data.stage) {
      this.stageTimerText.setText(
        `STAGE ${data.stage.id}/${data.stage.total} • ${formatClock(data.elapsedMs)}`
      );
      this.diffSubText.setText(`${data.stage.difficultyLabel} • ${data.stage.name}`);
    }
    if (typeof data.lives === "number") {
      this.livesText.setText(`♥ ×${data.lives}`);
      this.livesText.setColor(data.lives <= 1 ? "#ef4444" : "#fb7185");
    }

    const muted = Boolean(data.audioMuted);
    this.muteUtilBtn.text.setText(muted ? "🔇" : "🔊");
    this.muteUtilBtn.bg.setStrokeStyle(1.4, muted ? 0xef4444 : 0x22d3ee, 0.95);

    const touchOn = Boolean(data.touchEnabled);
    this.touchUtilBtn.bg.setStrokeStyle(1.4, touchOn ? 0x22c55e : 0x475569, 0.95);
    this.touchUtilBtn.bg.setFillStyle(touchOn ? 0x064e3b : 0x0b1120, 0.88);

    this.scoreText.setText(`SCORE ${String(data.score).padStart(6, "0")}`);
    if (data.zone) {
      if (data.boss || data.zone.isBossZone) {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  BOSS`);
      } else if (data.zone.state === "ADVANCING") {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  前進 →`);
      } else {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  剩餘 ${data.zone.remaining}`);
      }
    }

    if (data.boss) {
      this.bossContainer.setVisible(true);
      this.bossHpBar.width = Math.max(0, 452 * (data.boss.hp / Math.max(1, data.boss.maxHp)));
      const phaseNum = Number(data.boss.phase) || (data.boss.enraged ? 2 : 1);
      const phaseTag = phaseNum >= 2 ? ` [P${phaseNum}]` : "";
      this.bossNameText.setText(`${data.boss.name}${phaseTag}`);
      this.bossStarsText.setText(data.boss.tierStars || "");
      this.bossHpBar.fillColor = phaseNum >= 3 ? 0xf97316 : phaseNum === 2 ? 0xf43f5e : 0xe11d48;
      this.syncBossPhaseTicks(data.boss.phaseThresholds);
    } else {
      this.bossContainer.setVisible(false);
    }
  }

  handleCombo(data) {
    if (data.count <= 0) {
      this.comboText.setText("");
      this.comboBarBg.setVisible(false);
      this.comboBar.setVisible(false);
      return;
    }

    this.comboText.setText(`${data.count} HITS [${data.rank}]`);
    this.comboText.setColor(data.color);
    this.comboText.setScale(1.18);
    this.tweens.add({
      targets: this.comboText,
      scale: 1,
      duration: 110,
      ease: "Back.easeOut"
    });

    this.comboBarBg.setVisible(true);
    this.comboBar.setVisible(true);
    this.comboBar.width = 130 * data.ratio;
  }

  handleBanner(data) {
    if (this.bannerTimer) {
      this.bannerTimer.remove(false);
      this.bannerTimer = null;
    }
    this.bannerText.setText(data.text || "");
    if (data.durationMs && data.durationMs > 0) {
      this.bannerTimer = this.time.delayedCall(data.durationMs, () => {
        this.bannerText.setText("");
      });
    }
  }

  handleGo(data) {
    this.goContainer.setVisible(Boolean(data?.visible));
  }

  handleGamepadToast(data) {
    if (!this.toastContainer) return;
    if (this.toastTimer) {
      this.toastTimer.remove(false);
      this.toastTimer = null;
    }

    const connected = Boolean(data?.connected);
    const shortName = data?.name ? ` ${String(data.name).slice(0, 18)}` : "";
    this.toastText.setText(connected ? `🎮 已連線:${shortName}` : "🎮 手把已中斷");
    this.toastText.setColor(connected ? "#86efac" : "#fca5a5");
    this.toastBg.setStrokeStyle(1.4, connected ? 0x22c55e : 0xef4444, 0.95);

    this.toastContainer.setVisible(true).setAlpha(0).setY(62);
    this.tweens.killTweensOf(this.toastContainer);
    this.tweens.add({
      targets: this.toastContainer,
      alpha: 1,
      y: 74,
      duration: 180,
      ease: "Quad.easeOut"
    });

    this.toastTimer = this.time.delayedCall(2400, () => {
      if (!this.toastContainer) return;
      this.tweens.add({
        targets: this.toastContainer,
        alpha: 0,
        duration: 240,
        onComplete: () => {
          this.toastContainer?.setVisible(false);
        }
      });
    });
  }

  handlePause(data) {
    const paused = Boolean(data?.paused);
    this.pauseContainer.setVisible(paused);
    if (paused) {
      this.pauseSubText.setText(
        `STAGE ${data.stageId || 1}/5 • ${data.stageName || ""} (${data.difficultyLabel || ""})`
      );
      this.setOverlayFocus("pause", this.pauseButtons);
    } else if (this.activeOverlay === "pause") {
      this.clearOverlayFocus();
    }
  }

  handleGameOver(data) {
    this.goContainer.setVisible(false);
    this.bossContainer.setVisible(false);
    this.pauseContainer.setVisible(false);

    this.gameOverInfoText.setText(
      `STAGE ${data?.stageId || 1} // ${data?.stageName || ""}\nFINAL SCORE  ${String(data?.score ?? 0).padStart(6, "0")}`
    );
    this.gameOverContainer.setVisible(true);
    this.setOverlayFocus("gameover", this.gameOverButtons);
  }

  handleClear(data) {
    this.goContainer.setVisible(false);
    this.bossContainer.setVisible(false);
    this.pauseContainer.setVisible(false);

    const hasNext = Boolean(data?.hasNextStage);
    const stageName = data?.stageName || "";
    this.clearTitle.setText(
      hasNext ? `STAGE CLEAR! ${stageName}` : `全五關制霸！${stageName}`
    );

    const clearClock = formatClock(data?.clearTimeMs);
    const parClock = formatClock(data?.parTimeMs);

    this.clearStatsText.setText([
      `SCORE       ${String(data.score ?? 0).padStart(6, "0")}`,
      `CLEAR TIME  ${clearClock} / 目標 ${parClock}`,
      `MAX COMBO   ${data.maxCombo ?? 0} HITS`,
      `JUST GUARD  ${data.justGuardCount ?? 0} TIMES`,
      `REMAIN HP   ${data.remainingHp ?? 0} / ${data.maxHp ?? 100}`,
      `REMAIN LIFE ♥ ×${data.livesRemaining ?? 0}`
    ]);

    const colorHex = data.color || "#facc15";
    const colorInt = Phaser.Display.Color.HexStringToColor(colorHex).color;
    this.clearRankBox.setStrokeStyle(2.5, colorInt, 0.95);
    this.clearRankText.setText(`RANK ${data.grade || "D"}`);
    this.clearRankText.setColor(colorHex);
    this.clearPointsText.setText(`${data.totalPoints ?? 0} / 100 PTS`);

    if (hasNext) {
      this.clearButtons[0].text.setText("前進下一關 →");
      this.clearPrimaryAction = () => this.game.events.emit("game:nextStage");
    } else {
      this.clearButtons[0].text.setText("全五關制霸！返回主選單");
      this.clearPrimaryAction = () => this.game.events.emit("game:returnTitle");
    }

    this.clearContainer.setVisible(true);
    this.setOverlayFocus("clear", this.clearButtons);

    this.clearRankText.setScale(2.4);
    this.clearRankText.setAlpha(0);
    this.tweens.killTweensOf(this.clearRankText);
    this.tweens.add({
      targets: this.clearRankText,
      scale: 1,
      alpha: 1,
      duration: 360,
      ease: "Back.easeOut"
    });
  }

  handleReset() {
    if (this.bannerTimer) {
      this.bannerTimer.remove(false);
      this.bannerTimer = null;
    }
    this.clearContainer.setVisible(false);
    this.pauseContainer.setVisible(false);
    this.gameOverContainer.setVisible(false);
    this.clearOverlayFocus();
    this.goContainer.setVisible(false);
    this.bossContainer.setVisible(false);
    this.bannerText.setText("");
    this.comboText.setText("");
    this.comboBarBg.setVisible(false);
    this.comboBar.setVisible(false);
    this.buffContainer.setVisible(false);
    this.maxHp = 100;
    this.drainHp = 100;
    this.targetHp = 100;
    this.currentMeter = 0;
    this.nunchakuState = null;
  }

  update(time, delta) {
    if (this.drainHp > this.targetHp) {
      this.drainHp = Math.max(this.targetHp, this.drainHp - (delta / 1000) * 38);
    } else {
      this.drainHp = this.targetHp;
    }
    this.hpDrainBar.width = 278 * Math.max(0, Math.min(1, this.drainHp / Math.max(1, this.maxHp)));

    // Pulse BAR 1 [U] cyan when >= 100 and BAR 2 [I] gold when == 200
    if (this.currentMeter >= 100) {
      const pulse1 = 0.65 + 0.35 * Math.sin(time * 0.01);
      this.meterBar1.setAlpha(pulse1);
      this.meterBar1.fillColor = 0x22d3ee;
      this.meter1Tag.setAlpha(pulse1);
    } else {
      this.meterBar1.setAlpha(1);
      this.meterBar1.fillColor = 0x06b6d4;
      this.meter1Tag.setAlpha(1);
    }

    if (this.currentMeter >= 200) {
      const pulse2 = 0.65 + 0.35 * Math.sin(time * 0.012);
      this.meterBar2.setAlpha(pulse2);
      this.meterBar2.fillColor = 0xfacc15;
      this.meter2Tag.setAlpha(pulse2);
    } else {
      this.meterBar2.setAlpha(1);
      this.meterBar2.fillColor = 0xf59e0b;
      this.meter2Tag.setAlpha(1);
    }

    // Flash Nunchaku buff box red during final 5s
    if (
      this.nunchakuState &&
      this.nunchakuState.remainingMs > 0 &&
      this.nunchakuState.remainingMs <= 5000
    ) {
      this.buffContainer.setAlpha(Math.floor(time / 160) % 2 === 0 ? 0.55 : 1);
    } else {
      this.buffContainer.setAlpha(1);
    }

    // Blinking neon GO! -> indicator when advancing between zones
    if (this.goContainer.visible) {
      this.goContainer.x = GAME_WIDTH - 92 + Math.sin(time * 0.01) * 7;
      this.goContainer.setAlpha(Math.floor(time / 220) % 2 === 0 ? 1 : 0.32);
    }

    // Keyboard & Gamepad navigation inside active overlays
    if (
      this.activeOverlay &&
      this.overlayButtons.length > 0 &&
      this.inputManager &&
      time >= this.overlayInputGuardUntil
    ) {
      const input = this.inputManager.update(time);
      const count = this.overlayButtons.length;

      if (input.justPressed.up || input.justPressed.left) {
        this.overlayButtonIndex = (this.overlayButtonIndex - 1 + count) % count;
        this.refreshOverlayButtonFocus();
      } else if (input.justPressed.down || input.justPressed.right) {
        this.overlayButtonIndex = (this.overlayButtonIndex + 1) % count;
        this.refreshOverlayButtonFocus();
      } else if (input.justPressed.confirm) {
        const activeBtn = this.overlayButtons[this.overlayButtonIndex];
        this.overlayInputGuardUntil = time + 250;
        activeBtn?.onClick?.();
      } else if (
        input.justPressed.restart &&
        (this.activeOverlay === "gameover" || this.activeOverlay === "clear")
      ) {
        this.overlayInputGuardUntil = time + 250;
        this.game.events.emit("game:retryStage");
      }
    }
  }
}

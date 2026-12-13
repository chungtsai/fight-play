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
 * Supports 1P classic HUD and non-overlapping 2P dual-fighter HUD.
 */
export class UIScene extends Phaser.Scene {
  constructor() {
    super("ui");
  }

  create() {
    this.audio = this.game.registry.get("audioSystem");
    this.inputManager = this.game.registry.get("inputManager");
    this.touchControls = this.game.registry.get("touchControls");

    this.isTwoPlayerHud = false;
    this.activeOverlay = null;
    this.overlayButtons = [];
    this.overlayButtonIndex = 0;
    this.overlayInputGuardUntil = 0;
    this.bossThresholdsKey = "";
    this.bannerTimer = null;
    this.toastTimer = null;

    this.p1Hud = this.createFighterHudPanel(10, 10, 0);
    this.p2Hud = this.createFighterHudPanel(642, 10, 1);
    this.p2Hud.container.setVisible(false);
    this.p2Hud.buffContainer.setVisible(false);

    this.createTopCenterPill();
    this.createTopUtilityButtons();
    this.createScoreAndComboHud();
    this.createBossBar();
    this.createBannersAndToasts();
    this.createBossIntroOverlay();
    this.createPauseOverlay();
    this.createGameOverOverlay();
    this.createClearOverlay();

    this.applyHudLayout(false);

    this.onState = (data) => this.handleState(data);
    this.onCombo = (data) => this.handleCombo(data);
    this.onBanner = (data) => this.handleBanner(data);
    this.onGo = (data) => this.handleGo(data);
    this.onClear = (data) => this.handleClear(data);
    this.onPause = (data) => this.handlePause(data);
    this.onGameOver = (data) => this.handleGameOver(data);
    this.onGamepad = (data) => this.handleGamepadToast(data);
    this.onReset = () => this.handleReset();
    this.onBossIntro = (data) => this.handleBossIntro(data);
    this.onAlert = (data) => this.handleAlert(data);
    this.game.events.on("hud:bossIntro", this.onBossIntro);
    this.game.events.on("hud:alert", this.onAlert);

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
      this.game.events.off("hud:bossIntro", this.onBossIntro);
      this.game.events.off("hud:alert", this.onAlert);
    });
  }

  createFighterHudPanel(panelX, panelY, playerIndex) {
    const panelW = 308;
    const panelH = 94;
    const container = this.add.container(panelX, panelY);

    const bg = this.add
      .rectangle(0, 0, panelW, panelH, 0x0b1120, 0.85)
      .setOrigin(0, 0)
      .setStrokeStyle(1.5, 0x334155, 0.95);

    const defaultBorder = playerIndex === 0 ? 0x22d3ee : 0xf472b6;
    const portraitBox = this.add
      .rectangle(36, 47, 56, 56, 0x0f172a)
      .setStrokeStyle(2, defaultBorder, 0.9);
    const portrait = this.add.image(36, 47, "hero-portrait").setDisplaySize(52, 52);

    const nameText = this.add.text(72, 8, playerIndex === 0 ? "1P 雷恩" : "2P 凜", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "12px",
      fontStyle: "bold",
      color: playerIndex === 0 ? "#67e8f9" : "#f472b6"
    });

    const livesText = this.add
      .text(226, 8, "♥ ×3", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#fb7185"
      })
      .setOrigin(1, 0);

    const hpText = this.add
      .text(298, 8, "100/100", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "11px",
        color: "#e2e8f0"
      })
      .setOrigin(1, 0);

    const hpBarWidth = 226;
    const hpBg = this.add.rectangle(72, 26, hpBarWidth, 12, 0x1e293b).setOrigin(0, 0);
    const hpDrainBar = this.add.rectangle(72, 26, hpBarWidth, 12, 0xffffff, 0.85).setOrigin(0, 0);
    const hpBar = this.add.rectangle(72, 26, hpBarWidth, 12, 0x22c55e).setOrigin(0, 0);

    const guardLabel = this.add.text(72, 43, "GUARD", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#93c5fd"
    });
    const guardBarWidth = 70;
    const guardBg = this.add.rectangle(112, 45, guardBarWidth, 7, 0x1e293b).setOrigin(0, 0);
    const guardBar = this.add.rectangle(112, 45, guardBarWidth, 7, 0x38bdf8).setOrigin(0, 0);

    const staminaLabel = this.add.text(188, 43, "STA", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#86efac"
    });
    const staminaBarWidth = 84;
    const staminaBg = this.add.rectangle(214, 45, staminaBarWidth, 7, 0x1e293b).setOrigin(0, 0);
    const staminaBar = this.add.rectangle(214, 45, staminaBarWidth, 7, 0x4ade80).setOrigin(0, 0);

    const roleText = this.add
      .text(36, 84, playerIndex === 0 ? "PLAYER 1" : "CPU", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "8px",
        fontStyle: "bold",
        color: "#94a3b8"
      })
      .setOrigin(0.5, 0.5);

    const chipsText = this.add
      .text(4, panelH + 3, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#fde68a",
        stroke: "#0b1120",
        strokeThickness: 4
      })
      .setOrigin(0, 0);

    const meterBarWidth = 136;
    const bar1Label = this.add.text(72, 58, "BAR1", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#67e8f9"
    });
    const meterBg1 = this.add.rectangle(108, 60, meterBarWidth, 8, 0x1e293b).setOrigin(0, 0);
    const meterBar1 = this.add.rectangle(108, 60, 0, 8, 0x06b6d4).setOrigin(0, 0);
    const meter1Tag = this.add.text(250, 58, "EX", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#475569"
    });

    const bar2Label = this.add.text(72, 73, "BAR2", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#fcd34d"
    });
    const meterBg2 = this.add.rectangle(108, 75, meterBarWidth, 8, 0x1e293b).setOrigin(0, 0);
    const meterBar2 = this.add.rectangle(108, 75, 0, 8, 0xf59e0b).setOrigin(0, 0);
    const meter2Tag = this.add.text(250, 73, "SUPER", {
      fontFamily: "'DM Mono', sans-serif",
      fontSize: "10px",
      color: "#475569"
    });

    container.add([
      bg,
      portraitBox,
      portrait,
      nameText,
      livesText,
      hpText,
      hpBg,
      hpDrainBar,
      hpBar,
      guardLabel,
      guardBg,
      guardBar,
      staminaLabel,
      staminaBg,
      staminaBar,
      roleText,
      chipsText,
      bar1Label,
      meterBg1,
      meterBar1,
      meter1Tag,
      bar2Label,
      meterBg2,
      meterBar2,
      meter2Tag
    ]);

    const buffX = playerIndex === 0 ? panelX : panelX + panelW - 212;
    const buffContainer = this.add.container(buffX, panelY + panelH + 6).setVisible(false);
    const buffBg = this.add
      .rectangle(0, 0, 212, 42, 0x0b1120, 0.86)
      .setOrigin(0, 0)
      .setStrokeStyle(1.5, 0xfbbf24, 0.95);
    const buffIcon = this.add.sprite(20, 21, "items-props", 0).setScale(0.42);
    const buffTitle = this.add.text(38, 7, "雙節棍 ATK +50%", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "11px",
      fontStyle: "bold",
      color: "#fde047"
    });
    const buffTimeText = this.add
      .text(202, 7, "30.0s", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#fef08a"
      })
      .setOrigin(1, 0);
    const buffBarBg = this.add.rectangle(38, 28, 164, 6, 0x1e293b).setOrigin(0, 0);
    const buffBar = this.add.rectangle(38, 28, 164, 6, 0xfbbf24).setOrigin(0, 0);
    buffContainer.add([buffBg, buffIcon, buffTitle, buffTimeText, buffBarBg, buffBar]);

    return {
      playerIndex,
      container,
      portraitBox,
      portrait,
      nameText,
      livesText,
      hpText,
      hpBar,
      hpDrainBar,
      hpBarWidth,
      guardBar,
      guardBarWidth,
      staminaBar,
      staminaBarWidth,
      staminaLabel,
      chipsText,
      buffBaseY: panelY + panelH + 6,
      staminaRatio: 1,
      exhausted: false,
      roleText,
      meterBar1,
      meterBar2,
      meterBarWidth,
      meter1Tag,
      meter2Tag,
      buffContainer,
      buffBg,
      buffTitle,
      buffTimeText,
      buffBar,
      maxHp: 100,
      targetHp: 100,
      drainHp: 100,
      currentMeter: 0,
      nunchakuState: null
    };
  }

  createTopCenterPill() {
    this.stagePillContainer = this.add.container(470, 31);
    this.stagePillBg = this.add
      .rectangle(0, 0, 270, 42, 0x0b1120, 0.85)
      .setStrokeStyle(1.4, 0x334155, 0.95);

    this.stageTimerText = this.add
      .text(0, -9, "STAGE 1/5 • 00:00", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#e2e8f0"
      })
      .setOrigin(0.5, 0.5);

    this.diffSubText = this.add
      .text(0, 10, "標準突圍 • 霓虹夜市", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "11px",
        color: "#67e8f9"
      })
      .setOrigin(0.5, 0.5);

    this.stagePillContainer.add([this.stagePillBg, this.stageTimerText, this.diffSubText]);
  }

  createTopUtilityButtons() {
    const makeUtilBtn = (cx, label, onClick) => {
      const bg = this.add
        .rectangle(cx, 28, 32, 30, 0x0b1120, 0.88)
        .setStrokeStyle(1.4, 0x475569, 0.95)
        .setInteractive({ useHandCursor: true });
      const text = this.add
        .text(cx, 28, label, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "14px",
          color: "#f8fafc"
        })
        .setOrigin(0.5);

      bg.on("pointerdown", () => {
        this.audio?.unlock?.();
        onClick();
      });
      return { bg, text };
    };

    this.muteUtilBtn = makeUtilBtn(638, "🔊", () => {
      this.game.events.emit("game:toggleMute");
    });
    this.touchUtilBtn = makeUtilBtn(676, "🕹️", () => {
      this.game.events.emit("game:toggleTouch");
    });
    this.pauseUtilBtn = makeUtilBtn(714, "⏸", () => {
      this.game.events.emit("game:togglePause");
    });
  }

  createScoreAndComboHud() {
    this.scoreText = this.add
      .text(GAME_WIDTH - 16, 14, "SCORE 000000", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "15px",
        fontStyle: "bold",
        color: "#f8fafc",
        stroke: "#0f172a",
        strokeThickness: 4
      })
      .setOrigin(1, 0);

    this.waveText = this.add
      .text(GAME_WIDTH - 16, 36, "ZONE 1/10  剩餘 0", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "12px",
        color: "#cbd5e1",
        stroke: "#0f172a",
        strokeThickness: 3
      })
      .setOrigin(1, 0);

    this.comboText = this.add
      .text(GAME_WIDTH - 16, 62, "", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "24px",
        fontStyle: "bold",
        color: "#facc15",
        stroke: "#0f172a",
        strokeThickness: 5
      })
      .setOrigin(1, 0);

    this.comboBarBg = this.add
      .rectangle(GAME_WIDTH - 146, 94, 130, 4, 0x1e293b)
      .setOrigin(0, 0)
      .setVisible(false);
    this.comboBar = this.add
      .rectangle(GAME_WIDTH - 146, 94, 130, 4, 0xfacc15)
      .setOrigin(0, 0)
      .setVisible(false);
  }

  applyHudLayout(is2P) {
    this.isTwoPlayerHud = Boolean(is2P);
    this.p2Hud.container.setVisible(this.isTwoPlayerHud);
    if (!this.isTwoPlayerHud) {
      this.p2Hud.buffContainer.setVisible(false);
    }

    if (this.isTwoPlayerHud) {
      this.stagePillContainer.setPosition(480, 26);
      this.stagePillBg.setSize(296, 36);
      this.stageTimerText.setPosition(0, -8);
      this.diffSubText.setPosition(0, 9);

      this.scoreText.setOrigin(0, 0).setPosition(334, 50).setFontSize("13px");
      this.waveText.setOrigin(0, 0).setPosition(334, 68).setFontSize("11px");

      const utilBtns = [this.muteUtilBtn, this.touchUtilBtn, this.pauseUtilBtn];
      const utilXs = [542, 579, 616];
      utilBtns.forEach((btn, idx) => {
        btn.bg.setPosition(utilXs[idx], 64);
        btn.text.setPosition(utilXs[idx], 64);
      });

      this.comboText.setOrigin(0.5, 0).setPosition(480, 92).setFontSize("22px");
      this.comboBarBg.setPosition(415, 120);
      this.comboBar.setPosition(415, 120);
    } else {
      this.stagePillContainer.setPosition(470, 31);
      this.stagePillBg.setSize(270, 42);
      this.stageTimerText.setPosition(0, -9);
      this.diffSubText.setPosition(0, 10);

      this.scoreText.setOrigin(1, 0).setPosition(GAME_WIDTH - 16, 14).setFontSize("16px");
      this.waveText.setOrigin(1, 0).setPosition(GAME_WIDTH - 16, 36).setFontSize("13px");

      const utilBtns = [this.muteUtilBtn, this.touchUtilBtn, this.pauseUtilBtn];
      const utilXs = [644, 684, 724];
      utilBtns.forEach((btn, idx) => {
        btn.bg.setPosition(utilXs[idx], 28);
        btn.text.setPosition(utilXs[idx], 28);
      });

      this.comboText.setOrigin(1, 0).setPosition(GAME_WIDTH - 16, 62).setFontSize("26px");
      this.comboBarBg.setPosition(GAME_WIDTH - 146, 94);
      this.comboBar.setPosition(GAME_WIDTH - 146, 94);
    }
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

    this.toastContainer = this.add
      .container(GAME_WIDTH / 2, 74)
      .setVisible(false)
      .setDepth(900);
    this.toastBg = this.add
      .rectangle(0, 0, 320, 30, 0x0f172a, 0.92)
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

  createBossIntroOverlay() {
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;
    const c = this.add.container(0, 0).setDepth(950).setVisible(false);

    this.introVignette = this.add.rectangle(W / 2, H / 2, W, H, 0x450a0a, 0);
    this.introTopBar = this.add.container(0, -80);
    this.introBottomBar = this.add.container(0, H + 80);
    const topBg = this.add.rectangle(0, 0, W, 78, 0x020617, 0.94).setOrigin(0, 0);
    const bottomBg = this.add.rectangle(0, -78, W, 78, 0x020617, 0.94).setOrigin(0, 0);
    this.introTopStripe = this.textures.exists("hazard-stripe")
      ? this.add.tileSprite(0, 66, W, 12, "hazard-stripe").setOrigin(0, 0)
      : this.add.rectangle(0, 66, W, 12, 0xdc2626).setOrigin(0, 0);
    this.introBottomStripe = this.textures.exists("hazard-stripe")
      ? this.add.tileSprite(0, -78, W, 12, "hazard-stripe").setOrigin(0, 0)
      : this.add.rectangle(0, -78, W, 12, 0xdc2626).setOrigin(0, 0);
    this.introWarnText = this.add
      .text(W / 2, 32, "⚠ WARNING ⚠", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "38px",
        fontStyle: "bold",
        color: "#ef4444",
        stroke: "#000000",
        strokeThickness: 6
      })
      .setOrigin(0.5);
    this.introSubWarn = this.add
      .text(W / 2, -42, "A NEW CHALLENGER APPROACHES", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "14px",
        fontStyle: "bold",
        color: "#fca5a5"
      })
      .setOrigin(0.5);
    this.introTopBar.add([topBg, this.introTopStripe, this.introWarnText]);
    this.introBottomBar.add([bottomBg, this.introBottomStripe, this.introSubWarn]);

    // Slanted name band that slams in from the right
    this.introNameBand = this.add.container(W + 600, 300);
    this.introBandBg = this.add.rectangle(0, 0, 760, 86, 0x7f1d1d, 0.92).setStrokeStyle(3, 0xfca5a5, 0.95);
    this.introBandBg.setRotation(-0.06);
    this.introTitleText = this.add
      .text(-330, -30, "STAGE BOSS", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "15px",
        fontStyle: "bold",
        color: "#fecaca"
      })
      .setOrigin(0, 0.5)
      .setRotation(-0.06);
    this.introNameText = this.add
      .text(0, 6, "BOSS", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "42px",
        fontStyle: "bold",
        color: "#fef3c7",
        stroke: "#450a0a",
        strokeThickness: 8
      })
      .setOrigin(0.5)
      .setRotation(-0.06);
    this.introStarsText = this.add
      .text(330, 30, "", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "16px",
        color: "#fbbf24",
        stroke: "#000000",
        strokeThickness: 4
      })
      .setOrigin(1, 0.5)
      .setRotation(-0.06);
    this.introNameBand.add([this.introBandBg, this.introTitleText, this.introNameText, this.introStarsText]);

    c.add([this.introVignette, this.introTopBar, this.introBottomBar, this.introNameBand]);
    this.bossIntroContainer = c;
    this.bossIntroActive = false;

    this.alertText = this.add
      .text(W / 2, 128, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "26px",
        fontStyle: "bold",
        color: "#f87171",
        stroke: "#000000",
        strokeThickness: 6
      })
      .setOrigin(0.5)
      .setDepth(940)
      .setVisible(false);
    this.alertFlash = this.add
      .rectangle(W / 2, H / 2, W, H, 0xdc2626, 0)
      .setDepth(939)
      .setStrokeStyle(10, 0xdc2626, 0);
    this.alertUntil = 0;
  }

  handleBossIntro(data = {}) {
    const W = GAME_WIDTH;
    const H = GAME_HEIGHT;
    const minor = Boolean(data.minor);
    const dur = data.durationMs || 3000;
    const accent = minor ? 0xc2410c : 0x7f1d1d;
    const c = this.bossIntroContainer;
    this.tweens.killTweensOf([this.introTopBar, this.introBottomBar, this.introNameBand, this.introVignette, c]);

    c.setVisible(true).setAlpha(1);
    this.bossIntroActive = true;
    this.introWarnText.setText(minor ? "⚠ MID-BOSS ⚠" : data.isMech ? "⚠ DANGER // 巨型機甲接近 ⚠" : "⚠ WARNING ⚠");
    this.introWarnText.setFontSize(minor ? "30px" : data.isMech ? "30px" : "38px");
    this.introWarnText.setColor(minor ? "#fb923c" : "#ef4444");
    this.introSubWarn.setText(minor ? "ELITE ENEMY INCOMING" : "A DEADLY BOSS APPROACHES");
    this.introBandBg.setFillStyle(accent, 0.92);
    this.introBandBg.setStrokeStyle(3, minor ? 0xfdba74 : 0xfca5a5, 0.95);
    this.introTitleText.setText(data.title || "");
    this.introNameText.setText(data.name || "BOSS");
    this.introNameText.setFontSize(minor ? "34px" : "42px");
    this.introStarsText.setText(data.stars || "");

    this.introTopBar.y = -80;
    this.introBottomBar.y = H + 80;
    this.introNameBand.x = W + 600;
    this.introNameBand.y = minor ? 250 : 300;
    this.introVignette.setFillStyle(minor ? 0x431407 : 0x450a0a, 0);

    this.tweens.add({ targets: this.introTopBar, y: 0, duration: 260, ease: "Cubic.easeOut" });
    this.tweens.add({ targets: this.introBottomBar, y: H, duration: 260, ease: "Cubic.easeOut" });
    this.tweens.add({
      targets: this.introVignette,
      fillAlpha: minor ? 0.18 : 0.3,
      duration: 220,
      yoyo: true,
      repeat: minor ? 1 : 3,
      hold: 120
    });
    this.tweens.add({
      targets: this.introNameBand,
      x: W / 2,
      delay: minor ? 250 : 650,
      duration: 260,
      ease: "Back.easeOut",
      onComplete: () => {
        this.cameras.main.shake(180, 0.006);
      }
    });

    const outAt = Math.max(600, dur - 420);
    this.time.delayedCall(outAt, () => {
      this.tweens.add({ targets: this.introNameBand, x: -600, duration: 300, ease: "Cubic.easeIn" });
      this.tweens.add({ targets: this.introTopBar, y: -80, duration: 300, ease: "Cubic.easeIn" });
      this.tweens.add({
        targets: this.introBottomBar,
        y: H + 80,
        duration: 300,
        ease: "Cubic.easeIn",
        onComplete: () => {
          this.bossIntroActive = false;
          c.setVisible(false);
        }
      });
    });
  }

  handleAlert(data = {}) {
    const dur = data.durationMs || 1200;
    this.alertText.setText(data.text || "").setVisible(true).setColor(data.color || "#f87171");
    this.alertText.setScale(1.3);
    this.tweens.add({ targets: this.alertText, scale: 1, duration: 160, ease: "Back.easeOut" });
    this.alertUntil = this.time.now + dur;
    const isRed = !data.color;
    this.alertFlash.setStrokeStyle(10, isRed ? 0xdc2626 : 0x22d3ee, 0.8);
    this.alertFlash.setFillStyle(isRed ? 0xdc2626 : 0x22d3ee, 0.12);
    this.tweens.killTweensOf(this.alertFlash);
    this.alertFlash.setAlpha(1);
    this.tweens.add({ targets: this.alertFlash, alpha: 0, duration: Math.min(dur, 700), ease: "Quad.easeOut" });
  }

  createOverlayButton(parentContainer, x, y, width, height, label, accentColor, onClick) {
    const bg = this.add
      .rectangle(x, y, width, height, 0x162238, 0.95)
      .setStrokeStyle(1.8, accentColor, 0.9)
      .setInteractive({ useHandCursor: true });
    const text = this.add
      .text(x, y, label, {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "15px",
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
    this.pausePanel = this.add
      .rectangle(0, 0, 410, 336, 0x0b1120, 0.95)
      .setStrokeStyle(2.2, 0x22d3ee, 0.95);

    const title = this.add
      .text(0, -126, "遊戲暫停 // PAUSED", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "24px",
        fontStyle: "bold",
        color: "#fef08a"
      })
      .setOrigin(0.5);

    this.pauseSubText = this.add
      .text(0, -92, "", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "13px",
        color: "#94a3b8"
      })
      .setOrigin(0.5);

    this.pauseContainer.add([backdrop, this.pausePanel, title, this.pauseSubText]);

    this.pauseResumeBtn = this.createOverlayButton(
      this.pauseContainer,
      0,
      -42,
      276,
      40,
      "繼續遊戲",
      0x22d3ee,
      () => {
        this.game.events.emit("game:resume");
      }
    );
    this.pauseP2ToggleBtn = this.createOverlayButton(
      this.pauseContainer,
      0,
      10,
      276,
      40,
      "2P 控制: 電腦夥伴 ⇄ 玩家",
      0x4ade80,
      () => {
        this.game.events.emit("game:toggleP2Control");
      }
    );
    this.pauseRetryBtn = this.createOverlayButton(
      this.pauseContainer,
      0,
      62,
      276,
      40,
      "重新開始本關",
      0xfbbf24,
      () => {
        this.game.events.emit("game:retryStage");
      }
    );
    this.pauseTitleBtn = this.createOverlayButton(
      this.pauseContainer,
      0,
      114,
      276,
      40,
      "返回主選單",
      0xf43f5e,
      () => {
        this.game.events.emit("game:returnTitle");
      }
    );

    this.pauseButtons = [
      this.pauseResumeBtn,
      this.pauseP2ToggleBtn,
      this.pauseRetryBtn,
      this.pauseTitleBtn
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
      .rectangle(0, 0, 590, 404, 0x0b1120, 0.95)
      .setStrokeStyle(2.5, 0x22d3ee, 0.95);
    const clearTopAccent = this.add.rectangle(0, -202, 590, 4, 0xfacc15, 0.95);

    this.clearTitle = this.add
      .text(0, -166, "STAGE CLEAR!", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "24px",
        fontStyle: "bold",
        color: "#fef08a",
        stroke: "#451a03",
        strokeThickness: 5
      })
      .setOrigin(0.5);

    this.clearStatsText = this.add
      .text(-256, -120, "", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "14px",
        lineSpacing: 10,
        color: "#e2e8f0"
      })
      .setOrigin(0, 0);

    this.clearRankBox = this.add
      .rectangle(166, -24, 152, 148, 0x0f172a, 0.9)
      .setStrokeStyle(2.5, 0xfacc15, 0.9);
    const rankCaption = this.add
      .text(166, -72, "CLEAR RANK", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#94a3b8"
      })
      .setOrigin(0.5);
    this.clearRankText = this.add
      .text(166, -16, "RANK S", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "32px",
        fontStyle: "bold",
        color: "#facc15",
        stroke: "#020617",
        strokeThickness: 6
      })
      .setOrigin(0.5);
    this.clearPointsText = this.add
      .text(166, 28, "100 / 100 PTS", {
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
      this.createOverlayButton(this.clearContainer, -110, 146, 232, 44, "前進下一關 →", 0x22d3ee, () => {
        this.clearPrimaryAction();
      }),
      this.createOverlayButton(this.clearContainer, 134, 146, 184, 44, "重玩本關", 0xfbbf24, () => {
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

  _updateFighterPanel(panel, pData, is2P) {
    if (!panel || !pData) return;
    panel.maxHp = Math.max(1, pData.maxHp || 100);
    panel.targetHp = pData.hp;

    const hpRatio = Math.max(0, Math.min(1, pData.hp / panel.maxHp));
    panel.hpBar.width = panel.hpBarWidth * hpRatio;
    panel.hpBar.fillColor = hpRatio > 0.5 ? 0x22c55e : hpRatio > 0.25 ? 0xf59e0b : 0xef4444;
    panel.hpText.setText(`${pData.hp}/${panel.maxHp}`);

    if (pData.portraitKey && panel.portrait.texture.key !== pData.portraitKey) {
      panel.portrait.setTexture(pData.portraitKey);
      panel.portrait.setDisplaySize(52, 52);
    }

    const prefix = panel.playerIndex === 0 ? "1P" : pData.controlMode === "cpu" ? "CPU" : "2P";
    panel.nameText.setText(`${prefix} ${pData.charName || ""}`);
    panel.nameText.setColor(pData.accentHex || (panel.playerIndex === 0 ? "#67e8f9" : "#f472b6"));
    if (pData.accentColor) {
      panel.portraitBox.setStrokeStyle(2, pData.accentColor, 0.92);
    }

    if (pData.hp <= 0) panel.portrait.setTint(0x64748b);
    else if (hpRatio <= 0.25) panel.portrait.setTint(0xfca5a5);
    else panel.portrait.clearTint();

    if (typeof pData.lives === "number") {
      panel.livesText.setText(`♥ ×${pData.lives}`);
      panel.livesText.setColor(pData.lives <= 1 ? "#ef4444" : "#fb7185");
    }

    if (panel.playerIndex === 0) {
      panel.roleText.setText(is2P ? "PLAYER 1" : "SOLO");
      panel.roleText.setColor("#67e8f9");
    } else {
      const isCpu = pData.controlMode === "cpu";
      panel.roleText.setText(isCpu ? "CPU PARTNER" : "PLAYER 2");
      panel.roleText.setColor(isCpu ? "#4ade80" : "#f472b6");
    }

    const staRatio = Math.max(0, Math.min(1, (pData.stamina ?? 100) / Math.max(1, pData.maxStamina || 100)));
    const infinite = (pData.buffs?.staminaInfiniteMs || 0) > 0;
    panel.staminaRatio = staRatio;
    panel.exhausted = Boolean(pData.exhausted);
    panel.staminaInfinite = infinite;
    panel.staminaBar.width = panel.staminaBarWidth * staRatio;
    panel.staminaBar.fillColor = infinite
      ? 0x60a5fa
      : pData.exhausted
        ? 0xef4444
        : staRatio < 0.3
          ? 0xf97316
          : 0x4ade80;
    panel.staminaLabel.setText(pData.exhausted ? "喘!" : "STA");

    const chips = [];
    const b = pData.buffs || {};
    if (b.shieldHits > 0 && b.shieldMs > 0) chips.push(`🛡金鐘罩×${b.shieldHits} ${Math.ceil(b.shieldMs / 1000)}s`);
    if (b.staminaInfiniteMs > 0) chips.push(`⚡體力無限 ${Math.ceil(b.staminaInfiniteMs / 1000)}s`);
    if (b.speedBuffMs > 0) chips.push(`👟風火輪 ${Math.ceil(b.speedBuffMs / 1000)}s`);
    panel.chipsText.setText(chips.join("  "));
    const chipsOffset = chips.length ? 20 : 0;
    panel.buffContainer.y = panel.buffBaseY + chipsOffset;

    const guardRatio = Math.max(0, Math.min(1, pData.guard / Math.max(1, pData.maxGuard || 100)));
    panel.guardBar.width = panel.guardBarWidth * guardRatio;
    panel.guardBar.fillColor = pData.guardBroken ? 0xef4444 : 0x38bdf8;

    panel.currentMeter = pData.meter;
    panel.nunchakuState = pData.nunchaku || null;

    const bar1Fill = Math.min(1, pData.meter / 100);
    const bar2Fill = Math.max(0, Math.min(1, (pData.meter - 100) / 100));
    panel.meterBar1.width = panel.meterBarWidth * bar1Fill;
    panel.meterBar2.width = panel.meterBarWidth * bar2Fill;
    panel.meter1Tag.setColor(bar1Fill >= 1 ? "#22d3ee" : "#475569");
    panel.meter1Tag.setText(bar1Fill >= 1 ? "EX READY" : "EX");
    panel.meter2Tag.setColor(bar2Fill >= 1 ? "#facc15" : "#475569");
    panel.meter2Tag.setText(bar2Fill >= 1 ? "MAX!" : "SUPER");

    if (panel.nunchakuState && panel.nunchakuState.remainingMs > 0) {
      panel.buffContainer.setVisible(true);
      const secs = (panel.nunchakuState.remainingMs / 1000).toFixed(1);
      const ratio = Math.max(
        0,
        Math.min(1, panel.nunchakuState.remainingMs / panel.nunchakuState.durationMs)
      );
      const isWarn = panel.nunchakuState.remainingMs <= 5000;
      panel.buffTimeText.setText(`${secs}s`);
      panel.buffTimeText.setColor(isWarn ? "#fca5a5" : "#fef08a");
      panel.buffTitle.setColor(isWarn ? "#f87171" : "#fde047");
      panel.buffBar.width = 164 * ratio;
      panel.buffBar.fillColor = isWarn ? 0xef4444 : 0xfbbf24;
      panel.buffBg.setStrokeStyle(1.5, isWarn ? 0xef4444 : 0xfbbf24, 0.95);
    } else {
      panel.buffContainer.setVisible(false);
    }
  }

  handleState(data) {
    const hasP2 = Boolean(data?.p2);
    if (hasP2 !== this.isTwoPlayerHud) {
      this.applyHudLayout(hasP2);
    }

    const p1Payload = data.p1 || {
      charName: "雷恩",
      portraitKey: "hero-portrait",
      accentColor: 0x22d3ee,
      accentHex: "#67e8f9",
      controlMode: "human",
      lives: data.lives,
      hp: data.hp,
      maxHp: data.maxHp,
      guard: data.guard,
      maxGuard: data.maxGuard,
      guardBroken: data.guardBroken,
      meter: data.meter,
      nunchaku: data.nunchaku
    };
    this._updateFighterPanel(this.p1Hud, p1Payload, hasP2);

    if (hasP2) {
      this._updateFighterPanel(this.p2Hud, data.p2, true);
    }

    if (data.stage) {
      this.stageTimerText.setText(
        `STAGE ${data.stage.id}/${data.stage.total} • ${formatClock(data.elapsedMs)}`
      );
      this.diffSubText.setText(`${data.stage.difficultyLabel} • ${data.stage.name}`);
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
    const count = Number.isFinite(data?.count) ? data.count : connected ? 1 : 0;
    const shortName = data?.name ? ` ${String(data.name).slice(0, 14)}` : "";

    let msg = "🎮 手把已中斷";
    if (count >= 2) {
      msg = "🎮 雙搖桿已連線 (2/2)！1P & 2P 就緒";
    } else if (count === 1) {
      msg = `🎮 已連線 1 支手把:${shortName}`;
    }

    this.toastText.setText(msg);
    this.toastText.setColor(count > 0 ? "#86efac" : "#fca5a5");
    this.toastBg.setStrokeStyle(1.4, count > 0 ? 0x22c55e : 0xef4444, 0.95);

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

      const p2Mode = data.p2Mode || "off";
      const hasP2 = p2Mode !== "off";
      this.pauseP2ToggleBtn.bg.setVisible(hasP2);
      this.pauseP2ToggleBtn.text.setVisible(hasP2);

      if (hasP2) {
        this.pausePanel.setSize(410, 336);
        this.pauseResumeBtn.bg.setY(-42);
        this.pauseResumeBtn.text.setY(-42);
        this.pauseP2ToggleBtn.bg.setY(10);
        this.pauseP2ToggleBtn.text.setY(10);
        this.pauseP2ToggleBtn.text.setText(
          p2Mode === "cpu" ? "2P 控制: 電腦夥伴 ⇄ 切玩家" : "2P 控制: 玩家操作 ⇄ 切電腦"
        );
        this.pauseRetryBtn.bg.setY(62);
        this.pauseRetryBtn.text.setY(62);
        this.pauseTitleBtn.bg.setY(114);
        this.pauseTitleBtn.text.setY(114);
        this.setOverlayFocus("pause", [
          this.pauseResumeBtn,
          this.pauseP2ToggleBtn,
          this.pauseRetryBtn,
          this.pauseTitleBtn
        ]);
      } else {
        this.pausePanel.setSize(390, 290);
        this.pauseResumeBtn.bg.setY(-18);
        this.pauseResumeBtn.text.setY(-18);
        this.pauseRetryBtn.bg.setY(36);
        this.pauseRetryBtn.text.setY(36);
        this.pauseTitleBtn.bg.setY(90);
        this.pauseTitleBtn.text.setY(90);
        this.setOverlayFocus("pause", [
          this.pauseResumeBtn,
          this.pauseRetryBtn,
          this.pauseTitleBtn
        ]);
      }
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
    const fighterLine = data?.p2CharName
      ? `${data.p1CharName || "雷恩"} & ${data.p2CharName} (${data.p2Mode === "cpu" ? "CPU" : "2P"})`
      : `${data?.p1CharName || "赤拳・雷恩"}`;

    this.clearStatsText.setText([
      `FIGHTER     ${fighterLine}`,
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
    this.bossIntroActive = false;
    this.bossIntroContainer?.setVisible(false);
    this.alertText?.setVisible(false);
    this.bannerText.setText("");
    this.comboText.setText("");
    this.comboBarBg.setVisible(false);
    this.comboBar.setVisible(false);

    for (const panel of [this.p1Hud, this.p2Hud]) {
      panel.buffContainer.setVisible(false);
      panel.maxHp = 100;
      panel.drainHp = 100;
      panel.targetHp = 100;
      panel.currentMeter = 0;
      panel.nunchakuState = null;
    }
  }

  _animatePanelStep(panel, time, delta) {
    if (!panel || !panel.container.visible) return;
    if (panel.exhausted || (!panel.staminaInfinite && panel.staminaRatio < 0.3)) {
      panel.staminaBar.setAlpha(Math.floor(time / 140) % 2 === 0 ? 0.45 : 1);
    } else {
      panel.staminaBar.setAlpha(1);
    }
    if (panel.drainHp > panel.targetHp) {
      panel.drainHp = Math.max(panel.targetHp, panel.drainHp - (delta / 1000) * 38);
    } else {
      panel.drainHp = panel.targetHp;
    }
    panel.hpDrainBar.width =
      panel.hpBarWidth * Math.max(0, Math.min(1, panel.drainHp / Math.max(1, panel.maxHp)));

    if (panel.currentMeter >= 100) {
      const pulse1 = 0.65 + 0.35 * Math.sin(time * 0.01);
      panel.meterBar1.setAlpha(pulse1);
      panel.meterBar1.fillColor = 0x22d3ee;
      panel.meter1Tag.setAlpha(pulse1);
    } else {
      panel.meterBar1.setAlpha(1);
      panel.meterBar1.fillColor = 0x06b6d4;
      panel.meter1Tag.setAlpha(1);
    }

    if (panel.currentMeter >= 200) {
      const pulse2 = 0.65 + 0.35 * Math.sin(time * 0.012);
      panel.meterBar2.setAlpha(pulse2);
      panel.meterBar2.fillColor = 0xfacc15;
      panel.meter2Tag.setAlpha(pulse2);
    } else {
      panel.meterBar2.setAlpha(1);
      panel.meterBar2.fillColor = 0xf59e0b;
      panel.meter2Tag.setAlpha(1);
    }

    if (
      panel.nunchakuState &&
      panel.nunchakuState.remainingMs > 0 &&
      panel.nunchakuState.remainingMs <= 5000
    ) {
      panel.buffContainer.setAlpha(Math.floor(time / 160) % 2 === 0 ? 0.55 : 1);
    } else {
      panel.buffContainer.setAlpha(1);
    }
  }

  update(time, delta) {
    this._animatePanelStep(this.p1Hud, time, delta);
    this._animatePanelStep(this.p2Hud, time, delta);

    if (this.bossIntroActive && this.introTopStripe?.tilePositionX !== undefined) {
      this.introTopStripe.tilePositionX += delta * 0.12;
      this.introBottomStripe.tilePositionX -= delta * 0.12;
      this.introWarnText.setAlpha(Math.floor(time / 180) % 2 === 0 ? 1 : 0.35);
    }
    if (this.alertText?.visible) {
      if (time >= this.alertUntil) {
        this.alertText.setVisible(false);
      } else {
        this.alertText.setAlpha(Math.floor(time / 150) % 2 === 0 ? 1 : 0.55);
      }
    }

    if (this.goContainer.visible) {
      this.goContainer.x = GAME_WIDTH - 92 + Math.sin(time * 0.01) * 7;
      this.goContainer.setAlpha(Math.floor(time / 220) % 2 === 0 ? 1 : 0.32);
    }

    if (
      this.activeOverlay &&
      this.overlayButtons.length > 0 &&
      this.inputManager &&
      time >= this.overlayInputGuardUntil
    ) {
      this.inputManager.update(time);
      const input1 = this.inputManager.getState(0);
      const input2 = this.inputManager.getState(1);
      const count = this.overlayButtons.length;

      const up = input1?.justPressed?.up || input2?.justPressed?.up;
      const left = input1?.justPressed?.left || input2?.justPressed?.left;
      const down = input1?.justPressed?.down || input2?.justPressed?.down;
      const right = input1?.justPressed?.right || input2?.justPressed?.right;
      const confirm = input1?.justPressed?.confirm || input2?.justPressed?.confirm;
      const restart = input1?.justPressed?.restart || input2?.justPressed?.restart;

      if (up || left) {
        this.overlayButtonIndex = (this.overlayButtonIndex - 1 + count) % count;
        this.refreshOverlayButtonFocus();
      } else if (down || right) {
        this.overlayButtonIndex = (this.overlayButtonIndex + 1) % count;
        this.refreshOverlayButtonFocus();
      } else if (confirm) {
        const activeBtn = this.overlayButtons[this.overlayButtonIndex];
        this.overlayInputGuardUntil = time + 250;
        activeBtn?.onClick?.();
      } else if (
        restart &&
        (this.activeOverlay === "gameover" || this.activeOverlay === "clear")
      ) {
        this.overlayInputGuardUntil = time + 250;
        this.game.events.emit("game:retryStage");
      }
    }
  }
}

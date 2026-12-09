import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "../config/combatConfig.js";
import {
  BOSS_CATALOG,
  DIFFICULTY_PRESETS,
  STAGES,
  assetUrl,
  loadStageProgress
} from "../config/stagesConfig.js";

const DIFFICULTY_KEYS = ["easy", "normal", "hard", "fast"];

const STAGE_ACCENTS = [0x22d3ee, 0x38bdf8, 0xc084fc, 0xfbbf24, 0xf43f5e];

function formatTimeMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "--:--";
  const totalSec = Math.floor(ms / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

/**
 * Arcade title & stage/difficulty selection screen with full mouse/touch/keyboard/gamepad support.
 */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super("title");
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

  create(data) {
    this.audio = this.game.registry.get("audioSystem");
    this.inputManager = this.game.registry.get("inputManager");
    this.touchControls = this.game.registry.get("touchControls");

    if (this.scene.isActive("ui")) {
      this.scene.stop("ui");
    }

    this.game.events.emit("hud:context", { inGameplay: false });

    this.selectedStageIndex = Math.max(
      0,
      Math.min(STAGES.length - 1, Number(data?.stageIndex) || 0)
    );
    this.selectedDifficulty = DIFFICULTY_PRESETS[data?.difficultyKey]
      ? data.difficultyKey
      : "normal";
    this.launching = false;
    this.progress = loadStageProgress();

    this.drawBackdrop();
    this.drawHeaderAndUtilities();
    this.drawStageCards();
    this.drawDifficultyPills();
    this.drawStartButton();
    this.drawFooterHints();

    this.refreshSelectionVisuals();
    this.refreshUtilityLabels();

    this.onPointerDownUnlock = () => this.audio?.unlock();
    this.input.on("pointerdown", this.onPointerDownUnlock);

    this.onGamepadChange = (payload) => {
      this.updateGamepadPill(Boolean(payload?.connected), payload?.name || "");
    };
    this.game.events.on("hud:gamepad", this.onGamepadChange);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointerdown", this.onPointerDownUnlock);
      this.game.events.off("hud:gamepad", this.onGamepadChange);
    });
  }

  drawBackdrop() {
    this.bgSky = this.add.tileSprite(0, 0, GAME_WIDTH, 280, "bg-sky").setOrigin(0, 0);
    this.bgShops = this.add.tileSprite(0, 64, GAME_WIDTH, 265, "bg-shops").setOrigin(0, 0);
    this.bgRoad = this.add.tileSprite(0, 302, GAME_WIDTH, 240, "bg-road").setOrigin(0, 0);

    // Dark atmospheric vignette so neon cards pop with crisp readability
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.64);

    const vignette = this.add.graphics();
    vignette.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0.72, 0.72, 0, 0);
    vignette.fillRect(0, 0, GAME_WIDTH, 110);
    vignette.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0, 0, 0.8, 0.8);
    vignette.fillRect(0, GAME_HEIGHT - 120, GAME_WIDTH, 120);
  }

  drawHeaderAndUtilities() {
    // Center title header
    this.add
      .text(GAME_WIDTH / 2, 26, "街頭突圍：霓虹快打", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "28px",
        fontStyle: "bold",
        color: "#f8fafc",
        stroke: "#020617",
        strokeThickness: 6
      })
      .setOrigin(0.5);

    this.add
      .text(GAME_WIDTH / 2, 54, "STREET BRAWLER: NEON RUSH", {
        fontFamily: "'DM Mono', monospace",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#22d3ee",
        stroke: "#020617",
        strokeThickness: 3
      })
      .setOrigin(0.5);

    // Top-left Gamepad status pill
    this.gamepadBg = this.add
      .rectangle(116, 30, 200, 28, 0x0f172a, 0.86)
      .setStrokeStyle(1.2, 0x334155, 0.9);
    this.gamepadText = this.add
      .text(116, 30, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        color: "#94a3b8"
      })
      .setOrigin(0.5);

    const initialState = this.inputManager?.getState?.();
    this.updateGamepadPill(
      Boolean(initialState?.gamepadConnected),
      initialState?.gamepadName || ""
    );

    // Top-right Audio Mute & Touch Controls toggles
    this.muteBtnBg = this.add
      .rectangle(762, 30, 108, 28, 0x0f172a, 0.88)
      .setStrokeStyle(1.2, 0x475569, 0.95)
      .setInteractive({ useHandCursor: true });
    this.muteBtnText = this.add
      .text(762, 30, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#e2e8f0"
      })
      .setOrigin(0.5);

    this.muteBtnBg.on("pointerdown", () => {
      this.audio?.unlock();
      this.audio?.toggleMute();
      this.refreshUtilityLabels();
    });

    this.touchBtnBg = this.add
      .rectangle(882, 30, 120, 28, 0x0f172a, 0.88)
      .setStrokeStyle(1.2, 0x475569, 0.95)
      .setInteractive({ useHandCursor: true });
    this.touchBtnText = this.add
      .text(882, 30, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#e2e8f0"
      })
      .setOrigin(0.5);

    this.touchBtnBg.on("pointerdown", () => {
      this.audio?.unlock();
      this.touchControls?.toggle();
      this.refreshUtilityLabels();
    });
  }

  drawStageCards() {
    this.add
      .text(18, 76, "選擇關卡 // SELECT STAGE (1-5 全開放)", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#cbd5e1"
      });

    this.stageCards = [];
    const cardW = 176;
    const cardH = 166;
    const gap = 12;
    const startX = 16 + cardW / 2;
    const centerY = 178;

    STAGES.forEach((stage, index) => {
      const cx = startX + index * (cardW + gap);
      const accent = STAGE_ACCENTS[index] || 0x22d3ee;
      const bossCfg = BOSS_CATALOG[stage.bossId];
      const saved = this.progress.stages?.[String(stage.id)];

      const container = this.add.container(cx, centerY);

      const bg = this.add
        .rectangle(0, 0, cardW, cardH, 0x0b1120, 0.9)
        .setStrokeStyle(1.8, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });

      const topStrip = this.add.rectangle(0, -cardH / 2 + 3, cardW - 2, 5, accent, 0.95);

      const stageBadge = this.add.text(-cardW / 2 + 10, -cardH / 2 + 14, `STAGE ${stage.id}`, {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#94a3b8"
      });

      const rankText = saved?.bestGrade ? `RANK ${saved.bestGrade}` : "NEW";
      const rankColor = saved?.bestGrade ? "#facc15" : "#38bdf8";
      const rankBadge = this.add
        .text(cardW / 2 - 10, -cardH / 2 + 14, rankText, {
          fontFamily: "'DM Mono', sans-serif",
          fontSize: "11px",
          fontStyle: "bold",
          color: rankColor
        })
        .setOrigin(1, 0);

      const stageName = this.add
        .text(0, -34, stage.name, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "16px",
          fontStyle: "bold",
          color: "#f8fafc",
          align: "center",
          wordWrap: { width: cardW - 16 }
        })
        .setOrigin(0.5, 0);

      const subtitle = this.add
        .text(0, -8, stage.subtitle, {
          fontFamily: "'DM Mono', monospace",
          fontSize: "9px",
          color: "#64748b"
        })
        .setOrigin(0.5, 0);

      const bossLabel = this.add
        .text(0, 14, `BOSS: ${bossCfg?.name || stage.bossId}`, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "11px",
          color: "#fda4af",
          align: "center",
          wordWrap: { width: cardW - 14 }
        })
        .setOrigin(0.5, 0);

      const stars = this.add
        .text(0, 34, bossCfg?.tierStars || "★☆☆☆☆", {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "13px",
          color: "#fbbf24"
        })
        .setOrigin(0.5, 0);

      const bestTimeStr =
        saved?.cleared && saved?.bestTimeMs ? `BEST ${formatTimeMs(saved.bestTimeMs)}` : "尚未通關";
      const recordText = this.add
        .text(0, 60, bestTimeStr, {
          fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
          fontSize: "11px",
          color: saved?.cleared ? "#67e8f9" : "#64748b"
        })
        .setOrigin(0.5, 0);

      container.add([
        bg,
        topStrip,
        stageBadge,
        rankBadge,
        stageName,
        subtitle,
        bossLabel,
        stars,
        recordText
      ]);

      bg.on("pointerdown", () => {
        this.audio?.unlock();
        if (this.selectedStageIndex === index) {
          this.startGame();
        } else {
          this.selectedStageIndex = index;
          this.refreshSelectionVisuals();
        }
      });

      this.stageCards.push({ container, bg, stageBadge, accent, index });
    });
  }

  drawDifficultyPills() {
    this.add
      .text(18, 276, "選擇難度 // DIFFICULTY", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#cbd5e1"
      });

    this.difficultyPills = [];
    const pillW = 222;
    const pillH = 78;
    const gap = 12;
    const startX = 18 + pillW / 2;
    const centerY = 338;

    DIFFICULTY_KEYS.forEach((key, idx) => {
      const preset = DIFFICULTY_PRESETS[key];
      const cx = startX + idx * (pillW + gap);
      const container = this.add.container(cx, centerY);

      const bg = this.add
        .rectangle(0, 0, pillW, pillH, 0x0b1120, 0.9)
        .setStrokeStyle(1.6, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });

      const title = this.add
        .text(0, -18, preset.label, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "15px",
          fontStyle: "bold",
          color: "#f8fafc"
        })
        .setOrigin(0.5);

      const desc = this.add
        .text(0, 12, preset.desc, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "11px",
          color: "#94a3b8",
          align: "center",
          wordWrap: { width: pillW - 18 }
        })
        .setOrigin(0.5);

      container.add([bg, title, desc]);

      bg.on("pointerdown", () => {
        this.audio?.unlock();
        this.selectedDifficulty = key;
        this.refreshSelectionVisuals();
      });

      this.difficultyPills.push({ key, container, bg, title, desc });
    });
  }

  drawStartButton() {
    this.startBtnBg = this.add
      .rectangle(GAME_WIDTH / 2, 434, 344, 52, 0x0e7490, 0.95)
      .setStrokeStyle(2.4, 0x22d3ee, 1)
      .setInteractive({ useHandCursor: true });

    this.startBtnText = this.add
      .text(GAME_WIDTH / 2, 434, "開始突圍 • START FIGHT", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "20px",
        fontStyle: "bold",
        color: "#fef08a",
        stroke: "#083344",
        strokeThickness: 4
      })
      .setOrigin(0.5);

    this.startBtnBg.on("pointerover", () => {
      this.startBtnBg.setFillStyle(0x0891b2, 1);
    });
    this.startBtnBg.on("pointerout", () => {
      this.startBtnBg.setFillStyle(0x0e7490, 0.95);
    });
    this.startBtnBg.on("pointerdown", () => {
      this.audio?.unlock();
      this.startGame();
    });
  }

  drawFooterHints() {
    this.add
      .text(
        GAME_WIDTH / 2,
        494,
        "←/→ 選關卡   •   ↑/↓ 選難度   •   Enter / Space / 手把 A 開始   •   再點已選卡片可直接開戰",
        {
          fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
          fontSize: "12px",
          color: "#94a3b8",
          stroke: "#020617",
          strokeThickness: 3
        }
      )
      .setOrigin(0.5);
  }

  updateGamepadPill(connected, name) {
    if (!this.gamepadBg || !this.gamepadText) return;
    if (connected) {
      const shortName = name ? name.slice(0, 14) : "Gamepad";
      this.gamepadBg.setStrokeStyle(1.4, 0x22c55e, 0.95);
      this.gamepadText.setText(`🎮 已連線: ${shortName}`);
      this.gamepadText.setColor("#86efac");
    } else {
      this.gamepadBg.setStrokeStyle(1.2, 0x334155, 0.9);
      this.gamepadText.setText("🎮 未偵測手把 (可熱插拔)");
      this.gamepadText.setColor("#94a3b8");
    }
  }

  refreshUtilityLabels() {
    const muted = Boolean(this.audio?.isMuted?.());
    this.muteBtnText?.setText(muted ? "🔇 音效: 靜音" : "🔊 音效: 開啟");
    this.muteBtnBg?.setStrokeStyle(1.2, muted ? 0xef4444 : 0x22d3ee, 0.9);

    const touchOn = Boolean(this.touchControls?.isVisible?.());
    this.touchBtnText?.setText(touchOn ? "🕹️ 螢幕搖桿: 開" : "🕹️ 螢幕搖桿: 關");
    this.touchBtnBg?.setStrokeStyle(1.2, touchOn ? 0x22c55e : 0x475569, 0.9);
  }

  refreshSelectionVisuals() {
    for (const card of this.stageCards) {
      const selected = card.index === this.selectedStageIndex;
      card.bg.setFillStyle(selected ? 0x162238 : 0x0b1120, selected ? 0.96 : 0.86);
      card.bg.setStrokeStyle(selected ? 2.6 : 1.4, selected ? card.accent : 0x334155, 0.98);
      card.stageBadge.setColor(selected ? "#fef08a" : "#94a3b8");
      card.container.setScale(selected ? 1.03 : 0.98);
    }

    for (const pill of this.difficultyPills) {
      const selected = pill.key === this.selectedDifficulty;
      const borderColor =
        pill.key === "hard" ? 0xf43f5e : pill.key === "fast" ? 0xfacc15 : 0x22d3ee;
      pill.bg.setFillStyle(selected ? 0x162238 : 0x0b1120, selected ? 0.96 : 0.86);
      pill.bg.setStrokeStyle(selected ? 2.4 : 1.4, selected ? borderColor : 0x334155, 0.95);
      pill.title.setColor(selected ? "#fef08a" : "#e2e8f0");
      pill.desc.setColor(selected ? "#cbd5e1" : "#64748b");
    }
  }

  startGame() {
    if (this.launching) return;
    this.launching = true;
    this.audio?.unlock();
    this.audio?.playGoChime?.();
    this.scene.start("street", {
      stageIndex: this.selectedStageIndex,
      difficultyKey: this.selectedDifficulty,
      campaignScore: 0
    });
  }

  update(time) {
    if (this.bgSky) this.bgSky.tilePositionX += 0.14;
    if (this.bgShops) this.bgShops.tilePositionX += 0.42;
    if (this.bgRoad) this.bgRoad.tilePositionX += 0.72;

    if (!this.inputManager || this.launching) return;
    const input = this.inputManager.update(time);

    if (input.justPressed.left) {
      this.selectedStageIndex = (this.selectedStageIndex - 1 + STAGES.length) % STAGES.length;
      this.refreshSelectionVisuals();
    } else if (input.justPressed.right) {
      this.selectedStageIndex = (this.selectedStageIndex + 1) % STAGES.length;
      this.refreshSelectionVisuals();
    }

    if (input.justPressed.up) {
      const idx = DIFFICULTY_KEYS.indexOf(this.selectedDifficulty);
      this.selectedDifficulty =
        DIFFICULTY_KEYS[(idx - 1 + DIFFICULTY_KEYS.length) % DIFFICULTY_KEYS.length];
      this.refreshSelectionVisuals();
    } else if (input.justPressed.down) {
      const idx = DIFFICULTY_KEYS.indexOf(this.selectedDifficulty);
      this.selectedDifficulty = DIFFICULTY_KEYS[(idx + 1) % DIFFICULTY_KEYS.length];
      this.refreshSelectionVisuals();
    }

    if (input.justPressed.confirm) {
      this.startGame();
    }

    if (this.startBtnBg) {
      const pulse = 0.96 + Math.sin(time * 0.006) * 0.03;
      this.startBtnBg.setScale(pulse);
      this.startBtnText?.setScale(pulse);
    }
  }
}

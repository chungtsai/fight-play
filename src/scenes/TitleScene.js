import Phaser from "phaser";
import {
  CHARACTER_LIST,
  DEFAULT_P1_CHAR_ID,
  DEFAULT_P2_CHAR_ID,
  getCharacterConfig
} from "../config/charactersConfig.js";
import { GAME_HEIGHT, GAME_WIDTH } from "../config/combatConfig.js";
import {
  BOSS_CATALOG,
  DIFFICULTY_PRESETS,
  STAGES,
  assetUrl,
  loadStageProgress
} from "../config/stagesConfig.js";

const DIFFICULTY_KEYS = ["easy", "normal", "hard", "fast"];
const P2_MODE_OPTIONS = [
  { key: "off", label: "1P 單人" },
  { key: "cpu", label: "2P 電腦夥伴" },
  { key: "player", label: "2P 雙人玩家" }
];
const FOCUS_ROWS = ["character", "p2mode", "stage", "difficulty"];
const STAGE_ACCENTS = [0x22d3ee, 0x38bdf8, 0xc084fc, 0xfbbf24, 0xf43f5e];

function formatTimeMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "--:--";
  const totalSec = Math.floor(ms / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

/**
 * Arcade title, character select (4 fighters), 2P mode setup (CPU / Human),
 * and stage/difficulty selection screen with dual-gamepad support.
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

  create(data) {
    this.audio = this.game.registry.get("audioSystem");
    this.inputManager = this.game.registry.get("inputManager");
    this.touchControls = this.game.registry.get("touchControls");

    this.inputManager?.setTwoPlayerHumanMode(false);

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
    this.p1CharId = getCharacterConfig(data?.p1CharId || DEFAULT_P1_CHAR_ID).id;
    this.p2Mode = P2_MODE_OPTIONS.some((m) => m.key === data?.p2Mode) ? data.p2Mode : "off";
    this.p2CharId = getCharacterConfig(data?.p2CharId || DEFAULT_P2_CHAR_ID).id;
    this.editingSlot = "p1";
    this.focusedRow = "character";
    this.launching = false;
    this.progress = loadStageProgress();
    this.gamepadCount = this.inputManager?.getGamepadCount?.() || 0;

    this.input.mouse?.disableContextMenu?.();

    this.drawBackdrop();
    this.drawHeaderAndUtilities();
    this.drawCharacterCards();
    this.drawP2ModeBar();
    this.drawStageCards();
    this.drawDifficultyPills();
    this.drawStartButton();
    this.drawFooterHints();

    this.refreshSelectionVisuals();
    this.refreshUtilityLabels();

    this.onPointerDownUnlock = () => this.audio?.unlock();
    this.input.on("pointerdown", this.onPointerDownUnlock);

    this.onTabKey = (event) => {
      if (event.code === "Tab" && this.p2Mode !== "off") {
        event.preventDefault();
        this.toggleEditingSlot();
      }
    };
    this.input.keyboard?.on("keydown", this.onTabKey);

    this.onGamepadChange = (payload) => {
      const count = Number.isFinite(payload?.count)
        ? payload.count
        : payload?.connected
          ? 1
          : 0;
      this.updateGamepadPill(count, payload?.names || []);
    };
    this.game.events.on("hud:gamepad", this.onGamepadChange);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointerdown", this.onPointerDownUnlock);
      this.input.keyboard?.off("keydown", this.onTabKey);
      this.game.events.off("hud:gamepad", this.onGamepadChange);
    });
  }

  drawBackdrop() {
    this.bgSky = this.add.tileSprite(0, 0, GAME_WIDTH, 280, "bg-sky").setOrigin(0, 0);
    this.bgShops = this.add.tileSprite(0, 64, GAME_WIDTH, 265, "bg-shops").setOrigin(0, 0);
    this.bgRoad = this.add.tileSprite(0, 302, GAME_WIDTH, 240, "bg-road").setOrigin(0, 0);

    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.72);

    const vignette = this.add.graphics();
    vignette.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0.78, 0.78, 0, 0);
    vignette.fillRect(0, 0, GAME_WIDTH, 95);
    vignette.fillGradientStyle(0x020617, 0x020617, 0x020617, 0x020617, 0, 0, 0.86, 0.86);
    vignette.fillRect(0, GAME_HEIGHT - 110, GAME_WIDTH, 110);
  }

  drawHeaderAndUtilities() {
    this.add
      .text(GAME_WIDTH / 2, 18, "街頭突圍：霓虹快打", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "22px",
        fontStyle: "bold",
        color: "#f8fafc",
        stroke: "#020617",
        strokeThickness: 5
      })
      .setOrigin(0.5);

    this.add
      .text(GAME_WIDTH / 2, 39, "STREET BRAWLER: NEON RUSH", {
        fontFamily: "'DM Mono', monospace",
        fontSize: "10px",
        fontStyle: "bold",
        color: "#22d3ee",
        stroke: "#020617",
        strokeThickness: 3
      })
      .setOrigin(0.5);

    this.gamepadBg = this.add
      .rectangle(122, 26, 214, 26, 0x0f172a, 0.88)
      .setStrokeStyle(1.2, 0x334155, 0.9);
    this.gamepadText = this.add
      .text(122, 26, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        color: "#94a3b8"
      })
      .setOrigin(0.5);

    const initialState = this.inputManager?.getState?.(0);
    this.updateGamepadPill(
      initialState?.gamepadCount || (initialState?.gamepadConnected ? 1 : 0),
      initialState?.gamepadNames || []
    );

    this.muteBtnBg = this.add
      .rectangle(762, 26, 108, 26, 0x0f172a, 0.88)
      .setStrokeStyle(1.2, 0x475569, 0.95)
      .setInteractive({ useHandCursor: true });
    this.muteBtnText = this.add
      .text(762, 26, "", {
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
      .rectangle(882, 26, 120, 26, 0x0f172a, 0.88)
      .setStrokeStyle(1.2, 0x475569, 0.95)
      .setInteractive({ useHandCursor: true });
    this.touchBtnText = this.add
      .text(882, 26, "", {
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

  drawCharacterCards() {
    this.charRowHeader = this.add.text(
      17,
      53,
      "選擇角色 // SELECT FIGHTER (2男 2女 • 獨立招式)",
      {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#cbd5e1"
      }
    );

    this.charCards = [];
    const cardW = 224;
    const cardH = 148;
    const gap = 10;
    const startX = 17 + cardW / 2;
    const centerY = 144;

    CHARACTER_LIST.forEach((charCfg) => {
      const idx = this.charCards.length;
      const cx = startX + idx * (cardW + gap);
      const container = this.add.container(cx, centerY);

      const bg = this.add
        .rectangle(0, 0, cardW, cardH, 0x0b1120, 0.92)
        .setStrokeStyle(1.6, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });

      const topStrip = this.add.rectangle(0, -cardH / 2 + 2.5, cardW - 2, 4, charCfg.accentColor, 0.95);

      const portraitFrame = this.add
        .rectangle(-74, -34, 58, 58, 0x0f172a, 1)
        .setStrokeStyle(1.6, charCfg.accentColor, 0.85);
      const portrait = this.add.image(-74, -34, charCfg.portraitKey).setDisplaySize(54, 54);

      const nameText = this.add.text(-39, -63, charCfg.name, {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "14px",
        fontStyle: "bold",
        color: "#f8fafc"
      });

      const subText = this.add.text(-39, -45, `${charCfg.gender} • ${charCfg.archetype}`, {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "11px",
        color: charCfg.accentHex
      });

      const statEntries = [
        { label: "HP", val: charCfg.statRatings.hp, ox: -39, oy: -25, col: 0x22c55e },
        { label: "ATK", val: charCfg.statRatings.atk, ox: 33, oy: -25, col: 0xf97316 },
        { label: "SPD", val: charCfg.statRatings.spd, ox: -39, oy: -10, col: 0x38bdf8 },
        { label: "RNG", val: charCfg.statRatings.range, ox: 33, oy: -10, col: 0xc084fc }
      ];

      const statItems = [];
      for (const st of statEntries) {
        const lbl = this.add.text(st.ox, st.oy, st.label, {
          fontFamily: "'DM Mono', sans-serif",
          fontSize: "9px",
          color: "#94a3b8"
        });
        statItems.push(lbl);
        for (let pip = 0; pip < 5; pip += 1) {
          const filled = pip < st.val;
          const bar = this.add
            .rectangle(
              st.ox + 23 + pip * 8,
              st.oy + 5,
              6,
              4,
              filled ? st.col : 0x1e293b,
              filled ? 0.95 : 0.8
            )
            .setOrigin(0, 0.5);
          statItems.push(bar);
        }
      }

      const exText = this.add.text(-102, 8, `EX: ${charCfg.exSkill.name}`, {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "10px",
        color: "#67e8f9"
      });
      const superText = this.add.text(-102, 24, `MAX: ${charCfg.superArt.name}`, {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "10px",
        color: "#fde047",
        wordWrap: { width: cardW - 20 }
      });

      const p1BadgeBg = this.add
        .rectangle(-76, 56, 46, 20, 0x083344, 0.96)
        .setStrokeStyle(1.4, 0x22d3ee, 1)
        .setVisible(false);
      const p1BadgeText = this.add
        .text(-76, 56, "1P", {
          fontFamily: "'DM Mono', sans-serif",
          fontSize: "11px",
          fontStyle: "bold",
          color: "#67e8f9"
        })
        .setOrigin(0.5)
        .setVisible(false);

      const p2BadgeBg = this.add
        .rectangle(76, 56, 54, 20, 0x500724, 0.96)
        .setStrokeStyle(1.4, 0xf472b6, 1)
        .setVisible(false);
      const p2BadgeText = this.add
        .text(76, 56, "2P", {
          fontFamily: "'DM Mono', sans-serif",
          fontSize: "11px",
          fontStyle: "bold",
          color: "#f9a8d4"
        })
        .setOrigin(0.5)
        .setVisible(false);

      container.add([
        bg,
        topStrip,
        portraitFrame,
        portrait,
        nameText,
        subText,
        ...statItems,
        exText,
        superText,
        p1BadgeBg,
        p1BadgeText,
        p2BadgeBg,
        p2BadgeText
      ]);

      bg.on("pointerdown", (pointer) => {
        this.audio?.unlock();
        this.focusedRow = "character";
        if (pointer.rightButtonDown()) {
          if (this.p2Mode === "off") {
            this.p2Mode = "cpu";
          }
          this.p2CharId = charCfg.id;
          this.editingSlot = "p2";
        } else if (this.p2Mode !== "off" && this.editingSlot === "p2") {
          this.p2CharId = charCfg.id;
        } else {
          this.p1CharId = charCfg.id;
        }
        this.refreshSelectionVisuals();
      });

      this.charCards.push({
        id: charCfg.id,
        charCfg,
        container,
        bg,
        nameText,
        p1BadgeBg,
        p1BadgeText,
        p2BadgeBg,
        p2BadgeText
      });
    });
  }

  drawP2ModeBar() {
    this.p2RowLabel = this.add
      .text(17, 244, "2P 模式:", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#cbd5e1"
      })
      .setOrigin(0, 0.5);

    this.p2ModePills = [];
    const pillSpecs = [
      { key: "off", label: "1P 單人", cx: 126, w: 98 },
      { key: "cpu", label: "2P 電腦夥伴", cx: 242, w: 118 },
      { key: "player", label: "2P 雙人玩家", cx: 368, w: 118 }
    ];

    for (const spec of pillSpecs) {
      const bg = this.add
        .rectangle(spec.cx, 244, spec.w, 30, 0x0b1120, 0.9)
        .setStrokeStyle(1.4, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });
      const text = this.add
        .text(spec.cx, 244, spec.label, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "12px",
          fontStyle: "bold",
          color: "#e2e8f0"
        })
        .setOrigin(0.5);

      bg.on("pointerdown", () => {
        this.audio?.unlock();
        this.focusedRow = "p2mode";
        this.p2Mode = spec.key;
        if (this.p2Mode === "off") {
          this.editingSlot = "p1";
        }
        this.refreshSelectionVisuals();
      });

      this.p2ModePills.push({ key: spec.key, bg, text });
    }

    // Slot toggle button when 2P is active
    this.slotToggleBg = this.add
      .rectangle(522, 244, 166, 30, 0x0f172a, 0.92)
      .setStrokeStyle(1.4, 0x22d3ee, 0.95)
      .setInteractive({ useHandCursor: true });
    this.slotToggleText = this.add
      .text(522, 244, "選角目標: 1P ⇄ 2P", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#67e8f9"
      })
      .setOrigin(0.5);

    this.slotToggleBg.on("pointerdown", () => {
      this.audio?.unlock();
      this.toggleEditingSlot();
    });

    // Dual-gamepad / 2P status indicator on the right
    this.p2StatusBg = this.add
      .rectangle(778, 244, 330, 30, 0x0f172a, 0.85)
      .setStrokeStyle(1.2, 0x334155, 0.9);
    this.p2StatusText = this.add
      .text(778, 244, "", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#94a3b8"
      })
      .setOrigin(0.5);
  }

  toggleEditingSlot() {
    if (this.p2Mode === "off") return;
    this.editingSlot = this.editingSlot === "p1" ? "p2" : "p1";
    this.refreshSelectionVisuals();
  }

  drawStageCards() {
    this.stageRowHeader = this.add.text(17, 272, "選擇關卡 // SELECT STAGE (1-5 全開放)", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "11px",
      fontStyle: "bold",
      color: "#cbd5e1"
    });

    this.stageCards = [];
    const cardW = 178;
    const cardH = 84;
    const gap = 9;
    const startX = 17 + cardW / 2;
    const centerY = 332;

    STAGES.forEach((stage, index) => {
      const cx = startX + index * (cardW + gap);
      const accent = STAGE_ACCENTS[index] || 0x22d3ee;
      const bossCfg = BOSS_CATALOG[stage.bossId];
      const saved = this.progress.stages?.[String(stage.id)];

      const container = this.add.container(cx, centerY);

      const bg = this.add
        .rectangle(0, 0, cardW, cardH, 0x0b1120, 0.9)
        .setStrokeStyle(1.6, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });

      const topStrip = this.add.rectangle(0, -cardH / 2 + 2.5, cardW - 2, 4, accent, 0.95);

      const stageBadge = this.add.text(-cardW / 2 + 8, -cardH / 2 + 8, `STAGE ${stage.id}`, {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "10px",
        fontStyle: "bold",
        color: "#94a3b8"
      });

      const rankText = saved?.bestGrade ? `RANK ${saved.bestGrade}` : "NEW";
      const rankColor = saved?.bestGrade ? "#facc15" : "#38bdf8";
      const rankBadge = this.add
        .text(cardW / 2 - 8, -cardH / 2 + 8, rankText, {
          fontFamily: "'DM Mono', sans-serif",
          fontSize: "10px",
          fontStyle: "bold",
          color: rankColor
        })
        .setOrigin(1, 0);

      const stageName = this.add
        .text(0, -14, stage.name, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "14px",
          fontStyle: "bold",
          color: "#f8fafc",
          align: "center"
        })
        .setOrigin(0.5, 0);

      const bossLabel = this.add
        .text(0, 6, `${bossCfg?.name || stage.bossId} ${bossCfg?.tierStars || ""}`, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "10px",
          color: "#fda4af",
          align: "center"
        })
        .setOrigin(0.5, 0);

      const bestTimeStr =
        saved?.cleared && saved?.bestTimeMs ? `BEST ${formatTimeMs(saved.bestTimeMs)}` : "尚未通關";
      const recordText = this.add
        .text(0, 23, bestTimeStr, {
          fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
          fontSize: "10px",
          color: saved?.cleared ? "#67e8f9" : "#64748b"
        })
        .setOrigin(0.5, 0);

      container.add([bg, topStrip, stageBadge, rankBadge, stageName, bossLabel, recordText]);

      bg.on("pointerdown", () => {
        this.audio?.unlock();
        this.focusedRow = "stage";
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
    this.diffRowHeader = this.add.text(17, 383, "選擇難度 // DIFFICULTY", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "11px",
      fontStyle: "bold",
      color: "#cbd5e1"
    });

    this.difficultyPills = [];
    const pillW = 224;
    const pillH = 38;
    const gap = 10;
    const startX = 17 + pillW / 2;
    const centerY = 419;

    DIFFICULTY_KEYS.forEach((key, idx) => {
      const preset = DIFFICULTY_PRESETS[key];
      const cx = startX + idx * (pillW + gap);
      const container = this.add.container(cx, centerY);

      const bg = this.add
        .rectangle(0, 0, pillW, pillH, 0x0b1120, 0.9)
        .setStrokeStyle(1.5, 0x334155, 0.95)
        .setInteractive({ useHandCursor: true });

      const title = this.add
        .text(0, -8, preset.label, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "13px",
          fontStyle: "bold",
          color: "#f8fafc"
        })
        .setOrigin(0.5);

      const desc = this.add
        .text(0, 10, preset.desc, {
          fontFamily: "'Noto Sans TC', sans-serif",
          fontSize: "10px",
          color: "#94a3b8"
        })
        .setOrigin(0.5);

      container.add([bg, title, desc]);

      bg.on("pointerdown", () => {
        this.audio?.unlock();
        this.focusedRow = "difficulty";
        this.selectedDifficulty = key;
        this.refreshSelectionVisuals();
      });

      this.difficultyPills.push({ key, container, bg, title, desc });
    });
  }

  drawStartButton() {
    this.startBtnBg = this.add
      .rectangle(GAME_WIDTH / 2, 472, 332, 42, 0x0e7490, 0.95)
      .setStrokeStyle(2.2, 0x22d3ee, 1)
      .setInteractive({ useHandCursor: true });

    this.startBtnText = this.add
      .text(GAME_WIDTH / 2, 472, "開始突圍 • START FIGHT", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "18px",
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
        515,
        "↑/↓ 切欄位(角色/2P/關卡/難度)  •  ←/→ 選擇  •  L/LB 切換1P/2P選角  •  右鍵直選2P  •  手把2可直接按左右加入",
        {
          fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
          fontSize: "11px",
          color: "#94a3b8",
          stroke: "#020617",
          strokeThickness: 3
        }
      )
      .setOrigin(0.5);
  }

  updateGamepadPill(count, names = []) {
    this.gamepadCount = count;
    if (!this.gamepadBg || !this.gamepadText) return;

    if (count >= 2) {
      this.gamepadBg.setStrokeStyle(1.4, 0x22c55e, 0.95);
      this.gamepadText.setText("🎮 雙搖桿就緒 (2/2)");
      this.gamepadText.setColor("#86efac");
    } else if (count === 1) {
      const shortName = names[0] ? String(names[0]).slice(0, 10) : "Pad1";
      this.gamepadBg.setStrokeStyle(1.4, 0x22d3ee, 0.95);
      this.gamepadText.setText(`🎮 搖桿 1/2: ${shortName}`);
      this.gamepadText.setColor("#67e8f9");
    } else {
      this.gamepadBg.setStrokeStyle(1.2, 0x334155, 0.9);
      this.gamepadText.setText("🎮 搖桿: 0/2 (可熱插拔)");
      this.gamepadText.setColor("#94a3b8");
    }

    this.refreshP2StatusBanner();
  }

  refreshP2StatusBanner() {
    if (!this.p2StatusBg || !this.p2StatusText) return;

    if (this.p2Mode === "off") {
      this.p2StatusBg.setStrokeStyle(1.2, 0x334155, 0.9);
      this.p2StatusText.setText("單人街機模式 • 可切換 2P 電腦或雙人");
      this.p2StatusText.setColor("#94a3b8");
    } else if (this.p2Mode === "cpu") {
      this.p2StatusBg.setStrokeStyle(1.3, 0x22c55e, 0.92);
      this.p2StatusText.setText("🤖 2P 由電腦 AI 自動協戰與施放招式");
      this.p2StatusText.setColor("#86efac");
    } else if (this.gamepadCount >= 2) {
      this.p2StatusBg.setStrokeStyle(1.4, 0x22c55e, 0.95);
      this.p2StatusText.setText("🎮 雙搖桿就緒 (手把 1 / 手把 2 獨立操控)");
      this.p2StatusText.setColor("#86efac");
    } else {
      this.p2StatusBg.setStrokeStyle(1.3, 0xf59e0b, 0.92);
      this.p2StatusText.setText("⌨️ 鍵盤雙人分區 (建議連接 2 支搖桿)");
      this.p2StatusText.setColor("#fcd34d");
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
    this.charRowHeader?.setColor(this.focusedRow === "character" ? "#fef08a" : "#cbd5e1");
    this.p2RowLabel?.setColor(this.focusedRow === "p2mode" ? "#fef08a" : "#cbd5e1");
    this.stageRowHeader?.setColor(this.focusedRow === "stage" ? "#fef08a" : "#cbd5e1");
    this.diffRowHeader?.setColor(this.focusedRow === "difficulty" ? "#fef08a" : "#cbd5e1");

    const hasP2 = this.p2Mode !== "off";
    const p2Label = this.p2Mode === "cpu" ? "CPU" : "2P";

    for (const card of this.charCards) {
      const isP1 = card.id === this.p1CharId;
      const isP2 = hasP2 && card.id === this.p2CharId;
      const anySelected = isP1 || isP2;

      card.p1BadgeBg.setVisible(isP1);
      card.p1BadgeText.setVisible(isP1);
      card.p2BadgeBg.setVisible(isP2);
      card.p2BadgeText.setVisible(isP2).setText(p2Label);

      if (this.p2Mode === "cpu") {
        card.p2BadgeBg.setFillStyle(0x052e16, 0.96).setStrokeStyle(1.4, 0x4ade80, 1);
        card.p2BadgeText.setColor("#86efac");
      } else {
        card.p2BadgeBg.setFillStyle(0x500724, 0.96).setStrokeStyle(1.4, 0xf472b6, 1);
        card.p2BadgeText.setColor("#f9a8d4");
      }

      const borderColor = isP1
        ? card.charCfg.accentColor
        : isP2
          ? this.p2Mode === "cpu"
            ? 0x4ade80
            : 0xf472b6
          : 0x334155;

      card.bg.setFillStyle(anySelected ? 0x162238 : 0x0b1120, anySelected ? 0.96 : 0.86);
      card.bg.setStrokeStyle(anySelected ? 2.4 : 1.3, borderColor, 0.98);
      card.nameText.setColor(anySelected ? "#fef08a" : "#f8fafc");
      card.container.setScale(anySelected ? 1.02 : 0.985);
    }

    for (const pill of this.p2ModePills) {
      const selected = pill.key === this.p2Mode;
      const accent =
        pill.key === "cpu" ? 0x4ade80 : pill.key === "player" ? 0xf472b6 : 0x22d3ee;
      pill.bg.setFillStyle(selected ? 0x162238 : 0x0b1120, selected ? 0.96 : 0.86);
      pill.bg.setStrokeStyle(selected ? 2.2 : 1.3, selected ? accent : 0x334155, 0.95);
      pill.text.setColor(selected ? "#fef08a" : "#cbd5e1");
    }

    this.slotToggleBg?.setVisible(hasP2);
    this.slotToggleText?.setVisible(hasP2);
    if (hasP2) {
      const isEditingP2 = this.editingSlot === "p2";
      const col = isEditingP2 ? (this.p2Mode === "cpu" ? 0x4ade80 : 0xf472b6) : 0x22d3ee;
      const hex = isEditingP2 ? (this.p2Mode === "cpu" ? "#86efac" : "#f9a8d4") : "#67e8f9";
      this.slotToggleBg.setStrokeStyle(1.6, col, 0.98);
      this.slotToggleText.setText(isEditingP2 ? `選角目標: [${p2Label}] ⇄ 1P` : `選角目標: [1P] ⇄ ${p2Label}`);
      this.slotToggleText.setColor(hex);
    }

    this.refreshP2StatusBanner();

    for (const card of this.stageCards) {
      const selected = card.index === this.selectedStageIndex;
      card.bg.setFillStyle(selected ? 0x162238 : 0x0b1120, selected ? 0.96 : 0.86);
      card.bg.setStrokeStyle(selected ? 2.4 : 1.3, selected ? card.accent : 0x334155, 0.98);
      card.stageBadge.setColor(selected ? "#fef08a" : "#94a3b8");
      card.container.setScale(selected ? 1.02 : 0.985);
    }

    for (const pill of this.difficultyPills) {
      const selected = pill.key === this.selectedDifficulty;
      const borderColor =
        pill.key === "hard" ? 0xf43f5e : pill.key === "fast" ? 0xfacc15 : 0x22d3ee;
      pill.bg.setFillStyle(selected ? 0x162238 : 0x0b1120, selected ? 0.96 : 0.86);
      pill.bg.setStrokeStyle(selected ? 2.2 : 1.3, selected ? borderColor : 0x334155, 0.95);
      pill.title.setColor(selected ? "#fef08a" : "#e2e8f0");
      pill.desc.setColor(selected ? "#cbd5e1" : "#64748b");
    }
  }

  _cycleCharacter(slot, dir) {
    const currentId = slot === "p2" ? this.p2CharId : this.p1CharId;
    const idx = CHARACTER_LIST.findIndex((c) => c.id === currentId);
    const nextIdx = (Math.max(0, idx) + dir + CHARACTER_LIST.length) % CHARACTER_LIST.length;
    const nextId = CHARACTER_LIST[nextIdx].id;
    if (slot === "p2") {
      this.p2CharId = nextId;
    } else {
      this.p1CharId = nextId;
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
      campaignScore: 0,
      p1CharId: this.p1CharId,
      p2Mode: this.p2Mode,
      p2CharId: this.p2CharId
    });
  }

  update(time) {
    if (this.bgSky) this.bgSky.tilePositionX += 0.14;
    if (this.bgShops) this.bgShops.tilePositionX += 0.42;
    if (this.bgRoad) this.bgRoad.tilePositionX += 0.72;

    if (!this.inputManager || this.launching) return;
    this.inputManager.update(time);
    const inputP1 = this.inputManager.getState(0);
    const inputP2 = this.inputManager.getState(1);

    if (inputP1.justPressed.guard && this.p2Mode !== "off") {
      this.toggleEditingSlot();
    }

    if (inputP1.justPressed.up) {
      const idx = FOCUS_ROWS.indexOf(this.focusedRow);
      this.focusedRow = FOCUS_ROWS[(idx - 1 + FOCUS_ROWS.length) % FOCUS_ROWS.length];
      this.refreshSelectionVisuals();
    } else if (inputP1.justPressed.down) {
      const idx = FOCUS_ROWS.indexOf(this.focusedRow);
      this.focusedRow = FOCUS_ROWS[(idx + 1) % FOCUS_ROWS.length];
      this.refreshSelectionVisuals();
    }

    const p1Dir = inputP1.justPressed.left ? -1 : inputP1.justPressed.right ? 1 : 0;
    if (p1Dir !== 0) {
      if (this.focusedRow === "character") {
        this._cycleCharacter(this.p2Mode !== "off" ? this.editingSlot : "p1", p1Dir);
      } else if (this.focusedRow === "p2mode") {
        const idx = P2_MODE_OPTIONS.findIndex((m) => m.key === this.p2Mode);
        const nextIdx = (idx + p1Dir + P2_MODE_OPTIONS.length) % P2_MODE_OPTIONS.length;
        this.p2Mode = P2_MODE_OPTIONS[nextIdx].key;
        if (this.p2Mode === "off") this.editingSlot = "p1";
      } else if (this.focusedRow === "stage") {
        this.selectedStageIndex =
          (this.selectedStageIndex + p1Dir + STAGES.length) % STAGES.length;
      } else if (this.focusedRow === "difficulty") {
        const idx = DIFFICULTY_KEYS.indexOf(this.selectedDifficulty);
        this.selectedDifficulty =
          DIFFICULTY_KEYS[(idx + p1Dir + DIFFICULTY_KEYS.length) % DIFFICULTY_KEYS.length];
      }
      this.refreshSelectionVisuals();
    }

    // Independent Pad #2 navigation for P2 character & quick join
    const p2Dir = inputP2?.justPressed?.left ? -1 : inputP2?.justPressed?.right ? 1 : 0;
    if (p2Dir !== 0) {
      if (this.p2Mode === "off") {
        this.p2Mode = "player";
      }
      this._cycleCharacter("p2", p2Dir);
      this.refreshSelectionVisuals();
    }

    if (inputP2?.justPressed?.confirm && this.p2Mode === "off") {
      this.p2Mode = "player";
      this.refreshSelectionVisuals();
    } else if (inputP1.justPressed.confirm || (inputP2?.justPressed?.confirm && this.p2Mode === "player")) {
      this.startGame();
    }

    if (this.startBtnBg) {
      const pulse = 0.96 + Math.sin(time * 0.006) * 0.03;
      this.startBtnBg.setScale(pulse);
      this.startBtnText?.setScale(pulse);
    }
  }
}

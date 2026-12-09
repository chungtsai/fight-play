import Phaser from "phaser";
import { GAME_HEIGHT, GAME_WIDTH } from "../config/combatConfig.js";

/**
 * Arcade HUD overlay running in parallel over StreetScene.
 */
export class UIScene extends Phaser.Scene {
  constructor() {
    super("ui");
  }

  create() {
    this.drainHp = 100;
    this.targetHp = 100;
    this.currentMeter = 0;
    this.nunchakuState = null;

    // Top-left Player HUD panel with Hero Portrait
    const panel = this.add.graphics();
    panel.fillStyle(0x0b1120, 0.82);
    panel.fillRoundedRect(14, 12, 368, 96, 8);
    panel.lineStyle(1.5, 0x334155, 0.95);
    panel.strokeRoundedRect(14, 12, 368, 96, 8);

    // Portrait frame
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

    // Dual Meter Bars (Bar 1 EX 0-100 cyan, Bar 2 SUPER 100-200 gold)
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

    // Active Nunchaku Weapon Buff Box (top-left beside main panel)
    this.buffContainer = this.add.container(392, 12).setVisible(false);
    this.buffBg = this.add
      .rectangle(0, 0, 212, 46, 0x0b1120, 0.84)
      .setOrigin(0, 0)
      .setStrokeStyle(1.5, 0xfbbf24, 0.95);
    const buffIcon = this.add.sprite(20, 21, "items-props", 0).setScale(0.46);

    this.buffTitle = this.add.text(38, 9, "雙節棍 ATK +50%", {
      fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
      fontSize: "12px",
      fontStyle: "bold",
      color: "#fde047"
    });
    this.buffTimeText = this.add
      .text(202, 9, "30.0s", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#fef08a"
      })
      .setOrigin(1, 0);
    this.buffBarBg = this.add.rectangle(38, 32, 164, 6, 0x1e293b).setOrigin(0, 0);
    this.buffBar = this.add.rectangle(38, 32, 164, 6, 0xfbbf24).setOrigin(0, 0);
    this.buffContainer.add([
      this.buffBg,
      buffIcon,
      this.buffTitle,
      this.buffTimeText,
      this.buffBarBg,
      this.buffBar
    ]);

    // Top-right Score, Wave & Combo Display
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
      .text(GAME_WIDTH - 18, 38, "ZONE 1/4  剩餘 0", {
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

    // Bottom Boss HP bar
    this.bossContainer = this.add.container(GAME_WIDTH / 2, 502).setVisible(false);
    const bossBg = this.add.rectangle(0, 0, 460, 18, 0x0b1120, 0.85).setStrokeStyle(1.5, 0xef4444, 0.9);
    this.bossHpBar = this.add.rectangle(-226, 0, 452, 12, 0xe11d48).setOrigin(0, 0.5);
    const phaseTick = this.add.rectangle(0, 0, 2, 18, 0xfef08a, 0.9);
    this.bossNameText = this.add
      .text(-228, -16, "夜王・赤虎", {
        fontFamily: "'Noto Sans TC', sans-serif",
        fontSize: "14px",
        fontStyle: "bold",
        color: "#fda4af",
        stroke: "#0f172a",
        strokeThickness: 4
      })
      .setOrigin(0, 0.5);
    this.bossContainer.add([bossBg, this.bossHpBar, phaseTick, this.bossNameText]);

    // Center Banner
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

    this.bannerTimer = null;

    // Right-center blinking neon GO! -> indicator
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

    // STAGE CLEAR Grading Overlay
    this.clearContainer = this.add
      .container(GAME_WIDTH / 2, GAME_HEIGHT / 2)
      .setVisible(false)
      .setDepth(950);
    const clearBackdrop = this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, 0x020617, 0.72);
    const clearPanel = this.add
      .rectangle(0, 0, 560, 368, 0x0b1120, 0.94)
      .setStrokeStyle(2.5, 0x22d3ee, 0.95);
    const clearTopAccent = this.add.rectangle(0, -184, 560, 4, 0xfacc15, 0.95);

    const clearTitle = this.add
      .text(0, -146, "STAGE CLEAR! 霓虹夜市制霸", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "26px",
        fontStyle: "bold",
        color: "#fef08a",
        stroke: "#451a03",
        strokeThickness: 5
      })
      .setOrigin(0.5);

    this.clearStatsText = this.add
      .text(-235, -94, "", {
        fontFamily: "'DM Mono', 'Noto Sans TC', sans-serif",
        fontSize: "17px",
        lineSpacing: 12,
        color: "#e2e8f0"
      })
      .setOrigin(0, 0);

    this.clearRankBox = this.add
      .rectangle(152, 2, 150, 150, 0x0f172a, 0.9)
      .setStrokeStyle(2.5, 0xfacc15, 0.9);
    const rankCaption = this.add
      .text(152, -46, "CLEAR RANK", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#94a3b8"
      })
      .setOrigin(0.5);
    this.clearRankText = this.add
      .text(152, 10, "RANK S", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "32px",
        fontStyle: "bold",
        color: "#facc15",
        stroke: "#020617",
        strokeThickness: 6
      })
      .setOrigin(0.5);
    this.clearPointsText = this.add
      .text(152, 52, "100 / 100 PTS", {
        fontFamily: "'DM Mono', sans-serif",
        fontSize: "12px",
        color: "#cbd5e1"
      })
      .setOrigin(0.5);

    const clearRestartHint = this.add
      .text(0, 142, "按 R 再戰一局", {
        fontFamily: "'Noto Sans TC', 'DM Mono', sans-serif",
        fontSize: "18px",
        fontStyle: "bold",
        color: "#67e8f9",
        stroke: "#083344",
        strokeThickness: 4
      })
      .setOrigin(0.5);

    this.clearContainer.add([
      clearBackdrop,
      clearPanel,
      clearTopAccent,
      clearTitle,
      this.clearStatsText,
      this.clearRankBox,
      rankCaption,
      this.clearRankText,
      this.clearPointsText,
      clearRestartHint
    ]);

    this.onState = (data) => this.handleState(data);
    this.onCombo = (data) => this.handleCombo(data);
    this.onBanner = (data) => this.handleBanner(data);
    this.onGo = (data) => this.handleGo(data);
    this.onClear = (data) => this.handleClear(data);
    this.onReset = () => this.handleReset();

    this.game.events.on("hud:state", this.onState);
    this.game.events.on("hud:combo", this.onCombo);
    this.game.events.on("hud:banner", this.onBanner);
    this.game.events.on("hud:go", this.onGo);
    this.game.events.on("hud:clear", this.onClear);
    this.game.events.on("hud:reset", this.onReset);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.game.events.off("hud:state", this.onState);
      this.game.events.off("hud:combo", this.onCombo);
      this.game.events.off("hud:banner", this.onBanner);
      this.game.events.off("hud:go", this.onGo);
      this.game.events.off("hud:clear", this.onClear);
      this.game.events.off("hud:reset", this.onReset);
    });
  }

  handleState(data) {
    this.targetHp = data.hp;
    const hpRatio = Math.max(0, data.hp / data.maxHp);
    this.hpBar.width = 278 * hpRatio;
    this.hpBar.fillColor = hpRatio > 0.5 ? 0x22c55e : hpRatio > 0.25 ? 0xf59e0b : 0xef4444;
    this.hpText.setText(`${data.hp} / ${data.maxHp}`);
    if (this.portrait) {
      if (data.hp <= 0) this.portrait.setTint(0x64748b);
      else if (data.hp / data.maxHp <= 0.25) this.portrait.setTint(0xfca5a5);
      else this.portrait.clearTint();
    }

    const guardRatio = Math.max(0, data.guard / data.maxGuard);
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
      const ratio = Math.max(0, Math.min(1, this.nunchakuState.remainingMs / this.nunchakuState.durationMs));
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

    this.scoreText.setText(`SCORE ${String(data.score).padStart(6, "0")}`);
    if (data.zone) {
      if (data.boss || data.zone.isBossZone) {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  BOSS`);
      } else if (data.zone.state === "ADVANCING") {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  前進 →`);
      } else {
        this.waveText.setText(`ZONE ${data.zone.id}/${data.zone.total}  剩餘 ${data.zone.remaining}`);
      }
    } else {
      this.waveText.setText(
        data.boss ? `BOSS: ${data.boss.hp}/${data.boss.maxHp}` : `混混 ${data.defeatedGrunts} / ${data.gruntsGoal}`
      );
    }

    if (data.boss) {
      this.bossContainer.setVisible(true);
      this.bossHpBar.width = Math.max(0, 452 * (data.boss.hp / data.boss.maxHp));
      this.bossNameText.setText(data.boss.enraged ? `${data.boss.name} [狂暴]` : data.boss.name);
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

  handleClear(data) {
    this.goContainer.setVisible(false);
    this.bossContainer.setVisible(false);

    const totalSeconds = Math.max(0, Math.floor((data.clearTimeMs || 0) / 1000));
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
    const secs = String(totalSeconds % 60).padStart(2, "0");

    this.clearStatsText.setText([
      `SCORE       ${String(data.score ?? 0).padStart(6, "0")}`,
      `CLEAR TIME  ${mins}:${secs}`,
      `MAX COMBO   ${data.maxCombo ?? 0} HITS`,
      `JUST GUARD  ${data.justGuardCount ?? 0} TIMES`,
      `REMAIN HP   ${data.remainingHp ?? 0} / ${data.maxHp ?? 100}`
    ]);

    const colorHex = data.color || "#facc15";
    const colorInt = Phaser.Display.Color.HexStringToColor(colorHex).color;
    this.clearRankBox.setStrokeStyle(2.5, colorInt, 0.95);
    this.clearRankText.setText(`RANK ${data.grade || "D"}`);
    this.clearRankText.setColor(colorHex);
    this.clearPointsText.setText(`${data.totalPoints ?? 0} / 100 PTS`);

    this.clearContainer.setVisible(true);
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
    this.goContainer.setVisible(false);
    this.bossContainer.setVisible(false);
    this.bannerText.setText("");
    this.comboText.setText("");
    this.comboBarBg.setVisible(false);
    this.comboBar.setVisible(false);
    this.buffContainer.setVisible(false);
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
    this.hpDrainBar.width = 278 * Math.max(0, this.drainHp / 100);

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
    if (this.nunchakuState && this.nunchakuState.remainingMs > 0 && this.nunchakuState.remainingMs <= 5000) {
      this.buffContainer.setAlpha(Math.floor(time / 160) % 2 === 0 ? 0.55 : 1);
    } else {
      this.buffContainer.setAlpha(1);
    }

    // Blinking neon GO! -> indicator when advancing between zones
    if (this.goContainer.visible) {
      this.goContainer.x = GAME_WIDTH - 92 + Math.sin(time * 0.01) * 7;
      this.goContainer.setAlpha(Math.floor(time / 220) % 2 === 0 ? 1 : 0.32);
    }
  }
}

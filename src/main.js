import Phaser from "phaser";
import "./style.css";
import { GAME_HEIGHT, GAME_WIDTH } from "./config/combatConfig.js";
import { AudioSystem } from "./systems/AudioSystem.js";
import { InputManager } from "./systems/InputManager.js";
import { TouchControls } from "./systems/TouchControls.js";
import { TitleScene } from "./scenes/TitleScene.js";
import { StreetScene } from "./scenes/StreetScene.js";
import { UIScene } from "./scenes/UIScene.js";

const audioSystem = new AudioSystem();
let gameRef = null;

const inputManager = new InputManager({
  onGamepadChange: (connected, name) => {
    gameRef?.events?.emit("hud:gamepad", { connected, name });
  },
  onAnyInput: () => {
    audioSystem.unlock();
  }
});

const touchControls = new TouchControls(inputManager, audioSystem);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: "#0b1120",
  pixelArt: true,
  antialias: false,
  input: {
    activePointers: 4
  },
  physics: {
    default: "arcade",
    arcade: { debug: false }
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  scene: [TitleScene, StreetScene, UIScene]
});

gameRef = game;
game.registry.set("audioSystem", audioSystem);
game.registry.set("inputManager", inputManager);
game.registry.set("touchControls", touchControls);

let currentInGameplay = false;
let currentMeter = 0;

function syncTouchControls() {
  touchControls.updateHudState({
    meter: currentMeter,
    inGameplay: currentInGameplay
  });
}

game.events.on("hud:context", (data) => {
  currentInGameplay = Boolean(data?.inGameplay);
  syncTouchControls();
});

game.events.on("hud:state", (data) => {
  if (typeof data?.meter === "number") {
    currentMeter = data.meter;
  }
  syncTouchControls();
});

game.events.on("hud:pause", (data) => {
  if (data?.paused) {
    currentInGameplay = false;
    syncTouchControls();
  }
});

game.events.on("hud:reset", () => {
  currentMeter = 0;
  syncTouchControls();
});

syncTouchControls();

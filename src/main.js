import Phaser from "phaser";
import "./style.css";
import { GAME_HEIGHT, GAME_WIDTH } from "./config/combatConfig.js";
import { AudioSystem } from "./systems/AudioSystem.js";
import { InputManager } from "./systems/InputManager.js";
import { TouchControls } from "./systems/TouchControls.js";
import { ViewportManager } from "./systems/ViewportManager.js";
import { OrientationPrompt } from "./systems/OrientationPrompt.js";
import { TitleScene } from "./scenes/TitleScene.js";
import { StreetScene } from "./scenes/StreetScene.js";
import { UIScene } from "./scenes/UIScene.js";

const audioSystem = new AudioSystem();
let gameRef = null;
let currentInGameplay = false;
let currentMeter = 0;
let pausedByRotatePrompt = false;

const orientationPrompt = new OrientationPrompt({
  onVisibilityChange: (visible) => {
    if (visible && currentInGameplay) {
      pausedByRotatePrompt = true;
      gameRef?.events?.emit("game:togglePause");
    } else if (!visible && pausedByRotatePrompt) {
      pausedByRotatePrompt = false;
      gameRef?.events?.emit("game:resume");
    }
  }
});

const inputManager = new InputManager({
  onGamepadChange: (connected, name, count = 0, names = []) => {
    gameRef?.events?.emit("hud:gamepad", { connected, name, count, names });
  },
  onAnyInput: () => {
    audioSystem.unlock();
    orientationPrompt.tryAutoLockOnGesture();
  }
});

const viewportManager = new ViewportManager({
  containerId: "game",
  gameWidth: GAME_WIDTH,
  gameHeight: GAME_HEIGHT
});
viewportManager.setViewportChangeHandler((info) => {
  orientationPrompt.updateViewport(info);
});
orientationPrompt.updateViewport(viewportManager.getViewportInfo());

const touchControls = new TouchControls(inputManager, audioSystem, {
  onLayoutChange: () => viewportManager.scheduleSync()
});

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
    autoCenter: Phaser.Scale.NO_CENTER
  },
  scene: [TitleScene, StreetScene, UIScene]
});

gameRef = game;
viewportManager.attachGame(game);
game.events.once("ready", () => {
  viewportManager.scheduleSync({ withOrientationSettle: true });
});
game.registry.set("audioSystem", audioSystem);
game.registry.set("inputManager", inputManager);
game.registry.set("touchControls", touchControls);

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
  } else {
    pausedByRotatePrompt = false;
  }
});

game.events.on("hud:reset", () => {
  currentMeter = 0;
  pausedByRotatePrompt = false;
  syncTouchControls();
});

syncTouchControls();

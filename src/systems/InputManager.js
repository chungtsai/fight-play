const PREVENT_DEFAULT_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "Slash",
]);

const SINGLE_KEY_TO_ACTIONS = {
  KeyW: ["up"],
  ArrowUp: ["up"],
  KeyS: ["down"],
  ArrowDown: ["down"],
  KeyA: ["left"],
  ArrowLeft: ["left"],
  KeyD: ["right"],
  ArrowRight: ["right"],
  KeyJ: ["punch"],
  KeyZ: ["punch"],
  KeyK: ["kick"],
  KeyX: ["kick"],
  KeyL: ["guard"],
  KeyC: ["guard"],
  ShiftLeft: ["guard"],
  ShiftRight: ["guard"],
  KeyU: ["ex"],
  KeyQ: ["ex"],
  KeyI: ["super"],
  KeyE: ["super"],
  KeyR: ["restart"],
  Enter: ["confirm"],
  Space: ["confirm"],
  Escape: ["pause"],
  KeyP: ["pause"],
};

const P1_KEY_TO_ACTIONS = {
  KeyW: ["up"],
  KeyS: ["down"],
  KeyA: ["left"],
  KeyD: ["right"],
  KeyJ: ["punch"],
  KeyZ: ["punch"],
  KeyK: ["kick"],
  KeyX: ["kick"],
  KeyL: ["guard"],
  KeyC: ["guard"],
  ShiftLeft: ["guard"],
  KeyU: ["ex"],
  KeyQ: ["ex"],
  KeyI: ["super"],
  KeyE: ["super"],
  KeyR: ["restart"],
  Enter: ["confirm", "dash"],
  Space: ["confirm", "dash"],
  Escape: ["pause"],
  KeyP: ["pause"],
};

const P2_KEY_TO_ACTIONS = {
  ArrowUp: ["up"],
  ArrowDown: ["down"],
  ArrowLeft: ["left"],
  ArrowRight: ["right"],
  Numpad1: ["punch"],
  Comma: ["punch"],
  Numpad2: ["kick"],
  Period: ["kick"],
  Numpad3: ["guard"],
  Slash: ["guard"],
  ShiftRight: ["guard"],
  Numpad4: ["ex"],
  Semicolon: ["ex"],
  Numpad5: ["super"],
  Quote: ["super"],
  Numpad0: ["dash", "confirm"],
  Backslash: ["dash", "confirm"],
  Escape: ["pause"],
  KeyP: ["pause"],
};

const ACTION_KEYS = [
  "punch",
  "kick",
  "guard",
  "ex",
  "super",
  "dash",
  "confirm",
  "pause",
  "restart",
];

const TOUCH_ALLOWED_ACTIONS = new Set([
  "punch",
  "kick",
  "guard",
  "ex",
  "super",
  "dash",
  "pause",
  "confirm",
  "dashLeft",
  "dashRight",
  "restart",
]);

const STICK_DEADZONE = 0.22;
const AXIS_EDGE_THRESHOLD = 0.55;
const DOUBLE_TAP_WINDOW_MS = 240;

const RUMBLE_PRESETS = {
  light: { startDelay: 0, duration: 55, weakMagnitude: 0.25, strongMagnitude: 0.12 },
  medium: { startDelay: 0, duration: 95, weakMagnitude: 0.45, strongMagnitude: 0.3 },
  heavy: { startDelay: 0, duration: 140, weakMagnitude: 0.65, strongMagnitude: 0.55 },
  finisher: { startDelay: 0, duration: 210, weakMagnitude: 0.85, strongMagnitude: 0.85 },
  parry: { startDelay: 0, duration: 110, weakMagnitude: 0.75, strongMagnitude: 0.35 },
  super: { startDelay: 0, duration: 260, weakMagnitude: 0.9, strongMagnitude: 0.95 },
  damage: { startDelay: 0, duration: 150, weakMagnitude: 0.45, strongMagnitude: 0.7 },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isGamepadButtonPressed(button) {
  return Boolean(button && (button.pressed || button.value > 0.5));
}

function createEmptyJustPressed() {
  return {
    punch: false,
    kick: false,
    guard: false,
    ex: false,
    super: false,
    dash: false,
    dashLeft: false,
    dashRight: false,
    left: false,
    right: false,
    up: false,
    down: false,
    confirm: false,
    pause: false,
    restart: false,
  };
}

function createSlotTracker() {
  return {
    queuedActions: new Set(),
    prevActionHeld: {},
    prevDirHeld: { left: false, right: false, up: false, down: false },
    prevKbGpLeft: false,
    prevKbGpRight: false,
    lastTapLeftAt: -Infinity,
    lastTapRightAt: -Infinity,
    state: {
      moveX: 0,
      moveY: 0,
      guardHeld: false,
      justPressed: createEmptyJustPressed(),
      activeSource: "keyboard",
      gamepadConnected: false,
      gamepadName: "",
      gamepadCount: 0,
      gamepadNames: [],
      playerGamepadConnected: false,
    },
  };
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Unified input manager merging keyboard (single or 2P split),
 * dual Web Gamepad API controllers, and virtual touch controls.
 */
export class InputManager {
  constructor(options = {}) {
    this.onGamepadChange =
      typeof options.onGamepadChange === "function" ? options.onGamepadChange : null;
    this.onAnyInput =
      typeof options.onAnyInput === "function" ? options.onAnyInput : null;

    this.keysHeld = new Set();
    this._touchMoveX = 0;
    this._touchMoveY = 0;
    this._touchButtons = new Map();

    this._twoPlayerHumanMode = false;
    this._slots = [createSlotTracker(), createSlotTracker()];

    this._activeSource = "keyboard";
    this._gamepadConnected = false;
    this._gamepadName = "";
    this._gamepadCount = 0;
    this._gamepadNames = [];
    this._lastUpdateNow = null;

    this._onKeyDown = (event) => this._handleKeyDown(event);
    this._onKeyUp = (event) => this._handleKeyUp(event);
    this._onGamepadConnected = () => this._syncGamepadList(true);
    this._onGamepadDisconnected = () => this._syncGamepadList(true);

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("keyup", this._onKeyUp);
      // Release everything when focus is lost: browsers don't deliver keyup events
      // for keys released while the window is unfocused, which left movement stuck.
      this._onFocusLost = () => this.releaseAllInputs();
      this._onVisibility = () => {
        if (document.visibilityState !== "visible") this.releaseAllInputs();
      };
      window.addEventListener("blur", this._onFocusLost);
      document.addEventListener("visibilitychange", this._onVisibility);
      window.addEventListener("gamepadconnected", this._onGamepadConnected);
      window.addEventListener("gamepaddisconnected", this._onGamepadDisconnected);

      this._syncGamepadList(false);
    }
  }

  setTwoPlayerHumanMode(enabled) {
    const next = Boolean(enabled);
    if (this._twoPlayerHumanMode === next) return;
    this._twoPlayerHumanMode = next;
    for (const slot of this._slots) {
      slot.queuedActions.clear();
      slot.prevActionHeld = {};
      slot.prevKbGpLeft = false;
      slot.prevKbGpRight = false;
    }
  }

  isTwoPlayerHumanMode() {
    return this._twoPlayerHumanMode;
  }

  _getKeyMapForSlot(playerIndex) {
    if (!this._twoPlayerHumanMode) {
      return playerIndex === 0 ? SINGLE_KEY_TO_ACTIONS : null;
    }
    return playerIndex === 0 ? P1_KEY_TO_ACTIONS : P2_KEY_TO_ACTIONS;
  }

  _markSource(source, notify = true) {
    this._activeSource = source;
    if (notify) {
      this.onAnyInput?.(source);
    }
  }

  _handleKeyDown(event) {
    const code = event?.code;
    if (!code) return;

    if (PREVENT_DEFAULT_CODES.has(code)) {
      event.preventDefault?.();
    }

    const p1Map = this._getKeyMapForSlot(0);
    const p2Map = this._getKeyMapForSlot(1);
    const mapped0 = p1Map?.[code] || null;
    const mapped1 = p2Map?.[code] || null;
    if (!mapped0 && !mapped1) return;

    if (event.repeat) return;

    if (!this.keysHeld.has(code)) {
      this.keysHeld.add(code);
      if (mapped0) {
        for (const action of mapped0) {
          if (action !== "left" && action !== "right" && action !== "up" && action !== "down") {
            this._slots[0].queuedActions.add(action);
          }
        }
      }
      if (mapped1) {
        for (const action of mapped1) {
          if (action !== "left" && action !== "right" && action !== "up" && action !== "down") {
            this._slots[1].queuedActions.add(action);
          }
        }
      }
    }

    this._markSource("keyboard", true);
  }

  _handleKeyUp(event) {
    const code = event?.code;
    if (!code) return;
    this.keysHeld.delete(code);
    // macOS swallows keyup for keys released while Cmd is held; drop everything on Cmd release
    if (code === "MetaLeft" || code === "MetaRight") {
      this.keysHeld.clear();
    }
  }

  /** Clears every held key / touch input so no direction or button can stay latched. */
  releaseAllInputs() {
    this.keysHeld.clear();
    this._touchMoveX = 0;
    this._touchMoveY = 0;
    this._touchButtons.clear();
    for (const slot of this._slots) {
      slot.queuedActions.clear();
      slot.prevKbGpLeft = false;
      slot.prevKbGpRight = false;
    }
  }

  _getConnectedGamepads() {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      return [];
    }
    try {
      const pads = navigator.getGamepads();
      if (!pads) return [];
      const connected = [];
      for (let i = 0; i < pads.length; i += 1) {
        const gp = pads[i];
        if (gp && gp.connected) {
          connected.push(gp);
        }
      }
      connected.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      return connected;
    } catch {
      return [];
    }
  }

  _syncGamepadList(notify = true) {
    const pads = this._getConnectedGamepads();
    const count = pads.length;
    const names = pads.map((gp) => gp.id || `Gamepad ${gp.index ?? 0}`);
    const primaryName = names[0] || "";
    const connected = count > 0;

    const changed =
      count !== this._gamepadCount ||
      !arraysEqual(names, this._gamepadNames);

    this._gamepadCount = count;
    this._gamepadNames = names;
    this._gamepadConnected = connected;
    this._gamepadName = primaryName;

    for (let i = 0; i < this._slots.length; i += 1) {
      this._slots[i].state.gamepadConnected = connected;
      this._slots[i].state.gamepadName = primaryName;
      this._slots[i].state.gamepadCount = count;
      this._slots[i].state.gamepadNames = names;
      this._slots[i].state.playerGamepadConnected = Boolean(pads[i]);
    }

    if (changed && notify) {
      this.onGamepadChange?.(connected, primaryName, count, names);
    }

    return pads;
  }

  _readKeyboardMoveAndActions(playerIndex) {
    const keyMap = this._getKeyMapForSlot(playerIndex);
    if (!keyMap) {
      return { x: 0, y: 0, heldActions: new Set() };
    }

    let x = 0;
    let y = 0;
    const heldActions = new Set();

    for (const code of this.keysHeld) {
      const mapped = keyMap[code];
      if (!mapped) continue;
      for (const action of mapped) {
        if (action === "left") x -= 1;
        else if (action === "right") x += 1;
        else if (action === "up") y -= 1;
        else if (action === "down") y += 1;
        else heldActions.add(action);
      }
    }

    return { x: clamp(x, -1, 1), y: clamp(y, -1, 1), heldActions };
  }

  _readGamepadInput(gp) {
    const heldActions = new Set();
    if (!gp) {
      return { x: 0, y: 0, heldActions, hasActivity: false };
    }

    const rawX = gp.axes?.[0] ?? 0;
    const rawY = gp.axes?.[1] ?? 0;
    const mag = Math.hypot(rawX, rawY);

    let stickX = 0;
    let stickY = 0;
    if (mag > STICK_DEADZONE) {
      const clampedMag = Math.min(1, mag);
      const rescaled = (clampedMag - STICK_DEADZONE) / (1 - STICK_DEADZONE);
      stickX = (rawX / mag) * rescaled;
      stickY = (rawY / mag) * rescaled;
    }

    const buttons = gp.buttons || [];
    const dpadUp = isGamepadButtonPressed(buttons[12]);
    const dpadDown = isGamepadButtonPressed(buttons[13]);
    const dpadLeft = isGamepadButtonPressed(buttons[14]);
    const dpadRight = isGamepadButtonPressed(buttons[15]);

    const dpadX = (dpadRight ? 1 : 0) - (dpadLeft ? 1 : 0);
    const dpadY = (dpadDown ? 1 : 0) - (dpadUp ? 1 : 0);

    let x = stickX + dpadX;
    let y = stickY + dpadY;
    const moveMag = Math.hypot(x, y);
    if (moveMag > 1) {
      x /= moveMag;
      y /= moveMag;
    }

    const lt = isGamepadButtonPressed(buttons[6]);
    const rt = isGamepadButtonPressed(buttons[7]);
    const lb = isGamepadButtonPressed(buttons[4]);
    const rb = isGamepadButtonPressed(buttons[5]);

    if (isGamepadButtonPressed(buttons[2])) heldActions.add("punch");
    if (isGamepadButtonPressed(buttons[3])) heldActions.add("kick");
    if (isGamepadButtonPressed(buttons[1])) heldActions.add("ex");
    if (isGamepadButtonPressed(buttons[0])) {
      heldActions.add("dash");
      heldActions.add("confirm");
    }
    if (lb || rb || (lt && !rt)) heldActions.add("guard");
    if (rt) heldActions.add("super");
    if (isGamepadButtonPressed(buttons[9])) {
      heldActions.add("pause");
      heldActions.add("confirm");
    }
    if (isGamepadButtonPressed(buttons[8])) heldActions.add("restart");

    const hasActivity = Math.abs(x) > 0.01 || Math.abs(y) > 0.01 || heldActions.size > 0;
    return { x, y, heldActions, hasActivity };
  }

  setTouchMove(x, y) {
    const nx = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
    const ny = Number.isFinite(y) ? clamp(y, -1, 1) : 0;
    const mag = Math.hypot(nx, ny);
    if (mag > 1) {
      this._touchMoveX = nx / mag;
      this._touchMoveY = ny / mag;
    } else {
      this._touchMoveX = nx;
      this._touchMoveY = ny;
    }

    if (Math.hypot(this._touchMoveX, this._touchMoveY) > 0.01) {
      this._markSource("touch", true);
    }
  }

  setTouchButton(action, pressed) {
    if (!TOUCH_ALLOWED_ACTIONS.has(action)) return;
    const isPressed = Boolean(pressed);
    const wasPressed = Boolean(this._touchButtons.get(action));
    this._touchButtons.set(action, isPressed);
    if (isPressed) {
      if (!wasPressed) {
        this._slots[0].queuedActions.add(action);
      }
      this._markSource("touch", true);
    }
  }

  triggerTouchAction(action) {
    if (!TOUCH_ALLOWED_ACTIONS.has(action)) return;
    this._slots[0].queuedActions.add(action);
    this._markSource("touch", true);
  }

  _updateSlot(playerIndex, timestamp, gp) {
    const slot = this._slots[playerIndex];
    const kb = this._readKeyboardMoveAndActions(playerIndex);
    const pad = this._readGamepadInput(gp);

    const justPressed = createEmptyJustPressed();
    let guardHeld = false;
    let newGamepadButton = false;

    for (const action of ACTION_KEYS) {
      const kbHeld = kb.heldActions.has(action);
      const gpHeld = pad.heldActions.has(action);
      const touchHeld = playerIndex === 0 ? Boolean(this._touchButtons.get(action)) : false;
      const held = kbHeld || gpHeld || touchHeld;
      const prevHeld = Boolean(slot.prevActionHeld[action]);
      const queued = slot.queuedActions.has(action);

      justPressed[action] = queued || (held && !prevHeld);
      slot.prevActionHeld[action] = held;

      if (action === "guard") {
        guardHeld = held;
      }
      if (gpHeld && !prevHeld) {
        newGamepadButton = true;
      }
    }

    let kbGpX = kb.x + pad.x;
    let kbGpY = kb.y + pad.y;
    const kbGpMag = Math.hypot(kbGpX, kbGpY);
    if (kbGpMag > 1) {
      kbGpX /= kbGpMag;
      kbGpY /= kbGpMag;
    }

    const kbGpLeft = kbGpX <= -AXIS_EDGE_THRESHOLD;
    const kbGpRight = kbGpX >= AXIS_EDGE_THRESHOLD;

    if (kbGpLeft && !slot.prevKbGpLeft) {
      if (timestamp - slot.lastTapLeftAt <= DOUBLE_TAP_WINDOW_MS) {
        justPressed.dashLeft = true;
        slot.lastTapLeftAt = -Infinity;
      } else {
        slot.lastTapLeftAt = timestamp;
      }
      slot.lastTapRightAt = -Infinity;
    }

    if (kbGpRight && !slot.prevKbGpRight) {
      if (timestamp - slot.lastTapRightAt <= DOUBLE_TAP_WINDOW_MS) {
        justPressed.dashRight = true;
        slot.lastTapRightAt = -Infinity;
      } else {
        slot.lastTapRightAt = timestamp;
      }
      slot.lastTapLeftAt = -Infinity;
    }

    slot.prevKbGpLeft = kbGpLeft;
    slot.prevKbGpRight = kbGpRight;

    if (slot.queuedActions.has("dashLeft")) justPressed.dashLeft = true;
    if (slot.queuedActions.has("dashRight")) justPressed.dashRight = true;

    const touchX = playerIndex === 0 ? this._touchMoveX : 0;
    const touchY = playerIndex === 0 ? this._touchMoveY : 0;
    let moveX = kb.x + pad.x + touchX;
    let moveY = kb.y + pad.y + touchY;
    const moveMag = Math.hypot(moveX, moveY);
    if (moveMag > 1) {
      moveX /= moveMag;
      moveY /= moveMag;
    }
    if (moveX === 0) moveX = 0;
    if (moveY === 0) moveY = 0;

    const dirHeld = {
      left: moveX <= -AXIS_EDGE_THRESHOLD,
      right: moveX >= AXIS_EDGE_THRESHOLD,
      up: moveY <= -AXIS_EDGE_THRESHOLD,
      down: moveY >= AXIS_EDGE_THRESHOLD,
    };

    justPressed.left = dirHeld.left && !slot.prevDirHeld.left;
    justPressed.right = dirHeld.right && !slot.prevDirHeld.right;
    justPressed.up = dirHeld.up && !slot.prevDirHeld.up;
    justPressed.down = dirHeld.down && !slot.prevDirHeld.down;

    const newGamepadDir =
      (pad.x <= -AXIS_EDGE_THRESHOLD ||
        pad.x >= AXIS_EDGE_THRESHOLD ||
        pad.y <= -AXIS_EDGE_THRESHOLD ||
        pad.y >= AXIS_EDGE_THRESHOLD) &&
      (justPressed.left || justPressed.right || justPressed.up || justPressed.down);

    if (pad.hasActivity) {
      this._markSource("gamepad", newGamepadButton || newGamepadDir);
    }

    slot.prevDirHeld = dirHeld;
    slot.queuedActions.clear();

    slot.state = {
      moveX,
      moveY,
      guardHeld,
      justPressed,
      activeSource: this._activeSource,
      gamepadConnected: this._gamepadConnected,
      gamepadName: this._gamepadName,
      gamepadCount: this._gamepadCount,
      gamepadNames: this._gamepadNames,
      playerGamepadConnected: Boolean(gp),
    };

    return slot.state;
  }

  update(now) {
    const timestamp =
      now !== undefined
        ? now
        : typeof performance !== "undefined"
          ? performance.now()
          : Date.now();

    if (this._lastUpdateNow === timestamp) {
      return this._slots[0].state;
    }
    this._lastUpdateNow = timestamp;

    const pads = this._syncGamepadList(true);
    this._updateSlot(0, timestamp, pads[0] || null);
    this._updateSlot(1, timestamp, pads[1] || null);

    return this._slots[0].state;
  }

  getState(playerIndex = 0) {
    return (this._slots[playerIndex] || this._slots[0]).state;
  }

  getGamepadCount() {
    return this._gamepadCount;
  }

  getConnectedGamepadNames() {
    return [...this._gamepadNames];
  }

  rumble(preset = "light", playerIndex = 0) {
    try {
      const pads = this._getConnectedGamepads();
      const gp = pads[playerIndex];
      const actuator = gp?.vibrationActuator;
      if (!actuator || typeof actuator.playEffect !== "function") return;
      const params = RUMBLE_PRESETS[preset] || RUMBLE_PRESETS.light;
      const result = actuator.playEffect("dual-rumble", params);
      if (result && typeof result.catch === "function") {
        result.catch(() => {});
      }
    } catch {
      // Ignore unsupported or blocked haptic vibration errors
    }
  }

  destroy() {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this._onKeyDown);
      window.removeEventListener("keyup", this._onKeyUp);
      window.removeEventListener("gamepadconnected", this._onGamepadConnected);
      window.removeEventListener("gamepaddisconnected", this._onGamepadDisconnected);
      window.removeEventListener("blur", this._onFocusLost);
      document.removeEventListener("visibilitychange", this._onVisibility);
    }
    this.keysHeld.clear();
    this._touchButtons.clear();
    for (const slot of this._slots) {
      slot.queuedActions.clear();
    }
  }
}

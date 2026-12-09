const PREVENT_DEFAULT_CODES = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

const KEY_TO_ACTIONS = {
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

/**
 * Unified input manager merging keyboard, standard Web Gamepad API, and virtual touch controls.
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
    this._queuedActions = new Set();

    this._prevActionHeld = {};
    this._prevDirHeld = { left: false, right: false, up: false, down: false };
    this._prevKbGpLeft = false;
    this._prevKbGpRight = false;
    this._lastTapLeftAt = -Infinity;
    this._lastTapRightAt = -Infinity;

    this._activeSource = "keyboard";
    this._gamepadConnected = false;
    this._gamepadName = "";
    this._lastUpdateNow = null;

    this._state = {
      moveX: 0,
      moveY: 0,
      guardHeld: false,
      justPressed: createEmptyJustPressed(),
      activeSource: this._activeSource,
      gamepadConnected: false,
      gamepadName: "",
    };

    this._onKeyDown = (event) => this._handleKeyDown(event);
    this._onKeyUp = (event) => this._handleKeyUp(event);
    this._onGamepadConnected = (event) => this._handleGamepadConnected(event);
    this._onGamepadDisconnected = () => this._handleGamepadDisconnected();

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this._onKeyDown);
      window.addEventListener("keyup", this._onKeyUp);
      window.addEventListener("gamepadconnected", this._onGamepadConnected);
      window.addEventListener("gamepaddisconnected", this._onGamepadDisconnected);

      const initialGp = this._findConnectedGamepad();
      if (initialGp) {
        this._gamepadConnected = true;
        this._gamepadName = initialGp.id || "Gamepad";
        this._state.gamepadConnected = true;
        this._state.gamepadName = this._gamepadName;
      }
    }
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

    const mapped = KEY_TO_ACTIONS[code];
    if (!mapped) return;

    if (event.repeat) return;

    if (!this.keysHeld.has(code)) {
      this.keysHeld.add(code);
      for (const action of mapped) {
        if (action !== "left" && action !== "right" && action !== "up" && action !== "down") {
          this._queuedActions.add(action);
        }
      }
    }

    this._markSource("keyboard", true);
  }

  _handleKeyUp(event) {
    const code = event?.code;
    if (!code) return;
    this.keysHeld.delete(code);
  }

  _handleGamepadConnected(event) {
    const gp = event?.gamepad;
    this._gamepadConnected = true;
    this._gamepadName = gp?.id || "Gamepad";
    this._state.gamepadConnected = true;
    this._state.gamepadName = this._gamepadName;
    this.onGamepadChange?.(true, this._gamepadName);
  }

  _handleGamepadDisconnected() {
    const remaining = this._findConnectedGamepad();
    this._gamepadConnected = Boolean(remaining);
    this._gamepadName = remaining ? remaining.id || "Gamepad" : "";
    this._state.gamepadConnected = this._gamepadConnected;
    this._state.gamepadName = this._gamepadName;
    this.onGamepadChange?.(this._gamepadConnected, this._gamepadName);
  }

  _findConnectedGamepad() {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      return null;
    }
    try {
      const pads = navigator.getGamepads();
      if (!pads) return null;
      for (let i = 0; i < pads.length; i += 1) {
        const gp = pads[i];
        if (gp && gp.connected) return gp;
      }
    } catch {
      return null;
    }
    return null;
  }

  _readKeyboardMoveAndActions() {
    let x = 0;
    let y = 0;
    const heldActions = new Set();

    for (const code of this.keysHeld) {
      const mapped = KEY_TO_ACTIONS[code];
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
        this._queuedActions.add(action);
      }
      this._markSource("touch", true);
    }
  }

  triggerTouchAction(action) {
    if (!TOUCH_ALLOWED_ACTIONS.has(action)) return;
    this._queuedActions.add(action);
    this._markSource("touch", true);
  }

  update(now) {
    const timestamp =
      now !== undefined
        ? now
        : typeof performance !== "undefined"
          ? performance.now()
          : Date.now();

    if (this._lastUpdateNow === timestamp) {
      return this._state;
    }
    this._lastUpdateNow = timestamp;

    const gp = this._findConnectedGamepad();
    const gpNowConnected = Boolean(gp);
    const gpNowName = gp ? gp.id || "Gamepad" : "";
    if (gpNowConnected !== this._gamepadConnected || gpNowName !== this._gamepadName) {
      this._gamepadConnected = gpNowConnected;
      this._gamepadName = gpNowName;
      this.onGamepadChange?.(gpNowConnected, gpNowName);
    }

    const kb = this._readKeyboardMoveAndActions();
    const pad = this._readGamepadInput(gp);

    const justPressed = createEmptyJustPressed();
    let guardHeld = false;
    let newGamepadButton = false;

    for (const action of ACTION_KEYS) {
      const kbHeld = kb.heldActions.has(action);
      const gpHeld = pad.heldActions.has(action);
      const touchHeld = Boolean(this._touchButtons.get(action));
      const held = kbHeld || gpHeld || touchHeld;
      const prevHeld = Boolean(this._prevActionHeld[action]);
      const queued = this._queuedActions.has(action);

      justPressed[action] = queued || (held && !prevHeld);
      this._prevActionHeld[action] = held;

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

    if (kbGpLeft && !this._prevKbGpLeft) {
      if (timestamp - this._lastTapLeftAt <= DOUBLE_TAP_WINDOW_MS) {
        justPressed.dashLeft = true;
        this._lastTapLeftAt = -Infinity;
      } else {
        this._lastTapLeftAt = timestamp;
      }
      this._lastTapRightAt = -Infinity;
    }

    if (kbGpRight && !this._prevKbGpRight) {
      if (timestamp - this._lastTapRightAt <= DOUBLE_TAP_WINDOW_MS) {
        justPressed.dashRight = true;
        this._lastTapRightAt = -Infinity;
      } else {
        this._lastTapRightAt = timestamp;
      }
      this._lastTapLeftAt = -Infinity;
    }

    this._prevKbGpLeft = kbGpLeft;
    this._prevKbGpRight = kbGpRight;

    if (this._queuedActions.has("dashLeft")) justPressed.dashLeft = true;
    if (this._queuedActions.has("dashRight")) justPressed.dashRight = true;

    let moveX = kb.x + pad.x + this._touchMoveX;
    let moveY = kb.y + pad.y + this._touchMoveY;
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

    justPressed.left = dirHeld.left && !this._prevDirHeld.left;
    justPressed.right = dirHeld.right && !this._prevDirHeld.right;
    justPressed.up = dirHeld.up && !this._prevDirHeld.up;
    justPressed.down = dirHeld.down && !this._prevDirHeld.down;

    const newGamepadDir =
      (pad.x <= -AXIS_EDGE_THRESHOLD || pad.x >= AXIS_EDGE_THRESHOLD || pad.y <= -AXIS_EDGE_THRESHOLD || pad.y >= AXIS_EDGE_THRESHOLD) &&
      (justPressed.left || justPressed.right || justPressed.up || justPressed.down);

    if (pad.hasActivity) {
      this._markSource("gamepad", newGamepadButton || newGamepadDir);
    }

    this._prevDirHeld = dirHeld;
    this._queuedActions.clear();

    this._state = {
      moveX,
      moveY,
      guardHeld,
      justPressed,
      activeSource: this._activeSource,
      gamepadConnected: this._gamepadConnected,
      gamepadName: this._gamepadName,
    };

    return this._state;
  }

  getState() {
    return this._state;
  }

  rumble(preset = "light") {
    try {
      const gp = this._findConnectedGamepad();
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
    }
    this.keysHeld.clear();
    this._touchButtons.clear();
    this._queuedActions.clear();
  }
}

const STORAGE_KEY = "streetBrawler.touchControls";
const STICK_MAX_RADIUS = 46;
const STICK_DEADZONE = 0.15;
const FLICK_THRESHOLD = 0.72;
const FLICK_RESET_THRESHOLD = 0.45;
const FLICK_WINDOW_MS = 260;

const ACTION_BUTTONS = [
  { action: "punch", label: "拳", className: "tc-btn-punch" },
  { action: "kick", label: "踢", className: "tc-btn-kick" },
  { action: "guard", label: "防", className: "tc-btn-guard" },
  { action: "dash", label: "衝", className: "tc-btn-dash" },
  { action: "ex", label: "EX", className: "tc-btn-ex" },
  { action: "super", label: "MAX", className: "tc-btn-super" },
];

function detectTouchCapability() {
  if (typeof window === "undefined") return false;
  const coarsePointer = Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const maxTouch = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
  return coarsePointer || maxTouch;
}

function readStoredVisibility(fallback) {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === "on") return true;
    if (raw === "off") return false;
  } catch {
    // Ignore storage access errors
  }
  return fallback;
}

function writeStoredVisibility(visible) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, visible ? "on" : "off");
  } catch {
    // Ignore storage access errors
  }
}

function applyNoSelectStyles(el) {
  el.style.touchAction = "none";
  el.style.userSelect = "none";
  el.style.webkitUserSelect = "none";
}

/**
 * Mobile and tablet virtual joystick + multi-touch arcade button overlay.
 */
export class TouchControls {
  constructor(inputManager, audioSystem = null, options = {}) {
    this.inputManager = inputManager;
    this.audioSystem = audioSystem;
    this.options = options;

    this._visible = readStoredVisibility(detectTouchCapability());
    this._inGameplay = false;
    this._isCurrentlyShown = false;
    this._meter = 0;

    this._stickPointerId = null;
    this._stickCenter = { x: 0, y: 0 };
    this._stickMaxRadius = STICK_MAX_RADIUS;
    this._flickDir = 0;
    this._lastFlickLeftAt = -Infinity;
    this._lastFlickRightAt = -Infinity;

    this._buttonPointers = new Map();
    this._cleanups = [];

    this.root = null;
    this._createdRoot = false;
    this._stickZone = null;
    this._stickBase = null;
    this._stickKnob = null;
    this._exButton = null;
    this._superButton = null;
    this._allButtons = [];

    if (typeof document !== "undefined") {
      this._mount();
      this._syncVisibility();
    }
  }

  _mount() {
    let root = document.getElementById("touch-controls");
    if (!root) {
      root = document.createElement("div");
      root.id = "touch-controls";
      root.className = "touch-controls";
      document.body.appendChild(root);
      this._createdRoot = true;
    } else {
      root.classList.add("touch-controls");
      root.innerHTML = "";
    }

    this.root = root;
    applyNoSelectStyles(root);

    const preventContextMenu = (event) => event.preventDefault();
    root.addEventListener("contextmenu", preventContextMenu);
    this._cleanups.push(() => root.removeEventListener("contextmenu", preventContextMenu));

    // Top-right / utility pause pill
    const pauseBtn = document.createElement("button");
    pauseBtn.type = "button";
    pauseBtn.className = "tc-btn tc-btn-pause";
    pauseBtn.dataset.action = "pause";
    pauseBtn.textContent = "暫停";
    pauseBtn.setAttribute("aria-label", "暫停遊戲");
    applyNoSelectStyles(pauseBtn);
    root.appendChild(pauseBtn);
    this._allButtons.push(pauseBtn);

    // Left virtual analog joystick zone
    const stickZone = document.createElement("div");
    stickZone.className = "tc-stick-zone";
    applyNoSelectStyles(stickZone);

    const stickBase = document.createElement("div");
    stickBase.className = "tc-stick-base";
    applyNoSelectStyles(stickBase);

    const stickKnob = document.createElement("div");
    stickKnob.className = "tc-stick-knob";
    applyNoSelectStyles(stickKnob);

    stickBase.appendChild(stickKnob);
    stickZone.appendChild(stickBase);
    root.appendChild(stickZone);

    this._stickZone = stickZone;
    this._stickBase = stickBase;
    this._stickKnob = stickKnob;

    // Right multi-touch arcade buttons zone
    const actionsZone = document.createElement("div");
    actionsZone.className = "tc-actions";
    applyNoSelectStyles(actionsZone);

    for (const def of ACTION_BUTTONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `tc-btn ${def.className}`;
      btn.dataset.action = def.action;
      btn.textContent = def.label;
      btn.setAttribute("aria-label", def.label);
      applyNoSelectStyles(btn);
      actionsZone.appendChild(btn);
      this._allButtons.push(btn);

      if (def.action === "ex") this._exButton = btn;
      if (def.action === "super") this._superButton = btn;
    }

    root.appendChild(actionsZone);

    this._bindStickEvents(stickZone);
    for (const btn of this._allButtons) {
      this._bindButtonEvents(btn);
    }
  }

  _bindStickEvents(stickZone) {
    const onPointerDown = (event) => {
      // A new touch on the stick always takes over. If a previous release event was lost
      // (finger slid off-screen, OS gesture, app switch) the old pointer would otherwise
      // keep the stick locked in its last direction forever.
      if (this._stickPointerId !== null && this._stickPointerId !== event.pointerId) {
        this._resetStick();
      }
      event.preventDefault?.();
      this.audioSystem?.unlock?.();

      this._stickPointerId = event.pointerId;
      try {
        stickZone.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignore synthetic or unsupported pointer capture errors
      }

      const rect = this._stickBase?.getBoundingClientRect?.();
      if (rect && rect.width > 0 && rect.height > 0) {
        this._stickCenter = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
        this._stickMaxRadius = Math.max(28, Math.min(STICK_MAX_RADIUS, rect.width * 0.38));
      } else {
        this._stickCenter = { x: event.clientX, y: event.clientY };
        this._stickMaxRadius = STICK_MAX_RADIUS;
      }

      stickZone.classList.add("is-active");
      this._stickBase?.classList.add("is-active");
      this._updateStick(event.clientX, event.clientY);
    };

    const onPointerMove = (event) => {
      if (event.pointerId !== this._stickPointerId) return;
      event.preventDefault?.();
      this._updateStick(event.clientX, event.clientY);
    };

    const onPointerEnd = (event) => {
      if (event.pointerId !== this._stickPointerId) return;
      event.preventDefault?.();
      this._resetStick();
    };

    stickZone.addEventListener("pointerdown", onPointerDown);
    stickZone.addEventListener("pointermove", onPointerMove);
    stickZone.addEventListener("pointerup", onPointerEnd);
    stickZone.addEventListener("pointercancel", onPointerEnd);
    stickZone.addEventListener("lostpointercapture", onPointerEnd);

    // Safety nets for release events that never reach the stick zone
    const onWindowPointerEnd = (event) => {
      if (this._stickPointerId !== null && event.pointerId === this._stickPointerId) {
        this._resetStick();
      }
    };
    const onWindowTouchEnd = (event) => {
      if (this._stickPointerId === null) return;
      const touches = event.touches || [];
      if (touches.length === 0) {
        this._resetAllInputs();
        return;
      }
      const rect = stickZone.getBoundingClientRect();
      const margin = 80; // finger may legitimately drift outside the zone while steering
      const stillOnStick = Array.from(touches).some(
        (t) =>
          t.clientX >= rect.left - margin &&
          t.clientX <= rect.right + margin &&
          t.clientY >= rect.top - margin &&
          t.clientY <= rect.bottom + margin
      );
      if (!stillOnStick) {
        this._resetStick();
      }
    };
    const onFocusLost = () => this._resetAllInputs();
    const onVisibility = () => {
      if (document.visibilityState !== "visible") this._resetAllInputs();
    };
    window.addEventListener("pointerup", onWindowPointerEnd, true);
    window.addEventListener("pointercancel", onWindowPointerEnd, true);
    window.addEventListener("touchend", onWindowTouchEnd, true);
    window.addEventListener("touchcancel", onWindowTouchEnd, true);
    window.addEventListener("blur", onFocusLost);
    window.addEventListener("pagehide", onFocusLost);
    document.addEventListener("visibilitychange", onVisibility);

    this._cleanups.push(() => {
      window.removeEventListener("pointerup", onWindowPointerEnd, true);
      window.removeEventListener("pointercancel", onWindowPointerEnd, true);
      window.removeEventListener("touchend", onWindowTouchEnd, true);
      window.removeEventListener("touchcancel", onWindowTouchEnd, true);
      window.removeEventListener("blur", onFocusLost);
      window.removeEventListener("pagehide", onFocusLost);
      document.removeEventListener("visibilitychange", onVisibility);
      stickZone.removeEventListener("pointerdown", onPointerDown);
      stickZone.removeEventListener("pointermove", onPointerMove);
      stickZone.removeEventListener("pointerup", onPointerEnd);
      stickZone.removeEventListener("pointercancel", onPointerEnd);
      stickZone.removeEventListener("lostpointercapture", onPointerEnd);
    });
  }

  _updateStick(clientX, clientY) {
    const maxRadius = this._stickMaxRadius || STICK_MAX_RADIUS;
    const dx = clientX - this._stickCenter.x;
    const dy = clientY - this._stickCenter.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxRadius, dist);
    const angle = dist > 0 ? Math.atan2(dy, dx) : 0;

    const knobX = dist > 0 ? Math.cos(angle) * clampedDist : 0;
    const knobY = dist > 0 ? Math.sin(angle) * clampedDist : 0;
    if (this._stickKnob) {
      this._stickKnob.style.transform = `translate(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px)`;
    }

    const normDist = clampedDist / maxRadius;
    let normX = 0;
    let normY = 0;
    if (normDist > STICK_DEADZONE) {
      const rescaled = (normDist - STICK_DEADZONE) / (1 - STICK_DEADZONE);
      normX = Math.cos(angle) * rescaled;
      normY = Math.sin(angle) * rescaled;
    }

    this.inputManager?.setTouchMove?.(normX, normY);

    if (Math.abs(normX) > FLICK_THRESHOLD) {
      const dir = normX < 0 ? -1 : 1;
      if (this._flickDir !== dir) {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        const lastAt = dir < 0 ? this._lastFlickLeftAt : this._lastFlickRightAt;
        if (now - lastAt <= FLICK_WINDOW_MS) {
          this.inputManager?.triggerTouchAction?.(dir < 0 ? "dashLeft" : "dashRight");
          this._lastFlickLeftAt = -Infinity;
          this._lastFlickRightAt = -Infinity;
        } else if (dir < 0) {
          this._lastFlickLeftAt = now;
          this._lastFlickRightAt = -Infinity;
        } else {
          this._lastFlickRightAt = now;
          this._lastFlickLeftAt = -Infinity;
        }
        this._flickDir = dir;
      }
    } else if (Math.abs(normX) < FLICK_RESET_THRESHOLD) {
      this._flickDir = 0;
    }
  }

  _resetStick() {
    this._stickPointerId = null;
    this._flickDir = 0;
    this._stickZone?.classList.remove("is-active");
    this._stickBase?.classList.remove("is-active");
    if (this._stickKnob) {
      this._stickKnob.style.transform = "translate(0px, 0px)";
    }
    this.inputManager?.setTouchMove?.(0, 0);
  }

  _bindButtonEvents(btn) {
    const action = btn.dataset.action;

    const onPointerDown = (event) => {
      event.preventDefault?.();
      this.audioSystem?.unlock?.();

      if (this._buttonPointers.has(btn)) return;
      this._buttonPointers.set(btn, event.pointerId);

      try {
        btn.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignore synthetic or unsupported pointer capture errors
      }

      btn.classList.add("is-pressed");

      if (action === "pause") {
        this.inputManager?.triggerTouchAction?.("pause");
      } else {
        this.inputManager?.setTouchButton?.(action, true);
      }
    };

    const onPointerEnd = (event) => {
      if (this._buttonPointers.get(btn) !== event.pointerId) return;
      event.preventDefault?.();
      this._releaseButton(btn);
    };

    btn.addEventListener("pointerdown", onPointerDown);
    btn.addEventListener("pointerup", onPointerEnd);
    btn.addEventListener("pointercancel", onPointerEnd);
    btn.addEventListener("lostpointercapture", onPointerEnd);

    this._cleanups.push(() => {
      btn.removeEventListener("pointerdown", onPointerDown);
      btn.removeEventListener("pointerup", onPointerEnd);
      btn.removeEventListener("pointercancel", onPointerEnd);
      btn.removeEventListener("lostpointercapture", onPointerEnd);
    });
  }

  _releaseButton(btn) {
    this._buttonPointers.delete(btn);
    btn.classList.remove("is-pressed");
    const action = btn.dataset.action;
    if (action && action !== "pause") {
      this.inputManager?.setTouchButton?.(action, false);
    }
  }

  _resetAllInputs() {
    this._resetStick();
    for (const btn of Array.from(this._buttonPointers.keys())) {
      this._releaseButton(btn);
    }
  }

  _syncVisibility() {
    if (!this.root) return;
    const prevShown = this._isCurrentlyShown;
    const shown = Boolean(this._visible && this._inGameplay);
    this.root.classList.toggle("is-visible", shown);
    this.root.setAttribute("aria-hidden", shown ? "false" : "true");

    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("touch-controls-active", shown);
    }

    if (shown !== prevShown) {
      this._isCurrentlyShown = shown;
      this.options.onLayoutChange?.(shown);
    }
  }

  isVisible() {
    return this._visible;
  }

  setVisible(bool) {
    this._visible = Boolean(bool);
    writeStoredVisibility(this._visible);
    if (!this._visible) {
      this._resetAllInputs();
    }
    this._syncVisibility();
    return this._visible;
  }

  toggle() {
    return this.setVisible(!this._visible);
  }

  updateHudState({ meter = 0, inGameplay = false } = {}) {
    this._meter = meter;
    const nextInGameplay = Boolean(inGameplay);
    if (!nextInGameplay && this._inGameplay) {
      this._resetAllInputs();
    }
    this._inGameplay = nextInGameplay;

    if (this._exButton) {
      this._exButton.classList.toggle("is-ready", meter >= 100);
    }
    if (this._superButton) {
      this._superButton.classList.toggle("is-ready", meter >= 200);
    }

    this._syncVisibility();
  }

  destroy() {
    this._resetAllInputs();
    for (const cleanup of this._cleanups) {
      cleanup();
    }
    this._cleanups = [];
    this._allButtons = [];
    this._buttonPointers.clear();

    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("touch-controls-active");
    }
    this._isCurrentlyShown = false;

    if (this.root) {
      if (this._createdRoot && this.root.parentNode) {
        this.root.parentNode.removeChild(this.root);
      } else {
        this.root.innerHTML = "";
        this.root.classList.remove("is-visible");
      }
    }
    this.root = null;
  }
}

const IMMERSIVE_MEDIA_QUERY = "(pointer: coarse), (max-width: 900px), (max-height: 640px)";

/**
 * Detect iPhone, iPad, iPod, and iPadOS desktop-class Safari (reports Macintosh with touch points).
 * @param {Navigator | null} nav
 * @returns {boolean}
 */
export function isAppleMobileDevice(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav) return false;
  const ua = String(nav.userAgent || "");
  if (/iPhone|iPad|iPod/i.test(ua)) return true;

  const platform = String(nav.platform || "");
  const maxTouchPoints = Number(nav.maxTouchPoints) || 0;
  return (/Macintosh/i.test(ua) || platform === "MacIntel") && maxTouchPoints > 1;
}

/**
 * Compute the usable CSS viewport dimensions using visualViewport when not pinch-zoomed.
 * @param {Window | null} win
 * @returns {{ width: number, height: number }}
 */
export function computeVisualViewportSize(win = typeof window !== "undefined" ? window : null) {
  if (!win) return { width: 1, height: 1 };
  const vv = win.visualViewport;
  const useVisualViewport = Boolean(
    vv &&
      Number.isFinite(vv.width) &&
      Number.isFinite(vv.height) &&
      vv.width > 0 &&
      vv.height > 0 &&
      (!Number.isFinite(vv.scale) || vv.scale <= 1.02)
  );

  const rawW = useVisualViewport ? vv.width : win.innerWidth || 1;
  const rawH = useVisualViewport ? vv.height : win.innerHeight || 1;

  return {
    width: Math.max(1, Math.round(rawW)),
    height: Math.max(1, Math.round(rawH))
  };
}

/**
 * Compute integer canvas dimensions that fit inside containerWidth x containerHeight
 * while preserving the target aspect ratio without cropping.
 * @param {number} containerWidth
 * @param {number} containerHeight
 * @param {number} gameWidth
 * @param {number} gameHeight
 * @returns {{ width: number, height: number }}
 */
export function computeFitCanvasSize(
  containerWidth,
  containerHeight,
  gameWidth = 960,
  gameHeight = 540
) {
  if (
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    gameWidth <= 0 ||
    gameHeight <= 0
  ) {
    return { width: 0, height: 0 };
  }

  const scale = Math.min(containerWidth / gameWidth, containerHeight / gameHeight);
  return {
    width: Math.max(1, Math.floor(gameWidth * scale)),
    height: Math.max(1, Math.floor(gameHeight * scale))
  };
}

/**
 * Determine whether the rotate-to-landscape prompt should be shown.
 * Desktop narrow windows (non-iOS and non-coarse pointer) never trigger the prompt.
 */
export function shouldShowRotatePrompt({
  isIOS = false,
  isCoarsePointer = false,
  width = 0,
  height = 0,
  dismissed = false
} = {}) {
  if (dismissed || width <= 0 || height <= 0 || height <= width) {
    return false;
  }
  return Boolean(isIOS || isCoarsePointer);
}

/**
 * Check whether the browser supports Screen Orientation API locking.
 */
export function canLockLandscapeOrientation(win = typeof window !== "undefined" ? window : null) {
  return Boolean(win && typeof win.screen?.orientation?.lock === "function");
}

/**
 * Best-effort attempt to lock screen orientation to landscape via Screen Orientation API.
 * Optionally requests fullscreen first (required by some Android browsers).
 * Never throws; returns a status object describing the outcome.
 */
export async function tryLockLandscape({
  win = typeof window !== "undefined" ? window : null,
  doc = typeof document !== "undefined" ? document : null,
  requestFullscreen = false
} = {}) {
  if (!canLockLandscapeOrientation(win)) {
    return { locked: false, reason: "unsupported" };
  }

  try {
    if (requestFullscreen && doc?.documentElement) {
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
      if (!fsEl) {
        const reqFs =
          doc.documentElement.requestFullscreen || doc.documentElement.webkitRequestFullscreen;
        if (typeof reqFs === "function") {
          await reqFs.call(doc.documentElement);
        }
      }
    }
    await win.screen.orientation.lock("landscape");
    return { locked: true, reason: "locked" };
  } catch (err) {
    return { locked: false, reason: err?.name || "failed" };
  }
}

/**
 * Synchronizes dynamic iOS/iPadOS visual viewport dimensions, orientation classes,
 * gesture zoom prevention, and Phaser ScaleManager parent bounds.
 */
export class ViewportManager {
  constructor({
    containerId = "game",
    game = null,
    gameWidth = 960,
    gameHeight = 540,
    onViewportChange = null
  } = {}) {
    this.containerId = containerId;
    this.game = game;
    this.gameWidth = gameWidth;
    this.gameHeight = gameHeight;
    this.onViewportChange = typeof onViewportChange === "function" ? onViewportChange : null;

    this.isIOS = isAppleMobileDevice();
    this._lastParentW = 0;
    this._lastParentH = 0;
    this._lastViewportInfo = {
      width: 0,
      height: 0,
      isPortrait: false,
      isIOS: this.isIOS,
      isCoarsePointer: false
    };
    this._rafId = null;
    this._settleTimers = [];
    this._cleanups = [];
    this._resizeObserver = null;

    if (typeof window !== "undefined" && typeof document !== "undefined") {
      this._bindEvents();
      this.sync();
    }
  }

  setViewportChangeHandler(fn) {
    this.onViewportChange = typeof fn === "function" ? fn : null;
  }

  getViewportInfo() {
    return { ...this._lastViewportInfo };
  }

  _bindEvents() {
    const onResize = () => this.scheduleSync();
    const onOrientationOrShow = () => this.scheduleSync({ withOrientationSettle: true });

    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrientationOrShow);
    window.addEventListener("pageshow", onOrientationOrShow);
    this._cleanups.push(() => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrientationOrShow);
      window.removeEventListener("pageshow", onOrientationOrShow);
    });

    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", onResize);
      window.visualViewport.addEventListener("scroll", onResize);
      this._cleanups.push(() => {
        window.visualViewport?.removeEventListener("resize", onResize);
        window.visualViewport?.removeEventListener("scroll", onResize);
      });
    }

    const container = document.getElementById(this.containerId);
    if (container && typeof ResizeObserver !== "undefined") {
      this._resizeObserver = new ResizeObserver(() => {
        this.syncGameScale();
      });
      this._resizeObserver.observe(container);
    }

    const preventGesture = (event) => {
      event.preventDefault();
    };
    const gestureTargets = [container, document.getElementById("touch-controls")].filter(Boolean);
    for (const target of gestureTargets) {
      for (const evtName of ["gesturestart", "gesturechange", "gestureend"]) {
        target.addEventListener(evtName, preventGesture, { passive: false });
        this._cleanups.push(() => {
          target.removeEventListener(evtName, preventGesture);
        });
      }
    }
  }

  /**
   * Attach the Phaser.Game instance once created and trigger an initial settled sync.
   * @param {import("phaser").Game} game
   */
  attachGame(game) {
    this.game = game;
    this._lastParentW = 0;
    this._lastParentH = 0;
    this.scheduleSync({ withOrientationSettle: true });
  }

  /**
   * Update viewport CSS variables, device/orientation classes, scroll lock, and Phaser scale.
   */
  sync() {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const root = document.documentElement;
    root.classList.toggle("is-ios-device", this.isIOS);

    const { width, height } = computeVisualViewportSize(window);
    root.style.setProperty("--app-width", `${width}px`);
    root.style.setProperty("--app-height", `${height}px`);

    const isPortraitLayout = height >= width;
    root.classList.toggle("is-portrait", isPortraitLayout);
    root.classList.toggle("is-landscape", !isPortraitLayout);

    const isCoarsePointer = Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
    const isImmersive =
      this.isIOS || Boolean(window.matchMedia?.(IMMERSIVE_MEDIA_QUERY)?.matches);
    if (isImmersive && (window.scrollX !== 0 || window.scrollY !== 0)) {
      window.scrollTo(0, 0);
    }

    this.syncGameScale();

    this._lastViewportInfo = {
      width,
      height,
      isPortrait: height > width,
      isIOS: this.isIOS,
      isCoarsePointer
    };
    this.onViewportChange?.(this._lastViewportInfo);
  }

  /**
   * Measure the game container and update Phaser's parent size & input hit bounds.
   * @param {boolean} force
   */
  syncGameScale(force = false) {
    if (typeof document === "undefined") return;
    const container = document.getElementById(this.containerId);
    if (!container || !this.game?.scale?.canvas) return;

    const rect = container.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w <= 0 || h <= 0) return;

    if (force || w !== this._lastParentW || h !== this._lastParentH) {
      this._lastParentW = w;
      this._lastParentH = h;
      this.game.scale.setParentSize(w, h);
    }

    this.game.scale.updateBounds();
  }

  /**
   * Coalesce sync work onto the next animation frame, optionally with iOS rotation settle ticks.
   * @param {{ withOrientationSettle?: boolean }} options
   */
  scheduleSync({ withOrientationSettle = false } = {}) {
    if (typeof window === "undefined") return;

    if (this._rafId !== null && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }

    if (typeof window.requestAnimationFrame === "function") {
      this._rafId = window.requestAnimationFrame(() => {
        this._rafId = null;
        this.sync();
      });
    } else {
      this.sync();
    }

    if (withOrientationSettle) {
      for (const timerId of this._settleTimers) {
        clearTimeout(timerId);
      }
      this._settleTimers = [120, 350].map((delayMs) =>
        setTimeout(() => {
          this.sync();
        }, delayMs)
      );
    }
  }

  destroy() {
    if (this._rafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame?.(this._rafId);
      this._rafId = null;
    }

    for (const timerId of this._settleTimers) {
      clearTimeout(timerId);
    }
    this._settleTimers = [];

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }

    for (const cleanup of this._cleanups) {
      cleanup();
    }
    this._cleanups = [];
  }
}

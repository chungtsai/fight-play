import {
  canLockLandscapeOrientation,
  isAppleMobileDevice,
  shouldShowRotatePrompt,
  tryLockLandscape
} from "./ViewportManager.js";

/**
 * Manages the portrait rotate-to-landscape prompt overlay and progressive
 * Screen Orientation API auto-lock for supported mobile browsers/PWAs.
 */
export class OrientationPrompt {
  constructor(options = {}) {
    this.options = options;
    this.rootId = options.rootId || "rotate-overlay";

    this._dismissed = false;
    this._visible = false;
    this._autoLockAttempted = false;
    this._cleanups = [];

    this.root = null;
    this._createdRoot = false;
    this._iosTip = null;
    this._statusEl = null;
    this._autoRotateBtn = null;
    this._dismissBtn = null;

    if (typeof document !== "undefined") {
      this._mount();
    }
  }

  _mount() {
    let root = document.getElementById(this.rootId);
    if (!root) {
      root = document.createElement("div");
      root.id = this.rootId;
      root.className = "rotate-overlay";
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-modal", "true");
      root.setAttribute("aria-hidden", "true");
      root.setAttribute("aria-labelledby", "rotate-overlay-title");
      document.body.appendChild(root);
      this._createdRoot = true;
    } else {
      root.classList.add("rotate-overlay");
      root.innerHTML = "";
    }

    this.root = root;

    const card = document.createElement("div");
    card.className = "ro-card";

    const iconWrap = document.createElement("div");
    iconWrap.className = "ro-icon-wrap";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = `
      <svg class="ro-device-svg" viewBox="0 0 64 64" width="60" height="60" fill="none">
        <rect x="20" y="10" width="24" height="44" rx="5" stroke="#22d3ee" stroke-width="2.5" fill="rgba(15, 23, 42, 0.9)"/>
        <line x1="29" y1="15" x2="35" y2="15" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="48" r="2" fill="#22d3ee"/>
        <path d="M12 24 C10 15, 16 9, 24 8" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round"/>
        <path d="M10 21 L12 25 L16 22" stroke="#fb923c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `;

    const eyebrow = document.createElement("p");
    eyebrow.className = "ro-eyebrow";
    eyebrow.textContent = "LANDSCAPE RECOMMENDED";

    const title = document.createElement("h2");
    title.id = "rotate-overlay-title";
    title.className = "ro-title";
    title.textContent = "請將裝置橫放遊玩";

    const desc = document.createElement("p");
    desc.className = "ro-desc";
    desc.textContent = "本遊戲為 16:9 橫向街機格鬥畫面，橫放螢幕可獲得更大視野與更佳操作手感。";

    const iosTip = document.createElement("p");
    iosTip.className = "ro-ios-tip";
    iosTip.textContent = "若畫面未自動旋轉，請於「控制中心」確認已關閉直向鎖定。";
    iosTip.hidden = true;

    const statusEl = document.createElement("p");
    statusEl.className = "ro-status";
    statusEl.hidden = true;

    const actions = document.createElement("div");
    actions.className = "ro-actions";

    const autoRotateBtn = document.createElement("button");
    autoRotateBtn.type = "button";
    autoRotateBtn.className = "ro-btn ro-btn-primary";
    autoRotateBtn.textContent = "↻ 自動橫向全螢幕";
    autoRotateBtn.hidden = true;

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "ro-btn ro-btn-secondary";
    dismissBtn.textContent = "繼續直向遊玩";

    actions.appendChild(autoRotateBtn);
    actions.appendChild(dismissBtn);

    card.appendChild(iconWrap);
    card.appendChild(eyebrow);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(iosTip);
    card.appendChild(statusEl);
    card.appendChild(actions);
    root.appendChild(card);

    this._iosTip = iosTip;
    this._statusEl = statusEl;
    this._autoRotateBtn = autoRotateBtn;
    this._dismissBtn = dismissBtn;

    const onAutoRotateClick = async () => {
      this._setStatus("");
      const result = await tryLockLandscape({ requestFullscreen: true });
      if (!result.locked) {
        this._setStatus("裝置不支援自動旋轉，請手動將螢幕橫放");
      }
    };

    const onDismissClick = () => {
      this._dismissed = true;
      this._setStatus("");
      this._setVisible(false);
    };

    autoRotateBtn.addEventListener("click", onAutoRotateClick);
    dismissBtn.addEventListener("click", onDismissClick);
    this._cleanups.push(() => {
      autoRotateBtn.removeEventListener("click", onAutoRotateClick);
      dismissBtn.removeEventListener("click", onDismissClick);
    });
  }

  _setStatus(message) {
    if (!this._statusEl) return;
    this._statusEl.textContent = message;
    this._statusEl.hidden = !message;
  }

  _setVisible(nextVisible) {
    const visible = Boolean(nextVisible);
    if (this.root) {
      this.root.classList.toggle("is-visible", visible);
      this.root.setAttribute("aria-hidden", visible ? "false" : "true");
    }
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("rotate-prompt-active", visible);
    }

    if (visible !== this._visible) {
      this._visible = visible;
      this.options.onVisibilityChange?.(visible);
    }
  }

  /**
   * Update prompt visibility and hints based on current viewport metrics.
   */
  updateViewport({ width = 0, height = 0, isIOS = false, isCoarsePointer = false } = {}) {
    if (width > 0 && height > 0 && width >= height) {
      this._dismissed = false;
      this._setStatus("");
    }

    if (this._iosTip) {
      this._iosTip.hidden = !isIOS;
    }

    if (this._autoRotateBtn) {
      this._autoRotateBtn.hidden = Boolean(isIOS || !canLockLandscapeOrientation());
    }

    const nextVisible = shouldShowRotatePrompt({
      isIOS,
      isCoarsePointer,
      width,
      height,
      dismissed: this._dismissed
    });
    this._setVisible(nextVisible);
  }

  /**
   * Silently try locking orientation to landscape on first user gesture
   * for non-iOS browsers that allow Screen Orientation API locking.
   */
  tryAutoLockOnGesture() {
    if (this._autoLockAttempted) return;
    this._autoLockAttempted = true;

    if (isAppleMobileDevice() || !canLockLandscapeOrientation()) {
      return;
    }

    void tryLockLandscape({ requestFullscreen: false });
  }

  isVisible() {
    return this._visible;
  }

  destroy() {
    for (const cleanup of this._cleanups) {
      cleanup();
    }
    this._cleanups = [];

    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("rotate-prompt-active");
    }
    this._visible = false;

    if (this.root) {
      if (this._createdRoot && this.root.parentNode) {
        this.root.parentNode.removeChild(this.root);
      } else {
        this.root.innerHTML = "";
        this.root.classList.remove("is-visible");
        this.root.setAttribute("aria-hidden", "true");
      }
    }
    this.root = null;
  }
}

/**
 * Studio Web Audio Engine for Street Brawler.
 *
 * - Plays mastered multi-track BGM (.ogg Opus preferred, .mp3 fallback) with
 *   seamless crossfades, pending-unlock auto-start, and dynamic ducking.
 * - Lazy-preloads 24 layered Foley/DSP SFX after unlock with combo pitch
 *   escalation + subtle micro-variation, and falls back seamlessly to the
 *   procedural Web Audio synthesizer while buffers are still loading.
 * - Persists mute and BGM/SFX bus volumes in localStorage.
 */

const BASE_URL = ((import.meta.env && import.meta.env.BASE_URL) || "./").replace(/\/?$/, "/");

const STORAGE_KEYS = {
  muted: "streetBrawler.muted",
  bgmVol: "streetBrawler.bgmVol",
  sfxVol: "streetBrawler.sfxVol",
};

const SFX_KEYS = [
  "whoosh-light",
  "whoosh-heavy",
  "hit-light",
  "hit-medium",
  "hit-heavy",
  "hit-finisher",
  "nunchaku-hit",
  "nunchaku-finisher",
  "guard",
  "just-guard",
  "guard-break",
  "telegraph",
  "telegraph-danger",
  "ex-skill",
  "super-flash",
  "pickup-weapon",
  "heal",
  "prop-break",
  "bounce",
  "ko",
  "boss-slam",
  "go-chime",
  "stage-clear",
  "warn-tick",
];

function clamp01(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(1, num));
}

function readStorage(key) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

function detectPreferredExt() {
  try {
    if (typeof Audio !== "undefined") {
      const probe = new Audio();
      const opusSupport = probe.canPlayType('audio/ogg; codecs="opus"');
      if (opusSupport === "probably" || opusSupport === "maybe") {
        return "ogg";
      }
      return "mp3";
    }
    if (typeof document !== "undefined") {
      const probe = document.createElement("audio");
      const opusSupport = probe.canPlayType('audio/ogg; codecs="opus"');
      return opusSupport === "probably" || opusSupport === "maybe" ? "ogg" : "mp3";
    }
  } catch {
    // Fall back to MP3 if probe throws
  }
  return "mp3";
}

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;

    this.masterGain = null;
    this.bgmGain = null;
    this.bgmDuckGain = null;
    this.sfxGain = null;

    const savedMuted = readStorage(STORAGE_KEYS.muted);
    const savedBgm = readStorage(STORAGE_KEYS.bgmVol);
    const savedSfx = readStorage(STORAGE_KEYS.sfxVol);

    this.muted = savedMuted === "true";
    this.bgmVolume = savedBgm !== null ? clamp01(savedBgm, 0.55) : 0.55;
    this.sfxVolume = savedSfx !== null ? clamp01(savedSfx, 0.85) : 0.85;

    this.preferredExt = detectPreferredExt();
    this.buffers = new Map();
    this.loadingPromises = new Map();
    this.failedStems = new Set();
    this.preloadStarted = false;

    this.pendingBgm = null;
    this.currentBgmKey = null;
    this.currentBgmLoop = true;
    this.currentBgmSource = null;
    this.currentBgmGain = null;
    this.bgmRequestId = 0;
  }

  unlock() {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this._initBuses();
    }

    const startAfterUnlock = () => {
      this._preloadSfx();
      if (this.pendingBgm && !this.currentBgmSource) {
        const pending = this.pendingBgm;
        this.pendingBgm = null;
        this.playBgm(pending.trackKey, {
          loop: pending.loop,
          fadeMs: pending.fadeMs,
        });
      }
    };

    if (this.ctx.state === "suspended") {
      this.ctx
        .resume()
        .then(startAfterUnlock)
        .catch(() => {});
    } else if (this.ctx.state === "running") {
      startAfterUnlock();
    }
  }

  _initBuses() {
    if (!this.ctx || this.masterGain) return;
    const now = this.ctx.currentTime;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, now);
    this.masterGain.connect(this.ctx.destination);

    this.bgmGain = this.ctx.createGain();
    this.bgmGain.gain.setValueAtTime(this.bgmVolume, now);
    this.bgmGain.connect(this.masterGain);

    this.bgmDuckGain = this.ctx.createGain();
    this.bgmDuckGain.gain.setValueAtTime(1, now);
    this.bgmDuckGain.connect(this.bgmGain);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.setValueAtTime(this.sfxVolume, now);
    this.sfxGain.connect(this.masterGain);
  }

  _sfxOutput() {
    return this.sfxGain || (this.ctx ? this.ctx.destination : null);
  }

  createNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  ready() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return false;
    return true;
  }

  // -------------------------------------------------------------------------
  // Volume & Mute Controls
  // -------------------------------------------------------------------------

  setMuted(muted) {
    this.muted = Boolean(muted);
    writeStorage(STORAGE_KEYS.muted, this.muted);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.015);
    }
    if (!this.muted) {
      this.unlock();
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  isMuted() {
    return this.muted;
  }

  setBgmVolume(vol) {
    this.bgmVolume = clamp01(vol, this.bgmVolume);
    writeStorage(STORAGE_KEYS.bgmVol, this.bgmVolume);
    if (this.ctx && this.bgmGain) {
      const now = this.ctx.currentTime;
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume, now, 0.02);
    }
    return this.bgmVolume;
  }

  setSfxVolume(vol) {
    this.sfxVolume = clamp01(vol, this.sfxVolume);
    writeStorage(STORAGE_KEYS.sfxVol, this.sfxVolume);
    if (this.ctx && this.sfxGain) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.02);
    }
    return this.sfxVolume;
  }

  getVolumes() {
    return {
      muted: this.muted,
      bgm: this.bgmVolume,
      sfx: this.sfxVolume,
    };
  }

  // -------------------------------------------------------------------------
  // Asset Loading & Background Preload
  // -------------------------------------------------------------------------

  async _fetchAndDecode(url) {
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} loading ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  async _loadBuffer(stem) {
    if (!this.ctx) return null;
    if (this.buffers.has(stem)) return this.buffers.get(stem);
    if (this.failedStems.has(stem)) return null;
    if (this.loadingPromises.has(stem)) return this.loadingPromises.get(stem);

    const exts = this.preferredExt === "ogg" ? ["ogg", "mp3"] : ["mp3"];
    const promise = (async () => {
      for (const ext of exts) {
        try {
          const decoded = await this._fetchAndDecode(`${stem}.${ext}`);
          this.buffers.set(stem, decoded);
          return decoded;
        } catch {
          // Try next supported format
        }
      }
      this.failedStems.add(stem);
      return null;
    })().finally(() => {
      this.loadingPromises.delete(stem);
    });

    this.loadingPromises.set(stem, promise);
    return promise;
  }

  _preloadSfx() {
    if (this.preloadStarted || !this.ctx || typeof fetch === "undefined") return;
    this.preloadStarted = true;

    const batchSize = 4;
    let index = 0;

    const loadNextBatch = () => {
      if (!this.ctx || index >= SFX_KEYS.length) return;
      const slice = SFX_KEYS.slice(index, index + batchSize);
      index += batchSize;
      Promise.all(
        slice.map((key) => this._loadBuffer(`${BASE_URL}assets/audio/sfx/${key}`))
      ).finally(() => {
        if (index < SFX_KEYS.length) {
          setTimeout(loadNextBatch, 25);
        }
      });
    };

    loadNextBatch();
  }

  // -------------------------------------------------------------------------
  // BGM Controls
  // -------------------------------------------------------------------------

  playBgm(trackKey, { loop = true, fadeMs = 700 } = {}) {
    if (!trackKey) return;

    if (!this.ctx || this.ctx.state !== "running") {
      this.pendingBgm = { trackKey, loop, fadeMs };
      return;
    }

    if (
      this.currentBgmKey === trackKey &&
      this.currentBgmSource &&
      this.currentBgmLoop === loop
    ) {
      return;
    }

    this.pendingBgm = null;
    const reqId = ++this.bgmRequestId;
    const stem = `${BASE_URL}assets/audio/${trackKey}`;

    this._loadBuffer(stem).then((buffer) => {
      if (!buffer || reqId !== this.bgmRequestId || !this.ctx || this.ctx.state !== "running") {
        return;
      }

      const now = this.ctx.currentTime;
      const fadeSec = Math.max(0, fadeMs / 1000);

      // Fade out previous track cleanly
      if (this.currentBgmSource && this.currentBgmGain) {
        const oldSource = this.currentBgmSource;
        const oldGain = this.currentBgmGain;
        const stopAt = now + Math.max(0.02, fadeSec);
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
        oldGain.gain.linearRampToValueAtTime(0.0001, stopAt);
        try {
          oldSource.stop(stopAt + 0.03);
        } catch {
          // Source may already be stopped
        }
        oldSource.onended = () => {
          try {
            oldSource.disconnect();
            oldGain.disconnect();
          } catch {
            // Ignore cleanup errors
          }
        };
      }

      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = Boolean(loop);

      const trackGain = this.ctx.createGain();
      if (fadeSec > 0.01) {
        trackGain.gain.setValueAtTime(0.0001, now);
        trackGain.gain.linearRampToValueAtTime(1.0, now + fadeSec);
      } else {
        trackGain.gain.setValueAtTime(1.0, now);
      }

      source.connect(trackGain);
      trackGain.connect(this.bgmDuckGain || this.bgmGain || this.ctx.destination);
      source.start(now);

      this.currentBgmKey = trackKey;
      this.currentBgmLoop = Boolean(loop);
      this.currentBgmSource = source;
      this.currentBgmGain = trackGain;

      source.onended = () => {
        if (this.currentBgmSource === source) {
          this.currentBgmSource = null;
          this.currentBgmGain = null;
          this.currentBgmKey = null;
        }
        try {
          source.disconnect();
          trackGain.disconnect();
        } catch {
          // Ignore cleanup errors
        }
      };
    });
  }

  stopBgm(fadeMs = 500) {
    this.pendingBgm = null;
    this.bgmRequestId += 1;

    if (!this.ctx || !this.currentBgmSource || !this.currentBgmGain) {
      this.currentBgmKey = null;
      return;
    }

    const now = this.ctx.currentTime;
    const fadeSec = Math.max(0.01, fadeMs / 1000);
    const oldSource = this.currentBgmSource;
    const oldGain = this.currentBgmGain;

    this.currentBgmSource = null;
    this.currentBgmGain = null;
    this.currentBgmKey = null;

    oldGain.gain.cancelScheduledValues(now);
    oldGain.gain.setValueAtTime(Math.max(0.0001, oldGain.gain.value), now);
    oldGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
    try {
      oldSource.stop(now + fadeSec + 0.03);
    } catch {
      // Ignore already stopped
    }
  }

  duckBgm(targetRatio = 0.25, durationMs = 700) {
    if (!this.ctx || !this.bgmDuckGain) return;
    const now = this.ctx.currentTime;
    const clampedRatio = Math.max(0.02, Math.min(1, Number(targetRatio) || 0.25));
    const totalSec = Math.max(0.12, durationMs / 1000);
    const attackEnd = now + Math.min(0.05, totalSec * 0.15);
    const holdEnd = now + totalSec * 0.45;
    const recoverEnd = now + totalSec;

    const param = this.bgmDuckGain.gain;
    param.cancelScheduledValues(now);
    param.setValueAtTime(Math.max(0.01, param.value), now);
    param.linearRampToValueAtTime(clampedRatio, attackEnd);
    param.setValueAtTime(clampedRatio, holdEnd);
    param.linearRampToValueAtTime(1.0, recoverEnd);
  }

  // -------------------------------------------------------------------------
  // Sampled SFX Dispatcher with Combo Escalation & Procedural Fallback
  // -------------------------------------------------------------------------

  _playSfx(sfxKey, fallbackFn, { comboCount = 1, varyPitch = true, gain = 1.0 } = {}) {
    if (!this.ready()) return;
    const stem = `${BASE_URL}assets/audio/sfx/${sfxKey}`;
    const buffer = this.buffers.get(stem);

    if (buffer) {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;

      const comboRate =
        comboCount > 1 ? 1 + Math.min(0.25, Math.max(0, comboCount - 1) * 0.03) : 1;
      const micro = varyPitch ? 0.98 + Math.random() * 0.04 : 1;
      src.playbackRate.setValueAtTime(comboRate * micro, now);

      const dest = this._sfxOutput();
      if (gain !== 1.0) {
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(gain, now);
        src.connect(g);
        g.connect(dest);
      } else {
        src.connect(dest);
      }
      src.start(now);
      return;
    }

    // Trigger lazy decode if not started yet, and synthesize immediately as fallback
    this._loadBuffer(stem);
    fallbackFn.call(this);
  }

  // -------------------------------------------------------------------------
  // Public SFX API (100% Backward-Compatible)
  // -------------------------------------------------------------------------

  playWhoosh(heavy = false) {
    this._playSfx(
      heavy ? "whoosh-heavy" : "whoosh-light",
      () => this._synthWhoosh(heavy),
      { varyPitch: true, gain: 0.9 }
    );
  }

  playHit(level = "light", comboCount = 1) {
    if (!this.ready()) return;
    if (level === "nunchaku" || level === "nunchakuFinisher") {
      this.playNunchakuHit(level === "nunchakuFinisher", comboCount);
      return;
    }
    const keyMap = {
      light: "hit-light",
      medium: "hit-medium",
      heavy: "hit-heavy",
      finisher: "hit-finisher",
    };
    const sfxKey = keyMap[level] || "hit-light";
    this._playSfx(sfxKey, () => this._synthHit(level, comboCount), {
      comboCount,
      varyPitch: true,
    });
  }

  playGuard() {
    this._playSfx("guard", this._synthGuard, { varyPitch: true });
  }

  playJustGuard() {
    this._playSfx("just-guard", this._synthJustGuard, { varyPitch: true });
  }

  playGuardBreak() {
    this._playSfx("guard-break", this._synthGuardBreak, { varyPitch: true });
  }

  playTelegraph(unblockable = false) {
    this._playSfx(
      unblockable ? "telegraph-danger" : "telegraph",
      () => this._synthTelegraph(unblockable),
      { varyPitch: false, gain: 0.85 }
    );
  }

  playKnockdownBounce() {
    this._playSfx("bounce", this._synthKnockdownBounce, { varyPitch: true });
  }

  playKo() {
    this._playSfx("ko", this._synthKo, { varyPitch: true });
  }

  playNunchakuHit(isFinisher = false, comboCount = 1) {
    this._playSfx(
      isFinisher ? "nunchaku-finisher" : "nunchaku-hit",
      () => this._synthNunchakuHit(isFinisher, comboCount),
      { comboCount, varyPitch: true }
    );
  }

  playExSkill() {
    this._playSfx("ex-skill", this._synthExSkill, { varyPitch: true });
  }

  playSuperFlash() {
    this._playSfx("super-flash", this._synthSuperFlash, { varyPitch: false });
  }

  playPickupWeapon() {
    this._playSfx("pickup-weapon", this._synthPickupWeapon, { varyPitch: false });
  }

  playHeal() {
    this._playSfx("heal", this._synthHeal, { varyPitch: false });
  }

  playPropBreak() {
    this._playSfx("prop-break", this._synthPropBreak, { varyPitch: true });
  }

  playWarningTick() {
    this._playSfx("warn-tick", this._synthWarningTick, { varyPitch: false, gain: 0.8 });
  }

  playBossSlam() {
    this._playSfx("boss-slam", this._synthBossSlam, { varyPitch: true });
  }

  playGoChime() {
    this._playSfx("go-chime", this._synthGoChime, { varyPitch: false });
  }

  playStageClear() {
    this._playSfx("stage-clear", this._synthStageClear, { varyPitch: false });
  }

  // --- Procedural-only SFX for defense / boss spectacle systems -------------

  playExplosion(big = false) {
    if (!this.ready()) return;
    this._synthBossSlam();
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(big ? 1400 : 1900, now);
      bp.frequency.exponentialRampToValueAtTime(220, now + (big ? 0.55 : 0.32));
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(big ? 0.5 : 0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (big ? 0.6 : 0.34));
      src.connect(bp);
      bp.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + (big ? 0.6 : 0.34));
    }
  }

  playAlarm(cycles = 3) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    for (let i = 0; i < cycles; i += 1) {
      const start = now + i * 0.42;
      const osc = this.ctx.createOscillator();
      osc.type = "square";
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.linearRampToValueAtTime(880, start + 0.2);
      osc.frequency.linearRampToValueAtTime(520, start + 0.4);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.075, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.41);
    }
  }

  playLaser(charge = false) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const osc = this.ctx.createOscillator();
    osc.type = "sawtooth";
    const dur = charge ? 0.5 : 0.36;
    if (charge) {
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(1600, now + dur);
    } else {
      osc.frequency.setValueAtTime(1200, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + dur);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(charge ? 0.04 : 0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + dur);
  }

  playDodge(perfect = false) {
    if (!this.ready()) return;
    this._synthWhoosh(false);
    if (!perfect) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    [0, 0.07].forEach((offset, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(idx === 0 ? 1320 : 1760, now + offset);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.09, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    });
  }

  playRepel() {
    this._playSfx("just-guard", this._synthJustGuard, { varyPitch: true, gain: 1.1 });
    if (this.ready()) this._synthKnockdownBounce();
  }

  playExhausted() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(330, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.32);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain);
    gain.connect(this._sfxOutput());
    osc.start(now);
    osc.stop(now + 0.34);
  }

  // -------------------------------------------------------------------------
  // Procedural Web Audio Fallback Synthesizers (routed to sfxGain)
  // -------------------------------------------------------------------------

  _synthWhoosh(heavy = false) {
    if (!this.ready() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const duration = heavy ? 0.14 : 0.09;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = heavy ? 2.2 : 3.0;
    filter.frequency.setValueAtTime(heavy ? 650 : 950, now);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 280, now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(heavy ? 0.14 : 0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this._sfxOutput());
    src.start(now);
    src.stop(now + duration);
  }

  _synthHit(level = "light", comboCount = 1) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const pitchScale = 1 + Math.min(0.25, Math.max(0, comboCount - 1) * 0.03);
    const isFinisher = level === "finisher";
    const isHeavy = level === "heavy" || isFinisher;
    const out = this._sfxOutput();

    const osc = this.ctx.createOscillator();
    osc.type = isFinisher ? "triangle" : "sine";
    const startFreq = (isHeavy ? 155 : 135) * pitchScale;
    const endFreq = isFinisher ? 36 : 46;
    const thudDur = isFinisher ? 0.18 : isHeavy ? 0.13 : 0.09;

    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + thudDur);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(isFinisher ? 0.36 : isHeavy ? 0.28 : 0.2, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + thudDur);
    osc.connect(thudGain);
    thudGain.connect(out);
    osc.start(now);
    osc.stop(now + thudDur);

    if (this.noiseBuffer) {
      const crackDur = isFinisher ? 0.11 : 0.065;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = (isHeavy ? 1200 : 1700) * pitchScale;

      const crackGain = this.ctx.createGain();
      crackGain.gain.setValueAtTime(isFinisher ? 0.26 : isHeavy ? 0.2 : 0.14, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + crackDur);

      noise.connect(hp);
      hp.connect(crackGain);
      crackGain.connect(out);
      noise.start(now);
      noise.stop(now + crackDur);
    }

    if (isFinisher) {
      const sub = this.ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(85, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.24);
      const subGain = this.ctx.createGain();
      subGain.gain.setValueAtTime(0.28, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      sub.connect(subGain);
      subGain.connect(out);
      sub.start(now);
      sub.stop(now + 0.25);
    }
  }

  _synthGuard() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.08);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(this._sfxOutput());
    osc.start(now);
    osc.stop(now + 0.09);
  }

  _synthJustGuard() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const freqs = [1100, 1650];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.96, now + 0.22);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  }

  _synthGuardBreak() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const freqs = [340, 240, 145];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.04;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, start);
      osc.frequency.exponentialRampToValueAtTime(60, start + 0.16);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.17);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  _synthTelegraph(unblockable = false) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const pulses = unblockable ? [0, 0.1] : [0];
    for (const offset of pulses) {
      const start = now + offset;
      const osc = this.ctx.createOscillator();
      osc.type = unblockable ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(unblockable ? 880 : 540, start);
      osc.frequency.exponentialRampToValueAtTime(unblockable ? 640 : 420, start + 0.07);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(unblockable ? 0.11 : 0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.075);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.075);
    }
  }

  _synthKnockdownBounce() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this._sfxOutput());
    osc.start(now);
    osc.stop(now + 0.12);
  }

  _synthKo() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.36);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this._sfxOutput());
    osc.start(now);
    osc.stop(now + 0.38);
  }

  _synthNunchakuHit(isFinisher = false, comboCount = 1) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const pitchScale = 1 + Math.min(0.25, Math.max(0, comboCount - 1) * 0.03);

    const wood = this.ctx.createOscillator();
    wood.type = "triangle";
    wood.frequency.setValueAtTime(680 * pitchScale, now);
    wood.frequency.exponentialRampToValueAtTime(320 * pitchScale, now + 0.055);
    const woodGain = this.ctx.createGain();
    woodGain.gain.setValueAtTime(isFinisher ? 0.32 : 0.24, now);
    woodGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    wood.connect(woodGain);
    woodGain.connect(out);
    wood.start(now);
    wood.stop(now + 0.065);

    if (this.noiseBuffer) {
      const clack = this.ctx.createBufferSource();
      clack.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 3.6;
      bp.frequency.setValueAtTime(1450 * pitchScale, now);

      const clackGain = this.ctx.createGain();
      clackGain.gain.setValueAtTime(isFinisher ? 0.3 : 0.22, now);
      clackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      clack.connect(bp);
      bp.connect(clackGain);
      clackGain.connect(out);
      clack.start(now);
      clack.stop(now + 0.06);
    }

    const thud = this.ctx.createOscillator();
    thud.type = isFinisher ? "triangle" : "sine";
    thud.frequency.setValueAtTime((isFinisher ? 165 : 140) * pitchScale, now);
    thud.frequency.exponentialRampToValueAtTime(
      isFinisher ? 36 : 48,
      now + (isFinisher ? 0.2 : 0.11)
    );
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(isFinisher ? 0.36 : 0.24, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + (isFinisher ? 0.21 : 0.12));
    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + (isFinisher ? 0.21 : 0.12));
  }

  _synthExSkill() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(280, now);
      bp.frequency.exponentialRampToValueAtTime(1850, now + 0.28);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.45);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.02, now);
      gain.gain.linearRampToValueAtTime(0.24, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + 0.46);
    }

    const zap = this.ctx.createOscillator();
    zap.type = "sawtooth";
    zap.frequency.setValueAtTime(260, now);
    zap.frequency.exponentialRampToValueAtTime(760, now + 0.16);
    zap.frequency.exponentialRampToValueAtTime(180, now + 0.36);
    const zapGain = this.ctx.createGain();
    zapGain.gain.setValueAtTime(0.16, now);
    zapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    zap.connect(zapGain);
    zapGain.connect(out);
    zap.start(now);
    zap.stop(now + 0.38);
  }

  _synthSuperFlash() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();

    const sub = this.ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.34);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.38, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.36);

    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now + i * 0.015);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.34);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.09, now + i * 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + i * 0.015);
      osc.stop(now + 0.36);
    });
  }

  _synthPickupWeapon() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const notes = [523.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.19);
    });
  }

  _synthHeal() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const notes = [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.21);
    });
  }

  _synthPropBreak() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();

    const thud = this.ctx.createOscillator();
    thud.type = "triangle";
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.24, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.13);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(920, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.14);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  _synthWarningTick() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.045);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this._sfxOutput());
    osc.start(now);
    osc.stop(now + 0.05);
  }

  _synthBossSlam() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();

    const sub = this.ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.36);

    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(720, now);
      lp.frequency.exponentialRampToValueAtTime(140, now + 0.28);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      src.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      src.start(now);
      src.stop(now + 0.3);
    }
  }

  _synthGoChime() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const notes = [659.25, 987.77];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }

  _synthStageClear() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const out = this._sfxOutput();
    const fanfare = [523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((freq, idx) => {
      const start = now + idx * 0.095;
      const dur = idx === fanfare.length - 1 ? 0.55 : 0.22;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }
}

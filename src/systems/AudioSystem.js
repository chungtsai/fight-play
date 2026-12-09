/**
 * Procedural Web Audio layered SFX synthesizer for beat-'em-up combat.
 * Supports lazy unlocking and combo pitch escalation without external audio files.
 */
export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted || typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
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

  playWhoosh(heavy = false) {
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
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + duration);
  }

  playHit(level = "light", comboCount = 1) {
    if (!this.ready()) return;
    if (level === "nunchaku" || level === "nunchakuFinisher") {
      this.playNunchakuHit(level === "nunchakuFinisher", comboCount);
      return;
    }
    const now = this.ctx.currentTime;
    const pitchScale = 1 + Math.min(0.25, Math.max(0, comboCount - 1) * 0.03);
    const isFinisher = level === "finisher";
    const isHeavy = level === "heavy" || isFinisher;

    // Layer 1: Punchy low-end body thud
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
    thudGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + thudDur);

    // Layer 2: High-frequency impact crack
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
      crackGain.connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + crackDur);
    }

    // Layer 3: Finisher sub-bass boom
    if (isFinisher) {
      const sub = this.ctx.createOscillator();
      sub.type = "sine";
      sub.frequency.setValueAtTime(85, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.24);
      const subGain = this.ctx.createGain();
      subGain.gain.setValueAtTime(0.28, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      sub.connect(subGain);
      subGain.connect(this.ctx.destination);
      sub.start(now);
      sub.stop(now + 0.25);
    }
  }

  playGuard() {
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
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playJustGuard() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  }

  playGuardBreak() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  playTelegraph(unblockable = false) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.075);
    }
  }

  playKnockdownBounce() {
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
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playKo() {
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
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  playNunchakuHit(isFinisher = false, comboCount = 1) {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
    const pitchScale = 1 + Math.min(0.25, Math.max(0, comboCount - 1) * 0.03);

    // Layer 1: Crisp wooden resonance (680Hz -> 320Hz)
    const wood = this.ctx.createOscillator();
    wood.type = "triangle";
    wood.frequency.setValueAtTime(680 * pitchScale, now);
    wood.frequency.exponentialRampToValueAtTime(320 * pitchScale, now + 0.055);
    const woodGain = this.ctx.createGain();
    woodGain.gain.setValueAtTime(isFinisher ? 0.32 : 0.24, now);
    woodGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    wood.connect(woodGain);
    woodGain.connect(this.ctx.destination);
    wood.start(now);
    wood.stop(now + 0.065);

    // Layer 2: Bandpass wooden clack burst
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
      clackGain.connect(this.ctx.destination);
      clack.start(now);
      clack.stop(now + 0.06);
    }

    // Layer 3: Punchy body thud (+ sub-boom on finisher)
    const thud = this.ctx.createOscillator();
    thud.type = isFinisher ? "triangle" : "sine";
    thud.frequency.setValueAtTime((isFinisher ? 165 : 140) * pitchScale, now);
    thud.frequency.exponentialRampToValueAtTime(isFinisher ? 36 : 48, now + (isFinisher ? 0.2 : 0.11));
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(isFinisher ? 0.36 : 0.24, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + (isFinisher ? 0.21 : 0.12));
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
    thud.start(now);
    thud.stop(now + (isFinisher ? 0.21 : 0.12));
  }

  playExSkill() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;

    // Swirling rising whoosh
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
      gain.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.46);
    }

    // Electric burst
    const zap = this.ctx.createOscillator();
    zap.type = "sawtooth";
    zap.frequency.setValueAtTime(260, now);
    zap.frequency.exponentialRampToValueAtTime(760, now + 0.16);
    zap.frequency.exponentialRampToValueAtTime(180, now + 0.36);
    const zapGain = this.ctx.createGain();
    zapGain.gain.setValueAtTime(0.16, now);
    zapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    zap.connect(zapGain);
    zapGain.connect(this.ctx.destination);
    zap.start(now);
    zap.stop(now + 0.38);
  }

  playSuperFlash() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;

    // Deep sub-bass drop
    const sub = this.ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.34);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.38, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.36);

    // Shimmering high chord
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
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.015);
      osc.stop(now + 0.36);
    });
  }

  playPickupWeapon() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.19);
    });
  }

  playHeal() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.21);
    });
  }

  playPropBreak() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;

    const thud = this.ctx.createOscillator();
    thud.type = "triangle";
    thud.frequency.setValueAtTime(160, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.24, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thud.connect(thudGain);
    thudGain.connect(this.ctx.destination);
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
      gain.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  playWarningTick() {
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
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playBossSlam() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.42, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    sub.connect(subGain);
    subGain.connect(this.ctx.destination);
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
      gain.connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.3);
    }
  }

  playGoChime() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }

  playStageClear() {
    if (!this.ready()) return;
    const now = this.ctx.currentTime;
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
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  }
}

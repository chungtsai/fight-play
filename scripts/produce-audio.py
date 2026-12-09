#!/usr/bin/env python3
"""
Studio Audio Production Pipeline for Street Brawler.

Synthesizes 44.1kHz stereo PCM WAVs using NumPy (7 multi-track arcade BGM tracks +
24 layered Foley/DSP SFX), then masters and encodes every asset to both .ogg (libopus)
and .mp3 (libmp3lame) via FFmpeg. Temporary WAV files are deleted after encoding.
"""

from __future__ import annotations

import math
import os
import subprocess
from pathlib import Path
from typing import Callable
import wave

import numpy as np

SR = 44100
FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"

ROOT_DIR = Path(__file__).resolve().parent.parent
AUDIO_DIR = ROOT_DIR / "public" / "assets" / "audio"
SFX_DIR = AUDIO_DIR / "sfx"

BGM_FILTER = (
    "highpass=f=32,"
    "equalizer=f=90:t=q:w=1.2:g=2.5,"
    "equalizer=f=3200:t=q:w=1.4:g=1.5,"
    "acompressor=threshold=-16dB:ratio=3:attack=8:release=120,"
    "loudnorm=I=-14:TP=-1.5:LRA=11"
)

SFX_FILTER = (
    "highpass=f=28,"
    "acompressor=threshold=-14dB:ratio=4:attack=2:release=60,"
    "alimiter=limit=0.92,"
    "loudnorm=I=-12:TP=-1.0:LRA=9"
)

# ---------------------------------------------------------------------------
# Musical Helpers & DSP Primitives
# ---------------------------------------------------------------------------

NOTE_OFFSETS = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3,
    "E": 4, "Fb": 4, "E#": 5, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8,
    "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11,
}


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def note(name: str) -> float:
    """Convert note name like 'D2', 'F#4', 'Bb3' to Hz."""
    if len(name) >= 2 and name[1] in ("#", "b"):
        pitch, octave = name[:2], int(name[2:])
    else:
        pitch, octave = name[0], int(name[1:])
    midi = (octave + 1) * 12 + NOTE_OFFSETS[pitch]
    return midi_to_hz(midi)


def pan_stereo(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Constant-power stereo panning (-1 left .. +1 right)."""
    angle = (np.clip(pan, -1.0, 1.0) + 1.0) * (math.pi / 4.0)
    return np.column_stack((mono * math.cos(angle), mono * math.sin(angle)))


def fft_band_filter(
    sig: np.ndarray,
    low_hz: float | None = None,
    high_hz: float | None = None,
    slope: float = 2.0,
) -> np.ndarray:
    """Fast zero-phase FFT spectral shaping for mono or stereo signals."""
    n = sig.shape[0]
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    resp = np.ones_like(freqs)
    if low_hz is not None and low_hz > 0:
        with np.errstate(divide="ignore"):
            ratio = np.where(freqs > 0, freqs / low_hz, 0.0)
        hp = (ratio ** (2 * slope)) / (1.0 + ratio ** (2 * slope))
        resp *= hp
    if high_hz is not None and high_hz > 0:
        ratio = freqs / high_hz
        lp = 1.0 / (1.0 + ratio ** (2 * slope))
        resp *= lp

    if sig.ndim == 1:
        spec = np.fft.rfft(sig)
        return np.fft.irfft(spec * resp, n=n)
    out = np.empty_like(sig)
    for ch in range(sig.shape[1]):
        spec = np.fft.rfft(sig[:, ch])
        out[:, ch] = np.fft.irfft(spec * resp, n=n)
    return out


def polyblep_saw(phase: np.ndarray, dt: np.ndarray | float) -> np.ndarray:
    """Anti-aliased sawtooth waveform with phase in [0, 1)."""
    p = np.mod(phase, 1.0)
    y = 2.0 * p - 1.0
    mask1 = p < dt
    t1 = p[mask1] / (dt[mask1] if np.ndim(dt) > 0 else dt)
    y[mask1] -= t1 + t1 - t1 * t1 - 1.0
    mask2 = p > 1.0 - dt
    t2 = (p[mask2] - 1.0) / (dt[mask2] if np.ndim(dt) > 0 else dt)
    y[mask2] -= t2 * t2 + t2 + t2 + 1.0
    return y


def polyblep_square(phase: np.ndarray, dt: np.ndarray | float, pw: float = 0.5) -> np.ndarray:
    """Anti-aliased pulse/square wave via difference of two PolyBLEP saws."""
    s1 = polyblep_saw(phase, dt)
    s2 = polyblep_saw(phase + pw, dt)
    return 0.5 * (s1 - s2)


def synth_harmonic_saw(
    freq: float,
    dur: float,
    cutoff_start: float = 4200.0,
    cutoff_end: float = 900.0,
    resonance: float = 0.15,
    detune_cents: float = 0.0,
) -> np.ndarray:
    """Warm band-limited additive saw with smooth analog filter sweep."""
    n = max(1, int(round(dur * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    f = freq * (2.0 ** (detune_cents / 1200.0))
    cutoff = cutoff_end + (cutoff_start - cutoff_end) * np.exp(-t / max(0.03, dur * 0.45))
    max_h = min(28, int((SR * 0.43) / max(20.0, f)))
    out = np.zeros(n, dtype=np.float64)
    phase_base = 2.0 * math.pi * f * t
    for h in range(1, max_h + 1):
        hf = h * f
        # Smooth 2-pole lowpass + subtle resonance peak near cutoff
        ratio = hf / np.maximum(80.0, cutoff)
        lp = 1.0 / np.sqrt(1.0 + ratio ** 4)
        res_boost = resonance * np.exp(-((ratio - 0.95) ** 2) / 0.06)
        amp = (1.0 / h) * (lp + res_boost)
        out += amp * np.sin(h * phase_base)
    return out * 0.58


def adsr_env(n: int, attack_s: float = 0.005, decay_s: float = 0.08, sustain: float = 0.65, release_s: float = 0.05) -> np.ndarray:
    """Simple sample-accurate ADSR envelope for note length n."""
    a = min(n, max(1, int(attack_s * SR)))
    r = min(max(0, n - a), max(1, int(release_s * SR)))
    d = min(max(0, n - a - r), max(1, int(decay_s * SR)))
    s = max(0, n - a - d - r)
    parts = [np.linspace(0.0, 1.0, a, endpoint=False)]
    if d > 0:
        parts.append(np.linspace(1.0, sustain, d, endpoint=False))
    if s > 0:
        parts.append(np.full(s, sustain))
    if r > 0:
        start_val = sustain if (d > 0 or s > 0) else 1.0
        parts.append(np.linspace(start_val, 0.0, r))
    env = np.concatenate(parts)[:n]
    return env


def add_stereo_delay_reverb(
    stereo: np.ndarray,
    delay_s: float = 0.18,
    feedback: float = 0.32,
    wet: float = 0.22,
    room_wet: float = 0.16,
) -> np.ndarray:
    """Fast pure-NumPy ping-pong stereo delay + algorithmic multi-tap room reverb."""
    n = stereo.shape[0]
    out = stereo.copy()

    # Ping-pong delay taps
    d_samples = max(64, int(delay_s * SR))
    tap_gains = [feedback, feedback * 0.58, feedback * 0.32]
    delayed = np.zeros_like(stereo)
    for idx, g in enumerate(tap_gains):
        offset = d_samples * (idx + 1)
        if offset >= n:
            break
        src_slice = stereo[: n - offset]
        if idx % 2 == 0:
            delayed[offset:, 0] += src_slice[:, 1] * g
            delayed[offset:, 1] += src_slice[:, 0] * (g * 0.85)
        else:
            delayed[offset:, 0] += src_slice[:, 0] * g
            delayed[offset:, 1] += src_slice[:, 1] * g
    delayed = fft_band_filter(delayed, low_hz=220.0, high_hz=5200.0, slope=1.5)
    out += delayed * wet

    # Multi-tap stereo room reflections
    taps_ms = [17.3, 29.7, 43.1, 61.9, 83.7, 113.3]
    room = np.zeros_like(stereo)
    for idx, ms in enumerate(taps_ms):
        off = int((ms / 1000.0) * SR)
        if off >= n:
            continue
        g = (0.55 ** idx) * 0.42
        if idx % 2 == 0:
            room[off:, 0] += stereo[: n - off, 0] * g + stereo[: n - off, 1] * (g * 0.35)
            room[off:, 1] += stereo[: n - off, 1] * (g * 0.8) + stereo[: n - off, 0] * (g * 0.45)
        else:
            room[off:, 0] += stereo[: n - off, 1] * g + stereo[: n - off, 0] * (g * 0.35)
            room[off:, 1] += stereo[: n - off, 0] * (g * 0.8) + stereo[: n - off, 1] * (g * 0.45)
    room = fft_band_filter(room, low_hz=180.0, high_hz=6800.0, slope=1.2)
    out += room * room_wet
    return out


def wrap_and_crossfade_loop(stereo_with_tail: np.ndarray, loop_samples: int, fade_ms: float = 15.0) -> np.ndarray:
    """
    Wrap any overhang tail past loop_samples back into the loop start so delay/reverb
    tails continue seamlessly across the boundary, then apply a 15ms crossfade.
    """
    loop = stereo_with_tail[:loop_samples].copy()
    tail = stereo_with_tail[loop_samples:]
    if tail.shape[0] > 0:
        overlap = min(loop_samples, tail.shape[0])
        loop[:overlap] += tail[:overlap]

    fade_n = min(loop_samples // 4, max(16, int((fade_ms / 1000.0) * SR)))
    if stereo_with_tail.shape[0] >= loop_samples + fade_n:
        # Crossfade the pre-tail end into the loop start for click-free continuity
        t = np.linspace(0.0, 1.0, fade_n)[:, None]
        w_in = np.sin(t * (math.pi / 2.0))
        w_out = np.cos(t * (math.pi / 2.0))
        head_orig = loop[:fade_n].copy()
        end_orig = loop[-fade_n:].copy()
        # Smoothly blend end -> start across the last fade_n samples & first fade_n samples
        loop[:fade_n] = head_orig * w_in + end_orig * w_out * 0.15
        loop[-fade_n:] = end_orig * w_out + head_orig * w_in * 0.15
        # Exact zero-step midpoint join at sample 0 / -1
        edge = 0.5 * (loop[0] + loop[-1])
        ramp = np.linspace(1.0, 0.0, min(64, fade_n))[:, None]
        loop[: ramp.shape[0]] = loop[: ramp.shape[0]] * (1.0 - ramp) + edge * ramp
        loop[-ramp.shape[0] :] = loop[-ramp.shape[0] :] * (1.0 - ramp[::-1]) + edge * ramp[::-1]
    return loop


# ---------------------------------------------------------------------------
# Drum Kit Generators
# ---------------------------------------------------------------------------

def drum_kick(style: str = "909") -> np.ndarray:
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    if style == "industrial":
        f_start, f_end, decay, drive = 165.0, 40.0, 0.16, 2.2
    elif style == "break":
        f_start, f_end, decay, drive = 138.0, 48.0, 0.12, 1.5
    else:
        f_start, f_end, decay, drive = 152.0, 44.0, 0.15, 1.7

    freq = f_end + (f_start - f_end) * np.exp(-t / 0.022)
    phase = 2.0 * math.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t / decay)
    click = np.sin(2.0 * math.pi * 1950.0 * t) * np.exp(-t / 0.0035) * 0.45
    mono = np.tanh((body + click) * drive) * 0.92
    mono *= np.minimum(1.0, t / 0.0015)
    return pan_stereo(mono, 0.0)


def drum_snare(rng: np.random.Generator, style: str = "punch") -> np.ndarray:
    dur = 0.28
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = 205.0 if style != "industrial" else 235.0
    freq = 122.0 + (f0 - 122.0) * np.exp(-t / 0.018)
    phase = 2.0 * math.pi * np.cumsum(freq) / SR
    body = np.sin(phase) * np.exp(-t / 0.055) * 0.65

    noise = rng.standard_normal(n)
    wires = fft_band_filter(noise, low_hz=1100.0, high_hz=9200.0, slope=1.4)
    if style == "industrial":
        metal = np.sin(2.0 * math.pi * 430.0 * t) * np.sin(2.0 * math.pi * 710.0 * t) * np.exp(-t / 0.09)
        body += metal * 0.35
    snap = wires * np.exp(-t / (0.11 if style == "gated" else 0.078)) * 0.72
    mono = np.tanh((body + snap) * 1.35) * 0.85
    # Subtle stereo width on snare wires
    w_r = np.roll(snap, 7) * 0.22
    st = np.column_stack((mono + snap * 0.12, mono + w_r))
    return st * 0.9


def drum_hat(rng: np.random.Generator, open_hat: bool = False) -> np.ndarray:
    dur = 0.28 if open_hat else 0.075
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    freqs = [317.0, 463.0, 619.0, 823.0, 1109.0, 1487.0]
    metallic = np.zeros(n, dtype=np.float64)
    for f in freqs:
        metallic += np.sign(np.sin(2.0 * math.pi * f * t))
    metallic /= len(freqs)
    noise = rng.standard_normal(n)
    combo = fft_band_filter(metallic * 0.45 + noise * 0.75, low_hz=5800.0, high_hz=15500.0, slope=1.5)
    decay = 0.11 if open_hat else 0.019
    mono = combo * np.exp(-t / decay) * (0.48 if open_hat else 0.38)
    return pan_stereo(mono, 0.22 if open_hat else -0.15)


def drum_clap(rng: np.random.Generator) -> np.ndarray:
    dur = 0.22
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = fft_band_filter(rng.standard_normal(n), low_hz=950.0, high_hz=4800.0, slope=1.4)
    env = np.zeros(n, dtype=np.float64)
    for delay_ms in (0.0, 11.0, 22.0):
        idx = int((delay_ms / 1000.0) * SR)
        if idx < n:
            env[idx:] += np.exp(-np.arange(n - idx) / (0.014 * SR)) * 0.7
    env += np.exp(-t / 0.07) * 0.45
    mono = np.tanh(noise * env * 1.4) * 0.65
    return np.column_stack((mono, np.roll(mono, 11) * 0.92))


def drum_tom(freq_hi: float = 190.0, freq_lo: float = 82.0) -> np.ndarray:
    dur = 0.24
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    freq = freq_lo + (freq_hi - freq_lo) * np.exp(-t / 0.04)
    phase = 2.0 * math.pi * np.cumsum(freq) / SR
    mono = np.tanh(np.sin(phase) * np.exp(-t / 0.095) * 1.4) * 0.72
    return pan_stereo(mono, -0.25)


def drum_crash(rng: np.random.Generator) -> np.ndarray:
    dur = 1.25
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    shimmer = np.zeros(n, dtype=np.float64)
    for f in (520.0, 773.0, 1087.0, 1523.0):
        shimmer += np.sin(2.0 * math.pi * f * t)
    hi = fft_band_filter(noise * 0.8 + shimmer * 0.12, low_hz=3800.0, high_hz=15000.0, slope=1.2)
    env = np.minimum(1.0, t / 0.008) * np.exp(-t / 0.42)
    left = hi * env * 0.42
    right = np.roll(hi, 19) * env * 0.42
    return np.column_stack((left, right))


# ---------------------------------------------------------------------------
# Instrument Synth Voices (Bass, Chords, Lead, Arp)
# ---------------------------------------------------------------------------

def fm_bass_note(freq: float, dur: float, fm_depth: float = 2.6, ratio: float = 2.0, drive: float = 1.3) -> np.ndarray:
    n = max(1, int(round(dur * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    mod_env = np.exp(-t / max(0.03, dur * 0.35))
    amp_env = adsr_env(n, attack_s=0.004, decay_s=min(0.12, dur * 0.4), sustain=0.68, release_s=min(0.04, dur * 0.25))
    mod = np.sin(2.0 * math.pi * (freq * ratio) * t) * fm_depth * mod_env
    carrier = np.sin(2.0 * math.pi * freq * t + mod)
    sub = np.sin(2.0 * math.pi * (freq * 0.5) * t) * 0.35
    sig = np.tanh((carrier + sub) * drive) * amp_env * 0.72
    return pan_stereo(sig, 0.0)


def chord_stab(freqs: list[float], dur: float, style: str = "saw") -> np.ndarray:
    n = max(1, int(round(dur * SR)))
    amp_env = adsr_env(n, attack_s=0.006, decay_s=min(0.16, dur * 0.5), sustain=0.52, release_s=min(0.08, dur * 0.3))
    stereo = np.zeros((n, 2), dtype=np.float64)
    detunes = [(-10.0, -0.55), (0.0, 0.0), (10.0, 0.55)]
    cut_hi = 4600.0 if style == "bright" else 3400.0
    cut_lo = 1100.0 if style == "bright" else 750.0
    for f in freqs:
        for det, pan in detunes:
            voice = synth_harmonic_saw(f, dur, cutoff_start=cut_hi, cutoff_end=cut_lo, resonance=0.18, detune_cents=det)
            stereo += pan_stereo(voice, pan)
    stereo /= max(1.0, len(freqs) * 1.4)
    stereo *= amp_env[:, None] * 0.55
    return stereo


def lead_note(freq: float, dur: float, tone: str = "arcade", vibrato: float = 0.0045) -> np.ndarray:
    n = max(1, int(round(dur * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    vib_mask = np.clip((t - 0.07) / 0.08, 0.0, 1.0)
    vib = 1.0 + vibrato * vib_mask * np.sin(2.0 * math.pi * 5.6 * t)
    inst_freq = freq * vib
    phase = np.cumsum(inst_freq / SR)
    dt = inst_freq / SR

    if tone == "brass":
        v1 = polyblep_saw(phase, dt)
        v2 = polyblep_saw(phase * 1.004, dt * 1.004)
        raw = fft_band_filter(0.55 * v1 + 0.45 * v2, high_hz=4800.0, slope=1.5)
    elif tone == "cyber":
        v1 = polyblep_square(phase, dt, pw=0.36)
        v2 = polyblep_saw(phase * 0.997, dt * 0.997)
        raw = fft_band_filter(0.6 * v1 + 0.4 * v2, high_hz=5400.0, slope=1.4)
    else:
        v1 = polyblep_square(phase, dt, pw=0.45)
        v2 = np.sin(2.0 * math.pi * phase * 2.0) * 0.25
        raw = fft_band_filter(0.75 * v1 + v2, high_hz=5800.0, slope=1.4)

    env = adsr_env(n, attack_s=0.008, decay_s=min(0.11, dur * 0.35), sustain=0.72, release_s=min(0.05, dur * 0.25))
    mono = raw * env * 0.44
    return pan_stereo(mono, 0.08)


def arp_pluck(freq: float, dur: float, pan: float = 0.0) -> np.ndarray:
    n = max(1, int(round(dur * SR)))
    t = np.arange(n, dtype=np.float64) / SR
    voice = synth_harmonic_saw(freq, dur, cutoff_start=5200.0, cutoff_end=1200.0, resonance=0.22)
    env = np.minimum(1.0, t / 0.003) * np.exp(-t / max(0.04, dur * 0.55))
    return pan_stereo(voice * env * 0.34, pan)


# ---------------------------------------------------------------------------
# Track Sequencer & 7 BGM Arrangements
# ---------------------------------------------------------------------------

def place(buf: np.ndarray, sample_idx: int, clip: np.ndarray, gain: float = 1.0) -> None:
    if sample_idx >= buf.shape[0] or sample_idx < 0:
        return
    end = min(buf.shape[0], sample_idx + clip.shape[0])
    length = end - sample_idx
    if length > 0:
        buf[sample_idx:end] += clip[:length] * gain


def render_bgm_loop(spec: dict, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    bpm = spec["bpm"]
    bars = 8
    steps_per_bar = 16
    total_steps = bars * steps_per_bar
    step_s = 60.0 / bpm / 4.0
    loop_samples = int(round(bars * 4.0 * 60.0 / bpm * SR))
    # Extra 1.2s tail for delay/reverb wrap-around
    buf = np.zeros((loop_samples + int(1.2 * SR), 2), dtype=np.float64)

    drums = np.zeros_like(buf)
    music = np.zeros_like(buf)

    kick = drum_kick(spec["kick_style"])
    snare = drum_snare(rng, spec["snare_style"])
    clap = drum_clap(rng)
    ch = drum_hat(rng, open_hat=False)
    oh = drum_hat(rng, open_hat=True)
    crash = drum_crash(rng)
    tom_hi = drum_tom(210.0, 95.0)
    tom_lo = drum_tom(140.0, 65.0)

    kick_steps = set(spec["kick_pat"])
    snare_steps = set(spec["snare_pat"])
    oh_steps = set(spec.get("oh_pat", []))
    ch_steps = set(spec.get("ch_pat", range(0, 16, 2)))
    clap_steps = set(spec.get("clap_pat", []))

    kick_times: list[int] = []

    for bar in range(bars):
        for s in range(steps_per_bar):
            step_idx = bar * steps_per_bar + s
            pos = int(round(step_idx * step_s * SR))

            if s in kick_steps or (bar == 7 and s in (12, 14) and spec.get("fill_kicks", False)):
                place(drums, pos, kick, 0.92)
                kick_times.append(pos)
            if s in snare_steps:
                place(drums, pos, snare, 0.85)
            if s in clap_steps and bar >= 4:
                place(drums, pos, clap, 0.55)
            if s in oh_steps:
                place(drums, pos, oh, 0.62)
            elif s in ch_steps:
                vel = 0.68 if s % 4 == 0 else (0.50 if s % 2 == 0 else 0.34)
                place(drums, pos, ch, vel)

        # Turnaround fills on bar 3 and bar 7
        if bar in (3, 7):
            for fill_s, tom_clip, g in ((12, tom_hi, 0.72), (13, tom_hi, 0.62), (14, tom_lo, 0.78), (15, snare, 0.72)):
                pos = int(round((bar * 16 + fill_s) * step_s * SR))
                place(drums, pos, tom_clip, g)
        if bar in (0, 4):
            place(drums, int(round(bar * 16 * step_s * SR)), crash, 0.55)

    # Bassline
    bass_pat = spec["bass_pat"]
    for bar in range(bars):
        bar_notes = bass_pat[bar % len(bass_pat)]
        for s, nname, dur_steps in bar_notes:
            pos = int(round((bar * 16 + s) * step_s * SR))
            clip = fm_bass_note(
                note(nname),
                dur_steps * step_s * 0.94,
                fm_depth=spec.get("fm_depth", 2.6),
                ratio=spec.get("fm_ratio", 2.0),
                drive=spec.get("bass_drive", 1.3),
            )
            place(music, pos, clip, 0.82)

    # Chord stabs
    chord_prog = spec["chords"]
    stab_steps = spec.get("stab_steps", [0, 6, 10])
    for bar in range(bars):
        chord_notes = [note(n) for n in chord_prog[bar % len(chord_prog)]]
        for s in stab_steps:
            pos = int(round((bar * 16 + s) * step_s * SR))
            dur = (3.2 if s == 0 else 2.2) * step_s
            clip = chord_stab(chord_notes, dur, style=spec.get("chord_style", "saw"))
            place(music, pos, clip, 0.78)

    # Arpeggio layer (bars 2..7 or all bars)
    arp_pat = spec.get("arp_pat")
    if arp_pat:
        for bar in range(bars):
            chord_names = chord_prog[bar % len(chord_prog)]
            for s in range(16):
                if s % 2 == 0 or spec.get("arp_16th", False):
                    idx = arp_pat[s % len(arp_pat)] % len(chord_names)
                    freq = note(chord_names[idx]) * (2.0 if (bar >= 4 and s % 4 == 2) else 1.0)
                    pos = int(round((bar * 16 + s) * step_s * SR))
                    pan = -0.35 if (s % 4 < 2) else 0.35
                    place(music, pos, arp_pluck(freq, step_s * 0.85, pan=pan), 0.55 if bar < 4 else 0.72)

    # Lead melody
    lead_seq = spec["lead"]
    for bar_idx, s, nname, dur_steps in lead_seq:
        pos = int(round((bar_idx * 16 + s) * step_s * SR))
        freq = note(nname)
        clip = lead_note(freq, dur_steps * step_s * 0.95, tone=spec.get("lead_tone", "arcade"))
        place(music, pos, clip, 0.85)
        if bar_idx >= 4 and spec.get("double_octave_b", False):
            clip_oct = lead_note(freq * 2.0, dur_steps * step_s * 0.9, tone=spec.get("lead_tone", "arcade"))
            place(music, pos, clip_oct, 0.28)

    # Sidechain ducking on music bus synced to kick hits
    sc = np.ones(music.shape[0], dtype=np.float64)
    sc_len = int(0.14 * SR)
    sc_curve = 1.0 - 0.38 * np.exp(-np.arange(sc_len) / (0.045 * SR))
    for kpos in kick_times:
        end = min(sc.shape[0], kpos + sc_len)
        sc[kpos:end] = np.minimum(sc[kpos:end], sc_curve[: end - kpos])
    music *= sc[:, None]

    # Stereo delay & room ambience on music bus
    music = add_stereo_delay_reverb(
        music,
        delay_s=step_s * 3.0,
        feedback=0.30,
        wet=0.22,
        room_wet=0.18,
    )
    # Subtle room glue on drums
    drums = add_stereo_delay_reverb(drums, delay_s=0.045, feedback=0.08, wet=0.04, room_wet=0.12)

    mix = drums * 0.88 + music * 0.86
    looped = wrap_and_crossfade_loop(mix, loop_samples, fade_ms=15.0)
    return normalize_stereo(looped, target_peak=0.88)


def render_victory_fanfare() -> np.ndarray:
    """128 BPM C major Arcade Victory Fanfare (~5.0s one-shot)."""
    bpm = 128.0
    step_s = 60.0 / bpm / 4.0
    dur = 5.0
    n = int(round(dur * SR))
    buf = np.zeros((n, 2), dtype=np.float64)
    rng = np.random.default_rng(707)

    snare = drum_snare(rng, "punch")
    kick = drum_kick("909")
    crash = drum_crash(rng)

    # Crisp snare pickup + big downbeat
    for s, g in ((0, 0.45), (1, 0.55), (2, 0.65), (3, 0.8), (4, 0.95)):
        place(buf, int(s * step_s * 0.5 * SR), snare, g * 0.65)
    t0 = int(0.28 * SR)
    place(buf, t0, kick, 0.95)
    place(buf, t0, crash, 0.75)

    melody = [
        (0.28, "G4", 0.14), (0.42, "C5", 0.14), (0.56, "E5", 0.16), (0.74, "G5", 0.36),
        (1.12, "F5", 0.14), (1.28, "E5", 0.14), (1.44, "D5", 0.18), (1.64, "E5", 0.28),
        (1.94, "A4", 0.14), (2.10, "B4", 0.14), (2.26, "C5", 2.20),
    ]
    for sec, nname, ndur in melody:
        pos = int(sec * SR)
        place(buf, pos, lead_note(note(nname), ndur, tone="brass"), 0.85)
        place(buf, pos, lead_note(note(nname) * 0.5, ndur, tone="arcade"), 0.35)

    # Big heroic chord progression + ending Cmaj9 shimmer
    chords = [
        (0.28, ["C4", "E4", "G4", "C5"], 0.80),
        (1.12, ["F3", "A3", "C4", "F4"], 0.78),
        (1.94, ["G3", "B3", "D4", "G4"], 0.32),
        (2.26, ["C4", "E4", "G4", "B4", "D5"], 2.25),
    ]
    for sec, cnotes, cdur in chords:
        pos = int(sec * SR)
        place(buf, pos, chord_stab([note(x) for x in cnotes], cdur, style="bright"), 0.78)
        place(buf, pos, fm_bass_note(note(cnotes[0]) * 0.5, cdur, fm_depth=1.8), 0.75)

    # Shimmering arpeggio flourish on final chord
    shimmer = ["C5", "E5", "G5", "B5", "C6", "E6", "G6"]
    for idx, nname in enumerate(shimmer):
        pos = int((2.28 + idx * 0.085) * SR)
        place(buf, pos, arp_pluck(note(nname), 0.75, pan=(-0.5 + idx * 0.16)), 0.55)

    buf = add_stereo_delay_reverb(buf, delay_s=0.22, feedback=0.35, wet=0.28, room_wet=0.26)
    # Clean fade-out at the end of the 5s one-shot
    fade_n = int(0.45 * SR)
    buf[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)[:, None]
    return normalize_stereo(buf, target_peak=0.88)


BGM_SPECS = {
    "bgm-stage1": {
        "bpm": 118.0,
        "kick_style": "909",
        "snare_style": "punch",
        "kick_pat": [0, 3, 6, 8, 10, 14],
        "snare_pat": [4, 12],
        "clap_pat": [4, 12],
        "oh_pat": [2, 10],
        "ch_pat": [0, 1, 4, 5, 6, 8, 9, 12, 13, 14, 15],
        "fm_depth": 3.0,
        "fm_ratio": 2.0,
        "bass_pat": [
            [(0, "D2", 2), (3, "D3", 1), (4, "D2", 2), (7, "F2", 1), (8, "G2", 2), (10, "A2", 2), (12, "C3", 2), (14, "A2", 2)],
            [(0, "Bb1", 2), (3, "Bb2", 1), (4, "Bb1", 2), (7, "D2", 1), (8, "F2", 2), (10, "G2", 2), (12, "A2", 2), (14, "G2", 2)],
            [(0, "G1", 2), (3, "G2", 1), (4, "G1", 2), (7, "Bb1", 1), (8, "D2", 2), (10, "F2", 2), (12, "G2", 2), (14, "F2", 2)],
            [(0, "A1", 2), (3, "A2", 1), (4, "A1", 2), (6, "C2", 2), (8, "C#2", 2), (10, "E2", 2), (12, "G2", 2), (14, "E2", 2)],
        ],
        "chords": [
            ["D4", "F4", "A4", "C5"],
            ["Bb3", "D4", "F4", "A4"],
            ["G3", "Bb3", "D4", "F4"],
            ["A3", "C#4", "E4", "G4"],
        ],
        "stab_steps": [0, 3, 10, 14],
        "chord_style": "bright",
        "arp_pat": [0, 2, 1, 3, 2, 0, 3, 1],
        "lead_tone": "brass",
        "double_octave_b": True,
        "lead": [
            (0, 0, "D5", 3), (0, 3, "F5", 3), (0, 6, "A5", 4), (0, 10, "G5", 2), (0, 12, "F5", 2), (0, 14, "D5", 2),
            (1, 0, "F5", 3), (1, 3, "D5", 3), (1, 6, "Bb4", 4), (1, 10, "C5", 3), (1, 13, "D5", 3),
            (2, 0, "G5", 3), (2, 3, "F5", 3), (2, 6, "D5", 4), (2, 10, "Bb4", 3), (2, 13, "C5", 3),
            (3, 0, "E5", 4), (3, 4, "C#5", 4), (3, 8, "A4", 4), (3, 12, "C#5", 2), (3, 14, "E5", 2),
            (4, 0, "A5", 3), (4, 3, "F5", 3), (4, 6, "D5", 2), (4, 8, "F5", 2), (4, 10, "A5", 3), (4, 13, "C6", 3),
            (5, 0, "Bb5", 4), (5, 4, "A5", 2), (5, 6, "G5", 2), (5, 8, "F5", 4), (5, 12, "D5", 4),
            (6, 0, "G5", 3), (6, 3, "A5", 3), (6, 6, "Bb5", 4), (6, 10, "A5", 3), (6, 13, "G5", 3),
            (7, 0, "A5", 4), (7, 4, "G5", 2), (7, 6, "E5", 2), (7, 8, "C#5", 4), (7, 12, "E5", 4),
        ],
    },
    "bgm-stage2": {
        "bpm": 124.0,
        "kick_style": "909",
        "snare_style": "gated",
        "kick_pat": [0, 4, 6, 8, 12, 14],
        "snare_pat": [4, 12],
        "clap_pat": [12],
        "oh_pat": [2, 6, 10, 14],
        "ch_pat": [0, 4, 8, 12],
        "fm_depth": 3.4,
        "fm_ratio": 1.0,
        "bass_drive": 1.65,
        "bass_pat": [
            [(0, "E2", 2), (2, "E2", 2), (4, "E2", 2), (6, "G2", 2), (8, "E2", 2), (10, "B2", 2), (12, "A2", 2), (14, "G2", 2)],
            [(0, "C2", 2), (2, "C2", 2), (4, "C2", 2), (6, "E2", 2), (8, "D2", 2), (10, "D2", 2), (12, "F#2", 2), (14, "D2", 2)],
            [(0, "A1", 2), (2, "A1", 2), (4, "C2", 2), (6, "E2", 2), (8, "G1", 2), (10, "B1", 2), (12, "D2", 2), (14, "B1", 2)],
            [(0, "B1", 2), (2, "B1", 2), (4, "D#2", 2), (6, "F#2", 2), (8, "B2", 2), (10, "A2", 2), (12, "G2", 2), (14, "F#2", 2)],
        ],
        "chords": [
            ["E3", "B3", "E4", "G4"],
            ["C3", "G3", "D4", "F#4"],
            ["A3", "E4", "G4", "B4"],
            ["B3", "F#4", "A4", "D#5"],
        ],
        "stab_steps": [0, 4, 8, 12],
        "chord_style": "saw",
        "arp_pat": [0, 1, 2, 3, 2, 1, 3, 0],
        "lead_tone": "cyber",
        "double_octave_b": True,
        "lead": [
            (0, 0, "E5", 4), (0, 4, "G5", 2), (0, 6, "F#5", 2), (0, 8, "E5", 4), (0, 12, "B4", 4),
            (1, 0, "C5", 4), (1, 4, "E5", 2), (1, 6, "D5", 2), (1, 8, "A4", 4), (1, 12, "D5", 4),
            (2, 0, "E5", 3), (2, 3, "G5", 3), (2, 6, "A5", 4), (2, 10, "G5", 3), (2, 13, "E5", 3),
            (3, 0, "F#5", 6), (3, 6, "D#5", 4), (3, 10, "B4", 3), (3, 13, "D#5", 3),
            (4, 0, "B5", 4), (4, 4, "G5", 2), (4, 6, "A5", 2), (4, 8, "B5", 4), (4, 12, "E5", 4),
            (5, 0, "G5", 4), (5, 4, "F#5", 4), (5, 8, "D5", 4), (5, 12, "A5", 4),
            (6, 0, "E5", 3), (6, 3, "F#5", 3), (6, 6, "G5", 4), (6, 10, "A5", 3), (6, 13, "G5", 3),
            (7, 0, "F#5", 4), (7, 4, "D#5", 4), (7, 8, "B4", 4), (7, 12, "F#5", 4),
        ],
    },
    "bgm-stage3": {
        "bpm": 130.0,
        "kick_style": "break",
        "snare_style": "punch",
        "kick_pat": [0, 3, 10],
        "snare_pat": [4, 7, 9, 12, 15],
        "clap_pat": [4, 12],
        "oh_pat": [6, 14],
        "ch_pat": list(range(16)),
        "arp_16th": True,
        "fm_depth": 2.9,
        "fm_ratio": 3.0,
        "bass_drive": 1.5,
        "bass_pat": [
            [(0, "F#1", 3), (3, "F#2", 2), (6, "A2", 2), (10, "F#1", 3), (13, "E2", 3)],
            [(0, "D2", 3), (3, "D3", 2), (6, "A2", 2), (10, "E2", 3), (13, "B2", 3)],
            [(0, "B1", 3), (3, "B2", 2), (6, "F#2", 2), (10, "C#2", 3), (13, "G#2", 3)],
            [(0, "C#2", 3), (3, "C#3", 2), (6, "E2", 2), (10, "G#2", 3), (13, "B2", 3)],
        ],
        "chords": [
            ["F#3", "A3", "C#4", "E4"],
            ["D3", "F#3", "A3", "E4"],
            ["B3", "D4", "F#4", "A4"],
            ["C#4", "E4", "G#4", "B4"],
        ],
        "stab_steps": [0, 3, 10],
        "chord_style": "bright",
        "arp_pat": [0, 2, 3, 1, 2, 0, 3, 2, 1, 3, 2, 0, 3, 1, 2, 3],
        "lead_tone": "cyber",
        "double_octave_b": True,
        "lead": [
            (0, 0, "C#5", 3), (0, 3, "F#5", 3), (0, 6, "A5", 4), (0, 10, "G#5", 3), (0, 13, "F#5", 3),
            (1, 0, "A5", 4), (1, 4, "F#5", 2), (1, 6, "E5", 4), (1, 10, "D5", 3), (1, 13, "E5", 3),
            (2, 0, "F#5", 3), (2, 3, "D5", 3), (2, 6, "B4", 4), (2, 10, "C#5", 3), (2, 13, "E5", 3),
            (3, 0, "G#5", 6), (3, 6, "E5", 4), (3, 10, "C#5", 6),
            (4, 0, "F#5", 2), (4, 2, "G#5", 2), (4, 4, "A5", 4), (4, 8, "C#6", 4), (4, 12, "A5", 4),
            (5, 0, "B5", 3), (5, 3, "A5", 3), (5, 6, "F#5", 4), (5, 10, "E5", 6),
            (6, 0, "D5", 3), (6, 3, "E5", 3), (6, 6, "F#5", 4), (6, 10, "G#5", 3), (6, 13, "A5", 3),
            (7, 0, "G#5", 4), (7, 4, "E#5", 4), (7, 8, "C#5", 4), (7, 12, "G#5", 4),
        ],
    },
    "bgm-stage4": {
        "bpm": 136.0,
        "kick_style": "industrial",
        "snare_style": "gated",
        "kick_pat": [0, 2, 4, 6, 8, 10, 12, 14],
        "snare_pat": [4, 12],
        "clap_pat": [4, 12],
        "oh_pat": [2, 6, 10, 14],
        "ch_pat": list(range(16)),
        "fill_kicks": True,
        "fm_depth": 3.5,
        "fm_ratio": 2.0,
        "bass_drive": 1.8,
        "bass_pat": [
            [(0, "G1", 2), (2, "G1", 2), (4, "G2", 2), (6, "G1", 2), (8, "Bb1", 2), (10, "G1", 2), (12, "C2", 2), (14, "D2", 2)],
            [(0, "Eb2", 2), (2, "Eb2", 2), (4, "Eb3", 2), (6, "Eb2", 2), (8, "D2", 2), (10, "C2", 2), (12, "Bb1", 2), (14, "G1", 2)],
            [(0, "C2", 2), (2, "C2", 2), (4, "C3", 2), (6, "Bb2", 2), (8, "A2", 2), (10, "G2", 2), (12, "F2", 2), (14, "Eb2", 2)],
            [(0, "D2", 2), (2, "D2", 2), (4, "F#2", 2), (6, "A2", 2), (8, "D3", 2), (10, "C3", 2), (12, "Bb2", 2), (14, "A2", 2)],
        ],
        "chords": [
            ["G3", "Bb3", "D4", "G4"],
            ["Eb3", "G3", "Bb3", "Eb4"],
            ["C3", "Eb3", "G3", "C4"],
            ["D3", "F#3", "A3", "D4"],
        ],
        "stab_steps": [0, 4, 8, 12],
        "chord_style": "saw",
        "arp_pat": [0, 2, 3, 1, 2, 3, 0, 2],
        "lead_tone": "brass",
        "double_octave_b": True,
        "lead": [
            (0, 0, "G5", 3), (0, 3, "Bb5", 3), (0, 6, "D6", 4), (0, 10, "C6", 3), (0, 13, "Bb5", 3),
            (1, 0, "Eb5", 4), (1, 4, "G5", 2), (1, 6, "Bb5", 4), (1, 10, "A5", 3), (1, 13, "G5", 3),
            (2, 0, "C5", 3), (2, 3, "Eb5", 3), (2, 6, "G5", 4), (2, 10, "F5", 3), (2, 13, "Eb5", 3),
            (3, 0, "F#5", 4), (3, 4, "D5", 4), (3, 8, "A5", 4), (3, 12, "F#5", 4),
            (4, 0, "D5", 2), (4, 2, "G5", 2), (4, 4, "Bb5", 4), (4, 8, "D6", 4), (4, 12, "C6", 4),
            (5, 0, "Bb5", 3), (5, 3, "G5", 3), (5, 6, "Eb5", 4), (5, 10, "G5", 3), (5, 13, "Bb5", 3),
            (6, 0, "C6", 3), (6, 3, "Bb5", 3), (6, 6, "A5", 4), (6, 10, "G5", 3), (6, 13, "Eb5", 3),
            (7, 0, "F#5", 4), (7, 4, "A5", 4), (7, 8, "D6", 4), (7, 12, "A5", 4),
        ],
    },
    "bgm-stage5": {
        "bpm": 142.0,
        "kick_style": "909",
        "snare_style": "gated",
        "kick_pat": [0, 3, 6, 8, 11, 14],
        "snare_pat": [4, 12],
        "clap_pat": [4, 12],
        "oh_pat": [2, 6, 10, 14],
        "ch_pat": list(range(16)),
        "arp_16th": True,
        "fill_kicks": True,
        "fm_depth": 3.2,
        "fm_ratio": 2.0,
        "bass_drive": 1.6,
        "bass_pat": [
            [(0, "A1", 2), (2, "A2", 2), (4, "A1", 2), (6, "C2", 2), (8, "E2", 2), (10, "A2", 2), (12, "G2", 2), (14, "E2", 2)],
            [(0, "F1", 2), (2, "F2", 2), (4, "F1", 2), (6, "A1", 2), (8, "C2", 2), (10, "F2", 2), (12, "E2", 2), (14, "C2", 2)],
            [(0, "D2", 2), (2, "D3", 2), (4, "D2", 2), (6, "F2", 2), (8, "A2", 2), (10, "G2", 2), (12, "F2", 2), (14, "D2", 2)],
            [(0, "E2", 2), (2, "E3", 2), (4, "G#2", 2), (6, "B2", 2), (8, "E3", 2), (10, "D3", 2), (12, "B2", 2), (14, "G#2", 2)],
        ],
        "chords": [
            ["A3", "C4", "E4", "A4"],
            ["F3", "A3", "C4", "F4"],
            ["D3", "F3", "A3", "D4"],
            ["E3", "G#3", "B3", "E4"],
        ],
        "stab_steps": [0, 3, 6, 10, 14],
        "chord_style": "bright",
        "arp_pat": [0, 1, 2, 3, 2, 1, 3, 2],
        "lead_tone": "brass",
        "double_octave_b": True,
        "lead": [
            (0, 0, "A5", 4), (0, 4, "E5", 2), (0, 6, "G5", 2), (0, 8, "A5", 4), (0, 12, "C6", 4),
            (1, 0, "B5", 3), (1, 3, "A5", 3), (1, 6, "F5", 4), (1, 10, "A5", 3), (1, 13, "C6", 3),
            (2, 0, "D6", 4), (2, 4, "C6", 2), (2, 6, "A5", 4), (2, 10, "F5", 3), (2, 13, "D5", 3),
            (3, 0, "E5", 4), (3, 4, "G#5", 4), (3, 8, "B5", 4), (3, 12, "E6", 4),
            (4, 0, "C6", 3), (4, 3, "B5", 3), (4, 6, "A5", 4), (4, 10, "E5", 3), (4, 13, "A5", 3),
            (5, 0, "F5", 3), (5, 3, "G5", 3), (5, 6, "A5", 4), (5, 10, "C6", 3), (5, 13, "A5", 3),
            (6, 0, "D6", 3), (6, 3, "C6", 3), (6, 6, "B5", 4), (6, 10, "A5", 3), (6, 13, "F5", 3),
            (7, 0, "E5", 4), (7, 4, "B5", 4), (7, 8, "G#5", 4), (7, 12, "E5", 4),
        ],
    },
    "bgm-boss": {
        "bpm": 148.0,
        "kick_style": "industrial",
        "snare_style": "industrial",
        "kick_pat": [0, 2, 4, 6, 8, 10, 12, 14, 15],
        "snare_pat": [4, 12],
        "clap_pat": [4, 12],
        "oh_pat": [2, 6, 10, 14],
        "ch_pat": list(range(16)),
        "arp_16th": True,
        "fill_kicks": True,
        "fm_depth": 4.2,
        "fm_ratio": 1.5,
        "bass_drive": 2.0,
        "bass_pat": [
            [(0, "C2", 2), (2, "C2", 2), (4, "Db2", 2), (6, "C2", 2), (8, "G1", 2), (10, "C2", 2), (12, "Eb2", 2), (14, "Db2", 2)],
            [(0, "C2", 2), (2, "C2", 2), (4, "F2", 2), (6, "Eb2", 2), (8, "Db2", 2), (10, "C2", 2), (12, "Bb1", 2), (14, "G1", 2)],
            [(0, "F1", 2), (2, "F2", 2), (4, "Ab2", 2), (6, "G2", 2), (8, "F2", 2), (10, "Eb2", 2), (12, "Db2", 2), (14, "C2", 2)],
            [(0, "G1", 2), (2, "G2", 2), (4, "B2", 2), (6, "D3", 2), (8, "Db3", 2), (10, "B2", 2), (12, "G2", 2), (14, "F2", 2)],
        ],
        "chords": [
            ["C3", "G3", "C4", "Eb4"],
            ["Db3", "Ab3", "Db4", "F4"],
            ["F3", "C4", "Ab4", "C5"],
            ["G3", "B3", "F4", "Ab4"],
        ],
        "stab_steps": [0, 3, 6, 10, 12],
        "chord_style": "saw",
        "arp_pat": [0, 3, 1, 2, 3, 0, 2, 1],
        "lead_tone": "cyber",
        "double_octave_b": True,
        "lead": [
            (0, 0, "C5", 2), (0, 2, "Db5", 2), (0, 4, "E5", 4), (0, 8, "G5", 4), (0, 12, "Eb5", 2), (0, 14, "Db5", 2),
            (1, 0, "C5", 4), (1, 4, "G4", 4), (1, 8, "Db5", 4), (1, 12, "B4", 4),
            (2, 0, "F5", 3), (2, 3, "G5", 3), (2, 6, "Ab5", 4), (2, 10, "G5", 3), (2, 13, "F5", 3),
            (3, 0, "G5", 4), (3, 4, "F5", 2), (3, 6, "D5", 2), (3, 8, "B4", 4), (3, 12, "G5", 4),
            (4, 0, "C6", 3), (4, 3, "B5", 3), (4, 6, "Ab5", 4), (4, 10, "G5", 3), (4, 13, "Eb5", 3),
            (5, 0, "Db5", 3), (5, 3, "Eb5", 3), (5, 6, "F5", 4), (5, 10, "G5", 6),
            (6, 0, "Ab5", 3), (6, 3, "G5", 3), (6, 6, "F5", 4), (6, 10, "Eb5", 3), (6, 13, "Db5", 3),
            (7, 0, "G5", 4), (7, 4, "Ab5", 4), (7, 8, "B5", 4), (7, 12, "G5", 4),
        ],
    },
}


# ---------------------------------------------------------------------------
# Master Normalization & File Export
# ---------------------------------------------------------------------------

def normalize_stereo(stereo: np.ndarray, target_peak: float = 0.9) -> np.ndarray:
    peak = float(np.max(np.abs(stereo)))
    if peak < 1e-8:
        return stereo
    return np.clip(stereo * (target_peak / peak), -0.99, 0.99)


def write_wav(path: Path, stereo: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(stereo, -1.0, 1.0) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def encode_master(wav_path: Path, out_stem: Path, is_bgm: bool) -> None:
    af = BGM_FILTER if is_bgm else SFX_FILTER
    ogg_bitrate = "96k" if is_bgm else "64k"
    mp3_bitrate = "112k" if is_bgm else "96k"

    ogg_path = out_stem.with_suffix(".ogg")
    mp3_path = out_stem.with_suffix(".mp3")

    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(wav_path),
            "-af", af,
            "-c:a", "libopus", "-b:a", ogg_bitrate,
            str(ogg_path),
        ],
        check=True,
    )
    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(wav_path),
            "-af", af,
            "-ar", "44100",
            "-c:a", "libmp3lame", "-b:a", mp3_bitrate,
            str(mp3_path),
        ],
        check=True,
    )
    wav_path.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# 24 Layered Foley / DSP SFX Generators
# ---------------------------------------------------------------------------

def sfx_whoosh(heavy: bool) -> np.ndarray:
    rng = np.random.default_rng(101 if heavy else 100)
    dur = 0.20 if heavy else 0.12
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    noise = rng.standard_normal(n)
    lo = 150.0 if heavy else 260.0
    hi = 760.0 if heavy else 1350.0
    band = fft_band_filter(noise, low_hz=lo, high_hz=hi * 2.2, slope=1.3)
    # Doppler pitch sweep body
    freq = (540.0 if heavy else 820.0) * np.exp(-t / (0.09 if heavy else 0.055))
    body = np.sin(2.0 * math.pi * np.cumsum(freq) / SR) * 0.22
    env = np.sin(math.pi * (t / dur)) ** 1.3
    mono = (band * 0.85 + body) * env
    # Subtle L->R stereo sweep
    pan = np.linspace(-0.45, 0.45, n)
    ang = (pan + 1.0) * (math.pi / 4.0)
    return normalize_stereo(np.column_stack((mono * np.cos(ang), mono * np.sin(ang))), 0.88)


def sfx_hit(level: str) -> np.ndarray:
    rng = np.random.default_rng({"light": 201, "medium": 202, "heavy": 203, "finisher": 204}[level])
    cfg = {
        "light":    (0.14, 150.0, 48.0, 0.055, 1900.0, 0.032, 1.4, False),
        "medium":   (0.19, 165.0, 44.0, 0.075, 1550.0, 0.045, 1.7, False),
        "heavy":    (0.26, 175.0, 38.0, 0.105, 1250.0, 0.060, 2.0, False),
        "finisher": (0.42, 185.0, 28.0, 0.160, 1100.0, 0.085, 2.3, True),
    }[level]
    dur, f0, f1, thud_dec, hp_f, crack_dec, drive, is_fin = cfg
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    freq = f1 + (f0 - f1) * np.exp(-t / 0.020)
    thud = np.sin(2.0 * math.pi * np.cumsum(freq) / SR) * np.exp(-t / thud_dec)
    slap_f = 340.0 * np.exp(-t / 0.015) + 120.0
    slap = np.sin(2.0 * math.pi * np.cumsum(slap_f) / SR) * np.exp(-t / 0.022) * 0.5

    noise = rng.standard_normal(n)
    crack = fft_band_filter(noise, low_hz=hp_f, high_hz=11500.0, slope=1.3) * np.exp(-t / crack_dec) * 0.85

    mono = np.tanh((thud * 0.85 + slap + crack) * drive)
    if is_fin:
        sub_f = 88.0 * np.exp(-t / 0.14) + 28.0
        sub = np.sin(2.0 * math.pi * np.cumsum(sub_f) / SR) * np.exp(-t / 0.22) * 0.75
        mono = np.tanh((mono + sub) * 1.25)

    st = np.column_stack((mono, np.roll(mono, 5) * 0.94 + crack * 0.12))
    st = add_stereo_delay_reverb(st, delay_s=0.045, feedback=0.14, wet=0.08, room_wet=0.22 if is_fin else 0.12)
    return normalize_stereo(st, 0.92)


def sfx_nunchaku(finisher: bool) -> np.ndarray:
    rng = np.random.default_rng(215 if finisher else 214)
    dur = 0.36 if finisher else 0.19
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR

    def wood_tap(offset_s: float, pitch_mult: float, amp: float) -> np.ndarray:
        idx = int(offset_s * SR)
        if idx >= n:
            return np.zeros(n)
        tl = np.arange(n - idx, dtype=np.float64) / SR
        f = (720.0 * pitch_mult) * np.exp(-tl / 0.025) + 290.0 * pitch_mult
        wood = np.sin(2.0 * math.pi * np.cumsum(f) / SR) * np.exp(-tl / 0.036)
        wood += 0.45 * np.sin(2.0 * math.pi * 1380.0 * pitch_mult * tl) * np.exp(-tl / 0.018)
        clack = fft_band_filter(rng.standard_normal(n - idx), low_hz=1100.0, high_hz=4200.0, slope=1.5)
        clack *= np.exp(-tl / 0.026) * 0.75
        out = np.zeros(n)
        out[idx:] = (wood + clack) * amp
        return out

    mono = wood_tap(0.0, 1.0, 0.9) + wood_tap(0.032, 1.18, 0.65)
    # Body impact
    bf = (170.0 if finisher else 145.0) * np.exp(-t / 0.025) + (36.0 if finisher else 48.0)
    body = np.sin(2.0 * math.pi * np.cumsum(bf) / SR) * np.exp(-t / (0.14 if finisher else 0.075))
    mono = np.tanh((mono + body * (1.05 if finisher else 0.72)) * 1.6)
    if finisher:
        mono += wood_tap(0.075, 0.92, 0.75)
    st = np.column_stack((mono, np.roll(mono, 8) * 0.95))
    st = add_stereo_delay_reverb(st, delay_s=0.055, feedback=0.18, wet=0.10, room_wet=0.16)
    return normalize_stereo(st, 0.92)


def sfx_guard() -> np.ndarray:
    rng = np.random.default_rng(301)
    dur = 0.16
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 420.0 * np.exp(-t / 0.032) + 155.0
    body = np.sin(2.0 * math.pi * np.cumsum(f) / SR) * np.exp(-t / 0.055)
    thump = fft_band_filter(rng.standard_normal(n), low_hz=250.0, high_hz=1600.0, slope=1.4) * np.exp(-t / 0.035)
    mono = np.tanh((body * 0.85 + thump * 0.65) * 1.4)
    return normalize_stereo(pan_stereo(mono, 0.0), 0.88)


def sfx_just_guard() -> np.ndarray:
    rng = np.random.default_rng(302)
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    ring = (
        0.55 * np.sin(2.0 * math.pi * 1100.0 * t) * np.exp(-t / 0.16)
        + 0.45 * np.sin(2.0 * math.pi * 1650.0 * t) * np.exp(-t / 0.13)
        + 0.32 * np.sin(2.0 * math.pi * 2475.0 * t) * np.exp(-t / 0.09)
    )
    spark = fft_band_filter(rng.standard_normal(n), low_hz=3200.0, high_hz=12000.0) * np.exp(-t / 0.025) * 0.6
    st = np.column_stack((ring + spark * 0.8, ring * 0.96 + np.roll(spark, 11) * 0.8))
    st = add_stereo_delay_reverb(st, delay_s=0.07, feedback=0.22, wet=0.16, room_wet=0.20)
    return normalize_stereo(st, 0.90)


def sfx_guard_break() -> np.ndarray:
    rng = np.random.default_rng(303)
    dur = 0.38
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    shatter = fft_band_filter(rng.standard_normal(n), low_hz=1400.0, high_hz=11500.0) * np.exp(-t / 0.12)
    st = np.zeros((n, 2), dtype=np.float64)
    for idx, f0 in enumerate((340.0, 240.0, 145.0)):
        off = int(idx * 0.042 * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        f = 58.0 + (f0 - 58.0) * np.exp(-tl / 0.07)
        saw = polyblep_saw(np.cumsum(f / SR), f / SR) * np.exp(-tl / 0.09)
        st[off:, :] += pan_stereo(saw, -0.3 + idx * 0.3) * 0.55
    st += np.column_stack((shatter, np.roll(shatter, 14))) * 0.55
    return normalize_stereo(st, 0.92)


def sfx_telegraph(danger: bool) -> np.ndarray:
    dur = 0.26 if danger else 0.15
    n = int(dur * SR)
    st = np.zeros((n, 2), dtype=np.float64)
    pulses = [0.0, 0.105] if danger else [0.0]
    for idx, off_s in enumerate(pulses):
        off = int(off_s * SR)
        pl = min(n - off, int(0.11 * SR))
        tl = np.arange(pl, dtype=np.float64) / SR
        f0, f1 = (900.0, 620.0) if danger else (560.0, 410.0)
        f = f1 + (f0 - f1) * np.exp(-tl / 0.04)
        wave_sig = polyblep_saw(np.cumsum(f / SR), f / SR) if danger else np.sin(2.0 * math.pi * np.cumsum(f / SR) / SR)
        wave_sig = fft_band_filter(wave_sig, high_hz=4800.0)
        env = np.minimum(1.0, tl / 0.004) * np.exp(-tl / 0.045)
        st[off : off + pl] += pan_stereo(wave_sig * env, -0.15 if idx == 0 else 0.15)
    return normalize_stereo(st, 0.88)


def sfx_ex_skill() -> np.ndarray:
    rng = np.random.default_rng(401)
    dur = 0.50
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sweep_f = 260.0 + 1350.0 * np.sin(math.pi * np.clip(t / 0.36, 0.0, 1.0)) ** 1.4
    saw = polyblep_saw(np.cumsum(sweep_f / SR), sweep_f / SR)
    fm = np.sin(2.0 * math.pi * 340.0 * t + 3.2 * np.exp(-t / 0.2) * np.sin(2.0 * math.pi * 680.0 * t))
    air = fft_band_filter(rng.standard_normal(n), low_hz=450.0, high_hz=5800.0) * np.sin(math.pi * t / dur)
    env = np.minimum(1.0, t / 0.025) * np.exp(-np.maximum(0.0, t - 0.16) / 0.14)
    st = np.column_stack(((saw * 0.45 + fm * 0.55 + air * 0.45) * env, (np.roll(saw, 9) * 0.45 + fm * 0.55 + np.roll(air, 17) * 0.45) * env))
    st = add_stereo_delay_reverb(st, delay_s=0.08, feedback=0.25, wet=0.20, room_wet=0.22)
    return normalize_stereo(st, 0.90)


def sfx_super_flash() -> np.ndarray:
    dur = 0.56
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sub_f = 28.0 + 125.0 * np.exp(-t / 0.11)
    sub = np.sin(2.0 * math.pi * np.cumsum(sub_f / SR) * 1.0) * np.exp(-t / 0.22)
    chord = [523.25, 659.25, 783.99, 1046.5, 1174.66]
    st = pan_stereo(sub * 0.85, 0.0)
    for i, freq in enumerate(chord):
        off = int(i * 0.016 * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        f = freq * (1.0 + 0.03 * (tl / dur))
        tone = 0.7 * np.sin(2.0 * math.pi * np.cumsum(f / SR)) + 0.3 * np.sin(4.0 * math.pi * np.cumsum(f / SR))
        tone *= np.minimum(1.0, tl / 0.008) * np.exp(-tl / 0.18)
        st[off:] += pan_stereo(tone * 0.35, -0.5 + i * 0.25)
    st = add_stereo_delay_reverb(st, delay_s=0.095, feedback=0.28, wet=0.24, room_wet=0.26)
    return normalize_stereo(st, 0.92)


def sfx_pickup_weapon() -> np.ndarray:
    dur = 0.32
    n = int(dur * SR)
    st = np.zeros((n, 2), dtype=np.float64)
    for idx, freq in enumerate((523.25, 783.99, 1046.5)):
        off = int(idx * 0.046 * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        sig = (np.sin(2.0 * math.pi * freq * tl) + 0.35 * np.sin(4.0 * math.pi * freq * tl)) * np.exp(-tl / 0.085)
        st[off:] += pan_stereo(sig * 0.5, -0.25 + idx * 0.25)
    st = add_stereo_delay_reverb(st, delay_s=0.065, feedback=0.20, wet=0.14, room_wet=0.18)
    return normalize_stereo(st, 0.88)


def sfx_heal() -> np.ndarray:
    dur = 0.40
    n = int(dur * SR)
    st = np.zeros((n, 2), dtype=np.float64)
    for idx, freq in enumerate((440.0, 554.37, 659.25, 880.0)):
        off = int(idx * 0.065 * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        sig = (np.sin(2.0 * math.pi * freq * tl) + 0.22 * np.sin(6.0 * math.pi * freq * tl)) * np.minimum(1.0, tl / 0.01) * np.exp(-tl / 0.11)
        st[off:] += pan_stereo(sig * 0.48, -0.3 + idx * 0.2)
    st = add_stereo_delay_reverb(st, delay_s=0.09, feedback=0.25, wet=0.22, room_wet=0.24)
    return normalize_stereo(st, 0.88)


def sfx_prop_break() -> np.ndarray:
    rng = np.random.default_rng(501)
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 46.0 + 125.0 * np.exp(-t / 0.03)
    thud = np.sin(2.0 * math.pi * np.cumsum(f / SR)) * np.exp(-t / 0.08) * 0.75
    splinter = fft_band_filter(rng.standard_normal(n), low_hz=450.0, high_hz=4800.0) * np.exp(-t / 0.095)
    st = pan_stereo(thud, 0.0) + np.column_stack((splinter * 0.65, np.roll(splinter, 17) * 0.65))
    # Secondary wood debris rattle
    for off_s, pan in ((0.06, -0.45), (0.11, 0.42), (0.16, -0.25)):
        off = int(off_s * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        deb = np.sin(2.0 * math.pi * 620.0 * tl) * np.exp(-tl / 0.025) * 0.35
        st[off:] += pan_stereo(deb, pan)
    return normalize_stereo(st, 0.90)


def sfx_bounce() -> np.ndarray:
    rng = np.random.default_rng(502)
    dur = 0.18
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 32.0 + 68.0 * np.exp(-t / 0.032)
    thud = np.tanh(np.sin(2.0 * math.pi * np.cumsum(f / SR)) * np.exp(-t / 0.075) * 1.5)
    gravel = fft_band_filter(rng.standard_normal(n), low_hz=180.0, high_hz=1400.0) * np.exp(-t / 0.04) * 0.4
    return normalize_stereo(pan_stereo(thud + gravel, 0.0), 0.90)


def sfx_ko() -> np.ndarray:
    rng = np.random.default_rng(503)
    dur = 0.56
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 28.0 + 185.0 * np.exp(-t / 0.09)
    boom = np.tanh(np.sin(2.0 * math.pi * np.cumsum(f / SR)) * np.exp(-t / 0.22) * 1.7)
    noise = fft_band_filter(rng.standard_normal(n), low_hz=180.0, high_hz=3600.0) * np.exp(-t / 0.11) * 0.55
    st = np.column_stack((boom + noise * 0.8, boom + np.roll(noise, 13) * 0.8))
    st = add_stereo_delay_reverb(st, delay_s=0.11, feedback=0.28, wet=0.24, room_wet=0.25)
    return normalize_stereo(st, 0.92)


def sfx_boss_slam() -> np.ndarray:
    rng = np.random.default_rng(504)
    dur = 0.54
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 24.0 + 115.0 * np.exp(-t / 0.11)
    sub = np.tanh(np.sin(2.0 * math.pi * np.cumsum(f / SR)) * np.exp(-t / 0.24) * 1.9)
    rubble = fft_band_filter(rng.standard_normal(n), low_hz=60.0, high_hz=920.0) * np.exp(-t / 0.18) * 0.85
    crack = fft_band_filter(rng.standard_normal(n), low_hz=1100.0, high_hz=6200.0) * np.exp(-t / 0.045) * 0.55
    st = np.column_stack((sub + rubble + crack, sub + np.roll(rubble, 19) + np.roll(crack, 7)))
    st = add_stereo_delay_reverb(st, delay_s=0.09, feedback=0.24, wet=0.18, room_wet=0.24)
    return normalize_stereo(st, 0.94)


def sfx_go_chime() -> np.ndarray:
    dur = 0.34
    n = int(dur * SR)
    st = np.zeros((n, 2), dtype=np.float64)
    for idx, freq in enumerate((659.25, 987.77)):
        off = int(idx * 0.085 * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        sig = (np.sin(2.0 * math.pi * freq * tl) + 0.3 * np.sin(4.0 * math.pi * freq * tl)) * np.exp(-tl / 0.11)
        st[off:] += pan_stereo(sig * 0.65, -0.15 + idx * 0.3)
    st = add_stereo_delay_reverb(st, delay_s=0.08, feedback=0.22, wet=0.16, room_wet=0.18)
    return normalize_stereo(st, 0.88)


def sfx_stage_clear() -> np.ndarray:
    dur = 0.78
    n = int(dur * SR)
    st = np.zeros((n, 2), dtype=np.float64)
    notes = [(0.0, 523.25, 0.16), (0.095, 659.25, 0.16), (0.19, 783.99, 0.18), (0.285, 1046.5, 0.45)]
    for idx, (off_s, freq, ndur) in enumerate(notes):
        off = int(off_s * SR)
        tl = np.arange(n - off, dtype=np.float64) / SR
        sig = lead_note(freq, ndur, tone="brass")
        take = min(sig.shape[0], n - off)
        st[off : off + take] += sig[:take] * (0.85 if idx < 3 else 1.05)
    st = add_stereo_delay_reverb(st, delay_s=0.12, feedback=0.28, wet=0.22, room_wet=0.24)
    return normalize_stereo(st, 0.90)


def sfx_warn_tick() -> np.ndarray:
    dur = 0.085
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f = 720.0 + 280.0 * np.exp(-t / 0.025)
    sig = np.sin(2.0 * math.pi * np.cumsum(f / SR)) * np.minimum(1.0, t / 0.002) * np.exp(-t / 0.026)
    return normalize_stereo(pan_stereo(sig, 0.0), 0.85)


SFX_GENERATORS: dict[str, Callable[[], np.ndarray]] = {
    "whoosh-light": lambda: sfx_whoosh(False),
    "whoosh-heavy": lambda: sfx_whoosh(True),
    "hit-light": lambda: sfx_hit("light"),
    "hit-medium": lambda: sfx_hit("medium"),
    "hit-heavy": lambda: sfx_hit("heavy"),
    "hit-finisher": lambda: sfx_hit("finisher"),
    "nunchaku-hit": lambda: sfx_nunchaku(False),
    "nunchaku-finisher": lambda: sfx_nunchaku(True),
    "guard": sfx_guard,
    "just-guard": sfx_just_guard,
    "guard-break": sfx_guard_break,
    "telegraph": lambda: sfx_telegraph(False),
    "telegraph-danger": lambda: sfx_telegraph(True),
    "ex-skill": sfx_ex_skill,
    "super-flash": sfx_super_flash,
    "pickup-weapon": sfx_pickup_weapon,
    "heal": sfx_heal,
    "prop-break": sfx_prop_break,
    "bounce": sfx_bounce,
    "ko": sfx_ko,
    "boss-slam": sfx_boss_slam,
    "go-chime": sfx_go_chime,
    "stage-clear": sfx_stage_clear,
    "warn-tick": sfx_warn_tick,
}


def main() -> None:
    if not os.path.exists(FFMPEG_BIN):
        raise FileNotFoundError(f"FFmpeg not found at {FFMPEG_BIN}")

    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    SFX_DIR.mkdir(parents=True, exist_ok=True)

    # Clean stale files
    for stale in AUDIO_DIR.rglob("*.wav"):
        stale.unlink(missing_ok=True)

    print("Producing 7 BGM tracks...")
    for idx, (name, spec) in enumerate(BGM_SPECS.items(), start=1):
        stereo = render_bgm_loop(spec, seed=1000 + idx * 37)
        wav_path = AUDIO_DIR / f"{name}.wav"
        write_wav(wav_path, stereo)
        encode_master(wav_path, AUDIO_DIR / name, is_bgm=True)
        print(f"  [BGM {idx}/7] {name} ({stereo.shape[0] / SR:.2f}s @ {spec['bpm']} BPM)")

    victory_stereo = render_victory_fanfare()
    v_wav = AUDIO_DIR / "bgm-victory.wav"
    write_wav(v_wav, victory_stereo)
    encode_master(v_wav, AUDIO_DIR / "bgm-victory", is_bgm=True)
    print(f"  [BGM 7/7] bgm-victory ({victory_stereo.shape[0] / SR:.2f}s @ 128 BPM one-shot)")

    print("Producing 24 layered Foley/DSP SFX...")
    for idx, (sfx_name, fn) in enumerate(SFX_GENERATORS.items(), start=1):
        stereo = fn()
        wav_path = SFX_DIR / f"{sfx_name}.wav"
        write_wav(wav_path, stereo)
        encode_master(wav_path, SFX_DIR / sfx_name, is_bgm=False)
        print(f"  [SFX {idx:02d}/24] {sfx_name} ({stereo.shape[0] / SR * 1000:.0f}ms)")

    # Guarantee zero leftover WAVs
    for leftover in AUDIO_DIR.rglob("*.wav"):
        leftover.unlink(missing_ok=True)

    ogg_count = len(list(AUDIO_DIR.rglob("*.ogg")))
    mp3_count = len(list(AUDIO_DIR.rglob("*.mp3")))
    print(f"Done! Generated {ogg_count} .ogg + {mp3_count} .mp3 files in {AUDIO_DIR}")


if __name__ == "__main__":
    main()

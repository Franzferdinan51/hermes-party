#!/usr/bin/env python3
"""
Generate 100% original, copyright-free upbeat Olympus party soundtrack, jingles,
and crisp tactile SFX for the Hermes Party web/jam release (11i.xyz & itch.io).

Outputs:
  <out_dir>/bgm/*.mp3      (universal Chrome/Firefox/Safari/iOS Web Audio)
  <out_dir>/sfx/*.wav      (32 kHz mono PCM16, instant decode, zero latency)
  <out_dir>/audio-manifest.json
"""
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np
import soundfile as sf

SR = 44100
SFX_SR = 32000


def midi_to_hz(note: float) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def adsr(n: int, sr: int, a: float, d: float, s_lvl: float, r: float) -> np.ndarray:
    na = max(1, int(a * sr))
    nd = max(1, int(d * sr))
    nr = max(1, int(r * sr))
    if na + nd + nr > n:
        scale = n / float(na + nd + nr)
        na = max(1, int(na * scale))
        nd = max(1, int(nd * scale))
        nr = max(1, n - na - nd)
    ns = max(0, n - na - nd - nr)
    parts = [
        np.linspace(0.0, 1.0, na, endpoint=False),
        np.linspace(1.0, s_lvl, nd, endpoint=False),
        np.full(ns, s_lvl),
        np.linspace(s_lvl, 0.0, nr, endpoint=True),
    ]
    env = np.concatenate(parts)[:n]
    return env.astype(np.float32)


def synth_note(inst: str, midi_note: float, dur_s: float, vel: float = 0.8, sr: int = SR) -> np.ndarray:
    tail = 0.14 if inst in ("marimba", "glock", "epiano", "harp") else 0.07
    n = max(16, int((dur_s + tail) * sr))
    t = np.arange(n, dtype=np.float32) / sr
    f = midi_to_hz(midi_note)
    w = 2.0 * np.pi * f * t

    if inst == "marimba":
        sig = (
            1.0 * np.sin(w)
            + 0.28 * np.sin(4.0 * w) * np.exp(-t * 22.0)
            + 0.10 * np.sin(2.0 * w) * np.exp(-t * 14.0)
        )
        env = np.minimum(1.0, t / 0.004) * np.exp(-t * 8.5)
        sig = sig * env
    elif inst == "glock":
        sig = (
            1.0 * np.sin(w)
            + 0.35 * np.sin(2.76 * w) * np.exp(-t * 10.0)
            + 0.18 * np.sin(5.40 * w) * np.exp(-t * 18.0)
        )
        env = np.minimum(1.0, t / 0.002) * np.exp(-t * 5.2)
        sig = sig * env
    elif inst == "harp":
        sig = (
            1.0 * np.sin(w)
            + 0.45 * np.sin(2.0 * w) * np.exp(-t * 4.5)
            + 0.22 * np.sin(3.0 * w) * np.exp(-t * 8.0)
            + 0.10 * np.sin(4.0 * w) * np.exp(-t * 12.0)
        )
        env = np.minimum(1.0, t / 0.004) * np.exp(-t * 3.8)
        sig = sig * env
    elif inst == "epiano":
        mod = 1.6 * np.exp(-t * 6.0) * np.sin(2.0 * w)
        sig = 0.85 * np.sin(w + mod) + 0.22 * np.sin(2.0 * w) * np.exp(-t * 4.0)
        env = adsr(n, sr, 0.006, 0.18, 0.48, 0.12)
        sig = sig * env
    elif inst == "brass":
        vib = 0.0045 * np.sin(2.0 * np.pi * 5.6 * t) * np.clip((t - 0.08) * 6.0, 0.0, 1.0)
        ph = 2.0 * np.pi * f * (t + vib / max(1.0, f))
        bright = 0.55 + 0.45 * np.exp(-t * 5.5)
        sig = (
            1.0 * np.sin(ph)
            + 0.65 * bright * np.sin(2.0 * ph)
            + 0.42 * bright * np.sin(3.0 * ph)
            + 0.24 * bright * np.sin(4.0 * ph)
            + 0.12 * bright * np.sin(5.0 * ph)
        ) * 0.55
        env = adsr(n, sr, 0.018, 0.07, 0.78, 0.06)
        sig = sig * env
    elif inst == "flute":
        vib = 0.006 * np.sin(2.0 * np.pi * 5.2 * t) * np.clip((t - 0.10) * 5.0, 0.0, 1.0)
        ph = 2.0 * np.pi * f * (t + vib / max(1.0, f))
        sig = 1.0 * np.sin(ph) + 0.22 * np.sin(2.0 * ph) + 0.06 * np.sin(3.0 * ph)
        env = adsr(n, sr, 0.025, 0.08, 0.75, 0.07)
        sig = sig * env * 0.85
    elif inst == "chords":
        sig = (
            0.75 * np.sin(w)
            + 0.32 * np.sin(2.0 * w)
            + 0.16 * np.sin(3.0 * w)
            + 0.08 * np.sin(4.0 * w)
        ) * 0.6
        env = adsr(n, sr, 0.012, 0.09, 0.52, 0.08)
        sig = sig * env
    elif inst == "bass":
        p_env = 1.0 + 0.06 * np.exp(-t * 40.0)
        ph = 2.0 * np.pi * f * np.cumsum(p_env) / sr
        sig = 1.0 * np.sin(ph) + 0.42 * np.sin(2.0 * ph) * np.exp(-t * 5.0) + 0.15 * np.sin(3.0 * ph) * np.exp(-t * 9.0)
        env = adsr(n, sr, 0.005, 0.12, 0.55, 0.06)
        sig = sig * env * 0.85
    elif inst == "lead":
        # Bright retro-arcade pulse/tri party lead
        pw = np.where(np.sin(w) > 0.2, 1.0, -1.0) * 0.22
        tri = (2.0 / np.pi) * np.arcsin(np.sin(w))
        sig = 0.72 * tri + pw + 0.20 * np.sin(2.0 * w)
        env = adsr(n, sr, 0.008, 0.08, 0.65, 0.06)
        sig = sig * env * 0.72
    else:
        sig = np.sin(w) * adsr(n, sr, 0.01, 0.1, 0.6, 0.06)

    return (sig * vel).astype(np.float32)


def synth_drum(kind: str, vel: float = 0.8, rng=None, sr: int = SR) -> np.ndarray:
    if rng is None:
        rng = np.random.default_rng(42)
    if kind == "kick":
        n = int(0.18 * sr)
        t = np.arange(n, dtype=np.float32) / sr
        freq = 54.0 + 125.0 * np.exp(-t * 36.0)
        ph = 2.0 * np.pi * np.cumsum(freq) / sr
        sig = np.sin(ph) * np.exp(-t * 14.0) + 0.25 * np.sin(2.0 * ph) * np.exp(-t * 40.0)
        return (sig * vel * 0.95).astype(np.float32)
    if kind == "snare":
        n = int(0.16 * sr)
        t = np.arange(n, dtype=np.float32) / sr
        noise = rng.standard_normal(n).astype(np.float32)
        # simple high-pass via 1st difference
        hp = np.diff(noise, prepend=0.0)
        body = np.sin(2.0 * np.pi * (195.0 + 60.0 * np.exp(-t * 45.0)) * t) * np.exp(-t * 22.0)
        sig = 0.55 * hp * np.exp(-t * 18.0) + 0.55 * body
        return (sig * vel * 0.7).astype(np.float32)
    if kind == "hat":
        n = int(0.055 * sr)
        t = np.arange(n, dtype=np.float32) / sr
        noise = rng.standard_normal(n).astype(np.float32)
        hp = np.diff(np.diff(noise, prepend=0.0), prepend=0.0)
        sig = hp * np.exp(-t * 55.0) * 0.26
        return (sig * vel).astype(np.float32)
    if kind == "wood":
        n = int(0.07 * sr)
        t = np.arange(n, dtype=np.float32) / sr
        sig = (np.sin(2.0 * np.pi * 880.0 * t) + 0.35 * np.sin(2.0 * np.pi * 1340.0 * t)) * np.exp(-t * 45.0)
        return (sig * vel * 0.55).astype(np.float32)
    if kind == "crash":
        n = int(0.55 * sr)
        t = np.arange(n, dtype=np.float32) / sr
        noise = rng.standard_normal(n).astype(np.float32)
        hp = np.diff(noise, prepend=0.0)
        sig = hp * np.exp(-t * 6.0) * 0.30
        return (sig * vel).astype(np.float32)
    return np.zeros(16, dtype=np.float32)


def add_stereo(buf: np.ndarray, mono: np.ndarray, start_idx: int, pan: float = 0.0, gain: float = 1.0):
    if start_idx >= buf.shape[0]:
        return
    end = min(buf.shape[0], start_idx + len(mono))
    chunk = mono[: end - start_idx] * gain
    lg = math.sqrt(0.5 * (1.0 - max(-1.0, min(1.0, pan))))
    rg = math.sqrt(0.5 * (1.0 + max(-1.0, min(1.0, pan))))
    buf[start_idx:end, 0] += chunk * lg
    buf[start_idx:end, 1] += chunk * rg


def add_room_reverb(stereo: np.ndarray, mix: float = 0.13) -> np.ndarray:
    out = stereo.copy()
    taps = [(0.029, 0.34), (0.043, 0.26), (0.067, 0.20), (0.097, 0.14)]
    for d_s, g in taps:
        d = int(d_s * SR)
        if d < stereo.shape[0]:
            out[d:, 0] += stereo[:-d, 1] * (g * mix)
            out[d:, 1] += stereo[:-d, 0] * (g * mix)
    return out


def normalize_lufs_approx(stereo: np.ndarray, target_rms_db: float = -17.5) -> np.ndarray:
    rms = float(np.sqrt(np.mean(stereo ** 2)) + 1e-9)
    cur_db = 20.0 * math.log10(rms)
    gain = 10.0 ** ((target_rms_db - cur_db) / 20.0)
    y = stereo * gain
    # Soft brick-wall saturation limiter to keep peak <= -1.2 dBFS
    peak_lim = 0.87
    y = np.tanh(y / peak_lim) * peak_lim
    return y.astype(np.float32)


def render_loop_track(
    bpm: float,
    root: int,
    scale: list[int],
    chords: list[tuple[int, list[int]]],
    melody: list[tuple[float, int, float]],
    counter: list[tuple[float, int, float]] | None,
    lead_inst: str,
    counter_inst: str,
    chord_inst: str,
    drum_style: str,
    bars: int = 8,
    seed: int = 1,
    target_db: float = -18.0,
) -> tuple[np.ndarray, float, float]:
    """
    Renders a clean seamless loop track:
      [0 .. loop_len] rendered twice internally so reverb/note tails wrap cleanly across loopEnd -> loopStart!
    Returns (stereo_audio, loop_start_s, loop_end_s).
    """
    rng = np.random.default_rng(seed)
    beat_s = 60.0 / bpm
    loop_beats = bars * 4
    loop_s = loop_beats * beat_s
    loop_n = int(round(loop_s * SR))
    # Render 2 full cycles so cycle 2 has exact wrapped tails from cycle 1!
    total_n = loop_n * 2 + int(0.8 * SR)
    buf = np.zeros((total_n, 2), dtype=np.float32)

    def deg_to_midi(deg: int, oct_shift: int = 0) -> int:
        ln = len(scale)
        o = deg // ln
        idx = deg % ln
        return root + scale[idx] + (o + oct_shift) * 12

    for cycle in (0, 1):
        base_s = cycle * loop_s
        # Bass + Chords per bar
        for bar in range(bars):
            c_root_deg, c_ints = chords[bar % len(chords)]
            c_root_midi = deg_to_midi(c_root_deg, -1)
            bar_t = base_s + bar * 4.0 * beat_s

            # Bouncy party bassline (root - fifth - octave - walk)
            bass_pat = [
                (0.0, c_root_midi, 0.75, 0.78),
                (1.0, c_root_midi + 7, 0.65, 0.62),
                (2.0, c_root_midi + 12, 0.70, 0.72),
                (3.0, c_root_midi + 7, 0.55, 0.65),
                (3.5, c_root_midi + 5, 0.42, 0.58),
            ]
            if drum_style == "frenzy":
                bass_pat = [(b * 0.5, c_root_midi + (0 if b % 2 == 0 else 12), 0.38, 0.74) for b in range(8)]
            for bt, mn, dur_b, vel in bass_pat:
                st = int((bar_t + bt * beat_s) * SR)
                add_stereo(buf, synth_note("bass", mn, dur_b * beat_s, vel), st, pan=-0.08, gain=0.55)

            # Upbeat off-beat chord stabs
            chord_beats = [0.5, 1.5, 2.5, 3.5] if drum_style != "calm" else [0.0, 2.0, 3.0]
            for cb in chord_beats:
                st = int((bar_t + cb * beat_s) * SR)
                for j, iv in enumerate(c_ints):
                    note = deg_to_midi(c_root_deg, 0) + iv
                    add_stereo(
                        buf,
                        synth_note(chord_inst, note, 0.36 * beat_s, 0.34),
                        st,
                        pan=-0.28 + j * 0.25,
                        gain=0.42,
                    )

            # Drums
            if drum_style != "none":
                for step in range(8):  # eighth notes
                    st = int((bar_t + step * 0.5 * beat_s) * SR)
                    if drum_style == "frenzy":
                        if step in (0, 2, 4, 6):
                            add_stereo(buf, synth_drum("kick", 0.85, rng), st, pan=0.0, gain=0.52)
                        if step in (2, 6):
                            add_stereo(buf, synth_drum("snare", 0.78, rng), st, pan=0.05, gain=0.45)
                        add_stereo(buf, synth_drum("hat", 0.55 if step % 2 == 0 else 0.75, rng), st, pan=0.18, gain=0.42)
                    elif drum_style == "march":
                        if step in (0, 4):
                            add_stereo(buf, synth_drum("kick", 0.80, rng), st, pan=0.0, gain=0.46)
                        if step in (2, 5, 6, 7):
                            add_stereo(buf, synth_drum("snare", 0.60 if step in (2, 6) else 0.35, rng), st, pan=0.08, gain=0.38)
                        if step % 2 == 1:
                            add_stereo(buf, synth_drum("wood", 0.45, rng), st, pan=-0.22, gain=0.35)
                    elif drum_style == "calm":
                        if step in (0, 4):
                            add_stereo(buf, synth_drum("kick", 0.55, rng), st, pan=0.0, gain=0.34)
                        if step in (2, 6):
                            add_stereo(buf, synth_drum("wood", 0.55, rng), st, pan=-0.18, gain=0.35)
                        if step % 2 == 1:
                            add_stereo(buf, synth_drum("hat", 0.45, rng), st, pan=0.22, gain=0.30)
                    else:  # "party"
                        if step in (0, 3, 4):
                            add_stereo(buf, synth_drum("kick", 0.82 if step != 3 else 0.52, rng), st, pan=0.0, gain=0.48)
                        if step in (2, 6):
                            add_stereo(buf, synth_drum("snare", 0.72, rng), st, pan=0.06, gain=0.40)
                        add_stereo(buf, synth_drum("hat", 0.42 if step % 2 == 0 else 0.65, rng), st, pan=0.20, gain=0.36)
                        if step == 0 and bar in (0, 4):
                            add_stereo(buf, synth_drum("crash", 0.45, rng), st, pan=-0.15, gain=0.32)

        # Melody
        for bt, deg, dur_b in melody:
            st = int((base_s + bt * beat_s) * SR)
            mn = deg_to_midi(deg, 1)
            add_stereo(buf, synth_note(lead_inst, mn, dur_b * beat_s, 0.82), st, pan=0.14, gain=0.62)

        # Counter-melody / sparkle
        if counter:
            for bt, deg, dur_b in counter:
                st = int((base_s + bt * beat_s) * SR)
                mn = deg_to_midi(deg, 1)
                add_stereo(buf, synth_note(counter_inst, mn, dur_b * beat_s, 0.52), st, pan=-0.26, gain=0.46)

    buf = add_room_reverb(buf, mix=0.14)
    # Extract a perfectly seamless cycle starting at loop_n - small_leadin, with post-loop tail!
    # Keep 0.5 s pre-roll from cycle 1 end? Even cleaner: keep [loop_n : 2*loop_n + 0.4s] so start==loopStart!
    tail_n = int(0.45 * SR)
    out = buf[loop_n : 2 * loop_n + tail_n].copy()
    # Apply tiny 3ms fade-in at 0 and fade-out at the very end of the post-loop tail
    fi = int(0.003 * SR)
    out[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    fo = int(0.04 * SR)
    out[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    out = normalize_lufs_approx(out, target_db)
    return out, 0.0, loop_n / float(SR)


def encode_mp3(stereo: np.ndarray, dst_path: Path, bitrate: str = "112k") -> None:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_wav = tmp.name
    try:
        sf.write(tmp_wav, stereo, SR, subtype="PCM_16")
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error",
                "-i", tmp_wav,
                "-c:a", "libmp3lame", "-b:a", bitrate,
                "-write_xing", "1",
                str(dst_path),
            ],
            check=True,
        )
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def render_jingle(notes: list[tuple[float, str, float, float, float]], total_s: float, drums=None) -> np.ndarray:
    n = int(total_s * SR)
    buf = np.zeros((n, 2), dtype=np.float32)
    rng = np.random.default_rng(77)
    for t_s, inst, midi_n, dur_s, vel in notes:
        st = int(t_s * SR)
        add_stereo(buf, synth_note(inst, midi_n, dur_s, vel), st, pan=(midi_n % 5 - 2) * 0.08, gain=0.62)
    if drums:
        for t_s, kind, vel in drums:
            add_stereo(buf, synth_drum(kind, vel, rng), int(t_s * SR), pan=0.0, gain=0.52)
    buf = add_room_reverb(buf, mix=0.16)
    fi = int(0.003 * SR)
    fo = int(0.05 * SR)
    buf[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    buf[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]
    return normalize_lufs_approx(buf, target_rms_db=-16.0)


def write_sfx_wav(dst: Path, mono: np.ndarray, peak: float = 0.82):
    dst.parent.mkdir(parents=True, exist_ok=True)
    mx = float(np.max(np.abs(mono)) + 1e-9)
    y = (mono / mx) * peak
    sf.write(str(dst), y.astype(np.float32), SFX_SR, subtype="PCM_16")


def build_all_sfx(sfx_dir: Path) -> dict[str, str]:
    rng = np.random.default_rng(2026)

    def tone_seq(steps, wave="sine"):
        parts = []
        for hz, dur_s, gain in steps:
            n = max(8, int(dur_s * SFX_SR))
            t = np.arange(n, dtype=np.float32) / SFX_SR
            if wave == "tri":
                s = (2.0 / np.pi) * np.arcsin(np.sin(2.0 * np.pi * hz * t))
            elif wave == "bell":
                s = np.sin(2.0 * np.pi * hz * t) + 0.35 * np.sin(2.0 * np.pi * hz * 2.0 * t) * np.exp(-t * 18.0)
            else:
                s = np.sin(2.0 * np.pi * hz * t)
            env = np.minimum(1.0, t / 0.003) * np.exp(-t * (6.0 / max(0.03, dur_s)))
            parts.append(s * env * gain)
        return np.concatenate(parts)

    def sweep(f0, f1, dur_s, wave="sine", decay=6.0):
        n = max(16, int(dur_s * SFX_SR))
        t = np.arange(n, dtype=np.float32) / SFX_SR
        freqs = f0 * ((f1 / f0) ** (t / dur_s))
        ph = 2.0 * np.pi * np.cumsum(freqs) / SFX_SR
        s = np.sin(ph) if wave == "sine" else (2.0 / np.pi) * np.arcsin(np.sin(ph))
        env = np.minimum(1.0, t / 0.003) * np.exp(-t * decay)
        return s * env

    files = {}

    # Menu & UI
    write_sfx_wav(sfx_dir / "menu_move.wav", sweep(680, 920, 0.055, "tri", 28.0))
    write_sfx_wav(sfx_dir / "menu_ok.wav", tone_seq([(784, 0.055, 0.9), (1175, 0.11, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "menu_back.wav", tone_seq([(587, 0.055, 0.9), (392, 0.10, 0.9)], "tri"))
    write_sfx_wav(sfx_dir / "dialog_ok.wav", sweep(520, 880, 0.07, "sine", 24.0))

    # Dice spin (seamless 0.8s rhythmic wooden click-roll loop)
    spin_dur = 0.80
    spin_n = int(spin_dur * SFX_SR)
    spin = np.zeros(spin_n, dtype=np.float32)
    for i in range(10):
        idx = int(i * 0.08 * SFX_SR)
        hz = 620 + (i % 4) * 110
        click = sweep(hz, hz * 1.35, 0.045, "tri", 50.0)
        end = min(spin_n, idx + len(click))
        spin[idx:end] += click[: end - idx]
    write_sfx_wav(sfx_dir / "dice_spin.wav", spin)

    # Dice hit (punchy wooden bonk + sparkly pop)
    bonk = sweep(340, 115, 0.14, "sine", 16.0) + np.pad(tone_seq([(1046, 0.06, 0.5), (1568, 0.10, 0.6)], "bell"), (0, 0))[: int(0.14 * SFX_SR)]
    bonk_full = np.zeros(int(0.22 * SFX_SR), dtype=np.float32)
    b1 = sweep(360, 120, 0.14, "sine", 18.0)
    b2 = tone_seq([(988, 0.05, 0.55), (1480, 0.14, 0.65)], "bell")
    bonk_full[: len(b1)] += b1
    bonk_full[: len(b2)] += b2
    write_sfx_wav(sfx_dir / "dice_hit.wav", bonk_full)

    # Board step (crisp marble hop)
    write_sfx_wav(sfx_dir / "step.wav", sweep(290, 560, 0.065, "sine", 30.0))

    # Coins
    write_sfx_wav(sfx_dir / "coin_one.wav", tone_seq([(1318, 0.05, 0.9), (1975, 0.14, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "coin_gain.wav", tone_seq([(1046, 0.05, 0.8), (1318, 0.05, 0.9), (1568, 0.06, 0.95), (2093, 0.16, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "coin_big.wav", tone_seq([(988, 0.05, 0.8), (1318, 0.05, 0.85), (1568, 0.05, 0.9), (1975, 0.06, 0.95), (2637, 0.22, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "coin_lose.wav", sweep(540, 195, 0.24, "tri", 8.0))

    # Star / bonus sparkle
    write_sfx_wav(sfx_dir / "star.wav", tone_seq([(1046, 0.06, 0.8), (1318, 0.06, 0.85), (1568, 0.06, 0.9), (2093, 0.08, 0.95), (2637, 0.22, 1.0)], "bell"))

    # Roulette: EXACT 1.474 s to match ResultsScene rate scaling (1.474 / duration)!
    rn = int(round(1.474 * SFX_SR))
    roul = np.zeros(rn, dtype=np.float32)
    t_cur = 0.0
    step_i = 0
    while t_cur < 1.42:
        idx = int(t_cur * SFX_SR)
        hz = 740 + (step_i % 6) * 115
        tk = sweep(hz, hz * 1.18, 0.032, "tri", 75.0)
        end = min(rn, idx + len(tk))
        roul[idx:end] += tk[: end - idx]
        # Gradually slow down near the end
        t_cur += 0.055 + 0.065 * ((t_cur / 1.474) ** 2)
        step_i += 1
    write_sfx_wav(sfx_dir / "roulette.wav", roul)

    # Turn banner & item
    write_sfx_wav(sfx_dir / "turn_banner.wav", tone_seq([(523, 0.06, 0.8), (659, 0.06, 0.85), (784, 0.06, 0.9), (1046, 0.18, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "item.wav", tone_seq([(659, 0.055, 0.85), (880, 0.055, 0.9), (1318, 0.16, 1.0)], "bell"))

    # Start! & Finish! horns
    start_s = np.zeros(int(0.45 * SFX_SR), dtype=np.float32)
    for k, (f0, off) in enumerate([(523.25, 0.0), (659.25, 0.06), (783.99, 0.12), (1046.5, 0.18)]):
        idx = int(off * SFX_SR)
        seg = tone_seq([(f0, 0.25, 0.75)], "bell")
        end = min(len(start_s), idx + len(seg))
        start_s[idx:end] += seg[: end - idx]
    write_sfx_wav(sfx_dir / "start.wav", start_s)

    fin_n = int(0.55 * SFX_SR)
    t_f = np.arange(fin_n, dtype=np.float32) / SFX_SR
    fin = (
        0.5 * np.sin(2.0 * np.pi * 587.33 * t_f)
        + 0.4 * np.sin(2.0 * np.pi * 880.0 * t_f)
        + 0.35 * np.sin(2.0 * np.pi * 1174.66 * t_f)
    ) * np.minimum(1.0, t_f / 0.01) * np.exp(-t_f * 4.2)
    write_sfx_wav(sfx_dir / "finish.wav", fin)

    # Whoosh (band-shaped filtered noise sweep)
    wn = int(0.28 * SFX_SR)
    wt = np.arange(wn, dtype=np.float32) / SFX_SR
    wnoise = rng.standard_normal(wn).astype(np.float32)
    wenv = np.sin(np.pi * (wt / 0.28)) ** 1.6
    # Simple moving-average smooth for airy whoosh
    ker = np.ones(11, dtype=np.float32) / 11.0
    whoosh = np.convolve(wnoise, ker, mode="same") * wenv
    write_sfx_wav(sfx_dir / "whoosh.wav", whoosh)

    # Action SFX
    write_sfx_wav(sfx_dir / "throw.wav", sweep(320, 960, 0.11, "sine", 18.0))
    write_sfx_wav(sfx_dir / "power_shot.wav", sweep(820, 140, 0.22, "tri", 10.0))
    hit_n = int(0.14 * SFX_SR)
    ht = np.arange(hit_n, dtype=np.float32) / SFX_SR
    hit = sweep(240, 65, 0.14, "sine", 22.0) + 0.35 * rng.standard_normal(hit_n).astype(np.float32) * np.exp(-ht * 34.0)
    write_sfx_wav(sfx_dir / "hit.wav", hit)
    write_sfx_wav(sfx_dir / "wrong.wav", tone_seq([(311, 0.09, 0.9), (233, 0.17, 1.0)], "tri"))
    write_sfx_wav(sfx_dir / "jump.wav", sweep(260, 740, 0.13, "sine", 14.0))
    write_sfx_wav(sfx_dir / "bonus.wav", tone_seq([(880, 0.05, 0.8), (1175, 0.05, 0.9), (1760, 0.20, 1.0)], "bell"))
    write_sfx_wav(sfx_dir / "tick.wav", sweep(1100, 820, 0.038, "tri", 65.0))

    mapping = {
        "menu_move": "assets/sfx/menu_move.wav",
        "menu_ok": "assets/sfx/menu_ok.wav",
        "menu_back": "assets/sfx/menu_back.wav",
        "dialog_ok": "assets/sfx/dialog_ok.wav",
        "dice_spin": "assets/sfx/dice_spin.wav",
        "dice_hit": "assets/sfx/dice_hit.wav",
        "step": "assets/sfx/step.wav",
        "coin_one": "assets/sfx/coin_one.wav",
        "coin_gain": "assets/sfx/coin_gain.wav",
        "coin_big": "assets/sfx/coin_big.wav",
        "coin_lose": "assets/sfx/coin_lose.wav",
        "star": "assets/sfx/star.wav",
        "roulette": "assets/sfx/roulette.wav",
        "turn_banner": "assets/sfx/turn_banner.wav",
        "item": "assets/sfx/item.wav",
        "start": "assets/sfx/start.wav",
        "finish": "assets/sfx/finish.wav",
        "whoosh": "assets/sfx/whoosh.wav",
        "throw": "assets/sfx/throw.wav",
        "power_shot": "assets/sfx/power_shot.wav",
        "hit": "assets/sfx/hit.wav",
        "wrong": "assets/sfx/wrong.wav",
        "jump": "assets/sfx/jump.wav",
        "bonus": "assets/sfx/bonus.wav",
        "tick": "assets/sfx/tick.wav",
    }
    return mapping


def main(out_assets_dir: str):
    out = Path(out_assets_dir)
    bgm_dir = out / "bgm"
    sfx_dir = out / "sfx"
    bgm_dir.mkdir(parents=True, exist_ok=True)
    sfx_dir.mkdir(parents=True, exist_ok=True)

    MAJ = [0, 2, 4, 5, 7, 9, 11]
    MIN = [0, 2, 3, 5, 7, 8, 10]
    TRI_MAJ = [0, 4, 7]
    TRI_MIN = [0, 3, 7]
    DOM7 = [0, 4, 7, 10]

    # Original upbeat party compositions (8-bar loops = ~12-16s each, super crisp & catchy)
    tracks = {
        "title": dict(
            bpm=134, root=60, scale=MAJ, bars=8, seed=10,
            chords=[(0, TRI_MAJ), (4, TRI_MAJ), (5, TRI_MIN), (3, TRI_MAJ),
                    (0, TRI_MAJ), (1, TRI_MIN), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 4, 0.7), (0.75, 4, 0.4), (1.25, 5, 0.5), (1.75, 7, 0.8), (2.75, 6, 0.5), (3.25, 4, 0.6),
                (4.0, 5, 0.8), (5.0, 4, 0.5), (5.5, 2, 0.5), (6.0, 4, 1.4),
                (8.0, 7, 0.7), (8.75, 7, 0.4), (9.25, 8, 0.5), (9.75, 9, 0.8), (10.75, 7, 0.5), (11.25, 5, 0.6),
                (12.0, 6, 0.7), (12.75, 5, 0.5), (13.5, 4, 0.5), (14.0, 3, 1.4),
                (16.0, 4, 0.5), (16.5, 5, 0.5), (17.0, 7, 0.8), (18.0, 9, 0.8), (19.0, 7, 0.7),
                (20.0, 8, 0.6), (20.75, 7, 0.5), (21.5, 5, 0.5), (22.0, 6, 1.3),
                (24.0, 7, 0.6), (24.75, 6, 0.5), (25.5, 5, 0.5), (26.0, 4, 0.8), (27.0, 6, 0.8),
                (28.0, 7, 1.2), (29.5, 9, 0.5), (30.0, 7, 1.5),
            ],
            counter=[(b * 2.0 + 0.5, [7, 9, 7, 5, 7, 8, 9, 7][b % 8], 0.45) for b in range(16)],
            lead_inst="brass", counter_inst="glock", chord_inst="epiano", drum_style="party",
        ),
        "select": dict(
            bpm=122, root=65, scale=MAJ, bars=8, seed=11,
            chords=[(0, TRI_MAJ), (5, TRI_MIN), (1, TRI_MIN), (4, DOM7),
                    (0, TRI_MAJ), (3, TRI_MAJ), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 2, 0.5), (0.5, 4, 0.5), (1.0, 5, 0.8), (2.0, 4, 0.5), (2.5, 2, 0.5), (3.0, 0, 0.8),
                (4.0, 5, 0.6), (4.75, 4, 0.5), (5.5, 2, 0.5), (6.0, 3, 1.3),
                (8.0, 1, 0.5), (8.5, 3, 0.5), (9.0, 5, 0.8), (10.0, 6, 0.6), (11.0, 4, 0.8),
                (12.0, 4, 0.5), (12.5, 5, 0.5), (13.0, 6, 0.7), (14.0, 4, 1.2),
                (16.0, 7, 0.7), (17.0, 5, 0.5), (17.5, 4, 0.5), (18.0, 2, 0.9), (19.0, 4, 0.7),
                (20.0, 5, 0.6), (20.75, 6, 0.5), (21.5, 7, 0.5), (22.0, 5, 1.3),
                (24.0, 6, 0.5), (24.5, 5, 0.5), (25.0, 4, 0.8), (26.0, 2, 0.6), (27.0, 4, 0.7),
                (28.0, 2, 0.8), (29.0, 4, 0.7), (30.0, 0, 1.4),
            ],
            counter=[(b * 2.0 + 1.0, [4, 5, 6, 4][b % 4], 0.35) for b in range(16)],
            lead_inst="marimba", counter_inst="epiano", chord_inst="epiano", drum_style="calm",
        ),
        "board": dict(
            bpm=128, root=67, scale=MAJ, bars=8, seed=12,
            chords=[(0, TRI_MAJ), (3, TRI_MAJ), (4, TRI_MAJ), (0, TRI_MAJ),
                    (5, TRI_MIN), (1, TRI_MIN), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 0, 0.5), (0.5, 2, 0.5), (1.0, 4, 0.8), (2.0, 5, 0.5), (2.5, 4, 0.5), (3.0, 2, 0.7),
                (4.0, 3, 0.6), (4.75, 5, 0.5), (5.5, 7, 0.7), (6.5, 5, 0.9),
                (8.0, 6, 0.5), (8.5, 4, 0.5), (9.0, 2, 0.7), (10.0, 4, 0.6), (11.0, 6, 0.7),
                (12.0, 7, 0.8), (13.0, 4, 0.6), (14.0, 2, 1.3),
                (16.0, 5, 0.6), (16.75, 7, 0.5), (17.5, 8, 0.6), (18.5, 7, 0.5), (19.0, 5, 0.8),
                (20.0, 4, 0.5), (20.5, 5, 0.5), (21.0, 6, 0.8), (22.0, 4, 1.1),
                (24.0, 6, 0.5), (24.5, 7, 0.5), (25.0, 8, 0.7), (26.0, 6, 0.6), (27.0, 4, 0.7),
                (28.0, 7, 0.8), (29.0, 9, 0.7), (30.0, 7, 1.4),
            ],
            counter=[(b * 2.0 + 0.5, [4, 5, 6, 7, 5, 6, 4, 7][b % 8], 0.4) for b in range(16)],
            lead_inst="flute", counter_inst="marimba", chord_inst="chords", drum_style="party",
        ),
        "board_alt": dict(
            bpm=132, root=62, scale=MAJ, bars=8, seed=13,
            chords=[(0, TRI_MAJ), (4, TRI_MAJ), (3, TRI_MAJ), (4, DOM7),
                    (5, TRI_MIN), (3, TRI_MAJ), (1, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 4, 0.6), (0.75, 5, 0.4), (1.25, 4, 0.5), (2.0, 2, 0.7), (3.0, 0, 0.7),
                (4.0, 4, 0.5), (4.5, 6, 0.5), (5.0, 7, 0.9), (6.25, 6, 0.6), (7.0, 4, 0.7),
                (8.0, 5, 0.7), (9.0, 4, 0.5), (9.5, 3, 0.5), (10.0, 5, 0.8), (11.0, 7, 0.7),
                (12.0, 6, 0.6), (12.75, 4, 0.5), (13.5, 6, 0.5), (14.0, 4, 1.3),
                (16.0, 5, 0.6), (16.75, 5, 0.4), (17.25, 7, 0.6), (18.0, 9, 0.8), (19.0, 7, 0.7),
                (20.0, 8, 0.6), (20.75, 7, 0.5), (21.5, 5, 0.6), (22.5, 3, 0.9),
                (24.0, 4, 0.5), (24.5, 5, 0.5), (25.0, 6, 0.7), (26.0, 8, 0.7), (27.0, 6, 0.7),
                (28.0, 7, 0.9), (29.25, 6, 0.5), (30.0, 4, 1.4),
            ],
            counter=[(b * 2.0 + 1.0, [2, 4, 5, 6][b % 4], 0.4) for b in range(16)],
            lead_inst="marimba", counter_inst="harp", chord_inst="chords", drum_style="march",
        ),
        "frenzy": dict(
            bpm=152, root=69, scale=MIN, bars=8, seed=14,
            chords=[(0, TRI_MIN), (5, TRI_MAJ), (6, TRI_MAJ), (4, TRI_MIN),
                    (0, TRI_MIN), (3, TRI_MIN), (5, TRI_MAJ), (4, DOM7)],
            melody=[
                (0.0, 0, 0.4), (0.5, 2, 0.4), (1.0, 4, 0.6), (2.0, 7, 0.5), (2.5, 6, 0.4), (3.0, 4, 0.6),
                (4.0, 5, 0.5), (4.5, 4, 0.4), (5.0, 2, 0.6), (6.0, 5, 0.9),
                (8.0, 6, 0.5), (8.5, 7, 0.4), (9.0, 9, 0.6), (10.0, 7, 0.5), (10.5, 6, 0.4), (11.0, 4, 0.7),
                (12.0, 4, 0.5), (12.5, 5, 0.4), (13.0, 6, 0.5), (14.0, 4, 1.2),
                (16.0, 7, 0.4), (16.5, 7, 0.4), (17.0, 9, 0.6), (18.0, 7, 0.5), (18.5, 5, 0.5), (19.0, 4, 0.6),
                (20.0, 3, 0.5), (20.5, 5, 0.5), (21.0, 7, 0.8), (22.0, 5, 0.9),
                (24.0, 5, 0.5), (24.5, 6, 0.5), (25.0, 7, 0.7), (26.0, 9, 0.7), (27.0, 7, 0.6),
                (28.0, 6, 0.6), (28.75, 4, 0.5), (29.5, 6, 0.5), (30.0, 7, 1.3),
            ],
            counter=[(b * 1.0 + 0.5, [7, 4, 6, 4][b % 4], 0.25) for b in range(32)],
            lead_inst="brass", counter_inst="lead", chord_inst="chords", drum_style="frenzy",
        ),
        "minigame_intro": dict(
            bpm=120, root=58, scale=MAJ, bars=8, seed=15,
            chords=[(0, TRI_MAJ), (3, TRI_MAJ), (4, DOM7), (0, TRI_MAJ),
                    (1, TRI_MIN), (4, DOM7), (5, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 4, 0.4), (0.5, 2, 0.4), (1.0, 4, 0.6), (2.0, 5, 0.5), (2.5, 4, 0.4), (3.0, 2, 0.6),
                (4.0, 3, 0.5), (4.5, 5, 0.5), (5.0, 3, 0.6), (6.0, 5, 0.9),
                (8.0, 6, 0.5), (8.5, 4, 0.4), (9.0, 6, 0.6), (10.0, 7, 0.5), (10.5, 6, 0.4), (11.0, 4, 0.6),
                (12.0, 4, 0.6), (13.0, 2, 0.6), (14.0, 0, 1.2),
                (16.0, 1, 0.5), (16.5, 3, 0.5), (17.0, 5, 0.7), (18.0, 4, 0.5), (19.0, 2, 0.7),
                (20.0, 4, 0.5), (20.5, 6, 0.5), (21.0, 7, 0.8), (22.0, 6, 1.0),
                (24.0, 5, 0.6), (25.0, 7, 0.6), (26.0, 5, 0.6), (27.0, 4, 0.6),
                (28.0, 6, 0.6), (29.0, 4, 0.6), (30.0, 2, 1.2),
            ],
            counter=[(b * 2.0 + 0.5, [0, 2, 4, 2][b % 4], 0.3) for b in range(16)],
            lead_inst="marimba", counter_inst="flute", chord_inst="epiano", drum_style="calm",
        ),
        "minigame_1": dict(
            bpm=148, root=60, scale=MAJ, bars=8, seed=21,
            chords=[(0, TRI_MAJ), (0, TRI_MAJ), (3, TRI_MAJ), (4, DOM7),
                    (5, TRI_MIN), (3, TRI_MAJ), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 4, 0.4), (0.5, 5, 0.4), (1.0, 7, 0.5), (1.5, 4, 0.4), (2.0, 7, 0.5), (2.5, 9, 0.5), (3.0, 7, 0.7),
                (4.0, 8, 0.4), (4.5, 7, 0.4), (5.0, 5, 0.5), (5.5, 4, 0.4), (6.0, 7, 1.1),
                (8.0, 5, 0.4), (8.5, 6, 0.4), (9.0, 8, 0.6), (10.0, 7, 0.5), (11.0, 5, 0.6),
                (12.0, 6, 0.4), (12.5, 7, 0.4), (13.0, 8, 0.6), (14.0, 6, 1.1),
                (16.0, 9, 0.5), (16.5, 7, 0.4), (17.0, 5, 0.5), (18.0, 7, 0.6), (19.0, 5, 0.6),
                (20.0, 8, 0.5), (20.5, 7, 0.4), (21.0, 5, 0.6), (22.0, 3, 1.0),
                (24.0, 4, 0.4), (24.5, 6, 0.4), (25.0, 7, 0.5), (25.5, 8, 0.4), (26.0, 9, 0.7), (27.0, 7, 0.6),
                (28.0, 7, 0.5), (28.5, 9, 0.5), (29.0, 11, 0.6), (30.0, 7, 1.3),
            ],
            counter=[(b * 2.0 + 1.0, [4, 7, 5, 6][b % 4], 0.3) for b in range(16)],
            lead_inst="lead", counter_inst="brass", chord_inst="chords", drum_style="party",
        ),
        "minigame_2": dict(
            bpm=154, root=67, scale=MAJ, bars=8, seed=22,
            chords=[(0, TRI_MAJ), (4, DOM7), (0, TRI_MAJ), (3, TRI_MAJ),
                    (1, TRI_MIN), (4, DOM7), (5, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 7, 0.4), (0.5, 4, 0.4), (1.0, 5, 0.4), (1.5, 6, 0.4), (2.0, 7, 0.6), (3.0, 4, 0.6),
                (4.0, 6, 0.4), (4.5, 4, 0.4), (5.0, 2, 0.5), (6.0, 6, 0.9),
                (8.0, 7, 0.4), (8.5, 9, 0.4), (9.0, 7, 0.5), (10.0, 5, 0.5), (11.0, 4, 0.6),
                (12.0, 5, 0.4), (12.5, 7, 0.4), (13.0, 8, 0.6), (14.0, 5, 1.0),
                (16.0, 6, 0.4), (16.5, 5, 0.4), (17.0, 4, 0.5), (18.0, 6, 0.6), (19.0, 8, 0.6),
                (20.0, 9, 0.5), (21.0, 7, 0.5), (22.0, 6, 1.0),
                (24.0, 5, 0.4), (24.5, 7, 0.4), (25.0, 9, 0.6), (26.0, 7, 0.5), (27.0, 5, 0.6),
                (28.0, 6, 0.5), (29.0, 4, 0.5), (30.0, 7, 1.2),
            ],
            counter=[(b * 1.0 + 0.5, [2, 4, 5, 4][b % 4], 0.25) for b in range(32)],
            lead_inst="marimba", counter_inst="lead", chord_inst="epiano", drum_style="party",
        ),
        "minigame_3": dict(
            bpm=140, root=65, scale=MAJ, bars=8, seed=23,
            chords=[(0, TRI_MAJ), (3, TRI_MAJ), (5, TRI_MIN), (4, DOM7),
                    (0, TRI_MAJ), (1, TRI_MIN), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 0, 0.5), (0.75, 2, 0.4), (1.5, 4, 0.5), (2.25, 5, 0.5), (3.0, 4, 0.7),
                (4.0, 5, 0.5), (4.75, 7, 0.4), (5.5, 5, 0.5), (6.25, 3, 0.8),
                (8.0, 5, 0.5), (8.75, 4, 0.4), (9.5, 2, 0.5), (10.25, 4, 0.5), (11.0, 5, 0.7),
                (12.0, 6, 0.5), (12.75, 4, 0.4), (13.5, 2, 0.5), (14.25, 4, 0.9),
                (16.0, 7, 0.5), (16.75, 5, 0.4), (17.5, 4, 0.5), (18.25, 7, 0.6), (19.0, 9, 0.7),
                (20.0, 8, 0.5), (20.75, 6, 0.4), (21.5, 5, 0.5), (22.25, 3, 0.9),
                (24.0, 4, 0.5), (24.75, 6, 0.4), (25.5, 7, 0.6), (26.5, 6, 0.5), (27.25, 4, 0.6),
                (28.0, 7, 0.8), (29.0, 5, 0.6), (30.0, 7, 1.3),
            ],
            counter=[(b * 2.0 + 0.5, [4, 5, 7, 6][b % 4], 0.35) for b in range(16)],
            lead_inst="flute", counter_inst="glock", chord_inst="epiano", drum_style="party",
        ),
        "minigame_4": dict(
            bpm=146, root=64, scale=MIN, bars=8, seed=24,
            chords=[(0, TRI_MIN), (6, TRI_MAJ), (5, TRI_MAJ), (4, TRI_MIN),
                    (0, TRI_MIN), (3, TRI_MIN), (6, TRI_MAJ), (4, DOM7)],
            melody=[
                (0.0, 4, 0.5), (0.5, 4, 0.35), (1.0, 5, 0.5), (1.5, 4, 0.35), (2.0, 2, 0.6), (3.0, 0, 0.7),
                (4.0, 6, 0.5), (4.75, 4, 0.4), (5.5, 2, 0.5), (6.0, 6, 1.1),
                (8.0, 5, 0.5), (8.5, 7, 0.4), (9.0, 5, 0.5), (10.0, 4, 0.6), (11.0, 2, 0.6),
                (12.0, 4, 0.5), (12.5, 6, 0.4), (13.0, 4, 0.6), (14.0, 1, 1.1),
                (16.0, 7, 0.5), (16.5, 7, 0.35), (17.0, 9, 0.6), (18.0, 7, 0.5), (19.0, 4, 0.7),
                (20.0, 5, 0.5), (20.75, 7, 0.5), (21.5, 8, 0.6), (22.5, 7, 0.9),
                (24.0, 6, 0.5), (24.5, 7, 0.4), (25.0, 6, 0.5), (26.0, 4, 0.6), (27.0, 2, 0.6),
                (28.0, 4, 0.6), (29.0, 6, 0.6), (30.0, 7, 1.2),
            ],
            counter=[(b * 2.0 + 1.0, [0, 2, 4, 2][b % 4], 0.35) for b in range(16)],
            lead_inst="brass", counter_inst="lead", chord_inst="chords", drum_style="frenzy",
        ),
        "minigame_5": dict(
            bpm=158, root=62, scale=MAJ, bars=8, seed=25,
            chords=[(0, TRI_MAJ), (4, TRI_MAJ), (5, TRI_MIN), (3, TRI_MAJ),
                    (0, TRI_MAJ), (4, TRI_MAJ), (1, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 7, 0.35), (0.5, 7, 0.35), (1.0, 9, 0.5), (1.5, 7, 0.35), (2.0, 5, 0.5), (2.5, 4, 0.35), (3.0, 7, 0.6),
                (4.0, 6, 0.4), (4.5, 7, 0.4), (5.0, 8, 0.5), (6.0, 6, 0.9),
                (8.0, 5, 0.4), (8.5, 7, 0.4), (9.0, 9, 0.6), (10.0, 7, 0.5), (11.0, 5, 0.6),
                (12.0, 8, 0.4), (12.5, 7, 0.4), (13.0, 5, 0.6), (14.0, 3, 1.0),
                (16.0, 4, 0.4), (16.5, 5, 0.4), (17.0, 7, 0.5), (17.5, 9, 0.4), (18.0, 11, 0.7), (19.0, 9, 0.6),
                (20.0, 8, 0.5), (21.0, 6, 0.5), (22.0, 8, 0.9),
                (24.0, 9, 0.4), (24.5, 8, 0.4), (25.0, 7, 0.5), (26.0, 5, 0.5), (27.0, 6, 0.6),
                (28.0, 7, 0.5), (28.5, 9, 0.5), (29.0, 11, 0.6), (30.0, 7, 1.2),
            ],
            counter=[(b * 1.0 + 0.5, [4, 7, 9, 7][b % 4], 0.25) for b in range(32)],
            lead_inst="lead", counter_inst="glock", chord_inst="chords", drum_style="frenzy",
        ),
        "results": dict(
            bpm=136, root=60, scale=MAJ, bars=8, seed=26,
            chords=[(0, TRI_MAJ), (3, TRI_MAJ), (4, TRI_MAJ), (0, TRI_MAJ),
                    (5, TRI_MIN), (3, TRI_MAJ), (4, DOM7), (0, TRI_MAJ)],
            melody=[
                (0.0, 7, 0.6), (0.75, 7, 0.4), (1.25, 9, 0.5), (2.0, 11, 0.8), (3.0, 9, 0.6),
                (4.0, 8, 0.6), (4.75, 7, 0.5), (5.5, 5, 0.5), (6.0, 8, 1.3),
                (8.0, 9, 0.6), (8.75, 8, 0.4), (9.25, 7, 0.5), (10.0, 6, 0.7), (11.0, 8, 0.7),
                (12.0, 7, 0.8), (13.0, 9, 0.6), (14.0, 7, 1.3),
                (16.0, 9, 0.6), (16.75, 9, 0.4), (17.25, 11, 0.5), (18.0, 12, 0.9), (19.0, 9, 0.7),
                (20.0, 10, 0.6), (20.75, 8, 0.5), (21.5, 7, 0.5), (22.0, 8, 1.2),
                (24.0, 9, 0.6), (24.75, 7, 0.5), (25.5, 6, 0.5), (26.0, 7, 0.7), (27.0, 9, 0.7),
                (28.0, 11, 0.8), (29.0, 9, 0.6), (30.0, 7, 1.4),
            ],
            counter=[(b * 1.0, [7, 9, 11, 12, 9, 7, 8, 9][b % 8], 0.35) for b in range(32)],
            lead_inst="brass", counter_inst="glock", chord_inst="epiano", drum_style="party",
        ),
        "intro_order": dict(
            bpm=136, root=63, scale=MAJ, bars=8, seed=27,
            chords=[(0, TRI_MAJ), (4, TRI_MAJ), (3, TRI_MAJ), (4, DOM7),
                    (0, TRI_MAJ), (5, TRI_MIN), (1, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 0, 0.5), (0.5, 2, 0.4), (1.0, 4, 0.7), (2.0, 7, 0.8), (3.0, 4, 0.6),
                (4.0, 6, 0.6), (4.75, 4, 0.4), (5.5, 2, 0.5), (6.0, 4, 1.2),
                (8.0, 5, 0.6), (8.75, 3, 0.4), (9.5, 5, 0.6), (10.5, 7, 0.7), (11.25, 5, 0.5),
                (12.0, 6, 0.7), (13.0, 4, 0.6), (14.0, 6, 1.2),
                (16.0, 7, 0.6), (16.75, 5, 0.4), (17.5, 4, 0.5), (18.25, 7, 0.8), (19.25, 9, 0.6),
                (20.0, 7, 0.6), (20.75, 5, 0.4), (21.5, 7, 0.6), (22.5, 5, 0.9),
                (24.0, 6, 0.5), (24.5, 7, 0.5), (25.0, 8, 0.7), (26.0, 6, 0.6), (27.0, 4, 0.7),
                (28.0, 6, 0.7), (29.0, 7, 0.7), (30.0, 4, 1.3),
            ],
            counter=[(b * 2.0 + 0.5, [4, 6, 7, 6][b % 4], 0.35) for b in range(16)],
            lead_inst="brass", counter_inst="marimba", chord_inst="chords", drum_style="march",
        ),
        "star_show": dict(
            bpm=124, root=68, scale=MAJ, bars=8, seed=28,
            chords=[(0, TRI_MAJ), (3, TRI_MAJ), (5, TRI_MIN), (4, DOM7),
                    (0, TRI_MAJ), (3, TRI_MAJ), (1, TRI_MIN), (4, DOM7)],
            melody=[
                (0.0, 7, 0.8), (1.0, 9, 0.6), (1.75, 11, 0.5), (2.5, 9, 0.6), (3.25, 7, 0.6),
                (4.0, 8, 0.8), (5.0, 7, 0.6), (6.0, 5, 1.4),
                (8.0, 5, 0.6), (8.75, 7, 0.5), (9.5, 9, 0.7), (10.5, 7, 0.7), (11.25, 5, 0.5),
                (12.0, 6, 0.8), (13.0, 7, 0.6), (14.0, 4, 1.4),
                (16.0, 7, 0.7), (17.0, 9, 0.6), (18.0, 11, 0.8), (19.0, 12, 0.8),
                (20.0, 10, 0.7), (21.0, 8, 0.6), (22.0, 7, 1.4),
                (24.0, 8, 0.6), (24.75, 7, 0.5), (25.5, 5, 0.6), (26.5, 6, 0.7), (27.25, 8, 0.6),
                (28.0, 9, 0.8), (29.0, 7, 0.7), (30.0, 7, 1.4),
            ],
            counter=[(b * 0.5, [0, 2, 4, 7, 9, 7, 4, 2][b % 8], 0.45) for b in range(64)],
            lead_inst="glock", counter_inst="harp", chord_inst="epiano", drum_style="calm",
        ),
    }

    manifest_bgm = {}
    mg_list = []
    for slot, cfg in tracks.items():
        stereo, lstart, lend = render_loop_track(**cfg)
        fname = f"assets/bgm/{slot}.mp3"
        encode_mp3(stereo, out / fname.removeprefix("assets/"))
        entry = {
            "file": fname,
            "loopStart": round(lstart, 6),
            "loopEnd": round(lend, 6),
            "gain": 0.78,
            "track": f"Olympus Original — {slot}",
        }
        if slot.startswith("minigame_"):
            mg_list.append(entry)
        else:
            manifest_bgm[slot] = entry
    manifest_bgm["minigame"] = mg_list

    # 7 Original Jingles
    jingles_spec = {
        "minigame_win": (
            2.6,
            [
                (0.00, "brass", 72, 0.16, 0.85), (0.16, "brass", 76, 0.16, 0.85),
                (0.32, "brass", 79, 0.18, 0.90), (0.50, "brass", 84, 0.55, 0.95),
                (0.50, "glock", 84, 0.60, 0.80), (0.68, "glock", 88, 0.45, 0.75),
                (0.86, "glock", 91, 0.50, 0.80), (1.05, "brass", 84, 1.15, 0.92),
                (1.05, "brass", 79, 1.15, 0.72), (1.05, "brass", 76, 1.15, 0.68),
                (1.05, "glock", 96, 1.15, 0.85),
            ],
            [(0.0, "kick", 0.8), (0.50, "snare", 0.75), (1.05, "kick", 0.9), (1.05, "crash", 0.75)],
        ),
        "minigame_lose": (
            2.5,
            [
                (0.00, "brass", 71, 0.32, 0.82), (0.36, "brass", 70, 0.32, 0.80),
                (0.72, "brass", 69, 0.32, 0.78), (1.08, "brass", 66, 0.95, 0.85),
                (1.08, "bass", 54, 0.95, 0.75), (1.15, "epiano", 62, 0.85, 0.55),
            ],
            [(0.0, "snare", 0.55), (1.08, "kick", 0.75)],
        ),
        "star_get": (
            3.1,
            [
                (0.00, "harp", 72, 0.3, 0.75), (0.08, "harp", 76, 0.3, 0.78),
                (0.16, "harp", 79, 0.3, 0.82), (0.24, "harp", 84, 0.4, 0.85),
                (0.32, "glock", 88, 0.4, 0.90), (0.44, "brass", 79, 0.22, 0.85),
                (0.66, "brass", 84, 0.22, 0.88), (0.88, "brass", 88, 0.26, 0.92),
                (1.18, "brass", 91, 1.35, 0.95), (1.18, "brass", 84, 1.35, 0.78),
                (1.18, "glock", 96, 1.35, 0.92), (1.35, "harp", 91, 0.9, 0.7),
                (1.52, "harp", 96, 1.0, 0.75),
            ],
            [(0.0, "kick", 0.7), (0.66, "snare", 0.65), (1.18, "kick", 0.9), (1.18, "crash", 0.8)],
        ),
        "turn_start": (
            2.1,
            [
                (0.00, "marimba", 72, 0.14, 0.85), (0.14, "marimba", 76, 0.14, 0.85),
                (0.28, "marimba", 79, 0.14, 0.88), (0.44, "brass", 84, 0.45, 0.90),
                (0.44, "glock", 84, 0.50, 0.80), (0.95, "brass", 79, 0.20, 0.80),
                (1.15, "brass", 84, 0.65, 0.92), (1.15, "glock", 91, 0.65, 0.82),
            ],
            [(0.0, "kick", 0.75), (0.44, "snare", 0.7), (1.15, "kick", 0.85), (1.15, "crash", 0.5)],
        ),
        "game_end": (
            3.6,
            [
                (0.00, "brass", 72, 0.20, 0.85), (0.20, "brass", 76, 0.20, 0.85),
                (0.40, "brass", 79, 0.22, 0.90), (0.65, "brass", 84, 0.40, 0.92),
                (1.08, "brass", 83, 0.22, 0.85), (1.30, "brass", 84, 0.24, 0.90),
                (1.58, "brass", 88, 1.55, 0.96), (1.58, "brass", 84, 1.55, 0.82),
                (1.58, "brass", 79, 1.55, 0.76), (1.58, "glock", 96, 1.55, 0.90),
                (1.78, "harp", 88, 1.1, 0.72), (1.96, "harp", 91, 1.1, 0.74), (2.14, "harp", 96, 1.1, 0.78),
            ],
            [(0.0, "snare", 0.7), (0.65, "kick", 0.85), (1.58, "kick", 0.95), (1.58, "crash", 0.85)],
        ),
        "item_get": (
            1.7,
            [
                (0.00, "marimba", 74, 0.12, 0.82), (0.12, "marimba", 78, 0.12, 0.85),
                (0.24, "marimba", 81, 0.14, 0.88), (0.40, "glock", 86, 0.85, 0.92),
                (0.40, "epiano", 74, 0.85, 0.72), (0.40, "epiano", 81, 0.85, 0.72),
            ],
            [(0.40, "wood", 0.55)],
        ),
        "match": (
            2.2,
            [
                (0.00, "epiano", 72, 0.18, 0.80), (0.18, "epiano", 76, 0.18, 0.84),
                (0.36, "epiano", 79, 0.18, 0.88), (0.56, "glock", 84, 0.30, 0.92),
                (0.86, "glock", 88, 0.95, 0.94), (0.86, "brass", 76, 0.95, 0.76),
                (0.86, "brass", 79, 0.95, 0.78), (0.86, "brass", 84, 0.95, 0.84),
            ],
            [(0.86, "kick", 0.75), (0.86, "crash", 0.55)],
        ),
    }

    manifest_jingles = {}
    for slot, (dur, notes, drums) in jingles_spec.items():
        stereo = render_jingle(notes, dur, drums)
        fname = f"assets/bgm/jingle_{slot}.mp3"
        encode_mp3(stereo, out / fname.removeprefix("assets/"))
        manifest_jingles[slot] = {
            "file": fname,
            "gain": 0.84,
            "track": f"Olympus Original — {slot}",
        }

    sfx_map = build_all_sfx(sfx_dir)
    sfx_gain = {
        "menu_move": 0.65, "menu_ok": 0.70, "menu_back": 0.55, "dialog_ok": 0.55,
        "dice_spin": 0.42, "dice_hit": 0.68, "step": 0.75, "coin_one": 0.52,
        "coin_gain": 0.56, "coin_big": 0.62, "coin_lose": 0.50, "star": 0.72,
        "roulette": 0.60, "turn_banner": 0.64, "item": 0.68, "start": 0.72,
        "finish": 0.74, "whoosh": 0.42, "throw": 0.48, "power_shot": 0.60,
        "hit": 0.66, "wrong": 0.56, "jump": 0.52, "bonus": 0.66, "tick": 0.48,
    }
    manifest = {
        "bgm": manifest_bgm,
        "jingles": manifest_jingles,
        "sfx": sfx_map,
        "sfxGain": sfx_gain,
        "sfxLoops": {
            "dice_spin": {"loopStart": 0.0, "loopEnd": 0.8},
        },
        "license": "100% original synthesized soundtrack & SFX created for Hermes Party web/jam release (CC0).",
    }
    (out / "audio-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(tracks)} BGM tracks, {len(jingles_spec)} jingles, {len(sfx_map)} SFX in {out}")


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "dist/assets"
    main(target)

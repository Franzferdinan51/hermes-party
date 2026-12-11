"""Find loop points in each BGM chapter of the source rip (analysis only, prints JSON).

usage: python3 tools/audio/find_loops.py <source.webm> [slot ...]
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from audiolib import SR, decode, load_json  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
HOP = 1024
WIN = 4096


def features(x):
    n = 1 + (len(x) - WIN) // HOP
    idx = np.arange(WIN)[None, :] + HOP * np.arange(n)[:, None]
    fr = x[idx] * np.hanning(WIN)[None, :]
    mag = np.abs(np.fft.rfft(fr, axis=1))[:, 4:700]  # ~40 Hz .. 7.5 kHz
    f = np.log1p(mag * 10)
    f -= f.mean(axis=1, keepdims=True)
    f /= (np.linalg.norm(f, axis=1, keepdims=True) + 1e-9)
    return f


def edges(x, thr_db=-50):
    a = np.abs(x)
    thr = 10 ** (thr_db / 20)
    nz = np.where(a > thr)[0]
    return (nz[0], nz[-1]) if len(nz) else (0, len(x))


def best_lag(f, min_lag, max_lag, min_overlap):
    best = (-1, None)
    n = len(f)
    for L in range(min_lag, max_lag + 1):
        m = n - L
        if m < min_overlap:
            break
        s = np.einsum("ij,ij->i", f[:m], f[L:L + m])
        score = np.mean(s)
        if score > best[0]:
            best = (score, L)
    return best


def refine(x, t0, L, search):
    """Sample-accurate loop end: maximize xcorr of the 80 ms after t0 vs after t0+L (+-search samples)."""
    w = int(0.08 * SR)
    ref = x[t0:t0 + w]
    best = (-2, 0)
    for d in range(-search, search + 1):
        seg = x[t0 + L + d:t0 + L + d + w]
        if len(seg) < w:
            continue
        c = np.dot(ref, seg) / (np.linalg.norm(ref) * np.linalg.norm(seg) + 1e-12)
        if c > best[0]:
            best = (c, d)
    return L + best[1], best[0]


def analyze(src, item):
    pad = 2.0
    st = max(0, item["start"] - pad)
    x = decode(src, st, item["len"] + 2 * pad, mono=True)
    a, b = edges(x)
    f = features(x)
    fps = SR / HOP
    min_lag = int(6 * fps)
    max_lag = int((b - a) / SR * fps * 0.95)
    score, L = best_lag(f, min_lag, max_lag, min_overlap=int(3 * fps))
    if L is None:
        return {"error": "no lag"}
    # per-frame similarity at lag L: earliest sustained match = loop start candidate
    m = len(f) - L
    s = np.einsum("ij,ij->i", f[:m], f[L:L + m])
    good = s > 0.9
    run = 0
    t0f = None
    for i, g in enumerate(good):
        run = run + 1 if g else 0
        if run >= int(1.5 * fps):
            t0f = i - run + 1
            break
    if t0f is None:
        t0f = int(np.argmax(s))
    t0 = max(a, t0f * HOP + int(0.25 * SR))
    Ls, c = refine(x, t0, L * HOP, search=HOP * 2)
    end_avail = b
    return {
        "lag_s": Ls / SR, "lag_score": float(score), "xcorr": float(c),
        "audio_start_s": st + a / SR, "audio_end_s": st + b / SR,
        "loopStart_abs": st + t0 / SR, "loopEnd_abs": st + (t0 + Ls) / SR,
        "fits": bool(t0 + Ls <= end_avail),
        "match_frac": float(np.mean(good[t0f:])) if t0f < m else 0.0,
    }


def main():
    src = sys.argv[1]
    tracks = load_json(os.path.join(HERE, "tracks.json"))["bgm"]
    slots = sys.argv[2:] or list(tracks)
    out = {}
    for k in slots:
        r = analyze(src, tracks[k])
        out[k] = r
        print(k, json.dumps({kk: (round(v, 4) if isinstance(v, float) else v) for kk, v in r.items()}), flush=True)
    with open(os.environ.get("LOOPS_OUT", "/dev/null"), "w") as fo:
        json.dump(out, fo, indent=1)


if __name__ == "__main__":
    main()

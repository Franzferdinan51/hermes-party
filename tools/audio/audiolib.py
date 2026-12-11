"""Shared audio helpers for Hermes Party audio tools (python3.9 + numpy, ffmpeg on PATH)."""
import json
import re
import subprocess

import numpy as np

SR = 44100


def decode(path, start=None, dur=None, mono=False):
    """Decode any audio file to float32 numpy (frames, ch) at 44.1 kHz."""
    cmd = ["ffmpeg", "-v", "error"]
    if start is not None:
        cmd += ["-ss", "%.6f" % start]
    if dur is not None:
        cmd += ["-t", "%.6f" % dur]
    cmd += ["-i", path, "-f", "f32le", "-acodec", "pcm_f32le", "-ar", str(SR), "-ac", "1" if mono else "2", "-"]
    raw = subprocess.run(cmd, check=True, stdout=subprocess.PIPE).stdout
    x = np.frombuffer(raw, dtype=np.float32).copy()
    return x if mono else x.reshape(-1, 2)


def integrated_lufs(path):
    """Integrated loudness (LUFS) and true peak via ffmpeg ebur128."""
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, check=True)
    err = p.stderr.decode("utf-8", "replace")
    summ = err[err.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", summ).group(1))
    m = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summ)
    return i, (float(m.group(1)) if m else None)


def load_json(path):
    with open(path) as f:
        return json.load(f)

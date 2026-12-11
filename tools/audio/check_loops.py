"""Check every BGM loop seam in assets/audio-manifest.json (host python3 + numpy + ffmpeg).

Plays each file the way Web Audio loops it (audio up to loopEnd, then from loopStart) and reports:
  seam_db   RMS of the 10 ms centred on the jump minus RMS of the surrounding 50 ms on each side
            (FAIL if > +3 dB: an audible bump/click)
  jump      largest sample step across the jump / largest step in the surrounding 50 ms
            (FAIL if > 1.5: a discontinuity bigger than anything in the music around it)
  tail_db   RMS of (audio after loopEnd - audio after loopStart) relative to the music (dB, info:
            the shipped tail equals the loop start, so a player that overruns loopEnd hears the same audio)
  lufs      integrated loudness (FAIL if more than 1 LU from -18)
exit 0 only if every BGM passes.
"""
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from audiolib import SR, decode, integrated_lufs, load_json  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))


def rms_db(a):
    return 20 * np.log10(np.sqrt(np.mean(np.asarray(a, dtype=np.float64) ** 2)) + 1e-9)


def check(entry):
    path = os.path.join(REPO, entry["file"])
    x = decode(path).astype(np.float64)
    s = int(round(entry["loopStart"] * SR))
    e = int(round(entry["loopEnd"] * SR)) if entry["loopEnd"] is not None else len(x)
    w50, w5 = int(0.05 * SR), int(0.005 * SR)
    played = np.concatenate([x[e - w50 - w5:e], x[s:s + w50 + w5]])
    j = w50 + w5
    seam = played[j - w5:j + w5]
    around = np.concatenate([played[:j - w5], played[j + w5:]])
    seam_db = rms_db(seam) - rms_db(around)
    steps = np.abs(np.diff(played, axis=0)).max(axis=1)
    jump = steps[j - 1] / (np.max(np.concatenate([steps[:j - 2], steps[j + 1:]])) + 1e-12)
    n = min(w50 * 4, len(x) - e)
    tail_db = rms_db(x[e:e + n] - x[s:s + n]) - rms_db(x[s:s + n]) if n > 0 else float("nan")
    lufs, _ = integrated_lufs(path)
    ok = seam_db <= 3.0 and jump <= 1.5 and abs(lufs + 18.0) <= 1.0 and 0 <= s < e <= len(x)
    return ok, seam_db, jump, tail_db, lufs, len(x) / SR


def main():
    m = load_json(os.path.join(REPO, "assets", "audio-manifest.json"))
    items = []
    for k, v in m["bgm"].items():
        if isinstance(v, list):
            items += [("%s[%d]" % (k, i), e) for i, e in enumerate(v) if e]
        elif v:
            items.append((k, v))
    bad = 0
    print("%-18s %8s %6s %8s %7s %7s  %s" % ("slot", "seam_db", "jump", "tail_db", "lufs", "dur_s", "result"))
    for k, e in items:
        ok, sd, jp, td, lu, du = check(e)
        bad += not ok
        print("%-18s %+8.2f %6.2f %+8.1f %7.1f %7.2f  %s" % (k, sd, jp, td, lu, du, "PASS" if ok else "FAIL"))
    print("%d/%d BGM loops pass" % (len(items) - bad, len(items)))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()

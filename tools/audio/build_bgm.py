"""Build assets/bgm/*.ogg (looped, loudness-matched MPDS BGM + jingles) and assets/bgm/PROVENANCE.json.

usage (needs soundfile for Vorbis encoding; ffmpeg's own vorbis encoder is experimental):
  uv run --no-project --with soundfile --with numpy python tools/audio/build_bgm.py <source-audio> [--whoosh]

<source-audio> = the yt-dlp bestaudio download of tracks.json's source.url.
"""
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from audiolib import SR, decode, integrated_lufs, load_json  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(REPO, "assets", "bgm")
TMP = os.environ.get("TMPDIR", "/tmp")
BGM_LUFS = -18.0
JINGLE_LUFS = -16.0
XFADE = 0.4      # s, baked crossfade into loopStart
TAIL = 1.0       # s of post-loop audio (== audio after loopStart) kept after loopEnd
VORBIS_Q = 0.5   # libvorbis quality 5 (soundfile compression_level = 1 - q)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def track_edges(src, item):
    """Find the track's real start/end inside its chapter: silence gaps (< -55 dB, 50 ms RMS)."""
    pad = 4.0
    st = max(0.0, item["start"] - pad)
    x = decode(src, st, item["len"] + 2 * pad, mono=True)
    w = int(0.05 * SR)
    n = len(x) // w
    r = 20 * np.log10(np.sqrt(np.mean(x[:n * w].reshape(n, w) ** 2, axis=1)) + 1e-9)
    runs, i = [], 0
    while i < n:
        if r[i] < -55:
            j = i
            while j < n and r[j] < -55:
                j += 1
            runs.append((st + i * 0.05, st + j * 0.05))
            i = j
        else:
            i += 1
    cs, ce = item["start"], item["start"] + item["len"]
    a = min(runs, key=lambda q: abs(q[1] - cs))[1]
    b = min(runs, key=lambda q: abs(q[0] - ce))[0]
    # sample-accurate onset: first sample above -50 dBFS from 0.1 s before a
    seg = decode(src, a - 0.1, 0.6, mono=True)
    on = np.where(np.abs(seg) > 10 ** (-50 / 20))[0]
    a = a - 0.1 + (on[0] / SR if len(on) else 0.1)
    return a, b


def ncc_peak(ref, seg):
    """Offset (samples) of ref inside seg maximizing normalized cross-correlation."""
    n = len(seg) + len(ref)
    nf = 1 << (n - 1).bit_length()
    c = np.fft.irfft(np.fft.rfft(seg, nf) * np.conj(np.fft.rfft(ref, nf)), nf)[:len(seg) - len(ref) + 1]
    e = np.cumsum(np.concatenate([[0.0], seg.astype(np.float64) ** 2]))
    en = np.sqrt(e[len(ref):] - e[:-len(ref)]) * np.linalg.norm(ref) + 1e-12
    v = c / en
    k = int(np.argmax(v))
    return k, float(v[k])


def build_bgm(src, slot, item):
    a, b = track_edges(src, item)
    x = decode(src, a, b - a)              # stereo float32
    m = x.mean(axis=1)
    t0 = int(round(item["loop"][0] * SR))
    lc = int(round(item["loop"][1] * SR))
    search = int(0.01 * SR)   # tracks.json period is already sample-accurate from the seam scan
    refn = SR
    ref = m[t0:t0 + refn]
    seg = m[t0 + lc - search:t0 + lc + search + refn]
    k, corr = ncc_peak(ref, seg)
    L = lc - search + k
    # second witness 4 s later
    k2, corr2 = ncc_peak(m[t0 + int(4 * SR):t0 + int(4 * SR) + refn],
                         m[t0 + int(4 * SR) + L - 200:t0 + int(4 * SR) + L + 200 + refn])
    end = t0 + L
    assert end + int(TAIL * SR) < len(x) - int(3 * SR), (slot, "loop runs into the track's fade-out")
    F = int(XFADE * SR)
    out, inn = x[end - F:end], x[t0 - F:t0]
    rho = float(np.clip(np.dot(out.mean(1), inn.mean(1)) /
                        (np.linalg.norm(out.mean(1)) * np.linalg.norm(inn.mean(1)) + 1e-12), 0, 1))
    t = (np.arange(F) + 0.5) / F
    go, gi = np.cos(t * np.pi / 2), np.sin(t * np.pi / 2)          # equal-power law ...
    norm = np.sqrt(go ** 2 + gi ** 2 + 2 * rho * go * gi)            # ... corrected for correlation rho
    xf = (out * (go / norm)[:, None] + inn * (gi / norm)[:, None]).astype(np.float32)
    y = np.concatenate([x[:end - F], xf, x[t0:t0 + int(TAIL * SR)]])
    fi = int(0.005 * SR)
    y[:fi] *= np.linspace(0, 1, fi)[:, None]
    fo = int(0.03 * SR)
    y[-fo:] *= np.linspace(1, 0, fo)[:, None]
    info = {"track_start_s": round(a, 4), "track_end_s": round(b, 4),
            "loopStart": round(t0 / SR, 6), "loopEnd": round(end / SR, 6), "loop_len_s": round(L / SR, 6),
            "loop_xcorr": round(corr, 4), "loop_xcorr_witness_4s": round(corr2, 4),
            "witness_offset_samples": int(k2 - 200), "xfade_rho": round(rho, 4)}
    return y, info


def build_jingle(src, item):
    a, b = track_edges(src, item)
    y = decode(src, a, b - a + 0.05)
    fo = int(0.04 * SR)
    y[-fo:] *= np.linspace(1, 0, fo)[:, None]
    fi = int(0.003 * SR)
    y[:fi] *= np.linspace(0, 1, fi)[:, None]
    return y, {"track_start_s": round(a, 4), "track_end_s": round(b, 4)}


def loudnorm_measure(wav):
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", wav, "-af",
                        "loudnorm=I=-18:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                       stderr=subprocess.PIPE, check=True)
    err = p.stderr.decode("utf-8", "replace")
    return json.loads(err[err.rfind("{"):err.rfind("}") + 1])


def write_ogg(dst, z):
    """libsndfile's Vorbis writer segfaults on large single writes: feed it 4096-frame blocks."""
    z = np.ascontiguousarray(z, dtype=np.float32)
    with sf.SoundFile(dst, "w", SR, z.shape[1], format="OGG", subtype="VORBIS",
                      compression_level=1 - VORBIS_Q) as f:
        for i in range(0, len(z), 4096):
            f.write(z[i:i + 4096])


def finish(y, target, name, cmds):
    wav = os.path.join(TMP, "hp_audio_%s.wav" % name)
    sf.write(wav, y, SR, subtype="FLOAT")
    meas = loudnorm_measure(wav)                       # pass 1: measure
    gain_db = target - float(meas["input_i"])
    capped = False
    if float(meas["input_tp"]) + gain_db > -1.0:        # never clip: stop the gain at -1 dBTP (no limiter)
        gain_db = -1.0 - float(meas["input_tp"])
        capped = True
    z = y * (10 ** (gain_db / 20))                      # pass 2: static linear gain (keeps loop samples exact)
    dst = os.path.join(OUT, name + ".ogg")
    write_ogg(dst, z)
    os.remove(wav)
    lufs, peak = integrated_lufs(dst)
    cmds.append("loudnorm pass1 (I=%.1f) measured input_i=%s input_tp=%s; pass2 static gain %+.2f dB%s; "
                "soundfile OGG/VORBIS q%d" % (target, meas["input_i"], meas["input_tp"], gain_db,
                                             " (capped at -1 dBTP true peak)" if capped else "", int(VORBIS_Q * 10)))
    return dst, {"measured_input_lufs": float(meas["input_i"]), "gain_db": round(gain_db, 3),
                 "shipped_lufs": lufs, "shipped_peak_dbfs": peak}


def make_whoosh():
    """Whoosh = first 0.6 s of the MPDS turn-banner slide-in capture (cartridge SFX), short fade-out."""
    src = os.path.join(REPO, "assets", "sfx", "mpds-turn-banner.wav")
    x, sr = sf.read(src, dtype="float32", always_2d=True)
    n = int(0.6 * sr)
    y = x[:n].copy()
    fo = int(0.12 * sr)
    y[-fo:] *= (np.cos(np.linspace(0, np.pi / 2, fo)) ** 2)[:, None]
    dst = os.path.join(REPO, "assets", "sfx", "mpds-x-whoosh.wav")
    sf.write(dst, y, sr, subtype="PCM_16")
    return dst, sha256(src), sha256(dst)


def main():
    src = sys.argv[1]
    T = load_json(os.path.join(HERE, "tracks.json"))
    os.makedirs(OUT, exist_ok=True)
    src_sha = sha256(src)
    today = datetime.date.today().isoformat()
    prov = {"source": dict(T["source"], retrieved=today, download_file=os.path.basename(src),
                           download_sha256=src_sha,
                           download_command='uvx --from "yt-dlp[default]" yt-dlp -f bestaudio -o "src_%(id)s.%(ext)s" ' +
                                            T["source"]["url"]),
            "game": "Mario Party DS (Nintendo / Hudson Soft, 2007), original soundtrack",
            "license_note": "Original Nintendo music, shipped for a non-commercial gift build (khope decision).",
            "build": "uv run --no-project --with soundfile --with numpy python tools/audio/build_bgm.py <download>",
            "files": {}}
    only = [s for s in sys.argv[2:] if not s.startswith("--")]
    for kind, target in (("bgm", BGM_LUFS), ("jingles", JINGLE_LUFS)):
        for slot, item in T[kind].items():
            name = slot if kind == "bgm" else "jingle_" + slot
            if only and name not in only:
                continue
            cmds = ["ffmpeg -ss <chapter-4s> -t <len+8s> -i %s -f f32le -ar 44100 -ac 2 - (decode)" % os.path.basename(src)]
            if kind == "bgm":
                y, info = build_bgm(src, slot, item)
                cmds.append("trim to track edges (silence < -55 dB); loop period refined by normalized xcorr; "
                            "%.1f s correlation-corrected equal-power crossfade of pre-loopStart audio into loopEnd; "
                            "%.1f s post-loop tail (== audio from loopStart)" % (XFADE, TAIL))
            else:
                y, info = build_jingle(src, item)
                cmds.append("trim to track edges (silence < -55 dB), 3 ms fade-in, 40 ms fade-out")
            dst, ln = finish(y, target, name, cmds)
            info.update(ln)
            rel = os.path.relpath(dst, REPO)
            prov["files"][rel] = dict({"slot": slot, "kind": kind, "original_track": item["track"],
                                       "source_url": T["source"]["url"], "source_chapter_start_s": item["start"],
                                       "retrieved": today, "source_download_sha256": src_sha,
                                       "sha256": sha256(dst), "processing": cmds}, **info)
            print(rel, json.dumps({k: info[k] for k in info if k in ("loopStart", "loopEnd", "loop_xcorr",
                                                                    "loop_xcorr_witness_4s", "xfade_rho",
                                                                    "gain_db", "shipped_lufs", "shipped_peak_dbfs")}),
                  flush=True)
    if "--whoosh" in sys.argv:
        dst, s0, s1 = make_whoosh()
        prov["files"][os.path.relpath(dst, REPO)] = {
            "kind": "sfx", "slot": "whoosh", "derived_from": "assets/sfx/mpds-turn-banner.wav", "derived_from_sha256": s0,
            "sha256": s1, "note": "MPDS turn-banner slide-in (DeSmuME capture, see assets/sfx/mpds-native-captures.json); "
                                  "first 0.6 s, 0.12 s cos^2 fade-out. No isolated MPDS swoosh was available.",
            "processing": ["soundfile read; keep 0.0-0.6 s; cos^2 fade 0.48-0.6 s; PCM_16 wav"]}
        print(os.path.relpath(dst, REPO))
    pp = os.path.join(OUT, "PROVENANCE.json")
    if only and os.path.exists(pp):
        old = load_json(pp)
        old["files"].update(prov["files"])
        prov["files"] = old["files"]
    with open(pp, "w") as f:
        json.dump(prov, f, indent=2, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()

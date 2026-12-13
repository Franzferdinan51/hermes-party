"""Validate assets/audio-manifest.json against the shared spec (host python3, stdlib only).

Checks: required bgm/jingle/sfx keys, bgm.minigame is a list of >= 3, every referenced file exists,
loop points are ordered, and every bgm/jingle file has a PROVENANCE.json entry whose sha256 matches.
Check every WAV tail, including unused legacy captures, and the input/output hashes of sample edits.
"""
import array
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import wave

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BGM = ["title", "select", "intro_order", "star_show", "board", "frenzy", "minigame_intro", "minigame", "results"]
JINGLES = ["minigame_win", "minigame_lose", "star_get", "turn_start", "game_end", "item_get", "match"]
SFX = ["menu_move", "menu_ok", "menu_back", "dialog_ok", "dice_spin", "dice_hit", "step", "coin_one",
       "coin_gain", "coin_big", "coin_lose", "star", "roulette", "turn_banner", "item", "start", "finish",
       "whoosh", "throw", "power_shot", "hit", "wrong", "jump", "bonus", "tick"]


def sha256(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def tail_rms(path):
    with wave.open(str(path), 'rb') as src:
        channels = src.getnchannels()
        frames = round(.01 * src.getframerate())
        if src.getsampwidth() != 2 or src.getnframes() < frames or frames <= 0:
            raise ValueError('expected at least 10 ms of PCM16 audio')
        src.setpos(src.getnframes() - frames)
        pcm = array.array('h', src.readframes(frames))
        if len(pcm) != channels * frames:
            raise ValueError('truncated WAV')
        if sys.byteorder != 'little':
            pcm.byteswap()
        # Never let one quiet channel conceal an abrupt cut on the other.
        return max(math.sqrt(sum(v * v for v in pcm[ch::channels]) / frames)
                   for ch in range(channels)) / 32768


def main():
    errs: list[str] = []
    m = json.load(open(os.path.join(REPO, "assets", "audio-manifest.json")))
    prov = json.load(open(os.path.join(REPO, "assets", "bgm", "PROVENANCE.json")))["files"]
    edits = json.loads(Path(__file__).with_name('tracks.json').read_text()).get('board_edits', {})
    local = {f'{kind}.{slot}': spec for kind in ('bgm', 'jingles') for slot, spec in edits.get(kind, {}).items()}
    for top in ("bgm", "jingles", "sfx", "sfxGain", "sfxLoops"):
        if not isinstance(m.get(top), dict):
            errs.append("missing object %s" % top)
    if errs:
        print("\n".join(errs))
        sys.exit(1)
    files = []

    def entry(where, e, loop):
        if e is None:
            errs.append("%s is null" % where)
            return
        for f in (("file", "loopStart", "loopEnd", "gain") if loop else ("file", "gain")):
            if f not in e:
                errs.append("%s missing %s" % (where, f))
        if loop and not (isinstance(e.get("loopStart"), (float, int)) and
                         isinstance(e.get("loopEnd"), (float, int)) and 0 <= e["loopStart"] < e["loopEnd"]):
            errs.append("%s loop points out of order" % where)
        record = prov.get(e.get("file"), {})
        if record and (record.get("original_track") != e.get("track") or
                       (loop and any(record.get(k) != e.get(k) for k in ("loopStart", "loopEnd")))):
            errs.append("%s track or loop does not match PROVENANCE.json" % where)
        if not (0 < e.get("gain", 0) <= 2):
            errs.append("%s gain out of range" % where)
        files.append((where, e.get("file"), True))

    for k in BGM:
        if k not in m["bgm"]:
            errs.append("bgm.%s missing" % k)
    for k, v in m["bgm"].items():
        if k == "minigame":
            if not isinstance(v, list) or len(v) < 3:
                errs.append("bgm.minigame must be a list of >= 3")
            for i, e in enumerate(v or []):
                entry("bgm.minigame[%d]" % i, e, True)
        else:
            entry("bgm.%s" % k, v, True)
    for k in JINGLES:
        if k not in m["jingles"]:
            errs.append("jingles.%s missing" % k)
        else:
            entry("jingles.%s" % k, m["jingles"][k], False)
    for k in SFX:
        if k not in m["sfx"]:
            errs.append("sfx.%s missing" % k)
    for k, rel in m["sfx"].items():
        if not isinstance(rel, str) or not rel.endswith(".wav") or rel.endswith("/mpds-start.wav"):
            errs.append("sfx.%s needs a playable WAV, got %r" % (k, rel))
        else:
            files.append(("sfx.%s" % k, rel, False))
        gain = m["sfxGain"].get(k)
        if not isinstance(gain, (float, int)) or not 0 < gain <= 1:
            errs.append("sfxGain.%s missing or out of range" % k)
    spin = m["sfxLoops"].get("dice_spin")
    if not isinstance(spin, dict) or not all(isinstance(spin.get(k), (float, int)) for k in ("loopStart", "loopEnd")):
        errs.append("sfxLoops.dice_spin needs loop points")
    elif not 0 < spin["loopStart"] < spin["loopEnd"]:
        errs.append("sfxLoops.dice_spin loop points out of order")
    for where, rel, needs_prov in files:
        p = os.path.join(REPO, rel or "")
        if not rel or not os.path.isfile(p):
            errs.append("%s -> %s does not exist" % (where, rel))
            continue
        if needs_prov or rel.startswith("assets/sfx/sfx-"):
            pr = prov.get(rel)
            if not pr:
                errs.append("%s -> %s has no PROVENANCE.json entry" % (where, rel))
            elif pr.get("sha256") != sha256(p):
                errs.append("%s -> %s sha256 differs from PROVENANCE.json" % (where, rel))
            elif pr.get("derived_from") and (not needs_prov or where in local):
                src = Path(REPO) / pr["derived_from"]
                if not src.is_file() or sha256(src) != pr.get("derived_from_sha256"):
                    errs.append("%s source missing or changed: %s" % (where, src))
                if not needs_prov and not pr["derived_from"].startswith("assets/sfx/mpds-"):
                    errs.append("%s must identify an MPDS sample" % where)
                if needs_prov:
                    spec = local[where]
                    if (spec['source'], spec['track'], spec['requested']['track']) != (
                            pr['derived_from'], pr.get('original_track'), pr.get('alternative_for')):
                        errs.append('%s local edit does not match tracks.json' % where)
                    print('%s: local alternative %s (not %s)' % (where, spec['track'], spec['requested']['track']))
                elif where.split('.')[1] not in pr.get('slots', []):
                    errs.append('%s not listed in sample edit provenance' % where)
            elif not needs_prov or not (pr.get("source_url") and pr.get("original_track") and pr.get("source_download_sha256")):
                errs.append("%s -> %s missing source provenance" % (where, rel))
    tails: dict[str, float] = {}
    for path in sorted((Path(REPO) / 'assets/sfx').glob('*.wav')):
        try:
            tails[path.name] = rms = tail_rms(path)
            if rms >= .015:
                errs.append('%s: final 10 ms RMS %.6f >= 0.015' % (path.name, rms))
        except (EOFError, ValueError, wave.Error) as exc:
            errs.append('%s: invalid WAV: %s' % (path.name, exc))
    if tails:
        peak = max(tails, key=tails.__getitem__)
        print('WAV tails: %d, highest 10 ms channel RMS %.6f (%s)' % (len(tails), tails[peak], peak))
    print("bgm slots:", sorted(m["bgm"]), "minigame themes:", len(m["bgm"].get("minigame") or []))
    print("jingles:", sorted(m["jingles"]), "sfx keys:", len(m["sfx"]))
    print("files checked: %d" % len(files))
    if errs:
        print("FAIL\n" + "\n".join(errs))
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main()

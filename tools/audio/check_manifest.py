"""Validate assets/audio-manifest.json against the shared spec (host python3, stdlib only).

Checks: required bgm/jingle/sfx keys, bgm.minigame is a list of >= 3, every referenced file exists,
loop points are ordered, and every bgm/jingle file has a PROVENANCE.json entry whose sha256 matches.
exit 0 when everything holds.
"""
import hashlib
import json
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BGM = ["title", "select", "board", "frenzy", "minigame_intro", "minigame", "results"]
JINGLES = ["minigame_win", "minigame_lose", "star_get", "turn_start", "game_end"]
SFX = ["menu_move", "menu_ok", "menu_back", "dialog_ok", "dice_spin", "dice_hit", "step", "coin_one",
       "coin_gain", "coin_big", "coin_lose", "star", "roulette", "turn_banner", "item", "start", "finish",
       "whoosh", "throw", "power_shot", "hit", "wrong", "jump", "bonus", "tick"]


def sha256(p):
    with open(p, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def main():
    errs = []
    m = json.load(open(os.path.join(REPO, "assets", "audio-manifest.json")))
    prov = json.load(open(os.path.join(REPO, "assets", "bgm", "PROVENANCE.json")))["files"]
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
        if loop and e.get("loopEnd") is not None and not (0 <= e["loopStart"] < e["loopEnd"]):
            errs.append("%s loop points out of order" % where)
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
        if needs_prov:
            pr = prov.get(rel)
            if not pr:
                errs.append("%s -> %s has no PROVENANCE.json entry" % (where, rel))
            elif pr.get("sha256") != sha256(p):
                errs.append("%s -> %s sha256 differs from PROVENANCE.json" % (where, rel))
            elif not (pr.get("source_url") and pr.get("original_track") and pr.get("source_download_sha256")):
                errs.append("%s -> %s provenance lacks source_url/original_track/source sha" % (where, rel))
    print("bgm slots:", sorted(m["bgm"]), "minigame themes:", len(m["bgm"].get("minigame") or []))
    print("jingles:", sorted(m["jingles"]), "sfx keys:", len(m["sfx"]))
    print("files checked: %d" % len(files))
    if errs:
        print("FAIL\n" + "\n".join(errs))
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main()

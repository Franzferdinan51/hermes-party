"""Write assets/audio-manifest.json from assets/bgm/PROVENANCE.json + the MPDS sfx captures.

usage: python3 tools/audio/write_manifest.py
BGM is normalized to -18 LUFS and jingles to -16 LUFS by build_bgm.py, so they share one gain.
sfx gains level each capture's loudest 100 ms window to SFX_TARGET_DB (extra key `sfxGain`).
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from audiolib import SR, decode, load_json  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))
BGM_GAIN = 0.8
JINGLE_GAIN = 0.8
SFX_TARGET_DB = -16.0

SFX = {
    "menu_move": "assets/sfx/mpds-item-focus.wav",
    "menu_ok": "assets/sfx/mpds-menu.wav",
    "menu_back": "assets/sfx/mpds-start.wav",
    "dice_spin": "assets/sfx/mpds-dice-spin.wav",
    "dice_hit": "assets/sfx/mpds-die-hit.wav",
    "step": "assets/sfx/mpds-board-step.wav",
    "coin_gain": "assets/sfx/mpds-coin.wav",
    "coin_lose": "assets/sfx/mpds-coin-contact.wav",
    "star": "assets/bgm/jingle_star_get.ogg",
    "roulette": "assets/sfx/mpds-roulette.wav",
    "turn_banner": "assets/sfx/mpds-turn-banner.wav",
    "item": "assets/sfx/mpds-item-confirm.wav",
    "start": "assets/sfx/mpds-native-start.wav",
    "finish": "assets/sfx/mpds-native-finish.wav",
    "whoosh": "assets/sfx/mpds-x-whoosh.wav",
}
BGM_SLOTS = ["title", "select", "board", "board_alt", "frenzy", "minigame_intro", "results"]
JINGLES = ["minigame_win", "minigame_lose", "star_get", "turn_start", "game_end"]


def peak_window_db(path):
    x = decode(os.path.join(REPO, path), mono=True).astype(np.float64)
    w = int(0.1 * SR)
    if len(x) < w:
        x = np.pad(x, (0, w - len(x)))
    c = np.cumsum(np.concatenate([[0.0], x ** 2]))
    ms = (c[w:] - c[:-w]) / w
    return 10 * np.log10(ms.max() + 1e-12)


def main():
    prov = load_json(os.path.join(REPO, "assets", "bgm", "PROVENANCE.json"))["files"]

    def bgm(slot):
        rel = "assets/bgm/%s.ogg" % slot
        p = prov[rel]
        return {"file": rel, "loopStart": p["loopStart"], "loopEnd": p["loopEnd"], "gain": BGM_GAIN,
                "track": p["original_track"]}

    m = {"bgm": {s: bgm(s) for s in BGM_SLOTS}, "jingles": {}, "sfx": {}, "sfxGain": {}}
    mg = sorted(k for k in (os.path.basename(f)[:-4] for f in prov) if k.startswith("minigame_") and k[9:].isdigit())
    m["bgm"]["minigame"] = [bgm(s) for s in mg]
    for j in JINGLES:
        rel = "assets/bgm/jingle_%s.ogg" % j
        m["jingles"][j] = {"file": rel, "gain": JINGLE_GAIN, "track": prov[rel]["original_track"]}
    for k, rel in SFX.items():
        m["sfx"][k] = rel
        if rel.startswith("assets/bgm/"):
            m["sfxGain"][k] = JINGLE_GAIN
        else:
            g = 10 ** ((SFX_TARGET_DB - peak_window_db(rel)) / 20)
            m["sfxGain"][k] = round(float(min(1.0, max(0.25, g))), 2)
    order = ["title", "select", "board", "board_alt", "frenzy", "minigame_intro", "minigame", "results"]
    m["bgm"] = {k: m["bgm"][k] for k in order}
    with open(os.path.join(REPO, "assets", "audio-manifest.json"), "w") as f:
        json.dump(m, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(json.dumps(m["sfxGain"]))


if __name__ == "__main__":
    main()

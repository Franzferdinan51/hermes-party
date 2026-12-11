#!/usr/bin/env python3
"""Build assets/bg/*.png (640x360) from the 320x180 bases in tools/art/src (nearest x2 only).

usage (repo root): sprite-venv python tools/art/build_bg.py
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
NAMES = ["title", "select", "minigame-intro", "results"]

if __name__ == "__main__":
    os.makedirs(os.path.join(ROOT, "assets", "bg"), exist_ok=True)
    for n in NAMES:
        im = Image.open(os.path.join(HERE, "src", n + ".png")).convert("RGB")
        out = os.path.join(ROOT, "assets", "bg", n + ".png")
        im.resize((640, 360), Image.Resampling.NEAREST).save(out, optimize=True)
        print("bg", out)

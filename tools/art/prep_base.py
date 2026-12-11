#!/usr/bin/env python3
"""Turn generated raw art (nous-party/art/raw/*.png, 1344x756) into true chunky low-res bases.

usage: sprite-venv python tools/art/prep_base.py
Writes tools/art/src/<name>.png at 320x180 (board: cropped so the arena floor fits the engine ring),
quantized to a small palette. build_board.py / build_bg.py upscale these with nearest only.
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.expanduser("~/.hermes/profiles/kami/workspace/nous-party/art/raw")
SRC = os.path.join(HERE, "src")
LOW = (320, 180)
NIGHT = (25, 25, 48)  # #191930

# Source crop boxes (raw 1344x756 px). board_a: arena floor centre ~(672,420), rx~542, ry~273;
# scaled 1.095x so the floor ellipse becomes ~(640,380) rx593 ry299 around the engine ring (rx520 ry270).
JOBS = {
    "board": ("board_a.png", (88, 73, 1257, 731), 40, 0.25),
    "title": ("title_a.png", None, 40, 0.0),
    "select": ("select_a.png", None, 32, 0.25),
    "minigame-intro": ("intro_a.png", None, 32, 0.0),
    "results": ("results_a.png", None, 40, 0.0),
}


def prep(name, raw, box, colors, night):
    im = Image.open(os.path.join(RAW, raw)).convert("RGB")
    if box:
        im = im.crop(box)
    im = im.resize(LOW, Image.Resampling.BOX)
    if night:
        im = Image.blend(im, Image.new("RGB", LOW, NIGHT), night)
    # small accents (Nous Girl's red dress) vanish under median cut; octree keeps them
    method = Image.Quantize.FASTOCTREE if name == "title" else Image.Quantize.MEDIANCUT
    im = im.quantize(colors=colors, method=method, dither=Image.Dither.NONE).convert("RGB")
    os.makedirs(SRC, exist_ok=True)
    im.save(os.path.join(SRC, name + ".png"))
    print("base", name, im.size)


if __name__ == "__main__":
    for n, (raw, box, colors, night) in JOBS.items():
        prep(n, raw, box, colors, night)

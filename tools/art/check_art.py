#!/usr/bin/env python3
"""Check the art deliverables exist with the stated sizes and the walkway covers every engine space.

usage (repo root): sprite-venv python tools/art/check_art.py
"""
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
from build_board import load_spaces, WALK_COLORS  # noqa: E402

SIZES = {
    "assets/board/olympus.png": (1280, 720),
    "assets/bg/title.png": (640, 360),
    "assets/bg/select.png": (640, 360),
    "assets/bg/minigame-intro.png": (640, 360),
    "assets/bg/results.png": (640, 360),
    "assets/ui/dice.png": (320, 32),
    "assets/ui/coin.png": (12, 12),
    "assets/ui/star.png": (16, 16),
    "assets/ui/frame.png": (48, 48),
    "assets/ui/logo.png": None,
}
for t in ["blue", "red", "star", "item", "friend", "duel", "event", "start"]:
    SIZES["assets/ui/spaces/%s.png" % t] = (48, 48)

errors = []
for path, size in SIZES.items():
    p = os.path.join(ROOT, path)
    if not os.path.isfile(p):
        errors.append("missing " + path)
        continue
    im = Image.open(p)
    if size and im.size != size:
        errors.append("%s is %s, want %s" % (path, im.size, size))
    if path.startswith("assets/ui/") and im.mode != "RGBA":
        errors.append("%s should be RGBA (transparent)" % path)
if not os.path.isfile(os.path.join(ROOT, "assets/ART.md")):
    errors.append("missing assets/ART.md")

# every engine space centre must lie on the walkway stone
board = Image.open(os.path.join(ROOT, "assets/board/olympus.png")).convert("RGB")
spaces = load_spaces()
types = {s["type"] for s in spaces}
for s in spaces:
    if board.getpixel((s["x"], s["y"])) not in [c[:3] for c in WALK_COLORS]:
        errors.append("space %s (%d,%d) not on walkway: %s" % (s["id"], s["x"], s["y"], board.getpixel((s["x"], s["y"]))))
for t in types:
    if not os.path.isfile(os.path.join(ROOT, "assets/ui/spaces/%s.png" % t)):
        errors.append("no tile for engine space type " + t)

if errors:
    print("FAIL")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print("OK: %d files, %d engine spaces on walkway, space types %s" % (len(SIZES) + 1, len(spaces), sorted(types)))

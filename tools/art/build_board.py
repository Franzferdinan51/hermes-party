#!/usr/bin/env python3
"""Build assets/board/olympus.png (1280x720) from the low-res base art + the engine board coordinates.

usage (repo root): sprite-venv python tools/art/build_board.py
- Reads space coordinates and `next` edges from src/engine/boards/olympus.mjs via node, so the
  walkway follows the engine exactly; rerun after the engine changes coordinates.
- Draws the stone walkway at 1/4 resolution (320x180) and upscales x4 with nearest, so it shares the
  chunky pixel grid of the base art. No space discs: the game draws spaces live.
"""
import json, math, os, subprocess
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "assets", "board", "olympus.png")
SCALE = 4
W, H = 1280, 720

# Walkway palette (Hermes navy / periwinkle slate). check_art.py reads WALK_COLORS.
OUTLINE = (40, 40, 92)       # navy outline (daytime board: cream marble path, khope 2026-12-11)
EDGE = (133, 133, 249)       # #8585F9 periwinkle rim
STONE = (224, 218, 204)
STONE_HI = (242, 238, 228)
JOINT = (186, 176, 160)
WALK_COLORS = [EDGE, STONE, STONE_HI, JOINT]
HALF = 7      # stone half-width in low-res px (15 px wide = 60 world px, fits 48 px tiles)
RIM = 1       # periwinkle rim
LINE = 1      # dark outline


def load_spaces():
    code = ("import('./src/engine/boards/olympus.mjs').then(m=>console.log(JSON.stringify("
            "m.OLYMPUS.spaces.map(s=>({id:s.id,x:s.x,y:s.y,type:s.type,next:s.next.map(n=>n.to)})))))")
    out = subprocess.run(["node", "--input-type=module", "-e", code], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def edges(spaces):
    by = {s["id"]: s for s in spaces}
    seen = set()
    for s in spaces:
        for t in s["next"]:
            k = tuple(sorted((s["id"], t)))
            if k not in seen:
                seen.add(k)
                yield (s["x"] / SCALE, s["y"] / SCALE), (by[t]["x"] / SCALE, by[t]["y"] / SCALE)


def stroke(d, spaces, r, fill):
    for a, b in edges(spaces):
        d.line([a, b], fill=fill, width=2 * r + 1)
    for s in spaces:
        x, y = s["x"] / SCALE, s["y"] / SCALE
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def walkway(base, spaces):
    d = ImageDraw.Draw(base)
    stroke(d, spaces, HALF + RIM + LINE, OUTLINE)
    stroke(d, spaces, HALF + RIM, EDGE)
    stroke(d, spaces, HALF, STONE)
    # flagstone joints across the path, plus a lighter top half for a bevel
    for a, b in edges(spaces):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        nx, ny = -uy, ux
        if ny > 0 or (ny == 0 and nx > 0):
            nx, ny = -nx, -ny  # normal pointing up-screen
        d.line([(a[0] + nx * 2, a[1] + ny * 2), (b[0] + nx * 2, b[1] + ny * 2)], fill=STONE_HI, width=3)
        n = int(L // 4)
        for i in range(1, n):
            cx, cy = a[0] + ux * L * i / n, a[1] + uy * L * i / n
            d.line([(cx - nx * (HALF - 1), cy - ny * (HALF - 1)), (cx + nx * (HALF - 1), cy + ny * (HALF - 1))],
                   fill=JOINT, width=1)
    return base


HD = os.path.join(HERE, "src", "board-hd.png")   # HD-2D daytime sky-island art (khope 2026-12-11)


def main():
    spaces = load_spaces()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if os.path.exists(HD):
        # High-detail background stays high-res; only the walkway is chunky pixel art on top.
        bg = Image.open(HD).convert("RGBA").resize((W, H), Image.Resampling.LANCZOS)
        layer = Image.new("RGBA", (W // SCALE, H // SCALE), (0, 0, 0, 0))
        walkway(layer, spaces)
        bg.alpha_composite(layer.resize((W, H), Image.Resampling.NEAREST))
        bg.convert("RGB").save(OUT, optimize=True)
        print("board (hd)", OUT, (W, H), "spaces", len(spaces))
        return
    base = Image.open(os.path.join(HERE, "src", "board.png")).convert("RGB")
    assert base.size == (W // SCALE, H // SCALE), base.size
    low = walkway(base, spaces)
    low.resize((W, H), Image.Resampling.NEAREST).save(OUT, optimize=True)
    print("board", OUT, (W, H), "spaces", len(spaces))


if __name__ == "__main__":
    main()

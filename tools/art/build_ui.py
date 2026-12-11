#!/usr/bin/env python3
"""Hand-drawn Pillow UI art: space tiles, dice strip, coin, star, 9-slice frame, logo.

usage (repo root): sprite-venv python tools/art/build_ui.py
Palette: Hermes navy/periwinkle; gold #F5C542 only on coin and star.
"""
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
UI = os.path.join(os.path.dirname(os.path.dirname(HERE)), "assets", "ui")

INK = (13, 13, 36, 255)        # #0D0D24 outline
NAVY = (25, 25, 48, 255)       # #191930
NAVY2 = (0, 0, 145, 255)       # #000091
PERI = (133, 133, 249, 255)    # #8585F9
PERI_D = (92, 92, 190, 255)
WHITE = (250, 250, 255, 255)   # #FAFAFF
TEXT = (230, 230, 239, 255)    # #E6E6EF
GOLD = (245, 197, 66, 255)     # #F5C542 coins/stars only
GOLD_D = (184, 132, 30, 255)
GOLD_L = (255, 236, 160, 255)
CLEAR = (0, 0, 0, 0)

# 4x7 digits, 5x7 letters. '#' = on.
FONT = {
    "0": ["####", "#..#", "#..#", "#..#", "#..#", "#..#", "####"],
    "1": [".##.", "###.", ".##.", ".##.", ".##.", ".##.", "####"],
    "2": ["####", "...#", "...#", "####", "#...", "#...", "####"],
    "3": ["####", "...#", "...#", ".###", "...#", "...#", "####"],
    "4": ["#..#", "#..#", "#..#", "####", "...#", "...#", "...#"],
    "5": ["####", "#...", "#...", "####", "...#", "...#", "####"],
    "6": ["####", "#...", "#...", "####", "#..#", "#..#", "####"],
    "7": ["####", "...#", "...#", "..#.", ".#..", ".#..", ".#.."],
    "8": ["####", "#..#", "#..#", "####", "#..#", "#..#", "####"],
    "9": ["####", "#..#", "#..#", "####", "...#", "...#", "####"],
    "H": ["##..##", "##..##", "##..##", "######", "##..##", "##..##", "##..##"],
    "E": ["######", "##....", "##....", "#####.", "##....", "##....", "######"],
    "R": ["#####.", "##..##", "##..##", "#####.", "##.##.", "##..##", "##..##"],
    "M": ["##...##", "###.###", "#######", "##.#.##", "##...##", "##...##", "##...##"],
    "S": [".#####", "##....", "##....", ".####.", "....##", "....##", "#####."],
    "P": ["#####.", "##..##", "##..##", "#####.", "##....", "##....", "##...."],
    "A": [".####.", "##..##", "##..##", "######", "##..##", "##..##", "##..##"],
    "T": ["######", "..##..", "..##..", "..##..", "..##..", "..##..", "..##.."],
    "Y": ["##..##", "##..##", ".####.", "..##..", "..##..", "..##..", "..##.."],
}


def glyph(d, ch, x, y, s, fill):
    for r, row in enumerate(FONT[ch]):
        for c, v in enumerate(row):
            if v == "#":
                d.rectangle([x + c * s, y + r * s, x + c * s + s - 1, y + r * s + s - 1], fill=fill)
    return len(FONT[ch][0]) * s


def bitmap(d, rows, x, y, colors):
    for r, row in enumerate(rows):
        for c, v in enumerate(row):
            if v in colors:
                d.point((x + c, y + r), fill=colors[v])


def disc(fill, light, dark):
    im = Image.new("RGBA", (24, 24), CLEAR)
    d = ImageDraw.Draw(im)
    d.ellipse([1, 2, 22, 23], fill=INK)          # drop / outline
    d.ellipse([1, 1, 22, 21], fill=INK)
    d.ellipse([2, 2, 21, 20], fill=dark)
    d.ellipse([2, 2, 21, 18], fill=fill)
    d.arc([4, 4, 19, 16], 200, 290, fill=light, width=1)
    return im, d


ICONS = {
    "plus": [".....", "..W..", "..W..", "WWWWW", "..W..", "..W..", "....."],
    "minus": [".....", ".....", ".....", "WWWWW", ".....", ".....", "....."],
    "q": [".WWW.", "W...W", "....W", "..WW.", "..W..", ".....", "..W.."],
    "heart": [".W.W.", "WWWWW", "WWWWW", "WWWWW", ".WWW.", "..W..", "....."],
    "box": ["WWWWW", "W.W.W", "WWWWW", "W.W.W", "W.W.W", "WWWWW", "....."],
    "duel": ["W...W", ".W.W.", "..W..", ".W.W.", "W...W", ".....", "....."],
    "arrow": ["..W..", ".WWW.", "WWWWW", "..W..", "..W..", "..W..", "....."],
}


def icon_tile(fill, light, dark, icon, ink=WHITE):
    im, d = disc(fill, light, dark)
    rows = ICONS[icon]
    w = len(rows[0])
    big = Image.new("RGBA", (w, 7), CLEAR)
    bitmap(ImageDraw.Draw(big), rows, 0, 0, {"W": ink})
    big = big.resize((w * 2, 14), Image.Resampling.NEAREST)
    shadow = Image.new("RGBA", big.size, INK)
    shadow.putalpha(big.getchannel("A"))
    x, y = 12 - w, 4
    im.alpha_composite(shadow, (x + 1, y + 1))
    im.alpha_composite(big, (x, y))
    return im


def star_pedestal():
    # empty marble pedestal with a periwinkle star outline (no gold: the star itself is drawn live)
    im = Image.new("RGBA", (24, 24), CLEAR)
    d = ImageDraw.Draw(im)
    d.rectangle([3, 15, 20, 22], fill=INK)
    d.rectangle([4, 16, 19, 21], fill=(214, 214, 236, 255))
    d.rectangle([4, 19, 19, 21], fill=(170, 170, 210, 255))
    d.rectangle([6, 12, 17, 15], fill=INK)
    d.rectangle([7, 13, 16, 15], fill=WHITE)
    for x in (6, 10, 14):
        d.line([(x, 17), (x, 20)], fill=(150, 150, 200, 255))
    rows = ["....P....", "...P.P...", "PPPP.PPPP", ".P.....P.", "..P...P..", ".P..P..P.", "PP.P.P.PP"]
    bitmap(d, rows, 7, 3, {"P": PERI})
    return im


def plain_tile(fill, light, dark):
    # Mario Party DS blue / red space: colour only, no +/- glyph, a small glossy highlight.
    im, d = disc(fill, light, dark)
    d.ellipse([7, 5, 12, 8], fill=light)
    return im


TILE_SIZE = 48  # drawn on a 24 px grid, scaled x2 nearest so the pixels stay chunky


def spaces():
    out = os.path.join(UI, "spaces")
    os.makedirs(out, exist_ok=True)
    tiles = {
        "blue": plain_tile((40, 60, 242, 255), (120, 150, 255, 255), NAVY2),
        "red": plain_tile((222, 48, 64, 255), (255, 130, 140, 255), (130, 20, 40, 255)),
        "event": icon_tile((44, 170, 90, 255), (130, 230, 160, 255), (20, 100, 50, 255), "q"),
        "item": icon_tile(PERI, (200, 200, 255, 255), PERI_D, "box"),
        "friend": icon_tile((236, 110, 180, 255), (255, 180, 220, 255), (150, 50, 110, 255), "heart"),
        "duel": icon_tile((60, 50, 90, 255), (120, 110, 170, 255), INK, "duel", ink=(255, 120, 120, 255)),
        "start": icon_tile(WHITE, (255, 255, 255, 255), (180, 180, 220, 255), "arrow", ink=NAVY2),
        "star": star_pedestal(),
    }
    for k, im in tiles.items():
        im = im.resize((TILE_SIZE, TILE_SIZE), Image.Resampling.NEAREST)
        im.save(os.path.join(out, k + ".png"))
    return tiles


def dice():
    strip = Image.new("RGBA", (320, 32), CLEAR)
    for n in range(1, 11):
        im = Image.new("RGBA", (32, 32), CLEAR)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([1, 2, 30, 31], 5, fill=INK)
        d.rounded_rectangle([1, 1, 30, 29], 5, fill=INK)
        d.rounded_rectangle([2, 2, 29, 28], 4, fill=PERI_D)        # block side
        d.rounded_rectangle([2, 2, 29, 25], 4, fill=PERI)          # block top bevel
        d.rounded_rectangle([4, 4, 27, 23], 3, fill=WHITE)         # number face
        d.line([(5, 4), (26, 4)], fill=(255, 255, 255, 255))
        d.point([(3, 3), (28, 3)], fill=(200, 200, 255, 255))
        s = str(n)
        w = len(s) * 8 + (len(s) - 1) * 2
        x = 16 - w // 2
        for ch in s:
            glyph(d, ch, x + 1, 7 + 1, 2, PERI)
            x += glyph(d, ch, x, 7, 2, NAVY2) + 2
        strip.alpha_composite(im, ((n - 1) * 32, 0))
    strip.save(os.path.join(UI, "dice.png"))


def coin():
    im = Image.new("RGBA", (12, 12), CLEAR)
    d = ImageDraw.Draw(im)
    d.ellipse([0, 0, 11, 11], fill=INK)
    d.ellipse([1, 1, 10, 10], fill=GOLD_D)
    d.ellipse([1, 1, 9, 9], fill=GOLD)
    d.rectangle([5, 3, 6, 8], fill=GOLD_D)
    d.point([(3, 3), (3, 4), (4, 2)], fill=GOLD_L)
    im.save(os.path.join(UI, "coin.png"))


def star():
    rows = [
        ".......##.......",
        "......#GG#......",
        "......#GG#......",
        ".....#GLGG#.....",
        "######GLGG######",
        "#GGGGGGGGGGGGGG#",
        ".#GGGGG#G#GGGG#.",
        "..#GGGG#G#GGG#..",
        "...#GGGGGGGG#...",
        "...#GGGGGGGG#...",
        "..#GGGGDDGGGG#..",
        "..#GGGD##DGGG#..",
        ".#GGGD#..#DGGG#.",
        ".#GGD#....#DGG#.",
        "#GD##......##DG#",
        "###..........###",
    ]
    im = Image.new("RGBA", (16, 16), CLEAR)
    bitmap(ImageDraw.Draw(im), rows, 0, 0, {"#": INK, "G": GOLD, "L": GOLD_L, "D": GOLD_D})
    im.save(os.path.join(UI, "star.png"))


def frame():
    # 48x48 9-slice: 16x16 corners, 16 px edges, 16x16 centre
    im = Image.new("RGBA", (48, 48), CLEAR)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, 47, 47], 6, fill=INK)
    d.rounded_rectangle([1, 1, 46, 46], 5, fill=PERI)
    d.rounded_rectangle([3, 3, 44, 44], 4, fill=PERI_D)
    d.rounded_rectangle([4, 4, 43, 43], 3, fill=INK)
    d.rectangle([5, 5, 42, 42], fill=NAVY)
    d.line([(6, 2), (41, 2)], fill=(200, 200, 255, 255))
    for x, y in ((3, 3), (44, 3), (3, 44), (44, 44)):
        d.point((x, y), fill=WHITE)
    im.save(os.path.join(UI, "frame.png"))


def logo():
    text = "HERMES PARTY"
    s = 4
    widths = [(4 if ch == " " else len(FONT[ch][0])) for ch in text]
    w = (sum(widths) + len(text) - 1) * s + 4 * s
    h = 7 * s + 4 * s
    im = Image.new("RGBA", (w, h), CLEAR)
    layers = [((2 * s, 2 * s), INK), ((s, s), PERI), ((0, 0), WHITE)]
    for (ox, oy), col in layers:
        d = ImageDraw.Draw(im)
        x = s
        for ch, cw in zip(text, widths):
            if ch != " ":
                # outline ring for the white layer
                if col == WHITE:
                    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        glyph(d, ch, x + ox + dx * 2 + s, oy + s + dy * 2, s, INK)
                glyph(d, ch, x + ox + s, oy + s, s, col)
            x += (cw + 1) * s
    im.save(os.path.join(UI, "logo.png"))
    print("logo", im.size)


if __name__ == "__main__":
    os.makedirs(UI, exist_ok=True)
    spaces(); dice(); coin(); star(); frame(); logo()
    print("ui ok")

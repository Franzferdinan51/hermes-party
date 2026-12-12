#!/usr/bin/env python3
"""Rebuild the Olympus continent and two space icons (Pillow, NumPy, Node).

    python3 tools/art/make_board_4x.py

The clean, unpainted illustration is stored losslessly in an ancillary olYM
chunk *after* the PNG pixels. Keep it when optimizing the file! This lets the
roads be re-baked offline without a second asset or a paid generation step.
To replace the illustration, pass --source path/to/1536x1024.png. Original:
OpenGateway gpt-image-2.6 edit of src/board-hd.png, daytime Olympus with a
lightning temple, cloud garden, Athena fountain, agora and south terrace.
"""
import argparse
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageDraw, ImageFilter, PngImagePlugin

from build_board import load_spaces
from build_ui import bitmap, disc, INK, WHITE, TILE_SIZE


ROOT = Path(__file__).resolve().parents[2]
BOARD = ROOT / 'assets/board/olympus-large.png'
TILES = ROOT / 'assets/ui/spaces'
SIZE = (2560, 1440)
GRID = 2  # pixel size of the masonry, matching the space art
SOURCE = b'olYM'


def illustration(source):
    if source:
        raw = Image.open(source).convert('RGB')
        if raw.size != (1536, 1024):
            raise ValueError('Expected a 1536x1024 illustration')
        buf = BytesIO()
        raw.save(buf, 'WEBP', lossless=True, method=6)
        return buf.getvalue()
    with Image.open(BOARD) as board:
        if not isinstance(board, PngImagePlugin.PngImageFile):
            raise ValueError('Expected an Olympus PNG')
        board.load()
        for kind, data, *_ in board.private_chunks:
            if kind == SOURCE:
                return data
    raise ValueError('Missing olYM layer: restore the original PNG or use --source')


def landscape(data):
    # Pin the plinth to (1280,740), the cascade under the bridge, and the
    # landing at L0. Stretch the empty corridors, not the temple/market.
    xs = [(0, 0), (126, 176), (263, 464), (522, 839), (555, 931)]
    xs += [(768, 1280)] + [(1536-x, 2560-u) for x, u in reversed(xs)]
    ys = [(0, 0), (125, 160), (520, 729), (556, 766), (612, 890),
          (772, 1240), (830, 1340), (1024, 1590)]
    mesh = []
    for (l, x0), (r, x1) in zip(xs, xs[1:]):
        for (t, y0), (b, y1) in zip(ys, ys[1:]):
            mesh.append(((x0, y0, x1, y1), (l, t, l, b, r, b, r, t)))
    raw = Image.open(BytesIO(data)).convert('RGB')
    art = raw.transform(SIZE, Image.Transform.MESH, mesh, Image.Resampling.BICUBIC)
    return art.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=3))


def routes():
    """Pair the equal-arc design with the live board, including its wider corners."""
    angle = np.linspace(np.pi/2, 5*np.pi/2, 7201)
    ellipse = np.column_stack((1280 + 1040*np.cos(angle), 740 + 540*np.sin(angle)))
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(ellipse, axis=0), axis=1))]
    arc = np.linspace(0, length[-1], 40, endpoint=False)
    ring = np.column_stack([np.interp(arc, length, axis) for axis in ellipse.T])
    west = np.linspace(ring[3], ring[17], 8)
    east = np.linspace(ring[23], ring[37], 8)
    center = np.linspace(west[3], east[4], 6)
    ids = [[f'L{i}' for i in range(40)],
           ['L3', *[f'W{i}' for i in range(1, 7)], 'L17'],
           ['L23', *[f'E{i}' for i in range(1, 7)], 'L37'],
           ['W3', 'C1', 'C2', 'C3', 'C4', 'E4']]
    spaces = load_spaces()
    live = {p['id']: (p['x'], p['y']) for p in spaces}
    edges = {(p['id'], to) for p in spaces for to in p['next']}
    expected = {('L39', 'L0')} | {(a, b) for path in ids for a, b in zip(path, path[1:])}
    if len(live) != 56 or edges != expected or live['L0'] != (1280, 1280):
        raise ValueError('Olympus routes have changed; review the paving and art anchors')
    for path, design in zip(ids, (ring, west, east, center)):
        yield design, np.array([live[k] for k in path], dtype=float)


def curve(points, loop):
    """Sample a closed Catmull-Rom rim; keep the three interior links straight."""
    if not loop:
        return points
    a, b, c, d = [np.roll(points, shift, axis=0) for shift in (1, 0, -1, -2)]
    t = np.arange(8)[:, None, None] / 8
    samples = b + 0.5*t*((c-a) + t*((2*a-5*b+4*c-d) + t*(3*(b-c)+d-a)))
    return np.vstack((samples.transpose(1, 0, 2).reshape(-1, 2), b[0]))


def road_field(paths):
    # Distance to the rim and local flagstone coordinates, in world pixels.
    # Work in small bounding boxes so no full-resolution distance tensor is needed.
    w, h = SIZE
    y, x = np.mgrid[1:h:GRID, 1:w:GRID]
    edge = np.full(x.shape, 1e4, dtype=float)
    along = np.zeros_like(edge)
    across = np.zeros_like(edge)
    ring = np.zeros_like(edge, dtype=bool)
    for index, (design, live) in enumerate(paths):
        a, b = (curve(p, index == 0) for p in (design, live))
        spine = (a+b)/2
        # The inner shoulder follows the mathematical ellipse; the outside
        # promenade widens only where the playable corners depart from it.
        radius = 40 + np.linalg.norm(b-a, axis=1)/2
        steps = (len(spine)-1) / (len(design) if not index else len(design)-1)
        for i, (p, q) in enumerate(zip(spine, spine[1:])):
            pad = max(radius[i:i+2]) + 24
            left, top = np.floor((np.minimum(p, q)-pad)/GRID).astype(int)
            right, bottom = np.ceil((np.maximum(p, q)+pad)/GRID).astype(int)
            box = np.s_[max(0, top):bottom, max(0, left):right]
            dx, dy = x[box]-p[0], y[box]-p[1]
            vx, vy = q-p
            length = np.hypot(vx, vy)
            t = np.clip((dx*vx + dy*vy)/length**2, 0, 1)
            half = radius[i] + t*(radius[i+1]-radius[i])
            distance = np.hypot(dx-t*vx, dy-t*vy) - half
            closer = distance < edge[box]
            edge[box][closer] = distance[closer]
            along[box][closer] = ((i+t[closer])/steps) * (4 if index == 0 else 5)
            across[box][closer] = ((dx*vy-dy*vx)/length/half)[closer]
            ring[box][closer] = index == 0
    return edge, along, across, ring


def meander(rgb, edge, u, v, ring):
    # Greek key in the four broad bays, set into the inner marble course.
    motif = np.array([[bit == 'X' for bit in row] for row in (
        'XXXXXXXX', '........', '..XXXXX.', '..X...X.',
        '..X.X.X.', '....X.X.', 'XXXXX.X.', '........',
    )])
    corner = np.minimum(u % 40, 40 - u % 40)
    band = ring & (v < 0) & (corner > 16) & (corner < 34) & (edge < -7) & (edge > -31)
    i = np.int32((-edge[band]-7)/3)
    j = np.int32((corner[band] % 1)*8)
    rgb[band] = np.where(motif[i, j, None], (210, 188, 155), (244, 234, 217))


def paving(paths):
    edge, u, v, ring = road_field(paths)
    # A staggered pair of marble courses, inset joints, and a narrow sunlit
    # bevel. The seed affects stone tint only, never the game or its RNG.
    y, x = np.indices(edge.shape)
    rng = np.random.default_rng(173)
    phase = u + 0.5*(v > 0) + 0.25
    tint = rng.integers(-7, 6, (2, int(phase.max())+1))[np.int32(v > 0), np.int32(phase)]
    tint += np.int32(3*np.sin(x/41 + y/34) + 2*np.cos(x/7 - y/11))
    stone = np.array([241, 233, 215]) + tint[:, :, None]
    rgba = np.zeros((*edge.shape, 4), dtype=np.uint8)
    rgb = rgba[:, :, :3]
    rgba[:, :, 3] = 255 * (edge < 10)
    for limit, color in [(10, '#282855'), (7, '#6464bd'), (4, '#a5a8ff'),
                         (1, '#fffbed'), (-2, '#ae926f'), (-4, '#ffe1a8')]:
        rgb[edge < limit] = ImageColor.getrgb(color)
    face = edge < -6
    rgb[face] = stone[face]
    seam = phase % 1
    rgb[face & ((seam < .065) | (np.abs(v) < .027))] = (196, 178, 162)
    rgb[face & (((seam >= .065) & (seam < .13)) | ((v >= .027) & (v < .08)))] = (255, 252, 236)
    meander(rgb, edge, u, v, ring)
    # Small inlaid lozenges at the midpoints, never a baked-in space disc.
    diamond = np.abs(edge+2) + np.abs((u+1) % 2 - 1)*26
    rgb[diamond < 6] = (76, 73, 141)
    rgb[diamond < 3.5] = (164, 177, 255)
    # A raised, unlabelled south forecourt. The client adds seat pads and START.
    layer = Image.fromarray(rgba)
    plaza(layer)
    paved = layer.resize(SIZE, Image.Resampling.NEAREST)
    # Check the finished marble surface, including the forecourt and inlays.
    # The tile's entire 56px disc should be clear of any outline or dark trim.
    pixels = np.asarray(paved)
    y, x = np.ogrid[-28:29, -28:29]
    disc_mask = x*x + y*y <= 28**2
    for pair in paths:
        for group in pair:
            for cx, cy in np.rint(group).astype(int):
                tile = pixels[cy-28:cy+29, cx-28:cx+29][disc_mask]
                if (tile[:, 3] != 255).any() or (tile[:, 0] < 185).any():
                    raise ValueError(f'Space off marble: {cx},{cy}')
    return paved


def plaza(layer):
    d = ImageDraw.Draw(layer)
    cx, cy = 1280//GRID, 1280//GRID
    for r, color in [(76, '#282855'), (74, '#8181cf'), (72, '#fff7e2'),
                     (70, '#a68059'), (69, '#ffe4ac'), (67, '#555488'),
                     (63, '#eee1c8'), (61, '#c7a77b'), (60, '#f9efd8')]:
        h = round(r*.62)
        d.ellipse((cx-r, cy-h, cx+r-1, cy+h-1), color)
    for a in np.linspace(0, 2*np.pi, 32, endpoint=False):
        def pt(r, da=0):
            return (cx + r*np.cos(a+da), cy + .62*r*np.sin(a+da))
        d.polygon([pt(65, -.055), pt(67), pt(65, .055), pt(63)], '#efe0ad')
        d.polygon([pt(55), pt(22, .098), pt(8)], '#e1d1ba')
        d.polygon([pt(55), pt(22, -.098), pt(8)], '#fffef0')
    # Open the side gates so the adjacent blue spaces aren't on a vertical rim.
    for side in (-1, 1):
        x = cx + side*66
        d.rounded_rectangle((x-13, cy-18, x+13, cy+16), radius=4, fill='#f1e8d5')


def compose(data, paths):
    art = landscape(data)
    layer = paving(paths)
    mask = layer.getchannel('A')
    shade = mask.filter(ImageFilter.GaussianBlur(8)).point(lambda n: n*.39)
    art.paste('#171436', (-6, 16, SIZE[0]-6, SIZE[1]+16), shade)
    for dy, color in [(10, '#2c2652'), (7, '#625b92'), (4, '#9d94ba')]:
        art.paste(color, (0, dy, SIZE[0], SIZE[1]+dy), mask)
    art.paste(layer, mask=mask)
    return art


def icons():
    # Use the original tile silhouettes, highlight and one-pixel shadow.
    glyphs = {
        'shop': (('#008a9c', '#73f6ee', '#074e75'), [
            '..WWWWWWWWWW..', '..WWRRWWRRWW..', '.WWWRRWWRRWWW.',
            '.WWRRRWWRRRWW.', 'WWWRRRWWRRRWWW', '.WW.RRWWRR.WW.',
            '.W..........W.', '.W..........W.', '.W.....WWWW.W.',
            '.WWWWWWWWWWWW.', '.WWWWWWWWWWWW.',
        ]),
        'trap': (('#7837b1', '#d789ff', '#40196d'), [
            '.....WWWWW..', '.....WWWW...', '....WWWW....', '...WWWW.....',
            '..WWWW......', '.WWWWWWWWWW.', '.WWWWWWWWW..', '.....WWWW...',
            '....WWWW....', '....WWW.....', '...WWW......', '...WW.......',
            '..WW........', '..W.........',
        ]),
    }
    for name, (colors, rows) in glyphs.items():
        tile, draw = disc(*(ImageColor.getcolor(c, 'RGBA') for c in colors))
        x, y = 12-len(rows[0])//2, 11-len(rows)//2
        bitmap(draw, rows, x+1, y+1, {'W': INK, 'R': INK})
        bitmap(draw, rows, x, y, {'W': WHITE, 'R': (255, 103, 84, 255)})
        yield name, tile.resize((TILE_SIZE, TILE_SIZE), Image.Resampling.NEAREST)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, help='Replace embedded unpainted illustration')
    data = illustration(parser.parse_args().source)
    art = compose(data, list(routes()))
    meta = PngImagePlugin.PngInfo()
    meta.add(SOURCE, data, after_idat=True)
    out = BytesIO()
    art.save(out, 'PNG', optimize=True, pnginfo=meta)
    if out.tell() >= 8_000_000:
        raise ValueError(f'Board is too large: {out.tell()} bytes')
    BOARD.write_bytes(out.getvalue())
    print(BOARD.name, art.size, out.tell(), 'bytes; 56 spaces on marble')
    for name, tile in icons():
        tile.save(TILES / (name+'.png'), optimize=True)
        print(name, tile.size, tile.mode)


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""
Build the lightweight, 100% copyright-clean Hermes Party web/jam bundle into ./dist
and generate storefront cover/icon art for iuiu (11i.xyz) & itch.io.

Steps:
  1. Copy src/ into dist/src/ (rewriting bg/board PNG paths to WebP).
  2. Build dist/index.html injecting public iuiu config + PWA manifest link.
  3. Convert assets/bg/**/*.png and assets/board/olympus-large.png -> WebP.
  4. Copy assets/ui/** and assets/sprites/roster.source.json.
  5. Pack all 436 sprite frames into 4 lossless WebP sprite atlases + atlas.json.
  6. Generate 100% original copyright-free MP3 BGM/jingles + WAV SFX via build_jam_audio.py.
  7. Generate storefront cover (1280x720) and icon (512x512) into tools/iuiu/store/.
"""
import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "dist"
STORE = ROOT / "tools" / "iuiu" / "store"
PLAY_URL = "https://11i.xyz/rlaope/hermes-party"


def copy_and_rewrite_src():
    src_in = ROOT / "src"
    src_out = DIST / "src"
    pat = re.compile(r"(assets/(?:bg(?:/mg)?/[^'\"`]+|board/olympus-large))\.png")
    count = 0
    for p in src_in.rglob("*"):
        if p.is_dir():
            continue
        rel = p.relative_to(src_in)
        if rel.name.startswith(".") or rel.name == "README.md" or rel.name == "preview.mjs":
            continue
        dst = src_out / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if p.suffix in (".mjs", ".js"):
            txt = p.read_text(encoding="utf-8")
            txt = pat.sub(r"\1.webp", txt)
            dst.write_text(txt, encoding="utf-8")
        else:
            shutil.copy2(p, dst)
        count += 1
    print(f"[src] Copied {count} files to dist/src/")


def build_index_html():
    cfg_path = ROOT / "iuiu.config.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    embed_cfg = {
        "projectId": cfg["projectId"],
        "publishableKey": cfg["publishableKey"],
        "endpoint": cfg.get("endpoint", "https://11i.xyz").rstrip("/"),
        "playUrl": PLAY_URL,
    }
    manifest_href = f'{embed_cfg["endpoint"]}/api/pwa/{embed_cfg["projectId"]}/manifest.webmanifest'
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="theme-color" content="#191930">
<link rel="manifest" href="{manifest_href}">
<title>Hermes Party</title>
<style>
  html, body {{ margin: 0; height: 100%; background: #0D0D24; overflow: hidden; }}
  body {{ display: flex; align-items: center; justify-content: center; }}
  canvas {{ display: block; image-rendering: pixelated; image-rendering: crisp-edges; background: #0D0D24; touch-action: none; }}
</style>
<script>window.__IUIU_EMBED_CONFIG__ = {json.dumps(embed_cfg)};</script>
</head>
<body>
<canvas id="game" width="640" height="360"></canvas>
<script type="module" src="src/main.mjs"></script>
</body>
</html>
"""
    (DIST / "index.html").write_text(html, encoding="utf-8")
    print("[html] Wrote dist/index.html with embedded public iuiu config")


def convert_backgrounds_and_board():
    converted = 0
    total_before = 0
    total_after = 0

    def to_webp(src: Path, dst: Path, quality: int = 86):
        nonlocal converted, total_before, total_after
        dst.parent.mkdir(parents=True, exist_ok=True)
        total_before += src.stat().st_size
        with Image.open(src) as im:
            im.save(dst, format="WEBP", quality=quality, method=5)
        total_after += dst.stat().st_size
        converted += 1

    # Board art
    to_webp(ROOT / "assets/board/olympus-large.png", DIST / "assets/board/olympus-large.webp", quality=86)
    # Backgrounds
    for png in sorted((ROOT / "assets/bg").rglob("*.png")):
        rel = png.relative_to(ROOT / "assets")
        dst = (DIST / "assets" / rel).with_suffix(".webp")
        to_webp(png, dst, quality=85)

    print(
        f"[webp] Converted {converted} bg/board images: "
        f"{total_before/1e6:.2f} MB -> {total_after/1e6:.2f} MB"
    )


def copy_ui_and_roster():
    (DIST / "assets/sprites").mkdir(parents=True, exist_ok=True)
    shutil.copy2(
        ROOT / "assets/sprites/roster.source.json",
        DIST / "assets/sprites/roster.source.json",
    )
    print("[ui] Copied roster.source.json (UI icons packed into atlas)")


def pack_sprite_atlases():
    sprites_root = ROOT / "assets/sprites"
    frame_paths = sorted(
        list(sprites_root.glob("*/frame_*.png")) + list(sprites_root.glob("nous-girl/mc_*.png"))
    )
    # Pack 436 sprites into 2 compact sheets (~218 sprites each -> 16 cols x 14 rows of 112x112 = 1792x1568)
    num_sheets = 2
    per_sheet = math.ceil(len(frame_paths) / num_sheets)
    sheets = []
    frames_meta = {}
    total_in = 0
    total_out = 0

    for si in range(num_sheets):
        batch = frame_paths[si * per_sheet : (si + 1) * per_sheet]
        if not batch:
            continue
        cols = 16
        rows = math.ceil(len(batch) / cols)
        cell = 112
        canvas = Image.new("RGBA", (cols * cell, rows * cell), (0, 0, 0, 0))
        for idx, fp in enumerate(batch):
            total_in += fp.stat().st_size
            cx = (idx % cols) * cell
            cy = (idx // cols) * cell
            with Image.open(fp) as im:
                im_rgba = im.convert("RGBA")
                w, h = im_rgba.size
                if w > cell or h > cell:
                    im_rgba = im_rgba.resize((cell, cell), Image.Resampling.NEAREST)
                    w, h = cell, cell
                canvas.paste(im_rgba, (cx, cy))
            rel_key = f"assets/sprites/{fp.relative_to(sprites_root).as_posix()}"
            frames_meta[rel_key] = [si, cx, cy, w, h]

        sheet_rel = f"assets/sprites/atlas_{si}.webp"
        sheet_dst = DIST / sheet_rel
        canvas.save(sheet_dst, format="WEBP", lossless=True, method=6)
        total_out += sheet_dst.stat().st_size
        sheets.append(sheet_rel)

    # Also pack all assets/ui/**/*.png into one lossless WebP sheet to stay well below the 150-file cap
    ui_root = ROOT / "assets/ui"
    ui_paths = sorted(ui_root.rglob("*.png"))
    ui_si = len(sheets)
    ui_canvas = Image.new("RGBA", (512, 256), (0, 0, 0, 0))
    ux, uy, row_h = 0, 0, 0
    for fp in ui_paths:
        total_in += fp.stat().st_size
        with Image.open(fp) as im:
            im_rgba = im.convert("RGBA")
            w, h = im_rgba.size
            if ux + w > 512:
                ux = 0
                uy += row_h + 2
                row_h = 0
            ui_canvas.paste(im_rgba, (ux, uy))
            rel_key = f"assets/ui/{fp.relative_to(ui_root).as_posix()}"
            frames_meta[rel_key] = [ui_si, ux, uy, w, h]
            ux += w + 2
            row_h = max(row_h, h)
    ui_sheet_rel = "assets/sprites/atlas_ui.webp"
    ui_canvas.save(DIST / ui_sheet_rel, format="WEBP", lossless=True, method=6)
    total_out += (DIST / ui_sheet_rel).stat().st_size
    sheets.append(ui_sheet_rel)

    atlas_json = {"sheets": sheets, "frames": frames_meta}
    (DIST / "assets/sprites/atlas.json").write_text(
        json.dumps(atlas_json, separators=(",", ":")), encoding="utf-8"
    )
    print(
        f"[atlas] Packed {len(frame_paths)} sprites + {len(ui_paths)} UI icons into {len(sheets)} lossless WebP sheets: "
        f"{total_in/1e6:.2f} MB -> {total_out/1e6:.2f} MB"
    )


def build_audio():
    cmd = [sys.executable, str(ROOT / "tools/iuiu/build_jam_audio.py"), str(DIST / "assets")]
    subprocess.run(cmd, check=True)


def build_storefront_assets():
    STORE.mkdir(parents=True, exist_ok=True)

    # 1. Cover (1280x720): upscaled HD-2D Olympus title + deep flank shadows (hiding static baked host) + crest + cast
    with Image.open(ROOT / "assets/bg/title.png") as bg:
        cover = bg.convert("RGBA").resize((1280, 720), Image.Resampling.LANCZOS)
    # Deep flank vignettes (matching title.mjs lines 343-348) to completely hide the baked-in lower-left host
    flanks = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    fd = ImageDraw.Draw(flanks)
    for fx in (280, 1000):
        fd.ellipse([fx - 260, 420, fx + 260, 820], fill=(13, 13, 36, 250))
    flanks = flanks.filter(ImageFilter.GaussianBlur(48))
    cover = Image.alpha_composite(cover, flanks)
    # Extra solid radial cover directly over lower-left baked host area before blur
    mask_l = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    ImageDraw.Draw(mask_l).ellipse([160, 460, 420, 760], fill=(13, 13, 36, 255))
    mask_l = mask_l.filter(ImageFilter.GaussianBlur(24))
    cover = Image.alpha_composite(cover, mask_l)

    grad = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    for y in range(420, 720):
        a = int(210 * ((y - 420) / 300.0))
        gd.line([(0, y), (1280, y)], fill=(13, 13, 36, a))
    glow = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse([240, 26, 1040, 310], fill=(133, 133, 249, 145))
    glow = glow.filter(ImageFilter.GaussianBlur(42))
    cover = Image.alpha_composite(cover, glow)
    cover = Image.alpha_composite(cover, grad)

    # Double-bordered Olympus crest banner behind logo
    crest = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
    cd = ImageDraw.Draw(crest)
    cx, cy = 640, 148
    poly = [
        (cx - 420, cy), (cx - 358, cy - 60), (cx - 96, cy - 70), (cx, cy - 96),
        (cx + 96, cy - 70), (cx + 358, cy - 60), (cx + 420, cy),
        (cx + 358, cy + 60), (cx + 96, cy + 70), (cx, cy + 96),
        (cx - 96, cy + 70), (cx - 358, cy + 60),
    ]
    cd.polygon(poly, fill=(23, 23, 64, 244), outline=(92, 92, 200, 255), width=8)
    cd.polygon(poly, outline=(242, 238, 228, 255), width=3)
    cover = Image.alpha_composite(cover, crest)

    with Image.open(ROOT / "assets/ui/logo.png") as logo_im:
        logo = logo_im.convert("RGBA")
        lw, lh = logo.size
        logo_big = logo.resize((lw * 2, lh * 2), Image.Resampling.NEAREST)
        cover.alpha_composite(logo_big, (cx - lw, cy - lh))

    # Composite 5 crisp pixel-art cast sprites with grounding shadows & seat glow
    cast = [
        ("teknium1/frame_003.png", 175, 650, 2.25, False, (133, 133, 249)),
        ("kshitijk4poor/frame_006.png", 365, 618, 1.95, False, (242, 109, 109)),
        ("BearHuddleston/frame_006.png", 915, 618, 1.95, True, (109, 242, 164)),
        ("helix4u/frame_003.png", 1105, 650, 2.25, True, (242, 141, 200)),
        ("nous-girl/mc_001.png", 640, 588, 2.45, False, (245, 200, 66)),
    ]
    for rel, px, py, scale, flip, col in cast:
        sh = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.ellipse([px - 75, py - 32, px + 75, py + 12], fill=(col[0], col[1], col[2], 125))
        sd.ellipse([px - 58, py - 24, px + 58, py + 4], fill=(10, 10, 28, 200))
        sh = sh.filter(ImageFilter.GaussianBlur(10))
        cover = Image.alpha_composite(cover, sh)
        with Image.open(ROOT / "assets/sprites" / rel) as sp:
            s = sp.convert("RGBA")
            if flip:
                s = s.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            nw, nh = int(s.width * scale), int(s.height * scale)
            s = s.resize((nw, nh), Image.Resampling.NEAREST)
            cover.alpha_composite(s, (px - nw // 2, py - nh + 12))

    # Add golden star & dice icons flanking the crest
    with Image.open(ROOT / "assets/ui/star.png") as star_im:
        st = star_im.convert("RGBA").resize((68, 68), Image.Resampling.NEAREST)
        cover.alpha_composite(st, (132, 114))
        cover.alpha_composite(st, (1080, 114))

    cover.convert("RGB").save(STORE / "cover.png", optimize=True)

    # 2. Icon (512x512): Olympus emblem with Nous Girl + Star + Dice
    icon = Image.new("RGBA", (512, 512), (13, 13, 36, 255))
    idraw = ImageDraw.Draw(icon)
    for y in range(512):
        t = y / 511.0
        r = int(32 * (1 - t) + 13 * t)
        g = int(36 * (1 - t) + 13 * t)
        b = int(102 * (1 - t) + 36 * t)
        idraw.line([(0, y), (512, y)], fill=(r, g, b, 255))
    iglow = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    ImageDraw.Draw(iglow).ellipse([66, 66, 446, 446], fill=(133, 133, 249, 155))
    iglow = iglow.filter(ImageFilter.GaussianBlur(36))
    icon = Image.alpha_composite(icon, iglow)
    idraw = ImageDraw.Draw(icon)
    idraw.rounded_rectangle([14, 14, 498, 498], radius=76, outline=(133, 133, 249, 255), width=10)
    idraw.rounded_rectangle([28, 28, 484, 484], radius=64, outline=(245, 200, 66, 220), width=4)

    with Image.open(ROOT / "assets/sprites/nous-girl/mc_001.png") as mc:
        m = mc.convert("RGBA").resize((360, 360), Image.Resampling.NEAREST)
        icon.alpha_composite(m, (76, 126))
    with Image.open(ROOT / "assets/ui/star.png") as star_im:
        st = star_im.convert("RGBA").resize((112, 112), Image.Resampling.NEAREST)
        icon.alpha_composite(st, (356, 48))
    with Image.open(ROOT / "assets/ui/dice.png") as dice_im:
        # Face "10" is the last 32x32 slice (x=288..320)
        d10 = dice_im.convert("RGBA").crop((288, 0, 320, 32)).resize((104, 104), Image.Resampling.NEAREST)
        icon.alpha_composite(d10, (52, 54))

    icon.convert("RGB").save(STORE / "icon.png", optimize=True)
    build_localized_screenshots()
    print(f"[store] Generated {STORE / 'cover.png'}, icon.png, and 4 localized storefront screenshots")


def _load_font(size: int, zh: bool = False):
    candidates = (
        ["/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/STHeiti Medium.ttc"]
        if zh
        else ["/System/Library/Fonts/HelveticaNeue.ttc", "/System/Library/Fonts/SFCompact.ttf"]
    )
    for fp in candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size, index=1 if fp.endswith(".ttc") else 0)
            except Exception:
                try:
                    return ImageFont.truetype(fp, size)
                except Exception:
                    pass
    return ImageFont.load_default()


def build_localized_screenshots():
    STORE.mkdir(parents=True, exist_ok=True)
    cover = Image.open(STORE / "cover.png").convert("RGBA")
    board_shot = Image.open(ROOT / "docs/images/04-roll-dice.jpg").convert("RGBA")
    mg_shot = Image.open(ROOT / "docs/images/06-how-to-play.jpg").convert("RGBA")
    logo = Image.open(ROOT / "assets/ui/logo.png").convert("RGBA")

    def draw_centered(draw, text, cx, y, font, fill=(250, 250, 255, 255), shadow=(13, 13, 36, 240)):
        bbox = draw.textbbox((0, 0), text, font=font)
        tw = bbox[2] - bbox[0]
        x = cx - tw // 2
        draw.text((x + 2, y + 2), text, font=font, fill=shadow)
        draw.text((x, y), text, font=font, fill=fill)

    for lang, sub_l, title_p, sub_p1, sub_p2 in [
        (
            "en",
            "4P OLYMPUS BOARD GAME · 22 MINIGAMES · 1-LINK MULTIPLAYER",
            "HERMES PARTY",
            "4-Player Olympus Board & 22 Minigames",
            "1-Link Instant Multiplayer · No Login",
        ),
        (
            "zh",
            "4人奥林匹斯派对桌游 · 22款小游戏 · 一键链接联机",
            "赫尔墨斯派对",
            "4人奥林匹斯大富翁 · 22款派对小游戏",
            "一键链接秒进联机 · 无需登录即玩",
        ),
    ]:
        zh = lang == "zh"
        # Landscape 1280x720
        land = cover.copy()
        bar = Image.new("RGBA", (1280, 720), (0, 0, 0, 0))
        bd = ImageDraw.Draw(bar)
        bd.rounded_rectangle([140, 648, 1140, 706], radius=24, fill=(18, 20, 52, 232), outline=(245, 200, 66, 255), width=3)
        draw_centered(bd, sub_l, 640, 662 if not zh else 661, _load_font(26 if not zh else 28, zh=zh), fill=(255, 234, 148, 255))
        land = Image.alpha_composite(land, bar)
        land.convert("RGB").save(STORE / f"{lang}_landscape.png", optimize=True)

        # Portrait 720x1280
        port = Image.new("RGBA", (720, 1280), (13, 13, 36, 255))
        pd = ImageDraw.Draw(port)
        for y in range(1280):
            t = y / 1279.0
            pd.line([(0, y), (720, y)], fill=(int(28 * (1 - t) + 13 * t), int(30 * (1 - t) + 13 * t), int(84 * (1 - t) + 36 * t), 255))
        # Top hero slice from cover (cleanly framing center trio with no clipped edge characters)
        hero = cover.crop((275, 0, 1005, 675)).resize((720, 560), Image.Resampling.LANCZOS)
        port.alpha_composite(hero, (0, 0))
        # Fade seam between hero and lower showcase
        seam = Image.new("RGBA", (720, 140), (0, 0, 0, 0))
        sd = ImageDraw.Draw(seam)
        for y in range(140):
            sd.line([(0, y), (720, y)], fill=(19, 20, 54, int(255 * (y / 139.0))))
        port.alpha_composite(seam, (0, 420))

        pd = ImageDraw.Draw(port)
        draw_centered(
            pd,
            title_p if zh else "35 HEROES · 1 COLOSSEUM",
            360,
            536 if zh else 544,
            _load_font(54 if zh else 40, zh=zh),
            fill=(255, 234, 148, 255),
        )
        draw_centered(pd, sub_p1, 360, 616, _load_font(28 if not zh else 30, zh=zh), fill=(250, 250, 255, 255))
        pd.rounded_rectangle([96, 664, 624, 714], radius=22, fill=(36, 40, 102, 240), outline=(109, 242, 164, 255), width=3)
        draw_centered(pd, sub_p2, 360, 675 if not zh else 674, _load_font(24 if not zh else 26, zh=zh), fill=(109, 242, 164, 255))

        # Framed live gameplay cards (crop out Hermes Desktop left sidebar to show 100% pure canvas)
        for idx, (shot, gy) in enumerate([(board_shot, 742), (mg_shot, 1004)]):
            sw, sh = 612, 236
            crop_box = (int(shot.width * 0.145), int(shot.height * 0.13), int(shot.width * 0.99), int(shot.height * 0.90))
            card_im = shot.crop(crop_box).resize((sw, sh), Image.Resampling.LANCZOS)
            pd.rounded_rectangle([54 - 4, gy - 4, 54 + sw + 4, gy + sh + 4], radius=14, fill=(133, 133, 249, 255))
            port.paste(card_im.convert("RGB"), (54, gy))

        port.convert("RGB").save(STORE / f"{lang}_portrait.png", optimize=True)


def report_bundle():
    files = [p for p in DIST.rglob("*") if p.is_file()]
    total = sum(p.stat().st_size for p in files)
    by_ext = {}
    for p in files:
        by_ext[p.suffix] = by_ext.get(p.suffix, 0) + p.stat().st_size
    print(f"\n=== dist/ Bundle Summary ===")
    print(f"Files: {len(files)}  |  Total size: {total/1e6:.2f} MB")
    for ext, sz in sorted(by_ext.items(), key=lambda kv: -kv[1]):
        print(f"  {ext:8s}: {sz/1e6:6.2f} MB")


def main():
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    copy_and_rewrite_src()
    build_index_html()
    convert_backgrounds_and_board()
    copy_ui_and_roster()
    pack_sprite_atlases()
    build_audio()
    build_storefront_assets()
    report_bundle()


if __name__ == "__main__":
    main()

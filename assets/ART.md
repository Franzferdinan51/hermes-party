# Hermes Party art

Palette: Hermes Agent site tokens — navy `#191930` / `#0D0D24`, periwinkle `#8585F9`, navy `#000091`, white `#FAFAFF`. Gold `#F5C542` only in `ui/coin.png` and `ui/star.png`.
Style: chunky low-res pixel art. Generated art is reduced to a 320x180 base (box downsample + 32–40 colour median-cut, no dither) and upscaled with nearest only (x4 board, x2 backgrounds).

## Files
| File | Size | Source |
|---|---|---|
| `board/olympus.png` | 1280x720 | generated base `board_a` + Pillow walkway from engine coordinates (`tools/art/build_board.py`) |
| `bg/title.png` | 640x360 | generated `title_a` (refs: `assets/ref/vrm-front.png`, `assets/sprites/nous-girl/portrait.png`); top third left empty for the logo |
| `bg/select.png` | 640x360 | generated `select_a`, darkened 25% toward `#191930` |
| `bg/minigame-intro.png` | 640x360 | generated `intro_a` (blank marble tablet between columns) |
| `bg/results.png` | 640x360 | generated `results_a` (3-step podium in the colosseum) |
| `ui/spaces/{blue,red,star,item,friend,duel,event,start}.png` | 24x24 | Pillow, hand-drawn (`build_ui.py`); `star` = empty pedestal, star drawn live |
| `ui/dice.png` | 320x32 | Pillow, 10 faces 1–10, 32x32 each, MPDS-style block |
| `ui/coin.png` | 12x12 | Pillow |
| `ui/star.png` | 16x16 | Pillow |
| `ui/frame.png` | 48x48 | Pillow 9-slice: 16x16 corners, 16 px edges, navy fill, periwinkle border |
| `ui/logo.png` | 344x44 | Pillow pixel wordmark "HERMES PARTY", white + periwinkle shadow + dark outline, transparent |

## Board walkway
`build_board.py` reads `src/engine/boards/olympus.mjs` through node (`OLYMPUS.spaces[*].x/y/next`), strokes every `next` edge and each space centre at 1/4 scale (stone 9 px + periwinkle rim + `#0D0D24` outline, flagstone joints), then upscales x4 with nearest. No space discs are drawn; the game draws spaces live. Rerun after the engine changes coordinates; `check_art.py` fails if any space centre is off the walkway.

## Rebuild
```
V=~/.hermes/profiles/kami/cache/scratch/sprite-venv/bin/python
python3 tools/art/gen_art.py tools/art/jobs.json 6   # paid: regenerates raw art into nous-party/art/raw
$V tools/art/prep_base.py    # raw -> tools/art/src/*.png (320x180 bases, committed)
$V tools/art/build_board.py
$V tools/art/build_bg.py
$V tools/art/build_ui.py
$V tools/art/check_art.py
```

## Prompts and cost
Model `google/gemini-nano-banana-3` via Nous Portal (`tools/art/gen_art.py`, `image_config.aspect_ratio=16:9`, output 1344x756). Prompts verbatim in `tools/art/jobs.json`; shared style line in `gen_art.py` (chunky low-res pixel art, navy/periwinkle palette, no text).

| Image | Used for | Cost (USD) |
|---|---|---|
| board_a | board | 0.0383 |
| board_b | not used (stands too wide for the engine ring) | 0.0381 |
| title_a | bg/title | 0.0422 |
| select_a | bg/select | 0.0383 |
| intro_a | bg/minigame-intro | 0.0377 |
| results_a | bg/results | 0.0383 |
| **Total** | 6 images | **0.2330** |

## HD-2D backgrounds (2026-12-11, khope: pixel characters, Dragon Quest III HD-2D quality backgrounds)
- Model `google/gemini-3-pro-image` via Nous Portal, 16:9, centre-cropped and LANCZOS-resized to 640x360 (no pixel quantise: backgrounds stay high detail, sprites stay chunky).
- `assets/bg/{title,select,minigame-intro,results}.png` replaced; `assets/bg/mg/<minigame-id>.png` one per minigame (14), each a different Hermes myth place and palette (Agora sunset, Hermetic library emerald, Olympia noon, Hephaestus forge, Tartarus violet, Delphi treasury moonlit, Dioscuri starry, Artemis forest, Delphi oracle twilight, Olympus sky dawn, Knossos crossroads jade, Rhodes harbour turquoise, Olympus winter slope, trireme storm).
- Title: Nous Girl sprite `assets/sprites/nous-girl/frame_003.png` composited lower-left at 96 px (nearest).
- Rebuild: `tools/art/hd2d/gen_bg.py tools/art/hd2d/jobs-all.json 6` (+ `jobs-intro.json` for the centred tablet). Cost: 23 images incl. 4 samples, about $2.9.

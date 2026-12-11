# Hermes Party

A browser party board game in the Mario Party DS style, made as a gift for the Nous Research / Hermes Agent developers.
Pick a developer, roll dice around the Olympus Colosseum for 10 turns, play a minigame after every round, and collect coins and Stars. Nous Girl hosts.

Vanilla ES modules + Canvas 2D. No build step and no runtime dependencies.

## Play

```sh
python3 -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/index.html
```

The first click or key press unlocks audio (a browser rule), then **PRESS START**.

| seat | move | A | back |
| --- | --- | --- | --- |
| P1 | W A S D | F | Q / Esc |
| P2 | arrows | Enter | Backspace |
| P3 | I J K L | H | U |
| P4 | numpad 8 4 5 6 | numpad 0 | numpad . |

A mouse click or tap counts as P1's `A`. On character select you can also click a face to move there and click it again to pick it.

Flow: title → seats (each HUMAN / CPU / OFF, 1-4 on, START needs a human, or WATCH CPUS) → character select (35 developers + Random, no duplicates) → order roll → 10 turns on the board → minigame roulette, teams card, rules card, minigame, results card after every round → Final 5 Frenzy from turn 6 → bonus stars → podium → Play again.

URL options: `?seed=N` gives a reproducible game, `?mute=1` turns audio off, and `?auto=1&speed=8&seed=7` runs autoplay (4 random CPUs, muted, everything sped up). Autoplay keeps `window.__HP = {scene, stage, round, rounds, standings, events, errors, minigamesPlayed, transitions, maxCovered, bgmLog}` up to date.

## Code

- `src/main.mjs`: app, asset loading, scene manager (every change goes through a wipe), fixed sub-stepped loop, `__HP` autoplay hook, error capture.
- `src/audio.mjs`: audio director. BGM loops seamlessly using the manifest `loopStart/loopEnd`. Every BGM change is a 0.7 s equal-power crossfade. Jingles (turn, star, podium and minigame/duel results) duck the BGM by 9 dB with 0.15 s ramps; after a result the board BGM crossfades back in over 0.7 s. A limiter on the master keeps mashed sfx under 0 dBFS. Missing manifest entries play nothing and never throw.
- `src/scenes/`: `title`, `select`, `board` (engine events played back as animations, camera lerp, reward/speech holds), `minigame` (teams → rules → play → results card; a minigame that throws is replaced by a random result and logged), `results`.
- `src/ui/`: drawing helpers and sprites, input, transitions (iris and diagonal stripe; screen fully covered ≤ 0.06 s), widgets (speech typewriter, menus, banners, floating coins), roulette, roster.
- `src/minigames/registry.mjs`: the 8 minigames grouped by kind.
- Engine rules: `src/engine/README.md`.

## Tests

```sh
node --test 'tests/*.test.mjs'
# end to end (Playwright lives outside the repo):
mkdir -p ~/.hermes/profiles/kami/cache/scratch/hp-e2e && (cd ~/.hermes/profiles/kami/cache/scratch/hp-e2e && npm i playwright@1.66.0)
node tools/e2e/autoplay.mjs 1 2 3     # serves on :8774, screenshots into qa/shell/
```

## Credits

Music and sound effects are original Mario Party DS audio (Nintendo / Hudson Soft), used in a non-commercial fan gift; provenance is in `assets/bgm/PROVENANCE.json` and `assets/sfx/*.json`. Characters are pixel sprites made from the developers' GitHub avatars.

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

Flow: title → seats (each HUMAN / CPU / OFF, 1-4 on, START needs a human, or WATCH CPUS) → character select (35 developers + Random, no duplicates) → order roll → 10 turns on the board → minigame roulette, teams card, How-to-Play card, minigame, results card after every round → Final 5 Frenzy from turn 6 (friend spaces become duel spaces; a duel is a real 2-player duel minigame) → bonus stars → podium → Play again.

URL options: `?seed=N` gives a reproducible game, `?mute=1` turns audio off, and `?auto=1&speed=8&seed=7` runs autoplay (4 random CPUs, muted, everything sped up). Autoplay keeps `window.__HP = {scene, stage, round, rounds, standings, events, errors, minigamesPlayed, duelsPlayed, transitions, maxCovered, bgmLog}` up to date.

How to Play: before every minigame (and duel) an MPDS-style card shows the game's HD-2D background as a preview picture, the rules, a controls row with each human seat's key caps (team colours for 1 vs 3, 2 vs 2 and duels) and **A: Start · B: Practice**. Practice runs the real game for 10 s without scoring, then returns to the card; it can be repeated. With CPUs only the card starts by itself after 4 s.

## Code

- `src/main.mjs`: app, asset loading, scene manager (every change goes through a wipe), fixed sub-stepped loop, `__HP` autoplay hook, error capture.
- `src/audio.mjs`: audio director. BGM loops seamlessly using the manifest `loopStart/loopEnd`. Every BGM change is a 0.7 s equal-power crossfade. Jingles (turn, star, podium and minigame/duel results) duck the BGM by 9 dB with 0.15 s ramps; after a result the board BGM crossfades back in over 0.7 s. A limiter on the master keeps mashed sfx under 0 dBFS. Missing manifest entries play nothing and never throw.
- `src/scenes/`: `title`, `select`, `board` (engine events played back as animations, camera lerp, reward/speech holds), `minigame` (teams → How-to-Play card with practice → play → results card; passes `ctx.bg`, the game's `assets/bg/mg/<id>.png`; a minigame that throws is replaced by a random result and logged), `results`.
- `src/ui/`: drawing helpers and sprites, input, transitions (iris and diagonal stripe; screen fully covered ≤ 0.06 s), widgets (speech typewriter, menus, banners, floating coins), roulette, roster.
- `src/minigames/registry.mjs`: the 14 minigames grouped by kind: 4-player (token-rush, context-overflow, rate-limit-dash, merge-conflict, grounding-check, cache-eviction), 1 vs 3 (jailbreak-dodge, gpu-heist, branch-prediction), 2 vs 2 (pair-programming, all-reduce), battle (benchmark-shootout), duel (gradient-descent, tug-of-weights). Picks come from a seeded shuffled bag per kind (MPDS): a game returns only after the kind's pool is used up and never plays twice in a row. Board duels draw from the duel pool; exactly one winner takes the stake, anything else is a tie.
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

# Hermes Party

A browser party board game in the Mario Party DS style, made as a gift for the Nous Research / Hermes Agent developers.
Pick a developer, roll dice around the Olympus Colosseum for 10 turns, play a minigame after every round, and collect coins and Stars. Nous Girl hosts.

Vanilla ES modules + Canvas 2D. No build step and no runtime dependencies.

## Play

```sh
python3 -m http.server 8765 --bind 127.0.0.1
# open http://127.0.0.1:8765/index.html
```

The first click or key press unlocks audio. Choose **LOCAL PLAY** for a shared keyboard. A static HTTP server is enough for local play and autoplay; LAN rooms require the Node server below.

| seat | move | A | back |
| --- | --- | --- | --- |
| P1 | W A S D | F | Q / Esc |
| P2 | arrows | Enter | Backspace |
| P3 | I J K L | H | U |
| P4 | numpad 8 4 5 6 | numpad 0 | numpad . |

A mouse click or tap counts as P1's `A`. On character select you can also click a face to move there and click it again to pick it.

Flow: title → seats (each HUMAN / CPU / OFF, 1-4 on, START needs a human, or WATCH CPUS) → character select (35 developers + Random, no duplicates) → order roll → 10 turns on the board → minigame roulette, teams card, How-to-Play card, minigame, [awards ceremony](#after-the-round) after every round → Final 5 Frenzy from turn 6 (friend spaces become duel spaces; a duel is a real 2-player duel minigame) → bonus stars → podium → Play again.

URL options: `?seed=N` gives a reproducible game, `?mute=1` turns audio off, and `?auto=1&speed=8&seed=7` runs autoplay (4 random CPUs, muted, everything sped up). Autoplay keeps `window.__HP = {scene, stage, round, rounds, standings, events, errors, minigamesPlayed, duelsPlayed, transitions, maxCovered, bgmLog}` up to date.

How to Play: before every minigame (and duel) an MPDS-style card shows the game's HD-2D background as a preview picture, the rules, a controls row with each human seat's key caps (team colours for 1 vs 3, 2 vs 2 and duels) and **A: Start · B: Practice**. Practice runs the real game for 10 s without scoring, then returns to the card; it can be repeated. With CPUs only the card starts by itself after 4 s.

## LAN multiplayer

From the repository root, run the built-in HTTP and WebSocket server on **one** computer. No `npm install` is needed.

```sh
node server/index.mjs
# Default: HOST=0.0.0.0, PORT=8765. Stop with Ctrl+C.
```

1. Open `http://localhost:8765` on that computer, unlock audio and choose **CREATE ROOM**. Share the five-character room code and the printed `LAN:` URL (also available in the lobby). Other devices need the LAN address, not `localhost`.
2. On the same network, open that URL on each guest's device, choose **JOIN ROOM**, check the server address, then enter the code and a nickname. Edit your name in the lobby; changes appear on all screens immediately.
3. The host can cycle empty seats through **OPEN → CPU → OFF**. Open seats become CPUs at start. All guests press **READY**, then the host presses **START**. Wait for **게임 입장 중...** and pick different characters.
4. Each browser controls one seat using any of the keyboard layouts above. Hit your own opening block; the host confirms turn order and drives the CPUs. Only the active seat chooses board actions or plays a green event. Everyone plays the round minigame together; the host starts it from the rules card or it starts automatically after four seconds.

Keep the server running and the game tabs visible. A disconnected player's seat becomes a CPU and another player can inherit hosting. There is no mid-match rejoin. Rooms live in memory; use a trusted LAN, not a public port forward. The server checks seat ownership and relays actions, not game rules. The shared match seed replaces `?seed=` online.

## Olympus board

The **2560×1440** board has four times the original area. Its **56 spaces** connect the southern Start Plaza, West Temple, northern Cloud Garden, East Market and central sanctuary. Leave the outer ring via either temple or market path, or cross the central bridge. Choose **View Board** before rolling: toggle between the whole map and regional zoom with A or Z, pan with WASD or arrows and press Back to return. In local play with only P1 human, Space and Enter also confirm. Hold Shift or Space to speed up CPU turns locally.

### Item Shop

Passing either **Shop Shrine** costs no step. With at least 5 coins and room in your three-item bag, choose one of three offers or **Leave**. Use at most one item before rolling each turn.

| Item | Coins | Effect |
| --- | ---: | --- |
| Double Dice | 5 | Roll two blocks and move their sum. |
| Triple Dice | 10 | Roll three blocks. |
| Hermes Glove | 7 | Pick a rival and steal one random item from their bag. |
| Lightning Trap | 6 | Mark an eligible space here or up to three steps ahead. The first rival to **land** there pays you up to 5 coins and consumes the trap. Passing over it is safe. |
| Golden Pipe | 15 | Warp to the step before the current Star. The Star still costs 20 coins. |

### Green `?` spaces

The landing player gets a short challenge. Use directions and A, or tap the choices. These events do not replace the round minigame: **everyone** must finish rolling, moving and resolving their space before the team reveal and roulette.

- **Three Chests** — follow a shuffled chest for +12, +5 or −5 coins.
- **Clock Strike** — hit the gold arc three times in a row for +15; one miss costs 3.
- **Oracle Doors** — remember the glowing door for +10; a wrong choice costs 4.
- **Zeus’ Coin Wheel** — brake the wheel for a coin gain, a loss or a random item.
- **Scales of Fate** — pass or risk 5 coins. Stop the needle in gold for +10.
- **Hermes Slots** — stop three reels. A triple pays 15, a pair pays 6 and a miss costs 3.

## Minigames

The roulette draws from **22 minigames**. Each kind has its own shuffled bag. You play every game in that bag before it refills, and the first game after a refill is never the one you just played. Even back-to-back battles stay in the battle pool.

| Kind | Games |
| --- | --- |
| 4-Player (9) | Lead Out!, Bumper Island, Sky Launch, Hot Potato Bomb, Globe Gunners, Crumble Temple, Scroll Squirm, Hexagon Olympus, Domino Rush |
| 1 vs 3 (5) | Zeus Cannon, Treasure Heist, Temple Sniper, Ambrosia Conveyor, Claw of Zeus |
| 2 vs 2 (4) | Balloon Pump!, Marble Paint, Chariot Hockey, Chariot Coaster |
| Battle (2) | Laser Spin Arena, Hades Roulette |
| Duel (2) | Quick-Draw Duel, Tug of Titans |

In **Round 9**, the eight new games share one arena across screens. A shared keyboard gets an overview; solo and LAN players get a camera that follows their seat or role. Everyone still plays the same match.

### After the round

1. The winners jump on a four-tier podium as confetti falls.
2. Coins fly to each player's card and the balances count up. Battles split the pot by finishing order.
3. The cards slide into the new **board standings**. Watch for **RANK UP!** or **NEW 1ST!** when a payout changes the order.

### Finding the next Star

Buy a Star for 20 coins and watch it reach your counter. The camera then follows a meteor across the board. A pillar of light marks the new Star, and a banner names the nearest landmark before the camera returns to your player.

## Code

- `src/main.mjs`: app, asset loading, scene manager (every change goes through a wipe), fixed sub-stepped loop, `__HP` autoplay hook, error capture.
- `src/audio.mjs`: audio director. BGM loops seamlessly using the manifest `loopStart/loopEnd`. Every BGM change is a 0.7 s equal-power crossfade. Jingles (turn, star, podium and minigame/duel results) duck the BGM by 9 dB with 0.15 s ramps; after a result the board BGM crossfades back in over 0.7 s. A limiter on the master keeps mashed sfx under 0 dBFS. Missing manifest entries play nothing and never throw.
- `server/index.mjs` and `src/net/client.mjs`: static hosting, room lifecycle and WebSocket relay. Board choices use a decision number, seat and phase. Each client applies the server echo once, even when it arrives during an animation. Green-event previews are separate from the scoring action.
- `src/scenes/`: `title`, `lobby`, `select`, `board` (engine events played back as animations, camera lerp, reward/speech holds), `minigame` (teams → How-to-Play card with practice → play → awards ceremony; passes `ctx.bg`, the game's `assets/bg/mg/<id>.png`; a minigame that throws is replaced by a random result and logged), `results`.
- `src/ui/`: drawing helpers and sprites, input, transitions (iris and diagonal stripe; screen fully covered ≤ 0.06 s), widgets (speech typewriter, menus, banners, floating coins), roulette, roster.
- `src/minigames/registry.mjs`: [minigame pools](#minigames), seeded shuffled bags and roulette rows. Board duels draw only from the duel pool; exactly one winner takes the stake, anything else is a tie.
- Engine rules: `src/engine/README.md`.

## Tests

```sh
node --test 'tests/*.test.mjs'
# end to end (Playwright lives outside the repo):
mkdir -p ~/.hermes/profiles/kami/cache/scratch/hp-e2e && (cd ~/.hermes/profiles/kami/cache/scratch/hp-e2e && npm i playwright@1.66.0)
export PW_DIR="$HOME/.hermes/profiles/kami/cache/scratch/hp-e2e"
# With Chromium installed for Playwright (or CHROME_PATH set to its executable):
PARTY_BROWSER=1 node --test tests/multiplayer-e2e.test.mjs  # two tabs on a temporary loopback port
node tools/e2e/autoplay.mjs 1 2 3     # serves on :8774, screenshots into qa/shell/
```

## Credits

Music and sound effects are original Mario Party DS audio (Nintendo / Hudson Soft), used in a non-commercial fan gift; provenance is in `assets/bgm/PROVENANCE.json` and `assets/sfx/*.json`. Characters are pixel sprites made from the developers' GitHub avatars.

# Hermes Party

A browser party board game in the Mario Party DS style, made as a gift for the Nous Research / Hermes Agent developers.
Pick a developer, roll dice around the Olympus Colosseum for **5, 10, 15, or 20 turns**, play a minigame after every round, and collect coins and Stars. Nous Girl hosts.

Vanilla ES modules + Canvas 2D. No build step and no runtime dependencies.

## Play

```sh
node server/index.mjs
# Default: HOST=0.0.0.0, PORT=8765 (or PORT=4173 node server/index.mjs)
# open http://127.0.0.1:8765
```

The first click or key press unlocks audio. Choose **LOCAL PLAY** for a solo or shared-keyboard match, **CREATE ROOM** to host a LAN room with your nickname, or **JOIN ROOM** to enter a 5-character room code. A static HTTP server is enough for local play and autoplay; LAN rooms use the built-in Node server above.

### Controls

- **Solo & LAN (Personal PC default):** **Arrows** (or `WASD`) to move · **`C`** (or `Enter` / `Space` / `Z` / click) to confirm/action · **`X`** (or `Esc` / `Backspace`) to cancel/back · **`P`** on the How-to-Play card for 10 s practice.
- **Local multi-human shared keyboard:**

| seat | move | A | back |
| --- | --- | --- | --- |
| P1 | W A S D | F | Q / Esc |
| P2 | arrows | Enter | Backspace |
| P3 | I J K L | H | U |
| P4 | numpad 8 4 5 6 | numpad 0 | numpad . |

A mouse click or tap counts as the local player's `A`. On character select you can also click a face to move there and click it again to pick it.

### Party Rules & Flow

Flow: title → **Party Room / Seats** (5/10/15/20 turns with estimated playtime `~12m/~22m/~33m/~44m`, Bonus Stars `Classic 3` / `Party 6` / `Off`, Start Coins `10/20/30c`) → character select (**35 developers** × 12 motion poses + Random, no duplicates) → order roll → turns on the board → minigame roulette, teams card, How-to-Play card, minigame, 2.4 s `FINISH!` hold & [awards ceremony](#after-the-round) → **Final Frenzy** (turn 4 on 5T; last 5 turns on 10/15/20T; friend spaces become duel spaces) → direct fade to the **Theater Grand Finale** (Bonus Star roulette → 4→3→2→1 elimination box showdown → crown & fireworks → **Match Stats**) → Play again / return to the same LAN lobby.

URL options: `?join=CODE` (or `?room=CODE`) opens the Join Room dialog with the code pre-filled, `?seed=N` gives a reproducible local game, `?mute=1` starts muted (toggleable in the Party Room), and `?auto=1&speed=8&seed=7` runs autoplay. Autoplay keeps `window.__HP = {scene, stage, round, rounds, standings, events, errors, minigamesPlayed, duelsPlayed, transitions, maxCovered, bgmLog}` up to date.

How to Play: before every minigame (and duel) an MPDS-style card shows the game's HD-2D background as a preview picture, the rules, a controls row with key caps (team colours for 1 vs 3, 2 vs 2 and duels), and **Start / Practice**. Practice runs the real game for 10 s without scoring, then returns to the card; press `X` to exit practice early. With CPUs only the card starts by itself after 4 s.

## Online & LAN multiplayer

### Option 1 — Browser P2P (zero server setup)

When served from any static web host (such as GitHub Pages, or `python3 -m http.server` / `?p2p=1`), Hermes Party automatically runs in **browser P2P mode** using native WebRTC DataChannels (zero external dependencies):

1. Player 1 opens the game URL, clicks **CREATE ROOM**, enters a nickname, and clicks **Copy Invite** in the Party Room (`https://<site>/?join=<CODE>`).
2. Players 2–4 open that invite link (or click **JOIN ROOM** and enter the 5-character code + nickname) to connect directly to Player 1's browser room. No terminal, install, or server hosting is needed.

### Option 2 — Built-in LAN server

From the repository root, run the built-in HTTP and WebSocket server on **one** computer. No `npm install` is needed. It dynamically resolves current LAN URLs on `/api/info`, serves `/health`, and caches static assets with weak `ETag` (`304 Not Modified`).

```sh
node server/index.mjs
# Default: HOST=0.0.0.0, PORT=8765. Stop with Ctrl+C.
```

1. Open `http://localhost:8765` on the host computer, unlock audio, choose **CREATE ROOM**, enter your nickname (saved in the browser), and click **Copy Invite** in the 2-column Party Room. This copies a one-click invite URL (`http://<LAN-IP>:<PORT>/?join=<CODE>`).
2. On the same network, guests open that invite link — **JOIN ROOM** opens automatically with the room code pre-filled and their saved nickname ready. Click your own row (`YOU ✎`) or **Edit Name** in the lobby to rename at any time, or toggle **Sound / Muted** in the top bar.
3. The host cycles empty seats (**OPEN → CPU → OFF**) on the left column and sets **MATCH RULES** (**TURNS**, **BONUS STARS**, **START COINS**) on the right column. Open seats become CPUs at start. All guests press **READY**, then the host presses **START GAME**.
4. After the **Theater Grand Finale**, the host can press **Lobby** to bring everyone back to the same room with the same code, members, and rules for an instant rematch without reconnecting.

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

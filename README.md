# Hermes Party

A Mario Party DS–style browser board game made as a gift for the Nous Research / Hermes Agent developers.
Pick from **35 developers**, roll dice around the **Olympus Colosseum**, play a minigame after every round, and collect coins and Stars. **Nous Girl** hosts.

Vanilla ES modules + Canvas 2D. **No `npm install`, no build step, and no runtime dependencies** — only Node.js is needed.

![Hermes Party running inside Hermes Agent Desktop](docs/images/demo-board.gif)

---

## Play in 6 Steps (Hermes Agent Desktop)

**0. Install once.** In Hermes Desktop open **Hermes Market → `+` (Install from Git)**, type `rlaope/hermes-party`, keep **Enable** on. **Hermes Party** shows up in the left sidebar.

**1. Make a room.** Open **Hermes Party** → **Start Hosting & Create Room** → **CREATE ROOM**. Pick **LAN (Same Wi-Fi)** for friends on your network or **Online (Code)** for friends anywhere, type a nickname, press **Create**.

![Create a room](docs/images/01-create-room.jpg)

**2. Invite friends.** Press **Copy Invite** in the top bar and send the link (or the 5-letter code). Friends paste it into the box at the top of *their* Hermes Party and press **Join Room**, then **READY**. Empty seats become CPUs.

![Party Room with the invite link](docs/images/02-lobby-invite.jpg)

**3. Start.** When everyone is READY, the host presses **START GAME**.

**4. Pick a character.** Arrow keys to move, **C** to pick (**X** to cancel).

![Character select](docs/images/03-pick-character.jpg)

**5. Roll and move.** On your turn press **C** to roll, arrows + **C** to choose a path. Reach the Star shrine with 20 coins to buy a Star — or press **Don't buy**.

![Roll the dice](docs/images/04-roll-dice.jpg)
![Star shrine](docs/images/05-star-shrine.jpg)

**6. Minigame.** After every round a minigame starts. The How-to-Play card shows a live CPU demo of the game; press **P** to practice or **C** to start.

![How to Play with a live demo](docs/images/06-how-to-play.jpg)

When the match ends, the host presses **Lobby** and everyone is back in the same room for a rematch.

---

## Quick Start

### Option A: Inside Hermes Agent Desktop (Recommended · 1-Command Install)

Install Hermes Party as a native **Hermes Agent Desktop** plugin to host on your computer and create/join rooms directly inside the app:

**From the app (easiest):** in Hermes Desktop open **Hermes Market → `+` (Install from Git)**, enter `rlaope/hermes-party`, and keep **Enable** checked. The app turns on both halves for you.

**From a terminal:**

```sh
hermes plugins install rlaope/hermes-party --enable
```

A terminal install enables the agent half only. Hermes Desktop ships a package's desktop half **off** until you switch it on, so do this once:

1. In Hermes Desktop open **Hermes Market**, search `party`, and flip the **Hermes Party** card's switch to **On**.
2. **Hermes Party** appears in the left sidebar (also `⌘K` → **Hermes Party: Open & Host**).

**Play:**

- **Host:** click **Start Hosting & Create Room**. The game server starts on your computer and the game opens inside Hermes Desktop. Create a room, then use **Copy Invite** in the top bar to share the link.
- **Guests:** open **Hermes Party** in their own Hermes Desktop, paste the host's invite URL (e.g. `http://192.168.x.x:8765/?join=ABCDE`) or a 5-letter code, and press **Join Room**. Guests do not need to start a server.
- LAN links work on the same Wi-Fi, office network, or Tailscale. Across different home networks, create the room with **Online (P2P)** and share the 5-letter code instead.
- You can also type `/party start`, `/party status`, or `/party stop` in chat.

### Option B: Standalone Terminal + Browser

```sh
git clone https://github.com/rlaope/hermes-party.git
cd hermes-party
node server/index.mjs
```

Open **`http://localhost:8765`** in your browser, then click or press any key once to turn on sound.

> Want a different port? Run `PORT=4173 node server/index.mjs`.

---

## How to Play with Friends

### 1. Online with Friends (Different Computers · 5-Letter Code)

Works across different homes/networks with **no port forwarding or IP setup** (WebRTC P2P).

1. **Everyone** runs `node server/index.mjs` and opens **`http://localhost:8765`**.
2. **Host (P1):**
   - Click **CREATE ROOM** (**Online (Code)** is selected by default).
   - Enter your nickname and click **Create**.
   - In the Party Room, click **Copy Code** (e.g. `W97ZN`) and send it to your friends.
3. **Friends (P2–P4):**
   - Click **JOIN ROOM** (**Online (Code)** is selected by default).
   - Enter the 5-letter **Room Code** and your **Nickname**, then click **Join**.
   - Click **READY** in the bottom-right corner.
4. **Start & Play:**
   - The host can adjust **MATCH RULES** on the right (Turns, Bonus Stars, Start Coins) and empty seats on the left (`OPEN` seats automatically become CPUs when starting).
   - Once all guests are `READY`, the host clicks **START GAME**.
   - After the Grand Finale, the host can click **Lobby** to bring everyone back to the same room for a rematch.

### 2. Same Wi-Fi / Office (Only Host Installs · Invite Link)

Only **one computer** installs and runs the game. Everyone else joins straight from their browser.

1. **Host (P1)** runs `node server/index.mjs` and opens **`http://localhost:8765`**.
2. Click **CREATE ROOM**, switch to **LAN (Same Wi-Fi)**, enter your nickname, and click **Create**.
3. Click **Copy Invite** (`http://192.168.x.x:8765/?join=ABCDE`) and send the link to friends on the same Wi-Fi.
4. **Friends (P2–P4)** open the link — **JOIN ROOM** pops up with the room code already filled in. Type a nickname → **Join** → **READY**.

> If macOS or Windows shows a firewall prompt when starting `node server/index.mjs`, click **Allow** so other devices on the Wi-Fi can connect.

### 3. Solo or Same-Keyboard Play

Click **LOCAL PLAY** on the title screen, set each seat to **HUMAN**, **CPU**, or **OFF**, adjust rules, and click **START** (or **WATCH CPUS** for an all-CPU match).

---

## Controls

### Personal PC (Solo & Online/LAN Default)

| Action | Keys |
| --- | --- |
| Move / Navigate | **Arrow keys** or `W A S D` |
| Confirm / Dice / Minigame Action | **`C`**, `Enter`, `Space`, `Z`, or **Mouse Click** |
| Back / Cancel | **`X`**, `Esc`, or `Backspace` |
| Minigame 10 s Practice (on Rules card) | **`P`** (press `X` to exit practice early) |
| Board Emote Reactions (synced online) | **`1`** (`HAHA!`) · **`2`** (`WHAT?!`) · **`3`** (`NOOO!`) · **`4`** (`GG!`) |
| Speed up CPU turns (local only) | Hold `Shift` or `Space` |

### Shared Keyboard (Local Multi-Human)

| Seat | Move | Action (`A`) | Back |
| --- | --- | --- | --- |
| P1 | `W A S D` | `F` | `Q` / `Esc` |
| P2 | Arrow keys | `Enter` | `Backspace` |
| P3 | `I J K L` | `H` | `U` |
| P4 | Numpad `8 4 5 6` | Numpad `0` | Numpad `.` |

Mouse clicks also work across menus, character select, shops, board choices, and aiming/sliding minigames.

---

## Match Flow & Party Rules

### Match Length (4-Player Estimate)

| Turns | Estimated Playtime | Final Frenzy Starts |
| ---: | --- | --- |
| **5T (Quick)** | ~12 min | Turn 4 |
| **10T (Default)** | ~22 min | Turn 6 |
| **15T** | ~33 min | Turn 11 |
| **20T** | ~44 min | Turn 16 |

- **Bonus Stars:** `Classic 3` (Minigame / Coin / Happening), `Party 6` (+ Running / Item / Unlucky), or `Off`.
- **Start Coins:** `10`, `20`, or `30` coins per player.
- **Party Room Shortcuts:**
  - Click your own row (`YOU ✎`) or **Edit Name** to rename live (your nickname is saved in the browser).
  - Click **Sound / Muted** in the top bar to toggle audio anytime.
  - If a player disconnects mid-match, a CPU takes over automatically so the game never stalls.
- **Match Flow:** Party Room → Character Select (35 developers + Random) → Order Roll → Board Turns (Items, Shops, Traps, Green `?` events, Stars) → Round Minigame (Teams → How-to-Play & Practice → Match → 2.4 s `FINISH!` → Podium) → Final Frenzy (Friend spaces become 2-player Duels) → **Theater Grand Finale** (Bonus Star Roulette → 4→3→2→1 Elimination Box Showdown → Crown & Fireworks → Match Stats).

### URL Options

- `?join=CODE` (or `?room=CODE`) — opens **JOIN ROOM** with the 5-letter code pre-filled.
- `?mute=1` — starts muted (can be unmuted in the Party Room).
- `?p2p=1` — forces Online P2P mode.
- `?seed=N` — reproducible local match seed.
- `?auto=1&speed=8&seed=7` — muted 4-CPU autoplay (exposes `window.__HP`).

---

## Olympus Board

The **2560×1440** board has **56 spaces** connecting the southern Start Plaza, West Temple, northern Cloud Garden, East Market, and central sanctuary. Before rolling, choose **View Board** to toggle full-map / zoom view, pan with arrows or `WASD`, and press Back to return.

### Item Shop

Passing either **Shop Shrine** costs no step. With at least 6 coins and space in your 3-item bag, buy one of three offers or **Leave**. Use at most one item before rolling each turn.

| Item | Coins | Effect |
| --- | ---: | --- |
| Double Dice | 6 | Roll two blocks and move their sum. |
| Triple Dice | 12 | Roll three blocks. |
| Cursed Dice | 7 | Pick a rival and lock their next roll to **1–3**. |
| Hermes Glove | 8 | Pick a rival and steal one random item from their bag. |
| Lightning Trap | 8 | Place a trap up to 3 steps ahead; the first rival to **land** there pays you **10c** (**15c** in Frenzy). |
| Warp Swap | 12 | Pick a rival and immediately swap board positions before rolling. |
| Golden Pipe | 18 | Warp to the space before the current Star (Star still costs 20 coins). |

### Green `?` Spaces

Landing on a green `?` space starts a quick solo challenge (does not replace the round minigame):

- **Three Chests** — watch 7–9 accelerating shuffles (swaps, end-to-end swaps, rotations and fake double-swaps), then pick the chest for +12, +5, or −6 coins.
- **Clock Strike** — hit the gold arc 3 times in a row for +12; a miss costs 5.
- **Oracle Doors** — remember the glowing door for +10; wrong door costs 6.
- **Zeus’ Coin Wheel** — brake the wheel for +12, a random item, **Top Warp**, **Coin Swap**, or a loss (−5 / −8).
- **Scales of Fate** — pass or risk coins; stop the needle in gold for +10 (miss −6).
- **Hermes Slots** — stop three reels (triple +12 & random item, pair +5, miss −4).

---

## Minigames

The roulette draws from **22 minigames** using shuffled per-kind bags so games do not repeat back-to-back. Solo and online players get an individual camera that follows their own seat/role while sharing one deterministic arena.

| Kind | Games |
| --- | --- |
| 4-Player (9) | Lead Out!, Bumper Island, Sky Launch, Hot Potato Bomb, Globe Gunners, Crumble Temple, Scroll Squirm, Hexagon Olympus, Domino Rush |
| 1 vs 3 (5) | Zeus Cannon, Treasure Heist, Temple Sniper, Ambrosia Conveyor, Claw of Zeus |
| 2 vs 2 (4) | Balloon Pump!, Marble Paint, Chariot Hockey, Chariot Coaster |
| Battle (2) | Laser Spin Arena, Hades Roulette |
| Duel (2) | Quick-Draw Duel, Tug of Titans |

### After Each Round & Next Star

1. Winners celebrate on the podium while coins fly to each player's card and board standings animate (**RANK UP!** / **NEW 1ST!**).
2. Buying a Star (20 coins) launches a meteor across the board to mark the next Star landmark before returning to the active player.

---

## Project Layout

- `server/index.mjs` & `server/ws.mjs` — zero-dependency HTTP/WebSocket LAN server (`/api/info`, `/health`, weak `ETag` `304` caching).
- `src/net/room-core.mjs`, `src/net/p2p.mjs`, `src/net/client.mjs` — shared room state machine (Node + browser) and zero-dependency WebRTC P2P transport.
- `src/scenes/` — `title`, `lobby`, `select`, `board`, `minigame`, `results`.
- `src/engine/` — deterministic board rules, CPU AI, and Olympus map (`src/engine/README.md`).
- `src/minigames/` — 22 minigames and bag-based registry.
- `src/ui/` — Canvas 2D primitives, 36×12 motion sprites + MC poses, input map, transitions, widgets, roulette.
- `src/audio.mjs` — Web Audio BGM seamless loops, 0.7 s equal-power crossfades, 9 dB jingle ducking, master limiter.

## Tests

```sh
node --test --test-concurrency=4 'tests/*.test.mjs'
python3 tools/audio/check_manifest.py

# Browser E2E (Playwright installed outside the repo):
mkdir -p ~/.hermes/profiles/kami/cache/scratch/hp-e2e && (cd ~/.hermes/profiles/kami/cache/scratch/hp-e2e && npm i playwright@1.66.0)
export PW_DIR="$HOME/.hermes/profiles/kami/cache/scratch/hp-e2e"
PARTY_BROWSER=1 node --test tests/multiplayer-e2e.test.mjs
node tools/e2e/autoplay.mjs 1 2 3
```

## Credits

Music and sound effects are original Mario Party DS audio (Nintendo / Hudson Soft), used in a non-commercial fan gift; provenance is in `assets/bgm/PROVENANCE.json` and `assets/sfx/*.json`. Characters are pixel sprites made from the developers' GitHub avatars.

# Hermes Party engine

Pure, browser-independent, seeded Mario Party DS rules. No DOM, no timers, no `Math.random` in the engine.

```js
import {BoardGame, effectiveType} from './engine.mjs'
import {OLYMPUS, BOARD_ART} from './boards/olympus.mjs'
import {chooseAction, randomMinigameResult, seededRng} from './cpu.mjs'

const game = new BoardGame(OLYMPUS, {seed: 7, players: ['teknium1', 'jquesnelle', 'p3', 'p4']})
const events = game.dispatch({type: 'roll'})   // array of events, see below
game.state                                     // deep-copied snapshot
```

## Constructor `new BoardGame(board, options)`

| option | default | meaning |
| --- | --- | --- |
| `seed` | `1` | integer; drives dice, star spot, items, events, green flips, battle roll, frenzy roulette |
| `rounds` | `10` | rounds in the game; Final 5 Frenzy starts at round `rounds-4` (none if that is < 2) |
| `players` | `['p1'..'p4']` | 1-4 distinct ids **in turn order** (the shell rolls the order and passes it) |
| `start` | `board.start` | shared starting space |
| `starts` | `{}` | per-player starting space `{id: spaceId}` |
| `star` | seeded pick | initial star spot (must be in `board.starSpots`) |
| `coins` | `{}` | per-player starting coins (default 10) |
| `items` | `{}` | per-player starting items (tests) |

Board: `{start, starSpots: [ids], spaces: [{id, x, y, type, next: [id | {to, label, cost}], event?}], events?: [encounter]}`.
Space types: `start blue red star item friend duel event`. An `event` space uses its own `event` or a seeded pick from `board.events`.
Encounter: `{id, title, lines:[{speaker,text}], effect?, choices?:[{id,label,cost,effect}]}`; effects
`{type:'coins',amount}`, `{type:'toll',amount}`, `{type:'item',item}`, `{type:'warp',to}`, `{type:'swap-coins'}` (random other player).

## Rules

- 10 starting coins, coins clamped to 0..999. Dice 1-10.
- `blue` +3, `red` -3 (both doubled during the Frenzy), `item` gives one item (max 3 held: `double-dice` 2 dice, `triple-dice` 3 dice, `golden-pipe` warps to the space just before the star), `friend` pick another player, both +5, `duel` pick a rival and stake 5 or 10 (see Duels below), `event` encounter (counts toward the Happening Star), `start`/`star` nothing on landing.
- Duels (MPDS): before the Final 5 Frenzy there are no duels, `duel` spaces act as `friend`. From the frenzy round on, `friend` spaces act as `duel`. `effectiveType(spaceOrType, frenzy)` (exported) gives the type that applies; landing resolves by it, `land.kind` and `player.lastSpace` carry it. Draw tiles with `effectiveType(space, state.frenzy)`. The shell settles a duel with a real 2-player minigame and dispatches `duel-result`; stake stays 5 or 10, capped by the loser's coins.
- Star: offered when passing **or** landing (20 coins). After buying, the star moves to a different `starSpots` entry, then movement continues.
- Branches: edges may cost coins (`Temple Path` = 5); unaffordable edges are disabled.
- One item per turn, before rolling.
- Round end (after the last player's `end`): phase `minigame`. Each player's last landed space: blue-ish (blue/star/item/start), red, green-ish (friend/duel/event -> seeded blue or red). 4 same -> `4way`, 1 vs 3 -> `1v3` (teams.A is the solo side), 2 vs 2 -> `2v2`; fewer than 4 players -> always `4way`; with 4 players 1 in 8 rounds (seeded) becomes `battle`.
- Minigame rewards: winners +10 each (any kind). Battle: everyone pays `min(coins, round*2)` into a pot; 1st gets 70% + remainder, 2nd gets `floor(30%)`.
- Final 5 Frenzy: at the start of round `rounds-4` (round 6 of 10), once: `frenzy`, then a last-place roulette (stars then coins; ties -> later in turn order): `coins-10`, `coins-20`, `star` (1/6), `swap-first` (swap coins with 1st).
- Game end: bonus stars Minigame (most minigame coins won), Coin (highest coins ever held), Happening (most event spaces landed); ties all receive. Then `results`: standings by stars then coins, ties share a rank.

## Actions (`game.dispatch(action)`; illegal actions throw `Error`)

| action | phase |
| --- | --- |
| `{type:'use-item', item}` | `roll`, once per turn, item in hand |
| `{type:'roll'}` | `roll` |
| `{type:'choose', option}` | `branch` (space id), `star` (`buy`/`skip`), `event` (choice id or `continue`), `friend` (player id) |
| `{type:'choose', option, stake}` | `duel` (rival id, stake 5 or 10) |
| `{type:'duel-result', winner}` | `duel-result`; winner = a duelist id or `null` (draw) |
| `{type:'end'}` | `end` |
| `{type:'minigame-result', ranking, winners}` | `minigame`; ranking = every player once best..worst |

## Phases

`roll` -> (`branch` | `star` while walking) -> `end` | `event` | `friend` | `duel` -> `duel-result` -> `end`.
After the last player's `end`: `minigame` -> next round's `roll`, or `results` after the last round.

## Events (fields)

- `roll {player, values[], total}`
- `move {player, from, to, remaining}` one per step
- `branch {player, space, options[{id,label,cost,enabled,starDistance}]}`
- `star-offer {player, space, cost, affordable}`, `star {player, space, stars, next, reason?}` (`space:null, reason:'frenzy'` for the roulette star), `star-skip {player, space}`
- `land {player, space, kind, base}`: `kind` = effective type (see Duels), `base` = the board's type
- `coins {player, amount, balance, reason}` reason: `blue red branch star event toll friend duel minigame battle frenzy`
- `item {player, item, action:'get'|'use'|'full'}`, `warp {player, from, to, reason:'golden-pipe'|'event'}`
- `encounter {player, id, title, lines, space, options[]}`, `event-resolved {player, id, option}`, `swap-coins {player, other, reason}`
- `friend-pick {player}`, `friend {player, friend, amount}`
- `duel-pick {player, stakes}`, `duel {player, rival, stake}`, `duel-result {winner, loser, amount}`
- `handoff {from, to, round}` next player in the same round
- `minigame {round, kind:'4way'|'1v3'|'2v2'|'battle', teams:{A,B}|null, colors:{id:'blue'|'red'}}`
- `battle-pot {pot, contributions, payout}`, `minigame-result {round, kind, ranking, winners, rewards}`
- `round {round, active}` new round started
- `frenzy {round, roundsLeft}`, `frenzy-roulette {player, prize, with?}`
- `bonus-star {kind:'minigame'|'coin'|'happening', title, value, players[]}`
- `results {standings[{id,stars,coins,rank}], winners[]}`

## State (`game.state`, a deep copy)

`{phase, round, rounds, frenzy, frenzyRound, active, order, players[{id, space, coins, stars, items, lastSpace (effective type), stats:{minigameCoins, maxCoins, happenings}}], remaining, star, starDistance, options[{id,label,cost,enabled,...}], usableItems, encounter, dice, armedItem, pending, winners, standings, bonusStars}`

`pending` is `{type:'minigame', kind, teams, colors}` in phase `minigame`, `{type:'duel', player, rival, stake}` in `duel-result`.
`starDistance` = steps from the active player's space to the star (free edges).

`game.trace` = `[{action, events}]`; a game built with the same board + options that dispatches each `action` reproduces the same `events`.

## CPU (`cpu.mjs`)

- `chooseAction(state, rng)` -> next legal action for the active player, or `null` in `minigame`, `duel-result`, `results` (the shell supplies those results). Pure; `rng` only breaks ties.
  Golden pipe when it has 20 coins, dice items when the star is far, branch toward the star when it can still afford it (else the free path), buy the star when affordable, friend = weakest other player, duel = richest rival (stake 10 when both can cover it).
- `randomMinigameResult(pending, playerIds, rng)` -> legal random `minigame-result` (simulations/tests).
- `seededRng(seed)` -> mulberry32 `() => [0,1)`.

## Olympus board (`boards/olympus.mjs`)

`OLYMPUS` (default export), `BOARD_ART = {image:'assets/board/olympus.png', width:1280, height:720}`, `GEOMETRY`, `OLYMPUS_EVENTS`.
50 spaces: ring `L0..L35` on the ellipse centre (640,380) rx 520 ry 270 (L0 = start, bottom centre, clockwise on screen);
Temple Paths (5 coins): `TN1..TN7` from L2 straight up to L16 (x=499), `TS1..TS7` from L20 straight down to L34 (x=781). Star spots L6, L12, L18, L25, L31.

// Registry picker (round 3): MPDS shuffled bag per kind, board duels use the duel pool with the C5 mapping.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MINIGAMES, BY_ID, BY_KIND, KINDS, MinigameBag, bgPath, pickMinigame} from '../src/minigames/registry.mjs'
import {rngFrom} from '../src/ui/util.mjs'
import {Input} from '../src/ui/input.mjs'
import {duelOutcome, howtoTap, MinigameScene} from '../src/scenes/minigame.mjs'
import {BoardGame, SPACE_TYPES, battlePayout, pickMinigame as enginePick} from '../src/engine/engine.mjs'

/** A 12-space blue loop plus an isolated star pedestal (as in tests/engine.test.mjs). */
function loop() {
  const spaces = Array.from({length: 12}, (_, i) => ({id: `s${i}`, x: i * 10, y: 0, type: 'blue', next: [`s${(i + 1) % 12}`]}))
  spaces.push({id: 'S', x: 0, y: 50, type: 'star', next: ['S']})
  return {id: 'test', start: 's0', starSpots: ['S'], spaces}
}

test('all 22 games have a unique id, a matching kind and an HD-2D preview', () => {
  assert.equal(MINIGAMES.length, 22)
  assert.equal(Object.keys(BY_ID).length, MINIGAMES.length)
  assert.deepEqual(Object.fromEntries(KINDS.map(k => [k, BY_KIND[k].length])),
    {'4way': 9, '1v3': 5, '2v2': 4, battle: 2, duel: 2})
  for (const game of MINIGAMES) {
    assert.equal(BY_ID[game.id], game)
    assert.ok(BY_KIND[game.kind].includes(game), game.id)
    const path = bgPath(game.id)
    assert.equal(path, `assets/bg/mg/${game.id}.png`)
    const png = readFileSync(new URL(`../${path}`, import.meta.url))
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', path)
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [640, 360], path)
  }
})

const ROUNDS = 40

test('bag over 200 seeds: no back-to-back repeat, every bag holds every game once', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rng = rngFrom(seed)
    const bag = new MinigameBag()
    const seq = Object.fromEntries(KINDS.map(k => [k, []]))
    // Kinds interleave like a real game (random round kinds), so bags refill at different times.
    for (let i = 0; i < ROUNDS; i += 1) {
      const kind = KINDS[Math.floor(rng() * KINDS.length)]
      const {game, slots, target} = pickMinigame(kind, rng, bag)
      assert.equal(game.kind, kind)
      assert.equal(slots[target], game)
      assert.equal(slots.length, Math.max(3, BY_KIND[kind].length))
      assert.deepEqual(new Set(slots), new Set(BY_KIND[kind]))
      seq[kind].push(game.id)
    }
    for (const kind of KINDS) {
      const pool = BY_KIND[kind].map(m => m.id)
      const s = seq[kind]
      for (let i = 1; i < s.length; i += 1) assert.notEqual(s[i], s[i - 1], `seed ${seed} ${kind}: ${s[i]} twice in a row`)
      for (let b = 0; b + pool.length <= s.length; b += pool.length) {
        assert.deepEqual(s.slice(b, b + pool.length).sort(), [...pool].sort(), `seed ${seed} ${kind}: bag ${b / pool.length}`)
      }
    }
  }
})

test('bag over 200 seeds: 60 picks of one kind cover the pool and never repeat back to back', () => {
  for (const kind of KINDS) {
    const pool = BY_KIND[kind].map(m => m.id)
    for (let seed = 1; seed <= 200; seed += 1) {
      const seen = new Set()
      const rng = rngFrom(seed * 7 + 1)
      const bag = new MinigameBag()
      let prev = null
      for (let i = 0; i < 60; i += 1) {
        const id = bag.next(kind, rng).id
        seen.add(id)
        assert.notEqual(id, prev, `seed ${seed} ${kind} pick ${i}`)
        prev = id
      }
      assert.deepEqual([...seen].sort(), [...pool].sort(), `seed ${seed} ${kind}`)
    }
  }
})

test('mixed kinds at the engine odds over 200 seeds: no repeats, even across duels and consecutive battles', () => {
  let battles = 0, consecutive = 0
  for (let seed = 1; seed <= 200; seed += 1) {
    const rng = rngFrom(seed), bag = new MinigameBag(), randomInt = n => Math.floor(rng() * n)
    let prev = null
    for (let round = 0; round < 80; round += 1) {
      // Engine kind odds: each player's last landed space type, then engine pickMinigame (1/8 battle).
      const players = ['p1', 'p2', 'p3', 'p4'].map(id => ({id, lastSpace: SPACE_TYPES[randomInt(SPACE_TYPES.length)]}))
      const {kind} = enginePick(players, randomInt)
      const {game} = pickMinigame(kind, rng, bag)
      assert.notEqual(game.id, prev, `seed ${seed} round ${round}: ${game.id} twice in a row (${kind})`)
      assert.equal(game.kind, kind)
      if (kind === 'battle') {
        battles += 1
        if (BY_ID[prev]?.kind === 'battle') consecutive += 1
      }
      prev = game.id
      if (randomInt(3) === 0) assert.equal(bag.next('duel', rng).kind, 'duel')     // board duels do not reset `prev`
    }
  }
  assert.ok(battles > 1000 && consecutive > 50, `battles ${battles} consecutive ${consecutive}`)
})

for (const game of BY_KIND.battle) test(`${game.id}: battle pays the pot by the game's actual ranking`, () => {
  const ids = ['p1', 'p2', 'p3', 'p4']
  const frames = [{id: 'idle'}, {id: 'walkA'}, {id: 'walkB'}, {id: 'jump'}]
  const inst = game.create({width: 640, height: 360, speed: 1, rng: rngFrom(7), sfx: () => {}, bg: null,
    players: ids.map((id, i) => ({id, name: id, cpu: true, team: null, index: i, seat: i, frames})),
    input: {down: () => false, pressed: () => false}})
  let r = null
  for (let i = 0; i < 60 * (game.durationSec + 3) && !r; i += 1) r = inst.update(1 / 60)
  inst.dispose()
  assert.deepEqual([...r.ranking].sort(), ids, `${game.id} returns a full ranking`)
  let board
  for (let seed = 1; seed < 500 && !board; seed += 1) {
    const g = new BoardGame(loop(), {seed, players: ids, star: 'S', rounds: 3})
    let last
    for (let i = 0; i < 4; i += 1) { g.dispatch({type: 'roll'}); last = g.dispatch({type: 'end'}) }
    if (last[0].kind === 'battle') board = g
  }
  assert.ok(board, 'some seed produces a battle round')
  const events = board.dispatch({type: 'minigame-result', ranking: r.ranking, winners: r.winners})
  const pot = events.find(e => e.type === 'battle-pot')
  assert.ok(pot && pot.pot > 0)
  assert.deepEqual(pot.payout, battlePayout(pot.pot, r.ranking))
  assert.equal(events.find(e => e.type === 'minigame-result').kind, 'battle')
})

test('How-to-Play bottom bar taps: A: Start starts, B: Practice practises without also starting, elsewhere nothing', () => {
  const choose = (...taps) => {
    const input = new Input()
    for (const t of taps) input.pointer(t)
    const scene = {app: {input}, stageT: 1, humanSeats: () => [0]}
    return [MinigameScene.prototype.howtoChoice.call(scene), input.pressed(0, 'a')]
  }
  assert.deepEqual(choose({x: 230, y: 330}), ['start', false])
  assert.deepEqual(choose({x: 380, y: 330}), ['practice', false])
  assert.deepEqual(choose({x: 320, y: 120}), [null, false])
  assert.equal(howtoTap({x: 140, y: 318}), 'start')
  assert.equal(howtoTap({x: 499, y: 339}), 'practice')
  // Keyboard still works: P1 F starts, P1 Q practises.
  const input = new Input()
  input.fresh.add('0:back')
  assert.equal(MinigameScene.prototype.howtoChoice.call({app: {input}, stageT: 1, humanSeats: () => [0]}), 'practice')
})

test('board duels draw from the duel pool only (gradient-descent, tug-of-weights)', () => {
  const ids = new Set()
  for (let seed = 1; seed <= 200; seed += 1) {
    const rng = rngFrom(seed), bag = new MinigameBag()
    for (let i = 0; i < 5; i += 1) ids.add(bag.next('duel', rng).id)
  }
  assert.deepEqual([...ids].sort(), ['gradient-descent', 'tug-of-weights'])
})

test('C5 duel mapping: one winner wins (stake capped by loser coins), otherwise a tie with no coins', () => {
  const coins = {a: 30, b: 4}
  const of = id => coins[id]
  assert.deepEqual(duelOutcome(['a'], ['a', 'b'], 10, of), {winner: 'a', loser: 'b', amount: 4})
  assert.deepEqual(duelOutcome(['b'], ['a', 'b'], 10, of), {winner: 'b', loser: 'a', amount: 10})
  assert.deepEqual(duelOutcome(['a', 'b'], ['a', 'b'], 10, of), {winner: null, loser: null, amount: 0})
  assert.deepEqual(duelOutcome([], ['a', 'b'], 10, of), {winner: null, loser: null, amount: 0})
})

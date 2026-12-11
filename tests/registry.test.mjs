// Registry picker (round 3): MPDS shuffled bag per kind, board duels use the duel pool with the C5 mapping.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BY_KIND, KINDS, MinigameBag, pickMinigame} from '../src/minigames/registry.mjs'
import {rngFrom} from '../src/ui/util.mjs'
import {duelOutcome} from '../src/scenes/minigame.mjs'

const ROUNDS = 40

test('bag over 200 seeds: no back-to-back repeat when the pool has >= 2, every bag holds every game once', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const rng = rngFrom(seed)
    const bag = new MinigameBag()
    const seq = Object.fromEntries(KINDS.map(k => [k, []]))
    // Kinds interleave like a real game (random round kinds), so bags refill at different times.
    for (let i = 0; i < ROUNDS; i += 1) {
      const kind = KINDS[Math.floor(rng() * KINDS.length)]
      seq[kind].push(pickMinigame(kind, rng, bag).game.id)
    }
    for (const kind of KINDS) {
      const pool = BY_KIND[kind].map(m => m.id)
      const s = seq[kind]
      if (pool.length >= 2) {
        for (let i = 1; i < s.length; i += 1) assert.notEqual(s[i], s[i - 1], `seed ${seed} ${kind}: ${s[i]} twice in a row`)
      }
      for (let b = 0; b + pool.length <= s.length; b += pool.length) {
        assert.deepEqual(s.slice(b, b + pool.length).sort(), [...pool].sort(), `seed ${seed} ${kind}: bag ${b / pool.length}`)
      }
    }
  }
})

test('bag over 200 seeds: 60 picks of one kind cover the pool and never repeat back to back', () => {
  for (const kind of KINDS) {
    const pool = BY_KIND[kind].map(m => m.id)
    const seen = new Set()
    for (let seed = 1; seed <= 200; seed += 1) {
      const rng = rngFrom(seed * 7 + 1)
      const bag = new MinigameBag()
      let prev = null
      for (let i = 0; i < 60; i += 1) {
        const id = bag.next(kind, rng).id
        seen.add(id)
        if (pool.length >= 2) assert.notEqual(id, prev, `seed ${seed} ${kind} pick ${i}`)
        prev = id
      }
    }
    assert.deepEqual([...seen].sort(), [...pool].sort())
  }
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

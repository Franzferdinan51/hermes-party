// Minigame registry (owned by shell): the 14 minigames grouped by kind, and the MPDS-style shuffled-bag picker.
import tokenRush from './token-rush.mjs'
import contextOverflow from './context-overflow.mjs'
import rateLimitDash from './rate-limit-dash.mjs'
import mergeConflict from './merge-conflict.mjs'
import groundingCheck from './grounding-check.mjs'
import cacheEviction from './cache-eviction.mjs'
import jailbreakDodge from './jailbreak-dodge.mjs'
import gpuHeist from './gpu-heist.mjs'
import branchPrediction from './branch-prediction.mjs'
import pairProgramming from './pair-programming.mjs'
import allReduce from './all-reduce.mjs'
import benchmarkShootout from './benchmark-shootout.mjs'
import gradientDescent from './gradient-descent.mjs'
import tugOfWeights from './tug-of-weights.mjs'

export const KINDS = ['4way', '1v3', '2v2', 'battle', 'duel']

export const MINIGAMES = [
  tokenRush, contextOverflow, rateLimitDash, mergeConflict, groundingCheck, cacheEviction,
  jailbreakDodge, gpuHeist, branchPrediction,
  pairProgramming, allReduce,
  benchmarkShootout,
  gradientDescent, tugOfWeights,
]

export const BY_ID = Object.fromEntries(MINIGAMES.map(m => [m.id, m]))

export const BY_KIND = Object.fromEntries(KINDS.map(kind => [kind, MINIGAMES.filter(m => m.kind === kind)]))

export const KIND_LABEL = {'4way': '4-Player', '1v3': '1 vs 3', '2v2': '2 vs 2', battle: 'Battle', duel: 'Duel'}

/** HD-2D background of a minigame (C1): the game's backdrop and the How-to-Play preview picture. */
export const bgPath = id => `assets/bg/mg/${id}.png`

/**
 * MPDS-style picker: one seeded shuffled bag per kind. A game comes back only after the kind's whole pool was
 * played, and never twice in a row when the pool has 2 or more games (also across a bag refill).
 */
export class MinigameBag {
  constructor() { this.bags = {}; this.last = {} }

  next(kind, rng) {
    const k = BY_KIND[kind]?.length ? kind : '4way'
    const pool = BY_KIND[k]
    if (!this.bags[k]?.length) {
      const bag = [...pool]
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]]
      }
      // Refill: the last game of the previous bag must not open the new one.
      if (bag.length >= 2 && bag[0].id === this.last[k]) {
        const j = 1 + Math.floor(rng() * (bag.length - 1));
        [bag[0], bag[j]] = [bag[j], bag[0]]
      }
      this.bags[k] = bag
    }
    const game = this.bags[k].shift()
    this.last[k] = game.id
    return game
  }
}

/**
 * Seeded pick of a minigame of `kind` from `bag` (a MinigameBag).
 * Returns {game, slots, target}: `slots` are the roulette rows (the kind's whole pool, repeated up to 3 rows when
 * the pool is smaller), `target` the row index of the game won.
 */
export function pickMinigame(kind, rng, bag) {
  const game = bag.next(kind, rng)
  const pool = BY_KIND[game.kind]
  const slots = Array.from({length: Math.max(3, pool.length)}, (_, i) => pool[i % pool.length])
  const target = slots.indexOf(game)
  return {game, slots, target}
}

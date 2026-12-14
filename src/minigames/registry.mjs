// Minigame registry (owned by shell): the 22 minigames grouped by kind, and the MPDS-style shuffled-bag picker.
import tokenRush from './token-rush.mjs'
import contextOverflow from './context-overflow.mjs'
import rateLimitDash from './rate-limit-dash.mjs'
import mergeConflict from './merge-conflict.mjs'
import groundingCheck from './grounding-check.mjs'
import cacheEviction from './cache-eviction.mjs'
import scrollSquirm from './scroll-squirm.mjs'
import hexagonOlympus from './hexagon-olympus.mjs'
import dominoRush from './domino-rush.mjs'
import jailbreakDodge from './jailbreak-dodge.mjs'
import gpuHeist from './gpu-heist.mjs'
import branchPrediction from './branch-prediction.mjs'
import ambrosiaConveyor from './ambrosia-conveyor.mjs'
import clawOfZeus from './claw-of-zeus.mjs'
import pairProgramming from './pair-programming.mjs'
import allReduce from './all-reduce.mjs'
import chariotHockey from './chariot-hockey.mjs'
import chariotCoaster from './chariot-coaster.mjs'
import benchmarkShootout from './benchmark-shootout.mjs'
import hadesRoulette from './hades-roulette.mjs'
import gradientDescent from './gradient-descent.mjs'
import tugOfWeights from './tug-of-weights.mjs'

export const KINDS = ['4way', '1v3', '2v2', 'battle', 'duel']

export const MINIGAMES = [
  tokenRush, contextOverflow, rateLimitDash, mergeConflict, groundingCheck, cacheEviction,
  scrollSquirm, hexagonOlympus, dominoRush,
  jailbreakDodge, gpuHeist, branchPrediction, ambrosiaConveyor, clawOfZeus,
  pairProgramming, allReduce, chariotHockey, chariotCoaster,
  benchmarkShootout, hadesRoulette,
  gradientDescent, tugOfWeights,
]

export const BY_ID = Object.fromEntries(MINIGAMES.map(m => [m.id, m]))

export const BY_KIND = Object.fromEntries(KINDS.map(kind => [kind, MINIGAMES.filter(m => m.kind === kind)]))

// 보드 결투는 전용 2종 + 1v1 링아웃 난투 2종(4종 풀)을 셔플해 후반 결투 반복을 막는다.
export const DUEL_POOL = [...BY_KIND.duel, contextOverflow, cacheEviction]

export const KIND_LABEL = {'4way': '4-Player', '1v3': '1 vs 3', '2v2': '2 vs 2', battle: 'Battle', duel: 'Duel'}

/** HD-2D background of a minigame (C1): the game's backdrop and the How-to-Play preview picture. */
export const bgPath = id => `assets/bg/mg/${id}.png`

/**
 * MPDS-style picker: one seeded shuffled bag per kind. A game comes back only after the kind's whole pool was
 * played, and never twice in a row when the pool has 2 or more games (also across a bag refill).
 * The same minigame never plays twice in a row across kinds either: `prev` is the last round minigame, and a
 * future single-game pool would play a 4way game instead, chosen at random apart from `prev`
 * and the 4way bag's next game (the 4way bag itself is not drawn from, so its order stays intact). The caller keeps
 * the round's kind (a battle stays a battle: pot + ranking payout; every 4way game returns a full ranking).
 * Duels use their own pool and do not count as the last round minigame.
 */
export class MinigameBag {
  constructor() { this.bags = {}; this.last = {}; this.prev = null; this.duelBag = []; this.lastDuel = null }

  nextDuel(rng) {
    if (!this.duelBag.length) {
      const bag = [...DUEL_POOL]
      for (let i = bag.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]]
      }
      if (bag.length >= 2 && bag[0].id === this.lastDuel) {
        const j = 1 + Math.floor(rng() * (bag.length - 1));
        [bag[0], bag[j]] = [bag[j], bag[0]]
      }
      this.duelBag = bag
    }
    const game = this.duelBag.shift()
    this.lastDuel = game.id
    return game
  }

  next(kind, rng) {
    const k = BY_KIND[kind]?.length ? kind : '4way'
    const game = k !== 'duel' && BY_KIND[k].length === 1 && BY_KIND[k][0].id === this.prev
      ? this.fallback(rng) : this.draw(k, rng)
    if (k !== 'duel') this.prev = game.id
    return game
  }

  /** A 4way game that is neither the last round minigame nor the next one the 4way bag will hand out. */
  fallback(rng) {
    if (!this.bags['4way']?.length) this.refill('4way', rng)
    const upcoming = this.bags['4way'][0].id
    const pool = BY_KIND['4way'].filter(m => m.id !== this.prev && m.id !== upcoming)
    return pool[Math.floor(rng() * pool.length)]
  }

  draw(k, rng) {
    if (!this.bags[k]?.length) this.refill(k, rng)
    const game = this.bags[k].shift()
    this.last[k] = game.id
    return game
  }

  refill(k, rng) {
    const bag = [...BY_KIND[k]]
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
}

/**
 * Seeded pick of a minigame of `kind` from `bag` (a MinigameBag).
 * Returns {game, slots, target}: `slots` are the roulette rows (the pool the game came from, repeated up to 3 rows
 * when it is smaller), `target` the row index of the game won.
 */
export function pickMinigame(kind, rng, bag) {
  const game = bag.next(kind, rng)
  const pool = BY_KIND[game.kind]
  const slots = Array.from({length: Math.max(3, pool.length)}, (_, i) => pool[i % pool.length])
  const target = slots.indexOf(game)
  return {game, slots, target}
}

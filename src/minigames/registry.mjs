// Minigame registry (owned by shell): exactly the 8 spec ids, grouped by kind.
import tokenRush from './token-rush.mjs'
import contextOverflow from './context-overflow.mjs'
import rateLimitDash from './rate-limit-dash.mjs'
import mergeConflict from './merge-conflict.mjs'
import jailbreakDodge from './jailbreak-dodge.mjs'
import gpuHeist from './gpu-heist.mjs'
import pairProgramming from './pair-programming.mjs'
import benchmarkShootout from './benchmark-shootout.mjs'

export const KINDS = ['4way', '1v3', '2v2', 'battle']

export const MINIGAMES = [
  tokenRush, contextOverflow, rateLimitDash, mergeConflict,
  jailbreakDodge, gpuHeist,
  pairProgramming,
  benchmarkShootout,
]

export const BY_ID = Object.fromEntries(MINIGAMES.map(m => [m.id, m]))

export const BY_KIND = Object.fromEntries(KINDS.map(kind => [kind, MINIGAMES.filter(m => m.kind === kind)]))

export const KIND_LABEL = {'4way': '4-Player', '1v3': '1 vs 3', '2v2': '2 vs 2', battle: 'Battle'}

/**
 * Seeded pick of a minigame of `kind`, avoiding the most recently played ones when possible.
 * Returns {game, slots, target}: `slots` are the 3-4 titles shown on the roulette, `target` the slot index won.
 */
export function pickMinigame(kind, rng, recent = []) {
  const pool = BY_KIND[kind] ?? BY_KIND['4way']
  const fresh = pool.filter(m => !recent.slice(-Math.max(0, pool.length - 1)).includes(m.id))
  const choices = fresh.length ? fresh : pool
  const game = choices[Math.min(choices.length - 1, Math.floor(rng() * choices.length))]
  // 3-4 roulette slots of the right kind: the kind's games, repeated in order when the kind has fewer.
  const count = Math.max(3, Math.min(4, pool.length))
  const slots = Array.from({length: count}, (_, i) => pool[i % pool.length])
  const target = slots.indexOf(game)
  return {game, slots, target}
}

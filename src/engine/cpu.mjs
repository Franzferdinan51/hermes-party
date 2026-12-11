/** Pure CPU policy for the Hermes Party board engine. */

import {DUEL_STAKES, STAR_PRICE} from './engine.mjs'

function pickRandom(list, rng) {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

function byStanding(a, b) {
  return b.stars - a.stars || b.coins - a.coins
}

/**
 * Next legal action for the active CPU player, or null when the engine waits on something a
 * CPU does not decide here (`minigame` / `duel-result` results, finished `results`).
 * `state` is `game.state`; `rng` is a seeded () => [0,1) used only to break ties.
 */
export function chooseAction(state, rng = Math.random) {
  const me = state.players.find(player => player.id === state.active)
  const enabled = state.options.filter(option => option.enabled)
  switch (state.phase) {
    case 'roll': {
      const items = state.usableItems
      // A golden pipe only pays off when the star can be bought right after warping.
      if (items.includes('golden-pipe') && me.coins >= STAR_PRICE && state.starDistance !== 1) {
        return {type: 'use-item', item: 'golden-pipe'}
      }
      const dice = ['triple-dice', 'double-dice'].find(item => items.includes(item))
      if (dice && (state.starDistance === null || state.starDistance > 10)) return {type: 'use-item', item: dice}
      return {type: 'roll'}
    }
    case 'branch': {
      const rich = enabled.filter(option => me.coins - option.cost >= STAR_PRICE)
      const pool = rich.length ? rich : enabled.filter(option => option.cost === 0)
      const best = Math.min(...pool.map(option => option.starDistance ?? Infinity))
      const choice = pickRandom(pool.filter(option => (option.starDistance ?? Infinity) === best), rng)
      return {type: 'choose', option: choice.id}
    }
    case 'star':
      return {type: 'choose', option: enabled.some(option => option.id === 'buy') ? 'buy' : 'skip'}
    case 'event': {
      const paid = enabled.filter(option => option.cost > 0 && me.coins - option.cost >= 10)
      const free = enabled.filter(option => option.cost === 0)
      return {type: 'choose', option: pickRandom(paid.length ? paid : free, rng).id}
    }
    case 'friend': {
      // Help the player who is the least threat.
      const others = state.players.filter(player => enabled.some(option => option.id === player.id))
      return {type: 'choose', option: [...others].sort(byStanding).at(-1).id}
    }
    case 'duel': {
      // Challenge the richest rival; stake high only when both can cover it.
      const others = state.players.filter(player => enabled.some(option => option.id === player.id))
      const rival = [...others].sort((a, b) => b.coins - a.coins || byStanding(a, b))[0]
      const high = DUEL_STAKES.at(-1)
      const stake = rival.coins >= high && me.coins >= high ? high : DUEL_STAKES[0]
      return {type: 'choose', option: rival.id, stake}
    }
    case 'end':
      return {type: 'end'}
    default:
      return null
  }
}

/** Random but legal minigame result for simulations: shuffled ranking, winners per kind/teams. */
export function randomMinigameResult(pending, playerIds, rng = Math.random) {
  const ranking = [...playerIds]
  for (let i = ranking.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[ranking[i], ranking[j]] = [ranking[j], ranking[i]]
  }
  let winners
  if (pending.teams) {
    const side = rng() < 0.5 ? pending.teams.A : pending.teams.B
    winners = [...side]
    ranking.splice(0, ranking.length, ...side, ...ranking.filter(id => !side.includes(id)))
  } else if (pending.kind === 'battle') {
    winners = ranking.slice(0, 2)
  } else {
    winners = [ranking[0]]
  }
  return {type: 'minigame-result', ranking, winners}
}

/** Seeded 0..1 generator (mulberry32) for CPU tie-breaks and simulations. */
export function seededRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Pure CPU policy for the Hermes Party board engine. */

import {DUEL_STAKES, SHOP_PRICES, STAR_PRICE} from './engine.mjs'

function pickRandom(list, rng) {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
}

function byStanding(a, b) {
  return b.stars - a.stars || b.coins - a.coins
}

// A random draw from a rival's bag is worth its average price, not its best item's price.
function bagValue(player) {
  if (!player.items.length) return 0
  return player.items.reduce((sum, item) => sum + SHOP_PRICES[item], 0) / player.items.length
}

function shopChoice(state, me, enabled, rivals) {
  if (state.round === state.rounds) return 'leave' // No more item turns.
  const far = state.starDistance === null || state.starDistance > 10
  const reserve = !far || me.coins >= STAR_PRICE ? STAR_PRICE : 5
  const canBuy = item => enabled.some(o => o.id === item && me.coins - o.cost >= reserve) && !me.items.includes(item)
  if (far && canBuy('golden-pipe') && me.coins >= STAR_PRICE + SHOP_PRICES['golden-pipe']) return 'golden-pipe'
  if (far && rivals.length && canBuy('warp-swap')) return 'warp-swap'
  if (canBuy('steal-item') && rivals.some(p => bagValue(p) >= SHOP_PRICES['steal-item'])) return 'steal-item'
  if (far && canBuy('triple-dice')) return 'triple-dice'
  if (rivals.length && canBuy('cursed-dice')) return 'cursed-dice'
  if (rivals.length && canBuy('trap-hex')) return 'trap-hex'
  return canBuy('double-dice') ? 'double-dice' : 'leave'
}

/**
 * Next legal action for the active CPU player, or null when the engine waits on something a
 * CPU does not decide here (`minigame` / `duel-result` results, finished `results`).
 * `state` is `game.state`; `rng` is a seeded () => [0,1) used only to break ties.
 */
export function chooseAction(state, rng = seededRng(1)) {
  const me = state.players.find(player => player.id === state.active)
  const enabled = state.options.filter(option => option.enabled)
  const rivals = state.players.filter(player => player !== me)
  switch (state.phase) {
    case 'roll': {
      const items = state.usableItems
      // A golden pipe only pays off when the star can be bought right after warping.
      if (items.includes('golden-pipe') && me.coins >= STAR_PRICE && state.starDistance !== 1) {
        return {type: 'use-item', item: 'golden-pipe'}
      }
      if (items.includes('warp-swap') && rivals.length && (state.starDistance === null || state.starDistance > 8)) {
        return {type: 'use-item', item: 'warp-swap'}
      }
      if (items.includes('cursed-dice') && rivals.length) {
        return {type: 'use-item', item: 'cursed-dice'}
      }
      const steal = items.includes('steal-item')
      if (steal && rivals.some(p => bagValue(p) >= SHOP_PRICES['triple-dice'])) {
        return {type: 'use-item', item: 'steal-item'}
      }
      const dice = ['triple-dice', 'double-dice'].find(item => items.includes(item))
      if (dice && (state.starDistance === null || state.starDistance > 6 || state.round === state.rounds)) {
        return {type: 'use-item', item: dice}
      }
      if (steal) return {type: 'use-item', item: 'steal-item'}
      if (items.includes('trap-hex') && rivals.length) return {type: 'use-item', item: 'trap-hex'}
      return {type: 'roll'}
    }
    case 'shop':
      return {type: 'choose', option: shopChoice(state, me, enabled, rivals)}
    case 'steal-item': {
      const targets = rivals.filter(p => enabled.some(o => o.id === p.id))
      targets.sort((a, b) => bagValue(b) - bagValue(a) || byStanding(a, b))
      return {type: 'choose', option: targets[0].id}
    }
    case 'cursed-dice': {
      // 별에 가장 가까우면서 순위가 높은 라이벌의 발목을 잡는다.
      const byId = new Map(rivals.map(p => [p.id, p]))
      const best = [...enabled].sort((a, b) =>
        (a.starDistance ?? 99) - (b.starDistance ?? 99) || byStanding(byId.get(a.id), byId.get(b.id)))[0]
      return {type: 'choose', option: best.id}
    }
    case 'warp-swap': {
      const best = [...enabled].sort((a, b) => (a.starDistance ?? 99) - (b.starDistance ?? 99))[0]
      return {type: 'choose', option: best.id}
    }
    case 'trap-place': {
      const best = enabled.sort((a, b) => b.rivalsInRange - a.rivalsInRange || b.steps - a.steps)[0]
      return {type: 'choose', option: best.id}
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
      // Challenge the richest or leading rival; stake a Star when behind or tied in late game, else coins.
      const others = state.players.filter(player => enabled.some(option => option.id === player.id))
      const rival = [...others].sort((a, b) => byStanding(a, b) || b.coins - a.coins)[0]
      const opt = enabled.find(o => o.id === rival.id)
      const stakes = opt?.stakes ?? DUEL_STAKES
      if (stakes.includes('star') && rival.stars >= me.stars) {
        return {type: 'choose', option: rival.id, stake: 'star'}
      }
      const coins = stakes.filter(s => typeof s === 'number')
      const high = coins.at(-1) ?? 10
      const low = coins[0] ?? 10
      const stake = rival.coins >= high && me.coins >= high ? high : low
      return {type: 'choose', option: rival.id, stake}
    }
    case 'end':
      return {type: 'end'}
    default:
      return null
  }
}

/** Random but legal minigame result for simulations: shuffled ranking, winners per kind/teams. */
export function randomMinigameResult(pending, playerIds, rng = seededRng(1)) {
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

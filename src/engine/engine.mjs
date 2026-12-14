/** Deterministic Mario Party DS rules for a data-driven Hermes Party board. */

import {EVENT_GAMES} from './boards/olympus.mjs'

export const ROUND_OPTIONS = Object.freeze([5, 10, 15, 20])
export const BONUS_MODES = Object.freeze(['classic', 'party', 'off'])
export const START_COIN_OPTIONS = Object.freeze([10, 20, 30])
export const DEFAULT_RULES = Object.freeze({rounds: 10, bonusStars: 'classic', startCoins: 10})
export const STARTING_COINS = DEFAULT_RULES.startCoins
export const STAR_PRICE = 20
export const COIN_CAP = 999
export const ITEM_CAP = 3
export const ITEMS = ['double-dice', 'triple-dice', 'steal-item', 'trap-hex', 'cursed-dice', 'warp-swap', 'golden-pipe']
export const SHOP_PRICES = {'double-dice': 6, 'triple-dice': 12, 'steal-item': 8, 'trap-hex': 8,
  'cursed-dice': 7, 'warp-swap': 12, 'golden-pipe': 18}
export const SPACE_TYPES = ['start', 'blue', 'red', 'star', 'item', 'friend', 'duel', 'event']
export const DUEL_STAKES = [10, 20, 'star']
export const FRIEND_BONUS = 5
export const MINIGAME_REWARD = 10

const DEFAULT_PLAYERS = ['p1', 'p2', 'p3', 'p4']
const DICE_COUNT = {'double-dice': 2, 'triple-dice': 3}
const ITEM_WEIGHTS = [['double-dice', 5], ['triple-dice', 3], ['steal-item', 2], ['trap-hex', 3],
  ['cursed-dice', 3], ['warp-swap', 2], ['golden-pipe', 2]]
const SHOP_MIN = Math.min(...Object.values(SHOP_PRICES))
const BLUE_ISH = new Set(['blue', 'star', 'item', 'start'])
const GREEN_ISH = new Set(['friend', 'duel', 'event'])

function requireRule(condition, message) {
  if (!condition) throw new Error(message)
}

function isId(value) {
  return typeof value === 'string' && value.length > 0
}

function nonnegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function effectList(effect) {
  if (effect === undefined) return []
  return Array.isArray(effect) ? effect : [effect]
}

/**
 * Effective type of a space at landing time (MPDS duel rule). Before the Final 5 Frenzy there are no
 * duels: `duel` spaces act as `friend`. From the frenzy round on, `friend` spaces act as `duel`.
 * Accepts a space object (`{type}`) or a type string; pass `state.frenzy` as `frenzy`.
 */
export function effectiveType(space, frenzy) {
  const type = typeof space === 'string' ? space : space.type
  if (type === 'duel' && !frenzy) return 'friend'
  if (type === 'friend' && frenzy) return 'duel'
  return type
}

/** Minigame colour of a landed space type: blue-ish, red, or green-ish resolved by a seeded coin flip. */
export function spaceColor(type, randomInt) {
  if (type === 'red') return 'red'
  if (GREEN_ISH.has(type)) return randomInt(2) === 0 ? 'blue' : 'red'
  requireRule(BLUE_ISH.has(type), `Unknown space type: ${type}`)
  return 'blue'
}

/**
 * MPDS minigame pick from each player's last landed space type (turn order).
 * Returns {kind, teams, colors}; teams is {A, B} for 1v3 (A = the solo side) and 2v2, else null.
 */
export function pickMinigame(players, randomInt) {
  const colors = {}
  for (const player of players) colors[player.id] = spaceColor(player.lastSpace ?? 'start', randomInt)
  const ids = players.map(player => player.id)
  if (ids.length < 4) return {kind: '4way', teams: null, colors}
  const roll = randomInt(8)
  if (roll === 0) return {kind: 'battle', teams: null, colors}
  if (roll === 1 || roll === 2) return {kind: '4way', teams: null, colors}
  const blue = ids.filter(id => colors[id] === 'blue')
  const red = ids.filter(id => colors[id] === 'red')
  if (blue.length === 0 || red.length === 0) return {kind: '4way', teams: null, colors}
  if (blue.length === 2) return {kind: '2v2', teams: {A: blue, B: red}, colors}
  const [solo, three] = blue.length === 1 ? [blue, red] : [red, blue]
  return {kind: '1v3', teams: {A: solo, B: three}, colors}
}

/** Battle pot split: 70% to 1st, 30% (rounded down) to 2nd, remainder to 1st. */
export function battlePayout(pot, ranking) {
  if (ranking.length < 2) return {[ranking[0]]: pot}
  const second = Math.floor((pot * 3) / 10)
  return {[ranking[0]]: pot - second, [ranking[1]]: second}
}

/** Standings by stars then coins; tied players share a rank; ties keep input (turn) order. */
export function rankStandings(players) {
  const rows = players.map(({id, stars, coins}) => ({id, stars, coins}))
  const sorted = [...rows].sort((a, b) => b.stars - a.stars || b.coins - a.coins)
  return sorted.map(row => ({
    ...row,
    rank: 1 + rows.filter(other => other.stars > row.stars ||
      (other.stars === row.stars && other.coins > row.coins)).length,
  }))
}

const BONUS_STARS = [
  {kind: 'minigame', title: 'Minigame Star', stat: 'minigameCoins'},
  {kind: 'coin', title: 'Coin Star', stat: 'maxCoins'},
  {kind: 'happening', title: 'Happening Star', stat: 'happenings'},
  {kind: 'running', title: 'Running Star', stat: 'steps'},
  {kind: 'item', title: 'Item Star', stat: 'itemsUsed'},
  {kind: 'unlucky', title: 'Unlucky Star', stat: 'redSpaces'},
]

/** MPDS bonus stars from player stats; every tied leader receives the star. */
export function bonusStars(players, mode = DEFAULT_RULES.bonusStars, rounds = DEFAULT_RULES.rounds) {
  if (mode === 'off') return []
  const count = mode === 'party' ? BONUS_STARS.length : rounds === 5 ? 2 : 3
  const awards = BONUS_STARS.slice(0, count)
  return awards.map(({kind, title, stat}) => {
    const value = Math.max(...players.map(player => player.stats[stat]))
    return {kind, title, value, players: players.filter(p => p.stats[stat] === value).map(p => p.id)}
  })
}

function validateEffects(effect, spaces) {
  for (const entry of effectList(effect)) {
    requireRule(entry && typeof entry === 'object', 'Board effects must be objects')
    switch (entry.type) {
      case 'coins':
        requireRule(Number.isSafeInteger(entry.amount), 'A coin effect needs an integer amount')
        break
      case 'toll':
        requireRule(nonnegativeInteger(entry.amount), 'A toll needs a nonnegative integer amount')
        break
      case 'item':
        requireRule(ITEMS.includes(entry.item), `Unknown board item: ${entry.item}`)
        break
      case 'warp':
        requireRule(spaces.has(entry.to), `Unknown warp destination: ${entry.to}`)
        break
      case 'swap-coins':
        break
      default:
        throw new Error(`Unknown board effect: ${entry.type}`)
    }
  }
}

function validateEncounter(event, spaces) {
  requireRule(event && isId(event.id) && isId(event.title), 'An encounter needs an ID and title')
  requireRule(Array.isArray(event.lines) && event.lines.every(line =>
    line && isId(line.speaker) && typeof line.text === 'string'), 'An encounter needs dialogue lines')
  validateEffects(event.effect, spaces)
  if (event.choices === undefined) return
  requireRule(Array.isArray(event.choices) && event.choices.length > 0, 'Encounter choices must be nonempty')
  const ids = new Set()
  for (const choice of event.choices) {
    requireRule(choice && isId(choice.id) && isId(choice.label), 'A choice needs an ID and label')
    requireRule(!ids.has(choice.id), `Duplicate encounter choice: ${choice.id}`)
    requireRule(nonnegativeInteger(choice.cost ?? 0), 'An encounter choice needs a nonnegative cost')
    validateEffects(choice.effect, spaces)
    ids.add(choice.id)
  }
  requireRule(event.choices.some(choice => (choice.cost ?? 0) === 0),
    `Encounter ${event.id} needs a free choice`)
}

function readBoard(board) {
  requireRule(board && Array.isArray(board.spaces), 'A board needs spaces')
  const spaces = new Map()
  for (const space of board.spaces) {
    requireRule(space && isId(space.id), 'Each space needs an ID')
    requireRule(!spaces.has(space.id), `Duplicate space: ${space.id}`)
    requireRule(SPACE_TYPES.includes(space.type) && Number.isFinite(space.x) && Number.isFinite(space.y),
      `Invalid coordinates or type for space ${space.id}`)
    spaces.set(space.id, space)
  }
  requireRule(spaces.has(board.start), 'The board needs a valid start space')
  requireRule(Array.isArray(board.starSpots) && board.starSpots.length > 0 &&
    board.starSpots.every(id => spaces.has(id)), 'The board has an invalid star spot')
  requireRule(new Set(board.starSpots).size === board.starSpots.length, 'Duplicate star spot')
  const events = board.events ?? []
  requireRule(Array.isArray(events), 'Board events must be a list')
  for (const event of events) validateEncounter(event, spaces)
  for (const space of spaces.values()) {
    requireRule(Array.isArray(space.next) && space.next.length > 0, `No exit from space ${space.id}`)
    const exits = new Set()
    space.next = space.next.map(value => {
      const edge = typeof value === 'string' ? {to: value} : value
      requireRule(edge && spaces.has(edge.to), `Invalid exit from space ${space.id}`)
      requireRule(!exits.has(edge.to), `Duplicate exit from ${space.id} to ${edge.to}`)
      requireRule(nonnegativeInteger(edge.cost ?? 0), 'A branch cost must be a nonnegative integer')
      const label = edge.label ?? spaces.get(edge.to).label ?? edge.to
      requireRule(isId(label), 'A branch label must be a nonempty string')
      exits.add(edge.to)
      return {to: edge.to, label, cost: edge.cost ?? 0}
    })
    requireRule(space.next.some(edge => edge.cost === 0), `Space ${space.id} needs a free exit`)
    if (space.event !== undefined) validateEncounter(space.event, spaces)
    if (space.type === 'event') {
      requireRule(space.event !== undefined || events.length > 0, `Event space ${space.id} has no encounter`)
    }
  }
  // A cycle entirely made of shops could keep a roll moving forever without spending a step.
  const visiting = new Set()
  const checked = new Set()
  function checkShops(space) {
    if (!space.shop || checked.has(space.id)) return
    requireRule(!visiting.has(space.id), 'Zero-step shop cycle')
    visiting.add(space.id)
    for (const edge of space.next) checkShops(spaces.get(edge.to))
    visiting.delete(space.id)
    checked.add(space.id)
  }
  for (const space of spaces.values()) checkShops(space)

  const predecessors = new Map([...spaces.keys()].map(id => [id, []]))
  for (const space of spaces.values()) {
    for (const edge of space.next) predecessors.get(edge.to).push({from: space.id, cost: edge.cost})
  }
  for (const id of board.starSpots) {
    requireRule(predecessors.get(id).some(edge => edge.cost === 0), `Star spot ${id} needs a free entry`)
  }
  return {spaces, predecessors, events}
}

export class BoardGame {
  #spaces
  #predecessors
  #events
  #eventGames
  #starSpots
  #players
  #rounds
  #bonusMode
  #frenzyRound
  #frenzy = false
  #seed
  #round = 1
  #activeIndex = 0
  #phase = 'roll'
  #remaining = 0
  #star
  #starDistance = new Map()
  #encounter = null
  #stock = []
  #start
  #traps = new Map()
  #armedItem = null
  #usedItem = false
  #pending = null
  #dice = []
  #standings = []
  #bonusStars = []
  #trace = []

  constructor(board, {seed = 1, rounds = DEFAULT_RULES.rounds, bonusStars = DEFAULT_RULES.bonusStars,
    startCoins = STARTING_COINS, players = DEFAULT_PLAYERS, start, starts = {}, star, coins = {}, items = {}} = {}) {
    requireRule(Number.isSafeInteger(seed), 'The seed must be an integer')
    requireRule(Number.isSafeInteger(rounds) && rounds > 0, 'Round count must be a positive integer')
    requireRule(BONUS_MODES.includes(bonusStars), 'Invalid bonusStars mode')
    requireRule(START_COIN_OPTIONS.includes(startCoins), 'Invalid startCoins amount')
    requireRule(Array.isArray(players) && players.length > 0 && players.length <= 4 && players.every(isId) &&
      new Set(players).size === players.length, 'Players need 1-4 distinct IDs')
    const source = structuredClone(board)
    const {spaces, predecessors, events} = readBoard(source)
    this.#spaces = spaces
    this.#predecessors = predecessors
    this.#events = events
    this.#eventGames = source.eventGames ?? EVENT_GAMES
    requireRule(Array.isArray(this.#eventGames) && this.#eventGames.length && this.#eventGames.every(isId),
      'A board needs valid event games')
    this.#starSpots = source.starSpots
    this.#start = source.start
    this.#seed = seed >>> 0
    const startingSpace = start === undefined ? source.start : start
    requireRule(this.#spaces.has(startingSpace), `Unknown starting space: ${startingSpace}`)
    const startingSpaces = this.#perPlayer(starts, players, 'Starts', value => this.#spaces.has(value))
    const startingCoins = this.#perPlayer(coins, players, 'Coins', nonnegativeInteger)
    const startingItems = this.#perPlayer(items, players, 'Items', list => Array.isArray(list) &&
      list.length <= ITEM_CAP && list.every(item => ITEMS.includes(item)))
    this.#players = players.map(id => {
      const balance = Math.min(COIN_CAP, startingCoins.get(id) ?? startCoins)
      return {id, space: startingSpaces.get(id) ?? startingSpace, coins: balance, stars: 0,
        items: [...(startingItems.get(id) ?? [])], cursed: false,
        lastSpace: null, stats: {minigameCoins: 0, maxCoins: balance, happenings: 0, steps: 0, itemsUsed: 0,
          redSpaces: 0, starsBought: 0, minigamesWon: 0, duelsWon: 0, trapsTriggered: 0}}
    })
    this.#rounds = rounds
    this.#bonusMode = bonusStars
    // 일반 경기는 마지막 5턴, Quick은 마지막 2턴에 프렌지를 적용한다.
    this.#frenzyRound = rounds >= 10 ? rounds - 4 : Math.max(2, rounds - 1)
    if (star === undefined) {
      this.#setStar(this.#starSpots[this.#randomInt(this.#starSpots.length)])
    } else {
      requireRule(this.#starSpots.includes(star), `Unknown star spot: ${star}`)
      this.#setStar(star)
    }
  }

  #perPlayer(map, players, name, valid) {
    requireRule(map && typeof map === 'object' &&
      [Object.prototype, null].includes(Object.getPrototypeOf(map)), `${name} must map player IDs to values`)
    const result = new Map()
    for (const id of Reflect.ownKeys(map)) {
      requireRule(players.includes(id), `Unknown player in ${name}: ${String(id)}`)
      requireRule(valid(map[id]), `Invalid ${name} value for ${String(id)}`)
      result.set(id, map[id])
    }
    return result
  }

  get #player() {
    return this.#players[this.#activeIndex]
  }

  get state() {
    const encounter = this.#encounter
    const player = this.#player
    return structuredClone({
      phase: this.#phase,
      round: this.#round,
      rounds: this.#rounds,
      frenzy: this.#frenzy,
      frenzyRound: this.#frenzyRound,
      active: player.id,
      order: this.#players.map(p => p.id),
      players: this.#players,
      remaining: this.#remaining,
      star: this.#star,
      traps: Object.fromEntries(this.#traps),
      starDistance: this.#starDistance.get(player.space) ?? null,
      options: this.#options().map(({edge, effect, ...option}) => option),
      usableItems: this.#phase === 'roll' && !this.#usedItem ? this.#usableItems() : [],
      encounter: encounter ? {id: encounter.id, title: encounter.title, lines: encounter.lines,
        space: player.space, game: encounter.game, gameSeed: encounter.gameSeed} : null,
      dice: this.#dice,
      armedItem: this.#armedItem,
      pending: this.#pending,
      winners: this.#standings.filter(row => row.rank === 1).map(row => row.id),
      standings: this.#standings,
      bonusStars: this.#bonusStars,
    })
  }

  /** Replay on a game constructed with the same board and setup by dispatching each entry's action. */
  get trace() {
    return structuredClone(this.#trace)
  }

  dispatch(action) {
    requireRule(action && typeof action === 'object', 'Provide a board action')
    const events = []
    let accepted
    switch (action.type) {
      case 'roll':
        requireRule(this.#phase === 'roll', 'You can only roll on your roll phase')
        accepted = {type: 'roll'}
        this.#roll(events)
        break
      case 'use-item': {
        const item = action.item
        requireRule(this.#phase === 'roll' && !this.#usedItem, 'You cannot use an item now')
        requireRule(this.#usableItems().includes(item), 'Item is not available')
        accepted = {type: 'use-item', item}
        this.#useItem(item, events)
        break
      }
      case 'shop-buy':
      case 'choose': {
        const buy = action.type === 'shop-buy'
        if (buy) requireRule(this.#phase === 'shop' && this.#stock.includes(action.item), 'Invalid shop purchase')
        const id = buy ? action.item : action.option
        const option = this.#options().find(candidate => candidate.id === id)
        requireRule(option && option.enabled, 'Choice is unavailable')
        accepted = buy ? {type: 'shop-buy', item: id} : {type: 'choose', option: id}
        if (this.#phase === 'duel') {
          const allowed = option.stakes ?? DUEL_STAKES
          requireRule(allowed.includes(action.stake), `A duel stake must be one of ${allowed}`)
          accepted.stake = action.stake
        }
        this.#choose(option, accepted, events)
        break
      }
      case 'event-result': {
        requireRule(this.#phase === 'event', 'No event is waiting for a result')
        const {coinsDelta = 0, item, warpTo, swapCoins = false, label} = action
        requireRule(Number.isInteger(coinsDelta), 'An event needs an integer coin delta')
        requireRule(item == null || item === 'random' || ITEMS.includes(item), 'Unknown event item')
        requireRule(warpTo == null || this.#spaces.has(warpTo), 'Unknown event warp destination')
        requireRule(typeof swapCoins === 'boolean', 'Invalid event swapCoins flag')
        requireRule(label == null || typeof label === 'string', 'Invalid event label')
        accepted = {type: 'event-result', coinsDelta: Math.max(-15, Math.min(25, coinsDelta))}
        if (item != null) accepted.item = item
        if (warpTo != null) accepted.warpTo = warpTo
        if (swapCoins) accepted.swapCoins = true
        if (label != null) accepted.label = label
        this.#eventResult(accepted, events)
        break
      }
      case 'duel-result': {
        requireRule(this.#phase === 'duel-result', 'No duel is waiting for a result')
        const {player, rival} = this.#pending
        requireRule(action.winner === null || [player, rival].includes(action.winner),
          'The duel winner must be a duelist or null')
        accepted = {type: 'duel-result', winner: action.winner}
        this.#duelResult(action.winner, events)
        break
      }
      case 'minigame-result': {
        requireRule(this.#phase === 'minigame', 'No minigame is waiting for a result')
        const ids = this.#players.map(p => p.id)
        const {ranking, winners} = action
        requireRule(Array.isArray(ranking) && ranking.length === ids.length &&
          new Set(ranking).size === ids.length && ranking.every(id => ids.includes(id)),
        'The ranking must list every player once')
        requireRule(Array.isArray(winners) && new Set(winners).size === winners.length &&
          winners.every(id => ids.includes(id)), 'Winners must be distinct players')
        accepted = {type: 'minigame-result', ranking: [...ranking], winners: [...winners]}
        this.#minigameResult(accepted, events)
        break
      }
      case 'end':
        requireRule(this.#phase === 'end', 'You can only end a completed turn')
        accepted = {type: 'end'}
        this.#end(events)
        break
      default:
        throw new Error(`Unknown board action: ${action.type}`)
    }
    this.#trace.push({action: accepted, events: structuredClone(events)})
    return events
  }

  #randomInt(limit) {
    this.#seed = (Math.imul(this.#seed, 1664525) + 1013904223) >>> 0
    return Math.floor((this.#seed / 2 ** 32) * limit)
  }

  #setStar(id) {
    this.#star = id
    this.#starDistance = this.#distances(id, {reverse: true})
  }

  // 0–1 BFS: entering a shop is free even when measuring a route backwards from the star.
  #distances(origin, {reverse = false, limit = Infinity} = {}) {
    const distances = new Map([[origin, 0]])
    const queue = [origin]
    while (queue.length) {
      const at = queue.shift()
      const edges = reverse ? this.#predecessors.get(at) : this.#spaces.get(at).next
      for (const edge of edges) {
        const next = reverse ? edge.from : edge.to
        const step = this.#spaces.get(reverse ? at : next).shop ? 0 : 1
        const distance = distances.get(at) + step
        if (distance > limit || distance >= (distances.get(next) ?? Infinity)) continue
        distances.set(next, distance)
        if (step) queue.push(next)
        else queue.unshift(next)
      }
    }
    return distances
  }

  #trapOptions() {
    const options = []
    for (const [id, steps] of this.#distances(this.#player.space, {limit: 3})) {
      const space = this.#spaces.get(id)
      if (space.shop || id === this.#start || space.type === 'start' || space.type === 'star' ||
          this.#starSpots.includes(id) || this.#traps.has(id)) continue
      options.push({id, label: id, steps, cost: 0, enabled: true})
    }
    return options
  }

  #usableItems() {
    return [...new Set(this.#player.items)].filter(item => {
      if (item === 'steal-item') return this.#others().some(p => p.items.length)
      if (item === 'trap-hex') return this.#trapOptions().length > 0
      if (item === 'cursed-dice' || item === 'warp-swap') return this.#others().length > 0
      return true
    })
  }

  #useItem(item, events) {
    const player = this.#player
    player.items.splice(player.items.indexOf(item), 1)
    player.stats.itemsUsed += 1
    this.#usedItem = true
    events.push({type: 'item', player: player.id, item, action: 'use'})
    if (item === 'golden-pipe') {
      const to = this.#predecessors.get(this.#star).find(edge => edge.cost === 0).from
      events.push({type: 'warp', player: player.id, from: player.space, to, reason: 'golden-pipe'})
      player.space = to
    } else if (item === 'steal-item' || item === 'trap-hex' || item === 'cursed-dice' || item === 'warp-swap') {
      this.#phase = item === 'trap-hex' ? 'trap-place' : item
    } else {
      this.#armedItem = item
    }
  }

  #roll(events) {
    const player = this.#player
    const count = DICE_COUNT[this.#armedItem] ?? 1
    const cursed = !!player.cursed
    player.cursed = false
    this.#armedItem = null
    this.#usedItem = true
    const maxFace = cursed ? 3 : 10
    this.#dice = Array.from({length: count}, () => 1 + this.#randomInt(maxFace))
    this.#remaining = this.#dice.reduce((sum, value) => sum + value, 0)
    const ev = {type: 'roll', player: player.id, values: [...this.#dice], total: this.#remaining}
    if (cursed) ev.cursed = true
    events.push(ev)
    this.#advance(events)
  }

  #others() {
    return this.#players.filter(player => player !== this.#player)
  }

  #options() {
    const coins = this.#player.coins
    switch (this.#phase) {
      case 'branch':
        return this.#spaces.get(this.#player.space).next.map(edge => ({
          id: edge.to, label: edge.label, cost: edge.cost, enabled: edge.cost <= coins,
          starDistance: this.#starDistance.get(edge.to) ?? null, edge,
        }))
      case 'trap-place': {
        // Rivals who could land here on their next single die, not merely pass through.
        const routes = this.#others().map(p => this.#distances(p.space, {limit: 10}))
        return this.#trapOptions().map(option => ({...option,
          rivalsInRange: routes.filter(route => route.get(option.id) > 0).length}))
      }
      case 'steal-item':
        return this.#others().filter(p => p.items.length).map(p => ({id: p.id, label: p.id, cost: 0, enabled: true}))
      case 'cursed-dice':
        return this.#others().map(p => ({id: p.id, label: p.id, cost: 0, enabled: true,
          starDistance: this.#starDistance.get(p.space) ?? null}))
      case 'warp-swap':
        return this.#others().map(p => ({id: p.id, label: p.id, cost: 0, enabled: true,
          starDistance: this.#starDistance.get(p.space) ?? null}))
      case 'shop':
        return [...this.#stock.map(item => ({id: item, label: item, item, cost: SHOP_PRICES[item],
          enabled: coins >= SHOP_PRICES[item]})), {id: 'leave', label: 'Leave', cost: 0, enabled: true}]
      case 'star':
        return [
          {id: 'buy', label: 'Buy star', cost: STAR_PRICE, enabled: coins >= STAR_PRICE},
          {id: 'skip', label: 'Skip star', cost: 0, enabled: true},
        ]
      case 'event': {
        const choices = this.#encounter.choices ?? [
          {id: 'continue', label: 'Continue', effect: this.#encounter.effect},
        ]
        return choices.map(choice => ({id: choice.id, label: choice.label, cost: choice.cost ?? 0,
          enabled: (choice.cost ?? 0) <= coins, effect: choice.effect}))
      }
      case 'friend':
        return this.#others().map(p => ({id: p.id, label: p.id, cost: 0, enabled: true}))
      case 'duel':
        return this.#others().map(p => {
          const stakes = this.#player.stars > 0 && p.stars > 0 ? [...DUEL_STAKES] : [10, 20]
          return {id: p.id, label: p.id, cost: 0, enabled: true, stakes}
        })
      default:
        return []
    }
  }

  #choose(option, accepted, events) {
    const player = this.#player
    switch (this.#phase) {
      case 'branch':
        if (!this.#takeEdge(option.edge, events)) this.#advance(events)
        return
      case 'trap-place':
        this.#traps.set(option.id, player.id)
        events.push({type: 'trap-place', player: player.id, space: option.id})
        this.#phase = 'roll'
        return
      case 'steal-item': {
        const target = this.#players.find(p => p.id === option.id)
        const [item] = target.items.splice(this.#randomInt(target.items.length), 1)
        player.items.push(item) // The glove freed one slot.
        events.push({type: 'steal-item', player: player.id, target: target.id, item})
        this.#phase = 'roll'
        return
      }
      case 'cursed-dice': {
        const target = this.#players.find(p => p.id === option.id)
        target.cursed = true
        events.push({type: 'curse', player: player.id, target: target.id})
        this.#phase = 'roll'
        return
      }
      case 'warp-swap': {
        const target = this.#players.find(p => p.id === option.id)
        const [from, to] = [player.space, target.space]
        player.space = to
        target.space = from
        events.push({type: 'warp-swap', player: player.id, target: target.id, from, to})
        this.#phase = 'roll'
        return
      }
      case 'shop':
        if (option.id !== 'leave') {
          this.#changeCoins(player, -option.cost, 'shop', events)
          this.#giveItem(player, option.item, events)
          events.push({type: 'shop-buy', player: player.id, space: player.space, item: option.item, cost: option.cost})
        }
        this.#stock = []
        this.#advance(events)
        return
      case 'star':
        if (option.id === 'buy') this.#buyStar(events)
        else events.push({type: 'star-skip', player: player.id, space: this.#star})
        this.#advance(events)
        return
      case 'event': {
        const encounter = this.#encounter
        this.#encounter = null
        this.#phase = 'end'
        if (option.cost) this.#changeCoins(player, -option.cost, 'event', events)
        this.#applyEffects(option.effect, events)
        events.push({type: 'event-resolved', player: player.id, id: encounter.id, option: option.id})
        return
      }
      case 'friend': {
        const friend = this.#players.find(p => p.id === option.id)
        this.#phase = 'end'
        events.push({type: 'friend', player: player.id, friend: friend.id, amount: FRIEND_BONUS})
        this.#changeCoins(player, FRIEND_BONUS, 'friend', events)
        this.#changeCoins(friend, FRIEND_BONUS, 'friend', events)
        return
      }
      case 'duel':
        this.#pending = {type: 'duel', player: player.id, rival: option.id, stake: accepted.stake}
        this.#phase = 'duel-result'
        events.push({type: 'duel', player: player.id, rival: option.id, stake: accepted.stake})
        return
    }
  }

  #eventResult({coinsDelta, item, warpTo, swapCoins, label}, events) {
    const {id, game} = this.#encounter
    this.#encounter = null
    this.#phase = 'end'
    if (coinsDelta) this.#changeCoins(this.#player, coinsDelta, 'event', events)
    if (item) this.#giveItem(this.#player, item === 'random' ? this.#drawItem() : item, events)
    if (warpTo) this.#applyEffects({type: 'warp', to: warpTo}, events)
    if (swapCoins) this.#applyEffects({type: 'swap-coins'}, events)
    events.push({type: 'event-resolved', player: this.#player.id, id, game, label: label ?? ''})
  }

  #duelResult(winnerId, events) {
    const {player, rival, stake} = this.#pending
    this.#pending = null
    this.#phase = 'end'
    if (winnerId === null) {
      events.push({type: 'duel-result', winner: null, loser: null, amount: 0})
      return
    }
    const winner = this.#players.find(p => p.id === winnerId)
    winner.stats.duelsWon += 1
    const loser = this.#players.find(p => p.id === (winnerId === player ? rival : player))
    if (stake === 'star') {
      const taken = loser.stars > 0 ? 1 : 0
      loser.stars -= taken
      winner.stars += taken
      events.push({type: 'duel-result', winner: winner.id, loser: loser.id, amount: 0, star: taken})
      return
    }
    const amount = Math.min(stake, loser.coins)
    events.push({type: 'duel-result', winner: winner.id, loser: loser.id, amount})
    this.#changeCoins(loser, -amount, 'duel', events)
    this.#changeCoins(winner, amount, 'duel', events)
  }

  #advance(events) {
    while (this.#remaining > 0) {
      const space = this.#spaces.get(this.#player.space)
      if (space.next.length > 1) {
        this.#phase = 'branch'
        events.push({type: 'branch', player: this.#player.id, space: space.id,
          options: this.#options().map(({edge, ...option}) => option)})
        return
      }
      if (this.#takeEdge(space.next[0], events)) return
    }
    this.#land(events)
  }

  // Returns true if movement paused for an offer, including on an edge chosen at a fork.
  #takeEdge(edge, events) {
    const player = this.#player
    const from = player.space
    if (edge.cost) this.#changeCoins(player, -edge.cost, 'branch', events)
    player.space = edge.to
    const shop = this.#spaces.get(edge.to).shop
    if (!shop) {
      this.#remaining -= 1
      player.stats.steps += 1
    }
    events.push({type: 'move', player: player.id, from, to: edge.to, remaining: this.#remaining})
    if (shop && player.coins >= SHOP_MIN && player.items.length < ITEM_CAP) {
      const pool = [...ITEMS]
      this.#stock = Array.from({length: 3}, () => pool.splice(this.#randomInt(pool.length), 1)[0])
      // Even the poorest eligible visitor gets a real choice.
      if (this.#stock.every(item => SHOP_PRICES[item] > player.coins)) this.#stock[0] = 'double-dice'
      this.#phase = 'shop'
      events.push({type: 'shop-offer', player: player.id, space: edge.to, options: this.#options()})
      return true
    }

    if (this.#player.space !== this.#star) return false
    this.#phase = 'star'
    events.push({type: 'star-offer', player: this.#player.id, space: this.#star, cost: STAR_PRICE,
      affordable: this.#player.coins >= STAR_PRICE})
    return true
  }

  #buyStar(events) {
    const space = this.#star
    this.#changeCoins(this.#player, -STAR_PRICE, 'star', events)
    this.#player.stars += 1
    this.#player.stats.starsBought += 1
    const candidates = this.#starSpots.filter(spot => spot !== space)
    if (candidates.length) this.#setStar(candidates[this.#randomInt(candidates.length)])
    events.push({type: 'star', player: this.#player.id, space, stars: this.#player.stars, next: this.#star})
  }

  #land(events) {
    const player = this.#player
    const space = this.#spaces.get(player.space)
    const kind = effectiveType(space, this.#frenzy)
    player.lastSpace = kind
    this.#phase = 'end'
    events.push({type: 'land', player: player.id, space: space.id, kind, base: space.type})
    const owner = this.#traps.get(space.id)
    if (owner && owner !== player.id) {
      this.#traps.delete(space.id)
      player.stats.trapsTriggered += 1
      const recipient = this.#players.find(p => p.id === owner)
      const trapHit = this.#frenzy ? 15 : 10
      const amount = Math.min(trapHit, player.coins, COIN_CAP - recipient.coins)
      events.push({type: 'trap-trigger', player: player.id, owner, space: space.id, amount})
      this.#changeCoins(player, -amount, 'trap', events)
      this.#changeCoins(recipient, amount, 'trap', events)
    }
    const multiplier = this.#frenzy ? 2 : 1
    switch (kind) {
      case 'blue':
      case 'star':
        this.#changeCoins(player, 3 * multiplier, 'blue', events)
        break
      case 'red':
        player.stats.redSpaces += 1
        this.#changeCoins(player, -3 * multiplier, 'red', events)
        break
      case 'item':
        this.#giveItem(player, this.#drawItem(), events)
        break
      case 'friend':
        if (this.#others().length) {
          this.#phase = 'friend'
          events.push({type: 'friend-pick', player: player.id})
        }
        break
      case 'duel':
        if (this.#others().length) {
          this.#phase = 'duel'
          events.push({type: 'duel-pick', player: player.id, stakes: [...DUEL_STAKES]})
        }
        break
      case 'event': {
        player.stats.happenings += 1
        const encounter = space.event ?? this.#events[this.#randomInt(this.#events.length)]
        const game = this.#eventGames[this.#randomInt(this.#eventGames.length)]
        const gameSeed = this.#randomInt(2 ** 32)
        this.#phase = 'event'
        this.#encounter = {...encounter, game, gameSeed}
        events.push({type: 'encounter', player: player.id, id: encounter.id, title: encounter.title, game, gameSeed,
          lines: structuredClone(encounter.lines), space: space.id,
          options: this.#options().map(({effect, ...option}) => option)})
        break
      }
    }
  }

  #drawItem() {
    const total = ITEM_WEIGHTS.reduce((sum, [, weight]) => sum + weight, 0)
    let pick = this.#randomInt(total)
    for (const [item, weight] of ITEM_WEIGHTS) {
      if (pick < weight) return item
      pick -= weight
    }
  }

  #setCoins(player, balance, reason, events) {
    const next = Math.min(COIN_CAP, Math.max(0, balance))
    const change = next - player.coins
    player.coins = next
    player.stats.maxCoins = Math.max(player.stats.maxCoins, next)
    if (reason === 'minigame' && change > 0) player.stats.minigameCoins += change
    if (change) events.push({type: 'coins', player: player.id, amount: change, balance: next, reason})
    return change
  }

  #changeCoins(player, amount, reason, events) {
    return this.#setCoins(player, player.coins + amount, reason, events)
  }

  #swapCoins(player, other, reason, events) {
    const [a, b] = [player.coins, other.coins]
    events.push({type: 'swap-coins', player: player.id, other: other.id, reason})
    this.#setCoins(player, b, reason, events)
    this.#setCoins(other, a, reason, events)
  }

  #giveItem(player, item, events) {
    if (player.items.length >= ITEM_CAP) {
      events.push({type: 'item', player: player.id, item, action: 'full'})
      return
    }
    player.items.push(item)
    events.push({type: 'item', player: player.id, item, action: 'get'})
  }

  #applyEffects(effect, events) {
    const player = this.#player
    for (const entry of effectList(effect)) {
      switch (entry.type) {
        case 'coins':
          this.#changeCoins(player, entry.amount, 'event', events)
          break
        case 'toll':
          this.#changeCoins(player, -entry.amount, 'toll', events)
          break
        case 'item':
          this.#giveItem(player, entry.item, events)
          break
        case 'warp':
          events.push({type: 'warp', player: player.id, from: player.space, to: entry.to, reason: 'event'})
          player.space = entry.to
          break
        case 'swap-coins': {
          const others = this.#others()
          if (others.length) this.#swapCoins(player, others[this.#randomInt(others.length)], 'event', events)
          break
        }
      }
    }
  }

  #end(events) {
    if (this.#activeIndex < this.#players.length - 1) {
      const from = this.#player.id
      this.#activeIndex += 1
      this.#startTurn()
      events.push({type: 'handoff', from, to: this.#player.id, round: this.#round})
      return
    }
    const pick = pickMinigame(this.#players, limit => this.#randomInt(limit))
    this.#pending = {type: 'minigame', ...pick}
    this.#phase = 'minigame'
    events.push({type: 'minigame', round: this.#round, ...structuredClone(pick)})
  }

  #startTurn() {
    this.#phase = 'roll'
    this.#dice = []
    this.#remaining = 0
    this.#armedItem = null
    this.#usedItem = false
  }

  #minigameResult({ranking, winners}, events) {
    const {kind} = this.#pending
    this.#pending = null
    const rewards = {}
    for (const player of this.#players) if (winners.includes(player.id)) player.stats.minigamesWon += 1
    if (kind === 'battle') {
      const contributions = {}
      let pot = 0
      for (const player of this.#players) {
        const paid = -this.#changeCoins(player, -Math.min(player.coins, this.#round * 2), 'battle', events)
        contributions[player.id] = paid
        pot += paid
      }
      const payout = battlePayout(pot, ranking)
      events.push({type: 'battle-pot', pot, contributions, payout})
      for (const [id, amount] of Object.entries(payout)) {
        rewards[id] = this.#changeCoins(this.#players.find(p => p.id === id), amount, 'minigame', events)
      }
    } else {
      for (const id of winners) {
        rewards[id] = this.#changeCoins(this.#players.find(p => p.id === id), MINIGAME_REWARD, 'minigame', events)
      }
    }
    events.push({type: 'minigame-result', round: this.#round, kind, ranking: [...ranking],
      winners: [...winners], rewards})
    if (this.#round === this.#rounds) {
      this.#finish(events)
      return
    }
    this.#round += 1
    this.#activeIndex = 0
    this.#startTurn()
    events.push({type: 'round', round: this.#round, active: this.#player.id})
    if (this.#round === this.#frenzyRound && !this.#frenzy) this.#startFrenzy(events)
  }

  #startFrenzy(events) {
    this.#frenzy = true
    events.push({type: 'frenzy', round: this.#round, roundsLeft: this.#rounds - this.#round + 1})
    const standings = rankStandings(this.#players)
    const last = this.#players.find(p => p.id === standings.at(-1).id)
    const first = this.#players.find(p => p.id === standings[0].id)
    const draw = this.#randomInt(18)
    const prize = draw < 3 ? 'star' : draw < 8 ? 'golden-pipe' : draw < 13 ? 'coins-20' : 'swap-first'
    const result = {type: 'frenzy-roulette', player: last.id, prize}
    if (prize === 'swap-first') result.with = first.id
    events.push(result)
    if (prize === 'star') {
      last.stars += 1
      events.push({type: 'star', player: last.id, space: null, stars: last.stars, next: this.#star,
        reason: 'frenzy'})
    } else if (prize === 'golden-pipe') {
      if (last.items.length < ITEM_CAP) this.#giveItem(last, 'golden-pipe', events)
      else this.#changeCoins(last, 15, 'frenzy', events)
    } else if (prize === 'coins-20') {
      this.#changeCoins(last, 20, 'frenzy', events)
    } else if (first !== last) {
      this.#swapCoins(last, first, 'frenzy', events)
    }
  }

  #finish(events) {
    this.#bonusStars = bonusStars(this.#players, this.#bonusMode, this.#rounds)
    for (const award of this.#bonusStars) {
      for (const id of award.players) this.#players.find(p => p.id === id).stars += 1
      events.push({type: 'bonus-star', ...structuredClone(award)})
    }
    this.#standings = rankStandings(this.#players).map(row => ({
      ...row, stats: {...this.#players.find(p => p.id === row.id).stats},
    }))
    this.#phase = 'results'
    events.push({type: 'results', standings: structuredClone(this.#standings),
      winners: this.#standings.filter(row => row.rank === 1).map(row => row.id)})
  }
}

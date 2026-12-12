import assert from 'node:assert/strict'
import test from 'node:test'
import {BoardGame, SHOP_PRICES as prices} from '../src/engine/engine.mjs'
import {chooseAction, randomMinigameResult, seededRng} from '../src/engine/cpu.mjs'
import {EVENT_GAMES, OLYMPUS} from '../src/engine/boards/olympus.mjs'

const PLAYERS = ['teknium1', 'jquesnelle', 'notwitcheer', 'dmayhem93']

/** Play a full game: CPU decides every board action, random legal minigame and duel results. */
function playCpuGame(seed, players = PLAYERS, playEvents = false) {
  const game = new BoardGame(OLYMPUS, {seed, players})
  const rng = seededRng(seed * 7919 + 1)
  const log = []
  const minigames = []
  for (let steps = 0; game.state.phase !== 'results'; steps += 1) {
    assert.ok(steps < 5000, `seed ${seed}: game did not finish`)
    const state = game.state
    let action = chooseAction(state, rng)
    if (playEvents && state.phase === 'event') {
      // Simulate a relayed result rather than deciding via legacy dialogue.
      const prize = seededRng(state.encounter.gameSeed)()
      action = {type: 'event-result', coinsDelta: prize < 0.5 ? -3 : 8, label: state.encounter.game}
      if (prize > 0.8) action.item = 'random'
    } else if (state.phase === 'minigame') {
      minigames.push({round: state.round, kind: state.pending.kind})
      action = randomMinigameResult(state.pending, state.order, rng)
    } else if (state.phase === 'duel-result') {
      const {player, rival} = state.pending
      action = {type: 'duel-result', winner: [player, rival, null][Math.floor(rng() * 3)]}
    }
    assert.ok(action, `seed ${seed}: no action in phase ${state.phase}`)
    log.push(...game.dispatch(action))
  }
  return {game, log, minigames}
}

test('200 seeded full CPU games on Olympus end in results after exactly 10 rounds', () => {
  const kinds = {}
  let frenzyStars = 0
  for (let seed = 1; seed <= 200; seed += 1) {
    const {game, log, minigames} = playCpuGame(seed)
    const state = game.state
    assert.equal(state.phase, 'results')
    assert.equal(state.round, 10)
    assert.deepEqual(minigames.map(m => m.round), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const {kind} of minigames) kinds[kind] = (kinds[kind] ?? 0) + 1
    assert.equal(log.filter(e => e.type === 'frenzy').length, 1)
    assert.equal(log.find(e => e.type === 'frenzy').round, 6)
    assert.equal(log.filter(e => e.type === 'bonus-star').length, 3)
    assert.equal(log.at(-1).type, 'results')
    assert.equal(log.filter(e => e.type === 'results').length, 1)
    assert.equal(state.standings.length, PLAYERS.length)
    for (const player of state.players) {
      assert.ok(Number.isSafeInteger(player.coins) && player.coins >= 0 && player.coins <= 999)
      assert.ok(player.items.length <= 3)
    }
    frenzyStars += log.filter(e => e.type === 'frenzy-roulette' && e.prize === 'star').length
  }
  for (const kind of ['4way', '1v3', '2v2', 'battle']) assert.ok(kinds[kind] > 0, `${kind}: ${JSON.stringify(kinds)}`)
  assert.ok(frenzyStars > 0)
})

test('200 seeds: no duel before the Frenzy round; friend/duel spaces resolve by their effective type', () => {
  let duelsAfter = 0
  let duelLandingsBefore = 0
  for (let seed = 1; seed <= 200; seed += 1) {
    const {game, log} = playCpuGame(seed)
    const frenzyRound = game.state.frenzyRound
    assert.equal(frenzyRound, 6)
    let round = 1
    for (const event of log) {
      if (event.type === 'round') round = event.round
      if (event.type.startsWith('duel')) {
        assert.ok(round >= frenzyRound, `seed ${seed}: ${event.type} in round ${round}`)
        if (event.type === 'duel') duelsAfter += 1
      }
      if (event.type === 'land' && (event.base === 'friend' || event.base === 'duel')) {
        assert.equal(event.kind, round >= frenzyRound ? 'duel' : 'friend', `seed ${seed} round ${round}`)
        if (event.base === 'duel' && round < frenzyRound) duelLandingsBefore += 1
      }
    }
  }
  assert.ok(duelsAfter > 0, 'some duels happen from the Frenzy on')
  assert.ok(duelLandingsBefore > 0, 'duel spaces are landed on before the Frenzy (and act as friend)')
})

test('CPU games with 1-3 players always get 4way minigames and finish', () => {
  for (let count = 1; count <= 3; count += 1) {
    for (let seed = 1; seed <= 10; seed += 1) {
      const {game, minigames} = playCpuGame(seed, PLAYERS.slice(0, count))
      assert.equal(game.state.phase, 'results')
      assert.ok(minigames.every(m => m.kind === '4way'))
    }
  }
})

test('CPU buys stars and actually scores', () => {
  let stars = 0
  for (let seed = 1; seed <= 20; seed += 1) {
    const {log} = playCpuGame(seed)
    stars += log.filter(e => e.type === 'star' && e.space !== null).length
  }
  assert.ok(stars >= 20, `only ${stars} stars bought in 20 games`)
})

test('replay: same board + setup + action trace -> identical events', () => {
  for (const seed of [1, 42, 777]) {
    const {game} = playCpuGame(seed)
    const replay = new BoardGame(OLYMPUS, {seed, players: PLAYERS})
    for (const entry of game.trace) assert.deepEqual(replay.dispatch(entry.action), entry.events)
    assert.deepEqual(replay.state, game.state)
  }
})

test('CPU reserves the star price, buys a useful pipe and refuses a final-turn purchase', () => {
  const stock = ['golden-pipe', 'double-dice', 'trap-hex', 'leave']
  const state = {phase: 'shop', round: 4, rounds: 10, active: 'p1', starDistance: 3,
    players: [{id: 'p1', coins: 24, items: []}, {id: 'p2', items: []}],
    options: stock.map(id => ({id, cost: prices[id] ?? 0, enabled: true}))}
  assert.deepEqual(chooseAction(state), {type: 'choose', option: 'leave'})
  state.starDistance = 19
  state.players[0].coins = 35
  assert.deepEqual(chooseAction(state), {type: 'choose', option: 'golden-pipe'})
  assert.deepEqual(chooseAction({...state, round: 10}), {type: 'choose', option: 'leave'})
})

test('CPU steals the most valuable bag and targets a trap where more rivals can land', () => {
  const game = new BoardGame(OLYMPUS, {players: ['p1', 'p2', 'p3'], items: {
    p1: ['steal-item', 'double-dice'], p2: ['double-dice'], p3: ['golden-pipe']}})
  const use = chooseAction(game.state)
  assert.deepEqual(use, {type: 'use-item', item: 'steal-item'})
  game.dispatch(use)
  assert.deepEqual(chooseAction(game.state), {type: 'choose', option: 'p3'})
  const trap = new BoardGame(OLYMPUS, {players: ['p1', 'p2', 'p3'], items: {p1: ['trap-hex']},
    starts: {p1: 'L3', p2: 'L4', p3: 'L5'}})
  assert.deepEqual(chooseAction(trap.state), {type: 'use-item', item: 'trap-hex'})
  trap.dispatch(chooseAction(trap.state))
  assert.deepEqual(chooseAction(trap.state), {type: 'choose', option: 'L6'})
})

test('50 seeded CPU games: same decisions, trace and final state, including relayed event results', () => {
  const seen = new Set()
  const games = new Set()
  for (let seed = 1; seed <= 50; seed += 1) {
    const {game, log} = playCpuGame(seed, PLAYERS, true)
    const repeat = playCpuGame(seed, PLAYERS, true).game
    const replay = new BoardGame(OLYMPUS, {seed, players: PLAYERS})
    const trace = game.trace
    assert.deepEqual(repeat.trace, trace, `CPU divergence: ${seed}`)
    assert.deepEqual(repeat.state, game.state)
    for (const {action, events} of trace) assert.deepEqual(replay.dispatch(action), events, `replay: ${seed}`)
    assert.deepEqual(replay.state, game.state)
    let rolls = [], lands = [], rounds = 0
    for (const event of log) {
      seen.add(event.type)
      if (event.type === 'encounter') games.add(event.game)
      if (event.type === 'roll') rolls.push(event.player)
      if (event.type === 'land') lands.push(event.player)
      if (event.type === 'minigame') {
        assert.deepEqual(rolls, PLAYERS)
        assert.deepEqual(lands, PLAYERS)
        assert.equal(event.round, ++rounds)
        rolls = []
        lands = []
      }
    }
    assert.equal(rounds, 10)
    assert.equal(game.state.phase, 'results')
  }
  assert.deepEqual(games, new Set(EVENT_GAMES))
  for (const type of ['shop-buy', 'steal-item', 'trap-place', 'trap-trigger', 'event-resolved']) {
    assert.ok(seen.has(type), `missing simulated event: ${type}`)
  }
})

test('CPU simulation defaults are deterministic without an injected random stream', () => {
  const pending = {kind: '4way', teams: null}
  const expected = randomMinigameResult(pending, PLAYERS, seededRng(1))
  for (let n = 0; n < 10; n += 1) assert.deepEqual(randomMinigameResult(pending, PLAYERS), expected)
})

test('chooseAction is pure and only returns legal actions', () => {
  const game = new BoardGame(OLYMPUS, {seed: 5, players: PLAYERS})
  const state = game.state
  const snapshot = structuredClone(state)
  const a = chooseAction(state, seededRng(1))
  assert.deepEqual(state, snapshot)
  assert.deepEqual(a, chooseAction(state, seededRng(1)))
  assert.equal(chooseAction({...state, phase: 'minigame'}, seededRng(1)), null)
})

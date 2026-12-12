import assert from 'node:assert/strict'
import test from 'node:test'
import {BoardGame, ITEMS, STAR_PRICE, battlePayout, bonusStars, effectiveType, pickMinigame, rankStandings,
  spaceColor}
  from '../src/engine/engine.mjs'
import {OLYMPUS, BOARD_ART, GEOMETRY, EVENT_GAMES} from '../src/engine/boards/olympus.mjs'

const ROLL = {type: 'roll'}
const END = {type: 'end'}
const choose = (option, extra = {}) => ({type: 'choose', option, ...extra})
const P4 = ['p1', 'p2', 'p3', 'p4']

/** A 12-space loop; `types` maps index -> type (default `fill`), plus an isolated star pedestal `S`. */
function loop({fill = 'blue', types = {}, next = {}, starSpots = ['S'], events} = {}) {
  const spaces = Array.from({length: 12}, (_, i) => ({
    id: `p${i}`, x: i * 10, y: 0, type: types[i] ?? fill, next: next[i] ?? [`p${(i + 1) % 12}`],
  }))
  spaces.push({id: 'S', x: 0, y: 50, type: 'star', next: ['S']})
  return {id: 'test', start: 'p0', starSpots, spaces, events}
}

const coinsOf = (game, id) => game.state.players.find(p => p.id === id).coins
const playerOf = (game, id) => game.state.players.find(p => p.id === id)

test('blue +3, red -3 (floored at 0), start does nothing', () => {
  const blue = new BoardGame(loop({fill: 'blue'}), {players: ['p1'], star: 'S'})
  blue.dispatch(ROLL)
  assert.equal(coinsOf(blue, 'p1'), 13)
  assert.equal(blue.state.phase, 'end')
  const red = new BoardGame(loop({fill: 'red'}), {players: ['p1'], star: 'S'})
  red.dispatch(ROLL)
  assert.equal(coinsOf(red, 'p1'), 7)
  const broke = new BoardGame(loop({fill: 'red'}), {players: ['p1'], star: 'S', coins: {p1: 1}})
  broke.dispatch(ROLL)
  assert.equal(coinsOf(broke, 'p1'), 0)
  const start = new BoardGame(loop({fill: 'start'}), {players: ['p1'], star: 'S'})
  start.dispatch(ROLL)
  assert.equal(coinsOf(start, 'p1'), 10)
  assert.equal(playerOf(start, 'p1').lastSpace, 'start')
})

test('item space gives one of the three items, capped at 3 held', () => {
  const game = new BoardGame(loop({fill: 'item'}), {players: ['p1'], star: 'S'})
  const events = game.dispatch(ROLL)
  const got = events.find(e => e.type === 'item')
  assert.equal(got.action, 'get')
  assert.ok(ITEMS.includes(got.item))
  assert.deepEqual(playerOf(game, 'p1').items, [got.item])
  const full = new BoardGame(loop({fill: 'item'}), {players: ['p1'], star: 'S',
    items: {p1: ['double-dice', 'double-dice', 'double-dice']}})
  full.dispatch({type: 'use-item', item: 'double-dice'})
  full.dispatch(ROLL)
  assert.equal(playerOf(full, 'p1').items.length, 3)
})

test('friend space: the lander picks another player and both gain 5', () => {
  const game = new BoardGame(loop({fill: 'friend'}), {players: ['p1', 'p2', 'p3'], star: 'S'})
  game.dispatch(ROLL)
  assert.equal(game.state.phase, 'friend')
  assert.deepEqual(game.state.options.map(o => o.id), ['p2', 'p3'])
  assert.throws(() => game.dispatch(choose('p1')), /unavailable/)
  const events = game.dispatch(choose('p3'))
  assert.deepEqual(events[0], {type: 'friend', player: 'p1', friend: 'p3', amount: 5})
  assert.equal(coinsOf(game, 'p1'), 15)
  assert.equal(coinsOf(game, 'p3'), 15)
  assert.equal(coinsOf(game, 'p2'), 10)
  assert.equal(game.state.phase, 'end')
})

/** Play whole rounds (friend picks take the first option, empty minigame results) until the Frenzy starts. */
function playToFrenzy(game) {
  for (let steps = 0; !game.state.frenzy; steps += 1) {
    assert.ok(steps < 500, 'frenzy never started')
    const {phase, options, order} = game.state
    if (phase === 'roll') game.dispatch(ROLL)
    else if (phase === 'friend') game.dispatch(choose(options[0].id))
    else if (phase === 'end') game.dispatch(END)
    else if (phase === 'minigame') game.dispatch({type: 'minigame-result', ranking: order, winners: []})
    else assert.fail(`unexpected phase before frenzy: ${phase}`)
  }
}

test('effectiveType: duel acts as friend before the Frenzy, friend acts as duel from the Frenzy', () => {
  assert.equal(effectiveType('duel', false), 'friend')
  assert.equal(effectiveType('friend', false), 'friend')
  assert.equal(effectiveType('friend', true), 'duel')
  assert.equal(effectiveType('duel', true), 'duel')
  assert.equal(effectiveType({id: 'x', type: 'duel'}, false), 'friend')
  for (const type of ['start', 'blue', 'red', 'star', 'item', 'event']) {
    assert.equal(effectiveType(type, false), type)
    assert.equal(effectiveType(type, true), type)
  }
})

test('duel space before the Frenzy pays friend +5 to both and emits no duel', () => {
  const game = new BoardGame(loop({fill: 'duel'}), {players: ['p1', 'p2', 'p3'], star: 'S'})
  assert.equal(game.state.frenzy, false)
  const landed = game.dispatch(ROLL)
  assert.deepEqual(landed.find(e => e.type === 'land').kind, 'friend')
  assert.deepEqual(landed.find(e => e.type === 'land').base, 'duel')
  assert.ok(landed.some(e => e.type === 'friend-pick'))
  assert.equal(game.state.phase, 'friend')
  const events = game.dispatch(choose('p2'))
  assert.deepEqual(events[0], {type: 'friend', player: 'p1', friend: 'p2', amount: 5})
  assert.ok(![...landed, ...events].some(e => e.type.startsWith('duel')))
  assert.equal(coinsOf(game, 'p1'), 15)
  assert.equal(coinsOf(game, 'p2'), 15)
  assert.equal(playerOf(game, 'p1').lastSpace, 'friend')
})

test('friend space from the Frenzy round becomes a duel', () => {
  const game = new BoardGame(loop({fill: 'friend'}), {players: ['p1', 'p2'], star: 'S', rounds: 10})
  playToFrenzy(game)
  assert.equal(game.state.round, 6)
  const events = game.dispatch(ROLL)
  assert.deepEqual(events.find(e => e.type === 'land').kind, 'duel')
  assert.deepEqual(events.find(e => e.type === 'land').base, 'friend')
  assert.deepEqual(events.at(-1), {type: 'duel-pick', player: 'p1', stakes: [5, 10]})
  assert.equal(game.state.phase, 'duel')
  const [duel] = game.dispatch(choose('p2', {stake: 5}))
  assert.deepEqual(duel, {type: 'duel', player: 'p1', rival: 'p2', stake: 5})
})

test('duel space (from the Frenzy): stake 5/10 on a rival, resolved by a later duel result', () => {
  const game = new BoardGame(loop({fill: 'duel'}), {players: ['p1', 'p2'], star: 'S', coins: {p2: 7}})
  playToFrenzy(game)
  for (const p of game.state.players) assert.ok(p.coins >= 7)
  game.dispatch(ROLL)
  assert.equal(game.state.phase, 'duel')
  assert.throws(() => game.dispatch(choose('p2', {stake: 7})), /stake/)
  const [duel] = game.dispatch(choose('p2', {stake: 10}))
  assert.deepEqual(duel, {type: 'duel', player: 'p1', rival: 'p2', stake: 10})
  assert.equal(game.state.phase, 'duel-result')
  assert.deepEqual(game.state.pending, {type: 'duel', player: 'p1', rival: 'p2', stake: 10})
  assert.throws(() => game.dispatch(END), /completed turn/)
  assert.throws(() => game.dispatch({type: 'duel-result', winner: 'p3'}), /duelist/)
  const [c1, c2] = [coinsOf(game, 'p1'), coinsOf(game, 'p2')]
  const events = game.dispatch({type: 'duel-result', winner: 'p1'})
  assert.deepEqual(events[0], {type: 'duel-result', winner: 'p1', loser: 'p2', amount: 10})
  assert.equal(coinsOf(game, 'p1'), c1 + 10)
  assert.equal(coinsOf(game, 'p2'), c2 - 10)
  assert.equal(game.state.phase, 'end')

  // The stake is capped by the loser's coins (seed 6: p2 holds 7 when p1 lands on a duel in round 6).
  const duelEvery2 = {0: 'duel', 2: 'duel', 4: 'duel', 6: 'duel', 8: 'duel', 10: 'duel'}
  const poor = new BoardGame(loop({fill: 'red', types: duelEvery2}),
    {seed: 6, players: ['p1', 'p2'], star: 'S', rounds: 6, coins: {p2: 0}})
  playToFrenzy(poor)
  assert.equal(coinsOf(poor, 'p2'), 7)
  poor.dispatch(ROLL)
  assert.equal(poor.state.phase, 'duel')
  const p1 = coinsOf(poor, 'p1')
  poor.dispatch(choose('p2', {stake: 10}))
  const [capped] = poor.dispatch({type: 'duel-result', winner: 'p1'})
  assert.deepEqual(capped, {type: 'duel-result', winner: 'p1', loser: 'p2', amount: 7})
  assert.equal(coinsOf(poor, 'p1'), p1 + 7)
  assert.equal(coinsOf(poor, 'p2'), 0)

  const draw = new BoardGame(loop({fill: 'duel'}), {players: ['p1', 'p2'], star: 'S'})
  playToFrenzy(draw)
  const before = draw.state.players.map(p => p.coins)
  draw.dispatch(ROLL)
  draw.dispatch(choose('p2', {stake: 5}))
  draw.dispatch({type: 'duel-result', winner: null})
  assert.deepEqual(draw.state.players.map(p => p.coins), before)
})

test('event space draws a board encounter: coins, item, warp, swap coins; counts happenings', () => {
  const encounter = (id, effect, choices) => ({id, title: id, lines: [{speaker: 'nous-girl', text: id}],
    effect, choices})
  const cases = [
    [encounter('gift', {type: 'coins', amount: 8}), g => assert.equal(coinsOf(g, 'p1'), 18)],
    [encounter('forge', {type: 'item', item: 'triple-dice'}),
      g => assert.deepEqual(playerOf(g, 'p1').items, ['triple-dice'])],
    [encounter('wings', {type: 'warp', to: 'S'}), g => assert.equal(playerOf(g, 'p1').space, 'S')],
    [encounter('apple', {type: 'swap-coins'}), g => {
      assert.equal(coinsOf(g, 'p1'), 40)
      assert.equal(coinsOf(g, 'p2'), 10)
    }],
  ]
  for (const [event, check] of cases) {
    const game = new BoardGame(loop({fill: 'event', events: [event]}),
      {players: ['p1', 'p2'], star: 'S', coins: {p2: 40}})
    const rolled = game.dispatch(ROLL)
    assert.equal(rolled.at(-1).type, 'encounter')
    assert.equal(rolled.at(-1).id, event.id)
    assert.equal(game.state.phase, 'event')
    assert.equal(game.state.encounter.id, event.id)
    const events = game.dispatch(choose('continue'))
    assert.equal(events.at(-1).type, 'event-resolved')
    check(game)
    assert.equal(playerOf(game, 'p1').stats.happenings, 1)
    assert.equal(game.state.phase, 'end')
  }
  const paid = new BoardGame(loop({fill: 'event', events: [encounter('oracle', undefined, [
    {id: 'offer', label: 'Offer', cost: 5, effect: {type: 'item', item: 'golden-pipe'}},
    {id: 'decline', label: 'Decline'},
  ])]}), {players: ['p1'], star: 'S', coins: {p1: 4}})
  paid.dispatch(ROLL)
  assert.throws(() => paid.dispatch(choose('offer')), /unavailable/)
  paid.dispatch(choose('decline'))
  assert.equal(coinsOf(paid, 'p1'), 4)
})

test('star: offered when passing, buy costs 20 and relocates to a different spot', () => {
  const board = loop({types: {1: 'star', 6: 'star'}, starSpots: ['p1', 'p6']})
  const game = new BoardGame(board, {players: ['p1'], star: 'p1', coins: {p1: 30}})
  const events = game.dispatch(ROLL)
  const total = events[0].total
  assert.ok(total >= 1)
  assert.deepEqual(events.at(-1), {type: 'star-offer', player: 'p1', space: 'p1', cost: STAR_PRICE,
    affordable: true})
  assert.equal(game.state.phase, 'star')
  const bought = game.dispatch(choose('buy'))
  const star = bought.find(e => e.type === 'star')
  assert.deepEqual(star, {type: 'star', player: 'p1', space: 'p1', stars: 1, next: 'p6'})
  assert.equal(playerOf(game, 'p1').stars, 1)
  assert.equal(game.state.star, 'p6')
  // Movement continues after the purchase.
  assert.equal(playerOf(game, 'p1').space, total < 6 ? `p${total}` : playerOf(game, 'p1').space)
  if (total < 6) {
    assert.equal(game.state.phase, 'end')
    assert.equal(coinsOf(game, 'p1'), 13)
  }

  const poor = new BoardGame(board, {players: ['p1'], star: 'p1', coins: {p1: 19}})
  poor.dispatch(ROLL)
  assert.equal(poor.state.phase, 'star')
  assert.throws(() => poor.dispatch(choose('buy')), /unavailable/)
  const skipped = poor.dispatch(choose('skip'))
  assert.equal(skipped[0].type, 'star-skip')
  assert.equal(poor.state.star, 'p1')
})

test('star relocation never repeats the same spot', () => {
  const board = loop({types: {1: 'star', 4: 'star', 8: 'star'}, starSpots: ['p1', 'p4', 'p8']})
  for (let seed = 1; seed <= 60; seed += 1) {
    const game = new BoardGame(board, {seed, players: ['p1'], star: 'p1', coins: {p1: 50}})
    game.dispatch(ROLL)
    const [star] = game.dispatch(choose('buy')).filter(e => e.type === 'star')
    assert.notEqual(star.next, 'p1')
    assert.ok(['p4', 'p8'].includes(star.next))
  }
})

test('branch with a coin cost: charged when taken, disabled when unaffordable', () => {
  const board = loop({next: {0: ['p1', {to: 'p6', label: 'Temple Path', cost: 5}]}})
  const game = new BoardGame(board, {players: ['p1'], star: 'S'})
  const [, branch] = game.dispatch(ROLL)
  assert.equal(branch.type, 'branch')
  assert.deepEqual(game.state.options.map(o => [o.id, o.cost, o.enabled]),
    [['p1', 0, true], ['p6', 5, true]])
  const events = game.dispatch(choose('p6'))
  assert.deepEqual(events[0], {type: 'coins', player: 'p1', amount: -5, balance: 5, reason: 'branch'})
  assert.deepEqual(events[1].to, 'p6')

  const poor = new BoardGame(board, {players: ['p1'], star: 'S', coins: {p1: 4}})
  poor.dispatch(ROLL)
  assert.equal(poor.state.options.find(o => o.id === 'p6').enabled, false)
  assert.throws(() => poor.dispatch(choose('p6')), /unavailable/)
  poor.dispatch(choose('p1'))
  assert.equal(coinsOf(poor, 'p1') >= 4, true)
})

test('items: double dice, triple dice, golden pipe; one item per turn', () => {
  for (const [item, count] of [['double-dice', 2], ['triple-dice', 3]]) {
    const game = new BoardGame(loop(), {players: ['p1'], star: 'S', items: {p1: [item, item]}})
    assert.deepEqual(game.state.usableItems, [item])
    const used = game.dispatch({type: 'use-item', item})
    assert.deepEqual(used, [{type: 'item', player: 'p1', item, action: 'use'}])
    assert.deepEqual(game.state.usableItems, [])
    assert.throws(() => game.dispatch({type: 'use-item', item}), /cannot use/)
    const [roll] = game.dispatch(ROLL)
    assert.equal(roll.values.length, count)
    assert.ok(roll.values.every(v => v >= 1 && v <= 10))
    assert.equal(roll.total, roll.values.reduce((a, b) => a + b, 0))
  }
  const board = loop({types: {6: 'star'}, starSpots: ['p6']})
  const pipe = new BoardGame(board, {players: ['p1'], star: 'p6', coins: {p1: 20}, items: {p1: ['golden-pipe']}})
  assert.throws(() => pipe.dispatch({type: 'use-item', item: 'double-dice'}), /not available/)
  const warped = pipe.dispatch({type: 'use-item', item: 'golden-pipe'})
  assert.deepEqual(warped[1], {type: 'warp', player: 'p1', from: 'p0', to: 'p5', reason: 'golden-pipe'})
  assert.equal(pipe.state.starDistance, 1)
  const rolled = pipe.dispatch(ROLL)
  assert.equal(rolled.at(-1).type, 'star-offer')
  pipe.dispatch(choose('buy'))
  assert.equal(playerOf(pipe, 'p1').stars, 1)
})

test('spaceColor: blue-ish, red, and green-ish resolved by the seeded flip', () => {
  for (const type of ['blue', 'star', 'item', 'start']) assert.equal(spaceColor(type, () => 1), 'blue')
  assert.equal(spaceColor('red', () => 0), 'red')
  for (const type of ['friend', 'duel', 'event']) {
    assert.equal(spaceColor(type, () => 0), 'blue')
    assert.equal(spaceColor(type, () => 1), 'red')
  }
})

test('minigame kind matrix: 4way / 1v3 / 2v2 / battle, and always 4way below 4 players', () => {
  const noBattle = limit => (limit === 8 ? 3 : 0)
  const players = types => types.map((lastSpace, i) => ({id: P4[i], lastSpace}))
  assert.equal(pickMinigame(players(['blue', 'star', 'item', 'start']), noBattle).kind, '4way')
  assert.equal(pickMinigame(players(['red', 'red', 'red', 'red']), noBattle).kind, '4way')
  assert.deepEqual(pickMinigame(players(['red', 'blue', 'blue', 'blue']), noBattle).teams,
    {A: ['p1'], B: ['p2', 'p3', 'p4']})
  assert.deepEqual(pickMinigame(players(['blue', 'red', 'red', 'red']), noBattle),
    {kind: '1v3', teams: {A: ['p1'], B: ['p2', 'p3', 'p4']},
      colors: {p1: 'blue', p2: 'red', p3: 'red', p4: 'red'}})
  assert.deepEqual(pickMinigame(players(['blue', 'red', 'blue', 'red']), noBattle).teams,
    {A: ['p1', 'p3'], B: ['p2', 'p4']})
  assert.equal(pickMinigame(players(['blue', 'red', 'blue', 'red']), noBattle).kind, '2v2')
  // Green spaces flip: 0 -> blue, 1 -> red.
  assert.equal(pickMinigame(players(['event', 'friend', 'duel', 'blue']), limit => (limit === 8 ? 3 : 1)).kind, '1v3')
  assert.equal(pickMinigame(players(['blue', 'red', 'blue', 'red']), limit => (limit === 8 ? 0 : 0)).kind, 'battle')
  assert.equal(pickMinigame(players(['blue', 'red', 'red']), () => 0).kind, '4way')
  assert.equal(pickMinigame(players(['red', 'blue']), () => 0).teams, null)
})

test('green randomization is deterministic per seed and does vary across seeds', () => {
  const kinds = seed => {
    const game = new BoardGame(loop({fill: 'event', events: [{id: 'e', title: 'e',
      lines: [{speaker: 'n', text: ''}]}]}), {seed, players: P4, star: 'S', rounds: 1})
    for (let i = 0; i < 4; i += 1) {
      game.dispatch(ROLL)
      game.dispatch(choose('continue'))
      const events = game.dispatch(END)
      if (i === 3) return events[0]
    }
  }
  const seen = new Set()
  for (let seed = 1; seed <= 40; seed += 1) {
    assert.deepEqual(kinds(seed), kinds(seed))
    seen.add(kinds(seed).kind)
  }
  assert.ok(seen.size >= 3, `kinds seen: ${[...seen]}`)
})

/** Play round 1 on an all-blue board with 4 players: everyone rolls and ends. */
function playRound(game) {
  let last
  for (let i = 0; i < 4; i += 1) {
    game.dispatch(ROLL)
    last = game.dispatch(END)
  }
  return last
}

test('round end emits minigame; winners +10; next round resumes with the first player', () => {
  let game
  let pick
  for (let seed = 1; ; seed += 1) {
    game = new BoardGame(loop(), {seed, players: P4, star: 'S', rounds: 3})
    ;[pick] = playRound(game)
    if (pick.kind === '4way') break
  }
  assert.deepEqual(pick, {type: 'minigame', round: 1, kind: '4way', teams: null,
    colors: {p1: 'blue', p2: 'blue', p3: 'blue', p4: 'blue'}})
  assert.equal(game.state.phase, 'minigame')
  assert.throws(() => game.dispatch(ROLL), /roll phase/)
  assert.throws(() => game.dispatch({type: 'minigame-result', ranking: ['p1', 'p2'], winners: []}), /ranking/)
  const events = game.dispatch({type: 'minigame-result', ranking: ['p3', 'p1', 'p2', 'p4'], winners: ['p3']})
  assert.deepEqual(events.find(e => e.type === 'minigame-result').rewards, {p3: 10})
  assert.equal(coinsOf(game, 'p3'), 23)
  assert.equal(playerOf(game, 'p3').stats.minigameCoins, 10)
  assert.deepEqual(events.at(-1), {type: 'round', round: 2, active: 'p1'})
  assert.equal(game.state.round, 2)
  assert.equal(game.state.phase, 'roll')

  let team
  for (let seed = 1; ; seed += 1) {
    team = new BoardGame(loop(), {seed, players: P4, star: 'S', rounds: 3})
    if (playRound(team)[0].kind === '4way') break
  }
  team.dispatch({type: 'minigame-result', ranking: P4, winners: ['p1', 'p2']})
  assert.deepEqual(team.state.players.map(p => p.coins), [23, 23, 13, 13])
})

test('battle minigame: each pays min(coins, round*2), pot split 70/30 with the remainder to 1st', () => {
  assert.deepEqual(battlePayout(10, ['a', 'b', 'c']), {a: 7, b: 3})
  assert.deepEqual(battlePayout(15, ['a', 'b', 'c']), {a: 11, b: 4})
  assert.deepEqual(battlePayout(1, ['a', 'b']), {a: 1, b: 0})
  let game
  for (let seed = 1; seed < 500; seed += 1) {
    game = new BoardGame(loop(), {seed, players: P4, star: 'S', rounds: 3, coins: {p4: 0}})
    // p4 starts with 0 and lands blue: 3 coins, so pays 2 in round 1.
    if (playRound(game)[0].kind === 'battle') break
    game = null
  }
  assert.ok(game, 'some seed produces a battle minigame')
  const before = game.state.players.map(p => p.coins)
  assert.deepEqual(before, [13, 13, 13, 3])
  const events = game.dispatch({type: 'minigame-result', ranking: ['p4', 'p2', 'p1', 'p3'], winners: ['p4']})
  const pot = events.find(e => e.type === 'battle-pot')
  assert.deepEqual(pot, {type: 'battle-pot', pot: 8, contributions: {p1: 2, p2: 2, p3: 2, p4: 2},
    payout: {p4: 6, p2: 2}})
  assert.deepEqual(game.state.players.map(p => p.coins), [11, 13, 11, 7])
})

test('Final 5 Frenzy fires once at the start of round 6 with a last-place roulette', () => {
  const prizes = new Set()
  for (let seed = 1; seed <= 80; seed += 1) {
    const game = new BoardGame(loop(), {seed, players: P4, star: 'S', rounds: 10, coins: {p3: 0}})
    const frenzies = []
    for (let round = 1; round <= 10; round += 1) {
      assert.equal(game.state.frenzy, round >= 6)
      playRound(game)
      const events = game.dispatch({type: 'minigame-result', ranking: P4, winners: []})
      frenzies.push(...events.filter(e => e.type === 'frenzy').map(e => ({...e, after: round})))
      const roulette = events.find(e => e.type === 'frenzy-roulette')
      if (roulette) {
        assert.equal(roulette.player, 'p3')
        prizes.add(roulette.prize)
        if (roulette.prize === 'swap-first') assert.equal(roulette.with, 'p1')
      }
    }
    assert.deepEqual(frenzies, [{type: 'frenzy', round: 6, roundsLeft: 5, after: 5}])
  }
  assert.deepEqual([...prizes].sort(), ['coins-10', 'coins-20', 'star', 'swap-first'])
})

test('frenzy doubles blue and red spaces', () => {
  const game = new BoardGame(loop(), {players: ['p1'], star: 'S', rounds: 6})
  for (let round = 1; round <= 5; round += 1) {
    game.dispatch(ROLL)
    game.dispatch(END)
    game.dispatch({type: 'minigame-result', ranking: ['p1'], winners: []})
  }
  assert.equal(game.state.round, 6)
  assert.equal(game.state.frenzy, true)
  const before = coinsOf(game, 'p1')
  game.dispatch(ROLL)
  assert.equal(coinsOf(game, 'p1'), before + 6)
})

test('bonus stars: Minigame, Coin and Happening stars; ties all receive', () => {
  const stats = (minigameCoins, maxCoins, happenings) => ({minigameCoins, maxCoins, happenings})
  const awards = bonusStars([
    {id: 'a', stats: stats(20, 40, 1)},
    {id: 'b', stats: stats(20, 35, 3)},
    {id: 'c', stats: stats(10, 40, 3)},
  ])
  assert.deepEqual(awards.map(({kind, players}) => [kind, players]),
    [['minigame', ['a', 'b']], ['coin', ['a', 'c']], ['happening', ['b', 'c']]])
})

test('results: bonus stars are added, standings by stars then coins, ties share a rank', () => {
  assert.deepEqual(rankStandings([
    {id: 'a', stars: 1, coins: 5}, {id: 'b', stars: 2, coins: 0},
    {id: 'c', stars: 1, coins: 5}, {id: 'd', stars: 1, coins: 9},
  ]), [
    {id: 'b', stars: 2, coins: 0, rank: 1}, {id: 'd', stars: 1, coins: 9, rank: 2},
    {id: 'a', stars: 1, coins: 5, rank: 3}, {id: 'c', stars: 1, coins: 5, rank: 3},
  ])
  const game = new BoardGame(loop(), {seed: 3, players: ['p1', 'p2'], star: 'S', rounds: 1})
  for (let i = 0; i < 2; i += 1) {
    game.dispatch(ROLL)
    game.dispatch(END)
  }
  const events = game.dispatch({type: 'minigame-result', ranking: ['p2', 'p1'], winners: ['p2']})
  const types = events.map(e => e.type)
  assert.deepEqual(types.slice(types.indexOf('minigame-result')),
    ['minigame-result', 'bonus-star', 'bonus-star', 'bonus-star', 'results'])
  const bonus = events.filter(e => e.type === 'bonus-star')
  assert.deepEqual(bonus.map(e => e.kind), ['minigame', 'coin', 'happening'])
  assert.deepEqual(bonus[0].players, ['p2'])
  assert.deepEqual(bonus[2].players, ['p1', 'p2'])
  const results = events.at(-1)
  assert.equal(game.state.phase, 'results')
  assert.deepEqual(results.standings, game.state.standings)
  assert.equal(results.standings[0].id, 'p2')
  assert.equal(playerOf(game, 'p2').stars >= 2, true)
  assert.throws(() => game.dispatch(ROLL), /roll phase/)
})

test('dispatch refuses illegal or unknown actions', () => {
  const game = new BoardGame(loop(), {players: ['p1'], star: 'S'})
  assert.throws(() => game.dispatch(END), /completed turn/)
  assert.throws(() => game.dispatch({type: 'fly'}), /Unknown board action/)
  assert.throws(() => game.dispatch(choose('buy')), /unavailable/)
  assert.throws(() => game.dispatch({type: 'minigame-result', ranking: ['p1'], winners: []}), /minigame/)
  assert.throws(() => new BoardGame(loop(), {players: ['a', 'b', 'c', 'd', 'e']}), /1-4/)
  assert.throws(() => new BoardGame(loop(), {players: ['a', 'a']}), /distinct/)
  assert.throws(() => new BoardGame(loop(), {star: 'p3'}), /star spot/)
})

test('Olympus board: 56 spaces, three shortcuts, two shops and six star spots', () => {
  const game = new BoardGame(OLYMPUS)
  assert.ok(OLYMPUS.starSpots.includes(game.state.star))
  assert.deepEqual(BOARD_ART, {image: 'assets/board/olympus-large.png', width: 2560, height: 1440})
  assert.deepEqual(GEOMETRY, {cx: 1280, cy: 740, rx: 1040, ry: 540, loop: 40, templeCx: 1280, templeCy: 740})
  assert.deepEqual(EVENT_GAMES,
    ['three-chests', 'clock-strike', 'oracle-doors', 'coin-wheel', 'scale-bet', 'hermes-slots'])
  const {spaces} = OLYMPUS
  const byId = new Map(spaces.map(s => [s.id, s]))
  assert.equal(spaces.length, 56)
  assert.deepEqual(OLYMPUS.starSpots, ['L7', 'L14', 'L20', 'L27', 'L33', 'C2'])
  assert.deepEqual(spaces.filter(s => s.type === 'star').map(s => s.id), OLYMPUS.starSpots)
  assert.deepEqual(spaces.filter(s => s.shop).map(s => s.id), ['L11', 'L29'])
  for (const space of spaces) {
    assert.ok(space.x >= 0 && space.x <= BOARD_ART.width && space.y >= 0 && space.y <= BOARD_ART.height, space.id)
    for (const edge of space.next) {
      const to = byId.get(edge.to)
      const length = Math.hypot(space.x - to.x, space.y - to.y)
      assert.ok(length >= 129 && length <= 170, `${space.id} -> ${edge.to}: ${length}px`)
    }
  }
  const path = (ids, toll = 0) => {
    for (let i = 1; i < ids.length; i += 1) {
      const edge = byId.get(ids[i - 1]).next.find(e => e.to === ids[i])
      assert.equal(edge?.cost, i === 1 ? toll : 0, `${ids[i - 1]} -> ${ids[i]}`)
    }
  }
  path([...Array.from({length: 40}, (_, i) => `L${i}`), 'L0'])
  path(['L3', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'L17'], 5)
  path(['L23', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'L37'], 5)
  path(['W3', 'C1', 'C2', 'C3', 'C4', 'E4'])
  const count = type => spaces.filter(s => s.type === type).length / spaces.length
  assert.ok(count('blue') >= 0.35 && count('blue') <= 0.6, `blue ${count('blue')}`)
  // Green "?" event spaces appear regularly along the walk (Mario Party DS style), about 1 in 5-6.
  assert.ok(count('event') >= 0.15 && count('event') <= 0.25, `event ${count('event')}`)
  for (const type of ['red', 'item', 'friend', 'duel']) assert.ok(count(type) > 0.03, type)
  assert.equal(spaces.flatMap(s => s.next).length, 59)
  assert.equal(spaces.find(s => s.id === OLYMPUS.start).type, 'start')
})

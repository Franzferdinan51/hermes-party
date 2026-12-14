import assert from 'node:assert/strict'
import test from 'node:test'
import {BoardGame, ITEMS, ROUND_OPTIONS, SHOP_PRICES, STAR_PRICE, battlePayout, bonusStars, effectiveType,
  pickMinigame, rankStandings, spaceColor}
  from '../src/engine/engine.mjs'
import {chooseAction, randomMinigameResult, seededRng} from '../src/engine/cpu.mjs'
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

test('파티 규칙: 시작 코인과 최초 최고 잔액, 좌석별 시작금 우선 적용', () => {
  for (const startCoins of [10, 20, 30]) {
    const game = new BoardGame(loop(), {startCoins, coins: {p2: 0}})
    for (const p of game.state.players) {
      assert.equal(p.coins, p.id === 'p2' ? 0 : startCoins)
      assert.equal(p.stats.maxCoins, p.coins)
    }
  }
  assert.throws(() => new BoardGame(loop(), {startCoins: 15}), /startCoins/)
  assert.throws(() => new BoardGame(loop(), {bonusStars: 'all'}), /bonusStars/)
})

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

test('item space gives a valid item, capped at 3 held', () => {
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

test('shop: three distinct seeded items at fixed prices, buy one without spending a step', () => {
  const prices = {'double-dice': 6, 'triple-dice': 12, 'steal-item': 8, 'trap-hex': 8,
    'cursed-dice': 7, 'warp-swap': 12, 'golden-pipe': 18}
  assert.deepEqual(ITEMS, Object.keys(prices))
  assert.deepEqual(SHOP_PRICES, prices)
  const board = loop({fill: 'start'})
  board.spaces[1].shop = true
  const seen = new Set()
  for (let seed = 1; seed <= 25; seed += 1) {
    const setup = {players: ['p1'], seed, star: 'S', coins: {p1: 30}}
    const game = new BoardGame(board, setup)
    const copy = new BoardGame(board, setup)
    const roll = game.dispatch(ROLL)
    assert.deepEqual(copy.dispatch(ROLL), roll)
    const {phase, options, remaining} = game.state
    assert.equal(phase, 'shop')
    assert.equal(remaining, roll[0].total)
    assert.deepEqual(copy.state.options, options)
    assert.equal(options.length, 4)
    assert.equal(options.at(-1).id, 'leave')
    const stock = options.slice(0, 3)
    assert.equal(new Set(stock.map(o => o.id)).size, 3)
    for (const o of stock) {
      assert.ok(o.enabled && ITEMS.includes(o.id))
      assert.equal(o.cost, prices[o.id])
      seen.add(o.id)
    }
    const item = stock[0].id
    assert.throws(() => game.dispatch(choose(ITEMS.find(i => !stock.some(o => o.id === i)))), /unavailable/)
    const events = game.dispatch(choose(item))
    assert.deepEqual(events.find(e => e.type === 'shop-buy'),
      {type: 'shop-buy', player: 'p1', space: 'p1', item, cost: prices[item]})
    assert.deepEqual(copy.dispatch({type: 'shop-buy', item}), events)
    assert.deepEqual(playerOf(game, 'p1').items, [item])
    assert.equal(coinsOf(game, 'p1'), 30 - prices[item])
    assert.equal(playerOf(game, 'p1').space, `p${remaining + 1}`)
    assert.equal(game.state.phase, 'end')
    assert.throws(() => game.dispatch({type: 'shop-buy', item}), /shop/)
  }
  assert.deepEqual(seen, new Set(ITEMS))
})

test('shop: fork entry, leave, unaffordable choices, poor or full players pass through', () => {
  const board = loop({fill: 'start', next: {0: ['p1', 'p9']}})
  board.spaces[1].shop = true
  for (const [coins, items, offer] of [[6, [], true], [5, [], false], [25, Array(3).fill('double-dice'), false]]) {
    const game = new BoardGame(board, {players: ['p1'], star: 'S', coins: {p1: coins}, items: {p1: items}})
    const [roll] = game.dispatch(ROLL)
    game.dispatch(choose('p1'))
    if (offer) {
      assert.equal(game.state.phase, 'shop')
      assert.equal(game.state.remaining, roll.total)
      const disabled = game.state.options.find(o => !o.enabled)
      assert.ok(disabled.cost > coins)
      assert.throws(() => game.dispatch(choose(disabled.id)), /unavailable/)
      game.dispatch(choose('leave'))
    }
    assert.equal(game.state.phase, 'end')
    assert.equal(playerOf(game, 'p1').space, `p${roll.total + 1}`)
    assert.equal(coinsOf(game, 'p1'), coins)
    assert.deepEqual(playerOf(game, 'p1').items, items)
  }
})

const use = item => ({type: 'use-item', item})

test('steal-item: empty rivals are not targets and the glove is not wasted', () => {
  for (const players of [['p1'], ['p1', 'p2']]) {
    const game = new BoardGame(loop(), {players, items: {p1: ['steal-item']}})
    const before = game.state
    assert.ok(!before.usableItems.includes('steal-item'))
    assert.throws(() => game.dispatch(use('steal-item')), /not available/)
    assert.deepEqual(game.state, before)
    assert.deepEqual(game.trace, [])
  }
})

test('steal-item: seeded transfer into a full bag after using the glove, then roll only', () => {
  const bag = ['golden-pipe', 'triple-dice', 'trap-hex']
  const stolen = new Set()
  for (const seed of [1, 1000, 1700]) {
    const setup = {seed, players: ['p1', 'p2', 'p3'], star: 'S',
      items: {p1: ['double-dice', 'steal-item', 'double-dice'], p3: bag}}
    const game = new BoardGame(loop(), setup)
    const replay = new BoardGame(loop(), setup)
    assert.deepEqual(game.dispatch(use('steal-item')), replay.dispatch(use('steal-item')))
    assert.equal(game.state.phase, 'steal-item')
    assert.deepEqual(game.state.options.map(o => o.id), ['p3'])
    assert.throws(() => game.dispatch(choose('p2')), /unavailable/)
    assert.throws(() => game.dispatch(ROLL), /roll phase/)
    const events = game.dispatch(choose('p3'))
    assert.deepEqual(events, replay.dispatch(choose('p3')))
    const item = playerOf(game, 'p1').items[2]
    stolen.add(item)
    assert.deepEqual(events.find(e => e.type === 'steal-item'), {type: 'steal-item', player: 'p1', target: 'p3', item})
    assert.deepEqual(playerOf(game, 'p3').items, bag.filter(i => i !== item))
    assert.equal(game.state.phase, 'roll')
    assert.deepEqual(game.state.usableItems, [])
    assert.throws(() => game.dispatch(use(item)), /cannot use/)
    assert.equal(game.dispatch(ROLL)[0].values.length, 1)
  }
  assert.deepEqual(stolen, new Set(bag))
})

test('trap-hex: current space and every fork up to three steps, excluding start, stars and shops', () => {
  const board = loop({types: {2: 'star'}, starSpots: ['p2', 'S'], next: {1: ['p2', {to: 'p6', cost: 5}]}})
  board.spaces[6].shop = true
  const game = new BoardGame(board, {star: 'S', items: {p1: ['trap-hex']}})
  game.dispatch(use('trap-hex'))
  assert.equal(game.state.phase, 'trap-place')
  assert.deepEqual(new Map(game.state.options.map(o => [o.id, o.steps])), new Map([['p1', 1], ['p3', 3], ['p7', 2], ['p8', 3]]))
  for (const id of ['p0', 'p2', 'p4', 'p6', 'p9']) assert.throws(() => game.dispatch(choose(id)), /unavailable/)
  const events = game.dispatch(choose('p7'))
  assert.deepEqual(events, [{type: 'trap-place', player: 'p1', space: 'p7'}])
  assert.deepEqual(game.state.traps, {p7: 'p1'})
  assert.equal(game.state.phase, 'roll')
  assert.deepEqual(game.state.usableItems, [])
  const blocked = new BoardGame(loop({fill: 'star'}), {items: {p1: ['trap-hex']}})
  assert.deepEqual(blocked.state.usableItems, [])
  assert.throws(() => blocked.dispatch(use('trap-hex')), /not available/)
})

test('trap-hex: land only, owner immune, no stacking, one capped transfer before tile payout', () => {
  for (const [balance, amount] of [[12, 10], [2, 2], [0, 0]]) {
    // Seed 1 rolls 3, 4, 6, 8. Owner stops on p3; p2 passes it; p3 and p4 both land on it.
    const game = new BoardGame(loop(), {seed: 1, star: 'S', starts: {p3: 'p9', p4: 'p7'},
      coins: {p3: balance}, items: {p1: ['trap-hex'], p2: ['trap-hex']}})
    game.dispatch(use('trap-hex'))
    game.dispatch(choose('p3'))
    assert.equal(game.dispatch(ROLL).find(e => e.type === 'land').space, 'p3')
    game.dispatch(END)
    game.dispatch(use('trap-hex'))
    assert.ok(!game.state.options.some(o => o.id === 'p3'))
    game.dispatch(choose('p1'))
    game.dispatch(ROLL)
    game.dispatch(END)
    const snapshot = game.state
    assert.deepEqual(snapshot.traps, {p3: 'p1', p1: 'p2'})
    delete snapshot.traps.p3
    const events = game.dispatch(ROLL)
    assert.deepEqual(events.find(e => e.type === 'trap-trigger'),
      {type: 'trap-trigger', player: 'p3', owner: 'p1', space: 'p3', amount})
    assert.equal(playerOf(game, 'p3').stats.trapsTriggered, 1)
    assert.equal(playerOf(game, 'p1').stats.trapsTriggered, 0)
    assert.deepEqual(game.state.traps, {p1: 'p2'})
    assert.equal(coinsOf(game, 'p1'), 13 + amount)
    assert.equal(coinsOf(game, 'p3'), balance - amount + 3)
    game.dispatch(END)
    assert.ok(!game.dispatch(ROLL).some(e => e.type === 'trap-trigger'))
  }
})

test('trap-hex: current space is selectable, including when another player stands there', () => {
  const game = new BoardGame(loop(), {start: 'p5', items: {p1: ['trap-hex']}})
  game.dispatch(use('trap-hex'))
  assert.deepEqual(game.state.options.map(o => o.id), ['p5', 'p6', 'p7', 'p8'])
  game.dispatch(choose('p5'))
  assert.deepEqual(game.state.traps, {p5: 'p1'})
  assert.equal(coinsOf(game, 'p2'), 10)
})

test('shop: zero-step paths count correctly for star distance and must lead to a real space', () => {
  const board = loop({types: {3: 'star'}, starSpots: ['p3']})
  board.spaces[1].shop = board.spaces[2].shop = true
  const game = new BoardGame(board, {players: ['p1'], star: 'p3'})
  assert.equal(game.state.starDistance, 1)
  game.dispatch(ROLL)
  game.dispatch(choose('leave'))
  game.dispatch(choose('leave'))
  assert.equal(game.state.phase, 'star')
  board.spaces[2].next = ['p1', 'p3']
  assert.throws(() => new BoardGame(board), /shop cycle/)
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
  assert.deepEqual(events.at(-1), {type: 'duel-pick', player: 'p1', stakes: [10, 20, 'star']})
  assert.equal(game.state.phase, 'duel')
  const [duel] = game.dispatch(choose('p2', {stake: 10}))
  assert.deepEqual(duel, {type: 'duel', player: 'p1', rival: 'p2', stake: 10})
})

test('duel space (from the Frenzy): stake 10/20/star on a rival, resolved by a later duel result', () => {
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
  assert.equal(playerOf(game, 'p1').stats.duelsWon, 1)
  assert.equal(coinsOf(game, 'p1'), c1 + 10)
  assert.equal(coinsOf(game, 'p2'), c2 - 10)
  assert.equal(game.state.phase, 'end')

  // 6턴 결투에서 p2가 가진 7코인까지만 가져올 수 있다.
  const duelEvery2 = {0: 'duel', 2: 'duel', 4: 'duel', 6: 'duel', 8: 'duel', 10: 'duel'}
  const poor = new BoardGame(loop({fill: 'red', types: duelEvery2}),
    {seed: 37, players: ['p1', 'p2'], star: 'S', rounds: 10, coins: {p2: 4}})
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
  draw.dispatch(choose('p2', {stake: 10}))
  draw.dispatch({type: 'duel-result', winner: null})
  assert.deepEqual(draw.state.players.map(p => p.coins), before)
})

test('cursed-dice locks rival next roll to 1-3, warp-swap trades spaces, inactive star pays blue coins', () => {
  const g = new BoardGame(loop({types: {3: 'star'}}), {seed: 2, players: ['p1', 'p2'], star: 'S',
    starts: {p1: 'p0', p2: 'p6'}, items: {p1: ['cursed-dice', 'warp-swap']}})
  g.dispatch(use('cursed-dice'))
  assert.deepEqual(g.dispatch(choose('p2')), [{type: 'curse', player: 'p1', target: 'p2'}])
  assert.equal(playerOf(g, 'p2').cursed, true)
  g.dispatch(ROLL); g.dispatch(END)
  const r2 = g.dispatch(ROLL).find(e => e.type === 'roll')
  assert.equal(r2.cursed, true)
  assert.ok(r2.total >= 1 && r2.total <= 3, `cursed roll ${r2.total}`)
  assert.equal(playerOf(g, 'p2').cursed, false)
  g.dispatch(END)
  g.dispatch({type: 'minigame-result', ranking: ['p1', 'p2'], winners: ['p1']})
  const s1 = playerOf(g, 'p1').space, s2 = playerOf(g, 'p2').space
  g.dispatch(use('warp-swap'))
  assert.deepEqual(g.dispatch(choose('p2')), [{type: 'warp-swap', player: 'p1', target: 'p2', from: s1, to: s2}])
  assert.equal(playerOf(g, 'p1').space, s2)
  assert.equal(playerOf(g, 'p2').space, s1)
  // 비활성 star 칸 착지 시 빈 꽝이 아니라 파란 칸 코인(+3c)을 지급한다.
  const starTile = new BoardGame(loop({fill: 'star'}), {seed: 1, players: ['p1'], star: 'S', coins: {p1: 10}})
  starTile.dispatch(ROLL)
  assert.equal(coinsOf(starTile, 'p1'), 13)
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

test('event-result: seeded game and gameSeed are public, replayable and cover all six games', () => {
  const seen = new Set()
  for (let seed = 1; seed <= 50; seed += 1) {
    // With the star supplied, the first roll is three: L5 -> L8 (event).
    const setup = {seed, start: 'L5', star: 'L14', players: ['p1']}
    const game = new BoardGame(OLYMPUS, setup)
    const replay = new BoardGame(OLYMPUS, setup)
    const encounter = game.dispatch(ROLL).at(-1)
    assert.equal(encounter.type, 'encounter')
    assert.ok(EVENT_GAMES.includes(encounter.game))
    assert.ok(Number.isInteger(encounter.gameSeed) && encounter.gameSeed >= 0 && encounter.gameSeed < 2 ** 32)
    seen.add(encounter.game)
    assert.equal(game.state.encounter.game, encounter.game)
    assert.equal(game.state.encounter.gameSeed, encounter.gameSeed)
    const result = {type: 'event-result', coinsDelta: 100, item: 'trap-hex', warpTo: 'E5', label: 'Jackpot'}
    const events = game.dispatch(result)
    assert.deepEqual(game.trace.at(-1).action, {...result, coinsDelta: 25})
    assert.equal(events.at(-1).type, 'event-resolved')
    assert.equal(events.at(-1).label, result.label)
    assert.equal(game.state.phase, 'end')
    assert.equal(game.state.encounter, null)
    assert.equal(playerOf(game, 'p1').stats.happenings, 1)
    assert.equal(coinsOf(game, 'p1'), 35)
    assert.deepEqual(playerOf(game, 'p1').items, ['trap-hex'])
    assert.equal(playerOf(game, 'p1').space, 'E5')
    assert.throws(() => game.dispatch(result), /event/)
    for (const entry of game.trace) assert.deepEqual(replay.dispatch(entry.action), entry.events)
    assert.deepEqual(replay.state, game.state)
  }
  assert.deepEqual(seen, new Set(EVENT_GAMES))
})

test('event-result: validate before mutation, clamp loss, respect bag limit and legacy choose', () => {
  const setup = {start: 'L5', star: 'L14', players: ['p1'], coins: {p1: 50}, items: {p1: ITEMS.slice(0, 3)}}
  const game = new BoardGame(OLYMPUS, setup)
  const result = {type: 'event-result', coinsDelta: -100, item: 'random'}
  assert.throws(() => game.dispatch(result), /event/)
  game.dispatch(ROLL)
  const before = game.state
  for (const invalid of [{item: 'not-an-item'}, {warpTo: 'no-such-space'}, {coinsDelta: Infinity},
    {coinsDelta: '25'}, {coinsDelta: 0.5}, {label: {}}]) {
    assert.throws(() => game.dispatch({...result, ...invalid}))
    assert.deepEqual(game.state, before)
    assert.equal(game.trace.length, 1)
  }
  const events = game.dispatch(result)
  assert.equal(coinsOf(game, 'p1'), 35)
  assert.equal(events.find(e => e.type === 'item').action, 'full')
  assert.deepEqual(playerOf(game, 'p1').items, setup.items.p1)
  const legacy = new BoardGame(OLYMPUS, setup)
  legacy.dispatch(ROLL)
  legacy.dispatch(choose(legacy.state.options.find(o => o.enabled).id))
  assert.equal(legacy.state.phase, 'end')
})

test('round minigame waits for every roll, landing, event result and end, including the last seat', () => {
  for (let n = 1; n <= 4; n += 1) {
    const board = loop({fill: 'event', events: [{id: 'gift', title: 'Gift', lines: []}]})
    const players = P4.slice(0, n)
    const game = new BoardGame(board, {players, star: 'S', rounds: 1})
    for (const id of players) {
      assert.equal(game.state.active, id)
      const roll = game.dispatch(ROLL)
      assert.deepEqual(roll.filter(e => ['roll', 'land', 'encounter'].includes(e.type)).map(e => e.type),
        ['roll', 'land', 'encounter'])
      assert.throws(() => game.dispatch(END), /completed turn/)
      const resolved = game.dispatch({type: 'event-result', coinsDelta: 0})
      assert.equal(game.state.pending, null)
      assert.ok(![...roll, ...resolved].some(e => e.type === 'minigame'))
      const [event] = game.dispatch(END)
      assert.equal(event.type, id === players.at(-1) ? 'minigame' : 'handoff')
    }
    assert.equal(game.state.phase, 'minigame')
    assert.deepEqual(Object.keys(game.state.pending.colors), players)
    assert.ok(game.state.players.every(p => p.lastSpace === 'event' && p.stats.happenings === 1))
  }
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
    game = new BoardGame(loop(), {seed, players: P4, star: 'S'})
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
    team = new BoardGame(loop(), {seed, players: P4, star: 'S'})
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
    game = new BoardGame(loop(), {seed, players: P4, star: 'S', coins: {p4: 0}})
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
  assert.deepEqual([...prizes].sort(), ['coins-20', 'golden-pipe', 'star', 'swap-first'])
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

test('파티 규칙: 클래식은 기존 순서·동률을 유지하고 파티는 세 부문을 더한다', () => {
  const players = [
    {id: 'a', stats: {minigameCoins: 10, maxCoins: 30, happenings: 1, steps: 80, itemsUsed: 3, redSpaces: 2}},
    {id: 'b', stats: {minigameCoins: 5, maxCoins: 30, happenings: 2, steps: 60, itemsUsed: 3, redSpaces: 4}},
  ]
  const classic = bonusStars(players)
  assert.equal(classic.length, 3)
  assert.deepEqual(bonusStars(players, 'classic'), classic)
  assert.deepEqual(bonusStars(players, 'party'), [...classic,
    {kind: 'running', title: 'Running Star', value: 80, players: ['a']},
    {kind: 'item', title: 'Item Star', value: 3, players: ['a', 'b']},
    {kind: 'unlucky', title: 'Unlucky Star', value: 4, players: ['b']},
  ])
  assert.deepEqual(bonusStars(players, 'off'), [])
})

test('파티 규칙: 5턴 Quick을 포함하고 기본값은 10턴이다', () => {
  assert.deepEqual(ROUND_OPTIONS, [5, 10, 15, 20])
  assert.equal(new BoardGame(OLYMPUS).state.rounds, 10)
})

for (const [rounds, frenzy, mode, awards, startCoins] of [
  [5, 4, 'classic', 2, 10],
  [10, 6, 'classic', 3, 10], [15, 11, 'party', 6, 20], [20, 16, 'off', 0, 30],
]) {
  test(`파티 규칙: CPU ${rounds}턴 완주 · ${frenzy}턴 프렌지 · ${mode} · 기록표`, () => {
    const game = new BoardGame(OLYMPUS, {rounds, bonusStars: mode, startCoins, seed: rounds})
    const rng = seededRng(rounds), log = []
    for (let i = 0; i < 5000; i++) {
      const state = game.state
      if (state.phase === 'results') break
      const action = state.phase === 'minigame' ? randomMinigameResult(state.pending, state.order, rng)
        : state.phase === 'duel-result' ? {type: 'duel-result', winner: state.pending.rival} : chooseAction(state, rng)
      log.push(...game.dispatch(action))
    }
    const events = type => log.filter(e => e.type === type)
    assert.equal(log.at(-1).type, 'results')
    assert.equal(game.state.round, rounds)
    assert.equal(events('minigame-result').length, rounds)
    assert.deepEqual(events('frenzy'), [{type: 'frenzy', round: frenzy, roundsLeft: rounds - frenzy + 1}])
    assert.equal(events('bonus-star').length, awards)
    for (const {id, stars, stats} of log.at(-1).standings) {
      const mine = type => events(type).filter(e => e.player === id)
      assert.deepEqual(stats, playerOf(game, id).stats)
      assert.equal(stats.steps, mine('roll').reduce((sum, e) => sum + e.total, 0))
      assert.equal(stats.itemsUsed, mine('item').filter(e => e.action === 'use').length)
      assert.equal(stats.redSpaces, mine('land').filter(e => e.kind === 'red').length)
      assert.equal(stats.starsBought, mine('star').filter(e => e.reason !== 'frenzy').length)
      assert.equal(stats.minigamesWon, events('minigame-result').filter(e => e.winners.includes(id)).length)
      assert.equal(stats.duelsWon, events('duel-result').filter(e => e.winner === id).length)
      assert.equal(stats.trapsTriggered, mine('trap-trigger').length)
      const duelStars = events('duel-result').reduce((s, e) => s + (e.star ? (e.winner === id ? e.star : e.loser === id ? -e.star : 0) : 0), 0)
      assert.equal(stars, mine('star').length + duelStars + events('bonus-star').filter(e => e.players.includes(id)).length)
    }
  })
}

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

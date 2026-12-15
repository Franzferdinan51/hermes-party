import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Input} from '../src/ui/input.mjs'
import {EVENT_GAMES} from '../src/engine/boards/olympus.mjs'
import {createEventGame} from '../src/ui/event-games.mjs'

const audioSlots = JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url))).sfx
const audio = {sfx(name) { assert.ok(audioSlots[name], name) }}
const payouts = {
  'three-chests': [12, 5, -6], 'clock-strike': [12, -5], 'oracle-doors': [10, -6],
  'coin-wheel': [12, 'swap-coins', 'warp-top', 'random', -5, -8], 'scale-bet': [0, 10, -6], 'hermes-slots': [12, 5, -4],
}

for (const id of EVENT_GAMES) test(`${id}: seeded CPU finishes in 5–10s, independent of frame rate`, () => {
  const play = (seed, fps) => {
    const game = createEventGame(id, {seed, seat: 2, cpu: true, audio})
    let frames = 0
    while (!game.done && frames < 10 * fps) { game.update(1 / fps); frames++ }
    assert.ok(game.done && frames >= 5 * fps, `${id} ${frames / fps}s`)
    const result = structuredClone(game.result)
    assert.ok(result.label && Number.isInteger(result.coinsDelta))
    assert.ok(result.warpTo === null || result.warpTo === 'L20')
    game.update(1); assert.deepEqual(game.result, result)
    return result
  }
  const seen = new Set()
  for (let seed = 0; seed < 96; seed++) {
    const result = play(seed, 60)
    assert.deepEqual(play(seed, 24), result)
    const key = result.swapCoins ? 'swap-coins' : result.warpTo ? 'warp-top' : (result.coinsDelta === 0 && result.item ? result.item : result.coinsDelta)
    seen.add(key)
  }
  assert.deepEqual(seen, new Set(payouts[id]))
})

function human(id, coins = 10) {
  const input = new Input()
  const game = createEventGame(id, {seed: 17, seat: 2, cpu: false, input, audio, coins})
  function step(dt, key, seat = 2) {
    if (typeof key === 'object') input.pointer(key)
    else if (key) input.fresh.add(`${seat}:${key}`)
    game.update(dt); input.endStep()
  }
  return {game, step}
}

test('clock-strike: only three consecutive golden hits win; a miss freezes the result immediately', () => {
  for (const hits of [0, 1, 2, 3]) {
    const {game, step} = human('clock-strike')
    step(0.6); step(0, 'a', 0); assert.equal(game.result, null)
    let previousSpeed = 0
    for (let i = 0; i < hits; i++) {
      const before = game.angle
      step(0.1); assert.ok(game.angle - before > previousSpeed); previousSpeed = game.angle - before
      for (let f = 0; f < 180 && game.angle < game.target; f++) step(1 / 60)
      assert.equal(game.result, null); step(1 / 60, i === 1 ? {x: 317, y: 186} : 'a')
    }
    if (hits < 3) step(1 / 60, 'a')
    assert.equal(game.result.coinsDelta, hits === 3 ? 12 : -5)
    const prior = game.result; step(10, 'a'); assert.ok(game.done); assert.deepEqual(game.result, prior)
  }
})

test('three-chests and oracle-doors: left / confirm and tapping the same prize agree', () => {
  for (const id of ['three-chests', 'oracle-doors']) {
    const seen = new Set()
    for (const i of [0, 1, 2]) {
      const key = human(id), tap = human(id)
      key.step(5); tap.step(5)
      if (i !== 1) key.step(0.02, i === 0 ? 'left' : 'right')
      key.step(0.02, 'a'); tap.step(0.02, {x: [180, 320, 460][i], y: 180})
      assert.deepEqual(tap.game.result, key.game.result)
      seen.add(key.game.result.coinsDelta)
    }
    assert.deepEqual(seen, new Set(payouts[id]))
  }
})

test('three-chests: 7–9 seeded shuffles that speed up, with fakes, and a 50–60% CPU', () => {
  const counts = new Set(), kinds = new Set()
  let hits = 0
  for (let seed = 0; seed < 200; seed++) {
    const game = createEventGame('three-chests', {seed, cpu: true, audio})
    const twin = createEventGame('three-chests', {seed, cpu: false})
    assert.deepEqual([twin.orders, twin.moves, twin.cuts], [game.orders, game.moves, game.cuts])
    const n = game.moves.length, spans = game.cuts.slice(1).map((c, i) => c - game.cuts[i])
    counts.add(n); game.moves.forEach(m => kinds.add(m.kind))
    assert.ok(n >= 7 && n <= 9, `${seed}: ${n}`)
    assert.equal(game.orders.length, n + 1); assert.equal(game.ready, game.cuts.at(-1))
    assert.ok(game.cuts[0] < 1.1 && game.ready <= 5 && spans.every(d => d >= 0.25), `${seed}: ${spans}`)
    // 같은 종류끼리 비교하면 뒤 교환이 앞 교환보다 확실히 짧다.
    const base = spans.map((d, i) => d / {wide: 1.15, rotate: 1.2}[game.moves[i].kind] || d)
    assert.ok(base.at(-1) < base[0] * 0.6 && base.every((d, i) => !i || d < base[i - 1]), `${seed}: ${base}`)
    for (const [i, m] of game.moves.entries()) if (m.kind === 'fake') assert.deepEqual(m.pair, game.moves[i - 1].pair)
    for (const order of game.orders) assert.deepEqual([...order].sort((a, b) => a - b), [-6, 5, 12])
    while (!game.done) game.update(1 / 60)
    hits += game.result.coinsDelta === 12
  }
  assert.deepEqual(counts, new Set([7, 8, 9]))
  assert.deepEqual(kinds, new Set(['swap', 'wide', 'rotate', 'fake']))
  assert.ok(hits >= 100 && hits <= 120, `CPU grand chest ${hits}/200`)
})

test('three-chests: chests glide along arcs, never jump between frames', () => {
  // 상자 중심은 translate(x, y)로 들어온다. 매 tick 그린 좌표가 직전 tick의 어느 상자와도 멀지 않아야 한다.
  const labels = []
  const centers = game => {
    const at = []
    const g = {globalAlpha: 1, save() {}, restore() {}, translate(x, y) { if (y > 120 && y < 250) at.push([x, y]) },
      fillText(s) { labels.push(s) }, measureText(s) { return {width: s.length * 6} }}
    for (const op of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'fillRect', 'scale']) g[op] = () => {}
    labels.length = 0; game.draw(g); return at
  }
  for (const seed of [3, 17, 965]) {
    const game = createEventGame('three-chests', {seed, cpu: false})
    game.tick = 60; centers(game)
    for (const tag of ['+12', '+5', '−6']) assert.ok(labels.includes(tag), `${seed}: reveal shows ${tag}`)
    game.tick = 0
    let prev = centers(game), moved = 0
    while (game.t < game.ready + 0.1) {
      game.tick++
      const frame = centers(game)
      for (const [x, y] of frame) {
        const near = Math.min(...prev.map(([px, py]) => Math.hypot(px - x, py - y)))
        assert.ok(near <= 20, `${seed} t=${game.t.toFixed(3)} jump ${near.toFixed(1)}px`)
        if (near > 0.5) moved++
      }
      prev = frame
    }
    assert.ok(moved > 100)
  }
})

test('P1 arrows navigate choices only in a solo session', () => {
  const target = new EventTarget(), input = new Input()
  input.attach(target)
  const pay = (seats, code) => {
    input.setHumanSeats(seats)
    const game = createEventGame('three-chests', {seed: 17, seat: 0, input, audio})
    game.update(5)
    for (const key of [code, 'KeyF']) {
      target.dispatchEvent(Object.assign(new Event('keydown'), {code: key})); game.update(1/60); input.endStep()
      target.dispatchEvent(Object.assign(new Event('keyup'), {code: key}))
    }
    return game.result.coinsDelta
  }
  assert.equal(pay([0], 'ArrowLeft'), pay([0], 'KeyA'))
  assert.notEqual(pay([0, 1], 'ArrowLeft'), pay([0], 'KeyA'))
})

test('scale-bet: pass is free, no credit, and betting exposes both timing outcomes', () => {
  for (const coins of [4, 10]) {
    const {game, step} = human('scale-bet', coins)
    step(1); step(0, {x: coins < 5 ? 400 : 380, y: 248}); assert.equal(game.result.coinsDelta, 0)
  }
  const poor = human('scale-bet', 4); poor.step(1); poor.step(0, 'a'); assert.equal(poor.game.result.coinsDelta, 0)
  const seen = new Set()
  for (let i = 1; i <= 20; i++) {
    const {game, step} = human('scale-bet'); step(1); step(i / 20, 'a'); assert.equal(game.result, null)
    step(0, {x: 320, y: 188}); seen.add(game.result.coinsDelta)
  }
  assert.deepEqual(seen, new Set([10, -6]))
})

test('coin-wheel: brake coasts once and pays the wedge beneath the top pointer', () => {
  const {game, step} = human('coin-wheel'); step(2); const start = game.angle
  step(0.5, {x: 319, y: 188}); assert.ok(game.angle > start); assert.equal(game.result, null)
  step(0.8, 'a'); const {item, warpTo, swapCoins, coinsDelta} = game.result
  const pointer = (270 - game.angle * 180 / Math.PI % 360 + 360) % 360
  const actual = swapCoins ? 'swap-coins' : warpTo ? 'warp-top' : (item ?? coinsDelta)
  assert.equal(actual, [12, 'swap-coins', 'warp-top', 'random', -5, -8][Math.floor((pointer + 30) / 60) % 6])
})

test('hermes-slots: one tap stops one reel, matching the symbols under the payline', () => {
  for (const symbols of [[0, 0, 0], [2, 1, 2], [3, 0, 2]]) {
    const {game, step} = human('hermes-slots'); step(0.8)
    symbols.forEach((symbol, i) => {
      for (let f = 0; f < 90 && Math.round(game.reel(i)) % 4 !== symbol; f++) step(1 / 60)
      assert.equal(game.result, null); step(0.02, i === 1 ? 'a' : {x: 320, y: 200})
      assert.deepEqual(game.stops, symbols.slice(0, i + 1))
    })
    assert.equal(game.result.coinsDelta, [12, 5, -4][new Set(symbols).size - 1])
    assert.equal(game.result.item, new Set(symbols).size === 1 ? 'random' : null)
  }
})

test('six overlays: idle timeouts, stable path-only rendering and no draw-driven changes', () => {
  for (const id of EVENT_GAMES) {
    const {game, step} = human(id), idle = human(id)
    const labels = [], stack = []
    const g = {globalAlpha: 1, save() { stack.push(this.globalAlpha) }, restore() { this.globalAlpha = stack.pop() },
      fillText(s) { labels.push(s) }, measureText(s) { return {width: s.length * 6} }}
    for (const op of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'fillRect', 'scale', 'translate']) g[op] = () => {}
    for (let i = 0; i < 20; i++) {
      step(0.5); labels.length = 0; game.draw(g); const frame = labels.splice(0)
      assert.ok(frame.length); game.draw(g); assert.deepEqual(labels, frame); assert.equal(stack.length, 0)
    }
    idle.step(10); assert.ok(game.done); assert.deepEqual(game.result, idle.game.result)
  }
})

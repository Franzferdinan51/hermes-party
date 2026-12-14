// Seat map (repair D2): ctx.players in SEAT order with a `seat` field, ctx.input maps index -> seat keys.
// For all 22 minigames, with seats [0,2,3] on (seat 1 OFF) and a turn order different from seat order,
// pressing seat 2's keys moves P3 first (shared motion or collisions can also affect other players),
// and every tag drawn right above a sprite (within TAG_R px) is that sprite's own seat.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MINIGAMES} from '../src/minigames/registry.mjs'
import {Input} from '../src/ui/input.mjs'
import {seatOrderedPlayers, minigameInput} from '../src/scenes/seats.mjs'
import {SelectScene} from '../src/scenes/select.mjs'

const DT = 1 / 60
const SECONDS = 14
// Turn order (what the board passes) differs from seat order on purpose.
const PEOPLE = [{id: 'dev-s3', name: 'Dev Three', cpu: false, seat: 3}, {id: 'dev-s0', name: 'Dev Zero', cpu: false, seat: 0},
  {id: 'dev-s2', name: 'Dev Two', cpu: false, seat: 2}]
const TEAMS = {
  '1v3': {'dev-s0': 'A', 'dev-s2': 'B', 'dev-s3': 'B'},
  // seat 2 types first for its team, so its own presses decide when it hops
  '2v2': {'dev-s0': 'A', 'dev-s2': 'B', 'dev-s3': 'B'},
}
// rate-limit-dash's camera follows the race leader and spreads runners sharing a lane (draw-only), so other
// runners' screen x legitimately shifts when P3 moves; there only their frame and height must stay the same.
const SCROLLS_X = new Set(['rate-limit-dash'])
// A shared field, race, or score can move other sprites after the first input. Test the
// initial response before those effects, then keep checking seat labels even in a pile-up.
const COUPLED = new Set(['token-rush', 'grounding-check', 'cache-eviction', 'branch-prediction', 'all-reduce',
  'gradient-descent', 'tug-of-weights', 'rate-limit-dash',
  'scroll-squirm',   // shoulder checks and elimination
  'domino-rush',     // all lanes project relative to the same race progress
  'hades-roulette',  // only the active player pulls; later turns and knockouts shift
  'chariot-hockey',  // paddle collisions and goal shake
  'chariot-coaster', // riders lean together and both carts share a track projection
  'pair-programming', // sync fever blasts a gust into the rival balloon
])
// Tag check: a sprite counts when some tag is drawn within TAG_R px of its head; it passes when one of its own tags
// is within STACK px of the nearest tag (players stacked on one spot draw tags a few px apart). Mid-move frames of
// the new games (a tumble down a lane, a runner passing under the solo's tag) can put a foreign tag nearer for a few
// frames, so each seat must pass in >= TAG_OK of its checked frames; a seat swap scores ~0.
const TAG_R = 40
const STACK = 4
const TAG_OK = 0.9
const P3_DIRS = ['KeyJ', 'KeyL', 'KeyI', 'KeyK']

function rngFrom(seed) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function frameSet(id) {
  return [0, 1, 2, 3].map(f => ({pid: id, f, complete: true, width: 100, height: 100, naturalWidth: 100, naturalHeight: 100}))
}

// Recording 2D context: tracks the transform; logs sprite draws (by player id) and P# labels in world coords.
function recG() {
  let m = [1, 0, 0, 1, 0, 0]
  const stack = []
  const log = {sprites: [], labels: []}
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
  const mul = (a, b, c, d, e, f) => { m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]] }
  const api = {
    save() { stack.push(m) }, restore() { m = stack.pop() ?? [1, 0, 0, 1, 0, 0] },
    translate(x, y) { mul(1, 0, 0, 1, x, y) }, scale(x, y) { mul(x, 0, 0, y, 0, 0) },
    rotate(r) { const c = Math.cos(r), s = Math.sin(r); mul(c, s, -s, c, 0, 0) },
    setTransform(a, b, c, d, e, f) { m = typeof a === 'object' ? [1, 0, 0, 1, 0, 0] : [a, b, c, d, e, f] },
    resetTransform() { m = [1, 0, 0, 1, 0, 0] }, transform(a, b, c, d, e, f) { mul(a, b, c, d, e, f) },
    drawImage(img, ...a) {
      if (!img || img.pid === undefined) return
      const [dx, dy] = a.length >= 8 ? [a[4], a[5]] : [a[0], a[1]]
      const [dw, dh] = a.length >= 8 ? [a[6], a[7]] : a.length >= 4 ? [a[2], a[3]] : [img.width, img.height]
      const [x0, y0] = pt(dx, dy), [x1, y1] = pt(dx + dw, dy + dh)
      log.sprites.push({pid: img.pid, f: img.f, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, y0})
    },
    fillText(s, x, y) {
      if (/^Turn · P/.test(s)) log.turn = s
      if (/^Lever /.test(s)) log.lever = s
      const hit = /^P([1-4])\b/.exec(String(s))
      if (hit) { const [X, Y] = pt(x, y); log.labels.push({seat: Number(hit[1]) - 1, text: String(s), x: X, y: Y}) }
    },
    measureText: s => ({width: String(s).length * 6}),
    createLinearGradient: () => ({addColorStop() {}}), createRadialGradient: () => ({addColorStop() {}}),
    createPattern: () => null, getImageData: () => ({data: new Uint8ClampedArray(4)}),
  }
  const g = new Proxy(api, {get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true }})
  return {g, log}
}

// Drive the physical shared-keyboard bindings through Input, not its internal seat sets.
function press(target, frame) {
  const key = (type, code) => target.dispatchEvent(Object.assign(new Event(type), {code}))
  if (frame % 12 === 0) {
    const index = (frame / 12) % P3_DIRS.length
    if (frame) key('keyup', P3_DIRS.at(index - 1))
    key('keydown', P3_DIRS[index])
  }
  if (frame % 18 === 0) key('keydown', 'KeyH')
  if (frame % 18 === 1) key('keyup', 'KeyH')
}

function run(mod, seed, pressing) {
  const input = new Input(), target = new EventTarget()
  input.attach(target)
  const teams = TEAMS[mod.kind] ?? {}
  const players = seatOrderedPlayers(PEOPLE, {team: id => teams[id] ?? null, frames: frameSet})
  const ctx = {width: 640, height: 360, players, input: minigameInput(input, players), sfx() {}, rng: rngFrom(seed), speed: 1}
  const inst = mod.create(ctx)
  const frames = []
  for (let i = 0; i < SECONDS * 60; i += 1) {
    input.endStep()
    if (pressing) press(target, i)
    const r = inst.update(DT)
    const {g, log} = recG()
    inst.draw(g)
    frames.push(log)
    if (r) break
  }
  inst.dispose?.()
  return {players, frames}
}

const pos = (log, pid) => log.sprites.filter(s => s.pid === pid)

test('seat-ordered ctx.players: index = position, seat kept, input reads that seat', () => {
  const players = seatOrderedPlayers(PEOPLE)
  assert.deepEqual(players.map(p => [p.id, p.index, p.seat]), [['dev-s0', 0, 0], ['dev-s2', 1, 2], ['dev-s3', 2, 3]])
  const input = new Input()
  const view = minigameInput(input, players)
  input.held.add('2:right'); input.fresh.add('2:a')
  assert.equal(view.down(1, 'right'), true)
  assert.equal(view.pressed(1, 'a'), true)
  assert.equal(view.down(0, 'right') || view.down(2, 'right'), false)
})

for (const mod of MINIGAMES) {
  test(`${mod.id}: seat 2 keys drive P3; tags follow seats`, () => {
    const seed = 3
    const idle = run(mod, seed, false)
    const busy = run(mod, seed, true)
    // 1) Labels: no "P2" (seat 1 is OFF); each drawn sprite's nearest tag is its own seat.
    let checked = 0
    const ok = Object.fromEntries(PEOPLE.map(p => [p.id, [0, 0]]))
    for (const {frames} of [idle, busy]) {
      for (const log of frames) {
        assert.ok(!log.labels.some(l => l.seat === 1), `${mod.id}: a P2 label is drawn although seat 1 is OFF`)
        if (!log.labels.length) continue
        for (const p of PEOPLE) {
          for (const s of pos(log, p.id)) {
            const dist = l => Math.hypot(l.x - s.cx, l.y - s.y0)
            const near = log.labels.reduce((b, l) => { const d = dist(l); return d < b.d ? {d, l} : b }, {d: Infinity})
            if (near.d > TAG_R) continue
            // Two players stacked on one spot draw their tags at the same point: either tag at that distance is fine.
            const own = log.labels.some(l => l.seat === p.seat && dist(l) <= near.d + STACK)
            if (!COUPLED.has(mod.id)) assert.ok(own, `${mod.id}: sprite of seat ${p.seat} is tagged ${near.l.text}`)
            ok[p.id][0] += own ? 1 : 0
            ok[p.id][1] += 1
            checked += 1
          }
        }
      }
    }
    assert.ok(checked > 100, `${mod.id}: only ${checked} sprite/tag pairs checked`)
    for (const p of PEOPLE) {
      const [good, all] = ok[p.id]
      assert.ok(all > 30 && good / all >= TAG_OK, `${mod.id}: seat ${p.seat} carries its own tag in ${good}/${all} frames`)
    }
    // 2) The first differing frame must include P3. Independent seats stay unchanged throughout.
    const n = Math.min(idle.frames.length, busy.frames.length)
    const moved = Object.fromEntries(PEOPLE.map(p => [p.id, 0]))
    let first = null
    for (let i = 0; i < n; i += 1) {
      for (const p of PEOPLE) {
        const a = pos(idle.frames[i], p.id), b = pos(busy.frames[i], p.id)
        const skipX = p.id !== 'dev-s2' && SCROLLS_X.has(mod.id)
        const d = a.length !== b.length ? (skipX ? 0 : 1) : a.reduce((sum, s, k) =>
          sum + (skipX ? 0 : Math.abs(s.cx - b[k].cx)) + Math.abs(s.y0 - b[k].y0) + (s.f !== b[k].f ? 1 : 0), 0)
        moved[p.id] += d
        if (d > 0 && first === null) first = {i, ids: new Set()}
        if (d > 0 && first?.i === i) first.ids.add(p.id)
      }
    }
    assert.ok(moved['dev-s2'] > 0, `${mod.id}: seat 2 keys did not move the P3 character ${JSON.stringify(moved)}`)
    assert.ok(first.ids.has('dev-s2'), `${mod.id}: frame ${first.i} first differs for ${[...first.ids]}, not P3`)
    if (mod.id === 'hades-roulette') {
      const frame = busy.frames[first.i]
      assert.equal(frame.turn, 'Turn · P3')
      assert.notEqual(frame.lever, idle.frames[first.i].lever, 'P3 changes the lever on its turn')
    }
    if (mod.id === 'chariot-coaster') {
      // A lean moves the entire cart. Only the rider who pumped should be airborne.
      const pumping = busy.frames[first.i].sprites.filter(s => s.f === 3).map(s => s.pid)
      assert.deepEqual(pumping, ['dev-s2'])
    }
    if (COUPLED.has(mod.id)) return
    assert.equal(moved['dev-s0'], 0, `${mod.id}: seat 2 keys moved P1 ${JSON.stringify(moved)}`)
    assert.equal(moved['dev-s3'], 0, `${mod.id}: seat 2 keys moved P4 ${JSON.stringify(moved)}`)
  })
}

// R2-2: one pointer click on a seat card = one mode step; the tap's synthetic P1 `a` is not a second step.
function selectRig() {
  const target = new EventTarget()
  const input = new Input()
  input.attach(target, (x, y) => ({x, y}))
  const fire = (type, props) => target.dispatchEvent(Object.assign(new Event(type), props))
  const app = {
    input, rng: Math.random, startGame() {},
    roster: Array.from({length: 35}, (_, i) => ({login: `dev${i}`, name: `Dev ${i}`})),
    audio: new Proxy({}, {get: () => () => {}}),
  }
  const scene = new SelectScene(app)
  const frame = () => { scene.update(1 / 60); input.endStep() }
  for (let i = 0; i < 30; i += 1) frame()   // past the 0.3 s entry guard
  const click = (x, y) => { fire('pointerdown', {clientX: x, clientY: y}); frame() }
  const key = code => { fire('keydown', {code, repeat: false}); frame(); fire('keyup', {code}) }
  return {scene, click, key, modes: () => scene.seats.map(s => s.mode)}
}

test('select: one click on a seat card advances its mode exactly one step', () => {
  const {click, modes} = selectRig()
  assert.deepEqual(modes(), ['human', 'cpu', 'cpu', 'cpu'])
  const p3 = [8 + 2 * 158 + 75, 30]
  click(...p3); assert.deepEqual(modes(), ['human', 'cpu', 'off', 'cpu'])
  click(...p3); assert.deepEqual(modes(), ['human', 'cpu', 'human', 'cpu'])
  click(...p3); assert.deepEqual(modes(), ['human', 'cpu', 'cpu', 'cpu'])
  click(8 + 75, 30); assert.deepEqual(modes(), ['cpu', 'cpu', 'cpu', 'cpu'])
})

test('select: keyboard seat paths unchanged; a click elsewhere is not a P1 `a`', () => {
  const {scene, click, key, modes} = selectRig()
  key('KeyF'); assert.deepEqual(modes(), ['cpu', 'cpu', 'cpu', 'cpu'])         // P1 A on seat 1
  key('KeyD'); key('Enter'); assert.deepEqual(modes(), ['cpu', 'off', 'cpu', 'cpu']) // cursor -> P2, P2 A
  click(600, 200); assert.deepEqual(modes(), ['cpu', 'off', 'cpu', 'cpu'])     // empty space: nothing
  assert.equal(scene.cursor, 1)
})

test('select pick: one click on a grid cell moves the cursor, a second click locks it', () => {
  const {scene, click, key} = selectRig()
  key('KeyS'); key('KeyS'); key('KeyF')   // seats -> rules -> START
  assert.equal(scene.stage, 'pick')
  const p1 = scene.seats[0]
  const cell1 = [140 + 44 + 20, 76 + 20]
  click(...cell1); assert.equal(p1.cell, 1); assert.equal(p1.locked, null)
  click(...cell1); assert.equal(p1.locked, 'dev1')
})

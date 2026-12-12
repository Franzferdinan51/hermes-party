// Shell unit tests: registry, roster, audio curves/ducking constants, coroutine, transition cover time.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MINIGAMES, BY_KIND, BY_ID, pickMinigame, MinigameBag} from '../src/minigames/registry.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {equalPowerCurve, DUCK_DB, DUCK_GAIN, DUCK_RAMP, XFADE, AudioDirector} from '../src/audio.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
import {Speech, Menu, Banner, Float, Anim} from '../src/ui/widgets.mjs'
import {Input} from '../src/ui/input.mjs'
import {TitleScene} from '../src/scenes/title.mjs'
import {SelectScene} from '../src/scenes/select.mjs'
import {ResultsScene} from '../src/scenes/results.mjs'
import * as ui from '../src/ui/draw.mjs'
import {Transition} from '../src/ui/transition.mjs'

const IDS = {
  '4way': ['token-rush', 'context-overflow', 'rate-limit-dash', 'merge-conflict', 'grounding-check', 'cache-eviction'],
  '1v3': ['jailbreak-dodge', 'gpu-heist', 'branch-prediction'],
  '2v2': ['pair-programming', 'all-reduce'],
  battle: ['benchmark-shootout'],
  duel: ['gradient-descent', 'tug-of-weights'],
}

test('registry imports the 14 minigames grouped by kind (C4)', () => {
  assert.equal(MINIGAMES.length, 14)
  for (const [kind, ids] of Object.entries(IDS)) {
    assert.deepEqual(BY_KIND[kind].map(m => m.id).sort(), [...ids].sort())
    for (const id of ids) {
      const m = BY_ID[id]
      assert.equal(m.kind, kind)
      assert.equal(typeof m.create, 'function')
      assert.ok(m.title && m.rules && m.controls && m.durationSec > 0)
    }
  }
})

test('roulette pick: rows are the kind\'s whole pool (min 3 rows), target row is the game', () => {
  const rng = rngFrom(5)
  const bag = new MinigameBag()
  for (const kind of Object.keys(IDS)) {
    for (let i = 0; i < 50; i += 1) {
      const {game, slots, target} = pickMinigame(kind, rng, bag)
      // Battle (pool of 1) right after its own game falls back to a 4way game and spins the 4way pool.
      const from = kind === 'battle' && game.kind === '4way' ? '4way' : kind
      assert.equal(game.kind, from)
      assert.equal(slots.length, Math.max(3, IDS[from].length))
      assert.deepEqual([...new Set(slots.map(s => s.id))].sort(), [...IDS[from]].sort())
      assert.equal(slots[target], game)
    }
  }
})

test('roster: 35 selectable developers, host excluded, display overrides', () => {
  const source = JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url)))
  const roster = buildRoster(source)
  assert.equal(roster.length, 35)
  assert.equal(new Set(roster.map(r => r.login)).size, 35)
  assert.ok(!roster.some(r => r.login === 'nous-girl'))
  const by = Object.fromEntries(roster.map(r => [r.login, r.name]))
  assert.equal(by.teknium1, 'Teknium')
  assert.equal(by.jquesnelle, 'emozilla')
  assert.equal(by.notwitcheer, 'witcheer')
  assert.ok(roster.every(r => r.role))
})

test('audio: equal-power crossfade keeps power, 9 dB duck with 0.15 s ramps, 0.6-0.8 s fades', () => {
  const out = equalPowerCurve(1, 0), inn = equalPowerCurve(0, 1)
  assert.equal(out[0], 1); assert.equal(out.at(-1), 0); assert.equal(inn[0], 0); assert.equal(inn.at(-1), 1)
  for (let i = 0; i < out.length; i += 1) assert.ok(Math.abs(out[i] ** 2 + inn[i] ** 2 - 1) < 1e-6)
  assert.equal(DUCK_DB, -9)
  assert.ok(Math.abs(20 * Math.log10(DUCK_GAIN) + 9) < 1e-9)
  assert.equal(DUCK_RAMP, 0.15)
  assert.ok(XFADE >= 0.6 && XFADE <= 0.8)
})

test('audio: muted director tolerates missing manifest entries and never throws', () => {
  const a = new AudioDirector({muted: true})
  a.setManifest({bgm: {title: null}, jingles: {}, sfx: {step: null}})
  a.bgm('title'); a.bgm('nope'); a.jingle('missing'); a.sfx('missing'); a.loop('dice_spin').stop(); a.stopBgm()
  assert.deepEqual(a.bgmLog, ['title', 'nope'])
  assert.equal(a.nextMinigameTrack(), 0)
})

test('coroutine: waits scale with dt and carry leftover time', () => {
  const log = []
  const co = new Co((function* () { log.push('a'); yield 0.5; log.push('b'); yield () => log.length > 5; log.push('c') })())
  co.update(0.1); assert.deepEqual(log, ['a'])
  co.update(0.45); assert.deepEqual(log, ['a', 'b'])
  log.push(1, 2, 3, 4); co.update(0.01); assert.equal(log.at(-1), 'c'); assert.ok(co.done)
})

test('transitions: covered (opaque) for at most 0.15 s, onCovered fires once', () => {
  for (const kind of ['iris', 'stripe']) {
    for (const dt of [1 / 60, 8 / 60, 1 / 30]) {
      let fired = 0
      const tr = new Transition(kind, {onCovered: () => { fired += 1 }})
      let t = 0
      while (!tr.done && t < 5) { tr.update(dt); t += dt }
      assert.ok(tr.done)
      assert.equal(fired, 1)
      assert.ok(tr.coveredFor <= 0.15, `${kind} dt=${dt} covered ${tr.coveredFor}`)
    }
  }
})

// The board and the headless runners share this intentionally small canvas surface.
// No roundRect, arc, arcTo, quadraticCurveTo, gradients, ellipse or strokeText.
function canvasRig() {
  const calls = [], stack = []
  const g = {globalAlpha: 1, calls,
    save() { stack.push(g.globalAlpha) }, restore() { g.globalAlpha = stack.pop() },
    measureText(s) { return {width: String(s).length * 6} },
  }
  for (const op of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'fillText', 'fillRect', 'translate', 'scale']) {
    g[op] = (...args) => calls.push([op, ...args])
  }
  return g
}

test('Olympus: cards, controls and deterministic light render without extended Canvas APIs', () => {
  const draw = t => {
    const g = canvasRig()
    for (const name of ['roundRectPath', 'card', 'pill', 'button', 'keyCap', 'drawRays', 'drawSparkles']) {
      assert.equal(typeof ui[name], 'function', name)
    }
    ui.roundRectPath(g, 0, 0, 6, 10, 50)
    ui.card(g, 0, 0, 120, 80, {rivets: true})
    ui.pill(g, 10, 20, 50, 16, {color: ui.SEAT[3], pulse: true, t})
    ui.keyCap(g, 'Q', 0, 0, ui.C.peri)
    ui.button(g, 0, 40, 100, 24, 'Start', {key: 'F', active: true, t})
    ui.drawRays(g, 150, 90, 100, t)
    ui.drawSparkles(g, t, {x: 20, y: 20, w: 100, h: 100})
    assert.equal(g.globalAlpha, 1)
    assert.ok(g.calls.some(([op, label]) => op === 'fillText' && label === 'Start'))
    return g.calls
  }
  assert.equal(ui.SEAT[3], '#F28DC8')
  assert.deepEqual(draw(1), draw(1))
  assert.notDeepEqual(draw(1), draw(2))
})

test('Olympus: widgets and both wipes tolerate a path-only canvas, speech keeps its two presses', () => {
  const input = new Input(), sounds = [], g = canvasRig()
  const app = {input, audio: {sfx: name => sounds.push(name), blip() {}}, assets: new ui.Assets(), sprites: {draw() {}}}
  const line = new Speech(app, {text: 'Two presses to advance.', seats: [0], top: true})
  input.pointer({x: 320, y: 100}); line.update(0.1); line.draw(g); input.endStep()
  assert.equal(line.complete, true); assert.equal(line.done, false)
  input.pointer({x: 320, y: 100}); line.update(0.1); input.endStep(); line.update(0.3)
  assert.equal(line.done, true)
  assert.deepEqual(sounds, ['dialog_ok'])
  const menu = new Menu(app, {title: 'Star', options: [{label: 'Buy a Star', sub: '20'}, {label: 'Pass'}]})
  const banner = new Banner('Ready!', {sub: 'Olympus'})
  const amount = new Float('+3', 0, 100, {icon: 'coin'})
  for (const w of [menu, banner, amount, new Transition('iris'), new Transition('stripe')]) {
    w.update(0.35); w.draw(g, app)
  }
  assert.equal(g.globalAlpha, 1)
  for (const label of ['Two presses to advance.', 'Buy a Star', 'Ready!', '+3']) {
    assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === label), label)
  }
})

function shellApp() {
  const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))
  const assets = new ui.Assets(), audio = new AudioDirector({muted: true})
  const cast = [], actions = []
  const sprites = new ui.Sprites(assets)
  sprites.draw = (_, id) => cast.push(id)
  return {assets, roster, sprites, cast, actions, audio, params: {}, hp: {}, rng: rngFrom(3), input: new Input(),
    startSelect() { actions.push('select') }, startTitle() { actions.push('title') },
    startGame(players) { actions.push(players.map(p => p.seat)) },
  }
}

test('title: host and four guests are live before unlock; the first press never skips to Select', () => {
  const app = shellApp(), scene = new TitleScene(app), g = canvasRig()
  scene.draw(g)
  assert.equal(new Set(app.cast).size, 5)
  assert.ok(app.cast.includes('nous-girl') && app.cast.includes('teknium1'))
  app.input.pointer({x: 320, y: 300}); scene.update(0.02); app.input.endStep()
  scene.update(1.2); scene.draw(g)
  assert.deepEqual(app.actions, [])
  assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === 'PRESS START'))
  app.input.pointer({x: 320, y: 300}); scene.update(0.02)
  assert.deepEqual(app.actions, ['select'])
})

test('select: solo via the original tap boxes; labelled previews do not spend game RNG or lock on first move', () => {
  const app = shellApp(), scene = new SelectScene(app), g = canvasRig()
  const tap = (x, y) => { app.input.pointer({x, y}); scene.update(1 / 60); app.input.endStep() }
  scene.update(0.4)
  for (const x of [200, 376, 564]) tap(x, 28)
  assert.equal(scene.on.length, 1)
  scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === 'OFF'))
  tap(191, 319)
  assert.equal(scene.stage, 'pick')
  tap(205, 96)
  assert.equal(scene.seats[0].locked, null)
  scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === '@jquesnelle'))
  assert.equal(app.rng(), rngFrom(3)())
  tap(205, 96); assert.equal(scene.seats[0].locked, 'jquesnelle')
  tap(58, 29); assert.equal(scene.seats[0].locked, null)
  tap(205, 96); scene.update(0.6); scene.update(1.5)
  assert.deepEqual(app.actions, [[0]])
})

test('results: joint champions keep both places, replays and Title respond to distinct taps', () => {
  for (const [x, dest] of [[250, 'select'], [388, 'title']]) {
    const app = shellApp(), g = canvasRig()
    const board = {nameOf: id => id, humanSeats: () => [], v: id => ({seat: id === 'a' ? 0 : 3})}
    const scene = new ResultsScene(app, {board, events: []})
    scene.stage = 'menu'; scene.menuAnim = new Anim()
    scene.rows = ['a', 'b'].map(id => ({id, rank: 1, name: id, stars: 2, coins: 999}))
    scene.revealed = 2
    scene.update(0.3); scene.draw(g)
    assert.deepEqual(app.cast, ['a', 'b'])
    app.input.pointer({x: 18, y: 98}); scene.update(0.02); app.input.endStep()
    assert.deepEqual(app.actions, [])
    app.input.pointer({x, y: 332}); scene.update(0.02)
    assert.deepEqual(app.actions, [dest]); assert.equal(app.input.pressed(0, 'a'), false)
  }
})

test('select: preview follows a human even when the first seat is a CPU', () => {
  const app = shellApp(), scene = new SelectScene(app), g = canvasRig()
  scene.update(0.4)
  for (const x of [80, 205, 205]) {
    app.input.pointer({x, y: 30}); scene.update(0.02); app.input.endStep()
  }
  app.input.pointer({x: 256, y: 328}); scene.update(0.02); app.input.endStep()
  scene.update(0.1); scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === `@${app.roster[6].login}`))
})

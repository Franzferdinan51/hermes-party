// R2-1: the minigame / duel result jingle ducks the BGM (shared jingle path), never cuts it; the board BGM
// returns via an equal-power crossfade. A fake Web Audio graph evaluates the scheduled gain automation.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AudioDirector, DUCK_GAIN, DUCK_RAMP, XFADE} from '../src/audio.mjs'
import {MinigameScene} from '../src/scenes/minigame.mjs'

class FakeParam {
  constructor(ctx, v) { this.ctx = ctx; this.init = v; this.ev = [] }
  get value() { return this.at(this.ctx.currentTime) }
  set value(v) { this.init = v; this.ev = [] }
  setValueAtTime(v, t) { this.ev.push({k: 'set', t, v}) }
  linearRampToValueAtTime(v, t) { this.ev.push({k: 'lin', t, v}) }
  setValueCurveAtTime(c, t, d) { this.ev.push({k: 'curve', t, d, c: [...c], v: c[c.length - 1]}) }
  cancelScheduledValues(t) { this.ev = this.ev.filter(e => e.t < t) }
  /** Gain at time t from the automation list (enough of the Web Audio rules for these tests). */
  at(t) {
    let v = this.init, pt = 0
    for (const e of [...this.ev].sort((a, b) => a.t - b.t)) {
      if (e.k === 'curve') {
        if (t < e.t) return v
        if (t < e.t + e.d) { const x = (t - e.t) / e.d * (e.c.length - 1), i = Math.floor(x); return e.c[i] + (e.c[i + 1] - e.c[i]) * (x - i) }
        v = e.v; pt = e.t + e.d
      } else if (e.k === 'lin') {
        if (t < e.t) return v + (e.v - v) * Math.max(0, (t - pt) / (e.t - pt))
        v = e.v; pt = e.t
      } else {
        if (t < e.t) return v
        v = e.v; pt = e.t
      }
    }
    return v
  }
}

class FakeCtx {
  constructor() { this.currentTime = 0; this.state = 'running'; this.sources = []; this.destination = {} }
  createGain() { return {gain: new FakeParam(this, 1), connect(n) { this.out = n }, disconnect() {}} }
  createBufferSource() {
    const s = {ctx: this, playbackRate: new FakeParam(this, 1), connect(n) { this.out = n }, start(t) { this.startAt = t ?? this.ctx.currentTime; this.ctx.sources.push(this) }, stop(t) { this.stopAt = t }}
    return s
  }
}

const tick = () => new Promise(r => setTimeout(r, 0))

function director() {
  const a = new AudioDirector()
  const ctx = new FakeCtx()
  a.ctx = ctx
  a.master = ctx.createGain(); a.duck = ctx.createGain(); a.sfxBus = ctx.createGain()
  a.setManifest({
    bgm: {minigame: [{file: 'mg.ogg', gain: 0.8}], board: {file: 'board.ogg', gain: 0.8}},
    jingles: {minigame_win: {file: 'win.ogg', gain: 0.8}, minigame_lose: {file: 'lose.ogg', gain: 0.8}},
  })
  for (const f of ['mg.ogg', 'board.ogg']) a.bgmCache.set(f, Promise.resolve({duration: 60}))
  for (const f of ['win.ogg', 'lose.ogg']) a.small.set(f, Promise.resolve({duration: 3.9}))
  return {a, ctx}
}

test('audio: result jingle ducks the minigame BGM 9 dB (never 0), board BGM returns by crossfade', async () => {
  const {a, ctx} = director()
  a.bgm('minigame'); await tick()
  const mg = a.current
  ctx.currentTime = 10
  a.jingle('minigame_win'); await tick()
  const jingle = ctx.sources.at(-1)
  assert.equal(jingle.loop, undefined)
  const start = jingle.startAt
  assert.ok(Math.abs(start - (10 + DUCK_RAMP)) < 1e-9, 'jingle starts once the duck is down')
  assert.ok(Math.abs(DUCK_RAMP - 0.15) < 1e-9)
  // BGM level heard = its own gain x the duck bus.
  const heard = t => mg.gain.gain.at(t) * a.duck.gain.at(t)
  assert.ok(Math.abs(heard(10) - 0.8) < 1e-6, 'full level before the jingle')
  assert.ok(heard(start) > 0.25, `BGM still playing when the jingle starts (${heard(start)})`)
  assert.ok(Math.abs(heard(start) - 0.8 * DUCK_GAIN) < 1e-6, 'ducked by exactly 9 dB')
  for (let t = 10; t <= start + 3; t += 0.01) assert.ok(heard(t) >= 0.8 * DUCK_GAIN - 1e-6, `no cut at ${t.toFixed(2)}`)
  assert.equal(mg.src.stopAt, undefined, 'minigame BGM not stopped by the jingle')
  // Results card, then the iris back: BoardScene.enter() asks for the board BGM -> equal-power crossfade.
  ctx.currentTime = 15.2
  a.bgm('board'); await tick()
  const board = a.current
  assert.equal(board.key, 'board.ogg')
  const fadeOut = mg.gain.gain.ev.at(-1), fadeIn = board.gain.gain.ev.find(e => e.k === 'curve')
  assert.equal(fadeOut.k, 'curve'); assert.equal(fadeOut.v, 0); assert.equal(fadeOut.d, XFADE)
  assert.equal(fadeIn.d, XFADE); assert.ok(Math.abs(fadeIn.v - 0.8) < 1e-6)
  // During the crossfade the summed power never drops to silence and the old track is gone at the end.
  for (let t = 15.2; t <= 15.2 + XFADE; t += 0.02) {
    const p = mg.gain.gain.at(t) ** 2 + board.gain.gain.at(t) ** 2
    assert.ok(p > 0.5, `crossfade power ${p.toFixed(3)} at ${t.toFixed(2)}`)
  }
  assert.ok(mg.src.stopAt >= 15.2 + XFADE)
  // Duck releases after the jingle: board BGM ends at full level.
  assert.ok(Math.abs(board.gain.gain.at(30) * a.duck.gain.at(30) - 0.8) < 1e-6)
})

test('audio: order roll → star reveal → board uses manifest loops; both reward stings duck and release', async () => {
  const {a, ctx} = director()
  a.setManifest(JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url))))
  let previous
  for (const [slot, sting] of [['intro_order', 'match'], ['star_show', 'item_get'], ['board']]) {
    const entry = a.manifest.bgm[slot]
    assert.ok(entry?.file && entry.loopStart < entry.loopEnd, slot)
    a.bgmCache.set(entry.file, Promise.resolve({duration: entry.loopEnd + 1}))
    const now = ctx.currentTime
    a.bgm(slot); await tick()
    const playing = a.current
    assert.equal(playing.key, entry.file)
    assert.equal(playing.src.loopStart, entry.loopStart)
    assert.equal(playing.src.loopEnd, entry.loopEnd)
    if (previous) {
      assert.notEqual(previous, playing, slot)
      assert.ok(previous.src.stopAt >= now + XFADE)
      const mid = now + XFADE / 2
      assert.ok(playing.gain.gain.at(mid) > 0 && previous.gain.gain.at(mid) > 0)
    }
    previous = playing
    if (!sting) continue
    ctx.currentTime += XFADE + .1
    const jingle = a.manifest.jingles[sting]
    assert.ok(jingle?.file, sting)
    a.small.set(jingle.file, Promise.resolve({duration: 2}))
    a.jingle(sting); await tick()
    const sound = ctx.sources.at(-1)
    assert.equal(sound.loop, undefined)
    assert.equal(a.duck.gain.at(sound.startAt), DUCK_GAIN)
    ctx.currentTime = sound.startAt + sound.buffer.duration + DUCK_RAMP + .01
    assert.equal(a.duck.gain.value, 1)
    assert.equal(playing.src.stopAt, undefined)
  }
})

test('audio: dice gate covers pending decodes, duck lead, delayed fanfare and the last sample', async () => {
  const {a, ctx} = director()
  a.manifest.jingles.turn_start = {file: 'opening.ogg'}
  let resolve
  a.small.set('opening.ogg', new Promise(r => { resolve = r }))
  a.jingle('turn_start', {delay: 0.2})
  a.jingle('minigame_win', {duck: false})
  await tick()
  ctx.currentTime = 5
  assert.ok(a.jingleRemaining() > 0, 'the other completed jingle must not clear the opening gate')
  resolve({duration: 8.523}); await tick()
  const end = 5 + 0.2 + DUCK_RAMP + 8.523
  ctx.currentTime = end - 0.04
  assert.ok(Math.abs(a.jingleRemaining() - 0.04) < 1e-6)
  ctx.currentTime = end
  assert.equal(a.jingleRemaining(), 0)
  a.small.set('opening.ogg', Promise.resolve(null))
  a.jingle('turn_start'); await tick()
  assert.equal(a.jingleRemaining(), 0, 'unavailable audio cannot block play')
  a.muted = true; a.jingle('turn_start')
  assert.equal(a.jingleRemaining(), 0)
})

// Scene flow with a recording audio stub: round minigame and duel both use the ducked jingle, no stopBgm.
function runScene({duel = false} = {}) {
  const calls = []
  const audio = new Proxy({}, {get: (_, k) => (...args) => { calls.push([k, ...args]); return k === 'nextMinigameTrack' ? 0 : undefined }})
  let back = null
  const app = {
    params: {seed: 3, speed: 1}, hp: {minigamesPlayed: [], duelsPlayed: []}, audio,
    input: {anyTake: () => false, takeTaps: () => [], view: () => ({down: () => false, pressed: () => false})},
    sprites: {frames: () => []},
    wipe: (kind, {onCovered}) => onCovered(),
    backToBoard: (ev, opts) => { back = {ev, opts} },
    logError: e => { throw new Error(e) },
  }
  const people = {a: {id: 'a', name: 'A', cpu: true, seat: 0, coins: 20}, b: {id: 'b', name: 'B', cpu: true, seat: 1, coins: 20}}
  const board = {order: ['a', 'b'], round: 4, duelCount: 0, v: id => people[id],
    dispatch: () => [{type: 'minigame-result', ranking: ['a', 'b'], winners: ['a'], rewards: {a: 10}}]}
  const mg = {id: 'stub', title: 'Stub', kind: '4way', rules: 'r', controls: 'c', durationSec: 5,
    create: () => { let t = 0; return {update(dt) { t += dt; return t > 1 ? {ranking: ['a', 'b'], winners: ['a']} : null }, draw() {}, dispose() {}} }}
  const scene = new MinigameScene(app, {mg, pending: {kind: '4way', teams: null}, board, duel: duel ? {player: 'a', rival: 'b', stake: 10} : null})
  scene.enter()
  for (let i = 0; i < 2000 && !back; i += 1) scene.update(1 / 60)
  return {calls, back}
}

for (const duel of [false, true]) {
  test(`minigame scene (${duel ? 'duel' : 'round'}): result jingle uses the shared duck, BGM never stopped`, () => {
    const {calls, back} = runScene({duel})
    assert.ok(back, 'returned to the board')
    assert.equal(back.opts.duel, duel)
    assert.ok(!calls.some(c => c[0] === 'stopBgm'), 'no stopBgm before/after the jingle')
    const j = calls.findIndex(c => c[0] === 'jingle')
    assert.ok(j > calls.findIndex(c => c[0] === 'bgm' && c[1] === 'minigame'), 'jingle after the minigame BGM started')
    assert.equal(calls[j][1], 'minigame_win')
    assert.ok(calls[j][2] === undefined || calls[j][2].duck !== false, 'jingle ducks (default duck:true)')
  })
}

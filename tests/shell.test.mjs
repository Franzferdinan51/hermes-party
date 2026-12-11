// Shell unit tests: registry, roster, audio curves/ducking constants, coroutine, transition cover time.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MINIGAMES, BY_KIND, BY_ID, pickMinigame, MinigameBag} from '../src/minigames/registry.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {equalPowerCurve, DUCK_DB, DUCK_GAIN, DUCK_RAMP, XFADE, AudioDirector} from '../src/audio.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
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

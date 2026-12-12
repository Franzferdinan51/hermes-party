import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {AudioDirector} from '../src/audio.mjs'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url))
const manifest = JSON.parse(read('assets/audio-manifest.json'))
const {sfx, sfxGain} = manifest
const originals = {
  menu_move: 'item-focus', menu_ok: 'item-confirm', dialog_ok: 'menu',
  dice_spin: 'dice-spin', dice_hit: 'die-hit', step: 'board-step',
  coin_one: 'coin-contact', coin_gain: 'coin-blue', coin_big: 'coin',
  roulette: 'roulette', turn_banner: 'turn-banner', item: 'item-confirm',
  start: 'native-start', finish: 'native-finish', whoosh: 'x-whoosh',
}
const dedicated = {
  menu_back: .14, coin_lose: .26, throw: .13, power_shot: .24, hit: .15,
  wrong: .22, jump: .13, bonus: .36, tick: .06,
}

test('SFX: confirmation, dialogue, board, pickups and actions use their own cues', () => {
  for (const [slot, capture] of Object.entries(originals)) {
    assert.equal(sfx[slot], `assets/sfx/mpds-${capture}.wav`, slot)
  }
  for (const slot of Object.keys(dedicated)) {
    assert.equal(sfx[slot], `assets/sfx/sfx-${slot.replaceAll('_', '-')}.wav`, slot)
  }
  assert.equal(sfx.star, sfx.bonus)
  assert.equal(manifest.jingles.star_get.file, 'assets/bgm/jingle_star_get.ogg')
  assert.ok(!Object.values(sfx).includes('assets/sfx/mpds-start.wav'))
  for (const slot of Object.keys(sfx)) assert.ok(sfxGain[slot] > 0 && sfxGain[slot] <= 1, slot)
})

// Read the RIFF chunks rather than assuming a fixed 44-byte header. Keep channels
// interleaved: downmixing before measuring RMS can hide a click in one channel.
function pcm(file) {
  const bytes = read(file)
  const tag = i => bytes.toString('ascii', i, i + 4)
  const u16 = i => bytes.readUInt16LE(i)
  const u32 = i => bytes.readUInt32LE(i)
  assert.equal(tag(0), 'RIFF', file)
  assert.equal(tag(8), 'WAVE', file)
  assert.equal(u32(4) + 8, bytes.length, file)
  let fmt, data
  for (let i = 12; i < bytes.length;) {
    const size = u32(i + 4), pos = i + 8
    assert.ok(pos + size <= bytes.length, file)
    if (tag(i) === 'fmt ') { assert.ok(size >= 16, file); fmt = pos }
    if (tag(i) === 'data') data = bytes.subarray(pos, pos + size)
    i = pos + size + size % 2
  }
  assert.ok(fmt && data, file)
  assert.equal(u16(fmt), 1, file)
  assert.equal(u16(fmt + 14), 16, file)
  const channels = u16(fmt + 2), rate = u32(fmt + 4)
  assert.ok([1, 2].includes(channels) && rate > 0, file)
  assert.equal(u16(fmt + 12), channels * 2, file)
  assert.equal(data.length % (channels * 2), 0, file)
  const samples = Float64Array.from({length: data.length / 2}, (_, i) => data.readInt16LE(2 * i) / 32768)
  return {samples, channels, rate, duration: samples.length / channels / rate}
}

const rms = a => Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length)

test('SFX: every manifest WAV is playable PCM with a smooth last 10 ms', () => {
  for (const file of new Set(Object.values(sfx))) {
    const {samples, channels, rate, duration} = pcm(file)
    assert.ok(duration > .03 && rms(samples) > .01, file)
    const tail = rms(samples.subarray(-Math.round(rate * .01) * channels))
    assert.ok(tail < .015, `${file}: tail RMS ${tail}`)
  }
})

test('SFX: dedicated cues have distinct waveforms, short envelopes and headroom', () => {
  const sounds = new Set()
  for (const [slot, seconds] of Object.entries(dedicated)) {
    const {samples, duration, rate, channels} = pcm(sfx[slot])
    assert.ok(rate >= 24000 && rate <= 32000, slot)
    assert.ok(Math.abs(duration - seconds) < .015, slot)
    assert.ok(rms(samples.subarray(-Math.round(rate * .01) * channels)) < .005, slot)
    const peak = samples.reduce((p, x) => Math.max(p, Math.abs(x)), 0)
    assert.ok(peak > .80 && peak < .84, slot)
    assert.equal(samples[0], 0, slot)
    assert.equal(samples.at(-1), 0, slot)
    sounds.add(createHash('sha256').update(samples).digest('hex'))
  }
  assert.equal(sounds.size, Object.keys(dedicated).length)
})

test('SFX: dice loop wraps on matching audio, not through the quiet release', () => {
  const {samples, rate, channels, duration} = pcm(sfx.dice_spin)
  const {loopStart, loopEnd} = manifest.sfxLoops?.dice_spin ?? {}
  assert.ok(loopStart > 0 && loopEnd > loopStart && loopEnd < duration - .01)
  const seam = t => {
    const at = Math.round(t * rate) * channels, w = Math.round(.001 * rate) * channels
    return samples.subarray(at - w, at + w)
  }
  assert.ok(rms(seam(loopEnd)) > .05, 'no dip at the splice')
  assert.deepEqual(seam(loopEnd), seam(loopStart))
})

// Record only the audible starts and automation, not calls to the decode cache.
function director() {
  const a = new AudioDirector()
  a.setManifest(manifest)
  const starts = []
  a.ctx = {
    currentTime: 0,
    createBufferSource() {
      return {
        playbackRate: {}, connect(node) { this.output = node },
        start(t) { this.at = t; starts.push(this) }, stop(t) { this.stopAt = t },
      }
    },
    createGain() {
      const events = []
      return {connect() {}, events, gain: {
        setValueAtTime(v, t) { events.push(['set', v, t]) },
        linearRampToValueAtTime(v, t) { events.push(['ramp', v, t]) },
        cancelScheduledValues(t) { events.push(['cancel', t]) },
      }}
    },
  }
  for (const file of Object.values(sfx)) a.small.set(file, Promise.resolve({file, duration: 2}))
  return {a, starts}
}

test('SFX: cooldown is per slot, allows the boundary and can be overridden', async () => {
  const {a, starts} = director()
  a.sfx('hit'); a.sfx('hit'); a.sfx('throw')
  await Promise.resolve()
  assert.deepEqual(starts.map(s => s.buffer.file), [sfx.hit, sfx.throw])
  a.ctx.currentTime = .034
  a.sfx('hit'); await Promise.resolve()
  assert.equal(starts.length, 2)
  a.ctx.currentTime = .035
  a.sfx('hit'); await Promise.resolve()
  assert.equal(starts.length, 3)
  a.sfx('hit', {cooldownMs: 0}); await Promise.resolve()
  assert.equal(starts.length, 4)
  a.ctx.currentTime = .080
  a.sfx('hit', {cooldownMs: 50}); await Promise.resolve()
  assert.equal(starts.length, 4)
})

test('SFX: only cursor moves and ticks use a 20 ms default; unknown slots stay silent', async () => {
  const {a, starts} = director()
  for (const t of [1, 1.019, 1.020]) {
    a.ctx.currentTime = t
    for (const name of ['menu_move', 'tick', 'menu_ok', 'unknown', 'toString']) a.sfx(name)
    await Promise.resolve()
  }
  assert.deepEqual(starts.map(s => s.buffer.file), [sfx.menu_move, sfx.tick, sfx.menu_ok, sfx.menu_move, sfx.tick])
  assert.ok(a.trace.some(e => e.name === 'unknown'))
})

test('SFX: requests queued behind a slow decode cannot start as one loud stack', async () => {
  const {a, starts} = director()
  const {promise, resolve} = Promise.withResolvers()
  a.small.set(sfx.hit, promise)
  a.sfx('hit')
  a.ctx.currentTime = .1
  a.sfx('hit')
  resolve({duration: .15}); await promise
  assert.equal(starts.length, 1)
})

test('SFX: the final 6 ms fade follows the playback rate and preserves the mix level', async () => {
  const {a, starts} = director()
  a.ctx.currentTime = 5
  a.sfx('coin_one', {gain: .5, rate: 2}); await Promise.resolve()
  const [src] = starts
  assert.equal(src.playbackRate.value, 2)
  assert.equal(src.at, 5)
  assert.deepEqual(src.output.events.slice(-2), [['set', sfxGain.coin_one * .5, 5.994], ['ramp', 0, 6]])
})

test('SFX: dice loop fades in over 15 ms, releasing mid-attack cancels that ramp only once', async () => {
  const {a, starts} = director()
  const handle = a.loop('dice_spin'); await Promise.resolve()
  const [src] = starts, level = .8 * sfxGain.dice_spin
  // Also expose the native hold method. A hold by itself does not anchor the
  // next ramp after a long steady section in Chromium's OfflineAudioContext.
  src.output.gain.cancelAndHoldAtTime = t => src.output.events.push(['hold', t])
  assert.ok(src.loop)
  assert.equal(src.loopStart, manifest.sfxLoops.dice_spin.loopStart)
  assert.equal(src.loopEnd, manifest.sfxLoops.dice_spin.loopEnd)
  assert.deepEqual(src.output.events, [['set', 0, 0], ['ramp', level, .015]])
  a.ctx.currentTime = .0075
  handle.stop(); handle.stop()
  assert.deepEqual(src.output.events.slice(2), [
    ['cancel', .0075], ['set', level / 2, .0075], ['ramp', 0, .0075 + .080],
  ])
  assert.ok(src.stopAt >= .0075 + .080)
  const steady = a.loop('dice_spin'); await Promise.resolve()
  a.ctx.currentTime = 3
  steady.stop()
  assert.deepEqual(starts[1].output.events.slice(-2), [['set', level, 3], ['ramp', 0, 3.08]])
  const early = a.loop('dice_spin')
  early.stop(); await Promise.resolve()
  assert.equal(starts.length, 2, 'stopping before decode prevents a late start')
})

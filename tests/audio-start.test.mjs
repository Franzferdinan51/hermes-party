// 립 음원 앞의 이전 곡 꼬리·무음을 건너뛰는 startAt, 그리고 모든 오디오 호출이 매니페스트에 있는 슬롯인지.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {AudioDirector, DUCK_RAMP, startOffset} from '../src/audio.mjs'

const ROOT = new URL('..', import.meta.url).pathname
const manifest = JSON.parse(readFileSync(join(ROOT, 'assets/audio-manifest.json'), 'utf8'))

class Param { constructor(v) { this.value = v } setValueAtTime() {} linearRampToValueAtTime() {} setValueCurveAtTime() {} cancelScheduledValues() {} }
class Ctx {
  constructor() { this.currentTime = 0; this.state = 'running'; this.sources = []; this.destination = {} }
  createGain() { return {gain: new Param(1), connect() {}, disconnect() {}} }
  createBufferSource() {
    const ctx = this
    return {playbackRate: new Param(1), connect() {}, stop() {},
      start(when, offset = 0) { this.when = when; this.offset = offset; ctx.sources.push(this) }}
  }
}
const tick = () => new Promise(r => setTimeout(r, 0))

test('startOffset: clamps into the playable range, ignores bad values', () => {
  assert.equal(startOffset({}), 0)
  assert.equal(startOffset({startAt: -1}), 0)
  assert.equal(startOffset({startAt: 'x'}), 0)
  assert.equal(startOffset({startAt: 5.2}, 10), 5.2)
  assert.ok(Math.abs(startOffset({startAt: 12}, 10) - 9.95) < 1e-9)
})

test('star reveal BGM starts on the music, not on the 5 s lead-in of the rip', async () => {
  assert.ok(manifest.bgm.star_show.startAt >= 5 && manifest.bgm.star_show.startAt < manifest.bgm.star_show.loopStart)
  assert.ok(manifest.bgm.intro_order.startAt >= 4 && manifest.bgm.intro_order.startAt < manifest.bgm.intro_order.loopStart)
  const a = new AudioDirector(), ctx = new Ctx()
  a.ctx = ctx; a.master = ctx.createGain(); a.duck = ctx.createGain(); a.sfxBus = ctx.createGain()
  a.setManifest(manifest)
  a.bgmCache.set(manifest.bgm.star_show.file, Promise.resolve({duration: 25.3}))
  a.bgm('star_show'); await tick()
  assert.equal(ctx.sources.at(-1).offset, manifest.bgm.star_show.startAt)
  // 징글: 시작 오프셋만큼 끝 시각도 당겨진다(덕킹 해제가 늦어지지 않게).
  a.small.set(manifest.jingles.minigame_lose.file, Promise.resolve({duration: 4.8}))
  ctx.currentTime = 10
  a.jingle('minigame_lose'); await tick()
  const j = ctx.sources.at(-1)
  assert.equal(j.offset, manifest.jingles.minigame_lose.startAt)
  assert.ok(Math.abs(a.jingleUntil - (10 + DUCK_RAMP + 4.8 - j.offset)) < 1e-9)
})

test('every sfx/jingle/bgm name the game plays exists in the manifest', () => {
  const files = []
  const walk = dir => { for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p) : p.endsWith('.mjs') && files.push(p) } }
  walk(join(ROOT, 'src'))
  const known = {sfx: manifest.sfx, loop: manifest.sfx, jingle: manifest.jingles, bgm: manifest.bgm, prefetch: manifest.bgm}
  const missing = []
  for (const f of files) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      for (const [kind, table] of Object.entries(known)) {
        for (const m of line.matchAll(new RegExp(`\\.${kind}\\??\\.?\\(\\s*'([a-z0-9_]+)'`, 'g'))) {
          if (!(m[1] in table)) missing.push(`${f.slice(ROOT.length)}:${i + 1} ${kind}('${m[1]}')`)
        }
      }
    })
  }
  assert.deepEqual(missing, [])
})

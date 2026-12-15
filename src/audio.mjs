// Audio director: Web Audio BGM with seamless manifest loops, equal-power crossfades, jingle ducking,
// one-shot / looping sfx and a soft text blip. Missing manifest entries are silent and never throw.
// Muted mode (autoplay) never creates an AudioContext; every call is still recorded in `trace`.

export const DUCK_DB = -9
export const DUCK_GAIN = 10 ** (DUCK_DB / 20)   // ~0.355
export const DUCK_RAMP = 0.15   // one duck for every jingle: turn, star, podium, minigame and duel results
export const XFADE = 0.7
const MAX_BGM_CACHE = 5

/** Equal-power fade curve from `from` to `to` (in gain units), `n` points. Sum of squares stays constant. */
export function equalPowerCurve(from, to, n = 48) {
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1)
    // Interpolate in the power domain on a quarter circle.
    const a = Math.cos(t * Math.PI / 2), b = Math.sin(t * Math.PI / 2)
    curve[i] = from * a + to * b
  }
  // Exact endpoints for the cos/sin pair used on crossfades (from>0,to=0 or from=0,to>0).
  curve[0] = from
  curve[n - 1] = to
  return curve
}

/**
 * Seconds into the buffer where a cue's music starts (manifest `startAt`). OST rips can open on the previous
 * track's tail plus a digital-silence gap (star_show had 5.25 s), so the cue was heard long after its banner.
 * Clamped below `limit` (the loop start for BGM, the duration for jingles); missing or bad values = 0.
 */
export function startOffset(entry, limit = Infinity) {
  const at = Number(entry?.startAt)
  if (!Number.isFinite(at) || at <= 0) return 0
  return Math.max(0, Math.min(at, (Number.isFinite(limit) ? limit : Infinity) - 0.05))
}

export class AudioDirector {
  constructor({muted = false, base = ''} = {}) {
    this.muted = muted
    this.base = base
    this.manifest = {bgm: {}, jingles: {}, sfx: {}, sfxGain: {}}
    this.ctx = null
    this.trace = []
    this.bgmLog = []          // every BGM change (slot), never truncated
    this.current = null       // {key, src, gain, entry}
    this.request = 0
    this.bgmCache = new Map() // key -> Promise<AudioBuffer|null>
    this.small = new Map()    // url -> Promise<AudioBuffer|null>
    this.lastSfx = new Map()  // slot -> last audible start (AudioContext seconds)
    this.duckUntil = 0
    this.jingleUntil = 0
    this.jinglePending = 0
    this.minigameIndex = 0
  }

  setManifest(manifest) {
    if (manifest && typeof manifest === 'object') {
      this.manifest = {bgm: {}, jingles: {}, sfx: {}, sfxGain: {}, ...manifest}
    }
  }

  log(op, data = {}) {
    const t = this.ctx ? +this.ctx.currentTime.toFixed(3) : +(performance.now() / 1000).toFixed(3)
    this.trace.push({t, op, ...data})
    if (this.trace.length > 400) this.trace.splice(0, this.trace.length - 400)
  }

  get unlocked() { return !!this.ctx && this.ctx.state === 'running' }

  setMuted(muted) {
    const next = !!muted
    if (this.muted === next) return this.muted
    this.muted = next
    this.log('mute', {muted: next})
    if (next) {
      if (this.master && this.ctx) {
        this.master.gain.setValueAtTime(0, this.ctx.currentTime)
      }
      if (this.ctx?.state === 'running') this.ctx.suspend?.().catch?.(() => {})
    } else {
      if (this.master && this.ctx) {
        this.master.gain.setValueAtTime(0.9, this.ctx.currentTime)
      }
      this.unlock()
      if (!this.current && this.wanted) {
        const slot = this.wanted
        this.wanted = null
        this.bgm(slot)
      }
    }
    return this.muted
  }

  toggleMuted() { return this.setMuted(!this.muted) }

  /** Call from a user gesture. Creates/resumes the context. */
  unlock() {
    if (this.muted) return false
    try {
      if (!this.ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext
        if (!AC) return false
        this.ctx = new AC()
        this.master = this.ctx.createGain()
        this.master.gain.value = 0.9
        // brick-wall limiter on the master: fast menu mashing stacks sfx past 1.0 (QA measured 1.42)
        if (this.ctx.createDynamicsCompressor) {
          const lim = this.ctx.createDynamicsCompressor()
          const set = (p, v) => { if (lim[p] && 'value' in lim[p]) lim[p].value = v }
          set('threshold', -3); set('knee', 0); set('ratio', 20); set('attack', 0.002); set('release', 0.12)
          this.master.connect(lim)
          lim.connect(this.ctx.destination)
          this.limiter = lim
        } else this.master.connect(this.ctx.destination)
        this.duck = this.ctx.createGain()
        this.duck.connect(this.master)
        this.sfxBus = this.ctx.createGain()
        this.sfxBus.connect(this.master)
        this.log('unlock')
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
      // A track requested before the context existed (title BGM) starts now. bgm() would return early on the
      // unchanged `wanted` key, so start it directly.
      if (this.pendingBgm) { const {slot, opts} = this.pendingBgm; this.pendingBgm = null; this.playSlot(slot, opts) }
      return true
    } catch (err) {
      this.ctx = null
      return false
    }
  }

  url(file) { return file ? this.base + file : null }

  async decode(url) {
    if (!url || !this.ctx) return null
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const data = await res.arrayBuffer()
      return await this.ctx.decodeAudioData(data)
    } catch {
      return null
    }
  }

  entryFor(slot, index) {
    const value = this.manifest.bgm?.[slot]
    if (Array.isArray(value)) return value.length ? value[((index ?? 0) % value.length + value.length) % value.length] : null
    return value && value.file ? value : null
  }

  loadBgm(slot, index) {
    const entry = this.entryFor(slot, index)
    if (!entry || !this.ctx) return Promise.resolve(null)
    const key = entry.file
    if (!this.bgmCache.has(key)) {
      this.bgmCache.set(key, this.decode(this.url(key)))
      // LRU-ish: drop the oldest buffers that are not playing.
      while (this.bgmCache.size > MAX_BGM_CACHE) {
        const old = [...this.bgmCache.keys()].find(k => k !== key && k !== this.current?.key)
        if (!old) break
        this.bgmCache.delete(old)
      }
    } else {
      const p = this.bgmCache.get(key)
      this.bgmCache.delete(key)
      this.bgmCache.set(key, p)
    }
    return this.bgmCache.get(key)
  }

  /** Warm the decode cache for a slot so the next change starts on time. */
  prefetch(slot, index) { if (!this.muted && this.ctx) this.loadBgm(slot, index) }

  /** Next index into the `minigame` BGM array (cycles). */
  nextMinigameTrack() {
    const list = this.manifest.bgm?.minigame
    const n = Array.isArray(list) && list.length ? list.length : 1
    const i = this.minigameIndex % n
    this.minigameIndex += 1
    return i
  }

  /** Change BGM with an equal-power crossfade. Same slot+index already playing = no-op. */
  bgm(slot, {index = 0, fade = XFADE} = {}) {
    const entry = this.entryFor(slot, index)
    const key = entry?.file ?? `${slot}:missing`
    if (this.wanted === key) return
    this.wanted = key
    this.log('bgm', {slot, index, fade})
    this.bgmLog.push(slot)
    if (this.muted) return
    if (!this.ctx) { this.pendingBgm = {slot, opts: {index, fade}}; return }
    this.pendingBgm = null
    this.playSlot(slot, {index, fade})
  }

  /** Load and crossfade to a slot (no `wanted` bookkeeping; callers own that). */
  playSlot(slot, {index = 0, fade = XFADE} = {}) {
    const entry = this.entryFor(slot, index)
    const key = entry?.file ?? `${slot}:missing`
    const req = ++this.request
    if (!entry) { this.fadeOutCurrent(fade); return }
    this.loadBgm(slot, index).then(buffer => {
      if (req !== this.request || !this.ctx) return
      if (!buffer) { this.fadeOutCurrent(fade); return }
      this.startBgm(key, entry, buffer, fade)
    })
  }

  startBgm(key, entry, buffer, fade) {
    const ctx = this.ctx
    const now = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    const loopEnd = Number.isFinite(entry.loopEnd) && entry.loopEnd > 0 ? Math.min(entry.loopEnd, buffer.duration) : buffer.duration
    src.loopStart = Number.isFinite(entry.loopStart) ? Math.min(entry.loopStart, loopEnd - 0.05) : 0
    src.loopEnd = loopEnd
    const gain = ctx.createGain()
    const level = Number.isFinite(entry.gain) ? entry.gain : 0.8
    gain.gain.setValueAtTime(0, now)
    gain.gain.setValueCurveAtTime(equalPowerCurve(0, level), now, Math.max(0.05, fade))
    src.connect(gain)
    gain.connect(this.duck)
    // startAt: skip a rip's lead-in (the previous OST track's tail + gap) so the cue lands on its moment.
    src.start(now, startOffset(entry, src.loopStart))
    this.fadeOutCurrent(fade)
    this.current = {key, src, gain, level}
  }

  fadeOutCurrent(fade = 0.4) {
    const cur = this.current
    if (!cur || !this.ctx) { this.current = null; return }
    const now = this.ctx.currentTime
    const g = cur.gain.gain
    const from = g.value
    g.cancelScheduledValues(now)
    g.setValueAtTime(from, now)
    g.setValueCurveAtTime(equalPowerCurve(from, 0), now, Math.max(0.05, fade))
    try { cur.src.stop(now + fade + 0.05) } catch {}
    setTimeout(() => { try { cur.gain.disconnect() } catch {} }, (fade + 0.2) * 1000)
    this.current = null
  }

  /** Fade the BGM out (e.g. before a result jingle). */
  stopBgm(fade = 0.4) {
    this.wanted = null
    this.request += 1
    this.log('bgm-stop', {fade})
    if (!this.muted) this.fadeOutCurrent(fade)
  }

  loadSmall(url) {
    if (!url || !this.ctx) return Promise.resolve(null)
    if (!this.small.has(url)) this.small.set(url, this.decode(url))
    return this.small.get(url)
  }

  /** Pre-decode every jingle and sfx (small files). */
  preloadSmall() {
    if (this.muted || !this.ctx) return
    for (const j of Object.values(this.manifest.jingles ?? {})) if (j?.file) this.loadSmall(this.url(j.file))
    for (const f of Object.values(this.manifest.sfx ?? {})) if (f) this.loadSmall(this.url(f))
  }

  /** Seconds left on any playing or loading jingle (0 when muted or idle). */
  jingleRemaining() {
    if (this.muted || !this.ctx) return 0
    if (this.jinglePending) return Math.max(0.2, this.jingleUntil - this.ctx.currentTime)
    return Math.max(0, this.jingleUntil - this.ctx.currentTime)
  }

  /**
   * Play a jingle. duck=true (every in-game jingle): the BGM keeps playing and ducks 9 dB over DUCK_RAMP,
   * the jingle starts once the duck is down, the BGM restores after it. A BGM change while ducked
   * (e.g. board BGM after a minigame result) is an ordinary crossfade under the duck.
   * duck=false: no ducking. `delay` seconds before it starts.
   */
  jingle(name, {duck = true, delay = 0} = {}) {
    const entry = this.manifest.jingles?.[name]
    this.log('jingle', {name, duck, delay, bgm: this.current?.key ?? null})
    if (this.muted || !this.ctx || !entry?.file) return
    this.jinglePending += 1
    this.loadSmall(this.url(entry.file)).then(buffer => {
      this.jinglePending -= 1
      if (!buffer || !this.ctx) return
      const ctx = this.ctx
      const now = ctx.currentTime
      const start = now + delay + (duck ? DUCK_RAMP : 0)
      const src = ctx.createBufferSource()
      src.buffer = buffer
      const gain = ctx.createGain()
      gain.gain.value = Number.isFinite(entry.gain) ? entry.gain : 0.8
      src.connect(gain)
      gain.connect(this.master)
      const offset = startOffset(entry, buffer.duration)
      src.start(start, offset)
      const end = start + buffer.duration - offset
      this.jingleUntil = Math.max(this.jingleUntil, end)
      if (duck) {
        const g = this.duck.gain
        const until = Math.max(this.duckUntil, end)
        g.cancelScheduledValues(now)
        g.setValueAtTime(g.value, now)
        g.linearRampToValueAtTime(DUCK_GAIN, now + delay + DUCK_RAMP)
        g.setValueAtTime(DUCK_GAIN, until)
        g.linearRampToValueAtTime(1, until + DUCK_RAMP)
        this.duckUntil = until
      }
    })
  }

  sfx(name, {gain = 1, rate = 1, cooldownMs = name === 'menu_move' || name === 'tick' ? 20 : 35} = {}) {
    const file = this.manifest.sfx?.[name]
    if (name !== 'step') this.log('sfx', {name})
    if (this.muted || !this.ctx || typeof file !== 'string' || !file) return
    if (!Number.isFinite(rate) || rate <= 0) return
    const level = (this.manifest.sfxGain?.[name] ?? 1) * gain
    this.loadSmall(this.url(file)).then(buffer => {
      if (!buffer || !this.ctx) return
      // Check *after* decode: queued calls can resolve at the same audio time.
      const now = this.ctx.currentTime
      const last = this.lastSfx.get(name)
      if (last !== undefined && now + 1e-9 < last + cooldownMs / 1000) return
      this.lastSfx.set(name, now)
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      src.playbackRate.value = rate
      const g = this.ctx.createGain()
      const end = now + buffer.duration / rate
      g.gain.setValueAtTime(level, now)
      g.gain.setValueAtTime(level, Math.max(now, end - 0.006))
      g.gain.linearRampToValueAtTime(0, end)
      src.connect(g)
      g.connect(this.sfxBus)
      src.start(now)
    })
  }

  /** Loop points exclude the WAV's one-shot release. stop() also works while loading or fading in. */
  loop(name) {
    const file = this.manifest.sfx?.[name]
    const points = this.manifest.sfxLoops?.[name]
    const level = (this.manifest.sfxGain?.[name] ?? 1) * 0.8
    const attack = 0.015, release = 0.080
    this.log('sfx-loop', {name})
    const handle = {stopped: false, node: null, gain: null, stop: () => {
      if (handle.stopped) return
      handle.stopped = true
      if (!handle.node || !this.ctx) return
      const now = this.ctx.currentTime
      const param = handle.gain.gain
      // Anchor the release here, not at the last event (the end of attack,
      // possibly seconds ago). Also handle a stop halfway through the attack.
      param.cancelScheduledValues(now)
      param.setValueAtTime(level * Math.min(1, (now - handle.start) / attack), now)
      param.linearRampToValueAtTime(0, now + release)
      handle.node.stop(now + release)
    }}
    if (this.muted || !this.ctx || typeof file !== 'string' || !file) return handle
    this.loadSmall(this.url(file)).then(buffer => {
      if (!buffer || !this.ctx || handle.stopped) return
      const src = this.ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      if (points && points.loopStart >= 0 && points.loopStart < points.loopEnd && points.loopEnd <= buffer.duration) {
        src.loopStart = points.loopStart
        src.loopEnd = points.loopEnd
      }
      const now = this.ctx.currentTime
      const g = this.ctx.createGain()
      g.gain.setValueAtTime(0, now)
      g.gain.linearRampToValueAtTime(level, now + attack)
      src.connect(g)
      g.connect(this.sfxBus)
      src.start(now)
      handle.node = src
      handle.gain = g
      handle.start = now
    })
    return handle
  }

  /** Soft typewriter blip (synthesised, very quiet). */
  blip(pitch = 1) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return
    const ctx = this.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'square'
    osc.frequency.value = 660 * pitch
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, now)
    g.gain.linearRampToValueAtTime(0.025, now + 0.004)
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.045)
    osc.connect(g)
    g.connect(this.sfxBus)
    osc.start(now)
    osc.stop(now + 0.05)
  }
}

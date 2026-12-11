// Small pure helpers shared by scenes: easing, maths, seeded rng, a generator coroutine runner.

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const easeOut = t => 1 - (1 - clamp(t, 0, 1)) ** 3
export const easeIn = t => clamp(t, 0, 1) ** 3
export const easeInOut = t => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2 }
export function easeOutBack(t) { t = clamp(t, 0, 1); const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2 }
export function easeOutBounce(t) {
  t = clamp(t, 0, 1)
  const n = 7.5625, d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

/** mulberry32: seeded () => [0,1). */
export function rngFrom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))]
export function shuffle(list, rng) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

/**
 * Generator coroutine. Yield a number > 0 = wait that many (scaled) seconds; yield 0/undefined = next frame;
 * yield a function = wait until it returns true. `yield*` nests sub-sequences. Leftover time carries.
 */
export class Co {
  constructor(gen) { this.gen = gen; this.wait = 0; this.cond = null; this.done = false }
  update(dt) {
    if (this.done) return
    this.wait -= dt
    if (this.wait > 0) return
    if (this.cond) { if (!this.cond()) { this.wait = 0; return } this.cond = null }
    for (let guard = 0; guard < 500; guard += 1) {
      const r = this.gen.next()
      if (r.done) { this.done = true; return }
      const v = r.value
      if (typeof v === 'number' && v > 0) { this.wait = Math.min(this.wait, 0) + v; if (this.wait > 0) return; continue }
      if (typeof v === 'function') { if (v()) continue; this.cond = v; this.wait = 0; return }
      this.wait = 0
      return
    }
  }
}

/** Word wrap for canvas text. */
export function wrap(g, str, width) {
  const out = []
  for (const para of String(str).split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word
      if (g.measureText(test).width > width && line) { out.push(line); line = word } else line = test
    }
    out.push(line)
  }
  return out
}

// One spin recording, short ticks as the reel slows, and a single confirmation at rest.
import {C, card, pill, text, halo, wings, polygon, roundRectPath, drawRays, drawSparkles, sweep} from './draw.mjs'
import {Anim, pop} from './widgets.mjs'

export class Roulette {
  constructor(app, {title, items, target, loops = 2, x = 320, y = 180, w = 306, color = C.peri, start = 0}) {
    this.app = app
    this.title = title
    this.items = items
    this.target = target
    this.x = x; this.y = y; this.w = w
    this.color = color
    const n = items.length
    this.index = start % n
    this.steps = loops * n + (((target - this.index) % n) + n) % n
    this.step = 0
    this.t = 0
    this.timer = 0
    this.interval = 0.05
    this.stopped = false
    this.after = 0
    this.anim = new Anim()
    this.done = false
    app.audio.sfx('roulette')
  }

  update(dt) {
    this.t += dt
    this.anim.update(dt)
    if (this.anim.v < 1 && !this.stopped && this.anim.open) return
    if (!this.stopped) {
      this.timer += dt
      while (this.timer >= this.interval && !this.stopped) {
        this.timer -= this.interval
        this.step += 1
        this.index = (this.index + 1) % this.items.length
        const p = this.step / Math.max(1, this.steps)
        this.interval = 0.055 + 0.46 * p ** 3
        if (this.step >= this.steps) {
          this.stopped = true
          this.app.audio.sfx('menu_ok')
        } else if (this.t > 1.45) this.app.audio.sfx('tick') // let the 1.47 s spin breathe
      }
      return
    }
    this.after += dt
    if (this.after > 1.75) this.anim.open = false
    if (this.anim.closed) this.done = true
  }

  draw(g) {
    const {x, y, w, color, t, after} = this
    const rowH = 32, h = 50 + this.items.length * rowH
    const left = x - w / 2, top = y - h / 2
    g.save()
    g.fillStyle = `rgba(13,13,36,${0.5 * this.anim.k})`
    g.fillRect(0, 0, 640, 360)
    pop(g, this.anim.k, x, y, () => {
      drawRays(g, x, y, 320, t, {color: C.lilac, alpha: 0.33, speed: 0.25})
      drawSparkles(g, t, {x: left - 75, y: top - 35, w: w + 150, h: h + 70}, {count: 60, speed: 26})
      card(g, left, top, w, h, {r: 25, border: color, glow: 0.6, lineWidth: 2})
      wings(g, x, top + 10, w / 2 - 13, 57, color)
      pill(g, left + 18, top - 9, w - 36, 34, {color: C.marble, top: C.white, bottom: C.stone})
      text(g, this.title, x, top + 14, {size: 16, weight: 900, align: 'center', color: C.deep, shadow: null, maxWidth: w - 60})
      this.items.forEach((label, i) => {
        const cy = top + 49 + i * rowH, on = i === this.index
        const win = on && this.stopped
        const width = w - (on ? 32 : 60)
        const sx = x - width / 2, sy = cy - 13
        // A single white impact resolves to a steady lit slot, never a strobe.
        const flash = win && after < 0.14
        if (win) {
          halo(g, x, cy, w * 0.73, color, 0.9, 38)
          drawSparkles(g, after, {x: left - 32, y: cy - 30, w: w + 64, h: 60}, {count: 42, speed: 32})
        }
        pill(g, sx, sy, width, 26, {border: on ? C.white : C.peri2, pulse: on, t,
          top: on ? C.white : C.indigo, bottom: flash ? C.white : on ? color : C.navy})
        if (on) {
          if (g.clip) {
            g.save(); roundRectPath(g, sx, sy, width, 26, 13); g.clip()
            sweep(g, sx, sy, width, 26, win ? after : t, 2); g.restore()
          }
          const bounce = win ? 3 * Math.sin(after * 13) : 4 * Math.cos(Math.PI * this.timer / this.interval)
          for (const side of [-1, 1]) {
            const tip = x + side * (width / 2 - 8 + bounce)
            polygon(g, [[tip, cy], [tip + side * 19, cy - 11], [tip + side * 15, cy], [tip + side * 19, cy + 11]], C.white)
            g.lineWidth = 2; g.strokeStyle = C.deep; g.stroke?.()
          }
        }
        text(g, label, x, cy + 5, {size: on ? 15 : 13, color: on ? C.deep : C.text, align: 'center',
          shadow: on ? null : C.deep, maxWidth: width - 36})
      })
    })
    g.restore()
  }
}

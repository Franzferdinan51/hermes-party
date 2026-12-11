// Slowing roulette list (minigame pick, frenzy roulette). Ticks with `menu_move`, stops with `menu_ok`.
import {C, nine, text} from './draw.mjs'
import {Anim, pop} from './widgets.mjs'

export class Roulette {
  constructor(app, {title, items, target, loops = 2, x = 320, y = 170, w = 280, color = C.peri, start = 0}) {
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
    this.timer = 0
    this.interval = 0.05
    this.stopped = false
    this.after = 0
    this.flash = 0
    this.anim = new Anim()
    this.done = false
    app.audio.sfx('roulette')
  }

  update(dt) {
    this.anim.update(dt)
    if (this.anim.v < 1 && !this.stopped && this.anim.open) return
    if (!this.stopped) {
      this.timer += dt
      while (this.timer >= this.interval && !this.stopped) {
        this.timer -= this.interval
        this.step += 1
        this.index = (this.index + 1) % this.items.length
        this.app.audio.sfx('menu_move')
        const p = this.step / Math.max(1, this.steps)
        this.interval = 0.05 + 0.42 * p ** 3
        if (this.step >= this.steps) { this.stopped = true; this.app.audio.sfx('menu_ok') }
      }
      return
    }
    this.after += dt
    this.flash += dt
    if (this.after > 1.2) this.anim.open = false
    if (this.anim.closed) this.done = true
  }

  draw(g) {
    const rowH = 24
    const h = 34 + this.items.length * rowH + 8
    const x0 = Math.round(this.x - this.w / 2), y0 = Math.round(this.y - h / 2)
    pop(g, this.anim.k, this.x, this.y, () => {
      nine(g, this.app.assets.img('assets/ui/frame.png'), x0, y0, this.w, h)
      text(g, this.title, this.x, y0 + 22, {size: 13, color: C.white, align: 'center'})
      this.items.forEach((label, i) => {
        const yy = y0 + 32 + i * rowH
        const on = i === this.index
        const blink = this.stopped && on && Math.floor(this.flash * 10) % 2 === 0
        if (on) {
          g.fillStyle = blink ? C.white : this.color
          g.fillRect(x0 + 10, yy, this.w - 20, rowH - 3)
        }
        text(g, label, this.x, yy + 15, {size: 12, color: on ? C.deep : C.text, align: 'center', shadow: on ? null : C.deep})
      })
    })
  }
}

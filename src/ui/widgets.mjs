// UI widgets: animated panels, Nous Girl speech box (typewriter), option menus, banners, floating text.
import {C, SEAT, nine, text, measure, coinIcon, starIcon} from './draw.mjs'
import {clamp, easeOut, easeOutBack, wrap, lerp} from './util.mjs'

export const PANEL_IN = 0.22

/** Scale/alpha pop about a centre for k in 0..1 (ease-out, ≤ 0.25 s callers). */
export function pop(g, k, cx, cy, fn) {
  if (k <= 0) return
  g.save()
  g.globalAlpha *= clamp(k * 1.4, 0, 1)
  const s = 0.86 + 0.14 * easeOutBack(k)
  g.translate(cx, cy)
  g.scale(s, s)
  g.translate(-cx, -cy)
  fn()
  g.restore()
}

/** Open/close animation state for a panel. */
export class Anim {
  constructor(dur = PANEL_IN) { this.v = 0; this.open = true; this.dur = dur }
  update(dt) { this.v = clamp(this.v + (this.open ? dt : -dt) / this.dur, 0, 1) }
  get k() { return easeOut(this.v) }
  get closed() { return !this.open && this.v <= 0 }
}

/**
 * Speech box. `ctrl` = {human: seat index | null}. Types out at 30 chars/s with a soft blip;
 * `a` completes, `a` again closes. CPU/auto lines close after a reading hold (≥ 0.8 s).
 */
export class Speech {
  constructor(app, {speaker = 'Nous Girl', login = 'nous-girl', text: body, seats = [], hold = 0.9, top = false}) {
    this.app = app
    this.top = top              // draw near the top when the action is in the lower half
    this.speaker = speaker
    this.login = login
    this.text = body
    this.seats = seats          // seats whose `a` advances; empty = automatic
    this.hold = hold
    this.shown = 0
    this.after = 0
    this.anim = new Anim()
    this.done = false
    this.blipAcc = 0
  }

  get complete() { return this.shown >= this.text.length }

  update(dt) {
    this.anim.update(dt)
    if (this.anim.closed && !this.anim.open) { this.done = true; return true }
    if (!this.anim.open) return false
    const press = this.seats.length > 0 && this.app.input.anyPressed('a', this.seats)
    if (!this.complete) {
      const before = Math.floor(this.shown)
      this.shown = Math.min(this.text.length, this.shown + 30 * dt)
      this.blipAcc += Math.floor(this.shown) - before
      if (this.blipAcc >= 3) { this.blipAcc = 0; this.app.audio.blip(1 + (this.shown % 5) * 0.03) }
      if (press) this.shown = this.text.length
      return false
    }
    this.after += dt
    const auto = this.seats.length === 0 && this.after >= this.hold
    if (press || auto) this.anim.open = false
    return false
  }

  draw(g) {
    const k = this.anim.k
    if (k <= 0) return
    const app = this.app
    const y0 = this.top ? 64 - Math.round((1 - k) * 30) : 360 - 86 + Math.round((1 - k) * 30)
    g.save()
    g.globalAlpha *= k
    // Speaker sprite stands at the left edge of the box.
    app.sprites.draw(g, this.login, 0, 62, y0 + 4, this.login === 'nous-girl' ? 0.8 : 0.7)
    nine(g, app.assets.img('assets/ui/frame.png'), 104, y0, 524, 78)
    // Name tag.
    const nw = measure(g, this.speaker, 10) + 16
    g.fillStyle = C.navy
    g.fillRect(116, y0 - 9, nw, 16)
    g.fillStyle = C.peri
    g.fillRect(116, y0 + 6, nw, 1)
    text(g, this.speaker, 124, y0 + 3, {size: 10, color: C.white})
    g.font = `bold 12px "Mona Sans","Helvetica Neue",Arial,sans-serif`
    const lines = wrap(g, this.text, 490)
    let left = Math.floor(this.shown)
    lines.slice(0, 3).forEach((line, i) => {
      const part = line.slice(0, Math.max(0, left))
      left -= line.length + 1
      text(g, part, 122, y0 + 26 + i * 17, {size: 12, color: C.text})
    })
    if (this.complete && Math.floor(this.after * 2.5) % 2 === 0) text(g, '▼', 608, y0 + 70, {size: 9, color: C.peri})
    g.restore()
  }
}

/**
 * Option menu. options: [{label, sub?, enabled?, icon?(g,x,y)}]. `seat` = human seat or null (CPU).
 * CPU: `cpuPick` index, cursor walks there then confirms. Returns chosen index from update(), else null.
 */
export class Menu {
  constructor(app, {title, options, seat = null, cpuPick = 0, x = 320, y = 150, w = 220, color = C.peri, think = 0.7}) {
    this.app = app
    this.title = title
    this.options = options.map(o => ({enabled: true, ...o}))
    this.seat = seat
    this.cpuPick = cpuPick
    this.x = x; this.y = y; this.w = w
    this.color = color
    this.index = Math.max(0, this.options.findIndex(o => o.enabled))
    this.anim = new Anim()
    this.timer = 0
    this.think = think
    this.chosen = null
    this.flash = 0
  }

  move(dir) {
    const n = this.options.length
    for (let s = 1; s <= n; s += 1) {
      const i = ((this.index + dir * s) % n + n) % n
      if (this.options[i].enabled) { this.index = i; this.app.audio.sfx('menu_move'); return }
    }
  }

  update(dt) {
    this.anim.update(dt)
    if (this.chosen !== null) {
      this.flash += dt
      if (this.flash > 0.25) this.anim.open = false
      return this.anim.closed ? this.chosen : null
    }
    if (this.anim.v < 1) return null
    const inp = this.app.input
    if (this.seat !== null) {
      if (inp.pressed(this.seat, 'up') || inp.pressed(this.seat, 'left')) this.move(-1)
      if (inp.pressed(this.seat, 'down') || inp.pressed(this.seat, 'right')) this.move(1)
      if (inp.pressed(this.seat, 'a') && this.options[this.index].enabled) this.confirm()
    } else {
      this.timer += dt
      if (this.timer >= this.think) {
        if (this.index !== this.cpuPick) { this.index = this.cpuPick; this.app.audio.sfx('menu_move'); this.timer = this.think - 0.3 }
        else this.confirm()
      }
    }
    return null
  }

  confirm() { this.chosen = this.index; this.app.audio.sfx('menu_ok') }

  get height() { return 26 + this.options.length * 20 + 8 }

  draw(g) {
    const k = this.anim.k
    const h = this.height
    const x0 = Math.round(this.x - this.w / 2), y0 = Math.round(this.y - h / 2)
    pop(g, k, this.x, this.y, () => {
      nine(g, this.app.assets.img('assets/ui/frame.png'), x0, y0, this.w, h)
      text(g, this.title, this.x, y0 + 18, {size: 11, color: C.white, align: 'center'})
      this.options.forEach((o, i) => {
        const yy = y0 + 28 + i * 20
        const sel = i === this.index
        const blink = this.chosen === i && Math.floor(this.flash * 16) % 2 === 0
        if (sel) { g.fillStyle = blink ? C.white : this.color; g.globalAlpha *= 0.28; g.fillRect(x0 + 8, yy, this.w - 16, 18); g.globalAlpha /= 0.28 }
        if (sel) text(g, '▶', x0 + 12, yy + 13, {size: 9, color: this.color})
        o.icon?.(g, x0 + 24, yy + 1)
        text(g, o.label, x0 + (o.icon ? 44 : 26), yy + 13, {size: 11, color: o.enabled ? C.text : C.dim})
        if (o.sub) text(g, o.sub, x0 + this.w - 12, yy + 13, {size: 10, color: o.enabled ? C.peri : C.dim, align: 'right', mono: true})
      })
    })
  }
}

/** Full-width banner that slides in (ease-out), holds and slides out. */
export class Banner {
  constructor(title, {sub = '', color = C.peri, hold = 1.1} = {}) {
    this.title = title; this.sub = sub; this.color = color; this.hold = hold; this.t = 0
    this.total = 0.25 + hold + 0.25
  }
  get done() { return this.t >= this.total }
  update(dt) { this.t += dt }
  draw(g) {
    const t = this.t
    const inK = easeOut(t / 0.25), outK = easeOut((t - 0.25 - this.hold) / 0.25)
    const x = t < 0.25 + this.hold ? lerp(640, 0, inK) : lerp(0, -640, outK)
    const h = this.sub ? 58 : 44
    const y = 180 - h / 2
    g.save()
    g.globalAlpha *= 0.94
    g.fillStyle = C.navy
    g.fillRect(x, y, 640, h)
    g.fillStyle = this.color
    g.fillRect(x, y, 640, 2); g.fillRect(x, y + h - 2, 640, 2)
    g.restore()
    text(g, this.title, x + 320, y + (this.sub ? 27 : 30), {size: 22, color: C.white, align: 'center'})
    if (this.sub) text(g, this.sub, x + 320, y + 46, {size: 11, color: this.color, align: 'center'})
  }
}

/** Floating "+3" (gold coins) / "-3" / any label rising from a world point. */
export class Float {
  constructor(label, x, y, {color = C.white, icon = null, dur = 1.2} = {}) {
    this.label = label; this.x = x; this.y = y; this.color = color; this.icon = icon; this.t = 0; this.dur = dur
  }
  get done() { return this.t >= this.dur }
  update(dt) { this.t += dt }
  draw(g, app, ox = 0, oy = 0) {
    const k = this.t / this.dur
    const y = this.y - 8 - easeOut(k) * 22 + oy
    const a = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25
    g.save()
    g.globalAlpha *= clamp(a, 0, 1)
    const w = measure(g, this.label, 13) + (this.icon ? 16 : 0)
    const x = this.x + ox - w / 2
    if (this.icon === 'coin') coinIcon(g, app.assets, x, y - 11)
    if (this.icon === 'star') starIcon(g, app.assets, x - 2, y - 13)
    text(g, this.label, x + (this.icon ? 16 : 0), y, {size: 13, color: this.color})
    g.restore()
  }
}

export {SEAT}

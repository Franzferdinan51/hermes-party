// UI widgets: animated panels, Nous Girl speech box (typewriter), option menus, banners, floating text.
import {C, SEAT, FONT, text, measure, coinIcon, starIcon, card, pill, polygon, gradient, halo, sweep, wings} from './draw.mjs'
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
    this.t = 0
    this.shown = 0
    this.after = 0
    this.anim = new Anim()
    this.done = false
    this.blipAcc = 0
  }

  get complete() { return this.shown >= this.text.length }

  update(dt) {
    this.t += dt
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
    if (press) this.app.audio.sfx?.('dialog_ok')
    if (press || auto) this.anim.open = false
    return false
  }

  draw(g) {
    const k = this.anim.k
    if (k <= 0) return
    const app = this.app
    const y = this.top ? 70 - (1 - k) * 20 : 273 + (1 - k) * 20
    const bob = Math.sin(this.t * 3) * 2
    g.save()
    g.globalAlpha *= k
    card(g, 37, y, 589, 76, {r: 22, border: C.marble, lineWidth: 2, top: C.navy})
    // The portrait is anchored to the plate, not above it: top dialogue stays clear of the HUD.
    pill(g, 16, y - 3, 82, 82, {color: C.marble, top: C.peri2, bottom: C.navy, pulse: true, t: this.t})
    halo(g, 57, y + 39, 40, C.lilac, 0.65)
    app.sprites.draw(g, this.login, 0, 57, y + 70 + bob, 0.71, {outline: C.lilac, outlineW: 1})
    const nw = Math.min(240, measure(g, this.speaker, 11) + 26)
    pill(g, 106, y - 8, nw, 19, {color: C.marble, top: C.white, bottom: C.stone})
    text(g, this.speaker, 106 + nw / 2, y + 5, {size: 11, color: C.deep, align: 'center', shadow: null, maxWidth: nw - 15})
    g.font = `bold 12px ${FONT}`
    const lines = wrap(g, this.text, 480)
    let left = Math.floor(this.shown)
    lines.slice(0, 3).forEach((line, i) => {
      const part = line.slice(0, Math.max(0, left))
      left -= line.length + 1
      text(g, part, 114, y + 45 - (Math.min(3, lines.length) - 1) * 8 + i * 17,
        {size: 12, color: C.white, maxWidth: 480})
    })
    if (this.complete) {
      const b = y + 55 + 2 * Math.sin(this.after * 7)
      polygon(g, [[599, b], [605, b + 3], [611, b], [605, b + 8]], C.lilac)
    }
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
    this.t = 0
    this.cursorY = this.index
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
    this.t += dt
    this.anim.update(dt)
    this.cursorY = lerp(this.cursorY, this.index, 1 - Math.exp(-23 * dt))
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
      card(g, x0, y0, this.w, h, {border: this.color, r: 15, rivets: true})
      text(g, this.title, this.x, y0 + 18, {size: 12, color: C.marble, align: 'center', maxWidth: this.w - 36})
      const blink = this.chosen !== null && Math.floor(this.flash * 16) % 2 === 0
      const yy = y0 + 28 + this.cursorY * 20
      pill(g, x0 + 8, yy, this.w - 16, 18, {color: blink ? C.white : this.color,
        pulse: true, t: this.t, top: C.indigo, bottom: C.navy})
      const dx = Math.sin(this.t * 5) * 1.5
      polygon(g, [[x0 + 15 + dx, yy + 5], [x0 + 21 + dx, yy + 9], [x0 + 15 + dx, yy + 13]], C.white)
      this.options.forEach((o, i) => {
        const y = y0 + 28 + i * 20
        const left = o.icon ? 44 : 26
        const right = o.sub ? Math.min(64, measure(g, o.sub, 10, {mono: true}) + 6) : 0
        o.icon?.(g, x0 + 24, y + 1)
        text(g, o.label, x0 + left, y + 13, {size: 11, color: o.enabled ? C.white : C.dim,
          maxWidth: this.w - left - right - 16})
        if (o.sub) text(g, o.sub, x0 + this.w - 16, y + 13, {size: 10, color: o.enabled ? C.lilac : C.dim,
          align: 'right', mono: true, maxWidth: right - 4})
      })
    })
  }
}

/** Folded silk ribbon, with a small overshoot on arrival. */
export class Banner {
  constructor(title, {sub = '', color = C.peri, hold = 1.1, y = 180} = {}) {
    this.y = y
    this.title = title; this.sub = sub; this.color = color; this.hold = hold; this.t = 0
    this.total = 0.25 + hold + 0.25
  }
  get done() { return this.t >= this.total }
  update(dt) { this.t += dt }
  draw(g) {
    const t = this.t
    const inK = easeOut(t / 0.25), outK = easeOut((t - 0.25 - this.hold) / 0.25)
    const cx = 320 + 640 * (1 - inK - outK) - 12 * Math.sin(Math.PI * inK)
    const w = Math.min(234, Math.max(127, measure(g, this.title, 22) / 2 + 32, measure(g, this.sub, 11) / 2 + 26))
    const h = this.sub ? 29 : 22
    g.save()
    g.translate(cx, this.y)
    const k = 0.84 + 0.16 * easeOutBack(t / 0.29)
    g.scale(k, k)
    halo(g, 0, 0, w + 76, this.color, 0.62, h * 2.2)
    for (const side of [-1, 1]) {
      const tail = [[w - 20, -h + 10], [w + 65, -h + 4], [w + 47, 5], [w + 65, h + 6], [w - 20, h + 9]]
      polygon(g, tail.map(([x, y]) => [side * x, y]), gradient(g, 0, -h, 0, h, C.indigo, C.deep))
      polygon(g, [[side * (w - 20), h], [side * (w - 20), h + 9], [side * w, h]], this.color)
    }
    wings(g, 0, 5, w + 5, 35, this.color)
    const silk = [[-w, -h], [-w + 12, 0], [-w, h], [0, h + 3], [w, h], [w - 12, 0], [w, -h], [0, -h - 3]]
    polygon(g, silk, gradient(g, 0, -h, 0, h, C.indigo, C.navy, C.deep))
    g.strokeStyle = this.color; g.lineWidth = 2; g.stroke?.()
    if (g.clip) {
      g.save(); g.clip(); sweep(g, -w, -h, 2 * w, 2 * h, t, 2); g.restore()
    }
    text(g, this.title, 0, this.sub ? -1 : 8, {size: 22, weight: 900, color: C.white, align: 'center', maxWidth: 2 * w - 42})
    if (this.sub) text(g, this.sub, 0, 18, {size: 11, color: C.marble, align: 'center', maxWidth: 2 * w - 42})
    g.restore()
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
    const scale = 0.7 + 0.3 * easeOutBack(this.t / 0.23)
    g.translate(this.x + ox, y - 5); g.scale(scale, scale); g.translate(-this.x - ox, 5 - y)
    const w = measure(g, this.label, 14) + (this.icon ? 16 : 0)
    const x = this.x + ox - w / 2
    if (this.icon === 'coin') coinIcon(g, app.assets, x, y - 11)
    if (this.icon === 'star') starIcon(g, app.assets, x - 2, y - 13)
    text(g, this.label, x + (this.icon ? 16 : 0), y, {size: 14, color: this.color, outline: C.deep})
    g.restore()
  }
}

export {SEAT}

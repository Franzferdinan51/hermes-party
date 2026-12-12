// Title: first input unlocks audio (browser rule) and starts the title BGM + logo drop; next input -> select.
import {C, SEAT, text, button, drawRays, drawSparkles, gradient, halo, polygon, sweep, wings} from '../ui/draw.mjs'
import {easeOutBounce, clamp} from '../ui/util.mjs'

export class TitleScene {
  name = 'title'
  constructor(app) {
    this.app = app
    this.t = 0
    this.started = app.audio.unlocked || app.params.auto
    this.logoT = this.started ? 0 : -1
    this.leaving = false
  }

  enter() { this.app.audio.bgm('title') }

  update(dt) {
    this.t += dt
    const inp = this.app.input
    if (!this.started) {
      if (inp.anyKey) {
        this.started = true
        this.logoT = 0
        this.app.audio.unlock()
        this.app.audio.preloadSmall()
        this.app.audio.sfx('menu_ok')
      }
      return
    }
    this.logoT += dt
    if (!this.leaving && this.logoT > 0.9 && inp.anyKey) {
      this.leaving = true
      this.app.audio.sfx('menu_ok')
      this.app.startSelect()
    }
  }

  draw(g) {
    const t = this.t
    const bg = this.app.assets.img('assets/bg/title.png')
    if (bg) g.drawImage(bg, 0, 0)
    else { g.fillStyle = C.deep; g.fillRect(0, 0, 640, 360) }
    // The source painting has a static host baked into its left foreground. Nest both
    // flanks in the same deep shadow to silhouette the live cast without a second host.
    for (const x of [150, 490]) {
      const shade = g.createRadialGradient?.(x, 301, 62, x, 301, 161)
      if (!shade?.addColorStop) continue
      shade.addColorStop(0, C.deep); shade.addColorStop(1, 'transparent')
      g.fillStyle = shade; g.fillRect(x - 162, 139, 324, 221)
    }
    g.fillStyle = gradient(g, 0, 220, 0, 360, 'transparent', '#17174094', C.deep)
    g.fillRect(0, 220, 640, 140)
    drawRays(g, 378, 180, 430, t, {count: 24, speed: 0.03, alpha: 0.16})
    drawSparkles(g, t, {}, {count: 88})
    this.drawCrest(g)
    this.drawCast(g)
    const ready = this.started && this.logoT >= 0.9
    const prompt = this.started ? 'PRESS START' : 'Click or press any key'
    halo(g, 320, 306, 137, C.peri, 0.6 + 0.15 * Math.sin(4 * t), 44)
    wings(g, 320, 307, 104, 31)
    button(g, 222, 288, 196, 37, prompt, {t, active: true, size: this.started ? 16 : 14,
      pressed: this.started && !ready || this.leaving})
    text(g, this.started ? 'A Hermes Agent party for Nous Research' : 'Play with sound', 320, 342,
      {size: 11, align: 'center', color: C.marble, outline: C.deep})
  }

  drawCrest(g) {
    const t = this.t
    const logo = this.app.assets.img('assets/ui/logo.png')
    const k = this.started ? easeOutBounce(clamp(this.logoT / 0.9, 0, 1)) : 1
    const cy = Math.round(72 + 2 * Math.sin(1.8 * t) - 19 * (1 - k))
    g.save()
    g.translate(320, cy)
    g.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k)
    halo(g, 0, 0, 283, C.peri, 0.68, 78)
    wings(g, 0, 4, 193, 85)
    // Tapered tablet with a double marble edge and two inset keystones.
    const edge = [[-210, 0], [-179, -30], [-48, -35], [0, -48], [48, -35], [179, -30],
      [210, 0], [179, 30], [48, 35], [0, 48], [-48, 35], [-179, 30]]
    polygon(g, edge, gradient(g, 0, -41, 0, 46, C.indigo, C.deep, C.navy))
    g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = C.peri2; g.stroke?.()
    g.lineWidth = 2; g.strokeStyle = C.marble; g.stroke?.()
    if (logo) g.drawImage(logo, -logo.width / 2, -logo.height / 2)
    else text(g, 'HERMES PARTY', 0, 11, {size: 34, color: C.white, align: 'center'})
    if (g.clip) {
      g.save(); g.clip(); sweep(g, -210, -48, 420, 96, t, 4.2); g.restore()
    }
    for (const side of [-1, 1]) {
      const x = side * 187
      polygon(g, [[x, -9], [x + 6, 0], [x, 9], [x - 6, 0]], C.lilac)
      const y = side * 39
      polygon(g, [[-15, y], [0, y - 6], [15, y], [0, y + 6]], C.marble)
    }
    g.restore()
  }

  drawCast(g) {
    const cast = [
      ['teknium1', 72, 323, 1.06], ['kshitijk4poor', 163, 301, 0.85],
      ['BearHuddleston', 476, 301, 0.85], ['helix4u', 564, 323, 1.06],
      ['nous-girl', 320, 269, 0.96],
    ]
    cast.forEach(([id, x, y, scale], i) => {
      const phase = (this.t * 0.37 + i / cast.length) % 1
      const hop = Math.sin(Math.PI * Math.min(1, phase * 5))
      const color = SEAT[i] ?? C.marble
      const light = Math.sin(this.t * 2 + i * 3)
      halo(g, x, y - 38, 70, color, 0.25 + 0.06 * light)
      halo(g, x, y + 2, 58, C.deep, 0.95, 10)
      halo(g, x, y + 2, 43, color, 0.68, 5)
      this.app.sprites.draw(g, id, hop > 0.1 ? 3 : 0, x, y - hop * 9 + light * 1.6, scale,
        {flip: x > 320, outline: color, outlineW: 1})
    })
  }
}

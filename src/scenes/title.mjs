// Title: first input unlocks audio (browser rule) and starts the title BGM + logo drop; next input -> select.
import {C, text} from '../ui/draw.mjs'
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
    const bg = this.app.assets.img('assets/bg/title.png')
    if (bg) g.drawImage(bg, 0, 0)
    else { g.fillStyle = C.bg; g.fillRect(0, 0, 640, 360) }
    if (!this.started) {
      g.fillStyle = 'rgba(13,13,36,0.55)'
      g.fillRect(0, 0, 640, 360)
      const a = 0.55 + 0.45 * Math.sin(this.t * Math.PI * 2 * 0.5)
      text(g, 'HERMES PARTY', 320, 160, {size: 22, color: C.white, align: 'center'})
      text(g, 'Click or press any key', 320, 190, {size: 12, color: C.peri, align: 'center', alpha: a})
      text(g, 'Sound on 🔊', 320, 210, {size: 10, color: C.text, align: 'center', alpha: 0.7})
      return
    }
    // Logo drops from above with a small bounce.
    const logo = this.app.assets.img('assets/ui/logo.png')
    const k = easeOutBounce(clamp(this.logoT / 0.9, 0, 1))
    const y = -60 + k * 92
    if (logo) g.drawImage(logo, Math.round(320 - logo.width / 2), Math.round(y))
    text(g, 'A Hermes Agent party for Nous Research', 320, y + 64, {size: 11, color: C.text, align: 'center', alpha: clamp(this.logoT - 0.6, 0, 1)})
    // PRESS START blinks slowly (1 Hz).
    if (this.logoT > 0.9 && Math.floor(this.t) % 2 === 0) {
      g.fillStyle = 'rgba(0,0,145,0.72)'
      g.fillRect(244, 292, 152, 24)
      text(g, 'PRESS START', 320, 309, {size: 14, color: C.white, align: 'center'})
    }
  }
}

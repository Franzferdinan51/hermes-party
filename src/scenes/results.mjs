// Results: Nous Girl announces the bonus stars one by one (star_get jingle each, BGM ducked), then the podium
// on assets/bg/results.png with characters in jump frames, results BGM, "Play again" -> select.
import {C, SEAT, text, starIcon, coinIcon, ordinal, card, pill, button, drawRays, drawSparkles, gradient, halo, polygon, wings} from '../ui/draw.mjs'
import {Speech, Banner, Anim, pop} from '../ui/widgets.mjs'
import {Co, clamp, easeOut} from '../ui/util.mjs'

// Podium tops measured on assets/bg/results.png: 1st centre, 2nd left, 3rd right; 4th on the floor.
const PODIUM = [{x: 320, y: 214}, {x: 211, y: 233}, {x: 429, y: 242}, {x: 548, y: 260}]
const MENU = [{label: 'Play again', x: 196}, {label: 'Title', x: 332}]
const MENU_Y = 318, MENU_W = 112, MENU_H = 29

export class ResultsScene {
  name = 'results'

  constructor(app, {board, events}) {
    this.app = app
    this.board = board
    this.events = events
    this.t = 0
    this.stage = 'bonus'
    this.widgets = []
    this.award = null
    this.awardAnim = new Anim()
    this.rows = []
    this.revealed = 0
    this.done = false
    this.choice = 0
    this.co = new Co(this.flow())
  }

  enter() {
    this.app.hp.scene = 'results-intro'
    this.app.audio.bgm(this.board.frenzy ? 'frenzy' : 'board', {fade: 0.7})
  }

  humanSeats() { return this.board.humanSeats() }
  nameOf(id) { return this.board.nameOf(id) }

  *ui(w) { this.widgets.push(w); while (!w.done) yield 0 }
  *say(body) { yield* this.ui(new Speech(this.app, {text: body, seats: this.humanSeats()})) ; yield 0.8 }

  *flow() {
    yield 0.4
    yield* this.say('Before the final count, I have three Bonus Stars to hand out!')
    for (const e of this.events.filter(x => x.type === 'bonus-star')) {
      this.award = e
      this.awardAnim = new Anim()
      this.app.audio.sfx('bonus')
      const who = e.players.map(id => this.nameOf(id)).join(' & ')
      const what = e.kind === 'minigame' ? `won the most minigame coins (${e.value})`
        : e.kind === 'coin' ? `held the most coins at once (${e.value})` : `landed on the most ? spaces (${e.value})`
      yield 0.5
      this.app.audio.jingle('star_get')
      for (const id of e.players) this.board.v(id).stars += 1
      yield* this.say(`The ${e.title} goes to ${who}, who ${what}!`)
      this.awardAnim.open = false
      yield 0.3
    }
    this.award = null
    const res = this.events.find(e => e.type === 'results')
    this.rows = res.standings.map(r => ({...r, name: this.nameOf(r.id)}))
    this.app.hp.standings = this.rows
    this.app.hp.winners = res.winners
    yield* this.say('And the Hermes Party Superstar is…')
    // Iris-free in-scene change: stripe wipe to the podium, BGM crossfades to results.
    let covered = false
    this.app.wipe('stripe', {onCovered: () => {
      covered = true
      this.stage = 'podium'
      this.app.hp.scene = 'results'
      this.app.audio.bgm('results')
    }})
    while (!covered) yield 0
    yield 0.6
    this.app.audio.jingle('game_end')
    const tied = res.winners.length > 1
    this.celebration = new Banner(tied ? 'Shared victory!' : `${this.nameOf(res.winners[0])} wins!`,
      {sub: tied ? 'Hermes Party Superstars' : 'Hermes Party Superstar', y: 44, hold: Infinity})
    // Reveal from last to first.
    for (let i = 0; i < this.rows.length; i += 1) { this.revealed = i + 1; this.app.audio.sfx('menu_ok'); yield 0.5 }
    yield 1.4
    this.stage = 'menu'
    this.menuAnim = new Anim()
    this.done = true
  }

  update(dt) {
    this.t += dt
    this.co.update(dt)
    for (const w of this.widgets) w.update(dt)
    this.widgets = this.widgets.filter(w => !w.done)
    this.awardAnim.update(dt)
    this.celebration?.update(dt)
    this.menuAnim?.update(dt)
    if (this.stage === 'menu' && !this.app.params.auto && this.menuAnim.v >= 1) {
      const inp = this.app.input
      if (inp.anyTake('left') || inp.anyTake('right') || inp.anyTake('up') || inp.anyTake('down')) { this.choice = 1 - this.choice; this.app.audio.sfx('menu_move') }
      let tapped = -1
      for (const p of inp.takeTaps()) {
        if (p.y < MENU_Y || p.y >= MENU_Y + MENU_H) continue
        tapped = MENU.findIndex(({x}) => p.x >= x && p.x < x + MENU_W)
        if (tapped !== -1) break
      }
      if (tapped !== -1) this.choice = tapped
      if (tapped !== -1 || inp.anyTake('a')) {
        this.app.audio.sfx('menu_ok')
        this.stage = 'leaving'
        if (this.choice === 0) this.app.startSelect()
        else this.app.startTitle()
      }
    }
  }

  draw(g) {
    const app = this.app
    if (this.stage === 'bonus') {
      this.board.draw(g)
      if (this.award) this.drawAward(g)
    } else {
      const bg = app.assets.img('assets/bg/results.png')
      if (bg) g.drawImage(bg, 0, 0)
      this.drawPodium(g)
    }
    for (const w of this.widgets) w.draw(g)
    if (this.stage === 'menu' || this.stage === 'leaving') this.drawMenu(g)
  }

  drawAward(g) {
    const e = this.award, k = this.awardAnim.k, t = this.t
    g.fillStyle = `rgba(13,13,36,${0.65 * k})`; g.fillRect(0, 0, 640, 360)
    pop(g, k, 320, 144, () => {
      const w = Math.max(252, 91 * e.players.length + 24)
      drawRays(g, 320, 113, 258, t, {alpha: 0.2, speed: 0.22})
      wings(g, 320, 116, w / 2 - 4, 66)
      card(g, 320 - w / 2, 77, w, 159, {border: C.marble, glow: 0.72, r: 29, rivets: true})
      const bob = 2 * Math.sin(t * 4)
      halo(g, 320, 77, 59, C.gold, 0.73)
      starIcon(g, this.app.assets, 296, 52 + bob, 3)
      drawSparkles(g, t, {x: 244, y: 41, w: 152, h: 66}, {count: 21})
      text(g, e.title, 320, 125, {size: 20, weight: 900, color: C.marble, align: 'center', maxWidth: w - 36})
      e.players.forEach((id, i) => {
        const x = 320 + (i - (e.players.length - 1) / 2) * 91
        const color = SEAT[this.board.v(id).seat]
        halo(g, x, 194, 40, color, 0.76, 8)
        this.app.sprites.draw(g, id, 3, x, 197 - Math.abs(Math.sin(t * 4 + i)) * 4, 0.53, {outline: color, outlineW: 1})
        text(g, this.nameOf(id), x, 216, {size: 11, color: C.white, align: 'center', maxWidth: 85})
      })
    })
  }

  drawPodium(g) {
    const t = this.t, app = this.app
    // Follow the painted shaft of sunlight. Sway the two side beams across the stone.
    for (const [i, p] of PODIUM.entries()) {
      const top = p.x - 124 + 27 * Math.sin(t * 0.6 + i)
      const beam = gradient(g, 0, 0, 0, p.y, '#FAFAFF96', '#FAFAFF12', '#FAFAFF59')
      polygon(g, [[top, 0], [top + 57, 0], [p.x + 48, p.y], [p.x - 48, p.y]], beam)
    }
    drawRays(g, 320, 160, 338, t, {color: C.white, speed: 0.18, count: 23, alpha: 0.52})
    this.drawConfetti(g)
    g.fillStyle = gradient(g, 0, 225, 0, 360, 'transparent', '#17174070', C.deep)
    g.fillRect(0, 225, 640, 135)
    this.rows.forEach((row, i) => {
      if (this.rows.length - 1 - i >= this.revealed) return
      const {x, y} = PODIUM[i]
      const color = SEAT[this.board.v(row.id).seat], win = row.rank === 1
      const jump = Math.abs(Math.sin(t * (win ? 4 : 3) + i)) * (win ? 8 : 3)
      const height = i === 0 ? 88 : win ? 77 : 65
      const scale = height / Math.max(40, app.sprites.height(row.id, 1, win ? 3 : 0))
      halo(g, x, y + 2, 48, C.deep, 0.98, 9)
      if (win) {
        halo(g, x, y - height / 2, height * 0.9, C.gold, 0.65 + Math.sin(t * 4) * 0.12)
        this.drawCrown(g, x, y - jump - height - 9)
      }
      app.sprites.draw(g, row.id, win ? 3 : 0, x, y - jump, scale, {outline: color})
      const py = y + 10
      card(g, x - 51, py, 102, 40, {r: 13, color, glow: win ? 0.55 : 0})
      pill(g, x - 45, py + 20, 25, 15, {fill: color, color, gloss: false})
      text(g, ordinal(row.rank), x - 32, py + 31, {size: 10, align: 'center', color: C.deep, shadow: null})
      text(g, row.name, x, py + 15, {size: 11, color: C.white, align: 'center', maxWidth: 91})
      starIcon(g, app.assets, x - 16, py + 21, 0.875)
      text(g, String(row.stars), x, py + 32, {size: 11, color: C.white, mono: true, maxWidth: 14})
      coinIcon(g, app.assets, x + 15, py + 22)
      text(g, String(row.coins), x + 28, py + 32, {size: 11, color: C.white, mono: true, maxWidth: 19})
    })
    this.celebration?.draw(g)
  }

  drawCrown(g, x, y) {
    g.save(); g.translate(x, y)
    halo(g, 0, -8, 34, C.white, 0.95)
    polygon(g, [[-15, -16], [-7, -9], [0, -20], [7, -9], [15, -16], [12, 0], [-12, 0]],
      gradient(g, 0, -18, 0, 0, C.marble, C.gold, '#D99027'))
    g.lineJoin = 'round'; g.strokeStyle = C.navy; g.lineWidth = 2; g.stroke?.()
    polygon(g, [[0, -12], [3, -8], [0, -4], [-3, -8]], C.peri2)
    drawSparkles(g, this.t, {x: -42, y: -26, w: 84, h: 36}, {count: 16, size: 1.5})
    g.restore()
  }

  drawConfetti(g) {
    const colors = [...SEAT, C.white, C.peri2]
    for (let i = 0; i < 84; i++) {
      const t = this.t, a = i * 2.37 + t * 3
      const x = (i * 149) % 660 - 10 + 17 * Math.cos(a * 0.6)
      const y = (i * 61 + t * (29 + i % 23)) % 350 - 8
      g.save(); g.translate(x, y); g.rotate?.(a)
      g.globalAlpha *= Math.min(1, (350 - y) / 95)
      g.fillStyle = colors[i % colors.length]
      g.fillRect(-2, -1, 5, 1.2 + 2 * Math.abs(Math.sin(a)))
      g.restore()
    }
  }

  drawMenu(g) {
    const k = this.menuAnim?.k ?? 1
    const y = MENU_Y + 9 * (1 - easeOut(clamp(k, 0, 1)))
    g.save(); g.globalAlpha *= k
    MENU.forEach(({label, x}, i) => {
      button(g, x, y, MENU_W, MENU_H, label, {active: this.choice === i, t: this.t})
    })
    g.restore()
  }
}

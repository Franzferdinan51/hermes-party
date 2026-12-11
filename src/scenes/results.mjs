// Results: Nous Girl announces the bonus stars one by one (star_get jingle each, BGM ducked), then the podium
// on assets/bg/results.png with characters in jump frames, results BGM, "Play again" -> select.
import {C, SEAT, nine, text, starIcon, coinIcon, ordinal} from '../ui/draw.mjs'
import {Speech, Banner, Anim, pop} from '../ui/widgets.mjs'
import {Co, clamp, easeOut} from '../ui/util.mjs'

// Podium tops measured on assets/bg/results.png: 1st centre, 2nd left, 3rd right; 4th on the floor.
const PODIUM = [{x: 320, y: 238}, {x: 200, y: 262}, {x: 440, y: 276}, {x: 562, y: 296}]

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
      this.app.audio.sfx('item')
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
    const winners = res.winners.map(id => this.nameOf(id)).join(' & ')
    this.widgets.push(new Banner(`${winners} wins!`, {sub: 'Hermes Party Superstar', hold: 2.0}))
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
    this.menuAnim?.update(dt)
    if (this.stage === 'menu' && !this.app.params.auto && this.menuAnim.v >= 1) {
      const inp = this.app.input
      if (inp.anyTake('left') || inp.anyTake('right') || inp.anyTake('up') || inp.anyTake('down')) { this.choice = 1 - this.choice; this.app.audio.sfx('menu_move') }
      if (inp.anyTake('a')) {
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
    const e = this.award
    const k = this.awardAnim.k
    pop(g, k, 320, 120, () => {
      nine(g, this.app.assets.img('assets/ui/frame.png'), 190, 56, 260, 120)
      starIcon(g, this.app.assets, 304, 66, 2)
      text(g, e.title, 320, 116, {size: 15, color: C.white, align: 'center'})
      e.players.forEach((id, i) => {
        const x = 320 + (i - (e.players.length - 1) / 2) * 70
        this.app.sprites.draw(g, id, 3, x, 164, 0.36)
      })
    })
  }

  drawPodium(g) {
    const app = this.app
    const rows = this.rows
    // Positions by rank order (ties share a rank but take separate steps).
    rows.forEach((r, i) => {
      const fromLast = rows.length - 1 - i
      if (fromLast >= this.revealed) return
      const p = PODIUM[Math.min(i, 3)]
      const x = i === 3 ? p.x : p.x
      const jump = r.rank === 1 ? Math.abs(Math.sin(this.t * 4)) * 10 : Math.abs(Math.sin(this.t * 3 + i)) * 4
      app.sprites.draw(g, r.id, 3, x, p.y - jump, r.rank === 1 ? 0.8 : 0.66)
      const pl = this.board.v(r.id)
      g.fillStyle = 'rgba(0,0,145,0.82)'
      g.fillRect(x - 52, p.y + 2 < 330 ? p.y + 4 : 300, 104, 30)
      const ty = p.y + 2 < 330 ? p.y + 4 : 300
      text(g, `${ordinal(r.rank)} ${r.name.length > 11 ? `${r.name.slice(0, 10)}…` : r.name}`, x, ty + 12, {size: 10, color: SEAT[pl.seat], align: 'center'})
      starIcon(g, app.assets, x - 40, ty + 14, 0.875)
      text(g, String(r.stars), x - 24, ty + 26, {size: 10, color: C.white, mono: true})
      coinIcon(g, app.assets, x + 6, ty + 16)
      text(g, String(r.coins), x + 20, ty + 26, {size: 10, color: C.white, mono: true})
    })
  }

  drawMenu(g) {
    const k = this.menuAnim?.k ?? 1
    const y = 18 + (1 - easeOut(clamp(k, 0, 1))) * -30
    ;['Play again', 'Title'].forEach((label, i) => {
      const x = 196 + i * 136
      const sel = this.choice === i
      g.fillStyle = sel ? C.peri : C.navy
      g.globalAlpha = k
      g.fillRect(x, y, 112, 24)
      g.globalAlpha = 1
      text(g, label, x + 56, y + 16, {size: 11, color: sel ? C.deep : C.white, align: 'center', shadow: sel ? null : C.deep, alpha: k})
    })
  }
}

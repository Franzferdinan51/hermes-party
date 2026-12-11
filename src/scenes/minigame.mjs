// Minigame scene: teams card -> MPDS How-to-Play card (minigame_intro BGM; A: Start, B: Practice; CPU-only
// auto-starts after 4 s) -> iris -> play (minigame BGM, cycling) -> FINISH -> win/lose jingle ducks the BGM ->
// results card with coins -> board (board BGM crossfades in on the iris back).
// Practice: iris into a throw-away instance of the game for 10 s (own rng, result ignored), iris back to the card.
// A minigame that throws (create/update/draw) is caught, logged in __HP.errors, and replaced by a random result.
import {randomMinigameResult} from '../engine/cpu.mjs'
import {KIND_LABEL, bgPath} from '../minigames/registry.mjs'
import {C, SEAT, nine, text, coinIcon, ordinal, rect, strokeRect, measure} from '../ui/draw.mjs'
import {Anim, pop} from '../ui/widgets.mjs'
import {KEYCAPS} from '../ui/input.mjs'
import {Co, wrap, easeOut, clamp, rngFrom} from '../ui/util.mjs'
import {seatOrderedPlayers, minigameInput} from './seats.mjs'

const TEAM_COL = {A: '#3D5CF2', B: '#F26D6D'}
const TEAM_NAME = {'1v3': ['SOLO', 'TEAM'], '2v2': ['BLUE', 'RED'], duel: ['CHALLENGER', 'RIVAL']}
export const RULES_AUTO = 4
export const RESULT_HOLD = 1.6
export const PRACTICE_SEC = 10

/** C5: exactly one winner takes the stake (capped by the loser's coins); anything else is a tie, no coins move. */
export function duelOutcome(winners, order, stake, coinsOf) {
  const winner = winners.length === 1 ? winners[0] : null
  const loser = winner ? order.find(id => id !== winner) : null
  const amount = winner ? Math.min(stake, coinsOf(loser)) : 0
  return {winner, loser, amount}
}

/** How-to-Play bottom bar (140,318 360x22) as two tap areas with a little slack: 'start' | 'practice' | null. */
export function howtoTap({x, y}) {
  if (y < 310 || y > 348 || x < 132 || x > 508) return null
  return x < 320 ? 'start' : 'practice'
}

export class MinigameScene {
  name = 'minigame'

  /** duel = {player, rival, stake}: a 2-player duel minigame; the board dispatches `duel-result` itself. */
  constructor(app, {mg, pending, board, duel = null}) {
    this.app = app
    this.mg = mg
    this.pending = pending
    this.board = board
    this.duel = duel
    this.order = duel ? [duel.player, duel.rival] : board.order
    this.stage = 'teams'
    this.t = 0
    this.stageT = 0
    this.inst = null
    this.practiceInst = null
    this.practiceDone = false
    this.practiced = 0
    this.result = null
    this.events = null
    this.failed = false
    this.anim = new Anim(0.25)
    const team = id => pending.teams ? (pending.teams.A.includes(id) ? 'A' : 'B') : null
    // D2: ctx.players in SEAT order (P1..P4), index = position, seat = select-screen seat; input index -> seat keys.
    this.players = seatOrderedPlayers(this.order.map(id => board.v(id)), {team, frames: id => app.sprites.frames(id)})
    // Teams card layout: real teams, or challenger vs rival for a duel.
    this.cardTeams = duel ? {A: [duel.player], B: [duel.rival]} : pending.teams
    this.rng = rngFrom((app.params.seed * 977 + board.round * 7919 + (duel ? 104729 * (1 + (board.duelCount ?? 0)) : 13)) >>> 0)
    this.co = new Co(this.flow())
  }

  enter() {
    this.app.hp.scene = 'minigame'
    this.app.hp.stage = 'teams'
    this.app.audio.bgm('minigame_intro')
  }

  humanSeats() { return this.players.filter(p => !p.cpu).map(p => p.seat) }
  pressedA() { return this.app.input.anyTake('a', this.humanSeats()) }

  /**
   * How-to-Play choice: a human's A starts, a human's B (back key) practises; CPU-only starts after 4 s.
   * Mouse/touch: the bottom bar is two hit areas, "A: Start" (left half) and "B: Practice" (right half); taps are
   * taken by position so a tap on Practice does not also start through the P1 `a` it synthesises.
   */
  howtoChoice() {
    const seats = this.humanSeats()
    if (!seats.length) return this.stageT >= RULES_AUTO ? 'start' : null
    for (const tap of this.app.input.takeTaps()) {
      const hit = howtoTap(tap)
      if (hit) return hit
    }
    if (this.app.input.anyTake('a', seats)) return 'start'
    if (this.app.input.anyTake('back', seats)) return 'practice'
    return null
  }

  showHowTo() {
    this.stage = 'rules'
    this.app.hp.stage = 'rules'
    this.stageT = 0
  }

  /** MPDS practice: the real game for PRACTICE_SEC on its own rng, no scoring, then back to the card. */
  *practice(trackIndex) {
    this.app.audio.sfx('menu_ok')
    let covered = false
    this.app.wipe('iris', {onCovered: () => {
      covered = true
      this.stage = 'practice'
      this.app.hp.stage = 'practice'
      this.stageT = 0
      this.practiced += 1
      this.practiceDone = false
      const seed = (this.app.params.seed * 31 + this.board.round * 977 + this.practiced * 7919 + 5) >>> 0
      try {
        this.practiceInst = this.mg.create(this.makeCtx(rngFrom(seed)))
      } catch (err) {
        this.app.logError(`minigame ${this.mg.id} practice create: ${err?.stack ?? err}`)
        this.practiceDone = true
      }
      this.app.audio.bgm('minigame', {index: trackIndex})
    }})
    while (!covered) yield 0
    while (!this.practiceDone && this.stageT < PRACTICE_SEC) yield 0
    covered = false
    this.app.wipe('iris', {onCovered: () => {
      covered = true
      try { this.practiceInst?.dispose?.() } catch {}
      this.practiceInst = null
      this.showHowTo()
      this.anim = new Anim(0.25)
      this.app.audio.bgm('minigame_intro')
    }})
    while (!covered) yield 0
  }

  *flow() {
    // Teams card.
    yield 1.6
    this.anim.open = false
    while (!this.anim.closed) yield 0
    this.showHowTo()
    this.anim = new Anim(0.25)
    this.app.audio.sfx('item')
    const trackIndex = this.app.audio.nextMinigameTrack()
    this.app.audio.prefetch('minigame', trackIndex)
    for (;;) {
      let choice = null
      while (this.stageT < 0.5 || !(choice = this.howtoChoice())) yield 0
      if (choice === 'start') break
      yield* this.practice(trackIndex)
    }
    this.app.audio.sfx('menu_ok')
    // Iris into play.
    let covered = false
    this.app.wipe('iris', {onCovered: () => {
      covered = true
      this.stage = 'play'
      this.app.hp.stage = 'play'
      this.stageT = 0
      this.start()
      this.app.audio.bgm('minigame', {index: trackIndex})
    }})
    while (!covered) yield 0
    while (!this.result) yield 0
    // FINISH: the win/lose jingle ducks the minigame BGM (shared jingle duck, never a cut); the BGM keeps
    // playing under the results card and crossfades to the board BGM on the iris back (BoardScene.enter).
    // Round minigames and duels take this same path.
    yield 0.5
    const humans = this.players.filter(p => !p.cpu).map(p => p.id)
    const won = humans.length === 0 || humans.some(id => this.result.winners.includes(id))
    this.app.audio.jingle(won ? 'minigame_win' : 'minigame_lose', {duck: true})
    if (this.duel) {
      this.events = duelOutcome(this.result.winners, this.order, this.duel.stake, id => this.board.v(id).coins)
      this.app.hp.duelsPlayed.push({game: this.mg.id, round: this.board.round, ...this.events})
    } else {
      this.events = this.board.dispatch({type: 'minigame-result', ranking: this.result.ranking, winners: this.result.winners})
      this.app.hp.minigamesPlayed.push(this.mg.id)
    }
    this.stage = 'results'
    this.app.hp.stage = 'results-card'
    this.stageT = 0
    this.anim = new Anim(0.25)
    while (this.stageT < RESULT_HOLD + 0.6 || !(this.pressedA() || this.stageT >= 5.5)) yield 0
    this.app.audio.sfx('menu_ok')
    this.app.backToBoard(this.events, {duel: !!this.duel})
  }

  /** Called by the app once the next scene is in place (screen covered): free the minigame instance now. */
  leave() {
    try { this.inst?.dispose?.() } catch {}
    this.inst = null
  }

  /** C1: ctx.bg = the loaded HD-2D background of this game, or null (draw-only, never changes results). */
  makeCtx(rng) {
    const app = this.app
    return {
      width: 640, height: 360,
      players: this.players.map(p => ({...p})),
      input: minigameInput(app.input, this.players),
      sfx: name => app.audio.sfx(name),
      rng,
      speed: app.params.speed,
      bg: app.assets?.img(bgPath(this.mg.id)) ?? null,     // headless shells have no asset store: null (C1)
    }
  }

  start() {
    try {
      this.inst = this.mg.create(this.makeCtx(this.rng))
    } catch (err) {
      this.fail('create', err)
    }
  }

  fail(where, err) {
    if (this.failed) return
    this.failed = true
    this.app.logError(`minigame ${this.mg.id} ${where}: ${err?.stack ?? err}`)
    const r = randomMinigameResult(this.duel ? {kind: '4way', teams: null} : this.pending, this.order, this.rng)
    this.result = {ranking: r.ranking, winners: r.winners}
    try { this.inst?.dispose?.() } catch {}
    this.inst = null
  }

  validate(r) {
    const ids = this.order
    const ok = r && Array.isArray(r.ranking) && r.ranking.length === ids.length && new Set(r.ranking).size === ids.length &&
      r.ranking.every(id => ids.includes(id)) && Array.isArray(r.winners) && r.winners.every(id => ids.includes(id)) &&
      new Set(r.winners).size === r.winners.length
    return ok ? {ranking: [...r.ranking], winners: [...r.winners]} : null
  }

  update(dt) {
    this.t += dt
    this.stageT += dt
    this.anim.update(dt)
    this.co.update(dt)
    if (this.stage === 'practice' && this.practiceInst && !this.practiceDone) {
      try {
        if (this.practiceInst.update(dt)) this.practiceDone = true     // practice result is ignored
      } catch (err) {
        this.app.logError(`minigame ${this.mg.id} practice update: ${err?.stack ?? err}`)
        this.practiceDone = true
      }
    }
    if (this.stage === 'play' && this.inst && !this.result) {
      try {
        const r = this.inst.update(dt)
        if (r) {
          const good = this.validate(r)
          if (!good) this.fail('result', new Error(`invalid result ${JSON.stringify(r)}`))
          // Keep the instance alive: its final frame is drawn under the results card; dispose on leaving.
          else this.result = good
        } else if (this.stageT > this.mg.durationSec + 3) {
          this.fail('timeout', new Error(`no result after ${this.stageT.toFixed(1)} s (durationSec ${this.mg.durationSec})`))
        }
      } catch (err) {
        this.fail('update', err)
      }
    }
  }

  draw(g) {
    if (this.stage === 'teams') return this.drawTeams(g)
    if (this.stage === 'rules') return this.drawHowTo(g)
    if (this.stage === 'practice') return this.drawPractice(g)
    // play and results: the minigame keeps drawing its final frame under the results card.
    if (this.inst) {
      try {
        g.save(); this.inst.draw(g); g.restore()
        g.imageSmoothingEnabled = false
      } catch (err) { g.restore(); this.fail('draw', err) }
    } else this.drawHowTo(g, true)
    if (this.stage === 'results') this.drawResults(g)
  }

  drawTeams(g) {
    const app = this.app
    const k = this.anim.k
    const p = this.duel ? {...this.pending, kind: 'duel', teams: this.cardTeams} : this.pending
    g.fillStyle = C.deep
    g.fillRect(0, 0, 640, 360)
    if (p.teams) {
      // Split screen: team A (blue) left, team B (red) right with a slanted seam.
      const s = easeOut(clamp(this.t / 0.35, 0, 1))
      g.fillStyle = TEAM_COL.A
      g.beginPath(); g.moveTo(0, 0); g.lineTo(340 * s, 0); g.lineTo(300 * s, 360); g.lineTo(0, 360); g.fill()
      g.fillStyle = TEAM_COL.B
      g.beginPath(); g.moveTo(640, 0); g.lineTo(640 - 300 * s, 0); g.lineTo(640 - 340 * s, 360); g.lineTo(640, 360); g.fill()
      g.fillStyle = C.navy
      g.globalAlpha = 0.45
      g.fillRect(0, 0, 640, 360)
      g.globalAlpha = 1
      ;['A', 'B'].forEach((side, si) => {
        const ids = p.teams[side]
        const cx = si === 0 ? 160 : 480
        text(g, p.kind === 'duel' ? (si === 0 ? 'CHALLENGER' : 'RIVAL') : p.kind === '1v3' ? (si === 0 ? 'SOLO' : 'TEAM') : `TEAM ${si === 0 ? 'BLUE' : 'RED'}`, cx, 70, {size: 18, color: C.white, align: 'center', alpha: k})
        ids.forEach((id, i) => {
          const x = cx + (i - (ids.length - 1) / 2) * 76
          const pl = this.players.find(q => q.id === id)
          app.sprites.draw(g, id, Math.floor(this.t * 4) % 2 ? 1 : 2, x, 230, 0.7, {alpha: k})
          text(g, pl.name, x, 250, {size: 10, color: C.white, align: 'center', alpha: k})
          text(g, pl.cpu ? 'CPU' : `P${pl.seat + 1}`, x, 264, {size: 9, color: SEAT[pl.seat], align: 'center', alpha: k})
        })
      })
      text(g, 'VS', 320, 190, {size: 28, color: C.white, align: 'center', alpha: k})
    } else {
      g.fillStyle = C.bg
      g.fillRect(0, 0, 640, 360)
      text(g, p.kind === 'battle' ? 'BATTLE! Everyone pays into the pot' : 'FREE FOR ALL', 320, 70, {size: 18, color: C.white, align: 'center', alpha: k})
      this.players.forEach((pl, i) => {
        const x = 320 + (i - (this.players.length - 1) / 2) * 120
        g.fillStyle = SEAT[pl.seat]
        g.globalAlpha = 0.25 * k
        g.fillRect(x - 50, 110, 100, 170)
        g.globalAlpha = 1
        app.sprites.draw(g, pl.id, Math.floor(this.t * 4 + i) % 2 ? 1 : 2, x, 240, 0.8, {alpha: k})
        text(g, pl.name, x, 262, {size: 10, color: C.white, align: 'center', alpha: k})
        text(g, pl.cpu ? 'CPU' : `P${pl.seat + 1}`, x, 276, {size: 9, color: SEAT[pl.seat], align: 'center', alpha: k})
      })
    }
    const head = this.duel ? `DUEL · ${this.duel.stake} coins` : KIND_LABEL[p.kind] ?? p.kind
    text(g, `${head} · ${this.mg.title}`, 320, 320, {size: 13, color: C.peri, align: 'center', alpha: k})
  }

  teamOf(id) {
    const t = this.cardTeams
    return t ? (t.A.includes(id) ? 'A' : 'B') : null
  }

  /**
   * MPDS How-to-Play card: framed preview picture (the game's HD-2D background) left, rules panel right, title and
   * kind badge on top, a controls row with key caps per human seat (team colours for 1v3/2v2/duel), and the bottom
   * bar "A: Start · B: Practice" (CPU-only: auto-start countdown).
   */
  drawHowTo(g, plain = false) {
    const app = this.app
    const intro = app.assets.img('assets/bg/minigame-intro.png')
    if (intro) g.drawImage(intro, 0, 0)
    else rect(g, 0, 0, 640, 360, C.bg)
    rect(g, 0, 0, 640, 360, 'rgba(13,13,36,0.55)')
    if (plain) return
    const k = this.anim.k
    // The round's kind, not the game's own: a battle that fell back to a 4way game still reads Battle.
    const kind = this.duel ? 'duel' : this.pending.kind ?? this.mg.kind
    pop(g, k, 320, 180, () => {
      nine(g, app.assets.img('assets/ui/frame.png'), 12, 10, 616, 340)
      // Title + kind badge.
      const badge = KIND_LABEL[kind] ?? kind
      const tw = measure(g, this.mg.title, 20), bw = measure(g, badge, 10) + 16
      const x0 = Math.round(320 - (tw + 10 + bw) / 2)
      text(g, this.mg.title, x0, 44, {size: 20, color: C.white})
      rect(g, x0 + tw + 10, 31, bw, 17, kind === 'duel' ? C.red : C.peri)
      text(g, badge, x0 + tw + 10 + bw / 2, 44, {size: 10, color: C.deep, align: 'center', shadow: null})
      text(g, 'HOW TO PLAY', 320, 22, {size: 8, color: C.peri, align: 'center'})
      // Preview picture (280x158) in a frame.
      const px = 30, py = 58, pw = 280, ph = 158
      rect(g, px - 4, py - 4, pw + 8, ph + 8, C.deep)
      strokeRect(g, px - 4, py - 4, pw + 8, ph + 8, C.peri, 2)
      const bg = app.assets.img(bgPath(this.mg.id))
      if (bg) {
        g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
        g.drawImage(bg, px, py, pw, ph)
        g.restore()
      } else {
        rect(g, px, py, pw, ph, C.navy)
        text(g, this.mg.title, px + pw / 2, py + ph / 2, {size: 12, color: C.peri, align: 'center'})
      }
      // Rules panel: text wraps inside the panel (no overflow).
      const rx = 322, ry = 54, rw = 290, rh = 166
      rect(g, rx, ry, rw, rh, 'rgba(0,0,145,0.55)')
      strokeRect(g, rx, ry, rw, rh, C.peri2, 1)
      text(g, 'Rules', rx + 10, ry + 16, {size: 10, color: C.peri})
      g.font = `bold 11px "Mona Sans","Helvetica Neue",Arial,sans-serif`
      const lines = wrap(g, this.mg.rules, rw - 20)
      lines.slice(0, 9).forEach((line, i) => text(g, line, rx + 10, ry + 34 + i * 15, {size: 11, color: C.text}))
      // Controls: the game's control line, then one chip per player (human seats show their key caps).
      g.font = `normal 10px "Mona Sans","Helvetica Neue",Arial,sans-serif`
      wrap(g, `Controls: ${this.mg.controls}`, 580).slice(0, 2)
        .forEach((line, i) => text(g, line, 320, 238 + i * 12, {size: 10, weight: 'normal', color: C.text, align: 'center'}))
      const n = this.players.length
      const cw = Math.min(140, Math.floor((580 - (n - 1) * 8) / n))
      const cx0 = 320 - (n * cw + (n - 1) * 8) / 2
      this.players.forEach((pl, i) => {
        const x = cx0 + i * (cw + 8), y = 260
        const team = this.teamOf(pl.id)
        rect(g, x, y, cw, 48, team ? TEAM_COL[team] : 'rgba(13,13,36,0.75)')
        if (team) rect(g, x, y, cw, 48, 'rgba(13,13,36,0.35)')
        strokeRect(g, x, y, cw, 48, SEAT[pl.seat], 2)
        const tag = pl.cpu ? 'CPU' : `P${pl.seat + 1}`
        const head = team ? TEAM_NAME[kind]?.[team === 'A' ? 0 : 1] ?? '' : ''
        text(g, tag, x + 6, y + 14, {size: 10, color: SEAT[pl.seat]})
        text(g, head || pl.name.slice(0, 14), x + cw - 6, y + 14, {size: 9, color: C.white, align: 'right'})
        if (pl.cpu) {
          text(g, pl.name.slice(0, 18), x + cw / 2, y + 36, {size: 10, color: C.text, align: 'center'})
          return
        }
        const keys = KEYCAPS[pl.seat]
        keyCap(g, keys.move[0], x + 22, y + 21)
        keyCap(g, keys.move[1], x + 8, y + 33)
        keyCap(g, keys.move[2], x + 22, y + 33)
        keyCap(g, keys.move[3], x + 36, y + 33)
        keyCap(g, keys.a, x + 56, y + 27, C.peri)
        text(g, 'A', x + 72, y + 37, {size: 9, color: C.white})
        keyCap(g, keys.b, x + 84, y + 27, C.dim)
        text(g, 'B', x + 100, y + 37, {size: 9, color: C.white})
      })
    })
    // Bottom bar.
    rect(g, 140, 318, 360, 22, 'rgba(0,0,145,0.9)')
    strokeRect(g, 140, 318, 360, 22, C.peri, 1)
    const pulse = 0.8 + 0.2 * Math.sin(this.t * 5)
    if (this.humanSeats().length) {
      keyCap(g, 'A', 214, 322, C.peri)
      text(g, 'Start', 232, 334, {size: 11, color: C.white, alpha: pulse})
      text(g, '·', 320, 334, {size: 11, color: C.peri, align: 'center'})
      keyCap(g, 'B', 344, 322, C.dim)
      text(g, 'Practice', 362, 334, {size: 11, color: C.white, alpha: pulse})
    } else {
      const left = Math.max(0, Math.ceil(RULES_AUTO - this.stageT))
      text(g, `CPUs only · starting in ${left}…`, 320, 334, {size: 11, color: C.white, align: 'center', alpha: pulse})
    }
  }

  /** Practice run: the game itself under a PRACTICE tag with the seconds left. */
  drawPractice(g) {
    if (this.practiceInst) {
      try {
        g.save(); this.practiceInst.draw(g); g.restore()
      } catch (err) {
        g.restore()
        this.app.logError(`minigame ${this.mg.id} practice draw: ${err?.stack ?? err}`)
        this.practiceDone = true
        try { this.practiceInst.dispose?.() } catch {}
        this.practiceInst = null
      }
    } else this.drawHowTo(g, true)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.imageSmoothingEnabled = false
    g.globalAlpha = 1
    const left = Math.max(0, Math.ceil(PRACTICE_SEC - this.stageT))
    // Top right, under the games' top HUD band and clear of their bottom score panels.
    rect(g, 462, 32, 170, 20, 'rgba(242,109,109,0.92)')
    strokeRect(g, 462, 32, 170, 20, C.white, 1)
    text(g, `PRACTICE · ${left} s · no score`, 547, 46, {size: 10, color: C.white, align: 'center', shadow: C.deep})
  }

  drawResults(g) {
    if (this.duel) return this.drawDuelResult(g)
    const app = this.app
    const k = this.anim.k
    const mgr = this.events?.find(e => e.type === 'minigame-result')
    const pot = this.events?.find(e => e.type === 'battle-pot')
    if (!mgr) return
    g.fillStyle = `rgba(13,13,36,${0.55 * k})`
    g.fillRect(0, 0, 640, 360)
    pop(g, k, 320, 180, () => {
      nine(g, app.assets.img('assets/ui/frame.png'), 150, 60, 340, 240)
      text(g, 'Results', 320, 86, {size: 16, color: C.white, align: 'center'})
      if (pot) text(g, `Battle pot: ${pot.pot} coins`, 320, 102, {size: 10, color: C.peri, align: 'center'})
      mgr.ranking.forEach((id, i) => {
        const pl = this.players.find(p => p.id === id)
        const y = 112 + i * 44
        const win = mgr.winners.includes(id)
        g.fillStyle = win ? 'rgba(133,133,249,0.25)' : 'rgba(13,13,36,0.4)'
        g.fillRect(166, y, 308, 38)
        text(g, win ? 'WIN' : ordinal(i + 1), 184, y + 24, {size: 11, color: win ? C.white : C.peri, align: 'center'})
        const bounce = win ? Math.abs(Math.sin(this.t * 5 + i)) * 4 : 0
        app.sprites.draw(g, id, win ? 3 : 0, 226, y + 36 - bounce, 0.34)
        text(g, pl.name, 252, y + 18, {size: 11, color: C.white})
        text(g, pl.cpu ? 'CPU' : `P${pl.seat + 1}`, 252, y + 31, {size: 9, color: SEAT[pl.seat]})
        const gain = mgr.rewards[id] ?? 0
        const paid = pot ? pot.contributions[id] ?? 0 : 0
        const net = gain - paid
        if (net !== 0 || gain) {
          const show = clamp((this.stageT - 0.4 - i * 0.15) / 0.25, 0, 1)
          g.save(); g.globalAlpha *= show
          coinIcon(g, app.assets, 400, y + 13)
          text(g, `${net > 0 ? '+' : ''}${net}`, 416, y + 24, {size: 13, color: net > 0 ? C.gold : C.red, mono: true})
          g.restore()
        }
      })
      if (this.stageT > RESULT_HOLD) {
        const label = this.humanSeats().length ? 'Press A to continue' : 'Back to the board…'
        text(g, label, 320, 292, {size: 9, color: C.text, align: 'center', alpha: 0.6 + 0.4 * Math.sin(this.t * 5)})
      }
    })
  }

  /** Duel result card: winner takes the stake from the loser (coins move on the board afterwards). */
  drawDuelResult(g) {
    const app = this.app
    const k = this.anim.k
    const r = this.events
    if (!r) return
    g.fillStyle = `rgba(13,13,36,${0.55 * k})`
    g.fillRect(0, 0, 640, 360)
    pop(g, k, 320, 180, () => {
      nine(g, app.assets.img('assets/ui/frame.png'), 170, 80, 300, 200)
      text(g, r.winner ? 'Duel won!' : 'Duel drawn!', 320, 106, {size: 16, color: C.white, align: 'center'})
      this.order.forEach((id, i) => {
        const pl = this.players.find(p => p.id === id)
        const x = i === 0 ? 250 : 390
        const win = r.winner === id
        const bounce = win ? Math.abs(Math.sin(this.t * 5)) * 5 : 0
        app.sprites.draw(g, id, win ? 3 : 0, x, 210 - bounce, 0.6)
        text(g, pl.name, x, 228, {size: 10, color: C.white, align: 'center'})
        text(g, pl.cpu ? 'CPU' : `P${pl.seat + 1}`, x, 241, {size: 9, color: SEAT[pl.seat], align: 'center'})
        const net = !r.winner ? 0 : win ? r.amount : -r.amount
        const show = clamp((this.stageT - 0.4) / 0.25, 0, 1)
        if (r.winner) {
          g.save(); g.globalAlpha *= show
          coinIcon(g, app.assets, x - 18, 248)
          text(g, `${net > 0 ? '+' : ''}${net}`, x - 2, 259, {size: 13, color: net > 0 ? C.gold : C.red, mono: true})
          g.restore()
        }
      })
      text(g, 'VS', 320, 180, {size: 16, color: C.peri, align: 'center'})
      if (this.stageT > RESULT_HOLD) {
        const label = this.humanSeats().length ? 'Press A to continue' : 'Back to the board…'
        text(g, label, 320, 272, {size: 9, color: C.text, align: 'center', alpha: 0.6 + 0.4 * Math.sin(this.t * 5)})
      }
    })
  }
}

/** A 14x14 key cap with its glyph (How-to-Play controls row). */
function keyCap(g, glyph, x, y, face = C.marble) {
  rect(g, x, y + 2, 14, 14, C.deep)
  rect(g, x, y, 14, 14, face)
  strokeRect(g, x, y, 14, 14, C.deep, 1)
  text(g, glyph, x + 7, y + 11, {size: 9, color: C.ink, align: 'center', shadow: null})
}

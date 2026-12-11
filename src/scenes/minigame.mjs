// Minigame scene: teams card -> rules card (minigame_intro BGM, A or auto after 4 s) -> iris -> play
// (minigame BGM, cycling) -> FINISH -> win/lose jingle ducks the BGM -> results card with coins -> board
// (board BGM crossfades in on the iris back).
// A minigame that throws (create/update/draw) is caught, logged in __HP.errors, and replaced by a random result.
import {randomMinigameResult} from '../engine/cpu.mjs'
import {KIND_LABEL} from '../minigames/registry.mjs'
import {C, SEAT, nine, text, coinIcon, ordinal} from '../ui/draw.mjs'
import {Anim, pop} from '../ui/widgets.mjs'
import {Co, wrap, easeOut, clamp, rngFrom} from '../ui/util.mjs'
import {seatOrderedPlayers, minigameInput} from './seats.mjs'

const TEAM_COL = {A: '#3D5CF2', B: '#F26D6D'}
export const RULES_AUTO = 4
export const RESULT_HOLD = 1.6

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

  *flow() {
    // Teams card.
    yield 1.6
    this.anim.open = false
    while (!this.anim.closed) yield 0
    this.stage = 'rules'
    this.app.hp.stage = 'rules'
    this.stageT = 0
    this.anim = new Anim(0.25)
    this.app.audio.sfx('item')
    const trackIndex = this.app.audio.nextMinigameTrack()
    this.app.audio.prefetch('minigame', trackIndex)
    while (this.stageT < 0.5 || !(this.pressedA() || this.stageT >= RULES_AUTO)) yield 0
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
      // One winner takes the stake (capped by the loser's coins); a shared win is a draw.
      const winner = this.result.winners.length === 1 ? this.result.winners[0] : null
      const loser = winner && this.order.find(id => id !== winner)
      const amount = winner ? Math.min(this.duel.stake, this.board.v(loser).coins) : 0
      this.events = {winner, loser, amount}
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

  start() {
    const app = this.app
    const ctx = {
      width: 640, height: 360,
      players: this.players.map(p => ({...p})),
      input: minigameInput(app.input, this.players),
      sfx: name => app.audio.sfx(name),
      rng: this.rng,
      speed: app.params.speed,
    }
    try {
      this.inst = this.mg.create(ctx)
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
    if (this.stage === 'rules') return this.drawRules(g)
    // play and results: the minigame keeps drawing its final frame under the results card.
    if (this.inst) {
      try {
        g.save(); this.inst.draw(g); g.restore()
        g.imageSmoothingEnabled = false
      } catch (err) { g.restore(); this.fail('draw', err) }
    } else this.drawRules(g, true)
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

  drawRules(g, plain = false) {
    const app = this.app
    const bg = app.assets.img('assets/bg/minigame-intro.png')
    if (bg) g.drawImage(bg, 0, 0)
    else { g.fillStyle = C.bg; g.fillRect(0, 0, 640, 360) }
    if (plain) return
    const k = this.anim.k
    pop(g, k, 320, 190, () => {
      const ink = C.ink
      text(g, this.mg.title, 320, 124, {size: 22, color: C.navy, align: 'center', shadow: null})
      text(g, KIND_LABEL[this.mg.kind] ?? this.mg.kind, 320, 142, {size: 10, color: '#5C5CC8', align: 'center', shadow: null})
      g.font = 'bold 12px "Mona Sans","Helvetica Neue",Arial,sans-serif'
      // 300 px keeps every rules line inside the centre parchment of the HD-2D intro background
      const lines = wrap(g, this.mg.rules, 300)
      lines.slice(0, 5).forEach((line, i) => text(g, line, 320, 162 + i * 15, {size: 12, color: ink, align: 'center', shadow: null}))
      text(g, 'Controls', 320, 240, {size: 10, color: '#5C5CC8', align: 'center', shadow: null})
      g.font = 'normal 10px "Mona Sans","Helvetica Neue",Arial,sans-serif'
      wrap(g, this.mg.controls, 360).slice(0, 2).forEach((line, i) => text(g, line, 320, 254 + i * 13, {size: 10, weight: 'normal', color: ink, align: 'center', shadow: null}))
      const keys = this.players.filter(p => !p.cpu).map(p => `P${p.seat + 1} ${['WASD+F', 'Arrows+Enter', 'IJKL+H', 'Num 8456+0'][p.seat]}`).join('   ')
      if (keys) text(g, keys, 320, 284, {size: 9, color: '#5C5CC8', align: 'center', shadow: null})
    })
    const left = Math.max(0, Math.ceil(RULES_AUTO - this.stageT))
    const label = this.humanSeats().length ? `Practice skipped · Press A to start (${left})` : `Starting in ${left}…`
    g.fillStyle = 'rgba(0,0,145,0.85)'
    g.fillRect(200, 326, 240, 20)
    text(g, label, 320, 340, {size: 10, color: C.white, align: 'center', alpha: 0.75 + 0.25 * Math.sin(this.t * 5)})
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

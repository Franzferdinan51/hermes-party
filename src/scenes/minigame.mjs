// Minigame scene: teams card -> MPDS How-to-Play card (minigame_intro BGM; A: Start, B: Practice; CPU-only
// auto-starts after 4 s) -> iris -> play (minigame BGM, cycling) -> FINISH -> win/lose jingle ducks the BGM ->
// results card with coins -> board (board BGM crossfades in on the iris back).
// Practice: iris into a throw-away instance of the game for 10 s (own rng, result ignored), iris back to the card.
// A minigame that throws (create/update/draw) is caught, logged in __HP.errors, and replaced by a random result.
import {randomMinigameResult} from '../engine/cpu.mjs'
import {KIND_LABEL, bgPath} from '../minigames/registry.mjs'
import {C, SEAT, FONT, text, coinIcon, rankMedal, meterBar, rect, card, pill, keyCap, gradient, halo,
  polygon, drawRays, drawSparkles, roundRectPath, sweep, wings} from '../ui/draw.mjs'
import {Anim, pop} from '../ui/widgets.mjs'
import {KEYCAPS} from '../ui/input.mjs'
import {Co, wrap, easeOut, easeOutBack, clamp, rngFrom} from '../ui/util.mjs'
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

// Shared by drawing, hover and tap handling. The gap between the buttons is inert.
const ACTIONS = {
  start: {x: 132, y: 310, w: 180, h: 38},
  practice: {x: 328, y: 310, w: 180, h: 38},
}
export function howtoTap({x, y}) {
  for (const [choice, box] of Object.entries(ACTIONS)) {
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return choice
  }
  return null
}

// 아래 6비트는 유지 중인 키, 위 6비트는 직전 전송 이후의 짧은 누름이다.
const KEYS = ['up', 'down', 'left', 'right', 'a', 'back']
const BIT = {up: 1, down: 2, left: 4, right: 8, a: 16, back: 32, b: 32}
const TICK = 1 / 30

// 패킷에 좌표가 없으면 키보드 전용 입력이다. 방장도 전송한 정수 좌표만 사용한다.
function aim(ax, ay) {
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null
  return {ax: clamp(Math.round(ax), 0, 640), ay: clamp(Math.round(ay), 0, 360)}
}

// 방장은 각 틱의 실제 입력을 확정한다. 게스트는 같은 고정 간격으로 그 입력만 재생한다.
// 게임별 내부 상태나 이미지 객체를 직렬화할 필요 없이 느린 화면도 따라잡을 수 있다.
class MatchRelay {
  constructor(net, match, players, scrub) {
    this.net = net
    this.match = match
    this.players = players
    this.elapsed = this.inputT = this.edges = this.tick = 0
    this.masks = [0, 0, 0, 0]
    this.aims = [null, null, null, null]
    this.frameAims = []
    this.scrub = scrub
    this.lastSlide = 0
    this.frames = []
    this.frame = []
    this.input = {
      down: (i, key) => !!(this.frame[players[i]?.seat] & BIT[key]),
      pressed: (i, key) => !!(this.frame[players[i]?.seat] & (BIT[key] << 6)),
      pointer: i => {
        const p = this.frameAims[players[i]?.seat]
        return p ? {x: p.ax, y: p.ay} : null
      },
    }
    this.off = [
      net.on('mg_input', msg => {
        if (msg.match !== match || msg.from === net.seat || !net.isHost) return
        this.record(msg.seat, msg.mask, msg.pressed, aim(msg.ax, msg.ay))
      }),
      net.on('mg_state', msg => {
        if (msg.match !== match || msg.from === net.seat) return
        this.started = true
        if (msg.inputs) this.frames.push(msg)
      }),
      net.on('mg_finish', msg => {
        if (msg.match === match) { this.started = true; this.finish = msg }
      }),
      net.on('seat_cpu_takeover', ({seat}) => {
        this.masks[seat] = 0
        this.aims[seat] = null
        const player = players.find(p => p.seat === seat)
        if (player) player.cpu = true
      }),
    ]
  }

  record(seat, mask, pressed, pointer) {
    this.aims[seat] = pointer
    this.masks[seat] = (mask & 63) | ((pressed & 63) << 6) | (this.masks[seat] & 0xfc0)
  }

  capture(input, dt) {
    const {net, match} = this, seat = net.seat
    if (!this.players.some(p => p.seat === seat && !p.cpu)) return
    for (const key of KEYS) if (input.pressed(seat, key)) this.edges |= BIT[key]
    // 조준 게임의 마우스 이동은 방향키가 아니다. Sky Launch만 전송 주기당 한 번 교대로 충전한다.
    if (this.scrub && Math.abs(input.swipeX) >= 14 && !(this.edges & (BIT.left | BIT.right))) {
      this.lastSlide = -this.lastSlide || Math.sign(input.swipeX)
      this.edges |= this.lastSlide < 0 ? BIT.left : BIT.right
    }
    this.inputT += dt
    if (this.inputT + 1e-9 < TICK) return
    this.inputT -= TICK
    let mask = 0
    for (const key of KEYS) if (input.down(seat, key)) mask |= BIT[key]
    const p = input.pointerPos, pointer = aim(p?.x, p?.y)
    net.send('mg_input', {match, seat, mask, pressed: this.edges, ...pointer})
    if (net.isHost) this.record(seat, mask, this.edges, pointer)
    this.edges = 0
  }

  update(dt, app, step) {
    const {net, match} = this
    if (!this.finish) this.capture(app.input, dt / (app.params.speed || 1))
    for (const msg of this.frames) {
      this.frame = msg.inputs
      this.frameAims = msg.aims ?? []
      this.tick = msg.tick
      for (const p of this.players) p.cpu = !!(msg.cpus & (1 << p.seat))
      step()
    }
    this.frames.length = 0
    if (!net.isHost || this.finish || this.sent) return
    this.elapsed += dt
    if (this.elapsed + 1e-9 < TICK) return
    this.elapsed -= TICK
    let cpus = 0
    for (const p of this.players) {
      if (net.room.seats[p.seat].cpu) p.cpu = true
      if (p.cpu) cpus |= 1 << p.seat
    }
    this.frame = this.masks.slice()
    this.masks = this.masks.map(bits => bits & 63)
    this.frameAims = this.aims.slice()
    const aims = this.frameAims.some(Boolean) ? this.frameAims : undefined
    net.send('mg_state', {match, tick: ++this.tick, inputs: this.frame, cpus, aims})
    step()
  }

  publish(result) {
    if (this.net.isHost && !this.sent && !this.finish) {
      this.sent = this.net.send('mg_finish', {match: this.match, ...result})
    }
  }

  close() { for (const off of this.off) off() }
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
    // 화면 주인은 실제 좌석 번호다. 시뮬레이션은 양쪽 모두 같은 플레이어 순서와 입력을 쓴다.
    const humans = this.humanSeats()
    this.viewerSeat = app.net?.connected ? app.net.seat : humans.length === 1 ? humans[0] : null
    // Teams card layout: real teams, or challenger vs rival for a duel.
    this.cardTeams = duel ? {A: [duel.player], B: [duel.rival]} : pending.teams
    this.rng = rngFrom((app.params.seed * 977 + board.round * 7919 + (duel ? 104729 * (1 + (board.duelCount ?? 0)) : 13)) >>> 0)
    if (app.net?.inRoom) {
      const match = `${board.round}:${duel ? board.duelCount : 'round'}:${mg.id}`
      this.relay = new MatchRelay(app.net, match, this.players, mg.id === 'rate-limit-dash')
      app.net.replayMatch?.(match)
    }
    this.co = new Co(this.flow())
  }

  enter() {
    this.previousSeat = this.app.input.localSeat ?? null
    this.app.input.setLocalSeat?.(this.viewerSeat)
    this.app.hp.scene = 'minigame'
    this.app.hp.stage = 'teams'
    this.app.audio.bgm('minigame_intro')
    const canvas = this.app.canvas
    this.hoverButton = e => {
      if (this.stage !== 'rules' || e.pointerType === 'touch') return
      const r = canvas.getBoundingClientRect()
      this.hover = howtoTap({x: (e.clientX - r.left) * 640 / r.width, y: (e.clientY - r.top) * 360 / r.height})
    }
    this.clearHover = () => { this.hover = null }
    canvas?.addEventListener?.('pointermove', this.hoverButton)
    canvas?.addEventListener?.('pointerleave', this.clearHover)
  }

  humanSeats() { return this.players.filter(p => !p.cpu).map(p => p.seat) }
  pressedA() { return this.app.input.anyTake('a', this.humanSeats()) }

  /**
   * How-to-Play choice: a human's A starts, a human's B (back key) practises; CPU-only starts after 4 s.
   * Mouse/touch: the bottom bar is two hit areas, "A: Start" (left half) and "B: Practice" (right half); taps are
   * taken by position so a tap on Practice does not also start through the `a` it synthesises.
   */
  howtoChoice() {
    if (this.relay) {
      const {net, match, started} = this.relay
      if (started) return 'start'
      if (!net.isHost) return null
      const input = this.app.input
      const click = input.takeTaps().some(tap => howtoTap(tap) === 'start')
      if (click || input.anyTake('a') || input.code('Space') || this.stageT >= RULES_AUTO) {
        this.relay.started = net.send('mg_state', {match, start: true})
        if (this.relay.started) return 'start'
      }
      return null
    }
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
    this.choice = null
    this.hover = null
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
    const trackIndex = this.app.audio.nextMinigameTrack()
    this.app.audio.prefetch('minigame', trackIndex)
    for (;;) {
      let choice = null
      while (this.stageT < 0.5 || !(choice = this.howtoChoice())) yield 0
      this.choice = choice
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
    const resultHold = this.relay ? 3 : 5.5
    while (this.stageT < resultHold && (this.relay || this.stageT < RESULT_HOLD + 0.6 || !this.pressedA())) yield 0
    this.app.audio.sfx('menu_ok')
    this.app.backToBoard(this.events, {duel: !!this.duel})
  }

  /** Called by the app once the next scene is in place (screen covered): free the minigame instance now. */
  leave() {
    this.app.input.setLocalSeat?.(this.previousSeat ?? null)
    this.relay?.close()
    this.app.canvas?.removeEventListener?.('pointermove', this.hoverButton)
    this.app.canvas?.removeEventListener?.('pointerleave', this.clearHover)
    try { this.inst?.dispose?.() } catch {}
    this.inst = null
  }

  /** C1: ctx.bg = the loaded HD-2D background of this game, or null (draw-only, never changes results). */
  makeCtx(rng) {
    const app = this.app
    return {
      width: 640, height: 360, viewerSeat: this.viewerSeat, // 그리기 전용
      players: this.relay ? this.players : this.players.map(p => ({...p})),
      input: this.relay?.input ?? minigameInput(app.input, this.players),
      sfx: name => app.audio.sfx(name),
      drawHead: (g, id, x, y, size) => app.sprites.head?.(g, id, x, y, size),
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
    this.complete({ranking: r.ranking, winners: r.winners})
    try { this.inst?.dispose?.() } catch {}
    this.inst = null
  }

  complete(result) {
    if (!this.relay) this.result = result
    else {
      this.proposed = result
      this.relay.publish(result)
    }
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
    if (this.stage !== 'play' || this.result) return
    if (!this.relay) return this.simulate(dt, this.stageT)
    const relay = this.relay
    relay.update(dt, this.app, () => this.simulate(TICK, relay.tick * TICK))
    // 방장 이탈 직전의 마지막 프레임을 받은 새 방장도 확정 메시지를 보낼 수 있다.
    if (this.proposed) relay.publish(this.proposed)
    if (relay.finish) this.result = this.validate(relay.finish)
  }

  simulate(dt, elapsed) {
    if (!this.inst || this.proposed) return
    try {
      const r = this.inst.update(dt)
      if (r) {
        const good = this.validate(r)
        if (!good) this.fail('result', new Error(`invalid result ${JSON.stringify(r)}`))
        else this.complete(good)
      } else if (elapsed > this.mg.durationSec + 3) {
        this.fail('timeout', new Error(`no result after ${elapsed.toFixed(1)} s (durationSec ${this.mg.durationSec})`))
      }
    } catch (err) { this.fail('update', err) }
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
    if (this.stage === 'results') {
      // Fade to the same arena without the previous FINISH overlay behind the payouts.
      const bg = this.app.assets?.img(bgPath(this.mg.id))
      g.save(); g.globalAlpha *= this.anim.k
      if (bg) g.drawImage(bg, 0, 0, 640, 360)
      else rect(g, 0, 0, 640, 360, C.deep)
      drawRays(g, 320, 160, 350, this.t, {alpha: 0.28})
      drawSparkles(g, this.t, {}, {count: 52, speed: 26})
      g.restore()
      this.drawResults(g)
    }
  }

  drawTeams(g) {
    const t = this.t, teams = this.cardTeams, k = this.anim.k
    const bg = this.app.assets?.img(bgPath(this.mg.id))
    if (bg) g.drawImage(bg, 0, 0, 640, 360)
    else rect(g, 0, 0, 640, 360, C.deep)
    rect(g, 0, 0, 640, 360, '#0D0D248C')
    g.save(); g.globalAlpha *= k
    if (teams) {
      polygon(g, [[0, 0], [367, 0], [267, 360], [0, 360]], gradient(g, 0, 0, 270, 330, '#395BF3DB', '#1916528C', C.deep))
      polygon(g, [[367, 0], [640, 0], [640, 360], [267, 360]], gradient(g, 640, 0, 370, 330, '#D33861DB', '#6916418C', C.deep))
      polygon(g, [[364, 0], [370, 0], [270, 360], [264, 360]], gradient(g, 0, 0, 0, 360, 'transparent', C.white, 'transparent'))
      for (const side of ['A', 'B']) {
        const left = side === 'A', cx = left ? 151 : 489
        const ids = teams[side]
        const label = TEAM_NAME[this.kind][left ? 0 : 1]
        const dx = (1 - easeOutBack(t / 0.46)) * (left ? -320 : 320)
        this.teamBanner(g, cx + dx, this.kind === '2v2' ? `TEAM ${label}` : label, TEAM_COL[side])
        ids.forEach((id, i) => {
          const pl = this.players.find(p => p.id === id)
          const gap = ids.length === 3 ? 88 : 125
          this.contender(g, pl, cx + (i - (ids.length - 1) / 2) * gap, gap, ids.length === 1 ? 1.27 : ids.length === 2 ? 1.04 : 0.83)
        })
      }
      vsCrest(g, t)
    } else {
      const battle = this.kind === 'battle'
      this.teamBanner(g, 320, battle ? 'BATTLE' : 'FREE FOR ALL', C.peri)
      if (battle) text(g, 'Everyone pays into the pot!', 320, 92, {size: 13, color: C.white, align: 'center', outline: C.deep})
      this.players.forEach((pl, i) => this.contender(g, pl, 320 + (i - (this.players.length - 1) / 2) * 145, 145, 1.07))
    }
    drawSparkles(g, t, {h: 280}, {count: 56, speed: 28})
    const title = this.duel ? `${this.mg.title}  ·  ${this.duel.stake} coins` : this.mg.title
    wings(g, 320, 319, 151, 44)
    pill(g, 168, 298, 304, 39, {color: C.marble, t, pulse: true})
    text(g, title, 320, 324, {size: 18, weight: 900, color: C.marble, align: 'center', maxWidth: 277})
    g.restore()
  }

  teamBanner(g, cx, label, color) {
    const y = 50
    polygon(g, [[cx - 119, y - 18], [cx, y - 22], [cx + 119, y - 18], [cx + 108, y],
      [cx + 119, y + 18], [cx, y + 22], [cx - 119, y + 18], [cx - 108, y]], gradient(g, 0, y - 22, 0, y + 18, color, C.navy))
    g.strokeStyle = C.marble; g.lineWidth = 1.5; g.stroke?.()
    if (g.clip) {
      g.save(); g.clip(); sweep(g, cx - 119, y - 22, 238, 44, this.t, 2.4); g.restore()
    }
    text(g, label, cx, y + 7, {size: 19, weight: 900, color: C.white, align: 'center', maxWidth: 196})
  }

  contender(g, pl, x, gap, scale) {
    const t = this.t, color = SEAT[pl.seat], w = gap - 6
    const arc = Math.sin(t * 5.5 + pl.seat * 1.7)
    const beamX = x + Math.sin(t * 2 + pl.seat) * 17
    polygon(g, [[beamX - 9, 78], [beamX + 9, 78], [x + 0.52 * gap, 223], [x - 0.52 * gap, 223]],
      gradient(g, x, 78, x, 223, 'transparent', `${color}65`, '#FFFFFF18'))
    halo(g, x, 166, w * 0.72, color, 0.74, 92)
    halo(g, x, 221, w * 0.59, C.white, 0.92, 13)
    halo(g, x, 222, w * 0.31, C.deep, 0.96, 7)
    const frame = arc > 0.48 ? 3 : arc > 0 ? 1 : 2
    this.app.sprites.draw(g, pl.id, frame, x, 219 - Math.max(0, arc) * 8 + 35 * (1 - easeOut(t / 0.35)), scale,
      {outline: color, outlineW: 2})
    pill(g, x - w / 2, 234, w, 25, {border: color, top: C.navy})
    text(g, pl.name, x, 251, {size: 12, color: C.white, align: 'center', maxWidth: w - 11})
    text(g, `P${pl.seat + 1}${pl.cpu ? ' · CPU' : ''}`, x, 275, {size: 11, color, align: 'center', outline: C.deep})
  }

  teamOf(id) {
    const t = this.cardTeams
    return t ? (t.A.includes(id) ? 'A' : 'B') : null
  }

  // Use the pending kind even if the bag picked a 4way game for a Battle.
  get kind() { return this.duel ? 'duel' : this.pending.kind ?? this.mg.kind }

  drawHowTo(g, plain = false) {
    const intro = this.app.assets?.img('assets/bg/minigame-intro.png')
    if (intro) g.drawImage(intro, 0, 0)
    else rect(g, 0, 0, 640, 360, C.bg)
    rect(g, 0, 0, 640, 360, '#0D0D24BE')
    if (plain) return
    const t = this.t
    drawRays(g, 320, -70, 550, t, {color: C.lilac, alpha: 0.22})
    drawSparkles(g, t)
    pop(g, this.anim.k, 320, 180, () => {
      wings(g, 320, 21, 88, 56)
      text(g, 'HOW TO PLAY', 320, 29, {size: 22, weight: 900, color: C.marble, outline: C.deep, align: 'center'})
      this.drawPreview(g)
      this.drawRules(g)
      if (this.viewerSeat !== null) this.drawPCControls(g)
      else this.players.forEach((pl, i) => this.drawControls(g, pl, i))
      const left = Math.max(0, Math.ceil(RULES_AUTO - this.stageT))
      if (this.relay && !this.relay.net.isHost) {
        text(g, 'Waiting for the host to start…', 320, 334, {size: 14, color: C.marble, align: 'center'})
      } else if (this.relay || this.humanSeats().length) {
        this.drawAction(g, 'start')
        if (this.relay) text(g, `Auto-start in ${left}…`, 417, 334, {size: 14, color: C.marble, align: 'center'})
        else this.drawAction(g, 'practice')
      } else {
        pill(g, 213, 316, 214, 30, {color: C.lilac, pulse: true, t})
        text(g, `CPU match  ·  Starting in ${left}…`, 320, 335, {size: 12, color: C.white, align: 'center'})
      }
    })
  }

  drawAction(g, choice) {
    const {x, y, w, h} = ACTIONS[choice], start = choice === 'start', pressed = this.choice === choice
    const color = start ? C.green : C.lilac, top = y + (pressed ? 3 : 0)
    const lit = start || this.hover === choice
    pill(g, x, y + 4, w, h - 4, {fill: C.peri2, border: C.deep})
    pill(g, x, top, w, h - 4, {top: lit ? C.white : C.indigo, bottom: lit ? color : C.navy,
      border: lit ? C.white : color, pulse: true, lineWidth: 2, t: this.t})
    keyCap(g, start ? 'A' : 'B', x + 16, top + 4, color, {w: 27, h: 27, size: 16, pressed, pulse: true, t: this.t})
    text(g, start ? 'START' : 'PRACTICE', x + 104, top + 23, {size: 18, weight: 900, align: 'center',
      color: lit ? C.deep : C.white, shadow: null, maxWidth: w - 70})
  }

  drawPreview(g) {
    const t = this.t, x = 19, y = 47, w = 304, h = 171, cx = x + w / 2
    card(g, x - 5, y - 5, w + 10, h + 10, {r: 18, border: C.marble, glow: 0.38, lineWidth: 2, top: C.peri2})
    g.save()
    roundRectPath(g, x, y, w, h, 16); g.clip?.()
    const bg = this.app.assets?.img(bgPath(this.mg.id))
    if (bg) {
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
      const zoom = 1 + 0.025 * (1 - Math.cos(t * 0.7))
      const sw = bg.width / zoom, sh = bg.height / zoom
      g.drawImage(bg, (bg.width - sw) / 2, (bg.height - sh) / 2, sw, sh, x, y, w, h)
    } else drawRays(g, cx, y + 80, 190, t)
    drawSparkles(g, t, {x, y, w, h}, {count: 24})
    sweep(g, x, y, w, h, t, 5)
    rect(g, x, y + h - 72, w, 72, gradient(g, x, y + h - 72, x, y + h, 'transparent', C.deep))
    g.restore()
    const badge = this.duel ? `Duel  ·  ${this.duel.stake} coins` : KIND_LABEL[this.kind] ?? this.kind
    const bw = this.duel ? 116 : 82
    pill(g, x + 7, y + 7, bw, 22, {color: this.duel ? C.red : C.lilac})
    text(g, badge, x + 7 + bw / 2, y + 22, {size: 11, color: C.white, align: 'center', maxWidth: bw - 10})
    const ribbon = [[8, 185], [cx, 181], [334, 185], [326, 204], [334, 222], [cx, 226], [8, 222], [16, 204]]
    polygon(g, ribbon, gradient(g, 0, 181, 0, 225, C.peri2, C.indigo, C.deep))
    g.lineWidth = 2; g.strokeStyle = C.lilac; g.stroke?.()
    text(g, this.mg.title, cx, 212, {size: 23, weight: 900, color: C.white, align: 'center', maxWidth: 281, outline: C.navy})
  }

  drawRules(g) {
    const x = 355, w = 256
    card(g, 340, 42, 286, 181, {r: 17, border: C.lilac, top: C.indigo, lineWidth: 2, rivets: true})
    // 조작 설명부터 공간을 확보하고, 가장 긴 팀전 규칙도 한 줄씩 모두 그린다.
    g.font = `bold 12px ${FONT}`
    const controls = wrap(g, this.mg.controls, w)
    const split = 213 - controls.length * 14
    const space = split - 92
    let size = 14, rules
    for (; size >= 10; size--) {
      g.font = `bold ${size}px ${FONT}`
      rules = wrap(g, this.mg.rules, w)
      if (rules.length * (size + 3) <= space || size === 10) break
    }
    const step = Math.min(size + 3, space / rules.length)
    pill(g, x, 51, 124, 23, {top: C.white, bottom: C.green, border: C.white})
    // 작은 과녁 표식.
    for (const r of [8, 6, 3]) {
      roundRectPath(g, x + 15 - r, 62.5 - r, 2 * r, 2 * r, r)
      g.fillStyle = r === 6 ? C.white : C.navy; g.fill?.()
    }
    text(g, 'OBJECTIVE', x + 29, 68, {size: 14, weight: 900, color: C.navy, shadow: null})
    rect(g, x + 132, 62, w - 132, 1, C.peri)
    rules.forEach((line, i) => text(g, line, x, 79 + step * (i + 0.8), {size, color: C.white, maxWidth: w}))
    text(g, 'CONTROLS', x, split, {size: 12, color: C.lilac, weight: 900})
    rect(g, x + 78, split - 5, w - 78, 1, C.peri2)
    controls.forEach((line, i) => text(g, line, x, split + 15 + i * 14, {size: 12, color: C.marble, maxWidth: w}))
  }

  drawPCControls(g) {
    const seat = this.viewerSeat, pl = this.players.find(p => p.seat === seat), accent = SEAT[seat]
    card(g, 18, 233, 604, 66, {r: 14, border: accent, top: C.indigo})
    pill(g, 77, 242, 35, 19, {fill: accent, border: accent})
    text(g, `P${seat + 1}`, 94, 256, {size: 12, align: 'center', color: C.deep, shadow: null})
    if (!pl) { // LAN에서 다른 두 사람의 결투를 관전 중이다.
      text(g, 'Spectating this duel', 320, 272, {size: 16, align: 'center', color: C.white})
      return
    }
    this.app.sprites.head?.(g, pl.id, 29, 245, 42)
    const team = this.teamOf(pl.id)
    const role = team ? TEAM_NAME[this.kind][team === 'A' ? 0 : 1] : 'YOU'
    text(g, role, 119, 256, {size: 11, color: accent, maxWidth: 69})
    text(g, pl.name, 77, 282, {size: 14, color: C.white, maxWidth: 111})
    rect(g, 196, 243, 1, 46, C.peri2)
    const column = (x, title, keys, color, w) => {
      text(g, title, x, 254, {size: 12, color, align: 'center', maxWidth: w})
      keyCap(g, keys, x - w / 2, 262, color, {w, h: 27, size: 14})
    }
    const aim = this.mg.id === 'grounding-check' || (this.mg.id === 'branch-prediction' && team === 'A')
    const move = this.mg.id === 'rate-limit-dash' ? 'Move · Mouse slide' : aim ? 'Move · Mouse aim' : 'Move'
    column(282, move, 'WASD / Arrows', C.marble, 146)
    column(440, 'A  ·  F / Enter', 'Space / Click', C.green, 136)
    column(565, 'B  ·  Back', 'Q / Esc', C.lilac, 86)
  }

  drawControls(g, pl, i) {
    const n = this.players.length, w = n <= 2 ? 202 : 146, y = 233
    const x = 320 + (i - (n - 1) / 2) * (w + 8) - w / 2
    const team = this.teamOf(pl.id), accent = SEAT[pl.seat]
    const role = team ? TEAM_NAME[this.kind]?.[team === 'A' ? 0 : 1] : ''
    const tag = `P${pl.seat + 1}`
    card(g, x, y, w, 66, {r: 14, border: team ? TEAM_COL[team] : accent,
      top: team ? (team === 'A' ? '#2941A2' : '#882F51') : C.indigo})
    pill(g, x + 7, y + 6, 28, 16, {fill: accent, border: accent})
    text(g, tag, x + 21, y + 18, {size: 10, color: C.deep, shadow: null, align: 'center'})
    const device = pl.cpu ? 'CPU' : pl.seat === 3 ? 'NUMPAD' : ''
    const header = [role, device].filter(Boolean).join(' · ') || pl.name
    text(g, header, x + w - 9, y + 18, {size: 10, color: C.white, align: 'right', maxWidth: w - 51})
    if (pl.cpu) {
      this.app.sprites.head?.(g, pl.id, x + 9, y + 28, 29)
      text(g, pl.name, x + 44, y + 48, {size: 12, color: C.white, maxWidth: w - 53})
      return
    }
    const keys = KEYCAPS[pl.seat], left = x + (w - 126) / 2
    const cap = (glyph, dx, dy, phase, color = C.marble) => keyCap(g, glyph, left + dx, y + dy, color,
      {w: 17, h: 18, size: 11, pulse: true, t: this.t + pl.seat * 0.09 - phase * 0.2})
    keys.move.forEach((key, j) => cap(key, [19, 0, 19, 38][j], j ? 45 : 25, j))
    cap(keys.a, 74, 36, 4, C.green); cap(keys.b, 109, 36, 5, C.lilac)
    text(g, 'A', left + 62, y + 48, {size: 11, color: C.green})
    text(g, 'B', left + 97, y + 48, {size: 11, color: C.lilac})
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
    // 안내 띠가 끝나는 오른쪽 여백. 팀별 상단 점수판보다 아래에 둔다.
    pill(g, 533, 39, 101, 18, {color: C.red, pulse: true, t: this.t})
    text(g, `PRACTICE · ${left}s`, 584, 52, {size: 10, color: C.white, align: 'center', maxWidth: 92})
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
      card(g, 150, 60, 340, 246, {border: C.marble, r: 21, glow: 0.4})
      wings(g, 320, 80, 39, 27)
      text(g, 'Results', 320, 86, {size: 16, color: C.white, align: 'center'})
      if (pot) text(g, `Battle pot: ${pot.pot} coins`, 320, 102, {size: 10, color: C.peri, align: 'center'})
      const best = Math.max(1, ...Object.values(mgr.rewards))
      mgr.ranking.forEach((id, i) => {
        const pl = this.players.find(p => p.id === id)
        const y = 112 + i * 44
        const win = mgr.winners.includes(id)
        card(g, 166, y, 308, 38, {r: 14, top: win ? C.peri2 : C.navy, border: win ? C.lilac : C.indigo, shadow: false})
        rankMedal(g, win ? 1 : i + 1, 189, y + 19, 33)
        const bounce = win ? Math.abs(Math.sin(this.t * 5 + i)) * 4 : 0
        app.sprites.draw(g, id, win ? 3 : 0, 226, y + 36 - bounce, 0.34)
        text(g, pl.name, 252, y + 18, {size: 11, color: C.white, maxWidth: 138})
        text(g, pl.cpu ? 'CPU' : `P${pl.seat + 1}`, 252, y + 31, {size: 9, color: SEAT[pl.seat]})
        const gain = mgr.rewards[id] ?? 0
        const paid = pot ? pot.contributions[id] ?? 0 : 0
        const net = gain - paid
        const progress = easeOut((this.stageT - 0.4 - i * 0.15) / 0.4)
        meterBar(g, 286, y + 24, 98, 7, progress * gain / best, {t: this.t, color: win ? C.gold : SEAT[pl.seat]})
        if (net !== 0 || gain) {
          const show = clamp((this.stageT - 0.4 - i * 0.15) / 0.25, 0, 1)
          g.save(); g.globalAlpha *= show
          coinIcon(g, app.assets, 400, y + 13)
          text(g, `${net > 0 ? '+' : ''}${net}`, 416, y + 24, {size: 13, color: net > 0 ? C.gold : C.red, mono: true})
          g.restore()
        }
      })
      if (this.stageT > RESULT_HOLD) {
        const label = !this.relay && this.humanSeats().length ? 'Press A to continue' : 'Back to the board…'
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
      card(g, 170, 80, 300, 206, {border: C.marble, r: 21, glow: 0.4})
      wings(g, 320, 100, 56, 28)
      text(g, r.winner ? 'Duel won!' : 'Duel drawn!', 320, 106, {size: 16, color: C.white, align: 'center'})
      this.order.forEach((id, i) => {
        const pl = this.players.find(p => p.id === id)
        const x = i === 0 ? 250 : 390
        const win = r.winner === id
        const bounce = win ? Math.abs(Math.sin(this.t * 5)) * 5 : 0
        app.sprites.draw(g, id, win ? 3 : 0, x, 210 - bounce, 0.6)
        text(g, pl.name, x, 228, {size: 10, color: C.white, align: 'center', maxWidth: 124})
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
        const label = !this.relay && this.humanSeats().length ? 'Press A to continue' : 'Back to the board…'
        text(g, label, 320, 272, {size: 9, color: C.text, align: 'center', alpha: 0.6 + 0.4 * Math.sin(this.t * 5)})
      }
    })
  }
}

// An angular crest on the seam, with a quick overshoot before it settles.
function vsCrest(g, t) {
  g.save(); g.translate(320, 166)
  const scale = easeOutBack((t - 0.18) / 0.34)
  g.scale(scale, scale)
  halo(g, 0, 0, 94, C.lilac, 0.7)
  drawRays(g, 0, 0, 105, t, {count: 14, speed: 0.55, alpha: 0.45})
  polygon(g, [[13, -58], [46, -10], [-13, 58], [-46, 10]], C.marble)
  polygon(g, [[12, -50], [41, -9], [-12, 50], [-41, 9]], gradient(g, 0, -50, 0, 50, C.peri2, C.deep, C.navy))
  g.rotate?.(-0.14)
  text(g, 'VS', 0, 14, {size: 40, weight: 1000, align: 'center', color: C.white, outline: C.deep})
  g.restore()
}

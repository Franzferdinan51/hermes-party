// Minigame scene: teams card -> MPDS How-to-Play card (minigame_intro BGM; A: Start, B: Practice; CPU-only
// auto-starts after 4 s) -> iris -> play (minigame BGM, cycling) -> FINISH -> win/lose jingle ducks the BGM ->
// podium, coin flight and standings -> board (iris), or directly to the awards stage (fade).
// Practice: iris into a throw-away instance of the game for 10 s (own rng, result ignored), iris back to the card.
// A minigame that throws (create/update/draw) is caught, logged in __HP.errors, and replaced by a random result.
import {COIN_CAP, rankStandings} from '../engine/engine.mjs'
import {randomMinigameResult} from '../engine/cpu.mjs'
import {KIND_LABEL, bgPath} from '../minigames/registry.mjs'
import {C, SEAT, FONT, POSE, text, coinIcon, starIcon, rankMedal, rect, card, pill, keyCap, gradient, halo,
  polygon, drawRays, drawSparkles, roundRectPath, sweep, wings} from '../ui/draw.mjs'
import {Anim, Banner, pop} from '../ui/widgets.mjs'
import {KEYCAPS, PC_KEYCAPS} from '../ui/input.mjs'
import {Co, wrap, easeInOut, easeOut, easeOutBack, clamp, lerp, rngFrom} from '../ui/util.mjs'
import {seatOrderedPlayers, minigameInput} from './seats.mjs'

const TEAM_COL = {A: '#3D5CF2', B: '#F26D6D'}
const TEAM_NAME = {'1v3': ['SOLO', 'TEAM'], '2v2': ['BLUE', 'RED'], duel: ['CHALLENGER', 'RIVAL']}
export const RULES_AUTO = 4
export const RULES_AUTO_ONLINE = 12
export const FINISH_HOLD = 2.4
export const RESULT_HOLD = 1.8
export const PRACTICE_SEC = 10
// 규칙 카드 미리보기: 결과가 나오면 마지막 장면을 잠시 보여 준 뒤 새 시드로 다시 돈다.
export const DEMO_HOLD = 1.2
const DEMO_SEED = 0x5eed

// 미리보기는 사람 입력을 읽지 않는다.
const NO_INPUT = {down: () => false, pressed: () => false, pointer: () => null, swipe: () => 0}
const idHash = id => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

// 앱이 이미 배속을 적용한 시계다. 비행과 도착음, 숫자 변경은 같은 시간표를 쓴다.
const PAY = 1.45, SWAP = 2.95, RETURN = 4.9
const cardX = (slot, n) => 320 + (slot - (n - 1) / 2) * 156
const CARD_Y = 280

// 동점자는 같은 메달을 달지만 서로 다른 칸에 선다. 승리 팀은 나란히 최고단을 쓴다.
function podium(ranking, winners) {
  const n = ranking.length, tied = winners.length !== 1
  const order = [...winners, ...ranking.filter(id => !winners.includes(id))]
  const slots = !tied && n === 3 ? [1, 0, 2] :
    n === 4 && winners.length === 2 ? [1, 2, 0, 3] : [0, 1, 2, 3]
  return order.map((id, i) => {
    const win = winners.includes(id), rank = win || !winners.length ? 1 : i + 1
    const x = n === 4 && !tied ? [313, 157, 456, 573][i] : 320 + (slots[i] - (n - 1) / 2) * (n === 4 ? 144 : 164)
    const w = n === 4 && !tied ? [154, 150, 122, 104][i] : n === 4 ? 138 : 158
    return {id, rank, win, x, w, y: winners.length ? [175, 187, 198, 207][rank - 1] : 187}
  })
}

// 큰 팟도 화면에는 최대 10개만 날린다. 묶음의 마지막 코인이 도착하면 정확한 잔액이다.
function coinStream(amount, from, to, start, end) {
  const n = Math.min(10, amount), flight = (end - start) * 0.41
  const gap = (end - start - flight) / Math.max(1, n - 1)
  return Array.from({length: n}, (_, i) => ({from, to, start: start + gap * i, flight,
    value: Math.floor((i + 1) * amount / n) - Math.floor(i * amount / n)}))
}

/** C5: exactly one winner takes the stake (coins or 1 Star); anything else is a tie, nothing moves. */
export function duelOutcome(winners, order, stake, coinsOf, starsOf) {
  const winner = winners.length === 1 ? winners[0] : null
  const loser = winner ? order.find(id => id !== winner) : null
  if (stake === 'star') {
    const star = winner && (!starsOf || starsOf(loser) > 0) ? 1 : 0
    return {winner, loser, amount: 0, star}
  }
  const amount = winner ? Math.min(stake, coinsOf(loser)) : 0
  return {winner, loser, amount}
}

// Shared by drawing, hover and tap handling. The gap between the buttons is inert.
const ACTIONS = {
  start: {x: 132, y: 311, w: 180, h: 36},
  practice: {x: 328, y: 311, w: 180, h: 36},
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
        if (msg.skipResults) this.skipResults = true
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
    this.demo = null        // 규칙 카드 뒤에서 CPU끼리 도는 미리보기 {inst, t, hold}
    this.demoRuns = 0
    // 자동 플레이 배속 실행에서는 미리보기 비용을 들이지 않는다.
    this.demoOff = !!(app.params.auto && app.params.speed > 1)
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
    // 같은 좌석이면 setLocalSeat가 초기화하지 않는다. 보드의 포인터를 조준에 넘기지 않는다.
    if (this.previousSeat === this.viewerSeat) this.app.input.reset?.()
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
      if (click || input.anyTake('a') || input.code('Space') || this.stageT >= RULES_AUTO_ONLINE) {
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
    if (this.viewerSeat != null ? this.app.input.code('KeyP') : this.app.input.anyTake('back', seats)) return 'practice'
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
      this.stopDemo()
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
    while (!this.practiceDone && this.stageT < PRACTICE_SEC) {
      if (this.stageT >= 0.25 && this.app.input.anyTake('back', this.humanSeats())) {
        this.app.audio.sfx('menu_back')
        break
      }
      yield 0
    }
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
    yield 1.95
    this.anim.open = false
    while (!this.anim.closed) yield 0
    this.showHowTo()
    // 팀 카드가 닫히는 동안 규칙 카드는 이미 열렸다.
    this.anim.open = true
    this.anim.v = 1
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
      this.stopDemo()
      this.stage = 'play'
      this.app.hp.stage = 'play'
      this.playStart = this.t
      this.stageT = 0
      this.start()
      this.app.audio.bgm('minigame', {index: trackIndex})
    }})
    while (!covered) yield 0
    while (!this.result) yield 0
    // 앱에서 이미 배속을 적용했다. 자체 종료 연출도 같은 2.4초 안에 포함한다.
    while (this.stageT + 1e-9 < FINISH_HOLD) yield 0
    covered = false
    this.app.wipe('iris', {onCovered: () => { covered = true }})
    while (!covered) yield 0
    this.finishFrame = null
    const humans = this.players.filter(p => !p.cpu).map(p => p.id)
    const won = humans.length === 0 || humans.some(id => this.result.winners.includes(id))
    this.app.audio.jingle(won ? 'minigame_win' : 'minigame_lose', {duck: true})
    // 보드는 결투가 끝난 뒤에만 실제로 차감한다. 정산 전 원본은 턴 순서(동률 기준)를 보존한다.
    const players = this.board.state?.players ?? this.board.order.map(id => this.board.v(id))
    this.beforeBoard = rankStandings(players)
    if (this.duel) {
      this.events = duelOutcome(this.result.winners, this.order, this.duel.stake,
        id => players.find(p => p.id === id).coins, id => players.find(p => p.id === id).stars)
      this.app.hp.duelsPlayed.push({game: this.mg.id, round: this.board.round, ...this.events})
    } else {
      this.events = this.board.dispatch({type: 'minigame-result', ranking: this.result.ranking, winners: this.result.winners})
      this.app.hp.minigamesPlayed.push(this.mg.id)
    }
    this.prepareCeremony(players)
    this.stage = 'results'
    this.app.hp.stage = 'results-card'
    this.stageT = 0
    this.anim = new Anim(0.25)
    let cue = 0
    while (this.stageT < RETURN) {
      this.ribbon.t = this.stageT
      if (this.stageT >= RESULT_HOLD && this.skipCeremony()) break
      while (cue < this.cues.length && this.stageT >= this.cues[cue].at) {
        const {name, rate} = this.cues[cue++]
        this.app.audio.sfx(name, {rate})
      }
      yield 0
    }
    this.app.audio.sfx('menu_ok')
    if (!this.duel && this.events.some(e => e.type === 'results')) {
      const rest = this.board.finalizeForResults(this.events)
      this.previousSeat = null // 장면 교체 시 leave()가 보드 좌석을 복구하지 않도록 한다.
      this.app.toResults({board: this.board, events: rest})
      return
    }
    this.app.backToBoard(this.events, {duel: !!this.duel})
  }

  // LAN은 시작과 마찬가지로 방장만 넘기며, 늦게 도착한 화면도 최소 표시 시간은 지킨다.
  skipCeremony() {
    const r = this.relay
    if (r?.skipResults) return true
    if (r && !r.net.isHost) return false
    const seats = r ? [r.net.seat] : this.board.humanSeats?.() ?? this.humanSeats()
    if (!this.app.input.takeTaps().length && !this.app.input.anyTake('a', seats)) return false
    return !r || r.net.send('mg_state', {match: r.match, skipResults: true})
  }

  prepareCeremony(players) {
    const {ranking, winners} = this.result
    const result = !this.duel && this.events.find(e => e.type === 'minigame-result')
    const pot = !this.duel && this.events.find(e => e.type === 'battle-pot')
    const {winner, loser, amount, star = 0} = this.duel ? this.events : {}
    const victors = this.duel ? (winner ? [winner] : []) : pot ? [ranking[0]] : winners
    const paid = id => this.duel ? (id === loser ? amount : 0) : pot?.contributions[id] ?? 0
    const gain = id => this.duel ? (id === winner ? amount : 0) : result?.rewards[id] ?? 0
    const starDelta = id => this.duel && star ? (id === winner ? star : id === loser ? -star : 0) : 0
    // 정산과 같은 dispatch에서 다음 라운드의 룰렛이나 최종 보너스 스타까지 처리할 수 있다.
    // 이때만 지급 내역으로 중간 잔액을 복원한다. 결투 역시 실제 dispatch 전의 미리보기다.
    const later = this.duel || this.events.some(e => e.type === 'frenzy' || e.type === 'results')
    const after = !later && this.board.state?.players
    this.afterBoard = rankStandings(after || players.map(p => ({...p,
      stars: Math.max(0, p.stars + starDelta(p.id)),
      coins: Math.min(COIN_CAP, p.coins - paid(p.id) + gain(p.id))})))
    this.podium = podium(ranking, victors)
    this.cards = this.beforeBoard.map((before, i) => {
      const j = this.afterBoard.findIndex(p => p.id === before.id), end = this.afterBoard[j]
      return {id: before.id, before, end, x: cardX(i, players.length), toX: cardX(j, players.length),
        up: end.rank < before.rank, delta: end.coins - before.coins}
    })
    const side = this.teamOf(victors[0])
    const title = pot ? `BATTLE POT ${pot.pot}c!` : !victors.length ? (this.duel ? 'DUEL DRAW!' : 'DRAW!') :
      this.kind === '2v2' ? `${side === 'A' ? 'BLUE' : 'RED'} TEAM WINS!` :
      victors.length === 1 ? `${this.board.v(victors[0]).name} WINS!` : this.kind === '1v3' ? 'TEAM WINS!' : 'JOINT WINNERS!'
    this.ribbon = new Banner(title, {y: 32, hold: RETURN + 1, color: C.gold})
    this.flights = []
    const target = id => ({id, x: this.cards.find(c => c.id === id).x + 24, y: CARD_Y + 1})
    const potPos = {x: 320, y: 245}
    for (const p of this.podium) {
      const to = target(p.id)
      if (pot) this.flights.push(...coinStream(paid(p.id), to, potPos, PAY + 0.13, PAY + 0.53))
      if (gain(p.id)) {
        const from = this.duel ? target(loser) : pot ? potPos : {x: 320 + (p.x - 320) * 0.82, y: 239}
        this.flights.push(...coinStream(gain(p.id), from, to, PAY + (pot ? 0.54 : 0.13), SWAP - 0.04))
      }
    }
    // 여러 팀원이 동시에 받더라도 소리는 박자당 한 번만 낸다. 그리기를 건너뛰어도 동일하다.
    this.cues = []
    const hits = this.flights.map(f => f.start + f.flight).sort((a, b) => a - b)
    for (const at of hits) {
      if (at - (this.cues.at(-1)?.at ?? 0) >= 0.1 && hits.at(-1) - at > 0.1) {
        this.cues.push({at, name: 'coin_one', rate: 1 + this.cues.length * 0.055})
      }
    }
    if (hits.length) this.cues.push({at: hits.at(-1), name: 'coin_gain', rate: 1})
    if (this.cards.some(c => c.up)) this.cues.push({at: SWAP + 0.45, name: 'bonus', rate: 1})
  }

  /** Called by the app once the next scene is in place (screen covered): free the minigame instance now. */
  leave() {
    if (this.app.input.localSeat === this.previousSeat) this.app.input.reset?.()
    this.app.input.setLocalSeat?.(this.previousSeat ?? null)
    this.relay?.close()
    this.app.canvas?.removeEventListener?.('pointermove', this.hoverButton)
    this.app.canvas?.removeEventListener?.('pointerleave', this.clearHover)
    try { this.inst?.dispose?.() } catch {}
    this.inst = this.finishFrame = null
    this.stopDemo()
  }

  beginFinish(internal = false) {
    if (this.stage !== 'play') return
    this.stage = this.app.hp.stage = 'finishHold'
    this.stageT = 0
    this.app.audio.sfx('finish')
    if (!internal || !this.app.canvas?.cloneNode) return
    // arena(lib-a)는 카드로 바뀐 뒤 휘슬이 울려 직전 필드를 보존한다. 팀전·결투·
    // 레이저(lib-b)는 득점 시점에 울리므로 짧은 플래시 뒤의 슬로모션 프레임을 쓴다.
    if (this.mg.kind === '4way' || this.mg.id === 'hades-roulette') {
      this.finishFrame = this.app.canvas.cloneNode(false)
      this.finishFrame.getContext('2d').drawImage(this.app.canvas, 0, 0)
    } else this.freezeIn = 0.1
  }

  /** C1: ctx.bg = the loaded HD-2D background of this game, or null (draw-only, never changes results). */
  makeCtx(rng) {
    const app = this.app
    return {
      width: 640, height: 360, viewerSeat: this.viewerSeat, // 그리기 전용
      players: this.relay ? this.players : this.players.map(p => ({...p})),
      input: this.relay?.input ?? minigameInput(app.input, this.players),
      sfx: (name, options) => {
        if (name === 'finish' && this.stage !== 'practice') this.beginFinish(true)
        else app.audio.sfx(name, options)
      },
      drawHead: (g, id, x, y, size) => app.sprites.head?.(g, id, x, y, size),
      rng,
      speed: app.params.speed,
      bg: app.assets?.img(bgPath(this.mg.id)) ?? null,     // headless shells have no asset store: null (C1)
    }
  }

  /**
   * 규칙 카드 미리보기용 ctx. 모든 좌석이 CPU이고 자기 rng만 쓴다. 소리, 종료 처리, 사람 입력은 연결하지 않으며
   * 공유 화면(viewerSeat=null)으로 그린다. 실제 경기의 this.rng, 결과, 보상은 건드리지 않는다.
   */
  makeDemoCtx() {
    const app = this.app
    const seed = (DEMO_SEED + idHash(this.mg.id) + this.demoRuns * 7919) >>> 0
    return {
      width: 640, height: 360, viewerSeat: null,
      players: this.players.map(p => ({...p, cpu: true})),
      input: NO_INPUT,
      sfx: () => {},
      drawHead: (g, id, x, y, size) => app.sprites.head?.(g, id, x, y, size),
      rng: rngFrom(seed),
      speed: app.params.speed,
      bg: app.assets?.img(bgPath(this.mg.id)) ?? null,
    }
  }

  /**
   * 규칙 카드에서만 그린다. 팀 카드(약 2초) 동안 미리 돌려 두면 카드가 열릴 때 카운트다운이 거의 끝나
   * 실제 플레이 장면부터 보인다(갱신은 프레임당 한 번, 실제 dt).
   */
  get demoWanted() {
    return !this.demoOff && (this.stage === 'rules' || this.stage === 'teams')
  }

  demoFail(where, err) {
    this.app.logError(`minigame ${this.mg.id} demo ${where}: ${err?.stack ?? err}`)
    this.demoOff = true
    this.stopDemo()
  }

  stopDemo() {
    const inst = this.demo?.inst
    this.demo = null
    try { inst?.dispose?.() } catch {}
  }

  updateDemo(dt) {
    if (!this.demoWanted) return this.stopDemo()
    try {
      // 결과가 나왔거나 제한 시간을 넘기면 마지막 장면을 잠시 두고 새 시드로 다시 시작한다.
      if (this.demo && this.demo.hold >= DEMO_HOLD) {
        this.stopDemo()
        this.demoRuns += 1
      }
      if (!this.demo) {
        this.demo = {inst: null, t: 0, hold: -1}
        this.demo.inst = this.mg.create(this.makeDemoCtx())
        return
      }
      const demo = this.demo
      demo.t += dt
      if (demo.hold >= 0) demo.hold += dt
      else if (demo.inst.update(dt) || demo.t > this.mg.durationSec + 3) demo.hold = 0
    } catch (err) { this.demoFail('update', err) }
  }

  /** 미리보기 칸(x, y, w, h)에 데모 장면을 축소해 그린다. 처음 0.35초는 정지 그림 위로 서서히 나타난다. */
  drawDemo(g, x, y, w, h) {
    const {inst, t} = this.demo
    if (!inst.draw) return
    g.save()
    g.globalAlpha *= clamp(t / 0.35, 0, 1)
    g.translate(x, y); g.scale(w / 640, h / 360)
    g.imageSmoothingEnabled = true
    try { inst.draw(g) } catch (err) { this.demoFail('draw', err) }
    finally { g.restore() }
  }

  start() {
    try {
      this.playCtx = this.makeCtx(this.rng)
      this.inst = this.mg.create(this.playCtx)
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
    if (this.demo || this.demoWanted) this.updateDemo(dt)
    if (this.stage === 'practice' && this.practiceInst && !this.practiceDone) {
      try {
        if (this.practiceInst.update(dt)) this.practiceDone = true     // practice result is ignored
      } catch (err) {
        this.app.logError(`minigame ${this.mg.id} practice update: ${err?.stack ?? err}`)
        this.practiceDone = true
      }
    }
    if (this.stage !== 'play' && this.stage !== 'finishHold') return
    const relay = this.relay
    if (!this.result && relay) {
      relay.update(dt, this.app, () => this.simulate(TICK, relay.tick * TICK))
      // 방장 이탈 직전의 마지막 프레임을 받은 새 방장도 확정 메시지를 보낼 수 있다.
      if (this.proposed) relay.publish(this.proposed)
      if (relay.finish) this.result = this.validate(relay.finish)
    } else if (!this.result) this.simulate(dt, this.t - this.playStart)
    if (this.result) this.beginFinish()
  }

  simulate(dt, elapsed) {
    if (!this.inst || this.proposed) return
    try {
      const r = this.inst.update(dt)
      // LAN이 한 프레임에 여러 틱을 따라잡아도 자체 카드로 넘어가기 전에 캡처한다.
      if (this.freezeIn != null && (this.freezeIn -= dt) <= 0) {
        this.freezeIn = null
        const field = this.app.canvas.cloneNode(false), g = field.getContext('2d')
        g.imageSmoothingEnabled = false
        const savedSeat = this.playCtx?.viewerSeat
        if (this.playCtx) this.playCtx.viewerSeat = null
        try { this.inst.draw(g) } finally { if (this.playCtx) this.playCtx.viewerSeat = savedSeat }
        this.finishFrame = field
      }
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
    if (this.stage === 'teams') {
      if (this.anim.open) return this.drawTeams(g)
      const k = easeInOut(1 - this.anim.v)
      this.drawTeams(g, 1 - k)
      g.save(); g.globalAlpha *= k
      this.drawHowTo(g, false, k)
      g.restore()
      return
    }
    if (this.stage === 'rules') return this.drawHowTo(g)
    if (this.stage === 'practice') return this.drawPractice(g)
    if (this.stage === 'results') {
      const bg = this.app.assets?.img(bgPath(this.mg.id))
      g.save()
      if (bg) g.drawImage(bg, 0, 0, 640, 360)
      else rect(g, 0, 0, 640, 360, C.deep)
      drawRays(g, 320, 160, 350, this.t, {alpha: 0.28})
      drawSparkles(g, this.t, {}, {count: 52, speed: 26})
      g.restore()
      return this.drawResults(g)
    }
    if (this.finishFrame) g.drawImage(this.finishFrame, 0, 0)
    else if (this.inst) {
      g.save()
      try { this.inst.draw(g) }
      catch (err) { this.fail('draw', err) }
      finally { g.restore() }
    } else this.drawHowTo(g, true)
    if (this.stage === 'finishHold') this.drawFinish(g)
  }

  drawFinish(g) {
    // 중앙의 마지막 승부는 비워 두고 타이머 자리로 착지한다.
    const scale = 1.18 - 0.18 * easeOutBack(this.stageT / 0.3)
    g.save(); g.translate(320, 27); g.scale(scale, scale)
    wings(g, 0, 0, 83, 48, C.gold)
    pill(g, -90, -22, 180, 44, {top: C.peri2, bottom: C.navy, border: C.gold, lineWidth: 2.5})
    text(g, 'FINISH!', 0, 11, {size: 31, weight: 900, color: C.white, align: 'center', outline: C.deep})
    g.restore()
  }

  drawTeams(g, k = this.anim.k) {
    const t = this.t, teams = this.cardTeams
    const bg = this.app.assets?.img(bgPath(this.mg.id))
    if (bg) g.drawImage(bg, 0, 0, 640, 360)
    else rect(g, 0, 0, 640, 360, C.deep)
    rect(g, 0, 0, 640, 360, '#0D0D248C')
    g.save(); g.globalAlpha *= k
    const scale = 0.94 + 0.06 * k
    g.translate(320, 180); g.scale(scale, scale); g.translate(-320, -180)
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
    const stakeText = this.duel ? (this.duel.stake === 'star' ? '1 Star!' : `${this.duel.stake} coins`) : ''
    const title = this.duel ? `${this.mg.title}  ·  ${stakeText}` : this.mg.title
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

  drawHowTo(g, plain = false, k = this.anim.k) {
    const intro = this.app.assets?.img('assets/bg/minigame-intro.png')
    if (intro) g.drawImage(intro, 0, 0)
    else rect(g, 0, 0, 640, 360, C.bg)
    rect(g, 0, 0, 640, 360, '#0D0D24BE')
    if (plain) return
    const t = this.t
    drawRays(g, 320, -70, 550, t, {color: C.lilac, alpha: 0.22})
    drawSparkles(g, t)
    pop(g, k, 320, 180, () => {
      wings(g, 320, 18, 86, 46)
      text(g, 'HOW TO PLAY', 320, 26, {size: 20, weight: 900, color: C.marble, outline: C.deep, align: 'center'})
      this.drawPreview(g)
      this.drawRules(g)
      if (this.viewerSeat !== null) this.drawPCControls(g)
      else this.players.forEach((pl, i) => this.drawControls(g, pl, i))
      const autoSec = this.relay ? RULES_AUTO_ONLINE : RULES_AUTO
      const left = Math.max(0, Math.ceil(autoSec - this.stageT))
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
    const keys = this.viewerSeat == null ? {a: 'A', b: 'B'} : {...PC_KEYCAPS, b: 'P'}
    keyCap(g, start ? keys.a : keys.b, x + 16, top + 4, color, {w: 26, h: 25, size: 16, pressed, pulse: true, t: this.t})
    text(g, start ? 'START' : 'PRACTICE', x + 104, top + 23, {size: 18, weight: 900, align: 'center',
      color: lit ? C.deep : C.white, shadow: null, maxWidth: w - 70})
  }

  drawPreview(g) {
    const t = this.t, x = 15, y = 43, w = 320, h = 180, cx = x + w / 2
    card(g, x - 5, y - 5, w + 10, h + 10, {r: 6, border: C.marble, glow: 0.38, lineWidth: 2, top: C.peri2})
    g.save()
    roundRectPath(g, x, y, w, h, 4); g.clip?.()
    const bg = this.app.assets?.img(bgPath(this.mg.id))
    if (bg) {
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
      const zoom = 1 + 0.025 * (1 - Math.cos(t * 0.7))
      const sw = bg.width / zoom, sh = bg.height / zoom
      g.drawImage(bg, (bg.width - sw) / 2, (bg.height - sh) / 2, sw, sh, x, y, w, h)
    } else drawRays(g, cx, y + 80, 190, t)
    // 규칙을 읽는 동안 CPU 네 명이 실제로 하는 경기를 이 칸에 반 크기로 보여 준다.
    if (this.demo?.inst) this.drawDemo(g, x, y, w, h)
    else drawSparkles(g, t, {x, y, w, h}, {count: 24})
    sweep(g, x, y, w, h, t, 5)
    rect(g, x, y + h - 72, w, 72, gradient(g, x, y + h - 72, x, y + h, 'transparent', C.deep))
    g.restore()
    if (this.demo?.inst) {
      pill(g, x + w - 64, y + 7, 57, 20, {top: C.indigo, border: C.red})
      rect(g, x + w - 56, y + 14, 6, 6, Math.sin(t * 5) > -0.3 ? C.red : C.indigo)
      text(g, 'DEMO', x + w - 29, y + 21, {size: 11, color: C.white, align: 'center', shadow: null})
    }
    const stakeText = this.duel ? (this.duel.stake === 'star' ? '1 Star!' : `${this.duel.stake} coins`) : ''
    const badge = this.duel ? `Duel  ·  ${stakeText}` : KIND_LABEL[this.kind] ?? this.kind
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
    card(g, 345, 38, 281, 190, {r: 6, border: C.lilac, top: C.indigo, lineWidth: 2})
    // 조작 설명부터 공간을 확보하고, 가장 긴 팀전 규칙도 한 줄씩 모두 그린다.
    g.font = `bold 12px ${FONT}`
    const instructions = this.viewerSeat == null ? this.mg.controls :
      this.mg.controls.replace(/\bA\b/g, PC_KEYCAPS.a).replace(/\bB\b/g, PC_KEYCAPS.b)
    const controls = wrap(g, instructions, w)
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
    card(g, 18, 237, 604, 56, {r: 5, border: accent, top: C.indigo})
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
    rect(g, 196, 243, 1, 43, C.peri2)
    const column = (x, title, keys, color, w) => {
      text(g, title, x, 254, {size: 12, color, align: 'center', maxWidth: w})
      keyCap(g, keys, x - w / 2, 260, color, {w, h: 26, size: 15})
    }
    const aim = this.mg.id === 'grounding-check' || (this.mg.id === 'branch-prediction' && team === 'A')
    const move = this.mg.id === 'rate-limit-dash' ? 'Move · Mouse slide' : aim ? 'Move · Mouse aim' : 'Move'
    column(282, move, 'Arrows', C.marble, 146)
    column(440, 'Action · Click', PC_KEYCAPS.a, C.green, 136)
    column(565, 'Back', PC_KEYCAPS.b, C.lilac, 86)
  }

  drawControls(g, pl, i) {
    const n = this.players.length, w = n <= 2 ? 202 : 146, y = 233
    const x = 320 + (i - (n - 1) / 2) * (w + 8) - w / 2
    const team = this.teamOf(pl.id), accent = SEAT[pl.seat]
    const role = team ? TEAM_NAME[this.kind]?.[team === 'A' ? 0 : 1] : ''
    const tag = `P${pl.seat + 1}`
    card(g, x, y, w, 66, {r: 5, border: team ? TEAM_COL[team] : accent,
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
    const w = this.viewerSeat != null ? 132 : 101, x = 634 - w
    pill(g, x, 36, w, 16, {color: C.red, pulse: true, t: this.t})
    const label = this.viewerSeat != null ? `PRACTICE · ${left}s · X Back` : `PRACTICE · ${left}s`
    text(g, label, x + w / 2, 48, {size: 10, color: C.white, align: 'center', maxWidth: w - 8})
  }

  drawResults(g) {
    if (this.duel) return this.drawDuelResult(g)
    this.drawCeremony(g)
  }

  drawDuelResult(g) {
    this.drawCeremony(g)
    const {winner, amount} = this.events
    const label = winner ? `DUEL  ·  ${amount}c` : 'NO TRANSFER'
    const k = this.anim.k * easeOut((PAY - this.stageT) / 0.22)
    pop(g, k, 320, 318, () => {
      pill(g, 262, 306, 116, 23, {border: C.gold})
      text(g, label, 320, 322, {align: 'center', size: 12, color: C.gold})
    })
  }

  drawCeremony(g) {
    const t = this.stageT
    g.save(); g.globalAlpha *= this.anim.k
    rect(g, 0, 0, 640, 360, gradient(g, 0, 0, 0, 360, '#10104388', '#18184736', '#090722E8'))
    // 1등을 비추는 조명과 단상은 지급할 때 위로 물러나 아래 카드에 자리를 내준다.
    const lift = easeOut((t - PAY + 0.16) / 0.34)
    const shrink = 1 - 0.18 * lift - 0.08 * easeOut((t - SWAP + 0.16) / 0.32)
    g.save(); g.translate(320, 74 + 39 * (1 - lift)); g.scale(shrink, shrink); g.translate(-320, -74)
    for (const p of this.podium) if (p.win) {
      const x = p.x + 35 * Math.sin(t * 2)
      polygon(g, [[x - 30,-100],[x + 30,-100],[p.x + p.w * 0.55,p.y],[p.x - p.w * 0.55,p.y]],
        gradient(g, x, -90, p.x, p.y, '#FFFFF000', '#FFE06E88', '#FFFBCAAD'))
      halo(g, p.x, p.y - 41, 126, C.gold, 0.85)
      drawRays(g, p.x, p.y - 41, 150, t, {color: '#FFF68C', alpha: 0.9, speed: 0.67})
    }
    for (const p of this.podium) this.drawTier(g, p)
    g.restore()
    confetti(g, t)
    this.ribbon.draw(g)
    if (t >= PAY) this.drawStandings(g)
    g.restore()
  }

  drawTier(g, {id, x, y, w, rank, win}) {
    const t = this.stageT, {sprites} = this.app, pl = this.board.v(id), color = SEAT[pl.seat]
    const top = y + 165 * (1 - easeOutBack((t - 0.045 * (rank - 1)) / 0.48))
    const metal = win ? C.gold : C.lilac
    const left = x - w / 2, right = x + w / 2
    g.save(); g.translate(0, top - y)
    const face = gradient(g, left, 0, right, 0, '#9897BE', C.marble, C.white, C.stone, '#888AB7')
    card(g, left + 5, y, w - 10, 251 - y, {r: 4, fill: face, border: C.indigo, lineWidth: 2})
    for (const u of [left + 11, right - 15]) rect(g, u, y + 6, 4, 241 - y, '#7771AA66')
    card(g, left, 246, w, 8, {r: 3, top: C.marble, bottom: C.peri2, border: C.navy})
    polygon(g, [[left,y],[left + 12,y - 9],[right - 12,y - 9],[right,y]], C.marble)
    g.strokeStyle = C.navy; g.lineWidth = 1.5; g.stroke()
    card(g, left, y - 1, w, 8, {r: 2, top: C.white, bottom: metal, border: C.navy})
    const cy = y + 24
    pill(g, left + 6, cy - 12, w - 12, 24, {border: color, top: C.indigo, lineWidth: 2})
    rankMedal(g, rank, left + 24, cy, 27)
    text(g, pl.name, left + 41, cy + 4, {color: C.white, size: 12, maxWidth: w - 54})
    const delta = this.cards.find(c => c.id === id).delta
    if (delta && y < 198) {
      coinIcon(g, this.app.assets, x - 23, cy + 16, 1.2)
      text(g, `${delta > 0 ? '+' : ''}${delta}`, x - 5, cy + 29, {size: 15, color: C.deep, weight: 900, shadow: null})
    }
    const jump = win ? Math.abs(Math.sin((t - 0.37) * 6)) : 0
    const frame = win ? POSE.CHEER : POSE.SULK
    const scale = win ? 0.67 : 0.52
    const feet = y - 3 - jump * 12
    halo(g, x, y - 3, 30 - jump * 8, C.navy, 0.9, 5)
    sprites.draw(g, id, frame, x, feet, scale, {outline: color, outlineW: 2})
    if (win && t > 0.33) {
      const drop = easeOutBack((t - 0.33) / 0.4)
      const hair = feet - sprites.height(id, scale, frame)
      g.save(); g.translate(x, hair - 2 - 108 * (1 - drop)); g.globalAlpha *= easeOut((t - 0.33) / 0.32)
      crown(g); g.restore()
    }
    g.restore()
  }

  drawStandings(g) {
    const t = this.stageT, swap = (t - SWAP) / 0.74
    const show = easeOut((t - PAY) / 0.16)
    g.save(); g.globalAlpha *= show; g.translate(0, (1 - show) * 88)
    text(g, 'BOARD STANDINGS', 17, 351, {size: 12, weight: 900, color: C.white, outline: C.deep})
    // 상위로 가는 카드는 윗길로, 밀려나는 카드는 아랫길로 지나가며 화면 가장자리에서 살짝 튕긴다.
    const slide = lerp(easeOut(swap), easeOutBack(swap), 0.32)
    const arc = easeOut(slide * 3) * easeOut((1 - slide) * 3)
    for (const c of this.cards) {
      const x = lerp(c.x, c.toX, slide)
      const y = CARD_Y + (c.x > c.toX ? -56 : c.x < c.toX ? 5 : 0) * arc
      this.drawStanding(g, c, x, y)
    }
    if (this.kind === 'battle' && t < SWAP) {
      pill(g, 289, 234, 62, 22, {top: C.indigo, border: C.gold})
      text(g, 'POT', 320, 250, {size: 13, color: C.gold, align: 'center'})
    }
    for (const {from, to, start, flight} of this.flights) {
      const k = (t - start) / flight
      if (k < 0 || k >= 1) continue
      const a = Math.sin(k * Math.PI)
      const x = lerp(from.x, to.x, k) + (this.duel ? 0 : a * 29)
      const y = lerp(from.y, to.y, k) - a * (this.duel ? 42 : this.kind === 'battle' ? 21 : 17)
      halo(g, x, y, 18, C.gold, 0.98)
      g.save(); g.translate(x, y); g.scale(0.55 + 0.45 * Math.abs(Math.cos(8 * k)), 1)
      coinIcon(g, this.app.assets, -9, -9, 1.5); g.restore()
    }
    if (t >= SWAP + 0.15 && (!this.relay || this.relay.net.isHost) && this.board.humanSeats?.().length) {
      text(g, this.viewerSeat == null ? 'A / Click to continue' : 'C / Click to continue', 623, 351, {size: 11, align: 'right', color: C.marble, outline: C.deep})
    }
    g.restore()
  }

  drawStanding(g, c, x, y) {
    const {app, stageT: t} = this, pl = this.board.v(c.id), accent = SEAT[pl.seat]
    const badge = c.up && t >= SWAP + 0.45
    let coins = c.before.coins, pulse = 0
    for (const {start, flight, from, to, value} of this.flights) {
      const age = t - start - flight
      if (age < 0 || (from.id !== c.id && to.id !== c.id)) continue
      coins += to.id === c.id ? value : -value
      pulse = Math.max(pulse, 1 - age / 0.15)
    }
    card(g, x - 72, y, 144, 50, {r: 5, border: badge ? C.gold : accent, lineWidth: 2, top: C.indigo, reward: badge})
    app.sprites.head?.(g, c.id, x - 67, y + 5, 29)
    text(g, `P${pl.seat + 1}`, x - 53, y + 45, {color: accent, size: 11, align: 'center'})
    text(g, pl.name, x - 32, y + 17, {size: 12, color: C.white, maxWidth: 68})
    rankMedal(g, (t >= SWAP + 0.22 ? c.end : c.before).rank, x + 51, y + 13, 29)
    starIcon(g, app.assets, x - 33, y + 26)
    text(g, String(c.end.stars), x - 14, y + 40, {size: 14, color: C.white})
    coinIcon(g, app.assets, x + 17 - pulse, y + 28 - pulse, 1.16 + 0.18 * pulse)
    text(g, String(t >= SWAP ? c.end.coins : Math.min(coins, COIN_CAP)), x + 34, y + 40 - pulse * 2,
      {size: 15 + pulse * 2, weight: 900, color: pulse || c.delta > 0 ? C.gold : C.white, maxWidth: 33})
    if (badge) {
      const k = easeOutBack((t - SWAP - 0.45) / 0.22)
      g.save(); g.translate(x, y - 12); g.scale(k, k)
      pill(g, -51, -11, 102, 21, {border: C.navy, lineWidth: 2, top: '#FFF9BE', bottom: C.gold})
      text(g, c.end.rank === 1 ? 'NEW 1ST!' : 'RANK UP! ↑', 0, 4, {size: 13, weight: 900, color: C.deep, shadow: null, align: 'center'})
      drawSparkles(g, t, {x: -65, y: -23, w: 130, h: 34}, {count: 16, size: 2, color: C.marble})
      g.restore()
    }
  }
}

function crown(g) {
  polygon(g, [[-15,-17],[-7,-11],[0,-22],[7,-11],[15,-17],[12,-1],[-12,-1]],
    gradient(g, 0, -21, 0, 0, '#FFFACD', C.gold, '#D87316'))
  g.lineWidth = 2; g.strokeStyle = C.navy; g.stroke()
  polygon(g, [[0,-14],[4,-9],[0,-5],[-4,-9]], '#E53254')
  rect(g, -11, -4, 22, 2, C.white)
}

// 양쪽에서 쏘아 올리는 색종이. 시계와 인덱스만 쓰므로 다시 그려도 위치가 같다.
function confetti(g, t) {
  if (t > 2.5) return
  g.save(); g.globalAlpha *= clamp((2.5 - t) / 0.9, 0, 1)
  const colors = [C.white, C.gold, C.green, C.lilac, SEAT[3]]
  for (let i = 0; i < 96; i++) {
    const u = t - 0.16 - (i % 17) * 0.027
    if (u < 0) continue
    const x = (i % 2 ? 1 : -1) * (298 - (82 + i * 173 % 290) * u) + 320
    const y = 262 - (336 + i * 139 % 332) * u + 308 * u * u
    rect(g, x, y, 1 + 5 * Math.abs(Math.cos(i + t * 7)), 4, colors[i % colors.length])
  }
  g.restore()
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

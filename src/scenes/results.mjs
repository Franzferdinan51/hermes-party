// 최종 정산은 엔진이 끝냈다. 시상식은 보드 표시값만 별이 도착하는 순간에 갱신한다.
import {rankStandings} from '../engine/engine.mjs'
import {Transition} from '../ui/transition.mjs'
import {C, SEAT, POSE, MC_POSE, drawHost, text, starIcon, coinIcon, rankMedal, card, pill, button, drawRays, drawSparkles,
  gradient, halo, polygon, wings, rect, ordinal} from '../ui/draw.mjs'
import {Anim, pop} from '../ui/widgets.mjs'
import {Co, clamp, lerp, easeInOut, easeOut, easeOutBack, easeOutBounce} from '../ui/util.mjs'
import {isIuiuAvailable, submitMatchScore} from '../net/iuiu.mjs'

const INTRO = 3.0, CATEGORY = 1.05, REVEAL = 2.15, FLIGHT = 2.37, LAND = 3.10, SWAP = 3.55, AWARD_TIME = 5.55
const STAMP = 0.72, FALL = 0.82, MOVE = 0.68
const BOX_Y = 201, AWARD_Y = 232
const spacing = [0, 0, 196, 178, 150], sizes = [0, 1.26, 1.26, 1.12, 1]
const CATEGORIES = {
  minigame: 'Most minigame coins won', coin: 'Most coins held at once', happening: 'Most ? Spaces landed on',
  running: 'Most steps walked', item: 'Most items used', unlucky: 'Most Red Spaces endured',
}
const slotX = (i, n) => 320 + (i - (n - 1) / 2) * 150
const PODIUM = [{x: 320, y: 214}, {x: 210, y: 233}, {x: 430, y: 242}, {x: 548, y: 257}]
// 재경기와 타이틀은 기존 클릭 범위를 유지한다.
const MENU = [{label: 'Match Stats', x: 60}, {label: 'Play again', x: 196}, {label: 'Title', x: 332}]
const MENU_Y = 318, MENU_W = 112, MENU_H = 29
const METRICS = [
  ['Stars', 'stars'], ['Coins', 'coins'], ['Bonus Stars', 'bonus'],
  ['Minigame wins', 'minigamesWon'], ['Minigame coins', 'minigameCoins', 'minigame'], ['Peak coins', 'maxCoins', 'coin'],
  ['Steps walked', 'steps', 'running'], ['Items used', 'itemsUsed', 'item'],
  ['? Spaces', 'happenings', 'happening'], ['Red Spaces', 'redSpaces', 'unlucky'],
]
const center = {align: 'center', weight: 900, color: C.white}

// 알파와 확대를 같은 기준점에 묶는다. 통계표는 전환 중에도 방향을 바꿀 수 있다.
function layer(g, alpha, scale, draw) {
  g.save(); g.globalAlpha *= alpha
  g.translate(320, 180); g.scale(scale, scale); g.translate(-320, -180)
  draw()
  g.restore()
}

function beam(g, x, y, top, gold) {
  const paint = gold ? gradient(g, x, 0, x, y, '#FFB82738', '#FFE5848A', '#FFFAABDB')
    : gradient(g, x, 0, x, y, '#A8C7FF24', '#B9D5FF44', '#EBF4FFA8')
  polygon(g, [[top - 18, 0], [top + 18, 0], [x + 50, y], [x - 50, y]], paint)
  halo(g, x, y, 64, gold ? C.gold : C.white, 1, 11)
}

function score(g, assets, row, x, y, pulse = 0) {
  const r = 11 + pulse * 4
  starIcon(g, assets, x - 40 - r, y - r, r / 8)
  text(g, String(row.stars), x - 17, y + 6, {...center, size: 17 + 5 * pulse, color: '#FFE278', maxWidth: 24})
  coinIcon(g, assets, x + 7, y - 8, 1.4)
  text(g, String(row.coins), x + 28, y + 6, {size: 16, color: C.white, maxWidth: 29})
}

export class ResultsScene {
  name = 'results'

  constructor(app, {board, events}) {
    this.app = app
    this.board = board
    this.events = events
    this.result = events.find(e => e.type === 'results')
    this.awards = events.filter(e => e.type === 'bonus-star')
    this.t = 0
    this.stage = 'pre'
    this.award = null
    this.rows = []
    this.cursor = null
    this.statsAnim = new Anim(0.32)
    this.statsAnim.open = false
    this.done = false
    this.choice = 0
  }

  enter() {
    this.app.hp.scene = 'results-intro'
    this.app.hp.stage = this.stage
    this.app.audio.bgm('intro_order', {fade: 0.7})
    this.app.audio.prefetch?.('results')
    // 동률은 턴 순서를 유지한다. 엔진의 최종 스냅샷에서 아직 안 날아온 별만 뺀다.
    const final = this.result.standings
    this.players = (this.board.order ?? final.map(r => r.id)).map(id => {
      const {stars, coins} = final.find(r => r.id === id)
      return {id, coins, stars: stars - this.awards.filter(e => e.players.includes(id)).length}
    })
    this.showStandings(rankStandings(this.players))
    this.co = new Co(this.flow())
  }

  showStandings(rows) {
    this.rows = this.app.hp.standings = rows.map(r => ({...r, name: this.board.nameOf(r.id)}))
  }

  submitGlobalScore() {
    if (this.scoreSubmitted || !isIuiuAvailable() || this.app.params?.auto) return
    this.scoreSubmitted = true
    const netSeat = this.app.net?.inRoom ? this.app.net.seat : null
    const humanIds = new Set(this.board.players.filter(p => !p.cpu).map(p => p.id))
    let row = null
    if (netSeat !== null && netSeat !== undefined) {
      const p = this.board.players.find(pl => pl.seat === netSeat)
      if (p) row = this.rows.find(r => r.id === p.id) ?? null
    }
    if (!row) row = this.rows.find(r => humanIds.has(r.id)) ?? this.rows[0]
    if (!row) return
    const stats = this.result?.stats?.[row.id] ?? {}
    submitMatchScore({
      stars: row.stars,
      coins: row.coins,
      rank: row.rank,
      minigamesWon: stats.minigamesWon ?? 0,
      turns: this.board.rounds,
      mode: this.app.net?.mode ?? 'local',
      character: row.id,
    }).then(res => {
      if (res?.accepted) this.globalScore = res
    }).catch(() => {})
  }

  // Co는 큰 dt가 여러 대기 구간을 넘으면 남은 시간을 음수로 넘긴다.
  // 기준점을 실제 큐의 시각에 두어 효과음, 애니메이션, 점수 반영이 늘 함께 움직인다.
  get cueTime() { return this.t + this.co.wait }
  get awardT() { return this.award ? this.t - this.awardStart : 0 }

  *flow() {
    const {app, result, awards} = this
    yield INTRO
    for (const [i, award] of awards.entries()) {
      this.stage = app.hp.stage = 'bonus'
      this.award = award
      this.awardIndex = i
      this.awardStart = this.cueTime
      this.before = this.rows
      this.cursor = null
      // 1.474초짜리 연속 룰렛 음원을 종목과 인물 두 구간에 걸쳐 한 번만 튼다.
      app.audio.sfx('roulette', {gain: 0.65, rate: 1.474 / REVEAL})
      yield CATEGORY
      const target = this.before.findIndex(r => award.players.includes(r.id))
      yield* this.spin(this.before, target, REVEAL - CATEGORY, 10)
      app.audio.sfx('bonus')
      app.audio.jingle('star_get')
      yield LAND - REVEAL
      for (const player of this.players) {
        if (!award.players.includes(player.id)) continue
        player.stars += 1
        this.board.v(player.id).stars = player.stars
      }
      this.showStandings(rankStandings(this.players))
      yield AWARD_TIME - LAND
    }
    this.award = null
    this.showStandings(result.standings)
    yield* this.eliminate()
    yield* this.flashToPodium()
    app.hp.winners = result.winners
    app.hp.scene = 'results'
    this.stage = app.hp.stage = 'podium'
    this.crownStart = this.t
    app.audio.bgm('results')
    app.audio.jingle('game_end')
    this.submitGlobalScore()
    yield 2.4
    this.stage = app.hp.stage = 'menu'
    this.menuAnim = new Anim()
    yield () => this.menuAnim.v === 1
    this.done = true
  }

  // 목표에서 거꾸로 칸 수를 세면 난수 없이 반드시 정답에 멈춘다. 둘일 때는 자연스럽게 좌우 왕복.
  *spin(rows, target, seconds, steps) {
    const slow = [0.23, 0.16, 0.105]
    const fast = (1 - slow[0] - slow[1] - slow[2]) / (steps - 3)
    for (let left = steps; left > 0; left--) {
      this.cursor = rows[(target + rows.length - left % rows.length) % rows.length].id
      yield seconds * (slow[left - 1] ?? fast)
    }
    this.cursor = rows[target].id
  }

  *eliminate() {
    const {app, rows} = this
    this.stage = app.hp.stage = 'elimination'
    this.eliminationStart = this.moveStart = this.cueTime
    // 순위 순으로 두면 결과가 미리 드러나므로 좌석순으로 배치한다. 공동 1위는 모두 남긴다.
    this.boxes = [...rows].sort((a, b) => this.board.v(a.id).seat - this.board.v(b.id).seat)
    this.previous = this.boxes
    this.cursor = null
    yield 0.78
    for (const row of [...rows].reverse()) {
      if (row.rank === 1) break
      const duel = this.boxes.length === 2
      const duration = duel ? 2.08 : 1.52
      app.audio.sfx('roulette', {rate: 1.474 / duration})
      yield* this.spin(this.boxes, this.boxes.indexOf(row), duration, duel ? 21 : 13)
      this.strikeTime = this.cueTime
      app.audio.sfx('hit')
      yield STAMP
      app.audio.sfx('coin_lose')
      yield FALL
      this.previous = this.boxes
      this.boxes = this.boxes.filter(box => box !== row)
      this.moveStart = this.cueTime
      this.strikeTime = this.cursor = null
      if (this.boxes.some(box => box.rank > 1)) yield MOVE + 0.12
    }
    this.surgeStart = this.cueTime
    app.audio.sfx('bonus')
    yield 1.1
  }

  *flashToPodium() {
    // 커스텀 셸이 flash를 거절하면 같은 전환을 직접 돌린다. 콜백을 누락해도 멈추지 않는다.
    let covered = false, wipe
    const onCovered = () => { covered = true }
    try { wipe = this.app.wipe?.('flash', {onCovered}) }
    catch { wipe = false }
    if (!covered && (!this.app.wipe || wipe === false)) {
      wipe = this.localFlash = new Transition('flash', {onCovered})
    }
    const deadline = this.t + (wipe?.dur ?? 0.45) + 0.1
    yield () => covered || this.t >= deadline
    if (!covered) {
      this.localFlash = new Transition('flash', {onCovered})
      yield () => covered
    }
  }

  update(dt) {
    this.t += dt
    this.localFlash?.update(dt)
    if (this.localFlash?.done) this.localFlash = null
    this.co?.update(dt)
    this.menuAnim?.update(dt)
    if ((this.stage === 'menu' || this.stage === 'stats') && !this.app.params.auto && this.menuAnim.v >= 1) {
      this.readMenu()
    }
    this.statsAnim.update(dt)
  }

  get waitingForHost() { return this.app.net?.inRoom && !this.app.net.isHost }

  readMenu() {
    const {input, audio, net} = this.app
    const taps = input.takeTaps()
    if (this.stage === 'stats' && input.anyTake('back')) {
      audio.sfx('menu_back')
      this.stage = this.app.hp.stage = 'menu'
      this.statsAnim.open = false
      this.choice = 0
      return
    }
    const prev = input.anyTake('left') || input.anyTake('up')
    const next = input.anyTake('right') || input.anyTake('down')
    if (prev || next) {
      const dir = prev ? -1 : 1
      this.choice = (this.choice + dir + MENU.length) % MENU.length
      if (this.choice === 1 && this.waitingForHost) this.choice += dir
      audio.sfx('menu_move')
    }
    const tap = MENU.findIndex(({x}) => taps.some(p => p.y >= MENU_Y && p.y < MENU_Y + MENU_H && p.x >= x && p.x < x + MENU_W))
    if (tap === 1 && this.waitingForHost) return
    if (tap >= 0) this.choice = tap
    else if (!input.anyTake('a')) return
    audio.sfx('menu_ok')
    if (this.choice === 0) {
      this.statsAnim.open = !this.statsAnim.open
      this.stage = this.app.hp.stage = this.statsAnim.open ? 'stats' : 'menu'
      return
    }
    this.stage = 'leaving'
    if (this.choice === 2) this.app.startTitle()
    else if (net?.inRoom) net.returnToLobby()
    else this.app.startSelect()
  }

  draw(g) {
    const bg = this.app.assets.img('assets/bg/results.png')
    if (bg) g.drawImage(bg, 0, 0, 640, 360)
    else rect(g, 0, 0, 640, 360, C.navy)
    const {stage, t, awardT} = this
    if (stage === 'pre' || stage === 'bonus' || stage === 'elimination') {
      this.drawTheater(g)
      if (stage === 'elimination') {
        const k = easeOut((t - this.eliminationStart) / 0.45)
        layer(g, k, 0.9 + k * 0.1, () => this.drawElimination(g))
      } else {
        const age = this.award ? awardT : t
        const left = (this.award ? AWARD_TIME : INTRO) - age
        const k = easeInOut(age / 0.32) * easeInOut(left / 0.32)
        layer(g, k, 0.91 + k * 0.09, () => this.drawCount(g))
      }
    } else {
      const stats = easeInOut(this.statsAnim.v)
      const k = easeOut((t - (this.crownStart ?? 0)) / 0.46)
      if (stats < 1) layer(g, k * (1 - stats), 0.9 + k * 0.1 - stats * 0.04, () => this.drawPodium(g))
      if (stats > 0) layer(g, stats, 0.94 + stats * 0.06, () => this.drawStats(g))
      if (this.menuAnim) this.drawMenu(g)
    }
    this.localFlash?.draw(g)
  }

  drawTheater(g) {
    const t = this.t
    rect(g, 0, 0, 640, 360, gradient(g, 0, 0, 0, 360, '#100D38ED', '#201848B0', '#0D0D24FC'))
    // 양옆의 보랏빛 커튼과 금실 테두리. 접힌 면은 좌우 대칭으로 그린다.
    for (const side of [-1, 1]) {
      g.save(); g.translate(side < 0 ? 640 : 0, 0); g.scale(side, 1)
      for (let i = 0; i < 4; i++) {
        const w = 124 - i * 30, h = 155 - i * 19
        const fold = [[0, 0], [w, 0], [w * 0.7, h * 0.48], [20, h], [33, 360], [0, 360]]
        polygon(g, fold, gradient(g, 0, 0, w, 44, '#110E33', '#483376', '#1D144F'))
        if (!i) { g.lineWidth = 2; g.strokeStyle = '#C29A61'; g.stroke?.() }
      }
      g.restore()
    }
    drawRays(g, 320, 194, 365, t, {alpha: 0.18, speed: 0.11})
    drawSparkles(g, t, {h: 340}, {count: 62, size: 1.4})
    for (const s of [-1, 1]) {
      const x = 320 + s * (142 + 75 * Math.sin(t * 0.83))
      g.save(); g.globalAlpha *= 0.36
      beam(g, x, 307, 320 + s * 204, false)
      g.restore()
    }
  }

  drawCount(g) {
    const {t, app, award, rows, awardT: age} = this
    const swap = (age - SWAP) / 0.9
    const slide = easeInOut((swap - 0.2) / 0.6)
    const moved = award && this.before.some((r, i) => rows[i].id !== r.id)
    const arc = moved ? easeInOut(swap / 0.22) * easeInOut((1 - swap) / 0.22) : 0
    if (award) {
      this.drawAward(g, age, arc)
      drawHost(app.sprites, g, age < REVEAL ? MC_POSE.ANNOUNCE : MC_POSE.CLAP, 67, 95, 0.78, {outline: C.marble})
    } else {
      wings(g, 320, 34, 149, 56)
      text(g, 'FINAL STANDINGS', 320, 46, {...center, size: 30, outline: C.deep})
      card(g, 165, 71, 331, 73, {border: C.marble, r: 22})
      pill(g, 137, 65, 85, 85, {border: C.marble, top: C.peri2, pulse: true, t})
      drawHost(app.sprites, g, MC_POSE.ANNOUNCE, 179, 141 + 2 * Math.sin(t * 3), 0.75, {outline: C.lilac, outlineW: 1})
      text(g, `${this.board.rounds} turns complete!`, 352, 102, {...center, size: 21})
      text(g, this.awards.length ? `Time for ${this.awards.length} Bonus Stars!` : 'Bonus Stars are off. Who won?',
        352, 125, {...center, color: '#FFE994', size: 14, maxWidth: 252})
    }
    // 역전할 때만 상·하행 두 줄로 나눈 뒤 서로 지나간다. 비행 중에는 이전 순위와 잔액을 유지한다.
    const before = award ? this.before : rows
    before.forEach((row, i) => {
      const j = rows.findIndex(r => r.id === row.id), won = award?.players.includes(row.id)
      const x = slotX(lerp(i, j, slide), rows.length)
      const y = lerp(AWARD_Y, i > j ? 156 : 276, arc)
      const lit = award && (age < REVEAL ? row.id === this.cursor : won)
      const pulse = won && age >= LAND ? 1 - easeOut((age - LAND) / 0.42) : 0
      if (lit && age >= REVEAL) beam(g, x, y + 65, lerp(x, 320, 0.32), true)
      this.drawBox(g, rows[j], x, y, {lit, pulse, scale: 1 - arc * 0.2,
        rank: slide < 0.5 ? row.rank : rows[j].rank, full: !award,
        pose: won && age >= REVEAL ? POSE.CHEER : POSE.IDLE})
      if (won && age >= LAND && age < SWAP) {
        text(g, '+1', x + 44, y - 26 - 27 * (age - LAND), {...center, color: '#FFEB76', outline: C.deep,
          size: 23 + pulse * 6, alpha: easeOut((SWAP - age) / 0.16)})
      }
      if (rows[j].rank < row.rank && swap >= 1) {
        const k = easeOut((swap - 1) / 0.26), top = y + 75 + 14 * (1 - k)
        g.save(); g.globalAlpha *= k
        pill(g, x - 52, top, 104, 23, {top: '#FFFBD0', bottom: C.gold, border: C.deep})
        text(g, rows[j].rank === 1 ? 'NEW 1ST!' : 'RANK UP! ↑', x, top + 16, {...center, color: C.deep, shadow: null, size: 14})
        g.restore()
      }
    })
    if (age >= FLIGHT && age < LAND) {
      for (const id of award.players) {
        const i = before.findIndex(r => r.id === id)
        this.drawFlight(g, slotX(i, rows.length) - 40, (age - FLIGHT) / (LAND - FLIGHT))
      }
    }
  }

  drawAward(g, age, arc) {
    const {award, awards, awardIndex, t} = this
    const ticks = Math.max(0, (CATEGORY - age) / 0.1)
    const title = awards[(awardIndex + Math.ceil(ticks)) % awards.length].title
    pop(g, clamp(age / 0.34, 0, 1), 320, 64, () => {
      g.translate(0, -6 * arc)
      wings(g, 320, 58, 151, 70)
      card(g, 163, 20, 314, 81, {border: C.marble, r: 24, rivets: true})
      pill(g, 251, 9, 138, 21, {top: C.white, bottom: C.lilac, border: C.white})
      text(g, `BONUS STAR   ${awardIndex + 1} / ${awards.length}`, 320, 24, {...center, size: 12, color: C.navy, shadow: null})
      text(g, title, 320, 57 - 7 * (ticks % 1), {...center, size: 25, maxWidth: 274})
      text(g, `${CATEGORIES[award.kind]} · ${award.value}`, 320, 78,
        {...center, size: 14, color: '#FFE994', maxWidth: 275, alpha: easeOut((age - CATEGORY) / 0.25)})
    })
    if (age < FLIGHT) {
      halo(g, 320, 117, 54, C.gold, 0.9)
      starIcon(g, this.app.assets, 296, 93, 3)
      drawSparkles(g, t, {x: 260, y: 82, w: 120, h: 65}, {count: 15, size: 1.6})
    }
  }

  drawFlight(g, target, progress) {
    for (let i = 12; i >= 0; i--) {
      const u = Math.max(0, progress - i * 0.022)
      const x = lerp(320, target, u) + Math.sin(u * Math.PI) * (target < 320 ? -52 : 52)
      const y = lerp(117, AWARD_Y + 44, u) - 44 * Math.sin(u * Math.PI)
      if (i) {
        const r = 7 - i / 2
        polygon(g, [[x, y - r], [x + r, y], [x, y + r], [x - r, y]], i % 2 ? '#FFF6A8' : C.gold)
      } else {
        const r = lerp(24, 11, u) + 7 * Math.sin(u * Math.PI)
        halo(g, x, y, 55, C.gold, 1)
        drawRays(g, x, y, 55, this.t, {alpha: 0.8, speed: 1.7})
        starIcon(g, this.app.assets, x - r, y - r, r / 8)
      }
    }
  }

  // 한 박스가 무대 아래로 완전히 사라질 때까지 다른 박스의 출발 좌표를 고정한다.
  boxPose(i) {
    const {boxes, previous, t, moveStart, surgeStart} = this
    const row = boxes[i], n = boxes.length, old = previous.length
    const openingDuel = n === 2 && old === 2 && surgeStart == null
    const start = 320 + (previous.indexOf(row) - (old - 1) / 2) * (openingDuel ? 300 : spacing[old])
    const end = 320 + (i - (n - 1) / 2) * spacing[n]
    const k = easeInOut((t - moveStart) / MOVE)
    const surge = surgeStart == null ? 0 : easeOutBack((t - surgeStart) / 0.66)
    const scale = lerp(openingDuel ? 1 : sizes[old], sizes[n], k) + surge * [0, 0.4, 0.09, 0.07, 0.025][n]
    const hit = row.id === this.cursor && this.strikeTime != null ? t - this.strikeTime : -1
    const shake = hit < 0 ? 0 : 7 * (1 - easeOut(hit / STAMP))
    const fall = clamp((hit - STAMP) / FALL, 0, 1)
    const side = end < 320 ? -1 : 1
    const x = lerp(start, end, k) + shake * Math.sin(hit * 91) + side * 48 * fall
    const y = BOX_Y + shake * Math.cos(hit * 78) + 410 * fall * fall - 74 * fall
    return {x, y, scale, hit, angle: side * fall * 2.45}
  }

  drawElimination(g) {
    const {t, boxes, surgeStart} = this
    const age = surgeStart == null ? 0 : t - surgeStart
    const glow = easeOut(age / 0.5)
    const duel = boxes.length === 2 && boxes.some(r => r.rank !== 1)
    const light = easeInOut((t - this.moveStart) / MOVE)
    const poses = boxes.map((row, i) => ({row, ...this.boxPose(i)}))
    if (glow) {
      halo(g, 320, BOX_Y, 300, '#FFD460', glow)
      drawRays(g, 320, BOX_Y, 410, t, {color: '#FFF0A1', speed: 0.55, alpha: glow * 0.95, count: 24})
      g.save(); g.globalAlpha *= glow
      for (let j = 0; j < 38; j++) {
        const a = j * 2.4, d = (130 + j % 9 * 30) * easeOut(age / 1.36)
        const x = 320 + Math.cos(a) * d, y = BOX_Y + Math.sin(a) * d + 32 * age * age
        const r = 2 + j % 4
        polygon(g, [[x, y - r * 2], [x + r, y], [x, y + r * 2], [x - r, y]], j % 2 ? C.gold : C.white)
      }
      g.restore()
    }
    for (const {row, x, y, scale, hit} of poses) {
      const lit = row.id === this.cursor
      if (duel || lit || glow) {
        g.save(); g.globalAlpha *= hit >= 0 ? 1 - easeOut(hit / STAMP) : lit ? 1 : duel ? light : glow
        beam(g, x, y + 78 * scale, duel ? (x < 320 ? 96 : 544) : lerp(x, 320, 0.48), lit || glow > 0)
        g.restore()
      }
    }
    g.save(); g.globalAlpha *= 1 - glow
    wings(g, 320, 52, 193, 78, C.gold)
    text(g, 'WHO IS THE SUPERSTAR?', 320, 61, {...center, size: 30, maxWidth: 377, outline: C.deep, color: '#FFEB9B'})
    if (duel) {
      g.globalAlpha *= light
      pill(g, 237, 76, 166, 24, {border: C.gold, top: C.indigo})
      text(g, 'FINAL SHOWDOWN', 320, 93, {...center, size: 14})
    }
    g.restore()
    const host = surgeStart != null ? MC_POSE.CLAP : this.strikeTime != null ? MC_POSE.GASP : MC_POSE.ANNOUNCE
    drawHost(this.app.sprites, g, host, 39, 91, 0.76, {outline: C.marble})
    for (const {row, x, y, scale, angle, hit} of poses) {
      const pose = hit >= STAMP ? POSE.FALL : hit >= 0 ? POSE.HURT : surgeStart != null ? POSE.CHEER : POSE.IDLE
      this.drawBox(g, row, x, y, {scale, angle, hit, pose, lit: row.id === this.cursor || surgeStart != null})
    }
  }

  drawBox(g, row, x, y, {lit, scale = 1, angle = 0, hit = -1, rank, full, pose = POSE.IDLE, pulse = 0}) {
    const {app, t} = this
    const seat = this.board.v(row.id).seat, color = SEAT[seat]
    const rim = hit >= 0 ? C.red : lit ? C.gold : color
    const r = 65
    g.save()
    g.translate(x, y); g.rotate?.(angle); g.scale(scale, scale); g.translate(-x, -y)
    halo(g, x, y, lit ? 121 : 101, rim, lit ? 1 : 0.7)
    if (lit && hit < 0) {
      const pad = r + 6 + Math.sin(t * 12)
      card(g, x - pad, y - pad, pad * 2, pad * 2, {r: 17, border: '#FFED89', lineWidth: 3, reward: true, fill: '#A46317'})
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
        const a = x + dx * (pad - 6), b = y + dy * (pad - 6)
        polygon(g, [[a, b - 7], [a + 5, b], [a, b + 7], [a - 5, b]], C.white)
      }
    }
    card(g, x - r, y - r, r * 2, r * 2, {border: rim, lineWidth: 3, r: 13,
      top: lit ? '#915B22' : '#39347C', bottom: C.deep, shadow: !lit})
    halo(g, x, y - 27, 58, rim, 0.62, 42)
    if (full || pose !== POSE.IDLE || !app.sprites.head) {
      app.sprites.draw(g, row.id, pose, x, y + 6, 64 / app.sprites.height(row.id, 1, pose), {outline: color})
    } else {
      app.sprites.head(g, row.id, x - 32, y - 59, 64)
    }
    if (rank) rankMedal(g, rank, x - 45, y - 54, 32)
    pill(g, x + 30, y - 62, 30, 17, {fill: color, border: C.white, gloss: false})
    text(g, `P${seat + 1}`, x + 45, y - 49, {...center, size: 12, color: C.deep, shadow: null})
    text(g, row.name, x, y + 23, {...center, size: 15, maxWidth: 119})
    if (hit < 0) {
      pill(g, x - 59, y + 29, 118, 30, {border: '#FFFFFF30', fill: C.deep, gloss: false})
      score(g, app.assets, row, x, y + 44, pulse)
    } else {
      // 도장은 점수판 위에만 찍어 피격·낙하 중에도 몸이 보이게 한다.
      const slam = 0.69 + 0.22 * (1 - easeOut(hit / 0.16))
      g.translate(x, y + 43); g.rotate?.(-0.1); g.scale(slam, slam)
      card(g, -56, -25, 112, 50, {top: '#F14355', bottom: '#991448', border: C.white, r: 6, lineWidth: 3})
      text(g, ordinal(row.rank).toUpperCase(), 0, 12, {...center, size: 34, outline: '#691137'})
    }
    g.restore()
  }

  drawPodium(g) {
    const {t, rows, app} = this
    const winners = rows.filter(r => r.rank === 1).length
    const joint = winners > 1
    const age = t - (this.crownStart ?? 0)
    rect(g, 0, 0, 640, 280, gradient(g, 0, 0, 0, 260, '#130D43DC', '#50336A61', 'transparent'))
    rect(g, 0, 215, 640, 145, gradient(g, 0, 215, 0, 360, 'transparent', '#17174070', C.deep))
    drawSparkles(g, t, {x: 0, y: 0, w: 640, h: 180}, {count: 75})
    halo(g, 320, 177, 218, '#FFF0AD', 0.75)
    drawRays(g, 320, 184, 325, t, {color: C.gold, speed: 0.2, alpha: 0.52})
    this.drawFireworks(g, age)
    this.drawConfetti(g, age)
    drawHost(app.sprites, g, MC_POSE.CLAP, 45, 112 + 2 * Math.sin(5 * t), 0.81, {outline: C.marble})
    if (joint) {
      const w = winners * 116
      card(g, 320 - w / 2, 212, w, 57, {border: C.gold, r: 7, top: C.marble, bottom: '#A88169'})
    }
    rows.forEach((row, i) => {
      const win = row.rank === 1, color = SEAT[this.board.v(row.id).seat]
      // 공동 우승자는 같은 높이의 중앙 연단에 서고, 나머지는 양옆으로 배치한다.
      let {x, y} = PODIUM[i]
      if (joint && win) {
        x = 320 + (i - (winners - 1) / 2) * 116
        y = 214
      } else if (winners === 2) {
        x = i === 2 ? 146 : 494
        y = 249
      }
      const k = easeOut(age / 0.5)
      g.save()
      beam(g, x, y, win ? x : x - 65 + 24 * Math.sin(t * 0.6 + i), win)
      halo(g, x, y, 47, C.deep, 0.97, 9)
      const jump = Math.abs(Math.sin(t * (win ? 4 : 3) + i)) * (win ? 7 : 3) + 27 * (1 - k)
      const height = win ? joint ? 80 : 88 : 65
      const pose = win ? POSE.CHEER : POSE.SULK
      if (win) halo(g, x, y - height / 2, 85, C.gold, 0.66 + Math.sin(t * 4) * 0.11)
      app.sprites.draw(g, row.id, pose, x, y - jump, height / app.sprites.height(row.id, 1, pose), {outline: color})
      if (win) this.drawCrown(g, x, y - jump - height - 2 - 162 * (1 - easeOutBounce(age / 1.12)))
      const py = y + 8
      card(g, x - 51, py, 102, 43, {border: win ? C.gold : color, reward: win, r: 12})
      text(g, row.name, x, py + 16, {...center, size: 12, maxWidth: 91})
      rankMedal(g, row.rank, x - 33, py + 30, 26)
      starIcon(g, app.assets, x - 17, py + 22)
      text(g, String(row.stars), x, py + 35, {size: 12, color: C.white, maxWidth: 14})
      coinIcon(g, app.assets, x + 15, py + 24)
      text(g, String(row.coins), x + 28, py + 35, {size: 12, color: C.white, maxWidth: 20})
      g.restore()
    })
    pop(g, easeOut((age - 0.68) / 0.34), 320, 39, () => {
      wings(g, 320, 38, 183, 83, C.gold)
      card(g, 134, 13, 372, 48, {border: C.gold, reward: true, lineWidth: 2, r: 22, rivets: true})
      text(g, joint ? 'HERMES PARTY SUPERSTARS!' : 'HERMES PARTY SUPERSTAR!', 320, 46,
        {...center, size: 24, color: '#FFE688', maxWidth: 333})
      text(g, joint ? 'Shared victory!' : `${rows[0].name} wins!`, 320, 83, {...center, size: 18, outline: C.deep, maxWidth: 332})
    })
    if (this.globalScore) {
      const gs = this.globalScore
      const label = gs.rank ? `GLOBAL #${gs.rank} · ${gs.score.toLocaleString()} PTS` : `SCORE ${gs.score.toLocaleString()} SAVED`
      pill(g, 456, 12, 172, 24, {top: '#2A2F72', bottom: C.deep, border: C.gold, gloss: true})
      text(g, label, 542, 28, {...center, size: 11, color: '#FFE688', maxWidth: 160})
    }
  }

  drawCrown(g, x, y) {
    g.save(); g.translate(x, y)
    halo(g, 0, -8, 34, C.white, 0.95)
    polygon(g, [[-18, -19], [-8, -10], [0, -23], [8, -10], [18, -19], [14, 0], [-14, 0]],
      gradient(g, 0, -18, 0, 0, '#FFF6A8', C.gold, '#D99027'))
    g.lineJoin = 'round'; g.strokeStyle = C.navy; g.lineWidth = 2; g.stroke?.()
    rect(g, -13, -4, 26, 2, '#FFF5A1')
    polygon(g, [[0, -14], [4, -9], [0, -5], [-4, -9]], C.peri2)
    drawSparkles(g, this.t, {x: -42, y: -26, w: 84, h: 36}, {count: 16, size: 1.5})
    g.restore()
  }

  drawFireworks(g, age) {
    const colors = ['#FF7BAF', '#78E9FF', '#FFD65B', '#AD91FF']
    for (const [i, x] of [86, 549, 184, 465].entries()) {
      const u = (age - i * 0.36) % 1.65
      if (u < 0 || u > 1.25) continue
      const y = [93, 105, 121, 88][i]
      g.save(); g.globalAlpha *= Math.min(1, (1.25 - u) * 1.7)
      halo(g, x, y, 60, colors[i], 0.46 * (1 - u / 1.25))
      for (let j = 0; j < 26; j++) {
        const a = j * 2 * Math.PI / 26 + i, r = (j % 2 ? 70 : 45) * easeOut(u / 1.35)
        const dx = Math.cos(a) * r, dy = Math.sin(a) * r
        const px = x + dx, py = y + dy + u * u * 23
        polygon(g, [[px - 1, py - 1], [px + 1, py + 1], [px - dx * 0.44, py - dy * 0.44 - u * 7]], colors[i])
        rect(g, px - 1, py - 1, 3, 3, j % 3 ? colors[i] : C.white)
      }
      g.restore()
    }
  }

  drawConfetti(g, age) {
    const colors = [C.gold, C.marble, C.gold, ...SEAT]
    for (let i = 0; i < 84; i++) {
      const a = i * 2.37 + age * 3
      const x = (i * 149) % 660 - 10 + 17 * Math.cos(a * 0.6)
      const y = (i * 61 + age * (39 + i % 23)) % 350 - 8
      g.save(); g.translate(x, y); g.rotate?.(a)
      g.globalAlpha *= clamp((320 - y) / 95, 0, 1) * easeOut(age)
      g.fillStyle = colors[i % colors.length]
      g.fillRect(-2, -1, 5, 1.2 + 2 * Math.abs(Math.sin(a)))
      g.restore()
    }
  }

  drawStats(g) {
    const {app, rows, awards} = this
    rect(g, 0, 0, 640, 360, '#0D0D24CF')
    card(g, 12, 9, 616, 297, {r: 19, border: C.lilac, top: '#30306D', rivets: true})
    text(g, 'Match Stats', 30, 48, {size: 21, weight: 900, color: C.white})
    text(g, `${this.board.rounds} TURNS`, 31, 68, {size: 12, color: C.lilac})
    const width = 464 / rows.length
    const column = i => 158 + width * (i + 0.5)
    rows.forEach((row, i) => {
      const x = column(i), color = SEAT[this.board.v(row.id).seat]
      card(g, x - width / 2 + 4, 19, width - 8, 69, {border: color, shadow: false, r: 12})
      rankMedal(g, row.rank, x - 24, 43, 35)
      app.sprites.head?.(g, row.id, x + 1, 24, 37)
      text(g, row.name, x, 79, {...center, size: 13, maxWidth: width - 20})
      rect(g, x - width / 2, 97, 1, 195, '#CCCCFF29')
    })
    METRICS.forEach(([label, key, kind], index) => {
      const y = 108 + 20 * index
      if (index % 2 === 0) rect(g, 22, y - 14, 596, 19, '#9292EA24')
      if (index === 0) starIcon(g, app.assets, 29, y - 13)
      if (index === 1) coinIcon(g, app.assets, 30, y - 12, 1.15)
      text(g, label, index < 2 ? 51 : 31, y, {size: 13, color: index < 3 ? '#FFE290' : C.text, shadow: null})
      rows.forEach((row, i) => {
        const x = column(i)
        if (key === 'bonus') {
          const won = awards.filter(e => e.players.includes(row.id))
          if (!won.length) text(g, '—', x, y, {...center, color: C.lilac, shadow: null})
          won.forEach((_, j) => starIcon(g, app.assets, x - 8 + (j - (won.length - 1) / 2) * 17, y - 13))
          return
        }
        const value = index < 2 ? row[key] : row.stats?.[key] ?? 0
        if (kind && awards.some(e => e.kind === kind && e.players.includes(row.id))) {
          starIcon(g, app.assets, x + 22, y - 12, 0.875)
        }
        text(g, String(value), x, y, {...center, size: 14, mono: true, shadow: null, color: index < 2 ? '#FFE290' : C.white})
      })
    })
  }

  drawMenu(g) {
    const k = this.menuAnim.k, stats = this.statsAnim.open
    const y = MENU_Y + 9 * (1 - k)
    g.save(); g.globalAlpha *= k
    MENU.forEach(({label, x}, i) => {
      if (i === 0 && stats) label = 'Podium'
      if (i === 1 && this.app.net?.inRoom) label = 'Lobby'
      button(g, x, y, MENU_W, MENU_H, label, {active: this.choice === i, t: this.t, disabled: i === 1 && this.waitingForHost})
    })
    const hint = stats ? 'Arrows · C Select · X Back' : 'Arrows · C Select'
    text(g, hint, 469, y + (this.waitingForHost ? 11 : 18), {size: 12, color: C.white, maxWidth: 155})
    if (this.waitingForHost) text(g, 'Host can start rematch', 469, y + 26, {size: 11, color: C.lilac, maxWidth: 155})
    g.restore()
  }
}

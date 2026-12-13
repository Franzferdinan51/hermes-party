// 최종 정산은 엔진이 끝냈다. 시상식은 보드 표시값만 별이 도착하는 순간에 갱신한다.
import {rankStandings} from '../engine/engine.mjs'
import {BOARD_ART} from '../engine/boards/olympus.mjs'
import {HOST} from '../ui/roster.mjs'
import {C, SEAT, text, starIcon, coinIcon, rankMedal, card, pill, button, drawRays, drawSparkles,
  gradient, halo, polygon, wings, rect} from '../ui/draw.mjs'
import {Anim, pop} from '../ui/widgets.mjs'
import {Co, clamp, lerp, easeInOut, easeOut, easeOutBounce} from '../ui/util.mjs'

const INTRO = 2.8, REVEAL = 0.7, FLIGHT = 1.25, LAND = 2.1, SWAP = 2.55, AWARD_TIME = 4.3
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
    this.revealed = 0
    this.done = false
    this.choice = 0
  }

  enter() {
    this.app.hp.scene = 'results-intro'
    this.app.hp.stage = this.stage
    this.app.audio.bgm(this.board.frenzy ? 'frenzy' : 'board', {fade: 0.7})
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

  *flow() {
    const {app, result, awards} = this
    yield INTRO
    for (const [i, award] of awards.entries()) {
      this.stage = app.hp.stage = 'bonus'
      this.award = award
      this.awardIndex = i
      this.before = this.rows
      // 룰렛 파일 자체가 약 1.47초의 연속음이다. 한 번만 재생해 발표 직전에 끝낸다.
      app.audio.sfx('roulette', {gain: 0.65, rate: 1.474 / REVEAL})
      yield REVEAL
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
    app.wipe('stripe', {onCovered: () => {
      this.award = null
      this.showStandings(result.standings)
      app.hp.winners = result.winners
      app.hp.scene = 'results'
      this.stage = app.hp.stage = 'podium'
      app.audio.bgm('results')
    }})
    yield () => this.stage === 'podium'
    yield 0.6
    // 공동 순위는 한 박자에 함께 공개하고, 1위만 마지막 팡파르까지 남겨 둔다.
    for (const rank of [4, 3, 2]) {
      const group = this.rows.filter(row => row.rank === rank)
      if (!group.length) continue
      this.revealed += group.length
      this.spotStart = this.t
      this.spotRank = rank
      app.audio.sfx('menu_ok')
      yield 0.63
    }
    yield 0.55
    this.revealed = this.rows.length
    this.crownStart = this.t
    app.audio.jingle('game_end')
    yield 2.4
    this.stage = app.hp.stage = 'menu'
    this.menuAnim = new Anim()
    yield () => this.menuAnim.v === 1
    this.done = true
  }

  update(dt) {
    this.t += dt
    this.co?.update(dt)
    this.menuAnim?.update(dt)
    if ((this.stage === 'menu' || this.stage === 'stats') && !this.app.params.auto && this.menuAnim.v >= 1) {
      this.readMenu()
    }
  }

  readMenu() {
    const {input, audio} = this.app
    const taps = input.takeTaps()
    if (this.stage === 'stats' && input.anyTake('back')) {
      audio.sfx('menu_back')
      this.stage = this.app.hp.stage = 'menu'
      this.choice = 0
      return
    }
    const prev = input.anyTake('left') || input.anyTake('up')
    const next = input.anyTake('right') || input.anyTake('down')
    if (prev || next) {
      this.choice = (this.choice + (prev ? -1 : 1) + MENU.length) % MENU.length
      audio.sfx('menu_move')
    }
    const tap = MENU.findIndex(({x}) => taps.some(p => p.y >= MENU_Y && p.y < MENU_Y + MENU_H && p.x >= x && p.x < x + MENU_W))
    if (tap >= 0) this.choice = tap
    else if (!input.anyTake('a')) return
    audio.sfx('menu_ok')
    if (this.choice === 0) {
      this.stage = this.app.hp.stage = this.stage === 'stats' ? 'menu' : 'stats'
      return
    }
    this.stage = 'leaving'
    if (this.choice === 1) this.app.startSelect()
    else this.app.startTitle()
  }

  draw(g) {
    const intro = this.stage === 'pre' || this.stage === 'bonus'
    const bg = this.app.assets.img(intro ? BOARD_ART.image : 'assets/bg/results.png')
    if (bg) g.drawImage(bg, 0, 0, 640, 360)
    else rect(g, 0, 0, 640, 360, C.navy)
    if (intro) this.drawCount(g)
    else if (this.stage === 'stats') this.drawStats(g)
    else this.drawPodium(g)
    if (this.menuAnim) this.drawMenu(g)
  }

  get awardT() { return this.award ? this.t - INTRO - AWARD_TIME * this.awardIndex : 0 }

  drawCount(g) {
    const {t, app, award, rows, awardT: age} = this
    rect(g, 0, 0, 640, 360, gradient(g, 0, 0, 0, 360, '#19194C9C', '#1516439C', '#0D0D24F5'))
    drawRays(g, 320, 115, 380, t, {alpha: 0.24, speed: 0.15})
    drawSparkles(g, t, {x: 0, y: 0, w: 640, h: 250}, {count: 64, size: 1.4})
    // 가로 이동 전에 두 줄로 갈라져서 추월 도중에도 이름과 점수가 서로 가리지 않는다.
    const swap = (age - SWAP) / 0.86
    const slide = easeInOut((swap - 0.1) / 0.8)
    const arc = easeOut(swap / 0.2) * easeOut((1 - swap) / 0.2)
    const cards = (award ? this.before : rows).map((row, i) => {
      const j = rows.findIndex(r => r.id === row.id), won = award?.players.includes(row.id)
      const lit = award && (age < REVEAL ? Math.floor(age * 10) % rows.length === i : won)
      const x = slotX(lerp(i, j, slide), rows.length)
      const y = 248 + (i > j ? -101 : i < j ? 22 : 0) * arc
      if (lit) beam(g, x, y, lerp(x, 320, 0.32), age >= REVEAL)
      return {row, x, y, i, j, lit, won}
    })
    if (award) {
      pop(g, easeOut(age / 0.22), 320, 64, () => {
        wings(g, 320, 58, 151, 70)
        card(g, 163, 20, 314, 83, {border: C.marble, r: 24, rivets: true})
        pill(g, 251, 9, 138, 21, {top: C.white, bottom: C.lilac, border: C.white})
        text(g, `BONUS STAR   ${this.awardIndex + 1} / ${this.awards.length}`, 320, 24, {...center, size: 12, color: C.navy, shadow: null})
        text(g, award.title, 320, 57, {...center, size: 25, maxWidth: 274})
        text(g, `${CATEGORIES[award.kind]} · ${award.value}`, 320, 78, {...center, size: 14, color: '#FFE994', maxWidth: 275})
      })
      g.save()
      if (cards.some(c => c.i !== c.j)) g.globalAlpha *= 1 - arc
      halo(g, 320, 112, 54, C.gold, 0.9)
      starIcon(g, app.assets, 296, 88, 3)
      drawSparkles(g, t, {x: 260, y: 78, w: 120, h: 65}, {count: 15, size: 1.6})
      g.restore()
    } else {
      wings(g, 320, 34, 149, 56)
      text(g, 'FINAL STANDINGS', 320, 46, {...center, size: 30, outline: C.deep})
      card(g, 165, 71, 331, 73, {border: C.marble, r: 22})
      pill(g, 137, 65, 85, 85, {border: C.marble, top: C.peri2, pulse: true, t})
      app.sprites.draw(g, HOST, 0, 179, 141 + 2 * Math.sin(t * 3), 0.75, {outline: C.lilac, outlineW: 1})
      text(g, `${this.board.rounds} turns complete!`, 352, 102, {...center, size: 21})
      text(g, this.awards.length ? `Time for ${this.awards.length} Bonus Stars!` : 'Bonus Stars are off. To the podium!',
        352, 125, {...center, color: '#FFE994', size: 14, maxWidth: 252})
    }
    for (const {row, x, y, i, j, lit, won} of cards) {
      const up = rows[j].rank < row.rank
      const lift = i === j ? 0 : arc
      const color = SEAT[this.board.v(row.id).seat]
      const hit = won && age >= LAND, pulse = hit ? 1 - easeOut((age - LAND) / 0.42) : 0
      const jump = lit && age >= REVEAL ? 8 * (1 - lift) * Math.abs(Math.sin(6 * (age - REVEAL))) : 0
      halo(g, x, y - 2, 55, lit ? C.gold : color, 0.95, 10)
      const pose = lit && age >= REVEAL ? 3 : 0
      const height = lerp(pose ? 70 : 63, 33, lift)
      const scale = height / app.sprites.height(row.id, 1, pose)
      app.sprites.draw(g, row.id, pose, x, y - 3 - jump, scale, {outline: color})
      card(g, x - 68, y, 136, 78, {border: lit ? C.gold : color, reward: lit, r: 17, lineWidth: 2})
      rankMedal(g, slide < 0.5 ? row.rank : rows[j].rank, x - 44, y, 34)
      pill(g, x + 29, y - 9, 31, 18, {fill: color, border: C.white, gloss: false})
      text(g, `P${this.board.v(row.id).seat + 1}`, x + 44, y + 4, {...center, size: 12, color: C.deep, shadow: null})
      text(g, row.name, x, y + 28, {...center, size: 15, maxWidth: 120})
      pill(g, x - 59, y + 38, 118, 30, {border: '#FFFFFF30', fill: C.deep, gloss: false})
      score(g, app.assets, rows[j], x, y + 53, pulse)
      if (hit && age < SWAP) {
        text(g, '+1', x + 49, y - 49 - 32 * (age - LAND), {...center, color: C.gold, outline: C.deep, size: 22 + pulse * 5})
      }
      if (up && swap >= 1) {
        pill(g, x - 52, y - 110, 104, 22, {top: '#FFFBD0', bottom: C.gold, border: C.deep})
        text(g, rows[j].rank === 1 ? 'NEW 1ST!' : 'RANK UP! ↑', x, y - 94, {...center, color: C.deep, shadow: null, size: 14})
      }
    }
    if (age >= FLIGHT && age < LAND) {
      for (const c of cards) if (c.won) this.drawFlight(g, slotX(c.i, rows.length) - 40, (age - FLIGHT) / (LAND - FLIGHT))
    }
  }

  drawFlight(g, target, progress) {
    for (let i = 12; i >= 0; i--) {
      const u = Math.max(0, progress - i * 0.022)
      const x = lerp(320, target, u) + Math.sin(u * Math.PI) * (target < 320 ? -52 : 52)
      const y = lerp(112, 301, u) - 44 * Math.sin(u * Math.PI)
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

  drawPodium(g) {
    const {t, rows, app} = this
    const winners = rows.filter(r => r.rank === 1).length
    const joint = winners > 1
    const age = t - (this.crownStart ?? 0)
    const crowned = this.revealed === rows.length
    rect(g, 0, 0, 640, 280, gradient(g, 0, 0, 0, 260, '#090933F5', '#171443C9', 'transparent'))
    rect(g, 0, 215, 640, 145, gradient(g, 0, 215, 0, 360, 'transparent', '#17174070', C.deep))
    drawSparkles(g, t, {x: 0, y: 0, w: 640, h: 180}, {count: 75})
    if (crowned) {
      drawRays(g, 320, 184, 280, t, {color: C.gold, speed: 0.2, alpha: 0.38})
      this.drawFireworks(g, age)
      this.drawConfetti(g, age)
    }
    if (joint) {
      const w = winners * 116
      card(g, 320 - w / 2, 212, w, 57, {border: C.gold, r: 7, top: C.marble, bottom: '#A88169'})
    }
    rows.forEach((row, i) => {
      if (i < rows.length - this.revealed) return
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
      const elapsed = win ? age : row.rank === this.spotRank ? t - this.spotStart : 1
      const k = easeOut(elapsed / 0.28)
      g.save(); g.globalAlpha *= 0.2 + 0.8 * k
      beam(g, x, y, win ? x : x - 65 + 24 * Math.sin(t * 0.6 + i), win)
      halo(g, x, y, 47, C.deep, 0.97, 9)
      const jump = Math.abs(Math.sin(t * (win ? 4 : 3) + i)) * (win ? 7 : 3) + 27 * (1 - k)
      const height = win ? joint ? 80 : 88 : 65
      const pose = win ? 3 : 0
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
    if (!crowned) return
    pop(g, easeOut((age - 0.68) / 0.34), 320, 39, () => {
      wings(g, 320, 38, 183, 83, C.gold)
      card(g, 134, 13, 372, 48, {border: C.gold, reward: true, lineWidth: 2, r: 22, rivets: true})
      text(g, joint ? 'HERMES PARTY SUPERSTARS!' : 'HERMES PARTY SUPERSTAR!', 320, 46,
        {...center, size: 24, color: '#FFE688', maxWidth: 333})
      text(g, joint ? 'Shared victory!' : `${rows[0].name} wins!`, 320, 83, {...center, size: 18, outline: C.deep, maxWidth: 332})
    })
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
    const k = this.menuAnim.k, stats = this.stage === 'stats'
    const y = MENU_Y + 9 * (1 - k)
    g.save(); g.globalAlpha *= k
    MENU.forEach(({label, x}, i) => {
      button(g, x, y, MENU_W, MENU_H, stats && i === 0 ? 'Podium' : label, {active: this.choice === i, t: this.t})
    })
    text(g, stats ? 'Arrows · C Select · X Back' : 'Arrows · C Select', 469, y + 18, {size: 12, color: C.white, maxWidth: 155})
    g.restore()
  }
}

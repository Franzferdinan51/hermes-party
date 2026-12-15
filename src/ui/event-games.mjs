// 초록 칸은 보드 난수와 별개다. 게임의 시계·입력은 update에서만, 그림은 draw에서만 처리한다.
import {C, SEAT, card, pill, text, button, wings, polygon, gradient, halo, drawRays, drawSparkles, roundRectPath} from './draw.mjs'
import {KEYCAPS} from './input.mjs'
import {clamp, easeOut, lerp, rngFrom, shuffle} from './util.mjs'
import {pop} from './widgets.mjs'

const TAU = 2 * Math.PI, HZ = 120, LIMIT = 8.25, BRAKE = 1.25, ARC = 0.52
const PRIZES = [12, 'swap-coins', 'warp-top', 'random', -5, -8]
const THEMES = {
  'three-chests': ['Three Chests', 'Follow the treasure!   +12  /  +5  /  −6', 'gpu-heist', '#5BF1CE'],
  'clock-strike': ['Clock Strike', 'Hit gold 3 times in a row!   +12  /  Miss −5', 'rate-limit-dash', '#8CDEFF'],
  'oracle-doors': ['Oracle Doors', 'Remember the golden door!   +10  /  −6', 'branch-prediction', '#DFACFF'],
  'coin-wheel': ['Zeus’ Coin Wheel', 'Coins, Item, Warp, or Coin Swap! Brake the wheel.', 'benchmark-shootout', '#94B9FF'],
  'scale-bet': ['Scales of Fate', 'Stop in the golden zone!   Win +10  /  Miss −6', 'all-reduce', '#8BF1DB'],
  'hermes-slots': ['Hermes Slots', 'Match three +12 & Item   ·   Pair +5   ·   No match −4', 'token-rush', '#FFA4CE'],
}
const mod = (x, n) => (x % n + n) % n
const signed = n => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'
const chestX = i => 320 + 140 * (i - 1)
// 상자 공개는 CHEST_SHOW초에 닫히고, 교환 한 번은 0.5초에서 0.27초로 줄어든다. CPU는 55%로 큰 상자를 따라간다.
const CHEST_SHOW = 0.9, CHEST_SLOW = 0.5, CHEST_FAST = 0.27, CHEST_CPU_HIT = 0.55

export function createEventGame(id, options) {
  if (!Object.hasOwn(THEMES, id)) throw new RangeError(`Unknown event game: ${id}`)
  return new EventGame(id, options)
}

class EventGame {
  constructor(id, {seed, seat = 0, cpu = false, input, audio, assets, coins = Infinity}) {
    Object.assign(this, {id, seat, cpu, input, audio, assets, coins})
    this.tick = 0; this.carry = 0; this.result = null; this.done = false
    this.index = 1; this.hits = 0; this.lastHit = -1; this.stops = []
    this.ready = 0.55
    const rng = rngFrom(seed)
    this.autoAt = 3.6 + rng() * 0.9
    this.phase = rng() * TAU
    switch (id) {
      case 'three-chests': {
        // 섞기 일정 전체를 시작 때 seed로 확정한다. 관전자도 같은 seed로 같은 순서를 만들고 tick만 받는다.
        // 7~9번, 뒤로 갈수록 빨라진다. 이웃 교환, 양끝 교환, 세 상자 회전, 같은 쌍을 되바꾸는 페이크를 섞는다.
        const count = 7 + Math.floor(rng() * 3)
        this.orders = [shuffle([12, 5, -6], rng)]; this.moves = []; this.cuts = [CHEST_SHOW]
        for (let i = 0; i < count; i++) {
          const prev = this.moves.at(-1), r = rng()
          const move = prev?.pair && r < 0.24 ? {kind: 'fake', pair: prev.pair}
            : r < 0.5 ? {kind: 'swap', pair: rng() < 0.5 ? [0, 1] : [1, 2]}
            : r < 0.72 ? {kind: 'wide', pair: [0, 2]}
            : {kind: 'rotate', dir: rng() < 0.5 ? 1 : -1}
          const from = this.orders.at(-1), order = from.slice()
          if (move.pair) { const [a, b] = move.pair; order[a] = from[b]; order[b] = from[a] }
          else for (let p = 0; p < 3; p++) order[mod(p + move.dir, 3)] = from[p]
          const dur = lerp(CHEST_SLOW, CHEST_FAST, i / (count - 1)) * (move.kind === 'wide' ? 1.15 : move.kind === 'rotate' ? 1.2 : 1)
          this.moves.push(move); this.orders.push(order); this.cuts.push(this.cuts.at(-1) + dur)
        }
        this.ready = this.cuts.at(-1)
        const grand = this.orders.at(-1).indexOf(12)
        this.autoPick = rng() < CHEST_CPU_HIT ? grand : mod(grand + 1 + Math.floor(rng() * 2), 3)
        this.autoAt = this.ready + 0.55 + rng() * 0.6
        break
      }
      case 'oracle-doors':
        this.ready = 2.1
        this.trueDoor = Math.floor(rng() * 3)
        this.autoPick = rng() < 0.62 ? this.trueDoor : (this.trueDoor + 1) % 3
        break
      case 'clock-strike':
        this.angle = -Math.PI / 2; this.target = this.angle + 2.6 + rng() * 1.9
        this.errors = Array.from({length: 3}, () => (rng() - 0.5) * 1.24)
        break
      case 'coin-wheel':
        this.ready = 0.6; this.angle = this.phase; this.speed = 4.6
        this.autoAt = 2.6 + rng() * 1.5
        break
      case 'scale-bet':
        this.index = coins >= 5 ? 0 : 1
        this.autoPick = coins >= 5 && rng() < 0.78 ? 0 : 1
        this.autoAt = this.autoPick ? 3.7 : 1.65
        this.stopAt = 3.6 + rng() * 1.35
        break
      case 'hermes-slots':
        this.offsets = Array.from({length: 3}, () => rng() * 4)
        this.autoAt = 1.4
        break
    }
  }

  get t() { return this.tick / HZ }
  // 섞기 몇 번째(stage)의 몇 % 진행(k)인지. cuts[i]~cuts[i+1] 동안 orders[i] → orders[i+1]로 움직인다.
  shufflePhase(t) {
    const {cuts} = this, n = cuts.length - 1
    if (t < cuts[0]) return {stage: 0, k: 0}
    if (t >= cuts[n]) return {stage: n, k: 0}
    let i = 0
    while (t >= cuts[i + 1]) i++
    return {stage: i, k: (t - cuts[i]) / (cuts[i + 1] - cuts[i])}
  }
  get endTime() { return Math.max(5, this.resolved + 1.35) }
  get choosing() { return this.id === 'three-chests' || this.id === 'oracle-doors' || (this.id === 'scale-bet' && !this.bet) }
  get needle() { return Math.sin(this.phase + (this.bet ? (this.resolved ?? this.t) - this.bet : 0) * 5.4) }
  reel(i) { return this.stops[i] ?? mod(this.offsets[i] + (this.resolved ?? this.t) * (4.2 + i * 0.42), 4) }
  sound(name) { this.audio?.sfx?.(name, {gain: 0.72}) }

  finish(amount, label, extra = {}) {
    const item = extra.item ?? (amount === 'random' ? 'random' : null)
    const warpTo = extra.warpTo ?? (amount === 'warp-top' ? 'L20' : null)
    const swapCoins = extra.swapCoins ?? (amount === 'swap-coins')
    const coinsDelta = typeof amount === 'number' ? amount : 0
    this.result = {coinsDelta, item, warpTo, swapCoins, label}
    this.resolved = this.t
    this.sound(coinsDelta < 0 ? 'wrong' : !coinsDelta && !item && !warpTo && !swapCoins ? 'menu_back' : 'bonus')
  }

  confirm() {
    switch (this.id) {
      case 'three-chests': {
        const value = this.orders.at(-1)[this.index]
        return this.finish(value, value === 12 ? 'Grand Chest' : value === 5 ? 'Silver Chest' : 'Bomb Mimic')
      }
      case 'oracle-doors':
        return this.index === this.trueDoor ? this.finish(10, 'Oracle’s blessing') : this.finish(-6, 'False door')
      case 'clock-strike': {
        const distance = Math.abs(mod(this.angle - this.target + Math.PI, TAU) - Math.PI)
        if (distance > ARC) return this.finish(-5, 'Miss!')
        if (++this.hits === 3) return this.finish(12, 'Three perfect strikes!')
        this.lastHit = this.t; this.target += 4.15; this.sound('menu_ok')
        break
      }
      case 'coin-wheel':
        this.brakeAt = this.t; this.brakeAngle = this.angle; this.sound('roulette')
        break
      case 'scale-bet':
        if (!this.bet) {
          if (this.index === 1 || this.coins < 5) return this.finish(0, 'Passed')
          this.bet = this.t; this.autoAt = this.stopAt; this.sound('menu_ok')
        } else if (Math.abs(this.needle) <= 0.32) this.finish(10, 'Golden balance!')
        else this.finish(-6, 'Out of balance')
        break
      case 'hermes-slots': {
        this.stops.push(Math.round(this.reel(this.stops.length)) % 4)
        if (this.stops.length === 3) {
          const kinds = new Set(this.stops).size
          return this.finish([0, 12, 5, -4][kinds], ['', 'Jackpot + Item!', 'Pair!', 'No match'][kinds],
            kinds === 1 ? {item: 'random'} : {})
        }
        this.autoAt += 1.22; this.lastHit = this.t; this.sound('menu_ok')
        break
      }
    }
  }

  humanInput() {
    const {input, seat} = this
    const tap = input.takeTaps?.()[0]
    const take = key => input.take?.(seat, key) ?? input.pressed?.(seat, key)
    let confirm = take('a')
    if (this.choosing) {
      const bet = this.id === 'scale-bet', count = bet ? 2 : 3
      const direction = key => take(key) || (seat === 0 && input.solo && input.take(1, key))
      const dir = direction('left') || direction('up') ? -1 : direction('right') || direction('down') ? 1 : 0
      if (dir && (!bet || this.coins >= 5)) { this.index = mod(this.index + dir, count); this.sound('menu_move') }
      if (bet && take('back')) { this.index = 1; confirm = true }
      if (tap && tap.x >= 110 && tap.x <= 530 && tap.y >= 96 && tap.y <= 275) {
        const choice = bet ? +(tap.x >= 320) : clamp(Math.round((tap.x - 180) / 140), 0, 2)
        if (!bet || choice || this.coins >= 5) { this.index = choice; confirm = true }
      }
    }
    if (confirm || (tap && (!this.choosing || tap.y >= 280))) this.confirm()
  }

  advance() {
    if (this.result) {
      this.done = this.t >= this.endTime
      return
    }
    const t = this.t
    if (this.id === 'coin-wheel') {
      if (this.brakeAt) {
        const k = clamp((t - this.brakeAt) / BRAKE, 0, 1)
        this.angle = this.brakeAngle + this.speed * BRAKE * (k - k * k / 2)
        if (k >= 1) {
          this.index = mod(Math.round((-Math.PI / 2 - this.angle) * 6 / TAU), 6)
          const p = PRIZES[this.index]
          const lbl = p === 'swap-coins' ? 'Coin Swap!' : p === 'warp-top' ? 'Winged Warp!' : p === 'random' ? 'Bonus Item!' : 'Wheel prize'
          this.finish(p, lbl)
        }
        return
      }
      this.angle = this.phase + t * this.speed
      if (t >= LIMIT - BRAKE) return this.confirm()
    }
    if (t < this.ready) return
    if (this.id === 'clock-strike') {
      this.angle += (2.65 + this.hits * 0.45) / HZ
      if (this.cpu && this.angle >= this.target + this.errors[this.hits]) return this.confirm()
    } else if (this.cpu && t >= this.autoAt) {
      if (this.choosing) this.index = this.autoPick
      return this.confirm()
    }
    if (t >= LIMIT) {
      if (this.id === 'clock-strike' || this.id === 'hermes-slots') return this.finish(-3, 'Time up!')
      if (this.id === 'scale-bet' && !this.bet) this.index = 1
      this.confirm()
    }
  }

  update(dt) {
    if (this.done) return
    // 판정은 방금 본 프레임 기준. 누른 키 하나로 여러 릴이 멈추지 않는다.
    if (this.input && !this.cpu && !this.result && !this.brakeAt && this.t >= this.ready) this.humanInput()
    this.carry += dt * HZ
    while (!this.done && this.carry >= 1 - 1e-9) {
      this.carry--; this.tick++
      this.advance()
    }
  }

  draw(g) { drawGame(g, this) }
}

// 문양은 실제 경로로 그린다. 눈금, 바늘, 보상 위치는 판정에 사용하는 각도와 동일하다.
const gold = '#FFE180', ivory = '#FFF7DA'
const center = (g, s, x, y, size = 14, color = C.white, maxWidth) =>
  text(g, s, x, y, {size, weight: 900, color, maxWidth, align: 'center', outline: C.navy})
const point = (a, r) => [Math.cos(a) * r, Math.sin(a) * r]
function arc(g, r, from, to, width, color) {
  g.beginPath(); g.moveTo(...point(from, r))
  if (g.arc) g.arc(0, 0, r, from, to)
  else for (let i = 1; i <= 32; i++) g.lineTo(...point(lerp(from, to, i / 32), r))
  g.strokeStyle = color; g.lineWidth = width; g.stroke()
}
function disk(g, r, fill, border = C.navy, width = 2) {
  g.beginPath()
  if (g.arc) g.arc(0, 0, r, 0, TAU)
  else for (let i = 0; i < 36; i++) g.lineTo(...point(i * TAU / 36, r))
  g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = border; g.lineWidth = width; g.stroke()
}
function metal(g, r) { return gradient(g, -r, -r, r, r, '#AF621A', ivory, C.gold, '#CE7220', ivory) }
function jewel(g, x, y, r, color) {
  polygon(g, [[x-r,y],[x,y-r*1.3],[x+r,y],[x,y+r*1.3]], color)
  polygon(g, [[x-r,y],[x,y-r*1.3],[x,y+r*0.45]], '#FFFFFF99')
}
function symbol(g, x, y, id, scale = 1) {
  g.save(); g.translate(x, y); g.scale(scale, scale)
  if (id === 0) {
    const points = Array.from({length: 10}, (_, i) => point(i * TAU / 10 - Math.PI / 2, i % 2 ? 10 : 21))
    polygon(g, points, metal(g, 17)); g.lineWidth = 2; g.strokeStyle = '#813D15'; g.stroke()
    for (const dx of [-4,4]) { g.fillStyle = C.navy; g.fillRect(dx-1,-5,3,7) }
  } else if (id === 1) {
    disk(g, 17, metal(g, 15), '#913D13'); disk(g, 12, '#FFB81F', ivory)
    jewel(g, 0, 0, 6, ivory)
  } else if (id === 2) {
    disk(g, 17, '#2C86C3'); wings(g, 0, -1, 1, 23, C.lilac); jewel(g, 0, 3, 5, C.green)
  } else if (id === 3) {
    disk(g, 17, '#7D43B5'); polygon(g, [[1,-19],[-11,3],[-2,3],[-6,19],[12,-4],[4,-4],[9,-19]], gold)
  } else {
    disk(g, 17, gradient(g, 0, -15, 0, 12, C.peri2, C.deep)); jewel(g, 11, -20, 7, '#FF7D38')
    for (const dx of [-6,6]) polygon(g, [[dx-4,-5],[dx+4,-4],[dx,2]], C.red)
  }
  g.restore()
}

function chest(g, value, reveal) {
  halo(g, 0, 32, 63, C.deep, 0.96, 14)
  const rim = metal(g, 35), wood = gradient(g, 0, -29, 0, 32, '#FF9560', '#B43834', '#541831')
  card(g, -45, -2, 90, 34, {fill: wood, border: C.deep, r: 6, lineWidth: 3})
  card(g, -45, -31 - reveal * 18, 90, 37, {fill: wood, border: C.navy, r: 13, lineWidth: 3})
  for (const dx of [-35,25]) card(g, dx, -31 - reveal * 18, 10, 61 + reveal * 18, {r: 4, fill: rim, border: '#773B26'})
  card(g, -47, -6, 94, 9, {r: 4, fill: rim, border: '#773B26'})
  if (reveal) {
    pill(g, -42, -11 - 19 * reveal, 84, 9 + 19 * reveal, {fill: C.deep, border: gold})
    halo(g, 0, -31, 58, value < 0 ? C.red : gold, reveal)
    symbol(g, 0, -14 - 27 * reveal, value < 0 ? 4 : value === 5 ? 1 : 0, reveal)
  }
  card(g, -10, -7, 20, 22, {r: 6, fill: rim, border: C.navy})
  polygon(g, [[-4,9],[-2,4],[-4,0],[0,-3],[4,0],[2,4],[4,9]], C.navy)
}

function door(g, hint, open, t) {
  halo(g, 0, 44, 66, C.deep, 0.95, 12)
  const marble = gradient(g, 0, -68, 0, 43, '#FFF5D2', '#A99DCF', '#EDEAFF')
  polygon(g, [[-56,-52],[0,-83],[56,-52]], marble); g.strokeStyle = C.navy; g.lineWidth = 3; g.stroke()
  polygon(g, [[-39,-56],[0,-76],[39,-56]], '#463080'); jewel(g, 0,-64,6, hint ? gold : C.lilac)
  card(g, -39, -50, 78, 91, {r: 2, fill: hint ? gold : C.deep, border: C.navy})
  for (const side of [-1,1]) {
    g.save(); g.scale(side, 1)
    if (open < 1) {
      g.save(); g.translate(34, 0); g.scale(1 - open, 1)
      card(g, -34,-47,34,84,{r: 3, border: hint ? gold : C.lilac, top: '#7562C7', bottom: C.indigo})
      jewel(g, -16,-9,9, hint ? gold : C.peri); jewel(g, -27,6,3, gold); g.restore()
    }
    card(g, 34,-48,13,86,{r: 3, fill: marble, border: C.indigo})
    for (const x of [38,42]) { g.fillStyle = '#8175A9'; g.fillRect(x,-39,2,68) }
    for (const y of [-49,30]) card(g, 30,y,21,10,{r: 3, fill: marble, border: C.indigo})
    g.restore()
  }
  for (const y of [-55,39]) card(g, -53,y,106,9,{r: 3, fill: marble, border: C.navy})
  if (hint) {
    halo(g, 0, -10, 69, gold, 0.95); drawRays(g, 0,-9,77,t,{color: gold, alpha: 0.55})
    g.fillStyle = ivory; g.fillRect(-2, -46, 4, 83)
    drawSparkles(g, t, {x: -40, y: -60, w: 80, h: 100}, {count: 27, size: 2, speed: 28})
  }
}

function choices(g, s) {
  const {t, result, index} = s, doors = s.id === 'oracle-doors'
  const {stage, k} = doors ? {stage: 0, k: 0} : s.shufflePhase(t)
  const lift = result ? easeOut((t - s.resolved) / 0.34) : 0
  // 움직이는 상자를 나중에 그려 서 있는 상자 위로 지나가게 한다. 호의 높이는 거리에 비례하되 화면 안에 머문다.
  const slots = [0, 1, 2].map(i => {
    const value = s.orders?.[stage][i]
    return {i, value, dx: !doors && t >= s.cuts[0] && stage < s.moves.length ? s.orders[stage+1].indexOf(value) - i : 0}
  }).sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))
  for (const {i, value, dx} of slots) {
    const selected = i === index && t >= s.ready
    // 사인 이징: 최고 속도가 3차 이징의 절반이라 빠른 후반 교환도 눈으로 따라갈 수 있다.
    const glide = (1 - Math.cos(Math.PI * k)) / 2
    const x = chestX(i) + dx * 140 * glide
    const y = 188 + Math.sign(dx) * Math.min(Math.abs(dx) * 38, 48) * Math.sin(glide * Math.PI) - (selected ? 6 : 0)
    g.save(); g.translate(x, y)
    if (selected) {
      halo(g, 0, 4, 92, C.green, 0.8)
      drawRays(g, 0, 4, 109, t, {color: C.green, alpha: 0.41})
    }
    if (doors) {
      const truth = i === s.trueDoor
      door(g, truth && ((t >= 0.62 && t < 1.65) || !!result), selected ? lift : 0, t)
      if (selected && lift) symbol(g, 0, -4, truth ? 0 : 3, lift)
    } else chest(g, value, result ? lift : clamp((CHEST_SHOW - t) * 4, 0, 1))
    g.restore()
    if (!dx && (t >= s.ready || (!doors && t < CHEST_SHOW - 0.07))) {
      const show = !doors && (result || t < CHEST_SHOW - 0.07)
      pill(g, x-28, 244, 56, 24, {border: selected ? C.green : C.lilac, pulse: selected, t, top: selected ? '#116858' : C.indigo})
      center(g, show ? signed(value) : selected ? `› ${i+1} ‹` : `${i+1}`, x, 261, 15, show && value < 0 ? C.red : ivory)
    }
  }
}

function dial(g, s) {
  const wheel = s.id === 'coin-wheel'
  g.save(); g.translate(320, 182)
  wings(g, 0, -10, 78, 101, wheel ? C.lilac : gold)
  disk(g, 85, metal(g, 78), C.deep, 4); disk(g, 78, C.indigo, ivory, 2)
  if (wheel) {
    const colors = ['#D87917','#006EA2','#108760','#7443C0','#AB3164','#8B2336']
    PRIZES.forEach((prize, i) => {
      const a = s.angle + i * TAU / 6
      const edge = Array.from({length: 13}, (_, j) => point(a + (j - 6) * TAU / 72, 76))
      polygon(g, [[0,0], ...edge], s.result && i === s.index ? gold : colors[i])
      g.strokeStyle = ivory; g.lineWidth = 1.4; g.stroke()
      const [x,y] = point(a, 51)
      const tag = prize === 'random' ? 'ITEM' : prize === 'swap-coins' ? 'SWAP' : prize === 'warp-top' ? 'WARP' : signed(prize)
      center(g, tag, x, y + 6, typeof prize === 'string' ? 12 : 18)
    })
    polygon(g, [[-14,-93],[14,-93],[0,-63]], gold); g.strokeStyle = C.deep; g.lineWidth = 3; g.stroke()
    jewel(g, 0, -86, 4, C.red); symbol(g, 0, 0, 3, 1.1)
  } else {
    disk(g, 73, gradient(g, 0,-73,0,73, '#142046', '#316591'), '#342345')
    drawRays(g, 0, 0, 62, s.t, {count: 12, alpha: 0.5, color: gold})
    for (let i = 0; i < 60; i++) {
      const a = i * TAU / 60
      polygon(g, [point(a-0.02,70),point(a+0.02,70),point(a,i%5 ? 65 : 52)], i%5 ? C.lilac : ivory)
    }
    for (const [r,w,c] of [[64,23,'#FFC64366'],[64,15,C.gold],[64,7,ivory]]) arc(g,r,s.target-ARC,s.target+ARC,w,c)
    for (const a of [s.target - ARC, s.target + ARC]) jewel(g, ...point(a, 65), 5, gold)
    polygon(g, [point(s.angle,74),point(s.angle+1.54,6),point(s.angle,-19),point(s.angle-1.54,6)], gold)
    g.strokeStyle = C.deep; g.lineWidth = 2; g.stroke(); disk(g, 10, metal(g,10)); disk(g, 5, C.red)
    for (let i = 0; i < 3; i++) {
      const x = 120 + i * 25
      halo(g, x, 42, 21, i < s.hits ? C.gold : C.navy, 1)
      jewel(g, x, 42, 9, i < s.hits ? gold : '#777CB1')
    }
    center(g, `${s.hits} / 3`, 145, 73, 17, ivory)
    if (s.t - s.lastHit < 0.4) arc(g, 86 + 31 * (s.t-s.lastHit), 0, TAU, 3, ivory)
  }
  g.restore()
}

function scales(g, s) {
  const q = s.bet ? s.needle : 0, brass = metal(g, 62)
  g.save(); g.translate(320, 199)
  // 무게에 따라 양쪽 접시가 반대로 움직인다. 금빛 호와 판정은 같은 비율이다.
  for (const side of [-1, 1]) {
    const x = side * 132, y = q * side * 30 - 50
    polygon(g, [[0,-57],[x,y-4],[x,y+4],[0,-43]], brass)
    for (const dx of [-37,37]) polygon(g, [[x-2,y],[x+2,y],[x+dx+1,y+63],[x+dx-1,y+63]], ivory)
    polygon(g, [[x-42,y+60],[x+42,y+60],[x+31,y+74],[x,y+80],[x-31,y+74]], brass)
    symbol(g, x, y+42, side === 1 ? 1 : 3, 0.94)
  }
  polygon(g, [[-42,27],[0,-83],[42,27]], brass)
  card(g,-59,19,118,12,{r: 5, fill: brass, border: C.navy})
  const at = n => -Math.PI / 2 + 1.08 * n
  arc(g, 79, at(-1), at(1), 26, C.deep); arc(g, 79, at(-1), at(1), 21, '#BE4071')
  arc(g, 79, at(-0.32), at(0.32), 21, C.gold); arc(g, 79, at(-0.32), at(0.32), 10, ivory)
  for (let i = -10; i <= 10; i++) {
    const a = at(i/10)
    polygon(g, [point(a-0.014,89),point(a+0.014,89),point(a,82)], ivory)
  }
  polygon(g, [[-7,0],point(at(q),94),[7,0]], C.white); g.lineWidth = 2; g.strokeStyle = C.navy; g.stroke()
  disk(g,14,brass); jewel(g,0,0,7,'#128879'); g.restore()
  if (!s.bet && !s.result) ['Bet 5 coins', 'Pass'].forEach((name,i) => {
    button(g, 194 + i * 132, 238, 120, 32, name, {active: s.index === i, color: C.green, t: s.t, disabled: !i && s.coins < 5})
  })
}

function reels(g, s) {
  const rim = metal(g, 128)
  g.save(); g.translate(320, 181)
  wings(g, 0, 144, 72, gold)
  card(g,-153,-76,306,152,{r: 26, fill: rim, border: C.deep, lineWidth: 4})
  card(g,-144,-67,288,134,{r: 20, top: '#802953', bottom: '#401947', border: ivory})
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 88, pos = s.reel(i), locked = i < s.stops.length
    const active = i === s.stops.length
    card(g,x-40,-54,80,108,{r: 12, border: active ? C.gold : locked ? C.green : C.navy, lineWidth: 4,
      fill: gradient(g,0,-54,0,54,'#6D5985','#EDDAAA',ivory,'#EDDAAA','#6D5985')})
    g.save(); roundRectPath(g, x-38,-52,76,104,10); g.clip?.()
    for (let j = -1; j <= 1; j++) {
      const n = Math.round(pos) + j, y = (n - pos) * 50
      if (!g.clip && Math.abs(y) > 32) continue
      g.save(); g.globalAlpha *= 1 - clamp(Math.abs(y) / 73, 0, 1)
      symbol(g,x,y,mod(n,4),1.22); g.restore()
    }
    g.restore()
    jewel(g, x, 65, 6, locked ? C.green : active ? gold : C.peri)
  }
  for (const side of [-1,1]) polygon(g, [[side*149,-11],[side*125,0],[side*149,11]], gold)
  g.restore()
}

function cue(s) {
  if (s.t < s.ready) return s.id === 'three-chests' ? 'Watch the shuffle…' : s.id === 'oracle-doors' ? 'Watch for the light…' : 'Ready…'
  if (s.brakeAt) return 'Slowing down…'
  if (s.choosing) return s.id === 'scale-bet' && s.coins < 5 ? 'Not enough coins · Pass' : '‹  Choose  ›    ·    Confirm'
  if (s.id === 'clock-strike') return 'Strike on gold!'
  if (s.id === 'coin-wheel') return 'Brake!'
  if (s.id === 'scale-bet') return 'Stop the needle!'
  return `Stop reel ${s.stops.length + 1} of 3`
}

function drawGame(g, s) {
  const [title, rule, bg, tint] = THEMES[s.id], {t, result} = s
  const k = Math.min(easeOut(t / 0.23), result ? easeOut((s.endTime - t) / 0.18) : 1)
  g.save(); g.globalAlpha *= k; g.fillStyle = '#080921BC'; g.fillRect(0,0,640,360); g.restore()
  pop(g, Math.max(0.001, k), 320, 180, () => {
    card(g, 58, 27, 524, 304, {r: 28, border: tint, lineWidth: 3, top: C.indigo, bottom: C.navy})
    g.save(); roundRectPath(g, 64, 33, 512, 292, 23); g.clip?.()
    const image = s.assets?.img?.(`assets/bg/mg/${bg}.png`)
    if (image && g.drawImage) g.drawImage(image, 64,33,512,292)
    g.fillStyle = gradient(g,0,33,0,325,'#0A0B30F7','#16133466','#11103840','#11103188','#09092AF7')
    g.fillRect(64,33,512,292)
    drawRays(g,320,181,260,t,{color: tint, count: 14, alpha: 0.32})
    drawSparkles(g,t,{x: 74,y: 69,w: 485,h: 214},{count: 45,size: 2})
    g.restore()
    wings(g,320,36,122,47,tint)
    pill(g,198,17,244,39,{border: tint, top: C.peri2, lineWidth: 2})
    center(g,title,320,44,22,ivory,222)
    center(g,rule,320,78,14,C.white,454)
    pill(g,76,41,62,22,{border: SEAT[s.seat]})
    center(g,`P${s.seat+1}${s.cpu ? ' CPU' : ''}`,107,57,12,SEAT[s.seat])
    if (s.id === 'clock-strike' || s.id === 'coin-wheel') dial(g,s)
    else if (s.id === 'scale-bet') scales(g,s)
    else if (s.id === 'hermes-slots') reels(g,s)
    else choices(g,s)
    if (result) {
      const payout = result.item ? 'Random item!' : `${signed(result.coinsDelta)} coins`
      const color = result.coinsDelta < 0 ? '#FFA0AC' : gold
      pill(g,143,276,354,39,{border: color, pulse: true, t})
      center(g,`${result.label}    ${payout}`,320,302,19,color,335)
    } else {
      const ready = t >= s.ready && !s.brakeAt
      button(g,199,279,242,36,cue(s),{active: ready, t, color: tint, key: !s.cpu && ready ? KEYCAPS[s.seat].a : null, size: 15})
      const left = 1 - clamp(t / (s.id === 'coin-wheel' ? LIMIT - BRAKE : LIMIT), 0, 1)
      if (left > 0) pill(g,128,318,384 * left,4,{fill: left < 0.25 ? C.red : tint, border: C.navy})
    }
  })
}

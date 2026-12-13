// Character select: 4 seat slots (HUMAN / CPU / OFF), then every seat picks one of the 35 developers.
// Stage 'seats': any keys or the mouse edit seats; START (needs ≥1 human) or WATCH CPUS (all CPU), 1–4 seats on.
// Stage 'pick': humans move their own colour cursor with their own keys, A locks (cheer frame + menu_ok),
// Back key or holding Down while locked cancels (menu_back). CPU seats roll a short "thinking" animation.
import {C, SEAT, POSE, MC_POSE, drawHost, text, card, pill, button, keyCap, drawRays, drawSparkles, gradient, halo, polygon, wings, roundRectPath} from '../ui/draw.mjs'
import {KEY_HELP, KEYCAPS, PC_KEY_HELP, PC_KEYCAPS} from '../ui/input.mjs'
import {Banner} from '../ui/widgets.mjs'
import {BONUS_MODES, DEFAULT_RULES, ROUND_OPTIONS, START_COIN_OPTIONS} from '../engine/engine.mjs'
import {clamp, easeInOut, easeOut, pick, shuffle} from '../ui/util.mjs'

const COLS = 7, ROWS = 5, CELL = 40, STEP = 44
const GX = 140, GY = 76
const RANDOM = -1                       // the Random tile id
const RX = GX + COLS * STEP + 10, RY = GY + 2 * STEP
const MODES = ['human', 'cpu', 'off']
const PLAY_MINUTES = {5: 12, 10: 22, 15: 33, 20: 44}

// 로컬과 LAN에서 같은 화면 좌표로 그리면서 같은 영역을 클릭 판정에 사용한다.
export const RULE_PILLS = [
  {key: 'rounds', options: ROUND_OPTIONS, bounds: [140, 246, 128, 28], label: value => `${value}T ~${PLAY_MINUTES[value]}m`},
  {key: 'bonusStars', options: BONUS_MODES, bounds: [276, 246, 186, 28],
    label: value => `BONUS: ${{classic: 'CLASSIC 3', party: 'PARTY 6', off: 'OFF'}[value]}`},
  {key: 'startCoins', options: START_COIN_OPTIONS, bounds: [470, 246, 142, 28], label: value => `START: ${value}c`},
]
const SEAT_ROWS = [[0, 1, 2, 3], RULE_PILLS.map(p => p.key), [4, 5]]
const SEAT_ORDER = SEAT_ROWS.flat()

export function cycleRule(rules, key) {
  const {options} = RULE_PILLS.find(p => p.key === key)
  return {...rules, [key]: options[(options.indexOf(rules[key]) + 1) % options.length]}
}

export function drawPartyRules(g, rules = DEFAULT_RULES, focus, t, editable = true) {
  card(g, 20, 240, 600, 40, {r: 16, border: C.peri, top: C.indigo, bottom: C.navy})
  text(g, 'PARTY RULES', 80, 264, {size: 13, weight: 900, align: 'center', color: C.marble})
  for (const {key, bounds, label} of RULE_PILLS) {
    const [x, y, w, h] = bounds, active = editable && key === focus
    pill(g, x, y, w, h, {t, pulse: active, border: active ? C.white : editable ? C.lilac : C.dim,
      top: active ? C.white : C.indigo, bottom: active ? C.lilac : C.deep})
    text(g, label(rules[key]), x + w / 2 - (editable ? 5 : 0), y + 19,
      {size: 13, weight: 900, align: 'center', maxWidth: w - (editable ? 36 : 16),
        color: active ? C.deep : C.white, shadow: active ? null : C.deep})
    if (editable) text(g, '›', x + w - 14, y + 20, {size: 20, align: 'center', color: active ? C.navy : C.lilac, shadow: null})
  }
}

export class SelectScene {
  name = 'select'
  constructor(app, {auto = false} = {}) {
    this.app = app
    this.roster = app.roster
    this.t = 0
    this.auto = auto
    this.seats = [0, 1, 2, 3].map(i => ({
      mode: auto ? 'cpu' : i === 0 ? 'human' : 'cpu',
      cell: i * 2,           // cursor cell index (0..34) or RANDOM
      locked: null,          // login
      lockT: 0,
      downHeld: 0,
      think: null,           // CPU roll state
    }))
    this.stage = auto || app.net?.inRoom ? 'pick' : 'seats'
    this.stageAnim = 1
    this.cursor = 0          // 0..3 좌석, 규칙 키, 4 START, 5 WATCH
    if (this.stage === 'seats' && !app.net?.inRoom) app.rules ??= DEFAULT_RULES
    this.banner = null
    this.done = false
    this.enterT = 0
    this.hover = null
    this.focus = 0
    this.zoom = new Map()
    this.net = !auto && app.net?.inRoom ? app.net : null
    this.localSeat = this.net?.seat
    if (this.net) {
      for (const {seat, mode, nickname} of this.net.room.seats) {
        Object.assign(this.seats[seat], {mode: mode === 'open' ? 'cpu' : mode, nickname})
      }
      // 화면 전환 중에 다른 브라우저가 먼저 선택할 수 있으므로 생성 시점부터 듣는다.
      this.off = [
        this.net.on('pick_cursor', ({seat, cell, from}) => {
          const s = this.seats[seat]
          if (from !== this.net.seat && s && !s.locked && (cell === RANDOM || Number.isInteger(cell) && this.roster[cell])) s.cell = cell
        }),
        this.net.on('pick_lock', ({seat, login}) => this.receiveLock(seat, login)),
        this.net.on('seat_cpu_takeover', ({seat}) => {
          this.seats[seat].mode = 'cpu'
          this.seats[seat].pending = false
          const p = this.players?.find(p => p.seat === seat)
          if (p) p.cpu = true
        }),
        this.net.on('enter_board', ({players}) => {
          this.players = players
          this.showReady()
        }),
      ]
    }
    if (auto || this.net) this.beginPick()
  }

  enter() {
    this.syncInput()
    if (this.net) this.app.hp.stage = 'pick'
    this.app.audio.bgm('select'); this.app.audio.prefetch('board')
    // Hover is a visual preview. Only takeTaps() and physical keys can change a seat's pick.
    const canvas = this.app.canvas
    this.preview = e => {
      if (e.pointerType === 'touch') return
      const bounds = canvas.getBoundingClientRect()
      const p = {x: (e.clientX - bounds.left) * 640 / bounds.width, y: (e.clientY - bounds.top) * 360 / bounds.height}
      this.hover = this.stage === 'seats' ? this.hitSeats(p) : this.hitCell(p)
    }
    this.clearPreview = () => { this.hover = null }
    canvas?.addEventListener?.('pointermove', this.preview)
    canvas?.addEventListener?.('pointerleave', this.clearPreview)
  }

  leave() {
    // App.go는 다음 장면의 enter()를 먼저 호출하므로 여기서 좌석을 초기화하지 않는다.
    for (const off of this.off ?? []) off()
    this.app.canvas?.removeEventListener?.('pointermove', this.preview)
    this.app.canvas?.removeEventListener?.('pointerleave', this.clearPreview)
  }

  get on() { return this.seats.filter(s => s.mode !== 'off') }
  get humanSeats() { return this.seats.flatMap((s, i) => s.mode === 'human' ? [i] : []) }

  syncInput() {
    const humans = this.net ? [] : this.humanSeats
    // P1 단독은 solo 별칭, P2~P4 단독과 LAN은 해당 좌석에 개인 PC 키를 연결한다.
    this.app.input.setHumanSeats(humans)
    this.app.input.setLocalSeat(this.net?.seat ?? (humans.length === 1 && humans[0] !== 0 ? humans[0] : null))
  }

  // D1: 1-4 seats; a lone HUMAN (all others OFF) is a valid game.
  get canStart() { return this.on.length >= 1 && this.on.some(s => s.mode === 'human') }
  get canWatch() { return this.on.length >= 1 }

  cycle(i) {
    const s = this.seats[i]
    let next = MODES[(MODES.indexOf(s.mode) + 1) % 3]
    if (next === 'off' && this.on.length <= 1) next = 'human'
    s.mode = next
    this.syncInput()
    this.app.audio.sfx('menu_ok')
  }

  switchStage(stage) {
    if (stage === this.stage) return
    // 이전 패널을 한 번만 보관한다. CPU 타이머와 입력은 즉시 새 단계에서만 처리한다.
    this.previousPanel = this.app.canvas?.cloneNode?.(false)
    if (this.previousPanel) this.drawPanel(this.previousPanel.getContext('2d'))
    this.stage = stage
    this.stageAnim = 0
    this.hover = null
  }

  beginPick() {
    this.switchStage('pick')
    this.focus = this.net?.seat ?? Math.max(0, this.seats.findIndex(s => s.mode === 'human'))
    this.zoom.clear()
    if (!this.net && !this.auto) this.syncInput()
    const rng = this.app.rng
    let stagger = 0.4
    this.seats.forEach((s, i) => {
      s.locked = null
      s.cell = [0, 6, 28, 34][i]
      if (s.mode === 'cpu') { s.think = {t: -stagger, dur: 0.9 + rng() * 0.5, hop: 0}; stagger += 0.35 }
    })
  }

  taken(login, except) { return this.seats.some(s => s !== except && s.mode !== 'off' && s.locked === login) }

  free() { return this.roster.filter(r => !this.taken(r.login)) }

  lock(s, login) {
    if (this.net) {
      if (s.pending) return
      s.pending = this.net.send('pick_lock', {seat: this.seats.indexOf(s), login})
    } else this.receiveLock(this.seats.indexOf(s), login)
  }

  receiveLock(seat, login) {
    const s = this.seats[seat]
    if (!s || s.mode === 'off') return
    s.pending = false
    s.downHeld = 0
    if (login === null) {
      s.locked = null
      this.app.audio.sfx('menu_back')
      return
    }
    // 서버가 중계한 순서가 곧 선착순이다. 실패한 CPU는 다음 프레임에 다시 고른다.
    const cell = this.roster.findIndex(r => r.login === login)
    if (s.locked || cell < 0 || this.taken(login, s)) {
      if (seat === this.net?.seat) this.app.audio.sfx('menu_back')
      return
    }
    s.cell = cell
    s.locked = login
    s.lockT = 0
    this.app.audio.sfx('menu_ok', s.mode === 'cpu' ? {gain: 0.45} : undefined)
  }

  lineup() {
    return this.seats.flatMap((s, seat) => s.mode === 'off' ? [] : [{
      id: s.locked, name: s.nickname || this.roster[s.cell]?.name || s.locked, seat, cpu: s.mode === 'cpu',
    }])
  }

  showReady() {
    this.banner = new Banner('Ready!', {sub: 'To the Olympus Colosseum', hold: 0.9})
    this.app.audio.sfx('start')
  }

  moveCursor(s, dx, dy) {
    this.focus = this.seats.indexOf(s)
    if (s.cell === RANDOM) {
      if (dx < 0) s.cell = 2 * COLS + COLS - 1
      this.app.audio.sfx('menu_move')
      return
    }
    let c = s.cell % COLS, r = Math.floor(s.cell / COLS)
    if (dx > 0 && c === COLS - 1) { s.cell = RANDOM; this.app.audio.sfx('menu_move'); return }
    c = clamp(c + dx, 0, COLS - 1)
    r = (r + dy + ROWS) % ROWS
    s.cell = r * COLS + c
    this.app.audio.sfx('menu_move')
  }

  cellLogin(cell) { return cell === RANDOM ? null : this.roster[cell]?.login }

  update(dt) {
    this.t += dt
    this.enterT += dt
    this.stageAnim = Math.min(1, this.stageAnim + dt / 0.32)
    if (this.stageAnim === 1) this.previousPanel = null
    if (this.app.input.anyKey) this.hover = null
    const inp = this.app.input
    if (this.net && (!this.net.inRoom || this.net.room?.phase === 'board' && !this.banner)) return
    if (this.banner) {
      this.banner.update(dt)
      if (this.banner.done && !this.done) {
        this.done = true
        this.app.startGame(this.players ?? this.lineup())
      }
      return
    }
    if (this.stage === 'seats') return this.updateSeats(dt, inp)
    if (this.sentBoard) return
    const previous = this.net && this.seats.map(s => s.cell)
    this.updatePick(dt, inp)
    if (this.net && !this.sentBoard) this.seats.forEach((s, seat) => {
      if (s.cell !== previous[seat] && !s.pending) this.net.send('pick_cursor', {seat, cell: s.cell})
    })
    const active = this.seats.map((s, i) => s.mode !== 'off' && !s.locked ? i : -1).filter(i => i >= 0)
    const human = active.find(i => this.seats[i].mode === 'human')
    if (!active.includes(this.focus) || this.seats[this.focus].mode !== 'human') this.focus = human ?? active[0] ?? this.focus
    const targets = new Set(active.map(i => this.seats[i].cell))
    if (this.hover !== null) targets.add(this.hover)
    for (let n = RANDOM; n < this.roster.length; n++) {
      const z = (this.zoom.get(n) ?? 0) + (targets.has(n) ? 1 : -1) * dt / 0.16
      this.zoom.set(n, clamp(z, 0, 1))
    }
  }

  updateSeats(dt, inp) {
    if (this.done || this.enterT < 0.3) return
    if (inp.anyPressed('back')) {
      this.done = true
      this.app.audio.sfx('menu_back')
      this.app.startTitle()
      return
    }
    // Taps act by position; takeTaps() also consumes the P1 `a` a tap synthesises (one click = one step).
    for (const tap of inp.takeTaps()) {
      const hit = this.hitSeats(tap)
      if (hit !== null) { this.cursor = hit; this.activateSeatsItem() }
    }
    const dx = inp.anyPressed('left') ? -1 : inp.anyPressed('right') ? 1 : 0
    const dy = inp.anyPressed('up') ? -1 : inp.anyPressed('down') ? 1 : 0
    if (dy) {
      const row = SEAT_ROWS.findIndex(keys => keys.includes(this.cursor))
      const next = SEAT_ROWS[(row + dy + SEAT_ROWS.length) % SEAT_ROWS.length]
      this.cursor = next[Math.min(SEAT_ROWS[row].indexOf(this.cursor), next.length - 1)]
    } else if (dx) {
      this.cursor = SEAT_ORDER[(SEAT_ORDER.indexOf(this.cursor) + dx + SEAT_ORDER.length) % SEAT_ORDER.length]
    }
    if (dx || dy) this.app.audio.sfx('menu_move')
    if (inp.anyPressed('a')) this.activateSeatsItem()
  }

  activateSeatsItem() {
    if (typeof this.cursor === 'string') {
      this.app.rules = cycleRule(this.app.rules, this.cursor)
      this.app.audio.sfx('menu_ok')
      return
    }
    if (this.cursor < 4) return this.cycle(this.cursor)
    if (this.cursor === 4) {
      if (!this.canStart) { this.app.audio.sfx('menu_back'); return }
      this.app.audio.sfx('menu_ok')
      this.beginPick()
      return
    }
    if (!this.canWatch) { this.app.audio.sfx('menu_back'); return }
    for (const s of this.on) s.mode = 'cpu'
    this.app.audio.sfx('menu_ok')
    this.beginPick()
  }

  hitSeats({x, y}) {
    for (let i = 0; i < 4; i += 1) if (x >= 8 + i * 158 && x < 8 + i * 158 + 150 && y >= 6 && y < 62) return i
    for (const {key, bounds: [left, top, w, h]} of RULE_PILLS) {
      if (x >= left && x < left + w && y >= top && y < top + h) return key
    }
    if (y >= 318 && y < 344) { if (x >= 190 && x < 310) return 4; if (x >= 330 && x < 450) return 5 }
    return null
  }

  updatePick(dt, inp) {
    const humans = this.seats.map((s, i) => ({s, i})).filter(({s, i}) => s.mode === 'human' && (!this.net || i === this.net.seat))
    for (const s of this.on) if (s.locked) s.lockT += dt
    // 온라인에서는 어느 키 묶음이든 이 브라우저의 좌석 하나만 조작한다.
    for (const tap of inp.takeTaps()) {
      const cell = this.hitCell(tap)
      const who = humans.find(({s}) => !s.locked && !s.pending)
      if (cell === null) {
        if (tap.y < 62) {
          const i = Math.floor((tap.x - 8) / 158)
          const s = humans.find(h => h.i === i)?.s
          if (s?.locked) this.lock(s, null)
        }
        continue
      }
      if (!who) continue
      this.focus = who.i
      if (who.s.cell === cell) this.tryLock(who.s)
      else { who.s.cell = cell; this.app.audio.sfx('menu_move') }
    }
    for (const {s, i} of humans) {
      if (s.pending) continue
      const pressed = k => inp.pressed(i, k)
      if (s.locked) {
        s.downHeld = inp.down(i, 'down') ? s.downHeld + dt : 0
        if (pressed('back') || s.downHeld > 0.5) this.lock(s, null)
        continue
      }
      if (pressed('left')) this.moveCursor(s, -1, 0)
      if (pressed('right')) this.moveCursor(s, 1, 0)
      if (pressed('up')) this.moveCursor(s, 0, -1)
      if (pressed('down')) this.moveCursor(s, 0, 1)
      if (inp.take(i, 'a')) this.tryLock(s)
      if (pressed('back')) {
        this.app.audio.sfx('menu_back')
        if (this.net) { this.app.leaveRoom(); return }
        if (i === humans[0].i && !humans.some(h => h.s.locked)) {
          this.switchStage('seats'); this.enterT = 0; return
        }
      }
    }
    // CPU 커서와 확정 입력은 방장 한 명만 보낸다.
    const rng = this.app.rng
    for (const s of this.seats) {
      if (s.mode !== 'cpu' || s.locked || s.pending || (this.net && !this.net.isHost)) continue
      const th = s.think ?? (s.think = {t: 0, dur: 1, hop: 0})
      th.t += dt
      if (th.t < 0) continue
      th.hop -= dt
      if (th.hop <= 0) {
        th.hop = 0.09 + th.t * 0.05
        s.cell = Math.floor(rng() * this.roster.length)
      }
      if (th.t >= th.dur) {
        const options = this.free()
        const choice = pick(options, rng)
        s.cell = this.roster.indexOf(choice)
        this.lock(s, choice.login)
      }
    }
    const on = this.on
    if (on.length && on.every(s => s.locked && !s.pending && s.lockT > 0.5)) {
      if (!this.net) this.showReady()
      else if (this.net.isHost) this.sentBoard = this.net.send('enter_board', {players: this.lineup()})
    }
  }

  tryLock(s) {
    if (s.cell === RANDOM) {
      const options = shuffle(this.free(), this.app.rng)
      if (!options.length) return
      s.cell = this.roster.indexOf(options[0])
      this.lock(s, options[0].login)
      return
    }
    const login = this.cellLogin(s.cell)
    if (!login || this.taken(login, s)) { this.app.audio.sfx('menu_back'); return }
    this.lock(s, login)
  }

  hitCell({x, y}) {
    if (x >= RX && x < RX + CELL && y >= RY && y < RY + CELL) return RANDOM
    const c = Math.floor((x - GX) / STEP), r = Math.floor((y - GY) / STEP)
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null
    if ((x - GX) % STEP >= CELL || (y - GY) % STEP >= CELL) return null
    return r * COLS + c
  }

  // ---------- drawing ----------
  draw(g) {
    const bg = this.app.assets.img('assets/bg/select.png')
    if (bg) g.drawImage(bg, 0, 0)
    g.fillStyle = gradient(g, 0, 0, 0, 360, '#0D0D2477', '#17174048', '#0D0D24ED')
    g.fillRect(0, 0, 640, 360)
    drawRays(g, 320, 50, 420, this.t, {alpha: 0.1})
    drawSparkles(g, this.t, {y: 60, h: 232}, {count: 48})
    // 두 패널의 글자가 같은 자리에 겹치기 전에 이전 패널부터 물러난다.
    const dx = this.stage === 'pick' ? 24 : -24
    const k = easeInOut((this.stageAnim - 0.16) / 0.84)
    if (this.previousPanel && this.stageAnim < 0.6) {
      const out = easeInOut(this.stageAnim / 0.6)
      g.save(); g.globalAlpha *= 1 - out
      g.drawImage(this.previousPanel, Math.round(-dx * out), 0)
      g.restore()
    }
    g.save(); g.globalAlpha *= k; g.translate(Math.round(dx * (1 - k)), 0)
    this.drawPanel(g)
    g.restore()
    this.banner?.draw(g)
  }

  drawPanel(g) {
    g.imageSmoothingEnabled = false
    if (this.stage === 'seats') this.drawStage(g)
    else { this.drawGrid(g); this.drawPreview(g) }
    this.drawSeats(g)
    this.drawBottom(g)
  }

  drawSeats(g) {
    const picking = this.stage === 'pick'
    const shared = !picking && this.humanSeats.length > 1
    this.seats.forEach((s, i) => {
      const x = 8 + i * 158, y = 6
      const off = s.mode === 'off'
      const sel = picking ? !off && !s.locked && s.mode === 'human' : (this.hover ?? this.cursor) === i
      const color = SEAT[i], tint = off ? C.dim : color
      const dev = picking && !off ? this.roster[s.cell] : null
      const label = this.localSeat === i ? 'YOU' : s.mode.toUpperCase()
      card(g, x, y, 150, 56, {r: 15, border: sel ? C.marble : tint, glow: sel ? 0.55 + 0.3 * Math.sin(5 * this.t) : 0,
        top: off ? C.navy : C.indigo, bottom: C.deep, lineWidth: sel ? 2 : 1})
      halo(g, x + 24, y + 22, 42, tint, sel ? 0.42 : 0.18, 25)
      if (dev) {
        this.app.sprites.draw(g, dev.login, s.locked && s.lockT < 0.45 ? POSE.CHEER : POSE.IDLE, x + 25, y + 49, 0.43,
          {outline: tint, outlineW: 1})
      } else {
        text(g, `P${i + 1}`, x + 24, y + 35, {size: 21, weight: 900, align: 'center', color: off ? C.lilac : C.white})
      }
      const badge = dev ? `P${i + 1}  ${s.locked ? 'READY' : label}` : label
      const w = dev ? 80 : 70
      pill(g, x + 49, y + 7, w, 16, {color: tint, fill: tint, gloss: false})
      text(g, badge, x + 49 + w / 2, y + 19, {size: 10, color: off ? C.white : C.deep, shadow: null, align: 'center', maxWidth: w - 4})
      const keys = shared ? KEY_HELP[i] : PC_KEY_HELP
      const line = off ? (picking ? 'Not playing' : 'Tap to join') : !picking ? (s.mode === 'human' ? keys : 'Computer') : dev?.name ?? 'Random'
      text(g, s.nickname || line, x + 49, y + 41, {size: 11, color: off ? C.lilac : C.white, maxWidth: 94})
      if (sel && !picking) polygon(g, [[x + 66, 59], [x + 84, 59], [x + 75, 69]], C.marble)
    })
  }

  drawStage(g) {
    const t = this.t
    const active = this.hover ?? this.cursor
    halo(g, 320, 88, 196, C.deep, 0.85, 46)
    wings(g, 320, 90, 102, 44)
    text(g, 'Choose players', 320, 96, {size: 23, weight: 900, color: C.white, align: 'center', outline: C.navy})
    const preview = ['teknium1', 'kshitijk4poor', 'BearHuddleston', 'helix4u']
    this.seats.forEach((s, i) => {
      const x = 83 + i * 158, off = s.mode === 'off', sel = active === i
      const color = off ? C.dim : SEAT[i]
      const wave = Math.sin(3 * t + i * 1.8)
      const feet = 221
      const light = gradient(g, x, 130, x, feet, 'transparent', color)
      g.save(); g.globalAlpha *= sel ? 0.47 : 0.22
      polygon(g, [[x - 23, 130], [x + 23, 130], [x + 56, feet], [x - 56, feet]], light)
      g.restore()
      halo(g, x, feet, 78, color, 0.9, 25)
      pill(g, x - 54, feet - 8, 108, 17, {border: color, top: C.navy, bottom: C.indigo, pulse: sel, t})
      halo(g, x, feet - 1, 49, color, 0.85, 7)
      if (off) {
        text(g, '+', x, feet - 29, {size: 38, color: C.marble, align: 'center', outline: C.navy})
        return
      }
      const frame = sel && t % 3 < 0.4 ? 3 : 0
      this.app.sprites.draw(g, preview[i], frame, x, feet - 3 + wave * 2 - (frame ? 5 : 0), sel ? 1.04 : 0.91,
        {outline: color, outlineW: sel ? 3 : 2, flip: i > 1})
    })
  }

  drawGrid(g) {
    const cells = [RANDOM, ...this.roster.keys()]
    // Curved portrait niches; paint magnified cursors last so their rims stay legible.
    cells.sort((a, b) => (this.zoom.get(a) ?? 0) - (this.zoom.get(b) ?? 0))
    for (const n of cells) {
      const random = n === RANDOM
      const x = (random ? RX : GX + n % COLS * STEP) + CELL / 2
      const y = (random ? RY : GY + Math.floor(n / COLS) * STEP) + CELL / 2
      const seats = this.seats.flatMap((s, i) => s.mode !== 'off' && s.cell === n ? [i] : [])
      const owner = seats.find(i => this.seats[i].locked)
      const color = SEAT[owner ?? seats[0]] ?? (this.hover === n ? C.marble : C.lilac)
      const z = easeOut(this.zoom.get(n) ?? 0)
      const d = 19 + 3 * z
      if (z) halo(g, x, y, 36, color, 0.85 * z)
      roundRectPath(g, x - d, y - d, 2 * d, 2 * d, random ? d : 13)
      g.fillStyle = gradient(g, x, y - d, x, y + d, random ? C.peri2 : C.indigo, C.deep)
      g.fill?.(); g.lineWidth = seats.length || this.hover === n ? 2 : 1
      g.strokeStyle = seats.length || this.hover === n || random ? color : '#B2B2FF99'; g.stroke?.()
      if (random) {
        text(g, '?', x, y + 8, {size: 24, color: C.white, align: 'center'})
        text(g, 'Random', x, y + 35, {size: 10, color: C.white, align: 'center', outline: C.deep})
      } else {
        const login = this.roster[n].login
        const frame = owner !== undefined ? (this.seats[owner].lockT < 0.55 ? POSE.CHEER : POSE.IDLE)
          : z ? POSE.WALK_L + Math.floor(this.t * 5) % 2 : POSE.IDLE
        this.app.sprites.draw(g, login, frame, x, y + d - 2, (2 * d - 5) / Math.max(40, this.app.sprites.height(login, 1)))
      }
      seats.forEach((i, j) => {
        const xx = x + (j % 2 ? 6 : -22), yy = y + (j < 2 ? -22 : 10)
        pill(g, xx, yy, 17, 11, {color: this.seats[i].locked ? C.white : C.deep, fill: SEAT[i], gloss: false})
        text(g, `P${i + 1}`, xx + 8, yy + 8, {size: 8, color: C.deep, align: 'center', shadow: null})
      })
    }
  }

  drawPreview(g) {
    const seat = this.seats[this.focus], tint = SEAT[this.focus]
    const dev = this.roster[this.hover ?? seat.cell]
    const x = 68, t = this.t
    halo(g, x, 169, 78, tint, 0.68)
    drawRays(g, x, 168, 96, t, {count: 12, alpha: 0.27})
    halo(g, x, 226, 62, C.deep, 1, 11)
    if (dev) {
      this.app.sprites.draw(g, dev.login, seat.locked === dev.login ? POSE.CHEER : POSE.IDLE, x, 224 + Math.sin(t * 3) * 2, 1.04, {outline: tint})
    } else text(g, '?', x, 197, {size: 65, align: 'center', color: C.marble, outline: C.deep})
    card(g, 7, 235, 122, 43, {r: 16, color: tint})
    text(g, dev?.name ?? 'Random', x, 252, {size: 12, color: C.white, align: 'center', maxWidth: 110})
    text(g, dev ? `@${dev.login}` : 'Surprise me!', x, 268, {size: 10, mono: true, color: C.lilac, align: 'center', maxWidth: 110})
    const ready = this.on.filter(s => s.locked).length
    const right = 563
    halo(g, right, 185, 72, C.deep, 0.95, 120)
    const pose = ready === this.on.length || this.on.some(s => s.locked && s.lockT < 0.55) ? MC_POSE.CLAP : MC_POSE.TALK
    drawHost(this.app.sprites, g, pose, right, 190 + 2 * Math.sin(t * 3), 0.73, {outline: C.marble, outlineW: 1})
    pill(g, right - 45, 199, 90, 21, {color: C.lilac})
    text(g, `${ready} / ${this.on.length} ready`, right, 214, {size: 11, align: 'center', color: C.white})
    const thinking = this.on.some(s => s.mode === 'cpu' && !s.locked)
    if (thinking) text(g, 'CPU picking…', right, 239, {size: 10, color: C.white, align: 'center', outline: C.deep})
  }

  drawBottom(g) {
    if (this.stage === 'seats') {
      const cursor = this.hover ?? this.cursor
      drawPartyRules(g, this.app.rules, cursor, this.t)
      const help = this.canStart ? 'Arrows to move  ·  C or click to change seats and rules' : 'Add a human to start, or watch the CPUs play.'
      text(g, help, 320, 300, {size: 12, align: 'center', color: C.white, outline: C.deep})
      button(g, 190, 318, 120, 26, 'START', {active: typeof cursor === 'number' && cursor <= 4 && this.canStart, disabled: !this.canStart, t: this.t})
      button(g, 330, 318, 120, 26, 'WATCH CPUS', {active: cursor === 5, disabled: !this.canWatch, t: this.t, pulse: true})
      if (cursor === 4 || cursor === 5) {
        const x = cursor === 4 ? 250 : 390
        polygon(g, [[x - 5, 307], [x + 5, 307], [x, 313]], C.marble)
      }
      return
    }
    const humans = this.net ? [this.localSeat ?? this.focus] : this.humanSeats
    if (humans.length) {
      humans.forEach((i, j) => {
        const x = 320 + (j - (humans.length - 1) / 2) * 149
        const {move, a, b} = humans.length === 1 ? PC_KEYCAPS : KEYCAPS[i]
        text(g, `P${i + 1}`, x - 52, 320, {size: 11, color: SEAT[i], align: 'right', outline: C.deep})
        ;[...move, a, b].forEach((key, k) => keyCap(g, key, x - 47 + k * 18 + (k >= 4 ? 5 : 0), 307,
          k === 4 ? SEAT[i] : C.lilac, {w: 16, h: 18}))
      })
      const keys = humans.length === 1 ? `${PC_KEY_HELP}    ·    ` : ''
      text(g, `${keys}Move  ·  Pick  ·  Cancel    /    Click to preview, click again to pick.`, 320, 345,
        {size: 11, color: C.marble, align: 'center', outline: C.deep})
    } else text(g, 'Choosing the lineup…', 320, 330, {size: 14, align: 'center', color: C.white})
  }
}

export {RANDOM, easeOut}

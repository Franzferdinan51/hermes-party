// Character select: 4 seat slots (HUMAN / CPU / OFF), then every seat picks one of the 35 developers.
// Stage 'seats': any keys or the mouse edit seats; START (needs ≥1 human) or WATCH CPUS (all CPU), ≥2 seats on.
// Stage 'pick': humans move their own colour cursor with their own keys, A locks (jump frame + menu_ok),
// Back key or holding Down while locked cancels (menu_back). CPU seats roll a short "thinking" animation.
import {C, SEAT, nine, text, measure} from '../ui/draw.mjs'
import {KEY_HELP} from '../ui/input.mjs'
import {Banner} from '../ui/widgets.mjs'
import {clamp, easeOut, pick, shuffle} from '../ui/util.mjs'

const COLS = 7, ROWS = 5, CELL = 40, STEP = 44
const GX = 140, GY = 76
const RANDOM = -1                       // the Random tile id
const RX = GX + COLS * STEP + 10, RY = GY + 2 * STEP
const MODES = ['human', 'cpu', 'off']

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
    this.stage = auto ? 'pick' : 'seats'
    this.cursor = 0          // seats-stage cursor: 0..3 seats, 4 START, 5 WATCH
    this.banner = null
    this.readyT = 0
    this.done = false
    this.enterT = 0
    if (auto) this.beginPick()
  }

  enter() { this.app.audio.bgm('select'); this.app.audio.prefetch('board') }

  get on() { return this.seats.filter(s => s.mode !== 'off') }
  // D1: 1-4 seats; a lone HUMAN (all others OFF) is a valid game.
  get canStart() { return this.on.length >= 1 && this.on.some(s => s.mode === 'human') }
  get canWatch() { return this.on.length >= 1 }

  cycle(i) {
    const s = this.seats[i]
    let next = MODES[(MODES.indexOf(s.mode) + 1) % 3]
    if (next === 'off' && this.on.length <= 1) next = 'human'
    s.mode = next
    this.app.audio.sfx('menu_ok')
  }

  beginPick() {
    this.stage = 'pick'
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
    s.locked = login
    s.lockT = 0
    this.app.audio.sfx('menu_ok')
  }

  moveCursor(s, dx, dy) {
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
    const inp = this.app.input
    if (this.banner) {
      this.banner.update(dt)
      if (this.banner.done && !this.done) {
        this.done = true
        const players = this.seats.map((s, i) => ({s, i})).filter(({s}) => s.mode !== 'off').map(({s, i}) => ({
          id: s.locked, name: this.roster.find(r => r.login === s.locked)?.name ?? s.locked, seat: i, cpu: s.mode === 'cpu',
        }))
        this.app.startGame(players)
      }
      return
    }
    if (this.stage === 'seats') return this.updateSeats(dt, inp)
    this.updatePick(dt, inp)
  }

  updateSeats(dt, inp) {
    if (this.enterT < 0.3) return
    // Taps act by position; takeTaps() also consumes the P1 `a` a tap synthesises (one click = one step).
    for (const tap of inp.takeTaps()) {
      const hit = this.hitSeats(tap)
      if (hit !== null) { this.cursor = hit; this.activateSeatsItem() }
    }
    if (inp.anyPressed('left') || inp.anyPressed('up')) { this.cursor = (this.cursor + 5) % 6; this.app.audio.sfx('menu_move') }
    if (inp.anyPressed('right') || inp.anyPressed('down')) { this.cursor = (this.cursor + 1) % 6; this.app.audio.sfx('menu_move') }
    if (inp.anyPressed('a')) this.activateSeatsItem()
    if (inp.anyPressed('back')) { this.app.audio.sfx('menu_back') }
  }

  activateSeatsItem() {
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
    if (y >= 318 && y < 344) { if (x >= 190 && x < 310) return 4; if (x >= 330 && x < 450) return 5 }
    return null
  }

  updatePick(dt, inp) {
    const humans = this.seats.map((s, i) => ({s, i})).filter(({s}) => s.mode === 'human')
    // Mouse: tap a cell -> first unlocked human (P1 first) moves there; tapping the hovered cell locks it.
    for (const tap of inp.takeTaps()) {
      const cell = this.hitCell(tap)
      const who = humans.find(({s}) => !s.locked)
      if (cell === null) {
        if (tap.y < 62) {
          // tapping a locked human seat card unlocks it
          const i = Math.floor((tap.x - 8) / 158)
          const s = this.seats[i]
          if (s && s.mode === 'human' && s.locked) { s.locked = null; this.app.audio.sfx('menu_back') }
        }
        continue
      }
      if (!who) continue
      if (who.s.cell === cell) this.tryLock(who.s)
      else { who.s.cell = cell; this.app.audio.sfx('menu_move') }
    }
    for (const {s, i} of humans) {
      if (s.locked) {
        s.lockT += dt
        s.downHeld = inp.down(i, 'down') ? s.downHeld + dt : 0
        if (inp.pressed(i, 'back') || s.downHeld > 0.5) { s.locked = null; s.downHeld = 0; this.app.audio.sfx('menu_back') }
        continue
      }
      if (inp.pressed(i, 'left')) this.moveCursor(s, -1, 0)
      if (inp.pressed(i, 'right')) this.moveCursor(s, 1, 0)
      if (inp.pressed(i, 'up')) this.moveCursor(s, 0, -1)
      if (inp.pressed(i, 'down')) this.moveCursor(s, 0, 1)
      if (inp.take(i, 'a')) this.tryLock(s)
      if (inp.pressed(i, 'back')) {
        this.app.audio.sfx('menu_back')
        if (i === humans[0].i && !this.seats.some(o => o.locked)) { this.stage = 'seats'; this.enterT = 0 }
      }
    }
    // CPU thinking rolls.
    const rng = this.app.rng
    for (const s of this.seats) {
      if (s.mode !== 'cpu') continue
      if (s.locked) { s.lockT += dt; continue }
      const th = s.think ?? (s.think = {t: 0, dur: 1, hop: 0})
      th.t += dt
      if (th.t < 0) continue
      th.hop -= dt
      if (th.hop <= 0) {
        th.hop = 0.09 + th.t * 0.05
        s.cell = Math.floor(rng() * this.roster.length)
        this.app.audio.sfx('menu_move')
      }
      if (th.t >= th.dur) {
        const options = this.free()
        const choice = pick(options, rng)
        s.cell = this.roster.indexOf(choice)
        this.lock(s, choice.login)
      }
    }
    for (const s of this.seats) if (s.locked && s.mode === 'human') s.lockT += 0
    const on = this.on
    if (on.length >= 1 && on.every(s => s.locked) && on.every(s => s.lockT > 0.5)) {
      this.banner = new Banner('Ready!', {sub: 'To the Olympus Colosseum', hold: 0.9})
      this.app.audio.sfx('start')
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
    const app = this.app
    const bg = app.assets.img('assets/bg/select.png')
    if (bg) g.drawImage(bg, 0, 0)
    g.fillStyle = 'rgba(13,13,36,0.45)'
    g.fillRect(0, 0, 640, 360)
    this.drawSeats(g)
    const k = this.stage === 'pick' ? 1 : 0.35
    g.save()
    g.globalAlpha = k
    this.drawGrid(g)
    g.restore()
    this.drawBottom(g)
    this.banner?.draw(g)
  }

  drawSeats(g) {
    const app = this.app
    const frame = app.assets.img('assets/ui/frame.png')
    this.seats.forEach((s, i) => {
      const x = 8 + i * 158, y = 6
      const sel = this.stage === 'seats' && this.cursor === i
      const off = s.mode === 'off'
      g.save()
      if (off) g.globalAlpha = 0.5
      nine(g, frame, x, y, 150, 56)
      g.fillStyle = SEAT[i]
      g.fillRect(x + 6, y + 6, 3, 44)
      text(g, `P${i + 1}`, x + 14, y + 17, {size: 12, color: SEAT[i]})
      const label = s.mode.toUpperCase()
      text(g, label, x + 38, y + 17, {size: 11, color: off ? C.dim : C.white})
      if (s.mode === 'human') text(g, KEY_HELP[i], x + 142, y + 17, {size: 8, color: C.peri, align: 'right'})
      const login = s.locked ?? (this.stage === 'pick' && !off ? this.cellLogin(s.cell) : null)
      if (login) {
        const r = app.roster.find(e => e.login === login)
        app.sprites.head(g, login, x + 12, y + 22, 26)
        text(g, fit(g, r?.name ?? login, 100, 10), x + 42, y + 33, {size: 10, color: s.locked ? C.white : C.text})
        text(g, fit(g, r?.role ?? '', 100, 8, 'normal'), x + 42, y + 46, {size: 8, weight: 'normal', color: C.peri})
        if (s.locked) text(g, 'OK!', x + 142, y + 47, {size: 10, color: SEAT[i], align: 'right'})
      } else if (s.cell === RANDOM && this.stage === 'pick' && !off) {
        text(g, 'Random', x + 42, y + 38, {size: 10, color: C.text})
      } else if (this.stage === 'seats') {
        text(g, off ? 'press A to join' : s.mode === 'cpu' ? 'computer player' : 'local player', x + 14, y + 40, {size: 9, weight: 'normal', color: C.text})
      }
      g.restore()
      if (sel) {
        const p = 0.5 + 0.5 * Math.sin(this.t * 8)
        g.strokeStyle = C.white
        g.globalAlpha = 0.6 + 0.4 * p
        g.lineWidth = 2
        g.strokeRect(x - 1, y - 1, 152, 58)
        g.globalAlpha = 1
      }
    })
  }

  drawGrid(g) {
    const app = this.app
    const hovered = new Map()
    this.seats.forEach((s, i) => { if (s.mode !== 'off' && this.stage === 'pick') hovered.set(s.cell, [...(hovered.get(s.cell) ?? []), i]) })
    const cells = this.roster.map((r, n) => ({n, r}))
    // Normal cells first, hovered on top.
    const order = [...cells.filter(c => !hovered.has(c.n)), ...cells.filter(c => hovered.has(c.n))]
    for (const {n, r} of order) {
      const cx = GX + (n % COLS) * STEP, cy = GY + Math.floor(n / COLS) * STEP
      const hov = hovered.get(n)
      const owner = this.seats.findIndex(s => s.mode !== 'off' && s.locked === r.login)
      const scale = hov ? 1.25 : 1
      const size = Math.round(CELL * scale)
      const x = Math.round(cx + CELL / 2 - size / 2), y = Math.round(cy + CELL / 2 - size / 2)
      g.fillStyle = owner >= 0 ? '#22224A' : C.deep
      g.fillRect(x, y, size, size)
      g.fillStyle = hov ? SEAT[hov[0]] : '#3A3A66'
      g.fillRect(x, y + size - 2, size, 2)
      g.save()
      g.beginPath(); g.rect(x, y, size, size); g.clip()
      const locked = owner >= 0 ? this.seats[owner] : null
      const frame = locked && locked.lockT < 0.6 ? 3 : hov && !locked ? 1 + (Math.floor(this.t * 6) % 2) : 0
      const sc = (size - 4) / Math.max(40, app.sprites.height(r.login, 1))
      app.sprites.draw(g, r.login, frame, x + size / 2, y + size - 2, sc, {alpha: owner >= 0 && !hov ? 0.45 : 1})
      g.restore()
      if (owner >= 0) {
        g.fillStyle = SEAT[owner]
        g.fillRect(x, y, 14, 10)
        text(g, `P${owner + 1}`, x + 1, y + 8, {size: 7, color: C.deep, shadow: null})
      }
      if (hov) {
        hov.forEach((i, k) => {
          g.strokeStyle = SEAT[i]
          g.lineWidth = 2
          const d = k * 3
          g.strokeRect(x - 1 - d, y - 1 - d, size + 2 + 2 * d, size + 2 + 2 * d)
          text(g, `P${i + 1}`, x + size - 1 - k * 13, y - 3 - d, {size: 8, color: SEAT[i], align: 'right'})
        })
      }
    }
    // Random tile.
    const hovR = hovered.get(RANDOM)
    const size = hovR ? 50 : CELL
    const x = RX + CELL / 2 - size / 2, y = RY + CELL / 2 - size / 2
    g.fillStyle = C.navy
    g.fillRect(x, y, size, size)
    text(g, '?', x + size / 2, y + size / 2 + 8, {size: 22, color: C.peri, align: 'center'})
    text(g, 'Random', x + size / 2, y + size + 10, {size: 8, color: C.text, align: 'center'})
    if (hovR) hovR.forEach((i, k) => { g.strokeStyle = SEAT[i]; g.lineWidth = 2; g.strokeRect(x - 1 - k * 3, y - 1 - k * 3, size + 2 + k * 6, size + 2 + k * 6) })
  }

  drawBottom(g) {
    if (this.stage === 'seats') {
      const items = [['START', this.canStart], ['WATCH CPUS', this.canWatch]]
      items.forEach(([label, ok], k) => {
        const x = 190 + k * 140, y = 318
        const sel = this.cursor === 4 + k
        g.fillStyle = sel ? C.peri : C.navy
        g.fillRect(x, y, 120, 26)
        g.strokeStyle = ok ? C.peri : C.dim
        g.lineWidth = 1
        g.strokeRect(x + 0.5, y + 0.5, 119, 25)
        text(g, label, x + 60, y + 17, {size: 11, color: sel ? C.deep : ok ? C.white : C.dim, align: 'center', shadow: sel ? null : C.deep})
      })
      text(g, 'Choose players: A toggles HUMAN / CPU / OFF  ·  1-4 seats  ·  START needs a human', 320, 306, {size: 9, weight: 'normal', color: C.text, align: 'center'})
      return
    }
    text(g, 'Your keys: move · A: pick · Back / hold Down: cancel · Click: move, click again: pick', 300, 316, {size: 9, weight: 'normal', color: C.text, align: 'center'})
    const cpu = this.seats.filter(s => s.mode === 'cpu' && !s.locked).length
    if (cpu) text(g, 'CPUs are thinking…', 320, 334, {size: 9, color: C.peri, align: 'center', alpha: 0.6 + 0.4 * Math.sin(this.t * 6)})
  }
}

function fit(g, s, w, size, weight = 'bold') {
  if (measure(g, s, size, {weight}) <= w) return s
  let t = s
  while (t.length > 1 && measure(g, `${t}…`, size, {weight}) > w) t = t.slice(0, -1)
  return `${t}…`
}

export {RANDOM, easeOut}

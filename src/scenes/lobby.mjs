import {C, FONT, SEAT, MC_POSE, drawHost, button, card, drawRays, drawSparkles, gradient, halo, pill, polygon, text, wings} from '../ui/draw.mjs'
import {PC_KEY_HELP} from '../ui/input.mjs'
import {clamp, easeInOut, rngFrom} from '../ui/util.mjs'
import {RULE_PILLS, cycleRule, drawPartyRules} from './select.mjs'

const HOLD = 1.5
const MODES = ['open', 'cpu', 'off']
const center = seat => 92 + 152 * seat
const action = [399, 289, 215, 40], edit = [166, 292, 139, 34], exit = [26, 292, 116, 34], copy = [500, 42, 104, 31]
const contains = (p, [x, y, w, h]) => p.x >= x && p.x < x + w && p.y >= y && p.y < y + h

export class LobbyScene {
  name = 'lobby'
  constructor(app, origin = globalThis.location?.origin) {
    this.app = app
    this.net = app.net
    this.seat = app.net.seat // 퇴장 페이드 도중 소켓이 닫혀도 좌석 표시는 유지한다.
    this.origin = this.url = origin
    this.room = app.net.room
    this.stage = 'lobby'
    this.loadAnim = 0
    this.t = 0
    this.focus = 'action'
  }

  enter() {
    this.app.input.setHumanSeats([])
    this.app.input.setLocalSeat(this.net.seat)
    this.app.hp.stage = 'lobby'
    this.app.audio.bgm('select')
    this.off = [
      this.net.on('room_state', ({room}) => {
        this.room = room
        if (this.pendingRules && RULE_PILLS.every(({key}) => room.rules[key] === this.pendingRules[key])) {
          this.pendingRules = null
        }
      }),
      this.net.on('match_loading', () => this.load()),
      this.net.on('enter_pick', () => { this.pick = true; this.advance() }),
      this.net.on('error', ({code}) => {
        if (code === 'INVALID_RULES') this.pendingRules = null
        this.starting = false; this.note(code.replaceAll('_', ' '))
      }),
    ]
    // 방 승계 직후나 화면 전환 도중 수신한 상태도 놓치지 않는다.
    this.room = this.net.room ?? this.room
    if (this.room.phase !== 'lobby') {
      this.pick = this.room.phase === 'pick'
      this.load()
    }
    this.lanURL()
  }

  async lanURL() {
    // 다른 서버로 참가했다면 해당 주소가 이미 접속 가능한 주소다. 교차 출처 조회는 필요 없다.
    if (!this.origin || (globalThis.location && this.origin !== location.origin)) return
    try {
      const res = await fetch(`${this.origin}/api/info`)
      if (!res.ok) return
      const {lanUrls} = await res.json()
      this.url = lanUrls.includes(this.origin) ? this.origin : lanUrls[0] ?? this.origin
    } catch { /* 정적 호스팅에서는 접속 주소를 그대로 보여 준다. */ }
  }

  leave() {
    this.stopEditing()
    for (const off of this.off) off()
  }

  note(msg) { this.message = msg; this.until = this.t + 2 }

  get inviteLink() { return `${this.url}/?join=${this.room.code}` }

  async copy() {
    const link = this.inviteLink
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link)
      else {
        // LAN의 일반 HTTP 페이지는 Clipboard API가 없을 수 있다.
        const field = document.createElement('textarea')
        field.value = link
        field.style.cssText = 'position:fixed;left:-1000px'
        document.body.append(field)
        field.select()
        try { if (!document.execCommand('copy')) throw new Error('copy') } finally { field.remove() }
      }
      this.note('Invite link copied!')
    } catch { this.note(`Copy this link: ${link}`) }
  }

  rename(value) {
    const name = value.trim()
    if (name && name !== this.lastSent && this.room.phase === 'lobby') {
      this.net.setNickname(name)
      this.lastSent = name
    }
  }

  editName() {
    if (this.field) return
    const field = this.field = document.createElement('input')
    field.setAttribute('aria-label', 'Nickname')
    field.name = 'nickname'; field.autocomplete = 'nickname'; field.maxLength = 16
    field.value = this.lastSent = this.room.seats[this.net.seat].nickname
    field.style.cssText = `position:fixed;box-sizing:border-box;color:${C.navy};background:${C.marble};
      border:2px solid ${C.peri};border-radius:9px;outline:2px solid ${C.white};text-align:center;font-family:${FONT};font-weight:bold`
    this.position = () => {
      const r = this.app.canvas.getBoundingClientRect(), k = r.width / 640
      const w = Math.max(126, 126 * k)
      const x = Math.max(2, Math.min(innerWidth - w - 2, r.left + center(this.net.seat) * k - w / 2))
      Object.assign(field.style, {left: `${x}px`, top: `${r.top + 151 * k}px`, width: `${w}px`,
        fontSize: `${Math.max(14, 13 * k)}px`, height: `${Math.max(26, 27 * k)}px`})
    }
    this.position(); addEventListener('resize', this.position)
    field.oninput = e => { if (!e.isComposing) this.rename(field.value) }
    field.oncompositionend = () => this.rename(field.value)
    field.onpointerdown = e => e.stopPropagation()
    field.onkeydown = e => {
      e.stopPropagation()
      if (!e.isComposing && e.keyCode !== 229 && ['Escape', 'Enter'].includes(e.key)) field.blur()
    }
    field.onblur = () => this.stopEditing()
    document.body.append(field); field.focus(); field.select()
  }

  stopEditing() {
    if (!this.field) return
    removeEventListener('resize', this.position)
    this.field.onblur = null; this.field.remove(); this.field = null
  }

  get canStart() { return this.room.seats.every(s => !s.connected || s.seat === this.room.hostSeat || s.ready) }

  load() {
    if (this.stage === 'loading') return
    this.stopEditing()
    this.stage = this.app.hp.stage = 'loading'
    this.startedAt = globalThis.document ? performance.now() : null
    this.elapsed = 0
    this.app.params.seed = this.app.hp.seed = this.room.seed
    this.app.rng = rngFrom(this.room.seed)
    this.app.audio.sfx('start')
    this.app.audio.prefetch('board')
    Promise.resolve(this.app.preloadMatch?.()).then(() => { this.assetsReady = true })
  }

  advance() {
    if (this.leaving || !this.assetsReady || this.elapsed < HOLD) return
    if (!this.reported) {
      this.reported = true
      if (!this.pick) this.net.clientLoaded()
    }
    if (!this.pick) return
    this.leaving = true
    this.app.startSelect('fade')
  }

  controls() {
    const controls = new Map([['exit', exit], ['edit', edit], ['action', action], ['copy', copy]])
    for (const s of this.room.seats) {
      if (this.net.isHost && !s.connected) controls.set(s.seat, [center(s.seat) - 68, 111, 136, 120])
    }
    if (this.net.isHost) for (const {key, bounds} of RULE_PILLS) controls.set(key, bounds)
    return controls
  }

  activate(key) {
    const net = this.net
    if (key === 'exit') { this.leaving = true; this.app.leaveRoom(); return }
    if (key === 'action' && net.isHost && !this.canStart) {
      this.app.audio.sfx('menu_back'); this.note('Waiting for all guests to get ready.'); return
    }
    this.app.audio.sfx('menu_ok')
    if (key === 'copy') return void this.copy()
    if (key === 'edit') return this.editName()
    if (RULE_PILLS.some(p => p.key === key)) {
      if (!net.isHost) return
      // 에코 전 연속 입력은 마지막 요청에 누적하되, 화면은 서버 스냅샷만 표시한다.
      const rules = cycleRule(this.pendingRules ?? this.room.rules, key)
      if (net.setRules(rules)) this.pendingRules = rules
      this.focus = key
      return
    }
    if (key === 'action') {
      if (net.isHost) { this.starting = true; net.startMatch() }
      else net.toggleReady()
    } else if (net.isHost && !this.room.seats[key].connected) {
      net.setSeatMode(key, MODES[(MODES.indexOf(this.room.seats[key].mode) + 1) % MODES.length])
    }
  }

  update(dt) {
    this.t += dt
    if (this.stage === 'loading') this.loadAnim = clamp(this.loadAnim + (this.leaving ? -dt : dt) / 0.36, 0, 1)
    if (this.leaving || !this.net.room) return
    if (this.stage === 'loading') {
      this.elapsed = this.startedAt === null ? this.elapsed + dt / (this.app.params.speed || 1)
        : (performance.now() - this.startedAt) / 1000
      this.advance(); return
    }
    if (this.field || this.starting || this.room.phase !== 'lobby') return
    const input = this.app.input, controls = this.controls(), keys = [...controls.keys()]
    if (!controls.has(this.focus)) this.focus = 'action'
    const taps = input.takeTaps()
    for (const tap of taps) {
      if (contains(tap, [center(this.net.seat) - 66, 140, 132, 44])) return this.activate('edit')
      const hit = keys.find(k => contains(tap, controls.get(k)))
      if (hit !== undefined) this.activate(hit)
      if (!RULE_PILLS.some(p => p.key === hit)) return
    }
    if (taps.length) return
    if (input.anyPressed('back')) return this.activate('exit')
    const dir = input.anyPressed('left') || input.anyPressed('up') ? -1 : input.anyPressed('right') || input.anyPressed('down') ? 1 : 0
    if (dir) {
      if (this.net.isHost && this.focus === 'action' && input.anyPressed('up')) this.focus = RULE_PILLS[0].key
      else if (RULE_PILLS.some(p => p.key === this.focus) && input.anyPressed('down')) this.focus = 'action'
      else this.focus = keys[(keys.indexOf(this.focus) + dir + keys.length) % keys.length]
      this.app.audio.sfx('menu_move')
    }
    if (input.anyPressed('a')) this.activate(this.focus)
  }

  draw(g) {
    const bg = this.app.assets.img('assets/bg/select.png')
    if (bg) g.drawImage(bg, 0, 0)
    g.fillStyle = gradient(g, 0, 0, 0, 360, '#1717408A', '#17174044', '#0D0D24F0')
    g.fillRect(0, 0, 640, 360)
    drawRays(g, 320, 0, 520, this.t, {alpha: 0.18}); drawSparkles(g, this.t)
    if (this.stage !== 'loading') return this.drawRoom(g)
    const k = easeInOut(this.loadAnim)
    if (!this.leaving && this.loadAnim < 0.6) {
      const out = easeInOut(this.loadAnim / 0.6)
      g.save(); g.globalAlpha *= 1 - out; g.translate(0, -16 * out)
      this.drawRoom(g)
      g.restore()
    }
    g.save(); g.globalAlpha *= k; g.translate(0, 12 * (1 - k))
    this.drawLoading(g)
    g.restore()
  }

  drawRoom(g) {
    const isHost = this.room.hostSeat === this.seat, t = this.t
    card(g, 20, 15, 600, 78, {border: C.marble, r: 21, rivets: true})
    text(g, 'ROOM CODE', 114, 38, {size: 11, align: 'center', color: C.lilac})
    text(g, this.room.code, 114, 75, {size: 35, mono: true, align: 'center', color: C.marble})
    wings(g, 114, 63, 59, 24)
    text(g, 'LAN INVITE LINK', 210, 40, {size: 11, color: C.lilac})
    text(g, this.inviteLink, 210, 66, {size: 13, mono: true, color: C.white, maxWidth: 278})
    button(g, ...copy, 'Copy Invite', {active: this.focus === 'copy', t})
    for (const s of this.room.seats) this.drawSeat(g, s, isHost)
    const ready = this.room.seats[this.seat]?.ready
    const hint = isHost ? this.canStart ? 'Open seats become CPUs at launch.' : 'Waiting for all guests to get ready.'
      : ready ? 'Ready! Waiting for the host.' : 'Choose Ready when you’re set.'
    drawPartyRules(g, this.room.rules, this.focus, t, isHost)
    text(g, t < this.until ? this.message : hint, 26, 349, {size: 12, color: C.white, outline: C.deep, maxWidth: 430})
    button(g, ...exit, 'Leave', {t, active: this.focus === 'exit'})
    button(g, ...edit, 'Edit Name', {t, active: this.focus === 'edit'})
    button(g, ...action, isHost ? 'START GAME' : ready ? 'UNREADY' : 'READY',
      {t, size: 16, color: C.green, active: this.focus === 'action', disabled: isHost && !this.canStart})
    text(g, this.field ? 'Enter / Esc · Done' : PC_KEY_HELP, 614, 349, {size: 11, color: C.marble, align: 'right', outline: C.deep})
  }

  drawSeat(g, s, isHost) {
    const x = center(s.seat), me = this.seat === s.seat, host = this.room.hostSeat === s.seat
    const tint = s.mode === 'off' ? C.dim : SEAT[s.seat]
    card(g, x - 68, 111, 136, 120, {border: me ? C.marble : tint, r: 18, glow: me ? 0.8 : 0, lineWidth: 2})
    halo(g, x, 134, 65, tint, 0.4, 44)
    text(g, `P${s.seat + 1}${me ? '  ·  YOU' : ''}`, x, 138, {size: 13, align: 'center', color: C.white})
    if (host) {
      const y = 111 + Math.sin(this.t * 3) * 2
      polygon(g, [[x - 14,y - 10],[x - 6,y - 4],[x,y - 14],[x + 6,y - 4],[x + 14,y - 10],[x + 10,y + 5],[x - 10,y + 5]], C.gold)
      g.strokeStyle = C.deep; g.lineWidth = 1.5; g.stroke?.()
    }
    const label = s.connected ? s.nickname : s.cpu ? 'Computer' : s.mode === 'open' ? 'Empty seat' : 'Not playing'
    text(g, label, x, 170, {size: 16, align: 'center', color: s.connected ? C.marble : C.lilac, maxWidth: 120})
    if (!s.connected && isHost) {
      button(g, x - 51, 192, 102, 30, `‹   ${s.mode.toUpperCase()}   ›`, {t: this.t, active: this.focus === s.seat, color: tint})
    } else {
      const state = host ? 'HOST' : !s.connected ? s.mode.toUpperCase() : s.ready ? 'READY' : 'WAITING'
      pill(g, x - 49, 193, 98, 25, {border: tint, t: this.t, pulse: s.ready})
      text(g, state, x, 210, {size: 12, align: 'center', color: host ? C.gold : s.ready ? C.green : C.white})
    }
  }

  drawLoading(g) {
    const t = this.elapsed, y = 125 + Math.sin(t * 4) * 4
    halo(g, 320, 180, 310, C.deep, 1, 215)
    drawRays(g, 320, y, 270, t, {alpha: 0.22, speed: 0.15})
    halo(g, 320, y, 115, C.peri, 0.88)
    wings(g, 320, y, 46, 106 + 16 * Math.sin(t * 6), C.marble)
    drawHost(this.app.sprites, g, this.reported ? MC_POSE.CLAP : MC_POSE.ANNOUNCE, 320, y + 43, 0.98, {outline: C.marble})
    text(g, '게임 입장 중...', 320, 209, {size: 23, color: C.marble, align: 'center', outline: C.deep})
    text(g, this.reported ? 'Waiting for players…' : 'Entering Olympus Colosseum…', 320, 233,
      {size: 13, color: C.white, align: 'center', outline: C.deep})
    pill(g, 162, 254, 316, 16, {border: C.marble, fill: C.deep})
    const progress = Math.min(this.assetsReady ? 1 : 0.85, t / HOLD)
    pill(g, 165, 257, Math.max(10, 310 * progress), 10, {border: C.white, top: C.white, bottom: C.peri})
    drawSparkles(g, t, {x: 156, y: 85, w: 328, h: 194}, {count: 45, speed: 35})
  }
}

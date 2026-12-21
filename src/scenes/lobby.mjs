import {C, FONT, SEAT, MC_POSE, drawHost, button, drawRays, drawSparkles, focusRing, gradient, halo, pill, polygon, roundRectPath, text} from '../ui/draw.mjs'
import {PC_KEY_HELP} from '../ui/input.mjs'
import {clamp, easeInOut, rngFrom} from '../ui/util.mjs'
import {PLAY_MINUTES, RULE_PILLS, cycleRule} from './select.mjs'
import {saveNickname} from './title.mjs'
import {isLoopbackOrigin} from '../net/p2p.mjs'
import {openIuiuOverlay} from '../net/iuiu.mjs'

const HOLD = 1.5
const MODES = ['open', 'cpu', 'off']
const action = [420, 294, 200, 44], edit = [126, 300, 118, 34], exit = [20, 300, 96, 34]
const mute = [426, 21, 72, 30], copy = [504, 21, 108, 30]
const SEAT_BOUNDS = Array.from({length: 4}, (_, seat) => [20, 88 + seat * 50, 366, 44])
const LOBBY_RULE_BOUNDS = RULE_PILLS.map((_, i) => [398, 88 + i * 66, 222, 58])
const RULE_KEYS = RULE_PILLS.map(p => p.key)
const RULE_LABELS = {
  rounds: ['TURNS', n => `${n}T · ~${PLAY_MINUTES[n]}m`],
  bonusStars: ['BONUS STARS', mode => ({classic: 'Classic 3', party: 'Party 6', off: 'Off'})[mode]],
  startCoins: ['START COINS', n => `${n} Coins`],
}
const FOOTER = ['exit', 'edit', 'action']
const MUTED = '#C0C6E8'
// 정보 패널은 테두리 없는 평면. PLAYERS는 깊은 남색, MATCH RULES는 periwinkle 기운의 남색으로 구분한다.
const TOPBAR = '#14173A', PLAYERS_BG = '#0F1230E6', RULES_BG = '#262B68E6'
const ROW = {me: '#262B62', on: '#1B1F4A', empty: '#15183C'}, RULE_CARD = '#181B48'
function flat(g, x, y, w, h, fill, r = 3) {
  roundRectPath(g, x, y, w, h, r)
  g.fillStyle = fill; g.fill?.()
}
const midY = ([, y, , h]) => y + h / 2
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
    this.pointer = this.app.input.pointerPos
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
    // iuiu/P2P 모드이거나 이미 외부 도메인/터널 주소로 접속했다면 현재 공개 초대 주소를 그대로 유지한다.
    if (this.net?.mode === 'iuiu' || this.net?.mode === 'p2p' || !this.origin || !isLoopbackOrigin(this.origin)) {
      this.notifyHost()
      return
    }
    if (globalThis.location && this.origin !== location.origin) {
      this.notifyHost()
      return
    }
    try {
      const res = await fetch(`${this.origin}/api/info`)
      if (!res.ok) { this.notifyHost(); return }
      const {lanUrls} = await res.json()
      this.url = lanUrls.includes(this.origin) ? this.origin : lanUrls[0] ?? this.origin
    } catch { /* 정적 호스팅에서는 접속 주소를 그대로 보여 준다. */ }
    this.notifyHost()
  }

  notifyHost(cleared = false) {
    try {
      if (!globalThis.parent || globalThis.parent === globalThis) return
      globalThis.parent.postMessage(
        cleared
          ? {type: 'hermes-party:room', code: '', inviteUrl: '', isP2P: false}
          : {type: 'hermes-party:room', code: this.room?.code ?? '', inviteUrl: this.isLocalP2P ? '' : this.inviteLink, isP2P: this.isLocalP2P},
        '*'
      )
    } catch {}
  }

  leave() {
    this.stopEditing()
    this.notifyHost(true)
    for (const off of this.off) off()
  }

  note(msg) { this.message = msg; this.until = this.t + 2 }

  get isLocalP2P() { return this.net?.mode === 'p2p' && isLoopbackOrigin(this.url) }
  get inviteLink() {
    const base = (this.url ?? '').replace(/\/$/, '')
    return this.net?.mode === 'iuiu' ? `${base}?room=${this.room.code}` : `${base}/?join=${this.room.code}`
  }

  async copy() {
    const textToCopy = this.isLocalP2P ? this.room.code : this.inviteLink
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(textToCopy)
      else {
        // LAN의 일반 HTTP 페이지는 Clipboard API가 없을 수 있다.
        const field = document.createElement('textarea')
        field.value = textToCopy
        field.style.cssText = 'position:fixed;left:-1000px'
        document.body.append(field)
        field.select()
        try { if (!document.execCommand('copy')) throw new Error('copy') } finally { field.remove() }
      }
      this.note(this.isLocalP2P ? 'Room code copied!' : 'Invite link copied!')
    } catch { this.note(this.isLocalP2P ? `Room code: ${textToCopy}` : `Copy this link: ${textToCopy}`) }
  }

  rename(value) {
    const name = value.trim()
    if (name && name !== this.lastSent && this.room.phase === 'lobby') {
      saveNickname(name)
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
      border:2px solid ${C.peri};border-radius:4px;outline:1px solid ${C.white};font-family:${FONT};font-weight:bold`
    this.position = () => {
      const r = this.app.canvas.getBoundingClientRect(), k = r.width / 640
      const row = SEAT_BOUNDS[this.seat], height = Math.max(20, 29 * k)
      Object.assign(field.style, {left: `${r.left + 89 * k}px`, top: `${r.top + midY(row) * k - height / 2}px`,
        width: `${176 * k}px`, fontSize: `${Math.max(12, 15 * k)}px`, height: `${height}px`, padding: `0 ${6 * k}px`})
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
    const controls = new Map([['exit', exit], ['edit', edit], ['action', action], ['mute', mute], ['copy', copy]])
    for (const s of this.room.seats) {
      if (s.seat === this.seat || (this.net.isHost && !s.connected)) controls.set(s.seat, SEAT_BOUNDS[s.seat])
    }
    if (this.net.isHost) RULE_KEYS.forEach((key, i) => controls.set(key, LOBBY_RULE_BOUNDS[i]))
    return controls
  }

  moveFocus(controls, dx, dy) {
    const key = this.focus, seats = [...controls.keys()].filter(Number.isInteger)
    const rules = this.net.isHost ? RULE_KEYS : []
    const column = rules.length ? rules : seats
    const player = seats.includes(key), footer = FOOTER.indexOf(key)
    if (dx) {
      if (footer >= 0) return FOOTER[clamp(footer + dx, 0, FOOTER.length - 1)]
      if (key === 'copy') return dx < 0 ? 'mute' : key
      if (key === 'mute') return dx > 0 ? 'copy' : seats[0]
      // 두 열의 행 수가 다르므로 반대 열에서 중심 높이가 가장 가까운 행을 찾는다.
      const targets = player && dx > 0 ? rules : !player && dx < 0 ? seats : []
      const distance = k => Math.abs(midY(controls.get(k)) - midY(controls.get(key)))
      return targets.length ? targets.reduce((a, b) => distance(a) <= distance(b) ? a : b) : key
    }
    if (key === 'copy' || key === 'mute') return dy > 0 ? column[0] : 'action'
    if (footer >= 0) return dy > 0 ? 'copy' : (key === 'action' ? column : seats).at(-1)
    const rows = player ? seats : rules
    return rows[rows.indexOf(key) + dy] ?? (dy < 0 ? (player ? 'mute' : 'copy') : player ? 'edit' : 'action')
  }

  activate(key, step = 1) {
    const net = this.net
    if (key === 'exit') { this.leaving = true; this.app.leaveRoom(); return }
    if (key === 'action' && net.isHost && !this.canStart) {
      this.app.audio.sfx('menu_back'); this.note('Waiting for guests.'); return
    }
    if (key === 'mute') {
      const muted = this.app.audio.toggleMuted?.() ?? !this.app.audio.muted
      if (!muted) this.app.audio.sfx('menu_ok')
      this.note(muted ? 'Sound muted.' : 'Sound on.')
      return
    }
    this.app.audio.sfx('menu_ok')
    if (key === 'copy') return void this.copy()
    if (key === 'edit' || key === this.seat) return this.editName()
    if (RULE_KEYS.includes(key)) {
      if (!net.isHost) return
      // 에코 전 연속 입력은 마지막 요청에 누적하되, 화면은 서버 스냅샷만 표시한다.
      const rules = cycleRule(this.pendingRules ?? this.room.rules, key, step)
      if (net.setRules(rules)) this.pendingRules = rules
      return
    }
    if (key === 'action') {
      if (net.isHost) { this.starting = true; net.startMatch() }
      else net.toggleReady()
    } else if (net.isHost && !this.room.seats[key].connected) {
      net.setSeatMode(key, MODES[(MODES.indexOf(this.room.seats[key].mode) + step + MODES.length) % MODES.length])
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
    const hit = p => keys.find(k => contains(p, controls.get(k)))
    if (this.pointer !== input.pointerPos) {
      this.pointer = input.pointerPos
      if (this.pointer) this.focus = hit(this.pointer) ?? this.focus
    }
    const taps = input.takeTaps()
    for (const tap of taps) {
      const key = hit(tap)
      if (key === undefined) continue
      this.focus = key
      const previous = RULE_KEYS.includes(key) ? tap.x < controls.get(key)[0] + 34
        : Number.isInteger(key) && tap.x >= 270 && tap.x < 298
      this.activate(key, previous ? -1 : 1)
      if (!RULE_KEYS.includes(key)) return
    }
    if (taps.length) return
    if (input.anyPressed('back')) return this.activate('exit')
    const dx = input.anyPressed('left') ? -1 : input.anyPressed('right') ? 1 : 0
    const dy = input.anyPressed('up') ? -1 : input.anyPressed('down') ? 1 : 0
    if (dx || dy) {
      const next = this.moveFocus(controls, dx, dy)
      if (next !== this.focus) this.app.audio.sfx('menu_move')
      this.focus = next
    }
    if (input.anyPressed('a')) this.activate(this.focus)
    if (this.net?.mode === 'iuiu' && globalThis.document && input.pressedKeys?.has?.('KeyV')) {
      openIuiuOverlay('voice')
    }
  }

  draw(g) {
    const bg = this.app.assets.img('assets/bg/select.png')
    if (bg) g.drawImage(bg, 0, 0)
    g.fillStyle = gradient(g, 0, 0, 0, 360, '#10112FBC', '#10112FB8', '#0D0D24F7')
    g.fillRect(0, 0, 640, 360)
    drawSparkles(g, this.t, {}, {count: 18})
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
    const ready = this.room.seats[this.seat]?.ready
    const count = this.room.seats.filter(s => s.connected && (s.ready || s.seat === this.room.hostSeat)).length
    const active = this.focus
    flat(g, 12, 12, 616, 46, TOPBAR, 4)
    text(g, 'ROOM', 32, 39, {size: 11, color: C.lilac, shadow: null})
    text(g, this.room.code, 75, 43, {size: 24, mono: true, color: C.white, shadow: null})
    text(g, `${count}/4 READY`, 161, 39, {size: 12, color: C.green, shadow: null})
    g.fillStyle = C.dim; g.fillRect(248, 24, 1, 22)
    text(g, this.isLocalP2P ? 'ONLINE P2P · Share code' : this.inviteLink.replace(/^https?:\/\//, ''), 258, 39,
      {size: 11, mono: !this.isLocalP2P, color: this.isLocalP2P ? C.lilac : MUTED, weight: 500, shadow: null, maxWidth: 162})
    button(g, ...mute, this.app.audio.muted ? 'Muted' : 'Sound',
      {r: 4, size: 12, color: this.app.audio.muted ? C.dim : C.peri, active: active === 'mute', t})
    button(g, ...copy, this.isLocalP2P ? 'Copy Code' : 'Copy Invite', {r: 4, active: active === 'copy', t})

    flat(g, 12, 64, 378, 226, PLAYERS_BG, 4)
    flat(g, 392, 64, 236, 226, RULES_BG, 4)
    text(g, 'PLAYERS', 20, 79, {size: 14, weight: 900, color: C.white})
    text(g, isHost ? 'Click empty seat: OPEN / CPU / OFF' : 'Click your name to edit', 386, 79,
      {size: 11, align: 'right', color: MUTED})
    text(g, 'MATCH RULES', 398, 79, {size: 14, weight: 900, color: C.white})
    text(g, isHost ? 'Click or C to change' : 'Host controls', 620, 79, {size: 11, align: 'right', color: MUTED})
    for (const s of this.room.seats) this.drawSeat(g, s, isHost, active === s.seat)
    RULE_KEYS.forEach((key, i) => {
      const [x, y, w, h] = LOBBY_RULE_BOUNDS[i], selected = active === key && isHost
      const [name, value] = RULE_LABELS[key]
      flat(g, x, y, w, h, RULE_CARD)
      const center = x + w / 2
      text(g, name, center, y + 19, {size: 11, align: 'center', color: C.lilac, shadow: null})
      text(g, value(this.room.rules[key]), center, y + 43, {size: 19, weight: 900, align: 'center', color: C.white, shadow: null})
      if (isHost) {
        const arrow = {size: 25, color: selected ? C.white : C.lilac, align: 'center', shadow: null}
        text(g, '‹', x + 19, y + 37, arrow); text(g, '›', x + w - 19, y + 37, arrow)
      }
      if (selected) focusRing(g, x, y, w, h, {t, r: 3})
    })

    const hint = isHost ? this.canStart ? 'Open seats become CPUs.' : 'Waiting for guests.'
      : ready ? 'Waiting for host.' : 'Ready when you are.'
    const toast = t < this.until
    text(g, toast ? this.message : hint, 254, 321, {size: 12, color: toast ? C.white : MUTED, maxWidth: 162})
    button(g, ...exit, 'Leave', {active: active === 'exit', size: 13, t})
    button(g, ...edit, 'Edit Name', {active: active === 'edit', size: 13, t})
    button(g, ...action, isHost ? 'START GAME' : ready ? 'UNREADY' : 'READY',
      {size: 19, primary: true, t, color: !isHost && ready ? C.lilac : C.green,
        active: active === 'action', disabled: isHost && !this.canStart})
    text(g, this.field ? 'Enter / Esc · Done' : PC_KEY_HELP, 620, 352, {size: 11, color: MUTED, align: 'right'})
  }

  drawSeat(g, s, isHost, selected) {
    const [x, y, w, h] = SEAT_BOUNDS[s.seat], cy = y + h / 2
    const me = this.seat === s.seat, host = this.room.hostSeat === s.seat
    const tint = SEAT[s.seat], editable = !s.connected && isHost
    const focus = selected && (editable || me)
    flat(g, x, y, w, h, me ? ROW.me : s.connected ? ROW.on : ROW.empty)
    g.fillStyle = tint; g.fillRect(x + 3, y + 4, 4, h - 8)
    pill(g, 34, cy - 11, 31, 22, {r: 3, fill: tint, border: tint})
    text(g, `P${s.seat + 1}`, 50, cy + 4, {size: 12, weight: 900, color: C.deep, shadow: null, align: 'center'})
    if (host) {
      const top = cy - 6 + Math.round(Math.sin(this.t * 3))
      polygon(g, [[72, top + 2], [77, top + 5], [80, top - 1], [83, top + 5], [88, top + 2], [86, top + 10], [74, top + 10]], C.gold)
      g.fillStyle = C.gold; g.fillRect(74, top + 11, 12, 2)
    } else {
      const icon = s.connected ? '◆' : s.mode === 'open' ? '+' : s.mode === 'cpu' ? '▣' : '–'
      text(g, icon, 80, cy + 5, {size: 16, align: 'center', color: s.connected ? tint : MUTED, shadow: null})
    }
    const label = s.connected ? s.nickname : s.mode === 'cpu' ? 'Computer' : s.mode === 'open' ? 'Empty seat' : 'Not playing'
    if (!me || !this.field) {
      text(g, label, 96, cy + 5, {size: 15, color: s.connected ? C.white : MUTED, maxWidth: me ? 114 : 166, shadow: null})
      if (me) {
        pill(g, 214, cy - 9, 52, 18, {r: 3, fill: '#383D74', border: C.peri})
        text(g, 'YOU ✎', 240, cy + 4, {size: 10, color: C.white, align: 'center', shadow: null})
      }
    }
    const status = !s.connected ? s.mode.toUpperCase() : host ? 'HOST · READY' : s.ready ? 'READY ✓' : 'WAITING'
    const color = s.connected ? (host || s.ready ? C.green : '#FFD281')
      : s.mode === 'cpu' ? C.lilac : s.mode === 'off' ? '#9DA2C5' : MUTED
    g.save()
    if (s.mode === 'open' && !s.connected && !focus) g.setLineDash?.([4, 3])
    if (status === 'WAITING') g.globalAlpha *= 0.8 + 0.2 * Math.sin(this.t * 4)
    pill(g, 274, cy - 12, 102, 24, {r: 3, fill: color + '15', border: color + '99'})
    g.restore()
    text(g, status, 325, cy + 4, {size: 12, align: 'center', color, shadow: null})
    if (editable && focus) {
      const arrow = {size: 17, align: 'center', color: C.white, shadow: null}
      text(g, '‹', 286, cy + 5, arrow); text(g, '›', 364, cy + 5, arrow)
    }
    if (focus) focusRing(g, x, y, w, h, {t: this.t, r: 3})
  }

  drawLoading(g) {
    const t = this.elapsed, y = 125 + Math.sin(t * 4) * 4
    halo(g, 320, 180, 310, C.deep, 1, 215)
    drawRays(g, 320, y, 270, t, {alpha: 0.22, speed: 0.15})
    halo(g, 320, y, 115, C.peri, 0.88)
    drawHost(this.app.sprites, g, this.reported ? MC_POSE.CLAP : MC_POSE.ANNOUNCE, 320, y + 43, 0.98, {outline: C.marble})
    text(g, 'Entering the match…', 320, 209, {size: 23, color: C.marble, align: 'center', outline: C.deep})
    text(g, this.reported ? 'Waiting for players…' : 'Entering Olympus Colosseum…', 320, 233,
      {size: 13, color: C.white, align: 'center', outline: C.deep})
    pill(g, 162, 254, 316, 16, {border: C.marble, fill: C.deep})
    const progress = Math.min(this.assetsReady ? 1 : 0.85, t / HOLD)
    pill(g, 165, 257, Math.max(10, 310 * progress), 10, {border: C.white, top: C.white, bottom: C.peri})
    drawSparkles(g, t, {x: 156, y: 85, w: 328, h: 194}, {count: 45, speed: 35})
  }
}

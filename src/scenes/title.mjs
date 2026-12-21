// 첫 입력은 소리만 켠다. 기존 가운데 시작 버튼과 키보드 기본값은 로컬 플레이.
import {C, FONT, SEAT, POSE, MC_POSE, drawHost, text, button, drawRays, drawSparkles, gradient, halo, polygon, sweep} from '../ui/draw.mjs'
import {PC_KEY_HELP} from '../ui/input.mjs'
import {easeInOut, clamp} from '../ui/util.mjs'
import {fetchLeaderboard, getAutoRoomCode, isIuiuAvailable, listPublicIuiuRooms, openIuiuOverlay} from '../net/iuiu.mjs'

const MODES = ['CREATE ROOM', 'LOCAL PLAY', 'JOIN ROOM']
const RANK_BTN = [516, 12, 112, 26]
const left = i => 62 + i * 178
const NICK_KEY = 'hermes-party:nickname'
const ERRORS = {
  ROOM_NOT_FOUND: 'Room not found. Check the code and server.', ROOM_FULL: 'Room full. Ask the host to open a seat.',
  ALREADY_STARTED: 'This match has already started.', INVALID_NICKNAME: 'Enter a name (1–16 characters).',
  BAD_URL: 'Enter a server URL such as http://192.168.1.5:8765.',
}

export function savedNickname(fallback = 'Guest') {
  try {
    const value = globalThis.localStorage?.getItem?.(NICK_KEY)?.trim()
    return value ? value.slice(0, 16) : fallback
  } catch { return fallback }
}

export function saveNickname(name) {
  const value = String(name ?? '').trim().slice(0, 16)
  if (!value) return
  try { globalThis.localStorage?.setItem?.(NICK_KEY, value) } catch { /* ignore storage restrictions */ }
}

function serverURL(value) {
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) || url.username || url.password) return null
    url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'https:' : 'http:'
    return url.origin
  } catch { return null }
}

export class TitleScene {
  name = 'title'
  constructor(app) {
    this.app = app
    this.t = 0
    this.started = app.audio.unlocked || app.params.auto
    this.logoT = this.started ? 1 : -1
    this.menuAnim = this.started ? 1 : 0
    this.dialogAnim = 0
    this.leaving = false
    this.cursor = 1
  }

  enter() {
    if (this.started) this.menuAnim = 1
    this.app.input.setLocalSeat(null)
    this.app.input.setHumanSeats([0])
    this.app.audio.bgm('title')
    this.move = e => {
      if (!this.started || this.dialog || this.leaving || e.pointerType === 'touch') return
      const r = this.app.canvas.getBoundingClientRect()
      const hit = this.hit({x: (e.clientX - r.left) * 640 / r.width, y: (e.clientY - r.top) * 360 / r.height})
      if (hit !== -1) this.cursor = hit
    }
    this.app.canvas?.addEventListener('pointermove', this.move)
    const params = new URLSearchParams(globalThis.location?.search)
    const codePat = isIuiuAvailable() ? /^[a-z0-9]{4,10}$/i : /^[a-z0-9]{5}$/i
    const code = [params.get('join'), params.get('room'), params.get('iuiu_room'), getAutoRoomCode()]
      .find(value => codePat.test(value ?? ''))
    if (code) {
      this.started = true
      this.logoT = 1
      this.cursor = 2
      this.openJoin(code.toUpperCase())
      params.delete('join'); params.delete('room'); params.delete('iuiu_room')
      const query = params.toString()
      const path = location.pathname + (query ? `?${query}` : '') + location.hash
      globalThis.history?.replaceState?.(history.state, '', path)
    }
  }

  leave() {
    this.app.canvas?.removeEventListener('pointermove', this.move)
    this.closeDialog(true)
  }

  hit({x, y}) {
    return MODES.findIndex((_, i) => x >= left(i) && x <= left(i) + 160 && y >= 288 && y <= 326)
  }

  closeDialog(immediate = false) {
    if (!this.dialog) return
    this.closing = true
    this.dialog.inert = true
    if (!immediate && this.dialogAnim > 0) return
    this.dialog.close()
    this.dialog.remove()
    this.dialog = null
    this.dialogAnim = 0
    this.error = ''
  }

  async connect(options) {
    if (this.leaving) return
    this.leaving = true
    this.error = ''
    const status = this.dialog?.querySelector('output')
    if (status) status.textContent = 'Connecting…'
    try {
      await this.app.startLobby(options)
      this.closeDialog()
    } catch (err) {
      this.leaving = false
      const p2p = options?.mode === 'p2p' || this.app.params?.p2p || this.app.hasServer === false
      this.error = ERRORS[err.code] ?? (p2p
        ? 'Cannot reach the host. Check the 5-character code or ask the host to recreate the room.'
        : 'Cannot connect. Check the LAN address and run node server/index.mjs.')
      if (status) status.textContent = this.error
      this.app.audio.sfx('menu_back')
    }
  }

  openCreate() {
    const iuiu = isIuiuAvailable()
    if (!globalThis.document?.createElement) return void this.connect({nickname: savedNickname('Host'), mode: iuiu ? 'iuiu' : undefined})
    this.closing = false
    const canLan = Boolean(!iuiu && !this.app.params?.p2p && this.app.hasServer)
    let mode = iuiu ? 'iuiu' : 'p2p'
    const d = this.dialog = document.createElement('dialog')
    d.setAttribute('aria-labelledby', 'create-title')
    d.style.cssText = `border:2px solid ${C.lilac};border-radius:6px;background:#121434;
      color:${C.white};font:600 16px ${FONT};width:min(380px,82vw);padding:22px;max-height:80vh;opacity:0`
    d.innerHTML = `<style>
      dialog::backdrop{background:transparent}
      #create-title{font-size:24px;margin:0 0 14px;border-left:4px solid ${C.green};padding-left:10px}
      #create-room .tabs{display:flex;gap:6px;margin:0 0 10px}
      #create-room .tab{flex:1;padding:8px 10px;border:2px solid ${C.dim};border-radius:4px;background:#1A1E44;
        color:#C0C6E8;font:700 13px ${FONT};cursor:pointer;width:auto}
      #create-room .tab.on{border-color:${C.white};background:#2E326A;color:${C.white}}
      #create-room .hint{margin:0 0 14px;color:#C0C6E8;font-size:12px;line-height:1.4}
      #create-room label{display:block;color:#C9CDF7;font-size:14px}
      #create-room input,#create-room .act button{box-sizing:border-box;font:600 16px ${FONT};color:${C.white};
        background:#202450;padding:10px 12px;border:2px solid ${C.dim};border-radius:4px}
      #create-room input{width:100%;display:block;margin:6px 0 14px}
      #create-room input::placeholder{color:#A9AED6;font:500 15px ${FONT}}
      #create-room input:focus,#create-room button:focus-visible{outline:2px solid ${C.white};outline-offset:2px}
      #create-room .act{display:flex;gap:4%}
      #create-room .act button{cursor:pointer;width:48%;font-weight:800;border-color:${C.green};background:${C.green};color:${C.deep}}
      #create-room .act button[type=button]{background:#202450;border-color:${C.peri};color:${C.white}}
      #create-room button:hover{border-color:${C.white}}
      #create-room output{display:block;color:${C.marble};font-size:14px;padding:2px 0 6px}
      #create-room output:not(:empty){padding-bottom:12px}
    </style><form id="create-room"><h2 id="create-title">CREATE ROOM</h2>
      ${canLan ? `<div class="tabs"><button type="button" class="tab on" data-mode="p2p">Online (Code)</button><button type="button" class="tab" data-mode="lan">LAN (Same Wi-Fi)</button></div>` : ''}
      <p class="hint">${iuiu ? '1-link instant multiplayer — share your invite link and friends jump right in!' : 'Share the 5-character code — friends join from their own game anywhere.'}</p>
      <label>Nickname<input name="nickname" autofocus autocomplete="nickname" maxlength="16" placeholder="Your display name" required></label>
      <output role="status"></output><div class="act"><button type="button" data-cancel>Cancel</button><button type="submit">Create</button></div></form>`
    const form = d.querySelector('form')
    const hint = d.querySelector('.hint')
    if (canLan) {
      const tabs = [...d.querySelectorAll('.tab')]
      for (const tab of tabs) {
        tab.onclick = () => {
          mode = tab.dataset.mode
          for (const t of tabs) t.classList.toggle('on', t === tab)
          hint.textContent = mode === 'p2p'
            ? 'Share the 5-character code — friends join from their own game anywhere.'
            : 'Share the LAN invite link — friends on the same Wi-Fi join in browser.'
        }
      }
    }
    form.elements.nickname.value = savedNickname('Host')
    form.onsubmit = e => {
      e.preventDefault()
      if (this.leaving) return
      const nickname = form.elements.nickname.value.trim()
      if (!nickname) {
        d.querySelector('output').textContent = ERRORS.INVALID_NICKNAME
        form.elements.nickname.focus(); return
      }
      saveNickname(nickname)
      this.connect({nickname, mode})
    }
    d.onpointerdown = e => e.stopPropagation()
    d.onkeydown = e => {
      e.stopPropagation()
      if (e.target.tagName === 'INPUT' || this.leaving || e.isComposing || e.keyCode === 229 || e.repeat) return
      if (e.code === 'KeyX') this.closeDialog()
      else if (e.code === 'KeyC' && e.target.tagName === 'BUTTON') e.target.click()
    }
    d.oncancel = e => { e.preventDefault(); if (!this.leaving) this.closeDialog() }
    d.querySelector('[data-cancel]').onclick = () => { if (!this.leaving) this.closeDialog() }
    document.body.append(d)
    d.showModal()
    form.elements.nickname.focus()
    form.elements.nickname.select()
  }

  openJoin(invite = '') {
    this.closing = false
    const iuiu = isIuiuAvailable()
    const hasServer = Boolean(!iuiu && !this.app.params?.p2p && this.app.hasServer)
    const defaultLan = Boolean(invite && hasServer)
    let mode = iuiu ? 'iuiu' : defaultLan ? 'lan' : 'p2p'
    const d = this.dialog = document.createElement('dialog')
    d.setAttribute('aria-labelledby', 'join-title')
    d.style.cssText = `border:2px solid ${C.lilac};border-radius:6px;background:#121434;
      color:${C.white};font:600 16px ${FONT};width:min(380px,82vw);padding:22px;max-height:80vh;opacity:0`
    d.innerHTML = `<style>
      dialog::backdrop{background:transparent}
      #join-title{font-size:24px;margin:0 0 14px;border-left:4px solid ${C.peri};padding-left:10px}
      #join-room .tabs{display:flex;gap:6px;margin:0 0 12px}
      #join-room .tab{flex:1;padding:8px 10px;border:2px solid ${C.dim};border-radius:4px;background:#1A1E44;
        color:#C0C6E8;font:700 13px ${FONT};cursor:pointer;width:auto}
      #join-room .tab.on{border-color:${C.white};background:#2E326A;color:${C.white}}
      #join-room label{display:block;color:#C9CDF7;font-size:14px}
      #join-room .server-wrap[hidden]{display:none}
      #join-room input,#join-room .act button{box-sizing:border-box;font:600 16px ${FONT};color:${C.white};
        background:#202450;padding:10px 12px;border:2px solid ${C.dim};border-radius:4px}
      #join-room input{width:100%;display:block;margin:5px 0 14px}
      #join-room input[name=code]{font:700 20px ui-monospace,monospace;letter-spacing:.12em}
      #join-room input::placeholder{color:#A9AED6;font:500 15px ${FONT};letter-spacing:normal;text-transform:none}
      #join-room input:focus,#join-room button:focus-visible{outline:2px solid ${C.white};outline-offset:2px}
      #join-room .act{display:flex;gap:4%}
      #join-room .act button{cursor:pointer;width:48%;font-weight:800;border-color:${C.green};background:${C.green};color:${C.deep}}
      #join-room .act button[type=button]{background:#202450;border-color:${C.peri};color:${C.white}}
      #join-room button:hover{border-color:${C.white}}
      #join-room output{display:block;color:${C.marble};font-size:14px;padding:2px 0 6px}
      #join-room output:not(:empty){padding-bottom:12px}
      #join-room .pub{margin:0 0 12px}
      #join-room .pub-h{font-size:12px;color:#A9AED6;margin:0 0 6px}
      #join-room .pub-list{display:flex;flex-direction:column;gap:5px;max-height:112px;overflow:auto}
      #join-room .pub-row{display:flex;justify-content:space-between;align-items:center;padding:7px 10px;
        border:1px solid ${C.peri2};border-radius:4px;background:#1A1E48;color:${C.white};font:600 13px ${FONT};cursor:pointer}
      #join-room .pub-row:hover{border-color:${C.green};background:#24295E}
      #join-room .pub-code{font:700 13px ui-monospace,monospace;color:${C.gold}}
    </style><form id="join-room"><h2 id="join-title">JOIN ROOM</h2>
      ${iuiu ? `<div class="pub"><div class="pub-h">LIVE PUBLIC ROOMS</div><div class="pub-list" data-pub>Checking open rooms…</div></div>` : `<div class="tabs"><button type="button" class="tab${mode === 'p2p' ? ' on' : ''}" data-mode="p2p">Online (Code)</button><button type="button" class="tab${mode === 'lan' ? ' on' : ''}" data-mode="lan">LAN (Same Wi-Fi)</button></div>`}
      <div class="server-wrap"${mode !== 'lan' ? ' hidden' : ''}><label>Server URL<input name="server" inputmode="url" autocomplete="url"></label></div>
      <label>Room Code<input name="code" autofocus maxlength="${iuiu ? 10 : 5}" pattern="[A-Za-z0-9]{${iuiu ? '4,10' : '5'}}" placeholder="${iuiu ? 'Room code (e.g. ABCDE)' : '5 characters'}" autocapitalize="characters" style="text-transform:uppercase" required></label>
      <label>Nickname<input name="nickname" autocomplete="nickname" maxlength="16" value="Guest" required></label>
      <output role="status"></output><div class="act"><button type="button" data-cancel>Cancel</button><button type="submit">Join</button></div></form>`
    const form = d.querySelector('form')
    const serverWrap = d.querySelector?.('.server-wrap')
    const tabs = [...(d.querySelectorAll?.('.tab') ?? [])]
    for (const tab of tabs) {
      tab.onclick = () => {
        mode = tab.dataset.mode
        for (const t of tabs) t.classList.toggle('on', t === tab)
        if (serverWrap) serverWrap.hidden = mode === 'p2p'
      }
    }
    form.elements.server.value = location.origin
    form.elements.code.value = invite
    form.elements.nickname.value = savedNickname('Guest')
    form.onsubmit = e => {
      e.preventDefault()
      if (this.leaving) return
      const {server, code, nickname} = form.elements
      const cleanName = nickname.value.trim()
      const cleanCode = code.value.toUpperCase()
      if (mode === 'lan') {
        const rawServer = server.value.trim()
        const url = rawServer ? serverURL(rawServer) : location.origin
        if (!url) {
          d.querySelector('output').textContent = ERRORS.BAD_URL
          server.focus(); return
        }
        saveNickname(cleanName)
        this.connect({url, code: cleanCode, nickname: cleanName, mode: 'lan'})
        return
      }
      saveNickname(cleanName)
      const payload = {url: location.origin, code: cleanCode, nickname: cleanName}
      if (iuiu) payload.mode = 'iuiu'
      else if (this.app.hasServer) payload.mode = 'p2p'
      this.connect(payload)
    }
    if (iuiu) {
      const pubBox = d.querySelector('[data-pub]')
      listPublicIuiuRooms().then(rooms => {
        if (!pubBox || this.dialog !== d) return
        if (!rooms.length) {
          pubBox.innerHTML = `<span style="color:#9BA2CC;font-size:12px">No open rooms right now — create one or enter a friend's code!</span>`
          return
        }
        pubBox.innerHTML = ''
        for (const r of rooms) {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'pub-row'
          const label = document.createElement('span')
          label.textContent = `${String(r.name || 'Party Room').slice(0, 20)} (${r.playerCount}/${r.maxPlayers || 4})`
          const codeEl = document.createElement('span')
          codeEl.className = 'pub-code'
          codeEl.textContent = String(r.roomCode)
          btn.append(label, codeEl)
          btn.onclick = () => {
            form.elements.code.value = String(r.roomCode).toUpperCase()
            const nick = form.elements.nickname.value.trim() || savedNickname('Guest')
            saveNickname(nick)
            this.connect({code: String(r.roomCode).toUpperCase(), nickname: nick, mode: 'iuiu'})
          }
          pubBox.append(btn)
        }
      }).catch(() => {
        if (pubBox && this.dialog === d) pubBox.textContent = ''
      })
    }
    // 초대 링크로 들어오면 타이틀 대신 대화창에서 첫 입력을 받는다.
    const interact = e => {
      e.stopPropagation()
      if (invite && !this.app.audio.unlocked && this.app.audio.unlock()) this.app.audio.preloadSmall()
    }
    d.onpointerdown = interact
    d.onkeydown = e => {
      interact(e)
      if (e.target.tagName === 'INPUT' || this.leaving || e.isComposing || e.keyCode === 229 || e.repeat) return
      if (e.code === 'KeyX') this.closeDialog()
      else if (e.code === 'KeyC' && e.target.tagName === 'BUTTON') e.target.click()
    }
    d.oncancel = e => { e.preventDefault(); if (!this.leaving) this.closeDialog() }
    const cancelBtn = d.querySelector('[data-cancel]') ?? d.querySelector('button')
    if (cancelBtn) cancelBtn.onclick = () => { if (!this.leaving) this.closeDialog() }
    document.body.append(d)
    d.showModal()
    if (invite) {
      form.elements.nickname.focus()
      form.elements.nickname.select()
    }
  }

  openLeaderboard() {
    if (openIuiuOverlay('leaderboard')) return
    if (!globalThis.document?.createElement) return
    this.closing = false
    const d = this.dialog = document.createElement('dialog')
    d.setAttribute('aria-labelledby', 'lb-title')
    d.style.cssText = `border:2px solid ${C.gold};border-radius:6px;background:#121434;
      color:${C.white};font:600 15px ${FONT};width:min(400px,86vw);padding:20px;max-height:80vh;opacity:0`
    d.innerHTML = `<style>
      dialog::backdrop{background:transparent}
      #lb-title{font-size:21px;margin:0 0 12px;border-left:4px solid ${C.gold};padding-left:10px;color:#FFE688}
      .lb-list{display:flex;flex-direction:column;gap:6px;margin:0 0 14px;max-height:220px;overflow:auto}
      .lb-row{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:4px;background:#1A1E48;font-size:14px}
      .lb-row.me{border:1px solid ${C.green};background:#202B5A}
      .lb-rank{color:${C.gold};font-weight:900;width:30px}
      .lb-name{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 8px}
      .lb-score{font:800 14px ui-monospace,monospace;color:${C.marble}}
      .lb-close{width:100%;padding:10px;border:2px solid ${C.peri};border-radius:4px;background:#202450;color:${C.white};font:700 15px ${FONT};cursor:pointer}
      .lb-close:hover{border-color:${C.white}}
    </style><h2 id="lb-title">OLYMPUS TOP SCORES</h2><div class="lb-list" data-lb>Loading global leaderboard…</div>
    <button type="button" class="lb-close" data-cancel>Close</button>`
    d.onpointerdown = e => e.stopPropagation()
    d.onkeydown = e => {
      e.stopPropagation()
      if (!e.isComposing && e.keyCode !== 229 && ['KeyX', 'Escape', 'Enter'].includes(e.code)) this.closeDialog()
    }
    d.oncancel = e => { e.preventDefault(); this.closeDialog() }
    d.querySelector('[data-cancel]').onclick = () => this.closeDialog()
    document.body.append(d)
    d.showModal()
    const box = d.querySelector('[data-lb]')
    fetchLeaderboard(10).then(res => {
      if (!box || this.dialog !== d) return
      const rows = res?.entries ?? []
      if (!rows.length) {
        box.innerHTML = `<div style="color:#B6BCE0;font-size:13px;padding:8px 0">No champions yet — finish a match to claim #1!</div>`
        return
      }
      box.innerHTML = ''
      for (const e of rows) {
        const row = document.createElement('div')
        row.className = `lb-row${e.isCurrentPlayer ? ' me' : ''}`
        const rk = document.createElement('span'); rk.className = 'lb-rank'; rk.textContent = `#${e.rank}`
        const nm = document.createElement('span'); nm.className = 'lb-name'; nm.textContent = e.displayName || 'Player'
        const sc = document.createElement('span'); sc.className = 'lb-score'; sc.textContent = Number(e.score || 0).toLocaleString()
        row.append(rk, nm, sc)
        box.append(row)
      }
    }).catch(() => {
      if (box && this.dialog === d) box.textContent = 'Could not reach leaderboard right now.'
    })
  }

  hitRank(p) {
    if (!isIuiuAvailable()) return false
    const [x, y, w, h] = RANK_BTN
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h
  }

  update(dt) {
    this.t += dt
    const inp = this.app.input
    if (!this.started) {
      if (inp.anyKey) {
        this.started = true
        this.logoT = 0
        this.app.audio.unlock()
        this.app.audio.preloadSmall()
        this.app.audio.sfx('menu_ok')
      }
      return
    }
    this.logoT += dt
    const showMenu = !this.leaving && (!this.dialog || this.closing)
    this.menuAnim = clamp(this.menuAnim + (showMenu ? dt : -dt) / 0.32, 0, 1)
    if (this.dialog) {
      this.dialogAnim = clamp(this.dialogAnim + (this.closing ? -dt : dt) / 0.24, 0, 1)
      const k = easeInOut(this.dialogAnim)
      this.dialog.style.opacity = k
      this.dialog.style.transform = `translateY(${(1 - k) * 18}px) scale(${0.96 + 0.04 * k})`
      if (this.closing && !this.dialogAnim) this.closeDialog(true)
      return
    }
    if (this.leaving) return
    const [tap] = inp.takeTaps()
    if (tap) {
      if (this.hitRank(tap)) {
        this.app.audio.sfx('menu_ok')
        return this.openLeaderboard()
      }
      const hit = this.hit(tap)
      if (hit < 0) return
      this.cursor = hit
    } else {
      if (inp.anyPressed('back')) {
        this.cursor = 1
        this.error = ''
        this.app.audio.sfx('menu_back'); return
      }
      const dir = inp.anyPressed('left') || inp.anyPressed('up') ? -1 : inp.anyPressed('right') || inp.anyPressed('down') ? 1 : 0
      if (dir) {
        this.cursor = (this.cursor + dir + MODES.length) % MODES.length
        this.app.audio.sfx('menu_move'); return
      }
      if (!inp.anyPressed('a')) return
    }
    this.app.audio.sfx('menu_ok')
    if (this.cursor === 0) return this.openCreate()
    if (this.cursor === 2) return this.openJoin()
    this.leaving = true
    this.app.startSelect()
  }

  draw(g) {
    const t = this.t
    const bg = this.app.assets.img('assets/bg/title.png')
    if (bg) g.drawImage(bg, 0, 0)
    else { g.fillStyle = C.deep; g.fillRect(0, 0, 640, 360) }
    // The source painting has a static host baked into its left foreground. Nest both
    // flanks in the same deep shadow to silhouette the live cast without a second host.
    for (const x of [150, 490]) {
      const shade = g.createRadialGradient?.(x, 301, 62, x, 301, 161)
      if (!shade?.addColorStop) continue
      shade.addColorStop(0, C.deep); shade.addColorStop(1, 'transparent')
      g.fillStyle = shade; g.fillRect(x - 162, 139, 324, 221)
    }
    g.fillStyle = gradient(g, 0, 220, 0, 360, 'transparent', '#17174094', C.deep)
    g.fillRect(0, 220, 640, 140)
    drawRays(g, 378, 180, 430, t, {count: 24, speed: 0.03, alpha: 0.16})
    drawSparkles(g, t, {}, {count: 88})
    this.drawCrest(g)
    this.drawCast(g)
    const prompt = this.started ? 1 - easeInOut(this.logoT / 0.18) : 1
    if (prompt > 0) {
      g.save(); g.globalAlpha *= prompt; g.translate(0, -16 * (1 - prompt))
      halo(g, 320, 306, 137, C.peri, 0.6 + 0.15 * Math.sin(4 * t), 44)
      button(g, 222, 288, 196, 37, 'Click or press any key', {t, active: true, size: 14})
      text(g, 'Play with sound', 320, 342, {size: 11, align: 'center', color: C.marble, outline: C.deep})
      g.restore()
    }
    if (this.started) {
      const k = easeInOut((this.menuAnim - 0.18) / 0.82)
      g.save(); g.globalAlpha *= k; g.translate(0, 10 * (1 - k))
      halo(g, left(this.cursor) + 80, 306, 123, C.peri, 0.6, 41)
      MODES.forEach((label, i) => button(g, left(i), 288, 160, 38, label,
        {t, active: i === this.cursor, pressed: i === this.cursor && this.leaving, size: 15}))
      const status = this.error
      const style = {size: 11, color: C.marble, outline: C.deep}
      if (status) text(g, status, 320, 346, {...style, align: 'center', maxWidth: 595})
      else {
        text(g, 'PRESS START', 310, 346, {...style, align: 'right'})
        text(g, PC_KEY_HELP, 330, 346, style)
      }
      g.restore()
      if (this.leaving && this.cursor === 0) {
        text(g, 'Connecting…', 320, 317 - 6 * k, {...style, size: 16, align: 'center', alpha: (1 - k) ** 3})
      }
      if (isIuiuAvailable() && !this.leaving) {
        button(g, ...RANK_BTN, 'TOP SCORES', {t, r: 4, size: 11, color: C.gold, active: false})
      }
    }
    if (this.dialog) {
      g.save(); g.globalAlpha *= easeInOut(this.dialogAnim)
      g.fillStyle = '#0D0D24B8'; g.fillRect(0, 0, 640, 360); g.restore()
    }
  }

  drawCrest(g) {
    const t = this.t
    const logo = this.app.assets.img('assets/ui/logo.png')
    const k = 1 + 0.24 * Math.sin(Math.PI * easeInOut(this.logoT / 0.54))
    const cy = Math.round(72 + 2 * Math.sin(1.8 * t) - 19 * (1 - k))
    g.save()
    g.translate(320, cy)
    g.scale(0.85 + 0.15 * k, 0.85 + 0.15 * k)
    halo(g, 0, 0, 283, C.peri, 0.68, 78)
    // 테두리를 두 겹으로 그려 로고와 배경을 분리한다.
    const edge = [[-210, 0], [-179, -30], [-48, -35], [0, -48], [48, -35], [179, -30],
      [210, 0], [179, 30], [48, 35], [0, 48], [-48, 35], [-179, 30]]
    polygon(g, edge, gradient(g, 0, -41, 0, 46, C.indigo, C.deep, C.navy))
    g.lineJoin = 'round'; g.lineWidth = 6; g.strokeStyle = C.peri2; g.stroke?.()
    g.lineWidth = 2; g.strokeStyle = C.marble; g.stroke?.()
    if (logo) g.drawImage(logo, -logo.width / 2, -logo.height / 2)
    else text(g, 'HERMES PARTY', 0, 11, {size: 34, color: C.white, align: 'center'})
    if (g.clip) {
      g.save(); g.clip(); sweep(g, -210, -48, 420, 96, t, 4.2); g.restore()
    }
    g.restore()
  }

  drawCast(g) {
    const cast = [
      ['teknium1', 72, 323, 1.06], ['kshitijk4poor', 163, 301, 0.85],
      ['BearHuddleston', 476, 301, 0.85], ['helix4u', 564, 323, 1.06],
      ['nous-girl', 320, 269, 0.96],
    ]
    cast.forEach(([id, x, y, scale], i) => {
      if (this.started && i < 4) y -= 42 * easeInOut(this.logoT / 0.38)
      const phase = (this.t * 0.37 + i / cast.length) % 1
      const hop = Math.sin(Math.PI * Math.min(1, phase * 5))
      const color = SEAT[i] ?? C.marble
      const light = Math.sin(this.t * 2 + i * 3)
      halo(g, x, y - 38, 70, color, 0.25 + 0.06 * light)
      halo(g, x, y + 2, 58, C.deep, 0.95, 10)
      halo(g, x, y + 2, 43, color, 0.68, 5)
      const feet = y - hop * 9 + light * 1.6, opts = {flip: x > 320, outline: color, outlineW: 1}
      if (id === 'nous-girl') {
        const pose = hop > 0.1 ? MC_POSE.CLAP : this.started ? MC_POSE.ANNOUNCE : MC_POSE.TALK
        drawHost(this.app.sprites, g, pose, x, feet, scale, opts)
      } else this.app.sprites.draw(g, id, hop > 0.1 ? POSE.JUMP : POSE.IDLE, x, feet, scale, opts)
    })
  }
}

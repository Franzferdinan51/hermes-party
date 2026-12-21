// Hermes Party app: canvas, asset loading, scene manager with wipes, sub-stepped loop, autoplay hook (__HP).
import {AudioDirector} from './audio.mjs'
import {Assets, Sprites, C, text, spritePaths, mcPaths} from './ui/draw.mjs'
import {Input} from './ui/input.mjs'
import {Transition} from './ui/transition.mjs'
import {rngFrom} from './ui/util.mjs'
import {buildRoster, HOST} from './ui/roster.mjs'
import {BOARD_ART} from './engine/boards/olympus.mjs'
import {DEFAULT_RULES} from './engine/engine.mjs'
import {TitleScene} from './scenes/title.mjs'
import {LobbyScene} from './scenes/lobby.mjs'
import {NetClient} from './net/client.mjs'
import {P2PGuestSocket, P2PHostSocket, hasRelayServer, isLoopbackOrigin, shareBaseURL} from './net/p2p.mjs'
import {IuiuGuestSocket, IuiuHostSocket, getIuiuPlayUrl, initIuiu, isIuiuAvailable, startLeaderboardRun, trackEvent} from './net/iuiu.mjs'
import {SelectScene} from './scenes/select.mjs'
import {BoardScene} from './scenes/board.mjs'
import {MinigameScene} from './scenes/minigame.mjs'
import {MINIGAMES, bgPath} from './minigames/registry.mjs'
import {ResultsScene} from './scenes/results.mjs'

const W = 640, H = 360
const MAX_STEP = 1 / 30

function readParams() {
  const q = new URLSearchParams(location.search)
  const auto = q.get('auto') === '1'
  const speed = Math.max(0.25, Math.min(32, Number(q.get('speed')) || 1))
  const seedRaw = q.get('seed')
  const seed = seedRaw !== null && Number.isFinite(Number(seedRaw)) ? Math.trunc(Number(seedRaw)) : (Date.now() % 1e9)
  return {auto, speed: auto || q.get('speed') ? speed : 1, seed, mute: auto || q.get('mute') === '1', p2p: q.get('p2p') === '1'}
}

class RoomClient extends NetClient {
  get inRoom() { return !!this.room }

  // 느린 클라이언트는 아직 보드 룰렛을 보고 있을 수 있다. 다음 미니게임이 가져갈 때까지 보관한다.
  early = []
  emit(type, msg) {
    if ((type === 'mg_state' || type === 'mg_finish') && !this.listeners.get(type)?.size) {
      if (this.early.length >= 2048) this.early.shift()
      this.early.push(msg)
    }
    super.emit(type, msg)
  }

  replayMatch(match) {
    const saved = this.early
    this.early = []
    for (const msg of saved) if (msg.match === match) super.emit(msg.type, msg)
  }
}

class App {
  constructor(canvas) {
    this.net = null
    this.hasServer = null
    this.canvas = canvas
    this.g = canvas.getContext('2d')
    this.params = readParams()
    if (!this.params.p2p && !isIuiuAvailable()) hasRelayServer().then(ok => { this.hasServer = ok })
    else this.hasServer = false
    this.rng = rngFrom(this.params.seed)
    this.rules = DEFAULT_RULES
    this.hp = {
      scene: 'loading', stage: null, round: 0, rounds: this.rules.rounds, rules: this.rules,
      standings: [], events: [], errors: [], minigamesPlayed: [],
      seed: this.params.seed, transitions: [], maxCovered: 0, winners: [], duelsPlayed: [],
    }
    window.__HP = this.hp
    this.assets = new Assets()
    this.sprites = new Sprites(this.assets)
    this.audio = new AudioDirector({muted: this.params.mute})
    this.hp.audio = this.audio.trace
    this.hp.bgmLog = this.audio.bgmLog
    this.input = new Input()
    this.scene = null
    this.transition = null
    this.progress = 0
    this.time = 0
    this.errorCount = 0
  }

  logError(msg) {
    this.hp.errors.push(String(msg).slice(0, 2000))
    console.error(msg)
  }

  async boot() {
    this.fit()
    addEventListener('resize', () => this.fit())
    this.input.attach(window, (cx, cy) => {
      const r = this.canvas.getBoundingClientRect()
      return {x: ((cx - r.left) / r.width) * W, y: ((cy - r.top) / r.height) * H}
    })
    addEventListener('error', e => this.logError(`error: ${e.message} @ ${e.filename}:${e.lineno}`))
    addEventListener('unhandledrejection', e => this.logError(`unhandledrejection: ${e.reason?.stack ?? e.reason}`))
    if (!this.params.auto) initIuiu()
    requestAnimationFrame(t => this.frame(t))
    const [manifest, source] = await Promise.all([
      this.assets.loadJson('assets/audio-manifest.json'),
      this.assets.loadJson('assets/sprites/roster.source.json'),
      this.assets.loadAtlas('assets/sprites/atlas.json').catch(() => false),
    ])
    this.audio.setManifest(manifest)
    this.roster = buildRoster(source)
    const spaces = ['blue', 'red', 'star', 'item', 'friend', 'duel', 'event', 'start', 'shop', 'trap'].map(t => `assets/ui/spaces/${t}.png`)
    const paths = this.matchAssets = [
      'assets/bg/title.png', 'assets/bg/select.png', 'assets/bg/minigame-intro.png', 'assets/bg/results.png',
      BOARD_ART.image, 'assets/ui/frame.png', 'assets/ui/dice.png', 'assets/ui/coin.png', 'assets/ui/star.png', 'assets/ui/logo.png',
      ...spaces, ...spritePaths(HOST), ...mcPaths(), ...this.roster.flatMap(r => spritePaths(r.login)),
      // C1: the 14 HD-2D minigame backgrounds (a missing file resolves to null, never throws).
      ...MINIGAMES.map(m => bgPath(m.id)),
    ]
    await this.assets.loadAll(paths, p => { this.progress = p })
    if (this.params.auto) this.go(new SelectScene(this, {auto: true}), 'stripe')
    else this.go(new TitleScene(this), 'stripe')
  }

  fit() {
    const scale = Math.min(innerWidth / W, innerHeight / H)
    this.canvas.style.width = `${W * scale}px`
    this.canvas.style.height = `${H * scale}px`
  }

  /** Start a wipe (whoosh at every start). onCovered runs once while the screen is fully covered. */
  wipe(kind, {onCovered, focusIn, focusOut} = {}) {
    this.audio.sfx('whoosh')
    this.hp.transitions.push({kind, from: this.hp.scene, t: +this.time.toFixed(2)})
    const tr = new Transition(kind, {focusIn, focusOut, onCovered: () => {
      try { onCovered?.() } catch (err) { this.logError(`transition: ${err?.stack ?? err}`) }
      if (typeof tr.focusOutFn === 'function') tr.focusOut = tr.focusOutFn()
    }})
    this.transition = tr
    return tr
  }

  /** Change scene under a wipe. */
  go(scene, kind = 'stripe', {focusIn, focusOutFn} = {}) {
    const first = !this.scene
    const tr = this.wipe(kind, {focusIn, onCovered: () => {
      const prev = this.scene
      this.scene = scene; this.hp.scene = scene.name; scene.enter?.()
      if (prev && prev !== scene) prev.leave?.()
    }})
    tr.focusOutFn = focusOutFn
    if (first) { tr.phase = 'hold'; tr.t = 0; tr.onCovered() }
  }

  async preloadMatch() {
    // 부팅 때 불러오지 못한 이미지가 있으면 입장 전에 한 번 더 요청한다.
    const missing = this.matchAssets.filter(path => !this.assets.img(path))
    if (missing.length) await this.assets.loadAll(missing)
  }

  async startLobby({url, code, nickname, mode}) {
    const customServer = Boolean(url && url !== location.origin)
    const wantLan = mode === 'lan' || customServer
    const wantP2P = mode === 'p2p' || this.params.p2p
    const wantIuiu = mode === 'iuiu' || (!wantLan && !wantP2P && isIuiuAvailable())
    const relay = !wantIuiu && !wantP2P && (wantLan ? (customServer || await hasRelayServer(location.origin)) : false)
    if (wantLan && !relay) {
      const err = new Error('CONNECTION_FAILED'); err.code = 'CONNECTION_FAILED'; throw err
    }
    const useIuiu = wantIuiu
    const useP2P = !useIuiu && !relay
    const net = useIuiu
      ? new RoomClient(null, {socketFactory: () => code ? new IuiuGuestSocket(code, {nickname}) : new IuiuHostSocket({nickname})})
      : useP2P
      ? new RoomClient(null, {socketFactory: () => code ? new P2PGuestSocket(code) : new P2PHostSocket()})
      : new RoomClient(`${(url ?? location.origin).replace(/^http/, 'ws')}/ws`)
    net.mode = useIuiu ? 'iuiu' : useP2P ? 'p2p' : 'lan'
    try {
      if (code) await net.joinRoom(code, nickname)
      else await net.createRoom(nickname)
    } catch (error) { net.close(); throw error }
    this.net = net
    this.localSeed = this.params.seed
    net.on('close', () => {
      if (this.net === net) this.leaveRoom('Disconnected. Please rejoin the room.')
    })
    net.on('seat_cpu_takeover', ({seat}) => {
      const player = this.board?.players.find(p => p.seat === seat)
      if (!player) return
      player.cpu = this.board.v(player.id).cpu = true
      const info = this.hp.players.find(p => p.seat === seat)
      if (info) info.cpu = true
    })
    const lobbyBase = useIuiu ? (getIuiuPlayUrl() || shareBaseURL())
      : useP2P ? shareBaseURL()
      : customServer ? url
      : isLoopbackOrigin(location.origin) ? location.origin : shareBaseURL()
    const showLobby = () => {
      if (this.net !== net) return
      this.board?.offTakeover?.()
      this.board = null
      net.early.length = 0
      this.go(new LobbyScene(this, lobbyBase), 'fade')
    }
    net.on('return_to_lobby', showLobby)
    showLobby()
  }

  disconnect() {
    if (!this.net) return
    const net = this.net
    this.net = null
    net.close()
    this.params.seed = this.hp.seed = this.localSeed
    this.rng = rngFrom(this.localSeed)
    this.hp.stage = null
  }

  leaveRoom(message = '') {
    this.disconnect()
    const title = new TitleScene(this)
    title.started = true; title.logoT = 1; title.error = message
    this.go(title, 'fade')
  }

  startTitle() { this.disconnect(); this.go(new TitleScene(this), 'stripe') }
  startSelect(kind = 'stripe') {
    this.go(new SelectScene(this), kind)
  }

  startGame(players) {
    // CPU 선택 애니메이션과 무작위 캐릭터에 소비한 난수는 보드에 전달하지 않는다.
    if (this.net?.inRoom) this.rng = rngFrom(this.params.seed)
    this.hp.players = players.map(p => ({id: p.id, seat: p.seat, cpu: p.cpu}))
    this.hp.minigamesPlayed = []
    this.hp.duelsPlayed = []
    this.hp.round = 0
    const rules = this.net?.room?.rules ?? this.rules ?? DEFAULT_RULES
    this.hp.rounds = rules.rounds
    this.hp.rules = rules
    if (!this.params.auto && isIuiuAvailable()) {
      startLeaderboardRun()
      trackEvent('match_start', {
        rounds: rules.rounds,
        mode: this.net?.mode ?? 'local',
        humans: players.filter(p => !p.cpu).length,
      })
    }
    this.board = new BoardScene(this, players, rules)
    this.go(this.board, 'stripe')
  }

  toMinigame({mg, pending, board}) {
    const focus = board.screenOf(board.focus ?? board.order[0])
    this.go(new MinigameScene(this, {mg, pending, board}), 'iris', {focusIn: focus, focusOutFn: () => ({x: 320, y: 180})})
  }

  /** D4: a duel is a real 2-player minigame (iris in/out like the round minigame). */
  toDuel({mg, duel, board}) {
    const focus = board.screenOf(duel.player)
    this.go(new MinigameScene(this, {mg, pending: {type: 'duel', kind: 'duel', teams: null}, board, duel}), 'iris',
      {focusIn: focus, focusOutFn: () => ({x: 320, y: 180})})
  }

  /** events = minigame-result events, or {winner, loser, amount} after a duel minigame. */
  backToBoard(events, {duel = false} = {}) {
    const board = this.board
    if (!this.params.auto && isIuiuAvailable()) {
      trackEvent('minigame_complete', {duel: Boolean(duel)})
    }
    this.go(board, 'iris', {focusIn: {x: 320, y: 180}, focusOutFn: () => {
      if (duel) board.resumeDuel(events)
      else board.resume(events)
      return board.screenOf(board.active ?? board.order[0])
    }})
  }

  toResults({board, events}) {
    this.go(new ResultsScene(this, {board, events}), 'fade')
  }

  step(dt) {
    this.time += dt
    if (this.scene) {
      try { this.scene.update(dt) } catch (err) {
        this.errorCount += 1
        if (this.errorCount <= 20) this.logError(`${this.scene.name}: ${err?.stack ?? err}`)
      }
    }
    if (this.transition) {
      this.transition.update(dt)
      this.hp.maxCovered = Math.max(this.hp.maxCovered, this.transition.coveredFor)
      if (this.transition.done) this.transition = null
    }
  }

  frame(now) {
    requestAnimationFrame(t => this.frame(t))
    const real = this.last === undefined ? 1 / 60 : Math.min(0.1, (now - this.last) / 1000)
    this.last = now
    const dt = real * this.params.speed
    const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6))
    for (let i = 0; i < n; i += 1) {
      this.step(dt / n)
      if (i === 0) this.input.endStep()
    }
    this.draw()
  }

  draw() {
    const g = this.g
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.imageSmoothingEnabled = false
    g.globalAlpha = 1
    if (!this.scene) {
      g.fillStyle = C.bg
      g.fillRect(0, 0, W, H)
      text(g, 'HERMES PARTY', 320, 168, {size: 20, color: C.white, align: 'center'})
      g.fillStyle = C.navy
      g.fillRect(220, 186, 200, 8)
      g.fillStyle = C.peri
      g.fillRect(220, 186, Math.round(200 * this.progress), 8)
      return
    }
    try {
      g.save()
      this.scene.draw(g)
      g.restore()
    } catch (err) {
      g.restore()
      this.errorCount += 1
      if (this.errorCount <= 20) this.logError(`${this.scene.name} draw: ${err?.stack ?? err}`)
    }
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.imageSmoothingEnabled = false
    g.globalAlpha = 1
    this.transition?.draw(g)
  }
}

const app = new App(document.getElementById('game'))
window.__APP = app
app.boot().catch(err => app.logError(`boot: ${err?.stack ?? err}`))

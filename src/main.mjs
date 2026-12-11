// Hermes Party app: canvas, asset loading, scene manager with wipes, sub-stepped loop, autoplay hook (__HP).
import {AudioDirector} from './audio.mjs'
import {Assets, Sprites, C, text, spritePaths} from './ui/draw.mjs'
import {Input} from './ui/input.mjs'
import {Transition} from './ui/transition.mjs'
import {rngFrom} from './ui/util.mjs'
import {buildRoster, HOST} from './ui/roster.mjs'
import {BOARD_ART} from './engine/boards/olympus.mjs'
import {TitleScene} from './scenes/title.mjs'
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
  return {auto, speed: auto || q.get('speed') ? speed : 1, seed, mute: auto || q.get('mute') === '1'}
}

class App {
  constructor(canvas) {
    this.canvas = canvas
    this.g = canvas.getContext('2d')
    this.params = readParams()
    this.rng = rngFrom(this.params.seed)
    this.hp = {
      scene: 'loading', stage: null, round: 0, rounds: 10, standings: [], events: [], errors: [], minigamesPlayed: [],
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
    requestAnimationFrame(t => this.frame(t))
    const [manifest, source] = await Promise.all([
      this.assets.loadJson('assets/audio-manifest.json'),
      this.assets.loadJson('assets/sprites/roster.source.json'),
    ])
    this.audio.setManifest(manifest)
    this.roster = buildRoster(source)
    const spaces = ['blue', 'red', 'star', 'item', 'friend', 'duel', 'event', 'start'].map(t => `assets/ui/spaces/${t}.png`)
    const paths = [
      'assets/bg/title.png', 'assets/bg/select.png', 'assets/bg/minigame-intro.png', 'assets/bg/results.png',
      BOARD_ART.image, 'assets/ui/frame.png', 'assets/ui/dice.png', 'assets/ui/coin.png', 'assets/ui/star.png', 'assets/ui/logo.png',
      ...spaces, ...spritePaths(HOST), ...this.roster.flatMap(r => spritePaths(r.login)),
      // C1: the 14 HD-2D minigame backgrounds (a missing file resolves to null, never throws).
      ...MINIGAMES.map(m => bgPath(m.id)),
    ]
    await this.assets.loadAll(paths, p => { this.progress = p })
    if (this.params.auto) this.go(new SelectScene(this, {auto: true}), 'stripe')
    else this.go(new TitleScene(this), 'stripe')
  }

  fit() {
    const k = Math.max(1, Math.floor(Math.min(innerWidth / W, innerHeight / H)))
    this.canvas.style.width = `${W * k}px`
    this.canvas.style.height = `${H * k}px`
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

  startTitle() { this.go(new TitleScene(this), 'stripe') }
  startSelect() { this.go(new SelectScene(this), 'stripe') }

  startGame(players) {
    this.hp.players = players.map(p => ({id: p.id, seat: p.seat, cpu: p.cpu}))
    this.hp.minigamesPlayed = []
    this.hp.duelsPlayed = []
    this.hp.round = 0
    this.board = new BoardScene(this, players)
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
    this.go(board, 'iris', {focusIn: {x: 320, y: 180}, focusOutFn: () => {
      if (duel) board.resumeDuel(events)
      else board.resume(events)
      return board.screenOf(board.active ?? board.order[0])
    }})
  }

  toResults({board, events}) {
    this.go(new ResultsScene(this, {board, events}), 'stripe')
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

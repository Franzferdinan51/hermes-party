// Board play: order roll, turns (items, dice, walking, branches, star, spaces, duels), camera, HUD,
// minigame roulette hand-off, frenzy. Everything is driven by engine events played back one by one.
import {BoardGame, effectiveType} from '../engine/engine.mjs'
import {OLYMPUS, BOARD_ART} from '../engine/boards/olympus.mjs'
import {chooseAction} from '../engine/cpu.mjs'
import {pickMinigame, KIND_LABEL, MinigameBag} from '../minigames/registry.mjs'
import {C, SEAT, text, measure, coinIcon, starIcon, diceFace, ordinal, card, pill, gradient, halo,
  polygon, drawRays, drawSparkles, roundRectPath, sweep, wings} from '../ui/draw.mjs'
import {Speech, Menu, Banner, Float, Anim} from '../ui/widgets.mjs'
import {Roulette} from '../ui/roulette.mjs'
import {Camera} from '../ui/camera.mjs'
import {Co, clamp, lerp, easeOut, easeInOut, shuffle} from '../ui/util.mjs'

export const ITEM_NAME = {'double-dice': 'Double Dice', 'triple-dice': 'Triple Dice', 'golden-pipe': 'Golden Pipe'}
const STEP_T = 0.18
const SCALE = 0.76                 // ~73 px tall characters (sprites are ~96 px); khope: bigger
const TILE = 48                    // space tiles, centred on the engine coordinate
const FAN = 52                     // x spacing of players sharing a space (73 px chars; 44 still overlapped 4-up)
export const REACT_ZOOM = 1.3      // ?/star/duel/friend reaction close-up
export const PUNCH = 0.15          // turn-start zoom punch (1.0 -> 1.15 -> 1.0)
const LEAD = 40                    // camera look-ahead while walking (world px)
const FOCUS_DY = 26                // camera looks at the character's body, not its feet
export const OVERVIEW = Math.min(640 / BOARD_ART.width, 360 / BOARD_ART.height)   // whole board in view
const WORLD_W = BOARD_ART.width, WORLD_H = BOARD_ART.height
export const REWARD_HOLD = 1.6
export const SPEECH_HOLD = 0.8
const CARD_W = 126, CARD_H = 39
const CARD_POS = [7, 140, 374, 507]
const HUD_Y = 7
const STAR_X = 43

function ring(g, x, y, radius, color, alpha, width = 2) {
  if (!g.arc) return
  g.save()
  g.globalAlpha *= alpha
  g.strokeStyle = color; g.lineWidth = width
  g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.stroke()
  g.restore()
}

// World-space weather belongs behind the tiles, so even white dice and names keep their contrast.
function atmosphere(g, t) {
  const sun = 1218
  g.save(); g.globalCompositeOperation = 'screen'
  halo(g, sun, 33, 188, '#FFF6D8', 0.65 + 0.12 * Math.sin(t * 0.7))
  const light = gradient(g, sun, 0, sun - 360, 520, '#FFFBEA94', '#FFF7E132', '#FFF7E100')
  for (let i = 0; i < 8; i++) {
    const dx = 100 + i * 129 + 47 * Math.sin(i + t * 0.28)
    const w = i % 3 === 0 ? 102 : 38
    polygon(g, [[sun, 31], [sun - dx, 610], [sun - dx - w, 610]], light)
  }
  g.restore()
  // Luminous edges on slow banks of mist, with much softer shadows across the marble.
  for (let i = 0; i < 8; i++) {
    const x = (i * 617 + t * (7 + i % 3 * 2)) % (WORLD_W + 480) - 240
    const y = 55 + i * 88 + 9 * Math.sin(t * 0.32 + i)
    halo(g, x - 12, y + 22, 195, '#5B76AC', 0.16, 43)
    halo(g, x, y, 204, C.white, 0.42, 21)
    halo(g, x - 42, y - 10, 86, C.white, 0.37, 33)
    halo(g, x + 40, y - 6, 64, C.white, 0.32, 22)
  }
  drawSparkles(g, t, {w: WORLD_W, h: WORLD_H}, {count: 125, speed: 6, size: 2, alpha: 0.7})
}

const PRIZE_LABEL = {'coins-10': '10 Coins', 'coins-20': '20 Coins', star: 'A Star!', 'swap-first': 'Swap with 1st'}
const PRIZES = ['coins-10', 'coins-20', 'star', 'swap-first']
const KEYS_SHORT = ['WASD + F', 'Arrows + Enter', 'IJKL + H', 'Numpad + 0']

export class BoardScene {
  name = 'board'

  /** players: [{id (login), name, seat, cpu}] in seat order. */
  constructor(app, players) {
    this.app = app
    this.spaces = new Map(OLYMPUS.spaces.map(s => [s.id, s]))
    const start = this.spaces.get(OLYMPUS.start)
    this.players = players
    this.view = new Map(players.map(p => [p.id, {
      ...p, x: start.x, y: start.y, space: OLYMPUS.start, coins: 10, stars: 0, items: [],
      walk: 0, flip: false, alpha: 1, hop: 0, jumpT: 0, dice: null, counter: null,
    }]))
    this.order = players.map(p => p.id)
    // B3: one camera owns x, y and zoom; every pan/zoom is an eased shot (>= 0.5 s).
    this.cam = new Camera({worldW: WORLD_W, worldH: WORLD_H, x: start.x, y: start.y - FOCUS_DY})
    this.follow = null            // current shot target: {x,y} or () => {x,y}
    this.duelOutcome = null
    this.duelCount = 0
    this.widgets = []
    this.floats = []
    this.flyers = []
    this.t = 0
    this.dt = 0
    this.lastReward = -9
    this.lastSpeech = -9
    this.game = null
    this.round = 1
    this.rounds = 10
    this.frenzy = false
    this.active = null
    this.branch = null
    this.starSpace = null
    this.starShown = true
    this.bag = new MinigameBag()      // MPDS shuffled bag per kind: no back-to-back repeats
    this.flash = null
    this.prompt = null
    this.co = new Co(this.main())
  }

  enter() {
    this.app.audio.bgm(this.frenzy ? 'frenzy' : 'board')
    this.app.hp.scene = 'board'
    this.app.hp.stage = null
  }

  // ---------------- helpers ----------------
  v(id) { return this.view.get(id) }
  humanSeats() { return this.players.filter(p => !p.cpu).map(p => p.seat) }
  seatOf(v) { return v.cpu ? null : v.seat }
  nameOf(id) { return this.v(id)?.name ?? id }

  dispatch(action) {
    const events = this.game.dispatch(action)
    const hp = this.app.hp
    for (const e of events) hp.events.push(e)
    if (hp.events.length > 4000) hp.events.splice(0, hp.events.length - 4000)
    return events
  }

  updateStandings() {
    const rows = this.order.map(id => ({id, name: this.nameOf(id), stars: this.v(id).stars, coins: this.v(id).coins}))
    for (const r of rows) r.rank = 1 + rows.filter(o => o.stars > r.stars || (o.stars === r.stars && o.coins > r.coins)).length
    this.app.hp.standings = rows
    return rows
  }

  /** Screen point of a player (iris focus). */
  screenOf(id) {
    const v = this.v(id)
    if (!v) return {x: 320, y: 180}
    const p = this.cam.toScreen(v.x, v.y - FOCUS_DY)
    return {x: clamp(p.x, 0, 640), y: clamp(p.y, 0, 360)}
  }

  /** Live camera target for a player (tracks them while they walk). */
  focusOf(id) { return () => { const v = this.v(id); return v ? {x: v.x, y: v.y - FOCUS_DY} : {x: this.cam.x, y: this.cam.y} } }

  /** Start an eased camera shot (pan and/or zoom, >= 0.5 s) without waiting. */
  aim(target, opts = {}) { this.follow = target; this.cam.go(target, opts) }
  /** Eased camera shot, then wait until it arrives. */
  *shot(target, {zoom = 1, dur = 0.8, max = 3} = {}) { this.aim(target, {zoom, dur}); yield* this.waitCam(max) }
  /** Ease back to the active player at normal zoom if a reaction close-up is still on. */
  *unzoom() { if (this.active && Math.abs(this.cam.base - 1) > 0.01) yield* this.shot(this.focusOf(this.active), {zoom: 1, dur: 0.6}) }

  *waitCam(max = 3) { const t0 = this.t; while (!this.cam.settled && this.t - t0 < max) yield 0 }
  /** Deltarune-party lesson: hold ≥1.6 s after a reward and ≥0.8 s after a speech line before panning on. */
  *waitHold() { while (this.t - this.lastReward < REWARD_HOLD || this.t - this.lastSpeech < SPEECH_HOLD) yield 0 }
  *ui(w) { this.widgets.push(w); while (!w.done) yield 0; return w.result }

  *say(body, {seats, speaker, login} = {}) {
    const f = typeof this.follow === 'function' ? this.follow() : this.follow
    const panel = this.orderPanel
    const top = !(panel?.anim.open) && !!f && this.cam.toScreen(f.x, f.y).y > 230
    yield* this.ui(new Speech(this.app, {text: body, seats: seats ?? [], speaker, login, top}))
    this.lastSpeech = this.t
  }

  /** Seats allowed to advance a line during `id`'s turn: that player if human, else none (auto). */
  turnSeats(id) { const v = this.v(id); return v && !v.cpu ? [v.seat] : [] }

  *banner(title, opts) {
    const focus = typeof this.follow === 'function' ? this.follow() : this.follow
    const y = !focus || this.cam.zoom < 0.7 ? 180 : this.cam.toScreen(focus.x, focus.y).y > 220 ? 122 : 262
    yield* this.ui(new Banner(title, {y, ...opts}))
  }

  *choose(title, options, v, cpuIndex = 0, cancel = -1) {
    const m = new Menu(this.app, {title, options, seat: this.seatOf(v), cpuPick: Math.max(0, cpuIndex), color: SEAT[v.seat]})
    // Only optional choices have a safe Back action. Keep the shared Menu's close animation,
    // but bypass its affirmative confirm sound when backing out.
    m.cancel = cancel
    return yield* this.ui(m)
  }

  // ---------------- flow ----------------
  *main() {
    const start = this.spaces.get(OLYMPUS.start)
    this.aim({x: start.x, y: start.y - FOCUS_DY}, {zoom: 1})
    yield 0.5
    yield* this.say('Welcome to the Olympus Colosseum! I am Nous Girl, your host. Ten turns, a minigame after each, and the most Stars wins!', {seats: this.humanSeats()})
    yield* this.orderRoll()
    yield* this.say('Bring me 20 coins and I will trade you a Star. Here is where it waits right now!', {seats: this.humanSeats()})
    const star = this.spaces.get(this.starSpace)
    yield* this.shot({x: star.x, y: star.y - FOCUS_DY}, {zoom: 1, dur: 1.0, max: 4})
    yield 1.0
    yield* this.shot(this.focusOf(this.order[0]), {zoom: 1, dur: 1.0, max: 4})
    yield* this.banner(`TURN 1/${this.rounds}`, {sub: 'Let the games begin!'})
    this.app.audio.jingle('turn_start')
    this.skipNextTurnBanner = true
    yield* this.loop()
  }

  *orderRoll() {
    yield* this.say('First, hit your dice block to decide the turn order! Highest roll goes first.', {seats: this.humanSeats()})
    const values = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], this.app.rng).slice(0, this.players.length)
    const spin = this.app.audio.loop('dice_spin')
    const delays = this.players.map((p, i) => 0.6 + this.app.rng() * 0.6 + i * 0.3)
    for (const p of this.players) this.v(p.id).dice = {spin: true, faces: [1], shown: null, t: this.app.rng() * 10}
    const human = this.players.filter(p => !p.cpu)
    this.prompt = human.length ? `${human.map(p => `P${p.seat + 1}`).join(', ')}: press A to hit your block!` : null
    const t0 = this.t
    while (this.players.some(p => this.v(p.id).dice.spin)) {
      this.players.forEach((p, i) => {
        const v = this.v(p.id)
        const d = v.dice
        if (!d.spin) return
        const hit = p.cpu ? this.t - t0 > delays[i] : this.app.input.take(p.seat, 'a')
        if (hit) { d.spin = false; d.shown = [values[i]]; d.hitT = this.t; v.jumpT = 0.45; this.app.audio.sfx('dice_hit') }
      })
      if (!this.players.some(p => !p.cpu && this.v(p.id).dice.spin)) this.prompt = null
      yield 0
    }
    this.prompt = null
    spin.stop()
    yield 1.0
    const order = this.players.map((p, i) => ({id: p.id, value: values[i]})).sort((a, b) => b.value - a.value)
    this.order = order.map(o => o.id)
    for (const p of this.players) this.v(p.id).dice = null
    this.orderPanel = {rows: order, anim: new Anim()}
    yield* this.say(`The turn order is set! ${this.nameOf(order[0].id)} goes first.`, {seats: this.humanSeats()})
    this.orderPanel.anim.open = false
    this.game = new BoardGame(OLYMPUS, {seed: this.app.params.seed, players: this.order})
    const st = this.game.state
    this.rounds = st.rounds
    this.round = st.round
    this.starSpace = st.star
    this.app.hp.round = this.round
    this.app.hp.rounds = this.rounds
    this.updateStandings()
  }

  *loop() {
    for (;;) {
      const st = this.game.state
      if (st.phase === 'minigame') { yield* this.toMinigame(st); return }
      if (st.phase === 'results') return
      yield* this.turn()
    }
  }

  *turn() {
    const id = this.game.state.active
    const v = this.v(id)
    yield* this.waitHold()
    this.active = id
    // B3: the camera belongs to the active player: ease from the previous player (0.8 s in-out),
    // zoom punch 1.0 -> 1.15 -> 1.0, "<Name>'s Turn!" banner, jump frame.
    yield* this.shot(this.focusOf(id), {zoom: 1, dur: 0.8})
    this.cam.punchZoom(PUNCH, 0.9)
    v.jumpT = 0.45
    if (this.skipNextTurnBanner) this.skipNextTurnBanner = false
    else this.app.audio.sfx('turn_banner')
    yield* this.banner(`${v.name}'s Turn!`, {sub: v.cpu ? `CPU · P${v.seat + 1}` : `P${v.seat + 1} · ${KEYS_SHORT[v.seat]}`, color: SEAT[v.seat], hold: 0.7})
    // Roll phase (items first).
    while (this.game.state.phase === 'roll') {
      const s = this.game.state
      if (s.usableItems.length) {
        const cpuAct = v.cpu ? chooseAction(s, this.app.rng) : null
        const opts = [{label: 'Roll the dice'}, ...s.usableItems.map(it => ({label: ITEM_NAME[it] ?? it}))]
        const cpuIdx = cpuAct?.type === 'use-item' ? 1 + s.usableItems.indexOf(cpuAct.item) : 0
        const idx = yield* this.choose('Use an item?', opts, v, cpuIdx, 0)
        if (idx > 0) { yield* this.play(this.dispatch({type: 'use-item', item: s.usableItems[idx - 1]})); continue }
      }
      yield* this.rollDice(v)
    }
    for (;;) {
      const s = this.game.state
      if (s.phase === 'end') {
        yield* this.waitHold()
        yield* this.play(this.dispatch({type: 'end'}))
        return
      }
      if (s.phase === 'minigame' || s.phase === 'results' || s.phase === 'roll') return
      const action = yield* this.decide(s, v)
      yield* this.play(this.dispatch(action))
    }
  }

  *rollDice(v) {
    const s = this.game.state
    const count = s.armedItem === 'triple-dice' ? 3 : s.armedItem === 'double-dice' ? 2 : 1
    v.dice = {spin: true, faces: Array.from({length: count}, () => 1), shown: null, t: 0}
    const spin = this.app.audio.loop('dice_spin')
    const delay = 0.6 + this.app.rng() * 0.6
    const t0 = this.t
    this.prompt = v.cpu ? null : `P${v.seat + 1}: press A to hit the block!`
    while (v.dice.spin) {
      if (v.cpu ? this.t - t0 >= delay : this.app.input.take(v.seat, 'a')) v.dice.spin = false
      yield 0
    }
    this.prompt = null
    spin.stop()
    const events = this.dispatch({type: 'roll'})
    const roll = events.find(e => e.type === 'roll')
    v.dice.shown = roll.values
    v.dice.hitT = this.t
    v.jumpT = 0.45
    this.app.audio.sfx('dice_hit')
    yield 0.6
    if (roll.values.length > 1) yield 0.4
    v.dice = null
    v.counter = roll.total
    yield* this.play(events.filter(e => e !== roll))
  }

  *decide(s, v) {
    const cpu = v.cpu ? chooseAction(s, this.app.rng) : null
    switch (s.phase) {
      case 'branch': return yield* this.pickBranch(s, v, cpu)
      case 'star': {
        const can = s.options.find(o => o.id === 'buy')?.enabled
        yield* this.say(can ? `A Star for 20 coins, ${v.name}? Want it?` : `You need 20 coins for a Star, ${v.name}. Come back richer!`,
          {seats: this.turnSeats(v.id)})
        const opts = [{label: 'Buy a Star', sub: '20', enabled: !!can, icon: (g, x, y) => starIcon(g, this.app.assets, x, y)}, {label: "Don't buy"}]
        const idx = yield* this.choose('Star', opts, v, cpu?.option === 'buy' ? 0 : 1, 1)
        return {type: 'choose', option: idx === 0 ? 'buy' : 'skip'}
      }
      case 'event': {
        const opts = s.options
        if (opts.length === 1) return {type: 'choose', option: opts[0].id}
        const idx = yield* this.choose(s.encounter?.title ?? 'Choose', opts.map(o => ({label: o.label, sub: o.cost ? `${o.cost}` : '', enabled: o.enabled})),
          v, Math.max(0, opts.findIndex(o => o.id === cpu?.option)), opts.findIndex(o => o.id === 'decline' && o.enabled))
        return {type: 'choose', option: opts[idx].id}
      }
      case 'friend': {
        const opts = s.options
        const idx = yield* this.choose('Pick a friend (+5 each)', opts.map(o => ({label: this.nameOf(o.id)})), v,
          Math.max(0, opts.findIndex(o => o.id === cpu?.option)))
        return {type: 'choose', option: opts[idx].id}
      }
      case 'duel': {
        const opts = s.options
        const r = yield* this.choose('Duel! Pick a rival', opts.map(o => ({label: this.nameOf(o.id), sub: `${this.v(o.id).coins}`})), v,
          Math.max(0, opts.findIndex(o => o.id === cpu?.option)))
        const stakes = opts[r].stakes ?? [5, 10]
        const k = yield* this.choose('Stake', stakes.map(n => ({label: `${n} coins`})), v,
          Math.max(0, stakes.indexOf(cpu?.stake ?? stakes[0])))
        return {type: 'choose', option: opts[r].id, stake: stakes[k]}
      }
      case 'duel-result': return yield* this.duel(s)
      default: throw new Error(`No decision for phase ${s.phase}`)
    }
  }

  *pickBranch(s, v, cpu) {
    const opts = s.options
    let index = Math.max(0, opts.findIndex(o => o.enabled))
    const target = cpu ? Math.max(0, opts.findIndex(o => o.id === cpu.option)) : null
    this.branch = {from: s.players.find(p => p.id === v.id).space, options: opts, index}
    this.prompt = v.cpu ? null : `P${v.seat + 1}: pick a path with your arrows, A to go`
    const t0 = this.t
    const inp = this.app.input
    for (;;) {
      if (v.cpu) {
        if (this.t - t0 > 0.5 && index !== target) { index = target; this.app.audio.sfx('menu_move') }
        if (this.t - t0 > 1.0) break
      } else {
        const step = inp.take(v.seat, 'left') || inp.take(v.seat, 'up') ? -1 : inp.take(v.seat, 'right') || inp.take(v.seat, 'down') ? 1 : 0
        if (step) {
          for (let k = 1; k <= opts.length; k += 1) {
            const j = ((index + step * k) % opts.length + opts.length) % opts.length
            if (opts[j].enabled) { index = j; break }
          }
          this.app.audio.sfx('menu_move')
        }
        if (inp.take(v.seat, 'a') && opts[index].enabled) break
      }
      this.branch.index = index
      yield 0
    }
    this.prompt = null
    this.app.audio.sfx('menu_ok')
    this.branch = null
    return {type: 'choose', option: opts[index].id}
  }

  /**
   * D4: a duel is settled by a real 2-player `duel` minigame (gradient-descent / tug-of-weights, shuffled bag),
   * ctx.players = [challenger, rival] with seats preserved. Iris out to the minigame scene (teams card, rules,
   * play, result card), iris back; the board then dispatches `duel-result` with the winner.
   */
  *duel(s) {
    const {player, rival, stake} = s.pending
    yield* this.waitHold()
    const mg = this.bag.next('duel', this.app.rng)
    this.duelOutcome = null
    this.focus = player
    this.duelCount += 1
    this.app.hp.stage = 'duel'
    this.app.toDuel({mg, duel: {player, rival, stake}, board: this})
    while (!this.duelOutcome) yield 0          // board is paused while the minigame scene runs
    const {winner} = this.duelOutcome
    this.duelOutcome = null
    this.app.hp.stage = null
    yield 0.4
    yield* this.say(winner ? `${this.nameOf(winner)} wins the duel!` : 'A draw! Nobody pays.', {seats: this.turnSeats(player)})
    return {type: 'duel-result', winner}
  }

  /** Called by the app while the screen is covered after a duel minigame. */
  resumeDuel(outcome) { this.duelOutcome = outcome ?? {winner: null}; this.cam.go(this.focusOf(this.active ?? this.order[0]), {zoom: 1, dur: 0.6}) }

  *toMinigame(st) {
    yield* this.waitHold()
    const pending = st.pending
    this.active = null
    yield* this.say('Everyone has moved! Minigame time!')
    const {game, slots, target} = pickMinigame(pending.kind, this.app.rng, this.bag)
    this.app.audio.prefetch('minigame_intro')
    this.app.hp.roulette = {kind: pending.kind, game: game.id}
    this.app.hp.stage = 'roulette'
    yield* this.ui(new Roulette(this.app, {title: `${KIND_LABEL[pending.kind] ?? pending.kind} Minigame`,
      items: slots.map(m => m.title), target, start: Math.floor(this.app.rng() * slots.length)}))
    this.app.hp.stage = null
    this.focus = this.order[0]
    this.app.toMinigame({mg: game, pending, board: this})
  }

  /** Called by the app while the screen is covered, with the events of the minigame-result dispatch. */
  resume(events) { this.co = new Co(this.afterMinigame(events)) }

  *afterMinigame(events) {
    // Minigame rewards were shown on the results card: apply them silently.
    const idx = events.findIndex(e => e.type === 'minigame-result')
    for (const e of events.slice(0, idx + 1)) this.apply(e)
    this.updateStandings()
    this.lastReward = -9
    yield 0.5
    const rest = events.slice(idx + 1)
    if (rest.some(e => e.type === 'results')) {
      yield* this.say("That was the last minigame! Let's head to the awards stage.")
      this.app.toResults({board: this, events: rest})
      return
    }
    yield* this.play(rest)
    yield* this.loop()
  }

  /** The displayed balance is authoritative immediately; only the icon and digits bounce. */
  apply(e) {
    const v = this.v(e.player)
    if (e.type === 'coins') {
      v.coins = e.balance; v.coinT = this.t
      v.coinColor = e.amount > 0 ? C.gold : C.red
    }
    if (e.type === 'star') { v.stars = e.stars; v.starT = this.t }
  }

  // ---------------- event playback ----------------
  *play(events) {
    for (const e of events) yield* this.playOne(e)
    this.updateStandings()
  }

  *playOne(e) {
    const app = this.app
    switch (e.type) {
      case 'move': {
        const v = this.v(e.player)
        const from = this.spaces.get(e.from), to = this.spaces.get(e.to)
        if (to.x !== from.x) v.flip = to.x < from.x
        app.audio.sfx('step')
        // B3: lead slightly ahead in the walk direction (smoothed by the camera).
        if (e.player === this.active) {
          const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
          this.cam.leadTarget = {x: (to.x - from.x) / len * LEAD, y: (to.y - from.y) / len * LEAD * 0.6}
        }
        let k = 0
        while (k < 1) {
          k = Math.min(1, k + this.dt / STEP_T)
          v.x = lerp(from.x, to.x, k); v.y = lerp(from.y, to.y, k)
          v.walk += this.dt
          v.hop = Math.sin(k * Math.PI) * 3
          if (k < 1) yield 0
        }
        v.hop = 0
        v.space = e.to
        v.counter = e.remaining
        return
      }
      case 'coins': {
        const v = this.v(e.player)
        this.apply(e)
        this.floats.push(new Float(`${e.amount > 0 ? '+' : ''}${e.amount}`, v.x, v.y - app.sprites.height(v.id, SCALE) - 8,
          {color: v.coinColor, icon: 'coin'}))
        app.audio.sfx(e.amount < 0 ? 'coin_lose' : e.amount >= 10 ? 'coin_big' : e.amount === 1 ? 'coin_one' : 'coin_gain')
        this.lastReward = this.t
        this.updateStandings()
        yield 0.45
        return
      }
      case 'land': {
        const v = this.v(e.player)
        v.counter = null
        v.jumpT = 0.45
        this.cam.leadTarget = {x: 0, y: 0}
        const kind = e.kind ?? e.base
        const color = {event: C.green, star: C.gold, duel: C.red, friend: SEAT[3]}[kind]
        this.flash = {space: e.space, t: 0, color: color ?? C.white, dur: color ? 0.95 : 0.6}
        if (kind === 'event' || kind === 'friend') app.audio.sfx('bonus')
        if (kind === 'duel') app.audio.sfx('hit')
        if (color) yield* this.shot(this.focusOf(e.player), {zoom: REACT_ZOOM, dur: 0.6})
        yield kind === 'event' ? 0.6 : 0.35
        return
      }
      case 'star-offer': {
        // An offer interrupts the walk before a land event, even when there are steps left.
        this.cam.leadTarget = {x: 0, y: 0}
        this.flash = {space: e.space, t: 0, color: C.gold, dur: 1}
        yield* this.shot(this.focusOf(e.player), {zoom: REACT_ZOOM, dur: 0.6})
        return
      }
      case 'star': {
        const v = this.v(e.player)
        const fromSpace = e.space ? this.spaces.get(e.space) : {x: v.x, y: v.y - 60}
        const cardX = CARD_POS[this.order.indexOf(e.player)]
        if (e.space) this.starShown = false
        const s0 = this.cam.toScreen(fromSpace.x + (e.space ? 51 : 0), fromSpace.y - (e.space ? 65 : 30))
        this.flyers.push({x0: s0.x, y0: s0.y, x1: cardX + STAR_X, y1: this.hudY() + 28, t: 0, dur: 0.8})
        app.audio.jingle('star_get')
        yield 0.8
        this.apply(e)
        this.lastReward = this.t
        this.updateStandings()
        this.floats.push(new Float('+1', v.x, v.y - 50, {color: C.gold, icon: 'star'}))
        yield* this.say(e.reason === 'frenzy' ? `${v.name} wins a Star from the roulette!` : `${v.name} got a Star!`, {seats: this.turnSeats(e.player)})
        if (e.space && e.next && e.next !== e.space) {
          yield* this.say('The Star is moving to a new spot. Look!', {seats: this.turnSeats(e.player)})
          const nx = this.spaces.get(e.next)
          // B3: zoom out to the whole board, pan/zoom to the new star, then back to the player.
          yield* this.shot({x: WORLD_W / 2, y: WORLD_H / 2}, {zoom: OVERVIEW, dur: 1.0, max: 4})
          this.starSpace = e.next
          this.starShown = true
          this.starPop = 0
          app.audio.sfx('item')
          yield 0.9
          yield* this.shot({x: nx.x, y: nx.y - FOCUS_DY}, {zoom: 1, dur: 1.0, max: 4})
          yield 0.8
          yield* this.shot(this.focusOf(this.active ?? e.player), {zoom: 1, dur: 0.9, max: 4})
        }
        yield* this.unzoom()
        this.starShown = true
        return
      }
      case 'star-skip': {
        const v = this.v(e.player)
        this.floats.push(new Float('No Star', v.x, v.y - 44, {color: C.text}))
        yield 0.3
        yield* this.unzoom()
        return
      }
      case 'item': {
        const v = this.v(e.player)
        const label = e.action === 'get' ? `Got ${ITEM_NAME[e.item]}!` : e.action === 'use' ? `${ITEM_NAME[e.item]}!` : 'Items full!'
        this.floats.push(new Float(label, v.x, v.y - 48, {color: C.peri, dur: 1.4}))
        app.audio.sfx('item')
        if (e.action === 'get') v.items.push(e.item)
        else if (e.action === 'use') v.items.splice(v.items.indexOf(e.item), 1)
        this.lastReward = this.t
        yield 0.7
        return
      }
      case 'warp': {
        const v = this.v(e.player)
        for (let k = 0; k < 1; k += this.dt / 0.3) { v.alpha = 1 - k; yield 0 }
        v.alpha = 0
        const to = this.spaces.get(e.to)
        v.x = to.x; v.y = to.y; v.space = e.to
        app.audio.sfx('bonus')
        yield* this.shot(this.focusOf(e.player), {zoom: 1, dur: 0.8, max: 4})
        for (let k = 0; k < 1; k += this.dt / 0.3) { v.alpha = k; yield 0 }
        v.alpha = 1
        return
      }
      case 'encounter':
        for (const line of e.lines) yield* this.say(`${e.title}! ${line.text}`, {seats: this.turnSeats(e.player)})
        return
      case 'event-resolved':
      case 'end':
      case 'handoff':
        yield* this.unzoom()
        return
      case 'swap-coins': {
        for (const v of [this.v(e.player), this.v(e.other)]) this.floats.push(new Float('Swap!', v.x, v.y - 60, {color: C.peri}))
        app.audio.sfx('item')
        yield 0.5
        return
      }
      case 'friend-pick':
        yield* this.say('A Friend Space! Pick a friend and you both get 5 coins.', {seats: this.turnSeats(e.player)})
        return
      case 'friend':
        yield* this.say(`${this.nameOf(e.player)} and ${this.nameOf(e.friend)} are friends! +5 coins each.`, {seats: this.turnSeats(e.player)})
        return
      case 'duel-pick':
        yield* this.say('A Duel Space! Pick a rival and a stake, then settle it in a duel minigame.', {seats: this.turnSeats(e.player)})
        return
      case 'duel':
        yield* this.say(`${this.nameOf(e.player)} challenges ${this.nameOf(e.rival)} for ${e.stake} coins!`, {seats: this.turnSeats(e.player)})
        return
      case 'round': {
        this.round = e.round
        this.app.hp.round = e.round
        yield* this.shot(this.focusOf(e.active), {zoom: 1, dur: 0.8})
        yield* this.banner(`TURN ${e.round}/${this.rounds}`, {sub: e.round === this.rounds ? 'Final turn!' : ''})
        this.app.audio.jingle('turn_start')
        this.skipNextTurnBanner = true
        return
      }
      case 'frenzy': {
        this.frenzy = true
        app.audio.sfx('turn_banner')
        app.audio.bgm('frenzy')
        // B3: whole-board overview for the Frenzy (friend spaces turn into duel spaces), then back.
        const back = this.follow
        yield* this.shot({x: WORLD_W / 2, y: WORLD_H / 2}, {zoom: OVERVIEW, dur: 1.0, max: 4})
        yield* this.banner('LAST 5 TURNS!', {sub: 'Final 5 Frenzy', color: C.red, hold: 1.4})
        yield* this.say('It is the Final 5 Frenzy! Blue and red spaces give and take double coins, and Friend Spaces are now Duel Spaces!', {seats: this.humanSeats()})
        yield* this.shot(back ?? this.focusOf(this.order[0]), {zoom: 1, dur: 1.0, max: 4})
        return
      }
      case 'frenzy-roulette': {
        const v = this.v(e.player)
        yield* this.shot(this.focusOf(e.player), {zoom: 1, dur: 0.8, max: 4})
        yield* this.say(`${v.name}, you are in last place. Let me spin the roulette for you!`, {seats: this.humanSeats()})
        yield* this.ui(new Roulette(app, {title: `Frenzy Roulette: ${v.name}`, items: PRIZES.map(p => PRIZE_LABEL[p]),
          target: PRIZES.indexOf(e.prize), start: Math.floor(app.rng() * 4), color: C.red}))
        const line = e.prize === 'swap-first' ? `${v.name} swaps coins with ${this.nameOf(e.with)}!` : `${v.name} gets ${PRIZE_LABEL[e.prize]}`
        yield* this.say(line, {seats: this.humanSeats()})
        return
      }
      default:
        return
    }
  }

  // ---------------- per-frame ----------------
  update(dt) {
    this.dt = dt
    this.t += dt
    this.co.update(dt)
    for (const w of this.widgets) {
      if (w instanceof Menu && w.seat !== null && w.chosen === null && w.anim.v >= 1 &&
          w.cancel >= 0 && this.app.input.take(w.seat, 'back')) {
        w.chosen = w.index = w.cancel
        this.app.audio.sfx('menu_back')
      }
      const r = w.update(dt)
      if (w instanceof Menu && r !== null && r !== undefined) { w.result = r; w.done = true }
    }
    this.widgets = this.widgets.filter(w => !w.done)
    for (const f of this.floats) f.update(dt)
    this.floats = this.floats.filter(f => !f.done)
    for (const f of this.flyers) f.t += dt
    this.flyers = this.flyers.filter(f => f.t < f.dur)
    for (const v of this.view.values()) {
      if (v.jumpT > 0) v.jumpT -= dt
      if (v.dice) v.dice.t += dt
    }
    if (this.flash) { this.flash.t += dt; if (this.flash.t > (this.flash.dur ?? 0.6)) this.flash = null }
    if (this.starPop !== undefined) this.starPop += dt
    this.orderPanel?.anim.update(dt)
    // Camera: eased shots (pan + zoom), smoothed walk lead, zoom punch. Never snaps.
    this.cam.update(dt)
  }

  draw(g) {
    const app = this.app
    g.save()
    this.cam.apply(g)                 // world layers (board, tiles, sprites, floats) go through the camera
    g.imageSmoothingEnabled = false
    const board = app.assets.img(BOARD_ART.image)
    if (board) g.drawImage(board, 0, 0)
    else { g.fillStyle = C.bg; g.fillRect(0, 0, WORLD_W, WORLD_H) }
    atmosphere(g, this.t)
    this.drawSpaces(g)
    this.drawPlayers(g)
    this.drawBranch(g)
    for (const f of this.floats) f.draw(g, app)
    g.restore()
    this.drawHUD(g)
    this.drawOrderPanel(g)
    for (const f of this.flyers) {
      const k = easeInOut(f.t / f.dur)
      const s = 1.5 - k * 0.5
      const x = lerp(f.x0, f.x1, k), y = lerp(f.y0, f.y1, k) - Math.sin(k * Math.PI) * 50
      starIcon(g, app.assets, x - 8 * s, y - 8 * s, s)
    }
    if (this.prompt) {
      const w = Math.min(540, measure(g, this.prompt, 12) + 32)
      pill(g, 320 - w / 2, 317, w, 30, {border: C.marble, pulse: true, t: this.t})
      text(g, this.prompt, 320, 336, {size: 12, color: C.white, align: 'center', maxWidth: w - 22})
    }
    for (const w of this.widgets) w.draw(g)
  }

  drawSpaces(g) {
    const app = this.app
    // B1: 48x48 tiles centred on the engine coordinate, drawn by the effective type (duel acts as friend
    // before the Frenzy, friend acts as duel from it). The star spot keeps its pedestal tile.
    const h = TILE / 2
    for (const s of this.spaces.values()) {
      const type = effectiveType(s, this.frenzy)
      const img = app.assets.img(`assets/ui/spaces/${type}.png`)
      if (type === 'event') {
        const pulse = 0.5 + 0.5 * Math.sin(3 * this.t + s.x)
        halo(g, s.x, s.y, 41 + 8 * pulse, '#21F4A6', 0.73 + 0.22 * pulse)
        ring(g, s.x, s.y, 23 + 3 * pulse, C.green, 0.44 + 0.45 * pulse)
      }
      if (img) g.drawImage(img, s.x - h, s.y - h, TILE, TILE)
    }
    if (this.flash) {
      const f = this.flash, s = this.spaces.get(f.space), k = f.t / f.dur
      ring(g, s.x, s.y, h + 38 * easeOut(k), f.color, 1 - k, 3)
      if (f.color !== C.white) {
        halo(g, s.x, s.y, 65, f.color, 0.85 * (1 - k))
        drawRays(g, s.x, s.y - 22, 108, f.t, {color: f.color, speed: 0.72, alpha: 0.8 * (1 - k)})
        ring(g, s.x, s.y, h + 38 * k, C.white, 1 - k)
        drawSparkles(g, f.t, {x: s.x - 55, y: s.y - 95, w: 110, h: 120}, {alpha: 1 - k, speed: 48, size: 2})
      }
    }
    if (this.starSpace && this.starShown) {
      const s = this.spaces.get(this.starSpace)
      const pop = this.starPop !== undefined ? easeOut(this.starPop / 0.4) : 1
      const bob = Math.sin(this.t * 3) * 3
      // Leave room for a visitor on the pedestal, including the dice counter on a passing turn.
      const occupied = [...this.view.values()].some(v => v.space === s.id)
      const x = s.x + (occupied ? 51 : 0), y = s.y - (occupied ? 65 : 41) + bob
      g.save(); g.globalCompositeOperation = 'screen'
      halo(g, x, y, 75, C.gold, 0.88 * pop)
      drawRays(g, x, y, 97, this.t, {color: C.gold, speed: 0.52, alpha: 0.82 * pop, count: 12})
      g.restore()
      drawSparkles(g, this.t, {x: x - 52, y: y - 45, w: 115, h: 91}, {count: 29, speed: 17, size: 2})
      app.sprites.draw(g, 'nous-girl', 0, s.x + (occupied ? 51 : 34), s.y + 6 + bob * 0.4, 0.5, {outline: C.marble, outlineW: 1})
      starIcon(g, app.assets, x - 16 * pop, y - 16 * pop, 2 * pop)
    }
  }

  drawPlayers(g) {
    const app = this.app
    // B2: players resting on the same space fan out (FAN px apart, alternating depth) so none hides another.
    const groups = new Map()
    for (const id of this.order) {
      const v = this.v(id)
      const sp = this.spaces.get(v.space)
      if (v.x !== sp.x || v.y !== sp.y) continue
      groups.set(v.space, [...(groups.get(v.space) ?? []), id])
    }
    const offs = new Map()
    for (const ids of groups.values()) {
      const seats = [...ids].sort((a, b) => this.v(a).seat - this.v(b).seat)
      seats.forEach((id, i) => offs.set(id, seats.length === 1 ? {x: 0, y: 0} : {x: (i - (seats.length - 1) / 2) * FAN, y: (i % 2) * 8 - 4}))
    }
    const list = this.order.map(id => this.v(id)).sort((a, b) => (a.id === this.active) - (b.id === this.active) || a.y - b.y)
    for (const v of list) {
      const o = offs.get(v.id) ?? {x: 0, y: 0}
      const x = Math.round(v.x + o.x), y = Math.round(v.y + o.y)
      g.save()
      g.globalAlpha = 0.85 * v.alpha
      g.strokeStyle = SEAT[v.seat]
      g.lineWidth = v.id === this.active ? 2 : 1
      halo(g, x, y + 2, 28, C.deep, 0.72, 8)
      if (g.ellipse) { g.beginPath(); g.ellipse(x, y + 1, 16, 6, 0, 0, Math.PI * 2); g.stroke() }
      g.restore()
      let frame = 0
      if (v.jumpT > 0) frame = 3
      else if (v.hop > 0) frame = 1 + (Math.floor(v.walk / 0.09) % 2)
      const jump = v.jumpT > 0 ? Math.sin((1 - v.jumpT / 0.45) * Math.PI) * 8 : 0
      // seat-colour outline (thicker for the active player) keeps neighbours separable on the bright board
      app.sprites.draw(g, v.id, frame, x, y - v.hop - jump, SCALE, {flip: v.flip, alpha: v.alpha, outline: SEAT[v.seat], outlineW: v.id === this.active ? 3 : 2})
      const top = y - app.sprites.height(v.id, SCALE) - 6
      if (v.id === this.active && !v.dice && v.counter === null) {
        g.fillStyle = SEAT[v.seat]
        const b = Math.round(Math.sin(this.t * 5) * 2)
        g.beginPath(); g.moveTo(x - 5, top - 6 + b); g.lineTo(x + 5, top - 6 + b); g.lineTo(x, top + b); g.fill()
      }
      if (v.dice) this.drawDice(g, v, x, top - 4)
      else if (v.counter !== null && v.counter > 0) {
        if (v.counter <= 10) diceFace(g, app.assets, v.counter, x - 11, top - 26, 22)
        else {
          g.fillStyle = C.navy; g.fillRect(x - 13, top - 26, 26, 22)
          text(g, String(v.counter), x, top - 9, {size: 14, color: C.white, align: 'center', mono: true})
        }
      }
    }
  }

  drawDice(g, v, x, y) {
    const d = v.dice
    const n = d.faces.length, accent = SEAT[v.seat]
    const hit = !d.spin && d.shown
    const age = hit ? this.t - d.hitT : 0
    const burst = clamp(age / 0.38, 0, 1)
    const topEdge = this.cam.y - 180 / this.cam.zoom
    const cy = Math.max(topEdge + 25, y - 18)
    g.save(); g.globalCompositeOperation = 'screen'
    halo(g, x, cy, 48 + n * 9, C.white, 0.9, 45)
    if (hit) {
      drawRays(g, x, cy, 91, age, {color: C.white, alpha: 1 - burst, speed: 1.3})
    } else {
      drawRays(g, x, cy, 60 + n * 8, d.t, {color: accent, alpha: 0.88, count: 10, speed: 1.6})
      drawSparkles(g, d.t, {x: x - 40, y: cy - 36, w: 80, h: 72}, {count: 18, speed: 30, size: 2})
    }
    g.restore()
    if (hit) {
      ring(g, x, cy, 13 + easeOut(burst) * (28 + n * 9), accent, 1 - burst, 5)
      ring(g, x, cy, 10 + easeOut(burst) * (28 + n * 9), C.white, 1 - burst, 3)
    }
    for (let i = 0; i < n; i++) {
      const dx = x + (i - (n - 1) / 2) * 33
      const bob = hit ? -Math.sin(easeOut(age / 0.26) * Math.PI) * 6 : Math.sin(d.t * 8 + i) * 2
      const face = hit ? d.shown[i] : 1 + (Math.floor(d.t * 18 + i * 3) % 10)
      card(g, dx - 15, cy - 15 + bob, 30, 30, {r: 7, border: hit ? C.white : accent, glow: 0.6})
      diceFace(g, this.app.assets, face, dx - 14, cy - 14 + bob, 28)
    }
  }

  drawBranch(g) {
    const b = this.branch
    if (!b) return
    const from = this.spaces.get(b.from)
    b.options.forEach((o, i) => {
      const to = this.spaces.get(o.id)
      const dx = to.x - from.x, dy = to.y - from.y
      const len = Math.hypot(dx, dy) || 1
      const ux = dx / len, uy = dy / len
      const sel = i === b.index
      const dist = 26 + (sel ? Math.sin(this.t * 8) * 3 : 0)
      const ax = from.x + ux * dist, ay = from.y - 14 + uy * dist
      const s = sel ? 9 : 7
      g.save()
      g.translate(ax, ay)
      g.rotate?.(Math.atan2(uy, ux))
      g.fillStyle = !o.enabled ? C.dim : sel ? C.white : C.peri
      g.strokeStyle = C.deep; g.lineWidth = 2
      g.beginPath(); g.moveTo(s, 0); g.lineTo(-s, -s); g.lineTo(-s / 2, 0); g.lineTo(-s, s); g.closePath()
      g.stroke(); g.fill()
      g.restore()
      if (sel) {
        const label = `${o.label}${o.cost ? ` · ${o.cost} coins` : ''}`
        const w = measure(g, label, 11) + 22
        const lx = from.x + ux * 80, ly = from.y - 14 + uy * 52
        pill(g, lx - w / 2, ly - 12, w, 21, {color: C.lilac, pulse: true, t: this.t})
        text(g, label, lx, ly + 3, {size: 11, color: o.enabled ? C.white : C.dim, align: 'center'})
      }
    })
  }

  // The camera clamps at the north rim: the active player's dice need the top edge there.
  hudY() {
    const focus = typeof this.follow === 'function' ? this.follow() : this.follow
    if (!focus || this.cam.toScreen(focus.x, focus.y).y >= 142) return HUD_Y
    return this.widgets.some(w => w instanceof Speech && !w.top) ? 211 : this.prompt ? 252 : 311
  }

  // The overview leaves just a narrow strip of sky. Fold the ribbons into one-line medals
  // so the sun, the outer path and all four scores stay visible at once.
  drawOverviewHUD(g) {
    const {app, t} = this
    this.order.forEach((id, i) => {
      const v = this.v(id), x = [76, 171, 381, 476][i]
      pill(g, x, 5, 88, 23, {border: SEAT[v.seat], lineWidth: 1.5})
      app.sprites.head(g, id, x + 4, 8, 17)
      starIcon(g, app.assets, x + 23, 10, 0.8)
      text(g, String(v.stars), x + 36, 20, {size: 11, mono: true, color: C.white, maxWidth: 13})
      coinIcon(g, app.assets, x + 50, 10)
      text(g, String(v.coins), x + 63, 20, {size: 11, mono: true, color: C.white, maxWidth: 20})
    })
    pill(g, 268, 5, 104, 23, {border: this.frenzy ? C.red : C.marble, pulse: this.frenzy, t})
    text(g, this.frenzy ? `FRENZY · ${this.round}/${this.rounds}` : `TURN ${this.round}/${this.rounds}`, 320, 20,
      {size: 11, align: 'center', color: C.white})
  }

  drawHUD(g) {
    if (this.cam.zoom < 0.7) return this.drawOverviewHUD(g)
    const {app, t} = this, y = this.hudY()
    const pulse = 0.5 + 0.5 * Math.sin(5 * t)
    this.order.forEach((id, i) => {
      const v = this.v(id), active = id === this.active, accent = SEAT[v.seat]
      const x = CARD_POS[i]
      const rank = app.hp.standings?.find(r => r.id === id)?.rank ?? 1
      g.save()
      g.translate(x + CARD_W / 2, y + CARD_H / 2)
      const s = active ? 1.04 : 1
      g.scale(s, s); g.translate(-CARD_W / 2, -CARD_H / 2)
      card(g, 0, 0, CARD_W, CARD_H, {r: 14, border: accent, top: active ? C.peri2 : C.indigo,
        glow: active ? 0.4 + 0.6 * pulse : 0, lineWidth: active ? 2 : 1})
      if (active && g.clip) {
        g.save(); roundRectPath(g, 0, 0, CARD_W, CARD_H, 14); g.clip()
        sweep(g, 0, 0, CARD_W, CARD_H, t, 2.8); g.restore()
      }
      polygon(g, [[10, 0], [32, 0], [30, 42], [20, 37], [10, 42]], accent)
      pill(g, 2, 3, 33, 33, {fill: C.navy, border: accent, lineWidth: 2})
      g.save(); roundRectPath(g, 4, 5, 29, 29, 15); g.clip?.()
      app.sprites.head(g, id, 4, 5, 29); g.restore()
      pill(g, 95, 3, 26, 14, {fill: accent, border: accent})
      text(g, ordinal(rank), 108, 14, {size: 10, color: C.deep, shadow: null, align: 'center'})
      let name = v.name
      if (measure(g, name, 10) > 55) {
        while (name && measure(g, `${name}…`, 10) > 55) name = name.slice(0, -1)
        name += '…'
      }
      text(g, name, 38, 14, {size: 10, color: C.white, maxWidth: 55})
      const bounce = age => age >= 0.44 ? 0 : Math.sin(Math.PI * age / 0.44) * 3
      const sy = bounce(t - (v.starT ?? -1)), cy = bounce(t - (v.coinT ?? -1))
      starIcon(g, app.assets, STAR_X - 7, 21 - sy, 0.88)
      text(g, String(v.stars), 51, 32 - sy, {size: 12, mono: true, color: sy ? C.gold : C.white, maxWidth: 16})
      coinIcon(g, app.assets, 70, 22 - cy)
      text(g, String(v.coins), 84, 32 - cy, {size: 12, mono: true, color: cy ? v.coinColor : C.white, maxWidth: 23})
      v.items.slice(0, 3).forEach((it, j) => {
        const ix = 110 + j * 5
        polygon(g, [[ix, 23], [ix + 2, 28], [ix, 33], [ix - 2, 28]], it === 'golden-pipe' ? C.green : C.lilac)
      })
      g.restore()
    })
    const label = this.game ? `TURN ${this.round}/${this.rounds}` : 'ORDER ROLL'
    const h = this.frenzy ? 39 : 28
    const cy = y + 19
    pill(g, 275, cy - h / 2, 90, h, {color: this.frenzy ? C.red : C.marble, pulse: this.frenzy, t,
      top: this.frenzy ? '#932F55' : C.indigo, lineWidth: 1.5, shadow: true})
    text(g, label, 320, cy + (this.frenzy ? -2 : 4), {size: 12, color: C.white, align: 'center', maxWidth: 79})
    if (this.frenzy) text(g, 'FRENZY ×2', 320, cy + 12, {size: 10, color: '#FFC3CA', align: 'center'})
  }

  drawOrderPanel(g) {
    const p = this.orderPanel
    if (!p || p.anim.k <= 0) return
    const k = p.anim.k
    const w = 220, h = 30 + p.rows.length * 22
    const x = 320 - w / 2, y = 64 - (1 - k) * 20
    g.save()
    g.globalAlpha = k
    card(g, x, y, w, h, {r: 18, border: C.marble, glow: 0.4})
    wings(g, 320, y + 16, 40, 28)
    text(g, 'Turn order', 320, y + 20, {size: 12, color: C.white, align: 'center'})
    p.rows.forEach((r, i) => {
      const v = this.v(r.id)
      const yy = y + 28 + i * 22
      text(g, ordinal(i + 1), x + 14, yy + 14, {size: 11, color: SEAT[v.seat]})
      this.app.sprites.head(g, r.id, x + 46, yy, 18)
      text(g, v.name, x + 70, yy + 14, {size: 11, color: C.text})
      diceFace(g, this.app.assets, r.value, x + w - 32, yy, 18)
    })
    g.restore()
  }
}

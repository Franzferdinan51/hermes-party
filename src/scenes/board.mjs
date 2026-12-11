// Board play: order roll, turns (items, dice, walking, branches, star, spaces, duels), camera, HUD,
// minigame roulette hand-off, frenzy. Everything is driven by engine events played back one by one.
import {BoardGame, effectiveType} from '../engine/engine.mjs'
import {OLYMPUS, BOARD_ART} from '../engine/boards/olympus.mjs'
import {chooseAction} from '../engine/cpu.mjs'
import {pickMinigame, KIND_LABEL, BY_ID} from '../minigames/registry.mjs'
import {C, SEAT, nine, text, measure, coinIcon, starIcon, diceFace, ordinal} from '../ui/draw.mjs'
import {Speech, Menu, Banner, Float, Anim} from '../ui/widgets.mjs'
import {Roulette} from '../ui/roulette.mjs'
import {Camera} from '../ui/camera.mjs'
import {Co, clamp, lerp, easeOut, easeInOut, shuffle} from '../ui/util.mjs'

export const ITEM_NAME = {'double-dice': 'Double Dice', 'triple-dice': 'Triple Dice', 'golden-pipe': 'Golden Pipe'}
const STEP_T = 0.18
const SCALE = 0.76                 // ~73 px tall characters (sprites are ~96 px); khope: bigger
const TILE = 48                    // space tiles, centred on the engine coordinate
const FAN = 52                     // x spacing of players sharing a space (73 px chars; 44 still overlapped 4-up)
export const DUEL_GAMES = ['benchmark-shootout', 'merge-conflict']
export const REACT_ZOOM = 1.3      // ?/star/duel/friend reaction close-up
export const PUNCH = 0.15          // turn-start zoom punch (1.0 -> 1.15 -> 1.0)
const LEAD = 40                    // camera look-ahead while walking (world px)
const FOCUS_DY = 26                // camera looks at the character's body, not its feet
export const OVERVIEW = Math.min(640 / BOARD_ART.width, 360 / BOARD_ART.height)   // whole board in view
const WORLD_W = BOARD_ART.width, WORLD_H = BOARD_ART.height
export const REWARD_HOLD = 1.6
export const SPEECH_HOLD = 0.8
const CARD_W = 140, CARD_H = 42
const CARD_POS = [[4, 4], [640 - CARD_W - 4, 4], [4, 360 - CARD_H - 4], [640 - CARD_W - 4, 360 - CARD_H - 4]]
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
    this.recent = []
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
    const top = !!f && this.cam.toScreen(f.x, f.y).y > 230
    yield* this.ui(new Speech(this.app, {text: body, seats: seats ?? [], speaker, login, top}))
    this.lastSpeech = this.t
  }

  /** Seats allowed to advance a line during `id`'s turn: that player if human, else none (auto). */
  turnSeats(id) { const v = this.v(id); return v && !v.cpu ? [v.seat] : [] }

  *banner(title, opts) { yield* this.ui(new Banner(title, opts)) }

  *choose(title, options, v, cpuIndex = 0) {
    const m = new Menu(this.app, {title, options, seat: this.seatOf(v), cpuPick: Math.max(0, cpuIndex), color: SEAT[v.seat]})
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
    this.app.audio.sfx('turn_banner')
    yield* this.banner(`${v.name}'s Turn!`, {sub: v.cpu ? `CPU · P${v.seat + 1}` : `P${v.seat + 1} · ${KEYS_SHORT[v.seat]}`, color: SEAT[v.seat], hold: 0.7})
    // Roll phase (items first).
    while (this.game.state.phase === 'roll') {
      const s = this.game.state
      if (s.usableItems.length) {
        const cpuAct = v.cpu ? chooseAction(s, this.app.rng) : null
        const opts = [{label: 'Roll the dice'}, ...s.usableItems.map(it => ({label: ITEM_NAME[it] ?? it}))]
        const cpuIdx = cpuAct?.type === 'use-item' ? 1 + s.usableItems.indexOf(cpuAct.item) : 0
        const idx = yield* this.choose('Use an item?', opts, v, cpuIdx)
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
        const idx = yield* this.choose('Star', opts, v, cpu?.option === 'buy' ? 0 : 1)
        return {type: 'choose', option: idx === 0 ? 'buy' : 'skip'}
      }
      case 'event': {
        const opts = s.options
        if (opts.length === 1) return {type: 'choose', option: opts[0].id}
        const idx = yield* this.choose(s.encounter?.title ?? 'Choose', opts.map(o => ({label: o.label, sub: o.cost ? `${o.cost}` : '', enabled: o.enabled})),
          v, Math.max(0, opts.findIndex(o => o.id === cpu?.option)))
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
   * D4: a duel is settled by a real 2-player minigame (seeded pick of benchmark-shootout / merge-conflict),
   * ctx.players = [challenger, rival] with seats preserved. Iris out to the minigame scene (teams card, rules,
   * play, result card), iris back; the board then dispatches `duel-result` with the winner.
   */
  *duel(s) {
    const {player, rival, stake} = s.pending
    yield* this.waitHold()
    const ids = DUEL_GAMES.filter(id => BY_ID[id])
    const mg = BY_ID[ids[Math.min(ids.length - 1, Math.floor(this.app.rng() * ids.length))]]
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
    const {game, slots, target} = pickMinigame(pending.kind, this.app.rng, this.recent)
    this.recent.push(game.id)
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

  /** Apply an event to the display state without animation. */
  apply(e) {
    if (e.type === 'coins') this.v(e.player).coins = e.balance
    if (e.type === 'star') this.v(e.player).stars = e.stars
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
        v.coins = e.balance
        this.floats.push(new Float(`${e.amount > 0 ? '+' : ''}${e.amount}`, v.x, v.y - app.sprites.height(v.id, SCALE) - 8,
          {color: e.amount > 0 ? C.gold : C.red, icon: 'coin'}))
        app.audio.sfx(e.amount > 0 ? 'coin_gain' : 'coin_lose')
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
        // B4: `?` landing = green flash ring + sfx before the event dialog (never an instant coin change).
        this.flash = {space: e.space, t: 0, color: kind === 'event' ? C.green : C.white, dur: kind === 'event' ? 0.9 : 0.6}
        if (kind === 'event') app.audio.sfx('roulette')
        // B3: zoom in on the character for ?/star/duel/friend reactions (eased back on the next shot).
        if (['event', 'star', 'duel', 'friend'].includes(kind)) yield* this.shot(this.focusOf(e.player), {zoom: REACT_ZOOM, dur: 0.6})
        yield kind === 'event' ? 0.6 : 0.35
        return
      }
      case 'star': {
        const v = this.v(e.player)
        const fromSpace = e.space ? this.spaces.get(e.space) : {x: v.x, y: v.y - 60}
        const card = CARD_POS[this.order.indexOf(e.player)] ?? CARD_POS[0]
        if (e.space) this.starShown = false
        const s0 = this.cam.toScreen(fromSpace.x, fromSpace.y - 30)
        this.flyers.push({x0: s0.x, y0: s0.y, x1: card[0] + 46, y1: card[1] + 28, t: 0, dur: 0.8})
        app.audio.jingle('star_get')
        yield 0.8
        v.stars = e.stars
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
        app.audio.sfx('whoosh')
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
      const w = measure(g, this.prompt, 11) + 20
      g.fillStyle = 'rgba(0,0,145,0.8)'
      g.fillRect(320 - w / 2, 292, w, 20)
      text(g, this.prompt, 320, 306, {size: 11, color: C.white, align: 'center', alpha: 0.75 + 0.25 * Math.sin(this.t * 6)})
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
      if (img) g.drawImage(img, s.x - h, s.y - h, TILE, TILE)
      if (this.flash?.space === s.id) {
        const f = this.flash, dur = f.dur ?? 0.6
        g.save()
        if (f.color === C.green) {
          // `?` landing: green glow on the tile plus an expanding ring
          g.globalAlpha = 0.45 * (1 - f.t / dur)
          g.fillStyle = C.green
          g.beginPath(); g.arc(s.x, s.y, h + 2, 0, Math.PI * 2); g.fill()
        }
        g.globalAlpha = 1 - f.t / dur
        g.strokeStyle = f.color ?? C.white; g.lineWidth = 3
        g.beginPath(); g.arc(s.x, s.y, h + f.t * 40, 0, Math.PI * 2); g.stroke()
        g.restore()
      }
    }
    if (this.starSpace && this.starShown) {
      const s = this.spaces.get(this.starSpace)
      const pop = this.starPop !== undefined ? easeOut(clamp(this.starPop / 0.4, 0, 1)) : 1
      const bob = Math.round(Math.sin(this.t * 3) * 2)
      app.sprites.draw(g, 'nous-girl', 0, s.x + 34, s.y + 6, 0.5)
      const sc = 2 * pop
      starIcon(g, app.assets, s.x - 8 * sc, s.y - 34 + bob - 8 * sc, sc)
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
      g.beginPath(); g.ellipse(x, y + 1, 16, 6, 0, 0, Math.PI * 2); g.stroke()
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
    const n = d.faces.length
    for (let i = 0; i < n; i += 1) {
      const bx = x - (n * 30) / 2 + i * 30 + 1
      const hit = !d.spin && d.shown
      const pop = hit ? easeOut(clamp((this.t - d.hitT) / 0.2, 0, 1)) : 1
      const bob = d.spin ? Math.round(Math.sin(d.t * 8 + i) * 2) : -Math.round(Math.sin(pop * Math.PI) * 6)
      const face = hit ? d.shown[i] : 1 + (Math.floor(d.t * 18 + i * 3) % 10)
      g.fillStyle = C.deep
      g.fillRect(bx - 1, y - 31 + bob, 30, 30)
      diceFace(g, this.app.assets, face, bx, y - 30 + bob, 28)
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
      g.rotate(Math.atan2(uy, ux))
      g.fillStyle = !o.enabled ? C.dim : sel ? C.white : C.peri
      g.strokeStyle = C.deep; g.lineWidth = 2
      g.beginPath(); g.moveTo(s, 0); g.lineTo(-s, -s); g.lineTo(-s / 2, 0); g.lineTo(-s, s); g.closePath()
      g.stroke(); g.fill()
      g.restore()
      if (sel) {
        const label = `${o.label}${o.cost ? ` · ${o.cost} coins` : ''}`
        const w = measure(g, label, 10) + 12
        const lx = from.x + ux * 60, ly = from.y - 14 + uy * 52
        g.fillStyle = C.navy; g.fillRect(lx - w / 2, ly - 10, w, 16)
        text(g, label, lx, ly + 2, {size: 10, color: o.enabled ? C.white : C.dim, align: 'center'})
      }
    })
  }

  drawHUD(g) {
    const app = this.app
    const frame = app.assets.img('assets/ui/frame.png')
    const rows = app.hp.standings ?? []
    const speech = this.widgets.find(w => w instanceof Speech)
    this.order.forEach((id, i) => {
      const v = this.v(id)
      const [x, y] = CARD_POS[i]
      g.save()
      if (speech && (speech.top ? i < 2 : i >= 2)) g.globalAlpha = 0.3
      const base = g.globalAlpha
      nine(g, frame, x, y, CARD_W, CARD_H)
      if (id === this.active) {
        g.strokeStyle = SEAT[v.seat]
        g.globalAlpha = base * (0.6 + 0.4 * Math.sin(this.t * 6))
        g.lineWidth = 2
        g.strokeRect(x + 1, y + 1, CARD_W - 2, CARD_H - 2)
        g.globalAlpha = base
      }
      g.fillStyle = SEAT[v.seat]
      g.fillRect(x + 5, y + 5, 30, 32)
      g.fillStyle = C.deep
      g.fillRect(x + 6, y + 6, 28, 30)
      app.sprites.head(g, id, x + 6, y + 7, 28)
      const rank = rows.find(r => r.id === id)?.rank ?? i + 1
      text(g, v.name.length > 12 ? `${v.name.slice(0, 11)}…` : v.name, x + 40, y + 15, {size: 9, color: C.white})
      text(g, ordinal(rank), x + CARD_W - 7, y + 15, {size: 9, color: rank === 1 ? C.white : C.peri, align: 'right'})
      starIcon(g, app.assets, x + 39, y + 20)
      text(g, String(v.stars), x + 57, y + 33, {size: 11, color: C.white, mono: true})
      coinIcon(g, app.assets, x + 78, y + 22)
      text(g, String(v.coins), x + 93, y + 33, {size: 11, color: C.white, mono: true})
      v.items.slice(0, 3).forEach((it, k) => {
        g.fillStyle = it === 'golden-pipe' ? C.green : C.peri
        g.fillRect(x + CARD_W - 9 - k * 6, y + 25, 4, 9)
      })
      g.restore()
    })
    const label = this.game ? `TURN ${this.round}/${this.rounds}` : 'ORDER ROLL'
    const w = 108
    g.fillStyle = C.navy
    g.fillRect(320 - w / 2, 4, w, 22)
    g.fillStyle = this.frenzy ? C.red : C.peri
    g.fillRect(320 - w / 2, 24, w, 2)
    text(g, label, 320, 20, {size: 13, color: C.white, align: 'center', mono: true})
    if (this.frenzy) text(g, 'FRENZY x2', 320, 38, {size: 9, color: C.red, align: 'center'})
  }

  drawOrderPanel(g) {
    const p = this.orderPanel
    if (!p || p.anim.k <= 0) return
    const k = p.anim.k
    const w = 220, h = 30 + p.rows.length * 22
    const x = 320 - w / 2, y = 64 - (1 - k) * 20
    g.save()
    g.globalAlpha = k
    nine(g, this.app.assets.img('assets/ui/frame.png'), x, y, w, h)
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

// Shell unit tests: registry, roster, audio curves/ducking constants, coroutine, transition cover time.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MINIGAMES, BY_KIND, BY_ID, pickMinigame, MinigameBag} from '../src/minigames/registry.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {equalPowerCurve, DUCK_DB, DUCK_GAIN, DUCK_RAMP, XFADE, AudioDirector} from '../src/audio.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
import {Speech, Menu, Banner, Float, Anim} from '../src/ui/widgets.mjs'
import {Input} from '../src/ui/input.mjs'
import {TitleScene} from '../src/scenes/title.mjs'
import {MinigameScene, howtoTap, RESULT_HOLD} from '../src/scenes/minigame.mjs'
import {SelectScene} from '../src/scenes/select.mjs'
import {ResultsScene} from '../src/scenes/results.mjs'
import {BoardScene, OVERVIEW, landmarkOf} from '../src/scenes/board.mjs'
import {OLYMPUS, BOARD_ART} from '../src/engine/boards/olympus.mjs'
import {BoardGame, rankStandings} from '../src/engine/engine.mjs'
import {chooseAction} from '../src/engine/cpu.mjs'
import * as ui from '../src/ui/draw.mjs'
import {Transition} from '../src/ui/transition.mjs'

const IDS = {
  '4way': [
    'token-rush', 'context-overflow', 'rate-limit-dash', 'merge-conflict', 'grounding-check', 'cache-eviction',
    'scroll-squirm', 'hexagon-olympus', 'domino-rush',
  ],
  '1v3': ['jailbreak-dodge', 'gpu-heist', 'branch-prediction', 'ambrosia-conveyor', 'claw-of-zeus'],
  '2v2': ['pair-programming', 'all-reduce', 'chariot-hockey', 'chariot-coaster'],
  battle: ['benchmark-shootout', 'hades-roulette'],
  duel: ['gradient-descent', 'tug-of-weights'],
}

test('registry imports the 22 minigames grouped by kind (C4)', () => {
  assert.equal(MINIGAMES.length, 22)
  for (const [kind, ids] of Object.entries(IDS)) {
    assert.deepEqual(BY_KIND[kind].map(m => m.id).sort(), [...ids].sort())
    for (const id of ids) {
      const m = BY_ID[id]
      assert.equal(m.kind, kind)
      assert.equal(typeof m.create, 'function')
      assert.ok(m.title && m.rules && m.controls && m.durationSec > 0)
    }
  }
})

test('roulette pick: rows are the kind\'s whole pool (min 3 rows), target row is the game', () => {
  const rng = rngFrom(5)
  const bag = new MinigameBag()
  for (const kind of Object.keys(IDS)) {
    for (let i = 0; i < 50; i += 1) {
      const {game, slots, target} = pickMinigame(kind, rng, bag)
      assert.equal(game.kind, kind)
      assert.equal(slots.length, Math.max(3, IDS[kind].length))
      assert.deepEqual([...new Set(slots.map(s => s.id))].sort(), [...IDS[kind]].sort())
      assert.equal(slots[target], game)
    }
  }
})

test('roster: 35 selectable developers, host excluded, display overrides', () => {
  const source = JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url)))
  const roster = buildRoster(source)
  assert.equal(roster.length, 35)
  assert.equal(new Set(roster.map(r => r.login)).size, 35)
  assert.ok(!roster.some(r => r.login === 'nous-girl'))
  const by = Object.fromEntries(roster.map(r => [r.login, r.name]))
  assert.equal(by.teknium1, 'Teknium')
  assert.equal(by.jquesnelle, 'emozilla')
  assert.equal(by.notwitcheer, 'witcheer')
  assert.ok(roster.every(r => r.role))
})

test('audio: equal-power crossfade keeps power, 9 dB duck with 0.15 s ramps, 0.6-0.8 s fades', () => {
  const out = equalPowerCurve(1, 0), inn = equalPowerCurve(0, 1)
  assert.equal(out[0], 1); assert.equal(out.at(-1), 0); assert.equal(inn[0], 0); assert.equal(inn.at(-1), 1)
  for (let i = 0; i < out.length; i += 1) assert.ok(Math.abs(out[i] ** 2 + inn[i] ** 2 - 1) < 1e-6)
  assert.equal(DUCK_DB, -9)
  assert.ok(Math.abs(20 * Math.log10(DUCK_GAIN) + 9) < 1e-9)
  assert.equal(DUCK_RAMP, 0.15)
  assert.ok(XFADE >= 0.6 && XFADE <= 0.8)
})

test('audio: muted director tolerates missing manifest entries and never throws', () => {
  const a = new AudioDirector({muted: true})
  a.setManifest({bgm: {title: null}, jingles: {}, sfx: {step: null}})
  a.bgm('title'); a.bgm('nope'); a.jingle('missing'); a.sfx('missing'); a.loop('dice_spin').stop(); a.stopBgm()
  assert.deepEqual(a.bgmLog, ['title', 'nope'])
  assert.equal(a.nextMinigameTrack(), 0)
})

test('coroutine: waits scale with dt and carry leftover time', () => {
  const log = []
  const co = new Co((function* () { log.push('a'); yield 0.5; log.push('b'); yield () => log.length > 5; log.push('c') })())
  co.update(0.1); assert.deepEqual(log, ['a'])
  co.update(0.45); assert.deepEqual(log, ['a', 'b'])
  log.push(1, 2, 3, 4); co.update(0.01); assert.equal(log.at(-1), 'c'); assert.ok(co.done)
})

test('transitions: covered (opaque) for at most 0.15 s, onCovered fires once', () => {
  for (const kind of ['iris', 'stripe']) {
    for (const dt of [1 / 60, 8 / 60, 1 / 30]) {
      let fired = 0
      const tr = new Transition(kind, {onCovered: () => { fired += 1 }})
      let t = 0
      while (!tr.done && t < 5) { tr.update(dt); t += dt }
      assert.ok(tr.done)
      assert.equal(fired, 1)
      assert.ok(tr.coveredFor <= 0.15, `${kind} dt=${dt} covered ${tr.coveredFor}`)
    }
  }
})

// The board and the headless runners share this intentionally small canvas surface.
// No roundRect, arc, arcTo, quadraticCurveTo, gradients, ellipse or strokeText.
function canvasRig() {
  const calls = [], stack = []
  const g = {globalAlpha: 1, calls,
    save() { stack.push(g.globalAlpha) }, restore() { g.globalAlpha = stack.pop() },
    measureText(s) { return {width: String(s).length * 6} },
  }
  for (const op of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'fillText', 'fillRect', 'translate', 'scale']) {
    g[op] = (...args) => calls.push([op, ...args])
  }
  return g
}

test('포즈: 플레이어 12장과 진행자 4장의 경로 및 번호는 고정이다', () => {
  assert.deepEqual(ui.POSE, {IDLE: 0, WALK_L: 1, WALK_R: 2, JUMP: 3, ACTION: 4, HURT: 5,
    CHEER: 6, SULK: 7, BACK_IDLE: 8, BACK_L: 9, BACK_R: 10, FALL: 11})
  assert.deepEqual(ui.MC_POSE, {TALK: 0, ANNOUNCE: 1, CLAP: 2, GASP: 3})
  assert.deepEqual(ui.spritePaths('p'), Array.from({length: 12}, (_, i) => `assets/sprites/p/frame_${String(i).padStart(3, '0')}.png`))
  assert.deepEqual(ui.mcPaths(), [0, 1, 2, 3].map(i => `assets/sprites/nous-girl/mc_00${i}.png`))
})

test('포즈: 중간 누락은 번호를 밀지 않고 환호와 MC만 점프 대체를 허용한다', () => {
  const assets = new ui.Assets(), sprites = new ui.Sprites(assets), g = canvasRig(), drawn = []
  g.drawImage = img => drawn.push(img)
  const id = 'nous-girl', paths = ui.spritePaths(id)
  const idle = {width: 100, height: 100}, jump = {width: 110, height: 110}, fall = {width: 120, height: 120}
  assets.images.set(paths[0], idle).set(paths[3], jump).set(paths[11], fall)
  assert.equal(sprites.frames(id)[11], fall)
  for (const pose of [ui.POSE.ACTION, ui.POSE.CHEER, ui.POSE.FALL]) sprites.draw(g, id, pose, 50, 120, 1)
  assert.equal(sprites.height(id, 1, ui.POSE.FALL), 120)
  sprites.drawMC(g, ui.MC_POSE.CLAP, 1, 2)
  assets.images.delete(paths[3]); sprites.drawMC(g, ui.MC_POSE.CLAP, 1, 2)
  assets.images.clear(); sprites.drawMC(g, ui.MC_POSE.TALK, 1, 2)
  const host = {width: 57, height: 96}
  assets.images.set(ui.mcPaths()[1], host); sprites.drawMC(g, ui.MC_POSE.ANNOUNCE, 1, 2)
  assert.deepEqual(drawn, [idle, jump, fall, jump, idle, host])
})

test('공통 프레임: 카드·태그·버튼의 각진 모서리와 눌림 깊이를 유지한다', () => {
  const g = canvasRig(), paths = []
  g.roundRect = (...args) => paths.push(args)
  ui.card(g, 0, 0, 120, 60, {shadow: false})
  ui.pill(g, 10, 4, 60, 20)
  ui.pill(g, 10, 4, 22, 12)
  ui.rankMedal(g, 1, 20, 10, 22)
  assert.deepEqual(paths.splice(0).map(p => p[4]), [6, 5, 3, 3])
  ui.button(g, 20, 40, 96, 34, 'Leave')
  assert.deepEqual(paths.splice(0), [[20, 43, 96, 31, 5], [20, 40, 96, 31, 5]])
  ui.button(g, 20, 40, 96, 34, 'Leave', {pressed: true, r: 4})
  assert.deepEqual(paths, [[20, 43, 96, 31, 4], [20, 42, 96, 31, 4]])
})

test('Olympus: cards, controls and deterministic light render without extended Canvas APIs', () => {
  const draw = t => {
    const g = canvasRig()
    for (const name of ['roundRectPath', 'card', 'pill', 'button', 'keyCap', 'drawRays', 'drawSparkles']) {
      assert.equal(typeof ui[name], 'function', name)
    }
    ui.roundRectPath(g, 0, 0, 6, 10, 50)
    ui.card(g, 0, 0, 120, 80, {rivets: true})
    ui.pill(g, 10, 20, 50, 16, {color: ui.SEAT[3], pulse: true, t})
    ui.keyCap(g, 'Q', 0, 0, ui.C.peri)
    ui.button(g, 0, 40, 100, 24, 'Start', {key: 'F', active: true, t})
    ui.drawRays(g, 150, 90, 100, t)
    ui.drawSparkles(g, t, {x: 20, y: 20, w: 100, h: 100})
    assert.equal(g.globalAlpha, 1)
    assert.ok(g.calls.some(([op, label]) => op === 'fillText' && label === 'Start'))
    return g.calls
  }
  assert.equal(ui.SEAT[3], '#F28DC8')
  assert.deepEqual(draw(1), draw(1))
  assert.notDeepEqual(draw(1), draw(2))
})

test('Olympus: all five item silhouettes differ; the meter clamps and a pressed key sinks', () => {
  const icons = ['double-dice', 'triple-dice', 'steal-item', 'trap-hex', 'golden-pipe']
  assert.equal(typeof ui.itemIcon, 'function')
  const shapes = icons.map(item => {
    const g = canvasRig()
    ui.itemIcon(g, item, 6, 6, 16)
    assert.ok(g.calls.some(([op]) => op === 'fill' || op === 'fillRect'), item)
    return JSON.stringify(g.calls)
  })
  assert.equal(new Set(shapes).size, 5)
  const meter = frac => {
    const g = canvasRig()
    ui.meterBar(g, 0, 0, 80, 10, frac, {color: ui.C.green, t: 1})
    return g.calls
  }
  assert.deepEqual(meter(-1), meter(0)); assert.deepEqual(meter(2), meter(1))
  assert.notDeepEqual(meter(0), meter(0.5)); assert.notDeepEqual(meter(0.5), meter(1))
  const keyY = pressed => {
    const g = canvasRig()
    ui.keyCap(g, 'F', 6, 20, ui.C.green, {pressed})
    return g.calls.find(([op]) => op === 'fillText')[3]
  }
  assert.ok(keyY(true) > keyY(false))
})

test('Olympus: widgets and both wipes tolerate a path-only canvas, speech keeps its two presses', () => {
  const input = new Input(), sounds = [], g = canvasRig()
  const app = {input, audio: {sfx: name => sounds.push(name), blip() {}}, assets: new ui.Assets(), sprites: {draw() {}}}
  const line = new Speech(app, {text: 'Two presses to advance.', seats: [0], top: true})
  input.pointer({x: 320, y: 100}); line.update(0.1); line.draw(g); input.endStep()
  assert.equal(line.complete, true); assert.equal(line.done, false)
  input.pointer({x: 320, y: 100}); line.update(0.1); input.endStep(); line.update(0.3)
  assert.equal(line.done, true)
  assert.deepEqual(sounds, ['dialog_ok'])
  const menu = new Menu(app, {title: 'Star', options: [{label: 'Buy a Star', sub: '20'}, {label: 'Pass'}]})
  const banner = new Banner('Ready!', {sub: 'Olympus'})
  const amount = new Float('+3', 0, 100, {icon: 'coin'})
  for (const w of [menu, banner, amount, new Transition('iris'), new Transition('stripe')]) {
    w.update(0.35); w.draw(g, app)
  }
  assert.equal(g.globalAlpha, 1)
  for (const label of ['Two presses to advance.', 'Buy a Star', 'Ready!', '+3']) {
    assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === label), label)
  }
})

function shellApp() {
  const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))
  const assets = new ui.Assets(), audio = new AudioDirector({muted: true})
  const cast = [], actions = []
  const sprites = new ui.Sprites(assets)
  sprites.draw = (_, id) => cast.push(id)
  return {assets, roster, sprites, cast, actions, audio, params: {}, hp: {}, rng: rngFrom(3), input: new Input(),
    startSelect() { actions.push('select') }, startTitle() { actions.push('title') },
    startGame(players) { actions.push(players.map(p => p.seat)) },
  }
}

function boardRig({cpu = true, count = 4, speed = 1, auto = false} = {}) {
  const app = shellApp()
  app.params = {seed: 3, speed, auto}
  app.hp.events = []
  const players = app.roster.slice(0, count).map(({login: id, name}, seat) => ({id, name, seat, cpu}))
  const b = new BoardScene(app, players)
  const step = (key, seat = 0) => {
    if (key) app.input.fresh.add(`${seat}:${key}`)
    b.update(1 / 60); app.input.endStep()
  }
  const until = (fn, seconds = 35) => {
    for (let i = 0; i < seconds * 60 && !fn(); i++) step()
    assert.ok(fn(), `board condition at ${b.t.toFixed(2)}: ${fn}`)
  }
  return {b, app, step, until}
}

function trackPoses(app, draw) {
  const seen = new Map()
  app.sprites.draw = (_, id, pose) => seen.set(id, pose)
  app.sprites.drawMC = (_, pose) => seen.set('mc', pose)
  return () => { seen.clear(); draw(canvasRig()); return seen }
}

test('보드 포즈: 북행 두 걸음 뒤 잠시 정지하고 앞을 보며, 주사위 타격은 점프와 구분한다', () => {
  const {b, app, step, until} = boardRig(), player = b.order[0]
  const frame = trackPoses(app, g => b.drawPlayers(g))
  b.co = new Co(b.play([{type: 'move', player, from: 'L9', to: 'L10', remaining: 0},
    {type: 'land', player, space: 'L10', kind: 'blue'}]))
  step(); assert.equal(frame().get(player), ui.POSE.BACK_L)
  until(() => b.v(player).walk > 0.12); assert.equal(frame().get(player), ui.POSE.BACK_R)
  until(() => b.v(player).space === 'L10'); assert.equal(frame().get(player), ui.POSE.BACK_IDLE)
  until(() => b.co.done); assert.equal(frame().get(player), ui.POSE.JUMP)
  until(() => b.v(player).jumpT <= 0); assert.equal(frame().get(player), ui.POSE.IDLE)
  const roll = boardRig()
  const hit = trackPoses(roll.app, g => roll.b.drawPlayers(g))
  roll.until(() => roll.b.v(player).dice?.shown)
  assert.equal(hit().get(player), ui.POSE.ACTION)
})

test('보드 포즈: 손실·보상·별 거절·꼴찌 룰렛은 이벤트가 끝나면 해제된다', () => {
  for (const [event, pose] of [
    [{type: 'coins', amount: -3, balance: 7, reason: 'red'}, ui.POSE.HURT],
    [{type: 'trap-trigger', space: 'L0'}, ui.POSE.HURT],
    [{type: 'star', stars: 1}, ui.POSE.CHEER],
    [{type: 'item', action: 'get', item: 'double-dice'}, ui.POSE.CHEER],
    [{type: 'star-skip'}, ui.POSE.SULK],
    [{type: 'frenzy-roulette', prize: 'coins-10'}, ui.POSE.SULK],
  ]) {
    const {b, app, step, until} = boardRig(), player = b.order[0]
    const frame = trackPoses(app, g => b.drawPlayers(g))
    b.co = new Co(b.playOne({...event, player}))
    step(); assert.equal(frame().get(player), pose, event.type)
    until(() => b.co.done); assert.equal(frame().get(player), ui.POSE.IDLE, event.type)
  }
})

// 엔진의 실제 정산을 사용한다. 마지막 라운드의 보너스 스타는 다음 장면에서만 보인다.
function ceremonyRig({duel = false, draw = false, seed = 5, rounds = 1, stop = 'results', internal = false} = {}) {
  const {app, b} = boardRig({cpu: false})
  const [a, b2, c, d] = b.order
  b.game = new BoardGame(OLYMPUS, {players: b.order, seed, rounds, star: 'L27',
    coins: {[a]: 18, [b2]: 16, [c]: 13, [d]: 12}})
  if (!duel) {
    while (b.game.state.phase !== 'minigame') b.dispatch(chooseAction(b.game.state))
  }
  const pending = duel ? {kind: 'duel'} : b.game.state.pending
  const mg = BY_KIND[pending.kind][0]
  const result = {ranking: duel ? [d, a] : [d, c, a, b2], winners: draw ? [] : [d]}
  let frames = 0
  const scene = new MinigameScene(app, {mg: {...mg, create: ctx => ({
    update() {
      if (internal && ++frames === 1) ctx.sfx('finish')
      return internal && frames < 80 ? null : result
    },
    draw(g) { g.fillText('FIELD', 45, 220) },
  })},
    board: b, pending, duel: duel && {player: a, rival: d, stake: 10}})
  app.hp.minigamesPlayed = []; app.hp.duelsPlayed = []
  app.wipe = (_, {onCovered}) => onCovered()
  app.backToBoard = events => app.actions.push(events)
  app.toResults = data => app.actions.push(new ResultsScene(app, data))
  const tick = () => { scene.update(1 / 60); app.input.endStep() }
  for (let i = 0; i < 450 && scene.stage !== stop; i++) {
    if (scene.stage === 'rules') app.input.pointer({x: 220, y: 325})
    tick()
  }
  assert.equal(scene.stage, stop)
  const to = sec => { while (scene.stage === stop && scene.stageT + 1e-8 < sec) tick() }
  const frame = () => {
    const g = canvasRig(); scene.drawResults(g)
    return g.calls.filter(([op]) => op === 'fillText').map(c => c[1])
  }
  return {app, b, scene, frame, to, tick}
}

test('finishHold: 호루라기 한 번, 경기장 위 2.4초, 아이리스가 덮인 뒤에만 정산', () => {
  for (const internal of [false, true]) {
    const {scene, app, b, tick, to} = ceremonyRig({stop: 'finishHold', internal})
    assert.equal(app.hp.stage, 'finishHold')
    const sounds = () => app.audio.trace.filter(e => e.name === 'finish')
    assert.equal(sounds().length, 1)
    const frame = () => {
      const g = canvasRig(); scene.draw(g)
      return g.calls.filter(([op]) => op === 'fillText').map(c => c[1])
    }
    let covered
    app.wipe = (kind, opts) => { assert.equal(kind, 'iris'); covered = opts.onCovered }
    for (const sec of [0.1, 1.2, 2.35]) {
      to(sec)
      app.input.pointer({x: 320, y: 200}); tick()
      const words = frame()
      assert.equal(words[0], 'FIELD')
      assert.ok(words.includes('FINISH!') && !words.includes('BOARD STANDINGS'))
      assert.equal(scene.stage, 'finishHold')
      assert.equal(covered, undefined)
    }
    to(2.4)
    assert.equal(typeof covered, 'function')
    assert.equal(b.game.state.phase, 'minigame')
    assert.equal(app.hp.minigamesPlayed.length, 0)
    covered(); tick()
    assert.equal(scene.stage, 'results')
    assert.equal(app.hp.minigamesPlayed.length, 1)
    assert.equal(sounds().length, 1)
  }
})

test('시상식: 마지막 라운드 2→1위, 지급 중간값·역전 배지·효과음, 한 번만 정산', () => {
  const {app, b, scene, frame, to} = ceremonyRig()
  const winner = b.order[3]
  assert.deepEqual(scene.beforeBoard?.[1], {id: winner, stars: 0, coins: 15, rank: 2})
  assert.deepEqual(scene.afterBoard[0], {id: winner, stars: 0, coins: 25, rank: 1})
  assert.ok(b.game.state.players.some(p => p.stars > 0))
  to(1); assert.ok(!frame().includes('BOARD STANDINGS'))
  to(2.25); const mid = frame()
  assert.ok(mid.includes('BOARD STANDINGS') && mid.some(n => +n > 15 && +n < 25 && +n !== 21))
  assert.ok(!mid.includes('NEW 1ST!'))
  to(3.85); const end = frame()
  assert.ok(end.includes('25') && end.includes('NEW 1ST!'))
  assert.deepEqual(frame(), end)
  const sounds = app.audio.trace.map(e => e.name)
  assert.ok(sounds.includes('coin_one') && sounds.includes('coin_gain'))
  assert.equal(sounds.filter(n => n === 'bonus').length, 1)
  to(4.85); assert.equal(app.actions.length, 0)
  to(5.0); assert.equal(app.actions.length, 1)
  const [finale] = app.actions
  assert.ok(finale instanceof ResultsScene, '마지막 미니게임에서 보드로 돌아가지 않는다')
  assert.equal(finale.board, b)
  assert.deepEqual(finale.events, scene.events.filter(e => ['bonus-star', 'results'].includes(e.type)))
  assert.equal(b.v(winner).coins, 25, '마지막 보상은 무대에 들어가기 전에 반영한다')
  finale.enter()
  assert.equal(app.hp.stage, 'pre')
  assert.deepEqual(app.hp.standings.map(({name, ...r}) => r), scene.afterBoard)
  assert.equal(b.game.trace.filter(e => e.action.type === 'minigame-result').length, 1)
})

test('시상식: 배틀 기여금과 실제 분배, 결투는 관전자까지 표시하고 보드 정산은 보류', () => {
  const battle = ceremonyRig({seed: 3, rounds: 10})
  battle.to(2.0)
  assert.ok(battle.frame().includes('BATTLE POT 8c!'))
  assert.deepEqual(battle.scene.cards.map(c => c.delta), [-2, -2, 0, 4])
  assert.equal(battle.scene.flights.filter(f => !f.to.id).reduce((sum, f) => sum + f.value, 0), 8)
  assert.deepEqual(battle.scene.afterBoard.map(p => p.coins), [19, 17, 16, 10])
  battle.to(5.0); assert.deepEqual(battle.app.actions, [battle.scene.events], '중간 라운드만 보드로 복귀')
  for (const draw of [false, true]) {
    const {scene, b, to, frame, app} = ceremonyRig({duel: true, draw})
    to(3.85)
    assert.equal(scene.cards.length, 4)
    assert.deepEqual(scene.cards.map(c => c.delta), draw ? [0, 0, 0, 0] : [-10, 0, 0, 10])
    assert.equal(scene.flights.length, draw ? 0 : 10)
    assert.ok(scene.flights.every(f => f.from.id === b.order[0] && f.to.id === b.order[3]))
    assert.equal(frame().includes('NEW 1ST!'), !draw)
    assert.equal(app.audio.trace.some(e => e.name === 'bonus'), !draw)
    assert.deepEqual(b.game.trace, [])
  }
})

test('시상식: 최소 홀드 이후 A와 클릭 각각 한 번으로 건너뛴다', () => {
  for (const click of [true, false]) {
    const {app, to, tick} = ceremonyRig()
    const press = () => { if (click) app.input.pointer({x: 40, y: 60}); else app.input.fresh.add('3:a'); tick() }
    to(RESULT_HOLD - 0.1); press(); assert.deepEqual(app.actions, [])
    to(RESULT_HOLD); press(); assert.equal(app.actions.length, 1)
    assert.ok(!app.input.anyPressed('a'))
  }
})

test('보드: 실제 스타 구매 후 유성 추적 → 신전 배너 → 플레이어 복귀, 룰렛 스타는 이동하지 않는다', () => {
  const {b, app, step, until} = boardRig()
  const player = b.active = b.order[0], v = b.v(player)
  b.game = new BoardGame(OLYMPUS, {players: b.order, seed: 2, start: 'L6', star: 'L7', coins: {[player]: 25}})
  b.starSpace = 'L7'
  const from = b.spaces.get('L7'), to = b.spaces.get('L27')
  Object.assign(v, {space: from.id, x: from.x, y: from.y, coins: 25})
  b.aim(b.focusOf(player), {zoom: 1.3}); b.cam.update(1)
  b.dispatch({type: 'roll'})
  const events = b.dispatch({type: 'choose', option: 'buy'})
  const star = events.find(e => e.type === 'star')
  assert.equal(star.next, to.id)
  b.co = new Co(b.play(events.slice(0, events.indexOf(star) + 1)))
  until(() => b.flyers.length); assert.equal(v.stars, 0)
  until(() => b.starMeteor || b.co.done)
  assert.ok(b.starMeteor && !b.starShown, '이전 칸에서 승천을 시작한다')
  assert.equal(v.stars, 1); assert.equal(v.coins, 5)
  until(() => b.starMeteor?.phase === 'flight')
  const start = b.t
  assert.equal(b.cam.zoom, 0.72)
  assert.equal(app.audio.bgmLog.at(-1), 'star_show')
  until(() => b.t >= start + 0.65)
  assert.equal(b.starSpace, from.id)
  assert.ok(Math.abs(b.cam.x - (from.x + to.x) / 2) < 70 && b.cam.y < (from.y + to.y) / 2 - 100)
  const draw = () => { const g = canvasRig(); b.draw(g); return g.calls }
  assert.deepEqual(draw(), draw())
  until(() => b.starSpace === to.id && b.starShown)
  assert.ok(Math.abs(b.t - start - 1.3) < 0.05)
  until(() => b.cam.settled)
  assert.equal(b.cam.zoom, 1.08)
  assert.ok(draw().some(([op, label]) => op === 'fillText' && label === 'NEW STAR · Colosseum Gate!'))
  assert.ok(app.cast.includes('nous-girl'))
  until(() => b.co.done)
  assert.ok(!b.starMeteor && b.cam.settled && b.cam.zoom === 1.06)
  assert.equal(app.audio.bgmLog.at(-1), 'board')
  assert.ok(Math.abs(b.screenOf(player).x - 320) < 1)
  b.co = new Co(b.playOne({...star, space: null, reason: 'frenzy', stars: 2, next: 'L14'}))
  for (let i = 0; i < 600 && !b.co.done; i++) { step(); assert.ok(!b.starMeteor) }
  assert.ok(b.co.done && v.stars === 2 && b.starSpace === to.id)
  assert.equal(app.rng(), rngFrom(3)())
})

test('올림포스: 모든 칸을 좌표로 분류하며 여섯 스타 위치는 다섯 랜드마크에 속한다', () => {
  const names = OLYMPUS.spaces.map(landmarkOf)
  assert.equal(names.length, 56)
  assert.equal(new Set(names).size, 5)
  assert.deepEqual(OLYMPUS.starSpots.map(id => {
    const {x, y} = OLYMPUS.spaces.find(s => s.id === id)
    return landmarkOf({x, y})
  }), ['Cloud Shrine', 'Thunder Temple', "Athena's Plaza", 'Colosseum Gate', 'Marble Terrace', "Athena's Plaza"])
})

test('How-to-Play: wide preview, separate objective and controls, four key sets and exact action hit areas', () => {
  const {app, b} = boardRig({cpu: false})
  for (const mg of MINIGAMES) {
    const scene = new MinigameScene(app, {mg, board: b, pending: {kind: mg.kind}})
    scene.showHowTo(); scene.anim.update(1)
    const g = canvasRig(), preview = {width: 640, height: 360}
    app.assets.images.set(`assets/bg/mg/${mg.id}.png`, preview)
    g.drawImage = (...args) => g.calls.push(['image', ...args])
    scene.draw(g)
    const [, , , , , , x, y, w, h] = g.calls.find(([op, im]) => op === 'image' && im === preview)
    const labels = g.calls.filter(([op]) => op === 'fillText')
    const at = name => labels.find(([, s]) => s === name)
    assert.ok(at('OBJECTIVE'), mg.id)
    assert.ok(w > 272 && w * 9 === h * 16 && y + h < 232)
    assert.ok(at('OBJECTIVE')[2] > x + w && at('CONTROLS')[3] > at('OBJECTIVE')[3])
    for (const key of ['F', 'Q', '↵', '⌫', 'H', 'U', '0', '.']) {
      assert.ok(labels.some(([, s, , y]) => s === key && y > 230 && y < 305), `${mg.id} ${key}`)
    }
    for (const [label, choice] of [['START', 'start'], ['PRACTICE', 'practice']]) {
      const [, , x, y] = at(label)
      assert.equal(howtoTap({x, y}), choice)
    }
    assert.equal(howtoTap({x: 320, y: 330}), null)
  }
})

test('개인 화면: 사람 한 명의 실제 좌석을 넘기고 조작 안내와 입력을 장면 안에서만 바꾼다', () => {
  const {app, b} = boardRig()
  b.order = [b.order[2], b.order[0], b.order[3]] // P2가 빠져 P3의 입력 인덱스는 1이다.
  const target = new EventTarget()
  app.input.attach(target)
  for (const [humans, seat] of [[[2], 2], [[0], 0], [[0, 2], null], [[], null]]) {
    for (const id of b.order) b.v(id).cpu = !humans.includes(b.v(id).seat)
    const scene = new MinigameScene(app, {mg: BY_ID['rate-limit-dash'], board: b, pending: {kind: '4way'}})
    scene.enter(); scene.showHowTo(); scene.anim.update(1)
    const ctx = scene.makeCtx(rngFrom(3)), g = canvasRig()
    assert.equal(ctx.viewerSeat, seat)
    assert.equal(app.input.localSeat, seat)
    scene.draw(g)
    const labels = g.calls.filter(([op, , , y]) => op === 'fillText' && y > 230 && y < 305).map(c => c[1])
    assert.equal(labels.includes('Arrows'), seat !== null)
    if (seat !== null) {
      assert.deepEqual([...new Set(labels.filter(s => /^P[1-4]$/.test(s)))], [`P${seat + 1}`])
      assert.ok(labels.includes('C') && labels.includes('X'))
      assert.match(labels.join(' '), /Click/); assert.match(labels.join(' '), /Mouse/)
      const i = seat === 2 ? 1 : 0
      target.dispatchEvent(Object.assign(new Event('keydown'), {code: 'ArrowLeft'}))
      assert.ok(ctx.input.down(i, 'left'))
      app.input.pointer({x: 418, y: 330}); assert.equal(scene.howtoChoice(), 'practice')
      assert.ok(!ctx.input.pressed(i, 'a'))
      target.dispatchEvent(Object.assign(new Event('keydown'), {code: 'Space'}))
      assert.equal(scene.howtoChoice(), 'start')
    } else assert.ok(labels.includes('P1') && labels.includes('P3') && labels.includes('P4'))
    scene.leave(); assert.equal(app.input.localSeat, null)
    assert.ok(!app.input.anyPressed('a') && !app.input.codeDown('ArrowLeft'))
  }
})

test('개인 PC: 보드와 같은 좌석이라도 이전 포인터를 경기 조준에 사용하지 않는다', () => {
  const {app, b} = boardRig({cpu: false, count: 1})
  b.enter()
  app.input.pointer({x: 20, y: 300})
  const scene = new MinigameScene(app, {mg: BY_ID['grounding-check'], board: b, pending: {kind: '4way'}})
  scene.enter()
  assert.equal(app.input.localSeat, 0)
  assert.equal(app.input.pointerPos, null)
  app.input.pointer({x: 412, y: 179})
  assert.deepEqual(scene.makeCtx(rngFrom(3)).input.pointer(0), {x: 412, y: 179})
  scene.leave()
  assert.equal(app.input.localSeat, 0)
  assert.equal(app.input.pointerPos, null)
})

test('How-to-Play: practice timer clears the opening hint in Hot Potato Bomb', () => {
  const {app, b} = boardRig({cpu: false})
  const scene = new MinigameScene(app, {mg: BY_ID['merge-conflict'], board: b, pending: {kind: '4way'}})
  const g = canvasRig(); app.logError = msg => assert.fail(msg)
  for (const op of ['setTransform', 'arc', 'clip', 'rotate', 'drawImage', 'rect']) g[op] = () => {}
  scene.stage = 'practice'; scene.practiceInst = scene.mg.create(scene.makeCtx(rngFrom(3)))
  scene.drawPractice(g)
  const hint = g.calls.find(([op, s]) => op === 'fillText' && /^Press the shown/.test(s))
  const timer = g.calls.find(([op, s]) => op === 'fillText' && /^PRACTICE/.test(s))
  assert.ok(timer[2] - timer[4] / 2 > hint[2] + hint[4] / 2, 'practice tag stays beyond hint text')
  scene.practiceInst.dispose()
})

test('How-to-Play (PC): X does not launch practice, P launches practice, X exits practice early', () => {
  const {app, b} = boardRig({cpu: false})
  for (const id of b.order) b.v(id).cpu = b.v(id).seat !== 0
  app.input = new Input()
  const target = new EventTarget()
  app.input.attach(target)
  const key = code => {
    target.dispatchEvent(Object.assign(new Event('keydown'), {code}))
    target.dispatchEvent(Object.assign(new Event('keyup'), {code}))
  }
  const scene = new MinigameScene(app, {mg: BY_ID['token-rush'], board: b, pending: {kind: '4way'}})
  scene.enter()
  scene.showHowTo()
  scene.anim.update(1)
  scene.stageT = 1
  const g = canvasRig()
  for (const op of ['setTransform', 'arc', 'clip', 'rotate', 'drawImage', 'rect']) g[op] = () => {}
  scene.drawHowTo(g)
  const labels = g.calls.filter(([op]) => op === 'fillText').map(([, s]) => s)
  assert.ok(labels.includes('P'), 'PC practice keycap shows P')
  key('KeyX')
  assert.equal(scene.howtoChoice(), null, 'X on rules card does not start practice')
  app.input.endStep()
  key('KeyP')
  assert.equal(scene.howtoChoice(), 'practice', 'P on rules card starts practice')
  scene.leave()
})

test('input: solo aliases are edges and holds, never shared with P2 or carried into multiplayer', () => {
  const input = new Input(), target = new EventTarget()
  input.attach(target)
  const key = (code, type = 'keydown') => target.dispatchEvent(Object.assign(new Event(type), {code}))
  input.setHumanSeats([0])
  for (const code of ['Space', 'Enter']) {
    key(code)
    assert.ok(input.take(0, 'a'), code); assert.ok(!input.take(0, 'a'))
    assert.ok(!input.down(1, 'a')); input.endStep(); assert.ok(input.down(0, 'a'))
    key('KeyF'); key(code, 'keyup'); assert.ok(input.down(0, 'a'))
    key('KeyF', 'keyup'); input.endStep(); assert.ok(!input.down(0, 'a'))
  }
  for (const seats of [[0, 1], [0, 2, 3], [0, 1, 2, 3], [1]]) {
    input.setHumanSeats(seats); key('Space'); key('Enter')
    assert.equal(input.pressed(0, 'a'), false); assert.ok(input.take(1, 'a'))
    target.dispatchEvent(new Event('blur')); input.endStep(); assert.ok(!input.down(1, 'a'))
  }
})

test('개인 PC: 모든 이동·확인 키는 지정 좌석만 누르고 공유 모드에서는 원래 좌석을 따른다', () => {
  const input = new Input(), target = new EventTarget()
  input.attach(target)
  const key = (code, type = 'keydown') => target.dispatchEvent(Object.assign(new Event(type), {code}))
  assert.equal(input.localSeat, null)
  for (const seat of [0, 1, 2, 3]) {
    input.setLocalSeat(seat)
    for (const [action, codes] of Object.entries({up: ['KeyW', 'ArrowUp'], left: ['KeyA', 'ArrowLeft'],
      down: ['KeyS', 'ArrowDown'], right: ['KeyD', 'ArrowRight'], a: ['KeyC', 'KeyZ', 'Space', 'KeyF', 'Enter'], back: ['KeyX', 'KeyQ', 'Escape', 'Backspace']})) {
      for (const code of codes) {
        key(code)
        assert.deepEqual([...input.fresh], [`${seat}:${action}`], code)
        input.endStep(); assert.ok(input.down(seat, action))
        key(code, 'keyup'); assert.ok(!input.down(seat, action))
      }
    }
    key('KeyD'); key('ArrowRight'); key('KeyD', 'keyup')
    assert.ok(input.down(seat, 'right'))
  }
  input.setLocalSeat(null)
  assert.ok(!input.anyPressed('right') && !input.down(3, 'right'))
  for (const code of ['KeyF', 'Enter', 'KeyH', 'Numpad0', 'Space']) key(code)
  assert.deepEqual([...input.fresh], ['0:a', '1:a', '2:a', '3:a'])
})

test('개인 PC: 논리 좌표와 한 스텝의 슬라이드·클릭은 해당 좌석에서만 읽힌다', () => {
  const input = new Input(), target = new EventTarget(), view = input.view([0, 3])
  input.attach(target, (x, y) => ({x: x / 2, y: y / 2}))
  const fire = (type, clientX, button = 0) => target.dispatchEvent(Object.assign(new Event(type), {clientX, clientY: 80, button}))
  assert.equal(input.pointerPos, null)
  input.setLocalSeat(3)
  assert.equal(view.pointer(1), null); assert.equal(view.swipe(1), 0)
  fire('pointermove', 200); assert.equal(view.swipe(1), 0)
  fire('pointermove', 180); fire('pointermove', 140)
  assert.deepEqual(view.pointer(1), {x: 70, y: 40}); assert.equal(view.swipe(1), -30)
  assert.equal(view.pointer(0), null); assert.equal(view.swipe(0), 0)
  fire('pointerdown', 142, 2); assert.ok(!input.anyPressed('a'))
  fire('pointerdown', 144)
  assert.ok(input.mouseDown && input.mouseFresh && view.pressed(1, 'a') && !view.pressed(0, 'a'))
  assert.deepEqual(input.takeTaps(), [{x: 72, y: 40}]); assert.ok(!view.pressed(1, 'a'))
  input.endStep()
  assert.deepEqual(view.pointer(1), {x: 72, y: 40}); assert.equal(view.swipe(1), 0)
  assert.ok(view.down(1, 'a') && !input.mouseFresh)
  target.dispatchEvent(Object.assign(new Event('keydown'), {code: 'Space'}))
  fire('pointerup', 144); assert.ok(!input.mouseDown && view.down(1, 'a'))
  fire('pointerdown', 144); input.takeTaps(); assert.ok(view.pressed(1, 'a'))
  fire('blur'); assert.ok(!input.mouseDown && !view.down(1, 'a')); assert.equal(view.pointer(1), null)
  fire('pointerdown', 150); input.endStep(); fire('pointercancel')
  assert.ok(!view.down(1, 'a')); assert.equal(view.pointer(1), null)
  input.setLocalSeat(null); fire('pointerdown', 170); fire('pointermove', 210)
  assert.ok(view.pressed(0, 'a')); assert.equal(view.pointer(0), null); assert.equal(view.swipe(0), 0)
})

test('board: finishing a solo game restores Enter to P2 before the next seat selection', () => {
  const {b, app, step, until} = boardRig({cpu: false, count: 1})
  const target = new EventTarget()
  app.input.attach(target)
  assert.ok(app.input.solo)
  let finished = false
  app.toResults = () => { finished = true }
  b.resume([{type: 'minigame-result'}, {type: 'results'}])
  until(() => finished)
  target.dispatchEvent(Object.assign(new Event('keydown'), {code: 'Enter'}))
  assert.ok(app.input.pressed(1, 'a')); assert.ok(!app.input.pressed(0, 'a'))
  step()
})

test('보드: 순서 결정과 시작금은 intro_order, 첫 별 소개는 star_show, 턴 배너 뒤 board', () => {
  const {app, b, until} = boardRig()
  b.enter()
  until(() => b.orderRanks)
  assert.deepEqual(app.audio.bgmLog, ['intro_order'])
  assert.ok([...b.view.values()].every(p => p.coins === 0))
  until(() => b.game)
  assert.equal(app.audio.trace.filter(e => e.name === 'coin_big').length, 1)
  assert.ok(b.game.state.players.every(p => p.coins === 10 && b.v(p.id).coins === p.coins))
  assert.equal(app.audio.bgmLog.at(-1), 'intro_order')
  const name = landmarkOf(b.spaces.get(b.starSpace))
  until(() => b.widgets.some(w => w.title?.includes(name)))
  assert.equal(b.widgets.find(w => w.title.includes(name)).hold, 2.0)
  assert.equal(app.audio.bgmLog.at(-1), 'star_show')
  until(() => b.active)
  assert.deepEqual(app.audio.bgmLog, ['intro_order', 'star_show', 'board'])
})

test('보드: 일반·프렌지·잔액 제한 시 실제 금액만 한 닢씩 증감하고, 손실음은 매번 울린다', () => {
  for (const amount of [3, -3, 6, -6, -2, 1]) {
    const {app, b, step} = boardRig(), player = b.order[0], v = b.v(player)
    const before = v.coins = amount === -2 ? 2 : amount === 1 ? 998 : 10
    const reason = amount < 0 ? 'red' : 'blue', balance = before + amount
    b.co = new Co(b.playOne({type: 'coins', reason, player, amount, balance}))
    const seen = [before]
    for (let i = 0; i < 180 && !b.co.done; i++) {
      step()
      if (seen.at(-1) !== v.coins) {
        seen.push(v.coins)
        assert.equal(app.hp.standings.find(p => p.id === player).coins, v.coins)
      }
    }
    assert.ok(b.co.done)
    assert.deepEqual(seen, Array.from({length: Math.abs(amount) + 1}, (_, i) => before + Math.sign(amount) * i))
    const cues = app.audio.trace.filter(e => e.op === 'sfx').map(e => e.name)
    assert.deepEqual(cues, amount < 0 ? Array(-amount).fill('coin_lose') : amount === 1 ? ['coin_one'] : Array(amount / 3).fill('coin_gain'))
  }
})

test('보드: 턴 배너 뒤 0.25초, 주사위 타격 뒤 0.95초, 턴 종료 뒤 0.85초 숨을 고른다', () => {
  for (const cpu of [false, true]) {
    const {b, until, step} = startTurn({cpu, count: 2})
    b.co = new Co(b.loop())
    until(() => b.widgets.some(w => w instanceof Banner))
    assert.equal(b.cam.shot.dur, 0.9)
    assert.equal(b.widgets[0].hold, cpu ? 0.85 : 1.1)
    until(() => !b.widgets.length)
    const closed = b.t, v = b.v(b.active)
    until(() => v.dice || b.widgets.some(w => w instanceof Menu))
    assert.ok(Math.abs(b.t - closed - 0.25) < 0.04)
    if (!cpu) {
      until(() => b.widgets.some(w => w instanceof Menu && w.anim.v === 1))
      step('a'); until(() => v.dice); step('a')
    }
    until(() => v.dice?.shown)
    const hit = b.t
    until(() => !v.dice)
    assert.ok(Math.abs(b.t - hit - 0.95) < 0.04)
    // 같은 시드의 분기에서도 양쪽 모두 첫 경로를 고른다.
    for (let i = 0; i < 1200 && b.game.state.active === v.id; i++) step('a')
    const end = b.t
    until(() => b.active !== v.id)
    assert.ok(Math.abs(b.t - end - 0.85) < 0.04)
  }
})

test('board: opening visits the temple; order and regular spins wait through the very end of a jingle', () => {
  const {b, app, step, until} = boardRig()
  app.audio.jingleRemaining = () => 0.04
  until(() => b.cam.shot?.zoom > 1)
  assert.deepEqual(b.cam.shot.target, {x: 1280, y: 740})
  until(() => b.t >= 20)
  const spins = () => app.audio.trace.filter(e => e.name === 'dice_spin').length
  assert.equal(spins(), 0)
  app.audio.jingleRemaining = () => 0
  until(() => spins() === 1)
  assert.ok([...b.view.values()].every(v => v.dice?.spin))
  const roll = () => b.rollDice(b.v(b.order[0]))
  until(() => b.game)
  app.audio.jingleRemaining = () => 0.04
  b.co = new Co(roll()); step(); assert.equal(spins(), 1)
  app.audio.jingleRemaining = () => 0
  step(); assert.equal(spins(), 2)
  assert.equal(app.audio.trace.filter(e => e.name === 'turn_start').length, 1)
})

test('board: marble plaza has four fixed stands; one static blit per frame and a single Frenzy rebuild', t => {
  const {b, app} = boardRig()
  const xs = [...b.view.values()].map(v => v.x)
  assert.deepEqual(xs.slice(1).map((x, i) => x - xs[i]), [56, 56, 56])
  assert.equal(OVERVIEW, 0.25)
  assert.equal(b.spaces.size, 56)
  assert.deepEqual([...b.spaces.values()], OLYMPUS.spaces)
  for (const v of b.view.values()) for (const id of ['L1', 'L39']) {
    const tile = b.spaces.get(id)
    assert.ok(Math.abs(v.x - tile.x) > 60 || tile.y - v.y > 80, 'players clear both adjacent tiles')
  }
  const orig = globalThis.OffscreenCanvas
  t.after(() => { if (orig) globalThis.OffscreenCanvas = orig; else delete globalThis.OffscreenCanvas })
  const rig = () => {
    const g = canvasRig()
    g.drawImage = (...args) => g.calls.push(['blit', ...args])
    return g
  }
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this.g = rig() }
    getContext() { return this.g }
  }
  app.assets.img = path => path.startsWith('assets/ui/spaces/') || path === BOARD_ART.image ? path : null
  const g = rig()
  b.draw(g); b.draw(g)
  const baked = b.bakedBoard
  assert.deepEqual([baked.width, baked.height], [2560, 1440])
  const shops = baked.g.calls.filter(([op, src]) => op === 'blit' && src === 'assets/ui/spaces/shop.png')
  assert.deepEqual(shops.map(c => c.slice(2)), [[221, 578, 56, 56], [2283, 578, 56, 56]])
  assert.ok(baked.g.calls.some(([op, label]) => op === 'fillText' && label === 'SHOP'))
  assert.equal(g.calls.filter(([op, src]) => op === 'blit' && src === baked).length, 2)
  const tiles = () => b.bakedBoard.g.calls.filter(([op]) => op === 'blit').map(c => c[1])
  assert.equal(tiles().filter(path => path === BOARD_ART.image).length, 1)
  assert.ok(baked.g.calls.some(([op, label]) => op === 'fillText' && label === 'START'))
  assert.ok(tiles().includes('assets/ui/spaces/friend.png'))
  assert.ok(!tiles().includes('assets/ui/spaces/start.png'))
  b.playOne({type: 'frenzy'}).next(); b.draw(g); b.draw(g)
  assert.ok(tiles().includes('assets/ui/spaces/duel.png'))
  assert.ok(!tiles().includes('assets/ui/spaces/friend.png'))
  assert.equal(tiles().filter(path => path === BOARD_ART.image).length, 1)
})

test('board: four dice resolve to overhead ranks for 1.8s before the engine receives the order', () => {
  const {b, app, until} = boardRig()
  until(() => [...b.view.values()].every(v => v.dice?.shown))
  const byRoll = [...b.view.values()].sort((a, b) => b.dice.shown[0] - a.dice.shown[0]).map(v => v.id)
  until(() => b.orderRanks || b.game)
  assert.ok(b.orderRanks, 'ranks replace the dice before turn order is committed')
  const g = canvasRig(), start = b.t
  until(() => b.t > start + 0.5)
  b.drawPlayers(g)
  for (const label of ['1st', '2nd', '3rd', '4th']) assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === label))
  until(() => !b.orderRanks)
  assert.ok(Math.abs(b.t - start - 1.8) < 0.05)
  until(() => b.game)
  assert.deepEqual(b.game.state.order, byRoll)
  assert.equal(app.audio.trace.filter(e => e.name === 'dice_hit').length, 4)
})

test('보드: safeTop은 확대·축소와 타격 중에도 블록·합계·왕관·남은 칸을 HUD 아래에 둔다', () => {
  const {b, until} = boardRig()
  until(() => b.v(b.order[0]).dice)
  const start = b.spaces.get(OLYMPUS.start), v = b.v(b.order[0])
  const screenY = y => b.cam.toScreen(0, y).y
  const centers = g => g.calls.filter(([op, x]) => op === 'translate' && x > 200)
  const order = canvasRig()
  b.drawPlayers(order)
  const dice = centers(order).sort((a, b) => a[1] - b[1])
  assert.equal(dice.length, 4)
  for (const [, , y] of dice) assert.ok(screenY(y - 38) >= 69, `dice top: ${screenY(y - 38)}`)
  assert.ok(dice.slice(1).every((d, i) => d[1] - dice[i][1] >= 72))
  assert.equal(b.cam.zoom, 1.1)
  assert.equal(b.cam.y, start.y - 98)
  for (const zoom of [0.9, 1.06, 1.3]) {
    b.cam.zoom = zoom; b.cam.y = v.y
    for (const pl of b.view.values()) pl.dice = null
    const g = canvasRig()
    v.dice = {spin: false, t: 0, hitT: b.t - 0.09, faces: [1, 1, 1], shown: [10, 7, 9]}
    b.drawDice(g, v, v.x, v.y - 84)
    const cubes = centers(g)
    assert.deepEqual(cubes.map(c => c[1] - cubes[0][1]), [0, 68, 136])
    for (const [, , y] of cubes) assert.ok(screenY(y - 42) >= 69)
    const sum = g.calls.find(([op, label]) => op === 'fillText' && label === '= 26')
    assert.ok(screenY(sum[3] - 16) >= 69)
    g.calls.length = 0
    b.orderRanks = {start: b.t - 0.16, rows: [v]}
    b.drawRank(g, v, v.x, v.y - 84)
    assert.ok(screenY(centers(g)[0][2] - 40) >= 69)
    b.orderRanks = null; v.dice = null; v.counter = 5; v.stepT = b.t - 0.1
    g.calls.length = 0; b.drawPlayers(g)
    assert.ok(screenY(centers(g)[0][2] - 20) >= 69)
  }
})

test('board: multi-dice total and walking counter are readable without extended canvas or blur', () => {
  const {b} = boardRig()
  const v = b.v(b.order[0]), g = canvasRig()
  Object.defineProperty(g, 'shadowBlur', {set() { assert.fail('software blur') }})
  v.dice = {spin: false, t: 0, hitT: 0, faces: [1, 1, 1], shown: [10, 7, 9]}
  b.drawPlayers(g)
  for (const label of ['10', '7', '9', '= 26']) assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === label), label)
  v.dice = null; v.counter = 6
  g.calls.length = 0; b.drawPlayers(g)
  assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === '6'))
})

function startTurn(options, items = []) {
  const rig = boardRig(options), {b} = rig
  const id = b.order[0]
  b.game = new BoardGame(OLYMPUS, {seed: 3, players: b.order, items: {[id]: items}})
  b.v(id).items = items.slice()
  b.starSpace = b.game.state.star
  b.co = new Co(b.turn())
  return rig
}

test('board HUD: framed face crops follow each player and all three bag slots update independently', () => {
  const {b, app} = startTurn({cpu: false})
  const imgs = b.order.map(id => {
    const poses = ui.spritePaths(id).map(path => ({path, width: 100, height: 100}))
    for (const img of poses) app.assets.images.set(img.path, img)
    return poses
  })
  const draw = () => {
    const g = canvasRig()
    g.drawImage = (...args) => g.calls.push(['image', ...args])
    b.drawHUD(g)
    return g.calls
  }
  const v = b.v(b.order[0]); v.jumpT = 0.3
  const empty = draw(), faces = empty.filter(([op]) => op === 'image')
  assert.deepEqual(faces.map(c => c[1]), imgs.map((poses, i) => poses[i ? 0 : 3]))
  for (const [, , , , sw, sh, , , w, h] of faces) {
    assert.ok(sw < 70 && sw === sh && w >= 32 && w === h, 'crop the face, not the entire sprite')
  }
  const centers = new Set()
  for (let slot = 0; slot < 3; slot++) {
    v.items = []; v.items[slot] = 'golden-pipe'
    const full = draw(), change = full.findIndex((c, i) => JSON.stringify(c) !== JSON.stringify(empty[i]))
    assert.ok(change >= 0, `missing item in slot ${slot}`)
    centers.add(full.slice(change).find(([op]) => op === 'translate')[1])
  }
  assert.equal(centers.size, 3)
  v.items = []
  b.apply({type: 'coins', player: v.id, balance: 28, amount: 18})
  const coinY = () => draw().find(([op, s]) => op === 'fillText' && s === '28')[3]
  const rest = coinY(); b.t += 0.18; assert.ok(coinY() < rest)
})

test('보드: 멈춘 HUD만 재사용하고 아이템·메달·코인 변경은 즉시 보인다', t => {
  const {app, b} = startTurn({cpu: true})
  const original = globalThis.OffscreenCanvas
  t.after(() => { if (original) globalThis.OffscreenCanvas = original; else delete globalThis.OffscreenCanvas })
  globalThis.OffscreenCanvas = class {
    g = canvasRig()
    getContext() { return this.g }
  }
  const g = canvasRig(), blits = []
  g.drawImage = img => blits.push(img)
  b.active = b.order[0]; b.updateStandings()
  const v = b.v(b.order[1])
  b.drawHUD(g); b.drawHUD(g)
  assert.equal(blits.length, 6)
  assert.equal(blits[0], blits[3])
  v.items.push('golden-pipe'); b.drawHUD(g)
  assert.notEqual(blits[3], blits[6])
  app.hp.standings[1].rank = 2; b.drawHUD(g)
  assert.ok(blits[9].g.calls.some(([op, label]) => op === 'fillText' && label === '2nd'))
  b.apply({type: 'coins', player: v.id, amount: 2, balance: 12}); b.drawHUD(g)
  assert.ok(g.calls.some(([op, label]) => op === 'fillText' && label === '12'))
})

test('보드 개인 PC: 실제 P3 좌석에 Arrows · C / X를 연결하고 지도에서 같은 키로 복귀', () => {
  const {app, b, until, step} = startTurn({cpu: false, count: 1})
  const player = b.players[0]
  player.seat = b.v(player.id).seat = 2
  b.enter()
  assert.equal(app.input.localSeat, 2)
  const target = new EventTarget()
  app.input.attach(target)
  const key = code => {
    for (const type of ['keydown', 'keyup']) target.dispatchEvent(Object.assign(new Event(type), {code}))
    step()
  }
  until(() => b.widgets.some(w => w instanceof Banner))
  assert.match(b.widgets[0].sub, /P3 · Arrows · C \/ X/)
  const menu = () => b.widgets.find(w => w instanceof Menu && w.anim.v === 1 && w.chosen === null)
  until(menu)
  const g = canvasRig(); menu().draw(g)
  assert.ok(g.calls.some(([op, label]) => op === 'fillText' && label === 'C'))
  key('ArrowUp'); key('KeyC'); until(() => b.mapView && b.cam.settled)
  g.calls.length = 0; b.drawMapHUD(g)
  for (const key of ['Arrows', 'C', 'X']) assert.ok(g.calls.some(([op, label]) => op === 'fillText' && label.startsWith(key)))
  key('KeyX'); until(menu)
  assert.equal(b.mapView, null)
  assert.deepEqual(b.game.trace, [])
})

test('board: action menu tap targets follow the visible rows and skip disabled choices', () => {
  const {b, app, step, until} = startTurn({cpu: false})
  const menu = () => b.widgets.find(w => w instanceof Menu && w.anim.v === 1)
  until(menu)
  const g = canvasRig(); menu().draw(g)
  const tap = label => {
    const [, , x, y] = g.calls.find(([op, s]) => op === 'fillText' && s === label)
    app.input.pointer({x, y: y - 5}); step()
  }
  assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === 'F'), 'show the seat confirm key')
  tap('Use Item'); assert.equal(menu().chosen, null)
  tap('View Board'); until(() => b.mapView)
})

test('board: inspect the map with arrows and WASD, return without rolling, then use a real item', () => {
  const {b, app, step, until} = startTurn({cpu: false}, ['double-dice'])
  const menu = () => b.widgets.find(w => w instanceof Menu && w.anim.v === 1 && w.chosen === null)
  until(menu, 4)
  assert.deepEqual(menu().options.map(o => o.label), ['Roll Dice', 'Use Item', 'View Board'])
  step('up'); step('a')
  until(() => b.mapView && b.cam.settled && b.cam.zoom === OVERVIEW)
  assert.equal(b.mapView.distance, b.game.state.starDistance)
  const start = {x: b.cam.x, y: b.cam.y}
  app.input.held.add('1:right'); app.input.held.add('0:up')
  until(() => b.cam.x > start.x + 20 && b.cam.y < start.y - 20)
  app.input.held.clear(); until(() => b.cam.settled)
  assert.equal(b.cam.zoom, 0.5)
  const map = canvasRig(); b.draw(map)
  for (const label of ['Shop', 'Trap']) assert.ok(map.calls.some(([op, s]) => op === 'fillText' && s === label))
  step('a'); until(() => b.cam.settled && b.cam.zoom === 0.25)
  app.input.pointer({x: 490, y: 20}); step(); until(() => b.cam.settled && b.cam.zoom === 0.5)
  app.input.codes.add('Escape'); step()
  until(menu); assert.equal(b.cam.zoom, 1.06)
  assert.deepEqual(b.game.trace, [])
  step('down'); step('a'); until(menu)
  assert.ok(menu().options.some(o => o.label === 'Double Dice'))
  step('back'); until(menu)
  assert.deepEqual(b.game.trace, [])
  step('down'); step('a'); until(menu); step('a')
  until(() => b.game.state.armedItem === 'double-dice')
  until(menu)
  assert.equal(menu().options.find(o => o.label === 'Use Item')?.enabled ?? false, false)
  step('a'); until(() => b.v(b.active).dice)
  assert.equal(b.v(b.active).dice.faces.length, 2)
})

function scenario(seed, {start = 'L0', count = 2, bags = [], cpu = false} = {}) {
  const rig = boardRig({count, cpu}), {b} = rig
  const items = Object.fromEntries(b.order.map((id, i) => [id, bags[i] ?? []]))
  b.game = new BoardGame(OLYMPUS, {players: b.order, start, seed, star: 'L27', items})
  b.starSpace = b.game.state.star
  for (const v of b.view.values()) {
    const {x,y} = b.layoutSpace(start, v.seat)
    Object.assign(v, {space: start, x, y, items: items[v.id].slice()})
  }
  b.co = new Co(b.loop())
  const menu = () => b.widgets.find(w => w instanceof Menu && w.anim.v === 1 && w.chosen === null)
  const choose = (dir, seat = 0) => { rig.until(menu); if (dir) rig.step(dir, seat); rig.step('a', seat) }
  const roll = (seat = 0) => { choose(null, seat); rig.until(() => b.v(b.active).dice?.spin); rig.step('a', seat) }
  return {...rig, menu, choose, roll}
}

test('board: passing shop lists three priced items, tap buys once, Back declines and walking resumes', () => {
  for (const buy of [true, false]) {
    const {app, b, step, until, menu, roll} = scenario(1972, {start: 'L10'})
    b.game.state.players.forEach(p => { if (p.id === b.order[0]) b.v(p.id).coins = 20 })
    roll(); until(menu)
    assert.equal(b.game.state.phase, 'shop'); assert.equal(b.v(b.active).counter, 1)
    const opts = b.game.state.options
    const g = canvasRig(); b.draw(g)
    for (const o of opts.slice(0, 3)) {
      assert.ok(g.calls.some(([op,value]) => op === 'fillText' && value === `${o.cost}c`), `${o.cost}c`)
    }
    assert.ok(g.calls.some(([op,value]) => op === 'fillText' && value === 'Leave'))
    const affordableIdx = opts.findIndex(o => o.item && o.enabled)
    const chosen = opts[affordableIdx]
    if (buy) { app.input.pointer({x: 320, y: 122 + affordableIdx * 45}); step() } else step('back')
    until(() => b.game.state.active === b.order[1])
    const v = b.v(b.order[0])
    assert.equal(v.space, 'L12')
    assert.deepEqual(v.items, buy ? [chosen.item] : [])
    assert.equal(app.hp.events.filter(e => e.type === 'shop-buy').length, buy ? 1 : 0)
  }
})

test('board: east shop quotes priced items; tapping an unaffordable item cannot purchase another row', () => {
  const {b,app,roll,until,step,menu} = scenario(2, {start: 'L28'})
  roll(); until(menu); const g = canvasRig(); b.draw(g)
  const opts = b.game.state.options
  for (const o of opts.slice(0, 3)) {
    assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === `${o.cost}c`), `${o.cost}c`)
  }
  const unaffordable = opts.findIndex(o => o.item && !o.enabled)
  if (unaffordable >= 0) {
    app.input.pointer({x: 320, y: 122 + unaffordable * 45}); step()
    assert.ok(menu()); assert.ok(!app.input.pressed(0,'a')); assert.equal(b.game.state.phase,'shop')
  }
  const affordable = opts.findIndex(o => o.item && o.enabled)
  while (menu().index !== affordable) step('down')
  step('a'); until(() => app.hp.events.some(e => e.type === 'shop-buy'))
  assert.equal(app.hp.events.find(e => e.type === 'shop-buy').item, opts[affordable].item)
})

test('board: steal flies from rival to player, both bags update before same turn resumes', () => {
  const {b, choose, menu, until, app} = scenario(1972, {bags: [['steal-item'], ['golden-pipe']]})
  choose('down'); choose(); choose()
  until(() => b.flyers.some(f => f.item === 'golden-pipe'))
  const g = canvasRig(); b.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && /Golden Pipe/.test(value)))
  until(menu); assert.equal(b.game.state.phase, 'roll'); assert.equal(b.active, b.order[0])
  assert.deepEqual(b.order.map(id => b.v(id).items), [['golden-pipe'], []])
  assert.equal(app.audio.trace.filter(e => e.name === 'turn_banner').length, 1)
})

test('board: trap placement keeps the cursor in view and clear of the menu, even across a shop', () => {
  for (const start of ['L0', 'L8', 'L29', 'L35']) {
    const {b, choose, menu, step, until} = scenario(1982, {start, bags: [['trap-hex']]})
    choose('down'); choose(); until(menu)
    const picker = menu()
    for (const {id} of b.game.state.options) {
      until(() => b.cam.settled)
      const s = b.spaces.get(id), pos = b.cam.toScreen(s.x, s.y)
      assert.ok(Math.abs(pos.x - picker.x) > picker.w / 2 + 42, `${id} covered by menu`)
      assert.ok(pos.x >= 42 && pos.x <= 598 && pos.y >= 52 && pos.y <= 304, `${id} offscreen`)
      step('down')
    }
  }
})

test('board: own trap stays visible, lightning transfers ten once, roulette waits for both turns', () => {
  const {b, choose, roll, app, until} = scenario(1982, {bags: [['trap-hex']]})
  choose('down'); choose(); choose(); until(() => b.traps.has('L1'))
  roll(); until(() => b.game.state.active === b.order[1]); assert.equal(b.traps.get('L1'), b.order[0])
  const g = canvasRig(); g.drawImage = img => g.calls.push(['blit',img])
  app.assets.img = path => path.endsWith('/trap.png') ? path : null
  b.draw(g); assert.ok(g.calls.some(([op, src]) => op === 'blit' && src === 'assets/ui/spaces/trap.png'))
  assert.ok(!app.hp.roulette); roll(1); until(() => b.lightning); b.draw(g)
  assert.ok(g.calls.some(([op,value]) => op === 'fillText' && value === 'Trap!  −10c  →  P1'))
  assert.equal(b.traps.size, 0); assert.equal(b.lightning.amount, 10); assert.ok(!app.hp.roulette)
  until(() => app.hp.stage === 'team-reveal')
  assert.deepEqual(b.order.map(id => b.v(id).coins), [23, 3])
  assert.deepEqual(b.game.trace.map(e => e.action.type), ['use-item','choose','roll','end','roll','end'])
  until(() => app.hp.stage === 'roulette'); assert.ok(app.hp.roulette.game)
})

test('board: 1-4 emote keys show a timed reaction bubble and MinigameBag.nextDuel shuffles all 4 duel games', () => {
  const {b, app, step} = scenario(1982)
  b.showEmote(0, 0)
  const g = canvasRig(); b.drawPlayers(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === 'HAHA!'))
  for (let i = 0; i < 140; i++) step()
  assert.equal(b.emotes.size, 0)
  const bag = new MinigameBag(), seen = new Set(), rng = rngFrom(9)
  let prev = null
  for (let i = 0; i < 16; i++) {
    const mg = bag.nextDuel(rng)
    assert.notEqual(mg.id, prev)
    prev = mg.id
    seen.add(mg.id)
  }
  assert.equal(seen.size, 4)
})

test('board: CPU plays each green encounter without legacy dialogue and dispatches exactly one result', () => {
  const seen = new Set()
  for (const seed of [165,166,167,168,169,170]) {
    const {b, app, until} = scenario(seed, {count: 1, cpu: true})
    until(() => b.eventGame || app.hp.stage === 'team-reveal')
    assert.ok(b.eventGame, 'the green game must run before the round reveal')
    seen.add(b.eventGame.id)
    assert.equal(b.eventGame.id, b.game.state.encounter.game)
    assert.ok(!b.widgets.some(w => w instanceof Speech)); b.draw(canvasRig())
    until(() => app.hp.stage === 'team-reveal')
    assert.deepEqual(b.game.trace.map(e => e.action.type), ['roll','choose','event-result','end'])
    assert.equal(b.v(b.order[0]).coins, b.game.state.players[0].coins)
    assert.ok(app.hp.events.find(e => e.type === 'event-resolved').label)
  }
  assert.deepEqual(seen, new Set(OLYMPUS.eventGames))
})

test('board: Shift and Space double only CPU turn time; duel prompt is not a round roulette', () => {
  for (const cpu of [true, false]) for (const code of ['ShiftLeft','ShiftRight','Space']) {
    const {b, app, step} = startTurn({cpu, count: 1})
    const target = new EventTarget(); app.input.attach(target); step()
    target.dispatchEvent(Object.assign(new Event('keydown'), {code}))
    const start = b.t; step(); step(); assert.ok(Math.abs(b.t - start - (cpu ? 4 : 2) / 60) < 1e-8)
    b.co = new Co(b.playOne({type: 'duel-pick', player: b.active})); step()
    assert.ok(b.widgets.some(w => w.title === 'DUEL CHALLENGE'))
  }
})

test('board: CPU, autoplay and fast play bypass the action menu', () => {
  for (const options of [{cpu: true}, {auto: true, cpu: false}, {cpu: false, speed: 8}]) {
    const {b, until} = startTurn(options)
    until(() => b.v(b.active)?.dice, 4)
    assert.ok(!b.widgets.some(w => w instanceof Menu))
  }
})

test('board: reveal uses engine colors and kind for 1.45s before roulette, without rerolling teams', () => {
  for (const [kind, title] of Object.entries({'4way': '4-PLAYER', '1v3': '1 VS 3', '2v2': '2 VS 2', battle: 'BATTLE'})) {
    const {b, app, until} = boardRig()
    const colors = Object.fromEntries(b.order.map((id, i) => [id, i < 2 ? 'red' : 'blue']))
    b.co = new Co(b.toMinigame({pending: {kind, colors}}))
    until(() => app.hp.stage)
    assert.equal(app.hp.stage, 'team-reveal')
    const start = b.t, g = canvasRig()
    assert.deepEqual(b.teamReveal.colors, colors)
    until(() => b.t > start + 0.62)
    b.draw(g)
    assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === title), title)
    until(() => app.hp.stage === 'roulette')
    assert.ok(Math.abs(b.t - start - 1.45) < 0.04)
    assert.equal(b.teamReveal, null)
    assert.equal(app.hp.roulette.kind, kind)
  }
})

test('title: host and four guests are live before unlock; the first press never skips to Select', () => {
  const app = shellApp(), scene = new TitleScene(app), g = canvasRig()
  scene.draw(g)
  assert.equal(new Set(app.cast).size, 5)
  assert.ok(app.cast.includes('nous-girl') && app.cast.includes('teknium1'))
  app.input.pointer({x: 320, y: 300}); scene.update(0.02); app.input.endStep()
  scene.update(1.2); scene.draw(g)
  assert.deepEqual(app.actions, [])
  assert.ok(g.calls.some(([op, s]) => op === 'fillText' && s === 'PRESS START'))
  app.input.pointer({x: 320, y: 300}); scene.update(0.02)
  assert.deepEqual(app.actions, ['select'])
})

test('select: solo via the original tap boxes; labelled previews do not spend game RNG or lock on first move', () => {
  const app = shellApp(), scene = new SelectScene(app), g = canvasRig()
  const tap = (x, y) => { app.input.pointer({x, y}); scene.update(1 / 60); app.input.endStep() }
  scene.update(0.4)
  for (const x of [200, 376, 564]) tap(x, 28)
  assert.equal(scene.on.length, 1)
  scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === 'OFF'))
  tap(191, 319)
  assert.equal(scene.stage, 'pick')
  tap(205, 96)
  assert.equal(scene.seats[0].locked, null)
  scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === '@jquesnelle'))
  assert.equal(app.rng(), rngFrom(3)())
  tap(205, 96); assert.equal(scene.seats[0].locked, 'jquesnelle')
  tap(58, 29); assert.equal(scene.seats[0].locked, null)
  tap(205, 96); scene.update(1.0); scene.update(1.5)
  assert.deepEqual(app.actions, [[0]])
})

// 마지막 미니게임 직후: 보드에는 지급 전 값, results 이벤트에는 지급 후 값이 있다.
function grandFinal(count, {tie = false, auto = false, seats = 4} = {}) {
  const {app, b} = boardRig({auto, cpu: auto, count: seats})
  const [a, b2, c, d] = b.order
  b.rounds = count === 6 ? 20 : count === 3 ? 15 : 10
  const awards = [
    ['minigame', 'Minigame Star', [d]], ['coin', 'Coin Star', [b2]], ['happening', 'Happening Star', [a, c]],
    ['running', 'Running Star', [c, d]], ['item', 'Item Star', [b2]], ['unlucky', 'Unlucky Star', b.order],
  ].slice(0, count).map(([kind, title, players], i) => ({type: 'bonus-star', kind, title, players, value: i + 1}))
  const players = b.order.map((id, i) => {
    const coins = tie && i === 1 ? 35 : 35 - 10 * i
    Object.assign(b.v(id), {stars: 1, coins})
    return {id, coins, stars: 1 + awards.filter(e => e.players.includes(id)).length}
  })
  const standings = rankStandings(players)
  standings[0].stats = {minigamesWon: 11, minigameCoins: 124, steps: 103, itemsUsed: 7, happenings: 8, redSpaces: 9}
  const winners = standings.filter(p => p.rank === 1).map(p => p.id)
  const events = [...awards, {type: 'results', standings, winners}]
  const wipes = []
  app.wipe = (kind, {onCovered}) => { wipes.push(kind); onCovered() }
  const scene = new ResultsScene(app, {board: b, events})
  scene.enter()
  const step = (dt = 1 / 60) => { scene.update(dt); app.input.endStep() }
  const until = fn => {
    for (let i = 0; i < 3600 && !fn(); i++) step()
    assert.ok(fn(), `${scene.stage} @ ${scene.t}: ${fn}`)
  }
  const frame = () => {
    const g = canvasRig(); app.cast.length = 0
    scene.draw(g); assert.equal(g.globalAlpha, 1)
    return g.calls.filter(([op]) => op === 'fillText')
  }
  const labels = () => frame().map(([, label]) => label)
  const sounds = name => app.audio.trace.filter(e => e.name === name).length
  return {app, b, scene, step, until, frame, labels, awards, standings, winners, sounds, wipes}
}

test('시상식 포즈: 보너스 발표, 피격과 낙하, 최종 순위에 맞춰 진행자와 선수가 반응한다', () => {
  const {app, scene, until, sounds, standings} = grandFinal(3, {auto: true})
  const frame = trackPoses(app, g => scene.draw(g))
  assert.equal(frame().get('mc'), ui.MC_POSE.ANNOUNCE)
  until(() => sounds('star_get') === 1)
  assert.equal(frame().get(scene.award.players[0]), ui.POSE.CHEER)
  assert.equal(frame().get('mc'), ui.MC_POSE.CLAP)
  for (const row of standings.slice(1).reverse()) {
    until(() => scene.cursor === row.id && scene.strikeTime != null)
    assert.equal(frame().get(row.id), ui.POSE.HURT)
    assert.equal(frame().get('mc'), ui.MC_POSE.GASP)
    until(() => scene.boxPose(scene.boxes.findIndex(r => r.id === row.id)).y > 245)
    assert.equal(frame().get(row.id), ui.POSE.FALL)
  }
  until(() => scene.stage === 'podium')
  const podium = frame()
  for (const row of standings) assert.equal(podium.get(row.id), row.rank === 1 ? ui.POSE.CHEER : ui.POSE.SULK)
  assert.equal(podium.get('mc'), ui.MC_POSE.CLAP)
})

test('미니게임 포즈: 승자는 환호하고 나머지는 좌절한다', () => {
  const {app, scene, to} = ceremonyRig()
  to(0.8)
  const poses = trackPoses(app, g => scene.drawResults(g))()
  for (const p of scene.podium) assert.equal(poses.get(p.id), p.win ? ui.POSE.CHEER : ui.POSE.SULK)
})

test('결산: Classic 3개를 차례로 지급하고 4→3→2위 이후에만 우승 팡파르를 울린다', () => {
  const {app, b, scene, until, labels, awards, standings, winners, sounds, wipes} = grandFinal(3, {auto: true})
  assert.equal(scene.stage, 'pre')
  assert.ok(labels().includes('15 turns complete!'))
  assert.ok(app.cast.includes('nous-girl') && b.order.every(id => app.cast.includes(id)))
  assert.deepEqual(app.hp.standings.map(r => r.stars), [1, 1, 1, 1])
  for (const [i, e] of awards.entries()) {
    until(() => scene.award?.kind === e.kind)
    assert.equal(scene.stage, 'bonus'); assert.ok(sounds('roulette') > i)
    until(() => sounds('bonus') > i)
    assert.ok(labels().includes(e.title)); assert.equal(sounds('star_get'), i + 1)
    assert.ok(e.players.every(id => b.v(id).stars === 1), '발표만으로는 별이 늘지 않는다')
    until(() => e.players.every(id => b.v(id).stars === 2))
    assert.ok(labels().includes('+1'))
  }
  until(() => scene.stage === 'podium')
  assert.deepEqual(wipes, ['flash']); assert.equal(app.audio.bgmLog.at(-1), 'results')
  assert.equal(app.hp.scene, 'results'); assert.deepEqual(app.hp.winners, winners)
  assert.deepEqual(app.hp.standings, standings.map(r => ({...r, name: b.nameOf(r.id)})))
  labels(); assert.deepEqual(app.cast, ['nous-girl', ...standings.map(r => r.id)])
  assert.equal(sounds('hit'), 3)
  until(() => scene.done)
  assert.equal(sounds('game_end'), 1); assert.equal(sounds('star_get'), 3)
  assert.equal(scene.stage, 'menu'); assert.ok(labels().includes('HERMES PARTY SUPERSTAR!'))
  assert.equal(app.rng(), rngFrom(3)())
})

test('결산: Party 6종의 비행 중 점수 유지, 4→1위 이동, 동시 수상과 역전 배지', () => {
  const {app, scene, b, step, until, labels, frame, awards, sounds, standings} = grandFinal(6)
  const last = b.order[3]
  const nameX = () => frame().find(([, s]) => s === b.nameOf(last))[2]
  const right = nameX()
  assert.ok(labels().includes('20 turns complete!'))
  const original = structuredClone(scene.events)
  for (const [i, award] of awards.entries()) {
    until(() => scene.award?.kind === award.kind)
    step(0.38); assert.equal(sounds('roulette'), i + 1); assert.equal(sounds('bonus'), i)
    assert.ok(awards.some(a => a !== award && labels().includes(a.title)), '종목 이름부터 회전한다')
    step(0.85); assert.ok(labels().includes(award.title)); assert.equal(sounds('bonus'), i)
    until(() => sounds('star_get') === i + 1)
    step(0.59)
    if (!i) {
      const star = {width: 16}, g = canvasRig()
      app.assets.images.set('assets/ui/star.png', star)
      g.drawImage = (...args) => g.calls.push(['image', ...args])
      scene.draw(g); app.assets.images.delete('assets/ui/star.png')
      assert.ok(g.calls.some(([op, im, x, y, w]) => op === 'image' && im === star && w > 30 && x > 320 && x < right && y > 95 && y < 230))
      assert.equal(b.v(last).stars, 1)
    }
    until(() => scene.awardT >= 3.22); assert.ok(labels().includes('+1'))
    assert.equal(sounds('star_get'), i + 1)
    step(0.77)
    const mid = nameX()
    step(0.72)
    if (!i) {
      assert.ok(nameX() < mid && mid < right)
      assert.equal(app.hp.standings[0].id, last)
      assert.ok(labels().includes('NEW 1ST!'))
    }
    if (award.kind === 'running') assert.ok(labels().includes('RANK UP! ↑'))
    assert.deepEqual(frame(), frame())
  }
  until(() => scene.done)
  assert.equal(sounds('bonus'), 7); assert.equal(sounds('star_get'), 6)
  for (const row of standings) assert.equal(b.v(row.id).stars, row.stars)
  assert.deepEqual(scene.events, original)
})

test('결산: 처음부터 끝까지 시상식 무대만 그리고 보드를 불러오지 않는다', () => {
  const {app, b, scene, step} = grandFinal(3)
  b.draw = () => assert.fail('시상식에서 보드를 그리면 안 된다')
  const stage = 'assets/bg/results.png', seen = new Set()
  app.assets.img = path => {
    assert.notEqual(path, BOARD_ART.image)
    return path === stage ? stage : null
  }
  const g = canvasRig()
  g.drawImage = img => g.calls.push(['image', img])
  for (let i = 0; i < 400 && !scene.done; i++) {
    step(8 / 60)
    if (seen.has(scene.stage)) continue
    seen.add(scene.stage); g.calls.length = 0; scene.draw(g)
    assert.deepEqual(g.calls[0], ['image', stage]); assert.equal(g.globalAlpha, 1)
  }
  assert.deepEqual([...seen], ['pre', 'bonus', 'elimination', 'podium', 'menu'])
  assert.ok(scene.done)
})

for (const [seats, tie, stamps] of [
  [4, false, ['4TH', '3RD', '2ND']], [3, false, ['3RD', '2ND']], [2, false, ['2ND']],
  [4, true, ['4TH', '3RD']], [2, true, []],
]) test(`결산: 보너스 OFF, ${seats}인 ${tie ? '공동' : '단독'} 우승 — ${stamps.join(' → ') || '전원 생존'}`, () => {
  const {app, scene, b, step, until, labels, sounds, wipes, winners} = grandFinal(0, {tie, seats})
  assert.ok(labels().some(s => s.includes('Bonus Stars are off')))
  step(3.15); assert.equal(scene.stage, 'elimination')
  assert.ok(labels().includes('WHO IS THE SUPERSTAR?'))
  const visible = () => {
    const words = labels()
    return b.order.filter(id => words.includes(b.nameOf(id)))
  }
  assert.deepEqual(visible(), b.order)
  for (const [i, stamp] of stamps.entries()) {
    const alive = b.order.slice(0, seats - i), target = alive.at(-1)
    const ticks = []
    for (let j = 0; j < 240 && sounds('hit') === i; j++) {
      const id = scene.cursor
      if (id && ticks.at(-1)?.id !== id) ticks.push({id, t: scene.t})
      step()
    }
    assert.deepEqual(new Set(ticks.map(t => t.id)), new Set(alive))
    const gaps = ticks.slice(-4).map((tick, k, a) => k && tick.t - a[k - 1].t)
    assert.ok(gaps[1] < gaps[2] && gaps[2] < gaps[3], '마지막 세 박자는 갈수록 느려진다')
    assert.equal(scene.cursor, target)
    assert.equal(sounds('hit'), i + 1); assert.ok(labels().includes(stamp))
    assert.equal(sounds('game_end'), 0)
    const path = []
    for (let j = 0; j < 130 && scene.boxes.length === alive.length; j++) {
      const pose = scene.boxPose(alive.length - 1)
      if (pose.y > 245) path.push(pose)
      step()
    }
    assert.ok(path.length > 4 && path.at(-1).y > 460, '회전하며 화면 아래까지 낙하')
    assert.ok(Math.abs(path.at(-1).angle) > 1)
    assert.ok(path.at(-1).y - path.at(-2).y > path[1].y - path[0].y, '중력 가속')
    assert.equal(sounds('coin_lose'), i + 1)
    assert.deepEqual(visible(), alive.slice(0, -1))
  }
  until(() => sounds('bonus') > 0)
  assert.equal(scene.stage, 'elimination'); assert.deepEqual(visible(), winners)
  assert.equal(sounds('roulette'), stamps.length); assert.equal(sounds('star_get'), 0)
  until(() => scene.done)
  assert.deepEqual(wipes, ['flash']); assert.equal(sounds('game_end'), 1)
  assert.deepEqual(app.hp.winners, tie ? b.order.slice(0, 2) : [b.order[0]])
  assert.equal(labels().includes('Shared victory!'), tie)
  assert.ok(winners.every(id => app.cast.includes(id)))
})

test('결산: flash를 지원하지 않는 사용자 지정 전환도 자동 진행을 막지 않는다', () => {
  for (const wipe of [undefined, () => false, () => { throw new RangeError('unknown wipe') }]) {
    const {app, scene, step, sounds} = grandFinal(0, {auto: true, seats: 2})
    app.wipe = wipe
    for (let i = 0; i < 100 && !scene.done; i++) step(0.25)
    assert.ok(scene.done); assert.equal(app.hp.scene, 'results'); assert.equal(sounds('game_end'), 1)
  }
})

test('결산: C/X와 클릭으로 기록표 전환, 통계 누락은 0, 방향키로 재경기·타이틀 선택', () => {
  for (const dest of ['select', 'title']) {
    const {app, scene, step, until, labels, frame} = grandFinal(6)
    const target = new EventTarget(); app.input.attach(target)
    const key = code => {
      for (const type of ['keydown', 'keyup']) target.dispatchEvent(Object.assign(new Event(type), {code}))
      step()
    }
    const tap = label => {
      const [, , x, y] = frame().find(([, s]) => s === label)
      app.input.pointer({x, y}); scene.update(1 / 60)
      assert.ok(!app.input.anyPressed('a')); app.input.endStep()
    }
    until(() => scene.done)
    assert.ok(labels().includes('Match Stats'))
    const snapshot = structuredClone(app.hp.standings)
    key('KeyC'); assert.equal(scene.stage, 'stats')
    step(0.12); assert.ok(scene.statsAnim.v > 0 && scene.statsAnim.v < 1)
    assert.ok(labels().includes('Minigame wins') && labels().includes('HERMES PARTY SUPERSTAR!'))
    step(0.3); assert.equal(scene.statsAnim.v, 1)
    const report = frame()
    for (const [i, label] of ['Minigame wins', 'Minigame coins', 'Steps walked', 'Items used', '? Spaces', 'Red Spaces'].entries()) {
      const y = report.find(([, s]) => s === label)[3]
      assert.deepEqual(report.filter(([, s, , py]) => py === y && /^\d+$/.test(s)).map(c => c[1]),
        [String([11, 124, 103, 7, 8, 9][i]), '0', '0', '0'])
    }
    assert.ok(labels().includes('Bonus Stars'))
    const g = canvasRig(), star = {width: 16}
    app.assets.images.set('assets/ui/star.png', star)
    g.drawImage = (...args) => g.calls.push(['image', ...args])
    scene.draw(g); app.assets.images.delete('assets/ui/star.png')
    const badges = g.calls.filter(([op, im]) => op === 'image' && im === star)
    for (const [label, count] of [['Bonus Stars', 11], ['Peak coins', 1], ['Red Spaces', 4], ['Minigame wins', 0]]) {
      const line = report.find(([, s]) => s === label)
      assert.ok(line, label)
      assert.equal(badges.filter(([, , , y, , h]) => y <= line[3] && y + h >= line[3]).length, count, label)
    }
    key('KeyX'); assert.equal(scene.stage, 'menu')
    step(0.12); assert.ok(scene.statsAnim.v > 0 && scene.statsAnim.v < 1)
    assert.ok(labels().includes('Minigame wins') && labels().includes('HERMES PARTY SUPERSTAR!'))
    step(0.3); assert.equal(scene.statsAnim.v, 0); assert.ok(!labels().includes('Minigame wins'))
    tap('Match Stats'); assert.equal(scene.stage, 'stats'); step(0.1)
    const mid = scene.statsAnim.v
    tap('Podium'); assert.equal(scene.stage, 'menu'); step(0.04)
    assert.ok(scene.statsAnim.v > 0 && scene.statsAnim.v < mid, '전환 도중 클릭하면 현재 위치에서 되감는다')
    assert.deepEqual(app.hp.standings, snapshot); assert.ok(scene.done)
    assert.equal(app.hp.scene, 'results'); assert.deepEqual(app.actions, [])
    key('ArrowDown'); key('ArrowUp')
    key(dest === 'select' ? 'ArrowRight' : 'ArrowLeft'); key('KeyC'); key('KeyC')
    assert.deepEqual(app.actions, [dest])
  }
})

test('LAN 재경기: 방장만 Lobby를 요청하고 게스트는 통계와 Title을 조작한다', () => {
  for (const isHost of [true, false]) {
    const {app, scene, until, step, labels} = grandFinal(0)
    app.net = {inRoom: true, isHost, returnToLobby() { app.actions.push('return_to_lobby'); return true }}
    until(() => scene.done)
    const shown = labels()
    for (const label of ['Match Stats', 'Title', 'Lobby']) assert.ok(shown.includes(label), label)
    assert.ok(!shown.includes('Play again'))
    app.input.pointer({x: 250, y: 332}); step()
    if (isHost) {
      app.input.pointer({x: 250, y: 332}); step()
      assert.deepEqual(app.actions, ['return_to_lobby'])
    } else {
      assert.deepEqual(app.actions, [])
      assert.ok(shown.includes('Host can start rematch'))
      app.input.pointer({x: 110, y: 332}); step()
      assert.equal(scene.stage, 'stats')
      app.input.fresh.add('0:right'); step()
      app.input.fresh.add('0:a'); step()
      assert.deepEqual(app.actions, ['title'])
    }
  }
})

test('results: joint champions keep both places, replays and Title respond to distinct taps', () => {
  for (const [x, dest] of [[250, 'select'], [388, 'title']]) {
    const app = shellApp(), g = canvasRig()
    const board = {nameOf: id => id, humanSeats: () => [], v: id => ({seat: id === 'a' ? 0 : 3})}
    const scene = new ResultsScene(app, {board, events: []})
    scene.stage = 'menu'; scene.menuAnim = new Anim()
    scene.rows = ['a', 'b'].map(id => ({id, rank: 1, name: id, stars: 2, coins: 999}))
    scene.update(0.3); scene.draw(g)
    assert.deepEqual(app.cast, ['nous-girl', 'a', 'b'])
    app.input.pointer({x: 18, y: 98}); scene.update(0.02); app.input.endStep()
    assert.deepEqual(app.actions, [])
    app.input.pointer({x, y: 332}); scene.update(0.02)
    assert.deepEqual(app.actions, [dest]); assert.equal(app.input.pressed(0, 'a'), false)
  }
})

test('선택 포즈: 캐릭터를 확정하면 미리보기와 진행자가 함께 축하한다', () => {
  const app = shellApp(), scene = new SelectScene(app)
  scene.beginPick()
  const frame = trackPoses(app, g => scene.drawPreview(g))
  const id = app.roster[0].login
  assert.equal(frame().get('mc'), ui.MC_POSE.TALK)
  scene.receiveLock(scene.focus, id)
  const locked = frame()
  assert.equal(locked.get(id), ui.POSE.CHEER)
  assert.equal(locked.get('mc'), ui.MC_POSE.CLAP)
})

test('select: preview follows a human even when the first seat is a CPU', () => {
  const app = shellApp(), scene = new SelectScene(app), g = canvasRig()
  scene.update(0.4)
  for (const x of [80, 205, 205]) {
    app.input.pointer({x, y: 30}); scene.update(0.02); app.input.endStep()
  }
  app.input.pointer({x: 256, y: 328}); scene.update(0.02); app.input.endStep()
  scene.update(0.1); scene.draw(g)
  assert.ok(g.calls.some(([op, value]) => op === 'fillText' && value === `@${app.roster[6].login}`))
})

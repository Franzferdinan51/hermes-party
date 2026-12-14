import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createServer} from '../server/index.mjs'
import {AudioDirector} from '../src/audio.mjs'
import {BoardGame} from '../src/engine/engine.mjs'
import {OLYMPUS} from '../src/engine/boards/olympus.mjs'
import {NetClient} from '../src/net/client.mjs'
import {BoardScene} from '../src/scenes/board.mjs'
import {MinigameScene} from '../src/scenes/minigame.mjs'
import {SelectScene} from '../src/scenes/select.mjs'
import {Assets, Sprites} from '../src/ui/draw.mjs'
import {Input} from '../src/ui/input.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
import {Menu} from '../src/ui/widgets.mjs'

const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))

async function serve(t) {
  const server = await createServer({host: '127.0.0.1', port: 0})
  t.after(async () => {
    await server.close()
    assert.equal(server.server.listening, false)
  })
  return `http://127.0.0.1:${server.port}`
}

function once(net, type) {
  return new Promise(resolve => {
    const off = net.on(type, msg => { off(); resolve(msg) })
  })
}

async function pair(t) {
  const url = await serve(t)
  const nets = [0, 1].map(() => new NetClient(url.replace('http:', 'ws:') + '/ws'))
  const [host, guest] = nets, errors = []
  for (const net of nets) net.on('error', msg => errors.push(msg.code))
  t.after(() => { for (const net of nets) net.close(); assert.deepEqual(errors, []) })
  const both = (type, send) => {
    const messages = Promise.all(nets.map(net => once(net, type)))
    send()
    return messages
  }
  const {code} = await host.createRoom('Host')
  assert.equal(code.length, 5)
  await Promise.all([once(host, 'room_state'), guest.joinRoom(code, 'Guest')])
  await both('room_state', () => guest.setNickname('하늘'))
  assert.equal(host.room.seats[1].nickname, '하늘')
  await both('room_state', () => guest.toggleReady())
  assert.ok(host.room.seats[1].ready)
  const loading = await both('match_loading', () => host.startMatch())
  assert.deepEqual(loading[0], loading[1])
  host.clientLoaded()
  assert.equal(guest.room.phase, 'loading')
  const [pick] = await both('enter_pick', () => guest.clientLoaded())
  assert.equal(pick.seed, loading[0].seed)
  const apps = nets.map(net => {
    assert.ok(net.inRoom, '선택과 보드에서 같은 방 상태를 읽어야 한다')
    const assets = new Assets(), packets = [], previews = []
    net.on('board_action', msg => packets.push(msg))
    net.on('event_preview', msg => previews.push(msg))
    return {net, packets, previews, assets, roster, sprites: new Sprites(assets), input: new Input(),
      params: {seed: pick.seed, speed: 1}, hp: {events: [], minigamesPlayed: []}, rng: rngFrom(pick.seed), audio: new AudioDirector({muted: true}),
      logError: msg => assert.fail(msg),
      wipe: (_, {onCovered}) => onCovered(),
      toMinigame(options) {
        this.match = new MinigameScene(this, options)
        this.match.enter()
      },
      backToBoard(events) {
        this.match.leave(); this.match = null
        this.board.enter(); this.board.resume(events)
      },
      startGame(players) {
        this.rng = rngFrom(this.params.seed)
        this.board = new BoardScene(this, players)
        this.board.enter()
      },
      step(key) {
        if (key) this.input.fresh.add(`${this.input.localSeat ?? 0}:${key}`)
        const scene = this.match ?? this.board ?? this.pick
        scene.update(net === host ? 1 / 30 : 1 / 45)
        this.input.endStep()
      },
    }
  })
  for (const app of apps) {
    app.pick = new SelectScene(app); app.pick.enter()
    app.step('a')
  }
  await until(apps, () => apps.every(a => a.board))
  for (const app of apps) app.pick.leave()
  assert.deepEqual(apps[0].board.players, apps[1].board.players)
  assert.equal(apps[0].board.players[1].name, '하늘')
  return apps
}

async function until(apps, check, input = () => null) {
  for (let i = 0; i < 6000; i++) {
    if (check()) return
    for (const app of apps) app.step(input(app))
    if (i % 4 === 0) await flush()
  }
  assert.fail(`진행 정지: ${JSON.stringify(apps.map(({hp, board, packets}) =>
    [hp.stage, board?.prompt, board?.game?.state.phase, board?.active, board?.widgets.map(w => w.title), packets.at(-1)]))}`)
}

const menu = b => b.widgets.find(w => w instanceof Menu && w.anim.v === 1 && w.chosen === null)
function play({board: b, net}) {
  if (!b.game) return 'a'
  const v = b.v(b.active)
  if (v?.seat !== net.seat || v.cpu) return null
  if (v.dice?.spin || b.branch || menu(b) || b.eventGame) return 'a'
  return null
}

test('실서버: 방 생성 → 참가·개명·준비 → 로딩·선택 → 순서 주사위·턴 동기화 → 이탈 좌석 CPU 진행', {timeout: 12000}, async t => {
  const apps = await pair(t), [h, g] = apps
  // 브라우저의 RoomClient와 달리 Node용 NetClient는 룰렛 중 먼저 온 틱을 보관하지 않는다.
  // 느린 게스트도 실제 수신한 첫 틱부터 재생하도록 장면 진입 시점에 전달한다.
  const early = []
  const stop = g.net.on('mg_state', msg => early.push(msg))
  g.net.replayMatch = match => {
    stop()
    for (const msg of early) if (msg.match === match) g.net.emit('mg_state', msg)
  }
  assert.equal(h.board.spaces.size, 56)
  assert.deepEqual([OLYMPUS.width, OLYMPUS.height], [2560, 1440])
  // 게스트가 아직 화면 전환 중인 사이 먼저 도착한 방장·CPU 타격도 재생해야 한다.
  await until([h], () => h.board.v(h.board.order[0]).dice?.spin, () => h.board.widgets.some(w => w.text) ? 'a' : null)
  h.step('a')
  assert.ok(h.board.v(h.board.order[0]).dice.spin, '자기 입력도 서버 응답 전에는 적용하지 않는다')
  await until([h], () => h.packets.filter(p => p.action.type === 'order-hit').length === 3, () => 'a')
  assert.ok(h.board.v(h.board.players[1].id).dice.spin)
  await until(apps, () => apps.every(a => a.board.game), play)
  const hits = h.packets.filter(p => p.action.type === 'order-hit')
  assert.deepEqual(hits.map(p => p.seat).sort(), [0, 1, 2, 3])
  assert.ok(hits.every(p => p.from === (p.seat === 1 ? 1 : 0)))
  const orders = h.packets.filter(p => p.action.type === 'order-final')
  assert.equal(orders.length, 1); assert.equal(orders[0].from, 0)
  assert.deepEqual(orders[0].action.rows.map(r => r.id), h.board.order)
  assert.deepEqual(h.board.order, g.board.order)
  await until(apps, () => apps.every(a => a.hp.roulette), play)
  assert.deepEqual(h.board.game.trace, g.board.game.trace)
  assert.deepEqual(h.board.game.state, g.board.game.state)
  assert.deepEqual(h.hp.roulette, g.hp.roulette)
  for (const type of ['roll', 'end']) {
    const packets = h.packets.filter(p => p.action.type === type)
    assert.deepEqual(packets.map(p => p.seat), h.board.order.map(id => h.board.v(id).seat))
    assert.ok(packets.every(p => p.from === (p.seat === 1 ? 1 : 0)))
  }
  const finishes = apps.map(() => [])
  apps.forEach(({net}, i) => net.on('mg_finish', msg => finishes[i].push(msg)))
  await until(apps, () => apps.every(a => a.match), () => 'a')
  assert.deepEqual(apps.map(a => a.match.viewerSeat), [0, 1])
  assert.deepEqual(apps.map(a => a.input.localSeat), [0, 1])
  const matches = apps.map(a => a.match)
  await until(apps, () => apps.every(a => a.hp.minigamesPlayed.length === 1), () => 'a')
  assert.deepEqual(matches[0].proposed, matches[1].proposed, '서버 결과로 덮기 전의 순위도 일치해야 한다')
  assert.deepEqual(finishes[0], finishes[1]); assert.equal(finishes[0].length, 1)
  const [finish] = finishes[0]
  assert.equal(finish.from, 0)
  assert.deepEqual(matches[0].proposed, {ranking: finish.ranking, winners: finish.winners})
  for (const a of apps) {
    assert.deepEqual(a.hp.minigamesPlayed, [a.hp.roulette.game])
    assert.deepEqual(a.board.game.trace.at(-1).action,
      {type: 'minigame-result', ranking: finish.ranking, winners: finish.winners})
    assert.equal(a.board.game.state.round, 2)
    assert.ok(!a.packets.some(p => p.action.type === 'minigame-result'))
  }
  assert.deepEqual(h.board.game.state, g.board.game.state)
  const takeover = once(h.net, 'seat_cpu_takeover')
  g.net.close()
  assert.equal((await takeover).seat, 1)
  assert.equal(h.net.room.seats[1].cpu, true)
  assert.ok(h.board.v(h.board.players[1].id).cpu)
  await until([h], () => h.packets.some(p => p.from === 0 && p.seat === 1 && p.action.type === 'end'), play)
})

// 서버가 뽑은 순서와 별개로, 실제 턴에서 상점과 초록 칸을 연달아 거치는 재현 경로.
function scenario({board: b}, first = 0, seed = 942) {
  const ids = [first, 1 - first].map(i => b.players[i].id)
  const items = {[ids[0]]: ['trap-hex'], [ids[1]]: ['steal-item']}
  b.order = ids
  b.game = new BoardGame(OLYMPUS, {seed, star: 'L27', start: 'L10', players: ids, items})
  b.starSpace = 'L27'
  for (const id of ids) {
    const {x, y} = b.spaces.get('L10')
    Object.assign(b.v(id), {x, y, space: 'L10', items: [...items[id]]})
  }
  b.co = new Co(b.loop())
}

test('실서버: 관전자 입력 무시 · 함정 설치 → 구매 → 슬롯 관전 → 강탈 → 상점 나가기', {timeout: 10000}, async t => {
  const apps = await pair(t), [h, g] = apps
  for (const app of apps) scenario(app)
  await until(apps, () => apps.every(a => menu(a.board)))
  for (let n = 0; n < 60; n++) { g.step('a'); h.step(); await flush() }
  assert.ok(menu(g.board) && menu(h.board), '다른 사람의 차례에는 선택할 수 없다')
  assert.equal(h.packets.length, 0)
  let watched = false
  await until(apps, () => apps.every(a => a.hp.roulette), app => {
    const b = app.board, v = b.v(b.active)
    if (v?.seat !== app.net.seat) {
      if (b.eventGame?.stops.length) watched = true
      return 'back'
    }
    const m = menu(b)
    if (m?.options[1]?.label === 'Use Item' && m.options[1].enabled && m.index === 0) return 'down'
    if (m?.title === 'Place Lightning Trap' && !m.index) return 'down'
    if (m?.title === 'Shop Shrine' && app === g) return 'back'
    return play(app)
  })
  assert.ok(watched)
  assert.ok(g.previews.some(p => p.phase === 'event' && p.from === 0))
  assert.deepEqual(h.packets, g.packets)
  assert.deepEqual(h.board.game.trace, g.board.game.trace)
  assert.deepEqual(h.board.game.state, g.board.game.state)
  assert.deepEqual(h.hp.roulette, g.hp.roulette)
  const actions = h.board.game.trace.map(e => e.action)
  assert.deepEqual(actions.map(a => a.type), ['use-item', 'choose', 'roll', 'shop-buy', 'event-result', 'end',
    'use-item', 'choose', 'roll', 'choose', 'end'])
  assert.equal(actions[1].option, 'L12')
  const bought = actions[3].item
  assert.ok(bought, 'host bought an item from the shop')
  assert.equal(actions[7].option, h.board.order[0])
  assert.equal(actions[9].option, 'leave')
  assert.equal(h.packets.filter(p => p.action.type === 'event-result').length, 1)
  assert.deepEqual(g.board.order.map(id => g.board.v(id).items), [[], [bought]])
})

for (const [seed, game] of [[940, 'oracle-doors'], [941, 'clock-strike'], [942, 'hermes-slots'],
  [943, 'scale-bet'], [965, 'three-chests'], [967, 'coin-wheel']]) {
  test(`실서버: ${game} 게스트 플레이와 방장 관전의 보상·상태 일치`, {timeout: 10000}, async t => {
    const apps = await pair(t), [h, g] = apps
    for (const app of apps) scenario(app, 1, seed)
    await until(apps, () => apps.every(a => a.board.eventGame), play)
    for (const app of apps) assert.equal(app.board.eventGame.id, game)
    await until(apps, () => apps.every(a => a.board.game.state.active === a.board.order[1]),
      app => app === h ? 'back' : play(app))
    const frames = h.previews.filter(p => p.phase === 'event')
    assert.ok(frames.length > 1 && frames.every(p => p.from === 1))
    const results = h.packets.filter(p => p.action.type === 'event-result')
    assert.equal(results.length, 1); assert.equal(results[0].from, 1)
    assert.deepEqual(results[0].action, {type: 'event-result', ...frames.at(-1).preview.result})
    assert.deepEqual(h.board.game.trace, g.board.game.trace)
    assert.deepEqual(h.board.game.state, g.board.game.state)
  })
}

test('실서버: 게스트의 열린 메뉴에서 연결이 끊겨도 방장이 CPU로 턴을 마친다', {timeout: 10000}, async t => {
  const apps = await pair(t), [h, g] = apps
  for (const app of apps) scenario(app, 1)
  await until(apps, () => apps.every(a => menu(a.board)))
  const takeover = once(h.net, 'seat_cpu_takeover')
  g.net.close(); await takeover
  await until([h], () => h.board.game.state.active === h.board.order[1])
  assert.ok(h.packets.every(p => p.from === 0 && p.seat === 1))
  assert.equal(h.packets.filter(p => p.action.type === 'roll').length, 1)
  assert.equal(h.packets.filter(p => p.action.type === 'end').length, 1)
})

test('실서버: 지도 확대·이동 관전 중 방장이 나가면 새 방장이 지도를 닫고 CPU 턴을 끝낸다', {timeout: 10000}, async t => {
  const apps = await pair(t), [h, g] = apps
  for (const app of apps) scenario(app)
  await until(apps, () => apps.every(a => menu(a.board)))
  h.step('up'); h.step('a')
  await until(apps, () => apps.every(a => a.board.mapView))
  await until(apps, () => g.board.mapView.zoom === 0.5 && g.board.cam.x > OLYMPUS.width / 2,
    app => app === h ? 'right' : 'back')
  assert.equal(g.packets.length, 1)
  assert.ok(g.previews.some(p => p.phase === 'map' && p.from === 0 && p.preview.zoom === 0.5))
  const takeover = once(g.net, 'seat_cpu_takeover')
  h.net.close(); await takeover
  assert.ok(g.net.isHost)
  await until([g], () => g.board.game.state.active === g.board.order[1])
  const actions = g.packets.slice(1)
  assert.equal(actions[0].action.type, 'map-close')
  assert.ok(actions.every(p => p.from === 1 && p.seat === 0))
  assert.equal(actions.at(-1).action.type, 'end')
})

test('실서버: 슬롯 첫 릴 정지 후 게스트 이탈 시 방장이 이어받아 한 번만 정산한다', {timeout: 10000}, async t => {
  const apps = await pair(t), [h, g] = apps
  for (const app of apps) scenario(app, 1)
  await until(apps, () => h.board.eventGame?.stops.length === 1, app => {
    if (app.board.eventGame?.stops.length) return null
    return play(app)
  })
  const first = g.board.eventGame.stops[0]
  assert.equal(h.board.eventGame.stops[0], first)
  const takeover = once(h.net, 'seat_cpu_takeover')
  g.net.close(); await takeover
  await until([h], () => h.board.game.state.active === h.board.order[1])
  const results = h.packets.filter(p => p.action.type === 'event-result')
  assert.equal(results.length, 1)
  assert.equal(results[0].from, 0); assert.equal(results[0].seat, 1)
  const last = h.previews.filter(p => p.phase === 'event' && p.from === 0).at(-1)
  assert.equal(last.preview.stops.length, 3); assert.equal(last.preview.stops[0], first)
  assert.equal(h.board.game.trace.filter(e => e.action.type === 'event-result').length, 1)
})

// Playwright는 저장소 밖에 둔다. 캐릭터와 보드는 앱의 실제 입력 경로로만 조작한다.
if (process.env.PARTY_BROWSER === '1') test('Chromium 두 탭: 실서버 방 입장부터 10라운드·시상대까지 동일한 기록', {timeout: 240000}, async t => {
  const {chromium} = createRequire(`${process.env.PW_DIR}/package.json`)('playwright')
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, args: [
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-frame-rate-limit', '--disable-gpu-vsync',
  ]})
  t.after(() => browser.close())
  const url = await serve(t)
  const context = await browser.newContext({viewport: {width: 1280, height: 720}})
  context.setDefaultTimeout(20000)
  const tabs = await Promise.all([context.newPage(), context.newPage()]), [h, g] = tabs
  const errors = []
  const tap = (p, x, y) => p.mouse.click(2 * x, 2 * y)
  const at = (p, name) => p.waitForFunction(n => window.__HP?.scene === n && !__APP.transition, name)
  await Promise.all(tabs.map(async (p, i) => {
    p.on('pageerror', err => errors.push(err.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    p.on('response', res => { if (res.status() >= 400) errors.push(res.url()) })
    await p.goto(`${url}/?mute=1&speed=20&seed=${i + 1}`)
    await at(p, 'title')
    if (!await p.evaluate(() => __APP.scene.started)) await tap(p, 320, 300)
    await p.waitForFunction(() => __APP.scene.logoT >= 1)
  }))
  await tap(h, 142, 306)
  await h.getByRole('button', {name: 'LAN (Same Wi-Fi)', exact: true}).click()
  await h.getByRole('button', {name: 'Create', exact: true}).click()
  await at(h, 'lobby')
  const code = await h.evaluate(() => __APP.net.room.code)
  assert.equal(code.length, 5)
  await tap(g, 499, 304)
  await g.getByRole('button', {name: 'LAN (Same Wi-Fi)', exact: true}).click()
  await g.getByLabel('Room Code').fill(code)
  await g.getByRole('button', {name: 'Join', exact: true}).click(); await at(g, 'lobby')
  await tap(g, 232, 165)
  const nick = g.getByLabel('Nickname')
  await nick.fill('하늘'); await h.waitForFunction(() => __APP.net.room.seats[1].nickname === '하늘')
  await nick.press('Enter'); await tap(g, 500, 306)
  await h.waitForFunction(() => __APP.net.room.seats[1].ready)
  await Promise.all(tabs.map(p => p.evaluate(() => {
    window.actions = []; window.finishes = []; window.stages = new Set(); window.netErrors = []
    window.views = new Set(); window.proposals = {}; window.aimTicks = []
    // 장면 진입 전 메시지를 보관하는 RoomClient의 리스너 수를 바꾸지 않는다.
    __APP.net.socket.addEventListener('message', e => {
      const msg = JSON.parse(e.data)
      if (msg.type === 'board_action') actions.push(msg)
      if (msg.type === 'mg_finish') finishes.push(msg)
      if (msg.type === 'mg_state' && msg.aims?.[1]?.ax === 412 && msg.aims[1].ay === 179) {
        aimTicks.push([msg.match, msg.tick])
      }
    })
    __APP.net.on('error', m => netErrors.push(m.code))
  })))
  await tap(h, 500, 306)
  await Promise.all(tabs.map(async p => {
    await p.waitForFunction(() => __HP.stage === 'loading')
    await at(p, 'select')
    await p.keyboard.press('f')
  }))
  await Promise.all(tabs.map(p => at(p, 'board')))
  for (const p of tabs) {
    await p.waitForFunction(() => __APP.board.v(__HP.players[__APP.net.seat].id).dice?.spin)
    await p.keyboard.press('f')
  }
  const state = p => p.evaluate(() => ({seed: __HP.seed, order: __APP.board.order, players: __HP.players,
    scene: __HP.scene, stage: __HP.stage, round: __HP.round, steps: __APP.net.boardStep,
    active: __APP.board.active, phase: __APP.board.game?.state.phase, last: actions.at(-1), errors: [...__HP.errors, ...netErrors]}))
  await Promise.all(tabs.map(p => p.evaluate(() => {
    // 한 프레임에 한 번 키를 눌렀다 뗀다. 장면이나 게임 상태는 바꾸지 않는다.
    function drive() {
      const {scene, stage} = __HP, {net, board: b} = __APP
      stages.add(stage)
      if (scene === 'results' || !net) return
      if (scene === 'minigame') {
        const match = __APP.scene
        views.add(match.viewerSeat)
        if (match.proposed) proposals[match.relay.match] = match.proposed
        if (stage === 'play' && net.seat === 1 && !match.duel && !__APP.input.pointerPos) {
          for (const type of ['pointermove', 'pointerdown', 'pointerup']) {
            window.dispatchEvent(new PointerEvent(type, {clientX: 824, clientY: 358, isPrimary: true, button: 0}))
          }
        }
      }
      const me = b.v(b.active)?.seat === net.seat
      const w = b.widgets.find(w => w.options && w.chosen === null && w.anim.v === 1)
      let code
      if (scene === 'board' && me && (w || b.branch || b.eventGame || b.v(b.active)?.dice?.spin)) {
        code = w?.options[1]?.label === 'Use Item' && w.options[1].enabled && w.index === 0 ? 'KeyS' : 'KeyF'
      } else if (scene === 'results-intro' || scene === 'minigame' && stage === 'play') code = 'KeyF'
      if (code) for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, {code}))
      requestAnimationFrame(drive)
    }
    requestAnimationFrame(drive)
  })))
  try {
    await Promise.all(tabs.map(p => p.waitForFunction(() => __HP.scene === 'results' || __HP.errors.length || netErrors.length,
      null, {timeout: 180000})))
  } catch (err) {
    console.error('중단 지점:', await Promise.all(tabs.map(state)))
    throw err
  }
  const [a, b] = await Promise.all(tabs.map(async (p, i) => {
    const end = await state(p)
    assert.deepEqual(end.errors, []); assert.equal(end.scene, 'results')
    assert.deepEqual(await p.evaluate(() => [[...views], __APP.input.localSeat]), [[i], null])
    return p.evaluate(() => ({seed: __HP.seed, trace: __APP.board.game.trace, final: __APP.board.game.state,
      standings: __HP.standings, winners: __HP.winners, games: __HP.minigamesPlayed, duels: __HP.duelsPlayed,
      players: __HP.players, actions, finishes, proposals, aimTicks, roulette: stages.has('roulette'), play: stages.has('play')}))
  }))
  assert.deepEqual(errors, []); assert.deepEqual(a, b)
  assert.equal(await h.evaluate(() => __APP.board.players[1].name), '하늘')
  assert.equal(a.games.length, 10); assert.ok(a.roulette && a.play)
  assert.equal(a.finishes.length, a.games.length + a.duels.length)
  assert.ok(a.finishes.every(m => m.from === 0))
  assert.ok(a.aimTicks.length > 0, '게스트의 논리 좌표를 양쪽에서 수신했다')
  for (const {match, ranking, winners} of a.finishes) assert.deepEqual(a.proposals[match], {ranking, winners}, match)
  assert.equal(a.actions.filter(m => m.action.type === 'roll').length, 40)
  assert.ok(a.actions.every(m => m.from === (m.seat === 1 ? 1 : 0)))
  const count = type => a.trace.filter(e => e.action.type === type).length
  console.log('두 탭 일치:', {url, seed: a.seed, rounds: a.games.length, duels: a.duels.length,
    rolls: count('roll'), shops: count('shop-buy'), green: count('event-result'), steps: a.actions.length,
    proposals: Object.keys(a.proposals).length, aimTicks: a.aimTicks.length, errors})
  await g.close()
  await h.waitForFunction(() => __APP.board.players[1].cpu && __HP.players[1].cpu && __APP.net.room.seats[1].cpu)
})

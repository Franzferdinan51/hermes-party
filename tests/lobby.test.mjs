import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AudioDirector} from '../src/audio.mjs'
import {Input} from '../src/ui/input.mjs'
import {Transition} from '../src/ui/transition.mjs'
import {Assets, Sprites} from '../src/ui/draw.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
import {TitleScene} from '../src/scenes/title.mjs'
import {LobbyScene} from '../src/scenes/lobby.mjs'
import {SelectScene} from '../src/scenes/select.mjs'
import {NetClient} from '../src/net/client.mjs'
import {MinigameScene} from '../src/scenes/minigame.mjs'
import {BoardScene} from '../src/scenes/board.mjs'
import {BoardGame} from '../src/engine/engine.mjs'
import {OLYMPUS} from '../src/engine/boards/olympus.mjs'
import {chooseAction} from '../src/engine/cpu.mjs'
import {BY_ID} from '../src/minigames/registry.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {createServer} from '../server/index.mjs'

test('화면 전환: fade와 flash는 중간 밝기에서 완전히 덮고 한 번만 교체한 뒤 투명해진다', () => {
  for (const kind of ['fade', 'flash']) {
    let swaps = 0
    const tr = new Transition(kind, {onCovered() { swaps++; assert.equal(tr.cover, 1) }})
    const paints = [], stack = []
    const g = {globalAlpha: 1, save() { stack.push(this.globalAlpha) }, restore() { this.globalAlpha = stack.pop() },
      fillRect(x, y, w, h) { if (w === 640 && h === 360) paints.push([this.globalAlpha, this.fillStyle]) }}
    assert.equal(tr.cover, 0)
    tr.update(tr.dur / 2); tr.draw(g)
    assert.equal(swaps, 0)
    assert.ok(Math.abs(paints[0][0] - 0.5) < 0.01, kind)
    assert.equal(paints[0][1], kind === 'flash' ? '#FFFDF3' : '#0D0D24')
    tr.update(tr.dur / 2); tr.draw(g)
    assert.equal(paints.at(-1)[0], 1)
    tr.update(tr.holdDur + tr.outDur / 2); tr.draw(g)
    assert.ok(Math.abs(paints.at(-1)[0] - 0.5) < 0.01)
    assert.equal(g.globalAlpha, 1)
    tr.update(1); tr.update(1)
    assert.equal(swaps, 1); assert.ok(tr.done); assert.equal(tr.cover, 0)
    assert.ok(tr.coveredFor <= 0.08)
  }
})

function next(net, type, accept = () => true) {
  return new Promise(resolve => {
    const off = net.on(type, msg => {
      if (!accept(msg)) return
      off(); resolve(msg)
    })
  })
}

async function pair(t) {
  const server = await createServer({port: 0, host: '127.0.0.1'})
  const url = `http://127.0.0.1:${server.port}`
  const [host, guest] = [0, 1].map(() => new NetClient(`ws://127.0.0.1:${server.port}/ws`))
  t.after(async () => { host.close(); guest.close(); await server.close() })
  const {code} = await host.createRoom('Host')
  await Promise.all([next(host, 'room_state'), guest.joinRoom(code, 'Guest')])
  return [host, guest].map(net => {
    if (!('inRoom' in net)) net.inRoom = true
    const app = shell(net)
    app.url = url
    return app
  })
}

test('로비: 이름·좌석·준비 상태가 양쪽에 반영되고 전원 로딩 후에만 선택으로 넘어간다', {timeout: 4000}, async t => {
  const [a, b] = await pair(t)
  assert.equal(a.net.isHost, true); assert.equal(b.net.isHost, false)
  const host = new LobbyScene(a, a.url), guest = new LobbyScene(b, b.url)
  host.enter(); guest.enter()
  t.after(() => { host.leave(); guest.leave() })
  assert.ok(labels(host).has('WAITING'))
  const errors = []
  a.net.on('error', e => errors.push(e.code))
  a.step(host, 'a')
  await Promise.all([next(b.net, 'room_state'), host.rename('하늘')])
  assert.ok(labels(guest).has('하늘'))
  assert.deepEqual(errors, [])
  const changed = next(b.net, 'room_state')
  a.step(host, {x: 330, y: 260}); await changed
  assert.equal(b.net.room.seats[3].mode, 'cpu')
  const ready = next(a.net, 'room_state'); b.step(guest, 'a'); await ready
  assert.ok(labels(host).has('READY ✓'))
  assert.ok(labels(host).has('2/4 READY'))
  let finishAssets
  b.preloadMatch = () => new Promise(resolve => { finishAssets = resolve })
  const loading = Promise.all([a, b].map(app => next(app.net, 'match_loading')))
  a.step(host, {x: 520, y: 317}); await loading
  assert.ok(labels(host).has('Entering the match…'))
  a.step(host, null, 0.12)
  assert.ok(host.loadAnim > 0 && host.loadAnim < 1)
  const picked = Promise.all([a, b].map(app => next(app.net, 'enter_pick')))
  a.step(host, null, 1.37); b.step(guest, null, 2)
  assert.equal(a.next, undefined); assert.equal(b.next, undefined)
  a.step(host, null, 0.02)
  assert.equal(b.net.room.phase, 'loading')
  finishAssets(); await Promise.resolve(); b.step(guest)
  await picked; a.step(host); b.step(guest)
  assert.equal(a.next.name, 'select'); assert.equal(b.next.name, 'select')
  assert.equal(a.wipeKind, 'fade'); assert.equal(b.wipeKind, 'fade')
  assert.ok(host.loadAnim > 0 && host.loadAnim < 1)
  a.step(host, null, 0.45); assert.equal(host.loadAnim, 0)
  assert.equal(a.params.seed, b.net.room.seed)
})

test('파티 규칙: 방장만 로비에서 변경하고 로딩·선택에도 같은 설정을 받는다', {timeout: 4000}, async t => {
  const [a, b] = await pair(t), host = a.net, guest = b.net
  const both = type => Promise.all([next(host, type), next(guest, type)])
  const defaults = {rounds: 10, bonusStars: 'classic', startCoins: 10}
  const rules = {rounds: 20, bonusStars: 'off', startCoins: 30}
  assert.deepEqual(host.room.rules, defaults)
  assert.deepEqual(guest.room.rules, defaults)
  async function reject(net, value, code) {
    const error = next(net, 'error')
    net.setRules(value)
    assert.equal((await error).code, code)
  }
  await reject(guest, rules, 'HOST_ONLY')
  for (const invalid of [null, [], {rounds: 15}, {...rules, seed: 1}, {...rules, rounds: 1},
    {...rules, rounds: '15'}, {...rules, bonusStars: 'bonus'}, {...rules, startCoins: 25}]) {
    await reject(host, invalid, 'INVALID_RULES')
  }
  const ready = both('room_state'); guest.toggleReady(); await ready
  assert.deepEqual(host.room.rules, defaults)
  const synced = both('room_state'); host.setRules(rules); await synced
  assert.deepEqual(host.room.rules, rules)
  assert.deepEqual(guest.room.rules, rules)
  const loading = both('match_loading'); host.startMatch()
  for (const msg of await loading) assert.deepEqual(msg.room.rules, rules)
  await reject(host, defaults, 'ALREADY_STARTED')
  const pick = both('enter_pick'); host.clientLoaded(); guest.clientLoaded()
  for (const msg of await pick) assert.deepEqual(msg.room.rules, rules)
})

async function picking(t) {
  const [host, guest] = await pair(t)
  const both = type => Promise.all([host, guest].map(app => next(app.net, type)))
  const ready = both('room_state'); guest.net.toggleReady(); await ready
  const loading = both('match_loading'); host.net.startMatch(); await loading
  const pick = both('enter_pick'); host.net.clientLoaded(); guest.net.clientLoaded(); await pick
  for (const app of [host, guest]) {
    app.params.seed = app.net.room.seed
    app.scene = new SelectScene(app); app.scene.enter()
    t.after(() => app.scene.leave())
  }
  return {host, guest, both}
}

test('LAN 재경기: return_to_lobby 후 같은 두 소켓과 좌석에서 다시 준비·시작한다', {timeout: 4000}, async t => {
  const {host, guest, both} = await picking(t)
  const clients = [host.net, guest.net], sockets = clients.map(net => net.socket)
  const {code, rules} = host.net.room
  const players = roster.slice(0, 4).map(({login: id, name}, seat) => ({id, seat, name, cpu: seat >= 2}))
  const board = both('enter_board'); host.net.send('enter_board', {players}); await board
  const back = both('return_to_lobby'); host.net.returnToLobby(); await back
  for (const [seat, net] of clients.entries()) {
    assert.equal(net.socket, sockets[seat]); assert.equal(net.seat, seat)
    assert.equal(net.room.code, code); assert.equal(net.room.phase, 'lobby')
    assert.deepEqual(net.room.rules, rules)
    assert.equal(net.room.seats[seat].ready, seat === 0)
  }
  const ready = both('room_state'); guest.net.toggleReady(); await ready
  const loading = both('match_loading'); host.net.startMatch()
  for (const {room} of await loading) assert.equal(room.code, code)
})

test('온라인 선택: 본인 좌석만 이동하며 중복 잠금·해제와 CPU 명단까지 서버 순서로 일치한다', {timeout: 4000}, async t => {
  const {host, guest, both} = await picking(t)
  const h = host.scene, g = guest.scene
  assert.equal(g.stage, 'pick'); assert.equal(h.stage, 'pick')
  assert.ok(labels(h).has('Guest'))
  const hostKey = keyboard(host, h), guestKey = keyboard(guest, g)
  assert.equal(guest.input.actionFor('KeyC'), '1:a')
  const cursor = both('pick_cursor'); guestKey('ArrowLeft'); await cursor
  assert.deepEqual(h.seats.map(s => s.cell), [0, 5, 28, 34])
  const moved = both('pick_cursor'); guest.step(g, {x: 159, y: 95}); await moved
  const twice = new Promise(resolve => {
    const locks = []
    const off = guest.net.on('pick_lock', msg => { locks.push(msg); if (locks.length === 2) { off(); resolve() } })
  })
  hostKey('KeyC'); guestKey('KeyC'); await twice
  for (const scene of [h, g]) assert.equal(scene.on.filter(s => s.locked).length, 1)
  const winnerKey = h.seats[0].locked ? hostKey : guestKey
  const cancel = both('pick_lock'); winnerKey('KeyX'); await cancel
  assert.ok(g.on.every(s => !s.locked))
  const sent = both('pick_cursor'); guest.step(g, 'right'); await sent
  for (const app of [host, guest]) {
    const locked = both('pick_lock'); app.step(app.scene, 'a'); await locked
  }
  const board = both('enter_board')
  for (let n = 0; n < 100 && !h.banner; n++) {
    host.step(h, null, 0.1); guest.step(g, null, 0.1)
    await new Promise(resolve => setImmediate(resolve))
  }
  const messages = await board
  assert.ok(messages.every(msg => msg.from === 0))
  host.step(h, null, 2); guest.step(g, null, 2)
  assert.deepEqual(host.lineup, guest.lineup)
  assert.equal(new Set(host.lineup.map(p => p.id)).size, 4)
  assert.equal(host.lineup[1].name, 'Guest'); assert.equal(host.lineup[2].cpu, true)
})

test('선택 중 방장이 나가면 새 방장이 빈 좌석을 CPU로 채워 보드에 진입한다', {timeout: 4000}, async t => {
  const {host, guest} = await picking(t)
  const takeover = next(guest.net, 'seat_cpu_takeover'); host.net.close(); await takeover
  assert.equal(guest.scene.seats[0].mode, 'cpu')
  const entered = next(guest.net, 'enter_board')
  guest.step(guest.scene, 'a')
  for (let n = 0; n < 100 && !guest.scene.banner; n++) {
    guest.step(guest.scene, null, 0.1); await new Promise(resolve => setImmediate(resolve))
  }
  const msg = await entered
  assert.equal(msg.from, 1); assert.deepEqual(msg.players.map(p => p.cpu), [true, false, true, true])
})

async function startMinigame(t, id) {
  const {host, guest, both} = await picking(t)
  const people = roster.slice(0, 4).map(({login: id, name}, seat) => ({id, seat, name, cpu: seat >= 2}))
  const boardReady = both('enter_board')
  host.net.send('enter_board', {players: people}); await boardReady
  const mg = BY_ID[id]
  for (const app of [host, guest]) {
    app.scene.leave()
    app.wipe = (_, {onCovered}) => onCovered()
    app.backToBoard = () => { app.returned = true }
    app.payouts = []
    const board = {round: 1, order: people.map(p => p.id).reverse(), v: id => people.find(p => p.id === id),
      dispatch: result => { app.payouts.push(result); return [] }}
    app.match = new MinigameScene(app, {mg, pending: {kind: '4way'}, board})
    app.match.enter(); t.after(() => app.match.leave())
    for (let n = 0; n < 170; n++) app.step(app.match)
  }
  return {host, guest, both, mg}
}

test('온라인 미니게임: 규칙 화면은 4초에 강제 시작하지 않고 12초 여유 뒤 자동 시작한다', {timeout: 6000}, async t => {
  const {host, guest} = await startMinigame(t, 'token-rush')
  assert.equal(host.match.stage, 'rules')
  host.step(host.match, null, 5)
  assert.equal(host.match.stage, 'rules', '4초 시점에 강제 시작하지 않는다')
  const start = next(guest.net, 'mg_state')
  host.step(host.match, null, 7.2); await start
  host.step(host.match); guest.step(guest.match)
  assert.equal(host.match.stage, 'play')
  assert.equal(guest.match.stage, 'play')
})

test('온라인 미니게임: 게스트의 짧은 입력을 30Hz로 보내고 두 화면에서 방장 결과만 한 번 정산한다', {timeout: 6000}, async t => {
  const {host, guest, both, mg} = await startMinigame(t, 'token-rush')
  guest.step(guest.match, 'a')
  assert.equal(guest.match.stage, 'rules')
  const start = next(guest.net, 'mg_state')
  host.step(host.match, 'a'); await start
  host.step(host.match); guest.step(guest.match)
  assert.equal(guest.match.stage, 'play')
  const packets = []
  host.net.on('mg_input', msg => { if (msg.from === 1) packets.push(msg) })
  guest.input.held.add('1:right')
  for (let n = 0; n < 60; n++) guest.step(guest.match, n === 0 ? 'a' : null)
  // 같은 연결에서 다음 메시지가 도착하면 앞선 입력도 모두 도착한 상태다.
  const fence = next(host.net, 'event_preview'); guest.net.send('event_preview'); await fence
  assert.equal(packets.length, 30)
  assert.ok(packets.every(m => m.seat === 1 && (m.mask & 8)))
  assert.equal(packets.filter(m => m.pressed & 16).length, 1)
  assert.deepEqual(guest.payouts, [])
  const finish = both('mg_finish')
  for (let n = 0; n < 1100 && !host.match.result; n++) {
    host.step(host.match, null, 1 / 30)
    if (n % 10 === 0) { await wait(1); guest.step(guest.match, null, 1 / 30) }
  }
  const [msg] = await finish
  assert.equal(msg.from, 0)
  for (const app of [host, guest]) {
    for (let n = 0; n < 240 && !app.returned; n++) app.step(app.match, null, 1 / 30)
    assert.equal(app.returned, true)
    assert.deepEqual(app.payouts, [{type: 'minigame-result', winners: msg.winners, ranking: msg.ranking}])
    assert.deepEqual(app.hp.minigamesPlayed, [mg.id])
  }
})

test('온라인 미니게임: 개인 좌석이 달라도 포인터·클릭·슬라이드는 같은 틱에 한 번만 적용된다', {timeout: 6000}, async t => {
  const {host, guest} = await startMinigame(t, 'rate-limit-dash')
  const apps = [host, guest], views = apps.map(app => app.match.makeCtx(app.match.rng))
  assert.deepEqual(views.map(ctx => ctx.viewerSeat), [0, 1])
  assert.deepEqual(apps.map(app => app.input.localSeat), [0, 1])
  const target = new EventTarget()
  guest.input.attach(target)
  const fire = (type, clientX) => target.dispatchEvent(Object.assign(new Event(type), {clientX, clientY: 83.8, button: 0}))
  const snapshots = [[], []]
  const tick = (i, dt) => {
    const app = apps[i], {input} = views[i]
    app.match.relay.update(dt, app, () => snapshots[i].push({
      host: input.pointer(0), guest: input.pointer(1), down: input.down(1, 'a'), click: input.pressed(1, 'a'),
      left: input.pressed(1, 'left'), right: input.pressed(1, 'right'), up: input.down(0, 'up'),
    }))
    app.input.endStep()
  }
  const send = async () => {
    // 직전 틱의 방장 입력도 서버에서 돌아오므로 게스트 패킷을 받은 뒤에만 진행한다.
    const sent = next(host.net, 'mg_input', msg => msg.from === guest.net.seat)
    for (let i = 0; i < 2; i++) { guest.match.relay.capture(guest.input, 1 / 60); guest.input.endStep() }
    const packet = await sent
    const frame = next(guest.net, 'mg_state')
    tick(0, 1 / 30); await frame
    return packet
  }
  const keys = new EventTarget(); host.input.attach(keys)
  keys.dispatchEvent(Object.assign(new Event('keydown'), {code: 'ArrowUp'}))
  fire('pointerdown', 50.2); fire('pointermove', 63.2)
  const first = await send()
  assert.deepEqual([first.ax, first.ay], [63, 84])
  assert.equal(views[1].input.pointer(1), null, '게스트는 로컬 포인터를 미리 읽지 않는다')
  fire('pointerup', 63.2); fire('pointermove', 77.2); await send()
  fire('pointermove', 102.2); await send()
  fire('pointermove', 62.2); await send()
  fire('blur'); await send()
  keys.dispatchEvent(Object.assign(new Event('pointermove'), {clientX: 703.9, clientY: -6.3}))
  await send()
  tick(1, 0) // 느린 게스트가 여러 프레임을 한 번에 재생한다.
  assert.deepEqual(snapshots[0], snapshots[1])
  assert.deepEqual(snapshots[0].map(s => [s.guest, s.down, s.click, s.left, s.right]), [
    [{x: 63, y: 84}, true, true, false, false],
    [{x: 77, y: 84}, false, false, false, true],
    [{x: 102, y: 84}, false, false, true, false],
    [{x: 62, y: 84}, false, false, false, true],
    [null, false, false, false, false],
    [null, false, false, false, false],
  ])
  assert.ok(snapshots[0].every(s => s.up))
  assert.deepEqual(snapshots[0].map(s => s.host), [null, null, null, null, null, {x: 640, y: 0}])
})

const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))
function shell(net = null) {
  const assets = new Assets(), input = new Input()
  return {assets, input, net, roster, sprites: new Sprites(assets), audio: new AudioDirector({muted: true}),
    hp: {minigamesPlayed: [], duelsPlayed: []}, params: {speed: 1, seed: 1}, rng: rngFrom(1),
    startSelect(kind) { this.wipeKind = kind; this.next = new SelectScene(this) }, startGame(players) { this.lineup = players },
    startLobby(options) { this.request = options }, logError: msg => assert.fail(msg),
    step(scene, key, dt = 1 / 60) {
      if (typeof key === 'string') input.fresh.add(`${input.localSeat ?? 0}:${key}`)
      else if (key) input.pointer(key)
      scene.update(dt); input.endStep()
    },
  }
}

test('미니게임: 팀 안내가 닫히는 도중 규칙 카드가 함께 나타난다', () => {
  const app = shell(), mg = BY_ID['token-rush']
  const board = new BoardScene(app, roster.slice(0, 4).map(({login: id, name}, seat) => ({id, name, seat, cpu: true})))
  const scene = new MinigameScene(app, {mg, board, pending: {kind: '4way'}})
  scene.demoOff = true // labels()의 최소 캔버스는 게임 그리기를 받지 못한다. 미리보기는 rules-preview 테스트가 본다.
  scene.enter()
  app.step(scene, null, 1.95); app.step(scene, null, 0.12)
  const mid = labels(scene)
  assert.ok(mid.has('FREE FOR ALL') && mid.has('HOW TO PLAY'))
  app.step(scene, null, 0.3)
  assert.equal(scene.stage, 'rules'); assert.ok(!labels(scene).has('FREE FOR ALL'))
  scene.leave()
})

test('보드: 지도 HUD는 열고 닫을 때 모두 카메라 이동 중에 페이드한다', () => {
  const app = shell(), board = new BoardScene(app, [{id: roster[0].login, seat: 0, cpu: false}])
  board.enter()
  board.co = new Co(board.viewBoard({starDistance: 8}, board.v(board.order[0])))
  app.step(board, null, 0.12)
  assert.ok(board.mapView.anim?.v > 0 && board.mapView.anim.v < 1)
  app.step(board, null, 0.65)
  assert.equal(board.mapView.anim.v, 1)
  app.step(board, 'back', 0.12)
  assert.ok(board.mapView.anim.v > 0 && board.mapView.anim.v < 1)
  app.step(board, null, 0.7); app.step(board)
  assert.equal(board.mapView, null)
})

test('마지막 턴: 정산 카드를 마치면 보드 복귀 없이 보상만 반영하고 시상식으로 직행한다', () => {
  for (const bonusStars of ['classic', 'off']) {
    const app = shell(), players = roster.slice(0, 4).map(({login: id, name}, seat) => ({id, name, seat, cpu: seat !== 1}))
    app.hp.events = []
    const board = new BoardScene(app, players)
    board.game = new BoardGame(OLYMPUS, {players: board.order, seed: 3, rounds: 1, bonusStars, star: 'L27'})
    while (board.state.phase !== 'minigame') {
      for (const e of board.dispatch(chooseAction(board.state))) board.apply(e)
    }
    board.enter()
    let removed = 0
    board.offTakeover = () => { removed++ }
    const calls = []
    app.wipe = (_, {onCovered}) => onCovered()
    app.backToBoard = () => assert.fail('마지막 턴에는 보드로 복귀할 수 없다')
    app.toResults = args => calls.push(args)
    const ranking = [...board.order].reverse()
    const mg = {...BY_ID['token-rush'], create: () => ({update: () => ({ranking, winners: [ranking[0]]})})}
    const scene = new MinigameScene(app, {mg, board, pending: board.state.pending})
    scene.enter()
    for (let i = 0; i < 450 && scene.stage !== 'results'; i++) app.step(scene, scene.stage === 'rules' ? 'a' : null, 1 / 30)
    assert.equal(scene.stage, 'results'); assert.equal(calls.length, 0)
    assert.equal(app.input.localSeat, 1)
    for (let i = 0; i < 150; i++) app.step(scene, null, 1 / 30)
    assert.equal(calls.length, 1); assert.equal(calls[0].board, board)
    assert.deepEqual(calls[0].events, scene.events.filter(e => e.type === 'bonus-star' || e.type === 'results'))
    assert.equal(calls[0].events.length, bonusStars === 'classic' ? 4 : 1)
    for (const row of scene.afterBoard) {
      assert.deepEqual(app.hp.standings.find(s => s.id === row.id), {...row, name: board.nameOf(row.id)})
    }
    assert.equal(board.game.trace.filter(e => e.action.type === 'minigame-result').length, 1)
    scene.leave()
    assert.equal(removed, 1); assert.equal(app.input.localSeat, null); assert.equal(app.input.actionFor('Enter'), '1:a')
  }
})

function labels(scene) {
  const strings = new Set()
  scene.draw({globalAlpha: 1, save() {}, restore() {}, fillRect() {}, translate() {}, scale() {},
    fillText(s) { strings.add(s) }, measureText(s) { return {width: s.length * 7} }, drawImage() {}, strokeRect() {}})
  return strings
}

test('개인 PC: 솔로와 LAN은 같은 키를 쓰고 다인 전환 시 방향키는 P2로 돌아간다', () => {
  const input = new Input()
  const keys = {up: ['ArrowUp', 'KeyW'], left: ['ArrowLeft', 'KeyA'], down: ['ArrowDown', 'KeyS'],
    right: ['ArrowRight', 'KeyD'], a: ['KeyC', 'KeyZ', 'KeyF', 'Space', 'Enter'], back: ['KeyX', 'KeyQ', 'Escape', 'Backspace']}
  input.setHumanSeats([0])
  for (const seat of [null, 0, 1, 2, 3]) {
    input.setLocalSeat(seat)
    for (const [action, codes] of Object.entries(keys)) {
      for (const code of codes) assert.equal(input.actionFor(code), `${seat ?? 0}:${action}`, code)
    }
  }
  input.setLocalSeat(null)
  input.setHumanSeats([0, 1])
  assert.equal(input.actionFor('ArrowDown'), '1:down')
  assert.equal(input.actionFor('Enter'), '1:a')
  assert.equal(input.actionFor('Backspace'), '1:back')
  assert.equal(input.actionFor('Space'), null)
  assert.equal(input.actionFor('KeyC'), '0:a')
  assert.equal(input.actionFor('KeyZ'), '0:a')
  assert.equal(input.actionFor('KeyX'), '0:back')
})

function keyboard(app, scene) {
  const target = new EventTarget()
  app.input.attach(target)
  return code => {
    target.dispatchEvent(Object.assign(new Event('keydown'), {code}))
    app.step(scene)
    target.dispatchEvent(Object.assign(new Event('keyup'), {code}))
  }
}

test('타이틀과 좌석 선택: 입력은 즉시 반영하되 안내와 다음 패널은 중간 프레임을 거친다', () => {
  const app = shell(), title = new TitleScene(app)
  title.enter()
  keyboard(app, title)('KeyC')
  app.step(title, null, 0.12)
  const mid = labels(title)
  assert.ok(mid.has('Click or press any key') && mid.has('LOCAL PLAY'))
  app.step(title, null, 0.5)
  assert.ok(!labels(title).has('Click or press any key'))
  app.step(title, 'a'); title.leave()
  const select = app.next
  select.enter(); app.step(select, null, 0.4)
  app.step(select, {x: 250, y: 328})
  for (const target of ['pick', 'seats']) {
    if (target === 'seats') app.step(select, 'back')
    assert.equal(select.stage, target)
    app.step(select, null, 0.12)
    assert.ok(select.stageAnim > 0 && select.stageAnim < 1)
    app.step(select, null, 0.4)
    assert.equal(select.stageAnim, 1)
  }
  select.leave()
})

test('타이틀: 첫 C로 소리 활성화, 방향키로 이동, X로 취소한 뒤 C로 로컬 진입', () => {
  const app = shell(), scene = new TitleScene(app), press = keyboard(app, scene)
  app.input.setLocalSeat(2)
  scene.enter()
  press('KeyC')
  const menu = labels(scene)
  for (const label of ['LOCAL PLAY', 'CREATE ROOM', 'JOIN ROOM']) assert.ok(menu.has(label), label)
  assert.equal(app.next, undefined)
  press('ArrowLeft'); assert.equal(scene.cursor, 0)
  press('KeyX'); assert.equal(app.request, undefined)
  assert.equal(scene.cursor, 1)
  press('ArrowRight'); assert.equal(scene.cursor, 2)
  press('ArrowUp'); assert.equal(scene.cursor, 1)
  press('ShiftLeft'); assert.equal(app.next, undefined)
  press('KeyC'); assert.equal(app.next.stage, 'seats')
  assert.ok(menu.has('Arrows · C / X'))
  assert.equal(app.input.actionFor('ArrowUp'), '0:up')
  scene.leave()
})

function browserGlobal(t, name, value) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, {value, configurable: true})
  t.after(() => { if (prev) Object.defineProperty(globalThis, name, prev); else delete globalThis[name] })
}

test('초대: join·room은 코드와 닉네임을 바로 준비하고 초대 파라미터만 지운다', t => {
  let focused, cleaned
  const nickname = {value: 'Guest', focus() { focused = this }, select() {}}
  const form = {elements: {server: {}, code: {}, nickname}}
  const dialog = {style: {}, setAttribute() {}, showModal() {}, close() {}, remove() {},
    querySelector: tag => tag === 'form' ? form : {}}
  const url = new URL('http://localhost:8765/game?mute=1#title')
  browserGlobal(t, 'location', url)
  browserGlobal(t, 'history', {replaceState(_, title, path) { cleaned = new URL(path, url) }})
  browserGlobal(t, 'document', {createElement: () => dialog, body: {append() {}}})
  for (const key of ['join', 'room']) {
    url.search = `?mute=1&${key}=aB12c`
    focused = cleaned = null
    const app = shell(), scene = new TitleScene(app)
    scene.enter()
    assert.equal(scene.dialog, dialog)
    assert.equal(form.elements.code.value, 'AB12C')
    assert.equal(focused, nickname)
    assert.equal(cleaned.href, 'http://localhost:8765/game?mute=1#title')
    form.onsubmit({preventDefault() {}})
    assert.deepEqual(app.request, {url: url.origin, code: 'AB12C', nickname: 'Guest'})
    scene.leave()
  }
  for (const code of ['A123', 'A12345', 'AB-C1']) {
    url.search = `?join=${code}`
    const scene = new TitleScene(shell())
    scene.enter(); assert.ok(!scene.dialog); scene.leave()
  }
})

test('초대: 로비에 보인 전체 초대 링크를 클립보드에 복사한다', async t => {
  const [app] = await pair(t)
  const lobby = new LobbyScene(app, app.url)
  let copied
  browserGlobal(t, 'navigator', {clipboard: {writeText(value) { copied = value }}})
  await lobby.copy()
  assert.equal(copied, `${app.url}/?join=${app.net.room.code}`)
  const shown = labels(lobby)
  for (const label of [copied.replace('http://', ''), 'Copy Invite', 'Invite link copied!']) assert.ok(shown.has(label), label)
})

test('타이틀: 방 생성은 로컬 좌석이 아니라 방장 입장을 요청한다', () => {
  const app = shell(), scene = new TitleScene(app)
  app.step(scene, {x: 320, y: 300}); app.step(scene, null, 1)
  app.step(scene, {x: 140, y: 300})
  assert.equal(app.request?.nickname, 'Host')
  assert.equal(app.next, undefined)
})

test('입장 닉네임: CREATE ROOM 모달과 localStorage 저장이 다음 JOIN ROOM까지 이어진다', t => {
  const store = new Map()
  browserGlobal(t, 'localStorage', {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
  })
  let focused
  const nickname = {value: '', focus() { focused = this }, select() {}}
  const form = {elements: {server: {}, code: {}, nickname}}
  const dialog = {style: {}, setAttribute() {}, showModal() {}, close() {}, remove() {},
    querySelector: tag => tag === 'form' ? form : {}}
  browserGlobal(t, 'location', new URL('http://localhost:8765/'))
  browserGlobal(t, 'document', {createElement: () => dialog, body: {append() {}}})
  const app = shell(), scene = new TitleScene(app)
  app.step(scene, {x: 320, y: 300}); app.step(scene, null, 1)
  app.step(scene, {x: 140, y: 300})
  assert.equal(scene.dialog, dialog)
  assert.equal(form.elements.nickname.value, 'Host')
  assert.equal(focused, nickname)
  form.elements.nickname.value = 'KamiHost'
  form.onsubmit({preventDefault() {}})
  assert.deepEqual(app.request, {nickname: 'KamiHost', mode: 'p2p'})
  assert.equal(store.get('hermes-party:nickname'), 'KamiHost')
  scene.leave()
  const app2 = shell(), scene2 = new TitleScene(app2)
  scene2.openJoin('ABC12')
  assert.equal(form.elements.nickname.value, 'KamiHost')
  scene2.leave()
})

test('로비: 상단 Sound/Muted 버튼과 YOU ✎ 배지가 동작한다', {timeout: 4000}, async t => {
  const [app] = await pair(t)
  app.audio.muted = false
  app.audio.toggleMuted = () => (app.audio.muted = !app.audio.muted)
  const lobby = new LobbyScene(app, app.url)
  lobby.enter(); t.after(() => lobby.leave())
  const before = labels(lobby)
  assert.ok(before.has('Sound'))
  assert.ok(before.has('YOU ✎'))
  app.step(lobby, {x: 462, y: 36})
  assert.equal(app.audio.muted, true)
  const muted = labels(lobby)
  assert.ok(muted.has('Muted'))
  assert.ok(muted.has('Sound muted.'))
  app.step(lobby, {x: 462, y: 36})
  assert.equal(app.audio.muted, false)
  assert.ok(labels(lobby).has('Sound'))
})

test('로비: 연결을 끊어도 페이드가 끝날 때까지 방장과 좌석 표시가 유지된다', {timeout: 4000}, async t => {
  const [app] = await pair(t)
  const lobby = new LobbyScene(app)
  app.leaveRoom = () => app.net.close()
  lobby.enter(); t.after(() => lobby.leave())
  assert.ok(labels(lobby).has('START GAME'))
  app.step(lobby, 'back')
  assert.equal(app.net.room, null)
  const fading = labels(lobby)
  assert.ok(fading.has('START GAME') && fading.has('P1') && fading.has('YOU ✎') && fading.has('HOST · READY'))
})

test('로비: 게스트 방향키로 준비 버튼에 돌아와 C로 준비하고 X로 나간다', {timeout: 4000}, async t => {
  const [host, guest] = await pair(t)
  const lobby = new LobbyScene(guest), press = keyboard(guest, lobby)
  guest.input.setHumanSeats([0])
  guest.leaveRoom = () => guest.net.close()
  lobby.enter(); t.after(() => lobby.leave())
  assert.equal(guest.input.actionFor('KeyC'), '1:a')
  assert.ok(labels(lobby).has('Arrows · C / X'))
  press('ArrowLeft'); assert.equal(lobby.focus, 'edit')
  press('ArrowRight'); assert.equal(lobby.focus, 'action')
  const ready = next(host.net, 'room_state'); press('KeyC'); await ready
  assert.equal(host.net.room.seats[1].ready, true)
  const left = next(host.net, 'room_state'); press('KeyX'); await left
  assert.equal(host.net.room.seats[1].connected, false)
})

test('로비: 포인터로 강조한 복사 버튼에서 C를 눌러도 준비 상태는 바뀌지 않는다', async t => {
  const [, guest] = await pair(t), lobby = new LobbyScene(guest, guest.url)
  let copied
  browserGlobal(t, 'navigator', {clipboard: {writeText(value) { copied = value }}})
  lobby.enter(); t.after(() => lobby.leave())
  const target = new EventTarget()
  guest.input.attach(target)
  target.dispatchEvent(Object.assign(new Event('pointermove'), {clientX: 551, clientY: 34}))
  guest.step(lobby); guest.step(lobby, 'a')
  assert.equal(copied, lobby.inviteLink)
  assert.equal(guest.net.room.seats[1].ready, false)
})

test('로비: 두 열 사이로 이동하고 빈 자리와 규칙을 양방향으로 순환한다', {timeout: 4000}, async t => {
  const [a, b] = await pair(t), lobby = new LobbyScene(a, a.url), press = keyboard(a, lobby)
  let copied
  browserGlobal(t, 'navigator', {clipboard: {writeText(value) { copied = value }}})
  lobby.enter(); t.after(() => lobby.leave())
  const change = async (fn, check) => {
    const updates = [a, b].map(app => next(app.net, 'room_state'))
    fn(); await Promise.all(updates); check(b.net.room)
  }
  press('ArrowDown'); press('KeyC'); assert.equal(copied, lobby.inviteLink)
  press('ArrowDown'); press('ArrowLeft'); assert.equal(lobby.focus, 0)
  press('ArrowDown'); assert.equal(lobby.focus, 2) // 접속 중인 P2는 건너뛴다.
  for (const mode of ['cpu', 'off', 'open']) {
    await change(() => press('KeyC'), room => assert.equal(room.seats[2].mode, mode))
  }
  press('ArrowDown'); press('ArrowRight'); assert.equal(lobby.focus, 'startCoins')
  await change(() => a.step(lobby, {x: 414, y: 248}), room => assert.equal(room.rules.startCoins, 30))
  await change(() => a.step(lobby, {x: 604, y: 248}), room => assert.equal(room.rules.startCoins, 10))
  press('ArrowDown'); assert.equal(lobby.focus, 'action')
  press('ArrowLeft'); press('ArrowLeft'); assert.equal(lobby.focus, 'exit')
})

test('예상 시간: 로컬과 LAN 로비가 10→15→20→5→10턴을 같은 시간으로 표시한다', () => {
  const app = shell(), select = new SelectScene(app)
  const room = {code: 'AB123', seats: [], hostSeat: 0}
  const lobby = new LobbyScene(shell({seat: 0, room}))
  select.enter(); app.step(select, null, 0.4)
  for (const label of ['10T ~22m', '15T ~33m', '20T ~44m', '5T ~12m', '10T ~22m']) {
    room.rules = app.rules
    assert.ok(labels(select).has(label), `로컬 ${label}`)
    assert.ok(labels(lobby).has(label.replace(' ~', ' · ~')), `LAN ${label}`)
    app.step(select, {x: 200, y: 260})
  }
  select.leave()
})

test('파티 규칙: 로컬 좌석에서 방향키·C와 클릭으로 바꾸고 다시 선택해도 유지한다', () => {
  const app = shell(), scene = new SelectScene(app), press = keyboard(app, scene)
  scene.enter(); app.step(scene, null, 0.4)
  const defaults = labels(scene)
  for (const label of ['PARTY RULES', '10T ~22m', 'BONUS: CLASSIC 3', 'START: 10c']) assert.ok(defaults.has(label), label)
  press('ArrowDown'); press('KeyC'); press('ArrowRight'); press('KeyC')
  app.step(scene, {x: 540, y: 265})
  assert.deepEqual(app.rules, {rounds: 15, bonusStars: 'party', startCoins: 20})
  app.step(scene, {x: 200, y: 265}); app.step(scene, {x: 370, y: 265}); app.step(scene, {x: 540, y: 265})
  assert.deepEqual(app.rules, {rounds: 20, bonusStars: 'off', startCoins: 30})
  app.step(scene, {x: 250, y: 328}); assert.equal(scene.stage, 'pick')
  assert.ok(!labels(scene).has('PARTY RULES'))
  scene.leave(); app.startSelect()
  const replay = labels(app.next)
  for (const label of ['20T ~44m', 'BONUS: OFF', 'START: 30c']) assert.ok(replay.has(label), label)
})

test('파티 규칙: 로비에서 방장 키·클릭 입력은 즉시 공유하고 게스트 클릭은 무시한다', {timeout: 4000}, async t => {
  const [a, b] = await pair(t)
  const host = new LobbyScene(a), guest = new LobbyScene(b), press = keyboard(a, host)
  host.enter(); guest.enter()
  t.after(() => { host.leave(); guest.leave() })
  const changed = () => Promise.all([next(a.net, 'room_state'), next(b.net, 'room_state')])
  assert.ok(labels(guest).has('MATCH RULES'))
  assert.ok(labels(host).has('1/4 READY'))
  const errors = []
  b.net.on('error', e => errors.push(e.code))
  b.step(guest, {x: 506, y: 115})
  b.step(guest, {x: 330, y: 260})
  assert.equal(b.net.room.seats[3].mode, 'open')
  assert.equal(b.net.room.seats[1].ready, false)
  press('ArrowUp'); press('ArrowUp'); press('ArrowUp')
  const turns = changed(); press('KeyC'); await turns
  const bonus = changed(); press('ArrowDown'); press('KeyC'); await bonus
  const coins = changed(); a.step(host, {x: 540, y: 260}); await coins
  assert.deepEqual(errors, [])
  for (const scene of [host, guest]) {
    const shown = labels(scene)
    for (const label of ['15T · ~33m', 'Party 6', '20 Coins']) assert.ok(shown.has(label), label)
  }
  assert.equal(b.net.room.seats[1].ready, false)
  // 이전 요청의 에코를 받기 전에 다른 항목을 바꿔도 앞선 선택을 잃지 않는다.
  const settled = next(b.net, 'match_loading')
  const ready = changed(); b.step(guest, 'a'); await ready
  a.step(host, {x: 510, y: 116}); a.step(host, {x: 510, y: 182}); a.step(host, {x: 510, y: 250})
  a.step(host, {x: 500, y: 306})
  assert.deepEqual((await settled).room.rules, {rounds: 20, bonusStars: 'off', startCoins: 30})
})

test('캐릭터 선택: 방향키와 C로 고르고 X로 잠금 해제 → 좌석 → 타이틀로 돌아간다', () => {
  const app = shell(), scene = new SelectScene(app), press = keyboard(app, scene)
  app.startTitle = () => { app.next = new TitleScene(app) }
  scene.enter(); app.step(scene, null, 0.4)
  press('ArrowLeft'); press('ArrowLeft'); press('KeyC')
  assert.equal(scene.stage, 'pick')
  press('ArrowRight'); press('ArrowDown')
  assert.equal(scene.seats[0].cell, 8)
  const hints = labels(scene)
  for (const cap of ['↑', '←', '↓', '→', 'C', 'X']) assert.ok(hints.has(cap), cap)
  press('KeyC'); assert.equal(scene.seats[0].locked, roster[8].login)
  press('KeyX'); assert.equal(scene.seats[0].locked, null)
  app.step(scene, null, 3) // CPU가 먼저 확정해도 좌석 설정으로 나갈 수 있어야 한다.
  press('KeyX'); assert.equal(scene.stage, 'seats')
  assert.ok(labels(scene).has('Arrows · C / X'))
  app.step(scene, null, 0.4); press('KeyX'); assert.equal(app.next?.name, 'title')
  scene.leave()
})

test('캐릭터 선택: P2 단독에서 P1·P2 공유로 바꾸면 방향키와 C가 서로 다른 좌석에 적용된다', () => {
  const app = shell(), scene = new SelectScene(app), press = keyboard(app, scene)
  scene.enter(); app.step(scene, null, 0.4)
  press('KeyC'); press('ArrowRight'); press('KeyC'); press('KeyC')
  assert.equal(app.input.actionFor('KeyC'), '1:a')
  press('ArrowLeft'); press('KeyC'); press('KeyC')
  press('ArrowLeft'); press('ArrowLeft'); press('KeyC')
  assert.equal(scene.stage, 'pick')
  press('ArrowLeft'); press('KeyC')
  assert.equal(scene.seats[0].locked, roster[0].login)
  assert.equal(scene.seats[1].cell, 5); assert.equal(scene.seats[1].locked, null)
  press('Enter'); press('KeyX')
  assert.equal(scene.seats[0].locked, null); assert.equal(scene.seats[1].locked, roster[5].login)
  scene.leave()
})

test('자동 진행: 서버 없이 서로 다른 CPU 캐릭터 네 명을 확정한다', () => {
  const app = shell(), scene = new SelectScene(app, {auto: true})
  for (let i = 0; i < 600 && !app.lineup; i++) app.step(scene)
  assert.equal(new Set(app.lineup.map(p => p.id)).size, 4)
  assert.ok(app.lineup.every(p => p.cpu))
  assert.equal(app.request, undefined)
})

// 선택 실행: PW_DIR에 외부 Playwright 설치 디렉터리, LOBBY_SHOTS에 임시 캡처 경로 접두사를 준다.
if (process.env.LOBBY_SHOTS) test('실서버 두 탭: 입장·준비·로딩·캐릭터 확정·보드 진입·CPU 인계', {timeout: 60000}, async t => {
  const {createRequire} = await import('node:module')
  const {chromium} = createRequire(`${process.env.PW_DIR}/package.json`)('playwright')
  const server = await createServer({port: 0, host: '127.0.0.1'})
  const url = `http://127.0.0.1:${server.port}`
  let browser
  t.after(async () => {
    try { await browser?.close() } finally { await server.close() }
    assert.equal(server.server.listening, false)
    console.log('서버 종료 확인:', url)
  })
  browser = await chromium.launch({executablePath: process.env.CHROME_PATH,
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding']})
  const ctx = await browser.newContext({viewport: {width: 1280, height: 720}, permissions: ['clipboard-read', 'clipboard-write']})
  ctx.setDefaultTimeout(9000)
  const tabs = await Promise.all([ctx.newPage(), ctx.newPage()]), [h, g] = tabs
  const errors = []
  const shot = (p, name) => p.screenshot({path: `${process.env.LOBBY_SHOTS}${name}.png`})
  const tap = (p, x, y) => p.mouse.click(2 * x, 2 * y)
  const at = (p, name) => p.waitForFunction(scene => window.__HP?.scene === scene && !__APP.transition, name)
  const state = p => p.evaluate(() => ({seed: __HP.seed, players: __HP.players, errors: __HP.errors}))
  await Promise.all(tabs.map(async (p, i) => {
    p.on('pageerror', err => errors.push(err.message))
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
    p.on('response', res => { if (res.status() >= 400) errors.push(res.url()) })
    await p.goto(`${url}/?seed=${i + 1}`); await at(p, 'title')
    if (!i) await shot(p, 'boot')
    await tap(p, 320, 300); await p.waitForFunction(() => __APP.scene.logoT >= 1)
  }))
  await g.setViewportSize({width: 1200, height: 648})
  await g.waitForFunction(() => document.querySelector('canvas').getBoundingClientRect().height === 648)
  assert.deepEqual(await g.locator('canvas').boundingBox(), {x: 24, y: 0, width: 1152, height: 648})
  await g.setViewportSize({width: 1280, height: 720})
  await shot(h, 'title'); await tap(h, 142, 306)
  await h.waitForFunction(() => __APP.scene.dialogAnim === 1); await shot(h, 'create')
  await h.getByRole('button', {name: 'LAN (Same Wi-Fi)', exact: true}).click()
  await h.getByLabel('Nickname').fill('Host'); await h.getByRole('button', {name: 'Create', exact: true}).click()
  await at(h, 'lobby')
  const {code, lan} = await h.evaluate(() => ({code: __APP.net.room.code, lan: __APP.scene.url}))
  assert.equal(code.length, 5); assert.equal(lan, server.lanUrls[0] ?? url)
  await tap(h, 558, 35); await h.waitForFunction(() => __APP.scene.message?.includes('copied'))
  assert.equal(await h.evaluate(() => navigator.clipboard.readText()), `${lan}/?join=${code}`)
  await g.keyboard.press('ArrowRight'); await g.waitForFunction(() => __APP.scene.cursor === 2)
  await g.keyboard.press('c')
  await g.getByRole('button', {name: 'LAN (Same Wi-Fi)', exact: true}).click()
  const roomCode = g.getByLabel('Room Code')
  await roomCode.pressSequentially('cx'); await roomCode.press('ArrowLeft'); await roomCode.press('Backspace')
  assert.equal(await roomCode.inputValue(), 'x')
  await roomCode.fill(code.toLowerCase())
  await g.getByLabel('Nickname').fill('Min')
  await g.waitForFunction(() => __APP.scene.dialogAnim === 1); await shot(g, 'join')
  await g.getByRole('button', {name: 'Join', exact: true}).click(); await at(g, 'lobby')
  await tap(h, 502, 309); await h.waitForFunction(() => __APP.scene.message?.includes('Waiting'))
  await tap(g, 139, 160); const nick = g.getByLabel('Nickname')
  const box = await nick.boundingBox()
  assert.ok(box.y >= 138 * 2 && box.y + box.height <= 182 * 2 && box.x + box.width <= 270 * 2)
  await shot(g, 'inline')
  await nick.fill(''); await nick.pressSequentially('c x'); assert.equal(await nick.inputValue(), 'c x')
  await nick.fill('하늘 파티'); await h.waitForFunction(() => __APP.net.room.seats[1].nickname === '하늘 파티')
  await nick.press('Enter'); await tap(h, 184, 317)
  await h.getByLabel('Nickname').fill('Olympus'); await h.getByLabel('Nickname').press('Enter')
  for (const mode of ['cpu', 'off', 'open']) {
    await tap(h, 325, 260); await g.waitForFunction(m => __APP.net.room.seats[3].mode === m, mode)
  }
  await tap(g, 498, 309); await h.waitForFunction(() => __APP.scene.canStart && __APP.scene.t > __APP.scene.until)
  await shot(h, 'lobby'); await shot(g, 'guest')
  await h.evaluate(() => {
    __APP.net.on('match_loading', () => { window.loadingAt = performance.now() })
    __APP.net.on('enter_pick', () => { window.pickAt = performance.now() })
  })
  await tap(h, 500, 306); await h.waitForFunction(() => __HP.stage === 'loading')
  await shot(h, 'loading0'); await h.waitForFunction(() => __APP.scene.elapsed >= 0.75); await shot(h, 'loading')
  await Promise.all(tabs.map(p => at(p, 'select')))
  const load = await h.evaluate(() => window.pickAt - window.loadingAt)
  console.log('로딩 시간(ms):', load); assert.ok(load >= 1500)
  await g.keyboard.press('ArrowLeft'); await h.waitForFunction(() => __APP.scene.seats[1].cell === 5); await shot(g, 'pick')
  await Promise.all([h.keyboard.press('f'), g.keyboard.press('c')]); await Promise.all(tabs.map(p => at(p, 'board')))
  const [hs, gs] = await Promise.all(tabs.map(state))
  assert.deepEqual(await Promise.all(tabs.map(p => p.evaluate(() => __APP.input.localSeat))), [0, 1])
  assert.deepEqual(hs, gs); assert.equal(hs.players.length, 4); assert.ok(hs.players[2].cpu)
  await g.close(); await h.waitForFunction(() => __APP.board.players[1].cpu && __APP.board.v(__APP.board.players[1].id).cpu && __HP.players[1].cpu)
  console.log('양쪽 보드 명단 및 이탈 인계 확인:', hs, '콘솔·응답 오류:', errors)
  assert.deepEqual(errors, []); assert.deepEqual(hs.errors, [])
})

import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {AudioDirector} from '../src/audio.mjs'
import {Input} from '../src/ui/input.mjs'
import {Assets, Sprites} from '../src/ui/draw.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {rngFrom} from '../src/ui/util.mjs'
import {TitleScene} from '../src/scenes/title.mjs'
import {SelectScene} from '../src/scenes/select.mjs'
import {NetClient} from '../src/net/client.mjs'
import {MinigameScene} from '../src/scenes/minigame.mjs'
import {BY_ID} from '../src/minigames/registry.mjs'
import {setTimeout as wait} from 'node:timers/promises'
import {createServer} from '../server/index.mjs'

function next(net, type) {
  return new Promise(resolve => {
    const off = net.on(type, msg => { off(); resolve(msg) })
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
  const {LobbyScene} = await import('../src/scenes/lobby.mjs')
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
  a.step(host, {x: 546, y: 206}); await changed
  assert.equal(b.net.room.seats[3].mode, 'cpu')
  const ready = next(a.net, 'room_state'); b.step(guest, 'a'); await ready
  assert.ok(labels(host).has('READY'))
  let finishAssets
  b.preloadMatch = () => new Promise(resolve => { finishAssets = resolve })
  const loading = Promise.all([a, b].map(app => next(app.net, 'match_loading')))
  a.step(host, 'a'); await loading
  assert.ok(labels(host).has('게임 입장 중...'))
  const picked = Promise.all([a, b].map(app => next(app.net, 'enter_pick')))
  a.step(host, null, 1.49); b.step(guest, null, 2)
  assert.equal(a.next, undefined); assert.equal(b.next, undefined)
  a.step(host, null, 0.02)
  assert.equal(b.net.room.phase, 'loading')
  finishAssets(); await Promise.resolve(); b.step(guest)
  await picked; a.step(host); b.step(guest)
  assert.equal(a.next.name, 'select'); assert.equal(b.next.name, 'select')
  assert.equal(a.params.seed, b.net.room.seed)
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

test('온라인 선택: 본인 좌석만 이동하며 중복 잠금·해제와 CPU 명단까지 서버 순서로 일치한다', {timeout: 4000}, async t => {
  const {host, guest, both} = await picking(t)
  const h = host.scene, g = guest.scene
  assert.equal(g.stage, 'pick'); assert.equal(h.stage, 'pick')
  assert.ok(labels(h).has('Guest'))
  const cursor = both('pick_cursor'); guest.step(g, 'left'); await cursor
  assert.deepEqual(h.seats.map(s => s.cell), [0, 5, 28, 34])
  const moved = both('pick_cursor'); guest.step(g, {x: 159, y: 95}); await moved
  const twice = new Promise(resolve => {
    const locks = []
    const off = guest.net.on('pick_lock', msg => { locks.push(msg); if (locks.length === 2) { off(); resolve() } })
  })
  host.step(h, 'a'); guest.step(g, 'a'); await twice
  for (const scene of [h, g]) assert.equal(scene.on.filter(s => s.locked).length, 1)
  const winner = h.seats[0].locked ? host : guest
  const cancel = both('pick_lock'); winner.step(winner.scene, 'back'); await cancel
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
    const sent = next(host.net, 'mg_input')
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
    startSelect() { this.next = new SelectScene(this) }, startGame(players) { this.lineup = players },
    startLobby(options) { this.request = options }, logError: msg => assert.fail(msg),
    step(scene, key, dt = 1 / 60) {
      if (typeof key === 'string') input.fresh.add(`${input.localSeat ?? 0}:${key}`)
      else if (key) input.pointer(key)
      scene.update(dt); input.endStep()
    },
  }
}
function labels(scene) {
  const strings = new Set()
  scene.draw({globalAlpha: 1, save() {}, restore() {}, fillRect() {}, translate() {}, scale() {},
    fillText(s) { strings.add(s) }, drawImage() {}, strokeRect() {}})
  return strings
}

test('타이틀: 소리 활성화 후 세 모드를 표시하고 키를 다시 누르면 로컬 좌석으로 진입한다', () => {
  const app = shell(), scene = new TitleScene(app)
  app.step(scene, {x: 320, y: 300}); app.step(scene, null, 1)
  const menu = labels(scene)
  for (const label of ['LOCAL PLAY', 'CREATE ROOM', 'JOIN ROOM']) assert.ok(menu.has(label), label)
  assert.equal(app.next, undefined)
  app.input.anyKey = true; app.step(scene)
  assert.equal(app.next.stage, 'seats')
  assert.equal(app.request, undefined)
})

test('타이틀: 방 생성은 로컬 좌석이 아니라 방장 입장을 요청한다', () => {
  const app = shell(), scene = new TitleScene(app)
  app.step(scene, {x: 320, y: 300}); app.step(scene, null, 1)
  app.step(scene, {x: 140, y: 300})
  assert.equal(app.request?.nickname, 'Host')
  assert.equal(app.next, undefined)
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
  await shot(h, 'title'); await tap(h, 142, 306); await at(h, 'lobby')
  const {code, lan} = await h.evaluate(() => ({code: __APP.net.room.code, lan: __APP.scene.url}))
  assert.equal(code.length, 5); assert.equal(lan, server.lanUrls[0] ?? url)
  await tap(h, 552, 52); await h.waitForFunction(() => __APP.scene.message?.includes('copied'))
  assert.equal(await h.evaluate(() => navigator.clipboard.readText()), lan)
  await tap(g, 499, 304); await g.getByLabel('Room Code').fill(code.toLowerCase())
  await g.getByLabel('Nickname').fill('Min'); await shot(g, 'join')
  await g.getByRole('button', {name: 'Join', exact: true}).click(); await at(g, 'lobby')
  await tap(h, 502, 309); await h.waitForFunction(() => __APP.scene.message?.includes('Waiting'))
  await tap(g, 237, 165); const nick = g.getByLabel('Nickname')
  await nick.fill('하늘 파티'); await h.waitForFunction(() => __APP.net.room.seats[1].nickname === '하늘 파티')
  await nick.press('Enter'); await tap(h, 228, 307)
  await h.getByLabel('Nickname').fill('Olympus'); await h.getByLabel('Nickname').press('Enter')
  for (const mode of ['cpu', 'off', 'open']) {
    await tap(h, 547, 210); await g.waitForFunction(m => __APP.net.room.seats[3].mode === m, mode)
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
  await Promise.all(tabs.map(p => p.keyboard.press('f'))); await Promise.all(tabs.map(p => at(p, 'board')))
  const [hs, gs] = await Promise.all(tabs.map(state))
  assert.deepEqual(hs, gs); assert.equal(hs.players.length, 4); assert.ok(hs.players[2].cpu)
  await g.close(); await h.waitForFunction(() => __APP.board.players[1].cpu && __APP.board.v(__APP.board.players[1].id).cpu && __HP.players[1].cpu)
  console.log('양쪽 보드 명단 및 이탈 인계 확인:', hs, '콘솔·응답 오류:', errors)
  assert.deepEqual(errors, []); assert.deepEqual(hs.errors, [])
})

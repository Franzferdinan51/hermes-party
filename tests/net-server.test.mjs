import {test} from 'node:test'
import assert from 'node:assert/strict'
import {networkInterfaces} from 'node:os'
import {once} from 'node:events'
import {request} from 'node:http'

async function serve(t) {
  const {createServer} = await import('../server/index.mjs')
  const app = await createServer({port: 0, host: '127.0.0.1'})
  t.after(() => app.close())
  return {base: `http://127.0.0.1:${app.port}`, ws: `ws://127.0.0.1:${app.port}/ws`, port: app.port}
}

test('정적 게임 파일과 실제 LAN 포트만 공개하고 비공개 파일은 차단한다', async t => {
  const {base, port} = await serve(t)
  assert.ok(port > 0)
  const info = await (await fetch(`${base}/api/info`)).json()
  assert.equal(info.port, port)
  const ips = Object.values(networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal)
  assert.deepEqual(new Set(info.lanUrls), new Set(ips.map(n => `http://${n.address}:${port}`)))
  assert.match(await (await fetch(`${base}/?seed=1`)).text(), /<title>Hermes Party<\/title>/)
  const script = await fetch(`${base}/src/main.mjs`, {method: 'HEAD'})
  assert.match(script.headers.get('content-type'), /javascript/)
  assert.equal(await script.text(), '')
  assert.match(await (await fetch(`${base}/assets/audio-manifest.json`)).text(), /bgm/)
  for (const path of ['/.git/config', '/server/index.mjs', '/assets/..%2f.git/config', '/src/nope']) {
    assert.equal((await fetch(base + path)).status, 404, path)
  }
  assert.equal((await fetch(`${base}/%ff`)).status, 400)
  assert.equal((await fetch(base, {method: 'POST'})).status, 405)
})

test('내장 WebSocket으로 연결해 종료 코드와 이유를 정상 교환한다', {timeout: 3000}, async t => {
  const {ws} = await serve(t)
  const socket = new WebSocket(ws)
  await once(socket, 'open')
  const closed = once(socket, 'close')
  socket.close(1000, '안녕')
  const [event] = await closed
  assert.equal(event.wasClean, true)
  assert.equal(event.code, 1000)
  assert.equal(event.reason, '안녕')
})

// 브라우저 API에서 지정할 수 없는 분할 프레임과 제어 프레임을 실제 TCP 연결에서 검사한다.
async function rawSocket(t, base) {
  const req = request(`${base}/ws`, {headers: {
    Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
  }})
  req.end()
  const [response, socket] = await once(req, 'upgrade')
  t.after(() => socket.destroy())
  assert.equal(response.headers['sec-websocket-accept'], 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=')
  const chunks = socket[Symbol.asyncIterator]()
  let buffer = Buffer.alloc(0)
  async function read(n) {
    while (buffer.length < n) {
      const {value, done} = await chunks.next()
      assert.equal(done, false, '응답 도중 연결 종료')
      buffer = Buffer.concat([buffer, value])
    }
    const bytes = buffer.subarray(0, n)
    buffer = buffer.subarray(n)
    return bytes
  }
  async function frame(opcode) {
    const [first, length] = await read(2)
    assert.equal(first, 0x80 | opcode)
    assert.ok(length <= 126)
    return read(length === 126 ? (await read(2)).readUInt16BE() : length)
  }
  return {socket, frame}
}

function masked(first, data) {
  const mask = [23, 3, 15, 25]
  const bytes = Buffer.from(data)
  assert.ok(bytes.length < 126)
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= mask[i % 4]
  return Buffer.concat([Buffer.from([first, bytes.length | 0x80, ...mask]), bytes])
}

test('핑에 같은 데이터로 응답하고 마스크가 없는 프레임을 거부한다', {timeout: 3000}, async t => {
  const {base} = await serve(t)
  const {socket, frame} = await rawSocket(t, base)
  socket.write(masked(0x89, 'ping'))
  assert.equal((await frame(10)).toString(), 'ping')
  socket.write(Buffer.from([0x81, 0]))
  assert.equal((await frame(8)).readUInt16BE(), 1002)
})

test('UTF-8 중간에 끊긴 분할 메시지와 중간 핑을 처리한다', {timeout: 3000}, async t => {
  const {base} = await serve(t)
  const {socket, frame} = await rawSocket(t, base)
  const msg = Buffer.from(JSON.stringify({type: 'create_room', nickname: '방장'}))
  const split = msg.indexOf('장') + 1
  const first = masked(1, msg.subarray(0, split))
  socket.write(first.subarray(0, 1))
  socket.write(Buffer.concat([first.subarray(1), masked(0x89, 'test')]))
  assert.equal((await frame(10)).toString(), 'test')
  socket.write(masked(0x80, msg.subarray(split)))
  const state = JSON.parse(await frame(1))
  assert.equal(state.type, 'room_state')
  assert.equal(state.seat, 0)
  assert.equal(state.room.seats[0].nickname, '방장')
  socket.write(masked(0x81, '{'))
  assert.equal(JSON.parse(await frame(1)).code, 'BAD_MESSAGE')
  socket.write(masked(0x88, ''))
  assert.equal((await frame(8)).length, 0)
})

// 실제 브라우저 클라이언트를 Node 내장 WebSocket으로 구동한다.
async function clients(t, count = 2) {
  const {NetClient} = await import('../src/net/client.mjs')
  const {ws} = await serve(t)
  const list = Array.from({length: count}, () => new NetClient(ws))
  t.after(() => list.forEach(client => client.close()))
  return list
}

function next(client, type, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const off = client.on(type, data => { clearTimeout(timer); off(); resolve(data) })
    const timer = setTimeout(() => { off(); reject(new Error(`${type} 수신 시간 초과`)) }, timeout)
  })
}

async function sendError(client, code, type, data) {
  const error = next(client, 'error')
  client.send(type, data)
  assert.equal((await error).code, code)
}

test('방 생성·입장과 닉네임 동기화, 좌석 권한, 준비 및 방장 승계', async t => {
  const [host, guest, extra] = await clients(t, 3)
  const room = await host.createRoom('호스트')
  assert.match(room.code, /^[A-HJ-NP-Z2-9]{5}$/)
  assert.equal(host.seat, 0)
  assert.equal(host.isHost, true)
  assert.equal(host.connected, true)
  assert.equal(room.seats[0].ready, true)
  assert.deepEqual(room.seats.map(s => s.mode), ['human', 'open', 'open', 'open'])
  await assert.rejects(guest.joinRoom('00000', '손님'), {code: 'ROOM_NOT_FOUND'})
  const joined = next(host, 'room_state')
  const guestRoom = await guest.joinRoom(room.code.toLowerCase(), '손님')
  assert.equal(guest.seat, 1)
  assert.equal(guest.isHost, false)
  assert.equal(guestRoom.seats[1].ready, false)
  assert.deepEqual((await joined).room, guestRoom)
  await sendError(guest, 'ALREADY_IN_ROOM', 'create_room', {nickname: '또'})
  await sendError(guest, 'INVALID_NICKNAME', 'set_nickname', {nickname: '   '})
  await sendError(guest, 'INVALID_NICKNAME', 'set_nickname', {nickname: '가'.repeat(17)})
  const renamed = next(host, 'room_state')
  guest.setNickname('  새이름\n🌟 ')
  assert.equal((await renamed).room.seats[1].nickname, '새이름🌟')
  await sendError(guest, 'HOST_ONLY', 'set_seat_mode', {seat: 2, mode: 'off'})
  await sendError(host, 'SEAT_TAKEN', 'set_seat_mode', {seat: 1, mode: 'cpu'})
  await sendError(host, 'INVALID_MODE', 'set_seat_mode', {seat: 2, mode: 'human'})
  for (const [seat, mode] of [[2, 'cpu'], [3, 'off']]) {
    const state = next(guest, 'room_state')
    host.setSeatMode(seat, mode)
    assert.equal((await state).room.seats[seat].mode, mode)
  }
  await assert.rejects(extra.joinRoom(room.code, '추가'), {code: 'ROOM_FULL'})
  await sendError(guest, 'HOST_ONLY', 'start_match')
  await sendError(host, 'NOT_READY', 'start_match')
  const promoted = next(guest, 'room_state')
  host.close()
  assert.equal(host.connected, false)
  assert.equal(host.room, null)
  assert.equal((await promoted).room.seats[0].mode, 'open')
  assert.equal(guest.isHost, true)
  assert.equal(guest.room.seats[1].ready, true)
  await extra.joinRoom(room.code, '추가')
  assert.equal(extra.seat, 0)
  assert.equal(extra.isHost, false)
})

async function both(a, b, type, act) {
  const results = Promise.all([next(a, type), next(b, type)])
  act()
  return results
}

async function loading(host, guest) {
  const room = await host.createRoom('방장')
  await guest.joinRoom(room.code, '참가자')
  const off = next(guest, 'room_state')
  host.setSeatMode(3, 'off')
  await off
  const ready = next(host, 'room_state')
  guest.toggleReady()
  assert.equal((await ready).room.seats[1].ready, true)
  const [a, b] = await both(host, guest, 'match_loading', () => host.startMatch())
  assert.equal(a.seed, b.seed)
  assert.equal(a.seed, a.seed >>> 0)
  assert.equal(guest.room.phase, 'loading')
  assert.deepEqual(host.room.seats.map(s => s.mode), ['human', 'human', 'cpu', 'off'])
  return a.seed
}

test('준비 후 시작하고 전원 로드 완료 시 같은 시드로 캐릭터 선택에 입장한다', async t => {
  const [host, guest, late] = await clients(t, 3)
  const seed = await loading(host, guest)
  await assert.rejects(late.joinRoom(host.room.code, '늦음'), {code: 'ALREADY_STARTED'})
  await sendError(host, 'ALREADY_STARTED', 'start_match')
  await sendError(guest, 'ALREADY_STARTED', 'toggle_ready')
  host.clientLoaded()
  host.clientLoaded()
  await sendError(host, 'WRONG_PHASE', 'pick_cursor', {cell: 1})
  const [a, b] = await both(host, guest, 'enter_pick', () => guest.clientLoaded())
  assert.equal(a.seed, seed)
  assert.equal(b.seed, seed)
  assert.equal(host.room.phase, 'pick')
  assert.deepEqual(host.room, guest.room)
})

test('로딩 중 방장이 이탈하면 기다리지 않고 방장 승계와 CPU 인계를 처리한다', async t => {
  const [host, guest] = await clients(t)
  await loading(host, guest)
  const takeover = next(guest, 'seat_cpu_takeover')
  const pick = next(guest, 'enter_pick')
  guest.clientLoaded()
  host.close()
  assert.equal((await takeover).seat, 0)
  await pick
  assert.equal(guest.room.seats[0].cpu, true)
  assert.equal(guest.isHost, true)
})

test('로드 완료 응답이 빠져도 6초 뒤 캐릭터 선택에 입장한다', {timeout: 10000}, async t => {
  const [host] = await clients(t, 1)
  await host.createRoom('방장')
  const since = performance.now()
  const pick = next(host, 'enter_pick', 9000)
  host.startMatch()
  await pick
  assert.ok(performance.now() - since >= 5900)
  assert.equal(host.room.phase, 'pick')
})

async function enterPick(host, guest) {
  const seed = await loading(host, guest)
  await both(host, guest, 'enter_pick', () => { host.clientLoaded(); guest.clientLoaded() })
  return seed
}

test('캐릭터 선택과 보드·미니게임 전송 권한, 큰 상태, 이탈 후 CPU 대행', async t => {
  const [host, guest] = await clients(t)
  const seed = await enterPick(host, guest)
  await sendError(guest, 'INVALID_SEAT', 'pick_cursor', {seat: 2, cell: 0})
  await sendError(host, 'INVALID_SEAT', 'pick_lock', {seat: 1, login: 'bob'})
  const cursor = next(host, 'pick_cursor')
  guest.send('pick_cursor', {cell: 4, from: 0})
  assert.deepEqual(await cursor, {type: 'pick_cursor', seat: 1, cell: 4, from: 1})
  const lock = next(guest, 'pick_lock')
  host.send('pick_lock', {seat: 2, login: 'cpu'})
  assert.deepEqual(await lock, {type: 'pick_lock', seat: 2, login: 'cpu', from: 0})
  await sendError(guest, 'HOST_ONLY', 'enter_board')
  await sendError(host, 'WRONG_PHASE', 'board_action', {seat: 0, action: {type: 'roll'}})
  const players = ['host', 'guest', 'cpu'].map((id, seat) => ({id, seat, cpu: seat === 2}))
  const [a, b] = await both(host, guest, 'enter_board', () => host.send('enter_board', {players, seed: -1}))
  assert.deepEqual(a, b)
  assert.equal(a.seed, seed)
  assert.deepEqual(a.players, players)
  assert.equal(guest.room.phase, 'board')
  await sendError(guest, 'INVALID_SEAT', 'board_action', {seat: 0, action: {type: 'roll'}})
  await sendError(host, 'INVALID_SEAT', 'board_action', {seat: 1, action: {type: 'roll'}})
  await sendError(host, 'INVALID_SEAT', 'board_action', {seat: 3, action: {type: 'roll'}})
  const action = {type: 'event-result', coins: 5}
  const [h, g] = await both(host, guest, 'board_action', () => guest.send('board_action', {seat: 1, action}))
  assert.deepEqual(h, g)
  assert.deepEqual(h.action, action)
  assert.equal(h.seat, 1)
  const preview = next(host, 'event_preview')
  guest.send('event_preview', {seat: 1, progress: 0.2})
  assert.equal((await preview).progress, 0.2)
  await sendError(guest, 'INVALID_SEAT', 'mg_input', {seat: 2, mask: 3})
  const input = next(host, 'mg_input')
  guest.send('mg_input', {mask: 17})
  assert.deepEqual(await input, {type: 'mg_input', seat: 1, from: 1, mask: 17})
  await sendError(guest, 'HOST_ONLY', 'mg_state')
  await sendError(guest, 'HOST_ONLY', 'mg_finish')
  for (const count of [200, 70000]) {
    const state = next(guest, 'mg_state')
    const snapshot = 'x'.repeat(count)
    host.send('mg_state', {snapshot})
    assert.equal((await state).snapshot, snapshot)
  }
  const finish = next(guest, 'mg_finish')
  host.send('mg_finish', {ranking: [2, 1, 0]})
  assert.deepEqual((await finish).ranking, [2, 1, 0])
  const takeover = next(host, 'seat_cpu_takeover')
  guest.close()
  assert.equal((await takeover).seat, 1)
  assert.equal(host.room.seats[1].cpu, true)
  assert.equal(host.room.seats[1].connected, false)
  const cpu = next(host, 'board_action')
  host.send('board_action', {seat: 1, action: {type: 'roll'}})
  assert.equal((await cpu).seat, 1)
})

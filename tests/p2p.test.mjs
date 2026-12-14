import test from 'node:test'
import assert from 'node:assert/strict'
import {NetClient} from '../src/net/client.mjs'
import {P2PHostSocket, P2PGuestSocket, isLoopbackOrigin, shareBaseURL, hasRelayServer, resetRelayCache} from '../src/net/p2p.mjs'
import {LobbyScene} from '../src/scenes/lobby.mjs'

/** 메모리 안에서 PeerJS 시그널링 + WebRTC DataChannel 쌍을 재현하는 가상 환경. */
function makeVirtualNetwork() {
  const signalPeers = new Map() // id -> ws
  const offerBus = new Map()    // connectionId -> {offerCh, answerPC}

  class MockSignalWS {
    readyState = 0
    constructor(url) {
      const u = new URL(url)
      this.id = u.searchParams.get('id')
      queueMicrotask(() => {
        if (this.readyState === 3) return
        if (signalPeers.has(this.id)) {
          this.readyState = 1
          this.onmessage?.({data: JSON.stringify({type: 'ID-TAKEN'})})
          return
        }
        signalPeers.set(this.id, this)
        this.readyState = 1
        this.onmessage?.({data: JSON.stringify({type: 'OPEN'})})
      })
    }

    send(raw) {
      const msg = JSON.parse(raw)
      if (msg.type === 'HEARTBEAT') return
      const target = signalPeers.get(msg.dst)
      if (!target || target.readyState !== 1) {
        queueMicrotask(() => this.onmessage?.({
          data: JSON.stringify({type: 'ERROR', payload: {msg: `Could not connect to peer ${msg.dst}`}}),
        }))
        return
      }
      queueMicrotask(() => target.onmessage?.({data: JSON.stringify({...msg, src: this.id})}))
    }

    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      if (signalPeers.get(this.id) === this) signalPeers.delete(this.id)
      this.onclose?.({code: 1000})
    }
  }

  class MockDataChannel {
    readyState = 'connecting'
    peer = null
    send(data) {
      if (this.readyState !== 'open' || this.peer?.readyState !== 'open') return
      queueMicrotask(() => this.peer?.onmessage?.({data}))
    }
    close() {
      if (this.readyState === 'closed') return
      this.readyState = 'closed'
      const other = this.peer
      this.peer = null
      this.onclose?.()
      if (other && other.readyState !== 'closed') other.close()
    }
  }

  let seq = 0
  class MockRTCPeerConnection {
    iceConnectionState = 'new'
    id = ++seq
    createDataChannel() {
      this.localChannel = new MockDataChannel()
      return this.localChannel
    }
    async createOffer() { return {type: 'offer', sdp: `offer-${this.id}`} }
    async setLocalDescription(desc) {
      this.localDesc = desc
      if (desc.type === 'offer') offerBus.set(desc.sdp, this)
      queueMicrotask(() => this.onicecandidate?.({candidate: {candidate: `cand-${this.id}`}}))
    }
    async setRemoteDescription(desc) {
      this.remoteDesc = desc
      if (desc.type === 'offer') {
        const caller = offerBus.get(desc.sdp)
        const hostCh = new MockDataChannel()
        const guestCh = caller.localChannel
        hostCh.peer = guestCh; guestCh.peer = hostCh
        this.remoteChannel = hostCh
      }
    }
    async createAnswer() { return {type: 'answer', sdp: `answer-${this.id}`} }
    async addIceCandidate() {
      if (this.remoteChannel && this.remoteChannel.readyState === 'connecting') {
        const hostCh = this.remoteChannel
        const guestCh = hostCh.peer
        hostCh.readyState = 'open'
        guestCh.readyState = 'open'
        this.iceConnectionState = 'connected'
        this.ondatachannel?.({channel: hostCh})
        queueMicrotask(() => guestCh.onopen?.())
      }
    }
    close() {
      this.iceConnectionState = 'closed'
      this.localChannel?.close()
      this.remoteChannel?.close()
    }
  }

  return {WebSocketImpl: MockSignalWS, RTCPeerConnectionImpl: MockRTCPeerConnection, signalPeers}
}

function next(net, type) {
  return new Promise(resolve => {
    const off = net.on(type, msg => { off(); resolve(msg) })
  })
}

test('P2P URL 도우미: 루프백 판별과 서브경로 포함 초대 링크를 유지한다', () => {
  assert.equal(isLoopbackOrigin('http://localhost:4173'), true)
  assert.equal(isLoopbackOrigin('http://127.0.0.1:8765'), true)
  assert.equal(isLoopbackOrigin('https://rlaope.github.io'), false)
  assert.equal(isLoopbackOrigin('https://abc-xyz.trycloudflare.com'), false)
  assert.equal(shareBaseURL({origin: 'https://rlaope.github.io', pathname: '/hermes-party/'}), 'https://rlaope.github.io/hermes-party')
  assert.equal(shareBaseURL({origin: 'https://rlaope.github.io', pathname: '/hermes-party/index.html'}), 'https://rlaope.github.io/hermes-party')
  assert.equal(shareBaseURL({origin: 'http://192.168.50.196:4173', pathname: '/'}), 'http://192.168.50.196:4173')
})

test('P2P 호스트·게스트: 방 생성 → 코드 참가 → 규칙 동기화 → 시작 → 재경기 → 이탈 CPU 인계', async () => {
  const netEnv = makeVirtualNetwork()
  const host = new NetClient(null, {socketFactory: () => new P2PHostSocket({code: 'ABC23', ...netEnv})})
  const room = await host.createRoom('KamiHost')
  assert.equal(room.code, 'ABC23')
  assert.equal(host.seat, 0)
  assert.equal(host.isHost, true)

  const guest1 = new NetClient(null, {socketFactory: () => new P2PGuestSocket('abc23', netEnv)})
  const hostSawG1 = next(host, 'room_state')
  const g1Room = await guest1.joinRoom('abc23', 'Friend1')
  await hostSawG1
  assert.equal(g1Room.code, 'ABC23')
  assert.equal(guest1.seat, 1)
  assert.equal(host.room.seats[1].nickname, 'Friend1')

  // 존재하지 않는 코드는 ROOM_NOT_FOUND로 거절된다.
  const wrong = new NetClient(null, {socketFactory: () => new P2PGuestSocket('ZZZZZ', netEnv)})
  await assert.rejects(() => wrong.joinRoom('ZZZZZ', 'Lost'), err => err.code === 'ROOM_NOT_FOUND')

  // 방장 규칙 변경이 게스트에 실시간 동기화된다.
  const synced = next(guest1, 'room_state')
  host.setRules({rounds: 5, bonusStars: 'party', startCoins: 20})
  await synced
  assert.deepEqual(guest1.room.rules, {rounds: 5, bonusStars: 'party', startCoins: 20})

  // 준비 → 매치 시작 → 로딩 → 픽 → 보드 → 로비 재경기
  const readyState = next(host, 'room_state')
  guest1.toggleReady()
  await readyState
  const loading = Promise.all([next(host, 'match_loading'), next(guest1, 'match_loading')])
  host.startMatch()
  await loading
  const pick = Promise.all([next(host, 'enter_pick'), next(guest1, 'enter_pick')])
  host.clientLoaded(); guest1.clientLoaded()
  await pick
  const board = Promise.all([next(host, 'enter_board'), next(guest1, 'enter_board')])
  host.send('enter_board', {players: [{id: 'teknium1', seat: 0, cpu: false}, {id: 'witcheer', seat: 1, cpu: false}]})
  await board
  const rematch = Promise.all([next(host, 'return_to_lobby'), next(guest1, 'return_to_lobby')])
  host.returnToLobby()
  await rematch
  assert.equal(guest1.room.phase, 'lobby')
  assert.equal(guest1.room.code, 'ABC23')
  assert.equal(guest1.room.seats[1].ready, false)

  // 게스트가 나가면 로비에서 빈 자리로 복귀한다.
  const left = next(host, 'room_state')
  guest1.close()
  await left
  assert.equal(host.room.seats[1].connected, false)
  assert.equal(host.room.seats[1].mode, 'open')
  host.close()
})

test('로비 초대 링크: 외부 터널/GitHub Pages 도메인은 사설 LAN IP로 덮어쓰지 않는다', async () => {
  const fakeApp = {
    net: {
      mode: 'p2p', seat: 0, isHost: true,
      room: {code: 'P2P99', hostSeat: 0, phase: 'lobby', rules: {rounds: 10, bonusStars: 'classic', startCoins: 10}, seats: []},
      on: () => () => {},
    },
    input: {setHumanSeats() {}, setLocalSeat() {}, pointerPos: null},
    audio: {bgm() {}},
    hp: {},
  }
  const lobby = new LobbyScene(fakeApp, 'https://rlaope.github.io/hermes-party')
  await lobby.lanURL()
  assert.equal(lobby.inviteLink, 'https://rlaope.github.io/hermes-party/?join=P2P99')

  // LAN 모드라도 외부 터널(https://*.trycloudflare.com)이면 사설 IP로 덮어쓰지 않는다.
  fakeApp.net.mode = 'lan'
  const tunnelLobby = new LobbyScene(fakeApp, 'https://demo-room.trycloudflare.com')
  await tunnelLobby.lanURL()
  assert.equal(tunnelLobby.inviteLink, 'https://demo-room.trycloudflare.com/?join=P2P99')
})

test('hasRelayServer: /api/info가 404면 정적 호스팅(false)으로 판별한다', async t => {
  resetRelayCache()
  const prevFetch = globalThis.fetch
  globalThis.fetch = async () => ({ok: false, status: 404})
  t.after(() => { globalThis.fetch = prevFetch; resetRelayCache() })
  assert.equal(await hasRelayServer('https://static.example.com'), false)
})

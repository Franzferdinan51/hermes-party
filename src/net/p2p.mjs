// 외부 라이브러리 없는 순수 WebRTC DataChannel + 공용 PeerJS 시그널링 트랜스포트.
// 정적 웹(GitHub Pages 등)에서도 유저 1의 브라우저가 직접 RoomManager를 실행해 방 호스트가 된다.
import {RoomManager, generateRoomCode} from './room-core.mjs'

const SIGNAL_BASE = 'wss://0.peerjs.com/peerjs?key=peerjs'
const PEER_PREFIX = 'hermes-party-v1-'
const ICE_SERVERS = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
  {urls: 'stun:stun.cloudflare.com:3478'},
]

const relayCache = new Map()

function randToken() {
  const bytes = new Uint8Array(8)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export function isLoopbackOrigin(origin) {
  try {
    const {hostname} = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1'
  } catch { return false }
}

/** GitHub Pages 프로젝트 서브경로(/hermes-party)까지 포함한 초대 기본 주소. */
export function shareBaseURL(loc = globalThis.location) {
  if (!loc?.origin) return ''
  const path = (loc.pathname ?? '/').replace(/\/(?:index\.html)?$/, '')
  return `${loc.origin}${path}`
}

/** 현재 origin에 내장 Node LAN 서버(/api/info)가 살아 있는지 확인한다. */
export async function hasRelayServer(origin = globalThis.location?.origin) {
  if (!origin || !/^https?:\/\//.test(origin)) return false
  try {
    const {hostname} = new URL(origin)
    if (/\.(?:github\.io|pages\.dev|netlify\.app|vercel\.app)$/i.test(hostname)) return false
  } catch { return false }
  if (relayCache.has(origin)) return relayCache.get(origin)
  const probe = (async () => {
    const ctrl = globalThis.AbortController ? new AbortController() : null
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1200) : null
    try {
      const res = await fetch(`${origin}/api/info`, {cache: 'no-store', signal: ctrl?.signal})
      if (!res.ok) return false
      const data = await res.json()
      return Array.isArray(data?.lanUrls) && Number.isInteger(data?.port)
    } catch { return false }
    finally { if (timer) clearTimeout(timer) }
  })()
  relayCache.set(origin, probe)
  return probe
}

export function resetRelayCache() { relayCache.clear() }

/** RoomManager.connect(peer)에 꽂는 최소 이벤트 에미터. */
class MemoryPeer {
  listeners = new Map()
  closed = false

  constructor(deliver) { this.deliver = deliver }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(fn)
  }

  once(type, fn) {
    const wrap = (...args) => { this.listeners.get(type)?.delete(wrap); fn(...args) }
    this.on(type, wrap)
  }

  emit(type, value) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(value)
  }

  send(text) { if (!this.closed) this.deliver(text) }

  close() {
    if (this.closed) return
    this.closed = true
    this.emit('close')
  }
}

function createSignaling(id, {WebSocketImpl = globalThis.WebSocket, signalBase = SIGNAL_BASE} = {}) {
  return new WebSocketImpl(`${signalBase}&id=${encodeURIComponent(id)}&token=${randToken()}`)
}

/** 호스트 브라우저용 가상 소켓: 로컬 RoomManager + 원격 게스트 WebRTC DataChannel 수락. */
export class P2PHostSocket {
  readyState = 0 // CONNECTING
  code = null
  rooms = new RoomManager()
  guests = new Map() // remoteId -> {pc, channel, peer, pendingIce, remoteSet}
  closed = false
  attempts = 0
  heartbeat = null

  constructor(opts = {}) {
    this.opts = opts
    this.WebSocketImpl = opts.WebSocketImpl ?? globalThis.WebSocket
    this.RTCPeerConnectionImpl = opts.RTCPeerConnectionImpl ?? globalThis.RTCPeerConnection
    this.hostPeer = new MemoryPeer(text => {
      if (this.closed || this.readyState !== 1) return
      queueMicrotask(() => { if (!this.closed) this.onmessage?.({data: text}) })
    })
    this.rooms.connect(this.hostPeer)
    this.register()
  }

  register() {
    if (this.closed) return
    this.attempts += 1
    const code = this.opts.code && this.attempts === 1 ? this.opts.code.toUpperCase() : generateRoomCode()
    this.code = code
    const id = `${PEER_PREFIX}${code}`
    const ws = this.signal = createSignaling(id, this.opts)
    ws.onmessage = ev => this.onSignal(ws, ev.data)
    ws.onerror = () => {
      if (this.signal !== ws || this.closed) return
      if (this.readyState === 0) this.fail()
    }
    ws.onclose = () => {
      if (this.signal !== ws || this.closed) return
      if (this.readyState === 0) this.fail()
      else {
        // 방이 열린 뒤 시그널링 소켓이 잠깐 끊겨도 이미 연결된 P2P 경기는 유지하고, 로비면 재등록한다.
        clearInterval(this.heartbeat)
        this.heartbeat = null
      }
    }
  }

  fail() {
    this.closed = true
    this.readyState = 3
    clearInterval(this.heartbeat)
    this.onerror?.()
    this.onclose?.({code: 1006})
  }

  onSignal(ws, raw) {
    if (this.signal !== ws || this.closed) return
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    if (msg.type === 'HEARTBEAT') {
      if (ws.readyState === 1) ws.send(JSON.stringify({type: 'HEARTBEAT'}))
      return
    }
    if (msg.type === 'ID-TAKEN') {
      ws.onclose = null; ws.onerror = null; ws.close()
      if (this.attempts < 5) this.register()
      else this.fail()
      return
    }
    if (msg.type === 'OPEN') {
      this.readyState = 1
      this.heartbeat = setInterval(() => {
        if (this.signal?.readyState === 1) this.signal.send(JSON.stringify({type: 'HEARTBEAT'}))
      }, 25000)
      this.heartbeat?.unref?.()
      this.onopen?.()
      return
    }
    if (msg.type === 'OFFER' && msg.src && msg.payload?.sdp) {
      this.acceptGuest(msg.src, msg.payload).catch(() => this.dropGuest(msg.src))
    } else if (msg.type === 'CANDIDATE' && msg.src && msg.payload?.candidate) {
      const g = this.guests.get(msg.src)
      if (!g) return
      if (g.remoteSet) g.pc.addIceCandidate(msg.payload.candidate).catch(() => {})
      else g.pendingIce.push(msg.payload.candidate)
    } else if (msg.type === 'ERROR' && this.readyState === 0) {
      this.fail()
    }
  }

  async acceptGuest(remoteId, payload) {
    this.dropGuest(remoteId)
    const pc = new this.RTCPeerConnectionImpl({iceServers: ICE_SERVERS})
    const entry = {pc, channel: null, peer: null, pendingIce: [], remoteSet: false}
    this.guests.set(remoteId, entry)

    pc.onicecandidate = e => {
      if (e.candidate && this.signal?.readyState === 1) {
        this.signal.send(JSON.stringify({
          type: 'CANDIDATE', dst: remoteId,
          payload: {candidate: e.candidate, type: 'data', connectionId: payload.connectionId},
        }))
      }
    }
    pc.oniceconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.iceConnectionState)) {
        this.dropGuest(remoteId)
      } else if (pc.iceConnectionState === 'disconnected') {
        clearTimeout(entry.discTimer)
        entry.discTimer = setTimeout(() => {
          if (pc.iceConnectionState === 'disconnected') this.dropGuest(remoteId)
        }, 4000)
      } else if (['connected', 'completed'].includes(pc.iceConnectionState)) {
        clearTimeout(entry.discTimer)
      }
    }
    pc.ondatachannel = e => {
      const ch = entry.channel = e.channel
      const peer = entry.peer = new MemoryPeer(text => {
        if (ch.readyState === 'open') ch.send(text)
      })
      this.rooms.connect(peer)
      ch.onmessage = ev => {
        if (typeof ev.data === 'string') peer.emit('text', ev.data)
      }
      ch.onclose = () => this.dropGuest(remoteId)
      ch.onerror = () => this.dropGuest(remoteId)
    }

    await pc.setRemoteDescription(payload.sdp)
    entry.remoteSet = true
    for (const c of entry.pendingIce) await pc.addIceCandidate(c).catch(() => {})
    entry.pendingIce.length = 0

    const answer = await pc.createAnswer()
    await pc.setLocalDescription(answer)
    if (this.signal?.readyState === 1) {
      this.signal.send(JSON.stringify({
        type: 'ANSWER', dst: remoteId,
        payload: {sdp: answer, type: 'data', connectionId: payload.connectionId},
      }))
    }
  }

  dropGuest(remoteId) {
    const g = this.guests.get(remoteId)
    if (!g) return
    this.guests.delete(remoteId)
    clearTimeout(g.discTimer)
    g.peer?.close()
    try { g.channel?.close() } catch { /* ignore */ }
    try { g.pc?.close() } catch { /* ignore */ }
  }

  send(text) {
    if (this.closed || this.readyState !== 1) return
    let out = text
    try {
      const parsed = JSON.parse(text)
      if (parsed?.type === 'create_room' && !parsed.code && this.code) {
        out = JSON.stringify({...parsed, code: this.code})
      }
    } catch { /* pass raw */ }
    this.hostPeer.emit('text', out)
  }

  close(code = 1000) {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    clearInterval(this.heartbeat)
    this.hostPeer.close()
    for (const remoteId of [...this.guests.keys()]) this.dropGuest(remoteId)
    try { this.signal?.close() } catch { /* ignore */ }
    this.onclose?.({code})
  }
}

/** 게스트 브라우저용 가상 소켓: 5자리 방 코드의 호스트 브라우저에 WebRTC DataChannel 연결. */
export class P2PGuestSocket {
  readyState = 0 // CONNECTING
  closed = false
  remoteSet = false
  pendingIce = []

  constructor(code, opts = {}) {
    this.code = String(code ?? '').trim().toUpperCase()
    this.dst = `${PEER_PREFIX}${this.code}`
    this.opts = opts
    this.RTCPeerConnectionImpl = opts.RTCPeerConnectionImpl ?? globalThis.RTCPeerConnection
    this.connectionId = `dc_${randToken().slice(0, 8)}`
    const myId = `${PEER_PREFIX}g-${randToken().slice(0, 10)}`
    const ws = this.signal = createSignaling(myId, opts)
    ws.onmessage = ev => this.onSignal(ev.data)
    ws.onerror = () => { if (!this.closed && this.readyState === 0) this.fail('CONNECTION_FAILED') }
    ws.onclose = () => { if (!this.closed && this.readyState === 0) this.fail('DISCONNECTED') }
    this.onUnload = () => this.cleanup()
    globalThis.addEventListener?.('pagehide', this.onUnload)
  }

  fail(code) {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.cleanup()
    if (code === 'ROOM_NOT_FOUND') {
      queueMicrotask(() => this.onmessage?.({data: JSON.stringify({type: 'error', code: 'ROOM_NOT_FOUND'})}))
    } else {
      this.onerror?.()
      this.onclose?.({code: 1006})
    }
  }

  async startOffer() {
    const pc = this.pc = new this.RTCPeerConnectionImpl({iceServers: ICE_SERVERS})
    const ch = this.channel = pc.createDataChannel('room', {ordered: true})
    const queuedLocalIce = []
    let offerSent = false
    const sendCandidate = candidate => {
      if (this.signal?.readyState === 1) {
        this.signal.send(JSON.stringify({
          type: 'CANDIDATE', dst: this.dst,
          payload: {candidate, type: 'data', connectionId: this.connectionId},
        }))
      }
    }
    ch.onopen = () => {
      if (this.closed) return
      this.readyState = 1
      // DataChannel이 열리면 시그널링 소켓은 더 이상 필요 없다.
      try { this.signal?.close() } catch { /* ignore */ }
      this.onopen?.()
    }
    ch.onmessage = ev => {
      if (!this.closed && typeof ev.data === 'string') this.onmessage?.({data: ev.data})
    }
    ch.onclose = () => {
      if (this.closed) return
      this.closed = true
      this.readyState = 3
      this.cleanup()
      this.onclose?.({code: 1000})
    }
    ch.onerror = () => {
      if (!this.closed && this.readyState === 0) this.fail('CONNECTION_FAILED')
    }
    pc.onicecandidate = e => {
      if (!e.candidate) return
      if (offerSent) sendCandidate(e.candidate)
      else queuedLocalIce.push(e.candidate)
    }
    pc.oniceconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.iceConnectionState) && !this.closed) {
        if (this.readyState === 0) this.fail('CONNECTION_FAILED')
        else this.close(1006)
      }
    }
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    if (this.signal?.readyState === 1) {
      this.signal.send(JSON.stringify({
        type: 'OFFER', dst: this.dst,
        payload: {sdp: offer, type: 'data', connectionId: this.connectionId, label: 'room', serialization: 'raw', reliable: true},
      }))
      offerSent = true
      for (const candidate of queuedLocalIce) sendCandidate(candidate)
      queuedLocalIce.length = 0
    }
  }

  async onSignal(raw) {
    if (this.closed) return
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    if (msg.type === 'HEARTBEAT') {
      if (this.signal?.readyState === 1) this.signal.send(JSON.stringify({type: 'HEARTBEAT'}))
      return
    }
    if (msg.type === 'OPEN') {
      this.startOffer().catch(() => this.fail('CONNECTION_FAILED'))
      return
    }
    if (msg.type === 'ANSWER' && this.pc && msg.payload?.sdp) {
      try {
        await this.pc.setRemoteDescription(msg.payload.sdp)
        this.remoteSet = true
        for (const c of this.pendingIce) await this.pc.addIceCandidate(c).catch(() => {})
        this.pendingIce.length = 0
      } catch { this.fail('CONNECTION_FAILED') }
      return
    }
    if (msg.type === 'CANDIDATE' && this.pc && msg.payload?.candidate) {
      if (this.remoteSet) this.pc.addIceCandidate(msg.payload.candidate).catch(() => {})
      else this.pendingIce.push(msg.payload.candidate)
      return
    }
    if (msg.type === 'ERROR' || msg.type === 'EXPIRE') {
      const text = String(msg.payload?.msg ?? '')
      if (/could not connect|does not exist|unavailable/i.test(text) || msg.type === 'EXPIRE') {
        this.fail('ROOM_NOT_FOUND')
      } else this.fail('CONNECTION_FAILED')
    }
  }

  send(text) {
    if (!this.closed && this.readyState === 1 && this.channel?.readyState === 'open') {
      this.channel.send(text)
    }
  }

  cleanup() {
    globalThis.removeEventListener?.('pagehide', this.onUnload)
    try { this.signal?.close() } catch { /* ignore */ }
    try { this.channel?.close() } catch { /* ignore */ }
    try { this.pc?.close() } catch { /* ignore */ }
  }

  close(code = 1000) {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.cleanup()
    this.onclose?.({code})
  }
}

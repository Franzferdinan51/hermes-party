// iuiu (11i.xyz) live edge backend adapter for Hermes Party.
// Provides:
//  - Stateful Edge Multiplayer Rooms (1-link instant join, public room browser, CPU takeover on leave)
//  - Anti-cheat Global Leaderboard + Cloud Save profile stats + Analytics telemetry
//  - Seamless zero-impact no-op when running locally / in Hermes Desktop without iuiu config.
import {RoomManager, generateRoomCode} from './room-core.mjs'

let sdkModPromise = null
let clientPromise = null
let activeRun = null
let initialized = false

/** Resolve active iuiu config from hosted window.IUIU_CONFIG or embedded jam build config. */
export function getIuiuConfig() {
  const hosted = globalThis.IUIU_CONFIG
  const embed = globalThis.__IUIU_EMBED_CONFIG__
  const projectId = hosted?.projectId || embed?.projectId || ''
  const publishableKey = hosted?.publishableKey || embed?.publishableKey || ''
  if (!projectId || !publishableKey) return null
  const endpoint = String(hosted?.endpoint || embed?.endpoint || 'https://11i.xyz').replace(/\/$/, '')
  const playUrl = String(hosted?.playUrl || embed?.playUrl || '').replace(/\/$/, '')
  return {projectId, publishableKey, endpoint, playUrl}
}

export function isIuiuAvailable() {
  return Boolean(getIuiuConfig())
}

export function getIuiuPlayUrl() {
  const cfg = getIuiuConfig()
  return cfg?.playUrl || ''
}

export function getAutoRoomCode() {
  try {
    const ch = globalThis.iuiu?.channel?.context?.autoRoomCode
    if (typeof ch === 'string' && /^[A-Za-z0-9]{4,10}$/.test(ch.trim())) return ch.trim().toUpperCase()
  } catch { /* ignore */ }
  try {
    const cfgCode = globalThis.IUIU_CONFIG?.roomCode
    if (typeof cfgCode === 'string' && /^[A-Za-z0-9]{4,10}$/.test(cfgCode.trim())) return cfgCode.trim().toUpperCase()
  } catch { /* ignore */ }
  return ''
}

async function loadSdk() {
  if (!sdkModPromise) sdkModPromise = import('./iuiu-sdk.mjs')
  return sdkModPromise
}

/** Lazily bootstrap a singleton IuiuGameClient (hydrating hosted session if present). */
export async function getIuiuClient({displayName, createClient} = {}) {
  const cfg = getIuiuConfig()
  if (!cfg) return null
  if (!clientPromise) {
    clientPromise = (async () => {
      let initialSession
      try {
        const s = await globalThis.iuiu?.getSession?.()
        if (s?.token && s?.player) initialSession = s
      } catch { /* ignore */ }
      const factory = createClient ?? (await loadSdk()).createGameClient
      const client = factory({
        projectId: cfg.projectId,
        publishableKey: cfg.publishableKey,
        endpoint: cfg.endpoint,
        initialSession,
      })
      await client.auth.ensureSession(displayName ? {displayName} : undefined)
      try { client.analytics.startSession({entry: 'play'}) } catch { /* ignore */ }
      try { globalThis.iuiu?.channel?.lifecycle?.gameReady?.() } catch { /* ignore */ }
      return client
    })().catch(err => {
      clientPromise = null
      throw err
    })
  }
  const client = await clientPromise
  if (displayName && client) {
    const clean = String(displayName).trim().slice(0, 16)
    const cur = client.auth.getCachedPlayer?.()?.displayName
    if (clean && clean !== cur) {
      client.auth.updateProfile({displayName: clean}).catch(() => {})
    }
  }
  return client
}

/** Non-blocking boot hook called once when the game starts. */
export function initIuiu() {
  if (initialized || !isIuiuAvailable()) return Promise.resolve(null)
  initialized = true
  return getIuiuClient().catch(() => null)
}

export function trackEvent(event, properties = {}) {
  if (!isIuiuAvailable()) return
  try { globalThis.iuiu?.track?.(event, properties) } catch { /* ignore */ }
  getIuiuClient().then(c => c?.analytics?.track?.(event, properties)).catch(() => {})
}

export function openIuiuOverlay(tab = 'leaderboard') {
  try {
    if (typeof globalThis.iuiu?.openOverlay === 'function') {
      globalThis.iuiu.openOverlay(tab)
      return true
    }
  } catch { /* ignore */ }
  return false
}

/** RoomManager.connect(peer) compatible in-memory peer. */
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

/**
 * Virtual WebSocket for a room Host backed by a live iuiu Stateful Edge Room.
 * Runs Hermes Party's deterministic RoomManager locally on the host and relays guest messages
 * over iuiu's edge WebSocket room (zero NAT/firewall issues, 1-link instant join).
 */
export class IuiuHostSocket {
  readyState = 0
  code = null
  rooms = new RoomManager()
  guests = new Map() // playerId -> MemoryPeer
  closed = false
  unsubs = []
  iuiuRoom = null

  constructor(opts = {}) {
    this.opts = opts
    this.hostPeer = new MemoryPeer(text => {
      if (this.closed || this.readyState !== 1) return
      queueMicrotask(() => { if (!this.closed) this.onmessage?.({data: text}) })
    })
    this.rooms.connect(this.hostPeer)
    this.init().catch(() => this.fail())
  }

  async init() {
    const client = this.opts.client ?? await getIuiuClient({displayName: this.opts.nickname})
    if (!client || this.closed) return this.fail()
    let room = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidate = (this.opts.code && attempt === 0)
        ? String(this.opts.code).trim().toUpperCase()
        : generateRoomCode()
      try {
        room = await client.rooms.create({
          name: `${this.opts.nickname || 'Host'}'s Party`,
          maxPlayers: 4,
          isPublic: true,
          roomCode: candidate,
          metadata: {game: 'hermes-party', hostName: this.opts.nickname || 'Host'},
        }, {autoReconnect: true})
        break
      } catch {
        if (attempt === 2) throw new Error('ROOM_CREATE_FAILED')
      }
    }
    if (!room || this.closed) {
      try { room?.leave() } catch { /* ignore */ }
      return this.fail()
    }
    this.iuiuRoom = room
    this.code = String(room.roomCode).toUpperCase()
    room.setRoomState({
      hpHostId: room.myPlayerId,
      code: this.code,
      phase: 'lobby',
      hostName: this.opts.nickname || 'Host',
    })

    this.unsubs.push(
      room.on('hp_c2h', (payload, fromPlayerId) => {
        if (this.closed || !fromPlayerId || fromPlayerId === room.myPlayerId) return
        const text = typeof payload === 'string' ? payload : payload?.text
        if (typeof text !== 'string') return
        let peer = this.guests.get(fromPlayerId)
        if (!peer) {
          peer = new MemoryPeer(out => {
            if (!this.closed && this.iuiuRoom?.connected) {
              this.iuiuRoom.emit('hp_h2c', {text: out}, fromPlayerId)
            }
          })
          this.guests.set(fromPlayerId, peer)
          this.rooms.connect(peer)
        }
        peer.emit('text', text)
      }),
      room.onPlayersChange(players => {
        if (this.closed) return
        const alive = new Set(players.filter(p => p.connected !== false).map(p => p.playerId))
        for (const [pid, peer] of [...this.guests.entries()]) {
          if (!alive.has(pid)) {
            this.guests.delete(pid)
            peer.close()
          }
        }
      }),
      room.onStatusChange(status => {
        if (!this.closed && this.readyState === 0 && status === 'disconnected') this.fail()
      }),
    )

    this.readyState = 1
    this.onopen?.()
    trackEvent('room_created', {code: this.code, transport: 'iuiu'})
  }

  fail() {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.cleanup()
    this.onerror?.()
    this.onclose?.({code: 1006})
  }

  send(text) {
    if (this.closed || this.readyState !== 1) return
    let out = text
    try {
      const parsed = JSON.parse(text)
      if (parsed?.type === 'create_room' && !parsed.code && this.code) {
        out = JSON.stringify({...parsed, code: this.code})
      } else if (parsed?.type === 'start_match') {
        this.iuiuRoom?.setRoomState?.({phase: 'playing'})
      } else if (parsed?.type === 'return_to_lobby') {
        this.iuiuRoom?.setRoomState?.({phase: 'lobby'})
      }
    } catch { /* pass raw */ }
    this.hostPeer.emit('text', out)
  }

  cleanup() {
    for (const off of this.unsubs) { try { off() } catch { /* ignore */ } }
    this.unsubs.length = 0
    this.hostPeer.close()
    for (const peer of this.guests.values()) peer.close()
    this.guests.clear()
    try { this.iuiuRoom?.leave() } catch { /* ignore */ }
    this.iuiuRoom = null
  }

  close(code = 1000) {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.cleanup()
    this.onclose?.({code})
  }
}

/**
 * Virtual WebSocket for a room Guest backed by a live iuiu Stateful Edge Room.
 */
export class IuiuGuestSocket {
  readyState = 0
  closed = false
  unsubs = []
  iuiuRoom = null
  hostId = null

  constructor(code, opts = {}) {
    this.code = String(code ?? '').trim().toUpperCase()
    this.opts = opts
    this.init().catch(() => this.fail('CONNECTION_FAILED'))
  }

  resolveHost(room) {
    const explicit = room.state?.hpHostId
    if (typeof explicit === 'string' && explicit && explicit !== room.myPlayerId) {
      const present = room.players.some(p => p.playerId === explicit && p.connected !== false)
      if (present || room.players.length === 0) return explicit
    }
    if (room.hostPlayerId && room.hostPlayerId !== room.myPlayerId) return room.hostPlayerId
    return null
  }

  async init() {
    if (!this.code) return this.fail('ROOM_NOT_FOUND')
    const client = this.opts.client ?? await getIuiuClient({displayName: this.opts.nickname})
    if (!client || this.closed) return this.fail('CONNECTION_FAILED')
    let room
    try {
      room = await client.rooms.join(this.code, {autoReconnect: true})
    } catch {
      return this.fail('ROOM_NOT_FOUND')
    }
    if (this.closed) { try { room.leave() } catch { /* ignore */ } return }
    this.iuiuRoom = room

    // Wait briefly for snapshot/roomState to identify the Hermes Party host.
    let hostId = this.resolveHost(room)
    if (!hostId) {
      hostId = await new Promise(resolve => {
        let done = false
        const finish = id => {
          if (done) return
          done = true
          clearTimeout(timer)
          offState(); offHost(); offPlayers()
          resolve(id)
        }
        const check = () => {
          const id = this.resolveHost(room)
          if (id) finish(id)
        }
        const offState = room.onStateChange(check)
        const offHost = room.onHostChange(check)
        const offPlayers = room.onPlayersChange(check)
        const timer = setTimeout(() => finish(this.resolveHost(room)), this.opts.hostWaitMs ?? 2400)
        check()
      })
    }

    if (this.closed) return
    if (!hostId) {
      // Landed alone in an unhosted/empty room -> room code does not exist.
      return this.fail('ROOM_NOT_FOUND')
    }

    this.hostId = hostId
    this.unsubs.push(
      room.on('hp_h2c', (payload, fromPlayerId) => {
        if (this.closed) return
        if (fromPlayerId && this.hostId && fromPlayerId !== this.hostId) return
        const text = typeof payload === 'string' ? payload : payload?.text
        if (typeof text === 'string') this.onmessage?.({data: text})
      }),
      room.onPlayersChange(players => {
        if (this.closed || !this.hostId) return
        if (players.length > 0 && !players.some(p => p.playerId === this.hostId && p.connected !== false)) {
          this.close(1006)
        }
      }),
    )

    this.readyState = 1
    this.onopen?.()
    trackEvent('room_joined', {code: this.code, transport: 'iuiu'})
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

  send(text) {
    if (this.closed || this.readyState !== 1 || !this.iuiuRoom || !this.hostId) return
    this.iuiuRoom.emit('hp_c2h', {text}, this.hostId)
  }

  cleanup() {
    for (const off of this.unsubs) { try { off() } catch { /* ignore */ } }
    this.unsubs.length = 0
    try { this.iuiuRoom?.leave() } catch { /* ignore */ }
    this.iuiuRoom = null
  }

  close(code = 1000) {
    if (this.closed) return
    this.closed = true
    this.readyState = 3
    this.cleanup()
    this.onclose?.({code})
  }
}

/** List joinable public iuiu rooms currently open in lobby. */
export async function listPublicIuiuRooms() {
  if (!isIuiuAvailable()) return []
  try {
    const client = await getIuiuClient()
    if (!client) return []
    const rooms = await client.rooms.listPublic()
    return (Array.isArray(rooms) ? rooms : [])
      .filter(r => r && r.roomCode && r.playerCount > 0 && r.playerCount < (r.maxPlayers || 4))
      .slice(0, 6)
  } catch {
    return []
  }
}

/** Begin an anti-cheat verified leaderboard run when a match starts. */
export async function startLeaderboardRun() {
  if (!isIuiuAvailable()) return null
  try {
    const client = await getIuiuClient()
    if (!client) return null
    const run = await client.leaderboards.startRun('global')
    activeRun = {token: run.token, startedAt: Date.now(), expiresAt: run.expiresAt}
    return activeRun
  } catch {
    activeRun = null
    return null
  }
}

/** Compute canonical arcade party score from final match stats. */
export function computePartyScore({stars = 0, coins = 0, rank = 4, minigamesWon = 0} = {}) {
  const s = Math.max(0, Math.round(Number(stars) || 0))
  const c = Math.max(0, Math.round(Number(coins) || 0))
  const w = Math.max(0, Math.round(Number(minigamesWon) || 0))
  const crown = rank === 1 ? 500 : rank === 2 ? 200 : rank === 3 ? 75 : 0
  return Math.max(50, s * 1000 + c * 10 + w * 150 + crown)
}

/** Submit final match result to iuiu Global Leaderboard + update Cloud Save profile. */
export async function submitMatchScore(summary = {}) {
  if (!isIuiuAvailable()) return null
  const score = computePartyScore(summary)
  try {
    const client = await getIuiuClient()
    if (!client) return null
    const now = Date.now()
    let token = activeRun && activeRun.expiresAt > now + 5000 ? activeRun.token : null
    if (!token) {
      const run = await client.leaderboards.startRun('global')
      await new Promise(r => setTimeout(r, 1100))
      token = run.token
    }
    activeRun = null
    const res = await client.leaderboards.submit('global', score, {
      runToken: token,
      metadata: {
        stars: summary.stars ?? 0,
        coins: summary.coins ?? 0,
        rank: summary.rank ?? 4,
        minigamesWon: summary.minigamesWon ?? 0,
        turns: summary.turns ?? 10,
        mode: summary.mode ?? 'local',
        character: summary.character ?? '',
      },
    })
    // Also persist player lifetime stats to Cloud Save (best-effort).
    try {
      const cur = await client.storage.get('profile')
      const prev = cur?.data && typeof cur.data === 'object' ? cur.data : {}
      const next = {
        matchesPlayed: (Number(prev.matchesPlayed) || 0) + 1,
        wins: (Number(prev.wins) || 0) + (summary.rank === 1 ? 1 : 0),
        totalStars: (Number(prev.totalStars) || 0) + (Number(summary.stars) || 0),
        bestScore: Math.max(Number(prev.bestScore) || 0, score),
        lastCharacter: summary.character || prev.lastCharacter || '',
      }
      await client.storage.set('profile', next, cur?.version ? {expectedVersion: cur.version} : undefined)
    } catch { /* ignore storage contention */ }
    try {
      client.analytics.track('match_complete', {
        score, stars: summary.stars ?? 0, coins: summary.coins ?? 0,
        rank: summary.rank ?? 4, mode: summary.mode ?? 'local',
      })
    } catch { /* ignore */ }
    return {score, accepted: Boolean(res?.accepted), rank: res?.entry?.rank ?? null}
  } catch {
    return null
  }
}

/** Fetch top entries from iuiu Global Leaderboard. */
export async function fetchLeaderboard(limit = 10) {
  if (!isIuiuAvailable()) return null
  try {
    const client = await getIuiuClient()
    if (!client) return null
    return await client.leaderboards.getTop('global', {scope: 'all', limit})
  } catch {
    return null
  }
}

export function resetIuiuForTests() {
  clientPromise = null
  activeRun = null
  initialized = false
}

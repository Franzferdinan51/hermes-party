import {BONUS_MODES, DEFAULT_RULES, ROUND_OPTIONS, START_COIN_OPTIONS} from '../engine/engine.mjs'

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const PICK = ['pick_cursor', 'pick_lock', 'enter_board']
const BOARD = ['board_action', 'event_preview', 'mg_input', 'mg_state', 'mg_finish', 'return_to_lobby', 'emote']
const HOST_ONLY = ['enter_board', 'mg_state', 'mg_finish', 'return_to_lobby']

/** Node와 브라우저 모두에서 편향 없는 0..max-1 정수 난수를 반환한다. */
export function randomInt(max) {
  const limit = 0x100000000 - (0x100000000 % max)
  const buf = new Uint32Array(1)
  for (;;) {
    globalThis.crypto.getRandomValues(buf)
    if (buf[0] < limit) return buf[0] % max
  }
}

export function generateRoomCode() {
  return Array.from({length: 5}, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
}

function nickname(value) {
  if (typeof value !== 'string') return null
  const name = value.replace(/[\p{Cc}\p{Cs}<>\u202a-\u202e\u2066-\u2069]/gu, '').trim()
  return name && [...name].length <= 16 ? name : null
}

function emptySeat(seat, mode = 'open') {
  return {seat, mode, nickname: '', ready: false, connected: false, cpu: mode === 'cpu'}
}

function error(peer, code) {
  peer.send(JSON.stringify({type: 'error', code}))
}

// 서버(Node)와 P2P 호스트 브라우저가 공유하는 방 관리자.
export class RoomManager {
  rooms = new Map()

  connect(peer) {
    peer.on('text', text => {
      let msg
      try { msg = JSON.parse(text) } catch { return error(peer, 'BAD_MESSAGE') }
      if (typeof msg?.type !== 'string') return error(peer, 'BAD_MESSAGE')
      if (msg.type === 'create_room' || msg.type === 'join_room') return this.join(peer, msg)
      if (!peer.room) return error(peer, 'NOT_IN_ROOM')
      peer.room.receive(peer, msg)
    })
    peer.once('close', () => {
      const room = peer.room
      if (!room) return
      room.leave(peer.seat)
      if (!room.members.size) this.rooms.delete(room.code)
    })
  }

  join(peer, msg) {
    if (peer.room) return error(peer, 'ALREADY_IN_ROOM')
    const name = nickname(msg.nickname)
    if (!name) return error(peer, 'INVALID_NICKNAME')
    let room
    if (msg.type === 'create_room') {
      const preferred = typeof msg.code === 'string' && /^[A-Z0-9]{4,10}$/.test(msg.code.trim().toUpperCase())
        ? msg.code.trim().toUpperCase() : null
      let code = preferred && !this.rooms.has(preferred) ? preferred : null
      while (!code || this.rooms.has(code)) code = generateRoomCode()
      room = new Room(code)
      this.rooms.set(code, room)
    } else {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : ''
      room = this.rooms.get(code)
      if (!room) return error(peer, 'ROOM_NOT_FOUND')
      if (room.phase !== 'lobby') return error(peer, 'ALREADY_STARTED')
    }
    const slot = room.seats.find(s => s.mode === 'open')
    if (!slot) return error(peer, 'ROOM_FULL')
    peer.room = room
    peer.seat = slot.seat
    room.members.set(peer.seat, peer)
    Object.assign(slot, {mode: 'human', nickname: name, ready: peer.seat === room.hostSeat, connected: true})
    room.state()
  }
}

class Room {
  constructor(code) {
    this.code = code
    this.hostSeat = 0
    this.phase = 'lobby'
    this.seed = null
    this.rules = {...DEFAULT_RULES}
    this.seats = [0, 1, 2, 3].map(i => emptySeat(i))
    this.members = new Map()
  }

  broadcast(msg) {
    let text
    // JSON.parse가 읽을 수 있어도 깊이가 지나치면 다시 직렬화할 수 없다.
    try { text = JSON.stringify(msg) } catch (err) {
      if (err instanceof RangeError) return false
      throw err
    }
    for (const peer of this.members.values()) peer.send(text)
    return true
  }

  // 개인별 좌석 번호를 포함한 스냅샷이 전환 이벤트보다 먼저 도착한다.
  state(type, data = {}) {
    const {code, hostSeat, phase, seed, seats, rules} = this
    const room = {code, hostSeat, phase, seed, seats, rules}
    for (const [seat, peer] of this.members) {
      peer.send(JSON.stringify({type: 'room_state', seat, room}))
    }
    if (type) this.broadcast({...data, type, seed, room})
  }

  start() {
    for (const s of this.seats) {
      if (s.mode === 'open') this.seats[s.seat] = emptySeat(s.seat, 'cpu')
    }
    this.seed = randomInt(0x100000000)
    this.phase = 'loading'
    this.waiting = new Set(this.members.keys())
    this.timer = setTimeout(() => this.enterPick(), 6000)
    this.timer?.unref?.()
    this.state('match_loading')
  }

  returnToLobby() {
    this.phase = 'lobby'
    this.seed = null
    this.seats = this.seats.map(s => this.members.has(s.seat)
      ? {...s, mode: 'human', ready: s.seat === this.hostSeat, connected: true, cpu: false}
      : emptySeat(s.seat))
    this.state('return_to_lobby')
  }

  loaded(seat) {
    if (this.phase !== 'loading') return
    this.waiting.delete(seat)
    if (!this.waiting.size) this.enterPick()
  }

  enterPick() {
    clearTimeout(this.timer)
    this.phase = 'pick'
    this.state('enter_pick')
  }

  leave(seat) {
    this.members.delete(seat)
    if (!this.members.size) return clearTimeout(this.timer)
    if (seat === this.hostSeat) {
      this.hostSeat = this.members.keys().next().value
      this.seats[this.hostSeat].ready = true
    }
    if (this.phase === 'lobby') {
      this.seats[seat] = emptySeat(seat)
      this.state()
    } else {
      Object.assign(this.seats[seat], {mode: 'cpu', connected: false, cpu: true})
      this.state('seat_cpu_takeover', {seat})
      this.loaded(seat)
    }
  }

  // 발신자도 서버가 정한 순서로 수신한다. CPU 좌석만 방장이 대신 입력할 수 있다.
  relay(peer, msg) {
    const host = peer.seat === this.hostSeat
    const from = peer.seat
    if (HOST_ONLY.includes(msg.type)) {
      if (!host) return error(peer, 'HOST_ONLY')
      if (msg.type === 'return_to_lobby') return this.returnToLobby()
      if (msg.type === 'enter_board') {
        this.phase = 'board'
        return this.state('enter_board', {...msg, from})
      }
    } else {
      const seat = msg.seat === undefined ? from : msg.seat
      if (!Number.isInteger(seat) || (seat !== from && !(host && this.seats[seat]?.cpu))) {
        return error(peer, 'INVALID_SEAT')
      }
      msg.seat = seat
    }
    msg.from = from
    if (!this.broadcast(msg)) error(peer, 'BAD_MESSAGE')
  }

  receive(peer, msg) {
    const host = peer.seat === this.hostSeat
    const self = this.seats[peer.seat]
    if (msg.type === 'client_loaded') return this.loaded(peer.seat)
    if (PICK.includes(msg.type) || BOARD.includes(msg.type)) {
      const phase = PICK.includes(msg.type) ? 'pick' : 'board'
      if (this.phase !== phase) return error(peer, 'WRONG_PHASE')
      return this.relay(peer, msg)
    }
    if (this.phase !== 'lobby') return error(peer, 'ALREADY_STARTED')
    switch (msg.type) {
      case 'set_nickname': {
        const name = nickname(msg.nickname)
        if (!name) return error(peer, 'INVALID_NICKNAME')
        self.nickname = name
        break
      }
      case 'toggle_ready':
        if (host) return error(peer, 'HOST_READY')
        self.ready = !self.ready
        break
      case 'set_rules': {
        if (!host) return error(peer, 'HOST_ONLY')
        const {rules} = msg
        if (!rules || typeof rules !== 'object' || Array.isArray(rules) || Object.keys(rules).length !== 3 ||
            !ROUND_OPTIONS.includes(rules.rounds) || !BONUS_MODES.includes(rules.bonusStars) ||
            !START_COIN_OPTIONS.includes(rules.startCoins)) return error(peer, 'INVALID_RULES')
        this.rules = rules
        break
      }
      case 'set_seat_mode': {
        if (!host) return error(peer, 'HOST_ONLY')
        if (!Number.isInteger(msg.seat) || !this.seats[msg.seat]) return error(peer, 'INVALID_SEAT')
        if (this.members.has(msg.seat)) return error(peer, 'SEAT_TAKEN')
        if (!['open', 'cpu', 'off'].includes(msg.mode)) return error(peer, 'INVALID_MODE')
        this.seats[msg.seat] = emptySeat(msg.seat, msg.mode)
        break
      }
      case 'start_match':
        if (!host) return error(peer, 'HOST_ONLY')
        if (this.seats.some(s => s.connected && !s.ready)) return error(peer, 'NOT_READY')
        return this.start()
      default: return error(peer, 'UNKNOWN_TYPE')
    }
    this.state()
  }
}

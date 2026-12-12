// 생성 시 연결하지 않는다. 로컬 플레이나 자동 진행에서는 WebSocket이 필요 없다.
function endpoint() {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`
}

function failure(code) { return Object.assign(new Error(code), {code}) }

export class NetClient {
  constructor(url) {
    this.url = url
    this.socket = null
    this.room = null
    this.seat = null
    this.listeners = new Map()
    this.pending = null
  }

  get connected() { return this.socket?.readyState === 1 }
  get isHost() { return !!this.room && this.room.hostSeat === this.seat }

  // 리스너는 수신한 메시지 전체를 받는다. 반환 함수를 호출하면 구독이 해제된다.
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    const set = this.listeners.get(type)
    set.add(fn)
    return () => set.delete(fn)
  }

  emit(type, msg) {
    for (const fn of this.listeners.get(type) ?? []) fn(msg)
  }

  createRoom(nickname) { return this.enter({type: 'create_room', nickname}) }
  joinRoom(code, nickname) { return this.enter({type: 'join_room', code, nickname}) }
  setNickname(nickname) { return this.send('set_nickname', {nickname}) }
  toggleReady() { return this.send('toggle_ready') }
  setSeatMode(seat, mode) { return this.send('set_seat_mode', {seat, mode}) }
  startMatch() { return this.send('start_match') }
  clientLoaded() { return this.send('client_loaded') }

  // 입장 성공 시 좌석이 배정된 방 상태를 반환한다. 실패 시 Error.code로 구분한다.
  enter(request) {
    if (this.room) return Promise.reject(failure('ALREADY_IN_ROOM'))
    if (this.pending) return Promise.reject(failure('BUSY'))
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        const socket = this.socket = new WebSocket(this.url ?? endpoint())
        socket.onopen = () => { if (this.socket === socket) this.send(request) }
        socket.onmessage = event => { if (this.socket === socket) this.receive(event.data) }
        socket.onclose = event => { if (this.socket === socket) this.reset('DISCONNECTED', event) }
        socket.onerror = () => {
          if (this.socket === socket) this.emit('error', {type: 'error', code: 'CONNECTION_FAILED'})
        }
      } else this.send(request)
      const timer = setTimeout(() => this.close('TIMEOUT'), 10000)
      this.pending = {resolve, reject, timer}
    })
  }

  settle(code) {
    if (!this.pending) return
    const {timer, resolve, reject} = this.pending
    this.pending = null
    clearTimeout(timer)
    if (code) reject(failure(code))
    else resolve(this.room)
  }

  receive(text) {
    let msg
    try { msg = JSON.parse(text) } catch { return }
    if (msg?.type === 'room_state') {
      this.room = msg.room
      this.seat = msg.seat
      this.settle()
    } else if (msg?.type === 'error') this.settle(msg.code)
    if (typeof msg?.type === 'string') this.emit(msg.type, msg)
  }

  send(type, data = {}) {
    if (!this.connected) return false
    this.socket.send(JSON.stringify(typeof type === 'string' ? {...data, type} : type))
    return true
  }

  reset(code, event) {
    this.socket = null
    this.room = null
    this.seat = null
    this.settle(code)
    this.emit('close', event)
  }

  close(code = 'CLOSED') {
    if (!this.socket) return
    this.socket.close(1000)
    this.reset(code, {type: 'close', code: 1000})
  }
}

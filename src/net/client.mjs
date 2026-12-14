// 생성 시 연결하지 않는다. 로컬 플레이나 자동 진행에서는 WebSocket이 필요 없다.
function endpoint() {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`
}

function failure(code) { return Object.assign(new Error(code), {code}) }

export class NetClient {
  constructor(url, {socketFactory} = {}) {
    this.url = url
    this.socketFactory = socketFactory ?? null
    this.socket = null
    this.room = null
    this.seat = null
    this.listeners = new Map()
    this.pending = null
  }

  get connected() { return this.socket?.readyState === 1 }
  get inRoom() { return !!this.room }
  get isHost() { return !!this.room && this.room.hostSeat === this.seat }

  // 보드 생성 전이나 미니게임 중에도 다음 입력이 도착할 수 있다. 화면 시간이 아닌
  // 결정 번호로 보관한다. 한 결정의 미리보기는 마지막 프레임 하나만 필요하다.
  orderHits = new Set()
  orderRows = null
  boardStep = 0
  moves = new Map()
  previews = new Map()

  controls(seat) {
    return this.inRoom && (seat === this.seat || (this.isHost && this.room.seats[seat]?.cpu))
  }

  bufferBoard({type, from, seat, step, phase, action, preview}) {
    if (this.room?.phase !== 'board') return
    if (type === 'board_action' && action?.type === 'order-hit') {
      this.orderHits.add(seat)
      return
    }
    if (type === 'board_action' && action?.type === 'order-final') {
      if (from === this.room.hostSeat && Array.isArray(action.rows)) this.orderRows ??= action.rows
      return
    }
    if (!Number.isSafeInteger(step) || step < this.boardStep || step > this.boardStep + 512 || typeof phase !== 'string') return
    const key = `${step}:${seat}:${phase}`
    if (type === 'board_action' && typeof action?.type === 'string' && !this.moves.has(key)) this.moves.set(key, action)
    if (type === 'event_preview' && preview && from !== this.seat) this.previews.set(key, preview)
  }

  // 송신자도 서버 에코를 기다린다. 기존 소유자가 보낸 입력은 CPU 인계보다 먼저 처리한다.
  *boardAction(seat, phase, propose, watch, valid = () => true) {
    const step = this.boardStep, key = `${step}:${seat}:${phase}`
    let sent = false
    const preview = data => this.send('event_preview', {seat, step, phase, preview: data})
    for (;;) {
      if (this.previews.has(key)) {
        watch?.(this.previews.get(key))
        this.previews.delete(key)
      }
      if (this.moves.has(key)) {
        const action = this.moves.get(key)
        this.moves.delete(key)
        if (!valid(action)) continue
        this.boardStep++
        return action
      }
      if (!sent && this.controls(seat)) {
        const action = propose(preview)
        if (action) sent = this.send('board_action', {seat, step, phase, action})
      }
      yield 0
    }
  }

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
  setRules(rules) { return this.send('set_rules', {rules}) }
  startMatch() { return this.send('start_match') }
  returnToLobby() { return this.send('return_to_lobby') }
  clientLoaded() { return this.send('client_loaded') }

  // 입장 성공 시 좌석이 배정된 방 상태를 반환한다. 실패 시 Error.code로 구분한다.
  enter(request) {
    if (this.room) return Promise.reject(failure('ALREADY_IN_ROOM'))
    if (this.pending) return Promise.reject(failure('BUSY'))
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        const socket = this.socket = this.socketFactory ? this.socketFactory() : new WebSocket(this.url ?? endpoint())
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
    else if (msg?.type === 'return_to_lobby') this.resetBoard()
    else if (msg?.type === 'board_action' || msg?.type === 'event_preview') this.bufferBoard(msg)
    if (typeof msg?.type === 'string') this.emit(msg.type, msg)
  }

  send(type, data = {}) {
    if (!this.connected) return false
    this.socket.send(JSON.stringify(typeof type === 'string' ? {...data, type} : type))
    return true
  }

  resetBoard() {
    this.orderHits.clear()
    this.orderRows = null
    this.boardStep = 0
    this.moves.clear()
    this.previews.clear()
  }

  reset(code, event) {
    this.socket = null
    this.room = null
    this.seat = null
    this.resetBoard()
    this.settle(code)
    this.emit('close', event)
  }

  close(code = 'CLOSED') {
    if (!this.socket) return
    this.socket.close(1000)
    this.reset(code, {type: 'close', code: 1000})
  }
}

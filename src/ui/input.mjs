// 공유 키보드는 최대 네 좌석, 개인 PC는 한 좌석에 키보드와 마우스를 연결한다.
// 공유 모드에서 방향키와 Enter/Backspace는 P2 전용, C/Z/X는 P1의 추가 키다.

export const KEYMAP = [
  {KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right',
    KeyC: 'a', KeyZ: 'a', KeyF: 'a', KeyX: 'back', KeyQ: 'back', Escape: 'back'},
  {ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right', Enter: 'a', Backspace: 'back'},
  {KeyI: 'up', KeyJ: 'left', KeyK: 'down', KeyL: 'right', KeyH: 'a', KeyU: 'back'},
  {Numpad8: 'up', Numpad4: 'left', Numpad5: 'down', Numpad6: 'right', Numpad0: 'a', NumpadDecimal: 'back'},
]
const PC_KEYS = {...KEYMAP[0], ...KEYMAP[1], Space: 'a'}
export const PC_KEYCAPS = {move: ['↑', '←', '↓', '→'], a: 'C', b: 'X'}
export const PC_KEY_HELP = 'Arrows · C / X'
export const KEY_HELP = ['WASD + F', 'Arrows + Enter', 'IJKL + H', 'Num 8456 + 0']
/** Key-cap glyphs per seat for the How-to-Play card: move (up, left, down, right), A, B (= the seat's back key). */
export const KEYCAPS = [
  {move: ['W', 'A', 'S', 'D'], a: 'F', b: 'Q'},
  {move: ['↑', '←', '↓', '→'], a: '↵', b: '⌫'},
  {move: ['I', 'J', 'K', 'L'], a: 'H', b: 'U'},
  {move: ['8', '4', '5', '6'], a: '0', b: '.'},
]

export class Input {
  constructor() {
    this.held = new Set()
    this.fresh = new Set()
    this.codes = new Set()     // raw codes pressed this frame
    this.taps = []             // logical {x,y} taps this frame
    this.tapA = false          // 위치로 처리할 때 함께 소비할 클릭 입력
    this.anyKey = false
    this.listeners = []
    this.physical = new Map() // 실제 키 → 누른 시점의 좌석과 동작. Shift 등은 동작 없이 기록한다.
    this.solo = false
    this.localSeat = null
    this.pointerPos = null
    this.swipeX = 0
    this.mouseDown = this.mouseFresh = false
  }

  setHumanSeats(seats) {
    const solo = seats.length === 1 && seats[0] === 0
    if (solo === this.solo) return
    this.solo = solo
    this.reset()
  }

  // 개인 PC에서는 솔로 별칭보다 지정 좌석을 우선한다.
  setLocalSeat(seat) {
    if (seat === this.localSeat) return
    this.localSeat = seat
    this.reset()
  }

  reset() {
    this.physical.clear(); this.held.clear()
    this.pointerPos = null
    this.mouseDown = false
    this.endStep()
  }

  codeDown(code) { return this.physical.has(code) }

  actionFor(code) {
    if (this.localSeat !== null) {
      const key = PC_KEYS[code] ?? KEYMAP[this.localSeat]?.[code]
      return key ? `${this.localSeat}:${key}` : null
    }
    if (this.solo && PC_KEYS[code]) return `0:${PC_KEYS[code]}`
    const seat = KEYMAP.findIndex(map => map[code])
    return seat < 0 ? null : `${seat}:${KEYMAP[seat][code]}`
  }

  attach(target, toLogical) {
    const on = (type, fn, opts) => { target.addEventListener(type, fn, opts); this.listeners.push([target, type, fn]) }
    on('keydown', e => {
      if (e.isComposing || e.keyCode === 229 || e.target?.isContentEditable || e.target?.matches?.('input, textarea, select')) return
      this.anyKey = true
      const code = e.code
      if (code.startsWith('Arrow') || code === 'Space' || code === 'Backspace') e.preventDefault()
      if (e.repeat || this.physical.has(code)) return
      this.codes.add(code)
      const action = this.actionFor(code)
      this.physical.set(code, action)
      if (!action) return
      if (!this.held.has(action)) this.fresh.add(action)
      if (action === `${this.localSeat ?? 0}:a`) this.tapA = false
      this.held.add(action)
    })
    on('keyup', e => {
      const action = this.physical.get(e.code)
      this.physical.delete(e.code)
      if (action && ![...this.physical.values()].includes(action)) this.held.delete(action)
    })
    on('blur', () => this.reset())
    const position = e => toLogical ? toLogical(e.clientX, e.clientY) : {x: e.clientX, y: e.clientY}
    const secondary = e => e.pointerType === 'touch' && e.isPrimary === false
    on('pointermove', e => {
      if (secondary(e)) return
      const p = position(e)
      if (this.pointerPos) this.swipeX += p.x - this.pointerPos.x
      this.pointerPos = p
    })
    on('pointerdown', e => {
      if (secondary(e) || e.button > 0) return
      this.mouseDown = true
      this.pointer(position(e))
    })
    on('pointerup', e => {
      if (secondary(e) || e.button > 0) return
      this.mouseDown = false
    })
    on('pointercancel', e => {
      if (secondary(e)) return
      this.mouseDown = false; this.pointerPos = null; this.swipeX = 0
    })
  }

  /** 공유 화면에서만 기존대로 P1의 확인 입력으로 간주한다. */
  pointer(p) {
    this.anyKey = this.mouseFresh = true
    this.pointerPos = p
    this.taps.push(p)
    const action = `${this.localSeat ?? 0}:a`
    if (!this.fresh.has(action)) { this.fresh.add(action); this.tapA = true }
  }

  /** 위치로 처리한 클릭은 다시 확인으로 쓰지 않는다. 같은 스텝의 실제 키 입력은 보존한다. */
  takeTaps() {
    const taps = this.taps
    this.taps = []
    this.mouseFresh = false
    if (this.tapA) { this.fresh.delete(`${this.localSeat ?? 0}:a`); this.tapA = false }
    return taps
  }

  down(i, key) { return this.held.has(`${i}:${key}`) || (key === 'a' && i === this.localSeat && this.mouseDown) }
  pressed(i, key) { return this.fresh.has(`${i}:${key}`) }
  /** Pressed this frame; consumes the press so one key press never drives two actions. */
  take(i, key) { const k = `${i}:${key}`; if (!this.fresh.has(k)) return false; this.fresh.delete(k); return true }
  /** True if any listed seat pressed `key`. */
  anyPressed(key, seats = [0, 1, 2, 3]) { return seats.some(i => this.pressed(i, key)) }
  /** Like anyPressed but consumes the press. */
  anyTake(key, seats = [0, 1, 2, 3]) { const i = seats.find(s => this.pressed(s, key)); return i === undefined ? false : this.take(i, key) }
  code(c) { return this.codes.has(c) }
  /** Call after the first sub-step of a frame so presses count once. */
  endStep() {
    this.fresh.clear(); this.codes.clear(); this.taps = []
    this.tapA = this.anyKey = this.mouseFresh = false
    this.swipeX = 0
  }
  /** Minigame view: index -> seat remap (minigames see compact indices 0..n-1). */
  view(seatOf) {
    return {
      down: (i, k) => this.down(seatOf[i] ?? -1, k),
      pressed: (i, k) => this.pressed(seatOf[i] ?? -1, k),
      pointer: i => seatOf[i] === this.localSeat ? this.pointerPos : null,
      swipe: i => seatOf[i] === this.localSeat ? this.swipeX : 0,
    }
  }
}

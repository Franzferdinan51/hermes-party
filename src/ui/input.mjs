// Keyboard / touch input for up to 4 local seats. Keys per spec:
// P1 WASD + F, P2 arrows + Enter, P3 IJKL + H, P4 numpad 8 4 5 6 + 0. Tap = P1 `a`.
// Back keys: P1 Q / Escape, P2 Backspace, P3 U, P4 numpad '.'.

export const KEYMAP = [
  {KeyW: 'up', KeyA: 'left', KeyS: 'down', KeyD: 'right', KeyF: 'a', KeyQ: 'back', Escape: 'back'},
  {ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right', Enter: 'a', Backspace: 'back'},
  {KeyI: 'up', KeyJ: 'left', KeyK: 'down', KeyL: 'right', KeyH: 'a', KeyU: 'back'},
  {Numpad8: 'up', Numpad4: 'left', Numpad5: 'down', Numpad6: 'right', Numpad0: 'a', NumpadDecimal: 'back'},
]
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
    this.tapA = false          // '0:a' this frame came from a tap (not the P1 key)
    this.anyKey = false
    this.listeners = []
    this.physical = new Map() // 실제 키 → 누른 시점의 좌석과 동작. Shift 등은 동작 없이 기록한다.
    this.solo = false
  }

  setHumanSeats(seats) {
    const solo = seats.length === 1 && seats[0] === 0
    if (solo === this.solo) return
    this.solo = solo
    this.physical.clear(); this.held.clear(); this.endStep()
  }

  codeDown(code) { return this.physical.has(code) }

  attach(target, toLogical) {
    const on = (type, fn, opts) => { target.addEventListener(type, fn, opts); this.listeners.push([target, type, fn]) }
    on('keydown', e => {
      this.anyKey = true
      const code = e.code
      if (code.startsWith('Arrow') || code === 'Space' || code === 'Backspace') e.preventDefault()
      if (e.repeat || this.physical.has(code)) return
      this.codes.add(code)
      const seat = KEYMAP.findIndex(map => map[code])
      const action = this.solo && (code === 'Space' || code === 'Enter') ? '0:a'
        : seat < 0 ? null : `${seat}:${KEYMAP[seat][code]}`
      this.physical.set(code, action)
      if (!action) return
      if (!this.held.has(action)) this.fresh.add(action)
      if (action === '0:a') this.tapA = false
      this.held.add(action)
    })
    on('keyup', e => {
      const action = this.physical.get(e.code)
      this.physical.delete(e.code)
      if (action && ![...this.physical.values()].includes(action)) this.held.delete(action)
    })
    on('blur', () => { this.physical.clear(); this.held.clear(); this.endStep() })
    on('pointerdown', e => this.pointer(toLogical ? toLogical(e.clientX, e.clientY) : {x: 0, y: 0}))
  }

  /** A tap at logical {x,y}: recorded in `taps` and, for scenes that do not read positions, also P1 `a`. */
  pointer(p) {
    this.anyKey = true
    this.taps.push(p)
    if (!this.fresh.has('0:a')) { this.fresh.add('0:a'); this.tapA = true }
  }

  /**
   * Take this frame's taps for position-based handling. The P1 `a` the taps synthesised is consumed with
   * them, so one click is one action (a real P1 `a` key press the same frame stays).
   */
  takeTaps() {
    const taps = this.taps
    this.taps = []
    if (this.tapA) { this.fresh.delete('0:a'); this.tapA = false }
    return taps
  }

  down(i, key) { return this.held.has(`${i}:${key}`) }
  pressed(i, key) { return this.fresh.has(`${i}:${key}`) }
  /** Pressed this frame; consumes the press so one key press never drives two actions. */
  take(i, key) { const k = `${i}:${key}`; if (!this.fresh.has(k)) return false; this.fresh.delete(k); return true }
  /** True if any listed seat pressed `key`. */
  anyPressed(key, seats = [0, 1, 2, 3]) { return seats.some(i => this.pressed(i, key)) }
  /** Like anyPressed but consumes the press. */
  anyTake(key, seats = [0, 1, 2, 3]) { const i = seats.find(s => this.pressed(s, key)); return i === undefined ? false : this.take(i, key) }
  code(c) { return this.codes.has(c) }
  /** Call after the first sub-step of a frame so presses count once. */
  endStep() { this.fresh.clear(); this.codes.clear(); this.taps = []; this.tapA = false; this.anyKey = false }
  /** Minigame view: index -> seat remap (minigames see compact indices 0..n-1). */
  view(seatOf) {
    return {
      down: (i, k) => this.down(seatOf[i] ?? -1, k),
      pressed: (i, k) => this.pressed(seatOf[i] ?? -1, k),
    }
  }
}

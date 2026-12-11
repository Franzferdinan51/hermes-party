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

export class Input {
  constructor() {
    this.held = new Set()
    this.fresh = new Set()
    this.codes = new Set()     // raw codes pressed this frame
    this.taps = []             // logical {x,y} taps this frame
    this.anyKey = false
    this.listeners = []
  }

  attach(target, toLogical) {
    const on = (type, fn, opts) => { target.addEventListener(type, fn, opts); this.listeners.push([target, type, fn]) }
    on('keydown', e => {
      this.anyKey = true
      if (!e.repeat) this.codes.add(e.code)
      for (let i = 0; i < 4; i += 1) {
        const k = KEYMAP[i][e.code]
        if (!k) continue
        if (!this.held.has(`${i}:${k}`)) this.fresh.add(`${i}:${k}`)
        this.held.add(`${i}:${k}`)
      }
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Backspace') e.preventDefault()
    })
    on('keyup', e => { for (let i = 0; i < 4; i += 1) { const k = KEYMAP[i][e.code]; if (k) this.held.delete(`${i}:${k}`) } })
    on('blur', () => this.held.clear())
    on('pointerdown', e => {
      this.anyKey = true
      const p = toLogical ? toLogical(e.clientX, e.clientY) : {x: 0, y: 0}
      this.taps.push(p)
      this.fresh.add('0:a')
    })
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
  endStep() { this.fresh.clear(); this.codes.clear(); this.taps = []; this.anyKey = false }
  /** Minigame view: index -> seat remap (minigames see compact indices 0..n-1). */
  view(seatOf) {
    return {
      down: (i, k) => this.down(seatOf[i] ?? -1, k),
      pressed: (i, k) => this.pressed(seatOf[i] ?? -1, k),
    }
  }
}

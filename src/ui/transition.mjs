// Scene transitions. Nothing cuts: every change covers the screen with a wipe, swaps while covered
// (≤ 0.08 s fully covered), then uncovers. Iris = board<->minigame, diagonal stripes = menu scenes.
import {C} from './draw.mjs'
import {clamp, easeIn, easeOut} from './util.mjs'

export const WIPE_IN = 0.45
export const WIPE_OUT = 0.45
export const HOLD = 0.06

export class Transition {
  /**
   * kind 'iris' | 'stripe'. focusIn/focusOut = {x,y} screen points the iris closes on / opens from.
   * onCovered() runs once when the screen is fully covered (swap the scene there).
   */
  constructor(kind, {focusIn, focusOut, onCovered, dur = WIPE_IN, out = WIPE_OUT, hold = HOLD} = {}) {
    this.kind = kind
    this.focusIn = focusIn ?? {x: 320, y: 180}
    this.focusOut = focusOut ?? {x: 320, y: 180}
    this.onCovered = onCovered
    this.dur = dur
    this.outDur = out
    this.holdDur = hold
    this.phase = 'in'
    this.t = 0
    this.done = false
    this.coveredFor = 0
  }

  /** 0 = clear, 1 = fully covered. */
  get cover() {
    if (this.phase === 'in') return easeIn(this.t / this.dur)
    if (this.phase === 'hold') return 1
    return 1 - easeOut(this.t / this.outDur)
  }

  update(dt) {
    if (this.done) return
    // Leftover time carries into the next phase, so the covered time is exact whatever the frame size.
    this.t += dt
    if (this.phase === 'in' && this.t >= this.dur) {
      this.phase = 'hold'
      this.t -= this.dur
      this.onCovered?.()
    }
    if (this.phase === 'hold') {
      if (this.t >= this.holdDur) {
        this.coveredFor = this.holdDur
        this.phase = 'out'
        this.t -= this.holdDur
      } else this.coveredFor = this.t
    }
    if (this.phase === 'out' && this.t >= this.outDur) this.done = true
  }

  draw(g) {
    const p = clamp(this.cover, 0, 1)
    if (p <= 0) return
    if (this.kind === 'iris') this.drawIris(g, p)
    else this.drawStripe(g, p)
  }

  drawIris(g, p) {
    const f = this.phase === 'out' ? this.focusOut : this.focusIn
    const far = Math.hypot(Math.max(f.x, 640 - f.x), Math.max(f.y, 360 - f.y)) + 8
    const r = Math.max(0, far * (1 - p))
    g.save()
    g.beginPath()
    g.rect(0, 0, 640, 360)
    if (r > 0.5) g.arc(f.x, f.y, r, 0, Math.PI * 2, true)
    g.fillStyle = C.deep
    g.fill('evenodd')
    // Periwinkle rim and a navy inner band so the closed iris reads as Hermes navy, not black.
    if (r > 0.5) {
      g.beginPath(); g.arc(f.x, f.y, r + 3, 0, Math.PI * 2)
      g.strokeStyle = C.navy; g.lineWidth = 6; g.stroke()
      g.beginPath(); g.arc(f.x, f.y, r + 0.5, 0, Math.PI * 2)
      g.strokeStyle = C.peri; g.lineWidth = 2; g.stroke()
    } else {
      // Fully closed: a small Hermes star where the iris met so the frame is never plain black.
      g.fillStyle = C.navy
      g.fillRect(0, 0, 640, 360)
      g.fillStyle = C.peri
      g.fillRect(f.x - 1, f.y - 6, 2, 12)
      g.fillRect(f.x - 6, f.y - 1, 12, 2)
    }
    g.restore()
  }

  drawStripe(g, p) {
    // A slanted edge sweeps left -> right while covering, and keeps sweeping right while uncovering.
    const slant = 180
    const span = 640 + slant + 40
    let left, right
    if (this.phase === 'out') { left = -slant - 20 + span * (1 - p); right = 680 + slant }
    else { left = -slant - 20; right = -slant - 20 + span * p }
    g.save()
    g.beginPath()
    g.moveTo(left + slant, 0); g.lineTo(right + slant, 0); g.lineTo(right, 360); g.lineTo(left, 360)
    g.closePath()
    g.clip()
    g.fillStyle = C.navy
    g.fillRect(0, 0, 640, 360)
    // Diagonal bands: periwinkle / deep navy, chunky 24 px.
    const band = 24
    for (let k = -30; k < 60; k += 1) {
      const x = k * band * 2
      g.beginPath()
      g.moveTo(x + slant, 0); g.lineTo(x + slant + band, 0); g.lineTo(x + band, 360); g.lineTo(x, 360)
      g.closePath()
      g.fillStyle = k % 3 === 0 ? C.peri : C.deep
      g.fill()
    }
    g.restore()
    // Leading edges: bright periwinkle line.
    g.save()
    g.strokeStyle = C.white
    g.lineWidth = 3
    for (const e of this.phase === 'out' ? [left] : [right]) {
      g.beginPath(); g.moveTo(e + slant, 0); g.lineTo(e, 360); g.stroke()
    }
    g.restore()
  }
}

/** Short in-scene iris used between minigame stages (rules -> play): same object, quicker. */
export function quickIris(onCovered, focus) {
  return new Transition('iris', {focusIn: focus, focusOut: focus, onCovered, dur: 0.35, out: 0.35, hold: 0.05})
}

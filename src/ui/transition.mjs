// Scene transitions. Nothing cuts: every change covers the screen with a wipe, swaps while covered
// (≤ 0.08 s fully covered), then uncovers. Iris = board<->minigame, diagonal stripes = menu scenes.
import {C, gradient, drawSparkles, drawRays, halo, wings, polygon} from './draw.mjs'
import {clamp, easeIn, easeOut} from './util.mjs'

export const WIPE_IN = 0.45
export const WIPE_OUT = 0.45
export const HOLD = 0.06

export class Transition {
  /**
   * kind 'iris' | 'stripe' | 'fade' | 'flash'. focusIn/focusOut = {x,y} screen points the iris closes on / opens from.
   * onCovered() runs once when the screen is fully covered (swap the scene there).
   */
  constructor(kind, {focusIn, focusOut, onCovered, dur = kind === 'flash' ? 0.24 : WIPE_IN, out = WIPE_OUT, hold = HOLD} = {}) {
    this.kind = kind
    this.focusIn = focusIn ?? {x: 320, y: 180}
    this.focusOut = focusOut ?? {x: 320, y: 180}
    this.onCovered = onCovered
    this.dur = dur
    this.outDur = out
    this.holdDur = clamp(hold, 0, 0.08)
    this.phase = 'in'
    this.t = 0
    this.done = false
    this.coveredFor = 0
  }

  /** 0 = clear, 1 = fully covered. */
  get cover() {
    if (this.phase === 'hold') return 1
    if (this.kind === 'fade' || this.kind === 'flash') {
      const k = clamp(this.phase === 'in' ? this.t / this.dur : 1 - this.t / this.outDur, 0, 1)
      return k * k * (3 - 2 * k)
    }
    if (this.phase === 'in') return easeIn(this.t / this.dur)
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
    else if (this.kind === 'fade' || this.kind === 'flash') this.drawFade(g, p)
    else this.drawStripe(g, p)
  }

  drawFade(g, p) {
    const flash = this.kind === 'flash'
    // 입장·정지·퇴장 내내 같은 시계로 빛을 움직인다. 교체 순간에도 입자 위치가 이어진다.
    const t = this.t + (this.phase === 'in' ? 0 : this.dur) + (this.phase === 'out' ? this.holdDur : 0)
    g.save()
    g.globalAlpha *= p
    g.fillStyle = flash ? gradient(g, 0, 0, 0, 360, '#FFFDF3', '#FFE48B', '#FFD36A')
      : gradient(g, 0, 0, 0, 360, C.deep, C.navy, '#382540')
    g.fillRect(0, 0, 640, 360)
    if (flash) {
      // 투명한 광선 끝이 금빛 바탕을 회색으로 흐리지 않게 밝은 빛만 합성한다.
      g.globalCompositeOperation = 'screen'
      drawRays(g, 320, 180, 460, t, {color: '#FFFFFF', count: 26, alpha: 0.95, speed: 0.28})
      halo(g, 320, 180, 145 + 285 * p, '#FFFFFF', 1)
    } else {
      halo(g, 320, 391, 340, C.gold, 0.32, 152)
      drawSparkles(g, t, {}, {color: '#FFDF83', count: 62, speed: 28})
    }
    g.restore()
  }

  drawIris(g, p) {
    const f = this.phase === 'out' ? this.focusOut : this.focusIn
    const far = Math.hypot(Math.max(f.x, 640 - f.x), Math.max(f.y, 360 - f.y)) + 8
    const r = Math.max(0, far * (1 - p))
    if (!g.arc || !g.rect || !g.beginPath || !g.fill || !g.stroke) {
      g.save(); g.globalAlpha *= p; g.fillStyle = C.deep; g.fillRect(0, 0, 640, 360); g.restore()
      return
    }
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
    if (!g.clip || !g.moveTo || !g.lineTo || !g.closePath || !g.stroke) {
      g.globalAlpha *= p; g.fillStyle = C.deep; g.fillRect(0, 0, 640, 360); g.restore(); return
    }
    g.beginPath()
    g.moveTo(left + slant, 0); g.lineTo(right + slant, 0); g.lineTo(right, 360); g.lineTo(left, 360)
    g.closePath()
    g.clip()
    g.fillStyle = gradient(g, 0, 0, 0, 360, C.deep, C.indigo, C.navy)
    g.fillRect(0, 0, 640, 360)
    const edge = this.phase === 'out' ? left : right
    for (let k = -12; k <= 12; k++) {
      const x = edge + k * 86
      polygon(g, [[x + slant, 0], [x + slant + 30, 0], [x + 30, 360], [x, 360]], '#B2B2FF12')
    }
    drawSparkles(g, p, {}, {count: 48})
    wings(g, 320, 182, 13, 48)
    polygon(g, [[320, 163], [330, 180], [320, 197], [310, 180]], C.marble)
    polygon(g, [[320, 169], [326, 180], [320, 191], [314, 180]], C.peri)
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

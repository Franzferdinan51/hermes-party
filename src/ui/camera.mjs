// Board camera (Mario Party style): one object owns x, y (world point at the view centre) and zoom.
// Every move is a "shot" eased in-out over >= 0.5 s from where the camera is now, so it never snaps; once a
// shot has arrived the camera keeps tracking its (moving) target. A smoothed lead offset looks ahead while
// walking, and a zoom punch adds a short bump on top of the shot's zoom.
import {clamp, lerp, easeInOut} from './util.mjs'

export const VIEW_W = 640, VIEW_H = 360
export const MIN_EASE = 0.5

export class Camera {
  constructor({worldW, worldH, x, y, zoom = 1}) {
    this.worldW = worldW
    this.worldH = worldH
    this.base = zoom              // zoom of the current shot (eased)
    this.zoom = zoom              // displayed zoom (base x punch)
    this.lead = {x: 0, y: 0}      // smoothed look-ahead offset
    this.leadTarget = {x: 0, y: 0}
    this.punch = null
    this.shot = null
    this.x = x; this.y = y
    this.clampToWorld()
  }

  /** target: {x,y} or () => {x,y}. Eases from the current view over `dur` (>= 0.5 s). */
  go(target, {zoom = this.shot?.zoom ?? this.base, dur = 0.8} = {}) {
    this.shot = {target, zoom, dur: Math.max(MIN_EASE, dur), t: 0, from: {x: this.x, y: this.y, zoom: this.base}}
  }

  /** Gentle zoom bump (e.g. 0.15 -> 1.15x at the peak), smooth at both ends. */
  punchZoom(amount = 0.15, dur = 0.9) { this.punch = {amount, dur: Math.max(MIN_EASE, dur), t: 0} }

  get settled() { return !this.shot || this.shot.t >= this.shot.dur }

  update(dt) {
    const a = 1 - Math.exp(-dt * 3)
    this.lead.x += (this.leadTarget.x - this.lead.x) * a
    this.lead.y += (this.leadTarget.y - this.lead.y) * a
    const s = this.shot
    if (s) {
      s.t += dt
      const k = easeInOut(s.t / s.dur)
      const p = (typeof s.target === 'function' ? s.target() : s.target) ?? {x: this.x, y: this.y}
      this.base = lerp(s.from.zoom, s.zoom, k)
      this.x = lerp(s.from.x, p.x + this.lead.x, k)
      this.y = lerp(s.from.y, p.y + this.lead.y, k)
    }
    let bump = 0
    if (this.punch) {
      this.punch.t += dt
      const q = clamp(this.punch.t / this.punch.dur, 0, 1)
      bump = this.punch.amount * Math.sin(Math.PI * q) ** 2
      if (q >= 1) this.punch = null
    }
    this.zoom = this.base * (1 + bump)
    this.clampToWorld()
  }

  /** Keep the view inside the world (centred when the world is smaller than the view). */
  clampToWorld() {
    const hw = VIEW_W / 2 / this.zoom, hh = VIEW_H / 2 / this.zoom
    this.x = hw * 2 >= this.worldW ? this.worldW / 2 : clamp(this.x, hw, this.worldW - hw)
    this.y = hh * 2 >= this.worldH ? this.worldH / 2 : clamp(this.y, hh, this.worldH - hh)
  }

  toScreen(wx, wy) { return {x: (wx - this.x) * this.zoom + VIEW_W / 2, y: (wy - this.y) * this.zoom + VIEW_H / 2} }

  /** Apply the world transform (call inside g.save()/g.restore()). */
  apply(g) {
    const z = this.zoom
    g.translate(VIEW_W / 2, VIEW_H / 2)
    g.scale(z, z)
    g.translate(-Math.round(this.x * z) / z, -Math.round(this.y * z) / z)
  }
}

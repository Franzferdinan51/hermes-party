// Canvas drawing primitives, palette, asset loading and character sprites.

export const C = {
  bg: '#191930', deep: '#0D0D24', text: '#E6E6EF', white: '#FAFAFF', peri: '#8585F9', peri2: '#5C5CC8',
  blue: '#0000F2', navy: '#000091', gold: '#F5C542', red: '#F26D6D', green: '#6DF2A4', dim: '#5E5E8A',
  marble: '#C9C9DE', ink: '#1C1C44',
}
// Seat colours (gold is reserved for coins and stars).
export const SEAT = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8']
export const FONT = '"Mona Sans","Helvetica Neue",Arial,sans-serif'
export const MONO = 'ui-monospace,Menlo,Consolas,monospace'

export function text(g, s, x, y, {size = 10, color = C.text, align = 'left', base = 'alphabetic', weight = 'bold',
  mono = false, shadow = C.deep, alpha = 1} = {}) {
  g.save()
  g.globalAlpha *= alpha
  g.font = `${weight} ${size}px ${mono ? MONO : FONT}`
  g.textAlign = align
  g.textBaseline = base
  x = Math.round(x); y = Math.round(y)
  if (shadow) { g.fillStyle = shadow; g.fillText(s, x + 1, y + 1) }
  g.fillStyle = color
  g.fillText(s, x, y)
  g.restore()
}

export function measure(g, s, size = 10, {weight = 'bold', mono = false} = {}) {
  g.font = `${weight} ${size}px ${mono ? MONO : FONT}`
  return g.measureText(s).width
}

export function rect(g, x, y, w, h, color) {
  g.fillStyle = color
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
}

export function strokeRect(g, x, y, w, h, color, lw = 1) {
  g.strokeStyle = color
  g.lineWidth = lw
  g.strokeRect(Math.round(x) + lw / 2, Math.round(y) + lw / 2, Math.round(w) - lw, Math.round(h) - lw)
}

/** 9-slice of assets/ui/frame.png (48x48, 16 px corners). */
export function nine(g, img, x, y, w, h, corner = 16) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h)
  if (!img || !img.width) { rect(g, x, y, w, h, C.bg); strokeRect(g, x, y, w, h, C.peri, 2); return }
  const s = corner, S = img.width - 2 * s
  const cw = Math.max(0, w - 2 * s), ch = Math.max(0, h - 2 * s)
  const k = Math.min(1, w / (2 * s), h / (2 * s))
  const c = Math.floor(s * k)
  g.drawImage(img, 0, 0, s, s, x, y, c, c)
  g.drawImage(img, s + S, 0, s, s, x + w - c, y, c, c)
  g.drawImage(img, 0, s + S, s, s, x, y + h - c, c, c)
  g.drawImage(img, s + S, s + S, s, s, x + w - c, y + h - c, c, c)
  if (cw > 0) {
    g.drawImage(img, s, 0, S, s, x + c, y, w - 2 * c, c)
    g.drawImage(img, s, s + S, S, s, x + c, y + h - c, w - 2 * c, c)
  }
  if (ch > 0) {
    g.drawImage(img, 0, s, s, S, x, y + c, c, h - 2 * c)
    g.drawImage(img, s + S, s, s, S, x + w - c, y + c, c, h - 2 * c)
  }
  if (cw > 0 && ch > 0) g.drawImage(img, s, s, S, S, x + c, y + c, w - 2 * c, h - 2 * c)
}

export class Assets {
  constructor(base = '') { this.base = base; this.images = new Map(); this.json = new Map() }
  img(path) { return this.images.get(path) }
  loadImage(path) {
    return new Promise(resolve => {
      const im = new Image()
      im.onload = () => { this.images.set(path, im); resolve(im) }
      im.onerror = () => { resolve(null) }
      im.src = this.base + path
    })
  }
  async loadAll(paths, onProgress) {
    let done = 0
    await Promise.all(paths.map(p => this.loadImage(p).then(() => { done += 1; onProgress?.(done / paths.length) })))
  }
  async loadJson(path) {
    try {
      const res = await fetch(this.base + path)
      if (!res.ok) return null
      const data = await res.json()
      this.json.set(path, data)
      return data
    } catch { return null }
  }
}

/** Opaque bbox of an image's alpha channel. */
function alphaBox(img) {
  try {
    const cv = document.createElement('canvas')
    cv.width = img.width; cv.height = img.height
    const cg = cv.getContext('2d', {willReadFrequently: true})
    cg.drawImage(img, 0, 0)
    const d = cg.getImageData(0, 0, img.width, img.height).data
    let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0
    for (let y = 0; y < img.height; y += 1) {
      for (let x = 0; x < img.width; x += 1) {
        if (d[(y * img.width + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
        }
      }
    }
    if (x1 < x0) return {x0: 0, y0: 0, x1: img.width - 1, y1: img.height - 1}
    return {x0, y0, x1, y1}
  } catch {
    return {x0: 0, y0: 0, x1: img.width - 1, y1: img.height - 1}
  }
}

export const spritePaths = login => [0, 1, 2, 3].map(k => `assets/sprites/${login}/frame_00${k}.png`)

export class Sprites {
  constructor(assets) { this.assets = assets; this.meta = new Map() }
  frames(login) { return spritePaths(login).map(p => this.assets.img(p)).filter(Boolean) }
  box(login) {
    if (!this.meta.has(login)) {
      const img = this.assets.img(spritePaths(login)[0])
      this.meta.set(login, img ? alphaBox(img) : {x0: 0, y0: 0, x1: 99, y1: 99})
    }
    return this.meta.get(login)
  }
  /** Solid-colour silhouette of `img` (cached per image + colour); null where no canvas exists (headless tests). */
  silhouette(img, color) {
    this.sil ??= new Map()
    const key = `${img.src || ''}|${img.width}x${img.height}|${color}`
    if (this.sil.has(key)) return this.sil.get(key)
    let c = null
    try {
      c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(img.width, img.height)
        : globalThis.document?.createElement ? Object.assign(document.createElement('canvas'), {width: img.width, height: img.height}) : null
      if (c) {
        const x = c.getContext('2d')
        x.drawImage(img, 0, 0)
        x.globalCompositeOperation = 'source-in'
        x.fillStyle = color
        x.fillRect(0, 0, img.width, img.height)
      }
    } catch { c = null }
    this.sil.set(key, c)
    return c
  }
  /**
   * Draw frame `f` (0 idle, 1-2 walk, 3 jump) with the feet at (x, y).
   * `outline: '#hex'` draws a solid ring of `outlineW` drawn px around the figure (dark rim inside, colour outside)
   * so overlapping characters stay separable on a busy background.
   */
  draw(g, login, f, x, y, scale = 0.5, {flip = false, alpha = 1, outline = null, outlineW = 2} = {}) {
    const img = this.assets.img(spritePaths(login)[f]) || this.assets.img(spritePaths(login)[0])
    if (!img) return
    const b = this.box(login)
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale)
    const dx = Math.round(x - w / 2), dy = Math.round(y - (b.y1 + 1) * scale)
    g.save()
    g.globalAlpha *= alpha
    g.imageSmoothingEnabled = false
    if (flip) { g.translate(dx + w, dy); g.scale(-1, 1) } else g.translate(dx, dy)
    if (outline) {
      const ring = (color, r) => {
        const s = this.silhouette(img, color)
        if (!s) return
        for (const [ox, oy] of [[-r, 0], [r, 0], [0, -r], [0, r], [-r, -r], [r, -r], [-r, r], [r, r]]) g.drawImage(s, ox, oy, w, h)
      }
      ring(outline, outlineW + 1)          // seat colour, outer
      ring('#0D0D24', 1)                    // 1 px navy rim right at the figure
    }
    g.drawImage(img, 0, 0, w, h)
    g.restore()
  }
  /** Height in px of the drawn figure (feet to top of hair) at `scale`. */
  height(login, scale = 0.5) { const b = this.box(login); return (b.y1 - b.y0 + 1) * scale }
  /** Square head crop of the idle frame into a size x size box at (x, y). */
  head(g, login, x, y, size) {
    const img = this.assets.img(spritePaths(login)[0])
    if (!img) return
    const b = this.box(login)
    const bw = b.x1 - b.x0 + 1
    const side = Math.max(16, Math.min(bw, Math.round((b.y1 - b.y0 + 1) * 0.52)))
    const cx = (b.x0 + b.x1) / 2
    const sx = Math.max(0, Math.round(cx - side / 2))
    g.drawImage(img, sx, b.y0, side, side, Math.round(x), Math.round(y), size, size)
  }
}

/** Draw coin icon (gold) at x,y with scale. */
export function coinIcon(g, assets, x, y, s = 1) {
  const im = assets.img('assets/ui/coin.png')
  if (im) g.drawImage(im, Math.round(x), Math.round(y), 12 * s, 12 * s)
}
export function starIcon(g, assets, x, y, s = 1) {
  const im = assets.img('assets/ui/star.png')
  if (im) g.drawImage(im, Math.round(x), Math.round(y), 16 * s, 16 * s)
}
/** Dice face 1..10 from assets/ui/dice.png (32x32 each). */
export function diceFace(g, assets, value, x, y, size = 32) {
  const im = assets.img('assets/ui/dice.png')
  const v = Math.max(1, Math.min(10, value | 0))
  if (im) g.drawImage(im, (v - 1) * 32, 0, 32, 32, Math.round(x), Math.round(y), size, size)
}

/** Ordinal label. */
export const ordinal = n => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

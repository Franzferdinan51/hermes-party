// Canvas drawing primitives, palette, asset loading and character sprites.

export const C = {
  bg: '#191930', deep: '#0D0D24', text: '#E6E6EF', white: '#FAFAFF', peri: '#8585F9', peri2: '#5C5CC8',
  blue: '#0000F2', navy: '#171740', gold: '#F5C842', red: '#F26D6D', green: '#6DF2A4', dim: '#5E5E8A',
  marble: '#F2EEE4', stone: '#E0DACC', ink: '#1C1C44', indigo: '#242466', lilac: '#B2B2FF',
}
// Seat colours (gold is reserved for coins and stars).
export const SEAT = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8']
export const FONT = '"Mona Sans","Helvetica Neue",Arial,sans-serif'
export const MONO = 'ui-monospace,Menlo,Consolas,monospace'

export function text(g, s, x, y, {size = 10, color = C.text, align = 'left', base = 'alphabetic', weight = 'bold',
  mono = false, shadow = C.deep, alpha = 1, maxWidth, outline} = {}) {
  g.save()
  g.globalAlpha *= alpha
  g.font = `${weight} ${size}px ${mono ? MONO : FONT}`
  g.textAlign = align
  g.textBaseline = base
  x = Math.round(x); y = Math.round(y)
  if (outline && g.strokeText) {
    g.strokeStyle = outline; g.lineJoin = 'round'; g.lineWidth = 3
    g.strokeText(s, x, y, maxWidth)
  }
  if (shadow) { g.fillStyle = shadow; g.fillText(s, x + 1, y + 1, maxWidth) }
  g.fillStyle = color
  g.fillText(s, x, y, maxWidth)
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

// Olympus surfaces use top-left coordinates. All clocks are seconds, owned by update(), never draw().
export function roundRectPath(g, x, y, w, h, r = 8) {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  g.beginPath?.()
  if (g.roundRect) { g.roundRect(x, y, w, h, r); return }
  const corner = (a, b, c, d) => {
    if (g.arcTo) g.arcTo(a, b, c, d, r)
    else g.lineTo?.(c, d)
  }
  g.moveTo?.(x + r, y)
  g.lineTo?.(x + w - r, y); corner(x + w, y, x + w, y + r)
  g.lineTo?.(x + w, y + h - r); corner(x + w, y + h, x + w - r, y + h)
  g.lineTo?.(x + r, y + h); corner(x, y + h, x, y + h - r)
  g.lineTo?.(x, y + r); corner(x, y, x + r, y)
  g.closePath?.()
}

export function polygon(g, points, color) {
  g.beginPath?.()
  g.moveTo?.(...points[0])
  for (let i = 1; i < points.length; i++) g.lineTo?.(...points[i])
  g.closePath?.()
  g.fillStyle = color
  g.fill?.()
}

export function gradient(g, x1, y1, x2, y2, ...colors) {
  const paint = g.createLinearGradient?.(x1, y1, x2, y2)
  if (!paint?.addColorStop) return colors[0]
  colors.forEach((color, i) => paint.addColorStop(i / (colors.length - 1), color))
  return paint
}

/** Feathered light pool. Use a smaller ry for floor lights and contact shadows. */
export function halo(g, x, y, r, color = C.peri, alpha = 0.5, ry = r) {
  if (!g.createRadialGradient || r <= 0 || ry <= 0) return
  const paint = g.createRadialGradient(0, 0, 0, 0, 0, r)
  if (!paint?.addColorStop) return
  paint.addColorStop(0, color); paint.addColorStop(1, 'transparent')
  g.save()
  g.globalAlpha *= alpha
  g.translate?.(x, y); g.scale?.(1, ry / r)
  g.fillStyle = paint
  g.fillRect(-r, -r, r * 2, r * 2)
  g.restore()
}

/** Moving gloss; caller clips the highlight to its own silhouette. */
export function sweep(g, x, y, w, h, t, period = 3.6) {
  const k = (t % period) / period
  if (k > 0.35 || !g.createLinearGradient) return
  const u = x - h * 2 + (w + h * 4) * k / 0.35
  g.fillStyle = gradient(g, u - h, y, u + h, y + h, 'transparent', '#FFFFFF4D', 'transparent')
  g.fillRect(x, y, w, h)
}

/** 대리석 광택과 모서리 보석. 그림자는 아래로 옮긴 실루엣 한 번으로 그린다. */
export function card(g, x, y, w, h, opts = {}) {
  const {r = 6, reward = false, color = C.peri, border = color,
    top = C.indigo, bottom = C.deep, glow = reward ? 0.5 : 0, shadow = true, rivets = false, lineWidth = 1.5} = opts
  g.save()
  if (glow) {
    g.globalAlpha *= Math.min(0.45, 0.22 + 0.25 * glow)
    roundRectPath(g, x - 2, y - 2, w + 4, h + 4, r + 2)
    g.strokeStyle = reward ? C.gold : border
    g.lineWidth = 3
    g.stroke?.()
    g.restore(); g.save()
  } else if (shadow) {
    roundRectPath(g, x + 1, y + 3, w, h, r)
    g.fillStyle = '#07071BA8'
    g.fill?.()
  }
  roundRectPath(g, x, y, w, h, r)
  g.fillStyle = opts.fill ?? gradient(g, x, y, x, y + h, top, bottom)
  g.fill?.()
  g.strokeStyle = border; g.lineWidth = lineWidth
  g.stroke?.()
  if (w > 6 && h > 6 && g.createLinearGradient) {
    roundRectPath(g, x + 2, y + 2, w - 4, h - 4, r - 2)
    g.strokeStyle = gradient(g, x, y, x, y + h, '#FFFFFF24', 'transparent', '#09092233')
    g.lineWidth = 1; g.stroke?.()
  }
  if (rivets) for (const a of [x + 10, x + w - 10]) for (const b of [y + 10, y + h - 10]) {
    polygon(g, [[a - 2, b], [a, b - 3], [a + 2, b], [a, b + 3]], border)
  }
  g.restore()
}

export function pill(g, x, y, w, h, opts = {}) {
  const {pulse = false, t = 0, gloss = false, r = Math.min(5, Math.max(2, Math.floor(h / 4)))} = opts
  // olympus.countdown이 넘기는 굵은 투톤 배지. 원래 박자·위치를 그대로 두고
  // 높이 안쪽에서만 리본을 펼친다. GO 때 배지가 넓어지면 날개도 따라 열린다.
  if (opts.lineWidth === 2 && opts.top === C.peri2 && opts.bottom === C.navy && h >= 24 && w <= h * 1.6) {
    const cx = x + w / 2, cy = y + h / 2, rim = opts.border
    const half = Math.min(w / 2 + 16, cx - 1, 639 - cx)
    for (const s of [-1, 1]) {
      const edge = cx + s * half
      polygon(g, [[cx, cy - 10], [edge, cy - 8], [edge - 5 * s, cy + 1], [edge, cy + 10], [cx, cy + 8]], C.deep)
      polygon(g, [[cx, cy], [edge - 6 * s, cy + 1], [edge - 2 * s, cy + 8], [cx, cy + 6]], rim)
    }
    wings(g, cx, cy - 2, w / 2 - 5, half - w / 2 + 5, rim)
  }
  const glow = pulse ? 0.5 + 0.35 * Math.sin(t * 4) : 0
  card(g, x, y, w, h, {glow, shadow: false, lineWidth: 1, ...opts, r})
  if (!gloss || h < 10) return
  g.save()
  roundRectPath(g, x + 3, y + 2, w - 6, h * 0.36, h / 4)
  g.fillStyle = gradient(g, x, y, x, y + h * 0.4, '#FFFFFF30', 'transparent')
  g.fill?.(); g.restore()
}

/** 아이콘은 좌상단 기준 16칸 격자. 슬롯과 큰 상점 그림이 같은 실루엣을 쓴다. */
export function itemIcon(g, item, x, y, size = 16) {
  if (!item || size <= 0) return
  g.save()
  g.translate?.(Math.round(x), Math.round(y)); g.scale?.(size / 16, size / 16)
  const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h) }
  const die = (x, y, c, pips) => {
    box(x - 1, y - 1, 9, 9, C.deep); box(x, y, 7, 7, c); box(x, y, 7, 1, C.white)
    box(x + 1, y + 1, 2, 2, C.navy); box(x + 4, y + 4, 2, 2, C.navy)
    if (pips === 4) { box(x + 4, y + 1, 2, 2, C.navy); box(x + 1, y + 4, 2, 2, C.navy) }
  }
  switch (item) {
    case 'double-dice':
      die(1, 2, '#71DFFF', 4); die(8, 7, C.white, 2); break
    case 'triple-dice':
      die(5, 1, '#FF9498', 4); die(1, 8, '#FF9498', 2); die(8, 8, C.white, 4); break
    case 'steal-item':
      // 펼친 장갑의 엄지와 네 손가락, 보라색 소맷단.
      polygon(g, [[5,12],[1,7],[1,5],[3,5],[5,7],[4,2],[6,2],[7,6],[7,0],[9,0],[9,6],
        [10,1],[12,1],[11,7],[13,3],[15,4],[13,10],[11,12]], C.white)
      box(4, 12, 8, 3, C.peri); box(5, 12, 6, 1, C.lilac); box(9, 13, 2, 2, C.white); break
    case 'trap-hex':
      polygon(g, [[4,1],[12,1],[16,8],[12,15],[4,15],[0,8]], '#FF7088')
      polygon(g, [[5,2],[11,2],[14,8],[11,14],[5,14],[2,8]], '#682052')
      polygon(g, [[8,2],[12,2],[9,7],[12,7],[5,15],[7,9],[4,9]], '#FFF479'); break
    case 'cursed-dice':
      box(2, 2, 12, 12, '#2B0D44'); box(3, 3, 10, 10, '#A24CFF'); box(3, 3, 10, 2, '#DFACFF')
      box(5, 5, 2, 2, '#1A072B'); box(9, 5, 2, 2, '#1A072B'); box(7, 9, 2, 2, '#1A072B')
      box(1, 7, 2, 2, '#FF5C8A'); box(13, 7, 2, 2, '#FF5C8A'); break
    case 'warp-swap':
      polygon(g, [[1,6],[7,1],[7,4],[13,4],[13,7],[7,7],[7,10]], '#5CF2E2')
      polygon(g, [[15,10],[9,15],[9,12],[3,12],[3,9],[9,9],[9,6]], C.gold); break
    case 'golden-pipe':
      box(3, 6, 10, 9, '#D9801A'); box(4, 7, 7, 8, C.gold); box(5, 8, 2, 7, '#FFF6AC')
      box(1, 1, 14, 6, C.gold); box(1, 6, 14, 1, '#A7551A'); box(2, 1, 12, 1, '#FFF9CF')
      box(3, 2, 10, 2, '#63371E'); box(3, 4, 2, 2, C.white); break
  }
  g.restore()
}

export function meterBar(g, x, y, w, h, frac, {color = C.green, track = C.deep, t = 0} = {}) {
  if (w <= 2 || h <= 2) return
  const fill = Math.round((w - 2) * Math.max(0, Math.min(1, Number(frac) || 0)))
  g.save()
  roundRectPath(g, x, y, w, h, h / 2)
  g.fillStyle = track; g.fill?.(); g.strokeStyle = '#FFFFFF66'; g.lineWidth = 1; g.stroke?.()
  if (fill) {
    roundRectPath(g, x + 1, y + 1, fill, h - 2, h / 2)
    g.fillStyle = gradient(g, x, y, x, y + h, C.white, color, color, C.indigo)
    g.fill?.()
    if (g.clip) {
      g.clip(); rect(g, x + 2, y + 1, fill - 1, Math.max(1, h / 4), '#FFFFFF55')
      sweep(g, x, y, fill + 1, h, t, 2.4)
    }
  }
  g.restore()
}

export function keyCap(g, label, x, y, color = C.lilac,
  {w = 18, h = 18, size = 11, t = 0, pulse = false, pressed = false} = {}) {
  const depth = pressed ? 2 : pulse ? Math.round(2 * Math.max(0, Math.sin(5 * t)) ** 4) : 0
  const face = h - 4, top = y + depth
  g.save()
  roundRectPath(g, x - 1, y + 1, w + 2, h - 1, 4)
  g.fillStyle = C.deep; g.fill?.()
  roundRectPath(g, x, y + 3, w, face, 4)
  g.fillStyle = C.dim; g.fill?.()
  roundRectPath(g, x, top, w, face, 4)
  g.fillStyle = gradient(g, x, top, x, top + face, C.white, color); g.fill?.()
  g.strokeStyle = depth ? color : C.white; g.lineWidth = 1; g.stroke?.()
  rect(g, x + 3, top + 1, w - 6, 1, '#FFFFFFBB')
  text(g, label, x + w / 2, top + face / 2 + 1, {size, weight: 900, color: C.deep,
    align: 'center', base: 'middle', shadow: null, maxWidth: w - 3})
  g.restore()
}

/** 같은 등수는 같은 훈장을 단다. 중심점 기준이며 보드와 시상대에서 함께 쓴다. */
export function rankMedal(g, rank, x, y, w = 28) {
  const metal = ['#FFD258', '#B8E5FF', '#FFAB77', '#C1B4FA'][rank - 1] ?? C.lilac
  const h = Math.round(w * 0.64)
  card(g, x - w / 2, y - h / 2, w, h, {r: 3, top: C.white, bottom: metal,
    border: metal, lineWidth: 1, shadow: false})
  text(g, ordinal(rank), x, y + 1, {size: Math.round(w * 0.4), color: C.deep, weight: 900,
    align: 'center', base: 'middle', shadow: null, maxWidth: w - 4})
}

/** '#RRGGBB' 두 색을 k(0..1) 비율로 섞는다. 형식이 다르면 a를 그대로 돌려준다. */
function mixHex(a, b, k) {
  const rgb = s => /^#[0-9a-f]{6}$/i.test(s) ? [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)) : null
  const p = rgb(a), q = rgb(b)
  if (!p || !q) return a
  return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * k).toString(16).padStart(2, '0')).join('')
}

/** 모든 포커스 대상이 같은 표시를 쓴다: 바깥 오프셋 흰 링 + 남색 분리선, 알파만 은은히 맥동. */
export function focusRing(g, x, y, w, h, {t = 0, r = 4, gap = 3, color = C.white} = {}) {
  const rr = Math.min(6, r + 2)
  g.save()
  roundRectPath(g, x - gap, y - gap, w + gap * 2, h + gap * 2, rr)
  g.strokeStyle = C.deep; g.lineWidth = 4; g.stroke?.()
  roundRectPath(g, x - gap, y - gap, w + gap * 2, h + gap * 2, rr)
  g.globalAlpha *= 0.72 + 0.28 * Math.sin(t * 5)
  g.strokeStyle = color; g.lineWidth = 2; g.stroke?.()
  g.restore()
}

/**
 * primary: 채운 주 CTA(포커스 때 더 밝은 채움 + 흰 테두리). 그 외: 낮은 톤의 보조 버튼.
 * 포커스(active/hover)는 비활성 버튼까지 포함해 focusRing으로 통일한다.
 */
export function button(g, x, y, w, h, label, opts = {}) {
  const {t = 0, color = C.lilac, active = false, hover = false, disabled = false,
    pressed = false, key, size = 12, pulse = false, r = 5, primary = false} = opts
  const focused = active || hover, lit = focused && !disabled
  const face = h - 3, y0 = y
  let fill, rim, ink, base
  if (disabled) {
    fill = '#262A4C'; rim = focused ? C.lilac : '#3A3E66'; ink = '#A3A8CC'; base = C.deep
  } else if (primary) {
    fill = lit ? mixHex(color, C.white, 0.3) : color
    rim = lit ? C.white : mixHex(color, C.deep, 0.35); ink = C.deep; base = mixHex(color, C.deep, 0.5)
  } else {
    fill = lit ? mixHex(color, C.navy, 0.68) : '#181B42'
    rim = lit ? color : '#454A86'; ink = lit ? C.white : '#C9CCF0'; base = C.deep
  }
  g.save()
  roundRectPath(g, x, y + 3, w, face, r)
  g.fillStyle = base
  g.fill?.()
  if (pressed && !disabled) y += 2
  card(g, x, y, w, face, {r, shadow: false, border: rim, lineWidth: 2, fill,
    glow: pulse && !disabled ? 0.5 + 0.35 * Math.sin(t * 4) : 0})
  const cap = Math.min(20, face - 4), reserve = key ? cap + 6 : 0
  if (key) keyCap(g, key, x + 6, y + (face - cap) / 2, color, {w: cap, h: cap})
  text(g, label, x + (w + reserve) / 2, y + face / 2 + 0.5, {size, weight: 900, base: 'middle',
    align: 'center', color: ink, shadow: null, maxWidth: w - reserve - 14})
  g.restore()
  if (focused) focusRing(g, x, y0, w, h, {t, r})
}

/** Paired, tapered Hermes feathers, pointing away from the title or crest. */
export function wings(g, x, y, gap, size, color = C.lilac) {
  g.save()
  for (const side of [-1, 1]) {
    const point = (dx, dy) => [x + side * (gap + dx * size), y + dy * size]
    for (let i = 0; i < 3; i++) {
      const w = 1 - i * 0.22, d = i * 0.14
      const feather = [point(0, d - 0.13), point(w * 0.64, d - 0.18), point(w, d - 0.3),
        point(w * 0.84, d - 0.095), point(w * 0.58, d - 0.05), point(0.04, d - 0.025)]
      polygon(g, feather.map(([a, b]) => [a, b + 1.5]), C.deep)
      polygon(g, feather, i === 0 ? C.marble : color)
    }
  }
  g.restore()
}

export function drawRays(g, x, y, r, t, {color = C.marble, count = 18, alpha = 0.13,
  speed = 0.08, angle = 0, spread = 2 * Math.PI} = {}) {
  g.save()
  const beam = g.createRadialGradient?.(x, y, 0, x, y, r)
  beam?.addColorStop?.(0, color); beam?.addColorStop?.(1, 'transparent')
  const base = (g.globalAlpha ?? 1) * alpha, step = spread / count
  const point = a => [x + r * Math.cos(a), y + r * Math.sin(a)]
  for (let i = 0; i < count; i++) {
    const a = angle + speed * t + step * i
    const b = a + step * (0.28 + 0.16 * Math.sin(i * 53 + t * 0.6))
    g.globalAlpha = base * (0.72 + 0.28 * Math.cos(i * 7 + t))
    polygon(g, [[x, y], point(a), point(b)], beam?.addColorStop ? beam : color)
  }
  g.restore()
}

/** Index-only phases: drawing the same clock twice produces the same sky, independent of game RNG. */
export function drawSparkles(g, t, {x = 0, y = 0, w = 640, h = 360} = {},
  {color = C.white, count = 36, alpha = 0.85, speed = 8, size = 1} = {}) {
  const fract = n => n - Math.floor(n)
  g.save()
  g.fillStyle = color
  const base = (g.globalAlpha ?? 1) * alpha
  for (let i = 0; i < count; i++) {
    const phase = 19.73 * i
    const u = fract(0.618034 * i + 0.04 * Math.sin(phase + t * 0.6))
    const v = fract(0.3713 * i - t * speed * (0.8 + fract(0.317 * i)) / h)
    const glint = (0.5 + 0.5 * Math.sin(phase + 2.3 * t)) ** 2
    const a = Math.round(x + u * w), b = Math.round(y + v * h)
    g.globalAlpha = base * glint * Math.min(1, 12 * v, 12 * (1 - v))
    const d = i % 4 === 0 ? Math.round(3 * glint * size) : 0
    g.fillRect(a, b - d, size, size + 2 * d)
    if (d) g.fillRect(a - d, b, size + 2 * d, size)
  }
  g.restore()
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
    if (this.images.has(path)) return Promise.resolve(this.images.get(path))
    return new Promise(resolve => {
      const im = new Image()
      im.onload = () => { this.images.set(path, im); resolve(im) }
      im.onerror = () => { resolve(null) }
      im.src = this.base + path
    })
  }
  async loadAtlas(manifestPath) {
    const atlas = await this.loadJson(manifestPath)
    if (!atlas?.sheets?.length || !atlas?.frames) return false
    const loaded = await Promise.all(atlas.sheets.map(s => this.loadImage(s)))
    if (loaded.some(im => !im) || !globalThis.document?.createElement) return false
    for (const [path, [si, x, y, w, h]] of Object.entries(atlas.frames)) {
      const sheet = loaded[si]
      if (!sheet) continue
      const cv = document.createElement('canvas')
      cv.width = w; cv.height = h
      cv.src = path
      const ctx = cv.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(sheet, x, y, w, h, 0, 0, w, h)
      this.images.set(path, cv)
    }
    return true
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

export const POSE = Object.freeze({
  IDLE: 0, WALK_L: 1, WALK_R: 2, JUMP: 3, ACTION: 4, HURT: 5, CHEER: 6, SULK: 7,
  BACK_IDLE: 8, BACK_L: 9, BACK_R: 10, FALL: 11,
})
export const MC_POSE = Object.freeze({TALK: 0, ANNOUNCE: 1, CLAP: 2, GASP: 3})

// 매 프레임 경로 12개를 다시 만들지 않는다.
const pathsByLogin = new Map()
export function spritePaths(login) {
  if (!pathsByLogin.has(login)) pathsByLogin.set(login, Object.freeze(Object.values(POSE).map(
    k => `assets/sprites/${login}/frame_${String(k).padStart(3, '0')}.png`)))
  return pathsByLogin.get(login)
}
const hostPaths = Object.freeze(Object.values(MC_POSE).map(k => `assets/sprites/nous-girl/mc_00${k}.png`))
export const mcPaths = () => hostPaths

const hostFallback = pose => pose === MC_POSE.TALK ? POSE.IDLE : POSE.JUMP
// 구형 셸의 최소 렌더러에는 draw만 있다.
export function drawHost(sprites, g, pose, x, y, scale, opts) {
  if (sprites.drawMC) sprites.drawMC(g, pose, x, y, scale, opts)
  else sprites.draw(g, 'nous-girl', hostFallback(pose), x, y, scale, opts)
}

const emptyBox = {x0: 0, y0: 0, x1: 99, y1: 99}
export class Sprites {
  constructor(assets) { this.assets = assets; this.meta = new Map() }
  frame(login, pose) {
    const paths = spritePaths(login)
    return this.assets.img(paths[pose]) || (pose === POSE.CHEER && this.assets.img(paths[POSE.JUMP])) || this.assets.img(paths[POSE.IDLE])
  }
  frames(login) {
    const frames = spritePaths(login).map((_, i) => this.frame(login, i))
    return frames.some(Boolean) ? frames : []
  }
  // 팩마다 캔버스 여백이 다르므로 실제로 표시되는 이미지의 발끝을 기준으로 삼는다.
  bounds(img) {
    if (!img) return emptyBox
    if (!this.meta.has(img)) this.meta.set(img, alphaBox(img))
    return this.meta.get(img)
  }
  box(login, frame = POSE.IDLE) { return this.bounds(this.frame(login, frame)) }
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
  /** Pre-baked outlined sprite on an offscreen canvas (1 drawImage per frame instead of 17). */
  outlined(img, color, outlineW) {
    this.outCache ??= new Map()
    const pad = outlineW + 2
    const key = `${img.src || ''}|${img.width}x${img.height}|${color}|${outlineW}`
    if (this.outCache.has(key)) return this.outCache.get(key)
    let entry = null
    try {
      const cw = img.width + pad * 2, ch = img.height + pad * 2
      const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(cw, ch)
        : globalThis.document?.createElement ? Object.assign(document.createElement('canvas'), {width: cw, height: ch}) : null
      if (c) {
        const ctx = c.getContext('2d')
        ctx.imageSmoothingEnabled = false
        const ring = (col, r) => {
          const s = this.silhouette(img, col)
          if (!s) return
          for (const [ox, oy] of [[-r, 0], [r, 0], [0, -r], [0, r], [-r, -r], [r, -r], [-r, r], [r, r]]) {
            ctx.drawImage(s, pad + ox, pad + oy)
          }
        }
        ring(color, outlineW + 1)
        ring('#0D0D24', 1)
        ctx.drawImage(img, pad, pad)
        entry = {canvas: c, pad}
      }
    } catch { entry = null }
    this.outCache.set(key, entry)
    return entry
  }
  drawMC(g, pose, x, y, scale, opts) {
    const img = this.assets.img(hostPaths[pose])
    if (!img) return this.draw(g, 'nous-girl', hostFallback(pose), x, y, scale, opts)
    this.paint(g, img, x, y, scale, opts)
  }
  draw(g, login, f, x, y, scale, opts) {
    this.paint(g, this.frame(login, f), x, y, scale, opts)
  }
  /** 플레이어와 진행자는 발 위치와 외곽선 캐시를 공유한다. */
  paint(g, img, x, y, scale = 0.5, {flip = false, alpha = 1, outline = null, outlineW = 2} = {}) {
    if (!img) return
    const b = this.bounds(img)
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale)
    const dx = Math.round(x - w / 2), dy = Math.round(y - (b.y1 + 1) * scale)
    g.save()
    g.globalAlpha *= alpha
    g.imageSmoothingEnabled = false
    if (flip) { g.translate(dx + w, dy); g.scale(-1, 1) } else g.translate(dx, dy)
    if (outline) {
      const baked = this.outlined(img, outline, Math.max(1, Math.round(outlineW / Math.max(0.25, scale))))
      if (baked) {
        const p = Math.round(baked.pad * scale)
        g.drawImage(baked.canvas, -p, -p, w + p * 2, h + p * 2)
        g.restore()
        return
      }
    }
    g.drawImage(img, 0, 0, w, h)
    g.restore()
  }
  /** Height in px of the drawn figure (feet to top of hair) at `scale`. */
  height(login, scale = 0.5, frame = 0) {
    const b = this.box(login, frame)
    return (b.y1 - b.y0 + 1) * scale
  }
  /** 현재 자세의 머리만 자른다. */
  head(g, login, x, y, size, frame = 0) {
    const img = this.frame(login, frame)
    if (!img) return
    const b = this.bounds(img)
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

/**
 * Mario Party DS-style 3D tumbling Dice Block rendered in crisp perspective (front + side + top faces,
 * royal-navy enamel, marble bevel rim, bold outlined numeral 1-10). Fast vector draw, stub-safe.
 */
export function drawDiceCube(g, cx, cy, size, value, {angle = 0, spin = false, hit = false, accent = C.peri, scaleX = 1, scaleY = 1} = {}) {
  const s = size / 2, v = Math.max(1, Math.min(10, value | 0))
  const phase = spin ? ((angle % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) : 0.28
  const c = Math.cos(phase), d = Math.sin(phase)
  const half = s * 0.82, h = s * 0.83, tilt = s * (spin ? 0.24 + Math.sin(angle) * 0.04 : 0.22)
  // Project a rotating square; the shared near corner travels from right to left.
  const top = [[-c-d, c-d], [d-c, -c-d], [c+d, d-c], [c-d, c+d]].map(([x, z]) => [x * half, z * tilt - h])
  const bottom = top.map(([x, y]) => [x, y + h * 2])
  g.save()
  g.translate(Math.round(cx), Math.round(cy)); g.scale(scaleX, scaleY)
  g.lineJoin = 'round'
  const edge = (pts, fill, stroke, width) => {
    polygon(g, pts, fill)
    g.lineWidth = width; g.strokeStyle = stroke; g.stroke?.()
  }
  const outline = [top[0], top[1], top[2], bottom[2], bottom[3], bottom[0]]
  edge(outline, C.deep, C.deep, 6)
  edge(outline, accent, hit ? C.white : accent, 3.5)
  edge(top, gradient(g, 0, -s * 1.2, 0, -s * 0.6, C.white, hit ? C.white : accent), C.white, 1.4)
  polygon(g, top.map(([x, y]) => [x * 0.48, (y + h) * 0.48 - h]), '#FFFFFFBB')
  const frontDominant = !spin || c >= d
  const face = (a, b, num, width, lit, showNum) => {
    const pts = [top[a], top[b], bottom[b], bottom[a]]
    const mx = (top[a][0] + top[b][0]) / 2, my = (top[a][1] + bottom[b][1]) / 2
    edge(pts, lit ? '#767FF8' : '#31387A', C.marble, 1.6)
    if (width < 0.12) return
    const paint = gradient(g, 0, -h, 0, h, hit ? '#6875FF' : lit ? '#424CCD' : '#222974', C.navy)
    polygon(g, pts.map(([x, y]) => [mx + (x - mx) * 0.88, my + (y - my) * 0.86]), paint)
    if (!showNum || width < 0.35) return
    g.save(); g.translate(mx, my + 1)
    const slope = (top[b][1] - top[a][1]) / (2 * half)
    if (g.transform) g.transform(width, slope, 0, 1, 0, 0)
    else g.scale(width, 1)
    text(g, String(num), 0, 0, {size: Math.round(size * (num === 10 ? 0.54 : 0.64)), weight: 900,
      align: 'center', base: 'middle', color: num === 10 ? '#FFE58A' : C.white, outline: C.deep, maxWidth: size * 0.67})
    g.restore()
  }
  face(0, 3, v, c, true, frontDominant)
  face(3, 2, v, d, false, !frontDominant)
  g.restore()
}

/** Ordinal label. */
export const ordinal = n => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`

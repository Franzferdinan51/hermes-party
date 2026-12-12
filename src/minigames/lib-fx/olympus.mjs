// The shell owns the palette and surface primitives. The arena owns the 640x360 layout.
// All animation phases are supplied by the game clocks; no state or random stream here.
import { C, card, pill, wings, gradient, halo, text, rect, drawRays, drawSparkles } from '../../ui/draw.mjs';

const centered = { align: 'center', base: 'middle', weight: 900 };

export function panel(g, x, y, w, h, fill = C.deep, edge = C.peri) {
  const dark = fill === C.deep || fill === C.bg || fill === C.navy || fill === '#000091';
  if (!g.fill) {
    rect(g, x, y, w, h, edge);
    rect(g, x + 1, y + 1, w - 2, h - 2, fill);
    return;
  }
  const cap = w <= h + 4;
  card(g, x + 0.75, y + 0.75, w - 1.5, h - 1.5, {
    r: cap ? 4 : Math.min(12, h * 0.38), border: edge, lineWidth: 1.5,
    top: dark ? C.indigo : fill, bottom: dark ? C.deep : fill, shadow: h >= 18,
  });
}

// Local to one draw. Keep seats attached to the head, fanning out only when
// another tag or a player in the row above takes that space. Never move hitboxes.
export function tagSlots(bodies) {
  const used = [];
  return (x, y, width = 22) => {
    const half = width / 2;
    const fits = (cx, cy) => cx >= half + 3 && cx <= 637 - half &&
      used.every(b => Math.abs(cy - b.y) >= 14 || Math.abs(cx - b.x) >= half + b.half + 2) &&
      bodies.every(b => cy + 2 <= b.y - b.h || cy - 11 >= b.y + 2 || Math.abs(cx - b.x) >= half + b.h * 0.45);
    for (let cy = Math.round(y); cy >= 42; cy -= 14) {
      for (const dx of [0, -12, 12, -24, 24, -36, 36]) {
        const cx = Math.round(x) + dx;
        if (fits(cx, cy)) { used.push({ x: cx, y: cy, half }); return [cx, cy]; }
      }
    }
    return [x, y];
  };
}

export function shadow(g, x, y, w = 26) {
  if (!g.createRadialGradient) {
    rect(g, x - w / 2, y - 2, w, 4, '#0D0D2466');
    return;
  }
  halo(g, x, y, w * 0.83, '#05051A', 0.65, w * 0.24);
  halo(g, x, y, w * 0.48, C.deep, 0.8, w * 0.11);
}

export function drawBg(g, bg, dim = 0, w = 640, h = 360) {
  if (!bg) return false;
  g.drawImage(bg, 0, 0, w, h);
  g.save();
  const shade = g.createRadialGradient?.(w / 2, h / 2, h * 0.18, w / 2, h / 2, w * 0.58);
  if (shade?.addColorStop) {
    shade.addColorStop(0, `rgba(13,13,36,${dim * 0.55})`);
    shade.addColorStop(0.66, `rgba(13,13,36,${dim + 0.04})`);
    shade.addColorStop(1, `rgba(13,13,36,${Math.min(0.72, dim + 0.38)})`);
    rect(g, 0, 0, w, h, shade);
  } else if (dim) {
    g.globalAlpha *= dim;
    rect(g, 0, 0, w, h, C.deep);
  }
  g.restore();
  return true;
}

export function hudBar(g, title, t) {
  rect(g, 0, 0, 640, 27, gradient(g, 0, 0, 0, 27, C.indigo, C.navy, C.deep));
  const glint = 320 + 230 * Math.sin(t * 0.85);
  rect(g, 0, 26, 640, 2, gradient(g, glint - 120, 0, glint + 120, 0, C.peri2, C.marble, C.peri2));
  if (title) text(g, title.toUpperCase(), 12, 14, { base: 'middle', weight: 900, size: 12, color: C.marble, maxWidth: 225 });
}

// Never scale the outside of the clock into an adjacent score or role strip.
export function clock(g, x, y, left, t, scale, last) {
  const hot = left <= 5, color = hot ? C.red : C.lilac;
  const w = last ? 92 : 56;
  wings(g, x, y, w / 2 - 1, 20 + 1.5 * Math.sin(t * 4), color);
  pill(g, x - w / 2, y - 11, w, 22, { border: color, top: hot ? '#68213D' : C.indigo, pulse: hot, t });
  if (last) text(g, 'LAST 5!', x - 14, y, { ...centered, size: 10, color: C.white });
  text(g, String(Math.max(0, Math.ceil(left - 1e-9))), x + (last ? 27 : 0), y, {
    ...centered, size: Math.round(15 * scale), mono: true, color: hot ? '#FFACA9' : C.white,
  });
}

export function strip(g, lines, { x, y, w, lineH = 20, size = 13 }) {
  if (!lines.length) return;
  const h = 8 + lines.length * lineH;
  panel(g, x, y, w, h, C.navy, C.lilac);
  for (const [i, line] of lines.entries()) {
    text(g, line.s, x + w / 2, y + 4 + lineH * (i + 0.5), {
      ...centered, size, maxWidth: w - 22, color: line.color === C.peri ? C.lilac : line.color || C.white,
    });
  }
}

// Each game supplies an empty band for roles/hints, and a separate centre for the beat.
export function countdown(g, t, duration, hint, lay = {}) {
  const go = t >= duration;
  const { numX = 320, numY = 176, numSize = 48, title, titleX = 320, titleY = 114,
    roles, w = 460, x = 320 - w / 2, y = 218, lineH = 20, size = 13 } = lay;
  if (!go) {
    rect(g, 0, 0, 640, 360, '#0D0D243B');
    if (title) text(g, title, titleX, titleY, { ...centered, size: lay.titleSize ?? 20, maxWidth: lay.titleW ?? 275, color: C.marble, outline: C.deep });
    const rows = roles?.length && t < (lay.roleSec ?? 1.5) ? roles : null;
    if (rows || hint) strip(g, rows || [{ s: hint }], { x, y, w, lineH, size: rows ? size : Math.min(size, 13) });
  }
  const beat = Math.min(3, 3 * t / duration);
  const phase = go ? (t - duration) / 0.6 : beat % 1;
  const k = Math.max(0, 1 - phase * 3);
  const h = numSize + 4, width = go ? h * 1.52 : h;
  g.save();
  if (go) g.globalAlpha *= Math.min(1, Math.max(0, (1 - phase) * 3));
  const rim = go ? C.green : C.lilac;
  halo(g, numX, numY, h * 0.88, rim, 0.45 + 0.36 * k);
  pill(g, numX - width / 2, numY - h / 2, width, h, { border: rim, lineWidth: 2, top: C.peri2, bottom: C.navy });
  if (g.arc && g.beginPath && g.stroke && !go) {
    g.beginPath();
    g.arc(numX, numY, h / 2 - 3, -Math.PI / 2, Math.PI * (1.5 - 2 * phase));
    g.strokeStyle = C.marble; g.lineWidth = 1.5; g.stroke();
  }
  text(g, go ? 'GO!' : String(3 - Math.floor(beat)), numX, numY + 1, {
    ...centered, size: Math.round(numSize * ((go ? 0.55 : 0.8) + 0.09 * k)), color: C.white, maxWidth: width - 8,
  });
  g.restore();
}

export function finishStage(g, cx, cy, t, seats) {
  rect(g, 0, 0, cx * 2, cy * 2, '#0D0D24AB');
  drawRays(g, cx, cy + 25, 320, t, { color: C.lilac, alpha: 0.32, speed: 0.22 });
  halo(g, cx, cy + 4, 128 + seats * 52, C.peri, 0.54, 132);
  drawSparkles(g, t, { y: 74, h: 210 }, { count: 34, speed: 32 });
  const w = seats * 118 + 64;
  halo(g, cx, 234, w * 0.75, C.lilac, 0.9, 22);
  pill(g, cx - w / 2, 228, w, 14, { top: C.marble, bottom: C.peri2, border: C.lilac });
}

// During slow motion the clock slot is free; leave the field and all tags visible.
export function finishCue(g, x) {
  pill(g, x - 68, 3, 136, 24, { top: C.peri2, bottom: C.navy, border: C.lilac });
  text(g, 'FINISH!', x, 15, { ...centered, size: 16, color: C.marble });
}

export function finishBanner(g, x, progress) {
  const u = (1 - progress) ** 3, y = 25 + 65 * u;
  const w = 154 + u * 68, h = 34 + 20 * u;
  wings(g, x, y, w / 2 - 3, 48 + u * 14);
  pill(g, x - w / 2, y - h / 2, w, h, { border: C.lilac, top: C.indigo, glow: 0.54 });
  text(g, 'FINISH!', x, y + 1, { ...centered, color: C.marble, size: Math.round(22 + 14 * u) });
}

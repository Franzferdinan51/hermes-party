// Shared helpers for the skill-duel minigames (gradient-descent, tug-of-weights). Pure: no globals, no timers.
// Duel result contract: { ranking, winners }. A tie lists EVERY tied top player in `winners` (both players in a
// 2-player duel), so the board can map `winners.length !== 1` to duel-result winner `null`.
import { seatOf, seatColor } from '../lib-fx/juice.mjs';

export { seatOf, seatColor };
export const PAL = {
  bg: '#191930', deep: '#0D0D24', text: '#E6E6EF', white: '#FAFAFF',
  peri: '#8585F9', peri2: '#5C5CC8', blue: '#0000F2', navy: '#000091',
  red: '#F26D6D', green: '#6DF2A4', fog: '#8E90B8',
  marble: '#BFC0DA', marbleD: '#8E90B8', stone: '#2A2A4E', stone2: '#34345E',
};
export const FONT = '"Mona Sans","Helvetica Neue",Arial,sans-serif';
export const MONO = 'ui-monospace,Menlo,Consolas,monospace';
export const STEP = 1 / 120; // fixed simulation step (s)
export const COUNT_SEC = 2.4; // 3-2-1 countdown, 0.8 s each

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const label = (p) => 'P' + (seatOf(p) + 1);

/** Fixed-step accumulator: take(dt) returns how many STEP ticks to run now. */
export function makeTicker(step = STEP) {
  let acc = 0;
  return {
    take(dt) { acc += dt; const n = Math.floor(acc / step + 1e-9); acc -= n * step; if (acc < 0) acc = 0; return n; },
    reset() { acc = 0; },
  };
}

/** Human key reader for seat p (keys by p.index). */
export function keys(ctx, p) {
  const inp = ctx.input || {};
  return {
    down: (k) => !!(inp.down && inp.down(p.index, k)),
    pressed: (k) => !!(inp.pressed && inp.pressed(p.index, k)),
  };
}

/** Rank by score (higher first, ties by seat index); winners = every player tied with the top (|diff| <= eps). */
export function resultByScore(players, score, eps = 1e-6) {
  const rows = players.map((p) => ({ p, s: score(p) }));
  rows.sort((a, b) => (Math.abs(b.s - a.s) > eps ? b.s - a.s : a.p.index - b.p.index));
  const top = rows[0].s;
  return { ranking: rows.map((r) => r.p.id), winners: rows.filter((r) => Math.abs(r.s - top) <= eps).map((r) => r.p.id) };
}

// ---------- drawing (reads state only) ----------
export function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

export function text(g, s, x, y, o = {}) {
  const size = o.size || 12;
  g.font = `${o.bold === false ? '' : 'bold '}${size}px ${o.mono ? MONO : FONT}`;
  g.textAlign = o.align || 'center';
  g.textBaseline = 'middle';
  if (o.shadow !== false) {
    const d = Math.max(1, Math.round(size / 10));
    g.fillStyle = o.shadowColor || PAL.deep; g.fillText(s, Math.round(x) + d, Math.round(y) + d);
  }
  g.fillStyle = o.color || PAL.text; g.fillText(s, Math.round(x), Math.round(y));
}

export function panel(g, x, y, w, h, fill = PAL.deep, edge = PAL.peri) {
  rect(g, x, y, w, h, edge);
  rect(g, x + 2, y + 2, w - 4, h - 4, fill);
}

export function headTag(g, p, x, y) {
  const c = seatColor(p), s = label(p) + (p.cpu ? '' : ' YOU'), w = 8 + s.length * 6;
  rect(g, x - w / 2, y - 11, w, 10, c);
  rect(g, x - 2, y - 1, 4, 3, c);
  text(g, s, x, y - 6, { size: 8, color: PAL.deep, shadow: false });
}

/**
 * C1: the HD-2D backdrop (ctx.bg, 640x360) at (0,0), with an optional navy scrim (alpha `dim`) so play elements
 * read on bright art. Returns false when there is no bg (tests, load failure): the caller draws its procedural
 * backdrop instead. Draw-only: never touches state or rng.
 */
export function drawBg(g, bg, dim = 0) {
  if (!bg) return false;
  g.drawImage(bg, 0, 0, 640, 360);
  if (dim > 0) { const a = g.globalAlpha; g.globalAlpha = a * dim; rect(g, 0, 0, 640, 360, PAL.deep); g.globalAlpha = a; }
  return true;
}

/** Night sky, stars and a row of temple columns (Olympus at night). */
export function drawBackdrop(g, W, H, horizon = 120) {
  rect(g, 0, 0, W, H, PAL.bg);
  for (let i = 0; i < 46; i++) rect(g, (i * 97) % W, 6 + ((i * 53) % (horizon - 30)), 2, 2, i % 3 ? '#3A3A6E' : PAL.peri);
  rect(g, 0, horizon - 14, W, 14, '#24244A');
  for (let x = 24; x < W; x += 72) {
    rect(g, x - 9, horizon - 64, 18, 5, '#3A3A6E');
    rect(g, x - 6, horizon - 59, 12, 45, '#2E2E5C');
    rect(g, x - 9, horizon - 14, 18, 4, '#3A3A6E');
  }
}

export function drawFloor(g, x, y, w, h, tile = 32) {
  rect(g, x, y, w, h, PAL.stone);
  for (let ty = 0; ty < h; ty += tile) for (let tx = 0; tx < w; tx += tile) {
    if (((tx / tile) + (ty / tile)) % 2 === 0) rect(g, x + tx, y + ty, Math.min(tile, w - tx), Math.min(tile, h - ty), PAL.stone2);
  }
  rect(g, x, y, w, 2, PAL.peri2);
}

/** 3-2-1 overlay during the countdown, GO! right after. t = seconds since create. */
export function drawCountdown(g, W, H, t, title, hint) {
  if (t < COUNT_SEC) {
    const prev = g.globalAlpha;
    g.globalAlpha = prev * 0.45; rect(g, 0, 0, W, H, PAL.deep); g.globalAlpha = prev;
    text(g, title, W / 2, H / 2 - 58, { size: 22, color: PAL.peri });
    if (hint) text(g, hint, W / 2, H / 2 + 48, { size: 11, color: PAL.text });
    text(g, String(Math.max(1, Math.ceil((COUNT_SEC - t) / (COUNT_SEC / 3)))), W / 2, H / 2, { size: 48, mono: true, color: PAL.white, shadowColor: PAL.blue });
  } else if (t < COUNT_SEC + 0.6) {
    text(g, 'GO!', W / 2, H / 2, { size: 52, color: PAL.white, shadowColor: PAL.blue });
  }
}

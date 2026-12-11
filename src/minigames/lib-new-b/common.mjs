// Shared helpers for the new-b minigames (branch-prediction 1v3, all-reduce 2v2).
// Pure: no globals, no timers. Game logic runs on the RAW dt (flow clock); the juice kit
// (../lib-fx/juice.mjs) only drives cosmetics, so results do not depend on juice or draw().
import { createJuice, JUICE, seatOf, seatColor } from '../lib-fx/juice.mjs';

export { createJuice, JUICE, seatOf, seatColor };

export const PAL = {
  bg: '#191930', deep: '#0D0D24', text: '#E6E6EF', white: '#FAFAFF',
  peri: '#8585F9', peri2: '#5C5CC8', blue: '#0000F2', navy: '#000091',
  red: '#F26D6D', green: '#6DF2A4', pink: '#F28DC8',
  marble: '#BFC0DA', marbleD: '#8E90B8', stone: '#2A2A4E', stone2: '#34345E', dim: '#4A4A7A',
};
export const FONT = '"Mona Sans","Helvetica Neue",Arial,sans-serif';
export const MONO = 'ui-monospace,Menlo,Consolas,monospace';

export const seatLabel = (p) => 'P' + ((seatOf(p) % 4) + 1);

// Seeded helpers over ctx.rng (update/create only, never draw).
export function tools(ctx) {
  const r = ctx.rng;
  return {
    range: (a, b) => a + (b - a) * r(),
    int: (a, b) => a + Math.floor((b - a + 1) * r()),
    chance: (p) => r() < p,
    pick: (arr) => arr[Math.floor(r() * arr.length) % arr.length],
  };
}

export function pressedKey(ctx, p, keys) {
  const inp = ctx.input || {};
  if (!inp.pressed) return null;
  for (const k of keys) if (inp.pressed(p.index, k)) return k;
  return null;
}

// 1v3: the solo is the only member of a size-1 team when every player has a team; else lowest index.
export function splitSolo(players) {
  const groups = {};
  for (const p of players) if (p.team) (groups[p.team] = groups[p.team] || []).push(p);
  const keys = Object.keys(groups);
  if (players.every((p) => p.team) && keys.length === 2) {
    for (const k of keys) if (groups[k].length === 1) return { solo: groups[k][0], team: groups[keys.find((x) => x !== k)] };
  }
  const s = players.slice().sort((a, b) => a.index - b.index);
  return { solo: s[0], team: s.slice(1) };
}

// 2v2: group by team 'A'/'B' when both present; else first half vs second half by index.
export function splitPairs(players) {
  const A = players.filter((p) => p.team === 'A'), B = players.filter((p) => p.team === 'B');
  if (A.length && B.length && A.length + B.length === players.length) return [A, B];
  const s = players.slice().sort((a, b) => a.index - b.index);
  const h = Math.ceil(s.length / 2);
  return [s.slice(0, h), s.slice(h)];
}

// Flow on the raw clock: count (3 s) -> play (playSec) -> slow (0.6 s winner slow-mo) -> card (1.3 s) -> done.
// The game calls end(result, banner) on the deciding event (or when flow.left hits 0).
export function makeFlow(ctx, fx, playSec, o = {}) {
  const countSec = o.countSec ?? 3;
  const SLOW = JUICE.SLOWMO.sec, HOLD = JUICE.CARD.hold;
  let lastBeep = Math.ceil(countSec) + 1;
  const f = {
    phase: 'count', t: 0, playT: 0, left: playSec, playSec, countSec, endT: 0, result: null, banner: '',
    get playing() { return f.phase === 'play'; },
    get done() { return f.phase === 'done'; },
    get sinceGo() { return f.phase === 'count' ? -1 : f.playT; },
    step(dt) {
      let rest = dt, play = 0;
      if (f.phase === 'count') {
        const use = Math.min(rest, countSec - f.t);
        f.t += use; rest -= use;
        const n = Math.ceil(countSec - f.t - 1e-9);
        if (n < lastBeep && n > 0) { lastBeep = n; fx.sfx('menu_move', 'count'); }
        if (f.t >= countSec - 1e-9) { f.phase = 'play'; fx.sfx('start'); }
      }
      if (f.phase === 'play' && rest > 0) {
        const use = Math.min(rest, f.left);
        f.left -= use; f.playT += use; play = use; rest -= use;
        if (f.left < 1e-9) f.left = 0;
      }
      if (f.phase === 'slow') {
        f.endT += dt;
        if (f.endT >= SLOW - 1e-9) { f.phase = 'card'; f.endT = Math.max(0, f.endT - SLOW); fx.finish(f.result); }
      } else if (f.phase === 'card') f.endT += dt;
      if (f.phase === 'card' && f.endT >= HOLD - 1e-9) f.phase = 'done';
      return play;
    },
    end(result, banner) {
      if (f.phase !== 'play') return;
      f.phase = 'slow'; f.endT = 0; f.result = result; f.banner = banner || '';
      fx.slowmo(); fx.sfx('finish'); fx.shake(JUICE.SHAKE.finish);
    },
  };
  return f;
}

// ---------- drawing (reads state only) ----------
export function text(g, s, x, y, o = {}) {
  const size = o.size || 12;
  g.font = `${o.bold === false ? '' : 'bold '}${size}px ${o.mono ? MONO : FONT}`;
  g.textAlign = o.align || 'center';
  g.textBaseline = 'middle';
  if (o.shadow !== false) {
    g.fillStyle = o.shadowColor || PAL.deep;
    const d = Math.max(1, Math.round(size / 10));
    g.fillText(s, Math.round(x) + d, Math.round(y) + d);
  }
  g.fillStyle = o.color || PAL.text;
  g.fillText(s, Math.round(x), Math.round(y));
}
export function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
export function panel(g, x, y, w, h, fill = PAL.deep, edge = PAL.peri) { rect(g, x, y, w, h, edge); rect(g, x + 2, y + 2, w - 4, h - 4, fill); }

// Pixel arrow (7 rows) pointing dir: 'up'|'down'|'left'|'right'; px = cell size.
export function arrow(g, cx, cy, dir, color, px = 3) {
  const rows = [[0, 0], [-1, 1], [-2, 2], [-3, 3], [-1, 1], [-1, 1], [-1, 1]];
  g.fillStyle = color;
  rows.forEach(([a, b], r) => {
    for (let c = a; c <= b; c++) {
      let x = c, y = r - 3;
      if (dir === 'down') y = -y;
      else if (dir === 'left') { const t = x; x = y; y = t; }
      else if (dir === 'right') { const t = x; x = -y; y = -t; }
      g.fillRect(Math.round(cx + x * px - px / 2), Math.round(cy + y * px - px / 2), px, px);
    }
  });
}

// Keyboard key cap with an arrow: size px square; lit = bright cap (the key to press now).
export function keycap(g, cx, cy, dir, o = {}) {
  const s = o.size || 22, lit = o.lit !== false;
  const edge = o.edge || (lit ? PAL.white : PAL.dim);
  rect(g, cx - s / 2, cy - s / 2 + 3, s, s, '#000'); // key depth
  panel(g, cx - s / 2, cy - s / 2, s, s, lit ? (o.fill || PAL.white) : PAL.stone2, edge);
  arrow(g, cx, cy, dir, o.color || (lit ? PAL.navy : PAL.marbleD), o.px || Math.max(2, Math.floor(s / 10)));
}

export function shadow(g, x, y, w = 26) {
  const a = g.globalAlpha;
  g.globalAlpha = a * 0.35;
  rect(g, x - w / 2, y - 2, w, 4, '#000');
  g.globalAlpha = a;
}

// Seat tag above a head: "P3" (+extra) in the seat colour (or `color`, e.g. a red DESYNC flash).
export function tag(g, p, x, y, extra, color) {
  const c = color || seatColor(p);
  const lbl = seatLabel(p) + (extra || '');
  const w = 8 + lbl.length * 6;
  rect(g, x - w / 2, y - 11, w, 11, c);
  rect(g, x - 2, y, 4, 3, c);
  text(g, lbl, x, y - 5, { size: 8, color: PAL.deep, shadow: false });
}

// C1: the HD-2D backdrop (ctx.bg, 640x360) at (0,0), with an optional navy scrim (alpha `dim`) so play elements
// read on bright art. Returns false when there is no bg (tests, load failure): the caller draws its procedural
// backdrop instead. Draw-only: never touches state or rng.
export function drawBg(g, bg, dim = 0) {
  if (!bg) return false;
  g.drawImage(bg, 0, 0, 640, 360);
  if (dim > 0) { const a = g.globalAlpha; g.globalAlpha = a * dim; rect(g, 0, 0, 640, 360, PAL.deep); g.globalAlpha = a; }
  return true;
}

// Night sky, distant temple columns.
export function drawBackdrop(g, W, H) {
  rect(g, 0, 0, W, H, PAL.bg);
  for (let i = 0; i < 46; i++) rect(g, (i * 97) % W, (i * 53) % 90, 2, 2, i % 3 ? '#3A3A6E' : PAL.peri);
  for (let i = 0; i < 6; i++) {
    const x = 40 + i * 112;
    rect(g, x - 8, 70, 16, 4, '#26264A');
    rect(g, x - 5, 74, 10, H - 74, '#22224A');
  }
}

export function drawFloor(g, x, y, w, h, tile = 32) {
  rect(g, x, y, w, h, PAL.stone);
  for (let ty = 0; ty < h; ty += tile) for (let tx = 0; tx < w; tx += tile) {
    if (((tx / tile) + (ty / tile)) % 2 === 0) rect(g, x + tx, y + ty, Math.min(tile, w - tx), Math.min(tile, h - ty), PAL.stone2);
  }
  rect(g, x, y, w, 2, PAL.peri2);
}

// Countdown overlay with title + one-line goal, GO!, and the FINISH banner during slow-mo.
// banner = { sec, lines: [{ s, color }] }: a big role/goal panel shown instead of the hint for the first
// `sec` seconds of the countdown (the start screen).
export function drawFlow(g, W, H, flow, title, hint, banner) {
  if (flow.phase === 'count') {
    const a = g.globalAlpha;
    g.globalAlpha = a * 0.45; rect(g, 0, 0, W, H, PAL.deep); g.globalAlpha = a;
    const n = Math.max(1, Math.ceil(flow.countSec - flow.t - 1e-9));
    text(g, title, W / 2, H / 2 - 58, { size: 22, color: PAL.peri });
    if (banner && flow.t < banner.sec) {
      // banner.y / banner.lineH (optional): place the panel in a band free of characters and tags
      const L = banner.lines, lh = banner.lineH || 22, by = banner.y != null ? banner.y : H / 2 + 34, h = 10 + L.length * lh;
      panel(g, W / 2 - 240, by, 480, h, PAL.navy, PAL.white);
      L.forEach((ln, i) => text(g, ln.s, W / 2, by + 5 + lh / 2 + i * lh, { size: 15, color: ln.color || PAL.white }));
    } else text(g, hint, W / 2, H / 2 + 48, { size: 12, color: PAL.white });
    text(g, String(n), W / 2, H / 2, { size: 52, mono: true, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.phase === 'play' && flow.playT < 0.6) {
    text(g, 'GO!', W / 2, H / 2, { size: 52, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.phase === 'slow') {
    text(g, 'FINISH!', W / 2, H / 2 - 30, { size: 44, color: PAL.white, shadowColor: PAL.blue });
    if (flow.banner) {
      panel(g, W / 2 - 170, H / 2 + 2, 340, 26, PAL.navy, PAL.peri);
      text(g, flow.banner, W / 2, H / 2 + 15, { size: 12, color: PAL.white });
    }
  }
}

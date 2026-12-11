// Shared helpers for the mini-a 4way minigames.
import { outlineSprite } from '../lib-fx/juice.mjs';
// Pure: no timers, no globals, no Audio. All time comes from update(dt); all randomness from ctx.rng.

// Seat colours P1..P4 (P4 pink; gold is reserved for coins/stars/tokens). Look up by seatOf(p).
export const PCOL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
/** Select-screen seat 0..3 of a player (labels/colours); falls back to the compact index. */
export const seatOf = (p) => (p && p.seat != null ? p.seat : (p && p.index) || 0);
export const PAL = {
  deep: '#0D0D24', bg: '#191930', navy: '#000091', blue: '#0000F2', peri: '#8585F9',
  text: '#E6E6EF', white: '#FAFAFF', gold: '#F5C542', red: '#F26D6D', green: '#6DF2A4',
  marble: '#C9C9DE', marbleMid: '#9C9CC0', marbleDark: '#5E5E8A', stone: '#2A2A4E', stoneHi: '#3A3A66',
};
export const FONT_UI = '"Mona Sans","Helvetica Neue",Arial,sans-serif';
export const FONT_NUM = 'ui-monospace,Menlo,Consolas,monospace';
export const KEYS = ['left', 'right', 'up', 'down', 'a'];
export const COUNTDOWN_SEC = 1.8;
export const FINISH_SEC = 1.2;
export const STEP = 1 / 60;
export const SPRITE = 50; // 100px frames drawn at exactly 1/2 -> ~48px tall figures

const NO_KEYS = Object.freeze({ left: false, right: false, up: false, down: false, a: false });

export function emptyKeys() { return { left: false, right: false, up: false, down: false, a: false }; }

// Snapshot human input once per update(dt); `pressed` is edge-triggered so it only feeds the first sub-step.
function readHumans(ctx) {
  return ctx.players.map((p) => {
    if (p.cpu) return null;
    const down = emptyKeys(), pressed = emptyKeys();
    for (const k of KEYS) {
      down[k] = !!(ctx.input && ctx.input.down && ctx.input.down(p.index, k));
      pressed[k] = !!(ctx.input && ctx.input.pressed && ctx.input.pressed(p.index, k));
    }
    return { down, pressed };
  });
}

/**
 * Countdown (3-2-1-GO, sfx 'start' at GO) -> play (playSec) -> FINISH! freeze (sfx 'finish', FINISH_SEC) -> result.
 * game = { step(h, humans, flow), idle?(h), result() -> {ranking, winners} }
 * humans[i] = null for CPU seats, else {down, pressed} for that seat this sub-step.
 */
export function createFlow(ctx, playSec, game) {
  const st = { phase: 'count', t: 0, countT: 0, playT: 0, finT: 0, beat: -1, result: null };
  const sfx = (name) => { if (ctx.sfx) ctx.sfx(name); };
  const flow = {
    st, playSec,
    get timeLeft() { return Math.max(0, playSec - st.playT); },
    get playing() { return st.phase === 'play'; },
    finish() {
      if (st.phase !== 'play') return;
      st.phase = 'finish';
      st.result = game.result();
      sfx('finish');
    },
    update(dt) {
      if (st.phase === 'done') return st.result;
      const humans = readHumans(ctx);
      let rem = Math.max(0, Number(dt) || 0);
      let first = true;
      while (rem > 1e-9 && st.phase !== 'done') {
        const h = Math.min(STEP, rem);
        rem -= h;
        tick(h, first ? humans : humans.map((x) => (x ? { down: x.down, pressed: NO_KEYS } : null)));
        first = false;
      }
      return st.phase === 'done' ? st.result : null;
    },
  };
  function tick(h, humans) {
    st.t += h;
    if (st.phase === 'count') {
      st.countT += h;
      const beat = Math.floor(st.countT / (COUNTDOWN_SEC / 3));
      if (beat !== st.beat && beat < 3) { st.beat = beat; sfx('menu_move'); }
      if (game.idle) game.idle(h);
      if (st.countT >= COUNTDOWN_SEC) { st.phase = 'play'; sfx('start'); }
      return;
    }
    if (st.phase === 'play') {
      st.playT += h;
      game.step(h, humans, flow);
      if (st.phase === 'play' && st.playT >= playSec - 1e-9) flow.finish();
      return;
    }
    if (st.phase === 'finish') {
      st.finT += h;
      if (game.idle) game.idle(h);
      if (st.finT >= FINISH_SEC) st.phase = 'done';
    }
  }
  return flow;
}

// Sort seats by score desc (ties: secondary desc, then seat order). Winners = everyone tied with the best.
export function rankBy(players, score, secondary) {
  const order = players.map((p, i) => i).sort((a, b) => {
    const d = score(b) - score(a);
    if (d) return d;
    const s = secondary ? secondary(b) - secondary(a) : 0;
    return s || a - b;
  });
  const top = order[0];
  const winners = order.filter((i) => score(i) === score(top) && (!secondary || secondary(i) === secondary(top)));
  return { ranking: order.map((i) => players[i].id), winners: winners.map((i) => players[i].id) };
}

export function cpuDelay(rng) { return 0.15 + rng() * 0.2; } // 150-350 ms reaction

// ---------- drawing ----------
export function text(g, str, x, y, o = {}) {
  const size = o.size || 12;
  g.font = `${o.bold === false ? '' : 'bold '}${size}px ${o.mono ? FONT_NUM : FONT_UI}`;
  g.textAlign = o.align || 'left';
  g.textBaseline = o.base || 'alphabetic';
  const sh = o.shadow === undefined ? Math.max(1, Math.round(size / 10)) : o.shadow;
  if (sh) { g.fillStyle = o.shadowColor || PAL.deep; g.fillText(str, Math.round(x) + sh, Math.round(y) + sh); }
  g.fillStyle = o.color || PAL.white;
  g.fillText(str, Math.round(x), Math.round(y));
}

export function rect(g, x, y, w, h, color) { g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

// chunky 2px-bordered panel
export function panel(g, x, y, w, h, fill = PAL.bg, edge = PAL.peri) {
  rect(g, x, y, w, h, edge);
  rect(g, x + 2, y + 2, w - 4, h - 4, fill);
}

function frameReady(img) {
  if (!img) return false;
  if (img.complete === undefined) return true; // non-DOM stand-ins (tests)
  return img.complete && img.naturalWidth > 0;
}

/**
 * Draw a player sprite, feet at (x, feetY). state: {moving, air, flip, stunned, alpha}.
 * idle frame when still, walkA/walkB at 8 fps while moving, jump frame in the air.
 */
export function drawPlayer(g, p, x, feetY, t, s = {}) {
  const frames = p.frames || [];
  let fi = 0;
  if (s.air) fi = 3; else if (s.moving) fi = 1 + (Math.floor(t * 8) % 2);
  const img = frames[fi] || frames[0];
  const X = Math.round(x), Y = Math.round(feetY);
  // shadow
  if (!s.noShadow) rect(g, X - 12, (s.groundY !== undefined ? Math.round(s.groundY) : Y) - 2, 24, 3, 'rgba(13,13,36,0.55)');
  if (s.stunned && Math.floor(t * 12) % 2 === 0) { drawStunStars(g, X, Y - SPRITE + 2, t); return; }
  const prevA = g.globalAlpha;
  if (s.alpha !== undefined) g.globalAlpha = s.alpha;
  if (frameReady(img)) {
    g.imageSmoothingEnabled = false;
    if (s.flip) {
      g.save(); g.translate(X, 0); g.scale(-1, 1);
      if (!s.noOutline) outlineSprite(g, img, -SPRITE / 2, Y - SPRITE, SPRITE, SPRITE, PCOL[seatOf(p) % 4], 2);
      g.drawImage(img, -SPRITE / 2, Y - SPRITE, SPRITE, SPRITE);
      g.restore();
    } else {
      if (!s.noOutline) outlineSprite(g, img, X - SPRITE / 2, Y - SPRITE, SPRITE, SPRITE, PCOL[seatOf(p) % 4], 2);
      g.drawImage(img, X - SPRITE / 2, Y - SPRITE, SPRITE, SPRITE);
    }
  } else {
    rect(g, X - 10, Y - 40, 20, 40, PCOL[seatOf(p) % 4]);
  }
  g.globalAlpha = prevA;
  if (s.stunned) drawStunStars(g, X, Y - SPRITE + 2, t);
}

export function drawStunStars(g, x, y, t) {
  for (let k = 0; k < 3; k++) {
    const a = t * 6 + k * 2.094;
    rect(g, x + Math.cos(a) * 14 - 2, y + Math.sin(a) * 4 - 2, 4, 4, k === 1 ? PAL.white : PAL.peri);
  }
}

// small "P1" tag in the seat colour
export function tag(g, p, x, y) {
  const c = PCOL[seatOf(p) % 4];
  rect(g, x - 11, y - 9, 22, 11, PAL.deep);
  rect(g, x - 10, y - 8, 20, 9, c);
  text(g, `P${seatOf(p) + 1}`, x, y - 1, { size: 8, align: 'center', color: PAL.deep, shadow: 0 });
}

export function shortName(p, n = 10) {
  const s = String(p.name || p.id || '');
  return s.length > n ? s.slice(0, n - 1) + '.' : s;
}

// cheap deterministic hash for decoration (never consumes ctx.rng)
function hash(i) { let x = (i * 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x >>> 8) / 16777216; }

// Night-Olympus backdrop: banded sky, twinkling stars, moon, marble colonnade silhouette.
export function drawOlympus(g, t, horizon = 250, scroll = 0) {
  const bands = ['#0D0D24', '#101030', '#13133A', '#171744', '#1B1B4E', '#202058'];
  const bh = Math.ceil(horizon / bands.length);
  bands.forEach((c, i) => rect(g, 0, i * bh, 640, bh + 1, c));
  for (let i = 0; i < 46; i++) {
    const sx = Math.floor(hash(i) * 640), sy = Math.floor(hash(i + 99) * (horizon - 40));
    const tw = Math.sin(t * 2 + i) > 0.6;
    rect(g, sx, sy, tw ? 2 : 1, tw ? 2 : 1, i % 5 === 0 ? PAL.peri : PAL.text);
  }
  // moon
  rect(g, 560, 34, 22, 22, '#E6E6EF'); rect(g, 556, 38, 30, 14, '#E6E6EF'); rect(g, 566, 38, 6, 6, '#C9C9DE');
  // colonnade
  const off = -((scroll * 0.3) % 80);
  rect(g, 0, horizon - 70, 640, 8, PAL.marbleDark);
  rect(g, 0, horizon - 62, 640, 4, PAL.stoneHi);
  for (let x = off; x < 660; x += 80) {
    rect(g, x + 22, horizon - 58, 16, 58, PAL.stoneHi);
    rect(g, x + 24, horizon - 58, 4, 58, '#4A4A7A');
    rect(g, x + 19, horizon - 60, 22, 4, PAL.marbleDark);
    rect(g, x + 19, horizon - 4, 22, 4, PAL.marbleDark);
  }
  // pediment hint
  g.fillStyle = PAL.marbleDark;
  g.beginPath(); g.moveTo(240, horizon - 70); g.lineTo(320, horizon - 98); g.lineTo(400, horizon - 70); g.closePath(); g.fill();
  rect(g, 0, horizon, 640, 360 - horizon, PAL.stone);
}

// gold coin/token (gold is allowed here: tokens are the coins of this game)
export function drawCoin(g, x, y, t, r = 7) {
  const w = Math.max(2, Math.round(Math.abs(Math.cos(t * 5)) * r * 2));
  const X = Math.round(x), Y = Math.round(y);
  rect(g, X - w / 2 - 1, Y - r - 1, w + 2, 2 * r + 2, '#8A6A14');
  rect(g, X - w / 2, Y - r, w, 2 * r, PAL.gold);
  if (w > 5) rect(g, X - w / 2 + 2, Y - r + 2, 2, 2 * r - 6, '#FFF1B8');
}

export function drawTimeHud(g, title, flow) {
  rect(g, 0, 0, 640, 26, PAL.deep);
  rect(g, 0, 26, 640, 2, PAL.peri);
  text(g, title.toUpperCase(), 10, 18, { size: 12, color: PAL.peri });
  const left = flow.timeLeft;
  const secs = Math.ceil(left - 1e-6);
  const warn = flow.playing && left <= 5;
  panel(g, 296, 2, 48, 22, PAL.navy, warn ? PAL.red : PAL.peri);
  text(g, String(secs).padStart(2, '0'), 320, 19, { size: 15, mono: true, align: 'center', color: warn ? PAL.red : PAL.white });
}

export function drawCountdown(g, flow) {
  const st = flow.st;
  let label = null, k = 0;
  if (st.phase === 'count') {
    const per = COUNTDOWN_SEC / 3;
    const beat = Math.min(2, Math.floor(st.countT / per));
    label = String(3 - beat); k = (st.countT - beat * per) / per;
  } else if (st.phase === 'play' && st.playT < 0.7) { label = 'GO!'; k = st.playT / 0.7; }
  if (!label) return;
  const size = Math.round(64 - Math.min(1, k * 3) * 16);
  if (st.phase === 'count') { g.globalAlpha = 0.35; rect(g, 0, 28, 640, 332, PAL.deep); g.globalAlpha = 1; }
  text(g, label, 320, 200, { size, align: 'center', color: label === 'GO!' ? PAL.white : PAL.peri, shadow: 4, shadowColor: PAL.navy });
}

export function drawFinish(g, flow, players) {
  const st = flow.st;
  if (st.phase !== 'finish' && st.phase !== 'done') return;
  const k = Math.min(1, st.finT / 0.25);
  g.globalAlpha = 0.5; rect(g, 0, 28, 640, 332, PAL.deep); g.globalAlpha = 1;
  const bw = Math.round(640 * k);
  rect(g, 320 - bw / 2, 130, bw, 64, PAL.navy);
  rect(g, 320 - bw / 2, 130, bw, 3, PAL.peri);
  rect(g, 320 - bw / 2, 191, bw, 3, PAL.peri);
  if (k < 1) return;
  text(g, 'FINISH!', 320, 172, { size: 36, align: 'center', color: PAL.white, shadow: 3, shadowColor: PAL.blue });
  if (st.finT > 0.4 && st.result) {
    const ws = players.filter((p) => st.result.winners.includes(p.id));
    const names = ws.map((p) => `P${seatOf(p) + 1} ${shortName(p, 12)}`).join(' & ');
    const verb = ws.length > 1 ? 'WIN!' : 'WINS!';
    panel(g, 120, 206, 400, 30, PAL.deep, ws.length === 1 ? PCOL[seatOf(ws[0]) % 4] : PAL.peri);
    text(g, `${names} ${verb}`, 320, 227, { size: ws.length > 2 ? 11 : 14, align: 'center', color: PAL.white });
  }
}

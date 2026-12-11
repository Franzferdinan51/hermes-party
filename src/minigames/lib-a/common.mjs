// Shared helpers for the mini-a 4way minigames (token-rush, context-overflow, rate-limit-dash, merge-conflict).
import { createJuice, JUICE, outlineSprite } from '../lib-fx/juice.mjs';
// Pure: no timers, no globals, no Audio. All time comes from update(dt); all randomness from ctx.rng.
//
// Clocks (juice kit, qa/fun/plan.md section 4):
//   flow clock = RAW dt: countdown, the play time limit, winner slow-mo and the finish card, so durationSec (D5)
//     holds: max total = COUNTDOWN_SEC + playSec + SLOW_SEC + CARD_SEC + STEP (= flowSec(playSec)).
//   sim clock = simDt = fx.update(raw): game.step(STEP) runs in fixed STEP ticks paid from simDt. A hit-stop freezes
//     the play field; the frozen time is owed and paid back at x1.5 afterwards, and whatever is still owed when the
//     raw time limit hits is run at once. So the game always gets exactly ceil(playSec / STEP) steps in the same
//     order: results are identical with juice on or off (CPU-only), and the time limit stays on the raw clock.
export { JUICE };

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
export const SLOW_SEC = JUICE.SLOWMO.sec;   // winner slow-mo before the card (raw seconds)
export const CARD_SEC = JUICE.CARD.hold;    // finish card hold (raw seconds)
export const STEP = 1 / 60;
export const SPRITE = 50; // 100px frames drawn at exactly 1/2 -> ~48px tall figures

/** Worst-case seconds from create to result for a play phase of playSec (D5). */
export const flowSec = (playSec) => COUNTDOWN_SEC + playSec + SLOW_SEC + CARD_SEC + STEP;
/** The juice kit; ctx.juice === false builds a disabled kit (tests). Call it first in create (its one ctx.rng()). */
export function makeJuice(ctx) { return createJuice(ctx, { enabled: ctx.juice !== false }); }

const NO_KEYS = Object.freeze({ left: false, right: false, up: false, down: false, a: false });

export function emptyKeys() { return { left: false, right: false, up: false, down: false, a: false }; }

// Snapshot human input once per update(dt).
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
 * Countdown (3-2-1-GO, sfx 'start' at GO) -> play (playSec raw; flow.finish() ends it early) -> winner
 * slow-mo (SLOW_SEC) -> finish card (CARD_SEC, sfx 'finish' when it starts) -> result.
 * game = { step(h, humans, flow), idle?(simDt), result() -> {ranking, winners} }
 * humans[i] = null for CPU seats, else {down, pressed}; a press made during a hit-stop is kept for the next tick.
 * flow.tempo = fx.last5(timeLeft) for the current tick (1, or 1.25 in the last 5 s: a rule, also with juice off).
 */
export function createFlow(ctx, fx, playSec, game) {
  const st = { phase: 'count', t: 0, countT: 0, playT: 0, rawPlayT: 0, acc: 0, debt: 0, slowT: 0, cardT: 0, beat: -1, result: null };
  const sfx = (name) => { if (ctx.sfx) ctx.sfx(name); };
  let pend = null;
  const take = () => {
    const out = pend;
    pend = pend.map((x) => (x ? { down: x.down, pressed: NO_KEYS } : null));
    return out;
  };
  const flow = {
    st, playSec, tempo: 1,
    get timeLeft() { return Math.max(0, playSec - st.playT); },     // game time (step-counted): rules use this
    get clockLeft() { return Math.max(0, playSec - st.rawPlayT); }, // raw time limit: the HUD timer shows this
    get playing() { return st.phase === 'play'; },
    get carding() { return st.phase === 'card' || st.phase === 'done'; },
    finish() {
      if (st.phase !== 'play') return;
      st.phase = 'slow';
      st.result = game.result();
      fx.slowmo();
    },
    update(dt) {
      if (st.phase === 'done') return st.result;
      const now = readHumans(ctx);
      pend = now.map((x, i) => {
        if (!x) return null;
        const old = pend && pend[i] ? pend[i].pressed : NO_KEYS;
        const pressed = emptyKeys();
        for (const k of KEYS) pressed[k] = x.pressed[k] || old[k];
        return { down: x.down, pressed };
      });
      let rem = Math.max(0, Number(dt) || 0);
      while (rem > 1e-9 && st.phase !== 'done') {
        const h = Math.min(STEP, rem);
        rem -= h;
        tick(h, fx.update(h));
      }
      return st.phase === 'done' ? st.result : null;
    },
  };
  function tick(h, sim) {
    st.t += h;
    if (st.phase === 'count') {
      take();
      st.countT += h;
      const beat = Math.floor(st.countT / (COUNTDOWN_SEC / 3));
      if (beat !== st.beat && beat < 3) { st.beat = beat; sfx('menu_move'); }
      if (game.idle) game.idle(sim);
      if (st.countT >= COUNTDOWN_SEC - 1e-9) { st.phase = 'play'; sfx('start'); }
      return;
    }
    if (st.phase === 'play') {
      st.rawPlayT += h;
      st.debt += h - sim;                                   // time frozen by hit-stop is owed to the sim
      const pay = sim > 0 ? Math.min(st.debt, sim * 0.5) : 0;
      st.debt -= pay;
      st.acc += sim + pay;
      const over = st.rawPlayT >= playSec - 1e-9;           // raw time limit: run every owed step now
      while ((over || st.acc >= STEP - 1e-9) && st.phase === 'play' && st.playT < playSec - 1e-9) {
        st.acc -= STEP;
        st.playT += STEP;
        flow.tempo = fx.last5(flow.timeLeft);
        game.step(STEP, take(), flow);
      }
      if (st.phase === 'play' && (over || st.playT >= playSec - 1e-9)) flow.finish();
      return;
    }
    take();
    if (game.idle) game.idle(sim);
    if (st.phase === 'slow') {
      st.slowT += h;
      if (st.slowT >= SLOW_SEC - 1e-9) { st.phase = 'card'; fx.finish(st.result); sfx('finish'); }
      return;
    }
    st.cardT += h;
    if (st.cardT >= CARD_SEC - 1e-9) st.phase = 'done';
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

/** Private seeded stream for rule events (ties, spill bounces) so they never shift the spawn/CPU stream. */
export function subRng(rng) {
  let a = Math.floor(rng() * 4294967296) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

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
  if (s.fx) {
    // juice sprite: seat outline, squash, hit flash, finish reactions; stunned = flip every 0.12 s + stars
    const flip = s.stunned ? !!s.flip !== (Math.floor(t / JUICE.REACT.stunFlip) % 2 === 1) : !!s.flip;
    const prevA = g.globalAlpha;
    if (s.alpha !== undefined) g.globalAlpha = s.alpha;
    s.fx.drawSprite(g, p, X, Y, { frame: fi, flip, stars: !!s.stunned, size: SPRITE });
    g.globalAlpha = prevA;
    return;
  }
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

// C1: the HD-2D backdrop (ctx.bg, 640x360) at (0,0), with an optional navy scrim (alpha `dim`). Returns false
// without a bg (headless tests, load failure): the caller draws its procedural backdrop. Draw-only.
export function drawBg(g, bg, dim = 0) {
  if (!bg) return false;
  g.drawImage(bg, 0, 0, 640, 360);
  if (dim > 0) { const a = g.globalAlpha; g.globalAlpha = a * dim; rect(g, 0, 0, 640, 360, PAL.deep); g.globalAlpha = a; }
  return true;
}

// Top HUD bar (navy) with the juice timer (pulses and turns red in the last 5 s). Hidden while the finish card is up.
export function drawHud(g, title, fx, flow) {
  if (flow.carding) return;
  rect(g, 0, 0, 640, 26, PAL.deep);
  rect(g, 0, 26, 640, 2, PAL.peri);
  text(g, title.toUpperCase(), 10, 18, { size: 12, color: PAL.peri });
  fx.drawTimer(g, 320, 14, flow.st.phase === 'count' ? flow.playSec : flow.clockLeft);
}

// 3-2-1-GO plus a one-line goal hint during the countdown (goal readable in 1 s).
// numX: x of the big 3-2-1/GO! label, for games whose characters stand on the centre line.
export function drawCountdown(g, flow, hint, hintY = 236, numX = 320) {
  const st = flow.st;
  let label = null, k = 0;
  if (st.phase === 'count') {
    const per = COUNTDOWN_SEC / 3;
    const beat = Math.min(2, Math.floor(st.countT / per));
    label = String(3 - beat); k = (st.countT - beat * per) / per;
  } else if (st.phase === 'play' && st.playT < 0.7) { label = 'GO!'; k = st.playT / 0.7; }
  if (!label) return;
  if (st.phase === 'count') {
    g.globalAlpha = 0.35; rect(g, 0, 28, 640, 332, PAL.deep); g.globalAlpha = 1;
    if (hint) { panel(g, 90, hintY, 460, 30, PAL.navy, PAL.peri); text(g, hint, 320, hintY + 21, { size: 13, align: 'center' }); }
  }
  const size = Math.round(64 - Math.min(1, k * 3) * 16);
  text(g, label, numX, 200, { size, align: 'center', color: label === 'GO!' ? PAL.white : PAL.peri, shadow: 4, shadowColor: PAL.navy });
}

// Juice finish card (winner 2x jumping, losers slumped, confetti, FINISH! banner sweeping to the top) plus the game's
// one result line under the banner once it has settled (clear of the winner sprites).
export function drawFinish(g, fx, flow, players, line) {
  if (!flow.carding) return;
  fx.drawFinishCard(g, flow.st.result, players);
  if (line && flow.st.cardT >= JUICE.CARD.bannerSec) text(g, line, 320, 62, { size: 13, align: 'center', color: PAL.text });
}

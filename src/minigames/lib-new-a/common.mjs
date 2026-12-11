// Shared flow + HUD for the new-a minigames (grounding-check, cache-eviction). Built on the juice kit.
// Pure: no timers, no globals, no Audio. All time comes from update(dt); all randomness from ctx.rng.
//
// Timing (raw game seconds, dt already includes ctx.speed):
//   countdown COUNT_SEC -> play (playSec, ends early on flow.end()) -> winner slow-mo SLOW_SEC -> finish card CARD_SEC.
//   Max total = COUNT_SEC + playSec + SLOW_SEC + CARD_SEC, so durationSec (D5) holds whatever the juice does.
// Determinism: the game simulation runs on the RAW sub-step; juice hit-stop is a visual freeze only (games keep
// "display" positions that stop updating while fx.hitStopActive). So results are bit-identical with juice on/off.
// ctx.juice === false builds a disabled kit (tests). The kit's one ctx.rng() call happens first, at create.
import { createJuice, JUICE, SEAT_COLORS, seatOf, seatColor } from '../lib-fx/juice.mjs';

export { JUICE, SEAT_COLORS, seatOf, seatColor };
export const PAL = {
  deep: '#0D0D24', bg: '#191930', navy: '#000091', blue: '#0000F2', peri: '#8585F9',
  text: '#E6E6EF', white: '#FAFAFF', gold: '#F5C542', red: '#F26D6D', green: '#6DF2A4',
  marble: '#C9C9DE', marbleDark: '#5E5E8A', stone: '#2A2A4E', stoneHi: '#3A3A66',
};
export const FONT_UI = '"Mona Sans","Helvetica Neue",Arial,sans-serif';
export const FONT_NUM = 'ui-monospace,Menlo,Consolas,monospace';
export const KEYS = ['left', 'right', 'up', 'down', 'a'];
export const STEP = 1 / 60;
export const COUNT_SEC = 1.8;
export const SLOW_SEC = JUICE.SLOWMO.sec;   // 0.6
export const CARD_SEC = JUICE.CARD.hold;    // 1.3
const NO_KEYS = Object.freeze({ left: false, right: false, up: false, down: false, a: false });

export function makeJuice(ctx) { return createJuice(ctx, { enabled: ctx.juice !== false }); }

function readHumans(ctx) {
  return ctx.players.map((p) => {
    if (p.cpu) return null;
    const down = {}, pressed = {};
    for (const k of KEYS) {
      down[k] = !!(ctx.input && ctx.input.down && ctx.input.down(p.index, k));
      pressed[k] = !!(ctx.input && ctx.input.pressed && ctx.input.pressed(p.index, k));
    }
    return { down, pressed };
  });
}

/**
 * game = { step(h, humans, flow), result() -> {ranking, winners}, idle?(h) }
 * flow.tempo is fx.last5(timeLeft) for the current play sub-step (1 or 1.25; a rule, also with juice off).
 * flow.end() = the deciding event (last elimination / time up): result is frozen, slow-mo, then the finish card.
 */
export function createFlow(ctx, fx, playSec, game) {
  const st = { phase: 'count', countT: 0, playT: 0, slowT: 0, cardT: 0, beat: -1, result: null };
  const sfx = (name) => { if (ctx.sfx) ctx.sfx(name); };
  const flow = {
    st, playSec, tempo: 1, simDt: 0,
    get time() { return st.playT; },
    get timeLeft() { return Math.max(0, playSec - st.playT); },
    get playing() { return st.phase === 'play'; },
    get over() { return st.phase === 'slow' || st.phase === 'card' || st.phase === 'done'; },
    end() {
      if (st.phase !== 'play') return;
      st.result = game.result();
      st.phase = 'slow';
      fx.slowmo();
    },
    update(dt) {
      if (st.phase === 'done') return st.result;
      const humans = readHumans(ctx);
      let rem = Math.max(0, Number(dt) || 0), first = true;
      while (rem > 1e-9 && st.phase !== 'done') {
        const h = Math.min(STEP, rem);
        rem -= h;
        flow.simDt = fx.update(h); // cosmetic only (idle animations); the rules run on the raw h
        tick(h, first ? humans : humans.map((x) => (x ? { down: x.down, pressed: NO_KEYS } : null)));
        first = false;
      }
      return st.phase === 'done' ? st.result : null;
    },
  };
  function tick(h, humans) {
    if (st.phase === 'count') {
      st.countT += h;
      const beat = Math.floor(st.countT / (COUNT_SEC / 3));
      if (beat !== st.beat && beat < 3) { st.beat = beat; sfx('menu_move'); }
      if (game.idle) game.idle(h);
      if (st.countT >= COUNT_SEC - 1e-9) { st.phase = 'play'; sfx('start'); }
      return;
    }
    if (st.phase === 'play') {
      st.playT += h;
      flow.tempo = fx.last5(flow.timeLeft);
      game.step(h, humans, flow);
      if (st.phase === 'play' && st.playT >= playSec - 1e-9) flow.end();
      return;
    }
    if (game.idle) game.idle(h);
    if (st.phase === 'slow') {
      st.slowT += h;
      if (st.slowT >= SLOW_SEC - 1e-9) { st.phase = 'card'; fx.finish(st.result); sfx('finish'); }
      return;
    }
    if (st.phase === 'card') {
      st.cardT += h;
      if (st.cardT >= CARD_SEC - 1e-9) st.phase = 'done';
    }
  }
  return flow;
}

// Rank by score desc (ties: secondary desc, then seat order). Winners = everyone tied with the best.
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

// ---------- drawing (reads state only, never ctx.rng) ----------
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
export function panel(g, x, y, w, h, fill = PAL.bg, edge = PAL.peri) { rect(g, x, y, w, h, edge); rect(g, x + 2, y + 2, w - 4, h - 4, fill); }
export function shortName(p, n = 9) { const s = String(p.name || p.id || ''); return s.length > n ? s.slice(0, n - 1) + '.' : s; }

// "P1" tag in the seat colour (label by p.seat ?? p.index, D2)
export function tag(g, p, x, y) {
  rect(g, x - 11, y - 9, 22, 11, PAL.deep);
  rect(g, x - 10, y - 8, 20, 9, seatColor(p));
  text(g, `P${seatOf(p) + 1}`, x, y - 1, { size: 8, align: 'center', color: PAL.deep, shadow: 0 });
}

export function drawTopBar(g, title, fx, flow) {
  rect(g, 0, 0, 640, 26, PAL.deep);
  rect(g, 0, 26, 640, 2, PAL.peri);
  text(g, title.toUpperCase(), 10, 18, { size: 12, color: PAL.peri });
  const ph = flow.st.phase;
  if (ph === 'card' || ph === 'done') return; // the finish card's FINISH! banner sits here
  fx.drawTimer(g, 320, 14, flow.playing ? flow.timeLeft : ph === 'count' ? flow.playSec : 0);
}

// 3-2-1-GO plus a one-line goal hint (readable in 1 s) during the countdown.
// hintY: top of the 30 px hint strip; a game passes a band free of characters (default sits mid-low).
export function drawCountdown(g, flow, hint, hintY = 236) {
  const st = flow.st;
  let label = null, k = 0;
  if (st.phase === 'count') {
    const per = COUNT_SEC / 3;
    const beat = Math.min(2, Math.floor(st.countT / per));
    label = String(3 - beat); k = (st.countT - beat * per) / per;
  } else if (st.phase === 'play' && st.playT < 0.7) { label = 'GO!'; k = st.playT / 0.7; }
  if (!label) return;
  if (st.phase === 'count') {
    g.globalAlpha = 0.35; rect(g, 0, 28, 640, 332, PAL.deep); g.globalAlpha = 1;
    if (hint) { panel(g, 120, hintY, 400, 30, PAL.navy, PAL.peri); text(g, hint, 320, hintY + 21, { size: 14, align: 'center' }); }
  }
  const size = Math.round(64 - Math.min(1, k * 3) * 16);
  text(g, label, 320, 200, { size, align: 'center', color: label === 'GO!' ? PAL.white : PAL.peri, shadow: 4, shadowColor: PAL.navy });
}

// cheap deterministic hash for decoration (never consumes ctx.rng)
export function hash(i) { let x = (i * 2654435761) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x >>> 8) / 16777216; }

// C1: the HD-2D backdrop (ctx.bg, 640x360) at (0,0), with an optional navy scrim (alpha `dim`) so play elements
// read on bright art. Returns false when there is no bg (tests, load failure): the caller draws its procedural
// backdrop instead. Draw-only: never touches state or rng.
export function drawBg(g, bg, dim = 0) {
  if (!bg) return false;
  g.drawImage(bg, 0, 0, 640, 360);
  if (dim > 0) { const a = g.globalAlpha; g.globalAlpha = a * dim; rect(g, 0, 0, 640, 360, PAL.deep); g.globalAlpha = a; }
  return true;
}

// Night-Olympus backdrop: banded sky, twinkling stars, moon, colonnade, stone ground from `horizon` down.
export function drawBackdrop(g, t, horizon = 96) {
  const bands = ['#0D0D24', '#101030', '#13133A', '#171744', '#1B1B4E'];
  const top = 28, bh = Math.ceil((horizon - top) / bands.length);
  bands.forEach((c, i) => rect(g, 0, top + i * bh, 640, bh + 1, c));
  for (let i = 0; i < 34; i++) {
    const sx = Math.floor(hash(i) * 640), sy = top + Math.floor(hash(i + 99) * (horizon - top - 30));
    const tw = Math.sin(t * 2 + i) > 0.6;
    rect(g, sx, sy, tw ? 2 : 1, tw ? 2 : 1, i % 5 === 0 ? PAL.peri : PAL.text);
  }
  rect(g, 566, 36, 16, 16, PAL.text); rect(g, 563, 40, 22, 8, PAL.text); rect(g, 571, 40, 5, 5, PAL.marble);
  rect(g, 0, horizon - 34, 640, 5, PAL.marbleDark);
  for (let x = 10; x < 640; x += 64) { rect(g, x + 20, horizon - 29, 10, 29, PAL.stoneHi); rect(g, x + 21, horizon - 29, 3, 29, '#4A4A7A'); }
  rect(g, 0, horizon, 640, 360 - horizon, PAL.stone);
  for (let y = horizon + 8; y < 360; y += 16) rect(g, 0, y, 640, 1, '#24244A');
}

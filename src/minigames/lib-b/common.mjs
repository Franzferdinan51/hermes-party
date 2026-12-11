import { outlineSprite, createJuice, JUICE } from '../lib-fx/juice.mjs';
// Shared helpers for mini-b minigames (jailbreak-dodge, gpu-heist, pair-programming,
// benchmark-shootout). Pure: no globals, no timers; all time comes from update(dt).
export { JUICE };

export const PAL = {
  bg: '#191930', deep: '#0D0D24', text: '#E6E6EF', white: '#FAFAFF',
  peri: '#8585F9', peri2: '#5C5CC8', blue: '#0000F2', navy: '#000091',
  gold: '#F5C542', red: '#F26D6D', green: '#6DF2A4',
  marble: '#BFC0DA', marbleD: '#8E90B8', stone: '#2A2A4E', stone2: '#34345E',
};
// Seat colours P1..P4 (P4 pink; gold is reserved for coins/stars). Look up by seatOf(p).
export const TAG = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
export const FONT = '"Mona Sans","Helvetica Neue",Arial';
export const MONO = 'ui-monospace,Menlo,Consolas,monospace';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Select-screen seat 0..3 of a player (labels/colours); falls back to the compact index. */
export const seatOf = (p) => (p && p.seat != null ? p.seat : (p && p.index) || 0);
export const tagColor = (p) => TAG[seatOf(p) % 4];

export function makeSfx(ctx) {
  return (name) => { if (ctx && typeof ctx.sfx === 'function') ctx.sfx(name); };
}

// Seeded helpers over ctx.rng
export function rng(ctx) {
  const r = typeof ctx.rng === 'function' ? ctx.rng : Math.random;
  const f = () => r();
  f.range = (a, b) => a + (b - a) * r();
  f.int = (a, b) => a + Math.floor((b - a + 1) * r());
  f.chance = (p) => r() < p;
  f.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  f.react = () => 0.15 + 0.2 * r(); // CPU reaction delay 150-350 ms
  return f;
}

// Read a human seat's controls for this update.
export function readHuman(ctx, p) {
  const inp = ctx.input || {};
  const d = (k) => !!(inp.down && inp.down(p.index, k));
  const pr = (k) => !!(inp.pressed && inp.pressed(p.index, k));
  return {
    left: d('left'), right: d('right'), up: d('up'), down: d('down'), a: d('a'),
    pLeft: pr('left'), pRight: pr('right'), pUp: pr('up'), pDown: pr('down'), pA: pr('a'),
  };
}

// 1v3: the solo is the only member of a size-1 team when every player has a team;
// otherwise the seat with the lowest index.
export function splitSolo(players) {
  const groups = {};
  for (const p of players) if (p.team) (groups[p.team] = groups[p.team] || []).push(p);
  const keys = Object.keys(groups);
  if (players.every((p) => p.team) && keys.length === 2) {
    const [k1, k2] = keys;
    if (groups[k1].length === 1) return { solo: groups[k1][0], team: groups[k2] };
    if (groups[k2].length === 1) return { solo: groups[k2][0], team: groups[k1] };
  }
  const sorted = players.slice().sort((a, b) => a.index - b.index);
  return { solo: sorted[0], team: sorted.slice(1) };
}

// 2v2: group by team 'A'/'B' when both present; else first half vs second half by index.
export function splitPairs(players) {
  const A = players.filter((p) => p.team === 'A');
  const B = players.filter((p) => p.team === 'B');
  if (A.length && B.length && A.length + B.length === players.length) return [A, B];
  const s = players.slice().sort((a, b) => a.index - b.index);
  const h = Math.ceil(s.length / 2);
  return [s.slice(0, h), s.slice(h)];
}

// Countdown 3-2-1-GO -> play (playSec) -> FINISH! hold -> done.
export function makeFlow(ctx, playSec, opts = {}) {
  const countSec = opts.countSec != null ? opts.countSec : 3;
  const holdSec = opts.holdSec != null ? opts.holdSec : 1.3;
  const sfx = makeSfx(ctx);
  let lastBeep = 4;
  const f = {
    phase: 'count', t: 0, left: playSec, playSec, sinceGo: -1, hold: 0, banner: '',
    get playing() { return f.phase === 'play'; },
    get done() { return f.phase === 'done'; },
    step(dt) {
      if (f.phase === 'count') {
        f.t += dt;
        const n = Math.ceil(countSec - f.t);
        if (n < lastBeep && n > 0) { lastBeep = n; sfx('menu_move'); }
        if (f.t >= countSec) { f.phase = 'play'; f.sinceGo = 0; sfx('start'); }
        return 0;
      }
      if (f.phase === 'play') {
        const use = Math.min(dt, f.left);
        f.sinceGo += dt; f.left -= use;
        return use;
      }
      if (f.phase === 'finish') { f.hold += dt; if (f.hold >= holdSec) f.phase = 'done'; }
      return 0;
    },
    timeUp() { return f.phase === 'play' && f.left <= 0; },
    finish(banner) {
      if (f.phase !== 'play' && f.phase !== 'count') return;
      f.phase = 'finish'; f.hold = 0; f.banner = banner || ''; sfx('finish');
    },
  };
  return f;
}

// ---------- drawing ----------
export function text(g, s, x, y, o = {}) {
  const size = o.size || 12;
  g.font = `${o.bold === false ? '' : 'bold '}${size}px ${o.mono ? MONO : FONT}`;
  g.textAlign = o.align || 'center';
  g.textBaseline = o.base || 'middle';
  if (o.shadow !== false) {
    g.fillStyle = o.shadowColor || PAL.deep;
    const d = Math.max(1, Math.round(size / 10));
    g.fillText(s, x + d, y + d);
  }
  g.fillStyle = o.color || PAL.text;
  g.fillText(s, x, y);
}

export function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

export function panel(g, x, y, w, h, fill = PAL.deep, edge = PAL.peri) {
  rect(g, x, y, w, h, edge);
  rect(g, x + 2, y + 2, w - 4, h - 4, fill);
}

function usable(img) {
  if (!img || typeof img !== 'object') return false;
  if (img.complete === false) return false;
  if (img.complete === true && img.naturalWidth === 0) return false;
  return true;
}

// Draw a character with feet at (x, y). st: {moving, air, t, flip, alpha, h}
export function drawChar(g, p, x, y, st = {}) {
  const h = st.h || 48;
  const frames = (p && p.frames) || [];
  const fi = st.air ? 3 : st.moving ? 1 + (Math.floor((st.t || 0) * 8) % 2) : 0;
  const img = frames[fi] || frames[0];
  g.save();
  if (st.alpha != null) g.globalAlpha = st.alpha;
  if (usable(img)) {
    const nw = img.naturalWidth || img.width || 100;
    const nh = img.naturalHeight || img.height || 100;
    const w = Math.round((h * nw) / nh);
    g.imageSmoothingEnabled = false;
    g.translate(Math.round(x), Math.round(y));
    if (st.flip) g.scale(-1, 1);
    if (!st.noOutline) outlineSprite(g, img, -Math.round(w / 2), -h, w, h, tagColor(p), 2);
    g.drawImage(img, -Math.round(w / 2), -h, w, h);
  } else {
    rect(g, x - 12, y - h + 8, 24, h - 8, tagColor(p));
    rect(g, x - 8, y - h + 14, 16, 8, PAL.deep);
  }
  g.restore();
}

export function shadow(g, x, y, w = 26) {
  g.save(); g.globalAlpha = 0.35;
  rect(g, x - w / 2, y - 2, w, 4, '#000');
  rect(g, x - w / 2 + 3, y - 3, w - 6, 6, '#000');
  g.restore();
}

// Small P# tag above head
export function headTag(g, p, x, y, extra) {
  const c = tagColor(p);
  const lbl = 'P' + (seatOf(p) + 1) + (extra || '');
  const w = 8 + lbl.length * 6;
  rect(g, x - w / 2, y - 11, w, 10, c);
  rect(g, x - 2, y - 1, 4, 3, c);
  text(g, lbl, x, y - 6, { size: 8, color: PAL.deep, shadow: false });
}

export function drawTimer(g, W, flow) {
  const secs = Math.max(0, Math.ceil(flow.phase === 'count' ? flow.playSec : flow.left));
  panel(g, W / 2 - 30, 4, 60, 22, PAL.deep, flow.left <= 5 && flow.playing ? PAL.red : PAL.peri);
  text(g, String(secs), W / 2, 15, { size: 14, mono: true, color: PAL.white });
}

export function drawFlowOverlay(g, W, H, flow, title, hint) {
  if (flow.phase === 'count') {
    g.save(); g.globalAlpha = 0.4; rect(g, 0, 0, W, H, PAL.deep); g.restore();
    const n = Math.max(1, Math.ceil(3 - flow.t));
    if (title) text(g, title, W / 2, H / 2 - 56, { size: 20, color: PAL.peri });
    if (hint) text(g, hint, W / 2, H / 2 + 46, { size: 11, color: PAL.text });
    text(g, String(n), W / 2, H / 2, { size: 48, mono: true, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.playing && flow.sinceGo < 0.7) {
    text(g, 'GO!', W / 2, H / 2, { size: 52, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.phase === 'finish' || flow.phase === 'done') {
    g.save(); g.globalAlpha = 0.45; rect(g, 0, 0, W, H, PAL.deep); g.restore();
    text(g, 'FINISH!', W / 2, H / 2 - 18, { size: 44, color: PAL.white, shadowColor: PAL.blue });
    if (flow.banner) {
      panel(g, W / 2 - 160, H / 2 + 14, 320, 26, PAL.navy, PAL.peri);
      text(g, flow.banner, W / 2, H / 2 + 27, { size: 12, color: PAL.white });
    }
  }
}

// Night sky with stars
export function drawBackdrop(g, W, H) {
  rect(g, 0, 0, W, H, PAL.bg);
  for (let i = 0; i < 40; i++) {
    const x = (i * 97) % W, y = (i * 53) % 60;
    rect(g, x, y, 2, 2, i % 3 ? '#3A3A6E' : PAL.peri);
  }
}

// Marble checker floor
export function drawFloor(g, x, y, w, h, tile = 32) {
  rect(g, x, y, w, h, PAL.stone);
  for (let ty = 0; ty < h; ty += tile) for (let tx = 0; tx < w; tx += tile) {
    if (((tx / tile) + (ty / tile)) % 2 === 0) rect(g, x + tx, y + ty, Math.min(tile, w - tx), Math.min(tile, h - ty), PAL.stone2);
  }
  rect(g, x, y, w, 2, PAL.peri2);
}

export function drawColumn(g, x, y, h) {
  rect(g, x - 10, y, 20, 6, PAL.marble);
  rect(g, x - 7, y + 6, 14, h - 12, PAL.marbleD);
  for (let i = -4; i <= 4; i += 4) rect(g, x + i, y + 6, 1, h - 12, PAL.marble);
  rect(g, x - 10, y + h - 6, 20, 6, PAL.marble);
}

// Stable sort of ids by score (desc unless asc), ties by seat index
export function rankBy(players, score, asc = false) {
  return players.slice().sort((a, b) => {
    const d = asc ? score(a) - score(b) : score(b) - score(a);
    return d !== 0 ? d : a.index - b.index;
  }).map((p) => p.id);
}

export function names(ps) { return ps.map((p) => p.name || ('P' + (seatOf(p) + 1))).join(' & '); }

// ---------- round 3: juice kit, HD-2D background, finish card ----------
// Juice kit for a mini-b game. The kit makes its one ctx.rng() call here, so create it before any other rng use.
// ctx.juice === false disables every cosmetic (results must not change: the sim runs in fixed STEP ticks, see below).
export function makeJuice(ctx) { return createJuice(ctx, { enabled: ctx.juice !== false }); }
export const STEP = 1 / 60;
const PRESS = ['pLeft', 'pRight', 'pUp', 'pDown', 'pA'];

/** C1: true when ctx.bg is a drawable image (null/missing/failed load -> procedural fallback). */
export function hasBg(ctx) { return !!(ctx && usable(ctx.bg)); }

/** C1: draw ctx.bg at (0,0) as the backdrop, else run the procedural fallback. Draw-only. */
export function drawBg(g, ctx, W, H, fallback) {
  if (hasBg(ctx)) { g.drawImage(ctx.bg, 0, 0, W, H); return true; }
  if (fallback) fallback();
  return false;
}

/** C2: translucent play-field overlay with a 2 px dark outline (readable on HD-2D art). */
export function veil(g, x, y, w, h, color, alpha = 0.6, outline = true) {
  const a = g.globalAlpha;
  if (outline) { g.globalAlpha = a * 0.85; rect(g, x - 2, y - 2, w + 4, 2, PAL.deep); rect(g, x - 2, y + h, w + 4, 2, PAL.deep);
    rect(g, x - 2, y, 2, h, PAL.deep); rect(g, x + w, y, 2, h, PAL.deep); }
  g.globalAlpha = a * alpha; rect(g, x, y, w, h, color);
  g.globalAlpha = a;
}

/** Character with feet at (x, y) through the kit (flash, squash, reactions, seat outline). st: {moving, air, t, flip, alpha, h, frame, stars} */
export function drawActor(g, fx, p, x, y, st = {}) {
  const fi = st.frame != null ? st.frame : st.air ? 3 : st.moving ? 1 + (Math.floor((st.t || 0) * 8) % 2) : 0;
  const a = g.globalAlpha;
  if (st.alpha != null) g.globalAlpha = a * st.alpha;
  fx.drawSprite(g, p, x, y, { frame: fi, flip: !!st.flip, size: st.h || 48, stars: !!st.stars });
  g.globalAlpha = a;
}

// Countdown 3-2-1-GO -> play -> FINISH! slow-mo (0.6 s raw) -> finish card (1.3 s) -> done.
// Clocks (juice kit, qa/fun/plan.md section 4; same pattern as lib-a createFlow):
//   flow clock = RAW dt: countdown, the play time limit, slow-mo and the finish card, so durationSec (D5) holds:
//     max total = countSec + playSec + 0.6 + 1.3 (+ one STEP per phase boundary).
//   sim clock = simDt = fx.update(raw): step(STEP, flow) runs in fixed STEP ticks paid from simDt. A hit-stop freezes
//     the play field; the frozen time is owed and paid back at x1.5 afterwards, and whatever is still owed when the raw
//     time limit hits is run at once. The game always gets the same steps in the same order, so CPU-only results are
//     identical with juice on or off and at any dt. Rules read the sim clock: flow.sinceGo, flow.left, flow.tempo.
//     The HUD timer shows the raw limit: flow.clockLeft.
// Human input is latched per seat once per update and handed to exactly one step: flow.human(p) inside step() returns
// readHuman()'s shape; a press made in a frame that runs 0 steps (hit-stop) waits for the next step, and a frame that
// runs several steps hands it to the first one only.
export function makeJuiceFlow(ctx, fx, playSec, opts = {}) {
  const countSec = opts.countSec != null ? opts.countSec : 3;
  const SLOW = JUICE.SLOWMO.sec, HOLD = JUICE.CARD.hold;
  const N = Math.round(playSec / STEP);   // sim steps in a full play phase
  let lastBeep = Math.ceil(countSec) + 1, steps = 0, acc = 0, debt = 0, pend = [], cur = [];
  const players = ctx.players || [];
  const latch = () => {
    pend = players.map((p, i) => {
      if (!p || p.cpu) return null;
      const now = readHuman(ctx, p), old = pend[i];
      if (old) for (const k of PRESS) now[k] = now[k] || old[k];
      return now;
    });
  };
  const take = () => {
    cur = pend;
    pend = pend.map((x) => { if (!x) return null; const y = { ...x }; for (const k of PRESS) y[k] = false; return y; });
  };
  const f = {
    phase: 'count', t: 0, playSec, countSec, rawPlayT: 0, endT: 0, result: null, banner: '', tempo: 1,
    get sinceGo() { return f.phase === 'count' ? -1 : steps * STEP; },          // sim clock (rules)
    get left() { return Math.max(0, playSec - steps * STEP); },                 // sim time left (rules)
    get clockLeft() { return f.phase === 'count' ? playSec : Math.max(0, playSec - f.rawPlayT); }, // raw (HUD)
    get playing() { return f.phase === 'play'; },
    get done() { return f.phase === 'done'; },
    get carding() { return f.phase === 'card' || f.phase === 'done'; },
    /** Call once per game update with the raw dt; step(STEP, flow) runs the sim. Returns the sim dt (animation). */
    update(dt, step) {
      if (f.phase === 'done') return 0;
      latch();
      let rem = Math.max(0, Number(dt) || 0), sim = 0;
      while (rem > 1e-9 && f.phase !== 'done') {
        const h = Math.min(STEP, rem);
        rem -= h;
        const s = fx.update(h);
        sim += s;
        tick(h, s, step);
      }
      return sim;
    },
    /** This step's controls of a human seat (readHuman() shape), or null for CPU seats. */
    human(p) { return cur[players.indexOf(p)] || null; },
    timeUp() { return f.phase === 'play' && steps >= N; },
    finish(result, banner) {
      if (f.phase !== 'play') return;
      f.phase = 'slow'; f.endT = 0; f.result = result; f.banner = banner || '';
      fx.slowmo(); fx.sfx('finish'); fx.shake(JUICE.SHAKE.finish);
    },
  };
  function tick(h, sim, step) {
    if (f.phase === 'count') {
      take();
      f.t += h;
      const n = Math.ceil(countSec - f.t - 1e-9);
      if (n < lastBeep && n > 0) { lastBeep = n; fx.sfx('menu_move', 'count'); }
      if (f.t >= countSec - 1e-9) { f.phase = 'play'; fx.sfx('start'); }
      return;
    }
    if (f.phase === 'play') {
      f.rawPlayT += h;
      debt += h - sim;                                      // time frozen by hit-stop is owed to the sim
      const pay = sim > 0 ? Math.min(debt, sim * 0.5) : 0;  // ... and paid back at x1.5
      debt -= pay;
      acc += sim + pay;
      const over = f.rawPlayT >= playSec - 1e-9;            // raw time limit: run every owed step now
      while ((over || acc >= STEP - 1e-9) && f.phase === 'play' && steps < N) {
        acc -= STEP;
        steps++;
        f.tempo = fx.last5(f.left);                         // a rule: x1.25 in the last 5 s (also with juice off)
        take();
        step(STEP, f);
      }
      return;
    }
    take();
    f.endT += h;
    if (f.phase === 'slow' && f.endT >= SLOW - 1e-9) { f.phase = 'card'; f.endT = 0; fx.finish(f.result); }
    else if (f.phase === 'card' && f.endT >= HOLD - 1e-9) f.phase = 'done';
  }
  return f;
}

/** Count (title, 1.5 s role banner, then hint), GO!, FINISH! during slow-mo, then the kit finish card with the
 *  result line at the top once the FINISH! banner has settled. roles: [{s, color}]
 *  lay (optional, count phase only) places the countdown in the game's empty bands so no character or name tag is
 *  covered: {titleX, titleY, numX, numY, numSize, x, y, w, lineH, size} (role panel box top-left x/y and width, line
 *  height, font size). */
export function drawJuiceFlow(g, W, H, flow, fx, players, title, hint, roles, lay = {}) {
  if (flow.phase === 'count') {
    const a = g.globalAlpha;
    g.globalAlpha = a * 0.45; rect(g, 0, 0, W, H, PAL.deep); g.globalAlpha = a;
    const n = Math.max(1, Math.ceil(flow.countSec - flow.t - 1e-9));
    const bw = lay.w || 500, bx = lay.x != null ? lay.x : W / 2 - bw / 2, by = lay.y != null ? lay.y : H / 2 + 34;
    const lh = lay.lineH || 22, fs = lay.size || 14;
    text(g, title, lay.titleX != null ? lay.titleX : W / 2, lay.titleY != null ? lay.titleY : H / 2 - 58, { size: 22, color: PAL.peri });
    if (roles && roles.length && flow.t < 1.5) {
      panel(g, bx, by, bw, 10 + roles.length * lh, PAL.navy, PAL.white);
      roles.forEach((ln, i) => text(g, ln.s, bx + bw / 2, by + 5 + lh / 2 + i * lh, { size: fs, color: ln.color || PAL.white }));
    } else if (hint) text(g, hint, bx + bw / 2, lay.y != null ? by + 5 + lh / 2 : H / 2 + 48, { size: 12, color: PAL.white });
    text(g, String(n), lay.numX != null ? lay.numX : W / 2, lay.numY != null ? lay.numY : H / 2, { size: lay.numSize || 52, mono: true, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.phase === 'play' && flow.sinceGo < 0.6) {
    text(g, 'GO!', W / 2, H / 2, { size: 52, color: PAL.white, shadowColor: PAL.blue });
  } else if (flow.phase === 'slow') {
    text(g, 'FINISH!', W / 2, H / 2 - 30, { size: 44, color: PAL.white, shadowColor: PAL.blue });
    if (flow.banner) { panel(g, W / 2 - 180, H / 2 + 2, 360, 26, PAL.navy, PAL.peri); text(g, flow.banner, W / 2, H / 2 + 15, { size: 12, color: PAL.white }); }
  } else if (flow.carding) {
    fx.drawFinishCard(g, flow.result, players);
    if (flow.banner && flow.endT >= JUICE.CARD.bannerSec) {
      panel(g, W / 2 - 190, 44, 380, 24, PAL.navy, PAL.peri);
      text(g, flow.banner, W / 2, 56, { size: 12, color: PAL.white });
    }
  }
}

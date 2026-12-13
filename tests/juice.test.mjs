// Juice kit tests (qa/fun/plan.md section 4): hit-stop budget, slow-mo duration, sfx throttle, particle cap,
// draw() never touches rng and never changes state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BY_ID, MINIGAMES } from '../src/minigames/registry.mjs';
import { createJuice, JUICE } from '../src/minigames/lib-fx/juice.mjs';

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IMG = { width: 100, height: 100 }; // no `complete` -> treated as a ready frame
function makeCtx(seed = 7) {
  const base = mulberry32(seed);
  const c = {
    width: 640, height: 360, speed: 1, sfxLog: [], rngCalls: 0,
    players: [0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i, cpu: true, team: null, index: i, frames: [IMG, IMG, IMG, IMG] })),
    sfx(name, o) { c.sfxLog.push(o ? [name, o.rate] : [name]); },
    rng() { c.rngCalls++; return base(); },
  };
  return c;
}
function makeG() {
  const g = { calls: 0, globalAlpha: 1 };
  for (const m of ['save', 'restore', 'translate', 'scale', 'rotate', 'fillRect', 'fillText', 'drawImage']) g[m] = () => { g.calls++; };
  return g;
}
const DT = 1 / 60;

function gameCtx(mod, n = mod.kind === 'duel' ? 2 : 4) {
  const ctx = makeCtx();
  ctx.players.length = n;
  for (const p of ctx.players) {
    p.seat = p.index;
    p.name = 'Dev ' + p.index;
    if (mod.kind === '1v3') p.team = p.index === 0 ? 'A' : 'B';
    if (mod.kind === '2v2') p.team = p.index < Math.ceil(n / 2) ? 'A' : 'B';
  }
  ctx.input = { down: () => false, pressed: () => false };
  return ctx;
}

// Drive the public game loops, including their shared countdown/finish and last-five clocks.
test('minigames: three ticks, one start/finish, only gameplay cues', () => {
  const { sfx } = JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url)));
  const allowed = new Set(['tick', 'start', 'finish', 'throw', 'power_shot', 'hit', 'wrong', 'coin_lose', 'jump', 'coin_one', 'coin_gain', 'coin_big', 'bonus']);
  for (const name of allowed) assert.ok(sfx[name], `Missing gameplay cue: ${name}`);
  for (const mod of MINIGAMES) {
    const ctx = gameCtx(mod);
    const game = mod.create(ctx);
    for (let i = 0; i < mod.durationSec * 60 + 2; i++) if (game.update(DT)) break;
    const log = ctx.sfxLog.map(([name]) => name);
    assert.deepEqual(log.slice(0, 4), ['tick', 'tick', 'tick', 'start'], mod.id);
    assert.deepEqual(log.filter(s => s === 'start' || s === 'finish'), ['start', 'finish'], mod.id);
    for (const name of log) assert.ok(allowed.has(name), `${mod.id}: ${name}`);
    game.dispose();
  }
});

// Record the actual countdown panels rather than matching individual games' hint text.
// The wide panel is the role/hint strip; the square one has wings extending 16px per side.
function checkCountdown(game, n, where) {
  const tags = [], seats = new Set(), bodies = [], panels = [], stack = [];
  let x = 0, y = 0, sx = 1, sy = 1, counting = false, beat, panel;
  const box = (cx, cy, w, h) => [x + cx * sx, y + cy * sy, Math.abs(w * sx) / 2, Math.abs(h * sy) / 2];
  const g = new Proxy({
    globalAlpha: 1,
    save() { stack.push([x, y, sx, sy]); },
    restore() { [x, y, sx, sy] = stack.pop(); },
    translate(dx, dy) { x += sx * dx; y += sy * dy; },
    scale(a, b) { sx *= a; sy *= b; },
    measureText: s => ({ width: String(s).length * 6 }),
    drawImage(img, dx, dy, w, h) {
      // All four frame sets have transparent gutters of at least 5% on each side.
      if (img === IMG) bodies.push(box(dx + w / 2, dy + h / 2, w * 0.9, h));
    },
    fillRect(dx, dy, w, h) {
      if (w === 640 && h === 360 && g.fillStyle === '#0D0D243B') counting = true;
    },
    beginPath() { panel = null; },
    roundRect(dx, dy, w, h) { panel = box(dx + w / 2, dy + h / 2, w, h); },
    stroke() { if (counting && panel) panels.push(panel); },
    fillText(s, dx, dy) {
      if (g.fillStyle === '#0D0D24') return;
      if (/^P[1-4]( YOU)?$/.test(s)) {
        seats.add(s[1]);
        tags.push(box(dx, dy, s.endsWith(' YOU') ? 58 : 26, 16));
      }
      if (counting && /^[123]$/.test(s)) beat = s;
    },
  }, { get: (obj, key) => obj[key] ?? (() => {}) });
  game.draw(g);
  assert.equal(bodies.length, n, where);
  assert.equal(seats.size, n, `${where}: missing seat tags`);
  assert.ok(beat, `${where}: missing countdown`);
  // Ignore the inset strokes and gloss; use the widest strip and largest disc.
  panels.sort((a, b) => b[2] - a[2]);
  const strip = panels.find(([, , w, h]) => w > h * 2);
  const disc = panels.find(([, , w, h]) => w === h);
  assert.ok(strip && disc, `${where}: missing hint or beat panel`);
  const [cx, cy, radius] = disc;
  const wings = [cx, cy, radius + 16, 10];
  for (const [a, b, u, v] of [...bodies, ...tags]) {
    for (const [l, t, w, h] of [strip, disc, wings]) {
      assert.ok(Math.abs(a - l) >= w + u || Math.abs(b - t) >= h + v,
        `${where}: ${beat} overlay at ${l},${t} covers ${a},${b}`);
    }
  }
}

test('countdown: shared-screen badges, roles and hints clear all seats in every game', () => {
  for (const mod of MINIGAMES) {
    for (const n of [2, 3, 4]) {
      const ctx = gameCtx(mod, n);
      for (const p of ctx.players) p.cpu = false;
      const game = mod.create(ctx);
      checkCountdown(game, n, `${mod.id} ×${n} entry`);
      // Team roles switch to controls after 1.5s; even the fastest countdown lasts 1.8s.
      for (let i = 0; i < 99; i++) game.update(DT);
      checkCountdown(game, n, `${mod.id} ×${n} hint`);
      game.dispose();
    }
  }
});

test('Round 9: all players stay clear of the countdown in each personal camera', () => {
  const ids = ['scroll-squirm', 'hexagon-olympus', 'domino-rush', 'hades-roulette',
    'ambrosia-conveyor', 'claw-of-zeus', 'chariot-hockey', 'chariot-coaster'];
  for (const id of ids) {
    const mod = BY_ID[id];
    const ctx = gameCtx(mod);
    for (const p of ctx.players) p.cpu = false;
    const game = mod.create(ctx);
    for (const p of ctx.players) {
      ctx.viewerSeat = p.seat;
      checkCountdown(game, ctx.players.length, `${id} P${p.seat + 1}`);
    }
    game.dispose();
  }
});

test('Olympus timer: inset urgency ring, last five warning and seat faces stay inside the score strip', () => {
  const ctx = makeCtx(), g = makeG(), rings = [], labels = [], faces = [];
  ctx.drawHead = (g, id, x, y, size) => faces.push({ id, x, y, size });
  g.beginPath = () => {}; g.stroke = () => {};
  g.arc = (x, y, r) => rings.push([x, y, r]);
  g.fillText = s => labels.push(s);
  const fx = createJuice(ctx);
  fx.last5(5); fx.update(0.075); fx.drawTimer(g, 320, 14, 4.925);
  assert.ok(rings.length > 0 && rings.every(([, y, r]) => y >= r && y + r <= 28));
  assert.ok(labels.includes('LAST 5!') && labels.includes('5'));
  assert.deepEqual(new Set(faces.map(f => f.id)), new Set(ctx.players.map(p => p.id)));
  for (const f of faces) assert.ok(f.y >= 0 && f.y + f.size <= 28 && (f.x + f.size < 278 || f.x > 362));
  labels.length = 0; fx.update(1); fx.drawTimer(g, 320, 14, 3.925);
  assert.ok(!labels.includes('LAST 5!') && labels.includes('4'));
});

test('timer portraits flank the clock even when a pair of local seats is off', () => {
  const ctx = makeCtx(), g = makeG(), faces = [];
  ctx.players = [ctx.players[0], ctx.players[3]];
  ctx.drawHead = (g, id, x) => faces.push({id, x});
  createJuice(ctx).drawTimer(g, 320, 14, 20);
  assert.ok(faces[0].x < 320 && faces[1].x > 320);
  assert.deepEqual(faces.map(f => f.id), ['p0', 'p3']);
});

test('countdown: winged ribbon keeps the supplied beat anchor for 3, 2, 1 and GO!', async () => {
  const { countdown } = await import('../src/minigames/lib-fx/olympus.mjs');
  for (const [i, beat] of ['3', '2', '1', 'GO!'].entries()) {
    const g = makeG(), points = [], labels = [];
    g.moveTo = g.lineTo = (x, y) => points.push([x, y]);
    g.fill = () => {}; g.roundRect = () => {};
    g.fillText = (s, x, y) => labels.push([s, x, y]);
    countdown(g, i + 0.1, 3, '', { numX: 84, numY: 143, numSize: 38 });
    assert.ok(labels.some(([s, x, y]) => s === beat && x === 84 && y === 144));
    assert.ok(points.some(([x]) => x < 63) && points.some(([x]) => x > 105), beat);
    assert.ok(points.every(([x, y]) => Math.abs(x - 84) <= 48 && Math.abs(y - 143) <= 21));
  }
});

test('finish: award ranked medals without inventing a tiebreaker for co-winners', () => {
  const ctx = makeCtx(), g = makeG(), fx = createJuice(ctx);
  const ranking = ctx.players.map(p => p.id), ranks = [];
  g.fillText = s => { if (/^\d(st|nd|rd|th)$/.test(s)) ranks.push(s); };
  for (const winners of [ranking.slice(0, 1), ranking.slice(0, 2)]) {
    const result = {ranking, winners}; ranks.length = 0;
    fx.finish(result); fx.update(0.5); fx.drawFinishCard(g, result);
    assert.deepEqual(ranks, ['1st', winners.length === 2 ? '1st' : '2nd', '3rd', '4th']);
  }
});

test('overlapping impact and score popups use separate rows without changing their origins', () => {
  const fx = createJuice(makeCtx()), g = makeG(), rows = [];
  g.translate = (x, y) => { if (x > 0) rows.push(y); };
  fx.pop('p0', 'STOMP!', 478, 198, '#FAFAFF', 18);
  fx.pop('p1', 'SPILL -5', 501, 198, '#F26D6D', 18);
  fx.drawOverlay(g);
  assert.equal(rows.length, 2);
  assert.ok(Math.abs(rows[0] - rows[1]) >= 18 * JUICE.POP.scaleFrom);
  fx.drawOverlay(g);
  assert.deepEqual(rows.slice(2), rows.slice(0, 2), 'draw must not feed offsets back into the simulation');
});

test('finish: long names in a four-way tie stay in their own seat columns', () => {
  const ctx = makeCtx(), fx = createJuice(ctx), g = makeG();
  const ids = ctx.players.map(p => p.id), result = { ranking: ids, winners: ids };
  const names = new Map();
  for (const p of ctx.players) p.name = 'Extra Long Display Name ' + p.index;
  g.fillText = (s, x, y, maxWidth) => {
    if (s.startsWith('Extra Long')) names.set(s, { x, maxWidth });
  };
  fx.finish(result);
  fx.update(0.5);
  fx.drawFinishCard(g, result);
  assert.equal(names.size, 4);
  let right = 0;
  for (const { x, maxWidth } of names.values()) {
    assert.ok(x - maxWidth / 2 > right, `name overlaps previous column at ${x}`);
    right = x + maxWidth / 2;
  }
  assert.ok(right < ctx.width);
});

test('hit-stop: 60/90/40 ms freezes sim, no stacking, total capped at 0.8 s per game', () => {
  const fx = createJuice(makeCtx());
  assert.equal(fx.hitStop(JUICE.HITSTOP_MS.hit), 60);
  let sim = 0, raw = 0;
  while (fx.hitStopActive) { sim += fx.update(DT); raw += DT; }
  assert.ok(Math.abs(raw - sim - 0.06) < 1e-9, `frozen sim time ${raw - sim}`);
  assert.equal(JUICE.HITSTOP_MS.ko, 90);
  assert.equal(JUICE.HITSTOP_MS.wrong, 40);
  // a second request while one is running extends to the larger one, it does not add
  const fx2 = createJuice(makeCtx());
  fx2.hitStop(60); assert.equal(fx2.hitStop(90), 30);
  assert.ok(Math.abs(fx2.hitStopUsed - 0.09) < 1e-9);
  // budget: 0.8 s of frozen time, then requests are skipped
  const fx3 = createJuice(makeCtx());
  let frozen = 0, granted = 0;
  for (let i = 0; i < 40; i++) {
    granted += fx3.hitStop(90);
    for (let k = 0; k < 12; k++) frozen += DT - fx3.update(DT);
  }
  assert.ok(Math.abs(fx3.hitStopUsed - JUICE.HITSTOP_BUDGET) < 1e-9, `used ${fx3.hitStopUsed}`);
  assert.ok(Math.abs(frozen - 0.8) < 1e-9, `frozen ${frozen}`);
  assert.ok(Math.abs(granted - 800) < 1e-6);
  assert.equal(fx3.hitStop(60), 0, 'over budget -> skipped');
  assert.equal(fx3.update(DT), DT, 'sim runs at full speed after the budget is spent');
});

test('winner slow-mo: x0.3 for exactly 0.6 s of game time, once per game', () => {
  const fx = createJuice(makeCtx());
  assert.equal(fx.slowmo(), true);
  assert.equal(fx.slowmo(), false, 'only once');
  let raw = 0, sim = 0;
  while (fx.slowmoActive) { raw += DT; sim += fx.update(DT); }
  assert.ok(Math.abs(raw - 0.6) < 1e-9, `slow-mo lasted ${raw}`);
  assert.ok(Math.abs(sim - 0.6 * 0.3) < 1e-9, `sim advanced ${sim}`);
  assert.equal(fx.update(DT), DT);
  // a big dt is split: 0.6 s slowed + the rest at full speed
  const fy = createJuice(makeCtx()); fy.slowmo();
  assert.ok(Math.abs(fy.update(1) - (0.18 + 0.4)) < 1e-9);
});

test('sfx throttle: same key + same player at most once per 80 ms; coin_gain pitch steps', () => {
  const ctx = makeCtx();
  const fx = createJuice(ctx);
  let played = 0;
  for (let i = 0; i < 60; i++) { if (fx.sfx('step', 'p0')) played++; fx.update(0.01); } // 0.6 s at 10 ms
  assert.ok(played >= 7 && played <= 8, `played ${played} in 0.6 s`);
  const times = [];
  const fy = createJuice(makeCtx());
  for (let i = 0; i < 100; i++) { if (fy.sfx('step', 'p0')) times.push(fy.t); fy.update(0.01); }
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 0.08 - 1e-9);
  // different player or different key is not throttled
  assert.equal(fx.sfx('step', 'p1'), true);
  assert.equal(fx.sfx('menu_ok', 'p0'), true);
  // coin_gain: +1 semitone per pickup within 0.6 s, reset after
  ctx.sfxLog.length = 0;
  for (let i = 0; i < 3; i++) { fx.sfx('coin_gain', 'p2'); fx.update(0.1); }
  fx.update(0.7); fx.sfx('coin_gain', 'p2');
  const rates = ctx.sfxLog.filter((e) => e[0] === 'coin_gain').map((e) => e[1]);
  assert.deepEqual(rates.map((r) => Math.round(12 * Math.log2(r))), [0, 1, 2, 0]);
});

test('particles: 6-10 per burst, 0.4 s life, hard cap 120 live', () => {
  const fx = createJuice(makeCtx());
  fx.burst(100, 100, '#8585F9');
  assert.ok(fx.particleCount >= 6 && fx.particleCount <= 10);
  for (let i = 0; i < 30; i++) fx.burst(100, 100, '#8585F9', 20);
  assert.equal(fx.particleCount, JUICE.PART.cap);
  assert.equal(JUICE.PART.cap, 120);
  fx.finish({ ranking: ['p0', 'p1', 'p2', 'p3'], winners: ['p0'] });
  assert.ok(fx.particleCount <= 120);
  for (let i = 0; i < 25; i++) fx.update(DT); // 0.416 s: burst particles gone, confetti (1.3 s) stays
  assert.equal(fx.particleCount, JUICE.CARD.confetti);
});

test('score pops merge within 0.25 s on the same player; size 14 / 18', () => {
  const fx = createJuice(makeCtx());
  fx.pop('p0', '+1', 10, 10); fx.update(0.1); fx.pop('p0', '+1', 10, 10); fx.update(0.1); fx.pop('p0', '+1', 10, 10);
  fx.pop('p1', '-2', 10, 10);
  const p = fx.pops;
  assert.equal(p.length, 2);
  assert.deepEqual([p[0].text, p[0].size], ['+3', 18]);
  assert.deepEqual([p[1].text, p[1].size], ['-2', 14]);
  for (let i = 0; i < 37; i++) fx.update(DT);
  assert.equal(fx.pops.length, 0, 'pops live 0.6 s');
});

test('R-J1: pop merge window is measured on the raw flow clock, not the hit-stop/slow-mo frozen clock', () => {
  // verifier repro (qa/fun-verify/repros.mjs `juice`): 0.30 s of game time apart across a 90 ms hit-stop -> two pops
  const fx = createJuice(makeCtx());
  fx.pop('p0', '+1', 10, 10); fx.hitStop(JUICE.HITSTOP_MS.ko); fx.update(0.30); fx.pop('p0', '+1', 10, 10);
  assert.ok(Math.abs(fx.t - 0.3) < 1e-9);
  assert.deepEqual(fx.pops.map((p) => p.text), ['+1', '+1']);
  // same thing in 60 Hz steps: the pop animation stays frozen during hit-stop, the merge window does not stretch
  const fy = createJuice(makeCtx());
  fy.pop('p0', '+1', 10, 10); fy.hitStop(JUICE.HITSTOP_MS.ko);
  for (let i = 0; i < 18; i++) fy.update(DT); // 0.30 s raw, 0.21 s sim
  assert.ok(Math.abs(fy.pops[0].age - (0.30 - 0.09)) < 1e-9, 'pop animation follows sim time');
  fy.pop('p0', '+1', 10, 10);
  assert.deepEqual(fy.pops.map((p) => p.text), ['+1', '+1']);
  // winner slow-mo (x0.3) does not stretch it either
  const fs = createJuice(makeCtx());
  fs.slowmo(); fs.pop('p1', '+2', 10, 10); fs.update(0.30); fs.pop('p1', '+2', 10, 10);
  assert.deepEqual(fs.pops.map((p) => p.text), ['+2', '+2']);
  // within 0.25 s of raw time they still merge across a hit-stop
  const fz = createJuice(makeCtx());
  fz.pop('p0', '+1', 10, 10); fz.hitStop(JUICE.HITSTOP_MS.ko); fz.update(0.20); fz.pop('p0', '+1', 10, 10);
  assert.deepEqual(fz.pops.map((p) => p.text), ['+2']);
});

test('last 5 s: tempo x1.25 at timeLeft <= 5, one tick each whole second', () => {
  const ctx = makeCtx();
  const fx = createJuice(ctx);
  const tempos = [];
  for (let left = 8; left > 0; left -= DT) { tempos.push(fx.last5(left)); fx.update(DT); }
  assert.equal(tempos[0], 1);
  assert.equal(tempos[tempos.length - 1], 1.25);
  assert.equal(ctx.sfxLog.filter((e) => e[0] === 'tick').length, 5);
  // the tempo is a rule: it holds even with juice disabled
  const off = createJuice(makeCtx(), { enabled: false });
  assert.equal(off.last5(4.5), 1.25);
});

test('crown: switching leaders plays bonus; disabled kit returns raw dt', () => {
  const ctx = makeCtx();
  const fx = createJuice(ctx);
  fx.crown('p0'); fx.crown('p0'); fx.crown('p1');
  assert.equal(ctx.sfxLog.filter((e) => e[0] === 'bonus').length, 1);
  const off = createJuice(makeCtx(), { enabled: false });
  off.hitStop(90); off.slowmo();
  assert.equal(off.update(DT), DT);
});

test('rng: one ctx.rng() call at create; draw makes zero rng calls and never changes state', () => {
  const run = (drawOn) => {
    const ctx = makeCtx(11);
    const fx = createJuice(ctx);
    assert.equal(ctx.rngCalls, 1, 'exactly one rng call at create');
    const g = makeG();
    const realRandom = Math.random;
    const trace = [];
    for (let i = 0; i < 600; i++) {
      if (i % 40 === 0) { fx.shake(0.45); fx.hitStop(60); fx.burst(320, 180, '#F26D6D'); fx.pop('p' + (i % 4), '+1', 100, 100); fx.flash('p1'); fx.squash('p2', 'land'); fx.reaction('p3', i % 80 ? 'ko' : 'stun'); }
      fx.last5(10 - i * DT); fx.crown('p' + (Math.floor(i / 90) % 4));
      if (i === 500) fx.slowmo();
      if (i === 560) fx.finish({ ranking: ['p0', 'p1', 'p2', 'p3'], winners: ['p0'] });
      trace.push(fx.update(DT), fx.offset.x, fx.offset.y, fx.particleCount, fx.pops.length);
      if (drawOn) {
        const before = ctx.rngCalls;
        Math.random = () => { throw new Error('Math.random in draw'); };
        try {
          fx.beginWorld(g);
          for (const p of ctx.players) fx.drawSprite(g, p, 100 + p.index * 100, 300, { frame: 1 });
          fx.drawCrown(g, 100, 240);
          fx.endWorld(g);
          fx.drawTimer(g, 600, 20, 10 - i * DT);
          fx.drawOverlay(g);
          if (i >= 560) fx.drawFinishCard(g, { ranking: ['p0', 'p1', 'p2', 'p3'], winners: ['p0'] }, ctx.players);
        } finally { Math.random = realRandom; }
        assert.equal(ctx.rngCalls, before, `draw called ctx.rng at tick ${i}`);
      }
    }
    if (drawOn) assert.ok(g.calls > 0);
    return { trace, rngCalls: ctx.rngCalls };
  };
  const on = run(true), off = run(false);
  assert.equal(on.rngCalls, 1);
  assert.deepEqual(on.trace, off.trace, 'drawing changes kit state');
});

test('hit-stop + slow-mo overlap: total sim time does not depend on how dt is split into frames', () => {
  const run = (chunks) => {
    const fx = createJuice(makeCtx());
    fx.hitStop(90); fx.slowmo();
    return Number(chunks.reduce((v, dt) => v + fx.update(dt), 0).toFixed(6));
  };
  // 0.09 frozen, then 0.6 s at x0.3, then 0.31 s normal = 0.18 + 0.31 = 0.49
  const want = 0.49;
  assert.equal(run([1]), want);
  assert.equal(run([0.09, 0.51, 0.4]), want);
  assert.equal(run(Array(60).fill(1 / 60)), want);
  assert.equal(run([0.03, 0.2, 0.17, 0.6]), want);
});

test('numbers match plan section 4', () => {
  assert.equal(JUICE.SHAKE.decay, 1.6); assert.equal(JUICE.SHAKE.maxPx, 6);
  assert.deepEqual([JUICE.SHAKE.hit, JUICE.SHAKE.ko, JUICE.SHAKE.finish, JUICE.SHAKE.big], [0.25, 0.45, 0.3, 0.15]);
  assert.deepEqual([JUICE.POP.rise, JUICE.POP.life, JUICE.POP.fade, JUICE.POP.scaleFrom, JUICE.POP.merge], [24, 0.6, 0.2, 1.6, 0.25]);
  assert.deepEqual([JUICE.PART.vMin, JUICE.PART.vMax, JUICE.PART.gravity, JUICE.PART.life], [60, 140, 400, 0.4]);
  assert.deepEqual(JUICE.SQUASH.land, [1.15, 0.85, 0.08]); assert.deepEqual(JUICE.SQUASH.jump, [0.9, 1.1, 0.06]);
  assert.deepEqual([JUICE.SLOWMO.scale, JUICE.SLOWMO.sec, JUICE.SLOWMO.flashAlpha], [0.3, 0.6, 0.25]);
  assert.deepEqual([JUICE.CROWN.w, JUICE.CROWN.h, JUICE.CROWN.pop], [7, 5, 1.4]);
  assert.deepEqual([JUICE.CARD.hold, JUICE.CARD.scale, JUICE.CARD.confetti], [1.3, 2, 40]);
  // shake offsets are integers and within 6 px
  const fx = createJuice(makeCtx());
  fx.shake(1);
  for (let i = 0; i < 60; i++) {
    fx.update(DT);
    const { x, y } = fx.offset;
    assert.ok(Number.isInteger(x) && Number.isInteger(y) && Math.abs(x) <= 6 && Math.abs(y) <= 6);
  }
});

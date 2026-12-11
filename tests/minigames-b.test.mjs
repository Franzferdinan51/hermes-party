// mini-b minigame tests: jailbreak-dodge (1v3), gpu-heist (1v3), pair-programming (2v2),
// benchmark-shootout (battle). Run: node --test tests/minigames-b.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = (process.env.MINI_B_IDS || 'jailbreak-dodge,gpu-heist,pair-programming,benchmark-shootout').split(',');
const KIND = { 'jailbreak-dodge': '1v3', 'gpu-heist': '1v3', 'pair-programming': '2v2', 'benchmark-shootout': 'battle' };

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Minimal fake 2D context: every method a no-op, records call count.
function fakeG() {
  const calls = { n: 0 };
  const g = new Proxy({ calls }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      return () => { calls.n++; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return g;
}

function makePlayers(n, teams) {
  const ps = [];
  for (let i = 0; i < n; i++) {
    ps.push({ id: 'p' + i, name: 'Dev' + i, cpu: true, team: teams ? teams[i] : null, index: i,
      frames: [{}, {}, {}, {}] });
  }
  return ps;
}

function run(mod, seed, players, opts = {}) {
  const sfxLog = [];
  const ctx = {
    width: 640, height: 360, players,
    input: { down: () => false, pressed: () => false },
    sfx: (n) => sfxLog.push(n), rng: mulberry32(seed), speed: 1,
  };
  const game = mod.create(ctx);
  const g = fakeG();
  const dt = opts.dt || 1 / 60;
  let t = 0, res = null;
  while (t < 60) {
    res = game.update(dt);
    game.draw(g);
    t += dt;
    if (res) break;
  }
  game.dispose();
  return { res, t, sfxLog, drawCalls: g.calls.n };
}

function checkResult(mod, out, players) {
  const ids = players.map((p) => p.id);
  assert.ok(out.res, `${mod.id}: no result before 60 s cap`);
  assert.ok(out.t <= mod.durationSec + 1e-6, `${mod.id}: took ${out.t.toFixed(2)} s > durationSec ${mod.durationSec}`);
  const r = out.res.ranking;
  assert.equal(r.length, ids.length, `${mod.id}: ranking length`);
  assert.deepEqual([...r].sort(), [...ids].sort(), `${mod.id}: ranking must be a permutation`);
  assert.ok(Array.isArray(out.res.winners) && out.res.winners.length > 0, `${mod.id}: winners non-empty`);
  for (const w of out.res.winners) assert.ok(ids.includes(w), `${mod.id}: winner ${w} not a player`);
  assert.ok(out.sfxLog.includes('start') && out.sfxLog.includes('finish'), `${mod.id}: start/finish sfx`);
  assert.ok(out.drawCalls > 0, `${mod.id}: draw issued calls`);
}

const mods = {};
for (const id of IDS) mods[id] = (await import(`../src/minigames/${id}.mjs`)).default;

for (const id of IDS) {
  const mod = mods[id];

  test(`${id}: contract fields`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, KIND[id]);
    for (const k of ['title', 'rules', 'controls']) assert.equal(typeof mod[k], 'string');
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 35);
    assert.equal(typeof mod.create, 'function');
  });

  test(`${id}: 4 CPUs x 50 seeds finish with valid result, deterministic, varied`, () => {
    const sigs = [];
    for (let seed = 1; seed <= 50; seed++) {
      const ps = makePlayers(4);
      const a = run(mod, seed, ps);
      checkResult(mod, a, ps);
      const b = run(mod, seed, makePlayers(4));
      assert.deepEqual(b.res, a.res, `${id}: seed ${seed} not deterministic`);
      sigs.push(JSON.stringify(a.res));
    }
    assert.ok(new Set(sigs.slice(0, 10)).size > 1, `${id}: 10 seeds all identical`);
  });

  test(`${id}: 2 players`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const ps = makePlayers(2);
      checkResult(mod, run(mod, seed, ps), ps);
    }
  });

  test(`${id}: 3 players`, () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ps = makePlayers(3);
      checkResult(mod, run(mod, seed, ps), ps);
    }
  });
}

// ---- team variants ----
const SOLO_LAYOUTS = [
  ['A', 'B', 'B', 'B'], ['B', 'A', 'B', 'B'], ['B', 'B', 'A', 'B'], ['B', 'B', 'B', 'A'],
];
for (const id of IDS.filter((i) => KIND[i] === '1v3')) {
  const mod = mods[id];
  test(`${id}: 1v3 team layouts (solo in every seat) x 50 seeds`, () => {
    let soloWins = 0, teamWins = 0;
    for (const layout of SOLO_LAYOUTS) {
      const soloId = 'p' + layout.indexOf('A');
      const teamIds = layout.map((t, i) => (t === 'B' ? 'p' + i : null)).filter(Boolean);
      for (let seed = 1; seed <= 50; seed++) {
        const ps = makePlayers(4, layout);
        const out = run(mod, seed, ps);
        checkResult(mod, out, ps);
        const w = [...out.res.winners].sort();
        if (w.length === 1) {
          assert.deepEqual(w, [soloId], `${id}: single winner must be the solo`);
          assert.equal(out.res.ranking[0], soloId, `${id}: solo win -> solo ranked first`);
          soloWins++;
        } else {
          assert.deepEqual(w, [...teamIds].sort(), `${id}: team win -> all three win`);
          assert.equal(out.res.ranking[3], soloId, `${id}: team win -> solo ranked last`);
          teamWins++;
        }
      }
    }
    // CPU balance: both sides must be able to win
    assert.ok(soloWins > 0 && teamWins > 0, `${id}: soloWins=${soloWins} teamWins=${teamWins}`);
  });
}

const PAIR_LAYOUTS = [['A', 'A', 'B', 'B'], ['A', 'B', 'A', 'B'], ['B', 'A', 'A', 'B']];
for (const id of IDS.filter((i) => KIND[i] === '2v2')) {
  const mod = mods[id];
  test(`${id}: 2v2 team layouts x 50 seeds`, () => {
    for (const layout of PAIR_LAYOUTS) {
      const A = layout.map((t, i) => (t === 'A' ? 'p' + i : null)).filter(Boolean).sort();
      const B = layout.map((t, i) => (t === 'B' ? 'p' + i : null)).filter(Boolean).sort();
      for (let seed = 1; seed <= 50; seed++) {
        const ps = makePlayers(4, layout);
        const out = run(mod, seed, ps);
        checkResult(mod, out, ps);
        const w = [...out.res.winners].sort();
        assert.ok(JSON.stringify(w) === JSON.stringify(A) || JSON.stringify(w) === JSON.stringify(B),
          `${id}: winners must be exactly one team, got ${w}`);
        assert.deepEqual([...out.res.ranking.slice(0, 2)].sort(), w, `${id}: winning team ranked first`);
      }
    }
  });
}

for (const id of IDS.filter((i) => KIND[i] === 'battle')) {
  const mod = mods[id];
  test(`${id}: battle gives full ranking with a single winner`, () => {
    const firsts = new Set();
    for (let seed = 1; seed <= 50; seed++) {
      const ps = makePlayers(4);
      const out = run(mod, seed, ps);
      checkResult(mod, out, ps);
      assert.deepEqual(out.res.winners, [out.res.ranking[0]], `${id}: winner = ranking[0]`);
      firsts.add(out.res.ranking[0]);
    }
    assert.ok(firsts.size > 1, `${id}: same player always first`);
  });
}

// Human seat smoke: P1 human holding nothing must still finish (others CPU).
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: idle human seat still finishes`, () => {
    const ps = makePlayers(4, KIND[id] === '1v3' ? ['A', 'B', 'B', 'B'] : KIND[id] === '2v2' ? ['A', 'A', 'B', 'B'] : null);
    ps[0].cpu = false;
    checkResult(mod, run(mod, 3, ps), ps);
  });
}

// ---- D6: draw(g) never consumes ctx.rng and never changes the outcome ----
function runDraw(mod, seed, players, drawEvery) {
  const sfxLog = [];
  const base = mulberry32(seed);
  let inDraw = false, drawRng = 0;
  const ctx = {
    width: 640, height: 360, players,
    input: { down: () => false, pressed: () => false },
    sfx: (n) => sfxLog.push(n), rng: () => { if (inDraw) drawRng++; return base(); }, speed: 1,
  };
  const game = mod.create(ctx);
  const g = fakeG();
  let res = null, ticks = 0;
  while (!res && ticks < 3600) {
    res = game.update(1 / 60);
    if (drawEvery && ticks % drawEvery === 0) { inDraw = true; game.draw(g); game.draw(g); inDraw = false; }
    ticks++;
  }
  game.dispose();
  return { res, ticks, sfxLog, drawRng };
}

const TEAMS = { '1v3': ['A', 'B', 'B', 'B'], '2v2': ['A', 'A', 'B', 'B'], battle: null };
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: D6 draw on vs off gives the same result over 20 seeds, draw uses no rng`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const mk = () => makePlayers(4, TEAMS[KIND[id]]);
      const on = runDraw(mod, seed, mk(), 1), off = runDraw(mod, seed, mk(), 0), some = runDraw(mod, seed, mk(), 7);
      assert.equal(on.drawRng, 0, `${id}: seed ${seed} draw() called ctx.rng ${on.drawRng} times`);
      assert.deepEqual(off.res, on.res, `${id}: seed ${seed} result depends on draw`);
      assert.deepEqual(some.res, on.res, `${id}: seed ${seed} result depends on draw cadence`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${seed} finish tick depends on draw`);
      assert.deepEqual(off.sfxLog, on.sfxLog, `${id}: seed ${seed} sfx depend on draw`);
    }
  });
}

// ---- round 3: juice is cosmetic: ctx.juice === false gives the same result, finish tick and draw has no rng ----
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: juice on vs off gives the same result over 20 seeds (CPU-only)`, () => {
    const go = (seed, juice) => {
      const ctx = { width: 640, height: 360, players: makePlayers(4, TEAMS[KIND[id]]), input: { down: () => false, pressed: () => false },
        sfx() {}, rng: mulberry32(seed), speed: 1, juice };
      const game = mod.create(ctx);
      let res = null, ticks = 0;
      while (!res && ticks < 3600) { res = game.update(1 / 60); ticks++; }
      return { res, ticks };
    };
    for (let seed = 1; seed <= 20; seed++) {
      const on = go(seed, true), off = go(seed, false);
      assert.deepEqual(off.res, on.res, `${id}: seed ${seed} result depends on juice`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${seed} finish tick depends on juice`);
    }
  });
}

// ---- C1: ctx.bg is drawn at (0,0) when present and never changes the result ----
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: ctx.bg drawn as the backdrop, same result with and without it`, () => {
    const bg = { complete: true, naturalWidth: 640, naturalHeight: 360, width: 640, height: 360 };
    const go = (withBg) => {
      let first = null;
      const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : k === 'drawImage'
        ? (img, x, y) => { if (first === null) first = { img, x, y }; } : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
      const ctx = { width: 640, height: 360, players: makePlayers(4, TEAMS[KIND[id]]), input: { down: () => false, pressed: () => false },
        sfx() {}, rng: mulberry32(9), speed: 1, bg: withBg ? bg : null };
      const game = mod.create(ctx);
      let res = null, ticks = 0;
      while (!res && ticks < 3600) { res = game.update(1 / 60); if (ticks % 10 === 0) game.draw(g); ticks++; }
      return { res, first };
    };
    const a = go(true), b = go(false);
    assert.deepEqual(a.res, b.res);
    assert.ok(a.first && a.first.img === bg && a.first.x === 0 && a.first.y === 0, `${id}: ctx.bg is not the first image drawn at (0,0)`);
  });
}

// ---- D5: the result arrives at or before durationSec (countdown + play + FINISH hold) ----
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: D5 result by durationSec over 50 seeds (dt 1/60 and speed-8 dt)`, () => {
    let worst = 0;
    for (let seed = 1; seed <= 50; seed++) {
      for (const dt of [1 / 60, 8 / 60]) {
        const ps = makePlayers(4, TEAMS[KIND[id]]);
        const out = run(mod, seed, ps, { dt });
        checkResult(mod, out, ps);
        worst = Math.max(worst, out.t);
      }
    }
    assert.ok(worst <= mod.durationSec, `${id}: worst ${worst.toFixed(2)} s > ${mod.durationSec}`);
  });
}

// Recording 2D context: logs fillRect colours, fillText strings and drawImage x positions in order.
function recG() {
  const log = [];
  const g = { log, fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1, lineWidth: 1,
    imageSmoothingEnabled: true, measureText: (s) => ({ width: String(s).length * 6 }), createLinearGradient: () => ({ addColorStop() {} }) };
  for (const m of ['strokeRect', 'clearRect', 'strokeText', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'rect', 'fill', 'stroke',
    'save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'clip']) g[m] = () => {};
  g.fillRect = (x, y, w, h) => log.push({ op: 'rect', c: String(g.fillStyle).toUpperCase(), x, y, w, h });
  g.fillText = (s, x, y) => log.push({ op: 'text', s: String(s), c: String(g.fillStyle).toUpperCase(), x, y });
  g.drawImage = (img, x, y) => log.push({ op: 'img', x, y });
  return g;
}
const GOLD = '#F5C542', PINK = '#F28DC8';
// Round 3: gold is allowed only on reward draws (D3: coins, stars, gold tokens): the golden H100 token card/glow,
// its bank particles and pops; benchmark-shootout's leader crown (1x1 px) and BENCHMAXXED pop. Nothing else.
const GOLD_OK = {
  'gpu-heist': (e) => (e.op === 'rect' && ((e.w === 20 && e.h === 14) || (e.w === 30 && e.h === 22) || (e.w === 2 && e.h === 2)))
    || (e.op === 'text' && /^(GOLDEN H100!|x3!|\+\d+)$/.test(e.s)),
  'benchmark-shootout': (e) => (e.op === 'rect' && e.w === 1 && e.h === 1) || (e.op === 'text' && /^BENCHMAXXED/.test(e.s))
    || (e.op === 'rect' && e.w === 2 && e.h === 2),
};

// ---- D2/D3: labels and colours by p.seat (fallback p.index), P4 pink, no gold ----
// Seats 1..3 on compact indices 0..2 (seat 0 OFF). Shared lib-b headTag() is shell scope, so the label check
// covers the labels the module draws itself (INJECTOR/GUARD/key-owner/winner banner).
const OWN_LABEL = {
  'jailbreak-dodge': /^INJECTOR P2$/, 'gpu-heist': /^GUARD P2 /, 'pair-programming': /^P[234]$/, 'benchmark-shootout': null,
};
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: D2/D3 labels and colours by seat (P4 pink), no gold`, () => {
    const layout = { '1v3': ['A', 'B', 'B'], '2v2': ['A', 'A', 'B'], battle: null }[KIND[id]];
    const players = makePlayers(3, layout);
    players.forEach((p, i) => { p.seat = i + 1; p.name = ''; });
    const ctx = { width: 640, height: 360, players, input: { down: () => false, pressed: () => false }, sfx() {}, rng: mulberry32(5), speed: 1 };
    const game = mod.create(ctx);
    const g = recG();
    let res = null;
    for (let k = 0; k < 60 * 40 && !res; k++) { res = game.update(1 / 60); if (k % 20 === 0) game.draw(g); }
    game.draw(g);
    game.dispose();
    const cols = new Set(g.log.map((e) => e.c));
    // gpu-heist draws no seat colour of its own (only via lib-b headTag/drawChar, shell scope)
    if (id !== 'gpu-heist') assert.ok(cols.has(PINK), `${id}: seat 3 (P4) colour ${PINK} never drawn`);
    const badGold = g.log.filter((e) => e.c === GOLD && !(GOLD_OK[id] && GOLD_OK[id](e)));
    assert.equal(badGold.length, 0, `${id}: gold drawn outside rewards ${JSON.stringify(badGold.slice(0, 3))}`);
    const texts = g.log.filter((e) => e.op === 'text').map((e) => e.s);
    if (OWN_LABEL[id]) {
      assert.ok(texts.some((s) => OWN_LABEL[id].test(s)), `${id}: no seat-based label ${OWN_LABEL[id]} in ${[...new Set(texts)].slice(0, 20)}`);
      assert.ok(!texts.some((s) => /^(INJECTOR |GUARD )P1\b/.test(s)), `${id}: label uses compact index, not seat`);
    }
    if (id === 'pair-programming') assert.ok(texts.includes('P4'), 'pair-programming: seat 3 key owner shown as P4');
  });
}

// ---- R2-3: benchmark-shootout per-shot error, running total and place never overlap ----
test('benchmark-shootout: error, total and place columns stay apart (worst case MISS 99.9 / 999.9)', () => {
  const mod = mods['benchmark-shootout'];
  if (!mod) return;
  const players = makePlayers(2, null).map((p, i) => ({ ...p, cpu: false, seat: i * 3 })); // humans who never stop: MISS
  const ctx = { width: 640, height: 360, players, input: { down: () => false, pressed: () => false }, sfx() {}, rng: mulberry32(7), speed: 1 };
  const game = mod.create(ctx);
  const log = [];
  const g = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'fillText') return (s, x, y) => log.push({ s: String(s), x, y, align: t.textAlign, font: t.font });
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const size = (e) => +/(\d+)px/.exec(e.font)[1];
  const mono = (s, e) => s.length * 0.62 * size(e); // monospace glyph ~0.6 em, rounded up
  let res = null, sawReveal = false;
  for (let k = 0; k < 60 * 40 && !res; k++) {
    res = game.update(1 / 60);
    log.length = 0; game.draw(g);
    const errs = log.filter((e) => /^(MISS |OVER |±)\d/.test(e.s));
    if (!errs.length) continue;
    sawReveal = true;
    for (const err of errs) {
      assert.equal(err.align, 'left');
      const row = log.filter((e) => Math.abs(e.y - err.y) < 0.5 && e !== err);
      const total = row.find((e) => /^\d+\.\d$/.test(e.s));
      const place = row.find((e) => /^(1st|2nd|3rd|4th)$/.test(e.s));
      assert.ok(total && total.align === 'right', 'total drawn right-aligned on the same row');
      const errRight = err.x + Math.max(mono('MISS 99.9', err), mono('OVER 100', err), mono('±180.0', err));
      const totalLeft = total.x - mono('999.9', total);
      assert.ok(errRight + 4 <= totalLeft, `error ends ${errRight.toFixed(1)} >= total starts ${totalLeft.toFixed(1)}`);
      assert.ok(err.x >= 120 + 360 + 4, 'error starts right of the bar track');
      if (place) assert.ok(total.x + 4 <= place.x - 3 * 0.62 * size(place), 'place clear of the total');
      assert.ok((place ?? total).x <= 640, 'inside the screen');
    }
  }
  game.dispose();
  assert.ok(res, 'finished');
  assert.ok(sawReveal, 'reveal rows drawn');
});

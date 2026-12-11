// mini-a minigames: contract tests (4 CPU seats, 2 seats, determinism, draw smoke).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = ['token-rush', 'context-overflow', 'rate-limit-dash', 'merge-conflict'];
const SEEDS = 50;
const CAP = 60;
const DT = 1 / 60;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Minimal fake 2D context: every method a no-op, counts calls.
function fakeG() {
  const calls = { drawImage: 0, total: 0 };
  const noop = () => {};
  const g = {
    calls,
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    lineWidth: 1, imageSmoothingEnabled: true,
    measureText: (s) => ({ width: String(s).length * 6 }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  for (const m of ['fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'beginPath', 'closePath', 'moveTo',
    'lineTo', 'arc', 'rect', 'fill', 'stroke', 'save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'clip']) {
    g[m] = () => { calls.total++; };
  }
  g.drawImage = () => { calls.drawImage++; calls.total++; };
  return g;
}

function makeCtx(seed, n, sfxLog) {
  const frames = [{ id: 'idle' }, { id: 'walkA' }, { id: 'walkB' }, { id: 'jump' }];
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Dev ${i}`, cpu: true, team: null, index: i, frames }));
  return {
    width: 640, height: 360, players,
    input: { down: () => false, pressed: () => false },
    sfx: (name) => sfxLog && sfxLog.push(name),
    rng: mulberry32(seed), speed: 1,
  };
}

function run(mod, seed, n = 4, opts = {}) {
  const sfx = [];
  const ctx = makeCtx(seed, n, sfx);
  const inst = mod.create(ctx);
  const g = fakeG();
  let t = 0, res = null, frames = 0;
  while (t < CAP) {
    res = inst.update(opts.dt || DT);
    t += opts.dt || DT;
    if (frames++ % 6 === 0) inst.draw(g);
    if (res) break;
  }
  inst.draw(g);
  inst.dispose();
  return { res, t, ids: ctx.players.map((p) => p.id), sfx, g };
}

function checkResult(mod, r) {
  assert.ok(r.res, `${mod.id}: no result before ${CAP}s`);
  assert.deepEqual(Object.keys(r.res).sort(), ['ranking', 'winners'], `${mod.id}: result has extra/missing keys`);
  assert.ok(r.t <= mod.durationSec + 1e-6, `${mod.id}: finished at ${r.t.toFixed(2)}s > durationSec ${mod.durationSec}`);
  assert.deepEqual([...r.res.ranking].sort(), [...r.ids].sort(), `${mod.id}: ranking not a permutation`);
  assert.ok(Array.isArray(r.res.winners) && r.res.winners.length > 0, `${mod.id}: winners empty`);
  for (const w of r.res.winners) assert.ok(r.ids.includes(w), `${mod.id}: unknown winner ${w}`);
  assert.equal(r.res.ranking[0], r.res.winners[0], `${mod.id}: first-ranked is not a winner`);
}

for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;

  test(`${id}: module shape matches the contract`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, '4way');
    for (const k of ['title', 'rules', 'controls']) assert.equal(typeof mod[k], 'string');
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 40);
    assert.equal(typeof mod.create, 'function');
  });

  test(`${id}: 4 CPUs finish on their own, ${SEEDS} seeds, deterministic`, () => {
    const keys = new Set();
    for (let s = 1; s <= SEEDS; s++) {
      const a = run(mod, s);
      checkResult(mod, a);
      if (s <= 10) {
        const b = run(mod, s);
        assert.deepEqual(b.res, a.res, `${id}: seed ${s} not deterministic`);
        assert.deepEqual(b.sfx, a.sfx, `${id}: seed ${s} sfx not deterministic`);
        keys.add(JSON.stringify(a.res));
      }
      assert.ok(a.sfx.includes('start') && a.sfx.includes('finish'), `${id}: start/finish sfx missing`);
      assert.ok(a.sfx.indexOf('start') < a.sfx.indexOf('finish'));
      assert.ok(a.g.calls.drawImage > 0, `${id}: sprites never drawn`);
    }
    assert.ok(keys.size > 1, `${id}: 10 seeds gave identical results`);
  });

  test(`${id}: 2 players, and large dt (speed 8) still finish`, () => {
    for (let s = 1; s <= 10; s++) {
      checkResult(mod, run(mod, s, 2));
      checkResult(mod, run(mod, s, 4, { dt: 8 / 60 }));
    }
  });

  test(`${id}: same seed with speed-8 dt equals small dt (sub-stepped)`, () => {
    // Sub-stepping makes the simulation independent of frame size when dt is a multiple of 1/60.
    const a = run(mod, 3, 4, { dt: 1 / 60 }).res;
    const b = run(mod, 3, 4, { dt: 4 / 60 }).res;
    assert.deepEqual(a, b);
  });
}

// ---- D6: draw(g) never consumes ctx.rng and never changes the outcome ----
function runDraw(mod, seed, drawEvery, n = 4) {
  const sfx = [];
  const ctx = makeCtx(seed, n, sfx);
  const base = ctx.rng;
  let inDraw = false, drawRng = 0;
  ctx.rng = () => { if (inDraw) drawRng++; return base(); };
  const inst = mod.create(ctx);
  const g = fakeG();
  let res = null, ticks = 0;
  while (!res && ticks < CAP / DT) {
    res = inst.update(DT);
    if (drawEvery && ticks % drawEvery === 0) { inDraw = true; inst.draw(g); inst.draw(g); inDraw = false; }
    ticks++;
  }
  inst.dispose();
  return { res, ticks, sfx, drawRng };
}

for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;
  test(`${id}: D6 draw on vs off gives the same result over 20 seeds, draw uses no rng`, () => {
    for (let s = 1; s <= 20; s++) {
      const on = runDraw(mod, s, 1), off = runDraw(mod, s, 0), some = runDraw(mod, s, 7);
      assert.equal(on.drawRng, 0, `${id}: seed ${s} draw() called ctx.rng ${on.drawRng} times`);
      assert.deepEqual(off.res, on.res, `${id}: seed ${s} result depends on draw`);
      assert.deepEqual(some.res, on.res, `${id}: seed ${s} result depends on draw cadence`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${s} finish tick depends on draw`);
      assert.deepEqual(off.sfx, on.sfx, `${id}: seed ${s} sfx depend on draw`);
    }
  });
}

// ---- D5: the result arrives at or before durationSec over 50 seeds, also at speed-8 dt ----
for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;
  test(`${id}: D5 result by durationSec over 50 seeds (dt 1/60 and speed-8 dt)`, () => {
    for (let s = 1; s <= SEEDS; s++) for (const dt of [DT, 8 / 60]) checkResult(mod, run(mod, s, 4, { dt }));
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

// ---- D2/D3: colours by p.seat (fallback p.index), P4 pink, no gold outside coins/tokens ----
// Seats 1..3 on compact indices 0..2 (seat 0 OFF): the shared lib-a tag() still colours by index (shell scope),
// so with indices 0..2 any gold or pink seen here comes from the module itself.
for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;
  test(`${id}: D2/D3 seat colours (P4 pink by seat), gold only for coin tokens`, () => {
    const ctx = makeCtx(5, 3);
    ctx.players.forEach((p, i) => { p.seat = i + 1; });
    const inst = mod.create(ctx);
    const g = recG();
    for (let k = 0; k < 60 * 12; k++) { inst.update(DT); if (k % 30 === 0) inst.draw(g); }
    inst.dispose();
    const cols = new Set(g.log.map((e) => e.c));
    assert.ok(cols.has(PINK), `${id}: seat 3 (P4) colour ${PINK} never drawn`);
    if (id !== 'token-rush') assert.ok(!cols.has(GOLD), `${id}: gold drawn outside rewards`);
  });
}

// ---- rate-limit-dash: runners in one lane stay readable ----
test('rate-limit-dash: four runners in the same lane are spread apart, tags drawn after all sprites', async () => {
  const mod = (await import('../src/minigames/rate-limit-dash.mjs')).default;
  const ctx = makeCtx(7, 4);
  ctx.players.forEach((p) => { p.cpu = false; });
  ctx.input = { down: () => false, pressed: (i, k) => k === 'down' }; // everybody piles into the bottom lane
  const inst = mod.create(ctx);
  for (let k = 0; k < 60 * 2.8; k++) inst.update(DT);
  const g = recG();
  inst.draw(g);
  inst.dispose();
  const imgs = g.log.map((e, i) => ({ ...e, i })).filter((e) => e.op === 'img');
  assert.equal(imgs.length, 4, 'four runner sprites drawn');
  const xs = imgs.map((e) => e.x).sort((a, b) => a - b);
  assert.equal(new Set(imgs.map((e) => e.y)).size, 1, 'all four in one lane (same feet y)');
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] - xs[k - 1] >= 29, `sprites ${xs} overlap by more than 21 px`);
  const tags = g.log.map((e, i) => ({ ...e, i })).filter((e) => e.op === 'text' && /^P[1-4]$/.test(e.s));
  assert.deepEqual(tags.map((t) => t.s).sort(), ['P1', 'P2', 'P3', 'P4']);
  const tx = tags.map((t) => t.x).sort((a, b) => a - b);
  for (let k = 1; k < tx.length; k++) assert.ok(tx[k] - tx[k - 1] >= 22, `tags ${tx} overlap (tag is 22 px wide)`);
  assert.ok(Math.min(...tags.map((t) => t.i)) > Math.max(...imgs.map((e) => e.i)), 'a sprite is drawn over a tag');
});

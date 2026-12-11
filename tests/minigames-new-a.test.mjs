// new-a minigames (grounding-check, cache-eviction): contract, D5 duration, D6 draw on/off, juice on/off, 2-4 seats.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = ['grounding-check', 'cache-eviction'];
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

// Recording 2D context: every method a no-op; logs fill colours, text and drawImage calls.
function fakeG() {
  const log = [];
  const calls = { drawImage: 0 };
  const noop = () => {};
  const g = {
    log, calls, fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    lineWidth: 1, imageSmoothingEnabled: true, globalCompositeOperation: 'source-over',
    measureText: (s) => ({ width: String(s).length * 6 }),
    createLinearGradient: () => ({ addColorStop: noop }),
  };
  for (const m of ['strokeRect', 'clearRect', 'strokeText', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'rect',
    'stroke', 'save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'clip']) g[m] = noop;
  g.fill = () => log.push({ op: 'fill', c: String(g.fillStyle).toUpperCase() });
  g.fillRect = (x, y, w, h) => log.push({ op: 'rect', c: String(g.fillStyle).toUpperCase(), x, y, w, h });
  g.fillText = (s, x, y) => log.push({ op: 'text', s: String(s), c: String(g.fillStyle).toUpperCase(), x, y });
  g.drawImage = () => { calls.drawImage++; };
  return g;
}

function makeCtx(seed, n, o = {}) {
  const frames = [{ id: 'idle' }, { id: 'walkA' }, { id: 'walkB' }, { id: 'jump' }];
  const sfx = [];
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Dev ${i}`, cpu: true, team: null, index: i, frames }));
  const ctx = {
    width: 640, height: 360, players, input: { down: () => false, pressed: () => false },
    sfx: (name) => sfx.push(name), rng: mulberry32(seed), speed: o.speed || 1,
  };
  if (o.juice === false) ctx.juice = false;
  return { ctx, sfx };
}

// drawEvery: 0 = never draw, k = draw twice every k updates. Counts ctx.rng / Math.random calls made inside draw().
function run(mod, seed, o = {}) {
  const n = o.n || 4, dt = o.dt || DT, drawEvery = o.drawEvery ?? 6;
  const { ctx, sfx } = makeCtx(seed, n, o);
  const base = ctx.rng;
  let inDraw = false, drawRng = 0;
  ctx.rng = () => { if (inDraw) drawRng++; return base(); };
  const inst = mod.create(ctx);
  const g = fakeG();
  const mr = Math.random;
  let t = 0, res = null, ticks = 0;
  try {
    Math.random = () => { if (inDraw) drawRng++; return mr(); };
    while (!res && t < CAP) {
      res = inst.update(dt);
      t += dt;
      if (drawEvery && ticks % drawEvery === 0) { inDraw = true; inst.draw(g); inst.draw(g); inDraw = false; }
      ticks++;
    }
    inDraw = true; inst.draw(g); inDraw = false;
  } finally { Math.random = mr; }
  inst.dispose();
  return { res, t, ticks, sfx, g, drawRng, ids: ctx.players.map((p) => p.id) };
}

function checkResult(mod, r, label = '') {
  const id = `${mod.id}${label}`;
  assert.ok(r.res, `${id}: no result before ${CAP}s`);
  assert.deepEqual(Object.keys(r.res).sort(), ['ranking', 'winners'], `${id}: result keys`);
  assert.ok(r.t <= mod.durationSec + 1e-6, `${id}: finished at ${r.t.toFixed(2)}s > durationSec ${mod.durationSec}`);
  assert.deepEqual([...r.res.ranking].sort(), [...r.ids].sort(), `${id}: ranking not a permutation`);
  assert.ok(r.res.winners.length > 0, `${id}: winners empty`);
  for (const w of r.res.winners) assert.ok(r.ids.includes(w), `${id}: unknown winner ${w}`);
  assert.equal(r.res.ranking[0], r.res.winners[0], `${id}: first-ranked is not a winner`);
}

for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;

  test(`${id}: module shape matches the contract`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, '4way');
    for (const k of ['title', 'rules', 'controls']) assert.ok(typeof mod[k] === 'string' && mod[k].length > 0);
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 30);
    assert.equal(typeof mod.create, 'function');
    const inst = mod.create(makeCtx(1, 4).ctx);
    for (const k of ['update', 'draw', 'dispose']) assert.equal(typeof inst[k], 'function');
  });

  test(`${id}: D5 4 CPUs finish by durationSec, ${SEEDS} seeds at speed 1 and speed 8`, () => {
    const keys = new Set();
    for (let s = 1; s <= SEEDS; s++) {
      const a = run(mod, s);
      checkResult(mod, a, ` seed ${s} speed 1`);
      const b = run(mod, s, { dt: 8 / 60, speed: 8 });
      checkResult(mod, b, ` seed ${s} speed 8`);
      assert.deepEqual(b.res, a.res, `${id}: seed ${s} speed-8 dt changes the result (sub-stepping)`);
      assert.ok(a.sfx.indexOf('start') >= 0 && a.sfx.indexOf('start') < a.sfx.indexOf('finish'), `${id}: start/finish sfx`);
      assert.ok(a.g.calls.drawImage > 0, `${id}: sprites never drawn`);
      keys.add(JSON.stringify(a.res));
    }
    assert.ok(keys.size > 3, `${id}: results barely vary over seeds (${keys.size})`);
  });

  test(`${id}: 2, 3 and 4 players all finish with a valid result`, () => {
    for (const n of [2, 3, 4]) for (let s = 1; s <= 10; s++) checkResult(mod, run(mod, s, { n }), ` n=${n} seed ${s}`);
  });

  test(`${id}: D6 draw on vs off -> same result over 20 seeds; draw uses no rng`, () => {
    for (let s = 1; s <= 20; s++) {
      const on = run(mod, s, { drawEvery: 1 }), off = run(mod, s, { drawEvery: 0 }), some = run(mod, s, { drawEvery: 7 });
      assert.equal(on.drawRng, 0, `${id}: seed ${s} draw() used rng ${on.drawRng} times`);
      assert.deepEqual(off.res, on.res, `${id}: seed ${s} result depends on draw`);
      assert.deepEqual(some.res, on.res, `${id}: seed ${s} result depends on draw cadence`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${s} finish tick depends on draw`);
      assert.deepEqual(off.sfx, on.sfx, `${id}: seed ${s} sfx depend on draw`);
    }
  });

  test(`${id}: juice on vs off -> same result over 20 seeds (juice is cosmetic)`, () => {
    for (let s = 1; s <= 20; s++) {
      const on = run(mod, s), off = run(mod, s, { juice: false });
      assert.deepEqual(off.res, on.res, `${id}: seed ${s} result depends on juice`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${s} finish time depends on juice`);
    }
  });

  test(`${id}: seat colours by p.seat (P4 pink), juice kit visibly used`, () => {
    // Seats 1..3 on compact indices 0..2. A survival game may end before the last 5 s, so look over seeds 5..14.
    const POPS = id === 'cache-eviction' ? /^(EVICTED!|SHOVED!|KO!)$/ : /^[+-]\d+$/;
    const seen = { last5: false, pops: false };
    for (let s = 5; s < 15; s++) {
      const { ctx } = makeCtx(s, 3);
      ctx.players.forEach((p, i) => { p.seat = i + 1; });
      const inst = mod.create(ctx);
      const g = fakeG();
      for (let k = 0; k < 60 * 30 && !inst.update(DT); k++) if (k % 5 === 0) inst.draw(g);
      inst.draw(g);
      const cols = new Set(g.log.map((e) => e.c));
      const texts = new Set(g.log.filter((e) => e.op === 'text').map((e) => e.s));
      assert.ok(cols.has('#F28DC8'), `${id}: seed ${s} seat 3 (P4) pink never drawn`);
      assert.ok(texts.has('P4') && !texts.has('P1'), `${id}: seed ${s} tags do not follow p.seat`);
      assert.ok(texts.has('FINISH!'), `${id}: seed ${s} juice finish card not drawn`);
      seen.last5 ||= texts.has('LAST 5!');
      seen.pops ||= [...texts].some((x) => POPS.test(x));
    }
    assert.ok(seen.last5, `${id}: juice LAST 5! banner never drawn over 10 seeds`);
    assert.ok(seen.pops, `${id}: no juice pops drawn over 10 seeds`);
  });
}

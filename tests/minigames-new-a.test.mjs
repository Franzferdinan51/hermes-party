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
  if (o.bg) ctx.bg = o.bg;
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

// Scripted humans: rng returns `values` in order (then 0.01); keys go in per tick.
function humanRig(n, values = []) {
  let k = 0;
  const pressed = new Set(), down = new Set();
  const frames = [{ id: 'idle' }, { id: 'walkA' }, { id: 'walkB' }, { id: 'jump' }];
  const players = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Dev ${i}`, cpu: false, team: null, index: i, frames }));
  const ctx = {
    width: 640, height: 360, players, speed: 1, sfx: () => {}, rng: () => values[k++] ?? 0.01,
    input: { pressed: (i, key) => pressed.has(`${i}:${key}`), down: (i, key) => down.has(`${i}:${key}`) },
  };
  return { ctx, pressed, down, rngCalls: () => k };
}
function ticks(inst, rig, count, keys = []) {
  for (let t = 0; t < count; t++) {
    if (t === 0) for (const key of keys) rig.pressed.add(key);
    inst.update(DT);
    rig.pressed.clear();
  }
}

{
  const mod = (await import('../src/minigames/grounding-check.mjs')).default;
  // rng: juice seed, spawn well 5 (255,232), FACT, not fooled x n, then the tie flip.
  // P1 starts on well 5, P2 on 6 (hops left), P3 on 1 (hops down). Orb is up at play 0.60..1.50 s.
  const setup = (n, tie) => {
    const rig = humanRig(n, [0.01, 0.44, 0.5, ...Array(n).fill(0.8), tie]);
    const inst = mod.create(rig.ctx);
    ticks(inst, rig, 115);                                           // count-in + 0.12 s
    ticks(inst, rig, 11, n > 2 ? ['1:left', '2:down'] : ['1:left']); // everyone gathers at well 5
    ticks(inst, rig, 23);                                            // orb is up
    return { rig, inst };
  };
  const scores = (inst) => {
    const g = fakeG(); inst.draw(g);
    return g.log.filter((e) => e.op === 'text' && e.y === 49 && /^\d+$/.test(e.s)).sort((a, b) => a.x - b.x).map((e) => +e.s);
  };

  test('grounding-check R-A1: two players stamp one orb on the same tick -> scores sum to the orb value', () => {
    for (const [tie, winner] of [[0.01, 0], [0.99, 1]]) {
      const { rig, inst } = setup(2, tie);
      assert.deepEqual(scores(inst), [0, 0]);
      const before = rig.rngCalls();
      ticks(inst, rig, 1, ['0:a', '1:a']);
      assert.equal(rig.rngCalls(), before + 1, 'exact tie draws one seeded coin flip in update');
      const sc = scores(inst);
      assert.equal(sc[0] + sc[1], 1, `tie ${tie}: one FACT orb paid ${sc}`);
      assert.equal(sc[winner], 1, `tie ${tie}: coin flip, not seat order, picks the scorer (${sc})`);
    }
  });

  test('grounding-check R-A1: the earliest stamp start wins over a later same-tick stamp', () => {
    // P2 hops left and buffers A mid-hop; it lands and stamps on the same tick P1 presses A. P1 is seat 0 and
    // the coin would favour P1, so only the earlier start can make P2 the scorer.
    const rig = humanRig(2, [0.01, 0.44, 0.5, 0.8, 0.8, 0.01]);
    const inst = mod.create(rig.ctx);
    ticks(inst, rig, 108 + 42);                 // orb up (play 0.70 s)
    ticks(inst, rig, 2, ['1:left']);
    ticks(inst, rig, 7, ['1:a']);               // buffered during the hop
    assert.deepEqual(scores(inst), [0, 0], 'P2 still hopping');
    ticks(inst, rig, 1, ['0:a']);               // P2 lands + stamps, P1 stamps
    assert.deepEqual(scores(inst), [0, 1]);
  });

  test('grounding-check R-A1: losers on one well get one STOLEN! label, never stacked', () => {
    const { rig, inst } = setup(3, 0.5);
    ticks(inst, rig, 1, ['0:a', '1:a', '2:a']);
    const sc = scores(inst);
    assert.equal(sc.reduce((a, b) => a + b, 0), 1, `3 stamps on one orb paid ${sc}`);
    ticks(inst, rig, 3);
    const g = fakeG(); inst.draw(g);
    const stolen = g.log.filter((e) => e.op === 'text' && e.s === 'STOLEN!' && e.c === '#E6E6EF');
    assert.equal(stolen.length, 1, `STOLEN! drawn ${stolen.length}x`);
  });

  test('grounding-check R-A1: a red-orb race halves one player and shows one DODGED! for the other', () => {
    // same inputs as qa/fun-verify/round1/edge-probes.mjs (two humans, both on the red orb's well, same tick)
    const rig = humanRig(2);
    const vals = [.01, .44, .5, .8, .8, .52, .5, .8, .8, .44, .1, .8, .8, .92];
    let draws = 0, rnd = 97141; // after the listed values, the same LCG the verifier's probe uses
    rig.ctx.rng = () => { rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0; return vals[draws++] ?? rnd / 4294967296; };
    const inst = mod.create(rig.ctx);
    ticks(inst, rig, 144); ticks(inst, rig, 1, ['0:a']);
    ticks(inst, rig, 40); ticks(inst, rig, 1, ['1:a']);
    assert.deepEqual(scores(inst), [1, 1]);
    ticks(inst, rig, 1, ['1:left']); ticks(inst, rig, 34); // one press: P2 hops from well 6 onto the red orb's well 5
    ticks(inst, rig, 1, ['0:a', '1:a']);
    const sc = scores(inst);
    assert.equal(sc[0] + sc[1], 1, `exactly one player halved: ${sc}`);
    ticks(inst, rig, 3);
    const g = fakeG(); inst.draw(g);
    const label = (s) => g.log.filter((e) => e.op === 'text' && e.s === s && e.c !== '#0D0D24').length;
    assert.equal(label('HALVED!'), 1, 'one HALVED!');
    assert.equal(label('DODGED!'), 1, 'one DODGED! for the player who escaped the halving');
    assert.equal(label('STOLEN!'), 0, 'a red orb is not stolen');
  });
}

{
  const mod = (await import('../src/minigames/cache-eviction.mjs')).default;
  // P1 stands on tile (1,2), P2 on (6,2); both humans, idle. Dash 0.2 s at 300 px/s = 60 px.
  const pos = (inst) => { const g = fakeG(); inst.draw(g); const t = g.log.find((e) => e.op === 'text' && e.s === 'P1'); return [t.x, t.y]; };
  const dash = (held) => {
    const rig = humanRig(2);
    const inst = mod.create(rig.ctx);
    ticks(inst, rig, 114);
    const a = pos(inst);
    for (const k of held) rig.down.add(`0:${k}`);
    ticks(inst, rig, 1, ['0:a']);
    rig.down.clear();
    ticks(inst, rig, 12);
    const b = pos(inst);
    return [b[0] - a[0], b[1] - a[1]];
  };

  test('cache-eviction R-A2: dash follows the held input vector (pure vertical keeps x)', () => {
    // direction is exact; distance is 12-13 sub-steps of 5 px (float end of the 0.2 s dash)
    const near = (v, want, label) => assert.ok(want === 0 ? v === 0 : Math.abs(v - want) <= 6, `${label}: ${v} vs ${want}`);
    let [dx, dy] = dash(['up']); near(dx, 0, 'up dx'); near(dy, -60, 'up dy');
    [dx, dy] = dash(['down']); near(dx, 0, 'down dx'); near(dy, 60, 'down dy');
    [dx, dy] = dash(['left']); near(dx, -60, 'left dx'); near(dy, 0, 'left dy');
    [dx, dy] = dash(['right']); near(dx, 60, 'right dx'); near(dy, 0, 'right dy');
    [dx, dy] = dash(['down', 'left']); near(dx, -42, 'down-left dx'); near(dy, 42, 'down-left dy');
    [dx, dy] = dash([]); near(dx, 60, 'no input -> last facing (right) dx'); near(dy, 0, 'no input dy');
    // cancelling keys are held input with a zero vector: no dash, never the last-facing fallback
    [dx, dy] = dash(['up', 'down']); near(dx, 0, 'up+down dx'); near(dy, 0, 'up+down dy');
    [dx, dy] = dash(['left', 'right']); near(dx, 0, 'left+right dx'); near(dy, 0, 'left+right dy');
    [dx, dy] = dash(['up', 'left', 'right']); near(dx, 0, 'up+left+right dx'); near(dy, -60, 'up+left+right dy');
  });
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

  test(`${id}: C1 ctx.bg is drawn and never changes the result over 20 seeds`, () => {
    const BG = { width: 640, height: 360 };
    for (let s = 1; s <= 20; s++) {
      const off = run(mod, s), on = run(mod, s, { bg: BG });
      assert.deepEqual(on.res, off.res, `${id}: seed ${s} result depends on ctx.bg`);
      assert.equal(on.ticks, off.ticks, `${id}: seed ${s} finish tick depends on ctx.bg`);
      assert.deepEqual(on.sfx, off.sfx, `${id}: seed ${s} sfx depend on ctx.bg`);
      assert.equal(on.drawRng, 0, `${id}: seed ${s} draw() with bg used rng`);
      assert.ok(on.g.calls.drawImage > off.g.calls.drawImage, `${id}: seed ${s} bg never drawn`);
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

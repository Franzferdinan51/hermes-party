// new-duel minigames: gradient-descent (N5) and tug-of-weights (N6). Contract, 2 and 3-4 players, ties,
// skill rules (overfit bust, alternation slip), durationSec over 50 seeds at speed 1 and 8, draw/juice on-off determinism.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = ['gradient-descent', 'tug-of-weights'];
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

function fakeG() {
  const calls = { drawImage: 0, total: 0 };
  const g = {
    calls, fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1,
    lineWidth: 1, imageSmoothingEnabled: true, globalCompositeOperation: 'source-over',
    measureText: (s) => ({ width: String(s).length * 6 }),
  };
  for (const m of ['fillRect', 'strokeRect', 'clearRect', 'fillText', 'strokeText', 'beginPath', 'closePath', 'moveTo',
    'lineTo', 'arc', 'rect', 'fill', 'stroke', 'save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'clip']) {
    g[m] = () => { calls.total++; };
  }
  g.drawImage = () => { calls.drawImage++; calls.total++; };
  return g;
}

// script(i, frame) -> { down:Set, pressed:Set } for human seats; cpu = which seats are CPU.
function makeCtx(seed, n, o = {}) {
  const frames = [{ id: 'idle' }, { id: 'walkA' }, { id: 'walkB' }, { id: 'jump' }];
  const players = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, name: `Dev ${i}`, cpu: o.humans ? !o.humans.includes(i) : true, team: null, index: i, frames,
  }));
  const base = mulberry32(seed);
  let rngCalls = 0;
  const cur = { frame: 0 };
  const sfx = [];
  const ctx = {
    width: 640, height: 360, players, speed: 1, juice: o.juice, bg: o.bg,
    rng: () => { rngCalls++; return base(); },
    sfx: (name) => sfx.push(name),
    input: {
      down: (i, k) => !!(o.script && o.script(i, cur.frame).down?.includes(k)),
      pressed: (i, k) => !!(o.script && o.script(i, cur.frame).pressed?.includes(k)),
    },
  };
  return { ctx, sfx, cur, get rngCalls() { return rngCalls; } };
}

function run(mod, seed, n = 2, o = {}) {
  const dt = o.dt || DT;
  const h = makeCtx(seed, n, o);
  const inst = mod.create(h.ctx);
  const g = fakeG();
  let t = 0, res = null;
  while (t < 60 && !res) {
    res = inst.update(dt);
    t += dt; h.cur.frame++;
    if (o.draw !== false && h.cur.frame % 3 === 0) {
      const before = h.rngCalls;
      inst.draw(g);
      assert.equal(h.rngCalls, before, `${mod.id}: draw() called ctx.rng`);
    }
  }
  if (o.draw !== false) inst.draw(g);
  inst.dispose();
  return { res, t, ids: h.ctx.players.map((p) => p.id), sfx: h.sfx, g, state: inst.state };
}

function checkResult(mod, r, label) {
  assert.ok(r.res, `${mod.id} ${label}: no result`);
  assert.deepEqual(Object.keys(r.res).sort(), ['ranking', 'winners']);
  assert.ok(r.t <= mod.durationSec + 1e-6, `${mod.id} ${label}: finished at ${r.t.toFixed(2)} s > ${mod.durationSec}`);
  assert.deepEqual([...r.res.ranking].sort(), [...r.ids].sort(), `${mod.id} ${label}: ranking not a permutation`);
  assert.ok(r.res.winners.length >= 1);
  assert.deepEqual(r.res.winners, r.res.ranking.slice(0, r.res.winners.length), `${mod.id} ${label}: winners are not the top of the ranking`);
}

test('Gradient Descent: every lane name clears the starting sprite and seat tag', async () => {
  const { default: gradient } = await import('../src/minigames/gradient-descent.mjs');
  for (const n of [2, 3, 4]) {
    const { ctx } = makeCtx(7, n, { humans: [0] });
    const g = fakeG(), labels = [], heads = [];
    g.fillText = (s, x, y, max) => {
      if (/^P\d Dev /.test(s)) labels.push([x, y, max ?? g.measureText(s).width]);
    };
    g.translate = (x, y) => { if (x === 64) heads.push(y); };
    gradient.create(ctx).draw(g);
    assert.ok(labels.length >= n && heads.length >= n);
    for (const [x, y, w] of labels) for (const cy of heads) {
      assert.ok(x + w < 36 || x > 92 || y + 6 < cy - 40 || y - 6 > cy + 28, `${n} lanes: label ${x},${y} clips sprite at 64,${cy}`);
    }
  }
});

const mods = {};
for (const id of IDS) mods[id] = (await import(`../src/minigames/${id}.mjs`)).default;

for (const id of IDS) {
  const mod = mods[id];

  test(`${id}: module shape (kind duel)`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, 'duel');
    for (const k of ['title', 'rules', 'controls']) assert.equal(typeof mod[k], 'string');
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 30);
    assert.equal(typeof mod.create, 'function');
  });

  test(`${id}: 2 CPUs, 50 seeds at speed 1 and 8, within durationSec, both seats can win`, () => {
    const wins = new Set();
    for (let s = 1; s <= 50; s++) {
      const a = run(mod, s, 2);
      checkResult(mod, a, `seed ${s} speed 1`);
      checkResult(mod, run(mod, s, 2, { dt: 8 / 60 }), `seed ${s} speed 8`);
      assert.ok(a.sfx.includes('start') && a.sfx.includes('finish') && a.sfx.indexOf('start') < a.sfx.indexOf('finish'));
      assert.ok(a.g.calls.drawImage > 0, 'sprites never drawn');
      if (a.res.winners.length === 1) wins.add(a.res.winners[0]);
    }
    assert.deepEqual([...wins].sort(), ['p0', 'p1'], 'one seat never wins: rules or CPU are lopsided');
  });

  test(`${id}: 3 and 4 CPUs also finish within durationSec (speed 1 and 8)`, () => {
    for (const n of [3, 4]) for (let s = 1; s <= 50; s++) {
      checkResult(mod, run(mod, s, n), `n=${n} seed ${s}`);
      checkResult(mod, run(mod, s, n, { dt: 8 / 60 }), `n=${n} seed ${s} speed 8`);
    }
  });

  test(`${id}: C1 ctx.bg is drawn and never changes the result (20 seeds, 2 and 4 seats)`, () => {
    const BG = { width: 640, height: 360 };
    for (let s = 1; s <= 20; s++) for (const n of [2, 4]) {
      const off = run(mod, s, n), on = run(mod, s, n, { bg: BG });
      assert.deepEqual(on.res, off.res, `seed ${s} n ${n}: result depends on ctx.bg`);
      assert.equal(on.t, off.t, `seed ${s} n ${n}: finish time depends on ctx.bg`);
      assert.deepEqual(on.sfx, off.sfx, `seed ${s} n ${n}: sfx depend on ctx.bg`);
      assert.ok(on.g.calls.drawImage > off.g.calls.drawImage, `seed ${s} n ${n}: bg never drawn`);
    }
  });

  test(`${id}: same result with draw on/off, juice on/off, and speed 1 vs 8 frames (20 seeds)`, () => {
    for (let s = 1; s <= 20; s++) for (const n of [2, 4]) {
      const a = run(mod, s, n).res;
      assert.deepEqual(run(mod, s, n, { draw: false }).res, a, `seed ${s}: draw on/off differ`);
      assert.deepEqual(run(mod, s, n, { juice: false }).res, a, `seed ${s}: juice on/off differ`);
      assert.deepEqual(run(mod, s, n, { dt: 8 / 60 }).res, a, `seed ${s}: speed-8 frames differ`);
    }
  });
}

// ---------------- gradient-descent rules ----------------
const GDm = mods['gradient-descent'];
const { GD } = await import('../src/minigames/gradient-descent.mjs');

test('gradient-descent: never braking = OVERFIT bust every run (no score); a tie lists both as winners', () => {
  const r = run(GDm, 5, 2, { humans: [0, 1], script: () => ({}) });
  checkResult(GDm, r, 'both bust');
  for (const p of r.state.players) {
    assert.equal(p.runs.length, GD.runs);
    assert.ok(p.runs.every((x) => x.bust && x.score === 0), 'a run past MIN must be a bust with 0');
    assert.equal(p.wins, 0);
  }
  assert.deepEqual([...r.res.winners].sort(), ['p0', 'p1'], 'tie -> both winners (board maps to null)');
});

test('gradient-descent: skill decides — a human braking at the right point beats one who busts', () => {
  // P1 brakes on a perfect-stop plan read from the game's own state; P2 never brakes.
  const mod = GDm;
  const h = makeCtx(9, 2, { humans: [0, 1], script: (i) => (i === 0 && plan.brake ? { down: ['a'] } : {}) });
  const plan = { brake: false };
  const inst = mod.create(h.ctx);
  let res = null, t = 0;
  while (!res && t < 60) {
    const st = inst.state;
    const me = st.players[0], L = st.lines[st.run];
    // physics: v grows by accel; stop distance v^2/(2*brake). Track v from x deltas.
    plan.v = plan.prevX != null && st.phase === 'slide' ? (me.x - plan.prevX) / DT : GD.v0;
    plan.prevX = st.phase === 'slide' ? me.x : null;
    // aim 16 px short: the key is read one frame late (~7 px at top speed), like a real thumb
    plan.brake = st.phase === 'slide' && me.x + (plan.v * plan.v) / (2 * GD.brake) >= L - 16;
    res = inst.update(DT); t += DT; h.cur.frame++;
  }
  assert.deepEqual(res.winners, ['p0']);
  assert.equal(res.ranking[0], 'p0');
  assert.ok(inst.state.players[0].wins >= GD.toWin && inst.state.players[0].runs.every((x) => !x.bust));
  assert.ok(inst.state.players[1].runs.every((x) => x.bust));
  assert.ok(t <= mod.durationSec);
});

test('gradient-descent: first to 2 run wins ends early; run 3 has the fog when reached', () => {
  let early = 0, three = 0;
  for (let s = 1; s <= 30; s++) {
    const r = run(GDm, s, 2);
    const len = r.state.players[0].runs.length;
    if (len === 2) early++; else if (len === 3) three++;
  }
  assert.ok(early > 0 && three > 0, `expected both 2-run and 3-run games (got ${early}/${three})`);
});

test('gradient-descent: RUN n/3 shows the run actually played and the card shows the run score (R-D1)', () => {
  // 2-0: P1 stops short of MIN every run, P2 never brakes -> decided after run 2.
  const h = makeCtx(7, 2, { humans: [0, 1], script: (i) => (i === 0 && brake ? { down: ['a'] } : {}) });
  let brake = false, prevX = null;
  const inst = GDm.create(h.ctx);
  let res = null, t = 0;
  while (!res && t < 60) {
    const st = inst.state, me = st.players[0];
    const v = prevX != null && st.phase === 'slide' ? (me.x - prevX) / DT : GD.v0;
    prevX = st.phase === 'slide' ? me.x : null;
    brake = st.phase === 'slide' && me.x + (v * v) / (2 * GD.brake) >= st.lines[st.run] - 16;
    res = inst.update(DT); t += DT; h.cur.frame++;
  }
  const texts = [];
  const g = fakeG();
  g.fillText = (s) => { texts.push(String(s)); };
  inst.draw(g);
  assert.deepEqual(res.winners, ['p0']);
  assert.equal(inst.state.players[0].runs.length, 2, 'a 2-0 duel plays exactly 2 runs');
  assert.equal(inst.state.run, 1);
  assert.equal(inst.state.score, '2-0');
  assert.ok(texts.includes('RUN 2/3'), `HUD should read RUN 2/3, drew ${texts.filter((s) => s.startsWith('RUN'))}`);
  assert.ok(!texts.includes('RUN 3/3'));
  assert.ok(texts.includes('2-0'), 'finish card shows the 2-0 run score');

  // CPU duels: counter always matches the runs played; score = run wins best first.
  for (let s = 1; s <= 30; s++) {
    const r = run(GDm, s, 2);
    const ps = r.state.players;
    assert.equal(r.state.run, ps[0].runs.length - 1, `seed ${s}: run index vs runs played`);
    assert.equal(r.state.score, ps.map((p) => p.wins).sort((a, b) => b - a).join('-'), `seed ${s}: score`);
  }
});

// ---------------- tug-of-weights rules ----------------
const TUGm = mods['tug-of-weights'];
const { TUG } = await import('../src/minigames/tug-of-weights.mjs');

test('tug-of-weights: same key twice = slip (0.3 s stumble, no pull)', () => {
  // P1 presses LEFT every 0.1 s (always the same key); P2 idle.
  const r = run(TUGm, 3, 2, { humans: [0, 1], script: (i, f) => (i === 0 && f % 6 === 0 ? { pressed: ['left'] } : {}) });
  checkResult(TUGm, r, 'slipper');
  assert.ok(r.state.slips[0] > 10, `expected many slips, got ${r.state.slips[0]}`);
  // pulls alternate with slips at most 1:1 -> crate moves only a little toward P1
  assert.ok(r.state.pulls[0] <= r.state.slips[0] + 1);
  assert.ok(r.state.crate.x < 0 && r.state.crate.x > -TUG.win, 'one pull per stumble cycle cannot win');
});

test('tug-of-weights: skill decides — a clean 12 Hz alternation beats the CPU, both ways', () => {
  for (const seat of [0, 1]) for (let s = 1; s <= 10; s++) {
    const r = run(TUGm, s, 2, {
      humans: [seat],
      script: (i, f) => (i === seat && f % 5 === 0 ? { pressed: [(f / 5) % 2 ? 'right' : 'left'] } : {}),
    });
    checkResult(TUGm, r, `human seat ${seat} seed ${s}`);
    assert.deepEqual(r.res.winners, [`p${seat}`], `seed ${s}: clean alternation lost`);
    assert.equal(r.state.slips[seat], 0);
  }
});

test('tug-of-weights: equal pulls keep the crate dead centre -> tie, both winners; the timer decides', () => {
  const script = (i, f) => (f % 6 === 0 ? { pressed: [(f / 6) % 2 ? 'right' : 'left'] } : {});
  const r = run(TUGm, 1, 2, { humans: [0, 1], script });
  checkResult(TUGm, r, 'mirror');
  assert.equal(Math.abs(r.state.crate.x) < 1e-9, true);
  assert.deepEqual([...r.res.winners].sort(), ['p0', 'p1']);
  assert.equal(r.state.left, 0, 'tie should come from the 15 s timer');
});

test('tug-of-weights: last 5 s pulls are worth 9 px instead of 6', () => {
  // Only P1 pulls, 1 pull per second (no slips): 10 pulls x 6 + 5 x 9 = 105 < 120 -> time decides, crate at -105.
  const script = (i, f) => (i === 0 && f >= 150 && (f - 150) % 60 === 30 ? { pressed: [((f - 180) / 60) % 2 ? 'right' : 'left'] } : {});
  const r = run(TUGm, 2, 2, { humans: [0, 1], script });
  const n = r.state.pulls[0];
  assert.equal(r.state.slips[0], 0);
  assert.ok(n >= 14 && n <= 15, `pulls ${n}`);
  const late = 5; // pulls landing at tp = 10.5, 11.5, ..., 14.5
  assert.equal(-r.state.crate.x, (n - late) * TUG.pull + late * TUG.pullLast5);
  assert.deepEqual(r.res.winners, ['p0']);
});

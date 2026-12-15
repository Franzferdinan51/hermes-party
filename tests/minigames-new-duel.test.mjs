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
    'lineTo', 'arc', 'quadraticCurveTo', 'bezierCurveTo', 'ellipse', 'rect', 'fill', 'stroke', 'save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'clip']) {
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
    if (o.draw !== false && h.cur.frame % 30 === 0) {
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

const mods = {};
for (const id of IDS) mods[id] = (await import(`../src/minigames/${id}.mjs`)).default;

for (const id of IDS) {
  const mod = mods[id];

  test(`${id}: module shape (kind duel)`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, 'duel');
    assert.equal(mod.title, id === 'gradient-descent' ? 'Quick-Draw Duel' : 'Tug of Titans');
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
      assert.deepEqual(a.sfx.slice(0, 4), ['tick', 'tick', 'tick', 'start']);
      assert.equal(a.sfx.filter(name => name === 'finish').length, 1);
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

const draw = mods['gradient-descent'], tug = mods['tug-of-weights'];

function humans(mod, seed = 7) {
  const pressed = [[], []];
  const h = makeCtx(seed, 2, { humans: [0, 1], script: i => ({ pressed: pressed[i] }) });
  const game = mod.create(h.ctx);
  function step(a = [], b = []) {
    pressed[0] = a; pressed[1] = b;
    return game.update(DT);
  }
  function until(phase, extra = () => true) {
    for (let k = 0; k < mod.durationSec * 60; k++) {
      if (game.state.phase === phase && extra(game.state)) return game.state;
      if (step()) break;
    }
    assert.fail(`never reached ${phase}`);
  }
  function labels() {
    const g = fakeG(), out = [];
    g.fillText = str => out.push(String(str));
    game.draw(g);
    return out;
  }
  return { game, until, step, labels, sfx: h.sfx };
}

test('Quick-Draw: early A forfeits to the opponent, a clean draw makes 2-0, and the duel keeps going to the horn', () => {
  const h = humans(draw);
  h.until('wait'); h.step(['a']);
  assert.equal(h.game.state.phase, 'reveal');
  assert.ok(h.labels().includes('FOUL!'));
  assert.deepEqual(h.game.state.wins, [0, 1]);
  h.until('draw');
  assert.ok(h.labels().includes('DRAW!'));
  for (let i = 0; i < 11; i++) h.step();
  h.step([], ['a']);
  assert.equal(h.game.state.phase, 'reveal');
  assert.ok(h.labels().includes('0.20s!'));
  assert.deepEqual(h.game.state.wins, [0, 2]);
  const next = h.until('wait', st => st.round === 3);
  assert.ok(!next.sudden, 'a 2-0 lead no longer ends the duel');
  h.until('card'); h.game.update(0.4);
  assert.ok(h.labels().some(x => x.includes('2-0')));
  assert.equal(h.game.state.left, 0, 'the duel ran to the time limit');
  assert.deepEqual(h.game.update(2).winners, ['p1']);
});

test('Quick-Draw: decoy is not the cue, and the last frame before the bolt is still early', () => {
  let seen = false;
  for (let seed = 1; seed <= 20 && !seen; seed++) {
    const h = humans(draw, seed);
    h.until('wait');
    while (h.game.state.phase === 'wait') {
      if (h.game.state.decoy) {
        assert.ok(h.labels().includes('?') && !h.labels().includes('DRAW!'));
        h.step([], ['a']);
        assert.deepEqual(h.game.state.wins, [1, 0]); seen = true; break;
      }
      h.step();
    }
  }
  assert.ok(seen);
  const h = humans(draw);
  h.until('wait', st => st.untilBolt <= DT + 1e-8);
  h.step(['a']);
  assert.deepEqual(h.game.state.wins, [0, 1]);
});

test('Quick-Draw: split rounds go to a deciding third, ignored presses cannot leak across reveals', () => {
  const h = humans(draw);
  for (const winner of [0, 1, 0]) {
    h.until('draw');
    h.step(winner === 0 ? ['a'] : [], winner === 1 ? ['a'] : []);
    assert.equal(h.game.state.phase, 'reveal');
    h.step(['a'], ['a']);
  }
  assert.deepEqual(h.game.state.wins, [2, 1]);
  assert.equal(h.game.state.round, 3);
  h.until('card');
  assert.deepEqual(h.game.update(2), { ranking: ['p0', 'p1'], winners: ['p0'] });
});

test('Quick-Draw: simultaneous responses and idle timeouts never award seat priority', () => {
  const h = humans(draw);
  for (let i = 0; i < 3; i++) { h.until('draw'); h.step(['a'], ['a']); }
  h.until('card');
  assert.deepEqual(h.game.update(2).winners, ['p0', 'p1']);
  const idle = run(draw, 4, 2, { humans: [0, 1] });
  checkResult(draw, idle, 'idle');
  assert.deepEqual(idle.res.winners, ['p0', 'p1']);
});

test('Tug: all three inputs pull, one edge per beat even with simultaneous keys', () => {
  for (const key of ['a', 'left', 'right']) {
    const h = humans(tug);
    h.until('play'); h.step([key]);
    const x = h.game.state.chest;
    assert.ok(x < 0);
    h.step(['a', 'left', 'right']);
    assert.equal(h.game.state.chest, x);
    assert.deepEqual(h.game.state.pulls, [1, 0]);
    for (let i = 0; i < 10; i++) h.step();
    h.step([key]);
    assert.ok(h.game.state.chest < x);
  }
});

test('Tug: tapping in gold produces a visible surge, repeated in-window presses cannot double-dip', () => {
  const h = humans(tug);
  h.until('play'); h.step(['a']);
  const ordinary = Math.abs(h.game.state.chest);
  h.until('play', st => st.gold);
  h.step([], ['a']);
  assert.ok(h.game.state.chest >= ordinary * 2);
  assert.ok(h.labels().includes('SUPER HEAVE!'));
  for (let i = 0; i < 6; i++) h.step([], ['a']);
  assert.deepEqual(h.game.state.supers, [0, 1]);
});

test('Tug: a clean stroke on each gold beat beats indiscriminate 10 Hz mashing on either seat', () => {
  for (const seat of [0, 1]) {
    const h = humans(tug);
    h.until('play');
    let beat = -1, result;
    for (let i = 0; i < tug.durationSec * 60 && !result; i++) {
      const st = h.game.state;
      const hit = st.gold && beat !== Math.floor(st.beat);
      if (hit) beat = Math.floor(st.beat);
      const input = [hit ? ['a'] : [], i % 6 ? [] : ['a']];
      result = h.step(input[seat], input[1 - seat]);
    }
    assert.deepEqual(result.winners, [`p${seat}`]);
  }
});

test('Tug: pulling either way beats an idle opponent at the horn, mirrored inputs tie at the deadline', () => {
  for (const active of [0, 1, null]) {
    const r = run(tug, 4, 2, { humans: [0, 1], script: (i, f) => ({ pressed: (active == null || i === active) && f % 10 === 0 ? ['a'] : [] }) });
    checkResult(tug, r, 'timing');
    assert.equal(r.state.left, 0, 'the tug always runs to the time limit');
    if (active == null) {
      assert.deepEqual(r.res.winners, ['p0', 'p1']);
      assert.equal(r.state.chest, 0); assert.deepEqual(r.state.banked, [0, 0]);
    } else {
      assert.deepEqual(r.res.winners, [`p${active}`]);
    }
  }
});

test('Tug (timed): a banked chest respawns and play runs to the horn; most chests wins; seeds replay exactly', () => {
  const h = humans(tug);
  h.until('play');
  let beat = -1, result, bankedAt = null;
  for (let i = 0; i < tug.durationSec * 60 && !result; i++) {
    const st = h.game.state;
    const hit = st.gold && beat !== Math.floor(st.beat);
    if (hit) beat = Math.floor(st.beat);
    result = h.step([], hit ? ['a'] : []);
    if (bankedAt == null && h.game.state.banked[1] > 0) bankedAt = h.game.state.left;
  }
  assert.ok(bankedAt > 2, `first chest banked with ${bankedAt}s left`);
  assert.equal(h.game.state.left, 0, 'banking a chest does not end the tug');
  assert.ok(h.game.state.banked[1] >= 2, `banked ${h.game.state.banked}`);
  assert.ok(h.sfx.includes('bonus'));
  assert.deepEqual(result.winners, ['p1']);
  for (let seed = 1; seed <= 20; seed++) {
    const a = run(tug, seed, 2), b = run(tug, seed, 2);
    assert.deepEqual(a.res, b.res); assert.deepEqual(a.state, b.state); assert.deepEqual(a.sfx, b.sfx);
    assert.equal(a.state.left, 0, `seed ${seed}: ended before the horn`);
    const [l, r] = a.state.banked;
    const lead = l !== r ? r - l : a.state.chest;
    if (lead) assert.deepEqual(a.res.winners, [lead > 0 ? 'p1' : 'p0'], `seed ${seed}: banked ${l}-${r}, chest ${a.state.chest}`);
  }
});

test('Quick-Draw (timed): 2 points no longer end it, rounds continue to the horn, more points wins, seeds replay exactly', () => {
  const h = humans(draw);
  for (let k = 0; k < 2; k++) { h.until('draw'); h.step(['a']); }
  assert.deepEqual(h.game.state.wins, [2, 0]);
  h.until('wait', st => st.round === 3);
  h.until('draw'); h.step([], ['a']);
  assert.deepEqual(h.game.state.wins, [2, 1], 'a third point is still contested');
  const last = h.until('card');
  assert.equal(h.game.state.left, 0);
  assert.ok(last.round >= 4, `rounds played: ${last.round}`);
  h.game.update(0.4);
  const res = h.game.update(2);
  const w = h.game.state.wins;
  assert.deepEqual(res.winners, [w[0] > w[1] ? 'p0' : 'p1']);
  for (let seed = 1; seed <= 20; seed++) {
    const a = run(draw, seed, 2), b = run(draw, seed, 2);
    assert.deepEqual(a.res, b.res); assert.deepEqual(a.state, b.state); assert.deepEqual(a.sfx, b.sfx);
    assert.equal(a.state.left, 0, `seed ${seed}: ended before the horn`);
    const [x, y] = a.state.wins;
    if (x !== y) assert.deepEqual(a.res.winners, [x > y ? 'p0' : 'p1'], `seed ${seed}: ${x}-${y}`);
  }
});

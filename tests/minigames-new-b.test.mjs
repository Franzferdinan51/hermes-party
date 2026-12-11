// new-b minigame tests: branch-prediction (1v3), all-reduce (2v2). Run: node --test tests/minigames-new-b.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = (process.env.NEW_B_IDS || 'branch-prediction,all-reduce').split(',');
const KIND = { 'branch-prediction': '1v3', 'all-reduce': '2v2' };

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

// Fake 2D context: every method a no-op, counts calls.
function fakeG() {
  const calls = { n: 0 };
  return new Proxy({ calls }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return () => ({ width: 10 });
      return () => { calls.n++; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makePlayers(n, teams) {
  const ps = [];
  for (let i = 0; i < n; i++) ps.push({ id: 'p' + i, name: 'Dev' + i, cpu: true, team: teams ? teams[i] : null, index: i, frames: [{}, {}, {}, {}] });
  return ps;
}

// opts: dt, draw (every N ticks, 0 = never), juice (false = kit disabled), input(tick, ctx) -> {down, pressed}
function run(mod, seed, players, opts = {}) {
  const sfxLog = [];
  const base = mulberry32(seed);
  let inDraw = false, drawRng = 0, tick = 0;
  let keys = { down: new Set(), pressed: new Set() };
  const ctx = {
    width: 640, height: 360, players,
    input: { down: (i, k) => keys.down.has(i + k), pressed: (i, k) => keys.pressed.has(i + k) },
    sfx: (n) => sfxLog.push(n), rng: () => { if (inDraw) drawRng++; return base(); }, speed: 1,
  };
  if (opts.juice === false) ctx.juice = false;
  const game = mod.create(ctx);
  const g = fakeG();
  const dt = opts.dt || 1 / 60;
  const drawEvery = opts.draw ?? 1;
  let t = 0, res = null;
  while (t < 60 && !res) {
    keys = opts.input ? opts.input(tick, t, game) : keys;
    res = game.update(dt);
    if (drawEvery && tick % drawEvery === 0) { inDraw = true; game.draw(g); game.draw(g); inDraw = false; }
    t += dt; tick++;
  }
  game.dispose();
  return { res, t, ticks: tick, sfxLog, drawRng, drawCalls: g.calls.n };
}

function checkResult(mod, out, players) {
  const ids = players.map((p) => p.id);
  assert.ok(out.res, `${mod.id}: no result before 60 s`);
  assert.ok(out.t <= mod.durationSec + 1e-6, `${mod.id}: took ${out.t.toFixed(2)} s > durationSec ${mod.durationSec}`);
  assert.deepEqual([...out.res.ranking].sort(), [...ids].sort(), `${mod.id}: ranking must be a permutation`);
  assert.ok(Array.isArray(out.res.winners) && out.res.winners.length > 0, `${mod.id}: winners non-empty`);
  for (const w of out.res.winners) assert.ok(ids.includes(w), `${mod.id}: winner ${w} not a player`);
  assert.ok(out.sfxLog.includes('start') && out.sfxLog.includes('finish'), `${mod.id}: start/finish sfx`);
}

const mods = {};
for (const id of IDS) mods[id] = (await import(`../src/minigames/${id}.mjs`)).default;
const SOLO_LAYOUTS = [['A', 'B', 'B', 'B'], ['B', 'A', 'B', 'B'], ['B', 'B', 'A', 'B'], ['B', 'B', 'B', 'A']];
const PAIR_LAYOUTS = [['A', 'A', 'B', 'B'], ['A', 'B', 'A', 'B'], ['A', 'B', 'B', 'A'], ['B', 'A', 'A', 'B'], ['B', 'A', 'B', 'A'], ['B', 'B', 'A', 'A']];
const DEF_TEAMS = { '1v3': SOLO_LAYOUTS[0], '2v2': PAIR_LAYOUTS[0] };

for (const id of IDS) {
  const mod = mods[id];

  test(`${id}: contract fields`, () => {
    assert.equal(mod.id, id);
    assert.equal(mod.kind, KIND[id]);
    for (const k of ['title', 'rules', 'controls']) assert.equal(typeof mod[k], 'string');
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 35);
    assert.equal(typeof mod.create, 'function');
  });

  test(`${id}: result by durationSec over 50 seeds at speed 1 and 8, deterministic`, () => {
    let worst = 0;
    for (let seed = 1; seed <= 50; seed++) {
      for (const dt of [1 / 60, 8 / 60]) {
        const ps = makePlayers(4, DEF_TEAMS[KIND[id]]);
        const a = run(mod, seed, ps, { dt });
        checkResult(mod, a, ps);
        worst = Math.max(worst, a.t);
        if (dt < 0.1) assert.deepEqual(run(mod, seed, makePlayers(4, DEF_TEAMS[KIND[id]]), { dt }).res, a.res, `${id}: seed ${seed} not deterministic`);
      }
    }
    assert.ok(worst <= mod.durationSec, `${id}: worst ${worst.toFixed(2)} s`);
  });

  test(`${id}: draw on/off/sparse and juice on/off give the same result over 20 seeds; draw uses no rng`, () => {
    for (let seed = 1; seed <= 20; seed++) {
      const mk = () => makePlayers(4, DEF_TEAMS[KIND[id]]);
      const on = run(mod, seed, mk(), { draw: 1 }), off = run(mod, seed, mk(), { draw: 0 }), some = run(mod, seed, mk(), { draw: 7 });
      const nojuice = run(mod, seed, mk(), { draw: 1, juice: false });
      assert.equal(on.drawRng, 0, `${id}: seed ${seed} draw() called ctx.rng`);
      assert.ok(on.drawCalls > 0);
      assert.deepEqual(off.res, on.res, `${id}: seed ${seed} result depends on draw`);
      assert.deepEqual(some.res, on.res, `${id}: seed ${seed} result depends on draw cadence`);
      assert.equal(off.ticks, on.ticks, `${id}: seed ${seed} finish tick depends on draw`);
      assert.deepEqual(off.sfxLog, on.sfxLog, `${id}: seed ${seed} sfx depend on draw`);
      assert.deepEqual(nojuice.res, on.res, `${id}: seed ${seed} result depends on juice`);
      assert.equal(nojuice.ticks, on.ticks, `${id}: seed ${seed} finish tick depends on juice`);
    }
  });

  test(`${id}: 2 and 3 players finish`, () => {
    for (let seed = 1; seed <= 10; seed++) for (const n of [2, 3]) {
      const ps = makePlayers(n);
      checkResult(mod, run(mod, seed, ps, { draw: 3 }), ps);
    }
  });

  test(`${id}: idle human seat still finishes`, () => {
    const ps = makePlayers(4, DEF_TEAMS[KIND[id]]);
    ps[0].cpu = false;
    checkResult(mod, run(mod, 3, ps), ps);
  });
}

if (mods['branch-prediction']) {
  const mod = mods['branch-prediction'];
  test('branch-prediction: 1v3 solo in every seat x 50 seeds, both sides can win', () => {
    let soloWins = 0, teamWins = 0;
    for (const layout of SOLO_LAYOUTS) {
      const soloId = 'p' + layout.indexOf('A');
      const teamIds = layout.map((t, i) => (t === 'B' ? 'p' + i : null)).filter(Boolean).sort();
      for (let seed = 1; seed <= 50; seed++) {
        const ps = makePlayers(4, layout);
        const out = run(mod, seed, ps, { draw: 5 });
        checkResult(mod, out, ps);
        const w = [...out.res.winners].sort();
        if (w.length === 1) { assert.deepEqual(w, [soloId]); assert.equal(out.res.ranking[0], soloId); soloWins++; }
        else { assert.deepEqual(w, teamIds); assert.equal(out.res.ranking[3], soloId); teamWins++; }
      }
    }
    assert.ok(soloWins >= 20 && teamWins >= 20, `balance soloWins=${soloWins} teamWins=${teamWins}`);
  });

  test('branch-prediction: a human runner that mashes LEFT/RIGHT escapes; an idle one is reverted', () => {
    // Human P2 (index 1) is a runner on the team of 3; the solo (P1) is CPU.
    const layout = ['A', 'B', 'B', 'B'];
    let escaped = 0, idleOut = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const masher = makePlayers(4, layout); masher[1].cpu = false;
      const mash = (tick) => {
        const k = tick % 2 ? 'left' : 'right';
        return { down: new Set(), pressed: new Set(['1' + k, '1down']) };
      };
      const a = run(mod, seed, masher, { input: mash });
      checkResult(mod, a, masher);
      const idle = makePlayers(4, layout); idle[1].cpu = false;
      const b = run(mod, seed, idle);
      checkResult(mod, b, idle);
      // the masher always survives (it can never be reverted), so its team always wins
      assert.ok(a.res.winners.includes('p1'), `seed ${seed}: mashing runner must survive -> team wins`);
      escaped++;
      if (b.res.winners.length === 1 || b.res.ranking.indexOf('p1') >= 2) idleOut++;
    }
    assert.equal(escaped, 30);
    assert.ok(idleOut > 0, 'an idle human runner on the train branch must get reverted sometimes');
  });

  test('branch-prediction: human solo input path (UP/DOWN picks) finishes and ranks the solo first or last', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const ps = makePlayers(4, ['A', 'B', 'B', 'B']); ps[0].cpu = false;
      const out = run(mod, seed, ps, { input: (tick) => ({ down: new Set(), pressed: new Set([tick % 3 ? '0up' : '0down']) }) });
      checkResult(mod, out, ps);
      assert.ok(out.res.ranking[0] === 'p0' || out.res.ranking[3] === 'p0');
    }
  });
}

if (mods['all-reduce']) {
  const mod = mods['all-reduce'];
  test('all-reduce: every 2v2 layout x 50 seeds, winners = exactly one team ranked first; both teams win sometimes', () => {
    for (const layout of PAIR_LAYOUTS) {
      const A = layout.map((t, i) => (t === 'A' ? 'p' + i : null)).filter(Boolean).sort();
      const B = layout.map((t, i) => (t === 'B' ? 'p' + i : null)).filter(Boolean).sort();
      let aw = 0, bw = 0;
      for (let seed = 1; seed <= 50; seed++) {
        const ps = makePlayers(4, layout);
        const out = run(mod, seed, ps, { draw: 5 });
        checkResult(mod, out, ps);
        const w = [...out.res.winners].sort();
        if (JSON.stringify(w) === JSON.stringify(A)) aw++;
        else if (JSON.stringify(w) === JSON.stringify(B)) bw++;
        else assert.fail(`winners must be one team, got ${w}`);
        assert.deepEqual([...out.res.ranking.slice(0, 2)].sort(), w);
      }
      assert.ok(aw > 5 && bw > 5, `layout ${layout.join('')}: A ${aw} B ${bw}`);
    }
  });

  test('all-reduce: a human who presses nothing makes the team lose to a sync team; a human who follows the step key helps', async () => {
    const { STEP_KEY } = await import('../src/minigames/all-reduce.mjs');
    let idleLoss = 0, followWins = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const idle = makePlayers(4, ['A', 'A', 'B', 'B']); idle[0].cpu = false;
      const a = run(mod, seed, idle);
      checkResult(mod, a, idle);
      if (!a.res.winners.includes('p0')) idleLoss++;
      const fol = makePlayers(4, ['A', 'A', 'B', 'B']); fol[0].cpu = false;
      // press the current step key every 0.4 s (a slow, steady human)
      const b = run(mod, seed, fol, { input: (tick, t, game) => {
        const k = STEP_KEY(game, 0);
        return { down: new Set(), pressed: new Set(k && tick % 24 === 0 ? ['0' + k] : []) };
      } });
      checkResult(mod, b, fol);
      if (b.res.winners.includes('p0')) followWins++;
    }
    assert.ok(idleLoss >= 18, `idle human team lost only ${idleLoss}/20`);
    assert.ok(followWins >= 5, `following human team won only ${followWins}/20`);
  });
}

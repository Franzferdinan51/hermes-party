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
  if (opts.bg) ctx.bg = opts.bg;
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

  test(`${id}: C1 ctx.bg never changes the result over 20 seeds`, () => {
    const BG = { width: 640, height: 360 };
    for (let seed = 1; seed <= 20; seed++) {
      const mk = () => makePlayers(4, DEF_TEAMS[KIND[id]]);
      const off = run(mod, seed, mk()), on = run(mod, seed, mk(), { bg: BG });
      assert.deepEqual(on.res, off.res, `${id}: seed ${seed} result depends on ctx.bg`);
      assert.equal(on.ticks, off.ticks, `${id}: seed ${seed} finish tick depends on ctx.bg`);
      assert.deepEqual(on.sfxLog, off.sfxLog, `${id}: seed ${seed} sfx depend on ctx.bg`);
      assert.equal(on.drawRng, 0, `${id}: seed ${seed} draw() with bg called ctx.rng`);
    }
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

// Recording 2D context: logs fillRect / fillText / drawImage in world coordinates (translate tracked) with the fill.
function recG() {
  const log = [];
  let tx = 0, ty = 0;
  const stack = [];
  const t = {
    globalAlpha: 1, fillStyle: '#000',
    save() { stack.push([tx, ty]); }, restore() { [tx, ty] = stack.pop() || [0, 0]; },
    translate(x, y) { tx += x; ty += y; },
    fillRect(x, y, w, h) { log.push(['r', x + tx, y + ty, w, h, t.fillStyle]); },
    fillText(s, x, y) { log.push(['t', String(s), x + tx, y + ty, t.fillStyle]); },
    drawImage(img, ...a) { log.push(['i', ...a.map((v) => (typeof v === 'number' ? Math.round(v) : 0))]); },
    measureText: (s) => ({ width: String(s).length * 6 }),
  };
  return { log, g: new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } }) };
}

// Drive a game tick by tick: keysAt(tick, game) -> array of '<index><key>' pressed this tick; drawAt(tick) -> bool.
function drive(mod, seed, players, ticks, keysAt, drawAt) {
  const base = mulberry32(seed), sfxLog = [];
  let pressed = new Set();
  const ctx = {
    width: 640, height: 360, players, speed: 1, sfx: (n) => sfxLog.push(n), rng: base,
    input: { down: () => false, pressed: (i, k) => pressed.has(i + k) },
  };
  const game = mod.create(ctx);
  const frames = [];
  let res = null;
  for (let tick = 0; tick < ticks && !res; tick++) {
    pressed = new Set(keysAt ? keysAt(tick, game) : []);
    res = game.update(1 / 60);
    if (drawAt && drawAt(tick)) { const r = recG(); game.draw(r.g); frames.push({ tick, log: r.log }); }
  }
  return { game, frames, sfxLog, res };
}
const COUNT = 180; // 3 s countdown at 60 fps

if (mods['branch-prediction']) {
  const mod = mods['branch-prediction'];
  const layout = ['A', 'B', 'B', 'B'];
  const human1 = () => { const ps = makePlayers(4, layout); ps[1].cpu = false; return ps; };
  const inPick = (tick) => tick >= COUNT && tick < COUNT + 118 && tick % 3 === 0; // round 1 pick phase (2 s)

  test('branch-prediction R-B1: pick-phase draw call logs are identical for two different human picks', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const up = drive(mod, seed, human1(), COUNT + 118, (t) => (t === COUNT + 10 ? ['1up'] : []), inPick);
      const down = drive(mod, seed, human1(), COUNT + 118, (t) => (t === COUNT + 10 ? ['1down'] : []), inPick);
      assert.ok(up.frames.length > 30);
      assert.deepEqual(down.frames, up.frames, `seed ${seed}: the human's pick shows on the shared screen`);
      // after the lock the runner shows the neutral '?' bubble, not an arrow or 'OK'
      const last = up.frames.at(-1).log.filter((e) => e[0] === 't').map((e) => e[1]);
      assert.ok(last.includes('?') && !last.includes('OK'));
    }
    // sanity: the picks do differ once revealed (runner on a different branch)
    const reveal = (t) => t === COUNT + 125;
    const a = drive(mod, 1, human1(), COUNT + 126, (t) => (t === COUNT + 10 ? ['1up'] : []), reveal);
    const b = drive(mod, 1, human1(), COUNT + 126, (t) => (t === COUNT + 10 ? ['1down'] : []), reveal);
    assert.notDeepEqual(a.frames, b.frames);
  });

  test('branch-prediction R-B1: the first press locks the pick (UP then DOWN stays UP)', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const every = (t) => t >= COUNT && t % 4 === 0;
      const end = COUNT + 60 * 5; // through reveal and escape of round 1
      const upOnly = drive(mod, seed, human1(), end, (t) => (t === COUNT + 10 ? ['1up'] : []), every);
      const upDown = drive(mod, seed, human1(), end, (t) => (t === COUNT + 10 ? ['1up'] : t === COUNT + 40 ? ['1down'] : []), every);
      const downOnly = drive(mod, seed, human1(), end, (t) => (t === COUNT + 10 ? ['1down'] : []), every);
      assert.deepEqual(upDown.frames, upOnly.frames, `seed ${seed}: a second press changed the locked pick`);
      assert.deepEqual(upDown.sfxLog, upOnly.sfxLog);
      assert.notDeepEqual(downOnly.frames, upOnly.frames);
    }
  });

  test('branch-prediction R-B2: start screen shows the CI train + solo tag on screen and the role banner for 1.5 s', () => {
    const at = (t) => t === 30 || t === 120;
    const { frames } = drive(mod, 7, makePlayers(4, ['B', 'A', 'B', 'B']), 121, null, at);
    const texts = (f) => f.log.filter((e) => e[0] === 't');
    const early = texts(frames[0]).map((e) => e[1]), late = texts(frames[1]).map((e) => e[1]);
    assert.ok(early.includes('P2 = CI TRAIN \u00B7 catch a runner'), early.join('|'));
    assert.ok(early.includes('RUNNERS: pick a branch, then MASH \u2190 \u2192 to escape'));
    assert.ok(!late.includes('P2 = CI TRAIN \u00B7 catch a runner'), 'banner must go after 1.5 s');
    const ci = texts(frames[0]).find((e) => e[1] === 'P2 CI');
    assert.ok(ci && ci[2] > 20 && ci[2] < 620, 'solo CI tag must be on screen at the start');
    assert.ok(frames[0].log.some((e) => e[0] === 't' && e[1] === 'CI' && e[2] > 0), 'CI train on screen');
  });

  test('branch-prediction R-B2: a caught runner sees LEFT/RIGHT key caps, lit alternately', () => {
    // human solo P1 and human runner P2 both pick UP -> P2 is caught every time
    const ps = makePlayers(4, layout); ps[0].cpu = false; ps[1].cpu = false;
    const escStart = COUNT + 120 + 36; // pick 2 s + reveal 0.6 s
    const keys = (t) => (t === COUNT + 5 ? ['0up', '1up'] : t === escStart + 6 ? ['1left'] : []);
    const { frames } = drive(mod, 3, ps, escStart + 12, keys, (t) => t === escStart + 3 || t === escStart + 9);
    // key cap faces (20 px cap -> 16 px face) beside P2's tag (other caught runners have their own pair)
    const p2x = (f) => f.log.find((e) => e[0] === 't' && e[1] === 'P2' && e[3] > 40)[2];
    const caps = (f) => f.log.filter((e) => e[0] === 'r' && e[3] === 16 && e[4] === 16
      && ['#FAFAFF', '#34345E'].includes(e[5]) && Math.abs(Math.abs(e[1] + 8 - p2x(f)) - 13) < 2);
    const lit = (f) => caps(f).filter((e) => e[5] === '#FAFAFF').map((e) => e[1]);
    const before = caps(frames[0]), b = lit(frames[0]), a = lit(frames[1]);
    assert.equal(before.length, 2, 'two key caps (LEFT, RIGHT)');
    assert.equal(b.length, 1); assert.equal(a.length, 1);
    assert.ok(b[0] < a[0], 'LEFT lit first, RIGHT lit after pressing LEFT');
  });
}

if (mods['all-reduce']) {
  const mod = mods['all-reduce'];
  const { STEP_KEY } = await import('../src/minigames/all-reduce.mjs');
  const KEYS = ['up', 'left', 'right'];
  const tagOf = (log, lbl) => log.find((e) => e[0] === 't' && new RegExp('^' + lbl + '( YOU)?$').test(e[1]));

  // P1 (index 0) and P2 (index 1) are human partners. P1 presses the step key; P2 presses `p2` (a key name, or
  // 'wrong', or null = never). Returns the frames drawn just after the slip.
  function slip(seed, p2) {
    const ps = makePlayers(4, ['A', 'A', 'B', 'B']); ps[0].cpu = false; ps[1].cpu = false;
    let at = -1, want = null;
    const keys = (t, game) => {
      if (at >= 0) return [];
      const k = STEP_KEY(game, 0);
      if (!k) return [];
      at = t; want = k;
      const other = p2 === 'wrong' ? KEYS.find((x) => x !== k) : null;
      return ['0' + k, ...(other ? ['1' + other] : [])];
    };
    const out = drive(mod, seed, ps, COUNT + 120, keys, (t) => at >= 0 && t >= at + 20 && t <= at + 24);
    return { ...out, want };
  }

  for (const [name, mode] of [['P2 presses a different key', 'wrong'], ['P2 never presses (window runs out)', null]]) {
    test(`all-reduce R-B3: DESYNC! pops on the offending player and flashes only that tag (${name})`, () => {
      for (let seed = 1; seed <= 8; seed++) {
        const { frames } = slip(seed, mode);
        const f = frames.find((x) => x.log.some((e) => e[0] === 't' && e[1] === 'DESYNC!'));
        assert.ok(f, `seed ${seed}: no DESYNC! pop`);
        const d = f.log.find((e) => e[0] === 't' && e[1] === 'DESYNC!');
        const p1 = tagOf(f.log, 'P1'), p2 = tagOf(f.log, 'P2');
        assert.ok(Math.abs(d[2] - p2[2]) < Math.abs(d[2] - p1[2]), `seed ${seed}: DESYNC! at x=${d[2]} not on P2 (${p2[2]}) vs P1 (${p1[2]})`);
        // tag rects (height 11): P2's is red/white flashing, P1's keeps its seat colour
        const tagRect = (x) => f.log.find((e) => e[0] === 'r' && e[4] === 11 && Math.abs(e[1] + e[3] / 2 - x) < 2);
        assert.ok(['#F26D6D', '#FAFAFF'].includes(tagRect(p2[2])[5]), `seed ${seed}: P2 tag not flashing`);
        assert.equal(tagRect(p1[2])[5], '#8585F9', `seed ${seed}: P1 tag must not flash`);
      }
    });
  }

  test('all-reduce R-B3: big pulsing NaN bolts (>= 16 px) and a big next-key cap above each tower', () => {
    let bolts = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { frames } = drive(mod, seed, makePlayers(4, ['A', 'A', 'B', 'B']), COUNT + 30, null, (t) => t === COUNT + 20);
      const log = frames[0].log;
      const nan = log.filter((e) => e[0] === 'r' && ['#F26D6D', '#A33A55'].includes(e[5]) && e[3] >= 16 && e[4] >= 16);
      const nanText = log.filter((e) => e[0] === 't' && e[1] === 'NaN').length;
      if (nanText) assert.ok(nan.length > 0, `seed ${seed}: NaN bolts drawn smaller than 16 px`);
      bolts += nan.length;
      for (const cx of [196, 444]) {
        const cap = log.find((e) => e[0] === 'r' && e[3] === 30 && e[4] === 30 && Math.abs(e[1] + 15 - cx) < 2 && e[2] < 80);
        assert.ok(cap, `seed ${seed}: no 30 px next-key cap above the tower at x=${cx}`);
      }
    }
    assert.ok(bolts > 0, 'no NaN bolt drawn in 6 seeds');
  });

  test('all-reduce R-B3: 1.5 s start banner "Press the SAME key as your partner within 0.25 s"', () => {
    const { frames } = drive(mod, 7, makePlayers(4, ['A', 'A', 'B', 'B']), 121, null, (t) => t === 30 || t === 120);
    const has = (f) => f.log.some((e) => e[0] === 't' && e[1] === 'Press the SAME key as your partner within 0.25 s');
    assert.ok(has(frames[0])); assert.ok(!has(frames[1]));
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

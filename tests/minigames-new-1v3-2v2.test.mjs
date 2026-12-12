// Team replacements: branch-prediction (1v3), all-reduce (2v2). Run: node --test tests/minigames-new-1v3-2v2.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = (process.env.TEAM_REBOOT_IDS || 'branch-prediction,all-reduce').split(',');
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
  let inDraw = false, drawRng = 0, rngCalls = 0, tick = 0;
  let keys = { down: new Set(), pressed: new Set() };
  const ctx = {
    width: 640, height: 360, players,
    input: { down: (i, k) => keys.down.has(i + k), pressed: (i, k) => keys.pressed.has(i + k) },
    sfx: (n) => sfxLog.push(n), rng: () => { if (inDraw) drawRng++; rngCalls++; return base(); }, speed: 1,
  };
  if ('viewerSeat' in opts) Object.defineProperty(ctx, 'viewerSeat', {get() {
    assert.ok(inDraw, '시점은 그릴 때만 읽는다');
    return opts.viewerSeat;
  }});
  if (opts.juice === false) ctx.juice = false;
  if (opts.bg) ctx.bg = opts.bg;
  const game = mod.create(ctx);
  const g = fakeG();
  const dt = opts.dt || 1 / 60;
  const drawEvery = opts.draw ?? 37;
  let t = 0, res = null;
  while (t < 60 && !res) {
    keys = opts.input ? opts.input(tick, t, game) : keys;
    res = game.update(dt);
    if (drawEvery && tick % drawEvery === 0) { inDraw = true; game.draw(g); game.draw(g); inDraw = false; }
    t += dt; tick++;
  }
  game.dispose();
  return { res, t, ticks: tick, sfxLog, drawRng, rngCalls, drawCalls: g.calls.n };
}

function checkResult(mod, out, players) {
  const ids = players.map((p) => p.id);
  assert.ok(out.res, `${mod.id}: no result before 60 s`);
  assert.ok(out.t <= mod.durationSec + 1e-6, `${mod.id}: took ${out.t.toFixed(2)} s > durationSec ${mod.durationSec}`);
  assert.deepEqual([...out.res.ranking].sort(), [...ids].sort(), `${mod.id}: ranking must be a permutation`);
  assert.ok(Array.isArray(out.res.winners) && out.res.winners.length > 0, `${mod.id}: winners non-empty`);
  for (const w of out.res.winners) assert.ok(ids.includes(w), `${mod.id}: winner ${w} not a player`);
  if (mod.id === 'branch-prediction') for (const sound of new Set(out.sfxLog)) {
    assert.ok(['tick','start','finish','throw','hit','jump'].includes(sound), sound);
  }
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
    assert.equal(mod.title, id === 'branch-prediction' ? 'Temple Sniper' : 'Marble Paint');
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
  test('branch-prediction: 200 distinct seeds across all solo seats stay within 40–60%', t => {
    let soloWins = 0, teamWins = 0;
    for (const layout of SOLO_LAYOUTS) {
      const soloId = 'p' + layout.indexOf('A');
      const teamIds = layout.map((t, i) => (t === 'B' ? 'p' + i : null)).filter(Boolean).sort();
      for (let seed = 1; seed <= 50; seed++) {
        const ps = makePlayers(4, layout);
        const trial = seed + 50 * layout.indexOf('A');
        const out = run(mod, trial, ps, { draw: 47, viewerSeat:null });
        checkResult(mod, out, ps);
        for (const viewerSeat of [0,1,2,3]) {
          const pov = run(mod, trial, makePlayers(4, layout), {draw:227, viewerSeat});
          assert.equal(pov.drawRng, 0);
          assert.deepEqual([pov.res,pov.ticks,pov.sfxLog,pov.rngCalls], [out.res,out.ticks,out.sfxLog,out.rngCalls],
            `시드 ${trial}, 시점 ${viewerSeat}`);
        }
        const replay = run(mod, trial, makePlayers(4, layout), {dt:8/60,draw:0});
        assert.deepEqual(out.res, replay.res, `speed-8 replay: ${layout} / ${seed}`);
        const w = [...out.res.winners].sort();
        if (w.length === 1) { assert.deepEqual(w, [soloId]); assert.equal(out.res.ranking[0], soloId); soloWins++; }
        else { assert.deepEqual(w, teamIds); assert.equal(out.res.ranking[3], soloId); teamWins++; }
      }
    }
    t.diagnostic(`Temple Sniper: hunter ${soloWins}, runners ${teamWins}`);
    assert.ok(soloWins >= 80 && teamWins >= 80, `balance soloWins=${soloWins} teamWins=${teamWins}`);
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
        const out = run(mod, seed, ps, { draw: 47 });
        checkResult(mod, out, ps);
        const w = [...out.res.winners].sort();
        if (JSON.stringify(w) === JSON.stringify(A)) aw++;
        else if (JSON.stringify(w) === JSON.stringify(B)) bw++;
        else assert.fail(`winners must be one team, got ${w}`);
        assert.deepEqual([...out.res.ranking.slice(0, 2)].sort(), w);
      }
      assert.ok(aw >= 10 && bw >= 10, `layout ${layout.join('')}: A ${aw} B ${bw}`);
    }
  });

}

function controls(mod, {seats = [0,1,2,3], pointer} = {}) {
  const players = makePlayers(seats.length, DEF_TEAMS[mod.kind]);
  for (const p of players) { p.cpu = false; p.seat = seats[p.index]; }
  const sounds = [], labels = [], frames = [], scales = [], bg = { width:640, height:360 };
  let keys = [];
  const key = (i,k) => keys.includes(i+k);
  const ctx = { width:640, height:360, speed:1, players, bg, rng:mulberry32(7),
    input: {down:key, pressed:key, pointer}, sfx:n => sounds.push(n) };
  const game = mod.create(ctx);
  const g = fakeG();
  g.globalAlpha = 1;
  g.scale = (x,y) => { if (x === y) scales.push(x); };
  g.fillText = s => labels.push(String(s));
  g.drawImage = img => frames.push(img);
  const step = (ticks, ...buttons) => {
    keys = buttons;
    let result;
    for (let i = 0; i < ticks; i++) result = game.update(1/60);
    return result;
  };
  step(180);
  const draw = (seat = null) => {
    ctx.viewerSeat = seat;
    labels.length = frames.length = scales.length = 0;
    game.draw(g);
    assert.equal(frames[0], bg);
    assert.doesNotMatch(labels.join(' '), /\b(BANK|CI|DESYNC|NaN|EVICT|SLIP)\b/i);
    return labels;
  };
  return {step, draw, sounds, frames, players, scales};
}

if (mods['branch-prediction']) {
  test('Temple: 포인터는 헌터의 내부 인덱스로 읽고, 방향키로 전환할 수 있다', () => {
    const pointer = i => { assert.equal(i, 0); return {x:140,y:221}; };
    for (const seat of [null,1,2,3]) {
      const rig = controls(mods['branch-prediction'], {seats:[1,2,3], pointer});
      rig.draw(seat); rig.step(45); rig.step(1,'0a');
      assert.equal(rig.sounds.filter(s => s === 'hit').length, 1);
      assert.ok(!rig.draw(seat).includes('P3'));
      rig.step(36,'0right'); rig.step(20); rig.step(1,'0a');
      assert.deepEqual(rig.step(1800).winners, ['p0']);
    }
  });
  test('Temple: 같은 엄폐 장면에서 헌터에게만 주자와 이름표를 숨긴다', () => {
    const rig = controls(mods['branch-prediction']);
    rig.step(1,'2up','2a'); rig.step(60);
    const tucked = rig.players[2].frames[0];
    assert.ok(!rig.draw(0).includes('P3'));
    assert.ok(!rig.frames.includes(tucked));
    assert.ok(rig.scales.includes(2.1));
    assert.ok(rig.draw(2).includes('P3') && rig.frames.includes(tucked));
    assert.ok(rig.scales.includes(1.55));
    assert.ok(rig.draw(null).includes('P3') && rig.frames.includes(tucked));
    rig.step(120);
    assert.ok(rig.draw(0).includes('P3') && rig.frames.includes(tucked));
  });
  test('Temple: camera sweeps both axes; one snap per 0.9 s; a survivor saves everyone', () => {
    const mod = mods['branch-prediction'];
    const {step, draw, sounds} = controls(mod);
    step(11, '0down'); step(1, '0a');
    assert.ok(sounds.includes('hit'), 'photograph the exposed centre runner');
    assert.ok(draw().includes('P2') && !draw().includes('P3'));
    step(36, '0left');
    step(16); // next two presses are 53 and 54 ticks after the first snap
    step(1,'0a');
    assert.equal(sounds.filter(s => s === 'throw').length,1);
    step(1,'0a');
    assert.equal(sounds.filter(s => s === 'throw').length,2);
    assert.equal(sounds.filter(s => s === 'hit').length,2);
    assert.deepEqual([...step(2000).winners].sort(), ['p1','p2','p3']);
    const sweep = controls(mod);
    sweep.step(11,'0down'); sweep.step(1,'0a');
    sweep.step(36,'0right'); sweep.step(22); sweep.step(1,'0a');
    sweep.step(72,'0left'); sweep.step(1,'0a');
    assert.deepEqual(sweep.step(2000).winners, ['p0']);
  });
  test('Temple: A dash into cover shields a visible silhouette, but it expires', () => {
    const {step, draw, sounds} = controls(mods['branch-prediction']);
    step(1,'2up','2a','0up'); step(2,'0up'); step(11);
    assert.ok(sounds.includes('jump'));
    step(1,'0a');
    assert.ok(sounds.includes('throw') && !sounds.includes('hit'));
    assert.ok(draw().includes('P3'));
    step(180); step(1,'0a');
    assert.ok(sounds.includes('hit'));
    assert.ok(!draw().includes('P3'));
  });
}

if (mods['all-reduce']) {
  test('Paint: three-tile burst changes the live split; one held press cannot spam it', () => {
    const {draw,step,sounds} = controls(mods['all-reduce']);
    const pct = () => draw().filter(s=>/^\d+%$/.test(s)).map(s=>parseInt(s));
    assert.deepEqual([...new Set(pct())],[50]);
    step(1,'0right','0a');
    const split=[...new Set(pct())];
    assert.deepEqual(split,[71,29]); // two blue starts + three splashes against two red starts
    step(15,'0right','0a');
    assert.equal(sounds.filter(s=>s==='jump').length,1);
    assert.deepEqual(step(2000).winners.sort(),['p0','p1']);
  });
  test('Paint: a dash can knock a closing rival away', () => {
    const {step,sounds} = controls(mods['all-reduce']);
    step(49,'0right','2left');
    step(13,'0right','0a','2left');
    assert.ok(sounds.includes('hit'));
  });
}

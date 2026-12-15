// Team minigames using the lib-b clock. Battle has its own suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const GAMEPLAY = new Set(['tick','start','finish','throw','power_shot','hit','wrong','coin_lose','jump','coin_one','coin_gain','coin_big','bonus']);
const IDS = (process.env.MINI_B_IDS || 'jailbreak-dodge,gpu-heist,pair-programming').split(',');
const KIND = { 'jailbreak-dodge': '1v3', 'gpu-heist': '1v3', 'pair-programming': '2v2' };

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
    if (res || t === 0 || Math.floor(t / dt) % 47 === 0) game.draw(g);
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
  for (const sound of new Set(out.sfxLog)) assert.ok(GAMEPLAY.has(sound), `${mod.id}: ${sound}`);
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
    assert.ok(soloWins >= 40 && teamWins >= 40, `${id}: soloWins=${soloWins} teamWins=${teamWins}`);
  });
}

const PAIR_LAYOUTS = [['A', 'A', 'B', 'B'], ['A', 'B', 'A', 'B'], ['B', 'A', 'A', 'B']];
for (const id of IDS.filter((i) => KIND[i] === '2v2')) {
  const mod = mods[id];
  test(`${id}: 2v2 team layouts x 50 seeds`, () => {
    let winsA = 0;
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
        if (w[0] === A[0]) winsA++;
        assert.deepEqual([...out.res.ranking.slice(0, 2)].sort(), w, `${id}: winning team ranked first`);
      }
    }
    assert.ok(winsA >= 30 && winsA <= 120, `blue won ${winsA}/150`);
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
function runDraw(mod, seed, players, drawEvery, viewerSeat = null) {
  const sfxLog = [];
  const base = mulberry32(seed);
  let inDraw = false, drawRng = 0, rngCalls = 0;
  const ctx = {
    width: 640, height: 360, players,
    get viewerSeat() { assert.ok(inDraw, '시점은 그릴 때만 읽는다'); return viewerSeat; },
    input: { down: () => false, pressed: () => false },
    sfx: (n) => sfxLog.push(n), rng: () => { if (inDraw) drawRng++; rngCalls++; return base(); }, speed: 1,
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
  return { res, ticks, sfxLog, drawRng, rngCalls };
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

// ---- round 3: juice is cosmetic: ctx.juice === false / ctx.bg give the same result at speed 1 and 8 ----
// The sim runs in fixed STEP ticks on the sim clock, so a hit-stop delays an early finish (all KO'd, target banked) by
// the frozen time it still owes; the result itself is identical and both runs stay within durationSec.
for (const id of IDS) {
  const mod = mods[id];
  test(`${id}: juice on/off and ctx.bg on/off give the same result over 50 seeds (speed 1 and 8, CPU-only)`, () => {
    const bg = { complete: true, naturalWidth: 640, naturalHeight: 360, width: 640, height: 360 };
    const go = (seed, juice, withBg, dt) => {
      const ctx = { width: 640, height: 360, players: makePlayers(4, TEAMS[KIND[id]]), input: { down: () => false, pressed: () => false },
        sfx() {}, rng: mulberry32(seed), speed: 1, juice, bg: withBg ? bg : null };
      const game = mod.create(ctx);
      const g = fakeG();
      let res = null, t = 0;
      while (!res && t < 60) { res = game.update(dt); if (res || Math.floor(t / dt) % 37 === 0) game.draw(g); t += dt; }
      return { res, t };
    };
    for (let seed = 1; seed <= 50; seed++) for (const dt of [1 / 60, 8 / 60]) {
      const ref = go(seed, false, false, 1 / 60);
      for (const [juice, withBg] of [[true, false], [true, true], [false, true], [false, false]]) {
        const out = go(seed, juice, withBg, dt);
        assert.deepEqual(out.res, ref.res, `${id}: seed ${seed} dt ${dt} juice ${juice} bg ${withBg} changed the result`);
        assert.ok(out.t <= mod.durationSec + 1e-6, `${id}: seed ${seed} took ${out.t.toFixed(2)} s`);
      }
    }
  });
}

// ---- R3-2a: lib-b flow: hit-stop freezes the sim, the owed steps are paid back, presses land on exactly one step ----
{
  const { makeJuiceFlow, makeJuice, STEP } = await import('../src/minigames/lib-b/common.mjs');
  const mkFlow = (input, players) => {
    const ctx = { width: 640, height: 360, players, input, sfx() {}, rng: mulberry32(1), speed: 1 };
    const fx = makeJuice(ctx);
    return { fx, flow: makeJuiceFlow(ctx, fx, 10) };
  };

  test('lib-b flow: hit-stop freezes the field, catches up afterwards, total steps fixed', () => {
    const { fx, flow } = mkFlow({ down: () => false, pressed: () => false }, makePlayers(2));
    let x = 0, hits = 0, frames = 0;
    const per = [];
    const step = (h, f) => { x += 100 * h; if (f.sinceGo >= 2 - 1e-9 && !hits) { hits++; fx.hitStop(90); } };
    let res = 0;
    while (!flow.carding && frames < 2000) {
      const before = x;
      flow.update(1 / 60, step);
      if (flow.playing || hits) per.push({ moved: x - before, stop: fx.hitStopActive });
      frames++;
      res++;
    }
    const hitAt = per.findIndex((p) => p.stop);
    assert.ok(hitAt >= 0, 'hit-stop started');
    // frames fully inside the hit-stop run 0 steps: the field (x) does not move
    const frozen = per.slice(hitAt + 1).findIndex((p) => !p.stop);
    assert.ok(frozen >= 4, `frozen frames ${frozen}`);
    for (const p of per.slice(hitAt + 1, hitAt + 1 + frozen)) assert.equal(p.moved, 0, 'field moved during hit-stop');
    // afterwards some frames run 2 steps (x1.5 pay-back), and the total is exactly playSec of sim time
    assert.ok(per.some((p) => p.moved > 100 * STEP * 1.5), 'no catch-up frame');
    assert.ok(Math.abs(x - 100 * 10) < 1e-6, `sim time ${x / 100} != 10`);
  });

  test('lib-b flow: a press during hit-stop acts once; a multi-step frame hands it to one step', () => {
    const players = makePlayers(2); players[0].cpu = false;
    let pressNow = false;
    const input = { down: () => false, pressed: (i, k) => pressNow && i === 0 && k === 'a' };
    for (const dt of [1 / 60, 8 / 60]) {
      const { fx, flow } = mkFlow(input, players);
      let got = 0, stopped = false, frames = 0;
      const step = (h, f) => {
        const c = f.human(players[0]);
        assert.ok(c, 'human controls');
        assert.equal(f.human(players[1]), null, 'CPU seat has no controls');
        if (c.pA) got++;
        if (f.sinceGo >= 1 - 1e-9 && !stopped) { stopped = true; fx.hitStop(90); }
      };
      while (!flow.carding && frames < 2000) {
        pressNow = dt < 0.1 ? fx.hitStopActive && got === 0 && frames % 2 === 0 : stopped && frames % 50 === 0 && got === 0;
        flow.update(dt, step);
        frames++;
      }
      assert.equal(got, 1, `dt ${dt}: press acted ${got} times`);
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

for (const id of IDS) {
  test(`${id}: 200시드 밸런스·5시점 결정성·8배속 재현`, t => {
    const mod = mods[id];
    let wins = 0, elapsed = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const players = makePlayers(4, TEAMS[mod.kind]);
      const a = run(mod, seed, players);
      checkResult(mod, a, players);
      const b = run(mod, seed, makePlayers(4, TEAMS[mod.kind]), {dt: 8 / 60});
      assert.deepEqual(b.res, a.res, `${id}: inconsistent seed ${seed}`);
      const shared = runDraw(mod, seed, players, 227, null);
      assert.equal(shared.drawRng, 0);
      assert.deepEqual(shared.res, a.res);
      for (const viewerSeat of [0,1,2,3]) {
        const pov = runDraw(mod, seed, makePlayers(4, TEAMS[mod.kind]), 211, viewerSeat);
        assert.deepEqual(pov, shared, `${id}: 시드 ${seed}, 시점 ${viewerSeat}`);
      }
      elapsed += a.t;
      if (a.res.winners.includes('p0')) wins++;
    }
    const minWins = mod.kind==='1v3' ? 84 : 80;
    t.diagnostic(`${id}: P1 ${wins}/200, 평균 ${(elapsed/200).toFixed(2)}초`);
    assert.ok(wins >= minWins && wins <= 200-minWins, `${id}: ${wins}/200`);
    if (id==='gpu-heist') assert.ok(elapsed/200>=20 && elapsed/200<=24);
  });
}

const titles = { 'jailbreak-dodge': 'Zeus Cannon', 'gpu-heist': 'Treasure Heist', 'pair-programming': 'Balloon Pump!' };

// Keyboard path through the real step clock. Also inspect what a player can actually see.
function humanRig(mod, n = 4) {
  const players = makePlayers(n, TEAMS[mod.kind]);
  players.forEach((p, index) => { p.cpu = false; p.seat = index + 4 - n; });
  let keys = [];
  const sfx = [], labels = [], images = [], bg = { width: 640, height: 360 };
  const key = (i, k) => keys.includes(i + k);
  let fresh = [];
  const ctx = { width: 640, height: 360, players, speed: 1, bg,
    input: { down: key, pressed: (i, k) => fresh.includes(i + k) }, rng: mulberry32(7), sfx: s => sfx.push(s) };
  const game = mod.create(ctx);
  const g = fakeG(), scales = [], stack = [], screen = [];
  let sx=1, sy=1, tx=0, ty=0;
  g.save = () => stack.push([sx,sy,tx,ty]);
  g.restore = () => { [sx,sy,tx,ty] = stack.pop(); };
  g.translate = (x,y) => { tx+=x*sx; ty+=y*sy; };
  g.globalAlpha = 1;
  g.scale = (x,y) => { sx*=x; sy*=y; if (x === y && x > 1) scales.push(x); };
  g.fillText = (s,x,y) => {
    labels.push([s,g.fillStyle,x,y]);
    screen.push([s,tx+x*sx,ty+y*sy]);
  };
  g.drawImage = (img, x, y) => images.push([img, x, y]);
  function draw(seat = null) {
    ctx.viewerSeat = seat;
    labels.length = images.length = scales.length = screen.length = 0;
    game.draw(g);
    assert.equal(images[0][0], bg);
    assert.doesNotMatch(labels.map(([s]) => s).join(' '), /\b(BANK|CI|DESYNC|NaN|H100|GPU|INJECTOR|EVICT)\b/i);
    return labels.map(([s]) => s);
  }
  function step(n, ...buttons) {
    fresh = buttons.filter(k => !keys.includes(k));
    keys = buttons;
    let result;
    for (let i = 0; i < n; i++) { result = game.update(1 / 60); fresh = []; }
    return result;
  }
  step(180);
  return { step, sfx, draw, labels, scales, screen, g, images, players, input:ctx.input };
}

for (const id of IDS) {
  test(`${id}: Round 5 seat tags use physical seats, not compact indices`, () => {
    const mod = mods[id];
    assert.equal(mod.title, titles[id]);
    const rig = humanRig(mod, 3);
    rig.step(60);
    const labels = rig.draw();
    for (const p of ['P2', 'P3', 'P4']) assert.ok(labels.includes(p), p);
    assert.ok(!labels.includes('P1'));
    assert.ok(rig.labels.some(([s, c]) => s === 'P4' && c === '#F28DC8'));
  });
}

if (mods['jailbreak-dodge']) {
  test('Zeus: 주자 시점은 아래쪽을 1.35배로 추적하되 이웃 두 명도 보인다', () => {
    const rig=humanRig(mods['jailbreak-dodge']);
    rig.step(60);
    const lanes=seat=>{
      rig.draw(seat);
      assert.ok(rig.scales.includes(1.35));
      const tags=rig.screen.filter(([s,,y])=>/^P[234]$/.test(s) && y>40);
      assert.equal(tags.length,3);
      assert.ok(tags.every(([,x,y])=>x>15 && x<625 && y<290));
      return tags.map(([,x])=>x);
    };
    assert.ok(lanes(1)[1]>lanes(2)[1] && lanes(2)[1]>lanes(3)[1]);
    rig.draw(); assert.ok(!rig.scales.includes(1.35));
  });
  test('Zeus: 포인터는 실제 솔로의 입력 인덱스에 연결되고 반동 줌은 솔로만 받는다', () => {
    const rig=humanRig(mods['jailbreak-dodge'],3);
    rig.input.pointer=i=>{assert.equal(i,0);return {x:402.5,y:272};};
    rig.step(60); rig.step(1,'0a'); rig.draw(1);
    assert.ok(rig.scales[0]>1 && rig.scales[0]<1.1);
    rig.draw(); assert.ok(!rig.scales.length);
    rig.step(38,'0a');
    assert.equal(rig.sfx.filter(s=>s==='throw').length,1);
    rig.step(2,'0a');
    assert.equal(rig.sfx.filter(s=>s==='throw').length,2);
    rig.step(20);
    assert.ok(rig.sfx.includes('hit'), '마우스로 오른쪽 주자를 조준할 수 있다');
  });
  test('Zeus: Up and B wind up before thunder; A fires and a runner can roll', () => {
    for (const key of ['up', 'back', 'b']) {
      const { step, sfx, draw } = humanRig(mods['jailbreak-dodge']);
      step(1, '0a', '1a');
      assert.ok(sfx.includes('jump'));
      assert.ok(sfx.includes('throw'));
      step(30);
      step(1, '0' + key);
      step(15); draw();
      assert.ok(!sfx.includes('power_shot'));
      step(30);
      assert.equal(sfx.filter(s => s === 'power_shot').length, 1);
    }
  });
}

if (mods['gpu-heist']) {
  test('Treasure: 좌우 끝의 도둑도 40% 넓어진 조명으로 확인하고, 보물 목표는 12다', () => {
    const rig = humanRig(mods['gpu-heist']);
    const paths = [];
    rig.g.lineTo = (x, y) => paths.push([x, y]);
    assert.ok(rig.draw(0).includes('0 / 12'));
    const edge = paths.find(([x,y]) => x === 336 && y > 200);
    assert.ok(edge && Math.abs(Math.atan(edge[1]/edge[0]) - 1.4*Math.atan(112/240)) < 1e-6);
    rig.step(24, '1right', '1up');
    assert.ok(rig.draw(0).includes('P2'));
  });
  test('Treasure: 어둠 속 운반자만 54틱마다 금빛 파동을 내고 납품하면 멎는다', () => {
    const rig = humanRig(mods['gpu-heist']);
    rig.step(1,'0right');
    let goldRings;
    let circle = false;
    rig.g.beginPath = () => { circle = false; };
    rig.g.arc = (x,y,r) => { circle = !x && !y && r >= 16; };
    rig.g.stroke = () => { if (circle && rig.g.strokeStyle === '#FFBD27') goldRings++; };
    const rings = () => {
      goldRings = 0;
      assert.ok(!rig.draw(0).includes('P2'));
      return goldRings;
    };
    const idle = rings();
    for (let i = 0; i < 70 && !rig.sfx.includes('coin_one'); i++) rig.step(1,'1right');
    assert.ok(rig.sfx.includes('coin_one'));
    assert.ok(rings() >= idle + 2);
    rig.step(53); assert.equal(rings(), idle);
    rig.step(1); assert.ok(rings() >= idle + 2);
    assert.equal(rig.sfx.filter(s => s === 'coin_one').length, 2);
    rig.step(95, '1left'); assert.ok(rig.sfx.includes('coin_gain'));
    rig.step(13); assert.equal(rings(), idle);
  });
  test('Treasure: 태클로 보물을 잃으면 1.1초 동안 다시 움직일 수 없다', () => {
    const rig = humanRig(mods['gpu-heist']);
    rig.step(58, '1right');
    rig.step(17, '0up');
    rig.step(1, '0left', '0a');
    for (let i=0; i<14 && !rig.sfx.includes('coin_lose'); i++) rig.step(1);
    assert.ok(rig.sfx.includes('coin_lose'));
    const stunned = () => rig.draw().includes('★');
    rig.step(65, '1left'); assert.ok(stunned());
    rig.step(2, '1left'); assert.ok(!stunned());
  });
  test('Treasure: 경비의 빛이 닿지 않으면 몸·이름표를 숨기고 대시 시작점에만 0.45초 파동을 남긴다', () => {
    const rig = humanRig(mods['gpu-heist']);
    const drawn = i => rig.images.some(([img]) => rig.players[i].frames.includes(img));
    rig.step(38,'2right');
    assert.ok(rig.draw(0).includes('P3') && drawn(2));
    rig.step(1,'0right');
    assert.ok(!rig.draw(0).includes('P3') && !drawn(2));
    for (const seat of [null,1,2,3]) { rig.draw(seat); assert.ok(drawn(2)); }
    const rings=[];
    rig.g.arc = (x,y,r) => { if (x===0 && y===0 && r>=11) rings.push(r); };
    const count = () => {
      rings.length=0;
      assert.ok(!rig.draw(0).includes('P3') && !drawn(2));
      return rings.length;
    };
    const idle=count();
    rig.step(1,'2right','2a'); assert.equal(count(),idle+2);
    rig.step(26); assert.equal(count(),idle+2);
    rig.step(1); assert.equal(count(),idle);
  });
  test('Treasure: 경비와 도둑은 실제 좌석을 추적하고 도둑에게만 금고·경비 방향을 표시한다', () => {
    const rig = humanRig(mods['gpu-heist'], 3);
    rig.step(60);
    assert.ok(!rig.draw(1).includes('VAULT'));
    assert.ok(rig.scales.includes(1.05));
    const thief = rig.draw(3);
    assert.ok(thief.includes('VAULT') && thief.includes('GUARD'));
    assert.ok(rig.scales.includes(1.28));
    assert.ok(!rig.draw().includes('VAULT'));
    assert.ok(!rig.scales.includes(1.05) && !rig.scales.includes(1.28));
  });
  test('Treasure: diamond relocates four times while idle; guard tackles with A', () => {
    const { step, sfx, draw } = humanRig(mods['gpu-heist']);
    step(1, '0a');
    assert.ok(sfx.includes('jump'));
    for (let i = 0; i < 60; i++) { step(30); draw(); }
    assert.equal(sfx.filter(s => s === 'coin_big').length, 4);
  });
  test('Treasure: A dodges along the held direction for 0.18 s; cooldown starts on press', () => {
    const mod = mods['gpu-heist'];
    const { step, sfx, draw, labels } = humanRig(mod);
    const x = () => { draw(); return labels.find(([s]) => s === 'P2')[2]; };
    const start = x();
    step(1, '1left', '1right', '1a');
    assert.equal(x(), start);
    assert.ok(!sfx.includes('jump'));
    step(1); step(1, '1right', '1a');
    step(10);
    assert.ok(x() - start > 55, 'burst travels farther than running');
    const stop = x();
    step(59);
    assert.equal(x(), stop, 'no continued slide after 11 simulation ticks');
    step(1, '1a');
    assert.equal(sfx.filter(s => s === 'jump').length, 1, 'not ready after 70 ticks');
    step(1); step(1, '1a');
    assert.equal(sfx.filter(s => s === 'jump').length, 2, 'ready after 72 ticks');
    assert.ok(x() > stop, 'neutral dodge uses the last facing');
    assert.match(mod.controls, /Thieves:.*A.*dash/i);
  });
  test('Treasure: only a well-timed dodge slips through the tackle', () => {
    const hit = (approach, ...keys) => {
      const rig = humanRig(mods['gpu-heist']);
      rig.step(approach,'2right');
      rig.step(1,'0a',...keys); rig.step(14);
      return rig.sfx.includes('hit');
    };
    // 달리기 185px/s에서 각각 약 151px, 126px 접근한 뒤 회피한다.
    assert.ok(hit(49));
    assert.ok(!hit(49,'2a','2right'));
    assert.ok(hit(41,'2a','2right'), 'evade wears off before the burst ends');
  });
  test('Treasure: a thief can pick up a coin, return it and score at the left arch', () => {
    const { step, sfx, draw } = humanRig(mods['gpu-heist']);
    step(92, '1right'); draw();
    assert.ok(sfx.includes('coin_one'));
    step(135, '1left');
    assert.ok(sfx.includes('coin_gain'));
    assert.ok(draw().some(s => /^1\s*\//.test(s)));
  });
}

if (mods['pair-programming']) {
  const pump = mods['pair-programming'];
  const gauges = rig => rig.draw().filter(s=>/^\d+ L$/.test(s)).map(s=>parseInt(s));
  const mash = (rig, n, ...buttons) => {
    for (let i=0; i<n; i++) { rig.step(1,...buttons); rig.step(9); }
  };
  test('Pump: 두 풍선이 한 무대에서 커지고 내 팀 쪽으로 시점이 치우친다', () => {
    const rig = humanRig(pump);
    rig.step(60);
    const positions = seat => {
      assert.deepEqual(rig.draw(seat).filter(s => /^P[1-4]$/.test(s)), ['P1','P2','P3','P4']);
      return rig.screen.filter(([s]) => /^P[1-4]$/.test(s)).map(([,x]) => x);
    };
    const shared = positions(null), blue = positions(0);
    assert.equal(rig.scales[0],1.28);
    const red = positions(2);
    for (const xs of [blue,red,shared]) {
      for (const x of [(xs[0]+xs[1])/2,(xs[2]+xs[3])/2]) assert.ok(x>40 && x<600, `풍선 중심 ${x}`);
      assert.ok(xs[1]>0 && xs[2]<640, '맞은편 펌프가 보인다');
    }
    assert.ok(blue[0]>red[0] && blue[0]>24 && red[3]<616);
    mash(rig, 20, '2a', '3a');
    const own = rig.draw(3);
    assert.ok(rig.scales[0] > 1.05 && rig.scales[0] < 1.28);
    assert.ok(own.includes('SYNC FEVER ×2!') && own.includes('RIVAL'));
    assert.ok(rig.draw(1).includes('76 L'));
  });
  test('Pump: 0.18초 안에 서로 다른 펌프를 맞춰야 피버를 잇는다', () => {
    const rig=humanRig(pump);
    for (let i=0;i<3;i++) {
      rig.step(1,'0a'); rig.step(9); rig.step(1,'1a'); rig.step(9);
    }
    assert.ok(rig.draw().includes('SYNC FEVER ×2!'));
    rig.step(1,'0a'); rig.step(11);
    assert.ok(!rig.draw().includes('SYNC FEVER ×2!'));
    for (let i=0;i<5;i++) {
      rig.step(1,'0a','1a'); rig.step(4); rig.step(1,'0a'); rig.step(4);
    }
    assert.ok(!rig.draw().includes('SYNC FEVER ×2!'), '같은 박자를 재사용할 수 없다');
  });
  test('Pump: 한 명만 10Hz로 연타해도 CPU 콤비를 이기는 문제를 막는다', t => {
    let wins=0;
    for (let seed=1;seed<=30;seed++) {
      const players=makePlayers(4,TEAMS['2v2']); players[0].cpu=false;
      let frame=0;
      const game=pump.create({players,rng:mulberry32(seed),sfx(){},input:{down:()=>false,
        pressed:(i,k)=>i===0 && k==='a' && frame%6===0}});
      let result;
      for (;frame<1500 && !result;frame++) result=game.update(1/60);
      if (result.winners.includes('p0')) wins++;
      game.dispose();
    }
    t.diagnostic(`단독 연타 ${wins}/30`);
    assert.ok(wins<15);
  });
  test('Pump: A, up or down pump on edges only; idle teammate cannot trigger fever', () => {
    for (const button of ['a','up','down']) {
      const rig = humanRig(pump);
      mash(rig, 12, '0'+button);
      assert.deepEqual(gauges(rig), [12,0]);
      assert.ok(!rig.sfx.includes('bonus'));
      assert.ok(!rig.draw().includes('SYNC FEVER ×2!'));
      assert.deepEqual(rig.step(1800).winners, ['p0','p1'], 'highest fill wins at timeout');
    }
    const rig = humanRig(pump);
    rig.step(100, '0a', '0up', '0down', '2left');
    assert.deepEqual(gauges(rig), [1,0], 'held inputs cannot auto-pump');
    rig.step(1); mash(rig, 5, '0a', '0up', '0down', '2left');
    assert.deepEqual(gauges(rig), [6,0], 'one stroke per player per step');
  });
  test('Pump: both partners must keep mashing to double strokes; passing 200 L never ends the round', () => {
    const rig = humanRig(pump);
    mash(rig, 6, '2up', '3down');
    assert.ok(rig.draw().includes('SYNC FEVER ×2!'));
    assert.equal(rig.sfx.filter(s => s === 'bonus').length, 1);
    const initial = gauges(rig)[1];
    mash(rig, 4, '2a', '3a');
    assert.equal(gauges(rig)[1] - initial, 16, 'each new stroke counts twice');
    mash(rig, 6, '2a');
    assert.ok(!rig.draw().includes('SYNC FEVER ×2!'));
    mash(rig, 50, '2down', '3a');
    assert.ok(gauges(rig)[1] >= 200, 'past the old 200 cap');
    assert.ok(!rig.sfx.includes('hit') && !rig.sfx.includes('finish'), 'no early pop or finish');
    assert.ok(!rig.step(60), 'still pumping after the cap');
    const result = rig.step(1800);
    assert.ok(rig.sfx.includes('hit'), 'the losing balloon pops at the horn');
    assert.deepEqual(result.winners, ['p2','p3']);
  });
  test('Pump (timed): passing the old 200 cap never ends early, the bigger balloon wins, seeds replay exactly', () => {
    const play = (seed, human) => {
      const players=makePlayers(4,TEAMS['2v2']);
      if (human) players[2].cpu=players[3].cpu=false;
      let frame=0, rngCalls=0, finishAt=null;
      const base=mulberry32(seed);
      const game=pump.create({players,speed:1,rng:()=>{rngCalls++;return base();},
        sfx:n=>{ if (n==='finish' && finishAt==null) finishAt=game.state.left; },
        input:{down:()=>false, pressed:(i,k)=>human && (i===2||i===3) && k==='a' && frame%4===(i-2)*2}});
      let result, over=null;
      for (;frame<1800 && !result;frame++) {
        result=game.update(1/60);
        const st=game.state;
        if (over==null && Math.max(...st.air)>=200 && st.phase==='play') over=st.left;
      }
      return {result, state:game.state, rngCalls, over, finishAt};
    };
    const r=play(3,true);
    assert.ok(r.over>3, `red reached 200 L with ${r.over}s left`);
    assert.equal(r.finishAt,0,'finish only at the time limit');
    assert.ok(r.state.air[1]>r.state.air[0] && r.state.air[1]>=300, `air ${r.state.air}`);
    assert.deepEqual(r.result.winners,['p2','p3']);
    assert.deepEqual(r.state.popped,[true,false],'the losing balloon pops at the horn');
    for (let seed=1;seed<=12;seed++) {
      const a=play(seed,false), b=play(seed,false);
      assert.deepEqual(a.result,b.result); assert.equal(a.rngCalls,b.rngCalls); assert.deepEqual(a.state,b.state);
      assert.equal(a.finishAt,0);
      const [blue,red]=a.state.air;
      if (blue!==red) assert.deepEqual(a.result.winners, blue>red ? ['p0','p1'] : ['p2','p3'], `seed ${seed} ${blue}-${red}`);
    }
  });
}

// mini-a minigames: contract tests (4 CPU seats, 2 seats, determinism, draw smoke).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const IDS = ['token-rush', 'context-overflow', 'rate-limit-dash', 'merge-conflict'];
const TITLES = ['Lead Out!', 'Bumper Island', 'Sky Launch', 'Hot Potato Bomb'];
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
    assert.equal(mod.title, TITLES[IDS.indexOf(id)]);
    assert.match(mod.controls, /A: (Dash|Charge|Jump|Mash|Lock)/i);
    assert.doesNotMatch(mod.rules, /429|throttle|overhang|merge|\?!/i);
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
    const b = run(mod, 3, 4, { dt: 8 / 60 }).res;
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

// ---- juice kit: cosmetic for CPU-only games (on vs off same result, both clocks), ctx.bg draw-only (C1) ----
function runOpts(mod, seed, { juice = true, bg = null, dt = DT } = {}) {
  const sfx = [];
  const ctx = makeCtx(seed, 4, sfx);
  if (!juice) ctx.juice = false;
  if (bg) ctx.bg = bg;
  const inst = mod.create(ctx);
  const g = fakeG();
  let res = null, t = 0;
  while (!res && t < CAP) { res = inst.update(dt); t += dt; inst.draw(g); }
  inst.dispose();
  return { res, t, g };
}
for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;
  test(`${id}: juice on vs off -> same result over 20 seeds (speed 1 and 8), ctx.bg never changes it`, () => {
    for (let s = 1; s <= 20; s++) for (const dt of [DT, 8 / 60]) {
      const on = runOpts(mod, s, { dt }), off = runOpts(mod, s, { juice: false, dt });
      assert.deepEqual(off.res, on.res, `${id}: seed ${s} dt ${dt} result depends on juice`);
      assert.ok(on.t <= mod.durationSec + 1e-6 && off.t <= mod.durationSec + 1e-6, `${id}: seed ${s} over durationSec`);
    }
    const bg = { complete: true, naturalWidth: 640, width: 640, height: 360 };
    const a = runOpts(mod, 4), b = runOpts(mod, 4, { bg });
    assert.deepEqual(b.res, a.res, `${id}: ctx.bg changed the result`);
    assert.ok(b.g.calls.drawImage > a.g.calls.drawImage, `${id}: ctx.bg never drawn`);
  });
}

// Recording 2D context: logs fillRect colours, fillText strings and drawImage centres (world coords) in order.
// It tracks translate/scale/save/restore because the juice kit draws sprites around their own origin.
function recG() {
  const log = [];
  let m = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const pt = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const g = { log, fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', globalAlpha: 1, lineWidth: 1,
    imageSmoothingEnabled: true, measureText: (s) => ({ width: String(s).length * 6 }), createLinearGradient: () => ({ addColorStop() {} }) };
  for (const k of ['strokeRect', 'clearRect', 'strokeText', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'rect', 'fill', 'stroke',
    'rotate', 'clip']) g[k] = () => {};
  g.save = () => stack.push(m);
  g.restore = () => { m = stack.pop() || [1, 0, 0, 1, 0, 0]; };
  g.translate = (x, y) => { m = [m[0], m[1], m[2], m[3], m[4] + m[0] * x + m[2] * y, m[5] + m[1] * x + m[3] * y]; };
  g.scale = (x, y) => { m = [m[0] * x, m[1] * x, m[2] * y, m[3] * y, m[4], m[5]]; };
  g.setTransform = (a, b, c, d, e, f) => { m = typeof a === 'number' ? [a, b, c, d, e, f] : [1, 0, 0, 1, 0, 0]; };
  g.fillRect = (x, y, w, h) => log.push({ op: 'rect', c: String(g.fillStyle).toUpperCase(), x, y, w, h });
  g.fillText = (s, x, y) => log.push({ op: 'text', s: String(s), c: String(g.fillStyle).toUpperCase(), x, y });
  g.drawImage = (img, x, y, w = 0, h = 0) => { const [x0, y0] = pt(x, y), [x1, y1] = pt(x + w, y + h); log.push({ op: 'img', x: (x0 + x1) / 2, y: Math.max(y0, y1) }); };
  return g;
}
const GOLD = '#F5C542', PINK = '#F28DC8';

// ---- D2/D3: colours by p.seat (fallback p.index), P4 pink, no gold outside coins/tokens ----
// Seats 1..3 on compact indices 0..2 (seat 0 OFF): the shared lib-a tag() still colours by index (shell scope),
// so with indices 0..2 any gold or pink seen here comes from the module itself.
for (const id of IDS) {
  const mod = (await import(`../src/minigames/${id}.mjs`)).default;
  test(`${id}: D2/D3 seat colours (P4 pink by seat), no player wears reward gold`, () => {
    const ctx = makeCtx(5, 3);
    ctx.players.forEach((p, i) => { p.seat = i + 1; });
    const inst = mod.create(ctx);
    const g = recG();
    for (let k = 0; k < 60 * 12; k++) { inst.update(DT); if (k % 30 === 0) inst.draw(g); }
    inst.dispose();
    const cols = new Set(g.log.map((e) => e.c));
    assert.ok(cols.has(PINK), `${id}: seat 3 (P4) colour ${PINK} never drawn`);
    // The shared kit uses gold pixels for the crown. Stylus fittings are separate from seat tags.
    const gold = g.log.filter((e) => e.c === GOLD && !(e.op === 'rect' && e.w === 1 && e.h === 1));
    assert.equal(gold.length, 0, `${id}: gold drawn outside rewards`);
  });
}

test('token-rush: the personal view keeps all four lanes and marks the viewer’s gap to 1st', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  const ctx = makeCtx(9, 4);
  ctx.viewerSeat = 2;
  ctx.players.forEach(p => { p.cpu = false; });
  let tap = false;
  ctx.input.pressed = (i, key) => tap && i === 2 && key === 'a';
  const game = mod.create(ctx);
  function frame() {
    const g = recG(); game.draw(g);
    const sprites = g.log.filter(e => e.op === 'img' && e.x > 20 && e.x < 120);
    assert.equal(sprites.length, 4, 'every pilot stays on screen');
    return { words: g.log.filter(e => e.op === 'text').map(e => e.s), lens: g.log.filter(e => /^\d+ mm$/.test(e.s)).map(e => e.s) };
  }
  game.update(108 * DT);
  assert.ok(frame().words.includes('P3 · YOU'));
  for (let i = 0; i < 14; i++) {
    tap = true; game.update(DT); tap = false; game.update(8 * DT);
  }
  game.update(18 * DT);
  const mid = frame();
  // 14탭(9틱 간격): 2 mm × 4 + Fever 3 mm × 10, 20·40 mm 눈금 뒤 탭이 금색 박자에 걸려 +6 × 2.
  assert.deepEqual(mid.lens, ['0 mm', '0 mm', '50 mm', '0 mm']);
  assert.ok(mid.words.includes('LEADING'));
  game.dispose();
});

test('Lead Out!: (a) passing 100 mm never ends the game; the horn ends it at exactly PLAY seconds', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  const ctx = makeCtx(3, 2);
  ctx.players.forEach(p => { p.cpu = false; });
  let tick = 0;
  ctx.input.pressed = (i, k) => i === 0 && k === 'a' && tick % 7 === 0;
  const game = mod.create(ctx);
  let res = null, over100 = null;
  for (; !res && tick < mod.durationSec * 60; tick++) {
    res = game.update(DT);
    const g = recG(); game.draw(g);
    const len = g.log.filter(e => /^\d+ mm$/.test(e.s)).map(e => parseInt(e.s))[0];
    if (over100 == null && len > 100) over100 = tick;
  }
  assert.ok(over100 != null && over100 < 108 + 9 * 60, `passed 100 mm at tick ${over100}`);
  assert.ok(res, 'result by durationSec');
  assert.deepEqual(res.winners, ['p0']);
  // 끝은 카운트다운 1.8 s + 12 s + 슬로모·카드뿐이다(조기 종료 없음).
  assert.ok(tick >= (1.8 + 12) * 60, `ended at tick ${tick}`);
  game.dispose();
});

test('Lead Out!: (b) fast mashing beats slow mashing; (c) same seed replays the same game', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  function duel(seed, fast, slow) {
    const ctx = makeCtx(seed, 2), sfx = [];
    ctx.sfx = n => sfx.push(n);
    ctx.players.forEach(p => { p.cpu = false; });
    let tick = 0;
    ctx.input.pressed = (i, k) => k === 'a' && tick % (i === 0 ? fast : slow) === 0;
    const game = mod.create(ctx);
    let res = null;
    for (; !res; tick++) res = game.update(DT);
    game.dispose();
    return { res, sfx, tick };
  }
  assert.deepEqual(duel(5, 7, 12).res.winners, ['p0']);
  assert.deepEqual(duel(5, 12, 7).res.winners, ['p1']);
  for (let s = 1; s <= 5; s++) {
    const a = run(mod, s), b = run(mod, s);
    assert.deepEqual([b.res, b.sfx, b.t], [a.res, a.sfx, a.t], `seed ${s}`);
  }
  assert.deepEqual(duel(9, 7, 9), duel(9, 7, 9));
});

test('Lead Out!: (d) draw never calls ctx.rng, in shared, personal and comparison frames', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  for (const seat of [null, 0, 3]) {
    const ctx = makeCtx(11, 4), base = ctx.rng;
    let drawing = false, bad = 0, calls = 0;
    ctx.rng = () => { if (drawing) bad++; calls++; return base(); };
    ctx.viewerSeat = seat;
    const game = mod.create(ctx);
    let res = null;
    for (let f = 0; !res; f++) {
      res = game.update(DT);
      if (f % 3 === 0) { const before = calls; drawing = true; game.draw(recG()); drawing = false; assert.equal(calls, before); }
    }
    drawing = true; game.draw(recG()); drawing = false;
    assert.equal(bad, 0, `seat ${seat}`);
    game.dispose();
  }
});

for (const id of ['token-rush', 'rate-limit-dash']) test(`${id}: 개인 표시는 초상화 띠와 키 안내 사이를 침범하지 않는다`, async () => {
  const { default: mod } = await import(`../src/minigames/${id}.mjs`);
  for (const seat of [0,1,2,3]) {
    const ctx = makeCtx(9, 4);
    ctx.viewerSeat = seat; ctx.drawHead = () => {};
    const game = mod.create(ctx);
    for (const steps of [1, 150]) {
      game.update(steps * DT);
      const g = recG(); game.draw(g);
      const tag = g.log.find(l => l.s === `P${seat+1} · YOU`);
      assert.ok(tag && tag.x - 30 > 85 && tag.x + 30 < 199, '제목과 첫 초상화 사이 전용 공간');
    }
    game.dispose();
  }
});

test('Lead Out!: 버튼이 복귀하기 전의 15 Hz 연타는 중복으로 눌리지 않는다', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  const ctx = makeCtx(7, 4);
  ctx.players.forEach(p => { p.cpu = false; });
  const game = mod.create(ctx);
  game.update(108 * DT);
  for (let f=0; f<24; f++) {
    ctx.input.pressed = (i,k) => k === 'a' && (i === 0 ? f % 4 === 0 : i === 1 && f % 8 === 0);
    game.update(DT);
  }
  const g = recG(); game.draw(g);
  assert.deepEqual(g.log.filter(l => /^\d+ mm$/.test(l.s)).map(l => l.s), ['6 mm', '6 mm', '0 mm', '0 mm']);
  game.dispose();
});

test('token-rush: all four tags remain distinct above the bouncing clickers', async () => {
  const { default: mod } = await import('../src/minigames/token-rush.mjs');
  const game = mod.create(makeCtx(7, 4));
  for (let frame = 1; frame <= 480; frame++) {
    game.update(DT);
    if (frame < 108 || frame % 6) continue;
    const g = recG();
    game.draw(g);
    if (g.log.some(e => e.s === 'FINISH!')) break;
    const tags = g.log.filter(e => e.op === 'text' && /^P[1-4]$/.test(e.s));
    assert.equal(tags.length, 4);
    for (const [i, a] of tags.entries()) for (const b of tags.slice(i + 1)) {
      assert.ok(Math.abs(a.y - b.y) >= 11 || Math.abs(a.x - b.x) >= 22, `${frame}: ${a.s} covers ${b.s}`);
    }
  }
  game.dispose();
});

test('rate-limit-dash: a local scrub equals one relay edge, including batched steps and simultaneous clicks', async () => {
  const { default: mod } = await import('../src/minigames/rate-limit-dash.mjs');
  const ctx = makeCtx(7, 2);
  ctx.players.forEach((p, i) => { p.cpu = false; p.seat = i * 2 + 1; });
  let swipe = 0, edge;
  ctx.input.swipe = i => i === 1 ? swipe : 0;
  ctx.input.pressed = (i, key) => i === 1 && key === edge;
  const game = mod.create(ctx);
  game.update(108 * DT);
  for (const [dx, key, expected] of [[13, null, 0], [14, null, 3], [-32, null, 6], [36, 'right', 9],
    [-50, 'a', 12], [0, 'right', 15], [0, 'left', 18]]) {
    swipe = dx; edge = key;
    game.update(2 * DT);
    const g = recG(); game.draw(g);
    assert.deepEqual(g.log.filter(e => /^\d+%$/.test(e.s)).map(e => e.s), ['0%', `${expected}%`]);
  }
  game.dispose();
});

test('rate-limit-dash: identical inputs keep all four gliders and tags readable at a dead heat', async () => {
  const { default: mod } = await import('../src/minigames/rate-limit-dash.mjs');
  const ctx = makeCtx(7, 4);
  ctx.players.forEach(p => { p.cpu = false; });
  let frame = 0;
  ctx.input = { down: () => false, pressed: (i, k) => k === 'a' && frame % 9 === 0 };
  const inst = mod.create(ctx);
  for (; frame < 850; frame++) {
    inst.update(DT);
    if (frame % 5) continue;
    const g = recG(); inst.draw(g);
    const sprites = g.log.filter(e => e.op === 'img');
    const tags = g.log.filter(e => e.op === 'text' && /^P[1-4]$/.test(e.s));
    assert.equal(sprites.length, 4);
    assert.deepEqual(tags.map(t => t.s).sort(), ['P1', 'P2', 'P3', 'P4']);
    for (const [i, s] of sprites.entries()) for (const b of sprites.slice(i + 1)) {
      assert.ok(Math.abs(s.y - b.y) >= 36 || Math.abs(s.x - b.x) >= 36, `gliders overlap at frame ${frame}`);
    }
    for (const [i, s] of tags.entries()) for (const b of tags.slice(i + 1)) {
      assert.ok(Math.abs(s.y - b.y) >= 14 || Math.abs(s.x - b.x) >= 24, `tags overlap at frame ${frame}`);
    }
  }
  inst.dispose();
});

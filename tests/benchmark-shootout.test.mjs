import test from 'node:test';
import assert from 'node:assert/strict';
import arena from '../src/minigames/benchmark-shootout.mjs';
import { rngFrom } from '../src/ui/util.mjs';

const dt = 1 / 60;
function rig(seed = 7, { cpu = false, n = 4, juice = true, bg = null } = {}) {
  const players = Array.from({ length: n }, (_, index) => ({ index, cpu, id: `p${index}`, frames: [{}, {}, {}, {}] }));
  const keys = players.map(() => new Set());
  const rng = rngFrom(seed), sfx = [];
  let calls = 0;
  const held = (i, k) => keys[i].has(k);
  const game = arena.create({ players, input: { down: held, pressed: held }, sfx: k => sfx.push(k),
    width: 640, height: 360, bg, juice, rng() { calls++; return rng(); } });
  return { game, keys, sfx, get calls() { return calls; } };
}

function play(h, speed = 1, before = null) {
  let res;
  for (let k = 0; k < Math.floor(arena.durationSec / (speed * dt)) && !res; k++) {
    before?.(h.game.state, k);
    res = h.game.update(dt * speed);
  }
  assert.ok(res, 'must finish including the winner card');
  assert.equal(res.winners.length, 1);
  assert.equal(res.winners[0], res.ranking[0]);
  assert.deepEqual([...res.ranking].sort(), h.keys.map((_, i) => `p${i}`));
  return res;
}

test('Laser Spin Arena: survival order is the battle payout order, last out first', () => {
  assert.equal(arena.id, 'benchmark-shootout');
  assert.equal(arena.kind, 'battle');
  assert.equal(arena.title, 'Laser Spin Arena');
  const h = rig(), result = play(h);
  const order = h.game.state.players.slice().sort((a, b) => (b.outAt ?? Infinity) - (a.outAt ?? Infinity));
  assert.equal(order.filter(s => s.outAt == null).length, 1);
  assert.deepEqual(result.ranking, order.map(s => s.id));
  assert.deepEqual(h.sfx.slice(0, 4), ['tick', 'tick', 'tick', 'start']);
  assert.equal(h.sfx.filter(k => k === 'finish').length, 1);
});

test('A clears the first lethal sweep, with takeoff, apex and landing', () => {
  const idle = rig(), first = play(idle).ranking.at(-1);
  const index = Number(first.slice(1)), danger = idle.game.state.players[index].outAt;
  const h = rig(); let jumped = false, peak = 0, landed = false;
  const res = play(h, 1, st => {
    const me = st.players[index];
    h.keys[index].clear();
    if (!jumped && st.t >= danger - 0.28) { h.keys[index].add('a'); jumped = true; }
    peak = Math.max(peak, me.height);
    if (peak > 20 && me.height === 0 && me.outAt == null) landed = true;
  });
  assert.ok(landed);
  assert.ok(h.game.state.players[index].clears > 0);
  assert.equal(res.winners[0], first);
});

test('human movement can physically bump a stationary rival before the beam arrives', () => {
  const h = rig(3);
  h.game.update(3);
  const st = h.game.state;
  const pair = st.players.filter(p => p.y > 0).sort((a, b) => a.x - b.x);
  const mover = Number(pair[0].id.slice(1)), target = Number(pair[1].id.slice(1));
  h.keys[mover].add('right');
  for (let i = 0; i < 120 && !h.game.state.players[target].bumps; i++) h.game.update(dt);
  assert.ok(h.game.state.players[target].bumps > 0);
  assert.notEqual(h.game.state.players[target].x, pair[1].x);
});

test('spin accelerates; reversals and second beam are warned before they become dangerous', () => {
  let reversed = false, doubled = false, initialSpeed = 0;
  for (let seed = 1; seed <= 30 && !(reversed && doubled); seed++) {
    const h = rig(seed, { cpu: true });
    let prev;
    play(h, 1, st => {
      if (st.phase !== 'play') return;
      if (!prev) initialSpeed = st.speed;
      if (prev && st.direction !== prev.direction) {
        assert.equal(prev.warning, 'reverse');
        assert.ok(st.speed > initialSpeed); reversed = true;
      }
      if (prev && st.beams > prev.beams) { assert.equal(prev.warning, 'double'); doubled = true; }
      prev = st;
    });
  }
  assert.ok(reversed && doubled);
});

test('seeded CPU rankings at 1x/8x, 2–4 seats, drawing and juice on/off', () => {
  const leaders = new Set();
  for (let seed = 1; seed <= 50; seed++) for (const n of [2, 3, 4]) {
    const bg = {}, h = rig(seed, { n, bg, cpu: true });
    let backgrounds = 0;
    const g = new Proxy({ globalAlpha: 1, drawImage(img) { if (img === bg) backgrounds++; } },
      { get: (obj, k) => obj[k] ?? (() => {}) });
    const normal = play(h, 1, (st, i) => {
      if (i % 80) return;
      const calls = h.calls;
      h.game.draw(g);
      assert.equal(h.calls, calls);
      assert.deepEqual(h.game.state, st);
    });
    assert.ok(backgrounds > 0);
    for (const juice of [true, false]) assert.deepEqual(play(rig(seed, { n, cpu: true, juice }), 8), normal);
    if (n === 4) leaders.add(normal.winners[0]);
  }
  assert.equal(leaders.size, 4);
});

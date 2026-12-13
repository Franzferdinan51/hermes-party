import test from 'node:test';
import assert from 'node:assert/strict';
import arena from '../src/minigames/benchmark-shootout.mjs';
import tug from '../src/minigames/tug-of-weights.mjs';
import duel from '../src/minigames/gradient-descent.mjs';
import { Input } from '../src/ui/input.mjs';
import { rngFrom } from '../src/ui/util.mjs';

const DT = 1 / 60;
function match(mod, seed = 1, humans = 2) {
  const input = new Input();
  const players = Array.from({ length: mod.kind === 'duel' ? 2 : 4 }, (_, index) =>
    ({ id: `p${index}`, index, seat: index, cpu: index >= humans }));
  const game = mod.create({ players, rng: rngFrom(seed), width: 640, height: 360,
    input: input.view(players.map(p => p.seat)), sfx() {} });
  function step(...press) {
    for (const key of press) input.fresh.add(key);
    const result = game.update(DT);
    input.endStep();
    return result;
  }
  function until(fn) {
    for (let f = 0; f < mod.durationSec * 60; f++) {
      if (fn(game.state)) return game.state;
      if (step()) break;
    }
    assert.fail('condition not reached');
  }
  return { input, game, step, until };
}

for (const mod of [arena, tug, duel]) {
  test(`${mod.title}: 30 seeds, blind 10 Hz vs CPU or CPU draw rate`, t => {
    const cpu = mod === duel;
    let bad = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { step, game } = match(mod, seed, cpu ? 0 : 1);
      let result;
      for (let f = 0; !result && f < mod.durationSec * 60; f++) {
        result = !cpu && f % 6 === 0 ? step('0:a') : step();
      }
      assert.ok(result, `seed ${seed}: timeout`);
      if (cpu ? result.winners.length !== 1 : result.winners.includes('p0')) bad++;
      game.dispose();
    }
    t.diagnostic(`${cpu ? 'ties' : 'mash wins'}: ${bad}/30`);
    assert.ok(bad / 30 < (cpu ? 0.03 : 0.25));
  });
}

test('Laser Spin Arena: the high twin changes safe lanes on reversal', () => {
  const h = match(arena, 3, 0);
  h.until(s => s.warning === 'double');
  assert.equal(h.until(s => s.beams === 2).safeLane, 'inner');
  const warning = h.until(s => s.warning === 'reverse');
  assert.equal(h.until(s => s.direction !== warning.direction).safeLane, 'outer');
});

test('Laser Spin Arena: buffered jumps still require 0.28s on the floor', () => {
  const h = match(arena, 3, 4);
  h.until(s => s.phase === 'play');
  h.step('0:a');
  h.until(s => s.players[0].height > 1);
  const landing = h.until(s => !s.players[0].height).t;
  while (h.game.state.t < landing + 0.4) {
    h.step('0:a');
    if (h.game.state.players[0].height) {
      assert.ok(h.game.state.t - landing >= 0.28);
      return;
    }
  }
  assert.fail('jump never re-enabled');
});

test('Tug: a slip carries only half a unit; mashing cannot add any force for 0.38s', () => {
  const h = match(tug), idle = match(tug);
  for (const r of [h, idle]) { r.until(s => s.phase === 'play'); r.step('0:a'); }
  for (let f = 1; f <= 22; f++) {
    h.step('0:a'); idle.step();
    assert.equal(h.game.state.chest, idle.game.state.chest);
    assert.deepEqual(h.game.state.pulls, [1, 0]);
  }
  assert.equal(h.game.state.chest, -0.5);
  h.step('0:a', '1:a');
  assert.deepEqual(h.game.state.supers, [1, 1]);
  assert.equal(h.game.state.chest, -0.5 - 14 + 24);
});

test('Quick-Draw: tied edges and double fouls immediately replay the point; one mouse edge wins it', () => {
  for (const phase of ['wait', 'draw']) {
    const h = match(duel);
    h.until(s => s.phase === phase);
    h.step('0:a', '1:a');
    assert.ok(h.game.state.sudden);
    assert.deepEqual(h.game.state.wins, [0, 0]);
    const wait = h.until(s => s.phase === 'wait');
    assert.ok(wait.untilBolt < 1.5);
    h.until(s => s.phase === 'draw');
    const scales = [], labels = [];
    h.game.draw(new Proxy({ globalAlpha: 1, scale: (x, y) => scales.push([x, y]), fillText: s => labels.push(s) },
      { get: (obj, key) => obj[key] ?? (() => {}) }));
    assert.ok(labels.includes('DRAW!') && labels.includes('SUDDEN DEATH'));
    assert.ok(scales.some(([x, y]) => x === 1.25 && y === 1.25));
    h.input.setLocalSeat(1);
    h.input.pointer({ x: 321, y: 145 });
    h.step();
    assert.deepEqual(h.game.state.wins, [0, 1]);
    assert.equal(h.game.state.round, 1);
  }
});

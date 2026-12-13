import test from 'node:test';
import assert from 'node:assert/strict';
import { MINIGAMES } from '../src/minigames/registry.mjs';
import { createJuice } from '../src/minigames/lib-fx/juice.mjs';
import { drawPlayer } from '../src/minigames/lib-a/common.mjs';
import { drawActor, drawChar } from '../src/minigames/lib-b/common.mjs';

function record(onSprite) {
  return new Proxy({
    globalAlpha: 1,
    drawImage(img) { if (img?.pose != null) onSprite(img); },
    measureText: s => ({ width: String(s).length * 6 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (o, k) => o[k] ?? noop });
}
function noop() {}
function player(index, kind, count = 12) {
  const id = `p${index}`;
  const team = kind === '1v3' ? (index ? 'B' : 'A') : kind === '2v2' ? (index < 2 ? 'A' : 'B') : null;
  const frames = Array.from({ length: count }, (_, pose) => ({ id, pose, width: 100, height: 100 }));
  return { id, index, seat: index, name: id, cpu: true, frames, team };
}

test('sprite helpers honor explicit poses and fall back to idle on short sheets', () => {
  const fx = createJuice({ rng: () => 0.5 });
  for (const count of [4, 12]) {
    const p = player(0, '4way', count);
    for (let frame = 0; frame < 12; frame++) {
      const poses = [], g = record(img => poses.push(img.pose));
      drawPlayer(g, p, 20, 80, 0, { frame });
      drawChar(g, p, 20, 80, { frame });
      drawActor(g, fx, p, 20, 80, { frame });
      fx.drawSprite(g, p, 20, 80, { frame });
      assert.deepEqual(poses, Array(4).fill(frame < count ? frame : 0));
    }
  }
});

function play(mod, viewerSeat) {
  let seed = 13, calls = 0;
  const players = Array.from({ length: mod.kind === 'duel' ? 2 : 4 }, (_, i) => player(i, mod.kind));
  const game = mod.create({ players, viewerSeat, width: 640, height: 360, speed: 1, sfx: noop,
    input: { down: () => false, pressed: () => false },
    rng() { calls++; seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; },
  });
  const last = new Map(), seen = new Set();
  const g = record(({ id, pose }) => { last.set(id, pose); seen.add(pose); });
  try {
    for (let tick = 1; tick <= Math.ceil(mod.durationSec * 60) + 1; tick++) {
      const result = game.update(1 / 60);
      if (viewerSeat !== undefined && (result || tick % 9 === 0)) {
        last.clear();
        const before = calls;
        game.draw(g);
        assert.equal(calls, before, `${mod.id} draw consumed rng`);
        if (result) for (const p of players) {
          assert.equal(last.get(p.id), result.winners.includes(p.id) ? 6 : 7, `${mod.id} ${p.id} finish`);
        }
      }
      if (result) return { outcome: { result, tick, calls }, seen };
    }
    assert.fail(`${mod.id} timeout`);
  } finally { game.dispose(); }
}

for (const mod of MINIGAMES) test(`${mod.id}: finish poses and simulation agree across all cameras`, () => {
  const { outcome } = play(mod, undefined);
  for (const seat of [null, 0, 1, 2, 3]) {
    const rendered = play(mod, seat);
    assert.deepEqual(rendered.outcome, outcome, `viewer ${seat}`);
    if (seat === null) {
      const required = {
        'rate-limit-dash': [11], 'benchmark-shootout': [5], 'domino-rush': [8, 9, 10],
        'hexagon-olympus': [9, 10], 'scroll-squirm': [5], 'cache-eviction': [11],
        'merge-conflict': [5, 11], 'hades-roulette': [4, 5, 11], 'gradient-descent': [4, 5],
      };
      for (const pose of required[mod.id] ?? [4]) {
        assert.ok(rendered.seen.has(pose), `missing ${pose}, observed ${[...rendered.seen]}`);
      }
    }
  }
});

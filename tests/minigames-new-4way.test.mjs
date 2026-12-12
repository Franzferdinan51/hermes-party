import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import relic from '../src/minigames/grounding-check.mjs';
import crumble from '../src/minigames/cache-eviction.mjs';
import potato from '../src/minigames/merge-conflict.mjs';
import shower from '../src/minigames/token-rush.mjs';
import race from '../src/minigames/rate-limit-dash.mjs';
import island from '../src/minigames/context-overflow.mjs';
import { seatColor } from '../src/minigames/lib-fx/juice.mjs';

const DT = 1 / 60;
const manifest = JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url))).sfx;
function rig(mod, n = 4, seed = 7, cpu = false, values = [], juice = true) {
  let index = 0, drawing = false;
  const keys = new Set(), held = new Set(), sounds = [];
  const players = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, index: i, seat: i, cpu,
    frames: [0, 1, 2, 3].map(f => ({ pid: i, f, width: 100, height: 100 })) }));
  const game = mod.create({ width: 640, height: 360, players, speed: 1, juice, bg: { bg: true },
    input: { pressed: (i, k) => keys.has(`${i}:${k}`), down: (i, k) => held.has(`${i}:${k}`) },
    sfx: name => { assert.ok(Object.hasOwn(manifest, name), name); sounds.push(name); },
    rng() {
      assert.ok(!drawing, 'draw must not touch rng');
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return values[index++] ?? seed / 2 ** 32;
    },
  });
  function tick(n, ...press) {
    for (const key of press) keys.add(key);
    for (let i = 0; i < n; i++) {
      const result = game.update(DT); keys.clear();
      if (result) return result;
    }
    return null;
  }
  function draw() {
    const words = [], sprites = [], stack = [];
    let x = 0, y = 0, bg = false;
    const g = new Proxy({ globalAlpha: 1,
      save() { stack.push([x, y]); }, restore() { [x, y] = stack.pop(); },
      translate(dx, dy) { x += dx; y += dy; },
      createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
      measureText: s => ({ width: String(s).length * 6 }),
      drawImage(img, dx, dy, w, h) {
        if (img.bg) bg = true;
        if (img.pid != null) sprites.push({ i: img.pid, f: img.f, x: x + dx + w / 2, y: y + dy + h, w, h });
      },
      fillText(word, dx, dy) { words.push({ word: String(word), x: x + dx, y: y + dy, color: g.fillStyle }); },
    }, { get: (o, k) => k in o ? o[k] : () => {} });
    drawing = true; game.draw(g); drawing = false;
    assert.ok(bg); assert.equal(stack.length, 0);
    return { words, sprites, player: i => sprites.find(s => s.i === i),
      tags: words.filter(e => /^P[1-4]$/.test(e.word)) };
  }
  return { game, tick, draw, sounds, held, players };
}

for (const [mod, id, name] of [[relic, 'grounding-check', 'Relic Whack'], [crumble, 'cache-eviction', 'Crumble Temple']]) {
  test(`${name}: contract, seeded draws and time budget at 1x and 8x`, () => {
    assert.equal(mod.id, id); assert.equal(mod.kind, '4way'); assert.equal(mod.title, name);
    assert.match(mod.controls, /A: (Slam|Shove)/); assert.ok(mod.durationSec <= 30);
    const winners = new Set();
    for (let seed = 1; seed <= 50; seed++) {
      const n = seed <= 4 ? seed : 4;
      const normal = rig(mod, n, seed, true), fast = rig(mod, n, seed, true), bare = rig(mod, n, seed, true, [], false);
      let match;
      for (const [r, stride] of [[normal, 1], [fast, 8], [bare, 1]]) {
        let elapsed = 0, result;
        while (!result && elapsed < mod.durationSec * 60) {
          if (r === normal && elapsed % 19 === 0) r.draw();
          result = r.game.update(DT * stride); elapsed += stride;
        }
        assert.ok(result && elapsed <= mod.durationSec * 60);
        assert.equal(result.ranking[0], result.winners[0]);
        assert.deepEqual([...result.ranking].sort(), r.players.map(p => p.id));
        assert.deepEqual(result, match ?? result); match = result;
        if (n === 4) winners.add(result.winners[0]);
        r.draw(); r.game.dispose();
      }
      assert.deepEqual(normal.sounds, fast.sounds);
    }
    assert.equal(winners.size, 4);
  });
}

for (const mod of [shower, island, race, potato, relic, crumble]) {
  test(`${mod.title}: no placeholder art or developer labels; tags clear faces`, () => {
    const src = readFileSync(new URL(`../src/minigames/${mod.id}.mjs`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /fillRect|Math\.random|EVICT|\b429\b|\?!/);
    const r = rig(mod, 4, 12, true);
    for (let frame = 0; frame <= 840; frame += 4) {
      const { tags, sprites, words } = r.draw();
      if (words.some(w => w.word === 'FINISH!')) break;
      assert.doesNotMatch(words.map(w => w.word).join(' '), /EVICT|\b429\b|\?!|NaN/);
      if (!frame) assert.equal(tags.length, 4);
      for (const [i, tag] of tags.entries()) {
        assert.equal(tag.color, seatColor(r.players[Number(tag.word[1]) - 1]));
        for (const other of tags.slice(i + 1)) assert.ok(Math.abs(tag.x - other.x) >= 22 || Math.abs(tag.y - other.y) >= 12);
        for (const s of sprites) {
          if (!tags.some(w => w.word === `P${s.i + 1}`)) continue; // eliminated player tumbling away
          assert.ok(Math.abs(tag.x - s.x) >= s.w / 2 + 10 || tag.y + 5 <= s.y - s.h || tag.y - 6 >= s.y,
            `${mod.title} frame ${frame} ${tag.word} on seat ${s.i}`);
        }
      }
      if (r.tick(4)) break;
    }
  });
}

function scores(r) {
  return r.draw().words.filter(w => w.y === 49 && /^\d+$/.test(w.word)).map(w => Number(w.word));
}

test('Relic Whack: contested gem pays once; a seeded tie can go to either player', () => {
  for (const tie of [0.1, 0.9]) {
    const r = rig(relic, 2, 8, false, [0.2, 0.44, 0.5, 0.8, 0.8, tie]);
    r.tick(115); r.tick(34, '1:left'); r.tick(1, '0:a', '1:a');
    assert.deepEqual(scores(r), tie < 0.5 ? [1, 0] : [0, 1]);
  }
});

test('Relic Whack: crown +3, then a spiked bomb costs 2 and locks the runner', () => {
  const r = rig(relic, 2, 8, false, [0.2, 0.44, 0.95, 0.8, 0.8, 0.44, 0.1, 0.8, 0.8]);
  r.tick(145); r.tick(1, '0:a'); assert.deepEqual(scores(r), [3, 0]);
  r.tick(40); r.tick(1, '0:a'); assert.deepEqual(scores(r), [1, 0]);
  const before = r.draw().player(0);
  r.held.add('0:right'); r.tick(14);
  assert.ok(Math.abs(r.draw().player(0).x - before.x) <= 2);
  assert.ok(r.sounds.includes('coin_lose'));
});

test('Crumble Temple: a directional shove covers one step, opposite keys cancel', () => {
  for (const keys of [['left'], ['left', 'right']]) {
    const r = rig(crumble, 2); r.tick(110);
    const start = r.draw().player(0);
    for (const key of keys) r.held.add('0:' + key);
    r.tick(1, '0:a'); r.held.clear(); r.tick(12);
    const end = r.draw().player(0);
    assert.equal(start.x - end.x, keys.length === 1 ? 60 : 0);
    assert.equal(start.y, end.y);
  }
});

test('Bumper Island: charging holds position, release launches and falling eliminates a seat', () => {
  const r = rig(island, 2); r.tick(110);
  const x = r.draw().player(0).x;
  r.held.add('0:a'); r.tick(23, '0:a'); assert.equal(r.draw().player(0).x, x);
  r.held.clear(); r.held.add('0:right'); r.held.add('0:down'); r.tick(15);
  assert.ok(r.draw().player(0).x > x + 48);
  const result = r.tick(210);
  assert.deepEqual(result, { ranking: ['s1', 's0'], winners: ['s1'] });
});

test('Temple Hurdles: A creates a jump arc and lands on the same lane', () => {
  const r = rig(race); r.tick(110);
  const start = r.draw().player(0); r.tick(19, '0:a');
  const peak = r.draw().player(0);
  assert.equal(peak.f, 3); assert.ok(start.y - peak.y > 55);
  r.tick(23); assert.equal(r.draw().player(0).y, start.y);
});

test('Hot Potato Bomb: only a dash passes the bomb; immediate pass-back is blocked', () => {
  for (const dash of [false, true]) {
    const r = rig(potato, 2, 7, false, [0, 0]); r.tick(110);
    r.held.add('0:right'); r.tick(145); r.held.clear();
    if (dash) r.tick(12, '0:a'); else r.tick(12);
    r.held.add('1:left'); r.tick(12, '1:a'); r.held.clear();
    const result = r.tick(520);
    assert.deepEqual(result.winners, [dash ? 's0' : 's1']);
    assert.ok(r.sounds.includes('hit'));
  }
});

test('Coin Shower: a dash pushes the rival, not just the attacking sprite', () => {
  const r = rig(shower, 2, 9); r.tick(108); r.held.add('0:right'); r.tick(18);
  const before = r.draw().player(1).x;
  r.tick(19, '0:a'); assert.ok(r.draw().player(1).x > before + 10);
  assert.ok(r.sounds.includes('hit'));
});

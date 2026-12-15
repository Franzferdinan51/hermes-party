import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import globe from '../src/minigames/grounding-check.mjs';
import crumble from '../src/minigames/cache-eviction.mjs';
import potato from '../src/minigames/merge-conflict.mjs';
import lead from '../src/minigames/token-rush.mjs';
import sky from '../src/minigames/rate-limit-dash.mjs';
import island from '../src/minigames/context-overflow.mjs';
import { seatColor } from '../src/minigames/lib-fx/juice.mjs';
import { rngFrom } from '../src/ui/util.mjs';

const DT = 1 / 60;
const manifest = JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url))).sfx;
function rig(mod, n = 4, seed = 7, cpu = false, values = [], juice = true) {
  let index = 0, drawing = false;
  const keys = new Set(), held = new Set(), sounds = [];
  const players = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, index: i, seat: i, cpu,
    frames: [0, 1, 2, 3].map(f => ({ pid: i, f, width: 100, height: 100 })) }));
  const view = { seat: null }, pointers = [];
  const game = mod.create({ width: 640, height: 360, players, speed: 1, juice, bg: { bg: true },
    get viewerSeat() {
      assert.ok(drawing, 'viewerSeat is render-only');
      return view.seat;
    },
    input: { pressed: (i, k) => keys.has(`${i}:${k}`), down: (i, k) => held.has(`${i}:${k}`),
      pointer: i => pointers[i] ?? null },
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
    const words = [], sprites = [], stack = [], curves = [];
    let x = 0, y = 0, bg = false;
    const g = new Proxy({ globalAlpha: 1,
      save() { stack.push([x, y]); }, restore() { [x, y] = stack.pop(); },
      translate(dx, dy) { x += dx; y += dy; },
      ellipse(cx, cy, rx, ry) {
        assert.ok([cx, cy, rx, ry].every(Number.isFinite), 'ellipse needs two numeric radii');
        curves.push({ x: x + cx, y: y + cy, rx, ry });
      },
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
    return { words, sprites, curves, player: i => sprites.find(s => s.i === i),
      tags: words.filter(e => /^P[1-4]$/.test(e.word)) };
  }
  return { game, tick, draw, sounds, held, players, view, pointers, rngCalls: () => index };
}

test('Globe Gunners: mouse bearing overrides auto-aim, including a target across the curved surface', () => {
  const miss = rig(globe, 2);
  miss.tick(108); miss.pointers[0] = { x: 320, y: 50 };
  miss.tick(48, '0:a');
  assert.ok(miss.sounds.includes('throw') && !miss.sounds.includes('hit'));
  const r = rig(globe);
  r.view.seat = 0; r.tick(108);
  const target = r.draw().player(1);
  r.pointers[0] = { x: target.x, y: target.y };
  r.tick(45, '0:a');
  assert.deepEqual(valuesOnScreen(r, /^\d+ pts$/), [1, 0, 0, 0]);
  assert.ok(r.draw().player(1).x > target.x);
});

test('Globe Gunners: countdown instructions clear the horizon pilots in every personal view', () => {
  const r = rig(globe);
  for (let seat = 0; seat < 4; seat++) {
    r.view.seat = seat;
    const { words, sprites } = r.draw(), hint = words.find(w => w.word.startsWith('Mouse'));
    assert.equal(sprites.length, 4);
    for (const s of sprites) assert.ok(s.y + 16 < hint.y - 14 || s.y - s.h - 3 > hint.y + 14);
  }
});

test('Globe Gunners: the viewer stays at the pole; rivals cross the limb and remain on radar', () => {
  const r = rig(globe, 2);
  r.players[1].seat = 3; r.view.seat = 3; r.tick(108);
  const start = r.draw();
  assert.ok(Math.abs(start.player(1).x - 320) <= 1);
  r.held.add('0:left'); r.held.add('1:right'); r.tick(55);
  const far = r.draw();
  assert.equal(far.player(1).x, start.player(1).x);
  assert.equal(far.player(1).y, start.player(1).y);
  assert.ok(!far.player(0));
  assert.ok(far.tags.some(e => e.word === 'P1'));
  r.view.seat = null; assert.equal(r.draw().sprites.length, 2);
  r.view.seat = 3; r.held.clear(); r.held.add('1:left'); r.tick(48);
  assert.ok(r.draw().player(0));
});

for (const [mod, id, name] of [[globe, 'grounding-check', 'Globe Gunners'], [crumble, 'cache-eviction', 'Crumble Temple']]) {
  test(`${name}: contract, seeded draws and time budget at 1x and 8x`, () => {
    assert.equal(mod.id, id); assert.equal(mod.kind, '4way'); assert.equal(mod.title, name);
    assert.match(mod.controls, /A: (Fire|Shove)/); assert.ok(mod.durationSec <= 30);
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

for (const mod of [lead, island, sky, potato, globe, crumble]) {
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

for (const mod of [globe, sky, lead, island, crumble]) {
  test(`${mod.title}: five render POVs replay identical human inputs, CPU RNG, events and finish tick`, () => {
    function replay(seat) {
      const r = rig(mod, 4, 31);
      r.players[1].cpu = r.players[3].cpu = true;
      r.view.seat = seat;
      r.held.add('0:left'); r.held.add('2:up');
      r.pointers[0] = { x: 430, y: 193 };
      r.pointers[2] = { x: 313, y: 95 };
      const events = [], trace = [];
      for (let frame = 0; frame < mod.durationSec * 60; frame++) {
        const press = [];
        if (frame % 11 === 0) press.push('0:a');
        if (frame % 8 === 0) press.push('2:a');
        const result = r.tick(1, ...press);
        if (r.sounds.length) events.push([frame, r.sounds.splice(0)]);
        if (frame % 19 === 0) {
          const local = r.draw();
          if (frame === 152 && seat != null) {
            if (mod === globe) assert.ok(Math.abs(local.player(seat).x - 320) < 2);
            else if (mod === lead || mod === sky) {
              assert.ok(local.player(seat));
              assert.ok(local.sprites.some(s => Math.abs(s.i - seat) === 1));
            }
          }
          // Sample the same overview on every peer to compare intermediate state too.
          r.view.seat = null;
          const { sprites, words } = r.draw();
          trace.push([r.rngCalls(), sprites, words.map(w => w.word)]);
          r.view.seat = seat;
        }
        if (result) { r.game.dispose(); return { result, frame, events, trace, calls: r.rngCalls() }; }
      }
      assert.fail('no result');
    }
    const shared = replay(null);
    for (let seat = 0; seat < 4; seat++) assert.deepEqual(replay(seat), shared);
  });
}

test('Sky Launch: personal rail and sky frame the real seat next to a visible rival', () => {
  const r = rig(sky, 2);
  r.players[1].seat = 3; r.view.seat = 3;
  r.tick(108); r.tick(1, '1:a');
  const rail = r.draw();
  assert.deepEqual(rail.sprites.map(s => s.i).sort(), [0, 1]);
  assert.ok(rail.words.some(w => w.word.includes('P4') && w.word.includes('YOU')));
  r.tick(317); r.tick(25, '1:a');
  assert.ok(r.draw().words.some(w => /45°/.test(w.word)));
  r.tick(183);
  const flight = r.draw();
  assert.deepEqual(flight.sprites.map(s => s.i).sort(), [0, 1]);
  assert.ok(flight.player(0).x < flight.player(1).x);
  assert.ok(flight.words.some(w => /m behind/.test(w.word)));
  r.tick(80);
  assert.equal(r.draw().player(1).x, flight.player(1).x);
});

test('Sky Launch: a close pack leaves the whole pilot visible in every camera', () => {
  const r = rig(sky, 4, 9, true);
  r.tick(558);
  for (let f = 0; f <= 260; f += 5) {
    for (const seat of [null, 0, 1, 2, 3]) {
      r.view.seat = seat;
      const { sprites } = r.draw();
      assert.equal(sprites.length, 4);
      for (const [i, a] of sprites.entries()) {
        assert.ok(a.y - a.h >= 58 && a.y <= 350, `frame ${f}: P${a.i + 1} near HUD`);
        for (const b of sprites.slice(i + 1)) {
          assert.ok(Math.abs(a.x - b.x) >= 44 || a.y <= b.y - b.h || b.y <= a.y - a.h,
            `frame ${f}: P${a.i + 1} behind P${b.i + 1} for ${seat}`);
        }
      }
    }
    r.tick(5);
  }
});

test('Globe Gunners: the globe has a full circular surface, not just an outer orbit', () => {
  const r = rig(globe);
  assert.ok(r.draw().curves.some(c => c.rx === c.ry && c.rx >= 140 && c.x === 320));
});

test('Globe Gunners: steering changes heading, firing dashes back and a miss pays nothing', () => {
  const r = rig(globe, 2); r.tick(108);
  const start = r.draw().player(0);
  r.held.add('0:up'); r.tick(14);
  const aim = r.draw().player(0);
  assert.ok(aim.y < start.y - 10);
  r.tick(1, '0:a'); r.held.clear(); r.tick(7, '0:a');
  assert.ok(r.draw().player(0).y > aim.y + 3);
  r.tick(105);
  assert.equal(r.sounds.filter(k => k === 'throw').length, 1);
  assert.ok(!r.sounds.includes('hit'));
  assert.equal(r.tick(globe.durationSec * 60).winners.length, 2);
});

test('Globe Gunners: 재장전 중 연타하면 자동 조준만 늦어지고 직접 조준은 유지된다', () => {
  for (const aim of [false, true]) {
    const r = rig(globe, 2); r.tick(108);
    r.tick(12, '0:a'); r.tick(24, '0:a');
    if (aim) r.held.add('0:right');
    r.tick(1, '0:a');
    assert.equal(r.sounds.filter(k => k === 'throw').length, aim ? 2 : 1);
    r.game.dispose();
  }
});

test('Globe Gunners: one-key aim hits, knocks the target back, then pays a three-hit KO', () => {
  const r = rig(globe, 2); r.tick(108);
  const scores = () => valuesOnScreen(r, /^\d+ pts$/);
  const start = r.draw().player(1);
  r.tick(54, '0:a');
  assert.ok(r.draw().player(1).x > start.x + 5);
  assert.deepEqual(scores(), [1, 0]);
  r.tick(60, '0:a'); r.tick(60, '0:a');
  assert.deepEqual(scores(), [5, 0]);
  assert.equal(r.sounds.filter(k => k === 'hit').length, 3);
  assert.deepEqual(r.tick(globe.durationSec * 60).winners, ['s0']);
});

test('Bumper Island: the final eight seconds shrink the rim continuously, including across 24s', () => {
  const r = rig(island, 1, 5, false, [], false);
  const radius = () => Math.max(...r.draw().curves.filter(c => c.rx === c.ry && c.x === 320 && c.y === 207).map(c => c.rx));
  r.tick(108 + 18 * 60);
  const start = radius();
  r.tick(60);
  assert.ok(radius() < start && radius() > start - 18);
  r.tick(4 * 60 + 59);
  const before = radius();
  r.tick(2);
  assert.ok(before > radius() && before - radius() < 1);
});

test('Crumble Temple: the next late wave starts after 1.53 / 1.15 seconds', () => {
  const r = rig(crumble, 1, 5, false, [], false);
  const safeTiles = () => r.draw().curves.filter(c => c.rx === 15 && c.ry === 11).length;
  r.tick(108 + 16 * 60);
  const start = safeTiles();
  let f = 0;
  while (safeTiles() === start && ++f < 60) r.tick(1);
  const after = safeTiles();
  assert.equal(after, start - 3);
  const interval = Math.ceil(60 * 1.53 / 1.15);
  r.tick(interval - 1);
  assert.equal(safeTiles(), after);
  r.tick(1);
  assert.equal(safeTiles(), after - 3);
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

test('Sky Launch: the starting hint clears every helmet, even with four lanes', () => {
  for (const seats of [1, 2, 3, 4]) {
    const { words, sprites } = rig(sky, seats).draw();
    const hint = words.find(w => w.word.startsWith('Alternate'));
    for (const s of sprites) assert.ok(s.y - s.h - 3 > hint.y + 14, `hint covers player ${s.i}`);
  }
});

test('Sky Launch: 5 seconds of alternation, no repeated direction, A substitutes one slide', () => {
  const r = rig(sky, 2); r.tick(108);
  const gauges = () => valuesOnScreen(r, /^\d+%$/);
  r.tick(1, '0:left', '1:a');
  const first = gauges(); assert.equal(first.length, 2); assert.ok(first[0] > 0);
  assert.equal(first[0], first[1]);
  r.tick(1, '0:left', '1:a'); assert.deepEqual(gauges(), [first[0], first[1] * 2]);
  r.tick(297, '0:right', '1:right', '1:left');
  assert.deepEqual(gauges(), [first[0] * 2, first[0] * 2]);
  r.tick(1); assert.ok(r.draw().words.some(w => w.word === '15°'));
});

test('Sky Launch: lock once at 45°, launch at 7.5s, then outdistance the same charge at 15°', () => {
  const r = rig(sky, 2); r.tick(108);
  for (let i = 0; i < 30; i++) r.tick(10, '0:a', '1:a');
  r.tick(1, '1:a'); r.tick(17); r.tick(1, '0:a');
  r.tick(130, '0:a');
  const dial = r.draw().words.map(w => w.word);
  assert.ok(dial.includes('45°') && dial.includes('15°'));
  assert.ok(!r.sounds.includes('power_shot'));
  r.tick(1); assert.ok(r.sounds.includes('power_shot'));
  r.tick(100);
  const distances = r.draw().words.filter(w => /^\d+\.\dm$/.test(w.word)).map(w => parseFloat(w.word));
  assert.equal(distances.length, 2); assert.ok(distances[0] > distances[1]);
  assert.deepEqual(r.tick(sky.durationSec * 60).winners, ['s0']);
});

test('Sky Launch: steering crosses high and low rings, then bounces on landing', () => {
  const r = rig(sky, 2); r.tick(108);
  for (let i = 0; i < 30; i++) r.tick(10, '0:a', '1:a');
  r.tick(18); r.tick(132, '0:a', '1:a');
  const atLaunch = r.sounds.length;
  r.held.add('0:up'); r.held.add('1:down'); r.tick(35);
  const high = r.draw().player(0).y, low = r.draw().player(1).y;
  r.held.clear(); r.held.add('0:down'); r.held.add('1:up'); r.tick(28);
  assert.ok(r.draw().player(0).y > high + 7 && r.draw().player(1).y < low - 7);
  assert.ok(r.tick(sky.durationSec * 60));
  const flight = r.sounds.slice(atLaunch);
  assert.ok(flight.includes('bonus') && flight.includes('jump'));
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

function valuesOnScreen(r, pattern) {
  return r.draw().words.filter(w => pattern.test(w.word)).sort((a, b) => a.x - b.x).map(w => parseFloat(w.word));
}

test('Lead Out!: an edge presses the plunger once, holding still never pumps; arrows count too', () => {
  const r = rig(lead); r.tick(108);
  // 길이 패널은 레인 순서(좌석 순)로 같은 x에 그려진다.
  const progress = () => valuesOnScreen(r, /^\d+ mm$/);
  assert.deepEqual(progress(), [0, 0, 0, 0]);
  const before = r.draw().player(0).x;
  r.held.add('0:a'); r.tick(1, '0:a', '1:up', '2:down', '2:a');
  assert.ok(r.draw().player(0).x > before, 'the knock pushes the pilot forward');
  r.tick(8);
  assert.deepEqual(progress(), [2, 2, 2, 0]);
  r.tick(60); assert.deepEqual(progress(), [2, 2, 2, 0]);
});

test('Lead Out!: rapid streaks earn fever and keep pulling past 100 mm until the horn', () => {
  const r = rig(lead); r.tick(108);
  for (let n = 0; n < 8; n++) r.tick(8, '2:a');
  assert.ok(valuesOnScreen(r, /^\d+ mm$/)[2] > 16);
  assert.ok(r.draw().words.some(w => w.word === 'FEVER'));
  let result = null;
  for (let n = 0; n < 60 && !result; n++) result = r.tick(8, '2:a');
  assert.equal(result, null, 'no early finish');
  assert.ok(valuesOnScreen(r, /^\d+ mm$/)[2] > 100);
  assert.ok(r.sounds.includes('bonus'));
  assert.deepEqual(r.tick(lead.durationSec * 60)?.winners, ['s2']);
  assert.ok(r.sounds.includes('hit'), 'the horn');
});

test('Lead Out!: timing A at each gold flash grants exactly one +6 boost per mark', () => {
  const r = rig(lead, 2); r.tick(108);
  // 20 mm 눈금을 같은 틱에 넘긴 뒤, 플래시 전에 누른 쪽만 Fever가 끊기고 보너스가 없다.
  for (let i = 0; i < 8; i++) r.tick(6, '0:a', '1:a');
  const scores = () => valuesOnScreen(r, /^\d+ mm$/);
  assert.deepEqual(scores(), [20, 20]);
  r.tick(2, '0:a'); r.tick(6, '1:a');
  assert.deepEqual(scores(), [22, 29]);
  assert.ok(r.sounds.includes('wrong'));
  assert.ok(r.draw().words.some(w => w.word === 'TOO EARLY'));
  r.tick(8, '0:a', '1:a');
  assert.deepEqual(scores(), [24, 32]);
});

test('Lead Out!: equal pulls at the horn tie; idle seats time out within the advertised cap', () => {
  const r = rig(lead, 2); r.tick(108);
  let result = null;
  for (let i = 0; i < 200 && !result; i++) result = r.tick(7, '0:a', '1:down');
  assert.deepEqual(result?.winners, ['s0', 's1']);
  assert.equal(rig(lead).tick(lead.durationSec * 60).winners.length, 4);
});

const gameplay = new Set(['tick', 'start', 'finish', 'throw', 'power_shot', 'hit', 'wrong', 'coin_lose',
  'jump', 'coin_one', 'coin_gain', 'coin_big', 'bonus']);
for (const mod of [globe, sky, lead]) {
  test(`${mod.title}: no CPU seat dominates 200 game seeds; gameplay-only audio and hard deadline`, t => {
    const wins = [0, 0, 0, 0];
    let ties = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const players = wins.map((_, i) => ({ id: `s${i}`, seat: i, index: i, cpu: true }));
      const sounds = [];
      const game = mod.create({ width: 640, height: 360, players, rng: rngFrom(seed), speed: 1,
        input: { pressed: () => false, down: () => false }, sfx: key => sounds.push(key) });
      let result;
      for (let f = 0; !result && f < mod.durationSec * 60; f++) result = game.update(DT);
      game.dispose();
      assert.ok(result?.winners.length, `seed ${seed} exceeded durationSec`);
      assert.deepEqual(sounds.slice(0, 4), ['tick', 'tick', 'tick', 'start']);
      assert.deepEqual(sounds.filter(k => k === 'start' || k === 'finish'), ['start', 'finish']);
      for (const k of new Set(sounds)) assert.ok(gameplay.has(k) && Object.hasOwn(manifest, k), k);
      if (result.winners.length > 1) ties++;
      else wins[Number(result.winners[0][1])]++;
    }
    t.diagnostic(`wins ${wins.join('/')} · ties ${ties}`);
    assert.ok(ties < 40 && wins.every(n => n >= 25 && n <= 75), `wins ${wins}; ties ${ties}`);
  });
}

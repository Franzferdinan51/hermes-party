import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { rngFrom } from '../src/ui/util.mjs';
import { seatColor } from '../src/minigames/lib-fx/juice.mjs';

const games = [
  ['scroll-squirm', 'Scroll Squirm', '4way', 1.32],
  ['hexagon-olympus', 'Hexagon Olympus', '4way', 1.30],
  ['domino-rush', 'Domino Rush', '4way', 1.35],
  ['hades-roulette', 'Hades Roulette', 'battle', 1.42],
];
const audio = JSON.parse(readFileSync(new URL('../assets/audio-manifest.json', import.meta.url))).sfx;
const cues = new Set(['tick', 'start', 'finish', 'jump', 'hit', 'wrong', 'bonus', 'throw', 'power_shot']);
const src = id => new URL(`../src/minigames/${id}.mjs`, import.meta.url);

// 그림을 생략한 재생과 같은 공개 인터페이스를 쓰되, 화면 좌표로 태그와 발 위치도 수집한다.
function rig(mod, seed, n = 4, cpu = true, juice = true) {
  const random = rngFrom(seed), sounds = [], held = new Set(), pressed = new Set(), pointers = [];
  const players = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, index: i, seat: i, cpu,
    frames: [0, 1, 2, 3].map(f => ({ i, f, width: 100, height: 100 })) }));
  let drawing = false, calls = 0, seat = null, frame = 0;
  const bg = {};
  const game = mod.create({ width: 640, height: 360, speed: 1, players, bg, juice,
    get viewerSeat() { assert.ok(drawing, 'viewerSeat outside draw'); return seat; },
    rng() { assert.ok(!drawing, 'rng in draw'); calls++; return random(); },
    input: { down: (i, k) => held.has(`${i}:${k}`), pressed: (i, k) => pressed.has(`${i}:${k}`), pointer: i => pointers[i] },
    sfx(name) { assert.ok(!drawing && Object.hasOwn(audio, name) && cues.has(name), name); sounds.push([frame, name]); },
  });
  function tick(count = 1, stride = 1) {
    for (let k = 0; k < count; k++) {
      frame += stride;
      const result = game.update(stride / 60);
      pressed.clear();
      if (result) return result;
    }
  }
  function draw(pov = null) {
    seat = pov;
    let x = 0, y = 0, sx = 1, sy = 1, background = false;
    const stack = [], sprites = [], tags = [], words = [], zooms = [];
    const gradient = () => ({ addColorStop() {} });
    const g = new Proxy({ globalAlpha: 1, createLinearGradient: gradient, createRadialGradient: gradient,
      save() { stack.push([x, y, sx, sy, this.globalAlpha]); },
      restore() { [x, y, sx, sy, this.globalAlpha] = stack.pop(); },
      translate(a, b) { x += a * sx; y += b * sy; },
      scale(a, b) { sx *= a; sy *= b; if (a === b) zooms.push(a); },
      measureText: s => ({ width: String(s).length * 6 }),
      drawImage(img, dx, dy, w, h) {
        if (img === bg) background = true;
        if (img.i != null) sprites.push({ i: img.i, f: img.f, x: x + (dx + w / 2) * sx, y: y + (dy + h) * sy,
          w: Math.abs(w * sx), h: Math.abs(h * sy) });
      },
      fillText(s, dx, dy) {
        words.push(String(s));
        if (/^P[1-4]$/.test(s)) tags.push({ i: +s[1] - 1, x: x + dx * sx, y: y + dy * sy, color: this.fillStyle });
      },
    }, { get: (obj, k) => k in obj ? obj[k] : () => {},
      set(obj, k, value) { assert.notEqual(k, 'shadowBlur'); obj[k] = value; return true; } });
    drawing = true; game.draw(g); drawing = false;
    assert.equal(stack.length, 0); assert.ok(background);
    for (const [i, a] of tags.entries()) {
      const p = players.find(p => p.seat === a.i);
      assert.equal(a.color, seatColor(p));
      assert.ok(a.y >= 33 && a.y <= 355 && a.x >= 11 && a.x <= 629, `tag bounds ${frame}`);
      for (const b of tags.slice(i + 1)) assert.ok(Math.abs(a.x - b.x) >= 22 || Math.abs(a.y - b.y) >= 12, `tags ${frame}`);
      for (const b of sprites) if (tags.some(t => t.i === players[b.i].seat)) {
        assert.ok(Math.abs(a.x - b.x) >= b.w / 2 + 10 || a.y + 5 <= b.y - b.h || a.y - 6 >= b.y,
          `${mod.id} tag ${a.i} over ${b.i} at ${frame} POV ${seat}`);
      }
    }
    return { sprites, tags, words, zooms, player: i => sprites.find(s => s.i === i) };
  }
  return { players, held, pressed, pointers, tick, draw, sounds, game, get frame() { return frame; }, get calls() { return calls; } };
}

for (const [id, title, kind, zoom] of games) {
  test(`${title}: module, 1–4 seats, real backdrop and gameplay cues`, async () => {
    assert.ok(existsSync(src(id)), `missing game ${id}`);
    const mod = (await import(src(id))).default;
    assert.deepEqual([mod.id, mod.title, mod.kind], [id, title, kind]);
    assert.ok(mod.rules && mod.controls && mod.durationSec <= 30);
    assert.doesNotMatch(readFileSync(src(id), 'utf8'), /Math\.random|shadowBlur/);
    for (let n = 1; n <= 4; n++) {
      const r = rig(mod, 25, n), fast = rig(mod, 25, n), bare = rig(mod, 25, n, true, false);
      assert.equal(r.draw().tags.length, n);
      const result = r.tick(mod.durationSec * 60);
      assert.deepEqual(result?.ranking.slice().sort(), r.players.map(p => p.id));
      assert.deepEqual(result.winners, result.ranking.slice(0, 1));
      assert.deepEqual(fast.tick(Math.floor(mod.durationSec * 60 / 8), 8), result);
      assert.deepEqual(bare.tick(mod.durationSec * 60), result);
      assert.equal(r.calls, fast.calls); assert.equal(r.calls, bare.calls);
      const cues = r.sounds.map(([, name]) => name);
      assert.deepEqual(cues.slice(0, 4), ['tick', 'tick', 'tick', 'start']);
      assert.deepEqual(cues.filter(s => s === 'start' || s === 'finish'), ['start', 'finish']);
      r.draw(); for (const a of [r, fast, bare]) a.game.dispose();
    }
  });

  test(`${title}: five POVs, live neighbours, identical simulation and RNG`, async () => {
    const mod = (await import(src(id))).default;
    const views = new Set();
    function replay(seat) {
      const r = rig(mod, 31), snapshots = [];
      r.players[0].cpu = r.players[2].cpu = false;
      for (let f = 0; f < mod.durationSec * 60; f++) {
        if (f % 43 === 0) { r.held.clear(); r.held.add(f % 86 ? '0:left' : '0:right'); r.pressed.add('2:right'); }
        if (f % 33 === 0) r.pressed.add('0:a');
        if (f % 51 === 0) r.pressed.add('2:a');
        const result = r.tick();
        if (f % 8 === 0) {
          const local = r.draw(seat);
          if (f === 168) {
            assert.equal(local.tags.length, 4);
            assert.equal(local.sprites.filter(s => s.x > 0 && s.x < 640 && s.y > 28 && s.y < 360).length, 4);
            if (seat != null) assert.ok(local.zooms.includes(zoom), `${id} ${zoom}`);
            views.add(JSON.stringify(local.sprites));
          }
          const { words, sprites, tags } = r.draw();
          snapshots.push([r.calls, words, sprites, tags]);
        }
        if (result) { r.game.dispose(); return { result, snapshots, sounds: r.sounds, frame: r.frame, calls: r.calls }; }
      }
      assert.fail('deadline');
    }
    const overview = replay(null);
    for (let i = 0; i < 4; i++) assert.deepEqual(replay(i), overview);
    assert.ok(views.size >= 4, 'separate follow cameras');
  });

  test(`${title}: balanced CPU wins over 200 seeds`, async t => {
    const mod = (await import(src(id))).default, wins = [0, 0, 0, 0];
    let total = 0;
    for (let seed = 1; seed <= 200; seed++) {
      // 모든 시드에서 실제 화면도 그린다. CPU 판정은 단독 렌더와 동일해야 한다.
      const replay = seat => {
        const r = rig(mod, seed);
        r.tick(161); r.draw(seat);
        const result = r.tick((mod.durationSec * 60) - r.frame);
        r.game.dispose();
        return { result, frame: r.frame, calls: r.calls, sounds: r.sounds };
      };
      const shared = replay(null), { result } = shared;
      for (let seat = 0; seat < 4; seat++) assert.deepEqual(replay(seat), shared, `seed ${seed} POV ${seat}`);
      assert.equal(result?.winners.length, 1, `seed ${seed}`);
      assert.deepEqual(result.ranking.slice().sort(), ['s0', 's1', 's2', 's3']);
      wins[Number(result.winners[0][1])]++; total += shared.frame;
    }
    t.diagnostic(`wins ${wins.join('/')} · mean ${(total / 60 / 200).toFixed(2)} s`);
    assert.ok(wins.every(n => n >= 30 && n <= 70), String(wins));
  });
}

for (const [id, title] of games.slice(0, 3)) {
  test(`${title}: human P3 steers and uses its own action, even with P2 off`, async () => {
    const mod = (await import(src(id))).default;
    const r = rig(mod, 5, 3, false);
    r.players[1].seat = 2; r.players[2].seat = 3;
    r.tick(108);
    const start = r.draw();
    assert.deepEqual(start.tags.map(s => s.i).sort(), [0, 2, 3]);
    r.held.add('1:right'); r.pressed.add('1:right'); r.pressed.add('1:a');
    r.tick(9);
    const moved = r.draw();
    assert.ok(moved.player(1).x > start.player(1).x + 8);
    assert.equal(moved.player(0).x, start.player(0).x);
    assert.equal(moved.player(2).x, start.player(2).x);
    if (id !== 'scroll-squirm') assert.ok(moved.player(1).y < start.player(1).y - 8);
    assert.equal(r.sounds.filter(([, name]) => name === 'jump').length, 1);
    r.game.dispose();
  });
}

test('Hades Roulette: only the active seat can commit, mouse aim and directional edges choose a lever', async () => {
  const mod = (await import(src('hades-roulette'))).default;
  const r = rig(mod, 7, 4, false);
  r.tick(132);
  const first = r.draw(), active = Number(first.words.find(w => /^Turn · P/.test(w)).at(-1)) - 1;
  const lever = () => r.draw().words.find(w => /^Lever /.test(w));
  const initial = lever();
  r.pressed.add(`${(active + 1) % 4}:a`); r.tick(); assert.equal(lever(), initial);
  r.pressed.add(`${active}:right`); r.tick(); assert.notEqual(lever(), initial);
  r.pointers[active] = { x: 320, y: 212 };
  r.pressed.add(`${active}:a`); r.tick();
  assert.equal(lever(), 'Lever 3');
  assert.ok(r.sounds.some(([, name]) => name === 'throw'));
  r.pressed.add(`${active}:left`); r.tick(); assert.equal(lever(), 'Lever 3');
  r.game.dispose();
});

test('Hades Roulette: unattended seats still face all three traps, each spark lasts 54 steps', async () => {
  const mod = (await import(src('hades-roulette'))).default;
  for (let seed = 1; seed <= 25; seed++) {
    const r = rig(mod, seed, 4, false, false);
    assert.ok(r.tick(mod.durationSec * 60));
    const blasts = r.sounds.filter(([, name]) => name === 'hit');
    assert.equal(blasts.length, 3);
    for (const [frame] of blasts) {
      const pull = r.sounds.findLast(([f, name]) => name === 'throw' && f < frame);
      assert.equal(frame - pull[0], 54);
    }
    r.game.dispose();
  }
});

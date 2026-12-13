import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {rngFrom} from '../src/ui/util.mjs';
import audio from '../assets/audio-manifest.json' with {type: 'json'};

const games = [
  ['ambrosia-conveyor', 'Ambrosia Conveyor', '1v3'],
  ['claw-of-zeus', 'Claw of Zeus', '1v3'],
  ['chariot-hockey', 'Chariot Hockey', '2v2'],
  ['chariot-coaster', 'Chariot Coaster', '2v2'],
];
const views = [null, 0, 1, 2, 3];
const layouts = {'1v3': ['ABBB', 'BABB', 'BBAB', 'BBBA'], '2v2': ['AABB', 'ABAB', 'ABBA', 'BAAB', 'BABA', 'BBAA']};
const moduleUrl = id => new URL(`../src/minigames/${id}.mjs`, import.meta.url);
const scales = [[1.16,1.21], [1.35], [1.25], [1.35]];

for (const [i, [id, title, kind]] of games.entries()) {
  test(`${title}: 카메라는 무대 전체와 실제 네 좌석을 유지한다`, async () => {
    const {default: mod} = await import(moduleUrl(id));
    const game = rig(mod, 9, {cpu:false});
    game.step(240);
    const shared = game.draw(null);
    const positions = new Set([JSON.stringify(shared.tags)]);
    for (const seat of views.slice(1)) {
      const pov = game.draw(seat);
      positions.add(JSON.stringify(pov.tags));
      assert.deepEqual([...pov.sprites].sort(), [0,1,2,3]);
      assert.deepEqual(pov.tags.map(l => l.s).sort(), ['P1','P2','P3','P4']);
      assert.notDeepEqual(pov.tags, shared.tags);
      assert.ok(pov.scales.includes(scales[i][seat] ?? scales[i].at(-1)));
      assert.deepEqual(pov, game.draw(seat));
    }
    assert.equal(positions.size, views.length, '공용 및 네 개인 카메라가 서로 다른 구도다');
    for (const seats of [[0,3],[0,2,3]]) {
      const reduced = rig(mod, 5, {seats, layout:kind === '1v3' || seats.length === 2 ? 'ABB' : 'AAB'});
      assert.deepEqual(reduced.draw().tags.map(l=>l.s).sort(), seats.map(n=>`P${n+1}`));
      reduced.finish();
    }
  });
}

function rig(mod, seed, {viewer = null, cpu = true, layout = layouts[mod.kind][0], seats = [0,1,2,3], juice = true, bg = {}} = {}) {
  const rng = rngFrom(seed), sounds = [], players = seats.map((seat, index) => ({
    seat, index, cpu, team:layout[index], name:`Dev ${seat}`, id:`dev-${seat}`,
    frames:Array.from({length:4}, (_, frame) => ({seat, frame, width:80, height:80})),
  }));
  let drawing = false, calls = 0, tick = 0, held = [], fresh = [], pointer = null, out;
  const ctx = {width:640, height:360, players, juice, speed:1,
    get viewerSeat() { assert.ok(drawing); return viewer; },
    get bg() { assert.ok(drawing); return bg; },
    input:{down:(i,k) => held.includes(i+k), pressed:(i,k) => fresh.includes(i+k), pointer:i => pointer?.index === i ? pointer : null},
    sfx(name) { assert.ok(!drawing && Object.hasOwn(audio.sfx, name), name); sounds.push(name); },
    rng() { assert.ok(!drawing); calls++; return rng(); },
  };
  const game = mod.create(ctx);
  function draw(seat = viewer) {
    viewer = seat;
    const sprites = [], labels = [], scales = [], frames = [], centers = [], stack = [];
    let transform = [1,1,0,0];
    const g = new Proxy({globalAlpha:1, measureText:s => ({width:String(s).length*7}),
      fillText(s,x,y) { labels.push({s:String(s),x,y}); },
      save() {stack.push([...transform]);}, restore() {transform = stack.pop();},
      translate(x,y) {transform[2]+=x*transform[0]; transform[3]+=y*transform[1];},
      scale(x,y) {transform[0]*=x; transform[1]*=y; if (x === y) scales.push(x);},
      drawImage(img) {
        frames.push(img);
        if (img.seat != null) { sprites.push(img.seat); centers.push(transform.slice(2)); }
      },
    }, {get:(obj,k) => obj[k] ?? (() => {}), set(obj,k,v) {assert.notEqual(k,'shadowBlur'); obj[k]=v; return true;}});
    drawing = true; game.draw(g); drawing = false;
    if (bg) assert.equal(frames[0], bg);
    const tags = labels.filter(l => /^P[1-4]$/.test(l.s));
    assert.equal(stack.length, 0);
    if (tags.length || !sounds.includes('finish')) {
      assert.equal(tags.length, players.length);
      assert.equal(centers.length, players.length);
      for (const [x,y] of centers) assert.ok(x >= 0 && x <= 640 && y >= 32 && y <= 360, `${mod.id} #${seed}: ${x}, ${y}`);
    }
    for (const [i, tag] of tags.entries()) {
      assert.ok(tag.x >= 12 && tag.x <= 628 && tag.y > 32 && tag.y <= 353);
      assert.ok(tags.slice(0,i).every(a => Math.abs(a.x-tag.x) >= 25 || Math.abs(a.y-tag.y) >= 15));
    }
    return {tags, sprites, labels, scales};
  }
  function step(n, keys = [], pos = null, dt = 1/60) {
    held = fresh = keys; pointer = pos;
    for (let i=0; i<n && !out; i++) { out = game.update(dt); tick++; fresh = []; }
    return out;
  }
  function finish(dt = 1/60, cadence = 0) {
    while (!out && tick * dt < mod.durationSec) {
      if (cadence && tick % cadence === 0) draw();
      step(1, [], null, dt);
    }
    assert.ok(out && tick * dt <= mod.durationSec, `${mod.id} #${seed}: ${tick} ticks`);
    assert.deepEqual([...out.ranking].sort(), players.map(p => p.id).sort());
    assert.deepEqual(out.ranking.slice(0, out.winners.length), out.winners);
    const side = players.find(p => p.id === out.winners[0]).team;
    assert.deepEqual([...out.winners].sort(), players.filter(p => p.team === side).map(p => p.id).sort());
    assert.deepEqual(sounds.slice(0,4), ['tick','tick','tick','start']);
    assert.deepEqual(sounds.filter(s => s === 'start' || s === 'finish'), ['start','finish']);
    game.dispose();
    return {side, out, tick, calls, sounds};
  }
  return {step, draw, finish, sounds};
}

async function practice(id, opts = {}) {
  const {default: mod} = await import(moduleUrl(id));
  const game = rig(mod, 7, {cpu:false, ...opts});
  game.step(180);
  return game;
}

test('컨베이어: 마우스 배급, 키보드 전환, 레인 이동과 폭탄 피격', async () => {
  const game = await practice('ambrosia-conveyor', {layout:'BABB'});
  const pointer = {index:1, x:155, y:172};
  const x = seat => game.draw().tags.find(tag => tag.s === seat).x;
  game.step(25, [], pointer);
  assert.ok(x('P2') < 225);
  game.step(1, ['1a'], pointer); game.step(28, [], pointer);
  game.step(1, ['1a'], pointer); game.step(12, ['1right'], pointer);
  assert.equal(game.sounds.filter(s => s === 'throw').length, 2);
  assert.ok(x('P2') > 260);
  const before = x('P4'); game.step(13, ['3left']);
  assert.ok(x('P4') < before - 80);
  game.step(43);
  assert.ok(game.sounds.includes('coin_one') && game.sounds.includes('hit'));
  const idle = await practice('ambrosia-conveyor');
  assert.equal(idle.finish().side, 'B', '배급 거부로 솔로가 이길 수 없다');
});

test('집게: 마우스로 맞춘 주자는 잡히지만 경고 후 대시하면 탈출한다', async () => {
  for (const dash of [false,true]) {
    const game = await practice('claw-of-zeus');
    const pos = {index:0, x:165, y:248};
    game.step(49, [], pos); game.step(1, ['0a'], pos);
    game.step(29, dash ? ['1a','1right'] : [], pos);
    assert.ok(game.sounds.includes('throw'));
    assert.equal(game.sounds.includes('hit'), !dash);
    assert.equal(game.sounds.includes('jump'), dash);
    assert.equal(game.sounds.includes('wrong'), dash);
  }
  const keys = await practice('claw-of-zeus');
  keys.step(24, ['0down']); keys.step(1, ['0a']); keys.step(32);
  assert.ok(keys.sounds.includes('hit'));
});

test('하키: 사람의 스매시와 3골 조기 종료', async () => {
  const game = await practice('chariot-hockey');
  let out;
  for (let i=0; i<22*60 && !out; i++) out = game.step(1, i%6 === 1 ? ['0a','1a','2a','3a'] : []);
  assert.ok(game.sounds.includes('power_shot'));
  assert.ok(out, '제한 시간보다 일찍 끝나야 한다');
  assert.ok(game.sounds.filter(s => s === 'bonus').length >= 3);
  const move = await practice('chariot-hockey');
  const y = () => move.draw().tags.find(t => t.s === 'P3').y;
  const start = y(); move.step(18, ['2down']); assert.ok(y() > start + 25);
});

test('코스터: 교대로 펌프질하고 두 사람 모두 안쪽으로 기울여야 첫 코너에서 가속한다', async () => {
  for (const together of [true,false]) {
    const game = await practice('chariot-coaster');
    for (let i=0; i<190; i++) {
      const keys = together ? ['0left','1left'] : ['0left'];
      if (i%4 === 0) keys.push(i%8 ? '0a' : '1a');
      game.step(1, keys);
    }
    assert.equal(game.sounds.includes('power_shot'), together);
    assert.equal(game.sounds.includes('wrong'), !together);
    assert.equal(game.finish().side, 'A');
  }
});

for (const [id, title, kind] of games) {
  test(`${title}: 200시드, 모든 팀 배치, 5시점의 승패·틱·난수·효과음 일치`, async t => {
    const {default: mod} = await import(moduleUrl(id));
    let wins = 0;
    for (let seed=1; seed<=200; seed++) {
      const layout = layouts[kind][(seed - 1) % layouts[kind].length];
      const ref = rig(mod, seed, {layout, bg:null}).finish();
      wins += Number(ref.side === 'A');
      for (const viewer of views) {
        const replay = rig(mod, seed, {layout, viewer}).finish(1/60, 191);
        assert.deepEqual(replay, ref, `seed=${seed} viewer=${viewer}`);
      }
      const fast = rig(mod, seed, {layout, juice:false}).finish(8/60);
      assert.deepEqual(fast.out, ref.out);
      assert.equal(fast.calls, ref.calls);
    }
    t.diagnostic(`A ${wins}/200 (${wins/2}%), B ${200-wins}/200 (${100-wins/2}%)`);
    assert.ok(wins >= 80 && wins <= 120, `A: ${wins}/200`);
  });
}
for (const [id, title, kind] of games) {
  test(`${title}: 계약과 제한 시간`, async () => {
    assert.ok(existsSync(moduleUrl(id)), `${id} 모듈 누락`);
    const {default: mod} = await import(moduleUrl(id));
    assert.deepEqual([mod.id, mod.title, mod.kind], [id, title, kind]);
    assert.ok(mod.controls.trim() && mod.rules.trim());
    assert.ok(mod.durationSec > 0 && mod.durationSec <= 35);
    assert.equal(typeof mod.create, 'function');
  });
}

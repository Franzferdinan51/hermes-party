import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MINIGAMES } from '../src/minigames/registry.mjs';
import { rngFrom } from '../src/ui/util.mjs';

// 실플레이 피드백 회귀: 일반 CPU 대전과 P1만 방향 없이 10 Hz로 누르는 경우를 같은 시드로 비교한다.
const teams = { '1v3': 'ABBB', '2v2': 'AABB' };
function play(mod, seed, mashEvery = 0) {
  let tick = 0;
  const players = Array.from({length: mod.kind === 'duel' ? 2 : 4}, (_, i) => ({
    id: `p${i}`, index:i, seat:i, team:teams[mod.kind]?.[i], cpu:!mashEvery || i !== 0,
  }));
  const game = mod.create({ width:640, height:360, speed:1, players, rng:rngFrom(seed),
    input:{down:()=>false, pressed:(i,k)=>mashEvery > 0 && !i && k === 'a' && tick % mashEvery === 0}, sfx() {} });
  for (; tick < mod.durationSec * 60; tick++) {
    const result = game.update(1/60);
    if (!result) continue;
    game.dispose();
    return result.winners;
  }
  assert.fail(`${mod.id} ${seed} 시간 초과`);
}

for (const mod of MINIGAMES) {
  test(`${mod.title}: 200시드 좌석·팀 승률, 동률, 10 Hz 광클`, t => {
    const sides = teams[mod.kind];
    const wins = Array(sides || mod.kind === 'duel' ? 2 : 4).fill(0);
    let ties = 0, mash = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const ids = play(mod, seed);
      const winners = new Set(ids.map(id => sides ? Number(sides[id[1]] === 'B') : Number(id[1])));
      if (winners.size === 1) wins[[...winners][0]]++;
      else ties++;
      // 공동 우승도 광클의 성공으로 센다.
      if (play(mod, seed, 6).includes('p0')) mash++;
    }
    const row = `${mod.id} 승 ${wins.join('/')} 동률 ${ties} 광클 ${mash}`;
    t.diagnostic(row);
    const [min, max] = wins.length === 4 ? [36,64] : [80,120];
    if (mod.id === 'gpu-heist') assert.ok(wins[0] >= 96 && wins[0] <= 108, row);
    assert.ok(wins.every(n => n >= min && n <= max) && ties <= 10 && mash < 50, row);
  });
}

test('Lead Out!: 7틱 고정 연타가 금색 링 타이밍 보너스를 자동으로 받지 않는다', () => {
  const lead = MINIGAMES.find(m => m.id === 'token-rush');
  let wins = 0;
  for (let seed=1; seed<=200; seed++) if (play(lead, seed, 7).includes('p0')) wins++;
  assert.ok(wins < 50, `7틱 연타 ${wins}/200`);
});

test('개인 화면은 C, 공유 화면은 A를 안내한다', () => {
  const noop = () => {}, gradient = () => ({addColorStop: noop});
  const wrong = [];
  for (const mod of MINIGAMES) {
    const players = Array.from({length:mod.kind === 'duel' ? 2 : 4}, (_, i) => ({
      id:`p${i}`, index:i, seat:i, team:teams[mod.kind]?.[i], cpu:false,
    }));
    const ctx = {width:640, height:360, speed:1, players, rng:rngFrom(9),
      input:{down:()=>false, pressed:()=>false}, sfx() {}, viewerSeat:null};
    const words = new Set();
    const g = new Proxy({globalAlpha:1, createLinearGradient:gradient, createRadialGradient:gradient,
      measureText:s=>({width:String(s).length*7}), fillText:s=>words.add(String(s))},
      {get:(o,k)=>k in o ? o[k] : noop});
    const game = mod.create(ctx);
    for (let tick = 0; tick <= 430; tick++) {
      if (game.update(1/60)) break;
      if (![1, 98, 130, 203, 430].includes(tick)) continue;
      for (const seat of [null, 0]) {
        ctx.viewerSeat = seat;
        words.clear(); game.draw(g);
        for (const s of words) {
          if ((seat == null ? /\bC\b/ : /\bA\b/).test(s)) wrong.push(`${mod.title} ${seat ?? '공유'}: ${s}`);
        }
      }
    }
    game.dispose();
  }
  assert.deepEqual([...new Set(wrong)], []);
});

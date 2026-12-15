// Quick-Draw Duel: only a fresh press AFTER a displayed bolt is a valid draw.
import { makeJuice, makeJuiceFlow, JUICE, clamp, STEP } from './lib-b/common.mjs';
import { countdown, drawBg, shadow } from './lib-fx/olympus.mjs';
import { drawBackdrop, resultByScore, seatColor, label } from './lib-new-duel/common.mjs';
import { C, drawRays, gradient, halo, keyCap, pill, polygon, text, wings } from '../ui/draw.mjs';

const center = { align: 'center', base: 'middle', weight: 900 };
const GOLD = '#FFD457', LIGHT = '#FFF7B9', BASE = 267, TAU = Math.PI * 2;
// 선취 2점 대신 제한시간 동안 계속 겨룬다. 남은 시간이 한 판보다 짧고 동점이면 짧은 서든데스 판을 연다.
const REVEAL = 1.3, TIMEOUT = 1.65, LAST_ROUND = 3.6;
const seconds = t => `${t.toFixed(2)}s!`;

export default {
  id: 'gradient-descent', kind: 'duel', title: 'Quick-Draw Duel', durationSec: 26,
  rules: 'Wait for the golden bolt, then strike first! Ignore the dove. Jump the gun and your rival scores. Duel until the horn: most points wins, fastest draw breaks ties.',
  controls: 'A: slash on DRAW! • Left click also works.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, 20);
    const n = ctx.players.length, size = n === 2 ? 108 : 78;
    const fighters = ctx.players.map((p, i) => ({ p, wins: 0, best: Infinity, side: i % 2 ? 1 : -1,
      x: 320 + (i % 2 ? 1 : -1) * (n === 2 ? 193 : i < 2 ? 152 : 250) }));
    let round = 1, phase = 'wait', age = 0, delay, trick, outcome = null, drum = 0;
    let sudden = false;
    function prepare(replay = false) {
      sudden = replay;
      age = 0; phase = 'wait'; outcome = null; drum = sudden ? 0.26 : 0.62;
      delay = (sudden ? 43 + Math.floor(ctx.rng() * 32) : 125 + Math.floor(ctx.rng() * 80)) * STEP;
      trick = !sudden && ctx.rng() < 0.52 ? delay * (0.39 + 0.15 * ctx.rng()) : Infinity;
      for (const s of fighters) {
        if (!s.p.cpu) continue;
        s.reaction = 0.225 + ctx.rng() * 0.23;
        s.early = trick < Infinity && ctx.rng() < 0.13 ? trick + 0.22 : Infinity;
      }
    }
    prepare();
    const decoy = () => phase === 'wait' && age >= trick && age < trick + 0.68;

    function settle(pressed, foul) {
      // Same-tick draws and double fouls are dead heats. Neither gets a free point.
      const eligible = foul ? fighters.filter(s => !pressed.includes(s)) : pressed;
      const winner = eligible.length === 1 ? eligible[0] : null;
      if (!winner) {
        // 동시 입력·더블 파울·무응답은 라운드를 소모하지 않는다. 전원 무응답은 원래 제한 시간으로 종료.
        fx.sfx(foul ? 'wrong' : 'tick');
        prepare(true);
        return;
      }
      winner.wins++;
      if (!foul) winner.best = Math.min(winner.best, age);
      outcome = { winner, foul, slipped: foul ? pressed : [], time: !foul ? age : null };
      phase = 'reveal'; age = 0;
      fx.sfx('hit'); fx.shake(foul ? JUICE.SHAKE.bust : JUICE.SHAKE.hit);
      fx.hitStop(JUICE.HITSTOP_MS.hit);
      for (const s of fighters) if (s !== winner) {
        fx.burst(s.x, BASE - (foul ? 6 : size / 2), foul ? [C.marble, C.white] : [GOLD, LIGHT, C.white], 16);
      }
    }

    function finish() {
      // 점수가 먼저, 같으면 가장 빠른 정타(초)가 이긴다. 정타가 없으면 무승부.
      const rank = s => s.wins * 100 - (Number.isFinite(s.best) ? s.best : 50);
      const result = resultByScore(ctx.players, p => rank(fighters.find(s => s.p === p)));
      const score = fighters.map(s => s.wins).sort((a, b) => b - a).join('-');
      const even = fighters.every(s => s.wins === fighters[0].wins);
      const call = result.winners.length > 1 ? 'DEAD HEAT' : even ? 'FASTEST DRAW' : 'QUICK DRAW';
      flow.finish(result, `${call}   ${score}   •   ${round} ROUNDS`);
    }

    function step(h) {
      age += h;
      if (phase === 'reveal') {
        if (age >= REVEAL - 1e-8) {
          const even = fighters.every(s => s.wins === fighters[0].wins);
          round++; prepare(even && flow.left < LAST_ROUND);
        }
      } else {
        const waiting = phase === 'wait';
        // Input.view와 LAN 모두 좌클릭을 좌석별 A 에지로 전달한다. 누르고 있는 버튼은 재발동하지 않는다.
        const pressed = fighters.filter(s => s.p.cpu ? age >= (waiting ? s.early : s.reaction) : flow.human(s.p).pA);
        // Process edges before advancing to DRAW; a press on the cue-producing step was still blind.
        if (pressed.length) settle(pressed, waiting);
        else if (waiting) {
          if (age >= delay - 1e-8) {
            phase = 'draw'; age = 0;
            fx.sfx('hit'); fx.shake(JUICE.SHAKE.big); fx.burst(320, BASE - 20, [LIGHT, GOLD, C.white], 20);
          } else if (age >= drum) {
            fx.sfx('tick'); drum = age + 0.28 + 0.23 * (1 - age / delay);
          }
        } else if (age >= TIMEOUT) settle([], false);
      }
      if (flow.timeUp()) finish();
    }

    function actor(g, s) {
      const slip = outcome?.slipped.includes(s), won = outcome?.winner === s;
      const lunge = won && !outcome.foul ? Math.sin(Math.PI * Math.min(1, age / 0.55)) : 0;
      const u = slip ? clamp(age * 3.3, 0, 1) : 0;
      const recoil = !slip && outcome?.winner && !won ? Math.sin(Math.PI * Math.min(1, age / 0.5)) : 0;
      const x = s.x + s.side * ((n === 2 ? 25 : 8) * recoil - 64 * lunge - 12 * u);
      const y = BASE - 9 * recoil - 17 * Math.sin(u * Math.PI);
      shadow(g, x, BASE + 1, size * 0.8);
      g.save(); g.translate(x, y); g.rotate(s.side * (u * 1.18 + recoil * 0.28 - lunge * 0.25));
      // Long windblown scarves behind the shoulders keep both silhouettes facing the centre.
      g.save(); g.scale(s.side, 1);
      const flutter = 5 * Math.sin(fx.t * 6 + s.x), scarf = size * 0.39;
      polygon(g, [[4, -scarf], [43, -scarf - 6], [size * 0.74, -scarf - 22 + flutter], [size * 0.66, -scarf - 10 + flutter],
        [size * 0.8, -scarf - 7 + flutter], [44, -scarf + 5], [3, -scarf + 8]], gradient(g, 0, 0, size * 0.8, 0, '#632440', seatColor(s.p), C.white));
      g.restore();
      g.scale(1, 1 + 0.016 * Math.sin(fx.t * 5));
      const flip = s.p.id === 'jquesnelle' ? s.side > 0 : s.side < 0; // This walk cycle faces right at rest.
      fx.drawSprite(g, s.p, 0, 0, { size, hurt: slip || (outcome && !won), action: won && !outcome.foul, flip });
      g.restore();
      const ty = BASE - size - 27 - 14 * recoil;
      const col = seatColor(s.p);
      pill(g, x - 40, ty - 11, 80, 23, { border: col, lineWidth: 1.7 });
      text(g, label(s.p), x - 23, ty + 1, { ...center, size: 13, color: col, shadow: null });
      star(g, x + 6, ty, 8, s.wins > 0);
      text(g, `×${s.wins}`, x + 25, ty + 1, { ...center, size: 13, color: C.white, shadow: null });
      if (slip) {
        for (let i = 0; i < 3; i++) star(g, x + s.side * 44 + Math.sin(fx.t * 6 + i * 2.1) * 24, BASE - 73 + Math.cos(fx.t * 6 + i * 2.1) * 6, 6, true);
      }
    }

    function cue(g, key) {
      if (phase === 'wait') {
        if (decoy()) dove(g, (age - trick) / 0.68);
        else {
          const pulse = 1 + 0.07 * Math.cos(age * 13);
          halo(g, 320, 160, 54 * pulse, '#372548', 0.7);
          text(g, 'WAIT...', 320, 160, { ...center, size: 23, color: C.white, outline: C.deep });
        }
      } else if (phase === 'draw') {
        thunder(g, age, key);
      } else {
        const { winner, foul, time } = outcome;
        const word = foul ? 'FOUL!' : seconds(time);
        text(g, word, 320, 111, { ...center, size: 40, color: foul ? '#FF8394' : LIGHT, outline: C.deep });
        pill(g, 267, 134, 106, 26, { border: seatColor(winner.p) });
        text(g, `${label(winner.p)}  +1`, 320, 148, { ...center, size: 16, color: C.white });
      }
    }

    return {
      update(dt) { flow.update(dt, step); return flow.done ? flow.result : null; },
      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, phase === 'draw' ? 0.45 : 0.16)) drawBackdrop(g, 640, 360);
        if (flow.carding) { fx.drawFinishCard(g, flow.result, ctx.players, flow.banner); return; }
        const counting = flow.phase === 'count';
        const key = ctx.viewerSeat == null ? 'A' : 'C';
        const focus = phase === 'draw' ? 1 : outcome?.time != null ? Math.max(0, 1 - age / 0.5) ** 2 : 0;
        g.save();
        if (focus) {
          g.translate(320, 180); g.scale(1 + focus * 0.25, 1 + focus * 0.25); g.translate(-320, -180);
        }
        fx.beginWorld(g);
        stage(g, fx.t);
        if (outcome?.time != null && age < 0.52) slash(g, outcome.winner, age);
        for (const s of fighters) actor(g, s);
        fx.endWorld(g);
        fx.drawOverlay(g);
        g.restore();
        if (counting) {
          countdown(g, flow.t, flow.countSec, `Wait for DRAW!  ${key} or click.  Early = foul!`,
            { title: 'QUICK-DRAW DUEL', titleY: 62, numY: 160, w: 348, y: 305 });
          return;
        }
        wings(g, 320, 24, 67, 28, GOLD);
        pill(g, 251, 10, 138, 28, { border: GOLD, top: '#50365A' });
        text(g, sudden ? 'SUDDEN DEATH' : `ROUND ${round}`, 320, 25, { ...center, size: sudden ? 13 : 15, color: LIGHT });
        fx.drawTimer(g, 446, 24, flow.clockLeft);
        cue(g, key);
        if (phase === 'wait') {
          text(g, 'Most points at the horn', 320, 299, { ...center, size: 14, color: LIGHT, outline: C.deep });
          text(g, `${key} or click on the golden bolt!`, 320, 326, { ...center, size: 17, color: C.white, outline: C.deep });
        }
      },
      get state() {
        return { phase: flow.playing ? phase : flow.phase, round, sudden, wins: fighters.map(s => s.wins), left: flow.left,
          decoy: flow.playing && decoy(), untilBolt: phase === 'wait' ? delay - age : 0, age, reaction: outcome?.time ?? null };
      },
      dispose() {},
    };
  },
};

function star(g, x, y, r, lit) {
  const shape = Array.from({ length: 10 }, (_, i) => {
    const a = i * Math.PI / 5, d = i % 2 ? r * 0.48 : r;
    return [x + Math.sin(a) * d, y - Math.cos(a) * d];
  });
  polygon(g, shape, lit ? gradient(g, x, y - r, x, y + r, LIGHT, GOLD, '#F07C14') : '#47416C');
  g.strokeStyle = lit ? LIGHT : '#ABA1CD'; g.lineWidth = 1; g.stroke();
}

function stage(g, t) {
  // Warm sunset rim over the mountain backdrop and an ivory duelling terrace at the cliff edge.
  halo(g, 58, 128, 340, '#FF9A51', 0.64, 226);
  halo(g, 318, 206, 290, '#FFC066', 0.54, 185);
  polygon(g, [[0, 240], [640, 240], [640, 360], [0, 360]], gradient(g, 0, 240, 0, 360, '#E8B78E', '#FFF2CB', '#A66B51', '#362440', '#100F2C'));
  for (let i = -6; i <= 6; i++) polygon(g, [[320 + 58 * i, 240], [322 + 58 * i, 240], [324 + 123 * i, 344], [320 + 123 * i, 344]], '#7F475853');
  for (const side of [-1, 1]) {
    g.save(); g.translate(320, 240); g.scale(side, 1);
    for (let i = 0; i < 7; i++) {
      const x = 74 + i * 40;
      polygon(g, [[x, 55], [x + 12, 47], [x + 34, 47], [x + 24, 55], [x + 34, 63], [x + 12, 63]], '#FFE8AC75');
    }
    for (let i = 0; i < 3; i++) {
      const d = (t * 86 + i * 127) % 380;
      halo(g, d, 23 + i * 8, 64, '#FFF4D7', 0.7, 7 + i * 4);
    }
    g.restore();
  }
  for (let i = 0; i < 32; i++) {
    const x = (i * 113 + t * (33 + i % 5 * 11)) % 690 - 25, y = (i * 83 + 25 * t) % 291 + 7 * Math.sin(2 * t + i);
    g.save(); g.translate(x, y); g.rotate(t * 2.7 + i);
    polygon(g, [[-5, 0], [-2, -2], [4, -2], [3, 0], [5, 1], [0, 2]], i % 3 ? '#FF91A6' : '#FFF1E7'); g.restore();
  }
}

function dove(g, u) {
  const x = 246 + 146 * u, y = 162 - Math.sin(u * Math.PI) * 36;
  g.save(); g.translate(x, y);
  for (let i = 0; i < 6; i++) {
    g.beginPath(); g.arc(-20 - 8 * i, 6 * Math.sin(i * 2), 10 - i, 0, TAU);
    g.fillStyle = '#FFFFFF8A'; g.fill();
  }
  const flap = Math.sin(u * 22) * 19;
  polygon(g, [[-28, -7], [-10, -3], [-20, -9 - flap], [2, -8], [7, -14], [15, -14], [20, -8], [15, 3], [7, 10], [-6, 10], [-18, 5], [-30, 8]], C.white);
  g.strokeStyle = '#543B68'; g.lineWidth = 1.8; g.stroke();
  polygon(g, [[-11, 2], [-19, 5 + flap], [-2, 7], [6, 1]], '#C1C7E4');
  polygon(g, [[18, -9], [26, -6], [18, -4]], GOLD);
  g.beginPath(); g.arc(13, -9, 2, 0, TAU); g.fillStyle = C.deep; g.fill();
  text(g, '?', 0, -38, { ...center, color: C.white, size: 23, outline: C.deep }); g.restore();
}

function thunder(g, t, key) {
  drawRays(g, 320, 161, 310, t, { count: 24, speed: 0.18, color: GOLD, alpha: 0.65 });
  halo(g, 320, 158, 140, '#FFAA1C', 1);
  g.save(); g.translate(320, 145); g.scale(1 + Math.max(0, 0.15 - t), 0.91);
  const shape = [[10, -95], [-44, -3], [-9, -6], [-28, 58], [53, -33], [15, -27], [51, -95]];
  g.lineJoin = 'round';
  polygon(g, shape, GOLD);
  for (const [w, c] of [[13, '#AA4922'], [9, '#FFAC13'], [4, '#FFF9AC']]) { g.lineWidth = w; g.strokeStyle = c; g.stroke(); }
  polygon(g, shape, gradient(g, 0, -95, 0, 58, '#FFFDBF', '#FFD51B', '#FF891D'));
  polygon(g, [[11, -90], [-40, -6], [0, -11], [-21, 44], [14, -19], [-22, -13], [31, -90]], '#FFFEDE');
  g.restore();
  text(g, 'DRAW!', 320, 215, { ...center, color: LIGHT, size: 51, outline: '#5C172A', weight: 1000 });
  keyCap(g, key, 301, 252, GOLD, { w: 38, h: 37, size: 26 });
}

function slash(g, winner, t) {
  g.save(); g.translate(320, 208); g.scale(-winner.side, 1);
  const x = Math.min(190, -190 + t * 2000);
  g.globalAlpha *= Math.min(1, (0.52 - t) * 4);
  for (const [width, col] of [[28, '#FF7441'], [19, GOLD], [9, C.white]]) {
    polygon(g, [[-184, 42], [-60, -width], [x, -62], [70, width * 0.75]], col);
  }
  halo(g, x, -44, 86, LIGHT, 0.94);
  star(g, x, -40, 27, true); g.restore();
}
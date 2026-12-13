import { makeJuice } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { actionCamera, eliminate, fall, watching } from './context-overflow.mjs';
import { actor, arena, clamp, label, line, oval, star } from './token-rush.mjs';
import { cast } from './scroll-squirm.mjs';
import { gradient, polygon, roundRectPath } from '../ui/draw.mjs';
import { shuffle } from '../ui/util.mjs';

const PLAY = 20, LENGTH = 3045, TRACK = 108, RAIL = 23, SPEED = 188;
const wave = t => -158 + 180 * t + 0.34 * t * t;
// 발끝에서 멀수록 점점 좁아지는 수로. 모든 주자와 장애물이 같은 소실점을 공유한다.
function point(x, d) {
  const depth = d / (1 + Math.abs(d) / (d < 0 ? 150 : 235));
  const scale = 1 - depth * 0.0029;
  return { x: 320 + (x - 320) * scale, y: 221 - depth * 0.91, scale };
}
function lane(g, s, base) {
  const edge = (offset, d) => {
    const p = point(s.track + offset, d); return [p.x, p.y];
  };
  const end = Math.min(LENGTH + 210 - base, 880);
  const strip = (x, w, a, b, paint) => {
    polygon(g, [edge(x, a), edge(x, b), edge(x + w, b), edge(x + w, a)], paint);
  };
  const c = seatColor(s.p);
  strip(-53, 106, -810, end, '#3B3057');
  strip(-50, 100, -810, end, gradient(g, 0, 45, 0, 348, '#F9FAFF', '#FFF0C6', '#E4AF71'));
  for (const side of [-1, 1]) {
    strip(side * 48 - 2, 4, -810, end, '#B37330');
    strip(side * 44 - 1, 2, -810, end, '#FFFDD0');
    strip(side * 40 - 1, 2, -810, end, c);
  }
  for (let d = -base % 45 - 540; d < end; d += 45) {
    strip(-46, 92, d, d + 2, '#80645A88');
    strip(-46, 92, d + 2, d + 4, '#FFFBE3');
    strip(-1.25, 2.5, d + 9, d + 38, '#94644699');
  }
  if (LENGTH - base < end) {
    for (let i = 0; i < 10; i++) for (let k = 0; k < 2; k++) {
      const d = LENGTH - base + k * 10;
      strip(-46 + i * 9.2, 9.2, d, d + 10, (k + i) % 2 ? '#FFFEF4' : '#181A43');
    }
  }
}

// 낮은 장애물은 위 화살표, 높은 벽은 옆 차선으로 향하는 화살표로 구별한다.
function gate(g, x, d, side) {
  const pos = point(x + side * RAIL, d), w = side ? 20 : 42, h = side ? 40 : 19;
  const paint = side ? '#BA236A' : '#0968A5';
  g.save(); g.translate(pos.x, pos.y); g.scale(pos.scale, pos.scale);
  oval(g, 0, 1, w + 3, 5, '#3B1B485C');
  polygon(g, [[-w, 0], [-w, -h], [-w + 5, -h - 5], [w - 3, -h - 5], [w, -h], [w, 0]], '#44214C');
  polygon(g, [[-w + 2, -h + 2], [-w + 6, -h - 3], [w - 4, -h - 3], [w - 1, -h + 2]], '#FFFCD2');
  polygon(g, [[2 - w, -h + 2], [w - 2, -h + 2], [w - 2, -1], [2 - w, -1]],
    gradient(g, 0, -h, 0, 0, side ? '#FF765E' : '#49F1FD', paint, paint));
  for (const k of [-1, 1]) {
    const sign = k * (w - 5);
    line(g, '#FED476', 3, sign, -h + 2, sign, -2);
    if (side) line(g, '#FFFDE8', 3.3, k * 5 + side * 4, -29, k * 5 - side * 4, -20, k * 5 + side * 4, -11);
    else line(g, '#FFFDE8', 3.5, k * 14 - 8, -6, k * 14, -14, k * 14 + 8, -6);
  }
  g.restore();
}

function domino(g, x, d, phase, index) {
  const p = point(x, d), tilt = clamp(phase, 0, 1) * Math.PI / 2;
  const lift = 42 * Math.cos(tilt), reach = 31 * Math.sin(tilt);
  g.save(); g.translate(p.x, p.y); g.scale(p.scale, p.scale);
  oval(g, 0, 0, 37, 6, '#47224166');
  g.save();
  g.scale(1, (lift + reach * 0.53) / 43);
  roundRectPath(g, -35, -44, 70, 48, 6); g.fillStyle = '#67404B'; g.fill();
  roundRectPath(g, -33, -43, 66, 43, 5);
  g.fillStyle = gradient(g, -12, -43, 18, 0, '#FFFFE6', '#FFDF9A', '#D58845'); g.fill();
  roundRectPath(g, -30, -40, 60, 36, 4); g.fillStyle = '#FFF4D7'; g.fill();
  line(g, '#AD7046', 2, 0, -39, 0, -5);
  // 높이가 다른 점 배열도 같은 중심선에서 쓰러지도록 한다.
  const dots = [[0, 0], [-7, -9], [7, 9], [-7, 9], [7, -9]];
  for (const side of [-1, 1]) {
    const n = 1 + (index + (side === 1 ? 2 : 0)) % 5;
    for (let i = 0; i < n; i++) {
      const [px, py] = dots[i + (n % 2 ? 0 : 1)];
      oval(g, side * 15 + px, -22 + py, 3.1, 3.1, '#452949');
    }
  }
  g.restore(); g.restore();
}

export default {
  id: 'domino-rush', title: 'Domino Rush', kind: '4way', durationSec: PLAY + 4,
  rules: 'Jump blue hurdles and sidestep pink walls. A clean streak makes you faster. Beat the falling dominoes to the checkered line!',
  controls: 'Left / Right: Switch lanes. A: Jump',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    // 모든 트랙의 장애물 순서와 통과 시점이 같다. 벽 방향만 시드로 정한다.
    const gates = Array.from({ length: 15 }, (_, i) => ({ at: 253 + 184 * i,
      side: i === 0 || (i > 1 && (i % 3 === 0 || rng() < 0.28)) ? 0 : rng() < 0.5 ? 1 : -1 }));
    const team = ctx.players.map((p, i) => {
      const track = 320 + TRACK * (i - (ctx.players.length - 1) / 2);
      return { ...actor(p, track, 221), track, lane: 0, d: 0, air: 0, lift: 0, next: 0, streak: 0, finish: Infinity };
    });
    let base = 0, end = Infinity, view;
    const follow = actionCamera(team, s => ({ x: 320 + (s.x - 320) * 0.12, y: 188 + (s.y - 221) * 0.67 }));
    function plan(s) {
      const gate = gates[s.next];
      if (!gate) return;
      s.react = gate.side ? 20 + rng() * 85 : 27 + rng() * 49;
      if (rng() < 0.135) s.react = 3;
    }
    for (const s of team) plan(s);
    function race(s, input, h, t) {
      const obstacle = gates[s.next], gap = obstacle ? obstacle.at - s.d : Infinity;
      let jump = input?.pressed.a;
      if (input) {
        const { pressed, down } = input;
        const dir = +(pressed.right || down.right) - +(pressed.left || down.left);
        if (dir) s.lane = dir;
      } else if (gap <= s.react && obstacle) {
        if (obstacle.side) s.lane = -obstacle.side;
        else jump = true;
      }
      s.stun = Math.max(0, s.stun - h); s.cool = Math.max(0, s.cool - h);
      s.move = !s.stun;
      if (jump && !s.cool && !s.stun) {
        s.air = 0.51; s.cool = 0.77; fx.sfx('jump'); fx.squash(s.p.id, 'jump');
      }
      s.air = Math.max(0, s.air - h);
      s.lift = 34 * Math.sin(Math.PI * s.air / 0.51);
      if (s.move) {
        s.x += clamp(s.track + s.lane * RAIL - s.x, -234 * h, 234 * h);
        s.d += h * (SPEED + Math.min(s.streak, 4) * 1.6);
      }
      if (obstacle && s.d >= obstacle.at) {
        const clear = obstacle.side ? (s.x - s.track) * obstacle.side < -7 : s.lift > 17;
        if (clear) {
          s.streak++; fx.burst(s.x, s.y, '#FFF2AD', 5);
          if (s.streak === 3) fx.sfx('bonus');
        } else {
          s.stun = 0.36; s.streak = s.air = s.lift = 0; fx.squash(s.p.id, 'land');
          fx.burst(s.x, s.y - 7, '#FF6635', 10); fx.sfx('wrong'); fx.shake(0.18); fx.hitStop(35);
        }
        s.next++; plan(s);
      }
      if (s.d >= LENGTH) {
        s.finish = t - (s.d - LENGTH) / (SPEED + Math.min(s.streak, 4) * 1.6);
        s.move = false; fx.burst(s.x, s.y, '#FFCD56', 16); fx.sfx('bonus');
      } else if (s.d <= wave(t)) eliminate(s, t, fx);
    }
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Domino Rush', hint: 'A jumps blue hurdles   •   Steer around pink walls', layout: [320, 110],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= end) return flow.finish();
        if (end < Infinity) return;
        for (const [i, s] of team.entries()) if (!s.out && !Number.isFinite(s.finish)) race(s, humans[i], h, t);
        const live = team.filter(s => !s.out);
        if (live.length) base = live.reduce((total, s) => total + s.d, 0) / live.length;
        for (const s of live) s.y = point(s.x, s.d - base).y;
        if (!live.length || live.some(s => Number.isFinite(s.finish))) end = t + 0.63;
      },
      result() {
        const sorted = shuffle(team, rng).sort((a, b) => a.finish - b.finish || b.d - a.d);
        return { ranking: sorted.map(s => s.p.id), winners: [sorted[0].p.id] };
      },
      hud(g, t, flow, viewer) {
        watching(g, viewer, view, 455);
        const leader = Math.max(...team.map(s => s.d));
        label(g, `${Math.min(100, Math.floor(100 * (view?.focus.d ?? leader) / LENGTH))}%  ·  Finish`, 575, 14, 12, '#FFEFA4');
      },
      draw(g, t, flow, viewer) {
        view = follow(viewer, flow.st.rawPlayT, 1.35);
        g.save(); view?.camera.apply(g);
        for (const s of team) lane(g, s, base);
        const front = wave(Math.min(t, end - 0.63));
        const figures = [];
        for (const s of team) {
          for (let i = gates.length - 1; i >= s.next; i--) {
            const obstacle = gates[i], d = obstacle.at - base;
            if (d < 680 && d > -200) gate(g, s.track, d, obstacle.side);
          }
          const p = point(s.x, s.d - base);
          figures.push({ ...s, x: p.x, size: 42 * p.scale, boost: s.streak >= 3 });
          if (s.out) fall(g, fx, s);
          if (s.streak >= 3 && !s.out) for (const side of [-1, 1]) {
            star(g, p.x + side * 14, p.y + 6 + Math.sin(fx.t * 18 + side) * 5, 5, '#FFF1A3');
          }
        }
        // 넘어지는 앞줄부터 바닥에 누운 뒷줄까지 그린 뒤 주자를 올려 시야를 지킨다.
        const tip = Math.floor(front / 50);
        for (const s of team) {
          for (let i = tip; i > tip - 4; i--) domino(g, s.track, i * 50 - base, (front - i * 50) / 50, i + 20);
        }
        cast(g, fx, figures, t, view, viewer);
      },
    });
  },
};

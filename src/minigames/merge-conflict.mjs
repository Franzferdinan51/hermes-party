import { makeJuice } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { gradient, halo, polygon } from '../ui/draw.mjs';
import { actor, arena, bomb, clamp, contacts, dist, drawTeam, label, line, openSlot,
  oval, run, star, stick, TAU, unit } from './token-rush.mjs';
import { actionCamera, watching, personalOverlay, eliminate, fall, survival } from './context-overflow.mjs';

const PLAY = 23, PILLARS = [{ x: 191, y: 181 }, { x: 449, y: 181 }, { x: 191, y: 283 }, { x: 449, y: 283 }];
const START = [[93, 222], [547, 222], [318, 163], [318, 314]];
const between = (s, target, obstacle) => {
  const d = unit(target.x - s.x, target.y - s.y);
  const f = (obstacle.x - s.x) * d.x + (obstacle.y - s.y) * d.y;
  return f > 0 && f < dist(s, target) && Math.hypot(obstacle.x - s.x - d.x * f, obstacle.y - s.y - d.y * f) < 34;
};
function pillar(g, x, y) {
  oval(g, x, y + 2, 29, 10, '#130B23A8');
  const marble = gradient(g, x - 17, y, x + 17, y, '#824F50', '#FFF3CF', '#D89970', '#774355');
  for (const h of [3, 8, 13]) oval(g, x, y - h, 23 - h * 0.25, 8, marble, '#59313A', 1.2);
  polygon(g, [[x - 15, y - 12], [x - 14, y - 47], [x + 14, y - 47], [x + 15, y - 12]], marble);
  for (let i = -10; i <= 11; i += 5) line(g, '#6A394A80', 2, x + i, y - 12, x + i, y - 44);
  oval(g, x, y - 43, 19, 7, '#C16934', '#622841');
  oval(g, x, y - 47, 21, 8, marble, '#673A52', 2);
  oval(g, x, y - 51, 21, 8, '#FDE4AE', '#FFFBCE');
  oval(g, x, y - 51, 15, 5, '#C2805D', '#8A4545');
}
function board(g) {
  const floor = [[32, 156], [86, 130], [554, 130], [608, 156], [629, 316], [581, 342], [59, 342], [11, 316]];
  polygon(g, floor, gradient(g, 0, 130, 0, 338, '#80525CDE', '#B97154E6', '#744158F3'));
  line(g, '#FFB56C', 3, ...floor.flat(), ...floor[0]);
  for (let r = 42; r < 230; r += 86) oval(g, 320, 235, r, r * 0.44, null, '#F6CB9C57', 3);
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    line(g, '#F6CB9C50', 2, 320 + 42 * Math.cos(a), 235 + 19 * Math.sin(a), 320 + 214 * Math.cos(a), 235 + 94 * Math.sin(a));
  }
  for (const p of PILLARS) pillar(g, p.x, p.y);
}

// 화면 가장자리만 밝힌다. 남은 시간이 짧을수록 금빛 테두리가 더 자주 뛴다.
function fusePulse(g, remaining) {
  const beat = (1 + Math.cos(TAU * remaining * (remaining < 2 ? 3 : 2))) / 2;
  g.save();
  g.globalAlpha *= 0.55 + beat * 0.45;
  const edge = (x, y, dx, dy, w, h) => {
    const glow = gradient(g, x, y, x + dx, y + dy, '#FF301A', '#FF361C66', '#FF361C00');
    polygon(g, [[x, y], [x+w, y], [x+w, y+h], [x, y+h]], glow);
  };
  edge(0, 28, 24, 0, 24, 332); edge(640, 28, -24, 0, -24, 332);
  edge(0, 28, 0, 24, 640, 24); edge(0, 360, 0, -24, 640, -24);
  line(g, '#FFE46A', 2 + 3 * beat, 3, 31, 637, 31, 637, 357, 3, 357, 3, 31);
  g.restore();
}

function carrierArrow(g, camera, focus, carrier) {
  const from = camera.toScreen(focus.x, focus.y - 21);
  const to = camera.toScreen(carrier.x, carrier.y - 21);
  const dx = to.x - from.x, dy = to.y - from.y;
  // 보유자가 보일 때도 방향을 알 수 있도록, 내 캐릭터 근처에 나침반처럼 붙인다.
  const dir = unit(dx, dy);
  const x = clamp(from.x + dir.x * 53, 21, 619), y = clamp(from.y + dir.y * 53, 49, 339);
  g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate(Math.atan2(dy, dx));
  polygon(g, [[17, 0], [-11, -12], [-7, 0], [-11, 12]], '#32172A');
  polygon(g, [[13, 0], [-8, -9], [-4, 0], [-8, 9]], '#FFEA79');
  polygon(g, [[8, 0], [-5, -5], [-2, 0], [-5, 5]], '#E92729');
  g.restore();
}

export default {
  id: 'merge-conflict', title: 'Hot Potato Bomb', kind: '4way', durationSec: PLAY + 4,
  rules: 'Dash into a rival to pass the bomb! Its carrier runs faster. You get half a second of safety after passing. Last survivor wins.',
  controls: 'Move freely. A: Dash to tag or dodge',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    // 외곽 두 자리만 기둥 뒤로 바로 숨을 수 있다. 4인전은 좌석 대신 출발 지점을 회전한다.
    const start = ctx.players.length === 4 ? Math.floor(rng() * 4) : 0;
    const team = ctx.players.map((p, i) => ({ ...actor(p, ...START[(i + start) % 4]), safe: 0 }));
    const live = () => team.filter(s => !s.out);
    let carrier = team[Math.floor(rng() * team.length)], fuse = 7, expiry = 7, next = 0, blast;
    let lock = 0;
    function ai(s, t) {
      if (!carrier) return { x: 0, y: 0 };
      const chase = s === carrier;
      if (s.think <= t || s.chasing !== chase || s.goal?.out) {
        s.think = t + 0.15 + rng() * 0.13;
        s.chasing = chase;
        if (chase) {
          const rivals = live().filter(q => q !== s);
          const cost = q => dist(s, q) + (q.safe > t ? 80 : 0) + (PILLARS.some(p => between(s, q, p)) ? 65 : 0);
          s.goal = rivals.sort((a, b) => cost(a) - cost(b))[0] || { x: 320, y: 234 };
        } else {
          // Flee to an open pocket with a pillar between us and the carrier.
          let best = -Infinity;
          for (const [x, y] of [[65, 155], [65, 308], [575, 155], [575, 308], [318, 174], [318, 315]]) {
            const q = { x, y };
            const value = dist(q, carrier) - dist(q, s) * 0.38 + (PILLARS.some(p => between(q, carrier, p)) ? 49 : 0) + rng() * 83;
            if (value > best) { best = value; s.goal = q; }
          }
        }
      }
      const q = s.goal, d = dist(s, q);
      let aim = unit(q.x - s.x, q.y - s.y);
      if (!chase && dist(s, carrier) < 138) {
        const side = s.y < 232 ? 1 : -1;
        aim = unit((s.x < 120 ? 1 : s.x > 520 ? -1 : aim.x) + (s.x - carrier.x) / 155, side * 0.82);
      } else if (d < 12) aim = { x: 0, y: 0 };
      for (const p of PILLARS) if (dist(s, p) < 64 && between(s, q, p)) {
        const side = (p.x - s.x) * aim.y - (p.y - s.y) * aim.x > 0 ? 1 : -1;
        aim = unit(aim.x - side * aim.y * 1.6, aim.y + side * aim.x * 1.6);
        break;
      }
      return { ...aim, a: !s.cool && (chase ? d < 103 && t > lock : dist(s, carrier) < 74 && rng() < 0.11) };
    }
    const follow = actionCamera(team, s => ({ x: s.x, y: s.y - 42 }));
    let view;
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Hot Potato Bomb', hint: 'Press the shown A button to dash and pass the bomb!', layout: [249, 212],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (team.length === 1) { flow.finish(); return; }
        if (!carrier && t >= next) {
          const left = live();
          if (left.length <= 1) { flow.finish(); return; }
          carrier = left[Math.floor(rng() * left.length)];
          fuse = 4 + left.length * 0.7; expiry = t + fuse;
          carrier.cool = 0; carrier.think = 0;
        }
        for (const [i, s] of team.entries()) if (!s.out) {
          const key = humans[i] ? stick(humans[i]) : ai(s, t);
          run(s, key, h, s === carrier ? 160 : 136, s === carrier ? 514 : 398, 0.18, s === carrier ? 0.64 : 1.08, fx);
          for (const p of PILLARS) if (dist(s, p) < 36) {
            const d = unit(s.x - p.x, s.y - p.y);
            s.x = p.x + 36 * d.x; s.y = p.y + 36 * d.y; s.dash = 0;
          }
          s.x = clamp(s.x, 47, 593); s.y = clamp(s.y, 153, 320);
        }
        // Passing consumes the carrier's dash; one collision can never double-pass.
        if (carrier && carrier.dash && t >= lock) {
          const targets = live().filter(q => q !== carrier && q.safe <= t && dist(q, carrier) < 43);
          if (targets.length) {
            const q = targets.length === 1 ? targets[0] : targets[Math.floor(rng() * targets.length)];
            const d = unit(q.x - carrier.x, q.y - carrier.y);
            carrier.dash = 0; carrier.safe = lock = t + 0.5;
            carrier.vx = -d.x * 203; carrier.vy = -d.y * 203;
            q.dash = 0; q.cool = 0.27; q.vx = d.x * 117; q.vy = d.y * 117;
            carrier = q;
            fx.burst(q.x, q.y - 19, '#FFD057', 12); fx.shake(0.17); fx.hitStop(42); fx.sfx('hit', q.p.id);
          }
        }
        contacts(team, 39, () => {});
        if (carrier && t >= expiry - 1e-8) {
          blast = { x: carrier.x, y: carrier.y - 53, start: fx.t };
          eliminate(carrier, t, fx); fx.burst(blast.x, blast.y, '#FF8A25', 22);
          carrier = null; next = t + 0.91;
        }
      },
      result: () => survival(team, s => s === carrier ? 0 : 1),
      hud(g, t, flow, viewer) {
        watching(g, viewer, view);
        if (!carrier) return;
        if (view && flow.playing) {
          if (viewer === carrier) fusePulse(g, expiry - t);
          else if (view.focus !== carrier) carrierArrow(g, view.camera, view.focus, carrier);
        }
        label(g, `${Math.max(0, expiry - t).toFixed(1)} s`, 575, 15, 15, expiry - t < 2 ? '#FF8870' : '#FFED89');
      },
      draw(g, t, flow, viewer) {
        view = follow(viewer, flow.st.rawPlayT + flow.st.slowT, viewer === carrier ? 1.50 : 1.40);
        if (view) view.camera.apply(g);
        board(g);
        for (const s of team) {
          if (s.out) fall(g, fx, s);
          else if (s.safe > t) oval(g, s.x, s.y - 21, 26, 26, '#8DFFFF45', '#B5FFFF', 2);
          else if (s === carrier) oval(g, s.x, s.y, 27, 8, '#FF441880', '#FFCF44', 3);
        }
        const figures = team.map(s => s === carrier && t < lock ? { ...s, hurt: true } : s);
        drawTeam(g, fx, figures, t, [], blocks => {
          if (carrier) {
            const remaining = expiry - t, hot = remaining < 1.8;
            const color = hot ? (Math.sin(35 * t) > 0 ? '#FFF4C5' : '#FF4023') : remaining < 3.6 ? '#FF892B' : '#FFEA46';
            // 화면 밖 보유자는 방향만 표시하고, 화면 안에서는 폭탄과 HUD가 겹치지 않게 한다.
            const target = view?.camera.toScreen(carrier.x, carrier.y - 21);
            if (target && (target.x < 0 || target.x > 640 || target.y < 32 || target.y > 360)) return;
            const floor = view ? view.camera.y - (180 - 32) / view.camera.zoom : 30;
            const spot = openSlot(carrier.x, carrier.y - 87, 29, 36, blocks, floor);
            if (!spot) return;
            const [x, y] = spot;
            halo(g, x, y, 41, '#FF721F', 0.88);
            oval(g, x, y, 26, 26, '#2A102CA0', '#431C30', 4);
            g.beginPath(); g.arc(x, y, 26, -Math.PI / 2, TAU * Math.max(0, remaining / fuse) - Math.PI / 2);
            g.strokeStyle = color; g.lineWidth = 4; g.stroke();
            bomb(g, x, y, 20, fx.t, false, hot && Math.sin(35 * t) > 0);
            polygon(g, [[x - 5, y + 29], [x + 5, y + 29], [x, y + 35]], seatColor(carrier.p));
          } else if (blast) {
            const u = (fx.t - blast.start) / 0.76;
            if (u >= 1) return;
            const slot = openSlot(blast.x, blast.y, 47, 30, blocks);
            if (!slot) return;
            const [x, y] = slot;
            g.save(); g.globalAlpha *= Math.min(1, (1 - u) * 3);
            star(g, x, y, 40 + 13 * u, '#FF4320', 12, 0.53);
            star(g, x, y, 35 + 10 * u, '#FFDB3B', 11, 0.54);
            label(g, 'BOOM!', x, y, 21, '#FFF8D7', '#6A1326'); g.restore();
          }
        });
        if (viewer) personalOverlay(g, fx);
      },
    });
  },
};
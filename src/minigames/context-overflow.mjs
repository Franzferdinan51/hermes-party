// The simulation is a circle. Apply foreshortening only at the camera.
import { makeJuice, seatOf } from './lib-a/common.mjs';
import { Camera } from '../ui/camera.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { gradient, polygon, halo, pill } from '../ui/draw.mjs';
import { arena, actor, run, stick, unit, contacts, knock, drawTeam, dist, oval, line, star, label, TAU } from './token-rush.mjs';

const C = { x: 320, y: 207 }, DEPTH = 0.49;
const RADII = [234, 196, 156, 114];
const project = y => C.y + (y - C.y) * DEPTH;
const PLAY = 26, SHRINK = 8, FINAL = RADII.length - 1;

// 배경은 화면 전체에 따로 그린다. 보드와 달리 경기장 가장자리에서도 인물을 중앙에 둘 수 있다.
class ArenaCamera extends Camera {
  clampToWorld() {}
}

// 좌석마다 독립적인 추적점을 둔다. 원시 경과 시간으로 보간해 충돌 정지 뒤에도 전환 속도를 유지한다.
export function actionCamera(roster, position, { go = 0.38, alive = s => !s.out } = {}) {
  const views = new Map();
  return (viewer, time, zoom) => {
    if (!viewer || time <= go) return null;
    let view = views.get(viewer);
    if (!view) {
      const camera = new ArenaCamera({ x: 320, y: 180 });
      view = { camera, lastDraw: go };
      views.set(viewer, view);
    }
    const focus = alive(viewer) ? viewer : roster.find(alive) ?? viewer;
    const point = position(focus);
    const dt = time - view.lastDraw;
    view.lastDraw = time;
    const changed = view.focus !== focus;
    if (changed) {
      view.focus = focus;
      view.aim = point;
    } else {
      // 대시나 충돌로 한 틱에 밀려난 거리만큼 화면이 튀지 않도록 한다.
      const k = 1 - Math.exp(-dt * 16);
      view.aim.x += (point.x - view.aim.x) * k;
      view.aim.y += (point.y - view.aim.y) * k;
    }
    if (changed || view.zoom !== zoom) {
      view.camera.go(view.aim, { zoom, dur: 0.55 });
      view.zoom = zoom;
    }
    view.camera.update(dt);
    return view;
  };
}

export function watching(g, viewer, view, x = 487, y = 14) {
  if (!view || viewer === view.focus) return;
  const p = view.focus.p;
  pill(g, x - 43, y - 10, 86, 20, { border: seatColor(p), lineWidth: 1.5 });
  label(g, `Watching P${seatOf(p) + 1}`, x, y + 1, 12, '#FFE7A0', null);
}

// arena는 개인 시점의 입자를 월드 안에서 그린다. drawOverlay가 다시 더하는 흔들림만 뺀다.
export function personalOverlay(g, fx) {
  const { x, y } = fx.offset;
  g.translate(-x, -y);
  fx.drawOverlay(g);
}

export function eliminate(s, time, fx, y = s.y) {
  s.out = true; s.fell = time; s.fallStart = fx.t; s.dash = 0;
  fx.burst(s.x, y, seatColor(s.p), 20);
  fx.shake(0.35); fx.hitStop(80); fx.sfx('hit', s.p.id);
}
export function fall(g, fx, s, y = s.y) {
  const u = (fx.t - s.fallStart) / 0.77;
  if (u >= 1) return;
  g.save(); g.translate(s.x + s.vx * 0.09 * u, y - 85 * u + 272 * u * u);
  g.rotate((s.x > 320 ? 1 : -1) * u * TAU); g.globalAlpha *= 1 - u * u;
  // 위로 튕길 때는 피격, 정점을 지난 뒤에는 낙하.
  fx.drawSprite(g, s.p, 0, 0, { hurt: u < 85 / (2 * 272), falling: true, size: Math.max(3, 43 * (1 - u)) });
  g.restore();
}
export function survival(team, metric) {
  const order = [...team].sort((a, b) => (b.fell ?? Infinity) - (a.fell ?? Infinity) || metric(b) - metric(a));
  return { ranking: order.map(s => s.p.id), winners: [order[0].p.id] };
}

// The old library backdrop has a skylight. Let the light through a bank of
// clouds; the centre medallion stays put while the perimeter breaks away.
export function clouds(g, t, warm = false) {
  const color = warm ? '#FFCDA8' : '#9DE6FF';
  polygon(g, [[0, 0], [640, 0], [640, 360], [0, 360]], warm ?
    gradient(g, 0, 36, 0, 270, '#FFEDD700', '#FFDDC766', '#BFA2D8') :
    gradient(g, 0, 0, 0, 320, '#59C8F5B0', '#B5EAFFE6', '#72B2F7'));
  halo(g, 404, 61, 230, '#FFF9C9', 0.9);
  for (let i = 0; i < 38; i++) {
    const x = (i * 89 + t * (3 + i % 4)) % 820 - 90;
    const y = 80 + (i * 71) % 317, r = 27 + (i * 19) % 54;
    oval(g, x, y, r * 1.3, r * 0.54, gradient(g, 0, y - r * 0.54, 0, y + r * 0.4, '#FFFDF4E0', color + '18'));
  }
}

function island(g, t, radius, warning, inner, oldRadius, since) {
  g.save(); g.translate(C.x, C.y); g.scale(1, DEPTH);
  const r = Math.max(3, radius);
  const alarm = warning ? (Math.sin(t * 16) > 0 ? '#FF8357' : '#FFC072') : '#4262A5';
  const point = (a, d) => [Math.cos(a) * d, Math.sin(a) * d];
  if (since < 0.82) for (let i = 0; i < 28; i++) {
    const a = TAU * i / 28, d = oldRadius + since * (40 + 21 * Math.sin(i));
    const [x, y] = point(a, d);
    g.save(); g.translate(x, y + since ** 2 * 440); g.rotate(a + since * 7);
    g.globalAlpha *= 1 - since;
    polygon(g, [[-15, -16], [14, -18], [20, 11], [-9, 20]], '#7B83BB');
    polygon(g, [[-15, -16], [14, -18], [20, 1], [-9, 10]], '#FFF0D4');
    g.restore();
  }
  oval(g, 0, 47, r * 0.92, r * 0.97, '#55568F', '#343363', 4);
  oval(g, 0, 26, r, r, gradient(g, -r, 0, r, 0, '#767DCF', '#E1DEE4', '#7478B8'), '#454674', 3);
  for (let i = 0; i < 20; i++) {
    const [x, y] = point(i * Math.PI / 20, r);
    line(g, '#585993', 2, x, y, x, y + 26);
  }
  oval(g, 0, 0, r, r, gradient(g, -r, -r, r, r, '#FFF4CC', '#FFFDF2', '#DEDBEC'), '#393E79', 6);
  if (r < 18) { g.restore(); return; }
  oval(g, 0, 0, r - 6, r - 6, null, alarm, 7);
  oval(g, 0, 0, r - 16, r - 16, null, '#D5AF7A', 2);
  for (let i = 0; i < 32; i++) {
    const a = TAU * i / 32;
    line(g, '#B99E8266', 1.5, ...point(a, r - 15), ...point(a, r * 0.6));
    line(g, '#FFF0CB', 3, ...point(a, r - 9), ...point(a, r - 3));
    if (warning) line(g, '#A35443', 2, ...point(a, r), ...point(a + 0.03, r - 16), ...point(a - 0.04, r - 22), ...point(a, inner));
  }
  if (warning) oval(g, 0, 0, (r + inner) / 2, (r + inner) / 2, null, '#FF632F66', r - inner);
  oval(g, 0, 0, r * 0.6, r * 0.6, '#FFFFFD66', '#D3B580', 3);
  star(g, 0, 0, r * 0.55, '#DEB97C', 12, 0.5);
  star(g, 0, 0, r * 0.48, '#FFF6D9', 12, 0.54);
  oval(g, 0, 0, r * 0.2, r * 0.2, '#F3C580', '#CA935A', 2);
  g.restore();
}

export default {
  id: 'context-overflow', title: 'Bumper Island', kind: '4way', durationSec: PLAY + 4,
  rules: 'Knock rivals into the clouds! Hold to charge a stronger dash. Rings fall every six seconds, then the rim shrinks. Last one standing wins.',
  controls: 'Move freely. A: Charge, release to dash',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => {
      const angle = TAU * i / ctx.players.length + Math.PI * 0.25;
      return { ...actor(p, C.x + Math.cos(angle) * 149, C.y + Math.sin(angle) * 149), charge: 0, strength: 0 };
    });
    let stage = 0, radius = RADII[0], endAt = Infinity;
    function cpu(s, t) {
      if (t >= s.think) {
        s.think = t + 0.13 + rng() * 0.18;
        const safe = dist(s, C) < radius * 0.74;
        const others = team.filter(q => !q.out && q !== s).sort((a, b) => dist(a, s) - dist(b, s));
        // 대칭으로 출발할 때 먼저 등록된 좌석만 집중 공격하지 않는다.
        let q = safe && others.length ? others[0] : C;
        if (safe && others[1] && Math.abs(dist(q, s) - dist(others[1], s)) < 1) q = others[Math.floor(rng() * 2)];
        const lead = safe ? 0.08 : 0;
        s.aim = unit(q.x - s.x + (q.vx || 0) * lead + rng() * 42 - 21, q.y - s.y + (q.vy || 0) * lead + rng() * 42 - 21);
        if (safe && others.length && !s.cool && !s.charge && dist(q, s) < 88 + rng() * 44) s.hold = t + rng() * 0.32;
      }
      return { ...s.aim, a: t <= s.hold, charging: t <= s.hold };
    }
    const follow = actionCamera(team, s => ({ x: s.x, y: project(s.y) - 22 }));
    let view;
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Bumper Island', hint: 'A to ram rivals off the island • Hold to charge', layout: [320, 167],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= endAt) { flow.finish(); return; }
        if (endAt < Infinity) return;
        stage = Math.min(FINAL, Math.floor((t + 1e-8) / 6));
        // 마지막 낙하 이후의 테두리는 판정과 그림이 같은 속도로 줄어든다.
        const shrink = Math.max(0, 1 - flow.timeLeft / SHRINK);
        radius = RADII[stage] - shrink * (RADII[FINAL] - 16);
        for (const [i, s] of team.entries()) if (!s.out) {
          const hm = humans[i];
          const d = hm ? { ...stick(hm), charging: hm.down.a } : cpu(s, t);
          if (!s.cool && !s.stun && (d.a || s.charge)) s.charge += h;
          d.a = !!s.charge && (!d.charging || s.charge >= 0.48);
          if (d.a) { s.strength = Math.min(1, s.charge / 0.48); s.charge = 0; }
          run(s, d, h, s.charge ? 65 : 129, 405 + 155 * s.strength, 0.18, 0.81, fx);
        }
        contacts(team, 46, (a, b, x, y, clash) => {
          b.charge = 0;
          knock(a, b, x, y, clash, 430 + 335 * a.strength, fx);
        });
        for (const s of team) if (!s.out && dist(s, C) > radius) eliminate(s, t, fx, project(s.y));
        if (team.filter(s => !s.out).length <= 1 && team.length > 1) endAt = t + 0.72;
      },
      result: () => survival(team, s => -dist(s, C)),
      hud(g, t, flow, viewer) {
        label(g, `${team.filter(s => !s.out).length} standing`, 571, 15, 12);
        watching(g, viewer, view);
      },
      draw(g, t, flow, viewer) {
        clouds(g, fx.t);
        view = follow(viewer, flow.st.rawPlayT + flow.st.slowT, 1.38);
        if (view) {
          // 충돌 정지 중에는 같은 반동을 다시 발동하지 않는다.
          const recoil = Math.hypot(view.focus.vx, view.focus.vy);
          if (recoil > (view.recoil ?? 0) && !view.camera.punch) {
            view.camera.punchZoom(view.focus.stun ? 0.09 : 0.045, 0.5);
          }
          view.recoil = recoil;
          view.camera.apply(g);
        }
        const shrinking = stage === FINAL;
        island(g, t, radius, shrinking || t % 6 > 4.9, shrinking ? radius - 6 : RADII[stage + 1],
          RADII[stage - 1], stage ? t - stage * 6 : 1);
        const live = [];
        for (const s of team) {
          const y = project(s.y);
          if (s.out) { fall(g, fx, s, y); continue; }
          if (s.cool <= 0 && !s.charge) {
            const a = Math.atan2(DEPTH * s.face.y, s.face.x);
            g.save(); g.translate(s.x, y); g.rotate(a);
            polygon(g, [[19, -5], [28, 0], [19, 5]], '#393570');
            polygon(g, [[20, -3], [26, 0], [20, 3]], seatColor(s.p));
            g.restore();
          }
          if (s.charge) {
            const l = 30 + 85 * s.charge, c = seatColor(s.p);
            oval(g, s.x, y, l / 2, l / 4, '#FFF5AE5A', c, 2);
            line(g, c, 6, s.x, y, s.x + s.face.x * l, y + s.face.y * l * DEPTH);
          }
          live.push({ ...s, y });
        }
        // Perspective compresses north-south contact. Separate only the
        // projected silhouettes, never the positions used for ring-outs.
        for (let i = 0; i < live.length; i++) for (const b of live.slice(i + 1)) {
          const a = live[i];
          if (Math.abs(a.y - b.y) >= 39 || Math.abs(a.x - b.x) >= 35) continue;
          const amount = (35 - Math.abs(a.x - b.x)) / 2 * (a.x < b.x ? -1 : 1);
          a.x += amount; b.x -= amount;
        }
        drawTeam(g, fx, live, t);
        if (viewer) personalOverlay(g, fx);
      },
    });
  },
};

import { makeJuice, seatOf } from './lib-a/common.mjs';
import { Camera } from '../ui/camera.mjs';
import { gradient, polygon, halo } from '../ui/draw.mjs';
import { actor, arena, contacts, dist, drawTeam, knock, label, line, oval, run, star, stick, unit } from './token-rush.mjs';
import { clouds, eliminate, fall, survival } from './context-overflow.mjs';

const PLAY = 25, COLS = 7, ROWS = 5, W = 76, H = 48;
const LATE_SPEED = 1.15;
const at = (c, r) => ({ x: 320 + W * (c - 3), y: 209 + H * (r - 2) });
const START = [[1, 1], [5, 3], [5, 1], [1, 3]];
const ORNAMENT = [[-33, -15], [-26, -20], [26, -20], [33, -15], [33, 15], [26, 20], [-26, 20], [-33, 15]];

function stone(g, tile, t) {
  const drop = Math.max(0, t - tile.breakAt), left = tile.breakAt - t;
  if (drop > 0.65) return;
  const warning = Number.isFinite(left), hot = left < 0.48;
  const glow = hot ? '#FF3E23' : '#FFAF22', shake = warning ? (hot ? 3.2 : 1.3) : 0;
  g.save();
  g.translate(tile.x + Math.sin(61 * t + tile.i) * shake, tile.y + 440 * drop * drop + shake * Math.sin(45 * t));
  if (drop) {
    g.globalAlpha *= Math.max(0, 1 - drop * 1.6);
    g.rotate(drop * (tile.i % 2 ? -1 : 1));
    g.scale(1 - drop, 1 - 0.83 * drop);
    for (let i = 0; i < 8; i++) {
      const x = Math.cos(i * 2.4) * (32 + drop * 70), y = Math.sin(i * 2.4) * (18 + drop * 43);
      polygon(g, [[x - 5, y], [x, y - 7], [x + 6, y + 4], [x + 2, y + 8]], i % 2 ? '#AA7180' : '#FFE8BB');
    }
  }
  // Cut corners and a fluted underside separate each floating block from
  // its neighbours. The paired gold inlays fracture with the stone.
  polygon(g, [[-37, -11], [37, -11], [37, 24], [28, 33], [-28, 33], [-37, 24]], '#604965');
  polygon(g, [[-36, 9], [36, 9], [35, 24], [27, 31], [-27, 31], [-35, 24]],
    gradient(g, -34, 0, 34, 0, '#A57E80', '#DEBFA1', '#836783'));
  line(g, '#634F72', 2, -30, 24, -24, 28, 25, 28, 30, 23);
  const top = [[-37, -15], [-29, -23], [29, -23], [37, -15], [37, 15], [28, 23], [-28, 23], [-37, 15]];
  polygon(g, top, warning ? '#951C39' : '#917779');
  g.translate(0, -2);
  polygon(g, top, warning ? gradient(g, 0, -23, 0, 23, '#FFF39C', glow, hot ? '#DC1D35' : '#FC6F20') :
    gradient(g, -30, -23, 13, 22, '#FFFCEC', tile.i % 2 ? '#F9E4BD' : '#FFECCF', '#DDB995'));
  line(g, warning ? '#FFF8B6' : '#BF955E', 1, ...ORNAMENT.flat(), ...ORNAMENT[0]);
  line(g, '#FFFCDA', 1.6, -34, -15, -27, -21, 26, -21);
  for (const sign of [-1, 1]) {
    const x = sign * 24;
    polygon(g, [[x, -5], [x + 4, 0], [x, 5], [x - 4, 0]], warning ? '#FFF8CC' : '#CBA471');
  }
  if (!warning) {
    oval(g, 0, 0, 15, 11, null, '#D3AD79');
    star(g, 0, 0, 11, '#DFBB80', 8, 0.44);
    star(g, 0, -1, 8, '#FFF3D6', 8, 0.44);
  } else {
    halo(g, 0, 0, 53, glow, 0.48, 32);
    g.scale(tile.i % 2 ? -1 : 1, 1);
    const crack = [-22, -22, -5, -12, -9, -6, 3, 1, -4, 6, 16, 14, 11, 23];
    for (const [color, width] of [['#FFF2A2', 6], ['#6D193B', 3.4]]) {
      line(g, color, width, ...crack);
      line(g, color, width * 0.75, 2, 1, 14, -7, 17, -4, 37, -13);
      if (hot) line(g, color, width * 0.84, -4, 5, -18, 10, -20, 6, -36, 14);
    }
  }
  g.restore();
}

export default {
  id: 'cache-eviction', title: 'Crumble Temple', kind: '4way', durationSec: PLAY + 4,
  rules: 'Amber stone cracks, turns red, then falls away! Stay on solid marble and shove rivals into the gaps. Last survivor wins.',
  controls: 'Move freely. A: Shove-Dash',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const tiles = Array.from({ length: COLS * ROWS }, (_, i) => {
      const c = i % COLS, r = Math.floor(i / COLS);
      return { ...at(c, r), c, r, i, breakAt: Infinity, rim: Math.min(c, r, 6 - c, 4 - r) };
    });
    const team = ctx.players.map((p, i) => {
      const spot = ctx.players.length === 2 ? at(i ? 5 : 1, 2) : at(...START[i]);
      return actor(p, spot.x, spot.y);
    });
    function below(s) {
      const c = Math.round((s.x - 320) / W) + 3, r = Math.round((s.y - 209) / H) + 2;
      return c >= 0 && c < COLS && r >= 0 && r < ROWS ? tiles[r * COLS + c] : null;
    }
    const safe = s => below(s)?.breakAt === Infinity;
    let next = 0.72, finishAt = Infinity;
    function wave(t) {
      // Erode the outer ring first, leaving occasional holes in the interior
      // and a route towards the centre for the final scramble.
      const speed = t < 15 ? 1 : LATE_SPEED;
      const free = tiles.filter(safe);
      const count = Math.min(free.length - 1, t > 19 ? 2 : 3);
      for (let i = 0; i < count; i++) {
        const rim = Math.min(...free.map(q => q.rim));
        const pool = free.filter(q => q.rim === rim || (i === 2 && q.rim === rim + 1 && q.rim < 2));
        const tile = pool[Math.floor(rng() * pool.length)];
        tile.breakAt = t + (Math.max(0.74, 1.28 - t * 0.022) + i * 0.095) / speed;
        free.splice(free.indexOf(tile), 1);
      }
      next = t + (t < 15 ? 2.22 : 1.53 / speed);
    }
    function ai(s, t) {
      if (s.think <= t || !s.goal || s.goal.breakAt < t + 0.5) {
        s.think = t + 0.16 + rng() * 0.22;
        const here = below(s);
        if (!here) return { x: 0, y: 0 };
        const choices = tiles.filter(tile => safe(tile) && Math.abs(tile.c - here.c) + Math.abs(tile.r - here.r) <= 1);
        const danger = !safe(s);
        let best = -Infinity;
        for (const p of choices) {
          const value = rng() * 58 + p.rim * 13 - (p === here ? 18 : 0) - (team.some(q => q !== s && !q.out && dist(p, q) < 42) ? 28 : 0);
          if (value > best) { best = value; s.goal = p; }
        }
        if (!choices.length) s.goal = tiles.filter(safe).sort((a, b) => dist(a, s) - dist(b, s))[0] || here;
        const enemy = team.find(q => q !== s && !q.out && dist(q, s) < 86);
        if (!s.cool && enemy && !danger && rng() < 0.22) {
          const d = unit(enemy.x - s.x, enemy.y - s.y);
          if (safe({ x: s.x + 57 * d.x, y: s.y + 57 * d.y })) return { ...d, a: true };
        }
      }
      return dist(s, s.goal) > 4 ? unit(s.goal.x - s.x, s.goal.y - s.y) : { x: 0, y: 0 };
    }

    // GO!가 사라진 뒤 확대한다. 같은 틱에 여러 시점을 그려도 서로 영향을 주지 않는다.
    const views = new Map();
    function follow(viewer, t) {
      if (!viewer || t <= 0.38) return null;
      if (!views.has(viewer)) {
        const camera = new Camera({ worldW: 640, worldH: 360, x: 320, y: 180 });
        views.set(viewer, { camera, focus: null, lastDraw: 0.38 });
      }
      const view = views.get(viewer);
      const target = viewer.out ? team.find(s => !s.out) ?? viewer : viewer;
      if (view.focus !== target) {
        view.camera.go(() => ({ x: target.x, y: target.y - 24 }), { zoom: 1.45, dur: 0.55 });
        view.focus = target;
      }
      view.camera.update(t - view.lastDraw);
      view.lastDraw = t;
      return view.camera;
    }

    // The countdown previews the actual first wave, not a dummy warning.
    wave(0.72);
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Crumble Temple', hint: 'Stay off RED cracks • A to shove rivals into the sky', layout: [320, 190],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= finishAt) { flow.finish(); return; }
        if (finishAt < Infinity) return;
        if (t >= next) wave(t);
        for (const p of tiles) if (p.breakAt <= t && p.breakAt > t - h) {
          fx.burst(p.x, p.y - 5, '#FFDCB3', 10); fx.shake(0.095);
        }
        for (const [i, s] of team.entries()) if (!s.out) {
          const key = humans[i] ? stick(humans[i]) : ai(s, t);
          run(s, key, h, 140, 300, 0.2, 1.04, fx);
        }
        contacts(team, 36, (a, b, x, y, clash) => knock(a, b, x, y, clash, 380, fx));
        for (const s of team) if (!s.out && !(below(s)?.breakAt > t)) eliminate(s, t, fx);
        if (team.filter(s => !s.out).length <= 1 && team.length > 1) finishAt = t + 0.72;
      },
      result: () => survival(team, s => -dist(s, at(3, 2))),
      hud(g, t, flow, viewer) {
        const ko = team.find(s => s.out && t - s.fell < 0.75);
        label(g, ko ? 'KO!' : `${team.filter(s => !s.out).length} standing`, 565, 14, 12, ko ? '#FF9E98' : '#fff');
        const focus = views.get(viewer)?.focus;
        if (viewer?.out && focus && !focus.out) label(g, `Watching P${seatOf(focus.p) + 1}`, 165, 14, 11, '#FFE7A0');
      },
      draw(g, t, flow, viewer) {
        clouds(g, fx.t, true);
        // 충돌 정지 후 밀린 시뮬레이션 틱을 따라잡을 때도 시점은 일정한 속도로 전환한다.
        const camera = follow(viewer, flow.st.rawPlayT);
        if (camera) camera.apply(g);
        for (const p of tiles) if (p.breakAt <= t) stone(g, p, t);
        for (const p of tiles) if (p.breakAt > t) stone(g, p, t);
        for (const s of team) if (s.out) fall(g, fx, s);
        drawTeam(g, fx, team, t);
        if (viewer) {
          // 개인 화면은 입자도 월드와 함께 확대한다. 두 번째 흔들림은 상쇄한다.
          const { x, y } = fx.offset;
          g.translate(-x, -y);
          fx.drawOverlay(g);
        }
      },
    });
  },
};

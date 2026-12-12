// A shared side-on camera follows the pack. Perspective affects the drawing
// only: lane membership and clearance use unscaled course coordinates.
import { makeJuice, rankBy } from './lib-a/common.mjs';
import { gradient, polygon, halo } from '../ui/draw.mjs';
import { actor, arena, clamp, drawTeam, line, oval, star, label } from './token-rush.mjs';

const PLAY = 25, FINISH = 3460, AIR = 0.66;
const laneY = lane => 138 + 52 * lane + 2.1 * lane * lane;
const rolling = (o, t) => o.x - (o.kind === 'rock' ? 39 * t : 0);
const height = u => 59 * 4 * u * (1 - u);

function road(g, camera, project) {
  const y = lane => laneY(lane) - 23;
  for (let l = 0; l < 4; l++) {
    const a = y(l), b = y(l + 1);
    polygon(g, [[0, a], [640, a], [640, b], [0, b]],
      gradient(g, 0, a, 0, b, '#D7AE86', '#FFEFCD', l % 2 ? '#FAE6C2' : '#F9DDA8', '#EBCCAA'));
    line(g, '#A27968', 2, 0, a, 640, a);
    line(g, '#FFFAE6', 3, 0, a + 2, 640, a + 2);
    for (let d = Math.floor((camera - 520) / 105) * 105; d < camera + 750; d += 105) {
      const x = project(d, l - 0.5), end = project(d, l + 0.5);
      line(g, '#C09E7E66', 1, x, a + 4, end, b - 1);
      line(g, '#FFF8D988', 1, x + 2, a + 4, end + 2, b - 1);
      line(g, '#FFF8DB', 2.5, x + 8, b - 6, x + 41, b - 6);
      if (l === 0) {
        line(g, '#545385', 5, x - 5, a - 3, x + 84, a - 3);
        line(g, '#F8E7BF', 2, x - 5, a - 5, x + 84, a - 5);
      }
    }
  }
}
function obstacle(g, o, x, y, t) {
  g.save(); g.translate(x, y);
  const size = 0.9 + o.lane * 0.065;
  g.scale(size, size);
  if (o.kind === 'pad') {
    polygon(g, [[-33, 12], [-26, -12], [36, -12], [29, 12]], '#A6631E');
    polygon(g, [[-32, 9], [-25, -14], [35, -14], [28, 9]], gradient(g, 0, -14, 0, 9, '#FFF798', '#FFB10B', '#F4800E'));
    for (let i = -1; i <= 1; i++) {
      const dx = i * 17 + Math.sin(t * 10) * 2;
      line(g, '#B56312', 6, dx - 5, -10, dx + 5, -2, dx - 5, 6);
      line(g, '#FFFCE1', 4, dx - 6, -11, dx + 4, -3, dx - 6, 5);
    }
  } else if (o.kind === 'rock') {
    oval(g, 2, 0, 25, 6, '#34254466');
    g.translate(0, -22 + Math.sin(t * 17 + o.x) * 1.5);
    oval(g, 0, 0, 22, 22, gradient(g, -14, -19, 9, 19, '#D7CDAD', '#897F7B', '#40374A'), '#372D39', 2);
    g.rotate(-t * 4 - o.x);
    polygon(g, [[-18, -10], [-7, -19], [4, -17], [7, -8], [-4, -3]], '#FFF0C349');
    polygon(g, [[-19, 5], [-11, 12], [2, 15], [7, 21], [-7, 20]], '#3F394770');
    line(g, '#504554', 2, -20, 2, -7, -1, -4, -9, 4, -6, 12, -17);
    line(g, '#F6DDB88A', 1, -18, 4, -6, 1, -3, -7);
    oval(g, 9, 7, 4, 3, '#30293D77');
    oval(g, -8, 10, 2, 2, '#30293D66');
  } else {
    oval(g, 0, 1, 20, 10, '#291F5866');
    for (const x of [-13, 13]) {
      const y = x * 0.8;
      oval(g, x, y, 8, 4, '#453570');
      line(g, '#262046', 8, x, y, x, y - 29);
      line(g, '#9D93D4', 3, x - 1, y - 3, x - 1, y - 29);
      oval(g, x, y - 29, 5, 5, '#9AFAFF', '#484091', 2);
    }
    halo(g, 0, -29, 33, '#6D41FF', 0.95);
    const pulse = Math.sin(46 * t) * 3;
    for (const [color, w] of [['#511FBE', 10], ['#20CFFF', 6], ['#F5FFFF', 2.7]])
      line(g, color, w, -13, -39, -3 + pulse, -40, -9, -25, 9, -31 + pulse, 1, -16, 13, -19);
    star(g, -13, -39, 9 + pulse, '#F5FFFE');
  }
  g.restore();
}
function gate(g, project) {
  const a = project(FINISH, -0.5), b = project(FINISH, 3.5);
  if (a > 690 || b < -60) return;
  for (let i = 0; i < 26; i++) {
    const x = a + (b - a) * i / 26, y = 113 + 9 * i;
    for (let j = 0; j < 2; j++) {
      const u = x + 9 * j - 9, v = u + (b - a) / 26;
      polygon(g, [[u, y], [u + 9, y], [v + 9, y + 9], [v, y + 9]], (i + j) % 2 ? '#242141' : '#FFF8DE');
    }
  }
  for (const x of [a - 49, a + 49]) {
    line(g, '#635580', 16, x, 114, x, 67); line(g, '#FFF3D5', 10, x, 113, x, 65);
    oval(g, x, 67, 10, 6, '#F7C15B', '#9B5930');
  }
  polygon(g, [[a - 63, 68], [a, 43], [a + 63, 68], [a + 54, 73], [a - 54, 73]], '#875439');
  polygon(g, [[a - 58, 66], [a, 45], [a + 58, 66]], '#FFF2C0');
  for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) {
    const x = a - 42 + i * 7, y = 71 + j * 7;
    polygon(g, [[x, y], [x + 7, y], [x + 7, y + 7], [x, y + 7]], (i + j) % 2 ? '#29233E' : '#FFFDF0');
  }
}

function raceView(team) {
  const leader = Math.max(...team.map(s => s.x));
  const tail = Math.min(...team.map(s => s.x));
  const camera = Math.max(0, leader - 40), scale = Math.min(1, 205 / Math.max(1, leader - tail));
  const project = (x, lane) => 247 + (x - camera) * scale * (0.94 + lane * 0.04);
  const sprites = team.map(s => ({ ...s, x: project(s.x, s.track), y: laneY(s.track), size: 39 + s.lane * 2 }));
  // Fan a dead heat symmetrically, keeping ground shadows under the feet.
  for (const s of sprites) {
    const pack = sprites.filter(q => Math.abs(s.track - q.track) < 0.8 && Math.abs(q.x - s.x) < 47);
    if (pack.length < 2) continue;
    const center = pack.reduce((n, q) => n + q.x, 0) / pack.length;
    pack.sort((a, b) => a.x - b.x);
    pack.forEach((q, i) => { q.x = clamp(center, 101, 540) + (i - (pack.length - 1) / 2) * 54; });
  }
  return { camera, project, sprites };
}

export default {
  id: 'rate-limit-dash', title: 'Temple Hurdles', kind: '4way', durationSec: PLAY + 4,
  rules: 'Race to the checkered arch! Jump boulders and lightning or dodge into another lane. Land on gold arrows for a burst of speed.',
  controls: 'Auto-run. Up/down: change lanes. A: Jump',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => ({ ...actor(p, 0, laneY(i)), lane: i, track: i, move: true,
      boost: 0, flight: 0, lift: 0, shift: 0, buffer: 0, passed: new Set(), finish: null }));
    const course = [];
    for (let row = 0; row < 18; row++) {
      const gap = Math.floor(rng() * 4);
      for (let i = 0; i < 3; i++) {
        const lane = (gap + 1 + i) % 4, x = 246 + 176 * row;
        const kind = i === 0 ? 'pad' : (row + i) % 2 ? 'bolt' : 'rock';
        course.push({ lane, kind, x: kind === 'rock' ? x * 1.23 : x });
      }
    }
    function cpu(s, t) {
      if (s.think > t) return {};
      s.think = t + 0.09 + rng() * 0.13;
      const near = course.filter(o => !s.passed.has(o) && rolling(o, t) > s.x && rolling(o, t) < s.x + 114);
      const danger = near.find(o => o.lane === s.lane && o.kind !== 'pad');
      const pad = near.find(o => Math.abs(o.lane - s.lane) === 1 && o.kind === 'pad');
      if (pad && (danger || rng() < 0.41)) return { up: pad.lane < s.lane, down: pad.lane > s.lane };
      if (danger && rolling(danger, t) - s.x < (s.boost ? 95 : 72) && rng() > 0.16) return { a: true };
      return {};
    }
    return arena(ctx, fx, PLAY, {
      title: 'Temple Hurdles', hint: 'A to jump • Change lanes for gold speed pads', layout: [373, 184],
      step(h, humans, flow) {
        const t = flow.st.playT, lead = Math.max(...team.map(s => s.x));
        for (const [i, s] of team.entries()) {
          if (s.finish) continue;
          const key = humans[i]?.pressed ?? cpu(s, t);
          s.stun = Math.max(0, s.stun - h); s.boost = Math.max(0, s.boost - h); s.shift = Math.max(0, s.shift - h);
          s.buffer = key.a ? 0.12 : Math.max(0, s.buffer - h);
          if (!s.stun && !s.shift && (key.down || key.up)) {
            s.lane = clamp(s.lane + Number(!!key.down) - Number(!!key.up), 0, 3); s.shift = 0.17;
          }
          s.track += clamp(s.lane - s.track, -h * 6.8, h * 6.8);
          if (!s.flight && !s.stun && s.buffer) {
            s.flight = AIR; s.buffer = 0; fx.squash(s.p.id, 'jump'); fx.sfx('jump', s.p.id);
          }
          if (s.flight) {
            s.flight = Math.max(0, s.flight - h); s.lift = height(s.flight / AIR);
            if (!s.flight) { fx.squash(s.p.id, 'land'); fx.burst(raceView(team).sprites[i].x, laneY(s.lane), '#FFEDBE', 4); }
          }
          const speed = s.stun ? 44 : 163 + (s.boost ? 72 : 0) + Math.min(27, (lead - s.x) * 0.12);
          s.x += speed * h;
          for (const o of course) {
            if (s.passed.has(o) || Math.abs(o.lane - s.track) > 0.52) continue;
            const dx = rolling(o, t) - s.x;
            if (Math.abs(dx) > (o.kind === 'pad' ? 25 : 16)) continue;
            if (o.kind === 'pad') {
              if (s.lift > 5) continue;
              s.boost = 0.85; fx.sfx('coin_gain', s.p.id);
            } else if (s.lift < (o.kind === 'rock' ? 34 : 29) && !s.stun) {
              s.stun = 0.36; s.boost = 0; fx.shake(0.21); fx.hitStop(42); fx.sfx('hit', s.p.id);
              fx.squash(s.p.id, 'land');
            } else if (dx > -9) continue;
            s.passed.add(o);
          }
          if (s.x >= FINISH) { s.finish = t - (s.x - FINISH) / speed; s.x = FINISH; s.lift = 0; s.move = false; }
        }
        if (team.every(s => s.finish)) flow.finish();
      },
      result: () => rankBy(ctx.players, i => team[i].finish ? FINISH + PLAY - team[i].finish : team[i].x),
      hud(g) { label(g, `${Math.floor(Math.max(...team.map(s => s.x)) * 100 / FINISH)}%`, 592, 14, 13); },
      draw(g, t) {
        const { camera, project, sprites } = raceView(team);
        road(g, camera, project); gate(g, project);
        const props = [];
        for (const o of course) {
          const x = project(rolling(o, t), o.lane), y = laneY(o.lane);
          if (x < -48 || x > 688) continue;
          // A runner may be pushed back visually in a dead heat; skip an
          // obstacle that has already struck instead of masking the hit.
          const covered = sprites.some(s => s.passed.has(o) && Math.abs(s.track - o.lane) < 0.54 && Math.abs(x - s.x) < 30);
          if (covered && o.kind !== 'pad') continue;
          obstacle(g, o, x, y, t);
          if (o.kind !== 'pad') props.push({ x, y: y - 20, w: 20, h: 23 });
        }
        drawTeam(g, fx, sprites, t, props);
      },
    });
  },
};
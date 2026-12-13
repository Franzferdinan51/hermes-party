// Laser Spin Arena. Simulate on a circular floor, then foreshorten only the ground plane.
import { makeJuice, makeJuiceFlow, drawJuiceFlow, JUICE, clamp, seatOf } from './lib-b/common.mjs';
import { actionCamera, watching } from './context-overflow.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { drawBg, shadow, tagSlots } from './lib-fx/olympus.mjs';
import { label, drawBackdrop } from './lib-new-duel/common.mjs';
import { C, gradient, halo, keyCap, ordinal, pill, polygon, text } from '../ui/draw.mjs';

const TAU = Math.PI * 2, CX = 320, CY = 214, DEPTH = 0.46;
const LIMIT = 23, SECOND = 9, TURNS = [5.7, 13.2, 18.8];
const AIR = 0.62, JUMP = 37, SIZE = 52, INNER = 86, OUTER = 225;
const LAND_LOCK = 0.28, INNER_GATE = 145, OUTER_GATE = 184;
const center = { align: 'center', base: 'middle', weight: 900 };
const project = (a, r) => [CX + Math.cos(a) * r, CY + Math.sin(a) * r * DEPTH];
const height = s => JUMP * 4 * s.air * (AIR - s.air) / (AIR * AIR);
const ahead = (a, b, dir, span) => ((a - b) * dir % span + span) % span;

export default {
  id: 'benchmark-shootout', kind: 'battle', title: 'Laser Spin Arena', durationSec: 29,
  rules: 'Jump pink! Run inside or outside the tall blue beam. It swaps lanes on reversals. Last one standing wins!',
  controls: 'Move to run and bump. A: jump.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, LIMIT);
    const starts = { 2: [[-148, 75], [148, -75]], 3: [[-124, 112], [-124, -112], [164, 0]],
      4: [[-126, 112], [-126, -112], [126, -112], [126, 112]] };
    const players = ctx.players.map((p, i) => {
      const [x, y] = (starts[ctx.players.length] || starts[2])[i];
      return { p, x, y, vx: 0, vy: 0, flip: x < 0, air: 0, land: -1, queue: -1, bumpUntil: 0,
        outAt: null, contact: false, danger: null, clears: 0, bumps: 0, stride: 0, running: false,
        nextTurn: 0, steer: 0, radius: 0, lead: 0.2 + ctx.rng() * 0.12, tie: ctx.rng() };
    });
    // 네 빈 축 가운데 하나로 예고를 시작해 첫 회피 순서가 좌석에 고정되지 않는다.
    let angle = Math.floor(ctx.rng() * 4) * Math.PI / 2, direction = 1, beams = 1, speed = 1.42, warning = '', t = 0;

    // 반대편의 높은 빔은 한쪽 레인만 막는다. 회전 반전 예고 중에는 다음 레인을 미리 보여 준다.
    const insideSafe = () => direction < 0;
    function spin(h) {
      const old = warning;
      warning = '';
      for (const turn of TURNS) {
        if (t < turn && t >= turn - 1.1) warning = 'reverse';
        if (t >= turn && t - h < turn - 1e-8) direction *= -1;
      }
      if (t < SECOND && t >= SECOND - 1.2) warning = 'double';
      if (t >= SECOND) beams = 2;
      if (old !== warning) fx.sfx(warning ? 'tick' : 'hit');
      speed = (1.42 + t * 0.064) * flow.tempo;
      if (t > 0.8) angle += direction * speed * h;
    }

    function run(s, h) {
      let dx, dy, jump;
      if (s.p.cpu) {
        // Vary orbit and lane; only roll a new jump plan after a pass, not every frame.
        if (t >= s.nextTurn) {
          s.nextTurn = t + 0.65 + ctx.rng() * 1.4;
          s.steer = (ctx.rng() - 0.5) * 140;
          s.radius = 126 + ctx.rng() * 87;
        }
        const r = Math.hypot(s.x, s.y), bearing = Math.atan2(s.y, s.x);
        const closing = Math.max(0.5, speed - direction * s.steer / r);
        const eta = ahead(bearing, angle, direction, TAU) / closing;
        const tall = ahead(bearing, angle + Math.PI, direction, TAU) / closing;
        const switching = warning === 'reverse';
        const dodge = warning === 'double' || (beams === 2 && (switching || tall < 0.95));
        const target = dodge ? (insideSafe() !== switching ? 112 : 208) : s.radius;
        const radial = clamp((target - r) * (dodge ? 4.8 : 1.45), -180, 180);
        dx = (s.x * radial - s.y * s.steer) / r;
        dy = (s.y * radial + s.x * s.steer) / r;
        jump = t > 0.8 && eta < s.lead && !s.contact && !s.air;
      } else {
        const input = flow.human(s.p);
        dx = Number(input.right) - Number(input.left); dy = Number(input.down) - Number(input.up);
        const scale = 198 / (Math.hypot(dx, dy) || 1);
        dx *= scale; dy *= scale; jump = input.pA;
      }
      if (s.air) {
        s.air = Math.max(0, s.air - h);
        if (!s.air) { s.land = t; fx.squash(s.p.id, 'land'); fx.burst(CX + s.x, CY + s.y * DEPTH, C.white, 4); }
      }
      if (jump) s.queue = t + 0.095;
      if (s.queue >= t && !s.air && t - s.land >= LAND_LOCK) {
        s.queue = -1; s.air = AIR;
        fx.squash(s.p.id, 'jump'); fx.sfx('jump', s.p.id);
      }
      const grip = s.bumpUntil > t ? 1.8 : s.air ? 7 : 16;
      s.vx += (dx - s.vx) * grip * h; s.vy += (dy - s.vy) * grip * h;
      s.x += s.vx * h; s.y += s.vy * h;
      const v = Math.hypot(s.vx, s.vy);
      if (Math.abs(s.vx) > 6) s.flip = s.vx > 0;
      s.running = v > 11; s.stride += v * h;
    }

    function collide(a, b) {
      if (Math.abs(height(a) - height(b)) > 24) return;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= 43) return;
      const nx = d ? dx / d : 1, ny = d ? dy / d : 0;
      const impact = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      const kick = impact > 45 && t >= Math.max(a.bumpUntil, b.bumpUntil);
      for (const s of [a, b]) {
        const sign = s === a ? -1 : 1;
        s.x += sign * nx * (43 - d) / 2; s.y += sign * ny * (43 - d) / 2;
        if (!kick) continue;
        s.vx += sign * nx * (100 + impact * 0.65); s.vy += sign * ny * (100 + impact * 0.65);
        s.bumpUntil = t + 0.19; s.bumps++;
      }
      if (kick) {
        fx.sfx('hit'); fx.shake(JUICE.SHAKE.hit); fx.hitStop(40);
        fx.burst(CX + (a.x + b.x) / 2, CY + (a.y + b.y) * DEPTH / 2 - 12, C.white, 10);
      }
    }

    function checkBeam(s) {
      const r = Math.hypot(s.x, s.y) || 1, k = clamp(r, INNER, OUTER) / r;
      s.x *= k; s.y *= k;
      const dot = s.x * Math.cos(angle) + s.y * Math.sin(angle);
      const gap = Math.abs(s.x * Math.sin(angle) - s.y * Math.cos(angle));
      const tall = beams === 2 && dot < 0 && (insideSafe() ? r >= INNER_GATE : r <= OUTER_GATE);
      const touching = t > 0.8 && (tall || dot > 0) && gap <= (tall ? 16 : 13);
      if (!touching) s.contact = false;
      if (touching && !s.contact) { s.contact = true; s.danger = t; s.blocked = tall; }
      if (s.danger == null) return;
      // 단순히 공중에 있다는 이유로 착지 직전과 이륙 직후까지 무적이 되지는 않는다.
      if (!s.blocked && height(s) >= 10) {
        s.danger = null; s.clears++;
        if (s.p.cpu) s.lead = ctx.rng() < 0.08 + t * 0.012 ? -1 : 0.16 + ctx.rng() * 0.19;
        fx.burst(CX + s.x, CY + s.y * DEPTH - 4, ['#79FAFF', C.white], 6);
      } else if (s.blocked || t - s.danger >= 0.055) {
        s.outAt = t; s.danger = null;
        s.koStart = fx.t; fx.shake(JUICE.SHAKE.ko); fx.hitStop(JUICE.HITSTOP_MS.ko);
        fx.burst(CX + s.x, CY + s.y * DEPTH - 15, [seatColor(s.p), '#FF44AA', C.white], 20);
        fx.sfx('hit');
      }
    }

    function step(h) {
      t = flow.sinceGo;
      spin(h);
      const live = players.filter(s => s.outAt == null);
      for (const s of live) run(s, h);
      for (let i = 0; i < live.length; i++) for (let j = 0; j < i; j++) collide(live[i], live[j]);
      for (const s of live) checkBeam(s);
      if (live.filter(s => s.outAt == null).length > 1 && !flow.timeUp()) return;
      // Survival is primary. Break simultaneous eliminations/deadline ties by clears, then seeded order.
      const ranked = players.slice().sort((a, b) => (b.outAt ?? Infinity) - (a.outAt ?? Infinity) || b.clears - a.clears || b.tie - a.tie);
      const ranking = ranked.map(s => s.p.id);
      fx.crown(ranking[0]);
      flow.finish({ ranking, winners: [ranking[0]] }, ranked.map((s, i) => `${ordinal(i + 1)} ${label(s.p)}`).join('    '));
    }

    // 점프 높이가 아닌 투영된 발밑을 추적해 레이저와 착지 지점을 안정적으로 보여 준다.
    const follow = actionCamera(players, s => ({ x: CX + s.x, y: CY + s.y * DEPTH - SIZE / 2 }),
      { go: 0.6, alive: s => s.outAt == null });

    function drawPlayers(g) {
      const bodies = players.filter(s => s.outAt == null || fx.t - s.koStart < 0.55).map(s => ({
        s, x: CX + s.x, base: CY + DEPTH * s.y, y: CY + DEPTH * s.y - height(s), h: SIZE,
      })).sort((a, b) => a.base - b.base);
      const slot = tagSlots(bodies);
      for (const { s, x, y, base } of bodies) {
        if (s.outAt != null) {
          // Spin out away from the pillar; another player's particles cannot change this trajectory.
          const u = (fx.t - s.koStart) / 0.55;
          g.save(); g.translate(x + Math.sign(s.x) * 36 * u, y - 22 - Math.sin(u * Math.PI) * 34);
          g.rotate(Math.sign(s.x) * TAU * u); g.scale(1 - u, 1 - u);
          fx.drawSprite(g, s.p, 0, SIZE / 2, { hurt: u < 0.5, falling: true, size: SIZE });
          g.restore(); continue;
        }
        shadow(g, x, base + 1, 34 - height(s) * 0.27);
        fx.drawSprite(g, s.p, x, y, { size: SIZE, flip: s.p.id === 'jquesnelle' ? !s.flip : s.flip,
          hurt: s.bumpUntil > t, air: s.air, moving: s.running, north: s.vy < 0, step: s.stride / 12 });
        const [tx, ty] = slot(x, y - SIZE - 4, 24);
        pill(g, tx - 12, ty - 12, 24, 13, { border: seatColor(s.p), top: C.navy });
        text(g, label(s.p), tx, ty - 5, { ...center, size: 10, color: seatColor(s.p), shadow: null });
        if (s.bumpUntil > t) halo(g, x, base, 22, C.white, 0.5, 7);
      }
    }

    return {
      update(dt) { flow.update(dt, step); return flow.done ? flow.result : null; },
      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.21)) drawBackdrop(g, 640, 360);
        if (flow.carding) { fx.drawFinishCard(g, flow.result, ctx.players, flow.banner); return; }
        const seat = ctx.viewerSeat;
        const viewer = seat == null ? null : players.find(s => seatOf(s.p) === seat);
        const view = follow(viewer, flow.rawPlayT + flow.endT, 1.38);
        if (view) { g.save(); view.camera.apply(g); }
        fx.beginWorld(g);
        marble(g, fx.t);
        if (beams === 2) highBeam(g, angle + Math.PI, insideSafe(), t, false);
        if (warning === 'double' || (beams === 2 && warning === 'reverse')) {
          highBeam(g, angle + Math.PI, warning === 'double' ? insideSafe() : !insideSafe(), t, true);
        }
        beam(g, angle, warning === 'reverse' ? -direction : direction, fx.t);
        pillar(g, fx.t, warning);
        drawPlayers(g);
        fx.endWorld(g);
        fx.drawOverlay(g);
        if (view) g.restore();
        if (flow.playing) {
          watching(g, viewer, view, 320, 19);
          fx.drawTimer(g, 564, 334, flow.clockLeft);
          pill(g, 10, 6, 90, 25, { border: '#89E7FF' });
          keyCap(g, viewer ? 'C' : 'A', 16, 10, '#8FEAFF');
          text(g, 'JUMP', 64, 19, { ...center, color: C.white, size: 13 });
          if (beams === 2 || warning === 'double') {
            const inner = insideSafe() !== (warning === 'reverse');
            pill(g, 108, 6, 124, 25, { border: '#75F7FF' });
            text(g, inner ? 'BLUE: RUN IN' : 'BLUE: RUN OUT', 170, 19, { ...center, color: '#97F8FF', size: 12 });
          }
          const word = warning === 'double' ? 'DOUBLE!' : warning ? 'REVERSE!' : `${players.filter(s => s.outAt == null).length} LEFT`;
          pill(g, 520, 6, 110, 25, { border: warning ? C.gold : C.lilac, top: warning ? '#BA3057' : C.indigo, pulse: !!warning, t });
          text(g, word, 575, 19, { ...center, color: warning ? '#FFF794' : C.white, size: 13 });
        }
        drawJuiceFlow(g, 640, 360, flow, fx, ctx.players, 'LASER SPIN ARENA', 'Jump pink!  Run around blue.  Bump rivals!', null,
          { titleY: 22, numY: 79, numSize: 39, y: 322, w: 364 });
      },
      get state() {
        return { phase: flow.phase, t, angle, direction, speed, beams, warning, safeLane: beams === 2 ? (insideSafe() ? 'inner' : 'outer') : null,
          players: players.map(s => ({ id: s.p.id, x: s.x, y: s.y, height: height(s), outAt: s.outAt, clears: s.clears, bumps: s.bumps })) };
      },
      dispose() {},
    };
  },
};

function oval(g, x, y, rx, ry, color) {
  g.save(); g.translate(x, y); g.scale(1, ry / rx);
  g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fillStyle = color; g.fill(); g.restore();
}
function line(g, points, color, width) {
  g.beginPath(); g.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
  g.strokeStyle = color; g.lineWidth = width; g.stroke();
}

function marble(g, t) {
  // Receding arcade, fluted buttresses and a double gold inlay around the stone drum.
  oval(g, CX, CY, 290, 290 * DEPTH, '#484369');
  oval(g, CX, CY - 3, 287, 287 * DEPTH, '#C5BDD0');
  oval(g, CX, CY - 1, 282, 282 * DEPTH, '#E4D1A6');
  for (let i = 0; i <= 16; i++) {
    const a = Math.PI + i * Math.PI / 16, [x, y] = project(a, 279);
    const h = 32 + 10 * Math.abs(Math.cos(a));
    if (i < 16) {
      const [x2, y2] = project(a + Math.PI / 16, 279);
      const points = [[x, y], [x, y - h + 12], [(3 * x + x2) / 4, y - h + 1], [(x + x2) / 2, (y + y2) / 2 - h - 3], [(3 * x2 + x) / 4, y2 - h + 1], [x2, y2 - h + 12], [x2, y2]];
      line(g, points, '#4D4773', 12); line(g, points, '#DFDCE4', 8); line(g, points, '#FFF7DB', 3);
    }
    polygon(g, [[x - 7, y], [x - 5, y - h], [x + 5, y - h], [x + 7, y]], gradient(g, x - 7, y, x + 7, y, '#676799', '#FFFBDE', '#9893B9'));
    oval(g, x, y + 1, 11, 4, '#615679'); oval(g, x, y - 1, 10, 3, '#E9DCBC');
    oval(g, x, y - h, 9, 3, '#C58637'); oval(g, x, y - h - 2, 9, 3, '#FFF2AA');
    if (i % 4 === 0) {
      halo(g, x, y - h - 9, 25, '#FFAC34', 0.87);
      polygon(g, [[x - 5, y - h - 3], [x - 4, y - h - 14], [x, y - h - 10], [x + 2 * Math.sin(9 * t + i), y - h - 22], [x + 6, y - h - 9], [x + 3, y - h - 3]], '#FFAB32');
      oval(g, x, y - h - 7, 3, 6, '#FFFFAF');
    }
  }
  for (const [r, dy, c] of [[274, 14, '#36315D'], [273, 10, '#7977A0'], [273, 5, '#FFCF71'], [274, 2, '#FFF4DA'], [269, 0, '#817CA1'], [266, 0, '#393869'], [248, 0, '#CE883D'], [245, 0, '#FFF3AA']]) {
    oval(g, CX, CY + dy, r, r * DEPTH, c);
  }
  oval(g, CX, CY, 241, 241 * DEPTH, gradient(g, CX, CY - 115, CX, CY + 115, '#B9B2CA', '#FFF6DF', '#CEC9D7'));
  for (let i = 0; i < 32; i++) {
    const a = TAU * i / 32;
    const gem = [project(a - 0.038, 257), project(a, 264), project(a + 0.038, 257), project(a, 250)];
    polygon(g, gem, i % 4 ? '#ABA6DF' : '#FFD576');
    if (i % 2) continue;
    line(g, [project(a, 76), project(a, 241)], '#6A629033', 1.3);
    polygon(g, [project(a - 0.15, 64), project(a, i % 4 ? 118 : 165), project(a + 0.15, 64)], '#978CB533');
    polygon(g, [project(a, 64), project(a, i % 4 ? 118 : 165), project(a + 0.15, 64)], '#FFFFFF5E');
  }
  for (const r of [72, 79, 219, 224]) {
    g.save(); g.translate(CX, CY); g.scale(1, DEPTH); g.beginPath(); g.arc(0, 0, r, 0, TAU);
    g.strokeStyle = '#B48C5677'; g.lineWidth = 2; g.stroke(); g.restore();
  }
}

function highBeam(g, a, inside, t, preview) {
  const start = project(a, inside ? INNER_GATE : 40), end = project(a, inside ? 247 : OUTER_GATE);
  const top = ([x, y]) => [x, y - 47];
  g.save(); g.lineCap = 'round';
  if (preview) g.globalAlpha *= 0.32 + 0.18 * Math.sin(t * 22);
  polygon(g, [start, end, top(end), top(start)], '#2BAEFF8C');
  for (const edge of [[start, end], [top(start), top(end)], [start, top(start)], [end, top(end)]]) {
    line(g, edge, '#134590', 10); line(g, edge, '#44E9FF', 7); line(g, edge, C.white, 3);
  }
  const [x, y] = inside ? start : end;
  halo(g, x, y - 24, 22, '#67F8FF', 0.86);
  g.restore();
}

function beam(g, a, dir, t) {
  const end = project(a, 259), tip = [end[0], end[1] - 7];
  g.save(); g.lineJoin = g.lineCap = 'round';
  const color = '#FF206C';
  for (let j = 8; j > 0; j--) {
    const b = a - dir * j * 0.03;
    polygon(g, [[CX, CY - 7], project(b, 241), project(b + dir * 0.032, 241)], `rgba(243,36,107,${0.27 - j * 0.03})`);
  }
  line(g, [[CX, CY + 2], end], '#631B524D', 10);
  for (const [w, c] of [[23, '#FF56924F'], [14, '#C71158'], [11, color], [7, '#FFABCB'], [4, '#FFFFFF']]) line(g, [[CX, CY - 8], tip], c, w);
  const sparks = [];
  for (let i = 0; i <= 28; i++) {
    const [x, y] = project(a, 259 * i / 28), wobble = Math.sin(i * 42 + Math.floor(t * 22)) * 9;
    sparks.push([x - Math.sin(a) * wobble, y - 7 + Math.cos(a) * wobble]);
  }
  line(g, sparks, color, 3); line(g, sparks, '#FFFADF', 1.5);
  halo(g, ...tip, 32, color, 1); oval(g, ...tip, 6, 6, C.white);
  for (const u of [0.115, 0.205]) {
    const b = a + dir * u, [x, y] = project(b, 257);
    g.save(); g.translate(x, y - 7); g.rotate(Math.atan2(dir * Math.cos(b) * DEPTH, -dir * Math.sin(b)));
    const chevron = [[-6, -7], [4, 0], [-6, 7]];
    line(g, chevron, C.deep, 7); line(g, chevron, '#FF7092', 4); g.restore();
  }
  g.restore();
}

function pillar(g, t, warning) {
  const brass = gradient(g, CX - 32, 0, CX + 32, 0, '#91502E', '#FFCF65', '#FFF7B6', '#C07C28', '#6D3A30');
  shadow(g, CX, CY, 96);
  for (const [r, off, c] of [[48, 6, '#44385A'], [47, 1, brass], [42, -3, '#FFF3BC'], [35, -5, C.navy], [30, -10, brass], [27, -15, '#625493'], [27, -20, brass]]) {
    oval(g, CX, CY + off, r, r * 0.36, c);
  }
  const x = CX, y = CY - 47 + 2 * Math.sin(t * 4);
  halo(g, x, y, 56, warning ? '#FF6A37' : '#9941FF', 0.88);
  g.save(); g.translate(x, y);
  const facets = [[0, -32], [21, -7], [16, 11], [0, 27], [-16, 11], [-21, -7]];
  line(g, [...facets, facets[0]], '#4A217B', 5);
  facets.forEach((pt, i) => polygon(g, [pt, facets[(i + 1) % 6], [0, -3]], ['#B4EFFF', '#8553E0', '#4A28BC', '#982DF2', '#DC68FA', '#E6CCFF'][i]));
  line(g, [...facets, facets[0]], '#FFEEFF', 1.5);
  const bolt = [[2, -17], [-10, 2], [-2, 2], [-7, 16], [11, -4], [3, -4], [9, -17]];
  line(g, [...bolt, bolt[0]], '#56267F', 3); polygon(g, bolt, '#FFF77B');
  g.restore();
}
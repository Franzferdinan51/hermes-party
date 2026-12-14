// 활주로와 링 코스는 모든 좌석이 공유한다. 카메라는 물리 좌표를 읽기만 한다.
import { makeJuice, rankBy, seatOf } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { gradient, polygon, halo, pill, wings } from '../ui/draw.mjs';
import { arena, clamp, label, line, oval, seatTab, star, openSlot, viewerTag } from './token-rush.mjs';

const CHARGE = 300, LAUNCH = CHARGE + 150, PLAY = 20;
const radians = a => a * Math.PI / 180;
const needle = tick => Math.round(45 - 30 * Math.cos((tick - CHARGE) * Math.PI / 36));
const measure = s => `${s.distance.toFixed(1)}m`;
const ringAt = i => 32 + i * 48;
const rampX = s => s.x + s.slide;

function clouds(g, ctx, scroll, flight, height = 0) {
  if (flight) {
    // Keep the stadium skyline in proportion as the runners climb into
    // the clouds, dissolving the ground into the blue atmospheric layer.
    if (ctx.bg) g.drawImage(ctx.bg, -scroll * 0.32, 0, 832, 468);
    polygon(g, [[0, 28], [640, 28], [640, 360], [0, 360]],
      gradient(g, 0, 28, 0, 325, '#2068CE29', '#3EA4E4AE', '#70C7F6F7', '#E5F8FF'));
    halo(g, 518, 80, 150, '#FFF9B5', 0.95);
    oval(g, 518, 80, 33, 33, '#FFFDE4DA');
    for (let i = 0; i < 6; i++) {
      const x = 475 - i * 76;
      polygon(g, [[510, 71], [x - 44, 360], [x, 360]], '#FFFFEA22');
    }
  } else {
    polygon(g, [[0, 28], [640, 28], [640, 360], [0, 360]], gradient(g, 0, 27, 0, 360, '#221A4C31', '#20143AA8'));
  }
  for (let row = 0; row < 3; row++) {
    const factor = 0.65 + row * 0.36, stride = 238 * factor;
    const drift = (scroll * (0.51 + row * 2.6) + row * 97) % stride;
    for (let x = -drift; x < 780; x += stride) {
      const y = flight ? 105 + row * 116 + height * factor + 10 * Math.sin((x + drift) * 0.07) : 328 + row * 22;
      g.save(); g.translate(x, y); g.scale(factor, factor);
      g.globalAlpha *= row === 2 ? 0.91 : 0.43;
      const paint = gradient(g, 0, -24, 0, 15, '#FFFFFF', '#FAFBFF', '#ADDDF9');
      for (const [dx, dy, w, h] of [[-46, 5, 43, 10], [35, 5, 52, 12], [16, -7, 28, 16], [-15, -9, 33, 20]])
        oval(g, dx, dy, w, h, paint);
      line(g, '#FFFFFF', 2, -79, 10, 24, 10); g.restore();
    }
  }
}

function sled(g, x, y, color, flying, boost, pitch) {
  g.save(); g.translate(x, y); g.rotate(-pitch);
  if (flying) {
    const length = boost ? 106 : 67;
    for (let i = 0; i < 3; i++) {
      const dy = -11 + i * 6;
      polygon(g, [[-length + i * 10, dy], [1, dy - 3], [1, dy + 3]], i === 1 ? '#FFFFEF' : boost ? '#FFB528' : color);
    }
  }
  wings(g, -6, 0, 8, 22, '#FFFBE9');
  polygon(g, [[-25, -10], [4, -1], [34, -10], [19, 6], [-14, 6]], '#221943');
  polygon(g, [[-21, -7], [5, 0], [28, -6], [17, 4], [-14, 4]], color);
  line(g, '#FFD161', 3, -20, -7, 5, 0, 28, -6);
  star(g, 4, 0, 6, '#FFFCBC'); g.restore();
}
function dial(g, angle) {
  const x = 370, y = 287;
  const pos = (deg, d) => [x + Math.cos(radians(deg)) * d, y - Math.sin(radians(deg)) * d];
  const arc = (a, b, r, w, color) => {
    g.beginPath(); g.arc(x, y, r, -radians(b), -radians(a)); g.lineWidth = w; g.strokeStyle = color; g.stroke();
  };
  halo(g, 460, 178, 173, '#0E1946', 0.94);
  arc(11, 79, 168, 45, '#FFCF62'); arc(11, 79, 168, 39, '#181944');
  arc(39, 51, 168, 36, '#FFAC19');
  for (let a = 15; a <= 75; a += 5) line(g, a === 45 ? '#FFF78B' : '#F6F8FF', a % 15 ? 1 : 3, ...pos(a, 181), ...pos(a, a % 15 ? 174 : 162));
  for (const a of [15, 45, 75]) label(g, `${a}°`, ...pos(a, 213), a === 45 ? 22 : 14, a === 45 ? '#FFF089' : '#FFFFFF');
  halo(g, ...pos(45, 167), 49, '#FFF559', 0.96);
  line(g, '#091037', 10, x, y, ...pos(angle, 163));
  line(g, '#FFFCE2', 6, x, y, ...pos(angle, 163));
  polygon(g, [pos(angle, 182), pos(angle - 4, 151), pos(angle + 4, 151)], '#FF6242');
  oval(g, x, y, 18, 18, '#181A4C', '#FFDB5C', 3);
  star(g, x, y, 12, '#FFEC81');
}
// 한 활주로 위에 좌석 순서대로 선다. 가장자리 좌석에서도 옆 레인이 함께 들어온다.
function runway(g, fx, team, viewer, tick, t) {
  const charging = tick < CHARGE, zoom = viewer ? 1.3 : 1;
  const cx = viewer ? clamp(viewer.x, 214, 426) : 320;
  clouds(g, null, t * 4, false);
  g.save(); g.translate(320, 221); g.scale(zoom, zoom); g.translate(-cx, -221);
  polygon(g, [[-80, 200], [720, 200], [800, 345], [-160, 345]],
    gradient(g, 0, 200, 0, 345, '#FFEFBE', '#CA919F', '#734476', '#271A41'));
  for (let i = -2; i <= 2; i++) {
    line(g, '#FFF2B9', 3, 320 + i * 147, 200, 320 + i * 166, 345);
  }
  for (const s of team) {
    const col = seatColor(s.p), base = s.x, x = rampX(s), y = 222;
    const kick = Math.abs(s.slide) / 18, energy = s.charge / 100;
    if (s === viewer) halo(g, base, 182, 92, '#FFF4A8', 0.8);
    for (const [w, paint] of [[23, '#362041'], [18, '#D78019'], [12, '#FFED9A'], [7, col]]) {
      line(g, paint, w, base - 62, y + 13, base + 42, y + 13, base + 62, y - 2);
    }
    for (let i = 0; i < energy * 18; i++) {
      const u = (i * 0.618 + t * 2.2) % 1, d = i % 2 ? 1 : -1;
      const sx = x + d * (22 + u * 31), sy = y + 6 - u * (14 + i % 7 * 9);
      line(g, i % 3 ? '#FFE750' : '#FFFDEB', 2, sx, sy, sx + d * 7, sy - 5);
      if (i % 4 === 0) star(g, sx, sy, 4, '#FFFEE2');
    }
    sled(g, x, y, col, false, false, 0);
    fx.drawSprite(g, s.p, x, y, { size: 55, action: kick > 0.12, flip: s.slide < 0 });
    seatTab(g, s.p, x, y - 70);
    if (charging) {
      pill(g, base - 59, 255, 118, 23, { border: col, lineWidth: 2 });
      if (energy) {
        const tip = base - 51 + energy * 102;
        line(g, gradient(g, base - 51, 0, base + 51, 0, '#FFDE4D', '#FE6F1B'), 12, base - 51, 266, tip, 266);
        star(g, tip, 266, 9, '#FFF8A1');
      }
      label(g, `${s.charge}%`, base, 267, 15);
      label(g, s.last > 0 ? '←' : s.last < 0 ? '→' : '← →', base, 297, 19, '#FFF492');
    } else {
      const angle = s.angle ?? needle(tick), sweet = Math.abs(angle - 45) <= 5;
      pill(g, base - 55, 255, 110, 27, { border: sweet ? '#FFEA65' : col, lineWidth: 2 });
      label(g, `${angle}°`, base - 29, 269, 16, sweet ? '#FFF297' : '#FFF');
      label(g, s.angle == null ? (viewer ? 'TAP C' : 'TAP A') : sweet ? 'ACE!' : 'LOCKED', base + 20, 269, 12, '#FFF3B1');
    }
  }
  g.restore();
  if (!charging) {
    g.save(); g.translate(266, 129); g.scale(0.48, 0.48); g.translate(-370, -287);
    dial(g, viewer?.angle ?? needle(tick)); g.restore();
    label(g, '45°', 400, 67, 20, '#FFF994');
    label(g, viewer ? 'C • LOCK' : 'A • LOCK', 221, 114, 14, '#FFF9C1');
  }
}

function ring(g, x, y, t, claimed = false) {
  if (claimed) {
    halo(g, x, y, 22, '#9CD8FF', 0.45);
    oval(g, x, y, 8, 15, '#DFF6FF38', '#4E6B8A', 5);
    oval(g, x, y, 8, 15, null, '#B4E2FF', 2.5);
    return;
  }
  halo(g, x, y, 32, '#FFDB49', 0.88);
  oval(g, x, y, 10, 18, '#FFFDE567', '#9C4917', 7);
  oval(g, x, y, 10, 18, null, '#FFBA14', 5);
  oval(g, x - 1, y - 1, 10, 18, null, '#FFF488', 2);
  line(g, '#FE8E10', 3, x - 5, y + 2, x, y - 4, x + 5, y + 2);
  star(g, x + 8, y - 13, 6 + 2 * Math.sin(t * 10), '#FFFFF9');
}

// 거리와 고도는 하나의 좌표계를 쓴다. 내 기체 앞에 다음 고리가 보일 여유를 둔다.
function sky(g, ctx, fx, team, viewer, rings, claimed, tick, t) {
  const distances = team.map(s => s.distance), first = Math.max(...distances), last = Math.min(...distances);
  const focus = viewer?.distance ?? (first + last) / 2;
  const scale = viewer ? 5.3 : Math.min(4.6, 496 / Math.max(1, first - last));
  const cx = viewer ? 232 : 320, cy = 206 + (viewer?.height ?? 0) * 0.7;
  const xAt = d => cx + (d - focus) * scale, yAt = h => cy - h * 2.4;
  const takeoff = clamp((tick - LAUNCH) / 31, 0, 1);
  clouds(g, ctx, focus, true, viewer?.height ?? 0);
  for (let i = 0; i < 17; i++) {
    const u = 660 - (focus * (9 + i % 3 * 4) + i * 73) % 810, v = 65 + (i * 73) % 280;
    line(g, '#FFFFFF99', i % 3 ? 1 : 2, u, v, u + (viewer?.boost > t ? 92 : 28), v);
  }
  for (let k = 0; k < rings.length; k++) {
    const x = xAt(ringAt(k));
    if (x > 680) break;
    if (x < -40 || team.every(s => s.landed || s.ring > k)) continue;
    g.save(); g.translate(x, yAt(rings[k]) - 13); g.scale(1.2, 1.2); ring(g, 0, 0, t, claimed[k]); g.restore();
  }
  // 추월할 때 x 순서가 뒤집히지 않도록 깊이축으로만 펼친다. 내 고도와 링의 판정선은 고정한다.
  const pilot = team.indexOf(viewer);
  const bodies = team.map((s, i) => {
    const x = xAt(s.distance), h = s === viewer ? 52 : 40;
    const close = team.reduce((factor, q) => q === s ? factor : Math.max(factor,
      clamp((125 - Math.abs(xAt(q.distance) - x)) / 65, 0, 1)), 0);
    const y = yAt(s.height);
    const stagger = viewer
      ? yAt(viewer.height) + [0, -64, 53, 106][(i - pilot + 4) % 4] + (viewer.height - s.height) * 0.3
      : 209 + (i - (team.length - 1) / 2) * 56 - s.height * 0.35;
    return { s, x, h, y: y + (stagger - y) * close };
  });
  const blocks = bodies.map(b => ({ x: b.x, y: b.y - b.h / 2, w: b.h / 2 + 4, h: b.h / 2 + 5 }));
  for (const { s, x, y, h } of bodies) {
    const pitch = s.landed ? 0 : radians(s.angle) * (1 - takeoff) + s.steering * 0.14;
    if (s.landed) oval(g, x, y + 9, 40, 6, '#FFFEF6', '#89C0EF', 2);
    g.save(); g.translate(x, y); g.scale(h / 40, h / 40);
    sled(g, 0, 0, seatColor(s.p), !s.landed, s.boost > t, pitch); g.restore();
  }
  for (const { s, x, y, h } of bodies.sort((a, b) => a.h - b.h)) {
    fx.drawSprite(g, s.p, x, y, { size: h, falling: !s.landed });
  }
  for (const { s, x, y, h } of bodies) {
    if (x < 0 || x > 640) continue;
    const slot = openSlot(x - h / 2 - 18, y - h + 6, 13, 7, blocks, 62);
    if (slot) seatTab(g, s.p, ...slot);
  }
}

function positions(g, team, viewer, t) {
  for (const [i, s] of team.entries()) {
    const x = 320 + (i - (team.length - 1) / 2) * 151;
    const c = seatColor(s.p), delta = viewer && Math.round(s.distance - viewer.distance);
    const value = !viewer || viewer === s ? measure(s) : !delta ? 'Level' :
      `${Math.abs(delta)}m ${delta > 0 ? 'ahead' : 'behind'}`;
    pill(g, x - 71, 35, 142, 23, { border: c, lineWidth: viewer === s ? 2.5 : 1.5 });
    oval(g, x - 51, 46, 9, 9, c);
    label(g, seatOf(s.p) + 1, x - 51, 47, 12, '#161635', null);
    label(g, value, x + 12, 47, 13, s.landed ? '#FFEB8C' : '#FFF', null);
    if (s.boost > t && !s.landed) label(g, 'LIFT!', x, 71, 14, '#FFF294');
  }
}

export default {
  id: 'rate-limit-dash', title: 'Sky Launch', kind: '4way', durationSec: PLAY + 4,
  rules: 'Alternate slides for 5 seconds. Lock the dial at 45° for maximum range. Steer through gold rings for speed and lift!',
  controls: '← → or tap A: Charge • A: Lock • ↑ ↓: Glide',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const rings = Array.from({ length: 12 }, (_, i) => (i % 2 ? -1 : 1) * (11 + 5 * rng()));
    const claimed = Array(rings.length).fill(false);
    const team = ctx.players.map((p, i) => ({ p, x: 320 + (i - (ctx.players.length - 1) / 2) * 154,
      next: rng() * 0.25, pace: 0.142 + rng() * 0.061, last: 0, charge: 0, slide: 0,
      lock: CHARGE + 19 + 36 * Math.floor(rng() * 4) + Math.floor(rng() * 17) - 8,
      distance: 0, height: 0, lift: 0, drift: 0, ring: 0, boost: 0, superBoost: false, steering: 0 }));
    let tick = 0;
    function charge(s, input, t) {
      const keys = input?.pressed;
      let dir = keys ? +keys.right - +keys.left : 0;
      if (keys ? keys.a : t >= s.next) dir = s.last ? -s.last : 1;
      if (!dir || dir === s.last) return;
      s.last = dir; s.slide = dir * 18; s.charge = Math.min(100, s.charge + 3);
      if (!keys) s.next = t + s.pace + (rng() - 0.5) * 0.08;
      fx.squash(s.p.id, 'land'); fx.sfx('tick', 'slide');
      fx.burst(rampX(s), 225, '#FFEB69', 5);
    }
    function launch(s) {
      s.angle ??= 15;
      // sin(2a) gives the range advantage at 45°. Reserve a base speed
      // for late or missed inputs so every player can still collect rings.
      const arc = Math.sin(2 * radians(s.angle));
      s.speed = 13 + 0.142 * s.charge + 8 * arc;
      s.air = 4.8 + 0.024 * s.charge + 1.6 * arc;
      s.height = 0;
      fx.squash(s.p.id, 'jump'); fx.burst(rampX(s), 229, '#FFF69B', 12);
    }
    function glide(s, input, t, h) {
      if (s.landed) {
        s.height = -16 + Math.abs(Math.sin((t - s.landed) * 13)) * Math.max(0, 14 - (t - s.landed) * 24);
        return;
      }
      if (input) {
        const up = input.down.up || input.pressed.up, down = input.down.down || input.pressed.down;
        s.steering = +up - +down;
      } else if (t >= s.next) {
        s.next = t + 0.16 + 0.13 * rng();
        const delta = (rings[s.ring] ?? 0) - s.height;
        s.steering = rng() < 0.27 || Math.abs(delta) < 4 ? 0 : Math.sign(delta);
      }
      const flight = t - LAUNCH / 60;
      s.drift = clamp(s.drift + h * (s.steering * 71 - s.drift * 1.55), -23, 23);
      s.distance += (s.speed + (s.boost > t ? (s.superBoost ? 15 : 8) : 0)) * h;
      s.air -= h;
      const arc = Math.sin(Math.PI * clamp(flight * 1.45, 0, 1));
      const pitch = arc * Math.sin(radians(s.angle)) * 14;
      const landing = clamp(s.air * 1.8, 0, 1);
      s.height = -16 + landing * clamp(16 + s.drift + s.lift + pitch, 0, 32);
      s.lift = Math.max(0, s.lift - 16 * h);
      if (s.ring < rings.length && s.distance >= ringAt(s.ring)) {
        if (Math.abs(rings[s.ring] - s.height) <= 9) {
          const first = !claimed[s.ring];
          claimed[s.ring] = true;
          s.superBoost = first;
          s.boost = t + (first ? 0.92 : 0.65);
          s.lift = first ? 13 : 9;
          s.air += first ? 0.34 : 0.18;
          fx.sfx(first ? 'bonus' : 'coin_one', s.p.id);
          fx.squash(s.p.id, 'jump');
          if (first) { fx.shake(0.16); fx.burst(320, 180, ['#FFE666', '#FFFFFF'], 14); }
        }
        s.ring++;
      }
      if (s.air <= 0) {
        s.landed = t; s.height = -16;
        fx.squash(s.p.id, 'land'); fx.sfx('jump', s.p.id);
      }
    }
    // 로컬 슬라이드는 물리 스텝이 아니라 입력 수집 시 한 번만 누름으로 변환한다.
    // LAN은 MatchRelay가 이미 좌우 누름을 보내므로 swipe가 없다.
    const input = ctx.input;
    const local = {
      down: (i, key) => input.down?.(i, key),
      pressed: (i, key) => input.pressed?.(i, key) ||
        (key === 'a' && tick < CHARGE && Math.abs(input.swipe?.(i) ?? 0) >= 14),
    };
    const controls = input?.swipe ? Object.create(ctx, { input: { value: local } }) : ctx;
    return arena(controls, fx, PLAY, {
      title: 'Sky Launch', hint: 'Alternate ← → or tap A • Lock at 45° • Fly through rings', layout: [320, 100, 32],
      roster: team, personalLayout: [320, 90], personalHint: 'Slide the mouse or tap C • Lock at 45° • ↑ ↓ to glide',
      step(h, humans, flow) {
        tick++;
        const t = flow.st.playT;
        for (const [i, s] of team.entries()) {
          s.slide *= 0.88;
          if (tick <= CHARGE) charge(s, humans[i], t);
          else if (tick <= LAUNCH) {
            if (s.angle == null && (humans[i] ? humans[i].pressed.a : tick >= s.lock)) {
              s.angle = needle(tick - 1);
              fx.sfx(Math.abs(s.angle - 45) <= 5 ? 'bonus' : 'tick', s.p.id);
            }
            if (tick === LAUNCH) launch(s);
          } else glide(s, humans[i], t, h);
        }
        if (tick === LAUNCH) { fx.sfx('power_shot'); fx.shake(0.22); }
        if (team.every(s => s.landed && t - s.landed > 0.6)) flow.finish();
      },
      result: () => rankBy(ctx.players, i => Math.round(team[i].distance * 10)),
      summary: () => `${Math.max(...team.map(s => s.distance)).toFixed(1)}m!`,
      hud(g, t, flow, viewer) {
        const phase = tick < CHARGE ? `← →  SLIDE   ${((CHARGE - tick) / 60).toFixed(1)}s` :
          tick < LAUNCH ? `${viewer ? 'C' : 'A'}  LOCK   ${((LAUNCH - tick) / 60).toFixed(1)}s` : '↑ ↓  GLIDE';
        label(g, phase, 536, 14, 13, '#FFED9A');
        if (viewer) viewerTag(g, viewer.p);
        if (tick >= LAUNCH) positions(g, team, viewer, t);
      },
      draw(g, t, flow, viewer) {
        if (tick < LAUNCH) runway(g, fx, team, viewer, tick, t);
        else sky(g, ctx, fx, team, viewer, rings, claimed, tick, t);
      },
    });
  },
};

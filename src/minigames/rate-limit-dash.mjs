// Four wind corridors share a horizon and the same ring course. Race
// position follows distance; steering changes height within each corridor.
import { makeJuice, rankBy, seatOf } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { gradient, polygon, halo, pill, wings } from '../ui/draw.mjs';
import { arena, clamp, label, line, oval, seatTab, star } from './token-rush.mjs';

const CHARGE = 300, LAUNCH = CHARGE + 150, PLAY = 20;
const radians = a => a * Math.PI / 180;
const needle = tick => Math.round(45 - 30 * Math.cos((tick - CHARGE) * Math.PI / 36));
const measure = s => `${s.distance.toFixed(1)}m`;
const ringAt = i => 32 + i * 48;
const rampX = s => 133 + s.slide;
const glideX = (s, pace) => 133 + clamp(s.distance * 2.5, 0, 130) + clamp((s.distance - pace) * 1.25, -114, 130);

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
function gauge(g, s, t) {
  const y = s.y, c = seatColor(s.p), tip = 219 + 2.78 * s.charge;
  pill(g, 193, y - 16, 335, 32, { top: '#242956', border: c, lineWidth: 1.8 });
  g.save(); g.lineCap = 'round';
  line(g, '#0C112E', 17, 219, y, 497, y);
  if (s.charge) {
    line(g, gradient(g, 219, y, 497, y, '#FFF965', '#FF9D0C', '#FA402A'), 16, 219, y, tip, y);
    line(g, '#FFFCCD', 3, 219, y - 5, tip, y - 5);
    halo(g, tip, y, 31, '#FFBE34', 0.91);
    star(g, tip, y, 11 + Math.sin(t * 19) * 3, '#FFF5A9');
  }
  for (let k = 1; k < 10; k++) line(g, '#30233B99', 1.7, 219 + 27.8 * k, y - 8, 219 + 27.8 * k, y + 8);
  g.restore();
  label(g, '←', 206, y, 15, s.last === 1 ? '#FFF57C' : '#FFF');
  label(g, '→', 514, y, 15, s.last === -1 ? '#FFF57C' : '#FFF');
  label(g, `${s.charge}%`, 575, y + 1, 22, s.charge === 100 ? '#FFF390' : '#FFF');
}
function dial(g, angle, personal = false) {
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
  if (!personal) label(g, 'A  •  LOCK AT 45°', 492, 310, 16, '#FFF9C1');
}
function launchpad(g, fx, s, tick, t) {
  const charging = tick < CHARGE, c = seatColor(s.p), energy = s.charge / 100;
  const kick = Math.abs(s.slide) / 18, x = 237 + s.slide * 2.6, y = 220;
  clouds(g, null, t * 4, false);
  g.save();
  g.translate(Math.sin(t * 86) * kick * 3, Math.cos(t * 72) * kick * 4);
  halo(g, x, y - 19, 125, '#FFF194', 0.42 + energy * 0.5);
  // 황금 활주로와 발판의 홈이 같은 소실점으로 모인다.
  polygon(g, [[15, 247], [334, 247], [378, 214], [377, 244], [342, 277], [15, 277]],
    gradient(g, 0, 245, 0, 277, '#FFDB56', '#BA641C', '#401E3C'));
  for (let i = 0; i < 12; i++) {
    const u = 36 + i * 25;
    line(g, '#FFE083', 3, u, 258, u + 11, 264, u, 270);
  }
  for (const [w, paint] of [[16, '#241837'], [11, '#FFA421'], [5, '#FFFFC7']])
    line(g, paint, w, 15, 246, 334, 246, 377, 214);
  if (charging) {
    for (let i = 0; i < energy * 30; i++) {
      const u = (i * 0.618 + t * 2.2) % 1, d = i % 2 ? 1 : -1;
      const sx = x + d * (47 + u * 115), sy = y + 14 - u * (23 + i % 7 * 15);
      line(g, i % 3 ? '#FFE750' : '#FFFDEB', 2, sx, sy, sx + d * 14, sy - 5);
      if (i % 4 === 0) star(g, sx, sy, 5, '#FFFEE2');
    }
  }
  g.save(); g.translate(x, y + 7); g.scale(2.12, 2.12);
  sled(g, 0, 0, c, false, false, 0); g.restore();
  fx.drawSprite(g, s.p, x, y + 5, { size: 92, frame: kick > 0.12 ? (s.last > 0 ? 1 : 2) : 0, flip: s.slide < 0 });
  g.restore();
  pill(g, 191, 81, 92, 26, { border: c, lineWidth: 2 });
  label(g, `P${seatOf(s.p) + 1}  •  YOU`, 237, 95, 14, c, null);
  if (charging) {
    g.save(); g.translate(-92, 0);
    gauge(g, { ...s, y: 311 }, t); g.restore();
    label(g, 'SLIDE  ← →   /   TAP A', 264, 342, 13, '#FFFAB3');
  } else {
    const angle = s.angle ?? needle(tick), sweet = Math.abs(angle - 45) <= 5;
    g.save(); g.translate(350, 300); g.scale(1.19, 1.19); g.translate(-370, -287);
    dial(g, angle, true); g.restore();
    pill(g, 54, 296, 224, 42, { border: sweet ? '#FFEA65' : c, lineWidth: 2 });
    label(g, `${angle}°`, 102, 318, 25, sweet ? '#FFF297' : '#FFF');
    label(g, s.angle == null ? 'CLICK TO LOCK' : sweet ? 'PERFECT!' : 'LOCKED', 203, 318, 15, '#FFF3B1');
  }
}

function ring(g, x, y, t) {
  halo(g, x, y, 32, '#FFDB49', 0.88);
  oval(g, x, y, 10, 18, '#FFFDE567', '#9C4917', 7);
  oval(g, x, y, 10, 18, null, '#FFBA14', 5);
  oval(g, x - 1, y - 1, 10, 18, null, '#FFF488', 2);
  line(g, '#FE8E10', 3, x - 5, y + 2, x, y - 4, x + 5, y + 2);
  star(g, x + 8, y - 13, 6 + 2 * Math.sin(t * 10), '#FFFFF9');
}

function followGlider(g, ctx, fx, s, rings, tick, t) {
  const c = seatColor(s.p), boost = Math.max(0, s.boost - t);
  const pull = Math.sin(Math.PI * boost / 0.78);
  const takeoff = clamp((tick - LAUNCH) / 28, 0, 1);
  const zoom = 1.86 + 0.26 * (1 - takeoff) - 0.37 * pull;
  // 기체는 왼쪽 1/3에 고정하고 고도 변화의 일부만 화면에 남긴다.
  // 링의 세로 반경과 판정 폭(±9)은 카메라가 당겨질 때도 일치한다.
  const x = 199 + 38 * (1 - takeoff) ** 2, y = 220 - 1.55 * s.height;
  clouds(g, ctx, s.distance, true, s.height);
  if (!s.landed) {
    for (let i = 0; i < 17; i++) {
      const u = 660 - (s.distance * (9 + i % 3 * 4) + i * 73) % 810, v = 65 + (i * 73) % 280;
      line(g, boost ? '#FFFBE2D9' : '#FFFFFF80', i % 3 ? 1 : 2, u, v, u + 28 + pull * 92, v);
    }
    for (let k = s.ring; k < rings.length; k++) {
      const rx = x + (ringAt(k) - s.distance) * 4.1 * zoom;
      if (rx > 686) break;
      g.save(); g.translate(rx, y + (s.height - rings[k]) * 2 * zoom - 12 * zoom);
      g.scale(zoom, zoom); ring(g, 0, 0, t); g.restore();
    }
  } else {
    oval(g, x, 264, 98, 16, '#FFFEF6', '#89C0EF', 3);
    label(g, 'LANDED', x, 300, 19, '#FFF3AE');
  }
  const pitch = s.landed ? 0 : radians(s.angle) * (1 - takeoff) + s.steering * 0.14;
  g.save(); g.translate(x, y); g.scale(zoom, zoom);
  sled(g, 0, 0, c, !s.landed, boost, pitch); g.restore();
  fx.drawSprite(g, s.p, x, y, { size: Math.round(40 * zoom), frame: s.landed ? 0 : 3 });
  if (boost) label(g, 'LIFT!', x, y - 105, 22 + Math.round(4 * pull), '#FFF172');
  pill(g, 15, 44, 153, 34, { border: c, lineWidth: 2 });
  label(g, `P${seatOf(s.p) + 1}`, 41, 62, 14, c, null);
  label(g, measure(s), 110, 62, 21, s.landed ? '#FFEB8C' : '#FFF', null);
}

function rivals(g, team, viewer, flying) {
  let row = 0;
  for (const s of team) if (s !== viewer) {
    const c = seatColor(s.p);
    if (flying) {
      // 세 줄을 쌓으면 급강하 중 위쪽 고리가 가려진다.
      const x = 177 + row * 151, delta = Math.round(s.distance - viewer.distance);
      pill(g, x, 36, 145, 24, { border: c, lineWidth: 1.5 });
      label(g, `P${seatOf(s.p) + 1}`, x + 19, 49, 13, c, null);
      label(g, delta ? `${delta > 0 ? '+' : ''}${delta}m ${delta > 0 ? 'ahead' : 'behind'}` : 'Level', x + 88, 49, 12, '#FFF', null);
    } else {
      const y = 110 + row * 47;
      pill(g, 451, y - 12, 176, 24, { border: c, lineWidth: 1.5 });
      label(g, `P${seatOf(s.p) + 1}`, 473, y + 1, 13, c, null);
      line(g, '#0B0B26', 10, 493, y, 574, y);
      if (s.charge) line(g, c, 9, 493, y, 493 + 0.81 * s.charge, y);
      label(g, `${s.charge}%`, 600, y + 1, 12, '#FFF', null);
    }
    row++;
  }
}

export default {
  id: 'rate-limit-dash', title: 'Sky Launch', kind: '4way', durationSec: PLAY + 4,
  rules: 'Alternate slides for 5 seconds. Lock the dial at 45° for maximum range. Steer through gold rings for speed and lift!',
  controls: '← → or tap A: Charge • A: Lock • ↑ ↓: Glide',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const rings = Array.from({ length: 12 }, (_, i) => (i % 2 ? -1 : 1) * (11 + 5 * rng()));
    const team = ctx.players.map((p, i) => ({ p, y: 198 + (i - (ctx.players.length - 1) / 2) * 74,
      next: rng() * 0.25, pace: 0.142 + rng() * 0.061, last: 0, charge: 0, slide: 0,
      lock: CHARGE + 19 + 36 * Math.floor(rng() * 4) + Math.floor(rng() * 17) - 8,
      distance: 0, height: 0, lift: 0, drift: 0, ring: 0, boost: 0, steering: 0 }));
    let tick = 0;
    function charge(s, input, t) {
      const keys = input?.pressed;
      let dir = keys ? +keys.right - +keys.left : 0;
      if (keys ? keys.a : t >= s.next) dir = s.last ? -s.last : 1;
      if (!dir || dir === s.last) return;
      s.last = dir; s.slide = dir * 18; s.charge = Math.min(100, s.charge + 3);
      if (!keys) s.next = t + s.pace + (rng() - 0.5) * 0.08;
      fx.squash(s.p.id, 'land'); fx.sfx('tick', 'slide');
      fx.burst(219 + 2.78 * s.charge, s.y, '#FFEB69', 5);
    }
    function launch(s) {
      s.angle ??= 15;
      // sin(2a) gives the range advantage at 45°. Reserve a base speed
      // for late or missed inputs so every player can still collect rings.
      const arc = Math.sin(2 * radians(s.angle));
      s.speed = 13 + 0.142 * s.charge + 8 * arc;
      s.air = 4.8 + 0.024 * s.charge + 1.6 * arc;
      s.height = 0;
      fx.squash(s.p.id, 'jump'); fx.burst(rampX(s), s.y + 14, '#FFF69B', 12);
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
      s.distance += (s.speed + (s.boost > t ? 10 : 0)) * h;
      s.air -= h;
      const arc = Math.sin(Math.PI * clamp(flight * 1.45, 0, 1));
      const pitch = arc * Math.sin(radians(s.angle)) * 14;
      const landing = clamp(s.air * 1.8, 0, 1);
      s.height = -16 + landing * clamp(16 + s.drift + s.lift + pitch, 0, 32);
      s.lift = Math.max(0, s.lift - 16 * h);
      if (s.ring < rings.length && s.distance >= ringAt(s.ring)) {
        if (Math.abs(rings[s.ring] - s.height) <= 9) {
          s.boost = t + 0.78; s.lift = 11; s.air += 0.24;
          fx.sfx('bonus', s.p.id); fx.squash(s.p.id, 'jump');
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
      title: 'Sky Launch', hint: 'Alternate ← → or tap A • Lock at 45° • Fly through rings', layout: [50, team.length % 2 ? 156 : 193, 32],
      roster: team, personalLayout: [85, 174], personalHint: 'Slide the mouse or tap A • Lock at 45° • ↑ ↓ to glide',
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
        if (tick === LAUNCH) fx.sfx('power_shot');
        if (team.every(s => s.landed && t - s.landed > 0.6)) flow.finish();
      },
      result: () => rankBy(ctx.players, i => Math.round(team[i].distance * 10)),
      summary: () => `${Math.max(...team.map(s => s.distance)).toFixed(1)}m!`,
      hud(g, t, flow, viewer) {
        const phase = tick < CHARGE ? `← →  SLIDE   ${((CHARGE - tick) / 60).toFixed(1)}s` :
          tick < LAUNCH ? `A  LOCK   ${((LAUNCH - tick) / 60).toFixed(1)}s` : '↑ ↓  GLIDE';
        label(g, phase, 536, 14, 13, '#FFED9A');
        if (viewer && (tick < CHARGE || tick >= LAUNCH)) rivals(g, team, viewer, tick >= LAUNCH);
      },
      draw(g, t, flow, viewer) {
        const flying = tick >= LAUNCH, sliding = tick < CHARGE;
        if (viewer) {
          if (flying) followGlider(g, ctx, fx, viewer, rings, tick, t);
          else launchpad(g, fx, viewer, tick, t);
          return;
        }
        const pace = team.reduce((sum, s) => sum + s.distance, 0) / team.length;
        clouds(g, ctx, flying ? pace : t * 4, flying);
        if (!sliding && !flying) dial(g, needle(tick));
        for (const s of team) {
          const c = seatColor(s.p), x = flying ? glideX(s, pace) : rampX(s), y = s.y;
          const feet = y + 15 - s.height, boosting = s.boost > t;
          if (!flying) {
            line(g, '#261E3A', 13, 78, y + 23, 166, y + 23, 183, y + 11);
            line(g, '#FFD274', 7, 78, y + 22, 166, y + 22, 183, y + 10);
            line(g, '#FFFDE0', 2, 78, y + 19, 166, y + 19, 183, y + 7);
            if (sliding) gauge(g, s, t);
            else {
              const sweet = Math.abs(s.angle - 45) <= 5;
              pill(g, 195, y - 18, 116, 36, { border: sweet ? '#FFE251' : c, lineWidth: 2 });
              label(g, `${s.angle ?? needle(tick)}°`, 225, y + 1, 19, sweet ? '#FFE66A' : '#FFF');
              label(g, s.angle == null ? 'TAP A' : sweet ? 'ACE!' : 'SET', 278, y, 12, sweet ? '#FFE66A' : '#FFF');
            }
          } else {
            line(g, '#FFFFFF80', 1.5, 0, y + 37, 640, y + 37);
            if (!s.landed) for (let k = s.ring; k < rings.length; k++) {
              const rx = x + (ringAt(k) - s.distance) * 4.6;
              if (rx > 666) break;
              ring(g, rx, y - rings[k], t);
            }
            if (s.landed) oval(g, x, y + 33, 41, 5, '#FFFFFF', '#81ADF0', 2);
            pill(g, 5, y - 13, 81, 26, { border: c, lineWidth: 2 });
            label(g, measure(s), 45, y + 1, 15, s.landed ? '#FFE980' : '#FFF', null);
            if (boosting) label(g, 'LIFT!', 46, y + 24, 12, '#FFF399');
          }
          const pitch = flying ? radians(s.angle) * Math.max(0, 1 - (tick - LAUNCH) / 25) : 0;
          sled(g, x, feet, c, flying, boosting, pitch);
          fx.drawSprite(g, s.p, x, feet, { size: 34, frame: flying && !s.landed ? 3 : Math.abs(s.slide) > 3 ? 1 : 0 });
          seatTab(g, s.p, x - 34, feet - 24);
        }
      },
    });
  },
};

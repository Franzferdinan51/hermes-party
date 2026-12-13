// An orthographic front hemisphere. The chariots hover against the turning
// star atlas; shots follow great circles, not screen-space straight lines.
import { makeJuice, rankBy, seatOf } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { gradient, polygon, halo, pill, wings } from '../ui/draw.mjs';
import { actor, arena, award, clamp, contacts, dist, label, line, openSlot, oval, seatTab, star, stick, TAU, unit } from './token-rush.mjs';

const PLAY = 22, R = 153, X = 320, Y = 194, EDGE = 121;
const depth = (x, y) => Math.sqrt(Math.max(0, R * R - x * x - y * y));
const screen = s => ({ x: X + s.x, y: Y + s.y });
const sizeOf = s => Math.round(24 + 11 * depth(s.x, s.y) / R);

// Tilt the polar axis so both families of grid lines read as arcs. Store
// geographic points, not their projection, so land and grid turn together.
const tilt = 0.32;
function atlas(lat, lon) {
  const r = R * Math.cos(lat), z = r * Math.cos(lon), y = R * Math.sin(lat);
  return [r * Math.sin(lon), y * Math.cos(tilt) + z * Math.sin(tilt), z * Math.cos(tilt) - y * Math.sin(tilt)];
}
const coast = [[-42, -4], [-33, -15], [-21, -15], [-16, -27], [3, -22], [12, -27], [26, -16],
  [28, -8], [42, -3], [22, 3], [17, 15], [2, 18], [-9, 30], [-18, 21], [-20, 7], [-36, 9]];
// 관찰자의 반지름을 +Z로 보내는 최소 회전. 이동에 쓰는 동서·남북 접선과
// 축을 맞춰, 극점을 지날 때도 화면이 갑자기 뒤집히지 않는다.
function camera(s) {
  if (!s) return (x, y, z) => [x, y, z];
  const nx = s.x / R, ny = s.y / R, nz = depth(s.x, s.y) / R;
  return (x, y, z) => {
    const dot = x * nx + y * ny, k = z + dot / (1 + nz);
    return [x - nx * k, y - ny * k, dot + nz * z];
  };
}

// 각 플레이어의 포인터는 그 플레이어의 접평면 좌표다. 기존 shell()이
// 수평 벡터를 접평면에 투영하므로 그 단축을 입력에서 역변환한다.
function mouseHeading(s, pointer) {
  if (!pointer) return null;
  const dx = pointer.x - X, dy = pointer.y - Y;
  if (!(Math.hypot(dx, dy) > 6)) return null;
  const z = depth(s.x, s.y), k = (dx * s.x + dy * s.y) / (z * (R + z));
  return unit(dx + k * s.x, dy + k * s.y);
}

function globe(g, t, rotate) {
  const project = (lat, lon) => rotate(...atlas(lat, lon));
  g.save(); g.translate(X, Y);
  halo(g, 0, 0, 222, '#FFC041', 0.85);
  g.save(); g.rotate(-0.25);
  for (const radius of [229, 237]) oval(g, 0, 0, radius, 62, null, '#FFD375AA', 1.6);
  for (let i = 0; i < 12; i++) {
    const a = t * 0.48 + i * TAU / 12;
    star(g, Math.cos(a) * 233, Math.sin(a) * 62, i % 3 ? 5 : 10, '#FFF299');
  }
  g.restore();
  const sun = g.createRadialGradient?.(-48, -64, 4, 0, 0, R);
  const colors = ['#FFF2AD', '#F9B643', '#B45218', '#793126', '#FFC346'];
  colors.forEach((c, i) => sun?.addColorStop?.([0, 0.49, 0.85, 0.96, 1][i], c));
  oval(g, 0, 0, R, R, sun || '#E8AB45', '#FFF4AC', 4);
  g.save(); g.clip?.();
  const spin = t * 0.31;
  for (let i = 0; i < 10; i++) {
    const lon = spin + i * 2.4, lat = (i % 3 - 1) * 0.64 + 0.13;
    const [x, y, z] = project(lat, lon);
    if (z < -35) continue;
    const land = coast.map(([dx, dy]) => project(lat + dy * 0.012, lon + dx * (i % 2 ? 0.014 : -0.013)));
    g.save(); g.globalAlpha *= clamp(z / 45 + 0.2, 0, 1);
    polygon(g, land, '#91451E66');
    g.translate(0, -2); polygon(g, land, gradient(g, x, y - 28, x, y + 23, '#FFF499BB', '#FFB539AA'));
    // The temples narrow at the limb as they rotate out of view.
    g.translate(x, y); g.scale(Math.max(0.04, z / R), 1);
    polygon(g, [[-15, -7], [0, -15], [15, -7]], '#954513B8');
    for (const dx of [-10, -3, 4, 11]) line(g, '#954513B8', 4, dx, -6, dx, 7);
    line(g, '#954513B8', 4, -15, 9, 15, 9); g.restore();
  }
  function grid(meridian) {
    g.beginPath();
    for (let i = -5; i <= (meridian ? 6 : 5); i++) {
      let visible = false;
      for (let j = -24; j <= 24; j++) {
        const [x, y, z] = meridian ? project(j * Math.PI / 48, spin + i * TAU / 12) : project(i * TAU / 24, j * TAU / 48);
        if (z >= 0) { if (visible) g.lineTo(x, y); else g.moveTo(x, y); }
        visible = z >= 0;
      }
    }
    g.strokeStyle = '#8F471958'; g.lineWidth = 2.8; g.stroke();
    g.strokeStyle = '#FFF9B7B3'; g.lineWidth = 1.2; g.stroke();
  }
  grid(false); grid(true);
  halo(g, -76, -85, 77, '#FFFFD3', 0.54);
  g.restore();
  oval(g, 0, 0, R - 3, R - 3, null, '#FFE47A', 2);
  oval(g, 0, 0, R + 4.5, R + 4.5, null, '#E7AC46', 1.5);
  for (let i = 0; i < 9; i++) {
    const a = t * 0.12 + i * TAU / 9;
    star(g, Math.sin(a) * R, Math.cos(a) * R, 6 + 3 * Math.sin(i + t * 4), '#FFFEE3');
  }
  g.restore();
}

function chariot(g, fx, s, t) {
  const { x, y } = screen(s), c = seatColor(s.p), r = sizeOf(s);
  const { x: dx, y: dy } = s.face;
  oval(g, x, y + 10, 23, 7, '#46152677');
  if (s.shield > t) oval(g, x, y - 11, 24, 29, '#D4FFFF42', '#FFFAD5', 2);
  if (s.dash > t) {
    for (const k of [-5, 5]) line(g, '#FFF6BB', 3, x + 10 * dx, y + k, x + 34 * dx, y + k + 34 * dy);
  }
  wings(g, x, y, 10, 18, '#FFF3C4');
  // The far side of the turret stays behind the pilot's face.
  const turret = () => {
    const end = s.dash > t ? 22 : 29;
    line(g, '#201733', 12, x, y, x + dx * end, y + dy * end);
    line(g, '#AB722C', 8, x, y, x + dx * end, y + dy * end);
    line(g, '#FFF4B4', 3, x, y - 2, x + dx * end, y - 2 + dy * end);
    oval(g, x + dx * end, y + dy * end, 5, 5, '#2D1943', '#FFDC67', 2);
    if (s.dash > t) star(g, x + dx * 31, y + dy * 31, 11, '#FFFFAD', 7, 0.48);
  };
  if (dy < -0.25) turret();
  fx.drawSprite(g, s.p, x, y, { size: r, flip: dx < 0, hurt: s.stun > t, action: s.dash > t,
    moving: s.move, north: dy < 0, step: t * 9 });
  oval(g, x, y + 3, 18, 9, gradient(g, x, y - 6, x, y + 12, '#FFFFC5', c, '#302244'), '#231533', 2);
  for (const side of [-1, 1]) {
    oval(g, x + side * 12, y + 8, 6, 6, '#31223F', '#FFE675', 2);
    oval(g, x + side * 12, y + 8, 2.5, 2.5, c);
  }
  if (dy >= -0.25) turret();
  if (s.stun > t) star(g, x + 16, y - r + 4, 7, '#FFFC65', 5, 0.45);
}

// u is a point on the sphere. Remove the radial part of the intended
// chord to get its tangent v. Rotating from u toward v preserves radius.
function shell(s, target) {
  const z = depth(s.x, s.y), u = [s.x, s.y, z];
  const d = target ? [target.x, target.y, depth(target.x, target.y)] : [s.face.x, s.face.y, 0];
  const radial = (d[0] * s.x + d[1] * s.y + d[2] * z) / (R * R);
  const tangent = d.map((e, i) => e - radial * u[i]);
  const len = Math.hypot(...tangent) || 1;
  return { owner: s, u, v: tangent.map(e => e * R / len), angle: 0.12 };
}
function point(shot, a) {
  const sin = Math.sin(a), cos = Math.cos(a);
  return shot.u.map((e, i) => e * cos + shot.v[i] * sin);
}
function missile(g, shot, rotate) {
  const color = seatColor(shot.owner.p);
  for (let i = 6; i >= 0; i--) {
    const a = Math.max(0, shot.angle - i * 0.055), [x, y, z] = rotate(...point(shot, a));
    if (z < 0) continue;
    const lift = 11 * Math.sin(a * 1.65);
    if (!i) {
      oval(g, X + x, Y + y, 7, 3, '#4B193474');
      halo(g, X + x, Y + y - lift, 17, '#FFFDA8', 0.92);
    }
    oval(g, X + x, Y + y - lift, 7 - i, 7 - i, i % 2 ? '#FFFBC2' : color, i ? null : '#251432', 1.8);
    if (!i) star(g, X + x - 1, Y + y - lift - 1, 5, '#FFF');
  }
}

function badge(g, s, i, fx, t, leader, viewer) {
  const x = i % 2 ? 563 : 77, c = seatColor(s.p);
  const y = viewer ? (i < 2 ? 101 : 279) : (i < 2 ? 123 : 253);
  if (s === viewer) {
    pill(g, x - 58, y - 25, 116, 50, { border: '#FFF4AB', lineWidth: 2 });
    label(g, s.relock > t ? 'AIM' : 'YOU', x - 35, y - 35, 12, '#FFF8AA');
  }
  wings(g, x, y, 45, 23, c);
  pill(g, x - 53, y - 20, 106, 40, { border: c, lineWidth: 2, top: '#3B3471', bottom: '#0B0B2D' });
  oval(g, x - 32, y, 13, 13, c, '#FFFFE0', 1.5);
  label(g, seatOf(s.p) + 1, x - 32, y + 1, 15, '#17132F', null);
  label(g, `${s.score} pts`, x + 13, y - 4, 15);
  for (let k = 0; k < 3; k++) star(g, x + 13 + (k - 1) * 15, y + 10, 6, k < s.hp ? c : '#5C526E', 4, 0.63);
  if (leader) { g.save(); g.translate(x, y - 21); g.scale(3, 3); fx.drawCrown(g, 0, 0); g.restore(); }
  if (s.deltaUntil > t) label(g, s.delta === '+3' ? 'KO +3' : '+1', x, y + 35, 17, '#FFF07B');
}

// 각도 거리를 반지름으로 쓰면 지평선을 넘어간 상대도 방향과 전후를
// 구분할 수 있다. 바깥 고리의 화살촉은 뒤쪽, 안쪽 점은 보이는 상대다.
function radar(g, pilots, viewer) {
  const cx = 562, cy = 193;
  oval(g, cx, cy, 35, 35, '#151335ED', '#FFDC80', 2);
  oval(g, cx, cy, 24, 24, '#36346B', '#D8D5FD', 1);
  for (let i = 0; i < 16; i++) {
    const a = i * TAU / 16, dx = Math.cos(a), dy = Math.sin(a), r = i % 4 ? 32 : 26;
    line(g, '#FFE995', i % 4 ? 1 : 2, cx + dx * r, cy + dy * r, cx + dx * 35, cy + dy * 35);
  }
  star(g, cx, cy, 8, seatColor(viewer.p), 4, 0.54);
  for (const s of pilots) if (s.p !== viewer.p) {
    const a = Math.atan2(s.y, s.x), r = Math.acos(clamp(s.z / R, -1, 1)) * 48 / Math.PI;
    g.save(); g.translate(cx + r * Math.cos(a), cy + r * Math.sin(a)); g.rotate(a);
    if (s.z <= 0) polygon(g, [[6, 0], [-4, -5], [-3, 5]], seatColor(s.p));
    else oval(g, 0, 0, 3.6, 3.6, seatColor(s.p), '#17152D', 1);
    g.restore();
  }
}

function onGlobe(s, rotate) {
  const z0 = depth(s.x, s.y), [x, y, z] = rotate(s.x, s.y, z0);
  const { x: dx, y: dy } = s.face;
  const radial = (dx * s.x + dy * s.y) / (R * R);
  const [tx, ty] = rotate(dx - radial * s.x, dy - radial * s.y, -radial * z0);
  return { ...s, x, y, z, face: unit(tx, ty) };
}

function bearing(g, s) {
  const { x, y } = s.face;
  g.save(); g.translate(X, Y); g.rotate(Math.atan2(y, x));
  for (let d = 40; d < 106; d += 14) oval(g, d, 0, 2, 2, '#FFFCEE', '#632642', 1);
  polygon(g, [[117, 0], [103, -8], [106, 0], [103, 8]], '#241633');
  polygon(g, [[114, 0], [105, -5], [108, 0], [105, 5]], '#FFFACA');
  g.restore();
}

export default {
  id: 'grounding-check', title: 'Globe Gunners', kind: '4way', durationSec: PLAY + 4,
  rules: 'Land a hit for 1 point. Break the third shield for a 3-point KO! First to a tied score wins. Mashing slows auto-aim.',
  controls: 'Move to aim. A: Fire + dash back. Stop to auto-aim.',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => ({ ...actor(p, i % 2 ? 74 : -74, ctx.players.length <= 2 ? 0 : i < 2 ? -50 : 66),
      face: { x: i % 2 ? -1 : 1, y: 0 }, hp: 3, shield: 0, fire: 0.42 + rng() * 0.65, weave: rng() * TAU }));
    let shots = [], bursts = [], leader = null;
    function nearest(s, t) {
      let best = Infinity, target;
      for (const q of team) if (q !== s && q.shield <= t) {
        const d = dist(s, q);
        if (d < best) { best = d; target = q; }
      }
      return target;
    }
    function pilot(s, human, h, t, tempo) {
      const target = nearest(s, t);
      const aim = target ? unit(target.x - s.x, target.y - s.y) : s.face;
      let input;
      if (human) input = stick(human);
      else {
        if (s.think <= t) {
          s.think = t + 0.24 + 0.25 * rng();
          s.weave += (rng() - 0.5) * 3;
          s.course = unit(Math.cos(s.weave) - s.x / 98, Math.sin(s.weave) - s.y / 98);
        }
        input = { ...s.course, a: !!target && t >= s.fire };
      }
      s.move = !!(input.x || input.y) && t >= s.stun && t >= s.dash;
      if (t >= s.stun && t >= s.dash) {
        const cursor = human && mouseHeading(s, ctx.input?.pointer?.(s.p.index));
        s.face = cursor || (human && s.move ? unit(input.x, input.y) : aim);
        // 재장전 중 반복 입력은 자동 조준을 흐트러뜨린다. 직접 조준은 즉시 복구한다.
        const auto = human && !s.move && !cursor;
        if (auto && input.a && t < s.cool) s.relock = s.cool + 0.68;
        if (input.a && t >= s.cool && (!auto || t >= (s.relock ?? 0))) {
          // 키보드의 조준 보정이 정확한 포인터 입력을 덮어쓰지 않는다.
          let lock = !cursor && target && aim.x * s.face.x + aim.y * s.face.y > 0.92 ? target : null;
          if (!human) {
            const error = (rng() - 0.5) * 0.54;
            s.face = unit(aim.x - aim.y * error, aim.y + aim.x * error);
            lock = null; s.fire = t + (0.58 + rng() * 0.57) / tempo;
          }
          if (lock) s.face = aim;
          shots.push(shell(s, lock));
          s.dash = t + 0.115; s.cool = t + 0.44; s.move = false;
          s.vx = -s.face.x * 191; s.vy = -s.face.y * 191;
          fx.squash(s.p.id, 'land'); fx.sfx('throw', s.p.id);
        }
      }
      if (s.move) {
        const speed = (human ? 118 : 74) * h;
        // Foreshorten motion in the radial direction near the horizon.
        const radial = (input.x * s.x + input.y * s.y) / (R * (R + depth(s.x, s.y)));
        s.x += (input.x - radial * s.x) * speed; s.y += (input.y - radial * s.y) * speed;
      }
      s.x += s.vx * h; s.y += s.vy * h; s.vx *= 0.82; s.vy *= 0.82;
    }
    function fly(shot, t, h) {
      shot.angle += h * 2.86;
      const [x, y, z] = point(shot, shot.angle);
      if (z <= 0) return false;
      const s = shot.owner;
      const q = team.find(b => b !== s && b.shield <= t && Math.hypot(x - b.x, y - b.y) < 19);
      if (!q) return true;
      const ko = --q.hp === 0;
      if (ko) q.hp = 3;
      q.shield = t + (ko ? 1.45 : 0.48); q.stun = t + (ko ? 0.65 : 0.18);
      const [px, py] = point(shot, shot.angle - 0.04), d = unit(x - px, y - py);
      q.vx = d.x * 285; q.vy = d.y * 285;
      award(s, ko ? 3 : 1, t); s.lastScore = t;
      const pos = screen(q);
      bursts.push({ ...pos, born: t, ko });
      fx.burst(pos.x, pos.y, '#FFF09A', ko ? 20 : 10);
      fx.sfx('hit', q.p.id); fx.squash(q.p.id, 'land');
      fx.shake(ko ? 0.42 : 0.19); fx.hitStop(ko ? 72 : 32);
      return false;
    }
    return arena(ctx, fx, PLAY, {
      roster: team, personalLayout: [77, 193, 326], personalHint: 'Mouse to aim • Click / C to fire • Hit +1 / KO +3',
      title: 'Globe Gunners', hint: 'Move to aim • A fires & kicks back • Hit +1 / KO +3', layout: [77, 193],
      step(h, humans, flow) {
        const t = flow.st.playT;
        for (const [i, s] of team.entries()) pilot(s, humans[i], h, t, flow.tempo);
        // Resolve body contacts in simulation, never by shifting the art.
        for (let pass = 0; pass < 3; pass++) {
          contacts(team, 55, () => {});
          for (const s of team) {
            const k = Math.min(1, EDGE / (Math.hypot(s.x, s.y) || 1));
            s.x *= k; s.y = Math.max(-98, s.y * k);
          }
        }
        shots = shots.filter(o => fly(o, t, h));
        bursts = bursts.filter(b => t - b.born < 0.29);
        const top = Math.max(...team.map(s => s.score));
        const best = team.filter(s => s.score === top);
        leader = top && best.length === 1 ? best[0] : null;
        fx.crown(leader?.p.id);
      },
      result: () => rankBy(ctx.players, i => team[i].score, i => -(team[i].lastScore || 0)),
      summary: () => `${Math.max(...team.map(s => s.score))} pts`,
      hud(g, t, flow, viewer) {
        label(g, viewer ? 'CLICK / C  FIRE   •   KO +3' : 'A  FIRE    •    KO +3', 543, 14, 12, '#FFF0AB');
        team.forEach((s, i) => badge(g, s, i, fx, t, s === leader, viewer));
      },
      draw(g, t, flow, viewer) {
        const rotate = camera(viewer);
        globe(g, t, rotate);
        const pilots = viewer ? team.map(s => onGlobe(s, rotate)) : team;
        if (viewer) {
          radar(g, pilots, viewer);
          bearing(g, pilots.find(s => s.p === viewer.p));
        }
        for (const b of bursts) {
          const [x, y, z] = rotate(b.x - X, b.y - Y, depth(b.x - X, b.y - Y));
          if (z < 0) continue;
          const u = (t - b.born) / 0.29, radius = (b.ko ? 46 : 33) * (0.65 + u * 0.6);
          g.save(); g.globalAlpha *= 1 - u;
          star(g, X + x, Y + y, radius, '#FE441E', 11, 0.52);
          star(g, X + x, Y + y, radius * 0.86, '#FFEF35', 9, 0.4);
          oval(g, X + x, Y + y, radius, radius, null, '#FFF', 2); g.restore();
        }
        for (const o of shots) missile(g, o, rotate);
        const sorted = pilots.filter(s => !viewer || s.z > 0).sort((a, b) => a.y - b.y);
        const blocks = sorted.map(s => ({ x: X + s.x, y: Y + s.y - 10, w: 25, h: 26 }));
        const floor = !viewer && flow.st.phase === 'count' ? 62 : 34;
        for (const s of sorted) {
          g.save();
          if (viewer) g.globalAlpha *= clamp(s.z / 26, 0, 1);
          chariot(g, fx, s, t);
          g.restore();
          const pos = openSlot(X + s.x, Y + s.y - sizeOf(s) - 12, 13, 7, blocks, floor);
          if (pos) seatTab(g, s.p, ...pos);
        }
        if (viewer) for (const s of pilots) if (s.z <= 0) {
          const { x, y } = unit(s.x, s.y);
          const pos = openSlot(X + x * (R - 12), Y + y * (R - 12), 13, 7, blocks, floor);
          if (pos) {
            line(g, seatColor(s.p), 3, ...pos, X + x * R, Y + y * R);
            seatTab(g, s.p, ...pos);
          }
        }
      },
    });
  },
};

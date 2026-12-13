// Shared 4-way arena primitives live with Lead Out!: the six games have no
// additional loader or global state. Coordinates are logical foot positions.
import { createFlow, makeJuice, rankBy, seatOf, drawHud, drawFinish } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { countdown } from './lib-fx/olympus.mjs';
import { gradient, polygon, halo, pill, text } from '../ui/draw.mjs';

export const TAU = 2 * Math.PI;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function unit(x, y) {
  const d = Math.hypot(x, y) || 1;
  return { x: x / d, y: y / d };
}
export function stick({ down, pressed }) {
  const left = down.left || pressed.left, right = down.right || pressed.right;
  const up = down.up || pressed.up, bottom = down.down || pressed.down;
  return { ...unit(+right - +left, +bottom - +up), a: pressed.a, held: left || right || up || bottom };
}
export function actor(p, x, y) {
  return { p, x, y, face: { x: x > 320 ? -1 : 1, y: 0 }, vx: 0, vy: 0, dash: 0,
    cool: 0, stun: 0, think: 0, move: false, score: 0, out: false };
}

// Direction locks for the rush. After impact, velocity decays independently
// of the stick; briefly steering into a hit can save a player near an edge.
export function run(s, input, h, speed, power, duration, cooldown, fx) {
  s.cool = Math.max(0, s.cool - h);
  s.stun = Math.max(0, s.stun - h);
  const moving = !!(input.x || input.y);
  if (!s.stun && !s.dash) {
    if (moving) s.face = unit(input.x, input.y);
    if (input.a && !s.cool && (moving || !input.held)) {
      s.dash = duration;
      s.cool = cooldown;
      fx.squash(s.p.id, 'jump');
      fx.burst(s.x, s.y, seatColor(s.p), 5);
      fx.sfx('jump', s.p.id);
    }
  }
  s.move = !s.stun && moving;
  const dir = s.dash ? s.face : input;
  const v = s.dash ? power : s.move ? speed : 0;
  s.x += (v * dir.x + s.vx) * h;
  s.y += (v * dir.y + s.vy) * h;
  s.vx *= 0.91; s.vy *= 0.91;
  s.dash = s.dash > h + 1e-8 ? s.dash - h : 0;
}

export function contacts(team, diameter, onHit) {
  for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) {
    const a = team[i], b = team[j];
    const d = dist(a, b);
    if (d >= diameter || a.out || b.out) continue;
    const dx = d ? (b.x - a.x) / d : 1, dy = d ? (b.y - a.y) / d : 0;
    const push = (diameter - d) / 2;
    a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
    if (a.dash || b.dash) {
      if (a.dash && b.dash) onHit(a, b, dx, dy, true);
      else if (a.dash && a.face.x * dx + a.face.y * dy > 0) onHit(a, b, dx, dy, false);
      else if (b.dash && b.face.x * dx + b.face.y * dy < 0) onHit(b, a, -dx, -dy, false);
    }
  }
}
export function knock(a, b, dx, dy, clash, force, fx) {
  a.dash = b.dash = 0;
  const recoil = clash ? force * 0.7 : 100;
  a.vx = -dx * recoil; a.vy = -dy * recoil;
  b.vx = dx * (clash ? recoil : force); b.vy = dy * (clash ? recoil : force);
  b.stun = 0.24;
  if (clash) a.stun = b.stun;
  fx.shake(0.25); fx.hitStop(55); fx.sfx('hit', b.p.id);
  fx.burst((a.x + b.x) / 2, (a.y + b.y) / 2 - 14, '#FFF1AA', 14);
  fx.squash(b.p.id, 'land');
}

export function oval(g, x, y, rx, ry, paint, edge, width = 1) {
  g.beginPath();
  if (g.ellipse) g.ellipse(x, y, rx, ry, 0, 0, TAU);
  else { g.save(); g.translate(x, y); g.scale(rx, ry); g.arc(0, 0, 1, 0, TAU); g.restore(); }
  if (paint) { g.fillStyle = paint; g.fill(); }
  if (edge) { g.strokeStyle = edge; g.lineWidth = width; g.stroke(); }
}
export function line(g, color, width, ...pts) {
  g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.strokeStyle = color; g.lineWidth = width; g.stroke();
}
export function star(g, x, y, r, color, points = 4, inner = 0.27) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = Math.PI * i / points, d = i % 2 ? r * inner : r;
    pts.push([x + Math.sin(a) * d, y - Math.cos(a) * d]);
  }
  polygon(g, pts, color);
}
export function label(g, value, x, y, size, color = '#fff', outline = '#141436') {
  text(g, String(value), x, y, { size, color, shadow: false, weight: 900, align: 'center', base: 'middle', outline });
}
export function bomb(g, x, y, r, t, spikes = false, hot = false) {
  g.save(); g.translate(x, y); g.scale(r / 16, r / 16);
  const fire = 4 + 2 * Math.sin(t * 41);
  line(g, '#3E2028', 4, 2, -14, 4, -21, 9, -23, 14, -21);
  line(g, '#FFBE59', 2, 2, -14, 4, -21, 9, -23, 14, -21);
  halo(g, 14, -21, 13, '#FF7225', 1);
  star(g, 14, -21, fire + 3, '#FF5012', 7, 0.5); star(g, 14, -21, fire, '#FFFF98');
  if (spikes) star(g, 0, 0, 23, '#551E76', 10, 0.56);
  if (spikes) star(g, 0, 0, 21, '#D995FF', 10, 0.57);
  oval(g, 2, -15, 6, 4, '#926343', '#231D35', 2);
  oval(g, 0, 0, 16, 16, gradient(g, -7, -14, 5, 12, hot ? '#FF7554' : spikes ? '#B264F9' : '#69718B',
    spikes ? '#591383' : '#252337', '#080619'), '#100D25', 1.8);
  oval(g, -7, -9, 3.7, 2.4, '#FFFCF4D9');
  for (const side of [-1, 1]) {
    polygon(g, [[side * 10, -4], [side * 2, -1], [side * 3, 4], [side * 8, 3]], '#FF4338');
    oval(g, side * 5, 1, 1.5, 2, '#FFF7B8');
  }
  g.restore();
}

// Reserve actual sprite, prop and tag bounds. Try close lateral alternatives
// before moving up a row, including at the very top edge of an arena.
export function openSlot(x, y, w, h, blocks, floor = 30) {
  const fits = (px, py) => px >= w + 2 && px <= 638 - w && py >= floor + h && py <= 357 - h &&
    blocks.every(b => Math.abs(b.x - px) >= w + b.w + 1 || Math.abs(b.y - py) >= h + b.h + 1);
  for (let ring = 0; ring < 40; ring++) {
    for (let k = ring; k >= 0; k--) for (const sign of [1, -1]) {
      const px = Math.round(x) + sign * (ring - k) * 13;
      for (const py of [Math.round(y) - 14 * k, Math.round(y) + 14 * k]) {
        if (fits(px, py)) { blocks.push({ x: px, y: py, w, h }); return [px, py]; }
      }
    }
  }
  return null;
}
export function drawTeam(g, fx, team, t, props = [], overhead) {
  const live = team.filter(s => !s.out).sort((a, b) => a.y - b.y);
  const blocks = [...props];
  for (const s of live) {
    const { x, y, lift = 0, size = 42 } = s;
    const feet = y - lift, margin = s.dash || lift ? 5 : 2;
    blocks.push({ x, y: feet - size / 2, w: size / 2 + 3, h: size / 2 + margin });
    oval(g, x, y, 17, 5, '#16102C57');
    oval(g, x, y, 15, 4, null, seatColor(s.p), 1.8);
    if (s.dash || s.boost > 0) {
      for (let k = -1; k <= 1; k++) {
        const dx = s.face.x, dy = s.face.y, len = k ? 33 : 46;
        line(g, k ? seatColor(s.p) : '#FFFFFF', 3, x - dx * len - dy * k * 8, feet - 13 - dy * len + dx * k * 8, x, feet - 13);
      }
    }
  }
  for (const s of live) {
    const { x, y, lift = 0, size = 42 } = s;
    // The juice sprite path calls outlineSprite with the real seat, not the compact player index.
    fx.drawSprite(g, s.p, x, y - lift, { size, flip: s.face.x < 0,
      hurt: s.stun > 0 || s.hurt, action: s.dash || s.charge, air: lift > 0,
      moving: s.move, north: s.face.y < 0, step: t * 10 });
    if (s.stun) for (const sign of [-1, 1]) star(g, x + sign * 16, y - size + 4 + Math.sin(15 * t) * 3, 5, '#FFDF42', 5, 0.5);
  }
  if (overhead) overhead(blocks);
  for (const s of live) {
    const { x, y, size = 42, lift = 0 } = s;
    const slot = openSlot(x, y - lift - size - 12, 12, 6, blocks);
    if (!slot) continue;
    const [tx, ty] = slot, c = seatColor(s.p);
    pill(g, tx - 11, ty - 6, 22, 12, { top: '#222052', bottom: '#100F2F', border: c, lineWidth: 1.5 });
    label(g, `P${seatOf(s.p) + 1}`, tx, ty + 0.5, 9, c, null);
  }
}

export function scoreStrip(g, team, t) {
  for (const [i, s] of team.entries()) {
    const x = 412 + 60 * i, color = seatColor(s.p);
    pill(g, x - 22, 4, 46, 20, { border: color, top: '#37376A', bottom: '#100B2B' });
    label(g, seatOf(s.p) + 1, x - 12, 15, 10, color, null);
    label(g, s.score, x + 7, 14, 14);
    if (s.deltaUntil > t) label(g, s.delta, x, 40 - 5 * (1 - (s.deltaUntil - t) / 0.65), 13, s.delta.startsWith('-') ? '#FF9E96' : '#FFF1A0');
    if (s.combo > 1 && t < s.until) label(g, `×${s.combo}`, x, 54, 12, '#FFF098');
  }
}
export function award(s, delta, time) {
  s.score = Math.max(0, s.score + delta);
  s.delta = delta > 0 ? `+${delta}` : String(delta);
  s.deltaUntil = time + 0.65;
}

// Fixed-step gameplay, buffered human input and hit-stop debt are owned by
// lib-a. Keep callbacks rule-only; rendering never feeds data into update.
export function arena(ctx, fx, seconds, options) {
  const flow = createFlow(ctx, fx, seconds, options);
  return {
    update: flow.update,
    draw(g) {
      const t = flow.st.playT;
      if (ctx.bg) g.drawImage(ctx.bg, 0, 0, 640, 360);
      else polygon(g, [[0, 0], [640, 0], [640, 360], [0, 360]], gradient(g, 0, 0, 0, 360, '#70AEEB', '#DEECFF', '#7071AB'));
      if (flow.carding) { drawFinish(g, fx, flow, ctx.players, options.summary?.() || options.title); return; }
      // 실제 좌석이 없는 관전자도 공유 화면으로 돌아간다. 개인 시점은
      // 공유 레인 좌표에 쌓인 입자 대신 각 카메라 안에서 효과를 그린다.
      const seat = ctx.viewerSeat;
      const viewer = seat == null ? null : options.roster?.find(s => seatOf(s.p) === seat);
      fx.beginWorld(g);
      options.draw(g, t, flow, viewer);
      fx.endWorld(g);
      if (!viewer) fx.drawOverlay(g);
      drawHud(g, options.title, fx, flow);
      options.hud?.(g, t, flow, viewer);
      if (flow.st.phase === 'count' || (flow.playing && t < 0.38)) {
        const personal = typeof options.personalLayout === 'function' ? options.personalLayout(viewer) : options.personalLayout;
        const [numX, numY, y = 31] = viewer && personal || options.layout;
        const hint = viewer ? options.personalHint || options.hint.replace(/\bA\b/g, 'C') : options.hint;
        countdown(g, flow.st.countT + t, 1.8, hint, { y, numX, numY, numSize: 38, w: 410 });
      }
    },
    dispose() {},
  };
}

// Small seat tabs are shared with the other two air games; use actual
// seat numbers, not compact indices (a local seat may be turned off).
export function seatTab(g, p, x, y) {
  const c = seatColor(p);
  pill(g, x - 12, y - 7, 24, 14, { top: '#29244B', bottom: '#0F0F30', border: c, lineWidth: 1.5 });
  label(g, `P${seatOf(p) + 1}`, x, y, 10, c, null);
}

// 제목과 첫 초상화 사이의 전용 칸. 오른쪽은 키 안내에 남겨 둔다.
export function viewerTag(g, p) {
  pill(g, 107, 4, 72, 20, { border: seatColor(p), gloss: false });
  label(g, `P${seatOf(p) + 1} · YOU`, 143, 14, 12, seatColor(p));
}

const PLAY = 12, NIB = 232, SEAL = 316;
const RINGS = [50, 80], RIM = [...RINGS, 100];
const onBeat = age => age >= 0.125 && age <= 0.2 + 1e-8;
const guideY = fraction => NIB + (SEAL - NIB) * fraction;
const fever = (s, t) => s.chain >= 5 && t - s.click < 0.22;

// The lacquered barrel stays fixed. Only the spring, the button and the
// graphite feed move, so the tip is a stable ruler against the other seats.
function stylus(g, fx, s, t, shatter, close = false) {
  const x = s.x, c = seatColor(s.p), hot = fever(s, t), age = t - s.click;
  const press = Math.max(0, 1 - age * 11), jump = Math.sin(Math.PI * clamp((age - 0.04) / 0.16, 0, 1));
  const cap = 154 + 8 * press, feet = cap - 2 - jump * 13;
  const tip = guideY(s.score / 100), done = s.score === 100;
  const metal = gradient(g, x - 23, 0, x + 23, 0, '#8D4619', '#FFD751', '#FFF6C7', '#F7AF23', '#A05017');
  const enamel = gradient(g, x - 22, 0, x + 22, 0, '#201843', c, '#FFF9ED', c, c, '#342251');
  const band = (y, w, h, paint) => {
    line(g, '#281732', w + 3, x, y - 1, x, y + h + 1);
    line(g, paint, w, x, y, x, y + h);
    oval(g, x, y, w / 2, 3.5, paint, '#FFF1B1');
    oval(g, x, y + h, w / 2, 3, paint, '#472031');
  };
  g.save(); g.lineCap = 'butt';
  oval(g, x, SEAL + 3, 45, 7, '#25103673');
  for (const side of [-1, 1]) {
    line(g, '#54335285', 3, x + side * 16, NIB, x + side * 16, SEAL);
    line(g, '#FFE9A5', 1, x + side * 16, NIB, x + side * 16, SEAL);
  }
  for (const k of RIM) {
    const y = guideY(k / 100), w = k === 100 ? 31 : 20;
    if (k === 100 && done) continue;
    if (s.ring === k && age <= 0.2) halo(g, x, y, 45, '#FFF042', onBeat(age) ? 1 : 0.45);
    oval(g, x, y, w, 6, '#2A132EBF', '#632E10', 5);
    oval(g, x, y - 1, w, 6, null, tip >= y ? '#FFFAAA' : '#FFBE33', 3);
  }
  if (tip > NIB) {
    line(g, '#110F25', 12, x, NIB - 5, x, tip);
    line(g, '#545575', 7, x, NIB - 4, x, tip - 1);
    line(g, '#C3D4F6', 2, x - 2, NIB - 4, x - 2, tip - 1);
    oval(g, x, tip, 6, 2.5, '#17172B', '#867F97');
  }
  for (const k of RIM) {
    const y = guideY(k / 100), w = k === 100 ? 31 : 20, reached = tip >= y;
    if (done && k === 100) continue;
    line(g, '#7D3F13', 5, x - w, y, x - w * 0.62, y + 4, x, y + 6, x + w * 0.62, y + 4, x + w, y);
    line(g, reached ? '#FFFCA3' : '#FFB526', 3, x - w, y - 1, x - w * 0.62, y + 3, x, y + 5, x + w * 0.62, y + 3, x + w, y - 1);
    if (reached) star(g, x + w, y, 5, '#FFFFCF');
  }
  const nextRing = RINGS.find(k => s.score < k && k - s.score <= 9);
  if (nextRing || (s.ring && age <= 0.2)) {
    const ring = s.ring || nextRing, y = guideY(ring / 100);
    const flash = s.ring && onBeat(age);
    const width = s.ring ? 33 - 60 * age : 33 + (ring - s.score) * 1.6;
    oval(g, x, y, width, 10, null, flash ? '#FFFFFF' : '#FFDD54', 3);
    label(g, flash ? (close ? 'C' : 'A') : `${ring}`, x, y, 13, '#FFF7A4');
  } else if (t < s.bonusUntil) label(g, '+6%', x, NIB + 13, 16, '#FFFA79');
  if (done) {
    for (let i = 0; i < 16; i++) {
      const u = shatter, a = i * 2.4, dx = Math.cos(a) * (17 + 43 * u), dy = u * (115 * u - 90 - 51 * Math.sin(a));
      star(g, x + dx, SEAL + dy, 6 - 3 * u, ['#FFED79', '#FFFDF5', '#24203D', c][i % 4], 3, 0.45);
    }
  }
  if (hot) {
    halo(g, x, 160, 63, '#FF6000', 0.8, 74);
    for (const side of [-1, 1]) for (let i = 0; i < 3; i++) {
      const dx = x + side * (23 + 6 * i), y = 190 - i * 7;
      const h = 54 - 10 * i + Math.sin(t * 38 + i * 2) * 7;
      polygon(g, [[dx, y], [dx - 9, y - 17], [dx + 6 * side, y - h], [dx + 9, y - 16]], '#FF681A');
      polygon(g, [[dx, y], [dx - 6, y - 14], [dx, y - h * 0.72], [dx + 6, y - 14]], '#FFED4C');
    }
  }
  band(cap, 32, 20 - press * 8, enamel);
  band(cap - 1, 45 + 4 * press, 7, metal);
  oval(g, x, cap - 2, 19, 4, c, '#FFFCDF');
  band(175, 45, 23, enamel);
  band(173, 51, 6, metal);
  for (const side of [-1, 1]) {
    const dx = x + side * 20;
    line(g, '#44294F', 3, dx, 180, dx, 199);
    line(g, '#FFE389', 1.5, dx + 1, 180, dx + 1, 199);
  }
  polygon(g, [[x - 21, 205], [x + 21, 205], [x + 6, 228], [x - 6, 228]], metal);
  band(198, 48, 7, metal);
  band(225, 15, 7, metal);
  for (const dy of [0, 4, 8]) line(g, '#684027', 1.5, x - 16 + dy / 2, 210 + dy, x + 16 - dy / 2, 210 + dy);
  oval(g, x, 187, 14, 13, '#281B45', '#FEE188', 2);
  star(g, x, 187, 11, c); star(g, x, 187, 6, '#FFFFFF');
  if (hot) label(g, 'FEVER', x, 188, 13, '#FFF98B', '#891C1A');
  fx.drawSprite(g, s.p, x, feet, { size: 42, action: hot || press > 0, air: jump > 0.2 });
  seatTab(g, s.p, x, Math.round(feet) - 55);
  if (close) {
    if (s.score && !s.ring && !nextRing) {
      halo(g, x, tip, 19, '#FFF896', 0.82);
      star(g, x - 3, tip, 6 + 4 * press, '#FFFCEE');
    }
    for (const side of [-1, 1]) {
      const burst = clamp(age * 7, 0, 1);
      if (burst < 1) for (let i = 0; i < 3; i++) {
        const dx = side * (24 + burst * (12 + i * 7)), dy = cap + (i - 1) * burst * 25;
        star(g, x + dx, dy, (1 - burst) * 6, i === 1 ? c : '#FFFA9B');
      }
    }
    g.restore(); return;
  }
  pill(g, x - 55, 328, 110, 24, { border: c, lineWidth: 2 });
  if (s.score) {
    const w = Math.max(1, s.score);
    line(g, hot ? '#FC8020' : c, 13, x - 50, 340, x - 50 + w, 340);
    line(g, '#FFFFFF99', 2, x - 50, 335, x - 50 + w, 335);
  }
  label(g, `${s.score}%`, x, 341, 16);
  g.restore();
}

// 공용 책상은 960px. 공유 화면은 기존 구도에 맞춰 중심 간격만 좁히고,
// 개인 화면은 맨 끝 좌석에서도 이웃의 버튼과 발이 보이도록 화면 경계를 고정한다.
const zoom = 1.32, worldW = 960, spacing = 220;
const overviewX = s => 320 + (s.x - worldW / 2) * 0.7;
const cameraX = s => clamp(s.x, 320 / zoom, worldW - 320 / zoom);
function desk(g, fx, team, viewer, t, shatter) {
  if (!viewer) {
    for (const s of team) stylus(g, fx, { ...s, x: overviewX(s) }, t, shatter);
    return;
  }
  const age = t - viewer.click + shatter * 0.6;
  const eased = viewer.score - viewer.stroke * Math.max(0, 1 - age * 8) ** 2;
  const tip = guideY(eased / 100);
  g.save();
  g.translate(320, -44 - (tip - NIB) * 0.31);
  g.scale(zoom, zoom); g.translate(-cameraX(viewer), 0);
  for (const s of team) {
    if (s === viewer) halo(g, s.x, 202, 102, '#FFF3AE', 0.62);
    stylus(g, fx, s, t, shatter, true);
  }
  g.restore();
}

function standings(g, team, viewer) {
  const x = 320 + (viewer.x - cameraX(viewer) + (viewer.x > worldW / 2 ? -1 : 1) * spacing / 2) * zoom;
  for (const [i, s] of team.entries()) {
    const y = 156 + i * 28, c = seatColor(s.p);
    pill(g, x - 59, y - 11, 118, 22, { border: c, lineWidth: s === viewer ? 2.5 : 1 });
    label(g, `P${seatOf(s.p) + 1}`, x - 43, y, 12, c, null);
    line(g, '#100E32', 9, x - 29, y, x + 14, y);
    if (s.score) line(g, c, 8, x - 29, y, x - 29 + s.score * 0.43, y);
    label(g, `${s.score}%`, x + 35, y, 12, s === viewer ? '#FFF492' : '#FFF', null);
  }
}

export default {
  id: 'token-rush', title: 'Lead Out!', kind: '4way', durationSec: PLAY + 4,
  rules: 'Pop the seal first! Five quick taps ignite Fever. Tap on the gold flash for +6%. Too early breaks Fever.',
  controls: 'A: Mash • ↑ or ↓ also pumps',
  create(ctx) {
    const fx = makeJuice(ctx);
    const team = ctx.players.map((p, i) => ({ p, x: worldW / 2 + (i - (ctx.players.length - 1) / 2) * spacing,
      score: 0, chain: 0, click: -1, ring: 0, bonusUntil: 0, stroke: 0,
      next: ctx.rng() * 0.16, pace: 0.11 + ctx.rng() ** 2 * 0.05 }));
    return arena(ctx, fx, PLAY, {
      roster: team, personalLayout: v => [team.length === 4 && v === team[3] ? 62 : 116, 106], personalHint: 'Mash Click / C • Time the gold flash for +6%!',
      title: 'Lead Out!', hint: 'Mash A or ↑ ↓ • Time the gold flash for +6%!',
      layout: [team.length % 2 ? 397 : 320, 210, 32],
      step(h, humans, flow) {
        const t = flow.st.playT;
        for (const [i, s] of team.entries()) {
          const key = humans[i]?.pressed;
          if (key ? !(key.a || key.up || key.down) : t < s.next) continue;
          const interval = t - s.click, bonus = s.ring && onBeat(interval);
          if (interval < 0.1 - 1e-8) continue;
          // 불빛이 켜지기 한 틱 전이면 연속 입력만 유지하고 금색 보너스는 주지 않는다.
          const keepFever = !s.ring || onBeat(interval) || onBeat(interval + h);
          s.chain = interval <= 0.21 && keepFever ? s.chain + 1 : 1;
          s.click = t;
          const prev = s.score, x = overviewX(s);
          s.score = Math.min(100, prev + (fever(s, t) ? 3 : 2) + (bonus ? 6 : 0));
          s.stroke = s.score - prev;
          s.ring = RINGS.find(k => prev < k && s.score >= k) ?? 0;
          if (bonus) s.bonusUntil = t + 0.38;
          if (!key) {
            const cadence = clamp(s.pace + (ctx.rng() - 0.5) * 0.035, 0.11, 0.16);
            s.next = s.ring ? t + 0.13 : s.next + cadence;
          }
          fx.squash(s.p.id, 'land');
          fx.burst(x, 154, seatColor(s.p), 3);
          if (s.score === 100) {
            fx.shake(0.38); fx.sfx('hit', s.p.id);
            for (const c of ['#FFF9AE', '#FFAE29', seatColor(s.p)]) fx.burst(x, SEAL, c, 18);
          } else if (s.chain === 5 || bonus || s.ring) {
            fx.sfx('bonus', 'gate'); fx.burst(x, guideY(s.score / 100), '#FFEE81', 10);
          } else fx.sfx('tick', 'plunger');
        }
        // Resolve the whole tick first: simultaneous seal breaks are ties.
        if (team.some(s => s.score === 100)) flow.finish();
      },
      result: () => rankBy(ctx.players, i => team[i].score),
      summary: () => `Graphite • ${Math.max(...team.map(s => s.score))}%`,
      hud(g, t, flow, viewer) {
        label(g, viewer ? 'MASH  CLICK / C  /  ↑ ↓' : 'MASH  A   /   ↑ ↓', 543, 14, 13, '#FFED9A');
        if (viewer) {
          standings(g, team, viewer);
          viewerTag(g, viewer.p);
        }
      },
      draw(g, t, flow, viewer) {
        const shatter = flow.st.slowT / 0.6;
        desk(g, fx, team, viewer, t, shatter);
      },
    });
  },
};

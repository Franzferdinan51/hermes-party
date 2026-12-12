// Shared 4-way arena primitives live with Lead Out!: the six games have no
// additional loader or global state. Coordinates are logical foot positions.
import { createFlow, makeJuice, rankBy, seatOf, drawHud, drawFinish } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { countdown } from './lib-fx/olympus.mjs';
import { card, gradient, polygon, halo, pill, text } from '../ui/draw.mjs';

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
      frame: lift || s.dash ? 3 : s.move ? 1 + (Math.floor(t * 10) % 2) : 0 });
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
        const [numX, numY, y = 31] = viewer && options.personalLayout || options.layout;
        const hint = viewer && options.personalHint || options.hint;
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

const PLAY = 12, NIB = 232, SEAL = 316;
const guideY = fraction => NIB + (SEAL - NIB) * fraction;
const fever = (s, t) => s.chain >= 5 && t - s.click < 0.22;

// The lacquered barrel stays fixed. Only the spring, the button and the
// graphite feed move, so the tip is a stable ruler against the other seats.
function stylus(g, fx, s, t, shatter, close = false) {
  const x = s.x, c = seatColor(s.p), hot = fever(s, t), age = t - s.click;
  const press = Math.max(0, 1 - age * 11), jump = Math.sin(Math.PI * clamp((age - 0.04) / 0.16, 0, 1));
  const cap = 128 + 8 * press, feet = cap - 2 - jump * 13;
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
  for (const k of [1, 2, 3, 4]) {
    const y = guideY(k / 4);
    if (k === 4 && done) continue;
    oval(g, x, y, k === 4 ? 31 : 20, 6, '#2A132EBF', '#632E10', 5);
    oval(g, x, y - 1, k === 4 ? 31 : 20, 6, null, tip >= y ? '#FFFAAA' : '#FFBE33', 3);
  }
  if (tip > NIB) {
    line(g, '#110F25', 12, x, NIB - 5, x, tip);
    line(g, '#545575', 7, x, NIB - 4, x, tip - 1);
    line(g, '#C3D4F6', 2, x - 2, NIB - 4, x - 2, tip - 1);
    oval(g, x, tip, 6, 2.5, '#17172B', '#867F97');
  }
  for (const k of [1, 2, 3, 4]) {
    const y = guideY(k / 4), w = k === 4 ? 31 : 20, reached = tip >= y;
    if (done && k === 4) continue;
    line(g, '#7D3F13', 5, x - w, y, x - w * 0.62, y + 4, x, y + 6, x + w * 0.62, y + 4, x + w, y);
    line(g, reached ? '#FFFCA3' : '#FFB526', 3, x - w, y - 1, x - w * 0.62, y + 3, x, y + 5, x + w * 0.62, y + 3, x + w, y - 1);
    if (reached) star(g, x + w, y, 5, '#FFFFCF');
  }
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
  band(149, 45, 49, enamel);
  band(147, 51, 6, metal);
  for (const side of [-1, 1]) {
    const dx = x + side * 20;
    line(g, '#44294F', 3, dx, 155, dx, 199);
    line(g, '#FFE389', 1.5, dx + 1, 155, dx + 1, 199);
  }
  polygon(g, [[x - 21, 205], [x + 21, 205], [x + 6, 228], [x - 6, 228]], metal);
  band(198, 48, 7, metal);
  band(225, 15, 7, metal);
  for (const dy of [0, 4, 8]) line(g, '#684027', 1.5, x - 16 + dy / 2, 210 + dy, x + 16 - dy / 2, 210 + dy);
  oval(g, x, 175, 16, 17, '#281B45', '#FEE188', 2);
  star(g, x, 175, 13, c); star(g, x, 175, 7, '#FFFFFF');
  if (hot) label(g, 'FEVER', x, 176, 13, '#FFF98B', '#891C1A');
  fx.drawSprite(g, s.p, x, feet, { size: 42, frame: jump > 0.2 ? 3 : 0 });
  if (close) {
    if (s.score) {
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
  seatTab(g, s.p, x, Math.round(feet) - 55);
  pill(g, x - 55, 328, 110, 24, { border: c, lineWidth: 2 });
  if (s.score) {
    const w = Math.max(1, s.score);
    line(g, hot ? '#FC8020' : c, 13, x - 50, 340, x - 50 + w, 340);
    line(g, '#FFFFFF99', 2, x - 50, 335, x - 50 + w, 335);
  }
  label(g, `${s.score}%`, x, 341, 16);
  g.restore();
}

// 마지막 한 획만 시간으로 보간한다. 그리기 간격과 무관하게 같은 시각에
// 같은 구도를 얻고, 피버 중에도 버튼과 심 끝을 화면 안에 남긴다.
function followLead(g, fx, s, t, shatter, bg) {
  const age = t - s.click + shatter * 0.6, hot = fever(s, t);
  const recoil = Math.max(0, 1 - age * 9), stroke = hot ? 3 : 2;
  const p = clamp((s.score - stroke * recoil ** 2) / 100, 0, 1);
  const pulse = hot ? clamp((s.chain - 4) / 3, 0, 1) * clamp((0.22 - age) * 9, 0, 1) : 0;
  const zoom = 1.58 - 0.40 * p + 0.04 * pulse;
  const x = 288 + recoil * Math.sin(age * 105) * 5, tipY = 317 + 13 * p + recoil * 4;
  if (bg) g.drawImage(bg, -64, -64 * p, 768, 432);
  halo(g, x, 205, 161, hot ? '#FFB23C' : '#FFF5BC', 0.61);
  g.save(); g.translate(x, tipY); g.scale(zoom, zoom); g.translate(-s.x, -guideY(p));
  stylus(g, fx, s, t, shatter, true);
  g.restore();
  // 25%마다 만나는 고리와 같은 속도로 움직이는 눈금.
  for (let k = 0; k <= 20; k++) {
    const y = tipY + (guideY(k / 20) - guideY(p)) * zoom;
    if (y > 356) break;
    line(g, k % 5 ? '#FFF7DA' : '#FFE467', k % 5 ? 1 : 3, 369, y, k % 5 ? 376 : 386, y);
    if (k && !(k % 5)) label(g, `${k * 5}`, 406, y, 12, '#FFF4A0');
  }
  polygon(g, [[366, tipY], [356, tipY - 5], [356, tipY + 5]], '#FFF9A8');
}

function standings(g, team, viewer, t) {
  const accent = seatColor(viewer.p), hot = fever(viewer, t);
  pill(g, 28, 85, 130, 32, { border: accent, lineWidth: 2 });
  label(g, `P${seatOf(viewer.p) + 1}  •  YOU`, 93, 102, 16, accent, null);
  label(g, `${viewer.score}%`, 93, 148, 37, hot ? '#FFF287' : '#FFF');
  if (viewer.chain && t - viewer.click < 0.22) {
    label(g, `${viewer.chain} TAP${viewer.chain === 1 ? '' : 'S'}`, 93, 257, 18, hot ? '#FFF494' : '#FFF');
  }
  card(g, 445, 75, 182, 252, { r: 19, border: '#D0C6FF', top: '#32306E', bottom: '#0E1032', rivets: true });
  label(g, 'RACE', 536, 95, 14, '#FFE489');
  for (const [i, s] of team.entries()) {
    const x = 536 + (i - (team.length - 1) / 2) * 42, y = 131 + s.score * 1.48;
    const c = seatColor(s.p);
    if (s === viewer) pill(g, x - 17, 106, 34, 19, { border: c, lineWidth: 2 });
    label(g, `P${seatOf(s.p) + 1}`, x, 116, 12, c, null);
    line(g, '#080A24', 20, x, 130, x, 281);
    if (s.score) {
      line(g, gradient(g, x - 8, 0, x + 8, 0, c, '#FFFCED', c), 16, x, 131, x, y);
      line(g, '#FFFFB1', 2, x - 10, y, x + 10, y);
    }
    for (let k = 1; k <= 4; k++) line(g, '#FFF7D683', 1, x - 12, 131 + k * 37, x + 12, 131 + k * 37);
    label(g, `${s.score}%`, x, 301, 13, s === viewer ? '#FFF492' : '#FFF', null);
  }
}

export default {
  id: 'token-rush', title: 'Lead Out!', kind: '4way', durationSec: PLAY + 4,
  rules: 'Pop the seal first! Feed graphite through the gold rings. Five quick taps ignite Fever for a longer stroke.',
  controls: 'A: Mash • ↑ or ↓ also pumps',
  create(ctx) {
    const fx = makeJuice(ctx);
    const team = ctx.players.map((p, i) => ({ p, x: 320 + (i - (ctx.players.length - 1) / 2) * 154,
      score: 0, chain: 0, click: -1, next: ctx.rng() * 0.18, pace: 0.155 + ctx.rng() * 0.065 }));
    return arena(ctx, fx, PLAY, {
      roster: team, personalLayout: [93, 204], personalHint: 'Mash Click / A or ↑ ↓  •  Five quick taps ignite Fever!',
      title: 'Lead Out!', hint: 'Mash A or ↑ ↓  •  Five fast clicks ignite Fever!',
      layout: [team.length % 2 ? 397 : 320, 210, 32],
      step(h, humans, flow) {
        const t = flow.st.playT;
        for (const [i, s] of team.entries()) {
          const key = humans[i]?.pressed;
          if (key ? !(key.a || key.up || key.down) : t < s.next) continue;
          if (!key) s.next = t + (s.pace + (ctx.rng() - 0.5) * 0.09) / flow.tempo;
          s.chain = t - s.click <= 0.21 ? s.chain + 1 : 1;
          s.click = t;
          const prev = s.score;
          s.score = Math.min(100, prev + (fever(s, t) ? 3 : 2));
          fx.squash(s.p.id, 'land');
          fx.burst(s.x, 130, seatColor(s.p), 3);
          if (s.score === 100) {
            fx.shake(0.38); fx.sfx('hit', s.p.id);
            for (const c of ['#FFF9AE', '#FFAE29', seatColor(s.p)]) fx.burst(s.x, SEAL, c, 18);
          } else if (s.chain === 5 || Math.floor(prev / 25) < Math.floor(s.score / 25)) {
            fx.sfx('bonus', 'gate'); fx.burst(s.x, guideY(s.score / 100), '#FFEE81', 10);
          } else fx.sfx('tick', 'plunger');
        }
        // Resolve the whole tick first: simultaneous seal breaks are ties.
        if (team.some(s => s.score === 100)) flow.finish();
      },
      result: () => rankBy(ctx.players, i => team[i].score),
      summary: () => `Graphite • ${Math.max(...team.map(s => s.score))}%`,
      hud(g, t, flow, viewer) {
        label(g, viewer ? 'MASH  CLICK / A  /  ↑ ↓' : 'MASH  A   /   ↑ ↓', 543, 14, 13, '#FFED9A');
        if (viewer) standings(g, team, viewer, t);
      },
      draw(g, t, flow, viewer) {
        const shatter = flow.st.slowT / 0.6;
        if (viewer) return followLead(g, fx, viewer, t, shatter, ctx.bg);
        for (const s of team) stylus(g, fx, s, t, shatter);
      },
    });
  },
};

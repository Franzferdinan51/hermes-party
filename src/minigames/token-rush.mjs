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

// ---------------------------------------------------------------- Lead Out!
// 제한시간 동안 계속 연타해 샤프심을 가장 길게 뽑은 사람이 이긴다. 길이(mm)에는 상한이 없다.
// 2 mm/탭, Fever(다섯 번 연속 빠른 탭) 3 mm/탭, MARK mm마다 금색 플래시가 켜지고 한 박자
// 쉬고 그 박자에 누르면 +6 mm. 플래시보다 먼저 누르면 Fever가 끊긴다.
const PLAY = 12, MARK = 20;
// CPU 케이던스(초/탭)와 플래시를 박자에 맞출 확률. 좌석마다 rng로 범위 안에서 고른다.
const CPU_PACE = [0.12, 0.05], CPU_SKILL = [0.35, 0.5];
// 가로 레인: 캐릭터(HERO) → 샤프 → 촉(NIB)에서 오른쪽으로 심이 나온다. REACH를 넘으면 축척이 줄어든다.
const HERO = 50, NIB = 172, REACH = 548, K0 = 3.2, PLATE = 562;
const MARBLE = '#F2EEE4', STONE = '#D8D0C0', NAVY = '#171740', DEEP = '#0D0D24', PERI = '#8585F9', LILAC = '#B2B2FF';
const BRONZE = '#A86F3B', BRONZE_DK = '#5A361B', FLASH = '#F5C842', CROWN = '#F5C842', HOT = '#FF9E96';
const onBeat = age => age >= 0.125 && age <= 0.2 + 1e-8;
const fever = (s, t) => s.chain >= 5 && t - s.click < 0.22;
const laneGap = n => n > 1 ? Math.min(80, 180 / (n - 1)) : 0;
const laneY = (i, n) => Math.round(190 + (i - (n - 1) / 2) * laneGap(n));
const fitK = len => Math.min(K0, (REACH - NIB) / Math.max(1, len * 1.05));
const easeOut = u => 1 - (1 - clamp(u, 0, 1)) ** 3;
const box = (g, x, y, w, h, paint) => polygon(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], paint);

// 레인마다 깔린 대리석 자. 10 mm마다 청동 눈금, 50 mm마다 긴 눈금.
function laneRuler(g, y, k) {
  box(g, NIB - 2, y + 3, REACH - NIB + 10, 9, '#0D0D2440');
  box(g, NIB - 2, y - 6, REACH - NIB + 8, 13, gradient(g, 0, y - 6, 0, y + 7, '#FFFDF6', MARBLE, STONE));
  line(g, BRONZE, 1, NIB - 2, y - 6.5, REACH + 6, y - 6.5);
  line(g, BRONZE_DK, 1, NIB - 2, y + 7.5, REACH + 6, y + 7.5);
  const top = (REACH + 4 - NIB) / k;
  for (let m = 10; m <= top; m += 10) {
    const x = NIB + m * k, big = m % 50 === 0;
    line(g, big ? BRONZE_DK : BRONZE, big ? 1.5 : 1, x, y + 7, x, y + (big ? 1 : 4));
  }
}

// 아래쪽 공용 자: 그리스 뇌문 띠와 숫자. 축척이 줄면 숫자 간격을 50 → 100 → 200으로 넓힌다.
function masterRuler(g, k, top, bottom) {
  const y = 318, step = 50 * k >= 34 ? 50 : 100 * k >= 34 ? 100 : 200;
  const max = (REACH + 4 - NIB) / k;
  for (let m = step; m <= max; m += step) {
    const x = NIB + m * k;
    g.save(); g.globalAlpha *= 0.55; g.setLineDash?.([2, 4]);
    line(g, NAVY, 1, x, top, x, bottom);
    g.restore();
  }
  box(g, NIB - 10, y - 9, REACH - NIB + 26, 28, '#0D0D2459');
  box(g, NIB - 12, y - 11, REACH - NIB + 26, 28, gradient(g, 0, y - 11, 0, y + 17, '#FFFDF6', MARBLE, STONE));
  line(g, BRONZE, 1.5, NIB - 12, y - 11, REACH + 14, y - 11);
  line(g, BRONZE_DK, 2, NIB - 12, y + 17, REACH + 14, y + 17);
  g.save(); g.lineCap = 'butt'; g.lineJoin = 'miter';
  line(g, BRONZE, 1.2, NIB - 10, y + 14, REACH + 12, y + 14);
  for (let x = NIB - 10; x + 10 <= REACH + 12; x += 11) {
    line(g, BRONZE, 1.2, x, y + 14, x, y + 6, x + 8, y + 6, x + 8, y + 11, x + 4, y + 11, x + 4, y + 9);
  }
  for (let m = 0; m <= max; m += 10) {
    const x = NIB + m * k, big = m % step === 0;
    line(g, big ? BRONZE_DK : BRONZE, big ? 1.5 : 1, x, y - 11, x, y - (big ? 5 : 8));
    if (big) label(g, m, x, y, 9, '#1C1C44', null);
  }
  g.restore();
  label(g, 'mm', NIB - 24, y + 1, 9, MARBLE, NAVY);
}

// 남색 에나멜 샤프. 뒤쪽 노크 버튼이 눌리고, 몸통 뒤에는 헤르메스의 날개 장식이 달려 있다.
function pencil(g, y, press, c, hot) {
  const back = 78 + 3 * press;
  box(g, 84, y + 6, NIB - 86, 3, '#0D0D2440');
  box(g, back, y - 4, 11, 8, gradient(g, 0, y - 4, 0, y + 4, '#FFFFFF', '#C9CCE0', '#6F7499'));
  line(g, DEEP, 1, back, y - 4, back, y + 4);
  for (const [dx, dy] of [[8, 4], [4, 2], [0, 0]]) {
    const pts = [[91 + dx, y - 6], [82 + dx, y - 16 + dy], [89 + dx, y - 14 + dy], [99 + dx, y - 6]];
    polygon(g, pts, MARBLE);
    line(g, PERI, 1, ...pts.flat());
  }
  box(g, 88, y - 7, 62, 14, gradient(g, 0, y - 7, 0, y + 7, '#4A4AA8', NAVY, DEEP));
  line(g, '#6C6CD0', 1, 88, y - 4.5, 150, y - 4.5);
  box(g, 92, y - 7, 5, 14, c);
  for (let x = 129; x <= 146; x += 4) line(g, hot ? LILAC : PERI, 1.5, x, y - 6, x, y + 6);
  polygon(g, [[150, y - 7], [165, y - 2.5], [165, y + 2.5], [150, y + 7]], gradient(g, 0, y - 7, 0, y + 7, '#EEF0FA', '#A9AECB', '#62678C'));
  box(g, 165, y - 1.5, NIB - 165, 3, '#9CA1C4');
}

// 흑연 심. 탭 직후 0.1초 동안 쭉 밀려 나오고 Fever 때는 lilac 기운이 감싼다.
function graphite(g, y, x1, hot, rush) {
  if (x1 <= NIB + 0.5) return;
  if (hot) line(g, '#B2B2FF73', 9, NIB, y, x1 + 3, y);
  if (rush > 0) for (const dy of [-5, 5]) line(g, '#FFFFFFB3', 1, x1 - 30 * rush, y + dy, x1 - 6, y + dy);
  line(g, '#15162A', 5, NIB, y, x1, y);
  line(g, '#4B4F6B', 3, NIB, y - 0.5, x1, y - 0.5);
  line(g, '#A9B0D6', 1, NIB, y - 1.5, x1 - 1, y - 1.5);
  polygon(g, [[x1, y - 2.5], [x1 + 3, y - 0.8], [x1 + 3, y + 0.8], [x1, y + 2.5]], '#15162A');
}

function crown(g, x, y) {
  polygon(g, [[x - 6, y], [x - 7, y - 7], [x - 3, y - 3], [x, y - 8], [x + 3, y - 3], [x + 7, y - 7], [x + 6, y]], CROWN);
  line(g, '#8A6A14', 1, x - 6, y, x + 6, y);
}

// view: { k, t, viewer, key, cmp: null | { u, card, max, top } }
function lane(g, fx, s, y, view, leaders) {
  const { t, k, cmp, viewer } = view, c = seatColor(s.p), age = t - s.click;
  const hot = !cmp && fever(s, t), press = cmp ? 0 : Math.max(0, 1 - age * 11);
  const pop = cmp ? 0 : Math.max(0, 1 - age * 10) ** 2;
  const shown = cmp ? s.score : s.score - s.stroke * pop;
  const tip = NIB + shown * k, win = leaders.has(s);
  if (viewer === s) {
    box(g, 4, y - 30, 632, 54, '#8585F92E');
    line(g, LILAC, 1, 4, y - 30, 636, y - 30); line(g, LILAC, 1, 4, y + 24, 636, y + 24);
  }
  if (cmp?.card && win) box(g, 4, y - 30, 632, 54, gradient(g, 0, 0, 640, 0, '#8585F900', '#8585F966', '#FFFFFF66'));
  laneRuler(g, y, k);
  if (hot) halo(g, 120, y, 50, PERI, 0.55, 18);
  pencil(g, y, press, c, hot);
  graphite(g, y, tip, hot, pop);
  if (shown > 0 && win && (!cmp || cmp.u >= 1)) {
    const tw = Math.sin(t * 9) * 1.5;
    star(g, tip + 5, y, (cmp?.card ? 8 : 5) + tw, '#FFFFFF');
    star(g, tip + 5, y, 2.5, LILAC);
  }
  // 금색 플래시: 눈금을 넘긴 직후 링이 줄어들다가 한 박자 뒤에 번쩍인다.
  if (!cmp && s.ring && age <= 0.2) {
    const on = onBeat(age), x = Math.min(tip, REACH + 2);
    if (on) halo(g, x, y, 26, FLASH, 0.9);
    oval(g, x, y, on ? 11 : 11 + 80 * (0.125 - age), on ? 11 : 11 + 80 * (0.125 - age), null, on ? '#FFFFFF' : FLASH, 2.5);
    label(g, on ? view.key : `${s.ring}`, x, y - 17, 11, on ? '#FFFFFF' : MARBLE);
  } else if (!cmp && t < s.bonusUntil) label(g, '+6', Math.min(tip, REACH), y - 17, 13, '#FFFFFF', NAVY);
  if (hot) label(g, 'FEVER', 126, y - 16, 11, LILAC, DEEP);
  else if (!cmp && t - s.broke < 0.45) label(g, 'TOO EARLY', 126, y - 16, 10, HOT, DEEP);
  fx.drawSprite(g, s.p, HERO + 3 * press, y + 17, { size: 42, action: press > 0 || hot });
  seatTab(g, s.p, HERO, y - 33);
  if (cmp?.card && !win) box(g, 4, y - 30, 632, 54, '#0D0D2459');
  // 길이 패널: 오른쪽 고정 칸. 1등은 왕관.
  pill(g, PLATE, y - 9, 72, 18, { border: c, lineWidth: win || viewer === s ? 2 : 1.2, top: '#2A2A66', bottom: DEEP });
  label(g, `${Math.round(shown)} mm`, PLATE + 36, y, 12, '#FFFFFF', null);
  if (win && shown > 0) crown(g, PLATE + 64, y - 10);
  if (viewer === s && !cmp) {
    const best = Math.max(...view.team.map(o => o.score));
    label(g, win ? 'LEADING' : `${best - s.score} mm to 1st`, PLATE + 36, y + 17, 9, LILAC, DEEP);
  }
  if (cmp?.card && win) {
    const x = clamp(tip, NIB + 40, REACH - 30);
    pill(g, x - 38, y - 31, 76, 16, { border: '#FFFFFF', lineWidth: 1.5, top: PERI, bottom: '#3C3CA0' });
    label(g, leaders.size > 1 ? 'TIE!' : 'LONGEST!', x, y - 23, 11, '#FFFFFF', DEEP);
  }
}

function desk(g, fx, team, view) {
  const n = team.length, top = laneY(0, n) - 30, bottom = laneY(n - 1, n) + 24;
  const best = Math.max(...team.map(s => s.score));
  const leaders = new Set(best > 0 ? team.filter(s => s.score === best) : []);
  masterRuler(g, view.k, top, bottom);
  if (view.cmp) {
    // 비교: 대리석 측정선이 촉에서 가장 긴 심 끝까지 훑고, 끝에 점선 결승선을 남긴다.
    const x = NIB + view.cmp.u * view.cmp.max * view.k;
    halo(g, x, (top + bottom) / 2, 30, LILAC, 0.5, (bottom - top) / 2);
    g.save(); if (view.cmp.u >= 1) g.setLineDash?.([5, 4]);
    line(g, view.cmp.u >= 1 ? '#FFFFFF' : MARBLE, 2, x, top - 4, x, bottom + 4);
    g.restore();
  }
  team.forEach((s, i) => lane(g, fx, s, laneY(i, n), view, leaders));
}

export default {
  id: 'token-rush', title: 'Lead Out!', kind: '4way', durationSec: PLAY + 4,
  rules: 'Mash to pull the longest lead before time runs out! Five quick taps ignite Fever. Tap on the gold flash for a bonus. Too early breaks Fever.',
  controls: 'A: Mash • ↑ or ↓ also pumps',
  create(ctx) {
    const fx = makeJuice(ctx);
    const n = ctx.players.length, cam = { k: K0 };
    const team = ctx.players.map(p => ({ p, score: 0, chain: 0, click: -1, ring: 0, bonusUntil: 0, stroke: 0, broke: -1,
      taps: 0, bonuses: 0, next: ctx.rng() * 0.16,
      pace: CPU_PACE[0] + ctx.rng() * CPU_PACE[1], skill: CPU_SKILL[0] + ctx.rng() * CPU_SKILL[1] }));
    let flowRef = null;
    const ease = h => { cam.k += (fitK(Math.max(...team.map(s => s.score))) - cam.k) * Math.min(1, h * 5); };
    const compare = flow => {
      const st = flow.st;
      if (st.phase === 'play' || st.phase === 'count') return null;
      return { u: st.phase === 'slow' ? easeOut(st.slowT / 0.6) : 1, card: st.phase !== 'slow',
        max: Math.max(1, ...team.map(s => s.score)) };
    };
    const viewOf = (flow, viewer) => ({ k: cam.k, t: flow.st.playT, viewer, team, key: viewer ? 'C' : 'A', cmp: compare(flow) });
    const game = arena(ctx, fx, PLAY, {
      roster: team, personalLayout: [360, 196, 30], personalHint: 'Mash Click / C • Hit the gold flash for +6!',
      title: 'Lead Out!', hint: 'Mash A or ↑ ↓ • Hit the gold flash for +6!',
      layout: [360, 196, 30],
      idle: ease,
      step(h, humans, flow) {
        flowRef = flow;
        const t = flow.st.playT;
        for (const [i, s] of team.entries()) {
          const key = humans[i]?.pressed;
          if (key ? !(key.a || key.up || key.down) : t < s.next) continue;
          const interval = t - s.click;
          if (interval < 0.1 - 1e-8) continue;
          const bonus = s.ring && onBeat(interval);
          // 불빛이 켜지기 한 틱 전이면 연속 입력만 유지하고 금색 보너스는 주지 않는다.
          const keepFever = !s.ring || onBeat(interval) || onBeat(interval + h);
          const hadFever = s.chain >= 5;
          s.chain = interval <= 0.21 && keepFever ? s.chain + 1 : 1;
          const early = !!s.ring && !keepFever && hadFever;
          if (early) s.broke = t;
          s.click = t; s.taps++;
          const prev = s.score, y = laneY(i, n);
          s.score = prev + (fever(s, t) ? 3 : 2) + (bonus ? 6 : 0);
          s.stroke = s.score - prev;
          s.ring = Math.floor(s.score / MARK) > Math.floor(prev / MARK) ? Math.floor(s.score / MARK) * MARK : 0;
          if (bonus) { s.bonusUntil = t + 0.45; s.bonuses++; }
          if (!key) {
            if (s.ring) s.next = t + (ctx.rng() < s.skill ? 0.135 : 0.104);
            else s.next += clamp(s.pace + (ctx.rng() - 0.5) * 0.03, 0.105, 0.2);
          }
          fx.squash(s.p.id, 'land');
          fx.burst(NIB, y, '#4B4F6B', 3);
          if (bonus || s.chain === 5) {
            fx.sfx('bonus', 'gate'); fx.burst(Math.min(REACH, NIB + s.score * cam.k), y, '#FFFFFF', 10);
          } else if (early) fx.sfx('wrong', s.p.id);
          else fx.sfx('tick', 'plunger');
        }
        ease(h);
        // 종료 호른: 마지막 틱에 한 번 울리고 가장 긴 심 끝에서 터진다.
        if (flow.timeLeft <= 1e-9) {
          const best = Math.max(...team.map(s => s.score));
          fx.shake(0.3); fx.sfx('hit', 'horn');
          team.forEach((s, i) => { if (s.score === best && best) fx.burst(Math.min(REACH, NIB + best * cam.k), laneY(i, n), '#FFFFFF', 16); });
        }
      },
      result: () => rankBy(ctx.players, i => team[i].score),
      hud(g, t, flow, viewer) {
        label(g, viewer ? 'MASH  CLICK / C  /  ↑ ↓' : 'MASH  A   /   ↑ ↓', 543, 14, 13, MARBLE);
        if (viewer) viewerTag(g, viewer.p);
        // 마지막 3초: 큰 숫자가 초마다 튀어나온다.
        const left = flow.clockLeft;
        if (flow.playing && left <= 3 && left > 0) {
          const whole = Math.ceil(left - 1e-9), u = whole - left, s = 1.3 - 0.3 * Math.min(1, u * 5);
          halo(g, 320, 50, 34, '#F26D6D', 0.55);
          oval(g, 320, 50, 17 * s, 17 * s, NAVY, '#F26D6D', 2.5);
          label(g, whole, 320, 51, Math.round(24 * s), '#FFFFFF', DEEP);
        }
      },
      draw(g, t, flow, viewer) { desk(g, fx, team, viewOf(flow, viewer)); },
    });
    return {
      ...game,
      // 결과 카드 대신 '심 길이 비교' 장면을 유지한다. 씬의 FINISH! 정지 화면도 이 프레임을 쓴다.
      draw(g) {
        if (!flowRef?.carding) return game.draw(g);
        if (ctx.bg) g.drawImage(ctx.bg, 0, 0, 640, 360);
        else polygon(g, [[0, 0], [640, 0], [640, 360], [0, 360]], gradient(g, 0, 0, 0, 360, '#70AEEB', '#DEECFF', '#7071AB'));
        const seat = ctx.viewerSeat, viewer = seat == null ? null : team.find(s => seatOf(s.p) === seat);
        fx.beginWorld(g);
        desk(g, fx, team, viewOf(flowRef, viewer));
        fx.endWorld(g);
        if (!viewer) fx.drawOverlay(g);
        const best = Math.max(...team.map(s => s.score)), tops = team.filter(s => s.score === best);
        const who = tops.map(s => `P${seatOf(s.p) + 1}`).join(' & ');
        pill(g, 190, 339, 260, 18, { border: LILAC, lineWidth: 1.5, top: '#2A2A66', bottom: DEEP });
        label(g, `LONGEST LEAD  ${who}  ${best} mm`, 320, 348, 11, '#FFFFFF', null);
      },
    };
  },
};

// Shared 4-way arena primitives live with Coin Shower: the six games have no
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
      fx.beginWorld(g);
      options.draw(g, t, flow);
      fx.endWorld(g);
      fx.drawOverlay(g);
      drawHud(g, options.title, fx, flow);
      options.hud?.(g, t, flow);
      if (flow.st.phase === 'count' || (flow.playing && t < 0.38)) {
        const [numX, numY, y = 31] = options.layout;
        countdown(g, flow.st.countT + t, 1.8, options.hint, { y, numX, numY, numSize: 38, w: 410 });
      }
    },
    dispose() {},
  };
}

function coin(g, x, y, t, bag) {
  halo(g, x, y, bag ? 34 : 22, '#FFE478', 0.8);
  g.save(); g.translate(x, y);
  if (bag) {
    g.rotate(Math.sin(5 * t) * 0.1);
    polygon(g, [[-6, -10], [-12, -21], [-3, -18], [4, -22], [12, -19], [6, -9]], '#84401C');
    polygon(g, [[-5, -10], [-9, -19], [-2, -16], [5, -20], [10, -18], [4, -9]], '#FFD76B');
    oval(g, 0, 2, 18, 15, gradient(g, -15, -8, 14, 15, '#FFED9C', '#FFBE3A', '#B35315'), '#733119', 2);
    line(g, '#BF3625', 4, -8, -11, 8, -11);
    label(g, '+5', 0, 4, 14, '#FFFDF1', '#842F0C');
  } else {
    const w = 3 + 8 * Math.abs(Math.cos(t * 4));
    oval(g, 1, 0, w + 1, 12, '#DD6E07', '#783608', 1.6);
    oval(g, -1, -1, w, 11, gradient(g, -5, -10, 4, 8, '#FFFAC3', '#FFEA39', '#FF9A0A'), '#FFF182', 1);
    oval(g, -1, -1, w * 0.74, 8, null, '#CF750A', 1.3);
    star(g, -1, -1, w * 0.66, '#FFFBC3', 5, 0.49);
  }
  star(g, -7, -10, 3 + Math.sin(t * 9) * 2, '#fff');
  g.restore();
}

const PLAY = 25;
export default {
  id: 'token-rush', title: 'Coin Shower', kind: '4way', durationSec: PLAY + 4,
  rules: 'Catch coins and +5 bags. Every third quick catch pays a bonus. Bump rivals to spill coins and dodge the red blast rings!',
  controls: 'Move freely. A: Dash and bump',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => actor(p, 320 + (i - (ctx.players.length - 1) / 2) * 138, 272));
    let drops = [], next = 0, serial = 0, wave = 0;
    function spawn(time, initial = false) {
      // A shuffled landing spot, but regular bags and hazards even on unlucky seeds.
      const kind = wave % 7 === 2 ? 'bag' : wave % 4 === 1 ? 'bomb' : 'coin';
      wave++;
      let x, y;
      for (let n = 0; n < 8; n++) {
        x = 44 + 552 * rng(); y = 202 + 124 * rng();
        if ((!initial || Math.abs(x - 85) > 42) && drops.every(o => Math.abs(x - o.x) > 46 || Math.abs(y - o.y) > 54)) break;
      }
      const duration = 1.12 + rng() * 0.38;
      drops.push({ kind, x, y, id: serial++, duration, land: time + duration * (initial ? 0.31 + rng() * 0.6 : 1) });
    }
    for (let i = 0; i < 6; i++) spawn(0, true);
    function spill(s, time, count) {
      const lost = Math.min(count, s.score);
      s.combo = 0;
      if (!lost) return;
      award(s, -lost, time);
      fx.sfx('coin_lose', s.p.id);
      for (let i = 0; i < lost; i++) {
        const a = TAU * (i / lost + rng() * 0.15);
        drops.push({ kind: 'coin', id: serial++, x: clamp(s.x + 51 * Math.cos(a), 36, 604),
          y: clamp(s.y + 48 * Math.sin(a), 195, 331), ox: s.x, oy: s.y, duration: 0.37, land: time + 0.37 });
      }
    }
    function cpu(s, time) {
      if (time >= s.think) {
        s.think = time + 0.14 + 0.13 * rng();
        let best = -Infinity;
        s.target = null;
        for (const o of drops) {
          if (o.kind === 'bomb') continue;
          const d = dist(s, o), eta = o.land - time;
          const danger = drops.some(b => b.kind === 'bomb' && dist(b, o) < 50 && b.land - time < 0.6);
          const value = (o.kind === 'bag' ? 176 : 56) - d * 0.54 - Math.abs(eta - d / 150) * 55 - (danger ? 140 : 0) + 32 * rng();
          if (value > best) { best = value; s.target = o; }
        }
      }
      const danger = drops.find(o => o.kind === 'bomb' && o.land - time < 0.32 && dist(s, o) < 52);
      const o = danger || s.target;
      if (!o || (!danger && dist(s, o) < 6)) return { x: 0, y: 0 };
      const d = danger ? unit(s.x - o.x, s.y - o.y) : unit(o.x - s.x, o.y - s.y);
      const rival = team.some(q => q !== s && q.score > 0 && dist(q, s) < 82 && (q.x - s.x) * d.x + (q.y - s.y) * d.y > 20);
      return { ...d, a: !!danger || (rival && s.think - time < 0.06) || dist(o, s) > 125 };
    }
    return arena(ctx, fx, PLAY, {
      title: 'Coin Shower', hint: 'Catch gold • Dodge bombs • A to bump and spill coins', layout: [85, 147],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= next) { spawn(t); next = t + 0.305 / flow.tempo; }
        for (const [i, s] of team.entries()) run(s, humans[i] ? stick(humans[i]) : cpu(s, t), h, 156, 420, 0.17, 0.86, fx);
        contacts(team, 35, (a, b, x, y, clash) => {
          knock(a, b, x, y, clash, 305, fx);
          if (!clash) spill(b, t, 2);
        });
        for (const s of team) { s.x = clamp(s.x, 30, 610); s.y = clamp(s.y, 193, 332); }
        const falling = drops;
        drops = []; // Collect bomb spills separately; filtering must not discard new drops.
        const kept = falling.filter(o => {
          const age = t - o.land;
          if (o.kind === 'bomb') {
            if (age < 0) return true;
            fx.burst(o.x, o.y - 9, '#FF662C', 18);
            for (const s of team) if (dist(s, o) < 40) {
              const d = unit(s.x - o.x, s.y - o.y);
              s.stun = 0.47; s.dash = 0; s.vx = d.x * 250; s.vy = d.y * 250;
              spill(s, t, 3); fx.shake(0.28); fx.hitStop(55); fx.sfx('hit', s.p.id);
            }
            return false;
          }
          if (age < (o.ox ? 0 : -0.1)) return true;
          const hits = team.filter(s => !s.stun && dist(s, o) <= 26);
          if (!hits.length) return age < (o.ox ? 1.3 : 0.85);
          const s = hits.length > 1 ? hits[Math.floor(rng() * hits.length)] : hits[0];
          s.combo = s.until > t ? s.combo + 1 : 1; s.until = t + 1.25;
          const bonus = s.combo % 3 === 0 ? 2 : 0;
          award(s, (o.kind === 'bag' ? 5 : 1) + bonus, t);
          fx.burst(o.x, o.y - 13, '#FFDA3E', bonus ? 16 : 8);
          fx.sfx(bonus || o.kind === 'bag' ? 'coin_gain' : 'coin_one', s.p.id);
          return false;
        });
        drops.push(...kept);
      },
      result: () => rankBy(ctx.players, i => team[i].score),
      summary: () => `${Math.max(...team.map(s => s.score))} coins`,
      hud: (g, t) => scoreStrip(g, team, t),
      draw(g, t) {
        const bounds = [];
        for (const o of drops) {
          const left = o.land - t, u = clamp(left / o.duration, 0, 1), danger = o.kind === 'bomb';
          const x = o.ox ? o.x + (o.ox - o.x) * u : o.x;
          const y = o.ox ? o.y + (o.oy - o.y) * u - 13 - 42 * Math.sin(Math.PI * u) :
            o.y - 13 - (o.y - 54) * u - (left < 0 ? Math.abs(Math.sin(left * 12)) * 6 : 0);
          const phase = t + o.id;
          if (danger) {
            oval(g, o.x, o.y, 40, 21, '#FB3A3050', '#B8112B', 2.5);
            oval(g, o.x, o.y, 38 - u * 31, 20 - u * 16, null, '#FFF1AD', 2);
            line(g, '#FF4927AA', 2, o.x, y + 15, o.x, o.y);
            bomb(g, x, y, 15, phase, false, left < 0.25 && Math.sin(t * 48) > 0);
          } else {
            oval(g, o.x, o.y, 12, 4, '#41243373', '#FFF8A590');
            if (left > 0 && !o.ox) line(g, '#FFF6AE96', 2, x, y - 10, x, y - 27);
            coin(g, x, y, phase, o.kind === 'bag');
          }
          bounds.push({ x, y, w: 15, h: 16 });
        }
        drawTeam(g, fx, team, t, bounds);
      },
    });
  },
};
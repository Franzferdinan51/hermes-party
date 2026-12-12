// An open floor: hold to run, or flick a direction for a short assisted
// step. A buffered during a step retains the ORIGINAL press time in a race.
import { makeJuice, rankBy } from './lib-a/common.mjs';
import { seatColor, seatOf } from './lib-fx/juice.mjs';
import { gradient, polygon, halo, pill } from '../ui/draw.mjs';
import { actor, arena, award, bomb, clamp, contacts, dist, drawTeam, label, line, oval, star, stick, unit } from './token-rush.mjs';

const PLAY = 25, REACH = 58, WOBBLE = 0.25;
const PADS = Array.from({ length: 9 }, (_, i) => ({ x: 155 + (i % 3) * 165, y: 144 + Math.floor(i / 3) * 84 }));
const START = [[113, 228], [278, 228], [113, 144], [527, 312]];
function well(g, pad, t, item) {
  const { x, y } = pad;
  const age = item ? t - item.at : 0;
  const color = item?.kind === 'bomb' ? '#D981FF' : item?.kind === 'crown' ? '#75FFFA' : '#FFD339';
  oval(g, x, y + 5, 46, 13, '#100B2F80');
  const marble = gradient(g, x - 37, y, x + 37, y, '#6E6E9C', '#E4DFF2', '#9EA1C9', '#6A6895');
  oval(g, x, y + 2, 38, 12, marble, '#343261', 2);
  oval(g, x, y - 3, 35, 12, marble, '#F1F1FE');
  for (let dx = -28; dx <= 28; dx += 7) {
    const dy = 10 - dx * dx * 0.006;
    line(g, '#7478A4', 2, x + dx, y + dy - 6, x + dx, y + dy);
  }
  const wobble = item && age < 0 ? 2.5 * Math.sin(70 * t) : 0;
  oval(g, x + wobble, y - 10, 39, 13, '#F8EBDC', '#63618E', 2);
  oval(g, x + wobble, y - 10, 31, 10, '#343057', item ? color : '#B8AAD0', 3);
  oval(g, x + wobble, y - 11, 27, 8, '#181531');
  if (!item) return;
  halo(g, x, y - 17, 43, color, 0.65);
  if (age < 0) {
    for (const s of [-1, 1]) line(g, color, 3, x + s * 12, y - 19, x + s * 19, y - 30);
    return;
  }
  g.save();
  const scale = Math.min(1, age * 10 + 0.26) + Math.sin(Math.min(1, age * 4) * Math.PI) * 0.16;
  g.translate(x, y - 11 - 21 * scale + Math.sin(t * 8 + x) * 2); g.scale(scale, scale);
  if (item.kind === 'gem') {
    polygon(g, [[-19, -6], [-10, -15], [10, -15], [19, -6], [0, 17]], '#954A0B');
    polygon(g, [[-17, -6], [-9, -14], [9, -14], [17, -6], [0, 14]], '#FF9A0D');
    polygon(g, [[-17, -6], [-9, -14], [9, -14], [17, -6]], '#FFF886');
    polygon(g, [[-9, -6], [0, -14], [9, -6], [0, 14]], '#FFE227');
    polygon(g, [[-17, -6], [-9, -6], [0, 14]], '#FFF7A2');
    line(g, '#FFFFE2', 1.6, -16, -6, 16, -6);
    star(g, -10, -11, 6 + 2 * Math.sin(t * 9), '#fff');
  } else if (item.kind === 'crown') {
    g.rotate(Math.sin(6 * t) * 0.1);
    const pts = [[-16, 12], [-22, -12], [-9, -4], [0, -20], [9, -4], [22, -12], [16, 12]];
    polygon(g, pts, '#8A3B29');
    g.scale(0.92, 0.92);
    polygon(g, pts, gradient(g, -20, 0, 20, 0, '#FF4D80', '#FF9744', '#FFED54', '#56FFC7', '#5590FF', '#E155FF'));
    line(g, '#FFF695', 3, ...pts.slice(1, -1).flat());
    line(g, '#BE6118', 7, -17, 10, 17, 10); line(g, '#FFE34D', 4, -17, 9, 17, 9);
    for (const dx of [-21, 0, 21]) oval(g, dx, dx ? -12 : -20, 3.5, 3.5, '#FFF9AD', '#CC7625');
    star(g, 0, 0, 7, '#fff'); star(g, -21, -14, 7, '#fff');
  } else bomb(g, 0, 0, 15, t, true);
  g.restore();
}

export default {
  id: 'grounding-check', title: 'Relic Whack', kind: '4way', durationSec: PLAY + 4,
  rules: 'Grab gems (+1) and rainbow crowns (+3) before your rivals! Spiky bombs cost 2 points and stun you. More crowns appear near the end.',
  controls: 'Hold to run, tap to step. A: Slam and grab',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => actor(p, ...START[i]));
    let next = 0.35, items = [], contested;
    function spawn(t, late) {
      const free = PADS.filter(p => !items.some(o => o.pad === p));
      if (!free.length) return;
      const pad = free[Math.floor(rng() * free.length)], r = rng();
      // Avoid a field full of traps when quick runners clear every reward.
      const hazard = r < 0.23 && items.filter(o => o.kind === 'bomb').length < 2;
      const kind = hazard ? 'bomb' : r > (late ? 0.52 : 0.77) ? 'crown' : 'gem';
      const fooled = team.map(() => rng() < 0.1);
      items.push({ pad, kind, at: t + WOBBLE, fooled });
    }
    function ai(s, t) {
      if (s.think <= t) {
        s.think = t + 0.13 + rng() * 0.16;
        let best = -Infinity;
        s.target = null;
        for (const o of items) {
          if (o.kind === 'bomb' && !o.fooled[s.p.index]) continue;
          const d = dist(s, o.pad);
          if (d / 190 > o.at + 1.52 - t) continue;
          const score = (o.kind === 'crown' ? 145 : 75) - d * 0.56 + 37 * rng();
          if (score > best) { best = score; s.target = o; s.ready = t + 0.06 + rng() * 0.1; }
        }
      }
      const o = s.target;
      if (!o || !items.includes(o)) return { x: 0, y: 0 };
      if (dist(s, o.pad) <= 48) return { x: 0, y: 0, a: t >= Math.max(s.ready, o.at + 0.09) };
      return unit(o.pad.x - s.x, o.pad.y - s.y);
    }
    function move(s, hm, t, h) {
      const input = hm ? stick(hm) : ai(s, t);
      s.stun = Math.max(0, s.stun - h); s.cool = Math.max(0, s.cool - h);
      s.move = false;
      if (s.stun) return;
      if (hm && (hm.pressed.up || hm.pressed.down || hm.pressed.left || hm.pressed.right)) {
        s.flick = 10; s.dir = input;
      }
      if (input.a && !s.cool && s.press == null) s.press = t;
      if (s.flick && !input.held) {
        // A tap closes most of a pedestal gap. Holding never snaps movement to a grid.
        s.x += s.dir.x * 13.5; s.y += s.dir.y * 8.5; s.move = true;
      } else {
        if (s.flick && s.flick < 9) s.flick = 0;
        s.move = !!(input.x || input.y);
        s.x += input.x * 193 * h; s.y += input.y * 193 * h;
        if (input.x) s.face = input;
      }
      if (s.flick) s.flick--;
      s.x = clamp(s.x, 64, 576); s.y = clamp(s.y, 125, 329);
    }
    function resolve(t) {
      const claims = new Map();
      for (const s of team) {
        if (s.press == null || s.flick || s.stun) continue;
        const near = items.filter(o => t >= o.at - 1e-8 && dist(s, o.pad) <= REACH);
        const item = near.sort((a, b) => dist(s, a.pad) - dist(s, b.pad))[0];
        if (!item && t - s.press < 0.075) continue;
        s.slam = t; s.cool = 0.22; s.landed = s.press; s.press = null;
        fx.squash(s.p.id, 'land');
        if (!item) { fx.burst(s.x, s.y, '#BDD6FF', 4); continue; }
        if (!claims.has(item)) claims.set(item, []);
        claims.get(item).push(s);
      }
      for (const [item, who] of claims) {
        items.splice(items.indexOf(item), 1);
        const earliest = Math.min(...who.map(s => s.landed));
        const tied = who.filter(s => s.landed === earliest);
        const s = tied.length === 1 ? tied[0] : tied[Math.floor(rng() * tied.length)];
        const value = item.kind === 'gem' ? 1 : item.kind === 'crown' ? 3 : -2;
        award(s, value, t);
        if (who.length > 1) contested = { until: t + 0.42, text: value > 0 ? 'STOLEN!' : 'DODGED!' };
        if (value < 0) { s.stun = 0.58; fx.shake(0.28); fx.hitStop(54); }
        fx.burst(item.pad.x, item.pad.y - 27, value < 0 ? '#E489FF' : '#FFF18C', value === 1 ? 9 : 18);
        fx.sfx(value < 0 ? 'coin_lose' : value === 1 ? 'coin_one' : 'coin_gain', s.p.id);
      }
    }
    return arena(ctx, fx, PLAY, {
      title: 'Relic Whack', hint: 'A to grab • Gold +1 • Rainbow +3 • Avoid spikes', layout: [401, 180],
      step(h, humans, flow) {
        const t = flow.st.playT;
        items = items.filter(o => t < o.at + 1.54);
        if (t >= next - 1e-8) {
          spawn(t, flow.timeLeft <= 5);
          // Open the floor after the first exchanges. A fast group should
          // still have a choice of destinations instead of an empty board.
          if (t > 1.8 && items.length < 5) spawn(t, flow.timeLeft <= 5);
          next = t + (t < 1 ? 0.62 : Math.max(0.25, 0.4 - t * 0.005) / flow.tempo);
        }
        for (const [i, s] of team.entries()) move(s, humans[i], t, h);
        contacts(team, 36, () => {});
        resolve(t);
      },
      result: () => rankBy(ctx.players, i => team[i].score),
      summary: () => `${Math.max(...team.map(s => s.score))} points`,
      hud(g, t, flow) {
        if (flow.st.phase === 'count') return;
        for (const [i, s] of team.entries()) {
          const x = 412 + i * 60, c = seatColor(s.p);
          pill(g, x - 23, 37, 46, 22, { border: c });
          oval(g, x - 13, 48, 6, 6, c); label(g, seatOf(s.p) + 1, x - 13, 48, 9, '#191936', null);
          label(g, s.score, x + 6, 49, 14);
          if (s.deltaUntil > t) label(g, s.delta, x, 15, 13, s.delta.startsWith('-') ? '#FF9390' : '#FFEB6F');
        }
        if (contested?.until > t) label(g, contested.text, 197, 15, 11, '#E6E6EF');
      },
      draw(g, t) {
        polygon(g, [[63, 101], [577, 101], [624, 350], [16, 350]], gradient(g, 0, 102, 0, 350, '#35427588', '#243865F7', '#151D40'));
        line(g, '#9AA9DF', 2, 16, 350, 63, 101, 577, 101, 624, 350, 16, 350);
        const preview = t === 0 ? ['gem', null, 'crown', null, 'bomb', null, 'gem', null, null] : [];
        for (const [i, p] of PADS.entries()) {
          const item = preview[i] ? { kind: preview[i], at: -0.5 } : items.find(o => o.pad === p);
          well(g, p, t, item);
        }
        for (const s of team) if (t - s.slam < 0.21) {
          const r = (t - s.slam) * 195;
          oval(g, s.x, s.y, 12 + r, 6 + r * 0.46, null, seatColor(s.p), 3);
        }
        // Fan out around a raised prize only in the projection. Repelling
        // the physical runners here would invalidate simultaneous claims.
        const sprites = team.map(s => {
          const o = items.find(o => Math.abs(s.x - o.pad.x) < 36 && Math.abs(s.y - o.pad.y + 10) < 38);
          if (!o) return s;
          const side = s.x < o.pad.x ? -1 : 1;
          const x = o.pad.x + 38 * side;
          const blocked = team.some(q => q !== s && Math.abs(q.x - x) < 37 && Math.abs(q.y - s.y) < 40);
          return { ...s, x: blocked ? o.pad.x - 38 * side : x };
        });
        drawTeam(g, fx, sprites, t, items.map(o => ({ x: o.pad.x, y: o.pad.y - 34, w: 18, h: 18 })));
      },
    });
  },
};
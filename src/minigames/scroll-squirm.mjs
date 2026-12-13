import { makeJuice } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { actionCamera, personalOverlay, survival, watching } from './context-overflow.mjs';
import { actor, arena, clamp, contacts, dist, knock, label, line, openSlot, oval, run, seatTab, star, stick, TAU, unit } from './token-rush.mjs';
import { gradient, halo, polygon, roundRectPath } from '../ui/draw.mjs';
import { shuffle } from '../ui/util.mjs';

// 네 경기 모두 같은 공간에 인물을 그린다. 이름표는 확대하지 않고 화면에서
// 자리를 잡는다. 점프·착지 때 늘어나는 머리와 좌석 외곽선까지 먼저 예약한다.
export function cast(g, fx, figures, t, view, viewer, obstacles = []) {
  const camera = view?.camera, z = camera?.zoom ?? 1;
  const blocks = [...obstacles], tags = [];
  const live = figures.filter(s => !s.out).sort((a, b) => a.y - b.y);
  for (const s of live) {
    const c = seatColor(s.p), r = (s.size ?? 42) * 0.42;
    oval(g, s.x, s.y, r, r * 0.29, '#13092985', c, 1.6);
    if (s.p === viewer?.p) oval(g, s.x, s.y, r + 4, r * 0.29 + 3, null, '#FFFDCD', 1.7);
  }
  for (const s of live) {
    const { x, y, size = 42, lift = 0 } = s;
    const feet = y - lift;
    fx.drawSprite(g, s.p, x, feet, { size, flip: s.face.x < 0,
      hurt: s.stun > 0, action: s.dash || s.action, air: lift > 0,
      north: s.north || s.face.y < 0, moving: s.move, step: t * 11 });
    const pos = camera ? camera.toScreen(x, feet) : { x, y: feet };
    const w = 0.59 * size * z + 4, h = 0.56 * size * z + 3;
    blocks.push({ x: pos.x, y: pos.y - h + 5, w, h });
    if (pos.x > -w && pos.x < 640 + w && pos.y > 28 && pos.y < 360 + h * 2) {
      tags.push({ p: s.p, x: pos.x, y: pos.y - 2 * h - 5 });
    }
  }
  if (viewer) personalOverlay(g, fx);
  g.restore(); // 각 경기의 카메라 변환만 해제한다. 흔들림은 arena가 담당한다.
  for (const tag of tags) {
    const slot = openSlot(clamp(tag.x, 22, 618), clamp(tag.y, 44, 344), 13, 8, blocks, 35);
    if (slot) seatTab(g, tag.p, ...slot);
  }
}

const PLAY = 22, W = 760, H = 440;
const X = x => 320 + (x - W / 2) * 0.74;
const Y = y => 216 + (y - H / 2) * 0.52;
const project = s => ({ ...s, x: X(s.x), y: Y(s.y) });

// 바닥에 미리 보이는 잉크 자국과 내려오는 실제 양피지의 구멍은 같은 궤적이다.
function parchment(g, holes, radius, left, t) {
  const r = radius * 0.74, v = radius * 0.52;
  const hot = left < 0.54, light = hot ? '#FFF992' : '#85FFEC';
  const sheet = [[39, 105], [122, 101], [135, 105], [221, 102], [455, 104], [462, 100], [600, 104],
    [604, 328], [510, 330], [501, 326], [331, 330], [265, 327], [244, 331], [38, 329]];
  roundRectPath(g, 27, 94, 586, 251, 22);
  g.fillStyle = gradient(g, 0, 94, 0, 345, '#8C4D36', '#492035', '#392030'); g.fill();
  polygon(g, sheet, gradient(g, 40, 118, 384, 338, '#734039', '#B66B3E', '#60312C'));
  for (let y = 121; y <= 317; y += 24) line(g, '#57282F59', 2, 42, y, 596, y - 1);
  for (const hole of holes) {
    const { x, y } = project(hole);
    oval(g, x, y, r, v, gradient(g, x, y - v, x, y + v, '#0C1F44', '#14525F', '#37B2A3'), '#391E29', 9);
    oval(g, x, y, r, v, null, light, 3);
    oval(g, x, y, r * 0.84, v * 0.84, null, '#B0FFF4A6', 1);
    star(g, x, y, r * 0.42, '#89FFE3B5', 8);
    for (let k = 0; k < 6; k++) {
      const a = k * TAU / 6 + t * 0.9;
      star(g, x + r * Math.cos(a), y + v * Math.sin(a), 5, '#FFFADB');
    }
  }
  // 종이가 풀리며 가속한다. 착지 순간 재단선이 바닥의 잉크 테두리와 일치한다.
  const plunge = clamp(1 - left / 0.63, 0, 1) ** 3;
  const scale = 0.09 + 0.91 * plunge;
  g.save(); g.translate(0, 104 - 32 * (1 - plunge)); g.scale(1, scale); g.translate(0, -104);
  polygon(g, sheet.map(([x, y]) => [x, y + 11]), '#32143355');
  g.beginPath(); g.moveTo(...sheet[0]);
  for (const p of sheet.slice(1)) g.lineTo(...p);
  g.closePath();
  for (const hole of holes) {
    const { x, y } = project(hole);
    g.moveTo(x + r, y); g.ellipse(x, y, r, v, 0, 0, TAU);
  }
  g.fillStyle = gradient(g, 0, 100, 0, 330, '#D08648', '#FFE7A6', '#F9DA94', '#D8914B'); g.fill('evenodd');
  g.clip('evenodd');
  for (let y = 134; y < 312; y += 20) for (let x = 77; x < 550; x += 35) {
    const w = 10 + (x + y * 3) % 21;
    line(g, '#98542A47', 3, x, y, x + 4, y - 3, x + 11, y, x + w, y - 2);
  }
  for (const y of [116, 317]) line(g, '#A75631', 3, 48, y, 592, y);
  g.restore();
  const roll = 104 - 32 * (1 - plunge) + 224 * scale;
  roundRectPath(g, 29, roll - 10, 582, 21, 10);
  g.fillStyle = gradient(g, 0, roll - 10, 0, roll + 11, '#7C3B29', '#FFDA83', '#FFF4C9', '#C98037', '#592637'); g.fill();
  for (const x of [37, 603]) {
    oval(g, x, roll, 10, 13, '#9E5126', '#4C2427', 2);
    oval(g, x, roll - 2, 6, 8, '#FFCB5B');
  }
  if (left > 0) {
    halo(g, 320, roll, 223, '#FFDF74', 0.32, 16);
    for (let i = 0; i < 3; i++) {
      const y = roll + 17 + i * 6 + Math.sin(t * 11) * 2;
      line(g, hot ? '#FF5A38' : '#FFF6B7', 3.5, 309, y, 320, y + 5, 331, y);
    }
  }
}

export default {
  id: 'scroll-squirm', kind: '4way', title: 'Scroll Squirm', durationSec: PLAY + 4,
  rules: 'Race to a drifting ink pool. When its rim turns gold the hole locks and the scroll drops! Bump rivals out before the page lands.',
  controls: 'Move freely. A: Shoulder dash',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const inkFx = Object.create(fx);
    inkFx.burst = (x, y, ...args) => fx.burst(X(x), Y(y), ...args);
    const starts = shuffle(ctx.players.map((_, i) => W / 2 + 105 * (i - (ctx.players.length - 1) / 2)), rng);
    const team = ctx.players.map((p, i) => actor(p, starts[i], 243));
    const follow = actionCamera(team, s => {
      const xs = team.filter(p => !p.out).map(p => X(p.x));
      const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
      const room = Math.max(0, 214 - (Math.max(...xs) - Math.min(...xs)) / 2);
      const x = room ? middle + clamp((X(s.x) - middle) * 0.37, -room, room) : X(s.x) * 0.6 + 128;
      return { x, y: 191 + (Y(s.y) - 216) * 0.43 };
    });
    // 좌석 번호 대신 무작위 출발 위치 순으로 충돌을 푼다.
    const contactOrder = [...team].sort((a, b) => a.x - b.x);
    let page = 0, holes, radius, start, slam, landed, end = Infinity, view;
    function next(t) {
      start = t; slam = t + 2.6 - 0.19 * page; radius = 97 - 9 * page;
      const count = page < 2 ? 3 : page < 5 ? 2 : 1;
      const offset = count === 1 ? (rng() - 0.5) * 290 : 0;
      holes = Array.from({ length: count }, (_, i) => {
        const x = W / 2 + offset + (i - (count - 1) / 2) * (count === 2 ? 310 : 225);
        const y = 138 + rng() * 164;
        return { x, y, home: y, dir: rng() < 0.5 ? 1 : -1 };
      });
      for (const s of team) {
        s.think = t + 0.18 + rng() * 0.32;
        s.goal = holes.reduce((a, b) => dist(s, a) < dist(s, b) ? a : b);
        s.rush = rng() < 0.55; s.cool = 0;
      }
      page++;
    }
    next(0);
    function bot(s, t) {
      const d = dist(s, s.goal);
      if (t < s.think || d < 8) return { x: 0, y: 0 };
      const dash = s.rush && d > 65 && (d > (slam - t) * 190 || d < 96);
      if (dash) s.rush = false;
      return { ...unit(s.goal.x - s.x, s.goal.y - s.y), a: dash };
    }
    function impact(t) {
      fx.shake(0.57); fx.hitStop(72); fx.sfx('hit');
      for (const h of holes) fx.burst(X(h.x), Y(h.y), '#FFDD82', 13);
      const live = shuffle(team.filter(s => !s.out), rng);
      for (const s of live) s.margin = radius - Math.min(...holes.map(h => dist(h, s)));
      live.sort((a, b) => b.margin - a.margin);
      // 전원 실패 시 마지막 한 뼘까지 비교한다. 같은 틱 동점은 좌석 순서로 깨지 않는다.
      for (const [i, s] of live.entries()) {
        s.score = page * 10 - i;
        if (s.margin >= 0 || !i) continue;
        s.out = true; s.fell = t;
        fx.burst(X(s.x), Y(s.y), seatColor(s.p), 14);
      }
      if (page === 8 || (team.length > 1 && live.filter(s => !s.out).length === 1)) end = t + 0.59;
    }
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Scroll Squirm', hint: 'Get inside an ink ring!   •   A to shoulder rivals aside', layout: [320, 302],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= end) return flow.finish();
        if (t >= slam + 0.55 && end === Infinity) next(t);
        if (t >= slam) {
          if (landed !== page) { landed = page; impact(t); }
          return;
        }
        const progress = clamp((t - start) / (slam - start - 0.54), 0, 1);
        for (const hole of holes) hole.y = hole.home + 29 * hole.dir * Math.sin(progress * Math.PI * 1.5);
        for (const [i, s] of team.entries()) if (!s.out) {
          run(s, humans[i] ? stick(humans[i]) : bot(s, t), h, 222, 485, 0.16, 0.84, inkFx);
        }
        contacts(contactOrder, 57, (a, b, x, y, clash) => knock(a, b, x, y, clash, 353, inkFx));
        for (const s of team) { s.x = clamp(s.x, 29, W - 29); s.y = clamp(s.y, 32, H - 26); }
      },
      result: () => survival(team, s => s.score),
      hud(g, t, flow, viewer) {
        watching(g, viewer, view, 458);
        label(g, `Page ${page}   ·   ${Math.max(0, slam - t).toFixed(1)} s`, 570, 14, 13, slam - t < 0.54 ? '#FFAB74' : '#FFF2BE');
      },
      draw(g, t, flow, viewer) {
        view = follow(viewer, flow.st.rawPlayT, 1.32);
        g.save(); view?.camera.apply(g);
        parchment(g, holes, radius, slam - t, fx.t);
        // 탈락자는 판정과 이름표에서 즉시 빼되, 충격 직후 짧게 반응을 보여 준다.
        for (const s of team) if (s.out && t - s.fell < 0.32) {
          const u = (t - s.fell) / 0.32;
          fx.drawSprite(g, s.p, X(s.x), Y(s.y), { hurt: true, size: 42 * (1 - u) });
        }
        cast(g, fx, team.map(project), t, view, viewer);
      },
    });
  },
};

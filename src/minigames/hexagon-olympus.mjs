import { makeJuice } from './lib-a/common.mjs';
import { outlineSprite, seatColor } from './lib-fx/juice.mjs';
import { actionCamera, eliminate, fall, survival, watching } from './context-overflow.mjs';
import { actor, arena, clamp, contacts, dist, label, line, oval, star, stick, TAU, unit } from './token-rush.mjs';
import { cast } from './scroll-squirm.mjs';
import { gradient, halo, polygon, spritePaths, mcPaths, MC_POSE, POSE } from '../ui/draw.mjs';
import { pick, shuffle } from '../ui/util.mjs';
import { HOST } from '../ui/roster.mjs';

const PLAY = 23, R = 71, STEP = Math.sqrt(3) * R, DEPTH = 0.55;
const tiles = [
  ['Pearl', '#FFF9D9', '#CAB6AE', '◆'], ['Ruby', '#FF5256', '#B31955', '♥'],
  ['Cobalt', '#469AFF', '#2541C8', '●'], ['Mint', '#35EEAB', '#007C66', '♣'],
  ['Sun', '#FFDC40', '#D58320', '★'], ['Iris', '#C885FF', '#8131CD', '▲'],
  ['Ice', '#44F2FF', '#098CCB', '✚'],
].map(([name, color, base, mark], i) => {
  const angle = i * TAU / 6;
  return { name, color, base, mark, x: 320 + (i ? STEP * Math.cos(angle) : 0), y: 219 + (i ? STEP * Math.sin(angle) : 0) };
});
const depthOrder = [...tiles].sort((a, b) => a.y - b.y);
const project = y => 219 + DEPTH * (y - 219);
// 위쪽이 꼭짓점인 정육각형이다. 외접원 대신 실제 변으로 모서리까지 판정한다.
function edge(s, tile) {
  const x = Math.abs(s.x - tile.x), y = Math.abs(s.y - tile.y);
  return Math.max(x * 2 / Math.sqrt(3), y + x / Math.sqrt(3));
}
function pillar(g, tile, sink, lit, t) {
  if (sink >= 1) return;
  const { color, base, mark } = tile;
  g.save(); g.translate(tile.x, project(tile.y) + 138 * sink ** 2); g.globalAlpha *= 1 - sink ** 2;
  const face = k => Array.from({ length: 6 }, (_, i) => [Math.sin(i * TAU / 6) * k, -Math.cos(i * TAU / 6) * k * DEPTH]);
  for (let i = 0; i < 2; i++) {
    const [a, b] = face(R - 1).slice(2 + i, 4 + i);
    polygon(g, [a, b, [b[0], b[1] + 33], [a[0], a[1] + 33]],
      gradient(g, a[0], a[1], b[0], b[1], '#322240', base, '#55344E'));
    for (const dy of [9, 25]) line(g, '#FBD298', 1.6, a[0], a[1] + dy, b[0], b[1] + dy);
    for (let k = 0.15; k < 1; k += 0.2) {
      const x = a[0] * k + b[0] * (1 - k), y = a[1] * k + b[1] * (1 - k);
      line(g, '#33214599', 4, x, y + 11, x, y + 23);
    }
  }
  polygon(g, face(R - 1), '#331C38');
  polygon(g, face(R - 3), lit ? '#FFFFE6' : '#FFDEAE');
  polygon(g, face(R - 6), gradient(g, -40, -38, 51, 37, '#FFE8DF', color, color, base));
  const border = face(R - 13);
  line(g, lit ? '#FFFFFF' : base, lit ? 3 : 1.3, ...border.flat(), ...border[0]);
  line(g, '#FFFFFF5C', 1.1, -43, 12, -34, 13, -15, 4, -8, 5, 24, -18, 34, -19);
  oval(g, 0, 0, 17, 14, '#21174099', '#FFF4D1', 1);
  label(g, mark, 0, 1, 19, '#FFFFFF', null);
  if (lit) {
    for (const [x, y] of border) star(g, x, y, 6 + Math.sin(t * 20) * 2, '#FFFCD4');
    halo(g, 0, 0, 74, color, 0.35, 40);
  }
  g.restore();
}

// 깃발은 화면 좌상단의 진행자 무대에 고정해 반대편 기둥으로 가도 보인다.
function signal(g, host, tile, age, t) {
  const y = 109 + Math.sin(3 * t) * 2;
  oval(g, 67, y + 2, 45, 9, '#351F47', '#FDB559', 2);
  oval(g, 67, y, 42, 7, '#FFEDCA');
  const rise = clamp(age / 0.25, 0, 1);
  g.save(); g.translate(83, y - 21); g.rotate(0.5 * (1 - rise));
  line(g, '#39203A', 5, -2, 14, 1, -45); line(g, '#FBCA6D', 2.7, -2, 14, 1, -45);
  star(g, 1, -45, 7, '#FFF49B');
  const flap = 3 * Math.sin(t * 8);
  polygon(g, [[2, -41], [31, -43], [60, -39 + flap], [51, -21], [59, -5 + flap], [29, -9], [2, -6]], '#FFF5C7');
  polygon(g, [[3, -39], [31, -41], [57, -37 + flap], [48, -21], [56, -8 + flap], [29, -11], [3, -8]],
    gradient(g, 0, 0, 53, 0, tile.base, tile.color, tile.color, tile.base));
  label(g, tile.mark, 26, -24, 23); g.restore();
  if (host?.complete && host.naturalWidth) {
    g.imageSmoothingEnabled = false;
    outlineSprite(g, host, 27, y - 56, 56, 56, '#FFE4BC', 1);
    g.drawImage(host, 27, y - 56, 56, 56);
  }
  label(g, tile.name, 116, y - 6, 14, tile.color);
}

export default {
  id: 'hexagon-olympus', kind: '4way', title: 'Hexagon Olympus', durationSec: PLAY + 4,
  rules: 'Match the flag by color or symbol. The other pillars sink! Land a jump near rivals to push them away with a shock wave.',
  controls: 'Move freely. A: Jump and bump',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const host = typeof Image === 'undefined' ? null : new Image();
    if (host) {
      host.onerror = () => { host.onerror = null; host.src = spritePaths(HOST)[POSE.JUMP]; };
      host.src = mcPaths()[MC_POSE.ANNOUNCE];
    }
    const starts = shuffle(ctx.players.map((_, i) => 320 + 81 * (i - (ctx.players.length - 1) / 2)), rng);
    const team = ctx.players.map((p, i) => ({ ...actor(p, starts[i], 219),
      air: 0, lift: 0, wave: -1, size: 40 }));
    const follow = actionCamera(team, s => ({ x: 320 + (s.x - 320) * 0.32, y: 191 + (project(s.y) - 219) * 0.22 }));
    let target, round = 0, start, drop, dropped, end = Infinity, view;
    function raise(t) {
      // 다음 기둥으로 넘어갈 때에만 다시 판정한다.
      dropped = false;
      target = pick(tiles.filter(p => p !== target), rng);
      start = t; drop = t + 2 - 0.14 * round; round++;
      for (const s of team) {
        s.think = t + 0.17 + rng() * 0.38;
        s.leap = rng() < 0.76 ? drop - 0.68 - rng() * 0.28 : Infinity;
      }
    }
    raise(0);
    function bot(s, t) {
      if (t < s.think) return { x: 0, y: 0 };
      const d = dist(s, target), dir = d > 9 ? unit(target.x - s.x, target.y - s.y) : { x: 0, y: 0 };
      if (t >= s.leap && d < 121 && t < drop - 0.43) { s.leap = Infinity; dir.a = true; }
      return dir;
    }
    function stepPlayer(s, key, h, t) {
      s.cool = Math.max(0, s.cool - h); s.stun = Math.max(0, s.stun - h);
      if (key.a && !s.cool && !s.stun) {
        s.air = 0.42; s.cool = 0.95; fx.squash(s.p.id, 'jump'); fx.sfx('jump');
      }
      if (s.air) {
        s.air = Math.max(0, s.air - h); s.lift = 32 * Math.sin(Math.PI * s.air / 0.42);
        if (!s.air) { s.wave = t; fx.squash(s.p.id, 'land'); }
      }
      s.move = !s.stun && !!(key.x || key.y);
      if (s.move) s.face = key;
      const speed = s.stun ? 0 : s.air ? 218 : 180;
      const x = s.x + (speed * key.x + s.vx) * h, y = s.y + (speed * key.y + s.vy) * h;
      // 이웃한 기둥 사이를 한 틱에 건널 수 있도록 이음새는 열린 바닥으로 취급한다.
      if (tiles.some(tile => edge({ x, y }, tile) <= R + 0.001)) { s.x = x; s.y = y; }
      s.vx *= 0.89; s.vy *= 0.89;
    }
    function land(s) {
      fx.burst(s.x, project(s.y), seatColor(s.p), 8);
      for (const q of team) if (q !== s && !q.out && q.lift < 8 && dist(s, q) < 73) {
        const dir = unit(q.x - s.x, q.y - s.y);
        q.vx += 385 * dir.x; q.vy += 385 * dir.y; q.stun = 0.17;
        fx.shake(0.16); fx.sfx('hit');
      }
    }
    function sink(t) {
      fx.shake(0.42); fx.hitStop(56); fx.sfx('power_shot');
      for (const tile of tiles) if (tile !== target) fx.burst(tile.x, project(tile.y), '#FF9938', 7);
      const order = shuffle(team.filter(s => !s.out), rng).sort((a, b) => edge(a, target) - edge(b, target));
      for (const [i, s] of order.entries()) {
        s.score = round * 10 - i;
        if (i && edge(s, target) > R) eliminate(s, t, fx, project(s.y));
        s.move = false; s.lift = s.air = s.vx = s.vy = 0;
      }
      if (round === 8 || (team.length > 1 && order.filter(s => !s.out).length === 1)) end = t + 0.83;
    }
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Hexagon Olympus', hint: 'Match the flag!   •   A to jump and bump on landing', layout: [320, 301],
      step(h, humans, flow) {
        const t = flow.st.playT;
        if (t >= end) return flow.finish();
        if (t >= drop + 1.14) raise(t);
        if (t >= drop) {
          if (!dropped) { dropped = true; sink(t); }
          return;
        }
        for (const [i, s] of team.entries()) if (!s.out) stepPlayer(s, humans[i] ? stick(humans[i]) : bot(s, t), h, t);
        contacts(team, 45, () => {});
        for (const s of team) if (!s.out && s.wave === t) land(s);
      },
      result: () => survival(team, s => s.score),
      hud(g, t, flow, viewer) {
        if (flow.st.phase !== 'count') signal(g, host, target, t - start, fx.t);
        watching(g, viewer, view, 454);
        label(g, t >= drop ? 'SINK!' : `Drop in ${(drop - t).toFixed(1)} s`, 566, 14, 13, t > drop - 0.5 ? '#FFA56B' : '#FFF6DF');
      },
      draw(g, t, flow, viewer) {
        view = follow(viewer, flow.st.rawPlayT, 1.30);
        g.save(); view?.camera.apply(g);
        const age = t - drop, sink = clamp(Math.min(age / 0.37, (1.14 - age) / 0.37), 0, 1);
        for (let i = 0; i < 23; i++) {
          const y = 351 - (i * 73 + fx.t * 39) % 241;
          star(g, (i * 139 + 15 * Math.sin(fx.t + i)) % 640, y, 1 + i % 3, '#FFCC65');
        }
        // 같은 높이에서는 안쪽부터 그려 옆 기둥의 전면이 발판을 덮지 않게 한다.
        for (const tile of depthOrder) {
          if (tile !== target) pillar(g, tile, sink, false, fx.t);
          else if (!sink) pillar(g, target, 0, t >= start + 0.22, fx.t);
        }
        if (sink) pillar(g, target, 0, true, fx.t);
        for (const s of team) {
          if (s.out) fall(g, fx, s, project(s.y));
          else if (t - s.wave < 0.3) {
            const r = 15 + (t - s.wave) * 190;
            oval(g, s.x, project(s.y), r, r * DEPTH, null, seatColor(s.p), 3);
          }
        }
        cast(g, fx, team.map(s => ({ ...s, y: project(s.y) })), t, view, viewer,
          [{ x: 75, y: 77, w: 76, h: 43 }]);
      },
    });
  },
};

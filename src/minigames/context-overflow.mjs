// Context Overflow (4way): a block slides over your column; A drops it. Overhang is cut, so the stack narrows.
// Miss the stack entirely and your context overflows (you are out). Tallest stack after 30 s, or last one standing, wins.
import {
  PAL, createFlow, cpuDelay, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawTimeHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const COL_W = 150;
const BASE_Y = 300;        // top of the base plinth
const BH = 12;             // block height
const BASE_W = 104;
const HOVER = 66;          // sliding block hovers this far above the stack top
const DROP_T = 0.16;
const MIN_W = 6;

export default {
  id: 'context-overflow',
  title: 'Context Overflow',
  kind: '4way',
  rules: 'Drop each sliding block onto your stack. Overhang is cut off; miss completely and you overflow. Tallest stack after 30 s or last one standing wins.',
  controls: 'A: drop block',
  durationSec: 34,
  create(ctx) {
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const gap = Math.round((640 - n * COL_W) / (n + 1));
    const S = players.map((p, i) => {
      const cx = gap + i * (COL_W + gap) + COL_W / 2;
      return {
        p, cx, stack: [{ x: cx - BASE_W / 2, w: BASE_W }], out: false, outAt: 0, cam: 0, camT: 0,
        block: null, drop: null, cuts: [], pops: [], hop: 0, px: cx, pvx: 0, anim: 0, walkIn: 0,
        cpu: { aim: 0, readyAt: 0 },
      };
    });
    let time = 0;

    const top = (s) => s.stack[s.stack.length - 1];
    const height = (s) => s.stack.length - 1;
    const topY = (s) => BASE_Y - height(s) * BH; // y of the top surface (world)

    function newBlock(s) {
      const w = Math.round(48 + rng() * 62);
      const dir = rng() < 0.5 ? -1 : 1;
      const speed = 70 + height(s) * 7 + rng() * 25;
      const range = COL_W / 2 - 4;
      s.block = { x: s.cx - w / 2 + dir * -range * 0.6, w, dir, speed, range };
      if (s.p.cpu) {
        const big = rng() < 0.12; // occasional fumble
        s.cpu.aim = (rng() - 0.5) * (big ? 70 : 12 + height(s) * 1.2 + speed * 0.06);
        s.cpu.readyAt = time + cpuDelay(rng) + rng() * 0.4;
      }
    }

    function drop(s) {
      const b = s.block;
      s.block = null;
      s.drop = { x: b.x, w: b.w, y: topY(s) - HOVER, t: 0 };
      s.hop = 0.001;
      ctx.sfx && ctx.sfx('whoosh');
    }

    function land(s) {
      const d = s.drop; s.drop = null;
      const t = top(s);
      const l = Math.max(d.x, t.x), r = Math.min(d.x + d.w, t.x + t.w);
      const y = topY(s) - BH;
      if (Math.abs((d.x + d.w / 2) - (t.x + t.w / 2)) <= 2 && d.w >= t.w - 2) {
        // perfect: snap onto the top, keep the width
        s.stack.push({ x: t.x, w: t.w, perfect: true });
        s.pops = [{ t: 0, txt: 'PERFECT', c: PAL.white }];
        ctx.sfx && ctx.sfx('coin_gain');
      } else if (r - l >= MIN_W) {
        if (d.x < l) s.cuts.push({ x: d.x, w: l - d.x, y, vy: 0, vx: -40, t: 0 });
        if (d.x + d.w > r) s.cuts.push({ x: r, w: d.x + d.w - r, y, vy: 0, vx: 40, t: 0 });
        s.stack.push({ x: l, w: r - l });
        s.pops = [{ t: 0, txt: '+1', c: seatCol(s.p) }];
        ctx.sfx && ctx.sfx('step');
      } else {
        s.cuts.push({ x: d.x, w: d.w, y, vy: 0, vx: d.x < t.x ? -60 : 60, t: 0 });
        s.out = true; s.outAt = time;
        s.pops.push({ t: 0, txt: 'OVERFLOW!', c: PAL.red });
        ctx.sfx && ctx.sfx('coin_lose');
        return;
      }
      newBlock(s);
    }

    function step(h, humans, flow) {
      time += h;
      S.forEach((s, i) => {
        s.anim += h;
        animate(s, h);
        if (s.out) return;
        if (s.drop) {
          s.drop.t += h;
          if (s.drop.t >= DROP_T) land(s);
          return;
        }
        if (!s.block) { newBlock(s); return; }
        const b = s.block;
        b.x += b.dir * b.speed * h;
        const c = b.x + b.w / 2 - s.cx;
        if (c > b.range) { b.x = s.cx + b.range - b.w / 2; b.dir = -1; }
        if (c < -b.range) { b.x = s.cx - b.range - b.w / 2; b.dir = 1; }
        let press;
        if (s.p.cpu) {
          const tc = top(s).x + top(s).w / 2;
          press = time >= s.cpu.readyAt && Math.abs(b.x + b.w / 2 - (tc + s.cpu.aim)) <= b.speed * h * 0.6 + 0.5;
        } else press = humans[i].pressed.a;
        if (press) drop(s);
      });
      const alive = S.filter((s) => !s.out).length;
      if (alive === 0 || (n > 1 && alive === 1)) flow.finish();
    }

    function animate(s, h) {
      // player walks under the sliding block on the stack top
      const t = top(s);
      const want = s.block ? s.block.x + s.block.w / 2 : s.px;
      const tx = Math.max(t.x + 6, Math.min(t.x + t.w - 6, want));
      const d = tx - s.px;
      const mv = Math.sign(d) * Math.min(Math.abs(d), 120 * h);
      s.pvx = Math.abs(d) > 1 ? Math.sign(d) : 0;
      s.px += mv;
      if (s.hop > 0) { s.hop += h; if (s.hop > 0.34) s.hop = 0; }
      // camera: keep the top surface below y=150 on screen
      const want2 = Math.max(0, 150 - topY(s));
      s.cam += (want2 - s.cam) * Math.min(1, h * 6);
      s.cuts = s.cuts.filter((c) => { c.t += h; c.vy += 700 * h; c.y += c.vy * h; c.x += c.vx * h; return c.t < 1.2; });
      s.pops = s.pops.filter((q) => (q.t += h) < 0.9);
    }

    const flow = createFlow(ctx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; s.walkIn = Math.min(1, s.walkIn + h); animate(s, h); }); },
      result() {
        // last-standing first, then height, then who overflowed later
        const order = S.map((s, i) => i).sort((a, b) => {
          const A = S[a], B = S[b];
          if (A.out !== B.out) return A.out ? 1 : -1;
          if (height(B) !== height(A)) return height(B) - height(A);
          if (A.out && B.out && A.outAt !== B.outAt) return B.outAt - A.outAt;
          return a - b;
        });
        const k = (i) => `${S[i].out}|${height(S[i])}|${S[i].out ? S[i].outAt : 0}`;
        return { ranking: order.map((i) => players[i].id), winners: order.filter((i) => k(i) === k(order[0])).map((i) => players[i].id) };
      },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      drawOlympus(g, t, 228);
      S.forEach((s) => {
        const L = s.cx - COL_W / 2;
        g.save();
        g.beginPath(); g.rect(L, 28, COL_W, 296); g.clip();
        rect(g, L, 28, COL_W, 296, 'rgba(13,13,36,0.35)');
        const oy = Math.round(s.cam);
        // plinth
        rect(g, s.cx - BASE_W / 2 - 6, BASE_Y + oy, BASE_W + 12, 30, PAL.marbleDark);
        rect(g, s.cx - BASE_W / 2 - 6, BASE_Y + oy, BASE_W + 12, 3, PAL.marble);
        // stack
        s.stack.forEach((b, k) => {
          if (k === 0) return;
          const y = BASE_Y - k * BH + oy;
          if (y > 330) return;
          blockRect(g, b.x, y, b.w, s.out ? PAL.marbleDark : (k % 2 ? PAL.marble : PAL.marbleMid), seatCol(s.p), b.perfect);
        });
        s.cuts.forEach((c) => { g.globalAlpha = Math.max(0, 1 - c.t / 1.2); blockRect(g, c.x, c.y + oy, c.w, PAL.marbleMid, seatCol(s.p)); g.globalAlpha = 1; });
        const ty = topY(s) + oy;
        if (s.block) {
          const b = s.block;
          blockRect(g, b.x, ty - HOVER, b.w, PAL.white, seatCol(s.p));
          // guide ticks
          rect(g, b.x, ty - HOVER + BH + 2, 2, 4, seatCol(s.p));
          rect(g, b.x + b.w - 2, ty - HOVER + BH + 2, 2, 4, seatCol(s.p));
        }
        if (s.drop) {
          const k = Math.min(1, s.drop.t / DROP_T);
          blockRect(g, s.drop.x, ty - HOVER + (HOVER - BH) * k, s.drop.w, PAL.white, seatCol(s.p));
        }
        // player on top (jump arc while the block slides under)
        const hopY = s.hop > 0 ? Math.sin(Math.min(1, s.hop / 0.34) * Math.PI) * 26 : 0;
        const enter = Math.round((1 - Math.min(1, s.walkIn + (flow.st.phase === 'count' ? 0 : 1))) * 40);
        const feet = ty - hopY;
        drawPlayer(g, s.p, s.px - enter, feet, s.anim, {
          moving: (s.pvx !== 0 || enter > 0) && hopY === 0, air: hopY > 0, flip: s.pvx < 0, stunned: s.out, alpha: s.out ? 0.6 : 1, groundY: ty,
        });
        tag(g, s.p, s.px - enter, feet - 52);
        s.pops.forEach((q) => text(g, q.txt, s.cx, ty - 76 - q.t * 24, { size: q.txt.length > 3 ? 11 : 14, align: 'center', color: q.c }));
        g.restore();
        // column frame
        rect(g, L - 2, 28, 2, 296, PAL.stoneHi); rect(g, L + COL_W, 28, 2, 296, PAL.stoneHi);
        // score
        panel(g, L, 326, COL_W, 30, PAL.deep, s.out ? PAL.marbleDark : seatCol(s.p));
        text(g, shortName(s.p, 10), L + 8, 345, { size: 10, color: s.out ? PAL.marbleMid : PAL.text });
        text(g, s.out ? 'OUT' : String(height(s)), L + COL_W - 8, 347, { size: 15, mono: true, align: 'right', color: s.out ? PAL.red : PAL.white });
      });
      drawTimeHud(g, 'Context Overflow', flow);
      drawCountdown(g, flow);
      drawFinish(g, flow, players);
    }

    return { update: (dt) => flow.update(dt), draw, dispose() {} };
  },
};

function blockRect(g, x, y, w, fill, edge, perfect) {
  const X = Math.round(x), Y = Math.round(y), W = Math.max(1, Math.round(w));
  rect(g, X, Y, W, BH, PAL.deep);
  rect(g, X + 1, Y + 1, Math.max(0, W - 2), BH - 2, fill);
  rect(g, X + 1, Y + BH - 3, Math.max(0, W - 2), 2, edge);
  if (perfect) rect(g, X + 2, Y + 2, Math.max(0, W - 4), 1, PAL.white);
}

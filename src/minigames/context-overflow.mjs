// Context Overflow (4way): a block slides over your column; A drops it. Overhang is cut, so the stack narrows.
// Miss the stack and your context overflows: REBOOT (stack cut to 50 %, back in after 2.0 s; mash A to shorten it).
// 3 PERFECTs in a row = STREAK: +8 px width back and a bonus block. Last 5 s: double blocks (+2) slide x1.3 faster.
// Tallest stack after 30 s wins. qa/fun/plan.md section 5: (1) reboot, not out, (2) streaks pay, (3) last-5 doubles
// plus a column scroll that keeps the top block clear of the HUD.
import {
  PAL, JUICE, makeJuice, createFlow, flowSec, rankBy, cpuDelay, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawBg, drawHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const COL_W = 150;
const BASE_Y = 300;        // top of the base plinth
const BH = 12;             // block height per unit
const BASE_W = 104;
const HOVER = 76;          // sliding block hovers this far above the stack top (clear of the P# tag)
const DROP_T = 0.16;
const MIN_W = 6;
const TOP_MIN = 120 + HOVER; // column scroll keeps the sliding block at y >= 120
const REBOOT = { sec: 2.0, mash: 0.25, min: 0.8, keep: 0.5 };
const STREAK = { n: 3, grow: 8 };
const LAST5 = { units: 2, speed: 1.3 };
// block colours picked up from the emerald library background (C2: marble tint with a dark outline)
const BLOCK_A = '#CFE8DA', BLOCK_B = '#93C4AE';

export default {
  id: 'context-overflow',
  title: 'Context Overflow',
  kind: '4way',
  rules: 'Drop each sliding block onto your stack with A. Overhang is cut off. Miss and you REBOOT: the stack is halved, mash A to get back in fast. 3 PERFECTs in a row win width back. Last 5 s: double blocks! Tallest stack after 30 s wins.',
  controls: 'A: drop block (mash A while rebooting)',
  durationSec: Math.ceil(flowSec(PLAY)),
  create(ctx) {
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const gap = Math.round((640 - n * COL_W) / (n + 1));
    const S = players.map((p, i) => {
      const cx = gap + i * (COL_W + gap) + COL_W / 2;
      return {
        p, cx, stack: [{ x: cx - BASE_W / 2, w: BASE_W, u: 0 }], h: 0, lastUp: 0, cam: 0, streak: 0,
        reboot: 0, rebootLen: 0, mashes: 0, reboots: 0, quake: 0,
        block: null, drop: null, cuts: [], hop: 0, px: cx, pvx: 0, anim: 0, walkIn: 0,
        cpu: { aim: 0, readyAt: 0, mashAt: 0 },
      };
    });
    let time = 0;

    const top = (s) => s.stack[s.stack.length - 1];
    const topY = (s) => BASE_Y - s.h * BH; // y of the top surface (world)

    function newBlock(s, fast) {
      const w = Math.round(48 + rng() * 62);
      const dir = rng() < 0.5 ? -1 : 1;
      const speed = 70 + s.h * 7 + rng() * 25;
      const range = COL_W / 2 - 4;
      s.block = { x: s.cx - w / 2 + dir * -range * 0.6, w, dir, speed, range };
      if (s.p.cpu) {
        const big = rng() < 0.12; // occasional fumble
        s.cpu.aim = (rng() - 0.5) * (big ? 70 : 12 + s.h * 1.2 + speed * (fast ? 0.09 : 0.06));
        s.cpu.readyAt = time + cpuDelay(rng) + rng() * 0.4;
      }
    }

    function drop(s, units) {
      const b = s.block;
      s.block = null;
      s.drop = { x: b.x, w: b.w, u: units, t: 0 };
      s.hop = 0.001;
      fx.sfx('whoosh', s.p.id); fx.squash(s.p.id, 'jump');
    }

    function push(s, b) { s.stack.push(b); s.h += b.u; s.lastUp = time; }

    function land(s, fast) {
      const d = s.drop; s.drop = null;
      const t = top(s);
      const l = Math.max(d.x, t.x), r = Math.min(d.x + d.w, t.x + t.w);
      const y = topY(s) - BH * d.u;
      const head = topY(s) - 70 - BH * d.u;
      fx.squash(s.p.id, 'land');
      if (Math.abs((d.x + d.w / 2) - (t.x + t.w / 2)) <= 2 && d.w >= t.w - 2) {
        // perfect: snap onto the top, keep the width
        push(s, { x: t.x, w: t.w, u: d.u, perfect: true });
        s.streak++;
        fx.burst(s.cx, y, PAL.white, 10);
        if (s.streak >= STREAK.n) {
          s.streak = 0;
          const w = Math.min(BASE_W, t.w + STREAK.grow);
          push(s, { x: t.x + t.w / 2 - w / 2, w, u: 1, perfect: true, streak: true });
          fx.pop(s.p.id, 'STREAK x3', s.cx, head - 16, PAL.white, JUICE.POP.big);
          fx.pop(s.p.id, `+${d.u + 1}`, s.cx, head);
          fx.burst(s.cx, y - BH, seatCol(s.p), 18); s.quake = Math.min(1, s.quake + JUICE.SHAKE.big);
          fx.sfx('star', s.p.id);
        } else {
          fx.pop(s.p.id, 'PERFECT', s.cx, head - 16, PAL.white);
          fx.pop(s.p.id, `+${d.u}`, s.cx, head);
          fx.sfx('coin_gain', s.p.id);
        }
      } else if (r - l >= MIN_W) {
        if (d.x < l) s.cuts.push({ x: d.x, w: l - d.x, u: d.u, y, vy: 0, vx: -40, t: 0 });
        if (d.x + d.w > r) s.cuts.push({ x: r, w: d.x + d.w - r, u: d.u, y, vy: 0, vx: 40, t: 0 });
        push(s, { x: l, w: r - l, u: d.u });
        s.streak = 0;
        fx.pop(s.p.id, `+${d.u}`, s.cx, head);
        fx.sfx('step', s.p.id);
      } else {
        // OVERFLOW -> reboot: the stack is cut to 50 % height, back in after a mashable 2.0 s
        s.cuts.push({ x: d.x, w: d.w, u: d.u, y, vy: 0, vx: d.x < t.x ? -60 : 60, t: 0 });
        const keep = Math.floor(s.h * REBOOT.keep);
        while (s.h > keep && s.stack.length > 1) {
          const b = s.stack.pop(); s.h -= b.u;
          s.cuts.push({ x: b.x, w: b.w, u: b.u, y: topY(s) - b.u * BH, vy: -60 - s.cuts.length * 8, vx: (s.cuts.length % 2 ? -1 : 1) * 50, t: 0 });
        }
        s.streak = 0; s.reboots++;
        s.reboot = REBOOT.sec; s.rebootLen = REBOOT.sec; s.mashes = 0;
        s.cpu.mashAt = time + 0.3 + rng() * 0.2;
        fx.reaction(s.p.id, 'stun'); fx.flash(s.p.id);
        // column-local shake, no hit-stop: a global freeze/shake would move the three other columns (seat-map D2)
        s.quake = Math.min(1, s.quake + JUICE.SHAKE.bust);
        fx.burst(s.cx, y, JUICE.PART.koColor, JUICE.PART.ko);
        fx.pop(s.p.id, 'OVERFLOW!', s.cx, head - 16, PAL.red, JUICE.POP.big);
        fx.sfx('coin_lose', s.p.id);
        return;
      }
      newBlock(s, fast);
    }

    function step(h, humans, fl) {
      time += h;
      const fast = fl.tempo > 1;
      S.forEach((s, i) => {
        s.anim += h;
        animate(s, h);
        if (s.reboot > 0) {
          // mash A to shorten the reboot (min 0.8 s in total)
          const mash = s.p.cpu ? time >= s.cpu.mashAt : humans[i].pressed.a;
          if (mash) {
            if (s.p.cpu) s.cpu.mashAt = time + 0.14 + rng() * 0.12;
            const cut = Math.min(REBOOT.mash, s.reboot - Math.max(0, REBOOT.min - (s.rebootLen - s.reboot)));
            if (cut > 0) { s.reboot -= cut; s.mashes++; fx.sfx('menu_move', s.p.id); fx.squash(s.p.id, 'jump'); }
          }
          s.reboot = Math.max(0, s.reboot - h);
          if (s.reboot <= 0) {
            fx.reaction(s.p.id, null); fx.pop(s.p.id, 'BACK IN!', s.cx, topY(s) - 86, seatCol(s.p));
            fx.sfx('menu_ok', s.p.id); newBlock(s, fast);
          }
          return;
        }
        if (s.drop) {
          s.drop.t += h;
          if (s.drop.t >= DROP_T) land(s, fast);
          return;
        }
        if (!s.block) { newBlock(s, fast); return; }
        const b = s.block;
        const v = b.speed * (fast ? LAST5.speed : 1);
        b.x += b.dir * v * h;
        const c = b.x + b.w / 2 - s.cx;
        if (c > b.range) { b.x = s.cx + b.range - b.w / 2; b.dir = -1; }
        if (c < -b.range) { b.x = s.cx - b.range - b.w / 2; b.dir = 1; }
        let press;
        if (s.p.cpu) {
          const tc = top(s).x + top(s).w / 2;
          press = time >= s.cpu.readyAt && Math.abs(b.x + b.w / 2 - (tc + s.cpu.aim)) <= v * h * 0.6 + 0.5;
        } else press = humans[i].pressed.a;
        if (press) drop(s, fast ? LAST5.units : 1);
      });
      const hs = S.map((s) => s.h), best = Math.max(...hs);
      fx.crown(best > 0 && hs.filter((v) => v === best).length === 1 ? S[hs.indexOf(best)].p.id : null);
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
      s.quake = Math.max(0, s.quake - JUICE.SHAKE.decay * h);
      // column scroll: the top surface stays at y >= TOP_MIN, so the sliding block never reaches the HUD
      const want2 = Math.max(0, TOP_MIN - topY(s));
      s.cam += (want2 - s.cam) * Math.min(1, h * 6);
      s.cuts = s.cuts.filter((c) => { c.t += h; c.vy += 700 * h; c.y += c.vy * h; c.x += c.vx * h; return c.t < 1.2; });
    }

    const flow = createFlow(ctx, fx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; s.walkIn = Math.min(1, s.walkIn + h); animate(s, h); }); },
      // tallest first; a tie goes to whoever reached that height earlier
      result() { return rankBy(players, (i) => S[i].h, (i) => -S[i].lastUp); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      const card = flow.carding;
      const dbl = flow.playing && flow.timeLeft <= 5;
      fx.beginWorld(g);
      if (!drawBg(g, ctx.bg)) drawOlympus(g, t, 228);
      S.forEach((s) => {
        const L = s.cx - COL_W / 2;
        g.save();
        g.beginPath(); g.rect(L, 28, COL_W, 296); g.clip();
        // translucent column so the library art shows through (C2)
        g.globalAlpha = 0.4; rect(g, L, 28, COL_W, 296, PAL.deep); g.globalAlpha = 1;
        // column-local trauma shake (kit numbers: 6 px * trauma^2); deterministic, no rng
        const qa = JUICE.SHAKE.maxPx * s.quake * s.quake;
        if (qa > 0) g.translate(Math.round(qa * Math.sin(t * 188 + s.cx)), Math.round(qa * Math.sin(t * 145 + s.cx * 2)));
        const oy = Math.round(s.cam);
        // plinth
        rect(g, s.cx - BASE_W / 2 - 7, BASE_Y + oy - 1, BASE_W + 14, 32, PAL.deep);
        rect(g, s.cx - BASE_W / 2 - 6, BASE_Y + oy, BASE_W + 12, 30, PAL.marbleDark);
        rect(g, s.cx - BASE_W / 2 - 6, BASE_Y + oy, BASE_W + 12, 3, PAL.marble);
        // stack
        let acc = 0;
        s.stack.forEach((b, k) => {
          if (k === 0) return;
          acc += b.u;
          const y = BASE_Y - acc * BH + oy;
          if (y > 330) return;
          blockRect(g, b.x, y, b.w, b.u, s.reboot > 0 ? PAL.marbleDark : (k % 2 ? BLOCK_A : BLOCK_B), seatCol(s.p), b.perfect);
        });
        s.cuts.forEach((c) => { g.globalAlpha = Math.max(0, 1 - c.t / 1.2); blockRect(g, c.x, c.y + oy, c.w, c.u, BLOCK_B, seatCol(s.p)); g.globalAlpha = 1; });
        const ty = topY(s) + oy;
        if (s.block) {
          const b = s.block, u = dbl ? LAST5.units : 1;
          blockRect(g, b.x, ty - HOVER - (u - 1) * BH, b.w, u, PAL.white, seatCol(s.p));
          rect(g, b.x, ty - HOVER + BH + 2, 2, 4, seatCol(s.p));
          rect(g, b.x + b.w - 2, ty - HOVER + BH + 2, 2, 4, seatCol(s.p));
        }
        if (s.drop) {
          const k = Math.min(1, s.drop.t / DROP_T);
          blockRect(g, s.drop.x, ty - HOVER - (s.drop.u - 1) * BH + (HOVER - BH) * k, s.drop.w, s.drop.u, PAL.white, seatCol(s.p));
        }
        if (!card) {
          // player on top (jump arc while the block slides under)
          const hopY = s.hop > 0 ? Math.sin(Math.min(1, s.hop / 0.34) * Math.PI) * 26 : 0;
          const enter = Math.round((1 - Math.min(1, s.walkIn + (flow.st.phase === 'count' ? 0 : 1))) * 40);
          const feet = ty - hopY;
          drawPlayer(g, s.p, s.px - enter, feet, s.anim, {
            fx, moving: (s.pvx !== 0 || enter > 0) && hopY === 0, air: hopY > 0, flip: s.pvx < 0, groundY: ty,
          });
          tag(g, s.p, s.px - enter, feet - 52);
          if (fx.leader === s.p.id) fx.drawCrown(g, s.px - enter, feet - 63);
          if (s.reboot > 0) {
            // reboot panel with a shrinking bar and the A key cap to mash
            const by = Math.max(70, ty - 118);
            panel(g, s.cx - 52, by, 104, 30, PAL.deep, PAL.red);
            text(g, 'REBOOT', s.cx - 4, by + 13, { size: 10, align: 'center', color: PAL.red });
            rect(g, s.cx - 46, by + 19, 84, 5, PAL.stone);
            rect(g, s.cx - 46, by + 19, Math.round(84 * s.reboot / s.rebootLen), 5, PAL.red);
            const up = Math.floor(t * 8) % 2;
            rect(g, s.cx + 30, by + 3 + up, 16, 14, PAL.white);
            text(g, 'A', s.cx + 38, by + 14 + up, { size: 10, align: 'center', color: PAL.deep, shadow: 0 });
          }
        }
        g.restore();
        // column frame (dark outline, C2)
        rect(g, L - 2, 28, 2, 296, PAL.deep); rect(g, L + COL_W, 28, 2, 296, PAL.deep);
      });
      fx.endWorld(g);
      fx.drawOverlay(g);
      if (!card) {
        S.forEach((s) => {
          const L = s.cx - COL_W / 2;
          panel(g, L, 326, COL_W, 30, PAL.deep, seatCol(s.p));
          text(g, shortName(s.p, 10), L + 8, 345, { size: 10, color: PAL.text });
          if (s.streak > 0) for (let k = 0; k < STREAK.n; k++) rect(g, L + 76 + k * 7, 338, 5, 5, k < s.streak ? PAL.white : PAL.stoneHi);
          text(g, String(s.h), L + COL_W - 8, 347, { size: 15, mono: true, align: 'right', color: s.reboot > 0 ? PAL.red : PAL.white });
        });
        if (dbl) text(g, 'DOUBLE BLOCKS +2!', 320, 50, { size: 14, align: 'center', color: PAL.white, shadowColor: PAL.red });
      }
      drawHud(g, 'Context Overflow', fx, flow);
      drawCountdown(g, flow, 'Press A to drop on your stack.  Miss = REBOOT (mash A)', 140);
      drawFinish(g, fx, flow, players, S.map((s) => `P${seatOf(s.p) + 1}: ${s.h}`).join('    '));
    }

    return { update: (dt) => flow.update(dt), draw, dispose() {} };
  },
};

function blockRect(g, x, y, w, u, fill, edge, perfect) {
  const X = Math.round(x), Y = Math.round(y), W = Math.max(1, Math.round(w)), H = BH * (u || 1);
  rect(g, X, Y, W, H, PAL.deep);
  rect(g, X + 1, Y + 1, Math.max(0, W - 2), H - 2, fill);
  rect(g, X + 1, Y + H - 3, Math.max(0, W - 2), 2, edge);
  if (u > 1) rect(g, X + 1, Y + BH - 1, Math.max(0, W - 2), 1, edge);
  if (perfect) rect(g, X + 2, Y + 2, Math.max(0, W - 4), 1, PAL.white);
}

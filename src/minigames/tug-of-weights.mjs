// N6 Tug of Weights — duel (qa/fun/plan.md section 6). Alternate LEFT/RIGHT to pull the glowing "open weights"
// crate toward you; the same key twice is a SLIP (0.3 s stumble). Drag the crate 120 px to your side to win, or have
// it on your side when the 15 s run out. Last 5 s: each pull is worth 9 px instead of 6.
//
// Duel = 2 players (left vs right). With 3-4 players every player pulls along its own direction (evenly spaced
// around the crate) and the crate moves in 2-D; for 2 players that is exactly the left/right tug.
// Skill only: no random rule. ctx.rng drives only the CPU pull rhythm/slips (and the juice kit's one call).
// Result: ranking by how far the crate sits toward each player; a dead-level crate is a tie and every tied player
// is in `winners` (the board maps winners.length !== 1 to duel winner null).
//
// Timing: the whole rule simulation (pulls, CPU rhythm, the 15 s clock) runs on RAW dt in fixed steps, so hit-stop
// and slow-mo never change the result; the juice sim dt only eases the drawn crate and the cosmetic effects.
import { createJuice, JUICE, seatColor } from './lib-fx/juice.mjs';
import {
  PAL, STEP, COUNT_SEC, makeTicker, keys, resultByScore, rect, text, panel, headTag,
  drawBackdrop, drawBg, drawFloor, drawCountdown, label, shadow,
} from './lib-new-duel/common.mjs';

export const TUG = Object.freeze({
  play: 15, pull: 6, pullLast5: 9, win: 120, slip: 0.3,
  cpuHz: Object.freeze([7, 9]), cpuSlip: 0.05, cpuWave: 0.12, cpuPeriod: Object.freeze([3, 5]),
});
const CX = 320, CY = 236, RY = 0.62, REACH = 150;

export default {
  id: 'tug-of-weights',
  title: 'Tug of Weights',
  kind: 'duel',
  rules: 'Alternate LEFT and RIGHT to drag the open-weights crate to your side. Same key twice = slip!',
  controls: 'Alternate left / right. Same key twice = slip (0.3 s stumble)',
  durationSec: 20, // 2.4 countdown + 15 play + 0.6 slow-mo + 1.3 finish card (+ one frame)

  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = createJuice(ctx, { enabled: ctx.juice !== false });
    const rng = ctx.rng;
    const n = ctx.players.length;
    const S = ctx.players.map((p, i) => {
      const a = Math.PI + (i * 2 * Math.PI) / n;
      const dir = { x: Math.round(Math.cos(a) * 1e9) / 1e9, y: Math.round(Math.sin(a) * 1e9) / 1e9 };
      return {
        p, dir, last: null, stumble: 0, queue: [], pulls: 0, slips: 0, pullT: -9, slipT: -9,
        cpu: p.cpu ? {
          hz: TUG.cpuHz[0] + (TUG.cpuHz[1] - TUG.cpuHz[0]) * rng(),
          period: TUG.cpuPeriod[0] + (TUG.cpuPeriod[1] - TUG.cpuPeriod[0]) * rng(),
          phase: rng() * Math.PI * 2,
          next: 0.12 + 0.15 * rng(), // first pull after GO (reaction)
        } : null,
      };
    });
    const crate = { x: 0, y: 0 }, shown = { x: 0, y: 0 };
    const tick = makeTicker();
    let t = 0, tp = 0, left = TUG.play, phase = 'count', beep = 4, cardT = 0, last5On = false;
    let result = null, how = '', leader = null;

    const proj = (s) => crate.x * s.dir.x + crate.y * s.dir.y;
    const home = (s) => ({ x: CX + s.dir.x * REACH, y: CY + s.dir.y * REACH * RY });

    function press(s, key) {
      const h = home(s);
      if (s.last === key) {
        s.stumble = TUG.slip; s.slips++; s.slipT = t; // `last` stays: the same key keeps slipping until you alternate
        fx.reaction(s.p.id, 'stun'); fx.flash(s.p.id);
        fx.hitStop(JUICE.HITSTOP_MS.wrong); fx.shake(JUICE.SHAKE.stun);
        fx.pop(s.p.id, 'SLIP!', h.x, h.y - 62, PAL.red, JUICE.POP.big);
        fx.sfx('wrong', s.p.id);
        return;
      }
      s.last = key; s.pulls++; s.pullT = t;
      const v = last5On ? TUG.pullLast5 : TUG.pull;
      crate.x += s.dir.x * v; crate.y += s.dir.y * v;
      fx.squash(s.p.id, 'jump');
      fx.sfx('tick', s.p.id);
      if (s.pulls % 4 === 0) fx.burst(h.x - s.dir.x * 14, h.y, PAL.marbleD, 4);
    }

    function updateLeader() {
      let best = null, bv = 0.5, tie = false;
      for (const s of S) { const v = proj(s); if (v > bv + 1e-9) { best = s; bv = v; tie = false; } else if (Math.abs(v - bv) <= 1e-9) tie = true; }
      const id = best && !tie ? best.p.id : null;
      if (id !== leader) {
        leader = id; fx.crown(id);
        if (id) { const h = home(best); fx.pop(id, 'LEAD!', h.x, h.y - 78, seatColor(best.p)); }
      }
    }

    function decide(reached) {
      result = resultByScore(ctx.players, (p) => proj(S.find((s) => s.p.id === p.id)));
      how = reached ? 'DRAGGED IN!' : result.winners.length > 1 ? 'DEAD EVEN — TIE!' : 'TIME! CRATE SIDE WINS';
      const w = S.filter((s) => result.winners.includes(s.p.id));
      const cx = CX + crate.x, cy = CY + crate.y * RY;
      fx.shake(reached ? JUICE.SHAKE.ko : JUICE.SHAKE.big);
      fx.burst(cx, cy, w.length === 1 ? seatColor(w[0].p) : PAL.white, 20);
      for (const s of S) if (!result.winners.includes(s.p.id)) fx.reaction(s.p.id, reached ? 'ko' : 'lose');
      fx.slowmo();
      phase = 'slow';
    }

    function step(h, human) {
      t += h;
      if (phase === 'count') {
        const k = Math.ceil((COUNT_SEC - t) / (COUNT_SEC / 3));
        if (k < beep && k > 0) { beep = k; fx.sfx('tick'); }
        if (t >= COUNT_SEC) { phase = 'play'; tp = 0; ctx.sfx && ctx.sfx('start'); }
        return;
      }
      if (phase === 'play') {
        tp += h; left = Math.max(0, TUG.play - tp);
        fx.last5(left);
        if (!last5On && left <= JUICE.LAST5.at) { last5On = true; fx.pop('crate', 'PULL x1.5!', CX, CY + 40, PAL.red, JUICE.POP.big); }
        for (const s of S) {
          if (s.stumble > 0) { s.stumble -= h; if (s.stumble <= 0) { s.stumble = 0; fx.reaction(s.p.id, null); } }
          if (s.stumble > 0) continue;
          if (s.cpu) {
            if (tp >= s.cpu.next) {
              const want = s.last === 'left' ? 'right' : 'left';
              const key = rng() < TUG.cpuSlip && s.last ? s.last : want;
              press(s, key);
              const hz = s.cpu.hz * (1 + TUG.cpuWave * Math.sin(s.cpu.phase + (2 * Math.PI * tp) / s.cpu.period));
              s.cpu.next = tp + 1 / hz + (s.stumble > 0 ? s.stumble : 0);
            }
          } else if (s.queue.length) {
            press(s, s.queue.shift());
          }
        }
        updateLeader();
        if (S.some((s) => proj(s) >= TUG.win - 1e-9)) decide(true);
        else if (left <= 0) decide(false);
        return;
      }
      if (phase === 'slow') {
        if (!fx.slowmoActive) { phase = 'card'; cardT = 0; fx.finish(result); ctx.sfx && ctx.sfx('finish'); }
        return;
      }
      if (phase === 'card') { cardT += h; if (cardT >= JUICE.CARD.hold) phase = 'done'; }
    }

    return {
      update(dt) {
        dt = Math.max(0, Number(dt) || 0);
        const sim = fx.update(dt);
        const k = 1 - Math.exp(-18 * sim);
        shown.x += (crate.x - shown.x) * k; shown.y += (crate.y - shown.y) * k;
        if (phase === 'done') return result;
        for (const s of S) {
          if (s.cpu) continue;
          if (phase !== 'play' || s.stumble > 0) { s.queue.length = 0; continue; } // presses while stumbling are lost
          const k = keys(ctx, s.p), L = k.pressed('left'), R = k.pressed('right');
          if (L && R) s.queue.push(s.last || 'left', s.last === 'right' ? 'left' : 'right'); // both at once: one pull then a slip
          else if (L) s.queue.push('left');
          else if (R) s.queue.push('right');
        }
        const steps = tick.take(dt);
        for (let i = 0; i < steps && phase !== 'done'; i++) step(STEP);
        return phase === 'done' ? result : null;
      },

      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.1)) { drawBackdrop(g, W, H, 128); drawFloor(g, 0, 128, W, H - 128); }
        if (phase === 'card' || phase === 'done') {
          fx.drawFinishCard(g, result, ctx.players, how);
          return;
        }
        fx.beginWorld(g);
        // win marks (120 px toward each player) and the centre line
        for (const s of S) {
          const mx = CX + s.dir.x * TUG.win, my = CY + s.dir.y * TUG.win * RY;
          const px = -s.dir.y, py = s.dir.x * RY;
          if (ctx.bg) for (let k = -3; k <= 3; k++) rect(g, mx + px * k * 6 - 3, my + py * k * 6 - 3, 6, 6, PAL.deep);
          for (let k = -3; k <= 3; k++) rect(g, mx + px * k * 6 - 2, my + py * k * 6 - 2, 4, 4, seatColor(s.p));
        }
        if (ctx.bg) rect(g, CX - 2, CY - 41, 4, 66, PAL.deep);
        rect(g, CX - 1, CY - 40, 2, 64, PAL.peri2);
        // Multi-way pulls need headroom above the north tag and below the south player's feet.
        const panY = Math.max(-30, Math.min(18, shown.y * RY));
        const cx = CX + shown.x, cy = CY + shown.y * RY; // crate must still reach its win marks
        const SZ = n > 2 ? 52 : 72;
        // players are dragged along with the crate (the crate vs the seat-coloured win marks is the score)
        const spot = (s) => {
          const hm = home(s), lean = Math.max(0, 1 - (t - s.pullT) / 0.12) * 5;
          return { x: hm.x + shown.x - s.dir.x * lean, y: hm.y + panY };
        };
        // ropes
        for (const s of S) {
          const sp = spot(s);
          const hx = sp.x - s.dir.x * -14, hy = sp.y - Math.round(SZ * 0.42);
          const sag = s.stumble > 0 ? 12 : 2;
          const segs = 18;
          for (let k = 0; k <= segs; k++) {
            const u = k / segs;
            const x = hx + (cx - hx) * u, y = hy + (cy - 14 - hy) * u + sag * Math.sin(Math.PI * u);
            rect(g, x - 2, y - 2, 4, 4, k % 2 ? '#C89A62' : '#8C6A40');
          }
        }
        // crate: big glowing open-weights box
        const hot = last5On && phase === 'play';
        const glow = 0.3 + 0.2 * Math.sin(t * 8);
        const a0 = g.globalAlpha;
        g.globalAlpha = a0 * glow; rect(g, cx - 40, cy - 56, 80, 62, hot ? PAL.red : PAL.peri); g.globalAlpha = a0;
        rect(g, cx - 32, cy - 48, 64, 48, '#6B4E2E');
        rect(g, cx - 29, cy - 45, 58, 42, '#A07A48');
        rect(g, cx - 29, cy - 26, 58, 4, '#6B4E2E');
        rect(g, cx - 2, cy - 45, 4, 42, '#6B4E2E');
        text(g, 'OPEN', cx, cy - 36, { size: 12, color: PAL.white });
        text(g, 'WEIGHTS', cx, cy - 13, { size: 11, color: PAL.white });
        // players
        for (const s of S) {
          const sp = spot(s);
          const flip = s.dir.x > 0.01;
          shadow(g, sp.x, sp.y, SZ * 0.59);
          fx.drawSprite(g, s.p, sp.x, sp.y, { frame: s.stumble > 0 ? 0 : 1 + (s.pulls % 2), flip, size: SZ });
          if (phase === 'play' && proj(s) <= -50) { // effort sweat when losing ground
            const k = Math.floor(t * 8) % 4;
            rect(g, sp.x + (flip ? -22 : 20), sp.y - SZ + 6 + k, 3, 4, '#9FD8FF');
          }
          headTag(g, s.p, sp.x, sp.y - SZ - 2);
          if (fx.leader === s.p.id) fx.drawCrown(g, sp.x, sp.y - SZ - 16);
        }
        fx.endWorld(g);
        // HUD
        fx.drawTimer(g, W / 2, 20, phase === 'count' ? TUG.play : left);
        if (n === 2) {
          const [a, b] = S;
          panel(g, 150, 38, 340, 14, PAL.deep, PAL.peri2);
          rect(g, 154, 42, 50, 6, seatColor(a.p)); rect(g, 436, 42, 50, 6, seatColor(b.p));
          const mx = 320 + Math.max(-1, Math.min(1, shown.x / TUG.win)) * 166;
          rect(g, mx - 3, 36, 6, 18, PAL.white);
          panel(g, 8, 7, 172, 26, PAL.deep, seatColor(a.p));
          panel(g, W - 180, 7, 172, 26, PAL.deep, seatColor(b.p));
          text(g, `${label(a.p)} ${a.p.name || ''}`, 94, 20, { size: 12, maxWidth: 154, color: PAL.white });
          text(g, `${label(b.p)} ${b.p.name || ''}`, W - 94, 20, { size: 12, maxWidth: 154, color: PAL.white });
        }
        if (phase === 'play' && tp < 3 && n === 2) text(g, 'ALTERNATE  LEFT / RIGHT  —  SAME KEY TWICE = SLIP', W / 2, H - 14, { size: 11, color: PAL.white });
        if (hot) text(g, 'PULL x1.5', n === 2 ? W / 2 : 72, n === 2 ? H - 14 : 20, { size: 12, color: PAL.red });
        fx.drawOverlay(g);
        drawCountdown(g, W, H, t, 'TUG OF WEIGHTS', 'Alternate LEFT / RIGHT. Same key twice = SLIP.',
          n === 2 ? { titleY: 85, numY: 139, y: 278 } : { titleY: 52, numX: 516, numY: 108, y: 92, x: 12, w: 268 });
      },

      dispose() {},
      get state() { return { phase, crate: { ...crate }, left, pulls: S.map((s) => s.pulls), slips: S.map((s) => s.slips) }; },
    };
  },
};

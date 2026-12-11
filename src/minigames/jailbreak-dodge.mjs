// jailbreak-dodge (1v3): the solo "prompt injector" walks a temple ledge and fires slow
// injection payloads down; the three dodge in the arena. One hit = out.
// Team wins if at least one survives 30 s; solo wins by knocking out all three.
import {
  PAL, clamp, rng as mkRng, makeSfx, readHuman, splitSolo, makeFlow, text, rect, panel,
  drawChar, shadow, headTag, drawTimer, drawFlowOverlay, drawBackdrop, drawFloor, drawColumn,
  names,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const LEDGE_Y = 92;           // solo feet y
const AR = { x0: 36, x1: 604, y0: 150, y1: 344 }; // dodger feet area
const SHOT_V = 150;           // px/s, slow
const COOLDOWN = 0.4;
const SOLO_V = 150;
const RUN_V = 105;
const HIT_R = 13;

export default {
  id: 'jailbreak-dodge',
  title: 'Jailbreak Dodge',
  kind: '1v3',
  rules: 'Solo injector fires jailbreak prompts from the ledge. The three dodge: one hit and you are out. Survive 30 s to win.',
  controls: 'Solo: left/right move, A fire. Team: arrows move.',
  durationSec: 35, // true max: 3 s countdown + 30 s play + 1.3 s FINISH hold = 34.3 s (D5)
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const R = mkRng(ctx);
    const sfx = makeSfx(ctx);
    const flow = makeFlow(ctx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    let clock = 0, outOrder = 0, result = null;

    const S = { p: solo, x: W / 2, vx: 0, cd: 0.6, t: 0, moving: false, flip: false,
      ai: { wait: R.react(), tx: W / 2, aimErr: 0, fireDelay: 0 } };
    const D = team.map((p, i) => ({
      p, x: AR.x0 + ((i + 1) * (AR.x1 - AR.x0)) / (team.length + 1), y: AR.y1 - 40 - (i % 2) * 50,
      out: false, outAt: 0, outRank: 0, t: 0, moving: false, flip: false, fall: 0,
      ai: { wait: R.react(), dx: 0, dy: 0, wx: 0, wy: 0, sloppy: 0 },
    }));
    const shots = [];
    const pops = [];

    function alive() { return D.filter((d) => !d.out); }

    function fire() {
      shots.push({ x: S.x, y: LEDGE_Y + 4, vy: SHOT_V, vx: 0, life: 0, glyph: R.int(0, 3) });
      S.cd = COOLDOWN; sfx('whoosh');
    }

    function soloStep(dt) {
      let mv = 0, wantFire = false;
      if (!solo.cpu) {
        const c = readHuman(ctx, solo);
        mv = (c.right ? 1 : 0) - (c.left ? 1 : 0);
        wantFire = c.pA || c.a;
      } else {
        const ai = S.ai;
        ai.wait -= dt;
        if (ai.wait <= 0) {
          ai.wait = R.react();
          const tg = alive();
          if (tg.length) {
            // pick nearest-in-x target, lead its motion with an imperfect estimate
            let best = tg[0];
            for (const d of tg) if (Math.abs(d.x - S.x) < Math.abs(best.x - S.x)) best = d;
            const tFly = (best.y - 20 - LEDGE_Y) / SHOT_V;
            const lead = best.lastVx ? best.lastVx * tFly * R.range(0.3, 1.0) : 0;
            ai.aimErr = R.chance(0.2) ? R.range(-40, 40) : R.range(-10, 10);
            ai.tx = clamp(best.x + lead + ai.aimErr, AR.x0, AR.x1);
          }
        }
        const dx = ai.tx - S.x;
        mv = Math.abs(dx) > 4 ? Math.sign(dx) : 0;
        if (Math.abs(dx) < 14 && S.cd <= 0) {
          ai.fireDelay += dt;
          if (ai.fireDelay > 0.08) { wantFire = true; ai.fireDelay = 0; }
        }
      }
      S.x = clamp(S.x + mv * SOLO_V * dt, AR.x0, AR.x1);
      S.moving = mv !== 0; if (mv) S.flip = mv < 0;
      S.cd -= dt;
      if (wantFire && S.cd <= 0) fire();
    }

    function threat(d) {
      // the shot most likely to hit d within ~0.9 s
      let best = null, bt = 1e9;
      for (const s of shots) {
        const cy = d.y - 20;
        if (s.y > cy + 6) continue;
        const t = (cy - s.y) / s.vy;
        if (t > 0.9) continue;
        if (Math.abs(s.x - d.x) < 26 && t < bt) { bt = t; best = s; }
      }
      return best;
    }

    function dodgerStep(d, dt) {
      if (d.out) { d.fall += dt; return; }
      let mx = 0, my = 0;
      if (!d.p.cpu) {
        const c = readHuman(ctx, d.p);
        mx = (c.right ? 1 : 0) - (c.left ? 1 : 0);
        my = (c.down ? 1 : 0) - (c.up ? 1 : 0);
      } else {
        const ai = d.ai;
        ai.wait -= dt;
        if (ai.wait <= 0) {
          ai.wait = R.react();
          const th = threat(d);
          if (th && !R.chance(0.1)) {
            // sidestep away from the shot, toward open space
            let dir = d.x >= th.x ? 1 : -1;
            if (d.x < AR.x0 + 30) dir = 1; else if (d.x > AR.x1 - 30) dir = -1;
            ai.dx = dir; ai.dy = R.chance(0.3) ? R.pick([-1, 1]) : 0;
          } else {
            // wander: drift away from the solo's x and keep apart from teammates
            if (R.chance(0.35)) {
              ai.wx = clamp(d.x + R.range(-120, 120), AR.x0 + 10, AR.x1 - 10);
              ai.wy = R.range(AR.y0 + 20, AR.y1 - 4);
            }
            if (Math.abs(S.x - d.x) < 50) ai.wx = clamp(d.x + (d.x > S.x ? 90 : -90), AR.x0, AR.x1);
            const dx = (ai.wx || d.x) - d.x, dy = (ai.wy || d.y) - d.y;
            ai.dx = Math.abs(dx) > 8 ? Math.sign(dx) : 0;
            ai.dy = Math.abs(dy) > 8 ? Math.sign(dy) : 0;
          }
        }
        mx = ai.dx; my = ai.dy;
      }
      const n = mx && my ? Math.SQRT1_2 : 1;
      const ox = d.x;
      d.x = clamp(d.x + mx * RUN_V * n * dt, AR.x0, AR.x1);
      d.y = clamp(d.y + my * RUN_V * n * dt, AR.y0, AR.y1);
      d.lastVx = dt > 0 ? (d.x - ox) / dt : 0;
      d.moving = !!(mx || my); if (mx) d.flip = mx < 0;
    }

    function shotsStep(dt) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.y += s.vy * dt; s.life += dt;
        let hit = false;
        for (const d of D) {
          if (d.out) continue;
          const cx = d.x, cy = d.y - 20;
          if (Math.abs(s.x - cx) < HIT_R && Math.abs(s.y - cy) < HIT_R + 8) {
            d.out = true; d.outAt = clock; d.outRank = ++outOrder; hit = true;
            sfx('coin_lose');
            pops.push({ x: cx, y: cy, t: 0, c: seatCol(d.p) });
            break;
          }
        }
        if (hit || s.y > H + 10) shots.splice(i, 1);
      }
      for (let i = pops.length - 1; i >= 0; i--) { pops[i].t += dt; if (pops[i].t > 0.6) pops.splice(i, 1); }
    }

    function decide() {
      const surv = alive();
      const teamWin = surv.length > 0;
      // eliminated later = better; survivors best
      const teamOrder = D.slice().sort((a, b) => {
        if (a.out !== b.out) return a.out ? 1 : -1;
        if (a.out && b.out && a.outRank !== b.outRank) return b.outRank - a.outRank;
        return a.p.index - b.p.index;
      }).map((d) => d.p.id);
      if (teamWin) {
        flow.finish(names(team) + ' survive!');
        result = { ranking: [...teamOrder, solo.id], winners: team.map((p) => p.id) };
      } else {
        flow.finish((solo.name || 'Solo') + ' jailbroke them all!');
        result = { ranking: [solo.id, ...teamOrder], winners: [solo.id] };
      }
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        const play = flow.step(dt);
        S.t += dt; for (const d of D) d.t += dt;
        if (play > 0) {
          clock += play;
          soloStep(play);
          for (const d of D) dodgerStep(d, play);
          shotsStep(play);
          if (!alive().length || flow.timeUp()) decide();
        } else if (flow.phase === 'finish') {
          for (let i = pops.length - 1; i >= 0; i--) { pops[i].t += dt; if (pops[i].t > 0.6) pops.splice(i, 1); }
        }
        if (flow.done) return result;
        return null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBackdrop(g, W, H);
        // temple pediment + ledge
        rect(g, 0, 40, W, 6, PAL.marbleD);
        for (let x = 20; x < W; x += 80) drawColumn(g, x, 46, 50);
        rect(g, 0, LEDGE_Y, W, 10, PAL.marble);
        rect(g, 0, LEDGE_Y + 10, W, 4, PAL.marbleD);
        // arena floor
        drawFloor(g, 16, AR.y0 - 30, W - 32, H - (AR.y0 - 30), 32);
        rect(g, 16, AR.y0 - 30, 4, H, PAL.peri2); rect(g, W - 20, AR.y0 - 30, 4, H, PAL.peri2);
        // laurel band label
        text(g, 'NO JAILBREAKS BEYOND THIS LINE', W / 2, AR.y0 - 22, { size: 8, color: PAL.peri2, shadow: false });

        // solo
        shadow(g, S.x, LEDGE_Y);
        drawChar(g, solo, S.x, LEDGE_Y, { moving: S.moving, t: S.t, flip: S.flip, air: S.cd > COOLDOWN - 0.12 });
        headTag(g, solo, S.x, LEDGE_Y - 50, ' SOLO');

        // dodgers sorted by y
        const order = D.slice().sort((a, b) => a.y - b.y);
        for (const d of order) {
          if (d.out) {
            if (d.fall < 0.9) {
              drawChar(g, d.p, d.x, d.y - d.fall * 30, { air: true, t: d.t, alpha: Math.max(0, 1 - d.fall), flip: d.flip });
            } else {
              text(g, 'OUT', d.x, d.y - 8, { size: 10, color: PAL.red });
            }
            continue;
          }
          shadow(g, d.x, d.y);
          drawChar(g, d.p, d.x, d.y, { moving: d.moving, t: d.t, flip: d.flip });
          headTag(g, d.p, d.x, d.y - 50);
        }
        // shots: red glitch payloads
        const glyphs = ['{}', '<|', '!!', '$$'];
        for (const s of shots) {
          rect(g, s.x - 7, s.y - 7, 14, 14, PAL.red);
          rect(g, s.x - 5, s.y - 5, 10, 10, '#8A1F3A');
          rect(g, s.x - 2, s.y - 14, 4, 6, 'rgba(242,109,109,0.5)');
          text(g, glyphs[s.glyph], s.x, s.y, { size: 7, color: PAL.white, shadow: false });
        }
        for (const p of pops) {
          const r = 6 + p.t * 40;
          g.save(); g.globalAlpha = Math.max(0, 1 - p.t / 0.6);
          rect(g, p.x - r, p.y - 2, r * 2, 4, p.c); rect(g, p.x - 2, p.y - r, 4, r * 2, p.c);
          g.restore();
        }
        // HUD
        drawTimer(g, W, flow);
        panel(g, 8, 4, 150, 22, PAL.deep, PAL.peri);
        text(g, 'SURVIVORS ' + alive().length + '/' + D.length, 83, 15, { size: 11, color: PAL.white });
        panel(g, W - 158, 4, 150, 22, PAL.deep, PAL.red);
        text(g, 'INJECTOR P' + (seatOf(solo) + 1), W - 83, 15, { size: 11, color: PAL.white });
        drawFlowOverlay(g, W, H, flow, 'JAILBREAK DODGE', 'Solo: move + A to fire  |  Team: dodge with 4 directions');
      },
      dispose() { shots.length = 0; pops.length = 0; },
    };
  },
};

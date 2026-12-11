// gpu-heist (1v3): the three raiders grab GPUs scattered in the vault and carry them to
// their bank on the left. The solo guard tags raiders: a tagged raider drops the GPU and is
// stunned 1 s. Raiders win if they bank the target (8 with three raiders) in 30 s.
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
const AR = { x0: 34, x1: 606, y0: 96, y1: 346 };   // feet area
const BANK = { x0: 34, x1: 112, y0: 120, y1: 330 };
const RUN_V = 116, CARRY_V = 94, GUARD_V = 118;
const STUN = 1.0, SAFE = 0.6, TAG_R = 20, GRAB_R = 16;
const GPU_ON_FLOOR = 6;

export default {
  id: 'gpu-heist',
  title: 'GPU Heist',
  kind: '1v3',
  rules: 'Raiders carry GPUs to the bank on the left. The guard tags raiders: tagged = drop the GPU, stunned 1 s. Bank enough GPUs in 30 s or the guard wins.',
  controls: 'Move: arrows (4 directions). Grab and bank happen on touch.',
  durationSec: 35, // true max: 3 s countdown + 30 s play + 1.3 s FINISH hold = 34.3 s (D5)
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const R = mkRng(ctx);
    const sfx = makeSfx(ctx);
    const flow = makeFlow(ctx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    const TARGET = Math.max(3, Math.round((8 * team.length) / 3));
    let banked = 0, result = null, stepClock = 0;

    const G = { p: solo, x: W - 80, y: (AR.y0 + AR.y1) / 2, t: 0, moving: false, flip: true, tags: 0, cd: 0,
      ai: { wait: R.react(), tx: W - 80, ty: 220, target: null } };
    const T = team.map((p, i) => ({
      p, x: BANK.x1 - 10, y: BANK.y0 + 30 + i * 70, t: 0, moving: false, flip: false,
      carry: null, stun: 0, safe: 0, banked: 0, drops: 0,
      ai: { wait: R.react(), tx: 0, ty: 0, mx: 0, my: 0, careless: 0 },
    }));
    const gpus = [];
    const fx = [];
    let gid = 0;

    function spawnGpu() {
      gpus.push({ id: ++gid, x: R.range(290, AR.x1 - 30), y: R.range(AR.y0 + 14, AR.y1 - 6), holder: null });
    }
    for (let i = 0; i < GPU_ON_FLOOR; i++) spawnGpu();
    const free = () => gpus.filter((q) => !q.holder);

    function move(o, mx, my, v, dt) {
      const n = mx && my ? Math.SQRT1_2 : 1;
      o.x = clamp(o.x + mx * v * n * dt, AR.x0, AR.x1);
      o.y = clamp(o.y + my * v * n * dt, AR.y0, AR.y1);
      o.moving = !!(mx || my); if (mx) o.flip = mx < 0;
    }
    const toward = (o, tx, ty, dead = 5) => [Math.abs(tx - o.x) > dead ? Math.sign(tx - o.x) : 0, Math.abs(ty - o.y) > dead ? Math.sign(ty - o.y) : 0];
    const inBank = (o) => o.x <= BANK.x1 && o.y >= BANK.y0 && o.y <= BANK.y1;

    function raiderAI(r, dt) {
      const ai = r.ai;
      ai.wait -= dt;
      if (ai.wait <= 0) {
        ai.wait = R.react();
        ai.careless = R.chance(0.15) ? 1 : 0; // sometimes ignores the guard
        if (r.carry) {
          ai.tx = BANK.x1 - 20; ai.ty = clamp(r.y, BANK.y0 + 10, BANK.y1 - 10);
        } else {
          // nearest GPU nobody else is heading for
          const taken = new Set(T.filter((o) => o !== r && o.ai.goal).map((o) => o.ai.goal));
          let best = null, bd = 1e9;
          for (const q of free()) {
            if (taken.has(q.id)) continue;
            const d = Math.hypot(q.x - r.x, q.y - r.y) + Math.hypot(q.x - G.x, q.y - G.y) * -0.35;
            if (d < bd) { bd = d; best = q; }
          }
          ai.goal = best ? best.id : null;
          if (best) { ai.tx = best.x; ai.ty = best.y; } else { ai.tx = 220; ai.ty = r.y; }
        }
        let [mx, my] = toward(r, ai.tx, ai.ty);
        const gd = Math.hypot(G.x - r.x, G.y - r.y);
        if (!ai.careless && gd < 70) {
          // veer away from the guard, perpendicular-ish
          const ax = r.x - G.x, ay = r.y - G.y;
          if (Math.abs(ay) > 4) my = Math.sign(ay);
          else my = r.y < (AR.y0 + AR.y1) / 2 ? 1 : -1;
          if (r.carry) mx = -1; else if (Math.sign(ax) !== 0 && mx === -Math.sign(ax)) mx = 0;
        }
        ai.mx = mx; ai.my = my;
      }
      return [ai.mx, ai.my];
    }

    function guardAI(dt) {
      const ai = G.ai;
      ai.wait -= dt;
      if (ai.wait <= 0) {
        ai.wait = R.react();
        const live = T.filter((r) => r.stun <= 0 && r.safe <= 0);
        let best = null, bs = 1e9;
        for (const r of live) {
          const d = Math.hypot(r.x - G.x, r.y - G.y) - (r.carry ? 140 : 0);
          if (d < bs) { bs = d; best = r; }
        }
        if (best) {
          const lead = best.carry ? R.range(0, 0.45) : R.range(0, 0.25);
          const vx = best.moving ? (best.carry ? -CARRY_V : 0) : 0;
          ai.tx = best.x + vx * lead + (R.chance(0.15) ? R.range(-40, 40) : 0);
          ai.ty = best.y + (R.chance(0.15) ? R.range(-40, 40) : 0);
        } else { ai.tx = 300; ai.ty = (AR.y0 + AR.y1) / 2; }
      }
      return toward(G, ai.tx, ai.ty, 3);
    }

    function stepPlay(dt) {
      // guard
      let gm;
      if (!solo.cpu) { const c = readHuman(ctx, solo); gm = [(c.right ? 1 : 0) - (c.left ? 1 : 0), (c.down ? 1 : 0) - (c.up ? 1 : 0)]; }
      else gm = guardAI(dt);
      move(G, gm[0], gm[1], GUARD_V, dt);
      G.x = Math.max(G.x, BANK.x1 + 6); // guard may not enter the bank
      G.cd -= dt;

      for (const r of T) {
        r.safe -= dt;
        if (r.stun > 0) { r.stun -= dt; r.moving = false; continue; }
        let m;
        if (!r.p.cpu) { const c = readHuman(ctx, r.p); m = [(c.right ? 1 : 0) - (c.left ? 1 : 0), (c.down ? 1 : 0) - (c.up ? 1 : 0)]; }
        else m = raiderAI(r, dt);
        move(r, m[0], m[1], r.carry ? CARRY_V : RUN_V, dt);
        if (r.carry) { r.carry.x = r.x; r.carry.y = r.y - 52; }
        // grab
        if (!r.carry) {
          for (const q of free()) {
            if (Math.abs(q.x - r.x) < GRAB_R && Math.abs(q.y - r.y) < GRAB_R) { q.holder = r; r.carry = q; sfx('item'); break; }
          }
        }
        // bank
        if (r.carry && inBank(r)) {
          gpus.splice(gpus.indexOf(r.carry), 1); r.carry = null; r.banked++; banked++;
          sfx('coin_gain'); fx.push({ x: r.x, y: r.y - 56, t: 0, s: '+1' });
          spawnGpu();
        }
        // tag
        if (G.cd <= 0 && r.safe <= 0 && !inBank(r) && Math.abs(G.x - r.x) < TAG_R && Math.abs(G.y - r.y) < TAG_R) {
          r.stun = STUN; r.safe = STUN + SAFE; G.tags++; G.cd = 0.25; sfx('coin_lose');
          fx.push({ x: r.x, y: r.y - 56, t: 0, s: 'TAG!' });
          if (r.carry) {
            const q = r.carry; q.holder = null; r.carry = null; r.drops++;
            q.x = clamp(r.x + 24, AR.x0 + 120, AR.x1 - 10); q.y = clamp(r.y, AR.y0 + 10, AR.y1 - 4);
          }
        }
      }
      // step sfx throttled
      stepClock += dt;
      if (stepClock > 0.5) { stepClock = 0; if (G.moving) sfx('step'); }
    }

    function decide() {
      const teamWin = banked >= TARGET;
      const teamOrder = T.slice().sort((a, b) => (b.banked - a.banked) || (a.drops - b.drops) || (a.p.index - b.p.index)).map((r) => r.p.id);
      if (teamWin) {
        flow.finish(names(team) + ' bank ' + banked + ' GPUs!');
        result = { ranking: [...teamOrder, solo.id], winners: team.map((p) => p.id) };
      } else {
        flow.finish('Guard ' + (solo.name || 'P' + (seatOf(solo) + 1)) + ' holds the vault!');
        result = { ranking: [solo.id, ...teamOrder], winners: [solo.id] };
      }
    }

    function drawGpu(g, x, y) {
      rect(g, x - 9, y - 7, 18, 12, PAL.navy);
      rect(g, x - 8, y - 6, 16, 10, '#3B3BB8');
      rect(g, x - 6, y - 4, 5, 6, PAL.deep); rect(g, x + 1, y - 4, 5, 6, PAL.deep);
      rect(g, x - 5, y - 3, 3, 4, PAL.green); rect(g, x + 2, y - 3, 3, 4, PAL.green);
      rect(g, x - 9, y + 5, 18, 2, PAL.peri);
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        const play = flow.step(dt);
        G.t += dt; for (const r of T) r.t += dt;
        for (let i = fx.length - 1; i >= 0; i--) { fx[i].t += dt; if (fx[i].t > 0.8) fx.splice(i, 1); }
        if (play > 0) {
          stepPlay(play);
          if (banked >= TARGET || flow.timeUp()) decide();
        }
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBackdrop(g, W, H);
        // vault walls
        rect(g, 0, 40, W, 6, PAL.marbleD);
        for (let x = 150; x < W - 30; x += 96) drawColumn(g, x, 46, 40);
        drawFloor(g, 16, AR.y0 - 30, W - 32, H - (AR.y0 - 30), 32);
        // bank zone
        g.save(); g.globalAlpha = 0.35; rect(g, BANK.x0 - 18, BANK.y0 - 44, BANK.x1 - BANK.x0 + 18, BANK.y1 - BANK.y0 + 54, PAL.peri); g.restore();
        rect(g, BANK.x1, BANK.y0 - 44, 3, BANK.y1 - BANK.y0 + 54, PAL.peri);
        text(g, 'BANK', (BANK.x0 + BANK.x1) / 2 - 8, BANK.y0 - 30, { size: 12, color: PAL.white });
        // banked stack
        for (let i = 0; i < banked; i++) {
          const bx = 26 + (i % 4) * 20, by = H - 14 - Math.floor(i / 4) * 12;
          drawGpu(g, bx + 8, by);
        }
        // floor GPUs
        for (const q of gpus) if (!q.holder) { shadow(g, q.x, q.y + 2, 18); drawGpu(g, q.x, q.y - 4); }
        // actors sorted by y
        const actors = [{ guard: true, o: G }, ...T.map((r) => ({ o: r }))].sort((a, b) => a.o.y - b.o.y);
        for (const a of actors) {
          const o = a.o;
          shadow(g, o.x, o.y);
          if (a.guard) {
            drawChar(g, solo, o.x, o.y, { moving: o.moving, t: o.t, flip: o.flip });
            headTag(g, solo, o.x, o.y - 50, ' GUARD');
          } else {
            const blink = o.stun > 0 ? (Math.floor(o.t * 12) % 2 ? 0.35 : 1) : (o.safe > 0 ? 0.7 : 1);
            drawChar(g, o.p, o.x, o.y, { moving: o.moving, t: o.t, flip: o.flip, alpha: blink });
            if (o.carry) drawGpu(g, o.x, o.y - 52);
            headTag(g, o.p, o.x, o.y - (o.carry ? 62 : 50));
            if (o.stun > 0) text(g, '@ @', o.x, o.y - 38, { size: 9, color: PAL.white });
          }
        }
        for (const f of fx) text(g, f.s, f.x, f.y - f.t * 24, { size: 12, color: f.s === '+1' ? PAL.green : PAL.red });
        // HUD
        drawTimer(g, W, flow);
        panel(g, 8, 4, 168, 22, PAL.deep, PAL.peri);
        text(g, 'BANKED ' + banked + ' / ' + TARGET, 92, 15, { size: 11, color: PAL.white });
        panel(g, W - 168, 4, 160, 22, PAL.deep, PAL.red);
        text(g, 'GUARD P' + (seatOf(solo) + 1) + '  TAGS ' + G.tags, W - 88, 15, { size: 11, color: PAL.white });
        drawFlowOverlay(g, W, H, flow, 'GPU HEIST', 'Raiders: carry GPUs to the BANK  |  Guard: tag the raiders');
      },
      dispose() { gpus.length = 0; fx.length = 0; },
    };
  },
};

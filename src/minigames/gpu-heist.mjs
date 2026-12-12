// gpu-heist (1v3): the three raiders grab GPUs scattered in the vault and carry them to their bank on the left.
// The solo guard tags raiders: a tagged raider drops the GPU (it flies 30 px, teammates can re-grab it) and is
// stunned 1 s. Raiders win if they bank the target (8 with three raiders) in 30 s.
// Round 3 retune (qa/fun/plan.md section 5): 1) a golden H100 worth 3 spawns at 15 s and every 2 s in the last 5 s,
// carried at x0.8, 2) guard dash on A (0.15 s crouch telegraph, then 0.25 s at 2.2x, 1.5 s cooldown), 3) juicy drop
// and bank (GPU flies 30 px on a tag, big +N pop, particles, progress-bar pulse, ONE MORE! at 1 short, 20 px GPUs).
// Juice kit: hit-stop, shake, flash, stun reaction, pops, particles, LAST 5 tempo, slow-mo, finish card.
import {
  PAL, clamp, rng as mkRng, splitSolo, text, rect, panel, shadow, headTag, drawBackdrop, drawFloor,
  drawColumn, names, makeJuice, makeJuiceFlow, drawJuiceFlow, drawBg, hasBg, veil, drawActor, JUICE,
} from './lib-b/common.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only (the golden H100 is a token).
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 29.8;            // 3 s count + 29.8 s play + 0.6 s slow-mo + 1.3 s card = 34.7 s <= durationSec (D5)
const AR = { x0: 34, x1: 606, y0: 120, y1: 346 };   // feet area
const BANK = { x0: 34, x1: 112, y0: 140, y1: 330 };
// guard 114 px/s (was 124): every scheduled golden H100 now shows (R3-2b), which helps the raiders; 114 keeps CPU solo
// wins near the retune-b 69/200 (ABBB x 200 seeds: 70)
const RUN_V = 116, CARRY_V = 94, GUARD_V = 114, GOLD_SLOW = 0.8;
const STUN = 1.0, SAFE = 0.6, TAG_R = 22, GRAB_R = 18;
const GPU_ON_FLOOR = 6;
const DASH = { crouch: 0.15, sec: 0.25, mult: 2.2, cd: 1.5 };
const GOLD_AT = 15, GOLD_LAST = [5, 3, 1];          // play-time 15 s, then at 5/3/1 s left
const DROP_FLY = 30, FLY_SEC = 0.25;
const SPR = 46;

export default {
  id: 'gpu-heist',
  title: 'GPU Heist',
  kind: '1v3',
  rules: 'Raiders carry GPUs to the bank on the left; a golden H100 counts 3. The guard tags raiders (A = dash): tagged = drop the GPU, stunned 1 s. Bank enough GPUs in 30 s or the guard wins.',
  controls: 'Move: arrows (4 directions). Guard: A dash. Grab and bank happen on touch.',
  durationSec: 35,
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const R = mkRng(ctx);
    const flow = makeJuiceFlow(ctx, fx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    const TARGET = Math.max(3, Math.round((8 * team.length) / 3));
    let banked = 0, result = null, tempo = 1, anim = 0, bankPulse = 0, goldNext = 0;

    const G = { p: solo, x: W - 80, y: (AR.y0 + AR.y1) / 2, moving: false, flip: true, tags: 0, cd: 0,
      dash: { phase: 'idle', t: 0, cd: 0, dx: -1, dy: 0 },
      ai: { wait: R.react(), tx: W - 80, ty: 220, dashWant: false } };
    const T = team.map((p, i) => ({
      p, x: BANK.x1 - 10, y: BANK.y0 + 30 + i * 70, moving: false, flip: false,
      carry: null, stun: 0, safe: 0, banked: 0, drops: 0,
      ai: { wait: R.react(), tx: 0, ty: 0, mx: 0, my: 0, careless: 0, goal: null },
    }));
    const gpus = [];
    let gid = 0;

    function spawnGpu(gold, reuse) {
      const q = reuse || { id: ++gid, holder: null, gold: !!gold, fly: 0, fx0: 0, fy0: 0 };
      q.x = gold ? R.range(500, AR.x1 - 20) : R.range(290, AR.x1 - 30); q.y = R.range(AR.y0 + 14, AR.y1 - 6); q.fly = 0;
      if (!reuse) gpus.push(q);
      if (gold) { fx.pop(solo.id, 'GOLDEN H100!', q.x, q.y - 26, PAL.gold, 14); fx.sfx('bonus', 'gold'); fx.burst(q.x, q.y - 6, PAL.gold, 10); }
      return q;
    }
    for (let i = 0; i < GPU_ON_FLOOR; i++) spawnGpu(false);
    const free = () => gpus.filter((q) => !q.holder && q.fly <= 0);
    // view = what draw shows; it holds still while the kit's hit-stop is active (draw-only freeze)
    const snap = () => {
      if (fx.hitStopActive) return;
      for (const o of [G, ...T]) { o.vx = o.x; o.vy = o.y; }
      for (const q of gpus) { q.vx = q.x; q.vy = q.y; }
    };
    snap();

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
          // nearest GPU nobody else is heading for; the golden one pulls harder
          const taken = new Set(T.filter((o) => o !== r && o.ai.goal).map((o) => o.ai.goal));
          let best = null, bd = 1e9;
          for (const q of free()) {
            if (taken.has(q.id)) continue;
            const d = Math.hypot(q.x - r.x, q.y - r.y) + Math.hypot(q.x - G.x, q.y - G.y) * -0.35 - (q.gold ? 90 : 0);
            if (d < bd) { bd = d; best = q; }
          }
          ai.goal = best ? best.id : null;
          if (best) { ai.tx = best.x; ai.ty = best.y; } else { ai.tx = 220; ai.ty = r.y; }
        }
        let [mx, my] = toward(r, ai.tx, ai.ty);
        const gd = Math.hypot(G.x - r.x, G.y - r.y);
        const scared = G.dash.phase === 'crouch' ? 100 : 70;   // the crouch telegraph widens the escape
        if (!ai.careless && gd < scared) {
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
          const d = Math.hypot(r.x - G.x, r.y - G.y) - (r.carry ? (r.carry.gold ? 220 : 140) : 0);
          if (d < bs) { bs = d; best = r; }
        }
        ai.dashWant = false;
        if (best) {
          const lead = best.carry ? R.range(0, 0.45) : R.range(0, 0.25);
          const vx = best.moving ? (best.carry ? -CARRY_V : 0) : 0;
          ai.tx = best.x + vx * lead + (R.chance(0.15) ? R.range(-40, 40) : 0);
          ai.ty = best.y + (R.chance(0.15) ? R.range(-40, 40) : 0);
          const d = Math.hypot(best.x - G.x, best.y - G.y);
          if (d < 110 && d > 25 && G.dash.cd <= 0) ai.dashWant = R.chance(0.75);
        } else { ai.tx = 300; ai.ty = (AR.y0 + AR.y1) / 2; }
      }
      const m = toward(G, ai.tx, ai.ty, 3);
      const want = ai.dashWant; ai.dashWant = false;
      return { m, dash: want };
    }

    function startDash(m) {
      const D = G.dash;
      if (D.phase !== 'idle' || D.cd > 0) return;
      let dx = m[0], dy = m[1];
      if (!dx && !dy) dx = G.flip ? -1 : 1;
      const n = Math.hypot(dx, dy);
      D.phase = 'crouch'; D.t = 0; D.dx = dx / n; D.dy = dy / n; D.cd = DASH.cd;
      fx.squash(solo.id, 'land'); fx.sfx('tick', solo.id);
    }

    function guardStep(dt) {
      let m, dash = false;
      if (!solo.cpu) {
        const c = flow.human(solo);
        m = [(c.right ? 1 : 0) - (c.left ? 1 : 0), (c.down ? 1 : 0) - (c.up ? 1 : 0)];
        dash = c.pA;
      } else ({ m, dash } = guardAI(dt));
      const D = G.dash;
      D.cd = Math.max(0, D.cd - dt);
      if (dash) startDash(m);
      if (D.phase === 'crouch') {
        D.t += dt; G.moving = false;
        if (D.t >= DASH.crouch) { D.phase = 'dash'; D.t = 0; fx.squash(solo.id, 'jump'); fx.sfx('throw', solo.id); }
      } else if (D.phase === 'dash') {
        D.t += dt;
        G.x = clamp(G.x + D.dx * GUARD_V * DASH.mult * tempo * dt, AR.x0, AR.x1);
        G.y = clamp(G.y + D.dy * GUARD_V * DASH.mult * tempo * dt, AR.y0, AR.y1);
        G.moving = true; if (D.dx) G.flip = D.dx < 0;
        if (D.t >= DASH.sec) D.phase = 'idle';
      } else move(G, m[0], m[1], GUARD_V * tempo, dt);
      G.x = Math.max(G.x, BANK.x1 + 6); // guard may not enter the bank
      G.cd -= dt;
    }

    function tag(r) {
      r.stun = STUN; r.safe = STUN + SAFE; G.tags++; G.cd = 0.25;
      fx.reaction(r.p.id, 'stun'); fx.flash(r.p.id); fx.hitStop(JUICE.HITSTOP_MS.hit); fx.shake(JUICE.SHAKE.stun);
      fx.pop(r.p.id, 'TAG!', r.x, r.y - SPR - 22, PAL.red, 14); fx.sfx('hit', r.p.id);
      fx.burst(r.x, r.y - 24, seatCol(r.p));
      if (r.carry) {
        const q = r.carry; q.holder = null; r.carry = null; r.drops++;
        let nx = r.x - G.x, ny = r.y - G.y;
        const n = Math.hypot(nx, ny) || 1; nx /= n; ny /= n;
        q.fx0 = r.x; q.fy0 = r.y - 52; q.fly = FLY_SEC;
        q.x = clamp(r.x + nx * DROP_FLY, AR.x0 + 120, AR.x1 - 10); q.y = clamp(r.y + ny * DROP_FLY, AR.y0 + 10, AR.y1 - 4);
      }
    }

    function raiderStep(r, dt) {
      r.safe -= dt;
      if (r.stun > 0) {
        r.stun -= dt; r.moving = false;
        if (r.stun <= 0) fx.reaction(r.p.id, null);
        return;
      }
      let m;
      if (!r.p.cpu) { const c = flow.human(r.p); m = [(c.right ? 1 : 0) - (c.left ? 1 : 0), (c.down ? 1 : 0) - (c.up ? 1 : 0)]; }
      else m = raiderAI(r, dt);
      const v = (r.carry ? CARRY_V * (r.carry.gold ? GOLD_SLOW : 1) : RUN_V) * tempo;
      move(r, m[0], m[1], v, dt);
      if (r.carry) { r.carry.x = r.x; r.carry.y = r.y - 52; }
      if (!r.carry) {
        for (const q of free()) {
          if (Math.abs(q.x - r.x) < GRAB_R && Math.abs(q.y - r.y) < GRAB_R) {
            q.holder = r; r.carry = q; fx.sfx('tick', r.p.id); fx.squash(r.p.id, 'jump');
            if (q.gold) fx.pop(r.p.id, 'x3!', r.x, r.y - SPR - 22, PAL.gold, 14);
            break;
          }
        }
      }
      if (r.carry && inBank(r)) {
        const q = r.carry, v3 = q.gold ? 3 : 1;
        gpus.splice(gpus.indexOf(q), 1); r.carry = null; r.banked += v3; banked += v3; bankPulse = 0.4;
        fx.pop(r.p.id, '+' + v3, r.x, r.y - SPR - 22, q.gold ? PAL.gold : PAL.green, 18);
        fx.burst(r.x, r.y - 52, q.gold ? PAL.gold : PAL.green, q.gold ? 20 : 10);
        fx.sfx(q.gold ? 'bonus' : 'coin_one', r.p.id); fx.shake(v3 >= 3 ? JUICE.SHAKE.big : 0.08);
        if (!q.gold) spawnGpu(false);
      }
      if (G.cd <= 0 && r.safe <= 0 && !inBank(r) && Math.abs(G.x - r.x) < TAG_R && Math.abs(G.y - r.y) < TAG_R) tag(r);
    }

    function stepPlay(dt) {
      // golden H100 schedule on the sim clock (a rule, independent of juice): every scheduled time shows a golden
      // spawn. An uncarried golden H100 still on the floor relocates (same pop and burst); a carried one stays with
      // its carrier and a new one appears.
      const sched = [GOLD_AT, ...GOLD_LAST.map((l) => PLAY - l)];
      while (goldNext < sched.length && flow.sinceGo >= sched[goldNext] - 1e-9) {
        spawnGpu(true, gpus.find((q) => q.gold && !q.holder));
        goldNext++;
      }
      for (const q of gpus) if (q.fly > 0) q.fly = Math.max(0, q.fly - dt);
      guardStep(dt);
      for (const r of T) raiderStep(r, dt);
      bankPulse = Math.max(0, bankPulse - dt);
    }

    function decide() {
      const teamWin = banked >= TARGET;
      const teamOrder = T.slice().sort((a, b) => (b.banked - a.banked) || (a.drops - b.drops) || (a.p.index - b.p.index)).map((r) => r.p.id);
      if (teamWin) {
        result = { ranking: [...teamOrder, solo.id], winners: team.map((p) => p.id) };
        flow.finish(result, names(team) + ' bank ' + banked + ' GPUs!');
      } else {
        result = { ranking: [solo.id, ...teamOrder], winners: [solo.id] };
        flow.finish(result, 'Guard ' + (solo.name || 'P' + (seatOf(solo) + 1)) + ' holds the vault!');
      }
    }

    // ---------- drawing (reads state only) ----------
    function drawGpu(g, x, y, gold) {
      // 20x14 card with a dark outline; the golden H100 is a gold token (D3 allows gold for tokens)
      rect(g, x - 11, y - 8, 22, 16, PAL.deep);
      rect(g, x - 10, y - 7, 20, 14, gold ? PAL.gold : '#3B3BB8');
      rect(g, x - 8, y - 5, 7, 7, PAL.deep); rect(g, x + 1, y - 5, 7, 7, PAL.deep);
      rect(g, x - 7, y - 4, 5, 5, gold ? '#FFF3C4' : PAL.green); rect(g, x + 2, y - 4, 5, 5, gold ? '#FFF3C4' : PAL.green);
      rect(g, x - 10, y + 4, 20, 3, gold ? '#B8892A' : PAL.peri);
    }

    function drawStage(g) {
      if (!hasBg(ctx)) {
        rect(g, 0, 64, W, 6, PAL.marbleD);
        for (let x = 150; x < W - 30; x += 96) drawColumn(g, x, 70, 40);
        drawFloor(g, 16, AR.y0 - 30, W - 32, H - (AR.y0 - 30), 32);
      }
      // vault floor: dark translucent veil with an outline so the art shows through (C2)
      if (hasBg(ctx)) veil(g, 16, AR.y0 - 30, W - 32, H - (AR.y0 - 30) - 4, PAL.deep, 0.3, false);
      // bank zone
      veil(g, BANK.x0 - 18, BANK.y0 - 44, BANK.x1 - BANK.x0 + 18, BANK.y1 - BANK.y0 + 54, PAL.peri, 0.4);
      rect(g, BANK.x1, BANK.y0 - 44, 3, BANK.y1 - BANK.y0 + 54, PAL.white);
      text(g, 'BANK', (BANK.x0 + BANK.x1) / 2 - 8, BANK.y0 - 30, { size: 12, color: PAL.white });
    }

    function drawWorld(g) {
      drawStage(g);
      // banked stack (golden ones count 3 but stack as one card)
      const stack = Math.min(banked, 16);
      for (let i = 0; i < stack; i++) drawGpu(g, 34 + (i % 4) * 22, H - 16 - Math.floor(i / 4) * 16, false);
      for (const q of gpus) {
        if (q.holder) continue;
        if (q.fly > 0) {
          const u = 1 - q.fly / FLY_SEC;
          const x = q.fx0 + (q.vx - q.fx0) * u, y = q.fy0 + (q.vy - 4 - q.fy0) * u - Math.sin(Math.PI * u) * 24;
          drawGpu(g, x, y, q.gold);
          continue;
        }
        shadow(g, q.vx, q.vy + 4, 20);
        if (q.gold) { g.save(); g.globalAlpha = 0.35 + 0.25 * Math.abs(Math.sin(fx.t * 6)); rect(g, q.vx - 15, q.vy - 16, 30, 22, PAL.gold); g.restore(); }
        drawGpu(g, q.vx, q.vy - 4, q.gold);
      }
      const actors = [{ guard: true, o: G }, ...T.map((r) => ({ o: r }))].sort((a, b) => a.o.vy - b.o.vy);
      for (const a of actors) {
        const o = a.o;
        shadow(g, o.vx, o.vy);
        if (a.guard) {
          const crouch = G.dash.phase === 'crouch';
          const sh = crouch ? Math.round(Math.sin(fx.t * 80) * 2) : 0;
          if (G.dash.phase === 'dash') { g.save(); g.globalAlpha = 0.3; rect(g, o.vx - G.dash.dx * 26 - 10, o.vy - 34, 20, 30, PAL.red); g.restore(); }
          drawActor(g, fx, solo, o.vx + sh, o.vy + (crouch ? 4 : 0), { moving: o.moving, t: anim, flip: o.flip, h: SPR, frame: crouch ? 0 : undefined });
          if (G.dash.cd > 0) { const u = 1 - G.dash.cd / DASH.cd; rect(g, o.vx - 14, o.vy + 4, 28, 4, PAL.deep); rect(g, o.vx - 13, o.vy + 5, 26 * u, 2, PAL.red); }
        } else {
          drawActor(g, fx, o.p, o.vx, o.vy, { moving: o.moving, t: anim, flip: o.flip, h: SPR, alpha: o.stun <= 0 && o.safe > 0 ? 0.7 : 1 });
          if (o.carry) drawGpu(g, o.vx, o.vy - 52, o.carry.gold);
        }
      }
      const slot = tagSlots(actors.map(({ o }) => ({ x: o.vx, y: Math.round(o.vy), h: o.carry ? 60 : SPR })));
      for (const { guard, o } of actors) {
        const [x, y] = slot(o.vx, o.vy - (o.carry ? 64 : SPR + 4), guard ? 56 : 20);
        headTag(g, guard ? solo : o.p, x, y, guard ? ' GUARD' : '');
      }
    }

    function drawHud(g) {
      // progress bar: banked / target, pulses on every bank
      const pw = 196, px = 8, py = 4;
      const s = 1 + bankPulse * 0.14;
      g.save(); g.translate(px + pw / 2, py + 13); g.scale(s, s); g.translate(-(px + pw / 2), -(py + 13));
      panel(g, px, py, pw, 26, PAL.deep, bankPulse > 0 ? PAL.white : PAL.peri);
      const u = Math.min(1, banked / TARGET);
      rect(g, px + 4, py + 18, (pw - 8) * u, 4, PAL.green);
      const close = flow.playing && TARGET - banked === 1 && Math.floor(fx.t * 4) % 2 === 0;
      text(g, close ? 'ONE MORE!' : 'BANKED ' + banked + ' / ' + TARGET, px + pw / 2, py + 10, { size: 11, color: close ? PAL.green : PAL.white });
      g.restore();
      panel(g, W - 178, 4, 170, 22, PAL.deep, PAL.red);
      text(g, 'GUARD P' + (seatOf(solo) + 1) + '  TAGS ' + G.tags, W - 93, 15, { size: 11, color: PAL.white });
      if (flow.phase !== 'slow') fx.drawTimer(g, W / 2, 15, flow.clockLeft);
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        // sim in fixed STEP ticks on the sim clock (frozen by hit-stop, paid back after); time limit on the raw clock
        anim += flow.update(dt, (h) => {
          if (result) return;
          tempo = flow.tempo;                 // a rule: everyone moves x1.25 in the last 5 s
          stepPlay(h);
          if (banked >= TARGET || flow.timeUp()) decide();
        });
        snap();
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBg(g, ctx, W, H, () => drawBackdrop(g, W, H));
        if (flow.carding) { drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'GPU HEIST'); return; }
        fx.beginWorld(g);
        drawWorld(g);
        fx.endWorld(g);
        drawHud(g);
        fx.drawOverlay(g);
        drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'GPU HEIST', 'Raiders: carry GPUs to the BANK (gold = 3)  |  Guard: tag them, A = dash', [
          { s: 'GUARD P' + (seatOf(solo) + 1) + ': tag the raiders, A = DASH', color: PAL.red },
          { s: 'RAIDERS: carry GPUs to the BANK, bank ' + TARGET + ' to win', color: PAL.green },
        ], // R3-3: panel in the empty band under the HUD, between the bank raiders (x <= 125) and the guard (x >= 532);
        // title and count just above the vault floor (GPU cards start at y 118), so no character or name tag is covered
        { titleY: 109, numX: W / 2 + 150, numY: 109, numSize: 40, x: 132, y: 35, w: 390, lineH: 18, size: 12 });
      },
      dispose() { gpus.length = 0; },
    };
  },
};

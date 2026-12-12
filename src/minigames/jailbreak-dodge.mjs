// jailbreak-dodge (1v3): the solo "prompt injector" walks a temple ledge and fires injection payloads down;
// the three dodge in the arena. Each dodger has 2 HP (hit = 1 s invulnerable blink, second hit = knocked out).
// Team wins if at least one survives; solo wins by knocking out all three.
// Round 3 retune (qa/fun/plan.md section 5): 1) escalating patterns (single 150 px/s -> 3-way spread 190 px/s at
// 10 s -> zigzag/curving 230 px/s with a 0.3 s cooldown in the last 10 s), 2) 2 HP per dodger, 3) hold A 0.6 s for
// a 3x-wide PROMPT INJECTION power shot (the solo shakes while charging), 12 px glyph shots with 3-frame trails,
// arena height 194 -> 150 px. Juice kit: hit-stop, shake, flash, pops, particles, KO fly-off, LAST 5, finish card.
import {
  PAL, clamp, rng as mkRng, splitSolo, text, rect, panel, shadow, headTag, drawBackdrop, drawFloor,
  drawColumn, names, makeJuice, makeJuiceFlow, drawJuiceFlow, drawBg, hasBg, veil, drawActor, JUICE,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 29.8;            // 3 s count + 29.8 s play + 0.6 s slow-mo + 1.3 s card = 34.7 s <= durationSec (D5)
const LEDGE_Y = 128;          // solo feet y
const AR = { x0: 40, x1: 600, y0: 196, y1: 346 }; // dodger feet area, 150 px tall (was 194)
// shot stages by play time: [speed px/s, cooldown s]
const STAGE = [{ v: 150, cd: 0.4, name: '' }, { v: 190, cd: 0.4, name: 'SPREAD SHOT!' }, { v: 230, cd: 0.3, name: 'ZIGZAG!' }];
const SPREAD = (25 * Math.PI) / 180;
const CHARGE = 0.6, POWER_CD = 0.7;
const SOLO_V = 150, RUN_V = 105;
const HIT_R = 13, HP = 2, INV = 1.0;
const SPR = 44;

export default {
  id: 'jailbreak-dodge',
  title: 'Jailbreak Dodge',
  kind: '1v3',
  rules: 'Solo injector fires jailbreak prompts from the ledge; hold A for a wide power shot. The three dodge: 2 hits and you are out. Shots speed up and zigzag. If one survives 30 s, the team wins.',
  controls: 'Solo: left/right move, A fire (hold = power shot). Team: arrows move.',
  durationSec: 35,
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const R = mkRng(ctx);
    const flow = makeJuiceFlow(ctx, fx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    let clock = 0, outOrder = 0, result = null, stage = 0, tempo = 1, anim = 0;

    const S = { p: solo, x: W / 2, cd: 0.6, moving: false, flip: false, charge: 0, wasA: false, fired: 0,
      ai: { wait: R.react(), tx: W / 2, fireDelay: 0, power: false } };
    const D = team.map((p, i) => ({
      p, x: AR.x0 + ((i + 1) * (AR.x1 - AR.x0)) / (team.length + 1), y: AR.y1 - 30 - (i % 2) * 60,
      hp: HP, inv: 0, out: false, outAt: 0, outRank: 0, moving: false, flip: false, lastVx: 0,
      ai: { wait: R.react(), dx: 0, dy: 0, wx: 0, wy: 0, seen: 0 },
    }));
    const shots = [];
    const alive = () => D.filter((d) => !d.out);
    S.vx = S.x; for (const d of D) { d.vx = d.x; d.vy = d.y; }
    // view = what draw shows; it holds still while the kit's hit-stop is active (draw-only freeze)
    const snap = () => {
      if (fx.hitStopActive) return;
      S.vx = S.x; for (const d of D) { d.vx = d.x; d.vy = d.y; }
      for (const s of shots) { s.tr.unshift([s.x, s.y]); s.tr.length = Math.min(s.tr.length, 3); s.vxx = s.x; s.vyy = s.y; }
    };

    function fire(power) {
      const st = STAGE[stage];
      const v = st.v * tempo;
      const mk = (a, kind) => shots.push({ x: S.x, x0: S.x, y: LEDGE_Y + 6, vx: Math.sin(a) * v, vy: Math.cos(a) * v,
        life: 0, glyph: R.int(0, 3), kind, power: !!power, curve: kind === 'curve' ? R.pick([-1, 1]) * 140 : 0, tr: [] });
      if (power) mk(0, 'power');
      else if (stage === 0) mk(0, 'single');
      else if (stage === 1) { mk(-SPREAD, 'spread'); mk(0, 'spread'); mk(SPREAD, 'spread'); }
      else mk(0, S.fired % 2 ? 'curve' : 'zig');
      for (const s of shots) if (s.vxx === undefined) { s.vxx = s.x; s.vyy = s.y; }
      S.fired++;
      S.cd = (power ? POWER_CD : st.cd) / tempo;
      fx.sfx(power ? 'power_shot' : 'throw', solo.id);
      if (power) { fx.shake(JUICE.SHAKE.big); fx.pop(solo.id, 'PROMPT INJECTION!', clamp(S.x, 100, W - 100), LEDGE_Y - 58, PAL.red, 14); }
      fx.squash(solo.id, 'jump');
    }

    function soloStep(dt) {
      let mv = 0, wantFire = false, holdA = false;
      if (!solo.cpu) {
        const c = flow.human(solo);
        mv = (c.right ? 1 : 0) - (c.left ? 1 : 0);
        holdA = c.a || c.pA;
        // tap A = shot on release; hold A 0.6 s = power shot (fires by itself at full charge)
        if (!holdA && S.wasA && S.charge > 0) wantFire = true;
        S.wasA = holdA;
      } else {
        const ai = S.ai;
        ai.wait -= dt;
        if (ai.wait <= 0) {
          ai.wait = R.react();
          const tg = alive();
          if (tg.length) {
            let best = tg[0];
            for (const d of tg) if (Math.abs(d.x - S.x) < Math.abs(best.x - S.x)) best = d;
            const tFly = (best.y - 20 - LEDGE_Y) / (STAGE[stage].v * tempo);
            const lead = best.lastVx ? best.lastVx * tFly * R.range(0.3, 1.0) : 0;
            const err = R.chance(0.4) ? R.range(-60, 60) : R.range(-20, 20);
            ai.tx = clamp(best.x + lead + err, AR.x0, AR.x1);
            // power shot when two dodgers stand close in x, or now and then from 10 s on
            const pack = tg.filter((d) => Math.abs(d.x - best.x) < 45).length >= 2;
            if (S.charge <= 0 && S.cd <= 0) ai.power = pack ? R.chance(0.35) : stage > 0 && R.chance(0.08);
          }
        }
        const dx = ai.tx - S.x;
        mv = Math.abs(dx) > 4 ? Math.sign(dx) : 0;
        if (ai.power) holdA = S.cd <= 0;
        else if (Math.abs(dx) < 14 && S.cd <= 0) {
          ai.fireDelay += dt;
          if (ai.fireDelay > 0.22) { wantFire = true; ai.fireDelay = 0; }
        }
      }
      if (holdA && S.cd <= 0) {
        S.charge += dt;
        if (S.charge >= CHARGE) { fire(true); S.charge = 0; S.ai.power = false; S.wasA = !solo.cpu; }
      } else if (wantFire && S.cd <= 0) { fire(false); S.charge = 0; } else if (!holdA) S.charge = 0;
      const v = SOLO_V * (S.charge > 0 ? 0.5 : 1);
      S.x = clamp(S.x + mv * v * dt, AR.x0, AR.x1);
      S.moving = mv !== 0; if (mv) S.flip = mv < 0;
      S.cd -= dt;
    }

    function threat(d) {
      let best = null, bt = 1e9;
      for (const s of shots) {
        const cy = d.y - 20;
        if (s.y > cy + 6) continue;
        const t = (cy - s.y) / s.vy;
        if (t > 1.1) continue;
        const px = s.x + s.vx * t, w = s.power ? 52 : 26;
        if (Math.abs(px - d.x) < w && t < bt) { bt = t; best = { x: px }; }
      }
      return best;
    }

    function dodgerStep(d, dt) {
      if (d.out) return;
      d.inv = Math.max(0, d.inv - dt);
      let mx = 0, my = 0;
      if (!d.p.cpu) {
        const c = flow.human(d.p);
        mx = (c.right ? 1 : 0) - (c.left ? 1 : 0);
        my = (c.down ? 1 : 0) - (c.up ? 1 : 0);
      } else {
        const ai = d.ai;
        ai.wait -= dt;
        if (ai.wait > 0.12 && ai.seen !== shots.length && shots.length) ai.wait = 0.12; // a new shot: look again soon
        ai.seen = shots.length;
        if (ai.wait <= 0) {
          ai.wait = R.react();
          const th = threat(d);
          if (th && !R.chance(0.06)) {
            let dir = d.x >= th.x ? 1 : -1;
            if (d.x < AR.x0 + 30) dir = 1; else if (d.x > AR.x1 - 30) dir = -1;
            ai.dx = dir; ai.dy = R.chance(0.4) ? 1 : 0; ai.wait = Math.min(ai.wait, 0.12);
          } else {
            if (R.chance(0.35)) {
              ai.wx = clamp(d.x + R.range(-120, 120), AR.x0 + 10, AR.x1 - 10);
              ai.wy = R.range(AR.y0 + 50, AR.y1 - 4);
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

    function hit(d) {
      const cx = d.x, cy = d.y - 22;
      d.hp--;
      fx.burst(cx, cy, seatCol(d.p));
      if (d.hp > 0) {
        d.inv = INV;
        fx.flash(d.p.id); fx.hitStop(JUICE.HITSTOP_MS.hit); fx.shake(JUICE.SHAKE.hit);
        fx.pop(d.p.id, 'OUCH! 1 HP', cx, cy - 36, PAL.red, 14); fx.sfx('hit', d.p.id);
        return;
      }
      d.out = true; d.outAt = clock; d.outRank = ++outOrder;
      fx.reaction(d.p.id, 'ko'); fx.hitStop(JUICE.HITSTOP_MS.ko); fx.shake(JUICE.SHAKE.ko);
      fx.burst(cx, cy, JUICE.PART.koColor, JUICE.PART.ko);
      fx.pop(d.p.id, 'JAILBROKEN!', cx, cy - 36, PAL.red, 18); fx.sfx('hit', d.p.id);
    }

    function shotsStep(dt) {
      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        s.life += dt;
        if (s.kind === 'zig') { s.y += s.vy * dt; s.x = s.x0 + 40 * Math.sin(s.life * 7); }
        else { s.vx += s.curve * dt; s.x += s.vx * dt; s.y += s.vy * dt; }
        const hw = s.power ? HIT_R * 3 : HIT_R;
        let gone = s.y > H + 10 || s.x < -20 || s.x > W + 20;
        for (const d of D) {
          if (d.out || d.inv > 0 || gone) continue;
          if (Math.abs(s.x - d.x) < hw && Math.abs(s.y - (d.y - 20)) < HIT_R + 8) { hit(d); if (!s.power) gone = true; }
        }
        if (gone) shots.splice(i, 1);
      }
    }

    function decide() {
      const surv = alive();
      const teamWin = surv.length > 0;
      const teamOrder = D.slice().sort((a, b) => {
        if (a.out !== b.out) return a.out ? 1 : -1;
        if (a.out && b.out && a.outRank !== b.outRank) return b.outRank - a.outRank;
        if (!a.out && a.hp !== b.hp) return b.hp - a.hp;
        return a.p.index - b.p.index;
      }).map((d) => d.p.id);
      if (teamWin) {
        result = { ranking: [...teamOrder, solo.id], winners: team.map((p) => p.id) };
        flow.finish(result, names(team) + ' survive!');
      } else {
        result = { ranking: [solo.id, ...teamOrder], winners: [solo.id] };
        flow.finish(result, (solo.name || 'Solo') + ' jailbroke them all!');
      }
    }

    // ---------- drawing (reads state only) ----------
    function heart(g, x, y, full) {
      const c = full ? PAL.red : '#4A2A3E';
      rect(g, x - 1, y - 1, 9, 7, PAL.deep);
      rect(g, x, y, 3, 2, c); rect(g, x + 4, y, 3, 2, c); rect(g, x, y + 2, 7, 2, c); rect(g, x + 1, y + 4, 5, 1, c); rect(g, x + 3, y + 5, 1, 1, c);
    }

    function drawStage(g) {
      const bg = hasBg(ctx);
      if (!bg) {
        rect(g, 0, 70, W, 6, PAL.marbleD);
        for (let x = 20; x < W; x += 80) drawColumn(g, x, 76, 50);
        drawFloor(g, 16, AR.y0 - 40, W - 32, H - (AR.y0 - 40), 32);
      }
      // ledge: translucent marble strip with a dark outline (C2)
      veil(g, 16, LEDGE_Y, W - 32, 9, PAL.marble, bg ? 0.7 : 1);
      // arena: 2 px dark outline + periwinkle rim, no slab, so the floor art shows through
      const ax = AR.x0 - 24, ay = AR.y0 - 44, aw = AR.x1 - AR.x0 + 48, ah = H - 6 - ay;
      g.save(); g.globalAlpha = 0.85;
      rect(g, ax - 2, ay - 2, aw + 4, 2, PAL.deep); rect(g, ax - 2, ay, 2, ah, PAL.deep); rect(g, ax + aw, ay, 2, ah, PAL.deep);
      rect(g, ax, ay, aw, 2, PAL.peri); rect(g, ax, ay + 2, 2, ah - 2, PAL.peri); rect(g, ax + aw - 2, ay + 2, 2, ah - 2, PAL.peri);
      g.restore();
      text(g, 'NO JAILBREAKS BEYOND THIS LINE', W / 2, ay + 10, { size: 9, color: PAL.white });
    }

    function drawShots(g) {
      const glyphs = ['{}', '<|', '!!', '$$'];
      for (const s of shots) {
        const w = s.power ? 36 : 12;
        s.tr.forEach(([tx, ty], k) => {
          if (k === 0) return;
          g.save(); g.globalAlpha = 0.5 - k * 0.15; rect(g, tx - w / 2 + 2, ty - 4, w - 4, 8, PAL.red); g.restore();
        });
        const x = s.vxx, y = s.vyy;
        rect(g, x - w / 2 - 2, y - 8, w + 4, 16, PAL.deep);
        rect(g, x - w / 2, y - 6, w, 12, PAL.red);
        rect(g, x - w / 2 + 2, y - 4, w - 4, 8, '#8A1F3A');
        text(g, s.power ? 'INJECT' : glyphs[s.glyph], x, y, { size: s.power ? 8 : 7, color: PAL.white, shadow: false });
      }
    }

    function drawWorld(g) {
      drawStage(g);
      // solo (shakes while charging the power shot)
      const ch = S.charge > 0 ? Math.round(Math.sin(fx.t * 70) * 2) : 0;
      shadow(g, S.vx + ch, LEDGE_Y);
      drawActor(g, fx, solo, S.vx + ch, LEDGE_Y, { moving: S.moving, t: anim, flip: S.flip, air: S.cd > 0.25, h: SPR });
      headTag(g, solo, S.vx, LEDGE_Y - SPR - 4, ' SOLO');
      if (S.charge > 0) {
        const u = Math.min(1, S.charge / CHARGE);
        rect(g, S.vx - 20, LEDGE_Y + 12, 40, 5, PAL.deep); rect(g, S.vx - 19, LEDGE_Y + 13, 38 * u, 3, u >= 1 ? PAL.white : PAL.red);
      }
      // dodgers sorted by y
      for (const d of D.slice().sort((a, b) => a.vy - b.vy)) {
        if (d.out) {
          drawActor(g, fx, d.p, d.vx, d.vy, { h: SPR });
          if (clock - d.outAt > 0.7) text(g, 'OUT', d.vx, d.vy - 8, { size: 10, color: PAL.red });
          continue;
        }
        shadow(g, d.vx, d.vy);
        drawActor(g, fx, d.p, d.vx, d.vy, { moving: d.moving, t: anim, flip: d.flip, h: SPR });
        if (d.inv > 0) { // sweat drop while invulnerable
          const k = Math.floor(fx.t * 8) % 4;
          rect(g, d.vx + 14, d.vy - SPR + 4 + k, 2, 3, '#9FD8FF');
        }
        headTag(g, d.p, d.vx, d.vy - SPR - 4);
        for (let k = 0; k < HP; k++) heart(g, d.vx - 9 + k * 10, d.vy - SPR - 26, k < d.hp);
      }
      drawShots(g);
    }

    function drawHud(g) {
      const surv = alive().length;
      panel(g, 8, 4, 170, 22, PAL.deep, PAL.peri);
      text(g, 'SURVIVORS ' + surv + '/' + D.length, 93, 15, { size: 11, color: PAL.white });
      panel(g, W - 178, 4, 170, 22, PAL.deep, PAL.red);
      text(g, 'INJECTOR P' + (seatOf(solo) + 1), W - 93, 15, { size: 11, color: PAL.white });
      if (flow.phase !== 'slow') fx.drawTimer(g, W / 2, 15, flow.clockLeft);
      if (flow.playing && stage > 0) text(g, STAGE[stage].name.replace('!', ''), W / 2, 36, { size: 9, color: PAL.red });
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        // sim in fixed STEP ticks on the sim clock (frozen by hit-stop, paid back after); time limit on the raw clock
        anim += flow.update(dt, (h) => {
          if (result) return;
          tempo = flow.tempo;                 // a rule: x1.25 shot speed and fire rate in the last 5 s
          clock += h;
          const ns = flow.sinceGo < 10 ? 0 : flow.left > 10 ? 1 : 2;
          if (ns !== stage) { stage = ns; fx.pop(solo.id, STAGE[ns].name, clamp(S.x, 100, W - 100), LEDGE_Y - 58, PAL.red, 14); fx.sfx('tick', 'stage'); }
          soloStep(h);
          for (const d of D) dodgerStep(d, h);
          shotsStep(h);
          if (!alive().length || flow.timeUp()) decide();
        });
        snap();
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBg(g, ctx, W, H, () => drawBackdrop(g, W, H));
        if (flow.carding) {
          drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'JAILBREAK DODGE');
          return;
        }
        fx.beginWorld(g);
        drawWorld(g);
        fx.endWorld(g);
        drawHud(g);
        fx.drawOverlay(g);
        drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'JAILBREAK DODGE', 'Solo: move + A fire (hold A = power shot)  |  Team: dodge, 2 hits = out', [
          { s: 'INJECTOR P' + (seatOf(solo) + 1) + ': move + A to fire, HOLD A = power shot', color: PAL.red },
          { s: 'DODGERS: 2 hits = out. One survivor = team wins', color: PAL.green },
        ], // R3-3: slim strip over the empty band between the ledge (feet 128) and the dodgers' hearts (>= 185);
        // title and count above the solo's tag, so no character or name tag is covered
        { titleY: 46, numX: W / 2 + 150, numY: 48, numSize: 36, x: W / 2 - 250, y: 138, w: 500, lineH: 16, size: 12 });
      },
      dispose() { shots.length = 0; },
    };
  },
};

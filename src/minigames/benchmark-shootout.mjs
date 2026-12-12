// benchmark-shootout (battle): each round a benchmark bar runs from 0 to 100; press A to stop your bar as close to the
// TARGET mark as possible WITHOUT passing it. From round 2 the bar goes dark part of the way (blind run). 3 rounds,
// round 3 counts x2; smallest total error wins. Full ranking 1-4.
// Round 3 retune (qa/fun/plan.md section 5): 1) bust rule: stopping past the TARGET (or never stopping) = OVERFIT,
// a 50 error for that round, shown as a red X with a bust shake, 2) drum-roll reveal: stops are revealed one by one
// from worst to best, 0.35 s apart with short reveal and outcome cues; round 3 counts x2, 3) no memorising: the bar
// speed curve changes per round (linear first, then ease-in and accelerating-with-a-0.2 s-stutter in seeded order),
// other players' stops appear as ghost ticks after the reveal, an error <= 0.5 pops a gold BENCHMAXXED.
// Juice kit: shake, pops, particles, leader crown, slow-mo, finish card.
import {
  PAL, clamp, rng as mkRng, text, rect, panel, shadow, headTag, drawBackdrop, drawFloor, rankBy,
  makeJuice, makeJuiceFlow, drawJuiceFlow, drawBg, hasBg, veil, drawActor, JUICE,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens and the BENCHMAXXED reward pop.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 29.8;        // hard cap: 3 s count + 29.8 s + 0.6 s slow-mo + 1.3 s card = 34.7 s <= durationSec (D5)
const ROUNDS = 3;
const INTRO = 1.0, OVERRUN = 0.35, TICK = 0.35, SETTLE = 0.9, STUTTER = 0.2;
const BUST = 50, MAXXED = 0.5;
const BAR_X = 120, BAR_W = 360;
// Separate columns right of the bar (R2-3): per-shot error left-aligned at ERR_X (room for 'MISS 99.9'),
// running total right-aligned at TOTAL_R (room for '999.9'), place right-aligned at PLACE_R.
export const COLS = { ERR_X: BAR_X + BAR_W + 6, TOTAL_R: 600, PLACE_R: 630 };
const CURVE_NAME = { linear: 'LINEAR', ease: 'EASE-IN', stutter: 'STUTTER' };

export default {
  id: 'benchmark-shootout',
  title: 'Benchmark Shootout',
  kind: 'battle',
  rules: 'Stop your benchmark bar with A as close to the TARGET as you dare: past it is OVERFIT (50 error). The bar speed changes every round and rounds 2-3 go dark. Round 3 counts x2. Smallest total error wins.',
  controls: 'A: stop your bar.',
  durationSec: 35,
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const R = mkRng(ctx);
    const flow = makeJuiceFlow(ctx, fx, PLAY);
    const players = ctx.players.slice().sort((a, b) => a.index - b.index);
    let result = null, anim = 0, tempo = 1;

    const S = players.map((p) => ({
      p, id: p.id, index: p.index, total: 0, errs: [], stop: null, hop: 0, last: null, revealed: false,
      skill: R.range(0.025, 0.07), plan: 1, // CPU: planned stop value
    }));
    const lanes = S.length;
    const laneH = Math.min(66, Math.floor(260 / lanes));
    const top = 44;
    const laneBy = (i) => top + i * laneH + laneH / 2 - 9;
    const curves = ['linear', ...(R.chance(0.5) ? ['ease', 'stutter'] : ['stutter', 'ease'])];

    const rd = { n: 0, phase: 'intro', t: 0, target: 0.5, dur: 2.4, blind: 1.1, pos: 0, curve: 'linear', stAt: 0, order: [], k: 0 };

    function startRound() {
      rd.phase = 'intro'; rd.t = 0; rd.pos = 0; rd.k = 0; rd.order = [];
      rd.curve = curves[rd.n];
      rd.target = R.range(0.45, 0.9);
      rd.dur = R.range(2.0, 2.8) - rd.n * 0.2;   // seconds for 0 -> 1 (without the stutter)
      rd.blind = rd.n === 0 ? 1.1 : R.range(0.4, 0.55);
      rd.stAt = R.range(0.3, 0.6) * rd.dur;        // stutter starts here (run time)
      for (const s of S) {
        s.stop = null; s.revealed = false; s.last = null;
        // CPUs aim a little short of the target (OVERFIT is a bust), and sometimes still overshoot
        let err = (R() * 2 - 1 + (R() * 2 - 1)) * 0.5 * s.skill * (1 + rd.n * 0.4) - R.range(0.005, 0.03);
        if (R.chance(0.1)) err += (R.chance(0.5) ? 1 : -1) * R.range(0.08, 0.18); // fumble
        s.plan = clamp(rd.target + err, 0.02, 1);
      }
      if (rd.n > 0) fx.sfx('tick', 'round');
    }
    startRound();

    const runLen = () => rd.dur + (rd.curve === 'stutter' ? STUTTER : 0);
    function posAt(t) {
      if (rd.curve === 'ease') { const u = Math.min(1, t / rd.dur); return u * u; }
      if (rd.curve === 'stutter') {
        const te = t < rd.stAt ? t : t < rd.stAt + STUTTER ? rd.stAt : t - STUTTER;
        return Math.min(1, te / rd.dur) ** 1.5;
      }
      return Math.min(1, t / rd.dur);
    }

    function finishRound() {
      const mult = rd.n === ROUNDS - 1 ? 2 : 1;
      for (const s of S) {
        const miss = s.stop == null, over = miss || s.stop > rd.target + 1e-9;
        const raw = over ? BUST : Math.abs(s.stop - rd.target) * 100;
        s.last = { raw, score: raw * mult, miss, over, maxxed: !over && raw <= MAXXED };
      }
      // drum roll: worst first, best last (ties: higher seat index first, so the lower index lands last)
      rd.order = S.slice().sort((a, b) => (b.last.score - a.last.score) || (b.index - a.index));
      rd.phase = 'reveal'; rd.t = 0; rd.k = 0;
    }

    function reveal(s, final) {
      s.revealed = true; s.errs.push(s.last.score); s.total += s.last.score;
      const i = S.indexOf(s), by = laneBy(i);
      const x = s.stop == null ? BAR_X + BAR_W - 30 : BAR_X + s.stop * BAR_W;
      if (s.last.over) {
        fx.shake(JUICE.SHAKE.bust); fx.sfx('wrong', s.id); // no sprite flash: reveal order depends on everyone's stops (seat-map)
        fx.pop(s.id, s.last.miss ? 'MISS!' : 'OVERFIT!', clamp(x, BAR_X + 30, BAR_X + BAR_W - 30), by - 8, PAL.red, 14);
        fx.burst(x, by + 9, JUICE.PART.koColor, 12);
      } else if (s.last.maxxed) {
        fx.pop(s.id, 'BENCHMAXXED!', clamp(x, BAR_X + 50, BAR_X + BAR_W - 50), by - 8, PAL.gold, 14);
        fx.burst(x, by + 9, PAL.gold, 12); fx.shake(JUICE.SHAKE.big);
        fx.sfx('bonus', s.id);
      } else fx.sfx(final ? 'coin_gain' : 'tick', s.id);
      if (final) fx.crown(rankBy(S, (o) => o.total, true)[0]);
    }

    function decide() {
      const ids = rankBy(S, (s) => s.total + (ROUNDS - s.errs.length) * 100, true);
      result = { ranking: ids, winners: [ids[0]] };
      const best = S.find((s) => s.p.id === ids[0]);
      flow.finish(result, (best.p.name || 'P' + (seatOf(best.p) + 1)) + ' wins: total error ' + best.total.toFixed(1));
    }

    function stepPlay(dt) {
      if (rd.phase === 'intro') {
        rd.t += dt;
        if (rd.t >= INTRO) { rd.phase = 'run'; rd.t = 0; fx.sfx('tick', 'bar'); }
        return;
      }
      if (rd.phase === 'run') {
        rd.t += dt * tempo;
        rd.pos = posAt(rd.t);
        for (const s of S) {
          if (s.stop != null) continue;
          const hit = s.p.cpu ? rd.pos >= s.plan : flow.human(s.p).pA;
          if (hit) { s.stop = rd.pos; s.hop = 0.2; fx.sfx('jump', s.id); fx.squash(s.id, 'jump'); }
        }
        if (S.every((s) => s.stop != null) || rd.t >= runLen() + OVERRUN) finishRound();
        return;
      }
      if (rd.phase === 'reveal') {
        rd.t += dt;
        while (rd.k < rd.order.length && rd.t >= (rd.k + 1) * TICK) { reveal(rd.order[rd.k], rd.k === rd.order.length - 1); rd.k++; }
        if (rd.k >= rd.order.length && rd.t >= rd.order.length * TICK + SETTLE) {
          rd.n++;
          if (rd.n >= ROUNDS) { rd.phase = 'over'; decide(); } else startRound();
        }
      }
    }

    function timeUp() {
      if (rd.phase === 'intro' || rd.phase === 'run') finishRound();
      if (rd.phase === 'reveal') while (rd.k < rd.order.length) { reveal(rd.order[rd.k], rd.k === rd.order.length - 1); rd.k++; }
      for (const s of S) while (s.errs.length < ROUNDS) { s.errs.push(100); s.total += 100; }
      rd.phase = 'over';
      decide();
    }

    // ---------- drawing (reads state only) ----------
    function redX(g, x, y) {
      for (let k = -5; k <= 5; k++) { rect(g, x + k - 1, y + k - 1, 3, 3, PAL.red); rect(g, x + k - 1, y - k - 1, 3, 3, PAL.red); }
    }
    const shownResult = (s) => (rd.phase === 'reveal' || rd.phase === 'over') && s.revealed && s.last;
    function errText(s) {
      const r = s.last;
      if (r.miss) return 'MISS ' + r.score.toFixed(0);
      if (r.over) return 'OVER ' + r.score.toFixed(0);
      return '±' + r.score.toFixed(1);
    }

    function drawBars(g) {
      const tx = BAR_X + rd.target * BAR_W;
      S.forEach((s, i) => {
        const by = laneBy(i);
        const col = seatCol(s.p);
        // track: 2 px dark outline, translucent inside (C2)
        rect(g, BAR_X - 2, by - 2, BAR_W + 4, 22, PAL.deep);
        g.save(); g.globalAlpha = 0.75; rect(g, BAR_X, by, BAR_W, 18, PAL.navy); g.restore();
        for (let k = 1; k < 10; k++) rect(g, BAR_X + (k * BAR_W) / 10, by + 14, 1, 4, PAL.peri2);
        const done = shownResult(s);
        const blindRound = rd.n > 0 && rd.phase !== 'over';
        if (rd.phase === 'run' && s.stop == null) {
          const dark = rd.pos > rd.blind;
          rect(g, BAR_X, by + 2, Math.min(rd.pos, rd.blind) * BAR_W, 14, col);
          if (dark) text(g, '???', BAR_X + rd.blind * BAR_W + 22, by + 9, { size: 10, color: PAL.white });
        } else if (s.stop != null && !done && (rd.phase === 'run' || rd.phase === 'reveal')) {
          // locked in, not revealed yet: in blind rounds the bar stays dark past the blind point
          const v = blindRound ? Math.min(s.stop, rd.blind) : s.stop;
          rect(g, BAR_X, by + 2, v * BAR_W, 14, col);
          if (blindRound) text(g, 'LOCKED', BAR_X + rd.blind * BAR_W + 30, by + 9, { size: 9, color: PAL.white });
          else rect(g, BAR_X + s.stop * BAR_W - 1, by - 3, 3, 24, PAL.white);
        } else if (done) {
          const v = s.stop == null ? 1 : s.stop;
          rect(g, BAR_X, by + 2, v * BAR_W, 14, col);
          if (s.stop != null) rect(g, BAR_X + s.stop * BAR_W - 1, by - 3, 3, 24, PAL.white);
          if (s.last.over) redX(g, s.stop == null ? BAR_X + BAR_W - 8 : BAR_X + s.stop * BAR_W, by + 9);
          // ghost ticks: the other players' stops this round, once revealed
          for (const o of S) {
            if (o === s || !o.revealed || o.stop == null) continue;
            g.save(); g.globalAlpha = 0.75; rect(g, BAR_X + o.stop * BAR_W - 1, by - 4, 2, 6, seatCol(o.p)); g.restore();
          }
        }
      });
      // target mark across all lanes
      const yEnd = top + lanes * laneH;
      rect(g, tx - 1, top - 2, 3, yEnd - top, PAL.white);
      g.save(); g.globalAlpha = 0.25; rect(g, tx - 6, top - 2, 13, yEnd - top, PAL.peri); g.restore();
      panel(g, tx - 26, top - 16, 52, 14, PAL.navy, PAL.white);
      text(g, 'TARGET', tx, top - 9, { size: 8, color: PAL.white, shadow: false });
    }

    function drawLanesFront(g) {
      const ranked = rankBy(S, (s) => s.total, true);
      S.forEach((s, i) => {
        const y = top + i * laneH, by = laneBy(i);
        const h = Math.min(48, laneH - 10);
        shadow(g, 56, y + laneH - 4, 22);
        drawActor(g, fx, s.p, 56, y + laneH - 4 - (s.hop > 0 ? 6 : 0), { h, air: s.hop > 0, t: anim });
        if (fx.leader === s.id) fx.drawCrown(g, 56, y + laneH - 6 - h);
        headTag(g, s.p, 88, by + 2);
        // columns: error | total | place, each in its own column (never overlapping)
        if (shownResult(s)) {
          const r = s.last;
          text(g, errText(s), COLS.ERR_X, by + 9, { size: 11, align: 'left', color: r.over ? PAL.red : r.raw < 3 ? PAL.green : PAL.text, mono: true });
        }
        const place = ranked.indexOf(s.p.id) + 1;
        text(g, s.total.toFixed(1), COLS.TOTAL_R, by + 9, { size: 12, align: 'right', color: PAL.white, mono: true });
        if (s.errs.length) text(g, ['1st', '2nd', '3rd', '4th'][place - 1], COLS.PLACE_R, by + 9, { size: 10, align: 'right', color: place === 1 ? PAL.green : PAL.peri });
      });
    }

    function drawHud(g) {
      const x2 = rd.n >= ROUNDS - 1;
      panel(g, 8, 4, 176, 22, PAL.deep, x2 ? PAL.red : PAL.peri);
      text(g, 'ROUND ' + Math.min(ROUNDS, rd.n + 1) + ' / ' + ROUNDS + (x2 ? '  x2!' : rd.n > 0 ? '  BLIND' : ''), 96, 15, { size: 11, color: PAL.white });
      panel(g, W - 158, 4, 150, 22, PAL.deep, PAL.peri);
      text(g, 'TOTAL ERROR', W - 83, 15, { size: 11, color: PAL.white });
      if (!flow.playing) return; // countdown and finish carry their own instructions
      const yEnd = top + lanes * laneH;
      if (rd.phase === 'intro' && flow.playing && flow.sinceGo > 0.7) {
        text(g, 'ROUND ' + (rd.n + 1) + ' - ' + CURVE_NAME[rd.curve] + (rd.n > 0 ? ' - BLIND' : '') + (x2 ? ' - x2!' : ''), W / 2, yEnd + 14, { size: 14, color: x2 ? PAL.red : PAL.peri });
      } else if (rd.phase === 'reveal') text(g, 'REVEAL...', W / 2, yEnd + 14, { size: 12, color: PAL.white });
      else text(g, 'A: STOP!  (past TARGET = OVERFIT)', W / 2, yEnd + 14, { size: 12, color: rd.phase === 'run' ? PAL.white : PAL.peri2 });
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        // sim in fixed STEP ticks on the sim clock (frozen by hit-stop, paid back after); time limit on the raw clock
        anim += flow.update(dt, (h) => {
          if (result) return;
          tempo = flow.tempo;                 // a rule: x1.25 bar speed in the last 5 s of the cap
          stepPlay(h);
          if (!result && flow.timeUp()) timeUp();
        });
        for (const s of S) s.hop = Math.max(0, s.hop - dt);
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBg(g, ctx, W, H, () => { drawBackdrop(g, W, H); drawFloor(g, 0, 300, W, H - 300, 32); });
        if (flow.carding) { drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'BENCHMARK SHOOTOUT'); return; }
        // calm the art behind each lane so bars and columns read at once (C2)
        if (hasBg(ctx)) for (let i = 0; i < lanes; i++) veil(g, 6, top + i * laneH + 2, W - 12, laneH - 4, PAL.deep, 0.35, false);
        drawHud(g);
        fx.beginWorld(g);
        drawBars(g);
        fx.endWorld(g);
        drawLanesFront(g);   // characters, tags and columns stay unshaken
        fx.drawOverlay(g);
        drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'BENCHMARK SHOOTOUT', 'Press A to stop your bar ON or just before the TARGET. 3 rounds.', [
          { s: 'A: stop your bar as close to the TARGET as you dare', color: PAL.white },
          { s: 'Past it = OVERFIT (50 error). Round 3 counts x2', color: PAL.red },
        ], { x: 120, w: 500, y: 300, lineH: 20, size: 13 });   // bottom band, right of the lane tags: covers no one
      },
      dispose() {},
    };
  },
};

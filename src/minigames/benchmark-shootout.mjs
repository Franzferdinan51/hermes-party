// benchmark-shootout (battle): each round a benchmark bar runs from 0 to 100; press A to stop
// your bar as close to the TARGET mark as possible. From round 2 the bar goes dark halfway
// (blind run). 3 rounds; smallest total error wins. Full ranking 1-4.
import {
  PAL, rng as mkRng, makeSfx, readHuman, makeFlow, text, rect, panel,
  drawChar, shadow, headTag, drawTimer, drawFlowOverlay, drawBackdrop, drawFloor,
  rankBy,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 25.5;        // hard cap for the three rounds: 3 + 25.5 + 1.3 hold = 29.8 s <= durationSec (D5)
const ROUNDS = 3;
const INTRO = 1.0, REVEAL = 1.6, OVERRUN = 0.35;
const BAR_X = 120, BAR_W = 360;
// Separate columns right of the bar (R2-3): per-shot error left-aligned at ERR_X (room for 'MISS 99.9'),
// running total right-aligned at TOTAL_R (room for '999.9'), place right-aligned at PLACE_R.
export const COLS = { ERR_X: BAR_X + BAR_W + 6, TOTAL_R: 600, PLACE_R: 630 };

export default {
  id: 'benchmark-shootout',
  title: 'Benchmark Shootout',
  kind: 'battle',
  rules: 'Stop your benchmark bar on the TARGET mark with A. Rounds 2-3 go dark halfway. Smallest total error after 3 rounds wins.',
  controls: 'A: stop your bar.',
  durationSec: 30,
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const R = mkRng(ctx);
    const sfx = makeSfx(ctx);
    const flow = makeFlow(ctx, PLAY);
    const players = ctx.players.slice().sort((a, b) => a.index - b.index);
    let result = null;

    const S = players.map((p) => ({
      p, id: p.id, index: p.index, t: 0, total: 0, errs: [], stop: null, hop: 0,
      skill: R.range(0.025, 0.07), plan: 1, // CPU: planned stop value
    }));

    const rd = { n: 0, phase: 'intro', t: 0, target: 0.5, dur: 2.4, blind: 1.1, pos: 0 };

    function startRound() {
      rd.phase = 'intro'; rd.t = 0; rd.pos = 0;
      rd.target = R.range(0.45, 0.9);
      rd.dur = R.range(2.0, 2.8) - rd.n * 0.2;   // seconds for 0 -> 1
      rd.blind = rd.n === 0 ? 1.1 : R.range(0.4, 0.55);
      for (const s of S) {
        s.stop = null;
        let err = (R() * 2 - 1 + (R() * 2 - 1)) * 0.5 * s.skill * (1 + rd.n * 0.4);
        if (R.chance(0.1)) err += (R.chance(0.5) ? 1 : -1) * R.range(0.08, 0.18); // fumble
        s.plan = Math.min(1, Math.max(0.02, rd.target + err));
      }
      sfx('turn_banner');
    }
    startRound();

    function finishRound() {
      for (const s of S) {
        const v = s.stop == null ? 1 : s.stop;
        const e = Math.abs(v - rd.target) * 100;
        s.errs.push(e); s.total += e;
      }
      rd.phase = 'reveal'; rd.t = 0;
      sfx('dice_hit');
    }

    function decide() {
      const ids = rankBy(S, (s) => s.total + (3 - s.errs.length) * 100, true);
      result = { ranking: ids, winners: [ids[0]] };
      const best = S.find((s) => s.p.id === ids[0]);
      flow.finish((best.p.name || 'P' + (seatOf(best.p) + 1)) + ' wins: total error ' + best.total.toFixed(1));
    }

    function stepPlay(dt) {
      rd.t += dt;
      if (rd.phase === 'intro') {
        if (rd.t >= INTRO) { rd.phase = 'run'; rd.t = 0; sfx('dice_spin'); }
        return;
      }
      if (rd.phase === 'run') {
        rd.pos = Math.min(1, rd.t / rd.dur);
        for (const s of S) {
          if (s.stop != null) continue;
          let hit = false;
          if (s.p.cpu) hit = rd.pos >= s.plan;
          else hit = readHuman(ctx, s.p).pA;
          if (hit) { s.stop = rd.pos; s.hop = 0.2; sfx('menu_ok'); }
        }
        if (S.every((s) => s.stop != null) || rd.t >= rd.dur + OVERRUN) finishRound();
        return;
      }
      if (rd.phase === 'reveal' && rd.t >= REVEAL) {
        rd.n++;
        if (rd.n >= ROUNDS) { rd.phase = 'over'; decide(); } else startRound();
      }
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        const play = flow.step(dt);
        for (const s of S) { s.t += dt; s.hop = Math.max(0, s.hop - dt); }
        if (play > 0) {
          stepPlay(play);
          if (!result && flow.timeUp()) { while (S.some((s) => s.errs.length < ROUNDS)) { if (rd.phase === 'run' || rd.phase === 'intro') finishRound(); else for (const s of S) if (s.errs.length < ROUNDS) { s.errs.push(100); s.total += 100; } } decide(); }
        }
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBackdrop(g, W, H);
        drawFloor(g, 0, 300, W, H - 300, 32);
        // round header
        panel(g, 8, 4, 150, 22, PAL.deep, PAL.peri);
        text(g, 'ROUND ' + Math.min(ROUNDS, rd.n + 1) + ' / ' + ROUNDS + (rd.n > 0 ? '  BLIND' : ''), 83, 15, { size: 11, color: PAL.white });
        panel(g, W - 158, 4, 150, 22, PAL.deep, PAL.peri);
        text(g, 'TOTAL ERROR', W - 83, 15, { size: 11, color: PAL.white });
        drawTimer(g, W, flow);

        const lanes = S.length;
        const laneH = Math.min(66, Math.floor(260 / lanes));
        const top = 44;
        const tx = BAR_X + rd.target * BAR_W;
        const ranked = rankBy(S, (s) => s.total, true);
        S.forEach((s, i) => {
          const y = top + i * laneH;
          const by = y + laneH / 2 - 9;
          const col = seatCol(s.p);
          // character
          shadow(g, 56, y + laneH - 4, 22);
          drawChar(g, s.p, 56, y + laneH - 4 - (s.hop > 0 ? 6 : 0), { h: Math.min(48, laneH - 10), air: s.hop > 0, t: s.t });
          headTag(g, s.p, 88, by + 2);
          // bar track
          rect(g, BAR_X - 2, by - 2, BAR_W + 4, 22, PAL.peri2);
          rect(g, BAR_X, by, BAR_W, 18, PAL.deep);
          for (let k = 1; k < 10; k++) rect(g, BAR_X + (k * BAR_W) / 10, by + 14, 1, 4, PAL.stone2);
          // fill
          const running = rd.phase === 'run';
          const v = s.stop != null ? s.stop : running ? rd.pos : 0;
          const dark = running && s.stop == null && rd.pos > rd.blind;
          if (!dark) rect(g, BAR_X, by + 2, v * BAR_W, 14, col);
          else {
            rect(g, BAR_X, by + 2, rd.blind * BAR_W, 14, col);
            text(g, '???', BAR_X + rd.blind * BAR_W + 22, by + 9, { size: 10, color: PAL.peri });
          }
          if (s.stop != null) rect(g, BAR_X + s.stop * BAR_W - 1, by - 3, 3, 24, PAL.white);
          // per-round result
          if (rd.phase === 'reveal' || rd.phase === 'over') {
            const e = s.errs[s.errs.length - 1];
            if (e != null) text(g, (s.stop == null ? 'MISS ' : '±') + e.toFixed(1), COLS.ERR_X, by + 9, { size: 11, align: 'left', color: e < 3 ? PAL.green : e > 15 ? PAL.red : PAL.text, mono: true });
          }
          // total + place (own columns, never under the error)
          const place = ranked.indexOf(s.p.id) + 1;
          text(g, s.total.toFixed(1), COLS.TOTAL_R, by + 9, { size: 12, align: 'right', color: PAL.white, mono: true });
          if (s.errs.length) text(g, ['1st', '2nd', '3rd', '4th'][place - 1], COLS.PLACE_R, by + 9, { size: 10, align: 'right', color: place === 1 ? PAL.green : PAL.peri });
        });
        // target mark across all lanes
        const yEnd = top + lanes * laneH;
        rect(g, tx - 1, top - 2, 3, yEnd - top, PAL.white);
        g.save(); g.globalAlpha = 0.25; rect(g, tx - 6, top - 2, 13, yEnd - top, PAL.peri); g.restore();
        panel(g, tx - 26, top - 16, 52, 14, PAL.navy, PAL.white);
        text(g, 'TARGET', tx, top - 9, { size: 8, color: PAL.white, shadow: false });
        if (rd.phase === 'intro' && flow.playing && flow.sinceGo > 0.7) text(g, 'ROUND ' + (rd.n + 1) + (rd.n > 0 ? ' - BLIND RUN' : ''), W / 2, yEnd + 14, { size: 14, color: PAL.peri });
        else text(g, 'A: STOP!', W / 2, yEnd + 14, { size: 12, color: rd.phase === 'run' ? PAL.white : PAL.peri2 });
        drawFlowOverlay(g, W, H, flow, 'BENCHMARK SHOOTOUT', 'Press A to stop your bar on the TARGET. 3 rounds.');
      },
      dispose() {},
    };
  },
};

// N5 Gradient Descent — duel (qa/fun/plan.md section 6). Each player's sprite slides down a loss curve, speeding up.
// HOLD A = brake. Stop as close as possible to the MINIMUM line without crossing it into the OVERFIT pit (crossing =
// no score for that run, tumble). Best of 3 runs (first to 2 run wins); run 3 has fog over the last 30% of the curve.
//
// Duel = 2 players, one lane each. 3-4 players get 3-4 lanes with the same rules (first to 2 run wins).
// Skill only: the run winner is the smallest gap to the line; no random rule. ctx.rng picks the three line positions
// (shared by every lane, so fair) and the CPU brake plans (4-14 px short, 15% too late).
// Result: rank by run wins, then the sum of run scores (100 - gap px, 0 for a bust). Players equal on both are ALL in
// `winners` (a tie; the board maps winners.length !== 1 to duel winner null).
//
// Timing: rules run on RAW dt in fixed steps (hit-stop / slow-mo never change the result); juice is cosmetic.
import { createJuice, JUICE, seatColor } from './lib-fx/juice.mjs';
import {
  PAL, STEP, COUNT_SEC, makeTicker, keys, rect, text, panel, headTag, drawBackdrop, drawBg, drawCountdown, label, clamp,
} from './lib-new-duel/common.mjs';

export const GD = Object.freeze({
  runs: 3, toWin: 2, x0: 64, xEnd: 600, lineMin: 440, lineMax: 520,
  v0: 40, accel: 160, brake: 420, intro: 0.9, slideMax: 3.2, revealGap: 0.35, revealTail: 0.7,
  fogFrom: 0.7, fogIn: 0.6, perfect: 3, maxScore: 100,
  cpuShort: Object.freeze([4, 14]), cpuLate: 0.15, cpuLateExtra: Object.freeze([12, 40]),
});
const TOP = 48;
const fogX = GD.x0 + GD.fogFrom * (GD.xEnd - GD.x0);

export default {
  id: 'gradient-descent',
  title: 'Gradient Descent',
  kind: 'duel',
  rules: 'HOLD A to brake. Stop closest to the MINIMUM line; cross it and you OVERFIT. First to win 2 runs!',
  controls: 'Hold A = brake',
  durationSec: 24, // 2.4 countdown + 3 x (0.9 intro + <=3.2 slide + reveal) + 0.6 slow-mo + 1.3 card

  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = createJuice(ctx, { enabled: ctx.juice !== false });
    const rng = ctx.rng;
    const n = ctx.players.length;
    const lines = Array.from({ length: GD.runs }, () => Math.round(GD.lineMin + (GD.lineMax - GD.lineMin) * rng()));
    const laneH = Math.floor((H - TOP - 4) / n);
    const size = n > 2 ? Math.min(40, laneH - 38) : JUICE.SPRITE;
    const S = ctx.players.map((p, i) => ({
      p, lane: i, x: GD.x0, v: 0, braking: false, hold: false, done: null, err: 0, wins: 0, total: 0,
      runs: [], aim: 0, sparkT: 0, revealed: false, stopT: -9,
    }));
    const tick = makeTicker();
    let t = 0, phase = 'count', beep = 4, run = 0, pt = 0, cardT = 0;
    let order = [], shownK = 0, runWinners = [], result = null, how = '', score = '';

    const lane = (s) => TOP + s.lane * laneH;
    const curveY = (s, x) => {
      const u = clamp((x - GD.x0) / (GD.xEnd - GD.x0), 0, 1);
      const top = lane(s) + size + 6, depth = laneH - size - 14;
      return top + depth * (1 - (1 - u) * (1 - u));
    };
    const line = () => lines[Math.min(run, GD.runs - 1)];
    const fogged = () => run === GD.runs - 1;

    function startRun() {
      phase = 'intro'; pt = 0;
      for (const s of S) {
        s.x = GD.x0; s.v = 0; s.braking = false; s.done = null; s.err = 0; s.revealed = false;
        fx.reaction(s.p.id, null);
        if (s.p.cpu) {
          const short = GD.cpuShort[0] + (GD.cpuShort[1] - GD.cpuShort[0]) * rng();
          const late = rng() < GD.cpuLate;
          const extra = GD.cpuLateExtra[0] + (GD.cpuLateExtra[1] - GD.cpuLateExtra[0]) * rng();
          s.aim = line() - short + (late ? short + extra : 0);
        }
      }
      fx.sfx('turn_banner');
    }

    function stop(s) {
      s.done = 'stop'; s.v = 0; s.braking = false; s.err = line() - s.x; s.stopT = t;
      fx.squash(s.p.id, 'land');
      fx.sfx('step', s.p.id);
    }

    function bust(s) {
      s.done = 'bust'; s.braking = false; s.err = Infinity; s.x = Math.min(s.x, line() + 10);
      const y = curveY(s, line());
      fx.reaction(s.p.id, 'ko'); fx.flash(s.p.id);
      fx.shake(JUICE.SHAKE.bust); fx.hitStop(JUICE.HITSTOP_MS.ko);
      fx.burst(line() + 6, y - 6, JUICE.PART.koColor, JUICE.PART.ko);
      fx.pop(s.p.id, 'OVERFIT!', line() + 40, y - size - 4, PAL.red, JUICE.POP.big);
      fx.sfx('coin_lose', s.p.id);
    }

    function startReveal() {
      phase = 'reveal'; pt = 0; shownK = 0;
      for (const s of S) {
        const sc = s.done === 'bust' ? 0 : Math.max(0, GD.maxScore - s.err);
        s.runs.push({ x: s.x, bust: s.done === 'bust', score: sc }); s.total += sc;
      }
      order = S.slice().sort((a, b) => (b.err - a.err) || (b.lane - a.lane)); // worst first, best last
      const ok = S.filter((s) => s.done !== 'bust');
      const best = ok.length ? Math.min(...ok.map((s) => s.err)) : null;
      runWinners = best == null ? [] : ok.filter((s) => Math.abs(s.err - best) <= 1e-6);
      for (const s of runWinners) s.wins++;
    }

    function revealOne(s) {
      s.revealed = true;
      const y = curveY(s, Math.min(s.x, line())) - size - 8;
      const x = clamp(s.x, 40, W - 60);
      if (s.done === 'bust') { fx.pop(s.p.id, 'NO SCORE', x, y, PAL.red); fx.sfx('menu_back', s.p.id); return; }
      const gap = Math.round(s.err);
      const win = runWinners.includes(s);
      fx.pop(s.p.id, s.err <= GD.perfect ? 'PERFECT ' + gap + 'px' : gap + 'px short', x, y, win ? PAL.white : seatColor(s.p), win ? JUICE.POP.big : JUICE.POP.small);
      if (win) {
        fx.burst(s.x, curveY(s, s.x) - 10, seatColor(s.p), 14);
        fx.shake(JUICE.SHAKE.big); fx.sfx('dice_hit');
        fx.pop(s.p.id + '#run', 'RUN WIN!', 140, lane(s) + 16, seatColor(s.p), JUICE.POP.big);
        fx.reaction(s.p.id, 'win');
      } else fx.sfx('menu_move', s.p.id);
    }

    function updateLeader() {
      const top = Math.max(...S.map((s) => s.wins));
      const lead = S.filter((s) => s.wins === top);
      fx.crown(top > 0 && lead.length === 1 ? lead[0].p.id : null);
    }

    function decide() {
      const rows = S.slice().sort((a, b) => (b.wins - a.wins) || (Math.abs(b.total - a.total) > 1e-6 ? b.total - a.total : 0) || (a.p.index - b.p.index));
      const tied = (a, b) => a.wins === b.wins && Math.abs(a.total - b.total) <= 1e-6;
      result = { ranking: rows.map((s) => s.p.id), winners: rows.filter((s) => tied(s, rows[0])).map((s) => s.p.id) };
      how = result.winners.length > 1 ? 'DEAD HEAT — TIE!' : `${label(rows[0].p)} FOUND THE MINIMUM!`;
      score = rows.map((s) => s.wins).join('-'); // run wins, best first: '2-0', '2-1', '2-1-0'
      fx.slowmo();
      phase = 'slow';
    }

    function step(h) {
      t += h;
      if (phase === 'count') {
        const k = Math.ceil((COUNT_SEC - t) / (COUNT_SEC / 3));
        if (k < beep && k > 0) { beep = k; fx.sfx('menu_move'); }
        if (t >= COUNT_SEC) { ctx.sfx && ctx.sfx('start'); startRun(); }
        return;
      }
      pt += h;
      if (phase === 'intro') {
        if (pt >= GD.intro) { phase = 'slide'; pt = 0; for (const s of S) s.v = GD.v0; fx.sfx('whoosh'); }
        return;
      }
      if (phase === 'slide') {
        for (const s of S) {
          if (s.done) continue;
          const brakeOn = s.p.cpu ? s.x + (s.v * s.v) / (2 * GD.brake) >= s.aim : s.hold;
          s.braking = brakeOn;
          if (brakeOn) {
            s.v -= GD.brake * h;
            if (s.v <= 0) { s.v = 0; s.x = Math.min(s.x, line()); stop(s); continue; }
            s.sparkT += h;
            if (s.sparkT >= 0.06) { s.sparkT = 0; fx.burst(s.x - 12, curveY(s, s.x) - 2, PAL.white, 3); }
          } else s.v += GD.accel * h;
          s.x += s.v * h;
          if (s.x > line()) bust(s);
        }
        if (pt >= GD.slideMax) for (const s of S) if (!s.done) stop(s);
        if (S.every((s) => s.done)) startReveal();
        return;
      }
      if (phase === 'reveal') {
        while (shownK < order.length && pt >= GD.revealGap * (shownK + 1)) revealOne(order[shownK++]);
        if (shownK >= order.length && pt >= GD.revealGap * order.length + GD.revealTail) {
          updateLeader();
          // `run` stays on the run just played when the duel is decided, so the HUD reads RUN 2/3 after a 2-0.
          if (S.some((s) => s.wins >= GD.toWin) || run + 1 >= GD.runs) decide(); else { run++; startRun(); }
        }
        return;
      }
      if (phase === 'slow') {
        if (!fx.slowmoActive) { phase = 'card'; cardT = 0; fx.finish(result); ctx.sfx && ctx.sfx('finish'); }
        return;
      }
      if (phase === 'card') { cardT += h; if (cardT >= JUICE.CARD.hold) phase = 'done'; }
    }

    function drawLane(g, s) {
      const top = lane(s), bot = top + laneH - 2, L = line();
      const fog = fogged() && ((phase === 'intro' && pt >= GD.fogIn) || phase === 'slide'); // lifts for the reveal
      const ga = g.globalAlpha, art = !!ctx.bg; // C2: on the HD-2D art the lane and floors are translucent overlays
      if (art) g.globalAlpha = ga * 0.55;
      rect(g, 0, top, W, laneH - 2, s.lane % 2 ? '#1E1E3C' : '#1A1A36');
      g.globalAlpha = ga;
      rect(g, 0, top, W, art ? 2 : 1, art ? PAL.deep : '#2E2E5C');
      if (art) g.globalAlpha = ga * 0.75;
      // start platform
      rect(g, 8, curveY(s, GD.x0), GD.x0 - 8, bot - curveY(s, GD.x0), PAL.stone2);
      // the loss curve floor up to the minimum line
      for (let x = GD.x0; x < L; x += 4) rect(g, x, curveY(s, x), Math.min(4, L - x), bot - curveY(s, x), PAL.stone);
      // OVERFIT pit: dark red drop with spikes
      rect(g, L, curveY(s, L) + 6, W - L, bot - curveY(s, L) - 6, '#3A1426');
      g.globalAlpha = ga;
      for (let x = GD.x0; x < L; x += 4) {
        const y = curveY(s, x);
        if (art) rect(g, x, y + 2, Math.min(4, L - x), 2, PAL.deep);
        rect(g, x, y, Math.min(4, L - x), 2, PAL.peri);
      }
      for (let x = L + 4; x < W - 4; x += 10) {
        rect(g, x + 3, bot - 10, 4, 8, PAL.red);
        rect(g, x + 4, bot - 14, 2, 4, PAL.red);
      }
      text(g, 'OVERFIT', Math.min(W - 40, L + 46), Math.max(top + 14, bot - 26), { size: laneH > 100 ? 12 : 9, color: PAL.red });
      // MINIMUM line
      for (let y = top + 6; y < curveY(s, L) + 6; y += 8) rect(g, L - 1, y, 3, 5, PAL.green);
      text(g, 'MIN', L, top + 10, { size: 9, color: PAL.green });
      // ghost ticks of earlier runs
      s.runs.forEach((r, k) => { if (!r.bust && (k < run || result)) rect(g, Math.round(r.x) - 1, curveY(s, r.x) - 8, 3, 8, seatColor(s.p)); });
      // sprite
      const x = Math.min(s.x, L + 10);
      const moving = phase === 'slide' && !s.done;
      const frame = moving && !s.braking ? 1 + (Math.floor(s.x / 18) % 2) : 0;
      if (moving && s.v > 200) for (let k = 0; k < 3; k++) rect(g, x - 34 - k * 10, curveY(s, x) - 14 - k * 9, 8 + k * 2, 2, PAL.peri2);
      fx.drawSprite(g, s.p, x, curveY(s, x), { frame, size });
      if (s.braking && moving) text(g, 'BRAKE', x, curveY(s, x) - size - 16, { size: 8, color: PAL.white });
      headTag(g, s.p, x, curveY(s, x) - size - 2);
      if (fx.leader === s.p.id) fx.drawCrown(g, x, curveY(s, x) - size - 16);
      if (fog) {
        const a = g.globalAlpha;
        g.globalAlpha = a * 0.93; rect(g, fogX, top + 1, W - fogX, laneH - 3, PAL.fog); g.globalAlpha = a;
        for (let k = 0; k < 6; k++) rect(g, fogX - 6 + Math.round(3 * Math.sin(t * 2 + k + s.lane)), top + 4 + k * (laneH / 6), 8, laneH / 8, PAL.fog);
        text(g, '? ? ?', (fogX + W) / 2, top + laneH / 2, { size: 16, color: PAL.deep, shadow: false });
      }
      // lane label + run pips
      text(g, `${label(s.p)} ${s.p.name || ''}`, 12, top + 12, { size: 10, align: 'left', color: seatColor(s.p) });
      for (let k = 0; k < GD.toWin; k++) {
        rect(g, 14 + k * 12, top + 22, 9, 9, seatColor(s.p));
        if (k >= s.wins) rect(g, 16 + k * 12, top + 24, 5, 5, PAL.deep);
      }
    }

    return {
      update(dt) {
        dt = Math.max(0, Number(dt) || 0);
        fx.update(dt);
        if (phase === 'done') return result;
        for (const s of S) if (!s.p.cpu) s.hold = keys(ctx, s.p).down('a');
        const steps = tick.take(dt);
        for (let i = 0; i < steps && phase !== 'done'; i++) step(STEP);
        return phase === 'done' ? result : null;
      },

      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.1)) drawBackdrop(g, W, H, TOP);
        fx.beginWorld(g);
        for (const s of S) drawLane(g, s);
        fx.endWorld(g);
        const carded = phase === 'card' || phase === 'done';
        if (!carded) { // on the finish card the FINISH! banner owns the top; the run count moves under the score
          panel(g, W / 2 - 64, 6, 128, 26, PAL.deep, fogged() && phase !== 'count' ? PAL.fog : PAL.peri);
          text(g, phase === 'count' ? 'BEST OF 3' : `RUN ${run + 1}/${GD.runs}`, W / 2, 19, { size: 13, color: PAL.white });
        }
        if (phase === 'intro') {
          text(g, `RUN ${run + 1}`, W / 2, H / 2 - 10, { size: 34, color: PAL.white, shadowColor: PAL.blue });
          text(g, fogged() ? 'FOG! Remember where the MIN line is' : 'HOLD A to brake — stop at MIN', W / 2, H / 2 + 22, { size: 12, color: fogged() ? PAL.fog : PAL.text });
        }
        fx.drawOverlay(g);
        drawCountdown(g, W, H, t, 'GRADIENT DESCENT', 'HOLD A to brake. Stop at MIN — past it you OVERFIT.');
        if (phase === 'card' || phase === 'done') {
          fx.drawFinishCard(g, result, ctx.players);
          // the result line appears once the FINISH! banner has settled at the top (y 30), so the moving banner
          // never crosses it; the score sits in a left column, clear of the winner sprites (centre +-110 px)
          if (cardT >= JUICE.CARD.bannerSec) text(g, how, W / 2, 64, { size: 14, color: PAL.peri });
          text(g, score, 110, 170, { size: 28, color: PAL.white, shadowColor: PAL.blue });
          text(g, 'RUNS', 110, 190, { size: 10, color: PAL.text });
          text(g, `RUN ${run + 1}/${GD.runs}`, 110, 206, { size: 10, color: PAL.peri });
        }
      },

      dispose() {},
      get state() { return { phase, run, score, lines: lines.slice(), players: S.map((s) => ({ x: s.x, done: s.done, wins: s.wins, total: s.total, runs: s.runs.slice() })) }; },
    };
  },
};

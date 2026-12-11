// Merge Conflict (4way): reflex. After a delay a prompt appears; the first seat to press its key merges and climbs one
// step of a 5-step temple stair. Wrong key, pressing early, pressing on a red "DON'T MERGE" fake-out, or pressing
// while your pedestal is not lit (spotlight rounds) = 1 s lockout. First to 5, or most at 30 s, wins.
// qa/fun/plan.md section 5: (1) fair CPUs 0.30-0.55 s (+0.25 s in 20 %), 12 % wrong key; (2) 20 % fake-outs and
// 25 % spotlight rounds (1-2 lit seats); (3) visible stair race with MATCH POINT, wait delay shrinking from
// 0.7-2.3 s to 0.4-1.2 s over the game, and points count 2 in the last 5 s.
import {
  PAL, JUICE, makeJuice, createFlow, flowSec, rankBy, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawBg, drawHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const TARGET = 5;
const LOCK = 1;
const DIRS = ['up', 'down', 'left', 'right', 'a'];
const LABEL = { up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', a: 'A' };
const DCOL = { up: '#8585F9', down: '#6DF2A4', left: '#F26D6D', right: '#B98CF5', a: '#E6E6EF' };
const CPU = { base: 0.30, span: 0.25, slowP: 0.2, slow: 0.25, wrongP: 0.12, falseP: 0.08, fakeP: 0.15, unlitP: 0.10 };
const FAKE_P = 0.2, SPOT_P = 0.25, FAKE_SEC = 1.2, SHOW_SEC = 2.5;
const DELAY0 = [0.7, 1.6], DELAY1 = [0.4, 0.8];  // [min, span] at the start -> at the end of the game
const FEET = 268, STEP_H = 12;

export default {
  id: 'merge-conflict',
  title: 'Merge Conflict',
  kind: '4way',
  rules: 'Wait for the conflict prompt, then press its key first to merge and climb a step. Red DON\'T MERGE = hold still! In spotlight rounds only lit players may press. Wrong or early = 1 s lockout. Last 5 s: points count double. First to 5 wins.',
  controls: 'Press the shown key: up/down/left/right or A',
  durationSec: Math.ceil(flowSec(PLAY)),
  create(ctx) {
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const slot = Math.floor(640 / n);
    const S = players.map((p, i) => ({
      p, x: Math.round(slot * i + slot / 2), score: 0, lock: 0, anim: 0, hop: 0, last: 0, climb: 0,
      cpu: { pressAt: -1, key: null, falseAt: -1 },
    }));
    let time = 0;
    // round: 'wait' (delay) -> 'show' (prompt live; fake-outs too) -> 'won' (brief result)
    const R = { phase: 'wait', t: 0, delay: 0, key: null, fake: false, lit: null, winner: -1, num: 0, held: false };

    const isLit = (i) => !R.lit || R.lit.includes(i);

    function startRound() {
      const u = Math.min(1, time / PLAY);
      const lo = DELAY0[0] + (DELAY1[0] - DELAY0[0]) * u, span = DELAY0[1] + (DELAY1[1] - DELAY0[1]) * u;
      R.phase = 'wait'; R.t = 0; R.delay = lo + rng() * span; R.winner = -1; R.held = false; R.num++;
      R.key = DIRS[Math.floor(rng() * DIRS.length)];
      R.fake = rng() < FAKE_P;
      R.lit = null;
      if (!R.fake && n > 1 && rng() < SPOT_P) {
        const idx = S.map((s, i) => i);
        for (let k = idx.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [idx[k], idx[j]] = [idx[j], idx[k]]; }
        R.lit = idx.slice(0, Math.min(n - 1, 1 + Math.floor(rng() * 2))).sort((a, b) => a - b);
      }
      for (const s of S) {
        s.cpu.pressAt = -1; s.cpu.key = null;
        // impatient CPUs sometimes jump the gun
        s.cpu.falseAt = s.p.cpu && rng() < CPU.falseP ? time + rng() * R.delay : -1;
      }
    }
    startRound();

    function onShow() {
      S.forEach((s, i) => {
        if (!s.p.cpu) return;
        const react = time + CPU.base + rng() * CPU.span + (rng() < CPU.slowP ? CPU.slow : 0);
        let go;
        if (R.fake) go = rng() < CPU.fakeP;            // falls for the fake-out
        else if (!isLit(i)) go = rng() < CPU.unlitP;   // forgets it is not lit
        else go = true;
        s.cpu.pressAt = go ? react : -1;
        s.cpu.key = rng() < CPU.wrongP ? DIRS[Math.floor(rng() * DIRS.length)] : R.key; // occasional wrong key
      });
    }

    function lockout(s, why) {
      s.lock = LOCK;
      fx.pop(s.p.id, why, s.x, FEET - s.climb * STEP_H - 72, PAL.red, why.length > 5 ? JUICE.POP.small : JUICE.POP.big);
      fx.flash(s.p.id); fx.reaction(s.p.id, 'stun');
      fx.hitStop(JUICE.HITSTOP_MS.wrong); fx.shake(JUICE.SHAKE.stun * 0.6);
      fx.sfx('menu_back', s.p.id);
    }

    function press(s, i, key, fl) {
      if (s.lock > 0) return;
      if (R.phase === 'wait') return lockout(s, 'TOO EARLY');
      if (R.phase !== 'show') return;
      if (R.fake) return lockout(s, "DON'T!");
      if (!isLit(i)) return lockout(s, 'NOT LIT');
      if (key !== R.key) return lockout(s, 'WRONG');
      const pts = fl.tempo > 1 ? 2 : 1;                // last 5 s: each point counts 2 (a rule)
      s.score = Math.min(TARGET, s.score + pts); s.hop = 0.001; s.last = time;
      const head = FEET - s.score * STEP_H - 72;
      fx.pop(s.p.id, `+${pts}`, s.x, head);
      fx.burst(s.x, FEET - s.score * STEP_H, seatCol(s.p), pts > 1 ? 16 : 8);
      fx.squash(s.p.id, 'jump');
      if (pts > 1) fx.shake(JUICE.SHAKE.big);
      fx.sfx(pts > 1 ? 'star' : 'coin_gain', s.p.id);
      R.phase = 'won'; R.t = 0; R.winner = i;
      if (s.score >= TARGET) fl.finish();
      else if (s.score === TARGET - 1) fx.pop(s.p.id, 'MATCH POINT', s.x, head - 16, PAL.white);
    }

    function step(h, humans, fl) {
      time += h;
      R.t += h;
      anim(h);
      if (R.phase === 'wait' && R.t >= R.delay) { R.phase = 'show'; R.t = 0; onShow(); fx.sfx(R.fake ? 'item' : 'menu_ok'); }
      else if (R.phase === 'won' && R.t >= 0.8) startRound();
      else if (R.phase === 'show' && R.fake && R.t >= FAKE_SEC) { R.phase = 'won'; R.t = 0; R.winner = -1; R.held = true; }
      else if (R.phase === 'show' && R.t >= SHOW_SEC) { R.phase = 'won'; R.t = 0; R.winner = -1; } // nobody answered
      // collect presses in seat order with a seeded rotating start, so simultaneous presses are fair and deterministic
      const start = R.num % n;
      for (let k = 0; k < n && fl.playing; k++) {
        const i = (start + k) % n, s = S[i];
        if (s.lock > 0) {
          s.lock = Math.max(0, s.lock - h);
          if (s.lock === 0) fx.reaction(s.p.id, null);
          continue;
        }
        let key = null;
        if (s.p.cpu) {
          if (s.cpu.falseAt >= 0 && time >= s.cpu.falseAt && R.phase === 'wait') { key = DIRS[Math.floor(rng() * DIRS.length)]; s.cpu.falseAt = -1; }
          else if (s.cpu.pressAt >= 0 && time >= s.cpu.pressAt && R.phase === 'show') { key = s.cpu.key; s.cpu.pressAt = -1; }
        } else {
          for (const d of DIRS) if (humans[i].pressed[d]) { key = d; break; }
        }
        if (key) press(s, i, key, fl);
      }
      const sc = S.map((s) => s.score), top = Math.max(...sc);
      fx.crown(top > 0 && sc.filter((v) => v === top).length === 1 ? S[sc.indexOf(top)].p.id : null);
    }

    function anim(h) {
      for (const s of S) {
        s.anim += h;
        if (s.hop > 0) { s.hop += h; if (s.hop > 0.4) s.hop = 0; }
        s.climb += (s.score - s.climb) * Math.min(1, h * 10);   // walk up the stair
        if (Math.abs(s.score - s.climb) < 0.01) s.climb = s.score;
      }
    }

    const flow = createFlow(ctx, fx, PLAY, {
      step,
      idle: anim,
      // more points first; ties go to whoever reached that score earlier
      result() { return rankBy(players, (i) => S[i].score, (i) => -S[i].last); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      const card = flow.carding;
      fx.beginWorld(g);
      const hasBg = drawBg(g, ctx.bg);
      if (!hasBg) drawOlympus(g, t, 244);
      // central prompt board (navy HUD-like panel so the prompt reads over the forge)
      const live = R.phase === 'show' && flow.playing;
      if (!card) panel(g, 220, 34, 200, 92, PAL.deep, live ? (R.fake ? PAL.red : PAL.white) : PAL.marbleDark);
      if (!card) rect(g, 226, 40, 188, 80, live ? (R.fake ? '#3A0D1A' : PAL.navy) : PAL.bg);
      if (card) {
        // finish card: no prompt board
      } else if (flow.st.phase === 'count') {
        text(g, 'GET READY', 320, 86, { size: 16, align: 'center', color: PAL.peri });
      } else if (R.phase === 'wait') {
        const dots = '.'.repeat(1 + (Math.floor(t * 3) % 3));
        text(g, `rebasing${dots}`, 320, 82, { size: 14, mono: true, align: 'center', color: PAL.marbleMid });
        text(g, 'wait for it', 320, 102, { size: 9, align: 'center', color: PAL.marbleDark, shadow: 0 });
      } else if (R.phase === 'show') {
        if (R.fake) {
          drawCross(g, 320, 70, t);
          text(g, "DON'T MERGE!", 320, 112, { size: 13, align: 'center', color: PAL.red });
        } else {
          drawArrow(g, 320, 70, R.key, DCOL[R.key], t);
          text(g, R.lit ? `ONLY ${R.lit.map((i) => 'P' + (seatOf(S[i].p) + 1)).join(' + ')}: ${LABEL[R.key]}` : `CONFLICT! press ${LABEL[R.key]}`,
            320, 114, { size: 11, align: 'center', color: PAL.white });
        }
      } else {
        const w = R.winner >= 0 ? S[R.winner] : null;
        text(g, w ? 'MERGED' : R.held ? 'WELL HELD' : 'NO MERGE', 320, 80, { size: 20, align: 'center', color: w ? seatCol(w.p) : PAL.marbleMid });
        if (w) text(g, `by P${seatOf(w.p) + 1}`, 320, 102, { size: 11, align: 'center', color: PAL.text });
      }
      if (!hasBg) for (const px of [196, 430]) { rect(g, px, 40, 14, 204, PAL.marbleDark); rect(g, px + 2, 40, 3, 204, PAL.marbleMid); rect(g, px - 3, 36, 20, 6, PAL.marbleMid); }
      // spotlight rounds: light cones on the lit pedestals, the others dimmed
      const spot = R.lit && R.phase === 'show' && flow.playing;
      S.forEach((s, i) => {
        if (!spot) return;
        const lit = R.lit.includes(i);
        g.globalAlpha = lit ? 0.22 : 0.45;
        g.fillStyle = lit ? PAL.white : PAL.deep;
        g.beginPath();
        if (lit) { g.moveTo(s.x - 12, 28); g.lineTo(s.x + 12, 28); g.lineTo(s.x + 46, FEET + 14); g.lineTo(s.x - 46, FEET + 14); }
        else g.rect(s.x - slot / 2, 128, slot, FEET - 128 + 16);
        g.closePath(); g.fill();
        g.globalAlpha = 1;
      });
      // 5-step temple stairs + players
      S.forEach((s, i) => {
        rect(g, s.x - 41, FEET - 1, 82, 16, PAL.deep);
        rect(g, s.x - 40, FEET, 80, 14, PAL.marbleMid);
        rect(g, s.x - 40, FEET, 80, 2, PAL.marble);
        rect(g, s.x - 36, FEET + 14, 72, 30, PAL.marbleDark);
        rect(g, s.x - 36, FEET + 40, 72, 4, seatCol(s.p));
        for (let k = 1; k <= TARGET; k++) {
          const w = 64 - k * 8, y = FEET - k * STEP_H;
          rect(g, s.x - w / 2 - 1, y - 1, w + 2, STEP_H + 1, PAL.deep);
          rect(g, s.x - w / 2, y, w, STEP_H, k <= s.score ? PAL.marble : PAL.marbleDark);
          rect(g, s.x - w / 2, y, w, 2, k <= s.score ? seatCol(s.p) : PAL.marbleMid);
        }
        if (card) return;
        const base = FEET - s.climb * STEP_H;
        const hy = s.hop > 0 ? Math.sin((s.hop / 0.4) * Math.PI) * 22 : 0;
        drawPlayer(g, s.p, s.x, base - hy, s.anim, { fx, air: hy > 0, stunned: s.lock > 0, groundY: base, alpha: s.lock > 0 ? 0.7 : 1 });
        tag(g, s.p, s.x, base - hy - 52);
        if (fx.leader === s.p.id) fx.drawCrown(g, s.x, base - hy - 63);
        if (s.lock > 0) {
          rect(g, s.x - 22, base - 62 - hy - 14, 44, 5, PAL.deep);
          rect(g, s.x - 21, base - 62 - hy - 13, Math.round(42 * (s.lock / LOCK)), 3, PAL.red);
        } else if (s.score === TARGET - 1) {
          const k = Math.floor(t * 4) % 2;
          text(g, 'MATCH POINT', s.x, base - hy - 66 - k, { size: 9, align: 'center', color: PAL.white, shadowColor: PAL.red });
        }
      });
      fx.endWorld(g);
      fx.drawOverlay(g);
      if (!card) {
        // score: 5 pips (HUD stays navy)
        S.forEach((s) => {
          panel(g, s.x - slot / 2 + 6, 320, slot - 12, 34, PAL.deep, seatCol(s.p));
          text(g, shortName(s.p, 12), s.x - slot / 2 + 14, 334, { size: 10, color: PAL.text });
          for (let k = 0; k < TARGET; k++) {
            const px = s.x - slot / 2 + 14 + k * 12;
            rect(g, px, 340, 9, 9, PAL.deep);
            rect(g, px + 1, 341, 7, 7, k < s.score ? seatCol(s.p) : PAL.stoneHi);
          }
        });
        if (flow.playing && flow.timeLeft <= 5) text(g, 'DOUBLE POINTS!', 320, 142, { size: 14, align: 'center', color: PAL.white, shadowColor: PAL.red });
      }
      drawHud(g, 'Merge Conflict', fx, flow);
      drawCountdown(g, flow, 'Press the shown key first.  Red X = DON\'T press!', 140);
      drawFinish(g, fx, flow, players, S.map((s) => `P${seatOf(s.p) + 1}: ${s.score}`).join('    '));
    }

    return { update: (dt) => flow.update(dt), draw, dispose() {} };
  },
};

// chunky pixel arrow (or an "A" button) centred at (cx, cy)
function drawArrow(g, cx, cy, dir, col, t) {
  const pulse = Math.floor(t * 8) % 2 ? 2 : 0;
  if (dir === 'a') {
    rect(g, cx - 18 - pulse, cy - 18 - pulse, 36 + pulse * 2, 36 + pulse * 2, PAL.deep);
    rect(g, cx - 16 - pulse, cy - 16 - pulse, 32 + pulse * 2, 32 + pulse * 2, col);
    text(g, 'A', cx, cy + 9, { size: 24, align: 'center', color: PAL.deep, shadow: 0 });
    return;
  }
  // build an up-arrow from rows, then rotate by dir
  const cells = [];
  for (let r = 0; r < 5; r++) for (let c = -r; c <= r; c++) cells.push([c, r - 6]);
  for (let r = 0; r < 6; r++) for (let c = -2; c <= 2; c++) cells.push([c, r - 1]);
  const U = 4 + (pulse ? 1 : 0);
  const rot = { up: (x, y) => [x, y], down: (x, y) => [x, -y], left: (x, y) => [y, x], right: (x, y) => [-y, x] }[dir];
  for (const [x, y] of cells) { const [X, Y] = rot(x, y); rect(g, cx + X * U - 1, cy + Y * U + 2 - 1, U + 2, U + 2, PAL.deep); }
  for (const [x, y] of cells) { const [X, Y] = rot(x, y); rect(g, cx + X * U, cy + Y * U + 2, U, U, col); }
}

// red pixel X for the DON'T MERGE fake-out
function drawCross(g, cx, cy, t) {
  const U = 4 + (Math.floor(t * 8) % 2);
  for (let k = -4; k <= 4; k++) {
    rect(g, cx + k * U - 1, cy + k * U - 1, U + 2, U + 2, PAL.deep); rect(g, cx - k * U - 1, cy + k * U - 1, U + 2, U + 2, PAL.deep);
  }
  for (let k = -4; k <= 4; k++) { rect(g, cx + k * U, cy + k * U, U, U, PAL.red); rect(g, cx - k * U, cy + k * U, U, U, PAL.red); }
}

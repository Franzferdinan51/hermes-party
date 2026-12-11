// Merge Conflict (4way): reflex. After a random delay a prompt (arrow in a colour) appears;
// the first seat to press the matching key scores. Wrong key or pressing before the prompt = 1 s lockout.
// First to 5 points, or most points at 30 s, wins.
import {
  PAL, createFlow, rankBy, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawTimeHud, drawCountdown, drawFinish,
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

export default {
  id: 'merge-conflict',
  title: 'Merge Conflict',
  kind: '4way',
  rules: 'Wait for the conflict prompt, then press its key first to merge. Wrong or early press locks you out for 1 s. First to 5 or most at 30 s wins.',
  controls: 'Press the shown key: up/down/left/right or A',
  durationSec: 34,
  create(ctx) {
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const slot = Math.floor(640 / n);
    const S = players.map((p, i) => ({
      p, x: Math.round(slot * i + slot / 2), score: 0, lock: 0, anim: 0, hop: 0, pops: [], last: 0,
      cpu: { pressAt: -1, key: null, falseAt: -1 },
    }));
    let time = 0;
    // round: 'wait' (delay before prompt) -> 'show' (prompt live) -> 'won' (brief celebration)
    const R = { phase: 'wait', t: 0, delay: 0, key: null, winner: -1, num: 0 };

    function startRound() {
      R.phase = 'wait'; R.t = 0; R.delay = 0.7 + rng() * 1.6; R.key = DIRS[Math.floor(rng() * DIRS.length)]; R.winner = -1; R.num++;
      for (const s of S) {
        s.cpu.pressAt = -1; s.cpu.key = null;
        // impatient CPUs sometimes jump the gun
        s.cpu.falseAt = s.p.cpu && rng() < 0.08 ? time + rng() * R.delay : -1;
      }
    }
    startRound();

    function onShow() {
      for (const s of S) {
        if (!s.p.cpu) continue;
        s.cpu.pressAt = time + 0.15 + rng() * 0.2 + (rng() < 0.15 ? 0.25 : 0);
        s.cpu.key = rng() < 0.1 ? DIRS[Math.floor(rng() * DIRS.length)] : R.key; // occasional wrong key
      }
    }

    function press(s, key, flow) {
      if (s.lock > 0) return;
      if (R.phase === 'wait' || (R.phase === 'show' && key !== R.key)) {
        s.lock = LOCK; s.pops.push({ t: 0, txt: R.phase === 'wait' ? 'TOO EARLY' : 'WRONG', c: PAL.red });
        ctx.sfx && ctx.sfx('menu_back');
        return;
      }
      if (R.phase !== 'show') return;
      s.score++; s.hop = 0.001; s.last = time;
      s.pops.push({ t: 0, txt: '+1', c: seatCol(s.p) });
      ctx.sfx && ctx.sfx('coin_gain');
      R.phase = 'won'; R.t = 0; R.winner = S.indexOf(s);
      if (s.score >= TARGET) flow.finish();
    }

    function step(h, humans, flow) {
      time += h;
      R.t += h;
      anim(h);
      if (R.phase === 'wait' && R.t >= R.delay) { R.phase = 'show'; R.t = 0; onShow(); ctx.sfx && ctx.sfx('menu_ok'); }
      else if (R.phase === 'won' && R.t >= 0.8) startRound();
      else if (R.phase === 'show' && R.t >= 2.5) { R.phase = 'won'; R.t = 0; R.winner = -1; } // nobody answered
      // collect presses in seat order with a seeded rotating start, so simultaneous presses are fair and deterministic
      const start = R.num % n;
      for (let k = 0; k < n && flow.playing; k++) {
        const i = (start + k) % n, s = S[i];
        if (s.lock > 0) { s.lock = Math.max(0, s.lock - h); continue; }
        let key = null;
        if (s.p.cpu) {
          if (s.cpu.falseAt >= 0 && time >= s.cpu.falseAt && R.phase === 'wait') { key = DIRS[Math.floor(rng() * DIRS.length)]; s.cpu.falseAt = -1; }
          else if (s.cpu.pressAt >= 0 && time >= s.cpu.pressAt && R.phase === 'show') { key = s.cpu.key; s.cpu.pressAt = -1; }
        } else {
          for (const d of DIRS) if (humans[i].pressed[d]) { key = d; break; }
        }
        if (key) press(s, key, flow);
      }
    }

    function anim(h) {
      for (const s of S) {
        s.anim += h;
        if (s.hop > 0) { s.hop += h; if (s.hop > 0.4) s.hop = 0; }
        s.pops = s.pops.filter((q) => (q.t += h) < 0.9);
      }
    }

    const flow = createFlow(ctx, PLAY, {
      step,
      idle: anim,
      // more points first; ties go to whoever reached that score earlier
      result() { return rankBy(players, (i) => S[i].score, (i) => -S[i].last); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      drawOlympus(g, t, 244);
      // central altar / prompt board
      panel(g, 220, 44, 200, 110, PAL.deep, R.phase === 'show' ? PAL.white : PAL.marbleDark);
      rect(g, 226, 50, 188, 98, R.phase === 'show' ? PAL.navy : PAL.bg);
      if (!flow.playing && flow.st.phase === 'count') {
        text(g, 'GET READY', 320, 106, { size: 16, align: 'center', color: PAL.peri });
      } else if (R.phase === 'wait') {
        const dots = '.'.repeat(1 + (Math.floor(t * 3) % 3));
        text(g, `rebasing${dots}`, 320, 104, { size: 14, mono: true, align: 'center', color: PAL.marbleMid });
        text(g, 'wait for it', 320, 126, { size: 9, align: 'center', color: PAL.marbleDark, shadow: 0 });
      } else if (R.phase === 'show') {
        drawArrow(g, 320, 92, R.key, DCOL[R.key], t);
        text(g, `CONFLICT! press ${LABEL[R.key]}`, 320, 140, { size: 11, align: 'center', color: PAL.white });
      } else {
        const w = R.winner >= 0 ? S[R.winner] : null;
        text(g, w ? 'MERGED' : 'NO MERGE', 320, 100, { size: 20, align: 'center', color: w ? seatCol(w.p) : PAL.marbleMid });
        if (w) text(g, `by P${seatOf(w.p) + 1}`, 320, 124, { size: 11, align: 'center', color: PAL.text });
      }
      // pillars flanking the board
      for (const px of [196, 430]) { rect(g, px, 40, 14, 204, PAL.marbleDark); rect(g, px + 2, 40, 3, 204, PAL.marbleMid); rect(g, px - 3, 36, 20, 6, PAL.marbleMid); }
      // podiums + players
      S.forEach((s, i) => {
        const feet = 268;
        rect(g, s.x - 40, feet, 80, 14, PAL.marbleMid);
        rect(g, s.x - 40, feet, 80, 2, PAL.marble);
        rect(g, s.x - 36, feet + 14, 72, 30, PAL.marbleDark);
        rect(g, s.x - 36, feet + 40, 72, 4, seatCol(s.p));
        const hy = s.hop > 0 ? Math.sin((s.hop / 0.4) * Math.PI) * 22 : 0;
        drawPlayer(g, s.p, s.x, feet - hy, s.anim, { air: hy > 0, stunned: s.lock > 0, groundY: feet, alpha: s.lock > 0 ? 0.7 : 1 });
        tag(g, s.p, s.x, feet - hy - 52);
        if (s.lock > 0) {
          rect(g, s.x - 22, feet - 62 - hy - 14, 44, 5, PAL.deep);
          rect(g, s.x - 21, feet - 62 - hy - 13, Math.round(42 * (s.lock / LOCK)), 3, PAL.red);
        }
        s.pops.forEach((q) => text(g, q.txt, s.x, feet - 70 - q.t * 24, { size: q.txt.length > 3 ? 10 : 14, align: 'center', color: q.c }));
        // score: 5 pips
        panel(g, s.x - slot / 2 + 6, 320, slot - 12, 34, PAL.deep, seatCol(s.p));
        text(g, shortName(s.p, 12), s.x - slot / 2 + 14, 334, { size: 10, color: PAL.text });
        for (let k = 0; k < TARGET; k++) {
          const px = s.x - slot / 2 + 14 + k * 12;
          rect(g, px, 340, 9, 9, PAL.deep);
          rect(g, px + 1, 341, 7, 7, k < s.score ? seatCol(s.p) : PAL.stoneHi);
        }
      });
      drawTimeHud(g, 'Merge Conflict', flow);
      drawCountdown(g, flow);
      drawFinish(g, flow, players);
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

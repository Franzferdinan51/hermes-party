// pair-programming (2v2): both teams get the same 4-key sequence. Teammates must alternate:
// the first member types key 1, the second key 2, and so on. A wrong key (or typing out of
// turn) resets the sequence. Most completed sequences in 30 s wins.
import {
  PAL, rng as mkRng, makeSfx, readHuman, splitPairs, makeFlow, text, rect, panel,
  drawChar, shadow, headTag, drawTimer, drawFlowOverlay, drawBackdrop, drawFloor, drawColumn,
  names,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const DIRS = ['up', 'right', 'down', 'left'];
const SEQ_LEN = 4;
const LOCK = 0.5;     // lockout after a wrong key
const DONE_FLASH = 0.3;

function drawArrow(g, cx, cy, dir, color) {
  // 5-row pixel arrow pointing up, rotated by dir
  const px = 3;
  const rows = [[0, 0], [-1, 1], [-2, 2], [-3, 3], [-1, 1], [-1, 1], [-1, 1]];
  g.fillStyle = color;
  rows.forEach(([a, b], r) => {
    for (let c = a; c <= b; c++) {
      let x = c, y = r - 3;
      if (dir === 'down') y = -y;
      else if (dir === 'left') { const t = x; x = y; y = t; }
      else if (dir === 'right') { const t = x; x = -y; y = t; }
      g.fillRect(Math.round(cx + x * px - px / 2), Math.round(cy + y * px - px / 2), px, px);
    }
  });
}

export default {
  id: 'pair-programming',
  title: 'Pair Programming',
  kind: '2v2',
  rules: 'Type the 4-key sequence as a pair: teammates alternate keys, first member first. A wrong key resets it. Most sequences in 30 s wins.',
  controls: 'Arrows/directions: type the key when your turn arrow is lit.',
  durationSec: 35, // true max: 3 s countdown + 30 s play + 1.3 s FINISH hold = 34.3 s (D5)
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const R = mkRng(ctx);
    const sfx = makeSfx(ctx);
    const flow = makeFlow(ctx, PLAY);
    const sides = splitPairs(ctx.players);
    // Sequences are generated only from update() (create, a completed sequence), never from draw(),
    // so rendering never consumes ctx.rng (D6).
    const seqs = [];
    const seqAt = (n) => { while (seqs.length <= n) { const s = []; for (let i = 0; i < SEQ_LEN; i++) s.push(R.pick(DIRS)); seqs.push(s); } return seqs[n]; };
    let result = null;

    const teams = sides.map((members, ti) => ({
      ti, label: (members[0] && members[0].team) || (ti ? 'B' : 'A'),
      members: members.slice().sort((a, b) => a.index - b.index).map((p) => ({
        p, t: 0, hop: 0, correct: 0, wrong: 0,
        ai: { skill: R.range(0.86, 0.95), wait: -1 },
      })),
      score: 0, n: 0, prog: 0, lock: 0, flash: 0, shake: 0, mistakes: 0,
    }));
    seqAt(0);

    const whoseTurn = (tm) => tm.members[tm.prog % tm.members.length];

    function press(tm, m, key) {
      if (tm.lock > 0 || tm.flash > 0) return;
      const seq = seqAt(tm.n);
      if (m === whoseTurn(tm) && key === seq[tm.prog]) {
        m.correct++; m.hop = 0.18; tm.prog++; sfx('step');
        if (tm.prog >= SEQ_LEN) { tm.score++; tm.n++; tm.prog = 0; tm.flash = DONE_FLASH; seqAt(tm.n); sfx('coin_gain'); }
      } else {
        m.wrong++; tm.mistakes++; tm.prog = 0; tm.lock = LOCK; tm.shake = 0.3; sfx('coin_lose');
      }
    }

    function cpuStep(tm, m, dt) {
      const ai = m.ai;
      if (m !== whoseTurn(tm) || tm.lock > 0 || tm.flash > 0) { ai.wait = -1; return; }
      if (ai.wait < 0) ai.wait = R.react();
      ai.wait -= dt;
      if (ai.wait <= 0) {
        ai.wait = -1;
        const want = seqAt(tm.n)[tm.prog];
        const key = R.chance(ai.skill) ? want : R.pick(DIRS.filter((d) => d !== want));
        press(tm, m, key);
      }
    }

    function stepPlay(dt) {
      for (const tm of teams) {
        tm.lock = Math.max(0, tm.lock - dt);
        tm.flash = Math.max(0, tm.flash - dt);
        tm.shake = Math.max(0, tm.shake - dt);
        for (const m of tm.members) {
          if (m.p.cpu) cpuStep(tm, m, dt);
          else {
            const c = readHuman(ctx, m.p);
            const k = c.pUp ? 'up' : c.pRight ? 'right' : c.pDown ? 'down' : c.pLeft ? 'left' : null;
            if (k) press(tm, m, k);
          }
        }
      }
    }

    function decide() {
      const [A, B] = teams;
      let d = (A.score - B.score) || (A.prog - B.prog) || (B.mistakes - A.mistakes);
      if (d === 0) d = R.chance(0.5) ? 1 : -1; // seeded coin flip on a dead tie
      const win = d > 0 ? A : B, lose = d > 0 ? B : A;
      const order = (tm) => tm.members.slice().sort((x, y) => (y.correct - x.correct) || (x.wrong - y.wrong) || (x.p.index - y.p.index)).map((m) => m.p.id);
      result = { ranking: [...order(win), ...order(lose)], winners: win.members.map((m) => m.p.id) };
      flow.finish('TEAM ' + win.label + ' (' + names(win.members.map((m) => m.p)) + ') ships ' + win.score + '!');
    }

    function drawTeam(g, tm, x0, w) {
      const cx = x0 + w / 2;
      const edge = tm.flash > 0 ? PAL.green : tm.lock > 0 ? PAL.red : PAL.peri;
      const sx = tm.shake > 0 ? Math.round(Math.sin(tm.shake * 60) * 3) : 0;
      // terminal window
      panel(g, x0 + sx, 40, w, 150, PAL.deep, edge);
      rect(g, x0 + 2 + sx, 42, w - 4, 14, PAL.navy);
      text(g, 'TEAM ' + tm.label, x0 + 10 + sx, 49, { size: 9, align: 'left', color: PAL.white, shadow: false });
      text(g, 'pair.sh', x0 + w - 10 + sx, 49, { size: 9, align: 'right', color: PAL.peri, shadow: false, mono: true });
      // score
      text(g, String(tm.score), cx + sx, 84, { size: 26, mono: true, color: PAL.white, shadowColor: PAL.blue });
      text(g, 'SEQUENCES', cx + sx, 104, { size: 8, color: PAL.peri });
      // key caps
      const seq = seqs[tm.n]; // read-only: never generate (and so never draw rng) while rendering
      const capW = 40, gap = 14, tot = SEQ_LEN * capW + (SEQ_LEN - 1) * gap;
      for (let i = 0; i < SEQ_LEN; i++) {
        const kx = cx - tot / 2 + i * (capW + gap) + sx, ky = 118;
        const owner = tm.members[i % tm.members.length];
        const done = i < tm.prog || tm.flash > 0;
        const cur = i === tm.prog && tm.flash <= 0 && tm.lock <= 0;
        rect(g, kx, ky + 4, capW, capW, PAL.navy);
        rect(g, kx, ky + (done ? 3 : 0), capW, capW - 2, done ? PAL.green : cur ? PAL.white : PAL.marble);
        rect(g, kx + 3, ky + 3 + (done ? 3 : 0), capW - 6, capW - 10, done ? '#3FC07E' : cur ? '#E8E8FF' : PAL.marbleD);
        drawArrow(g, kx + capW / 2, ky + capW / 2 - 2 + (done ? 3 : 0), seq[i], done ? PAL.deep : PAL.navy);
        // whose key
        rect(g, kx + capW / 2 - 9, ky + capW + 7, 18, 9, seatCol(owner.p));
        text(g, 'P' + (seatOf(owner.p) + 1), kx + capW / 2, ky + capW + 12, { size: 7, color: PAL.deep, shadow: false });
      }
      if (tm.lock > 0) text(g, 'SYNTAX ERROR', cx + sx, 104, { size: 10, color: PAL.red });
      // coders
      const n = tm.members.length;
      tm.members.forEach((m, i) => {
        const px = cx + (i - (n - 1) / 2) * 90, py = 330;
        const turn = m === whoseTurn(tm) && tm.flash <= 0;
        shadow(g, px, py);
        drawChar(g, m.p, px, py - (m.hop > 0 ? 8 : 0), { air: m.hop > 0, t: m.t, flip: i > 0 && n > 1 });
        headTag(g, m.p, px, py - 52);
        if (turn) {
          const bob = Math.floor(m.t * 4) % 2 ? 2 : 0;
          drawArrow(g, px, py - 76 + bob, 'down', tm.lock > 0 ? PAL.red : PAL.white);
        }
        text(g, m.correct + ' ok', px, py + 14, { size: 8, color: PAL.text, bold: false });
      });
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        const play = flow.step(dt);
        for (const tm of teams) for (const m of tm.members) { m.t += dt; m.hop = Math.max(0, m.hop - dt); }
        if (play > 0) {
          stepPlay(play);
          if (flow.timeUp()) decide();
        }
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBackdrop(g, W, H);
        drawFloor(g, 0, 262, W, H - 262, 32);
        drawColumn(g, W / 2, 196, 140);
        const w = 296;
        if (teams[0]) drawTeam(g, teams[0], 16, w);
        if (teams[1]) drawTeam(g, teams[1], W - 16 - w, w);
        drawTimer(g, W, flow);
        drawFlowOverlay(g, W, H, flow, 'PAIR PROGRAMMING', 'Alternate keys with your teammate. Wrong key resets!');
      },
      dispose() { seqs.length = 0; },
    };
  },
};

// pair-programming (2v2): both teams get the same key sequence. Teammates alternate keys (first member first), then
// the pair presses A together (SYNC). Each shipped sequence moves the pair one floor up their server rack; the first
// pair on floor 8 wins at once, otherwise the higher pair at 30 s.
// Round 3 retune (qa/fun/plan.md section 5): 1) visible race: a server rack per pair between the terminals, the pair's
// sprites climb one floor per sequence, first to 8 floors wins early, 2) softer failure: a wrong key costs only that
// key (0.5 s lockout + the 3 px terminal shake), and a CPU partner shows its next key in a speech bubble 0.3 s ahead,
// 3) growing difficulty: sequences grow 4 -> 5 -> 6 keys at 10 s and 20 s, and each ends with a SYNC step where both
// press A within 0.20 s (a miss redoes the step). Juice kit: pops, particles, hit-stop, stun reaction, LAST 5 tempo
// (CPU typing x1.25), slow-mo, finish card.
import {
  PAL, rng as mkRng, splitPairs, text, rect, panel, shadow, headTag, drawBackdrop, drawFloor, drawColumn,
  names, makeJuice, makeJuiceFlow, drawJuiceFlow, drawBg, hasBg, veil, drawActor, JUICE,
} from './lib-b/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 29.8;            // 3 s count + 29.8 s play + 0.6 s slow-mo + 1.3 s card = 34.7 s <= durationSec (D5)
const DIRS = ['up', 'right', 'down', 'left'];
const FLOORS = 8;
const LOCK = 0.5;             // lockout after a wrong key (only that key is lost)
const SYNC_WIN = 0.20, SYNC_MISS_LOCK = 0.3;
const DONE_FLASH = 0.3;
const CPU_KEY = [0.32, 0.6];  // CPU seconds per key
const seqLen = (t) => (t < 10 ? 4 : t < 20 ? 5 : 6);
// layout
const PANEL = { y: 36, w: 224, h: 150 };
const RACK = { w: 74, top: 112, ground: 346 }; // room for both climbers, tags and key prompt below the clock
const FLOOR_H = (RACK.ground - RACK.top) / FLOORS;
const SPR = 34;

function drawArrow(g, cx, cy, dir, color, px = 3) {
  // 7-row pixel arrow pointing up, rotated by dir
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
  rules: 'Type the key sequence as a pair: teammates alternate keys, first member first, then both press A together (SYNC). Each sequence climbs one floor; first pair on floor 8 wins. A wrong key only costs that key.',
  controls: 'Arrows: type the key when your turn arrow is lit. A: SYNC with your partner.',
  durationSec: 35,
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const R = mkRng(ctx);
    const flow = makeJuiceFlow(ctx, fx, PLAY);
    const sides = splitPairs(ctx.players);
    // Sequences are generated only from update() (create, a completed sequence), never from draw() (D6).
    const seqs = [];
    const seqAt = (n) => {
      while (seqs.length <= n) { const s = []; const L = seqLen(Math.max(0, flow.sinceGo)); for (let i = 0; i < L; i++) s.push(R.pick(DIRS)); seqs.push(s); }
      return seqs[n];
    };
    let result = null, tempo = 1, anim = 0, clock = 0;

    const teams = sides.map((members, ti) => ({
      ti, label: (members[0] && members[0].team) || (ti ? 'B' : 'A'),
      members: members.slice().sort((a, b) => a.index - b.index).map((p) => ({
        p, hop: 0, correct: 0, wrong: 0, syncAt: -1,
        ai: { skill: R.range(0.86, 0.95), wait: -1, key: null, syncPlan: -1 },
      })),
      score: 0, n: 0, prog: 0, lock: 0, flash: 0, shake: 0, mistakes: 0, shown: 0, syncFirst: -1, err: '',
    }));
    seqAt(0);
    const panelX = (tm) => (tm.ti === 0 ? 12 : W - 12 - PANEL.w);
    const rackX = (tm) => (tm.ti === 0 ? W / 2 - 4 - RACK.w : W / 2 + 4);
    const floorY = (k) => RACK.ground - k * FLOOR_H;

    const whoseTurn = (tm) => tm.members[tm.prog % tm.members.length];
    const inSync = (tm) => tm.prog >= seqAt(tm.n).length;

    function ship(tm) {
      tm.score++; tm.n++; tm.prog = 0; tm.flash = DONE_FLASH; tm.syncFirst = -1;
      for (const m of tm.members) { m.syncAt = -1; m.ai.syncPlan = -1; m.hop = 0.25; fx.squash(m.p.id, 'jump'); }
      seqAt(tm.n);
      const x = rackX(tm) + RACK.w / 2;
      fx.pop(tm.members[0].p.id, 'FLOOR ' + tm.score + '!', panelX(tm) + PANEL.w / 2, PANEL.y + PANEL.h + 42, PAL.green, tm.score >= FLOORS - 1 ? 18 : 14);
      fx.burst(x, floorY(tm.score) - 4, PAL.green, 10);
      fx.sfx('coin_one', 'team' + tm.ti); fx.shake(JUICE.SHAKE.big);
    }

    function wrong(tm, m, why) {
      m.wrong++; tm.mistakes++; tm.lock = LOCK; tm.shake = 0.3; tm.err = why;
      fx.hitStop(JUICE.HITSTOP_MS.wrong); fx.reaction(m.p.id, 'stun'); fx.sfx('wrong', m.p.id);
    }

    function press(tm, m, key) {
      if (tm.lock > 0 || tm.flash > 0) return;
      if (inSync(tm)) return;            // arrows do nothing during SYNC
      const seq = seqAt(tm.n);
      if (m === whoseTurn(tm) && key === seq[tm.prog]) {
        m.correct++; m.hop = 0.18; tm.prog++; fx.sfx('jump', m.p.id);
        if (inSync(tm)) for (const o of tm.members) o.syncAt = -1;
      } else wrong(tm, m, m === whoseTurn(tm) ? 'SYNTAX ERROR' : 'NOT YOUR TURN');
    }

    function pressA(tm, m) {
      if (tm.lock > 0 || tm.flash > 0 || !inSync(tm) || m.syncAt >= 0) return;
      m.syncAt = clock;
      if (tm.syncFirst < 0) tm.syncFirst = clock;
      fx.sfx('tick', m.p.id); m.hop = 0.12;
      if (tm.members.every((o) => o.syncAt >= 0)) ship(tm);
    }

    function syncStep(tm) {
      if (!inSync(tm) || tm.syncFirst < 0 || tm.flash > 0) return;
      if (clock - tm.syncFirst > SYNC_WIN + 1e-9) {
        tm.syncFirst = -1; tm.lock = SYNC_MISS_LOCK; tm.err = 'OUT OF SYNC'; tm.mistakes++;
        for (const o of tm.members) { o.syncAt = -1; o.ai.syncPlan = -1; }
        fx.sfx('wrong', 'team' + tm.ti);
      }
    }

    function cpuStep(tm, m, dt) {
      const ai = m.ai;
      if (tm.lock > 0 || tm.flash > 0) { ai.wait = -1; ai.key = null; ai.syncPlan = -1; return; }
      if (inSync(tm)) {
        if (m.syncAt >= 0) return;
        if (ai.syncPlan < 0) ai.syncPlan = clock + (R.range(0.12, 0.3) + (R.chance(0.15) ? 0.25 : 0)) / tempo;
        // follow a partner who already pressed
        if (tm.syncFirst >= 0 && ai.syncPlan > tm.syncFirst + 0.16) ai.syncPlan = clock + R.range(0.04, 0.16);
        if (clock >= ai.syncPlan) pressA(tm, m);
        return;
      }
      if (m !== whoseTurn(tm)) { ai.wait = -1; ai.key = null; return; }
      if (ai.wait < 0) {
        ai.wait = R.range(CPU_KEY[0], CPU_KEY[1]) / tempo;
        const want = seqAt(tm.n)[tm.prog];
        ai.key = R.chance(ai.skill) ? want : R.pick(DIRS.filter((d) => d !== want));
      }
      ai.wait -= dt;
      if (ai.wait <= 0) { const k = ai.key; ai.wait = -1; ai.key = null; press(tm, m, k); }
    }

    function stepPlay(dt) {
      for (const tm of teams) {
        const wasLocked = tm.lock > 0;
        tm.lock = Math.max(0, tm.lock - dt);
        tm.flash = Math.max(0, tm.flash - dt);
        tm.shake = Math.max(0, tm.shake - dt);
        if (wasLocked && tm.lock <= 0) for (const m of tm.members) fx.reaction(m.p.id, null);
        for (const m of tm.members) {
          if (m.p.cpu) cpuStep(tm, m, dt);
          else {
            const c = flow.human(m.p);
            const k = c.pUp ? 'up' : c.pRight ? 'right' : c.pDown ? 'down' : c.pLeft ? 'left' : null;
            if (k) press(tm, m, k);
            if (c.pA) pressA(tm, m);
          }
        }
        syncStep(tm);
      }
    }

    function decide(early) {
      const [A, B] = teams;
      let d;
      if (!B) d = 1;
      else if (early) d = A.score >= FLOORS ? 1 : -1;
      else {
        d = (A.score - B.score) || (A.prog - B.prog) || (B.mistakes - A.mistakes);
        if (d === 0) d = R.chance(0.5) ? 1 : -1; // seeded coin flip on a dead tie
      }
      const win = d > 0 ? A : B, lose = d > 0 ? B : A;
      const order = (tm) => (tm ? tm.members.slice().sort((x, y) => (y.correct - x.correct) || (x.wrong - y.wrong) || (x.p.index - y.p.index)).map((m) => m.p.id) : []);
      result = { ranking: [...order(win), ...order(lose)], winners: win.members.map((m) => m.p.id) };
      flow.finish(result, 'TEAM ' + win.label + ' (' + names(win.members.map((m) => m.p)) + ') ' + (early ? 'ships floor 8!' : 'reaches floor ' + win.score + '!'));
    }

    // ---------- drawing (reads state only) ----------
    function drawRack(g, tm) {
      const x0 = rackX(tm), w = RACK.w;
      // frame: dark 2 px outline, translucent shelves (C2)
      veil(g, x0, RACK.top - 14, w, RACK.ground - RACK.top + 14, PAL.deep, hasBg(ctx) ? 0.45 : 0.7);
      for (let k = 1; k <= FLOORS; k++) {
        const y = floorY(k);
        rect(g, x0, y, w, 3, k <= tm.score ? PAL.green : PAL.marbleD);
        for (let j = 0; j < 4; j++) rect(g, x0 + 6 + j * 6, y + 8, 3, 2, k <= tm.score ? PAL.green : '#3A3A6E');
        text(g, String(k), x0 + w - 8, y + 10, { size: 8, color: k <= tm.score ? PAL.green : PAL.peri, shadow: false });
      }
      rect(g, x0, RACK.ground, w, 3, PAL.peri);
      // The climbers occupy the flag's space on the final two floors.
      if (tm.shown > FLOORS - 2.5) return;
      const fy = floorY(FLOORS);
      rect(g, x0 + w / 2 - 1, fy - 14, 2, 14, PAL.white);
      rect(g, x0 + w / 2 + 1, fy - 14, 14, 8, tm.ti ? '#F26D6D' : '#8585F9');
      text(g, 'SHIP', x0 + 18, fy - 8, { size: 8, color: PAL.white });
    }

    function drawClimbers(g, tm) {
      const n = tm.members.length;
      const cx = rackX(tm) + RACK.w / 2;
      const feet = RACK.ground - tm.shown * FLOOR_H;
      tm.members.forEach((m, i) => {
        const px = cx + (i - (n - 1) / 2) * 34;
        const py = feet - (m.hop > 0 ? 6 : 0);
        shadow(g, px, feet, 20);
        drawActor(g, fx, m.p, px, py, { air: m.hop > 0, t: anim, flip: i > 0 && n > 1, h: SPR });
        headTag(g, m.p, px, py - SPR - 3);
        const turn = !inSync(tm) && m === whoseTurn(tm) && tm.flash <= 0;
        const needA = inSync(tm) && m.syncAt < 0 && tm.flash <= 0;
        if (turn) drawArrow(g, px, py - SPR - 24 + (Math.floor(anim * 4) % 2 ? 2 : 0), 'down', tm.lock > 0 ? PAL.red : PAL.white, 2);
        if (needA) text(g, 'A!', px, py - SPR - 24, { size: 11, color: PAL.white });
        // CPU partner's next key in a speech bubble, 0.3 s before it types
        if (m.p.cpu && turn && m.ai.key && m.ai.wait <= 0.3) {
          const bx = px + (tm.ti ? 22 : -22), by = py - SPR - 26;
          rect(g, bx - 11, by - 10, 22, 20, PAL.deep); rect(g, bx - 10, by - 9, 20, 18, PAL.white);
          rect(g, bx + (tm.ti ? -12 : 10), by + 4, 3, 3, PAL.white);
          drawArrow(g, bx, by, m.ai.key, PAL.navy, 2);
        }
      });
    }

    function drawPanel(g, tm) {
      const x0 = panelX(tm), w = PANEL.w, cx = x0 + w / 2;
      const edge = tm.flash > 0 ? PAL.green : tm.lock > 0 ? PAL.red : PAL.peri;
      const sx = tm.shake > 0 ? Math.round(Math.sin(tm.shake * 60) * 3) : 0;
      const X = x0 + sx;
      panel(g, X, PANEL.y, w, PANEL.h, PAL.deep, edge);
      rect(g, X + 2, PANEL.y + 2, w - 4, 14, PAL.navy);
      text(g, 'TEAM ' + tm.label, X + 10, PANEL.y + 9, { size: 9, align: 'left', color: PAL.white, shadow: false });
      text(g, 'pair.sh', X + w - 10, PANEL.y + 9, { size: 9, align: 'right', color: PAL.peri, shadow: false, mono: true });
      text(g, 'FLOOR ' + tm.score + ' / ' + FLOORS, cx + sx, PANEL.y + 36, { size: 20, mono: true, color: PAL.white, shadowColor: PAL.blue });
      // key caps + SYNC cap
      const seq = seqs[tm.n] || []; // read-only: never generate (and so never draw rng) while rendering
      const L = seq.length, capW = 24, gap = 5, syncW = 34;
      const tot = L * capW + L * gap + syncW;
      const ky = PANEL.y + 62;
      for (let i = 0; i < L; i++) {
        const kx = X + w / 2 - tot / 2 + i * (capW + gap);
        const owner = tm.members[i % tm.members.length];
        const done = i < tm.prog || tm.flash > 0;
        const cur = i === tm.prog && tm.flash <= 0 && tm.lock <= 0;
        rect(g, kx, ky + 3, capW, capW, PAL.navy);
        rect(g, kx, ky + (done ? 2 : 0), capW, capW - 2, done ? PAL.green : cur ? PAL.white : PAL.marble);
        rect(g, kx + 2, ky + 2 + (done ? 2 : 0), capW - 4, capW - 7, done ? '#3FC07E' : cur ? '#E8E8FF' : PAL.marbleD);
        drawArrow(g, kx + capW / 2, ky + capW / 2 - 1 + (done ? 2 : 0), seq[i], done ? PAL.deep : PAL.navy, 2);
        rect(g, kx + capW / 2 - 9, ky + capW + 5, 18, 9, seatCol(owner.p));
        text(g, 'P' + (seatOf(owner.p) + 1), kx + capW / 2, ky + capW + 10, { size: 7, color: PAL.deep, shadow: false });
      }
      // SYNC cap: both press A within 0.20 s
      const sxp = X + w / 2 - tot / 2 + L * (capW + gap);
      const syncOn = inSync(tm) && tm.flash <= 0;
      rect(g, sxp, ky + 3, syncW, capW, PAL.navy);
      rect(g, sxp, ky, syncW, capW - 2, tm.flash > 0 ? PAL.green : syncOn ? PAL.white : PAL.marble);
      text(g, 'A+A', sxp + syncW / 2, ky + 10, { size: 10, color: PAL.navy, shadow: false });
      text(g, 'SYNC', sxp + syncW / 2, ky + capW + 10, { size: 7, color: PAL.peri, shadow: false });
      let msg = '', col = PAL.text;
      if (tm.lock > 0) { msg = tm.err; col = PAL.red; }
      else if (tm.flash > 0) { msg = 'SHIPPED!'; col = PAL.green; }
      else if (syncOn) { msg = 'SYNC! press A together'; col = PAL.white; }
      else msg = 'alternate keys, then A together';
      text(g, msg, cx + sx, PANEL.y + PANEL.h - 14, { size: syncOn || tm.lock > 0 ? 12 : 9, color: col });
    }

    function drawStage(g) {
      if (hasBg(ctx)) return;
      drawFloor(g, 0, 262, W, H - 262, 32);
      drawColumn(g, W / 2, 196, 140);
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        // sim in fixed STEP ticks on the sim clock (frozen by hit-stop, paid back after); time limit on the raw clock
        anim += flow.update(dt, (h) => {
          if (result) return;
          tempo = flow.tempo;                 // a rule: CPUs type x1.25 faster in the last 5 s
          clock += h;
          stepPlay(h);
          if (teams.some((tm) => tm.score >= FLOORS)) decide(true);
          else if (flow.timeUp()) decide(false);
        });
        for (const tm of teams) {
          for (const m of tm.members) m.hop = Math.max(0, m.hop - dt);
          tm.shown = Math.min(tm.score, tm.shown + dt * 4);   // climb animation (cosmetic)
        }
        return flow.done ? result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        drawBg(g, ctx, W, H, () => drawBackdrop(g, W, H));
        if (flow.carding) { drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'PAIR PROGRAMMING'); return; }
        fx.beginWorld(g);
        drawStage(g);
        for (const tm of teams) drawRack(g, tm);
        for (const tm of teams) drawClimbers(g, tm);
        fx.endWorld(g);
        for (const tm of teams) drawPanel(g, tm);
        if (flow.phase !== 'slow') fx.drawTimer(g, W / 2, 15, flow.clockLeft);
        fx.drawOverlay(g);
        drawJuiceFlow(g, W, H, flow, fx, ctx.players, 'PAIR PROGRAMMING', 'Alternate keys with your partner, then A together. First to floor 8!', [
          { s: 'Alternate the arrows with your partner (lit cap = your key)', color: PAL.white },
          { s: 'Then SYNC: both press A together. First pair to floor 8 wins', color: PAL.green },
        ], { titleW: 150, titleSize: 15, titleY: 67, y: 207 });
      },
      dispose() { seqs.length = 0; },
    };
  },
};

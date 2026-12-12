// Grounding Check (4way, qa/fun/plan.md N1). A 4x3 grid of retrieval wells shared by everyone.
// Wells rumble (0.25 s telegraph), then an orb pops up for 0.9 s: blue FACT +1 to the first stamp, red glitch
// HALLUCINATION halves your score, gold CITATION +3 in the last 5 s. Hop between wells, A = stamp. Most points wins.
// Rules run on the raw sub-step (seeded, juice-independent); the juice kit only changes what is drawn.
import {
  PAL, JUICE, seatColor, makeJuice, createFlow, rankBy, text, rect, panel, tag, shortName,
  drawBackdrop, drawBg, drawTopBar, drawCountdown, shadow,
} from './lib-new-a/common.mjs';

const PLAY = 25;
const COLS = 4, ROWS = 3;
const WX = [125, 255, 385, 515], WY = [154, 232, 310];
const SIDE = -30;                 // player stands left of its well (orb stays visible)
const HOP = 0.14, HOP_ARC = 10, REPEAT = 0.2;
const RUMBLE = 0.25, UP = 0.9;
const STAMP_ANIM = 0.18, MISS_LOCK = 0.3, STUN = 0.6;
const RED_P = 0.25, GOLD_P = 0.40;  // gold share only in the last 5 s
const CPU_FOOL = 0.12, CPU_REACT = [0.30, 0.50];
const SPAWN0 = 0.62, SPAWN1 = 0.46; // spawn interval at 0 s / 25 s, divided by the last-5 tempo (x1.25)
const VAL = { fact: 1, gold: 3 };
const ORB = { fact: '#5FA8FF', factDark: '#2E5FB8', red: '#F23D5C', redDark: '#7A1030', goldDark: '#8A6A14' };
const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

const wellXY = (w) => [WX[w % COLS], WY[Math.floor(w / COLS)]];

export default {
  id: 'grounding-check',
  title: 'Grounding Check',
  kind: '4way',
  rules: 'Hop between wells and stamp blue FACT orbs first (+1). Red hallucinations halve your score. Last 5 s: gold citations +3.',
  controls: 'Move: arrows/D-pad between wells. A: stamp',
  durationSec: 29, // true max: 1.8 s countdown + 25 s play + 0.6 s slow-mo + 1.3 s finish card = 28.7 s (D5)
  create(ctx) {
    const fx = makeJuice(ctx);          // first: the kit's one ctx.rng() call
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    let viewT = 0, spawnAcc = SPAWN0 - 0.35, orbSeq = 0, goldHintT = -1;
    const wellPops = new Map(); // well -> {t0}: one STOLEN! label per well; a newer one replaces the old (never stacked)
    const orbs = []; // {id, w, kind:'fact'|'red'|'gold', state:'rumble'|'up', age, fooled:[bool]}
    const S = players.map((p, i) => ({
      p, i, w: [5, 6, 1, 2][i] ?? i, hop: null, buf: null, bufT: 0, holdT: 0, stampBuf: 0, stampAt: 0,
      stampT: 0, lock: 0, stun: 0, score: 0, face: false,
      vx: 0, vy: 0, vlift: 0,
      cpu: { next: 0.25 + 0.1 * i, target: -1 },
    }));
    for (const s of S) placeView(s);

    function placeView(s) {
      let x, y, lift = 0;
      if (s.hop) {
        const u = Math.min(1, s.hop.t / HOP);
        const [ax, ay] = wellXY(s.hop.from), [bx, by] = wellXY(s.hop.to);
        x = ax + (bx - ax) * u + SIDE; y = ay + (by - ay) * u; lift = Math.round(HOP_ARC * Math.sin(Math.PI * u));
      } else {
        const [wx, wy] = wellXY(s.w);
        const mates = S.filter((o) => !o.hop && o.w === s.w);
        const k = mates.indexOf(s);
        x = wx + [SIDE, -SIDE, SIDE - 26, -SIDE + 26][k % 4]; y = wy + (k >= 2 ? 6 : 0);
      }
      s.vx = Math.round(x); s.vy = Math.round(y); s.vlift = lift;
    }

    const orbAt = (w) => orbs.find((o) => o.w === w);

    function spawn(flow) {
      const free = [];
      for (let w = 0; w < COLS * ROWS; w++) if (!orbAt(w)) free.push(w);
      if (!free.length) return;
      const w = free[Math.floor(rng() * free.length)];
      const r = rng();
      const late = flow.timeLeft <= JUICE.LAST5.at;
      const kind = r < RED_P ? 'red' : late && r < RED_P + GOLD_P ? 'gold' : 'fact';
      const fooled = players.map(() => rng() < CPU_FOOL);
      orbs.push({ id: ++orbSeq, w, kind, state: 'rumble', age: 0, fooled });
    }

    function tryHop(s, dir) {
      const d = DIRS[dir];
      const c = (s.w % COLS) + d[0], r = Math.floor(s.w / COLS) + d[1];
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
      s.hop = { from: s.w, to: r * COLS + c, t: 0 };
      if (d[0]) s.face = d[0] < 0;
      fx.squash(s.p.id, 'jump');
      fx.sfx('jump', s.p.id);
      return true;
    }

    const canAct = (s) => !s.hop && s.stun <= 0 && s.lock <= 0 && s.stampT <= 0;

    function human(s, hm, h, time) {
      for (const d of Object.keys(DIRS)) if (hm.pressed[d]) { s.buf = d; s.bufT = 0.2; }
      if (hm.pressed.a) { if (s.stampBuf <= 0) s.stampAt = time; s.stampBuf = 0.15; } // a buffered stamp keeps its start time
      const held = Object.keys(DIRS).find((d) => hm.down[d]);
      s.holdT = held ? s.holdT + h : 0;
      const stamps = [];
      if (canAct(s)) {
        if (s.stampBuf > 0) { s.stampBuf = 0; stamps.push(s); }
        else if (s.buf) { tryHop(s, s.buf); s.buf = null; }
        else if (held && s.holdT >= REPEAT) { tryHop(s, held); s.holdT = REPEAT - 0.12; }
      }
      s.bufT -= h; if (s.bufT <= 0) s.buf = null;
      s.stampBuf = Math.max(0, s.stampBuf - h);
      return stamps.length > 0;
    }

    // CPU: perceives only every 0.30-0.50 s (reaction), sees rumbling wells, 12% chance per orb to be fooled by red.
    function cpu(s, time) {
      const c = s.cpu;
      let stamp = false;
      if (time >= c.next && s.stun <= 0) {
        c.next = time + CPU_REACT[0] + rng() * (CPU_REACT[1] - CPU_REACT[0]);
        const here = orbAt(s.w);
        const wants = (o) => o.kind !== 'red' || o.fooled[s.i];
        if (!s.hop && here && here.state === 'up' && wants(here)) { stamp = true; s.stampAt = time; }
        else {
          let best = -1, bestV = 0;
          for (const o of orbs) {
            if (!wants(o)) continue;
            const dist = Math.abs((o.w % COLS) - (s.w % COLS)) + Math.abs(Math.floor(o.w / COLS) - Math.floor(s.w / COLS));
            const left = (o.state === 'rumble' ? RUMBLE - o.age + UP : UP - o.age);
            if (dist * (HOP + 0.04) + 0.15 > left) continue;
            const v = (VAL[o.kind] || 1) / (1 + dist);
            if (v > bestV || (v === bestV && o.w < best)) { bestV = v; best = o.w; }
          }
          c.target = best;
        }
      }
      if (canAct(s) && !stamp && c.target >= 0 && c.target !== s.w) {
        const dc = (c.target % COLS) - (s.w % COLS), dr = Math.floor(c.target / COLS) - Math.floor(s.w / COLS);
        tryHop(s, dc ? (dc < 0 ? 'left' : 'right') : dr < 0 ? 'up' : 'down');
      }
      return stamp && canAct(s);
    }

    function resolve(stampers) {
      const claims = new Map();
      for (const s of stampers) {
        s.stampT = STAMP_ANIM;
        fx.squash(s.p.id, 'land');
        const o = orbAt(s.w);
        if (o && o.state === 'up') { if (!claims.has(o)) claims.set(o, []); claims.get(o).push(s); }
        else { s.lock = MISS_LOCK; fx.sfx('wrong', s.p.id); fx.hitStop(JUICE.HITSTOP_MS.wrong); fx.pop(s.p.id, 'MISS', s.vx, s.vy - 58, PAL.marble, 12); }
      }
      for (const [o, who] of claims) {
        orbs.splice(orbs.indexOf(o), 1);
        const [wx, wy] = wellXY(o.w);
        // one orb resolves for exactly one player: earliest stamp start wins; an exact tie is a seeded coin flip
        const first = Math.min(...who.map((q) => q.stampAt));
        const tied = who.filter((q) => q.stampAt <= first + 1e-9);
        const s = tied.length > 1 ? tied[Math.floor(rng() * tied.length)] : tied[0];
        {
          const id = s.p.id;
          if (o.kind === 'red') {
            const lost = s.score - Math.floor(s.score / 2);
            s.score -= lost; s.stun = STUN;
            fx.reaction(id, 'stun'); fx.flash(id); fx.shake(JUICE.SHAKE.hit); fx.hitStop(JUICE.HITSTOP_MS.hit);
            fx.burst(wx, wy - 16, ORB.red, JUICE.PART.ko);
            fx.pop(id, `-${lost}`, s.vx, s.vy - 58, PAL.red);
            fx.pop(id, 'HALVED!', wx, wy - 34, PAL.red, 14);
            fx.sfx(lost ? 'coin_lose' : 'wrong', id);
          } else {
            const v = VAL[o.kind];
            s.score += v;
            fx.burst(wx, wy - 16, o.kind === 'gold' ? PAL.gold : seatColor(s.p));
            fx.pop(id, `+${v}`, s.vx, s.vy - 58, o.kind === 'gold' ? PAL.gold : undefined);
            if (o.kind === 'gold') { fx.shake(JUICE.SHAKE.big); fx.sfx('bonus', id); }
            else fx.sfx('coin_one', id);
          }
        }
        if (S.some((q) => q !== s && (who.includes(q) || (!q.hop && q.w === o.w)))) {
          // one label over the well for whoever lost the race (replaces any older one): a FACT/CITE was STOLEN,
          // a red orb was DODGED (the other player took the halving)
          wellPops.set(o.w, { t0: viewT, label: o.kind === 'red' ? 'DODGED!' : 'STOLEN!' });
        }
      }
    }

    function leader() {
      let best = -1, id = null;
      for (const s of S) { if (s.score > best) { best = s.score; id = s.p.id; } else if (s.score === best) id = null; }
      return best > 0 ? id : null;
    }

    function cosmetic(h, simDt) {
      viewT += simDt;
      if (!fx.hitStopActive) for (const s of S) placeView(s);
    }

    const flow = createFlow(ctx, fx, PLAY, {
      idle(h) { cosmetic(h, flow.simDt); },
      step(h, humans, fl) {
        const time = fl.time;
        // spawns: interval shrinks over the game; the last-5 tempo (x1.25) is a rule
        spawnAcc += h * fl.tempo;
        const every = SPAWN0 + (SPAWN1 - SPAWN0) * Math.min(1, time / PLAY);
        if (spawnAcc >= every) { spawnAcc -= every; spawn(fl); }
        if (fl.timeLeft <= JUICE.LAST5.at && goldHintT < 0) goldHintT = viewT;
        // orb life
        for (let k = orbs.length - 1; k >= 0; k--) {
          const o = orbs[k];
          o.age += h;
          if (o.state === 'rumble' && o.age >= RUMBLE) { o.state = 'up'; o.age -= RUMBLE; fx.sfx('tick', 'orb'); }
          else if (o.state === 'up' && o.age >= UP) {
            orbs.splice(k, 1);
            const [wx, wy] = wellXY(o.w);
            fx.burst(wx, wy - 6, PAL.marbleDark, 4);
          }
        }
        // players
        const stampers = [];
        for (const s of S) {
          if (s.hop) { s.hop.t += h; if (s.hop.t >= HOP) { s.w = s.hop.to; s.hop = null; fx.squash(s.p.id, 'land'); } }
          s.stampT = Math.max(0, s.stampT - h);
          s.lock = Math.max(0, s.lock - h);
          if (s.stun > 0) { s.stun -= h; if (s.stun <= 0) { s.stun = 0; fx.reaction(s.p.id, null); } }
          const hm = humans[s.i];
          const st = hm ? human(s, hm, h, time) : cpu(s, time);
          if (st) stampers.push(s);
        }
        if (stampers.length) resolve(stampers);
        fx.crown(leader());
        cosmetic(h, flow.simDt);
      },
      result() { return rankBy(players, (i) => S[i].score); },
    });

    function drawWell(g, w) {
      const [wx, wy] = wellXY(w);
      const o = orbAt(w);
      const rum = o && o.state === 'rumble';
      const jx = rum ? Math.round(Math.sin(viewT * 70 + w) * 1.5) : 0;
      if (ctx.bg && !rum) { // C2: on the HD-2D art the well is a translucent rim with a 2 px dark outline
        g.globalAlpha = 0.75; rect(g, wx - 26, wy - 10, 52, 20, PAL.deep);
        g.globalAlpha = 0.7; rect(g, wx - 24, wy - 8, 48, 16, PAL.marble);
        g.globalAlpha = 0.8; rect(g, wx - 19, wy - 5, 38, 9, PAL.deep); g.globalAlpha = 1;
      } else {
        rect(g, wx - 24 + jx, wy - 8, 48, 16, rum ? PAL.text : PAL.marbleDark);
        rect(g, wx - 22 + jx, wy - 6, 44, 12, rum ? '#B8B8E6' : PAL.marble);
        rect(g, wx - 17 + jx, wy - 4, 34, 7, PAL.deep);
      }
      if (rum) {
        const pr = Math.min(1, o.age / RUMBLE);
        g.globalAlpha = 0.25 + 0.35 * pr; rect(g, wx - 10, wy - 46, 20, 40, PAL.text); g.globalAlpha = 1;
        const k = Math.floor(viewT * 20) % 3;
        rect(g, wx - 20 + k * 3, wy - 12 - k, 2, 2, PAL.text);
        rect(g, wx + 16 - k * 3, wy - 13 + k, 2, 2, PAL.text);
        text(g, '!', wx, wy - 22, { size: 16, align: 'center', color: PAL.white });
      }
    }

    function drawOrb(g, o) {
      if (o.state !== 'up') return;
      const [wx, wy] = wellXY(o.w);
      const rise = Math.min(1, o.age / 0.08);
      const x = wx, y = Math.round(wy - 6 - 22 * rise + Math.sin(viewT * 8 + o.id) * 1.5);
      const left = 1 - o.age / UP;
      if (o.kind === 'red') {
        const sl = Math.floor(viewT * 20 + o.id) % 3 - 1;
        g.fillStyle = ORB.redDark;
        g.beginPath();
        for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + viewT * 3, r = k % 2 ? 10 : 17; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
        g.closePath(); g.fill();
        rect(g, x - 11 + sl * 2, y - 8, 22, 7, ORB.red);
        rect(g, x - 11 - sl * 2, y + 1, 22, 7, ORB.red);
        text(g, 'NOPE', x, y - 21, { size: 8, align: 'center', color: ORB.red, shadow: 1 });
        text(g, '?!', x, y + 5, { size: 13, align: 'center', color: PAL.white, shadow: 1 });
      } else {
        const gold = o.kind === 'gold';
        g.fillStyle = gold ? ORB.goldDark : ORB.factDark;
        g.beginPath(); g.arc(x, y, 14, 0, Math.PI * 2); g.fill();
        g.fillStyle = gold ? PAL.gold : ORB.fact;
        g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill();
        rect(g, x - 7, y - 8, 4, 4, PAL.white);
        if (gold) text(g, '+3', x, y + 4, { size: 10, align: 'center', color: PAL.deep, shadow: 0 });
        else { rect(g, x - 4, y, 2, 3, PAL.white); rect(g, x - 2, y + 2, 2, 2, PAL.white); rect(g, x, y - 2, 2, 4, PAL.white); rect(g, x + 2, y - 4, 2, 2, PAL.white); }
        text(g, gold ? 'CITE +3' : 'FACT', x, y - 19, { size: 8, align: 'center', color: gold ? PAL.gold : ORB.fact, shadow: 1 });
      }
      rect(g, x - 15, wy + 10, 30, 3, PAL.deep);
      rect(g, x - 15, wy + 10, Math.round(30 * left), 3, o.kind === 'red' ? ORB.red : o.kind === 'gold' ? PAL.gold : ORB.fact);
    }

    function drawStamp(g, s) {
      if (s.stampT <= 0 || s.hop) return;
      const [wx, wy] = wellXY(s.w);
      const k = 1 - s.stampT / STAMP_ANIM;
      const y = Math.round(wy - 40 + Math.min(1, k * 2) * 28);
      rect(g, wx - 9, y - 8, 18, 10, PAL.deep);
      rect(g, wx - 8, y - 7, 16, 8, seatColor(s.p));
      rect(g, wx - 2, y - 16, 4, 9, PAL.marbleDark);
      if (k > 0.5) { rect(g, wx - 16, wy - 2, 4, 2, PAL.white); rect(g, wx + 12, wy - 2, 4, 2, PAL.white); }
    }

    function drawWellPops(g) {
      if (!fx.enabled) return; // cosmetic only, like the kit's pops
      const P = JUICE.POP;
      for (const [w, wp] of wellPops) {
        const age = viewT - wp.t0;
        if (age < 0 || age >= P.life) continue;
        const [wx, wy] = wellXY(w);
        g.globalAlpha = age > P.life - P.fade ? Math.max(0, (P.life - age) / P.fade) : 1;
        // 22 px above the winner's +N pop (which rises from wy - 58) so the two never overlap
        text(g, wp.label || 'STOLEN!', wx, Math.round(wy - 80 - P.rise * (age / P.life)), { size: 12, align: 'center', color: PAL.text });
        g.globalAlpha = 1;
      }
    }

    function drawCards(g) {
      const cw = 150, x0 = Math.round(320 - (n * cw + (n - 1) * 6) / 2);
      S.forEach((s, k) => {
        const x = x0 + k * (cw + 6);
        panel(g, x, 32, cw, 22, PAL.deep, seatColor(s.p));
        text(g, `P${(s.p.seat ?? s.p.index) + 1} ${shortName(s.p, 10)}`, x + 6, 47, { size: 10, color: seatColor(s.p) });
        text(g, String(s.score), x + cw - 8, 49, { size: 15, mono: true, align: 'right' });
      });
    }

    return {
      update(dt) { return flow.update(dt); },
      draw(g) {
        g.imageSmoothingEnabled = false;
        fx.beginWorld(g);
        if (!drawBg(g, ctx.bg, 0.22)) drawBackdrop(g, viewT, 104);
        if (flow.st.phase === 'card' || flow.st.phase === 'done') {
          fx.endWorld(g);
          const scores = S.map(s => `P${(s.p.seat ?? s.p.index) + 1}: ${s.score}`).join('    ');
          fx.drawFinishCard(g, flow.st.result, players, scores);
          return;
        }
        for (let w = 0; w < COLS * ROWS; w++) drawWell(g, w);
        for (const o of orbs) drawOrb(g, o);
        const order = [...S].sort((a, b) => a.vy - b.vy || a.i - b.i);
        for (const s of order) {
          shadow(g, s.vx, s.vy + 6);
          fx.drawSprite(g, s.p, s.vx, s.vy - s.vlift + 6, { frame: s.hop ? 3 : 0, flip: s.face });
          drawStamp(g, s);
        }
        for (const s of order) {
          tag(g, s.p, s.vx, s.vy - s.vlift - 46);
          if (fx.leader === s.p.id) fx.drawCrown(g, s.vx, s.vy - s.vlift - 56);
        }
        drawWellPops(g);
        fx.endWorld(g);
        drawTopBar(g, 'Grounding Check', fx, flow);
        drawCards(g);
        if (goldHintT >= 0 && viewT - goldHintT < 2.2 && flow.playing) {
          text(g, 'GOLD CITATIONS = +3', 628, 18, { size: 12, align: 'right', color: PAL.gold });
        }
        fx.drawOverlay(g);
        drawCountdown(g, flow, 'Stamp BLUE facts first!  RED = score halved', 58, 282);
      },
      dispose() { orbs.length = 0; wellPops.clear(); },
    };
  },
};

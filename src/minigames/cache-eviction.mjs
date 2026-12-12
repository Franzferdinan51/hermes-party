// Cache Eviction (4way survival, qa/fun/plan.md N2). Everyone stands on one 8x5 floor of memory tiles.
// Waves of 3-6 tiles get evicted: they shake and glow red for 0.8 s, then drop (refilled 2.5 s later).
// Fall in = EVICTED (out). Outlast the timer (all survivors win) or be the last one standing.
// Move in 4 directions; A = shove dash (0.2 s, 1.2 s cooldown) to knock rivals onto red tiles or off the edge.
// Rules run on the raw sub-step (seeded, juice-independent); the juice kit only changes what is drawn.
import {
  PAL, JUICE, seatOf, seatColor, makeJuice, createFlow, text, rect, panel, tag, shortName,
  drawBackdrop, drawBg, drawTopBar, drawCountdown, shadow,
} from './lib-new-a/common.mjs';

const PLAY = 25;
const COLS = 8, ROWS = 5, TW = 60, TH = 46, FX0 = 80, FY0 = 92, DEPTH = 7;
const SPEED = 112;
const DASH_V = 300, DASH_SEC = 0.2, DASH_CD = 1.2;
const KNOCK_V = 320, KNOCK_SEC = 0.25, SHOVE_STUN = 0.4, SHOVE_CREDIT = 1.5;
const BODY = 20;                       // feet-to-feet distance below which players bump
const WARN = 0.8, REFILL = 2.5, MIN_SOLID = 8, TARGET_AFTER = 5;
const CPU_SEE = 0.3, CPU_THINK = [0.06, 0.12], CPU_SHOVE_P = 0.4, CPU_SHOVE_RANGE = 80, CPU_SHOVE_EVERY = 0.6;
const RED = { glow: '#F23D5C', dark: '#7A1030' };
const START = { 4: [[1, 1], [6, 1], [1, 3], [6, 3]], 3: [[1, 1], [6, 1], [3.5, 3]], 2: [[1, 2], [6, 2]] };
const DIR4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];

const waveEvery = (time) => (time < 15 ? 1.5 : time < PLAY - JUICE.LAST5.at ? 1.0 : 0.7);
const tileCenter = (c, r) => [FX0 + c * TW + TW / 2, FY0 + r * TH + TH / 2 + 4];

export default {
  id: 'cache-eviction',
  title: 'Cache Eviction',
  kind: '4way',
  rules: 'Red tiles are being evicted: step off before they drop! A = shove dash to push rivals in. Survive 25 s or be the last one standing.',
  controls: 'Move: 4 directions. A: shove dash',
  durationSec: 29, // true max: 1.8 s countdown + 25 s play + 0.6 s slow-mo + 1.3 s finish card = 28.7 s (D5)
  create(ctx) {
    const fx = makeJuice(ctx);          // first: the kit's one ctx.rng() call
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    let viewT = 0, waveAcc = 0.5, waves = 0, lastWaveT = -9;
    // tile: state 'solid'|'warn'|'gone', t = time entered that state (flow time)
    const tiles = Array.from({ length: COLS * ROWS }, (_, k) => ({ c: k % COLS, r: Math.floor(k / COLS), state: 'solid', t: -9, refillT: -9 }));
    const tileAt = (c, r) => (c < 0 || c >= COLS || r < 0 || r >= ROWS ? null : tiles[r * COLS + c]);
    const cellOf = (x, y) => [Math.floor((x - FX0) / TW), Math.floor((y - FY0) / TH)];
    const starts = START[n] || START[4];
    const S = players.map((p, i) => {
      const [c, r] = starts[i % starts.length];
      const [x, y] = [FX0 + c * TW + TW / 2, FY0 + r * TH + TH / 2 + 4];
      return {
        p, i, x, y, fdx: x < 320 ? 1 : -1, fdy: 0, moving: false,
        dashT: 0, dashCd: 0, ddx: 0, ddy: 0, kvx: 0, kvy: 0, knockT: 0, stun: 0,
        shover: null, shoveT: -9, alive: true, outT: -1, kos: 0,
        vx: Math.round(x), vy: Math.round(y), vmoving: false,
        cpu: { next: 0.2 + 0.05 * i, tx: x, ty: y, shoveNext: 1.0 + 0.2 * i },
      };
    });

    // ---- rules ----
    function wave(time) {
      const solid = tiles.filter((t) => t.state === 'solid');
      let count = Math.min(3 + Math.floor(rng() * 4), solid.length - MIN_SOLID);
      const alive = S.filter((s) => s.alive);
      const victim = alive.length ? alive[Math.floor(rng() * alive.length)] : null;
      if (count <= 0) return;
      const pick = [];
      if (victim && time >= TARGET_AFTER) { // after 5 s one tile per wave goes under a random survivor: nobody can camp
        const [c, r] = cellOf(victim.x, victim.y);
        const t = tileAt(c, r);
        if (t && t.state === 'solid') pick.push(t);
      }
      const pool = solid.filter((t) => !pick.includes(t));
      while (pick.length < count && pool.length) pick.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
      for (const t of pick) { t.state = 'warn'; t.t = time; }
      waves++; lastWaveT = time;
      fx.sfx('tick', 'wave');
    }

    function eliminate(s, time) {
      s.alive = false; s.outT = time; s.dashT = 0; s.knockT = 0;
      const id = s.p.id;
      fx.reaction(id, 'ko');
      fx.flash(id);
      fx.shake(JUICE.SHAKE.ko);
      fx.hitStop(JUICE.HITSTOP_MS.ko);
      fx.burst(s.x, s.y - 20, JUICE.PART.koColor, JUICE.PART.ko);
      fx.pop(id, 'EVICTED!', s.x, s.y - 62, PAL.red, 14);
      fx.sfx('hit', id);
      if (s.shover && time - s.shoveT <= SHOVE_CREDIT) {
        s.shover.kos++;
        fx.pop(s.shover.p.id, 'KO!', s.shover.x, s.shover.y - 62, seatColor(s.shover.p), 18);
        fx.shake(JUICE.SHAKE.big);
      }
    }

    function startDash(s, dx, dy) {
      const L = Math.hypot(dx, dy) || 1;
      s.ddx = dx / L; s.ddy = dy / L; s.dashT = DASH_SEC; s.dashCd = DASH_CD;
      s.fdx = s.ddx; s.fdy = s.ddy;
      fx.squash(s.p.id, 'jump');
      fx.sfx('throw', s.p.id);
    }

    const solidOk = (t) => t && t.state !== 'gone';
    function danger(t, time) { return !t || t.state === 'gone' || (t.state === 'warn' && time - t.t >= CPU_SEE); }
    function room(c, r, time) {
      let k = 0;
      for (const [dc, dr] of DIR4) if (!danger(tileAt(c + dc, r + dr), time)) k++;
      return k + (c > 0 && c < COLS - 1 && r > 0 && r < ROWS - 1 ? 0.5 : 0);
    }

    // CPU: sees a red tile only 0.3 s after it lights. Steps to the roomiest safe neighbour, or BFS to the
    // nearest safe tile across tiles that are still standing. Every 0.6 s, 40% chance to shove a rival near danger.
    function cpu(s, time) {
      const c = s.cpu;
      if (s.stun > 0 || s.dashT > 0 || s.knockT > 0) return { mx: 0, my: 0, dash: null };
      if (time >= c.next) {
        c.next = time + CPU_THINK[0] + rng() * (CPU_THINK[1] - CPU_THINK[0]);
        const [cc, cr] = cellOf(s.x, s.y);
        const here = tileAt(cc, cr);
        let goal = null;
        if (!danger(here, time)) {
          let best = room(cc, cr, time) + 1, bc = cc, br = cr;
          for (const [dc, dr] of DIR4) {
            const t = tileAt(cc + dc, cr + dr);
            if (danger(t, time)) continue;
            const v = room(cc + dc, cr + dr, time);
            if (v > best) { best = v; bc = cc + dc; br = cr + dr; }
          }
          goal = [bc, br];
        } else {
          const seen = new Map([[cr * COLS + cc, null]]);
          const q = [[cc, cr]];
          while (q.length && !goal) {
            const [qc, qr] = q.shift();
            for (const [dc, dr] of DIR4) {
              const nc = qc + dc, nr = qr + dr, t = tileAt(nc, nr);
              if (!solidOk(t) || seen.has(nr * COLS + nc)) continue;
              seen.set(nr * COLS + nc, [qc, qr]);
              if (!danger(t, time)) { goal = [nc, nr]; break; }
              q.push([nc, nr]);
            }
          }
          if (goal) { // walk back to the first step
            let cur = goal;
            while (seen.get(cur[1] * COLS + cur[0]) && (seen.get(cur[1] * COLS + cur[0])[0] !== cc || seen.get(cur[1] * COLS + cur[0])[1] !== cr)) cur = seen.get(cur[1] * COLS + cur[0]);
            goal = cur;
          }
        }
        if (goal) [c.tx, c.ty] = tileCenter(goal[0], goal[1]);
        else { c.tx = s.x; c.ty = s.y; }
      }
      let dash = null;
      if (time >= c.shoveNext && s.dashCd <= 0) {
        c.shoveNext = time + CPU_SHOVE_EVERY;
        const near = S.filter((o) => o !== s && o.alive && Math.hypot(o.x - s.x, o.y - s.y) < CPU_SHOVE_RANGE)
          .filter((o) => { const [oc, or] = cellOf(o.x, o.y); return room(oc, or, time) < 3; });
        if (near.length && rng() < CPU_SHOVE_P) {
          near.sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y) || a.i - b.i);
          dash = [near[0].x - s.x, near[0].y - s.y];
        }
      }
      const dx = c.tx - s.x, dy = c.ty - s.y;
      // axis-aligned steps (no corner-cutting over holes): finish x first, then y
      if (Math.abs(dx) > 3) return { mx: Math.sign(dx), my: 0, dash };
      if (Math.abs(dy) > 3) return { mx: 0, my: Math.sign(dy), dash };
      return { mx: 0, my: 0, dash };
    }

    function human(s, hm) {
      if (s.stun > 0 || s.dashT > 0 || s.knockT > 0) return { mx: 0, my: 0, dash: null };
      const mx = (hm.down.right ? 1 : 0) - (hm.down.left ? 1 : 0);
      const my = (hm.down.down ? 1 : 0) - (hm.down.up ? 1 : 0);
      // dash follows the held input vector (pure up/down keeps x); only with nothing held does it use the last facing.
      // Opposite keys that cancel out (UP+DOWN, LEFT+RIGHT with nothing else) are a held-but-zero vector: no dash.
      const held = hm.down.left || hm.down.right || hm.down.up || hm.down.down;
      const dir = mx || my ? [mx, my] : held ? null : [s.fdx, s.fdy];
      const dash = hm.pressed.a && s.dashCd <= 0 && dir ? dir : null;
      return { mx, my, dash };
    }

    function stepPlayers(h, humans, time) {
      const alive = S.filter((s) => s.alive);
      for (const s of alive) {
        s.dashCd = Math.max(0, s.dashCd - h);
        if (s.stun > 0) { s.stun -= h; if (s.stun <= 0) { s.stun = 0; fx.reaction(s.p.id, null); } }
        const want = humans[s.i] ? human(s, humans[s.i]) : cpu(s, time);
        s.moving = false;
        if (want.dash && s.dashCd <= 0 && s.stun <= 0) startDash(s, want.dash[0], want.dash[1]);
        if (s.dashT > 0) {
          s.x += s.ddx * DASH_V * h; s.y += s.ddy * DASH_V * h; s.dashT -= h; s.moving = true;
        } else if (s.knockT > 0) {
          const k = s.knockT / KNOCK_SEC;
          s.x += s.kvx * k * h; s.y += s.kvy * k * h; s.knockT -= h;
        } else if (want.mx || want.my) {
          const L = Math.hypot(want.mx, want.my);
          s.x += (want.mx / L) * SPEED * h; s.y += (want.my / L) * SPEED * h;
          s.fdx = want.mx / L; s.fdy = want.my / L; s.moving = true;
          // walking never leaves the floor; only dashes and shoves can carry you off the edge
          s.x = Math.max(FX0 + 2, Math.min(FX0 + COLS * TW - 2, s.x));
          s.y = Math.max(FY0 + 2, Math.min(FY0 + ROWS * TH - 2, s.y));
        }
      }
      // shove hits
      for (const d of alive) {
        if (d.dashT <= 0) continue;
        for (const v of alive) {
          if (v === d || v.knockT > 0 || Math.hypot(v.x - d.x, v.y - d.y) >= BODY) continue;
          v.kvx = d.ddx * KNOCK_V; v.kvy = d.ddy * KNOCK_V; v.knockT = KNOCK_SEC; v.dashT = 0;
          v.stun = SHOVE_STUN; v.shover = d; v.shoveT = time;
          d.dashT = 0;
          fx.reaction(v.p.id, 'stun'); fx.flash(v.p.id);
          fx.shake(JUICE.SHAKE.hit); fx.hitStop(JUICE.HITSTOP_MS.hit);
          fx.burst((v.x + d.x) / 2, v.y - 22, seatColor(d.p));
          fx.pop(v.p.id, 'SHOVED!', v.x, v.y - 62, PAL.text, 12);
          fx.sfx('hit', d.p.id);
          break;
        }
      }
      // bumping: overlapping players push apart (can push someone into a hole)
      for (let a = 0; a < alive.length; a++) for (let b = a + 1; b < alive.length; b++) {
        const A = alive[a], B = alive[b];
        const dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy);
        if (d >= BODY) continue;
        const ux = d > 1e-6 ? dx / d : (A.i < B.i ? 1 : -1), uy = d > 1e-6 ? dy / d : 0;
        const k = (BODY - d) / 2;
        A.x -= ux * k; A.y -= uy * k; B.x += ux * k; B.y += uy * k;
      }
      // falls
      for (const s of alive) {
        const [c, r] = cellOf(s.x, s.y);
        const t = tileAt(c, r);
        if (!t || t.state === 'gone') eliminate(s, time);
      }
    }

    function leader() {
      let best = 0, id = null;
      for (const s of S) { if (s.kos > best) { best = s.kos; id = s.p.id; } else if (s.kos === best && best > 0) id = null; }
      return id;
    }

    function cosmetic(simDt) {
      viewT += simDt;
      if (!fx.hitStopActive) for (const s of S) { s.vx = Math.round(s.x); s.vy = Math.round(s.y); s.vmoving = s.moving; }
    }

    const flow = createFlow(ctx, fx, PLAY, {
      idle() { cosmetic(flow.simDt); },
      step(h, humans, fl) {
        const time = fl.time;
        // evictions: the interval shrinks at 15 s and in the last 5 s; tempo x1.25 in the last 5 s is a rule
        waveAcc += h * fl.tempo;
        if (waveAcc >= waveEvery(time)) { waveAcc -= waveEvery(time); wave(time); }
        let dropped = 0;
        for (const t of tiles) {
          if (t.state === 'warn' && time - t.t >= WARN - 1e-9) { t.state = 'gone'; t.t = time; dropped++; }
          else if (t.state === 'gone' && time - t.t >= REFILL - 1e-9) { t.state = 'solid'; t.t = time; t.refillT = time; }
        }
        if (dropped) { fx.sfx('hit', 'drop'); fx.shake(0.08); }
        stepPlayers(h, humans, time);
        fx.crown(leader());
        if (n >= 2 && S.filter((s) => s.alive).length <= 1) fl.end();
        cosmetic(flow.simDt);
      },
      result() {
        // survivors first (all of them win), then the later you fell the better; ties: more KOs, then seat order
        const key = (s) => (s.alive ? 1e9 : s.outT);
        const order = [...S].sort((a, b) => key(b) - key(a) || b.kos - a.kos || a.i - b.i);
        const best = key(order[0]);
        return { ranking: order.map((s) => s.p.id), winners: order.filter((s) => key(s) === best).map((s) => s.p.id) };
      },
    });

    // ---- drawing (reads state only) ----
    function drawTile(g, t) {
      const time = flow.time;
      let x = FX0 + t.c * TW, y = FY0 + t.r * TH;
      if (t.state === 'gone') {
        const dt = time - t.t;
        if (dt < 0.3) { // falling slab
          const k = dt / 0.3, sh = Math.round(TW * (1 - 0.5 * k));
          g.globalAlpha = 1 - k;
          rect(g, x + (TW - sh) / 2, y + 2 + 30 * k * k, sh, TH - 4, RED.dark);
          g.globalAlpha = 1;
        }
        rect(g, x + 2, y + 2, TW - 4, TH - 4, 'rgba(13,13,36,0.85)');
        const left = REFILL - dt;
        if (left < 0.6) { g.globalAlpha = 0.5; rect(g, x + 4, y + 4, TW - 8, TH - 8, PAL.peri); g.globalAlpha = 1; }
        return;
      }
      const warn = t.state === 'warn';
      const u = warn ? Math.min(1, (time - t.t) / WARN) : 0;
      if (warn) { x += Math.round(Math.sin(viewT * 60 + t.c * 3 + t.r) * (1 + 2 * u)); }
      if (!warn && ctx.bg) g.globalAlpha = 0.62; // C2: safe tiles are a translucent overlay on the HD-2D floor
      rect(g, x + 1, y + TH - DEPTH, TW - 2, DEPTH, warn ? RED.dark : PAL.navy);
      rect(g, x + 1, y + 1, TW - 2, TH - DEPTH, warn ? (Math.floor(viewT * 10) % 2 ? RED.glow : '#C22A48') : PAL.stoneHi);
      rect(g, x + 4, y + 4, TW - 8, TH - DEPTH - 6, warn ? '#FF8A9E' : '#2E2E5C');
      rect(g, x + 4, y + 4, TW - 8, 2, warn ? PAL.white : PAL.peri);
      for (let k = 0; k < 4; k++) rect(g, x + 10 + k * 12, y + TH - DEPTH - 3, 6, 2, warn ? RED.dark : PAL.marbleDark);
      g.globalAlpha = 1;
      if (warn) {
        rect(g, x + 6, y + TH - DEPTH - 10, Math.round((TW - 12) * (1 - u)), 3, PAL.white);
        text(g, 'EVICT', x + TW / 2, y + 22, { size: 9, align: 'center', color: PAL.white, shadow: 1 });
      } else {
        text(g, '0x' + (t.r * COLS + t.c).toString(16).toUpperCase().padStart(2, '0'), x + TW / 2, y + 22, { size: 8, align: 'center', color: '#55558A', shadow: 0, mono: true });
        if (time - t.refillT < 0.25) { g.globalAlpha = 0.6; rect(g, x + 1, y + 1, TW - 2, TH - DEPTH, PAL.white); g.globalAlpha = 1; }
      }
    }

    function drawCards(g) {
      const cw = 150, x0 = Math.round(320 - (n * cw + (n - 1) * 6) / 2);
      S.forEach((s, k) => {
        const x = x0 + k * (cw + 6);
        // A player can stand at the very top of the floor, so keep status cards below it.
        panel(g, x, 333, cw, 22, PAL.deep, s.alive ? seatColor(s.p) : PAL.marbleDark);
        text(g, `P${seatOf(s.p) + 1} ${shortName(s.p, 9)}`, x + 6, 348, { size: 10, color: s.alive ? seatColor(s.p) : PAL.marble });
        const st = s.alive ? (s.kos ? `KO x${s.kos}` : 'ALIVE') : 'EVICTED';
        text(g, st, x + cw - 8, 348, { size: 10, align: 'right', color: s.alive ? PAL.white : PAL.red });
      });
    }

    return {
      update(dt) { return flow.update(dt); },
      draw(g) {
        g.imageSmoothingEnabled = false;
        fx.beginWorld(g);
        if (!drawBg(g, ctx.bg, 0.12)) drawBackdrop(g, viewT, 360);
        if (flow.st.phase === 'card' || flow.st.phase === 'done') {
          fx.endWorld(g);
          const scores = S.map(s => `P${seatOf(s.p) + 1}: ${s.kos} KO`).join('    ');
          fx.drawFinishCard(g, flow.st.result, players, scores);
          return;
        }
        if (ctx.bg) g.globalAlpha = 0.6;
        rect(g, FX0 - 4, FY0 - 4, COLS * TW + 8, ROWS * TH + 8, PAL.marbleDark);
        rect(g, FX0 - 4, FY0 + ROWS * TH + 4, COLS * TW + 8, 8, PAL.stone);
        g.globalAlpha = 1;
        for (const t of tiles) drawTile(g, t);
        const order = [...S].sort((a, b) => a.vy - b.vy || a.i - b.i);

        for (const s of order) {
          // evicted players leave the board after the fly-off (the finish card shows them slumped instead)
          if (!s.alive && flow.time - s.outT > JUICE.REACT.koSec) continue;
          if (s.alive && s.dashT > 0) for (let k = 1; k <= 3; k++) {
            g.globalAlpha = 0.5 - k * 0.12;
            rect(g, s.vx - s.ddx * k * 10 - 8, s.vy - s.ddy * k * 10 - 34, 16, 30, seatColor(s.p));
            g.globalAlpha = 1;
          }
          if (s.alive) shadow(g, s.vx, s.vy);
          const fi = s.dashT > 0 || s.knockT > 0 ? 3 : s.vmoving ? 1 + (Math.floor(viewT * 8) % 2) : 0;
          fx.drawSprite(g, s.p, s.vx, s.vy, { frame: fi, flip: s.fdx < 0 });
        }
        for (const s of order) {
          if (!s.alive) continue;
          tag(g, s.p, s.vx, s.vy - 50);
          if (s.dashCd > 0) { rect(g, s.vx - 10, s.vy - 47, 20, 2, PAL.deep); rect(g, s.vx - 10, s.vy - 47, Math.round(20 * (1 - s.dashCd / DASH_CD)), 2, PAL.text); }
          if (fx.leader === s.p.id) fx.drawCrown(g, s.vx + 18, s.vy - 50);
        }
        fx.endWorld(g);
        drawTopBar(g, 'Cache Eviction', fx, flow);
        drawCards(g);
        if (flow.playing && flow.time - lastWaveT < 0.5 && waves <= 2) text(g, 'GET OFF THE RED!', 628, 18, { size: 12, align: 'right', color: PAL.red });
        fx.drawOverlay(g);
        // Three seats put P3 directly below centre. GO moves to the HUD before anyone can dash.
        drawCountdown(g, flow, 'Stay off RED tiles!   A = shove rivals in', 45, 135);
      },
      dispose() {},
    };
  },
};

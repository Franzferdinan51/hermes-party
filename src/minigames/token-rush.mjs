// Token Rush (4way): tokens fall into each player's lane; run left/right, jump with A.
// Gold token +1, red "hallucination" token -2 and 0.5 s stun. Most tokens after 30 s wins.
import {
  PAL, createFlow, rankBy, cpuDelay, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawCoin, drawTimeHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const FLOOR = 312;          // feet y
const SKY = 34;             // spawn y
const LANE_W = 160;
const RUN = 165;            // px/s
const JUMP_V = 330, GRAV = 950;
const SPAWN_EVERY = 0.42;

export default {
  id: 'token-rush',
  title: 'Token Rush',
  kind: '4way',
  rules: 'Catch falling gold tokens in your lane (+1). Dodge red hallucination tokens (-2 and a stun). Most tokens after 30 s wins.',
  controls: 'Move: left/right. A: jump',
  durationSec: 34,
  create(ctx) {
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    // lanes are centred on the screen whatever the player count
    const x0 = Math.round((640 - n * LANE_W) / 2);
    const lanes = players.map((p, i) => ({ left: x0 + i * LANE_W + 14, right: x0 + (i + 1) * LANE_W - 14, mid: x0 + i * LANE_W + LANE_W / 2 }));
    const S = players.map((p, i) => ({
      p, x: lanes[i].mid, y: 0, vy: 0, vx: 0, face: 1, score: 0, stun: 0, anim: 0, pops: [],
      cpu: { next: 0, targetX: lanes[i].mid, jumpAt: -1 },
    }));
    // One shared spawn schedule (relative lane x, type, speed) so every lane gets the same rain: fair + deterministic.
    let spawnT = 0.2;
    const tokens = []; // {lane, x, y, vy, red, alive, fade}
    let time = 0;

    function spawnWave() {
      const rx = 0.08 + rng() * 0.84;
      const red = rng() < 0.24;
      const vy = 95 + rng() * 70 + time * 2.2;
      for (let i = 0; i < n; i++) {
        const L = lanes[i];
        tokens.push({ lane: i, x: L.left + rx * (L.right - L.left), y: SKY, vy, red, alive: true, fade: 0 });
      }
    }

    function cpuThink(s, i) {
      const c = s.cpu;
      if (time < c.next) return;
      c.next = time + cpuDelay(rng);
      const L = lanes[i];
      const feet = FLOOR - s.y;
      let best = null, bestT = Infinity;
      let danger = null;
      for (const t of tokens) {
        if (!t.alive || t.lane !== i) continue;
        const tLand = (feet - 24 - t.y) / t.vy;
        if (tLand < -0.05) continue;
        if (t.red) {
          if (Math.abs(t.x - s.x) < 30 && tLand < 0.9 && (!danger || tLand < danger.tLand)) danger = { t, tLand };
          continue;
        }
        const need = Math.abs(t.x - s.x) / RUN;
        if (need <= tLand + 0.1 && tLand < bestT) { best = t; bestT = tLand; }
      }
      if (rng() < 0.1) {
        // imperfection: wander to a random spot instead of the best token
        c.targetX = L.left + rng() * (L.right - L.left);
      } else if (danger && rng() < 0.85) {
        const away = danger.t.x < s.x ? 1 : -1;
        let tx = danger.t.x + away * 42;
        if (tx < L.left + 4 || tx > L.right - 4) tx = danger.t.x - away * 42;
        c.targetX = tx;
      } else if (best) {
        c.targetX = best.x;
        c.jumpAt = bestT > 0.15 && bestT < 0.45 && rng() < 0.35 ? time + 0.05 : -1;
      }
    }

    function step(h, humans, flow) {
      time += h;
      spawnT -= h;
      if (spawnT <= 0) { spawnT += SPAWN_EVERY * (0.8 + rng() * 0.4); spawnWave(); }
      S.forEach((s, i) => {
        const L = lanes[i];
        let left = false, right = false, jump = false;
        if (s.p.cpu) {
          cpuThink(s, i);
          const d = s.cpu.targetX - s.x;
          if (d < -5) left = true; else if (d > 5) right = true;
          if (s.cpu.jumpAt >= 0 && time >= s.cpu.jumpAt) { jump = true; s.cpu.jumpAt = -1; }
        } else {
          const k = humans[i];
          left = k.down.left; right = k.down.right; jump = k.pressed.a;
        }
        if (s.stun > 0) { s.stun -= h; left = right = jump = false; }
        s.vx = (right ? 1 : 0) - (left ? 1 : 0);
        if (s.vx) s.face = s.vx;
        s.x = Math.max(L.left, Math.min(L.right, s.x + s.vx * RUN * h));
        if (jump && s.y === 0) { s.vy = JUMP_V; ctx.sfx && ctx.sfx('step'); }
        if (s.y > 0 || s.vy > 0) {
          s.y += s.vy * h; s.vy -= GRAV * h;
          if (s.y <= 0) { s.y = 0; s.vy = 0; }
        }
        s.anim += h;
        s.pops = s.pops.filter((q) => (q.t += h) < 0.8);
      });
      for (const t of tokens) {
        if (!t.alive) { t.fade += h; continue; }
        t.y += t.vy * h;
        const s = S[t.lane];
        const feet = FLOOR - s.y;
        if (Math.abs(t.x - s.x) < 17 && t.y > feet - 50 && t.y < feet + 2 && s.stun <= 0) {
          t.alive = false; t.fade = 0; t.caught = true;
          if (t.red) {
            s.score = Math.max(0, s.score - 2); s.stun = 0.5;
            s.pops = [{ t: 0, txt: '-2', c: PAL.red }];
            ctx.sfx && ctx.sfx('coin_lose');
          } else {
            s.score += 1;
            s.pops = [{ t: 0, txt: '+1', c: PAL.gold }];
            ctx.sfx && ctx.sfx('coin_gain');
          }
        } else if (t.y >= FLOOR) { t.alive = false; t.fade = 0; t.y = FLOOR; }
      }
      for (let k = tokens.length - 1; k >= 0; k--) if (!tokens[k].alive && tokens[k].fade > 0.35) tokens.splice(k, 1);
    }

    const flow = createFlow(ctx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; s.pops = s.pops.filter((q) => (q.t += h) < 0.8); }); },
      result() { return rankBy(players, (i) => S[i].score); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      drawOlympus(g, t, 236);
      // lanes: marble floor tiles + pillars between lanes
      lanes.forEach((L, i) => {
        const lx = x0 + i * LANE_W;
        rect(g, lx + 4, FLOOR, LANE_W - 8, 8, PAL.marbleMid);
        rect(g, lx + 4, FLOOR, LANE_W - 8, 2, PAL.marble);
        for (let k = 0; k < 5; k++) rect(g, lx + 6 + k * 30, FLOOR + 3, 2, 5, PAL.marbleDark);
        rect(g, lx + 4, FLOOR + 8, LANE_W - 8, 2, seatCol(players[i]));
      });
      for (let i = 0; i <= n; i++) {
        const px = x0 + i * LANE_W - 4;
        rect(g, px, 40, 8, FLOOR - 32, PAL.marbleDark);
        rect(g, px + 2, 40, 2, FLOOR - 32, PAL.marbleMid);
        rect(g, px - 3, 36, 14, 5, PAL.marbleMid);
      }
      for (const tk of tokens) {
        if (!tk.alive && tk.caught) continue;
        if (!tk.alive) g.globalAlpha = Math.max(0, 1 - tk.fade / 0.35);
        if (tk.red) drawRed(g, tk.x, tk.y, t);
        else drawCoin(g, tk.x, tk.y, t + tk.x * 0.01);
        g.globalAlpha = 1;
      }
      S.forEach((s) => {
        drawPlayer(g, s.p, s.x, FLOOR - s.y, s.anim, { moving: s.vx !== 0 && s.y === 0, air: s.y > 0, flip: s.face < 0, stunned: s.stun > 0, groundY: FLOOR });
        tag(g, s.p, s.x, FLOOR - s.y - 52);
        s.pops.forEach((q) => text(g, q.txt, s.x, FLOOR - s.y - 70 - q.t * 30, { size: 14, align: 'center', color: q.c }));
      });
      // score strip
      S.forEach((s, i) => {
        const lx = x0 + i * LANE_W;
        panel(g, lx + 8, 326, LANE_W - 16, 30, PAL.deep, seatCol(s.p));
        text(g, shortName(s.p, 11), lx + 16, 345, { size: 10, color: PAL.text });
        drawCoin(g, lx + LANE_W - 54, 341, 0, 6);
        text(g, String(s.score), lx + LANE_W - 16, 347, { size: 15, mono: true, align: 'right', color: PAL.white });
      });
      drawTimeHud(g, 'Token Rush', flow);
      drawCountdown(g, flow);
      drawFinish(g, flow, players);
    }

    return { update: (dt) => flow.update(dt), draw, dispose() { tokens.length = 0; } };
  },
};

function drawRed(g, x, y, t) {
  const X = Math.round(x), Y = Math.round(y);
  const pulse = Math.floor(t * 6) % 2;
  rect(g, X - 8, Y - 8, 16, 16, '#7A1E2E');
  rect(g, X - 7, Y - 7, 14, 14, pulse ? '#F26D6D' : '#D94A5A');
  rect(g, X - 2, Y - 5, 4, 6, PAL.white);
  rect(g, X - 2, Y + 3, 4, 3, PAL.white);
}

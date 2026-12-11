// Rate Limit Dash (4way): side-scrolling 4-lane race. 429 walls approach: A jumps low walls,
// up/down switch lanes around tall walls. A hit costs a 1 s stun. Furthest distance at 25 s wins.
import {
  PAL, createFlow, rankBy, cpuDelay, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawTimeHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 25;
const LANES = 4;
const LANE_TOP = 96, LANE_H = 54;
const feetOf = (lane) => LANE_TOP + lane * LANE_H + 46;
const LEAD_X = 400;          // screen x of the leader
const JUMP_V = 330, GRAV = 1150;
const LOW_H = 18;            // low wall height (jumpable)
const WALL_W = 16;
const SWITCH_T = 0.14;

export default {
  id: 'rate-limit-dash',
  title: 'Rate Limit Dash',
  kind: '4way',
  rules: 'Auto-run through 429 walls: jump the low ones, change lane around the tall ones. A hit stuns you for 1 s. Furthest distance at 25 s wins.',
  controls: 'Up/down: change lane. A: jump',
  durationSec: 29,
  create(ctx) {
    const rng = ctx.rng;
    const players = ctx.players;
    const S = players.map((p, i) => ({
      p, d: 0, lane: i % LANES, fromLane: i % LANES, sw: 1, y: 0, vy: 0, stun: 0, hits: new Set(), anim: 0, pops: [],
      cpu: { next: 0, jumpAt: -1, plan: null },
    }));
    // world: rows of walls; at least one lane in every row has no tall wall
    const walls = []; // {x, lane, tall}
    let genX = 520;
    function genUntil(x) {
      while (genX < x) {
        const count = 1 + Math.floor(rng() * 3);
        const lanes = [0, 1, 2, 3];
        for (let k = 3; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [lanes[k], lanes[j]] = [lanes[j], lanes[k]]; }
        let tallLeft = LANES - 1;
        for (let k = 0; k < count; k++) {
          const tall = tallLeft > 1 && rng() < 0.45;
          if (tall) tallLeft--;
          walls.push({ x: genX + Math.floor(rng() * 3) * 10, lane: lanes[k], tall });
        }
        genX += 190 + Math.floor(rng() * 150);
      }
    }
    genUntil(1400);
    let time = 0;
    const speedAt = () => 175 + time * 3.2;
    const laneNow = (s) => (s.sw < 0.5 ? s.fromLane : s.lane);

    function nextWall(lane, from, to) {
      let best = null;
      for (const w of walls) if (w.lane === lane && w.x + WALL_W > from && w.x < to && (!best || w.x < best.x)) best = w;
      return best;
    }

    function cpuThink(s) {
      const c = s.cpu;
      if (time < c.next) return null;
      c.next = time + cpuDelay(rng);
      const v = speedAt();
      const w = nextWall(s.lane, s.d + 12, s.d + 12 + v * 0.75);
      if (!w || s.stun > 0) return null;
      if (rng() < 0.1) return null; // missed it this time
      const dist = w.x - (s.d + 12);
      if (!w.tall) {
        if (rng() < 0.75) { c.jumpAt = time + Math.max(0, (dist - v * 0.16) / v) + (rng() - 0.5) * 0.08; return null; }
      }
      // switch lane: pick a neighbour whose next wall is further (or low)
      const opts = [s.lane - 1, s.lane + 1].filter((l) => l >= 0 && l < LANES);
      let pick = null, far = -1;
      for (const l of opts) {
        const o = nextWall(l, s.d - 10, s.d + 12 + v * 0.75);
        let score = !o ? 9999 : (o.tall ? o.x - s.d : o.x - s.d + 200);
        // prefer a lane no rival is running in right now (keeps the four sprites readable)
        if (S.some((r) => r !== s && r.lane === l && Math.abs(r.d - s.d) < 40)) score -= 150;
        if (score > far || (score === far && rng() < 0.5)) { far = score; pick = l; }
      }
      if (rng() < 0.08) pick = opts[Math.floor(rng() * opts.length)];
      return pick === s.lane - 1 ? 'up' : pick === s.lane + 1 ? 'down' : null;
    }

    function step(h, humans) {
      time += h;
      const v = speedAt();
      let lead = 0;
      S.forEach((s, i) => {
        s.anim += h;
        s.pops = s.pops.filter((q) => (q.t += h) < 0.8);
        let up = false, down = false, jump = false;
        if (s.p.cpu) {
          const m = cpuThink(s);
          if (m === 'up') up = true; else if (m === 'down') down = true;
          if (s.cpu.jumpAt >= 0 && time >= s.cpu.jumpAt) { jump = true; s.cpu.jumpAt = -1; }
        } else {
          up = humans[i].pressed.up; down = humans[i].pressed.down; jump = humans[i].pressed.a;
        }
        if (s.stun > 0) { s.stun -= h; up = down = jump = false; }
        if (s.sw >= 1 && (up || down)) {
          const to = s.lane + (up ? -1 : 1);
          if (to >= 0 && to < LANES) { s.fromLane = s.lane; s.lane = to; s.sw = 0; ctx.sfx && ctx.sfx('whoosh'); }
        }
        if (s.sw < 1) s.sw = Math.min(1, s.sw + h / SWITCH_T);
        if (jump && s.y === 0) { s.vy = JUMP_V; ctx.sfx && ctx.sfx('step'); }
        if (s.y > 0 || s.vy > 0) { s.y += s.vy * h; s.vy -= GRAV * h; if (s.y <= 0) { s.y = 0; s.vy = 0; } }
        // changing lane costs a little pace, so routes differ and ties are rare
        if (s.stun <= 0) s.d += v * h * (s.sw < 1 ? 0.8 : 1);
        // collision
        const L = laneNow(s);
        for (const w of walls) {
          if (w.lane !== L || s.hits.has(w)) continue;
          if (s.d + 12 > w.x && s.d - 12 < w.x + WALL_W) {
            if (!w.tall && s.y > LOW_H) continue;
            s.hits.add(w);
            s.d = w.x - 13; s.stun = 1; s.cpu.jumpAt = -1;
            s.pops.push({ t: 0, txt: '429!', c: PAL.red });
            ctx.sfx && ctx.sfx('coin_lose');
          }
        }
        lead = Math.max(lead, s.d);
      });
      genUntil(lead + 1400);
      // forget walls far behind everyone
      const back = Math.min(...S.map((s) => s.d)) - 200;
      for (let k = walls.length - 1; k >= 0; k--) if (walls[k].x < back) { for (const s of S) s.hits.delete(walls[k]); walls.splice(k, 1); }
    }

    const flow = createFlow(ctx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; s.pops = s.pops.filter((q) => (q.t += h) < 0.8); }); },
      result() { return rankBy(players, (i) => Math.floor(S[i].d)); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      const lead = Math.max(...S.map((s) => s.d));
      const cam = lead - LEAD_X;
      drawOlympus(g, t, 92, cam);
      // lanes
      for (let l = 0; l < LANES; l++) {
        const y = LANE_TOP + l * LANE_H;
        rect(g, 0, y, 640, LANE_H, l % 2 ? '#22224A' : '#1E1E44');
        rect(g, 0, y + 46, 640, 4, PAL.marbleDark);
        rect(g, 0, y + 46, 640, 1, PAL.marbleMid);
        const off = -Math.floor(((cam % 40) + 40) % 40);
        for (let x = off; x < 640; x += 40) rect(g, x, y + 50, 20, 2, PAL.stoneHi);
      }
      // finish-distance ticks every 500px
      for (let m = Math.ceil(cam / 500) * 500; m < cam + 660; m += 500) {
        const x = Math.round(m - cam);
        rect(g, x, LANE_TOP, 2, LANES * LANE_H, 'rgba(133,133,249,0.35)');
        text(g, `${Math.round(m / 10)}m`, x + 4, LANE_TOP + 10, { size: 8, mono: true, color: PAL.peri, shadow: 0 });
      }
      for (const w of walls) {
        const x = Math.round(w.x - cam);
        if (x < -30 || x > 660) continue;
        const fy = LANE_TOP + w.lane * LANE_H + 46;
        drawWall(g, x, fy, w.tall);
      }
      // players, back lanes first
      const order = S.map((s, i) => i).sort((a, b) => (S[a].fromLane + (S[a].lane - S[a].fromLane) * S[a].sw) - (S[b].fromLane + (S[b].lane - S[b].fromLane) * S[b].sw));
      // Runners sharing a lane are spread apart (draw-only, never changes the race): within each
      // lane, left to right by screen x (ties by seat), each runner sits at least SPREAD px right of
      // the previous one, so every sprite stays mostly visible and no P# tag overlaps another.
      const SPREAD = 30;
      const sx = S.map((s) => s.d - cam);
      const behind = sx.map((x) => x < 24);
      for (let l = 0; l < LANES; l++) {
        const inLane = S.map((s, i) => i).filter((i) => S[i].lane === l)
          .sort((a, b) => (Math.max(24, sx[a]) - Math.max(24, sx[b])) || (seatOf(S[a].p) - seatOf(S[b].p)));
        let prev = -Infinity;
        for (const i of inLane) { sx[i] = Math.max(24, sx[i], prev + SPREAD); prev = sx[i]; }
      }
      const fyOf = (s) => feetOf(s.fromLane) + (feetOf(s.lane) - feetOf(s.fromLane)) * s.sw;
      for (const i of order) {
        const s = S[i], fy = fyOf(s);
        drawPlayer(g, s.p, sx[i], fy - s.y, s.anim, { moving: s.stun <= 0 && s.y === 0 && flow.playing, air: s.y > 0, stunned: s.stun > 0, groundY: fy });
      }
      // tags and pops after every sprite, so a runner never hides another runner's tag
      for (const i of order) {
        const s = S[i], fy = fyOf(s), x = sx[i];
        tag(g, s.p, x, fy - s.y - 50);
        if (behind[i]) text(g, '<', 8, fy - 20, { size: 14, color: seatCol(s.p) });
        s.pops.forEach((q) => text(g, q.txt, x, fy - 60 - q.t * 26, { size: 13, align: 'center', color: q.c }));
      }
      // distance strip
      const n = S.length, bw = Math.floor(624 / n);
      S.forEach((s, i) => {
        const bx = 8 + i * bw;
        panel(g, bx, 314, bw - 6, 40, PAL.deep, seatCol(s.p));
        text(g, shortName(s.p, 11), bx + 8, 330, { size: 10, color: PAL.text });
        text(g, `${Math.floor(s.d / 10)}m`, bx + bw - 14, 347, { size: 14, mono: true, align: 'right', color: PAL.white });
      });
      drawTimeHud(g, 'Rate Limit Dash', flow);
      drawCountdown(g, flow);
      drawFinish(g, flow, players);
    }

    return { update: (dt) => flow.update(dt), draw, dispose() { walls.length = 0; } };
  },
};

function drawWall(g, x, fy, tall) {
  const h = tall ? 44 : LOW_H;
  const y = fy - h;
  rect(g, x - 1, y - 1, WALL_W + 2, h + 2, PAL.deep);
  rect(g, x, y, WALL_W, h, tall ? '#B23A4E' : '#D94A5A');
  rect(g, x, y, WALL_W, 2, '#F26D6D');
  for (let k = 6; k < h; k += 8) rect(g, x + 1, y + k, WALL_W - 2, 1, '#7A1E2E');
  if (tall) {
    // "429" plate
    rect(g, x - 6, y + 10, WALL_W + 12, 11, PAL.deep);
    text(g, '429', x + WALL_W / 2, y + 19, { size: 9, mono: true, align: 'center', color: PAL.white, shadow: 0 });
  } else {
    text(g, '429', x + WALL_W / 2, y - 3, { size: 8, mono: true, align: 'center', color: '#F26D6D', shadow: 1 });
  }
}

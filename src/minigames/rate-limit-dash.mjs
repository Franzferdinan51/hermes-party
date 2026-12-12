// Rate Limit Dash (4way): side-scrolling 4-lane chase. A THROTTLE wall follows the pack; 429 walls block the lanes:
// A jumps the low orange ones (▲), up/down switches lane around the tall red ones (⇅). A hit stuns you 0.6 s and
// knocks you back 30 px; switching into an occupied lane bumps that runner back 20 px. The throttle catches stunned
// or slow runners (caught = out, still running at its edge). Last 5 s: the throttle speeds up x1.25.
// Furthest at 25 s wins, or the last runner left. qa/fun/plan.md section 5: (1) chase with a visible finish and a
// pack-centre camera, (2) readable telegraphed obstacles, (3) hits feel like hits, contested lanes.
import {
  PAL, JUICE, makeJuice, createFlow, flowSec, cpuDelay, subRng, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawBg, drawHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 25;
const LANES = 4;
const LANE_TOP = 96, LANE_H = 54;
const feetOf = (lane) => LANE_TOP + lane * LANE_H + 46;
const LEAD_MAX_X = 420;      // the lead runner stays at screen x <= 420: >= 220 px of view ahead (>= 0.86 s at 255 px/s)
const PACK_X = 300;          // otherwise the camera centres the pack here
const JUMP_V = 330, GRAV = 1150;
const LOW_H = 18, TALL_H = 40;
const WALL_W = 16;
const SWITCH_T = 0.14;
const STUN = 0.6, KNOCK = 30, BUMP = 20, BUMP_R = 24;
const THROTTLE = { start: -260, speed: 0.92 };
const LOW_COL = '#F2994A', TALL_COL = '#D93A4E', THR_COL = '#B33A6A';

export default {
  id: 'rate-limit-dash',
  title: 'Rate Limit Dash',
  kind: '4way',
  rules: 'Outrun the THROTTLE wall! Jump the low orange 429 walls with A, switch lane (up/down) around the tall red ones. A hit stuns you; cutting into a rival\'s lane bumps them back. Caught = out. Furthest at 25 s or last runner left wins.',
  controls: 'Up/down: change lane. A: jump',
  durationSec: Math.ceil(flowSec(PLAY)),
  create(ctx) {
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const S = players.map((p, i) => ({
      p, d: 0, lane: i % LANES, fromLane: i % LANES, sw: 1, y: 0, vy: 0, stun: 0, hits: new Set(), anim: 0,
      out: false, outAt: 0, cpu: { next: 0, jumpAt: -1 },
    }));
    // world: rows of walls; at least one lane in every row has no tall wall. The course has its own seeded stream:
    // how far ahead it is generated depends on the leader (any seat), so sharing ctx.rng with the CPUs would let one
    // seat's play reshuffle the other seats' CPU decisions (seat-map D2).
    const wrng = subRng(rng);
    // each CPU decides on its own seeded stream, so a human's play never reshuffles another seat's CPU choices (D2)
    for (const s of S) s.cpu.rng = subRng(rng);
    const walls = []; // {x, lane, tall}
    let genX = 520;
    function genUntil(x) {
      while (genX < x) {
        const count = 1 + Math.floor(wrng() * 3);
        const lanes = [0, 1, 2, 3];
        for (let k = 3; k > 0; k--) { const j = Math.floor(wrng() * (k + 1)); [lanes[k], lanes[j]] = [lanes[j], lanes[k]]; }
        let tallLeft = LANES - 1;
        for (let k = 0; k < count; k++) {
          const tall = tallLeft > 1 && wrng() < 0.45;
          if (tall) tallLeft--;
          walls.push({ x: genX + Math.floor(wrng() * 3) * 10, lane: lanes[k], tall });
        }
        genX += 190 + Math.floor(wrng() * 150);
      }
    }
    genUntil(1400);
    let time = 0, wallX = THROTTLE.start;
    const speedAt = () => 175 + time * 3.2;
    const laneNow = (s) => (s.sw < 0.5 ? s.fromLane : s.lane);
    const alive = () => S.filter((s) => !s.out);

    function nextWall(lane, from, to) {
      let best = null;
      for (const w of walls) if (w.lane === lane && w.x + WALL_W > from && w.x < to && (!best || w.x < best.x)) best = w;
      return best;
    }

    function cpuThink(s) {
      const c = s.cpu, rng = c.rng;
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
        // prefer a lane no rival is running in right now (fewer bumps, keeps the four sprites readable)
        if (S.some((r) => r !== s && !r.out && r.lane === l && Math.abs(r.d - s.d) < 40)) score -= 150;
        if (score > far || (score === far && rng() < 0.5)) { far = score; pick = l; }
      }
      if (rng() < 0.08) pick = opts[Math.floor(rng() * opts.length)];
      return pick === s.lane - 1 ? 'up' : pick === s.lane + 1 ? 'down' : null;
    }

    // screen position of a runner's head for pops/bursts (camera reads state only; no rng)
    const headX = (s) => Math.max(24, s.d - camera());
    const headY = (s) => feetOf(laneNow(s)) - s.y - 64;

    function step(h, humans, fl) {
      time += h;
      const v = speedAt();
      wallX += THROTTLE.speed * v * fl.tempo * h;     // last 5 s: the throttle speeds up (tempo x1.25, a rule)
      let lead = 0;
      S.forEach((s, i) => {
        s.anim += h;
        if (s.out) { s.d = wallX + 18; return; }      // caught: keeps running at the throttle's edge
        let up = false, down = false, jump = false;
        if (s.p.cpu) {
          const m = cpuThink(s);
          if (m === 'up') up = true; else if (m === 'down') down = true;
          if (s.cpu.jumpAt >= 0 && time >= s.cpu.jumpAt) { jump = true; s.cpu.jumpAt = -1; }
        } else {
          up = humans[i].pressed.up; down = humans[i].pressed.down; jump = humans[i].pressed.a;
        }
        if (s.stun > 0) {
          s.stun -= h; up = down = jump = false;
          if (s.stun <= 0) { s.stun = 0; fx.reaction(s.p.id, null); }
        }
        if (s.sw >= 1 && (up || down)) {
          const to = s.lane + (up ? -1 : 1);
          if (to >= 0 && to < LANES) {
            s.fromLane = s.lane; s.lane = to; s.sw = 0; fx.sfx('throw', s.p.id);
            // cutting into an occupied lane bumps that runner back
            for (const r of S) {
              if (r === s || r.out || r.lane !== to || r.sw < 1 || Math.abs(r.d - s.d) >= BUMP_R) continue;
              r.d -= BUMP;
              fx.pop(r.p.id, 'BUMP!', headX(r), headY(r), PAL.white, JUICE.POP.small); fx.squash(r.p.id, 'land');
              fx.shake(JUICE.SHAKE.big); fx.sfx('hit', s.p.id);
            }
          }
        }
        if (s.sw < 1) s.sw = Math.min(1, s.sw + h / SWITCH_T);
        if (jump && s.y === 0) { s.vy = JUMP_V; fx.sfx('jump', s.p.id); fx.squash(s.p.id, 'jump'); }
        if (s.y > 0 || s.vy > 0) { s.y += s.vy * h; s.vy -= GRAV * h; if (s.y <= 0) { s.y = 0; s.vy = 0; fx.squash(s.p.id, 'land'); } }
        // changing lane costs a little pace, so routes differ and ties are rare
        if (s.stun <= 0) s.d += v * h * (s.sw < 1 ? 0.8 : 1);
        // collision with 429 walls
        const L = laneNow(s);
        for (const w of walls) {
          if (w.lane !== L || s.hits.has(w)) continue;
          if (s.d + 12 > w.x && s.d - 12 < w.x + WALL_W) {
            if (!w.tall && s.y > LOW_H) continue;
            s.hits.add(w);
            s.d = w.x - 13 - KNOCK; s.stun = STUN; s.cpu.jumpAt = -1;
            fx.reaction(s.p.id, 'stun'); fx.flash(s.p.id);
            fx.hitStop(JUICE.HITSTOP_MS.hit); fx.shake(JUICE.SHAKE.hit);
            fx.burst(headX(s) + 12, headY(s) + 40, w.tall ? TALL_COL : LOW_COL);
            fx.pop(s.p.id, '429!', headX(s), headY(s), PAL.red, JUICE.POP.big);
            fx.sfx('hit', s.p.id);
          }
        }
        // the throttle catches you: out (a spectator that keeps running at its edge)
        if (s.d - 12 <= wallX) {
          s.out = true; s.outAt = time; s.stun = 0; s.y = 0; s.vy = 0;
          fx.reaction(s.p.id, null); fx.flash(s.p.id);
          fx.hitStop(JUICE.HITSTOP_MS.ko); fx.shake(JUICE.SHAKE.ko);
          fx.pop(s.p.id, 'THROTTLED!', headX(s), headY(s), PAL.red, JUICE.POP.big);
          fx.burst(headX(s), headY(s) + 40, JUICE.PART.koColor, JUICE.PART.ko);
          fx.sfx('hit', s.p.id);
        }
        lead = Math.max(lead, s.d);
      });
      genUntil(lead + 1400);
      // forget walls far behind everyone
      const back = Math.min(...S.map((s) => s.d), wallX) - 200;
      for (let k = walls.length - 1; k >= 0; k--) if (walls[k].x < back) { for (const s of S) s.hits.delete(walls[k]); walls.splice(k, 1); }
      const live = alive();
      if (live.length === 0 || (n > 1 && live.length === 1)) { fl.finish(); return; }
      const best = Math.max(...live.map((s) => s.d));
      const top = live.filter((s) => s.d === best);
      fx.crown(top.length === 1 ? top[0].p.id : null);
    }

    const flow = createFlow(ctx, fx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; }); },
      // runners still in first (furthest first), then the caught ones (caught later first); then seat order
      result() {
        const key = (s) => (s.out ? -1e9 + s.outAt * 1000 : Math.floor(s.d));
        const order = S.map((s, i) => i).sort((a, b) => (key(S[b]) - key(S[a])) || a - b);
        const k0 = key(S[order[0]]);
        return { ranking: order.map((i) => players[i].id), winners: order.filter((i) => key(S[i]) === k0).map((i) => players[i].id) };
      },
    });

    // camera: centre of the runners still in, clamped so the leader keeps >= 220 px of road ahead
    function camera() {
      const live = alive();
      const set = live.length ? live : S;
      const centre = set.reduce((a, s) => a + s.d, 0) / set.length;
      const lead = Math.max(...set.map((s) => s.d));
      return Math.max(centre - PACK_X, lead - LEAD_MAX_X);
    }

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      const card = flow.carding;
      const cam = camera();
      fx.beginWorld(g);
      if (!drawBg(g, ctx.bg)) drawOlympus(g, t, 92, cam);
      // lanes: translucent dark bands with a marble kerb, so the sunny road art shows through (C2)
      for (let l = 0; l < LANES; l++) {
        const y = LANE_TOP + l * LANE_H;
        g.globalAlpha = l % 2 ? 0.55 : 0.45; rect(g, 0, y, 640, LANE_H, PAL.deep); g.globalAlpha = 1;
        rect(g, 0, y + 46, 640, 4, PAL.marbleDark);
        rect(g, 0, y + 46, 640, 1, PAL.marble);
        const off = -Math.floor(((cam % 40) + 40) % 40);
        for (let x = off; x < 640; x += 40) rect(g, x, y + 50, 20, 2, PAL.stoneHi);
      }
      // distance ticks every 500px
      for (let m = Math.ceil(cam / 500) * 500; m < cam + 660; m += 500) {
        const x = Math.round(m - cam);
        rect(g, x, LANE_TOP, 2, LANES * LANE_H, 'rgba(230,230,239,0.35)');
        text(g, `${Math.round(m / 10)}m`, x + 4, LANE_TOP + 10, { size: 8, mono: true, color: PAL.white, shadow: 1 });
      }
      for (const w of walls) {
        const x = Math.round(w.x - cam);
        if (x < -30 || x > 660) continue;
        drawWall(g, x, LANE_TOP + w.lane * LANE_H + 46, w.tall, t);
      }
      // the THROTTLE wall: a jagged magenta curtain from the left edge to wallX
      const wx = Math.round(wallX - cam);
      if (wx > 0) {
        g.globalAlpha = 0.7; rect(g, 0, LANE_TOP - 4, wx, LANES * LANE_H + 8, THR_COL); g.globalAlpha = 1;
        for (let y = LANE_TOP - 4; y < LANE_TOP + LANES * LANE_H + 4; y += 8) {
          const j = (Math.floor(t * 12) + y / 8) % 2 ? 4 : 0;
          rect(g, wx - 2 + j, y, 6, 8, PAL.red); rect(g, wx + 4 + j, y + 2, 2, 4, PAL.white);
        }
        if (wx > 40) for (let k = 0; k < 4; k++) text(g, 'THROTTLE', wx / 2, LANE_TOP + 30 + k * LANE_H, { size: 10, align: 'center', color: PAL.white });
      } else {
        const gap = Math.max(0, Math.round((camera() - wallX) / 10));
        panel(g, 4, LANE_TOP - 22, 92, 16, PAL.deep, THR_COL);
        text(g, `◄ THROTTLE ${gap}m`, 50, LANE_TOP - 10, { size: 8, align: 'center', color: PAL.white, shadow: 0 });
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
      if (!card) {
        for (const i of order) {
          const s = S[i], fy = fyOf(s);
          drawPlayer(g, s.p, sx[i], fy - s.y, s.anim, {
            fx, moving: s.stun <= 0 && s.y === 0 && flow.playing, air: s.y > 0, stunned: s.stun > 0, groundY: fy, alpha: s.out ? 0.6 : 1,
          });
        }
        // tags after every sprite, so a runner never hides another runner's tag
        const slot = tagSlots(S.map((s, i) => ({ x: sx[i], y: Math.round(fyOf(s) - s.y), h: JUICE.SPRITE })));
        for (const i of order) {
          const s = S[i], fy = fyOf(s);
          const [x, y] = slot(sx[i], fy - s.y - 52);
          tag(g, s.p, x, y);
          if (fx.leader === s.p.id) fx.drawCrown(g, y < 49 ? x + 17 : x, y < 49 ? y - 2 : y - 11);
          if (behind[i] && !s.out) text(g, '<', 8, fy - 20, { size: 14, color: seatCol(s.p) });
        }
      }
      fx.endWorld(g);
      fx.drawOverlay(g);
      if (!card) {
        const bw = Math.floor(624 / n);
        S.forEach((s, i) => {
          const bx = 8 + i * bw;
          panel(g, bx, 314, bw - 6, 40, PAL.deep, s.out ? PAL.marbleDark : seatCol(s.p));
          text(g, shortName(s.p, 11), bx + 8, 330, { size: 10, color: s.out ? PAL.marbleMid : PAL.text });
          text(g, s.out ? 'CAUGHT' : `${Math.floor(s.d / 10)}m`, bx + bw - 14, 347, { size: 14, mono: true, align: 'right', color: s.out ? PAL.red : PAL.white });
        });

      }
      drawHud(g, 'Rate Limit Dash', fx, flow, 'THROTTLE SPEEDS UP!');
      // hint right under the HUD (above P1's tag and crown), count on the empty road ahead of the pack
      drawCountdown(g, flow, 'A = jump orange 429   Up/Down = dodge red   Outrun the THROTTLE', 34, 490);
      drawFinish(g, fx, flow, players, S.map((s) => `P${seatOf(s.p) + 1}: ${s.out ? 'out' : Math.floor(s.d / 10) + 'm'}`).join('    '));
    }

    return { update: (dt) => flow.update(dt), draw, dispose() { walls.length = 0; } };
  },
};

function drawWall(g, x, fy, tall, t) {
  const h = tall ? TALL_H : LOW_H;
  const y = fy - h;
  const col = tall ? TALL_COL : LOW_COL;
  rect(g, x - 2, y - 2, WALL_W + 4, h + 4, PAL.deep);
  rect(g, x, y, WALL_W, h, col);
  rect(g, x, y, WALL_W, 2, PAL.white);
  for (let k = 6; k < h; k += 8) rect(g, x + 1, y + k, WALL_W - 2, 1, '#7A1E2E');
  const bob = Math.floor(t * 4) % 2;
  if (tall) {
    // "429" plate + a switch-lane ⇅ sign above
    rect(g, x - 6, y + 12, WALL_W + 12, 11, PAL.deep);
    text(g, '429', x + WALL_W / 2, y + 21, { size: 9, mono: true, align: 'center', color: PAL.white, shadow: 0 });
    const cx = x + WALL_W / 2, cy = y - 10 - bob;
    rect(g, cx - 8, cy - 7, 16, 15, PAL.deep);
    rect(g, cx - 5, cy - 5, 3, 1, PAL.white); rect(g, cx - 6, cy - 4, 5, 1, PAL.white); rect(g, cx - 4, cy - 3, 1, 8, PAL.white);
    rect(g, cx + 3, cy - 4, 1, 8, PAL.white); rect(g, cx + 1, cy + 3, 5, 1, PAL.white); rect(g, cx + 2, cy + 4, 3, 1, PAL.white);
  } else {
    text(g, '429', x + WALL_W / 2, y + 13, { size: 8, mono: true, align: 'center', color: PAL.deep, shadow: 0 });
    // jump ▲ above
    const cx = x + WALL_W / 2, cy = y - 8 - bob;
    for (let r = 0; r < 4; r++) rect(g, cx - r - 1, cy - 3 + r, 2 * r + 2, 1, PAL.white);
    rect(g, cx - 5, cy + 1, 10, 1, PAL.deep);
  }
}

// Token Rush (4way): everyone runs on ONE shared 560 px floor and catches falling tokens (A jumps).
// Gold token +1. Red "?!" hallucination token: you SPILL 25% of your tokens (min 2) as loose tokens anyone can grab
// for 1.5 s, and you are stunned 0.5 s. Bumping pushes rivals apart; landing on a rival's head stuns them.
// Last 5 s: golden tokens worth +3 rain down (spawn x1.5). Most tokens after 30 s wins.
// qa/fun/plan.md section 5: (1) shared field + collisions + stomp, (2) golden last 5 s, (3) spill instead of -2.
import {
  PAL, JUICE, makeJuice, createFlow, flowSec, rankBy, cpuDelay, text, rect, panel, drawPlayer, tag, shortName,
  drawOlympus, drawBg, drawCoin, drawHud, drawCountdown, drawFinish,
} from './lib-a/common.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

// Seat identity (D2) and seat colours (D3): label and colour by the select-screen seat
// (p.seat, falling back to p.index); P4 is pink, gold is kept for coins/stars/tokens only.
const SEAT_COL = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const seatOf = (p) => ((p && (p.seat ?? p.index)) || 0) % 4;
const seatCol = (p) => SEAT_COL[seatOf(p)];

const PLAY = 30;
const FLOOR = 312;          // feet y
const SKY = 34;             // spawn y
const FIELD_L = 40, FIELD_R = 600;   // one shared 560 px floor
const RUN = 165;            // px/s
const JUMP_V = 330, GRAV = 950;
const SPAWN_EVERY = 0.2;    // one token per 0.2 s (x0.8-1.2) on the shared floor
const RED_P = 0.24;
const BODY = 22;            // players closer than this are pushed apart
const PUSH = 120;           // px/s
const STUN = 0.5;
const SPILL = { frac: 0.25, min: 2, life: 1.5, hop: 0.45, dMin: 40, dMax: 80 };
const GOLDEN = { every: 0.5, value: 3, spawnBoost: 1.5 };

export default {
  id: 'token-rush',
  title: 'Token Rush',
  kind: '4way',
  rules: 'One shared floor: catch gold tokens (+1). A red ?! token makes you spill a quarter of your tokens for anyone to grab. Jump on a rival to stun them. Last 5 s: golden tokens are worth +3!',
  controls: 'Move: left/right. A: jump',
  durationSec: Math.ceil(flowSec(PLAY)),
  create(ctx) {
    const fx = makeJuice(ctx);           // the kit's one ctx.rng() call comes first
    const rng = ctx.rng;
    const players = ctx.players;
    const n = players.length;
    const startX = (i) => Math.round(FIELD_L + (FIELD_R - FIELD_L) * (i + 0.5) / n);
    const S = players.map((p, i) => ({
      p, x: startX(i), y: 0, vy: 0, vx: 0, face: 1, score: 0, stun: 0, anim: 0, lastUp: 0,
      cpu: { next: 0, targetX: startX(i), jumpAt: -1 },
    }));
    let spawnT = 0.2, goldT = 0, seq = 0;
    const tokens = []; // {id, x, y, vy, kind: 'gold'|'red'|'golden'|'loose', alive, fade, ...}
    let time = 0;

    const value = (t) => (t.kind === 'golden' ? GOLDEN.value : t.kind === 'red' ? 0 : 1);

    function spawn(kind, tempo) {
      const x = FIELD_L + 16 + rng() * (FIELD_R - FIELD_L - 32);
      const vy = (95 + rng() * 70 + time * 2.2) * tempo;
      tokens.push({ id: seq++, x, y: SKY, vy, kind, alive: true, fade: 0 });
    }

    function spill(s) {
      const k = Math.min(s.score, Math.max(SPILL.min, Math.floor(s.score * SPILL.frac)));
      s.score -= k;
      for (let j = 0; j < k; j++) {
        const dir = j % 2 ? 1 : -1;
        const d = dir * (SPILL.dMin + rng() * (SPILL.dMax - SPILL.dMin));
        const x1 = Math.max(FIELD_L + 8, Math.min(FIELD_R - 8, s.x + d));
        tokens.push({ id: seq++, kind: 'loose', x: s.x, x0: s.x, x1, y: FLOOR - 20, age: 0, alive: true, fade: 0, owner: s.p.id });
      }
      return k;
    }

    function cpuThink(s) {
      const c = s.cpu;
      if (time < c.next) return;
      c.next = time + cpuDelay(rng);
      const feet = FLOOR - s.y;
      let best = null, bestScore = -Infinity, danger = null;
      for (const t of tokens) {
        if (!t.alive) continue;
        if (t.kind === 'loose') {
          if (t.age < 0.15) continue;
          const need = Math.abs(t.x1 - s.x) / RUN;
          if (need < SPILL.life - t.age) { const sc = 1.2 - need; if (sc > bestScore) { bestScore = sc; best = { x: t.x1, tLand: need }; } }
          continue;
        }
        const tLand = (feet - 24 - t.y) / t.vy;
        if (tLand < -0.05) continue;
        if (t.kind === 'red') {
          if (Math.abs(t.x - s.x) < 30 && tLand < 0.9 && (!danger || tLand < danger.tLand)) danger = { t, tLand };
          continue;
        }
        const need = Math.abs(t.x - s.x) / RUN;
        if (need > tLand + 0.1) continue;
        const sc = value(t) * 1.5 - tLand;
        if (sc > bestScore) { bestScore = sc; best = { x: t.x, tLand }; }
      }
      if (rng() < 0.1) {
        c.targetX = FIELD_L + rng() * (FIELD_R - FIELD_L); // imperfection: wander
      } else if (danger && rng() < 0.85) {
        const away = danger.t.x < s.x ? 1 : -1;
        let tx = danger.t.x + away * 42;
        if (tx < FIELD_L + 4 || tx > FIELD_R - 4) tx = danger.t.x - away * 42;
        c.targetX = tx;
      } else if (best) {
        c.targetX = best.x;
        c.jumpAt = best.tLand > 0.15 && best.tLand < 0.45 && rng() < 0.35 ? time + 0.05 : -1;
      }
    }

    function catchBy(t, cands) {
      if (!cands.length) return null;
      cands.sort((a, b) => a.d - b.d);
      const tied = cands.filter((c) => c.d === cands[0].d);
      return tied.length === 1 ? tied[0].s : tied[Math.floor(rng() * tied.length)].s; // exact tie: seeded coin
    }

    function collect(s, t) {
      const v = value(t);
      s.score += v; s.lastUp = time;
      const head = FLOOR - s.y - 70;
      if (t.kind === 'golden') {
        fx.pop(s.p.id, `+${v}`, s.x, head, PAL.gold); fx.burst(t.x, t.y, PAL.gold, 14); fx.shake(JUICE.SHAKE.big);
        fx.sfx('bonus', s.p.id);
      } else {
        fx.pop(s.p.id, '+1', s.x, head); fx.burst(t.x, t.y, PAL.gold); fx.sfx('coin_one', s.p.id);
      }
    }

    function step(h, humans, fl) {
      time += h;
      const tempo = fl.tempo;
      const last5 = tempo > 1;
      spawnT -= h;
      if (spawnT <= 0) {
        spawnT += SPAWN_EVERY * (0.8 + rng() * 0.4) / (last5 ? GOLDEN.spawnBoost : 1);
        spawn(rng() < RED_P ? 'red' : 'gold', tempo);
      }
      if (last5) { goldT -= h; if (goldT <= 0) { goldT += GOLDEN.every; spawn('golden', tempo); } }
      // move
      S.forEach((s, i) => {
        let left = false, right = false, jump = false;
        if (s.p.cpu) {
          cpuThink(s);
          const d = s.cpu.targetX - s.x;
          if (d < -5) left = true; else if (d > 5) right = true;
          if (s.cpu.jumpAt >= 0 && time >= s.cpu.jumpAt) { jump = true; s.cpu.jumpAt = -1; }
        } else {
          const k = humans[i];
          left = k.down.left; right = k.down.right; jump = k.pressed.a;
        }
        if (s.stun > 0) { s.stun = Math.max(0, s.stun - h); left = right = jump = false; }
        s.vx = (right ? 1 : 0) - (left ? 1 : 0);
        if (s.vx) s.face = s.vx;
        s.x = Math.max(FIELD_L, Math.min(FIELD_R, s.x + s.vx * RUN * h));
        if (jump && s.y === 0) { s.vy = JUMP_V; fx.sfx('jump', s.p.id); fx.squash(s.p.id, 'jump'); }
        if (s.y > 0 || s.vy > 0) {
          s.y += s.vy * h; s.vy -= GRAV * h;
          if (s.y <= 0) { s.y = 0; s.vy = 0; fx.squash(s.p.id, 'land'); }
        }
        s.anim += h;
      });
      // bump + stomp (pairs in index order; symmetric push so the order never favours a seat)
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const A = S[a], B = S[b];
        const dx = B.x - A.x;
        if (Math.abs(dx) >= BODY) continue;
        const top = A.y > B.y ? A : B, low = top === A ? B : A;
        if (top.vy < 0 && top.y - low.y > 26 && top.y - low.y < 52 && Math.abs(dx) < 16 && low.stun <= 0) {
          low.stun = STUN; top.vy = JUMP_V * 0.7;
          fx.flash(low.p.id); fx.shake(JUICE.SHAKE.stun); fx.hitStop(JUICE.HITSTOP_MS.hit);
          fx.pop(low.p.id, 'STOMP!', low.x, FLOOR - top.y - 86, PAL.white, JUICE.POP.big); fx.sfx('hit', top.p.id);
          continue;
        }
        if (Math.abs(A.y - B.y) > 30) continue;
        const dir = dx >= 0 ? 1 : -1;
        A.x = Math.max(FIELD_L, Math.min(FIELD_R, A.x - dir * PUSH * h));
        B.x = Math.max(FIELD_L, Math.min(FIELD_R, B.x + dir * PUSH * h));
      }
      // tokens
      for (const t of tokens) {
        if (!t.alive) { t.fade += h; continue; }
        if (t.kind === 'loose') {
          t.age += h;
          const u = Math.min(1, t.age / SPILL.hop);
          t.x = t.x0 + (t.x1 - t.x0) * u;
          t.y = FLOOR - 8 - Math.sin(u * Math.PI) * 30 - (u < 1 ? 0 : 0);
          if (t.age >= SPILL.life) { t.alive = false; t.fade = 0; continue; }
          if (t.age < 0.15) continue;
        } else t.y += t.vy * h;
        const cands = [];
        for (const s of S) {
          const feet = FLOOR - s.y;
          const d = Math.abs(t.x - s.x);
          if (d < 17 && t.y > feet - 50 && t.y < feet + 2 && s.stun <= 0) cands.push({ s, d });
        }
        const s = catchBy(t, cands);
        if (s) {
          t.alive = false; t.fade = 0; t.caught = true;
          if (t.kind === 'red') {
            s.stun = STUN;
            const k = spill(s);
            fx.flash(s.p.id); fx.shake(JUICE.SHAKE.hit); fx.hitStop(JUICE.HITSTOP_MS.hit);
            fx.burst(t.x, t.y, JUICE.PART.koColor, 14);
            fx.pop(s.p.id, k ? `SPILL -${k}` : 'GLITCH!', s.x, FLOOR - s.y - 70, PAL.red, JUICE.POP.big);
            fx.sfx(k ? 'coin_lose' : 'hit', s.p.id);
          } else collect(s, t);
        } else if (t.kind !== 'loose' && t.y >= FLOOR) { t.alive = false; t.fade = 0; t.y = FLOOR; }
      }
      for (let k = tokens.length - 1; k >= 0; k--) if (!tokens[k].alive && tokens[k].fade > 0.35) tokens.splice(k, 1);
      const sc = S.map((s) => s.score), top = Math.max(...sc);
      fx.crown(top > 0 && sc.filter((v) => v === top).length === 1 ? S[sc.indexOf(top)].p.id : null);
    }

    const flow = createFlow(ctx, fx, PLAY, {
      step,
      idle(h) { S.forEach((s) => { s.anim += h; }); },
      // more tokens first; a tie goes to whoever reached that score earlier
      result() { return rankBy(players, (i) => S[i].score, (i) => -S[i].lastUp); },
    });

    function draw(g) {
      g.imageSmoothingEnabled = false;
      const t = flow.st.t;
      const card = flow.carding;
      fx.beginWorld(g);
      if (!drawBg(g, ctx.bg)) drawOlympus(g, t, 236);
      // shared floor: translucent band + dark outline so it reads on the bright agora art (C2)
      g.globalAlpha = 0.6; rect(g, FIELD_L - 12, FLOOR, FIELD_R - FIELD_L + 24, 12, PAL.deep); g.globalAlpha = 1;
      rect(g, FIELD_L - 12, FLOOR, FIELD_R - FIELD_L + 24, 2, PAL.marble);
      rect(g, FIELD_L - 12, FLOOR - 2, 2, 14, PAL.deep); rect(g, FIELD_R + 10, FLOOR - 2, 2, 14, PAL.deep);
      for (const tk of tokens) {
        if (!tk.alive && tk.caught) continue;
        if (!tk.alive) g.globalAlpha = Math.max(0, 1 - tk.fade / 0.35);
        else if (tk.kind === 'loose' && tk.age > SPILL.life - 0.4 && Math.floor(tk.age * 10) % 2) g.globalAlpha = 0.35;
        if (tk.kind === 'red') drawRed(g, tk.x, tk.y, t);
        else if (tk.kind === 'golden') drawGolden(g, tk.x, tk.y, t);
        else drawCoin(g, tk.x, tk.y, t + tk.x * 0.01);
        g.globalAlpha = 1;
      }
      if (!card) {
        S.forEach((s) => {
          drawPlayer(g, s.p, s.x, FLOOR - s.y, s.anim, { fx, moving: s.vx !== 0 && s.y === 0, air: s.y > 0, flip: s.face < 0, stunned: s.stun > 0, groundY: FLOOR });
        });
        const slot = tagSlots(S.map(s => ({ x: s.x, y: Math.round(FLOOR - s.y), h: JUICE.SPRITE })));
        S.forEach((s) => {
          const [x, y] = slot(s.x, FLOOR - s.y - 52);
          tag(g, s.p, x, y);
          if (fx.leader === s.p.id) fx.drawCrown(g, x, y - 11);
        });
      }
      fx.endWorld(g);
      fx.drawOverlay(g);
      if (!card) {
        // score strip (HUD stays navy)
        const bw = Math.floor(624 / n);
        S.forEach((s, i) => {
          const bx = 8 + i * bw;
          panel(g, bx, 326, bw - 6, 30, PAL.deep, seatCol(s.p));
          text(g, shortName(s.p, 11), bx + 8, 345, { size: 10, color: PAL.text });
          drawCoin(g, bx + bw - 52, 341, 0, 6);
          text(g, String(s.score), bx + bw - 14, 347, { size: 15, mono: true, align: 'right', color: PAL.white });
        });

      }
      drawHud(g, 'Token Rush', fx, flow, 'GOLDEN TOKENS +3!', PAL.gold);
      drawCountdown(g, flow, 'Catch gold!  Dodge red ?!  Stomp rivals with A', 82, 320, 146);
      drawFinish(g, fx, flow, players, S.map((s) => `P${seatOf(s.p) + 1}: ${s.score}`).join('    '));
    }

    return { update: (dt) => flow.update(dt), draw, dispose() { tokens.length = 0; } };
  },
};

// red hallucination: a spiky "?!" glitch star, nothing like the round gold coins
function drawRed(g, x, y, t) {
  const X = Math.round(x), Y = Math.round(y);
  const pulse = Math.floor(t * 8) % 2;
  const spike = (r, col) => {
    g.fillStyle = col;
    g.beginPath();
    for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + 0.2, rr = k % 2 ? r * 0.55 : r; g.lineTo(X + Math.cos(a) * rr, Y + Math.sin(a) * rr); }
    g.closePath(); g.fill();
  };
  spike(13 + pulse, PAL.deep);
  spike(11 + pulse, pulse ? '#F26D6D' : '#D94A5A');
  rect(g, X - 5, Y - 5, 3, 6, PAL.white); rect(g, X - 5, Y + 3, 3, 2, PAL.white); // ?
  rect(g, X - 7, Y - 6, 4, 2, PAL.white);
  rect(g, X + 2, Y - 6, 3, 7, PAL.white); rect(g, X + 2, Y + 3, 3, 3, PAL.white); // !
}

// golden token (+3): a bigger coin with a sparkle cross
function drawGolden(g, x, y, t) {
  drawCoin(g, x, y, t * 1.5, 10);
  const s = Math.floor(t * 10) % 2 ? 7 : 5;
  rect(g, x - 1, y - 10 - s, 2, s, '#FFF1B8'); rect(g, x - 1, y + 10, 2, s, '#FFF1B8');
  rect(g, x - 10 - s, y - 1, s, 2, '#FFF1B8'); rect(g, x + 10, y - 1, s, 2, '#FFF1B8');
  text(g, '+3', x, y - 16, { size: 9, align: 'center', color: PAL.gold, shadow: 1 });
}

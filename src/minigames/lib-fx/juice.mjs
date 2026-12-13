// Hermes Party minigame juice kit (qa/fun/plan.md section 4). Shared by every minigame.
//
// Numbers are logical 640x360 px and seconds of GAME time (dt already includes ctx.speed). All of them live in JUICE.
//
// API — const fx = createJuice(ctx, { enabled = true })
//   simDt = fx.update(dt)       call once per game update with the raw dt. Advances the flow clock (shake, flashes,
//                               banners, sfx throttle) and returns the dt the SIMULATION should use: 0 during hit-stop,
//                               x0.3 during winner slow-mo. Keep the game's own flow/time-limit clock on the RAW dt so
//                               durationSec (D5) still holds. Keep calling it during the finish card (confetti, hops).
//   fx.shake(amount)            add trauma (0..1). Use JUICE.SHAKE.{hit,stun,ko,bust,finish,big}.
//   fx.hitStop(ms)              freeze the sim for ms (JUICE.HITSTOP_MS.{hit 60, ko 90, wrong 40}); no stacking, total
//                               capped at 0.8 s per game, then skipped. Returns the ms actually granted.
//   fx.flash(playerId)          white silhouette for 2 updates, then a 0.5 s blink at 10 Hz.
//   fx.pop(playerId, text, x, y, color?, size?)  rising score pop; numeric pops ("+1", "-2") on the same player within
//                               0.25 s of RAW flow time (hit-stop/slow-mo do not stretch it) merge into one counter.
//                               color defaults to the seat colour.
//   fx.burst(x, y, color, n?)   n (default 6-10) 2x2 particles; elimination = burst(x, y, JUICE.PART.koColor, 20).
//   fx.squash(playerId, 'land'|'jump')
//   fx.sfx(name, playerId?)     ctx.sfx with an 80 ms throttle per (name, player); coin_one and coin_gain share pitch steps.
//   tempo = fx.last5(timeLeft)  call every update; returns 1.25 when timeLeft <= 5 else 1 (a RULE: use it in update even
//                               when juice is disabled). Starts the LAST 5! banner, ticks and timer pulse.
//   fx.crown(leaderId|null)     call every update for 4way/battle; switching leaders plays 'bonus' and pops the crown.
//   fx.slowmo()                 on the deciding event: 0.6 s at x0.3 + 2-update 25% white flash. Once per game.
//                               Finish the game when !fx.slowmoActive.
//   fx.reaction(playerId, 'win'|'lose'|'stun'|'ko'|null)
//   fx.finish(result)           starts the finish card: win/lose reactions, 40 seat confetti, +0.3 shake.
// Drawing (never calls ctx.rng, never changes game state):
//   fx.beginWorld(g) / fx.endWorld(g)   shake transform (integer px) around world drawing; draw the HUD after endWorld.
//   fx.drawSprite(g, player, x, feetY, {frame, flip, size, stars})  12-frame sprite with squash, flash and reaction.
//   fx.drawCrown(g, x, y)       7x5 gold crown (bottom-centre at x,y) for fx.leader.
//   fx.drawTimer(g, x, y, timeLeft)     pulsing timer panel, red at <= 5 s.
//   fx.drawOverlay(g)           particles + pops (shaken), slow-mo flash (not shaken). LAST 5! lives in the clock.
//   fx.drawFinishCard(g, result, players)  hold it for JUICE.CARD.hold s.
//
// Randomness: exactly ONE ctx.rng() call, at create (enabled or not), seeds the kit's private generator, so juice never
// shifts the game's rng stream after create. Nothing reads any rng in draw.

import { finishStage, finishBanner, shadow, strip } from './olympus.mjs';
import { POSE, pill, text as label, wings, polygon, gradient, rankMedal, drawSparkles, sweep } from '../../ui/draw.mjs';

// 이동 방향과 보폭은 시뮬레이션 값만 사용한다. 정지해도 마지막 시선은 유지한다.
export function poseFrame(s, t = s.t || 0) {
  if (s.frame != null) return s.frame;
  if (s.hurt || s.stunned || s.stars) return POSE.HURT;
  if (s.falling) return POSE.FALL;
  if (s.action) return POSE.ACTION;
  if (s.air) return POSE.JUMP;
  const back = s.north;
  if (!s.moving) return back ? POSE.BACK_IDLE : POSE.IDLE;
  const left = Math.floor(s.step ?? t * 8) % 2 === 0;
  if (back) return left ? POSE.BACK_L : POSE.BACK_R;
  return left ? POSE.WALK_L : POSE.WALK_R;
}

export const JUICE = Object.freeze({
  SPRITE: 50,
  SHAKE: Object.freeze({ decay: 1.6, maxPx: 6, hz: [30, 23], hit: 0.25, stun: 0.25, ko: 0.45, bust: 0.45, finish: 0.3, big: 0.15 }),
  HITSTOP_MS: Object.freeze({ hit: 60, ko: 90, wrong: 40 }),
  HITSTOP_BUDGET: 0.8,
  FLASH: Object.freeze({ frames: 2, color: '#FAFAFF', blinkSec: 0.5, blinkHz: 10 }),
  POP: Object.freeze({ rise: 24, life: 0.6, fade: 0.2, scaleFrom: 1.6, scaleSec: 0.10, small: 14, big: 18, merge: 0.25 }),
  PART: Object.freeze({ min: 6, max: 10, size: 2, vMin: 60, vMax: 140, gravity: 400, life: 0.4, cap: 120, ko: 20, koColor: '#F26D6D' }),
  SQUASH: Object.freeze({ land: Object.freeze([1.15, 0.85, 0.08]), jump: Object.freeze([0.9, 1.1, 0.06]) }),
  SFX: Object.freeze({ gap: 0.08, coinWindow: 0.6, coinMaxSemis: 12 }),
  LAST5: Object.freeze({ at: 5, banner: 0.8, pulse: 0.15, pulseScale: 1.25, tempo: 1.25, tick: 'tick' }),
  CROWN: Object.freeze({ w: 7, h: 5, pop: 1.4, popSec: 0.25, sfx: 'bonus' }),
  SLOWMO: Object.freeze({ scale: 0.3, sec: 0.6, flashFrames: 2, flashAlpha: 0.25 }),
  REACT: Object.freeze({ winHops: 3, winHop: 12, winPeriod: 0.35, loseSy: 0.85, loseDark: 0.35, sweatPx: 3,
    stunFlip: 0.12, koRise: 40, koSec: 0.7, koStep: 0.1 }),
  CARD: Object.freeze({ hold: 1.3, scale: 2, confetti: 40, confettiLife: 1.3, bannerSec: 0.3 }),
});

export const SEAT_COLORS = ['#8585F9', '#F26D6D', '#6DF2A4', '#F28DC8'];
const C = { deep: '#0D0D24', bg: '#191930', peri: '#8585F9', white: '#FAFAFF', red: '#F26D6D', gold: '#F5C542', sweat: '#9FD8FF' };
const FONT = '"Mona Sans","Helvetica Neue",Arial,sans-serif';
const CROWN_PX = ['1..1..1', '11.1.11', '1111111', '1111111', '1111111'];

export const seatOf = (p) => (p && (p.seat ?? p.index)) || 0;
export const seatColor = (p) => SEAT_COLORS[seatOf(p) % 4];

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function frameReady(img) {
  if (!img) return false;
  if (img.complete === undefined) return true; // non-DOM stand-ins (tests)
  return img.complete && img.naturalWidth > 0;
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const d = globalThis.document;
  if (d && d.createElement) { const c = d.createElement('canvas'); c.width = w; c.height = h; return c; }
  return null;
}

// Solid-colour silhouette of a sprite frame (cached; cosmetic only).
const silCache = new WeakMap();
function silhouette(img, color) {
  if (!img || typeof img !== 'object') return null;
  let m = silCache.get(img);
  if (!m) { m = new Map(); silCache.set(img, m); }
  if (m.has(color)) return m.get(color);
  const w = img.naturalWidth || img.width || 100, h = img.naturalHeight || img.height || 100;
  const c = makeCanvas(w, h);
  let out = null;
  if (c) {
    const x = c.getContext('2d');
    if (x) {
      x.drawImage(img, 0, 0, w, h);
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = color; x.fillRect(0, 0, w, h);
      out = c;
    }
  }
  m.set(color, out);
  return out;
}

/**
 * Seat-colour outline behind a sprite (khope: characters must stay separable). Draw it right BEFORE the sprite with
 * the same transform and rect. Outer ring `r` px in `color`, 1 px navy rim inside. Draw-only; no-op without a canvas.
 */
export function outlineSprite(g, img, x, y, w, h, color, r = 2) {
  const ring = (c, d) => {
    const s = silhouette(img, c);
    if (!s) return;
    for (const [ox, oy] of [[-d, 0], [d, 0], [0, -d], [0, d], [-d, -d], [d, -d], [-d, d], [d, d]]) g.drawImage(s, x + ox, y + oy, w, h);
  };
  ring(color, r + 1);
  ring(C.deep, 1);
}

function text(g, s, x, y, size, color, align = 'center') {
  g.font = `bold ${Math.round(size)}px ${FONT}`;
  g.textAlign = align; g.textBaseline = 'middle';
  const sh = Math.max(1, Math.round(size / 10));
  g.fillStyle = C.deep; g.fillText(s, Math.round(x) + sh, Math.round(y) + sh);
  g.fillStyle = color; g.fillText(s, Math.round(x), Math.round(y));
}
function rect(g, x, y, w, h, color) { g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

function easeOutBack(u) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2; }
const NUM = /^[+-]?\d+$/;

// 타이머 외곽은 항상 80 × 26 안에 둔다. 점수판이 붙는 마지막 5초도 숫자와 안쪽 테두리만 뛴다.
function medallion(g, x, y, left, t, scale, message) {
  const hot = left <= JUICE.LAST5.at, pulse = 0.5 + 0.5 * Math.cos(t * 12);
  const rim = hot ? '#FFCF5B' : '#CBCBFF', ink = hot ? '#8C1D39' : '#272566';
  const cx = message ? x + 24 : x;
  g.save();
  if (message) {
    pill(g, x - 40, y - 10, 76, 20, { border: rim, top: ink, bottom: C.deep });
    label(g, message, x - 16, y + 1, { size: 10, weight: 900, base: 'middle', align: 'center', color: C.white, maxWidth: 41 });
  }
  if (!message) for (const s of [-1, 1]) {
    // 맞물린 월계수 잎과 가지. 시간을 강조해도 외곽 크기는 고정한다.
    const point = (u, v) => [x + s * u, y + v];
    polygon(g, [point(11, 9), point(25, 5), point(35, -4), point(27, 6), point(12, 11)], rim);
    for (let i = 0; i < 3; i++) {
      const u = 16 + 6 * i, v = 9 - i * i * 1.8;
      polygon(g, [point(u, v), point(u - 1, v - 5), point(u + 2, v - 9), point(u + 3, v - 4)], rim);
      polygon(g, [point(u, v), point(u + 5, v - 1), point(u + 9, v), point(u + 4, v + 2)], C.white);
    }
    polygon(g, [point(31, -1), point(33, -7), point(39, -11), point(37, -5)], rim);
  }
  pill(g, cx - 16, y - 12, 32, 24, { border: rim, lineWidth: 2, top: hot ? '#C02B3F' : '#5554B5', bottom: C.deep });
  if (hot && g.arc && g.beginPath && g.stroke) {
    const start = -Math.PI / 2;
    g.beginPath(); g.arc(cx, y, 10.5, start, start + Math.PI * 2 * Math.max(0, left) / JUICE.LAST5.at);
    g.strokeStyle = pulse > 0.5 ? '#FFF1A0' : '#FF684E';
    g.lineWidth = 1.5 + pulse; g.stroke();
  }
  label(g, String(Math.max(0, Math.ceil(left - 1e-9))), cx, y + 1, { size: Math.round((hot ? 14 : 16) * scale),
    weight: 900, align: 'center', base: 'middle', color: hot ? '#FFF4BA' : C.white, shadow: null, maxWidth: 21 });
  g.restore();
}

function winnerCrest(g, x, y, t) {
  g.save(); g.translate(x, y);
  wings(g, 0, 1, 19, 38, C.gold);
  polygon(g, [[-17, 8], [-21, -10], [-9, -3], [0, -16], [9, -3], [21, -10], [17, 8]],
    gradient(g, 0, -14, 0, 9, '#FFFFCC', C.gold, '#E17915'));
  g.lineWidth = 2; g.strokeStyle = '#FFF6A9'; g.stroke?.();
  if (g.clip) { g.save(); g.clip(); sweep(g, -22, -16, 44, 25, t, 1.1); g.restore(); }
  polygon(g, [[0, -7], [5, 0], [0, 6], [-5, 0]], '#CB2655');
  rect(g, -17, 8, 34, 3, '#FFF7BA');
  g.restore();
}

export function createJuice(ctx, opts = {}) {
  const enabled = opts.enabled !== false;
  const W = ctx.width || 640, H = ctx.height || 360;
  const rnd = mulberry32(Math.floor(ctx.rng() * 4294967296)); // the kit's only ctx.rng() call
  const TAU = Math.PI * 2;
  const ph = [rnd() * TAU, rnd() * TAU, rnd() * TAU, rnd() * TAU];
  const byId = new Map((ctx.players || []).map((p) => [p.id, p]));

  let t = 0, frame = 0;
  let trauma = 0, ox = 0, oy = 0;
  let stopLeft = 0, stopUsed = 0;
  let slowLeft = 0, slowUsed = false, screenFlash = 0;
  const flashes = new Map();   // id -> {frames, t0}
  const squashes = new Map();  // id -> {sx, sy, until}
  const reactions = new Map(); // id -> {kind, t0, dir}
  const particles = [];        // {x,y,vx,vy,age,life,color,confetti}
  const pops = [];             // {id,text,value,x,y,color,size,age}
  const lastSfx = new Map(), coin = new Map();
  const l5 = { on: false, bannerT: -1, sec: 0, pulseT: -1 };
  let leader = null, lastLeader = null, crownPopT = -1;
  let finishT = -1, playing = false;

  const noise = (a, b) => 0.5 * (Math.sin(TAU * JUICE.SHAKE.hz[0] * t + a) + Math.sin(TAU * JUICE.SHAKE.hz[1] * t + b));
  const sfxOut = (name, o) => { if (ctx.sfx) { if (o) ctx.sfx(name, o); else ctx.sfx(name); } };

  function spawn(x, y, color, n, life, confetti) {
    const P = JUICE.PART;
    for (let i = 0; i < n; i++) {
      const a = confetti ? -Math.PI * (0.15 + 0.7 * rnd()) : rnd() * TAU;
      const v = P.vMin + rnd() * (P.vMax - P.vMin);
      const col = Array.isArray(color) ? color[i % color.length] : color;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life, color: col, confetti });
    }
    while (particles.length > P.cap) particles.shift();
  }

  const fx = {
    enabled,
    get t() { return t; },
    get offset() { return { x: ox, y: oy }; },
    get trauma() { return trauma; },
    get hitStopUsed() { return stopUsed; },
    get hitStopActive() { return stopLeft > 0; },
    get slowmoActive() { return slowLeft > 0; },
    get particleCount() { return particles.length; },
    get pops() { return pops.map((p) => ({ id: p.id, text: p.text, size: p.size, age: p.age })); },
    get leader() { return leader; },
    get timerScale() {
      const u = l5.pulseT < 0 ? 1 : (t - l5.pulseT) / JUICE.LAST5.pulse;
      if (u >= 1 || u < 0) return 1;
      return 1 + (JUICE.LAST5.pulseScale - 1) * (1 - Math.abs(2 * u - 1));
    },

    update(dt) {
      dt = Math.max(0, Number(dt) || 0);
      t += dt; frame++;
      trauma = Math.max(0, trauma - JUICE.SHAKE.decay * dt);
      const amp = JUICE.SHAKE.maxPx * trauma * trauma;
      ox = Math.round(amp * noise(ph[0], ph[1])) || 0;
      oy = Math.round(amp * noise(ph[2], ph[3])) || 0;
      for (const f of flashes.values()) if (f.frames > 0) { f.frames--; if (f.frames === 0) f.t0 = t; }
      if (screenFlash > 0) screenFlash--;
      if (!enabled) return dt;

      let sim = dt;
      if (stopLeft > 0) { const used = Math.min(stopLeft, sim); stopLeft -= used; sim -= used; }
      if (slowLeft > 0) {
        // the slow-mo window only advances on time that is not frozen by hit-stop, so how dt is split into
        // frames never changes the total sim time (hitStop(90)+slowmo(): update(1) == update(.09)+update(.51)+update(.4))
        const inSlow = Math.min(slowLeft, sim);
        slowLeft -= inSlow;
        sim -= inSlow * (1 - JUICE.SLOWMO.scale);
      }
      // cosmetic motion follows sim time (freezes in hit-stop, slows in slow-mo)
      const g = JUICE.PART.gravity;
      for (const p of particles) { p.age += sim; p.vy += g * sim; p.x += p.vx * sim; p.y += p.vy * sim; }
      for (let i = particles.length - 1; i >= 0; i--) if (particles[i].age >= particles[i].life) particles.splice(i, 1);
      for (const p of pops) p.age += sim;
      for (let i = pops.length - 1; i >= 0; i--) if (pops[i].age >= JUICE.POP.life) pops.splice(i, 1);
      return sim;
    },

    shake(amount) { if (enabled) trauma = Math.min(1, trauma + Math.max(0, Number(amount) || 0)); },

    hitStop(ms) {
      if (!enabled) return 0;
      const want = Math.max(0, Number(ms) || 0) / 1000;
      const grant = Math.min(Math.max(0, want - stopLeft), JUICE.HITSTOP_BUDGET - stopUsed);
      if (grant <= 1e-12) return 0;
      stopUsed += grant; stopLeft += grant;
      return grant * 1000;
    },

    flash(id) { if (enabled) flashes.set(id, { frames: JUICE.FLASH.frames, t0: t }); },

    pop(id, str, x, y, color, size) {
      if (!enabled) return;
      const s = String(str);
      const P = JUICE.POP;
      const sized = (v) => size || (Math.abs(v) >= 3 ? P.big : P.small);
      if (NUM.test(s)) {
        const v = parseInt(s, 10);
        // merge window is measured on the raw flow clock t (not p.age, which freezes in hit-stop / slows in slow-mo)
        const m = pops.find((p) => p.id === id && p.value !== null && t - p.mergeT < P.merge);
        if (m) {
          m.value += v; m.text = (m.value > 0 ? '+' : '') + m.value; m.size = sized(m.value); m.age = 0; m.mergeT = t;
          return;
        }
        pops.push({ id, text: s, value: v, x, y, color: color || seatColor(byId.get(id)), size: sized(v), age: 0, mergeT: t });
        return;
      }
      pops.push({ id, text: s, value: null, x, y, color: color || seatColor(byId.get(id)), size: size || P.small, age: 0 });
    },

    burst(x, y, color = C.white, n) {
      if (!enabled) return;
      const P = JUICE.PART;
      spawn(x, y, color, n ?? (P.min + Math.floor(rnd() * (P.max - P.min + 1))), P.life, false);
    },

    squash(id, kind) {
      const q = JUICE.SQUASH[kind];
      if (enabled && q) squashes.set(id, { sx: q[0], sy: q[1], until: t + q[2] });
    },

    sfx(name, id) {
      const k = name + '|' + (id ?? '*');
      if (enabled) {
        const last = lastSfx.get(k);
        if (last !== undefined && t - last < JUICE.SFX.gap - 1e-9) return false;
        lastSfx.set(k, t);
      }
      if (enabled && (name === 'coin_one' || name === 'coin_gain')) {
        const c = coin.get(id ?? '*');
        const n = c && t - c.t <= JUICE.SFX.coinWindow ? Math.min(JUICE.SFX.coinMaxSemis, c.n + 1) : 0;
        coin.set(id ?? '*', { t, n });
        sfxOut(name, { rate: 2 ** (n / 12) });
      } else sfxOut(name);
      return true;
    },

    last5(timeLeft) {
      playing = true;
      const L = JUICE.LAST5;
      const on = timeLeft <= L.at;
      if (enabled && on && timeLeft > 0) {
        if (!l5.on) { l5.on = true; l5.bannerT = t; }
        const whole = Math.ceil(timeLeft - 1e-9);
        if (whole >= 1 && whole !== l5.sec) { l5.sec = whole; l5.pulseT = t; fx.sfx(L.tick, 'last5'); }
      }
      return on ? L.tempo : 1;
    },

    crown(id) {
      if (id == null) { leader = null; return; }
      if (id !== leader) {
        if (enabled && lastLeader != null && lastLeader !== id) { fx.sfx(JUICE.CROWN.sfx, 'crown'); crownPopT = t; }
        leader = id; lastLeader = id;
      }
    },

    slowmo() {
      if (!enabled || slowUsed) return false;
      slowUsed = true; slowLeft = JUICE.SLOWMO.sec; screenFlash = JUICE.SLOWMO.flashFrames;
      return true;
    },

    reaction(id, kind) {
      if (!kind) { reactions.delete(id); return; }
      reactions.set(id, { kind, t0: t, dir: rnd() < 0.5 ? -1 : 1 });
    },

    finish(result) {
      finishT = t;
      const winners = new Set((result && result.winners) || []);
      for (const p of ctx.players || []) fx.reaction(p.id, winners.has(p.id) ? 'win' : 'lose');
      fx.shake(JUICE.SHAKE.finish);
      if (enabled) {
        const ws = (ctx.players || []).filter((p) => winners.has(p.id));
        const cols = (ws.length ? ws : ctx.players || []).map(seatColor);
        spawn(W / 2, H * 0.55, cols.length ? cols : [C.peri], JUICE.CARD.confetti, JUICE.CARD.confettiLife, true);
      }
    },

    // ---------- drawing: reads state only ----------
    beginWorld(g) { g.save(); g.translate(ox, oy); },
    endWorld(g) { g.restore(); },

    drawSprite(g, p, x, feetY, o = {}) {
      const R = JUICE.REACT;
      const S = o.size || JUICE.SPRITE;
      let fi = poseFrame(o), flip = !!o.flip, sx = 1, sy = 1, dx = 0, dy = 0, rot = 0, dark = 0, sweat = false, stars = !!o.stars;
      const r = reactions.get(p.id);
      const rt = r ? t - r.t0 : 0;
      if (r) {
        if (r.kind === 'win') {
          fi = POSE.CHEER;
          if (rt < R.winHops * R.winPeriod) dy = -Math.round(R.winHop * Math.abs(Math.sin(Math.PI * rt / R.winPeriod)));
        } else if (r.kind === 'lose') {
          fi = POSE.SULK; sy *= R.loseSy; dark = R.loseDark; sweat = true;
        } else if (r.kind === 'stun') {
          fi = POSE.HURT;
          if (Math.floor(rt / R.stunFlip) % 2 === 1) flip = !flip;
          stars = true;
        } else if (r.kind === 'ko') {
          if (rt >= R.koSec) return;
          const u = rt / R.koSec;
          const D = H + S + 10 - feetY;              // fall distance to be off-screen at u = 1
          const pk = 1 / (1 + Math.sqrt(Math.max(0, D + R.koRise) / R.koRise));
          const K = R.koRise / (pk * pk);
          dy = Math.round(-R.koRise + K * (u - pk) ** 2);
          dx = Math.round(r.dir * 30 * u);
          rot = (Math.floor(rt / R.koStep) % 4) * (Math.PI / 2) * r.dir;
          fi = u < pk ? POSE.HURT : POSE.FALL;
        }
      }
      const q = squashes.get(p.id);
      if (q && t < q.until) { sx *= q.sx; sy *= q.sy; }
      const f = flashes.get(p.id);
      const white = !!(f && f.frames > 0);
      if (f && !white) {
        const bt = t - f.t0;
        if (bt < JUICE.FLASH.blinkSec && Math.floor(bt * JUICE.FLASH.blinkHz * 2) % 2 === 1) return;
      }
      const frames = p.frames || [];
      const img = frameReady(frames[fi]) ? frames[fi] : frames[POSE.IDLE];
      const X = Math.round(x + dx), Y = Math.round(feetY + dy);
      const w = Math.round(S * sx), h = Math.round(S * sy);
      const hw = Math.round(w / 2), hh = Math.round(h / 2);
      g.save();
      g.translate(X, Y - hh);
      if (rot) g.rotate(rot);
      if (flip) g.scale(-1, 1);
      if (frameReady(img)) {
        g.imageSmoothingEnabled = false;
        if (o.outline !== false && !white) outlineSprite(g, img, -hw, -hh, w, h, seatColor(p), 2);
        g.drawImage(img, -hw, -hh, w, h);
        const ov = white ? silhouette(img, JUICE.FLASH.color) : dark ? silhouette(img, '#000000') : null;
        if (ov) {
          const a = g.globalAlpha;
          if (!white) g.globalAlpha = a * dark;
          g.drawImage(ov, -hw, -hh, w, h);
          g.globalAlpha = a;
        }
      } else {
        rect(g, -Math.round(w * 0.2), -hh + Math.round(h * 0.2), Math.round(w * 0.4), Math.round(h * 0.8), white ? C.white : seatColor(p));
      }
      g.restore();
      if (sweat) {
        const k = Math.floor(rt * 8) % 4;
        rect(g, X + Math.round(w * 0.28), Y - h + 6 + k, 2, R.sweatPx, C.sweat);
        rect(g, X + Math.round(w * 0.28) + 2, Y - h + 7 + k, 1, R.sweatPx - 1, C.sweat);
      }
      if (stars) {
        for (let k = 0; k < 3; k++) {
          const a = t * 6 + k * 2.094;
          rect(g, X + Math.cos(a) * 14 - 2, Y - h + 2 + Math.sin(a) * 4 - 2, 4, 4, k === 1 ? C.white : C.peri);
        }
      }
    },

    drawCrown(g, x, y) {
      if (leader == null) return;
      const u = crownPopT < 0 ? 1 : (t - crownPopT) / JUICE.CROWN.popSec;
      const s = u >= 0 && u < 1 ? JUICE.CROWN.pop - (JUICE.CROWN.pop - 1) * u : 1;
      g.save();
      g.translate(Math.round(x), Math.round(y));
      if (s !== 1) g.scale(s, s);
      g.fillStyle = C.gold;
      const w = JUICE.CROWN.w, h = JUICE.CROWN.h;
      for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (CROWN_PX[r][c] === '1') g.fillRect(c - Math.floor(w / 2), r - h, 1, 1);
      g.restore();
    },

    drawTimer(g, x, y, timeLeft) {
      const last = l5.on && t - l5.bannerT < JUICE.LAST5.banner;
      // 공용 4인전 상단 띠의 중앙 여백만 사용한다. 각 팀전은 양옆에 고유 게이지가 있다.
      const header = x === W / 2 && y === 14 && ctx.drawHead;
      if (header) {
        g.save(); g.imageSmoothingEnabled = false;
        const leftCount = Math.ceil(ctx.players.length / 2);
        ctx.players.forEach((p, i) => {
          const side = i < leftCount ? -1 : 1;
          const slot = side < 0 ? leftCount - 1 - i : i - leftCount;
          const u = x + side * (62 + slot * 41);
          const color = seatColor(p);
          pill(g, u - 18, y - 10, 36, 20, { border: color, fill: C.deep, gloss: false });
          ctx.drawHead(g, p.id, u - 15, y - 8, 16);
          label(g, String(seatOf(p) + 1), u + 9, y + 1, { size: 12, color, weight: 900, align: 'center', base: 'middle' });
          if (leader === p.id) fx.drawCrown(g, u + 10, y - 5);
        });
        g.restore();
      }
      medallion(g, x, y, timeLeft, t, fx.timerScale, last ? 'LAST 5!' : header && !playing ? 'READY' : '');
    },

    drawOverlay(g) {
      g.save();
      g.translate(ox, oy);
      const ps = JUICE.PART.size;
      for (const p of particles) if (!p.confetti) rect(g, p.x - 1, p.y - 1, ps, ps, p.color);
      const P = JUICE.POP;
      // Pack simultaneous labels without changing the event origins, merge window or lifetimes.
      const rows = [];
      for (const p of pops) {
        const u = Math.min(1, p.age / P.life);
        const sc = p.age < P.scaleSec ? P.scaleFrom + (1 - P.scaleFrom) * easeOutBack(p.age / P.scaleSec) : 1;
        const a = p.age > P.life - P.fade ? Math.max(0, (P.life - p.age) / P.fade) : 1;
        const prev = g.globalAlpha;
        g.globalAlpha = prev * a;
        g.save();
        g.font = `bold ${Math.round(p.size)}px ${FONT}`;
        const width = g.measureText?.(p.text)?.width || p.size * 0.65 * p.text.length;
        const hw = Math.ceil(width * sc / 2) + 3, hh = Math.ceil(p.size * sc / 2) + 2;
        const x = Math.round(Math.max(hw + 6, Math.min(W - hw - 6, p.x)));
        const top = 33 + hh, base = Math.max(top, Math.round(p.y - P.rise * u));
        let y = base;
        for (const r of rows) {
          if (Math.abs(r.x - x) < hw + r.hw && Math.abs(r.y - y) < hh + r.hh) y = r.y - hh - r.hh;
        }
        if (y < top) {
          y = base;
          for (const r of rows.slice().reverse()) {
            if (Math.abs(r.x - x) < hw + r.hw && Math.abs(r.y - y) < hh + r.hh) y = r.y + hh + r.hh;
          }
        }
        rows.push({ x, y, hw, hh });
        rows.sort((a, b) => b.y - a.y);
        g.translate(x, y);
        g.scale(sc, sc);
        text(g, p.text, 0, 0, p.size, p.color);
        g.restore();
        g.globalAlpha = prev;
      }
      g.restore();

      if (screenFlash > 0) {
        const prev = g.globalAlpha;
        g.globalAlpha = prev * JUICE.SLOWMO.flashAlpha;
        rect(g, 0, 0, W, H, C.white);
        g.globalAlpha = prev;
      }
    },

    drawFinishCard(g, result, players = ctx.players || [], summary = '') {
      const ct = finishT < 0 ? 0 : t - finishT;
      const win = new Set((result && result.winners) || []);
      const pid = new Map(players.map((p) => [p.id, p]));
      const ws = players.filter((p) => win.has(p.id));
      const order = ((result && result.ranking) || players.map((p) => p.id)).filter((id) => !win.has(id) && pid.has(id));
      const big = JUICE.SPRITE * JUICE.CARD.scale;
      finishStage(g, W / 2, H / 2, ct, ws.length);
      for (const p of particles) if (p.confetti) {
        const side = p.vx < 0 ? -1 : 1;
        const x = p.x + side * (32 + ws.length * 53), y = p.y - 74;
        rect(g, x, y, 2 + 3 * Math.abs(Math.cos(ct * 14 + p.vx)), 3, p.color);
      }
      const crestY = 99 - Math.round(2 * Math.sin(ct * 6));
      if (ws.length && ct >= JUICE.CARD.bannerSec) {
        winnerCrest(g, W / 2, crestY, ct);
        drawSparkles(g, ct, { x: W / 2 - 76, y: 78, w: 152, h: 42 }, { count: 15, speed: 14 });
      }
      ws.forEach((p, i) => {
        const x = W / 2 + (i - (ws.length - 1) / 2) * 118;
        shadow(g, x, 233, 60);
        fx.drawSprite(g, p, x, 233, { size: big });
        pill(g, x - 56, 241, 112, 25, { border: seatColor(p), lineWidth: 2 });
        rankMedal(g, 1, x - 36, 253, 29);
        label(g, String(p.name || p.id), x + 15, 254, { align: 'center', base: 'middle', size: 13, color: C.white, maxWidth: 68 });
      });
      if (ws.length) {
        wings(g, W / 2, 281, 36, 25);
        text(g, ws.length === 1 ? 'WINS!' : 'WIN!', W / 2, 281, 18, C.white);
      }
      order.forEach((id, i) => {
        const p = pid.get(id), x = W / 2 + (i - (order.length - 1) / 2) * 118;
        shadow(g, x, 335, 36);
        fx.drawSprite(g, p, x, 335, { size: JUICE.SPRITE });
        pill(g, x - 55, 336, 110, 21, { border: seatColor(p) });
        rankMedal(g, ws.length + i + 1, x - 36, 346, 25);
        label(g, String(p.name || id), x + 15, 347, { align: 'center', base: 'middle', size: 11, color: C.white, maxWidth: 67 });
      });
      const k = Math.min(1, ct / JUICE.CARD.bannerSec);
      finishBanner(g, W / 2, k);
      if (k === 1 && summary) {
        const w = Math.max(200, Math.min(520, 44 + summary.length * 8));
        strip(g, [{ s: summary }], { x: (W - w) / 2, y: 50, w, lineH: 18 });
      }
    },
  };
  return fx;
}

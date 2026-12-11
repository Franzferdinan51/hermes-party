// all-reduce (2v2, plan section 6 N4): each team climbs its own GPU-rack tower (12 steps). Every step shows one key:
// UP (climb) or LEFT/RIGHT (rotate the rack to swing a NaN bolt away). Both teammates must press the SAME key within
// a 0.25 s sync window to act. A mismatch (different keys, wrong key, or the window running out) slides the team down
// 1 step. First team to the top wins; at time-up the higher tower wins.
//
// CPU: presses the step key 0.25-0.45 s after the step is ready (10% wrong key). With a human partner it waits longer,
// shows its key in a bubble 0.3 s ahead, and follows the human's key 80% of the time.
// All rules run on the RAW flow clock in 1/60 s sub-steps; the juice kit is cosmetic except the last-5 s tempo x1.25
// (climb cooldown shrinks). draw() reads state only and never touches ctx.rng.
import {
  createJuice, JUICE, seatColor, PAL, tools, splitPairs, makeFlow, text, rect, panel, arrow, shadow, tag, keycap,
  drawBackdrop, drawBg, drawFloor, drawFlow, seatLabel,
} from './lib-new-b/common.mjs';

const PLAY = 29, TOP = 12, WINDOW = 0.25, CLIMB = 0.5, LOCK = 0.5, SUB = 1 / 60;
const CPU = { min: 0.25, max: 0.45, wrong: 0.10, withHumanMin: 0.7, withHumanMax: 1.0, follow: 0.8, followMin: 0.08, followMax: 0.18, bubble: 0.3 };
const BOLT = 0.3; // share of steps (after the first) that are NaN bolts
const KEYS = ['up', 'left', 'right'];
const BASE_Y = 318, STEP_H = 21, RACK_W = 84, SPR = 40;
const DESYNC_T = 0.8; // s the offender's tag stays red after a slip (cosmetic; R-B3)

// Test/preview hook: the key the given player's team must press now (null when not ready).
export function STEP_KEY(game, index) { return game.stepKey ? game.stepKey(index) : null; }

export default {
  id: 'all-reduce',
  title: 'All-Reduce',
  kind: '2v2',
  rules: 'Climb your GPU rack: you and your partner must press the SAME key within 0.25 s. Out of sync = slide down. First to the top wins.',
  controls: 'Press the shown key (UP / LEFT / RIGHT) together with your partner.',
  durationSec: 35, // 3 s countdown + 29 s play + 0.6 s slow-mo + 1.3 s finish card = 33.9 s (+ one speed-8 frame) (D5)
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = createJuice(ctx, { enabled: ctx.juice !== false });
    const R = tools(ctx);
    const flow = makeFlow(ctx, fx, PLAY);
    // one shared key sequence so both teams face the same tower
    const seq = ['up'];
    for (let i = 1; i < TOP; i++) seq.push(R.chance(BOLT) ? (R.chance(0.5) ? 'left' : 'right') : 'up');

    const teams = splitPairs(ctx.players).map((ps, ti) => {
      const members = ps.slice().sort((a, b) => a.index - b.index).map((p) => ({
        p, pressAt: 0, key: null, pressed: false, follow: null, bubbleKey: null, bubbleT: 0, syncs: 0, slips: 0, desyncT: 0,
      }));
      return {
        ti, label: (ps[0] && ps[0].team) || (ti ? 'B' : 'A'), members,
        cx: ti === 0 ? 196 : W - 196,
        step: 0, cool: 0, lock: 0, ready: false, el: 0, win: null,
        syncs: 0, slides: 0, msg: '', msgT: 0, slideT: 0, swingT: 0, swingDir: 0,
      };
    });
    const teamOf = new Map();
    for (const tm of teams) for (const m of tm.members) teamOf.set(m.p.index, { tm, m });
    let tempo = 1, decided = false, anim = 0;
    const humanKeys = new Map();

    const partnerOf = (tm, m) => tm.members.find((x) => x !== m) || null;

    function readyUp(tm) {
      tm.ready = true; tm.el = 0; tm.win = null;
      const want = seq[tm.step];
      for (const m of tm.members) {
        m.pressed = false; m.follow = null; m.key = null;
        if (!m.p.cpu) continue;
        const mate = partnerOf(tm, m);
        const withHuman = mate && !mate.p.cpu;
        m.pressAt = withHuman ? R.range(CPU.withHumanMin, CPU.withHumanMax) : R.range(CPU.min, CPU.max);
        m.key = R.chance(CPU.wrong) ? R.pick(KEYS.filter((k) => k !== want)) : want;
      }
    }

    function act(tm, key) {
      const x = tm.cx, y = BASE_Y - tm.step * STEP_H;
      tm.win = null; tm.ready = false;
      for (const m of tm.members) m.bubbleT = 0;
      if (key === seq[tm.step]) {
        const bolt = key !== 'up';
        tm.step++; tm.syncs++;
        for (const m of tm.members) { m.syncs++; fx.squash(m.p.id, 'jump'); }
        tm.cool = CLIMB / tempo;
        fx.pop(tm.members[0].p.id, bolt ? 'NaN CLEARED' : 'SYNC +1', x, y - 70, PAL.green, bolt ? 14 : 14);
        if (bolt) {
          tm.swingT = 0.35; tm.swingDir = key === 'left' ? -1 : 1;
          fx.burst(x + tm.swingDir * (RACK_W / 2 + 10), y - STEP_H, PAL.red, 10);
          fx.shake(JUICE.SHAKE.big); fx.sfx('whoosh', tm.label);
        } else fx.sfx('step', tm.label);
        fx.burst(x, y - 4, seatColor(tm.members[0].p));
        if (tm.step >= TOP) decide(tm);
      } else slide(tm, key === 'up' ? 'NaN HIT!' : 'WRONG WAY!', tm.members); // in sync, but on the wrong key
    }

    const memberX = (tm, m) => tm.cx + (tm.members.indexOf(m) - (tm.members.length - 1) / 2) * 34;

    // offenders: the members who caused the slip (wrong key, or never pressed in the window). Their tags flash
    // red and the pop lands on them (R-B3); out-of-sync slips pop 'DESYNC!'.
    function slide(tm, why, offenders) {
      const x = tm.cx, y = BASE_Y - tm.step * STEP_H;
      tm.win = null; tm.ready = false;
      const had = tm.step;
      tm.step = Math.max(0, tm.step - 1); tm.slides++;
      tm.lock = LOCK; tm.msg = why; tm.msgT = 0.8; tm.slideT = had > tm.step ? 0.25 : 0;
      for (const m of tm.members) { m.slips++; m.bubbleT = 0; fx.flash(m.p.id); fx.reaction(m.p.id, 'stun'); }
      fx.pop(tm.members[0].p.id, had > tm.step ? '-1' : 'SLIP!', x, y + 12, PAL.red, 18);
      const label = why === 'OUT OF SYNC!' ? 'DESYNC!' : why;
      for (const m of offenders) m.desyncT = DESYNC_T;
      if (offenders.length === 1 || tm.members.length === 1) {
        for (const m of offenders) fx.pop(m.p.id, label, memberX(tm, m), y - SPR - 22, PAL.red, 16);
      } else fx.pop(tm.members[0].p.id + ':desync', label, x, y - SPR - 22, PAL.red, 16);
      fx.hitStop(JUICE.HITSTOP_MS.wrong); fx.shake(JUICE.SHAKE.hit); fx.sfx('coin_lose', tm.label);
    }

    function press(tm, m, key) {
      if (!tm.ready || decided || m.pressed) return;
      m.pressed = true; m.bubbleKey = key; m.bubbleT = 0.35;
      fx.sfx('menu_move', m.p.id);
      if (tm.members.length === 1) { act(tm, key); return; }
      if (!tm.win) {
        tm.win = { key, by: m, t: 0 };
        const mate = partnerOf(tm, m);
        // CPU partner of a human follows the human's key 80% of the time
        if (mate && mate.p.cpu && !m.p.cpu && !mate.pressed) {
          mate.follow = { key: R.chance(CPU.follow) ? key : mate.key, at: R.range(CPU.followMin, CPU.followMax) };
        }
        return;
      }
      if (key === tm.win.key) act(tm, key);
      else {
        // different keys: whoever pressed something other than the step key is at fault (the 2nd presser if both)
        const want = seq[tm.step], first = tm.win.by;
        const bad = [first, m].filter((x) => x.bubbleKey !== want);
        slide(tm, 'OUT OF SYNC!', bad.length ? bad : [m]);
      }
    }

    function sub(h) {
      for (const tm of teams) {
        if (decided) return;
        tm.msgT = Math.max(0, tm.msgT - h); tm.slideT = Math.max(0, tm.slideT - h); tm.swingT = Math.max(0, tm.swingT - h);
        for (const m of tm.members) { m.bubbleT = Math.max(0, m.bubbleT - h); m.desyncT = Math.max(0, m.desyncT - h); }
        if (!tm.ready) {
          if (tm.lock > 0) { tm.lock -= h; if (tm.lock <= 0) for (const m of tm.members) fx.reaction(m.p.id, null); }
          if (tm.cool > 0) tm.cool -= h;
          if (tm.lock <= 0 && tm.cool <= 0 && tm.step < TOP) readyUp(tm);
          continue;
        }
        tm.el += h;
        // humans (first sub-step only)
        for (const m of tm.members) {
          if (m.p.cpu) continue;
          const k = humanKeys.get(m.p.index);
          if (k) { humanKeys.delete(m.p.index); press(tm, m, k); if (!tm.ready) break; }
        }
        if (!tm.ready) continue;
        for (const m of tm.members) {
          if (!m.p.cpu || m.pressed) continue;
          if (m.follow && tm.win) { m.follow.at -= h; if (m.follow.at <= 0) { press(tm, m, m.follow.key); break; } }
          else if (tm.el >= m.pressAt) { press(tm, m, m.key); break; }
        }
        if (tm.ready && tm.win) {
          tm.win.t += h;
          if (tm.win.t > WINDOW + 1e-9) slide(tm, 'OUT OF SYNC!', tm.members.filter((x) => !x.pressed)); // the late one
        }
      }
    }

    function decide(top) {
      if (decided) return;
      decided = true;
      let win = top;
      if (!win) {
        const [A, B] = teams;
        let d = B ? (A.step - B.step) || (A.syncs - B.syncs) || (B.slides - A.slides) : 1;
        if (d === 0) d = R.chance(0.5) ? 1 : -1;
        win = d > 0 ? A : B;
      }
      const lose = teams.find((t) => t !== win);
      const order = (tm) => tm.members.slice().sort((x, y) => (y.syncs - x.syncs) || (x.slips - y.slips) || (x.p.index - y.p.index)).map((m) => m.p.id);
      const result = { ranking: [...order(win), ...(lose ? order(lose) : [])], winners: win.members.map((m) => m.p.id) };
      flow.end(result, 'TEAM ' + win.label + (top ? ' reduced to the top!' : ' wins ' + win.step + '-' + (lose ? lose.step : 0)));
    }

    // ---------- drawing ----------
    function bubble(g, x, y, key, color) {
      panel(g, x - 12, y - 12, 24, 22, PAL.deep, color);
      rect(g, x - 2, y + 10, 4, 4, color);
      arrow(g, x, y - 1, key, color, 2);
    }

    function drawTower(g, tm) {
      const cx = tm.cx;
      const sw = tm.swingT > 0 ? Math.round(tm.swingDir * 6 * Math.sin((tm.swingT / 0.35) * Math.PI)) : 0;
      // rack body
      const ga = g.globalAlpha;
      if (ctx.bg) g.globalAlpha = ga * 0.72; // C2: translucent rack over the lighthouse art
      rect(g, cx - RACK_W / 2 - 4, BASE_Y - TOP * STEP_H - 10, RACK_W + 8, TOP * STEP_H + 14, PAL.stone2);
      g.globalAlpha = ga;
      for (let i = 0; i < TOP; i++) {
        const y = BASE_Y - (i + 1) * STEP_H;
        const done = i < tm.step, cur = i === tm.step;
        const off = cur || done ? sw : 0;
        if (ctx.bg && !cur) g.globalAlpha = ga * 0.75;
        rect(g, cx - RACK_W / 2 + off, y + 2, RACK_W, STEP_H - 3, done ? '#1E3A4A' : cur ? PAL.navy : '#151534');
        g.globalAlpha = ga;
        rect(g, cx - RACK_W / 2 + 4 + off, y + 6, 26, 4, done ? PAL.green : PAL.dim);
        for (let k = 0; k < 4; k++) {
          const on = done ? (Math.floor(anim * 6 + i + k) % 3) !== 0 : cur && k === 0;
          rect(g, cx + 10 + k * 8 + off, y + 7, 3, 3, on ? (done ? PAL.green : PAL.white) : '#2A2A55');
        }
        // NaN bolt on unclimbed bolt steps: big (30x20), pulsing red glow; brighter on the current step
        if (!done && seq[i] !== 'up') {
          const bx = cx + (seq[i] === 'left' ? 1 : -1) * (RACK_W / 2 + 14) + off;
          const pulse = 0.5 + 0.5 * Math.sin(anim * 8 + i);
          const a = g.globalAlpha;
          g.globalAlpha = a * (cur ? 0.35 + 0.4 * pulse : 0.15 + 0.2 * pulse);
          rect(g, bx - 19, y - 3, 38, STEP_H + 5, PAL.red);
          g.globalAlpha = a;
          rect(g, bx - 15, y + 1, 30, STEP_H - 1, cur ? PAL.red : '#A33A55');
          text(g, 'NaN', bx, y + STEP_H / 2 + 1, { size: 11, color: PAL.white, shadowColor: '#3A0A1A' });
        }
      }
      // summit flag (right edge, the next-key cap owns the centre)
      const fy = BASE_Y - TOP * STEP_H - 10;
      const fx0 = cx + RACK_W / 2 - 18;
      rect(g, fx0 - 1, fy - 22, 2, 22, PAL.marble);
      rect(g, fx0 + 1, fy - 22, 16, 10, tm.step >= TOP ? PAL.green : PAL.peri);
      // climbers
      const y = BASE_Y - tm.step * STEP_H - (tm.slideT > 0 ? -Math.round(STEP_H * (tm.slideT / 0.25) - STEP_H) : 0);
      const n = tm.members.length;
      tm.members.forEach((m, i) => {
        const x = cx + (i - (n - 1) / 2) * 34 + sw;
        shadow(g, x, y, 20);
        fx.drawSprite(g, m.p, x, y, { size: SPR, frame: tm.cool > 0 ? 3 : 0, flip: i > 0 });
        tag(g, m.p, x, y - SPR - 2, m.p.cpu ? '' : ' YOU', m.desyncT > 0 ? (Math.floor(anim * 12) % 2 ? PAL.red : PAL.white) : null);
        if (m.bubbleT > 0 && m.bubbleKey) bubble(g, x + (i ? 20 : -20), y - SPR - 22, m.bubbleKey, seatColor(m.p));
        else if (tm.ready && m.p.cpu && !m.pressed) {
          const mate = partnerOf(tm, m);
          const at = m.follow ? null : m.pressAt;
          if (mate && !mate.p.cpu && at != null && tm.el >= at - CPU.bubble) bubble(g, x + (i ? 20 : -20), y - SPR - 22, m.key, seatColor(m.p));
        }
      });
    }

    // R-B3: the team's next required key as a big key cap above its tower (lit = press it now; red edge = NaN bolt)
    function drawNextKey(g, tm) {
      if (tm.step >= TOP) return;
      const key = seq[tm.step], lit = tm.ready && !tm.win && flow.playing;
      const bob = lit ? Math.round(Math.sin(anim * 10) * 1.5) : 0;
      keycap(g, tm.cx, 46 + bob, key, { size: 30, lit: lit || flow.phase === 'count', edge: key === 'up' ? PAL.peri : PAL.red, px: 3 });
      if (tm.win && flow.playing) text(g, 'NOW!', tm.cx + 30, 46, { size: 11, align: 'left', color: PAL.white });
    }

    function drawPanel(g, tm) {
      const left = tm.ti === 0;
      const x = left ? 8 : W - 8 - 118;
      panel(g, x, 38, 118, 70, PAL.deep, tm.lock > 0 ? PAL.red : tm.win ? PAL.white : PAL.peri);
      text(g, 'TEAM ' + tm.label, x + 8, 48, { size: 10, align: 'left', color: PAL.white });
      text(g, tm.step + '/' + TOP, x + 110, 48, { size: 10, align: 'right', mono: true, color: PAL.white });
      rect(g, x + 8, 56, 102, 4, PAL.dim);
      rect(g, x + 8, 56, 102 * (tm.step / TOP), 4, PAL.green);
      const key = tm.step < TOP ? seq[tm.step] : null;
      if (key) {
        const big = tm.ready && !tm.win;
        rect(g, x + 38, 64, 42, 38, big ? PAL.white : PAL.marbleD);
        arrow(g, x + 59, 83, key, PAL.navy, 4);
      }
      if (tm.win) {
        const u = Math.max(0, 1 - tm.win.t / WINDOW);
        text(g, 'SYNC!', x + 59, 116, { size: 12, color: PAL.white });
        rect(g, x + 19, 126, 80, 4, PAL.dim); rect(g, x + 19, 126, 80 * u, 4, PAL.green);
      } else if (tm.msgT > 0) text(g, tm.msg, x + 59, 120, { size: 12, color: PAL.red });
    }

    return {
      stepKey(index) {
        const e = teamOf.get(index);
        return e && e.tm.ready && flow.playing && !e.m.pressed ? seq[e.tm.step] : null;
      },
      update(dt) {
        if (!(dt > 0)) dt = 0;
        anim += fx.update(dt);
        tempo = fx.last5(flow.playing ? flow.left : PLAY);
        humanKeys.clear();
        if (flow.playing && ctx.input && ctx.input.pressed) {
          for (const p of ctx.players) {
            if (p.cpu) continue;
            const k = KEYS.find((key) => ctx.input.pressed(p.index, key));
            if (k) humanKeys.set(p.index, k);
          }
        }
        const play = flow.step(dt);
        for (let left = play; left > 1e-12 && !decided;) { const h = Math.min(left, SUB); sub(h); left -= h; }
        if (play > 0 && !decided && flow.left <= 0) decide(null);
        return flow.done ? flow.result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.15)) drawBackdrop(g, W, H);
        fx.beginWorld(g);
        if (ctx.bg) g.globalAlpha = 0.6;
        drawFloor(g, 0, BASE_Y, W, H - BASE_Y, 32);
        g.globalAlpha = 1;
        // centre divider: the interconnect
        for (let y = 60; y < BASE_Y; y += 10) rect(g, W / 2 - 1, y, 2, 5, PAL.peri2);
        for (const tm of teams) drawTower(g, tm);
        fx.endWorld(g);
        const a = g.globalAlpha;
        g.globalAlpha = a * 0.75; rect(g, 0, 0, W, 30, PAL.deep); g.globalAlpha = a;
        text(g, 'ALL-REDUCE', 12, 15, { size: 12, align: 'left', color: PAL.peri });
        text(g, 'same key together!', W - 12, 15, { size: 10, align: 'right', color: PAL.text });
        fx.drawTimer(g, W / 2, 15, flow.phase === 'count' ? PLAY : flow.left);
        for (const tm of teams) { drawPanel(g, tm); drawNextKey(g, tm); }
        fx.drawOverlay(g);
        drawFlow(g, W, H, flow, 'ALL-REDUCE', 'Press the SAME key as your partner within 0.25 s. Climb to the top!', {
          sec: 1.5,
          y: 208, lineH: 20,   // ends at 258, clear of the climbers' tags (top ~269)
          lines: [
            { s: 'Press the SAME key as your partner within 0.25 s', color: PAL.white },
            { s: teams.map((tm) => 'TEAM ' + tm.label + ': ' + tm.members.map((m) => seatLabel(m.p)).join('+')).join('   vs   '), color: PAL.peri },
          ],
        });
        if (flow.phase === 'card' || flow.phase === 'done') fx.drawFinishCard(g, flow.result, ctx.players);
      },
      dispose() { humanKeys.clear(); },
    };
  },
};

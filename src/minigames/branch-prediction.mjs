// branch-prediction (1v3, plan section 6 N3): 4 rounds x 5 s. Everyone secretly picks one of 3 git branches;
// the solo "CI Reviewer" train then runs down its branch. Runners caught on that branch must alternate
// LEFT/RIGHT 8 times before the train arrives (1.5 s; 1.2 s in the last-5 s round) to hop onto the side track,
// or they are REVERTED (out). The solo wins if every runner is reverted; one survivor wins for the team.
//
// All rules run on the RAW flow clock (lib-new-b makeFlow). The juice kit is cosmetic except the last-5 s tempo
// x1.25 (a rule: shorter escape window in round 4). draw() reads state only and never touches ctx.rng.
import {
  createJuice, JUICE, seatColor, PAL, tools, splitSolo, makeFlow, text, rect, panel, shadow, tag, keycap,
  drawBackdrop, drawBg, drawFlow, seatLabel, hudBar,
} from './lib-new-b/common.mjs';

const PLAY = 20, ROUNDS = 4, ROUND = 5;
const PICK = 2.0, REVEAL = 0.6, TRAIN_SHOW = 0.36, ESC = 1.5, MASH = 8;
const CPU = { soloMost: 0.5, avoidLast: 0.6, escape: 0.62, lockMin: 0.3, lockMax: 1.6 };
const BR_Y = [126, 202, 278];
const BR_NAME = ['feat/', 'main', 'hotfix/'];
const COL_X = [380, 466, 552];
const TRUNK_Y = 202, FORK_X0 = 118, FORK_X1 = 170, SIDE = 34;
const KEY_BR = { up: 0, a: 1, left: 1, right: 1, down: 2 };
const PICK_KEYS = ['up', 'down', 'a', 'left', 'right'];
const SPR = 44;

export default {
  id: 'branch-prediction',
  title: 'Branch Prediction',
  kind: '1v3',
  rules: 'Pick a branch in secret; the CI Reviewer train runs down its pick. Caught? Mash LEFT/RIGHT 8x to escape or be REVERTED. One survivor wins for the team.',
  controls: 'Pick: UP / A (main) / DOWN. Caught: alternate LEFT, RIGHT fast.',
  durationSec: 26, // 3 s countdown + 20 s play + 0.6 s slow-mo + 1.3 s finish card = 24.9 s (+ one speed-8 frame) (D5)
  create(ctx) {
    const W = ctx.width || 640, H = ctx.height || 360;
    const fx = createJuice(ctx, { enabled: ctx.juice !== false });
    const R = tools(ctx);
    const flow = makeFlow(ctx, fx, PLAY);
    const sp = splitSolo(ctx.players);
    const solo = { p: sp.solo, pick: 1, locked: false, lockAt: 0 };
    const runners = sp.team.slice().sort((a, b) => a.index - b.index).map((p, k) => ({
      p, k, x: COL_X[k % 3], alive: true, pick: 1, last: null, locked: false, lockAt: 0,
      trapped: false, escaped: false, mash: 0, lastKey: null, rate: 0, cap: 0,
      outRound: 99, escapes: 0, safe: 0,
    }));
    const humanKeys = new Map(); // index -> Set of keys pressed this update
    const pickKey = (i) => { const ks = humanKeys.get(i); return ks ? PICK_KEYS.find((k) => ks.has(k)) || null : null; };
    let round = 0, stage = 'pick', st = 0, trainBr = 1, trainShown = false, escWin = ESC, tempo = 1, decided = false;
    let anim = 0; // cosmetic clock on the kit's sim dt (freezes in hit-stop)

    const stageLen = () => (stage === 'pick' ? PICK : stage === 'reveal' ? REVEAL : stage === 'escape' ? escWin
      : stage === 'after' ? ROUND - PICK - REVEAL - escWin : Infinity);
    const alive = () => runners.filter((r) => r.alive);

    function startRound() {
      stage = 'pick'; st = 0; trainShown = false;
      for (const r of runners) {
        r.trapped = false; r.escaped = false; r.mash = 0; r.lastKey = null; r.locked = false;
        if (r.alive && r.p.cpu) r.lockAt = R.range(CPU.lockMin, CPU.lockMax);
      }
      solo.locked = false;
      if (solo.p.cpu) solo.lockAt = R.range(CPU.lockMin, CPU.lockMax);
    }

    function cpuRunnerPick(r) {
      if (r.last != null && R.chance(CPU.avoidLast)) {
        const others = [0, 1, 2].filter((b) => b !== r.last);
        return R.pick(others);
      }
      return R.int(0, 2);
    }

    function cpuSoloPick() {
      if (R.chance(CPU.soloMost)) {
        const n = [0, 0, 0];
        for (const r of alive()) n[r.pick]++;
        const max = Math.max(...n);
        return R.pick([0, 1, 2].filter((b) => n[b] === max));
      }
      return R.int(0, 2);
    }

    // continuous work inside the current stage over [st, st + use]
    function tick(use) {
      const t1 = st + use;
      if (stage === 'pick') {
        for (const r of alive()) {
          if (r.p.cpu) {
            if (!r.locked && r.lockAt <= t1) { r.locked = true; r.pick = cpuRunnerPick(r); fx.sfx('tick', r.p.id); }
          } else if (!r.locked) { // R-B1: the first press locks the pick for this round
            const k = pickKey(r.p.index);
            if (k) { r.pick = KEY_BR[k]; r.locked = true; humanKeys.delete(r.p.index); fx.sfx('tick', r.p.id); fx.squash(r.p.id, 'jump'); }
          }
        }
        if (solo.p.cpu) {
          if (!solo.locked && solo.lockAt <= t1) { solo.locked = true; fx.sfx('tick', solo.p.id); }
        } else if (!solo.locked) {
          const k = pickKey(solo.p.index);
          if (k) { solo.pick = KEY_BR[k]; solo.locked = true; humanKeys.delete(solo.p.index); fx.sfx('tick', solo.p.id); }
        }
      } else if (stage === 'reveal') {
        if (!trainShown && t1 >= TRAIN_SHOW - 1e-9) {
          trainShown = true;
          fx.shake(JUICE.SHAKE.big); fx.sfx('throw');
          fx.pop(solo.p.id, 'CI -> ' + BR_NAME[trainBr], 214, BR_Y[trainBr] - 22, PAL.red, 14);
        }
      } else if (stage === 'escape') {
        for (const r of runners) {
          if (!r.trapped || r.escaped) continue;
          const before = r.mash;
          if (r.p.cpu) r.mash = Math.min(r.cap, Math.floor(r.rate * t1 + 1e-9));
          else {
            const ks = humanKeys.get(r.p.index);
            const k = ks && (ks.has('left') && r.lastKey !== 'left' ? 'left' : ks.has('right') && r.lastKey !== 'right' ? 'right' : null);
            if (k) { r.mash++; r.lastKey = k; }
            humanKeys.delete(r.p.index);
          }
          if (r.mash > before) fx.sfx('tick', r.p.id);
          if (r.mash >= MASH) {
            r.escaped = true; r.escapes++;
            fx.reaction(r.p.id, null); fx.squash(r.p.id, 'jump');
            fx.pop(r.p.id, 'ESCAPED!', r.x, BR_Y[r.pick] - SIDE - 52, PAL.green, 14);
            fx.burst(r.x, BR_Y[r.pick] - SIDE, PAL.green);
            fx.sfx('jump', r.p.id);
          }
        }
      }
    }

    function nextStage() {
      if (stage === 'pick') {
        for (const r of alive()) { if (r.p.cpu && !r.locked) r.pick = cpuRunnerPick(r); r.last = r.pick; }
        trainBr = solo.p.cpu ? cpuSoloPick() : solo.pick;
        solo.pick = trainBr;
        stage = 'reveal'; st = 0;
        fx.sfx('tick', 'reveal');
        for (const r of alive()) fx.squash(r.p.id, 'land');
      } else if (stage === 'reveal') {
        stage = 'escape'; st = 0;
        escWin = ESC / tempo;
        let caught = 0;
        for (const r of alive()) {
          if (r.pick === trainBr) {
            caught++;
            r.trapped = true; r.mash = 0; r.lastKey = null;
            fx.reaction(r.p.id, 'stun'); fx.flash(r.p.id);
            fx.pop(r.p.id, 'MASH!', r.x, BR_Y[r.pick] - SPR - 44, PAL.red, 14);
            if (r.p.cpu) {
              if (R.chance(CPU.escape)) { r.cap = MASH; r.rate = MASH / (R.range(0.55, 0.92) * escWin); }
              else { r.cap = R.int(3, MASH - 1); r.rate = r.cap / (R.range(0.7, 1.1) * escWin); }
            }
          } else {
            r.safe++;
            fx.pop(r.p.id, 'SAFE', r.x, BR_Y[r.pick] - 54, PAL.green, 14);
          }
        }
        fx.sfx(caught ? 'hit' : 'wrong');
        if (!caught) fx.pop(solo.p.id, 'MISS!', 150, TRUNK_Y - 70, PAL.white, 18);
        else fx.shake(JUICE.SHAKE.hit);
      } else if (stage === 'escape') {
        stage = 'after'; st = 0;
        let ko = 0;
        for (const r of runners) {
          if (!r.trapped) continue;
          r.trapped = false;
          if (r.escaped) continue;
          r.alive = false; r.outRound = round; ko++;
          fx.reaction(r.p.id, 'ko');
          fx.burst(r.x, BR_Y[r.pick] - 20, JUICE.PART.koColor, JUICE.PART.ko);
          fx.pop(r.p.id, 'REVERTED!', r.x, BR_Y[r.pick] - 60, PAL.red, 18);
        }
        if (ko) {
          fx.hitStop(JUICE.HITSTOP_MS.ko); fx.shake(JUICE.SHAKE.ko); fx.sfx('hit');
          if (!alive().length) decide();
        }
      } else if (stage === 'after') {
        round++;
        if (round < ROUNDS) startRound();
        else { stage = 'done'; st = 0; }
      }
    }

    function step(dt) {
      let left = dt, guard = 0;
      while (left > 1e-12 && stage !== 'done' && !decided && guard++ < 16) {
        const use = Math.min(left, Math.max(0, stageLen() - st));
        tick(use);
        st += use; left -= use;
        if (st >= stageLen() - 1e-9) nextStage();
        else break;
      }
    }

    function decide() {
      if (decided) return;
      decided = true;
      const soloWin = !alive().length;
      const rs = runners.slice().sort((a, b) => (b.outRound - a.outRound) || (b.escapes - a.escapes)
        || (b.safe - a.safe) || (a.p.index - b.p.index)).map((r) => r.p.id);
      const result = soloWin
        ? { ranking: [solo.p.id, ...rs], winners: [solo.p.id] }
        : { ranking: [...rs, solo.p.id], winners: runners.map((r) => r.p.id) };
      const n = alive().length;
      flow.end(result, soloWin ? 'ALL REVERTED! CI Reviewer ' + seatLabel(solo.p) + ' wins'
        : n + ' runner' + (n > 1 ? 's' : '') + ' survived CI - team wins!');
    }

    startRound();

    // ---------- drawing ----------
    function trainPos() {
      // front x and track y of the locomotive (read-only)
      // R-B2: parked on screen at the fork during the countdown so the CI train and its driver read at once
      if (flow.phase === 'count' || (stage === 'pick' && round === 0)) return { x: FORK_X0 - 6, y: TRUNK_Y };
      if (stage === 'pick') return { x: -20 + Math.min(1, st / 0.5) * (FORK_X0 - 6 + 20), y: TRUNK_Y };
      if (stage === 'reveal') return { x: FORK_X0 - 6, y: TRUNK_Y };
      const toward = (x) => {
        if (x <= FORK_X0) return TRUNK_Y;
        const u = Math.min(1, (x - FORK_X0) / (FORK_X1 - FORK_X0));
        return Math.round(TRUNK_Y + (BR_Y[trainBr] - TRUNK_Y) * u);
      };
      const hitX = COL_X[0] - 26;
      if (stage === 'escape') { const x = FORK_X0 - 6 + (hitX - FORK_X0 + 6) * (st / escWin); return { x, y: toward(x) }; }
      if (stage === 'after') {
        const u = st / Math.max(0.01, ROUND - PICK - REVEAL - escWin);
        const x = hitX + (W + 220 - hitX) * Math.min(1, u * u * 1.6 + u * 0.4);
        return { x, y: toward(x) };
      }
      return { x: W + 300, y: TRUNK_Y };
    }

    function drawTrack(g, y, x0, danger) {
      if (danger) {
        const a = g.globalAlpha;
        g.globalAlpha = a * (0.25 + 0.2 * Math.abs(Math.sin(fx.t * 10)));
        rect(g, x0, y - 10, W - x0, 16, PAL.red);
        g.globalAlpha = a;
      }
      if (ctx.bg) { const a = g.globalAlpha; g.globalAlpha = a * 0.6; rect(g, x0, y - 6, W - x0, 14, PAL.deep); g.globalAlpha = a; }
      for (let x = x0; x < W; x += 14) rect(g, x, y - 3, 5, 8, '#3A3A6E');
      rect(g, x0, y - 2, W - x0, 2, PAL.marbleD);
      rect(g, x0, y + 3, W - x0, 2, PAL.marbleD);
    }

    function drawRails(g) {
      if (ctx.bg) { // C2: dark translucent rail beds under the trunk and the fork
        const a = g.globalAlpha; g.globalAlpha = a * 0.6;
        rect(g, 0, TRUNK_Y - 6, FORK_X0, 14, PAL.deep);
        for (let b = 0; b < 3; b++) for (let i = 0; i <= 13; i++) rect(g, FORK_X0 + i * 4, TRUNK_Y + (BR_Y[b] - TRUNK_Y) * (i / 13) - 6, 4, 14, PAL.deep);
        g.globalAlpha = a;
      }
      for (let x = 0; x < FORK_X0; x += 14) rect(g, x, TRUNK_Y - 3, 5, 8, '#3A3A6E');
      rect(g, 0, TRUNK_Y - 2, FORK_X0, 2, PAL.marbleD);
      rect(g, 0, TRUNK_Y + 3, FORK_X0, 2, PAL.marbleD);
      for (let b = 0; b < 3; b++) {
        const danger = trainShown && b === trainBr && stage !== 'pick';
        for (let i = 0; i <= 13; i++) {
          const x = FORK_X0 + i * 4, y = TRUNK_Y + (BR_Y[b] - TRUNK_Y) * (i / 13);
          rect(g, x, y - 2, 4, 2, PAL.marbleD); rect(g, x, y + 3, 4, 2, PAL.marbleD);
        }
        drawTrack(g, BR_Y[b], FORK_X1, danger);
        // side (escape) rail
        for (let x = 330; x < W; x += 12) rect(g, x, BR_Y[b] - SIDE, 6, 2, PAL.peri2);
        panel(g, 182, BR_Y[b] - 30, 58, 16, danger ? '#3A1530' : PAL.navy, danger ? PAL.red : PAL.peri2);
        text(g, BR_NAME[b], 211, BR_Y[b] - 22, { size: 10, mono: true, color: danger ? PAL.red : PAL.white, shadow: false });
      }
    }

    function drawTrain(g) {
      const { x, y } = trainPos();
      const L = 104, top = y - 32;
      // smoke
      for (let i = 0; i < 3; i++) {
        const k = (anim * 2 + i / 3) % 1;
        const a = g.globalAlpha;
        g.globalAlpha = a * (1 - k) * 0.6;
        rect(g, x - 22 - k * 30, top - 12 - k * 22, 8 + k * 8, 8 + k * 8, PAL.marble);
        g.globalAlpha = a;
      }
      rect(g, x - L, top + 8, L, 22, PAL.navy);
      rect(g, x - L, top + 8, L, 3, PAL.peri);
      rect(g, x - 34, top - 6, 30, 16, PAL.navy);
      rect(g, x - 30, top - 2, 10, 8, PAL.peri);
      rect(g, x - 26, top - 14, 8, 8, PAL.stone2);
      rect(g, x - 4, top + 14, 6, 8, PAL.white); // headlight
      text(g, 'CI', x - L + 26, top + 21, { size: 12, color: PAL.white, shadowColor: PAL.blue });
      for (let i = 0; i < 4; i++) {
        const wx = x - L + 10 + i * 26, wob = Math.floor(anim * 12 + i) % 2;
        rect(g, wx, y - 3 + wob, 10, 6, '#000');
      }
      if (trainShown || stage === 'escape' || stage === 'after') rect(g, x + 2, top + 16, 26, 4, PAL.white);
      const sx = x - L + 62;
      shadow(g, sx, top + 8, 22);
      fx.drawSprite(g, solo.p, sx, top + 8, { size: 40, frame: stage === 'escape' ? 3 : 0 });
      tag(g, solo.p, sx, top - 34, ' CI');
      if (stage === 'pick' && flow.playing && x > 40) secretBubble(g, sx + 30, top - 30, solo.locked);
    }

    // R-B1: the only pick-phase mark is this neutral bubble. It depends on "locked", never on the branch:
    // '...' while thinking, '?' (green edge) once locked. Same for humans and CPUs.
    function secretBubble(g, x, y, locked) {
      bubble(g, x, y, locked ? '?' : '...', locked ? PAL.green : PAL.dim);
    }

    function bubble(g, x, y, s, color) {
      panel(g, x - 13, y - 10, 26, 18, PAL.deep, color);
      rect(g, x - 9, y + 8, 4, 4, color);
      text(g, s, x, y - 1, { size: 10, color, shadow: false });
    }

    // the escape key to press next (the other one after a press; LEFT first)
    const mashNext = (r) => (r.lastKey ? (r.lastKey === 'left' ? 'right' : 'left') : (r.mash % 2 ? 'right' : 'left'));

    function drawRunners(g) {
      const fog = stage === 'pick' && flow.playing; // countdown: runners stand clear at the fork, no fog
      if (fog) {
        const a = g.globalAlpha;
        g.globalAlpha = a * 0.82;
        rect(g, 330, 86, W - 330, 212, PAL.deep);
        g.globalAlpha = a;
        for (let i = 0; i < 9; i++) rect(g, 330 + ((i * 71 + Math.floor(anim * 20)) % (W - 340)), 92 + (i * 37) % 200, 12, 3, PAL.stone2);
        text(g, '? ? ?', (330 + W) / 2, 100, { size: 14, color: PAL.peri });
      }
      for (const r of runners) {
        if (!r.alive && r.outRound !== round) continue;
        let y;
        if (stage === 'pick') y = TRUNK_Y + 10;
        else {
          y = BR_Y[r.pick];
          if (r.escaped) y -= SIDE;
        }
        if (!fog && r.alive) shadow(g, r.x, y, 22);
        fx.drawSprite(g, r.p, r.x, y, { size: SPR, frame: r.trapped ? 1 + (r.mash % 2) : 0, flip: r.trapped && r.mash % 2 === 1 });
        if (!r.alive) continue;
        tag(g, r.p, r.x, y - SPR - 4);
        if (fog && flow.playing) secretBubble(g, r.x + 22, y - SPR - 8, r.locked);
        if (r.trapped && !r.escaped) {
          // mash meter: 8 pips + the two arrow key caps, lit alternately (the key to press next)
          const mx = r.x - 26, my = y - SPR - 26;
          panel(g, mx - 4, my - 4, 60, 12, PAL.deep, PAL.red);
          for (let i = 0; i < MASH; i++) rect(g, mx + i * 7, my, 5, 4, i < r.mash ? PAL.green : PAL.dim);
          const nextLeft = mashNext(r) === 'left';
          // under the runner's feet (runners are 86 px apart, so neighbours' caps never overlap)
          keycap(g, r.x - 13, y + 20, 'left', { size: 20, lit: nextLeft, edge: PAL.red });
          keycap(g, r.x + 13, y + 20, 'right', { size: 20, lit: !nextLeft, edge: PAL.red });
        }
      }
    }

    function drawHud(g) {
      hudBar(g, 'ROUND ' + Math.min(ROUNDS, round + 1) + '/' + ROUNDS, fx.t);
      // round pips
      for (let i = 0; i < ROUNDS; i++) rect(g, 100 + i * 12, 11, 8, 8, i < round ? PAL.peri : i === round ? PAL.white : PAL.dim);
      if (flow.phase !== 'slow') fx.drawTimer(g, W / 2, 15, flow.phase === 'count' ? PLAY : flow.left);
      text(g, 'RUNNERS', W - 120, 15, { size: 10, align: 'right', color: PAL.text });
      runners.forEach((r, i) => {
        const x = W - 110 + i * 34;
        rect(g, x, 6, 28, 18, r.alive ? seatColor(r.p) : PAL.dim);
        text(g, r.alive ? seatLabel(r.p) : 'X', x + 14, 15, { size: 9, color: PAL.deep, shadow: false });
      });
      if (!flow.playing) return;
      // stage call-out
      let s = '', c = PAL.white;
      if (stage === 'pick') { s = 'PICK A BRANCH!  UP / A / DOWN'; c = PAL.peri; }
      else if (stage === 'reveal') { s = trainShown ? 'CI TAKES ' + BR_NAME[trainBr] : 'REVEAL...'; c = trainShown ? PAL.red : PAL.white; }
      else if (stage === 'escape') { s = runners.some((r) => r.trapped && !r.escaped) ? 'MASH LEFT / RIGHT!' : 'ALL CLEAR'; c = PAL.red; }
      // The train, escaping runners and mash gauges can all reach the upper lane.
      if (s) text(g, s, W / 2, 326, { size: 16, color: c, shadowColor: PAL.deep });
      if (stage === 'pick') {
        const u = Math.max(0, 1 - st / PICK);
        rect(g, W / 2 - 80, 341, 160, 4, PAL.dim); rect(g, W / 2 - 80, 341, 160 * u, 4, PAL.peri);
      } else if (stage === 'escape') {
        const u = Math.max(0, 1 - st / escWin);
        rect(g, W / 2 - 80, 341, 160, 4, PAL.dim); rect(g, W / 2 - 80, 341, 160 * u, 4, PAL.red);
      }
    }

    return {
      update(dt) {
        if (!(dt > 0)) dt = 0;
        anim += fx.update(dt);
        tempo = fx.last5(flow.playing ? flow.left : PLAY);
        if (flow.playing) {
          const inp = ctx.input || {};
          for (const p of ctx.players) {
            if (p.cpu || !inp.pressed) continue;
            const ks = new Set(PICK_KEYS.filter((k) => inp.pressed(p.index, k)));
            if (ks.size) humanKeys.set(p.index, ks);
          }
        }
        const play = flow.step(dt);
        if (play > 0 && !decided) {
          step(play);
          if (!decided && flow.left <= 0) decide();
        }
        humanKeys.clear();
        return flow.done ? flow.result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.2)) drawBackdrop(g, W, H);
        if (flow.phase === 'card' || flow.phase === 'done') {
          fx.drawFinishCard(g, flow.result, ctx.players, flow.banner);
          return;
        }
        fx.beginWorld(g);
        if (ctx.bg) g.globalAlpha = 0.6;
        rect(g, 0, 300, W, H - 300, PAL.stone);
        g.globalAlpha = 1;
        rect(g, 0, 300, W, 2, PAL.peri2);
        drawRails(g);
        drawRunners(g);
        drawTrain(g);
        fx.endWorld(g);
        drawHud(g);
        fx.drawOverlay(g);
        drawFlow(g, W, H, flow, 'BRANCH PREDICTION', 'Pick a branch in secret. Dodge the CI train. Mash to escape!', {
          sec: 1.5, titleY: 65, y: 222,
          lines: [
            { s: seatLabel(solo.p) + ' = CI TRAIN \u00B7 catch a runner', color: PAL.red },
            { s: 'RUNNERS: pick a branch, then MASH \u2190 \u2192 to escape', color: PAL.green },
          ],
        });

      },
      dispose() { humanKeys.clear(); },
    };
  },
};

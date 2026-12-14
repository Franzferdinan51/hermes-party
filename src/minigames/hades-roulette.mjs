import { makeJuice, seatOf } from './lib-a/common.mjs';
import { seatColor } from './lib-fx/juice.mjs';
import { actionCamera, eliminate, fall, survival } from './context-overflow.mjs';
import { actor, arena, clamp, label, line, oval, star, TAU } from './token-rush.mjs';
import { cast } from './scroll-squirm.mjs';
import { gradient, halo, polygon } from '../ui/draw.mjs';
import { easeInOut, pick, shuffle } from '../ui/util.mjs';

const PLAY = 26, SPARK = 54, PICK = 87, ZOOM = 1.42;
const COLORS = ['#FF556B', '#46DEFF', '#FFD34D', '#54F18A', '#D489FF'];
const SPOTS = [[170, 165], [470, 165], [170, 269], [470, 269]];
const leverX = i => 320 + (i - 2) * 46;

function altar(g, t, charge, blast) {
  const heat = charge > 0, flame = heat ? '#FF632A' : '#66FFD3';
  halo(g, 320, 216, 225, flame, 0.48, 79);
  for (let i = 0; i < 3; i++) {
    const w = 152 - i * 11, y = 231 - i * 11;
    oval(g, 320, y, w, 38, gradient(g, 168, 0, 473, 0, '#22153D', '#8A6695', '#372549', '#7F4E7D', '#21163C'), '#120D25', 3);
    oval(g, 320, y - 4, w, 37, '#392955', '#E4AF71', 1.7);
  }
  for (let i = -7; i <= 7; i++) {
    const a = i * 0.17;
    star(g, 320 + 141 * Math.sin(a), 231 + 35 * Math.cos(a), 3, flame);
  }
  if (blast >= 0) {
    const u = clamp(blast / 31, 0, 1);
    g.save(); g.globalAlpha *= 1 - u ** 2;
    halo(g, 320, 155, 202, '#FF992F', 0.98);
    star(g, 320, 155, 55 + u * 96, '#DE2558', 14, 0.58);
    star(g, 320, 155, 46 + u * 88, '#FFA82F', 14, 0.53);
    star(g, 320, 155, 39 + u * 57, '#FFF7B0', 14, 0.61);
    for (let i = 0; i < 18; i++) {
      const a = i * TAU / 18, r = (i % 2 ? 77 : 96) + u * 83;
      star(g, 320 + Math.cos(a) * r, 155 + 0.72 * Math.sin(a) * r, 8, '#FFF8BE');
    }
    label(g, 'BOOM!', 320, 155, 28, '#FFF9EA', '#AD1837'); g.restore();
    return;
  }
  // 연옥의 보주를 묶은 두 갈래의 뿔과 타오르는 심지.
  g.save(); g.translate(320, 156 + Math.sin(4 * t) * 2);
  const k = 1 + charge * (0.1 + 0.04 * Math.sin(48 * t));
  g.scale(k, k);
  for (const side of [-1, 1]) {
    g.save(); g.scale(side, 1);
    polygon(g, [[25, -20], [51, -30], [62, -48], [59, -17], [41, 3]],
      gradient(g, 33, -20, 56, -12, '#7D4236', '#FFD78D', '#BE752F'));
    g.restore();
  }
  const tip = 24 - charge * 23, fireY = -56 + charge * 11;
  line(g, '#39283C', 7, 0, -40, 0, -48, tip * 0.5, fireY - 2, tip, fireY);
  line(g, '#FFD580', 3, 0, -40, 0, -48, tip * 0.5, fireY - 2, tip, fireY);
  halo(g, tip, fireY, 35, flame, 0.9);
  star(g, tip, fireY, 11 + Math.sin(43 * t) * 3, flame, 7);
  star(g, tip, fireY, 6, '#FFFDE6');
  if (heat) for (let i = 0; i < 12; i++) {
    const a = i * 2.4, r = 8 + (i * 51 + t * 184) % 30;
    star(g, tip + Math.cos(a) * r, fireY + Math.sin(a) * r, 2.8, '#FFEE84');
  }
  oval(g, 0, -41, 12, 6, '#E9A84B', '#321B33', 2);
  oval(g, 0, 0, 44, 44, gradient(g, -25, -42, 14, 29, heat ? '#FF8E4B' : '#A693CC', '#392559', '#130F2C'), '#170D2A', 3);
  oval(g, -15, -29, 8, 4, '#FFFFFFAC');
  for (const side of [-1, 1]) {
    polygon(g, [[side * 31, -12], [side * 6, -2], [side * 12, 9], [side * 25, 4]], flame);
    oval(g, side * 17, -1, 3, 5, '#FFF9DA');
  }
  star(g, 0, 20, 8, flame, 4, 0.52); g.restore();
}

function lever(g, i, enabled, selected, pressed, t) {
  const x = leverX(i), y = enabled ? pressed ? 228 : 205 : 231;
  const c = enabled ? COLORS[i] : '#695878';
  oval(g, x, 235, 19, 8, '#100925', '#C79A62', 2);
  oval(g, x, 233, 13, 5, c);
  if (!enabled) { line(g, '#E6D6C3', 2, x - 6, 231, x + 6, 235); return; }
  line(g, '#190E2C', 9, x, 233, x, y); line(g, '#FFDB84', 5, x, 233, x, y);
  if (selected) {
    halo(g, x, y, 31, c, 1);
    oval(g, x, y, 19, 19, null, '#FFFFDD', 2.2);
    const dy = 250 + Math.sin(t * 11) * 2;
    polygon(g, [[x, dy - 5], [x - 8, dy + 5], [x + 8, dy + 5]], '#FFF599');
  }
  oval(g, x, y, 14, 14, gradient(g, x, y - 14, x, y + 16, '#FFFAE6', c, c, '#2F183A'), '#221335', 2);
  oval(g, x - 5, y - 7, 3.8, 2, '#FFFFFB');
  label(g, i + 1, x, y + 2, 12);
}

export default {
  id: 'hades-roulette', title: 'Hades Roulette', kind: 'battle', durationSec: PLAY + 4,
  rules: 'One lever is cursed. Avoid the occasional ! warning. A safe lever locks; a blast seals one socket and resets the curse. Last survivor wins!',
  controls: 'Left / Right: Choose. A or click: Pull',
  create(ctx) {
    const fx = makeJuice(ctx), rng = ctx.rng;
    const team = ctx.players.map((p, i) => ({ ...actor(p, ...SPOTS[i]), reversed: false }));
    let active = pick(team, rng), allowed, trap, cursor, auto, delay, state, ticks, previousAim, omen, dirOrder = 1, revFlash = 0;
    function beginTurn() {
      state = 'choose'; ticks = 0;
      cursor = allowed[Math.floor(allowed.length / 2)];
      auto = pick(allowed, rng); delay = 43 + Math.floor(rng() * 35);
      previousAim = null;
      omen = allowed.length > 1 && rng() < .33;
    }
    function reset() {
      // 한 명이 탈락할 때마다 소켓 하나를 봉인한다. 함정은 열린 소켓 사이에서만 다시 뽑는다.
      const count = 5 - team.filter(s => s.out).length;
      allowed = shuffle([0, 1, 2, 3, 4], rng).slice(0, count).sort((a, b) => a - b);
      trap = pick(allowed, rng); beginTurn();
    }
    reset();
    const focus = s => ({ x: 320 + (active.x - 320) * 0.066 + (s.x - 320) * 0.042 + (leverX(cursor) - 320) * 0.055,
      y: 190 + (active.y - 215) * 0.11 + (s.y - 215) * 0.058 });
    const follow = actionCamera(team, focus);
    function choose(input, time) {
      const dir = +input.pressed.right - +input.pressed.left;
      if (dir) cursor = allowed[(allowed.indexOf(cursor) + dir + allowed.length) % allowed.length];
      // 체류한 마우스가 방향키 선택을 덮어쓰지 않게 새 포인터 위치만 반영한다.
      // 각 좌석의 조준 입력은 그 좌석의 조작 시점으로 복원한다. 관전 시점은 읽지 않는다.
      const ptr = ctx.input?.pointer?.(active.p.index);
      if (ptr && !dir && (previousAim?.x !== ptr.x || previousAim?.y !== ptr.y)) {
        const aim = focus(active), k = easeInOut((time - 0.38) / 0.55);
        const z = 1 + (ZOOM - 1) * k;
        const wx = 320 + (aim.x - 320) * k + (ptr.x - 320) / z;
        const wy = 180 + (aim.y - 180) * k + (ptr.y - 180) / z;
        const slot = Math.round((wx - 320) / 46) + 2;
        if (wy >= 178 && wy <= 247 && allowed.includes(slot)) cursor = slot;
      }
      previousAim = ptr;
      return input.pressed.a;
    }
    function advance() {
      do { active = team[(team.indexOf(active) + dirOrder + team.length) % team.length]; } while (active.out);
      if (state === 'blast') reset();
      else { allowed = allowed.filter(i => i !== cursor); beginTurn(); }
    }
    return arena(ctx, fx, PLAY, {
      roster: team, title: 'Hades Roulette', hint: 'Avoid !   •   ← → Choose · ↑ Reverse (1×) · A Pull', personalHint: 'Avoid !   •   ← → Choose · ↑ Reverse (1×) · C Pull', layout: [320, 302],
      step(h, humans, flow) {
        const t = flow.st.playT;
        ticks++;
        if (revFlash > 0) revFlash--;
        if (team.length === 1) { if (ticks >= 60) flow.finish(); return; }
        if (state === 'choose') {
          const human = humans[active.p.index];
          if (human && !active.reversed && allowed.length > 1 && (human.pressed.up || human.pressed.down)) {
            active.reversed = true; dirOrder = -dirOrder; revFlash = 34;
            fx.sfx('whoosh'); fx.burst(active.x, active.y - 24, ['#DFACFF', '#FFF599'], 12);
            do { active = team[(team.indexOf(active) + dirOrder + team.length) % team.length]; } while (active.out);
            beginTurn();
            return;
          }
          if (!human && ticks % 10 === 0) cursor = allowed[(allowed.indexOf(cursor) + 1) % allowed.length];
          const pull = human ? choose(human, t) : ticks >= delay;
          if (!pull && ticks < PICK) return;
          // CPU도 경고가 뜬 차례만 저주 레버를 피한다. 가장 빠른 CPU도 경고 뒤에 결정한다.
          if (!human) cursor = omen && auto === trap ? pick(allowed.filter(i => i !== trap), rng) : auto;
          state = cursor === trap ? 'spark' : 'safe'; ticks = 0;
          fx.squash(active.p.id, 'land'); fx.sfx('throw');
          if (state === 'safe') fx.burst(leverX(cursor), 217, '#9DFFE6', 12);
        } else if (state === 'spark' && ticks >= SPARK) {
          state = 'blast'; ticks = 0;
          eliminate(active, t, fx); fx.shake(0.44);
          fx.burst(320, 149, '#FFD667', 26); fx.burst(320, 148, '#FF4A30', 16);
        } else if (state === 'safe' && ticks >= 18) {
          advance();
        } else if (state === 'blast' && ticks >= 31) {
          if (team.filter(s => !s.out).length === 1) flow.finish();
          else advance();
        }
      },
      result: () => survival(team, () => 0),
      hud(g) {
        label(g, `Turn · P${seatOf(active.p) + 1}`, 477, 14, 13, seatColor(active.p));
        label(g, `Lever ${cursor + 1}`, 578, 14, 13, COLORS[cursor]);
      },
      draw(g, t, flow, viewer) {
        const view = follow(viewer, flow.st.rawPlayT, ZOOM);
        g.save(); view?.camera.apply(g);
        altar(g, fx.t, state === 'spark' ? (ticks + 1) / SPARK : 0, state === 'blast' ? ticks : -1);
        for (let i = 0; i < 5; i++) lever(g, i, allowed.includes(i), cursor === i, cursor === i && state !== 'choose', fx.t);
        if (state === 'choose' && omen && ticks >= 24) {
          const x = leverX(trap);
          halo(g, x, 174, 21, '#FF422E', 0.9);
          label(g, '!', x, 174, 22, '#FFE85C', '#74152D');
        } else if (state === 'choose' && !omen && ticks >= 34 && allowed.length > 1) {
          // 눈썰미 심리전 힌트: 경고가 없는 턴에도 저주 레버 끝에서 아주 미세한 열기 불꽃이 깜빡인다.
          const pulse = Math.sin(fx.t * 17);
          if (pulse > 0.55) {
            const x = leverX(trap);
            star(g, x + Math.sin(fx.t * 29) * 3, 186 - (pulse - 0.55) * 14, 4.5, '#FF6B4A');
          }
        }
        if (revFlash > 0) label(g, 'REVERSE!', 320, 118, 22, '#DFACFF', '#28104B');
        for (const s of team) {
          if (s.out) { fall(g, fx, s); continue; }
          oval(g, s.x, s.y + 5, 35, 10, '#180E35', '#D1956B', 2);
          oval(g, s.x, s.y, 33, 10, '#796790', s === active ? '#FFF29C' : '#BC92C8', 2);
          if (s !== active) continue;
          const c = seatColor(s.p);
          halo(g, s.x, s.y - 17, 45, c, 0.8);
          g.beginPath(); g.arc(s.x, s.y - 21, 32, -TAU / 4, TAU * ((state === 'choose' ? 1 - ticks / PICK : 1) - 0.25));
          g.lineWidth = 3; g.strokeStyle = '#FFE269'; g.stroke();
          const x = leverX(cursor);
          line(g, '#FFE892', 2.5, s.x, s.y, x, 235);
        }
        if (state === 'safe') label(g, 'SAFE!', 320, 165, 22, '#99FFDB');
        const figures = team.map(s => s !== active ? s : { ...s, size: 46, move: state === 'choose', action: state === 'spark' || state === 'safe',
          lift: state === 'choose' ? 0 : 12 * Math.sin(Math.PI * Math.min(ticks / 18, 1)),
          x: s.x + (leverX(cursor) - s.x) * 0.046 });
        cast(g, fx, figures, t, view, viewer);
      },
    });
  },
};

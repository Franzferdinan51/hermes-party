// Tug of Titans. Each gauge is a pendulum: one crossing of gold per beat.
import { makeJuice, makeJuiceFlow, JUICE, clamp } from './lib-b/common.mjs';
import { drawBg, shadow, countdown } from './lib-fx/olympus.mjs';
import { drawBackdrop, label, seatColor, resultByScore } from './lib-new-duel/common.mjs';
import { C, card, drawRays, gradient, halo, keyCap, pill, polygon, roundRectPath, text, wings } from '../ui/draw.mjs';

const TAU = 2 * Math.PI, CX = 320, FEET = 250, ROPE = 215;
const PLAY = 15, BEAT = 0.86, ZONE = 0.11, PULL = 0.5, SLIP = 0.38, HEAVE = 14, FULL_HEAVE = 24, WIN = 104;
const GOLD = '#FFCC42', BRIGHT = '#FFF1A3', INK = '#512739';
const center = { align: 'center', base: 'middle', weight: 900 };
const inGold = u => Math.abs(u % 1 - 0.5) <= ZONE;

export default {
  id: 'tug-of-weights', title: 'Tug of Titans', kind: 'duel', durationSec: 21,
  rules: 'Drag chests past your mark to bank them, then a new one drops in! Tap once in gold for a SUPER HEAVE! Miss and you slip. Most chests at time up wins.',
  controls: 'Tap A, Left or Right in gold.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, PLAY);
    const n = ctx.players.length, size = n === 2 ? 102 : 74;
    // In multi-seat previews, extra pullers line up behind their teammate.
    const seats = ctx.players.map((p, i) => ({ p, side: i % 2 ? 1 : -1, reach: n === 2 ? 200 : i < 2 ? 154 : 253,
      pulls: 0, supers: 0, last: -1, lastGold: -1, surge: -1, slipUntil: 0, drag: 0,
      target: 0.5 + (ctx.rng() - 0.5) * 0.3, accuracy: 0.66 + 0.22 * ctx.rng() }));
    for (const s of seats) s.teamSize = seats.filter(o => o.side === s.side).length;
    // 표시선을 넘긴 상자는 그 편에 적립되고 새 상자가 가운데로 떨어진다. 경기는 제한시간까지 이어진다.
    let chest = 0, shown = 0, beat = 0, time = 0, kick = 0, drop = -9;
    const banked = { '-1': 0, '1': 0 };
    const score = p => { const side = seats.find(s => s.p === p).side; return (banked[side] - banked[-side]) * 1000 + side * chest; };
    const position = s => CX + s.side * s.reach + shown * (n === 2 ? 0.32 : 0.15);

    function pull(s) {
      if (time < s.slipUntil || time - s.last < 0.15 - 1e-8) return 0;
      const windup = time - s.last;
      const force = s.side * (flow.left <= 5 ? 1.5 : 1) / s.teamSize;
      s.pulls++; s.last = time;
      if (inGold(beat) && s.lastGold !== Math.floor(beat)) {
        s.lastGold = Math.floor(beat); s.supers++; s.surge = time;
        fx.shake(JUICE.SHAKE.hit); fx.hitStop(42); fx.sfx('hit');
        fx.burst(position(s), FEET, [GOLD, BRIGHT, C.marble], 13);
        return force * (windup >= 0.58 ? FULL_HEAVE : HEAVE);
      }
      // 손에 걸리는 힘과 발이 미끄러져 줄이 팽팽해질 때의 힘을 반씩 전달한다.
      s.slipUntil = time + SLIP;
      s.drag = force * PULL / 2;
      fx.squash(s.p.id, 'land');
      if (!s.p.cpu) fx.sfx('wrong', s.p.id);
      return s.drag;
    }

    function step(h) {
      time = flow.sinceGo;
      let impulse = 0;
      for (const s of seats) {
        let tap;
        if (s.p.cpu) {
          // 사람과 같은 박자를 보고 매번 한 번만 노린다. 마지막 5초에도 바늘 속도를 따라간다.
          tap = beat >= s.target;
          if (tap) {
            const error = ctx.rng() < s.accuracy ? (ctx.rng() - 0.5) * 0.18 : 0.14 + ctx.rng() * 0.08;
            s.target = Math.floor(beat) + 1.5 + error;
          }
        } else {
          const k = flow.human(s.p);
          tap = k.pA || k.pLeft || k.pRight;
        }
        if (tap) impulse += pull(s);
        if (s.drag && time - s.last >= SLIP / 3) {
          impulse += s.drag; s.drag = 0;
        }
      }
      // Resolve both hands on the same tick before checking either win mark. The pictured beat owns the input.
      beat += h * flow.tempo / BEAT;
      chest = clamp(chest + impulse, -WIN, WIN);
      kick = impulse || kick * 0.82;
      if (Math.abs(chest) === WIN) {
        const side = Math.sign(chest);
        banked[side]++;
        fx.burst(CX + chest, FEET - 25, [GOLD, C.white, BRIGHT], 24);
        fx.pop(null, 'BANKED!', CX, FEET - 150, BRIGHT, 18);
        fx.sfx('bonus'); fx.shake(JUICE.SHAKE.hit);
        chest = 0; shown = 0; kick = 0; drop = time;
      }
      if (flow.timeUp()) {
        const result = resultByScore(ctx.players, score);
        const tie = result.winners.length > 1;
        const lead = banked[-1] !== banked[1];
        fx.burst(CX + chest, FEET - 25, [GOLD, C.white, BRIGHT], 24);
        flow.finish(result, `${tie ? 'DEAD EVEN!' : lead ? 'MOST CHESTS WIN!' : 'TIME!  CLOSEST SIDE WINS!'}   ${banked[-1]} – ${banked[1]}`);
      }
    }

    function actor(g, s, key) {
      const pull = Math.max(0, 1 - (time - s.last) / 0.22);
      const slipping = time < s.slipUntil;
      const power = slipping ? 0 : Math.max(0, 1 - (time - s.surge) / 0.55);
      const x = position(s), side = s.side, col = seatColor(s.p);
      const lean = slipping ? -0.14 * (s.slipUntil - time) / SLIP : 0.055 + 0.1 * pull + 0.12 * power;
      const head = x + side * size * lean;
      shadow(g, x, FEET + 2, 65);
      if (pull > 0) dust(g, x + side * 13, FEET, side, 1 - pull);
      g.save(); g.translate(x, FEET); g.rotate(side * lean);
      const flip = s.p.id === 'jquesnelle' ? side > 0 : side < 0; // This walk cycle faces right at rest.
      fx.drawSprite(g, s.p, 0, 0, { size, hurt: slipping, action: pull > 0 || power > 0, flip });
      g.restore();
      if (flow.playing && (s.pulls || chest * side < 0)) {
        const drop = fx.t * 2.4 % 1;
        sweat(g, head + side * size * 0.34, FEET - size * 0.8 + 13 * drop);
      }
      const ty = FEET - size - 18;
      const you = !s.p.cpu, tag = label(s.p) + (you ? ' YOU' : '');
      pill(g, head - 29, ty - 10, 58, 20, { border: col, lineWidth: 1.8 });
      text(g, tag, head, ty + 1, { ...center, size: 12, shadow: null, color: col });
      if (slipping) {
        text(g, 'SLIP!', x, ty - 27, { ...center, size: 18, color: '#FF9C9C', outline: INK });
      } else if (power > 0) {
        const yy = ty - 31 - (1 - power) * 9;
        const xx = clamp(x, n === 2 ? 82 : 55, n === 2 ? 558 : 585);
        halo(g, xx, yy, 82, GOLD, power * 0.7, 23);
        text(g, 'SUPER HEAVE!', xx, yy, { ...center, size: n === 2 ? 18 : 13, color: BRIGHT, outline: INK, maxWidth: n === 2 ? 150 : 94 });
      }
      const grip = x - side * (size * 0.22 - pull * 5);
      for (let i = 0; i < 2; i++) glove(g, grip - side * i * 18, ROPE, col, side);
      if (flow.phase !== 'count') gauge(g, x, beat, col, n === 2 ? 1 : 0.72, power, key);
    }

    return {
      update(dt) {
        const sim = flow.update(dt, step);
        shown += (chest - shown) * (1 - Math.exp(-19 * sim));
        return flow.done ? flow.result : null;
      },
      draw(g) {
        g.imageSmoothingEnabled = false;
        if (!drawBg(g, ctx.bg, 0.25)) drawBackdrop(g, 640, 360);
        if (flow.carding) { fx.drawFinishCard(g, flow.result, ctx.players, flow.banner); return; }
        const counting = flow.phase === 'count';
        const key = ctx.viewerSeat == null ? 'A' : 'C';
        fx.beginWorld(g);
        floor(g, seats, shown);
        const xs = seats.map(position);
        rope(g, Math.min(...xs) + 6, Math.max(...xs) - 6, shown);
        for (const s of seats) actor(g, s, key);
        // 새 상자는 위에서 떨어져 착지한다(그리기 전용 보간).
        const fall = Math.max(0, 1 - (time - drop) / 0.35);
        g.save(); g.translate(0, -150 * fall * fall);
        treasure(g, CX + shown, fx.t, kick);
        g.restore();
        fx.endWorld(g);
        fx.drawOverlay(g);
        if (counting) {
          countdown(g, flow.t, flow.countSec, `Alternate LEFT / RIGHT or tap ${key} in gold. Miss and slip!`,
            { title: 'TUG OF TITANS', titleY: 35, numY: 104, w: 462, y: 299 });
        } else {
          fx.drawTimer(g, CX, 23, flow.clockLeft);
          const hot = flow.left <= 5;
          pill(g, 222, 48, 196, 28, { border: GOLD, top: hot ? '#9F2C39' : C.indigo });
          keyCap(g, key, 232, 53, GOLD, { w: 20, h: 20, size: 13 });
          text(g, hot ? 'FINAL PULL   ×1.5' : 'TAP IN GOLD!', 332, 63, { ...center, size: 15, color: BRIGHT });
          for (const side of [-1, 1]) tally(g, CX + side * 118, 23, banked[side], seatColor(seats.find(s => s.side === side).p));
        }
      },
      get state() {
        return { phase: flow.phase, chest, banked: [banked[-1], banked[1]], left: flow.left, gold: inGold(beat), beat,
          slipping: seats.map(s => time < s.slipUntil), pulls: seats.map(s => s.pulls), supers: seats.map(s => s.supers) };
      },
      dispose() {},
    };
  },
};

// 상단 적립판: 작은 상자 아이콘과 적립 수.
function tally(g, x, y, n, col) {
  pill(g, x - 34, y - 12, 68, 24, { border: col, lineWidth: 1.8 });
  card(g, x - 26, y - 6, 20, 13, { r: 2, border: INK, lineWidth: 1.5, top: '#FFF588', bottom: '#E77C14', shadow: false });
  polygon(g, [[x - 26, y - 1], [x - 6, y - 1], [x - 6, y + 1], [x - 26, y + 1]], INK);
  text(g, `×${n}`, x + 13, y + 1, { ...center, size: 15, color: C.white, shadow: null });
}

function arc(g, x, y, r, start, end, c, w) {
  g.beginPath(); g.arc(x, y, r, start, end); g.strokeStyle = c; g.lineWidth = w; g.stroke();
}
function disc(g, x, y, r, c) {
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = c; g.fill();
}
function gauge(g, x, beat, col, scale, power, key) {
  g.save(); g.translate(x, 331); g.scale(scale, scale);
  const mid = -Math.PI / 2, arcLen = 1.21;
  const sweep = 1 - Math.abs(beat % 2 - 1);
  const at = f => mid + arcLen * (2 * f - 1);
  g.lineCap = 'round';
  for (const [w, c] of [[27, C.deep], [23, col], [20, C.navy], [13, '#56568B']]) arc(g, 0, 0, 55, at(0), at(1), c, w);
  g.lineCap = 'butt';
  for (const [w, c] of [[22, '#BA651B'], [18, GOLD], [9, BRIGHT]]) arc(g, 0, 0, 55, at(0.5 - ZONE), at(0.5 + ZONE), c, w);
  halo(g, 0, -55, 40, GOLD, inGold(beat) ? 0.93 : 0.44, 21);
  g.save(); g.rotate(at(sweep) - mid);
  polygon(g, [[-6, -3], [0, -65], [6, -3]], C.deep);
  polygon(g, [[-3, -4], [0, -62], [3, -4]], C.white);
  disc(g, 0, -55, 4, C.white); g.restore();
  disc(g, 0, 0, 11, C.deep); disc(g, 0, 0, 9, power || inGold(beat) ? GOLD : col);
  text(g, key, 0, 1, { ...center, size: 13, color: C.deep, shadow: null });
  g.restore();
}

function floor(g, seats, shown) {
  polygon(g, [[0, 226], [640, 226], [640, 360], [0, 360]], gradient(g, 0, 226, 0, 360, '#D3B492', '#F5E1C6', '#B3A3AB', '#463E61', '#1F1839'));
  for (let i = -6; i <= 6; i++) polygon(g, [[320 + i * 57, 226], [322 + i * 57, 226], [324 + i * 119, 360], [320 + i * 119, 360]], '#4843674D');
  polygon(g, [[313, 226], [327, 226], [337, 360], [303, 360]], '#49375B');
  polygon(g, [[316, 226], [324, 226], [331, 360], [309, 360]], gradient(g, 320, 226, 320, 360, '#F2D793', '#AB713F', '#EFE6B9'));
  for (let i = 0; i < 5; i++) {
    const y = 264 + i * 22;
    polygon(g, [[320, y - 8], [327, y], [320, y + 8], [313, y]], '#543A57');
    polygon(g, [[320, y - 4], [323, y], [320, y + 4], [317, y]], BRIGHT);
  }
  for (const s of seats.slice(0, 2)) {
    const side = s.side, col = seatColor(s.p);
    g.save(); g.translate(CX, FEET + 5); g.scale(side, 1);
    polygon(g, [[WIN - 10, -28], [WIN, -28], [WIN + 16, 23], [WIN + 4, 23]], C.navy);
    polygon(g, [[WIN - 7, -26], [WIN - 3, -26], [WIN + 12, 21], [WIN + 7, 21]], col);
    for (let i = 0; i < 3; i++) {
      const x = 37 + i * 19;
      polygon(g, [[x, 9], [x + 11, 9], [x + 21, 17], [x + 11, 25], [x, 25], [x + 10, 17]], C.navy);
      polygon(g, [[x + 4, 11], [x + 10, 11], [x + 18, 17], [x + 10, 23], [x + 4, 23], [x + 12, 17]], col);
    }
    if (shown * side > 4) halo(g, WIN + 10, 10, 40, col, 0.58, 17);
    g.restore();
  }
}

function rope(g, left, right, shown) {
  // A single continuous cable; stagger the two interlocking strands as the chest travels.
  const y = ROPE;
  for (const [d, w, c] of [[3, 17, '#27163788'], [0, 17, INK], [0, 14, '#C97B22'], [-2, 9, '#FFDF74']]) {
    g.beginPath(); g.moveTo(left, y + d); g.lineTo(right, y + d); g.strokeStyle = c; g.lineWidth = w; g.stroke();
  }
  for (let x = left - 8 + shown % 11; x < right; x += 11) {
    for (const side of [-1, 1]) {
      const edge = y + side * 7;
      polygon(g, [[x, y], [x + 6, edge], [x + 16, edge], [x + 10, y]], side < 0 ? '#FFCD43' : '#D9881B');
      polygon(g, [[x, y], [x + 5, edge], [x + 8, edge], [x + 2, y]], '#974823');
      polygon(g, [[x + 3, y], [x + 8, edge], [x + 11, edge], [x + 6, y]], side < 0 ? '#FFF4AD' : '#FFCC44');
    }
  }
}

function glove(g, x, y, col, side) {
  g.save(); g.translate(x, y); g.scale(-side, 1);
  card(g, -13, -4, 14, 13, { r: 4, top: col, bottom: C.indigo, border: C.deep, shadow: false });
  card(g, -7, -10, 15, 19, { r: 6, top: '#FFFFFF', bottom: '#D4C4CC', border: C.deep, shadow: false });
  for (let i = 0; i < 3; i++) {
    roundRectPath(g, -6 + 4 * i, -9, 4.6, 12 - i, 2); g.fillStyle = '#FFF7E7'; g.fill();
    g.strokeStyle = '#8C6980'; g.lineWidth = 0.8; g.stroke();
  }
  disc(g, -4, 4, 4, C.white); g.restore();
}
function sweat(g, x, y) {
  polygon(g, [[x - 5, y], [x - 4, y - 5], [x + 1, y - 14], [x + 5, y - 3], [x + 4, y + 2], [x, y + 5]], '#65DFFF');
  g.strokeStyle = '#274277'; g.lineWidth = 1.5; g.stroke(); disc(g, x - 2, y - 1, 1.8, C.white);
}
function dust(g, x, y, side, u) {
  g.save(); g.globalAlpha *= 1 - u;
  for (let i = 0; i < 5; i++) {
    const dx = x + side * (13 * i + 16 * u), dy = y - 2 - 12 * Math.sin(i + u) ** 2;
    disc(g, dx, dy, 5 + i, '#A46036'); disc(g, dx, dy - 3, 4 + i, '#FFE2AF');
  }
  g.restore();
}

function treasure(g, x, t, kick) {
  shadow(g, x, FEET + 3, 104);
  g.save(); g.translate(x, FEET - Math.min(4, Math.abs(kick) * 0.26)); g.rotate(kick * 0.003);
  drawRays(g, 0, -38, 95, t, { color: GOLD, count: 12, alpha: 0.5 });
  halo(g, 0, -41, 85, '#FFBC2A', 0.88);
  const metal = gradient(g, -48, 0, 48, 0, '#AF591C', GOLD, BRIGHT, '#E6921B', '#FFD354');
  for (const side of [-1, 1]) {
    arc(g, side * 46, -33, 10, 0, TAU, INK, 9); arc(g, side * 46, -33, 10, 0, TAU, GOLD, 5);
  }
  card(g, -45, -48, 90, 48, { r: 7, border: INK, lineWidth: 3, top: '#F39F18', bottom: '#884321' });
  card(g, -47, -78, 94, 42, { r: 18, border: INK, lineWidth: 3, top: '#FFF588', bottom: '#E77C14', shadow: false });
  for (let i = 0; i < 3; i++) {
    const y = -67 + 10 * i;
    polygon(g, [[-40, y], [40, y], [41, y + 3], [-41, y + 3]], i ? '#BA571F66' : '#FFFAC7');
  }
  for (const side of [-1, 1]) {
    const sx = side * 31;
    card(g, sx - 6, -77, 12, 76, { r: 5, border: INK, fill: metal, shadow: false });
    for (const y of [-66, -49, -23, -10]) { disc(g, sx, y, 3.3, '#A95521'); disc(g, sx, y - 1, 2, BRIGHT); }
  }
  for (const y of [-39, -8]) card(g, -47, y, 94, 9, { r: 4, fill: metal, border: INK, lineWidth: 2, shadow: false });
  wings(g, 0, -31, 10, 14, BRIGHT);
  polygon(g, [[-14, -43], [0, -50], [14, -43], [12, -22], [0, -14], [-12, -22]], metal);
  g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
  disc(g, 0, -35, 5, INK); polygon(g, [[0, -35], [-4, -24], [4, -24]], INK);
  for (let i = 0; i < 3; i++) {
    const dx = [-35, 39, 14][i], dy = [-72, -35, -68][i], r = 5 + 5 * Math.sin(5 * t + i * 2);
    polygon(g, [[dx, dy - r], [dx + 2, dy - 2], [dx + r, dy], [dx + 2, dy + 2], [dx, dy + r], [dx - 2, dy + 2], [dx - r, dy], [dx - 2, dy - 2]], C.white);
  }
  g.restore();
}
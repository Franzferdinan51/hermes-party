import {clamp, drawActor, drawBg, drawJuiceFlow, makeJuice, makeJuiceFlow, seatOf, splitSolo, tagColor, text} from './lib-b/common.mjs';
import {line, oval, openSlot, seatTab, star, bomb} from './token-rush.mjs';
import {gradient, halo, pill, polygon, rect, wings} from '../ui/draw.mjs';
import {easeInOut, lerp} from '../ui/util.mjs';

// 팀전 공통 무대. 월드 좌표에서 효과까지 그리고, 화면 좌표에서 HUD와 이름표를 배치한다.
export function teamRound(ctx, seconds, build) {
  const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, seconds);
  const game = build(fx, flow);
  function draw(g) {
    drawBg(g, ctx, 640, 360, () => rect(g, 0, 0, 640, 360, '#39436F'));
    if (!flow.carding) {
      const seat = ctx.viewerSeat, viewer = ctx.players.find(p => seatOf(p) === seat);
      const t = Math.max(0, flow.sinceGo), blend = viewer ? easeInOut(flow.rawPlayT / .55) : 0;
      const cam = viewer ? game.camera(viewer) : null;
      const zoom = lerp(1, cam?.zoom ?? 1, blend);
      const cx = lerp(320, cam?.x ?? 320, blend), cy = lerp(196, cam?.y ?? 196, blend);
      const blocks = [], tags = [], shake = fx.offset;
      function reserve(x, y, w, h) {
        const box = {x:320 + (x + shake.x - cx) * zoom, y:196 + (y + shake.y - cy) * zoom, w:w * zoom, h:h * zoom};
        blocks.push(box);
        return box;
      }
      function sprite(p, x, y, h, options = {}) {
        drawActor(g, fx, p, x, y, {t, h, ...options});
        tags.push({p, box:reserve(x, y - h / 2, h / 2 + 3, h / 2 + 3)});
      }
      g.save(); g.translate(320, 196); g.scale(zoom, zoom); g.translate(-cx, -cy);
      fx.beginWorld(g);
      game.world(g, t, sprite, reserve);
      fx.endWorld(g); fx.drawOverlay(g); g.restore();
      const intro = flow.phase === 'count';
      if (intro) blocks.push({x:320, y:49, w:202, h:16});
      if (intro || t < .6) blocks.push({x:game.beat[0], y:game.beat[1], w:48, h:23});
      for (const {p, box} of tags) {
        const slot = openSlot(box.x, box.y - box.h - 10, 13, 8, blocks, 32);
        if (slot) seatTab(g, p, ...slot);
      }
      if (flow.phase !== 'slow') {
        game.hud(g, viewer);
        fx.drawTimer(g, 320, 16, flow.clockLeft);
      }
    }
    const hint = ctx.viewerSeat == null ? game.hint : game.hint.replace(/\bA\b/g, 'C');
    drawJuiceFlow(g, 640, 360, flow, fx, ctx.players, null, hint, [{s:game.goal}],
      {x:120, y:35, w:400, numX:game.beat[0], numY:game.beat[1], numSize:34});
  }
  return {update(dt) { flow.update(dt, game.step); return flow.done ? flow.result : null; }, draw, dispose() {}};
}

export function result(flow, teams, side, message) {
  const winners = teams[side].map(p => p.id);
  flow.finish({winners, ranking:[...winners, ...teams[1 - side].map(p => p.id)]}, message);
}

export function plaque(g, x, value, color, width = 166) {
  pill(g, x - width / 2, 4, width, 24, {border:color, top:'#37305F', bottom:'#11122D', lineWidth:1.6});
  text(g, value, x, 17, {color, size:13, shadow:false});
}

// 마지막으로 움직인 입력 장치가 조종권을 갖는다. 정지한 커서가 방향키를 덮지 않는다.
export function pointerAim(ctx, p) {
  let x, y, active = false;
  return key => {
    const pos = ctx.input.pointer?.(p.index);
    if (!pos) return null;
    if (pos.x !== x || pos.y !== y) { x = pos.x; y = pos.y; active = true; }
    if (key.left || key.right || key.up || key.down || key.pLeft || key.pRight || key.pUp || key.pDown) active = false;
    return active ? pos : null;
  };
}

const PLAY = 21, GOAL = 19, INTERVAL = .48, TRAVEL = 1.04;
const GOLD = '#FFDE68', VIOLET = '#E4AEFF';
const laneX = lane => 320 + (lane - 1) * 136;
const approach = (x, target, speed) => x + clamp(target - x, -speed, speed);

function nectar(g, x, y, t) {
  halo(g, x, y, 30, '#FFE439', .95);
  wings(g, x, y - 2, 10, 15, '#FFFAAF');
  const honey = gradient(g, x - 11, y, x + 11, y, '#F89415', '#FFFF91', '#FFA91C', '#CE5400');
  oval(g, x, y + 1, 12, 13, honey, '#78330B', 2);
  pill(g, x - 8, y - 15, 16, 6, {top:'#FFFAB8', bottom:'#DB7B1B', border:'#713814'});
  oval(g, x, y + 1, 8, 8, '#F2870E', '#FFE783');
  star(g, x, y + 1, 7, '#FFFFAD', 5, .52);
  star(g, x + 12, y - 12, 4 + 2 * Math.sin(10 * t), '#FFFFFF');
}

function belt(g, x, phase, selected) {
  const edge = selected ? '#FFD142' : '#CCA168';
  const side = (y, dir) => x + dir * (44 + (y - 122) * .085);
  const slab = (y, end, paint) => polygon(g, [[side(y,-1),y], [side(y,1),y], [side(end,1),end], [side(end,-1),end]], paint);
  pill(g, x - 66, 302, 132, 24, {border:'#4B3323', top:'#FAE4AE', bottom:'#6B493E'});
  slab(122, 314, '#534238');
  const stone = gradient(g, x - 54, 0, x + 54, 0, '#AC9990', '#FFF4DA', '#E7D5B6', '#B49782');
  for (let k = -1; k < 8; k++) {
    const a = 122 + k * 26 + phase, b = Math.min(a + 24, 314);
    if (b <= 122 || a >= 314) continue;
    slab(Math.max(122, a), b, stone);
    if (a > 122 && a < 292) {
      line(g, '#FFFCDE', 1.8, side(a,-1), a, side(a,1), a);
      line(g, '#A089695F', 3, x - 13, a + 9, x, a + 15, x + 13, a + 9);
    }
  }
  for (const d of [-1, 1]) {
    for (const [w, c] of [[10,'#523730'], [7,edge], [2,'#FFF3BE']]) line(g, c, w, side(122,d), 122, side(314,d), 314);
    oval(g, side(314,d), 314, 8, 8, edge, '#614439', 2);
    oval(g, side(314,d), 314, 3, 3, '#613935');
  }
  line(g, '#205B60', 7, x - 54, 265, x + 54, 265);
  line(g, '#79F5CF', 3, x - 54, 264, x + 54, 264);
}

function conveyor(ctx, fx, flow) {
  const {solo, team} = splitSolo(ctx.players), aim = pointerAim(ctx, solo);
  const runners = team.map((p, i) => {
    const home = team.length === 1 ? 1 : team.length === 2 ? i * 2 : i;
    return {p, home, lane:home, at:home, offset:(i - (team.length - 1) / 2) * 38, stun:0, wait:0, think:0};
  });
  const items = [];
  let lane = 1, carriage = 1, score = 0, next = 0, release = .4, phase = 0, pulse = 0, wait = 0;
  let planned = false, lastLane = -1, laneStreak = 0;
  const isBomb = () => next % 2 === 1;
  const goal = Math.ceil(GOAL * (.6 + team.length * .4 / 3));
  function hop(r, dir) {
    const dest = clamp(r.lane + dir, 0, 2);
    if (r.wait > 0 || dest === r.lane) return;
    r.lane = dest; r.wait = .22;
    if (!r.p.cpu) fx.sfx('jump', r.p.id);
  }
  function chooseLane() {
    const occupied = [0, 0, 0];
    for (const r of runners) if (r.stun <= 0) occupied[r.lane]++;
    const values = occupied.map(n => (isBomb() ? n : -n) + ctx.rng() * 1.32);
    return values.indexOf(Math.max(...values));
  }
  function dispatch(t, dt) {
    wait -= dt;
    const key = flow.human(solo);
    if (key) {
      const pos = aim(key), dir = +(key.right || key.pRight) - +(key.left || key.pLeft);
      if (key.pA && t >= release - .1) planned = true;
      if (dir && (wait <= 0 || key.pRight || key.pLeft)) { lane = clamp(lane + dir, 0, 2); wait = .21; }
      if (pos) lane = clamp(1 + Math.round((pos.x - 320) / 152), 0, 2);
    } else if (t >= release - .2 && !planned) { lane = chooseLane(); planned = true; }
    carriage = approach(carriage, lane, dt * 10);
    if (t < release || flow.left < TRAVEL / flow.tempo + .02) return;
    // 짧은 발사 창 안에서 타이밍과 배급 레인을 고른다. 무입력으로 배급을 막을 수 없다.
    if (key && !planned && t < release + .26) return;
    const spiky = isBomb();
    if (!key || planned) {
      laneStreak = lane === lastLane ? laneStreak + 1 : 1;
      lastLane = lane;
      items.push({lane, spiky, progress:0});
      fx.sfx('throw'); fx.burst(laneX(lane), 137, spiky ? VIOLET : GOLD, 5);
    } else if (!spiky) { score++; pulse = .25; fx.sfx('coin_one'); }
    next++; planned = false; release += INTERVAL / flow.tempo;
  }
  function decide(r) {
    r.think = .12 + ctx.rng() * .19;
    const danger = items.find(q => q.spiky && q.progress > .43);
    const prize = items.find(q => !q.spiky && q.progress > .26);
    // 같은 레인에 넷을 연속으로 보내면 담당 주자가 패턴을 읽고 나머지는 제자리로 돌아간다.
    const first = items[0];
    if (laneStreak >= 4 && first?.lane === lastLane && first.progress > .35) {
      const dodge = r.home === lastLane && first.spiky;
      const dest = dodge ? (lastLane === 1 ? 0 : 1) : r.home;
      hop(r, Math.sign(dest - r.lane));
      return;
    }
    const target = [0, 1, 2].map(i => {
      let cost = Math.abs(r.at - i) * .55 + Math.abs(i - r.home) * .26 + ctx.rng() * .45;
      if (danger?.lane === i) cost += 2.8;
      if (prize?.lane === i) cost -= 1.4;
      if (runners.some(a => a !== r && a.lane === i && a.stun <= 0)) cost += 1.03;
      return cost;
    });
    hop(r, Math.sign(target.indexOf(Math.min(...target)) - r.lane));
  }
  function step(dt) {
    const speed = flow.tempo;
    phase = (phase + dt * speed * 120 / TRAVEL) % 26; pulse -= dt;
    dispatch(flow.sinceGo, dt);
    for (const r of runners) {
      r.stun -= dt; r.wait -= dt; r.think -= dt;
      if (r.stun > 0) continue;
      const key = flow.human(r.p);
      if (key) hop(r, +(key.right || key.pRight) - +(key.left || key.pLeft));
      else if (r.think <= 0) decide(r);
      r.at = approach(r.at, r.lane, dt * 5.5);
    }
    for (const q of items) q.progress += dt * speed / TRAVEL;
    while (items.length && items[0].progress >= 1) {
      const {lane:i, spiky} = items.shift();
      const caught = runners.filter(r => r.stun <= 0 && Math.abs(r.at - i) < .44);
      if (!caught.length) continue;
      if (spiky) {
        for (const r of caught) r.stun = 1.22;
        score = Math.max(0, score - 1); fx.hitStop(56); fx.shake(.35); fx.sfx('hit');
      } else { score++; fx.sfx('coin_one'); }
      pulse = .25; fx.burst(laneX(i), 264, spiky ? ['#F95784',VIOLET] : [GOLD,'#FFFFAF'], 15);
    }
    if (score >= goal || flow.timeUp()) result(flow, [[solo], team], +(score >= goal), `Nectar  ${score} / ${goal}`);
  }
  return {step, beat:[320, 192], goal:`Solo: deny the runners ${goal} nectar. Bombs stun and cost one!`,
    hint:'← → hop lanes   •   Solo: aim and press A on SEND',
    camera(p) {
      const r = runners.find(a => a.p === p);
      return r ? {x:320 + (laneX(r.at) + r.offset - 320) * .31, y:199, zoom:1.21}
        : {x:320 + (carriage - 1) * 16, y:185, zoom:1.16};
    },
    world(g, t, sprite, reserve) {
      for (let i = 0; i < 3; i++) belt(g, laneX(i), phase, lane === i);
      pill(g, 130, 111, 380, 14, {top:'#FFEDAF', bottom:'#885126', border:'#62391E'});
      const x = laneX(carriage);
      sprite(solo, x, 120, 40, {moving:carriage !== lane, flip:lane < carriage, action:items.some(q => q.progress < .2)});
      pill(g, x - 35, 113, 70, 16, {border:'#472638', top:'#FFCD59', bottom:'#CE6138'});
      polygon(g, [[x - 9,118], [x + 9,118], [x,132]], '#FFF4B1');
      for (const q of items) {
        const u = laneX(q.lane), y = 137 + 127 * q.progress;
        oval(g, u, y + 11, 14, 4, '#40203065');
        if (q.spiky) bomb(g, u, y, 14, t, true); else nectar(g, u, y, t);
        reserve(u, y - 2, 20, 19);
      }
      for (const r of runners) {
        const u = laneX(r.at) + r.offset, lift = 14 * Math.abs(Math.sin(Math.PI * r.at));
        oval(g, u, 303, 19, 5, '#321D3B91', tagColor(r.p), 2);
        sprite(r.p, u, 302 - lift, 42, {air:lift > 1, flip:r.lane < r.at, stars:r.stun > 0, alpha:r.stun > 0 ? .67 : 1});
      }
    },
    hud(g, viewer) {
      const hot = isBomb(), ready = flow.playing && flow.sinceGo >= release - .1 && flow.left >= TRAVEL / flow.tempo + .02;
      plaque(g, 115, `${hot ? 'BOMB' : 'NECTAR'}   ${ready ? (viewer ? 'C • SEND' : 'A • SEND') : 'NEXT'}`, hot ? VIOLET : GOLD, 174);
      if (hot) bomb(g, 44, 18, 8, flow.sinceGo, true); else { g.save(); g.translate(44, 17); g.scale(.57,.57); nectar(g, 0, 0, flow.sinceGo); g.restore(); }
      plaque(g, 524, `NECTAR     ${score} / ${goal}`, pulse > 0 ? '#FFFFFF' : GOLD);
    },
  };
}

export default {
  id:'ambrosia-conveyor', kind:'1v3', title:'Ambrosia Conveyor', durationSec:PLAY + 5.2,
  rules:'Solo: vary lanes! Aim bombs at runners, nectar away. Unsent nectar goes to the team! Runners: catch gold at the green line. Bombs stun and steal one.',
  controls:'← → hop. Solo: arrows or mouse to aim, A to send.',
  create:ctx => teamRound(ctx, PLAY, (fx, flow) => conveyor(ctx, fx, flow)),
};

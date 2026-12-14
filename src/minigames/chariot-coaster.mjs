import {clamp, splitPairs, tagColor} from './lib-b/common.mjs';
import {line, oval, star} from './token-rush.mjs';
import {halo, pill, polygon, wings} from '../ui/draw.mjs';
import {plaque, result, teamRound} from './ambrosia-conveyor.mjs';

const PLAY = 26, FINISH = 3780, BEND = 440, WARN = 252;
const TRIM = ['#77E8FF','#FFB995'], PAINT = ['#1A62DE','#D42D51'];
const GOLD = '#FFDC75', INK = '#391F39';
const arrow = dir => dir < 0 ? '◀' : '▶';

// 진행 거리 하나로 두 레일과 모든 침목을 투영한다. 큰 격차도 원근으로 압축해 두 팀을 같은 화면에 둔다.
function track(turns, centre) {
  const bend = z => {
    const turn = turns[Math.round(z / BEND) - 1];
    return turn ? 43 * turn.dir * Math.cos(Math.PI * (z - turn.z) / BEND) ** 2 : 0;
  };
  const height = z => 244 - 53 * Math.tanh((z - centre) / 127);
  const point = (side, y, edge = 0) => {
    const s = (y - 102) / 142, z = centre + (244 - y) * 2.4;
    return [320 + (side ? 1 : -1) * (31 + 68*s) + bend(z) + edge * (11 + 31*s), y];
  };
  function pos(side, z) {
    const [x,y] = point(side, height(z));
    return {x,y};
  }
  return {pos, point, height};
}

function bridge(g, side, centre, rails) {
  const point = (y, edge) => rails.point(side, y, edge);
  const path = edge => Array.from({length:34}, (_,i) => point(102 + i*9, edge));
  const bed = (e,c) => polygon(g, [...path(-e), ...path(e).reverse()], c);
  bed(1.13, '#452941'); bed(1, '#885347'); bed(.83, '#45273F');
  const shift = (centre / 2.4) % 16;
  for (let y=102+shift; y<392; y+=16) {
    const a = point(y,-1.12), b = point(y,1.12);
    line(g, INK, 8, ...a, ...b); line(g,'#BC7943',5,...a,...b);
    line(g,'#FFBB72',1.5,a[0],y-2,b[0],y-2);
  }
  for (const e of [-.78,.78]) {
    const rail = path(e).flat();
    for (const [w,c] of [[9,'#4A2938'],[6,'#C27E37'],[3,'#FFF299']]) line(g,c,w,...rail);
  }
  const goalY = rails.height(FINISH);
  if (FINISH - centre < 300) {
    for (let i=0; i<10; i++) for (let j=0; j<2; j++) {
      const y = goalY + (j-1)*7, a = -1+i*.2;
      polygon(g,[point(y,a),point(y,a+.2),point(y+7,a+.2),point(y+7,a)],(i+j)%2 ? '#FFF7DA' : INK);
    }
  }
}

function chariot(g, cart, x, y, t, sprite) {
  const {side, riders, turbo, skid} = cart, paint = PAINT[side], trim = TRIM[side];
  const lean = riders.reduce((s,r) => s+r.dir,0) / riders.length;
  oval(g,x,y+13,58,12,'#22113288');
  for (const d of [-1,1]) {
    const u = x+d*36;
    if (turbo > 0) {
      halo(g,u,y+19,20,'#FFF581',.93,36);
      polygon(g, [[u-9,y+8],[u+9,y+8],[u,y+41+7*Math.cos(t*40)]], '#FF8438');
      polygon(g, [[u-5,y+10],[u+5,y+10],[u,y+31+5*Math.cos(t*40)]], '#FFFEAD');
    }
    oval(g,u,y+5,12,16,INK,GOLD,2); oval(g,u,y+5,7,11,paint,'#E5A552',2);
    const a=t*cart.speed*.06;
    line(g,GOLD,2,u+6*Math.sin(a),y+5+8*Math.cos(a),u-6*Math.sin(a),y+5-8*Math.cos(a));
  }
  const u = x + lean * 5 + Math.sin(40*t) * clamp(skid*9, 0, 4);
  pill(g,u-51,y-30,102,38,{border:INK,top:GOLD,bottom:'#8F402C',lineWidth:3});
  for (const [i,r] of riders.entries()) {
    const v = u + (i - (riders.length-1)/2)*45;
    // 짧은 펌프의 정점부터 내려온다. 구형 4장 시트는 원래의 점프를 유지한다.
    const extended = r.p.frames?.length > 4;
    sprite(r.p,v+r.dir*5,y-13-r.pump*43,39,{air:r.pump>.05,flip:r.dir < 0,stars:skid>0,
      action:extended && r.pump>.05,falling:extended && r.pump>0 && r.pump<=.05});
    const h = y-19+r.pump*54;
    line(g,INK,6,v,y-4,v,h); line(g,GOLD,3,v,y-4,v,h);
    line(g,INK,7,v-9,h,v+9,h); line(g,tagColor(r.p),4,v-8,h,v+8,h);
  }
  wings(g,u,y-4,44,23,GOLD);
  pill(g,u-48,y-12,96,24,{border:INK,top:trim,bottom:paint,lineWidth:2.5});
  line(g,GOLD,3,u-42,y-6,u-14,y+3,u+14,y+3,u+42,y-6);
  oval(g,u,y,14,14,paint,GOLD,2);
  star(g,u,y,10,skid>0 ? '#FFB692' : '#FFF3AF',5,.5);
}

function race(ctx, fx, flow) {
  const teams = splitPairs(ctx.players);
  const turns = Array.from({length:Math.floor(FINISH/BEND)}, (_,i) => ({dir:ctx.rng() < .5 ? -1 : 1, z:(i+1)*BEND}));
  const carts = teams.map((team,side) => ({side, z:0, speed:74, turn:0, turbo:0, skid:0, last:null, lastT:-1, sync:0, soundT:-1,
    riders:team.map((p,i) => ({p, dir:0, pump:0, next:.04+i*.09+ctx.rng()*.08, react:0, aim:0})),
  }));
  const centre = () => (carts[0].z + carts[1].z) / 2;
  const warning = c => turns[c.turn]?.z - c.z <= WARN ? turns[c.turn] : null;
  function drive(c, dt) {
    const t = flow.sinceGo, turn = warning(c);
    c.turbo -= dt; c.skid -= dt;
    for (const r of c.riders) {
      r.pump = Math.max(0, r.pump - dt);
      const key = flow.human(r.p);
      let push;
      if (key) {
        push = key.pA; r.dir = +(key.right || key.pRight) - +(key.left || key.pLeft);
      } else {
        push = t >= r.next;
        if (push) r.next = t + .134 + .085 * ctx.rng();
        if (turn && !r.aim) {
          r.aim = (ctx.rng() < .86 ? 1 : -1) * turn.dir;
          r.react = .26 + ctx.rng() * .61;
        }
        r.dir = r.aim && (r.react -= dt) <= 0 ? r.aim : 0;
      }
      if (push && !r.pump) {
        r.pump = .106;
        const alternating = c.last !== r && t - c.lastT < .18;
        const strength = alternating || c.riders.length === 1 ? 15 : 9;
        c.speed = Math.min(235, c.speed + strength / c.riders.length);
        c.last = r; c.lastT = t;
        if (!r.p.cpu && alternating && t - c.soundT > .28) { c.soundT = t; fx.sfx('throw', c.side); }
      }
    }
    // 두 사람이 진입 직전까지 0.18초 이상 함께 기울여야 한다.
    c.sync = turn && c.riders.every(r => r.dir === turn.dir) ? c.sync+dt : 0;
    c.speed += (70 - c.speed) * .64 * dt;
    const rival = carts[1 - c.side];
    const draft = rival && rival.z - c.z > 45 ? 1.07 : 1;
    const overdrive = flow.left <= 5 ? 1.56 : 1.38;
    c.z += c.speed * (c.turbo > 0 ? overdrive : c.skid > 0 ? .56 : 1) * draft * dt * flow.tempo;
    if (turn && c.z >= turn.z) {
      const success = c.sync >= .18;
      if (success) c.turbo = flow.left <= 5 ? .96 : .81; else { c.skid = .52; c.speed *= .82; }
      c.turn++; c.sync = 0;
      for (const r of c.riders) r.aim = 0;
      const pos = track(turns,centre()).pos(c.side,c.z);
      fx.burst(pos.x,pos.y,success ? [GOLD,'#FFFFFF'] : [INK,'#FFA365'],15);
      fx.sfx(success ? 'power_shot' : 'wrong', c.side);
      if (!success) fx.shake(.18);
    }
  }
  function step(dt) {
    for (const c of carts) drive(c,dt);
    if (flow.timeUp() || carts.some(c => c.z >= FINISH)) {
      const margin = carts[0].z - carts[1].z;
      const win = margin ? +(margin < 0) : +(ctx.rng() < .5);
      result(flow,teams,win,`${win ? 'Red' : 'Blue'} wins by ${Math.round(Math.abs(margin))} m`);
    }
  }
  return {step, goal:'Race the sky rails. Lean together for a turbo turn!',
    hint:'Alternate A taps   •   Both hold ← or → until the turn', beat:[320,104],
    camera(p) {
      const c = carts.find(a => a.riders.some(r => r.p === p));
      const a = track(turns, centre()).pos(c.side, c.z);
      const seat = c.riders.findIndex(r => r.p === p) - (c.riders.length - 1) / 2;
      return {zoom:1.35, x:320 + (a.x - 320)*.095 + seat*9, y:210 + (a.y - 244)*.16};
    },
    world(g,t,sprite) {
      const z = centre(), rails = track(turns,z);
      for (const c of carts) bridge(g,c.side,z,rails);
      halo(g,320,100,170,'#FFCA92',.78,42);
      for (const c of carts) {
        const a = rails.pos(c.side,c.z);
        chariot(g,c,a.x,a.y,t,sprite);
      }
    },
    hud(g, viewer) {
      for (const c of carts) {
        const turn = warning(c), x=c.side ? 507 : 133, color=TRIM[c.side];
        const state = turn ? `${arrow(turn.dir)} LEAN ${arrow(turn.dir)}` : c.turbo > 0 ? 'TURBO!' : c.skid > 0 ? 'SKID!' : viewer ? 'PUMP C' : 'PUMP A';
        const lit = c.sync >= .18 || c.turbo > 0;
        plaque(g,x,`${Math.max(0,Math.ceil(FINISH-c.z))} m    ${state}`,lit ? GOLD : color,202);
        if (turn) {
          const left=x-80;
          pill(g,left,31,160,8,{fill:INK,border:color,gloss:false});
          const w=156 * clamp((turn.z-c.z)/WARN,0,1);
          if (w > 5) pill(g,left+2,33,w,4,{fill:lit ? GOLD : color,gloss:false});
        }
      }
    },
  };
}

export default {
  id:'chariot-coaster', kind:'2v2', title:'Chariot Coaster', durationSec:PLAY + 5.2,
  rules:'Pump in turns to go faster. Both riders must hold the arrow into each bend for turbo. Miss it and skid! Cross first or lead at the horn.',
  controls:'Tap A to pump. Hold ← or → together on curves.',
  create:ctx => teamRound(ctx, PLAY, (fx, flow) => race(ctx, fx, flow)),
};

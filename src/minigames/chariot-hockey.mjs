import {clamp, splitPairs} from './lib-b/common.mjs';
import {contacts, line, oval, star, unit} from './token-rush.mjs';
import {gradient, halo, pill, polygon, roundRectPath, wings} from '../ui/draw.mjs';
import {plaque, result, teamRound} from './ambrosia-conveyor.mjs';

// 폭과 깊이가 다른 등각 투영은 그림에만 사용한다. 반사와 충돌은 링크 원좌표에서 계산한다.
const W = 780, H = 420, GOAL = 124, PLAY = 22, WIN = 3, R = 12, PAD = 32;
const X = x => 320 + (x - W/2) * .57, Y = y => 217 + (y - H/2) * .49;
const BLUE = ['#1B6DED', '#ADEBFF'], RED = ['#D72D5D', '#FFB6B6'], TEAM = [BLUE, RED];
const INK = '#19254B';

function rink(g, t) {
  const x = X(0), y = Y(0), w = X(W)-x, h = Y(H)-y;
  const ice = gradient(g, x,y,x,y+h,'#D1FBFFF2','#84C6E3E6','#C2F3F8EA','#7EB7DDE0');
  for (const [offset, color] of [[8,'#213A68'],[5,'#658ABA'],[0,ice]]) {
    roundRectPath(g, x, y+offset, w, h, 19); g.fillStyle = color; g.fill();
  }
  for (const [width, c] of [[9,'#324A77'], [6,'#BBDBF8'], [3,'#F3FFFF']]) {
    g.lineWidth=width; g.strokeStyle=c; g.stroke();
  }
  g.save(); g.clip();
  for (let i=0; i<13; i++) {
    const u = x + (i * 107 + t * 7) % (w + 146);
    polygon(g, [[u,y],[u+9,y],[u-145,y+h],[u-168,y+h]], '#FFFFFF23');
  }
  line(g, '#D241776E', 3, 320,y,320,y+h);
  for (const r of [43,39]) oval(g,320,217,r,r*.86,'#DCF5FF5A','#357AA9',1.5);
  star(g,320,217,31,'#427FAB80',8,.5); star(g,320,217,23,'#E2F9FF',8,.5);
  for (let i=0; i<2; i++) {
    const a = i ? x+w : x, d = i ? -1 : 1, c=TEAM[i][0];
    line(g, '#397EAE88', 3, a+d*140, y, a+d*140, y+h);
    oval(g,a,217,53,GOAL*.49,'#FFFFFF72',c,2);
    for (const v of [160,274]) {
      oval(g,a+d*92,v,25,21,null,c+'A6',1.8);
      oval(g,a+d*92,v,4,3.4,c);
    }
  }
  g.restore();
  for (let i=0; i<2; i++) {
    const a = i ? X(W) : x, d = i ? 1 : -1, c = TEAM[i][0];
    const top = Y(H/2-GOAL), bottom = Y(H/2+GOAL), back = a+16*d;
    polygon(g, [[a,top],[back,top+8],[back,bottom-9],[a,bottom]], '#152245DB');
    for (let v=top+5; v < bottom-14; v+=12) line(g, '#F0FDFF83', 1.5, a,v,back,v+11);
    for (const [thick,color] of [[8,INK],[5,c],[1.6,'#FFFFFF']]) {
      line(g, color, thick, a,top,back,top+8,back,bottom-9,a,bottom);
    }
    for (const v of [top,bottom]) oval(g,a,v,5,5,'#FFFFFF',c,2);
  }
}

function disc(g, x, y, r, c, highlight) {
  oval(g,x,y+4,r,r*.67,INK,INK,1.6);
  oval(g,x,y,r,r*.67,gradient(g,x,y-r,x,y+r,highlight,c,c),INK,1.6);
  oval(g,x,y-1,r-3,(r-3)*.67,null,highlight,1.3);
}

function match(ctx, fx, flow) {
  const teams = splitPairs(ctx.players), goals = [0,0], shots = [0,0];
  const players = teams.flatMap((team, side) => team.map((p,i) => ({
    p, side, forward:side ? -1 : 1, keeper:!i && team.length > 1,
    x:side ? W - 86 - i*185 : 86 + i*185, y:H/2 + (i ? 62 : -50),
    aim:0, swing:0, rest:0, think:0, dx:0, dy:0,
  })));
  const puck = {x:W/2,y:H/2,vx:0,vy:0,spin:0,fire:0};
  let faceoff = .56, serve = ctx.rng() < .5 ? -1 : 1, scored = -1;
  function cpu(a) {
    const incoming = a.forward * puck.vx < 0;
    const x = a.side ? W - puck.x : puck.x;
    const target = a.keeper ? 75 : clamp(x - 30, 130, W/2 - PAD);
    const ahead = a.keeper ? .17 : .11;
    const drift = (ctx.rng() - .5) * (a.keeper ? 103 : 76);
    const y = clamp(puck.y + puck.vy * ahead + drift, PAD, H - PAD);
    a.aim = ctx.rng() * 2 - 1;
    a.think = .1 + .14 * ctx.rng();
    return {x:(a.side ? W-target : target)-a.x, y:y-a.y,
      smash:incoming && Math.abs(puck.x - a.x) < 126 && ctx.rng() < .67};
  }
  function move(a, dt) {
    const key = flow.human(a.p);
    a.rest -= dt * flow.tempo; a.swing -= dt; a.think -= dt;
    if (key || a.think <= 0) {
      const intent = key ? {x:+(key.right || key.pRight) - +(key.left || key.pLeft),
        y:+(key.down || key.pDown) - +(key.up || key.pUp), smash:key.pA} : cpu(a);
      const dir = unit(intent.x, intent.y);
      a.dx = dir.x; a.dy = dir.y;
      if (intent.smash && a.rest <= 0) {
        a.swing = .22; a.rest = .85;
        if (key) a.aim = dir.y;
        fx.sfx('throw', a.p.id);
      }
    }
    const speed = a.p.cpu ? (a.keeper ? 229 : 271) : 319;
    a.x += a.dx * speed * dt; a.y += a.dy * speed * dt;
  }
  function strike(a) {
    const offset = (puck.y - a.y) / (PAD + R), power = a.swing > 0;
    const angle = clamp(offset * .91 + (power ? a.aim * .4 : a.dy * .23), -1.02, 1.02);
    const speed = power ? 780 : Math.min(595, Math.hypot(puck.vx,puck.vy) + 24);
    puck.vx = a.forward * speed * Math.cos(angle); puck.vy = speed * Math.sin(angle);
    puck.spin = power ? a.aim * 540 : 0; puck.fire = power ? .55 : 0;
    shots[a.side]++; a.swing = 0;
    fx.sfx(power ? 'power_shot' : 'hit'); fx.burst(X(puck.x),Y(puck.y),TEAM[a.side],power ? 14 : 6);
    if (power) { fx.hitStop(43); fx.shake(.2); }
  }
  function travel(dt) {
    puck.fire -= dt;
    puck.vy = clamp(puck.vy + puck.spin * dt, -650, 650); puck.spin *= .96;
    puck.x += puck.vx * dt; puck.y += puck.vy * dt;
    if (puck.y < R || puck.y > H - R) {
      puck.y = clamp(puck.y, R, H-R); puck.vy *= -1; puck.spin *= -1; fx.sfx('hit');
    }
    for (const a of players) {
      if (a.forward*puck.vx >= 0 || (puck.x-a.x)*a.forward < -8) continue;
      if (Math.hypot(puck.x-a.x,puck.y-a.y) < PAD+R+(a.swing > 0 ? 13 : 0)) { strike(a); break; }
    }
    if (puck.x >= R && puck.x <= W-R) return;
    if (Math.abs(puck.y-H/2) > GOAL-R) {
      puck.x = clamp(puck.x,R,W-R); puck.vx *= -1; fx.sfx('hit'); return;
    }
    scored = +(puck.x < R); goals[scored]++;
    fx.burst(X(puck.x),Y(puck.y),TEAM[scored],25); fx.shake(.4); fx.hitStop(78); fx.sfx('bonus');
    faceoff = 1.05; serve = scored ? -1 : 1;
  }
  function step(dt) {
    for (const a of players) move(a,dt);
    contacts(players, PAD*2, () => {});
    for (const a of players) {
      const start = a.side * W/2;
      a.x = clamp(a.x, start + PAD, start + W/2 - PAD); a.y = clamp(a.y,PAD,H-PAD);
    }
    if (faceoff > 0) {
      faceoff -= dt;
      if (faceoff <= .58) Object.assign(puck,{x:W/2,y:H/2,vx:0,vy:0,fire:0,spin:0});
      if (faceoff <= 0) { puck.vx=serve*432; puck.vy=(ctx.rng()-.5)*620; fx.sfx('throw'); }
    } else travel(dt * flow.tempo);
    if (goals[scored] === WIN || flow.timeUp()) {
      const margin = goals[0]-goals[1] || shots[0]-shots[1] || puck.x-W/2 || serve;
      result(flow,teams,+(margin < 0),`Blue  ${goals[0]} : ${goals[1]}  Red${goals[0] === goals[1] ? '   •   Tie-break' : ''}`);
    }
  }
  return {step, beat:[320,85], goal:'First to 3 goals or lead at the horn!',
    hint:'Move to block   •   Press A on contact + steer to bend shots',
    camera(p) {
      const a = players.find(a => a.p === p);
      // 양쪽 골문을 남기기 위해 가장자리로 갈수록 중점 카메라의 이동 폭을 줄인다.
      return {zoom:1.25, x:320 + 12 * Math.tanh((X((a.x+puck.x)/2)-320) / 95),
        y:208 + 7 * Math.tanh((Y((a.y+puck.y)/2)-217) / 60)};
    },
    world(g,t,sprite,reserve) {
      rink(g,t);
      for (const a of [...players].sort((a,b) => a.y-b.y)) {
        const [c,rim] = TEAM[a.side], x=X(a.x), y=Y(a.y);
        if (a.swing > 0) {
          halo(g,x,y,42,'#FFE982',.95);
          oval(g,x,y,26,20,null,'#FFFA8E',3);
        }
        disc(g,x,y,20,c,rim); wings(g,x,y,14,11,rim);
        sprite(a.p,x,y-2,36,{moving:!!(a.dx||a.dy),north:a.dy<0,action:a.swing>0,flip:!!a.side});
        if (a.rest <= 0) star(g,x,y+7,5,'#FFF491');
      }
      const x = X(puck.x), y = Y(puck.y), hot = puck.fire > 0;
      if (faceoff <= 0) {
        const color = hot ? '#FF8429' : '#FFFFFF';
        const u = X(puck.x-puck.vx*.115), v = Y(puck.y-puck.vy*.115);
        line(g,color+'78',hot ? 13 : 8,u,v,x,y); line(g,'#FFFFFFD9',3,u,v,x,y);
      }
      halo(g,x,y,hot ? 33 : 20,hot ? '#FFAA34' : '#FFFFFF',.84);
      disc(g,x,y,10,hot ? '#FE4B15' : '#191E4A',hot ? '#FFE461' : '#6975A4');
      star(g,x,y,6,'#FFF4BF',5,.52); reserve(x,y,12,12);
    },
    hud(g) {
      for (const [i,c] of TEAM.entries()) {
        const goal = faceoff > 0 && scored === i;
        plaque(g,i ? 525 : 115,`${goal ? 'GOAL!' : i ? 'RED' : 'BLUE'}     ${goals[i]} / ${WIN}`,goal ? '#FFE27A' : c[1]);
      }
    },
  };
}

export default {
  id:'chariot-hockey', kind:'2v2', title:'Chariot Hockey', durationSec:PLAY + 5.2,
  rules:'Defend your half. First to 3 or ahead at the horn wins! Ties go to more returns, then puck territory.',
  controls:'Move the paddle. A: power smash. Steer up or down for spin.',
  create:ctx => teamRound(ctx, PLAY, (fx, flow) => match(ctx, fx, flow)),
};

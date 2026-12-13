// Carry a single treasure back to the illuminated steps of the western vault.
import { clamp, splitSolo, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings, card } from '../ui/draw.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

const DODGE = 0.18, COOLDOWN = 1.2;
const PLAY = 19, RUN = 185, CARRY = 150, GUARD = 198, DOOR = 108;
const REACH = 240 * 1.4, PING = 0.45, JINGLE = 0.9, TACKLE = 0.86;
// 빛의 길이와 반각을 각각 늘린다. 밑변만 늘리면 실제 시야각은 바뀌지 않는다.
const beamWidth = t => REACH * Math.tan(1.4 * Math.atan((112 + 4*Math.sin(t*5)) / 240));
const gold = '#FFBD27', light = '#FFF9C2', brass = '#A65A1F';
const schedule = [4, 8, 12, 14];
const sockets = [[332,146],[333,302],[455,222],[565,142],[567,293],[444,137],[466,304],[571,213]];
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

function badge(g, p, x, y) {
  pill(g, x - 12, y - 7, 24, 14, { border: tagColor(p), gloss: false });
  text(g, `P${seatOf(p) + 1}`, x, y, { color: tagColor(p), size: 10, shadow: false });
}
function disc(g, x, y, r, color) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
}

function treasure(g, x, y, mega, t) {
  g.save(); g.translate(x, y);
  const glow = mega ? '#40FDFF' : '#FFCF2D';
  halo(g,0,0,30 + Math.sin(t*6)*5,glow,0.94);
  if (mega) {
    polygon(g, [[-19,-4],[-10,-15],[10,-15],[19,-4],[0,17]], '#F7FFFF');
    polygon(g, [[-16,-4],[-9,-13],[9,-13],[16,-4],[0,14]], '#2196FC');
    polygon(g, [[-16,-4],[-9,-13],[9,-13],[16,-4]], '#A5FEFF');
    polygon(g, [[-7,-4],[0,-13],[7,-4],[0,14]], '#62F5FC');
    polygon(g, [[-16,-4],[-7,-4],[0,14]], '#2654D7');
    polygon(g, [[-7,-4],[0,-13],[7,-4]], '#FFFFFF');
  } else {
    disc(g,0,1,12.5,'#793B16'); disc(g,0,0,11,light); disc(g,0,0,9.5,gold);
    disc(g,0,0,7,brass); disc(g,0,1,6,'#EE8F0D');
    polygon(g, [[0,-9],[3,-2],[8,0],[3,2],[0,9],[-3,2],[-8,0],[-3,-2]], light);
    disc(g,0,0,3,'#FFFFFF');
  }
  const k = 4 + Math.sin(t*7)*2;
  g.translate(mega ? 13 : 9,-10);
  polygon(g, [[0,-k],[1,-1],[k,0],[1,1],[0,k],[-1,1],[-k,0],[-1,-1]], '#FFFFFF');
  g.restore();
}

function vault(g,t,pulse) {
  const metal = gradient(g,0,90,0,270,light,gold,brass,light,gold);
  halo(g,70,222,120,gold,0.62 + pulse);
  // The carpet spans the entire scoring area. Animated chevrons pull left.
  polygon(g, [[14,150],[84,150],[120,319],[4,319]], gold);
  polygon(g, [[18,151],[80,151],[114,314],[9,314]], gradient(g,0,150,0,315,'#83223C','#EF3653','#A81841'));
  for (let i = 0; i < 3; i++) {
    const x = 46 + 21*i - (t*30)%21;
    polygon(g, [[x,275],[x+10,267],[x+5,275],[x+10,283]], light);
  }
  for (const [r,c] of [[54,brass],[51,light],[47,gold],[40,'#8B4825'],[36,light],[33,'#672E12']]) disc(g,58,172,r,c);
  card(g,25,158,66,96,{r:9,border:brass,fill:gradient(g,0,155,0,255,'#672E12','#FFAF20','#FFFFCB')});
  for (const x of [18,98]) {
    const flutes = gradient(g,x-8,0,x+8,0,brass,light,gold,brass);
    card(g,x-8,165,16,89,{fill:flutes,border:brass,r:4});
    for (const y of [162,170,239,247]) pill(g,x-12,y,24,8,{fill:metal,border:brass});
  }
  wings(g,58,124,10,34,gold); treasure(g,58,124,false,t);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 1 + (i*7)%5; j++) {
    pill(g,21 + i*9,248 - j*4,14,6,{fill:gold,border:brass,gloss:true});
  }
  treasure(g,58,201 + 4*Math.sin(4*t),false,t);
  halo(g,58,252,64,light,0.7 + pulse,18);
}

function dust(g,a) {
  const age = DODGE - a.dash;
  for (let i=1; i<=6; i++) {
    const d = i * 9;
    if (d > age * 373 + 8) break;
    const x = a.x - d*a.dx, y = a.y + 17 - d*a.dy;
    disc(g,x,y-(i%2)*5,8-i*0.8,'#FFF2CFAB');
    disc(g,x-2,y-4-(i%2)*5,4-i*0.4,'#FFFDF2E6');
  }
}

// 같은 삼각형을 바닥 조명, 도둑 판정, 입자 마스크에 쓴다. 충돌 판정과는 별개다.
function inBeam(guard,a,width) {
  const x=a.x-guard.x, y=a.y-guard.y;
  const depth=x*guard.dx+y*guard.dy;
  return depth>=0 && depth<=REACH && Math.abs(x*guard.dy-y*guard.dx)<=depth*width/REACH;
}

function conePath(g,guard,width) {
  g.moveTo(guard.x,guard.y);
  for (const s of [-1,1]) g.lineTo(guard.x+REACH*guard.dx-s*width*guard.dy,
    guard.y+REACH*guard.dy+s*width*guard.dx);
  g.closePath();
}

function lantern(g,guard,width) {
  g.beginPath(); g.rect(-220,-125,1080,610); conePath(g,guard,width);
  g.fillStyle='#090C32CA'; g.fill('evenodd');
  g.save(); g.translate(guard.x,guard.y); g.rotate(Math.atan2(guard.dy,guard.dx));
  halo(g,0,0,68,gold,0.76);
  const beam=gradient(g,0,0,REACH,0,'#FFFED2EC','#FFDD66A6','#FFBF3D5E','#FFC24922');
  polygon(g,[[0,0],[REACH,-width],[REACH,width]],beam);
  for (const s of [-1,1]) polygon(g,[[0,0],[REACH,s*width],[REACH,s*(width-5)]],beam);
  card(g,15,-7,15,14,{r:4,fill:light,border:brass});
  for (const x of [15,27]) pill(g,x,-9,4,18,{fill:gold,border:brass});
  g.restore();
}

// 파동은 도둑을 따라가지 않는다. 마지막 소리의 위치가 사라지기 전에 다음 경로를 예측한다.
function radar(g,origin,t) {
  const u=(t-origin.t)/0.72;
  if (u>=1) return;
  g.save(); g.translate(origin.x,origin.y);
  g.globalAlpha*=1-u*u;
  halo(g,0,0,36,gold,0.7);
  for (const r of [16,27]) {
    g.beginPath(); g.arc(0,0,r+38*u,0,Math.PI*2);
    g.strokeStyle='#522716'; g.lineWidth=5; g.stroke();
    g.strokeStyle=gold; g.lineWidth=3; g.stroke();
    g.strokeStyle=light; g.lineWidth=1; g.stroke();
  }
  g.scale(0.74,0.74); treasure(g,0,0,origin.mega,t);
  g.restore();
}

function ping(g,origin,t) {
  if (!origin || t-origin.t>=PING-1e-9) return;
  const u=(t-origin.t)/PING;
  g.save(); g.translate(origin.x,origin.y+17); g.scale(1,0.48);
  g.globalAlpha*=1-u;
  for (const r of [11,21]) {
    g.beginPath(); g.arc(0,0,r+u*32,0,Math.PI*2);
    g.strokeStyle=light; g.lineWidth=2; g.stroke();
  }
  for (let i=0;i<6;i++) disc(g,Math.cos(i)*23*u,Math.sin(i)*23*u,5*(1-u),light);
  g.restore();
}

// 모서리에 고정한 두 나침반은 목표가 같은 방향에 겹쳐도 따로 읽을 수 있다.
function bearing(g,x,label,from,to,color,near,t) {
  const y=330;
  pill(g,x-58,y-16,116,32,{border:color,lineWidth:2,pulse:near,t});
  text(g,label,x+13,y+1,{color,size:14});
  g.save(); g.translate(x-37,y); g.rotate(Math.atan2(to.y-from.y,to.x-from.x));
  disc(g,0,0,13,near?'#932738':'#101127');
  polygon(g,[[11,0],[-8,-8],[-4,0],[-8,8]],color);
  polygon(g,[[11,0],[-8,-8],[-4,0]],light);
  g.restore();
}

function actor(p,x,y) {
  return { p,x,y,dx:1,dy:0,think:0,stun:0,safe:0,rest:0,dash:0,loot:null,haul:0 };
}

export default {
  id:'gpu-heist', kind:'1v3', title:'Treasure Heist', durationSec:PLAY+5.2,
  rules:'Take gold left. Diamonds count triple! A carrier rings every 0.9s, even in darkness. Guard: follow gold rings and tackle to drop loot.',
  controls:'Move to grab and deliver. Thieves: A dodge-dash. Guard: A tackle.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    const goal = Math.max(4,team.length*4);
    const thieves = team.map((p,i) => actor(p,150,146 + 80*i));
    const guard = actor(solo,380,224); guard.dx = -1;
    const loot = [], places = [2,5,6,7];
    let total = 0, next = 0, pulse = 0;
    function spawn(mega) {
      const free = sockets.map(([x,y]) => ({x,y})).filter(p => loot.every(q => distance(p,q) > 57));
      const k = mega ? places.splice(Math.floor(ctx.rng()*places.length),1)[0] : null;
      const spot = mega ? { x:sockets[k][0], y:sockets[k][1] } : free[Math.floor(ctx.rng()*free.length)];
      if (!spot) return;
      if (mega) {
        const old = loot.findIndex(q => q.mega && !q.air);
        if (old >= 0) loot.splice(old,1);
        const displaced = loot.find(q => distance(q,spot)<45);
        if (displaced && free.length) Object.assign(displaced,free[0]);
        fx.sfx('coin_big'); fx.burst(spot.x,spot.y,'#ACFFFF',12);
      }
      loot.push({ ...spot, mega, air:0 });
    }
    for (const i of [0,1,3,4]) loot.push({x:sockets[i][0], y:sockets[i][1], mega:false, air:0});

    function cpu(a) {
      a.think = a === guard ? 0.24 + 0.2 * ctx.rng() : 0.12 + 0.16 * ctx.rng();
      if (a === guard) {
        const t = flow.sinceGo, width = beamWidth(t);
        let target, cost = Infinity;
        for (const r of thieves) {
          // 경비 CPU도 보이지 않는 도둑의 현재 좌표를 읽지 않고 마지막 파동을 따라간다.
          const seen = inBeam(a,r,width);
          if (seen && r.safe > 0) continue;
          const clue = seen ? r : r.echo || (r.ping && t-r.ping.t < PING ? r.ping : null);
          if (!clue) continue;
          const bag = seen ? r.loot : r.echo;
          const x = clue.x - (bag ? 24 + (seen ? 0 : (t-clue.t)*CARRY) : 0);
          const d = Math.hypot(x-a.x,clue.y-a.y), v = d - (bag ? bag.mega ? 330 : 170 : 0);
          if (v < cost) { cost = v; target = [x-a.x,clue.y-a.y,d]; }
        }
        if (!target) return [250-a.x,222-a.y,false];
        return [target[0],target[1],target[2] < 108 && ctx.rng() < 0.45];
      }
      let target = {x:62,y:clamp(a.y,157,295)}, cost = Infinity;
      if (!a.loot) for (const q of loot) {
        const crowded = thieves.some(b => b !== a && b.target === q && !b.loot);
        const v = distance(a,q) - (q.mega ? 118 : 0) + (crowded ? 178 : 0) + (q.air > 0 ? 90 : 0);
        if (v < cost) { target = q; cost = v; }
      }
      a.target = target;
      let dx = target.x-a.x, dy = target.y-a.y;
      if (distance(a,guard) < 101 && a.safe <= 0 && guard.rest < 0.43) {
        const side = a.y < 150 ? 1 : a.y > 287 ? -1 : a.y > guard.y ? 1 : -1;
        dy += side * (Math.abs(dx)*0.92 + 24);
        if (a.rest <= 0 && distance(a,guard) < 80 && ctx.rng() < 0.28) return [dx,dy,true];
      }
      return [dx,dy,false];
    }

    function move(a,dt) {
      const key = flow.human(a.p);
      a.stun -= dt; a.safe -= dt; a.dash -= dt; a.rest -= dt; a.think -= dt;
      if (a.stun > 0) return;
      if (a.dash <= 0 && (key || a.think <= 0)) {
        const [x,y,action] = key ? [Number(key.right)-Number(key.left),Number(key.down)-Number(key.up),key.pA] : cpu(a);
        const d = Math.hypot(x,y);
        if (d) { a.dx = x/d; a.dy = y/d; }
        a.moving = d > 0;
        const neutral = key && !(key.left || key.right || key.down || key.up);
        if (action && a.rest <= 1e-9 && (d || neutral)) {
          if (a === guard) {
            a.dash = 0.22; a.rest = TACKLE;
          } else {
            a.dash = DODGE; a.rest = COOLDOWN;
            // Only the opening frames slip past a tackle. A late collision still drops loot.
            a.safe = Math.max(a.safe, 0.14);
            a.ping={x:a.x,y:a.y,t:flow.sinceGo};
          }
          fx.sfx('jump',a.p.id); fx.squash(a.p.id,'jump');
        }
      }
      const v = a.dash > 0 ? (a === guard ? 518 : 373) : !a.moving ? 0 : a === guard ? GUARD : a.loot ? CARRY : RUN;
      a.x = clamp(a.x + dt*v*a.dx*flow.tempo, a === guard ? 119 : 72,606);
      a.y = clamp(a.y + dt*v*a.dy*flow.tempo,112,326);
    }

    function knockLoose(r) {
      r.safe = 1.45; r.stun = r.loot ? 1.1 : 0.68; r.dash = 0;
      r.x = Math.min(604,r.x + 23); r.think = 0;
      if (r.loot) {
        const q = r.loot; r.loot = null;
        Object.assign(q,{ x:r.x,y:r.y,air:0.58, vx:r.x > 505 ? -172 : 178, vy:r.y < 220 ? 104 : -104 });
        loot.push(q); fx.sfx('coin_lose');
      } else fx.sfx('hit');
      fx.burst(r.x,r.y,[light,gold],11); fx.shake(0.31); fx.hitStop(60);
    }

    function step(dt) {
      pulse = Math.max(0,pulse-dt);
      if (next < schedule.length && flow.sinceGo >= schedule[next]) { spawn(true); next++; }
      for (const q of loot) if (q.air > 0) {
        q.air = Math.max(0,q.air-dt); q.x += q.vx*dt; q.y += q.vy*dt;
        if (!q.air) fx.burst(q.x,q.y,light,5);
      }
      move(guard,dt);
      for (const r of thieves) {
        move(r,dt);
        if (r.safe <= 0 && guard.dash > 0 && distance(r,guard) < 48) knockLoose(r);
        if (r.loot && r.x <= DOOR && r.y >= 144) {
          const value = r.loot.mega ? 3 : 1;
          total += value; r.haul += value; pulse = 0.5; r.loot = null; r.think = 0;
          fx.sfx('coin_gain',r.p.id); fx.burst(65,231,[gold,light],16); fx.squash(r.p.id,'land');
        }
      }
      // Closest thief takes a contested pickup. An exact tie consumes one seeded draw.
      for (let i = loot.length-1; i >= 0; i--) {
        const q = loot[i]; if (q.air > 0) continue;
        const near = thieves.filter(r => !r.loot && r.stun <= 0 && distance(r,q) < 23);
        if (!near.length) continue;
        const d = Math.min(...near.map(r => distance(r,q)));
        const tied = near.filter(r => distance(r,q) === d);
        const r = tied.length === 1 ? tied[0] : tied[Math.floor(ctx.rng()*tied.length)];
        r.loot = loot.splice(i,1)[0]; r.think = 0; fx.sfx('coin_one',r.p.id); fx.burst(q.x,q.y,gold,7);
      }
      if (loot.filter(q => !q.mega).length < 4) spawn(false);
      // 첫 신호는 획득음과 동시에, 그 뒤에는 운반 중에만 고정 틱으로 남긴다.
      for (const r of thieves) {
        if (!r.loot) { r.echo = null; continue; }
        if (!r.echo || flow.sinceGo - r.echo.t >= JINGLE - 1e-9) {
          if (r.echo) fx.sfx('coin_one', 'radar');
          r.echo = {x:r.x, y:r.y, t:flow.sinceGo, mega:r.loot.mega};
        }
      }
      const won = total >= goal;
      if (flow.timeUp() || won) {
        const ids = [...thieves].sort((a,b) => b.haul-a.haul).map(a => a.p.id);
        flow.finish({winners:won ? ids : [solo.id], ranking:won ? [...ids,solo.id] : [solo.id,...ids]},
          `${won ? 'Treasure delivered!' : 'Guard held the vault!'}   ${total} / ${goal}`);
      }
    }

    function draw(g) {
      const t = Math.max(0,flow.sinceGo), seat=ctx.viewerSeat;
      const camera=!flow.carding && (seat===seatOf(solo) ? guard : thieves.find(a=>seatOf(a.p)===seat));
      const guardView=camera===guard, zoom=guardView ? 1.05 : 1.28;
      // 경비는 양 끝의 파동까지 보이도록 시야를 제한하고, 도둑은 자신을 따라간다.
      const cx=camera && clamp(camera.x,320/zoom,640-320/zoom);
      const cy=camera && clamp(camera.y-30,180/zoom,360-180/zoom);
      if (camera) {
        g.save(); g.translate(320,180); g.scale(zoom,zoom);
        g.translate(-cx,-cy);
      }
      drawBg(g,ctx,640,360,() => disc(g,320,180,390,'#17315A'));
      if (!flow.carding) {
        fx.beginWorld(g); vault(g,t,pulse);
        const width=beamWidth(t);
        for (const q of loot) {
          const bounce = q.air > 0 ? (60*q.air + 36*Math.abs(Math.sin(q.air*10.83))) : 3*Math.sin(t*5+q.x);
          shadow(g,q.x,q.y+10,21); treasure(g,q.x,q.y-6-bounce,q.mega,t);
        }
        if (guardView) {
          lantern(g,guard,width);
          for (const a of thieves) {
            ping(g,a.ping,t);
            if (a.echo) radar(g,a.echo,t);
          }
        }
        const seen = guardView ? thieves.filter(a=>inBeam(guard,a,width)) : thieves;
        const actors = [guard,...seen].sort((a,b) => a.y-b.y);
        const bodies = actors.map(a => ({x:a.x, y:a.y+22, h:a===guard?58:50}));
        for (const a of seen) if (a.loot) bodies.push({x:a.x,y:a.y-43,h:41});
        const slot = tagSlots(bodies);
        for (const a of actors) {
          const x = a.x, y = a.y, boss = a === guard;
          if (boss) {
            halo(g,x,y+16,50,'#FF2244',1,16);
            for (let i=1;i<=4 && a.dash>0;i++) disc(g,x-i*11*a.dx,y-i*11*a.dy,19-i*3,'#FF8E5E88');
          }
          if (!boss && a.dash>0 && !guardView) dust(g,a);
          shadow(g,x,y+20,31);
          drawActor(g,fx,a.p,x,y+20,{h:boss ? 50 : 42,t,flip:a.dx<0,moving:a.moving,north:a.dy<0,
            action:a.dash>0,hurt:a.stun>0});
          // Fan contested tags to opposite sides; bodies stay on their exact collision positions.
          const near = actors.find(b => b!==a && Math.abs(b.x-x)<37 && Math.abs(b.y-y)<45);
          const side = near ? Math.sign(x-near.x) || Math.sign(a.p.index-near.p.index) : 0;
          const [u,v] = slot(clamp(x+side*42,22,618),y-(boss ? 39 : a.stun>0 ? 46 : 30),28);
          // 상단 점수판까지 올라간 이름표는 얼굴 옆에 붙인다. 화면 밖의 주인 없는 표시는 생략한다.
          const top=camera && cy-132/zoom, beside=camera && v-6 < top;
          const tagX=beside ? x+(x<cx ? 37 : -37) : u;
          const tagY=beside ? Math.max(y,top) : v-6;
          const visible=!camera || (Math.abs(x-cx)<320/zoom && Math.abs(y-cy)<180/zoom);
          if (visible && !beside && Math.abs(u-x)>20) {
            const sign = Math.sign(u-x);
            g.beginPath(); g.moveTo(u-sign*10,v-4); g.lineTo(x+sign*16,y-18);
            g.strokeStyle = tagColor(a.p); g.lineWidth = 1.5; g.stroke();
          }
          if (visible) {
            badge(g,a.p,tagX,tagY);
            const ready = a.rest <= 1e-9;
            disc(g,tagX+11,tagY-5,4,'#191831');
            if (ready) disc(g,tagX+11,tagY-5,2.7,'#65FFDE');
            else {
              g.beginPath(); g.arc(tagX+11,tagY-5,2.6,-Math.PI/2,Math.PI*(1.5-2*a.rest/(boss ? TACKLE : COOLDOWN)));
              g.strokeStyle = '#65FFDE'; g.lineWidth = 1.5; g.stroke();
            }
          }
          if (a.loot) {
            const high = camera && y-62 < top+6;
            treasure(g,high ? x+(x<cx ? 38 : -38) : x,high ? Math.max(top+6,y-22) : y-62+Math.sin(t*8)*2,a.loot.mega,t);
          }
          if (boss) {
            // Enamel shield with a golden edge, right beside the guard.
            g.save(); g.translate(x+21,y+9);
            polygon(g,[[-12,-10],[0,-14],[12,-10],[10,4],[0,13],[-10,4]],light);
            polygon(g,[[-9,-8],[0,-11],[9,-8],[8,3],[0,10],[-8,3]],a.rest>0?'#783748':'#F22E45');
            polygon(g,[[-5,-2],[0,-8],[5,-2],[0,5]],gold); g.restore();
          }
          if (a.stun>0) for (let j=0;j<3;j++) {
            const k = j*2.094 + t*10;
            text(g,'★',x+17*Math.cos(k),y-32+Math.sin(k)*4,{color:gold,size:13});
          }
        }
        if (guardView) {
          g.beginPath(); conePath(g,guard,width); g.clip();
          fx.drawOverlay(g);
        }
        fx.endWorld(g);
        if (!guardView) fx.drawOverlay(g);
        if (camera) g.restore();
        if (flow.phase !== 'slow') {
          if (camera && camera!==guard) {
            bearing(g,76,'VAULT',camera,{x:62,y:clamp(camera.y,157,295)},gold,!!camera.loot,t);
            bearing(g,564,'GUARD',camera,guard,'#FF9081',distance(camera,guard)<100,t);
          }
          fx.drawTimer(g,320,18,flow.clockLeft);
          pill(g,15,6,127,26,{border:gold,pulse:pulse>0,t}); treasure(g,35,19,false,t);
          text(g,`${total} / ${goal}`,91,19,{size:16,color:light});
          pill(g,478,6,150,26,{border:'#FFBBA9'}); treasure(g,499,20,true,t);
          text(g,'×3',529,19,{color:'#98FCFF',size:14});
          text(g,`Guard P${seatOf(solo)+1}`,583,19,{color:'#FFAD97',size:12});
        }
      }
      const thiefView=camera && camera!==guard;
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,
        thiefView ? 'C: dodge-dash    •    Loot rings every 0.9s!' : camera ? 'Follow gold rings    •    C: tackle' : 'Thieves: A dodge-dash   •   Guard: A tackle',
        [{s:thiefView ? `Carry ${goal} gold to the vault!` : `Thieves: carry ${goal} gold left!     Guard: tackle the carriers!`}],
        thiefView ? {x:385,y:66,w:235,numX:501,numY:149,numSize:36} :
          {x:125,y:42,w:390,numX:camera ? 460 : 320,numY:flow.playing ? 65 : 218,numSize:36});
    }
    return { update(dt) { flow.update(dt,step); return flow.done ? flow.result : null; }, draw, dispose() { loot.length = 0; } };
  },
};
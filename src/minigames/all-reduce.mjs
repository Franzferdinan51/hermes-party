import { clamp, splitPairs, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, card, roundRectPath } from '../ui/draw.mjs';
import { actionCamera } from './context-overflow.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

const PLAY = 21, COLS = 8, ROWS = 6, W = 63, H = 44, X = 68, Y = 78;
const COOLDOWN = 1.5, BOMB_PERIOD = 4;
const gold = '#FFCB35';
const paint = ['#187BFF','#FF384F'], shine = ['#83DBFF','#FFA07B'], ink = ['#1546AC','#AB1742'];
const col = x => Math.floor((x-X)/W), row = y => Math.floor((y-Y)/H);
const tile = (i,j) => i>=0 && i<COLS && j>=0 && j<ROWS ? j*COLS+i : -1;
const cx = k => X + (k%COLS+.5)*W, cy = k => Y + (Math.floor(k/COLS)+.5)*H;

function badge(g, p, x, y) {
  pill(g, x - 12, y - 7, 24, 14, { border: tagColor(p), gloss: false });
  text(g, `P${seatOf(p) + 1}`, x, y, { color: tagColor(p), size: 10, shadow: false });
}
function disc(g, x, y, r, color) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
}
function line(g, x, y, u, v, color, width) {
  g.beginPath(); g.moveTo(x, y); g.lineTo(u, v);
  g.lineWidth = width; g.strokeStyle = color; g.stroke();
}

// 중앙과 가장자리 안쪽을 번갈아 사용해 항상 아홉 칸을 덮는다.
const centers = [tile(3,2),tile(4,2),tile(3,3),tile(4,3)];
const flanks = [tile(1,1),tile(6,1),tile(1,4),tile(6,4),tile(1,2),tile(6,3),tile(1,3),tile(6,2)];

function goldenBomb(g,k,t) {
  const x=cx(k), y=cy(k);
  shadow(g,x,y+13,33);
  g.save(); g.translate(x,y-2+Math.sin(t*7)*3);
  halo(g,0,0,37,gold,.9);
  disc(g,0,0,17,'#4A2150');
  disc(g,0,0,15,gradient(g,0,-14,0,15,'#FFFAC2',gold,'#EC7218'));
  pill(g,-6,-18,12,6,{fill:gold,border:'#56254D'});
  line(g,0,-18,6,-24,'#522341',3);
  const d=6+2*Math.sin(t*26);
  polygon(g,[[6,-24-d],[8,-26],[6+d,-24],[8,-22],[6,-24+d],[4,-22],[6-d,-24],[4,-26]],'#FFFFCF');
  for (let i=0;i<6;i++) disc(g,7*Math.cos(i*1.05),7*Math.sin(i*1.05),i%2?3:4,'#FFF7CC');
  disc(g,0,1,7,'#FFF7CC'); disc(g,-3,1,4,paint[0]); disc(g,3,1,4,paint[1]);
  g.restore();
}

function paving(g,tiles,t) {
  card(g,X-7,Y-7,COLS*W+14,ROWS*H+16,{r:12,top:'#FFEDBC',bottom:'#AA8255',border:'#684F42',rivets:true});
  const marble=gradient(g,0,Y,0,350,'#FFFEF4','#FFEBD1','#E8D3BB');
  const wet=paint.map((c,i)=>gradient(g,0,Y,0,350,shine[i],c,c,ink[i]));
  for(const [k,q] of tiles.entries()) {
    const x=cx(k)-W/2, y=cy(k)-H/2, team=q.team;
    roundRectPath(g,x+1,y+1,W-2,H-2,5);
    g.fillStyle=team<0 ? marble : wet[team]; g.fill();
    g.strokeStyle=team<0?'#C5AE87':ink[team]; g.lineWidth=1; g.stroke();
    line(g,x+5,y+3,x+W-6,y+3,team<0?'#FFFFFF':shine[team],2);
    line(g,x+5,y+H-3,x+W-6,y+H-3,team<0?'#CDB999':ink[team],2);
    if (team<0) {
      const u=x+9+(k*11)%17;
      polygon(g,[[u,y+5],[u+8,y+19],[u+13,y+18],[u+20,y+27],[u+12,y+20],[u+7,y+21]],'#AD865834');
    } else {
      // Wet scalloped edges and flecks, not an opaque UI grid.
      const dx = 4*Math.cos(k*3.7), dy = 4*Math.sin(k*2.6);
      disc(g,x+18+dx,y+17+dy,10,paint[team]); disc(g,x+29,y+24,13,paint[team]);
      disc(g,x+41+dx,y+19-dy,11,paint[team]); disc(g,x+48,y+11,3,shine[team]);
      disc(g,x+9,y+8,2,'#FFFFFF87');
      polygon(g,[[x+7,y+32],[x+47,y+6],[x+54,y+6],[x+17,y+32]],'#FFFFFF23');
      const age=t-q.when;
      if(age<.21) {
        halo(g,x+32,y+22,35,shine[team],1-age/.21);
        for(let i=0;i<6;i++) {
          const a=i*Math.PI/3+k;
          disc(g,x+32+Math.cos(a)*(15+108*age),y+22+Math.sin(a)*(14+57*age),5-16*age,paint[team]);
        }
      }
    }
  }
}

function brush(g,r,x,y) {
  const s=r.x>530?-1:r.x<103?1:r.dx<0?1:-1;
  g.save(); g.translate(x+s*15,y-9); g.scale(s,1); g.rotate(r.dash>0?-.4:0);
  line(g,0,0,14,-23,'#542442',6); line(g,0,0,14,-23,'#FFCA73',3);
  const color=paint[r.side];
  line(g,0,0,0,8,'#542442',4);
  pill(g,-15,4,30,13,{border:'#542442',fill:gradient(g,0,4,0,17,shine[r.side],color,ink[r.side]),lineWidth:2});
  line(g,-10,7,9,7,'#FFFFFFB8',2);
  if (r.dash>0) for (const d of [-9,1,10]) disc(g,d,18,3,color);
  g.restore();
}

// 화면 밖 인물은 팀색 화살표와 실제 좌석 번호로 표시한다. 같은 변에 몰린 표식은 겹치지 않게 쌓는다.
function edgeArrows(g, camera, viewer, players) {
  const used = [];
  for (const r of players) {
    if (r === viewer) continue;
    const { x, y } = camera.toScreen(r.x, r.y - 14);
    if (x >= 0 && x <= 640 && y >= 32 && y <= 360) continue;
    const dx = x - 320, dy = y - 196;
    const k = Math.min(288 / Math.abs(dx), 132 / Math.abs(dy));
    let u = Math.round(320 + k * dx), v = Math.round(196 + k * dy);
    const side = u === 32 || u === 608;
    const du = u > 320 ? -44 : 44, dv = v > 196 ? -38 : 38;
    while (used.some(p => Math.abs(p.x-u) < 43 && Math.abs(p.y-v) < 37)) {
      if (side) v += dv;
      else u += du;
    }
    used.push({ x:u, y:v });
    const color = shine[r.side];
    g.save(); g.translate(u, v); g.rotate(Math.atan2(dy, dx));
    polygon(g, [[24, 0], [8, -11], [8, 11]], '#131434');
    polygon(g, [[21, 0], [10, -8], [10, 8]], color);
    g.restore();
    pill(g, u-13, v-10, 26, 20, {top:ink[r.side], bottom:'#101337', border:color, lineWidth:2});
    text(g, `P${seatOf(r.p)+1}`, u, v+1, {size:12, color:'#FFFFFF', shadow:false});
  }
}

function score(g,percent) {
  for (const side of [0,1]) {
    const x=side ? 370 : 22, pct=side ? 100-percent : percent;
    pill(g,x,5,248,26,{border:shine[side],top:'#39346D',bottom:'#111A41',lineWidth:2});
    text(g,side?'RED':'BLUE',x+(side?216:32),18,{color:shine[side],size:14});
    text(g,`${pct}%`,x+(side?30:218),18,{size:16});
    pill(g,x+60,10,128,16,{border:ink[side],fill:'#111333'});
    if (pct) {
      const w=Math.max(3,124*pct/100);
      roundRectPath(g,x+62+(side?124-w:0),12,w,12,4);
      g.fillStyle=gradient(g,0,12,0,24,shine[side],paint[side],ink[side]); g.fill();
    }
  }
}

export default {
  id:'all-reduce', kind:'2v2', title:'Marble Paint', durationSec:PLAY+5.2,
  rules:'Paint the most tiles! Grab a golden paint bomb for a 3×3 splash. Roller Dash paints a strip and bumps rivals.',
  controls:'Move to paint. A: Roller Dash (1.5s cooldown).',
  create(ctx) {
    const fx=makeJuice(ctx), flow=makeJuiceFlow(ctx,fx,PLAY);
    const tiles=Array.from({length:COLS*ROWS},()=>({team:-1,when:-1}));
    const teams=splitPairs(ctx.players);
    const players=teams.flatMap((team,side)=>team.map((p,i)=>{
      const cell=tile(side?7:0,i?4:1); tiles[cell].team=side;
      return {p,side,x:cx(cell),y:cy(cell),dx:side?-1:1,dy:0,cell,think:0,dash:0,rest:0,stun:0,moving:false};
    }));
    const counts=()=>[0,1].map(side=>tiles.reduce((n,q)=>n+Number(q.team===side),0));
    const intents=new Map();
    let bomb=-1, nextBomb=BOMB_PERIOD;
    function spawnBomb() {
      const pool=nextBomb%(2*BOMB_PERIOD) ? centers : flanks;
      const free=pool.filter(k=>players.every(r=>r.cell!==k));
      const spots=free.length ? free : pool;
      bomb=spots[Math.floor(ctx.rng()*spots.length)];
      nextBomb+=BOMB_PERIOD;
      fx.burst(cx(bomb),cy(bomb),gold,12); fx.sfx('bonus');
    }
    function collectBomb() {
      const takers=players.filter(r=>r.cell===bomb && r.stun<=0);
      if (!takers.length) return;
      const r=takers.length===1 ? takers[0] : takers[Math.floor(ctx.rng()*takers.length)];
      for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) {
        const k=bomb+j*COLS+i;
        // 폭탄은 같은 틱의 일반 칠보다 우선한다.
        intents.set(k,1<<r.side);
        fx.burst(cx(k),cy(k),[paint[r.side],shine[r.side],gold],6);
      }
      fx.shake(.23); fx.sfx('power_shot'); bomb=-1;
    }
    function mark(r,k) {
      if(k<0) return;
      intents.set(k,(intents.get(k)||0) | (1<<r.side));
    }
    function aim(r) {
      let cost=Infinity, target=r.cell;
      const partner=players.find(a=>a!==r && a.side===r.side);
      for(let k=0;k<tiles.length;k++) {
        if (tiles[k].team===r.side && k!==bomb) continue;
        const d=Math.hypot(cx(k)-r.x,cy(k)-r.y)+(tiles[k].team<0?22:0)
          +(partner?.target===k?95:0)+ctx.rng()*63-(k===bomb?215:0);
        if (d<cost) {cost=d;target=k;}
      }
      r.target=target; r.think=.14+ctx.rng()*.18;
      const x=cx(target)-r.x, y=cy(target)-r.y;
      const opponent=players.some(a=>a.side!==r.side && Math.hypot(a.x-r.x,a.y-r.y)<106);
      return [x,y,r.rest<=0 && ctx.rng()<(opponent ? .72 : .25)];
    }
    function move(r,dt) {
      const key=flow.human(r.p);
      r.think-=dt; r.dash-=dt; r.rest=r.rest<=dt+1e-9 ? 0 : r.rest-dt; r.stun-=dt;
      if(r.stun>0) return;
      if(r.dash<=0 && (key || r.think<=0)) {
        const [dx,dy,go] = key ? [Number(key.right)-Number(key.left),Number(key.down)-Number(key.up),key.pA] : aim(r);
        const n=Math.hypot(dx,dy);
        if(n) { r.dx=dx/n; r.dy=dy/n; }
        r.moving=n>0;
        if(go && r.rest<=0 && (n || !(key?.left || key?.right || key?.up || key?.down))) {
          r.dash=.24; r.rest=COOLDOWN;
          const horizontal=Math.abs(r.dx)>=Math.abs(r.dy);
          const i=col(r.x)+(horizontal?Math.sign(r.dx):0), j=row(r.y)+(horizontal?0:Math.sign(r.dy));
          for(let d=-1;d<=1;d++) mark(r,tile(i+(horizontal?0:d),j+(horizontal?d:0)));
          fx.burst(r.x,r.y,[paint[r.side],shine[r.side]],12); fx.sfx('jump',r.p.id);
        }
      }
      const speed=r.dash>0?465:r.moving?186:0;
      r.x=clamp(r.x+r.dx*speed*dt,X+17,X+COLS*W-17);
      r.y=clamp(r.y+r.dy*speed*dt,Y+21,Y+ROWS*H-11);
      const k=tile(col(r.x),row(r.y));
      if(k!==r.cell) { r.cell=k; mark(r,k); }
    }
    function bump(r,b) {
      if (b.stun>0 || b.dash>0 || Math.hypot(b.x-r.x,b.y-r.y)>37) return;
      b.stun=.34; b.think=0;
      b.x=clamp(b.x+r.dx*59,X+17,X+COLS*W-17);
      b.y=clamp(b.y+r.dy*44,Y+21,Y+ROWS*H-11);
      b.cell=tile(col(b.x),row(b.y));
      fx.burst(b.x,b.y,[paint[r.side],'#FFFFFF'],13); fx.hitStop(54); fx.shake(.27); fx.sfx('hit');
    }
    function step(dt) {
      intents.clear();
      if (flow.sinceGo>=nextBomb) spawnBomb();
      for(const r of players) move(r,dt);
      if (bomb>=0) collectBomb();
      for(const r of players) if(r.dash>0) for(const b of players) if(b.side!==r.side) bump(r,b);
      // Resolve simultaneously, including the last frame: array order never wins a contested tile.
      for(const [k,mask] of intents) {
        const q=tiles[k];
        const next=mask===3?Number(ctx.rng()<.5):mask-1;
        if(q.team!==next) {q.team=next; q.when=flow.sinceGo;}
      }
      if(flow.timeUp()) {
        const [blue,red]=counts();
        const win=blue===red ? Number(ctx.rng()<.5) : Number(red>blue);
        const winners=teams[win].map(p=>p.id);
        flow.finish({winners,ranking:[...winners,...teams[1-win].map(p=>p.id)]},
          `Blue ${blue}  •  Red ${red}${blue===red?'   Tie-break!':''}`);
      }
    }
    const follow = actionCamera(players, r => ({x:r.x, y:r.y-14}), {go:0.6});
    function draw(g) {
      const t=Math.max(0,flow.sinceGo);
      drawBg(g,ctx,640,360,()=>disc(g,320,180,390,'#78B6DB'));
      if(!flow.carding) {
        const seat = ctx.viewerSeat;
        const viewer = seat == null ? null : players.find(r => seatOf(r.p) === seat);
        const view = follow(viewer, flow.rawPlayT + flow.endT, 1.42);
        if (view) { g.save(); view.camera.apply(g); }
        fx.beginWorld(g); paving(g,tiles,t);
        const sorted=[...players].sort((a,b)=>a.y-b.y);
        const slot=tagSlots(sorted.map(r=>({x:r.x,y:r.y+6,h:r.stun>0?54:40})));
        if (bomb>=0) goldenBomb(g,bomb,t);
        for(const r of sorted) {
          const x=r.x, y=r.y+6, c=paint[r.side];
          shadow(g,x,y,32);
          if (r.dash>0) for(let i=1;i<=4;i++) disc(g,x-r.dx*i*10,y-r.dy*i*10,10-i*1.7,c);
          pill(g,x-22,y-4,44,10,{border:'#FFF2C7',fill:c});
          drawActor(g,fx,r.p,x,y,{h:40,t,moving:r.moving,north:r.dy<0,flip:r.dx<0,action:r.dash>0,stars:r.stun>0});
          brush(g,r,x,y);
          const [u,v]=slot(x,y-(r.stun>0?55:44),26);
          if (view) {
            const tag = view.camera.toScreen(u, v-6);
            if (tag.x < 18 || tag.x > 622 || tag.y < 43 || tag.y > 349 || view.camera.toScreen(x, y-20).y > 360) continue;
          }
          badge(g,r.p,u,v-6);
          if (r.rest<=0) disc(g,u+10,v-11,2.5,'#95FFCB');
          else {
            g.beginPath(); g.arc(u+10,v-11,3,-Math.PI/2,Math.PI*(1.5-2*r.rest/COOLDOWN));
            g.lineWidth=1.5; g.strokeStyle='#95FFCB'; g.stroke();
          }
        }
        fx.endWorld(g); fx.drawOverlay(g);
        if (view) g.restore();
        if(flow.phase!=='slow') {
          if (view) edgeArrows(g, view.camera, viewer, players);
          const [blue,red]=counts(); score(g,Math.round(100*blue/(blue+red)));
          fx.drawTimer(g,320,18,flow.clockLeft);
        }
      }
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,`Move to paint   •   ${ctx.viewerSeat == null ? 'A' : 'C'}: Roller Dash`,
        [{s:'Grab golden bombs for a 3×3 splash!'}],{x:151,y:100,w:338,numY:flow.playing?64:205,numSize:flow.playing?22:40});
    }
    return {update(dt){flow.update(dt,step);return flow.done?flow.result:null;},draw,dispose(){intents.clear();}};
  },
};
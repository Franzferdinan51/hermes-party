import { clamp, splitPairs, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings } from '../ui/draw.mjs';

const PLAY = 23, FINISH = 1940, SYNC = 0.15, RECOVER = 0.29;
const colors = ['#258BFF','#FF404B'], foam = '#C5FBFF', gold = '#FFCB46';
const mid = side => side ? 454 : 186;
// Two chase cameras. The crew stays centred; river features slide past the hull.
const SEAT_Y = 242;
const screenX = (b,x) => mid(b.side) + (x-b.x)*0.87;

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

function water(g,b,t) {
  const cx=mid(b.side);
  const water = gradient(g,cx-132,0,cx+132,0,'#10416D','#137DA2','#2095AD','#14698E','#09365C');
  polygon(g,[[cx-134,33],[cx+134,33],[cx+134,360],[cx-134,360]],water);
  for (let i=0;i<57;i++) {
    const x=cx-123+((i*37+246-b.x*.87)%246)+Math.sin(t*3+i)*4;
    const y=33+(i*63 + t*(32+i%3*17) + b.dist)%334;
    line(g,x,y,x+3,y+6+i%8,i%3?'#CAFFFF44':'#133C644F',1+i%3);
  }
  for (let i=0;i<9;i++) {
    const x=cx-120+(i*43+198-b.x*.87)%198, y=40+(b.dist+35*t+97*i)%330;
    polygon(g,[[x,y],[x+12,y+3],[x+26,y-2],[x+44,y+2],[x+25,y+1],[x+11,y+5]],'#B7FDFF6B');
  }
  const edge=cx+(b.side ? 134 : -134);
  for(let i=0;i<13;i++) {
    const y=14+i*30+b.dist%30;
    disc(g,edge,y,19+(i%2)*4,'#183654'); disc(g,edge-3,y-4,16,'#47718B');
    polygon(g,[[edge-12,y-9],[edge-1,y-17],[edge+12,y-11],[edge+7,y-8],[edge-10,y-5]],'#779FAE');
    disc(g,edge+(b.side?-19:19),y,3,foam);
  }
  const y=SEAT_Y-FINISH+b.dist;
  if(y>20) for(let i=0;i<22;i++) {
    const x=cx-132+12*i;
    for(let j=0;j<2;j++) {
      const u=y+12*j;
      polygon(g,[[x,u],[x+12,u],[x+12,u+12],[x,u+12]],(i+j)%2?foam:'#0B1838');
    }
  }
}

function obstacle(g,h,x,y,t) {
  g.save(); g.translate(x,y);
  if (h.type==='rock') {
    halo(g,0,3,44,foam,1,25);
    polygon(g,[[-24,7],[-21,-13],[-8,-25],[15,-20],[26,2],[17,14],[-9,17]],'#252D4B');
    polygon(g,[[-21,4],[-18,-11],[-6,-22],[13,-17],[21,2],[10,5]],'#73849A');
    polygon(g,[[-18,-10],[-7,-22],[13,-17],[7,-9]],'#CFDADD');
    polygon(g,[[-18,-9],[-1,-4],[-7,8],[-22,4]],'#4D5674');
    for(let i=0;i<9;i++) disc(g,22*Math.sin(0.44*i),11*Math.cos(0.44*i)+6,2+Math.abs(Math.sin(t*6+i))*2,foam);
  } else if (h.type==='eddy') {
    halo(g,0,0,45,'#111137',1);
    disc(g,0,0,25,'#17426A'); disc(g,0,0,15,'#081B39');
    g.rotate(-t*3.5);
    for (let j=0;j<3;j++) {
      g.rotate(Math.PI*2/3);
      for (let i=1;i<16;i++) {
        const r=6+i*1.7, a=i*0.18;
        line(g,(r-2)*Math.sin(a-.21),(r-2)*Math.cos(a-.21),r*Math.sin(a),r*Math.cos(a),i>9?foam:'#39B3E2',i/4);
      }
    }
  } else {
    halo(g,0,0,43,gold,0.88); g.scale(1,.77);
    for (const [width,c] of [[10,'#A66317'],[7,gold],[3,'#FFF8B8']]) {
      g.beginPath(); g.arc(0,0,25+Math.cos(t*6),0,Math.PI*2); g.strokeStyle=c; g.lineWidth=width; g.stroke();
    }
    for (const dy of [-7,5]) polygon(g,[[-12,dy+8],[0,dy-2],[12,dy+8],[12,dy],[0,dy-10],[-12,dy]],'#FFFFA1');
  }
  g.restore();
}

function oar(g,side,age) {
  const swing = age<RECOVER ? Math.sin(age/RECOVER*Math.PI) : 0;
  g.save(); g.scale(side,1); g.translate(25,0); g.rotate(-.28+swing*.88);
  line(g,-9,0,48,0,'#52283A',7); line(g,-9,0,48,0,'#E89D48',4); line(g,-9,-1,49,-1,'#FFE7AC',1);
  polygon(g,[[42,-4],[66,-10],[72,-6],[72,6],[66,10],[42,4]],'#723422');
  polygon(g,[[43,-2],[66,-7],[69,-4],[69,4],[66,7],[43,2]],'#FFC66C');
  line(g,51,1,67,1,'#D17E34',2);
  if(swing>0) for(let i=0;i<5;i++) disc(g,58+i*5,-8-(i%2)*swing*9,3-i*.4,foam);
  g.restore();
}

function boat(g,b,fx,t) {
  const x=mid(b.side), y=SEAT_Y+2*Math.sin(t*7+b.side), paint=colors[b.side];
  g.save(); g.translate(x,y);
  shadow(g,0,24,105);
  // A split wake and spray lengthen with the power of each stroke.
  for (const s of [-1,1]) {
    const trail=52+b.speed*.28;
    polygon(g,[[s*26,-41],[s*57,17],[s*69,trail],[s*36,33]],'#9BFFFF67');
    for(let i=0;i<13;i++) {
      const k=(t*1.45+i*.077)%1;
      disc(g,s*(34+23*k+4*Math.cos(i*6+t*11)),k*trail-21,1+4*(1-k),i%2?foam:'#FFFFFFA8');
    }
  }
  if(b.surge>0) halo(g,0,28,88,b.surge>.35?gold:foam,0.87);
  const hull = [[0,-76],[34,-45],[47,-6],[42,34],[25,55],[-25,55],[-42,34],[-47,-6],[-34,-45]];
  for (const [size,c] of [[1.08,'#43213A'],[1.03,gold],[.98,paint],[.82,'#672E28'],[.72,'#C97533']]) {
    polygon(g,hull.map(([a,d])=>[a*size,d*size]),c);
  }
  for(let i=-1;i<2;i++) line(g,i*14,-29,i*14,33,'#924926',2);
  for(let i=0;i<2;i++) {
    const age = t-b.last[i];
    oar(g,i?1:-1,age);
    for(let j=0;j<4;j++) disc(g,(i?1:-1)*(40-j*2),7+j*8,2,gold);
  }
  wings(g,0,-54,7,23,gold);
  disc(g,0,-59,9,gold); disc(g,0,-59,6,paint); disc(g,-2,-61,2,'#FFF7D5');
  for (const [i,p] of b.people.entries()) {
    const age=t-b.last[i], rowing=age<RECOVER;
    const u=b.people.length===1 ? 0 : i ? 21:-21, v=13+(rowing?Math.round(5*Math.sin(age/RECOVER*Math.PI)):0);
    drawActor(g,fx,p,u,v,{h:39,frame:rowing?1+Math.floor(age*10)%2:0,flip:!!i});
    badge(g,p,u,v-49);
  }
  pill(g,-32,25,64,18,{border:gold,fill:paint,lineWidth:2});
  for(const s of [-1,1]) {
    const u=s*14, ready=t-b.last[s===1?1:0]>=RECOVER;
    disc(g,u,34,6,ready?'#F9FFD7':'#362B53');
    if (ready) text(g,'A',u,34,{size:9,color:'#16395A',shadow:false});
  }
  g.restore();
}

export default {
  id:'pair-programming', kind:'2v2', title:'Rowboat Rapids', durationSec:PLAY+5.2,
  rules:'Race upstream! Row together to surge ahead. A left oar turns right and a right oar turns left. Aim for gold rings. Rocks and whirlpools slow you down.',
  controls:'Tap A, ↑, ← or → for one stroke. Row when the A lights up.',
  create(ctx) {
    const fx=makeJuice(ctx), flow=makeJuiceFlow(ctx,fx,PLAY);
    // Both crews see the same seeded course, in their own scrolling channel.
    const course=Array.from({length:16},(_,i)=>({ at:126+i*118, x:Math.round(ctx.rng()*124-62),
      type:['ring','rock','eddy','ring','rock'][i%5] }));
    const crews=splitPairs(ctx.players).map((people,side)=>({people,side,x:0,vx:0,dist:0,speed:0,surge:0,
      stun:0,last:[-1,-1], pending:null, next:0.23, beats:[0,0], course:course.map(h=>({...h}))}));

    function plan(b,t) {
      const upcoming=b.course.find(h=>!h.passed && h.at>b.dist);
      let steer=0;
      if(upcoming && upcoming.at-b.dist<115) {
        const dx=upcoming.x-b.x;
        if(upcoming.type==='ring' && Math.abs(dx)>18) steer=Math.sign(dx);
        if(upcoming.type!=='ring' && Math.abs(dx)<39) steer=b.x>50?-1:b.x<-50?1:dx>0?-1:1;
      }
      // Crews intentionally miss an occasional beat; solo crews control both oars.
      b.next=t+0.38+ctx.rng()*0.14;
      for(let i=0;i<2;i++) {
        const skip=(steer===(i?1:-1) && ctx.rng()<.82) || ctx.rng()<.08;
        b.beats[i]=skip ? Infinity : t+ctx.rng()*0.14;
      }
    }

    function stroke(b,side,t) {
      if (t-b.last[side]<RECOVER) return;
      b.last[side]=t;
      if (b.people.length===1 || (b.pending && b.pending.side!==side && t-b.pending.t<=SYNC)) {
        b.pending=null; b.vx=0; b.speed=Math.min(218,b.speed+116); b.surge=0.29;
        if (b.people.length===1) b.last[1]=t;
        fx.burst(mid(b.side),SEAT_Y+39,foam,8); fx.sfx('coin_one',b.side);
      } else b.pending={side,t};
    }

    function row(b,dt) {
      const t=flow.sinceGo;
      b.stun-=dt; b.surge-=dt;
      if (t>=b.next) plan(b,t);
      if (b.pending && t-b.pending.t>SYNC) {
        b.vx=b.pending.side ? -150 : 150;
        b.speed=Math.min(170,b.speed+33); b.pending=null;
      }
      b.people.forEach((p,i)=>{
        const key=flow.human(p);
        const partner=b.people[1-i];
        const follow=partner && !partner.cpu && b.pending && b.pending.side!==i && t-b.pending.t>=0.065;
        if (b.stun>0 || !(key ? key.pA||key.pUp||key.pLeft||key.pRight : follow || t>=b.beats[i])) return;
        b.beats[i]=Infinity;
        stroke(b,i,t);
      });
      b.speed*=Math.exp(-dt*2.05); b.vx*=Math.exp(-dt*3.6);
      b.x=clamp(b.x+b.vx*dt,-59,59);
      b.dist+=b.speed*dt*flow.tempo;
      for(const h of b.course) {
        if(h.passed || b.dist<h.at) continue;
        h.passed=true;
        if(Math.abs(b.x-h.x)>(h.type==='ring'?32:37)) continue;
        const x=mid(b.side),y=SEAT_Y;
        if(h.type==='ring') {
          b.speed=295; b.surge=.63; fx.burst(x,y,[gold,foam],15); fx.sfx('coin_gain',b.side);
        } else {
          b.stun=h.type==='eddy' ? .44 : .28; b.speed*=.21; b.pending=null;
          b.vx=h.type==='eddy'?(h.x-b.x)*6:(b.x>h.x?112:-112);
          fx.burst(x,y,foam,12); fx.hitStop(45); fx.sfx('hit',b.side); fx.shake(.19);
        }
      }
    }
    function step(dt) {
      for(const b of crews) row(b,dt);
      if(flow.timeUp() || crews.some(b=>b.dist>=FINISH)) {
        const [a,b]=crews;
        const win = !b.people.length ? 0 : a.dist===b.dist ? Number(ctx.rng()<.5) : Number(b.dist>a.dist);
        const winners=crews[win].people.map(p=>p.id);
        flow.finish({winners,ranking:[...winners,...crews[1-win].people.map(p=>p.id)]},`${win?'Red':'Blue'} takes the rapids!`);
      }
    }

    function draw(g) {
      const t=Math.max(0,flow.sinceGo);
      drawBg(g,ctx,640,360,()=>disc(g,320,180,390,'#1C2756'));
      if (!flow.carding) {
        fx.beginWorld(g);
        for(const b of crews) {
          g.save(); g.beginPath(); g.rect(mid(b.side)-134,33,268,327); g.clip();
          water(g,b,t);
          for(const h of b.course) {
            const y=SEAT_Y+b.dist-h.at;
            if(y>=5 && y<=395) obstacle(g,h,screenX(b,h.x),y,t);
          }
          g.restore();
        }
        for(let i=0;i<15;i++) {
          const y=25+i*25;
          line(g,320,y,320,y+25,'#AF8949',3);
          disc(g,320,y,6,'#632E35'); disc(g,320,y-1,5,i%2?foam:'#FF7A3A');
        }
        for(const b of crews) boat(g,b,fx,t);
        fx.endWorld(g); fx.drawOverlay(g);
        if(flow.phase!=='slow') {
          fx.drawTimer(g,320,17,flow.clockLeft);
          for(const b of crews) {
            const cx=mid(b.side)+(b.side?26:-26);
            pill(g,cx-80,5,160,23,{border:colors[b.side],lineWidth:2});
            text(g,b.side?'RED':'BLUE',cx-50,17,{size:12,color:b.side?'#FFAEAD':'#89E0FF'});
            text(g,`${Math.ceil(Math.max(0,FINISH-b.dist)/10)} m`,cx+38,17,{size:13,color:foam});
          }
        }
      }
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,'A to row    •    Match your partner for a burst!',
        [{s:'Row together to race!     One oar turns the boat.'}],{x:155,y:51,w:330,numY:158,numSize:40});
    }
    return {update(dt){ flow.update(dt,step); return flow.done?flow.result:null; },draw,dispose(){ for (const b of crews) b.course.length=0; }};
  },
};

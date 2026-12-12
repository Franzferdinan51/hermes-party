import { clamp, splitSolo, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings, card } from '../ui/draw.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

const PLAY = 17, START = 50, END = 508, WARNING = 0.56, FLIGHT = 0.43;
const laneY = lane => 122 + 94*lane;
const stone = '#4A3F47', gold = '#FFCF65', cream = '#FFF9D8';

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

function corridor(g,lane,t,warning) {
  const y = laneY(lane);
  card(g,12,y-50,534,78,{r:14,top:'#D1C6AD',bottom:'#796355',border:'#433038',lineWidth:2});
  for (let j=0;j<8;j++) {
    const x = 16+j*66;
    const marble = gradient(g,x,y-47,x+50,y+25,'#C5BFA9',cream,j%2?'#D6C8AE':'#E5D9BF');
    card(g,x,y-46,65,68,{r:6,fill:marble,border:'#BAA785',shadow:false,lineWidth:1});
    polygon(g,[[x+7,y-45],[x+22,y-33],[x+31,y-35],[x+53,y-9],[x+30,y-33],[x+21,y-31]],'#A67F5944');
    if (j && j<7) polygon(g,[[x+21,y-22],[x+36,y-12],[x+21,y-2],[x+30,y-2],[x+45,y-12],[x+30,y-22]],'#976C4547');
  }
  if (warning) {
    const blink = Math.cos(t*30)>0;
    pill(g,17,y-43,512,63,{border:'#F43721',fill:blink?'#FA393147':'#FF793218',lineWidth:2,gloss:false});
    for (let j=0;j<3;j++) {
      const x = 471 - 24*j - t*150%24;
      polygon(g, [[x,y-11],[x+14,y-28],[x+22,y-28],[x+9,y-11],[x+22,y+6],[x+14,y+6]], blink?'#E92A11':'#FFA438');
    }
  }
}

function arch(g) {
  const stoneLight = gradient(g,498,0,536,0,'#7D5633',cream,gold,'#A56B38');
  for (let i=0;i<32;i++) for (let j=0;j<2;j++) {
    const x=499+j*8, y=74+i*8;
    polygon(g,[[x,y],[x+8,y],[x+8,y+8],[x,y+8]],(i+j)%2?'#251D38':'#FFFFFF');
  }
  for (const y of [57,151,245,339]) {
    card(g,493,y-10,36,19,{fill:stoneLight,border:stone,r:4});
    pill(g,488,y-12,46,7,{fill:cream,border:'#83562D'});
    pill(g,488,y+6,46,7,{fill:gold,border:'#83562D'});
    disc(g,510,y,6,stone); disc(g,510,y,4,'#27E9FF');
  }
  wings(g,510,39,8,37,gold);
  polygon(g,[[495,49],[499,32],[521,32],[525,49]],gold);
  text(g,'FINISH',510,19,{size:14,color:cream});
}

function trap(g,h,t) {
  const x=h.x, y=laneY(h.lane)-12;
  shadow(g,x,y+27,52);
  g.save(); g.translate(x,y);
  if (h.spikes) {
    card(g,-31,7,62,17,{r:4,top:'#ED5333',bottom:'#641835',border:stone,lineWidth:2});
    for (let j=-1;j<=1;j++) {
      const u=j*19;
      polygon(g,[[u-10,12],[u,-31],[u+10,12]],'#2E243D');
      polygon(g,[[u-7,9],[u,-24],[u,9]],'#FFFFF1');
      polygon(g,[[u,9],[u,-24],[u+7,9]],'#8EA5CC');
      disc(g,u,17,3,gold);
    }
  } else {
    g.rotate(x/30);
    disc(g,0,0,31,'#342636'); disc(g,0,0,28,'#746666');
    for (let i=0;i<8;i++) {
      g.rotate(Math.PI/4);
      polygon(g,[[-10,-22],[0,-28],[11,-23],[6,-14],[-6,-15]],i%2 ? '#90847F' : '#BAA894');
      polygon(g,[[0,-29],[10,-23],[4,-23],[-6,-25]],'#E2CFB0');
    }
    disc(g,0,0,17,stone); disc(g,0,0,14,'#867572');
    polygon(g,[[-19,-15],[-4,-6],[-7,3],[4,6],[9,19],[0,8],[-11,4],[-8,-5]],'#443235');
    polygon(g,[[1,6],[8,-5],[15,-3],[24,-12],[16,0],[9,-2]],'#443235');
    g.rotate(-x/30); halo(g,-10,-13,21,cream,0.55);
  }
  for(let j=0;j<4;j++) disc(g,31+7*j,22+Math.sin(t*22+j)*3,6-j,'#FFFBE0AA');
  g.restore();
}

export default {
  id:'branch-prediction',kind:'1v3',title:'Boulder Gauntlet',durationSec:PLAY+5.2,
  rules:'Get two runners through the checkered arch! Switch lanes or leap over the traps. The boss picks a lane to send boulders and spikes rolling left.',
  controls:'↑ ↓ lanes. Runners: hold → to sprint, A dash-jump. Boss: A release.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx,fx,PLAY);
    const {solo,team} = splitSolo(ctx.players);
    const need = Math.min(2,team.length);
    const runners = team.map((p,i) => ({p, x:START, y:laneY(i), lane:i, speed:27 + 5*ctx.rng(),
      air:0, rest:0, stun:0, inv:0, think:0, moving:false, done:0, switchTime:0}));
    let lane=1, cool=0, count=0, traps=[], aiDelay=0.32;

    function boss(dt) {
      const key=flow.human(solo);
      cool-=dt*flow.tempo; aiDelay-=dt;
      if (key) lane=clamp(lane+Number(key.pDown)-Number(key.pUp),0,2);
      else if (aiDelay<=0 && cool<=0) {
        const targets = runners.filter(r => !r.done);
        targets.sort((a,b)=>b.x-a.x);
        if (!targets.length) return;
        const r = targets[Math.floor(ctx.rng()*Math.min(2,targets.length))];
        lane = ctx.rng()<0.85 ? r.lane : Math.floor(ctx.rng()*3);
      }
      if (cool<=0 && (key ? (key.pA || key.a) : aiDelay<=0)) {
        count++; cool=0.91; aiDelay=0.68+ctx.rng()*0.49;
        traps.push({lane,x:510,spikes:count%3===0,delay:WARNING,struck:new Set()});
        fx.sfx('tick');
      }
    }

    function run(r,dt) {
      if (r.done) return;
      r.rest-=dt; r.air-=dt; r.stun-=dt; r.inv-=dt; r.think-=dt; r.switchTime-=dt;
      const key = flow.human(r.p);
      let jump=false, change=0;
      if (key) {
        r.moving=key.right || key.pRight;
        change=Number(key.pDown)-Number(key.pUp); jump=key.pA;
      } else if (r.think<=0) {
        r.moving=true; r.think=0.14 + ctx.rng()*0.21;
        const threat=traps.find(h => h.lane===r.lane && !h.struck.has(r) && h.x>=r.x-17 &&
          h.delay + (h.x-r.x)/250 < 0.39 && h.x-r.x<127);
        if (threat && ctx.rng()<0.6) {
          if (r.rest<=0 && threat.delay<=0.14) jump=true;
          else change=r.lane===0?1:r.lane===2?-1:ctx.rng()<0.5?1:-1;
        } else if (!threat && r.rest<=0 && ctx.rng()<0.11) jump=true;
      }
      if (r.stun<=0) {
        if (change && r.switchTime<=0) {
          r.lane=clamp(r.lane+change,0,2); r.switchTime=0.22;
        }
        if (jump && r.rest<=0) {
          r.air=FLIGHT; r.rest=1.65; fx.sfx('jump',r.p.id); fx.burst(r.x,r.y,cream,5);
        }
        r.y+=clamp(laneY(r.lane)-r.y,-dt*515,dt*515);
        const speed=key ? 34 : r.speed;
        r.x+=dt*flow.tempo*((r.moving?speed:0)+(r.air>0?51:0));
      }
      if (r.air<=0 && r.inv<=0) for (const h of traps) {
        if (h.delay>0 || h.struck.has(r) || Math.abs(r.y-laneY(h.lane))>39 || Math.abs(h.x-r.x)>33) continue;
        h.struck.add(r); r.inv=0.94; r.stun=0.51; r.x=Math.max(START,r.x-48);
        fx.burst(r.x+24,r.y-19,[gold,stone,cream],12); fx.hitStop(60); fx.sfx('hit'); fx.shake(0.32); break;
      }
      if (r.x>=END) { r.x=END; r.done=flow.sinceGo; fx.burst(END,r.y-21,gold,16); fx.sfx('coin_gain'); }
    }

    function step(dt) {
      boss(dt);
      for (const h of traps) {
        if (h.delay>0) {
          h.delay-=dt;
          if (h.delay<=0) { fx.sfx('throw'); fx.burst(510,laneY(h.lane)-15,cream,8); }
        } else h.x-=dt*flow.tempo*(h.spikes?165:223);
      }
      traps=traps.filter(h=>h.x>-42);
      for (const r of runners) run(r,dt);
      const won=runners.filter(r=>r.done).length>=need;
      if (flow.timeUp() || won) {
        const ids=[...runners].sort((a,b)=>b.x-a.x || a.done-b.done).map(r=>r.p.id);
        flow.finish({winners:won ? ids : [solo.id], ranking:won ? [...ids,solo.id] : [solo.id,...ids]},
          won ? 'Through the arch!' : 'The boss held the line!');
      }
    }

    function draw(g) {
      const t=Math.max(0,flow.sinceGo);
      drawBg(g,ctx,640,360,()=>disc(g,320,180,390,'#37584B'));
      if (!flow.carding) {
        fx.beginWorld(g);
        for (let i=0;i<3;i++) corridor(g,i,t,traps.some(h=>h.delay>0 && h.lane===i));
        arch(g);
        for (const h of traps) if (h.delay<=0) trap(g,h,t);
        const sy=laneY(lane);
        halo(g,582,sy-13,53,'#FF552C',1);
        card(g,549,sy-3,74,20,{r:8,top:gold,bottom:'#AC4F24',border:stone,rivets:true});
        polygon(g,[[534,sy-18],[550,sy-31],[550,sy-5]],cool<=0?gold:'#FF4421');
        drawActor(g,fx,solo,585,sy-5,{h:50,flip:true,air:cool>.8});
        badge(g,solo,585,sy-69);
        // Spread crowded lanes in screen space only. World x remains the finish/collision coordinate.
        const visible = [...runners].sort((a,b)=>a.x-b.x).map(r=>({r,x:r.x,y:r.y,h:43}));
        for (let i=1;i<visible.length;i++) for(let j=0;j<i;j++) {
          const a=visible[i], b=visible[j];
          if (Math.abs(a.y-b.y)<48) a.x=Math.max(a.x,b.x+44);
        }
        for (let i=visible.length-1;i>=0;i--) {
          const a=visible[i]; a.x=Math.min(528,a.x);
          for(let j=i+1;j<visible.length;j++) if(Math.abs(a.y-visible[j].y)<48) a.x=Math.min(a.x,visible[j].x-44);
          if (a.r.air>0) a.y-=30*Math.sin(Math.PI*a.r.air/FLIGHT);
        }
        const slot=tagSlots(visible);
        for (const {r,x,y} of visible.sort((a,b)=>a.y-b.y)) {
          shadow(g,x,r.y,32);
          if (r.air>0) for (let i=1;i<=3;i++) line(g,x-11,y-10*i,x-14-7*i,y-10*i,cream,3);
          drawActor(g,fx,r.p,x,y,{h:43,t,moving:r.moving && r.stun<=0,air:r.air>0||!!r.done,stars:r.stun>0});
          const [u,v]=slot(x,y-(r.stun>0?56:47),24); badge(g,r.p,u,v-6);
          if (r.done) text(g,'✓',x+21,y-35,{color:'#4BFF8C',size:18});
          else if (r.rest<=0) disc(g,u+10,v-11,2.5,'#70FFE6');
        }
        fx.endWorld(g); fx.drawOverlay(g);
        if (flow.phase!=='slow') {
          fx.drawTimer(g,320,16,flow.clockLeft);
          pill(g,12,5,136,24,{border:gold});
          text(g,`Finish   ${runners.filter(r=>r.done).length} / ${need}`,80,17,{color:cream,size:14});
        }
      }
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,'↑ ↓ switch     •     → sprint     •     A leap / release',
        [{s:`Get ${need} through the arch!     Boss: pick a lane and press A!`}],
        {x:133,y:35,w:348,numY:192,numSize:42,size:12});
    }
    return {update(dt) { flow.update(dt,step); return flow.done ? flow.result : null; }, draw, dispose() { traps.length=0; }};
  },
};

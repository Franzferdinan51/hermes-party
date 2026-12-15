import { splitPairs, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings, card } from '../ui/draw.mjs';

// 상한 없이 제한시간 내내 펌프한다. FILL은 '꽉 찬' 기준 크기일 뿐이고, 넘으면 풍선이 천천히 더 부푼다.
const PLAY = 19, FILL = 200, BEAT = 0.18, MILESTONE = 100, MIN_GAP = 0.105;
const worldW = 860, fit = 640/worldW;
const gold = '#FFD159', cream = '#FFF5C7', brass = '#965323', ink = '#191333';
const paints = [
  {name:'Blue', sky:'#92F7FF', light:'#40CCFF', mid:'#1D83FF', dark:'#1540AE', shade:'#172569'},
  {name:'Red', sky:'#FFD5AC', light:'#FF885E', mid:'#FC334D', dark:'#B01445', shade:'#70113D'},
];
const TAU = Math.PI * 2;
const mid = side => side ? 640 : 220;
// 기준(FILL)까지는 제곱근으로 부풀고, 넘으면 로그로 천천히 커져 화면 밖으로 나가지 않는다.
const swellOf = air => { const f=Math.max(0,air)/FILL; return f<=1 ? Math.sqrt(f) : Math.min(1.6, 1+0.42*Math.log(f)); };

function disc(g,x,y,r,fill) {
  g.beginPath(); g.arc(x,y,r,0,TAU); g.fillStyle=fill; g.fill();
}
function oval(g,x,y,w,h,fill) {
  g.save(); g.translate(x,y); g.scale(w,h); disc(g,0,0,1,fill); g.restore();
}
function tube(g,x1,y1,x2,y2,bend,color,width) {
  g.beginPath(); g.moveTo(x1,y1); g.quadraticCurveTo((x1+x2)/2,bend,x2,y2);
  g.strokeStyle=color; g.lineWidth=width; g.stroke();
}
function bolt(g,x,y,k) {
  g.save(); g.translate(x,y); g.scale(k,k);
  polygon(g,[[7,-24],[-11,3],[-1,3],[-8,24],[13,-6],[3,-6]],'#FD8B22');
  polygon(g,[[7,-24],[-8,1],[2,1],[-8,24],[10,-4],[0,-4]],'#FFF58C');
  g.restore();
}

function bellows(g,a,fx,c,t,hot,streak) {
  const age=t-a.last, down=age<0.175?Math.sin(Math.PI*age/0.175):0;
  const y=235+down*22;
  g.save(); g.translate(a.x,0);
  shadow(g,0,300,66);
  const metal=gradient(g,-32,0,32,0,'#8B461A',gold,cream,'#EA913C','#86421D');
  card(g,-35,284,70,15,{r:6,fill:metal,border:ink,lineWidth:2});
  for (let i=0;i<4;i++) {
    const h=(286-y-7)/4, v=y+7+i*h, w=28+down*4;
    polygon(g,[[-24,v],[24,v],[w,v+h/2],[24,v+h],[-24,v+h],[-w,v+h/2]],ink);
    polygon(g,[[-22,v],[22,v],[w-2,v+h/2],[22,v+h-1],[-22,v+h-1],[2-w,v+h/2]],
      gradient(g,0,v,0,v+h,c.shade,c.light,c.dark));
  }
  for (const x of [-26,26]) pill(g,x-3,y,6,287-y,{fill:metal,border:brass});
  card(g,-35,y,70,11,{r:5,fill:metal,border:ink,lineWidth:2});
  pill(g,-32,y-4,64,7,{fill:hot?gold:c.mid,border:cream});
  for (let j=-1;j<=1;j++) {
    disc(g,j*12,291,5,ink); disc(g,j*12,291,3,streak>=j+2 ? gold : c.dark);
  }
  const feet=y-5;
  drawActor(g,fx,a.p,0,feet,{h:49,action:hot || down>0.45,air:age<0.17,flip:a.right});
  pill(g,-14,feet-70,28,16,{border:tagColor(a.p),lineWidth:1.5,gloss:false});
  text(g,`P${seatOf(a.p)+1}`,0,feet-62,{size:11,color:tagColor(a.p),shadow:false});
  if (hot) for (const side of [-1,1]) bolt(g,side*35,y-18+Math.sin(t*29+side)*4,0.6);
  g.restore();
}

function envelope(g,c,r,hot,t) {
  g.save(); g.scale(r/100,r/100);
  // 금박 심과 두 가지 색의 천을 겹쳐 볼록한 열기구를 그린다.
  const metal=gradient(g,-75,-35,56,65,brass,cream,gold,'#BC6D25',cream);
  oval(g,0,0,96,101,ink);
  oval(g,0,0,93,98,gradient(g,0,-95,0,98,c.light,c.mid,c.shade));
  for (const w of [76,44]) {
    oval(g,0,0,w+2,97,metal);
    oval(g,0,0,w,97,gradient(g,0,-95,0,98,...(w===76?[c.sky,c.light,c.dark]:[c.light,c.mid,c.shade])));
  }
  for (const sign of [-1,1]) {
    g.save(); g.scale(sign,1);
    for (const [x,y,u,v,h] of [[0,35,42,22,64],[42,22,72,10,49],[72,10,91,-6,29]]) {
      tube(g,x,y,u,v,h,ink,5); tube(g,x,y,u,v,h,metal,3);
      disc(g,u,v,5,brass); disc(g,u-1,v-1,3,cream);
      polygon(g,[[u,v+4],[u-4,v+13],[u,v+21],[u+4,v+13]],gold);
    }
    g.restore();
  }
  g.save(); g.translate(-46,-60); g.rotate(-0.7);
  oval(g,0,0,24,9,'#FFFFFFB8'); oval(g,26,7,6,4,'#FFFFFBDD'); g.restore();
  wings(g,0,-6,24,48,hot?gold:c.sky);
  disc(g,0,-8,32,ink); disc(g,0,-8,29,metal); disc(g,0,-8,23,c.shade);
  if (hot) { halo(g,0,-8,41,gold,0.8); bolt(g,0,-8,1.13); }
  else {
    const star=Array.from({length:10},(_,i)=>{
      const d=i%2?10:21; return [d*Math.sin(i*TAU/10),-8-d*Math.cos(i*TAU/10)];
    });
    polygon(g,star,metal);
  }
  pill(g,-15,-103,30,8,{fill:metal,border:ink});
  if (hot) for (let i=0;i<12;i++) {
    const a=i*TAU/12, d=105+6*Math.sin(t*26+i);
    disc(g,Math.sin(a)*d*0.93,Math.cos(a)*d,1.7+Math.sin(t*32+i),cream);
  }
  g.restore();
}

function airship(g,b,t,endT,fx) {
  const x=mid(b.side), c=paints[b.side], swell=swellOf(b.air);
  const pressure=b.pumps.reduce((sum,a)=>sum+Math.max(0,1-(t-a.last)/0.16),0);
  const wobble=Math.sin(t*(b.fever?25:9))*(b.fever?0.035:0.012)+pressure*0.019;
  const r=44+55*swell, y=194-49*swell+Math.sin(t*3+b.side)*3;
  const valve=266;
  const metal=gradient(g,x-30,0,x+30,0,brass,gold,cream,'#D08028',brass);
  shadow(g,x,297,54);
  for (const a of b.pumps) {
    const s=Math.sign(a.x-x);
    for (const [w,color] of [[12,ink],[8,brass],[5,gold],[2,cream]]) tube(g,a.x-s*26,282,x+s*14,valve,316,color,w);
    if (b.fever) bolt(g,x+s*50,288+Math.sin(t*30)*3,0.63);
    bellows(g,a,fx,c,t,b.fever,b.streak);
  }
  if (!b.popped) {
    for (const s of [-1,1]) {
      for (const [w,color] of [[5,ink],[2,gold]]) tube(g,x+s*20,valve-6,x+s*0.52*r,y+0.72*r,valve-11,color,w);
    }
    halo(g,x,y,r*1.6,b.gustT > 0 ? '#92F7FF' : b.fever?gold:c.mid,0.7);
    const gustShake = b.gustT > 0 ? Math.sin(t * 58) * 6 : 0;
    g.save(); g.translate(x + gustShake, y); g.scale(1+wobble,1-wobble);
    envelope(g,c,r,b.fever,t); g.restore();
    if (b.gustT > 0) text(g, 'GUST -8!', x, y - r - 10, {size: 16, color: '#92F7FF'});
  } else {
    // 폭발 직후 팽창하는 섬광과 찢어진 색종이가 슬로 모션 동안 남는다.
    halo(g,x,y,150,gold,0.98);
    for (let i=0;i<20;i++) {
      const a=i*TAU/20, d=50+endT*(82+i%3*49);
      g.save(); g.translate(x+Math.sin(a)*d,y+Math.cos(a)*d+90*endT*endT); g.rotate(a+endT*9);
      polygon(g,[[-6,-10],[9,-3],[5,11],[0,5],[-9,8]],i%3?c.mid:gold); g.restore();
    }
    text(g,'POP!',x,y,{size:34,color:cream});
  }
  card(g,x-23,valve-10,46,24,{fill:metal,r:8,border:ink,lineWidth:2});
  pill(g,x-28,valve-13,56,9,{fill:metal,border:ink});
  wings(g,x,valve+3,7,23,gold); disc(g,x,valve+3,8,ink); disc(g,x,valve+3,5,c.light);
}

function promptBar(g,b,x,y,key) {
  const c=paints[b.side], label=b.fever?'SYNC FEVER ×2!':`${key}   •   ↑   •   ↓`;
  const width=b.fever?168:120;
  pill(g,x-width/2,y-16,width,31,{border:b.fever?gold:c.light,top:b.fever?'#B7431A':c.dark,bottom:ink,lineWidth:2});
  text(g,label,x,y,{color:b.fever?cream:'#FFFFFF',size:15});
  if (b.fever) for (const s of [-1,1]) bolt(g,x+s*86,y-1,0.8);
}

function pressureBar(g,b,x,rival,top) {
  // 막대는 앞선 풍선을 기준으로 채운다(상한 없음). 숫자는 누적 공기량.
  const c=paints[b.side], f=b.air/Math.max(FILL,top);
  pill(g,x-111,6,222,29,{border:c.light,lineWidth:2});
  text(g,rival?'RIVAL':c.name.toUpperCase(),x-80,21,{size:13,color:c.sky});
  pill(g,x-51,14,103,13,{fill:ink,border:c.light});
  if (f) pill(g,x-49,16,Math.max(4,99*f),9,{fill:b.fever?gold:c.mid,border:cream});
  text(g,`${b.air} L`,x+80,21,{size:b.air>=1000?11:13,color:cream,shadow:false});
}

export default {
  id:'pair-programming', kind:'2v2', title:'Balloon Pump!', durationSec:PLAY+5.2,
  rules:'Pump until the horn! Your balloon keeps growing. Match three beats with your partner for SYNC FEVER ×2! The biggest balloon at time up wins.',
  controls:'Tap A, ↑ or ↓ in time with your partner.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx,fx,PLAY);
    const teams = splitPairs(ctx.players).map((people,side) => ({side,air:0,fever:false,popped:false,streak:0,pending:null,last:-1,gustT:0,
      milestone:0,
      pumps:people.map((p,i) => ({p, x:mid(side)+(i?128:-128), right:!!i, last:-1, next:0.1+ctx.rng()*0.18}))}));

    let soundAt=0;
    function pump(team) {
      const t=flow.sinceGo;
      if (team.gustT > 0) team.gustT = Math.max(0, team.gustT - 1 / 60);
      if (t-team.last>BEAT) { team.pending=null; team.streak=0; }
      let strokes=0, paired=false;
      for (const a of team.pumps) {
        const k=flow.human(a.p);
        if (!(k ? k.pA || k.pUp || k.pDown : t>=a.next)) continue;
        if (!k) {
          const pause=ctx.rng()<0.055 ? 0.16 : 0;
          a.next=t+(0.11+ctx.rng()*0.055+pause)/flow.tempo;
        }
        // 한 사람의 펌프 사이 최소 간격(Lead Out!과 같은 방식). 너무 빠른 입력도 박자 판정에는 들어가지만
        // 공기는 넣지 않는다. 박자 없는 10 Hz 광클이 상한 없는 경기를 그냥 이기지 못하게 한다.
        const rushed=a.last>=0 && t-a.last<MIN_GAP-1e-8;
        // 한 박자에는 한 사람당 한 번만 참여한다. 같은 쪽이 먼저 또 누르면 연속 성공은 끊긴다.
        if (team.pending===a) team.streak=0;
        else if (team.pending) { paired=true; team.streak++; }
        team.pending=paired ? null : a;
        team.last=t;
        if (rushed) continue;
        a.last=t; strokes++;
        fx.squash(a.p.id,'land');
        fx.burst(a.x,263,[cream,paints[team.side].light],3);
      }
      const hot=team.streak>=3;
      if (hot && !team.fever) {
        fx.burst(mid(team.side),204,[gold,cream],16); fx.sfx('bonus');
        const rival = teams[1 - team.side];
        if (rival?.pumps.length && !rival.popped) {
          rival.air = Math.max(0, rival.air - 8);
          rival.gustT = 1.4;
          fx.shake(0.18);
          fx.burst(mid(rival.side), 160, ['#92F7FF', '#FFFFFF', gold], 14);
        }
      }
      team.fever=hot;
      if (!strokes) return;
      // 짝이 완성된 틱에만 두 번의 보너스를 준다. 한 명뿐인 팀은 두 펌프를 함께 누른다.
      const extra=team.pumps.length===1 ? strokes : hot && paired ? 2 : 0;
      team.air+=strokes+extra;
      if (t>=soundAt) { fx.sfx('tick'); soundAt=t+0.16; }
      // 100L마다 풍선이 한 단계 부푼 것을 알린다. 경기는 끝나지 않는다.
      const level=Math.floor(team.air/MILESTONE);
      if (level>team.milestone) {
        team.milestone=level;
        fx.burst(mid(team.side),150,[cream,paints[team.side].light],12);
      }
    }

    function step() {
      for (const team of teams) pump(team);
      if (!flow.timeUp()) return;
      const [blue,red]=teams;
      const win = !red.pumps.length ? 0 : blue.air===red.air ? Number(ctx.rng()<0.5) : Number(red.air>blue.air);
      const ids = side => teams[side].pumps.map(a=>a.p.id);
      const winners=ids(win);
      // 혼은 경기 끝: 진 쪽 풍선이 터지고 이긴 풍선만 남는다.
      for (const b of teams) if (b.pumps.length && b.side!==win) {
        b.popped=true;
        fx.burst(mid(b.side),136,[gold,cream,paints[b.side].light],44);
        fx.sfx('hit'); fx.shake(0.27);
      }
      flow.finish({winners, ranking:[...winners,...ids(1-win)]},
        `${paints[win].name} wins!   ${blue.air} L  –  ${red.air} L`);
    }

    function draw(g) {
      const t=Math.max(0,flow.sinceGo), seat=ctx.viewerSeat;
      const own=teams.find(b=>b.pumps.some(a=>seatOf(a.p)===seat));
      const key=own ? 'C' : 'A';
      drawBg(g,ctx,640,360,()=>disc(g,320,180,390,'#161F56'));
      if (!flow.carding) {
        // 860 너비의 무대를 맞춘 뒤 두 풍선 중 더 큰 쪽에 맞춰 물러난다.
        const swell=swellOf(Math.max(...teams.map(b=>b.air)));
        const zoom=own ? Math.max(0.98,1.28-0.23*swell) : 1;
        const center=worldW/2+(own ? (own.side ? 1 : -1)*65 : 0);
        g.save(); g.translate(320,304); g.scale(zoom,zoom); g.scale(fit,fit); g.translate(-center,-302);
        fx.beginWorld(g);
        for (const team of teams) airship(g,team,t,flow.endT,fx);
        fx.endWorld(g); fx.drawOverlay(g); g.restore();
        if (flow.phase!=='slow') {
          fx.drawTimer(g,320,18,flow.clockLeft);
          for (const team of teams) {
            const x=team.side ? 516 : 124;
            pressureBar(g,team,x,own && own!==team,Math.max(...teams.map(b=>b.air)));
            if (!own || own===team) promptBar(g,team,own ? 320 : x,333,key);
          }
        }
      }
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,`Tap ${key}, ↑ or ↓    •    Match three beats for double air!`,
        [{s:'Grow the biggest balloon!    Pump together for SYNC FEVER ×2!'}],
        {x:136,y:own ? 45 : 48,w:368,numX:320,numY:124,numSize:43});
    }
    return {update(dt) { flow.update(dt,step); return flow.done ? flow.result : null; }, draw, dispose() {},
      get state() { return {phase:flow.phase, air:teams.map(b=>b.air), left:flow.left, popped:teams.map(b=>b.popped)}; }};
  },
};
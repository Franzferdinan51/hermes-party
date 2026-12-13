// The camera and all runners share the same courtyard coordinates. No screen-space hit proxies.
import { clamp, splitSolo, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings, card } from '../ui/draw.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

const PLAY = 19, RELOAD = 0.9, FOCUS = 26, HIDE = 2.35;
const TOP = 100, BOTTOM = 325;
const gold = '#FFCC58', ivory = '#FFF9DA', ink = '#20203E', aqua = '#66FFEE';
const TAU = 2 * Math.PI;
const covers = [
  {x:92, y:149, type:'pillar'}, {x:320, y:149, type:'bush'}, {x:548, y:149, type:'pillar'},
  {x:57, y:269, type:'bush'}, {x:206, y:291, type:'owl'}, {x:434, y:291, type:'owl'}, {x:583, y:269, type:'bush'},
];
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const axis = key => [Number(key.right)-Number(key.left), Number(key.down)-Number(key.up)];
function move(a,dx,dy,d) {
  const len = Math.hypot(dx,dy) || 1;
  a.x = clamp(a.x + dx*d/len,30,610);
  a.y = clamp(a.y + dy*d/len,TOP,BOTTOM);
}

function disc(g,x,y,r,c) {
  g.beginPath(); g.arc(x,y,r,0,TAU); g.fillStyle=c; g.fill();
}
function ring(g,x,y,r,w,c,start=0,end=TAU) {
  g.beginPath(); g.arc(x,y,r,start,end); g.strokeStyle=c; g.lineWidth=w; g.stroke();
}
function badge(g,p,x,y) {
  pill(g,x-12,y-7,24,14,{border:tagColor(p),gloss:false});
  text(g,`P${seatOf(p)+1}`,x,y,{size:10,color:tagColor(p),shadow:false});
}

// Carved marble, leafy roses and a pair of owl guardians mark the seven shelters.
function shelter(g,c) {
  g.save(); g.translate(c.x,c.y);
  shadow(g,6,29,58);
  if (c.type==='bush') {
    for (let i=0;i<9;i++) {
      const x = (i-4)*10, y = 7+Math.abs(i-4)*3;
      disc(g,x,y-5,14,'#154942');
      disc(g,x-1,y-10,12,gradient(g,x,y-22,x,y+3,'#BFEC6B','#489F52','#1D5C43'));
    }
    for (let i=0;i<32;i++) {
      const x = (37*i)%91-45, y = 19-(i*17)%36+Math.abs(x)*0.14;
      const s=i%2 ? 1:-1;
      polygon(g,[[x,y+4],[x-7*s,y-4],[x-8*s,y-10],[x+s,y-6],[x+2*s,y]],i%3?'#388346':'#8AC73F');
      polygon(g,[[x,y+4],[x-8*s,y-10],[x+s,y-6],[x+2*s,y]],i%3?'#73C448':'#CFEF64');
      if (i%4===1) {
        disc(g,x,y,5,'#AF3953'); disc(g,x-1,y-2,4,'#FF86A1'); disc(g,x,y-3,2,ivory);
      }
    }
  } else {
    const marble=gradient(g,-26,0,27,0,'#9B8169','#FFF8D7','#F6E9CC','#C8B9A6','#7E7887');
    const trim=gradient(g,0,-6,0,12,'#996134',gold,ivory,'#865732');
    const slab=(x,y,w,h,fill) => card(g,x,y,w,h,{fill,border:'#715A48',r:3,shadow:false,lineWidth:1});
    slab(-36,18,72,11,marble); slab(-31,11,62,10,marble); slab(-29,5,58,8,trim);
    if (c.type==='pillar') {
      slab(-23,-57,46,63,marble);
      for (let x=-19;x<22;x+=8) {
        pill(g,x,-51,5,51,{fill:'#74666347',border:'#FDF2DA88',gloss:false});
      }
      slab(-27,-61,54,9,trim); slab(-33,-71,66,12,marble);
      for (const x of [-24,24]) {
        disc(g,x,-59,9,'#8D7968'); disc(g,x,-60,8,ivory); ring(g,x,-60,4,2,'#A99479',0,5);
      }
      polygon(g,[[-10,-58],[0,-68],[10,-58],[0,-48]],'#9D5920');
      polygon(g,[[-7,-58],[0,-65],[7,-58],[0,-51]],gold);
    } else {
      slab(-28,-3,56,11,marble);
      disc(g,0,-24,24,'#706571'); disc(g,-1,-25,23,marble);
      for (const side of [-1,1]) {
        g.save(); g.scale(side,1);
        polygon(g,[[5,-29],[24,-35],[30,-23],[26,0],[10,-12]],'#837B80');
        for (let j=0;j<3;j++) polygon(g,[[7+j*6,-27],[15+j*6,-31],[24+j*2,-5],[14+j*4,-11]],marble);
        polygon(g,[[0,-46],[28,-64],[24,-31],[5,-17]],'#6C5B5B');
        polygon(g,[[0,-43],[26,-60],[21,-32],[3,-21]],marble);
        disc(g,11,-37,11,'#8D785F'); disc(g,11,-38,9,ivory); disc(g,11,-38,6,'#534C57');
        disc(g,10,-39,3,gold); disc(g,9,-40,1.5,ivory);
        g.restore();
      }
      polygon(g,[[-6,-32],[0,-37],[6,-32],[0,-21]],'#83542E');
      polygon(g,[[-5,-32],[0,-37],[5,-32],[0,-25]],gold);
    }
  }
  g.restore();
}

function courtyard(g) {
  // Warm the existing twilight plate without obscuring its statues and avenue.
  g.save(); g.globalCompositeOperation='screen';
  const sun=gradient(g,0,0,0,345,'#FFEDBA9C','#FFE09970','#FFDEA329');
  polygon(g,[[0,0],[640,0],[640,360],[0,360]],sun);
  halo(g,192,0,230,'#FFF1A7',0.88);
  for (const x of [30,46,129,217]) polygon(g,[[x,0],[x+18,0],[x+230,314],[x+163,298]],'#FFF8CD38');
  g.restore();
  for (const c of covers) shelter(g,c);
}

function scope(g,lens,focused,t) {
  const {x,y,reload}=lens;
  const bright=focused ? '#FF6047' : aqua;
  g.save(); g.translate(x,y);
  const rim=gradient(g,-58,-65,52,72,'#8F4820',ivory,gold,'#905129','#FFE48D',ivory,'#BA6B27');
  const glass=gradient(g,-50,-60,44,59,'#98FBFF58','#FFFFFF0A','#4EB2FF28');
  disc(g,0,0,72,glass);
  ring(g,0,0,76,12,ink); ring(g,0,0,76,8,rim); ring(g,0,0,69,1.5,ivory);
  ring(g,0,0,62,3,'#FAFFFF99',3.55,4.41); ring(g,0,0,59,1,'#FAFFFFDD',3.76,4.47);
  ring(g,0,0,64,2,'#FFFFFF88',0.47,1.25);
  for (let i=0;i<40;i++) {
    g.rotate(TAU/40);
    const major = i%10===9;
    polygon(g,[[-1,-69],[1,-69],[1,major?-41:-63],[-1,major?-41:-63]],ink);
    if (major) {
      polygon(g,[[-9,-77],[0,-88],[9,-77],[0,-64]],ink);
      polygon(g,[[-7,-77],[0,-85],[7,-77],[0,-68]],gold);
      polygon(g,[[-4,-77],[0,-82],[4,-77],[0,-72]],bright);
      polygon(g,[[-5,-38],[5,-38],[0,-30]],ivory);
    }
  }
  if (reload>0) ring(g,0,0,72,3,aqua,-TAU/4,TAU*(0.75-reload/RELOAD));
  else halo(g,53,-54,18,ivory,0.8+0.18*Math.sin(t*7));
  g.restore();
}

// 렌즈 외곽은 주자를 가리지 않고 중앙 초점만 캐릭터 위에 표시한다.
function reticle(g,lens,focused) {
  const bright=focused ? '#FF6047' : aqua;
  g.save(); g.translate(lens.x,lens.y);
  for (let i=0;i<4;i++) {
    const a=i*TAU/4;
    ring(g,0,0,FOCUS,4,ink,a+0.22,a+1.35);
    ring(g,0,0,FOCUS,2.3,bright,a+0.22,a+1.35);
  }
  disc(g,0,0,3,ink); disc(g,0,0,1.7,bright);
  g.restore();
}

const MAG = 1.85, LENS_Y = 198, RIM_SCALE = 0.86;
const HUD_BOTTOM = 39, SAFE_TOP = HUD_BOTTOM + 24;

// 위쪽 이웃의 이름표까지 담되, 아래쪽의 내 발이 프레임을 벗어나지는 않게 한다.
function runnerCenter(follow,runners,zoom) {
  const top=Math.min(...runners.filter(r=>!r.caught).map(r=>r.y));
  const limit=top-48+(180-SAFE_TOP)/zoom;
  return Math.max(follow.y+25-(354-180)/zoom,Math.min(follow.y,limit));
}

// 사진기 안쪽의 고정된 황동 테두리. 렌즈를 움직여도 눈금과 초점은 화면 중앙에 남는다.
function viewfinder(g,lens,focused,t) {
  g.save(); g.translate(320,LENS_Y); g.scale(RIM_SCALE,RIM_SCALE);
  const metal=gradient(g,-128,-125,115,154,'#AD5D24',ivory,gold,'#945027','#FFE496','#AA6335');
  const glass=g.createRadialGradient?.(0,0,83,0,0,169);
  if (glass?.addColorStop) {
    glass.addColorStop(0,'#172C4E00'); glass.addColorStop(0.76,'#14264535'); glass.addColorStop(1,'#060D28CC');
    disc(g,0,0,169,glass);
  }
  g.beginPath(); g.rect(-320/RIM_SCALE,-LENS_Y/RIM_SCALE,640/RIM_SCALE,360/RIM_SCALE); g.arc(0,0,164,0,TAU,true);
  g.fillStyle='#090C20F5'; g.fill('evenodd');
  ring(g,0,0,171,13,ink); ring(g,0,0,170,9,metal); ring(g,0,0,163,1.5,ivory);
  ring(g,0,0,178,1,'#D89C5B'); ring(g,0,0,151,2,'#FAFFFF99',3.65,4.36);
  ring(g,0,0,148,1,'#FAFFFFAA',3.78,4.32);
  g.save();
  for (let i=0;i<60;i++) {
    g.rotate(TAU/60);
    const major=i%5===4;
    g.fillStyle=major?ivory:gold; g.fillRect(-1,-162,2,major?11:5);
  }
  g.restore();
  const r=FOCUS*MAG/RIM_SCALE;
  for (let i=0;i<4;i++) {
    g.rotate(TAU/4);
    g.fillStyle=ink; g.fillRect(-2,-162,4,155-r);
    g.fillStyle=gold; g.fillRect(-1,-162,2,155-r);
    for (const y of [-84,-101,-118,-135]) g.fillRect(-4,y,8,1.5);
    polygon(g,[[-5,-r-10],[5,-r-10],[0,-r]],ivory);
    polygon(g,[[-7,-170],[0,-176],[7,-170],[0,-162]],ink);
    disc(g,0,-170,2.5,gold);
  }
  ring(g,0,0,r,4,ink);
  ring(g,0,0,r,2.2,focused?'#FF6451':gold);
  if (lens.reload>0) ring(g,0,0,r+5,4,aqua,-TAU/4,TAU*(0.75-lens.reload/RELOAD));
  disc(g,0,0,4,ink); disc(g,0,0,2.3,focused?'#FF6451':ivory);
  wings(g,-236,0,23,30,gold);
  pill(g,-264,-13,56,26,{border:gold}); text(g,`${MAG}×`,-236,1,{size:16,color:ivory});
  halo(g,119,-121,19,ivory,0.7+0.2*Math.sin(t*5));
  g.restore();
}

function spotlight(g,lens,t) {
  const {x,y}=lens;
  polygon(g,[[318,-60],[322,-60],[x+30,y],[x-30,y]],gradient(g,0,0,0,y,'#FF433410','#FA331A66','#FFCA4F99'));
  polygon(g,[[319,-60],[321,-60],[x+3,y],[x-3,y]],'#FF253E');
  polygon(g,[[320,-60],[x+1,y],[x-1,y]],ivory);
  halo(g,x,y,65,'#FF3838',0.8);
  ring(g,x,y,FOCUS,5,'#CA1D36'); ring(g,x,y,FOCUS,2,gold);
  ring(g,x,y,FOCUS+4,2,ivory,t*5,t*5+1.2);
  disc(g,x,y,3,ivory);
}

function footsteps(g,r,t) {
  const d=Math.hypot(r.dx,r.dy)||1;
  for (let i=0;i<3;i++) {
    const a=(t*4+i/3)%1, len=a*(r.dash>0?63:27);
    const u=r.x-r.dx/d*len, v=r.y+21-r.dy/d*len;
    disc(g,u,v-4,6*(1-a),r.hidden?'#FFEEC34D':'#FFEEC3B3');
    g.save(); g.translate(u,v); g.scale(1,0.36);
    ring(g,0,0,3+a*9,1.7,r.hidden?'#FFFDDA52':'#FFFDDA80'); g.restore();
  }
}

export default {
  id:'branch-prediction', kind:'1v3', title:'Temple Sniper', durationSec:PLAY+5.2,
  rules:'Snap all runners before time runs out! Hide until the shield fades, then reach new cover. One survivor saves the team.',
  controls:'Move in any direction. Hunter: A snap. Runners: A dash.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx,fx,PLAY);
    const {solo,team} = splitSolo(ctx.players);
    const runners = team.map((p,i) => ({p, x:140+i*180, y:221, dx:0, dy:-1, moving:false,
      dash:0, rest:0, cover:null, shield:0, goal:null, wait:0, caught:0}));
    const lens = {x:320,y:166,reload:0};
    let focus = null, nextLook = 0.4, captured = 0;
    let lastPointer = null, aim = null;

    // Reserve distinct hiding places. A runner commits to the next crossing before dashing.
    function flee(r) {
      if (r.goal && distance(r,r.goal)<4) {
        if (r.wait > flow.sinceGo) return [0,0,false];
        r.goal = null;
      }
      if (!r.goal) {
        const choices = covers.filter(c => c!==r.cover && !runners.some(o => !o.caught && o.goal===c));
        choices.sort((a,b) => distance(a,r)-distance(b,r));
        r.goal = choices[Math.floor(ctx.rng()*Math.min(3,choices.length))];
        r.wait = flow.sinceGo + distance(r,r.goal)/155 + 0.65 + ctx.rng()*0.85;
      }
      const dash = r.rest<=0 && distance(r,r.goal)>76 && (distance(lens,r)<120 || ctx.rng()<0.04);
      return [r.goal.x-r.x,r.goal.y-r.y,dash];
    }

    function run(r,dt) {
      r.rest -= dt; r.dash -= dt;
      if (r.dash<=0) {
        const key = flow.human(r.p);
        const [dx,dy,dash] = key ? [...axis(key),key.pA] : flee(r);
        r.moving = !!(dx || dy);
        if (r.moving) { r.dx = dx; r.dy = dy; }
        if (dash && r.rest<=0 && (r.moving || !(key?.left || key?.right || key?.up || key?.down))) {
          r.dash = 0.18; r.rest = 1.35;
          fx.sfx('jump',r.p.id); fx.burst(r.x,r.y+17,ivory,6);
        }
      }
      const speed = r.dash>0 ? 390 : r.moving ? 155 : 0;
      move(r,r.dx,r.dy,speed*dt*flow.tempo);
      const cover = covers.find(c => distance(c,r)<(c.type==='bush'?35:29));
      // Stepping out and back into the same hiding place never refills it.
      if (cover && cover!==r.cover) { r.cover = cover; r.shield = HIDE; }
      r.shield = Math.max(0,r.shield-dt);
      r.hidden = !!cover && r.shield>0;
    }

    function hunt(dt) {
      const t = flow.sinceGo, key = flow.human(solo);
      lens.reload = lens.reload <= dt+1e-9 ? 0 : lens.reload-dt;
      let snap = false;
      if (key) {
        // 호스트가 확정한 논리 좌표만 사용한다. 방향키를 놓아도 멈춘 커서로 되돌아가지 않는다.
        const pointer = ctx.input?.pointer?.(solo.index);
        if (!Number.isFinite(pointer?.x) || !Number.isFinite(pointer?.y)) lastPointer = aim = null;
        else if (pointer.x !== lastPointer?.x || pointer.y !== lastPointer?.y) {
          lastPointer = {x:pointer.x,y:pointer.y};
          aim = {x:clamp(pointer.x,30,610), y:clamp(pointer.y,TOP,BOTTOM)};
        }
        const [dx,dy] = axis(key);
        if (dx || dy) aim = null;
        if (aim) move(lens,aim.x-lens.x,aim.y-lens.y,Math.min(distance(aim,lens),390*dt));
        else move(lens,dx,dy,300*dt);
        snap = key.pA;
      } else {
        // Track the last visible position, not an invisible runner or a future movement.
        if (t>=nextLook) {
          const seen = runners.filter(r => !r.caught && !r.hidden);
          seen.sort((a,b) => distance(a,lens)-distance(b,lens));
          const target = seen[0];
          focus = target ? {x:target.x, y:target.y} : null;
          nextLook = t+0.17+ctx.rng()*0.19;
        }
        if (focus) {
          const d = distance(focus,lens);
          move(lens,focus.x-lens.x,focus.y-lens.y,Math.min(d,276*dt*flow.tempo));
          snap = d<12;
        }
      }
      if (!snap || lens.reload>0) return;
      lens.reload = RELOAD; focus = null; nextLook = t+0.3;
      fx.sfx('throw'); fx.shake(0.14);
      const inFrame = runners.filter(r => !r.caught && !r.hidden && distance(r,lens)<=FOCUS);
      if (!inFrame.length) return;
      const r = inFrame.sort((a,b) => distance(a,lens)-distance(b,lens))[0];
      r.caught = t; captured++;
      fx.burst(r.x,r.y,[ivory,gold,tagColor(r.p)],24); fx.sfx('hit'); fx.shake(0.24);
    }

    function step(dt) {
      for (const r of runners) if (!r.caught) run(r,dt);
      hunt(dt);
      const won = captured===team.length;
      if (won || flow.timeUp()) {
        const ids = [...runners].sort((a,b) => (b.caught || PLAY+1)-(a.caught || PLAY+1)).map(r=>r.p.id);
        flow.finish({winners:won?[solo.id]:ids,ranking:won?[solo.id,...ids]:[...ids,solo.id]},
          won ? 'Perfect album!' : `Escaped!   ${team.length-captured} / ${team.length}`);
      }
    }

    // Cache the intricate stonework separately so ctx.bg is always the first draw.
    let scenery = null;
    function draw(g) {
      const t=Math.max(0,flow.sinceGo), seat=ctx.viewerSeat;
      const hunter=seat===seatOf(solo), runner=runners.find(r=>seatOf(r.p)===seat);
      const follow=runner?.caught ? runners.find(r=>!r.caught) || runner : runner;
      const camera=!flow.carding && (hunter ? lens : follow);
      const zoom=hunter ? MAG : 1.55;
      if (camera) {
        const cy=hunter ? LENS_Y : 180;
        g.save(); g.translate(320,cy); g.scale(zoom,zoom);
        g.save(); g.translate(-clamp(camera.x,320/zoom,640-320/zoom),-clamp(camera.y,cy/zoom,360-(360-cy)/zoom));
      }
      drawBg(g,ctx,640,360,()=>disc(g,320,180,390,'#62736F'));
      if (!flow.carding) {
        const centerY=runner ? runnerCenter(follow,runners,zoom) : lens.y;
        if (camera) { g.restore(); g.translate(-camera.x,-centerY); }
        fx.beginWorld(g);
        if (!scenery && typeof OffscreenCanvas!=='undefined') {
          scenery = new OffscreenCanvas(640,360);
          courtyard(scenery.getContext('2d'));
        }
        if (scenery) g.drawImage(scenery,0,0); else courtyard(g);
        // 은신 중인 주자는 이름표 배치와 초점 판정에도 흔적을 남기지 않는다.
        const alive=runners.filter(r=>!r.caught);
        if (hunter) for (const r of alive) {
          if (r.hidden && (r.dash>0 || r.moving)) footsteps(g,r,t);
        }
        const bodies=alive.filter(r=>!hunter || !r.hidden).sort((a,b)=>a.y-b.y)
          .map(r=>({r,x:r.x,y:r.y+21,h:r.hidden?38:48}));
        const focused=bodies.some(({r})=>!r.hidden && distance(r,lens)<=FOCUS);
        if (runner) spotlight(g,lens,t);
        else if (!hunter) scope(g,lens,focused,t);
        const safeY=centerY+(SAFE_TOP-180)/zoom;
        if (runner) {
          // 상하 간격이 한 화면보다 큰 경우에도 HUD 뒤로 주자 일부가 비치지 않는다.
          g.beginPath(); g.rect(-640,safeY,1920,720); g.clip();
        }
        for (const r of runners) if (r.caught && t-r.caught<0.32) {
          drawActor(g,fx,r.p,r.x,r.y+21,{h:44,hurt:true,alpha:1-(t-r.caught)/0.32});
        }
        const slot=tagSlots(bodies);
        for (const {r,x,y,h} of bodies) {
          const dash=r.dash>0;
          if (!r.hidden) {
            shadow(g,x,y,32);
            if (dash || r.moving) footsteps(g,r,t);
          } else {
            ring(g,x,y-18,23,4,ink);
            ring(g,x,y-18,23,2.5,r.shield<0.5?'#FF7558':aqua,-TAU/4,TAU*(r.shield/HIDE-0.25));
          }
          drawActor(g,fx,r.p,x,y,{h:h-4,t,flip:r.dx<0,alpha:r.hidden?0.56:1,moving:r.moving,north:r.dy<0,action:dash});
        }
        if (!camera) reticle(g,lens,focused);
        for (const {r,x,y,h} of bodies) {
          const [u,v]=slot(x,y-h-4,26);
          if (runner && v-14<safeY) continue;
          badge(g,r.p,u,v-6);
          if (r.rest<=0) disc(g,u+10,v-11,2.5,aqua);
        }
        if (lens.reload>RELOAD-0.18) {
          const u=(RELOAD-lens.reload)/0.18;
          g.save(); g.globalAlpha *= (1-u)**2;
          disc(g,lens.x,lens.y,82,'#FFFFFFCA');
          ring(g,lens.x,lens.y,41+u*87,6,ivory); g.restore();
        }
        fx.endWorld(g); fx.drawOverlay(g);
        if (camera) g.restore();
        if (hunter) {
          viewfinder(g,lens,focused,t);
          // 좁은 시야 바깥의 노출된 주자만 안내한다. 엄폐한 주자는 지도에도 없다.
          card(g,505,147,126,65,{fill:'#121936',border:gold,r:9});
          for (const c of covers) disc(g,515+c.x/6,144+c.y/6,3,'#6B6A7C');
          for (const {r} of bodies) disc(g,515+r.x/6,144+r.y/6,3.5,tagColor(r.p));
          ring(g,515+lens.x/6,144+lens.y/6,13,1.5,ivory);
        } else if (runner && flow.phase!=='slow') {
          const state=runner.caught ? `Watching P${seatOf(follow.p)+1}` : runner.hidden ? 'IN COVER' : 'EXPOSED';
          const color=runner.caught ? ivory : runner.hidden ? aqua : '#FF9986';
          pill(g,184,7,88,24,{border:color});
          text(g,state,228,20,{size:12,color});
        }
        if (flow.phase!=='slow') {
          fx.drawTimer(g,320,18,flow.clockLeft);
          pill(g,10,6,167,33,{border:gold,lineWidth:1.5});
          drawActor(g,fx,solo,30,37,{h:30,action:lens.reload>RELOAD-0.18}); badge(g,solo,62,22);
          text(g,lens.reload>0?'RELOAD':runner?'HUNTER':hunter?'SNAP':'A   SNAP',124,17,{size:11,color:ivory});
          pill(g,85,25,76,7,{border:gold,fill:ink});
          pill(g,87,27,Math.max(3,72*(1-lens.reload/RELOAD)),3,{lineWidth:0,fill:aqua,border:aqua});
          pill(g,483,6,145,28,{border:gold});
          text(g,`Photos   ${captured} / ${team.length}`,555,20,{color:ivory,size:15});
        }
      }
      const hint=hunter?'Aim • C / Click':runner?'Dodge the beam    •    Dash to fresh cover':'Hunter: A snap    •    Runners: A dash to cover';
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,hint,
        [{s:hunter?'Snap all runners!':'Snap every runner!    One survivor saves the team.'}],
        hunter ? {x:11,y:270,w:147,numX:80,numY:92,numSize:37} :
          {x:130,y:46,w:380,numX:runner?490:320,numY:flow.playing?64:111,numSize:37});
    }
    return {update(dt) { flow.update(dt,step); return flow.done ? flow.result : null; }, draw, dispose() { scenery=null; }};
  },
};
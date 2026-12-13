// A swivelling chariot above the arena. Angles are measured from straight down.
import { clamp, splitSolo, drawBg, drawActor, makeJuice, makeJuiceFlow, drawJuiceFlow,
  shadow, text, seatOf, tagColor } from './lib-b/common.mjs';
import { gradient, halo, polygon, pill, wings } from '../ui/draw.mjs';
import { tagSlots } from './lib-fx/olympus.mjs';

const PLAY = 19, X = 320, Y = 88, HP = 4, ROLL = 0.24, WINDUP = 0.62;
const TITLE = 'Zeus Cannon';
const gold = '#FFCB47', hot = '#FF5534', light = '#FFF6BE';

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

// 주자를 따라가되, 살아 있는 이웃들이 한 화면에 들어오면 양쪽 끝에도 여유를 둔다.
function follow(focus,alive) {
  const half=320/1.35-22;
  const xs=alive.map(r=>r.x);
  const left=Math.max(...xs)-half, right=Math.min(...xs)+half;
  // 세 명이 화면보다 더 멀어져도 경계에서 시점이 갑자기 튀지 않는다.
  const x=clamp(focus.x,Math.min(left,right),Math.max(left,right));
  return {x:clamp(x,320/1.35,640-320/1.35),y:clamp(focus.y-44,218,226)};
}

function cursor(g,angle,range) {
  const x=X+Math.sin(angle)*range, y=Y+Math.cos(angle)*range;
  for (const [w,c] of [[4,'#281638'],[2,light]]) {
    g.beginPath(); g.arc(x,y,13,0,2*Math.PI); g.strokeStyle=c; g.lineWidth=w; g.stroke();
    for (const s of [-1,1]) {
      line(g,x+s*8,y,x+s*19,y,c,w); line(g,x,y+s*8,x,y+s*19,c,w);
    }
  }
}

function chariot(g, angle, t, recoil, charged) {
  g.save(); g.translate(X, Y);
  const brass = gradient(g, 0, -14, 0, 14, light, gold, '#B36822', '#6D2915');
  wings(g, 0, -5, 37, 58, gold);
  pill(g, -40, -9, 80, 21, { fill: brass, border: '#5E2E19', lineWidth: 2 });
  for (const s of [-1, 1]) {
    const x = s * 31;
    disc(g, x, 4, 14, '#462337'); disc(g, x, 4, 12, brass); disc(g, x, 4, 9, '#8F4122');
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4 + t * 0.7;
      line(g, x, 4, x + Math.sin(a) * 10, 4 + Math.cos(a) * 10, gold, 2);
    }
    disc(g, x, 4, 5, light); disc(g, x, 4, 3, '#36DFFF');
  }
  g.rotate(-angle); g.translate(0, -recoil * 6);
  const metal = gradient(g, -15, 0, 15, 0, '#924221', gold, light, gold, '#A0521E');
  pill(g, -15, -6, 30, 44, { border: '#462337', fill: metal, lineWidth: 2 });
  for (const y of [8, 24]) pill(g, -17, y, 34, 6, { border: '#723D22', fill: brass });
  pill(g, -19, 27, 38, 18, { border: '#522332', fill: metal, lineWidth: 2 });
  pill(g, -15, 31, 30, 11, { border: light, fill: '#441639', gloss: false });
  polygon(g, [[-2,-5],[8,-5],[1,3],[6,3],[-6,16],[-2,6],[-8,6]], '#853B14');
  halo(g, 0, 37, 27, charged ? '#FF2351' : '#FF9326', charged ? 1 : 0.6);
  g.restore();
}

function flame(g, ball, t) {
  g.save(); g.translate(ball.x, ball.y); g.rotate(-ball.angle);
  halo(g, 0, -5, 31, '#FF5916', 0.96);
  for (let i = 0; i < 3; i++) {
    const k = 11 - 3 * i, c = [hot, '#FFAF17', '#FFF999'][i];
    const tip = -37 + 6 * i + 5 * Math.cos(t * 32 + ball.x);
    polygon(g, [[-k,0],[-k-1,tip*.65],[-4,tip*.43],[1,tip],[5,tip*.46],[k,tip*.72],[k,1]], c);
    disc(g, 0, 0, k, c);
  }
  disc(g, -2, -2, 3, '#FFFFFF'); g.restore();
}

function beam(g, ray, t) {
  g.save(); g.translate(X, Y); g.rotate(-ray.angle);
  const warning = ray.delay > 0;
  if (warning) {
    const blink = Math.sin(t * 37) > 0;
    line(g, 0, 35, 0, 440, blink ? '#FF123974' : '#FF193D42', 39);
    for (const s of [-1, 1]) line(g, 19*s, 35, 19*s, 440, '#FF384B', 2);
    for (let y = 56 + t * 160 % 34; y < 440; y += 34) {
      polygon(g, [[-10,y],[0,y+6],[10,y],[0,y+13]], blink ? '#FFF1E8' : '#FF7E67');
    }
  } else {
    for (const [w, c] of [[53,'#5B84FF69'],[34,'#42CDFF'],[19,'#FFEC47'],[12,'#FFFFFF']]) line(g, 0, 38, 0, 440, c, w);
    for (const side of [-1,1]) {
      let x = 0;
      for (let y = 41; y < 440; y += 15) {
        const d = side * (15 + 14 * Math.sin(y * 0.61 + Math.floor(t * 24)));
        line(g, x, y, d, y + 15, light, 3); x = d;
      }
    }
  }
  g.restore();
}

export default {
  id: 'jailbreak-dodge', kind: '1v3', title: TITLE, durationSec: PLAY + 5.2,
  rules: 'Zeus: sweep your aim for a triple shot every third fireball. Dodge the beam and roll through rings. One survivor saves the team!',
  controls: 'Zeus: mouse or ← → aim, click or A fire, B or ↑ thunder. Runners: move, A roll.',
  create(ctx) {
    const fx = makeJuice(ctx), flow = makeJuiceFlow(ctx, fx, PLAY);
    const { solo, team } = splitSolo(ctx.players);
    const runners = team.map((p, i) => ({ p, x: 320 + (i - (team.length - 1)/2) * 165, y: 272,
      hp: HP, safe: 0, roll: 0, rest: 0, dx: i % 2 ? 1 : -1, dy: 0, think: 0, moving: false }));
    let balls = [], ray = null, angle = 0, target = 0, fire = 0, charge = 0, aim = 0;
    let nextWave = 3.3, wave = null, nextBeam = 2.1, volley = 0, lastAngle = null, special = false;
    let pointer=null, cursorRange=185, shotAt=-1;
    const bearing = r => Math.atan2(r.x - X, r.y - Y);
    const range = r => Math.hypot(r.x - X, r.y - Y);

    function pilot(dt, alive) {
      const key = flow.human(solo), t = flow.sinceGo;
      fire -= dt; charge -= dt; aim -= dt;
      if (key) {
        // 호스트가 전달한 입력만 읽고, 정지한 커서가 방향키를 덮어쓰지 않게 한다.
        const pos=ctx.input.pointer?.(solo.index);
        const turn=Number(key.right)-Number(key.left);
        if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.y)) pointer=null;
        else if (pos.x!==pointer?.x || pos.y!==pointer?.y) {
          pointer={x:pos.x,y:pos.y};
          if (!turn && pos.y>Y) {
            target=clamp(bearing(pos),-1.21,1.21);
            cursorRange=range(pos);
          }
        }
        if (turn) target=clamp(target+turn*dt*2.3,-1.21,1.21);
      } else if (aim <= 0 && alive.length) {
        const r = alive[Math.floor(ctx.rng() * alive.length)];
        aim = 0.36 + ctx.rng() * 0.38;
        target = bearing(r) + (ctx.rng() - 0.5) * 0.22;
      }
      const turnSpeed = key ? 6 : 4;
      if (!ray) angle += clamp(target - angle, -dt*turnSpeed, dt*turnSpeed);
      if (ray) {
        const prev = ray.delay;
        ray.delay -= dt;
        if (prev > 0 && ray.delay <= 0) { shotAt=t; fx.sfx('power_shot'); fx.shake(0.27); }
        if (ray.delay < -0.29) ray = null;
      } else if (charge <= 0 && (key ? special || key.pUp || key.up : t >= nextBeam)) {
        ray = { angle, delay: WINDUP }; charge = 3.3; nextBeam = t + 3.5 + ctx.rng();
        fx.sfx('tick');
      } else if (fire <= 0 && (!key || key.a || key.pA)) {
        fire = 0.6 / flow.tempo + 0.06; shotAt=t;
        // 방향을 바꾸며 쏘면 세 번째에 부채꼴로 퍼진다. 한 곳에 고정하면 단발이다.
        volley = lastAngle == null || Math.abs(angle-lastAngle) >= 0.08 ? volley+1 : 1;
        lastAngle = angle;
        const speed = (204 + 2*t) * flow.tempo;
        for (const spread of (volley % 3 === 0 ? [-0.31,0,0.31] : [0])) {
          const a = angle + spread, sx = Math.sin(a), sy = Math.cos(a);
          balls.push({ angle: a, x: X + sx*38, y: Y + sy*38, vx: sx*speed, vy: sy*speed });
        }
        fx.burst(X + Math.sin(angle)*36, Y + Math.cos(angle)*36, gold, 6); fx.sfx('throw');
      }
      special = false;
      if (t >= nextWave) { wave = { r: 24 }; nextWave += 4.2 / flow.tempo; fx.sfx('hit'); }
      if (wave) { wave.r += dt*151*flow.tempo; if (wave.r > 415) wave = null; }
      for (const b of balls) { b.x += b.vx*dt; b.y += b.vy*dt; }
      balls = balls.filter(b => !b.spent && b.y < 384 && b.x > -25 && b.x < 665);
    }

    function move(r, dt) {
      const key = flow.human(r.p);
      r.safe -= dt; r.rest -= dt; r.roll -= dt; r.think -= dt;
      if (r.roll <= 0 && (key || r.think <= 0)) {
        let dx, dy, roll;
        if (key) {
          dx = Number(key.right) - Number(key.left); dy = Number(key.down) - Number(key.up);
          roll = key.pA && (dx || dy || !(key.left || key.right || key.up || key.down));
        } else {
          r.think = 0.1 + ctx.rng()*0.17;
          const danger = balls.some(b => Math.hypot(b.x + b.vx*.15 - r.x, b.y + b.vy*.15 - r.y) < 34);
          const flash = ray && ray.delay < 0.3 && Math.abs(ray.angle - bearing(r)) < 0.23;
          const ring = wave && Math.abs(wave.r + 17 - range(r)) < 22;
          dx = r.x < 82 ? 1 : r.x > 558 ? -1 : ctx.rng() < 0.16 ? -r.dx : r.dx;
          dy = r.y > 296 ? -0.7 : r.y < 206 ? 0.7 : ctx.rng() - 0.5;
          if (flash) dx = bearing(r) > ray.angle ? 1 : -1;
          if (ring) { dx = (X - r.x)/range(r); dy = (Y - r.y)/range(r); }
          roll = (flash || ring || danger) && ctx.rng() < 0.65;
        }
        const m = Math.hypot(dx, dy);
        if (m) { r.dx = dx/m; r.dy = dy/m; }
        r.moving = !!m;
        if (roll && r.rest <= 0) { r.roll = ROLL; r.rest = 0.88; fx.sfx('jump', r.p.id); }
      }
      const v = r.roll > 0 ? 345 : r.moving ? 121 : 0;
      r.x = clamp(r.x + dt*v*r.dx, 34, 606); r.y = clamp(r.y + dt*v*r.dy, 165, 328);
      if (r.roll > 0 || r.safe > 0) return;
      const ball = balls.find(b => !b.spent && Math.hypot(b.x - r.x, b.y - r.y) < 22);
      const thunder = ray && ray.delay <= 0 && Math.abs(Math.sin(ray.angle - bearing(r))) * range(r) < 27;
      if (ball || thunder || (wave && Math.abs(range(r) - wave.r) < 13)) {
        if (ball) ball.spent = true;
        r.hp--; r.safe = 1.05; r.lastHit = flow.sinceGo;
        fx.burst(r.x, r.y, [gold,hot,light], r.hp ? 9 : 19); fx.sfx('hit', r.p.id);
        fx.squash(r.p.id,'land'); fx.hitStop(r.hp ? 55 : 85);
        if (!r.hp) fx.reaction(r.p.id, 'ko');
      }
    }
    function step(dt) {
      const alive = runners.filter(r => r.hp);
      pilot(dt, alive);
      for (const r of alive) move(r, dt);
      const swept = runners.every(r => !r.hp);
      if (flow.timeUp() || swept) {
        const ids = [...runners].sort((a,b) => b.hp - a.hp || (b.lastHit || 0) - (a.lastHit || 0)).map(r => r.p.id);
        flow.finish({ winners: swept ? [solo.id] : ids, ranking: swept ? [solo.id, ...ids] : [...ids, solo.id] },
          swept ? 'Zeus cleared the arena!' : 'The runners held out!');
      }
    }

    function draw(g) {
      const t = Math.max(0, flow.sinceGo), seat=ctx.viewerSeat;
      const pilotView=seat===seatOf(solo);
      const runner=runners.find(r=>seatOf(r.p)===seat);
      const active=runners.filter(r=>r.hp);
      const recoil=Math.max(0,1-(t-shotAt)/0.2)**2;
      if (!flow.carding) {
        g.save();
        if (runner) {
          const cam=follow(runner.hp ? runner : active[0] || runner,active);
          g.translate(320,180); g.scale(1.35,1.35); g.translate(-cam.x,-cam.y);
        } else if (pilotView && recoil && ctx.juice!==false) {
          // 포구를 중심으로 확대해 마우스 방향은 반동 중에도 변하지 않는다.
          const zoom=1+0.055*recoil;
          g.translate(X,Y); g.scale(zoom,zoom); g.translate(-X,-Y);
        }
      }
      drawBg(g, ctx, 640, 360, () => disc(g, 320, 180, 390, '#342146'));
      if (!flow.carding) {
        fx.beginWorld(g);
        if (wave) for (const [dr, w, c] of [[0,14,'#CA74FF71'],[0,6,'#F57DFF'],[1,2,'#FFFFFF'],[-9,1,'#FFB7F1']]) {
          g.beginPath(); g.arc(X, Y, wave.r + dr, 0, Math.PI*2); g.lineWidth = w; g.strokeStyle = c; g.stroke();
        }
        if (ray) beam(g, ray, t);
        else for (let d = 56; d < 335; d += 18) {
          disc(g, X + Math.sin(angle)*d, Y + Math.cos(angle)*d, 1.6, '#FFE4A08A');
        }
        for (const b of balls) flame(g, b, t);
        if (!runner) {
          drawActor(g,fx,solo,X,Y-10,{h:42,flip:angle<0,action:recoil>0 || !!ray});
          badge(g,solo,X,23);
          chariot(g,angle,t,recoil,!!ray);
        }
        const slot=tagSlots(active.map(r=>({x:r.x,y:r.y+20,h:42})));
        for (const r of [...runners].sort((a,b) => a.y - b.y)) {
          if (!r.hp) { drawActor(g, fx, r.p, r.x, r.y+20, { h: 42 }); continue; }
          const x = r.x;
          shadow(g, x, r.y + 20, 27);
          if (r.roll > 0) {
            for (let i = 1; i <= 4; i++) disc(g, x-r.dx*i*9, r.y+14-r.dy*i*9, 8-i, '#FFFAEB9D');
          }
          g.save(); g.translate(x, r.y);
          if (r.roll > 0) g.rotate((1 - r.roll/ROLL)*Math.PI*2 * Math.sign(r.dx || 1));
          drawActor(g, fx, r.p, 0, 20, { h: 42, flip: r.dx < 0, moving: r.moving, t,
            north: r.dy < 0, action: r.roll > 0, hurt: r.safe > 0.75,
            alpha: r.safe > 0 ? 0.73 + 0.22*Math.sin(t*35) : 1 });
          g.restore();
          const [u,v]=slot(x,r.y-26,26);
          badge(g,r.p,u,v-6);
          if (r.rest <= 0) disc(g,u+9,v-11,2.5,'#7CFFCD');
        }
        if (pilotView && flow.playing) {
          const far=Math.min(290/Math.abs(Math.sin(angle)),240/Math.cos(angle));
          cursor(g,angle,clamp(cursorRange,80,far));
        }
        fx.endWorld(g); fx.drawOverlay(g); g.restore();
        if (flow.phase !== 'slow') {
          fx.drawTimer(g, 72, 20, flow.clockLeft);
          pill(g, 133, 10, 105, 20, { border: charge <= 0 ? gold : '#AB9BC8' });
          const ready=runner ? '⚡  ZEUS' : pilotView ? '⚡  X / ↑' : '⚡  B / ↑';
          text(g,charge<=0 ? ready : `⚡  ${Math.ceil(charge)}`,185,20,{color:light});
          if (runner) {
            pill(g,260,4,82,32,{border:gold});
            drawActor(g,fx,solo,280,33,{h:25,flip:angle<0,action:recoil>0 || !!ray});
            badge(g,solo,317,20);
          }
          runners.forEach((r,i) => {
            const x = 387 + 87*i;
            badge(g, r.p, x, 20);
            for (let k = 0; k < HP; k++) {
              const u = x + 20 + k*13, c = k < r.hp ? '#FF4565' : '#605579';
              disc(g,u-2.6,18,3.5,c); disc(g,u+2.6,18,3.5,c);
              polygon(g, [[u-5.7,20],[u+5.7,20],[u,26]],c); disc(g,u-3,17,1,'#FFDFDA');
            }
          });
        }
      }
      const hint=pilotView ? '← → / Mouse to aim   •   C fire   •   X thunder' : runner ? 'Move to dodge   •   C to roll' : '← → aim   •   A fire   •   B thunder   /   A roll';
      drawJuiceFlow(g,640,360,flow,fx,ctx.players,null,hint,
        [{ s: 'Zeus: aim and fire!     Runners: roll through the rings!' }],
        { x:115, y:320, w:410, numY:flow.playing ? 74 : runner ? 115 : 183, numX:flow.playing ? 171 : 320, numSize:38 });
    }
    return {
      update(dt) {
        // The shell maps B to back; the common five-button latch handles ↑.
        if (!solo.cpu && flow.playing) special ||= ctx.input.pressed(solo.index, 'back') || ctx.input.pressed(solo.index, 'b');
        flow.update(dt, step); return flow.done ? flow.result : null;
      },
      draw, dispose() { balls.length = 0; },
    };
  },
};
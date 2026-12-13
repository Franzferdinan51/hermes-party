import {clamp, splitSolo, tagColor} from './lib-b/common.mjs';
import {actor, contacts, dist, line, oval, run, star, unit} from './token-rush.mjs';
import {gradient, halo, pill, polygon, roundRectPath} from '../ui/draw.mjs';
import {plaque, pointerAim, result, teamRound} from './ambrosia-conveyor.mjs';

const PLAY = 20, ZOOM = 1.35, DROP = .48, RADIUS = 44, DEPTH = .70;
const TOP = 175, LEFT = 124, RIGHT = 516, FAR = 188;
const floorY = y => TOP + y * DEPTH;
const BRASS = '#FFCE58', INK = '#503023', SKY = '#7AFBFF';

function vault(g) {
  const felt = gradient(g, 0, 159, 0, 326, '#14304CDC', '#246075C9', '#122B48E6');
  roundRectPath(g, 98, 161, 444, 164, 24);
  g.fillStyle = felt; g.fill();
  for (const [w, c] of [[10, '#311F27'], [7, '#AE7232'], [3, '#FFE59A']]) {
    g.strokeStyle = c; g.lineWidth = w; g.stroke();
  }
  for (const r of [66, 76, 164]) oval(g, 320, 243, r, r * .43, null, '#FFEAA63D', 1.8);
  g.save(); g.translate(320, 243); g.scale(1, .55);
  star(g, 0, 0, 64, '#FFE7A826', 12, .36); g.restore();
  for (const d of [-1, 1]) {
    const x = 320 + 219 * d;
    for (let j = 0; j < 5; j++) {
      const y = 184 + j * 29;
      oval(g, x, y, 6, 6, '#FFD570', INK); oval(g, x, y, 3, 3, '#195764');
    }
  }
}

function target(g, x, y, dropping, t) {
  const r = RADIUS, hot = dropping > 0, rim = hot ? '#FF5F68' : SKY;
  halo(g, x, y, r + 22, rim, .53, r * .92);
  oval(g, x, y, r, r * DEPTH, hot ? '#740B27AC' : '#060D20B8', rim, 2.4);
  const inner = hot ? .98 * dropping / DROP : .83;
  oval(g, x, y, r * inner, r * inner * DEPTH, null, '#FFF5BD', 1.5);
  for (let i=0; i<4; i++) {
    const a = i * Math.PI / 2 + t * 1.7;
    const point = (rad, b) => [x + rad * Math.cos(b), y + rad * DEPTH * Math.sin(b)];
    polygon(g, [point(r+9,a-.14), point(r+9,a+.14), point(r-6,a)], rim);
  }
}

function crane(g, x, y, spread, hot) {
  const gold = gradient(g, x - 20, 0, x + 20, 0, '#BD611D', '#FFF4A6', '#E9A02F', '#8B4516');
  const gem = hot ? '#FF5050' : SKY;
  for (const [w,c] of [[10,'#312431'],[7,'#BD702A'],[3,'#FFE38D']]) line(g, c, w, x, -40, x, y);
  for (let v = y - 22; v > 32; v -= 12) line(g, '#5A361A', 2, x - 4, v, x + 4, v - 4);
  for (const d of [-1,1]) {
    const joint = x + d * (17 + 15 * spread);
    const arm = [x + 11*d,y + 2, joint,y + 15, x + d*(14+17*spread),y + 32, x + d*(3+20*spread),y + 39];
    for (const [w,c] of [[10,INK],[7,BRASS],[2,'#FFF9BB']]) line(g, c, w, ...arm);
    oval(g, joint, y + 15, 6, 6, gold, INK, 1.5);
    oval(g, joint, y + 15, 2.5, 2.5, gem, INK);
  }
  oval(g, x, y-4, 20, 15, gold, INK, 2);
  pill(g, x - 24, y - 5, 48, 14, {border:INK, top:'#FFEE88', bottom:'#AF641C', lineWidth:2});
  oval(g, x, y+1, 10, 10, gem, INK, 2);
  polygon(g, [[x-2,y-6],[x+4,y-6],[x,y],[x+5,y],[x-4,y+9],[x-1,y+2],[x-6,y+2]], '#FFFDC5');
}

function vaultGame(ctx, fx, flow) {
  const {solo, team} = splitSolo(ctx.players), aim = pointerAim(ctx, solo);
  const runners = team.map((p,i) => ({...actor(p, 320 + (i - (team.length - 1) / 2) * 126, i % 2 ? 138 : 82),
    input:{x:0, y:0}, dodge:0, slot:i}));
  const claw = {x:320, y:46};
  let lock = null, cooldown = 0, dropping = 0, lift = 0, captive = null;
  const canGrab = r => !r.out && dist(claw, r) <= RADIUS;
  function drop() {
    dropping = DROP;
    for (const r of runners) r.dodge = .12 + .34 * ctx.rng();
    fx.sfx('throw');
  }
  function steer(dt) {
    const key = flow.human(solo);
    let dx, dy, go;
    if (key) {
      const mouse = aim(key);
      if (mouse) {
        // 조종석에서 본 바닥으로 포인터를 역투영한다. 로컬 좌석 번호와 무관하다.
        const cx = 320 + (claw.x - 320) * .07, cy = 195 + (claw.y - 94) * .07;
        dx = cx + (mouse.x - 320) / ZOOM - claw.x;
        dy = (cy + (mouse.y - 196) / ZOOM - TOP) / DEPTH - claw.y;
      } else {
        dx = 400 * (+(key.right || key.pRight) - +(key.left || key.pLeft));
        dy = 400 * (+(key.down || key.pDown) - +(key.up || key.pUp));
      }
      go = key.pA;
    } else {
      if (!lock || lock.out) {
        const live = runners.filter(r => !r.out);
        lock = live[Math.floor(ctx.rng() * live.length)];
      }
      dx = lock.x + lock.input.x * 25 - claw.x;
      dy = lock.y + lock.input.y * 25 - claw.y;
      go = dist(lock, claw) < 33;
    }
    const k = Math.min(1, dt * (key ? 280 : 234) * flow.tempo / (Math.hypot(dx, dy) || 1));
    claw.x = clamp(claw.x + k * dx, LEFT, RIGHT); claw.y = clamp(claw.y + k * dy, 0, FAR);
    if (go && cooldown <= 0) drop();
  }
  function flee(r, dt) {
    r.think -= dt;
    if (r.think <= 0) {
      const d = dist(r, claw), v = d < 117 ? 1.6 : .25;
      const a = ctx.rng() * Math.PI * 2;
      const x = v * (r.x - claw.x) / (d || 1) + Math.sin(a) + (320 - r.x) / 172;
      const y = v * (r.y - claw.y) / (d || 1) + Math.cos(a) + (94 - r.y) / 88;
      r.input = unit(x,y); r.think = .16 + ctx.rng() * .22;
    }
    if (dropping > 0 && canGrab(r) && (r.dodge -= dt) <= 0 && !r.cool) {
      const dx = r.x - claw.x, dy = r.y - claw.y;
      const x = r.x < LEFT + 32 ? 1 : r.x > RIGHT - 32 ? -1 : dx / 30;
      const y = r.y < 32 ? 1 : r.y > FAR - 32 ? -1 : dy / 30;
      return {...unit(x,y), a:true};
    }
    return r.input;
  }
  function close() {
    const caught = runners.filter(canGrab).sort((a,b) => dist(claw,a) - dist(claw,b));
    captive = caught[0];
    if (captive) {
      captive.out = true; fx.hitStop(62); fx.shake(.34); fx.sfx('hit');
      fx.burst(claw.x, floorY(claw.y), [BRASS,SKY], 19);
    } else fx.sfx('wrong');
    lift = .56; cooldown = 1.28; lock = null;
  }
  function step(dt) {
    lift = Math.max(0, lift - dt); cooldown -= dt * flow.tempo;
    if (dropping <= 0 && lift <= 0 && runners.some(r => !r.out)) steer(dt);
    for (const r of runners) if (!r.out) {
      const key = flow.human(r.p);
      const control = key ? {...unit(+(key.right || key.pRight) - +(key.left || key.pLeft), +(key.down || key.pDown) - +(key.up || key.pUp)),
        held:key.up || key.down || key.left || key.right, a:key.pA} : flee(r, dt);
      run(r, control, dt, 85, 332, .21, 2.25, fx);
    }
    contacts(runners, 40, () => {});
    for (const r of runners) {
      r.x = clamp(r.x, LEFT, RIGHT); r.y = clamp(r.y, 0, FAR);
    }
    if (dropping > 0 && (dropping -= dt) <= 0) close();
    const caught = runners.filter(r => r.out).length, won = caught === team.length;
    if ((won && !lift) || flow.timeUp()) result(flow, [[solo], team], +!won, `${caught} / ${team.length} caught`);
  }
  return {step, goal:'Solo: catch everyone!   •   Runners: keep one free!',
    hint:'Steer + A to drop   •   A to dash out of the red ring', beat:[67,135],
    camera(p) {
      const r = runners.find(a => a.p === p && !a.out), target = r || claw;
      return {zoom:ZOOM, x:320 + (target.x - 320) * .07, y:195 + (target.y - 94) * .07};
    },
    world(g,t,sprite,reserve) {
      vault(g);
      const x = claw.x, y = floorY(claw.y);
      target(g, x, y, dropping, t);
      if (dropping <= 0 && cooldown <= 0 && runners.some(canGrab)) {
        oval(g,x,y,RADIUS - 4,(RADIUS - 4) * DEPTH,null,'#FFFF9A',3);
      }
      // 잡힌 주자는 집게에 실려 올라간 뒤 진열용 유리구에 들어간다.
      const depth = dropping > 0 ? (1 - dropping / DROP) ** 2 : lift / .56;
      const raised = Math.max(118, y - 95);
      const hub = raised + (y - 40 - raised) * depth, carrying = lift > 0 && captive;
      // 조종석과 보관 선반은 서로 겹치지 않으며 집게가 지나갈 때도 인물이 앞에 보인다.
      const pilot = 426 + (x - 320) * .33;
      line(g, '#462D23', 7, 110, 122, 530, 122);
      line(g, BRASS, 3, 110, 121, 530, 121);
      for (const r of [...runners].sort((a,b) => a.y - b.y)) {
        if (r.out && r !== carrying) {
          const u = 154 + r.slot * 54;
          oval(g, u, 110, 22, 22, '#86EBF55F', '#B8FFFD', 2);
          sprite(r.p,u,125,31,{alpha:.84,hurt:true});
        } else if (!r.out) {
          const v = floorY(r.y);
          if (r.dash) line(g, tagColor(r.p), 6, r.x, v-10, r.x-r.face.x*35, v-10-r.face.y*23);
          oval(g,r.x,v,19,6,'#101339AF',r.cool > 0 ? '#877989' : SKY,2);
          sprite(r.p,r.x,v-2,39,{moving:r.move,flip:r.face.x < 0,north:r.face.y < 0,action:r.dash});
        }
      }
      if (carrying) sprite(captive.p, x, hub + 43, 34, {hurt:true});
      crane(g, x, hub, lift ? .13 : 1 - depth * .4, dropping > 0);
      reserve(x, hub + 10, 35, 30);
      sprite(solo, pilot, 119, 36, {action:dropping > 0 || lift > 0, flip:x < 320});
      pill(g, pilot - 26, 112, 52, 14, {border:INK, top:'#FBC966', bottom:'#903F18'});
      star(g, pilot, 119, 8, '#FFFBB4', 5, .5);
    },
    hud(g, viewer) {
      const r = runners.find(a => a.p === viewer);
      const action = r ? r.out ? 'CAUGHT' : r.cool > 0 ? `DASH   ${r.cool.toFixed(1)}` : 'C   DASH'
        : dropping > 0 ? 'DROPPING!' : cooldown > 0 ? `LIFT   ${cooldown.toFixed(1)}` : viewer ? 'C   DROP' : 'A   DROP';
      plaque(g, 115, action, dropping > 0 ? '#FFA996' : SKY);
      plaque(g, 525, `CAUGHT    ${runners.filter(a => a.out).length} / ${team.length}`, BRASS);
    },
  };
}

export default {
  id:'claw-of-zeus', kind:'1v3', title:'Claw of Zeus', durationSec:PLAY + 5.2,
  rules:'Solo: close the claw over every runner. Runners: dash clear when the ring turns red. Even one escape saves the team!',
  controls:'Move or aim the claw with the mouse. A: drop / dash.',
  create:ctx => teamRound(ctx, PLAY, (fx, flow) => vaultGame(ctx, fx, flow)),
};

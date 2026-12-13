// Preview harness for mini-a minigames (tools/preview/<id>.html). Browser only; not used by the game.
// URL: ?seed=7&speed=1&human=1 (P1 human: WASD + F) &skip=8 (fast-forward N seconds) &n=4 &bg=0 (no HD-2D bg) &juice=0
// C3: loads assets/bg/mg/<mod.id>.png into ctx.bg for whatever module it runs (also the new 4way previews).
import { spritePaths } from '../../ui/draw.mjs';
const LOGINS = ['teknium1', 'jquesnelle', 'kshitijk4poor', 'notwitcheer', 'OutThisLife', 'alt-glitch', 'dskwe', 'helix4u'];
const NAMES = { teknium1: 'Teknium', jquesnelle: 'emozilla', notwitcheer: 'witcheer', kshitijk4poor: 'kshitij' };
const KEYMAP = [
  { KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down', KeyF: 'a' },
  { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'a' },
  { KeyJ: 'left', KeyL: 'right', KeyI: 'up', KeyK: 'down', KeyH: 'a' },
  { Numpad4: 'left', Numpad6: 'right', Numpad8: 'up', Numpad5: 'down', Numpad0: 'a' },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function loadImg(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(im); im.src = src; });
}

export async function runPreview(id) {
  const q = new URLSearchParams(location.search);
  const seed = Number(q.get('seed') || 7), speed = Number(q.get('speed') || 1), skip = Number(q.get('skip') || 0);
  const n = Math.max(1, Math.min(4, Number(q.get('n') || 4))), human = q.get('human') === '1';
  const mod = (await import(`../${id}.mjs`)).default; // resolved relative to this module
  const rng = mulberry32(seed);
  const pick = LOGINS.slice(0, n).map((l, i) => LOGINS[(i + seed) % LOGINS.length]);
  const players = await Promise.all(pick.map(async (login, i) => ({
    id: login, name: NAMES[login] || login, cpu: !(human && i === 0), team: null, index: i,
    frames: await Promise.all(spritePaths(login).map(path => loadImg(`../../${path}`))),
  })));

  const down = new Set(), hit = new Set();
  addEventListener('keydown', (e) => { if (!down.has(e.code)) hit.add(e.code); down.add(e.code); });
  addEventListener('keyup', (e) => down.delete(e.code));
  const codes = (i, key) => Object.keys(KEYMAP[i]).filter((c) => KEYMAP[i][c] === key);
  const input = {
    down: (i, key) => codes(i, key).some((c) => down.has(c)),
    pressed: (i, key) => codes(i, key).some((c) => hit.has(c)),
  };
  const bgImg = q.get('bg') === '0' ? null : await loadImg(`../../assets/bg/mg/${mod.id}.png`);
  const bg = bgImg && bgImg.naturalWidth > 0 ? bgImg : null; // a missing file falls back to the procedural backdrop
  const sfxLog = [];
  window.__mini = { id, result: null, sfx: sfxLog, players: players.map((p) => p.id), bg: !!bg };
  const ctx = { width: 640, height: 360, players, input, sfx: (name) => sfxLog.push(name), rng, speed, bg };
  if (q.get('juice') === '0') ctx.juice = false;
  const inst = mod.create(ctx);

  const cv = document.getElementById('c');
  const g = cv.getContext('2d');
  function fit() {
    const k = Math.max(1, Math.floor(Math.min(innerWidth / 640, (innerHeight - 40) / 360)));
    cv.style.width = `${640 * k}px`; cv.style.height = `${360 * k}px`;
  }
  fit(); addEventListener('resize', fit);
  document.getElementById('info').textContent = `${mod.title} (${mod.kind}) seed ${seed} | ${mod.controls}${human ? ' | P1 = WASD+F' : ' | all CPU'}`;

  for (let t = 0; t < skip; t += 1 / 60) { const r = inst.update(1 / 60); if (r) { window.__mini.result = r; break; } }
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000) * speed; last = now;
    if (!window.__mini.result && q.get('pause') !== '1') {
      const r = inst.update(dt);
      hit.clear();
      if (r) { window.__mini.result = r; document.getElementById('info').textContent += ` | result ${JSON.stringify(r)}`; }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    inst.draw(g);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

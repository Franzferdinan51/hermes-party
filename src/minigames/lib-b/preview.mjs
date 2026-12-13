// Standalone preview runner for mini-b minigames (tools/preview/<id>.html).
// Query: ?seed=7&speed=1&human=1&t=12&teams=ABBB&bg=0&juice=0
//   human=1 -> P1 human (WASD + F), t=N -> fast-forward N simulated seconds then run live.
import { spritePaths } from '../../ui/draw.mjs';
const LOGINS = ['teknium1', 'jquesnelle', 'notwitcheer', 'alt-glitch'];
const NAMES = ['Teknium', 'emozilla', 'witcheer', 'alt-glitch'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadImg(src) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(i); i.src = src; });
}

const KEYMAP = [
  { KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down', KeyF: 'a' },
  { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Enter: 'a' },
  { KeyJ: 'left', KeyL: 'right', KeyI: 'up', KeyK: 'down', KeyH: 'a' },
  { Numpad4: 'left', Numpad6: 'right', Numpad8: 'up', Numpad5: 'down', Numpad0: 'a' },
];

export async function runPreview(mod, defaults = {}) {
  const q = new URLSearchParams(location.search);
  const seed = +(q.get('seed') || 7);
  const speed = +(q.get('speed') || 1);
  const human = q.get('human') === '1';
  const ff = +(q.get('t') || 0);
  const teams = (q.get('teams') || defaults.teams || '').split('');
  const canvas = document.getElementById('c');
  const g = canvas.getContext('2d');
  const status = document.getElementById('status');

  const players = [];
  for (let i = 0; i < 4; i++) {
    const frames = await Promise.all(spritePaths(LOGINS[i]).map(path => loadImg(`../../${path}`)));
    players.push({ id: LOGINS[i], name: NAMES[i], cpu: !(human && i === 0), team: teams[i] || null, index: i, frames });
  }

  const held = new Set(), fresh = new Set();
  addEventListener('keydown', (e) => {
    for (let i = 0; i < 4; i++) { const k = KEYMAP[i][e.code]; if (k) { if (!held.has(i + k)) fresh.add(i + k); held.add(i + k); e.preventDefault(); } }
  });
  addEventListener('keyup', (e) => { for (let i = 0; i < 4; i++) { const k = KEYMAP[i][e.code]; if (k) held.delete(i + k); } });
  const input = { down: (i, k) => held.has(i + k), pressed: (i, k) => fresh.has(i + k) };

  // C3: the module's own HD-2D background (assets/bg/mg/<id>.png) as ctx.bg; a failed load passes null (C1 fallback).
  // ?bg=0 previews the procedural fallback.
  const bgImg = q.get('bg') === '0' ? null : await loadImg(`../../assets/bg/mg/${mod.id}.png`);
  const bg = bgImg && bgImg.naturalWidth > 0 ? bgImg : null;

  const sfxLog = [];
  const game = mod.create({ width: 640, height: 360, players, input, sfx: (n) => sfxLog.push(n), rng: mulberry32(seed), speed, bg,
    juice: q.get('juice') !== '0' });

  function fit() {
    const s = Math.max(1, Math.floor(Math.min(innerWidth / 640, (innerHeight - 30) / 360)));
    canvas.style.width = 640 * s + 'px'; canvas.style.height = 360 * s + 'px';
  }
  fit(); addEventListener('resize', fit);

  let result = null, simT = 0;
  for (; simT < ff && !result; simT += 1 / 60) result = game.update(1 / 60);
  window.__MB = { id: mod.id, get simT() { return simT; }, get result() { return result; }, sfxLog };

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000) * speed; last = now;
    if (!result) { result = game.update(dt); simT += dt; fresh.clear(); }
    game.draw(g);
    status.textContent = `${mod.title} (${mod.kind})  seed ${seed}  t=${simT.toFixed(1)}s  ` +
      (result ? 'RESULT ' + JSON.stringify(result) : 'sfx: ' + sfxLog.slice(-4).join(' '));
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Preview harness for the new-duel minigames (tools/preview/<id>.html). Browser only; not used by the game.
// URL: ?seed=7&speed=1&n=2 (2-4 players) &human=1 (P1 human: WASD + F) &t=6 (fast-forward N s) &pause=1 &juice=0
import { spritePaths } from '../../ui/draw.mjs';
const LOGINS = ['teknium1', 'jquesnelle', 'notwitcheer', 'alt-glitch'];
const NAMES = ['Teknium', 'emozilla', 'witcheer', 'alt-glitch'];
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
  const seed = Number(q.get('seed') || 7), speed = Number(q.get('speed') || 1), ff = Number(q.get('t') || 0);
  const n = Math.max(2, Math.min(4, Number(q.get('n') || 2))), human = q.get('human') === '1';
  const mod = (await import(`../${id}.mjs`)).default;
  const players = await Promise.all(LOGINS.slice(0, n).map(async (login, i) => ({
    id: login, name: NAMES[i], cpu: !(human && i === 0), team: null, index: i,
    frames: await Promise.all(spritePaths(login).map(path => loadImg(`../../${path}`))),
  })));
  const held = new Set(), fresh = new Set();
  addEventListener('keydown', (e) => {
    for (let i = 0; i < 4; i++) { const k = KEYMAP[i][e.code]; if (k) { if (!held.has(i + k)) fresh.add(i + k); held.add(i + k); e.preventDefault(); } }
  });
  addEventListener('keyup', (e) => { for (let i = 0; i < 4; i++) { const k = KEYMAP[i][e.code]; if (k) held.delete(i + k); } });
  const input = { down: (i, k) => held.has(i + k), pressed: (i, k) => fresh.has(i + k) };
  const sfxLog = [];
  // C3: the game's HD-2D background (C1 ctx.bg); a failed load (naturalWidth 0) passes null. ?bg=0 hides it.
  const bgImg = q.get('bg') === '0' ? null : await loadImg(`../../assets/bg/mg/${mod.id}.png`);
  const bg = bgImg && bgImg.naturalWidth ? bgImg : null;
  const ctx = { width: 640, height: 360, players, input, sfx: (s) => sfxLog.push(s), rng: mulberry32(seed), speed, juice: q.get('juice') !== '0', bg };
  const game = mod.create(ctx);
  const cv = document.getElementById('c'), g = cv.getContext('2d'), info = document.getElementById('info');
  function fit() {
    const k = Math.max(1, Math.floor(Math.min(innerWidth / 640, (innerHeight - 30) / 360)));
    cv.style.width = `${640 * k}px`; cv.style.height = `${360 * k}px`;
  }
  fit(); addEventListener('resize', fit);
  let result = null, simT = 0;
  for (; simT < ff && !result; simT += 1 / 60) result = game.update(1 / 60);
  window.__duel = { id, get simT() { return simT; }, get result() { return result; }, get state() { return game.state; }, sfx: sfxLog };
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000) * speed; last = now;
    if (!result && q.get('pause') !== '1') { result = game.update(dt); simT += dt; fresh.clear(); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    game.draw(g);
    info.textContent = `${mod.title} (${mod.kind}) seed ${seed} n ${n} t=${simT.toFixed(1)}s | ${mod.controls}` +
      (human ? ' | P1 = WASD+F' : ' | all CPU') + (result ? ` | RESULT ${JSON.stringify(result)}` : '');
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

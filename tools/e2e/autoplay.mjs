#!/usr/bin/env node
// End-to-end autoplay check (shell node). Serves the repo on 127.0.0.1:8774 (or reuses a running server),
// opens index.html?auto=1&speed=8&seed=<s> per seed, waits for __HP.scene === 'results' (6 min cap),
// asserts round 10, 10 minigames, 0 errors, 4 standings, and saves screenshots into qa/shell/ (gitignored).
//
// Playwright is NOT a repo dependency. Point PW_DIR at a folder with node_modules/playwright, e.g.
//   mkdir -p ~/.hermes/profiles/kami/cache/scratch/hp-e2e && cd $_ && npm i playwright@1.66.0
//   PW_DIR=~/.hermes/profiles/kami/cache/scratch/hp-e2e node tools/e2e/autoplay.mjs 1 2 3
import {spawn} from 'node:child_process'
import {existsSync, mkdirSync, readdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const PORT = Number(process.env.PORT || 8774)
const SPEED = Number(process.env.SPEED || 8)
const TIMEOUT = Number(process.env.TIMEOUT_S || 360) * 1000
const PW_DIR = process.env.PW_DIR || join(process.env.HOME, '.hermes/profiles/kami/cache/scratch/hp-e2e')
const seeds = process.argv.slice(2).map(Number).filter(Number.isFinite)
if (!seeds.length) seeds.push(1, 2, 3)
const OUT = join(ROOT, 'qa/shell')
mkdirSync(OUT, {recursive: true})

const require = createRequire(join(PW_DIR, 'package.json'))
const {chromium} = require('playwright')

async function serverUp() {
  try { return (await fetch(`http://127.0.0.1:${PORT}/index.html`)).ok } catch { return false }
}

let server = null
if (!(await serverUp())) {
  server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {cwd: ROOT, stdio: 'ignore'})
  for (let i = 0; i < 50 && !(await serverUp()); i += 1) await new Promise(r => setTimeout(r, 100))
}

// Use the bundled browser when present, else any cached headless shell / chromium build (CHROME_PATH overrides).
function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (existsSync(chromium.executablePath())) return undefined
  const cache = join(process.env.HOME, 'Library/Caches/ms-playwright')
  const dirs = existsSync(cache) ? readdirSync(cache).sort().reverse() : []
  for (const d of dirs) {
    const candidates = [
      join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'),
      join(cache, d, 'chrome-headless-shell-linux64/chrome-headless-shell'),
    ]
    const hit = candidates.find(existsSync)
    if (hit) return hit
  }
  return undefined
}
const browser = await chromium.launch({executablePath: findBrowser(), args: ['--autoplay-policy=no-user-gesture-required']})
let failed = 0
try {
  // Title screenshot from a normal (non-auto) load.
  {
    const page = await browser.newPage({viewport: {width: 1280, height: 720}})
    await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=1`)
    await page.waitForFunction(() => window.__HP?.scene !== 'loading' && window.__APP?.scene?.name === 'title', null, {timeout: 30000})
    await page.mouse.click(640, 360)
    await page.waitForTimeout(1600)
    await page.screenshot({path: join(OUT, 'title.png')})
    await page.close()
  }
  for (const seed of seeds) {
    const page = await browser.newPage({viewport: {width: 1280, height: 720}})
    const consoleErrors = []
    page.on('pageerror', err => consoleErrors.push(String(err)))
    const t0 = Date.now()
    await page.goto(`http://127.0.0.1:${PORT}/index.html?auto=1&speed=${SPEED}&seed=${seed}`)
    const shots = new Set()
    const want = {
      select: hp => hp.scene === 'select',
      board: hp => hp.scene === 'board' && hp.round >= 1 && !hp.stage,
      roulette: hp => hp.stage === 'roulette',
      howto: hp => hp.scene === 'minigame' && hp.stage === 'rules',
      minigame: hp => hp.scene === 'minigame' && hp.stage === 'play' && (hp._playT = (hp._playT ?? 0) + 1) > 0,
      results: hp => hp.scene === 'results',
    }
    let hp = null
    let playSeen = 0
    for (;;) {
      hp = await page.evaluate(() => {
        const h = window.__HP
        return h && {scene: window.__APP?.scene?.name ?? h.scene, hpScene: h.scene, stage: h.stage, round: h.round, rounds: h.rounds,
          played: h.minigamesPlayed.length, errors: h.errors.length, standings: h.standings.length, winners: h.winners}
      })
      if (hp) {
        hp.scene = hp.hpScene === 'results' ? 'results' : hp.scene
        if (hp.stage === 'play') playSeen += 1
        for (const [name, test] of Object.entries(want)) {
          if (seed !== seeds[0] || shots.has(name)) continue
          const ok = name === 'minigame' ? hp.stage === 'play' && playSeen >= 8 : test(hp)
          if (ok) { shots.add(name); await page.screenshot({path: join(OUT, `${name}.png`)}) }
        }
        if (hp.hpScene === 'results') break
      }
      if (Date.now() - t0 > TIMEOUT) break
      await page.waitForTimeout(100)
    }
    await page.waitForTimeout(2500)
    if (seed === seeds[0]) await page.screenshot({path: join(OUT, 'results.png')})
    const final = await page.evaluate(() => ({
      scene: window.__HP.scene, round: window.__HP.round, played: window.__HP.minigamesPlayed,
      errors: window.__HP.errors, standings: window.__HP.standings, maxCovered: window.__HP.maxCovered,
      transitions: window.__HP.transitions.length,
      frenzy: window.__HP.events.filter(e => e.type === 'frenzy').map(e => e.round),
      bonus: window.__HP.events.filter(e => e.type === 'bonus-star').length,
      stars: window.__HP.events.filter(e => e.type === 'star').length,
      bgm: window.__HP.bgmLog,
      kinds: window.__HP.events.filter(e => e.type === 'minigame').map(e => e.kind),
      duels: window.__HP.duelsPlayed.map(d => `${d.game}:${d.winner ?? 'tie'}`),
    }))
    const secs = ((Date.now() - t0) / 1000).toFixed(1)
    const problems = []
    if (final.scene !== 'results') problems.push(`scene ${final.scene}`)
    if (final.round !== 10) problems.push(`round ${final.round}`)
    if (final.played.length !== 10) problems.push(`${final.played.length} minigames`)
    if (final.errors.length || consoleErrors.length) problems.push(`errors ${JSON.stringify([...final.errors, ...consoleErrors]).slice(0, 1500)}`)
    if (final.standings.length !== 4) problems.push(`standings ${final.standings.length}`)
    if (final.maxCovered > 0.15) problems.push(`covered ${final.maxCovered.toFixed(3)} s`)
    // MPDS bag: the same minigame never two rounds in a row (round minigames and board duels).
    const repeats = final.played.filter((id, i) => i > 0 && id === final.played[i - 1])
    if (repeats.length) problems.push(`back-to-back repeat ${repeats.join(',')}`)
    const duelIds = final.duels.map(d => d.split(':')[0])
    if (duelIds.some(id => !['gradient-descent', 'tug-of-weights'].includes(id))) problems.push(`duel game ${duelIds}`)
    if (duelIds.some((id, i) => i > 0 && id === duelIds[i - 1])) problems.push(`back-to-back duel ${duelIds}`)
    console.log(`seed ${seed}: ${problems.length ? 'FAIL' : 'PASS'} in ${secs}s | round ${final.round} | minigames ${final.played.length} ` +
      `[${final.played.join(',')}] kinds [${final.kinds.join(',')}] duels [${final.duels.join(',')}] | frenzy@${final.frenzy} | stars ${final.stars} bonus ${final.bonus} | ` +
      `errors ${final.errors.length + consoleErrors.length} | max covered ${final.maxCovered.toFixed(3)} s | wipes ${final.transitions} | ` +
      `standings ${final.standings.map(r => `${r.rank}.${r.id}(${r.stars}★ ${r.coins}c)`).join(' ')}`)
    console.log(`  bgm sequence: ${final.bgm.join(' > ')}`)
    if (problems.length) { failed += 1; console.log(`  problems: ${problems.join('; ')}`) }
    await page.close()
  }
} finally {
  await browser.close()
  server?.kill()
}
console.log(failed ? `${failed} seed(s) failed` : `all ${seeds.length} seeds passed`)
process.exit(failed ? 1 : 0)

// 규칙 카드 미리보기(DEMO): 모든 미니게임과 결투에서 CPU 전용 인스턴스가 예외 없이 돌고, 끝나면 새 시드로
// 다시 시작하며, 실제 경기의 결과와 rng 호출 수를 바꾸지 않는다.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MINIGAMES, DUEL_POOL} from '../src/minigames/registry.mjs'
import {buildRoster} from '../src/ui/roster.mjs'
import {AudioDirector} from '../src/audio.mjs'
import {rngFrom} from '../src/ui/util.mjs'
import {Input} from '../src/ui/input.mjs'
import {Assets, Sprites} from '../src/ui/draw.mjs'
import {MinigameScene, DEMO_HOLD} from '../src/scenes/minigame.mjs'
import {BoardScene} from '../src/scenes/board.mjs'

const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))
const DT = 1 / 30

function rig({human = false, params = {}} = {}) {
  const assets = new Assets(), errors = [], sounds = []
  const audio = new AudioDirector({muted: true})
  const sfx = audio.sfx.bind(audio)
  audio.sfx = (name, opts) => { sounds.push(name); return sfx(name, opts) }
  const app = {assets, sprites: new Sprites(assets), audio, input: new Input(), roster, sounds, errors,
    params: {seed: 11, speed: 1, ...params}, hp: {minigamesPlayed: [], duelsPlayed: [], events: []}, rng: rngFrom(3),
    wipe: (_, {onCovered}) => onCovered(), logError: msg => errors.push(String(msg)),
  }
  const players = roster.slice(0, 4).map(({login: id, name}, seat) => ({id, name, seat, cpu: !(human && seat === 0)}))
  return {app, board: new BoardScene(app, players)}
}

// 미니게임 하나의 생성 인스턴스를 추적한다(id, 규칙, 길이는 원본 그대로).
function tracked(mg) {
  const made = []
  return {made, mg: {...mg, create: ctx => {
    const inst = mg.create(ctx), rec = {ctx, inst, disposed: 0}
    const dispose = inst.dispose?.bind(inst)
    inst.dispose = () => { rec.disposed++; dispose?.() }
    made.push(rec)
    return inst
  }}}
}

function sceneFor(app, board, mg, duel) {
  const o = board.order
  if (duel) return new MinigameScene(app, {mg, board, pending: {kind: 'duel'}, duel: {player: o[0], rival: o[2], stake: 10}})
  const teams = mg.kind === '1v3' ? {A: [o[0]], B: o.slice(1)} : mg.kind === '2v2' ? {A: o.slice(0, 2), B: o.slice(2)} : null
  return new MinigameScene(app, {mg, board, pending: {kind: mg.kind, teams}})
}

// 확장 Canvas API까지 받아 주는 무동작 컨텍스트. shadowBlur 설정은 기록한다.
function stubG() {
  const blur = []
  const g = new Proxy({globalAlpha: 1, measureText: s => ({width: String(s).length * 6}),
    createLinearGradient: () => ({addColorStop() {}}), createRadialGradient: () => ({addColorStop() {}}),
    getImageData: () => ({data: new Uint8ClampedArray(4)})},
  {get: (o, k) => k in o ? o[k] : () => {}, set: (o, k, v) => { if (k === 'shadowBlur' && v) blur.push(v); o[k] = v; return true }})
  return {g, blur}
}

const CASES = [
  ...MINIGAMES.map(mg => ({mg, duel: mg.kind === 'duel'})),
  ...DUEL_POOL.filter(mg => mg.kind !== 'duel').map(mg => ({mg, duel: true})),
]

test('미리보기 대상: 22종 미니게임과 결투 풀 4종', () => {
  assert.equal(MINIGAMES.length, 22)
  assert.equal(CASES.filter(c => c.duel).length, DUEL_POOL.length)
})

for (const {mg: base, duel} of CASES) {
  test(`DEMO ${base.id}${duel ? ' (결투)' : ''}: CPU 전용·무음·공유 화면으로 돌고 끝나면 새 시드로 다시 시작한다`, () => {
    const {app, board} = rig({human: true})
    const {mg, made} = tracked(base)
    const scene = sceneFor(app, board, mg, duel)
    scene.enter()
    assert.equal(scene.viewerSeat, 0, '사람 한 명이면 실제 경기는 개인 화면이다')
    const {g, blur} = stubG()
    const cap = base.durationSec + 3 + DEMO_HOLD + 6
    let frames = 0
    for (; frames * DT < cap && scene.demoRuns < 1; frames++) {
      scene.update(DT); app.input.endStep()
      if (frames % 4 === 0) scene.draw(g)
    }
    assert.deepEqual(app.errors, [])
    assert.equal(scene.stage, 'rules', '사람이 누르기 전에는 규칙 카드에 머문다')
    assert.ok(scene.demoRuns >= 1, `한 판이 ${cap}s 안에 끝나 다시 시작해야 한다`)
    for (let i = 0; i < 60; i++) { scene.update(DT); app.input.endStep(); if (i % 4 === 0) scene.draw(g) }
    assert.deepEqual(app.errors, [])
    assert.ok(scene.demo?.inst, '두 번째 판이 돌고 있다')
    assert.equal(made.length, 2)
    assert.equal(made[0].disposed, 1, '끝난 판은 dispose된다')
    for (const {ctx} of made) {
      assert.equal(ctx.viewerSeat, null)
      assert.ok(ctx.players.every(p => p.cpu))
      assert.equal(ctx.players.length, duel ? 2 : 4)
      assert.ok(!ctx.input.down(0, 'a') && !ctx.input.pressed(0, 'a') && ctx.input.pointer(0) === null)
    }
    assert.notEqual(made[0].ctx.rng(), made[1].ctx.rng(), '판마다 다른 시드')
    assert.deepEqual(app.sounds, [], '미리보기는 효과음을 내지 않는다')
    assert.deepEqual(blur, [], 'shadowBlur 금지')
    assert.equal(app.hp.stage, 'rules')
    scene.leave()
    assert.equal(scene.demo, null)
    assert.equal(made[1].disposed, 1, 'leave()에서 dispose된다')
  })
}

// 끝까지 CPU 경기를 돌려 결과와 실제 rng 호출 수를 기록한다.
function playOut(base, duel, {demo}) {
  const {app, board} = rig()
  const {mg, made} = tracked(base)
  const scene = sceneFor(app, board, mg, duel)
  if (!demo) scene.demoOff = true
  let calls = 0
  const rng = scene.rng
  scene.rng = () => { calls++; return rng() }
  scene.enter()
  const {g} = stubG()
  let sawDemo = false
  for (let i = 0; i < 60 * 60 && !scene.result; i++) {
    scene.update(DT); app.input.endStep()
    if (scene.demo) sawDemo = true
    if (scene.stage === 'play') assert.equal(scene.demo, null, '경기 중에는 미리보기가 없다')
    if (demo && i % 5 === 0) scene.draw(g)
  }
  assert.deepEqual(app.errors, [])
  assert.ok(scene.result, `${base.id}: 결과 없음`)
  assert.equal(sawDemo, demo)
  const demos = made.filter(r => r.ctx.rng !== scene.playCtx.rng)
  assert.ok(demos.every(r => r.disposed === 1), '미리보기는 경기 시작 때 dispose된다')
  const result = scene.result
  scene.leave()
  return {result, calls, demos: demos.length}
}

for (const {mg, duel} of CASES) {
  test(`DEMO ${mg.id}${duel ? ' (결투)' : ''}: 미리보기 유무와 관계없이 실제 결과와 rng 호출 수가 같다`, () => {
    const off = playOut(mg, duel, {demo: false}), on = playOut(mg, duel, {demo: true})
    assert.equal(off.demos, 0); assert.ok(on.demos >= 1)
    assert.deepEqual(on.result, off.result)
    assert.equal(on.calls, off.calls)
  })
}

test('DEMO: 미리보기가 던지면 로그만 남기고 끄며 실제 흐름은 계속된다', () => {
  const {app, board} = rig()
  const base = MINIGAMES[0]
  let n = 0
  const mg = {...base, create: ctx => {
    if (++n === 1) return {update() { throw new Error('demo boom') }, draw() {}}
    return base.create(ctx)
  }}
  const scene = sceneFor(app, board, mg, false)
  scene.enter()
  const {g} = stubG()
  for (let i = 0; i < 60 * 60 && !scene.result; i++) { scene.update(DT); app.input.endStep(); scene.draw(g) }
  assert.equal(app.errors.length, 1)
  assert.match(app.errors[0], /demo update: Error: demo boom/)
  assert.ok(scene.demoOff && !scene.demo)
  assert.ok(scene.result && !scene.failed, '실제 경기는 정상 종료')
  scene.leave()
})

test('DEMO: 자동 플레이 배속(auto, speed>1)에서는 미리보기를 만들지 않는다', () => {
  const {app, board} = rig({params: {auto: true, speed: 8}})
  const {mg, made} = tracked(MINIGAMES[0])
  const scene = sceneFor(app, board, mg, false)
  scene.enter()
  for (let i = 0; i < 400 && scene.stage !== 'play'; i++) { scene.update(DT); app.input.endStep() }
  assert.equal(scene.stage, 'play')
  assert.equal(made.length, 1, '실제 경기 인스턴스 하나뿐')
  scene.leave()
})

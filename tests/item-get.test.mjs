// 보드 아이템 획득 연출: 아이콘 팝 → 가방 비행, 가득 참 튕김, 배속 압축, 효과음 순서.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildRoster} from '../src/ui/roster.mjs'
import {AudioDirector, DUCK_RAMP} from '../src/audio.mjs'
import {Co, rngFrom} from '../src/ui/util.mjs'
import {Input} from '../src/ui/input.mjs'
import {BoardScene, ITEM_BEAT, ITEM_FAST, ITEM_JINGLE_DELAY} from '../src/scenes/board.mjs'
import * as ui from '../src/ui/draw.mjs'

function canvasRig() {
  const calls = [], stack = []
  const g = {globalAlpha: 1, calls,
    save() { stack.push(g.globalAlpha) }, restore() { g.globalAlpha = stack.pop() },
    measureText(s) { return {width: String(s).length * 6} },
  }
  for (const op of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'fill', 'stroke', 'fillText', 'fillRect', 'translate', 'scale']) {
    g[op] = (...args) => calls.push([op, ...args])
  }
  return g
}

function rig({speed = 1} = {}) {
  const roster = buildRoster(JSON.parse(readFileSync(new URL('../assets/sprites/roster.source.json', import.meta.url))))
  const assets = new ui.Assets(), audio = new AudioDirector({muted: true})
  const sprites = new ui.Sprites(assets)
  sprites.draw = () => {}
  const base = rngFrom(3)
  let rngCalls = 0
  const app = {assets, roster, sprites, audio, actions: [], params: {seed: 3, speed, auto: false}, hp: {events: []},
    rng: () => { rngCalls += 1; return base() }, input: new Input(),
    startSelect() {}, startTitle() {}, startGame() {}}
  const players = roster.slice(0, 4).map(({login: id, name}, seat) => ({id, name, seat, cpu: true}))
  const b = new BoardScene(app, players)
  const step = () => { b.update(1 / 60); app.input.endStep() }
  const play = event => {
    b.co = new Co(b.playOne(event))
    const t0 = b.t
    for (let i = 0; i < 600 && !b.co.done; i++) step()
    assert.ok(b.co.done, 'item event finishes')
    return b.t - t0
  }
  return {app, b, step, play, rngCalls: () => rngCalls}
}

const labels = g => g.calls.filter(([op]) => op === 'fillText').map(([, s]) => s)

test('item get: 아이콘이 머리 위로 튀어나오고, 비행이 끝난 뒤 가방에 들어간다', () => {
  const {app, b, step, rngCalls} = rig()
  const player = b.order[1], v = b.v(player)
  b.co = new Co(b.playOne({type: 'item', player, item: 'golden-pipe', action: 'get'}))
  step()
  assert.equal(b.itemPops.length, 1)
  const pop = b.itemPops[0]
  assert.deepEqual([pop.kind, pop.item, pop.player, pop.golden, pop.slot], ['get', 'golden-pipe', player, true, 0])
  assert.deepEqual(v.items, [], '날아가는 동안에는 가방이 비어 있다')
  // 읽을 시간: 팝 + 머무름이 0.9~1.1 s.
  assert.ok(pop.pop + pop.hold >= 0.9 && pop.pop + pop.hold <= 1.25, String(pop.pop + pop.hold))
  for (let i = 0; i < 30; i++) step()
  // draw()는 화면 공간 배지를 그리되 상태와 rng를 바꾸지 않는다.
  const before = rngCalls(), snapshot = JSON.stringify({t: b.t, pops: b.itemPops, items: v.items})
  const g = canvasRig(); b.draw(g)
  assert.ok(labels(g).includes('Got Golden Pipe!'), labels(g).join('|'))
  assert.equal(rngCalls(), before)
  assert.equal(JSON.stringify({t: b.t, pops: b.itemPops, items: v.items}), snapshot)
  for (let i = 0; i < 600 && !b.co.done; i++) step()
  assert.deepEqual(v.items, ['golden-pipe'])
  assert.equal(v.bagSlot, 0)
  assert.ok(b.t - v.bagT < 0.5, '가방 슬롯이 방금 튀었다')
  // 두 번째 아이템은 다음 빈칸(1번)으로 날아간다.
  b.co = new Co(b.playOne({type: 'item', player, item: 'double-dice', action: 'get'})); step()
  assert.equal(b.itemPops.at(-1).slot, 1)
  assert.equal(b.itemPops.at(-1).golden, false)
})

test('item full: 아이콘이 튀어나왔다 튕겨 나가고 가방은 그대로', () => {
  const {b, step, play} = rig()
  const player = b.order[0], v = b.v(player)
  v.items.push('double-dice', 'triple-dice', 'trap-hex')
  b.co = new Co(b.playOne({type: 'item', player, item: 'golden-pipe', action: 'full'}))
  step()
  assert.equal(b.itemPops[0].kind, 'full')
  const g = canvasRig(); b.draw(g)
  assert.deepEqual(v.items, ['double-dice', 'triple-dice', 'trap-hex'])
  for (let i = 0; i < 20; i++) step()
  const g2 = canvasRig(); b.draw(g2)
  assert.ok(labels(g2).includes('Items full!'))
  for (let i = 0; i < 600 && !b.co.done; i++) step()
  assert.deepEqual(v.items, ['double-dice', 'triple-dice', 'trap-hex'])
  for (let i = 0; i < 120; i++) step()
  assert.equal(b.itemPops.length, 0, '연출은 끝나면 사라진다')
  assert.ok(play({type: 'item', player, item: 'golden-pipe', action: 'full'}) < 1)
})

test('item get: speed 8에서는 대기시간이 압축된다(예전 0.7 s 이하)', () => {
  const event = s => ({type: 'item', player: s.b.order[0], item: 'golden-pipe', action: 'get'})
  const slow = rig({speed: 1}), fast = rig({speed: 8})
  const tSlow = slow.play(event(slow)), tFast = fast.play(event(fast))
  const beat = ITEM_BEAT.pop + ITEM_BEAT.hold + ITEM_BEAT.gold + ITEM_BEAT.fly + ITEM_BEAT.settle
  const quick = ITEM_FAST.pop + ITEM_FAST.hold + ITEM_FAST.fly + ITEM_FAST.settle
  assert.ok(Math.abs(tSlow - beat) < 0.05, `${tSlow} vs ${beat}`)
  assert.ok(Math.abs(tFast - quick) < 0.05, `${tFast} vs ${quick}`)
  assert.ok(tFast <= 0.71 && tFast < tSlow / 2, `${tFast} / ${tSlow}`)
  const full = rig({speed: 8})
  full.b.v(full.b.order[0]).items.push('a', 'b', 'c')
  assert.ok(full.play({type: 'item', player: full.b.order[0], item: 'golden-pipe', action: 'full'}) <= 0.5)
  assert.ok(full.play({type: 'item', player: full.b.order[0], item: 'a', action: 'use'}) <= 0.5)
})

test('item get: 팝 차임 → 지연 징글 → 가방 확인음 순서, 징글은 차임 꼬리 뒤에 시작', () => {
  const {app, b, play} = rig()
  play({type: 'item', player: b.order[0], item: 'golden-pipe', action: 'get'})
  const cues = app.audio.trace.filter(e => e.op === 'sfx' || e.op === 'jingle').map(e => `${e.op}:${e.name}`)
  assert.deepEqual(cues, ['sfx:bonus', 'jingle:item_get', 'sfx:item'])
  const jingle = app.audio.trace.find(e => e.op === 'jingle')
  assert.equal(jingle.delay, ITEM_JINGLE_DELAY)
  assert.ok(ITEM_JINGLE_DELAY + DUCK_RAMP >= 0.3, '0.36 s 팝 차임과 징글 머리가 겹치지 않는다')
})

test('item use: 메뉴 확인음 위에 사용 차임, Golden Pipe는 워프가 whoosh → 도착 차임', () => {
  const {app, b, play} = rig()
  const v = b.v(b.order[0])
  v.items.push('double-dice', 'golden-pipe')
  play({type: 'item', player: v.id, item: 'double-dice', action: 'use'})
  assert.deepEqual(v.items, ['golden-pipe'])
  const names = () => app.audio.trace.filter(e => e.op === 'sfx').map(e => e.name)
  assert.deepEqual(names(), ['item', 'bonus'])
  app.audio.trace.length = 0
  play({type: 'item', player: v.id, item: 'golden-pipe', action: 'use'})
  assert.deepEqual(names(), ['item'], '파이프 차임은 워프 도착이 낸다')
  app.audio.trace.length = 0
  play({type: 'warp', player: v.id, to: 'L10', reason: 'golden-pipe'})
  assert.deepEqual(names(), ['whoosh', 'bonus'])
  assert.equal(v.space, 'L10')
})

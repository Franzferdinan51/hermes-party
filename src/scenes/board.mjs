// Board play: order roll, turns (items, dice, walking, branches, star, spaces, duels), camera, HUD,
// minigame roulette hand-off, frenzy. Everything is driven by engine events played back one by one.
import {BoardGame, DEFAULT_RULES, effectiveType} from '../engine/engine.mjs'
import {OLYMPUS, BOARD_ART, GEOMETRY} from '../engine/boards/olympus.mjs'
import {chooseAction} from '../engine/cpu.mjs'
import {pickMinigame, KIND_LABEL, MinigameBag} from '../minigames/registry.mjs'
import {C, SEAT, POSE, MC_POSE, drawHost, text, measure, coinIcon, starIcon, drawDiceCube, ordinal, card, pill, gradient, halo,
  polygon, drawRays, drawSparkles, roundRectPath, sweep, wings, keyCap, itemIcon, rankMedal} from '../ui/draw.mjs'
import {Anim, Speech, Menu, Banner, Float, pop} from '../ui/widgets.mjs'
import {createEventGame} from '../ui/event-games.mjs'
import {Roulette} from '../ui/roulette.mjs'
import {Camera} from '../ui/camera.mjs'
import {KEYCAPS, PC_KEYCAPS, PC_KEY_HELP} from '../ui/input.mjs'
import {Co, clamp, lerp, easeOut, easeOutBack, easeInOut, rngFrom, shuffle} from '../ui/util.mjs'

// 온라인에서는 어느 키 묶음을 쓰든 이 브라우저의 좌석만 조작한다.
function roomInput(input) {
  const space = key => key === 'a' && input.code('Space')
  return {
    take: (_, key) => input.anyTake(key) || space(key),
    pressed: (_, key) => input.anyPressed(key) || space(key),
    down: (_, key) => [0, 1, 2, 3].some(i => input.down(i, key)),
    takeTaps: () => input.takeTaps(),
    code: code => input.code(code),
    codeDown: code => input.codeDown(code),
    get localSeat() { return input.localSeat },
  }
}

const keycaps = (input, seat) => input.localSeat != null ? PC_KEYCAPS : KEYCAPS[seat]

export const ITEM_NAME = {'double-dice': 'Double Dice', 'triple-dice': 'Triple Dice', 'golden-pipe': 'Golden Pipe',
  'steal-item': 'Hermes Glove', 'trap-hex': 'Lightning Trap', 'cursed-dice': 'Cursed Dice', 'warp-swap': 'Warp Swap'}
const ITEM_HELP = {'double-dice': 'Roll two dice', 'triple-dice': 'Roll three dice', 'golden-pipe': 'Warp to the step before the Star',
  'steal-item': 'Steal an item from a rival', 'trap-hex': 'Take 10c (15c Frenzy) on landing',
  'cursed-dice': 'Lock a rival’s next roll to 1–3', 'warp-swap': 'Trade board spots with a rival'}

function playerPose(v) {
  if (v.reaction != null) return v.reaction
  if (v.hop > 0) {
    const left = Math.floor(v.walk / 0.11) % 2 === 0
    if (v.north) return left ? POSE.BACK_L : POSE.BACK_R
    return left ? POSE.WALK_L : POSE.WALK_R
  }
  if (v.backT > 0) return POSE.BACK_IDLE
  if (v.jumpT > 0) return v.dice?.shown ? POSE.ACTION : POSE.JUMP
  return POSE.IDLE
}

// bump: 막 들어온 슬롯 {slot, k(0..1)}. 슬롯이 살짝 튀고 테두리가 밝아진다.
function bagSlots(g, items, x, y, h = 18, bump = null) {
  for (let i = 0; i < 3; i++) {
    const left = x + i * SLOT_STEP
    const hit = bump?.slot === i ? Math.sin(Math.PI * clamp(bump.k, 0, 1)) : 0
    const top = y - Math.round(3 * hit)
    roundRectPath(g, left, top, 21, h, 4)
    g.fillStyle = C.deep; g.fill?.()
    g.strokeStyle = hit > 0.2 ? C.white : items[i] ? C.lilac : '#7074A6'; g.lineWidth = hit > 0.2 ? 2 : 1; g.stroke?.()
    if (items[i]) itemIcon(g, items[i], left + (21 - h) / 2 + 1, top + 1, h - 2)
    else { g.fillStyle = C.dim; g.fillRect(left + 9, y + h / 2 - 1, 3, 2) }
  }
}

// 선택/확정/관전은 기존 Menu가 처리한다. 마우스도 그려진 행과 같은 간격을 쓴다.
class TurnMenu extends Menu {
  get height() { return 40 + this.options.length * 31 }
  get rowsY() { return Math.round(this.y - this.height / 2) + 30 }
  tapRow(y) { return Math.floor((y - this.rowsY) / 31) }

  draw(g) {
    const {x, y, w, t, color, rowsY} = this, left = x - w / 2
    pop(g, this.anim.k, x, y, () => {
      card(g, left, rowsY - 30, w, this.height, {r: 16, border: color, lineWidth: 2})
      text(g, this.title, left + 14, rowsY - 10, {size: 13, weight: 900, maxWidth: w - 52, color: C.white})
      if (this.seat != null) keyCap(g, keycaps(this.app.input, this.seat).a, left + w - 30, rowsY - 24, color,
        {pulse: true, pressed: this.chosen !== null, t})
      this.options.forEach(({label, icon, enabled, sub}, i) => {
        const top = rowsY + i * 31, selected = this.index === i
        if (selected) {
          card(g, left + 7, top, w - 14, 28, {r: 9, top: C.white, bottom: color, border: C.white, lineWidth: 1})
          const dx = left + 15 + Math.round(1.5 * Math.sin(t * 6))
          polygon(g, [[dx, top + 9], [dx + 6, top + 14], [dx, top + 19]], C.navy)
        }
        g.save(); if (!enabled) g.globalAlpha *= 0.55
        icon?.(g, left + 26, top + 6)
        text(g, label, left + 48, top + 19, {size: 13, weight: 900, color: selected ? C.deep : C.white,
          shadow: null, maxWidth: w - (sub ? 120 : 60)})
        if (sub) text(g, sub, left + w - 14, top + 18, {size: 10, align: 'right', maxWidth: 54,
          color: selected ? C.navy : C.lilac, shadow: null})
        g.restore()
      })
    })
  }
}

class TurnBanner extends Banner {
  draw(g) {
    const {t, hold, sub, title, color} = this
    const k = easeOut(t / 0.25) - easeOut((t - hold - 0.25) / 0.25)
    const w = clamp(measure(g, title, 25) + 66, 278, 428)
    pop(g, k, 320, this.y, () => {
      const x = 320 - w / 2, y = this.y - 27
      wings(g, 320, this.y, w / 2 - 5, 61, color)
      card(g, x, y, w, 53, {border: color, top: C.peri2, r: 18, lineWidth: 2.5, rivets: true})
      if (g.clip) {
        g.save(); roundRectPath(g, x, y, w, 53, 18); g.clip(); sweep(g, x, y, w, 53, t, 1.6); g.restore()
      }
      text(g, title, 320, y + (sub ? 31 : 35), {size: 25, weight: 900, color: C.white,
        align: 'center', maxWidth: w - 36, outline: C.navy})
      if (sub) {
        pill(g, x + 19, y + 39, w - 38, 22, {border: color, fill: C.navy})
        text(g, sub, 320, y + 54, {size: 12, color: C.marble, align: 'center', maxWidth: w - 54})
      }
    })
  }
}

class ShopMenu extends Menu {
  constructor(app, v, stock, cpuPick) {
    super(app, {title: 'Shop Shrine', seat: v.cpu ? null : v.seat, cpuPick, think: 0.45,
      options: stock.map(o => ({...o, label: ITEM_NAME[o.item] ?? 'Leave'})), y: 180, w: 352})
    this.buyer = v
    this.cancel = stock.length - 1
    this.tapRows = !v.cpu
  }

  tapRow(y) { return Math.floor((y - 103) / 45) }

  draw(g) {
    const {buyer: v, t, index, app, anim} = this
    pop(g, anim.k, 320,180, () => {
      card(g,134,54,372,255,{r: 24, border: '#82F7DB', lineWidth: 3, top: '#15546D', bottom: C.navy, rivets: true})
      wings(g,320,49,107,45,'#65E7C4')
      pill(g,213,28,214,41,{border: C.marble, top: '#0F9989', bottom: '#10445B', lineWidth: 2})
      const icon = app.assets.img(spacePath('shop'))
      if (icon) g.drawImage(icon,224,33,30,30)
      text(g, this.title, 331,56,{size: 22, weight: 900, align: 'center', color: C.white})
      text(g, `P${v.seat + 1} · ${v.name}`, 155, 91, {size: 14, weight: 900, color: SEAT[v.seat], maxWidth: 135, outline: C.deep})
      coinIcon(g, app.assets, 302, 77, 1.25)
      text(g, String(v.coins), 322, 91, {size: 16, color: C.gold, maxWidth: 36})
      text(g, 'BAG', 374, 90, {size: 10, color: C.marble})
      bagSlots(g, v.items, 405, 75)
      this.options.forEach(({item, label, cost, enabled}, i) => {
        const y = 103 + i * 45, active = i === index
        const ink = active ? C.navy : enabled ? C.white : C.lilac
        card(g, 150, y, 340, 40, {r: 12, border: active ? C.white : '#9096CC', lineWidth: active ? 2 : 1,
          top: active ? C.white : C.indigo, bottom: active ? '#80F0CC' : C.deep})
        if (active) {
          const x = 159 + Math.sin(t * 6) * 2
          polygon(g, [[x, y + 14], [x + 7, y + 20], [x, y + 26]], C.navy)
        }
        if (!item) {
          text(g, label, 320, y + 26, {size: 16, align: 'center', color: ink, shadow: null}); return
        }
        card(g, 172, y + 3, 34, 34, {r: 9, border: C.lilac, shadow: false})
        itemIcon(g, item, 175, y + 6, 28)
        text(g, label, 215, y + 18, {size: 16, weight: 900, color: ink, shadow: null})
        text(g, ITEM_HELP[item], 215, y + 32, {size: 11, color: active ? C.indigo : '#D7DAFA', shadow: null, maxWidth: 198})
        pill(g, 422, y + 7, 57, 26, {border: enabled ? C.gold : C.red})
        text(g, `${cost}c`, 450, y + 25, {size: 16, color: enabled ? C.gold : '#FF9898', align: 'center'})
      })
      if (v.cpu) text(g, 'CPU', 320, 297, {size: 12, align: 'center'})
      else {
        const keys = keycaps(app.input, v.seat)
        keyCap(g, keys.a, 245, 285, C.green, {t, pulse: true})
        text(g, 'Buy', 270, 298, {size: 12, color: C.white})
        keyCap(g, keys.b, 325, 285)
        text(g, 'Leave', 350, 298, {size: 12, color: C.white})
      }
    })
  }
}
const STEP_T = 0.29, COIN_BEAT = 0.20
const SCALE = 0.76                 // ~73 px tall characters (sprites are ~96 px); khope: bigger
const TILE = 56                    // 엔진 좌표가 곧 타일 중심이다.
const FAN = 52                     // x spacing of players sharing a space (73 px chars; 44 still overlapped 4-up)
export const REACT_ZOOM = 1.3      // ?/star/duel/friend reaction close-up
const BOARD_ZOOM = 1.06, WALK_ZOOM = 0.92
export const PUNCH = 0.055         // 턴 시작에도 1.12배 이내로 유지
const LEAD = 40                    // camera look-ahead while walking (world px)
const FOCUS_DY = 68                // 머리 위의 블록과 발밑 경로를 함께 담는다.
export const OVERVIEW = Math.min(640 / BOARD_ART.width, 360 / BOARD_ART.height)   // whole board in view
const WORLD_W = BOARD_ART.width, WORLD_H = BOARD_ART.height
export const REWARD_HOLD = 1.6
export const SPEECH_HOLD = 0.8
const CARD_W = 126, CARD_H = 46
const CARD_POS = [7, 140, 374, 507]
const HUD_Y = 5
const STAR_X = 50, COUNT_Y = 22
const SLOT_X = 46, SLOT_Y = 30, SLOT_STEP = 25
// 아이템 연출 박자(장면 시간). 배속 > 1이면 압축한 박자를 쓴다: 획득 전체 0.68 s로 예전 0.7 s 이하.
export const ITEM_BEAT = {pop: 0.28, hold: 0.8, gold: 0.15, fly: 0.5, settle: 0.2,
  fullHold: 0.3, knock: 0.4, useHold: 0.2, fade: 0.26, useGap: 0.1}
export const ITEM_FAST = {pop: 0.16, hold: 0.22, gold: 0, fly: 0.26, settle: 0.04,
  fullHold: 0.12, knock: 0.2, useHold: 0.08, fade: 0.16, useGap: 0.06}
export const ITEM_JINGLE_DELAY = 0.2      // + DUCK_RAMP 0.15 = 0.35 s: 팝 차임(0.36 s) 꼬리에서 징글 시작
// sfx() gain 배수(매니페스트 sfxGain에 곱한다).
export const ITEM_SFX = {pop: 0.45, popGold: 0.62, bag: 0.55, fullPop: 0.5, fullKnock: 0.6, use: 0.42}
const BAG_BUMP = 0.35
const STANDS = [-84, -28, 28, 84]

// 원화의 아테나상, 번개 신전, 원형 경기장, 서쪽 구름섬, 동쪽 대리석 테라스 중심점.
const LANDMARKS = [
  [1280, 596, "Athena's Plaza"], [660, 552, 'Thunder Temple'], [1910, 584, 'Colosseum Gate'],
  [272, 1310, 'Cloud Shrine'], [1950, 1020, 'Marble Terrace'],
]
export function landmarkOf({x, y}) {
  const distance = ([cx, cy]) => (cx - x) ** 2 + (cy - y) ** 2
  return LANDMARKS.reduce((a, b) => distance(a) <= distance(b) ? a : b)[2]
}

const RISE_SEC = 0.65, FLIGHT_SEC = 1.3
// 북쪽 테두리에서도 별을 자르지 않도록 두 지점의 고도에 맞춰 곡률을 제한한다.
function meteorPoint({from, to}, t) {
  const k = clamp(t, 0, 1)
  const u = k * k * (3 - 2 * k)
  const y = lerp(from.y - 100, to.y, u)
  const lift = Math.min(245, (y - 78) * 0.84)
  return {x: lerp(from.x, to.x, u), y: y - 4 * u * (1 - u) * lift}
}

const REGIONAL = 0.5
const spacePath = type => `assets/ui/spaces/${type}.png`

// 청록색 차양과 대리석 기둥은 타일과 함께 한 번만 굽는다.
function drawShopArch(g, {x, y}) {
  g.save(); g.translate(x, y)
  const marble = gradient(g, -8, 0, 8, 0, '#9B95BE', C.white, '#ADAAD6')
  for (const side of [-1, 1]) {
    const dx = side * 42
    card(g, dx - 7, -70, 14, 79, {r: 4, border: C.navy, fill: marble})
    for (const dy of [-68, -2]) card(g, dx - 11, dy, 22, 12, {r: 3, border: C.indigo, top: C.marble, bottom: C.lilac})
  }
  polygon(g, [[-57,-57],[-46,-87],[46,-87],[57,-57]], C.navy)
  for (let i = -4; i <= 4; i++) {
    const a = i * 10, b = i * 12
    polygon(g, [[a-5,-85],[a+5,-85],[b+6,-59],[b+5,-54],[b,-51],[b-5,-54],[b-6,-59]],
      i % 2 ? '#FFF8DA' : gradient(g, 0, -85, 0, -50, '#39EBCE', '#037D91'))
  }
  pill(g, -36, -100, 72, 26, {border: C.marble, lineWidth: 2, top: '#137B86', bottom: '#06394E'})
  text(g, 'SHOP', 0, -81, {align: 'center', size: 17, weight: 900, color: C.white})
  g.restore()
}

function stand(start, seat) {
  return {x: start.x + STANDS[seat], y: start.y - (seat % 2 ? 6 : 12)}
}

function surface(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h)
  if (globalThis.document?.createElement) return Object.assign(document.createElement('canvas'), {width: w, height: h})
  return null
}

function ring(g, x, y, radius, color, alpha, width = 2) {
  if (!g.arc) return
  g.save()
  g.globalAlpha *= alpha
  g.strokeStyle = color; g.lineWidth = width
  g.beginPath(); g.arc(x, y, radius, 0, Math.PI * 2); g.stroke()
  g.restore()
}

// An octagonal, foreshortened marble dais. The front lip stays inside the south edge of the art.
function drawPlaza(g, start) {
  g.save(); g.translate(start.x, start.y - 6)
  const rim = [[-111,-22],[-70,-63],[70,-63],[111,-22],[111,20],[71,57],[-71,57],[-111,20]]
  const tier = (scale, dy, paint) => polygon(g, rim.map(([x, y]) => [x * scale, y * scale + dy]), paint)
  const gold = gradient(g, -70, -60, 60, 58, '#BC7024', '#FFF8AE', C.gold, '#BD7622', '#FFDF76')
  const marble = gradient(g, 0, -58, 0, 54, '#B4B5DA', C.white, '#FFF1CE', '#C0C1E3')
  tier(1.03, 10, C.deep); tier(1.02, 7, C.peri2); tier(1.01, 4, C.white)
  tier(1.02, 0, C.navy); tier(1, 0, gold); tier(0.95, 0, '#906234'); tier(0.93, 0, marble)
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12
    const spoke = k => [Math.cos(a + k) * 98, Math.sin(a + k) * 49]
    polygon(g, [[0, 0], spoke(0), spoke(0.13)], '#A7A5C939')
  }
  for (const side of [-1, 1]) {
    // Gilt palmettes on the lower rim and fluted gateposts framing the rear.
    for (let i = 0; i < 6; i++) {
      const x = side * (39 + i * 9), y = 46 - i * i * 0.53
      polygon(g, [[x,y],[x + side * 2,y - 10],[x + side * 7,y - 14],[x + side * 6,y - 6]], '#B77528')
      polygon(g, [[x,y],[x + side * 6,y - 12],[x + side * 5,y - 5]], '#FFEC8A')
    }
    const x = side * 111
    card(g, x - 8, -72, 16, 51, {r: 3, border: C.indigo, fill: marble})
    for (const dx of [-4, 0, 4]) polygon(g, [[x + dx - 1,-65],[x + dx + 1,-65],[x + dx,-30]], C.dim)
    for (const y of [-75, -30]) card(g, x - 12, y, 24, 9, {r: 3, fill: gold, border: C.navy})
    polygon(g, [[x,-91],[x+7,-81],[x,-74],[x-7,-81]], C.peri2)
    polygon(g, [[x,-91],[x,-77],[x-7,-81]], C.lilac)
  }
  STANDS.forEach((x, seat) => {
    const y = stand(start, seat).y - start.y + 6
    pill(g, x - 24, y - 8, 48, 23, {fill: C.indigo, border: C.deep})
    pill(g, x - 24, y - 12, 48, 22, {fill: marble, border: gold, lineWidth: 2})
    pill(g, x - 20, y - 9, 40, 17, {fill: SEAT[seat], border: C.navy})
  })
  wings(g, 0, 29, 39, 31, C.gold)
  card(g, -41, 18, 82, 28, {r: 10, border: gold, lineWidth: 3, top: C.peri2, bottom: C.indigo})
  text(g, 'START', 0, 39, {size: 19, weight: 900, color: '#FFE58A', align: 'center', outline: C.navy})
  g.restore()
}

let cloudSprite = null
function getCloudSprite() {
  if (cloudSprite !== null) return cloudSprite
  try {
    const c = surface(440, 140)
    if (!c) { cloudSprite = false; return false }
    const ctx = c.getContext('2d')
    halo(ctx, 208, 86, 185, '#5B76AC', 0.16, 40)
    halo(ctx, 220, 66, 192, C.white, 0.42, 22)
    halo(ctx, 178, 56, 84, C.white, 0.36, 32)
    halo(ctx, 260, 60, 62, C.white, 0.32, 22)
    cloudSprite = c
  } catch { cloudSprite = false }
  return cloudSprite
}

// Subtle light and cached wisps drift over the stone, behind the players and dice.
function atmosphere(g, t) {
  const sun = 1218
  g.save()
  halo(g, sun, 33, 170, '#FFF6D8', 0.55 + 0.1 * Math.sin(t * 0.7))
  const light = gradient(g, sun, 0, sun - 360, 520, '#FFFBEA58', '#FFF7E122', '#FFF7E100')
  for (let i = 0; i < 6; i++) {
    const dx = 110 + i * 165 + 40 * Math.sin(i + t * 0.28)
    const w = i % 2 === 0 ? 96 : 44
    polygon(g, [[sun, 31], [sun - dx, 610], [sun - dx - w, 610]], light)
  }
  g.restore()
  const cloud = getCloudSprite()
  if (cloud && g.drawImage) {
    for (let i = 0; i < 5; i++) {
      const x = ((i * 719 + t * (8 + (i % 3) * 2)) % (WORLD_W + 480)) - 240
      const y = 40 + i * 135 + 8 * Math.sin(t * 0.32 + i)
      g.drawImage(cloud, Math.round(x - 220), Math.round(y - 66))
    }
  }
  drawSparkles(g, t, {w: WORLD_W, h: WORLD_H}, {count: 42, speed: 6, size: 2, alpha: 0.68})
}

const PRIZE_LABEL = {'golden-pipe': 'Golden Pipe!', 'coins-20': '20 Coins', star: 'A Star!', 'swap-first': 'Swap with 1st'}
const PRIZES = ['golden-pipe', 'coins-20', 'star', 'swap-first']
const KEYS_SHORT = ['WASD + F', 'Arrows + Enter', 'IJKL + H', 'Numpad + 0']
export const EMOTES = [
  {code: 'Digit1', text: 'HAHA!', color: C.gold, sfx: 'menu_ok'},
  {code: 'Digit2', text: 'WHAT?!', color: '#7CE4FF', sfx: 'bonus'},
  {code: 'Digit3', text: 'NOOO!', color: '#FF8598', sfx: 'wrong'},
  {code: 'Digit4', text: 'GG!', color: C.green, sfx: 'coin_one'},
]

export class BoardScene {
  name = 'board'

  /** players: [{id (login), name, seat, cpu}] in seat order. */
  constructor(app, players, rules = app.net?.room?.rules ?? app.rules ?? DEFAULT_RULES) {
    this.app = app
    this.rules = rules
    this.spaces = new Map(OLYMPUS.spaces.map(s => [s.id, s]))
    this.traps = new Map() // 엔진은 이동을 미리 계산하므로, 화면에서는 발동 연출까지 소유자를 유지한다.
    this.eventSpaces = [...this.spaces.values()].filter(s => s.type === 'event')
    this.bakedBoard = null
    this.hudCards = new Map()
    const start = this.spaces.get(OLYMPUS.start)
    this.players = players
    this.net = app.net?.inRoom ? app.net : null
    app.input.setHumanSeats?.(this.net ? [] : this.humanSeats())
    this.view = new Map(players.map(p => [p.id, {
      ...p, ...this.layoutSpace(start.id, p.seat), space: start.id, coins: rules.startCoins, stars: 0, items: [],
      walk: 0, flip: false, alpha: 1, hop: 0, jumpT: 0, dice: null, counter: null, bagT: -9, bagSlot: -1,
    }]))
    this.input = this.net ? roomInput(app.input) : app.input
    if (this.net) {
      const takeover = ({seat}) => {
        const p = players.find(p => p.seat === seat)
        if (p) p.cpu = this.v(p.id).cpu = true
      }
      for (const slot of this.net.room.seats) if (slot.cpu) takeover(slot)
      this.offTakeover = this.net.on('seat_cpu_takeover', takeover)
      this.offEmote = this.net.on('emote', ({seat, id}) => this.showEmote(seat, id))
    }
    this.emotes = new Map()
    this.lastEmoteAt = -9
    this.order = players.map(p => p.id)
    // B3: one camera owns x, y and zoom; every pan/zoom is an eased shot (>= 0.5 s).
    this.cam = new Camera({worldW: WORLD_W, worldH: WORLD_H, x: start.x, y: start.y - FOCUS_DY, zoom: BOARD_ZOOM})
    this.follow = null            // current shot target: {x,y} or () => {x,y}
    this.duelOutcome = null
    this.duelCount = 0
    this.widgets = []
    this.floats = []
    this.flyers = []
    this.itemPops = []                // 아이템 획득·가득 아이콘 연출 (화면 공간 HUD 레이어)
    this.t = 0
    this.dt = 0
    this.lastReward = -9
    this.lastSpeech = -9
    this.game = null
    this.round = 1
    this.rounds = rules.rounds
    this.frenzy = false
    this.active = null
    this.branch = null
    this.starSpace = null
    this.starShown = true
    this.starMeteor = null
    this.bag = new MinigameBag()      // MPDS shuffled bag per kind: no back-to-back repeats
    this.flash = null
    this.prompt = null
    this.co = new Co(this.main())
  }

  enter() {
    const humans = this.humanSeats()
    this.localSeat = this.net?.seat ?? (humans.length === 1 ? humans[0] : null)
    this.app.input.setLocalSeat?.(this.localSeat)
    if (this.game) this.boardMusic()
    else {
      this.app.audio.stopBgm()
      this.app.audio.prefetch('intro_order')
    }
    this.app.hp.scene = 'board'
    this.app.hp.stage = null
  }

  boardMusic() { this.app.audio.bgm(this.frenzy ? 'frenzy' : 'board') }

  // ---------------- helpers ----------------
  layoutSpace(id, seat) {
    const s = this.spaces.get(id)
    return id === OLYMPUS.start ? stand(s, seat) : s
  }
  get state() { return this.game?.state }
  v(id) { return this.view.get(id) }
  humanSeats() { return this.players.filter(p => !p.cpu).map(p => p.seat) }
  seatOf(v) { return v.cpu ? null : v.seat }
  nameOf(id) { return this.v(id)?.name ?? id }

  dispatch(action) {
    const events = this.game.dispatch(action)
    const hp = this.app.hp
    for (const e of events) hp.events.push(e)
    if (hp.events.length > 4000) hp.events.splice(0, hp.events.length - 4000)
    return events
  }

  updateStandings() {
    const rows = this.order.map(id => ({id, name: this.nameOf(id), stars: this.v(id).stars, coins: this.v(id).coins}))
    for (const r of rows) r.rank = 1 + rows.filter(o => o.stars > r.stars || (o.stars === r.stars && o.coins > r.coins)).length
    this.app.hp.standings = rows
    return rows
  }

  /** Screen point of a player (iris focus). */
  screenOf(id) {
    const v = this.v(id)
    if (!v) return {x: 320, y: 180}
    const p = this.cam.toScreen(v.x, v.y - FOCUS_DY)
    return {x: clamp(p.x, 0, 640), y: clamp(p.y, 0, 360)}
  }

  /** Live camera target for a player (tracks them while they walk). */
  focusOf(id) { return () => { const v = this.v(id); return v ? {x: v.x, y: v.y - FOCUS_DY} : {x: this.cam.x, y: this.cam.y} } }

  /** Start an eased camera shot (pan and/or zoom, >= 0.5 s) without waiting. */
  aim(target, opts = {}) { this.follow = target; this.cam.go(target, opts) }
  /** Eased camera shot, then wait until it arrives. */
  *shot(target, {zoom = BOARD_ZOOM, dur = 0.8, max = 3} = {}) { this.aim(target, {zoom, dur}); yield* this.waitCam(max) }
  /** Ease back to the active player at normal zoom if a reaction close-up is still on. */
  *unzoom() { if (this.active && Math.abs(this.cam.base - BOARD_ZOOM) > 0.01) yield* this.shot(this.focusOf(this.active), {zoom: BOARD_ZOOM, dur: 0.6}) }

  *waitCam(max = 3) { const t0 = this.t; while (!this.cam.settled && this.t - t0 < max) yield 0 }
  *waitHold() {
    const cpu = this.v(this.active)?.cpu
    while (this.t - this.lastReward < (cpu ? 0.8 : REWARD_HOLD) || this.t - this.lastSpeech < (cpu ? 0.4 : SPEECH_HOLD)) yield 0
  }
  *ui(w) { this.widgets.push(w); while (!w.done) yield 0; return w.result }

  *say(body, {seats, speaker, login, pose = MC_POSE.TALK} = {}) {
    const f = typeof this.follow === 'function' ? this.follow() : this.follow
    const top = !!f && this.cam.toScreen(f.x, f.y).y > 220
    // 대사 위젯의 기존 초상화 자리에만 진행자 전용 포즈를 그린다.
    const {input, audio, sprites} = this.app
    const portrait = {draw: (g, id, frame, ...args) => id === 'nous-girl'
      ? drawHost(sprites, g, pose, ...args) : sprites.draw(g, id, frame, ...args)}
    // 원격 화면에서 로컬 확인 키를 기다리면 다음 입력을 재생할 수 없다.
    yield* this.ui(new Speech({input, audio, sprites: portrait}, {text: body, seats: this.net ? [] : seats ?? [], speaker, login, top}))
    this.lastSpeech = this.t
  }

  /** Seats allowed to advance a line during `id`'s turn: that player if human, else none (auto). */
  turnSeats(id) { const v = this.v(id); return v && !v.cpu ? [v.seat] : [] }

  *banner(title, opts) {
    const focus = typeof this.follow === 'function' ? this.follow() : this.follow
    const y = !focus || this.cam.zoom < 0.7 ? 180 : this.cam.toScreen(focus.x, focus.y).y > 220 ? 122 : 262
    const Ribbon = opts?.turn ? TurnBanner : Banner
    yield* this.ui(new Ribbon(title, {y, ...opts}))
  }

  // 관전자도 같은 메뉴와 닫힘 애니메이션을 보되 키·탭·CPU 타이머는 소유자만 읽는다.
  // 중간 화면 전환과 엔진 명령을 구분한다. 예: action-menu → use-item → choose.
  *menu(w, v, phase, actionAt) {
    if (!this.net) return actionAt(yield* this.ui(w))
    w.app = {input: this.input, audio: this.app.audio, assets: this.app.assets}
    const think = w.think
    w.seat = null; w.tapRows = false; w.think = Infinity
    this.widgets.push(w)
    const candidates = w.options.map((o, i) => o.enabled ? actionAt(i) : null)
    const indexOf = action => candidates.findIndex(c => c && Object.keys(c).every(k => c[k] === action[k]))
    let last = w.index
    const action = yield* this.net.boardAction(v.seat, phase, preview => {
      w.seat = this.seatOf(v); w.tapRows = !v.cpu; w.think = think
      if (w.index !== last) preview({index: last = w.index})
      return candidates[w.chosen]
    }, ({index}) => {
      if (Number.isInteger(index) && candidates[index]) w.index = index
    }, a => indexOf(a) >= 0)
    if (w.chosen === null) {
      w.index = indexOf(action)
      w.confirm()
    }
    while (!w.done) yield 0
    return action
  }

  *choose(title, options, v, cpuIndex, phase, actionAt, cancel = -1) {
    const m = new Menu(this.app, {title, options, seat: this.seatOf(v), cpuPick: Math.max(0, cpuIndex), color: SEAT[v.seat]})
    m.cancel = cancel
    m.tapRows = !v.cpu
    return yield* this.menu(m, v, phase, actionAt)
  }

  /** Wait until any active jingle finishes so dice rolls never cut over opening fanfare (skipped at fast speed). */
  *waitJingle() {
    while ((this.app.params?.speed ?? 1) <= 1 && (this.app.audio.jingleRemaining?.() ?? 0) > 0) yield 0
  }

  // ---------------- flow ----------------
  *main() {
    const start = this.spaces.get(OLYMPUS.start)
    // Overview → the actual central temple → four staggered arrivals on the last beats.
    // The decoded buffer clock, not a guessed duration or the dialogue speed, releases the dice.
    this.aim({x: WORLD_W / 2, y: WORLD_H / 2}, {zoom: OVERVIEW})
    for (const v of this.view.values()) v.coins = 0
    this.app.audio.jingle('turn_start')
    yield* this.banner('OLYMPUS COLOSSEUM', {sub: `${this.rounds} Turns · Collect Stars!`, color: C.gold, hold: 2.0, y: 180})
    yield* this.shot({x: GEOMETRY.templeCx, y: GEOMETRY.templeCy}, {zoom: 1.12, dur: 1.4})
    yield* this.banner('STAR SHRINE', {sub: '20 Coins for a Star!', color: C.gold, hold: 1.45, y: 270})
    yield* this.shot({x: start.x, y: start.y - 98}, {zoom: 1.10, dur: 1.8})
    for (const p of this.players) {
      this.v(p.id).jumpT = 0.45
      this.app.audio.sfx('jump', {gain: 0.55, rate: 1 + p.seat * 0.08})
      yield 0.24
    }
    yield* this.waitJingle()
    this.app.audio.bgm('intro_order')
    this.app.audio.prefetch('star_show')
    yield* this.orderRoll()
    // 엔진이 이미 지급한 시작금을 보여 주기만 한다. 시작 잔액은 중복 가산하지 않는다.
    this.app.audio.sfx('coin_big')
    for (const {id, coins} of this.state.players) {
      const v = this.v(id)
      this.apply({type: 'coins', player: id, amount: coins, balance: coins})
      this.floats.push(new Float(`+${coins}`, v.x, v.y - 86, {icon: 'coin', color: C.gold}))
    }
    this.updateStandings()
    yield* this.banner(`${this.rules.startCoins} Coins Each!`, {color: C.gold, y: 100, hold: 1.45})
    yield* this.say('Bring me 20 coins and I will trade you a Star. Here is where it waits right now!', {seats: this.humanSeats()})
    const star = this.spaces.get(this.starSpace)
    this.app.audio.bgm('star_show')
    this.app.audio.prefetch('board')
    yield* this.shot({x: star.x, y: star.y - 40}, {zoom: 1.08, dur: 1, max: 4})
    this.starPop = 0
    yield* this.banner(`FIRST STAR · ${landmarkOf(star)}!`, {color: C.gold, hold: 2.0, y: 286})
    yield* this.shot(this.focusOf(this.order[0]), {zoom: BOARD_ZOOM, dur: 0.9, max: 4})
    this.app.audio.sfx('turn_banner')
    yield* this.banner(`TURN 1/${this.rounds}`, {turn: true, sub: 'Let the games begin!'})
    this.boardMusic()
    this.skipNextTurnBanner = true
    yield* this.loop()
  }

  *orderRoll() {
    yield* this.say('Welcome to Olympus! Hit your dice block. Highest roll goes first!', {seats: this.humanSeats()})
    yield* this.waitJingle()
    const values = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], this.app.rng).slice(0, this.players.length)
    const spin = this.app.audio.loop('dice_spin')
    const delays = this.players.map((p, i) => 0.6 + this.app.rng() * 0.6 + i * 0.3)
    for (const p of this.players) this.v(p.id).dice = {spin: true, faces: [1], shown: null, t: this.app.rng() * 10}
    const net = this.net, sent = new Set()
    const human = this.players.filter(p => !p.cpu && (!net || p.seat === net.seat))
    this.prompt = human.length ? `${human.map(p => `P${p.seat + 1} · ${keycaps(this.input, p.seat).a}`).join(' / ')}   Hit your block!` : null
    const t0 = this.t
    while (this.players.some(p => this.v(p.id).dice.spin)) {
      this.players.forEach((p, i) => {
        const v = this.v(p.id)
        const d = v.dice
        if (!d.spin) return
        const pressed = () => p.cpu ? this.t - t0 > delays[i] : this.input.take(p.seat, 'a')
        if (net) {
          if (!net.orderHits.has(p.seat)) {
            if (!sent.has(p.seat) && net.controls(p.seat) && pressed() &&
                net.send('board_action', {seat: p.seat, action: {type: 'order-hit'}})) sent.add(p.seat)
            return
          }
        } else if (!pressed()) return
        d.spin = false; d.shown = [values[i]]; d.hitT = this.t; v.jumpT = 0.45; this.app.audio.sfx('dice_hit')
      })
      if (!human.some(p => this.v(p.id).dice.spin)) this.prompt = null
      yield 0
    }
    this.prompt = null
    spin.stop()
    yield 0.95
    let rows = this.players.map((p, i) => ({id: p.id, value: values[i]})).sort((a, b) => b.value - a.value)
    if (net) {
      let published = false
      while (!net.orderRows) {
        if (net.isHost && !published) published = net.send('board_action', {seat: net.seat, action: {type: 'order-final', rows}})
        yield 0
      }
      rows = net.orderRows
    }
    for (const v of this.view.values()) v.dice = null
    this.orderRanks = {start: this.t, rows}
    this.app.audio.sfx('turn_banner')
    yield 1.8
    this.orderRanks = null
    this.order = rows.map(row => row.id)
    const {rounds, bonusStars, startCoins} = this.rules
    this.game = new BoardGame(OLYMPUS, {seed: this.app.params.seed, players: this.order, rounds, bonusStars, startCoins})
    const st = this.game.state
    this.rounds = st.rounds
    this.round = st.round
    this.starSpace = st.star
    this.app.hp.round = this.round
    this.app.hp.rounds = this.rounds
  }

  *loop() {
    for (;;) {
      const st = this.game.state
      if (st.phase === 'minigame') { yield* this.toMinigame(st); return }
      if (st.phase === 'results') return
      yield* this.turn()
    }
  }

  *turn() {
    const id = this.game.state.active
    const v = this.v(id)
    yield* this.waitHold()
    this.active = id
    yield* this.shot(this.focusOf(id), {dur: 0.9})
    this.cam.punchZoom(PUNCH, 0.9)
    v.jumpT = 0.45
    if (this.skipNextTurnBanner) this.skipNextTurnBanner = false
    else this.app.audio.sfx('turn_banner')
    const keys = this.localSeat != null ? PC_KEY_HELP : KEYS_SHORT[v.seat]
    const sub = v.cpu ? `CPU · P${v.seat + 1} · Hold Shift / Space for 2×` : `P${v.seat + 1} · ${keys}`
    yield* this.banner(`${v.name}'s Turn!`, {turn: true, sub, color: SEAT[v.seat], hold: v.cpu ? 0.85 : 1.1})
    yield 0.25
    // 강탈과 함정 선택은 주사위를 굴리기 전의 같은 턴 안에서 끝난다.
    for (;;) {
      const s = this.game.state
      if (s.phase === 'end') {
        yield* this.waitHold()
        const end = yield* this.confirm(v, {type: 'end'})
        yield* this.play(this.dispatch(end))
        yield 0.85
        return
      }
      if (s.phase === 'minigame' || s.phase === 'results') return
      if (s.phase !== 'roll') {
        const action = yield* this.decide(s, v)
        yield* this.play(this.dispatch(action))
        continue
      }
      // LAN에서는 이탈 시점이나 화면 배속에 관계없이 모두 같은 결정 단계를 지난다.
      if (!this.net && (v.cpu || this.app.params.auto)) {
        const action = chooseAction(s, this.app.rng)
        if (action.type === 'use-item') { yield* this.play(this.dispatch(action)); continue }
      } else if (this.net || (this.app.params.speed ?? 1) <= 1) {
        const cpuItem = this.net && this.cpuChoice(s).item
        const {index} = yield* this.actionMenu(s, v, cpuItem ? 1 : 0)
        if (index === 2) { yield* this.viewBoard(s, v); continue }
        if (index === 1) {
          const opts = s.usableItems.map(item => ({label: ITEM_NAME[item] ?? item,
            icon: (g, x, y) => itemIcon(g, item, x, y, 16)}))
          const action = yield* this.turnMenu(v, 'Use Item', [...opts, {label: 'Back'}], 'item-menu',
            i => i === opts.length ? {type: 'back'} : {type: 'use-item', item: s.usableItems[i]},
            Math.max(0, s.usableItems.indexOf(cpuItem)), opts.length)
          if (action.type === 'use-item') yield* this.play(this.dispatch(action))
          continue
        }
      }
      yield* this.rollDice(v)
    }
  }

  // 온라인 CPU의 동률 추첨은 공용 룰렛 난수를 소비하지 않는다.
  cpuChoice(s) {
    return chooseAction(s, this.net ? rngFrom(this.app.params.seed + this.net.boardStep) : this.app.rng)
  }

  *confirm(v, action, ready = () => true) {
    if (this.net) return yield* this.net.boardAction(v.seat, action.type, () => ready() && action,
      null, received => Object.keys(action).every(k => action[k] === received[k]))
    while (!ready()) yield 0
    return action
  }

  *turnMenu(v, title, options, phase, actionAt, cpuPick, cancel = -1) {
    const x = this.screenOf(v.id).x < 320 ? 530 : 110
    const menu = new TurnMenu(this.app, {title, options, seat: v.seat, x, y: 169, w: 196, color: SEAT[v.seat], cpuPick, think: 0.25})
    menu.cancel = cancel
    menu.tapRows = true
    return yield* this.menu(menu, v, phase, actionAt)
  }

  *actionMenu(s, v, cpuPick) {
    const icon = type => (g, x, y) => {
      const img = this.app.assets.img(`assets/ui/spaces/${type}.png`)
      if (img) g.drawImage(img, x, y, 16, 16)
    }
    return yield* this.turnMenu(v, `P${v.seat + 1} · ${v.name}`, [
      {label: 'Roll Dice', icon: (g, x, y) => drawDiceCube(g, x + 8, y + 8, 13, 6),
        sub: s.armedItem === 'triple-dice' ? '×3' : s.armedItem ? '×2' : ''},
      {label: 'Use Item', icon: icon('item'), enabled: s.usableItems.length > 0, sub: `${v.items.length}/3`},
      {label: 'View Board', icon: (g, x, y) => starIcon(g, this.app.assets, x, y), sub: `${s.starDistance} steps`},
    ], 'action-menu', index => ({type: 'action-menu', index}), cpuPick)
  }

  *viewBoard(s, v) {
    const input = this.input
    const target = {x: WORLD_W / 2, y: WORLD_H / 2}
    const map = this.mapView = {distance: s.starDistance, seat: v.seat, zoom: OVERVIEW, anim: new Anim(0.32)}
    const zoomTo = zoom => {
      map.zoom = zoom
      this.aim(zoom === OVERVIEW ? {x: WORLD_W / 2, y: WORLD_H / 2} : target, {zoom, dur: 0.55})
    }
    zoomTo(OVERVIEW)
    const seats = [...new Set([v.seat, 0, 1])]
    const held = dir => Number(seats.some(i => input.down(i, dir) || input.pressed(i, dir)))
    const move = () => {
      const tap = input.takeTaps()[0]
      if (v.cpu || input.take(v.seat, 'back') || input.code('Escape') || input.code('KeyB') || (tap?.y < 36 && tap.x >= 544)) return {type: 'map-close'}
      const dx = held('right') - held('left'), dy = held('down') - held('up')
      if (tap || input.take(v.seat, 'a') || input.code('KeyZ')) {
        if (tap && tap.y >= 36 && map.zoom === OVERVIEW) {
          target.x = clamp(tap.x / OVERVIEW, 640, WORLD_W - 640)
          target.y = clamp(tap.y / OVERVIEW, 360, WORLD_H - 360)
        }
        zoomTo(map.zoom === OVERVIEW ? REGIONAL : OVERVIEW)
        this.app.audio.sfx('menu_move')
      } else if (dx || dy) {
        if (map.zoom === OVERVIEW) zoomTo(REGIONAL)
        const step = 620 * this.dt / Math.hypot(dx, dy)
        target.x = clamp(target.x + dx * step, 320 / REGIONAL, WORLD_W - 320 / REGIONAL)
        target.y = clamp(target.y + dy * step, 180 / REGIONAL, WORLD_H - 180 / REGIONAL)
      }
    }
    if (this.net) {
      let last = -1, previous = ''
      yield* this.net.boardAction(v.seat, 'map', preview => {
        const action = move(), key = `${map.zoom}:${target.x}:${target.y}`
        if (key !== previous && this.t - last >= 1 / 15) {
          preview({...target, zoom: map.zoom}); last = this.t; previous = key
        }
        return action
      }, ({x, y, zoom}) => {
        if (![OVERVIEW, REGIONAL].includes(zoom) || !Number.isFinite(x) || !Number.isFinite(y)) return
        target.x = x; target.y = y
        if (zoom !== map.zoom) zoomTo(zoom)
      }, a => a.type === 'map-close')
    } else while (!move()) yield 0
    this.app.audio.sfx('menu_back')
    map.anim.open = false
    yield* this.shot(this.focusOf(v.id), {zoom: BOARD_ZOOM, dur: 0.62})
    this.mapView = null
  }

  *rollDice(v) {
    yield* this.waitJingle()
    const s = this.game.state
    const count = s.armedItem === 'triple-dice' ? 3 : s.armedItem === 'double-dice' ? 2 : 1
    const cursed = !!v.cursed
    v.dice = {spin: true, cursed, faces: Array.from({length: count}, () => 1), shown: null, t: 0}
    const spin = this.app.audio.loop('dice_spin')
    const delay = 0.6 + this.app.rng() * 0.6
    const t0 = this.t
    this.prompt = v.cpu ? null : `P${v.seat + 1} · ${keycaps(this.input, v.seat).a}   Hit the block!`
    const action = yield* this.confirm(v, {type: 'roll'}, () => v.cpu ? this.t - t0 >= delay : this.input.take(v.seat, 'a'))
    v.dice.spin = false
    this.prompt = null
    spin.stop()
    const events = this.dispatch(action)
    const roll = events.find(e => e.type === 'roll')
    v.dice.shown = roll.values
    v.dice.hitT = this.t
    v.jumpT = 0.45
    this.app.audio.sfx('dice_hit')
    if (roll.values.length > 1 && new Set(roll.values).size === 1) this.app.audio.jingle?.('match')
    yield roll.values.length > 1 ? 1.3 : 0.95
    v.cursed = false
    v.dice = null
    v.counter = roll.total; v.stepT = this.t
    yield* this.play(events.filter(e => e !== roll))
  }

  // 관전자 쪽 시계가 먼저 끝나 잘못된 보상을 보여 주지 않도록, 변하는 값만 15Hz로 보낸다.
  // 특히 휠의 감속과 슬롯 정지 직후 이탈하면 방장이 마지막 화면에서 그대로 이어 간다.
  *roomEvent(v, game) {
    const fields = ['tick', 'index', 'angle', 'target', 'hits', 'lastHit', 'brakeAt', 'brakeAngle', 'bet', 'autoAt', 'resolved']
    this.widgets.push(game)
    let last = -1
    const result = yield* this.net.boardAction(v.seat, 'event', preview => {
      game.cpu = v.cpu
      game.update(this.dt)
      if (game.t - last >= 1 / 15 - 1e-9 || game.done) {
        const frame = {stops: game.stops, result: game.result}
        for (const k of fields) if (game[k] !== undefined) frame[k] = game[k]
        preview(frame)
        last = game.t
      }
      if (game.done) return {type: 'event-result', ...game.result}
    }, frame => {
      const prev = game.result
      for (const k of fields) if (Number.isFinite(frame[k])) game[k] = frame[k]
      if (Array.isArray(frame.stops)) game.stops = frame.stops.slice(0, 3)
      if (frame.result && !prev) game.finish(frame.result.item ?? frame.result.coinsDelta, frame.result.label)
      if (Number.isFinite(frame.resolved)) game.resolved = frame.resolved
    }, a => a.type === 'event-result' && Number.isInteger(a.coinsDelta) &&
      (a.item == null || a.item === 'random') && (a.warpTo == null || this.spaces.has(a.warpTo)) &&
      (a.swapCoins == null || typeof a.swapCoins === 'boolean') && typeof a.label === 'string')
    // 관전자는 늦게 따라오면 마지막 프레임과 결과를 한꺼번에 받는다. 결과 화면을 잠깐 보여 주고 닫는다.
    if (!this.net.controls(v.seat)) {
      if (!game.result) game.finish(result.item ?? result.coinsDelta, result.label)
      yield (this.app.params?.speed ?? 1) > 1 ? 0.15 : 0.6
    }
    game.done = true
    return result
  }

  *decide(s, v) {
    const {audio, assets, hp} = this.app
    if (s.phase === 'event') {
      const {game, gameSeed} = s.encounter
      hp.stage = 'event-game'
      this.eventGame = createEventGame(game, {seed: gameSeed, seat: v.seat, cpu: v.cpu, coins: v.coins, input: this.input, audio, assets})
      const result = this.net ? yield* this.roomEvent(v, this.eventGame) : yield* this.ui(this.eventGame)
      this.eventGame = null
      hp.stage = null
      return {type: 'event-result', ...result}
    }
    const cpu = v.cpu || this.net ? this.cpuChoice(s) : null
    const pick = Math.max(0, s.options.findIndex(o => o.id === cpu?.option))
    const choose = i => ({type: 'choose', option: s.options[i].id})
    switch (s.phase) {
      case 'shop': {
        const shop = new ShopMenu(this.app, v, s.options, pick)
        return yield* this.menu(shop, v, s.phase, i => s.options[i].item ? {type: 'shop-buy', item: s.options[i].item} : choose(i))
      }
      case 'steal-item': {
        const rows = s.options.map(({id}) => ({label: this.nameOf(id), sub: `${this.v(id).items.length} in bag`,
          icon: (g,x,y) => this.app.sprites.head(g,id,x,y,16)}))
        return yield* this.choose('Hermes Glove · Pick a rival', rows, v, pick, s.phase, choose)
      }
      case 'cursed-dice': {
        const rows = s.options.map(({id, starDistance}) => ({label: this.nameOf(id),
          sub: starDistance != null ? `${starDistance} to Star` : '',
          icon: (g,x,y) => this.app.sprites.head(g,id,x,y,16)}))
        return yield* this.choose('Cursed Dice · Pick a rival (1–3)', rows, v, pick, s.phase, choose)
      }
      case 'warp-swap': {
        const rows = s.options.map(({id, starDistance}) => ({label: this.nameOf(id),
          sub: starDistance != null ? `${starDistance} to Star` : '',
          icon: (g,x,y) => this.app.sprites.head(g,id,x,y,16)}))
        return yield* this.choose('Warp Swap · Trade spots with…', rows, v, pick, s.phase, choose)
      }
      case 'trap-place': {
        const rows = s.options.map(o => {
          const place = this.spaces.get(o.id)
          const route = ({L: 'Ring', W: 'Temple', E: 'Market', C: 'Bridge'})[o.id[0]]
          return {label: o.steps ? `${route} · ${o.steps} ahead` : 'Here', sub: o.id,
            icon: (g,x,y) => {
              const img = assets.img(spacePath(effectiveType(place, this.frenzy)))
              if (img) g.drawImage(img,x,y,16,16)
            }}
        })
        // 서쪽 가장자리에서는 카메라가 더 왼쪽으로 갈 수 없으므로 메뉴를 오른쪽에 둔다.
        const west = s.options.some(o => this.spaces.get(o.id).x < 320)
        const menu = new Menu(this.app, {title: 'Place Lightning Trap', options: rows, seat: this.seatOf(v),
          x: west ? 519 : 121, y: 170, w: 214, color: SEAT[v.seat], cpuPick: pick, think: 0.4})
        menu.tapRows = !v.cpu
        this.trapAim = {menu, options: s.options}
        const action = yield* this.menu(menu, v, s.phase, choose)
        this.trapAim = null
        return action
      }
      case 'branch': return yield* this.pickBranch(s, v, cpu)
      case 'star': {
        const can = s.options.find(o => o.id === 'buy')?.enabled
        yield* this.say(can ? `A Star for 20 coins, ${v.name}? Want it?` : `You need 20 coins for a Star, ${v.name}. Come back richer!`,
          {seats: this.turnSeats(v.id), pose: can ? MC_POSE.TALK : MC_POSE.GASP})
        const opts = [{label: 'Buy a Star', sub: '20', enabled: !!can, icon: (g, x, y) => starIcon(g, this.app.assets, x, y)}, {label: "Don't buy"}]
        return yield* this.choose('Star', opts, v, pick, s.phase, choose, 1)
      }
      case 'friend': {
        const opts = s.options.map(o => ({label: this.nameOf(o.id)}))
        return yield* this.choose('Pick a friend (+5 each)', opts, v, pick, s.phase, choose)
      }
      case 'duel': {
        const opts = s.options.map(o => ({label: this.nameOf(o.id),
          sub: `${this.v(o.id).stars}★ ${this.v(o.id).coins}c`}))
        const {index} = yield* this.choose('Duel! Pick a rival', opts, v, pick, 'rival', i => ({type: 'rival', index: i}))
        const stakes = s.options[index].stakes ?? [10, 20]
        const stakeRows = stakes.map(n => n === 'star'
          ? {label: '1 Star!', icon: (g, x, y) => starIcon(g, this.app.assets, x, y)}
          : {label: `${n} coins`})
        return yield* this.choose('Stake', stakeRows, v,
          Math.max(0, stakes.indexOf(cpu?.stake ?? stakes[0])), s.phase, i => ({...choose(index), stake: stakes[i]}))
      }
      case 'duel-result': {
        const result = yield* this.duel(s)
        return yield* this.confirm(v, result)
      }
      default: throw new Error(`No decision for phase ${s.phase}`)
    }
  }

  *pickBranch(s, v, cpu) {
    const opts = s.options
    let index = Math.max(0, opts.findIndex(o => o.enabled))
    const target = cpu ? Math.max(0, opts.findIndex(o => o.id === cpu.option)) : null
    this.branch = {from: s.players.find(p => p.id === v.id).space, options: opts, index}
    const keys = this.localSeat != null ? 'Arrows · C' : KEYS_SHORT[v.seat]
    this.prompt = v.cpu ? null : `P${v.seat + 1} · ${keys}   Pick a path`
    const t0 = this.t
    const inp = this.input
    const select = preview => {
      const before = index
      let confirmed
      if (v.cpu) {
        if (this.t - t0 > 0.5) index = target
        confirmed = this.t - t0 > 1
      } else {
        const step = inp.take(v.seat, 'left') || inp.take(v.seat, 'up') ? -1 : inp.take(v.seat, 'right') || inp.take(v.seat, 'down') ? 1 : 0
        if (step) {
          for (let k = 1; k <= opts.length; k += 1) {
            const j = ((index + step * k) % opts.length + opts.length) % opts.length
            if (opts[j].enabled) { index = j; break }
          }
        }
        confirmed = inp.take(v.seat, 'a') && opts[index].enabled
      }
      if (index !== before) { this.app.audio.sfx('menu_move'); preview?.({index}) }
      this.branch.index = index
      if (confirmed) return {type: 'choose', option: opts[index].id}
    }
    let action
    if (this.net) {
      action = yield* this.net.boardAction(v.seat, 'branch', select, frame => {
        if (Number.isInteger(frame.index) && opts[frame.index]?.enabled) this.branch.index = index = frame.index
      }, a => a.type === 'choose' && opts.some(o => o.enabled && o.id === a.option))
    } else while (!(action = select())) yield 0
    this.prompt = null
    this.app.audio.sfx('menu_ok')
    this.branch = null
    return action
  }

  /**
   * D4: a duel is settled by a real 2-player `duel` minigame (gradient-descent / tug-of-weights, shuffled bag),
   * ctx.players = [challenger, rival] with seats preserved. Iris out to the minigame scene (teams card, rules,
   * play, result card), iris back; the board then dispatches `duel-result` with the winner.
   */
  *duel(s) {
    const {player, rival, stake} = s.pending
    yield* this.waitHold()
    const mg = this.bag.nextDuel(this.app.rng)
    this.duelOutcome = null
    this.focus = player
    this.duelCount += 1
    this.app.hp.stage = 'duel'
    this.app.toDuel({mg, duel: {player, rival, stake}, board: this})
    while (!this.duelOutcome) yield 0          // board is paused while the minigame scene runs
    const {winner} = this.duelOutcome
    this.duelOutcome = null
    this.app.hp.stage = null
    yield 0.65
    yield* this.say(winner ? `${this.nameOf(winner)} wins the duel!` : 'A draw! Nobody pays.', {seats: this.turnSeats(player)})
    return {type: 'duel-result', winner}
  }

  /** Called by the app while the screen is covered after a duel minigame. */
  resumeDuel(outcome) { this.duelOutcome = outcome ?? {winner: null}; this.cam.go(this.focusOf(this.active ?? this.order[0]), {zoom: BOARD_ZOOM, dur: 0.6}) }

  *toMinigame(st) {
    yield* this.waitHold()
    const pending = st.pending
    this.active = null
    this.app.hp.stage = 'team-reveal'
    this.app.audio.prefetch('minigame_intro')
    this.app.audio.sfx('turn_banner')
    this.teamReveal = {...pending, start: this.t}
    yield 1.45
    this.teamReveal = null
    const {game, slots, target} = pickMinigame(pending.kind, this.app.rng, this.bag)
    this.app.hp.roulette = {kind: pending.kind, game: game.id}
    this.app.hp.stage = 'roulette'
    yield* this.ui(new Roulette(this.app, {title: `${KIND_LABEL[pending.kind] ?? pending.kind} Minigame`,
      items: slots.map(m => m.title), target, start: Math.floor(this.app.rng() * slots.length)}))
    this.app.hp.stage = null
    this.focus = this.order[0]
    this.app.toMinigame({mg: game, pending, board: this})
  }

  /** Called by the app while the screen is covered, with the events of the minigame-result dispatch. */
  resume(events) { this.co = new Co(this.afterMinigame(events)) }

  // 정산 카드에서 이미 보여 준 잔액만 옮긴다. 이후 별이나 다음 턴의 보상은 해당 장면 몫이다.
  settleMinigame(events) {
    const idx = events.findIndex(e => e.type === 'minigame-result')
    for (const e of events.slice(0, idx + 1)) this.apply(e)
    this.updateStandings()
    this.lastReward = -9
    return events.slice(idx + 1)
  }

  finalizeForResults(events) {
    const rest = this.settleMinigame(events)
    this.localSeat = null
    this.app.input.setLocalSeat?.(null)
    this.app.input.setHumanSeats?.([])
    this.offTakeover?.()
    this.offTakeover = null
    this.offEmote?.()
    this.offEmote = null
    return rest
  }

  *afterMinigame(events) {
    if (events.some(e => e.type === 'results')) {
      this.app.toResults({board: this, events: this.finalizeForResults(events)})
      return
    }
    const rest = this.settleMinigame(events)
    yield 0.75
    yield* this.play(rest)
    yield* this.loop()
  }

  // 엔진 잔액을 변경하지 않고 재생 중인 금액만 HUD에 반영한다.
  apply(e) {
    const v = this.v(e.player)
    if (e.type === 'coins') {
      v.coins = e.balance; v.coinT = this.t
      v.coinColor = e.amount > 0 ? C.gold : C.red
    }
    if (e.type === 'star') { v.stars = e.stars; v.starT = this.t }
  }

  *spaceCoins(e, v) {
    const count = Math.abs(e.amount), sign = Math.sign(e.amount)
    this.coinPop = {v, count, sign, start: this.t}
    for (let i = 0; i < count; i++) {
      if (sign < 0) this.app.audio.sfx('coin_lose', {rate: 1.1 - i * 0.07})
      else if (i >= count - count % 3) this.app.audio.sfx('coin_one')
      else if (i % 3 === 0) this.app.audio.sfx('coin_gain')
      this.apply({...e, balance: e.balance - sign * (count - i - 1)})
      this.updateStandings()
      this.lastReward = this.t
      if (i + 1 < count) yield COIN_BEAT
    }
    yield 0.85
    this.coinPop = null
  }

  // ---------------- event playback ----------------
  *play(events) {
    for (const e of events) yield* this.playOne(e)
    this.updateStandings()
  }

  *playOne(e) {
    // 기존 이벤트 수명만 사용한다. 포즈 때문에 이동·정산을 늦추지 않는다.
    const v = this.v(e.player)
    let pose
    if (e.type === 'trap-trigger' || (e.type === 'coins' && e.reason === 'red' && e.amount < 0)) pose = POSE.HURT
    if (e.type === 'star' || (e.type === 'item' && e.action === 'get')) pose = POSE.CHEER
    if (e.type === 'star-skip' || e.type === 'frenzy-roulette') pose = POSE.SULK
    if (pose == null) return yield* this.playEvent(e)
    v.reaction = pose
    try { yield* this.playEvent(e) } finally { v.reaction = null }
  }

  *playEvent(e) {
    const app = this.app
    switch (e.type) {
      case 'move': {
        const v = this.v(e.player)
        const from = this.layoutSpace(e.from, v.seat), to = this.layoutSpace(e.to, v.seat)
        const dx = to.x - from.x, dy = to.y - from.y
        v.north = dy < -Math.abs(dx) * 0.55
        if (dx) v.flip = dx < 0
        app.audio.sfx('step')
        // B3: lead slightly ahead in the walk direction (smoothed by the camera).
        if (e.player === this.active) {
          // 이동 중에는 경로를 더 펼쳐 보이고, 연속 걸음마다 이징을 다시 시작하지 않는다.
          if (this.cam.shot?.zoom !== WALK_ZOOM) this.aim(this.focusOf(e.player), {zoom: WALK_ZOOM, dur: 0.6})
          const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
          this.cam.leadTarget = {x: (to.x - from.x) / len * LEAD, y: (to.y - from.y) / len * LEAD * 0.6}
        }
        const stride = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y) / 130)
        const duration = STEP_T * stride * (e.remaining === 0 ? 1.3 : 1)
        let k = 0
        while (k < 1) {
          k = Math.min(1, k + this.dt / duration)
          v.x = lerp(from.x, to.x, k); v.y = lerp(from.y, to.y, k)
          v.walk += this.dt
          v.hop = Math.sin(k * Math.PI) * 3
          if (k < 1) yield 0
        }
        v.hop = 0
        v.backT = v.north ? 0.16 : 0
        v.space = e.to
        v.counter = e.remaining; v.stepT = this.t
        return
      }
      case 'coins': {
        const v = this.v(e.player)
        if (e.reason === 'blue' || e.reason === 'red') return yield* this.spaceCoins(e, v)
        this.apply(e)
        this.floats.push(new Float(`${e.amount > 0 ? '+' : ''}${e.amount}`, v.x, v.y - app.sprites.height(v.id, SCALE) - 8,
          {color: v.coinColor, icon: 'coin'}))
        app.audio.sfx(e.amount < 0 ? 'coin_lose' : e.amount >= 10 ? 'coin_big' : e.amount === 1 ? 'coin_one' : 'coin_gain')
        this.lastReward = this.t
        this.updateStandings()
        yield 0.78
        return
      }
      case 'land': {
        const v = this.v(e.player)
        v.counter = null
        v.jumpT = 0.62
        this.cam.leadTarget = {x: 0, y: 0}
        const kind = e.kind ?? e.base
        const color = {event: C.green, star: C.gold, duel: C.red, friend: SEAT[3]}[kind]
        this.flash = {space: e.space, t: 0, color: color ?? C.white, dur: color ? 0.95 : 0.6}
        if (kind === 'event' || kind === 'friend') app.audio.sfx('bonus')
        if (kind === 'duel') app.audio.sfx('hit')
        if (color) yield* this.shot(this.focusOf(e.player), {zoom: REACT_ZOOM, dur: 0.6})
        yield kind === 'event' ? 0.85 : 0.55
        return
      }
      case 'star-offer': {
        // An offer interrupts the walk before a land event, even when there are steps left.
        this.cam.leadTarget = {x: 0, y: 0}
        this.flash = {space: e.space, t: 0, color: C.gold, dur: 1}
        yield* this.shot(this.focusOf(e.player), {zoom: REACT_ZOOM, dur: 0.6})
        return
      }
      case 'star': {
        const v = this.v(e.player)
        const fromSpace = e.space ? this.spaces.get(e.space) : {x: v.x, y: v.y - 60}
        const cardX = CARD_POS[this.order.indexOf(e.player)]
        const oldRank = this.updateStandings().find(row => row.id === e.player).rank
        v.jumpT = 0.45
        if (e.space) {
          this.starShown = false
          this.flash = {space: e.space, t: 0, color: C.gold, dur: 0.85}
        }
        const s0 = this.cam.toScreen(fromSpace.x + (e.space ? 51 : 0), fromSpace.y - (e.space ? 65 : 30))
        this.flyers.push({x0: s0.x, y0: s0.y, x1: cardX + STAR_X, y1: this.hudY() + COUNT_Y, t: 0, dur: 0.8})
        app.audio.jingle('star_get')
        yield 0.8
        this.apply(e)
        this.lastReward = this.t
        const rank = this.updateStandings().find(row => row.id === e.player).rank
        if (rank < oldRank) v.rankUpT = this.t
        this.floats.push(new Float('+1', v.x + 48, v.y - 50, {color: C.gold, icon: 'star'}))
        const moves = e.space && e.next && e.next !== e.space
        const line = e.reason === 'frenzy' ? `${v.name} wins a Star from the roulette!` : `${v.name} got a Star!`
        yield* this.say(line + (moves ? ' A new Star appears on Olympus! Follow it!' : ''),
          {seats: this.turnSeats(e.player), pose: MC_POSE.CLAP})
        if (moves) yield* this.moveStar(fromSpace, this.spaces.get(e.next), this.active ?? e.player)
        yield* this.unzoom()
        this.starShown = true
        return
      }
      case 'star-skip': {
        const v = this.v(e.player)
        this.floats.push(new Float('No Star', v.x, v.y - app.sprites.height(v.id, SCALE, POSE.SULK), {color: C.text}))
        yield 0.65
        yield* this.unzoom()
        return
      }
      case 'item': {
        // 아이콘이 머리 위로 튀어나와 읽을 만큼 머문 뒤 HUD 가방 빈칸으로 날아간다. 화면 공간에서 그린다.
        const v = this.v(e.player)
        const T = (app.params?.speed ?? 1) > 1 ? ITEM_FAST : ITEM_BEAT
        const golden = e.item === 'golden-pipe'
        // 배지(아이콘 아래 +36, 높이 22)까지 머리 위에 오도록 띄운다.
        const head = app.sprites.height(v.id, SCALE, playerPose(v)) + 62
        const pop = {kind: e.action, item: e.item, player: e.player, head, golden, slot: clamp(v.items.length, 0, 2), t: 0, pop: T.pop}
        this.lastReward = this.t
        if (e.action === 'get') {
          pop.hold = T.hold + (golden ? T.gold : 0); pop.fly = T.fly
          this.itemPops.push(pop)
          // 짧은 팝 차임이 먼저 울리고, 징글은 차임이 잦아든 뒤(지연 + 덕 램프) 시작해 겹쳐 뭉개지지 않는다.
          app.audio.sfx('bonus', {gain: golden ? ITEM_SFX.popGold : ITEM_SFX.pop, rate: golden ? 1 : 1.12})
          app.audio.jingle?.('item_get', {delay: ITEM_JINGLE_DELAY})
          yield pop.pop + pop.hold + pop.fly
          v.items.push(e.item); v.bagT = this.t; v.bagSlot = pop.slot
          app.audio.sfx('item', {gain: ITEM_SFX.bag})
          yield T.settle
        } else if (e.action === 'full') {
          pop.hold = T.fullHold; pop.fly = T.knock
          this.itemPops.push(pop)
          app.audio.sfx('jump', {gain: ITEM_SFX.fullPop})
          yield pop.pop + pop.hold
          app.audio.sfx('wrong', {gain: ITEM_SFX.fullKnock})
          yield pop.fly
        } else {
          pop.hold = T.useHold; pop.fly = T.fade
          this.itemPops.push(pop)
          if (e.action === 'use') v.items.splice(v.items.indexOf(e.item), 1)
          app.audio.sfx('item')
          yield T.useGap
          // Golden Pipe는 이어지는 워프가 도착 차임을 낸다. 같은 차임을 두 번 겹치지 않는다.
          if (!golden) app.audio.sfx('bonus', {gain: ITEM_SFX.use, rate: 1.2})
          yield pop.pop + pop.hold + pop.fly - T.useGap
        }
        return
      }
      case 'warp': {
        const v = this.v(e.player)
        app.audio.sfx('whoosh', {gain: 0.8})
        for (let k = 0; k < 1; k += this.dt / 0.3) { v.alpha = 1 - k; yield 0 }
        v.alpha = 0
        const to = this.layoutSpace(e.to, v.seat)
        v.x = to.x; v.y = to.y; v.space = e.to
        app.audio.sfx('bonus')
        yield* this.shot(this.focusOf(e.player), {zoom: BOARD_ZOOM, dur: 0.8, max: 4})
        for (let k = 0; k < 1; k += this.dt / 0.3) { v.alpha = k; yield 0 }
        v.alpha = 1
        return
      }
      case 'shop-offer':
        this.cam.leadTarget = {x: 0, y: 0}
        this.flash = {space: e.space, t: 0, color: C.green, dur: 0.6}
        app.audio.sfx('menu_ok')
        yield 0.65
        return
      case 'steal-item': {
        const from = this.v(e.target), to = this.v(e.player)
        const slot = from.items.indexOf(e.item)
        if (slot >= 0) from.items.splice(slot, 1)
        // 상대가 카메라 밖에 있어도 양쪽 가방은 항상 보인다.
        const y = this.hudY() + SLOT_Y + 7
        const bag = (id, index) => CARD_POS[this.order.indexOf(id)] + SLOT_X + 10 + SLOT_STEP * clamp(index, 0, 2)
        this.flyers.push({item: e.item, x0: bag(e.target, slot), x1: bag(e.player, to.items.length), y0: y, y1: y, t: 0, dur: 1.1})
        app.audio.sfx('whoosh')
        yield 1.1
        to.items.push(e.item); to.jumpT = 0.45
        app.audio.sfx('item')
        yield 0.65
        return
      }
      case 'trap-place': {
        const s = this.spaces.get(e.space)
        this.traps.set(e.space, e.player)
        this.flash = {space: e.space, t: 0, color: SEAT[this.v(e.player).seat], dur: 0.85}
        app.audio.sfx('power_shot')
        yield* this.shot(s, {zoom: BOARD_ZOOM, dur: 0.55})
        yield 0.65
        yield* this.shot(this.focusOf(e.player), {zoom: BOARD_ZOOM, dur: 0.55})
        return
      }
      case 'trap-trigger':
        this.traps.delete(e.space)
        this.lightning = {...e, start: this.t}
        this.v(e.player).jumpT = 0.45
        app.audio.sfx('hit')
        yield 1.05
        this.lightning = null
        return
      case 'event-resolved':
      case 'end':
        yield* this.unzoom()
        return
      case 'swap-coins': {
        for (const v of [this.v(e.player), this.v(e.other)]) this.floats.push(new Float('Swap!', v.x, v.y - 60, {color: C.peri}))
        app.audio.sfx('item')
        yield 0.85
        return
      }
      case 'friend-pick':
        yield* this.say('A Friend Space! Pick a friend and you both get 5 coins.', {seats: this.turnSeats(e.player)})
        return
      case 'friend':
        yield* this.say(`${this.nameOf(e.player)} and ${this.nameOf(e.friend)} are friends! +5 coins each.`, {seats: this.turnSeats(e.player)})
        return
      case 'curse': {
        const target = this.v(e.target)
        target.cursed = true
        target.reaction = POSE.HURT
        app.audio.sfx('wrong')
        yield* this.shot(this.focusOf(e.target), {zoom: REACT_ZOOM, dur: 0.55})
        this.floats.push(new Float('CURSED 1–3!', target.x, target.y - 68, {color: '#DFACFF'}))
        yield 0.85
        target.reaction = null
        yield* this.shot(this.focusOf(e.player), {zoom: BOARD_ZOOM, dur: 0.55})
        return
      }
      case 'warp-swap': {
        const a = this.v(e.player), b = this.v(e.target)
        const pa = this.layoutSpace(e.from, a.seat), pb = this.layoutSpace(e.to, b.seat)
        const ta = this.layoutSpace(e.to, a.seat), tb = this.layoutSpace(e.from, b.seat)
        app.audio.sfx('whoosh')
        this.floats.push(new Float('SWAP!', a.x, a.y - 66, {color: '#5CF2E2'}))
        this.floats.push(new Float('SWAP!', b.x, b.y - 66, {color: C.gold}))
        for (let k = 0; k < 1;) {
          k = Math.min(1, k + this.dt / 0.85)
          const u = easeInOut(k), arc = Math.sin(k * Math.PI) * 58
          a.x = lerp(pa.x, ta.x, u); a.y = lerp(pa.y, ta.y, u) - arc
          b.x = lerp(pb.x, tb.x, u); b.y = lerp(pb.y, tb.y, u) + arc * 0.45
          yield 0
        }
        a.space = e.to; a.x = ta.x; a.y = ta.y
        b.space = e.from; b.x = tb.x; b.y = tb.y
        app.audio.sfx('bonus')
        yield* this.shot(this.focusOf(e.player), {zoom: BOARD_ZOOM, dur: 0.6})
        yield 0.55
        return
      }
      case 'duel-pick':
        yield* this.banner('DUEL CHALLENGE', {sub: 'Pick a rival and a stake!', color: C.red, hold: 1.35})
        return
      case 'duel':
        yield* this.say(`${this.nameOf(e.player)} challenges ${this.nameOf(e.rival)} for ${e.stake === 'star' ? 'a Star' : `${e.stake} coins`}!`, {seats: this.turnSeats(e.player)})
        return
      case 'duel-result': {
        if (e.star && e.winner && e.loser) {
          const w = this.v(e.winner), l = this.v(e.loser)
          w.stars += e.star; w.starT = this.t
          l.stars = Math.max(0, l.stars - e.star); l.starT = this.t
          app.audio.jingle('star_get')
          this.floats.push(new Float('+1 ★', w.x, w.y - 68, {color: C.gold}))
          this.floats.push(new Float('-1 ★', l.x, l.y - 68, {color: C.red}))
          this.updateStandings()
          yield 0.85
        }
        return
      }
      case 'round': {
        this.round = e.round
        this.app.hp.round = e.round
        yield* this.shot(this.focusOf(e.active), {zoom: BOARD_ZOOM, dur: 0.8})
        this.app.audio.sfx('turn_banner')
        yield* this.banner(`TURN ${e.round}/${this.rounds}`, {turn: true, sub: e.round === this.rounds ? 'Final turn!' : ''})
        this.skipNextTurnBanner = true
        return
      }
      case 'frenzy': {
        this.frenzy = true
        app.audio.sfx('turn_banner')
        app.audio.bgm('frenzy')
        // B3: whole-board overview for the Frenzy (friend spaces turn into duel spaces), then back.
        const back = this.follow
        yield* this.shot({x: WORLD_W / 2, y: WORLD_H / 2}, {zoom: OVERVIEW, dur: 1.0, max: 4})
        yield* this.banner('LAST 5 TURNS!', {sub: 'Final 5 Frenzy', color: C.red, hold: 1.9})
        yield* this.say('It is the Final 5 Frenzy! Blue and red spaces give and take double coins, and Friend Spaces are now Duel Spaces!', {seats: this.humanSeats()})
        yield* this.shot(back ?? this.focusOf(this.order[0]), {zoom: BOARD_ZOOM, dur: 1.0, max: 4})
        return
      }
      case 'frenzy-roulette': {
        const v = this.v(e.player)
        yield* this.shot(this.focusOf(e.player), {zoom: BOARD_ZOOM, dur: 0.8, max: 4})
        yield* this.say(`${v.name}, you are in last place. Let me spin the roulette for you!`,
          {seats: this.humanSeats(), pose: MC_POSE.GASP})
        yield* this.ui(new Roulette(app, {title: `Frenzy Roulette: ${v.name}`, items: PRIZES.map(p => PRIZE_LABEL[p]),
          target: PRIZES.indexOf(e.prize), start: Math.floor(app.rng() * 4), color: C.red}))
        const line = e.prize === 'swap-first' ? `${v.name} swaps coins with ${this.nameOf(e.with)}!` : `${v.name} gets ${PRIZE_LABEL[e.prize]}`
        yield* this.say(line, {seats: this.humanSeats(), pose: MC_POSE.ANNOUNCE})
        return
      }
      default:
        return
    }
  }

  *moveStar(from, to, player) {
    this.app.audio.bgm('star_show')
    // 같은 함수를 카메라와 유성이 읽는다. 이동 중 새로 샷을 시작하면 이징 때문에 뒤처진다.
    const meteor = this.starMeteor = {from, to, start: this.t, phase: 'rise'}
    this.aim(() => this.meteorPosition(), {zoom: 0.72, dur: RISE_SEC})
    yield RISE_SEC
    meteor.phase = 'flight'; meteor.start = this.t
    this.app.audio.sfx('whoosh')
    yield FLIGHT_SEC
    meteor.phase = 'land'; meteor.start = this.t
    this.starSpace = to.id
    this.starShown = true
    this.starPop = 0
    this.aim({x: to.x, y: to.y - 40}, {zoom: 1.08, dur: 0.6})
    this.app.audio.sfx('bonus')
    yield* this.banner(`NEW STAR · ${landmarkOf(to)}!`, {y: 39, color: C.gold, hold: 1.7})
    this.starMeteor = null
    this.boardMusic()
    yield* this.shot(this.focusOf(player), {zoom: BOARD_ZOOM, dur: 0.9})
  }

  meteorPosition() {
    const m = this.starMeteor, age = this.t - m.start
    if (m.phase === 'rise') return {x: m.from.x, y: m.from.y - 100 * easeOut(age / RISE_SEC)}
    return meteorPoint(m, age / FLIGHT_SEC)
  }

  showEmote(seat, idx) {
    const emote = EMOTES[idx]
    if (!emote) return
    const player = this.players.find(p => p.seat === seat)
    if (!player) return
    this.emotes.set(player.id, {text: emote.text, color: emote.color, start: this.t, dur: 2.1})
    this.app.audio.sfx(emote.sfx, {gain: 0.55})
  }

  pollEmotes() {
    const inp = this.app.input
    if (!inp?.code || this.t - this.lastEmoteAt < 0.45) return
    const idx = EMOTES.findIndex(e => inp.code(e.code))
    if (idx < 0) return
    const seat = this.net ? this.net.seat : (this.localSeat ?? this.humanSeats()[0])
    if (seat == null) return
    this.lastEmoteAt = this.t
    if (this.net) this.net.send('emote', {id: idx})
    else this.showEmote(seat, idx)
  }

  // ---------------- per-frame ----------------
  update(dt) {
    const input = this.input
    if (this.v(this.active)?.cpu && ['ShiftLeft','ShiftRight','Space'].some(c => input.codeDown?.(c))) dt *= 2
    this.dt = dt
    this.t += dt
    this.pollEmotes()
    for (const [id, em] of this.emotes) if (this.t - em.start >= em.dur) this.emotes.delete(id)
    this.co.update(dt)
    this.mapView?.anim.update(dt)
    for (const w of this.widgets) {
      if (this.net && w === this.eventGame) continue // roomEvent에서 소유자만 갱신한다.
      if (w instanceof Menu && w.seat !== null && w.chosen === null && w.anim.v >= 1 &&
          w.cancel >= 0 && input.take(w.seat, 'back')) {
        w.chosen = w.index = w.cancel
        this.app.audio.sfx('menu_back')
      }
      if (w.tapRows && w.anim.v === 1 && w.chosen === null) {
        for (const {x, y} of input.takeTaps()) {
          const row = w.tapRow?.(y) ?? Math.floor((y - Math.round(w.y - w.height / 2) - 28) / 20)
          if (Math.abs(x - w.x) <= w.w / 2 && w.options[row]?.enabled) {
            w.index = row; w.confirm(); break
          }
        }
      }
      const r = w.update(dt)
      if (w === this.trapAim?.menu && w.index !== this.trapAim.index) {
        this.trapAim.index = w.index
        const {x, y} = this.spaces.get(this.trapAim.options[w.index].id)
        this.aim({x: x + (w.x < 320 ? -100 : 100), y}, {zoom: 1, dur: 0.5})
      }
      if (w instanceof Menu && r !== null && r !== undefined) { w.result = r; w.done = true }
    }
    this.widgets = this.widgets.filter(w => !w.done)
    for (const f of this.floats) f.update(dt)
    this.floats = this.floats.filter(f => !f.done)
    for (const f of this.flyers) f.t += dt
    this.flyers = this.flyers.filter(f => f.t < f.dur)
    for (const p of this.itemPops) p.t += dt
    this.itemPops = this.itemPops.filter(p => p.t < p.pop + p.hold + p.fly)
    for (const v of this.view.values()) {
      if (v.backT > 0) v.backT -= dt
      if (v.jumpT > 0) v.jumpT -= dt
      if (v.dice) v.dice.t += dt
    }
    if (this.flash) { this.flash.t += dt; if (this.flash.t > (this.flash.dur ?? 0.6)) this.flash = null }
    if (this.starPop !== undefined) this.starPop += dt
    // Camera: eased shots (pan + zoom), smoothed walk lead, zoom punch. Never snaps.
    this.cam.update(dt)
  }

  draw(g) {
    const app = this.app
    g.save()
    this.cam.apply(g)                 // world layers (board, tiles, sprites, floats) go through the camera
    g.imageSmoothingEnabled = false
    if (this.bakedBoard === null || this.bakedFrenzy !== this.frenzy) {
      const layer = surface(WORLD_W, WORLD_H)
      const ctx = layer?.getContext('2d')
      this.bakedBoard = ctx ? layer : false
      this.bakedFrenzy = this.frenzy
      if (ctx) this.drawStaticBoard(ctx)
    }
    if (this.bakedBoard) g.drawImage(this.bakedBoard, 0, 0)
    else this.drawStaticBoard(g) // minimal Canvas hosts without a backing surface
    atmosphere(g, this.t)
    // 기둥은 새 별 뒤에, 이동 중인 유성은 캐릭터와 이동 카운터보다 앞에 그린다.
    if (this.starMeteor?.phase === 'land') this.drawStarlight(g)
    this.drawSpaces(g)
    // 번개는 피격자의 뒤로 내려쳐 반동이 가려지지 않게 한다.
    if (this.lightning) this.drawLightning(g)
    this.drawPlayers(g)
    if (this.coinPop) this.drawCoinPop(g)
    if (this.starMeteor && this.starMeteor.phase !== 'land') this.drawMeteor(g)
    this.drawBranch(g)
    for (const f of this.floats) f.draw(g, app)
    g.restore()
    if (this.teamReveal) this.drawTeamReveal(g)
    else if (this.mapView) {
      const progress = this.mapView.anim.v
      // 지도 키 안내와 점수판은 같은 상단 영역을 쓰므로 서로 교차해 읽히지 않게 한다.
      const showMap = progress > 0.5
      const k = easeInOut(Math.abs(2 * progress - 1))
      g.save(); g.globalAlpha *= k; g.translate(0, -8 * (1 - k))
      if (showMap) this.drawMapHUD(g)
      else this.drawHUD(g)
      g.restore()
    } else if (!this.starMeteor && (this.game || this.orderRanks || this.v(this.order[0]).dice)) this.drawHUD(g)
    for (const f of this.flyers) {
      const k = easeInOut(f.t / f.dur)
      const s = 1.5 - k * 0.5
      const lift = f.item ? (f.y0 < 180 ? 114 : -114) : -50
      const x = lerp(f.x0, f.x1, k), y = lerp(f.y0, f.y1, k) + Math.sin(k * Math.PI) * lift
      if (f.item) {
        halo(g,x,y,55,C.gold,0.95)
        drawRays(g,x,y,64,f.t,{color: C.gold,alpha: 0.8})
        wings(g,x,y,19,25,C.lilac)
        pill(g,x-22,y-22,44,44,{top: C.peri2,bottom: C.deep,border: C.gold,lineWidth: 2})
        itemIcon(g, f.item, x - 16, y - 16, 32)
        const labelY = f.y0 < 180 ? 291 : 79
        pill(g,189,labelY-20,262,30,{border: C.gold, pulse: true, t: this.t})
        text(g,`Stole ${ITEM_NAME[f.item]}!`,320,labelY,{size: 16,color: C.white,align: 'center'})
      } else {
        g.save(); g.globalCompositeOperation = 'screen'
        halo(g, x, y, 36, C.gold, 0.95)
        g.restore()
        drawSparkles(g, f.t, {x: x - 28, y: y - 28, w: 56, h: 56}, {count: 15, size: 2, speed: 33})
        starIcon(g, app.assets, x - 8 * s, y - 8 * s, s)
      }
    }
    if (this.itemPops.length) this.drawItemPops(g)
    const menu = this.widgets.find(w => w instanceof Menu)
    const shop = menu instanceof ShopMenu
    const dim = menu ? easeInOut(menu.anim.v) : 0
    if (dim) {
      g.save(); g.globalAlpha *= dim * (shop ? 0.67 : 0.28)
      g.fillStyle = C.deep; g.fillRect(0, 0, 640, 360); g.restore()
    }
    const hint = !shop && this.localSeat != null && menu?.seat === this.localSeat
    const prompt = this.prompt ?? (hint ? PC_KEY_HELP : null)
    if (prompt) {
      g.save(); if (!this.prompt) g.globalAlpha *= dim
      const w = Math.min(540, measure(g, prompt, 12) + 32)
      const y = 333
      pill(g, 320 - w / 2, y, w, 21, {border: C.marble, pulse: true, t: this.t})
      text(g, prompt, 320, y + 15, {size: 12, color: C.white, align: 'center', maxWidth: w - 22})
      g.restore()
    }
    for (const w of this.widgets) {
      // 이벤트는 자체 암막이 있다. 관전 중에도 패널과 암막 전체를 같은 시계로 페이드한다.
      if (w !== this.eventGame) { w.draw(g); continue }
      const left = w.result ? w.endTime - w.t : Infinity
      g.save(); g.globalAlpha *= easeInOut(Math.min(w.t, left) / 0.26)
      w.draw(g)
      g.restore()
    }
  }

  // 머리 위 화면 좌표(steal-item과 같은 화면 레이어). 카메라가 그 플레이어를 보고 있지 않으면
  // 엉뚱한 칸 위에 뜨지 않도록 그 플레이어의 HUD 카드 바로 아래에서 튀어나온다.
  itemPopAnchor(p) {
    const v = this.v(p.player), s = this.cam.toScreen(v.x, v.y - p.head), feet = this.cam.toScreen(v.x, v.y)
    if (feet.x < 0 || feet.x > 640 || feet.y < 40 || feet.y > 380) {
      const cx = CARD_POS[this.order.indexOf(p.player)] + CARD_W / 2
      return {x: clamp(cx, 48, 592), y: this.hudY() + CARD_H + 44}
    }
    return {x: clamp(s.x, 48, 592), y: clamp(s.y, 104, 280)}
  }

  // 읽기 전용: 상태와 게임 rng를 건드리지 않는다.
  drawItemPops(g) {
    for (const p of this.itemPops) {
      const a = this.itemPopAnchor(p), t = p.t
      const u = clamp(t / p.pop, 0, 1), flyK = clamp((t - p.pop - p.hold) / p.fly, 0, 1)
      // 0 → 1.3 → 1 오버슈트, 기울어 나와 바로 서고, 머무는 동안 살짝 흔들린다.
      let s = u < 0.6 ? 1.3 * easeOut(u / 0.6) : 1.3 - 0.3 * easeInOut((u - 0.6) / 0.4)
      let x = a.x, y = a.y + (u >= 1 ? Math.sin((t - p.pop) * 4) * 2 : 0)
      let rot = -0.5 * (1 - u) + (u >= 1 ? 0.06 * Math.sin(t * 5) : 0), alpha = 1
      if (flyK > 0) {
        const k = easeInOut(flyK)
        if (p.kind === 'get') {
          const tx = CARD_POS[this.order.indexOf(p.player)] + SLOT_X + 10 + SLOT_STEP * p.slot
          const ty = this.hudY() + SLOT_Y + 7
          x = lerp(a.x, tx, k); y = lerp(a.y, ty, k) - Math.sin(k * Math.PI) * 46
          s = lerp(1, 0.36, k); rot = 0.35 * Math.sin(k * Math.PI)
        } else if (p.kind === 'full') {
          const side = a.x < 320 ? -1 : 1
          x = a.x + side * 90 * flyK; y = a.y - Math.sin(flyK * Math.PI) * 34 + 70 * flyK * flyK
          rot = side * 2.6 * flyK; alpha = 1 - k
        } else { y = a.y - 22 * k; s = 1 + 0.3 * k; alpha = 1 - k }
      }
      if (s < 0.02 || alpha <= 0) continue
      g.save(); g.globalAlpha *= alpha
      const glow = (1 - flyK) * Math.min(1, u * 1.5) * (p.kind === 'full' ? 0.5 : 1)
      if (glow > 0) {
        // 밝은 대리석 위에서도 빛이 읽히도록 남색 받침을 먼저 깐다.
        halo(g, x, y, (p.golden ? 70 : 54) * s, C.deep, 0.42 * glow)
        drawRays(g, x, y, (p.golden ? 118 : 62) * s, t, {color: p.golden ? C.gold : C.lilac,
          count: p.golden ? 16 : 10, speed: 1.1, alpha: (p.golden ? 0.95 : 0.5) * glow})
        if (p.golden) {
          // 금 아이템만: 가산 합성 후광 두 겹. 합성 모드가 없는 호스트는 일반 그리기로 남는다.
          g.save(); g.globalCompositeOperation = 'lighter'
          halo(g, x, y, 60 * s, C.gold, 0.8 * glow)
          halo(g, x, y, 30 * s, '#FFF6AC', 0.9 * glow)
          g.restore()
        } else halo(g, x, y, 44 * s, C.lilac, 0.6 * glow)
        drawSparkles(g, t, {x: x - 52, y: y - 52, w: 104, h: 104}, {color: p.golden ? C.gold : C.white,
          count: p.golden ? 20 : 10, size: 2, speed: 30, alpha: glow})
      }
      g.save(); g.translate(x, y); g.rotate?.(rot); g.scale(s, s)
      pill(g, -22, -22, 44, 44, {top: C.peri2, bottom: C.deep, border: p.kind === 'full' ? C.red : p.golden ? C.gold : C.lilac, lineWidth: 2})
      itemIcon(g, p.item, -16, -16, 32)
      g.restore()
      const labelA = clamp(Math.min(u * 2, 1 - flyK * 2.5), 0, 1)
      if (labelA > 0) this.drawItemBadge(g, p, a.x, a.y + 36, labelA)
      g.restore()
    }
  }

  // 각진(모서리 깎은) 배지. Golden Pipe만 금 테두리·금 글자(금 아이템 규칙).
  drawItemBadge(g, p, x, y, alpha) {
    const name = ITEM_NAME[p.item] ?? p.item
    const label = p.kind === 'get' ? `Got ${name}!` : p.kind === 'full' ? 'Items full!' : `${name}!`
    const size = 14, h = 22, w = Math.round(measure(g, label, size) + 26)
    const cx = clamp(x, w / 2 + 4, 636 - w / 2), left = Math.round(cx - w / 2), top = Math.round(y - h / 2)
    const shape = (l, t, W, H, c) => [[l + c, t], [l + W - c, t], [l + W, t + c], [l + W, t + H - c],
      [l + W - c, t + H], [l + c, t + H], [l, t + H - c], [l, t + c]]
    const full = p.kind === 'full', gold = p.golden && !full
    const border = full ? C.red : gold ? C.gold : C.lilac
    g.save(); g.globalAlpha *= alpha
    polygon(g, shape(left + 1, top + 3, w, h, 5), '#07071BA8')
    polygon(g, shape(left, top, w, h, 5), border)
    polygon(g, shape(left + 2, top + 2, w - 4, h - 4, 4), gold ? '#3A2A14' : C.indigo)
    text(g, label, cx, top + 16, {size, align: 'center', color: gold ? C.gold : C.white, outline: C.deep})
    g.restore()
  }

  drawStaticBoard(g) {
    g.imageSmoothingEnabled = false
    const board = this.app.assets.img(BOARD_ART.image)
    if (board) g.drawImage(board, 0, 0)
    else { g.fillStyle = C.bg; g.fillRect(0, 0, WORLD_W, WORLD_H) }
    drawPlaza(g, this.spaces.get(OLYMPUS.start))
    for (const s of this.spaces.values()) {
      if (s.id === OLYMPUS.start) continue
      if (s.shop) drawShopArch(g, s)
      const type = s.shop ? 'shop' : effectiveType(s, this.frenzy)
      const img = this.app.assets.img(spacePath(type))
      if (img) g.drawImage(img, s.x - TILE / 2, s.y - TILE / 2, TILE, TILE)
    }
  }

  drawMeteor(g) {
    const m = this.starMeteor, age = this.t - m.start, rising = m.phase === 'rise'
    const {x, y} = this.meteorPosition()
    // 이전 프레임을 저장하지 않고 같은 호 위의 과거 지점을 샘플링한다.
    g.save(); g.lineCap = 'round'
    let previous = {x, y}
    for (let i = 1; i <= 22; i++) {
      const u = i / 22, past = age - u * 0.27
      const point = rising || past < 0 ? {x: m.from.x, y: m.from.y - 100 * easeOut((past + (rising ? 0 : RISE_SEC)) / RISE_SEC)} :
        meteorPoint(m, past / FLIGHT_SEC)
      g.globalAlpha = (1 - u) * 0.92
      g.beginPath(); g.moveTo(previous.x, previous.y); g.lineTo(point.x, point.y)
      g.strokeStyle = '#FF9A18'; g.lineWidth = 35 * (1 - u) + 2; g.stroke()
      g.strokeStyle = '#FFF6A4'; g.lineWidth = 16 * (1 - u) + 1; g.stroke()
      const a = i * 17 + age * 6, d = 26 + u * 44, size = i % 3 ? 4 : 8
      const dx = point.x + d * Math.cos(a), dy = point.y + d * Math.sin(a)
      g.globalAlpha = Math.sqrt(1 - u)
      g.fillStyle = i % 2 ? C.white : '#FFEF65'
      g.fillRect(dx - size, dy - 1.5, size * 2, 3); g.fillRect(dx - 1.5, dy - size, 3, size * 2)
      previous = point
    }
    g.restore()
    const scale = rising ? easeOut(age / 0.25) : 1
    g.save(); g.globalCompositeOperation = 'screen'
    halo(g, x, y, 99, '#FF9C15', 0.98)
    halo(g, x, y, 59, '#FFFDD8', 1)
    drawRays(g, x, y, 89, this.t, {color: '#FFF399', count: 10, speed: 1.3, alpha: 0.94})
    g.restore()
    g.save(); g.translate(x, y); g.rotate?.(0.2 * Math.sin(age * 10)); g.scale(scale, scale)
    starIcon(g, this.app.assets, -32, -32, 4)
    g.restore()
  }

  drawStarlight(g) {
    const {to: {x, y}, start} = this.starMeteor
    const age = this.t - start
    if (age >= 1.35) return
    const fall = easeOut(age / 0.19), wave = clamp((age - 0.12) / 0.84, 0, 1)
    g.save(); g.translate(x, y)
    g.globalAlpha *= easeOut((1.35 - age) / 0.83)
    const width = 51 + 11 * Math.sin(age * 9)
    g.save(); g.globalCompositeOperation = 'screen'
    halo(g, 0, -106, 112, C.gold, 0.98, 270)
    g.restore()
    g.fillStyle = gradient(g, -width, 0, width, 0, '#FFB71900', '#FFB719CC', '#FFF778', C.white, '#FFF778', '#FFB719CC', '#FFB71900')
    g.fillRect(-width, -370, width * 2, 370 * fall)
    for (let i = -3; i <= 3; i++) {
      const dx = i * 15 + 5 * Math.sin(age * 12 + i)
      g.fillStyle = i % 2 ? '#FFFDCEBD' : '#FFF9AE8C'
      g.fillRect(dx, -370, 3, 370 * fall)
    }
    if (wave > 0) {
      g.save(); g.globalCompositeOperation = 'screen'
      halo(g, 0, 0, 139, '#FFF2A5', 1, 49)
      g.restore()
      g.save(); g.scale(1, 0.36)
      ring(g, 0, 0, 24 + 138 * easeOut(wave), C.gold, 1 - wave, 13)
      ring(g, 0, 0, 24 + 135 * easeOut(wave), C.white, 1 - wave, 6)
      ring(g, 0, 0, 10 + 108 * easeOut(wave), '#FFED68', 1 - wave, 4)
      g.restore()
      for (let i = 0; i < 36; i++) {
        const dx = Math.cos(i * 2.4) * (60 + (i * 23 % 121)) * easeOut(wave)
        const dy = 225 * wave ** 2 - (187 + i * 47 % 203) * wave
        g.fillStyle = i % 3 ? '#FFF16B' : C.white
        g.fillRect(dx, dy, 5, 3 + 4 * Math.abs(Math.sin(age * 10 + i)))
      }
    }
    drawSparkles(g, age, {x: -75, y: -212, w: 150, h: 213}, {count: 28, size: 3, speed: 99})
    g.restore()
  }

  drawLightning(g) {
    const {space, owner, amount, start} = this.lightning
    const {x, y} = this.spaces.get(space), seat = this.v(owner).seat, color = SEAT[seat]
    const age = this.t - start, k = age / 0.78
    g.save(); g.translate(x, y)
    halo(g, 0, -30, 107, color, 1 - k)
    ring(g, 0, 0, 26 + 57 * k, color, 1 - k, 6)
    g.save(); g.globalAlpha *= Math.max(0, 1 - k * k)
    g.scale(Math.sin(age * 32) * 0.2 + 1, 1)
    polygon(g, [[17,-219],[-32,-75],[-7,-79],[-22,-27],[5,-50],[0,0],[40,-89],[12,-75],[31,-115],[4,-102],[43,-219]], C.white)
    g.strokeStyle = color; g.lineWidth = 4; g.stroke(); g.restore()
    drawSparkles(g, age, {x: -72, y: -90, w: 144, h: 108}, {size: 3, speed: 65})
    pill(g,-87,33,174,29,{border: color, lineWidth: 2})
    text(g,`Trap!  −${amount}c  →  P${seat+1}`,0,53,{size: 16,color: C.white,align: 'center'})
    g.restore()
  }

  drawSpaces(g) {
    const app = this.app, h = TILE / 2
    const visible = s => Math.abs(s.x - this.cam.x) < 320 / this.cam.zoom + 150 &&
      Math.abs(s.y - this.cam.y) < 180 / this.cam.zoom + 150
    for (const [id, owner] of this.traps) {
      const space = this.spaces.get(id)
      if (!visible(space)) continue
      const {x,y} = space, seat = this.v(owner).seat, color = SEAT[seat]
      const pulse = 2 * Math.sin(this.t * 6)
      ring(g,x,y,33+pulse,C.navy,1,8); ring(g,x,y,33+pulse,color,1,5)
      const trap = app.assets.img(spacePath('trap'))
      if (trap) g.drawImage(trap,x-h,y-h,TILE,TILE)
      for (const sign of [-1,1]) {
        const dx = x + sign * (34+pulse)
        polygon(g,[[dx+2,y-15],[dx-9,y+1],[dx-1,y+1],[dx-5,y+15],[dx+9,y-4],[dx+1,y-4]],color)
        g.strokeStyle = C.navy; g.lineWidth = 1.5; g.stroke()
      }
      pill(g,x-15,y+24,30,17,{border: color})
      text(g,`P${seat+1}`,x,y+37,{align: 'center',size: 12,color: C.white})
    }
    if (this.trapAim) {
      const {menu, options} = this.trapAim
      const {x,y} = this.spaces.get(options[menu.index].id)
      ring(g,x,y,36+Math.sin(this.t*8)*3,C.navy,1,8)
      ring(g,x,y,36+Math.sin(this.t*8)*3,menu.color,1,5)
      itemIcon(g, 'trap-hex', x - 16, y + 20, 32)
    }
    const start = this.spaces.get(OLYMPUS.start)
    if (visible(start)) {
      const next = this.spaces.get(start.next[0].to)
      g.save(); g.translate(start.x, start.y + 14)
      g.rotate?.(Math.atan2(next.y - start.y - 14, next.x - start.x))
      g.translate(108 + 3 * Math.sin(this.t * 5), 0)
      halo(g, 0, 0, 26, C.gold, 0.9)
      polygon(g, [[-13,-6],[-2,-6],[-2,-13],[13,0],[-2,13],[-2,6],[-13,6]], C.gold)
      g.strokeStyle = C.navy; g.lineWidth = 2.5; g.stroke()
      polygon(g, [[-10,-3],[0,-3],[0,-8],[8,0],[0,1],[-10,1]], C.white)
      g.restore()
    }
    for (const s of this.eventSpaces) {
      if (!visible(s)) continue
      const pulse = 0.5 + 0.5 * Math.sin(3 * this.t + s.x)
      ring(g, s.x, s.y, 24 + 5 * pulse, '#21F4A6', 0.32 + 0.35 * pulse, 4)
      ring(g, s.x, s.y, 23 + 3 * pulse, C.white, 0.48 + 0.4 * pulse, 1.5)
    }
    if (this.flash) {
      const f = this.flash, s = this.spaces.get(f.space), k = f.t / f.dur
      ring(g, s.x, s.y, h + 38 * easeOut(k), f.color, 1 - k, 3)
      if (f.color !== C.white) {
        halo(g, s.x, s.y, 65, f.color, 0.85 * (1 - k))
        drawRays(g, s.x, s.y - 22, 108, f.t, {color: f.color, speed: 0.72, alpha: 0.8 * (1 - k)})
        ring(g, s.x, s.y, h + 38 * k, C.white, 1 - k)
        drawSparkles(g, f.t, {x: s.x - 55, y: s.y - 95, w: 110, h: 120}, {alpha: 1 - k, speed: 48, size: 2})
      }
    }
    if (this.starSpace && this.starShown) {
      const s = this.spaces.get(this.starSpace)
      if (!visible(s)) return
      const pop = this.starPop !== undefined ? easeOut(this.starPop / 0.4) : 1
      const bob = Math.sin(this.t * 3) * 3
      // Leave room for a visitor on the pedestal, including the dice counter on a passing turn.
      const occupied = [...this.view.values()].some(v => v.space === s.id)
      const x = s.x + (occupied ? 51 : 0), y = s.y - (occupied ? 65 : 41) + bob
      g.save(); g.globalCompositeOperation = 'screen'
      halo(g, x, y, 75, C.gold, 0.88 * pop)
      drawRays(g, x, y, 97, this.t, {color: C.gold, speed: 0.52, alpha: 0.82 * pop, count: 12})
      g.restore()
      drawSparkles(g, this.t, {x: x - 52, y: y - 45, w: 115, h: 91}, {count: 29, speed: 17, size: 2})
      const arrive = this.starPop ?? 1, hop = Math.sin(Math.PI * clamp(arrive / 0.62, 0, 1))
      const scale = 0.5 * easeOutBack(arrive / 0.42)
      const pose = this.lightning || this.coinPop?.sign < 0 ? MC_POSE.GASP : hop > 0.1 ? MC_POSE.ANNOUNCE : MC_POSE.TALK
      if (scale > 0) drawHost(app.sprites, g, pose, s.x + (occupied ? 59 : 39),
        s.y + 6 + bob * 0.4 - 22 * hop, scale, {outline: C.marble, outlineW: 1})
      starIcon(g, app.assets, x - 16 * pop, y - 16 * pop, 2 * pop)
    }
  }

  drawCoinPop(g) {
    const {v, sign, count, start} = this.coinPop
    const top = Math.max(this.safeTop() + 53, v.y - this.app.sprites.height(v.id, SCALE) - 10)
    for (let i = 0; i < count; i++) {
      const t = (this.t - start - i * COIN_BEAT) / 0.55
      if (t < 0 || t >= 1) continue
      const x = v.x + (i % 3 - (Math.min(count, 3) - 1) / 2) * 23
      const y = top - 42 * (sign > 0 ? easeOut(t) : 1 - t * t)
      g.save(); g.globalAlpha *= Math.min(1, (1 - t) * 4)
      g.translate(x, y); g.scale(0.6 + 0.4 * Math.abs(Math.cos(t * 8)), 1)
      coinIcon(g, this.app.assets, -9, -9, 1.5)
      if (sign < 0) {
        ring(g, 0, 0, 8, C.red, 1, 3)
        g.fillStyle = '#BD163B'; g.fillRect(-5, -2, 10, 4)
      }
      g.restore()
    }
  }

  drawPlayers(g) {
    const app = this.app
    // B2: players resting on the same space fan out (FAN px apart, alternating depth) so none hides another.
    const groups = new Map()
    for (const id of this.order) {
      const v = this.v(id)
      const sp = this.spaces.get(v.space)
      if (v.x !== sp.x || v.y !== sp.y) continue
      groups.set(v.space, [...(groups.get(v.space) ?? []), id])
    }
    const offs = new Map()
    for (const ids of groups.values()) {
      const seats = [...ids].sort((a, b) => this.v(a).seat - this.v(b).seat)
      seats.forEach((id, i) => offs.set(id, seats.length === 1 ? {x: 0, y: 0} : {x: (i - (seats.length - 1) / 2) * FAN, y: (i % 2) * 8 - 4}))
    }
    const list = this.order.map(id => this.v(id)).sort((a, b) => (a.id === this.active) - (b.id === this.active) || a.y - b.y)
    const standings = this.game ? (this.app.hp.standings ?? []) : []
    const leaders = new Set(standings.filter(r => r.rank === 1).map(r => r.id))
    const showCrown = this.game && leaders.size > 0 && leaders.size < this.order.length
    for (const v of list) {
      const o = offs.get(v.id) ?? {x: 0, y: 0}
      const x = Math.round(v.x + o.x), y = Math.round(v.y + o.y)
      g.save()
      g.globalAlpha = 0.85 * v.alpha
      g.strokeStyle = SEAT[v.seat]
      g.lineWidth = v.id === this.active ? 2 : 1
      halo(g, x, y + 2, 28, C.deep, 0.72, 8)
      if (g.ellipse) { g.beginPath(); g.ellipse(x, y + 1, 16, 6, 0, 0, Math.PI * 2); g.stroke() }
      g.restore()
      const frame = playerPose(v)
      const jump = v.jumpT > 0 ? Math.sin((1 - v.jumpT / 0.45) * Math.PI) * 8 : 0
      // seat-colour outline (thicker for the active player) keeps neighbours separable on the bright board
      app.sprites.draw(g, v.id, frame, x, y - v.hop - jump, SCALE, {flip: v.flip, alpha: v.alpha, outline: SEAT[v.seat], outlineW: v.id === this.active ? 3 : 2})
      const top = y - app.sprites.height(v.id, SCALE) - 6
      if (showCrown && leaders.has(v.id) && !v.dice && v.counter === null) {
        const cy = top - 11 + Math.round(Math.sin(this.t * 4.5) * 2)
        polygon(g, [[x - 9, cy + 5], [x - 10, cy - 3], [x - 4, cy + 1], [x, cy - 5], [x + 4, cy + 1], [x + 10, cy - 3], [x + 9, cy + 5]], C.gold)
        g.strokeStyle = C.navy; g.lineWidth = 1.4; g.stroke?.()
      }
      if (v.cursed && !v.dice) {
        pill(g, x + 15, top - 2, 28, 15, {fill: '#39155E', border: '#DFACFF', lineWidth: 1.5})
        text(g, '1–3', x + 29, top + 10, {size: 9, weight: 900, color: '#F3D9FF', align: 'center', shadow: null})
      }
      if (v.id === this.active && !v.dice && v.counter === null) {
        g.fillStyle = SEAT[v.seat]
        const b = Math.round(Math.sin(this.t * 5) * 2)
        g.beginPath(); g.moveTo(x - 5, top - 6 + b); g.lineTo(x + 5, top - 6 + b); g.lineTo(x, top + b); g.fill()
      }
      const em = this.emotes.get(v.id)
      if (em) {
        const age = this.t - em.start
        const alpha = age > em.dur - 0.35 ? clamp((em.dur - age) / 0.35, 0, 1) : 1
        const lift = Math.min(1, age / 0.16)
        const ey = top - 26 - Math.sin(lift * Math.PI / 2) * 8
        g.save(); g.globalAlpha *= alpha
        pill(g, x - 34, ey - 12, 68, 22, {fill: C.navy, border: em.color, lineWidth: 2})
        text(g, em.text, x, ey + 3, {size: 12, weight: 900, color: em.color, align: 'center', shadow: null})
        g.restore()
      }
      if (this.orderRanks) this.drawRank(g, v, x, top)
      else if (v.dice) this.drawDice(g, v, x, top - 4)
      else if (v.counter > 0) {
        const k = clamp((this.t - (v.stepT ?? 0)) / STEP_T, 0, 1)
        const pop = Math.sin(k * Math.PI), accent = SEAT[v.seat]
        const safeTop = this.safeTop(), nearTop = top - 45 < safeTop
        const beside = this.spaces.get(v.space).shop ? 83 : nearTop ? 54 : 0
        const dx = x < WORLD_W / 2 ? beside : -beside
        const cy = Math.max(safeTop + 21, top + (beside ? 20 : -20) - pop * 5)
        g.save(); g.translate(x + dx, cy)
        g.scale(1 + pop * 0.13, 1 + pop * 0.13)
        pill(g, -19, -16, 38, 32, {top: C.indigo, border: accent, lineWidth: 2.5})
        text(g, String(v.counter), 0, 8, {size: 23, weight: 900, color: C.white, align: 'center', outline: C.deep})
        g.restore()
      }
    }
  }

  drawDice(g, v, x, y) {
    const d = v.dice
    const n = d.faces.length, accent = SEAT[v.seat]
    const hit = !d.spin && d.shown
    const age = hit ? this.t - d.hitT : 0
    const burst = clamp(age / 0.36, 0, 1)
    const safeTop = this.safeTop(), size = 56, step = 68
    // 타격 때 위로 튀는 14px과 늘어나는 면, 여러 개면 합계 배지까지 예약한다.
    const minY = safeTop + (n > 1 ? 84 : 58)
    const beside = this.game && y - 42 < minY
    if (!this.game) x += (v.seat - 1.5) * 20   // 광장의 발판보다 블록이 넓다.
    else if (beside) x += (x < this.cam.x ? 1 : -1) * (42 + n * step / 2)
    const reach = 320 / this.cam.zoom - (n - 1) * step / 2 - 42
    x = clamp(x, this.cam.x - reach, this.cam.x + reach)
    const cy = Math.max(minY, y + (beside ? 20 : -48))
    for (let i = 0; i < n; i++) {
      const dx = x + (i - (n - 1) / 2) * step
      const bob = hit ? -Math.sin(easeOut(clamp(age / 0.28, 0, 1)) * Math.PI) * 14 : Math.sin(d.t * 8.5 + i * 1.4) * 4
      const angle = d.t * 12 + i * 1.1
      const face = hit ? d.shown[i] : 1 + (Math.floor(angle / (Math.PI / 2)) + i * 3) % 10
      // Squash-and-stretch punch right on impact
      let sx = 1, sy = 1
      if (hit && burst < 1) {
        const k = 1 - burst
        sx = 1 + 0.22 * k * Math.cos(age * 32)
        sy = 1 - 0.23 * k * Math.cos(age * 32)
        ring(g, dx, cy + bob, 14 + easeOut(burst) * 34, accent, (1 - burst) * 0.9, 3.5)
        ring(g, dx, cy + bob, 10 + easeOut(burst) * 26, C.white, (1 - burst) * 0.95, 2.5)
        for (let j = 0; j < 8; j++) {
          const a = j * (Math.PI / 4) + 0.35
          const dist = 14 + easeOut(burst) * 32
          const sz = (1 - burst) * 5 + 1.5
          const sxp = dx + Math.cos(a) * dist, syp = cy + bob + Math.sin(a) * dist - burst * 8
          polygon(g, [[sxp - sz, syp], [sxp, syp - sz], [sxp + sz, syp], [sxp, syp + sz]], j % 2 ? C.marble : accent)
        }
      } else if (!hit) {
        ring(g, dx, cy + bob, 24 + Math.sin(d.t * 8 + i) * 2.5, accent, 0.5, 2)
      }
      drawDiceCube(g, dx, cy + bob, size, face, {
        angle,
        spin: d.spin,
        hit: hit && age < 0.14,
        accent,
        scaleX: sx,
        scaleY: sy,
      })
    }
    if (hit && n > 1) {
      const sum = d.shown.reduce((a, b) => a + b, 0)
      pill(g, x - 25, cy - 82, 50, 20, {border: accent, reward: sum >= 15})
      text(g, `= ${sum}`, x, cy - 67, {size: 14, color: C.white, align: 'center'})
    }
  }

  drawBranch(g) {
    const b = this.branch
    if (!b) return
    const from = this.spaces.get(b.from)
    b.options.forEach((o, i) => {
      const to = this.spaces.get(o.id)
      const dx = to.x - from.x, dy = to.y - from.y
      const len = Math.hypot(dx, dy) || 1
      const ux = dx / len, uy = dy / len
      const sel = i === b.index
      const dist = 26 + (sel ? Math.sin(this.t * 8) * 3 : 0)
      const ax = from.x + ux * dist, ay = from.y - 14 + uy * dist
      const s = sel ? 9 : 7
      g.save()
      g.translate(ax, ay)
      g.rotate?.(Math.atan2(uy, ux))
      g.fillStyle = !o.enabled ? C.dim : sel ? C.white : C.peri
      g.strokeStyle = C.deep; g.lineWidth = 2
      g.beginPath(); g.moveTo(s, 0); g.lineTo(-s, -s); g.lineTo(-s / 2, 0); g.lineTo(-s, s); g.closePath()
      g.stroke(); g.fill()
      g.restore()
      if (sel) {
        const label = `${o.label}${o.cost ? ` · ${o.cost} coins` : ''}`
        const w = measure(g, label, 11) + 22
        const lx = from.x + ux * 80, ly = from.y - 14 + uy * 52
        pill(g, lx - w / 2, ly - 12, w, 21, {color: C.lilac, pulse: true, t: this.t})
        text(g, label, lx, ly + 3, {size: 11, color: o.enabled ? C.white : C.dim, align: 'center'})
      }
    })
  }

  drawTeamReveal(g) {
    const {kind, teams, colors, start} = this.teamReveal
    const t = this.t - start
    const ids = teams ? [...teams.A, ...teams.B] : this.order
    const k = easeOut(t / 0.16) * easeOut((1.1 - t) / 0.17)
    g.save(); g.globalAlpha *= k
    polygon(g, [[0,0],[640,0],[640,360],[0,360]], '#090A2AD9')
    drawRays(g, 320, 182, 355, t, {alpha: 0.24, color: C.lilac, speed: 0.42})
    wings(g, 320, 87, 99, 66, C.gold)
    text(g, KIND_LABEL[kind].toUpperCase(), 320, 99 - 45 * (1 - k),
      {size: 36, weight: 900, align: 'center', color: C.white, outline: C.deep})
    const split = teams?.A.length
    ids.forEach((id, i) => {
      const v = this.v(id), red = colors[id] === 'red'
      const u = clamp((t - i * 0.06) / 0.25, 0, 1)
      if (!u) return
      const x = 320 + (i - (ids.length - 1) / 2) * 102 + (teams ? (i < split ? -28 : 28) : 0)
      const color = red ? '#FF536C' : '#3C99FF'
      const s = easeOutBack(u)
      g.save(); g.translate(x, 195); g.scale(s, s)
      halo(g, 0, 0, 86, color, 0.93)
      pill(g, -45, -45, 90, 90, {top: color, bottom: red ? '#B81547' : '#233CCF', border: C.white, lineWidth: 3})
      ring(g, 0, 0, 39, C.white, 0.62)
      ring(g, 0, 0, 42 + u * 27, color, 1 - u, 4)
      this.app.sprites.draw(g, id, 3, 0, 27 - 4 * Math.sin(t * 10), 0.64, {outline: SEAT[v.seat]})
      pill(g, -19, 32, 38, 21, {border: color, lineWidth: 2})
      text(g, `P${v.seat + 1}`, 0, 47, {size: 14, align: 'center', color: C.white})
      text(g, v.name, 0, 73, {size: 13, align: 'center', color: C.white, maxWidth: 94})
      g.restore()
    })
    if (teams) text(g, 'VS', 320 + (split - ids.length / 2) * 102, 204,
      {size: 25, weight: 900, align: 'center', color: C.gold, outline: C.deep})
    g.restore()
  }

  drawMapHUD(g) {
    const {distance, seat} = this.mapView, keys = keycaps(this.input, seat)
    pill(g, 8, 6, 173, 26, {border: C.gold})
    starIcon(g, this.app.assets, 17, 10, 1.1)
    text(g, `Star · ${distance} ${distance === 1 ? 'step' : 'steps'} away`, 41, 24, {size: 13, color: C.white})
    for (const [x,w,label] of [[245,154,'Arrows / WASD · Pan'],[404,135,`${keys.a} · ${this.mapView.zoom === OVERVIEW ? 'Zoom in' : 'Full map'}`],[544,89,`${keys.b} · Back`]]) {
      pill(g, x, 6, w, 26, {border: SEAT[seat]})
      text(g, label, x + w / 2, 23, {size: 12, align: 'center', color: C.white, maxWidth: w - 10})
    }
    const n = this.frenzy ? 6 : 3
    const legend = [['blue', `+${n} coins`], ['red', `−${n} coins`], ['event', 'Event'], ['item', 'Item'],
      this.frenzy ? ['duel', 'Duel'] : ['friend', 'Friend'], ['star', 'Shrine'], ['shop', 'Shop'], ['trap', 'Trap']]
    pill(g, 25, 332, 590, 24, {border: C.marble})
    legend.forEach(([type, label], i) => {
      const img = this.app.assets.img(spacePath(type))
      const x = 38 + i * 73
      if (img) g.drawImage(img, x, 335, 18, 18)
      text(g, label, x + 21, 348, {size: 11, color: C.white})
    })
  }

  hudY() { return HUD_Y }

  // 화면 상단이 아니라 HUD 하단 + 18px을 월드 좌표로 바꾼다. 카메라 펀치도 반영한다.
  safeTop() {
    const {y, zoom} = this.cam
    return y - 180 / zoom + (this.hudY() + CARD_H + 18) / zoom
  }

  // The overview leaves just a narrow strip of sky. Fold the ribbons into one-line medals
  // so the sun, the outer path and all four scores stay visible at once.
  drawOverviewHUD(g) {
    const {app, t} = this
    this.order.forEach((id, i) => {
      const v = this.v(id), x = [76, 171, 381, 476][i]
      pill(g, x, 5, 88, 23, {border: SEAT[v.seat], lineWidth: 1.5})
      app.sprites.head(g, id, x + 4, 8, 17, playerPose(v))
      starIcon(g, app.assets, x + 23, 10, 0.8)
      text(g, String(v.stars), x + 36, 20, {size: 11, mono: true, color: C.white, maxWidth: 13})
      coinIcon(g, app.assets, x + 50, 10)
      text(g, String(v.coins), x + 63, 20, {size: 11, mono: true, color: C.white, maxWidth: 20})
    })
    pill(g, 268, 5, 104, 23, {border: this.frenzy ? C.red : C.marble, pulse: this.frenzy, t})
    text(g, this.frenzy ? `FRENZY · ${this.round}/${this.rounds}` : `TURN ${this.round}/${this.rounds}`, 320, 20,
      {size: 11, align: 'center', color: C.white})
  }

  drawHUD(g) {
    if (!this.mapView && this.cam.zoom < 0.7) return this.drawOverviewHUD(g)
    const {app, t} = this, y = this.hudY()
    const pulse = 0.5 + 0.5 * Math.sin(5 * t)
    const screen = g
    this.order.forEach((id, i) => {
      const v = this.v(id), active = id === this.active, accent = SEAT[v.seat]
      const x = CARD_POS[i]
      const rank = app.hp.standings?.find(r => r.id === id)?.rank ?? 1
      // 정지한 상대 카드만 캐시한다. 좌석당 한 장, 보상·도약·이동 중에는 즉시 그린다.
      const bump = t - v.bagT < BAG_BUMP ? {slot: v.bagSlot, k: (t - v.bagT) / BAG_BUMP} : null
      const live = active || playerPose(v) || t - v.starT < 0.42 || t - v.coinT < 0.42 || t - v.rankUpT < 1.15 || bump
      let g = screen, layer, key
      if (!live && this.game && screen.drawImage) {
        key = `${rank}:${v.stars}:${v.coins}:${v.items.join(',')}`
        const cached = this.hudCards.get(id)
        if (cached?.key === key) return screen.drawImage(cached.layer, x - 4, y - 4)
        layer = surface(CARD_W + 8, CARD_H + 8)
        g = layer?.getContext('2d') ?? screen
      }
      g.save(); g.translate(g === screen ? x : 4, g === screen ? y : 4)
      card(g, 0, 0, CARD_W, CARD_H, {r: 5, border: active ? C.white : accent,
        top: active ? C.peri2 : C.indigo, glow: active ? 0.6 + 0.4 * pulse : 0, lineWidth: active ? 2 : 1.5})
      if (active && g.clip) {
        g.save(); roundRectPath(g, 0, 0, CARD_W, CARD_H, 5); g.clip()
        sweep(g, 0, 0, CARD_W, CARD_H, t, 2.8); g.restore()
      }
      // 코인과 별은 즉시 갱신한다. 얼굴만 보드 말과 같은 프레임을 사용한다.
      g.save(); g.imageSmoothingEnabled = false
      roundRectPath(g, 5, 5, 34, 34, 9)
      g.fillStyle = C.navy; g.fill?.(); g.strokeStyle = accent; g.lineWidth = 3; g.stroke?.()
      g.clip?.(); app.sprites.head(g, id, 5, 5, 34, playerPose(v)); g.restore()
      roundRectPath(g, 3, 31, 20, 13, 4); g.fillStyle = accent; g.fill?.()
      text(g, `P${v.seat + 1}`, 13, 41, {size: 10, weight: 900, color: C.deep, align: 'center', shadow: null})
      if (this.game) rankMedal(g, rank, 110, 9, 22)
      if (t - v.rankUpT < 1.15) {
        const age = t - v.rankUpT, dy = CARD_H + 13
        drawSparkles(g, age, {x: 85, y: -8, w: 46, h: 39}, {color: C.gold, size: 2, count: 12})
        text(g, rank === 1 ? 'NEW 1ST!' : 'RANK UP! ↑', 74, dy + 4, {align: 'center', size: 14, weight: 900,
          color: C.gold, outline: C.deep, alpha: easeOut((1.15 - age) / 0.3)})
      }
      text(g, v.name, 44, 12, {size: 11, color: C.white, maxWidth: this.game ? 52 : 74})
      const lift = since => since >= 0 && since < 0.42 ? Math.sin(Math.PI * since / 0.42) : 0
      const star = lift(t - v.starT), coin = lift(t - v.coinT)
      starIcon(g, app.assets, STAR_X - 7 - star, COUNT_Y - 6 - star, 0.8 + star * 0.1)
      text(g, String(v.stars), 59, 27 - star, {size: 13 + star, weight: 900, maxWidth: 16,
        color: star ? C.gold : C.white})
      coinIcon(g, app.assets, 79 - coin, COUNT_Y - 6 - coin, 1 + coin * 0.12)
      text(g, String(v.coins), 94, 27 - coin, {size: 13 + coin, weight: 900, maxWidth: 26,
        color: coin ? v.coinColor : C.white})
      bagSlots(g, v.items, SLOT_X, SLOT_Y, 14, bump)
      g.restore()
      if (g !== screen) {
        this.hudCards.set(id, {key, layer})
        screen.drawImage(layer, x - 4, y - 4)
      }
    })
    const label = this.game ? `TURN ${this.round}/${this.rounds}` : 'ORDER ROLL'
    const h = this.frenzy ? 39 : 28
    const cy = y + CARD_H / 2
    pill(g, 275, cy - h / 2, 90, h, {color: this.frenzy ? C.red : C.marble, pulse: this.frenzy, t,
      top: this.frenzy ? '#932F55' : C.indigo, lineWidth: 1.5, shadow: true})
    text(g, label, 320, cy + (this.frenzy ? -2 : 4), {size: 12, color: C.white, align: 'center', maxWidth: 79})
    if (this.frenzy) text(g, 'FRENZY ×2', 320, cy + 12, {size: 10, color: '#FFC3CA', align: 'center'})
  }

  drawRank(g, v, x, top) {
    const {start, rows} = this.orderRanks
    const rank = rows.findIndex(row => row.id === v.id) + 1
    const accent = ['#FFD95A', '#9AE8FF', '#FFA772', '#EAA9FF'][rank - 1]
    const age = this.t - start, k = easeOutBack(age / 0.27)
    const safeTop = this.safeTop()
    const cy = Math.max(safeTop + 42, top - 29 - 3 * Math.sin(age * 6))
    g.save(); g.translate(x, cy); g.scale(k, k)
    if (rank === 1) {
      drawRays(g, 0, -8, 48, age, {color: C.gold, alpha: 0.85, count: 10})
      polygon(g, [[-14,-29],[-6,-23],[0,-35],[6,-23],[14,-29],[11,-12],[-11,-12]],
        gradient(g, 0, -33, 0, -12, '#FFFAD2', C.gold, '#DE8528'))
      g.strokeStyle = C.deep; g.lineWidth = 2; g.stroke()
      polygon(g, [[0,-27],[3,-22],[0,-18],[-3,-22]], '#D62C57')
    }
    polygon(g, [[-15,3],[15,3],[19,23],[0,18],[-19,23]], C.navy)
    card(g, -22, -15, 44, 31, {r: 10, top: C.white, bottom: accent, border: C.deep, lineWidth: 2.5})
    text(g, ordinal(rank), 0, 7, {size: 19, weight: 900, color: C.deep, align: 'center', shadow: null})
    g.restore()
  }
}

/**
 * Olympus Colosseum — the Hermes Party board.
 *
 * Geometry (world 1280x720):
 * - Outer ring: 36 spaces L0..L35 on the ellipse centre (640,380), rx 520, ry 270, spaced by
 *   equal arc length. L0 (start) sits at the bottom centre; movement runs clockwise on screen
 *   (bottom -> left -> top -> right -> bottom).
 * - Two straight Temple Paths (5 coins each) cross the central temple vertically:
 *   North Temple Path TN1..TN7 from L2 (bottom-left) up to L16 (top-left), x = L2.x.
 *   South Temple Path TS1..TS7 from L20 (top-right) down to L34 (bottom-right), x = L20.x.
 * - The temple itself is drawn by the art between the two paths around (640,380).
 *
 * Coordinates are integers computed once from this geometry, so the art node can rebuild the
 * walkway from `OLYMPUS.spaces[*].next`.
 */

export const BOARD_ART = {image: 'assets/board/olympus.png', width: 1280, height: 720}

export const GEOMETRY = {cx: 640, cy: 380, rx: 520, ry: 270, loop: 36, templeCx: 640, templeCy: 380}

const {cx: CX, cy: CY, rx: RX, ry: RY, loop: LOOP} = GEOMETRY

/** LOOP points on the ellipse with equal arc length, starting at the bottom, clockwise on screen. */
function ringPoints() {
  const samples = 7200
  const at = theta => [CX + RX * Math.cos(theta), CY + RY * Math.sin(theta)]
  const start = Math.PI / 2
  const arc = [0]
  let [px, py] = at(start)
  for (let i = 1; i <= samples; i += 1) {
    const [x, y] = at(start + (2 * Math.PI * i) / samples)
    arc.push(arc[i - 1] + Math.hypot(x - px, y - py))
    px = x
    py = y
  }
  const total = arc[samples]
  const points = []
  let j = 0
  for (let k = 0; k < LOOP; k += 1) {
    const target = (total * k) / LOOP
    while (arc[j + 1] < target) j += 1
    const theta = start + (2 * Math.PI * j) / samples
    const [x, y] = at(theta)
    points.push({x: Math.round(x), y: Math.round(y)})
  }
  // Enforce exact mirror symmetry (left/right and top/bottom) so the temple paths are vertical.
  for (let k = 1; k < LOOP / 2; k += 1) {
    const mirror = points[LOOP - k]
    mirror.x = 2 * CX - points[k].x
    mirror.y = points[k].y
  }
  for (let k = 0; k <= LOOP / 4; k += 1) {
    const top = points[LOOP / 2 - k]
    top.x = points[k].x
    top.y = 2 * CY - points[k].y
    const topRight = points[LOOP / 2 + k]
    topRight.x = 2 * CX - points[k].x
    topRight.y = 2 * CY - points[k].y
  }
  return points
}

// Ring space types, L0..L35. S = star spot (empty star pedestal unless the star is there).
const RING_TYPES = [
  'start', 'blue', 'blue', 'item', 'event', 'red', 'star', 'blue', 'event', 'blue',
  'friend', 'red', 'star', 'event', 'duel', 'blue', 'blue', 'event', 'star', 'blue',
  'blue', 'red', 'item', 'event', 'friend', 'star', 'blue', 'event', 'red', 'blue',
  'blue', 'star', 'duel', 'event', 'red', 'item',
]
const NORTH_TYPES = ['blue', 'red', 'blue', 'event', 'duel', 'item', 'blue']
const SOUTH_TYPES = ['blue', 'friend', 'blue', 'event', 'blue', 'red', 'blue']

const RING_LABEL = 'Colosseum Ring'
const TEMPLE_LABEL = 'Temple Path'
const TEMPLE_COST = 5

function buildSpaces() {
  const ring = ringPoints()
  const spaces = ring.map((point, k) => ({
    id: `L${k}`, x: point.x, y: point.y, type: RING_TYPES[k],
    next: [{to: `L${(k + 1) % LOOP}`, label: RING_LABEL, cost: 0}],
  }))
  spaces[0].label = 'Start'
  const temple = (prefix, types, from, to) => {
    const a = ring[from]
    const b = ring[to]
    const count = types.length
    const path = types.map((type, i) => ({
      id: `${prefix}${i + 1}`,
      x: Math.round(a.x + ((b.x - a.x) * (i + 1)) / (count + 1)),
      y: Math.round(a.y + ((b.y - a.y) * (i + 1)) / (count + 1)),
      type,
      next: [{to: i + 1 < count ? `${prefix}${i + 2}` : `L${to}`, label: TEMPLE_LABEL, cost: 0}],
    }))
    spaces[from].next.push({to: `${prefix}1`, label: TEMPLE_LABEL, cost: TEMPLE_COST})
    spaces.push(...path)
  }
  temple('TN', NORTH_TYPES, 2, 16)
  temple('TS', SOUTH_TYPES, 20, 34)
  return spaces
}

const SPEAKER = 'nous-girl'

/** `?` space encounters; one is drawn (seeded) each time a player lands on an event space. */
export const OLYMPUS_EVENTS = [
  {id: 'winged-sandals', title: 'Winged Sandals',
    lines: [{speaker: SPEAKER, text: 'Hermes lends you his winged sandals! Off to the top of the arena!'}],
    effect: {type: 'warp', to: 'L18'}},
  {id: 'oracle-offering', title: 'The Oracle',
    lines: [{speaker: SPEAKER, text: 'The Oracle offers a golden pipe for a small offering.'}],
    choices: [
      {id: 'offer', label: 'Offer 5 coins', cost: 5, effect: {type: 'item', item: 'golden-pipe'}},
      {id: 'decline', label: 'Decline', cost: 0},
    ]},
  {id: 'zeus-bolt', title: 'Lightning Bolt',
    lines: [{speaker: SPEAKER, text: 'A stray lightning bolt! You drop some coins.'}],
    effect: {type: 'coins', amount: -6}},
  {id: 'golden-apple', title: 'Golden Apple',
    lines: [{speaker: SPEAKER, text: 'A golden apple of discord! Swap coins with a random player.'}],
    effect: {type: 'swap-coins'}},
  {id: 'nectar', title: 'Cup of Nectar',
    lines: [{speaker: SPEAKER, text: 'Ambrosia and nectar! Have some coins.'}],
    effect: {type: 'coins', amount: 8}},
  {id: 'forge-gift', title: "Hephaestus' Forge",
    lines: [{speaker: SPEAKER, text: 'The forge hands you a set of triple dice.'}],
    effect: {type: 'item', item: 'triple-dice'}},
]

export const OLYMPUS = {
  id: 'olympus',
  title: 'Olympus Colosseum',
  width: BOARD_ART.width,
  height: BOARD_ART.height,
  art: BOARD_ART,
  start: 'L0',
  starSpots: ['L6', 'L12', 'L18', 'L25', 'L31'],
  spaces: buildSpaces(),
  events: OLYMPUS_EVENTS,
}

export default OLYMPUS

/** Olympus Colosseum. Art and gameplay use the same integer waypoints, clockwise from the plaza. */
export const BOARD_ART = {image: 'assets/board/olympus-large.png', width: 2560, height: 1440}
export const GEOMETRY = {cx: 1280, cy: 740, rx: 1040, ry: 540, loop: 40, templeCx: 1280, templeCy: 740}
export const EVENT_GAMES = ['three-chests', 'clock-strike', 'oracle-doors', 'coin-wheel', 'scale-bet', 'hermes-slots']

const {cx, cy, rx, ry, loop} = GEOMETRY
// Mirror one rounded quarter about both axes. The wider first step clears the four plaza stands;
// slightly squarer corners keep the remaining steps above 130px without enlarging the map.
const QUARTER = [
  [0, ry], [150, 538], [280, 532], [410, 522], [540, 502], [667, 470],
  [790, 425], [902, 355], [991, 259], [1031, 134], [rx, 0],
]
const RING_TYPES = [
  'start', 'blue', 'item', 'blue', 'event', 'red', 'blue', 'star', 'event', 'blue',
  'friend', 'blue', 'red', 'event', 'star', 'blue', 'duel', 'blue', 'event', 'blue',
  'star', 'red', 'item', 'blue', 'event', 'friend', 'blue', 'star', 'red', 'blue',
  'event', 'blue', 'duel', 'star', 'blue', 'event', 'red', 'blue', 'item', 'blue',
]

function buildSpaces() {
  const spaces = RING_TYPES.map((type, i) => {
    const k = i % (loop / 2)
    const [dx, dy] = QUARTER[Math.min(k, loop / 2 - k)]
    return {id: `L${i}`, type, x: cx + (i < loop / 2 ? -dx : dx), y: cy + (i <= loop / 4 || i >= 3 * loop / 4 ? dy : -dy),
      next: [{to: `L${(i + 1) % loop}`, label: 'Colosseum Ring', cost: 0}]}
  })
  spaces[0].label = 'Start'
  spaces[11].shop = spaces[29].shop = true

  const shortcut = (prefix, label, from, to, cost, points, types) => {
    spaces.find(s => s.id === from).next.push({to: `${prefix}1`, label, cost})
    points.forEach(([dx, dy], i) => {
      const exit = i + 1 < points.length ? `${prefix}${i + 2}` : to
      spaces.push({id: `${prefix}${i + 1}`, x: cx + dx, y: cy + dy, type: types[i],
        next: [{to: exit, label, cost: 0}]})
    })
  }
  const west = [[-400, 373], [-392, 224], [-385, 75], [-385, -75], [-392, -224], [-400, -373]]
  shortcut('W', 'West Temple Path', 'L3', 'L17', 5, west,
    ['blue', 'event', 'blue', 'duel', 'item', 'blue'])
  shortcut('E', 'East Market Path', 'L23', 'L37', 5, west.map(([x, y]) => [-x, -y]),
    ['blue', 'friend', 'event', 'blue', 'red', 'blue'])
  shortcut('C', 'Central Sanctuary Bridge', 'W3', 'E4', 0, [[-231, 75], [-77, 75], [77, 75], [231, 75]],
    ['blue', 'star', 'event', 'blue'])
  return spaces
}

const SPEAKER = 'nous-girl'

/** `?` space encounters; one is drawn (seeded) each time a player lands on an event space. */
export const OLYMPUS_EVENTS = [
  {id: 'winged-sandals', title: 'Winged Sandals',
    lines: [{speaker: SPEAKER, text: 'Hermes lends you his winged sandals! Off to the top of the arena!'}],
    effect: {type: 'warp', to: 'L20'}},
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
  starSpots: ['L7', 'L14', 'L20', 'L27', 'L33', 'C2'],
  spaces: buildSpaces(),
  events: OLYMPUS_EVENTS,
  eventGames: EVENT_GAMES,
}

export default OLYMPUS
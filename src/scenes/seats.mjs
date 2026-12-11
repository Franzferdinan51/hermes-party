// Seat identity for minigames (repair D2): ctx.players is ordered by SEAT (P1..P4), never by turn order.
// Each player gets `index` = position in ctx.players (what modules pass to ctx.input) and `seat` = 0..3
// (the select-screen seat, used for labels/colours). ctx.input maps index -> that player's seat keys.

/**
 * people: [{id, name, cpu, seat}] in any order (e.g. turn order).
 * Returns [{id, name, cpu, team, index, seat, frames}] sorted by seat; index = position.
 */
export function seatOrderedPlayers(people, {team = () => null, frames = () => []} = {}) {
  return [...people]
    .sort((a, b) => a.seat - b.seat)
    .map((p, index) => ({id: p.id, name: p.name, cpu: !!p.cpu, team: team(p.id), index, seat: p.seat, frames: frames(p.id)}))
}

/** Input view for a minigame: index i reads the keys of players[i].seat. */
export function minigameInput(input, players) {
  return input.view(players.map(p => p.seat))
}

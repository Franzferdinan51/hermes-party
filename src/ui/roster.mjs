// Selectable roster: the 35 developers from assets/sprites/roster.source.json (Nous Girl is the host).

export const HOST = 'nous-girl'
export const DISPLAY_OVERRIDES = {teknium1: 'Teknium', jquesnelle: 'emozilla', notwitcheer: 'witcheer'}

/** [{login, name, role}] in roster order; entries without a sprite login and the host are skipped. */
export function buildRoster(source) {
  const out = []
  const seen = new Set()
  for (const list of Object.values(source ?? {})) {
    if (!Array.isArray(list)) continue
    for (const entry of list) {
      const login = entry?.login
      if (!login || login === HOST || seen.has(login)) continue
      seen.add(login)
      const name = DISPLAY_OVERRIDES[login] ?? entry.display ?? login
      const role = entry.role
        ? entry.role
        : entry.commits ? `Hermes Agent contributor · ${entry.commits} commits` : 'Hermes Agent contributor'
      out.push({login, name, role})
    }
  }
  return out
}

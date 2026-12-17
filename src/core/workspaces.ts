export interface Space {
  dockId?: string
  symbol?: string
  color?: string
  shortcuts?: string[]
  collapsed?: boolean
  name: string
  main: string
  side?: string
  flipped?: boolean
  rows: boolean
  ratio: number
  history: { id: string; at: number }[]
}

export type Spaces = { current: number; items: Space[] }
export const SPACE_KEY = 'setto:spaces:v1'
export const emptySpace = (name: string, main = 'dashboard'): Space =>
  ({ name, main, dockId: crypto.randomUUID(), rows: false, ratio: 50, history: [] })

export function restoreSpaces(raw: string | null, fallback: string, valid: (id: string) => boolean): Spaces {
  try {
    const data = JSON.parse(raw ?? 'null') as Spaces
    if (Array.isArray(data?.items) && Number.isInteger(data.current) && data.items[data.current]) {
      const items = data.items.map((s) => {
        if (typeof s.name !== 'string' || !s.name.trim()) throw Error()
        const main = valid(s.main) ? s.main : 'dashboard'
        return {
          name: s.name, main, side: s.side && s.side !== main && valid(s.side) ? s.side : undefined,
          dockId: s.dockId || crypto.randomUUID(),
          symbol: typeof s.symbol === 'string' ? s.symbol : undefined,
          color: typeof s.color === 'string' ? s.color : undefined,
          collapsed: typeof s.collapsed === 'boolean' ? s.collapsed : undefined,
          shortcuts: Array.isArray(s.shortcuts) ? s.shortcuts.filter(valid).slice(0, 5) : [],
          flipped: s.flipped === true, rows: s.rows === true, ratio: s.ratio >= 25 && s.ratio <= 75 ? Number(s.ratio) : 50,
          history: s.history.filter((h) => valid(h.id) && Number.isFinite(h.at)).slice(0, 100),
        }
      })
      return { current: data.current, items }
    }
  } catch { /* Recover from incomplete local data. */ }
  return { current: 0, items: [emptySpace('Personal', fallback)] }
}

export function removeSpace({ items, current }: Spaces): Spaces {
  if (items.length <= 1) return { items, current }
  return { items: items.filter((_, i) => i !== current), current: Math.max(0, current - 1) }
}

export function splitRatio(percent: number): number {
  return Math.min(75, Math.max(25, Math.round(percent)))
}

export function visit(space: Space, id: string, at: number): Space {
  const history = space.history[0]?.id === id ? space.history : [{ id, at }, ...space.history].slice(0, 100)
  const swap = space.side === id
  return { ...space, main: id, flipped: swap ? !space.flipped : space.flipped, side: swap ? space.main : space.side, history }
}

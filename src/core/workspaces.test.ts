import { expect, it } from 'vitest'
import { emptySpace, removeSpace, restoreSpaces, splitRatio, visit } from './workspaces'

it('preserves workspace preferences and protects the last space', () => {
  const space = { ...emptySpace('Win'), symbol: 'Código', color: 'Cielo', collapsed: true, shortcuts: ['terminal'] }
  const saved = { current: 1, items: [space, emptySpace('Test')] }
  const next = removeSpace(restoreSpaces(JSON.stringify(saved), 'dashboard', () => true))
  expect(next.current).toBe(0)
  expect(next.items[0]).toMatchObject(space)
  expect(removeSpace(next)).toEqual(next)
})

it('keeps both panels visible when dragging beyond the window', () => {
  expect([-100, 46.7, 200].map(splitRatio)).toEqual([25, 47, 75])
})

it('preserves physical positions as focus changes and replaces only the focused pane', () => {
  const initial = { ...emptySpace('Win', 'file-editor'), side: 'sql-runner' }
  const focused = visit(initial, 'sql-runner', 1)
  expect(focused).toMatchObject({ main: 'sql-runner', side: 'file-editor', flipped: true })
  expect(visit(focused, 'terminal', 2)).toMatchObject({ main: 'terminal', side: 'file-editor', flipped: true })
  expect(visit(focused, 'file-editor', 3)).toMatchObject({ main: 'file-editor', side: 'sql-runner', flipped: false })
})

it('restores independent layouts and histories, excluding unavailable modules', () => {
  const first = visit(emptySpace('A'), 'notes', 1)
  const second = { ...visit(emptySpace('B'), 'terminal', 2), side: 'notes', rows: true, ratio: 35 }
  const raw = JSON.stringify({ current: 1, items: [first, second] })
  const result = restoreSpaces(raw, 'dashboard', id => id !== 'notes')
  expect(result.current).toBe(1)
  expect(result.items[0]).toMatchObject({ main: 'dashboard', history: [] })
  expect(result.items[1]).toMatchObject({ main: 'terminal', side: undefined, rows: true, ratio: 35, history: [{ id: 'terminal', at: 2 }] })
})

it('recovers the previous module if storage is corrupt', () => {
  expect(restoreSpaces('{', 'terminal', () => true).items[0]?.main).toBe('terminal')
})

it('caps activity and avoids consecutive duplicates', () => {
  let s = emptySpace('Test')
  for (let i = 0; i < 120; i++) s = visit(s, String(i), i)
  expect(visit(s, '119', 121).history).toEqual(s.history)
  expect(s.history).toHaveLength(100)
})

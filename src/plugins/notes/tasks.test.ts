import { describe, expect, it } from 'vitest'
import { toggleTask } from './tasks'

describe('toggleTask', () => {
  const md = '# Lista\n- [ ] uno\n```\n- [ ] código\n```\n  * [x] dos\n1. [ ] tres\r\n- sin casilla\n'
  it('marca y desmarca la casilla pedida', () => {
    expect(toggleTask(md, 0)).toBe(md.replace('[ ] uno', '[x] uno'))
    expect(toggleTask(md, 1)).toBe(md.replace('[x] dos', '[ ] dos'))
  })
  it('no cuenta las casillas dentro de un bloque de código y conserva los saltos de línea', () => {
    expect(toggleTask(md, 2)).toBe(md.replace('[ ] tres', '[x] tres'))
  })
  it('fuera de rango no cambia nada', () => {
    expect(toggleTask(md, 9)).toBe(md)
    expect(toggleTask(md, -1)).toBe(md)
  })
})

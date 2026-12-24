import { describe, expect, it } from 'vitest'
import { topmostAt, toPixels, windowsUnder } from './snip-geometry'

const front = { id: 'adelante', x: 100, y: 100, w: 200, h: 200 }
const back = { id: 'atrás', x: 0, y: 0, w: 1000, h: 800 }
const covered = { id: 'tapada', x: 120, y: 120, w: 50, h: 50 }
const list = [front, back, covered]

describe('recorte de pantalla', () => {
  it('elige la ventana de más adelante', () => {
    expect(topmostAt(list, 150, 150)).toBe(front)
    expect(topmostAt(list, 50, 50)).toBe(back)
    expect(topmostAt(list, 1500, 50)).toBeNull()
  })
  it('cuenta sólo las ventanas que se ven dentro de la zona', () => {
    expect(windowsUnder(list, { x: 0, y: 0, w: 400, h: 400 }).map((w) => w.id).sort()).toEqual(['adelante', 'atrás'])
    expect(windowsUnder(list, { x: 110, y: 110, w: 100, h: 100 })).toEqual([front])
  })
  it('pasa a píxeles con la pantalla escalada y no se sale de la foto', () => {
    const view = { width: 1000, height: 500 }, image = { width: 1500, height: 750 }
    expect(toPixels({ x: 10, y: 20, w: 100, h: 50 }, view, image)).toEqual({ x: 15, y: 30, width: 150, height: 75 })
    expect(toPixels({ x: -20, y: 480, w: 2000, h: 90 }, view, image)).toEqual({ x: 0, y: 720, width: 1500, height: 30 })
  })
  it('rechaza una zona vacía o inválida', () => {
    const s = { width: 100, height: 100 }
    for (const b of [null, {}, { x: 0, y: 0, w: 0, h: 10 }, { x: 0, y: NaN, w: 5, h: 5 }, { x: 200, y: 0, w: 5, h: 5 }]) expect(toPixels(b, s, s)).toBeNull()
  })
})

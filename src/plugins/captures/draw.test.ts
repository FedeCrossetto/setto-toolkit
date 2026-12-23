import { describe, expect, it } from 'vitest'
import { bounds, cropRect, dragSpan, handles, hit, lanes, layers, moveBy, moveHandle, newSpan, nextStep, straight, tiny, type Shape } from './draw'

const box = (id: string, kind: 'rect' | 'cover' | 'arrow', x1: number, y1: number, x2: number, y2: number): Shape => ({ id, kind, color: '#000', size: 1, x1, y1, x2, y2 })

describe('marcas', () => {
  it('toca la de más arriba; un recuadro vacío se agarra sólo del borde', () => {
    const list = [box('tapa', 'cover', 0, 0, 200, 200), box('marco', 'rect', 0, 0, 200, 200)]
    expect(hit(list, [100, 100], 1, 6)?.id).toBe('tapa')
    expect(hit(list, [1, 100], 1, 6)?.id).toBe('marco')
    expect(hit(list, [300, 100], 1, 6)).toBeNull()
  })
  it('una flecha se toca cerca de la línea, no en todo su rectángulo', () => {
    const a = [box('f', 'arrow', 0, 0, 200, 200)]
    expect(hit(a, [102, 98], 1, 6)?.id).toBe('f')
    expect(hit(a, [180, 20], 1, 6)).toBeNull()
  })
  it('estirar una esquina deja quieta la opuesta, aunque se dé vuelta', () => {
    const r = moveHandle(box('r', 'rect', 10, 10, 50, 50), 1, [5, 80])
    expect(handles(r)[3]).toEqual([10, 50])
    expect(bounds(r, 1)).toEqual({ x: 5, y: 50, w: 5, h: 30 })
  })
  it('mover un trazo mueve todos sus puntos', () => {
    const p: Shape = { id: 'l', kind: 'pen', color: '#000', size: 0, points: [[0, 0], [10, 5]] }
    expect(moveBy(p, 2, 3)).toMatchObject({ points: [[2, 3], [12, 8]] })
  })
  it('con Mayús las flechas van cada 45° y los recuadros son cuadrados', () => {
    const [x, y] = straight('arrow', [0, 0], [100, 8])
    expect(y).toBeCloseTo(0); expect(x).toBeCloseTo(Math.hypot(100, 8))
    expect(straight('rect', [0, 0], [-30, 10])).toEqual([-30, 30])
  })
  it('descarta clics sin arrastrar y numera en orden', () => {
    expect(tiny(box('r', 'rect', 10, 10, 12, 60), 1)).toBe(true)
    expect(tiny(box('r', 'rect', 10, 10, 60, 60), 1)).toBe(false)
    expect(nextStep([])).toBe(1)
    expect(nextStep([{ id: 's', kind: 'step', color: '#000', size: 1, x: 0, y: 0, n: 4 }])).toBe(5)
  })
  it('el recorte no se sale de la imagen', () => {
    expect(cropRect([-20, 10.4], [500, 90], 300, 80)).toEqual({ x: 0, y: 10, w: 300, h: 70 })
    expect(cropRect([10, 10], [12, 90], 300, 80)).toBeNull()
  })
})

describe('tramos', () => {
  it('una marca nueva entra en el video aunque se haga al final', () => {
    expect(newSpan(2, 60)).toEqual([2, 6])
    expect(newSpan(60, 60)).toEqual([59, 60])
    expect(newSpan(0.2, 0.5)).toEqual([0, 0.5])
  })
  it('correr un tramo respeta los límites', () => {
    expect(dragSpan([2, 6], 'all', 100, 10)).toEqual([6, 10])
    expect(dragSpan([2, 6], 'all', -100, 10)).toEqual([0, 4])
    expect(dragSpan([2, 6], 'a', 100, 10)).toEqual([5.7, 6])
    expect(dragSpan([2, 6], 'b', -100, 10)).toEqual([2, 2.3])
  })
  it('los que se pisan van en renglones distintos', () => {
    expect(lanes([[0, 4], [2, 6], [4, 8]])).toEqual([0, 1, 0])
  })
  it('agrupa por tramo para exportar', () => {
    const s = (id: string, t: [number, number]): Shape => ({ ...box(id, 'rect', 0, 0, 9, 9), t })
    expect(layers([s('a', [0, 4]), s('b', [1, 2]), s('c', [0, 4])]).map((l) => l.shapes.map((x) => x.id))).toEqual([['a', 'c'], ['b']])
  })
})

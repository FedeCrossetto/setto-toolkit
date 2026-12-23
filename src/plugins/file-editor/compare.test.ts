import { describe, expect, it } from 'vitest'
import { Text } from '@codemirror/state'
import { copyChunk, diffChunks, diffInline } from './compare'

const L = (s: string): string[] => s.split('\n')

describe('diffChunks', () => {
  it('iguales: nada', () => expect(diffChunks(L('a\nb'), L('a\nb'))).toEqual([]))
  it('cambio, agregado y borrado', () => {
    expect(diffChunks(L('a\nb\nc\nd'), L('a\nX\nc\nd'))).toEqual([{ a: [1, 2], b: [1, 2] }])
    expect(diffChunks(L('a\nc'), L('a\nb\nc'))).toEqual([{ a: [1, 1], b: [1, 2] }])
    expect(diffChunks(L('a\nb\nc'), L('a\nc'))).toEqual([{ a: [1, 2], b: [1, 1] }])
  })
  it('ignora espacios y mayúsculas sólo si se pide', () => {
    expect(diffChunks(L('  Hola mundo'), L('hola  mundo'))).toHaveLength(1)
    expect(diffChunks(L('  Hola mundo'), L('hola  mundo'), { ignoreSpace: true, ignoreCase: true })).toEqual([])
  })
})

it('diffInline marca sólo lo que cambia', () => {
  expect(diffInline('var total = 1;', 'var total = 25;')).toEqual({ a: [[12, 13]], b: [[12, 14]] })
})

describe('copyChunk', () => {
  // Pasar todos los tramos de un lado al otro tiene que dejar los dos textos iguales.
  const cases: [string, string][] = [
    ['a\nb\nc', 'a\nX\nY\nc'], ['a\nc', 'a\nb\nc'], ['a\nb\nc', 'a\nc'], ['a\nb', 'a'], ['a', 'a\nb'], ['', 'a\nb'], ['a\nb', ''], ['z\na', 'a'], ['a', 'z\na'],
    ['1\n2\n3\n4\n5\n6', '0\n1\n3\n4\nx\ny\n6\n7'], ['a\nb\n', 'a\nb'], ['a\n\n\nb', 'a\nb\n\n'],
  ]
  it.each(cases)('%j → %j', (a, b) => {
    for (const [src, dst, side] of [[a, b, 'a'], [b, a, 'b']] as const) {
      const s = Text.of(L(src))
      let d = Text.of(L(dst))
      for (let guard = 0; guard < 20; guard++) {
        const c = side === 'a' ? diffChunks(L(src), L(d.toString()))[0] : diffChunks(L(d.toString()), L(src))[0]
        if (!c) break
        const x = side === 'a' ? copyChunk(s, c.a, d, c.b) : copyChunk(s, c.b, d, c.a)
        d = d.replace(x.from, x.to, Text.of(L(x.insert)))
      }
      expect(d.toString()).toBe(src)
    }
  })
})

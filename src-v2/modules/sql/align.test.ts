import { describe, expect, it } from 'vitest'
import { compareByName, withoutUse } from './align'

const set = (columns: string[], ...rows: (string | null)[][]): Parameters<typeof compareByName>[0] => ({ columns, types: columns.map(() => 'int'), rows, total: rows.length, batch: 0 })

describe('comparar por nombre de columna', () => {
  it('no depende del orden y avisa las columnas de un solo lado', () => {
    const r = compareByName(set(['id', 'valor', 'extra'], ['1', 'a', 'x'], ['2', 'b', 'x'], ['3', 'c', 'x']), set(['VALOR', 'ID'], ['a', '1'], ['z', '2'], ['d', '4']), ['id'])
    expect(r.same).toBe(1)
    expect(r.onlyA).toEqual(['extra'])
    expect(r.rows.map((x) => [x.status, x.key[0]])).toEqual([['diff', '2'], ['only-a', '3'], ['only-b', '4']])
    expect([r.rows[0]!.a, r.rows[0]!.b, r.rows[0]!.changed]).toEqual([['2', 'b'], ['2', 'z'], [1]])
  })
  it('explica por qué no puede', () => {
    expect(() => compareByName(set(['a']), set(['b']), ['a'])).toThrow(/en común/)
    expect(() => compareByName(set(['a', 'c']), set(['a']), ['c'])).toThrow(/no está en los dos/)
    expect(() => compareByName(set(['', '']), set(['a']), ['a'])).toThrow(/alias/)
    expect(() => compareByName(set(['a'], ['1'], ['1']), set(['a'], ['1']), ['a'])).toThrow(/repetida/)
  })
  it('saca el USE sin mover las líneas', () => {
    expect(withoutUse('USE [wgdb 1];\nSELECT 1')).toBe('\nSELECT 1')
    expect(withoutUse('-- hola\n  use wgdb\nSELECT use_x FROM t')).toBe('-- hola\n  \nSELECT use_x FROM t')
  })
})
